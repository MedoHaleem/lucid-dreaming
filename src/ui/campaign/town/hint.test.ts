import { describe, expect, it } from "vitest";
import { createHint } from "./hint";

/** Runs the hint for some seconds at 60 frames a second and answers whether it shows at the end. */
const run = (hint: ReturnType<typeof createHint>, seconds: number, speed = 0, free = true): boolean => {
  let shown = false;
  for (let i = 0; i < seconds * 60; i++) shown = hint(speed / 60, 1 / 60, free);
  return shown;
};

describe("the hint about walking", () => {
  it("stays until the player has walked a few metres", () => {
    const hint = createHint();
    expect(run(hint, 60)).toBe(true);
    expect(run(hint, 1, 1.9)).toBe(true);
    expect(run(hint, 1, 1.9)).toBe(false);
  });

  it("comes back for a player who stands about, and goes as they walk on", () => {
    const hint = createHint();
    run(hint, 3, 1.9);
    expect(run(hint, 19)).toBe(false);
    expect(run(hint, 2)).toBe(true);
    expect(run(hint, 30)).toBe(true);
    expect(run(hint, 0.5, 1.9)).toBe(false);
    expect(run(hint, 19)).toBe(false);
    expect(run(hint, 2)).toBe(true);
  });

  it("does not count the time spent talking", () => {
    const hint = createHint();
    run(hint, 3, 1.9);
    expect(run(hint, 60, 0, false)).toBe(false);
    expect(run(hint, 19)).toBe(false);
    expect(run(hint, 2)).toBe(true);
  });
});
