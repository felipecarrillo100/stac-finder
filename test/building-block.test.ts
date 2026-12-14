// What an application that embeds the library relies on: stable codes on errors and problems, documents read
// tolerantly, and telling what a JSON document is without a request.
import {afterEach, describe, expect, it, vi} from "vitest";
import {identifyStacDocument, StacClient, StacFinderError, type StacFinderProblem, type StacSelection} from "../src/index.js";
import {checkSelection} from "../src/catalog.js";
import {tidyDocument} from "../src/links.js";
import {requestError} from "../src/errors.js";

afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});
const LANDING = {type: "Catalog", id: "t", stac_version: "1.0.0", description: "", links: [
    {rel: "data", href: "https://api.test/v1/collections"}, {rel: "search", href: "https://api.test/v1/search", method: "GET"}],
conformsTo: ["https://api.stacspec.org/v1.0.0/core", "https://api.stacspec.org/v1.0.0/collections", "https://api.stacspec.org/v1.0.0/item-search",
    "https://api.stacspec.org/v1.0.0/ogcapi-features"]};
const COLLECTION = {type: "Collection", id: "c", description: "", license: "MIT", links: [],
    extent: {spatial: {bbox: [[0, 0, 10, 10]]}, temporal: {interval: [["2020-01-01T00:00:00Z", "2021-01-01T00:00:00Z"]]}}};

describe("codes on errors and problems", () => {
    it("gives every error a code and params, in its JSON too", () => {
        const http = requestError("HTTP 404 from https://api.test/x", 404, "https://api.test/x");
        expect(http.code).toBe("http.status");
        expect(http.params).toEqual({status: 404, url: "https://api.test/x"});
        expect(JSON.parse(JSON.stringify(http))).toMatchObject({name: "StacFinderError", code: "http.status", params: {status: 404}, status: 404});
        expect(http.details()).toEqual({status: 404, url: "https://api.test/x"});
        expect(new StacFinderError("other").code).toBe("stac.error");
        expect(new StacFinderError("x", [], {code: "a.b", params: {n: 1}})).toMatchObject({code: "a.b", params: {n: 1}});
    });

    it("codes a failed request by its cause", async () => {
        vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
            const url = String(input);
            if (url.endsWith("/v1")) return json(LANDING);
            if (url.includes("/collections/html")) return new Response("<html>blocked</html>", {status: 200});
            if (url.includes("/collections/gone")) return json({code: "NotFound"}, 404);
            throw new TypeError("Failed to fetch");
        }));
        const client = await StacClient.connect("https://api.test/v1", {retry: {attempts: 1}});
        const code = async (id: string) => client.collection(id).then(() => "none", (e: StacFinderError) => `${e.code} ${JSON.stringify(e.params)}`);
        expect(await code("gone")).toBe('http.status {"status":404,"url":"https://api.test/v1/collections/gone"}');
        expect(await code("html")).toBe('http.not-json {"status":200,"url":"https://api.test/v1/collections/html"}');
        expect(await code("down")).toMatch(/^http\.network \{"url":"https:\/\/api\.test\/v1\/collections\/down","reason":"Failed to fetch"\}$/);
        const failed = await StacClient.connect("https://down.test/api", {retry: {attempts: 1}}).catch((e: StacFinderError) => e);
        expect(failed).toMatchObject({code: "connect.failed", params: {url: "https://down.test/api"}});
    });

    it("codes every problem of a selection, with the values its message is made of", () => {
        const details = {id: "c", bbox: [0, 0, 10, 10], subBboxes: [], interval: ["2020-01-01T00:00:00Z", "2021-01-01T00:00:00Z"], bands: ["red"],
            properties: [], bandNaming: "common-names", keywords: [], mediaTypes: [], mediaTypeSource: "none", queryables: [{name: "platform", source: "queryables"}],
            assets: [], raw: COLLECTION} as unknown as Parameters<typeof checkSelection>[1];
        const problems = checkSelection({collection: "c", area: [20, 20, 21, 21], datetime: "2030", exceptDatetime: [[null, null]], requireBands: ["nir"],
            maxCloud: 10, maxItems: 0}, details);
        const byCode = Object.fromEntries(problems.map((p: StacFinderProblem) => [p.code, p]));
        expect(Object.keys(byCode).sort()).toEqual(["selection.area-outside-extent", "selection.bands-not-offered", "selection.datetime-outside-interval",
            "selection.except-excludes-everything", "selection.max-items-invalid", "selection.property-not-described"]);
        expect(byCode["selection.bands-not-offered"]).toMatchObject({path: "requireBands", severity: "error", params: {missing: ["nir"], bands: ["red"]}});
        expect(byCode["selection.property-not-described"]).toMatchObject({path: "maxCloud", severity: "warning", params: {property: "eo:cloud_cover"}});
        expect(byCode["selection.area-outside-extent"].params).toEqual({bbox: [0, 0, 10, 10]});
        for (const p of problems) expect(p.message.length).toBeGreaterThan(0);
        expect(checkSelection({collection: "nope"}, undefined)).toMatchObject([{code: "selection.collection-unknown", params: {collection: "nope"}}]);
    });

    it("codes a date it cannot read (selection.datetime-invalid), and reads the ones it can", () => {
        const details = {id: "c", bbox: [0, 0, 10, 10], subBboxes: [], interval: ["2020-01-01T00:00:00Z", "2021-01-01T00:00:00Z"], bands: [],
            properties: [], bandNaming: "none", keywords: [], mediaTypes: [], mediaTypeSource: "none", queryables: [], assets: [], raw: COLLECTION} as unknown as Parameters<typeof checkSelection>[1];
        const codes = (selection: Omit<StacSelection, "collection">) => checkSelection({...selection, collection: "c"}, details).map((p) => `${p.code}@${p.path}`);
        for (const datetime of ["2024-13", "banana", "2024-06-45", ["2020", "x"] as [string, string], "2020/never", new Date("nope")]) {
            expect(codes({datetime}), String(datetime)).toEqual(["selection.datetime-invalid@datetime"]);
        }
        // Readable: a year, a month, a day, an instant, an interval, an open end, a Date (inside the interval: nothing to say).
        for (const datetime of ["2020", "2020-06", "2020-06-15", "2020-06-15T10:00:00Z", "2020-03/2020-09", ["2020-06", null] as [string, null], [null, "2020-09"] as [null, string], new Date("2020-06-15")]) {
            expect(codes({datetime}), String(datetime)).toEqual([]);
        }
        expect(codes({datetime: "2020", exceptDatetime: ["2024-13"]})).toEqual(["selection.datetime-invalid@exceptDatetime.0"]);
        expect(codes({exceptDatetime: ["2020-03", "banana"]})).toEqual(["selection.datetime-invalid@exceptDatetime.1"]);
        const problem = checkSelection({collection: "c", datetime: "banana"}, details)[0];
        expect(problem).toMatchObject({severity: "error", params: {value: "banana"}});
        expect(problem.message.length).toBeGreaterThan(0);
    });

    it("rejects select with a coded error that carries the coded problems", async () => {
        vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
            const url = String(input);
            if (url.endsWith("/v1")) return json(LANDING);
            if (url.endsWith("/collections/c")) return json(COLLECTION);
            if (url.includes("/search")) return json({type: "FeatureCollection", features: [], links: []});
            return json({}, 404);
        }));
        const client = await StacClient.connect("https://api.test/v1");
        const invalid = await client.select({collection: "c", area: [20, 20, 21, 21]}).catch((e: StacFinderError) => e) as StacFinderError;
        expect(invalid).toMatchObject({code: "selection.invalid", params: {collection: "c"}});
        expect(invalid.problems.map((p) => p.code)).toEqual(["selection.area-outside-extent"]);
        const empty = await client.select({collection: "c", area: [1, 1, 2, 2]}).catch((e: StacFinderError) => e) as StacFinderError;
        expect(empty).toMatchObject({code: "select.no-item", params: {collection: "c", found: 0}});
        expect(empty.problems.map((p) => p.code)).toEqual(["select.nothing-found"]);
    });
});

describe("documents that are not what STAC says", () => {
    it("drops malformed links, assets, item_assets and summaries, and keeps the rest", () => {
        const doc = tidyDocument({
            type: "Collection", id: "c", links: [{rel: "self", href: "https://x.test/c"}, "nope", {rel: "broken"}, null],
            item_assets: {B01: {type: "image/tiff"}, weird: "𒍟※", none: null}, assets: "not an object", summaries: ["a"],
        }) as Record<string, unknown>;
        expect(doc.links).toEqual([{rel: "self", href: "https://x.test/c"}]);
        expect(doc.item_assets).toEqual({B01: {type: "image/tiff"}});
        expect("assets" in doc).toBe(false);
        expect("summaries" in doc).toBe(false);
        const page = tidyDocument({type: "FeatureCollection", links: {}, features: [{type: "Feature", id: "i", assets: {a: 1, b: {href: "b.tif"}}}, "x"]}) as
            { links?: unknown; features: { assets: unknown }[] };
        expect(page.links).toBeUndefined();
        expect(page.features).toHaveLength(1);
        expect(page.features[0].assets).toEqual({b: {href: "b.tif"}});
        expect(tidyDocument("text")).toBe("text");
    });

    it("reads a collection whose item_assets hold strings (as Copernicus sends)", async () => {
        vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
            const url = String(input);
            if (url.endsWith("/v1")) return json(LANDING);
            if (url.endsWith("/collections")) {
                return json({collections: [{...COLLECTION, links: "none", item_assets: {data: {type: "application/x-netcdf", roles: ["data"]}, bad: "𒍟※"}}, 7], links: []});
            }
            return json({}, 404);
        }));
        const client = await StacClient.connect("https://api.test/v1");
        const [summary] = await client.collections();
        expect(summary.id).toBe("c");
        expect(summary.mediaTypes).toEqual(["application/x-netcdf"]);
        expect((await client.collections()).length).toBe(1);
    });
});

describe("identifyStacDocument", () => {
    const stac = {stac_version: "1.0.0"};
    it("tells APIs, catalogs, collections, items and item collections apart", () => {
        expect(identifyStacDocument(structuredClone(LANDING), "https://api.test/v1")).toMatchObject({kind: "api"});
        const staticCatalog = {type: "Catalog", id: "s", title: "Static", ...stac, description: "", links: [{rel: "child", href: "./a/catalog.json"}]};
        const found = identifyStacDocument(staticCatalog, "https://files.test/stac/catalog.json");
        expect(found).toMatchObject({kind: "catalog", search: "crawl", title: "Static"});
        expect(found.kind === "catalog" && found.document.links?.[0].href).toBe("https://files.test/stac/a/catalog.json");
        const features = {type: "Catalog", id: "f", ...stac, description: "", links: [{rel: "data", href: "https://f.test/collections"}],
            conformsTo: ["http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core"]};
        expect(identifyStacDocument(features)).toMatchObject({kind: "catalog", search: "collection-items"});
        const collection = {...structuredClone(COLLECTION), ...stac, links: [{rel: "items", href: "./c/items"}, {rel: "root", href: "../"}]};
        expect(identifyStacDocument(collection, "https://api.test/v1/collections/c")).toMatchObject({kind: "collection", apiUrl: "https://api.test/v1/"});
        const item = {type: "Feature", ...stac, id: "i", geometry: null, properties: {datetime: null}, links: [], assets: {a: {href: "a.tif"}, bad: "x"}};
        const one = identifyStacDocument(structuredClone(item), "https://api.test/v1/collections/c/items/i");
        expect(one.kind === "item" && one.document.assets).toEqual({a: {href: "https://api.test/v1/collections/c/items/a.tif"}});
        const page = {type: "FeatureCollection", features: [item, {type: "Feature", properties: {}}], links: [{rel: "next", href: "https://api.test/v1/search?page=2"}]};
        expect(identifyStacDocument(page)).toMatchObject({kind: "item-collection", items: [{id: "i"}], next: {rel: "next"}});
    });

    it("reads documents written before STAC 1.0, which have no type", () => {
        expect(identifyStacDocument({...stac, id: "old", extent: {spatial: {}}, links: []})).toMatchObject({kind: "collection"});
        expect(identifyStacDocument({...stac, id: "old", links: []})).toMatchObject({kind: "catalog"});
    });

    it("says why something is not STAC, as a code", () => {
        const reason = (v: unknown) => { const r = identifyStacDocument(v); return r.kind === "not-stac" ? r.reason : r.kind; };
        expect(reason([1])).toBe("not-an-object");
        expect(reason({type: "Feature", properties: {}, geometry: null})).toBe("feature-without-stac-version");
        expect(reason({type: "FeatureCollection", features: []})).toBe("empty-feature-collection");
        expect(reason({type: "FeatureCollection", features: [{type: "Feature", properties: {}}]})).toBe("feature-collection-without-items");
        expect(reason({...stac, type: "Other"})).toBe("unsupported-stac-type");
        expect(reason({type: "Polygon", coordinates: []})).toBe("geojson");
        expect(reason({hello: "world"})).toBe("unknown-json");
    });
});
