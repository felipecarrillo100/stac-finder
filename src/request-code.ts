/**
 * A request written as a URL query, and as curl and fetch code to copy. Moved out of plan.ts (1.2.1).
 */
import type {HttpRequestSpec} from "./plan-types.js";

/**
 * GET query parameters of a search body.
 *
 * `sortby` becomes `"-field,field"` (a `-` for descending), `fields` becomes `"include,-exclude"`, arrays of plain
 * values are comma-joined (`bbox`, `collections`), other objects are JSON (`intersects`, `query`, a CQL2-JSON
 * `filter`), and the rest are converted with `String`. Undefined values are left out.
 *
 * @param body A search body as built for POST.
 * @returns Parameter name to string value, ready for a query string (not yet URL-encoded).
 *
 * @category Search
 */
export function getParams(body: Record<string, unknown>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(body)) {
        if (v === undefined) continue;
        if (k === "sortby" && Array.isArray(v)) {
            out.sortby = (v as { field: string; direction: string }[]).map((s) => `${s.direction === "desc" ? "-" : ""}${s.field}`).join(",");
        } else if (k === "fields" && typeof v === "object") {
            const f = v as { include?: string[]; exclude?: string[] };
            out.fields = [...(f.include ?? []), ...(f.exclude ?? []).map((x) => `-${x}`)].join(",");
        } else if (Array.isArray(v) && v.every((x) => typeof x !== "object")) {
            out[k] = v.join(",");
        } else if (typeof v === "object") {
            out[k] = JSON.stringify(v);
        } else {
            out[k] = String(v);
        }
    }
    return out;
}

/**
 * A URL with query parameters set (replacing parameters of the same name already in the URL).
 *
 * @param url An absolute URL.
 * @param params Parameter name to value; values are URL-encoded.
 * @returns The new URL as a string.
 * @throws `TypeError` (from `URL`) when `url` is not an absolute URL.
 *
 * @category Search
 */
export function withQuery(url: string, params: Record<string, string>): string {
    const u = new URL(url);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    return u.toString();
}

/**
 * A request as `curl` and `fetch` code, to copy: exported as `requestCode` by `stac-finder/toolkit`.
 *
 * `search.plan.code` is this for the first page; the request that fetched a later page is `next.next` of the page
 * before it, and this gives its code. No header value is ever written: `secretHeaders` are the names of headers the
 * client adds, shown as `<redacted>`, and request parameters the client adds are never in the URL.
 *
 * @param http The request: `method`, `url` and, for a POST, `body` (`page.plan.http`, or `page.next.next`).
 * @param secretHeaders Names of headers to show as `<redacted>`.
 * @returns `{curl, fetch}`: the same request as a command line and as JavaScript.
 * @example
 * ```ts
 * import {requestCode} from "stac-finder/toolkit";
 * const pages: SearchPage[] = [];
 * for await (const page of client.search({collections: ["sentinel-2-l2a"], limit: 50}).pages()) pages.push(page);
 * console.log(requestCode(pages[0].next!.next).curl);   // the request of the second page
 * ```
 *
 * @category Search
 */
export function codeOf(http: HttpRequestSpec, secretHeaders: string[] = []): {
    /** A `curl` command line. */
    curl: string;
    /** JavaScript that sends the same request with `fetch` and reads the JSON. */
    fetch: string;
} {
    const sq = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
    const secret = Object.fromEntries(secretHeaders.map((h) => [h, "<redacted>"]));
    const curlHeaders = secretHeaders.map((h) => ` -H ${sq(`${h}: <redacted>`)}`).join("");
    if (http.method === "GET") {
        return {curl: `curl${curlHeaders} ${sq(http.url)}`, fetch: secretHeaders.length
            ? `await (await fetch(${JSON.stringify(http.url)}, {headers: ${JSON.stringify(secret)}})).json()`
            : `await (await fetch(${JSON.stringify(http.url)})).json()`};
    }
    const body = JSON.stringify(http.body);
    return {
        curl: `curl -X POST ${sq(http.url)} -H 'Content-Type: application/json'${curlHeaders} -d ${sq(body)}`,
        fetch: `await (await fetch(${JSON.stringify(http.url)}, {method: "POST", headers: ${JSON.stringify({"Content-Type": "application/json", ...secret})}, body: ${JSON.stringify(body)}})).json()`,
    };
}
