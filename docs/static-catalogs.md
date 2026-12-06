# Static catalogs

A static catalog is a set of JSON files: a `catalog.json`, collections and items that link to each other. There
is no server to search it. stac-finder searches it by following its links and testing each item itself. The same
methods work as on an API; what changes is what a search costs.

## How a static catalog is recognised

`StacClient.connect(url)` reads the document at the URL. It is a static catalog when all of these hold:

- its `type` is `"Catalog"` or `"Collection"`;
- it declares no item search (no item-search conformance class);
- it has no collections endpoint (no collections conformance class, no `data` link).

```ts
const client = await StacClient.connect("https://example.com/data/catalog.json");
console.log(client.capabilities.staticCatalog);    // true
console.log(client.capabilities.search);           // "crawl"
```

When the document has no `conformance`, `search` or `data` link either, no conformance request is made.
Relative links are resolved against the URL of the document that holds them.

The URL may be a static `collection.json`. The client then crawls that collection, and `client.collectionId` is
its id.

## How it is crawled

### Collections

`collections()`, `collection(id)` and their JSON forms find collections through `child` links, breadth first,
from the landing page.

- The listing stops at a collection: its children are not read. Set `crawl.nestedCollections: true` for a
  catalog that nests collections inside collections.
- Catalogs and collections are read once per client and kept. `reloadCollections()` forgets them.
- A collection asked for by id that the crawl did not reach fails with the code
  `catalog.collection-not-found`.

### Items

`search()` starts from the collections of the request, or from the landing page when the request names none. It
follows `item` links and `child` links, reads each item and tests it against the request.

- Items come in pages of `limit` items read (default: the client's `pageSize`, 50).
- The search stops after `maxItems` items kept or `maxScanned` items read (default 2000).
- Pages have no `matched` and no `next` cursor: such a search cannot be resumed.
- Items are not kept between searches: there can be many thousands. Each search reads them again.
- An item that names no `collection` gets the id of the collection it was found under.

`items(refs)` and `sampleItem(id)` use the same crawl, within the same limits. On a large catalog,
`items(refs)` can report an item as `missing` because the crawl stopped before reaching it.

### Item links, not built paths

On a static catalog the client requests only URLs that a document links to. It follows two relations: `child`
and `item`. It builds no URL from a collection id or an item id, and it follows no other relation.

An API is different: there the client reads a collection's items from its `items` link and, when the collection
has none, falls back to the usual path `{api}/collections/{id}/items`. A static catalog has no such fallback. An
item that no `item` link reaches (within the limits) is not found.

Every link the crawl follows goes through the same checks as any request: only http and https, `allowLink`, the
size limit. See [Security](security.md).

## Limits and `client.truncated`

The crawl is bounded by the `crawl` options of `connect`.

| Option | Default | Meaning |
|---|---|---|
| `maxDepth` | 4 | How many `child` links deep to follow, from the landing page (collections) or from a collection (items) |
| `maxDocuments` | 500 | Catalog and collection documents read at most, per listing or search. Items are not counted |
| `concurrency` | 8 | Documents requested at the same time |
| `onError` | `"skip"` | What a linked document that cannot be read does: `"skip"` or `"throw"` |
| `nestedCollections` | `false` | Whether listing collections looks inside collections for more |
| `linkBbox` | | The extent of a linked document, when the application knows it without reading it |

Items are bounded by the request: `maxScanned` (default 2000) and `maxItems`.

A listing that ends at a limit is not the whole catalog. `client.truncated` says so:

```ts
const client = await StacClient.connect(catalogUrl, {crawl: {maxDepth: 6, maxDocuments: 2000}});
const collections = await client.collections();

for (const t of client.truncated) {
    // {what: "collections", limit: "maxDocuments", value: 2000}
    show(`Only part of the ${t.what} was read: ${t.limit} is ${t.value}. Raise crawl.${t.limit} to read further.`);
}
```

| Field | Values |
|---|---|
| `what` | `"collections"` (a listing) or `"items"` (a search) |
| `limit` | `"maxDocuments"`, `"maxDepth"`, or `"maxCollections"` (a paged list of an API, cut at 10,000) |
| `value` | The value of that limit |

The list is empty when everything asked for was read. `reloadCollections()` clears it.

`truncated` does not report `maxScanned`. A search that stopped there shows it in its last page: `page.scanned`
has reached the request's `maxScanned`.

## `crawlProblems`

A document found through a link may fail to load: a 404, a file that is not JSON, a link to a scheme that is
not followed. With `crawl.onError: "skip"` (the default) the crawl leaves it out and goes on.
`client.crawlProblems` lists what was left out.

```ts
await client.search({collections: [collectionId], area}).collect();
for (const p of client.crawlProblems) console.warn(p.url, p.status ?? "", p.message);
```

Each entry has `url`, `message` (English) and `status` when the server answered with an error. There is one
entry per URL, and the list grows as listings and searches crawl further. It is empty for APIs.

With `crawl.onError: "throw"` the listing or search rejects with the `StacFinderError` of the first document
that fails.

The catalog itself, and the collections a search starts from, must always be readable: a failure there rejects
in both modes.

## What cannot be done

A static catalog applies nothing. Every part of a request is in `plan.clientApplies`, and `plan.serverApplies`
is empty.

```ts
const plan = client.plan({collections: [collectionId], area, datetime: "2024", where: {"eo:cloud_cover": {lt: 20}}});
console.log(plan.filterEncoding);                       // "client"
console.log(plan.serverApplies);                        // []
console.log(plan.clientApplies.map((p) => p.part));     // ["collections", "datetime", "area", "filter"]
console.log(plan.degradations.map((d) => d.kind));      // ["static-catalog", "filter-client-side"]
```

| Part of the request | On a static catalog |
|---|---|
| `collections`, `ids`, `datetime`, `exceptDatetime`, `area`, `where`, `filter` | Tested on the client, on every item read |
| `sortby` | Dropped (`sort-dropped`). Items come in the order the crawl finds them |
| `fields` | Dropped (`fields-dropped`). Items are read whole |
| `q` | Dropped (`q-dropped`). Free text is not tested on the client |
| `matched()` | Undefined: nobody knows the total without reading everything |
| `resume(cursor)` | Not possible: pages have no cursor |
| Queryables | From the collection's summaries only |
| `dateRange`, `timeExtent({exact: true})` | The declared periods of the collections, not the first and last items |
| Collection filters | All tested on the client. There is no server step |

`check` and `select` work as on an API. `select` reads full items, since there is no Fields extension.

## Performance expectations

Each document is one HTTP request. A search of a static catalog reads the catalogs and collections on the way
(once per client) and then every item it tests.

- With the defaults, a listing or a search reads at most 500 catalog and collection documents, and a search at
  most 2000 items, eight requests at a time.
- The filter does not reduce the number of requests. An item must be read before it can be tested.
- A narrow `datetime` or `where` therefore costs as much as a wide one. A narrow `area` can cost less: see
  below.
- The second search is cheaper than the first by the catalogs and collections, not by the items.

Three things make a crawl cheaper.

**Name the collections.** A search that names its collections starts there instead of at the landing page.

**Let the area prune.** A child that declares an extent (a collection) outside the search area is not crawled
further. Catalogs often split their items into sub-catalogs that declare no extent. When the application can
tell the extent of a link without reading it, `crawl.linkBbox` says so, and links that miss the area are not
followed:

```ts
// A catalog that names its sub-catalogs after their 10-degree block: "p30_m120" is 30..40 N, 120..110 W.
const client = await StacClient.connect(catalogUrl, {
    crawl: {
        linkBbox: (link) => {
            const m = /^([pm])(\d+)_([pm])(\d+)$/.exec(link.title ?? "");
            if (!m) return undefined;                        // unknown: the link is followed
            const lat = (m[1] === "m" ? -1 : 1) * Number(m[2]), lon = (m[3] === "m" ? -1 : 1) * Number(m[4]);
            return [lon, lat, lon + 10, lat + 10];
        },
    },
});
const search = client.search({area}, {onProgress: (p) => show(`${p.scanned} read, ${p.pruned ?? 0} links skipped`)});
```

**Pace the requests.** A host that limits request rates answers 429. `pacing: {maxConcurrent, minIntervalMs}`
spaces the requests per origin.

When the application already has the items (a file of items, an index it can read), pass them as an
`ItemSource` to `search` instead of crawling: see [Searching](searching.md#items-of-your-own). stac-finder does
not read GeoParquet item indexes itself in 1.0.

## Credentials

The origin rule applies as on an API: `credentials`, `requestHeaders` and `requestParameters` go only to the
origin of the URL given to `connect`. A static catalog often links to documents on another host (a bucket per
collection). Those are read without the options. An `access` hook decides per request instead: see
[Authentication](authentication.md).

## Not in 1.0

- Reading GeoParquet item indexes.
- Free-text search (`q`) on a static catalog.
