/**
 * Capabilities and choice, the first two steps of the workflow, as implemented by {@link StacClient}:
 *
 * 1. `collections(filter)` and `collection(id)`: what a catalog offers (extents, bands, filterable properties).
 * 2. `check(selection, collection)`: problems found before any search; `select(selection)`: search and pick items.
 */
import type {StacFinderProblem} from "./errors.js";
import {normaliseMediaType} from "./bands.js";
import {nameBands} from "./naming.js";
import {cql2Predicate, mediaTypesFilter} from "./cql2.js";
import type {CollectionDescription, CollectionMediaTypes, Queryable, StacClient} from "./client.js";
import {requestError, StacFinderError} from "./errors.js";
import type {Cql2Json, WhereComparison} from "./cql2.js";
import {bboxOf, bboxesIntersect, coverageOf} from "./geometry.js";
import type {AreaInput, Bbox, StacCollectionJson, StacItemJson} from "./json.js";
import {type DatetimeInput, normaliseDatetime, type SearchPlan, type StacSearchRequest} from "./plan.js";
import {serviceLinks, type ServiceKind} from "./services.js";
import {bestPerPeriod, coverArea, defaultScore, groupItems, itemsCovering, periodOf, solarLongitude, type Period} from "./select.js";
import type {StacProgress} from "./client.js";
import {internalsOf} from "./internals.js";

/** A collection, summarised for choosing data; see {@link StacClient.collections}.
 *
 * @category Choosing data */
export interface CollectionSummary {
    /** The collection id, for searches. */
    id: string;
    /** Human-readable title, when the collection has one. */
    title?: string;
    /** Spatial extent `[west, south, east, north]` in degrees, when declared. */
    bbox?: Bbox;
    /** The bboxes after the first: the areas the data covers within `bbox` (empty when there are none). */
    subBboxes: Bbox[];
    /** Temporal extent `[start, end]` as RFC 3339 strings; `null` for an open end. */
    interval: [string | null, string | null];
    /** Band names a model would get (EO common names, else asset keys), from the collection's item_assets. */
    bands: string[];
    /** Properties described by summaries (candidates for filters). */
    properties: string[];
    /**
     * Where the names in `bands` come from: `"common-names"` (the collection's item_assets give EO common names such
     * as `red` and `nir`, so presets fit), `"asset-keys"` (item_assets without common names, as INPE's: the names are
     * the asset keys), or `"none"` (no item_assets: `bands` is empty). A model made from the items names its bands
     * from the items themselves (`itemBandNames`), which may describe more than the collection does: its
     * `getBandNames()` is the final answer.
     */
    bandNaming: "common-names" | "asset-keys" | "none";
    /** Keywords of the collection, when declared. */
    keywords?: string[];
    /** Longer description (CommonMark), when given: free text to search in. */
    description?: string;
    /**
     * Media types of the data assets declared in the collection's `item_assets`, canonically spelled (see
     * `normaliseMediaType`), each once; empty without `item_assets` (then `mediaTypeSource` is `"none"`, and the
     * media types are known only from items: see {@link StacClient.collectionMediaTypes}).
     */
    mediaTypes: string[];
    /** Where `mediaTypes` comes from: the collection's `item_assets`, or nowhere. */
    mediaTypeSource: "item_assets" | "none";
    /**
     * The kinds of map service the collection itself points to (its links and assets, see {@link serviceLinks}),
     * each once; empty when it has none. Its items may point to services of their own.
     */
    services: ServiceKind[];
}

/** A collection in detail, see {@link StacClient.collection}: the summary plus queryables, assets and the JSON.
 *
 * @category Choosing data */
export interface CollectionDetails extends CollectionSummary {
    /** Longer description (CommonMark), when given. */
    description?: string;
    /** License identifier, when given. */
    license?: string;
    /** Properties a search can filter on (the queryables endpoint, else the summaries); empty when unknown. */
    queryables: Queryable[];
    /** Data assets declared in item_assets, with their bands. */
    assets: CollectionDescription["assets"];
    /** EO common names to asset keys (`{red: "B04"}`). */
    commonNames: Record<string, string>;
    /** The collection JSON. */
    raw: StacCollectionJson;
}

/** What you want from a collection: step 2 of the workflow, checked with {@link StacClient.check}.
 *
 * @category Choosing data */
export interface StacSelection {
    /** The collection id. */
    collection: string;
    /**
     * The area of interest: a bbox `[west, south, east, north]` or a GeoJSON (multi)polygon, in WGS 84 longitude
     * and latitude degrees. Without an area the search is not limited in space and `pick.coverage` is ignored.
     */
    area?: AreaInput;
    /**
     * A date or interval, in UTC, as the `datetime` of a search request: a partial date is the whole period
     * (`"2024"` is all of 2024, `"2024-06"` all of June), `"2018/2026"` runs from the start of 2018 to the end of
     * 2026, and `[start, null]` is open at the end. Dates without a time zone are taken as UTC.
     */
    datetime?: DatetimeInput;
    /** Periods to leave out, as {@link StacSearchRequest.exceptDatetime}. */
    exceptDatetime?: DatetimeInput[];
    /**
     * Band roles the selection is only good with (`["red", "nir"]`). {@link StacClient.check} reports roles the
     * collection does not offer. It is a check, not a filter: the search does not use it, and the items found hold
     * every band they have.
     */
    requireBands?: string[];
    /** Property predicates (`{"platform": {eq: "..."}}`), as the `where` of a search request. */
    where?: Record<string, WhereComparison>;
    /**
     * A CQL2-JSON filter, ANDed with `where` and `maxCloud`, as the `filter` of a search request: the server is
     * sent the parts its CQL2 classes and the collection's queryables allow, the client tests the rest (see
     * `SearchPlan.serverFilter` and `clientFilter`). CQL2-text can be read into CQL2-JSON with `fromText` of
     * `ogc-cql2/parse`.
     */
    filter?: Cql2Json;
    /**
     * Maximum cloud cover in percent: a shorthand for `where: {"eo:cloud_cover": {lt: maxCloud}}` (strictly less
     * than). Items without `eo:cloud_cover` usually do not match: most servers leave them out.
     */
    maxCloud?: number;
    /**
     * Stop the search after this many items: a whole number from 1 to `SELECT_MAX_ITEMS_LIMIT` (1000), else
     * {@link StacClient.check} reports an error and {@link StacClient.select} rejects. Default `SELECT_MAX_ITEMS` (400). {@link StacClient.select}
     * requests `SELECT_PAGE_SIZE` items per page (the server or the profile may lower it), so 400 items cost
     * one request where the server allows it. More items give the pick more to choose from, and take longer to
     * read and to score. `select` counts only items
     * with an asset of one of `mediaTypes`: it skips the others (zipped or vector downloads, see `skipped`) and reads
     * on, up to `maxScanned` items in all.
     */
    maxItems?: number;
    /**
     * The media types (STAC asset `type`) an item must have a data asset of, for example
     * `["image/tiff; application=geotiff; profile=cloud-optimized"]`. Compared canonically spelled and otherwise
     * exactly (see `normaliseMediaType`; assets without `type` count by the media type of their file extension, see
     * `assetMediaType`), so list every media type wanted. Default: none, every item counts, whatever its assets. When
     * given, it is tested on the client with the CQL2 filter `A_OVERLAPS(asset_media_types, (...))` (see
     * `mediaTypesFilter`), since no server filters on asset media types; items without one of them are skipped (see
     * {@link StacSelectionResult.skipped}) and the search reads on. It selects items, not assets.
     */
    mediaTypes?: string[];
    /**
     * How many items the search reads at most, counting those skipped for their media types. Default
     * `SELECT_SCAN_LIMIT` (10000, about 10 requests of `SELECT_PAGE_SIZE`). The search stops sooner when `maxItems`
     * items are kept, so this costs only when most items are skipped, as in collections that list zipped tiles
     * beside one COG.
     */
    maxScanned?: number;
    /**
     * Read every item in full while searching. Default false: on a server with the Fields extension the search
     * asks only for what picking needs (id, geometry, times, cloud cover, the coordinate reference, the properties
     * the selection filters on, and the assets when `mediaTypes` is given), and the picked items are then read in
     * full. Searches are several times lighter that way, and some servers allow large pages only then. The
     * candidates that were not picked are then light items: see {@link StacSelectionResult.lightCandidates}.
     */
    fullItems?: boolean;
}

/**
 * How {@link StacClient.select} chooses among the items found. Default (`{}`): the one best item (least cloud,
 * then newest) whose footprint contains the whole area, or, when no item does (tiled products such as swisstopo's
 * 1 km swissALTI3D tiles), the fewest items that together cover it.
 *
 * The steps run in this order: `months` filters the items; `coverage` filters them when there is an area; then
 * either `per` picks the best item (or covering set) of each period, or, without `per`, one item (or one covering
 * set) is picked by `rank`.
 *
 * @category Choosing data */
export interface PickOptions {
    /**
     * With an area:
     * - `"auto"` (default): `"full"` when at least one item contains the whole area, else `"best"` (with a warning
     *   in `problems` saying a mosaic was picked); with `per`, `"best"`, so that no period is lost for want of one
     *   covering item.
     * - `"full"` keeps only items whose footprint contains the whole area, then picks the best one (or the best per
     *   period).
     * - `"best"` keeps every item: when no item covers the area alone, the result is the fewest items that together
     *   cover it (a mosaic, best ranked first, all in one coordinate reference as with `per`); otherwise the best
     *   ranked among the items that cover nearly as much as the best one.
     *
     * Ignored without an area.
     */
    coverage?: "auto" | "full" | "best";
    /**
     * Which item is best. Default `"least-cloud"`: lowest `eo:cloud_cover` (50 when missing), then newest.
     * `"newest"` and `"oldest"` use the item's `datetime` (else `start_datetime`). `{closestTo}` takes the item
     * nearest in time to a `"MM-DD"` day of any year (a season) or to an RFC 3339 date. Ties keep the server order.
     */
    rank?: "least-cloud" | "newest" | "oldest" | {
        /** `"MM-DD"` for the item closest to that day of the year (across year ends too), or an RFC 3339 date. */
        closestTo: string;
    };
    /**
     * The best item (or covering set) per period: a time series, see {@link Period} for the periods and their
     * labels. A model needs one coordinate reference, so the candidates are first grouped by `proj:code` (or
     * `proj:epsg`) and one group is used (see {@link StacSelectionResult.dropped} for the rule); the items of the
     * other groups are reported in `dropped` and as a warning in `problems`. With `coverage: "best"` each period
     * keeps the set that covers most of the area, even when it covers it only partly.
     */
    per?: Period;
    /** Keep only items of these months (1–12, in UTC), e.g. a dry season. Items without a datetime are left out. */
    months?: number[];
}

/** What {@link StacClient.select} found and picked.
 *
 * @category Choosing data */
export interface StacSelectionResult {
    /** The picked items: for the library that reads their assets, or for the user to choose from. */
    items: StacItemJson[];
    /**
     * Period labels in time order, one per period kept (with `pick.per` only): `"2024"`, `"2024-07"`, ..., see
     * {@link periodOf}. `items` holds the items of these periods in the same order.
     */
    periods?: string[];
    /** Number of items the search returned (with an asset of one of `mediaTypes`, when given; at most `maxItems`), before `pick` filtered them. */
    found: number;
    /**
     * Items the search returned without an asset of one of `mediaTypes` (0 without `mediaTypes`): skipped, so that they
     * do not use up `maxItems`, and not listed in `candidates`.
     */
    skipped: number;
    /** Items read from the server, kept or not. */
    scanned: number;
    /**
     * Whether the search stopped at `maxScanned` items read before `maxItems` were kept: more items of `mediaTypes`
     * may lie beyond. Narrow the area or the period, or raise `maxScanned`.
     */
    truncated: boolean;
    /**
     * Set when a page after the first failed (a timeout, often): the items were picked among those of the pages
     * before it, `truncated` is true, and `problems` holds a warning with path `"search"`.
     */
    interrupted?: {
        /** The page that failed, from 1. */
        page: number;
        /** Its HTTP status, when the server answered. */
        status?: number;
        /** The error message. */
        message: string;
    };
    /** How the search was sent to the server, with its degradations. */
    plan: SearchPlan;
    /**
     * The warnings of {@link StacClient.check} (errors stop before the search), plus a warning with path `"pick"`
     * when candidates were dropped (see `dropped`).
     */
    problems: StacFinderProblem[];
    /**
     * Candidates left out because a model needs one coordinate reference, one entry per other reference: empty
     * when nothing was left out. This happens only when the result can hold several items (with `pick.per`, or
     * the mosaic of `coverage: "best"`) and the candidates have several `proj:code` (or `proj:epsg`) values.
     *
     * The reference group used is chosen deterministically: with an area, the group whose items together cover
     * most of it; then the group with most candidates; then the reference that sorts first. A single picked item
     * never drops anything.
     */
    dropped: {
        /** The coordinate reference of the dropped items (`proj:code`, `EPSG:{proj:epsg}`, or `"unknown"`). */
        reference: string;
        /** The dropped candidates, in search order. */
        items: StacItemJson[];
    }[];
    /**
     * Every item the search found, in search order, with how much of the area it covers, its period, and whether
     * it was picked or why not: for a list where the user sees every candidate and can change the choice.
     */
    candidates: StacCandidate[];
    /**
     * True when the search read light items (the Fields extension, see {@link StacSelection.fullItems}): the
     * `item` of a candidate that was not picked then has only the fields picking needs, without assets unless
     * `mediaTypes` was given. Read it in full with {@link StacClient.items}. The picked items are always complete.
     */
    lightCandidates?: boolean;
}

/** An item found by {@link StacClient.select}, as listed in {@link StacSelectionResult.candidates}.
 *
 * @category Choosing data */
export interface StacCandidate {
    /** The item. */
    item: StacItemJson;
    /** True when the item is in {@link StacSelectionResult.items}. */
    picked: boolean;
    /**
     * Why it was not picked (unset when picked), in the order the rules apply:
     * - `"months"`: its month is not in `pick.months`;
     * - `"coverage"`: with `coverage: "full"` (or `"auto"` when another item contains the area), its footprint does
     *   not contain the whole area;
     * - `"reference"`: its coordinate reference is not the one used, see {@link StacSelectionResult.dropped};
     * - `"rank"`: other items ranked better (or, in a mosaic, it added too little to the area covered).
     */
    reason?: "months" | "coverage" | "reference" | "rank";
    /** With an area: the fraction of the area its footprint covers (0..1, from {@link coverageOf}). */
    coverage?: number;
    /** With `pick.per`: its period label (see {@link periodOf}). */
    period?: string;
}

/**
 * Whether a collection looks like elevation (a terrain or surface model, bathymetry), from its metadata, and why.
 *
 * STAC has no field that says so, so this reads what catalogs write, strongest first: the keywords (`Elevation`,
 * `DEM`, `DSM`), the title ("digital terrain model", "digital elevation model", "surface model", DEM / DTM / DSM,
 * bathymetry), the description, and the `item_assets` keys (`dem`, `dtm`, `dsm`, `elevation`). The description
 * counts **only in its first sentence** (at most 300 characters): a later sentence usually mentions an elevation model
 * as an input ("terrain-corrected using a DEM"), not as what the collection is. A collection that declares radar
 * (`sar:` summaries, or assets `hh`, `hv`, `vh`, `vv`) gets no hint from its description. Derived products are not
 * elevation: vegetation or canopy height, height above ground, relief shading and hillshade.
 *
 * **A guess about a whole collection, not a decision**, and never about a selection: terrain is one band of heights,
 * so a selection that opens several bands is not terrain whatever this says (see "The elevation hint" in
 * `docs/open-an-item.md`). The reason is text for people, to show: do not parse it. Before 1.3.1 the whole description
 * counted, which took radar, climate and flood collections for elevation.
 *
 * @param collection The collection JSON (`CollectionDetails.raw`, or a collection of `StacClient.collectionsJson`).
 * @returns The evidence (`'its description says "digital terrain model"'`), or `null` when nothing points to elevation.
 *
 * @example
 * ```ts
 * import {RasterDataType} from "@luciad/ria/model/tileset/RasterDataType.js";
 *
 * const details = await client.collection(collectionId);
 * const hint = elevationHint(details.raw);
 * const dataType = hint ? RasterDataType.ELEVATION : RasterDataType.IMAGE;   // and say why: hint
 * ```
 *
 * @category Choosing data
 */
export function elevationHint(collection: StacCollectionJson): string | null {
    const title = collection.title ?? "";
    const description = collection.description ?? "";
    // Products derived from heights, which are not the ground: no terrain.
    const derived = /\b(vegetation|canopy|tree|building)s? height|height[ _-]above[ _-](the[ _-])?ground|above[ _-]?ground[ _-](height|level)|relief shading|shaded relief|hill ?shad/i;
    if (derived.test(title) || derived.test(collection.id)) return null;
    const keyword = (collection.keywords ?? []).find((k) => /^(elevation|dem|dtm|dsm|terrain|bathymetry|topography)$/i.test(k.trim()));
    if (keyword) return `its keywords include "${keyword}"`;
    const phrase = /\b(digital )?(terrain|elevation|surface|height) model\b|\bbathymetr\w*|\b(DEM|DTM|DSM)s?\b/;
    // Radar is backscatter, not heights, whatever its description says of the DEM it was corrected with.
    const radar = Object.keys(collection.summaries ?? {}).some((k) => k.startsWith("sar:")) || Object.keys(collection.item_assets ?? {}).some((k) => /^(hh|hv|vh|vv)$/i.test(k));
    // The description counts in its first sentence only: later it names an input ("terrain-corrected using a DEM"), not the product.
    const firstSentence = (text: string) => {
        const end = text.search(/[.!?](\s+(?=[A-Z\[("'])|$)|\n/);
        return text.slice(0, Math.min(end < 0 ? text.length : end + 1, 300));
    };
    for (const [where, text] of [["title", title], ["description", firstSentence(description)]] as const) {
        if (where === "description" && radar) continue;
        const words = phrase.exec(text) ?? (/\b(digital (terrain|elevation|surface) model|bathymetr\w*)/i.exec(text));
        if (words && !(where === "description" && derived.test(description.slice(0, 200)))) return `its ${where} says "${words[0]}"`;
    }
    const key = Object.keys(collection.item_assets ?? {}).find((k) => /^(dem|dtm|dsm|elevation|height)$/i.test(k));
    return key ? `its items have an asset "${key}"` : null;
}

/**
 * Band names a collection's items would give (from item_assets), by the naming rule of {@link nameBands}: a
 * single-band asset gives its key, a multiband asset one name per band (`{key}_{band name}`, else `{key}_b{n}`),
 * made valid identifiers. Items can describe their assets differently from the collection, so the result is an
 * estimate of what an item gives. For what the bands mean, see {@link collectionRoles}.
 * @param description The collection, as `StacClient.collection` gives it (or `describeCollection` of `stac-finder/toolkit`).
 * @returns Band names, in asset order; empty when the collection has no item_assets.
 * @example
 * ```ts
 * const collectionJson: StacCollectionJson = ...; // a collection read from a catalog
 * const bands = collectionBands(describeCollection(collectionJson));   // ["B02", "B03", "B04", "B08", ...]
 * ```
 * @category Choosing data
 */
export function collectionBands(description: CollectionDescription): string[] {
    return nameBands(description.assets).flatMap((a) => a.bands.map((b) => b.name));
}

/**
 * The roles a collection's items would give (from item_assets): what their bands mean (`red`, `nir`, `swir16`),
 * by the rule of {@link nameBands}. A style written with roles works on every collection that has them.
 * @param description The collection, as `StacClient.collection` gives it (or `describeCollection` of `stac-finder/toolkit`).
 * @returns The roles, in asset order; empty when the collection declares no common names.
 * @example
 * ```ts
 * const roles = collectionRoles(describeCollection(collectionJson));
 * const canNdvi = roles.includes("red") && roles.includes("nir");
 * ```
 * @category Choosing data
 */
export function collectionRoles(description: CollectionDescription): string[] {
    return nameBands(description.assets).flatMap((a) => a.bands.flatMap((b) => (b.role ? [b.role] : [])));
}

/**
 * How a collection's media types compare with the ones wanted, see {@link mediaTypeMatch}.
 *
 * @category Choosing data
 */
export type MediaTypeMatch = "match" | "no-match" | "not-in-sample" | "unknown";

/**
 * Whether a collection has data assets of one of the wanted media types, as far as is known.
 *
 * - `"match"`: one of them was found, in `item_assets` or in the items read (or nothing is wanted).
 * - `"no-match"`: the collection declares `item_assets` and none of them has one: known not to match.
 * - `"not-in-sample"`: the items read have none, but other items may: assets can vary from item to item, and a
 *   sample shows which media types exist, not which do not.
 * - `"unknown"`: nothing tells yet (no `item_assets` and no items read, or a collection without items).
 *
 * A filter that removes only `"no-match"` never hides a collection that might match. Media types are compared
 * canonically spelled (see `normaliseMediaType`) and otherwise exactly.
 *
 * @param known What is known of the collection: its summary (from `item_assets`, no request), the result of
 *   `collectionMediaTypes` (from `item_assets` or items read), or nothing yet.
 * @param wanted The media types wanted.
 * @returns The verdict.
 * @example
 * ```ts
 * const cog = "image/tiff; application=geotiff; profile=cloud-optimized";
 * const list = await client.collections();
 * const unsure = list.filter((c) => mediaTypeMatch(c, [cog]) === "unknown");
 * const sampled = await Promise.all(unsure.map((c) => client.collectionMediaTypes(c.id)));
 * ```
 *
 * @category Choosing data
 */
export function mediaTypeMatch(known: CollectionSummary | CollectionMediaTypes | null | undefined, wanted: readonly string[]): MediaTypeMatch {
    if (!wanted.length) return "match";
    if (!known) return "unknown";
    const want = new Set(wanted.map(normaliseMediaType));
    if ("mediaTypeSource" in known) {
        if (known.mediaTypeSource === "none") return "unknown";
        return known.mediaTypes.some((t) => want.has(t)) ? "match" : "no-match";
    }
    if (known.source === "none") return "unknown";
    const found = known.mediaTypes.some((t) => want.has(t.mediaType));
    return found ? "match" : known.source === "item_assets" ? "no-match" : "not-in-sample";
}

/**
 * A collection description as a summary.
 *
 * @internal
 *
 * @category Choosing data
 */
export function summarise(d: CollectionDescription): CollectionSummary {
    return {
        id: d.id, title: d.title, bbox: d.bbox, subBboxes: d.subBboxes, interval: d.interval, bands: collectionBands(d), properties: Object.keys(d.summaries),
        bandNaming: d.assets.some((a) => a.bands.some((b) => b.commonName !== undefined)) ? "common-names"
            : d.assets.length ? "asset-keys" : "none",
        keywords: d.keywords, description: d.description,
        mediaTypes: [...new Set(d.assets.map((a) => a.mediaType).filter((t): t is string => t !== null))],
        mediaTypeSource: d.assets.length ? "item_assets" : "none",
        services: [...new Set(serviceLinks(d.raw).map((s) => s.kind))],
    };
}

/**
 * Problems of a selection against a collection (no network).
 *
 * @internal
 *
 * @category Choosing data
 */
export function checkSelection(selection: StacSelection, collection: CollectionDetails | undefined): StacFinderProblem[] {
    const problems: StacFinderProblem[] = [];
    // A period the client cannot read (`"2024-13"`, `"banana"`, an invalid Date): said as a problem, and not compared (NaN is never outside).
    const parsed = (input: DatetimeInput, path: string): string | undefined => {
        let value: string | undefined, bad = false;
        try { value = normaliseDatetime(input); } catch { bad = true; }
        if (!bad && value !== undefined) bad = value.split("/").some((p) => p !== ".." && Number.isNaN(Date.parse(p)));
        if (!bad) return value;
        problems.push({code: "selection.datetime-invalid", params: {value: input instanceof Date ? String(input) : input}, path, severity: "error",
            message: "not a date or period the client can read (use `2024`, `2024-06`, `2024-06-01`, `2024-06-01T10:00:00Z`, or a `start/end` of them)"});
        return undefined;
    };
    if ((selection as { bands?: unknown }).bands !== undefined) throw new RangeError("A selection has no bands: the band roles to check are requireBands");
    if (!collection) return [{code: "selection.collection-unknown", params: {collection: selection.collection}, path: "collection", severity: "error", message: `the catalog has no collection "${selection.collection}"`}];
    const max = selection.maxItems;
    if (max !== undefined && !(Number.isInteger(max) && max >= 1 && max <= SELECT_MAX_ITEMS_LIMIT)) {
        problems.push({code: "selection.max-items-invalid", params: {maxItems: max, limit: SELECT_MAX_ITEMS_LIMIT}, path: "maxItems", severity: "error", message: `must be a whole number from 1 to ${SELECT_MAX_ITEMS_LIMIT}; got ${max}`});
    }
    if (selection.area) {
        // The client's own tests of an area (coverage, the exact shape) work on a plane of longitude and latitude:
        // an area across the antimeridian is taken for one that spans the world the other way round.
        const [west, , east] = bboxOf(selection.area);
        if (west > east || east - west > 180) {
            problems.push({code: "selection.area-crosses-antimeridian", params: {west, east}, path: "area", severity: "warning",
                message: "the area crosses the antimeridian or spans more than half the globe: coverage and picking are computed on a plane and will be wrong there; split the area in two"});
        }
    }
    if (selection.area && collection.bbox && !bboxesIntersect(bboxOf(selection.area), collection.bbox)) {
        problems.push({code: "selection.area-outside-extent", params: {bbox: collection.bbox}, path: "area", severity: "error", message: `outside the collection's extent ${collection.bbox.map((v) => v.toFixed(2)).join(", ")}`});
    }
    const dt = selection.datetime === undefined ? undefined : parsed(selection.datetime, "datetime");
    if (dt) {
        const [a, b] = dt.includes("/") ? dt.split("/") : [dt, dt];
        const start = a === ".." ? -Infinity : Date.parse(a), end = b === ".." ? Infinity : Date.parse(b);
        const c0 = collection.interval[0] ? Date.parse(collection.interval[0]) : -Infinity, c1 = collection.interval[1] ? Date.parse(collection.interval[1]) : Infinity;
        if (start > c1 || end < c0) {
            problems.push({code: "selection.datetime-outside-interval", params: {interval: collection.interval}, path: "datetime", severity: "error", message: `outside the collection's period ${collection.interval[0] ?? ".."} – ${collection.interval[1] ?? ".."}`});
        }
    }
    selection.exceptDatetime?.forEach((p, i) => {
        const e = parsed(p, `exceptDatetime.${i}`);
        if (e === "../..") problems.push({code: "selection.except-excludes-everything", params: {index: i}, path: `exceptDatetime.${i}`, severity: "error", message: "a period open at both ends leaves out every item"});
        else if (dt && e) {
            const [a, b] = dt.includes("/") ? dt.split("/") : [dt, dt], [c, d] = e.includes("/") ? e.split("/") : [e, e];
            const start = a === ".." ? -Infinity : Date.parse(a), end = b === ".." ? Infinity : Date.parse(b);
            if ((c === ".." || Date.parse(c) <= start) && (d === ".." || Date.parse(d) >= end)) {
                problems.push({code: "selection.except-covers-datetime", params: {index: i}, path: `exceptDatetime.${i}`, severity: "error", message: "it leaves out the whole period of datetime"});
            }
        }
    });
    if (selection.requireBands?.length) {
        const missing = selection.requireBands.filter((b) => !collection.bands.includes(b));
        if (!collection.bands.length || collection.bandNaming !== "common-names") {
            // Collections often describe their assets less than their items do (INPE: item_assets without common names).
            if (missing.length) problems.push({code: "selection.bands-unchecked", params: {missing, bands: collection.bands}, path: "requireBands", severity: "warning", message: `the collection does not name its bands by role (assets: ${collection.bands.join(", ") || "not described"}): ${missing.join(", ")} can only be checked on the items`});
        } else if (missing.length) {
            problems.push({code: "selection.bands-not-offered", params: {missing, bands: collection.bands}, path: "requireBands", severity: "error", message: `not offered: ${missing.join(", ")} (available: ${collection.bands.join(", ")})`});
        }
    }
    // Only the server's own queryables count: collection summaries are often incomplete.
    const queryables = collection.queryables.filter((q) => q.source === "queryables").map((q) => q.name);
    const filtered = [...Object.keys(selection.where ?? {}), ...(selection.maxCloud !== undefined ? ["eo:cloud_cover"] : [])];
    for (const p of filtered) {
        if (queryables.length && !queryables.includes(p)) {
            problems.push({code: "selection.property-not-described", params: {property: p}, path: p === "eo:cloud_cover" && selection.maxCloud !== undefined ? "maxCloud" : `where.${p}`, severity: "warning",
                message: `the collection does not describe "${p}": items may lack it, and a filter on it may remove everything`});
        }
    }
    return problems;
}

/**
 * Item score for a rank (lower is better).
 *
 * @internal
 *
 * @category Choosing data
 */
export function rankOf(rank: PickOptions["rank"]): (i: StacItemJson) => number {
    const time = (i: StacItemJson) => Date.parse(String(i.properties.datetime ?? i.properties.start_datetime ?? ""));
    if (rank === "newest") return (i) => -time(i);
    if (rank === "oldest") return time;
    if (rank && typeof rank === "object") {
        const target = rank.closestTo;
        if (/^\d{2}-\d{2}$/.test(target)) {
            const [m, d] = target.split("-").map(Number);
            // The nearest occurrence of the day: in the item's year, the year before or the year after.
            return (i) => {
                const t = time(i), y = new Date(t).getUTCFullYear();
                return Math.min(...[y - 1, y, y + 1].map((year) => Math.abs(t - Date.UTC(year, m - 1, d))));
            };
        }
        const t0 = Date.parse(target);
        return (i) => Math.abs(time(i) - t0);
    }
    return defaultScore;
}

/**
 * The search request {@link StacClient.select} sends for a selection, for listing every item it would consider
 * ("all items found, no pick") with the same filters: the collection, `area`, `datetime`, `where`, `filter` and `maxCloud`
 * (as `where: {"eo:cloud_cover": {lt: maxCloud}}`, merged with `where`), `SELECT_PAGE_SIZE` items per page, up to `maxItems`
 * (default `SELECT_MAX_ITEMS`, 400). `bands` and `pick` are not part of the search.
 *
 * @param selection The selection.
 * @returns A new request for {@link StacClient.search}.
 * @example
 * ```ts
 * const selection: StacSelection = {collection: id, area, datetime: "2024", maxCloud: 20};   // what the user chose
 * const everything = await catalog.search(selectionToRequest(selection)).collect();         // catalog: a StacClient
 * ```
 *
 * @category Choosing data
 */
export function selectionToRequest(selection: StacSelection): StacSearchRequest {
    const where = {...(selection.where ?? {}), ...(selection.maxCloud !== undefined ? {"eo:cloud_cover": {lt: selection.maxCloud}} : {})};
    return {
        collections: [selection.collection], ...(selection.area ? {area: selection.area} : {}),
        ...(selection.datetime !== undefined ? {datetime: selection.datetime} : {}),
        ...(selection.exceptDatetime?.length ? {exceptDatetime: selection.exceptDatetime} : {}),
        ...(Object.keys(where).length ? {where} : {}), ...(selection.filter !== undefined ? {filter: selection.filter} : {}),
        limit: SELECT_PAGE_SIZE, maxItems: selection.maxItems ?? SELECT_MAX_ITEMS,
    };
}

/**
 * How many items of the chosen media types {@link StacClient.select} finds at most by default (see
 * {@link StacSelection.maxItems}): 400. The search stops there, so a selection matching more (a whole-world search,
 * a long period) is picked among the first 400 in the server's order.
 *
 * @category Choosing data
 */
export const SELECT_MAX_ITEMS = 400;

/**
 * The largest {@link StacSelection.maxItems} a selection accepts: 1000. Picking scores every item found, so the
 * bound keeps a selection quick; to list more, page through {@link StacClient.search} with
 * {@link selectionToRequest}.
 *
 * @category Choosing data
 */
export const SELECT_MAX_ITEMS_LIMIT = 1000;

/**
 * How many items {@link StacClient.select} reads at most by default (see {@link StacSelection.maxScanned}),
 * counting the ones it skips for their media types (see {@link StacSelectionResult.skipped}): 10000, about 100
 * requests of 100.
 *
 * @category Choosing data
 */
export const SELECT_SCAN_LIMIT = 10000;

/**
 * Page size of {@link StacClient.select}: 1000 items per request (less where the server was seen to accept less).
 * Picking reads every item in the area, and some servers answer the first page quickly but time out on the pages
 * after it (Planetary Computer's `alos-dem`, for one: 504 after 15 s on every page past the first), so the fewer
 * pages the better. A server that refuses the size gets half of it, see {@link StacClient.search}.
 *
 * @category Choosing data
 */
export const SELECT_PAGE_SIZE = 1000;

/**
 * Searches and picks items for a selection.
 *
 * @internal
 *
 * @category Choosing data
 */
export async function selectItems(client: StacClient, selection: StacSelection & { pick?: PickOptions },
    options: { signal?: AbortSignal; onProgress?: (progress: StacProgress) => void } = {}): Promise<StacSelectionResult> {
    const fields = lightFields(client, selection);
    if (fields) {
        try {
            const light = await runSelection(client, selection, options, fields);
            // The picked items in full; the other candidates stay light.
            const {items: full} = await client.items(light.items.map((i) => ({collection: i.collection ?? selection.collection, id: i.id})))
                .catch((e) => { if (options.signal?.aborted) throw e; throw new LightItemsUnusable(); });
            if (full.length !== light.items.length || full.some((item, n) => item.id !== light.items[n].id)) throw new LightItemsUnusable();
            const byLight = new Map(light.items.map((item, n) => [item, full[n]]));
            internalsOf(client).learn({fieldsApplied: "yes"});
            return {...light, items: full, lightCandidates: true,
                candidates: light.candidates.map((c) => (byLight.has(c.item) ? {...c, item: byLight.get(c.item)!} : c)),
                dropped: light.dropped};
        } catch (e) {
            if (!(e instanceof LightItemsUnusable)) throw e;
            // What came back cannot be used: this server's Fields extension is not used again, and the search runs in full.
            internalsOf(client).learn({fieldsApplied: "no"});
        }
    }
    return runSelection(client, selection, options);
}

/** Light items that cannot be picked from, or picked items that cannot be read in full. */
class LightItemsUnusable extends Error {}

/** The property names a CQL2-JSON filter reads. */
function filterProperties(filter: unknown, out = new Set<string>()): Set<string> {
    if (Array.isArray(filter)) for (const f of filter) filterProperties(f, out);
    else if (filter && typeof filter === "object") {
        const node = filter as Record<string, unknown>;
        if (typeof node.property === "string") out.add(node.property);
        for (const v of Object.values(node)) filterProperties(v, out);
    }
    return out;
}

/**
 * The fields a light search asks for, or undefined when the search reads full items: the server has no Fields
 * extension or it was found broken, the catalog is not searched through item search, or the selection asks for
 * full items.
 */
function lightFields(client: StacClient, selection: StacSelection): string[] | undefined {
    const c = client.capabilities;
    if (selection.fullItems || !c.fields || c.search !== "item-search" || client.profile.fieldsApplied === "no") return undefined;
    const properties = new Set(["datetime", "start_datetime", "end_datetime", "eo:cloud_cover", "proj:code", "proj:epsg",
        ...Object.keys(selection.where ?? {}), ...filterProperties(selection.filter)]);
    const top = new Set(["id", "collection", "geometry", "bbox", "assets"]);
    return ["id", "type", "collection", "geometry", "bbox", ...[...properties].filter((p) => !top.has(p)).map((p) => (p.startsWith("properties.") ? p : `properties.${p}`)),
        ...(selection.mediaTypes?.length ? ["assets"] : [])];
}

async function runSelection(client: StacClient, selection: StacSelection & { pick?: PickOptions },
    options: { signal?: AbortSignal; onProgress?: (progress: StacProgress) => void }, fields?: string[]): Promise<StacSelectionResult> {
    const {signal, onProgress} = options;
    onProgress?.({step: "collection", pages: 0, scanned: 0, kept: 0});
    const details = await client.collection(selection.collection).catch(() => undefined);
    if (signal?.aborted) throw signal.reason;
    const problems = checkSelection(selection, details);
    const errors = problems.filter((p) => p.severity === "error");
    if (errors.length) {
        throw requestError(`The selection does not fit ${selection.collection}: ${errors.map((p) => `${p.path}: ${p.message}`).join("; ")}`,
            undefined, undefined, undefined, problems, {code: "selection.invalid", params: {collection: selection.collection}});
    }
    // With `mediaTypes`, only items with an asset of one of them count towards maxItems: catalogs such as
    // swisstopo's list thousands of zipped tiles beside one COG, which would otherwise fill the result. No server
    // filters on asset media types, so the CQL2 filter runs here, on every item read, and the search reads on up to
    // maxScanned. Without it every item counts: no media type is preferred.
    const mediaTypes = selection.mediaTypes ?? [];
    if (selection.mediaTypes !== undefined && (!mediaTypes.length || mediaTypes.some((f) => typeof f !== "string" || !f.trim()))) {
        const message = `must list at least one media type, as STAC assets declare them in type; got ${JSON.stringify(mediaTypes)}`;
        throw requestError(`The selection does not fit ${selection.collection}: mediaTypes ${message}`, undefined, undefined, undefined,
            [...problems, {code: "selection.media-types-invalid", params: {mediaTypes}, path: "mediaTypes", severity: "error", message}],
            {code: "selection.invalid", params: {collection: selection.collection}});
    }
    const wanted = mediaTypes.length ? cql2Predicate(mediaTypesFilter(mediaTypes)) : () => true;
    const limit = selection.maxItems ?? SELECT_MAX_ITEMS;
    const maxScanned = selection.maxScanned ?? SELECT_SCAN_LIMIT;
    const request = {...selectionToRequest(selection), limit: SELECT_PAGE_SIZE, maxItems: maxScanned, maxScanned, ...(fields ? {fields: {include: fields}} : {})};
    let last: StacProgress = {step: "search", pages: 0, scanned: 0, kept: 0};
    const search = client.search(request, {signal, onProgress: (p) => { last = p; onProgress?.(p); }});
    const found: StacItemJson[] = [];
    let skipped = 0, full = false, interrupted: StacSelectionResult["interrupted"];
    try {
        for await (const item of search.items()) {
            if (!wanted(item)) skipped++;
            else if (found.push(item) >= limit) { full = true; break; }
        }
    } catch (e) {
        // A later page failing (a server timeout, often) keeps what the earlier pages gave: picked, with a warning.
        if (signal?.aborted || !found.length) throw e;
        const status = e instanceof StacFinderError ? e.status : undefined;
        interrupted = {page: last.pages + 1, ...(status !== undefined ? {status} : {}), message: e instanceof Error ? e.message : String(e)};
        problems.push({code: "select.interrupted", params: {page: interrupted.page, ...(status !== undefined ? {status} : {}), scanned: last.scanned}, path: "search", severity: "warning",
            message: `page ${interrupted.page} failed (${status !== undefined ? `HTTP ${status}` : interrupted.message.slice(0, 120)}): `
                + `picked among the ${last.scanned} item(s) of the pages before it; more may lie beyond. Narrow the area or the period to read them all`});
    }
    // Light items must still be items: an id, properties, and a footprint when there is an area to cover.
    if (fields && found.some((i) => typeof i?.id !== "string" || !i.properties || typeof i.properties !== "object"
        || (selection.area && !i.geometry && !Array.isArray(i.bbox)))) throw new LightItemsUnusable();
    const scanned = last.scanned;
    const truncated = !full && (scanned >= maxScanned || interrupted !== undefined);
    if (signal?.aborted) throw signal.reason;
    onProgress?.({...last, step: "pick"});
    const pick = selection.pick ?? {};
    const area = selection.area;
    const records = new Map<StacItemJson, StacCandidate>(found.map((item) => [item, {
        item, picked: false,
        ...(area ? {coverage: coverageOf(item, area)} : {}),
        ...(pick.per ? {period: periodOf(item, pick.per, solarLongitude(item))} : {}),
    }]));
    const exclude = (items: StacItemJson[], reason: NonNullable<StacCandidate["reason"]>) => {
        for (const item of items) { const r = records.get(item); if (r && !r.picked && !r.reason) r.reason = reason; }
    };
    let candidates = found;
    if (pick.months?.length) {
        const kept = candidates.filter((i) => pick.months!.includes(new Date(String(i.properties.datetime ?? i.properties.start_datetime)).getUTCMonth() + 1));
        exclude(candidates.filter((i) => !kept.includes(i)), "months");
        candidates = kept;
    }
    // "auto": one item when one contains the area, else a mosaic (per period: always the best covering set).
    let coverage: "full" | "best" = pick.coverage === "best" || pick.coverage === "full" ? pick.coverage : "full";
    if (area && (pick.coverage ?? "auto") === "auto") {
        coverage = pick.per || !itemsCovering(candidates, area).length ? "best" : "full";
        if (coverage === "best" && !pick.per && candidates.length) {
            problems.push({code: "select.mosaic-picked", path: "pick.coverage", severity: "warning",
                message: "no single item contains the whole area: picked the fewest items that together cover it (a mosaic)"});
        }
    }
    if (area && coverage === "full") {
        const kept = itemsCovering(candidates, area);
        exclude(candidates.filter((i) => !kept.includes(i)), "coverage");
        candidates = kept;
    }
    if (!candidates.length) {
        const without = skipped ? `; ${skipped} more had no asset of type ${mediaTypes.join(" or ")} and were skipped` : "";
        const stopped = truncated ? `; the search stopped after reading ${scanned} items (maxScanned) and may have missed more` : "";
        throw requestError(`No ${selection.collection} item meets the selection (${found.length} found by the search${without}${stopped})`,
            undefined, undefined, undefined, [...problems, ...emptyReasons(found, [...records.values()], selection, search.rejected, {skipped, truncated, mediaTypes})],
            {code: "select.no-item", params: {collection: selection.collection, found: found.length, skipped, scanned, truncated}});
    }
    const score = rankOf(pick.rank);
    const result = (items: StacItemJson[], dropped: StacSelectionResult["dropped"] = []): StacSelectionResult => {
        for (const item of items) { const r = records.get(item); if (r) { r.picked = true; delete r.reason; } }
        for (const d of dropped) exclude(d.items, "reference");
        exclude(found, "rank");
        return {
            items, found: found.length, skipped, scanned, truncated, ...(interrupted ? {interrupted} : {}), plan: search.plan, dropped, candidates: [...records.values()],
            problems: dropped.length ? [...problems, {code: "select.other-references-dropped", params: {items: dropped.reduce((n, d) => n + d.items.length, 0), references: dropped.map((d) => d.reference)}, path: "pick", severity: "warning",
                message: `left out ${dropped.reduce((n, d) => n + d.items.length, 0)} item(s) in ${dropped.map((d) => d.reference).join(", ")}: a model needs one coordinate reference`}] : problems,
        };
    };
    if (pick.per) {
        const {items: group, dropped} = oneReference(candidates, area);
        const periods = bestPerPeriod(group, {period: pick.per, score, ...(area && coverage === "best" ? {area, minCoverage: 0} : {})});
        return {...result(periods.flatMap((p) => p.items), dropped), periods: periods.map((p) => p.period)};
    }
    if (area && coverage === "best") {
        const best = Math.max(...candidates.map((i) => records.get(i)?.coverage ?? coverageOf(i, area)));
        if (best < 0.99) {
            // No item covers the area alone: the fewest items that together cover it, a mosaic in one reference.
            const {items: group, dropped} = oneReference(candidates, area);
            return result(coverArea(group, area, {score}).items, dropped);
        }
        candidates = candidates.filter((i) => (records.get(i)?.coverage ?? 0) >= best - 0.05);
    }
    return result([[...candidates].sort((a, b) => score(a) - score(b))[0]]);
}

/** When no item is left: one warning per rule that excluded items, saying what to relax. */
function emptyReasons(found: StacItemJson[], records: StacCandidate[], selection: StacSelection & { pick?: PickOptions },
    rejected: Record<string, number>, scan: { skipped: number; truncated: boolean; mediaTypes: string[] }): StacFinderProblem[] {
    if (!found.length && scan.skipped) {
        // Items were found, with other media types: widening would only bring more of them.
        return [{code: scan.truncated ? "select.media-types-not-reached" : "select.media-types-absent", params: {read: scan.skipped, mediaTypes: scan.mediaTypes}, path: "mediaTypes", severity: "warning", message: scan.truncated
            ? `none of the ${scan.skipped} item(s) read has an asset of type ${scan.mediaTypes.join(" or ")}, and the search stopped there: narrow the area or the period so it reaches further, or raise maxScanned`
            : `none of the ${scan.skipped} item(s) found has an asset of type ${scan.mediaTypes.join(" or ")}: the collection holds no such item in this area and period`}];
    }
    if (!found.length) {
        // Requirements tested in the browser (static catalogs, items endpoints, client-side filters): how many items each excluded.
        const counted = Object.entries(rejected).filter(([, n]) => n > 0);
        if (counted.length) {
            const read = counted.reduce((n, [, c]) => n + c, 0);
            return counted.map(([key, n]) => ({
                code: "select.excluded-by-filter", params: {requirement: key, excluded: n, read},
                path: key === "where.eo:cloud_cover" && selection.maxCloud !== undefined && !selection.where?.["eo:cloud_cover"] ? "maxCloud" : key,
                severity: "warning" as const,
                message: `excluded ${n} of the ${read} item(s) read: widen it to keep them`,
            }));
        }
        const filters = [selection.area ? "the area" : "", selection.datetime ? "the period (datetime)" : "",
            selection.maxCloud !== undefined ? "maxCloud" : "", ...Object.keys(selection.where ?? {}).map((k) => `where.${k}`)].filter(Boolean);
        return [{code: "select.nothing-found", params: {filters}, path: "", severity: "warning", message: `the search found no item${filters.length ? `: widen ${filters.join(", ")}` : ""}`}];
    }
    const out: StacFinderProblem[] = [];
    const months = records.filter((r) => r.reason === "months").length;
    if (months) out.push({code: "select.excluded-by-months", params: {excluded: months, found: found.length, months: selection.pick!.months}, path: "pick.months", severity: "warning", message: `excluded ${months} of ${found.length} item(s) found: none of their months is in [${selection.pick!.months!.join(", ")}]`});
    const partial = records.filter((r) => r.reason === "coverage");
    if (partial.length) {
        const best = Math.max(...partial.map((r) => r.coverage ?? 0));
        out.push({code: "select.excluded-by-coverage", params: {excluded: partial.length, found: found.length, bestCoverage: best}, path: "pick.coverage", severity: "warning",
            message: `excluded ${partial.length} of ${found.length} item(s) found: none covers the whole area (the best covers ${Math.round(best * 100)} %); use coverage "best" for a mosaic`});
    }
    return out;
}

/**
 * The candidates of one coordinate reference, and the others: with an area the group covering most of it, then the
 * largest group, then the reference that sorts first.
 */
function oneReference(candidates: StacItemJson[], area: StacSelection["area"]): { items: StacItemJson[]; dropped: StacSelectionResult["dropped"] } {
    const groups = [...groupItems(candidates, "crs").entries()];
    if (groups.length === 1) return {items: candidates, dropped: []};
    const covered = new Map(groups.map(([ref, items]) => [ref, area ? coverArea(items, area, {target: 1, minGain: 0}).coverage : 0]));
    groups.sort(([a, x], [b, y]) => covered.get(b)! - covered.get(a)! || y.length - x.length || (a < b ? -1 : a > b ? 1 : 0));
    return {items: groups[0][1], dropped: groups.slice(1).map(([reference, items]) => ({reference, items}))};
}
