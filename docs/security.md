# Security

A catalog is a document from somewhere. Its links, names and sizes are chosen by whoever published it. This page
says what stac-finder does with them, and what it leaves to the application.

## Summary

| The library | Details |
|---|---|
| Sends credentials, headers and parameters only to the origin they were given for | [Credentials](#credentials-go-only-to-their-origin) |
| Refuses a redirect to another origin for a request that carries headers or parameters | [Redirects](#redirects) |
| Requests only http and https URLs | [Links](#only-http-and-https-links-are-followed) |
| Lets the application refuse more URLs, with `allowLink` | [Fencing the client](#fencing-the-client-to-a-host) |
| Reads no answer larger than `maxResponseBytes` | [Answer size](#the-size-of-an-answer) |
| Does not offer an asset or a service with another scheme for opening | [Assets and services](#assets-and-services-with-another-scheme) |
| Keeps errors short and free of the options' secrets | [Errors](#what-an-error-carries) |
| Keeps names from the server away from object prototypes | [Names](#names-from-the-server) |
| Ends every search | [Searches](#a-search-always-ends) |

| The library does not | Details |
|---|---|
| Sanitise text from a catalog | [Below](#what-the-library-does-not-protect-against) |
| Validate TLS or CORS | [Below](#what-the-library-does-not-protect-against) |
| Check where a redirect of a request without headers leads | [Redirects](#redirects) |
| Keep credentials from a URL-rewriting proxy | [URL rewriting](#url-rewriting-sends-the-credentials-to-the-rewritten-url) |
| Hide a token that is part of a URL | [Errors](#what-an-error-carries) |

## Credentials go only to their origin

`credentials`, `requestHeaders` and `requestParameters` are sent only to requests on the origin (scheme, host
and port) of the URL given to `StacClient.connect`. A link to another origin is followed without them: a `next`
link, a child of a static catalog, a collection document.

When `connect` is given a collection URL and reaches the API through the collection's `root` link, the options
go to that API only when it is on the origin of the URL given.

An `access` hook replaces this rule. What the hook returns is sent to the URL the hook was called for, on any
origin. A hook must test the URL itself: see [Authentication](authentication.md#the-access-hook).

The scope is the origin, not a path. Path-scoped credentials are not in 1.0.

## Redirects

A request that carries `requestHeaders` or `requestParameters` is sent with `redirect: "manual"`.

- A redirect on the same origin is followed, with the headers and parameters.
- A redirect to another origin is refused, and nothing of the options is sent there.
- In a browser, the target of a manual redirect is hidden. The client finds it with a probe that carries no
  headers of the options, no parameters and no cookies. It sends the real request only when the redirect ends on
  the same origin.
- Also refused: a redirect whose target cannot be found without the credentials, a target that redirects again,
  and, in a browser, a redirected request other than GET.

A refused redirect fails with a `StacFinderError` of code `http.network`; `params.reason` says that the URL
redirects and that the options were withheld.

**The limit of this rule.** It covers requests with headers or parameters. A request without them follows
redirects as `fetch` does, including a request that carries only `credentials` (cookies), where the runtime
decides which cookies go where. `allowLink` (below) is not asked about the target of such a redirect.

## Only http and https links are followed

Every request of the client goes through one check before it is sent: the catalog's own URL, and every link a
search, a listing or a crawl follows.

| The URL | Result | Code |
|---|---|---|
| Is not a URL | Refused before any request | `link.invalid` |
| Has a scheme other than `http:` or `https:` (`javascript:`, `file:`, `data:`) | Refused before any request | `link.scheme`, with `params.scheme` |
| Is refused by the application's `allowLink` | Refused before any request | `link.refused` |

A link in a document cannot make the client open a file or run a script URL.

## Fencing the client to a host

`allowLink(url)` is a client option. It is called for every request, with the URL as it would be asked (before
`rewriteUrl`). Return `false` to refuse it.

It is meant for applications that run on a server, where a link in a catalog could point into the server's own
network. This example fences the client to the host of the catalog:

```ts
const host = new URL(catalogUrl).hostname;
const client = await StacClient.connect(catalogUrl, {
    allowLink: (url) => url.protocol === "https:" && url.hostname === host,
});

try {
    await client.search({collections: [collectionId]}).collect();
} catch (e) {
    if (e instanceof StacFinderError && e.code === "link.refused") show(`Not followed: ${e.url}`);
    else throw e;
}
```

Many catalogs link to other hosts on purpose: a static catalog with a bucket per collection, a `next` link on a
CDN. Allow a list of hosts in that case:

```ts
const allowed = new Set(["catalog.example.com", "data.example.com"]);
const client = await StacClient.connect(catalogUrl, {allowLink: (url) => allowed.has(url.hostname)});
```

What `allowLink` does not cover:

- **Redirects.** It sees the URL the client requests, not where a redirect leads. A request without headers or
  parameters follows redirects as `fetch` does. On a server, pass a `fetch` that refuses them:

  ```ts
  const client = await StacClient.connect(catalogUrl, {
      allowLink: (url) => url.hostname === new URL(catalogUrl).hostname,
      fetch: (input, init) => fetch(input, {redirect: "error", ...init}),
  });
  ```

  A redirect then fails the request with `http.network`. A request with headers or parameters keeps its own
  redirect rule.
- **Name resolution.** It is given a URL. Which address a host name resolves to is not checked.
- **Asset URLs.** The client does not request assets, so they do not pass through `allowLink`. `probeAssetSize`
  sends one HEAD request to an asset URL when the application calls it; that request does not pass through
  `allowLink` either. It carries no credentials.
- **The signer's token service.** `planetaryComputerSigner` asks its `endpoint` with its own `fetch` option.

## The size of an answer

`maxResponseBytes` is a client option: the largest answer the client reads, in bytes. The default is 64 MiB.

- The `Content-Length` header is checked first.
- Then the bytes are counted while the body is read.
- Over the limit, the body is cancelled and the request fails with `http.too-large` (`params.maxBytes`).

The limit applies to every answer the client reads, error answers included.

```ts
const client = await StacClient.connect(catalogUrl, {maxResponseBytes: 8 * 1024 * 1024});
```

Each request attempt also has a time limit (`timeoutMs`, default 30 seconds). A success that is not a JSON
object (an error page, a bot check) is refused with `http.not-json`.

## Assets and services with another scheme

stac-finder returns asset and service URLs for another library to open. It does not offer one for opening when
its scheme is not http or https.

| Function | An href with another scheme (`javascript:`, `data:`, `s3:`) |
|---|---|
| `resolveAsset` | `readable: "no"`, `reasonCode: {code: "access.no-http-url", params: {scheme}}` |
| `describeAsset`, `describeAssets` | `access.readable: "no"`, with the same reason |
| `cogSources` | The asset is left out of the sources and listed in `skipped` |
| `serviceLinks` | The service is left out, whether the catalog publishes it as a link or as an asset |

One limit, said plainly: for `"no"`, `href` still holds the original href. Check `readable` before using `href`.

## What an error carries

A `StacFinderError` is meant to be shown and logged. `JSON.stringify(error)` gives `name`, `code`, `params`,
`message`, `problems`, and `status`, `url`, `body` and `cause` (as its message) when they are set.

| Part | What it holds |
|---|---|
| `body` | What the server answered: parsed JSON, or text. An answer longer than 2,000 characters is cut to its first 2,000, as text |
| `url`, `params.url`, `message` | The URL the client asked for: as the application gave it or as a document linked to it |
| Request headers | Never in an error |
| `requestParameters` | Never in an error: they are added to the URL only when the request is sent |
| `rewriteUrl` | Not applied to the URL in an error: the URL is the one before rewriting |

**URLs with tokens.** The library does not scrub URLs. A token that is part of a URL appears as it is:

- A token in the URL given to `connect` (`https://host/stac?token=...`) appears in `message`, `url` and
  `params.url` of errors, in plans (`plan.http.url`, `plan.code`) and in `onRequest` reports. Pass it as
  `requestParameters` instead: those are not in errors, plans or reports.
- A token that the server puts in a link (a `next` link with a signature) appears in the same places when that
  request fails.
- `body` is the server's text. If the server echoes a secret in its answer, the first 2,000 characters hold it.
- A network failure carries the runtime's own message in `params.reason`.

In a plan, the values of `requestHeaders` are shown as `<redacted>` in `plan.code.curl` and `plan.code.fetch`,
and the plan's own `http.headers` do not hold them.

Asset URLs are returned unsigned. `resolveAsset` gives a `sign` function and `cogSources` names the signer; the
token is added when the reader asks for it.

## Names from the server

Asset keys, band names and header names come from the catalog. The records the library keys by them have no
prototype, so a name such as `__proto__` or `constructor` is an entry like any other and cannot change the
prototype of an object:

- `commonNames` of a collection's details;
- `bandDescriptions` in the spec `cogSources` writes;
- the headers of a request built from a `next` link.

Malformed parts of a document are dropped where it is read: `links` that are not a list of objects with an
`href`, entries of `assets` and `item_assets` that are not objects, `summaries` that is not an object.

## A search always ends

A server cannot keep a search running with pages that never end. A search stops:

- when a `next` link leads to a request the search already made (`stopped: "repeat"`);
- after five pages in a row without items (`"empty-pages"`);
- after `maxPages` pages, default 1000 (`"max-pages"`);
- after `maxScanned` items read (default 2000) or `maxItems` items kept.

The crawl of a static catalog is bounded by `crawl.maxDepth` and `crawl.maxDocuments`, and never reads the same
URL twice in one crawl.

## URL rewriting sends the credentials to the rewritten URL

`rewriteUrl` rewrites the URL of every request of the client, for example through a CORS proxy. The origin rule
and `allowLink` are applied to the URL **before** it is rewritten. A request that would carry credentials,
headers and parameters carries them to the rewritten URL.

Said plainly: **a proxy named in `rewriteUrl` receives the credentials of the catalog**. That is what a proxy
needs in order to forward them, and it is why the proxy must be one you trust with them. A proxy on another
party's server sees every token and every answer.

`cogSources` has an option of the same family, `rewritten: true`. It makes no request: it only keeps `http:`
URLs in the list when the reader is going to rewrite them.

## What the library does not protect against

- **Text from a catalog is data.** Titles, descriptions, keywords, ids, asset keys, band names and the `message`
  of a server's error are returned as the catalog wrote them. The library does not sanitise them. A description
  may hold HTML or Markdown. Escape them before showing them as HTML, and pass them through a sanitiser when
  rendering Markdown.

  ```ts
  const element = document.createElement("p");
  element.textContent = collectionJson.description ?? "";     // textContent, not innerHTML
  ```

- **TLS and CORS are the runtime's.** The library calls `fetch`. Certificates, CORS and mixed-content rules are
  checked by the browser or by Node, not by stac-finder. `resolveAsset` reports an `http:` asset on an `https:`
  page as `"no"` (`access.mixed-content`), from `location.protocol`; it does not enforce it.
- **An `http:` catalog is read as it is.** Only the scheme is checked, not whether the connection is encrypted.
  Require `https:` in `allowLink` when it matters.
- **What a signer does.** A signer of your own is your code: the library calls it with the URL and uses what it
  returns.
- **What the reader does with an asset.** stac-finder hands over URLs. Reading the files, with which credentials
  and limits, is the reader's part.
- **The content of valid JSON.** A catalog can state a wrong extent, a wrong media type or a wrong coordinate
  reference. The library reports what the catalog states.

## Not in 1.0

- The schemes of the STAC Authentication extension.
- Credentials scoped to a path.
- A logger option: `onRequest` reports each request, without headers or credentials.
