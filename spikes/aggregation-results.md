# Availability spike: per-period counts

Measured 2026-12-14 against the test servers plus USGS Landsat. One collection per server, the area of the test scenario, twelve months of 2024.

| Server | Declares Aggregation | GET /aggregate with area | whole collection | POST /aggregate | profile.counts | Fallback (12 × limit 1) | Same figures |
|---|---|---|---|---|---|---|---|
| Earth Search | yes | 200, 12 buckets, 388 ms | 200, 12 buckets | 404 | numberMatched | 13 requests, 3.6 s | 12/12 months equal |
| Planetary Computer | no | 502 | 502 | 405 | none | 13 requests, 4.2 s | - |
| Copernicus Data Space | no | 404 | 404 | 404 | none | 17 requests, 10.1 s | - |
| INPE BDC | no | 404 | 404 | 404 | context | 13 requests, 3.0 s | - |
| USGS Landsat | yes | 200, 12 buckets, 409 ms | 200, 12 buckets | 404 | numberMatched | 13 requests, 3.5 s | 12/12 months equal |

## Per-month figures from the fallback

- **Earth Search**: 1:26 2:22 3:26 4:24 5:24 6:24 7:26 8:26 9:24 10:24 11:22 12:32
- **Planetary Computer**: 1:?~ 2:?~ 3:?~ 4:?~ 5:?~ 6:?~ 7:?~ 8:?~ 9:?~ 10:?~ 11:?~ 12:?~
- **Copernicus Data Space**: 1:?~ 2:?~ 3:?~ 4:?~ 5:?~ 6:?~ 7:?~ 8:?~ 9:?~ 10:?~ 11:?~ 12:?~
- **INPE BDC**: 1:2 2:3 3:3 4:3 5:3 6:3 7:3 8:3 9:3 10:3 11:2 12:3
- **USGS Landsat**: 1:6 2:4 3:3 4:4 5:4 6:4 7:4 8:4 9:3 10:4 11:4 12:4

## What this says

1. **Aggregation is rare and the declaration is honest.** Of five servers measured, two declare it (Earth Search, USGS Landsat) and both answer `GET /aggregate` with `datetime_frequency` and `datetime_frequency_interval=month` in about 0.4 s, in one request, with the same figures as the fallback (12 of 12 months equal on both). The three that do not declare it do not serve it (404, and a 502 on Planetary Computer at measurement time). No server hid a working `/aggregate`.
2. **POST is not available.** `POST /aggregate` returned 404 on both servers that serve the GET. A client has to use GET, with `bbox`, `datetime` and `collections` in the query string; a polygon `intersects` or a CQL2 filter cannot be sent that way.
3. **The result shape is simple.** `aggregations[0].buckets[]` of `{key, frequency}`, with `key` the start of the period in UTC and `overflow` for buckets beyond the server's limit. All twelve months had items here, so whether empty periods appear as zero buckets was not measured; a client should not assume they do.
4. **The fallback works where counts exist.** Where `profile.counts` is `numberMatched` or `context`, twelve `limit: 1` searches give the same figures as the aggregation, at 12 requests plus the connection (about 3 to 4 s, 10 s and 17 requests on Copernicus, more than the 13 expected, so some request was repeated; I did not look at why). It is useless where `counts` is `"none"` (Planetary Computer): every month is unknown, and the only way to get a figure there is to read the items.
5. **Counts are inexact when the client filters.** The fallback figures are upper bounds whenever the plan has a client-side step; the aggregation counts what the server matched, so the two can differ for the same reason `matched()` can.

## Recommendation

- **Do not add API yet.** The fallback is already the 1.2.2 recipe (`matched()` on `limit: 1`), and a loop over months is ten lines. The aggregation path is one GET on two servers in the whole sample.
- **If availability is built, build it in the toolkit first (unfrozen):** `availability(client, request, {interval})` returning `{period, count, exact}[]` with an `unknown` entry where the server gives no total. It would use `/aggregate` when `capabilities.aggregation` is true and the request fits a GET (a bbox area, a datetime, no CQL2 filter), and the per-period `matched()` otherwise. Freeze it only after a second consumer has used it.
- **Cost to state in the docs:** N periods = N+1 requests on the fallback; 1 request with Aggregation; "unknown" without totals.
- **Not worth doing:** a probe of `/aggregate` on servers that do not declare it (none did), and a POST path (none exists in this sample).
