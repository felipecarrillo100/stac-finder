// Availability spike: which servers can answer "how many items per period?", and at what cost.
// For each server it asks: does it declare Aggregation; does GET /aggregate answer datetime_frequency (month) over a year;
// and what would the fallback cost: one search per month with limit 1 and matched() (the 1.2.2 recipe).
// Read-only public requests. Writes spikes/aggregation-results.md. A server that times out is recorded, not retried.
// Run: npx vitest run --config spikes/vitest.config.ts spikes/aggregation.spike.ts
import {writeFileSync} from "node:fs";
import {it} from "vitest";
import {StacClient, type Bbox} from "../src/index.js";
import {SERVERS, type ServerTarget} from "../test/servers.js";

const YEAR = {from: "2024-01-01T00:00:00Z", to: "2024-12-31T23:59:59Z"};
const MONTHS = Array.from({length: 12}, (_, i) => {
    const a = new Date(Date.UTC(2024, i, 1)), b = new Date(Date.UTC(2024, i + 1, 1) - 1000);
    return `${a.toISOString().slice(0, 19)}Z/${b.toISOString().slice(0, 19)}Z`;
});
const TARGETS: ServerTarget[] = [
    ...SERVERS.filter((t) => t.collection && t.name !== "swisstopo"),
    {name: "USGS Landsat", url: "https://landsatlook.usgs.gov/stac-server", collection: "landsat-c2l2-sr", area: [-43.927, -19.99, -43.861, -19.946]},
];

interface Row {
    server: string; declares: boolean; aggregateLink: boolean; counts: string;
    area: {status: string; buckets?: number; total?: number; ms?: number};
    noArea: {status: string; buckets?: number; ms?: number};
    postStatus: string;
    fallback: {requests: number; ms: number; values: (number | null)[]; exact: boolean[]} | {error: string};
    agreement?: string;
}

async function aggregate(base: string, collection: string, area: Bbox | undefined, post: boolean) {
    const started = Date.now();
    try {
        const params = {collections: collection, datetime: `${YEAR.from}/${YEAR.to}`, aggregations: "datetime_frequency", datetime_frequency_interval: "month"};
        const url = new URL(base.replace(/\/$/, "") + "/aggregate");
        let init: RequestInit = {headers: {accept: "application/json"}, signal: AbortSignal.timeout(60_000)};
        if (post) {
            init = {...init, method: "POST", headers: {accept: "application/json", "content-type": "application/json"},
                body: JSON.stringify({collections: [collection], datetime: params.datetime, aggregations: ["datetime_frequency"], datetime_frequency_interval: "month", ...(area ? {bbox: area} : {})})};
        } else {
            for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
            if (area) url.searchParams.set("bbox", area.join(","));
        }
        const r = await fetch(url, init);
        const text = await r.text();
        let body: any; try { body = JSON.parse(text); } catch { /* not JSON */ }
        const buckets: {key: string; frequency: number}[] | undefined = body?.aggregations?.find((a: any) => a.name === "datetime_frequency")?.buckets;
        return {status: String(r.status), buckets, ms: Date.now() - started};
    } catch (e: any) { return {status: "error " + String(e?.cause?.code ?? e?.name ?? e?.message), buckets: undefined, ms: Date.now() - started}; }
}

it("measures per-period counts", async () => {
    const rows: Row[] = [];
    for (const t of TARGETS) {
        const row: Row = {server: t.name, declares: false, aggregateLink: false, counts: "?", area: {status: "-"}, noArea: {status: "-"}, postStatus: "-", fallback: {error: "not run"}};
        try {
            const client = await StacClient.connect(t.url, {timeoutMs: t.timeoutMs ?? 30_000});
            row.declares = client.capabilities.aggregation;
            row.aggregateLink = client.capabilities.aggregation || false;
            const collection = t.collection!;
            const withArea = await aggregate(t.url, collection, t.area, false);
            row.area = {status: withArea.status, ...(withArea.buckets ? {buckets: withArea.buckets.length, total: withArea.buckets.reduce((n, b) => n + b.frequency, 0)} : {}), ms: withArea.ms};
            const whole = await aggregate(t.url, collection, undefined, false);
            row.noArea = {status: whole.status, ...(whole.buckets ? {buckets: whole.buckets.length} : {}), ms: whole.ms};
            row.postStatus = (await aggregate(t.url, collection, t.area, true)).status;
            // The fallback: one search per month, limit 1, matched().
            const started = Date.now();
            const values: (number | null)[] = [], exact: boolean[] = [];
            let requests = 0;
            const counted = await StacClient.connect(t.url, {timeoutMs: t.timeoutMs ?? 30_000, onRequest: () => { requests++; }});
            row.counts = String(counted.profile.counts);
            for (const month of MONTHS) {
                const m = await counted.search({collections: [collection], ...(t.area ? {area: t.area} : {}), datetime: month, limit: 1}).matched();
                values.push(m?.value ?? null); exact.push(m?.exact ?? false);
            }
            row.counts = String(counted.profile.counts);
            row.fallback = {requests, ms: Date.now() - started, values, exact};
            if (withArea.buckets) {
                const byMonth = new Map(withArea.buckets.map((b) => [b.key.slice(0, 7), b.frequency]));
                const same = MONTHS.filter((m, i) => (byMonth.get(m.slice(0, 7)) ?? 0) === (values[i] ?? 0)).length;
                row.agreement = `${same}/12 months equal`;
            }
        } catch (e: any) { row.fallback = {error: String(e?.message ?? e).slice(0, 120)}; }
        rows.push(row);
        console.log(JSON.stringify(row));
    }
    writeFileSync(new URL("./aggregation-results.md", import.meta.url), report(rows));
});

function report(rows: Row[]): string {
    const fb = (r: Row) => ("error" in r.fallback ? `failed: ${r.fallback.error}` : `${r.fallback.requests} requests, ${(r.fallback.ms / 1000).toFixed(1)} s`);
    const out = ["# Availability spike: per-period counts", "",
        `Measured ${new Date().toISOString().slice(0, 10)} against the test servers plus USGS Landsat. One collection per server, the area of the test scenario, twelve months of 2024.`, "",
        "| Server | Declares Aggregation | GET /aggregate with area | whole collection | POST /aggregate | profile.counts | Fallback (12 × limit 1) | Same figures |",
        "|---|---|---|---|---|---|---|---|"];
    for (const r of rows) {
        out.push(`| ${r.server} | ${r.declares ? "yes" : "no"} | ${r.area.status}${r.area.buckets ? `, ${r.area.buckets} buckets, ${r.area.ms} ms` : ""} | ${r.noArea.status}${r.noArea.buckets ? `, ${r.noArea.buckets} buckets` : ""} | ${r.postStatus} | ${r.counts} | ${fb(r)} | ${r.agreement ?? "-"} |`);
    }
    out.push("", "## Per-month figures from the fallback", "");
    for (const r of rows) if (!("error" in r.fallback)) out.push(`- **${r.server}**: ${r.fallback.values.map((v, i) => `${i + 1}:${v ?? "?"}${r.fallback && "exact" in r.fallback && r.fallback.exact[i] ? "" : "~"}`).join(" ")}`);
    return out.join("\n") + "\n";
}
