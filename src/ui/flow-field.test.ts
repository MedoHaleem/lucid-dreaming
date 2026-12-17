import { describe, expect, it } from "vitest";
import {
  FlowFieldModel,
  GOLDEN_VORTICES,
  perimeterFactor,
  sampleFlow,
} from "./flow-field";

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("Starry Night flow field", () => {
  it("keeps the Dream Scene clearing cooler and calmer than the golden perimeter eddies", () => {
    const clearing = sampleFlow(0.5, 0.45, 0);
    const eddy = GOLDEN_VORTICES[0]!;
    const gold = sampleFlow(eddy.x, eddy.y, 0);

    expect(perimeterFactor(0.5, 0.45)).toBe(0);
    expect(perimeterFactor(eddy.x, eddy.y)).toBeGreaterThan(0.55);
    expect(gold.warmth).toBeGreaterThan(0.7);
    expect(clearing.warmth).toBeLessThan(-0.35);
    expect(Math.hypot(clearing.vx, clearing.vy)).toBeLessThan(
      Math.hypot(gold.vx, gold.vy) * 0.5,
    );
  });

  it("clusters golden particles in the warm swirls and keeps the dark drift sparse", () => {
    const model = new FlowFieldModel({ count: 100, goldRatio: 0.74, rng: seeded(7) });
    const golden = model.particles.filter((particle) => particle.gold);
    const cool = model.particles.filter((particle) => !particle.gold);

    expect(golden).toHaveLength(74);
    expect(cool).toHaveLength(26);
    const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(average(golden.map((particle) => particle.warm))).toBeGreaterThan(0.15);
    expect(average(cool.map((particle) => particle.warm))).toBeLessThan(0.05);
    // Golden strokes are allowed to gather around all four perimeter eddies.
    for (const eddy of GOLDEN_VORTICES) {
      expect(
        golden.some((particle) => Math.hypot(particle.x - eddy.x, particle.y - eddy.y) < eddy.radius),
      ).toBe(true);
    }
  });

  it("drifts along curved paths, stays in bounds, and respawns expired strokes", () => {
    const model = new FlowFieldModel({ count: 32, rng: seeded(11) });
    const before = model.particles.map((particle) => ({ x: particle.x, y: particle.y, age: particle.age }));
    model.step(0.05, 0.2);
    const moved = model.particles.filter(
      (particle, index) => particle.x !== before[index]!.x || particle.y !== before[index]!.y,
    );
    expect(moved.length).toBeGreaterThan(20);

    for (let step = 0; step < 500; step++) model.step(0.05, step * 0.05);
    for (const particle of model.particles) {
      expect(Number.isFinite(particle.x)).toBe(true);
      expect(Number.isFinite(particle.y)).toBe(true);
      expect(particle.x).toBeGreaterThanOrEqual(-0.02);
      expect(particle.x).toBeLessThanOrEqual(1.02);
      expect(particle.y).toBeGreaterThanOrEqual(-0.02);
      expect(particle.y).toBeLessThanOrEqual(1.02);
      expect(particle.age).toBeGreaterThanOrEqual(0);
      expect(particle.age).toBeLessThanOrEqual(particle.life + 0.001);
    }
  });
});
