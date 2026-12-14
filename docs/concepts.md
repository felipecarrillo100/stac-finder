# Concepts

STAC in one page, for a developer who builds maps, and how stac-finder maps onto it.

## STAC in one page

STAC (SpatioTemporal Asset Catalog) is a way to publish geospatial data as JSON documents that link to each
other. There are four kinds of document and two kinds of pointer.

| Term | What it is | In a map application |
|---|---|---|
| **Catalog** | A folder: a document whose links lead to other catalogs, collections and items | The entry point: the URL the user types |
| **Collection** | A dataset: a catalog with an extent in space and time, a licence and a description of its items | "Sentinel-2 Level 2A", "swissALTI3D": what the user chooses |
| **Item** | One scene or tile: a GeoJSON Feature with a footprint, a time and assets | A candidate for a layer; its `geometry` is the outline to draw |
| **Asset** | A file or a service that belongs to an item or a collection: an `href`, a media type, roles | What a reader opens: a GeoTIFF, a Zarr store, a thumbnail |
| **Link** | A pointer from one document to another, with a relation: `child`, `item`, `next`, `search`, `self` | How the client moves through the catalog |

An item looks like this, shortened:

```json
{
  "type": "Feature",
  "id": "S2B_33TWL_20240714_0_L2A",
  "collection": "sentinel-2-c1-l2a",
  "bbox": [14.9, 45.0, 16.4, 46.0],
  "geometry": {"type": "Polygon", "coordinates": [[[14.9, 45.0], [16.4, 45.0], [16.4, 46.0], [14.9, 46.0], [14.9, 45.0]]]},
  "properties": {"datetime": "2024-07-14T10:02:31Z", "eo:cloud_cover": 3.2},
  "assets": {
    "red": {"href": "https://example.com/B04.tif", "type": "image/tiff; application=geotiff; profile=cloud-optimized", "roles": ["data"]}
  },
  "links": [{"rel": "self", "href": "https://example.com/items/S2B_33TWL_20240714_0_L2A"}]
}
```

### API or static catalog

A catalog is published in one of two ways. The documents are the same; what differs is who does the searching.

| | STAC API | Static catalog |
|---|---|---|
| What it is | A server with endpoints: `/collections`, `/search` | JSON files on a web server or in a bucket |
| How items are found | The server searches: area, period, filters, sorting, paging | The client follows `child` and `item` links and tests each item itself |
| What it declares | Conformance classes: which extensions it supports | Nothing: there is no server to ask |
| Cost of a search | A few requests | One request per catalog, collection and item read |

Between the two there are servers that list collections and their items (OGC API Features) but have no STAC item
search. stac-finder searches those one collection at a time, with the area and the period on the server and the
rest on the client.

`client.capabilities.search` is the one answer to "can I search this, and how":

| Value | Meaning |
|---|---|
| `"item-search"` | A STAC API with item search |
| `"collection-items"` | A server without item search: the collection's items endpoint is read |
| `"crawl"` | A static catalog, crawled through its links: see [Static catalogs](static-catalogs.md) |
| `"none"` | Not a catalog that can be searched |

## Connecting

`StacClient.connect(url)` reads the landing page, and the conformance classes when the landing page does not list
them. The URL may be a STAC API, a static catalog (`catalog.json`) or a collection.

```ts
import {StacClient} from "stac-finder";

const client = await StacClient.connect("https://planetarycomputer.microsoft.com/api/stac/v1");
console.log(client.landing.title, client.capabilities.search);     // "item-search"
console.log(client.capabilities.filter?.cql2Json, client.capabilities.sort, client.capabilities.staticCatalog);
```

With a collection URL, the client is of the API that serves the collection, and `client.collectionId` is the id of
that collection, for a user interface to preselect.

`client.capabilities` is what the server **declares**. It is read once, at `connect`, and does not change.

## The server profile

Servers do not always do what they declare. One declares CQL2 and ignores the filter; another refuses pages
above 200 items; a third accepts POST in its documents and answers 405. The client notices these while it works
and keeps them in `client.profile`: what the server was **seen** to do.

| Field | Values | Meaning |
|---|---|---|
| `version` | `1` | The version of the saved shape |
| `url` | string | The API the profile belongs to |
| `learnedAt` | ISO 8601 | When the profile last changed |
| `filterApplied` | `"yes"`, `"no"`, `"unknown"` | CQL2 filters: applied as declared, found ignored, or not seen yet |
| `queryApplied` | `"yes"`, `"no"`, `"unknown"` | The same for the Query extension |
| `sortApplied` | `"yes"`, `"no"`, `"unknown"` | Whether the first page came in the order asked for |
| `fieldsApplied` | `"yes"`, `"no"`, `"unknown"` | Whether the Fields extension gave usable items to `select` |
| `maxLimit` | number, optional | The largest page size the server accepted after it refused one |
| `counts` | `"numberMatched"`, `"context"`, `"none"`, `"unknown"` | How the server reports totals |
| `postToGet` | boolean | A POST search was refused: GET is used from then on |
| `trailingSlash` | boolean | The landing page needs a trailing slash |

The four `...Applied` fields all read the same way: `"yes"`, `"no"` or `"unknown"`. `"unknown"` means not seen yet, not no.

### What the server does: declared, learned, and said

Three places answer "does this server do it?", and they differ in what they know. **`client.capabilities`** is what the server
*declares* (its conformance classes and links). **`client.profile`** is what it was *seen to do*. **`search.plan`** (and each page's `plan`)
says what *this search* did about it: what ran on the server, what ran in the client, and every degradation.

| Question | Declared (`client.capabilities`) | Learned (`client.profile`) | Said by the search (`search.plan`, `page`) |
|---|---|---|---|
| Does it apply my CQL2 filter? | `filter`, with `filter.conformance` | `filterApplied` | `serverApplies` and `clientApplies` (part `filter`); degradations `filter-client-side`, `filter-split`, `filter-refused`, `filter-inexact` |
| The Query extension? | `query` | `queryApplied` | `filter-via-query` |
| Does it sort? | `sort` | `sortApplied` | `sort-dropped`, `sort-ignored` |
| Does it trim items to the fields asked? | `fields` | `fieldsApplied` | `fields-dropped` |
| Does it report totals? | | `counts` | `page.matched` |
| POST or GET? | `searchMethods` | `postToGet` | `plan.http.method` |
| What page size does it take? | | `maxLimit` | `limit-clamped` |

Declared is a hint and learned is the evidence: where they disagree (a server declares CQL2 and `filterApplied` is `"no"`), the client
follows what it saw, and the plan says it did. To tell an empty result that came from a server that ignored your filter from one that has
nothing to show, see [Troubleshooting](troubleshooting.md#a-search-returns-fewer-items-than-expected).

The profile is plain JSON. Save it and pass it to the next `connect`, so a later session does not rediscover
the same things. `onProfileChange` calls a listener when the client learnt something new, not on every search.

```ts
const key = `stac-profile:${catalogUrl}`;
const saved = localStorage.getItem(key);
const client = await StacClient.connect(catalogUrl, {profile: saved ? JSON.parse(saved) : undefined});

const stop = client.onProfileChange((profile) => localStorage.setItem(key, JSON.stringify(profile)));
// later: stop() removes the listener
```

`connect` uses a saved profile only when its `url` is this API's URL and its `version` is the one the library
reads. A profile saved by 0.x (before profiles had a version) is converted. A profile of another version is
ignored, and the client learns again.

## The plan

A search request says what to find. It does not depend on the server:

```ts
const request: StacSearchRequest = {
    collections: [collectionId],
    area,
    datetime: "2024",
    where: {"eo:cloud_cover": {lt: 20}},
};
const plan = client.plan(request);    // no request is sent
```

The plan is that request compiled for this server, from its capabilities and its profile. It has three lists.

| Field | What it holds |
|---|---|
| `serverApplies` | The parts the server is sent and applies, as `{part, detail?}` |
| `clientApplies` | The parts the client tests on the items the server returns, as `{part, detail?}` |
| `degradations` | Every difference between what was asked and what is sent, each with a `kind` |

Other fields: `http` (the request of the first page), `filterEncoding`, `serverFilter` and `clientFilter` (the
CQL2 on each side), and `code` (the same request as `curl` and `fetch` code, with header values shown as
`<redacted>`).

`part` is one of `"collections"`, `"ids"`, `"datetime"`, `"except-datetime"`, `"bbox"`, `"intersects"`, `"area"`,
`"geometry"`, `"filter"`, `"query"`, `"sortby"`, `"fields"`, `"q"`. The list may grow in a minor version.
`detail` says more where there is more to say: `"cql2-json"` or `"cql2-text"` for a filter, `"of-geometry"` for a
bbox that stands in for a geometry.

```ts
const plan = client.plan({collections: [collectionId], area: drawnPolygon, where: {"eo:cloud_cover": {lt: 20}}});

for (const p of plan.serverApplies) console.log("server:", p.part, p.detail ?? "");
for (const p of plan.clientApplies) console.log("client:", p.part, p.detail ?? "");

for (const d of plan.degradations) {
    switch (d.kind) {
        case "filter-client-side": show(`The filter runs here, on at most ${d.maxScanned} items: ${d.reason}`); break;
        case "area-as-bbox": show("The server gets the bounding box; the shape is tested here."); break;
        case "limit-clamped": show(`Pages of ${d.to} items instead of ${d.from}.`); break;
        default: show(d.kind);          // a kind added in a later version
    }
}

const words = describePlan(plan);       // {server: ["collections", "filter (cql2-json)", ...], client: [...]}
```

`describePlan(plan)` gives the two lists as English words, for display. An application that translates uses the
parts themselves.

### What the client applies costs items

A part in `clientApplies` is tested on items the server already sent. The server's pages therefore hold items
that are then left out, and a search reads more than it keeps. The request's `maxScanned` (default 2000) bounds
how many items are read. `SearchPage.rejected` counts what was left out and why. A static catalog applies
nothing: everything is in `clientApplies`.

### Degradations

| Kind | Meaning |
|---|---|
| `filter-via-query` | The predicates go through the Query extension instead of CQL2 |
| `filter-client-side` | The predicates are tested by the client, up to `maxScanned` items |
| `filter-split` | The server applies the parts of the filter it supports; the client tests the others |
| `filter-refused` | The server answered the filter with HTTP 400: the next encoding is used |
| `filter-inexact` | The server applies the filter loosely: every item is tested on the client too |
| `operators-rewritten` | `in` and `between` were written as basic comparisons |
| `area-as-bbox` | A geometry is sent as its bbox and tested on the client |
| `sort-dropped`, `fields-dropped`, `q-dropped` | A part the server does not support was left out |
| `sort-ignored` | `sortby` was sent, but the first page was not in that order |
| `limit-clamped` | The page size was lowered to the largest the server accepted |
| `datetime-normalised` | The datetime was rewritten to the full RFC 3339 interval that is sent |
| `collection-items` | No item search: the collection's items endpoint is read and filtered on the client |
| `static-catalog` | No server search at all: links are followed and each item is tested on the client |
| `item-source` | The items come from an `ItemSource` of the application |

The plan of a search can change while it runs: when the first page shows that the server ignored a filter, the
search is planned again. `search.plan`, and the `plan` of each page, say what was used.

## Problems and errors

The library reports trouble in two ways.

| | Problem | Error |
|---|---|---|
| Type | `StacFinderProblem` | `StacFinderError` |
| What it is | Something wrong, or doubtful, in what the application passed | A catalog, a request or its data failed |
| How it arrives | In a list: the result of `check`, `StacSelectionResult.problems`, `error.problems` | Thrown, or a rejected promise |
| Fields | `code`, `params`, `path`, `severity`, `message` | `code`, `params`, `problems`, `status?`, `url?`, `body?`, `cause`, `message` |
| Severity | `"error"`: it cannot work as given. `"warning"`: it works, perhaps not as expected | Always fatal for the call |

`check` makes no request and never throws for a selection that does not fit: it returns the problems. `select`
rejects when the selection has a problem of severity `"error"` (code `selection.invalid`), and when no item is
left after picking (`select.no-item`); both errors carry the problems. Warnings come back in the result.

```ts
const problems = client.check({collection: collectionId, area, datetime: "2031"});
const errors = problems.filter((p) => p.severity === "error");
if (errors.length) show(errors.map((p) => `${p.path}: ${translate(p.code, p.params)}`));
```

Both carry a `code` and `params` beside the English `message`. Show your own text for a code; keep `message` for
logs and for codes you do not know. The codes are listed in [Troubleshooting](troubleshooting.md#codes).

Two things are not a `StacFinderError`: a misuse of the API itself (a `RangeError` or a `TypeError`: a name removed since 0.x, a
selection with `bands`, options in the wrong form; a programmer's mistake, not a check of your data: see [`check`](searching.md#check)), and an aborted request (the promise rejects with the signal's reason; see below).

### Cancelling a request

A call that reads from the network takes an `AbortSignal` in its options: `search` and `resume` (then `pages`,
`items` and `collect` reject), `select`, `dateRange`, `timeExtent`, `collectionsMediaTypes`, `probeAssetSize`, and the
`sign` of a signer. Aborting stops the requests under way, and also a wait before a retry or for the pacing of an
origin: nothing outlives the request.

The promise then rejects with **the signal's reason**, whatever it is: a `DOMException` named `AbortError` for
`controller.abort()`, a `TimeoutError` for `AbortSignal.timeout(ms)`, or the value you passed to `abort(reason)`. It is not a
`StacFinderError`, so it has no `code`. Test the signal, not the error, to tell a cancellation from a failure:

```ts
const controller = new AbortController();      // a Cancel button calls controller.abort()
try {
    const found = await client.select({...selection}, {signal: controller.signal});
    show(found.items);
} catch (e) {
    if (controller.signal.aborted) return;      // cancelled: not an error to show or to log
    if (e instanceof StacFinderError) show(translate(e.code, e.params));
    else throw e;
}
```

A signal that is already aborted rejects the call before any request is sent. Aborting after the call has finished
does nothing. A search that was cancelled has read pages that you may already have used; start a new search, or
`resume` from the last page's `next` cursor, to continue.

## Next

- [Searching](searching.md): every field of a request and a page.
- [Authentication](authentication.md): credentials and signers.
- [Static catalogs](static-catalogs.md): what a crawl costs.
