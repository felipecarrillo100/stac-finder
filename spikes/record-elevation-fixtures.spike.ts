// Records real collections for test/elevation-hint.test.ts (test/fixtures/elevation-hint.json): the ones
// request 19 listed and the ones a survey of 1,397 collections of nine catalogs found, 17 that are elevation and 14
// that are not but mention an elevation model in their description.
// The `elevation` label of each is a judgement of ours, made from its title and the first sentence of its description
// (is the collection a height model or bathymetry?); it is not read from the catalog.
// The description is kept whole: the rule depends on where in it a match falls, so cutting it would change the answer.
// Run: npx vitest run --config spikes/vitest.config.ts spikes/record-elevation-fixtures.spike.ts
import {existsSync, readFileSync, writeFileSync} from "node:fs";
import {it} from "vitest";
import {StacClient, type StacCollectionJson} from "../src/index.js";

const PC = "https://planetarycomputer.microsoft.com/api/stac/v1", SWISS = "https://data.geo.admin.ch/api/stac/v1";
const CDSE = "https://stac.dataspace.copernicus.eu/v1", ES = "https://earth-search.aws.element84.com/v1";
const DEA = "https://explorer.dea.ga.gov.au/stac", EOAPI = "https://stac.eoapi.dev";
const CASES: { url: string; id: string; elevation: boolean }[] = [
    {url: SWISS, id: "ch.swisstopo.swissalti3d", elevation: true},
    {url: SWISS, id: "ch.swisstopo.swissaltiregio", elevation: true},
    {url: SWISS, id: "ch.swisstopo.swisssurface3d-raster", elevation: true},
    {url: DEA, id: "nidem", elevation: true},
    {url: DEA, id: "ga_srtm_dem1sv1_0", elevation: true},
    {url: DEA, id: "ga_multi_ausbath_0", elevation: true},
    {url: PC, id: "cop-dem-glo-30", elevation: true},
    {url: ES, id: "cop-dem-glo-30", elevation: true},
    {url: PC, id: "nasadem", elevation: true},
    {url: PC, id: "3dep-seamless", elevation: true},
    {url: EOAPI, id: "copernicus-dem", elevation: true},
    {url: CDSE, id: "cop-dem-eea-10-laea-tif", elevation: true},
    {url: PC, id: "sentinel-1-rtc", elevation: false},
    {url: PC, id: "sentinel-1-grd", elevation: false},
    {url: PC, id: "3dep-lidar-copc", elevation: false},
    {url: PC, id: "3dep-lidar-hag", elevation: false},
    {url: PC, id: "conus404", elevation: false},
    {url: PC, id: "deltares-floods", elevation: false},
    {url: SWISS, id: "ch.bafu.gefaehrdungskarte-oberflaechenabfluss", elevation: false},
    {url: SWISS, id: "ch.bafu.gewaesser-uferbestockung", elevation: false},
    {url: SWISS, id: "ch.bafu.gewaesser-uferbestockung_vegetation", elevation: false},
    {url: SWISS, id: "ch.bafu.wald-obere_waldgrenze", elevation: false},
    {url: SWISS, id: "ch.blw.erosion-fliesswegkarte", elevation: false},
    {url: SWISS, id: "ch.blw.hang_steillagen", elevation: false},
    {url: SWISS, id: "ch.blw.steil_terrassenlagen_rebbau", elevation: false},
    {url: SWISS, id: "ch.swisstopo.geologie-swissbedrock", elevation: false},
    {url: CDSE, id: "sentinel-2-l1c", elevation: false},
];

it("records elevation-hint fixtures", async () => {
    // A server that refuses today (DEA Australia answers 202 to a bot check now and then) keeps its recorded row, so
    // running again later fills the gaps without losing the rest.
    const file = new URL("../test/fixtures/elevation-hint.json", import.meta.url);
    const before = new Map<string, Record<string, unknown>>((existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).collections as Record<string, unknown>[] : []).map((r) => [`${r.source} ${r.id}`, r]));
    const out: Record<string, unknown>[] = [];
    const clients = new Map<string, StacClient>();
    for (const c of CASES) {
        try {
            if (!clients.has(c.url)) clients.set(c.url, await StacClient.connect(c.url));
            // Some servers answer 202 with an empty body while they think about a bot check: ask again a few times.
            let doc: StacCollectionJson | undefined;
            for (let attempt = 0; !doc; attempt++) {
                try { doc = await clients.get(c.url)!.collectionJson(c.id) as StacCollectionJson; }
                catch (e) { if (attempt >= 4) throw e; await new Promise((r) => setTimeout(r, 3000 * (attempt + 1))); }
            }
            out.push({id: c.id, source: c.url, elevation: c.elevation, title: doc.title, keywords: doc.keywords,
                summaries: Object.fromEntries(Object.keys(doc.summaries ?? {}).filter((k) => k.startsWith("sar:")).map((k) => [k, []])),
                item_assets: Object.fromEntries(Object.keys(doc.item_assets ?? {}).map((k) => [k, {}])), description: doc.description ?? ""});
        } catch (e) {
            const kept = before.get(`${c.url} ${c.id}`);
            if (kept) out.push({...kept, elevation: c.elevation});
            process.stderr.write(`FAILED ${c.id} (${c.url})${kept ? ", kept the earlier recording" : ""}: ${e instanceof Error ? e.message.slice(0, 120) : e}\n`);
        }
    }
    writeFileSync(file, JSON.stringify({recorded: new Date().toISOString().slice(0, 10), collections: out}, null, 2) + "\n");
    process.stderr.write(`${out.length} of ${CASES.length} recorded\n`);
});
