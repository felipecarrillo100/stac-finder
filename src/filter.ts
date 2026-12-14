/**
 * The filter of a request: its `where`, raw `filter` and excluded periods as one CQL2 expression, and the split of it into
 * what a server applies and what the client tests. No network. Moved out of plan.ts (1.2.1).
 */
import {validate} from "ogc-cql2/validate";
import {toCql2Text, whereToCql2, type Cql2Json} from "./cql2.js";
import {normaliseDatetime} from "./datetime.js";
import type {FilterSplit, QueryablesSchema, StacSearchRequest} from "./plan-types.js";
import type {StacItemJson} from "./json.js";

/**
 * The predicates of a request as one CQL2-JSON expression (raw filter AND where).
 *
 * @param request The request; its `filter` and `where` are read (`query` is not).
 * @param advanced Whether `in` and `between` may be used (see {@link whereToCql2}). Default `true`.
 * @returns `filter`, the CQL2 of `where`, an `and` of both, or `undefined` when the request has neither.
 *
 * @category Search
 */
export function requestFilter(request: StacSearchRequest, advanced = true, except = true): Cql2Json | undefined {
    const fromWhere = request.where ? whereToCql2(request.where, advanced) : undefined;
    const parts = [request.filter, fromWhere, ...(except ? exceptConjuncts(request.exceptDatetime) : [])].filter((p): p is Cql2Json => p !== undefined);
    return parts.length > 1 ? {op: "and", args: parts} : parts[0];
}

/** One end of a period: the instant, or null when open. */
function periodEnds(period: NonNullable<StacSearchRequest["exceptDatetime"]>[number]): [string | null, string | null] {
    const dt = normaliseDatetime(period)!;
    const [a, b] = dt.includes("/") ? dt.split("/") : [dt, dt];
    return [a === ".." ? null : a, b === ".." ? null : b];
}

/**
 * The excluded periods as sent to a server: one conjunct per period, keeping an item when
 * `datetime < a OR end_datetime < a OR datetime > b`. Only `datetime` and `end_datetime` are used: Planetary
 * Computer (pgstac) answers HTTP 500 to filters on `start_datetime` or with `IS NULL`. This is exact for items with
 * an instant; items with a span are tested exactly on the client afterwards (see {@link exceptFilter}).
 */
export function exceptConjuncts(periods: StacSearchRequest["exceptDatetime"]): Cql2Json[] {
    const cmp = (op: "<" | ">", name: string, t: string): Cql2Json => ({op, args: [{property: name}, {timestamp: t}]});
    return (periods ?? []).map((period) => {
        const [a, b] = periodEnds(period);
        const keep = [...(a ? [cmp("<", "datetime", a), cmp("<", "end_datetime", a)] : []), ...(b ? [cmp(">", "datetime", b)] : [])];
        // Open at both ends: nothing is kept.
        return keep.length === 0 ? {op: "<", args: [{property: "datetime"}, {timestamp: "0001-01-01T00:00:00Z"}]} : keep.length === 1 ? keep[0] : {op: "or", args: keep};
    });
}

/** Whether an item's time (start/end, else datetime) lies outside every excluded period. Items without a time are kept. */
export function outsidePeriods(item: StacItemJson, periods: StacSearchRequest["exceptDatetime"]): boolean {
    if (!periods?.length) return true;
    const p = item.properties;
    const s = Date.parse(String(p.start_datetime ?? p.datetime ?? "")), e0 = Date.parse(String(p.end_datetime ?? p.datetime ?? ""));
    if (Number.isNaN(s)) return true;
    const e = Number.isNaN(e0) ? s : e0;
    return periods.every((period) => {
        const [a, b] = periodEnds(period);
        return (a !== null && e < Date.parse(a)) || (b !== null && s > Date.parse(b));
    });
}

/**
 * The exact CQL2-JSON filter that keeps the items outside some periods (see {@link StacSearchRequest.exceptDatetime}),
 * for evaluating items or for servers known to handle `start_datetime` and `IS NULL`. Searches send a simpler form
 * to the server (`datetime < a OR end_datetime < a OR datetime > b`, exact for instants) and apply this rule to the
 * items returned.
 *
 * Only basic CQL2 is used (comparisons, `isNull`, `and`, `or`), which every server with the Filter extension must
 * support. For each period `[a, b]` an item is kept when it ends before `a` or starts after `b`:
 *
 * ```text
 * (start_datetime IS NULL AND (datetime < a OR datetime > b)) OR end_datetime < a OR start_datetime > b
 * ```
 *
 * The first part is for items with an instant, the others for items with a span (and for servers such as pgstac
 * that give instant items a `start_datetime` and `end_datetime` equal to their `datetime`). An open end drops the
 * comparisons with it; a period open at both ends gives `false`.
 *
 * @param periods The periods, in the forms of `datetime` (partial dates are whole periods).
 * @returns One expression (an `and` of one per period), or `undefined` for no period.
 * @example
 * ```ts
 * exceptFilter(["2020-03/2020-05"]);  // keeps items before March 2020 or after May 2020
 * ```
 *
 * @category Search
 */
export function exceptFilter(periods: StacSearchRequest["exceptDatetime"]): Cql2Json | undefined {
    if (!periods?.length) return undefined;
    const prop = (name: string) => ({property: name});
    const cmp = (op: "<" | ">", name: string, t: string): Cql2Json => ({op, args: [prop(name), {timestamp: t}]});
    const anyOf = (args: Cql2Json[]): Cql2Json => (args.length === 1 ? args[0] : {op: "or", args});
    const keeps = periods.map((period): Cql2Json => {
        const dt = normaliseDatetime(period)!;
        const [a, b] = dt.includes("/") ? dt.split("/") : [dt, dt];
        const before = a !== "..", after = b !== "..";
        if (!before && !after) return false as unknown as Cql2Json;
        const instant = [...(before ? [cmp("<", "datetime", a)] : []), ...(after ? [cmp(">", "datetime", b)] : [])];
        return anyOf([
            {op: "and", args: [{op: "isNull", args: [prop("start_datetime")]}, anyOf(instant)]},
            ...(before ? [cmp("<", "end_datetime", a)] : []),
            ...(after ? [cmp(">", "start_datetime", b)] : []),
        ]);
    });
    return keeps.length === 1 ? keeps[0] : {op: "and", args: keeps};
}

/** CQL2-text of a filter for messages, else its JSON. */
export function textOf(e: Cql2Json): string {
    try { return toCql2Text(e); } catch { return JSON.stringify(e); }
}

/** The parts of a top-level AND (the filter itself when it is not one). */
export function conjuncts(e: Cql2Json): Cql2Json[] {
    return typeof e === "object" && e.op.toLowerCase() === "and" ? e.args.flatMap((a) => conjuncts(a as Cql2Json)) : [e];
}

export const andOf = (parts: Cql2Json[]): Cql2Json | undefined => (parts.length === 0 ? undefined : parts.length === 1 ? parts[0] : {op: "and", args: parts});

/**
 * Splits a filter into what a server can apply and what the client must: each part of its top-level AND is
 * checked with `ogc-cql2`'s `validate` against the server's CQL2 classes and the collection's queryables.
 *
 * @param e The filter.
 * @param conformance The server's CQL2 classes (`StacCapabilities.filter.conformance`).
 * @param queryables The collection's queryables schema, when known.
 * @param text Whether the server part must be writable as CQL2-text.
 * @returns The server part, the client part (either undefined when empty) and why parts stay on the client.
 *
 * @category Search
 */
export function splitFilter(e: Cql2Json, conformance: readonly string[], queryables?: QueryablesSchema, text = false): FilterSplit {
    const server: Cql2Json[] = [], client: Cql2Json[] = [], reasons = new Set<string>();
    const strict = queryables?.additionalProperties === false;
    for (const part of conjuncts(e)) {
        const result = validate(part, {conformance, ...(queryables?.properties ? {queryables: queryables.properties} : {})});
        // Properties the queryables do not list are fine unless the schema forbids others.
        const problems = result.valid ? [] : result.problems.filter((p) => strict || p.code !== "unknown-property");
        let why = problems.map((p) => (p.conformance ? `needs ${p.conformance.replace(/^.*\/conf\//, "")}` : p.message))[0];
        if (!why && text) {
            try { toCql2Text(part); } catch { why = "has no CQL2-text form"; }
        }
        if (why) { client.push(part); reasons.add(why); } else server.push(part);
    }
    return {server: andOf(server), client: andOf(client), reason: [...reasons].join("; ")};
}
