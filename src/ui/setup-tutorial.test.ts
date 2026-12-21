// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LAST_RANKS_KEY,
  SetupScreen,
  TUTORIAL_COMPLETED_KEY,
  isTutorialCompleted,
  loadLastRanks,
} from "./setup";

/**
 * Node 25 / happy-dom can expose an unusable built-in localStorage; the repo's
 * pacing tests replace it with this tiny in-memory Storage alike.
 */
const store = new Map<string, string>();
const memoryStorage = {
  getItem: (key: string): string | null => store.get(key) ?? null,
  setItem: (key: string, value: string): void => void store.set(key, String(value)),
  removeItem: (key: string): void => void store.delete(key),
  clear: (): void => store.clear(),
  key: (index: number): string | null => Array.from(store.keys())[index] ?? null,
  get length(): number {
    return store.size;
  },
};
function installStorage(): void {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: memoryStorage });
  try {
    Object.defineProperty(window, "localStorage", { configurable: true, value: memoryStorage });
  } catch {
    // window may be the same object as globalThis
  }
}

interface Mounted {
  screen: SetupScreen;
  root: HTMLElement;
  onStart: ReturnType<typeof vi.fn>;
  onTutorial: ReturnType<typeof vi.fn>;
  sound: ReturnType<typeof vi.fn>;
}

function mount(withTutorial = true): Mounted {
  document.body.innerHTML = '<main id="app"></main>';
  const root = document.getElementById("app") as HTMLElement;
  const onStart = vi.fn();
  const onTutorial = vi.fn();
  const sound = vi.fn();
  const screen = new SetupScreen(
    root,
    onStart as unknown as (ranks: unknown) => void,
    sound,
    withTutorial ? (onTutorial as unknown as () => void) : undefined,
  );
  screen.showIntro();
  return { screen, root, onStart, onTutorial, sound };
}

function tutorialButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('[data-action="tutorial"]');
}

function startButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('[data-action="begin"]');
}

function sameDreamerButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('[data-action="same-dreamer"]');
}

beforeEach(() => {
  installStorage();
  store.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  document.body.innerHTML = "";
  store.clear();
  vi.restoreAllMocks();
});

describe("SetupScreen — title mode buttons", () => {
  it("renders New Dreamer (primary, data-action=begin), Same Dreamer, and Guided Tutorial in the intro actions row", () => {
    mount();
    const start = startButton();
    const same = sameDreamerButton();
    const tutorial = tutorialButton();
    expect(start).not.toBeNull();
    expect(same).not.toBeNull();
    expect(tutorial).not.toBeNull();
    expect(start?.textContent).toBe("New Dreamer");
    expect(start?.classList.contains("go")).toBe(true);
    expect(same?.textContent).toBe("Same Dreamer");
    expect(same?.disabled).toBe(true);
    expect(tutorial?.textContent).toContain("Guided Tutorial");
    const row = start?.parentElement;
    expect(row?.classList.contains("setup-actions--modes")).toBe(true);
    expect(row).toBe(same?.parentElement);
    expect(row).toBe(tutorial?.parentElement);
    expect(row?.querySelectorAll("button")).toHaveLength(3);
  });

  it("enables Same Dreamer after a ranking is saved and reuses the exact last game ranks", () => {
    const { screen, onStart, sound } = mount();
    expect(sameDreamerButton()?.disabled).toBe(true);

    // Complete a New Dreamer ranking with distinct bright/dark orders.
    startButton()?.click();
    for (let index = 0; index < 10; index += 1) {
      document.querySelector<HTMLButtonElement>(`[data-rank-index="${index}"]`)?.click();
    }
    document.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();
    for (let index = 9; index >= 0; index -= 1) {
      document.querySelector<HTMLButtonElement>(`[data-rank-index="${index}"]`)?.click();
    }
    document.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();

    const expected = {
      bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      dark: [10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
    };
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith(expected);
    expect(loadLastRanks()).toEqual(expected);

    // Returning home enables Same Dreamer and starts immediately with those ranks.
    onStart.mockClear();
    sound.mockClear();
    screen.showIntro();
    expect(sameDreamerButton()?.disabled).toBe(false);
    // Expansion ranks are never saved, so the copy names the base game.
    expect(sameDreamerButton()?.title).toContain("last base dream");
    expect(document.querySelector(".setup-note")?.textContent).toContain(
      "reuse the values from your last base dream",
    );
    sameDreamerButton()?.click();
    expect(sound).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith(expected);
    expect(document.querySelector(".setup-rank")).toBeNull();
  });

  it("keeps Same Dreamer disabled when saved memory ranks are corrupted", () => {
    localStorage.setItem(LAST_RANKS_KEY, '{"bright":[1,1,3],"dark":[]}');
    mount();
    expect(sameDreamerButton()?.disabled).toBe(true);
    expect(loadLastRanks()).toBeNull();
  });

  it("shows the First Time? badge until ld_tutorial_completed is '1', then hides only the badge", () => {
    const { screen } = mount();
    expect(tutorialButton()?.querySelector(".tut-badge")?.textContent).toBe("First Time?");
    expect(isTutorialCompleted(document.getElementById("app")!)).toBe(false);

    localStorage.setItem(TUTORIAL_COMPLETED_KEY, "1");
    // showIntro() must re-read localStorage each time.
    screen.showIntro();
    expect(tutorialButton()).not.toBeNull();
    expect(tutorialButton()?.querySelector(".tut-badge")).toBeNull();
    expect(tutorialButton()?.textContent).toBe("Guided Tutorial");

    // A returning completion value is not exactly "1": the badge comes back.
    localStorage.setItem(TUTORIAL_COMPLETED_KEY, "true");
    screen.showIntro();
    expect(tutorialButton()?.querySelector(".tut-badge")).not.toBeNull();
  });

  it("keeps the tutorial button and badge when localStorage throws (private mode safe)", () => {
    const { root } = mount();
    vi.spyOn(memoryStorage, "getItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });
    const screen = new SetupScreen(root, vi.fn(), vi.fn(), vi.fn());
    expect(() => screen.showIntro()).not.toThrow();
    expect(tutorialButton()).not.toBeNull();
    expect(tutorialButton()?.querySelector(".tut-badge")).not.toBeNull();
  });

  it("calls onTutorial and the click sound when Guided Tutorial is clicked, without starting the standard flow", () => {
    const { onTutorial, onStart, sound } = mount();
    tutorialButton()?.click();
    expect(onTutorial).toHaveBeenCalledTimes(1);
    expect(sound).toHaveBeenCalledTimes(1);
    expect(onStart).not.toHaveBeenCalled();
    // Still on the title screen; no ranking flow started.
    expect(document.querySelector(".setup-rank")).toBeNull();
    expect(tutorialButton()).not.toBeNull();
  });

  it("still works with the original three-argument constructor (optional onTutorial)", () => {
    const { onTutorial } = mount(false);
    expect(() => tutorialButton()?.click()).not.toThrow();
    expect(onTutorial).not.toHaveBeenCalled();
    expect(startButton()).not.toBeNull();
  });
});

describe("SetupScreen — standard flow reuse", () => {
  it("Start Dream and startStandardFlow() both open the bright ranking screen", () => {
    const { screen, onStart } = mount();
    startButton()?.click();
    expect(document.querySelector("#app h2")?.textContent).toBe("Your bright memories");
    expect(document.querySelectorAll(".rk")).toHaveLength(10);
    expect(onStart).not.toHaveBeenCalled();

    // Public method starts the same standard flow directly (ticket 04 end CTA).
    document.body.innerHTML = '<main id="app"></main>';
    const root = document.getElementById("app") as HTMLElement;
    const second = new SetupScreen(root, onStart as unknown as (ranks: unknown) => void, vi.fn(), vi.fn());
    second.showIntro();
    second.startStandardFlow();
    expect(document.querySelector("#app h2")?.textContent).toBe("Your bright memories");
    expect(document.querySelectorAll(".rk")).toHaveLength(10);
    expect(screen).not.toBe(second);

    // The complete standard flow still reaches onStart with ranked values.
    for (let round = 0; round < 2; round += 1) {
      for (let index = 0; index < 10; index += 1) {
        document.querySelector<HTMLButtonElement>(`[data-rank-index="${index}"]`)?.click();
      }
      document.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();
    }
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith({
      bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      dark: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    });
  });
});
