// The band roles stac-finder writes and ria-geotiff's styles ask for are one list, kept in two repositories. This file
// pins it, as test/fixtures/cog-specs.json pins the specs: UPDATE_FIXTURES=1 rewrites it here, and the copy is taken to
// ria-geotiff (test/fixtures/band-vocabulary.json), whose tests check that its BAND_ROLES lists every role in it.
// A role added on one side then fails a build, not a user's map.
import {existsSync, readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";
import {EO_COMMON_NAMES} from "../src/bands.js";
import {cogSources} from "../src/cog.js";
import type {StacItemJson} from "../src/index.js";
import {FIXTURES} from "./helpers.js";

const file = join(FIXTURES, "band-vocabulary.json");
const real = (name: string): StacItemJson[] => (JSON.parse(readFileSync(join(FIXTURES, "real-items", name), "utf8")) as { features: StacItemJson[] }).features;

describe("the band vocabulary pinned for ria-geotiff", () => {
    it("writes what test/fixtures/band-vocabulary.json holds: the roles a catalog's common name can give", () => {
        const now = `${JSON.stringify({
            about: "Band roles written by stac-finder (the common names of the STAC EO extension, and the roles it gives from a centre wavelength), "
                + "read by the tests of ria-geotiff, whose BAND_ROLES must list every one. Written by stac-finder's test/vocabulary.test.ts (UPDATE_FIXTURES=1).",
            roles: [...EO_COMMON_NAMES].sort(),
        }, null, 2)}\n`;
        if (process.env.UPDATE_FIXTURES || !existsSync(file)) writeFileSync(file, now);
        expect(now).toBe(readFileSync(file, "utf8"));
    });

    it("every role cogSources gives, from a common name or from a wavelength, is in it", () => {
        const pinned = new Set((JSON.parse(readFileSync(file, "utf8")) as { roles: string[] }).roles);
        const given = new Set<string>();
        for (const name of ["pc-sentinel-2-l2a.json", "es-sentinel-2-l2a.json", "pc-hls2-s30.json", "pc-hls2-l30.json"]) {
            for (const d of Object.values(cogSources(real(name), {}).spec.bandDescriptions ?? {})) if (d.role) given.add(d.role);
        }
        expect(given.size).toBeGreaterThan(8);
        expect([...given].filter((role) => !pinned.has(role))).toEqual([]);
    });
});
