# Searching

Collections, search requests, pages, cursors, and picking items. For the ideas behind the plan and the profile,
see [Concepts](concepts.md).

## Collections

Four methods, two layers.

| Method | Returns | Use it for |
|---|---|---|
| `collections(filter?)` | `CollectionSummary[]` | A list to choose from: id, title, extent, bands, media types, services |
| `collection(id)` | `CollectionDetails` | One collection: the summary plus queryables, data assets and the JSON |
| `collectionsJson(filter?)` | `StacCollectionJson[]` | The catalog's own JSON, all of it or what a filter keeps |
| `collectionJson(id)` | `StacCollectionJson` | The JSON of one collection, with links and hrefs made absolute |

```ts
const list = await client.collections({
    area: [-10, 35, 5, 44],
    datetime: "2024",
    q: "sentinel",
    mediaTypes: ["image/tiff; application=geotiff; profile=cloud-optimized"],
    regional: true,
    include: ["sentinel-2-l2a"],          // keep this one whatever the other tests say
});

const details = await client.collection(list[0].id);
const json = await client.collectionJson(list[0].id);
console.log(details.interval, details.queryables.map((q) => q.name), json.license);
```

`details.queryables` are the properties a search can filter on: the server's queryables endpoint, else the collection's summaries (`source` says which; `type` is the
server's, or, from summaries, the type of the values). **Since 1.3.0** a server that declares no Filter extension but advertises a `queryables` link is asked
too (Earth Search declares only Query and serves `eo:cloud_cover` there), which costs **one more request** the first time a collection is described, kept for the
next. Such a server lists only some of what it filters on (Earth Search's endpoint holds `eo:cloud_cover` alone, its Query extension takes any
property), so the endpoint's properties come first and the summaries' others follow, with `source: "summaries"`. A property the server gives only as a `$ref` into a STAC extension's schema (`eo:cloud_cover`) gets its `type` from a short built-in table, without a request; a
field not in the table has no `type`.

### The filter

Every part of a `CollectionFilter` is optional. An empty filter keeps every collection.

| Field | Test |
|---|---|
| `area` | The collection's bbox intersects the area. A geometry counts by its bbox |
| `datetime` | The collection's period overlaps it. Any `DatetimeInput` (see below) |
| `exceptDatetime` | Drops a collection whose whole declared period lies inside one of these periods |
| `q` | Case-insensitive substring of the id, title, description or a keyword |
| `mediaTypes` | The collection's `item_assets` have a data asset of one of these media types |
| `mediaTypesUnsure` | `"keep"` (default) or `"drop"` the collections without `item_assets`, which cannot be judged |
| `regional` | Drops collections whose extent is the whole world |
| `server` | `false` skips the server step. Default `true` |
| `onServer` | Called with what the server step did: the parameters sent, the URL, the count or the error |

A collection that declares no extent in space or time passes the corresponding test.

When the server declares STAC Collection Search, `area` and `datetime` are sent to it first. Every test then
runs again in the client, on what the server returned. A server that filters loosely, or ignores a parameter,
gives the same result as one that filters exactly. `q` is never sent to the server: servers match whole words,
and the test here is a substring.

Collections are read once and kept for the life of the client. `reloadCollections()` forgets them.

`collections(filter)` takes one more field, `include`: ids to keep whatever the other tests say.

### When the list is cut

A paged list of collections is read up to 10,000 collections. The crawl of a static catalog stops at its limits.
`client.truncated` says when a listing was cut:

```ts
await client.collections();
for (const t of client.truncated) show(`The list of ${t.what} was cut at ${t.limit} = ${t.value}`);
// {what: "collections", limit: "maxDocuments", value: 500}
```

It is empty when everything asked for was read. `limit` is `"maxDocuments"`, `"maxDepth"` or `"maxCollections"`.
See [Static catalogs](static-catalogs.md) for the crawl limits.

## The search request

`client.search(request)` starts a search. Nothing is requested until its pages are read.

```ts
const search = client.search({
    collections: [collectionId],
    area: [14.9, 45.0, 15.4, 45.4],
    datetime: "2024-07",
    where: {"eo:cloud_cover": {lt: 20}, platform: {in: ["sentinel-2a", "sentinel-2b"]}},
    sortby: [{field: "eo:cloud_cover", direction: "asc"}],
    limit: 100,
    maxItems: 300,
});
```

| Field | Meaning | Default |
|---|---|---|
| `collections` | Collection ids to search in | All collections of the API |
| `ids` | Item ids to return | |
| `area` | A bbox or a GeoJSON geometry, in longitude and latitude | No limit in space |
| `datetime` | An instant or an interval: a `DatetimeInput` | No limit in time |
| `exceptDatetime` | Periods to leave out, each a `DatetimeInput` | |
| `where` | Property comparisons, by property name | |
| `filter` | A CQL2 JSON expression, ANDed with `where` | |
| `query` | A raw Query extension object, sent as given | |
| `q` | Free text. Dropped when the server has no free-text search | |
| `sortby` | `[{field, direction}]`, most significant first | The server's order |
| `fields` | `{include, exclude}` of the Fields extension. Dropped when unsupported | |
| `limit` | Page size | The client's `pageSize` (50) |
| `maxItems` | Stop after this many items kept | No limit |
| `maxScanned` | Stop after this many items read | 2000 |
| `maxPages` | Stop after this many pages | 1000 |
| `extra` | Vendor parameters, passed through unchanged | |

`search()` never throws at once. A request that cannot be planned (a server without search, a filter that cannot
be read) fails when its pages are read, like every other failure.

### `area`

| Form | Example | What the server is sent |
|---|---|---|
| Bbox, 4 numbers | `[west, south, east, north]` | `bbox` |
| Bbox with heights, 6 numbers | `[west, south, lowest, east, north, highest]` | `bbox`, as given |
| Any GeoJSON geometry | `{type: "Polygon", coordinates: [...]}` | `intersects` with POST; with GET, its bbox |

Coordinates are longitude and latitude in degrees (WGS 84).

A geometry is sent as `intersects` only in a POST search of a STAC item search endpoint. `intersects` over GET is
not in 1.0: in a GET search the server is sent the bbox of the geometry (`{part: "bbox", detail: "of-geometry"}`,
degradation `area-as-bbox`), and the client tests the shape on the items returned (`{part: "geometry"}`).

What the client tests, when it tests an area:

- A polygon or multipolygon is tested by its shape. The test is approximate: the bounding boxes must overlap,
  and either a vertex of the item's footprint lies in the area or a point of a 32 by 32 grid over the area lies
  in the footprint. A thin overlap that contains neither can be missed.
- A point, a line and a bbox with heights are tested by their bounding box.
- An item without a footprint never matches an area.

The client tests the area on a static catalog (always), on a collection's items endpoint (a geometry, after the
server applied its bbox) and in a GET search with a geometry.

### `datetime`

One type, `DatetimeInput`, wherever the library takes a date: collection filters, searches and selections.

| Form | Example | Meaning |
|---|---|---|
| Year | `"2024"` | The whole year |
| Month | `"2024-06"` | The whole month |
| Day | `"2024-06-15"` | The whole day, in UTC |
| Date-time | `"2024-06-15T10:30:00Z"` | An instant. Without a zone it is taken as UTC |
| `Date` | `new Date()` | An instant |
| Interval string | `"2018/2026"`, `"2024-01-01/.."` | An interval; each end expanded as above, `..` or nothing for an open end |
| Pair | `["2024-01-01", "2024-03-31"]`, `["2018", null]` | An interval; `null` for an open end; each end a string or a `Date` |

A partial date at the start of an interval is the first instant of its period; at the end, the last millisecond.
`["2018", "2026"]` runs from the start of 2018 to the end of 2026.

An item matches by its `start_datetime` and `end_datetime`, else its `datetime`.

`exceptDatetime` takes a list of periods in the same forms. An item is left out when its time overlaps one of
them. STAC's `datetime` parameter takes one interval only, so the periods go to the server as a CQL2 filter where
the server has CQL2, and the client tests them exactly in every case (`{part: "except-datetime"}`).

### `where`, `filter` and CQL2

`where` is the portable form: comparisons by property name.

| Operator | Meaning |
|---|---|
| `eq`, `neq` | Equal, not equal |
| `lt`, `lte`, `gt`, `gte` | Less than, less than or equal, greater than, greater than or equal |
| `in` | Equal to one of a list |
| `between` | Between `[low, high]`, both inclusive |
| `like` | A CQL2 `like` pattern: `%` for any run of characters, `_` for one |

`filter` is a CQL2 JSON expression, for what `where` cannot say. It is ANDed with `where`.

```ts
const filter: Cql2Json = {op: "or", args: [
    {op: "<", args: [{property: "eo:cloud_cover"}, 10]},
    {op: "=", args: [{property: "platform"}, "sentinel-2b"]},
]};
const search = client.search({collections: [collectionId], where: {"view:off_nadir": {lte: 5}}, filter});
console.log(toCql2Text(filter));     // the same filter as CQL2 text, for display
```

CQL2 text is read into CQL2 JSON with `fromText` of `ogc-cql2/parse`.

#### How the encoding is chosen

The plan takes the first of these that the server can use (`plan.filterEncoding`):

| Order | Encoding | Used when |
|---|---|---|
| 1 | `"cql2-json"` | The server declares the Filter extension with CQL2 JSON, and POST is allowed |
| 2 | `"cql2-text"` | The server declares CQL2 text. Sent with GET |
| 3 | `"query"` | The server declares the Query extension, and the request has `where` without `filter` (or a raw `query`). `like` has no Query form |
| 4 | `"client"` | Nothing usable on the server: the client tests the items returned |

`"none"` means the request has no predicates.

Two things narrow what the server is sent:

- **The profile.** A server that was seen to ignore CQL2 (`profile.filterApplied === "no"`) is not sent CQL2
  again; the same for the Query extension.
- **A split.** With CQL2, each part of the top-level AND goes to the server only when the server declares the
  CQL2 classes it needs. For a search of one collection, the collection's queryables count too. The other parts
  stay on the client (`plan.clientFilter`, degradation `filter-split`).

The old CQL JSON (`filter:cql-json`, before CQL2) is not taken for CQL2 JSON: such a server is sent CQL2 text when
it takes that, else the filter is tested on the client.

#### How it falls back

Unless the client option `verify` is `"never"`, the first page is checked against the filter that was sent.

| What the first page shows | What happens | In the plan |
|---|---|---|
| HTTP 400 for a CQL2 filter | The next encoding is tried | `filter-refused` |
| Most items fail the filter (page of 5 items or more) | The server ignored it. The profile learns `"no"`, the search is planned again with the next encoding and restarted | The new plan |
| A few items fail it, or the page is too small to tell | The filter stays on the server and every item is tested on the client too. Nothing is learned | `filter-inexact` |
| No item fails it | The profile learns `"yes"` | |

A POST search answered with 405 is sent again as GET. A page size the server refuses is replaced by the maximum
it names in its answer, else halved (`profile.maxLimit`).

A filter that cannot be read at all fails with the code `filter.invalid`.

Filters on OGC API Features items endpoints are not in 1.0. On a server without STAC item search
(`capabilities.search === "collection-items"`) the server gets `bbox`, `datetime` and `limit`; `where`, `filter`,
`ids` and the shape of a geometry are tested on the client. Such a search takes exactly one collection.

### `sortby`

`[{field: "datetime", direction: "desc"}]`. The field is a property name; `properties.` is added for the server
unless the name is `id`, `collection` or already prefixed.

A server without the Sort extension is not sent `sortby` (degradation `sort-dropped`): the items come in the
server's order. Where it was sent, the first page is checked: when it is not in that order, the plan says
`sort-ignored` and the profile remembers it. The client does not sort the items itself.

### `limit`, `maxItems`, `maxScanned`, `maxPages`

- `limit` is the page size asked of the server. It is clamped to `profile.maxLimit` (degradation
  `limit-clamped`).
- `maxItems` counts the items kept, across pages.
- `maxScanned` counts the items read, kept or not. It bounds what client-side tests cost.
- `maxPages` counts pages, whatever they hold. It guards against a server whose pages never end.

## Reading the results

| Method | Returns | Notes |
|---|---|---|
| `search.pages()` | An async generator of `SearchPage` | Follows the server's `next` links |
| `search.items()` | An async generator of items | The items of every page, one by one |
| `search.collect(max?)` | A promise of an array of items | Up to `max`, or the request's limits |
| `search.matched()` | A promise of `{value, exact}` or `undefined` | The server's total, from the first page |
| `search.plan` | `SearchPlan` | The plan in use, of the latest reading |
| `search.rejected` | `Record<string, number>` | What the client left out, of the latest reading |

**Each call of `pages()`, `items()` or `collect()` is a fresh run**: it starts the requests again from the first
page, with a state of its own. Two readings at once do not disturb each other. To read once and use the items
twice, keep the array `collect()` returns.

`matched()` requests the first page once; a later reading of the pages reuses that answer. After a failure it
asks again.

```ts
const search = client.search({collections: [collectionId], area, datetime: "2024"});

const total = await search.matched();
if (total) show(`${total.exact ? "" : "at most "}${total.value} items`);

for await (const page of search.pages()) {
    show(`page ${page.index}: kept ${page.items.length} of ${page.returned}; ${page.scanned} read so far`);
    show(page.footprints());                          // a GeoJSON FeatureCollection, for the map
    if (page.stopped) show(`The search was ended early: ${page.stopped}`);
}
```

### Counting without reading

To show "N items" (on a collection card, in a results line, over a time slider) without reading the items, ask for one and read the
total the server reports:

```ts
const total = await client.search({collections: [collectionId], area, datetime: "2024", limit: 1}).matched();
show(total ? `${total.exact ? "" : "at most "}${total.value} items` : "number of items unknown");
```

It is one request for one item: `matched()` stops at the first page and does not read the others. What to know:

- **Ask for `limit: 1`, not `limit: 0`.** Servers disagree about 0: in a measurement of six OGC API servers, four refused it (HTTP 400), one
  answered with everything, and one accepted it. A page of one item is accepted everywhere. Without a `limit` the first page is the default
  size (50), and costs more.
- **`undefined` means unknown, not zero.** Some servers report no total (`client.profile.counts` is `"none"` once the client has seen one, as with
  Planetary Computer and swisstopo in [the compatibility matrix](compatibility.md)), and a static catalog reports none (there is nothing
  to count there, and its first page still reads documents). Show that the number is unknown. A search that finds nothing on a server that reports totals gives `{value: 0, exact: true}`.
- **`exact: false` is an upper bound.** The client tests part of the request itself when the server cannot (a filter it does not apply, a polygon
  sent as its bbox): the server's total counts items the client then leaves out. Show "at most N". Do not add the totals of several searches
  and present the sum as exact.
- **The first count of a filtered search in one collection can cost a second request**: the collection's queryables are read once to decide what
  the server is sent, and kept for the next search.
- **Count several collections side by side**, and keep the client's pacing in mind (`pacing.maxConcurrent`, [Troubleshooting](troubleshooting.md#429-and-retries)). A `signal` cancels them all:

```ts
const stop = new AbortController();
const counts = await Promise.all(collections.map((c) =>
    client.search({collections: [c.id], limit: 1}, {signal: stop.signal}).matched()));
// a Cancel button calls stop.abort(); the promise then rejects with the signal's reason
```

### `SearchPage`

| Field | Meaning |
|---|---|
| `items` | The items of the page that satisfy the request, after the client's tests |
| `index` | The page number in this run, from 0 |
| `returned` | How many items the server returned in this page, before the client's tests |
| `scanned` | Items read so far in this run |
| `matched` | `{value, exact}` when the server reports a total. `exact` is false when the client filters: the total is then an upper bound |
| `rejected` | What the client left out so far in this run, counted per requirement |
| `plan` | The plan in use. Its `http` and `code` are the request of the **first** page, on every page (see below for a later one) |
| `next` | The cursor of the next page. Undefined on the last page, when `maxItems` or `maxScanned` was reached, and when the search was stopped |
| `stopped` | Why the client did not take a next page the server offered |
| `footprints()` | The footprints of the page's items, as a GeoJSON FeatureCollection. A method: see "A page as plain data" below |

Each footprint is a GeoJSON Feature whose `properties` hold `key`, `id`, `collection`, `datetime`, `eo:cloud_cover`, `thumbnail`
and `footprint`. **`footprint` says what the shape is**: `"geometry"` for the item's own outline, `"bbox"` for the box
computed from its bbox when the item has no geometry, and `"none"` when it has neither (the shape is then empty). Draw a
`"bbox"` footprint differently from an outline, or say so: a rectangle is not the shape of a scene. Other values may be
added, so tolerate one you do not know. `thumbnail` is the picture of the item a browser can show, found under the keys catalogs
use (`thumbnail`, `preview`, `rendered_preview`, `browse`, an asset with the role `thumbnail` or `overview`); it is not signed. The
rule is `thumbnailOf` of `stac-finder/toolkit`, which is not frozen because the list of keys grows with the catalogs.

`rejected` is keyed by requirement: `collections`, `ids`, `datetime`, `exceptDatetime`, `area`,
`where.{property}`, or `filter`. Each item counts once, for the first requirement it fails. Only what the client
tests is counted: what the server filters out is never seen.

`stopped` is set on the last page when the server offered a next page and the client did not take it:

| Value | Meaning |
|---|---|
| `"repeat"` | The next link leads to a request this run already made |
| `"empty-pages"` | Five pages in a row held no items |
| `"max-pages"` | The request's `maxPages` was reached |

The items found so far are complete up to that page; more may exist. An ordinary end has no `stopped`. More
values may be added in a minor version.

## Resuming with a cursor

`page.next` is a `PageCursor`: plain JSON with a `version`, the original `request`, the HTTP request of the next
page (`next`) and the filter `encoding` in use. Save it, and continue later with `client.resume(cursor)`.

```ts
let cursor: PageCursor | undefined;
for await (const page of client.search({collections: [collectionId], area}).pages()) {
    cursor = page.next;
    break;                                            // the first page only
}
sessionStorage.setItem("cursor", JSON.stringify(cursor));

// Later, perhaps after a reload:
const saved = JSON.parse(sessionStorage.getItem("cursor") ?? "null");
if (saved) {
    for await (const page of client.resume(saved).pages()) show(page.items.length);
}
```

- A resumed search starts at the cursor's request. Its first page is not verified again, and it does not fall
  back to an encoding before the cursor's.
- `resume` refuses a cursor of another version, or a value that is not a cursor, with a `StacFinderError` of
  code `cursor.version`. It throws at once.
- A search of a static catalog, or over an `ItemSource`, has no cursor: it cannot be resumed.

## Items by id

`client.items(refs)` reads items by collection and id. It returns `{items, missing}`: the items found, in the
order of the references, and the references no item was found for. An item that is not there is not an error.

```ts
const {items, missing} = await client.items([
    {collection: "sentinel-2-l2a", id: "S2B_33TWL_20240714_0_L2A"},
    {collection: "sentinel-2-l2a", id: "S2A_33TWL_20240709_0_L2A"},
]);
if (missing.length) show(`No longer in the catalog: ${missing.map((r) => r.id).join(", ")}`);
```

Items are requested eight at a time. The answer has the same shape on an API and on a static catalog.

## Items of your own

`client.search(request, {source})` tests the items of an `ItemSource` against the request, instead of asking the
server. Use it for a file of items, or for an index the application can read. stac-finder does not read
GeoParquet item indexes itself in 1.0.

```ts
const source: ItemSource = async function* () {
    for (let i = 0; i < allItems.length; i += 500) yield allItems.slice(i, i + 500);
};
const items = await client.search({area, datetime: "2024", where: {"eo:cloud_cover": {lt: 20}}}, {source}).collect();
```

## Checking and selecting

A `StacSelection` says what you want from one collection.

| Field | Meaning |
|---|---|
| `collection` | The collection id. Required |
| `area`, `datetime`, `exceptDatetime`, `where`, `filter` | As in a search request |
| `maxCloud` | Shorthand for `where: {"eo:cloud_cover": {lt: maxCloud}}` |
| `requireBands` | Band roles the selection is only good with: `["red", "nir"]`. A check, not a filter |
| `mediaTypes` | Media types an item must have a data asset of. Tested on the client |
| `maxItems` | Stop after this many items: 1 to 1000. Default 400 |
| `maxScanned` | Read at most this many items. Default 10,000 |
| `fullItems` | Read every item in full while searching. Default false |

#### The request that fetched a page

`page.plan` is the plan in use: its `http` (method, URL, headers, body) and `code.curl` are the request of the **first**
page, whatever the page. The request that fetched a later page is `next.next` of the page before it, with the
server's token in its body:

```ts
const pages: SearchPage[] = [];
for await (const page of client.search({collections: ["sentinel-2-l2a"], limit: 50}).pages()) pages.push(page);
const first = pages[0].plan.http;              // what page 0 was asked with
const second = pages[0].next?.next;            // what page 1 was asked with: {method, url, headers, body}
console.log(first.method, first.url, second?.body);
```

For the request as `curl` or `fetch` code, to copy, `requestCode` of `stac-finder/toolkit` (not frozen) takes either: `requestCode(pages[0].plan.http)` is `plan.code`, and
`requestCode(pages[0].next!.next).curl` is the request of the second page, token included. No header value is written.

#### A page as plain data

A page is not plain data: `footprints()` is a method, so `structuredClone(page)` throws a `DataCloneError`, and
`JSON.stringify` leaves the member out. Everything else on it is plain JSON, so for a worker or a backend send
`const {footprints, ...plain} = page`, or the footprints themselves as data: `itemFootprints(page.items)`. The method stays until
2.0, as the API is frozen.

### `check`

`client.check(selection, details?)` returns the problems of a selection against its collection. It makes no
request. Without `details` it uses the details `collection(id)` read last for that collection.

```ts
const selection: StacSelection = {collection: collectionId, area, datetime: "2024", requireBands: ["red", "nir"], maxCloud: 20};
const details = await client.collection(collectionId);
const problems = client.check(selection, details);
```

| It reports | Severity |
|---|---|
| The collection is unknown | error |
| The area is outside the collection's extent | error |
| The period (`datetime`, or an `exceptDatetime`) cannot be read | error |
| The period is outside the collection's interval | error |
| An excluded period leaves out everything | error |
| `maxItems` is not a whole number from 1 to 1000 | error |
| `requireBands` names roles the collection does not offer | error |
| `requireBands` cannot be checked: the collection does not name its bands by role | warning |
| A filtered property is not among the collection's queryables | warning |
| The area crosses the antimeridian | warning |

`check` compares a selection with its collection; it does not validate it on its own. **A search validates nothing**: coordinates out of range
(longitude 200), west greater than east and a malformed `datetime` (`"2024-13"`) are sent as they are, and the server answers 400
or finds nothing. `check` reports an area outside the collection's extent (longitude 200 is outside any), reads west greater than east as a
box that crosses the antimeridian (a warning, or an error when that is outside the extent) and, since 1.3.0, a date or period it cannot read
(`"2024-13"`, `"banana"`: `selection.datetime-invalid`). Before 1.3.0 it said nothing of a malformed date. `select` stops on these errors, `search` does not:

```ts
const problems = client.check({collection: collectionId, area, datetime: "2024"});
if (problems.some((p) => p.severity === "error")) throw new Error(problems[0].message);
const search = client.search({collections: [collectionId], area, datetime: "2024"});
```

`requireBands` holds band roles, such as `red` and `nir`. It is not sent with the search, and the items found
hold every band they have. When the collection names its bands by role and a role is missing, that is an error
(`selection.bands-not-offered`). When the collection only lists asset keys, or nothing, it is a warning
(`selection.bands-unchecked`): only the items can tell.

### `select`

`client.select({...selection, pick})` reads the collection, checks the selection, searches, and picks.

```ts
const found = await client.select({
    collection: collectionId, area, datetime: ["2018", null], maxCloud: 10,
    pick: {coverage: "best", per: "year", rank: "least-cloud", months: [6, 7, 8]},
}, {onProgress: (p) => show(p.step, p.scanned, p.kept)});

console.log(found.periods);                           // ["2018", "2019", ...]
for (const c of found.candidates) console.log(c.item.id, c.coverage, c.period, c.picked ? "picked" : c.reason);
```

`PickOptions`:

| Field | Values | Meaning |
|---|---|---|
| `coverage` | `"auto"` (default), `"full"`, `"best"` | `"full"` keeps only items that contain the whole area. `"best"` keeps all, and gives the fewest items that together cover the area when none does alone. `"auto"` is `"full"` when an item contains the area, else `"best"` with a warning |
| `rank` | `"least-cloud"` (default), `"newest"`, `"oldest"`, `{closestTo}` | Which item is best |
| `per` | `"day"`, `"solar-day"`, `"week"`, `"month"`, `"quarter"`, `"year"` | The best item, or covering set, of each period: a time series |
| `months` | `[6, 7, 8]` | Keep only items of these months (1 to 12, UTC) |

The steps run in this order: `months`, then `coverage` (with an area), then `per` or `rank`.

`StacSelectionResult`:

| Field | Meaning |
|---|---|
| `items` | The picked items |
| `periods` | The period labels, in time order (with `pick.per`) |
| `candidates` | Every item found, with its coverage, its period, and whether it was picked or why not |
| `found`, `skipped`, `scanned` | Items the search returned, items skipped for their media types, items read |
| `truncated` | The search stopped at `maxScanned` before `maxItems` were kept: more may lie beyond |
| `interrupted` | A page after the first failed: the items were picked among those of the pages before it |
| `dropped` | Candidates left out because the result needs one coordinate reference |
| `problems` | The warnings of `check`, and warnings about the pick |
| `plan` | How the search was sent |
| `lightCandidates` | The candidates not picked are light items: read them in full with `client.items` |

`select` rejects with a `StacFinderError` when the selection has errors (`selection.invalid`), when no item is
left after picking (`select.no-item`), and when a request fails. The first two carry `problems`, which say what
excluded how many items.

On a server with the Fields extension, `select` searches light items (only what picking needs) and then reads
the picked ones in full. `fullItems: true` reads everything.

## Areas across the antimeridian

A bbox with `west > east` crosses the antimeridian, as in STAC and GeoJSON. The library sends such a bbox to the
server as it is, and compares bboxes correctly across it when it filters collections.

It does not split the area. The client's own tests of a shape, and the coverage that `select` computes, work on a
plane of longitude and latitude: there an area across the antimeridian is taken for one that spans the world the
other way round. `check` and `select` warn about it with the problem `selection.area-crosses-antimeridian`
(severity `"warning"`, path `"area"`). The warning also comes for an area wider than 180 degrees.

`client.search` itself gives no warning. Split such an area in two, search each half, and join the results:

```ts
const west: Bbox = [170, -20, 180, -10];
const east: Bbox = [-180, -20, -170, -10];
const [a, b] = await Promise.all([west, east].map((half) => client.search({collections: [collectionId], area: half}).collect()));
const seen = new Set<string>();
const items = [...a, ...b].filter((item) => !seen.has(itemKey(item)) && seen.add(itemKey(item)));
```

## Not in 1.0

- Filters on OGC API Features items endpoints.
- `intersects` over GET.
- Splitting an area at the antimeridian.
- Reading GeoParquet item indexes.
