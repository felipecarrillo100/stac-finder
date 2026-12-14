# From an item to a layer

You have items from a search and the user picked one. This page is the path from there to something on the map: what
to ask the library, in which order, and what to tell the user when it cannot be done. stac-finder describes; it does
not draw. The last step, the layer, is your map library's (here `ria-geotiff` for files, and any map layer for services).

The steps are the ones to follow, in this order, because each one is cheaper and more certain than the next:

1. [What the item holds](#1-what-the-item-holds)
2. [A map service](#2-a-map-service)
3. [Files to read as a raster](#3-files-to-read-as-a-raster)
4. [Terrain or imagery](#4-terrain-or-imagery)
5. [Open it](#5-open-it)
6. [Tell the user what was assumed](#6-tell-the-user-what-was-assumed)
7. [Several items](#7-several-items)

## 1. What the item holds

`describeAssets` says, for each asset, what kind of data it is, whether a browser can read it and which signer it needs.
It sends nothing.

```ts
import {describeAssets} from "stac-finder";

const assets = describeAssets(item, {collection});
const data = assets.filter((a) => a.kind !== "image" && a.kind !== "document");
// kind: "raster" | "vector" | "service" | "archive" | "datacube" | ...
// access.readable: "yes" | "signed" | "needs-auth" | "no", with access.reason as a code when it is "no"
```

Use it to decide what to offer. A `kind` that your application cannot show is a reason to offer a download, not an error.
Pass the `collection` when you have it: the coordinate reference and the band descriptions are often stated there.

## 2. A map service

Some items and collections point at a map service instead of holding files: WMS, WMTS, XYZ tiles, TileJSON, PMTiles,
3D Tiles. `serviceLinks` finds them in the links and assets. A service is the lightest thing to open, so ask first.

```ts
import {serviceLinks} from "stac-finder";

for (const s of serviceLinks(item)) {
    if (s.kind === "wms") addWmsLayer(s.href, s.layers ?? [], {transparent: s.transparent, format: s.mediaType});
    else if (s.kind === "xyz") addTileLayer(s.href, s.servers);
}
```

`demo/src/map/adapters.ts` turns each kind into a layer command and says why it cannot show one (no layer named,
vector tiles in a 2D raster map). Copy its structure: a function from a description to a command or a reason.

## 3. Files to read as a raster

For Cloud Optimized GeoTIFFs, `cogSources` (from `stac-finder/cog`) turns the items into the list of files a COG reader
opens. When the items hold no GeoTIFF it throws a `StacFinderError` with the code `cog.no-geotiff`, and `params.held`
lists what they hold: that is your cue to fall back to another kind in step 1.

```ts
import {cogSources} from "stac-finder/cog";

try {
    const opened = cogSources([item], {collection});
    show(opened.bands.map((b) => `${b.name}${b.role ? ` (${b.role})` : ""}`));
} catch (e) {
    if (e instanceof StacFinderError && e.code === "cog.no-geotiff") show("No GeoTIFF to open here", e.params);
    else throw e;
}
```

What `cogSources` chooses for you, and how to say otherwise:

| Choice | Default | Change it with |
|---|---|---|
| Which assets | Every data asset that is a GeoTIFF | `assets` |
| Band names and roles | From the keys and the catalog's `common_name`; roles from the centre wavelength when it is missing | `names`, `roles`, `inferRoles: false` |
| What opens at once | `red`, `green` and `blue` when the item has all three; **otherwise only the first band of the first asset**. The other bands are `lazy`: they open when a style first reads them | `open: ["nir", "red"]` or `open: "all"` |
| Several dates | One mosaic of all the items | `per: "year"`, `"month"`, ... |
| Credentials | None go to the files (`access: "none"`) | `access: "application"` |

"A GeoTIFF" is decided by the media type: `image/tiff` with any parameters, or the older `image/vnd.stac.geotiff` (USGS
Landsat still serves `image/vnd.stac.geotiff; cloud-optimized=true`); an asset with no type counts when its file ends in
`.tif` or `.tiff`. The filters on media types (`mediaTypes` on `collections`, `mediaTypesFilter`) match the text
exactly, so a search for Landsat COGs must list `image/vnd.stac.geotiff; cloud-optimized=true` as well.

The second row surprises most people the first time. An item whose assets have no red, green and blue (a single
elevation band, or a catalog that publishes no band declarations) opens as one band. Since 1.2.0 `notes` says so, with
`cog.opened-first-band` (the band it chose, and how many there are); before 1.2.0 nothing told you. When the layer looks like one
grey band and you expected colour, give the roles or ask for the bands:

```ts
const colour = cogSources([item], {roles: {image: ["red", "green", "blue", "nir"]}});   // a catalog without band declarations
const everything = cogSources([item], {open: "all"});
```

## 4. Terrain or imagery

`cogSources` says in `elevation.reason` when the collection looks like elevation, and `elevationHint(collection)` gives the same evidence from a collection alone, before you have items. **It is a guess about a whole collection, made from text that catalogs write for people. It is never a fact about what the user picked.** STAC has no field that says "this is a height model".

The evidence, strongest first (`reason` names one of them):

| Evidence | Example | How far to trust it |
|---|---|---|
| A keyword | `Elevation`, `DEM`, `DTM`, `DSM`, `Terrain`, `Bathymetry`, `Topography` | Strong: a person tagged the collection |
| The title | "Copernicus DEM", "digital terrain model" | Strong |
| An `item_assets` key | `dem`, `dtm`, `dsm`, `elevation`, `height` | Fairly strong; it names a file, not the collection |
| The description | "The swissALTI3D is a digital elevation model of Switzerland" | Weakest: only its **first sentence** counts (at most 300 characters), since 1.3.1 |

Left out, whatever the text says:

- **Derived products**: vegetation, canopy, tree or building height, **height above ground**, relief shading and hillshade.
- **Radar**: a collection with `sar:` summaries, or assets `hh`, `hv`, `vh` or `vv`, gets no hint from its description, because "terrain-corrected with a DEM" names an input. A keyword or a title still counts.

A catalog that says nothing gives no hint, so a hint missing is not proof that the data is not elevation.

**Guard against a wrong guess.** Terrain is **one band of heights**. A selection that opens several bands (the polarizations of radar, a stack of layers) is imagery whatever the hint says, and a hint is a default the user can change, not a decision:

```ts
const opened = cogSources(items, {collection});
const openBands = opened.bands.filter((b) => b.open).length;
// The hint is about the collection; what is opened is the selection. Terrain only when both agree.
const asTerrain = opened.elevation !== undefined && openBands === 1;
const spec = asTerrain ? {...opened.spec, terrain: true} : opened.spec;
if (asTerrain && opened.elevation) show(`Opened as terrain: ${opened.elevation.reason}`);   // and let the user switch it
```

Do not parse `reason`: it is English text for people, and its wording can change. If you need to tell the kinds of evidence apart, ask for what you need from the collection itself (keywords, `item_assets`).

See [A collection opens as terrain and should not](troubleshooting.md#a-collection-opens-as-terrain-and-should-not-or-does-not-and-should) when the guess is wrong.

## 5. Open it

Give the spec to the reader with the signers, because a Planetary Computer file needs a token before it can be read.

```ts
import {DEFAULT_SIGNERS} from "stac-finder";

const {spec} = cogSources([item], {collection});
const model = await GeoTiffTileSetModel.create(spec, {signers: DEFAULT_SIGNERS});
await model.setStyle({render: {type: "pseudocolor", expression: "(nir - red) / (nir + red)", stretch: [-1, 1]}});
```

The same `signers` go to `cogSources` and to the reader; the default is `DEFAULT_SIGNERS`, so the two agree unless you
pass your own to one of them. A style written with roles (`red`, `nir`) works on any catalog whose bands have them.

## 6. Tell the user what was assumed

`cogSources` returns what it did, as codes with values, so that your interface can say it in the user's language.
Show `notes` as information and `skipped` as the files that were left out.

```ts
const result = cogSources(items, {collection});
for (const n of result.notes) show(translate(n.code, n.params));        // cog.dates-as-mosaic, cog.role-from-wavelength, ...
for (const s of result.skipped) show(translate(s.reason.code, {...s.reason.params, item: s.item, key: s.key}));
```

The codes are in [Troubleshooting](troubleshooting.md#codes). The signals worth showing: `cog.opened-first-band` (the layer is one band, not colour), `cog.dates-as-mosaic` (the
first item with data hides the others where they overlap), `cog.other-reference` (a file in another coordinate
reference was left out) and `access.requester-pays` or `access.no-http-url` (the file cannot be reached from a browser).
`cog.opened-first-band` says that only one band was opened because the library had to choose (see step 3). Roles also have notes:
`cog.role-from-wavelength` (`inferRoles: false` turns it off), `cog.role-left-out`, and `cog.role-stand-in`, when `nir08` stands in for
`nir` or `lwir11` for `lwir` (a role you give in `roles` wins). Two more say what the catalog left out: `cog.bands-not-stated` (the files have no band
declarations, so each is taken for one band) and `cog.resolutions-of-one-image` (files of an item that look like one image at several resolutions, as swisstopo's do; `assets` chooses one).

## 7. Several items

The same call takes several items. Which of them belong together is yours to decide before you call it: it combines
what it is given.

```ts
const tiles = items.filter((i) => i.properties.datetime?.startsWith("2024-06-01"));   // one date
const scenes = items;
const mosaic = cogSources(tiles, {collection});                         // tiles of one date: one mosaic
const series = cogSources(scenes, {collection, per: "month"});         // one source per month; the reader shows the last first
show(series.periods);                                                  // ["2024-05", "2024-06", ...]
```

Items that do not share a coordinate reference cannot be one layer: the most frequent reference stays, the rest are in
`skipped` with `cog.other-reference`.

## Next

- [Searching](searching.md): how to get the items.
- [Authentication](authentication.md): signers and credentials for files.
- [Troubleshooting](troubleshooting.md): every code a note or an error can carry.
