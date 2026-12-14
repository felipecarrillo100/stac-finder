// From items to the sources a COG reader opens: the hand-off of stac-finder/cog.
import {existsSync, readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";
import {StacFinderError, type StacCollectionJson, type StacItemJson} from "../src/index.js";
import {cogSources, isCategoricalAsset, type CogSource, type CogSourcesOptions, type CogSpec} from "../src/cog.js";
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

/** The sources of a spec as a reader opens them: its defaults and band descriptions applied to each. */
function expanded(spec: CogSpec): CogSource[] {
    return spec.sources.map((x) => ({...spec.defaults, ...x, bands: x.bands.map((b) => ({...spec.bandDescriptions?.[b.name], ...b}))}) as CogSource);
}
/** cogSources, with `sources` as a reader sees them. */
const cog = (items: StacItemJson[], options?: CogSourcesOptions) => {
    const result = cogSources(items, options);
    return {...result, sources: expanded(result.spec)};
};

describe("cogSources says when bands are not stated (cog.bands-not-stated) and when files are one image at several resolutions (cog.resolutions-of-one-image)", () => {
    const notes = (items: StacItemJson[], options?: CogSourcesOptions) => cogSources(items, options).notes.filter((n) => /bands-not-stated|resolutions-of-one-image/.test(n.code));

    it("says both of swisstopo SWISSIMAGE: a 2 m and a 0.1 m file of an item, no bands stated", () => {
        const items = real("swisstopo SWISSIMAGE");
        const result = notes(items);
        expect(result.map((n) => n.code)).toEqual(["cog.bands-not-stated", "cog.resolutions-of-one-image"]);
        expect(result[1].params).toMatchObject({gsd: [0.1, 2], items: items.length});
        expect(result[1].params!.assets).toEqual(expect.arrayContaining([expect.stringMatching(/_2_2056\.tif$/), expect.stringMatching(/_0\.1_2056\.tif$/)]));
        expect(result[0].params).toMatchObject({count: 2, example: expect.stringMatching(/\.tif$/)});   // the two opened at once, one per item
    });

    it("says both of swissALTI3D (0.5 m and 2 m of a terrain model), and the zipped copies are not read as a third resolution", () => {
        const result = notes(real("swisstopo swissALTI3D"));
        expect(result.map((n) => n.code)).toEqual(["cog.bands-not-stated", "cog.resolutions-of-one-image"]);
        expect(result[1].params).toMatchObject({gsd: [0.5, 2]});
    });

    it("keeps the sources it gave: the notes add words, not files or names", () => {
        const [a] = real("swisstopo SWISSIMAGE");
        const plain = cogSources([a]);
        expect(plain.spec.sources.flatMap((x) => x.bands.map((b) => b.name))).toEqual(["_2_2056_tif", "_0_1_2056_tif"]);
    });

    it("says no resolutions when one file was asked for", () => {
        const [a] = real("swisstopo SWISSIMAGE");
        const one = Object.keys(a.assets).find((k) => /_2_2056\.tif$/.test(k))!;
        expect(notes([a], {assets: [one]}).map((n) => n.code)).toEqual(["cog.bands-not-stated"]);
    });

    it("says neither of the real Sentinel-2, Landsat, NAIP and INPE items, whose bands are stated (or whose unstated files are not opened at once)", () => {
        for (const source of ["Planetary Computer Sentinel-2", "Earth Search Sentinel-2", "INPE Sentinel-2 cube", "Planetary Computer Landsat", "Planetary Computer NAIP"]) {
            expect(notes(real(source)), source).toEqual([]);
        }
    });

    it("does not take different products at different resolutions for one image: the names differ (Sentinel-2's AOT, SCL, WVP)", () => {
        const products = item("p", {
            aot: {href: "https://x.test/AOT.tif", type: TIFF, gsd: 10, title: "Aerosol optical thickness"},
            scl: {href: "https://x.test/SCL.tif", type: TIFF, gsd: 20, title: "Scene classification"},
        });
        expect(notes([products]).map((n) => n.code)).toEqual(["cog.bands-not-stated"]);
    });

    it("does not say resolutions for the same resolution twice, nor when the bands are stated", () => {
        const twice = item("t", {"a_10_x.tif": {href: "https://x.test/a_10_x.tif", type: TIFF, gsd: 10}, "b_10_x.tif": {href: "https://x.test/b_10_x.tif", type: TIFF, gsd: 10}});
        expect(notes([twice]).map((n) => n.code)).toEqual(["cog.bands-not-stated"]);
        const stated = item("s", {
            "img_2_x.tif": {href: "https://x.test/img_2_x.tif", type: TIFF, gsd: 2, "eo:bands": [{name: "r", common_name: "red"}]},
            "img_0.1_x.tif": {href: "https://x.test/img_0.1_x.tif", type: TIFF, gsd: 0.1, "eo:bands": [{name: "r", common_name: "red"}]},
        });
        expect(notes([stated])).toEqual([]);
    });
});

describe("cogSources says when it chose one band to open (cog.opened-first-band)", () => {
    const note = (items: StacItemJson[], options?: CogSourcesOptions) => cogSources(items, options).notes.find((n) => n.code === "cog.opened-first-band");
    const dem = item("d", {elevation: {href: "https://x.test/dem.tif", type: TIFF}, slope: {href: "https://x.test/slope.tif", type: TIFF}});

    it("says it, with the band opened and how many there are, when true colour is not there", () => {
        expect(note([dem])).toEqual({code: "cog.opened-first-band", params: {band: "elevation", bands: 2}});
    });

    it("says what was asked for when nothing of it was found", () => {
        expect(note([dem], {open: ["nope", "red"]})).toEqual({code: "cog.opened-first-band", params: {band: "elevation", bands: 2, asked: ["nope", "red"]}});
        expect(note([s2("a")], {open: ["nope"]})).toEqual({code: "cog.opened-first-band", params: {band: "red", bands: 5, asked: ["nope"]}});
    });

    it("is silent when the choice was not the library's: true colour, bands asked for, all of them, or one band only", () => {
        expect(note([s2("a")])).toBeUndefined();
        expect(note([dem], {open: ["slope"]})).toBeUndefined();
        expect(note([dem], {open: "all"})).toBeUndefined();
        expect(note([item("one", {elevation: {href: "https://x.test/dem.tif", type: TIFF}})])).toBeUndefined();
    });

    it("is said once, for the items of a mosaic or a series", () => {
        expect(cogSources([dem, item("e", {elevation: {href: "https://x.test/e.tif", type: TIFF}, slope: {href: "https://x.test/s.tif", type: TIFF}})], {})
            .notes.filter((n) => n.code === "cog.opened-first-band")).toHaveLength(1);
    });
});

describe("cogSources: the files of items, described for a COG reader", () => {
    it("gives one source per GeoTIFF data asset, with the band described once", () => {
        const {sources, from, bands, skipped, periods, elevation} = cog([s2("a")]);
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
        const lazy = (open?: string[] | "all") => cog([s2("a")], open ? {open} : {}).sources.filter((s) => !s.lazy).map((s) => s.bands[0].name);
        expect(lazy(["nir", "B04"])).toEqual(["red", "nir"]);
        expect(lazy("all")).toEqual(["red", "green", "blue", "nir", "scl"]);
        expect(lazy(["nope"])).toEqual(["red"]);
        const dem = item("d", {elevation: {href: "https://x.test/dem.tif", type: TIFF}, slope: {href: "https://x.test/slope.tif", type: TIFF}});
        const r = cog([dem]);
        expect(r.sources.map((s) => s.lazy ?? false)).toEqual([false, true]);
        expect(r.elevation).toEqual({reason: 'its items have an asset "elevation"'});
    });

    it("makes a mosaic of the same asset of several items: every tile of the bands shown is opened at once", () => {
        const tiles = [0, 1, 2].map((i) => s2(`t${i}`, "2024-06-01T10:00:00Z", {"proj:code": "EPSG:32632", "proj:bbox": [i * 1000, 0, (i + 1) * 1000, 1000], "proj:shape": [100, 100]}));
        const {sources, reference} = cog(tiles);
        const of = (name: string) => sources.filter((s) => s.bands[0].name === name).map((s) => [s.lazy ?? false, s.crsName]);
        // A mosaic is all of its tiles: none waits, whatever the catalog says about where each one is.
        expect(of("red")).toEqual([[false, "EPSG:32632"], [false, "EPSG:32632"], [false, "EPSG:32632"]]);
        // The bands no style reads yet wait, in every tile.
        expect(of("nir")).toEqual([[true, "EPSG:32632"], [true, "EPSG:32632"], [true, "EPSG:32632"]]);
        expect(reference).toBe("EPSG:32632");
        // Where a file is and how fine it is are the file's to say: the sources carry neither.
        expect(sources.every((s) => !("extent" in s) && !("resolution" in s))).toBe(true);
    });

    it("groups items by period for a time series: the period shown first is opened, the others wait", () => {
        const items = [s2("jun-a", "2024-06-03T10:00:00Z"), s2("jul", "2024-07-04T10:00:00Z"), s2("jun-b", "2024-06-20T10:00:00Z")];
        const {sources, periods, bands} = cog(items, {per: "month", open: ["red"]});
        expect(periods).toEqual(["2024-06", "2024-07"]);
        expect(sources.filter((s) => s.bands[0].name === "red").map((s) => [s.period, s.lazy ?? false])).toEqual([["2024-06", true], ["2024-07", false], ["2024-06", true]]);
        expect(bands.map((b) => b.name)).toEqual(["red", "green", "blue", "nir", "scl"]);   // each band once, whatever the periods
        expect(cog(items).sources.every((s) => s.period === undefined)).toBe(true);
    });

    it("carries the catalog's statistics, so that a first stretch needs no pixels", () => {
        const withStats = item("s", {dem: {href: "https://x.test/dem.tif", type: TIFF, "raster:bands": [{data_type: "float32", unit: "m",
            statistics: {minimum: 193.4, maximum: 4634, mean: 1307.2, stddev: 809.5, valid_percent: 99},
            histogram: {count: 4, min: 193.4, max: 4634, buckets: [10, 30, 20, 5]}}]}});
        expect(cog([withStats]).sources[0].bands[0]).toEqual({name: "dem", band: 1, unit: "m", dataType: "float32",
            statistics: {minimum: 193.4, maximum: 4634, mean: 1307.2, stddev: 809.5, histogram: {min: 193.4, max: 4634, counts: [10, 30, 20, 5]}}});
        const bad = item("s", {dem: {href: "https://x.test/dem.tif", type: TIFF, "raster:bands": [{statistics: {minimum: 5, maximum: 1}}]}});
        expect(cog([bad]).sources[0].bands[0].statistics).toBeUndefined();
    });

    it("names the bands of a multiband asset, and takes names and roles the catalog does not give", () => {
        const [naip] = real("Planetary Computer NAIP");
        const r = cog([naip]);
        expect(r.sources).toHaveLength(1);
        expect(r.sources[0].bands.map((b) => [b.name, b.band, b.role])).toEqual([["image_Red", 1, "red"], ["image_Green", 2, "green"], ["image_Blue", 3, "blue"], ["image_NIR", 4, "nir"]]);
        expect(r.sources[0].lazy).toBeUndefined();
        const cbers = item("cb", {tci: {href: "https://x.test/tci.tif", type: TIFF, roles: ["data"]}});
        expect(cog([cbers], {names: {tci: ["r", "g", "b"]}, roles: {tci: ["red", "green", "blue"]}}).sources[0].bands)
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
        expect(cog([c]).sources.map((s) => s.resampling)).toEqual(["nearest", "nearest", "nearest", undefined]);
        expect(cog([c], {resampling: {scl: "bilinear", red: "nearest"}}).sources.map((s) => s.resampling)).toEqual(["nearest", "nearest", "bilinear", "nearest"]);
    });

    it("names the signer of a file that needs signing, and leaves the URL unsigned", () => {
        // The recorded item is trimmed: its self link says where it is from, as a search result does.
        const pc = {...real("Planetary Computer Sentinel-2")[0], links: [{rel: "self", href: "https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-2-l2a/items/x"}]};
        const {sources} = cog([pc]);
        expect(sources.every((s) => s.sign === "planetary-computer" && s.access === "none" && !s.url.includes("sig="))).toBe(true);
        expect(sources.filter((s) => !s.lazy).map((s) => s.bands[0].name)).toEqual(["B02", "B03", "B04"]);   // true colour, by role
        // A signer without an id is not named: the reader is given it, and asks it whether a URL is its own.
        const anonymous = {matches: (url: string) => url.startsWith("https://e84.test/"), sign: async (url: string) => `${url}?k=1`};
        const signed = cog([s2("a")], {signers: [anonymous]}).sources[0];
        expect(signed.sign).toBeUndefined();
        expect(cog([s2("a")], {signers: []}).sources[0].sign).toBeUndefined();
    });

    it("says access none for discovered files, once; or leaves the files to the application's own rule", () => {
        const kept = cogSources([s2("a")]);
        expect(kept.spec.defaults).toMatchObject({access: "none"});
        expect(kept.spec.sources.every((s) => s.access === undefined)).toBe(true);     // said once, not per source
        const open = cogSources([s2("a")], {access: "application"});
        expect(open.spec.defaults?.access).toBeUndefined();
        expect(open.spec.sources.every((s) => s.access === undefined)).toBe(true);
    });

    it("says once what all sources share, and what a band name means; and what the files are to each other", () => {
        const one = cogSources([s2("a")], {open: "all"}).spec;
        expect(one.combine).toBe("bands");
        expect(one.bandDescriptions?.red).toEqual({role: "red", aliases: ["B04"], title: "Red", wavelength: 0.665, dataType: "uint16", scale: 0.0001, offset: -0.1});
        expect(one.sources[0]).toEqual({url: "https://e84.test/a/B04.tif", bands: [{name: "red", band: 1}], nodata: 0});
        const two = cogSources([s2("a"), s2("b", "2024-07-01T10:00:00Z")]);
        expect(two.spec.combine).toBe("mosaic");
        // Two dates, not grouped by period: one mosaic, and that is said.
        expect(two.notes).toEqual([{code: "cog.dates-as-mosaic", params: {dates: 2}}]);
        expect(cogSources([s2("a"), s2("b")]).notes).toEqual([]);
        const series = cogSources([s2("a"), s2("b", "2024-07-01T10:00:00Z")], {per: "month"});
        expect([series.spec.combine, series.notes]).toEqual(["time", []]);
        // Plain JSON, whatever the signers.
        expect(JSON.parse(JSON.stringify(two.spec))).toEqual(two.spec);
    });

    it("leaves out what cannot be read or does not fit, and says why", () => {
        const mixed = item("m", {
            red: {href: "https://x.test/red.tif", type: TIFF},
            pays: {href: "s3://usgs/x.tif", type: TIFF, "storage:requester_pays": true},
            s3: {href: "s3://bucket/y.tif", type: TIFF},
        });
        const r = cog([mixed], {assets: ["red", "pays", "s3", "gone"]});
        expect(r.sources.map((s) => s.url)).toEqual(["https://x.test/red.tif"]);
        expect(r.skipped).toEqual([{item: "m", key: "gone", reason: {code: "cog.no-such-asset"}}, {item: "m", key: "pays", reason: {code: "access.requester-pays"}},
            {item: "m", key: "s3", reason: {code: "access.no-http-url", params: {scheme: "s3"}}}]);
        // Two UTM zones: the most frequent reference stays.
        const zones = [s2("a", undefined, {"proj:code": "EPSG:32632"}), s2("b", undefined, {"proj:code": "EPSG:32632"}), s2("c", undefined, {"proj:code": "EPSG:32633"})];
        const z = cog(zones, {assets: ["red"]});
        expect([z.reference, z.from.map((f) => f.item)]).toEqual(["EPSG:32632", ["a", "b"]]);
        expect(z.skipped).toEqual([{item: "c", key: "red", reason: {code: "cog.other-reference", params: {reference: "EPSG:32633", kept: "EPSG:32632"}}}]);
    });

    it("refuses items without a readable GeoTIFF, saying what they hold instead", () => {
        const vector = item("v", {data: {href: "https://x.test/d.gpkg", type: "application/geopackage+sqlite3"}, zip: {href: "https://x.test/d.zip", type: "application/zip"}});
        let error: unknown;
        try { cog([vector]); } catch (e) { error = e; }
        expect(error).toBeInstanceOf(StacFinderError);
        expect(error).toMatchObject({code: "cog.no-geotiff", params: {held: ["data (application/geopackage+sqlite3)", "zip (application/zip)"]}});
        expect((error as Error).message).toMatch(/they hold data \(application\/geopackage\+sqlite3\), zip/);
        expect(() => cog([])).toThrow(/at least one item/);
    });

    it("reads the older STAC type of a GeoTIFF, as USGS Landsat serves it (image/vnd.stac.geotiff)", () => {
        // The assets of a Landsat Collection 2 item, as landsatlook.usgs.gov/stac-server gives them: every band of it carries this type.
        const OLD = "image/vnd.stac.geotiff; cloud-optimized=true";
        const landsat = item("LC09_L2SR_test", {
            blue: {href: "https://usgs.test/L/SR_B2.TIF", type: OLD, roles: ["data"], "eo:bands": [{name: "OLI_B2", common_name: "blue"}]},
            green: {href: "https://usgs.test/L/SR_B3.TIF", type: OLD, roles: ["data"], "eo:bands": [{name: "OLI_B3", common_name: "green"}]},
            red: {href: "https://usgs.test/L/SR_B4.TIF", type: OLD, roles: ["data"], "eo:bands": [{name: "OLI_B4", common_name: "red"}]},
            thumbnail: {href: "https://usgs.test/L/t.jpg", type: "image/jpeg", roles: ["thumbnail"]},
            "MTL.json": {href: "https://usgs.test/L/MTL.json", type: "application/json", roles: ["metadata"]},
        });
        const result = cog([landsat]);
        expect(result.sources.flatMap((x) => x.bands.map((b) => b.name))).toEqual(["blue", "green", "red"]);
        expect(result.sources.map((x) => x.url)).toEqual(["https://usgs.test/L/SR_B2.TIF", "https://usgs.test/L/SR_B3.TIF", "https://usgs.test/L/SR_B4.TIF"]);
        expect(result.skipped).toEqual([]);
    });

    it("takes the reference and the elevation hint from the collection when the items say nothing", () => {
        const collection = {type: "Collection", id: "dem", title: "Digital terrain model", description: "Heights", keywords: ["DEM"], license: "x",
            extent: {spatial: {bbox: [[5, 45, 11, 48]]}, temporal: {interval: [[null, null]]}}, links: [],
            item_assets: {data: {type: TIFF, "proj:code": "EPSG:2056"}}} as unknown as StacCollectionJson;
        const tile = item("t", {data: {href: "https://x.test/t.tif", type: TIFF}});
        const r = cog([tile], {collection});
        expect([r.sources[0].crsName, r.reference, r.elevation]).toEqual(["EPSG:2056", "EPSG:2056", {reason: 'its keywords include "DEM"'}]);
    });

    it("gives the tiles of a mosaic the same band names, on real per-tile keys", () => {
        const tiles = real("swisstopo swissALTI3D");
        const r = cog(tiles);
        expect(new Set(r.sources.filter((_, i) => r.from[i].key.includes("_0.5_")).map((s) => s.bands[0].name)).size).toBe(1);
        expect(r.bands.map((b) => b.name)).toEqual(["_0_5_2056_5728_tif", "_2_2056_5728_tif"]);
        expect(cog(tiles, {assets: ["2_2056_5728.tif"]}).sources).toHaveLength(tiles.length);   // chosen by the key without the item id
    });

    it("describes real items of four catalogs so that a style by roles finds one band each", () => {
        for (const source of ["Planetary Computer Sentinel-2", "Earth Search Sentinel-2", "INPE Sentinel-2 cube", "Planetary Computer Landsat"]) {
            const r = cog(real(source));
            for (const role of ["red", "green", "blue", "nir", "swir16"]) {
                expect(r.bands.filter((b) => b.role === role || b.name === role).length, `${source} ${role}`).toBeGreaterThanOrEqual(1);
                expect(r.bands.filter((b) => b.role === role).length, `${source} ${role}`).toBeLessThanOrEqual(1);
            }
            expect(r.sources.some((s) => !s.lazy), source).toBe(true);
            expect(r.sources.every((s) => s.bands.every((b) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(b.name))), source).toBe(true);
        }
    });
});

// The same file is committed in ria-geotiff (test/fixtures/cog-specs.json), whose tests check that every spec in it
// is one its model accepts, and open one of them. So neither library needs the other to know the hand-off still
// fits: UPDATE_FIXTURES=1 rewrites the file here, and the copy is then taken to ria-geotiff.
describe("the specs handed to a COG reader, pinned for the reader's own tests", () => {
    it("writes what test/fixtures/cog-specs.json holds", () => {
        const file = join(FIXTURES, "cog-specs.json");
        // Over the test files of ria-geotiff (Sentinel-2, UTM 33N), under a host its tests map to their own server.
        const local = (id: string, date: string) => item(id, {
            red: {href: "https://fixtures.test/s2-red-10m.tif", type: TIFF, title: "Red", "eo:bands": [{name: "B04", common_name: "red"}],
                "raster:bands": [{scale: 0.0001, offset: -0.1, nodata: 0, data_type: "uint16"}]},
            nir: {href: "https://fixtures.test/s2-nir-10m.tif", type: TIFF, title: "Near infrared", "eo:bands": [{name: "B08", common_name: "nir"}],
                "raster:bands": [{scale: 0.0001, offset: -0.1, nodata: 0, data_type: "uint16"}]},
            scl: {href: "https://fixtures.test/s2-scl-20m.tif", type: TIFF, roles: ["data"]},
        }, {datetime: date, "proj:code": "EPSG:32633"});
        const pc = {...real("Planetary Computer Sentinel-2")[0], links: [{rel: "self", href: "https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-2-l2a/items/x"}]};
        const float = item("f", {data: {href: "https://x.test/float.tif", type: TIFF, "raster:bands": [{nodata: "nan", data_type: "float32", unit: "m"}]}});
        const specs = [
            {name: "one item, opened over the reader's test files", opens: true, spec: cogSources([local("a", "2024-06-01T10:00:00Z")], {open: ["red", "nir"]}).spec},
            {name: "one item, true colour", spec: cogSources([s2("a")]).spec},
            {name: "a mosaic of two items of one date", spec: cogSources([s2("a"), s2("b")]).spec},
            {name: "a time series of two dates", spec: cogSources([s2("a", "2023-06-01T10:00:00Z"), s2("b", "2024-06-01T10:00:00Z")], {per: "year"}).spec},
            {name: "files that need signing", spec: cogSources([pc]).spec},
            {name: "tiles of a terrain model", spec: cogSources(real("swisstopo swissALTI3D")).spec},
            {name: "a no-data value that is not a number", spec: cogSources([float]).spec},
        ];
        const now = `${JSON.stringify({about: "Specs written by cogSources of stac-finder/cog, read by the tests of ria-geotiff. Written by stac-finder's test/cog.test.ts (UPDATE_FIXTURES=1).", specs}, null, 2)}\n`;
        if (process.env.UPDATE_FIXTURES || !existsSync(file)) writeFileSync(file, now);
        expect(now).toBe(readFileSync(file, "utf8"));
        expect(JSON.stringify(specs)).toContain('"nodata":"nan"');
    });
});
