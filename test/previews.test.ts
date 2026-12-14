// What a result list draws: the footprint of an item, and its preview picture.
import {describe, expect, it} from "vitest";
import {itemFootprints, type StacItemJson} from "../src/index.js";
import {thumbnailOf} from "../src/toolkit.js";

const item = (over: Partial<StacItemJson>): StacItemJson => ({type: "Feature", stac_version: "1.0.0", id: "i", collection: "c", geometry: null, bbox: [10, 45, 11, 46],
    properties: {datetime: "2024-06-01T10:00:00Z"}, links: [], assets: {}, ...over} as StacItemJson);
const polygon = {type: "Polygon", coordinates: [[[10, 45], [11, 45.5], [10.5, 46], [10, 45]]]} as StacItemJson["geometry"];

describe("itemFootprints says where a footprint comes from (properties.footprint)", () => {
    it("geometry, bbox and none", () => {
        const fc = itemFootprints([item({geometry: polygon}), item({id: "b"}), item({id: "n", bbox: undefined})]);
        expect(fc.features.map((f) => f.properties.footprint)).toEqual(["geometry", "bbox", "none"]);
        expect((fc.features[1].geometry as { type: string }).type).toBe("MultiPolygon");
        expect((fc.features[2].geometry as { coordinates: unknown[] }).coordinates).toEqual([]);
    });
});

describe("thumbnailOf finds the preview a catalog keeps under its own key", () => {
    const asset = (href: string, extra: Record<string, unknown> = {}) => ({href, ...extra});
    const of = (assets: Record<string, unknown>) => thumbnailOf({assets} as StacItemJson);

    it("by the role thumbnail first, then by known keys, then by the role overview", () => {
        expect(of({a: asset("https://x.test/o.png", {roles: ["overview"], type: "image/png"}), b: asset("https://x.test/p.png", {type: "image/png"}),
            c: asset("https://x.test/t.jpg", {roles: ["thumbnail"], type: "image/jpeg"})})).toBe("https://x.test/t.jpg");
        expect(of({rendered_preview: asset("https://x.test/api/preview.png?x=1", {type: "image/png"})})).toBe("https://x.test/api/preview.png?x=1");   // Planetary Computer
        expect(of({browse: asset("https://x.test/b.jpg")})).toBe("https://x.test/b.jpg");                                                             // NASA
        expect(of({thumbnail_0: asset("https://x.test/t0.png")})).toBe("https://x.test/t0.png");
        expect(of({a: asset("https://x.test/o.webp", {roles: ["overview"]})})).toBe("https://x.test/o.webp");
    });

    it("takes the catalog's word for a thumbnail without a type, and no one else's", () => {
        expect(of({a: asset("https://x.test/render?id=1", {roles: ["thumbnail"]})})).toBe("https://x.test/render?id=1");
        expect(of({preview: asset("https://x.test/render?id=1")})).toBeUndefined();
    });

    it("refuses what a browser does not show or may not load: other types, other schemes", () => {
        expect(of({thumbnail: asset("https://x.test/t.tif", {type: "image/tiff", roles: ["thumbnail"]})})).toBeUndefined();
        expect(of({thumbnail: asset("s3://bucket/t.png", {type: "image/png"})})).toBeUndefined();
        expect(of({thumbnail: asset("javascript:alert(1)//.png", {type: "image/png"})})).toBeUndefined();
        expect(of({})).toBeUndefined();
        expect(thumbnailOf({})).toBeUndefined();
    });

    it("is what itemFootprints puts in properties.thumbnail", () => {
        const fc = itemFootprints([item({assets: {rendered_preview: asset("https://x.test/p.png", {type: "image/png"})} as never})]);
        expect(fc.features[0].properties.thumbnail).toBe("https://x.test/p.png");
    });
});
