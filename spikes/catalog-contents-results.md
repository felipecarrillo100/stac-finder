# What the test servers catalogue (2026-11-26)

Per collection: its own assets and services, and those of one item (the first the server returns), as `describeAssets` and
`serviceLinks` describe them. A collection counts once per kind or media type. Raw records: `catalog-contents.json` (not in git).

## Collections per kind of asset

| Server | Collections | Items read | raster | datacube | vector | point-cloud | 3d | archive | service | item-index | map services |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Earth Search | 9 | 9 | 9 |  |  |  |  |  |  |  |  |
| Planetary Computer | 138 | 124 | 75 | 75 | 12 | 1 |  | 3 | 50 | 135 | 50 |
| Copernicus Data Space | 428 | 377 | 132 | 237 | 6 |  |  | 230 |  |  | 4 |
| INPE BDC | 80 | 80 | 62 | 11 |  |  |  | 5 |  |  |  |
| swisstopo | 515 | 515 | 135 | 7 | 150 | 2 |  | 386 |  |  |  |
| NRCan CCMEO | 52 | 52 | 52 |  | 4 |  |  |  |  |  |  |
| eoAPI demo | 41 | 36 | 35 | 1 | 31 |  |  |  |  |  |  |
| GEM-15 (static) | 1 | 1 | 1 |  |  |  |  |  |  |  |  |

## Data media types

| Media type | Collections | Per server |
|---|---|---|
| raster: `image/tiff; application=geotiff; profile=cloud-optimized` | 458 | Earth Search 8, Planetary Computer 75, Copernicus Data Space 124, INPE BDC 33, swisstopo 130, NRCan CCMEO 52, eoAPI demo 35, GEM-15 (static) 1 |
| datacube: `application/netcdf` | 215 | Planetary Computer 16, Copernicus Data Space 199 |
| vector: `application/geopackage+sqlite3` | 163 | Planetary Computer 3, swisstopo 125, NRCan CCMEO 4, eoAPI demo 31 |
| datacube: `application/x-hdf` | 57 | Planetary Computer 19, Copernicus Data Space 38 |
| vector: `application/geo+json` | 33 | Planetary Computer 2, swisstopo 27, NRCan CCMEO 4 |
| datacube: `application/x-netcdf` | 31 | Planetary Computer 18, INPE BDC 11, swisstopo 2 |
| raster: `image/tiff` | 31 | INPE BDC 28, swisstopo 1, NRCan CCMEO 2 |
| datacube: `application/vnd+zarr` | 17 | Planetary Computer 17 |
| vector: `application/vnd.apache.parquet` | 10 | Copernicus Data Space 1, swisstopo 9 |
| vector: `application/x-parquet` | 9 | Planetary Computer 9 |
| raster: `image/tiff; application=geotiff` | 8 | Copernicus Data Space 4, swisstopo 4 |
| datacube: `application/wmo-grib2` | 7 | Planetary Computer 6, eoAPI demo 1 |
| raster: `image/jp2` | 6 | Earth Search 2, Copernicus Data Space 4 |
| vector: `application/flatgeobuf` | 4 | Copernicus Data Space 4 |
| vector: `application/vnd.google-earth.kml+xml` | 3 | swisstopo 3 |
| datacube: `application/grib` | 3 | swisstopo 3 |
| point-cloud: `application/vnd.laszip+copc` | 2 | Planetary Computer 1, swisstopo 1 |
| vector: `application/vnd.google-earth.kmz` | 2 | Copernicus Data Space 1, swisstopo 1 |
| datacube: `application/x-hdf5` | 2 | swisstopo 2 |
| raster: `image/png` | 1 | INPE BDC 1 |
| vector: `application/x.interlis; version=2.3` | 1 | swisstopo 1 |
| point-cloud: `application/vnd.laszip` | 1 | swisstopo 1 |

## Archives: what they hold

| Holds | Collections | Per server |
|---|---|---|
| zip: not stated | 388 | Planetary Computer 3, Copernicus Data Space 229, INPE BDC 4, swisstopo 152 |
| zip: `application/x.filegdb` | 147 | swisstopo 147 |
| zip: `application/interlis+xml` | 96 | swisstopo 96 |
| zip: `application/vnd.shp` | 93 | swisstopo 93 |
| zip: `image/tiff; application=geotiff` | 42 | swisstopo 42 |
| zip: `application/pdf` | 30 | swisstopo 30 |
| zip: `application/geopackage+sqlite3` | 28 | swisstopo 28 |
| zip: `text/csv` | 27 | swisstopo 27 |
| zip: `application/x.filegdbp` | 21 | swisstopo 21 |
| zip: `application/x.ms-access` | 5 | swisstopo 5 |
| tar: not stated | 4 | Copernicus Data Space 1, swisstopo 3 |
| zip: `image/tiff` | 3 | INPE BDC 1, swisstopo 2 |
| zip: `application/x.ms-excel` | 3 | swisstopo 3 |
| zip: `application/x.ascii-grid` | 3 | swisstopo 3 |
| zip: `application/x.ascii-xyz` | 3 | swisstopo 3 |
| zip: `application/geo+json` | 2 | swisstopo 2 |
| zip: `application/xml` | 2 | swisstopo 2 |
| zip: `application/gml+xml` | 2 | swisstopo 2 |
| zip: `application/x.aixm` | 1 | swisstopo 1 |
| zip: `image/vnd.dxf` | 1 | swisstopo 1 |
| zip: `image/vnd.dwg` | 1 | swisstopo 1 |

## Map services

| Service | Collections | Per server |
|---|---|---|
| tilejson (as asset, on the item) | 49 | Planetary Computer 49 |
| wms (as link, on the collection) | 4 | Copernicus Data Space 4 |
| wms (as link, on the item) | 4 | Copernicus Data Space 4 |
| tilejson (as asset, on the collection) | 2 | Planetary Computer 2 |

## Contents described

| Extension content | Collections | Per server |
|---|---|---|
| raster (raster) | 501 | Earth Search 9, Planetary Computer 75, Copernicus Data Space 132, INPE BDC 62, swisstopo 135, NRCan CCMEO 52, eoAPI demo 35, GEM-15 (static) 1 |
| datacube (datacube) | 186 | Planetary Computer 31, Copernicus Data Space 151, INPE BDC 3, eoAPI demo 1 |
| table (vector) | 12 | Planetary Computer 11, Copernicus Data Space 1 |
| point-cloud (point-cloud) | 1 | Planetary Computer 1 |

## Coordinate reference of data assets, as the catalog states it

| Statement | Collections | Per server |
|---|---|---|
| EPSG code, on the asset | 595 | Planetary Computer 2, Copernicus Data Space 122, swisstopo 470, GEM-15 (static) 1 |
| EPSG code, on the item | 372 | Earth Search 9, Planetary Computer 40, Copernicus Data Space 238, NRCan CCMEO 52, eoAPI demo 33 |
| nothing stated | 203 | Planetary Computer 47, Copernicus Data Space 58, INPE BDC 77, swisstopo 18, eoAPI demo 3 |
| EPSG code, on the collection | 183 | swisstopo 183 |
| stated: no code | 83 | Copernicus Data Space 83 |
| WKT2 only, on the item | 38 | Planetary Computer 38 |
| PROJJSON only, on the item | 12 | Planetary Computer 12 |
| WKT2 only, on the asset | 1 | Planetary Computer 1 |

## Can a browser reach the data assets?

| Access | Collections | Per server |
|---|---|---|
| yes | 668 | Earth Search 3, Planetary Computer 1, Copernicus Data Space 7, INPE BDC 77, swisstopo 492, NRCan CCMEO 52, eoAPI demo 35, GEM-15 (static) 1 |
| needs-auth | 371 | Copernicus Data Space 371 |
| signed | 126 | Planetary Computer 126 |
| no | 39 | Earth Search 7, Planetary Computer 25, Copernicus Data Space 6, eoAPI demo 1 |

## Size stated (`file:size`) for data assets

| | Collections | Per server |
|---|---|---|
| not stated | 792 | Earth Search 7, Planetary Computer 119, Copernicus Data Space 9, INPE BDC 77, swisstopo 492, NRCan CCMEO 52, eoAPI demo 36 |
| stated | 393 | Earth Search 2, Planetary Computer 19, Copernicus Data Space 371, GEM-15 (static) 1 |

## Against the first run (2026-11-26, the classifier of the spike itself)

The three false positives of the first run are gone now that the library classifies: WMS is 4 Copernicus
collections (not 177: thumbnails are pictures), no 3D data anywhere (the file name `nccpi3sg` is a COG), and the
135 Planetary Computer `geoparquet-items` assets are item indexes, not vector data (Parquet data: 19 collections).
New in this run: eoAPI was read (41 collections), and two findings for the readers: only a third of the collections
state the size of their data assets (swisstopo, INPE and NRCan never do), and 371 Copernicus collections need
authentication for their data.
