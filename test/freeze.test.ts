// What the review before the freeze found (docs/API-REVIEW.md): each test here failed before its fix.
import {describe, expect, it} from "vitest";
import {resolveAsset, serviceLinks, StacClient, type StacItemJson} from "../src/index.js";
import {cogSources} from "../src/cog.js";

const BASE = "https://freeze.test/v1";
const FEATURES = "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core";
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json", ...headers}});
const landing = (conformsTo: string[] = []) => ({type: "Catalog", id: "t", stac_version: "1.1.0", conformsTo,
    links: [{rel: "search", href: `${BASE}/search`, type: "application/geo+json"}, {rel: "data", href: `${BASE}/collections`}]});
const feature = (id: string): StacItemJson => ({type: "Feature", stac_version: "1.1.0", id, collection: "c", geometry: null, bbox: [0, 0, 1, 1],
    properties: {datetime: "2024-06-01T00:00:00Z"}, links: [], assets: {}});
type Handler = (url: URL, init: RequestInit | undefined, n: number) => Response | Promise<Response>;
/** A client over a fake fetch: the landing page is served, the rest is the test's. */
async function connect(handler: Handler, options: Parameters<typeof StacClient.connect>[1] = {}, conformsTo: string[] = []) {
    const calls: string[] = [];
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(String(input));
        if (url.pathname === "/v1" || url.pathname === "/v1/") return json(200, landing(conformsTo));
        if (url.pathname === "/v1/conformance") return json(200, {conformsTo});
        calls.push(url.toString());
        return handler(url, init, calls.length);
    }) as typeof globalThis.fetch;
    const client = await StacClient.connect(BASE, {fetch, verify: "never", retry: {attempts: 1}, ...options});
    return {client, calls};
}
const page = (features: StacItemJson[], next?: string) => ({type: "FeatureCollection", features, links: next ? [{rel: "next", href: next}] : []});

describe("B1: a search ends", () => {
    it("when empty pages send it round in a circle, and the last page says so", async () => {
        const {client, calls} = await connect((url) => json(200, page([], `${BASE}/search?token=${url.searchParams.get("token") === "A" ? "B" : "A"}`)), {method: "GET"});
        const pages = [];
        for await (const p of client.search({}).pages()) { pages.push(p); if (pages.length > 30) break; }
        expect(pages.length).toBeLessThan(6);
        expect(pages.at(-1)!.stopped).toBe("repeat");
        expect(pages.at(-1)!.next).toBeUndefined();
        expect(calls.length).toBeLessThan(6);
    });

    it("when every empty page points to a new one: after five in a row", async () => {
        const {client} = await connect((_, __, n) => json(200, page([], `${BASE}/search?token=${n}`)), {method: "GET"});
        const pages = [];
        for await (const p of client.search({}).pages()) { pages.push(p); if (pages.length > 30) break; }
        expect(pages).toHaveLength(5);
        expect(pages.at(-1)!.stopped).toBe("empty-pages");
    });

    it("at the page limit, when pages keep coming with items", async () => {
        const {client} = await connect((_, __, n) => json(200, page([feature(`i${n}`)], `${BASE}/search?token=${n}`)), {method: "GET"});
        const pages = [];
        for await (const p of client.search({maxPages: 7, maxScanned: 1e9}).pages()) { pages.push(p); if (pages.length > 30) break; }
        expect(pages).toHaveLength(7);
        expect(pages.at(-1)!.stopped).toBe("max-pages");
        // An ordinary end says nothing.
        const {client: plain} = await connect(() => json(200, page([feature("a")])), {method: "GET"});
        const all = [];
        for await (const p of plain.search({}).pages()) all.push(p);
        expect(all.map((p) => p.stopped)).toEqual([undefined]);
    });
});

describe("B2: matched() after a failure", () => {
    it("asks again: a server that recovered is seen", async () => {
        const {client} = await connect((_, __, n) => (n === 1 ? json(500, {description: "down"}) : json(200, {...page([feature("a")]), numberMatched: 41})), {method: "GET"});
        const search = client.search({});
        await expect(search.matched()).rejects.toBeDefined();
        expect(await search.matched()).toMatchObject({value: 41});
    });
});

describe("B3: the profile's listeners", () => {
    it("are called when the client learnt something, not on every search", async () => {
        const {client} = await connect(() => json(200, {...page([feature("a")]), numberMatched: 1}), {method: "GET", verify: "first-page"});
        let changes = 0;
        client.onProfileChange(() => { changes++; });
        for (let i = 0; i < 3; i++) await client.search({}).collect();
        const after = changes;
        const learnedAt = client.profile.learnedAt;
        for (let i = 0; i < 3; i++) await client.search({}).collect();
        expect(changes).toBe(after);                          // nothing new: nobody is told
        expect(client.profile.learnedAt).toBe(learnedAt);     // and "learned at" stays when nothing was learnt
        expect(after).toBeLessThanOrEqual(1);
    });
});

describe("T9: a wait before trying again", () => {
    it("ends when the request is aborted", async () => {
        const {client} = await connect(() => json(503, {}, {"Retry-After": "30"}), {method: "GET", retry: {attempts: 3, statuses: [503]}});
        const stop = new AbortController();
        const t0 = Date.now();
        setTimeout(() => stop.abort(new Error("the user left")), 30);
        await expect(client.search({}, {signal: stop.signal}).collect()).rejects.toThrow(/the user left/);
        expect(Date.now() - t0).toBeLessThan(2000);
    });
});

describe("T12: items by reference", () => {
    it("are asked for a few at a time", async () => {
        let inFlight = 0, most = 0;
        const {client} = await connect(async (url) => {
            if (url.pathname === "/v1/collections/c") return json(200, {type: "Collection", id: "c", stac_version: "1.1.0", description: "", license: "other",
                extent: {spatial: {bbox: [[0, 0, 1, 1]]}, temporal: {interval: [[null, null]]}}, links: [{rel: "items", href: `${BASE}/collections/c/items`}]});
            inFlight++; most = Math.max(most, inFlight);
            await new Promise((r) => setTimeout(r, 5));
            inFlight--;
            return json(200, feature(url.pathname.split("/").pop()!));
        }, {}, [FEATURES]);
        const refs = Array.from({length: 20}, (_, i) => ({collection: "c", id: `i${i}`}));
        const found = await client.items(refs);
        expect(found.items.map((i) => i.id)).toEqual(refs.map((r) => r.id));
        expect(found.missing).toEqual([]);
        expect(most).toBeLessThanOrEqual(8);
        expect(most).toBeGreaterThan(1);
    });
});

describe("A13: the runs of one search", () => {
    it("do not disturb each other, and each page carries its own run's plan and counts", async () => {
        // A catalog without filters on the server: the client tests `where` and counts what it leaves out.
        const all = [feature("a"), feature("b"), feature("c"), feature("d")].map((f, i) => ({...f, properties: {...f.properties, "eo:cloud_cover": i * 30}}));
        const {client} = await connect(async () => { await new Promise((r) => setTimeout(r, 3)); return json(200, page(all)); }, {method: "GET"});
        const search = client.search({where: {"eo:cloud_cover": {lt: 50}}});
        const read = async () => { const pages = []; for await (const p of search.pages()) pages.push(p); return pages; };
        const [one, two] = await Promise.all([read(), read()]);
        for (const pages of [one, two]) {
            expect(pages.flatMap((p) => p.items.map((i) => i.id))).toEqual(["a", "b"]);
            expect(pages.at(-1)!.rejected).toEqual({"where.eo:cloud_cover": 2});      // two, not four: its own run's
            expect(pages.at(-1)!.plan.clientApplies.map((p) => p.part)).toContain("filter");
        }
        expect(search.rejected).toEqual({"where.eo:cloud_cover": 2});
    });
});

describe("the API at 1.0", () => {
    it("items(): an item that is not there is said, not thrown, on an API as on a static catalog", async () => {
        const {client} = await connect((url) => {
            if (url.pathname === "/v1/collections/c") return json(200, {type: "Collection", id: "c", stac_version: "1.1.0", description: "", license: "other",
                extent: {spatial: {bbox: [[0, 0, 1, 1]]}, temporal: {interval: [[null, null]]}}, links: [{rel: "items", href: `${BASE}/collections/c/items`}]});
            const id = url.pathname.split("/").pop()!;
            return id === "gone" ? json(404, {code: "NotFound"}) : json(200, feature(id));
        }, {}, [FEATURES]);
        const found = await client.items([{collection: "c", id: "a"}, {collection: "c", id: "gone"}, {collection: "c", id: "b"}]);
        expect(found.items.map((i) => i.id)).toEqual(["a", "b"]);
        expect(found.missing).toEqual([{collection: "c", id: "gone"}]);
    });

    it("an access hook may take its time: the token it returns goes with the request", async () => {
        const seen: (string | null)[] = [];
        const {client} = await connect((_, init) => { seen.push(new Headers(init?.headers).get("Authorization")); return json(200, page([feature("a")])); },
            {method: "GET", access: async () => { await new Promise((r) => setTimeout(r, 3)); return {requestHeaders: {Authorization: "Bearer renewed"}}; }});
        await client.search({}).collect();
        expect(seen).toEqual(["Bearer renewed"]);
    });

    it("a saved profile and a saved cursor carry their version; another version is not guessed at", async () => {
        const handler: Handler = (_, __, n) => json(200, page([feature(`i${n}`)], `${BASE}/search?token=${n}`));
        const {client} = await connect(handler, {method: "GET"});
        expect(client.profile.version).toBe(1);
        const pages = [];
        for await (const p of client.search({maxItems: 1}).pages()) pages.push(p);
        // maxItems stopped it: the cursor of the next page is on the page before the last... here on none.
        const first = await (async () => { for await (const p of client.search({}).pages()) return p; return undefined; })();
        expect(first!.next).toMatchObject({version: 1});
        const saved = JSON.parse(JSON.stringify(first!.next));
        expect((await (async () => { for await (const p of client.resume(saved).pages()) return p; return undefined; })())!.items).toHaveLength(1);
        expect(() => client.resume({...saved, version: 2})).toThrow(expect.objectContaining({code: "cursor.version"}));
        // A profile saved before versions existed is read; one of a later version is not used.
        const old = {url: BASE, learnedAt: "2026-01-01T00:00:00.000Z", filterApplied: "ignored", queryApplied: "unknown", counts: "none", postToGet: true, trailingSlash: false, sortApplied: "ignored"};
        const {client: again} = await connect(handler, {method: "GET", profile: old as never});
        expect(again.profile).toMatchObject({version: 1, filterApplied: "no", sortApplied: "no", fieldsApplied: "unknown", counts: "none", postToGet: true});
        const {client: later} = await connect(handler, {method: "GET", profile: {...old, version: 2} as never});
        expect(later.profile).toMatchObject({version: 1, filterApplied: "unknown", postToGet: false});
    });

    it("an area may be any GeoJSON geometry or a bbox with heights; names of 0.x are refused by name", async () => {
        const bodies: Record<string, unknown>[] = [];
        const {client} = await connect((_, init) => { bodies.push(JSON.parse(String(init?.body ?? "{}"))); return json(200, page([feature("a")])); });
        await client.search({area: {type: "Point", coordinates: [0.5, 0.5]}}).collect();
        await client.search({area: [0, 0, -10, 1, 1, 900]}).collect();
        expect(bodies[0].intersects).toEqual({type: "Point", coordinates: [0.5, 0.5]});
        expect(bodies[1].bbox).toEqual([0, 0, -10, 1, 1, 900]);
        const untyped = client as unknown as Record<string, (...args: unknown[]) => unknown>;
        expect(() => untyped.listCollections()).toThrow(/listCollections is now collectionsJson\(\)/);
        expect(() => untyped.findCollections({})).toThrow(/findCollections is now collectionsJson\(filter\)/);
        expect(() => untyped.describeCollection("c")).toThrow(/describeCollection is now collection\(id\)/);
        await expect(StacClient.connect(BASE, {method: "POST"} as never)).rejects.toThrow(/method: "POST" is no longer an option/);
        expect(() => client.check({collection: "c", bands: ["red"]} as never)).toThrow(/the band roles to check are requireBands/);
    });
});

describe("standards", () => {
    const COLLECTION = {type: "Collection", id: "c", stac_version: "1.1.0", description: "", license: "other",
        extent: {spatial: {bbox: [[0, 0, 1, 1]]}, temporal: {interval: [[null, null]]}}};
    /** A client over a fetch that serves the given landing page and leaves the rest to the test. */
    async function over(landingDoc: Record<string, unknown>, handler: (url: URL, init?: RequestInit) => Response, options: Parameters<typeof StacClient.connect>[1] = {}) {
        const calls: string[] = [];
        const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
            const url = new URL(String(input));
            if (url.pathname === "/v1" || url.pathname === "/v1/") return json(200, landingDoc);
            calls.push(url.toString());
            return handler(url, init);
        }) as typeof globalThis.fetch;
        return {client: await StacClient.connect(BASE, {fetch, verify: "never", retry: {attempts: 1}, ...options}), calls};
    }

    it("S1: a link is chosen by its media type: an HTML link listed first is not followed", async () => {
        const doc = {type: "Catalog", id: "t", stac_version: "1.1.0", conformsTo: ["https://api.stacspec.org/v1.0.0/item-search"], links: [
            {rel: "search", href: `${BASE}/search.html`, type: "text/html"},
            {rel: "search", href: `${BASE}/search`, type: "application/geo+json"},
            {rel: "data", href: `${BASE}/collections.html`, type: "text/html"},
            {rel: "data", href: `${BASE}/collections`, type: "application/json"},
        ]};
        const {client, calls} = await over(doc, (url) => {
            if (url.pathname.endsWith(".html")) return new Response("<html>", {status: 200, headers: {"Content-Type": "text/html"}});
            if (url.pathname === "/v1/collections") return json(200, {collections: [COLLECTION], links: []});
            // The first page offers its next page as HTML first, as GeoJSON second.
            return json(200, {type: "FeatureCollection", features: [feature(url.searchParams.get("page") ?? "first")],
                links: url.searchParams.get("page") ? [] : [{rel: "next", href: `${BASE}/next.html`, type: "text/html"}, {rel: "next", href: `${BASE}/search?page=second`, type: "application/geo+json"}]});
        }, {method: "GET"});
        expect(client.searchUrl).toBe(`${BASE}/search`);
        expect((await client.collectionsJson()).map((c) => c.id)).toEqual(["c"]);
        expect((await client.search({}).collect()).map((i) => i.id)).toEqual(["first", "second"]);
        expect(calls.some((u) => u.includes(".html"))).toBe(false);
    });

    it("S4: a collection's items are read from its items link, which need not be the usual path", async () => {
        const doc = {type: "Catalog", id: "t", stac_version: "1.1.0", conformsTo: [FEATURES], links: [{rel: "data", href: `${BASE}/collections`}]};
        const {client, calls} = await over(doc, (url) => {
            if (url.pathname === "/v1/collections") return json(200, {collections: [{...COLLECTION, links: [{rel: "items", href: `${BASE}/data/c/features`, type: "application/geo+json"}]}], links: []});
            if (url.pathname === "/v1/data/c/features") return json(200, {type: "FeatureCollection", features: [feature("a")], links: []});
            return json(404, {});
        });
        expect(client.capabilities.search).toBe("collection-items");
        await client.collectionsJson();
        const search = client.search({collections: ["c"]});
        expect((await search.collect()).map((i) => i.id)).toEqual(["a"]);
        expect(calls.some((u) => u.startsWith(`${BASE}/data/c/features`))).toBe(true);
        expect(calls.some((u) => u.includes("/collections/c/items"))).toBe(false);
        expect(search.plan.http.url).toContain("/data/c/features");      // the plan says what was asked
    });

    it("S5: the old CQL JSON is not taken for CQL2 JSON", async () => {
        const classes = ["https://api.stacspec.org/v1.0.0/item-search", "https://api.stacspec.org/v1.0.0/item-search#filter", "https://api.stacspec.org/v1.0.0-rc.1/item-search#filter:cql-json"];
        const doc = {type: "Catalog", id: "t", stac_version: "1.0.0", conformsTo: classes, links: [{rel: "search", href: `${BASE}/search`, type: "application/geo+json"}]};
        const {client} = await over(doc, () => json(200, page([])));
        expect(client.capabilities.filter).toMatchObject({cql2Json: false, cqlJsonLegacy: true});
        const plan = client.plan({where: {"eo:cloud_cover": {lt: 20}}});
        expect(plan.filterEncoding).not.toBe("cql2-json");
    });

    it("S7: a listing that was cut at a limit says so", async () => {
        const root = {type: "Catalog", id: "root", stac_version: "1.0.0", links: ["a", "b", "c", "d"].map((n) => ({rel: "child", href: `${BASE}/${n}/collection.json`}))};
        const {client} = await over(root, (url) => json(200, {...COLLECTION, id: url.pathname.split("/")[2], links: []}), {crawl: {maxDocuments: 3}});
        const listed = await client.collectionsJson();
        expect(listed.length).toBeLessThan(4);
        expect(client.truncated).toEqual([{what: "collections", limit: "maxDocuments", value: 3}]);
        const {client: whole} = await over(root, (url) => json(200, {...COLLECTION, id: url.pathname.split("/")[2], links: []}));
        expect(await whole.collectionsJson()).toHaveLength(4);
        expect(whole.truncated).toEqual([]);
    });

    it("S10: an area across the antimeridian is warned about", async () => {
        const {client} = await connect(() => json(200, page([])));
        const details = {id: "c", bbox: [-180, -90, 180, 90], subBboxes: [], bands: [], properties: [], interval: [null, null], mediaTypes: [], mediaTypeSource: "none",
            services: [], bandNaming: "none", queryables: [], assets: [], commonNames: {}, raw: {}} as never;
        const codes = (area: [number, number, number, number]) => client.check({collection: "c", area}, details).map((p) => p.code);
        expect(codes([170, -10, -170, 10])).toContain("selection.area-crosses-antimeridian");
        expect(codes([-170, -10, 170, 10])).toContain("selection.area-crosses-antimeridian");
        expect(codes([10, 40, 20, 50])).not.toContain("selection.area-crosses-antimeridian");
    });
});

describe("connect", () => {
    it("puts the trailing slash at the end of the path, not after a query string", async () => {
        const asked: string[] = [];
        const fetch = (async (input: string | URL | Request) => { asked.push(String(input)); return json(404, {}); }) as typeof globalThis.fetch;
        await StacClient.connect("https://q.test/v1?token=X", {fetch, verify: "never", retry: {attempts: 1}}).catch(() => undefined);
        expect(asked.some((u) => u.includes("token=X/"))).toBe(false);
        expect(asked).toContain("https://q.test/v1/?token=X");
    });
});

describe("what a catalog sends is not trusted", () => {
    it("T2: an answer larger than the limit is cancelled and refused", async () => {
        const big = JSON.stringify(page([{...feature("a"), properties: {datetime: "2024-06-01T00:00:00Z", filler: "x".repeat(5000)}}]));
        const {client} = await connect(() => new Response(big, {status: 200, headers: {"Content-Type": "application/json"}}), {method: "GET", maxResponseBytes: 2000});
        await expect(client.search({}).collect()).rejects.toMatchObject({code: "http.too-large", params: expect.objectContaining({maxBytes: 2000})});
        const {client: roomy} = await connect(() => new Response(big, {status: 200, headers: {"Content-Type": "application/json"}}), {method: "GET"});
        expect(await roomy.search({}).collect()).toHaveLength(1);
    });

    it("T3: only http and https links are followed, and an application may refuse more", async () => {
        const {client, calls} = await connect(() => json(200, page([feature("a")], "javascript:alert(1)")), {method: "GET"});
        await expect(client.search({}).collect()).rejects.toMatchObject({code: "link.scheme", params: {scheme: "javascript"}});
        expect(calls).toHaveLength(1);
        const {client: fenced, calls: asked} = await connect(() => json(200, page([feature("a")], "https://internal.test/admin?page=2")),
            {method: "GET", allowLink: (url) => url.hostname === "freeze.test"});
        await expect(fenced.search({}).collect()).rejects.toMatchObject({code: "link.refused"});
        expect(asked.some((u) => u.includes("internal.test"))).toBe(false);
    });

    it("T4: a service or an asset with another scheme is not handed on as something to open", () => {
        const holder = {links: [{rel: "wms", href: "javascript:alert(1)"}, {rel: "wms", href: "https://maps.test/wms", "wms:layers": ["a"]}, {rel: "xyz", href: "data:text/html,x"}]};
        expect(serviceLinks(holder as never).map((s) => s.href)).toEqual(["https://maps.test/wms"]);
        const published = {links: [], assets: {tilejson: {href: "javascript:alert(1)", type: "application/json", roles: ["tiles"]}, wmts: {href: "https://maps.test/wmts", roles: ["wmts"]}}};
        expect(serviceLinks(published as never).map((s) => s.href).filter((h) => !h.startsWith("https:"))).toEqual([]);
        const item = {...feature("a"), assets: {evil: {href: "javascript:alert(1)", type: "image/tiff; application=geotiff"}, good: {href: "https://data.test/a.tif", type: "image/tiff; application=geotiff"}}};
        expect(resolveAsset(item as never, "evil").readable).toBe("no");
        expect(resolveAsset(item as never, "good").readable).toBe("yes");
        // The signers go in an options object (room for more options later); the list alone is accepted too.
        const mine = {id: "mine", matches: () => true, sign: async (u: string) => `${u}?k=1`};
        expect(typeof resolveAsset(item as never, "good", {signers: [mine]}).sign).toBe("function");
        expect(typeof resolveAsset(item as never, "good", [mine]).sign).toBe("function");
        expect(resolveAsset(item as never, "good", {signers: []}).sign).toBeUndefined();
    });

    it("T13: a name from the server cannot reach a prototype", () => {
        const asset = (href: string) => ({href, type: "image/tiff; application=geotiff; profile=cloud-optimized", roles: ["data"], "raster:bands": [{nodata: -9999, unit: "m"}]});
        const item = (id: string): StacItemJson => {
            const f = feature(id) as unknown as Record<string, unknown>;
            // As JSON.parse gives it: "__proto__" as a field of its own.
            const assets = Object.create(null) as Record<string, unknown>;
            assets["__proto__"] = asset(`https://data.test/${id}.tif`);
            return {...f, assets} as unknown as StacItemJson;
        };
        const {spec} = cogSources([item("a"), item("b")]);
        const said = spec.bandDescriptions as Record<string, unknown> | undefined;
        expect(said && Object.keys(said)).toEqual(["__proto__"]);
        expect(JSON.stringify(spec)).toContain('"__proto__":{');
        expect(({} as Record<string, unknown>).unit).toBeUndefined();
    });
});
