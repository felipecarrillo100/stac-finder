/**
 * A portable search request, and its compilation for one server into an explained plan: what is sent, what the
 * server applies, what runs in the browser, and every degradation. No network here.
 *
 * The types are in plan-types.ts, the dates in datetime.ts, the filter in filter.ts and the curl/fetch text in
 * request-code.ts; they are re-exported here, so that what imported them from this module still does.
 */
import type {StacCapabilities, ServerProfile} from "./capabilities.js";
import {evaluateCql2, toCql2Text, whereToQuery, type Cql2Json} from "./cql2.js";
import {datetimeRange, normaliseDatetime} from "./datetime.js";
import {andOf, conjuncts, exceptConjuncts, outsidePeriods, requestFilter, splitFilter, textOf} from "./filter.js";
import {intersectsArea, bboxOf, isBbox} from "./geometry.js";
import type {StacItemJson} from "./json.js";
import {codeOf, getParams, withQuery} from "./request-code.js";
import type {Degradation, FilterEncoding, HttpRequestSpec, PlanOptions, PlanPart, SearchPlan, StacSearchRequest} from "./plan-types.js";

// What this module held before 1.2.1, still importable from here.
export type {DateLike, DatetimeInput, Degradation, FilterEncoding, FilterSplit, HttpRequestSpec, PlanOptions, PlanPart, QueryablesSchema, SearchPlan, StacSearchRequest} from "./plan-types.js";
export {datetimeRange, normaliseDatetime, normaliseInstant} from "./datetime.js";
export {exceptFilter, requestFilter, splitFilter} from "./filter.js";
export {codeOf, getParams, withQuery} from "./request-code.js";

/**
 * The sentences of a plan, for display: what the server is sent and what is tested on the client, each part in a
 * few English words (`"filter (cql2-json)"`, `"bbox (of the geometry)"`, `"excluded periods"`). For an
 * application that translates, the parts themselves are in {@link SearchPlan.serverApplies} and
 * {@link SearchPlan.clientApplies}.
 *
 * @param plan A plan, from `client.plan(request)`, a search or a page.
 * @returns The two lists of words.
 * @example
 * ```ts
 * const words = describePlan(client.plan({collections: [collectionId], datetime: "2024"}));
 * console.log(`sent to the server: ${words.server.join(", ")}; tested here: ${words.client.join(", ") || "nothing"}`);
 * ```
 *
 * @category Search
 */
export function describePlan(plan: Pick<SearchPlan, "serverApplies" | "clientApplies">): {
    /** What the server applies. */
    server: string[];
    /** What the client applies. */
    client: string[];
} {
    const words = (p: PlanPart): string => {
        switch (p.part) {
            case "filter": return p.detail ? `filter (${p.detail})` : "where/filter";
            case "query": return "query extension";
            case "bbox": return p.detail === "of-geometry" ? "bbox (of the geometry)" : "bbox";
            case "except-datetime": return "excluded periods";
            case "geometry": return "the exact shape";
            default: return p.part;
        }
    };
    return {server: plan.serverApplies.map(words), client: plan.clientApplies.map(words)};
}

const sortField = (f: string) => (/^(id|collection|properties\.)/.test(f) ? f : `properties.${f}`);

/**
 * Compiles a request for a server.
 *
 * No network: the plan is made from what is known about the server (its advertised capabilities and the profile
 * learned from earlier responses). Predicates (`where`, `filter`) use the first encoding not excluded of: CQL2-JSON
 * (POST, CQL2 filter conformance with JSON), CQL2-text, the Query extension (only for `where` without `filter`,
 * or a raw `query`; `like` has no Query form), else client-side filtering of the returned items. CQL2 is skipped
 * when the profile found the server ignores filters; without advanced-comparison conformance `in` / `between` are
 * rewritten. A bbox area is sent as `bbox`; a polygon as `intersects` with POST, else as its bbox plus an exact
 * client-side test. `sortby`, `fields` and `q` are dropped when unsupported; the page size is clamped to the
 * profile's largest accepted limit. POST is used unless `options.method` is `"GET"` or the profile says the server
 * needs GET. Each departure from the request is listed in `degradations`.
 *
 * @param searchUrl Absolute URL of the API's search endpoint (usually `{api}/search`).
 * @param request The portable search request.
 * @param caps The server's capabilities (`StacClient.capabilities`, or `parseCapabilities` of its landing page).
 * @param profile What the server was seen to do (`StacClient.profile`, or `emptyProfile(url)` when nothing is
 *   known yet).
 * @param options Method, default page size and encodings to avoid (`PlanOptions`). Default `{}`.
 * @returns The plan: the first page's HTTP request, the filter encoding, the parts applied by server and client,
 *   the degradations, and equivalent `curl` / `fetch` code.
 * @throws `TypeError` (from `URL`) when a GET plan is made and `searchUrl` is not an absolute URL.
 * @example
 * ```ts
 * const api = "...";                              // the STAC API URL, configured by the application
 * const area: Bbox = [west, south, east, north];  // drawn by the user, in degrees
 * const client = await StacClient.connect(api);
 * const plan = planSearch(client.searchUrl!, {area, datetime: "2024", where: {"eo:cloud_cover": {lt: 20}}},
 *     client.capabilities, client.profile);
 * console.log(plan.filterEncoding, plan.degradations, plan.code.curl);
 * ```
 *
 * @category Search
 */
export function planSearch(
    searchUrl: string, request: StacSearchRequest, caps: StacCapabilities, profile: ServerProfile, options: PlanOptions = {},
): SearchPlan {
    const degradations: Degradation[] = [];
    const serverApplies: PlanPart[] = [];
    const clientApplies: PlanPart[] = [];
    const exclude = new Set(options.exclude ?? []);
    // POST when allowed: not forced to GET, not refused before (405), and declared by the search links (or none is).
    const postAllowed = options.method !== "GET" && !profile.postToGet
        && (!caps.searchMethods || caps.searchMethods.includes("POST"));
    const body: Record<string, unknown> = {};

    if (request.collections?.length) { body.collections = request.collections; serverApplies.push({part: "collections"}); }
    if (request.ids?.length) { body.ids = request.ids; serverApplies.push({part: "ids"}); }

    const datetime = normaliseDatetime(request.datetime);
    if (datetime) {
        body.datetime = datetime;
        serverApplies.push({part: "datetime"});
        const given = Array.isArray(request.datetime) ? JSON.stringify(request.datetime) : String(request.datetime);
        if (given !== datetime) degradations.push({kind: "datetime-normalised", from: given, to: datetime});
    }

    // Filter encoding: CQL2-JSON (POST), CQL2-text (GET), the Query extension, else client-side.
    let serverFilter: Cql2Json | undefined, planClientFilter: Cql2Json | undefined, noCql2: string | undefined;
    const hasExcept = !!request.exceptDatetime?.length;
    const hasPredicates = request.where !== undefined || request.filter !== undefined || hasExcept;
    let encoding: FilterEncoding = "none";
    if (hasPredicates || request.query) {
        const f = caps.filter;
        const filterTrusted = profile.filterApplied !== "no";
        const queryTrusted = profile.queryApplied !== "no";
        const whereQuery = request.where && request.filter === undefined ? whereToQuery(request.where) : undefined;
        const candidates: FilterEncoding[] = [];
        if (hasPredicates && f && filterTrusted && f.cql2Json && postAllowed) candidates.push("cql2-json");
        if (hasPredicates && f && filterTrusted && f.cql2Text) candidates.push("cql2-text");
        if (caps.query && queryTrusted && (request.query || whereQuery)) candidates.push("query");
        candidates.push("client");
        encoding = candidates.find((c) => !exclude.has(c)) ?? "client";
        const advanced = !!f?.advancedComparison;
        if (encoding === "cql2-json" || encoding === "cql2-text") {
            const expr = requestFilter(request, advanced)!;
            if (!advanced && JSON.stringify(expr) !== JSON.stringify(requestFilter(request, true))) {
                degradations.push({kind: "operators-rewritten", reason: "in/between as basic comparisons (no advanced-comparison conformance)"});
            }
            // Each part of the top-level AND goes to the server when its CQL2 classes and properties are the
            // server's (and, in text, when it can be written); the others are tested on the client.
            const split = splitFilter(expr, f!.conformance, options.queryables, encoding === "cql2-text");
            if (split.server === undefined) {
                // Nothing the server can apply: the next encoding.
                encoding = caps.query && whereQuery && !exclude.has("query") ? "query" : "client";
                noCql2 = `the server's CQL2 cannot apply it (${split.reason})`;
            } else {
                body.filter = encoding === "cql2-json" ? split.server : toCql2Text(split.server);
                body["filter-lang"] = encoding;
                serverFilter = split.server;
                serverApplies.push({part: "filter", detail: encoding});
                // Excluded periods the server cannot take need no client part: the exact test runs anyway.
                const excepts = new Set(exceptConjuncts(request.exceptDatetime).map((c) => JSON.stringify(c)));
                const clientPart = split.client === undefined ? undefined
                    : andOf(conjuncts(split.client).filter((c) => !excepts.has(JSON.stringify(c))));
                if (clientPart !== undefined) {
                    planClientFilter = clientPart;
                    clientApplies.push({part: "filter"});
                    degradations.push({kind: "filter-split", client: textOf(clientPart), reason: split.reason});
                }
            }
        }
        if (encoding === "query") {
            body.query = {...(whereQuery ?? {}), ...(request.query ?? {})};
            serverApplies.push({part: "query"});
            if (hasPredicates) degradations.push({kind: "filter-via-query", reason: noCql2 ?? (f ? "CQL2 found ignored by this server" : "no CQL2 support")});
            if (hasExcept) degradations.push({kind: "filter-split", client: "exceptDatetime", reason: "the Query extension cannot leave out a period"});
        }
        if (encoding === "client") {
            if (request.where !== undefined || request.filter !== undefined) {
                planClientFilter = requestFilter(request, true, false);
                if (!clientApplies.some((p) => p.part === "filter")) clientApplies.push({part: "filter"});
                degradations.push({kind: "filter-client-side", reason: noCql2 ?? "the server applies no usable filter", maxScanned: request.maxScanned ?? 2000});
            }
            if (request.query) {
                // A raw Query object cannot be evaluated on the client: send it and hope, as given.
                body.query = request.query;
            }
        }
    }

    // Excluded periods: always tested exactly on the client (the server form is exact for instants only).
    if (request.exceptDatetime?.length) clientApplies.push({part: "except-datetime"});

    // Area: bbox as bbox; a polygon as intersects (POST), else its bbox plus an exact client-side test.
    if (request.area) {
        if (isBbox(request.area)) {
            body.bbox = request.area;
            serverApplies.push({part: "bbox"});
        } else if (Array.isArray(request.area)) {
            // A bbox with heights: sent as it is.
            body.bbox = request.area;
            serverApplies.push({part: "bbox"});
        } else if (postAllowed && caps.itemSearch) {
            body.intersects = request.area;
            serverApplies.push({part: "intersects"});
        } else {
            body.bbox = bboxOf(request.area);
            serverApplies.push({part: "bbox", detail: "of-geometry"});
            clientApplies.push({part: "geometry"});
            degradations.push({kind: "area-as-bbox", reason: "GET request: a geometry is sent as its bbox and tested on the client (exactly for polygons, by the bbox for points and lines)"});
        }
    }

    if (request.sortby?.length) {
        if (caps.sort) {
            body.sortby = request.sortby.map((s) => ({field: sortField(s.field), direction: s.direction}));
            serverApplies.push({part: "sortby"});
            if (profile.sortApplied === "no") degradations.push({kind: "sort-ignored", reason: "the server was seen to ignore sortby"});
        } else {
            degradations.push({kind: "sort-dropped", reason: "the server does not advertise sorting"});
        }
    }
    if (request.fields) {
        if (caps.fields) { body.fields = request.fields; serverApplies.push({part: "fields"}); }
        else degradations.push({kind: "fields-dropped"});
    }
    if (request.q) {
        // Basic free-text takes a list of terms (an array in POST, a comma list in GET); advanced takes one string.
        if (caps.freeText) {
            body.q = caps.freeTextAdvanced ? request.q : request.q.split(/[\s,]+/).filter(Boolean);
            serverApplies.push({part: "q"});
        }
        else degradations.push({kind: "q-dropped"});
    }

    let limit = request.limit ?? options.pageSize ?? 50;
    if (profile.maxLimit && limit > profile.maxLimit) {
        degradations.push({kind: "limit-clamped", from: limit, to: profile.maxLimit});
        limit = profile.maxLimit;
    }
    body.limit = limit;
    Object.assign(body, request.extra ?? {});

    // POST by default (no URL length limits); GET when asked, when the server declares only GET, after a 405, and
    // for CQL2-text, which the Filter extension sends as a GET parameter (stac-fastapi accepts only CQL2-JSON in POST).
    const method: "GET" | "POST" = postAllowed && encoding !== "cql2-text" ? "POST" : "GET";
    const http: HttpRequestSpec = method === "POST"
        ? {method, url: searchUrl, headers: {"Content-Type": "application/json", Accept: "application/geo+json"}, body}
        : {method, url: withQuery(searchUrl, getParams(body)), headers: {Accept: "application/geo+json"}};
    return {request, http, filterEncoding: encoding, serverApplies, clientApplies,
        ...(serverFilter !== undefined ? {serverFilter} : {}), ...(planClientFilter !== undefined ? {clientFilter: planClientFilter} : {}),
        degradations, code: codeOf(http)};
}

/**
 * Whether an item satisfies a request: collections, ids, datetime, area and predicates. Used to verify that a
 * server applied what it claims, and to filter on the client when it cannot.
 *
 * The item's time is its `start_datetime`/`end_datetime`, else its `datetime`; it matches when it overlaps the
 * request's interval, and never when it has no parsable time. An item without `collection` passes the collection
 * test. The area test is approximate (see {@link intersectsArea}); predicates are evaluated with
 * {@link evaluateCql2}. The request's `query`, `q`, `sortby` and `fields` are not checked.
 *
 * @param item The STAC item to test.
 * @param request The request it should satisfy.
 * @param parts Which tests to run; each defaults to `true`. Collections and ids are always tested.
 * @param parts.area Test the item's footprint against `request.area`.
 * @param parts.datetime Test the item's time against `request.datetime`.
 * @param parts.predicates Test `request.where` and `request.filter`.
 * @param parts.except Test `request.exceptDatetime` (exactly, see {@link exceptFilter}).
 * @returns `true` when the item passes every test that was run.
 * @throws `Error` when a predicate uses a CQL2 operator {@link evaluateCql2} cannot evaluate.
 * @example
 * ```ts
 * const request: StacSearchRequest = {area, datetime: "2024", where: {"eo:cloud_cover": {lt: 20}}}; // area drawn by the user
 * const items: StacItemJson[] = page.features;  // items returned by a server
 * const kept = items.filter((item) => itemMatches(item, request, {area: false})); // skip the costly area test
 * ```
 *
 * @category Search
 */
export function itemMatches(item: StacItemJson, request: StacSearchRequest, parts: { area?: boolean; datetime?: boolean; predicates?: boolean; except?: boolean } = {}): boolean {
    const {area = true, datetime = true, predicates = true, except = true} = parts;
    if (request.collections?.length && item.collection && !request.collections.includes(item.collection)) return false;
    if (request.ids?.length && !request.ids.includes(item.id)) return false;
    if (datetime) {
        const range = datetimeRange(normaliseDatetime(request.datetime));
        if (range) {
            const p = item.properties;
            const s = Date.parse(String(p.start_datetime ?? p.datetime ?? ""));
            const e = Date.parse(String(p.end_datetime ?? p.datetime ?? ""));
            if (Number.isNaN(s) || s > range[1] || (Number.isNaN(e) ? s : e) < range[0]) return false;
        }
    }
    if (except && !outsidePeriods(item, request.exceptDatetime)) return false;
    if (area && request.area && !intersectsArea(item, request.area)) return false;
    if (predicates) {
        const expr = requestFilter(request, true, false);
        if (expr !== undefined && !evaluateCql2(expr, item)) return false;
    }
    return true;
}
