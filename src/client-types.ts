/**
 * The types of the client: its options, what its methods return, the progress it reports, and the page and cursor of a
 * search. Moved out of client.ts (1.2.1); client.ts re-exports them, and the entries export them as before.
 */
import type {BandDescriptor} from "./bands.js";
// Imported for the `{@link}`s of the documentation below, which resolve in the scope of this file.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import type {StacClient} from "./client.js";
import type {ServerProfile} from "./capabilities.js";
import type {AccessHook, HttpRequestHeaders, HttpRequestParameters, StacFinderRequestListener} from "./http.js";
import type {AreaInput, Bbox, StacCollectionJson, StacItemJson, StacLink} from "./json.js";
import type {DatetimeInput, FilterEncoding, HttpRequestSpec, SearchPlan, StacSearchRequest} from "./plan-types.js";
/** Options of {@link StacClient.connect}. All are optional.
 *
 * @category Client */
export interface StacClientOptions {
    /** fetch to use (auth, proxies, tests). Default: the global fetch. */
    fetch?: typeof fetch;
    /**
     * Called after every request of the client (kind `"stac-api"`: landing page, conformance, collections,
     * queryables, searches, crawled documents), with the URL as requested before `rewriteUrl` and without the
     * added `requestParameters`; see {@link StacFinderRequest}.
     */
    onRequest?: StacFinderRequestListener;
    /**
     * Cookies and HTTP authentication of API requests, as LuciadRIA's option: `true` = `"include"`, `false` or
     * unset = `"same-origin"`, or a fetch mode.
     */
    credentials?: boolean | RequestCredentials;
    /**
     * Headers of API requests (`{Authorization: "Bearer …"}`), sent only to the API's origin: never to links on
     * another origin, nor to assets. Shown as `<redacted>` in plans.
     */
    requestHeaders?: HttpRequestHeaders | null;
    /**
     * Query parameters of API requests (`{token: "…"}`), sent only to the API's origin. Not shown in plans or errors.
     */
    requestParameters?: HttpRequestParameters | null;
    /**
     * Decides the options of each API request instead (kind `"stac-api"`), see {@link AccessHook}. It is called
     * before every request, so it is the way to renew a token: the client has no setter for its headers.
     */
    access?: AccessHook;
    /**
     * Rewrites the URL of every request of the client before it is sent (landing page, conformance, collections,
     * queryables, searches and their next pages, items), for example through a CORS proxy. The client never
     * requests assets, so they are not rewritten by it: rewrite those in the library that reads them.
     */
    rewriteUrl?: (url: string) => string;
    /**
     * HTTP method for searches: `"auto"` (default) uses POST where the server takes it (its `search` links, and
     * what the profile learnt: a 405 switches to GET), else GET; `"GET"` always uses GET.
     */
    method?: "auto" | "GET";
    /**
     * Page size of searches whose request gives no `limit`. Default 50: large pages fail on several servers (502
     * or 504). {@link StacClient.select} asks for `SELECT_PAGE_SIZE` (1000).
     */
    pageSize?: number;
    /** Retries of failed API requests (network errors and the listed HTTP statuses). */
    retry?: {
        /** Total number of attempts, including the first. Default 3. */
        attempts?: number;
        /** HTTP statuses that are retried. Default `[429, 502, 503, 504]`. */
        statuses?: number[];
        /**
         * Delay before the first retry, in milliseconds, doubled for each further retry. A `Retry-After` header
         * (seconds or an HTTP date) takes precedence. Default 1000.
         */
        backoffMs?: number;
        /**
         * Longest wait a `Retry-After` header may ask for, in milliseconds. A server asking for longer is not
         * retried: the error says how long it asked to wait. Default 60000.
         */
        maxWaitMs?: number;
    };
    /** Timeout of each API request attempt, in milliseconds. Default 30000. */
    timeoutMs?: number;
    /**
     * Paces the requests of the client, per origin, so that work that makes many of them (crawling a static
     * catalog, {@link StacClient.collectionsMediaTypes}, items read one by one) does not run into a server's rate
     * limit. Default: no pacing; a server that answers 429 is then retried as `retry` says.
     */
    pacing?: {
        /** At most this many requests to one origin at a time. Default: no limit. */
        maxConcurrent?: number;
        /** At least this many milliseconds between the starts of two requests to one origin. Default 0. */
        minIntervalMs?: number;
    };
    /**
     * Check the first page of each search against the request, and fall back when the server ignored a filter.
     * Default `"first-page"`.
     */
    verify?: "first-page" | "never";
    /**
     * The largest answer the client reads, in bytes. Default 64 MiB. A larger one is cancelled and the request
     * fails with `http.too-large`: a catalog is not trusted to send only what is reasonable.
     */
    maxResponseBytes?: number;
    /**
     * Decides whether a URL may be requested: called for every request (the catalog's own URL, and every link a
     * search, a listing or a crawl follows) with the URL as it would be asked. Return false to refuse it
     * (`link.refused`). Only http and https URLs are ever requested, with or without this option. For
     * applications that run on a server, where a link in a catalog could point into the server's own network:
     * allow the hosts you mean to read.
     */
    allowLink?: (url: URL) => boolean;
    /** What an earlier session learned about this server. Ignored when its `url` is not this API's URL. */
    profile?: ServerProfile;
    /**
     * Limits of crawling a static catalog (see `StacCapabilities.staticCatalog`); ignored for APIs. Collections
     * are found through `child` links, items through `item` and `child` links; besides these limits a search
     * reads at most its `maxScanned` items (default 2000) and stops at `maxItems`.
     */
    crawl?: {
        /** How many `child` links deep to follow from the landing page (collections) or a collection (items). Default 4. */
        maxDepth?: number;
        /** Catalog and collection documents read at most per listing or search (items not counted). Default 500. */
        maxDocuments?: number;
        /** Documents requested at the same time. Default 8. */
        concurrency?: number;
        /**
         * What a document found through a link that cannot be read does: `"skip"` (default) leaves it out and records
         * it in {@link StacClient.crawlProblems}; `"throw"` rejects the listing or search with its `StacFinderError`. The
         * catalog itself, and the collections a search starts from, must always be readable.
         */
        onError?: "skip" | "throw";
        /**
         * Whether listing the collections of a static catalog looks inside collections for more collections. Default
         * false: the listing stops at a collection, and its children (sub-catalogs, items) are read only when a search
         * needs them. GEM-15's one collection has 297 sub-catalogs: 2 documents to list it instead of 298. Set true
         * for catalogs that nest collections inside collections.
         */
        nestedCollections?: boolean;
        /**
         * The extent of a linked document, when the application knows it without reading it: called during a search
         * with an area, for every `child` and `item` link of a static catalog (with its href absolute); a link whose
         * bbox `[west, south, east, north]` misses the area is not followed, so a catalog that names its parts after
         * their tiles is searched without reading the other tiles. Return undefined when unknown: the link is
         * followed. Without it, only children that declare an extent (collections) are skipped, once read.
         *
         * @example
         * ```ts
         * // GEM-15 names its sub-catalogs after their 10-degree block: "p30_m120" is 30..40 N, 120..110 W.
         * const crawl = {linkBbox: (link: StacLink) => {
         *     const m = /^([pm])(\d+)_([pm])(\d+)$/.exec(link.title ?? "");
         *     if (!m) return undefined;
         *     const lat = (m[1] === "m" ? -1 : 1) * Number(m[2]), lon = (m[3] === "m" ? -1 : 1) * Number(m[4]);
         *     return [lon, lat, lon + 10, lat + 10] as Bbox;
         * }};
         * ```
         */
        linkBbox?: (link: StacLink, parent: { type?: string; id?: string }) => Bbox | undefined;
    };
}

/** The dates of the items a search would find, see {@link StacClient.dateRange}.
 *
 * @category Client */
export interface DateRange {
    /** The first date (RFC 3339), or null when unknown (an open start) or no item matches. */
    first: string | null;
    /** The last date (RFC 3339), or null when unknown (an open end: ongoing) or no item matches. */
    last: string | null;
    /** `"items"`: from the items themselves (the server sorts); `"declared"`: the collections' declared periods. */
    source: "items" | "declared";
    /** With `"declared"`: a collection declares no end (ongoing). */
    openEnd?: boolean;
    /** With `"items"`: no item matches the request. */
    empty?: boolean;
}

/**
 * The time span of a source's data, see {@link StacClient.timeExtent}: the limits a period picker can offer.
 *
 * @category Client */
export interface TimeExtent {
    /** The earliest time known (RFC 3339), or null when nothing is known about the start. */
    min: string | null;
    /** The latest time known (RFC 3339), or null when nothing is known about the end. */
    max: string | null;
    /**
     * Where `min` comes from: `"items"` (the oldest item, from a sorted search), `"declared"` (the collections'
     * `extent.temporal`), `"seen"` (the oldest item this client has read, earlier than what is declared), or null.
     */
    minSource: "items" | "declared" | "seen" | null;
    /** Where `max` comes from, as `minSource`. */
    maxSource: "items" | "declared" | "seen" | null;
    /** A collection declares no start: data may begin before `min`. */
    openStart: boolean;
    /** A collection declares no end (ongoing): data may follow `max`. */
    openEnd: boolean;
    /** How many items read by this client the extent saw (see {@link StacClient.seenTimeExtent}). */
    seen: number;
}

/** The earliest and latest times of the items a client has read, see {@link StacClient.seenTimeExtent}.
 *
 * @category Client */
export interface SeenTimes {
    /** The earliest time (RFC 3339), or null when no item had a time. */
    min: string | null;
    /** The latest time (RFC 3339), or null when no item had a time. */
    max: string | null;
    /** How many items were read (items read twice count twice). */
    items: number;
}

/** The media types of a collection's data assets, see {@link StacClient.collectionMediaTypes}.
 *
 * @category Client */
export interface CollectionMediaTypes {
    /**
     * Each media type, canonically spelled (see `normaliseMediaType`), with the asset keys that have it (keys of
     * items without the item id, see `stableAssetKey`). Their number says how much of the collection has that
     * media type.
     */
    mediaTypes: {
        /** The media type (`"image/tiff; application=geotiff; profile=cloud-optimized"`, `"image/jp2"`, ...). */
        mediaType: string;
        /** The asset keys with this media type. */
        keys: string[];
        /** Whether it was inferred from file extensions for every one of these assets, because they declare no `type`. */
        inferred: boolean;
    }[];
    /** Keys of data assets whose media type is not known: no `type`, and a file extension that does not tell. */
    untyped: string[];
    /**
     * Where they were read: the collection's `item_assets` (complete), some of its items (may be incomplete: read
     * more with `sampleItems`), or nowhere (no items).
     */
    source: "item_assets" | "sample-item" | "none";
    /** How many items were read (0 with `item_assets`). */
    items: number;
    /** The id of the first item read, with `source` `"sample-item"`. */
    sampleItem?: string;
}

/** Progress of {@link StacClient.collectionsMediaTypes}.
 *
 * @category Client */
export interface MediaTypesProgress {
    /** Collections to read. */
    total: number;
    /** Collections done (read or failed). */
    done: number;
    /** Collections that could not be read. */
    failed: number;
}

/** A collection in a form ready for display and for planning searches; see {@link StacClient.collection}.
 *
 * @category Client */
export interface CollectionDescription {
    /** Collection id. */
    id: string;
    /** Human-readable title. */
    title?: string;
    /** Longer description (CommonMark). */
    description?: string;
    /** License identifier. */
    license?: string;
    /** Keywords. */
    keywords?: string[];
    /** Overall bbox (the first one), and the subsets that follow it. 3D boxes are reduced to 2D. */
    bbox?: Bbox;
    /** The bboxes after the first (subsets of the overall extent); empty when there are none. */
    subBboxes: Bbox[];
    /** Overall interval as RFC 3339 strings, open ends as null (`[null, null]` when the collection has none). */
    interval: [string | null, string | null];
    /** The collection's summaries (empty object when it has none). */
    summaries: Record<string, unknown>;
    /**
     * Data assets declared in item_assets, of any media type (not thumbnails, overviews or metadata), with their media type
     * and bands. Empty when the collection has no item_assets.
     */
    assets: {
        /** Asset key, as in each item's `assets`. */
        key: string;
        /** Media type, canonically spelled (see `normaliseMediaType`); `null` when `type` is not declared. */
        mediaType: string | null;
        /** Human-readable title. */
        title?: string;
        /** Asset roles (empty when none are declared). */
        roles: string[];
        /** Media type. */
        type?: string;
        /** Bands of the asset. */
        bands: BandDescriptor[];
    }[];
    /** EO common names to asset keys (`{red: "B04"}` or `{red: "red"}`). */
    commonNames: Record<string, string>;
    /**
     * An index of all the collection's items in one file, when the collection publishes one: a stac-geoparquet
     * mirror (an asset with role `collection-mirror` or a parquet media type) or Planetary Computer's
     * `geoparquet-items` asset. Reading it searches without crawling or paging; this library reports it but does
     * not read it yet. `href` may need signing (Planetary Computer gives `abfs://` URLs).
     */
    itemIndex?: {
        /** Key of the asset in the collection's `assets`. */
        key: string;
        /** Where the file is. */
        href: string;
        /** Media type, when declared. */
        type?: string;
        /** Asset roles (empty when none are declared). */
        roles: string[];
    };
    /** The collection JSON it was made from. */
    raw: StacCollectionJson;
}

/** A property a search can filter on; see {@link StacClient.queryables}.
 *
 * @category Client */
export interface Queryable {
    /** Property name, for example `"eo:cloud_cover"`. */
    name: string;
    /** Human-readable title (queryables endpoint only). */
    title?: string;
    /** JSON schema type, for example `"number"` or `"string"`: the queryables endpoint's, or, from summaries, the type of the range or of all the listed values (never `"integer"`; none when the values are mixed). */
    type?: string;
    /** Allowed values, when listed. */
    enum?: unknown[];
    /** Smallest value, when known. */
    minimum?: number;
    /** Largest value, when known. */
    maximum?: number;
    /** Where it was found: the queryables endpoint, or collection summaries when the server has none. */
    source: "queryables" | "summaries";
}

/**
 * Where a {@link StacClient.select} or a {@link StacClient.search} stands, given to their `onProgress` callback:
 * once when `select` starts reading the collection, after every page of results, and once when `select` starts
 * picking.
 *
 * @category Client
 */
export interface StacProgress {
    /** `"collection"`: reading the collection (select only); `"search"`: a page arrived; `"pick"`: choosing (select only). */
    step: "collection" | "search" | "pick";
    /** Pages received so far. */
    pages: number;
    /** Items read so far (before client-side checks; for a static catalog, item documents read). */
    scanned: number;
    /** Items kept so far (they match the request). */
    kept: number;
    /** The server's total for the search, when it reports one. */
    matched?: number;
    /**
     * Static catalogs: links and documents left unread because their extent misses the area (see
     * `StacClientOptions.crawl.linkBbox`).
     */
    pruned?: number;
}

/**
 * What to keep of a catalog's collections; see {@link StacClient.collectionsJson} and {@link StacClient.collections}.
 * Every part is optional, and an empty filter keeps every collection.
 *
 * @category Choosing data
 */
export interface CollectionFilter {
    /**
     * Area of interest: `[west, south, east, north]` in longitude/latitude (`west > east` crosses the
     * antimeridian), or a GeoJSON geometry, of which the bounding box is used.
     */
    area?: AreaInput;
    /**
     * A date or interval, in the forms a search takes ({@link DatetimeInput}): `"2024"`, `"2024-06"`,
     * `"2018/2026"`, `[start, end]` with null for an open end. A partial date is its whole period.
     */
    datetime?: DatetimeInput;
    /**
     * Periods to leave out, in the forms of `datetime`: a collection whose whole declared period lies inside one of
     * them is dropped. Tested here only (Collection Search has no way to send them).
     */
    exceptDatetime?: DatetimeInput[];
    /** Text to look for in the id, title, description and keywords (case-insensitive substring). */
    q?: string;
    /**
     * Media types (STAC asset `type`) the collection's data assets should have one of, for example
     * `["image/tiff; application=geotiff; profile=cloud-optimized"]`; compared canonically spelled (see
     * `normaliseMediaType`) and otherwise exactly. Tested here only, on the collections' `item_assets` (no server
     * filters on them, and no item is read): a collection whose `item_assets` have none of them is dropped (see
     * `mediaTypeMatch`); one without `item_assets` cannot be judged without reading items, and `mediaTypesUnsure`
     * decides. To judge such collections, read some of their items with {@link StacClient.collectionMediaTypes}.
     */
    mediaTypes?: string[];
    /**
     * What `mediaTypes` does with collections it cannot judge (no `item_assets`): `"keep"` (the default) keeps them,
     * since a filter should only remove what is known not to match; `"drop"` keeps only the collections known to match.
     */
    mediaTypesUnsure?: "keep" | "drop";
    /**
     * Drop collections whose extent is the whole world (see {@link isGlobalBbox}): what remains is regional data.
     * Collections that declare no extent are kept. Default false.
     */
    regional?: boolean;
    /**
     * Let the server filter first when it declares STAC Collection Search: `bbox` and `datetime` are sent to
     * `/collections`, and every test of the filter is then applied again to what it returns, so a server that
     * ignores a parameter changes nothing. `q` is never sent: servers search words (`"sent"` finds nothing where
     * the substring test finds every Sentinel collection), and some fail on a phrase. When the request fails, the
     * full list is filtered here instead. Default true.
     */
    server?: boolean;
    /** Called with what the server step did, when it ran (it does not when the server cannot filter collections). */
    onServer?: (step: ServerCollectionSearch) => void;
}

/**
 * The server step of a collection filter (STAC Collection Search), see {@link CollectionFilter.onServer}.
 *
 * @category Choosing data
 */
export interface ServerCollectionSearch {
    /** The parameters sent to the server. */
    sent: ("bbox" | "datetime")[];
    /** The first URL requested. */
    url: string;
    /** How many collections the server returned, before the tests here; undefined when it failed. */
    count?: number;
    /** Why the request failed; the full list was then filtered here instead. */
    error?: string;
}

// ------------------------------------------------------------------------------------------------ search

/**
 * A source of items for a search, in place of the server: called once with the search request, it yields the items
 * in batches (an async generator, or anything async-iterable). It may use the request to read less (its
 * collections, area or period); it does not have to: the search tests every item against the request anyway.
 *
 * @example
 * ```ts
 * // Items the application already has (a file of items, an index it can query).
 * const source: ItemSource = async function* (request, {signal}) {
 *     for (let i = 0; i < allItems.length; i += 500) yield allItems.slice(i, i + 500);
 * };
 * const items = await client.search({collections: ["s2"], area, datetime: "2024", where: {"eo:cloud_cover": {lt: 20}}}, {source}).collect();
 * ```
 *
 * @category Search
 */
export type ItemSource = (request: StacSearchRequest, options: {
    /** Aborted when the search is: stop reading. */
    signal?: AbortSignal;
}) => AsyncIterable<StacItemJson[]>;

/** Where a search stands: the next request exactly as the server described it. JSON.
 *
 * @category Client */
export interface PageCursor {
    /** The version of this shape: 1. {@link StacClient.resume} refuses a cursor of another version (`cursor.version`). */
    version: 1;
    /** The original search request. */
    request: StacSearchRequest;
    /** The HTTP request of the next page, built from the server's next link. */
    next: HttpRequestSpec;
    /** The filter encoding the search used; a resumed search does not fall back to encodings before it. */
    encoding: FilterEncoding;
}

/** A page of a {@link StacSearch}.
 *
 * @category Client */
export interface SearchPage {
    /** Items of the page that satisfy the request (after client-side checks). */
    items: StacItemJson[];
    /** Page number in this search, from 0. */
    index: number;
    /** Items the server returned in this page (before client-side checks). */
    returned: number;
    /** Items scanned so far in this search. */
    scanned: number;
    /** Total reported by the server, when it reports one (exact: false when the client filters). */
    matched?: {
        /** The total. */
        value: number;
        /** False when the client filters items, so the server's total is an upper bound. */
        exact: boolean;
    };
    /**
     * What the client left out so far in this run, counted per requirement (see {@link StacSearch.rejected}): the
     * counts of the run this page belongs to, whatever other runs of the same search do.
     */
    rejected: Record<string, number>;
    /**
     * The plan in use. Its `http` and `code` are the request of the **first** page, on every page: the request that
     * fetched a later page is `next.next` of the page before it (with the server's token in its body).
     */
    plan: SearchPlan;
    /**
     * Cursor of the next page; undefined on the last page, when `maxItems` or `maxScanned` was reached, or when the
     * search was stopped (see `stopped`). JSON: save it to resume later with {@link StacClient.resume}.
     */
    next?: PageCursor;
    /**
     * Set on the last page when the server offered a next page and the client did not take it, to end a search
     * that would not end by itself: `"repeat"` (the next link leads to a request already made), `"empty-pages"`
     * (five pages in a row held no items), `"max-pages"` (the request's `maxPages` was reached). The items found so
     * far are complete up to this page; more may exist.
     */
    stopped?: "repeat" | "empty-pages" | "max-pages";
    /**
     * Footprints of the page's items as GeoJSON: {@link itemFootprints} of `items` (feature ids are
     * {@link itemKey}s).
     *
     * @returns A GeoJSON FeatureCollection in longitude/latitude.
     */
    footprints(): {
        /** Always `"FeatureCollection"`. */
        type: "FeatureCollection";
        /** One GeoJSON Feature per item of the page. */
        features: unknown[];
    };
}
