// Getting on with servers as they are: page limits they state, pacing, light items through the Fields extension,
// an order they do not keep, items from a source of the application's own, and catalogs read once.
import {afterEach, describe, expect, it, vi} from "vitest";
import {StacClient, type ItemSource, type StacItemJson} from "../src/index.js";
import {statedLimit} from "../src/search.js";

afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});
const C = (name: string) => `https://api.stacspec.org/v1.0.0/${name}`;
const CORE = [C("core"), C("collections"), C("item-search"), C("ogcapi-features")];
const COLLECTION = {type: "Collection", id: "c", description: "", license: "MIT", links: [],
    extent: {spatial: {bbox: [[0, 0, 10, 10]]}, temporal: {interval: [["2020-01-01T00:00:00Z", null]]}}};
function item(id: string, cloud: number, day: string, extra: Record<string, unknown> = {}): StacItemJson {
    return {type: "Feature", stac_version: "1.0.0", id, collection: "c", bbox: [0, 0, 10, 10],
        geometry: {type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]},
        properties: {datetime: `${day}T10:00:00Z`, "eo:cloud_cover": cloud, platform: "s2", ...extra},
        assets: {data: {href: `https://files.test/${id}.tif`, type: "image/tiff; application=geotiff; profile=cloud-optimized", roles: ["data"]}},
        links: []};
}
const ITEMS = [item("a", 30, "2024-01-01"), item("b", 5, "2024-02-01"), item("c", 60, "2024-03-01")];

interface Call { method: string; url: string; body?: Record<string, unknown> }
/** A STAC API in memory. `fields`: "works" trims items to the fields asked for, "breaks" returns items without ids. */
function api(options: { conformsTo?: string[]; fields?: "works" | "breaks"; items?: StacItemJson[]; maxLimit?: string; unsorted?: boolean; noItemById?: boolean } = {}) {
    const calls: Call[] = [];
    const items = options.items ?? ITEMS;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase();
        const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : undefined;
        calls.push({method, url: String(input), body});
        if (url.pathname === "/v1") {
            return json({type: "Catalog", id: "t", stac_version: "1.0.0", description: "", conformsTo: options.conformsTo ?? CORE,
                links: [{rel: "data", href: "https://api.test/v1/collections"}, {rel: "search", href: "https://api.test/v1/search", method: "POST"}]});
        }
        if (url.pathname === "/v1/collections/c") return json(COLLECTION);
        const one = /^\/v1\/collections\/c\/items\/(.+)$/.exec(url.pathname);
        if (one) { const found = items.find((i) => i.id === one[1]); return found && !options.noItemById ? json(found) : json({}, 404); }
        if (url.pathname === "/v1/search") {
            const limit = Number(body?.limit ?? 10);
            const max = Number(/\d+/.exec(options.maxLimit ?? "")?.[0]);
            if (options.maxLimit && limit > max) return json({detail: {code: "LimitValidationError", message: options.maxLimit.replace("{limit}", String(limit))}}, 400);
            let found = [...items];
            const ids = body?.ids as string[] | undefined;
            if (ids) found = found.filter((i) => ids.includes(i.id));
            const sort = (body?.sortby as { field: string; direction: string }[] | undefined)?.[0];
            if (sort && !options.unsorted) {
                const key = sort.field.replace(/^properties\./, "");
                found.sort((x, y) => (Number(x.properties[key]) - Number(y.properties[key])) * (sort.direction === "desc" ? -1 : 1));
            }
            const include = (body?.fields as { include?: string[] } | undefined)?.include;
            if (include && options.fields === "breaks") return json({type: "FeatureCollection", features: found.map((i) => ({type: "Feature", properties: i.properties})), links: []});
            if (include && options.fields === "works") {
                found = found.map((i) => ({
                    type: "Feature", id: i.id, collection: i.collection, geometry: i.geometry, bbox: i.bbox,
                    properties: Object.fromEntries(Object.entries(i.properties).filter(([k]) => include.includes(`properties.${k}`))),
                    ...(include.includes("assets") ? {assets: i.assets} : {}),
                }) as unknown as StacItemJson);
            }
            return json({type: "FeatureCollection", features: found, links: []});
        }
        return json({}, 404);
    }));
    return calls;
}
const searches = (calls: Call[]) => calls.filter((c) => c.url.endsWith("/search"));

describe("the page size a server states", () => {
    it("is read from the ways servers say it", () => {
        expect(statedLimit({detail: {message: "Limit of 1000 exceeds maximum of 200 for sentinel-2-l2a."}}, 1000)).toBe(200);
        expect(statedLimit({detail: "limit must be <= 20"}, 50)).toBe(20);
        expect(statedLimit({description: "limit must be less than or equal to 500"}, 1000)).toBe(500);
        expect(statedLimit("The maximum allowed is 100 items", 250)).toBe(100);
        expect(statedLimit({message: "max limit: 300"}, 1000)).toBe(300);
        expect(statedLimit({code: "BadRequest", description: "limit too large"}, 1000)).toBeUndefined();
        // A number that is not below what was refused is no maximum.
        expect(statedLimit({detail: "maximum of 5000"}, 1000)).toBeUndefined();
    });

    it("is used at once: one refused request, not one per halving", async () => {
        const calls = api({maxLimit: "Limit of {limit} exceeds maximum of 200 for c."});
        const client = await StacClient.connect("https://api.test/v1");
        expect((await client.search({collections: ["c"], limit: 1000}).collect()).length).toBe(3);
        expect(searches(calls).map((c) => c.body?.limit)).toEqual([1000, 200]);
        expect(client.profile.maxLimit).toBe(200);
        // The next search knows.
        const again = client.search({collections: ["c"], limit: 1000});
        await again.collect();
        expect(searches(calls).map((c) => c.body?.limit)).toEqual([1000, 200, 200]);
        expect(again.plan.degradations).toContainEqual({kind: "limit-clamped", from: 1000, to: 200});
    });
});

describe("pacing", () => {
    it("lets through at most maxConcurrent requests to an origin at a time", async () => {
        let active = 0, peak = 0;
        vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
            const url = new URL(String(input));
            if (url.pathname === "/v1") return json({type: "Catalog", id: "t", stac_version: "1.0.0", description: "", conformsTo: CORE, links: []});
            active++; peak = Math.max(peak, active);
            await new Promise((r) => setTimeout(r, 15));
            active--;
            return json({...COLLECTION, id: url.pathname.split("/").pop()});
        }));
        const client = await StacClient.connect("https://api.test/v1", {pacing: {maxConcurrent: 2}});
        const read = await Promise.all(["a", "b", "c", "d", "e", "f"].map((id) => client.collection(id)));
        expect(read.map((c) => c.id)).toEqual(["a", "b", "c", "d", "e", "f"]);
        expect(peak).toBe(2);
    });

    it("spaces the starts of requests by minIntervalMs", async () => {
        const starts: number[] = [];
        vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
            const url = new URL(String(input));
            if (url.pathname === "/v1") return json({type: "Catalog", id: "t", stac_version: "1.0.0", description: "", conformsTo: CORE, links: []});
            starts.push(Date.now());
            return json({...COLLECTION, id: url.pathname.split("/").pop()});
        }));
        const client = await StacClient.connect("https://api.test/v1", {pacing: {minIntervalMs: 100}});
        await Promise.all(["a", "b", "c"].map((id) => client.collection(id)));
        // The interval is between the turns given; a busy machine delays a start by a few milliseconds, so the
        // margin is wide (it was 5 ms of 30, and failed once under load).
        expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(70);
        expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(70);
    });
});

describe("select with the Fields extension", () => {
    const FIELDS = [...CORE, C("item-search#fields"), C("item-search#query")];

    it("searches for light items, then reads the picked one in full", async () => {
        const calls = api({conformsTo: FIELDS, fields: "works"});
        const client = await StacClient.connect("https://api.test/v1");
        const found = await client.select({collection: "c", area: [1, 1, 2, 2], maxCloud: 50, where: {platform: {eq: "s2"}}});
        const [search] = searches(calls);
        expect((search.body?.fields as { include: string[] }).include).toEqual(["id", "type", "collection", "geometry", "bbox", "properties.datetime",
            "properties.start_datetime", "properties.end_datetime", "properties.eo:cloud_cover", "properties.proj:code", "properties.proj:epsg", "properties.platform"]);
        // The least cloudy item, complete; the other candidates are light.
        expect(found.items.map((i) => i.id)).toEqual(["b"]);
        expect(found.items[0].assets.data.href).toBe("https://files.test/b.tif");
        expect(found.lightCandidates).toBe(true);
        expect(found.candidates.find((c) => c.picked)?.item.assets).toBeDefined();
        expect(found.candidates.find((c) => c.item.id === "a")?.item.assets).toBeUndefined();
        expect(calls.some((c) => c.url.endsWith("/collections/c/items/b"))).toBe(true);
        expect(client.profile.fieldsApplied).toBe("yes");
    });

    it("asks for the assets too when media types are chosen, so that they can be tested", async () => {
        const calls = api({conformsTo: FIELDS, fields: "works"});
        const client = await StacClient.connect("https://api.test/v1");
        const found = await client.select({collection: "c", mediaTypes: ["image/tiff; application=geotiff; profile=cloud-optimized"]});
        expect((searches(calls)[0].body?.fields as { include: string[] }).include).toContain("assets");
        expect(found.items).toHaveLength(1);
    });

    it("reads full items when asked to, and on servers without the extension", async () => {
        let calls = api({conformsTo: FIELDS, fields: "works"});
        let client = await StacClient.connect("https://api.test/v1");
        const full = await client.select({collection: "c", fullItems: true});
        expect(searches(calls)[0].body?.fields).toBeUndefined();
        expect(full.lightCandidates).toBeUndefined();
        expect(full.candidates.every((c) => c.item.assets)).toBe(true);
        calls = api();
        client = await StacClient.connect("https://api.test/v1");
        await client.select({collection: "c"});
        expect(searches(calls)[0].body?.fields).toBeUndefined();
    });

    it("searches again in full when the light items are unusable, and does not try again on that server", async () => {
        const calls = api({conformsTo: FIELDS, fields: "breaks"});
        const client = await StacClient.connect("https://api.test/v1");
        const found = await client.select({collection: "c"});
        expect(found.items.map((i) => i.id)).toEqual(["b"]);
        expect(found.lightCandidates).toBeUndefined();
        expect(searches(calls).map((c) => c.body?.fields !== undefined)).toEqual([true, false]);
        expect(client.profile.fieldsApplied).toBe("no");
        await client.select({collection: "c"});
        expect(searches(calls).map((c) => c.body?.fields !== undefined)).toEqual([true, false, false]);
    });

    it("searches again in full when a picked item cannot be read in full", async () => {
        const calls = api({conformsTo: FIELDS, fields: "works", noItemById: true});
        const client = await StacClient.connect("https://api.test/v1");
        const found = await client.select({collection: "c"});
        expect(found.items[0].assets.data).toBeDefined();
        expect(searches(calls).map((c) => c.body?.fields !== undefined)).toEqual([true, false]);
        expect(client.profile.fieldsApplied).toBe("no");
    });
});

describe("an order the server does not keep", () => {
    const SORT = [...CORE, C("item-search#sort")];
    const request = {collections: ["c"], sortby: [{field: "eo:cloud_cover", direction: "asc" as const}]};

    it("is noticed on the first page, said in the plan and remembered", async () => {
        api({conformsTo: SORT, unsorted: true});
        const client = await StacClient.connect("https://api.test/v1");
        const search = client.search(request);
        expect((await search.collect()).map((i) => i.id)).toEqual(["a", "b", "c"]);
        expect(search.plan.degradations.map((d) => d.kind)).toContain("sort-ignored");
        expect(client.profile.sortApplied).toBe("no");
        expect(client.plan(request).degradations.map((d) => d.kind)).toContain("sort-ignored");
    });

    it("is trusted when the first page is in order", async () => {
        api({conformsTo: SORT});
        const client = await StacClient.connect("https://api.test/v1");
        const search = client.search(request);
        expect((await search.collect()).map((i) => i.id)).toEqual(["b", "a", "c"]);
        expect(search.plan.degradations.map((d) => d.kind)).not.toContain("sort-ignored");
        expect(client.profile.sortApplied).toBe("yes");
    });

    it("is left undecided when the page does not tell", async () => {
        api({conformsTo: SORT, items: [item("x", 10, "2024-01-01"), item("y", 10, "2024-01-02")]});
        const client = await StacClient.connect("https://api.test/v1");
        await client.search(request).collect();
        expect(client.profile.sortApplied).toBe("unknown");
    });
});

describe("items from a source of the application", () => {
    it("tests every item of the source against the request, without a search request", async () => {
        const calls = api();
        const client = await StacClient.connect("https://api.test/v1");
        const seen: unknown[] = [];
        const source: ItemSource = async function* (request) {
            seen.push(request.collections);
            yield [ITEMS[0], ITEMS[1]];
            yield [ITEMS[2], item("other", 1, "2024-02-10", {platform: "l8"})];
        };
        const search = client.search({collections: ["c"], datetime: "2024-02/2024-03", where: {"eo:cloud_cover": {lt: 70}, platform: {eq: "s2"}}}, {source});
        const pages = [];
        for await (const page of search.pages()) pages.push(page);
        expect(pages.flatMap((p) => p.items.map((i) => i.id))).toEqual(["b", "c"]);
        expect(pages.map((p) => p.scanned)).toEqual([2, 4]);
        expect(seen).toEqual([["c"]]);
        expect(searches(calls)).toHaveLength(0);
        expect(search.plan.filterEncoding).toBe("client");
        expect(search.plan.degradations[0]).toMatchObject({kind: "item-source"});
        expect(search.rejected).toEqual({datetime: 1, "where.platform": 1});
    });

    it("stops at maxItems and at maxScanned", async () => {
        api();
        const client = await StacClient.connect("https://api.test/v1");
        let yielded = 0;
        const many: ItemSource = async function* () {
            for (let n = 0; n < 50; n++) { yielded++; yield [item(`i${n}`, 10, "2024-01-01")]; }
        };
        expect((await client.search({maxItems: 3}, {source: many}).collect()).length).toBe(3);
        expect(yielded).toBe(3);
        yielded = 0;
        expect((await client.search({maxScanned: 5, where: {"eo:cloud_cover": {gt: 90}}}, {source: many}).collect()).length).toBe(0);
        expect(yielded).toBe(5);
    });
});

describe("a static catalog", () => {
    it("reads each catalog and collection once, items every time, and again after reloadCollections", async () => {
        const reads = new Map<string, number>();
        const base = "https://files.test/stac";
        const docs: Record<string, unknown> = {
            "/stac/catalog.json": {type: "Catalog", id: "root", stac_version: "1.0.0", description: "", links: [{rel: "child", href: "./c/collection.json"}]},
            "/stac/c/collection.json": {...COLLECTION, stac_version: "1.0.0", links: [{rel: "item", href: "./a.json"}, {rel: "item", href: "./b.json"}]},
            "/stac/c/a.json": {...ITEMS[0], links: []},
            "/stac/c/b.json": {...ITEMS[1], links: []},
        };
        vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
            const path = new URL(String(input)).pathname;
            reads.set(path, (reads.get(path) ?? 0) + 1);
            return docs[path] ? json(docs[path]) : json({}, 404);
        }));
        const client = await StacClient.connect(`${base}/catalog.json`);
        await client.collections();
        expect((await client.search({collections: ["c"]}).collect()).length).toBe(2);
        expect((await client.search({collections: ["c"], where: {"eo:cloud_cover": {lt: 10}}}).collect()).map((i) => i.id)).toEqual(["b"]);
        expect(reads.get("/stac/c/collection.json")).toBe(1);
        expect(reads.get("/stac/c/a.json")).toBe(2);
        client.reloadCollections();
        await client.search({collections: ["c"]}).collect();
        expect(reads.get("/stac/c/collection.json")).toBe(2);
    });
});

describe("a filter the server applies loosely", () => {
    const CQL2 = [...CORE, C("item-search#filter"), "http://www.opengis.net/spec/cql2/1.0/conf/basic-cql2", "http://www.opengis.net/spec/cql2/1.0/conf/cql2-json"];
    /** A server that answers a filter with the items given, whatever the filter says. */
    function answering(items: StacItemJson[]) {
        const calls: Call[] = [];
        vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
            const url = new URL(String(input));
            const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : undefined;
            calls.push({method: init?.method ?? "GET", url: String(input), body});
            if (url.pathname === "/v1") {
                return json({type: "Catalog", id: "t", stac_version: "1.0.0", description: "", conformsTo: CQL2,
                    links: [{rel: "data", href: "https://api.test/v1/collections"}, {rel: "search", href: "https://api.test/v1/search", method: "POST"}]});
            }
            if (url.pathname === "/v1/search") return json({type: "FeatureCollection", features: items, links: [], numberMatched: items.length});
            return json({}, 404);
        }));
        return calls;
    }
    const request = {collections: ["c"], where: {"eo:cloud_cover": {lte: 10}}};

    it("keeps the filter on the server and tests the items here too (Planetary Computer: 10.3 % for <= 10)", async () => {
        const calls = answering([item("a", 2, "2024-01-01"), item("b", 10.324785, "2024-01-02"), item("c", 9, "2024-01-03"), item("d", 0, "2024-01-04"),
            item("e", 7, "2024-01-05"), item("f", 1, "2024-01-06")]);
        const client = await StacClient.connect("https://api.test/v1");
        const search = client.search(request);
        const pages = [];
        for await (const page of search.pages()) pages.push(page);
        expect(pages[0].items.map((i) => i.id)).toEqual(["a", "c", "d", "e", "f"]);
        expect(pages[0].matched).toEqual({value: 6, exact: false});
        expect(search.plan.filterEncoding).toBe("cql2-json");
        expect(search.plan.degradations).toContainEqual({kind: "filter-inexact", failed: 1, of: 6});
        // The server did filter: it is not written off, and one request was enough.
        expect(client.profile.filterApplied).toBe("unknown");
        expect(searches(calls)).toHaveLength(1);
    });

    it("does not conclude from a page too small to tell: one item that fails is left out, the filter stays", async () => {
        const calls = answering([item("only", 10.324785, "2024-01-01")]);
        const client = await StacClient.connect("https://api.test/v1");
        expect(await client.search({...request, limit: 1, maxItems: 1}).collect()).toEqual([]);
        expect(client.profile.filterApplied).toBe("unknown");
        expect(searches(calls)).toHaveLength(1);
    });

    it("still finds a server that ignores the filter: most of the page fails it", async () => {
        const calls = answering([item("a", 80, "2024-01-01"), item("b", 5, "2024-01-02"), item("c", 60, "2024-01-03"), item("d", 90, "2024-01-04"), item("e", 40, "2024-01-05")]);
        const client = await StacClient.connect("https://api.test/v1");
        const search = client.search(request);
        expect((await search.collect()).map((i) => i.id)).toEqual(["b"]);
        expect(client.profile.filterApplied).toBe("no");
        expect(search.plan.filterEncoding).toBe("client");
        expect(searches(calls).length).toBeGreaterThan(1);
    });
});
