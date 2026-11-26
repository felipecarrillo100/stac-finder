/**
 * What a parsed JSON document is, in STAC terms: an API, a static catalog, a collection, an item, an item
 * collection, or not STAC. No network: for applications that already hold the JSON (a dropped file, a URL they
 * fetched) and want to know what to do with it before connecting.
 */
import {parseCapabilities} from "./capabilities.js";
import type {StacCatalogJson, StacCollectionJson, StacItemJson, StacLink} from "./json.js";
import {absolutize, linkHref, tidyDocument} from "./links.js";

/**
 * What {@link identifyStacDocument} found. `kind` tells which:
 *
 * - `"api"`: a landing page with item search. Connect with `StacClient.connect(url)`.
 * - `"catalog"`: a catalog without item search; `search` says how `StacClient` searches it (`"crawl"` for a static
 *   catalog, `"collection-items"` for an OGC API - Features server). Connect with `StacClient.connect(url)`.
 * - `"collection"`: one collection; `apiUrl` is its API when the collection has an `items` link and names its root
 *   or parent.
 * - `"item"`: one item.
 * - `"item-collection"`: a FeatureCollection of items (a search page, or a file of items); `next` is the link to
 *   the next page, if any.
 * - `"not-stac"`: anything else; `reason` is a stable code, for a translated text.
 *
 * @category Client
 */
export type IdentifiedStac =
    | {
        /** A STAC API with item search. */
        kind: "api";
        /** The landing page. */
        document: StacCatalogJson;
        /** Its title, when it has one. */
        title?: string;
    }
    | {
        /** A catalog without item search. */
        kind: "catalog";
        /** How `StacClient` searches it: by crawling its links, or through each collection's items endpoint. */
        search: "crawl" | "collection-items";
        /** The catalog. */
        document: StacCatalogJson;
        /** Its title, when it has one. */
        title?: string;
    }
    | {
        /** One collection. */
        kind: "collection";
        /** The collection. */
        document: StacCollectionJson;
        /** URL of the API it belongs to, when it has an `items` link and a `root` or `parent` link. */
        apiUrl?: string;
    }
    | {
        /** One item. */
        kind: "item";
        /** The item. */
        document: StacItemJson;
    }
    | {
        /** A FeatureCollection of items. */
        kind: "item-collection";
        /** Its items (features without `stac_version` are left out). */
        items: StacItemJson[];
        /** The link to the next page, when there is one. */
        next?: StacLink;
    }
    | {
        /** Not a STAC document. */
        kind: "not-stac";
        /**
         * Why: `"not-an-object"`, `"feature-without-stac-version"`, `"feature-collection-without-items"`,
         * `"empty-feature-collection"`, `"unsupported-stac-type"`, `"geojson"` (GeoJSON, but not STAC) or
         * `"unknown-json"`.
         */
        reason: "not-an-object" | "feature-without-stac-version" | "feature-collection-without-items" | "empty-feature-collection"
            | "unsupported-stac-type" | "geojson" | "unknown-json";
    };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Tells what a parsed JSON document is in STAC terms, without any request.
 *
 * Documents written before STAC 1.0 often have no `type`: an object with `stac_version` and an `extent` is read as
 * a collection, one with `stac_version` and `links` as a catalog. Malformed parts (links or assets that are not
 * what STAC says) are dropped, and with `url` the relative links and asset hrefs are resolved against it, both in
 * place: the document returned can be used on its own.
 *
 * Whether a landing page is an API is read from its conformance classes and `search` link, as
 * {@link parseCapabilities} does; servers that list their conformance only at `/conformance` are found to be APIs by
 * {@link StacClient.connect}, which reads it.
 *
 * @param json The parsed JSON.
 * @param url The URL it was read from, when known: relative hrefs are resolved against it.
 * @returns What it is, see {@link IdentifiedStac}.
 * @example
 * ```ts
 * const url = ...;                       // a URL the user dropped on the map
 * const found = identifyStacDocument(await (await fetch(url)).json(), url);
 * if (found.kind === "api" || found.kind === "catalog") {
 *     const client = await StacClient.connect(url);
 * } else if (found.kind === "item") {
 *     const assets = Object.keys(found.document.assets);
 * }
 * ```
 *
 * @category Client
 */
export function identifyStacDocument(json: unknown, url?: string): IdentifiedStac {
    if (!isObject(json)) return {kind: "not-stac", reason: "not-an-object"};
    const doc = tidyDocument(json);
    const fix = <T>(d: T) => (url ? absolutize(d, url) : d);
    const type = doc.type;
    const stac = typeof doc.stac_version === "string";
    if (type === "Feature") {
        if (!stac) return {kind: "not-stac", reason: "feature-without-stac-version"};
        return {kind: "item", document: fix(doc as unknown as StacItemJson)};
    }
    if (type === "FeatureCollection") {
        const features = Array.isArray(doc.features) ? doc.features : [];
        const items = features.filter((f) => isObject(f) && typeof f.stac_version === "string") as unknown as StacItemJson[];
        if (!items.length) return {kind: "not-stac", reason: features.length ? "feature-collection-without-items" : "empty-feature-collection"};
        if (url) absolutize(doc, url, false);
        const next = (doc.links as StacLink[] | undefined)?.find((l) => l.rel === "next");
        return {kind: "item-collection", items, ...(next ? {next} : {})};
    }
    if (type === "Collection" || (stac && type === undefined && isObject(doc.extent))) {
        const collection = fix(doc as unknown as StacCollectionJson);
        const apiUrl = collection.links?.some((l) => l.rel === "items")
            ? linkHref(collection, "root", url) ?? linkHref(collection, "parent", url) : undefined;
        return {kind: "collection", document: collection, ...(apiUrl ? {apiUrl} : {})};
    }
    if (type === "Catalog" || (stac && type === undefined && Array.isArray(doc.links))) {
        const catalog = fix(doc as unknown as StacCatalogJson);
        const title = typeof doc.title === "string" ? {title: doc.title} : {};
        const capabilities = parseCapabilities(catalog);
        if (capabilities.itemSearch) return {kind: "api", document: catalog, ...title};
        return {kind: "catalog", search: capabilities.search === "collection-items" ? "collection-items" : "crawl", document: catalog, ...title};
    }
    if (stac) return {kind: "not-stac", reason: "unsupported-stac-type"};
    if (isObject(doc.properties) || isObject(doc.geometry) || type === "Polygon" || type === "MultiPolygon" || type === "Point") return {kind: "not-stac", reason: "geojson"};
    return {kind: "not-stac", reason: "unknown-json"};
}
