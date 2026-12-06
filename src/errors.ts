/**
 * Errors of stac-finder: one base class with the problems of what was passed, for display and logging.
 */

/**
 * One problem found in what the application passed: a STAC selection or a filter.
 *
 * Every error of this library carries a list of these in {@link StacFinderError.problems}, so a user interface shows
 * them all the same way.
 *
 * @category Errors
 */
export interface StacFinderProblem {
    /**
     * What kind of problem it is, as a stable identifier: `"selection.area-outside-extent"`,
     * `"select.excluded-by-coverage"`. An application shows its own translated text for a code, filled in with
     * {@link StacFinderProblem.params}; `message` is the English text for developers and logs. The codes are listed
     * in the README; a code keeps its meaning and its params within a major version.
     */
    code: string;
    /** The values the message is made of (numbers, names, lists), by name; absent when the code needs none. */
    params?: Record<string, unknown>;
    /**
     * Where the problem is, as a JSON path into what was passed: `"datetime"` or `"where.eo:cloud_cover"` (STAC
     * selection), `"maxItems"`; `""` for the whole value.
     */
    path: string;
    /** `"error"`: it cannot work as given; `"warning"`: it works, but perhaps not as expected. */
    severity: "error" | "warning";
    /** What is wrong, in English: for developers and logs, and for display where no translation of `code` exists. */
    message: string;
}

/**
 * The error of this library: what it throws or rejects with when a catalog, a request or its data is the trouble.
 * An argument that cannot be right (a programmer's mistake) is refused with a built-in `RangeError` or
 * `TypeError`, and an aborted request rejects with the signal's reason: those are not of this class.
 *
 * One shape for display and logging: `message`, {@link StacFinderError.code} with {@link StacFinderError.params}
 * (for a translated text), {@link StacFinderError.problems} (possibly empty), and, when a request is behind it,
 * `status`, `url` and `body`. `JSON.stringify(error)` gives all of it, see {@link StacFinderError.toJSON}.
 *
 * Errors of {@link StacClient.select} about the selection itself have `problems`: those of
 * {@link StacClient.check}, and, when no item is left, one warning per requirement that excluded items. Those
 * errors have no `status`. Request errors have an empty `problems` list.
 *
 * Methods that return a promise reject; the pages of a search throw from the async generator;
 * {@link StacClient.check} makes no requests and reports problems in its result instead of throwing.
 *
 * @example
 * ```ts
 * const url = ...;          // what the user typed
 * const errorBox = ...;     // an element of your page
 * try {
 *     const client = await StacClient.connect(url);
 * } catch (e) {
 *     if (!(e instanceof StacFinderError)) throw e;
 *     errorBox.textContent = [e.message, ...e.problems.map((p) => `${p.severity} ${p.path}: ${p.message}`)].join("\n");
 *     console.table(e.details());
 * }
 * ```
 *
 * @category Errors
 */
export class StacFinderError extends Error {
    /** The problems one by one (path, severity, message); empty when the error is not about a value passed. */
    readonly problems: StacFinderProblem[];
    /**
     * What kind of error it is, as a stable identifier: `"http.status"`, `"http.network"`, `"connect.failed"`,
     * `"selection.invalid"`, `"select.no-item"`. An application shows its own translated text for a code, filled in
     * with {@link StacFinderError.params}; `message` is the English text for developers and logs. The codes are
     * listed in the README; a code keeps its meaning and its params within a major version.
     */
    readonly code: string;
    /** The values the message is made of, by name: `{status: 404, url: "..."}` for `"http.status"`. */
    readonly params: Record<string, unknown>;

    /**
     * Creates an error. Applications normally only catch these errors; the library creates them.
     *
     * @param message human readable description, available as `error.message`
     * @param problems the problems one by one; default none
     * @param info the error's `code` (default `"stac.error"`) and `params` (default none); and, when a request is
     *   behind it, the `status`, `url` and `body` of the response, and the `cause`
     */
    constructor(message: string, problems: StacFinderProblem[] = [], info: {
        code?: string; params?: Record<string, unknown>; status?: number; url?: string; body?: unknown; cause?: unknown;
    } = {}) {
        super(message);
        this.name = "StacFinderError";
        this.problems = problems;
        this.code = info.code ?? "stac.error";
        this.params = info.params ?? {};
        if (info.status !== undefined) this.status = info.status;
        if (info.url !== undefined) this.url = info.url;
        if (info.body !== undefined) this.body = shortBody(info.body);
        if (info.cause !== undefined) this.cause = info.cause;
    }

    /** The HTTP status of the response behind the error; undefined when there was none (the network, a selection). */
    readonly status?: number;
    /** The URL that was requested, when a request is behind the error. */
    readonly url?: string;
    /**
     * What the server answered, when a response is behind the error: parsed JSON, or text when it is not JSON.
     * Kept short: an answer longer than 2000 characters is cut (as text), so that an error is never as large as
     * what a server chose to send.
     */
    readonly body?: unknown;
    /** The error underneath, when there is one (a network failure, a filter that cannot be read): the standard `Error.cause`. */
    override cause?: unknown;

    /**
     * The fields beyond the message that are set, for display: for example `{status: 404, url: "..."}`. The error
     * underneath (`cause`) is given as its message.
     * `name`, `message`, `stack`, `problems`, `code` and `params` are not included.
     *
     * @returns a new object with every field that is not undefined
     */
    details(): Record<string, unknown> {
        const out: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(this)) {
            if (value === undefined || key === "name" || key === "message" || key === "stack" || key === "problems" || key === "code" || key === "params") continue;
            out[key] = value instanceof Error ? value.message : value;
        }
        return out;
    }

    /**
     * The error as JSON, for logs: `JSON.stringify(error)` calls it.
     *
     * @returns `{name, code, params, message, problems, ...details()}`
     */
    toJSON(): Record<string, unknown> {
        return {name: this.name, code: this.code, params: this.params, message: this.message, problems: this.problems, ...this.details()};
    }
}

/** An answer as an error keeps it: as it is when short, else its first 2000 characters as text. */
function shortBody(body: unknown): unknown {
    const text = typeof body === "string" ? body : (() => { try { return JSON.stringify(body); } catch { return String(body); } })();
    return text !== undefined && text.length > 2000 ? `${text.slice(0, 2000)}…` : body;
}

/**
 * An error with a request behind it, by the arguments the library has always written them with.
 *
 * @internal
 */
export function requestError(message: string, status?: number, url?: string, body?: unknown, problems: StacFinderProblem[] = [],
    info: { code?: string; params?: Record<string, unknown>; cause?: unknown } = {}): StacFinderError {
    return new StacFinderError(message, problems, {
        code: info.code ?? (status !== undefined ? "http.status" : "stac.error"),
        params: {...(status !== undefined ? {status} : {}), ...(url !== undefined ? {url} : {}), ...info.params},
        ...(status !== undefined ? {status} : {}), ...(url !== undefined ? {url} : {}), ...(body !== undefined ? {body} : {}),
        ...(info.cause !== undefined ? {cause: info.cause} : {}),
    });
}
