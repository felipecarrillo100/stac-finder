// serviceLinks on real documents (test/fixtures/describe.json): Copernicus publishes WMS as links (the Web Map
// Links extension), Planetary Computer publishes TileJSON as assets.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";
import {assetServiceKind, describeAssets, serviceLinks, type StacCollectionJson, type StacItemJson} from "../src/index.js";
import {describeCollection} from "../src/toolkit.js";
import {summarise} from "../src/catalog.js";
import {FIXTURES} from "./helpers.js";

const {cases} = JSON.parse(readFileSync(join(FIXTURES, "describe.json"), "utf8")) as { cases: Record<string, { item?: StacItemJson; collection?: StacCollectionJson }> };

describe("serviceLinks", () => {
    it("reads WMS links of a collection and of an item, with their layers", () => {
        const collection = cases["cdse-clms-wms"].collection!;
        expect(serviceLinks(collection)).toEqual([
            {kind: "wms", href: "https://mapserver.dataspace.copernicus.eu/ogc", title: "WMS - Land Cover Land Use 2021", mediaType: "image/png", tiles: "raster",
                layers: ["CLMS_UA_LCU_S2021_V025ha"], transparent: true, from: "link"},
            {kind: "wms", href: "https://mapserver.dataspace.copernicus.eu/ogc", title: "WMS - Land Cover Land Use 2018", mediaType: "image/png", tiles: "raster",
                layers: ["CLMS_UA_LCU_S2018_V025ha"], transparent: true, from: "link"},
        ]);
        const [wms] = serviceLinks(cases["cdse-clms-wms"].item!);
        expect(wms).toMatchObject({kind: "wms", href: "https://mapserver.dataspace.copernicus.eu/ogc?SERVICE=WMS", layers: ["CLMS_UA_LCU_S2021_V025ha"], from: "link"});
        expect(summarise(describeCollection(collection)).services).toEqual(["wms"]);
    });

    it("reads a TileJSON asset as a service, and describeAsset calls it one", () => {
        const item = cases["pc-sentinel-2"].item!;
        const services = serviceLinks(item);
        expect(services).toHaveLength(1);
        expect(services[0]).toMatchObject({kind: "tilejson", from: "asset", key: "tilejson", mediaType: "application/json", title: "TileJSON with default rendering"});
        expect(services[0].href).toMatch(/tilejson\.json\?collection=sentinel-2-l2a/);
        const described = Object.fromEntries(describeAssets(item).map((d) => [d.key, d.kind]));
        expect(described.tilejson).toBe("service");
        expect(described.rendered_preview).toBe("image");
        expect(described.B02).toBe("raster");
    });

    it("reads every relation of the Web Map Links extension with its fields", () => {
        const doc = {links: [
            {rel: "self", href: "https://x.test/c"},
            {rel: "wmts", href: "https://x.test/wmts", type: "image/jpeg", "wmts:layer": "ortho", "wmts:dimensions": {TIME: "2024"}, "href:servers": ["a", "b"]},
            {rel: "wmts", href: "https://x.test/wmts2", "wmts:layer": ["a", "b"]},
            {rel: "xyz", href: "https://{s}.x.test/{z}/{x}/{y}.pbf", type: "application/vnd.mapbox-vector-tile", "href:servers": ["a", "b"]},
            {rel: "xyz", href: "https://x.test/{z}/{x}/{y}.png", type: "image/png", title: "Tiles"},
            {rel: "wms", href: "https://x.test/wms", type: "image/png", "wms:layers": ["roads", "rivers"], "wms:styles": ["default", "blue"], "wms:transparent": false,
                "wms:dimensions": {TIME: "2024-01-01"}},
            {rel: "tilejson", href: "https://x.test/tiles.json", type: "application/json"},
            {rel: "pmtiles", href: "https://x.test/data.pmtiles", type: "application/vnd.pmtiles", "pmtiles:layers": ["buildings"]},
            {rel: "3d-tiles", href: "https://x.test/tileset.json", type: "application/json"},
            {rel: "preview", href: "https://x.test/map.html", type: "text/html"},
            {rel: "wms", type: "image/png"},
        ]} as unknown as StacCollectionJson;
        const s = serviceLinks(doc);
        expect(s.map((x) => x.kind)).toEqual(["wmts", "wmts", "xyz", "xyz", "wms", "tilejson", "pmtiles", "3d-tiles"]);
        expect(s[0]).toEqual({kind: "wmts", href: "https://x.test/wmts", mediaType: "image/jpeg", tiles: "raster", layers: ["ortho"], dimensions: {TIME: "2024"}, servers: ["a", "b"], from: "link"});
        expect(s[1].layers).toEqual(["a", "b"]);
        expect(s[2]).toMatchObject({tiles: "vector", servers: ["a", "b"]});
        expect(s[3]).toMatchObject({tiles: "raster", title: "Tiles"});
        expect(s[4]).toMatchObject({layers: ["roads", "rivers"], styles: ["default", "blue"], transparent: false, dimensions: {TIME: "2024-01-01"}});
        expect(s[5].tiles).toBeUndefined();
        expect(s[6]).toMatchObject({layers: ["buildings"]});
    });

    it("finds services published as assets, and does not take pictures for services", () => {
        const kind = (key: string, asset: Record<string, unknown>) => assetServiceKind(key, asset as never);
        expect(kind("tiles", {href: "https://x.test/{z}/{x}/{-y}.png", type: "image/png"})).toBe("xyz");
        expect(kind("map", {href: "https://x.test/data.pmtiles"})).toBe("pmtiles");
        expect(kind("mesh", {href: "https://x.test/tileset.json", type: "application/3dtiles+json"})).toBe("3d-tiles");
        expect(kind("wms", {href: "https://x.test/wms?request=GetCapabilities", type: "application/vnd.ogc.wms_xml"})).toBe("wms");
        expect(kind("tilejson", {href: "https://x.test/t.json"})).toBe("tilejson");
        // Copernicus thumbnails are WMS GetMap requests: pictures, not services.
        expect(kind("thumbnail", {href: "https://x.test/ogc?SERVICE=WMS&REQUEST=GetMap&LAYERS=a", type: "image/png", roles: ["thumbnail", "overview"]})).toBeUndefined();
        expect(kind("metadata", {href: "https://x.test/tileinfo.json", type: "application/json", roles: ["metadata"]})).toBeUndefined();
        expect(kind("nccpi3sg", {href: "https://x.test/nccpi3sg_pw.tif", type: "image/tiff"})).toBeUndefined();
        const item = {type: "Feature", id: "i", geometry: null, properties: {}, assets: {
            thumbnail: {href: "https://x.test/ogc?SERVICE=WMS&REQUEST=GetMap", type: "image/png", roles: ["thumbnail"]},
            tiles: {href: "https://x.test/{z}/{x}/{y}.png", type: "image/png", title: "XYZ"}}} as unknown as StacItemJson;
        expect(serviceLinks(item)).toEqual([{kind: "xyz", href: "https://x.test/{z}/{x}/{y}.png", title: "XYZ", mediaType: "image/png", tiles: "raster", from: "asset", key: "tiles"}]);
    });

    it("gives nothing for documents without links or assets, or that are not objects", () => {
        expect(serviceLinks({})).toEqual([]);
        expect(serviceLinks(null)).toEqual([]);
        expect(serviceLinks({links: "x", assets: []} as never)).toEqual([]);
        expect(summarise(describeCollection(cases["pc-daymet-zarr"].collection!)).services).toEqual([]);
    });
});
