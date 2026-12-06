/**
 * stac-finder: find data through STAC, for web map applications.
 *
 * Connect to a STAC API, a static catalog or a collection ({@link StacClient.connect}), learn what it offers
 * ({@link StacClient.collections}, {@link StacClient.collection}), check a selection ({@link StacClient.check}) and
 * pick items ({@link StacClient.select}). Power users plan and run searches themselves ({@link StacClient.search},
 * `planSearch`, {@link StacSearch}), choose items (`coverArea`, `bestPerPeriod`, ...), and
 * resolve and sign assets ({@link resolveAsset}). Everything is plain STAC JSON in and out: the items found go to
 * the library that opens their assets, for example ria-geotiff for Cloud Optimized GeoTIFFs.
 *
 * Requests carry `credentials`, `requestHeaders` and `requestParameters` ({@link HttpRequestOptions}, the same shape
 * as LuciadRIA's), sent only to the origin they were given for. stac-finder has no dependency on LuciadRIA.
 *
 * @packageDocumentation
 * @module stac-finder
 */
export {StacClient, StacSearch} from "./client.js";
export type {ItemSource, CollectionMediaTypes, MediaTypesProgress, DateRange, TimeExtent, SeenTimes, CollectionFilter, ServerCollectionSearch, PageCursor, Queryable, SearchPage, StacClientOptions, StacProgress} from "./client.js";
export type {ServerProfile, StacCapabilities} from "./capabilities.js";
export type {QueryablesSchema} from "./plan.js";
export {describePlan} from "./plan.js";
export type {DatetimeInput, Degradation, FilterEncoding, HttpRequestSpec, PlanPart, SearchPlan, StacSearchRequest} from "./plan.js";
export {ASSET_MEDIA_TYPES, mediaTypesFilter, toCql2Text} from "./cql2.js";
export type {Cql2Json, WhereComparison} from "./cql2.js";
export {itemFootprints, itemKey} from "./select.js";
export type {Period} from "./select.js";
export {DEFAULT_SIGNERS, planetaryComputerSigner, resolveAsset} from "./assets.js";
export type {AssetSigner, ResolvedAsset} from "./assets.js";
export {nameBands, resolveBandName, stableAssetKey} from "./naming.js";
export type {BandNameSource, NamedAsset, NamedBand, ResolvedBandName} from "./naming.js";
export {assetBands, assetMediaType, isDataAsset, itemMediaTypes, isGeoTiffAsset, normaliseMediaType, type AssetMediaType} from "./bands.js";
export type {BandDescriptor, BandSummary} from "./bands.js";
export {bboxesIntersect, bboxOf, footprintOf, isGlobalBbox} from "./geometry.js";
export {assetCrs, describeAsset, describeAssets, probeAssetSize} from "./describe.js";
export type {AssetContent, AssetCrs, AssetDescription, AssetKind, CubeDimension, CubeVariable, TableColumn} from "./describe.js";
export {assetServiceKind, serviceLinks} from "./services.js";
export type {ServiceDescription, ServiceKind} from "./services.js";
export {identifyStacDocument} from "./identify.js";
export type {IdentifiedStac} from "./identify.js";
export {StacFinderError} from "./errors.js";
export type {StacFinderProblem} from "./errors.js";
export type {AccessHook, AccessKind, HttpRequestHeaders, HttpRequestOptions, HttpRequestParameters, StacFinderRequest, StacFinderRequestListener} from "./http.js";
export type {AreaInput, Bbox, Bbox3d, GeoJsonArea, GeoJsonOtherGeometry, StacAssetJson, StacCatalogJson, StacCollectionJson, StacItemCollectionJson, StacItemJson, StacLink} from "./json.js";
export {elevationHint, mediaTypeMatch} from "./catalog.js";
export type {CollectionDetails, CollectionSummary, MediaTypeMatch, PickOptions, StacCandidate, StacSelection, StacSelectionResult} from "./catalog.js";
