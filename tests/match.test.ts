import { describe, expect, it } from "vitest";
import { PERSONAS, SEAT_COUNT } from "../src/engine/catalog.ts";
import { createBuiltinAgents, defaultLineup, logsEqual, runMatch } from "../src/engine/match.ts";
import type { Agent, Observation } from "../src/engine/types.ts";

describe("match", () => {
  it("replays the same seed exactly", async () => {
    const a = await runMatch({ seed: 42 });
    const b = await runMatch({ seed: "42" });
    expect(logsEqual(a, b)).toBe(true);
    expect(a.events.length).toBeGreaterThan(30);
    expect(a.result.reveals).toHaveLength(SEAT_COUNT);
  });

  it("changes when the seed changes", async () => {
    const a = await runMatch({ seed: 42 });
    const b = await runMatch({ seed: 99 });
    expect(logsEqual(a, b)).toBe(false);
  });

  it("keeps ink and wax from going negative", async () => {
    const log = await runMatch({ seed: 7 });
    for (const event of log.events) {
      expect(event.snapshot.pot).toBeGreaterThanOrEqual(0);
      expect(event.snapshot.lantern).toBeGreaterThanOrEqual(0);
      for (const player of event.snapshot.players) {
        expect(player.ink).toBeGreaterThanOrEqual(0);
        expect(player.wax).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("deals five distinct commissions and opens them at the end", async () => {
    const log = await runMatch({ seed: 1234 });
    const ids = log.result.reveals.map((r) => r.chargeId);
    expect(new Set(ids).size).toBe(SEAT_COUNT);
    expect(log.events.at(-1)?.kind).toBe("reveal");
    expect(log.events.some((e) => e.kind === "speak")).toBe(true);
    expect(log.events.some((e) => e.kind === "votes")).toBe(true);
  });

  it("seats a deterministic lineup of known personas", () => {
    const lineup = defaultLineup(42);
    expect(lineup).toHaveLength(SEAT_COUNT);
    expect(new Set(lineup).size).toBe(SEAT_COUNT);
    for (const id of lineup) {
      expect(PERSONAS.some((p) => p.id === id)).toBe(true);
    }
    expect(defaultLineup(42)).toEqual(lineup);
  });

  it("survives an agent that returns illegal actions", async () => {
    const lineup = defaultLineup(5);
    const agents = createBuiltinAgents(lineup, 5);
    const rogue: Agent = {
      persona: agents[0]!.persona,
      act(_obs: Observation) {
        return { type: "vote", vote: "yes" };
      },
    };
    agents[0] = rogue;
    const log = await runMatch({ seed: 5, lineup, agents });
    expect(log.result.reveals).toHaveLength(SEAT_COUNT);
    for (const event of log.events) {
      for (const player of event.snapshot.players) {
        expect(player.ink).toBeGreaterThanOrEqual(0);
        expect(player.wax).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("does not tax a player twice for breaking two pacts in one round", async () => {
    const log = await runMatch({ seed: 42 });
    for (let i = 1; i < log.events.length; i++) {
      const prev = log.events[i - 1]!;
      const event = log.events[i]!;
      if (event.kind !== "pact_broken") continue;
      const name = event.text.split(" ")[0] + " " + event.text.split(" ")[1];
      const before = prev.snapshot.players.find((p) => p.name === name);
      const after = event.snapshot.players.find((p) => p.name === name);
      if (!before || !after) continue;
      expect(before.wax - after.wax).toBeLessThanOrEqual(1);
    }
  });

  it("lets every built-in strategy finish a match", async () => {
    const lineup = PERSONAS.slice(0, 5).map((p) => p.id);
    const log = await runMatch({ seed: 88, lineup });
    expect(log.lineup).toEqual(lineup);
    expect(log.result.winnerId).toMatch(/^s\d$/);
  });
});
