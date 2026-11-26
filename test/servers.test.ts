// The test servers, replayed: the scenario of test/servers.ts against the responses recorded from each real server
// (spikes/record-servers.spike.ts). What the client claims, plans, learns and finds must stay what it was when
// recorded; a request the recording does not have fails the test. After a deliberate change of what the client
// sends, record again and review the diff of the fixtures.
import {describe, expect, it} from "vitest";
import {loadFixtures, replayingFetch, runScenario, SERVERS} from "./servers.js";

const fixtures = loadFixtures();

describe("recorded servers", () => {
    it("has a recording of every test server", () => {
        expect(fixtures.map((f) => f.server).sort()).toEqual(SERVERS.map((t) => t.name).sort());
    });

    it.each(fixtures.map((f) => [f.server, f] as const))("%s: connects, lists, describes, searches and picks as recorded", async (_name, fixture) => {
        const target = SERVERS.find((t) => t.name === fixture.server)!;
        const missed: string[] = [];
        const result = await runScenario(target, replayingFetch(fixture.exchanges, missed), true);
        expect(missed).toEqual([]);
        expect(result).toEqual(fixture.expected);
    });
});
