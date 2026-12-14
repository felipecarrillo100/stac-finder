// Roles from the centre wavelength (nameBands, cogSources), on one REAL item per catalog saved on 2026-12-13
// (test/fixtures/real-items, from MapEvolution's request 14), and on synthetic items for what real ones cannot show.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";
import {assetBands, nameBands, type NamedAsset, type StacItemJson} from "../src/index.js";
import {cogSources} from "../src/cog.js";
import {FIXTURES} from "./helpers.js";

const real = (file: string): StacItemJson[] => (JSON.parse(readFileSync(join(FIXTURES, "real-items", file), "utf8")) as { features: StacItemJson[] }).features;
const roles = (items: StacItemJson[], keys: string[]) => {
    const {spec} = cogSources(items, {});
    return Object.fromEntries(keys.map((k) => [k, spec.bandDescriptions![k]?.role]));
};
const TIFF = "image/tiff; application=geotiff; profile=cloud-optimized";
/** A synthetic item (not a catalog's): single-band assets with the given bands. */
function synthetic(bands: Record<string, Record<string, unknown>>): StacItemJson {
    return {type: "Feature", stac_version: "1.0.0", id: "synthetic", geometry: null, bbox: [10, 45, 11, 46], properties: {datetime: "2026-12-13T10:00:00Z"}, links: [],
        assets: Object.fromEntries(Object.entries(bands).map(([key, band]) => [key, {href: `https://x.test/${key}.tif`, type: TIFF, "eo:bands": [band]}])) as StacItemJson["assets"]};
}
const named = (item: StacItemJson, options: Parameters<typeof nameBands>[1] = {}): NamedAsset[] =>
    nameBands(Object.keys(item.assets).map((key) => ({key, bands: assetBands(item.assets[key], item)})), options);
const roleOf = (n: NamedAsset[], key: string) => n.find((a) => a.key === key)!.bands[0].role;

describe("the role strings stac-finder writes, which ria-geotiff's BAND_ROLES lists", () => {
    it("are rededge071, rededge075, rededge078, nir08 and nir09", () => {
        const all = real("pc-hls2-s30.json");
        const given = new Set(Object.values(roles(all, ["B05", "B06", "B07", "B8A", "B09"])));
        expect([...given].sort()).toEqual(["nir08", "nir09", "rededge071", "rededge075", "rededge078"]);
    });
});

describe("real items", () => {
    it("Planetary Computer Sentinel-2: B05, B06 and B07 share the common name rededge and get the three roles", () => {
        const items = real("pc-sentinel-2-l2a.json");
        expect(roles(items, ["B04", "B05", "B06", "B07", "B08", "B8A"])).toEqual({
            B04: "red", B05: "rededge071", B06: "rededge075", B07: "rededge078", B08: "nir", B8A: "nir08"});
        expect(cogSources(items, {}).notes).toEqual([{code: "cog.role-from-wavelength", params: {role: "rededge071", bands: ["B05"]}},
            {code: "cog.role-from-wavelength", params: {role: "rededge075", bands: ["B06"]}},
            {code: "cog.role-from-wavelength", params: {role: "rededge078", bands: ["B07"]}}]);
    });

    it("Earth Search Sentinel-2: the asset keys rededge1..3 get the roles, and keep B05..B07 as aliases", () => {
        const items = real("es-sentinel-2-l2a.json");
        expect(roles(items, ["rededge1", "rededge2", "rededge3", "nir", "nir08"])).toEqual({
            rededge1: "rededge071", rededge2: "rededge075", rededge3: "rededge078", nir: "nir", nir08: "nir08"});
        expect(cogSources(items, {}).spec.bandDescriptions!.rededge1.aliases).toEqual(["B05"]);
    });

    it("HLS S30: no common name, only wavelengths, and the bands get their roles from them", () => {
        const items = real("pc-hls2-s30.json");
        expect(roles(items, ["B05", "B06", "B07", "B08", "B8A", "B09"])).toEqual({
            B05: "rededge071", B06: "rededge075", B07: "rededge078", B08: "nir", B8A: "nir08", B09: "nir09"});
        expect(cogSources(items, {}).notes.map((n) => n.code)).toEqual(["cog.role-from-wavelength", "cog.role-from-wavelength", "cog.role-from-wavelength",
            "cog.role-from-wavelength", "cog.role-from-wavelength"]);
    });

    it("HLS L30 (a control): every band had its role, nothing changes and no role is said to come from a wavelength", () => {
        const items = real("pc-hls2-l30.json");
        const before = cogSources(items, {inferRoles: false}).spec;
        const now = cogSources(items, {});
        expect(now.spec).toEqual(before);
        // The one thing said is the stand-in of lwir11 for lwir (since 1.2.0), which has nothing to do with wavelengths.
        expect(now.notes).toEqual([{code: "cog.role-stand-in", params: {role: "lwir", from: "lwir11", bands: ["B10"]}}]);
    });

    it("Maxar: a single rededge band with no wavelength keeps its declared role, and nir08 stands in for nir", () => {
        const items = real("eoapi-maxar-tonga.json");
        const {spec, notes} = cogSources(items, {});
        expect(roles(items, ["ms_analytic_BAND_RE", "ms_analytic_BAND_N", "ms_analytic_BAND_N2"])).toEqual({
            ms_analytic_BAND_RE: "rededge", ms_analytic_BAND_N: "nir", ms_analytic_BAND_N2: "nir09"});
        expect(spec.bandDescriptions!.ms_analytic_BAND_N.aliases).toContain("nir08");
        expect(notes.filter((n) => n.code.startsWith("cog.role"))).toEqual([{code: "cog.role-stand-in", params: {role: "nir", from: "nir08", bands: ["ms_analytic_BAND_N"]}}]);
    });

    it("inferRoles: false gives the 1.0.0 roles, and says the red-edge bands were left out", () => {
        const {spec, notes} = cogSources(real("pc-sentinel-2-l2a.json"), {inferRoles: false});
        expect(spec.bandDescriptions!.B05.role).toBeUndefined();   // by default it is rededge071 (see above)
        expect(notes).toEqual([{code: "cog.role-left-out", params: {role: "rededge", bands: ["B05", "B06", "B07"]}}]);
    });
});

describe("synthetic items", () => {
    const edge = (wavelength: number, extra: Record<string, unknown> = {}) => ({name: "x", center_wavelength: wavelength, ...extra});

    it("Sentinel-2A and B wavelengths both find their slots", () => {
        for (const [a, b, c] of [[0.7039, 0.7402, 0.7825], [0.7038, 0.7391, 0.7797]]) {
            const n = named(synthetic({one: edge(a), two: edge(b), three: edge(c)}));
            expect([roleOf(n, "one"), roleOf(n, "two"), roleOf(n, "three")]).toEqual(["rededge071", "rededge075", "rededge078"]);
        }
    });

    it("a wavelength outside the tolerance, or on another common name, gets nothing", () => {
        const n = named(synthetic({far: edge(0.712), other: edge(0.704, {common_name: "nir"}), off: edge(0.88)}));
        expect([roleOf(n, "far"), roleOf(n, "other"), roleOf(n, "off")]).toEqual([undefined, "nir", undefined]);
    });

    it("two bands for one role get neither, and it is said", () => {
        const items = [synthetic({a: edge(0.704), b: edge(0.705)})];
        const n = named(items[0]);
        expect([roleOf(n, "a"), roleOf(n, "b")]).toEqual([undefined, undefined]);
        expect(n.map((x) => x.bands[0].roleLeftOut)).toEqual(["rededge071", "rededge071"]);
        // The second note: with no red, green and blue, only the first of the two bands opens (since 1.2.0).
        expect(cogSources(items, {}).notes).toEqual([{code: "cog.role-left-out", params: {role: "rededge071", bands: ["a", "b"]}},
            {code: "cog.opened-first-band", params: {band: "a", bands: 2}}]);
    });

    it("a role the application gives wins, and a refused band gets none", () => {
        const item = synthetic({a: edge(0.704), b: edge(0.74)});
        const given = named(item, {roles: {a: "red"}});
        expect([roleOf(given, "a"), roleOf(given, "b")]).toEqual(["red", "rededge075"]);
        const refused = named(item, {roles: {a: [null], b: [""]}});
        expect([roleOf(refused, "a"), roleOf(refused, "b")]).toEqual([undefined, undefined]);
    });

    it("a role taken by another band's name is not given: the name wins", () => {
        const n = named(synthetic({rededge071: edge(0.9), x: edge(0.704)}));
        expect(roleOf(n, "x")).toBeUndefined();
    });
});

describe("the stand-in of nir08 for nir and of lwir11 for lwir is said (cog.role-stand-in)", () => {
    it("a Landsat-like item says it, with the common name that stands in", () => {
        const item = synthetic({nir08: {name: "OLI_B5", common_name: "nir08"}, lwir11: {name: "TIRS_B10", common_name: "lwir11"}});
        const n = named(item);
        expect(n.map((a) => [a.bands[0].role, a.bands[0].roleStandIn])).toEqual([["nir", "nir08"], ["lwir", "lwir11"]]);
        expect(cogSources([item], {}).notes.filter((x) => x.code === "cog.role-stand-in")).toEqual([
            {code: "cog.role-stand-in", params: {role: "nir", from: "nir08", bands: ["nir08"]}},
            {code: "cog.role-stand-in", params: {role: "lwir", from: "lwir11", bands: ["lwir11"]}}]);
    });

    it("Sentinel-2 has both nir and nir08: nothing stands in, nothing is said", () => {
        const notes = cogSources(real("pc-sentinel-2-l2a.json"), {}).notes;
        expect(notes.some((x) => x.code === "cog.role-stand-in")).toBe(false);
    });

    it("a role the application gives wins: nothing stands in", () => {
        const item = synthetic({nir08: {name: "OLI_B5", common_name: "nir08"}, other: {name: "X"}});
        const given = named(item, {roles: {other: "nir"}});
        expect(given.map((a) => a.bands[0].roleStandIn)).toEqual([undefined, undefined]);
        expect(roleOf(given, "nir08")).toBe("nir08");
    });
});
