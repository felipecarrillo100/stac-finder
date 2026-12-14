// Counting without reading: `client.search({...request, limit: 1}).matched()` (docs/searching.md, "Counting without reading").
// Each test pins a claim of that section.
import {describe, expect, it} from "vitest";
import {StacClient, type StacItemJson} from "../src/index.js";

const BASE = "https://counting.test/v1";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});
const landing = {type: "Catalog", id: "t", stac_version: "1.1.0", conformsTo: [],
    links: [{rel: "search", href: `${BASE}/search`, type: "application/geo+json"}, {rel: "data", href: `${BASE}/collections`}]};
const feature = (id: string): StacItemJson => ({type: "Feature", stac_version: "1.1.0", id, collection: "c", geometry: null, bbox: [0, 0, 1, 1],
    properties: {datetime: "2024-06-01T00:00:00Z"}, links: [], assets: {}});
const page = (features: StacItemJson[], extra: Record<string, unknown> = {}) => ({type: "FeatureCollection", features, links: [], ...extra});

/** A server that answers searches with `answer`; the landing page is served, every other request is recorded. */
async function server(answer: (url: URL) => unknown, options: Parameters<typeof StacClient.connect>[1] = {}) {
    const calls: URL[] = [];
    const fetch = (async (input: string | URL | Request) => {
        const url = new URL(String(input));
        if (url.pathname === "/v1" || url.pathname === "/v1/") return json(200, landing);
        if (url.pathname === "/v1/conformance") return json(200, {conformsTo: []});
        calls.push(url);
        return json(200, answer(url));
    }) as typeof globalThis.fetch;
    const client = await StacClient.connect(BASE, {fetch, verify: "never", retry: {attempts: 1}, method: "GET", ...options});
    return {client, calls};
}

describe("matched() on a limit: 1 search counts with one small request", () => {
    it("reads numberMatched: {value, exact: true}, from one request that asks for one item", async () => {
        const {client, calls} = await server(() => page([feature("a")], {numberMatched: 41}));
        expect(await client.search({collections: ["c"], limit: 1}).matched()).toEqual({value: 41, exact: true});
        expect(calls).toHaveLength(1);
        expect(calls[0].searchParams.get("limit")).toBe("1");
    });

    it("reads context.matched when the server has no numberMatched", async () => {
        const {client} = await server(() => page([feature("a")], {context: {returned: 1, limit: 1, matched: 7}}));
        expect(await client.search({limit: 1}).matched()).toEqual({value: 7, exact: true});
        expect(client.profile.counts).toBe("context");
    });

    it("is undefined when the server reports no total: a count the application must not show as 0", async () => {
        const {client} = await server(() => page([feature("a")]));
        expect(client.profile.counts).toBe("unknown");   // not seen yet
        expect(await client.search({limit: 1}).matched()).toBeUndefined();
        expect(client.profile.counts).toBe("none");      // seen: this server reports none
    });

    it("is {value: 0, exact: true} when the server reports a total of nothing", async () => {
        const {client} = await server(() => page([], {numberMatched: 0}));
        expect(await client.search({limit: 1}).matched()).toEqual({value: 0, exact: true});
    });

    it("is undefined, not 0, when nothing matches and no total is reported", async () => {
        const {client} = await server(() => page([]));
        expect(await client.search({limit: 1}).matched()).toBeUndefined();
    });

    it("is an upper bound (exact: false) when the client tests items the server did not", async () => {
        // No filter, query or sort is declared: the cloud-cover predicate runs on the client.
        const {client} = await server(() => page([feature("a")], {numberMatched: 41}));
        const search = client.search({where: {"eo:cloud_cover": {lt: 20}}, limit: 1});
        expect(search.plan.clientApplies.some((p) => p.part === "filter")).toBe(true);
        expect(await search.matched()).toEqual({value: 41, exact: false});
    });

    it("does not scan: a server that ignores limit and sends a next link costs one request", async () => {
        const many = Array.from({length: 30}, (_, i) => feature(`i${i}`));
        const {client, calls} = await server(() => page(many, {numberMatched: 900, links: [{rel: "next", href: `${BASE}/search?token=2`}]}));
        expect(await client.search({limit: 1}).matched()).toEqual({value: 900, exact: true});
        expect(calls).toHaveLength(1);
    });

    it("reads the first page once when matched() is read twice", async () => {
        const {client, calls} = await server(() => page([feature("a")], {numberMatched: 3}));
        const search = client.search({limit: 1});
        expect([await search.matched(), await search.matched()]).toEqual([{value: 3, exact: true}, {value: 3, exact: true}]);
        expect(calls).toHaveLength(1);
    });

    it("rejects with the signal's reason when the signal is aborted: not an error to show", async () => {
        const {client, calls} = await server(() => page([feature("a")], {numberMatched: 3}));
        const controller = new AbortController();
        controller.abort(new DOMException("cancelled", "AbortError"));
        await expect(client.search({limit: 1}, {signal: controller.signal}).matched()).rejects.toMatchObject({name: "AbortError"});
        expect(calls).toHaveLength(0);
    });

    it("one count per collection runs side by side, each with its own total", async () => {
        const {client} = await server((url) => page([feature("a")], {numberMatched: url.searchParams.get("collections") === "a" ? 10 : 20}));
        const totals = await Promise.all(["a", "b"].map((id) => client.search({collections: [id], limit: 1}).matched()));
        expect(totals).toEqual([{value: 10, exact: true}, {value: 20, exact: true}]);
    });
});

describe("what troubleshooting step 0 reads after matched(): the plan's degradations and the profile", () => {
    it("a server that cannot apply the filter: filter-client-side in the plan, and the profile has nothing to say yet", async () => {
        const {client} = await server(() => page([feature("a")], {numberMatched: 41}));
        const search = client.search({where: {"eo:cloud_cover": {lt: 20}}, limit: 1});
        await search.matched();
        expect(search.plan.degradations.map((d) => d.kind)).toContain("filter-client-side");
        expect([client.profile.filterApplied, client.profile.sortApplied]).toEqual(["unknown", "unknown"]);
    });
});
