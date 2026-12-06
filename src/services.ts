/**
 * Map services a catalog, a collection or an item points to: WMS, WMTS, XYZ tiles, TileJSON, PMTiles and 3D Tiles.
 * STAC publishes them as links (the Web Map Links extension), and some catalogs as assets; both are read here into
 * one plain description a map library can be configured from.
 */
import {normaliseMediaType} from "./bands.js";
import type {StacAssetJson, StacLink} from "./json.js";

/**
 * The kinds of service: the link relations of the Web Map Links extension.
 *
 * - `"wms"`: an OGC Web Map Service; `href` is the service URL, `layers` the layers to ask for.
 * - `"wmts"`: an OGC Web Map Tile Service; `href` is the service or capabilities URL, `layers` the layers.
 * - `"xyz"`: a tile URL template with `{z}`, `{x}` and `{y}` (and `{s}` with `servers`).
 * - `"tilejson"`: a TileJSON document, which gives the tile template, zoom levels and bounds.
 * - `"pmtiles"`: a PMTiles archive, read with range requests.
 * - `"3d-tiles"`: a 3D Tiles tileset (`tileset.json`).
 *
 * @category Services
 */
export type ServiceKind = "wms" | "wmts" | "xyz" | "tilejson" | "pmtiles" | "3d-tiles";

/**
 * A map service, described for whatever will show it. Plain JSON.
 *
 * @category Services
 */
export interface ServiceDescription {
    /** What kind of service it is. */
    kind: ServiceKind;
    /** Its URL, as the catalog gives it: a service URL, a tile template, or the URL of a document. */
    href: string;
    /** Its title, when it has one. */
    title?: string;
    /**
     * The media type the catalog gives, canonically spelled: for WMS, WMTS and XYZ the image format of the maps or
     * tiles (`"image/png"`); for TileJSON and 3D Tiles the type of the document.
     */
    mediaType?: string;
    /**
     * Whether the tiles are pictures or vector tiles, when the media type tells (`image/*`, or
     * `application/vnd.mapbox-vector-tile`). Absent when it does not: a TileJSON or PMTiles source says it in the
     * document itself.
     */
    tiles?: "raster" | "vector";
    /** WMS (`wms:layers`), WMTS (`wmts:layer`) and PMTiles (`pmtiles:layers`): the layers. */
    layers?: string[];
    /** WMS (`wms:styles`): the styles, one per layer. */
    styles?: string[];
    /** WMS (`wms:transparent`): whether to ask for a transparent background. */
    transparent?: boolean;
    /** WMS and WMTS (`wms:dimensions`, `wmts:dimensions`): values of further dimensions, such as `TIME`. */
    dimensions?: Record<string, unknown>;
    /** XYZ and WMTS (`href:servers`): the values of `{s}` in the template. */
    servers?: string[];
    /** Where the catalog publishes it: a link, or an asset (then `key` is the asset key). */
    from: "link" | "asset";
    /** The asset key, for a service published as an asset. */
    key?: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] | undefined => {
    const list = (Array.isArray(v) ? v : typeof v === "string" ? [v] : []).filter((s): s is string => typeof s === "string" && s !== "");
    return list.length ? list : undefined;
};
const RELS = new Set<string>(["wms", "wmts", "xyz", "tilejson", "pmtiles", "3d-tiles"]);

function tilesOf(mediaType: string | undefined): ServiceDescription["tiles"] | undefined {
    if (!mediaType) return undefined;
    if (/^image\//.test(mediaType)) return "raster";
    return /mapbox-vector-tile|x-protobuf/.test(mediaType) ? "vector" : undefined;
}

/**
 * The kind of service an asset is, when it is one: a TileJSON document (role `tiles`, or the key `tilejson`), a
 * PMTiles archive, a 3D Tiles tileset, a tile template (`{z}`, `{x}`, `{y}` in the href), or WMS / WMTS
 * capabilities by media type. A picture whose URL happens to be a WMS request is not a service.
 *
 * @param key The asset key.
 * @param asset The asset.
 * @returns The kind, or undefined for an asset that is a file.
 *
 * @category Services
 */
export function assetServiceKind(key: string, asset: Partial<StacAssetJson>): ServiceKind | undefined {
    if (!isObject(asset)) return undefined;
    const type = typeof asset.type === "string" ? normaliseMediaType(asset.type).split(";")[0] : "";
    const roles = Array.isArray(asset.roles) ? asset.roles : [];
    const href = typeof asset.href === "string" ? asset.href : "";
    if (/\{z\}/i.test(href) && /\{x\}/i.test(href) && /\{-?y\}/i.test(href)) return "xyz";
    if (type === "application/vnd.pmtiles" || /\.pmtiles([?#]|$)/i.test(href)) return "pmtiles";
    if (type === "application/3dtiles+json" || roles.includes("3d-tiles")) return "3d-tiles";
    if (type === "application/vnd.ogc.wms_xml") return "wms";
    if (type === "application/vnd.ogc.wmts_xml") return "wmts";
    // TileJSON is JSON: the role or the key tells it apart from other JSON documents.
    if ((roles.includes("tiles") || /^tilejson$/i.test(key)) && (type === "" || /json$/.test(type))) return "tilejson";
    return undefined;
}

/** Whether a reference names a scheme that is not http or https (a relative reference names none). */
const otherScheme = (href: string): boolean => /^[a-z][a-z0-9+.-]*:/i.test(href.trim()) && !/^https?:/i.test(href.trim());

/**
 * The map services of a catalog, a collection or an item: its links with the relations of the Web Map Links
 * extension (`wms`, `wmts`, `xyz`, `tilejson`, `pmtiles`, `3d-tiles`), then its assets that are services
 * ({@link assetServiceKind}). Read whether or not the extension is declared. Nothing is requested.
 *
 * @param holder A catalog, collection or item: its `links` and `assets` are read.
 * @returns The services, links first, in the order the document gives them; empty when it has none.
 * @example
 * ```ts
 * for (const s of serviceLinks(collection)) {
 *     if (s.kind === "wms") addWmsLayer(s.href, s.layers ?? [], {transparent: s.transparent, format: s.mediaType});
 *     else if (s.kind === "xyz") addTileLayer(s.href, s.servers);
 * }
 * ```
 *
 * @category Services
 */
export function serviceLinks(holder: { links?: StacLink[]; assets?: Record<string, Partial<StacAssetJson>> } | null | undefined): ServiceDescription[] {
    const out: ServiceDescription[] = [];
    if (!isObject(holder)) return out;
    for (const link of Array.isArray(holder.links) ? holder.links : []) {
        if (!isObject(link) || typeof link.href !== "string" || !RELS.has(link.rel)) continue;
        // A service is something to request: only http and https (or a relative reference) are handed on.
        if (otherScheme(link.href)) continue;
        const kind = link.rel as ServiceKind;
        const mediaType = typeof link.type === "string" && link.type.trim() ? normaliseMediaType(link.type) : undefined;
        const layers = strings(kind === "wms" ? link["wms:layers"] : kind === "wmts" ? link["wmts:layer"] : kind === "pmtiles" ? link["pmtiles:layers"] : undefined);
        const dimensions = kind === "wms" ? link["wms:dimensions"] : kind === "wmts" ? link["wmts:dimensions"] : undefined;
        const tiles = kind === "xyz" || kind === "wms" || kind === "wmts" ? tilesOf(mediaType) : undefined;
        out.push({
            kind, href: link.href, ...(typeof link.title === "string" && link.title ? {title: link.title} : {}), ...(mediaType ? {mediaType} : {}),
            ...(tiles ? {tiles} : {}), ...(layers ? {layers} : {}),
            ...(kind === "wms" && strings(link["wms:styles"]) ? {styles: strings(link["wms:styles"])} : {}),
            ...(kind === "wms" && typeof link["wms:transparent"] === "boolean" ? {transparent: link["wms:transparent"]} : {}),
            ...(isObject(dimensions) ? {dimensions} : {}),
            ...(strings(link["href:servers"]) ? {servers: strings(link["href:servers"])} : {}),
            from: "link",
        });
    }
    for (const [key, asset] of Object.entries(isObject(holder.assets) ? holder.assets : {})) {
        const kind = assetServiceKind(key, asset);
        if (!kind || typeof asset.href !== "string" || otherScheme(asset.href)) continue;
        const mediaType = typeof asset.type === "string" && asset.type.trim() ? normaliseMediaType(asset.type) : undefined;
        const tiles = kind === "xyz" ? tilesOf(mediaType) : undefined;
        out.push({kind, href: asset.href, ...(typeof asset.title === "string" && asset.title ? {title: asset.title} : {}), ...(mediaType ? {mediaType} : {}),
            ...(tiles ? {tiles} : {}), from: "asset", key});
    }
    return out;
}
