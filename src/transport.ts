/**
 * The requests of a client: one place that sends them, with the client's credentials rule, pacing, retries and
 * time limit. Not part of the public API: the client holds one, and its helpers reach it through `internals.ts`.
 */
import {requestError} from "./errors.js";
import {accessFetch, originOf} from "./http.js";
import {tidyDocument} from "./links.js";
import type {HttpRequestSpec} from "./plan.js";
import type {StacClientOptions} from "./client.js";

/**
 * The wait a `Retry-After` header asks for, in milliseconds: delta-seconds or an HTTP date (RFC 9110, 10.2.3);
 * undefined when absent or unreadable.
 *
 * @internal
 */
export function retryAfterMs(value: string | null, now = Date.now()): number | undefined {
    if (!value) return undefined;
    const text = value.trim();
    if (/^\d+$/.test(text)) return Number(text) * 1000;
    const date = Date.parse(text);
    return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/** Waits `ms`, or until `signal` aborts (it then rejects with the signal's reason): no wait outlives its request. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) { reject(signal.reason); return; }
        const stop = () => { clearTimeout(timer); reject(signal!.reason); };
        const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
        signal?.addEventListener("abort", stop, {once: true});
    });
}

export function anySignal(signals: AbortSignal[]): AbortSignal {
    const any = (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any;
    if (any) return any(signals);
    // Without AbortSignal.any: the first signal to abort aborts the joint one, and the listeners on the others are
    // taken off, so that a long-lived signal does not keep one per request.
    const c = new AbortController();
    const stop = (s: AbortSignal) => () => {
        c.abort(s.reason);
        for (const [other, listener] of listeners) other.removeEventListener("abort", listener);
    };
    const listeners = signals.map((s): [AbortSignal, () => void] => [s, stop(s)]);
    for (const [s, listener] of listeners) {
        if (s.aborted) { listener(); break; }
        s.addEventListener("abort", listener, {once: true});
    }
    return c.signal;
}

/** The largest answer read when the client's `maxResponseBytes` is not given. */
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;

/**
 * The text of an answer, read no further than `max` bytes: a larger one is cancelled and refused, so that what a
 * server chooses to send costs neither the memory nor the wait.
 */
async function readText(response: Response, max: number, url: string): Promise<string> {
    const tooLarge = () => requestError(`The answer of ${url} is larger than ${Math.round(max / 1048576 * 10) / 10} MiB (maxResponseBytes)`, response.status, url, undefined, [],
        {code: "http.too-large", params: {maxBytes: max}});
    const declared = Number(response.headers.get("Content-Length"));
    const reader = response.body?.getReader();
    if (declared > max) {
        await reader?.cancel().catch(() => undefined);
        throw tooLarge();
    }
    if (!reader) {
        const text = await response.text();
        if (text.length > max) throw tooLarge();
        return text;
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.length;
        if (total > max) {
            await reader.cancel().catch(() => undefined);
            throw tooLarge();
        }
        chunks.push(value);
    }
    const all = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.length; }
    return new TextDecoder().decode(all);
}

/**
 * Sends the requests of one client.
 *
 * @internal
 */
export class Transport {
    private readonly _pace = new Map<string, { active: number; next: number; waiting: (() => void)[] }>();

    /**
     * @param url the URL the client was connected to: credentials go to its origin only
     * @param options the client's options, read on every request
     */
    constructor(readonly url: string, readonly options: StacClientOptions) {}

    /** GET or POST with retries; throws StacFinderError with status and body. */
    async send(spec: HttpRequestSpec, signal?: AbortSignal, attempts?: number, timeoutMs?: number, networkAttempts?: number): Promise<{ status: number; json: unknown }> {
        const f = this.options.fetch ?? fetch;
        const retry = {attempts: 3, statuses: [429, 502, 503, 504], backoffMs: 1000, ...this.options.retry};
        if (attempts !== undefined) retry.attempts = attempts;
        // A catalog is read over http or https, and nothing else: a link in a document from somewhere cannot make the
        // client open a file:, data: or javascript: URL. An application that runs on a server can narrow it further.
        let target: URL;
        try {
            target = new URL(spec.url);
        } catch (e) {
            throw requestError(`Not a URL: ${spec.url}`, undefined, spec.url, undefined, [], {code: "link.invalid", cause: e});
        }
        if (target.protocol !== "http:" && target.protocol !== "https:") {
            throw requestError(`${target.protocol} URLs are not followed (${spec.url.slice(0, 80)}): a catalog is read over http or https`, undefined, undefined, undefined, [],
                {code: "link.scheme", params: {scheme: target.protocol.replace(":", "")}});
        }
        if (this.options.allowLink && !this.options.allowLink(target)) {
            throw requestError(`${spec.url} is not followed: the application's allowLink refused it`, undefined, spec.url, undefined, [], {code: "link.refused"});
        }
        const maxBytes = this.options.maxResponseBytes ?? MAX_RESPONSE_BYTES;
        const url = this.options.rewriteUrl ? this.options.rewriteUrl(spec.url) : spec.url;
        let attempt = 0;
        for (;;) {
            let response: Response;
            const done = await this.turn(spec.url, signal);
            try {
                const timeout = AbortSignal.timeout(timeoutMs ?? this.options.timeoutMs ?? 30000);
                response = await accessFetch(url, await this.accessFor(spec.url), {
                    method: spec.method,
                    headers: spec.headers,
                    body: spec.method === "POST" && spec.body ? JSON.stringify(spec.body) : undefined,
                    signal: signal ? anySignal([signal, timeout]) : timeout,
                }, f, {onRequest: this.options.onRequest, kind: "stac-api", url: spec.url});
                done();
            } catch (e) {
                done();
                if (signal?.aborted) throw signal.reason;
                // Failures without a status (network, CORS) may get fewer attempts than HTTP errors (networkAttempts).
                if (attempt + 1 >= (networkAttempts ?? retry.attempts)) throw requestError(`Request failed: ${(e as Error).message}`, undefined, spec.url, undefined, [], {code: "http.network", params: {reason: (e as Error).message}});
                await sleep(retry.backoffMs * 2 ** attempt++, signal);
                if (signal?.aborted) throw signal.reason;
                continue;
            }
            const text = await readText(response, maxBytes, spec.url);
            let json: unknown = undefined;
            try { json = text ? JSON.parse(text) : undefined; } catch { json = text; }
            if (response.ok) {
                // Every STAC document and page is a JSON object. A success without one is an HTML page (an error
                // page answering 200, a bot check answering 202 with an empty body) or nothing at all.
                if (json === null || typeof json !== "object") {
                    const start = typeof json === "string" && json.trim() ? JSON.stringify(json.trim().slice(0, 60).replace(/\s+/g, " ")) : "an empty body";
                    throw requestError(`HTTP ${response.status} from ${spec.url} is not JSON (it starts with ${start}): a bot check or an error page?`,
                        response.status, spec.url, json, [], {code: "http.not-json"});
                }
                // Malformed parts (links, assets or item_assets that are not what STAC says) are dropped here, once.
                return {status: response.status, json: tidyDocument(json)};
            }
            if (retry.statuses.includes(response.status) && attempt + 1 < retry.attempts) {
                const wait = retryAfterMs(response.headers.get("Retry-After"));
                if (wait !== undefined && wait > (retry.maxWaitMs ?? 60000)) {
                    throw requestError(`HTTP ${response.status} from ${spec.url}: the server asks to wait ${Math.round(wait / 1000)} s before trying again`,
                        response.status, spec.url, json, [], {code: "http.retry-after-too-long", params: {waitMs: wait}});
                }
                await sleep(wait ?? retry.backoffMs * 2 ** attempt, signal);
                attempt++;
                if (signal?.aborted) throw signal.reason;
                continue;
            }
            throw requestError(`HTTP ${response.status} from ${spec.url}`, response.status, spec.url, json);
        }
    }

    /**
     * Waits for the request's turn as `pacing` says, and returns what to call when its response has arrived.
     * Without pacing it returns at once.
     */
    private async turn(url: string, signal?: AbortSignal): Promise<() => void> {
        const pacing = this.options.pacing;
        const max = pacing?.maxConcurrent !== undefined && pacing.maxConcurrent >= 1 ? Math.floor(pacing.maxConcurrent) : Infinity;
        const interval = Math.max(0, pacing?.minIntervalMs ?? 0);
        if (max === Infinity && interval === 0) return () => {};
        const origin = originOf(url) ?? "";
        let state = this._pace.get(origin);
        if (!state) this._pace.set(origin, state = {active: 0, next: 0, waiting: []});
        const s = state;
        // A place in line first, then the interval since the request before: both in arrival order.
        if (s.active >= max) await new Promise<void>((go) => s.waiting.push(go));
        else s.active++;
        const release = () => {
            const go = s.waiting.shift();
            if (go) go(); else s.active--;
        };
        const start = Math.max(Date.now(), s.next);
        s.next = start + interval;
        if (start > Date.now()) {
            try { await sleep(start - Date.now(), signal); } catch (e) { release(); throw e; }
        }
        if (signal?.aborted) { release(); throw signal.reason; }
        return release;
    }

    /** The options of a request to `url`: the client's, on the API's origin only; or those of the access hook. */
    private accessFor(url: string) {
        const o = this.options;
        if (o.access) return o.access(new URL(url), "stac-api");
        if (originOf(url) !== originOf(this.url)) return null;
        return {credentials: o.credentials, requestHeaders: o.requestHeaders, requestParameters: o.requestParameters};
    }

    /** GET of a JSON document. */
    async json<T>(url: string, attempts?: number, accept = "application/json"): Promise<T> {
        return (await this.send({method: "GET", url, headers: {Accept: accept}}, undefined, attempts)).json as T;
    }
}
