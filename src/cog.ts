/**
 * `stac-finder/cog`: from the STAC items the user picked to the list of sources a Cloud Optimized GeoTIFF reader
 * opens. The result is plain data in the shape `GeoTiffTileSetModel.create(spec)` of `ria-geotiff` takes; this
 * module imports nothing from that package, and that package nothing from this one.
 *
 * ```ts
 * import {StacClient, DEFAULT_SIGNERS} from "stac-finder";
 * import {cogSources} from "stac-finder/cog";
 * import {GeoTiffTileSetModel} from "ria-geotiff";
 *
 * const found = await client.select({collection: "sentinel-2-l2a", area, datetime, pick: {coverage: "best"}});
 * const {spec} = cogSources(found.items);
 * const model = await GeoTiffTileSetModel.create(spec, {signers: DEFAULT_SIGNERS});
 * ```
 *
 * @module
 */
import {DEFAULT_SIGNERS, resolveAsset, type AssetSigner} from "./assets.js";
import {assetBands, isDataAsset, isGeoTiffAsset, type BandSummary} from "./bands.js";
import {elevationHint} from "./catalog.js";
import {assetCrs} from "./describe.js";
import {StacFinderError} from "./errors.js";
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
 * (`GeoTiffSource`); plain JSON. What is true of every source is not repeated here: it is in the spec's `defaults`
 * and `bandDescriptions` ({@link CogSpec}).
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
    /** The value that means "no data", of the file's first band. `"nan"` stands for NaN, which JSON cannot hold. */
    nodata?: number | "nan";
    /** `"nearest"` for classes and bit masks; absent for continuous values (the reader's default). */
    resampling?: "nearest" | "bilinear";
    /** The coordinate reference the catalog states for the file (`"EPSG:32633"`). */
    crsName?: string;
    /**
     * Open the file only when a style first reads one of its bands. The tiles of a mosaic are never lazy: a reader
     * needs every one of them to know what the mosaic covers.
     */
    lazy?: boolean;
    /**
     * Who signs the URL before it is read: the `id` of a signer (`"planetary-computer"`), to be found in the
     * `signers` the reader is given. A signer without an id is not named: give it to the reader, which asks every
     * signer whether a URL is its own.
     */
    sign?: string;
    /**
     * `"none"`: a URL found in a catalog, to which the application's credentials, headers and parameters are never
     * sent.
     */
    access?: "none";
}

/**
 * The list of files as a reader opens it: the first argument of `GeoTiffTileSetModel.create` of `ria-geotiff`
 * (its `SourcesSpec`), as plain JSON. Add what is the application's to say (`style`, `terrain: true`, `tileSize`)
 * and give it to the reader; or save it: with a `type` and a `version` added (ria-geotiff's `toManifest` adds
 * them) it is a manifest of that library.
 *
 * @category Opening COGs
 */
export interface CogSpec {
    /** The files, in the order of the items and their assets. */
    sources: CogSource[];
    /**
     * What is true of every source, said once: `access: "none"` (unless the application's credentials are meant
     * for the files), and the coordinate reference, the signer and the no-data value when all sources share them.
     */
    defaults?: {
        /** See {@link CogSource.access}. */
        access?: "none";
        /** See {@link CogSource.crsName}. */
        crsName?: string;
        /** See {@link CogSource.sign}. */
        sign?: string;
        /** See {@link CogSource.nodata}. */
        nodata?: number | "nan";
    };
    /** What each band name means (role, aliases, title, unit, scale, ...), said once for all the files that hold it. */
    bandDescriptions?: Record<string, Omit<CogBand, "name" | "band">>;
    /**
     * What the files are to each other: `"time"` when they are grouped by period (`per`) and there are several
     * periods, `"mosaic"` when several items give the same bands, `"bands"` when every band is in one file.
     */
    combine?: "bands" | "mosaic" | "time";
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
    /**
     * `false` does not give a band that has no role the one its centre wavelength says (Sentinel-2's red-edge bands, B8A
     * and B09, see `nameBands`). Default `true`; each role given is said in `notes`.
     */
    inferRoles?: boolean;
    /** Resampling per asset key, replacing the choice made from the catalog (nearest for classes and masks). */
    resampling?: Record<string, "nearest" | "bilinear">;
    /**
     * The bands to open at once, by name, alias or role; the others are `lazy`, opened when a style first reads
     * them. Default: `red`, `green` and `blue` when the items have all three, else the first band (said in `notes` as
     * `cog.opened-first-band` when there is more than one band). `"all"` opens every band.
     */
    open?: string[] | "all";
    /**
     * The collection of the items: its `item_assets` and summaries complete what the items leave out (the
     * coordinate reference), and it says whether the data is elevation ({@link CogSources.elevation}).
     */
    collection?: StacCollectionJson;
    /**
     * Whether the application's credentials, headers and parameters may go to the files. Default `"none"`: the
     * spec says `access: "none"` for every source, because the token of the catalog is not the token of the
     * storage. `"application"` leaves that out: the reader then sends its options to the files on the origins it
     * was given them for, or asks its own `access` hook per request (for storage with a token of its own).
     */
    access?: "none" | "application";
    /** Signers that are tried on each URL. Default: {@link "stac-finder"!DEFAULT_SIGNERS | DEFAULT_SIGNERS} (Planetary Computer). */
    signers?: readonly AssetSigner[];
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
    /** What to open: give it to the reader as it is, or with a style or `terrain: true` added. */
    spec: CogSpec;
    /** Where each source comes from: the item's id and the asset key, in the order of `spec.sources`. */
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
     * Present when the **collection** looks like elevation: a guess from its keywords, title, `item_assets` keys and the
     * first sentence of its description, never a fact about the selection. Open it as terrain
     * (`{...spec, terrain: true}` in `ria-geotiff`) only when that is right for the application, and only when
     * `bands.filter((b) => b.open).length === 1`: terrain is one band of heights, and a selection that opens several
     * bands (the polarizations of radar) is imagery whatever this says. See "Terrain or imagery" in
     * `docs/open-an-item.md`.
     */
    elevation?: {
        /** The evidence, in English, to show to a person: `'its keywords include "DEM"'`. Do not parse it. */
        reason: string;
    };
    /**
     * What the application may want to tell its user about the result, as codes with their values:
     * `"cog.dates-as-mosaic"` (`dates`): the items are of several dates and were not grouped by period (`per`), so
     * they are one mosaic in which, where they overlap, the first item with data hides the others;
     * `"cog.role-from-wavelength"` (`role`, `bands`): the catalog gave these bands no role and their centre wavelength did
     * (`inferRoles: false` turns it off); `"cog.role-left-out"` (`role`, `bands`): these bands have no role because the
     * one they would have had, a common name several of them declare or a role several competed for, would not name one band;
     * `"cog.opened-first-band"` (`band`, `bands`, `asked`?): the items have no red, green and blue (and nothing in `open` was found), so
     * only `band`, the first of `bands`, is opened at once and the others open when a style first reads them (`open: "all"`, or
     * the names in `open`, choose otherwise); `asked` lists the names of `open` that matched no band;
     * `"cog.role-stand-in"` (`role`, `from`, `bands`): no band had `role` (`nir`, `lwir`), so the band with the role `from`
     * (`nir08`, `lwir11`) stands in for it (a role in `roles` always wins).
     */
    notes: {
        /** The code. */
        code: string;
        /** The values that go with it. */
        params?: Record<string, unknown>;
    }[];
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

/** What a list of sources says more than once, said once: `defaults` and `bandDescriptions`. */
function saidOnce(sources: CogSource[]): Pick<CogSpec, "sources" | "defaults" | "bandDescriptions"> {
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const defaults: Record<string, unknown> = {};
    for (const key of ["access", "crsName", "sign", "nodata"] as const) {
        const first = sources[0][key];
        if (first !== undefined && sources.every((x) => same(x[key], first))) defaults[key] = first;
    }
    const details = new Map<string, { said: Omit<CogBand, "name" | "band">; same: boolean }>();
    for (const x of sources) {
        for (const b of x.bands) {
            const {name, band: _band, ...said} = b;
            const known = details.get(name);
            if (!known) details.set(name, {said, same: true});
            else if (!same(known.said, said)) known.same = false;
        }
    }
    // Keyed by band names, which come from the server's asset keys: a record without a prototype.
    const catalog = Object.create(null) as NonNullable<CogSpec["bandDescriptions"]>;
    for (const [name, d] of details) if (d.same && Object.keys(d.said).length) catalog[name] = d.said;
    const out = sources.map((x) => {
        const copy = {...x} as Record<string, unknown>;
        for (const key of Object.keys(defaults)) delete copy[key];
        copy.bands = x.bands.map((b) => (catalog[b.name] ? (b.band !== undefined ? {name: b.name, band: b.band} : {name: b.name}) : b));
        return copy as unknown as CogSource;
    });
    return {sources: out, ...(Object.keys(defaults).length ? {defaults: defaults as CogSpec["defaults"]} : {}),
        ...(Object.keys(catalog).length ? {bandDescriptions: catalog} : {})};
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

const drop = <T extends object>(o: T): T => {
    for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
    return o;
};

/**
 * The files of STAC items as sources for a Cloud Optimized GeoTIFF reader: every GeoTIFF data asset of every item,
 * with its bands named and described, ready for `GeoTiffTileSetModel.create(spec)` of `ria-geotiff`.
 *
 * - **Bands**: named by the asset key, with the role the catalog gives (`red`, `nir`) and aliases, by the rule of
 *   `nameBands`; title, unit, wavelength, data type, scale, offset and statistics where the catalog has them.
 * - **Mosaic or time series**: the same asset of several items is the same band in several files, which the
 *   reader shows as a mosaic. With `per`, each source says its period, and the reader shows one period at a time.
 * - **Only the bands needed are opened**: the bands of `open` (true colour by default) of every item of the period
 *   shown first are opened at once, so a mosaic is complete from the start. The files of the other bands and of
 *   the other periods are `lazy`: opened when a style first reads them.
 * - **Classes and masks** are resampled with nearest neighbour ({@link isCategoricalAsset}).
 * - **Access**: the URLs are unsigned; a source that needs signing names its signer (`sign`), and every source
 *   says `access: "none"` (once, in the spec's `defaults`) unless `access: "application"` is asked.
 * - **Said once**: what all sources share goes into the spec's `defaults`, and what a band name means into its
 *   `bandDescriptions`; a source then lists its band names.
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
 * const {spec} = cogSources(found.items);
 * const model = await GeoTiffTileSetModel.create(spec, {signers: DEFAULT_SIGNERS});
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
            {itemId: item.id, ...(options.names ? {names: options.names} : {}), ...(options.roles ? {roles: options.roles} : {}),
                ...(options.inferRoles === false ? {inferRoles: false} : {})});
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
                // NaN as JSON holds it: a spec that is saved keeps it.
                nodata: typeof described[0]?.nodata === "number" && Number.isNaN(described[0].nodata) ? "nan" as const : described[0]?.nodata,
                resampling: options.resampling?.[key] ?? options.resampling?.[asset.stableKey] ?? (isCategoricalAsset(key, assets[key]) ? "nearest" as const : undefined),
                crsName: crs.code,
                sign: resolved.sign ? signer?.id : undefined,
                access: options.access === "application" ? undefined : "none" as const,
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
    // Said when the one band opened was a choice of the library: no red, green and blue, and nothing asked for found.
    let fellBack: { band: string } | undefined;
    const openNames = (e: Entry): Set<string> | "all" => {
        if (options.open === "all") return "all";
        const asked = (options.open ?? []).map((n) => has(e.named, n)).filter((n): n is string => !!n);
        if (asked.length) return new Set(asked);
        const rgb = ["red", "green", "blue"].map((n) => has(e.named, n));
        if (options.open === undefined && rgb.every((n) => n)) return new Set(rgb as string[]);
        const band = e.named.find((a) => kept.some((k) => k.item === e.item && k.key === a.key))?.bands[0]?.name ?? "";
        if (e.item === first && !fellBack) fellBack = {band};
        return new Set([band]);
    };
    const reads = (e: Entry) => { const open = openNames(e); return open === "all" || e.source.bands.some((b) => open.has(b.name)); };
    let eager = 0;
    for (const e of kept) {
        const inFirst = e.item === first && reads(e);
        // The other tiles of the period shown are opened too: a mosaic is all of its tiles.
        const tile = e.item !== first && e.source.period === shown && reads(e);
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
    // Several dates as one mosaic: said, because where they overlap the first item hides the others.
    const notes: CogSources["notes"] = [];
    const dates = new Set(kept.map((e) => String(e.item.properties?.datetime ?? e.item.properties?.start_datetime ?? "").slice(0, 10)).filter(Boolean));
    if (!options.per && dates.size > 1) notes.push({code: "cog.dates-as-mosaic", params: {dates: dates.size}});
    // Roles given by wavelength, and roles left out: said once per role, with the bands (names are the same in every item).
    const fromWavelength = new Map<string, Set<string>>();
    const leftOut = new Map<string, Set<string>>();
    const standIn = new Map<string, { from: string; names: Set<string> }>();
    for (const e of kept) {
        for (const band of e.named.find((a) => a.key === e.key)?.bands ?? []) {
            if (band.roleFrom && band.role) (fromWavelength.get(band.role) ?? fromWavelength.set(band.role, new Set()).get(band.role)!).add(band.name);
            if (band.roleStandIn && band.role) (standIn.get(band.role) ?? standIn.set(band.role, {from: band.roleStandIn, names: new Set()}).get(band.role)!).names.add(band.name);
            if (band.roleLeftOut) (leftOut.get(band.roleLeftOut) ?? leftOut.set(band.roleLeftOut, new Set()).get(band.roleLeftOut)!).add(band.name);
        }
    }
    for (const [role, names] of fromWavelength) notes.push({code: "cog.role-from-wavelength", params: {role, bands: [...names]}});
    for (const [role, {from, names}] of standIn) notes.push({code: "cog.role-stand-in", params: {role, from, bands: [...names]}});
    for (const [role, names] of leftOut) notes.push({code: "cog.role-left-out", params: {role, bands: [...names]}});
    // Bands the catalog does not state: one band per file is assumed, so a file that holds several (an RGB image) is not described as such.
    // Said for the files opened at once only: the lazy ones are the user's to open, and many catalogs state no bands for their single-band
    // products (Sentinel-2's AOT, SCL, WVP), which would make the note noise.
    const unstated = kept.filter((e) => assetBands(e.item.assets![e.key], e.item).length === 0);
    const unstatedOpen = unstated.filter((e) => !e.source.lazy);
    if (unstatedOpen.length) notes.push({code: "cog.bands-not-stated", params: {count: unstatedOpen.length, example: unstatedOpen[0].key}});
    // Files of one item that state no bands and are named the same but for their resolution (swisstopo: `..._2_2056.tif`
    // and `..._0.1_2056.tif`, gsd 2 and 0.1): probably one image at several resolutions, which are read as one band each.
    // Different products at different resolutions (Sentinel-2's AOT, SCL and WVP) are named differently and never match.
    const gsdOf = (e: (typeof kept)[number]) => { const g = Number((e.item.assets![e.key] as Record<string, unknown>).gsd); return Number.isFinite(g) && g > 0 ? g : undefined; };
    const stemOf = (e: (typeof kept)[number], gsd: number) => e.key.replace(new RegExp(`(^|[^0-9.])${String(gsd).replace(/\./g, "\\.")}(?![0-9])`), "$1\u0000");
    const resolutions: { item: StacItemJson; stem: string; entries: typeof kept }[] = [];
    for (const e of unstated) {
        const gsd = gsdOf(e);
        if (gsd === undefined) continue;
        const stem = stemOf(e, gsd);
        if (!stem.includes("\u0000")) continue;   // the name does not carry the resolution
        const group = resolutions.find((r) => r.item === e.item && r.stem === stem);
        if (group) group.entries.push(e); else resolutions.push({item: e.item, stem, entries: [e]});
    }
    const several = resolutions.filter((r) => new Set(r.entries.map(gsdOf)).size > 1);
    if (several.length) {
        const [group] = several;
        notes.push({code: "cog.resolutions-of-one-image", params: {gsd: [...new Set(group.entries.map(gsdOf) as number[])].sort((x, y) => x - y), assets: group.entries.map((e) => e.key),
            items: new Set(several.map((r) => r.item)).size}});
    }
    // One band opened because the library had to choose: said with how many there are, and what was asked for, if anything.
    if (fellBack && bands.size > 1) {
        const asked = Array.isArray(options.open) ? options.open : [];
        notes.push({code: "cog.opened-first-band", params: {band: fellBack.band, bands: bands.size, ...(asked.length ? {asked} : {})}});
    }
    const sources = kept.map((e) => e.source);
    const names = sources.flatMap((x) => x.bands.map((b) => b.name));
    const combine = periods && periods.length > 1 ? "time" as const : periods ? undefined
        : new Set(names).size === names.length ? "bands" as const : "mosaic" as const;
    return {
        spec: {...saidOnce(sources), ...(combine ? {combine} : {})},
        notes,
        from: kept.map((e) => ({item: e.item.id, key: e.key})),
        bands: [...bands.values()],
        ...(periods ? {periods} : {}),
        ...(reference ? {reference} : {}),
        ...(hint ? {elevation: {reason: hint}} : {}),
        skipped,
    };
}
