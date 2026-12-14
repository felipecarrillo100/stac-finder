/**
 * Dates of a request: partial dates and `Date`s become the RFC 3339 interval a server is sent. Moved out of plan.ts (1.2.1).
 */
import type {DateLike, DatetimeInput} from "./plan-types.js";

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * One end of an interval in RFC 3339 with Z; partial dates expand to the start or end of their period.
 *
 * `"2024"`, `"2024-06"` and `"2024-06-15"` expand to the first instant (`T00:00:00Z`) or the last millisecond
 * (`T23:59:59.999Z`) of the year, month or day. A date-time without a zone gets `Z` (UTC). Other strings are
 * returned trimmed but otherwise unchanged.
 *
 * @param v The date: a `Date` (written with `toISOString()`) or a string.
 * @param end `true` for the end of an interval (expand to the end of the period), `false` for the start.
 * @returns The instant as an RFC 3339 string.
 *
 * @category Search
 */
export function normaliseInstant(v: DateLike, end: boolean): string {
    if (v instanceof Date) return v.toISOString();
    const s = v.trim();
    let m: RegExpExecArray | null;
    if ((m = /^(\d{4})$/.exec(s))) return end ? `${m[1]}-12-31T23:59:59.999Z` : `${m[1]}-01-01T00:00:00Z`;
    if ((m = /^(\d{4})-(\d{2})$/.exec(s))) {
        const y = Number(m[1]), mo = Number(m[2]);
        if (!end) return `${m[1]}-${m[2]}-01T00:00:00Z`;
        const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        return `${m[1]}-${m[2]}-${pad(last)}T23:59:59.999Z`;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return end ? `${s}T23:59:59.999Z` : `${s}T00:00:00Z`;
    // Most servers reject times without a zone: assume UTC.
    if (/T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) return `${s}Z`;
    return s;
}

/**
 * STAC datetime parameter for a request value.
 *
 * A partial date is a whole period (`"2024"` is the year); a `"start/end"` string (an empty end or `".."` is open)
 * or a `[start, end]` pair (`null` is open) is an interval with each end expanded by `normaliseInstant`; a
 * full date-time or a `Date` is an instant (UTC when it has no zone).
 *
 * @param d The request's `datetime`, or `undefined`.
 * @returns The `datetime` parameter (`"start/end"` or a single instant), or `undefined` when `d` is undefined.
 * @example
 * ```ts
 * normaliseDatetime("2024-06");      // "2024-06-01T00:00:00Z/2024-06-30T23:59:59.999Z"
 * normaliseDatetime(["2018", null]); // "2018-01-01T00:00:00Z/.."
 * normaliseDatetime("2018/2026");    // "2018-01-01T00:00:00Z/2026-12-31T23:59:59.999Z"
 * ```
 *
 * @category Search
 */
export function normaliseDatetime(d: DatetimeInput | undefined): string | undefined {
    if (d === undefined) return undefined;
    if (Array.isArray(d)) {
        const [a, b] = d;
        return `${a === null ? ".." : normaliseInstant(a, false)}/${b === null ? ".." : normaliseInstant(b, true)}`;
    }
    if (typeof d === "string" && d.includes("/")) {
        const [a, b] = d.split("/");
        return `${!a || a === ".." ? ".." : normaliseInstant(a, false)}/${!b || b === ".." ? ".." : normaliseInstant(b, true)}`;
    }
    if (d instanceof Date) return d.toISOString();
    // A partial date is a whole period.
    if (/^\d{4}(-\d{2}){0,2}$/.test(d.trim())) return `${normaliseInstant(d, false)}/${normaliseInstant(d, true)}`;
    return normaliseInstant(d, false);
}

/**
 * The start and end of a normalised `datetime` parameter in milliseconds (an open end is infinite); undefined for
 * no datetime.
 *
 * @internal
 */
export function datetimeRange(dt: string | undefined): [number, number] | undefined {
    if (!dt) return undefined;
    const [a, b] = dt.includes("/") ? dt.split("/") : [dt, dt];
    return [a === ".." ? -Infinity : Date.parse(a), b === ".." ? Infinity : Date.parse(b)];
}
