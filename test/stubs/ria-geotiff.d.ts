// What the examples need of ria-geotiff, the reader stac-finder/cog writes for: stac-finder does not depend on it.
export declare const GeoTiffTileSetModel: {
    create(spec: object, runtime?: { signers?: readonly unknown[]; [key: string]: unknown }): Promise<{ getBandNames(): string[]; setStyle(style: object | string): Promise<unknown> }>;
};
