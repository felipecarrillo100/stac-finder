# stac-finder

STAC client for web map applications: STAC APIs and static catalogs, collection filters, item search and picking
with CQL2, with credentials sent only to the origins they belong to. It works with any map library; its demo uses
LuciadRIA.

stac-finder finds data. It returns plain STAC JSON (collections, items, assets), and another library opens the assets:
[ria-geotiff](https://github.com/felipecarrillo100/ria-geotiff) for Cloud Optimized GeoTIFFs. The two do not
depend on each other: the application passes items from one to the other.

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

## Workflow

```ts
import {StacClient} from "stac-finder";

// 1. Capabilities: connect to an API, a static catalog or a collection URL.
const client = await StacClient.connect("https://earth-search.aws.element84.com/v1");
const collections = await client.collections({area: [15.0, 45.1, 15.1, 45.2], regional: true});

// 2. Choose: check a selection against the collection, then search and pick.
const collection = await client.collection("sentinel-2-c1-l2a");
const problems = client.check({collection: collection.id, area: [15.0, 45.1, 15.1, 45.2], datetime: "2024"}, collection);
const found = await client.select({
    collection: collection.id, area: [15.0, 45.1, 15.1, 45.2], datetime: "2024", maxCloud: 20,
    pick: {coverage: "full", per: "month"},
});

// 3. Open: found.items go to the library that reads their assets. For COGs, see "Opening COGs" below.
```

- **Collections** are filtered on the server when it declares STAC Collection Search (map view and period), then
  every test runs again in the client (media types, text, regional), so every server gives the same answer.
- **Search** uses CQL2 on the server when the server declares it, the Query extension otherwise, and tests the rest
  in the client (`ogc-cql2`). `search().plan` says what ran where.
- **Static catalogs** are crawled through their links; an area search skips children whose extent misses the area
  (`crawl.linkBbox` gives extents the catalog does not declare).
- **Pick** chooses the best items: covering the area, the least cloudy, one per period for a time series. On a
  server with the Fields extension the search reads light items (only what picking needs) and then the picked ones
  in full: several times less data, and the only way some servers allow large pages.
- **Servers as they are:** a filter or an order the server ignores is noticed on the first page and said in the
  plan; a page size it refuses is replaced by the maximum it names; `pacing` spaces the requests of long jobs;
  what was learned is in `client.profile`, to save and pass to the next `connect`. `spikes/COMPATIBILITY.md`
  shows it for eight real servers.
- **Items of your own:** `client.search(request, {source})` tests the items of an `ItemSource` (a file of items,
  an index the application can read, such as stac-geoparquet) against the request, instead of asking the server.

## Describing assets

`describeAsset(item, key)` and `describeAssets(item)` say, as plain JSON, what an asset is and what a reader needs
to open it. They work for any format and for the assets of a collection too, and request nothing:

```ts
import {describeAssets, probeAssetSize} from "stac-finder";

for (const a of describeAssets(item, {collection})) {
    a.kind;        // "raster" | "datacube" | "vector" | "point-cloud" | "3d" | "archive" | "item-index" | "image" | "document" | "unknown"
    a.mediaType;   // canonically spelled; mediaTypeInferred when it comes from the file extension
    a.access;      // {readable: "yes" | "signed" | "needs-auth" | "no", reason?: {code, params}, signer?: "planetary-computer"}
    a.size;        // {bytes, source: "file:size"} when the catalog gives it; probeAssetSize(a) asks the server
    a.archive;     // {format: "zip", holds: "application/vnd.shp"} for application/x.shapefile+zip
    a.crs;         // {code: "EPSG:2056", source: "asset"} | {wkt2, source: "item"} | {noCode: true, ...} | {source: "none"}
    a.content;     // raster bands, datacube dimensions and variables, table columns, point cloud schema
}
```

- **Kind** is for choosing a reader, not a name for people: which formats to call "COG" or "GeoPackage" is the
  application's choice.
- **Coordinate reference:** what the catalog states and where (asset, then item, then collection), read whether or
  not the Projection extension is declared. `source: "none"` means the reference is only in the file. Whether a map
  library knows a code or can parse the WKT is for the reader to say.
- **Contents** come from the Datacube, Table and Point Cloud extensions, and from the band fields for rasters. What
  an item or a collection states is inherited by the assets that hold that kind of data, not by thumbnails,
  documents or item indexes.

## Opening COGs

`stac-finder/cog` is a separate entry point for applications that open Cloud Optimized GeoTIFFs: it turns the items
you picked into a list of files with their bands described. The list is plain data, in the shape
[ria-geotiff](https://github.com/felipecarrillo100/ria-geotiff) takes; the two packages do not import each other,
and nothing else in stac-finder needs this entry point.

```ts
import {StacClient, DEFAULT_SIGNERS} from "stac-finder";
import {cogSources} from "stac-finder/cog";
import {GeoTiffTileSetModel} from "ria-geotiff";

const found = await client.select({collection: "sentinel-2-l2a", area, datetime: "2024-07", pick: {coverage: "best"}});
const {spec, bands, skipped} = cogSources(found.items);
const model = await GeoTiffTileSetModel.create(spec, {signers: DEFAULT_SIGNERS});
```

`spec` is plain JSON: the list of files, with what they all share said once (`defaults`), what each band name
means said once (`bandDescriptions`), and what the files are to each other (`combine`). Add what is yours to say
(`{...spec, style: "ndvi"}`, `{...spec, terrain: true}`), or save it.

- **Bands** are named by their asset key (`B04` on Planetary Computer, `red` on Earth Search) and carry what they
  mean as a role (`red`, `nir`), plus aliases, title, unit, wavelength, data type, scale, offset and the catalog's
  statistics. A style written with roles, `(nir - red) / (nir + red)`, works on every catalog. `nameBands` is the
  rule; `names` and `roles` fill in what a catalog leaves out.
- **Mosaic or time series:** the same asset of several items is one band in several files. With
  `cogSources(items, {per: "month"})` each source says its period, and `periods` lists them.
- **Only the bands needed are opened:** true colour (or the bands of `open`) of every item at once, so a mosaic
  is complete from the start; the files of the other bands, and of the other periods of a time series, are
  `lazy`, opened when a style first reads them.
- **Access:** URLs stay unsigned and name their signer (`sign: "planetary-computer"`); the spec says
  `access: "none"` for every source, so the catalog's token is never sent to the storage. With
  `access: "application"` it does not, and the reader's own rule (or its `access` hook) decides.
- **What was left out** is in `skipped`, with a code: an asset a browser cannot reach, an item in another
  coordinate reference. `notes` says what a user may want to know: items of several dates combined as one
  mosaic (`"cog.dates-as-mosaic"`). `elevation` says when the data looks like terrain.

## Map services

`serviceLinks(holder)` lists the map services a catalog, a collection or an item points to: the links of the Web
Map Links extension (`wms`, `wmts`, `xyz`, `tilejson`, `pmtiles`, `3d-tiles`) and the assets that are services
(a TileJSON asset, a tile template). Each is plain JSON with what a map library needs:

```ts
import {serviceLinks} from "stac-finder";

for (const s of serviceLinks(collection)) {
    // {kind: "wms", href, layers: ["CLMS_UA_LCU_S2021_V025ha"], transparent: true, mediaType: "image/png", from: "link"}
    // {kind: "tilejson", href, from: "asset", key: "tilejson"}
}
```

`CollectionSummary.services` gives the kinds a collection points to, for a list that shows or filters them. A
picture whose URL happens to be a WMS request (a thumbnail) is not a service.

## Errors and problems

Errors about a catalog, a request or its data are `StacFinderError`s (`StacError` for requests and selections);
an argument that cannot be right is refused with a `RangeError` or a `TypeError`. `check` and `select` report
`problems`. Both carry a stable `code` and `params` beside the English `message`, so an application
shows its own translated text:

```ts
try {
    await client.select(selection);
} catch (e) {
    if (!(e instanceof StacFinderError)) throw e;
    show(translate(e.code, e.params));                         // "select.no-item", {collection, found, ...}
    for (const p of e.problems) show(translate(p.code, p.params), p.path, p.severity);
}
```

| Code | Params | Meaning |
|---|---|---|
| `http.status` | `status`, `url` | The server answered with an error status. |
| `http.network` | `url`, `reason` | No answer: network, CORS or timeout. |
| `http.not-json` | `status`, `url` | A success that is not JSON: an error page or a bot check. |
| `http.retry-after-too-long` | `status`, `url`, `waitMs` | The server asks to wait longer than `retry.maxWaitMs`. |
| `connect.failed` | `url`, `reason`, `status?` | The landing page could not be read. |
| `catalog.collection-not-found` | `collection`, `url` | A static catalog has no such collection within the crawl limits. |
| `items.not-found` | `items` | Items asked for by id do not exist. |
| `search.unsupported` | `url` | The API has no item search. |
| `search.one-collection-required` | | An API without item search is searched one collection at a time. |
| `selection.invalid` | `collection` | The selection has errors: see `problems`. |
| `select.no-item` | `collection`, `found`, `skipped`, `scanned`, `truncated` | No item is left after picking: see `problems`. |
| `stac.error` | | Any other error of the library. |

`AssetDescription.access.reason` uses `access.requester-pays`, `access.no-http-url` (`scheme`),
`access.mixed-content` and `access.authentication-required` (`refs`).

Problem codes:

| Code | Severity | Params |
|---|---|---|
| `selection.collection-unknown` | error | `collection` |
| `selection.max-items-invalid` | error | `maxItems`, `limit` |
| `selection.area-outside-extent` | error | `bbox` |
| `selection.datetime-outside-interval` | error | `interval` |
| `selection.except-excludes-everything` | error | `index` |
| `selection.except-covers-datetime` | error | `index` |
| `selection.bands-not-offered` | error | `missing`, `bands` |
| `selection.bands-unchecked` | warning | `missing`, `bands` |
| `selection.property-not-described` | warning | `property` |
| `selection.media-types-invalid` | error | `mediaTypes` |
| `select.interrupted` | warning | `page`, `status?`, `scanned` |
| `select.mosaic-picked` | warning | |
| `select.other-references-dropped` | warning | `items`, `references` |
| `select.media-types-absent`, `select.media-types-not-reached` | warning | `read`, `mediaTypes` |
| `select.excluded-by-filter` | warning | `requirement`, `excluded`, `read` |
| `select.excluded-by-months` | warning | `excluded`, `found`, `months` |
| `select.excluded-by-coverage` | warning | `excluded`, `found`, `bestCoverage` |
| `select.nothing-found` | warning | `filters` |

A code keeps its meaning and its params within a major version. `search().plan.degradations` are identified by
their `kind` in the same way.

## Protected data

Every request carries `credentials`, `requestHeaders` and `requestParameters` (`HttpRequestOptions`, the same shape
as LuciadRIA's).
They are sent only to the origin of the URL they were given for; a redirect to another origin is refused. An
`access` hook decides per request instead, for example to return a renewed token.

## Scripts

`npm run verify` type-checks, tests, builds and lints the package.
`npm run docs` writes the API reference to `build/docs`.

## License

MIT
