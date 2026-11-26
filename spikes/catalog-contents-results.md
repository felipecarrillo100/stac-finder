# What the test servers catalogue (2026-11-26)

Per collection: its document (links, collection assets, item_assets) and one item (the first the server returns).
A collection counts once per kind or format. Raw records: `catalog-contents.json`.

**Failed:** eoAPI demo: The operation was aborted due to timeout

## Collections per kind

| Server | Collections | Items read | raster | datacube | vector | point cloud | 3D / mesh | service | archive |
|---|---|---|---|---|---|---|---|---|---|
| Earth Search | 9 | 9 | 9 |  | 1 |  |  |  |  |
| Planetary Computer | 138 | 124 | 76 | 75 | 117 | 1 | 1 | 50 | 3 |
| Copernicus Data Space | 428 | 382 | 167 | 253 | 10 |  |  | 177 | 270 |
| INPE BDC | 80 | 80 | 62 | 13 |  |  |  |  | 6 |
| swisstopo | 515 | 515 | 135 | 7 | 150 | 2 |  |  | 386 |
| NRCan CCMEO | 52 | 52 | 52 |  | 4 |  |  |  |  |
| GEM-15 (static) | 1 | 1 | 1 |  |  |  |  |  |  |

## raster

| Format | Collections per server | Found as |
|---|---|---|
| COG | Earth Search 8, Planetary Computer 76, Copernicus Data Space 158, INPE BDC 40, swisstopo 130, NRCan CCMEO 52, GEM-15 (static) 1 | item_assets, item asset |
| GeoTIFF (COG not declared) | Copernicus Data Space 5, INPE BDC 29, swisstopo 5, NRCan CCMEO 2 | item_assets, item asset |
| image/jpeg (as data) | swisstopo 10 | item asset, item link |
| JPEG 2000 | Earth Search 2, Copernicus Data Space 4 | item_assets, item asset |
| image/png (as data) | INPE BDC 1, swisstopo 3, NRCan CCMEO 1 | item_assets, item asset, item link |

<details><summary>Examples</summary>

- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `red` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `green` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `blue` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `visual` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `nir` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `swir22` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `rededge2` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `rededge3` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `rededge1` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `swir16` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `wvp` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `nir08` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `scl` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `aot` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `coastal` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `nir09` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `cloud` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `snow` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item_assets): `preview` `image/tiff; application=geotiff; profile=cloud-optimized` 
- Earth Search `sentinel-2-pre-c1-l2a` (item asset): `red` `image/tiff; application=geotiff; profile=cloud-optimized` https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/…/B04.tif
- Earth Search `sentinel-2-pre-c1-l2a` (item asset): `green` `image/tiff; application=geotiff; profile=cloud-optimized` https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/…/B03.tif
- Earth Search `sentinel-2-pre-c1-l2a` (item asset): `blue` `image/tiff; application=geotiff; profile=cloud-optimized` https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/…/B02.tif
- Earth Search `sentinel-2-pre-c1-l2a` (item asset): `visual` `image/tiff; application=geotiff; profile=cloud-optimized` https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/…/TCI.tif
- Earth Search `sentinel-2-pre-c1-l2a` (item asset): `nir` `image/tiff; application=geotiff; profile=cloud-optimized` https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/…/B08.tif
- Earth Search `sentinel-2-pre-c1-l2a` (item asset): `swir22` `image/tiff; application=geotiff; profile=cloud-optimized` https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/…/B12.tif

</details>

## datacube

| Format | Collections per server | Found as |
|---|---|---|
| NetCDF / HDF | Planetary Computer 53, Copernicus Data Space 253, INPE BDC 11, swisstopo 4 | item_assets, item asset, collection asset, item link |
| Zarr | Planetary Computer 17 | item_assets, item asset, collection asset |
| GRIB | Planetary Computer 6, INPE BDC 2, swisstopo 3 | item_assets, item asset, collection asset |

<details><summary>Examples</summary>

- Planetary Computer `cil-gdpcir-cc-by` (item_assets): `pr` `application/vnd+zarr` 
- Planetary Computer `cil-gdpcir-cc-by` (item_assets): `tasmax` `application/vnd+zarr` 
- Planetary Computer `cil-gdpcir-cc-by` (item_assets): `tasmin` `application/vnd+zarr` 
- Planetary Computer `cil-gdpcir-cc-by` (item asset): `pr` `application/vnd+zarr` abfs://cil-gdpcir/ScenarioMIP/NUIST/NESM3/ssp585/r1i1p1f1/day/pr/v1.1.zarr
- Planetary Computer `cil-gdpcir-cc-by` (item asset): `tasmax` `application/vnd+zarr` abfs://cil-gdpcir/ScenarioMIP/NUIST/NESM3/ssp585/r1i1p1f1/day/tasmax/v1.1.zarr
- Planetary Computer `cil-gdpcir-cc-by` (item asset): `tasmin` `application/vnd+zarr` abfs://cil-gdpcir/ScenarioMIP/NUIST/NESM3/ssp585/r1i1p1f1/day/tasmin/v1.1.zarr
- Planetary Computer `cil-gdpcir-cc-by-sa` (item_assets): `pr` `application/vnd+zarr` 
- Planetary Computer `cil-gdpcir-cc-by-sa` (item_assets): `tasmax` `application/vnd+zarr` 
- Planetary Computer `cil-gdpcir-cc-by-sa` (item_assets): `tasmin` `application/vnd+zarr` 
- Planetary Computer `cil-gdpcir-cc-by-sa` (item asset): `pr` `application/vnd+zarr` abfs://cil-gdpcir/ScenarioMIP/CCCma/CanESM5/ssp585/r1i1p1f1/day/pr/v1.1.zarr
- Planetary Computer `cil-gdpcir-cc-by-sa` (item asset): `tasmax` `application/vnd+zarr` abfs://cil-gdpcir/ScenarioMIP/CCCma/CanESM5/ssp585/r1i1p1f1/day/tasmax/v1.1.zarr
- Planetary Computer `cil-gdpcir-cc-by-sa` (item asset): `tasmin` `application/vnd+zarr` abfs://cil-gdpcir/ScenarioMIP/CCCma/CanESM5/ssp585/r1i1p1f1/day/tasmin/v1.1.zarr
- Planetary Computer `cil-gdpcir-cc0` (item_assets): `pr` `application/vnd+zarr` 
- Planetary Computer `cil-gdpcir-cc0` (item_assets): `tasmax` `application/vnd+zarr` 
- Planetary Computer `cil-gdpcir-cc0` (item_assets): `tasmin` `application/vnd+zarr` 
- Planetary Computer `cil-gdpcir-cc0` (item asset): `pr` `application/vnd+zarr` abfs://cil-gdpcir/ScenarioMIP/INM/INM-CM5-0/ssp585/r1i1p1f1/day/pr/v1.1.zarr
- Planetary Computer `cil-gdpcir-cc0` (item asset): `tasmax` `application/vnd+zarr` abfs://cil-gdpcir/ScenarioMIP/INM/INM-CM5-0/ssp585/r1i1p1f1/day/tasmax/v1.1.zarr
- Planetary Computer `cil-gdpcir-cc0` (item asset): `tasmin` `application/vnd+zarr` abfs://cil-gdpcir/ScenarioMIP/INM/INM-CM5-0/ssp585/r1i1p1f1/day/tasmin/v1.1.zarr
- Planetary Computer `conus404` (collection asset): `zarr-abfs` `application/vnd+zarr` az://noaa/conus404.zarr
- Planetary Computer `conus404` (collection asset): `zarr-https` `application/vnd+zarr` https://azureopendatastorage.blob.core.windows.net/…/conus404.zarr
- Planetary Computer `daymet-annual-hi` (collection asset): `zarr-abfs` `application/vnd+zarr` abfs://daymet-zarr/annual/hi.zarr
- Planetary Computer `daymet-annual-hi` (collection asset): `zarr-https` `application/vnd+zarr` https://daymeteuwest.blob.core.windows.net/…/hi.zarr
- Planetary Computer `daymet-annual-na` (collection asset): `zarr-abfs` `application/vnd+zarr` abfs://daymet-zarr/annual/na.zarr
- Planetary Computer `daymet-annual-na` (collection asset): `zarr-https` `application/vnd+zarr` https://daymeteuwest.blob.core.windows.net/…/na.zarr
- Planetary Computer `daymet-annual-pr` (collection asset): `zarr-abfs` `application/vnd+zarr` abfs://daymet-zarr/annual/pr.zarr

</details>

## vector

| Format | Collections per server | Found as |
|---|---|---|
| GeoPackage | Planetary Computer 3, swisstopo 125, NRCan CCMEO 4 | item_assets, item asset, collection asset |
| (Geo)Parquet | Planetary Computer 117, swisstopo 9 | collection asset, item_assets, item asset |
| GeoJSON | Earth Search 1, Planetary Computer 2, Copernicus Data Space 3, swisstopo 27, NRCan CCMEO 4 | item link, item_assets, item asset, collection asset |
| KML | Copernicus Data Space 1, swisstopo 4 | item_assets, item asset |
| FlatGeobuf | Copernicus Data Space 4 | item asset |
| GML | Copernicus Data Space 2 | collection link |
| INTERLIS | swisstopo 1 | item asset |

<details><summary>Examples</summary>

- Earth Search `sentinel-2-l2a` (item link): rel `derived_from` `application/geo+json` https://earth-search.aws.element84.com/…/S2B_9UYP_20261126_0_L1C
- Planetary Computer `3dep-lidar-classification` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/3dep-lidar-classification.parquet
- Planetary Computer `3dep-lidar-dsm` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/3dep-lidar-dsm.parquet
- Planetary Computer `3dep-lidar-dtm` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/3dep-lidar-dtm.parquet
- Planetary Computer `3dep-lidar-dtm-native` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/3dep-lidar-dtm-native.parquet
- Planetary Computer `3dep-lidar-hag` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/3dep-lidar-hag.parquet
- Planetary Computer `3dep-lidar-intensity` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/3dep-lidar-intensity.parquet
- Planetary Computer `3dep-lidar-pointsourceid` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/3dep-lidar-pointsourceid.parquet
- Planetary Computer `3dep-lidar-returns` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/3dep-lidar-returns.parquet
- Planetary Computer `3dep-seamless` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/3dep-seamless.parquet
- Planetary Computer `3dep-seamless` (item_assets): `gpkg` `application/geopackage+sqlite3` 
- Planetary Computer `3dep-seamless` (item asset): `gpkg` `application/geopackage+sqlite3` https://ai4edataeuwest.blob.core.windows.net/…/n34w116.gpkg
- Planetary Computer `alos-dem` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/alos-dem.parquet
- Planetary Computer `alos-fnf-mosaic` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/alos-fnf-mosaic.parquet
- Planetary Computer `alos-palsar-mosaic` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/alos-palsar-mosaic.parquet
- Planetary Computer `aster-l1t` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/aster-l1t.parquet
- Planetary Computer `chesapeake-lc-13` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/chesapeake-lc-13.parquet
- Planetary Computer `chesapeake-lc-7` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/chesapeake-lc-7.parquet
- Planetary Computer `chesapeake-lu` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/chesapeake-lu.parquet
- Planetary Computer `chloris-biomass` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/chloris-biomass.parquet
- Planetary Computer `cil-gdpcir-cc-by` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/cil-gdpcir-cc-by.parquet
- Planetary Computer `cil-gdpcir-cc-by-sa` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/cil-gdpcir-cc-by-sa.parquet
- Planetary Computer `cil-gdpcir-cc0` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/cil-gdpcir-cc0.parquet
- Planetary Computer `conus404` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/conus404.parquet
- Planetary Computer `cop-dem-glo-30` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/cop-dem-glo-30.parquet

</details>

## point cloud

| Format | Collections per server | Found as |
|---|---|---|
| COPC | Planetary Computer 1, swisstopo 1 | collection asset, item_assets, item asset, item link |
| LAS/LAZ | swisstopo 1 | item asset |

<details><summary>Examples</summary>

- Planetary Computer `3dep-lidar-copc` (collection asset): `thumbnail` `image/png` https://ai4edatasetspublicassets.blob.core.windows.net/…/3dep-lidar-copc-thumbnail.png
- Planetary Computer `3dep-lidar-copc` (collection asset): `geoparquet-items` `application/x-parquet` abfs://items/3dep-lidar-copc.parquet
- Planetary Computer `3dep-lidar-copc` (item_assets): `data` `application/vnd.laszip+copc` 
- Planetary Computer `3dep-lidar-copc` (item asset): `data` `application/vnd.laszip+copc` https://usgslidareuwest.blob.core.windows.net/…/USGS_LPC_UT_StatewideSouth_2020_A20_12SUH7021.copc.laz
- Planetary Computer `3dep-lidar-copc` (item asset): `thumbnail` `image/png` https://usgslidareuwest.blob.core.windows.net/…/USGS_LPC_UT_StatewideSouth_2020_A20_12SUH7021-thumbnail.png
- Planetary Computer `3dep-lidar-copc` (item link): rel `preview` `text/html` https://planetarycomputer.microsoft.com/…/map
- swisstopo `ch.swisstopo.spezialbefliegungen` (item asset): `kry-2014-08-22t11290000-pointcloud.copc.laz` `application/vnd.laszip+copc` https://data.geo.admin.ch/…/kry-2014-08-22t11290000-pointcloud.copc.laz
- swisstopo `ch.swisstopo.swisssurface3d` (item asset): `swisssurface3d_2015_2494-1140_2056_5728.las.zip` `application/vnd.laszip` https://data.geo.admin.ch/…/swisssurface3d_2015_2494-1140_2056_5728.las.zip

</details>

## 3D / mesh

| Format | Collections per server | Found as |
|---|---|---|
| I3S / SLPK | Planetary Computer 1 | item asset |

<details><summary>Examples</summary>

- Planetary Computer `gnatsgo-rasters` (item asset): `nccpi3sg` `image/tiff; application=geotiff; profile=cloud-optimized` https://soils.blob.core.windows.net/…/nccpi3sg_pw_-2391035_-539485_-2227195_-703325.tif
- Planetary Computer `gnatsgo-rasters` (item asset): `nccpi3soy` `image/tiff; application=geotiff; profile=cloud-optimized` https://soils.blob.core.windows.net/…/nccpi3soy_pw_-2391035_-539485_-2227195_-703325.tif

</details>

## service

| Format | Collections per server | Found as |
|---|---|---|
| WMS | Copernicus Data Space 177 | item asset, collection link, item link |
| TILEJSON / TILES | Planetary Computer 50 | item asset, collection asset |

<details><summary>Examples</summary>

- Planetary Computer `3dep-lidar-classification` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `3dep-lidar-dsm` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `3dep-lidar-dtm` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `3dep-lidar-dtm-native` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `3dep-lidar-hag` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `3dep-lidar-intensity` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `3dep-lidar-pointsourceid` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `3dep-lidar-returns` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `3dep-seamless` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `alos-dem` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `alos-fnf-mosaic` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `alos-palsar-mosaic` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `aster-l1t` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `chesapeake-lc-13` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `chesapeake-lc-7` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `chesapeake-lu` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `chloris-biomass` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `cop-dem-glo-30` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `cop-dem-glo-90` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `drcog-lulc` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `esa-cci-lc` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `esa-worldcover` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `gap` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `gnatsgo-rasters` (item asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json
- Planetary Computer `goes-cmi` (collection asset): `tilejson` `application/json` https://planetarycomputer.microsoft.com/…/tilejson.json

</details>

## archive

| Format | Collections per server | Found as |
|---|---|---|
| zip (?) | Planetary Computer 3, Copernicus Data Space 270, INPE BDC 6, swisstopo 297 | item_assets, collection asset, item asset, collection link |
| zip (INTERLIS) | swisstopo 96 | item asset |
| zip (Shapefile) | Planetary Computer 1, swisstopo 93 | item asset |
| zip (GeoTIFF) | Copernicus Data Space 1, INPE BDC 1, swisstopo 44 | item asset |
| zip (GeoPackage) | swisstopo 28 | item asset |
| zip (LAS/LAZ) | swisstopo 11 | item asset |
| zip (XYZ) | swisstopo 3 | item asset |
| zip (CAD) | swisstopo 2 | item asset |

<details><summary>Examples</summary>

- Planetary Computer `fws-nwi` (item_assets): `zip` `application/zip` 
- Planetary Computer `fws-nwi` (item asset): `zip` `application/zip` https://landcoverdata.blob.core.windows.net/…/WY_shapefile_wetlands.zip
- Planetary Computer `gap` (collection asset): `original-data-ak` `application/zip` https://ai4edataeuwest.blob.core.windows.net/…/gaplandcov_ak.zip
- Planetary Computer `gap` (collection asset): `original-data-hi` `application/zip` https://ai4edataeuwest.blob.core.windows.net/…/gaplandcov_hi.zip
- Planetary Computer `gap` (collection asset): `original-data-pr` `application/zip` https://ai4edataeuwest.blob.core.windows.net/…/pr_landcover.zip
- Planetary Computer `gap` (collection asset): `original-data-conus` `application/zip` https://ai4edataeuwest.blob.core.windows.net/…/gap_landfire_nationalterrestrialecosystems2011.zip
- Planetary Computer `noaa-c-cap` (collection asset): `boundary` `application/zip` https://coast.noaa.gov/…/ccap-mapping-bndry-wgs84.zip
- Copernicus Data Space `ccm-atmospheric-ch4-hr` (item asset): `Product` `application/zip` https://download.dataspace.copernicus.eu/…/$value
- Copernicus Data Space `ccm-atmospheric-ch4-mr` (item asset): `Product` `application/zip` https://download.dataspace.copernicus.eu/…/$value
- Copernicus Data Space `ccm-atmospheric-rad-vhr` (item asset): `Product` `application/zip` https://download.dataspace.copernicus.eu/…/$value
- Copernicus Data Space `ccm-hyperspectral-ref-hr` (item asset): `Product` `application/zip` https://download.dataspace.copernicus.eu/…/$value
- Copernicus Data Space `ccm-optical` (item_assets): `Product` `application/zip` 
- Copernicus Data Space `ccm-optical` (item asset): `product` `application/zip` https://download.dataspace.copernicus.eu/…/$value
- Copernicus Data Space `ccm-sar` (item_assets): `Product` `application/zip` 
- Copernicus Data Space `ccm-sar` (item asset): `product` `application/zip` https://download.dataspace.copernicus.eu/…/$value
- Copernicus Data Space `ccm-thermal-lst-hr` (item asset): `Product` `application/zip` https://download.dataspace.copernicus.eu/…/$value
- Copernicus Data Space `ccm-thermal-lst-mr` (item asset): `Product` `application/zip` https://download.dataspace.copernicus.eu/…/$value
- Copernicus Data Space `clms_ba_global_300m_daily_v3_cog` (item_assets): `Product` `application/zip` 
- Copernicus Data Space `clms_ba_global_300m_daily_v3_cog` (item asset): `Product` `application/zip` https://download.dataspace.copernicus.eu/…/$value
- Copernicus Data Space `clms_ba_global_300m_daily_v4_cog` (item_assets): `Product` `application/zip` 
- Copernicus Data Space `clms_ba_global_300m_daily_v4_cog` (item asset): `Product` `application/zip` https://download.dataspace.copernicus.eu/…/$value
- Copernicus Data Space `clms_ba_global_300m_monthly_v3_cog` (item_assets): `Product` `application/zip` 
- Copernicus Data Space `clms_ba_global_300m_monthly_v3_cog` (item asset): `Product` `application/zip` https://download.dataspace.copernicus.eu/…/$value
- Copernicus Data Space `clms_ba_global_300m_monthly_v4_cog` (item_assets): `Product` `application/zip` 
- Copernicus Data Space `clms_ba_global_300m_monthly_v4_cog` (item asset): `Product` `application/zip` https://download.dataspace.copernicus.eu/…/$value

</details>

## Extensions declared (collections and items)

| Extension | Collections | Servers |
|---|---|---|
| projection | 577 | Earth Search, Planetary Computer, Copernicus Data Space, NRCan CCMEO, GEM-15 (static) |
| storage | 550 | Earth Search, Planetary Computer, Copernicus Data Space |
| processing | 496 | Earth Search, Planetary Computer, Copernicus Data Space, INPE BDC |
| authentication | 405 | Copernicus Data Space |
| file | 403 | Earth Search, Planetary Computer, Copernicus Data Space, GEM-15 (static) |
| alternate-assets | 402 | Copernicus Data Space, GEM-15 (static) |
| product | 397 | Copernicus Data Space |
| timestamps | 391 | Copernicus Data Space, swisstopo |
| https://cs-si.github.io/eopf-stac-extension/v1.2.0/schema.json | 364 | Copernicus Data Space |
| scientific | 292 | Earth Search, Planetary Computer, Copernicus Data Space |
| sat | 215 | Earth Search, Planetary Computer, Copernicus Data Space |
| eo | 184 | Earth Search, Planetary Computer, Copernicus Data Space, INPE BDC |
| datacube | 177 | Planetary Computer, Copernicus Data Space, INPE BDC |
| contacts | 147 | Copernicus Data Space |
| classification | 132 | Earth Search, Planetary Computer, Copernicus Data Space |
| raster | 122 | Earth Search, Planetary Computer, Copernicus Data Space, GEM-15 (static) |
| item-assets | 93 | Earth Search, Planetary Computer, INPE BDC, GEM-15 (static) |
| version | 81 | Planetary Computer, INPE BDC |
| grid | 62 | Earth Search, Planetary Computer, Copernicus Data Space |
| sar | 39 | Earth Search, Planetary Computer, Copernicus Data Space, INPE BDC |
| view | 26 | Earth Search, Planetary Computer, Copernicus Data Space |
| altimetry | 26 | Copernicus Data Space |
| table | 13 | Planetary Computer |
| forecast | 13 | Planetary Computer, swisstopo |
| region | 5 | Copernicus Data Space |
| mgrs | 4 | Earth Search |
| sentinel-2 | 4 | Earth Search |
| web-map-links | 4 | Copernicus Data Space |
| label | 3 | Planetary Computer |
| noaa-mrms-qpe | 3 | Planetary Computer |
| https://landsat.usgs.gov/stac/landsat-extension/v1.1.1/schema.json | 2 | Planetary Computer |
| order | 2 | Copernicus Data Space |
| ceos-ard | 2 | Copernicus Data Space |
| landsat | 1 | Earth Search |
| pointcloud | 1 | Planetary Computer |
| xarray-assets | 1 | Planetary Computer |
| usfws-nwi | 1 | Planetary Computer |
| goes | 1 | Planetary Computer |

## Other link relations

- `alternate` × 1030
- `license` × 956
- `about` × 531
- `assets` × 515
- `http://www.opengis.net/def/rel/ogc/1.0/sortables` × 515
- `describedby` × 489
- `version-history` × 372
- `enclosure` × 357
- `preview` × 76
- `SDI_URL` × 23
- `cite-as` × 14
- `wms` × 10
- `canonical` × 9
- `thumbnail` × 9
- `via` × 4
- `ceos-ard-specification` × 4
- `visual` × 4
- `derived_from` × 3
- `handbook` × 2
- `termsofuse` × 1

## Corrections (read the tables above with these)

The classifier of the spike has three false positives, checked against the raw records:

- **WMS, Copernicus (177):** 173 are thumbnails whose href is a WMS GetMap URL. Real WMS: 4–5 collections, as
  `wms` links (web-map-links extension).
- **(Geo)Parquet, Planetary Computer (117):** the `geoparquet-items` collection asset (role `stac-items`) is an index
  of the catalog's own items, not vector data. Real Parquet data: 11 collections (18 over all servers).
- **I3S / SLPK, Planetary Computer (1):** "i3s" matched inside the file name `nccpi3sg_….tif`, a COG. No 3D data was
  found on any server.

Without thumbnails, overviews, metadata and item indexes: COG 465 collections, NetCDF/HDF 321, GeoPackage 127,
GeoJSON 31, Parquet 18, Zarr 17, GRIB 11, COPC 2. Zip archives: 576 of unknown content (Copernicus SAFE products,
swisstopo downloads), plus 280 whose content the name tells (INTERLIS 96, Shapefile 94, GeoTIFF 46, GeoPackage 28,
LAS/LAZ 11). 400 of the 1223 collections have no raster or datacube asset at all. eoAPI was not read (timeout).
