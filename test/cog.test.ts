// From items to the sources a COG reader opens: the hand-off of stac-finder/cog.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";
import {StacFinderError, type StacCollectionJson, type StacItemJson} from "../src/index.js";
import {cogSources, isCategoricalAsset} from "../src/cog.js";
import {FIXTURES} from "./helpers.js";

const {cases} = JSON.parse(readFileSync(join(FIXTURES, "band-naming.json"), "utf8")) as { cases: { source: string; item: StacItemJson }[] };
const real = (source: string) => cases.filter((c) => c.source === source).map((c) => c.item);

const TIFF = "image/tiff; application=geotiff; profile=cloud-optimized";
function item(id: string, assets: Record<string, Record<string, unknown>>, properties: Record<string, unknown> = {}): StacItemJson {
    return {type: "Feature", stac_version: "1.0.0", id, geometry: null, bbox: [10, 45, 11, 46], properties: {datetime: "2024-06-01T10:00:00Z", ...properties},
        links: [], assets: assets as StacItemJson["assets"]};
}
const s2 = (id: string, date = "2024-06-01T10:00:00Z", extra: Record<string, unknown> = {}) => item(id, {
    red: {href: `https://e84.test/${id}/B04.tif`, type: TIFF, title: "Red", "eo:bands": [{name: "B04", common_name: "red", center_wavelength: 0.665}],
        "raster:bands": [{scale: 0.0001, offset: -0.1, nodata: 0, data_type: "uint16"}]},
    green: {href: `https://e84.test/${id}/B03.tif`, type: TIFF, "eo:bands": [{name: "B03", common_name: "green"}]},
    blue: {href: `https://e84.test/${id}/B02.tif`, type: TIFF, "eo:bands": [{name: "B02", common_name: "blue"}]},
    nir: {href: `https://e84.test/${id}/B08.tif`, type: TIFF, "eo:bands": [{name: "B08", common_name: "nir"}]},
    scl: {href: `https://e84.test/${id}/SCL.tif`, type: TIFF, roles: ["data"]},
    "red-jp2": {href: `https://e84.test/${id}/B04.jp2`, type: "image/jp2", "eo:bands": [{name: "B04", common_name: "red"}]},
    thumbnail: {href: `https://e84.test/${id}/t.jpg`, type: "image/jpeg", roles: ["thumbnail"]},
}, {datetime: date, ...extra});

describe("cogSources: the files of items, described for a COG reader", () => {
    it("gives one source per GeoTIFF data asset, with the band described once", () => {
        const {sources, from, bands, skipped, periods, elevation} = cogSources([s2("a")]);
        expect(from).toEqual(["red", "green", "blue", "nir", "scl"].map((key) => ({item: "a", key})));
        expect(sources[0]).toEqual({url: "https://e84.test/a/B04.tif", access: "none", nodata: 0,
            bands: [{name: "red", band: 1, role: "red", aliases: ["B04"], title: "Red", wavelength: 0.665, dataType: "uint16", scale: 0.0001, offset: -0.1}]});
        // Plain JSON: it can be saved, sent and shown.
        expect(JSON.parse(JSON.stringify(sources))).toEqual(sources);
        // True colour is opened at once; the rest when a style first reads it.
        expect(sources.map((s) => [s.bands[0].name, s.lazy ?? false])).toEqual([["red", false], ["green", false], ["blue", false], ["nir", true], ["scl", true]]);
        expect(bands).toEqual([{name: "red", role: "red", aliases: ["B04"], title: "Red", open: true}, {name: "green", role: "green", aliases: ["B03"], open: true},
            {name: "blue", role: "blue", aliases: ["B02"], open: true}, {name: "nir", role: "nir", aliases: ["B08"], open: false}, {name: "scl", open: false}]);
        // Classes are resampled with nearest neighbour; continuous values say nothing (the reader's default).
        expect(sources.map((s) => s.resampling)).toEqual([undefined, undefined, undefined, undefined, "nearest"]);
        expect([skipped, periods, elevation]).toEqual([[], undefined, undefined]);
    });

    it("opens the bands asked for, by name, alias or role; the first band when true colour is not there", () => {
        const lazy = (open?: string[] | "all") => cogSources([s2("a")], open ? {open} : {}).sources.filter((s) => !s.lazy).map((s) => s.bands[0].name);
        expect(lazy(["nir", "B04"])).toEqual(["red", "nir"]);
        expect(lazy("all")).toEqual(["red", "green", "blue", "nir", "scl"]);
        expect(lazy(["nope"])).toEqual(["red"]);
        const dem = item("d", {elevation: {href: "https://x.test/dem.tif", type: TIFF}, slope: {href: "https://x.test/slope.tif", type: TIFF}});
        const r = cogSources([dem]);
        expect(r.sources.map((s) => s.lazy ?? false)).toEqual([false, true]);
        expect(r.elevation).toEqual({reason: 'its items have an asset "elevation"'});
    });

    it("makes a mosaic of the same asset of several items: by area when the catalog says where the files are", () => {
        const tiles = [0, 1, 2].map((i) => s2(`t${i}`, "2024-06-01T10:00:00Z", {"proj:code": "EPSG:32632", "proj:bbox": [i * 1000, 0, (i + 1) * 1000, 1000], "proj:shape": [100, 100]}));
        const {sources, reference} = cogSources(tiles);
        const reds = sources.filter((s) => s.bands[0].name === "red");
        expect(reds.map((s) => [s.lazy ?? false, s.extent, s.resolution, s.crsName])).toEqual([
            [false, [0, 0, 1000, 1000], [10, 10], "EPSG:32632"], [true, [1000, 0, 2000, 1000], [10, 10], "EPSG:32632"], [true, [2000, 0, 3000, 1000], [10, 10], "EPSG:32632"]]);
        expect(reference).toBe("EPSG:32632");
        // Without a stated place a tile must be opened to know where it is.
        const blind = cogSources([s2("a"), s2("b")]).sources.filter((s) => s.bands[0].name === "red");
        expect(blind.map((s) => [s.lazy ?? false, s.extent])).toEqual([[false, undefined], [false, undefined]]);
    });

    it("reads the place and the pixel size from proj:transform, and prefers the asset to the item", () => {
        const it1 = s2("a", "2024-06-01T10:00:00Z", {"proj:epsg": 32633, "proj:transform": [10, 0, 500000, 0, -10, 4600000], "proj:shape": [200, 300]});
        Object.assign(it1.assets.nir, {"proj:code": "EPSG:32633", "proj:bbox": [0, 0, 600, 400, 0, 0].slice(0, 4), "proj:transform": [20, 0, 0, 0, -20, 400]});
        const {sources} = cogSources([it1]);
        expect([sources[0].extent, sources[0].resolution, sources[0].crsName]).toEqual([[500000, 4598000, 503000, 4600000], [10, 10], "EPSG:32633"]);
        expect([sources[3].extent, sources[3].resolution]).toEqual([[0, 0, 600, 400], [20, 20]]);
    });

    it("groups items by period for a time series: the period shown first is opened, the others wait", () => {
        const items = [s2("jun-a", "2024-06-03T10:00:00Z"), s2("jul", "2024-07-04T10:00:00Z"), s2("jun-b", "2024-06-20T10:00:00Z")];
        const {sources, periods, bands} = cogSources(items, {per: "month", open: ["red"]});
        expect(periods).toEqual(["2024-06", "2024-07"]);
        expect(sources.filter((s) => s.bands[0].name === "red").map((s) => [s.period, s.lazy ?? false])).toEqual([["2024-06", true], ["2024-07", false], ["2024-06", true]]);
        expect(bands.map((b) => b.name)).toEqual(["red", "green", "blue", "nir", "scl"]);   // each band once, whatever the periods
        expect(cogSources(items).sources.every((s) => s.period === undefined)).toBe(true);
    });

    it("carries the catalog's statistics, so that a first stretch needs no pixels", () => {
        const withStats = item("s", {dem: {href: "https://x.test/dem.tif", type: TIFF, "raster:bands": [{data_type: "float32", unit: "m",
            statistics: {minimum: 193.4, maximum: 4634, mean: 1307.2, stddev: 809.5, valid_percent: 99},
            histogram: {count: 4, min: 193.4, max: 4634, buckets: [10, 30, 20, 5]}}]}});
        expect(cogSources([withStats]).sources[0].bands[0]).toEqual({name: "dem", band: 1, unit: "m", dataType: "float32",
            statistics: {minimum: 193.4, maximum: 4634, mean: 1307.2, stddev: 809.5, histogram: {min: 193.4, max: 4634, counts: [10, 30, 20, 5]}}});
        const bad = item("s", {dem: {href: "https://x.test/dem.tif", type: TIFF, "raster:bands": [{statistics: {minimum: 5, maximum: 1}}]}});
        expect(cogSources([bad]).sources[0].bands[0].statistics).toBeUndefined();
    });

    it("names the bands of a multiband asset, and takes names and roles the catalog does not give", () => {
        const [naip] = real("Planetary Computer NAIP");
        const r = cogSources([naip]);
        expect(r.sources).toHaveLength(1);
        expect(r.sources[0].bands.map((b) => [b.name, b.band, b.role])).toEqual([["image_Red", 1, "red"], ["image_Green", 2, "green"], ["image_Blue", 3, "blue"], ["image_NIR", 4, "nir"]]);
        expect(r.sources[0].lazy).toBeUndefined();
        const cbers = item("cb", {tci: {href: "https://x.test/tci.tif", type: TIFF, roles: ["data"]}});
        expect(cogSources([cbers], {names: {tci: ["r", "g", "b"]}, roles: {tci: ["red", "green", "blue"]}}).sources[0].bands)
            .toEqual([{name: "r", band: 1, role: "red"}, {name: "g", band: 2, role: "green"}, {name: "b", band: 3, role: "blue"}]);
    });

    it("decides class bands from the catalog first, then the key, and lets the application say otherwise", () => {
        const c = item("c", {
            map: {href: "https://x.test/map.tif", type: TIFF, "classification:classes": [{value: 10}]},
            qa: {href: "https://x.test/qa.tif", type: TIFF, roles: ["cloud", "cloud-shadow"]},
            scl: {href: "https://x.test/scl.tif", type: TIFF, roles: ["data"]},
            red: {href: "https://x.test/red.tif", type: TIFF, "eo:bands": [{common_name: "red"}]},
        });
        expect(Object.keys(c.assets).map((k) => isCategoricalAsset(k, c.assets[k]))).toEqual([true, true, true, false]);
        expect(cogSources([c]).sources.map((s) => s.resampling)).toEqual(["nearest", "nearest", "nearest", undefined]);
        expect(cogSources([c], {resampling: {scl: "bilinear", red: "nearest"}}).sources.map((s) => s.resampling)).toEqual(["nearest", "nearest", "bilinear", "nearest"]);
    });

    it("names the signer of a file that needs signing, and leaves the URL unsigned", () => {
        // The recorded item is trimmed: its self link says where it is from, as a search result does.
        const pc = {...real("Planetary Computer Sentinel-2")[0], links: [{rel: "self", href: "https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-2-l2a/items/x"}]};
        const {sources} = cogSources([pc]);
        expect(sources.every((s) => s.sign === "planetary-computer" && s.access === "none" && !s.url.includes("sig="))).toBe(true);
        expect(sources.filter((s) => !s.lazy).map((s) => s.bands[0].name)).toEqual(["B02", "B03", "B04"]);   // true colour, by role
        // A signer without an id is handed over as its function.
        const anonymous = {matches: (url: string) => url.startsWith("https://e84.test/"), sign: async (url: string) => `${url}?k=1`};
        const signed = cogSources([s2("a")], {signers: [anonymous]}).sources[0];
        expect(typeof signed.sign).toBe("function");
        expect(cogSources([s2("a")], {signers: []}).sources[0].sign).toBeUndefined();
    });

    it("says access none for discovered files, or carries the application's hook", () => {
        const hook = () => ({requestHeaders: {Authorization: "Bearer storage"}});
        expect(cogSources([s2("a")]).sources.every((s) => s.access === "none")).toBe(true);
        expect(cogSources([s2("a")], {access: hook}).sources.every((s) => s.access === hook)).toBe(true);
    });

    it("leaves out what cannot be read or does not fit, and says why", () => {
        const mixed = item("m", {
            red: {href: "https://x.test/red.tif", type: TIFF},
            pays: {href: "s3://usgs/x.tif", type: TIFF, "storage:requester_pays": true},
            s3: {href: "s3://bucket/y.tif", type: TIFF},
        });
        const r = cogSources([mixed], {assets: ["red", "pays", "s3", "gone"]});
        expect(r.sources.map((s) => s.url)).toEqual(["https://x.test/red.tif"]);
        expect(r.skipped).toEqual([{item: "m", key: "gone", reason: {code: "cog.no-such-asset"}}, {item: "m", key: "pays", reason: {code: "access.requester-pays"}},
            {item: "m", key: "s3", reason: {code: "access.no-http-url", params: {scheme: "s3"}}}]);
        // Two UTM zones: the most frequent reference stays.
        const zones = [s2("a", undefined, {"proj:code": "EPSG:32632"}), s2("b", undefined, {"proj:code": "EPSG:32632"}), s2("c", undefined, {"proj:code": "EPSG:32633"})];
        const z = cogSources(zones, {assets: ["red"]});
        expect([z.reference, z.from.map((f) => f.item)]).toEqual(["EPSG:32632", ["a", "b"]]);
        expect(z.skipped).toEqual([{item: "c", key: "red", reason: {code: "cog.other-reference", params: {reference: "EPSG:32633", kept: "EPSG:32632"}}}]);
    });

    it("refuses items without a readable GeoTIFF, saying what they hold instead", () => {
        const vector = item("v", {data: {href: "https://x.test/d.gpkg", type: "application/geopackage+sqlite3"}, zip: {href: "https://x.test/d.zip", type: "application/zip"}});
        let error: unknown;
        try { cogSources([vector]); } catch (e) { error = e; }
        expect(error).toBeInstanceOf(StacFinderError);
        expect(error).toMatchObject({code: "cog.no-geotiff", params: {held: ["data (application/geopackage+sqlite3)", "zip (application/zip)"]}});
        expect((error as Error).message).toMatch(/they hold data \(application\/geopackage\+sqlite3\), zip/);
        expect(() => cogSources([])).toThrow(/at least one item/);
    });

    it("takes the reference and the elevation hint from the collection when the items say nothing", () => {
        const collection = {type: "Collection", id: "dem", title: "Digital terrain model", description: "Heights", keywords: ["DEM"], license: "x",
            extent: {spatial: {bbox: [[5, 45, 11, 48]]}, temporal: {interval: [[null, null]]}}, links: [],
            item_assets: {data: {type: TIFF, "proj:code": "EPSG:2056"}}} as unknown as StacCollectionJson;
        const tile = item("t", {data: {href: "https://x.test/t.tif", type: TIFF}});
        const r = cogSources([tile], {collection});
        expect([r.sources[0].crsName, r.reference, r.elevation]).toEqual(["EPSG:2056", "EPSG:2056", {reason: 'its keywords include "DEM"'}]);
    });

    it("gives the tiles of a mosaic the same band names, on real per-tile keys", () => {
        const tiles = real("swisstopo swissALTI3D");
        const r = cogSources(tiles);
        expect(new Set(r.sources.filter((_, i) => r.from[i].key.includes("_0.5_")).map((s) => s.bands[0].name)).size).toBe(1);
        expect(r.bands.map((b) => b.name)).toEqual(["_0_5_2056_5728_tif", "_2_2056_5728_tif"]);
        expect(cogSources(tiles, {assets: ["2_2056_5728.tif"]}).sources).toHaveLength(tiles.length);   // chosen by the key without the item id
    });

    it("describes real items of four catalogs so that a style by roles finds one band each", () => {
        for (const source of ["Planetary Computer Sentinel-2", "Earth Search Sentinel-2", "INPE Sentinel-2 cube", "Planetary Computer Landsat"]) {
            const r = cogSources(real(source));
            for (const role of ["red", "green", "blue", "nir", "swir16"]) {
                expect(r.bands.filter((b) => b.role === role || b.name === role).length, `${source} ${role}`).toBeGreaterThanOrEqual(1);
                expect(r.bands.filter((b) => b.role === role).length, `${source} ${role}`).toBeLessThanOrEqual(1);
            }
            expect(r.sources.some((s) => !s.lazy), source).toBe(true);
            expect(r.sources.every((s) => s.bands.every((b) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(b.name))), source).toBe(true);
        }
    });
});
