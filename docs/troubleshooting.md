# Troubleshooting

Symptom, cause, what to do. The [table of codes](#codes) is at the end.

Start with three things the library gives you:

```ts
const client = await StacClient.connect(catalogUrl, {
    onRequest: (r) => console.log(r.method, r.url, r.status ?? r.error, `${Math.round(r.ms)} ms`),
});
const search = client.search({collections: [collectionId], area, datetime: "2024"});
try {
    const items = await search.collect();
    console.log(describePlan(search.plan), search.plan.degradations, search.rejected);
} catch (e) {
    if (e instanceof StacFinderError) console.error(JSON.stringify(e, null, 2));   // code, params, status, url, body
    else throw e;
}
```

`onRequest` shows every request. The plan shows what was sent and what was tested on the client. The error as
JSON shows its code and what the server answered.

## The catalog cannot be reached from a browser (CORS)

**Symptom.** `connect` rejects with `connect.failed`, or a request fails with `http.network`. The browser console
shows a CORS error. The same URL works in a browser tab or with `curl`.

**Cause.** The server does not send CORS headers, so the browser withholds the answer from the page. The library
sees a failure without a status: `error.status` is undefined, and `params.reason` holds the runtime's message
("Failed to fetch").

**What to do.**

- Ask the publisher to enable CORS. This is the only fix that needs no infrastructure.
- Send the requests through a proxy you run, with `rewriteUrl`. The proxy receives the credentials of the
  catalog: see [Security](security.md#url-rewriting-sends-the-credentials-to-the-rewritten-url).

  ```ts
  const client = await StacClient.connect(catalogUrl, {
      rewriteUrl: (url) => `https://proxy.example.com/?url=${encodeURIComponent(url)}`,
  });
  ```

- Run the search in Node, where there is no CORS.

The client already works around three common cases by itself: a landing page that redirects without CORS
headers (it tries the URL with a trailing slash), a server that refuses the preflight of a POST search (it
falls back to GET on the first page), and a large first page that a gateway rejects without CORS headers (it
asks for a smaller page).

Assets have their own CORS. `probeAssetSize` returns `undefined` when the storage does not allow the request.

## 401 or 403

**Symptom.** An error with code `http.status` and `status` 401 or 403; or `connect.failed` with
`params.status` 401 or 403.

| Cause | What to do |
|---|---|
| No credentials were given | Pass `requestHeaders`, `requestParameters` or `credentials` to `connect` |
| The request went to another origin than the URL given to `connect` | The options are not sent there, by design. Look at `error.url`. Use an `access` hook that returns the token for that host too |
| The token expired | Use an `access` hook, which is called before every request and may be asynchronous |
| The server uses cookies | Pass `credentials: true`. The server must also allow credentialed CORS requests |
| A redirect was refused | The code is then `http.network` and `params.reason` says the URL redirects. Connect to the URL it redirects to |
| The asset, not the catalog, needs a token | That is the reader's request, not stac-finder's. See `resolveAsset` and signers |

401 and 403 are not retried. See [Authentication](authentication.md).

## A search returns fewer items than expected

Check these in order.

**0. Did the server ignore what you sent?** Some servers declare a filter or a sort and do not apply it. The client notices and tests
the items itself, and says so: the plan lists it, and the profile remembers it.

```ts
const search = client.search({collections: [collectionId], area, where: {"eo:cloud_cover": {lt: 20}}});
await search.matched();                                    // reads the first page, once
show(search.plan.degradations);                            // filter-client-side, filter-refused, filter-inexact, sort-ignored ...
show([client.profile.filterApplied, client.profile.sortApplied]);   // "no": the server was found to ignore it; "unknown": not seen yet
```

With `filter-client-side` or a `filterApplied` of `"no"`, the server returned items it did not filter and the client kept the ones that
match: fewer items than the server's total are expected (see step 1). An empty result with no such degradation, and a `filterApplied` of `"yes"` or `"unknown"`, means the server
applied your filter as far as the client could tell, and found nothing.

**1. What did the client leave out?** A part in `plan.clientApplies` is tested on the items the server
returned. `rejected` counts what was left out, per requirement.

```ts
const search = client.search({collections: [collectionId], area, where: {"eo:cloud_cover": {lt: 20}}});
for await (const page of search.pages()) {
    console.log(page.returned, "returned,", page.items.length, "kept,", page.rejected);
    // 50 returned, 12 kept, {"where.eo:cloud_cover": 38}
}
```

**2. Did the search stop at a limit?** The last page tells.

| What you see on the last page | Meaning | What to do |
|---|---|---|
| `page.scanned` reached `maxScanned` (default 2000), no `next` | The budget of items to read was used up | Raise `maxScanned`, or narrow the area and the period |
| The items kept reached `maxItems` | You asked for no more | Raise `maxItems` |
| `page.stopped === "max-pages"` | `maxPages` pages were read (default 1000) | Raise `maxPages` |
| `page.stopped === "empty-pages"` | Five pages in a row held no items | The server pages through nothing: narrow the request |
| `page.stopped === "repeat"` | The server's `next` link led back to a request already made | A server bug: the items so far are all there is to get |

**3. Was a listing cut?** `client.truncated` is not empty when a crawl of a static catalog stopped at
`crawl.maxDocuments` or `crawl.maxDepth`, or a list of collections at 10,000. `client.crawlProblems` lists
documents of a static catalog that could not be read and were skipped.

**4. Is the request narrower than you think?**

- An item without a parsable time never matches a `datetime`.
- An item without a footprint never matches an `area`.
- `maxCloud` and `where` on a property leave out items that do not have the property, on most servers.
- A day such as `"2024-06-15"` is that day in UTC.
- The client's test of a polygon is approximate: a thin overlap can be missed.

**5. With `select`.** The result says more:

| Field | Meaning |
|---|---|
| `found` | Items the search returned, before picking. At most `maxItems` (default 400) |
| `skipped` | Items without an asset of one of `mediaTypes` |
| `truncated` | The search stopped at `maxScanned` (default 10,000) before `maxItems` were kept |
| `interrupted` | A page after the first failed: only the pages before it were used |
| `candidates[].reason` | Why a candidate was not picked: `"months"`, `"coverage"`, `"reference"`, `"rank"` |
| `dropped` | Candidates in another coordinate reference than the one used |

`select` picks: by default it returns the one best item, or the fewest items that cover the area. For all items
use `search`.

When `select` rejects with `select.no-item`, `error.problems` say which rule excluded how many items:
`select.excluded-by-filter`, `select.excluded-by-months`, `select.excluded-by-coverage`,
`select.media-types-absent`, `select.media-types-not-reached`, or `select.nothing-found`.

## A search is slow

| Cause | How to tell | What to do |
|---|---|---|
| A static catalog | `client.capabilities.staticCatalog`; degradation `static-catalog` | Each item is one request. Name the collections, narrow the area, use `crawl.linkBbox`. See [Static catalogs](static-catalogs.md) |
| The filter runs on the client | `plan.clientApplies` holds `filter`; degradation `filter-client-side`, `filter-split` or `collection-items` | The server sends pages of which few items are kept. Narrow `area` and `datetime`, which the server does apply |
| Small pages | Many requests in `onRequest` | Raise `limit` in the request or `pageSize` in the client. The default is 50 |
| Large pages that fail first | A failed request, then a smaller one | The client learns the size (`profile.maxLimit`). Save the profile and pass it to the next `connect` |
| The server is rate limiting | Status 429 in `onRequest`, then a wait | See the next section |
| A filter was found ignored | The first page is requested twice | The client learnt it (`profile.filterApplied`). Save the profile |
| `select` with `mediaTypes` reads far | `result.scanned` much larger than `result.found` | Narrow the area or the period |
| Listing many collections | Many requests to `/collections` | The list is kept for the life of the client: connect once |

## 429 and retries

**How retries work.** A request that fails with a network error, or with one of the statuses 429, 502, 503 or
504, is tried again: three attempts in all by default. The wait before the second attempt is one second, then
it doubles. A `Retry-After` header (seconds or an HTTP date) takes precedence over that wait.

| Option (`retry`) | Default | Meaning |
|---|---|---|
| `attempts` | 3 | Attempts in all, the first included |
| `statuses` | `[429, 502, 503, 504]` | The HTTP statuses that are retried |
| `backoffMs` | 1000 | The wait before the first retry, doubled for each further one |
| `maxWaitMs` | 60000 | The longest wait a `Retry-After` header may ask for |

**Symptom: `http.retry-after-too-long`.** The server asked to wait longer than `retry.maxWaitMs`. The request
is not retried. `params.waitMs` says how long it asked for. Wait that long and try again, or raise `maxWaitMs`.

**Symptom: `http.status` with status 429.** Every attempt was answered with 429.

**What to do.** Slow the client down so that it does not reach the limit:

```ts
const client = await StacClient.connect(catalogUrl, {
    pacing: {maxConcurrent: 2, minIntervalMs: 250},     // per origin
    retry: {attempts: 5, backoffMs: 2000},
});
```

A wait before a retry ends at once when the request is aborted.

## `http.too-large`

**Symptom.** A request fails with code `http.too-large`; `params.maxBytes` is the limit.

**Cause.** The answer is larger than `maxResponseBytes` (default 64 MiB). The client cancelled it.

**What to do.** Ask for less: a smaller `limit`, or `fields` to leave out what you do not need. Or raise
`maxResponseBytes` in `connect`, when the size is expected.

## `link.scheme`, `link.refused`, `link.invalid`

| Code | Cause | What to do |
|---|---|---|
| `link.scheme` | A link in the catalog has a scheme other than http or https. `params.scheme` names it | Nothing in the client: such links are never followed. Tell the publisher |
| `link.refused` | The application's `allowLink` returned false for `error.url` | Allow the host if the link is legitimate: catalogs link to other hosts for `next` pages and for children |
| `link.invalid` | A link is not a URL | Tell the publisher |

On a static catalog, a linked document that fails this way is skipped and listed in `client.crawlProblems`
(with `crawl.onError: "skip"`, the default). On an API, a `next` link that fails this way ends the search with
the error. See [Security](security.md#only-http-and-https-links-are-followed).

## `cursor.version`

**Symptom.** `client.resume(cursor)` throws a `StacFinderError` with code `cursor.version`.

**Cause.** The value is not a cursor of the version this library reads: it was saved with another version of
the cursor shape (`params.version` says which), or it is not a cursor at all (`params.version` is `null`).

**What to do.** Drop the saved cursor and start the search again.

```ts
function resumeOrRestart(saved: PageCursor, request: StacSearchRequest): StacSearch {
    try {
        return client.resume(saved);
    } catch (e) {
        if (e instanceof StacFinderError && e.code === "cursor.version") return client.search(request);
        throw e;
    }
}
```

A saved profile of another version needs nothing: `connect` ignores it and learns again.

## A collection without the bands asked for

**Symptom.** `check` reports `selection.bands-not-offered` (an error), and `select` rejects with
`selection.invalid`. Or `check` reports `selection.bands-unchecked` (a warning).

**Cause.** `requireBands` holds band roles (`red`, `nir`), not asset keys (`B04`).

- `selection.bands-not-offered`: the collection names its bands by role, and a role you require is not among
  them. `params.missing` lists the roles, `params.bands` what the collection offers.
- `selection.bands-unchecked`: the collection does not name its bands by role (`bandNaming` is `"asset-keys"`
  or `"none"`). The check cannot tell; only the items can.

**What to do.**

```ts
const details = await client.collection(collectionId);
console.log(details.bandNaming, details.bands, details.commonNames);
// "common-names", ["coastal", "blue", "green", "red", ...], {red: "B04", nir: "B08", ...}
```

Require roles from `details.bands`, or leave `requireBands` out. It is a check only: it does not change what
the search finds.

## A layer opens with one band

**Symptom.** A layer made by `cogSources` shows one grey band, and you expected colour. `result.notes` holds
`cog.opened-first-band` (`band`, `bands`, and `asked` when `open` named bands).

**Cause.** At first sight `cogSources` opens `red`, `green` and `blue` when the items have all three roles. When they do not (an
elevation model, a catalog that publishes no band declarations, a role missing or shared), it opens the first band of the first
asset and leaves the rest `lazy`: they open when a style first reads them. `band` is the one it chose.

**What to do.** Say which bands to open, or give the roles the catalog leaves out:

```ts
const named = cogSources(items, {open: ["nir", "red", "green"]});          // by name, alias or role
const all = cogSources(items, {open: "all"});                              // every band
const withRoles = cogSources(items, {roles: {image: ["red", "green", "blue", "nir"]}});   // a catalog without band declarations
```

### The files have no bands, or are one image twice

**Symptom.** `notes` holds `cog.bands-not-stated` (`count`, `example`), and, for swisstopo's SWISSIMAGE or swissALTI3D, `cog.resolutions-of-one-image`
(`gsd`, `assets`, `items`).

**Cause.** The catalog gives these files no `eo:bands` or `raster:bands`, so `cogSources` cannot know how many bands each holds. It takes **one band per file**,
named from the file name (`_2_2056_tif`). A file that really holds three bands (an RGB image) is then described as one, and a style that reads it by band
will be wrong. When the files of one item are named alike except for their resolution (`..._2_2056.tif`, `..._0.1_2056.tif`, `gsd` 2 and 0.1), they are probably
one image at two resolutions, not two bands of one mosaic. The note says *probably*: it compares names and `gsd`, not pixels, and stays quiet for
different products at different resolutions (Sentinel-2's `AOT`, `SCL`, `WVP`) and for files that are not opened at once.

**What to do.** Choose one resolution, and say what the file is:

```ts
const pickedKey = "swissimage-dop10_2018_2602-1197_2_2056.tif";   // the file the user chose
// One file; if you know it holds red, green and blue, say so:
const result = cogSources(items, {assets: [pickedKey], roles: {[pickedKey]: ["red", "green", "blue"]}});
```

With one band in all there is nothing to choose and nothing is said.

## A band has no role, or one the catalog did not give

**Symptom.** A style written with roles (`nir`, `rededge071`) finds no band in a model made by `cogSources`, or a band has
a role its catalog never declared. `result.notes` holds `cog.role-from-wavelength`, `cog.role-left-out` or `cog.role-stand-in`.

**Cause.** A role means one band, so a role is given to at most one band:

- Several bands declaring one common name (Sentinel-2's B05, B06 and B07 all say `rededge`) share nothing: none of them
  gets it. Since 1.1.0 a band with no role gets one from its centre wavelength when it is within 5 nm of Sentinel-2's
  red-edge bands (`rededge071` 0.704 µm, `rededge075` 0.740, `rededge078` 0.783), B8A (`nir08` 0.865) or B09
  (`nir09` 0.945), and its common name is none (HLS declares only the wavelength) or the shared `rededge`.
  `cog.role-from-wavelength` (`role`, `bands`) says it. The catalog's own role, and one you give in `roles`, always win.
- `cog.role-left-out` (`role`, `bands`): these bands have no role because the one they would have had would not name
  one band: a common name several of them declare, or a role two of them competed for by wavelength. Give the roles
  yourself in `roles`.
- A band that declares no wavelength (Maxar's red-edge band) is not given a role: it keeps the one it declared.
- `nir08` becomes the role `nir`, and `lwir11` the role `lwir`, when no band of the model has `nir` or `lwir`
  (Landsat, Maxar); the band keeps its common name as an alias (`nir08`). It applies to any catalog lacking them, and
  not to Sentinel-2, which has both `nir` (B08) and `nir08` (B8A). Since 1.2.0 `cog.role-stand-in` (`role`, `from`, `bands`) says it,
  and a `nir` you give in `roles` wins.

**What to do.** Nothing, usually. To turn the wavelength rule off, pass `inferRoles: false` to `cogSources`; to say what a
band means, pass `roles`.

## A collection opens as terrain and should not (or does not and should)

**Symptom.** A layer opens "as terrain" (`cogSources(...).elevation` is set, or `elevationHint` returns text) and the data is not heights: radar backscatter, a land-cover map, a flood or climate collection. Or the opposite: a real elevation model gets no hint.

**Cause.** The hint is a guess from the collection's metadata: keywords, title, an `item_assets` key, and the description. Until 1.3.0 the whole description counted, so a collection that merely *named* an elevation model as an input ("terrain-corrected with a DEM", "based on the swissALTI3D terrain model") was taken for one. Since 1.3.1 only the **first sentence** of the description counts (300 characters at most), radar (`sar:` summaries, assets `hh`, `hv`, `vh`, `vv`) gets no hint from its description, and **height above ground** is a derived product. A collection with no keyword, title or asset key that says so, and a first sentence that does not name the product, gets no hint.

**What to do.**

```ts
const opened = cogSources(items, {collection});
const openBands = opened.bands.filter((b) => b.open).length;
const asTerrain = opened.elevation !== undefined && openBands === 1;   // terrain is one band of heights
```

- **It opens as terrain and should not:** apply the guard above, whatever version you run. It also protects you from the next collection that a rule takes for something it is not. Let the user choose between terrain and image.
- **It does not open as terrain and should:** open it by hand (`{...spec, terrain: true}`) and report the collection `id` and its catalog, with its title and the first sentence of its description, so the evidence can be read again.
- Check the evidence: `elevationHint(collection)` returns `null` or the reason, and `collection.keywords`, `collection.title`, `collection.item_assets` are what it read.

## An area across the antimeridian

**Symptom.** `check` or `select` report the warning `selection.area-crosses-antimeridian`. Coverage values look
wrong, or `select` picks nothing for an area near 180 degrees.

**Cause.** The client's own tests of a shape, and the coverage `select` computes, work on a plane of longitude
and latitude. The library warns; it does not split the area.

**What to do.** Split the area in two at 180 degrees and search each half. See
[Searching](searching.md#areas-across-the-antimeridian) for an example.

## `filter.invalid`

**Symptom.** `client.plan(request)` throws, or the pages of a search reject, with code `filter.invalid`.

**Cause.** The `filter` of the request is not CQL2 JSON the library can read. `error.cause` is the error
underneath, with the detail.

**What to do.** Check the filter. CQL2 JSON is an object tree of `{op, args}`; property names are
`{property: "name"}`.

```ts
const filter: Cql2Json = {op: "<", args: [{property: "eo:cloud_cover"}, 20]};
try {
    console.log(client.plan({collections: [collectionId], filter}).filterEncoding);
} catch (e) {
    if (e instanceof StacFinderError && e.code === "filter.invalid") console.error(e.message, e.cause);
    else throw e;
}
```

When the filter comes from text, parse it with `fromText` of `ogc-cql2/parse`. For simple comparisons use
`where`, which cannot be malformed.

## A success that is not JSON

**Symptom.** `http.not-json`, with a status of 200 or 202.

**Cause.** The server answered with an HTML page: an error page that answers 200, a login page, or a bot check.
`error.body` holds the start of it.

**What to do.** Open `error.url` in a browser to see the page. A login page means credentials are missing. A
bot check cannot be passed by a script: ask the publisher for an API endpoint.

## Codes

Codes are the contract; message texts may change in any release. A minor version may add codes, so treat a code
you do not know as a generic failure and show its `message`.

### Error codes

The `code` of a `StacFinderError`.

| Code | Params | Meaning |
|---|---|---|
| `http.status` | `status`, `url` | The server answered with an error status |
| `http.network` | `url`, `reason` | No answer: network, CORS, a timeout, or a refused redirect |
| `http.not-json` | `status`, `url` | A success that is not a JSON object: an error page or a bot check |
| `http.retry-after-too-long` | `status`, `url`, `waitMs` | The server asks to wait longer than `retry.maxWaitMs` |
| `http.too-large` | `status`, `url`, `maxBytes` | The answer is larger than `maxResponseBytes` |
| `link.invalid` | `url` | A link is not a URL |
| `link.scheme` | `scheme` | A link has a scheme other than http or https |
| `link.refused` | `url` | The application's `allowLink` refused the URL |
| `connect.failed` | `url`, `reason`, `status?` | The landing page could not be read |
| `catalog.collection-not-found` | `url`, `collection` | A static catalog has no such collection within the crawl limits |
| `search.unsupported` | `url` | The catalog has no way to search items |
| `search.one-collection-required` | | A server without item search is searched one collection at a time |
| `filter.invalid` | | The filter cannot be read; see `cause` |
| `cursor.version` | `version` | The cursor is of another version, or is not a cursor |
| `selection.invalid` | `collection` | The selection has errors: see `problems` |
| `select.no-item` | `collection`, `found`, `skipped`, `scanned`, `truncated` | No item is left after picking: see `problems` |
| `asset.not-found` | `item` or `collection`, `key` | The item or collection has no asset with that key |
| `geometry.empty` | | A geometry has no positions, so it has no bounding box |
| `cog.no-items` | | `cogSources` was given no item |
| `cog.no-geotiff` | `held`, `skipped` | No asset of the items is a GeoTIFF that can be read |
| `stac.error` | | The default, for an error without a more specific code |

Not a `StacFinderError`: a `RangeError` or `TypeError` for a misuse of the API itself (a name removed since 0.x, a selection with `bands`, options in the wrong form; your data is not checked by it, see [`check`](searching.md#check)), and the signal's
reason for an aborted request (see [Cancelling a request](concepts.md#cancelling-a-request)).

### Problem codes of `check`

The `code` of a `StacFinderProblem` returned by `check`, and carried by `select` in its result or in the
`problems` of `selection.invalid`.

| Code | Severity | Path | Params |
|---|---|---|---|
| `selection.collection-unknown` | error | `collection` | `collection` |
| `selection.max-items-invalid` | error | `maxItems` | `maxItems`, `limit` |
| `selection.area-outside-extent` | error | `area` | `bbox` |
| `selection.area-crosses-antimeridian` | warning | `area` | `west`, `east` |
| `selection.datetime-invalid` | error | `datetime` or `exceptDatetime.{n}` | `value` (since 1.3.0: a date or period the client cannot read, such as `"2024-13"` or `"banana"`) |
| `selection.datetime-outside-interval` | error | `datetime` | `interval` |
| `selection.except-excludes-everything` | error | `exceptDatetime.{n}` | `index` |
| `selection.except-covers-datetime` | error | `exceptDatetime.{n}` | `index` |
| `selection.bands-not-offered` | error | `requireBands` | `missing`, `bands` |
| `selection.bands-unchecked` | warning | `requireBands` | `missing`, `bands` |
| `selection.property-not-described` | warning | `where.{property}` or `maxCloud` | `property` |
| `selection.media-types-invalid` | error | `mediaTypes` | `mediaTypes` |

`selection.media-types-invalid` is reported by `select` only.

### Problem codes of `select`

All are warnings. The first three come in a result (and in the `problems` of an error, when one follows); the
others come in the `problems` of `select.no-item`.

| Code | Path | Params | Meaning |
|---|---|---|---|
| `select.interrupted` | `search` | `page`, `status?`, `scanned` | A page after the first failed; the pages before it were used |
| `select.mosaic-picked` | `pick.coverage` | | No single item contains the area: a mosaic was picked |
| `select.other-references-dropped` | `pick` | `items`, `references` | Candidates in another coordinate reference were left out |
| `select.excluded-by-filter` | the requirement | `requirement`, `excluded`, `read` | A requirement tested on the client excluded items |
| `select.excluded-by-months` | `pick.months` | `excluded`, `found`, `months` | `pick.months` excluded items |
| `select.excluded-by-coverage` | `pick.coverage` | `excluded`, `found`, `bestCoverage` | No item covers the whole area |
| `select.media-types-absent` | `mediaTypes` | `read`, `mediaTypes` | No item found has an asset of those media types |
| `select.media-types-not-reached` | `mediaTypes` | `read`, `mediaTypes` | The same, and the search stopped at `maxScanned` |
| `select.nothing-found` | (empty) | `filters` | The search found no item |

### Access codes

The reason an asset cannot be read: `ResolvedAsset.reasonCode`, `AssetDescription.access.reason`, and the
`skipped` list of `cogSources`.

| Code | Params | Meaning |
|---|---|---|
| `access.no-http-url` | `scheme` | The asset has no http or https URL |
| `access.requester-pays` | | The storage bills the requester |
| `access.mixed-content` | | An `http:` URL on a page served over https |
| `access.authentication-required` | `refs` | The item declares an authentication scheme |
| `access.unreadable` | | `cogSources` only: the asset cannot be read and no reason is known |

### Codes of `cogSources`

| Code | Where | Params | Meaning |
|---|---|---|---|
| `cog.no-such-asset` | `skipped` | | An asset key asked for is not in the item |
| `cog.other-reference` | `skipped` | `reference`, `kept` | The asset is in another coordinate reference than the sources kept |
| `cog.dates-as-mosaic` | `notes` | `dates` | Items of several dates were combined as one mosaic, without `per` |
| `cog.role-from-wavelength` | `notes` | `role`, `bands` | Bands with no role got it from their centre wavelength (since 1.1.0; `inferRoles: false` turns it off) |
| `cog.role-left-out` | `notes` | `role`, `bands` | Bands have no role because it would not name one band: a shared common name, or two bands competing for one role (since 1.1.0) |
| `cog.role-stand-in` | `notes` | `role`, `from`, `bands` | No band had `role` (`nir`, `lwir`), so the band with the role `from` (`nir08`, `lwir11`) stands in for it (since 1.2.0; a role in `roles` always wins) |
| `cog.opened-first-band` | `notes` | `band`, `bands`, `asked`? | The items have no red, green and blue and nothing in `open` was found: only `band` is opened at once, of `bands` in all (since 1.2.0; `open` chooses otherwise) |
| `cog.bands-not-stated` | `notes` | `count`, `example` | A file opened at once has no band declarations, so it was taken for one band: `count` such files, `example` is the key of the first (since 1.3.0) |
| `cog.resolutions-of-one-image` | `notes` | `gsd`, `assets`, `items` | Files of one item with no band declarations, named alike but for their resolution, are probably one image at several resolutions (swisstopo): `gsd` lists them, `assets` the files of the first item, `items` how many items (since 1.3.0; `assets: [key]` chooses one) |

### Reasons of `identifyStacDocument`

`identifyStacDocument(json)` says what a parsed document is. For `kind: "not-stac"`, `reason` is one of:
`not-an-object`, `feature-without-stac-version`, `feature-collection-without-items`,
`empty-feature-collection`, `unsupported-stac-type`, `geojson`, `unknown-json`.

### Open lists

These are not error codes, but an application meets them in the same way and must tolerate a value it does not
know.

| List | Values in 1.0 |
|---|---|
| `PlanPart.part` | `collections`, `ids`, `datetime`, `except-datetime`, `bbox`, `intersects`, `area`, `geometry`, `filter`, `query`, `sortby`, `fields`, `q` |
| `Degradation` kinds | `filter-via-query`, `filter-client-side`, `filter-split`, `filter-refused`, `filter-inexact`, `operators-rewritten`, `area-as-bbox`, `sort-dropped`, `sort-ignored`, `fields-dropped`, `q-dropped`, `limit-clamped`, `datetime-normalised`, `collection-items`, `static-catalog`, `item-source` |
| `SearchPage.stopped` | `repeat`, `empty-pages`, `max-pages` |
| Service kinds | `wms`, `wmts`, `xyz`, `tilejson`, `pmtiles`, `3d-tiles` |
| Asset kinds | `raster`, `datacube`, `vector`, `point-cloud`, `3d`, `archive`, `service`, `item-index`, `image`, `document`, `unknown` |
