// Spike: what do our test servers catalogue? For every collection: its own document (links, collection-level assets,
// item_assets, extensions) and one real item (all assets with roles, links, extensions). Classifies each asset and
// link: raster, datacube, vector, point cloud, 3D/mesh, service (WMS, WMTS, WFS, XYZ, ...), archive, document.
// Writes the raw records (catalog-contents.json) and a report (catalog-contents-results.md).
// Run: npx vitest run --config spikes/vitest.config.ts spikes/catalog-contents.spike.ts
import {writeFileSync} from "node:fs";
import {it} from "vitest";
import {assetMediaType, StacClient, type StacCollectionJson, type StacItemJson} from "../src/index.js";

const SERVERS = [
    {name: "Earth Search", url: "https://earth-search.aws.element84.com/v1"},
    {name: "Planetary Computer", url: "https://planetarycomputer.microsoft.com/api/stac/v1"},
    {name: "Copernicus Data Space", url: "https://stac.dataspace.copernicus.eu/v1"},
    {name: "INPE BDC", url: "https://data.inpe.br/bdc/stac/v1/"},
    {name: "swisstopo", url: "https://data.geo.admin.ch/api/stac/v1"},
    {name: "NRCan CCMEO", url: "https://datacube.services.geo.ca/stac/api/"},
    {name: "eoAPI demo", url: "https://stac.eoapi.dev"},
    {name: "GEM-15 (static)", url: "https://storage.googleapis.com/climate-and-sustainability/gem-15/stac/catalog.json"},
];
const CONCURRENCY = 4;
const BUDGET_MS = 8 * 60_000;   // item sampling per server

/** Link relations that structure the catalog; everything else is recorded as a possible service or resource. */
const STRUCTURAL = new Set(["self", "root", "parent", "child", "item", "items", "collection", "next", "prev", "previous", "first", "last",
    "queryables", "aggregate", "aggregations", "conformance", "service-desc", "service-doc", "search", "data", "http://www.opengis.net/def/rel/ogc/1.0/queryables"]);

type Kind = "raster" | "datacube" | "vector" | "point cloud" | "3D / mesh" | "service" | "archive" | "image (preview)" | "document / metadata" | "unknown";

/** Kind and format of an asset or link, from its media type, href, roles, rel and key. */
function classify(e: { type?: string; href?: string; roles?: string[]; rel?: string; key?: string }): { kind: Kind; format: string } {
    const mt = (e.type ? assetMediaType({type: e.type}).mediaType : e.href ? assetMediaType({href: e.href}).mediaType : null) ?? "";
    const href = (e.href ?? "").toLowerCase();
    const rel = (e.rel ?? "").toLowerCase();
    const key = (e.key ?? "").toLowerCase();
    const roles = (e.roles ?? []).map((r) => r.toLowerCase());
    // Services: Web Map Links relations, OGC service parameters or paths, tile templates.
    const svc = /^(wms|wmts|xyz|tilejson|pmtiles|3d-tiles|wfs|wcs|ogc-?api|tiles)$/.exec(rel)?.[1]
        ?? /[?&]service=(wms|wmts|wfs|wcs)/.exec(href)?.[1]
        ?? (/wmtscapabilities|\/wmts\b/.test(href) ? "wmts" : undefined)
        ?? (/\/(wms|wfs|wcs)(\/|\?|$)/.exec(href)?.[1])
        ?? (/\{z\}.*\{x\}.*\{y\}|\{tilematrix\}/i.test(e.href ?? "") ? "xyz" : undefined)
        ?? (/vnd\.ogc\.(wms|wfs|wmts|wcs)/.exec(mt)?.[1])
        ?? (roles.includes("tiles") || /tilejson/.test(key) ? "tilejson / tiles" : undefined);
    if (svc) return {kind: "service", format: svc.toUpperCase()};
    if (/3dtiles|3d-tiles|tileset\.json$/.test(mt + " " + href + " " + key)) return {kind: "3D / mesh", format: "3D Tiles"};
    if (/^model\/gltf|\.(glb|gltf)$/.test(mt || href)) return {kind: "3D / mesh", format: "glTF"};
    if (/i3s|\.slpk$/.test(mt + " " + href)) return {kind: "3D / mesh", format: "I3S / SLPK"};
    if (/citygml|cityjson|\.obj$|\.ply$|model\/obj|model\/stl|vnd\.collada/.test(mt + " " + href)) return {kind: "3D / mesh", format: mt || href.split(".").pop()!};
    if (/laszip|vnd\.las|copc|\.la[sz]$|ept\.json$/.test(mt + " " + href)) return {kind: "point cloud", format: /copc/.test(mt + href) ? "COPC" : /ept/.test(href) ? "EPT" : "LAS/LAZ"};
    if (/zarr/.test(mt + " " + href)) return {kind: "datacube", format: "Zarr"};
    if (/netcdf|x-hdf|hdf5|\.nc$/.test(mt + " " + href)) return {kind: "datacube", format: "NetCDF / HDF"};
    if (/grib/.test(mt)) return {kind: "datacube", format: "GRIB"};
    if (/kerchunk|references\+json/.test(mt + " " + key)) return {kind: "datacube", format: "Kerchunk refs"};
    if (/\+zip|zip$|x-tar|gzip|x-7z/.test(mt) && mt) {
        // What the archive holds, when the media type or name says.
        const inner = /gpkg|geopackage/.test(mt + href) ? "GeoPackage" : /shp|shape/.test(mt + href) ? "Shapefile" : /interlis|xtf/.test(mt + href) ? "INTERLIS"
            : /dxf|dwg/.test(mt + href) ? "CAD" : /xyz/.test(mt + href) ? "XYZ" : /safe/.test(mt + href) ? "SAFE product" : /tif/.test(mt + href) ? "GeoTIFF" : /las|laz/.test(mt + href) ? "LAS/LAZ" : "?";
        return {kind: "archive", format: `zip (${inner})`};
    }
    if (/^image\/tiff/.test(mt)) return {kind: "raster", format: /profile=cloud-optimized/.test(mt) ? "COG" : "GeoTIFF (COG not declared)"};
    if (/^image\/jp2|jpeg2000/.test(mt)) return {kind: "raster", format: "JPEG 2000"};
    if (/vnd\.mapbox-vector-tile|pmtiles|mvt/.test(mt + " " + href)) return {kind: "vector", format: "Vector tiles"};
    if (/geo\+json|geojson/.test(mt + " " + href)) return {kind: "vector", format: "GeoJSON"};
    if (/parquet/.test(mt + " " + href)) return {kind: "vector", format: "(Geo)Parquet"};
    if (/geopackage|\.gpkg$/.test(mt + " " + href)) return {kind: "vector", format: "GeoPackage"};
    if (/flatgeobuf|\.fgb$/.test(mt + " " + href)) return {kind: "vector", format: "FlatGeobuf"};
    if (/vnd\.shp|\.shp$/.test(mt + " " + href)) return {kind: "vector", format: "Shapefile"};
    if (/kml|kmz/.test(mt)) return {kind: "vector", format: "KML"};
    if (/gml/.test(mt)) return {kind: "vector", format: "GML"};
    if (/interlis/.test(mt)) return {kind: "vector", format: "INTERLIS"};
    if (/dxf|dwg/.test(mt)) return {kind: "vector", format: "CAD (DXF/DWG)"};
    if (/^text\/csv/.test(mt)) return {kind: "document / metadata", format: "CSV"};
    if (/^image\/(png|jpeg|webp|gif)/.test(mt)) {
        const preview = roles.some((r) => /thumbnail|overview|visual|preview/.test(r)) || /thumb|preview|overview|rendered/.test(key);
        return preview ? {kind: "image (preview)", format: mt} : {kind: "raster", format: `${mt} (as data)`};
    }
    if (mt) return {kind: "document / metadata", format: mt};
    return {kind: "unknown", format: e.type ?? "(no type)"};
}

const short = (href?: string) => (href ?? "").replace(/^(https?:\/\/[^/]+)\/.*?([^/?#]*)([?#].*)?$/, "$1/…/$2").slice(0, 120);
const ext = (uris?: unknown) => (Array.isArray(uris) ? uris : []).map((u) => String(u).replace(/^https?:\/\/stac-extensions\.github\.io\/([^/]+)\/(v[^/]+)\/.*$/, "$1 $2"));

interface CollectionRecord {
    server: string; id: string; extensions: string[];
    links: { rel: string; type?: string; href: string; kind: Kind; format: string }[];
    assets: { key: string; type?: string; roles?: string[]; href: string; kind: Kind; format: string }[];
    itemAssets: { key: string; type?: string; roles?: string[]; kind: Kind; format: string }[];
    item?: { id: string; extensions: string[]; assets: CollectionRecord["assets"]; links: CollectionRecord["links"] } | null;
    itemError?: string;
}

it("catalog contents per server", async () => {
    const records: CollectionRecord[] = [];
    const problems: string[] = [];
    for (const s of SERVERS) {
        const start = Date.now();
        let client: StacClient, docs: StacCollectionJson[];
        try { client = await StacClient.connect(s.url); docs = await client.listCollections(); } catch (e) {
            problems.push(`${s.name}: ${(e as Error).message.slice(0, 160)}`); continue;
        }
        const recs = docs.map((d): CollectionRecord => ({
            server: s.name, id: d.id, extensions: ext(d.stac_extensions),
            links: (d.links ?? []).filter((l) => !STRUCTURAL.has(l.rel)).map((l) => ({rel: l.rel, type: l.type, href: short(l.href), ...classify(l)})),
            assets: Object.entries((d as { assets?: Record<string, { href: string; type?: string; roles?: string[] }> }).assets ?? {})
                .map(([key, a]) => ({key, type: a.type, roles: a.roles, href: short(a.href), ...classify({...a, key})})),
            itemAssets: Object.entries((d as { item_assets?: Record<string, { type?: string; roles?: string[] }> }).item_assets ?? {})
                .map(([key, a]) => ({key, type: a.type, roles: a.roles, ...classify({...a, key})})),
        }));
        let next = 0;
        const worker = async () => {
            while (next < recs.length && Date.now() - start < BUDGET_MS) {
                const r = recs[next++];
                try {
                    const item: StacItemJson | null = await client.sampleItem(r.id);
                    r.item = item && {
                        id: item.id, extensions: ext(item.stac_extensions),
                        assets: Object.entries(item.assets ?? {}).map(([key, a]) => ({key, type: a.type, roles: a.roles, href: short(a.href), ...classify({...a, key})})),
                        links: (item.links ?? []).filter((l) => !STRUCTURAL.has(l.rel)).map((l) => ({rel: l.rel, type: l.type, href: short(l.href), ...classify(l)})),
                    };
                } catch (e) { r.itemError = (e as Error).message.slice(0, 160); }
            }
        };
        await Promise.all(Array.from({length: CONCURRENCY}, worker));
        records.push(...recs);
        console.log(`${s.name}: ${recs.length} collections, ${recs.filter((r) => r.item).length} items, ${Math.round((Date.now() - start) / 1000)} s`);
    }
    writeFileSync(new URL("./catalog-contents.json", import.meta.url), JSON.stringify({recorded: new Date().toISOString(), problems, records}, null, 1));

    // Report: per server and kind, the collections that have it (in the collection document or its sampled item).
    const out: string[] = [`# What the test servers catalogue (${new Date().toISOString().slice(0, 10)})`, "",
        "Per collection: its document (links, collection assets, item_assets) and one item (the first the server returns).",
        "A collection counts once per kind or format. Raw records: `catalog-contents.json`.", ""];
    if (problems.length) out.push("**Failed:** " + problems.join("; "), "");
    const servers = [...new Set(records.map((r) => r.server))];
    const where = (r: CollectionRecord) => [
        ...r.links.map((x) => ({...x, at: "collection link"})), ...r.assets.map((x) => ({...x, at: "collection asset"})),
        ...r.itemAssets.map((x) => ({...x, at: "item_assets"})),
        ...(r.item?.assets ?? []).map((x) => ({...x, at: "item asset"})), ...(r.item?.links ?? []).map((x) => ({...x, at: "item link"})),
    ];
    const kinds: Kind[] = ["raster", "datacube", "vector", "point cloud", "3D / mesh", "service", "archive"];
    out.push("## Collections per kind", "", `| Server | Collections | Items read | ${kinds.join(" | ")} |`, `|---|---|---|${kinds.map(() => "---|").join("")}`);
    for (const s of servers) {
        const rs = records.filter((r) => r.server === s);
        out.push(`| ${s} | ${rs.length} | ${rs.filter((r) => r.item).length} | ${kinds.map((k) => rs.filter((r) => where(r).some((x) => x.kind === k)).length || "").join(" | ")} |`);
    }
    out.push("");
    for (const k of kinds) {
        const rows = new Map<string, Map<string, Set<string>>>();   // format → server → collections
        const at = new Map<string, Set<string>>();                  // format → where it was found
        for (const r of records) for (const x of where(r)) {
            if (x.kind !== k) continue;
            if (!rows.has(x.format)) { rows.set(x.format, new Map()); at.set(x.format, new Set()); }
            const m = rows.get(x.format)!;
            if (!m.has(r.server)) m.set(r.server, new Set());
            m.get(r.server)!.add(r.id);
            at.get(x.format)!.add(x.at);
        }
        if (!rows.size) { out.push(`## ${k}`, "", "None found.", ""); continue; }
        out.push(`## ${k}`, "", "| Format | Collections per server | Found as |", "|---|---|---|",
            ...[...rows].sort((a, b) => [...b[1].values()].reduce((n, c) => n + c.size, 0) - [...a[1].values()].reduce((n, c) => n + c.size, 0))
                .map(([f, m]) => `| ${f} | ${[...m].map(([sv, c]) => `${sv} ${c.size}`).join(", ")} | ${[...at.get(f)!].join(", ")} |`), "");
        // A few examples, so the evidence can be checked.
        const examples = records.flatMap((r) => where(r).filter((x) => x.kind === k).map((x) => `- ${r.server} \`${r.id}\` (${x.at}): ${"rel" in x && x.rel ? `rel \`${x.rel}\`` : `\`${(x as { key?: string }).key}\``} ${x.type ? `\`${x.type}\`` : ""} ${"href" in x ? x.href : ""}`));
        out.push("<details><summary>Examples</summary>", "", ...[...new Set(examples)].slice(0, 25), "", "</details>", "");
    }
    // Extensions declared: which content-description extensions are in use.
    const exts = new Map<string, Set<string>>();
    for (const r of records) for (const e of [...r.extensions, ...(r.item?.extensions ?? [])]) {
        const name = e.split(" ")[0];
        if (!exts.has(name)) exts.set(name, new Set());
        exts.get(name)!.add(r.server);
    }
    out.push("## Extensions declared (collections and items)", "", "| Extension | Collections | Servers |", "|---|---|---|",
        ...[...exts].map(([e, sv]) => [e, records.filter((r) => [...r.extensions, ...(r.item?.extensions ?? [])].some((x) => x.split(" ")[0] === e)).length, sv] as const)
            .sort((a, b) => b[1] - a[1]).map(([e, n, sv]) => `| ${e} | ${n} | ${[...sv].join(", ")} |`), "");
    // Link relations beyond the structural ones.
    const rels = new Map<string, number>();
    for (const r of records) for (const l of [...r.links, ...(r.item?.links ?? [])]) rels.set(l.rel, (rels.get(l.rel) ?? 0) + 1);
    out.push("## Other link relations", "", ...[...rels].sort((a, b) => b[1] - a[1]).map(([rel, n]) => `- \`${rel}\` × ${n}`), "");
    writeFileSync(new URL("./catalog-contents-results.md", import.meta.url), out.join("\n"));
});
