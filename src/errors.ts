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
 * The base class of every error this library throws or rejects with: {@link StacError}. Built-in errors
 * (`RangeError` for invalid options, the signal's reason when a request is aborted) are not of this class.
 *
 * One shape for display and logging: `message`, `name` (the class), {@link StacFinderError.code} with
 * {@link StacFinderError.params} (for a translated text), {@link StacFinderError.problems} (possibly empty)
 * and {@link StacFinderError.details} (the fields of the subclass, such as `status` and `url`). `JSON.stringify(error)`
 * gives all of it, see {@link StacFinderError.toJSON}.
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
     * @param info the error's `code` (default `"stac.error"`) and `params` (default none)
     */
    constructor(message: string, problems: StacFinderProblem[] = [], info: { code?: string; params?: Record<string, unknown> } = {}) {
        super(message);
        this.name = "StacFinderError";
        this.problems = problems;
        this.code = info.code ?? "stac.error";
        this.params = info.params ?? {};
    }

    /**
     * The fields of the subclass that are set, for display: for example `{status: 404, url: "..."}` for a
     * {@link StacError}. A lower-level error (`originalError`) is given as its message.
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

/**
 * An error of a STAC API request, with the HTTP status, URL and response body when known; or of a selection that
 * cannot succeed, with its problems.
 *
 * Errors of {@link StacClient.select} about the selection
 * itself have {@link StacFinderError.problems | problems}: those of {@link StacClient.check}, and, when
 * no item is left, one warning per requirement that excluded items. Those errors have no `status`. Request errors
 * have an empty `problems` list.
 *
 * Whether a method throws or rejects follows its return type: `connect`, `collections`, `collection`, `select`,
 * `items` and the other methods returning a promise reject; {@link StacClient.plan} and {@link StacClient.search}
 * throw synchronously; the pages of a {@link StacSearch} throw from the async generator. {@link StacClient.check}
 * makes no requests and reports problems in its result instead of throwing. An aborted signal rejects with the
 * signal's reason (an `AbortError` `DOMException` by default), not with a `StacError`.
 *
 * @category Errors */
export class StacError extends StacFinderError {
    /**
     * Creates an error; the client throws these, applications rarely need to.
     *
     * @param message Error message.
     * @param status HTTP status of the response, undefined for network errors, timeouts and selection errors.
     * @param url The URL that was requested.
     * @param body The response body: parsed JSON, or text when it is not JSON.
     * @param problems The problems of the selection, for errors of {@link StacClient.select} about the selection.
     *   Default none.
     * @param info The error's `code` and `params` (see {@link StacFinderError.code}). Default: `"http.status"` when
     *   there is a status, else `"stac.error"`; `status` and `url` are always added to the params.
     */
    constructor(message: string, readonly status?: number, readonly url?: string, readonly body?: unknown,
        problems: StacFinderProblem[] = [], info: { code?: string; params?: Record<string, unknown> } = {}) {
        super(message, problems, {
            code: info.code ?? (status !== undefined ? "http.status" : "stac.error"),
            params: {...(status !== undefined ? {status} : {}), ...(url !== undefined ? {url} : {}), ...info.params},
        });
        this.name = "StacError";
    }
}
