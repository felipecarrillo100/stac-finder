// Records trimmed real items and collections for test/describe.test.ts (test/fixtures/describe.json): one case per
// way a catalog describes an asset (coordinate reference, size, archive, datacube, table, point cloud, access).
// Run: npx vitest run --config spikes/vitest.config.ts spikes/record-describe-fixtures.spike.ts
// Recording again reads the newest item of each collection, so values in the tests change: to add a case, name it,
// and the others are kept as they are: CASE=cdse-clms-wms npx vitest run --config ... (several: comma separated).
import {existsSync, readFileSync, writeFileSync} from "node:fs";
import {it} from "vitest";
import {StacClient, type StacCollectionJson, type StacItemJson} from "../src/index.js";

const PC = "https://planetarycomputer.microsoft.com/api/stac/v1", SWISS = "https://data.geo.admin.ch/api/stac/v1";
const CDSE = "https://stac.dataspace.copernicus.eu/v1", INPE = "https://data.inpe.br/bdc/stac/v1", ES = "https://earth-search.aws.element84.com/v1";
const CASES: { name: string; url: string; collection: string; what: "item" | "collection" | "both" }[] = [
    {name: "pc-chesapeake", url: PC, collection: "chesapeake-lc-13", what: "item"},
    {name: "pc-3dep-copc", url: PC, collection: "3dep-lidar-copc", what: "item"},
    {name: "pc-daymet-zarr", url: PC, collection: "daymet-daily-na", what: "collection"},
    {name: "pc-gbif-parquet", url: PC, collection: "gbif", what: "both"},
    {name: "pc-sentinel-2", url: PC, collection: "sentinel-2-l2a", what: "item"},
    {name: "swisstopo-alti3d", url: SWISS, collection: "ch.swisstopo.swissalti3d", what: "item"},
    {name: "swisstopo-several-crs", url: SWISS, collection: "ch.bafu.geochemischer-bodenatlas_schweiz_antimon", what: "item"},
    {name: "swisstopo-vector", url: SWISS, collection: "ch.are.alpenkonvention", what: "item"},
    {name: "cdse-sentinel-1-grd", url: CDSE, collection: "sentinel-1-grd", what: "both"},
    {name: "cdse-sentinel-2", url: CDSE, collection: "sentinel-2-l2a", what: "item"},
    {name: "inpe-s2-cube", url: INPE, collection: "S2-16D-2", what: "both"},
    {name: "earth-search-sentinel-2", url: ES, collection: "sentinel-2-c1-l2a", what: "item"},
    {name: "cdse-clms-wms", url: CDSE, collection: "clms_urban-atlas_land-cover-use_europe_V025ha_vector_static_v01", what: "both"},
];
const SERVICE = /^(wms|wmts|xyz|tilejson|pmtiles|3d-tiles)$/;
const KEEP = /^(proj:|cube:|table:|pc:|storage:|auth:|file:|datetime$|start_datetime$|end_datetime$)/;
const short = (v: unknown): unknown => (Array.isArray(v) ? v.slice(0, 40).map(short) : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "description" && typeof x === "string" ? x.slice(0, 80) : short(x)])) : v);
/** The first assets, plus one of every media type the others have. */
function fewAssets(assets: Record<string, { type?: string }> | undefined, max = 4) {
    const seen = new Set<string>();
    return Object.fromEntries(Object.entries(assets ?? {}).filter(([, a], i) => {
        const fresh = !seen.has(a?.type ?? "");
        seen.add(a?.type ?? "");
        return i < max || fresh;
    }).map(([k, a]) => [k, short(a)]));
}
const fields = (o: Record<string, unknown> | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => KEEP.test(k)).map(([k, v]) => [k, short(v)]));

it("records describe fixtures", async () => {
    const file = new URL("../test/fixtures/describe.json", import.meta.url);
    const only = process.env.CASE?.split(",");
    const out: Record<string, { source: string; item?: unknown; collection?: unknown }> = only && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).cases : {};
    const clients = new Map<string, StacClient>();
    for (const c of CASES.filter((x) => !only || only.includes(x.name))) {
        try {
            if (!clients.has(c.url)) clients.set(c.url, await StacClient.connect(c.url));
            const client = clients.get(c.url)!;
            const entry: (typeof out)[string] = {source: `${c.url} ${c.collection}`};
            if (c.what !== "item") {
                const doc = (await client.describeCollection(c.collection)).raw as StacCollectionJson & { assets?: Record<string, { type?: string }> };
                entry.collection = {type: "Collection", id: doc.id, stac_extensions: doc.stac_extensions, ...fields(doc as Record<string, unknown>),
                    summaries: fields(doc.summaries), item_assets: fewAssets(doc.item_assets as Record<string, { type?: string }>), assets: fewAssets(doc.assets),
                    links: (doc.links ?? []).filter((l) => l.rel === "self" || SERVICE.test(l.rel))};
            }
            if (c.what !== "collection") {
                const item = await client.sampleItem(c.collection) as StacItemJson | null;
                if (item) {
                    entry.item = {type: "Feature", stac_version: item.stac_version, stac_extensions: item.stac_extensions, id: item.id, collection: item.collection,
                        geometry: null, properties: fields(item.properties), assets: fewAssets(item.assets),
                        links: [...(item.links ?? []).filter((l) => l.rel === "self" || /planetarycomputer/.test(l.href)).slice(0, 2),
                            ...(item.links ?? []).filter((l) => SERVICE.test(l.rel))]};
                }
            }
            out[c.name] = entry;
            console.log(`${c.name}: ${JSON.stringify(entry).length} bytes`);
        } catch (e) {
            console.log(`${c.name}: FAILED ${(e as Error).message.slice(0, 120)}`);
        }
    }
    writeFileSync(file, JSON.stringify({
        description: "Real items and collections (trimmed) for describeAsset and serviceLinks. Recorded by spikes/record-describe-fixtures.spike.ts (2026-11-26; cases added later keep the others).",
        cases: out}, null, 1));
});
