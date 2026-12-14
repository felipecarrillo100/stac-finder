# Changelog

## 1.3.1 (2026-12-14)

`elevationHint` stops taking radar, climate, flood and land-cover collections for elevation models (request 19). **Nothing is required of you, and one change is recommended: a guard on your side** (below). `elevationHint` keeps its signature and its return type (a reason string, or `null`), `cogSources` keeps `elevation?: {reason}`, and `api/` does not change. The answers of this release are a **subset** of the answers of 1.3.0: a collection that was flagged may not be now, and none that was not flagged is flagged now.

**What was wrong.** The description of a collection counted whole. A collection that merely *named* an elevation model as an input matched: Planetary Computer's Sentinel-1 RTC ("terrain-corrected with a DEM"), the swisstopo maps "based on the swissALTI3D terrain model", a lidar point cloud, a climate model. An application that turns the hint into a default ("open as terrain") then opened radar backscatter as terrain, and a terrain layer takes one band, so a selection of two polarizations was refused. We read 1,397 collections of 9 catalogs (the report read 305 of 5): **20 were flagged by their description alone, 6 are elevation and 14 are not.** All 14 name the model after their first sentence; the 6 name it in the first sentence, at character 14 to 38.

**What changed in the rule** (`src/catalog.ts`):

- **The description counts in its first sentence only**, at most 300 characters. A sentence ends at `.`, `!` or `?` followed by a capital letter, a bracket or a quote, or at a line break, so `e.g. 2 m` and `v1.0` do not end it. A limit of 250 characters would have kept swissBEDROCK3D (it names the model at character 138, in its second sentence), so the rule is the sentence and not a number.
- **Radar gets no hint from its description.** A collection with `sar:` summaries, or `item_assets` keys `hh`, `hv`, `vh` or `vv`. A keyword or a title still counts. This rests on two collections (Sentinel-1 RTC and GRD), and the first-sentence rule already removes them, so it is a second line of defence.
- **Height above ground is a derived product**, like canopy height and hillshade (title or id, "height above ground", "above-ground height or level", hyphens and underscores allowed). Planetary Computer's `3dep-lidar-hag` has the keyword `Elevation` and was flagged by it.
- The texts of `reason` do not change.

**Which collections change** (the ids to check on your side; all from the survey, recorded in `test/fixtures/elevation-hint.json`):

| Collection | Was | Now | Why |
|---|---|---|---|
| Planetary Computer `sentinel-1-rtc`, `sentinel-1-grd` | terrain | none | The DEM is named after the first sentence; radar |
| Planetary Computer `3dep-lidar-copc`, `conus404`, `deltares-floods` | terrain | none | The model is named after the first sentence |
| Planetary Computer `3dep-lidar-hag` | terrain (keyword) | none | Height above ground is derived |
| swisstopo `ch.bafu.gefaehrdungskarte-oberflaechenabfluss`, `ch.bafu.gewaesser-uferbestockung`, `ch.bafu.gewaesser-uferbestockung_vegetation`, `ch.bafu.wald-obere_waldgrenze`, `ch.blw.erosion-fliesswegkarte`, `ch.blw.hang_steillagen`, `ch.blw.steil_terrassenlagen_rebbau`, `ch.swisstopo.geologie-swissbedrock` | terrain | none | They are maps made with a height model, not height models |
| Copernicus Data Space `sentinel-2-l1c` | terrain | none | The model is named after the first sentence |
| swisstopo `ch.swisstopo.swissalti3d`, `swissaltiregio`, `swisssurface3d-raster` | terrain | terrain | Named in the first sentence |
| DEA Australia `nidem`, `ga_srtm_dem1sv1_0`, `ga_multi_ausbath_0` | terrain | terrain | Named in the first sentence |
| `cop-dem-glo-30` (Planetary Computer, Earth Search), `nasadem`, `3dep-seamless`, `copernicus-dem`, `cop-dem-eea-10-laea-tif` | terrain | terrain | Keyword or title, not the description |

**What to do on your side (recommended, not required).** Terrain is one band of heights, so decide from the hint **and** from what is opened:

```ts
const opened = cogSources(items, {collection});
const openBands = opened.bands.filter((b) => b.open).length;
const asTerrain = opened.elevation !== undefined && openBands === 1;
```

A hint is a default the user can change. This protects you from the next collection that a heuristic takes for something it is not; it is documented in [Open an item](docs/open-an-item.md#4-terrain-or-imagery) and in [Troubleshooting](docs/troubleshooting.md#a-collection-opens-as-terrain-and-should-not-or-does-not-and-should).

**What you can rely on.** The signature and the return type of `elevationHint` and the shape of `CogSources.elevation` are frozen until 2.0. `reason` is English text for people to read: do not parse it, its wording can change. The hint is a guess about a collection and never about a selection.

**Known limits.**

- A collection that is elevation, with no keyword, no title and no `item_assets` key that says so, and a first sentence that does not name the product, gets no hint. Every one of the 6 description-only collections of the survey is still flagged, but that is a sample.
- Products that are not heights and are not radar or height above ground are not covered by a rule. We saw none that the first-sentence rule did not already remove.
- The survey is of nine catalogs on one day; the labels (elevation or not) of the table are our reading of each title and first sentence.

Tests: `test/elevation-hint.test.ts` (new) checks the whole table against the recorded collections, the first-sentence rule, the radar guard, height above ground and `cogSources`; all 15 collections that are not elevation, and the constructed cases of the radar guard, height above ground and the sentence rule, fail it without the change. `spikes/record-elevation-fixtures.spike.ts` records the collections again.

## 1.3.0 (2026-12-14)

What the audit of the original candidate requests left, as additions. **One change costs a request:** on a server that declares no Filter extension but advertises a `queryables` link, describing a collection now makes one more GET.

- **Queryables are read where the server advertises them, Filter or not (request 1).** Earth Search declares only the Query extension and serves `eo:cloud_cover` at its `queryables` link, which the client never asked for: `queryables()` gave 7 summary entries and no cloud cover. Without Filter the client now asks the link **when the collection (or the landing page) advertises one**; it never guesses a path there, so a server without the endpoint costs nothing, and a failure or an empty answer falls back to the summaries as before. The extra request is made once per collection and kept (`client.collection(id)` reads the queryables, so it is the first description of a collection that pays). Servers with Filter behave as before.
- **That list is partial, so the summaries complete it.** Earth Search's endpoint holds `eo:cloud_cover` alone, though its Query extension takes any property. Returning the endpoint alone would have cut 7 entries to 1; for a server without Filter, the endpoint's properties now come first and the summaries' others follow, with `source: "summaries"` (Earth Search: 8 entries, was 7). With Filter, the endpoint's list is the list, as before. `check` still counts only the server's own queryables, so its warning "not among the queryables" no longer fires for cloud cover on Earth Search.
- **A `$ref` queryable gets its type from a short table (request 2, the rest).** Earth Search gives `eo:cloud_cover` as `{"$ref": "https://stac-extensions.github.io/eo/..."}` and no `type`. For a `$ref` into stac-extensions.github.io, the field named in its fragment is looked up in a table of fields whose type the extension fixes (`eo:cloud_cover`, `eo:snow_cover`, `view:*` angles: `number`; `proj:code`: `string`). No request is made for the schema; a field not in the table keeps no `type`. The table lives in `src/queryable-fields.ts` and is a list to keep up.
- **`cogSources` says when bands are not stated and when files look like one image at several resolutions (requests 5 and 6).** Two new notes: `cog.bands-not-stated` (`count`, `example`) when a file opened at once has no band declarations, so it was taken for one band, and `cog.resolutions-of-one-image` (`gsd`, `assets`, `items`) when the files of an item with no band declarations are named alike except for their resolution (swisstopo SWISSIMAGE: `..._2_2056.tif` and `..._0.1_2056.tif`; swissALTI3D likewise). Names, sources and `cog-specs.json` are unchanged: they add words, not files. Both are conservative on purpose: a first version of the second note fired on Planetary Computer Sentinel-2's `AOT`, `SCL` and `WVP` (different products at 10 and 20 m); comparing the file names removed that, and the first note is said for the files opened at once only, as many catalogs state no bands for their single-band products. Checked over every real fixture: only swisstopo's get them; Sentinel-2, Landsat, NAIP and INPE items get neither.
- **`check` reads dates (request 4, the part a patch could not do).** A new problem, `selection.datetime-invalid` (error; path `datetime` or `exceptDatetime.{n}`; param `value`), for a date or period the client cannot read (`"2024-13"`, `"banana"`, an invalid `Date`). Before, such a value went through `check` unnoticed (a `NaN` is never outside an interval) and reached the server. **`select` runs `check` and stops on errors, so it now rejects a malformed date with a `StacFinderError` carrying that problem, where it used to send it.** `search` and `plan` still validate nothing.
- **`requestCode` in the toolkit (request 10, the rest).** `requestCode(http, secretHeaders?)` of `stac-finder/toolkit` (not frozen) gives the `curl` and `fetch` text of a request: `requestCode(page.plan.http)` is `plan.code`, and `requestCode(page.next.next)` is the request of the next page, token included. No header value is written.
- **Recorded servers and the matrix re-recorded.** Earth Search shows the extra request (9 requests, was 8, and 8 queryables from `queryables`/summaries, was 7 from summaries). The rest of the fixture diff is the time of recording, the newest item of each server, INPE's count of collections in the area (3, now 4) and Copernicus's earlier 429, which did not recur.
- **Left out on purpose:** `StacFinderError.fromJSON` (a frozen error shape for a need that is still speculative), fetching the `$ref` schemas, throwing on bad input, renaming unnamed bands (it would change saved specs), a default that picks one resolution.
- Tests: `test/queryables-link.test.ts` (new), and cases in `test/cog.test.ts`, `test/building-block.test.ts` and `test/page-requests.test.ts`; each fails without the change.

## 1.2.6 (2026-12-14)

The small fixes of an audit of the original candidate requests, each checked against the code and a live server. One change of behaviour, small; the rest is documentation and tests. No change to `api/`.

- **Summary queryables have a `type`.** `queryables()` falls back to the collection's summaries when the server serves no queryables, and gave entries with no `type` (Earth Search: 0 of 7, swisstopo: 0 of 2). They now carry the type the summary says: `"number"` for a range of numbers or a list of numbers, `"string"` for strings (a range of dates too), `"boolean"`, or the `type` of a JSON Schema summary; nothing when the values are mixed or empty, and never `"integer"` (`[2056]` cannot say). The field was already optional and nothing in the library reads it, so a value that was missing is now given.
- **Which request is on a page, said plainly.** `page.plan` is the plan in use and its `http` and `code.curl` are the request of the **first** page, on every page, as `SearchPlan.http` always said. The request that fetched a later page is `next.next` of the page before it, with the server's token in its body. The comment of `SearchPage.plan` ("the plan the page was requested with") invited the other reading; it and the searching doc now say it, and `test/page-requests.test.ts` pins both facts. (The audit first took this for a bug; it was a documentation gap.)
- **What throws and what does not.** The README, the concepts and the troubleshooting pages said an argument that cannot be right is refused with a `RangeError` or `TypeError`. That holds for a misuse of the API itself (a name removed since 0.x, a selection with `bands`, options in the wrong form). A search validates nothing: coordinates out of range and a malformed `datetime` are sent, and the server answers 400 or finds nothing; `check` reports an area outside the collection's extent but not a malformed date. The docs now say so, with a "check before searching" snippet. Throwing on bad input would be a change of behaviour, not a patch.
- **A page as plain data.** `structuredClone(page)` throws a `DataCloneError` because of `footprints()`; without that member a page is plain JSON. Documented, with the two ways to get plain data (`const {footprints, ...plain} = page`, `itemFootprints(page.items)`), and pinned by a test. The method stays until 2.0.
- **For 1.3.0, on purpose:** following the `queryables` link a server advertises even without Filter conformance (Earth Search serves `eo:cloud_cover` there and the client does not ask), notes for the same image at several resolutions and for bands not stated (swisstopo), a `curlOf` for any page in the toolkit, `check` flagging a malformed `datetime`, `StacFinderError.fromJSON`.

## 1.2.5 (2026-12-14)

Internal restructuring only, no behaviour change and no change to the API (stage B of the split started in 1.2.1, limited to one part).

- **The media types of a collection move out of `client.ts`** into `src/media-types.ts`: how one collection's types are read (from `item_assets`, else from sampled items) and how many are read a few at a time. `StacClient.collectionMediaTypes` and `collectionsMediaTypes` keep their signatures and their documentation, and the client keeps the cache that `reloadCollections()` clears, so nothing about when it fills or empties changed. `client.ts` goes from 1,271 to 1,232 lines.
- **What was left in the class on purpose:** the queryables and the time extent, which are tied to the search and learning paths, and `itemsUrl`, which searches also use. Moving them would take more care than it gives back.
- Checked against `main`: the built declarations, the runtime exports of the three entries and the typedoc output (176 files) are identical; `api/`, `test/`, `index.ts` and `toolkit.ts` have no diff.

## 1.2.4 (2026-12-14)

A fix, no new API: the older STAC type of a GeoTIFF is now recognised (the USGS media type, request 7 of the original list, still open when the technical review was checked).

- **USGS Landsat opens.** Its bands are typed `image/vnd.stac.geotiff; cloud-optimized=true`, which was not read as a GeoTIFF: `isGeoTiffAsset` said `false`, `describeAsset` said `kind: "unknown"`, and `cogSources` threw `cog.no-geotiff` on a whole Landsat item. `isGeoTiffAsset` now accepts `image/vnd.stac.geotiff` as well as `image/tiff`, and `describeAsset` calls it a `raster` (an `image` when its role is `thumbnail`). Checked live: two Landsat 8 and 9 scenes now give 18 sources, none skipped.
- **Unchanged on purpose:** `mediaTypesFilter` and the `mediaTypes` of `collections` still match the text exactly, so a search for COGs lists every spelling it wants (said in the docs of opening an item). Normalising one spelling into the other would change what `itemMediaTypes` reports.
- Tests: the predicate on eleven media types, `describeAssets`, and `cogSources` on a Landsat-shaped item; each fails without the change.

## 1.2.3 (2026-12-14)

A measurement and nothing shipped: no change to `src/`, `api/`, the docs or the package contents. It prepares the availability work (per-period counts) the technical review asked for (request 18).

- **`spikes/aggregation.spike.ts`** and its results, **`spikes/aggregation-results.md`**: which servers can answer "how many items per month" and at what cost. Of five servers, two (Earth Search, USGS Landsat) declare Aggregation and serve `GET /aggregate` in one request; `POST` is a 404 on both; the three others do not serve it. The fallback of twelve `limit: 1` searches with `matched()` gives the same figures where the server reports a total, and nothing where it does not (Planetary Computer).
- **Recommendation recorded:** no new API yet; if built, an unfrozen toolkit helper first (see the results file).

## 1.2.2 (2026-12-14)

Documents and tests only: the one line of `src/` that changed is a comment (the documentation of `StacSearch.matched()`), and
`api/stac-finder.api.txt` is identical. From the review of stac-finder by MapEvolution, checked against the code: two of its
requests, a `count()` and a declared/verified report of capabilities, are already answered by what the library has, so what was
missing was the explanation, not a new member of a frozen API.

- **[Counting without reading](docs/searching.md#counting-without-reading).** `client.search({...request, limit: 1}).matched()` is the
  count: one request for one item, `{value, exact}` or `undefined`. The page says why `limit: 1` and not `limit: 0` (servers disagree about
  0), that `undefined` is unknown and not zero, that `exact: false` is an upper bound, and how to count several collections with a
  `signal`. Pinned by `test/counting.test.ts` (one request, `limit=1` on it, `numberMatched` and `context.matched`, no total, an upper bound
  when the client filters, no scan when the server ignores `limit`, abort).
- **[What the server does: declared, learned, and said](docs/concepts.md#what-the-server-does-declared-learned-and-said).** One table
  lines up, per capability, what the server declares (`client.capabilities`), what it was seen to do (`client.profile`) and what the search
  says it did (`search.plan`, degradations): the answer to "did it ignore my filter?" was in three places and is now in one.
- **[Troubleshooting](docs/troubleshooting.md#a-search-returns-fewer-items-than-expected), step 0**: did the server ignore what you sent? Read the
  plan's degradations and the profile before looking for what the client left out.
- **Not added, on purpose**: a `count()` method and a capability-report object. They would wrap `matched()`, `capabilities` and `profile`, and
  everything added to the frozen entries stays until 2.0. If an application needs either, it is a few lines over what exists.

## 1.2.1 (2026-12-14)

Internal restructuring only: no behaviour change, no change to the API (`api/stac-finder.api.txt`, the three entries, the
generated API reference and the recorded server tests are all identical to 1.2.0). `plan.ts` and `client.ts` were the two
largest files and the ones most likely to change as servers deviate, so each concern now has a file of its own before the next
features land in them. From the review of stac-finder by MapEvolution.

- **`plan.ts` (946 lines, 495 of code) is now 292 (192 of code)**: `plan-types.ts` (the request, plan and degradation types),
  `datetime.ts` (partial dates to the interval a server is sent), `filter.ts` (the filter of a request and its split between server and
  client) and `request-code.ts` (the request as a query string, curl and fetch). `plan.ts` keeps `planSearch`, `describePlan` and
  `itemMatches`, and re-exports what it held.
- **`client.ts` (1,811 lines, 895 of code) is now 1,271 (698 of code)**: `client-types.ts` (options, results, progress, page and cursor
  types) and `collection-description.ts` (`describe`, which the toolkit exports as `describeCollection`). `client.ts` re-exports what it held.
- Nothing was rewritten: each declaration moved with its documentation. Six helpers became exported inside the package so that the
  new files can share them; none is exported from an entry.

## 1.2.0 (2026-12-14)

What the library chose is now said, and a preview no longer claims more than it knows. Additions only: code written for 1.1
works unchanged, but two results carry more than before (below). From the same review as 1.1.1 (MapEvolution), checked against the code.

- **`cogSources` says when it opened one band because it had to choose.** New note `cog.opened-first-band` (`band`, `bands`, and
  `asked` when `open` named bands that were not found): with no red, green and blue in the items, only the first band is opened at once
  and the others are `lazy`. Said only when there is more than one band. The switch is `open` (`["nir", "red"]`, or `"all"`); it is in
  [Troubleshooting](docs/troubleshooting.md) and [From an item to a layer](docs/open-an-item.md).
- **The stand-in of `nir08` for `nir`, and of `lwir11` for `lwir`, is said.** New `NamedBand.roleStandIn` (the common name that stands in)
  and the note `cog.role-stand-in` (`role`, `from`, `bands`). A role given in `roles` still wins; there is no new switch.
- **`itemFootprints` says what the shape is**: `properties.footprint` is `"geometry"`, `"bbox"` (a box made from the bbox, not an outline)
  or `"none"`. The demo draws a `"bbox"` footprint fainter. A value in an untyped record: tolerate one you do not know.
- **Behaviour change: previews are found under more keys.** `properties.thumbnail` of `itemFootprints` was the `thumbnail` asset only; it is
  now `thumbnailOf(item)`, new in `stac-finder/toolkit`: an asset with the role `thumbnail`, the keys `thumbnail`, `preview`,
  `rendered_preview`, `browse` and `thumbnail_<n>`, or an asset with the role `overview`; `http` and `https`, pictures a browser shows. Items of
  Planetary Computer (`rendered_preview`) and NASA (`browse`) now have one. The demo uses the same rule.
- **The toolkit stays unfrozen, on purpose.** `thumbnailOf` and `coverageOf` evolve (a list of keys that grows, an estimate on a grid): frozen,
  they could only be corrected at 2.0. The README says so.
- **Results that carry more**: `notes` of `cogSources` may hold the two new codes, for the items that used to say nothing (the Landsat
  family, Maxar, HLS L30 for the stand-in; elevation and undeclared catalogs for the first band). The hand-off `test/fixtures/cog-specs.json` is
  unchanged: notes are not in the spec.

## 1.1.1 (2026-12-13)

Documents and tests only: nothing under `src/` changed, and `api/stac-finder.api.txt` is the same. From a review of
stac-finder by its first consumer (MapEvolution), checked against the code.

- **New page, [From an item to a layer](docs/open-an-item.md)**: the path from a picked item to a layer, in order
  (`describeAssets`, `serviceLinks`, `cogSources`, `elevationHint`, the reader and its signers), and what to show the
  user from `notes` and `skipped`. It says plainly what `cogSources` chooses when the item has no red, green and blue:
  it opens only the first band, and does not say so. How to ask for another (`roles`, `open`) is on the page.
  The page is type-checked with the others by `test/docs.test.ts`, and shipped in the package.
- **[Cancelling a request](docs/concepts.md#cancelling-a-request)**: which calls take a `signal`, that the promise
  rejects with the signal's reason (not a `StacFinderError`), and how to tell a cancellation from a failure.
- **The band vocabulary is pinned**: `test/fixtures/band-vocabulary.json`, written by `test/vocabulary.test.ts`
  (`UPDATE_FIXTURES=1`), lists the roles stac-finder writes. Its copy in ria-geotiff's tests checks that `BAND_ROLES`
  lists every one, so a role added on one side fails a build and not a user's map (as `SCL` against `scl` did).
- **`docs/compatibility.md` and the recordings in `test/fixtures/servers/` are recorded again** (2026-12-14). The
  matrix now also shows what each server says about Fields and Sort. Planetary Computer's `sentinel-2-l2a` now
  serves 4 queryables where it served 36; Copernicus Data Space answered 429 to one more request. The replay tests pass
  on the new recordings.

## 1.1.0 (2026-12-13)

Additions only: code written for 1.0 works unchanged, but `cogSources` and `nameBands` now give a role to bands that had
none (below), which a saved manifest does not have. From the reports of MapEvolution (requests 14 and ria-geotiff 5).

- **Roles from the centre wavelength.** A band that still has no role gets one when its `center_wavelength` is within
  5 nm of Sentinel-2's red-edge bands (`rededge071` 0.704 µm, `rededge075` 0.740, `rededge078` 0.783), B8A (`nir08`
  0.865) or B09 (`nir09` 0.945), and its common name is none or the shared `rededge`. Planetary Computer and Earth Search
  declare the three red-edge bands with one common name, which gave them no role; HLS declares only their
  wavelengths. A role the catalog or the application gives always wins, two bands for one role get neither, and a band
  without a wavelength (Maxar's red-edge band) keeps what it declared. `inferRoles: false` (on `nameBands` and
  `cogSources`) turns it off. The rule is a table in `src/naming.ts`: another band is another row.
- **`cogSources` says it.** New `notes`: `cog.role-from-wavelength` (`role`, `bands`) and `cog.role-left-out`
  (`role`, `bands`: bands left without the role a shared common name, or a competition for one role, would have given).
  `NamedBand` has the optional `roleFrom` and `roleLeftOut`.
- **Documented**: the stand-in of `nir08` for `nir` and of `lwir11` for `lwir` when no band has the role (Landsat,
  Maxar), in [docs/troubleshooting.md](docs/troubleshooting.md).
- The pinned hand-off `test/fixtures/cog-specs.json` changed: the Planetary Computer item's B05, B06, B07 and B09 have
  roles. The copy in ria-geotiff's tests is updated with it.

## 1.0.0 (2026-12-06)

The first published version. 0.1.0 was never published: it was the version the API was fine-tuned in, and each
change is listed below. Every old name and its new place is in [`docs/migration-0.x.md`](docs/migration-0.x.md).

### The freeze (2026-12-06)

- **The API is frozen from 1.0.0**: `stac-finder` and `stac-finder/cog` change incompatibly only in a new major
  version. `stac-finder/toolkit` is not frozen and may change in a minor version. The README's "Stability"
  section says what a minor version may add (exports, optional fields, codes, values of the open lists).
- **The frozen surface is a committed list**, `api/stac-finder.api.txt`: the exports of the two frozen entries
  and the members of their types. `test/api-surface.test.ts` compares it with the sources, so a change to the
  promise is a diff made on purpose (`UPDATE_API=1`).
- **ESLint** (typescript-eslint) with the rules that find mistakes: `no-floating-promises`,
  `no-misused-promises`, `await-thenable`, `no-unused-vars`. It runs inside `npm run verify`.
- **`npm run test:coverage`** with a floor two points under what was measured at 1.0.0 (statements 91 %,
  branches 84 %, functions 92 %, lines 95 %).
- **A workflow** (`.github/workflows/verify.yml`) runs `verify:library` (the checks without the demo, whose
  LuciadRIA comes from a private registry), the documentation check and the coverage floor on Node 20 and 22.
- **Documents**: the README is rewritten around the 1.0 names, and `docs/` holds `concepts.md`, `searching.md`,
  `authentication.md`, `static-catalogs.md`, `security.md`, `troubleshooting.md`, `migration-0.x.md` and
  `compatibility.md` (moved from `spikes/COMPATIBILITY.md`). Every TypeScript example in them is type-checked
  by `test/docs.test.ts`.
- **`resolveAsset(item, key, {signers})`**: the signers go in an options object, as in `describeAsset`, so that
  an option can be added later. The list alone is still accepted.
- **The hand-off to a COG reader is pinned**: `test/fixtures/cog-specs.json` holds specs written by
  `cogSources`; the same file is in ria-geotiff's tests, which check that its model accepts each of them.

### What a catalog sends is not trusted (2026-12-06)

- **A limit on the size of an answer.** `maxResponseBytes` (client option, default 64 MiB): the `Content-Length`
  is checked first, then the bytes are counted while reading. Over the limit the body is cancelled and the
  request fails with `http.too-large` (`params.maxBytes`).
- **Only http and https are followed.** A link from the server with another scheme (`javascript:`, `file:`,
  `data:`) fails with `link.scheme` before any request; a link that is not a URL with `link.invalid`. The new
  client option `allowLink(url)` lets an application refuse more (for example every host but the catalog's):
  such a link fails with `link.refused`.
- **Assets and services with another scheme are not offered for opening.** Such an asset is `readable: "no"`;
  such a service, published as a link or as an asset, is left out of `serviceLinks`.
- **Names from the server cannot reach a prototype.** The records keyed by them (`commonNames`, the band
  descriptions `cogSources` writes, the headers of a `next` link) have no prototype, so an asset called
  `__proto__` is a band like any other.
- **`connect` with a query string in the URL** tried `…?token=X/` as the variant with a trailing slash; the
  slash now goes at the end of the path.
- **`coverageOf` tests the bounding box of an item before its outline**, which is what costs time with thousands
  of items.
- **The abort fallback removes its listeners** (runtimes without `AbortSignal.any`).
- **What it runs on is stated**: `engines` says Node 20 or later; the README says Node 20 or later, current
  browsers, ES modules only.

### The 1.0 API (2026-12-06)

The names and shapes that 1.0.0 freezes. Every old name is listed with its new one in `docs/migration-0.x.md`.

- **Entries:** `stac-finder` (the client, its options and results, errors, assets and bands, signers, services)
  and `stac-finder/cog` are frozen. **`stac-finder/toolkit`** (new) holds the lower-level parts and may change in
  a minor release: the planner (`planSearch`, `splitFilter`, `requestFilter`, `itemMatches`), the CQL2 helpers,
  the selection helpers (`coverArea`, `bestPerPeriod`, `itemsCovering`, ...), `coverageOf`, `parseCapabilities`,
  `followNext`, `selectionToRequest`, the limits' constants.
- **Collections:** `collections(filter)` and `collection(id)` give summaries; `collectionsJson(filter?)` and
  `collectionJson(id)` give the catalog's own JSON. `findCollections`, `listCollections` and `describeCollection`
  are gone. The filter takes `area` (a bbox or a geometry), no longer `bbox`.
- **One datetime type**, `DatetimeInput`, for collection filters, searches and selections: `"2024"` now works in
  all three, and dates are read one way (`Date.parse` on free text is gone).
- **`PickOptions`** (was `Pick`, which hid TypeScript's own); **`requireBands`** in a selection (was `bands`: it
  is a check, not a filter); **`method`** is `"auto"` or `"GET"` (`"POST"` did not force POST).
- **A plan's parts are data:** `serverApplies` and `clientApplies` are lists of `{part, detail?}`, not sentences;
  `describePlan(plan)` gives the words for display.
- **One error class, `StacFinderError`**, with `code`, `params`, `problems`, the standard `cause`, and `status`,
  `url` and `body` (at most 2000 characters) when a response is behind it. `StacError` is gone. A missing asset
  (`asset.not-found`), an empty geometry (`geometry.empty`) and a filter that cannot be read (`filter.invalid`)
  have codes; an argument that cannot be right stays a `RangeError` or `TypeError`. `search()` never throws at
  once: a request that cannot be planned fails when its pages are read. "Collection not found" in a static
  catalog no longer carries an HTTP 404 that no server sent.
- **Saved shapes have a version:** `ServerProfile.version` and `PageCursor.version` are 1. A profile saved before
  is converted; one of another version is not used; a cursor of another version is refused (`cursor.version`).
  The profile's `filterApplied`, `queryApplied`, `sortApplied` and `fieldsApplied` all read `"yes"`, `"no"` or
  `"unknown"` (were `"ignored"`, `"broken"` or absent).
- **Each reading of a search is a run of its own:** two at once do not disturb each other; a page carries its
  run's `plan` and `rejected`.
- **`items(refs)` returns `{items, missing}`** on APIs and static catalogs alike; a missing item is not an error.
- **The access hook may return a promise.** `AccessKind` is `"stac-api"` (the only kind the client uses).
- **Signers:** `planetaryComputerSigner({endpoint, fetch})` with its own tokens; `sign(url, {signal}?)`;
  `DEFAULT_SIGNERS` cannot be changed (pass `[...DEFAULT_SIGNERS, mine]`).
- **Areas:** any GeoJSON geometry (a point or a line is sent as `intersects`; where the client tests an area it
  uses the geometry's bbox), and a bbox with heights (six numbers).
- **`plan(request, {exclude})`** takes options.
- **`cogSources`** writes a no-data value of NaN as `"nan"`, so a saved spec keeps it.
- Internal members (`send`, `learn`, ...) are no longer in the typings.

### Closer to the standards (2026-12-06)

- **Links are chosen by media type, not only by relation.** Servers list several links with one relation (the
  items of a collection as HTML and as GeoJSON): GeoJSON is preferred, then other JSON, then a link without a
  type; HTML only when it is the only one. For `search`, `data`, `items`, `conformance`, `queryables`, `next`,
  `root` and `parent`.
- **A collection's items are read from its `items` link** on servers without item search; the usual path
  `{api}/collections/{id}/items` is only the fallback, and the plan shows the URL that is asked.
- **The old CQL JSON (`filter:cql-json`) is not taken for CQL2 JSON**: such a server is sent CQL2 Text when it
  takes that, else the filter is tested on the client (`capabilities.filter.cqlJsonLegacy`).
- **A listing that was cut says so:** `client.truncated` lists the limits that were hit (`crawl.maxDocuments`,
  `crawl.maxDepth`, 10000 collections of a paged list).
- **An area across the antimeridian is warned about** by `check` and `select`
  (`selection.area-crosses-antimeridian`): coverage is computed on a plane.

### Before the freeze: bugs the review found (2026-12-06)

From the review of the library before its API is frozen (`docs/API-REVIEW.md`). No name or option changes here.

- **A search always ends.** A server whose empty pages point round in a circle, or to an endless row of new
  pages, was followed without end: the limits counted items, and there were none. A search now stops when a next
  link leads to a request it already made, after five pages in a row without items, and after `maxPages` pages
  (new, default 1000). The last page says why in `stopped`.
- **`matched()` asks again after a failure**; it used to keep the failed first page for the life of the search.
- **Profile listeners are called when the client learnt something**, not on every search, and `learnedAt` stays
  when nothing was learnt.
- A wait before a retry ends when the request is aborted (it could last a minute after `Retry-After`).
- The lists of collections found by area and period are kept for 16 areas, not for every one a map was panned to.
- `items()` asks for 8 items at a time, not for all at once.
- `selectionToRequest` asks for the page size `select` uses (it said 100, `select` used 1000).
- The examples in the source comments and the README are type-checked (`test/docs.test.ts`); six stale texts and
  three examples that did not compile are corrected.

### `cogSources` returns a spec (2026-12-06)

For ria-geotiff 1.0, whose `create(spec, runtime)` takes the description of the data apart from how it is run.

- **`cogSources(items).spec`** replaces `.sources`: `{sources, defaults, bandDescriptions, combine}`, plain JSON,
  to give to `GeoTiffTileSetModel.create` as it is (or with `style` or `terrain: true` added). What all sources
  share (`access: "none"`, the coordinate reference, the signer, the no-data value) is said once in `defaults`;
  what a band name means once in `bandDescriptions`; `combine` is `"bands"`, `"mosaic"` or `"time"`.
- **`notes`**: `"cog.dates-as-mosaic"` when items of several dates are combined without `per`: they are one
  mosaic, in which the first item with data hides the others where they overlap.
- **`access`** is now `"none"` (default) or `"application"`; a hook is no longer carried in the sources (it is the
  reader's `access`, in its runtime). A signer without an `id` is no longer handed over as a function: give it to
  the reader, which asks each signer whether a URL is its own.

### A signer says what it signs when named (2026-12-06)

- **`AssetSigner.signs(url)`**, optional: whether the signer may sign a URL when a source names it by its `id`.
  ria-geotiff now asks this (else `matches(url)`) before a named signer signs, so that a list of sources from
  elsewhere cannot send a signer to another host. The Planetary Computer signer, which takes no URL without its
  item, answers yes for Azure blob URLs and no other.

### `stac-finder/cog`, and bands with a name, a role and aliases (2026-11-27)

- **`cogSources` opens every tile of a mosaic at once.** The sources no longer carry `extent` and `resolution`, and
  the tiles of the bands shown are never `lazy`. Opening tiles by area did not fit LuciadRIA, whose first request
  covers the whole mosaic: it opened every file anyway, and one file that failed to open took the whole layer down.
  `lazy` remains for the bands no style reads yet and for the other periods of a time series.

- **New entry point `stac-finder/cog`:** `cogSources(items, options)` turns the items picked into the list of
  sources a Cloud Optimized GeoTIFF reader opens (the shape of `ria-geotiff`'s `sources`; plain data, no import of
  that package). Per file: URL, bands (name, role, aliases, title, unit, wavelength, data type, scale, offset,
  statistics), `period` (with `per`), nodata, nearest resampling for classes and masks (`isCategoricalAsset`),
  `crsName`, `lazy`, the signer's id
  in `sign`, and `access: "none"` or the `access` hook given. Also returned: `from` (item and asset of each
  source), `bands` (each band once), `periods`, `reference`, `elevation` (the hint) and `skipped` with codes
  (`cog.no-such-asset`, `cog.other-reference`, `access.*`). Errors: `cog.no-items`, `cog.no-geotiff`.
- **Breaking: the naming rule.** A band's name is now its asset key (per-tile keys without the item id), whatever
  the other assets are; a band of a multiband asset is `{key}_{band name}` or `{key}_b{n}`. What a band means is
  its `role` (the EO common name; one band per role; `nir08` and `lwir11` stand in for `nir` and `lwir` when those
  are absent). Before, the common name replaced the key when it was unique, so one model mixed two vocabularies.
  `nameBands` takes `names` and `roles` to fill in what a catalog leaves out; `NamedBand` gains `role`;
  `BandNameSource` loses `"common-name"` and gains `"given"`; `resolveBandName` looks up name, then alias, then
  role, and `via` is `"alias"` or `"role"`. `nameAssetBands` is gone.
- `collectionBands` gives names by the new rule; new `collectionRoles` gives what the bands mean.
- `assetBands` reads a band's `statistics` and `histogram` (Raster extension): `BandDescriptor.statistics`,
  type `BandSummary`.
- The live agreement test of CQL2 on public servers moved here: `npm run test:live` (network; not part of `verify`).

### Tooling: Vite 8 and Vitest 4 (2026-11-27)

- Development only (the demo and the tests; nothing in the published package changes): Vite `^8.3.8`,
  `@vitejs/plugin-react` `^6.3.0`, Vitest `^4.1.12`.
- `demo/package.json` says that the demo's modules have side effects. The library's `package.json` declares
  `"sideEffects": false`, and the demo lives in the same package: Vite 8's bundler took that for the demo too and
  built an empty application (227 kB instead of 15 MB).
- The demo's Vite configuration loses the `esbuild` options Vite 8 no longer uses.

### A filter applied loosely, and the explorer shows what LuciadRIA reads (2026-11-27)

Library:

- A server that applies a filter loosely is no longer taken for one that ignores it. Planetary Computer returns an
  item with 10.3 % cloud for `eo:cloud_cover <= 10`; one such item made the client give up CQL2 for the session.
  Now a filter counts as ignored only when most of a first page of at least five items fails it. When a few items
  fail (or the page is too small to tell), the filter stays on the server, every item is tested on the client too,
  and the plan says so (`filter-inexact`); nothing is learned from it.

Explorer (demo):

- Assets tab from `describeAssets`, for items and collections: size (or "ask the server"), the coordinate
  reference and where it is stated, contents, access, what an archive holds.
- Services tab from `serviceLinks`, and **Show on map** for WMS, WMTS, XYZ and TileJSON; for GeoJSON, KML and GML
  files up to 30 MB. `demo/src/map/adapters.ts` is the reference: a description becomes a `{type, model}` command,
  and that a LuciadRIA layer. A layers list on the map (show, zoom to, remove; why a layer could not be opened).
- **Pick the best** in Search (`select`): coverage, rank, one per period; the library's problem codes in the
  explorer's own words, with one-click fixes.
- A timeline of the loaded items per month or day; a click limits the list and the map to it.
- Checked in a browser on Copernicus (Urban Atlas WMS), Planetary Computer (Sentinel-2 TileJSON), Earth Search
  (one mosaic per month of 2024, by a light search) and swisstopo (GeoJSON in LV95, KML).

### Getting on with servers as they are (2026-11-27)

Evidence: the recordings of eight servers before and after (`spikes/COMPATIBILITY.md`). Copernicus Data Space
answered one `select` with three HTTP 400 and a 429; now with none of the 400.

- `select` reads light items on servers with the Fields extension: the search asks for id, geometry, times,
  cloud cover, the coordinate reference, the properties the selection filters on, and the assets only with
  `mediaTypes`; the picked items are then read in full. Works on all six test servers that declare Fields.
  `StacSelection.fullItems: true` reads everything; `StacSelectionResult.lightCandidates` says that the
  candidates not picked are light. Items that come back unusable, or picked items that cannot be read in full,
  make the search run again in full, and `ServerProfile.fieldsApplied` (`"yes"` / `"broken"`) remembers it.
- A refused page size is replaced by the maximum the server names in its answer ("exceeds maximum of 200",
  "must be <= 20"), in one step; halving stays for servers that name none.
- The order of the first page is checked when `sortby` was sent: `ServerProfile.sortApplied`, and a
  `sort-ignored` degradation in the plan when the server did not sort. Free text is not checked: what a server
  matches cannot be told from the items.
- `StacClientOptions.pacing {maxConcurrent, minIntervalMs}`: at most so many requests to an origin at a time, and
  a pause between their starts.
- `client.search(request, {source})` with an `ItemSource`: the items come from the application (a file of items,
  a stac-geoparquet index it can read), in batches, and are tested against the request on the client; the plan
  has an `item-source` degradation. No reader of any index is included.
- A static catalog's catalogs and collections are read once per client (GEM-15: 13 requests instead of 17 in the
  recorded scenario); `reloadCollections` reads them again. Items are not kept.
- Not changed: a server that declares the Filter extension without a queryables link is still asked at the usual
  path (INPE answers 404, once per collection): skipping it would lose the queryables of servers that have them.

### Map services (2026-11-27)

- `serviceLinks(holder)`: the map services of a catalog, collection or item, as plain JSON: the links of the Web
  Map Links extension (`wms`, `wmts`, `xyz`, `tilejson`, `pmtiles`, `3d-tiles`) with their fields (`wms:layers`,
  `wms:styles`, `wms:transparent`, `wms:dimensions`, `wmts:layer`, `wmts:dimensions`, `pmtiles:layers`,
  `href:servers`), and the assets that are services. Read whether or not the extension is declared.
- `assetServiceKind(key, asset)`: a TileJSON asset (role `tiles`, as Planetary Computer's), a tile template, a
  PMTiles archive, a 3D Tiles tileset, WMS or WMTS capabilities. `describeAsset` gives such assets the kind
  `"service"`. A thumbnail whose URL is a WMS request is a picture.
- `CollectionSummary.services`: the kinds of service a collection points to.
- `spikes/catalog-contents.spike.ts` now counts with `describeAssets` and `serviceLinks`.

### Asset descriptions for any format (2026-11-26)

- `describeAsset(holder, key)` and `describeAssets(holder)`, for the assets of an item or of a collection: plain
  JSON with the media type, a `kind` (`raster`, `datacube`, `vector`, `point-cloud`, `3d`, `archive`, `item-index`,
  `image`, `document`, `unknown`), whether a browser can reach it (with a reason code and the signer's id), the
  size (`file:size`), what an archive holds, the coordinate reference and the contents. Nothing is requested.
- `assetCrs(asset, {item, collection, key})`: `proj:code`, `proj:epsg`, `proj:wkt2` and `proj:projjson`, each from
  the asset, else the item, else the collection (its `item_assets` entry, then a summary with one value), with the
  `source` of the statement and `noCode` when the catalog says there is none. Read whether or not the extension is
  declared (swisstopo uses the fields without declaring it).
- Contents from the Datacube (`cube:dimensions`, `cube:variables`), Table (`table:columns`) and Point Cloud
  (`pc:*`) extensions, and bands for rasters. Item and collection statements are inherited only by assets of that
  kind of data.
- Archives: `application/x.shapefile+zip` holds `application/vnd.shp`; `scene.tif.zip` holds `image/tiff`; a plain
  zip says nothing.
- `probeAssetSize(description)`: one HEAD request for the size the catalog does not give, without credentials.
- `ResolvedAsset.reasonCode`: the reason an asset cannot be read, as a code with its values.
- Tested on real items and collections of five servers (`test/fixtures/describe.json`, recorded by
  `spikes/record-describe-fixtures.spike.ts`).

### The test servers, recorded and replayed (2026-11-26)

- `test/servers.test.ts` replays one scenario (connect, list collections, describe one, a filtered search of two
  pages, picking the least cloudy item, one sample item) against the recorded responses of eight real servers:
  Earth Search, Planetary Computer, Copernicus Data Space, INPE BDC, swisstopo, NRCan CCMEO, the eoAPI demo and
  the static GEM-15 catalog. What the client plans, learns and finds must stay as recorded; a request the
  recording does not have fails the test. No network.
- `spikes/record-servers.spike.ts` records them (about 12 s), trimming every response before the client sees it,
  and writes `spikes/COMPATIBILITY.md`: what each server declares, how the filter was sent, what the client
  learned and which requests failed.

### A building block: codes, a peer dependency, tolerant reading (2026-11-26)

- `ogc-cql2` is a peer dependency (`^1.6.2`, tested with 1.6.2 and 1.7.0), no longer a dependency: the application
  installs it and has one copy.
- Errors and problems have a stable `code` and `params` beside the English `message`, for applications that show
  their own translated texts: `StacFinderError.code` / `.params` (`"http.status"`, `"http.network"`,
  `"connect.failed"`, `"selection.invalid"`, `"select.no-item"`, ...) and `StacFinderProblem.code` / `.params`
  (`"selection.area-outside-extent"`, `"select.excluded-by-coverage"`, ...). The README lists them.
  `StacError` takes them as a sixth argument; `toJSON` includes them.
- Malformed parts of a document are dropped where it is read, instead of failing later: `links` that are no array
  of objects with an `href`, entries of `assets` and `item_assets` that are no objects (Copernicus Data Space sends
  strings in `item_assets`), `summaries` that is no object.
- `identifyStacDocument(json, url?)`: what a parsed document is (`"api"`, `"catalog"`, `"collection"`, `"item"`,
  `"item-collection"` or `"not-stac"` with a reason code), without a request.
- The documentation no longer shows calls of a particular reader: the items found go to the library that reads
  their assets.

### Renamed to stac-finder (2026-11-26)

Breaking, before the first release: the package was named `ria-stac`, which suggested LuciadRIA inside; it has
none. The `ria-` prefix is kept for LuciadRIA connectors, such as ria-geotiff.

- Package `ria-stac` → `stac-finder` (`import {StacClient} from "stac-finder"`).
- `RiaStacError` → `StacFinderError`, `RiaStacProblem` → `StacFinderProblem`, `RiaStacRequest` →
  `StacFinderRequest`, `RiaStacRequestListener` → `StacFinderRequestListener`. `StacError` and `StacClient` keep
  their names.
- The entries below use the new names.

### Media types instead of formats (2026-11-21)

Breaking, before the first release: the library names assets by their media type (STAC asset `type`), as the
standard does, and leaves names for people ("COG", "GeoTIFF") to applications.

- Renamed: `assetFormat` → `assetMediaType` (`{mediaType, inferred}`), `itemFormats` → `itemMediaTypes`,
  `formatsFilter` → `mediaTypesFilter`, the client-side CQL2 property `asset_formats` → `asset_media_types`
  (`ASSET_MEDIA_TYPES`), `collectionFormats` → `collectionMediaTypes` (`CollectionMediaTypes`, with `untyped`
  keys and an `inferred` flag per media type), `StacSelection.formats` → `mediaTypes`, and
  `CollectionDescription.assets[].format` → `mediaType`. `AssetFormat` and the format names are gone.
- `normaliseMediaType`: one spelling per media type (case, spaces, quotes and parameter order do not matter, as in
  RFC 6838). Media types are compared in that spelling and otherwise exactly: `image/tiff; application=geotiff`
  does not match a COG.
- An asset without `type` gets the media type of its file extension (`.tif` → `image/tiff`), marked `inferred`.
- `CollectionSummary.mediaTypes` and `mediaTypeSource`: the media types of `item_assets`, with no request.
- `mediaTypeMatch(known, wanted)`: `"match"`, `"no-match"` (only when `item_assets` say so), `"not-in-sample"`
  (the items read have none, others may) or `"unknown"`.
- `CollectionFilter.mediaTypes` (with `mediaTypesUnsure: "keep" | "drop"`, default keep): drops only the
  collections known not to match. Tested in the client; no server filters collections on asset media types.
- `collectionsMediaTypes(ids, {concurrency, signal, onResult, onProgress})`: the media types of many collections,
  4 at a time by default, in the order given; stopping resolves with what was read; failures are `null`.
- `CollectionSummary.subBboxes`: the areas a collection declares after its overall bbox.

### Excluded periods and time extents (2026-11-21)

- `exceptDatetime` on search requests, selections and collection filters: periods to leave out, in the forms of
  `datetime` (open ends allowed). STAC's `datetime` takes one interval only, so they go as a CQL2 filter:
  - The server gets `datetime < a OR end_datetime < a OR datetime > b` per period, ANDed with the other
    predicates: basic CQL2 on `datetime` and `end_datetime` only, because Planetary Computer (pgstac) answers HTTP
    500 to `start_datetime` and `IS NULL`. It is exact for items with an instant.
  - The client then tests the exact rule on every item (an item is left out when its span overlaps a period;
    `exceptFilter` gives it as CQL2), which covers items with a span, servers without CQL2, the Query extension
    and static catalogs. Verification of the server's filter does not count these items as violations.
  - Collections are left out when their whole declared period lies inside an excluded one.
  - `check` reports a period open at both ends, and one that covers the whole of `datetime`.
- `timeExtent(collections?, {exact, area})`: the time span to offer in a period picker. Declared periods (their
  union), widened by the items read, and with `exact` the first and last items of a sorted search; each end says
  where it comes from and whether the data goes on (`openEnd`).
- `seenTimeExtent(collections?)`: the earliest and latest times of every item the client has read (searches,
  crawls, `dateRange`), with no request.
- `dateRange` ignores `exceptDatetime` as it ignores `datetime`.

### No format preference (2026-11-20)

- stac-finder prefers no format; which formats matter is the application's or the user's choice:
  - `select()` keeps every item by default. `formats` takes any names `assetFormat` gives (`"COG"`, `"JPEG 2000"`,
    `"Zarr"`, `"XYZ (zipped)"`, ...).
  - `isDataAsset` is any asset that holds data (not thumbnails, overviews, previews or metadata), whatever its
    format.
  - `CollectionDescription.assets` lists them all, each with its `format`.
  - `AssetFormat` loses `openable`, which belonged to ria-geotiff, and gains `zipped`.

### Band naming (2026-11-20)

- Band naming (evidence: `spikes/BAND-NAMING.md` of stac-finder, nine real collections): names stay roles first (EO
  common name when unique, else the asset key), which keeps styles portable across catalogs. New:
  - Keys lose the item's id before naming (`stableAssetKey`): swisstopo's per-tile keys
    (`swissalti3d_2019_2598-1198_0.5_2056_5728.tif`) gave every tile its own band; now the tiles of a mosaic share
    one band per resolution (SWISSIMAGE: 6 tiles, 2 bands instead of 12).
  - Aliases (`nameBands`, `resolveBandName`): each band also answers to its asset key, band name and common name, so a
    style naming `B04` or `OLI_B4` finds `red`; resolving through an alias is reported. A common name several bands
    share (`rededge`) is no alias.
  - Each name says where it comes from (`BandNameSource`).
  - A multiband band whose name a single-band asset already has gets the asset key as a prefix (Planetary
    Computer's `visual` gives `visual_red`, not a second `red`).
  - The rule is in `naming.ts`, identical in stac-finder and ria-geotiff, tested by both on the shared fixtures of real
    items `test/fixtures/band-naming.json`.

### Fixed and changed after the implementation review (2026-11-20)

Evidence: the STAC API specifications, the code of other clients and servers, and live runs on Earth Search,
Planetary Computer, Copernicus Data Space, INPE, swisstopo, the eoAPI demo and GEM-15 (`spikes/live-results.md`).

- Relative hrefs of API responses (landing page links, `/collections` pages, search `next` links, item assets) are
  resolved against the URL of the response that carried them; before, only static catalogs were.
- The search method follows the `search` links: POST only when a link declares it (or when no link declares any
  method, as INPE's), GET otherwise; CQL2-text is always sent with GET (POST bodies carry CQL2-JSON only); a
  first-page POST that fails without an HTTP status (a refused CORS preflight) falls back to GET.
- Collections, items and queryables come from links: `{data link}/{id}`, the collection's `items` link (items by id
  through a search when the server has no OGC API - Features endpoint), and the `queryables` link, asked for with
  `Accept: application/schema+json`. Queryables are requested only when the Filter extension is declared (INPE and
  swisstopo answered 404).
- Redirects: a browser hides the target of `redirect: "manual"`, so every redirect of a request with headers or
  parameters was refused. Now a probe without any secret (no headers or parameters of the options, no cookies)
  finds where the redirect ends; the request is sent with its secrets only when that is the same origin, straight to
  the final URL. A redirect to another origin, one that happens only with credentials, a second redirect, and a
  redirected POST are refused. Checked in Chromium: browsers drop `Authorization` on a cross-origin redirect but
  forward other headers such as `X-Api-Key`, and a server may copy query parameters into its redirect, which is why
  following blindly is not safe.
- `Retry-After` is read as seconds or an HTTP date; a server asking to wait longer than `retry.maxWaitMs`
  (default 60 s) is not retried.
- A page of 1000 collections that does not come within 10 s is asked again with the server's default page size.
- `Pick.coverage` gains `"auto"`, the new default: one item when one contains the whole area, else the fewest items
  that cover it, with a warning (swisstopo's 1 km swissALTI3D tiles: 29 picked instead of none).
- `assetBands(asset, item?)` follows STAC 1.1 inheritance: band fields on the asset itself (one band when it has no
  band array), asset-level `raster:scale` / `raster:offset`, then the item's properties.
- Requester-pays storage is found through the storage extension v2 (`storage:refs` and `storage:schemes`).
- Static catalogs: listing collections stops at a collection (`crawl.nestedCollections` to look inside): GEM-15 is
  listed with 1 request instead of 298. `CollectionDescription.itemIndex` reports a stac-geoparquet mirror or
  Planetary Computer's `geoparquet-items` asset.
- Free-text `q` is a list of terms for basic free-text search and one string for advanced
  (`StacCapabilities.freeTextAdvanced`); ranking and sorting fall back to `start_datetime`.
- No dependency on LuciadRIA: `HttpRequestOptions`, `HttpRequestHeaders` and `HttpRequestParameters` are stac-finder's
  own types, with the same shape as LuciadRIA's.

Not done yet (each needs a spike or a live test first): the page-size policy (Copernicus refuses pages above 200),
request pacing, one async access hook with path-prefix scoping, band naming by asset key with aliases, the Fields
extension in `select`, and reading stac-geoparquet indexes.

### First version

- First version, extracted with its history from ria-geotiff's `ria-geotiff/stac` module: `StacClient` (APIs, static
  catalogs, collection URLs), collection filters (server first, then the client), search with CQL2 or the Query
  extension, item picking, asset resolution and Planetary Computer signing.
- Own errors (`StacFinderError`, `StacFinderProblem`, `StacError`) and HTTP layer (`AccessHook`, `AccessKind`,
  `StacFinderRequest`, `HttpRequestOptions`). No dependency on LuciadRIA: `HttpRequestOptions` has the same shape as
  LuciadRIA's, so the same objects serve both.
