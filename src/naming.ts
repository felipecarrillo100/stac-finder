/**
 * How the bands of STAC assets are named and what they mean: one rule, used by `cogSources` (`stac-finder/cog`)
 * and by anything that lists a collection's bands.
 *
 * A band has three things, each said once:
 * - a **name**: its identity, taken from the asset key (`B04` on Planetary Computer, `red` on Earth Search). It
 *   depends on that asset alone, never on which other assets are listed. Per-tile keys first lose the item's id
 *   ({@link stableAssetKey}), so the tiles of a mosaic share their names.
 * - a **role**: what it means, the EO common name (`red`, `nir`, `swir16`). At most one band of a list has a role,
 *   so a style written with roles (`(nir - red) / (nir + red)`) finds one band on every catalog.
 * - **aliases**: other names that find it, such as the band's own name in the catalog (`B04` for Earth Search's
 *   `red`, `OLI_B4` for Landsat's).
 *
 * Evidence: the band naming spike (`spikes/BAND-NAMING.md`), on nine real collections: styles written by meaning
 * are the portable ones, and keys are the stable ones.
 */
import type {BandDescriptor} from "./bands.js";

/**
 * Where a band name comes from:
 * - `"key"`: the asset key;
 * - `"key-without-item-id"`: the asset key without the item's id (per-tile keys);
 * - `"band-name"`: `{key}_{name}`, a band of a multiband asset that has a name;
 * - `"band-index"`: `{key}_b{n}`, a band of a multiband asset without a name;
 * - `"given"`: the application gave it (`names`).
 *
 * @category Assets and bands
 */
export type BandNameSource = "key" | "key-without-item-id" | "band-name" | "band-index" | "given";

/** One named band. @category Assets and bands */
export interface NamedBand {
    /** The band name (a valid identifier): its identity. */
    name: string;
    /** Where the name comes from. */
    source: BandNameSource;
    /** What the band means (`"red"`, `"nir"`): its EO common name, when it is the one band of the list with it. */
    role?: string;
    /** Other names that find this band: its band name in the catalog and its common name, as identifiers. */
    aliases: string[];
    /** `"wavelength"` when the catalog gave the band no role and its centre wavelength did (see {@link nameBands}). Since 1.1.0. */
    roleFrom?: "wavelength";
    /**
     * The role this band would have had but was left out, so that no role is shared: its EO common name when several
     * single-band assets declare it (Sentinel-2's `rededge`), or the role several bands competed for by wavelength.
     * Absent when the band has a role. Since 1.1.0.
     */
    roleLeftOut?: string;
    /**
     * The common name this band stands in for the role of: `"nir08"` for a band with the role `nir`, `"lwir11"` for `lwir`, when no band
     * of the list has that role itself (Landsat, Maxar). Absent when the role is the band's own. A role in `roles` always wins. Since 1.2.0.
     */
    roleStandIn?: string;
}

/** The named bands of one asset. @category Assets and bands */
export interface NamedAsset {
    /** The asset key, as in the item. */
    key: string;
    /** The key without the item's id (the same as `key` when it does not start with it). */
    stableKey: string;
    /** One entry per band of the asset (one for a single-band or undescribed asset). */
    bands: NamedBand[];
}

/**
 * A name made a valid band identifier: other characters become `_`, a leading digit gets a `_` prefix.
 *
 * @param s Any text.
 * @returns An identifier (`[A-Za-z_][A-Za-z0-9_]*`).
 *
 * @category Assets and bands
 */
export const bandIdentifier = (s: string): string => {
    const name = s.replace(/[^A-Za-z0-9_]/g, "_");
    return /^[A-Za-z_]/.test(name) ? name : `_${name}`;
};

/**
 * An asset key without the item's id: `swissalti3d_2019_2598-1198_0.5_2056_5728.tif` of item
 * `swissalti3d_2019_2598-1198` is `0.5_2056_5728.tif`. Separators after the id (`_`, `-`, `.`) go too. A key that
 * does not start with the id, or is only the id, is returned as it is.
 *
 * @param key The asset key.
 * @param itemId The item's id. Optional: without it the key is returned.
 * @returns The stable key.
 *
 * @category Assets and bands
 */
export function stableAssetKey(key: string, itemId?: string): string {
    if (!itemId || !key.startsWith(itemId)) return key;
    const rest = key.slice(itemId.length).replace(/^[_\-.\s]+/, "");
    return rest || key;
}

/** Common names that stand in for a role when no band has the role itself: Landsat has `nir08`, no `nir`. */
const STAND_INS: Record<string, string> = {nir08: "nir", lwir11: "lwir"};

/**
 * The roles a band with none gets from its centre wavelength (micrometres): Sentinel-2's three red-edge bands, B8A and
 * B09, as catalogs declare them (HLS gives only the wavelength; Planetary Computer and Earth Search give the three
 * red-edge bands one shared common name). `common` is the one common name a band may declare and still get the role.
 * To cover another band, add a row.
 */
const WAVELENGTH_ROLES: { role: string; wavelength: number; common?: string }[] = [
    {role: "rededge071", wavelength: 0.704, common: "rededge"},
    {role: "rededge075", wavelength: 0.740, common: "rededge"},
    {role: "rededge078", wavelength: 0.783, common: "rededge"},
    {role: "nir08", wavelength: 0.865},
    {role: "nir09", wavelength: 0.945},
];

/**
 * How far a band's centre wavelength may be from a row of {@link WAVELENGTH_ROLES} to get its role: 5 nm. Sentinel-2A
 * and B centre their bands within about 3 nm of these values, and the nearest other row is 23 nm away.
 */
const WAVELENGTH_TOLERANCE = 0.005;

/**
 * The bands of a list of assets, with their names, roles and aliases.
 *
 * **Names** (identity, from the asset alone):
 * - a single-band (or undescribed) asset: its stable key ({@link stableAssetKey}, when `itemId` is given), else
 *   its key when two stable keys collide;
 * - a band of a multiband asset: `{stable key}_{band name}`, else `{stable key}_b{n}` (1-based);
 * - or the name the application gives in `names`. Every name is made a valid identifier. A list of names (or of
 *   roles) for an asset the catalog does not describe says how many bands it holds.
 *
 * **Roles** (meaning, at most one band each): the EO common name of the band, or the role the application gives
 * in `roles`. Single-band assets claim first: Planetary Computer's `B04` is `red`, not the first band of its
 * 3-band `visual`. A common name that several single-band assets share is nobody's role (Sentinel-2's three
 * `rededge`): it would mean a different band on each catalog; the wavelength rule below gives them theirs. `nir08` and `lwir11` stand in for `nir` and `lwir`
 * when no band has those (Landsat). A role that is another band's name is not given: the name wins.
 *
 * A band that still has no role gets one from its centre wavelength, when it is within 5 nm of Sentinel-2's red-edge bands
 * (`rededge071` 0.704 µm, `rededge075` 0.740, `rededge078` 0.783), B8A (`nir08` 0.865) or B09 (`nir09` 0.945) and its
 * common name is none (HLS) or the shared `rededge` (Planetary Computer, Earth Search); `roleFrom` says so. Two bands
 * for one role get neither; a band the application refused gets none; `inferRoles: false` turns this off. A band
 * left without the role its shared common name would give says so in `roleLeftOut`.
 *
 * **Aliases**: the band's own name in the catalog (`B04`, `OLI_B4`) and its common name when that is not its role
 * (`nir08` for a band whose role is `nir`), unless a band has that name or role, another band claimed it first
 * (fewer-band assets first, then list order), or several bands share that common name.
 *
 * @param assets The assets, in order, with their bands (from `assetBands`).
 * @param options `itemId`: the item's id, for stable keys. `names`: band names per asset key (the key as in the
 *   item, or the stable key), one for a single-band asset or a list in band order. `roles`: roles per asset key in
 *   the same way; `null` in a list (or `""`) gives a band no role. `inferRoles`: `false` does not give roles from
 *   centre wavelengths (default `true`, since 1.1.0).
 * @returns One entry per asset, in the order of `assets`.
 * @example
 * ```ts
 * const named = nameBands(Object.entries(item.assets).map(([key, a]) => ({key, bands: assetBands(a, item)})), {itemId: item.id});
 * // Planetary Computer: [{key: "B04", stableKey: "B04", bands: [{name: "B04", source: "key", role: "red", aliases: []}]}, ...]
 * // Earth Search:       [{key: "red", stableKey: "red", bands: [{name: "red", source: "key", role: "red", aliases: ["B04"]}]}, ...]
 * ```
 *
 * @category Assets and bands
 */
export function nameBands(assets: { key: string; bands: BandDescriptor[] }[], options: {
    itemId?: string;
    names?: Record<string, string | string[]>;
    roles?: Record<string, string | (string | null)[]>;
    inferRoles?: boolean;
} = {}): NamedAsset[] {
    const givenFor = <T>(map: Record<string, T> | undefined, a: { key: string; stableKey: string }): T | undefined => map?.[a.key] ?? map?.[a.stableKey];
    const length = (given: unknown) => (Array.isArray(given) ? given.length : 0);
    // As many bands as the catalog describes, or as the application names: a list of names says what an undescribed file holds.
    const list = assets.map((a) => ({...a, stableKey: stableAssetKey(a.key, options.itemId)}))
        .map((a) => ({...a, count: Math.max(1, a.bands.length, length(givenFor(options.names, a)), length(givenFor(options.roles, a)))}));
    const at = <T>(given: T | T[] | undefined, i: number): T | undefined => (Array.isArray(given) ? given[i] : i === 0 ? given : undefined);

    // Names: single-band assets first, so that a multiband band never takes the key of an asset.
    const named = new Map<string, NamedBand[]>();
    const taken = new Set<string>();
    const order = [...list].sort((x, y) => x.count - y.count);
    for (const a of order) {
        const given = givenFor(options.names, a);
        const bands = Array.from({length: a.count}, (_, i): NamedBand => {
            const own = at(given, i);
            if (own) return {name: bandIdentifier(own), source: "given", aliases: []};
            const base = (key: string) => (a.count === 1 ? key : a.bands[i]?.name ? `${key}_${a.bands[i].name}` : `${key}_b${i + 1}`);
            let name = bandIdentifier(base(a.stableKey));
            let source: BandNameSource = a.count > 1 ? (a.bands[i]?.name ? "band-name" : "band-index") : a.stableKey !== a.key ? "key-without-item-id" : "key";
            if (taken.has(name) && a.stableKey !== a.key) { name = bandIdentifier(base(a.key)); if (a.count === 1) source = "key"; }
            return {name, source, aliases: []};
        });
        bands.forEach((b) => taken.add(b.name));
        named.set(a.key, bands);
    }

    // Roles: given ones first, then the catalog's, single-band assets before multiband ones.
    const roles = new Set<string>();
    const claim = (band: NamedBand, role: string | undefined): void => {
        if (!role || band.role || roles.has(role) || (taken.has(role) && band.name !== role)) return;
        band.role = role;
        roles.add(role);
    };
    const refused = new Set<NamedBand>();
    for (const a of order) {
        const given = givenFor(options.roles, a);
        if (given === undefined) continue;
        named.get(a.key)!.forEach((band, i) => {
            const own = at<string | null>(given, i);
            if (own === null || own === "") refused.add(band);
            else if (own) claim(band, bandIdentifier(own));
        });
    }
    const commonOf = (a: typeof list[number], i: number) => (a.bands[i]?.commonName ? bandIdentifier(a.bands[i].commonName!) : undefined);
    const singles = new Map<string, number>();
    for (const a of list) { const c = a.count === 1 ? commonOf(a, 0) : undefined; if (c) singles.set(c, (singles.get(c) ?? 0) + 1); }
    for (const a of order) {
        named.get(a.key)!.forEach((band, i) => {
            const c = commonOf(a, i);
            if (!c || refused.has(band)) return;
            // Several single-band assets with one common name: nobody's role, also not a multiband band's.
            if ((singles.get(c) ?? 0) > 1) return;
            claim(band, c);
        });
    }
    const all = order.flatMap((a) => named.get(a.key)!);
    const standIns = new Map<NamedBand, string>();
    for (const [from, to] of Object.entries(STAND_INS)) {
        const band = all.find((b) => b.role === from);
        if (!band || roles.has(to) || taken.has(to)) continue;
        roles.delete(from);
        roles.add(to);
        band.role = to;
        band.roleStandIn = from;
        standIns.set(band, from);
    }

    // Roles from the centre wavelength, for the bands that have none: the wavelength is the catalog's own, a role is not guessed.
    const competing = new Map<string, NamedBand[]>();
    if (options.inferRoles !== false) {
        for (const a of order) {
            named.get(a.key)!.forEach((band, i) => {
                const wavelength = a.bands[i]?.centerWavelength;
                if (band.role || refused.has(band) || wavelength === undefined) return;
                const row = WAVELENGTH_ROLES.find((r) => Math.abs(wavelength - r.wavelength) <= WAVELENGTH_TOLERANCE);
                const common = commonOf(a, i);
                if (!row || (common && common !== row.common && common !== row.role)) return;
                competing.set(row.role, [...(competing.get(row.role) ?? []), band]);
            });
        }
        for (const [role, bands] of competing) {
            if (bands.length !== 1) continue;
            claim(bands[0], role);
            if (bands[0].role === role) bands[0].roleFrom = "wavelength";
        }
    }
    // Said, not silent: a band left without the role it would have had.
    for (const a of order) {
        named.get(a.key)!.forEach((band, i) => {
            if (band.role || refused.has(band)) return;
            const common = commonOf(a, i);
            const contested = [...competing].find(([, bands]) => bands.length > 1 && bands.includes(band));
            if (contested) band.roleLeftOut = contested[0];
            else if (common && (singles.get(common) ?? 0) > 1) band.roleLeftOut = common;
        });
    }

    // Aliases: other names a style may use for the band.
    const shared = new Map<string, number>();
    for (const a of list) for (let i = 0; i < a.count; i++) { const c = commonOf(a, i); if (c) shared.set(c, (shared.get(c) ?? 0) + 1); }
    const claimed = new Set<string>();
    for (const a of order) {
        named.get(a.key)!.forEach((band, i) => {
            const b = a.bands[i] ?? {};
            const common = commonOf(a, i);
            const candidates = [b.name ? bandIdentifier(b.name) : undefined, standIns.get(band), common && (shared.get(common) ?? 0) === 1 ? common : undefined];
            for (const alias of candidates) {
                if (!alias || alias === band.name || alias === band.role || taken.has(alias) || roles.has(alias) || claimed.has(alias)) continue;
                claimed.add(alias);
                band.aliases.push(alias);
            }
        });
    }
    return list.map((a) => ({key: a.key, stableKey: a.stableKey, bands: named.get(a.key)!}));
}

/** A band found by {@link resolveBandName}. @category Assets and bands */
export interface ResolvedBandName {
    /** The band's name. */
    name: string;
    /** How it was found, when not by its name: through an alias, or by its role. */
    via?: "alias" | "role";
}

/**
 * Finds a band by a name a style uses: the band of that name, else the band that has it as an alias, else the
 * band with that role. The order a ria-geotiff model uses.
 *
 * @param name The name in the style (`red`, `B04`, `OLI_B4`).
 * @param named The named bands, from {@link nameBands}.
 * @returns The band's name and, when it was not found by its name, `via`. Undefined when no band answers to it.
 * @example
 * ```ts
 * const assets = Object.entries(item.assets).map(([key, asset]) => ({key, bands: assetBands(asset, item)}));
 * const named = nameBands(assets, {itemId: item.id});
 * resolveBandName("red", named);  // Planetary Computer: {name: "B04", via: "role"}; Earth Search: {name: "red"}
 * resolveBandName("B04", named);  // Planetary Computer: {name: "B04"}; Earth Search: {name: "red", via: "alias"}
 * ```
 *
 * @category Assets and bands
 */
export function resolveBandName(name: string, named: NamedAsset[]): ResolvedBandName | undefined {
    const bands = named.flatMap((a) => a.bands);
    if (bands.some((b) => b.name === name)) return {name};
    const alias = bands.find((b) => b.aliases.includes(name));
    if (alias) return {name: alias.name, via: "alias"};
    const role = bands.find((b) => b.role === name);
    return role ? {name: role.name, via: "role"} : undefined;
}
