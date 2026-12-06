# Authentication

How credentials reach a catalog, how asset URLs are signed, and what the request listener reports. For the
promises behind these rules, see [Security](security.md).

There are two separate things to authenticate:

| What | Who requests it | How |
|---|---|---|
| The catalog: landing page, collections, searches, crawled documents | stac-finder | `HttpRequestOptions`, or an `access` hook |
| The assets: the files an item points to | The library that reads them, not stac-finder | Signers, and that library's own options |

stac-finder never requests an asset's contents. The one request it can make to an asset URL is
`probeAssetSize`, a HEAD request without credentials, and only when the application calls it.

## Credentials, headers and parameters

`HttpRequestOptions` has three fields. They are options of `StacClient.connect`.

| Field | Type | Meaning |
|---|---|---|
| `credentials` | `boolean` or a fetch `credentials` mode | Cookies and HTTP authentication. `true` is `"include"`; `false` or unset is `"same-origin"` |
| `requestHeaders` | `{[name]: string}` or `null` | Headers added to each request: `{Authorization: "Bearer ..."}` |
| `requestParameters` | `{[name]: string \| number \| boolean \| null}` or `null` | Query parameters added to each request URL: `{token: "..."}` |

The shape is the same as LuciadRIA's `HttpRequestOptions`, so one object serves both. stac-finder does not depend
on LuciadRIA.

```ts
const client = await StacClient.connect("https://catalog.example.com/stac/v1", {
    requestHeaders: {Authorization: `Bearer ${token}`},
    requestParameters: {subscription: "abc"},
});
```

### Sent only to their origin

The three options are sent only to the origin of the URL given to `connect`: the same scheme, host and port. A
catalog links to other servers (a `next` link, a child catalog in a bucket, a collection on another host). Those
links are followed, without the options.

- The scope is the origin. Credentials scoped to a path are not in 1.0: a token goes to every URL of the origin
  that the client requests.
- Header values are shown as `<redacted>` in a plan's `code`. Request parameters are never in a plan, an error or
  an `onRequest` report.
- A token placed in the URL itself (`connect("https://host/stac?token=...")`) is part of the URL: it appears in
  errors, plans and reports. Pass it as `requestParameters` instead.
- When `connect` is given a collection URL and finds the API through the collection's `root` link, the options
  go to that API only when it is on the origin of the URL given.

## The `access` hook

`access` decides per request instead. It replaces the origin rule: what it returns is sent, wherever the request
goes, and `credentials`, `requestHeaders` and `requestParameters` of the client are not used.

```ts
type AccessHook = (url: URL, kind: AccessKind) => HttpRequestOptions | null | Promise<HttpRequestOptions | null>;
```

It is called before every request of the client, with the URL about to be requested (without added parameters)
and the kind of request. `kind` is always `"stac-api"` in 1.0; more kinds may be added in a minor version. Return
`null` to send nothing.

The hook may be asynchronous, which is the way to renew a token. The client has no setter for its headers.

```ts
const renewToken: () => Promise<{value: string; expires: number}> = ...;     // your own call to the identity provider
let current = {value: token, expires: Date.now() + 5 * 60_000};
async function freshToken(): Promise<string> {
    if (current.expires - Date.now() < 30_000) current = await renewToken();
    return current.value;
}

const origin = new URL(catalogUrl).origin;
const client = await StacClient.connect(catalogUrl, {
    access: async (url) => (url.origin === origin ? {requestHeaders: {Authorization: `Bearer ${await freshToken()}`}} : null),
});
```

Test the origin (or the host) in the hook, as above. A hook that returns a token for every URL sends it to
every server the catalog links to.

## Redirects

A request that carries headers or parameters does not follow a redirect blindly.

| The redirect goes to | What happens |
|---|---|
| The same origin | Followed, with the headers and parameters (at most 5 times) |
| Another origin | Refused. Nothing of the options is sent there |
| A target that cannot be found without the credentials | Refused |
| A POST request redirected in a browser | Refused |

In a browser the target of such a redirect is hidden. The client finds it with a probe that carries no headers of
the options, no parameters and no cookies, and sends the real request only when the redirect ends on the same
origin. That costs one more request, and only when a redirect happens.

A refused redirect fails the request with a `StacFinderError` of code `http.network`. Its `params.reason` says
that the URL redirects, and to which host. Use the URL it redirects to, or an `access` hook.

A request without headers and parameters follows redirects as `fetch` does. That includes a request that carries
only `credentials` (cookies): the runtime decides which cookies go where.

## URL rewriting and proxies

`rewriteUrl(url)` rewrites the URL of every request of the client before it is sent, for example through a CORS
proxy.

```ts
const client = await StacClient.connect(catalogUrl, {
    rewriteUrl: (url) => `https://proxy.example.com/?url=${encodeURIComponent(url)}`,
});
```

The origin rule is applied to the URL before it is rewritten. A request that would carry the credentials carries
them to the rewritten URL: **the proxy receives them**, because that is what a proxy needs to forward them. Use a
proxy you trust with those credentials. The client never requests assets, so `rewriteUrl` does not touch asset
URLs.

## Signers

Some storage needs a token on each URL. A signer adds it. stac-finder describes which assets need signing and
hands the signer to the library that reads the files.

```ts
interface AssetSigner {
    id?: string;                                             // "planetary-computer"
    matches(url: string, item?: StacItemJson): boolean;      // does this signer handle the URL?
    signs?(url: string): boolean;                            // may it sign this URL when named by its id?
    sign(url: string, options?: {signal?: AbortSignal}): Promise<string>;
}
```

| Member | Meaning |
|---|---|
| `id` | A name written into source lists: `sign: "planetary-computer"`. Optional |
| `matches(url, item?)` | Whether the signer handles a URL, given the item it comes from |
| `signs(url)` | Whether the signer may sign a URL when a source names it by `id`. A reader asks this, so that a list of sources from elsewhere cannot send a signer to a host it does not sign for. Optional: without it `matches(url)` is asked |
| `sign(url, {signal}?)` | Returns the signed URL. Cache the token while it is valid |

### `DEFAULT_SIGNERS` and the Planetary Computer

`DEFAULT_SIGNERS` holds one signer, for the Microsoft Planetary Computer. The list is frozen. For more signers
pass a list of your own:

```ts
const signatureFor: (url: string) => Promise<string> = ...;     // your own call
const mine: AssetSigner = {
    id: "my-storage",
    matches: (url) => url.startsWith("https://data.example.com/"),
    signs: (url) => url.startsWith("https://data.example.com/"),
    sign: async (url) => `${url}${url.includes("?") ? "&" : "?"}sig=${await signatureFor(url)}`,
};
const signers = [...DEFAULT_SIGNERS, mine];
const resolved = resolveAsset(item, assetKey, {signers});
```

`planetaryComputerSigner({endpoint, fetch})` makes a Planetary Computer signer with its own tokens. Both options
are optional: `endpoint` is the base URL of the token service, `fetch` the function that asks it (a proxy, a
test).

```ts
const signer = planetaryComputerSigner({endpoint: "https://planetarycomputer.microsoft.com/api/sas/v1/token"});
const signed = await signer("https://example.blob.core.windows.net/container/scene.tif");
signer.signs?.("https://example.blob.core.windows.net/container/scene.tif");     // true
signer.signs?.("https://elsewhere.example.com/scene.tif");                       // false
```

- It asks for an anonymous token per storage account and container, keeps it, and renews it five minutes before
  it expires.
- As a signer it matches Azure blob URLs without a token, of items that come from the Planetary Computer.
- Named by its id, it signs Azure blob URLs and no other (`signs`).
- A URL that is not an Azure blob URL is returned unchanged.
- The promise rejects with an `Error` when the token request fails.

## `resolveAsset`

`resolveAsset(item, key, {signers}?)` gives the URL to read for an asset and says whether a browser can read it. It
makes no request.

```ts
const resolved = resolveAsset(item, assetKey);
if (resolved.readable === "yes" || resolved.readable === "signed") {
    const url = resolved.sign ? await resolved.sign(resolved.href) : resolved.href;
    show(url);                                         // hand it to the library that reads the file
} else {
    show(resolved.reasonCode ? translate(resolved.reasonCode.code, resolved.reasonCode.params) : resolved.reason);
}
```

| `readable` | Meaning | What to do |
|---|---|---|
| `"yes"` | Readable as it is | Read `href` |
| `"signed"` | Readable after signing | `await resolved.sign(resolved.href)` |
| `"needs-auth"` | The item declares an authentication scheme no signer handles | Supply your own credentials to the reader |
| `"no"` | No http or https URL, requester-pays storage, or an `http:` URL on an `https:` page | Cannot be read from a browser |

`href` is the first https URL among the asset's href and its `alternate` hrefs, else the first http URL. For
`"no"` and `"needs-auth"`, `reason` says why in English and `reasonCode` as a code:

| Code | Params | Meaning |
|---|---|---|
| `access.no-http-url` | `scheme` | The asset has no http or https URL (`s3://` only, for example) |
| `access.requester-pays` | | The storage bills the requester |
| `access.mixed-content` | | An `http:` URL on a page served over https: browsers block it |
| `access.authentication-required` | `refs` | The item declares an authentication scheme (`auth:refs`) |

The schemes of the STAC Authentication extension are not implemented in 1.0. The library reports that an asset
declares one (`"needs-auth"`, with the references in `params.refs`) and does nothing more with it.

`describeAsset` gives the same verdict as plain JSON, in `access`: `{readable, reason?, signer?}`, where `signer`
is the id of the signer. Its signing function is what `resolveAsset` returns.

`resolveAsset` throws a `StacFinderError` (`asset.not-found`) when the item has no asset with that key.

### Signers and `cogSources`

`cogSources` (of `stac-finder/cog`) writes URLs unsigned and names the signer of each source: `sign:
"planetary-computer"`. Every source says `access: "none"`, so a reader does not send the application's
credentials to the files. A signer without an `id` is not named: give it to the reader, which asks every signer
whether a URL is its own.

## The request listener

`onRequest` is called after every request of the client. Use it for logs, request counters and progress. There
is no logger option in 1.0: this listener is the hook for logging.

```ts
const client = await StacClient.connect(catalogUrl, {
    requestHeaders: {Authorization: `Bearer ${token}`},
    onRequest: (r) => console.log(r.method, r.url, r.status ?? r.error, `${Math.round(r.ms)} ms`),
});
```

What it reports (`StacFinderRequest`):

| Field | Meaning |
|---|---|
| `url` | The URL as the application gave it or the library found it: before `rewriteUrl`, without the added `requestParameters` |
| `kind` | `"stac-api"` |
| `method` | `"GET"` or `"POST"` |
| `range` | The `Range` header, for a range request |
| `status` | The HTTP status. Undefined when the request failed: network, CORS, abort, refused redirect |
| `ms` | Time until the response headers arrived, or the failure |
| `error` | Why the request failed, when it did |

What it never reports: headers, credentials, the added request parameters, the request body and the response
body.

Each attempt is reported, so a request that is retried appears more than once. An error thrown by the listener
is logged to the console and ignored.

## Not in 1.0

- The schemes of the STAC Authentication extension.
- Credentials scoped to a path.
- A logger option.
