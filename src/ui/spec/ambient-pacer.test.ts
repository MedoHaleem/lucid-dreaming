// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pacer, { AMBIENT_GRID_MS, ambientStepMs, paceAnimation } from "./layers/ambient-pacer.layer";
import type { SpecLayerContext } from "./types";

function fakeAnimation(over: { duration?: number; iterations?: number; startTime?: number | null; name?: string; property?: string } = {}) {
  const timing = { duration: over.duration ?? 3000, iterations: over.iterations ?? Infinity };
  const updateTiming = vi.fn();
  const animation = {
    animationName: over.name,
    transitionProperty: over.property,
    startTime: over.startTime === undefined ? 1234 : over.startTime,
    effect: { getTiming: () => timing, updateTiming },
  };
  return { animation: animation as unknown as Animation, updateTiming };
}

function stubAnimations(element: Element, ...animations: Animation[]): void {
  Object.defineProperty(element, "getAnimations", { configurable: true, value: () => animations });
}

function fire(element: Element, type: string, props: Record<string, string>): void {
  const event = new Event(type, { bubbles: true });
  Object.assign(event, { pseudoElement: "", ...props });
  element.dispatchEvent(event);
}

const ctx = {} as SpecLayerContext;
const snapshot = {} as Parameters<NonNullable<typeof pacer.onSync>>[0];

describe("ambient-pacer layer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="stage"><i class="pulse"></i><div class="sky-wash"></div><b class="card"></b></div>';
    pacer.init?.(ctx);
  });

  afterEach(() => {
    pacer.destroy?.();
    vi.useRealTimers();
  });

  it("steps pulses at 10 or 20 frames per second on one shared grid", () => {
    expect(ambientStepMs(2400)).toBe(50);
    expect(ambientStepMs(2500)).toBe(100);
    expect(AMBIENT_GRID_MS % ambientStepMs(2400)).toBe(0);
    expect(AMBIENT_GRID_MS % ambientStepMs(9000)).toBe(0);

    const { animation, updateTiming } = fakeAnimation({ duration: 3000, startTime: 1234 });
    expect(paceAnimation(animation)).toBe(true);
    expect(updateTiming).toHaveBeenCalledWith({ easing: "steps(30)" });
    expect(animation.startTime).toBe(1200);
  });

  it("leaves unresolved start times and zero-length effects alone", () => {
    const pending = fakeAnimation({ startTime: null });
    expect(paceAnimation(pending.animation)).toBe(true);
    expect(pending.animation.startTime).toBeNull();
    const empty = fakeAnimation({ duration: 0 });
    expect(paceAnimation(empty.animation)).toBe(false);
    expect(empty.updateTiming).not.toHaveBeenCalled();
  });

  it("paces only the endless, slow animation named by the event", () => {
    const pulse = document.querySelector(".pulse")!;
    const loop = fakeAnimation({ name: "throb" });
    const other = fakeAnimation({ name: "other" });
    const once = fakeAnimation({ name: "throb", iterations: 1 });
    const jitter = fakeAnimation({ name: "throb", duration: 300 });
    stubAnimations(pulse, loop.animation, other.animation, once.animation, jitter.animation);
    fire(pulse, "animationstart", { animationName: "throb" });
    expect(loop.updateTiming).toHaveBeenCalledTimes(1);
    expect(other.updateTiming).not.toHaveBeenCalled();
    expect(once.updateTiming).not.toHaveBeenCalled();
    expect(jitter.updateTiming).not.toHaveBeenCalled();
  });

  it("steps full-stage fades but never a card's own glide", () => {
    const sky = document.querySelector(".sky-wash")!;
    const wash = fakeAnimation({ duration: 900, iterations: 1, property: "--sky-top" });
    stubAnimations(sky, wash.animation);
    fire(sky, "transitionrun", { propertyName: "--sky-top" });
    expect(wash.updateTiming).toHaveBeenCalledWith({ easing: "steps(9)" });

    const card = document.querySelector(".card")!;
    const glide = fakeAnimation({ duration: 690, iterations: 1, property: "transform" });
    stubAnimations(card, glide.animation);
    fire(card, "transitionrun", { propertyName: "transform" });
    expect(glide.updateTiming).not.toHaveBeenCalled();
  });

  it("marks the stage as acting from a sync until the board has settled", () => {
    const stage = document.getElementById("stage")!;
    pacer.onSync?.(snapshot, ctx);
    expect(stage.classList.contains("is-acting")).toBe(true);
    vi.advanceTimersByTime(1500);
    pacer.onSync?.(snapshot, ctx);
    vi.advanceTimersByTime(1500);
    expect(stage.classList.contains("is-acting")).toBe(true);
    vi.advanceTimersByTime(100);
    expect(stage.classList.contains("is-acting")).toBe(false);

    pacer.onSync?.(snapshot, ctx);
    pacer.onReset?.(ctx);
    expect(stage.classList.contains("is-acting")).toBe(false);
  });

  it("stops listening once destroyed", () => {
    pacer.destroy?.();
    const pulse = document.querySelector(".pulse")!;
    const loop = fakeAnimation({ name: "throb" });
    stubAnimations(pulse, loop.animation);
    fire(pulse, "animationstart", { animationName: "throb" });
    expect(loop.updateTiming).not.toHaveBeenCalled();
  });
});
