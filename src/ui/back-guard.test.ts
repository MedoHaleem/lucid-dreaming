// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackGuard } from "./back-guard";

describe("the browser's Back button", () => {
  let guard: BackGuard;
  let steps: number;
  let entries: unknown[];
  const onBack = vi.fn(() => (steps -= 1) >= 0);
  const popped = (): void => void window.dispatchEvent(new PopStateEvent("popstate", { state: entries.at(-1) as object }));
  /** A small browser: Back takes one entry away. */
  const back = (): void => {
    entries.pop();
    popped();
  };
  const click = (): void => void window.dispatchEvent(new Event("pointerup"));

  beforeEach(() => {
    steps = 9;
    entries = ["another site", null];
    onBack.mockClear();
    vi.stubGlobal("history", {
      get state() {
        return entries.at(-1);
      },
      pushState: (state: unknown) => void entries.push(state),
      go: (by: number) => {
        entries.splice(by);
        queueMicrotask(popped);
      },
    });
    guard = new BackGuard(onBack);
  });

  afterEach(() => {
    guard.dispose();
    vi.unstubAllGlobals();
  });

  it("goes one step back in the game each time, several times in a row", () => {
    guard.hold();
    for (let i = 0; i < 5; i++) click();
    expect(entries, "a few steps are enough").toHaveLength(5);
    back();
    back();
    expect(onBack).toHaveBeenCalledTimes(2);
    expect(entries).toHaveLength(3);
  });

  it("adds an entry only while the player clicks or types, or browsers skip it", () => {
    click();
    expect(entries).toHaveLength(2);
    guard.hold();
    back();
    expect(entries).toHaveLength(2);
    window.dispatchEvent(new Event("keydown"));
    expect(entries).toHaveLength(3);
  });

  it("gives everything back at the title, without going back in the game", async () => {
    guard.hold();
    click();
    guard.release();
    guard.release();
    await Promise.resolve();
    expect(entries).toEqual(["another site", null]);
    expect(onBack).not.toHaveBeenCalled();
    click();
    expect(entries).toHaveLength(2);
  });

  it("leaves the rest behind when the last step goes back to the title", async () => {
    guard.hold();
    click();
    click();
    steps = 0;
    back();
    await Promise.resolve();
    expect(entries).toEqual(["another site", null]);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("does not take Forward for Back", () => {
    guard.hold();
    back();
    entries.push({ lucidDreaming: 1 });
    popped();
    expect(onBack).toHaveBeenCalledTimes(1);
    back();
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it("does without where the history is off limits", () => {
    vi.spyOn(history, "pushState").mockImplementation(() => {
      throw new Error("denied");
    });
    guard.hold();
    back();
    expect(onBack).not.toHaveBeenCalled();
  });
});
