/**
 * The lower-level parts of stac-finder, for applications that build on them: the planner that turns a request
 * into what a server is sent and what the client checks, the CQL2 helpers, the helpers that pick and group items,
 * and the geometry they use.
 *
 * **Not part of the 1.0 freeze.** Everything here is documented and tested, and may change in a minor release
 * when the internals it exposes change; such a change is listed in the changelog. What the main entry
 * (`stac-finder`) and `stac-finder/cog` export does not change before 2.0.
 *
 * ```ts
 * import {planSearch, coverArea} from "stac-finder/toolkit";
 * ```
 *
 * @packageDocumentation
 * @module toolkit
 */
export {describe as describeCollection, COLLECTION_PAGE_SIZE} from "./client.js";
export type {CollectionDescription} from "./client.js";
export {followNext} from "./search.js";
export {codeOf as requestCode} from "./request-code.js";
export {parseCapabilities, emptyProfile} from "./capabilities.js";
export {planSearch, normaliseDatetime, itemMatches, requestFilter, exceptFilter, splitFilter} from "./plan.js";
export type {FilterSplit} from "./plan.js";
export {cql2Predicate, evaluateCql2, whereToCql2, whereToQuery} from "./cql2.js";
export {bestPerPeriod, coverArea, dedupeItems, defaultScore, groupItems, itemsCovering, periodOf, solarLongitude, sortItems} from "./select.js";
export {isPlanetaryComputerItem, isPlanetaryComputerUrl} from "./assets.js";
export {coverageOf, intersectsArea} from "./geometry.js";
export {collectionBands, collectionRoles, SELECT_MAX_ITEMS, SELECT_MAX_ITEMS_LIMIT, SELECT_PAGE_SIZE, SELECT_SCAN_LIMIT, selectionToRequest} from "./catalog.js";
export {thumbnailOf} from "./select.js";
