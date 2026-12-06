// Real servers as tests: one scenario, run live once and recorded (spikes/record-servers.spike.ts), then replayed
// offline by test/servers.test.ts. The recorder trims every response before the client sees it, so the recording
// run and the replay see exactly the same documents, and the fixtures stay small.
import {readdirSync, readFileSync} from "node:fs";
import {join} from "node:path";
import {StacClient, StacFinderError, type Bbox, type StacClientOptions, type StacFinderRequest, type StacLink} from "../src/index.js";
import {FIXTURES} from "./helpers.js";

export const SERVER_FIXTURES = join(FIXTURES, "servers");

/** A server and what the scenario asks of it. */
export interface ServerTarget {
    name: string;
    url: string;
    /** The collection described and searched; default the first one listed. */
    collection?: string;
    area?: Bbox;
    datetime?: string;
    /** Maximum cloud cover, for collections that have it. */
    cloud?: number;
    timeoutMs?: number;
}

const VALE: Bbox = [-43.927, -19.99, -43.861, -19.946];   // Águas Claras mine, Brazil
const BERN: Bbox = [7.42, 46.93, 7.47, 46.97];
const CANYON: Bbox = [-112.2, 36.0, -112.0, 36.2];
const SUMMER = "2024-06-01/2024-09-30";

export const SERVERS: ServerTarget[] = [
    {name: "Earth Search", url: "https://earth-search.aws.element84.com/v1", collection: "sentinel-2-c1-l2a", area: VALE, datetime: SUMMER, cloud: 20},
    {name: "Planetary Computer", url: "https://planetarycomputer.microsoft.com/api/stac/v1", collection: "sentinel-2-l2a", area: VALE, datetime: SUMMER, cloud: 20},
    {name: "Copernicus Data Space", url: "https://stac.dataspace.copernicus.eu/v1", collection: "sentinel-2-l2a", area: VALE, datetime: SUMMER, cloud: 20},
    {name: "INPE BDC", url: "https://data.inpe.br/bdc/stac/v1", collection: "S2-16D-2", area: VALE, datetime: SUMMER, cloud: 20},
    {name: "swisstopo", url: "https://data.geo.admin.ch/api/stac/v1", collection: "ch.swisstopo.swissalti3d", area: BERN},
    {name: "NRCan CCMEO", url: "https://datacube.services.geo.ca/stac/api/"},
    {name: "eoAPI demo", url: "https://stac.eoapi.dev", timeoutMs: 90_000},
    {name: "GEM-15 (static)", url: "https://storage.googleapis.com/climate-and-sustainability/gem-15/stac/catalog.json", area: CANYON},
];

export const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** GEM-15 names its sub-catalogs after their extent: the crawl skips the ones outside the area. */
function gem15LinkBbox(link: StacLink): Bbox | undefined {
    if (!/\/gem-15\//.test(link.href)) return undefined;
    const name = link.title ?? link.href.replace(/\/(catalog|[^/]+)\.json$/, "").split("/").pop() ?? "";
    const sign = (s: string, n: string) => (s === "m" ? -1 : 1) * Number(n);
    let m = /^([pm])(\d+)_([pm])(\d+)$/.exec(name);
    if (m) { const lat = sign(m[1], m[2]), lon = sign(m[3], m[4]); return [lon, lat, lon + 10, lat + 10]; }
    m = /^w([pm]?)(\d+)s([pm]?)(\d+)$/.exec(name);
    if (m) { const lon = sign(m[1], m[2]), lat = sign(m[3], m[4]); return [lon, lat, lon + 1, lat + 1]; }
    return undefined;
}

// ---------------------------------------------------------------------------------------------- recording

/** One request and what came back. */
export interface Exchange {
    method: string;
    url: string;
    body?: string;
    status?: number;
    /** The (trimmed) JSON body, or the start of a body that is not JSON. */
    json?: unknown;
    text?: string;
    /** Response headers the client reads. */
    headers?: Record<string, string>;
    /** The request failed without a response (network, timeout). */
    error?: string;
}

export interface ServerFixture {
    server: string;
    url: string;
    recorded: string;
    /** What the scenario found: the replay must find the same. */
    expected: ScenarioResult;
    exchanges: Exchange[];
}

const KEPT_COLLECTIONS = 3, KEPT_FEATURES = 3, KEPT_ASSETS = 6;

/** Makes a response small: a few collections (the target among them), a few features with a few assets, short descriptions. */
export function trim(json: unknown, keep: string | undefined): unknown {
    if (!json || typeof json !== "object") return json;
    const shorten = (v: unknown): unknown => {
        if (Array.isArray(v)) return v.map(shorten);
        if (!v || typeof v !== "object") return v;
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "description" && typeof x === "string" && x.length > 200 ? `${x.slice(0, 200)}…` : shorten(x)]));
    };
    const doc = shorten(json) as Record<string, unknown>;
    const cut = (key: string, max: number, always: (e: { id?: unknown }) => boolean) => {
        const list = doc[key];
        if (!Array.isArray(list) || list.length <= max) return;
        doc[key] = list.filter((e, i) => i < max || always(e as { id?: unknown }));
        // What was cut cannot be paged to: the list ends here.
        if (Array.isArray(doc.links)) doc.links = doc.links.filter((l) => (l as { rel?: string })?.rel !== "next");
        for (const count of ["numberReturned"]) if (typeof doc[count] === "number") doc[count] = (doc[key] as unknown[]).length;
    };
    cut("collections", KEPT_COLLECTIONS, (c) => c?.id === keep);
    cut("features", KEPT_FEATURES, () => false);
    // Items keep their first assets only (Copernicus and INPE items have dozens).
    const fewAssets = (item: unknown) => {
        const assets = (item as { assets?: unknown })?.assets;
        if (assets && typeof assets === "object" && !Array.isArray(assets) && Object.keys(assets).length > KEPT_ASSETS) {
            (item as { assets: unknown }).assets = Object.fromEntries(Object.entries(assets).slice(0, KEPT_ASSETS));
        }
    };
    if (doc.type === "Feature") fewAssets(doc);
    if (Array.isArray(doc.features)) doc.features.forEach(fewAssets);
    return doc;
}

const keyOf = (method: string, url: string, body: string | undefined) => `${method} ${url} ${body ?? ""}`;

/** A fetch that asks the real server, trims the answer, keeps it, and gives the trimmed answer to the client. */
export function recordingFetch(exchanges: Exchange[], keep: () => string | undefined): typeof fetch {
    return (async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input), method = (init?.method ?? "GET").toUpperCase();
        const body = typeof init?.body === "string" ? init.body : undefined;
        const exchange: Exchange = {method, url, ...(body !== undefined ? {body} : {})};
        exchanges.push(exchange);
        let response: Response;
        try {
            response = await fetch(input, init);
        } catch (e) {
            exchange.error = (e as Error).name === "TimeoutError" || (e as Error).name === "AbortError" ? "timeout" : (e as Error).message;
            throw e;
        }
        exchange.status = response.status;
        const headers: Record<string, string> = {};
        for (const h of ["content-type", "retry-after"]) { const v = response.headers.get(h); if (v) headers[h] = v; }
        if (Object.keys(headers).length) exchange.headers = headers;
        const text = await response.text();
        let out = text;
        try {
            exchange.json = trim(JSON.parse(text), keep());
            out = JSON.stringify(exchange.json);
        } catch {
            exchange.text = out = text.slice(0, 300);
        }
        return new Response(out, {status: response.status, headers});
    }) as typeof fetch;
}

/** A fetch that answers from a recording; a request that was not recorded fails and is listed in `missed`. */
export function replayingFetch(exchanges: Exchange[], missed: string[]): typeof fetch {
    const queues = new Map<string, Exchange[]>();
    for (const e of exchanges) { const k = keyOf(e.method, e.url, e.body); queues.set(k, [...(queues.get(k) ?? []), e]); }
    return (async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input), method = (init?.method ?? "GET").toUpperCase();
        const key = keyOf(method, url, typeof init?.body === "string" ? init.body : undefined);
        const queue = queues.get(key);
        if (!queue?.length) { missed.push(key.slice(0, 300)); throw new TypeError(`not recorded: ${key.slice(0, 200)}`); }
        // The same request sent again (a retry) gets the next recorded answer; the last one repeats.
        const e = queue.length > 1 ? queue.shift()! : queue[0];
        if (e.error) throw new TypeError(e.error);
        // No Retry-After in a replay: the wait it asks for is the server's business, not the test's.
        const {"retry-after": _wait, ...headers} = e.headers ?? {};
        return new Response(e.json !== undefined ? JSON.stringify(e.json) : e.text ?? "", {status: e.status, headers});
    }) as typeof fetch;
}

export function loadFixtures(): ServerFixture[] {
    let files: string[] = [];
    try { files = readdirSync(SERVER_FIXTURES).filter((f) => f.endsWith(".json")).sort(); } catch { /* none recorded yet */ }
    return files.map((f) => JSON.parse(readFileSync(join(SERVER_FIXTURES, f), "utf8")) as ServerFixture);
}

// ----------------------------------------------------------------------------------------------- scenario

type Step<T> = T | { error: string };

/** What the scenario found on one server: what the server claims, what the client did about it, what came back. */
export interface ScenarioResult {
    connect: Step<{
        search: string; staticCatalog: boolean; cql2Json: boolean; cql2Text: boolean; query: boolean; sort: boolean; fields: boolean;
        freeText: boolean; collectionSearch: boolean; searchMethods: string[] | null; stacVersion: string | null;
    }>;
    collections?: Step<{ listed: number; inArea: number | null }>;
    collection?: Step<{ id: string; bands: number; queryables: number; queryableSource: string | null; interval: [string | null, string | null]; mediaTypes: string[] }>;
    /** A filtered search of two pages of two items. */
    search?: Step<{ encoding: string; degradations: string[]; clientApplies: string[]; method: string; items: string[]; pages: number; matched: number | null }>;
    /** Picking the least cloudy item: the large first page. */
    select?: Step<{ found: number; picked: string[]; encoding: string; degradations: string[]; light: boolean; pickedAssets: number }>;
    /** The three newest items, on servers that declare sorting. */
    sorted?: Step<string[]>;
    sample?: Step<{ item: string | null; assets: number }>;
    /** What the client learned about the server on the way. */
    profile?: { filterApplied: string; queryApplied: string; maxLimit: number | null; counts: string; postToGet: boolean; trailingSlash: boolean;
        fieldsApplied: string | null; sortApplied: string | null };
    requests: { total: number; failed: string[] };
}

const failure = (e: unknown): { error: string } => ({error: e instanceof StacFinderError ? e.code : `${(e as Error)?.name}: ${(e as Error)?.message}`.slice(0, 120)});
async function step<T>(run: () => Promise<T>): Promise<Step<T>> {
    try { return await run(); } catch (e) { return failure(e); }
}

/** Runs the scenario with the given fetch (recording or replaying). `fast` shortens retry waits (replay). */
export async function runScenario(t: ServerTarget, f: typeof fetch, fast: boolean, onCollection?: (id: string) => void): Promise<ScenarioResult> {
    const requests: StacFinderRequest[] = [];
    const options: StacClientOptions = {
        fetch: f, onRequest: (r) => requests.push(r), crawl: {linkBbox: gem15LinkBbox},
        ...(t.timeoutMs ? {timeoutMs: t.timeoutMs} : {}), ...(fast ? {retry: {backoffMs: 1}} : {}),
    };
    const result: ScenarioResult = {connect: {error: "not run"}, requests: {total: 0, failed: []}};
    const done = () => {
        result.requests = {total: requests.length, failed: requests.filter((r) => r.status === undefined || r.status >= 400)
            .map((r) => `${r.method} ${new URL(r.url).pathname} ${r.status ?? "no response"}`)};
        return result;
    };
    let client: StacClient;
    try {
        if (t.collection) onCollection?.(t.collection);
        client = await StacClient.connect(t.url, options);
    } catch (e) {
        result.connect = failure(e);
        return done();
    }
    const c = client.capabilities;
    result.connect = {
        search: c.search, staticCatalog: c.staticCatalog, cql2Json: !!c.filter?.cql2Json, cql2Text: !!c.filter?.cql2Text, query: c.query, sort: c.sort,
        fields: c.fields, freeText: c.freeText, collectionSearch: c.collectionSearch, searchMethods: c.searchMethods ?? null, stacVersion: c.stacVersion ?? null,
    };
    let id = t.collection;
    result.collections = await step(async () => {
        const all = await client.collections();
        id ??= all[0]?.id;
        if (id) onCollection?.(id);
        return {listed: all.length, inArea: t.area ? (await client.collections({area: t.area, regional: true})).length : null};
    });
    if (!id) return done();
    const collection = id;
    const where = {collections: [collection], ...(t.area ? {area: t.area} : {}), ...(t.datetime ? {datetime: t.datetime} : {})};
    result.collection = await step(async () => {
        const d = await client.collection(collection);
        return {id: d.id, bands: d.bands.length, queryables: d.queryables.length, queryableSource: d.queryables[0]?.source ?? null, interval: d.interval,
            mediaTypes: d.mediaTypes};
    });
    result.search = await step(async () => {
        const search = client.search({...where, ...(t.cloud !== undefined ? {where: {"eo:cloud_cover": {lt: 50}}} : {}), limit: 2, maxItems: 4});
        const items: string[] = [];
        let pages = 0, matched: number | null = null;
        for await (const page of search.pages()) { pages++; items.push(...page.items.map((i) => i.id)); matched = page.matched?.value ?? matched; }
        const plan = search.plan;
        return {encoding: plan.filterEncoding, degradations: plan.degradations.map((d) => d.kind), clientApplies: plan.clientApplies.map((p) => p.part), method: plan.http.method,
            items, pages, matched};
    });
    result.select = await step(async () => {
        const found = await client.select({collection, ...(t.area ? {area: t.area} : {}), ...(t.datetime ? {datetime: t.datetime} : {}),
            ...(t.cloud !== undefined ? {maxCloud: t.cloud} : {}), maxItems: 200, pick: {rank: "least-cloud"}});
        return {found: found.found, picked: found.items.map((i) => i.id), encoding: found.plan.filterEncoding, degradations: found.plan.degradations.map((d) => d.kind),
            light: found.lightCandidates === true, pickedAssets: Object.keys(found.items[0]?.assets ?? {}).length};
    });
    // Newest first, where the server sorts: is the first page in that order?
    if (c.sort) result.sorted = await step(async () => (await client.search({...where, sortby: [{field: "datetime", direction: "desc"}], limit: 3, maxItems: 3}).collect()).map((i) => i.id));
    result.sample = await step(async () => {
        const item = await client.sampleItem(collection);
        return {item: item?.id ?? null, assets: Object.keys(item?.assets ?? {}).length};
    });
    const p = client.profile;
    result.profile = {filterApplied: p.filterApplied, queryApplied: p.queryApplied, maxLimit: p.maxLimit ?? null, counts: p.counts, postToGet: p.postToGet,
        trailingSlash: p.trailingSlash, fieldsApplied: p.fieldsApplied ?? null, sortApplied: p.sortApplied ?? null};
    return done();
}
