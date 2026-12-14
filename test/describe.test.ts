// describeAsset on real items and collections (test/fixtures/describe.json, recorded by
// spikes/record-describe-fixtures.spike.ts): one case per way a catalog describes an asset.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it, vi} from "vitest";
import {assetCrs, describeAsset, describeAssets, probeAssetSize, type AssetDescription, type StacCollectionJson, type StacItemJson} from "../src/index.js";
import {FIXTURES} from "./helpers.js";

const {cases} = JSON.parse(readFileSync(join(FIXTURES, "describe.json"), "utf8")) as { cases: Record<string, { item?: StacItemJson; collection?: StacCollectionJson }> };
const item = (name: string) => cases[name].item!;
const collection = (name: string) => cases[name].collection!;
const byKey = (list: AssetDescription[]) => Object.fromEntries(list.map((d) => [d.key, d]));
const first = (list: AssetDescription[], kind: AssetDescription["kind"]) => list.find((d) => d.kind === kind)!;

describe("describeAsset: what an asset is", () => {
    it("is plain JSON", () => {
        for (const c of Object.values(cases)) {
            for (const holder of [c.item, c.collection]) {
                if (!holder) continue;
                const described = describeAssets(holder);
                expect(JSON.parse(JSON.stringify(described))).toEqual(described);
            }
        }
    });

    it("calls the older STAC GeoTIFF type a raster, and a thumbnail of it an image (USGS Landsat serves image/vnd.stac.geotiff)", () => {
        const OLD = "image/vnd.stac.geotiff; cloud-optimized=true";
        const landsat = {type: "Feature", stac_version: "1.0.0", id: "L", geometry: null, properties: {datetime: "2024-06-01T00:00:00Z"}, links: [], assets: {
            red: {href: "https://usgs.test/SR_B4.TIF", type: OLD, roles: ["data"]},
            thumb: {href: "https://usgs.test/p.TIF", type: OLD, roles: ["thumbnail"]},
        }} as unknown as StacItemJson;
        const d = byKey(describeAssets(landsat));
        expect([d.red.kind, d.thumb.kind]).toEqual(["raster", "image"]);
        expect(d.red.mediaType).toBe("image/vnd.stac.geotiff; cloud-optimized=true");
    });

    it("tells data from pictures, documents and item indexes", () => {
        const s2 = byKey(describeAssets(item("earth-search-sentinel-2")));
        expect(s2.red).toMatchObject({kind: "raster", roles: ["data", "reflectance"], mediaType: "image/tiff; application=geotiff; profile=cloud-optimized", mediaTypeInferred: false});
        expect(s2.thumbnail.kind).toBe("image");
        expect(s2.granule_metadata.kind).toBe("document");
        const daymet = byKey(describeAssets(collection("pc-daymet-zarr")));
        expect(daymet["zarr-https"].kind).toBe("datacube");
        expect(daymet["geoparquet-items"]).toMatchObject({kind: "item-index"});
        expect(daymet["geoparquet-items"].content).toBeUndefined();
        expect(first(describeAssets(item("pc-3dep-copc")), "point-cloud").mediaType).toBe("application/vnd.laszip+copc");
        expect(first(describeAssets(item("swisstopo-vector")), "vector").mediaType).toBe("application/geopackage+sqlite3");
        expect(first(describeAssets(item("cdse-sentinel-2")), "raster").mediaType).toBe("image/jp2");
    });

    it("says what an archive holds when the media type or the file name tells", () => {
        const alti = describeAssets(item("swisstopo-alti3d")).filter((d) => d.kind === "archive");
        expect(alti[0].archive).toEqual({format: "zip", holds: "application/x.ascii-xyz"});
        expect(first(describeAssets(item("swisstopo-several-crs")), "archive").archive).toEqual({format: "zip", holds: "image/tiff; application=geotiff"});
        expect(first(describeAssets(item("swisstopo-vector")), "archive").archive).toEqual({format: "zip", holds: "application/interlis+xml"});
        // A plain zip of a product says nothing about its content.
        expect(byKey(describeAssets(item("cdse-sentinel-2"))).Product.archive).toEqual({format: "zip"});
        const named: StacItemJson = {type: "Feature", id: "i", geometry: null, properties: {}, assets: {
            a: {href: "https://x.test/scene.TIF.zip", type: "application/zip"}, b: {href: "https://x.test/tiles.tar.gz", type: "application/gzip"},
            c: {href: "https://x.test/roads.shp.zip"}}};
        expect(byKey(describeAssets(named)).a.archive).toEqual({format: "zip", holds: "image/tiff"});
        expect(byKey(describeAssets(named)).b.archive).toEqual({format: "gzip"});
        expect(byKey(describeAssets(named)).c).toMatchObject({kind: "archive", mediaType: "application/zip", mediaTypeInferred: true, archive: {format: "zip", holds: "application/vnd.shp"}});
    });

    it("gives the size the catalog states", () => {
        expect(byKey(describeAssets(item("earth-search-sentinel-2"))).red.size).toEqual({bytes: 9492171, source: "file:size"});
        expect(byKey(describeAssets(item("cdse-sentinel-2"))).Product.size?.bytes).toBeGreaterThan(100e6);
        expect(byKey(describeAssets(item("pc-sentinel-2"))).B02.size).toBeUndefined();
    });

    it("says whether a browser can reach it, with a code and the signer's id", () => {
        expect(byKey(describeAssets(item("pc-sentinel-2"))).B02.access).toEqual({readable: "signed", signer: "planetary-computer"});
        expect(byKey(describeAssets(item("earth-search-sentinel-2"))).red.access).toEqual({readable: "yes"});
        expect(byKey(describeAssets(item("cdse-sentinel-2"))).Product.access).toMatchObject({readable: "needs-auth", reason: {code: "access.authentication-required"}});
        expect(byKey(describeAssets(collection("pc-daymet-zarr")))["zarr-abfs"].access).toEqual({readable: "no", reason: {code: "access.no-http-url", params: {scheme: "abfs"}}});
        expect(() => describeAsset(item("pc-sentinel-2"), "nope")).toThrow(expect.objectContaining({code: "asset.not-found", params: expect.objectContaining({key: "nope"})}));
    });
});

describe("describeAsset: the coordinate reference the catalog states", () => {
    it("reads an EPSG code from the item, or from each asset", () => {
        expect(byKey(describeAssets(item("earth-search-sentinel-2"))).red.crs).toEqual({code: "EPSG:32608", noCode: false, source: "item"});
        // swisstopo: proj:epsg on assets, the extension not declared, and assets of one item in two references.
        const several = describeAssets(item("swisstopo-several-crs"));
        expect((item("swisstopo-several-crs") as { stac_extensions?: string[] }).stac_extensions ?? []).toEqual([]);
        expect(several.map((d) => `${d.crs.code}@${d.crs.source}`)).toEqual(["EPSG:2056@asset", "EPSG:3857@asset"]);
    });

    it("reports WKT2 or PROJJSON when there is no code", () => {
        const chesapeake = first(describeAssets(item("pc-chesapeake")), "raster").crs;
        // The items give WKT and say nothing about a code: that is not the same as stating that there is none.
        expect(chesapeake).toMatchObject({noCode: false, source: "item"});
        expect(chesapeake.code).toBeUndefined();
        expect(chesapeake.wkt2).toMatch(/Albers/);
        const lidar = first(describeAssets(item("pc-3dep-copc")), "point-cloud").crs;
        expect(lidar.code).toBeUndefined();
        expect(lidar.projjson).toBeTypeOf("object");
        expect(lidar.source).toBe("item");
    });

    it("says when the catalog states that there is no code, and when it states nothing", () => {
        expect(byKey(describeAssets(item("cdse-sentinel-1-grd"))).vh.crs).toEqual({noCode: true, source: "asset"});
        expect(first(describeAssets(item("inpe-s2-cube")), "raster").crs).toEqual({noCode: false, source: "none"});
    });

    it("does not give pictures and documents the reference of the data", () => {
        const s2 = byKey(describeAssets(item("earth-search-sentinel-2")));
        expect(s2.thumbnail.crs).toEqual({noCode: false, source: "none"});
        expect(s2.granule_metadata.crs.source).toBe("none");
    });

    it("falls back to the collection: its item_assets entry, then a summary with one value", () => {
        const asset = {href: "https://x.test/a.tif", type: "image/tiff"};
        const c = (extra: Record<string, unknown>): StacCollectionJson => ({type: "Collection", id: "c", ...extra});
        expect(assetCrs(asset, {key: "a", collection: c({item_assets: {a: {"proj:code": "EPSG:3035"}}, summaries: {"proj:code": ["EPSG:4326"]}})}))
            .toEqual({code: "EPSG:3035", noCode: false, source: "collection"});
        expect(assetCrs(asset, {collection: c({summaries: {"proj:epsg": [32633]}})})).toEqual({code: "EPSG:32633", noCode: false, source: "collection"});
        // Several values in a summary do not say which one this asset has.
        expect(assetCrs(asset, {collection: c({summaries: {"proj:epsg": [32633, 32634]}})})).toEqual({noCode: false, source: "none"});
        // A code of another authority is kept as it is.
        expect(assetCrs({...asset, "proj:code": "ESRI:102003"}).code).toBe("ESRI:102003");
        // An asset's own statement wins over the item's.
        const holder = {type: "Feature", id: "i", geometry: null, properties: {"proj:code": "EPSG:32633"}, assets: {}} as StacItemJson;
        expect(assetCrs({...asset, "proj:epsg": 3857}, {item: holder})).toMatchObject({code: "EPSG:3857", source: "asset"});
    });
});

describe("describeAsset: contents", () => {
    it("gives a raster its bands", () => {
        const visual = byKey(describeAssets(item("earth-search-sentinel-2"))).visual.content;
        expect(visual?.type).toBe("raster");
        expect(visual?.type === "raster" && visual.bands.map((b) => b.commonName)).toEqual(["red", "green", "blue"]);
        // INPE describes the item as a slice of a datacube: its GeoTIFFs are still rasters.
        expect(first(describeAssets(item("inpe-s2-cube")), "raster").content?.type).toBe("raster");
    });

    it("gives a datacube its dimensions and variables, from the collection", () => {
        const zarr = byKey(describeAssets(collection("pc-daymet-zarr")))["zarr-https"].content;
        if (zarr?.type !== "datacube") throw new Error("not a datacube");
        expect(zarr.dimensions.map((d) => d.name)).toEqual(["x", "y", "nv", "time"]);
        expect(zarr.dimensions.find((d) => d.name === "time")).toMatchObject({type: "temporal"});
        expect(zarr.dimensions.find((d) => d.name === "x")).toMatchObject({type: "spatial", axis: "x"});
        expect(zarr.variables.length).toBe(12);
        expect(zarr.variables.find((v) => v.name === "tmax")).toMatchObject({type: "data", dimensions: ["time", "y", "x"]});
        expect(byKey(describeAssets(collection("pc-daymet-zarr"))).thumbnail.content).toBeUndefined();
    });

    it("gives a table its columns", () => {
        const table = describeAssets(item("pc-gbif-parquet"), {collection: collection("pc-gbif-parquet")})[0].content;
        if (table?.type !== "table") throw new Error("not a table");
        expect(table.columns.length).toBe(40);
        expect(table.columns[0]).toHaveProperty("name");
        expect(table.columns.some((c) => c.type !== undefined)).toBe(true);
    });

    it("gives a point cloud its count, type, encoding and schema", () => {
        const pc = first(describeAssets(item("pc-3dep-copc")), "point-cloud").content;
        if (pc?.type !== "point-cloud") throw new Error("not a point cloud");
        expect(pc.count).toBeGreaterThan(0);
        expect(pc.pointType).toBe("lidar");
        expect(pc.schemas?.map((s) => s.name)).toContain("X");
        expect(byKey(describeAssets(item("pc-3dep-copc"))).thumbnail.content).toBeUndefined();
    });
});

describe("probeAssetSize", () => {
    const d = (access: AssetDescription["access"]) => ({href: "https://x.test/a.gpkg", access});
    it("asks the server with one HEAD request and no credentials", async () => {
        const f = vi.fn(async () => new Response(null, {status: 200, headers: {"Content-Length": "1234"}}));
        expect(await probeAssetSize(d({readable: "yes"}), {fetch: f as unknown as typeof fetch})).toEqual({bytes: 1234, source: "content-length"});
        expect(f).toHaveBeenCalledWith("https://x.test/a.gpkg", expect.objectContaining({method: "HEAD", credentials: "omit"}));
    });

    it("gives undefined when the server does not say, fails, or the asset cannot be reached", async () => {
        const f = (r: () => Response | never) => vi.fn(async () => r()) as unknown as typeof fetch;
        expect(await probeAssetSize(d({readable: "yes"}), {fetch: f(() => new Response(null, {status: 200}))})).toBeUndefined();
        expect(await probeAssetSize(d({readable: "yes"}), {fetch: f(() => new Response(null, {status: 403}))})).toBeUndefined();
        expect(await probeAssetSize(d({readable: "yes"}), {fetch: f(() => { throw new TypeError("Failed to fetch"); })})).toBeUndefined();
        const never = f(() => new Response(null, {status: 200, headers: {"Content-Length": "9"}}));
        expect(await probeAssetSize(d({readable: "no"}), {fetch: never})).toBeUndefined();
        expect(never).not.toHaveBeenCalled();
    });

    it("signs the URL first for an asset that needs it", async () => {
        const f = vi.fn(async () => new Response(null, {status: 200, headers: {"Content-Length": "7"}}));
        const signers = [{id: "s", matches: () => true, sign: async (u: string) => `${u}?sig=1`}];
        expect(await probeAssetSize(d({readable: "signed", signer: "s"}), {fetch: f as unknown as typeof fetch, signers})).toEqual({bytes: 7, source: "content-length"});
        expect(f).toHaveBeenCalledWith("https://x.test/a.gpkg?sig=1", expect.anything());
    });
});
