/**
 * What a collection's JSON says, read without a request: its extent, interval, data assets with their bands, and the queryables its
 * summaries give. Moved out of client.ts (1.2.1).
 */
import {assetBands, assetMediaType, isDataAsset} from "./bands.js";
import type {CollectionDescription, Queryable} from "./client-types.js";
import type {Bbox, StacCollectionJson} from "./json.js";
/**
 * The JSON Schema type a summary says. A list: `"number"`, `"string"` or `"boolean"` when all its values are, nothing
 * when it is empty or mixed. A range: the type of its minimum and maximum (a number, or a string for dates). A JSON
 * Schema: its own `type`, when it is one word. Never `"integer"` invented: `[2056]` cannot say.
 */
function summaryType(summary: unknown): Queryable["type"] {
    if (Array.isArray(summary)) {
        const kinds = new Set(summary.map((v) => typeof v));
        const [only] = kinds;
        return kinds.size === 1 && (only === "number" || only === "string" || only === "boolean") ? only : undefined;
    }
    if (!summary || typeof summary !== "object") return undefined;
    const o = summary as { type?: unknown; minimum?: unknown; maximum?: unknown };
    if (typeof o.type === "string") return o.type;
    const kinds = new Set([o.minimum, o.maximum].filter((v) => v !== undefined).map((v) => typeof v));
    const [only] = kinds;
    return kinds.size === 1 && (only === "number" || only === "string") ? only : undefined;
}

/** Queryables from a collection's summaries: ranges give minimum and maximum, lists give enum, and both give a type. */
export function summaryQueryables(d: CollectionDescription): Queryable[] {
    return Object.entries(d.summaries).map(([name, s]) => {
        const range = s && typeof s === "object" && !Array.isArray(s) ? s as { minimum?: number; maximum?: number } : undefined;
        const type = summaryType(s);
        return {name, ...(type ? {type} : {}), minimum: range?.minimum, maximum: range?.maximum, enum: Array.isArray(s) ? s : undefined, source: "summaries" as const};
    });
}

/**
 * A description of collection JSON, without requests (exported as `describeCollection` by `stac-finder/toolkit`).
 *
 * Takes the first bbox as the overall extent (3D boxes reduced to 2D), the first interval, and the data assets of
 * `item_assets` with their bands. `commonNames` maps each EO common name to the first asset that has it.
 *
 * @param c The collection JSON.
 * @returns The description.
 *
 * @category Client
 */
export function describe(c: StacCollectionJson): CollectionDescription {
    const bboxes = (c.extent?.spatial?.bbox ?? []).map((b) => (b.length >= 6 ? [b[0], b[1], b[3], b[4]] : b.slice(0, 4)) as Bbox);
    const interval = (c.extent?.temporal?.interval?.[0] ?? [null, null]) as [string | null, string | null];
    const assets = Object.entries(c.item_assets ?? {}).filter(([k, a]) => isDataAsset(k, a))
        .map(([key, a]) => ({key, mediaType: assetMediaType(a).mediaType, title: a.title as string | undefined, roles: (a.roles as string[] | undefined) ?? [],
            type: a.type as string | undefined, bands: assetBands(a)}));
    // Keyed by names from the server: a record without a prototype, so that no name can reach one.
    const commonNames: Record<string, string> = Object.create(null) as Record<string, string>;
    for (const a of assets) for (const b of a.bands) if (b.commonName && !commonNames[b.commonName]) commonNames[b.commonName] = a.key;
    const index = Object.entries((c as { assets?: Record<string, { href?: string; type?: string; roles?: string[] }> }).assets ?? {})
        .find(([key, a]) => typeof a?.href === "string" && (a.roles?.includes("collection-mirror") || /parquet/i.test(a.type ?? "") || key === "geoparquet-items"));
    return {
        id: c.id, title: c.title, description: c.description, license: c.license, keywords: c.keywords,
        bbox: bboxes[0], subBboxes: bboxes.slice(1), interval, summaries: c.summaries ?? {}, assets, commonNames,
        ...(index ? {itemIndex: {key: index[0], href: index[1].href!, ...(index[1].type ? {type: index[1].type} : {}), roles: index[1].roles ?? []}} : {}),
        raw: c,
    };
}
