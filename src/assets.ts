/**
 * From STAC assets to readable URLs: https hrefs or https alternates, signing (Planetary Computer SAS tokens or
 * your own), and a verdict on whether a browser can read the asset at all.
 */
import {assetBands, type BandDescriptor} from "./bands.js";
import type {StacAssetJson, StacItemJson} from "./json.js";
import {StacFinderError} from "./errors.js";

/** Signs asset URLs that need it (tokens), for one provider.
 *
 * @category Assets and bands */
export interface AssetSigner {
    /** Identifier of a well-known signer, written to manifests (`"planetary-computer"`). Optional. */
    id?: string;
    /**
     * Whether this signer handles a URL.
     *
     * @param url An https asset URL.
     * @param item The STAC item the URL comes from, when known (asset URLs); undefined for plain input URLs.
     * @returns True when {@link AssetSigner.sign} should be used for the URL.
     */
    matches(url: string, item?: StacItemJson): boolean;
    /**
     * Whether this signer may sign a URL when a source names it by its `id` (as the sources of `cogSources` do, and
     * a manifest). A reader of the sources (ria-geotiff) asks this before it lets a named signer sign: a list of
     * sources from elsewhere must not be able to send a signer to a host it does not sign for. Optional; without
     * it `matches(url)` is asked.
     *
     * @param url The URL of a source that names this signer.
     * @returns True when the signer signs URLs like this one.
     */
    signs?(url: string): boolean;
    /**
     * Signs a URL, for example by appending a token. A model calls it once when it opens the input, and again
     * when a read fails (it then reopens the file with the new URL and retries the read once). It is not called
     * for every range request, so tokens must stay valid for a while; return a cached token while it is valid.
     *
     * @param url An asset URL for which `matches` returned true.
     * @param options `signal`: gives up the signing (a token request under way is aborted). Optional: a caller
     *   that has none passes nothing.
     * @returns A promise of the signed URL.
     */
    sign(url: string, options?: { signal?: AbortSignal }): Promise<string>;
}

/** The result of {@link resolveAsset}: which URL to read for an asset, and whether a browser can read it.
 *
 * @category Assets and bands */
export interface ResolvedAsset {
    /** The asset key in the item's `assets`. */
    key: string;
    /**
     * URL to read: the first https URL, else the first http URL (signing happens through `sign` so expiring
     * tokens can be renewed).
     */
    href: string;
    /**
     * What to expect: `"yes"` readable as is, `"signed"` readable after `sign`, `"needs-auth"` the item declares an
     * authentication scheme no signer handles, `"no"` no http(s) URL (for example s3:// only, or requester-pays
     * storage), or only an `http://` URL on a page served over https (browsers block it as mixed content). For
     * `"no"` without any http(s) URL, `href` is the original href.
     */
    readable: "yes" | "signed" | "needs-auth" | "no";
    /** Why the asset is `"no"` or `"needs-auth"`, in English: `"mixed content"` for an http URL on an https page. */
    reason?: string;
    /**
     * The same as a stable code, for a translated text: `"access.requester-pays"`, `"access.no-http-url"` (params
     * `scheme`), `"access.mixed-content"` or `"access.authentication-required"` (params `refs`).
     */
    reasonCode?: {
        /** The code. */
        code: string;
        /** The values that go with it, by name. */
        params?: Record<string, unknown>;
    };
    /** Signs `href` (or a URL derived from it) before a request; present when `readable` is `"signed"`. */
    sign?: (url: string) => Promise<string>;
    /** The asset's bands, from STAC 1.1 `bands`, `eo:bands` and `raster:bands`. */
    bands: BandDescriptor[];
}

/**
 * Whether a URL is an Azure blob URL without a SAS token, the kind of URL Planetary Computer items point to.
 *
 * Every Azure storage account has such URLs, so this alone does not mean the URL belongs to the Planetary Computer:
 * {@link planetaryComputerSigner} also requires the item to come from the Planetary Computer.
 *
 * @param url Any URL.
 * @returns True for `https://{account}.blob.core.windows.net/...` URLs that have no `sig` query parameter.
 *
 * @category Assets and bands
 */
export function isPlanetaryComputerUrl(url: string): boolean {
    return /^https:\/\/[a-z0-9]+\.blob\.core\.windows\.net\//.test(url) && !/[?&]sig=/.test(url);
}

/**
 * Whether a STAC item comes from the Microsoft Planetary Computer: one of its links points to
 * `planetarycomputer.microsoft.com`, or it has `msft:` properties.
 *
 * @param item The STAC item.
 * @returns True for Planetary Computer items.
 *
 * @category Assets and bands
 */
export function isPlanetaryComputerItem(item: StacItemJson): boolean {
    return (item.links ?? []).some((l) => /^https:\/\/planetarycomputer(-test)?\.microsoft\.com\//.test(l.href))
        || Object.keys(item.properties ?? {}).some((k) => k.startsWith("msft:"));
}

/**
 * Signs Planetary Computer blob URLs with an anonymous SAS token, cached per storage account and container and
 * renewed 5 minutes before it expires (tokens last about 45 minutes).
 *
 * The result is both a function (`sign(url)`) and an {@link AssetSigner} (`id`, `matches`, `sign`), so it can be
 * passed wherever either is expected. As a signer it matches Azure blob URLs without a token of items that come
 * from the Planetary Computer ({@link isPlanetaryComputerItem}); without an item (plain input URLs) it matches
 * nothing: pass it as the input's `sign` for such URLs. Named by its id (`sign: "planetary-computer"`), it signs
 * Azure blob URLs and no other (`signs`): the token it adds is the Planetary Computer's anonymous one for that
 * storage account and container, so nothing of the application's goes anywhere. Signing removes any existing SAS parameters from the URL before appending the new
 * token. URLs that are not Azure blob URLs are returned unchanged. Each signer keeps its own tokens.
 *
 * @param options `endpoint`: the base URL of the SAS token service, to which `/{account}/{container}` is appended
 *   (default `"https://planetarycomputer.microsoft.com/api/sas/v1/token"`); `fetch`: the fetch to ask it with
 *   (a proxy, a test), default the global one.
 * @returns A signer; calling it returns a promise of the signed URL. That promise rejects with an `Error` when the
 *   token request fails (non-2xx response) and with the fetch error on network failure.
 * @example
 * ```ts
 * const assetHref = "https://example.blob.core.windows.net/container/scene.tif"; // an asset href from a STAC item
 * const signer = planetaryComputerSigner();
 * const signedUrl = await signer(assetHref);
 * ```
 *
 * @category Assets and bands
 */
export function planetaryComputerSigner(options: {
    /** Base URL of the SAS token service. */
    endpoint?: string;
    /** The fetch that asks for tokens. Default: the global fetch, looked up at each request. */
    fetch?: typeof fetch;
} = {}): AssetSigner & ((url: string, options?: { signal?: AbortSignal }) => Promise<string>) {
    if (typeof options === "string") throw new RangeError("planetaryComputerSigner takes options: planetaryComputerSigner({endpoint})");
    const endpoint = options.endpoint ?? "https://planetarycomputer.microsoft.com/api/sas/v1/token";
    // The tokens of this signer, per storage account and container.
    const tokens = new Map<string, Promise<{ token: string; expiry: number }>>();
    const sign = async (url: string, request: { signal?: AbortSignal } = {}): Promise<string> => {
        const match = /^https:\/\/([a-z0-9]+)\.blob\.core\.windows\.net\/([^/?]+)/.exec(url);
        if (!match) return url;
        const [, account, container] = match;
        const key = `${endpoint}/${account}/${container}`;
        let pending = tokens.get(key);
        const current = pending ? await pending.catch(() => null) : null;
        if (!current || current.expiry - Date.now() < 5 * 60 * 1000) {
            pending = (async () => {
                const response = await (options.fetch ?? fetch)(`${endpoint}/${account}/${container}`, {signal: request.signal});
                if (!response.ok) throw new Error(`Planetary Computer token request failed: HTTP ${response.status}`);
                const body = await response.json() as { token: string; "msft:expiry"?: string };
                const expiry = body["msft:expiry"] ? Date.parse(body["msft:expiry"]) : Date.now() + 30 * 60 * 1000;
                return {token: body.token, expiry};
            })();
            tokens.set(key, pending);
            // A failed or aborted request is not kept: the next call asks again.
            const mine = pending;
            mine.catch(() => { if (tokens.get(key) === mine) tokens.delete(key); });
        }
        const {token} = await pending!;
        const base = url.replace(/[?&](st|se|sp|sv|sr|skoid|sktid|skt|ske|sks|skv|sig)=[^&]*/g, "");
        return `${base}${base.includes("?") ? "&" : "?"}${token}`;
    };
    const matches = (url: string, item?: StacItemJson) => isPlanetaryComputerUrl(url) && item !== undefined && isPlanetaryComputerItem(item);
    // Asked by name: any Azure blob URL (signed or not: an expired token is replaced), and nothing else.
    const signs = (url: string) => /^https:\/\/[a-z0-9]+\.blob\.core\.windows\.net\//.test(url);
    return Object.assign(sign, {id: "planetary-computer", matches, signs, sign});
}

/**
 * The default signers: Planetary Computer. Used by {@link resolveAsset} when no signers are given; a library that
 * reads assets can take the same list. The list cannot be changed: for other signers, pass a list of your own
 * (`[...DEFAULT_SIGNERS, mine]`).
 *
 * @category Assets and bands
 */
export const DEFAULT_SIGNERS: readonly AssetSigner[] = Object.freeze([planetaryComputerSigner()]);

/**
 * Whether an asset lives on requester-pays storage: the storage extension v2 (`storage:refs` naming schemes of the
 * item's `storage:schemes` with `requester_pays: true`), v1 (`storage:requester_pays`), or a scheme reference that
 * says "requester" when its scheme is not in the item (declared on the collection).
 */
function requesterPays(asset: StacAssetJson, item: StacItemJson): boolean {
    if (asset["storage:requester_pays"] === true) return true;
    const refs = asset["storage:refs"];
    const schemes = item.properties["storage:schemes"] as Record<string, { requester_pays?: boolean }> | undefined;
    if (Array.isArray(refs) && schemes && typeof schemes === "object") {
        return refs.some((r) => typeof r === "string" && schemes[r]?.requester_pays === true);
    }
    return /requester/i.test(JSON.stringify(refs ?? ""));
}

/**
 * A readable URL for an asset: its href when https, else an https alternate, else an http one; signed by the first
 * matching signer. `readable` says what to expect: "no" for s3:// without an http(s) alternate, for requester-pays
 * storage, and for an http-only asset when the page is served over https (`reason` `"mixed content"`: browsers
 * block such requests); "needs-auth" when the item declares an authentication scheme no signer handles.
 *
 * Among the href and the `alternate` hrefs, the first https URL is used, else the first http URL; a relative href
 * (static catalogs) is first resolved against the item's `self` link. An http URL is
 * readable when the page is not served over https (an http page, or no page at all, as in Node.js). Signers are
 * checked before `auth:refs` (on the asset, else on the item properties). No request is made: this only inspects
 * the JSON and `location.protocol`.
 *
 * @param item The STAC item.
 * @param key The asset key in `item.assets`.
 * @param options `{signers}`: the signers to try, in order. Default {@link DEFAULT_SIGNERS}; `{signers: []}` disables
 *   signing. The list itself is accepted in place of the options.
 * @returns The resolved asset, with its bands.
 * @throws {@link StacFinderError} (`asset.not-found`) when the item has no asset with that key.
 * @example
 * ```ts
 * const [item] = await client.search({collections: [collectionId], maxItems: 1}).collect(); // collectionId chosen by the user
 * const assetKey = (await client.collection(collectionId)).assets[0].key; // or an asset key chosen by the user
 * const resolved = resolveAsset(item, assetKey);
 * if (resolved.readable === "yes" || resolved.readable === "signed") {
 *     const url = resolved.sign ? await resolved.sign(resolved.href) : resolved.href;
 *     // read the GeoTIFF at url
 * } else {
 *     console.warn(`Cannot read ${resolved.key}: ${resolved.reason}`);
 * }
 * ```
 *
 * @category Assets and bands
 */
export function resolveAsset(item: StacItemJson, key: string, options: readonly AssetSigner[] | { signers?: readonly AssetSigner[] } = {}): ResolvedAsset {
    const signers = (Array.isArray(options) ? options : (options as { signers?: readonly AssetSigner[] }).signers) ?? DEFAULT_SIGNERS;
    const asset: StacAssetJson | undefined = item.assets[key];
    if (!asset) throw new StacFinderError(`Item ${item.id} has no asset "${key}"`, [], {code: "asset.not-found", params: {item: item.id, key}});
    const bands = assetBands(asset, item);
    // Relative hrefs (static catalogs) resolve against the item's own URL, its self link.
    const self = item.links?.find((l) => l.rel === "self")?.href;
    const absolute = (h: string) => {
        if (!self || /^[a-z][a-z0-9+.-]*:/i.test(h)) return h;
        try { return new URL(h, self).toString(); } catch { return h; }
    };
    const candidates = [asset.href, ...Object.values(asset.alternate ?? {}).map((a) => a.href)].filter((h) => typeof h === "string").map(absolute);
    const href = candidates.find((h) => /^https:\/\//i.test(h)) ?? candidates.find((h) => /^http:\/\//i.test(h));
    if (!href) {
        const pays = requesterPays(asset, item), scheme = asset.href.split(":")[0];
        return {key, href: asset.href, readable: "no", reason: pays ? "requester-pays storage" : `no https URL (${scheme})`,
            reasonCode: pays ? {code: "access.requester-pays"} : {code: "access.no-http-url", params: {scheme}}, bands};
    }
    // An https page cannot read http URLs: browsers block them as mixed content.
    if (/^http:/i.test(href) && typeof location !== "undefined" && location.protocol === "https:") {
        return {key, href, readable: "no", reason: "mixed content", reasonCode: {code: "access.mixed-content"}, bands};
    }
    const signer = signers.find((s) => s.matches(href, item));
    if (signer) return {key, href, readable: "signed", sign: Object.assign((u: string) => signer.sign(u), {signer}), bands};
    const auth = asset["auth:refs"] ?? item.properties["auth:refs"];
    if (auth) return {key, href, readable: "needs-auth", reason: `authentication required (${JSON.stringify(auth)})`,
        reasonCode: {code: "access.authentication-required", params: {refs: auth}}, bands};
    return {key, href, readable: "yes", bands};
}
