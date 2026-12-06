// What the review before the freeze found (docs/API-REVIEW.md): each test here failed before its fix.
import {describe, expect, it} from "vitest";
import {StacClient, type StacItemJson} from "../src/index.js";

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
        expect((Array.isArray(found) ? found : (found as { items: StacItemJson[] }).items).map((i) => i.id)).toEqual(refs.map((r) => r.id));
        expect(most).toBeLessThanOrEqual(8);
        expect(most).toBeGreaterThan(1);
    });
});
