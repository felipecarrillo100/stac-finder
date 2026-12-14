import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";
import {assetBands, isDataAsset, isGeoTiffAsset, nameBands, resolveBandName, stableAssetKey, type NamedAsset, type StacItemJson} from "../src/index.js";
import {FIXTURES} from "./helpers.js";

/** Real items and the names, roles and aliases the rule must give them. */
const {cases} = JSON.parse(readFileSync(join(FIXTURES, "band-naming.json"), "utf8")) as {
    cases: { source: string; item: StacItemJson; expected: NamedAsset[] }[];
};
// The fixtures name the GeoTIFF data assets: the ones a ria-geotiff model is made of.
const named = (item: StacItemJson) => nameBands(Object.keys(item.assets).filter((k) => isDataAsset(k, item.assets[k]) && isGeoTiffAsset(item.assets[k]))
    .map((key) => ({key, bands: assetBands(item.assets[key], item)})), {itemId: item.id});
const names = (n: NamedAsset[]) => n.flatMap((a) => a.bands.map((b) => b.name));

describe("isGeoTiffAsset", () => {
    it.each([
        ["image/tiff; application=geotiff; profile=cloud-optimized", true],
        ["image/tiff", true],
        ["IMAGE/TIFF; application=geotiff", true],
        ["image/vnd.stac.geotiff; cloud-optimized=true", true],   // USGS Landsat
        ["image/vnd.stac.geotiff", true],
        [" Image/Vnd.Stac.GeoTIFF ", true],
        ["image/jp2", false],
        ["image/tiffx", false],
        ["image/vnd.stac.geotiffs", false],
        ["application/zip", false],
        ["image/png", false],
    ])("%s → %s", (type, expected) => {
        expect(isGeoTiffAsset({href: "https://x.test/a.bin", type})).toBe(expected);
    });

    it("falls back on the extension when there is no type", () => {
        expect(isGeoTiffAsset({href: "https://x.test/a.TIF?token=1"})).toBe(true);
        expect(isGeoTiffAsset({href: "https://x.test/a.jp2"})).toBe(false);
    });
});

describe("band naming, on the shared fixtures of real items", () => {
    it.each(cases.map((c) => [`${c.source}: ${c.item.id}`, c] as const))("%s", (_, c) => {
        const result = named(c.item);
        expect(result).toEqual(c.expected);
        expect(new Set(names(result)).size).toBe(names(result).length);   // no name twice in one model
    });

    it("gives every item of a collection the same names, per-tile keys included", () => {
        const bySource = new Map<string, string[]>();
        for (const c of cases) {
            const key = names(named(c.item)).sort().join(",");
            expect(bySource.get(c.source) ?? [key]).toEqual([key]);
            bySource.set(c.source, [key]);
        }
    });

    it("gives the bands their meaning as roles, so a style written with roles works on every catalog", () => {
        const roles = ["red", "green", "blue", "nir", "swir16", "swir22"];
        for (const source of ["Planetary Computer Sentinel-2", "Earth Search Sentinel-2", "INPE Sentinel-2 cube", "Planetary Computer Landsat"]) {
            const n = named(cases.find((c) => c.source === source)!.item);
            expect(roles.filter((r) => !resolveBandName(r, n)), source).toEqual([]);
            // A role belongs to one band, and is never another band's name or alias.
            const bands = n.flatMap((a) => a.bands);
            const given = bands.flatMap((b) => (b.role ? [b.role] : []));
            expect(new Set(given).size, source).toBe(given.length);
            for (const b of bands) for (const other of bands) if (other !== b && b.role) expect([other.name, ...other.aliases], source).not.toContain(b.role);
        }
    });

    it("names a band by its asset alone: the names do not change with the assets listed beside it", () => {
        for (const c of cases) {
            const all = named(c.item);
            for (const asset of all.filter((a) => a.bands.length === 1)) {
                const alone = nameBands([{key: asset.key, bands: assetBands(c.item.assets[asset.key], c.item)}], {itemId: c.item.id});
                expect(alone[0].bands.map((b) => b.name), `${c.source} ${asset.key}`).toEqual(asset.bands.map((b) => b.name));
            }
        }
    });

    it("finds a band by name, then alias, then role, and says how", () => {
        const pc = named(cases.find((c) => c.source === "Planetary Computer Sentinel-2")!.item);
        expect(resolveBandName("B04", pc)).toEqual({name: "B04"});
        expect(resolveBandName("red", pc)).toEqual({name: "B04", via: "role"});
        const es = named(cases.find((c) => c.source === "Earth Search Sentinel-2")!.item);
        expect(resolveBandName("red", es)).toEqual({name: "red"});
        expect(resolveBandName("B04", es)).toEqual({name: "red", via: "alias"});   // a Planetary Computer style
        const landsat = named(cases.find((c) => c.source === "Planetary Computer Landsat")!.item);
        expect(resolveBandName("nir", landsat)).toEqual({name: "nir08", via: "role"});   // nir08 stands in for nir
        expect(resolveBandName("OLI_B4", landsat)).toEqual({name: "red", via: "alias"});
        // Sentinel-2 has both: nir is B08, and nir08 keeps its own role.
        expect(resolveBandName("nir08", es)).toEqual({name: "nir08"});
        // A common name several bands share is nobody's: it would mean another band on each catalog.
        expect(resolveBandName("rededge", es)).toBeUndefined();
        expect(resolveBandName("nope", es)).toBeUndefined();
    });

    it("takes names and roles from the application where the catalog says nothing", () => {
        const assets = [{key: "tci", bands: []}, {key: "B05", bands: [{commonName: "rededge"}]}, {key: "B06", bands: [{commonName: "rededge"}]}, {key: "pan", bands: [{commonName: "red"}]}];
        const n = nameBands(assets, {names: {tci: ["r", "g", "b"]}, roles: {tci: ["red", "green", null], B05: "rededge"}});
        // A list of names says how many bands an undescribed file holds.
        expect(n.map((a) => a.bands.map((b) => [b.name, b.source, b.role]))).toEqual([
            [["r", "given", "red"], ["g", "given", "green"], ["b", "given", undefined]], [["B05", "key", "rededge"]], [["B06", "key", undefined]], [["pan", "key", undefined]]]);
        // A role that is another band's name is not given: the name wins.
        const clash = nameBands([{key: "red", bands: []}, {key: "B04", bands: [{commonName: "red"}]}]);
        expect(clash.map((a) => [a.bands[0].name, a.bands[0].role])).toEqual([["red", undefined], ["B04", undefined]]);
    });

    it("strips the item id from asset keys", () => {
        expect(stableAssetKey("swissalti3d_2019_2598-1198_0.5_2056_5728.tif", "swissalti3d_2019_2598-1198")).toBe("0.5_2056_5728.tif");
        expect(stableAssetKey("B04", "S2A_T23KPT")).toBe("B04");
        expect(stableAssetKey("item", "item")).toBe("item");
        expect(stableAssetKey("red")).toBe("red");
    });
});
