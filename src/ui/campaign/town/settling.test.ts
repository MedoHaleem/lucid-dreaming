import { describe, expect, it } from "vitest";
import type { PatientId } from "../../../game/campaign/story";
import type { TownState } from "../town-stage";
import { createSettling, dip } from "./settling";

const town = (mariam: TownState["patients"]["mariam"], kamal: TownState["patients"]["kamal"]): TownState => ({ patients: { mariam, kamal } });

const start = () => {
  const seen: { moved: PatientId | null; settled: PatientId[]; dark: number }[] = [];
  const settling = createSettling((moved) => seen.push({ moved, settled: [...settling.settled].sort(), dark: settling.dark }));
  const run = (seconds: number, frame = 1 / 60): void => {
    for (let t = 0; t < seconds; t += frame) settling.advance(frame);
  };
  return { settling, seen, run };
};

describe("settling down after a healing", () => {
  it("shows healed patients settled from the start", () => {
    const { settling, seen } = start();
    settling.reset(town("healed", "talked"));
    expect(seen).toEqual([{ moved: null, settled: ["mariam"], dark: 0 }]);
    settling.reset(town("new", "new"));
    expect([...settling.settled]).toEqual([]);
  });

  it("keeps a held patient as before until the moment comes, and moves in the dark", () => {
    const { settling, seen, run } = start();
    settling.reset(town("healed", "healed"), "mariam");
    run(5);
    expect([...settling.settled]).toEqual(["kamal"]);
    expect(settling.dark).toBe(0);
    settling.settle("mariam", false);
    expect([...settling.settled]).toEqual(["kamal"]);
    run(1);
    expect(seen.slice(1)).toEqual([{ moved: "mariam", settled: ["kamal", "mariam"], dark: 1 }]);
    expect(settling.dark).toBe(0);
  });

  it("moves in a dark frame on a slow device too", () => {
    const { settling, seen, run } = start();
    settling.reset(town("new", "healed"), "kamal");
    settling.settle("kamal", false);
    run(2, 0.1);
    expect(seen.at(-1)).toEqual({ moved: "kamal", settled: ["kamal"], dark: 1 });
    expect(settling.dark).toBe(0);
  });

  it("changes at once when asked to, or when the town stops half-way", () => {
    const { settling, seen } = start();
    settling.reset(town("healed", "new"), "mariam");
    settling.settle("mariam", true);
    expect(seen.at(-1)).toEqual({ moved: "mariam", settled: ["mariam"], dark: 0 });
    settling.reset(town("healed", "healed"), "kamal");
    settling.settle("kamal", false);
    settling.advance(0.05);
    settling.finish();
    expect([...settling.settled].sort()).toEqual(["kamal", "mariam"]);
    expect(settling.dark).toBe(0);
  });

  it("has nothing to do for anybody who is not held", () => {
    const { settling, seen, run } = start();
    settling.settle("mariam", false);
    settling.finish();
    settling.reset(town("healed", "talked"), "kamal");
    settling.settle("kamal", false);
    settling.settle("mariam", true);
    run(1);
    expect(seen).toHaveLength(1);
    expect([...settling.settled]).toEqual(["mariam"]);
  });

  it("darkens and clears again well within a second", () => {
    expect(dip(0)).toBe(0);
    expect(dip(0.25)).toBe(1);
    expect(dip(0.6)).toBeCloseTo(0);
    expect(dip(Infinity)).toBe(0);
    for (let t = 0; t < 1; t += 1 / 60) expect(Math.abs(dip(t + 1 / 60) - dip(t))).toBeLessThan(0.15);
  });
});

describe("the night", () => {
  it("is deep while nobody is healed and nearly over when everybody is", () => {
    const { settling } = start();
    const dawn = (state: TownState): number => {
      settling.reset(state);
      return settling.dawn;
    };
    expect(dawn(town("new", "talked"))).toBe(0);
    expect(dawn(town("new", "healed"))).toBe(dawn(town("healed", "new")));
    expect(dawn(town("new", "healed"))).toBeGreaterThan(0.2);
    expect(dawn(town("new", "healed"))).toBeLessThan(0.6);
    expect(dawn(town("healed", "healed"))).toBe(1);
  });

  it("glides towards morning over a few seconds once a patient settles", () => {
    const { settling, run } = start();
    settling.reset(town("healed", "healed"), "mariam");
    const before = settling.dawn;
    run(10);
    expect(settling.dawn).toBe(before);
    settling.settle("mariam", false);
    run(1);
    expect(settling.dawn).toBeLessThan(0.8);
    run(4);
    expect(settling.dawn).toBeGreaterThan(0.9);
    run(20);
    expect(settling.dawn).toBe(1);
  });
});
