/**
 * A running search: the pages of an item search, of a collection's items, of a crawled static catalog or of an
 * application's own item source, with what the client checks and repairs on the way.
 */
import type {ItemSource, PageCursor, SearchPage, StacClient, StacProgress} from "./client.js";
import type {Cql2Json} from "./cql2.js";
import {StacFinderError} from "./errors.js";
import {bboxOf} from "./geometry.js";
import {internalsOf, type ClientInternals} from "./internals.js";
import type {StacItemCollectionJson, StacItemJson, StacLink} from "./json.js";
import {absolutize, pickLink} from "./links.js";
import {itemMatches, type Degradation, type FilterEncoding, type HttpRequestSpec, type SearchPlan, type StacSearchRequest} from "./plan.js";
import {itemFootprints} from "./select.js";
import {crawlItems, staticPlan} from "./static.js";

/** The page limit of a search without a `maxPages` of its own. */
const MAX_PAGES = 1000;
/** The pages without items, one after the other, after which a search ends. */
const EMPTY_PAGES = 5;

/**
 * How many items a first page needs before most of them failing the filter means that the server ignored it. A
 * smaller page cannot tell an ignored filter from one applied loosely; its items are tested on the client either way.
 */
const VERIFY_MIN_ITEMS = 5;

/**
 * A running search, created by {@link StacClient.search} or {@link StacClient.resume}. Each call of pages, items or
 * collect starts the requests again from the first page (or the cursor); `matched` reads the first page once.
 *
 * @category Client
 */
export class StacSearch {
    private _plan: SearchPlan;
    private _first?: Promise<SearchPage | null>;
    /** The response of the first page, kept so that `matched()` and a later read do not request it twice. */
    /** The answer to the first page, shared by the runs of a search: `matched()` and then the items ask once. */
    private _firstResponse: { held?: { spec: string; response: StacItemCollectionJson } } = {};
    private _excluded: FilterEncoding[] = [];
    private _rejected: Record<string, number> = {};
    /** Degradations found while searching (a filter refused), kept across re-plans. */
    private _notes: Degradation[] = [];
    /** The server applies the filter loosely (some items of the first page failed it): every item is tested here too. */
    private _inexact = false;

    private readonly internal: ClientInternals;
    /** Why the request could not be planned, when it could not: thrown by the first page. */
    private _failure?: unknown;

    private constructor(private readonly client: StacClient, private readonly request: StacSearchRequest,
        private readonly signal?: AbortSignal, private readonly cursor?: PageCursor,
        private readonly onProgress?: (progress: StacProgress) => void, private readonly source?: ItemSource) {
        this.internal = internalsOf(client);
        // A request that cannot be planned does not make search() throw: its pages do, as every other failure.
        try {
            this._plan = source ? staticPlan(client.url, request, [], true) : client.plan(request, {exclude: cursor ? excludeBefore(cursor.encoding) : []});
        } catch (e) {
            this._failure = e;
            this._plan = staticPlan(client.url, request, [], true);
        }
    }

    /**
     * Starts a search for a client: what {@link StacClient.search} and {@link StacClient.resume} call.
     *
     * @internal
     */
    static start(client: StacClient, request: StacSearchRequest, options: {
        signal?: AbortSignal; cursor?: PageCursor; onProgress?: (progress: StacProgress) => void; source?: ItemSource;
    } = {}): StacSearch {
        return new StacSearch(client, request, options.signal, options.cursor, options.onProgress, options.source);
    }

    /**
     * Items the client read but left out, counted per requirement: `collections`, `ids`, `datetime`, `area`, or
     * `where.{property}` (a CQL2 `filter` counts as `filter`). Each item counts once, for the first requirement it
     * fails in that order. Only requirements tested in the browser are counted (a static catalog, a collection's
     * items endpoint, a filter the server cannot apply); what the server filters out is never seen. Counts are of
     * the latest reading of the pages, and empty before; each page carries the counts of its own run so far
     * (`SearchPage.rejected`).
     *
     * @returns a copy of the counts
     */
    get rejected(): Record<string, number> {
        return {...(this._latest ?? this)._rejected};
    }

    /** The run whose pages were read last: `plan` and `rejected` report it. Each run has a state of its own. */
    private _latest?: StacSearch;

    /** Counts the requirement an item left out on the client fails first. */
    private reject(item: StacItemJson, parts: { area?: boolean; datetime?: boolean; predicates?: boolean; except?: boolean }): void {
        const key = firstFailing(item, this.request, parts);
        if (key) this._rejected[key] = (this._rejected[key] ?? 0) + 1;
    }

    /** Plans again (after something was learned), keeping the degradations found while searching. */
    private replan(request: StacSearchRequest = this.request): void {
        const plan = this.client.plan(request, {exclude: this._excluded});
        this._plan = this._notes.length ? {...plan, degradations: [...plan.degradations, ...this._notes]} : plan;
    }

    /** The request with its predicates replaced by a filter: what the client or the verification tests. */
    private withFilter(filter: Cql2Json | undefined): StacSearchRequest {
        const {where: _where, filter: _filter, ...rest} = this.request;
        return filter === undefined ? rest : {...rest, filter};
    }

    /** The plan in use (it changes when verification finds that the server ignored a filter). */
    get plan(): SearchPlan {
        if (this._failure !== undefined) throw this._failure;
        return (this._latest ?? this)._plan;
    }

    /**
     * Pages of matching items, following the server's next links.
     *
     * Stops after the last page, after `maxItems` items were kept, or after `maxScanned` items (default 2000) were
     * scanned. Items that fail client-side checks (polygon, predicates) are left out of `items` but counted in
     * `scanned`.
     *
     * @returns An async generator of pages.
     * @throws {@link StacFinderError} (from the generator) when a page request fails and cannot be recovered.
     */
    async *pages(): AsyncGenerator<SearchPage> {
        if (this._failure !== undefined) throw this._failure;
        // Every reading of the pages is a run with a state of its own (the plan in use, the encodings the server
        // refused, what the client left out): two readings at once do not disturb each other.
        const run = new StacSearch(this.client, this.request, this.signal, this.cursor, this.onProgress, this.source);
        run._firstResponse = this._firstResponse;
        this._latest = run;
        yield* run.runPages();
    }

    /** The pages of one run. */
    private async *runPages(): AsyncGenerator<SearchPage> {
        if (this.source) {
            yield* this.clientPages(this.source(this.request, {signal: this.signal}));
            return;
        }
        if (this.client.capabilities.staticCatalog) {
            yield* this.staticPages();
            return;
        }
        const maxItems = this.request.maxItems ?? Infinity;
        const maxScanned = this.request.maxScanned ?? 2000;
        // A filter for one collection on a CQL2 server: its queryables decide which parts the server is sent.
        const collections = this.request.collections ?? [];
        if (!this.cursor && this.client.capabilities.filter && collections.length === 1
            && (this.request.where !== undefined || this.request.filter !== undefined)) {
            const schema = await this.client.queryablesSchema(collections[0]);
            if (this.signal?.aborted) throw this.signal.reason;
            if (schema) this.replan();
        }
        // A server without item search: the collection's items endpoint is read from its `items` link, which need
        // not be the usual path. The plan is made again with it.
        if (!this.cursor && this.client.capabilities.search === "collection-items" && collections.length === 1) {
            await this.internal.itemsUrl(collections[0]).catch(() => undefined);
            if (this.signal?.aborted) throw this.signal.reason;
            this.replan();
        }
        let next: HttpRequestSpec | undefined = this.cursor?.next ?? this._plan.http;
        let verify = !this.cursor && this.internal.options.verify !== "never";
        let index = 0, scanned = 0, kept = 0;
        this._rejected = {};
        // Every request of this run, so that a next link that leads back to one of them ends it; and the pages in a
        // row that held nothing, because the limits on items never stop a server that sends none.
        const sent = new Set<string>();
        const requestKey = (r: HttpRequestSpec) => `${r.method} ${r.url}\n${JSON.stringify(r.body ?? null)}`;
        const maxPages = this.request.maxPages ?? MAX_PAGES;
        let empty = 0;
        while (next) {
            if (this.signal?.aborted) throw this.signal.reason;
            sent.add(requestKey(next));
            let response: StacItemCollectionJson;
            const spec = JSON.stringify(next);
            try {
                if (index === 0 && this._firstResponse.held?.spec === spec) {
                    response = this._firstResponse.held.response;
                } else {
                    // Relative next links and asset hrefs resolve against the URL of the page that carried them.
                    // A large first page is tried once: failing without a status, it is usually too big for the server's
                    // gateway, and a smaller page (see recover) is quicker than retrying the same size.
                    const pageLimit = Number(next.body?.limit ?? new URL(next.url).searchParams.get("limit"));
                    const networkAttempts = index === 0 && pageLimit > 100 ? 1 : undefined;
                    response = absolutize((await this.internal.transport.send(next, this.signal, undefined, undefined, networkAttempts)).json as StacItemCollectionJson, next.url, false);
                    if (index === 0 && !this.cursor) this._firstResponse.held = {spec, response};
                }
            } catch (e) {
                const recovered = this.recover(e as StacFinderError, next, index === 0);
                if (recovered) { next = recovered; continue; }
                throw e;
            }
            const features = response.features ?? [];
            if (index === 0) {
                this.internal.learn({counts: response.numberMatched !== undefined ? "numberMatched" : response.context?.matched !== undefined ? "context" : "none"});
            }
            // Verification: did the server apply the predicates it was sent? If not, re-plan and start again.
            if (verify && features.length) {
                const encoding = this._plan.filterEncoding;
                if (encoding === "cql2-json" || encoding === "cql2-text" || encoding === "query") {
                    // CQL2: only the part sent is checked (a split leaves the rest to the client); Query: all of `where`.
                    const sent = encoding === "query" ? this.request : this.withFilter(this._plan.serverFilter);
                    // Excluded periods are not checked: the server form is exact for instants only, and the Query extension has none.
                    const violating = features.filter((f) => !safeMatches(f, sent, {area: false, datetime: false, except: false}));
                    const key = encoding === "query" ? "queryApplied" : "filterApplied";
                    // Most of a page fails the filter: the server ignored it. Planned again without that encoding.
                    if (violating.length > features.length / 2 && features.length >= VERIFY_MIN_ITEMS) {
                        this.internal.learn({[key]: "no"});
                        this._excluded.push(encoding);
                        this.replan();
                        next = this._plan.http;
                        continue;
                    }
                    // A few items fail it (or the page is too small to tell): the server applies the filter, but not
                    // exactly. It stays on the server, and every item is tested here too. Nothing is learned from it.
                    if (violating.length) {
                        this._inexact = true;
                        this._notes.push({kind: "filter-inexact", failed: violating.length, of: features.length});
                        this._plan = {...this._plan, degradations: [...this._plan.degradations, this._notes[this._notes.length - 1]]};
                    } else this.internal.learn({[key]: "yes"});
                }
                verify = false;
            }
            // The same for the order: is the first page sorted as asked? Told once per server, and said in the plan.
            if (index === 0 && this._plan.serverApplies.some((p) => p.part === "sortby") && this.client.profile.sortApplied === "unknown") {
                const ordered = inOrder(features, this.request.sortby![0]);
                if (ordered !== undefined) {
                    this.internal.learn({sortApplied: ordered ? "yes" : "no"});
                    if (!ordered) {
                        this._notes.push({kind: "sort-ignored", reason: `the first page is not sorted by ${this.request.sortby![0].field}`});
                        this._plan = {...this._plan, degradations: [...this._plan.degradations, this._notes[this._notes.length - 1]]};
                    }
                }
            }
            scanned += features.length;
            this.internal.noteItems(features);
            const clientArea = this._plan.clientApplies.some((p) => p.part === "geometry");
            const clientPredicates = this._plan.clientApplies.some((p) => p.part === "filter") || this._inexact;
            const clientExcept = this._plan.clientApplies.some((p) => p.part === "except-datetime");
            const parts = {area: clientArea, datetime: false, predicates: clientPredicates, except: clientExcept};
            // The client tests only what the server does not apply: the client part of a split filter.
            const tested = !this._inexact && (this._plan.serverFilter !== undefined || this._plan.clientFilter !== undefined) ? this.withFilter(this._plan.clientFilter) : this.request;
            const items = clientArea || clientPredicates || clientExcept || this._plan.clientApplies.some((p) => p.part === "ids")
                ? features.filter((f) => safeMatches(f, tested, parts) || (this.reject(f, parts), false))
                : features;
            const room = maxItems - kept;
            const pageItems = items.slice(0, room);
            kept += pageItems.length;
            const total = response.numberMatched ?? response.context?.matched;
            const link = pickLink(response.links, "next");
            const following = link && kept < maxItems && scanned < maxScanned ? followNext(link, next) : undefined;
            empty = features.length === 0 ? empty + 1 : 0;
            const stopped: SearchPage["stopped"] = !following ? undefined : sent.has(requestKey(following)) ? "repeat"
                : empty >= EMPTY_PAGES ? "empty-pages" : index + 1 >= maxPages ? "max-pages" : undefined;
            const loop = stopped !== undefined;
            const page: SearchPage = {
                items: pageItems, index, returned: features.length, scanned, plan: this._plan, rejected: {...this._rejected},
                matched: total !== undefined ? {value: total, exact: !(clientArea || clientPredicates)} : undefined,
                next: following && !loop ? {version: 1, request: this.request, next: following, encoding: this._plan.filterEncoding} : undefined,
                ...(stopped ? {stopped} : {}),
                footprints: () => itemFootprints(pageItems),
            };
            this.onProgress?.({step: "search", pages: index + 1, scanned, kept, ...(total !== undefined ? {matched: total} : {})});
            yield page;
            index++;
            next = page.next?.next;
        }
    }

    /**
     * Matching items, one by one, across pages.
     *
     * @returns An async generator of items.
     * @throws {@link StacFinderError} (from the generator) when a page request fails and cannot be recovered.
     */
    async *items(): AsyncGenerator<StacItemJson> {
        for await (const page of this.pages()) yield* page.items;
    }

    /**
     * All matching items (up to `max`, or the request's maxItems).
     *
     * @param max Largest number of items to return. Default: no limit besides the request's `maxItems` and
     *   `maxScanned`.
     * @returns A promise of the items.
     * @throws {@link StacFinderError} (the promise rejects) when a page request fails and cannot be recovered.
     */
    async collect(max = Infinity): Promise<StacItemJson[]> {
        const out: StacItemJson[] = [];
        for await (const item of this.items()) {
            out.push(item);
            if (out.length >= max) break;
        }
        return out;
    }

    /**
     * The server's total for the search, from the first page, when it reports one.
     *
     * The first page is requested once and the result cached; a later read of the pages reuses it. To count without reading
     * items, search with `limit: 1` (see "Counting without reading" in docs/searching.md): one request for one item.
     *
     * @returns A promise of the total, or undefined when the server reports none or there are no pages: unknown, not zero.
     * @throws {@link StacFinderError} (the promise rejects) when the first page cannot be read.
     */
    async matched(): Promise<{
        /** The total. */
        value: number;
        /** False when the client filters items, so the server's total is an upper bound. */
        exact: boolean;
    } | undefined> {
        if (!this._first) {
            const first = (async () => {
                for await (const page of this.pages()) return page;
                return null;
            })();
            this._first = first;
            // A failure is not kept: the next call asks again.
            first.catch(() => { if (this._first === first) this._first = undefined; });
        }
        return (await this._first)?.matched;
    }

    /** Pages of a static catalog: crawled items, tested on the client. */
    private async *staticPages(): AsyncGenerator<SearchPage> {
        const roots = await this.internal.staticRoots(this.request.collections);
        const batch = this.request.limit ?? this.internal.options.pageSize ?? 50;
        const stats = {pruned: 0};
        const area = this.request.area ? bboxOf(this.request.area) : undefined;
        yield* this.clientPages(crawlItems(this.client, roots, {batch, maxScanned: this.request.maxScanned ?? 2000, signal: this.signal, area, stats}), stats);
    }

    /** Pages of items that do not come from a search (a crawl, an item source): every item is tested on the client. */
    private async *clientPages(batches: AsyncIterable<StacItemJson[]>, stats: { pruned: number } = {pruned: 0}): AsyncGenerator<SearchPage> {
        const maxItems = this.request.maxItems ?? Infinity;
        const maxScanned = this.request.maxScanned ?? 2000;
        let index = 0, scanned = 0, kept = 0;
        this._rejected = {};
        for await (const read of batches) {
            if (this.signal?.aborted) throw this.signal.reason;
            scanned += read.length;
            this.internal.noteItems(read);
            const pageItems = read.filter((i) => safeMatches(i, this.request, {}) || (this.reject(i, {}), false)).slice(0, maxItems - kept);
            kept += pageItems.length;
            this.onProgress?.({step: "search", pages: index + 1, scanned, kept, ...(stats.pruned ? {pruned: stats.pruned} : {})});
            yield {items: pageItems, index: index++, returned: read.length, scanned, plan: this._plan, rejected: {...this._rejected},
                footprints: () => itemFootprints(pageItems)};
            if (kept >= maxItems || scanned >= maxScanned) return;
        }
    }

    /** Recovers from errors that have a known cure; returns the request to retry, or undefined. */
    private recover(error: StacFinderError, spec: HttpRequestSpec, firstPage: boolean): HttpRequestSpec | undefined {
        const limit = Number(spec.body?.limit ?? new URL(spec.url).searchParams.get("limit"));
        // A first page that fails without an HTTP status is either a refused CORS preflight (POST not allowed) or a
        // response too large for the server's gateway, which then answers 502 without CORS headers: what the browser
        // shows as a network error (Earth Search with 500 Sentinel-2 items). A smaller page first, then GET.
        if (firstPage && error.status === undefined && limit > 100) {
            const smaller = Math.max(100, Math.floor(limit / 2));
            this.internal.learn({maxLimit: smaller});
            this.replan({...this.request, limit: smaller});
            return this._plan.http;
        }
        // POST refused (405), or a first-page POST that failed without an HTTP status (a CORS preflight refused by a
        // server that only allows GET): GET from now on.
        if (spec.method === "POST" && (error.status === 405 || (firstPage && error.status === undefined))) {
            this.internal.learn({postToGet: true});
            if (firstPage) {
                this.replan();
                return this._plan.http;
            }
            return undefined;
        }
        // A filter the server refuses (400 on the first page): the next encoding, ending with the client.
        const encoding = this._plan.filterEncoding;
        if (firstPage && error.status === 400 && (encoding === "cql2-json" || encoding === "cql2-text")
            && !(/limit/i.test(JSON.stringify(error.body ?? "")))) {
            const body = error.body as { description?: unknown; detail?: unknown; message?: unknown } | undefined;
            const message = String(body?.description ?? body?.detail ?? body?.message ?? error.message).slice(0, 300);
            this._notes.push({kind: "filter-refused", encoding, message});
            this._excluded.push(encoding);
            this.replan();
            return this._plan.http;
        }
        // Page size too large: 400 naming the limit, or gateway errors from oversized responses.
        const sizeError = error.status === 413 || error.status === 502 || error.status === 504
            || (error.status === 400 && /limit/i.test(JSON.stringify(error.body ?? "")));
        if (firstPage && sizeError && limit > 10) {
            // The maximum the server names in its answer, when it names one; else half, until it fits.
            const stated = statedLimit(error.body, limit);
            const smaller = stated ?? Math.floor(limit / 2);
            this.internal.learn({maxLimit: smaller});
            this.replan({...this.request, limit: smaller});
            return this._plan.http;
        }
        return undefined;
    }
}

/**
 * The largest page size a server names when it refuses one: "exceeds maximum of 200", "must be less than or equal to
 * 500", "max limit: 100". Undefined when the answer names none below the size that was refused.
 *
 * @internal
 */
export function statedLimit(body: unknown, refused: number): number | undefined {
    const text = typeof body === "string" ? body : JSON.stringify(body ?? "");
    const patterns = [
        /maximum\s+(?:of|is|allowed(?:\s+is)?|limit(?:\s+is)?|value(?:\s+is)?)?\s*:?\s*(\d+)/i,
        /(?:less than or equal to|<=|at most|no more than|not exceed|cannot exceed|must not be greater than|up to)\s*(\d+)/i,
        /max(?:imum)?[_ ]?(?:limit|items|page[_ ]?size|results)\D{0,12}(\d+)/i,
    ];
    for (const p of patterns) {
        const n = Number(p.exec(text)?.[1]);
        if (Number.isInteger(n) && n >= 1 && n < refused) return n;
    }
    return undefined;
}

/**
 * Whether items are in the order of a sort field: true or false, or undefined when they do not tell (fewer than two
 * items have a value, or all values are equal).
 */
function inOrder(items: StacItemJson[], sort: { field: string; direction: "asc" | "desc" }): boolean | undefined {
    const name = sort.field.replace(/^properties\./, "");
    const values = items.map((i) => (name === "id" ? i.id : name === "collection" ? i.collection : i.properties?.[name]))
        .filter((v): v is string | number => typeof v === "number" || (typeof v === "string" && v !== ""))
        // Times compare as times: servers write them with and without fractions and offsets.
        .map((v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v)) ? Date.parse(v) : v));
    if (values.length < 2 || values.some((v) => typeof v !== typeof values[0])) return undefined;
    let rising = 0, falling = 0;
    for (let i = 1; i < values.length; i++) {
        if (values[i] > values[i - 1]) rising++;
        else if (values[i] < values[i - 1]) falling++;
    }
    if (!rising && !falling) return undefined;
    return sort.direction === "asc" ? falling === 0 : rising === 0;
}

function excludeBefore(encoding: FilterEncoding): FilterEncoding[] {
    const order: FilterEncoding[] = ["cql2-json", "cql2-text", "query", "client"];
    const i = order.indexOf(encoding);
    return i > 0 ? order.slice(0, i) : [];
}

/** The first requirement of `request` an item fails: collections, ids, datetime, area, then each `where` property. */
function firstFailing(item: StacItemJson, request: StacSearchRequest, parts: { area?: boolean; datetime?: boolean; predicates?: boolean; except?: boolean }): string | undefined {
    const {area = true, datetime = true, predicates = true, except = true} = parts;
    const none = {area: false, datetime: false, predicates: false, except: false};
    const fails = (r: StacSearchRequest, p: typeof parts) => !safeMatches(item, r, p);
    if (request.collections?.length && fails({collections: request.collections}, none)) return "collections";
    if (request.ids?.length && fails({ids: request.ids}, none)) return "ids";
    if (datetime && request.datetime !== undefined && fails({datetime: request.datetime}, {...none, datetime: true})) return "datetime";
    if (except && request.exceptDatetime?.length && fails({exceptDatetime: request.exceptDatetime}, {...none, except: true})) return "exceptDatetime";
    if (area && request.area && fails({area: request.area}, {area: true, datetime: false, predicates: false})) return "area";
    if (predicates) {
        for (const [k, v] of Object.entries(request.where ?? {})) {
            if (fails({where: {[k]: v}}, {predicates: true, area: false, datetime: false})) return `where.${k}`;
        }
        if (request.filter !== undefined && fails({filter: request.filter}, {predicates: true, area: false, datetime: false})) return "filter";
    }
    return undefined;
}

function safeMatches(item: StacItemJson, request: StacSearchRequest, parts: { area?: boolean; datetime?: boolean; predicates?: boolean; except?: boolean }): boolean {
    try {
        return itemMatches(item, request, parts);
    } catch {
        // An operator the client cannot evaluate: trust the server.
        return true;
    }
}

/**
 * The next request from a next link (method, headers, body and merge as the server gave them).
 *
 * The method is POST only when the link says so. Link headers are added to the current headers. For GET the
 * `Content-Type` header is dropped and there is no body. For POST the body is the link's body merged into the
 * current one when `merge` is true, else the link's body, else the current body.
 *
 * @param link The `next` link of a page.
 * @param current The request of the current page.
 * @returns The request of the next page.
 *
 * @category Client
 */
export function followNext(link: StacLink, current: HttpRequestSpec): HttpRequestSpec {
    const method = (link.method ?? "GET").toUpperCase() === "POST" ? "POST" : "GET";
    // Header names come from the server: a record without a prototype.
    const headers: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, current.headers);
    for (const [k, v] of Object.entries(link.headers ?? {})) headers[k] = Array.isArray(v) ? v.join(", ") : v;
    if (method === "GET") {
        delete headers["Content-Type"];
        return {method, url: link.href, headers};
    }
    const body = link.merge ? {...(current.body ?? {}), ...(link.body ?? {})} : (link.body ?? current.body);
    return {method, url: link.href, headers: {...headers, "Content-Type": "application/json"}, body};
}

