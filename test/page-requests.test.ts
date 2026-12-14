// What a page tells about the request that fetched it, and what it is as data (docs/searching.md, "Reading the results").
// Each test pins a claim of that section.
import {describe, expect, it} from "vitest";
import {StacClient, type SearchPage, type StacItemJson} from "../src/index.js";
import {requestCode} from "../src/toolkit.js";

const BASE = "https://pages.test/v1";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});
const landing = {type: "Catalog", id: "t", stac_version: "1.1.0", conformsTo: ["https://api.stacspec.org/v1.0.0/item-search"],
    links: [{rel: "search", href: `${BASE}/search`, type: "application/geo+json"}, {rel: "data", href: `${BASE}/collections`}]};
const feature = (id: string): StacItemJson => ({type: "Feature", stac_version: "1.1.0", id, collection: "c", geometry: {type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]},
    bbox: [0, 0, 1, 1], properties: {datetime: "2024-06-01T00:00:00Z"}, links: [], assets: {}});

/** A POST server of three pages of one item each: the body of a page after the first carries the server's `next` token. */
async function server() {
    const bodies: Record<string, unknown>[] = [];
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(String(input));
        if (url.pathname === "/v1" || url.pathname === "/v1/") return json(200, landing);
        if (url.pathname === "/v1/conformance") return json(200, {conformsTo: landing.conformsTo});
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        bodies.push(body);
        const at = body.next === undefined ? 0 : Number(String(body.next).replace("token-", ""));
        const links = at < 2 ? [{rel: "next", href: `${BASE}/search`, method: "POST", body: {...body, next: `token-${at + 1}`}}] : [];
        return json(200, {type: "FeatureCollection", features: [feature(`item-${at}`)], links});
    }) as typeof globalThis.fetch;
    const client = await StacClient.connect(BASE, {fetch, verify: "never", retry: {attempts: 1}});
    return {client, bodies};
}

async function pagesOf(search: ReturnType<StacClient["search"]>): Promise<SearchPage[]> {
    const pages: SearchPage[] = [];
    for await (const page of search.pages()) pages.push(page);
    return pages;
}

describe("the request of a page", () => {
    it("is the plan's for the first page, and `next.next` of the page before for every later one", async () => {
        const {client, bodies} = await server();
        const pages = await pagesOf(client.search({collections: ["c"], limit: 1}));
        expect(pages).toHaveLength(3);
        // What was sent: no token, then the token of the first page, then the token of the second.
        expect(bodies.map((b) => b.next)).toEqual([undefined, "token-1", "token-2"]);
        // The plan is the first page's request, on every page: it says nothing of the token.
        expect(pages[0].plan.http.body).toEqual(bodies[0]);
        expect(pages[1].plan.http).toEqual(pages[0].plan.http);
        expect(pages[2].plan.http).toEqual(pages[0].plan.http);
        expect(pages[2].plan.code.curl).toBe(pages[0].plan.code.curl);
        // The request that fetched a later page is `next.next` of the page before it, as it was sent.
        expect(pages[0].next?.next.body).toEqual(bodies[1]);
        expect(pages[1].next?.next.body).toEqual(bodies[2]);
        expect(pages[2].next).toBeUndefined();
    });
});

describe("requestCode (stac-finder/toolkit)", () => {
    it("gives the code of the first page as the plan does, and of a later page with its token", async () => {
        const {client} = await server();
        const pages = await pagesOf(client.search({collections: ["c"], limit: 1}));
        expect(requestCode(pages[0].plan.http)).toEqual(pages[0].plan.code);
        const second = requestCode(pages[0].next!.next);
        expect(second.curl).toContain("-X POST");
        expect(second.curl).toContain('"next":"token-1"');
        expect(second.fetch).toContain("token-1");
        expect(requestCode(pages[1].next!.next).curl).toContain('"next":"token-2"');
        expect(second.curl).not.toBe(pages[0].plan.code.curl);
    });

    it("never writes a header value: those named as secret show as <redacted>", () => {
        const code = requestCode({method: "GET", url: "https://x.test/search?limit=1", headers: {Authorization: "Bearer s3cr3t", Accept: "application/geo+json"}}, ["Authorization"]);
        expect(code.curl).toContain("Authorization: <redacted>");
        expect(code.curl + code.fetch).not.toContain("s3cr3t");
        expect(requestCode({method: "GET", url: "https://x.test/", headers: {Authorization: "Bearer s3cr3t"}}).curl).not.toContain("s3cr3t");
    });
});

describe("a page as plain data", () => {
    it("cannot be structured-cloned because of footprints(); without it, it can, and it is plain JSON", async () => {
        const {client} = await server();
        const [page] = await pagesOf(client.search({collections: ["c"], limit: 1, maxItems: 1}));
        expect(typeof page.footprints).toBe("function");
        expect(() => structuredClone(page)).toThrow(/could not be cloned/i);
        const {footprints, ...plain} = page;
        void footprints;
        expect(structuredClone(plain)).toEqual(plain);
        expect(JSON.parse(JSON.stringify(plain))).toEqual(plain);
        // The footprints of a page as data: the function's answer, which is plain JSON as well.
        expect(JSON.parse(JSON.stringify(page.footprints()))).toEqual(page.footprints());
    });
});
