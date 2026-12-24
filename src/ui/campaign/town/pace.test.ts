import { describe, expect, it } from "vitest";
import { createPace } from "./pace";

/** Draws for `seconds` on a device that needs `cost(scale)` milliseconds a frame. */
function draw(pace: ReturnType<typeof createPace>, seconds: number, cost: (scale: number) => number): number {
  let changes = 0;
  for (let t = 0; t < seconds * 1000; ) {
    const ms = cost(pace.scale);
    if (pace.frame(ms, pace.scale > 0.4)) changes++;
    t += ms;
  }
  return changes;
}

describe("picture quality", () => {
  it("shrinks the picture until a slow graphics card keeps up", () => {
    const pace = createPace();
    draw(pace, 10, (scale) => 45 * scale * scale);
    expect(pace.scale).toBeLessThan(0.8);
    expect(45 * pace.scale * pace.scale).toBeLessThan(24);
  });

  it("stays sharp when the browser itself caps the frame rate", () => {
    const pace = createPace();
    draw(pace, 20, () => 33.3);
    expect(pace.scale).toBe(1);
  });

  it("keeps shrinking while a 60 Hz screen hides the gain", () => {
    const shown = (ms: number): number => Math.ceil(ms / 16.7) * 16.7;
    for (const full of [26, 30, 40]) {
      const pace = createPace();
      const cost = (scale: number): number => shown(3 + (full - 3) * scale * scale);
      draw(pace, 12, cost);
      expect(cost(pace.scale), `${full} ms`).toBeCloseTo(16.7);
    }
  });

  it("tries again when a busy moment spoilt the first try", () => {
    const pace = createPace();
    draw(pace, 1.2, () => 40);
    draw(pace, 4, () => 48);
    draw(pace, 60, (scale) => 40 * scale * scale);
    expect(40 * pace.scale * pace.scale).toBeLessThan(24);
  });

  it("gets sharp again on a 50 Hz screen", () => {
    const pace = createPace();
    draw(pace, 2, (scale) => 40 * scale);
    expect(pace.scale).toBeLessThan(1);
    draw(pace, 120, () => 20);
    expect(pace.scale).toBe(1);
  });

  it("comes back after a busy moment", () => {
    const pace = createPace();
    draw(pace, 4, (scale) => 60 * scale * scale);
    expect(pace.scale).toBeLessThan(0.8);
    draw(pace, 60, () => 16.7);
    expect(pace.scale).toBe(1);
  });

  it("does not bounce between two sizes", () => {
    const pace = createPace();
    const cost = (scale: number): number => (scale > 0.9 ? 30 : 16.7);
    expect(draw(pace, 300, cost)).toBeLessThan(12);
  });
});
