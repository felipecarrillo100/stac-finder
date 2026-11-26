// Spike: how do the test servers state the coordinate reference of their data? One item per collection: the
// projection extension fields (proj:code, proj:epsg, proj:wkt2, proj:projjson) on the item, on its data assets, in
// item_assets and summaries. Then, for COG assets, the GeoTIFF's own GeoKeys (EPSG code, user-defined or none), to see
// whether the file and the catalog agree and what the file says when the catalog says nothing.
// Writes projection.json and projection-results.md. geotiff.js is borrowed from the sibling ria-geotiff checkout.
// Run: npx vitest run --config spikes/vitest.config.ts spikes/projection.spike.ts
import {writeFileSync} from "node:fs";
import {it} from "vitest";
import {assetMediaType, isDataAsset, resolveAsset, StacClient, type StacItemJson} from "../src/index.js";
// @ts-expect-error: a spike-only import from the ria-geotiff checkout next to this repository.
import {fromUrl} from "../../geotifftilesetmodel/node_modules/geotiff/dist-module/geotiff.js";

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
const BUDGET_MS = 8 * 60_000;
const COG_PROBES_PER_SERVER = 40;   // GeoTIFF headers read per server: all collections the catalog leaves unclear first

type Holder = Record<string, unknown> | undefined;
const malformed: string[] = [];
interface Proj { code?: string | null; epsg?: number | null; wkt2?: boolean; projjson?: boolean; wkt2Name?: string }
interface Rec {
    server: string; collection: string; item?: string; error?: string;
    declaresExtension: boolean;
    itemProj: Proj; assetProj: Proj[]; itemAssetsProj: Proj[]; summaries: { code?: unknown[]; epsg?: unknown[] };
    distinctAssetCodes: string[];
    verdict: string;                 // how the catalog states it
    cog?: { key: string; geoKeys?: { projected?: number; geographic?: number; model?: number; citation?: string }; file?: string; error?: string };
}

const projOf = (h: Holder): Proj => {
    // Not every server sends objects here (a Copernicus collection has a string in item_assets): noted, not fatal.
    if (!h || typeof h !== "object" || Array.isArray(h)) { if (h !== undefined) malformed.push(JSON.stringify(h).slice(0, 60)); return {}; }
    const p: Proj = {};
    if ("proj:code" in h) p.code = h["proj:code"] as string | null;
    if ("proj:epsg" in h) p.epsg = h["proj:epsg"] as number | null;
    if (typeof h["proj:wkt2"] === "string" && (h["proj:wkt2"] as string).trim()) {
        p.wkt2 = true;
        p.wkt2Name = /^\s*\w+\s*\[\s*"([^"]*)"/.exec(h["proj:wkt2"] as string)?.[1];
    }
    if (h["proj:projjson"] && typeof h["proj:projjson"] === "object") p.projjson = true;
    return p;
};
const codeOf = (p: Proj): string | null | undefined =>
    typeof p.code === "string" ? p.code : typeof p.epsg === "number" ? `EPSG:${p.epsg}` : p.code === null || p.epsg === null ? null : undefined;

/** How a collection's sampled item states its reference: the most specific statement wins (asset over item). */
function verdictOf(item: Proj, assets: Proj[]): string {
    const all = [...assets, item];
    const codes = all.map(codeOf).filter((c): c is string => typeof c === "string");
    if (codes.length) {
        const authorities = [...new Set(codes.map((c) => c.split(":")[0].toUpperCase()))];
        return authorities.every((a) => a === "EPSG") ? "EPSG code" : `code of another authority (${authorities.filter((a) => a !== "EPSG").join(", ")})`;
    }
    const wkt = all.some((p) => p.wkt2), pj = all.some((p) => p.projjson);
    const nullCode = all.some((p) => codeOf(p) === null);
    if (wkt || pj) return `${nullCode ? "code null + " : ""}${[wkt && "WKT2", pj && "PROJJSON"].filter(Boolean).join(" + ")} only`;
    if (nullCode) return "code null, nothing else";
    return "nothing stated";
}

async function cogKeys(url: string, sign?: (u: string) => Promise<string>) {
    const href = sign ? await sign(url) : url;
    const tiff = await fromUrl(href, {blockSize: 65536, allowFullFile: false});
    const image = await tiff.getImage(0);
    const k = (typeof image.getGeoKeys === "function" ? image.getGeoKeys() : image.geoKeys) ?? {};
    const g = {projected: k.ProjectedCSTypeGeoKey, geographic: k.GeographicTypeGeoKey, model: k.GTModelTypeGeoKey,
        citation: k.GTCitationGeoKey ?? k.PCSCitationGeoKey ?? k.GeogCitationGeoKey};
    const code = g.projected ?? g.geographic;
    const file = code === undefined ? "no GeoKeys code" : code === 32767 ? "user-defined (32767)" : `EPSG:${code}`;
    return {geoKeys: g, file};
}

it("projection statements per server", async () => {
    const records: Rec[] = [];
    const problems: string[] = [];
    for (const s of SERVERS) {
        const start = Date.now();
        let client: StacClient;
        let docs: Awaited<ReturnType<StacClient["listCollections"]>>;
        try { client = await StacClient.connect(s.url, {timeoutMs: s.timeoutMs}); docs = await client.listCollections(); } catch (e) {
            problems.push(`${s.name}: ${(e as Error).message.slice(0, 160)}`); continue;
        }
        const recs: Rec[] = [];
        const items = new Map<Rec, StacItemJson>();
        let next = 0;
        const worker = async () => {
            while (next < docs.length && Date.now() - start < BUDGET_MS) {
                const d = docs[next++];
                const ia = (d as { item_assets?: Record<string, Holder> }).item_assets ?? {};
                const sm = (d.summaries ?? {}) as Record<string, unknown>;
                const rec: Rec = {server: s.name, collection: d.id, declaresExtension: false, itemProj: {}, assetProj: [],
                    itemAssetsProj: Object.values(ia).map(projOf).filter((p) => Object.keys(p).length),
                    summaries: {code: sm["proj:code"] as unknown[] | undefined, epsg: sm["proj:epsg"] as unknown[] | undefined},
                    distinctAssetCodes: [], verdict: "no item"};
                recs.push(rec);
                let item: StacItemJson | null;
                try { item = await client.sampleItem(d.id); } catch (e) { rec.error = (e as Error).message.slice(0, 120); continue; }
                if (!item) continue;
                rec.item = item.id;
                rec.declaresExtension = (item.stac_extensions ?? []).some((u) => /projection/.test(u));
                rec.itemProj = projOf(item.properties as Holder);
                const data = Object.entries(item.assets ?? {}).filter(([k, a]) => isDataAsset(k, a));
                rec.assetProj = data.map(([, a]) => projOf(a as unknown as Holder));
                rec.distinctAssetCodes = [...new Set(rec.assetProj.map((p) => codeOf(p) ?? codeOf(rec.itemProj)).filter((c): c is string => typeof c === "string"))];
                rec.verdict = verdictOf(rec.itemProj, rec.assetProj);
                items.set(rec, item);
            }
        };
        await Promise.all(Array.from({length: CONCURRENCY}, worker));
        // GeoTIFF headers: collections the catalog leaves unclear first, then some with a code (to compare).
        const withCog = [...items].filter(([, item]) => Object.values(item.assets ?? {}).some((a) => /^image\/tiff/.test(assetMediaType(a).mediaType ?? "")));
        const unclear = withCog.filter(([r]) => r.verdict !== "EPSG code");
        const clear = withCog.filter(([r]) => r.verdict === "EPSG code");
        const chosen = [...unclear, ...clear.slice(0, Math.max(5, COG_PROBES_PER_SERVER - unclear.length))].slice(0, COG_PROBES_PER_SERVER);
        let i = 0;
        await Promise.all(Array.from({length: CONCURRENCY}, async () => {
            while (i < chosen.length) {
                const [rec, item] = chosen[i++];
                const key = Object.entries(item.assets).find(([k, a]) => isDataAsset(k, a) && /^image\/tiff/.test(assetMediaType(a).mediaType ?? ""))?.[0];
                if (!key) continue;
                try {
                    const r = resolveAsset(item, key);
                    if (r.readable === "no" || r.readable === "needs-auth") { rec.cog = {key, error: r.reason ?? r.readable}; continue; }
                    rec.cog = {key, ...(await cogKeys(r.href, r.sign))};
                } catch (e) { rec.cog = {key, error: (e as Error).message.slice(0, 100)}; }
            }
        }));
        records.push(...recs);
        console.log(`${s.name}: ${recs.length} collections, ${items.size} items, ${chosen.length} COG headers, ${Math.round((Date.now() - start) / 1000)} s`);
    }
    writeFileSync(new URL("./projection.json", import.meta.url), JSON.stringify({recorded: new Date().toISOString(), problems, records}, null, 1));

    // Report.
    const out: string[] = [`# How the test servers state coordinate references (${new Date().toISOString().slice(0, 10)})`, "",
        "One item per collection. \"Catalog\" = the projection extension on the item or its data assets (asset values win).",
        "\"File\" = the GeoKeys of the first COG data asset. Raw records: `projection.json`.", ""];
    if (problems.length) out.push(`**Failed:** ${problems.join("; ")}`, "");
    if (malformed.length) out.push(`**Malformed (not objects) in item_assets, items or assets:** ${malformed.length}, e.g. ${[...new Set(malformed)].slice(0, 3).map((m) => `\`${m}\``).join(", ")}`, "");
    const servers = [...new Set(records.map((r) => r.server))];
    const verdicts = [...new Set(records.map((r) => r.verdict))].sort();
    out.push("## What the catalog states (collections)", "", `| Server | ${verdicts.join(" | ")} |`, `|---|${verdicts.map(() => "---|").join("")}`,
        ...servers.map((s) => `| ${s} | ${verdicts.map((v) => records.filter((r) => r.server === s && r.verdict === v).length || "").join(" | ")} |`), "");
    out.push("## Where the statement is", "", "| Server | on item only | on assets only | both | assets of one item in several CRS | declares extension |", "|---|---|---|---|---|---|");
    for (const s of servers) {
        const rs = records.filter((r) => r.server === s && r.item);
        const onItem = (r: Rec) => Object.keys(r.itemProj).length > 0, onAsset = (r: Rec) => r.assetProj.some((p) => Object.keys(p).length > 0);
        out.push(`| ${s} | ${rs.filter((r) => onItem(r) && !onAsset(r)).length} | ${rs.filter((r) => !onItem(r) && onAsset(r)).length} | ${rs.filter((r) => onItem(r) && onAsset(r)).length} | ${rs.filter((r) => r.distinctAssetCodes.length > 1).length} | ${rs.filter((r) => r.declaresExtension).length} |`);
    }
    out.push("", "## Codes used", "");
    const codes = new Map<string, number>();
    for (const r of records) for (const c of r.distinctAssetCodes) codes.set(c, (codes.get(c) ?? 0) + 1);
    const byAuthority = new Map<string, number>();
    for (const [c, n] of codes) byAuthority.set(c.split(":")[0], (byAuthority.get(c.split(":")[0]) ?? 0) + n);
    out.push(`By authority: ${[...byAuthority].map(([a, n]) => `${a} ${n}`).join(", ")}.`, "",
        "Non-EPSG codes: " + ([...codes].filter(([c]) => !/^EPSG:/i.test(c)).map(([c, n]) => `\`${c}\` ×${n}`).join(", ") || "none"), "");
    out.push("## The file (COG GeoKeys) against the catalog", "", "| Server | Catalog says | File says | Collections |", "|---|---|---|---|");
    const pairs = new Map<string, number>();
    for (const r of records.filter((x) => x.cog)) {
        const file = r.cog!.error ? `not read (${r.cog!.error.slice(0, 50)})` : r.cog!.file!;
        const agree = r.verdict === "EPSG code" && !r.cog!.error ? (r.distinctAssetCodes.includes(file) ? "the same EPSG code" : `${file} (catalog ${r.distinctAssetCodes.join(", ")})`) : file;
        const key = `${r.server} | ${r.verdict} | ${agree}`;
        pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
    out.push(...[...pairs].sort().map(([k, n]) => `| ${k} | ${n} |`), "");
    out.push("## Collections without an EPSG code in the catalog", "",
        ...records.filter((r) => r.item && r.verdict !== "EPSG code").map((r) =>
            `- ${r.server} \`${r.collection}\`: ${r.verdict}${r.itemProj.wkt2Name || r.assetProj.find((p) => p.wkt2Name)?.wkt2Name ? ` (WKT name "${r.itemProj.wkt2Name ?? r.assetProj.find((p) => p.wkt2Name)?.wkt2Name}")` : ""}${r.cog ? `; file: ${r.cog.error ? `not read (${r.cog.error.slice(0, 40)})` : `${r.cog.file}${r.cog.geoKeys?.citation ? ` "${String(r.cog.geoKeys.citation).slice(0, 60)}"` : ""}`}` : ""}`), "");
    writeFileSync(new URL("./projection-results.md", import.meta.url), out.join("\n"));
});
