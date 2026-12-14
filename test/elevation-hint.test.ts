// Whether a collection is elevation, by what its metadata says (request 19): radar, climate, flood and derived-height
// collections that mention an elevation model are not terrain. The table is real collections, trimmed by
// spikes/record-elevation-fixtures.spike.ts; each `elevation` label is a judgement of ours from the title and the
// first sentence of the description, not something the catalogs say.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";
import {elevationHint, type StacCollectionJson, type StacItemJson} from "../src/index.js";
import {cogSources} from "../src/cog.js";
import {FIXTURES} from "./helpers.js";

interface Row extends StacCollectionJson { source: string; elevation: boolean }
const {collections} = JSON.parse(readFileSync(join(FIXTURES, "elevation-hint.json"), "utf8")) as { collections: Row[] };
const row = (id: string, source = "") => collections.find((c) => c.id === id && c.source.includes(source))!;
const col = (extra: Partial<StacCollectionJson>): StacCollectionJson => ({type: "Collection", stac_version: "1.0.0", id: "c", description: "", license: "proprietary", extent: {spatial: {bbox: [[-180, -90, 180, 90]]}, temporal: {interval: [[null, null]]}}, links: [], ...extra}) as StacCollectionJson;

describe("collections of real catalogs", () => {
    const yes = collections.filter((c) => c.elevation), no = collections.filter((c) => !c.elevation);
    it("has every collection of the report, in the group we judged it to be", () => {
        const ids = (rows: Row[]) => rows.map((c) => c.id).sort();
        expect(ids(yes)).toEqual(["3dep-seamless", "ch.swisstopo.swissalti3d", "ch.swisstopo.swissaltiregio", "ch.swisstopo.swisssurface3d-raster", "cop-dem-eea-10-laea-tif",
            "cop-dem-glo-30", "cop-dem-glo-30", "copernicus-dem", "ga_multi_ausbath_0", "ga_srtm_dem1sv1_0", "nasadem", "nidem"]);
        expect(ids(no)).toEqual(["3dep-lidar-copc", "3dep-lidar-hag", "ch.bafu.gefaehrdungskarte-oberflaechenabfluss", "ch.bafu.gewaesser-uferbestockung",
            "ch.bafu.gewaesser-uferbestockung_vegetation", "ch.bafu.wald-obere_waldgrenze", "ch.blw.erosion-fliesswegkarte", "ch.blw.hang_steillagen", "ch.blw.steil_terrassenlagen_rebbau",
            "ch.swisstopo.geologie-swissbedrock", "conus404", "deltares-floods", "sentinel-1-grd", "sentinel-1-rtc", "sentinel-2-l1c"]);
    });
    it.each(yes.map((c) => [`${c.id} (${new URL(c.source).host})`, c] as const))("is elevation: %s", (_, c) => {
        expect(elevationHint(c)).toEqual(expect.any(String));
    });
    it.each(no.map((c) => [`${c.id} (${new URL(c.source).host})`, c] as const))("is not elevation: %s", (_, c) => {
        expect(elevationHint(c)).toBeNull();
    });
    it("says which evidence it used, as text for people", () => {
        expect(elevationHint(row("ch.swisstopo.swissalti3d"))).toBe('its description says "digital elevation model"');
        expect(elevationHint(row("cop-dem-glo-30", "planetarycomputer"))).toBe('its keywords include "DEM"');
    });
});

describe("the description counts in its first sentence", () => {
    const hint = (description: string, extra: Partial<StacCollectionJson> = {}) => elevationHint(col({description, ...extra}));
    it("finds the product in the first sentence", () => {
        expect(hint("A digital terrain model of the country. Updated yearly.")).toBe('its description says "digital terrain model"');
    });
    it("ignores an elevation model named as an input in the second sentence", () => {
        expect(hint("Radiometrically corrected backscatter. Terrain-corrected with a digital elevation model.")).toBeNull();
    });
    it("does not end the sentence at an abbreviation or a version number", () => {
        expect(hint("Heights, e.g. 2 m grid of the digital terrain model v1.0. Another sentence.")).toBe('its description says "digital terrain model"');
        expect(hint("Heights of version v1.0 of the DEM. Another sentence.")).toBe('its description says "DEM"');
    });
    it("ends the sentence at a line break", () => {
        expect(hint("Land cover classes\nBased on a digital terrain model of the area.")).toBeNull();
    });
    it("reads a description with no full stop up to 300 characters", () => {
        expect(hint("A digital elevation model of the world with no full stop")).toBe('its description says "digital elevation model"');
        expect(hint(`${"Maps of land use ".repeat(25)} based on a digital elevation model`)).toBeNull();
    });
    it("is not fooled by a title that has a keyword (those win, as before)", () => {
        expect(hint("Radar. Corrected with a DEM.", {keywords: ["Elevation"]})).toBe('its keywords include "Elevation"');
        expect(hint("Backscatter.", {title: "Global DEM"})).toBe('its title says "DEM"');
    });
});

describe("radar", () => {
    const text = "A digital elevation model of the area, from radar.";
    it("gets no hint from its description, whether it says so by summaries or by assets", () => {
        expect(elevationHint(col({description: text, summaries: {"sar:polarizations": [["VV", "VH"]]}}))).toBeNull();
        expect(elevationHint(col({description: text, item_assets: {vv: {}, vh: {}}}))).toBeNull();
        expect(elevationHint(col({description: text, item_assets: {HH: {}}}))).toBeNull();
        expect(elevationHint(col({description: text}))).toEqual(expect.any(String));
    });
    it("is still elevation when a keyword or the title says so", () => {
        expect(elevationHint(col({keywords: ["DEM"], summaries: {"sar:polarizations": [["VV"]]}}))).toBe('its keywords include "DEM"');
        expect(elevationHint(col({title: "Radar DEM", summaries: {"sar:polarizations": [["VV"]]}}))).toBe('its title says "DEM"');
    });
});

describe("height above ground", () => {
    it("is a derived product, not terrain, by title or id", () => {
        expect(elevationHint(col({title: "Height above Ground", keywords: ["Elevation"]}))).toBeNull();
        expect(elevationHint(col({id: "lidar-height-above-ground", keywords: ["DEM"]}))).toBeNull();
        expect(elevationHint(col({title: "Above-ground level", description: "Elevation, DEM."}))).toBeNull();
    });
    it("keeps the other derived products out", () => {
        expect(elevationHint(col({title: "Canopy height", keywords: ["DSM"]}))).toBeNull();
        expect(elevationHint(col({title: "Hillshade", description: "Shaded relief of the digital elevation model."}))).toBeNull();
    });
});

describe("what cogSources reports", () => {
    const TIFF = "image/tiff; application=geotiff; profile=cloud-optimized";
    const item = (id: string, keys: string[]): StacItemJson => ({type: "Feature", stac_version: "1.0.0", id, geometry: null, bbox: [10, 45, 11, 46],
        properties: {datetime: "2024-06-01T10:00:00Z"}, links: [], assets: Object.fromEntries(keys.map((k) => [k, {href: `https://x.test/${id}/${k}.tif`, type: TIFF}]))});
    it("carries the hint for a terrain collection", () => {
        const {elevation} = cogSources([item("a", ["elevation"])], {collection: row("ch.swisstopo.swissalti3d")});
        expect(elevation).toEqual({reason: 'its description says "digital elevation model"'});
    });
    it("carries none for radar, so a reader does not open its polarizations as terrain", () => {
        const {elevation, bands} = cogSources([item("a", ["vv", "vh"])], {collection: row("sentinel-1-rtc")});
        expect(elevation).toBeUndefined();
        expect(bands.map((b) => b.name)).toEqual(["vv", "vh"]);
    });
});
