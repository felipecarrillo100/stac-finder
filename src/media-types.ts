/**
 * What the data assets of a collection are, by media type: the work behind `StacClient.collectionMediaTypes` and
 * `collectionsMediaTypes`. Moved out of client.ts (1.2.5); the client keeps the methods, their documentation and the
 * cache that `reloadCollections()` clears.
 */
import {assetMediaType, isDataAsset} from "./bands.js";
import type {CollectionDescription, CollectionMediaTypes, MediaTypesProgress} from "./client-types.js";
import type {StacItemJson} from "./json.js";
import {stableAssetKey} from "./naming.js";

/** What reading the media types of a collection asks of the client. */
export interface MediaTypeSources {
    /** The collection described from its JSON (`item_assets` and all). */
    description(collection: string): Promise<CollectionDescription>;
    /** One item of the collection, or `null`. */
    sampleItem(collection: string): Promise<StacItemJson | null>;
    /** The first `count` items of a search of the collection. */
    sampleItems(collection: string, count: number): Promise<StacItemJson[]>;
}

type Entry = { key: string; mediaType: string | null; inferred: boolean };

/** Entries to media types, each with its keys once; entries without a media type are `untyped`. */
function group(entries: Entry[]): Pick<CollectionMediaTypes, "mediaTypes" | "untyped"> {
    const by = new Map<string, { keys: string[]; inferred: boolean }>();
    for (const e of entries) {
        if (e.mediaType === null) continue;
        const g = by.get(e.mediaType) ?? {keys: [], inferred: true};
        if (!g.keys.includes(e.key)) g.keys.push(e.key);
        g.inferred &&= e.inferred;
        by.set(e.mediaType, g);
    }
    return {mediaTypes: [...by].map(([mediaType, g]) => ({mediaType, keys: g.keys, inferred: g.inferred})),
        untyped: [...new Set(entries.filter((e) => e.mediaType === null).map((e) => e.key))]};
}

/**
 * The media types of one collection: from its `item_assets` when it declares them, else from `samples` items.
 *
 * @param collection The collection id.
 * @param samples How many items to read when there are no `item_assets` (1 reads one item, more run a search).
 * @param from What to ask of the client.
 */
export async function readMediaTypes(collection: string, samples: number, from: MediaTypeSources): Promise<CollectionMediaTypes> {
    const described = await from.description(collection);
    if (described.assets.length) {
        return {...group(described.assets.map((a) => ({key: a.key, mediaType: a.mediaType, inferred: false}))), source: "item_assets", items: 0};
    }
    const items = samples === 1
        ? [await from.sampleItem(collection)].filter((i): i is StacItemJson => !!i)
        : await from.sampleItems(collection, samples);
    if (!items.length) return {mediaTypes: [], untyped: [], source: "none", items: 0};
    // Keys are counted once per media type: per-tile keys (swisstopo) would otherwise count every tile.
    const entries = items.flatMap((item) => Object.entries(item.assets).filter(([k, a]) => isDataAsset(k, a))
        .map(([k, a]): Entry => ({key: stableAssetKey(k, item.id), ...assetMediaType(a)})));
    return {...group(entries), source: "sample-item", items: items.length, sampleItem: items[0].id};
}

/** What reading the media types of many collections takes: see `StacClient.collectionsMediaTypes`. */
export interface ManyMediaTypesOptions {
    concurrency?: number;
    signal?: AbortSignal;
    onResult?: (collection: string, mediaTypes: CollectionMediaTypes | null, error?: unknown) => void;
    onProgress?: (progress: MediaTypesProgress) => void;
}

/**
 * Many collections, a few at a time, in the order given; none is started after an abort, and what was read is
 * returned. A collection that cannot be read gives `null`, with the error passed to `onResult`.
 *
 * @param collections The collection ids (repeats are read once).
 * @param options `concurrency` (default 4, at most 16), `signal`, `onResult` and `onProgress`.
 * @param read Reads one collection (the client's cached `collectionMediaTypes`).
 */
export async function readManyMediaTypes(collections: string[], options: ManyMediaTypesOptions,
                                         read: (collection: string) => Promise<CollectionMediaTypes>): Promise<Map<string, CollectionMediaTypes | null>> {
    const ids = [...new Set(collections)];
    const concurrency = Math.max(1, Math.min(16, Math.floor(options.concurrency ?? 4)));
    const results = new Map<string, CollectionMediaTypes | null>();
    const progress: MediaTypesProgress = {total: ids.length, done: 0, failed: 0};
    let next = 0;
    const worker = async () => {
        while (next < ids.length && !options.signal?.aborted) {
            const id = ids[next++];
            let value: CollectionMediaTypes | null = null, error: unknown;
            try { value = await read(id); } catch (e) { error = e; }
            results.set(id, value);
            progress.done++;
            if (value === null) progress.failed++;
            try { options.onResult?.(id, value, error); options.onProgress?.({...progress}); } catch (e) { console.error("collectionsMediaTypes listener failed", e); }
        }
    };
    await Promise.all(Array.from({length: Math.min(concurrency, ids.length)}, worker));
    return results;
}
