// Spike: what do our test servers catalogue? For every collection: its own assets and services, and those of one
// real item, as the library describes them (describeAssets, serviceLinks). Counts collections per kind, media
// type, service and coordinate reference statement. Writes catalog-contents.json (raw, not in git) and
// catalog-contents-results.md.
// Run: npx vitest run --config spikes/vitest.config.ts spikes/catalog-contents.spike.ts
import {writeFileSync} from "node:fs";
import {it} from "vitest";
import {describeAssets, serviceLinks, StacClient, type AssetDescription, type ServiceDescription, type StacCollectionJson, type StacItemJson} from "../src/index.js";

const SERVERS = [
    {name: "Earth Search", url: "https://earth-search.aws.element84.com/v1"},
    {name: "Planetary Computer", url: "https://planetarycomputer.microsoft.com/api/stac/v1"},
    {name: "Copernicus Data Space", url: "https://stac.dataspace.copernicus.eu/v1"},
    {name: "INPE BDC", url: "https://data.inpe.br/bdc/stac/v1/"},
    {name: "swisstopo", url: "https://data.geo.admin.ch/api/stac/v1"},
    {name: "NRCan CCMEO", url: "https://datacube.services.geo.ca/stac/api/"},
    {name: "eoAPI demo", url: "https://stac.eoapi.dev", timeoutMs: 90_000},
    {name: "GEM-15 (static)", url: "https://storage.googleapis.com/climate-and-sustainability/gem-15/stac/catalog.json"},
];
const CONCURRENCY = 4;
const BUDGET_MS = 8 * 60_000;   // item sampling per server

interface Rec {
    server: string; id: string; item: string | null; error?: string;
    assets: (Pick<AssetDescription, "key" | "kind" | "mediaType" | "mediaTypeInferred" | "archive" | "crs" | "size"> & { at: "collection" | "item"; readable: string; content?: string })[];
    services: (Pick<ServiceDescription, "kind" | "from" | "layers"> & { at: "collection" | "item" })[];
}
const slim = (d: AssetDescription, at: "collection" | "item"): Rec["assets"][number] => ({
    key: d.key, kind: d.kind, mediaType: d.mediaType, mediaTypeInferred: d.mediaTypeInferred, ...(d.archive ? {archive: d.archive} : {}),
    crs: {...d.crs, ...(d.crs.wkt2 ? {wkt2: "(given)"} : {}), ...(d.crs.projjson ? {projjson: {}} : {})}, ...(d.size ? {size: d.size} : {}),
    at, readable: d.access.readable, ...(d.content ? {content: d.content.type} : {}),
});

it("catalog contents per server", async () => {
    const records: Rec[] = [];
    const problems: string[] = [];
    for (const s of SERVERS) {
        const start = Date.now();
        let client: StacClient, docs: StacCollectionJson[];
        try { client = await StacClient.connect(s.url, {timeoutMs: s.timeoutMs}); docs = await client.listCollections(); } catch (e) {
            problems.push(`${s.name}: ${(e as Error).message.slice(0, 160)}`); continue;
        }
        const recs = docs.map((d): Rec => ({server: s.name, id: d.id, item: null,
            assets: describeAssets(d).map((a) => slim(a, "collection")), services: serviceLinks(d).map((x) => ({kind: x.kind, from: x.from, layers: x.layers, at: "collection"}))}));
        let next = 0;
        await Promise.all(Array.from({length: CONCURRENCY}, async () => {
            while (next < recs.length && Date.now() - start < BUDGET_MS) {
                const i = next++, r = recs[i];
                try {
                    const item: StacItemJson | null = await client.sampleItem(r.id);
                    if (!item) continue;
                    r.item = item.id;
                    r.assets.push(...describeAssets(item, {collection: docs[i]}).map((a) => slim(a, "item")));
                    r.services.push(...serviceLinks(item).map((x) => ({kind: x.kind, from: x.from, layers: x.layers, at: "item" as const})));
                } catch (e) { r.error = (e as Error).message.slice(0, 160); }
            }
        }));
        records.push(...recs);
        console.log(`${s.name}: ${recs.length} collections, ${recs.filter((r) => r.item).length} items, ${Math.round((Date.now() - start) / 1000)} s`);
    }
    writeFileSync(new URL("./catalog-contents.json", import.meta.url), JSON.stringify({recorded: new Date().toISOString(), problems, records}));

    const servers = [...new Set(records.map((r) => r.server))];
    const count = <T>(of: (r: Rec) => T[], label: (t: T) => string | undefined) => {
        const rows = new Map<string, Map<string, Set<string>>>();
        for (const r of records) for (const t of of(r)) {
            const l = label(t);
            if (l === undefined) continue;
            if (!rows.has(l)) rows.set(l, new Map());
            const m = rows.get(l)!;
            if (!m.has(r.server)) m.set(r.server, new Set());
            m.get(r.server)!.add(r.id);
        }
        const total = (m: Map<string, Set<string>>) => [...m.values()].reduce((n, c) => n + c.size, 0);
        return [...rows].sort((a, b) => total(b[1]) - total(a[1])).map(([l, m]) => `| ${l} | ${total(m)} | ${[...m].map(([sv, c]) => `${sv} ${c.size}`).join(", ")} |`);
    };
    const KINDS: AssetDescription["kind"][] = ["raster", "datacube", "vector", "point-cloud", "3d", "archive", "service", "item-index"];
    const out: string[] = [`# What the test servers catalogue (${new Date().toISOString().slice(0, 10)})`, "",
        "Per collection: its own assets and services, and those of one item (the first the server returns), as `describeAssets` and",
        "`serviceLinks` describe them. A collection counts once per kind or media type. Raw records: `catalog-contents.json` (not in git).", ""];
    if (problems.length) out.push(`**Failed:** ${problems.join("; ")}`, "");
    out.push("## Collections per kind of asset", "", `| Server | Collections | Items read | ${KINDS.join(" | ")} | map services |`, `|---|---|---|${KINDS.map(() => "---|").join("")}---|`);
    for (const s of servers) {
        const rs = records.filter((r) => r.server === s);
        out.push(`| ${s} | ${rs.length} | ${rs.filter((r) => r.item).length} | ${KINDS.map((k) => rs.filter((r) => r.assets.some((a) => a.kind === k)).length || "").join(" | ")} | ${rs.filter((r) => r.services.length).length || ""} |`);
    }
    const all = (k: AssetDescription["kind"][]) => (r: Rec) => r.assets.filter((a) => k.includes(a.kind));
    out.push("", "## Data media types", "", "| Media type | Collections | Per server |", "|---|---|---|",
        ...count(all(["raster", "datacube", "vector", "point-cloud", "3d"]), (a) => `${a.kind}: \`${a.mediaType}\`${a.mediaTypeInferred ? " (inferred)" : ""}`), "");
    out.push("## Archives: what they hold", "", "| Holds | Collections | Per server |", "|---|---|---|",
        ...count(all(["archive"]), (a) => `${a.archive?.format}: ${a.archive?.holds ? `\`${a.archive.holds}\`` : "not stated"}`), "");
    out.push("## Map services", "", "| Service | Collections | Per server |", "|---|---|---|",
        ...count((r) => r.services, (x) => `${x.kind} (as ${x.from}, on the ${x.at})`), "");
    out.push("## Contents described", "", "| Extension content | Collections | Per server |", "|---|---|---|",
        ...count((r) => r.assets.filter((a) => a.content), (a) => `${a.content} (${a.kind})`), "");
    const data = all(["raster", "datacube", "vector", "point-cloud", "3d", "archive"]);
    out.push("## Coordinate reference of data assets, as the catalog states it", "", "| Statement | Collections | Per server |", "|---|---|---|",
        ...count(data, (a) => (a.crs.code ? `${a.crs.code.split(":")[0]} code, on the ${a.crs.source}` : a.crs.wkt2 || a.crs.projjson ? `${a.crs.wkt2 ? "WKT2" : "PROJJSON"} only, on the ${a.crs.source}`
            : a.crs.noCode ? "stated: no code" : "nothing stated")), "");
    out.push("## Can a browser reach the data assets?", "", "| Access | Collections | Per server |", "|---|---|---|", ...count(data, (a) => a.readable), "");
    out.push("## Size stated (`file:size`) for data assets", "", "| | Collections | Per server |", "|---|---|---|", ...count(data, (a) => (a.size ? "stated" : "not stated")), "");
    writeFileSync(new URL("./catalog-contents-results.md", import.meta.url), out.join("\n"));
});
