# stac-finder

A STAC client for web map applications. It reads STAC APIs and static catalogs, filters collections, searches and
picks items, and says what each asset is, as plain STAC JSON. It works with any map library and sends credentials
only to the origin they were given for.

stac-finder finds data; it does not read pixels. Another library opens the assets it finds.

## Install

```bash
npm install stac-finder ogc-cql2
```

[`ogc-cql2`](https://www.npmjs.com/package/ogc-cql2) (1.6.2 or later) is a peer dependency: the application
installs it, so that it has one copy of it, shared with everything else that uses CQL2 filters.

It runs on Node 20 or later and in current browsers, and is published as ES modules only (`import`, not
`require`).

stac-finder has no dependency on LuciadRIA. Its `HttpRequestOptions` (`credentials`, `requestHeaders`,
`requestParameters`) has the same shape as LuciadRIA's, so an application passes the same objects to both.

## Entry points

| Import | What it holds | Stability |
|---|---|---|
| `stac-finder` | The client, its options and results, errors, asset and band descriptions, signers, map services | Frozen at 1.0.0 |
| `stac-finder/cog` | `cogSources`: STAC items to a plain list of Cloud Optimized GeoTIFF sources | Frozen at 1.0.0 |
| `stac-finder/toolkit` | The lower-level parts: the planner, CQL2 helpers, item grouping and coverage helpers | Not frozen: may change in a minor release |

## Quick start

```ts
import {StacClient, describeAssets} from "stac-finder";

// Connect to a STAC API, a static catalog or a collection URL.
const client = await StacClient.connect("https://earth-search.aws.element84.com/v1");

// List the collections that overlap an area and a period.
const area: [number, number, number, number] = [15.0, 45.1, 15.1, 45.2];   // west, south, east, north
const collections = await client.collections({area, datetime: "2024"});
console.log(collections.map((c) => `${c.id}: ${c.title ?? ""}`));

// Search items, page by page.
const search = client.search({collections: ["sentinel-2-c1-l2a"], area, datetime: "2024-07", maxItems: 100});
for await (const page of search.pages()) {
    console.log(`page ${page.index}: ${page.items.length} items`, page.matched?.value);
    for (const item of page.items) {
        // Choose the assets a reader can open.
        const rasters = describeAssets(item).filter((a) => a.kind === "raster" && a.access.readable !== "no");
        console.log(item.id, rasters.map((a) => a.key));
    }
}
```

Everything returned is plain JSON: STAC documents as the catalog publishes them, and summaries made from them.

## Collections

`collections(filter)` gives summaries for a list; `collection(id)` gives one collection in detail. The catalog's
own JSON is in `collectionsJson(filter)` and `collectionJson(id)`.

```ts
const regional = await client.collections({area, datetime: ["2020", null], q: "sentinel", regional: true});
for (const c of regional) console.log(c.id, c.bbox, c.interval, c.bands, c.mediaTypes, c.services);

const details = await client.collection(regional[0].id);
console.log(details.queryables.map((q) => q.name), details.assets.map((a) => a.key));
```

The server filters first when it declares STAC Collection Search (area and period). Every test then runs again
in the client, so every server gives the same answer. See [Searching](docs/searching.md).

## Searching, and what the plan says

A search request is portable: `area`, `datetime`, `where`, `sortby`. The client compiles it for the server at
hand. `search.plan` says which parts the server applies, which the client tests on the items returned, and what
was degraded. `describePlan` gives the same in words.

```ts
const search = client.search({
    collections: [collectionId], area, datetime: ["2024-01-01", "2024-12-31"],
    where: {"eo:cloud_cover": {lt: 20}},
    sortby: [{field: "datetime", direction: "desc"}],
});
const items = await search.collect(200);

const plan = search.plan;
console.log(plan.filterEncoding);                    // "cql2-json", "cql2-text", "query", "client" or "none"
console.log(plan.serverApplies.map((p) => p.part));  // ["collections", "datetime", "filter", "bbox", "sortby"]
console.log(plan.clientApplies.map((p) => p.part));  // [] when the server applies everything
console.log(plan.degradations.map((d) => d.kind));   // ["datetime-normalised"]
const words = describePlan(plan);
show(`Server: ${words.server.join(", ")}. Client: ${words.client.join(", ") || "nothing"}.`);
```

CQL2 is used when the server declares it, the Query extension otherwise, and the client tests what is left. A
filter the server ignores or refuses is noticed on the first page, and the search falls back. See
[Searching](docs/searching.md) and [Concepts](docs/concepts.md).

## Selecting

`check` finds the problems of a selection before any request. `select` searches a collection and picks the best
items: covering the area, the least cloudy, one per period for a time series.

```ts
const selection = {collection: collectionId, area, datetime: "2024", maxCloud: 20, requireBands: ["red", "nir"]};

const details = await client.collection(collectionId);
for (const p of client.check(selection, details)) show(p.severity, p.path, translate(p.code, p.params));

const found = await client.select({...selection, pick: {coverage: "best", per: "month"}});
console.log(found.periods, found.items.length, found.problems.map((p) => p.code));
for (const c of found.candidates) console.log(c.item.id, c.period, c.picked ? "picked" : c.reason);
```

`requireBands` is a check, not a filter: `check` reports band roles the collection does not offer, and the items
found hold every band they have.

## Describing assets

`describeAsset(item, key)` and `describeAssets(item)` say, as plain JSON, what an asset is and what a reader needs
to open it. They work for any format and for the assets of a collection too, and request nothing.

```ts
for (const a of describeAssets(item, {collection})) {
    a.kind;        // "raster", "datacube", "vector", "point-cloud", "3d", "archive", "service", "item-index", "image", "document", "unknown"
    a.mediaType;   // canonically spelled; mediaTypeInferred when it comes from the file extension
    a.access;      // {readable: "yes" | "signed" | "needs-auth" | "no", reason?: {code, params}, signer?: "planetary-computer"}
    a.size;        // {bytes, source: "file:size"} when the catalog gives it; probeAssetSize(a) asks the server
    a.archive;     // {format: "zip", holds: "application/vnd.shp"} for application/x.shapefile+zip
    a.crs;         // {code: "EPSG:2056", source: "asset"}, or {source: "none"} when only the file says
    a.content;     // raster bands, datacube dimensions and variables, table columns, point cloud schema
}
```

`kind` is for choosing a reader, not a name for people. The coordinate reference is what the catalog states
(asset, then item, then collection); `source: "none"` means the reference is only in the file.

## Opening COGs (optional)

`stac-finder/cog` is a separate entry point. `cogSources(items)` turns STAC items into a plain list of files with
their bands described. It reads no file. The list has the shape that
[ria-geotiff](https://github.com/felipecarrillo100/ria-geotiff), a separate and optional library, takes in
`GeoTiffTileSetModel.create(spec, runtime)`. The two packages do not import each other, and nothing else in
stac-finder needs this entry point. An application that uses another reader builds its own list from the items.

```ts
import {DEFAULT_SIGNERS} from "stac-finder";
import {cogSources} from "stac-finder/cog";
import {GeoTiffTileSetModel} from "ria-geotiff";

const found = await client.select({collection: "sentinel-2-l2a", area, datetime: "2024-07", pick: {coverage: "best"}});
const {spec, bands, skipped, notes} = cogSources(found.items);
const model = await GeoTiffTileSetModel.create(spec, {signers: DEFAULT_SIGNERS});
```

`spec` is plain JSON: `sources` (the files), `defaults` (what they all share), `bandDescriptions` (what each band
name means) and `combine` (`"bands"`, `"mosaic"` or `"time"`). `skipped` lists the assets left out, each with a
code. URLs stay unsigned and name their signer; every source says `access: "none"`, so the catalog's token is
never sent to the storage.

`notes` says what `cogSources` chose or assumed, as codes with values your interface can translate: items of several dates
opened as one mosaic, roles given from a wavelength or left out, `nir08` standing in for `nir`, and one band opened because
the items have no red, green and blue (`cog.opened-first-band`), and files with no band declarations or that look like one image at several resolutions (`cog.bands-not-stated`, `cog.resolutions-of-one-image`). The codes are in [Troubleshooting](docs/troubleshooting.md#codes);
[From an item to a layer](docs/open-an-item.md) walks the whole path from a picked item to a layer.

## Map services

`serviceLinks(holder)` lists the map services a catalog, a collection or an item points to: the links of the Web
Map Links extension (`wms`, `wmts`, `xyz`, `tilejson`, `pmtiles`, `3d-tiles`) and the assets that are services.

```ts
for (const s of serviceLinks(collectionJson)) {
    if (s.kind === "wms") addWmsLayer(s.href, s.layers ?? [], {transparent: s.transparent, format: s.mediaType});
    else if (s.kind === "xyz") addTileLayer(s.href, s.servers);
}
```

A link with a scheme other than http or https is left out. `CollectionSummary.services` gives the kinds a
collection points to, for a list that shows or filters them.

## Errors and problems

The library throws one class, `StacFinderError`, when a catalog, a request or its data is the trouble. It
carries:

| Field | Meaning |
|---|---|
| `code` | A stable identifier: `"http.status"`, `"connect.failed"`, `"select.no-item"` |
| `params` | The values the message is made of, by name |
| `problems` | The problems of what was passed, one by one; empty for a request error |
| `status?`, `url?`, `body?` | The response behind the error, when there is one. `body` is cut to 2,000 characters |
| `cause` | The error underneath, when there is one |
| `message` | English text, for developers and logs |

A misuse of the API itself (a name removed since 0.x, a selection with `bands`, options in the wrong form) throws a `RangeError` or a `TypeError`. A search does not validate its input: coordinates out of range or a malformed `datetime` are sent, and the server answers 400 or nothing; `check` compares a selection with its collection first (see [Searching](docs/searching.md#check)). An aborted request rejects with
the signal's reason (see [Cancelling a request](docs/concepts.md#cancelling-a-request)). `check` and `select` report `problems` (`StacFinderProblem`: `code`, `params`, `path`,
`severity`, `message`).

```ts
try {
    await client.select(selection);
} catch (e) {
    if (!(e instanceof StacFinderError)) throw e;
    show(translate(e.code, e.params));                         // "select.no-item", {collection, found, ...}
    for (const p of e.problems) show(translate(p.code, p.params), p.path, p.severity);
    console.error(JSON.stringify(e));                          // code, params, message, problems, status, url, body
}
```

Codes are the contract; message texts may change. The codes are listed in
[Troubleshooting](docs/troubleshooting.md#codes).

## Protected data

Every request of the client carries `credentials`, `requestHeaders` and `requestParameters`
(`HttpRequestOptions`). They are sent only to the origin of the URL they were given for. An `access` hook decides
per request instead, for example to return a renewed token; it may be asynchronous.

```ts
const client = await StacClient.connect(catalogUrl, {
    access: async (url) => (url.origin === new URL(catalogUrl).origin
        ? {requestHeaders: {Authorization: `Bearer ${token}`}}
        : null),
});
```

See [Authentication](docs/authentication.md) and [Security](docs/security.md).

## Stability

- **What is frozen.** Version 1.0.0 freezes `stac-finder` and `stac-finder/cog`: everything
  [`api/stac-finder.api.txt`](api/stac-finder.api.txt) lists. A breaking change to it comes only with a new major
  version.
- **What a minor version may add.** Exports; optional fields of options and results; error codes; problem codes;
  values of the open lists (`PlanPart.part`, `Degradation`, `SearchPage.stopped`, service kinds and asset kinds).
  An application must therefore tolerate a code or a value it does not know: give a `switch` a default branch.
- **Codes are the contract.** Message texts are for people and may change in any release.
- **The toolkit is not frozen.** `stac-finder/toolkit` (the planner, the CQL2 helpers, the lower-level functions)
  may change in a minor version. Such a change is said in the changelog. It is where the heuristics that grow with the catalogs
  live (`thumbnailOf`, whose list of keys grows) or that are estimates (`coverageOf`, on a grid): a frozen entry could only
  correct them in a major version. An application that needs one to stay as it is can pin the minor version or copy it.
- **Saved shapes carry a version**: `ServerProfile.version` and `PageCursor.version`. `connect` ignores a saved
  profile of another version; `resume` refuses a cursor of another version with the code `cursor.version`.
- **Runtime.** Node 20 or later and current browsers; ES modules only.

## Not in 1.0

- Filters on OGC API Features items endpoints: there the server gets `bbox`, `datetime` and `limit`, and the
  client tests the rest.
- The schemes of the STAC Authentication extension: an asset that declares one is reported as `"needs-auth"`.
- The Render extension.
- `intersects` over GET: a geometry in a GET search is sent as its bbox and tested on the client.
- Credentials scoped to a path: the scope is the origin.
- A logger option: `onRequest` reports each request.
- Splitting an area at the antimeridian: `check` and `select` warn about such an area.
- Reading GeoParquet item indexes: an application that can read one passes its items as an `ItemSource`.

## Documentation

| Page | What it covers |
|---|---|
| [Concepts](docs/concepts.md) | STAC in one page, the server profile, the plan, problems and errors |
| [Searching](docs/searching.md) | Collections, search requests, pages, cursors, `select` and `check` |
| [From an item to a layer](docs/open-an-item.md) | Describe an item's assets, find a service or open its COGs, and say what was assumed |
| [Authentication](docs/authentication.md) | Credentials, the `access` hook, redirects, signers, `onRequest` |
| [Static catalogs](docs/static-catalogs.md) | How a catalog without a search endpoint is crawled, and its limits |
| [Security](docs/security.md) | What the library does with what a catalog sends, and what it does not protect against |
| [Troubleshooting](docs/troubleshooting.md) | Symptoms, causes, and the table of error and problem codes |
| [Migrating from 0.x](docs/migration-0.x.md) | Every 0.1.0 name with its 1.0.0 name |
| [Compatibility](docs/compatibility.md) | What eight real servers declare and what the client did with them |

`npm run docs` writes the API reference to `build/docs`. The changes of each release are in
[CHANGELOG.md](CHANGELOG.md).

## Scripts

| Script | What it does |
|---|---|
| `npm run verify` | Type-checks, tests, builds and lints the package |
| `npm test` | Runs the tests (no network) |
| `npm run test:live` | Runs the tests against public servers (network; not part of `verify`) |
| `npm run docs` | Writes the API reference to `build/docs` |
| `npm run demo` | Starts the demo, which uses LuciadRIA |

## License

MIT
