/**
 * The types of a search request and of its plan: what an application writes, and what the planner says it did.
 * Moved out of plan.ts (1.2.1); `plan.ts` re-exports them, and the entries export them as before.
 */
import type {Cql2Json, WhereComparison} from "./cql2.js";
// Imported for the `{@link}`s of the documentation below, which resolve in the scope of this file.
/* eslint-disable @typescript-eslint/no-unused-vars */
import type {exceptFilter, splitFilter} from "./filter.js";
import type {planSearch} from "./plan.js";
/* eslint-enable @typescript-eslint/no-unused-vars */
import type {AreaInput} from "./json.js";

/** A date or time: an RFC 3339 string (complete or partial, such as `"2024-06"`) or a `Date`.
 *
 * @category Search */
export type DateLike = string | Date;

/**
 * One part of a request, as a {@link SearchPlan} says who applies it: the server (`serverApplies`) or the client
 * (`clientApplies`).
 *
 * `part` is one of: `"collections"`, `"ids"`, `"datetime"`, `"except-datetime"` (the periods left out), `"bbox"`,
 * `"intersects"` (the geometry itself), `"area"` (a static catalog: the area tested on the client), `"geometry"`
 * (the exact shape, tested on the client after the server applied its bbox), `"filter"` (the `where` and
 * `filter` predicates), `"query"` (the predicates sent with the Query extension), `"sortby"`, `"fields"`, `"q"`.
 * The list grows in minor versions as the library learns to send more: give a `switch` over it a default branch.
 *
 * `detail` says more where there is more to say: the encoding of a filter the server is sent (`"cql2-json"`,
 * `"cql2-text"`), `"of-geometry"` for a bbox that stands in for a geometry.
 *
 * @category Search
 */
export interface PlanPart {
    /** Which part of the request. */
    part: "collections" | "ids" | "datetime" | "except-datetime" | "bbox" | "intersects" | "area" | "geometry" | "filter" | "query" | "sortby" | "fields" | "q";
    /** More about it, where there is more to say. */
    detail?: string;
}

/**
 * A date or an interval, wherever the library takes one (a collection filter, a search, a selection):
 *
 * - a partial date is its whole period: `"2024"`, `"2024-06"`, `"2024-06-15"`;
 * - a full RFC 3339 date-time or a `Date` is an instant (UTC when it has no zone);
 * - `"2018/2026"` and `"2024-01-01/.."` are intervals, each end expanded as above;
 * - `[start, end]` is an interval, with `null` for an open end.
 *
 * @category Search
 */
export type DatetimeInput = DateLike | [DateLike | null, DateLike | null];

/**
 * A portable search request: what to find, independent of what a given server supports. {@link planSearch}
 * compiles it for one server; `StacClient.search` plans and runs it.
 *
 * @example
 * ```ts
 * const collection = "...";                                 // a collection id chosen by the user
 * const area: Bbox = [west, south, east, north];            // drawn by the user, in degrees
 * const request: StacSearchRequest = {
 *     collections: [collection],
 *     area,
 *     datetime: "2024",                                     // the whole year
 *     where: {"eo:cloud_cover": {lt: 20}},
 *     sortby: [{field: "eo:cloud_cover", direction: "asc"}],
 *     maxItems: 100,
 * };
 * ```
 *
 * @category Search
 */
export interface StacSearchRequest {
    /** Collection ids to search in. Default: all collections of the API. */
    collections?: string[];
    /** Item ids to return. */
    ids?: string[];
    /** A bbox `[w, s, e, n]` or a (multi)polygon, in longitude/latitude. Items whose footprint intersects it match. */
    area?: AreaInput;
    /**
     * An instant or interval: `"2024"`, `"2024-06"`, `"2024-06-15"` (expanded to the whole period), full RFC 3339
     * values, `"2018/2026"`, or `[start, end]` with `null` for an open end.
     */
    datetime?: DatetimeInput;
    /**
     * Periods to leave out, in the same forms as `datetime` (`"2020-03"`, `["2020-03-01", "2020-05-31"]`,
     * `["2024-06-01", null]` for everything from that day on). An item is left out when its time (its
     * `start_datetime`/`end_datetime`, else its `datetime`) overlaps one of them.
     *
     * STAC's `datetime` parameter takes one interval only, so the periods become a CQL2 filter of basic comparisons
     * (see {@link exceptFilter}), ANDed with `where` and `filter`: sent to servers with CQL2, tested on the client
     * elsewhere (see `SearchPlan.clientApplies`). A period open at both ends leaves out every item.
     */
    exceptDatetime?: DatetimeInput[];
    /** Portable property predicates, compiled to CQL2, the Query extension or a client-side check. */
    where?: Record<string, WhereComparison>;
    /** Raw CQL2-JSON (power users), ANDed with `where`. */
    filter?: Cql2Json;
    /** Raw Query extension object (power users). */
    query?: Record<string, Record<string, unknown>>;
    /**
     * Free-text search: terms separated by spaces or commas (any matches) for basic free-text search, or one
     * expression for advanced free-text search (`"sentinel AND (cloud OR haze)"`). Dropped when the server does not
     * support free-text search. Servers match whole words: `"sent"` does not find "Sentinel".
     */
    q?: string;
    /** Sort order, most significant first. Dropped (with a `sort-dropped` degradation) when the server cannot sort. */
    sortby?: {
        /** A property name (`datetime`, `eo:cloud_cover`); `properties.` is prefixed for the server unless the name is `id`, `collection` or already prefixed. */
        field: string;
        /** `"asc"` (smallest or oldest first) or `"desc"`. */
        direction: "asc" | "desc";
    }[];
    /** Fields extension: which item fields the server returns. Dropped when the server does not support it. */
    fields?: {
        /** Fields to include (`"properties.eo:cloud_cover"`, `"assets"`, ...). */
        include?: string[];
        /** Fields to leave out. */
        exclude?: string[];
    };
    /** Page size. Default: the client's pageSize (50), clamped to what the server was seen to accept. */
    limit?: number;
    /** Stop after this many items (client side, across pages). */
    maxItems?: number;
    /** Budget for client-side filtering: stop after scanning this many items. Default 2000. */
    maxScanned?: number;
    /**
     * Stop after this many pages, whatever they hold. Default 1000. A guard against a server whose pages never
     * end: the other limits count items, and such a server can send pages without any.
     */
    maxPages?: number;
    /** Vendor parameters, passed through unchanged. */
    extra?: Record<string, unknown>;
}

/**
 * How a request's predicates (`where`, `filter`, `query`) reach the server:
 *
 * - `"none"`: the request has no predicates.
 * - `"cql2-json"`: a CQL2-JSON `filter` in a POST body.
 * - `"cql2-text"`: a CQL2-text `filter` (also usable with GET).
 * - `"query"`: the older Query extension.
 * - `"client"`: nothing usable on the server; the client tests the returned items. Every search of a static catalog
 *   (no item search, see `StacCapabilities.staticCatalog`) has this encoding: the client tests every item it reads.
 *
 * @category Search
 */
export type FilterEncoding = "none" | "cql2-json" | "cql2-text" | "query" | "client";

/**
 * A difference between what was asked and what the server is sent, reported in {@link SearchPlan.degradations}.
 * `kind` tells which:
 *
 * - `filter-via-query`: predicates sent through the Query extension instead of CQL2.
 * - `filter-client-side`: predicates applied by the client to the returned items, up to `maxScanned` items.
 * - `operators-rewritten`: `in` / `between` rewritten as basic comparisons.
 * - `area-as-bbox`: a polygon sent as its bbox, then tested exactly on the client.
 * - `sort-dropped`, `fields-dropped`, `q-dropped`: a part the server does not support, left out.
 * - `limit-clamped`: the page size lowered to the largest the server was seen to accept.
 * - `datetime-normalised`: the datetime rewritten to the full RFC 3339 interval sent.
 * - `filter-inexact`: the server applied the filter loosely; the items are tested on the client too.
 * - `sort-ignored`: `sortby` was sent, but the server's first page was not in that order.
 * - `item-source`: the items come from an item source given to the search and are tested on the client.
 * - `static-catalog`: the catalog has no item search; its `item` links are followed and each item is tested on the
 *   client, up to `maxScanned` items.
 *
 * @category Search
 */
export type Degradation =
    | {
        /** Predicates are sent through the Query extension. */
        kind: "filter-via-query";
        /** Why CQL2 is not used. */
        reason: string;
    }
    | {
        /** Predicates are applied by the client. */
        kind: "filter-client-side";
        /** Why the server cannot apply them. */
        reason: string;
        /** Items scanned at most before the search stops (the request's `maxScanned`, default 2000). */
        maxScanned: number;
    }
    | {
        /** Advanced comparison operators were rewritten. */
        kind: "operators-rewritten";
        /** What was rewritten and why. */
        reason: string;
    }
    | {
        /** A polygon area is sent as its bbox. */
        kind: "area-as-bbox";
        /** Why `intersects` is not used. */
        reason: string;
    }
    | {
        /** `sortby` was left out. */
        kind: "sort-dropped";
        /** Why the server cannot sort. */
        reason: string;
    }
    | {
        /** `fields` was left out: the server does not support the Fields extension. */
        kind: "fields-dropped";
    }
    | {
        /** `q` was left out: the server does not support free-text search. */
        kind: "q-dropped";
    }
    | {
        /** The page size was lowered. */
        kind: "limit-clamped";
        /** The page size asked for. */
        from: number;
        /** The page size sent. */
        to: number;
    }
    | {
        /**
         * An OGC API - Features server without STAC item search: the collection's `items` endpoint is read with
         * `bbox`, `datetime` and `limit`, and everything else is tested on the client.
         */
        kind: "collection-items";
        /** What happens instead of a STAC search. */
        reason: string;
        /** Items read at most before the search stops (the request's `maxScanned`, default 2000). */
        maxScanned: number;
    }
    | {
        /**
         * The server applied the filter, but not exactly: some items of its first page failed it (Planetary Computer
         * returns 10.3 % cloud for `<= 10`). The filter stays on the server and every item is tested on the client too.
         */
        kind: "filter-inexact";
        /** How many items of the first page failed the filter. */
        failed: number;
        /** How many items the first page had. */
        of: number;
    }
    | {
        /** The server was sent `sortby` but its first page was not in that order: the items come in the server's order. */
        kind: "sort-ignored";
        /** What was seen. */
        reason: string;
    }
    | {
        /** The items come from an item source given to the search, not from the server: each is tested on the client. */
        kind: "item-source";
        /** What happens instead of a search. */
        reason: string;
        /** Items read at most before the search stops (the request's `maxScanned`, default 2000). */
        maxScanned: number;
    }
    | {
        /** A static catalog: items are found by following links and tested on the client. */
        kind: "static-catalog";
        /** What happens instead of a search. */
        reason: string;
        /** Items read at most before the search stops (the request's `maxScanned`, default 2000). */
        maxScanned: number;
    }
    | {
        /**
         * The filter is split: the server applies the parts it supports (see {@link SearchPlan.serverFilter}),
         * the client the others ({@link SearchPlan.clientFilter}), on the items returned.
         */
        kind: "filter-split";
        /** The part tested on the client, as CQL2-text (or CQL2-JSON when it has no text form). */
        client: string;
        /** Why: the CQL2 classes or properties the server does not declare. */
        reason: string;
    }
    | {
        /** The server answered the filter with an error (400): it is tested on the client instead. */
        kind: "filter-refused";
        /** The encoding refused. */
        encoding: FilterEncoding;
        /** The server's message, when it gave one. */
        message: string;
    }
    | {
        /** The datetime was rewritten. */
        kind: "datetime-normalised";
        /** The datetime as given (arrays as JSON). */
        from: string;
        /** The `datetime` parameter sent. */
        to: string;
    };

/** One HTTP request, ready for `fetch`: what a {@link SearchPlan} sends for its first page.
 *
 * @category Search */
export interface HttpRequestSpec {
    /** POST (body as JSON) or GET (everything in the query string). */
    method: "GET" | "POST";
    /** The search URL; for GET it includes the query parameters. */
    url: string;
    /** Request headers: `Accept: application/geo+json`, plus `Content-Type: application/json` for POST. */
    headers: Record<string, string>;
    /** The JSON body (POST only). */
    body?: Record<string, unknown>;
}

/**
 * A request compiled for one server, with an explanation: the HTTP request sent, which parts the server applies,
 * which the client applies, and every degradation.
 *
 * @category Search
 */
export interface SearchPlan {
    /** The portable request the plan was made from. */
    request: StacSearchRequest;
    /** The HTTP request of the first page. */
    http: HttpRequestSpec;
    /** How the predicates are sent ({@link FilterEncoding}). */
    filterEncoding: FilterEncoding;
    /** The parts of the request the server applies. For display, see {@link describePlan}. */
    serverApplies: PlanPart[];
    /**
     * The parts the client applies to the returned items (they cost scanned items, bounded by maxScanned). For
     * display, see {@link describePlan}.
     */
    clientApplies: PlanPart[];
    /** The CQL2 filter the server is sent (with `filterEncoding` `"cql2-json"` or `"cql2-text"`). */
    serverFilter?: Cql2Json;
    /**
     * The CQL2 filter tested on the client, on the items returned: the whole filter when the server applies none
     * of it, the parts it does not support when the filter is split (`filter-split`), else undefined.
     */
    clientFilter?: Cql2Json;
    /** Differences between the request and what is sent, in the order they were found. */
    degradations: Degradation[];
    /** The same request as shell and JavaScript code, for display and debugging. */
    code: {
        /** A `curl` command line. */
        curl: string;
        /** A JavaScript expression with `fetch` that resolves to the response JSON. */
        fetch: string;
    };
}

/**
 * A collection's queryables as served (`/collections/{id}/queryables`, a JSON Schema): what {@link splitFilter}
 * checks a filter against.
 *
 * @category Search
 */
export interface QueryablesSchema {
    /** The properties a filter may name, each a JSON Schema (`type`, `format`, ...). */
    properties?: Record<string, object>;
    /** `false` when a filter may name no other property; servers usually allow others (`true` or absent). */
    additionalProperties?: unknown;
}

/**
 * A filter split by {@link splitFilter}: the parts a server can apply and the parts the client must.
 *
 * @category Search
 */
export interface FilterSplit {
    /** The parts the server is sent (ANDed), or undefined when it can apply none. */
    server?: Cql2Json;
    /** The parts the client tests (ANDed), or undefined when the server applies all. */
    client?: Cql2Json;
    /** Why parts stay on the client (the CQL2 classes or properties missing), empty when none do. */
    reason: string;
}

/** Options of {@link planSearch}.
 *
 * @category Search */
export interface PlanOptions {
    /** `"GET"` forces GET; `"auto"` and `"POST"` use POST unless the server profile says POST is rejected. Default `"auto"`. */
    method?: "auto" | "GET";
    /** Page size when the request gives no `limit`. Default 50. */
    pageSize?: number;
    /** Encodings not to use (the search falls back through the list after verification). */
    exclude?: FilterEncoding[];
    /**
     * The collection's queryables (its `/queryables` JSON Schema), when known: a filter part using a property it
     * does not list stays on the client when the schema has `additionalProperties: false`, and a part comparing a
     * property with a value of another type (a string with a number) stays on the client always.
     */
    queryables?: QueryablesSchema;
}
