/**
 * Relative links and asset hrefs of STAC documents read from a URL (static catalogs write them relative to the
 * document), made absolute so that the documents can be used on their own.
 */
import type {StacLink} from "./json.js";

/**
 * Resolves the `links[].href` and `assets[*].href` (and their `alternate` hrefs) of a STAC document against the
 * URL it was read from, in place, and adds a `self` link when it has none (not to the features of a
 * FeatureCollection: their own URL is unknown). Hrefs that are already absolute are
 * kept; hrefs that cannot be resolved are left as they are.
 *
 * @internal
 *
 * @category STAC JSON
 */
export function absolutize<T>(doc: T, url: string, addSelf = true): T {
    if (!doc || typeof doc !== "object") return doc;
    const d = doc as { links?: StacLink[]; assets?: Record<string, { href?: string; alternate?: Record<string, { href?: string }> }>; features?: unknown[] };
    const resolve = (href: unknown) => {
        if (typeof href !== "string") return href;
        try {
            return new URL(href, url).toString();
        } catch {
            return href;
        }
    };
    if (Array.isArray(d.links)) {
        for (const link of d.links) if (link && typeof link === "object") link.href = resolve(link.href) as string;
        if (addSelf && !d.links.some((l) => l?.rel === "self")) d.links.push({rel: "self", href: url});
    } else if (addSelf && !Array.isArray(d.features)) {
        d.links = [{rel: "self", href: url}];
    }
    for (const asset of Object.values(d.assets ?? {})) {
        if (!asset || typeof asset !== "object") continue;
        asset.href = resolve(asset.href) as string;
        for (const alt of Object.values(asset.alternate ?? {})) if (alt && typeof alt === "object") alt.href = resolve(alt.href) as string;
    }
    if (Array.isArray(d.features)) for (const f of d.features) absolutize(f, url, false);
    return doc;
}

/**
 * The link of a relation that a client can read. Servers often publish several links with one relation and
 * different media types (the items of a collection as HTML and as GeoJSON, in that order): the first is not
 * always the one. Preferred: GeoJSON, then other JSON, then a link that states no type; a link to something else
 * (HTML) only when it is the only one.
 *
 * @internal
 */
export function pickLink(links: readonly StacLink[] | null | undefined, rel: string): StacLink | undefined {
    const candidates = (links ?? []).filter((l) => l && typeof l === "object" && l.rel === rel && typeof l.href === "string");
    const rank = (l: StacLink): number => {
        const type = typeof l.type === "string" ? l.type.toLowerCase().split(";")[0].trim() : "";
        if (type === "application/geo+json") return 0;
        if (type === "application/json" || type.endsWith("+json")) return 1;
        if (!type) return 2;
        return 3;
    };
    // The first of the best kind: the order of the document decides among equals.
    return candidates.reduce<StacLink | undefined>((best, l) => (best === undefined || rank(l) < rank(best) ? l : best), undefined);
}

/**
 * The absolute href of the link of a relation (see `pickLink`), resolved against `base` when it is relative.
 *
 * @internal
 *
 * @category STAC JSON
 */
export function linkHref(doc: { links?: StacLink[] } | null | undefined, rel: string, base?: string): string | undefined {
    const href = pickLink(doc?.links, rel)?.href;
    if (typeof href !== "string") return undefined;
    try {
        return new URL(href, base).toString();
    } catch {
        return undefined;
    }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Removes, in place, the parts of a STAC document that are not what STAC says they are, so that the rest can be
 * read without checks everywhere: `links` that is no array and links that are no objects with a string `href`;
 * `assets` and `item_assets` that are no objects, and their entries that are no objects (a server was seen with
 * strings there); `summaries` that is no object. The `features` of an item collection and the `collections` of a
 * collections page are cleaned the same way, and members that are no objects are dropped.
 *
 * Reading stays tolerant: nothing is rejected for it, the malformed part is simply not there.
 *
 * @internal
 *
 * @category STAC JSON
 */
export function tidyDocument<T>(doc: T): T {
    if (!isObject(doc)) return doc;
    const d = doc as Record<string, unknown>;
    if ("links" in d) {
        if (Array.isArray(d.links)) d.links = d.links.filter((l) => isObject(l) && typeof l.href === "string");
        else delete d.links;
    }
    for (const key of ["assets", "item_assets"]) {
        if (!(key in d)) continue;
        const map = d[key];
        if (!isObject(map)) { delete d[key]; continue; }
        for (const [k, v] of Object.entries(map)) if (!isObject(v)) delete map[k];
    }
    if ("summaries" in d && !isObject(d.summaries)) delete d.summaries;
    for (const key of ["features", "collections"]) {
        if (Array.isArray(d[key])) d[key] = (d[key] as unknown[]).filter(isObject).map(tidyDocument);
    }
    return doc;
}
