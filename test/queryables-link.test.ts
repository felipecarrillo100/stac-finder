// The queryables of a server that declares no Filter but advertises the link (Earth Search), and the type of a
// property it gives only as a $ref to a STAC extension (docs/searching.md, `queryables`).
import {describe, expect, it} from "vitest";
import {StacClient} from "../src/index.js";
import {refType, REF_TYPED_FIELDS} from "../src/queryable-fields.js";

const BASE = "https://queryables.test/v1";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});
const EXT = "https://stac-extensions.github.io";
const ref = (ext: string, field: string) => ({$ref: `${EXT}/${ext}/v1.0.0/schema.json#/definitions/fields/properties/${field}`});
const QUERYABLES_REL = "http://www.opengis.net/def/rel/ogc/1.0/queryables";

/** A server with the Query extension only (no Filter), a collection `c` with summaries, and what the queryables endpoint answers. */
async function server(options: { advertise: boolean; endpoint: () => Response; conformsTo?: string[] }) {
    const calls: string[] = [];
    const collection = {type: "Collection", id: "c", stac_version: "1.1.0", description: "d", license: "x", extent: {spatial: {bbox: [[0, 0, 1, 1]]}, temporal: {interval: [["2020-01-01T00:00:00Z", null]]}},
        summaries: {platform: ["a", "b"], gsd: [10]},
        links: [{rel: "self", href: `${BASE}/collections/c`}, {rel: "root", href: BASE}, ...(options.advertise ? [{rel: QUERYABLES_REL, href: `${BASE}/collections/c/queryables`}] : [])]};
    const fetch = (async (input: string | URL | Request) => {
        const url = new URL(String(input));
        calls.push(url.pathname);
        if (url.pathname === "/v1" || url.pathname === "/v1/") return json(200, {type: "Catalog", id: "t", stac_version: "1.1.0", conformsTo: [],
            links: [{rel: "search", href: `${BASE}/search`}, {rel: "data", href: `${BASE}/collections`}]});
        if (url.pathname === "/v1/conformance") return json(200, {conformsTo: options.conformsTo ?? ["https://api.stacspec.org/v1.0.0/item-search", "https://api.stacspec.org/v1.0.0/item-search#query"]});
        if (url.pathname === "/v1/collections") return json(200, {collections: [collection], links: []});
        if (url.pathname === "/v1/collections/c") return json(200, collection);
        if (url.pathname === "/v1/collections/c/queryables") return options.endpoint();
        return json(404, {code: "NotFound"});
    }) as typeof globalThis.fetch;
    const client = await StacClient.connect(BASE, {fetch, retry: {attempts: 1}});
    return {client, calls: () => calls.filter((p) => p.endsWith("/queryables"))};
}

describe("queryables of a server without the Filter extension", () => {
    it("reads the endpoint it advertises, and types a $ref to an extension from the table", async () => {
        const {client, calls} = await server({advertise: true, endpoint: () => json(200, {properties: {
            "eo:cloud_cover": ref("eo", "eo:cloud_cover"), "view:off_nadir": ref("view", "view:off_nadir"),
            "foo:bar": ref("foo", "foo:bar"), platform: {type: "string", title: "Platform"}}})});
        expect(client.capabilities.filter).toBeFalsy();
        const q = await client.queryables("c");
        // The endpoint's properties first; the summaries' (`platform`, `gsd`) that it does not list after them, because the Query extension takes any property.
        expect(q.map((x) => [x.name, x.type, x.source])).toEqual([
            ["eo:cloud_cover", "number", "queryables"], ["view:off_nadir", "number", "queryables"], ["foo:bar", undefined, "queryables"], ["platform", "string", "queryables"],
            ["gsd", "number", "summaries"]]);
        expect(calls()).toEqual(["/v1/collections/c/queryables"]);
    });

    it("asks once per collection: the details and a later call share the answer", async () => {
        const {client, calls} = await server({advertise: true, endpoint: () => json(200, {properties: {"eo:cloud_cover": ref("eo", "eo:cloud_cover")}})});
        const details = await client.collection("c");
        await client.queryables("c");
        expect(details.queryables.map((x) => [x.name, x.source])).toEqual([["eo:cloud_cover", "queryables"], ["platform", "summaries"], ["gsd", "summaries"]]);
        expect(calls()).toHaveLength(1);
    });

    it("makes no request when the server does not advertise the link: summaries, as before", async () => {
        const {client, calls} = await server({advertise: false, endpoint: () => json(500, {})});
        const q = await client.queryables("c");
        expect(calls()).toEqual([]);
        expect(q.map((x) => [x.name, x.source])).toEqual([["platform", "summaries"], ["gsd", "summaries"]]);
    });

    it("falls back to the summaries when the advertised endpoint fails or lists nothing", async () => {
        for (const endpoint of [() => json(404, {code: "NotFound"}), () => json(200, {properties: {}})]) {
            const {client} = await server({advertise: true, endpoint});
            expect((await client.queryables("c")).map((x) => x.source)).toEqual(["summaries", "summaries"]);
        }
    });

    it("keeps asking at the usual path when the server declares Filter and gives no link (as before)", async () => {
        const {client, calls} = await server({advertise: false, endpoint: () => json(404, {}), conformsTo: ["https://api.stacspec.org/v1.0.0/item-search", "https://api.stacspec.org/v1.0.0/item-search#filter", "http://www.opengis.net/spec/ogcapi-features-3/1.0/conf/cql2-json"]});
        expect(client.capabilities.filter).toBeTruthy();
        await client.queryables("c");
        expect(calls()).toEqual(["/v1/collections/c/queryables"]);
    });

    it("keeps only the endpoint's properties on a server that declares Filter (as before)", async () => {
        const {client} = await server({advertise: true, endpoint: () => json(200, {properties: {"eo:cloud_cover": ref("eo", "eo:cloud_cover")}}),
            conformsTo: ["https://api.stacspec.org/v1.0.0/item-search", "https://api.stacspec.org/v1.0.0/item-search#filter", "http://www.opengis.net/spec/ogcapi-features-3/1.0/conf/cql2-json"]});
        expect((await client.queryables("c")).map((x) => [x.name, x.source])).toEqual([["eo:cloud_cover", "queryables"]]);
    });

    it("lets check() see eo:cloud_cover among the queryables: no warning for a cloud filter", async () => {
        const {client} = await server({advertise: true, endpoint: () => json(200, {properties: {"eo:cloud_cover": ref("eo", "eo:cloud_cover")}})});
        const details = await client.collection("c");
        expect(client.check({collection: "c", maxCloud: 20}, details).filter((p) => p.path.includes("cloud"))).toEqual([]);
    });
});

describe("the type of a $ref queryable", () => {
    it("is read for each field of the table, from the fragment of a stac-extensions schema", () => {
        expect(REF_TYPED_FIELDS.length).toBeGreaterThan(0);
        for (const field of REF_TYPED_FIELDS) {
            expect(refType(ref(field.split(":")[0], field)), field).toMatch(/^(number|string)$/);
        }
        expect(refType(ref("eo", "eo:cloud_cover"))).toBe("number");
        expect(refType(ref("projection", "proj:code"))).toBe("string");
    });

    it("is not guessed for another host, another field, no $ref, or a name that is a prototype key", () => {
        expect(refType({$ref: "https://example.com/schema.json#/definitions/fields/properties/eo:cloud_cover"})).toBeUndefined();
        expect(refType(ref("foo", "foo:bar"))).toBeUndefined();
        expect(refType({type: "number"})).toBeUndefined();
        expect(refType(ref("x", "constructor"))).toBeUndefined();
        expect(refType({$ref: 5})).toBeUndefined();
    });
});
