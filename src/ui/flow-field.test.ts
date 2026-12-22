// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import {
  FlowFieldModel,
  GOLDEN_VORTICES,
  mountFlowField,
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

  it("shifts motion upward in ember mode and rightward in mist mode", () => {
    const ember = new FlowFieldModel({ count: 40, rng: seeded(19) });
    ember.step(0.05, 0.5, "ember");
    const avgEmberVy =
      ember.particles.reduce((sum, p) => sum + p.vy, 0) / ember.particles.length;
    expect(avgEmberVy).toBeLessThan(-0.5);

    const mist = new FlowFieldModel({ count: 40, rng: seeded(19) });
    mist.step(0.05, 0.5, "mist");
    const avgMistVx =
      mist.particles.reduce((sum, p) => sum + p.vx, 0) / mist.particles.length;
    expect(avgMistVx).toBeGreaterThan(0.35);
  });

  it("caps backing canvas at DPR 1, renders halo corner rings, and paces ticks via setTimeout + single rAF", () => {
    vi.useFakeTimers();
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
    const cancelSpy = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    const originalDpr = window.devicePixelRatio;
    Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true });

    try {
      const stage = document.createElement("div");
      const canvas = document.createElement("canvas");
      const arcs: Array<{ x: number; y: number; r: number }> = [];
      const setTransform = vi.fn();
      const fakeCtx = {
        globalCompositeOperation: "source-over",
        globalAlpha: 1,
        strokeStyle: "",
        fillStyle: "",
        lineWidth: 1,
        lineCap: "butt",
        lineJoin: "miter",
        setTransform,
        clearRect: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        quadraticCurveTo: vi.fn(),
        stroke: vi.fn(),
        fill: vi.fn(),
        arc: vi.fn((x: number, y: number, r: number) => {
          arcs.push({ x, y, r });
        }),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(canvas, "getContext").mockReturnValue(fakeCtx);

      const ambient = mountFlowField(stage, canvas);
      ambient.resize(1200, 800);

      // DPR is capped at 1 even on a 2x display.
      expect(canvas.width).toBe(1200);
      expect(canvas.height).toBe(800);
      expect(setTransform).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0);

      // Timer-paced: no immediate rAF spin; at rest the next tick waits for the 50ms grid.
      expect(rafSpy).not.toHaveBeenCalled();
      vi.advanceTimersByTime(50);
      expect(rafSpy).toHaveBeenCalledTimes(1);

      // Switching to Home/Heaven enables the 4 perimeter halo corner rings in the same pass.
      ambient.setMood("bright", "bright", "home");
      arcs.length = 0;
      rafCallbacks.shift()!(100);
      // Four halo rings have radius >= 5px, distinct from sub-2px impasto specks.
      const haloArcs = arcs.filter((a) => a.r >= 4.5);
      expect(haloArcs).toHaveLength(4);

      // After painting, next tick waits on setTimeout again rather than polling rAF immediately.
      expect(rafSpy).toHaveBeenCalledTimes(1);
      ambient.destroy();
      vi.advanceTimersByTime(200);
      expect(rafSpy).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, "devicePixelRatio", {
        value: originalDpr,
        configurable: true,
      });
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});
