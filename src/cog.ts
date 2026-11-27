/**
 * `stac-finder/cog`: from the STAC items the user picked to the list of sources a Cloud Optimized GeoTIFF reader
 * opens. The result is plain data in the shape `GeoTiffTileSetModel.create({sources})` of `ria-geotiff` takes; this
 * module imports nothing from that package, and that package nothing from this one.
 *
 * ```ts
 * import {StacClient, DEFAULT_SIGNERS} from "stac-finder";
 * import {cogSources} from "stac-finder/cog";
 * import {GeoTiffTileSetModel} from "ria-geotiff";
 *
 * const found = await client.select({collection: "sentinel-2-l2a", area, datetime, pick: {coverage: "best"}});
 * const {sources} = cogSources(found.items);
 * const model = await GeoTiffTileSetModel.create({sources, signers: DEFAULT_SIGNERS});
 * ```
 *
 * @module
 */
import {DEFAULT_SIGNERS, resolveAsset, type AssetSigner} from "./assets.js";
import {assetBands, isDataAsset, isGeoTiffAsset, type BandSummary} from "./bands.js";
import {elevationHint} from "./catalog.js";
import {assetCrs} from "./describe.js";
import {StacFinderError} from "./errors.js";
import type {HttpRequestOptions} from "./http.js";
import type {StacAssetJson, StacCollectionJson, StacItemJson} from "./json.js";
import {nameBands, resolveBandName, type NamedAsset} from "./naming.js";
import {periodOf, solarLongitude, type Period} from "./select.js";

/**
 * One band of a file, as the catalog describes it. The shape of a band description of `ria-geotiff`.
 *
 * @category Opening COGs
 */
export interface CogBand {
    /** The band's name: its identity, from the asset key (see `nameBands`). */
    name: string;
    /** Which band of the file, counted from 1. */
    band: number;
    /** What the band means (`"red"`, `"nir"`), when the catalog says: a style may use it in place of the name. */
    role?: string;
    /** Other names that find the band (its band name in the catalog). */
    aliases?: string[];
    /** A title for people, from the asset. */
    title?: string;
    /** The unit of its values. */
    unit?: string;
    /** Its centre wavelength in micrometres. */
    wavelength?: number;
    /** The type of the raw values (`"uint16"`). */
    dataType?: string;
    /** Multiplier of `value = raw * scale + offset`. */
    scale?: number;
    /** Offset of `value = raw * scale + offset`. */
    offset?: number;
    /** Statistics of the raw values, when the catalog gives them: a first stretch without reading pixels. */
    statistics?: BandSummary;
}

/**
 * One file to open: its URL and what the catalog knows about it. The shape of a source of `ria-geotiff`
 * (`GeoTiffSource`); plain JSON unless `access` or `sign` is a function.
 *
 * @category Opening COGs
 */
export interface CogSource {
    /** The URL of the file: the asset's https location, unsigned. */
    url: string;
    /** Its bands. */
    bands: CogBand[];
    /** The period the file belongs to, when the items are grouped by period (`per`): `"2024-07"`. */
    period?: string;
    /** The value that means "no data", of the file's first band. `NaN` is written as it is. */
    nodata?: number;
    /** `"nearest"` for classes and bit masks; absent for continuous values (the reader's default). */
    resampling?: "nearest" | "bilinear";
    /** The coordinate reference the catalog states for the file (`"EPSG:32633"`). */
    crsName?: string;
    /** Open the file only when it is needed: a style reads one of its bands and, with `extent`, the map shows its area. */
    lazy?: boolean;
    /** Where the file's data is, `[minX, minY, maxX, maxY]` in its coordinate reference (`proj:bbox`). */
    extent?: [number, number, number, number];
    /** The size of one pixel `[x, y]` in units of the coordinate reference (from `proj:transform`, or `proj:shape`). */
    resolution?: [number, number];
    /**
     * Who signs the URL before it is read: the `id` of a signer (`"planetary-computer"`), to be found in the
     * `signers` the reader is given; or the signing function, for a signer without an id.
     */
    sign?: string | ((url: string) => Promise<string>);
    /**
     * `"none"`: a URL found in a catalog, to which the application's credentials, headers and parameters are never
     * sent. Or the hook given to {@link cogSources} as `access`, which decides them per request.
     */
    access: "none" | ((url: URL, kind: string) => HttpRequestOptions | null);
}

/**
 * Options of {@link cogSources}.
 *
 * @category Opening COGs
 */
export interface CogSourcesOptions {
    /**
     * Group the items by this period: each source gets its `period`, and the reader shows one period at a time (a
     * time series when there are several). `"solar-day"` takes each item's day at its own centre longitude.
     * Without it the items are one mosaic, whatever their dates.
     */
    per?: Period;
    /**
     * Asset keys to use (as in the items, or without the item's id for per-tile keys). Default: every data asset
     * that is a GeoTIFF.
     */
    assets?: string[];
    /**
     * Band names per asset key, replacing the ones made from the key: one name for a single-band asset, a list in
     * band order for a multiband one (`{visual: ["r", "g", "b"]}`).
     */
    names?: Record<string, string | string[]>;
    /**
     * Roles per asset key, for catalogs that do not say what their bands mean: one role, or a list in band order
     * where `null` gives a band none (`{image: ["red", "green", "blue", "nir"]}`).
     */
    roles?: Record<string, string | (string | null)[]>;
    /** Resampling per asset key, replacing the choice made from the catalog (nearest for classes and masks). */
    resampling?: Record<string, "nearest" | "bilinear">;
    /**
     * The bands to open at once, by name, alias or role; the others are `lazy`, opened when a style first reads
     * them. Default: `red`, `green` and `blue` when the items have all three, else the first band. `"all"` opens
     * every band.
     */
    open?: string[] | "all";
    /**
     * The collection of the items: its `item_assets` and summaries complete what the items leave out (the
     * coordinate reference), and it says whether the data is elevation ({@link CogSources.elevation}).
     */
    collection?: StacCollectionJson;
    /**
     * How the files are reached, when they need more than a signed URL: called by the reader before each request
     * to a file, it returns the credentials, headers and parameters for it, or `null` for none. Without it the
     * sources say `access: "none"`: the token of the catalog is not the token of the storage.
     */
    access?: (url: URL, kind: string) => HttpRequestOptions | null;
    /** Signers that are tried on each URL. Default: {@link "stac-finder"!DEFAULT_SIGNERS | DEFAULT_SIGNERS} (Planetary Computer). */
    signers?: AssetSigner[];
    /**
     * The reader rewrites URLs (its `rewriteUrl` option, a proxy): `http://` URLs are kept although the page is
     * `https://`. Default false: they are skipped, as a browser would block them.
     */
    rewritten?: boolean;
}

/**
 * What {@link cogSources} returns.
 *
 * @category Opening COGs
 */
export interface CogSources {
    /** The files, in the order of the items and their assets. Give them to the reader as they are. */
    sources: CogSource[];
    /** Where each source comes from: the item's id and the asset key, in the order of `sources`. */
    from: {
        /** The id of the item. */
        item: string;
        /** The key of the asset in that item. */
        key: string;
    }[];
    /** Every band a style can read, once each, in the order they are first met: for a band table or a style editor. */
    bands: {
        /** The band's name. */
        name: string;
        /** What it means, when the catalog says. */
        role?: string;
        /** Other names that find it. */
        aliases?: string[];
        /** A title for people. */
        title?: string;
        /** Whether one of its files is opened at once (not `lazy`). */
        open: boolean;
    }[];
    /** The periods of the sources, sorted; present when `per` was given. The reader shows the last one first. */
    periods?: string[];
    /** The coordinate reference the catalog states for the sources (`"EPSG:32633"`), when it states one. */
    reference?: string;
    /**
     * Present when the data looks like elevation: open it as terrain (`dataType: RasterDataType.ELEVATION` in
     * `ria-geotiff`) when that is right for the application. `reason` is the evidence, in English.
     */
    elevation?: {
        /** The evidence: `'its keywords include "DEM"'`. */
        reason: string;
    };
    /** Assets that were left out, and why. */
    skipped: {
        /** The id of the item. */
        item: string;
        /** The key of the asset. */
        key: string;
        /**
         * Why, as a code with its values: `"cog.no-such-asset"`, `"cog.other-reference"` (`reference`, `kept`), or
         * one of the access codes of `describeAsset` (`"access.no-http-url"`, `"access.requester-pays"`,
         * `"access.mixed-content"`).
         */
        reason: {
            /** The code. */
            code: string;
            /** The values that go with it. */
            params?: Record<string, unknown>;
        };
    }[];
}

/** Asset roles that mean class or mask values (STAC best-practice roles). */
const MASK_ROLES = /^(cloud|cloud-shadow|snow-ice|water-mask|land-water|data-mask|saturation|classification)$/i;
/**
 * Fallback for catalogs that declare nothing: asset keys of well-known class and quality bands. Sentinel-2's SCL,
 * for one, is described only as `roles: ["data"]` by Earth Search and INPE.
 */
const CATEGORICAL_KEYS = /^(scl|qa_pixel|qa_radsat|qa_aerosol|qa|fmask|lulc|landcover)$/i;

/**
 * Whether an asset holds classes or bit flags (to be resampled with nearest neighbour): the classification
 * extension or mask roles first, then the key.
 *
 * An asset is categorical when it (or one of its `bands` / `raster:bands`) declares `classification:classes` or
 * `classification:bitfields`, when one of its roles is `cloud`, `cloud-shadow`, `snow-ice`, `water-mask`,
 * `land-water`, `data-mask`, `saturation` or `classification`, or when its key is a well-known class or quality
 * band (`scl`, `qa_pixel`, `qa_radsat`, `qa_aerosol`, `qa`, `fmask`, `lulc`, `landcover`; case-insensitive).
 *
 * @param key The asset key in the item.
 * @param asset The asset.
 * @returns `true` for class or bit-flag data, `false` for continuous values.
 * @example
 * ```ts
 * const masks = Object.keys(item.assets).filter((key) => isCategoricalAsset(key, item.assets[key]));
 * ```
 *
 * @category Opening COGs
 */
export function isCategoricalAsset(key: string, asset: Partial<StacAssetJson>): boolean {
    if (asset["classification:classes"] !== undefined || asset["classification:bitfields"] !== undefined) return true;
    const bands = (asset.bands ?? asset["raster:bands"] ?? []) as Record<string, unknown>[];
    if (bands.some((b) => b["classification:classes"] !== undefined || b["classification:bitfields"] !== undefined)) return true;
    if ((asset.roles ?? []).some((r) => MASK_ROLES.test(r))) return true;
    return CATEGORICAL_KEYS.test(key);
}

const numbers = (v: unknown, n: number): number[] | undefined =>
    (Array.isArray(v) && v.length >= n && v.every((x) => typeof x === "number" && Number.isFinite(x)) ? v as number[] : undefined);

/** Where a file's data is and how large its pixels are, from the projection extension on the asset, else the item. */
function footprintOf(asset: StacAssetJson, item: StacItemJson): { extent?: [number, number, number, number]; resolution?: [number, number] } {
    for (const holder of [asset as Record<string, unknown>, (item.properties ?? {}) as Record<string, unknown>]) {
        const bbox = numbers(holder["proj:bbox"], 4);
        const transform = numbers(holder["proj:transform"], 6);
        const shape = numbers(holder["proj:shape"], 2);
        if (!bbox && !transform && !shape) continue;
        // A bbox of six numbers has heights in it: [minX, minY, minZ, maxX, maxY, maxZ].
        let extent: [number, number, number, number] | undefined = bbox ? (bbox.length >= 6 ? [bbox[0], bbox[1], bbox[3], bbox[4]] : [bbox[0], bbox[1], bbox[2], bbox[3]]) : undefined;
        let resolution: [number, number] | undefined;
        // An affine transform [a, b, c, d, e, f]: x = a * column + b * row + c, y = d * column + e * row + f.
        if (transform && transform[1] === 0 && transform[3] === 0 && transform[0] !== 0 && transform[4] !== 0) {
            resolution = [Math.abs(transform[0]), Math.abs(transform[4])];
            if (!extent && shape) {
                const [height, width] = shape;
                const x = [transform[2], transform[2] + transform[0] * width], y = [transform[5], transform[5] + transform[4] * height];
                extent = [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
            }
        } else if (extent && shape && shape[0] > 0 && shape[1] > 0) {
            resolution = [(extent[2] - extent[0]) / shape[1], (extent[3] - extent[1]) / shape[0]];
        }
        if (extent && !(extent[2] > extent[0] && extent[3] > extent[1])) extent = undefined;
        if (resolution && !(resolution[0] > 0 && resolution[1] > 0)) resolution = undefined;
        return {...(extent ? {extent} : {}), ...(resolution ? {resolution} : {})};
    }
    return {};
}

const drop = <T extends object>(o: T): T => {
    for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
    return o;
};

/**
 * The files of STAC items as sources for a Cloud Optimized GeoTIFF reader: every GeoTIFF data asset of every item,
 * with its bands named and described, ready for `GeoTiffTileSetModel.create({sources})` of `ria-geotiff`.
 *
 * - **Bands**: named by the asset key, with the role the catalog gives (`red`, `nir`) and aliases, by the rule of
 *   `nameBands`; title, unit, wavelength, data type, scale, offset and statistics where the catalog has them.
 * - **Mosaic or time series**: the same asset of several items is the same band in several files, which the
 *   reader shows as a mosaic. With `per`, each source says its period, and the reader shows one period at a time.
 * - **Only what is needed is opened**: the bands of `open` (true colour by default) of the first item of the
 *   period shown first are opened at once. Every other file is `lazy`: opened when a style first reads its bands
 *   and, when the catalog says where the file is (`proj:bbox`), when the map first shows that area.
 * - **Classes and masks** are resampled with nearest neighbour ({@link isCategoricalAsset}).
 * - **Access**: the URLs are unsigned; a source that needs signing names its signer (`sign`), and every source
 *   says `access: "none"` unless an `access` hook is given.
 * - **One coordinate reference**: when the items state different ones (two UTM zones), the sources of the most
 *   frequent one are kept and the others are listed in `skipped`.
 *
 * @param items The items, in the order of preference: where files of one band overlap, the first with data wins.
 * @param options Which assets, how they are named, grouped and opened ({@link CogSourcesOptions}). Default `{}`.
 * @returns The sources and what a user interface needs to know about them ({@link CogSources}).
 * @throws `StacFinderError` with code `"cog.no-items"` when `items` is empty, and `"cog.no-geotiff"` (params
 *   `held`: what the items hold instead) when no asset of the items is a GeoTIFF that can be read.
 * @example
 * ```ts
 * // A mosaic in true colour; NDVI later opens the nir files by itself.
 * const {sources} = cogSources(found.items);
 * const model = await GeoTiffTileSetModel.create({sources, signers: DEFAULT_SIGNERS});
 * await model.setStyle({render: {type: "pseudocolor", expression: "(nir - red) / (nir + red)", stretch: [-1, 1]}});
 *
 * // A time series by month, and terrain when the collection is elevation.
 * const series = cogSources(found.items, {per: "month", collection});
 * console.log(series.periods, series.elevation?.reason, series.skipped);
 * ```
 *
 * @category Opening COGs
 */
export function cogSources(items: StacItemJson[], options: CogSourcesOptions = {}): CogSources {
    if (!Array.isArray(items) || items.length === 0) {
        throw new StacFinderError("cogSources needs at least one item", [], {code: "cog.no-items"});
    }
    const signers = options.signers ?? DEFAULT_SIGNERS;
    const skipped: CogSources["skipped"] = [];
    interface Entry { source: CogSource; item: StacItemJson; key: string; named: NamedAsset[] }
    const entries: Entry[] = [];

    for (const given of items) {
        // Items trimmed by a search with `fields` may lack properties or assets.
        const item: StacItemJson = given.properties && given.assets ? given : {...given, properties: given.properties ?? {}, assets: given.assets ?? {}};
        const assets = item.assets;
        const wanted = (key: string) => options.assets === undefined
            ? isDataAsset(key, assets[key]) && isGeoTiffAsset(assets[key])
            : options.assets.some((k) => k === key || nameBands([{key, bands: []}], {itemId: item.id})[0].stableKey === k);
        const keys = Object.keys(assets).filter((k) => assets[k] && typeof assets[k].href === "string" && wanted(k));
        const named = nameBands(keys.map((key) => ({key, bands: assetBands(assets[key], item)})),
            {itemId: item.id, ...(options.names ? {names: options.names} : {}), ...(options.roles ? {roles: options.roles} : {})});
        for (const k of options.assets ?? []) {
            if (!keys.includes(k) && !named.some((a) => a.stableKey === k)) skipped.push({item: item.id, key: k, reason: {code: "cog.no-such-asset"}});
        }
        const period = options.per ? periodOf(item, options.per, solarLongitude(item)) : undefined;
        named.forEach((asset) => {
            const {key} = asset;
            const resolved = resolveAsset(item, key, signers);
            if (resolved.readable === "no" && !(options.rewritten && resolved.reasonCode?.code === "access.mixed-content")) {
                skipped.push({item: item.id, key, reason: resolved.reasonCode ?? {code: "access.unreadable"}});
                return;
            }
            const described = assetBands(assets[key], item);
            const title = typeof assets[key].title === "string" && assets[key].title ? assets[key].title : undefined;
            const bands = asset.bands.map((band, i): CogBand => {
                const d = described[i] ?? {};
                return drop({
                    name: band.name, band: i + 1, role: band.role, aliases: band.aliases.length ? band.aliases : undefined,
                    title: title && asset.bands.length > 1 ? `${title} (${d.name ?? i + 1})` : title,
                    unit: d.unit, wavelength: d.centerWavelength, dataType: d.dataType, scale: d.scale, offset: d.offset, statistics: d.statistics,
                });
            });
            const signer = (resolved.sign as { signer?: AssetSigner } | undefined)?.signer;
            const crs = assetCrs(assets[key], {item, key, ...(options.collection ? {collection: options.collection} : {})});
            const source: CogSource = drop({
                url: resolved.href, bands, period,
                nodata: described[0]?.nodata,
                resampling: options.resampling?.[key] ?? options.resampling?.[asset.stableKey] ?? (isCategoricalAsset(key, assets[key]) ? "nearest" as const : undefined),
                crsName: crs.code,
                ...footprintOf(assets[key], item),
                sign: resolved.sign ? signer?.id ?? resolved.sign : undefined,
                access: options.access ?? "none" as const,
            });
            entries.push({source, item, key, named});
        });
    }

    // One coordinate reference: the most frequent stated one stays.
    const counts = new Map<string, number>();
    for (const e of entries) if (e.source.crsName) counts.set(e.source.crsName, (counts.get(e.source.crsName) ?? 0) + 1);
    const reference = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    const kept = entries.filter((e) => {
        if (!reference || !e.source.crsName || e.source.crsName === reference) return true;
        skipped.push({item: e.item.id, key: e.key, reason: {code: "cog.other-reference", params: {reference: e.source.crsName, kept: reference}}});
        return false;
    });
    if (kept.length === 0) {
        // Say what the items do hold: usually zipped or vector downloads, or JPEG 2000, not GeoTIFF.
        const held = [...new Set(items.flatMap((i) => Object.entries(i.assets ?? {}).map(([k, a]) => `${k}${a?.type ? ` (${a.type})` : ""}`)))];
        throw new StacFinderError(`The items have no GeoTIFF asset that can be read${options.assets ? ` among ${options.assets.join(", ")}` : ""}`
            + (held.length ? `; they hold ${held.slice(0, 4).join(", ")}${held.length > 4 ? ` and ${held.length - 4} more` : ""}` : "; they hold no assets"),
        [], {code: "cog.no-geotiff", params: {held, skipped}});
    }

    // What is opened at once: the bands of `open`, in the first item of the period the reader shows first.
    const periods = options.per ? [...new Set(kept.map((e) => e.source.period!))].sort() : undefined;
    const shown = periods?.[periods.length - 1];
    const first = kept.find((e) => e.source.period === shown)!.item;
    const has = (named: NamedAsset[], name: string) => resolveBandName(name, named)?.name;
    const openNames = (e: Entry): Set<string> | "all" => {
        if (options.open === "all") return "all";
        const asked = (options.open ?? []).map((n) => has(e.named, n)).filter((n): n is string => !!n);
        if (asked.length) return new Set(asked);
        const rgb = ["red", "green", "blue"].map((n) => has(e.named, n));
        if (options.open === undefined && rgb.every((n) => n)) return new Set(rgb as string[]);
        return new Set([e.named.find((a) => kept.some((k) => k.item === e.item && k.key === a.key))?.bands[0]?.name ?? ""]);
    };
    const reads = (e: Entry) => { const open = openNames(e); return open === "all" || e.source.bands.some((b) => open.has(b.name)); };
    let eager = 0;
    for (const e of kept) {
        const inFirst = e.item === first && reads(e);
        // Other tiles of the period shown are opened by area when the catalog says where they are; without that,
        // they must be opened to know.
        const tile = e.item !== first && e.source.period === shown && reads(e) && !e.source.extent;
        if (inFirst || tile) eager++;
        else e.source.lazy = true;
    }
    if (eager === 0) delete kept.find((e) => e.item === first)!.source.lazy;

    const bands = new Map<string, CogSources["bands"][number]>();
    for (const e of kept) {
        for (const b of e.source.bands) {
            const known = bands.get(b.name);
            if (known) { known.open ||= !e.source.lazy; continue; }
            bands.set(b.name, drop({name: b.name, role: b.role, aliases: b.aliases, title: b.title, open: !e.source.lazy}));
        }
    }
    const hint = options.collection ? elevationHint(options.collection)
        : ((key) => (key ? `its items have an asset "${key}"` : null))(kept.map((e) => e.key).find((k) => /^(dem|dtm|dsm|elevation|height)$/i.test(k)));
    return {
        sources: kept.map((e) => e.source),
        from: kept.map((e) => ({item: e.item.id, key: e.key})),
        bands: [...bands.values()],
        ...(periods ? {periods} : {}),
        ...(reference ? {reference} : {}),
        ...(hint ? {elevation: {reason: hint}} : {}),
        skipped,
    };
}
