# Migrating to stac-finder 1.0.0

For code written against 0.1.0, the development version before the first release. Old on the left, new on the
right. The engine is the same: names, a few shapes and the error class changed, so that 1.0.0 can freeze them.

Four of the old names are not just gone: using them throws a `RangeError` whose message names the new place.
That helps code without types.

| Old use | Message |
|---|---|
| `client.findCollections(...)` | `findCollections is now collectionsJson(filter) (the JSON) or collections(filter) (summaries)` |
| `client.listCollections()` | `listCollections is now collectionsJson() (the JSON) or collections() (summaries)` |
| `client.describeCollection(id)` | `describeCollection is now collection(id) (details) or collectionJson(id) (the JSON)` |
| `connect(url, {method: "POST"})` | `method: "POST" is no longer an option: "auto" (the default) uses POST where the server takes it` |
| A selection with `bands` | `A selection has no bands: the band roles to check are requireBands` |
| `planetaryComputerSigner("https://...")` | `planetaryComputerSigner takes options: planetaryComputerSigner({endpoint})` |

## Renames

### Entry points

| 0.1.0 | 1.0.0 |
|---|---|
| `stac-finder` | `stac-finder`: the client, its options and results, errors, assets and bands, signers, services. Frozen |
| `stac-finder/cog` | `stac-finder/cog`. Frozen |
| Lower-level functions in `stac-finder` | `stac-finder/toolkit`. Not frozen: may change in a minor release |

If an import from `stac-finder` no longer resolves, look in `stac-finder/toolkit`. It holds:

| Group | Names |
|---|---|
| The planner | `planSearch`, `splitFilter`, `requestFilter`, `exceptFilter`, `itemMatches`, `normaliseDatetime`, `followNext`, type `FilterSplit` |
| CQL2 helpers | `cql2Predicate`, `evaluateCql2`, `whereToCql2`, `whereToQuery` |
| Picking and grouping | `coverArea`, `bestPerPeriod`, `itemsCovering`, `groupItems`, `sortItems`, `dedupeItems`, `defaultScore`, `periodOf`, `solarLongitude` |
| Geometry | `coverageOf`, `intersectsArea` |
| Capabilities and profile | `parseCapabilities`, `emptyProfile` |
| Collections | `describeCollection` (was `describeCollectionJson`), `collectionBands`, `collectionRoles`, type `CollectionDescription`, `COLLECTION_PAGE_SIZE` |
| Selections | `selectionToRequest`, `SELECT_MAX_ITEMS`, `SELECT_MAX_ITEMS_LIMIT`, `SELECT_PAGE_SIZE`, `SELECT_SCAN_LIMIT` |
| Planetary Computer | `isPlanetaryComputerItem`, `isPlanetaryComputerUrl` |

```diff
- import {StacClient, planSearch, coverArea} from "stac-finder";
+ import {StacClient} from "stac-finder";
+ import {planSearch, coverArea} from "stac-finder/toolkit";
```

### Collections

| 0.1.0 | 1.0.0 |
|---|---|
| `client.listCollections()` | `client.collectionsJson()` |
| `client.findCollections(filter)` | `client.collectionsJson(filter)` |
| `client.collections(filter)` | The same: summaries |
| `client.collection(id)` | The same: details |
| `client.describeCollection(id)` | `client.collection(id)` for details, `client.collectionJson(id)` for the JSON |
| `describeCollectionJson(json)` from `stac-finder` | `describeCollection(json)` from `stac-finder/toolkit` |
| `CollectionFilter.bbox` | `CollectionFilter.area`: a bbox or a GeoJSON geometry |
| `CollectionFilter.datetime`: a `[start, end]` pair only | Any `DatetimeInput`: `"2024"` works |

### Types and options

| 0.1.0 | 1.0.0 |
|---|---|
| Type `Pick` | `PickOptions`. The old name hid TypeScript's own `Pick` |
| `StacSelection.bands` | `StacSelection.requireBands`. It is a check, not a filter |
| `StacClientOptions.method: "auto" \| "GET" \| "POST"` | `"auto" \| "GET"`. `"POST"` never forced POST; `"auto"` uses POST where the server takes it |
| `client.plan(request, exclude)` | `client.plan(request, {exclude})` |
| `AccessKind`: `"stac-api" \| "stac-asset"` | `"stac-api"`, the only kind the client uses |
| `AccessHook` returns `HttpRequestOptions \| null` | It may also return a promise of that |
| Class `StacError` | `StacFinderError` |
| Internal members in the typings (`send`, `learn`, ...) | Gone from the typings |

### Error and problem codes

| 0.1.0 | 1.0.0 |
|---|---|
| `items.not-found`: `items()` rejected | Gone. `items()` returns `{items, missing}` |
| `catalog.collection-not-found` with `status: 404` | The same code, without a status: no server sent a 404 |
| `RangeError` for a missing asset (`resolveAsset`, `describeAsset`) | `StacFinderError`, code `asset.not-found` |
| `RangeError` for a geometry without positions (`bboxOf`) | `StacFinderError`, code `geometry.empty` |
| The CQL2 library's error for a filter that cannot be read | `StacFinderError`, code `filter.invalid`, with that error as `cause` |
| (none) | New: `http.too-large`, `link.scheme`, `link.invalid`, `link.refused`, `cursor.version` |
| (none) | New problem: `selection.area-crosses-antimeridian` (a warning) |

## Changes that are more than a rename

### Plan parts are data

`serverApplies` and `clientApplies` were lists of sentences. They are now lists of `{part, detail?}`.
`describePlan(plan)` gives the sentences.

```text
// 0.1.0
plan.serverApplies       // strings such as "filter (cql2-json)", "bbox (of the polygon)", "query extension", "sortby"
plan.clientApplies       // strings such as "where/filter"
if (plan.serverApplies.some((s) => s.includes("sortby"))) { ... }
label.textContent = plan.serverApplies.join(", ");
```

```ts
// 1.0.0
const plan = client.plan({collections: [collectionId], area: drawnPolygon, where: {"eo:cloud_cover": {lt: 20}}});
plan.serverApplies;      // PlanPart[]: {part: "collections"}, {part: "filter", detail: "cql2-json"}, {part: "sortby"}, ...
plan.clientApplies;      // PlanPart[]: {part: "filter"}, {part: "geometry"}, ...
if (plan.serverApplies.some((p) => p.part === "sortby")) show("sorted by the server");
show(describePlan(plan).server.join(", "));
```

| 0.1.0 sentence | 1.0.0 part |
|---|---|
| `"filter (cql2-json)"`, `"filter (cql2-text)"` | `{part: "filter", detail: "cql2-json"}`, `{part: "filter", detail: "cql2-text"}` |
| `"where/filter"` | `{part: "filter"}` |
| `"query extension"` | `{part: "query"}` |
| `"bbox (of the polygon)"` | `{part: "bbox", detail: "of-geometry"}` |
| `"sortby"` and the other one-word parts | `{part: "sortby"}`, and so on |

The exact shape tested on the client is `{part: "geometry"}`, and excluded periods are
`{part: "except-datetime"}`. The full list of parts is in [Concepts](concepts.md#the-plan).

Do not match the words of `describePlan`: they are for people and may change. Match `part`.

### One error class

There were two classes: `StacFinderError`, and `StacError` for requests and selections. There is one now,
`StacFinderError`. It always has `code`,
`params` and `problems`; it has `status`, `url` and `body` when a response is behind it, and the standard
`cause` when another error is underneath.

```text
// 0.1.0
try {
    await client.select(selection);
} catch (e) {
    if (e instanceof StacError) show(e.status, e.url, e.body, e.problems);     // requests and selections
    else if (e instanceof RangeError) show("no such asset");                   // resolveAsset, bboxOf
}
```

```ts
// 1.0.0
try {
    await client.select(selection);
} catch (e) {
    if (!(e instanceof StacFinderError)) throw e;       // a RangeError or TypeError is a programmer's mistake
    show(translate(e.code, e.params));
    if (e.status !== undefined) show(e.status, e.url, e.body);
    for (const p of e.problems) show(p.path, translate(p.code, p.params));
}
```

| 0.1.0 | 1.0.0 |
|---|---|
| `new StacError(...)` with six positional arguments | Applications only catch errors. The constructor is `new StacFinderError(message, problems?, info?)` |
| `error.body`: the whole answer | At most 2,000 characters: a longer answer is cut, as text |
| `client.search(request)` could throw at once | It never does. A request that cannot be planned fails when its pages are read |
| `client.plan(request)` could throw the CQL2 library's error | It throws `StacFinderError` (`filter.invalid`, `search.unsupported`, `search.one-collection-required`) |

`search()` no longer needs its own `try`:

```diff
- let search;
- try { search = client.search(request); } catch (e) { report(e); return; }
- try { items = await search.collect(); } catch (e) { report(e); }
+ const search = client.search(request);
+ try { items = await search.collect(); } catch (e) { report(e); }
```

### `items()` returns `{items, missing}`

On an API, `items()` rejected when an item was not there; on a static catalog it left it out silently. Now both
give the same answer, and a missing item is not an error.

```text
// 0.1.0
const items = await client.items(refs);                 // StacItemJson[]; rejected with items.not-found on an API
```

```ts
// 1.0.0
const refs = [{collection: collectionId, id}];
const {items, missing} = await client.items(refs);
if (missing.length) show(`not in the catalog: ${missing.map((r) => r.id).join(", ")}`);
```

Items are now requested eight at a time, not all at once.

### Profile flags read one way

The profile mixed `"yes" | "ignored" | "unknown"`, an optional `"yes" | "broken"` and absent fields. The four
`...Applied` fields now all read `"yes"`, `"no"` or `"unknown"`, and the profile has a `version`.

| Field | 0.1.0 | 1.0.0 |
|---|---|---|
| `version` | (none) | `1` |
| `filterApplied` | `"yes"`, `"ignored"`, `"unknown"` | `"yes"`, `"no"`, `"unknown"` |
| `queryApplied` | `"yes"`, `"ignored"`, `"unknown"` | `"yes"`, `"no"`, `"unknown"` |
| `sortApplied` | `"yes"`, `"ignored"`, or absent | `"yes"`, `"no"`, `"unknown"` |
| `fieldsApplied` | `"yes"`, `"broken"`, or absent | `"yes"`, `"no"`, `"unknown"` |

```diff
- if (client.profile.filterApplied === "ignored") warn();
- if (client.profile.fieldsApplied === "broken") warn();
- if (client.profile.sortApplied === undefined) notYetKnown();
+ if (client.profile.filterApplied === "no") warn();
+ if (client.profile.fieldsApplied === "no") warn();
+ if (client.profile.sortApplied === "unknown") notYetKnown();
```

A profile saved by 0.1.0 needs no migration: `connect` converts it (`"ignored"` and `"broken"` become `"no"`,
an absent field `"unknown"`). From 1.0.0 on, `connect` ignores a saved profile of another version and learns
again.

Profile listeners (`onProfileChange`) are now called only when the client learnt something, not on every
search, and `learnedAt` stays when nothing was learnt.

### Cursors have a version, and each reading is a run

| 0.1.0 | 1.0.0 |
|---|---|
| `PageCursor`: `request`, `next`, `encoding` | The same, plus `version: 1` |
| `resume(anything)` | A cursor of another version, or a value that is not a cursor, is refused with `cursor.version`. A cursor saved by 0.1.0 (no version) is accepted |
| `search.rejected` and `search.plan` described "the last read" | Each call of `pages()`, `items()` or `collect()` is a run of its own. Each page carries its run's `plan` and `rejected`. `search.plan` and `search.rejected` report the latest run |
| Two readings of one search at once disturbed each other | They do not |
| A server with endless pages was followed without end | A search ends: see `SearchPage.stopped` and the request's `maxPages` (default 1000) |
| `matched()` kept a failed first page | It asks again after a failure |

```diff
  for await (const page of search.pages()) {
-     show(search.rejected);
+     show(page.rejected);
  }
```

### One datetime type

Three types became one, `DatetimeInput`, for collection filters, searches and selections.

| Where | 0.1.0 | 1.0.0 |
|---|---|---|
| `CollectionFilter.datetime` | A `[start, end]` pair only, read with `Date.parse` | `DatetimeInput` |
| `StacSearchRequest.datetime` | Strings, `Date`, pairs | `DatetimeInput` |
| `StacSelection.datetime` | Strings and pairs of strings; no `Date` | `DatetimeInput` |
| `exceptDatetime` | The forms of that place | `DatetimeInput[]` everywhere |

```text
// 0.1.0
await client.collections({bbox: [-10, 35, 5, 44], datetime: ["2024-01-01", "2024-12-31"]});
await client.select({collection, datetime: "2024"});
```

```ts
// 1.0.0
await client.collections({area: [-10, 35, 5, 44], datetime: "2024"});
await client.select({collection: collectionId, datetime: [new Date(Date.UTC(2024, 0, 1)), null]});
```

Dates are read one way everywhere. Free text that `Date.parse` happened to accept in a collection filter
(`"June 2024"`) is no longer read: use `"2024-06"`. A partial date is its whole period: `"2024"` is the year,
and as the end of a pair it is the end of the year.

### Signers

| 0.1.0 | 1.0.0 |
|---|---|
| `planetaryComputerSigner(endpoint?)`: a string | `planetaryComputerSigner({endpoint?, fetch?})` |
| One token cache for the whole module | Each signer keeps its own tokens |
| The global `fetch`, always | The `fetch` option, default the global one |
| `sign(url)` | `sign(url, {signal}?)`: a token request under way can be given up |
| `DEFAULT_SIGNERS`: an array anyone could push to | Frozen and `readonly`. Pass a list of your own |
| (none) | `AssetSigner.signs(url)`, optional: whether the signer may sign a URL when named by its `id` |

```text
// 0.1.0
const signer = planetaryComputerSigner("https://proxy.example.com/sas");
DEFAULT_SIGNERS.push(mine);
const resolved = resolveAsset(item, key);
```

```ts
// 1.0.0
const mine: AssetSigner = ...;
const signer = planetaryComputerSigner({endpoint: "https://proxy.example.com/sas"});
const resolved = resolveAsset(item, key, {signers: [signer, mine]});     // or [...DEFAULT_SIGNERS, mine]
```

A signer of your own keeps working unchanged: the second argument of `sign` is optional, and so is `signs`.

### `cogSources` returns a spec

`cogSources(items).sources` became `cogSources(items).spec`. The spec is the first argument of
`GeoTiffTileSetModel.create(spec, runtime)` of ria-geotiff 1.0, a separate and optional library. What all
sources share is said once.

```text
// 0.1.0
const {sources, bands, skipped} = cogSources(found.items, {access: myAccessHook});
const model = await GeoTiffTileSetModel.create({sources, signers: DEFAULT_SIGNERS});
```

```ts
// 1.0.0
import {cogSources} from "stac-finder/cog";
import {GeoTiffTileSetModel} from "ria-geotiff";

const {spec, bands, skipped, notes} = cogSources(found.items);
const model = await GeoTiffTileSetModel.create(spec, {signers: DEFAULT_SIGNERS});
```

| 0.1.0 | 1.0.0 |
|---|---|
| `result.sources` | `result.spec.sources` |
| `access: "none"`, the coordinate reference, the signer, the no-data value on every source | Once, in `spec.defaults`, when all sources share them |
| The same band description in every source | Once, in `spec.bandDescriptions`; a source then lists its band names |
| (none) | `spec.combine`: `"bands"`, `"mosaic"` or `"time"` |
| (none) | `result.notes`: `"cog.dates-as-mosaic"` when items of several dates are combined without `per` |
| Option `access`: `"none"` or a hook function | `"none"` (default) or `"application"`. A hook is the reader's `access`, in its runtime |
| A signer without an `id` handed over as a function | Not carried in the spec. Give the signer to the reader |
| A no-data value of NaN (lost when the list was saved as JSON) | Written as `"nan"` |

To read a source as it was in 0.1.0, merge the defaults back:

```ts
const {spec} = cogSources(items);
const flat = spec.sources.map((source) => ({
    ...spec.defaults, ...source,
    bands: source.bands.map((b) => ({...spec.bandDescriptions?.[b.name], ...b})),
}));
```

### Areas

| 0.1.0 | 1.0.0 |
|---|---|
| A bbox of four numbers, a Polygon or a MultiPolygon | Also any other GeoJSON geometry (`Point`, `LineString`, ...) and a bbox with heights (six numbers) |
| Type of an area: bbox or polygon | `AreaInput` = `Bbox \| Bbox3d \| GeoJsonArea` |

A point or a line is sent as `intersects` in a POST search. Where the client tests an area itself, it uses the
bounding box of such a geometry.

## New in 1.0.0, nothing to migrate

| What | Where |
|---|---|
| `maxResponseBytes`, default 64 MiB; `http.too-large` | [Security](security.md#the-size-of-an-answer) |
| Only http and https links are followed; `allowLink` | [Security](security.md#only-http-and-https-links-are-followed) |
| `client.truncated`: a listing that was cut says so | [Static catalogs](static-catalogs.md#limits-and-clienttruncated) |
| `SearchPage.stopped`, `maxPages` | [Searching](searching.md#searchpage) |
| A warning for an area across the antimeridian | [Searching](searching.md#areas-across-the-antimeridian) |
| Links are chosen by media type, not only by relation | A server that lists an HTML link first is read through its JSON link |
| A collection's items are read from its `items` link | The plan shows the URL that is asked |
| The old CQL JSON is not taken for CQL2 JSON | `capabilities.filter.cqlJsonLegacy` |

## Checklist

1. Replace `listCollections`, `findCollections` and `describeCollection` on the client.
2. Rename `bbox` to `area` in collection filters.
3. Rename the type `Pick` to `PickOptions`, and `bands` to `requireBands` in selections.
4. Replace `StacError` by `StacFinderError`; switch on `code`, not on the class or the message.
5. Read `{items, missing}` from `client.items()`.
6. Replace string tests on `serverApplies` and `clientApplies` by tests on `part`.
7. Compare profile flags with `"no"` and `"unknown"`.
8. Pass options to `planetaryComputerSigner`; stop pushing to `DEFAULT_SIGNERS`.
9. Read `spec` from `cogSources`.
10. Move imports of lower-level functions to `stac-finder/toolkit`.
11. Remove `method: "POST"`.
12. Run the type checker: the rest shows up there.
