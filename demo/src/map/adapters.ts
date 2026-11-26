/**
 * Reference adapters: from what stac-finder describes (a map service, or a file LuciadRIA reads itself) to a layer.
 *
 * Two steps, so that an application can keep the first and replace the second:
 * 1. `commandOfService` / `commandOfAsset`: a description becomes a plain `{type, model}` command. No LuciadRIA
 *    here. The types and model fields are the ones a LuciadRIA application typically uses: `wms`, `wmts`, `tms`
 *    (XYZ tiles), `geojson`, `gml`, `kml`; `mvt` and `ogc3dtiles` are named but this 2D demo does not draw them.
 * 2. `createLayer`: a command becomes a LuciadRIA model and layer.
 *
 * COG and other formats that need a reader of their own are not here: they belong to that reader's package.
 */
import {GMLCodec} from "@luciad/ria/model/codec/GMLCodec.js";
import {GeoJsonCodec} from "@luciad/ria/model/codec/GeoJsonCodec.js";
import {FeatureModel} from "@luciad/ria/model/feature/FeatureModel.js";
import {KMLModel} from "@luciad/ria/model/kml/KMLModel.js";
import {UrlStore} from "@luciad/ria/model/store/UrlStore.js";
import {UrlTileSetModel} from "@luciad/ria/model/tileset/UrlTileSetModel.js";
import {WMSTileSetModel} from "@luciad/ria/model/tileset/WMSTileSetModel.js";
import {WMTSTileSetModel} from "@luciad/ria/model/tileset/WMTSTileSetModel.js";
import {addReference, getReference, isValidReferenceIdentifier, parseWellKnownText} from "@luciad/ria/reference/ReferenceProvider.js";
import {createBounds} from "@luciad/ria/shape/ShapeFactory.js";
import {FeatureLayer} from "@luciad/ria/view/feature/FeatureLayer.js";
import {KMLLayer} from "@luciad/ria/view/kml/KMLLayer.js";
import type {Layer} from "@luciad/ria/view/Layer.js";
import {RasterTileSetLayer} from "@luciad/ria/view/tileset/RasterTileSetLayer.js";
import {DEFAULT_SIGNERS, type AssetDescription, type ServiceDescription} from "stac-finder";

/** A layer as data: what kind of source, and what its model needs. Plain JSON. */
export type LayerCommand =
    | { type: "wms"; label: string; model: { url: string; layers: { layer: string; style?: string }[]; transparent?: boolean; imageFormat?: string } }
    | { type: "wmts"; label: string; model: { url: string; layer: string } }
    | { type: "tms"; label: string; model: { url: string; subdomains?: string[]; levelCount?: number } }
    | { type: "tilejson"; label: string; model: { url: string } }
    | { type: "geojson" | "gml"; label: string; model: { url: string; reference?: string; signer?: string } }
    | { type: "kml"; label: string; model: { url: string } };

/** Why something cannot be shown here, in words for the user. */
export interface NotShown { reason: string }

/** Whole files are loaded into memory: larger ones are not offered. */
export const WHOLE_FILE_LIMIT = 30 * 1024 * 1024;

const MEDIA: Record<string, "geojson" | "gml" | "kml"> = {
    "application/geo+json": "geojson", "application/gml+xml": "gml", "application/vnd.google-earth.kml+xml": "kml",
};

/** The command of a map service, or why this demo does not show it. */
export function commandOfService(s: ServiceDescription): LayerCommand | NotShown {
    const label = s.title ?? `${s.kind.toUpperCase()}${s.layers?.length ? ` ${s.layers.join(", ")}` : ""}`;
    switch (s.kind) {
        case "wms": {
            if (!s.layers?.length) return {reason: "The catalog names no WMS layer (wms:layers): choose one from the service's capabilities."};
            // The service URL without request parameters: the model writes its own.
            const url = s.href.replace(/[?&](service|request|version)=[^&]*/gi, "").replace(/\?$/, "");
            return {type: "wms", label, model: {url, layers: s.layers.map((layer, i) => ({layer, ...(s.styles?.[i] ? {style: s.styles[i]} : {})})),
                ...(s.transparent !== undefined ? {transparent: s.transparent} : {}), ...(s.mediaType?.startsWith("image/") ? {imageFormat: s.mediaType} : {})}};
        }
        case "wmts":
            if (!s.layers?.length) return {reason: "The catalog names no WMTS layer (wmts:layer)."};
            return {type: "wmts", label, model: {url: s.href, layer: s.layers[0]}};
        case "xyz":
            if (s.tiles === "vector") return {reason: "Vector tiles: this demo draws raster tiles only (a LuciadRIA application adds them as a vector tile layer)."};
            // LuciadRIA counts tile rows from the bottom: {-y} reads rows counted from the top, as XYZ services do.
            return {type: "tms", label, model: {url: s.href.replace(/\{y\}/g, "{-y}"), ...(s.servers ? {subdomains: s.servers} : {})}};
        case "tilejson":
            return {type: "tilejson", label, model: {url: s.href}};
        case "pmtiles":
            return {reason: "PMTiles: this demo does not draw it (a LuciadRIA application adds it as a vector tile layer)."};
        case "3d-tiles":
            return {reason: "3D Tiles need a 3D map: this demo's map is 2D."};
    }
}

/** The command of a file LuciadRIA reads itself (GeoJSON, GML, KML), or why this demo does not show the asset. */
export function commandOfAsset(a: AssetDescription): LayerCommand | NotShown {
    const type = MEDIA[(a.mediaType ?? "").split(";")[0]];
    if (!type) {
        if (a.kind === "archive") return {reason: `An archive${a.archive?.holds ? ` of ${a.archive.holds}` : ""}: download it.`};
        if (a.kind === "raster") return {reason: "A raster file: it needs a reader, such as ria-geotiff for Cloud Optimized GeoTIFF."};
        return {reason: "LuciadRIA has no reader for this format built in: download it, or use a reader for it."};
    }
    if (a.access.readable === "no") return {reason: "A browser cannot reach it."};
    if (a.access.readable === "needs-auth") return {reason: "It needs authentication."};
    if (a.size && a.size.bytes > WHOLE_FILE_LIMIT) return {reason: `Too large to load whole (${Math.round(a.size.bytes / 1048576)} MB, the limit here is ${WHOLE_FILE_LIMIT / 1048576} MB): download it.`};
    if (type === "kml") return {type, label: a.title ?? a.key, model: {url: a.href}};
    // GeoJSON is in longitude/latitude unless the catalog says otherwise; GML says it itself, the catalog's code is the fallback.
    return {type, label: a.title ?? a.key, model: {url: a.href, ...(a.crs.code ? {reference: a.crs.code} : {}), ...(a.access.signer ? {signer: a.access.signer} : {})}};
}

const WEB_MERCATOR_HALF = 20037508.342789244;

/**
 * Definitions of coordinate references LuciadRIA does not ship, as WKT (version 1), by code: an application
 * registers the ones its data uses (or loads them on demand). Here: CH1903+ / LV95, for swisstopo.
 */
const DEFINITIONS: Record<string, string> = {
    "EPSG:2056": 'PROJCS["CH1903+ / LV95",GEOGCS["CH1903+",DATUM["CH1903+",SPHEROID["Bessel 1841",6377397.155,299.1528128,AUTHORITY["EPSG","7004"]],TOWGS84[674.374,15.056,405.346,0,0,0,0],AUTHORITY["EPSG","6150"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4150"]],PROJECTION["Swiss_Oblique_Mercator"],PARAMETER["latitude_of_center",46.9524055555556],PARAMETER["longitude_of_center",7.43958333333333],PARAMETER["azimuth",90],PARAMETER["rectified_grid_angle",90],PARAMETER["scale_factor",1],PARAMETER["false_easting",2600000],PARAMETER["false_northing",1200000],UNIT["metre",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],AUTHORITY["EPSG","2056"]]',
};

/** The reference of a code (registered first when its definition is here), or a plain message when LuciadRIA does not know it. */
function referenceOf(code: string) {
    try {
        if (!isValidReferenceIdentifier(code) && DEFINITIONS[code]) addReference(parseWellKnownText(DEFINITIONS[code]), code);
        return getReference(code);
    } catch {
        throw new Error(`LuciadRIA does not know the coordinate reference ${code}: register its definition first (addReference).`);
    }
}

function tileLayer(label: string, url: string, options: { subdomains?: string[]; levelCount?: number } = {}): Layer {
    const reference = getReference("EPSG:3857");
    const model = new UrlTileSetModel({
        baseURL: url, ...(options.subdomains ? {subdomains: options.subdomains} : {}),
        structure: {reference, bounds: createBounds(reference, [-WEB_MERCATOR_HALF, 2 * WEB_MERCATOR_HALF, -WEB_MERCATOR_HALF, 2 * WEB_MERCATOR_HALF]),
            level0Columns: 1, level0Rows: 1, tileWidth: 256, tileHeight: 256, levelCount: options.levelCount ?? 22},
    });
    return new RasterTileSetLayer(model, {label});
}

/** The LuciadRIA layer of a command. Rejects with a message for the user when the source cannot be opened. */
export async function createLayer(command: LayerCommand): Promise<Layer> {
    const {label} = command;
    switch (command.type) {
        case "wms": {
            const {url, layers, transparent, imageFormat} = command.model;
            const model = await WMSTileSetModel.createFromURL(url, layers, {...(transparent !== undefined ? {transparent} : {}), ...(imageFormat ? {imageFormat} : {})});
            return new RasterTileSetLayer(model, {label});
        }
        case "wmts":
            return new RasterTileSetLayer(await WMTSTileSetModel.createFromURL(command.model.url, {layer: command.model.layer}), {label});
        case "tms":
            return tileLayer(label, command.model.url, command.model);
        case "tilejson": {
            // The document gives the tile template and the zoom levels; vector tiles say so with vector_layers.
            const response = await fetch(command.model.url);
            if (!response.ok) throw new Error(`The TileJSON document answered HTTP ${response.status}.`);
            const doc = await response.json() as { tiles?: string[]; maxzoom?: number; vector_layers?: unknown };
            if (doc.vector_layers) throw new Error("Vector tiles: this demo draws raster tiles only.");
            if (!doc.tiles?.length) throw new Error("The TileJSON document lists no tile URL.");
            return tileLayer(label, doc.tiles[0].replace(/\{y\}/g, "{-y}"), {levelCount: (doc.maxzoom ?? 21) + 1});
        }
        case "kml":
            return new KMLLayer(new KMLModel(command.model.url), {label});
        case "geojson":
        case "gml": {
            const {reference, signer} = command.model;
            // A signed asset (Planetary Computer): the signer named in the description gives the URL to read.
            const sign = signer ? DEFAULT_SIGNERS.find((s) => s.id === signer) : undefined;
            const url = sign ? await sign.sign(command.model.url) : command.model.url;
            // GeoJSON writes longitude first, also when the catalog calls its reference EPSG:4326.
            const ref = referenceOf(command.type === "geojson" && (!reference || reference === "EPSG:4326") ? "CRS:84" : reference ?? "CRS:84");
            const codec = command.type === "geojson" ? new GeoJsonCodec({generateIDs: true, reference: ref}) : new GMLCodec({reference: ref});
            const model = new FeatureModel(new UrlStore({target: url, codec}), {reference: ref});
            return new FeatureLayer(model, {label, selectable: true});
        }
    }
}
