// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
  getPacingRate,
  initPacing,
  resetPacingForTests,
  scaledDuration,
  setPacingRate,
} from "./pacing";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  },
});

describe("presentation pacing", () => {
  beforeEach(() => {
    store.clear();
    resetPacingForTests();
  });

  it("defaults to 1× and leaves presentation beats untouched", () => {
    expect(initPacing()).toBe(1);
    expect(scaledDuration(420)).toBe(420);
  });

  it("halves dramatic waits at 2× without ever producing a zero/eased-out beat", () => {
    setPacingRate(2);
    expect(getPacingRate()).toBe(2);
    expect(scaledDuration(420)).toBe(210);
    expect(scaledDuration(3)).toBe(2);
    expect(scaledDuration(1)).toBe(1);
    expect(scaledDuration(0)).toBe(0);
    expect(scaledDuration(Number.NaN)).toBe(0);
    expect(document.documentElement.dataset.pace).toBe("2");
  });

  it("persists the chosen pace and restores it on the next init", () => {
    setPacingRate(2);
    resetPacingForTests();
    expect(getPacingRate()).toBe(1);
    expect(initPacing()).toBe(2);
    expect(document.documentElement.dataset.pace).toBe("2");
    setPacingRate(1);
    expect(initPacing()).toBe(1);
  });

  it("ignores corrupt persisted values", () => {
    store.set("lucid-dreaming.pace", "99");
    expect(initPacing()).toBe(1);
  });
});
