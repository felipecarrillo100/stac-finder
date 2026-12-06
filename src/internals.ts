/**
 * What the modules of the library use of a client that is not for its users: its transport, its options as given,
 * and the few things a search, a crawl and a selection tell it. Kept beside the client, not on it, so that none of
 * it is part of the public API. Not exported from any entry.
 */
import type {ServerProfile} from "./capabilities.js";
import type {StacClientOptions} from "./client.js";
import type {StacItemJson} from "./json.js";
import type {Transport} from "./transport.js";

/** @internal */
export interface ClientInternals {
    /** Sends the client's requests. */
    transport: Transport;
    /** The options the client was connected with. */
    options: StacClientOptions;
    /** Records what was learnt about the server, and tells the profile's listeners when it is new. */
    learn(update: Partial<ServerProfile>): void;
    /** Notes the times of items that were read, for the time extent seen so far. */
    noteItems(items: readonly StacItemJson[]): void;
    /** Notes a document of a static catalog that could not be read. */
    noteCrawlProblem(url: string, error: unknown): void;
    /** The items endpoint of a collection, read from its `items` link (then kept for the plans of its searches). */
    itemsUrl(collection: string): Promise<string>;
    /** Notes that a listing was cut at a limit, for `StacClient.truncated`. */
    noteTruncated(what: "collections" | "items", limit: "maxDocuments" | "maxDepth" | "maxCollections", value: number): void;
    /** Where a crawl for the given collections starts. */
    staticRoots(collections: string[] | undefined): Promise<{ url: string; collection?: string }[]>;
}

const registry = new WeakMap<object, ClientInternals>();

/** Registers the internals of a client: called once, by its constructor. @internal */
export function setInternals(client: object, internals: ClientInternals): void {
    registry.set(client, internals);
}

/** The internals of a client. @internal */
export function internalsOf(client: object): ClientInternals {
    const internals = registry.get(client);
    if (!internals) throw new TypeError("Not a StacClient");
    return internals;
}
