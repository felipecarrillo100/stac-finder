# How the test servers state coordinate references (2026-11-26)

One item per collection. "Catalog" = the projection extension on the item or its data assets (asset values win).
"File" = the GeoKeys of the first COG data asset. Raw records: `projection.json`.

**Malformed (not objects) in item_assets, items or assets:** 4, e.g. `"𒍟※"`

## What the catalog states (collections)

| Server | EPSG code | PROJJSON only | WKT2 only | code null, nothing else | no item | nothing stated |
|---|---|---|---|---|---|---|
| Earth Search | 9 |  |  |  |  |  |
| Planetary Computer | 41 | 12 | 38 |  | 14 | 33 |
| Copernicus Data Space | 253 |  |  | 83 | 47 | 45 |
| INPE BDC |  |  |  |  |  | 80 |
| swisstopo | 476 |  |  |  |  | 39 |
| NRCan CCMEO | 52 |  |  |  |  |  |
| eoAPI demo | 33 |  |  |  | 5 | 3 |
| GEM-15 (static) | 1 |  |  |  |  |  |

## Where the statement is

| Server | on item only | on assets only | both | assets of one item in several CRS | declares extension |
|---|---|---|---|---|---|
| Earth Search | 9 | 0 | 0 | 0 | 9 |
| Planetary Computer | 90 | 0 | 1 | 0 | 93 |
| Copernicus Data Space | 210 | 15 | 111 | 0 | 376 |
| INPE BDC | 0 | 0 | 0 | 0 | 0 |
| swisstopo | 0 | 476 | 0 | 31 | 0 |
| NRCan CCMEO | 52 | 0 | 0 | 0 | 52 |
| eoAPI demo | 33 | 0 | 0 | 0 | 33 |
| GEM-15 (static) | 0 | 0 | 1 | 0 | 1 |

## Codes used

By authority: EPSG 897.

Non-EPSG codes: none

## The file (COG GeoKeys) against the catalog

| Server | Catalog says | File says | Collections |
|---|---|---|---|
| Copernicus Data Space | EPSG code | not read (authentication required (["s3"])) | 37 |
| Copernicus Data Space | code null, nothing else | not read (authentication required (["oidc"])) | 1 |
| Copernicus Data Space | code null, nothing else | not read (authentication required (["s3"])) | 2 |
| Earth Search | EPSG code | not read (no https URL (s3)) | 4 |
| Earth Search | EPSG code | not read (requester-pays storage) | 1 |
| Earth Search | EPSG code | the same EPSG code | 3 |
| GEM-15 (static) | EPSG code | the same EPSG code | 1 |
| INPE BDC | nothing stated | EPSG:32619 | 1 |
| INPE BDC | nothing stated | EPSG:32622 | 1 |
| INPE BDC | nothing stated | EPSG:32718 | 6 |
| INPE BDC | nothing stated | EPSG:32719 | 4 |
| INPE BDC | nothing stated | EPSG:32720 | 1 |
| INPE BDC | nothing stated | EPSG:32721 | 1 |
| INPE BDC | nothing stated | EPSG:32722 | 3 |
| INPE BDC | nothing stated | EPSG:4326 | 2 |
| INPE BDC | nothing stated | user-defined (32767) | 21 |
| NRCan CCMEO | EPSG code | not read (Request failed) | 1 |
| NRCan CCMEO | EPSG code | the same EPSG code | 39 |
| Planetary Computer | PROJJSON only | EPSG:26911 | 8 |
| Planetary Computer | WKT2 only | EPSG:5070 | 1 |
| Planetary Computer | WKT2 only | user-defined (32767) | 27 |
| Planetary Computer | nothing stated | user-defined (32767) | 1 |
| eoAPI demo | EPSG code | not read (Request failed) | 1 |
| eoAPI demo | EPSG code | not read (no https URL (s3)) | 1 |
| eoAPI demo | EPSG code | the same EPSG code | 31 |
| eoAPI demo | nothing stated | not read (Request failed) | 1 |
| swisstopo | EPSG code | the same EPSG code | 29 |
| swisstopo | EPSG code | user-defined (32767) (catalog EPSG:2056) | 5 |
| swisstopo | nothing stated | EPSG:2056 | 6 |

## Collections without an EPSG code in the catalog

- Planetary Computer `3dep-lidar-classification`: PROJJSON only; file: EPSG:26911 "NAD83 / UTM zone 11N + NAVD88 height"
- Planetary Computer `3dep-lidar-copc`: PROJJSON only
- Planetary Computer `3dep-lidar-dsm`: PROJJSON only; file: EPSG:26911 "NAD83 / UTM zone 11N + NAVD88 height"
- Planetary Computer `3dep-lidar-dtm`: PROJJSON only; file: EPSG:26911 "NAD83 / UTM zone 11N + NAVD88 height"
- Planetary Computer `3dep-lidar-dtm-native`: PROJJSON only; file: EPSG:26911 "NAD83 / UTM zone 11N + NAVD88 height"
- Planetary Computer `3dep-lidar-hag`: PROJJSON only; file: EPSG:26911 "NAD83 / UTM zone 11N + NAVD88 height"
- Planetary Computer `3dep-lidar-intensity`: PROJJSON only; file: EPSG:26911 "NAD83 / UTM zone 11N + NAVD88 height"
- Planetary Computer `3dep-lidar-pointsourceid`: PROJJSON only; file: EPSG:26911 "NAD83 / UTM zone 11N + NAVD88 height"
- Planetary Computer `3dep-lidar-returns`: PROJJSON only; file: EPSG:26911 "NAD83 / UTM zone 11N + NAVD88 height"
- Planetary Computer `chesapeake-lc-13`: WKT2 only (WKT name "USA_Contiguous_Albers_Equal_Area_Conic_USGS_version"); file: user-defined (32767) "USA_Contiguous_Albers_Equal_Area_Conic_USGS_version"
- Planetary Computer `chesapeake-lc-7`: WKT2 only (WKT name "USA_Contiguous_Albers_Equal_Area_Conic_USGS_version"); file: user-defined (32767) "USA_Contiguous_Albers_Equal_Area_Conic_USGS_version"
- Planetary Computer `chesapeake-lu`: WKT2 only (WKT name "USA_Contiguous_Albers_Equal_Area_Conic_USGS_version"); file: user-defined (32767) "USA_Contiguous_Albers_Equal_Area_Conic_USGS_version"
- Planetary Computer `chloris-biomass`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `cil-gdpcir-cc-by`: nothing stated
- Planetary Computer `cil-gdpcir-cc-by-sa`: nothing stated
- Planetary Computer `cil-gdpcir-cc0`: nothing stated
- Planetary Computer `deltares-floods`: nothing stated
- Planetary Computer `deltares-water-availability`: nothing stated
- Planetary Computer `eclipse`: nothing stated
- Planetary Computer `ecmwf-forecast`: nothing stated
- Planetary Computer `ecmwf-forecast-0p1`: nothing stated
- Planetary Computer `era5-pds`: nothing stated
- Planetary Computer `fia`: nothing stated
- Planetary Computer `gap`: WKT2 only (WKT name "NAD83 / Conus Albers"); file: EPSG:5070 "NAD83 / Conus Albers"
- Planetary Computer `gbif`: nothing stated
- Planetary Computer `gnatsgo-rasters`: WKT2 only (WKT name "Western_Pacific_Albers_Equal_Area_Conic"); file: user-defined (32767) "Western_Pacific_Albers_Equal_Area_Conic"
- Planetary Computer `gnatsgo-tables`: nothing stated
- Planetary Computer `goes-cmi`: WKT2 only (WKT name "undefined")
- Planetary Computer `kaza-hydroforecast`: nothing stated
- Planetary Computer `met-office-global-deterministic-height`: WKT2 only (WKT name "unknown")
- Planetary Computer `met-office-global-deterministic-near-surface`: WKT2 only (WKT name "unknown")
- Planetary Computer `met-office-global-deterministic-pressure`: WKT2 only (WKT name "unknown")
- Planetary Computer `met-office-global-deterministic-whole-atmosphere`: WKT2 only (WKT name "unknown")
- Planetary Computer `met-office-uk-deterministic-height`: WKT2 only (WKT name "unnamed")
- Planetary Computer `met-office-uk-deterministic-near-surface`: WKT2 only (WKT name "unnamed")
- Planetary Computer `met-office-uk-deterministic-pressure`: WKT2 only (WKT name "unnamed")
- Planetary Computer `met-office-uk-deterministic-whole-atmosphere`: WKT2 only (WKT name "unnamed")
- Planetary Computer `mobi`: WKT2 only (WKT name "Albers_Conic_Equal_Area"); file: user-defined (32767) "Albers_Conic_Equal_Area"
- Planetary Computer `modis-09A1-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-09Q1-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-10A1-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-10A2-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-11A1-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-11A2-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-13A1-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-13Q1-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-14A1-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-14A2-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-15A2H-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-15A3H-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-16A3GF-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-17A2H-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-17A2HGF-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-17A3HGF-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-21A2-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-43A4-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `modis-64A1-061`: WKT2 only (WKT name "unnamed"); file: user-defined (32767) "unnamed"
- Planetary Computer `ms-buildings`: nothing stated
- Planetary Computer `mtbs`: WKT2 only (WKT name "USA_Contiguous_Albers_Equal_Area_Conic_USGS_version"); file: user-defined (32767) "USA_Contiguous_Albers_Equal_Area_Conic_USGS_version"
- Planetary Computer `nasa-nex-gddp-cmip6`: nothing stated
- Planetary Computer `nested-eagle-conus`: nothing stated
- Planetary Computer `nested-eagle-global`: nothing stated
- Planetary Computer `noaa-hrrr`: nothing stated
- Planetary Computer `noaa-mrms-qpe-1h-pass1`: PROJJSON only
- Planetary Computer `noaa-mrms-qpe-1h-pass2`: PROJJSON only
- Planetary Computer `noaa-mrms-qpe-24h-pass2`: PROJJSON only
- Planetary Computer `predicted-damage-colombia-2026`: nothing stated; file: user-defined (32767) "WGS 84 / UTM zone 18N"
- Planetary Computer `sentinel-3-olci-lfr-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-3-olci-wfr-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-3-slstr-frp-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-3-slstr-lst-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-3-slstr-wst-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-3-sral-lan-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-3-sral-wat-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-3-synergy-aod-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-3-synergy-syn-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-3-synergy-v10-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-3-synergy-vg1-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-3-synergy-vgp-l2-netcdf`: nothing stated
- Planetary Computer `sentinel-5p-l2-netcdf`: nothing stated
- Planetary Computer `us-census`: nothing stated
- Planetary Computer `usgs-lcmap-conus-v13`: WKT2 only (WKT name "AEA        WGS84"); file: user-defined (32767) "AEA        WGS84"
- Planetary Computer `usgs-lcmap-hawaii-v10`: WKT2 only (WKT name "AEA        WGS84")
- Copernicus Data Space `ccm-sar`: nothing stated
- Copernicus Data Space `modis-aqua-myd09a1`: nothing stated
- Copernicus Data Space `modis-aqua-myd09q1`: nothing stated
- Copernicus Data Space `modis-aqua-myd10a1`: nothing stated
- Copernicus Data Space `modis-aqua-myd10a2`: nothing stated
- Copernicus Data Space `modis-aqua-myd11a1`: nothing stated
- Copernicus Data Space `modis-aqua-myd11a2`: nothing stated
- Copernicus Data Space `modis-aqua-myd13a1`: nothing stated
- Copernicus Data Space `modis-aqua-myd13a2`: nothing stated
- Copernicus Data Space `modis-aqua-myd13q1`: nothing stated
- Copernicus Data Space `modis-aqua-myd14a1`: nothing stated
- Copernicus Data Space `modis-aqua-myd14a2`: nothing stated
- Copernicus Data Space `modis-aqua-myd15a2h`: nothing stated
- Copernicus Data Space `modis-aqua-myd16a3gf`: nothing stated
- Copernicus Data Space `modis-aqua-myd17a2h`: nothing stated
- Copernicus Data Space `modis-aqua-myd17a2hgf`: nothing stated
- Copernicus Data Space `modis-aqua-myd17a3hgf`: nothing stated
- Copernicus Data Space `modis-aqua-myd21a2`: nothing stated
- Copernicus Data Space `modis-terra-mod09a1`: nothing stated
- Copernicus Data Space `modis-terra-mod09q1`: nothing stated
- Copernicus Data Space `modis-terra-mod10a1`: nothing stated
- Copernicus Data Space `modis-terra-mod10a2`: nothing stated
- Copernicus Data Space `modis-terra-mod11a1`: nothing stated
- Copernicus Data Space `modis-terra-mod11a2`: nothing stated
- Copernicus Data Space `modis-terra-mod13a1`: nothing stated
- Copernicus Data Space `modis-terra-mod13a2`: nothing stated
- Copernicus Data Space `modis-terra-mod13q1`: nothing stated
- Copernicus Data Space `modis-terra-mod14a1`: nothing stated
- Copernicus Data Space `modis-terra-mod14a2`: nothing stated
- Copernicus Data Space `modis-terra-mod15a2h`: nothing stated
- Copernicus Data Space `modis-terra-mod16a2gf`: nothing stated
- Copernicus Data Space `modis-terra-mod16a3gf`: nothing stated
- Copernicus Data Space `modis-terra-mod17a2h`: nothing stated
- Copernicus Data Space `modis-terra-mod17a2hgf`: nothing stated
- Copernicus Data Space `modis-terra-mod17a3hgf`: nothing stated
- Copernicus Data Space `modis-terra-mod21a2`: nothing stated
- Copernicus Data Space `modis-terraaqua-mcd12q1`: nothing stated
- Copernicus Data Space `modis-terraaqua-mcd12q2`: nothing stated
- Copernicus Data Space `modis-terraaqua-mcd15a2h`: nothing stated
- Copernicus Data Space `modis-terraaqua-mcd43a4`: nothing stated
- Copernicus Data Space `modis-terraaqua-mcd64a1`: nothing stated
- Copernicus Data Space `sentinel-1-etad`: code null, nothing else
- Copernicus Data Space `sentinel-1-grd`: code null, nothing else; file: not read (authentication required (["s3"]))
- Copernicus Data Space `sentinel-1-ocn`: nothing stated
- Copernicus Data Space `sentinel-1-ocn-wv`: nothing stated
- Copernicus Data Space `sentinel-1-slc-burst`: code null, nothing else; file: not read (authentication required (["oidc"]))
- Copernicus Data Space `sentinel-1-slc-wv`: code null, nothing else; file: not read (authentication required (["s3"]))
- Copernicus Data Space `sentinel-2-gri-l1c-gcp`: nothing stated
- Copernicus Data Space `sentinel-2-night-time-acquisitions`: nothing stated
- Copernicus Data Space `sentinel-3-olci-1-efr-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-olci-1-efr-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-olci-1-err-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-olci-1-err-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-olci-2-lfr-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-olci-2-lfr-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-olci-2-lrr-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-olci-2-lrr-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-olci-2-wfr-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-olci-2-wfr-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-olci-2-wrr-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-olci-2-wrr-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sl-1-rbt-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-sl-1-rbt-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sl-2-aod-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-sl-2-frp-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-sl-2-frp-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sl-2-lst-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-sl-2-lst-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sl-2-wst-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-sl-2-wst-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-1-sra-a-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-1-sra-a-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-1-sra-a-stc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-1-sra-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-lan-hy-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-lan-hy-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-lan-hy-stc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-lan-li-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-lan-li-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-lan-li-stc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-lan-si-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-lan-si-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-lan-si-stc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-wat-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-wat-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-sr-2-wat-stc`: code null, nothing else
- Copernicus Data Space `sentinel-3-syn-2-aod-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-syn-2-syn-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-syn-2-syn-stc`: code null, nothing else
- Copernicus Data Space `sentinel-3-syn-2-v10-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-syn-2-v10-stc`: code null, nothing else
- Copernicus Data Space `sentinel-3-syn-2-vg1-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-syn-2-vg1-stc`: code null, nothing else
- Copernicus Data Space `sentinel-3-syn-2-vgp-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-3-syn-2-vgp-stc`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd1-nrti`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd1-offl`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd1-rpro`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd2-nrti`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd2-offl`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd2-rpro`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd3-nrti`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd3-offl`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd4-nrti`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd4-offl`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd4-rpro`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd5-nrti`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd5-offl`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd5-rpro`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd6-nrti`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd6-offl`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd6-rpro`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd7-nrti`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd7-offl`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd7-rpro`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd8-nrti`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd8-offl`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-bd8-rpro`: code null, nothing else
- Copernicus Data Space `sentinel-5p-l1-ra-nrti`: code null, nothing else
- Copernicus Data Space `sentinel-6-amr-c-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-6-amr-c-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-6-amr-c-stc`: code null, nothing else
- Copernicus Data Space `sentinel-6-p4-1b-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-6-p4-1b-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-6-p4-1b-stc`: code null, nothing else
- Copernicus Data Space `sentinel-6-p4-2-nrt`: code null, nothing else
- Copernicus Data Space `sentinel-6-p4-2-ntc`: code null, nothing else
- Copernicus Data Space `sentinel-6-p4-2-stc`: code null, nothing else
- INPE BDC `mosaic-cbers4a-paraiba-3m-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `mosaic-landsat-sp-6m-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `mosaic-s2-paraiba-3m-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `CBERS-WFI-8D-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `mosaic-s2-yanomami_territory-6m-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `modisa-ocsmart-rrs-monthly-1`: nothing stated
- INPE BDC `LANDSAT-16D-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `GOES-GL-DSWRF-Daily-1`: nothing stated
- INPE BDC `RESOURCESAT1_AWIFS_L2_DN-1`: nothing stated; file: user-defined (32767) "LambertConfConic_2SP"
- INPE BDC `sentinel-3-olci-l1-bundle-1`: nothing stated
- INPE BDC `s2_msi_mq_wqp-1`: nothing stated; file: EPSG:32722 "WGS 84 / UTM zone 22S"
- INPE BDC `RESOURCESAT1_LISS3_L2_DN-1`: nothing stated; file: EPSG:32720 "WGS 84 / UTM zone 20S"
- INPE BDC `landsat-2`: nothing stated; file: EPSG:32622 "WGS 84 / UTM zone 22N"
- INPE BDC `CB4-WFI-L4-DN-1`: nothing stated; file: EPSG:32719 "UTM_zone_19S with WGS84"
- INPE BDC `CB4-PAN10M-L4-DN-1`: nothing stated; file: EPSG:32719 "UTM_zone_19S with WGS84"
- INPE BDC `mosaic-landsat-amazon-3m-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `mosaic-s2-amazon-3m-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `landsat-tsirf-bimonthly-1`: nothing stated; file: user-defined (32767) "GCS Name = WGS 84|Datum = World Geodetic System 1984|Ellipso"
- INPE BDC `CB4A-WFI-L4-DN-1`: nothing stated; file: EPSG:32719 "UTM_zone_19S with WGS84"
- INPE BDC `mosaic-landsat-brazil-6m-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `CB4-PAN5M-L2-DN-1`: nothing stated; file: EPSG:32718 "UTM_zone_18S with WGS84"
- INPE BDC `S2-16D-2`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `CB4A-WPM-L4-DN-1`: nothing stated; file: EPSG:32719 "UTM_zone_19S with WGS84"
- INPE BDC `GOES19-L2-CMI-1`: nothing stated
- INPE BDC `CB4A-MUX-L4-DN-1`: nothing stated; file: EPSG:32718 "UTM_zone_18S with WGS84"
- INPE BDC `CB4A-WFI-L2-DN-1`: nothing stated; file: EPSG:32718 "UTM_zone_18S with WGS84"
- INPE BDC `CB2B-HRC-L2-DN-1`: nothing stated; file: EPSG:32721 "WGS 84 / UTM zone 21S"
- INPE BDC `CB4A-WPM-PCA-FUSED-1`: nothing stated; file: EPSG:32619 "WGS 84 / UTM zone 19N"
- INPE BDC `myd13q1-6.1`: nothing stated; file: user-defined (32767) "unnamed"
- INPE BDC `topodata-1`: nothing stated; file: EPSG:4326
- INPE BDC `mosaic-s2-cerrado-4m-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `modisa-ocsmart-biogeochemical-monthly-1`: nothing stated
- INPE BDC `mosaic-cbers4-brazil-3m-1`: nothing stated; file: user-defined (32767) "unnamed"
- INPE BDC `CBERS4-WFI-16D-2`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `br-weather-radar-cappi-1`: nothing stated
- INPE BDC `mod13q1-6.1`: nothing stated; file: user-defined (32767) "unnamed"
- INPE BDC `landsat-tsirf-yearly-1`: nothing stated; file: user-defined (32767) "GCS Name = WGS 84|Datum = World Geodetic System 1984|Ellipso"
- INPE BDC `CBERS4-MUX-2M-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `modisa-ocsmart-biogeochemical-daily-1`: nothing stated
- INPE BDC `s2_msi_mq_rrs-1`: nothing stated; file: EPSG:32722 "WGS 84 / UTM zone 22S"
- INPE BDC `mosaic-s2-cerrado-2m-1`: nothing stated; file: user-defined (32767) "unknown"
- INPE BDC `prec_merge_hourly-1`: nothing stated
- INPE BDC `landsat-lgi-1`: nothing stated
- INPE BDC `CB4A-MUX-L2-DN-1`: nothing stated; file: EPSG:32718 "UTM_zone_18S with WGS84"
- INPE BDC `AMZ1-WFI-L4-DN-1`: nothing stated; file: EPSG:32718 "UTM_zone_18S with WGS84"
- INPE BDC `CB2-CCD-L2-DN-1`: nothing stated
- INPE BDC `s3-olci-pc-tiete-1`: nothing stated; file: EPSG:32722 "WGS 84 / UTM zone 22S"
- INPE BDC `AMZ1-WFI-L2-DN-1`: nothing stated; file: EPSG:32718 "UTM_zone_18S with WGS84"
- INPE BDC `S2_L1C_BUNDLE-1`: nothing stated
- INPE BDC `sentinel-1-rtc-1`: nothing stated; file: EPSG:4326 "WGS 84"
- INPE BDC `CB4A-WPM-L2-DN-1`: nothing stated
- INPE BDC `mod11a2-6.1`: nothing stated; file: user-defined (32767) "unnamed"
- INPE BDC `CB4-PAN10M-L2-DN-1`: nothing stated
- INPE BDC `CB4-MUX-L4-DN-1`: nothing stated
- INPE BDC `sentinel-1-grd-bundle-1`: nothing stated
- INPE BDC `CB4-WFI-L2-DN-1`: nothing stated
- INPE BDC `CB4-WFI-L4-SR-1`: nothing stated
- INPE BDC `CB4-MUX-L2-DN-1`: nothing stated
- INPE BDC `AMZ1-WFI-L4-SR-1`: nothing stated
- INPE BDC `s3-olci-rrs-water-1`: nothing stated
- INPE BDC `CB4-PAN5M-L4-DN-1`: nothing stated
- INPE BDC `mosaic-s2-brazil-3m-1`: nothing stated
- INPE BDC `mosaic-s2-amazon-1m-1`: nothing stated
- INPE BDC `CB4-MUX-L4-SR-1`: nothing stated
- INPE BDC `GOES13-L3-IMAGER-1`: nothing stated
- INPE BDC `CB2B-CCD-L2-DN-1`: nothing stated
- INPE BDC `CB4A-WFI-L4-SR-1`: nothing stated
- INPE BDC `CB4A-MUX-L4-SR-1`: nothing stated
- INPE BDC `CB2B-WFI-L2-DN-1`: nothing stated
- INPE BDC `modisa-ocsmart-rrs-daily-1`: nothing stated
- INPE BDC `topodata_bundle-1`: nothing stated
- INPE BDC `CB2-WFI-L2-DN-1`: nothing stated
- INPE BDC `myd11a2-6.1`: nothing stated
- INPE BDC `mosaic-s2-amazon-3m-b08b04b03-1`: nothing stated
- INPE BDC `EtaCCDay_CMIP5-1`: nothing stated
- INPE BDC `GOES16-L2-CMI-1`: nothing stated
- INPE BDC `samet_hourly-1`: nothing stated
- INPE BDC `S2_L2A-1`: nothing stated
- INPE BDC `samet_daily-1`: nothing stated
- INPE BDC `prec_merge_daily-1`: nothing stated
- swisstopo `ch.bafu.gefaehrdungskarte-oberflaechenabfluss`: nothing stated
- swisstopo `ch.bafu.landesforstinventar-waldmischungsgrad`: nothing stated; file: EPSG:2056 "PCS Name = CH1903+ / LV95"
- swisstopo `ch.bafu.luftreinhaltung-ammoniakkonzentration`: nothing stated
- swisstopo `ch.bafu.luftreinhaltung-stickstoffdeposition`: nothing stated
- swisstopo `ch.bafu.trockenheitsdaten-numerisch`: nothing stated
- swisstopo `ch.bazl.wohngebiete-aulav`: nothing stated
- swisstopo `ch.bfs.betriebszaehlungen`: nothing stated
- swisstopo `ch.bfs.historisierte-administrative_grenzen_g0`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-analysis-kenda-ch1`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-climate-normals-grid`: nothing stated; file: EPSG:2056 "CH1903+ / LV95"
- swisstopo `ch.meteoschweiz.ogd-climate-scenarios-ch2025`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-climate-scenarios-ch2025-grid`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-forecasting-icon-ch1`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-forecasting-icon-ch2`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-local-forecasting`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-nbcn`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-nbcn-precip`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-nime`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-obs`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-phenology`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-pollen`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-radar-derived-grid`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-radar-hail`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-radar-precip`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-satellite-derived-grid`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-smn`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-smn-precip`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-smn-tower`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-surface-derived-grid`: nothing stated
- swisstopo `ch.meteoschweiz.ogd-tot`: nothing stated
- swisstopo `ch.sem.sachplan-asyl_anhoerung`: nothing stated
- swisstopo `ch.swisstopo.geologie-bohrungen_tiefer_500`: nothing stated
- swisstopo `ch.swisstopo.geologie-reflexionsseismik`: nothing stated
- swisstopo `ch.swisstopo.lubis-luftbilder_digital`: nothing stated
- swisstopo `ch.swisstopo.lubis-luftbilder_schraegaufnahmen`: nothing stated; file: EPSG:2056 "CH1903+ / LV95"
- swisstopo `ch.swisstopo.lubis-luftbilder_schwarzweiss`: nothing stated; file: EPSG:2056 "CH1903+ / LV95"
- swisstopo `ch.swisstopo.lubis-terrestrische_aufnahmen`: nothing stated; file: EPSG:2056 "CH1903+ / LV95"
- swisstopo `ch.swisstopo.pixelkarte-farbe-pk200.noscale`: nothing stated
- swisstopo `ch.swisstopo.technische-aufnahmen`: nothing stated; file: EPSG:2056 "CH1903+ / LV95"
- eoAPI demo `noaa-hrrr-sfc-conus`: nothing stated
- eoAPI demo `openaerialmap`: nothing stated; file: not read (Request failed)
- eoAPI demo `UMBRA_2023`: nothing stated

## Findings (checked against projection.json)

- **The catalog states an EPSG code for 865 of 1153 collections with an item (75 %)**, never a code of another
  authority. The rest: WKT2 or PROJJSON only (50, all Planetary Computer), `proj:code: null` with nothing else (83,
  Copernicus Sentinel-1 and Sentinel-3: swath products in sensor geometry), nothing at all (200).
- **INPE states nothing for all 80 collections.** Its files: UTM or WGS 84 EPSG codes in 20, user-defined in 21
  (the BDC Albers grid, citation "unknown"; MODIS sinusoidal "unnamed").
- **swisstopo uses `proj:epsg` on assets without declaring the projection extension** (0 of 515 declare it).
  31 items have assets in several CRS (EPSG:2056 with 21781, 4326 or 3857): the CRS is per asset, not per item.
- **The catalog can be better than the file:** 5 swisstopo collections give EPSG:2056 while their GeoTIFFs are
  user-defined ("PCS Name = CH1903+ / LV95"). Where both give a code, they agree (106 collections).
- **WKT-only means no code in the file either:** of 28 Planetary Computer WKT2-only collections read, 27 are
  user-defined in the file (MODIS sinusoidal, Chesapeake Albers, unnamed). PROJJSON-only 3DEP files have a code,
  compound (EPSG:26911 + NAVD88 height).
- Copernicus, Earth Search and some eoAPI files could not be read from a browser at all (s3 only, requester pays,
  authentication): the CRS of those comes from the catalog or not at all.
- 4 entries in Copernicus item_assets are strings, not objects (`"𒍟※"`).
