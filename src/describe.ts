/**
 * What an asset is and what a reader needs to open it, as plain JSON: its media type and kind, whether a browser
 * can reach it, its size, its coordinate reference and where the catalog states it, what an archive holds, and
 * its contents (raster bands, datacube variables, table columns, point cloud schema). For any format: this is
 * what the library hands to whatever reads the data. Nothing is requested and nothing is guessed.
 */
import {resolveAsset, DEFAULT_SIGNERS, type AssetSigner} from "./assets.js";
import {assetBands, assetMediaType, EXTENSION_TYPES, type BandDescriptor} from "./bands.js";
import type {StacAssetJson, StacCollectionJson, StacItemJson} from "./json.js";
import {assetServiceKind} from "./services.js";
import {StacFinderError} from "./errors.js";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === "string" && v.trim() !== "" ? v : undefined);
const number = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * What kind of data an asset holds: for choosing what can read it, not a name for people.
 *
 * - `"raster"`: an image with georeferenced pixels (GeoTIFF, COG, JPEG 2000; PNG or JPEG with the role `data`).
 * - `"datacube"`: arrays of several dimensions (Zarr, NetCDF, HDF, GRIB).
 * - `"vector"`: features (GeoJSON, GeoPackage, Shapefile, FlatGeobuf, GeoParquet, KML, GML, ...).
 * - `"point-cloud"`: LAS, LAZ, COPC, EPT.
 * - `"3d"`: meshes and 3D models (3D Tiles, glTF, I3S, CityJSON).
 * - `"archive"`: a zip, tar or gzip file; {@link AssetDescription.archive} says what it holds when the catalog tells.
 * - `"service"`: not a file but a map service (TileJSON, a tile template, PMTiles, 3D Tiles): {@link serviceLinks}
 *   describes it.
 * - `"item-index"`: the collection's own items as a file (stac-geoparquet), not data.
 * - `"image"`: a picture for people (thumbnail, overview, preview).
 * - `"document"`: metadata and documents (JSON, XML, text, PDF, CSV, HTML).
 * - `"unknown"`: no media type, declared or inferred, or one this list does not place.
 *
 * @category Assets and bands
 */
export type AssetKind = "raster" | "datacube" | "vector" | "point-cloud" | "3d" | "archive" | "service" | "item-index" | "image" | "document" | "unknown";

/**
 * The coordinate reference of an asset, as the catalog states it (the Projection extension), and where.
 *
 * Each field is the first one stated, looking at the asset, then the item, then the collection (its
 * `item_assets` entry for the asset, then a `proj:code` / `proj:epsg` summary with one value). The fields are read
 * whether or not the extension is declared: some servers use them without declaring it. Whether a map library
 * knows the code, or can parse the WKT, is for the reader to say.
 *
 * @category Assets and bands
 */
export interface AssetCrs {
    /** The code, with its authority: `"EPSG:32633"`, `"ESRI:102003"`. From `proj:code`, or `proj:epsg` (as `EPSG:n`). */
    code?: string;
    /** WKT2 text (`proj:wkt2`); some catalogs put WKT1 in it. */
    wkt2?: string;
    /** PROJJSON (`proj:projjson`). */
    projjson?: Record<string, unknown>;
    /**
     * The catalog says there is no code (`proj:code` or `proj:epsg` is null): the reference has none, as for a
     * user-defined projection, or the data is not map-projected at all (swath products in sensor geometry).
     */
    noCode: boolean;
    /**
     * Where the statement is: `"asset"`, `"item"`, `"collection"`, or `"none"` when the catalog states nothing (the
     * reference is then only in the file).
     */
    source: "asset" | "item" | "collection" | "none";
}

/** A dimension of a datacube (`cube:dimensions`).
 *
 * @category Assets and bands */
export interface CubeDimension {
    /** Its name: `"time"`, `"lat"`, `"x"`. */
    name: string;
    /** `"spatial"`, `"temporal"`, `"bands"`, or another type the catalog gives. */
    type?: string;
    /** For spatial dimensions: `"x"`, `"y"` or `"z"`. */
    axis?: string;
    /** `[min, max]`: numbers, or RFC 3339 times for a temporal dimension; null for an open end. */
    extent?: (number | string | null)[];
    /** How many values the dimension lists, when it lists them. */
    values?: number;
    /** The space between values. */
    step?: number | string | null;
    /** The unit of its values. */
    unit?: string;
    /** Its reference system: an EPSG code number, WKT2 text or PROJJSON, as the catalog gives it. */
    referenceSystem?: unknown;
}

/** A variable of a datacube (`cube:variables`).
 *
 * @category Assets and bands */
export interface CubeVariable {
    /** Its name: `"tmax"`, `"precipitation"`. */
    name: string;
    /** `"data"` or `"auxiliary"`. */
    type?: string;
    /** The names of its dimensions, in order. */
    dimensions: string[];
    /** The unit of its values. */
    unit?: string;
    /** What it is. */
    description?: string;
}

/** A column of a table (`table:columns`).
 *
 * @category Assets and bands */
export interface TableColumn {
    /** Its name. */
    name: string;
    /** Its data type, as the catalog gives it (`"int64"`, `"byte_array"`, `"geometry"`). */
    type?: string;
    /** What it holds. */
    description?: string;
}

/**
 * What an asset contains, from the extension that describes it. `type` tells which:
 *
 * - `"raster"`: its bands (STAC 1.1 `bands`, or `eo:bands` and `raster:bands`), see {@link assetBands}.
 * - `"datacube"`: dimensions and variables (Datacube extension), for Zarr and NetCDF.
 * - `"table"`: columns (Table extension), for Parquet and other tables; `geometryColumn` is the primary geometry.
 * - `"point-cloud"`: the Point Cloud extension's fields.
 *
 * @category Assets and bands
 */
export type AssetContent =
    | {
        /** A raster. */
        type: "raster";
        /** Its bands, in file order. */
        bands: BandDescriptor[];
    }
    | {
        /** A datacube. */
        type: "datacube";
        /** Its dimensions. */
        dimensions: CubeDimension[];
        /** Its variables. */
        variables: CubeVariable[];
    }
    | {
        /** A table. */
        type: "table";
        /** Its columns. */
        columns: TableColumn[];
        /** The column that holds the geometry (`table:primary_geometry`), for a table of features. */
        geometryColumn?: string;
        /** The number of rows (`table:row_count`). */
        rowCount?: number;
    }
    | {
        /** A point cloud. */
        type: "point-cloud";
        /** The number of points (`pc:count`). */
        count?: number;
        /** What the points are from (`pc:type`): `"lidar"`, `"eopc"`, `"radar"`, `"sonar"`. */
        pointType?: string;
        /** The encoding (`pc:encoding`). */
        encoding?: string;
        /** The dimensions of each point (`pc:schemas`): name, type and size in bytes. */
        schemas?: {
            /** The name of the dimension: `"X"`, `"Intensity"`. */
            name: string;
            /** `"floating"`, `"unsigned"` or `"signed"`. */
            type?: string;
            /** Its size in bytes. */
            size?: number;
        }[];
    };

/**
 * An asset, described for whatever will read it. Plain JSON: it can be kept, sent and compared.
 *
 * @category Assets and bands
 */
export interface AssetDescription {
    /** The asset key. */
    key: string;
    /** URL to read: the first https location of the asset (its href, else an alternate), else its href as it is. */
    href: string;
    /** Its title, when it has one. */
    title?: string;
    /** Its roles (`data`, `thumbnail`, `overview`, `metadata`, ...); empty when it declares none. */
    roles: string[];
    /** Its media type, canonically spelled (see `normaliseMediaType`); null when it has none and none can be inferred. */
    mediaType: string | null;
    /** The media type was inferred from the file extension: the asset declares no `type`. */
    mediaTypeInferred: boolean;
    /** What kind of data it is. */
    kind: AssetKind;
    /** Whether a browser can reach it. */
    access: {
        /**
         * `"yes"`: readable as is. `"signed"`: readable once the URL is signed by the signer named in `signer`.
         * `"needs-auth"`: the catalog declares an authentication scheme. `"no"`: no http(s) URL (s3 only),
         * requester-pays storage, or an http URL on an https page.
         */
        readable: "yes" | "signed" | "needs-auth" | "no";
        /** Why it is `"no"` or `"needs-auth"`, as a code with its values: see `ResolvedAsset.reasonCode`. */
        reason?: {
            /** `"access.requester-pays"`, `"access.no-http-url"`, `"access.mixed-content"` or `"access.authentication-required"`. */
            code: string;
            /** The values that go with it: `scheme` for `"access.no-http-url"`, `refs` for `"access.authentication-required"`. */
            params?: Record<string, unknown>;
        };
        /**
         * The `id` of the signer that signs the URL (`"planetary-computer"`), when `readable` is `"signed"` and the
         * signer has one: find the signer by it (in {@link DEFAULT_SIGNERS}, or the list given), or use
         * {@link resolveAsset}, which returns the signing function.
         */
        signer?: string;
    };
    /** Its size, when the catalog gives it (`file:size`, the File extension). {@link probeAssetSize} asks the server. */
    size?: {
        /** The size in bytes. */
        bytes: number;
        /** Where it comes from: the catalog, or the server's `Content-Length`. */
        source: "file:size" | "content-length";
    };
    /** For an archive: its format, and what it holds when the media type or the file name tells. */
    archive?: {
        /** `"zip"`, `"tar"` or `"gzip"`. */
        format: "zip" | "tar" | "gzip";
        /**
         * The media type of what it holds: a registered one where there is one (`"application/vnd.shp"` for
         * `application/x.shapefile+zip`, `"image/tiff"` for `scene.tif.zip`), else the declared one without `+zip`
         * (`"application/x.filegdb"`). Absent when nothing tells.
         */
        holds?: string;
    };
    /** Its coordinate reference as the catalog states it. */
    crs: AssetCrs;
    /** What it contains, when an extension describes it. */
    content?: AssetContent;
}

// ------------------------------------------------------------------------------------------------- kind

/** What `application/x.<name>+zip` holds, where a registered media type exists for it. */
const ARCHIVED: Record<string, string> = {
    shapefile: "application/vnd.shp", geopackage: "application/geopackage+sqlite3", geotiff: "image/tiff; application=geotiff", tiff: "image/tiff",
    geojson: "application/geo+json", gml: "application/gml+xml", csv: "text/csv", pdf: "application/pdf", xml: "application/xml",
    dxf: "image/vnd.dxf", dwg: "image/vnd.dwg", interlis: "application/interlis+xml", netcdf: "application/x-netcdf",
};

function archiveOf(mediaType: string | null, href: string): AssetDescription["archive"] | undefined {
    const essence = (mediaType ?? "").split(";")[0];
    const format = /\+zip$|^application\/(zip|x-zip-compressed)$/.test(essence) ? "zip"
        : /^application\/(x-tar|x-gtar)$/.test(essence) ? "tar" : /^application\/(gzip|x-gzip)$/.test(essence) ? "gzip" : undefined;
    if (!format) return undefined;
    // The media type first (application/x.shapefile+zip), else the extension inside the file name (scene.tif.zip).
    const named = /^application\/x\.([a-z0-9-]+)\+zip$/.exec(essence)?.[1];
    if (named) return {format, holds: ARCHIVED[named] ?? `application/x.${named}`};
    const inner = /\.([a-z0-9]+)\.(zip|tar|gz|tgz)$/i.exec(href.replace(/[?#].*$/, ""))?.[1]?.toLowerCase();
    const holds = inner && inner !== "tar" ? EXTENSION_TYPES[inner] : undefined;
    return {format, ...(holds ? {holds} : {})};
}

const IMAGE_ROLES = new Set(["thumbnail", "overview", "visual", "preview"]);

function kindOf(key: string, asset: Partial<StacAssetJson>, mediaType: string | null, roles: string[]): AssetKind {
    if (roles.includes("stac-items") || roles.includes("collection-mirror")) return "item-index";
    if (assetServiceKind(key, asset)) return "service";
    if (!mediaType) return "unknown";
    const t = mediaType.split(";")[0];
    if (/\+zip$|^application\/(zip|x-zip-compressed|x-tar|x-gtar|gzip|x-gzip)$/.test(t)) return "archive";
    if (/^image\/(tiff|vnd\.stac\.geotiff|jp2|jpx|jpm|x-jp2)$/.test(t)) return roles.some((r) => r === "thumbnail") ? "image" : "raster";
    if (/^image\/(png|jpe?g|webp|gif|avif)$/.test(t)) {
        // A PNG or JPEG is data only when its role says so; otherwise it is a picture for people.
        return roles.includes("data") && !roles.some((r) => IMAGE_ROLES.has(r)) && !/^(thumbnail|preview|rendered_preview|overview)$/i.test(key) ? "raster" : "image";
    }
    if (/zarr|netcdf|x-hdf|grib/.test(t)) return "datacube";
    if (/laszip|vnd\.las$|copc|ept\+json/.test(t)) return "point-cloud";
    if (/3dtiles|^model\/|i3s|slpk|city(json|gml)/.test(t)) return "3d";
    if (/geo\+json|geopackage|vnd\.shp|flatgeobuf|parquet|google-earth\.km[lz]|gml\+xml|interlis|mapbox-vector-tile|vnd\.dxf|vnd\.dwg|x\.filegdb/.test(t)) return "vector";
    if (/^text\/|^application\/(json|xml|pdf|x-ndjson|vnd\.ogc\.sld\+xml)$|\+xml$|\+json$/.test(t)) return "document";
    return "unknown";
}

// -------------------------------------------------------------------------------------------------- crs

type Fields = Record<string, unknown> | undefined;

/**
 * The coordinate reference of an asset as the catalog states it, and where: see {@link AssetCrs}.
 *
 * @param asset The asset.
 * @param context The `item` the asset belongs to, the `collection` of the item (or the collection the asset
 *   belongs to), and the asset's `key` (to find its `item_assets` entry); all optional.
 * @returns The reference; `source` is `"none"` and `noCode` false when the catalog states nothing.
 * @example
 * ```ts
 * const crs = assetCrs(item.assets[key], {item, key});
 * if (crs.code) console.log(crs.code, `(stated on the ${crs.source})`);
 * else if (crs.wkt2) console.log("no code, WKT given");
 * else console.log("not stated: the file says");
 * ```
 *
 * @category Assets and bands
 */
export function assetCrs(asset: Partial<StacAssetJson>, context: { item?: StacItemJson; collection?: StacCollectionJson; key?: string } = {}): AssetCrs {
    const summaries = context.collection?.summaries;
    const one = (v: unknown) => (Array.isArray(v) && v.length === 1 ? v[0] : undefined);
    const fromSummaries: Fields = isObject(summaries) ? {
        ...(one(summaries["proj:code"]) !== undefined ? {"proj:code": one(summaries["proj:code"])} : {}),
        ...(one(summaries["proj:epsg"]) !== undefined ? {"proj:epsg": one(summaries["proj:epsg"])} : {}),
    } : undefined;
    const itemAsset = context.key !== undefined ? context.collection?.item_assets?.[context.key] as Fields : undefined;
    const levels: [AssetCrs["source"], Fields][] = [
        ["asset", asset as Fields], ["item", context.item?.properties as Fields],
        ["collection", isObject(itemAsset) ? itemAsset : undefined], ["collection", context.collection as Fields], ["collection", fromSummaries],
    ];
    const out: AssetCrs = {noCode: false, source: "none"};
    let codeSource: AssetCrs["source"] | undefined, otherSource: AssetCrs["source"] | undefined;
    for (const [source, fields] of levels) {
        if (!isObject(fields)) continue;
        if (codeSource === undefined && ("proj:code" in fields || "proj:epsg" in fields)) {
            const code = text(fields["proj:code"]) ?? (number(fields["proj:epsg"]) !== undefined ? `EPSG:${fields["proj:epsg"]}` : undefined);
            if (code) { out.code = code; codeSource = source; }
            else if (fields["proj:code"] === null || fields["proj:epsg"] === null) { out.noCode = true; codeSource = source; }
        }
        if (out.wkt2 === undefined && text(fields["proj:wkt2"])) { out.wkt2 = (fields["proj:wkt2"] as string).trim(); otherSource ??= source; }
        if (out.projjson === undefined && isObject(fields["proj:projjson"])) { out.projjson = fields["proj:projjson"]; otherSource ??= source; }
    }
    // Where the code is stated; without a code, where the definition is; a bare "no code" counts as a statement too.
    out.source = out.code ? codeSource! : otherSource ?? codeSource ?? "none";
    return out;
}

// ---------------------------------------------------------------------------------------------- content

function cubeOf(levels: Fields[]): AssetContent | undefined {
    const holder = levels.find((f) => isObject(f) && (isObject(f["cube:dimensions"]) || isObject(f["cube:variables"])));
    if (!holder) return undefined;
    const entries = (v: unknown) => (isObject(v) ? Object.entries(v).filter((e): e is [string, Record<string, unknown>] => isObject(e[1])) : []);
    return {
        type: "datacube",
        dimensions: entries(holder["cube:dimensions"]).map(([name, d]) => ({
            name, ...(text(d.type) ? {type: d.type as string} : {}), ...(text(d.axis) ? {axis: d.axis as string} : {}),
            ...(Array.isArray(d.extent) ? {extent: d.extent as (number | string | null)[]} : {}),
            ...(Array.isArray(d.values) ? {values: d.values.length} : {}),
            ...(d.step !== undefined ? {step: d.step as number | string | null} : {}), ...(text(d.unit) ? {unit: d.unit as string} : {}),
            ...(d.reference_system !== undefined ? {referenceSystem: d.reference_system} : {}),
        })),
        variables: entries(holder["cube:variables"]).map(([name, v]) => ({
            name, ...(text(v.type) ? {type: v.type as string} : {}),
            dimensions: Array.isArray(v.dimensions) ? v.dimensions.filter((d): d is string => typeof d === "string") : [],
            ...(text(v.unit) ? {unit: v.unit as string} : {}), ...(text(v.description) ? {description: v.description as string} : {}),
        })),
    };
}

function tableOf(levels: Fields[]): AssetContent | undefined {
    const holder = levels.find((f) => isObject(f) && Array.isArray(f["table:columns"]));
    if (!holder) return undefined;
    const geometry = text(holder["table:primary_geometry"]), rows = number(holder["table:row_count"]);
    return {
        type: "table",
        columns: (holder["table:columns"] as unknown[]).filter(isObject).filter((c) => text(c.name)).map((c) => ({
            name: c.name as string, ...(text(c.type) ? {type: c.type as string} : {}), ...(text(c.description) ? {description: c.description as string} : {}),
        })),
        ...(geometry ? {geometryColumn: geometry} : {}), ...(rows !== undefined ? {rowCount: rows} : {}),
    };
}

function pointCloudOf(levels: Fields[]): AssetContent | undefined {
    const holder = levels.find((f) => isObject(f) && ["pc:count", "pc:type", "pc:encoding", "pc:schemas"].some((k) => f[k] !== undefined));
    if (!holder) return undefined;
    const count = number(holder["pc:count"]);
    return {
        type: "point-cloud",
        ...(count !== undefined ? {count} : {}), ...(text(holder["pc:type"]) ? {pointType: holder["pc:type"] as string} : {}),
        ...(text(holder["pc:encoding"]) ? {encoding: holder["pc:encoding"] as string} : {}),
        ...(Array.isArray(holder["pc:schemas"]) ? {schemas: holder["pc:schemas"].filter(isObject).filter((s) => text(s.name)).map((s) => ({
            name: s.name as string, ...(text(s.type) ? {type: s.type as string} : {}), ...(number(s.size) !== undefined ? {size: s.size as number} : {}),
        }))} : {}),
    };
}

// --------------------------------------------------------------------------------------------- describe

const isItem = (holder: StacItemJson | StacCollectionJson): holder is StacItemJson => (holder as { type?: unknown }).type === "Feature";

/**
 * Describes one asset of an item or of a collection for whatever will read it: see {@link AssetDescription}.
 *
 * Nothing is requested. The media type is the asset's `type`, else inferred from its file extension. The size is
 * the catalog's `file:size`. The coordinate reference is what the catalog states ({@link assetCrs}). The contents
 * come from the extension that describes them: datacube, table, point cloud; a raster gets its bands
 * ({@link assetBands}). What the item or the collection states (reference, contents) is inherited by the assets
 * that hold that kind of data, not by thumbnails, documents or item indexes.
 *
 * @param holder The item or the collection that has the asset.
 * @param key The asset key.
 * @param options `signers`: the signers that can sign asset URLs (default {@link DEFAULT_SIGNERS});
 *   `collection`: the collection of an item, for what the item itself does not state (coordinate reference,
 *   contents).
 * @returns The description.
 * @throws {@link StacFinderError} (`asset.not-found`) when the holder has no asset with that key.
 * @example
 * ```ts
 * const d = describeAsset(item, "visual");
 * if (d.access.readable === "no") console.log("download only:", d.access.reason?.code);
 * else if (d.kind === "raster") console.log(d.mediaType, d.crs.code ?? "reference in the file", d.content);
 * ```
 *
 * @category Assets and bands
 */
export function describeAsset(holder: StacItemJson | StacCollectionJson, key: string,
    options: { signers?: readonly AssetSigner[]; collection?: StacCollectionJson } = {}): AssetDescription {
    const asset = holder.assets?.[key];
    if (!isObject(asset)) {
        throw new StacFinderError(`${isItem(holder) ? "Item" : "Collection"} ${holder.id} has no asset "${key}"`, [],
            {code: "asset.not-found", params: {[isItem(holder) ? "item" : "collection"]: holder.id, key}});
    }
    const item = isItem(holder) ? holder : undefined;
    const collection = item ? options.collection : holder as StacCollectionJson;
    const roles = Array.isArray(asset.roles) ? asset.roles.filter((r): r is string => typeof r === "string") : [];
    const {mediaType, inferred} = assetMediaType(asset);
    // Access is worked out as for an item: a collection's assets have no item, so one stands in for it.
    const resolved = resolveAsset(item ?? {type: "Feature", id: holder.id, geometry: null, properties: {}, assets: holder.assets as Record<string, StacAssetJson>,
        links: holder.links}, key, options.signers ?? DEFAULT_SIGNERS);
    const signer = (resolved.sign as { signer?: AssetSigner } | undefined)?.signer?.id;
    const kind = kindOf(key, asset, mediaType, roles);
    const archive = archiveOf(mediaType, typeof asset.href === "string" ? asset.href : "");
    const bytes = number(asset["file:size"]);
    // What the asset states itself always counts. What the item or the collection states describes their data, so it
    // is inherited only by an asset of that kind: a thumbnail is no datacube, and an index of items is no table of data.
    const own: Fields[] = [asset as Fields, collection?.item_assets?.[key] as Fields];
    const inherited: Fields[] = [...own, item?.properties as Fields, collection as Fields];
    const tabular = kind === "vector" || /parquet|^text\/csv/.test(mediaType ?? "");
    const content = kind === "item-index" ? undefined
        : cubeOf(kind === "datacube" ? inherited : own) ?? tableOf(tabular ? inherited : own) ?? pointCloudOf(kind === "point-cloud" ? inherited : own)
        ?? (kind === "raster" ? {type: "raster" as const, bands: assetBands(asset, item)} : undefined);
    // The same for the coordinate reference: pictures, documents and indexes have the one they state, if any.
    const data = kind !== "image" && kind !== "document" && kind !== "item-index" && kind !== "service";
    return {
        key, href: resolved.href, ...(text(asset.title) ? {title: asset.title as string} : {}), roles, mediaType, mediaTypeInferred: inferred, kind,
        access: {readable: resolved.readable, ...(resolved.reasonCode ? {reason: resolved.reasonCode} : {}), ...(signer ? {signer} : {})},
        ...(bytes !== undefined && bytes >= 0 ? {size: {bytes, source: "file:size" as const}} : {}),
        ...(archive ? {archive} : {}),
        crs: assetCrs(asset, data ? {item, collection, key} : {}),
        ...(content ? {content} : {}),
    };
}

/**
 * Describes every asset of an item or a collection ({@link describeAsset}), data or not: `kind` and `roles` say
 * which is which. Assets that are not objects are left out.
 *
 * @param holder The item or the collection.
 * @param options As for {@link describeAsset}.
 * @returns The descriptions, in the order of the assets.
 * @example
 * ```ts
 * const data = describeAssets(item).filter((a) => a.kind !== "image" && a.kind !== "document");
 * ```
 *
 * @category Assets and bands
 */
export function describeAssets(holder: StacItemJson | StacCollectionJson, options: { signers?: readonly AssetSigner[]; collection?: StacCollectionJson } = {}): AssetDescription[] {
    return Object.entries(holder.assets ?? {}).filter(([, a]) => isObject(a) && typeof a.href === "string").map(([key]) => describeAsset(holder, key, options));
}

/**
 * Asks the server how large an asset is, with one HEAD request, for assets whose size the catalog does not give.
 * Sends no credentials, headers or parameters: an asset URL is a discovered URL. A signed asset is asked for at
 * its signed URL.
 *
 * @param asset The description of the asset ({@link describeAsset}).
 * @param options `signers` (default {@link DEFAULT_SIGNERS}) for assets that need signing; `signal` aborts the
 *   request; `fetch` replaces the global `fetch`.
 * @returns A promise of the size, or undefined when the server does not say (no `Content-Length`, an error, no
 *   CORS, or an asset a browser cannot reach). It does not reject, except with the signal's reason on abort.
 * @example
 * ```ts
 * const d = describeAsset(item, key);
 * const size = d.size ?? await probeAssetSize(d);
 * if (size && size.bytes > 50e6) console.log("too large to load whole");
 * ```
 *
 * @category Assets and bands
 */
export async function probeAssetSize(asset: Pick<AssetDescription, "href" | "access">,
    options: { signers?: readonly AssetSigner[]; signal?: AbortSignal; fetch?: typeof fetch } = {}): Promise<AssetDescription["size"] | undefined> {
    if (asset.access.readable === "no" || asset.access.readable === "needs-auth") return undefined;
    try {
        let url = asset.href;
        if (asset.access.readable === "signed") {
            const signer = (options.signers ?? DEFAULT_SIGNERS).find((s) => (asset.access.signer !== undefined ? s.id === asset.access.signer : s.matches(url)));
            if (!signer) return undefined;
            url = await signer.sign(url);
        }
        const response = await (options.fetch ?? fetch)(url, {method: "HEAD", credentials: "omit", signal: options.signal});
        const length = response.ok ? Number(response.headers.get("Content-Length")) : NaN;
        return Number.isFinite(length) && length > 0 ? {bytes: length, source: "content-length"} : undefined;
    } catch (e) {
        if (options.signal?.aborted) throw options.signal.reason;
        return undefined;
    }
}
