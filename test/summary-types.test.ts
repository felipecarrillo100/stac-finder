// The queryables a collection's summaries give, and the type each has (docs: `Queryable.type`).
import {describe, expect, it} from "vitest";
import {summaryQueryables} from "../src/collection-description.js";
import type {CollectionDescription} from "../src/client-types.js";

const of = (summaries: Record<string, unknown>) => summaryQueryables({summaries} as unknown as CollectionDescription);
const typeOf = (summaries: Record<string, unknown>) => Object.fromEntries(of(summaries).map((q) => [q.name, q.type]));

describe("the type of a queryable that comes from a summary", () => {
    it("is number for a range of numbers, and for a list of numbers", () => {
        expect(typeOf({"eo:cloud_cover": {minimum: 0, maximum: 100}, gsd: [0.1, 2], "proj:epsg": [2056]}))
            .toEqual({"eo:cloud_cover": "number", gsd: "number", "proj:epsg": "number"});
    });

    it("is string for a list of strings, and for a range of dates", () => {
        expect(typeOf({platform: ["sentinel-2a", "sentinel-2b"], updated: {minimum: "2020-01-01", maximum: "2024-01-01"}}))
            .toEqual({platform: "string", updated: "string"});
    });

    it("is boolean for a list of booleans", () => {
        expect(typeOf({flag: [true, false]})).toEqual({flag: "boolean"});
    });

    it("says nothing when the values are mixed, the list is empty, or it cannot tell", () => {
        expect(typeOf({mixed: [1, "a"], empty: [], odd: {note: "x"}, none: null})).toEqual({mixed: undefined, empty: undefined, odd: undefined, none: undefined});
        expect(of({mixed: [1, "a"]})[0]).not.toHaveProperty("type");   // absent, not `undefined`
    });

    it("takes the type a JSON Schema summary states", () => {
        expect(typeOf({instruments: {type: "array"}, level: {type: "string", enum: ["L2A"]}})).toEqual({instruments: "array", level: "string"});
    });

    it("keeps what it already gave: the range, the list and where it came from", () => {
        expect(of({"eo:cloud_cover": {minimum: 0, maximum: 100}, gsd: [0.1, 2]})).toEqual([
            {name: "eo:cloud_cover", type: "number", minimum: 0, maximum: 100, enum: undefined, source: "summaries"},
            {name: "gsd", type: "number", minimum: undefined, maximum: undefined, enum: [0.1, 2], source: "summaries"},
        ]);
    });
});
