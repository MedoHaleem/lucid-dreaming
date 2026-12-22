// @vitest-environment happy-dom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContestResult, DreamSnapshot } from "../../game/types";
import { createHarness } from "../../test/helpers";
import type { DreamAudio } from "../audio";
import contestScaleLayer, {
  CONTEST_LEAD_FLIP_MS,
  contestBalanceFor,
  contestBalanceLabel,
} from "./layers/contest-scale.layer";
import type { SpecLayerContext } from "./types";

const CSS = readFileSync(resolve(process.cwd(), "src/styles/spec-balance.css"), "utf8");

function mountDom(): void {
  document.body.innerHTML =
    '<div id="app-root"><div id="wrap"><div id="stage"><div id="fx-layer"></div></div>' +
    '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div></div></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

function contest(
  title: string,
  brightLabel: string,
  darkLabel: string,
  brightCount: number,
  darkCount: number,
): ContestResult {
  const bonus =
    brightCount > darkCount ? "Bright +5" : darkCount > brightCount ? "Dark +5" : "Tie, no bonus";
  return {
    title,
    brightLabel,
    darkLabel,
    brightCount,
    darkCount,
    bonusLine: `${title}: ${brightCount} ${brightLabel}, ${darkCount} ${darkLabel}. ${bonus}`,
  };
}

const CONTEST_META = [
  ["Allies and enemies", "allies", "enemies"],
  ["Memories", "bright memories", "dark memories"],
  ["Places", "bright places", "dark places"],
] as const;

type Counts = [number, number][];

function makeSnapshot(
  counts: Counts = [
    [2, 1],
    [1, 2],
    [1, 1],
  ],
  bright = 12,
  dark = 8,
): DreamSnapshot {
  const snapshot = structuredClone(createHarness({ seed: 20261217 }).dream.snapshot);
  const contests = CONTEST_META.map(([title, brightLabel, darkLabel], index) =>
    contest(title, brightLabel, darkLabel, counts[index]![0], counts[index]![1]),
  );
  snapshot.score = {
    bright,
    dark,
    title:
      bright > dark ? "You wake at peace" : dark > bright ? "You wake troubled" : "You wake unsure",
    contests,
    bonusLines: contests.map((entry) => entry.bonusLine),
  };
  return snapshot;
}

interface Fixture {
  ctx: SpecLayerContext;
  sync(snapshot: DreamSnapshot, fast?: boolean): void;
  reset(): void;
}

function mountLayer(initial: DreamSnapshot, fast = false): Fixture {
  mountDom();
  let current = initial;
  let isFast = fast;
  const ctx: SpecLayerContext = {
    board: {
      selectionTitle: null,
      selectionIds: null,
      elementFor: () => undefined,
    } as unknown as SpecLayerContext["board"],
    audio: {} as unknown as DreamAudio,
    getSnapshot: () => current,
    getFast: () => isFast,
    root: document.getElementById("wrap") as HTMLElement,
  };
  const sync = (snapshot: DreamSnapshot, fastOverride?: boolean): void => {
    current = snapshot;
    if (fastOverride !== undefined) isFast = fastOverride;
    contestScaleLayer.onSync?.(snapshot, ctx);
  };
  const reset = (): void => {
    contestScaleLayer.onReset?.(ctx);
  };
  contestScaleLayer.init?.(ctx);
  contestScaleLayer.onReset?.(ctx);
  sync(initial, fast);
  return { ctx, sync, reset };
}

function bar(): HTMLElement {
  const element = document.getElementById("contest-scale-bar");
  if (!element) throw new Error("No contest scale bar");
  return element;
}

function hit(): HTMLElement {
  const element = document.getElementById("contest-scale-hit");
  if (!element) throw new Error("No contest scale touch wrapper");
  return element;
}

function needle(): HTMLElement {
  const element = document.getElementById("contest-needle");
  if (!element) throw new Error("No contest needle");
  return element;
}

function pill(id: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(`.contest-pill[data-contest="${id}"]`);
  if (!element) throw new Error(`No contest pill ${id}`);
  return element;
}

function fire(type: string, target: EventTarget, relatedTarget?: EventTarget): void {
  const event = new Event(type, { bubbles: true });
  if (relatedTarget) Object.defineProperty(event, "relatedTarget", { value: relatedTarget });
  target.dispatchEvent(event);
}

beforeEach(() => {
  mountDom();
});

afterEach(() => {
  contestScaleLayer.destroy?.();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("contest balance rail and 44px touch wrapper", () => {
  it("mounts #contest-scale-hit as the first child, wraps the bar, and survives reset with one clean copy", () => {
    const fixture = mountLayer(makeSnapshot());
    const wrap = document.getElementById("wrap") as HTMLElement;
    const stage = document.getElementById("stage") as HTMLElement;
    const wrapper = hit();
    const barEl = bar();

    expect(wrap.firstElementChild).toBe(wrapper);
    expect(wrapper.nextElementSibling).toBe(stage);
    expect(barEl.parentElement).toBe(wrapper);
    expect(wrapper.querySelectorAll("#contest-scale-bar")).toHaveLength(1);
    expect(wrapper.querySelectorAll(".contest-pill")).toHaveLength(3);
    expect(wrapper.querySelector("#contest-scale-drawer")?.parentElement).toBe(barEl);

    // The wrapper's listeners cover its padding: tapping the 44px hit area opens
    // the drawer even when the event target is the wrapper rather than the bar.
    fire("pointerover", wrapper);
    expect(barEl.classList.contains("is-open")).toBe(true);
    fire("pointerout", wrapper);
    expect(barEl.classList.contains("is-open")).toBe(false);

    fixture.reset();
    fixture.sync(makeSnapshot());
    expect(document.querySelectorAll("#contest-scale-hit")).toHaveLength(1);
    expect(document.querySelectorAll("#contest-scale-bar")).toHaveLength(1);
    expect(wrap.firstElementChild).toBe(hit());
    expect(hit().querySelector("#contest-scale-bar")).toBe(bar());

    contestScaleLayer.destroy?.();
    expect(document.getElementById("contest-scale-hit")).toBeNull();
    expect(document.getElementById("contest-scale-bar")).toBeNull();
  });

  it("maps the balance to 8%..92% with a slight lean, sets the legend, and skips the first-paint sweep", () => {
    const fixture = mountLayer(makeSnapshot(undefined, 12, 8));
    const barEl = bar();
    const thumb = needle();

    expect(contestBalanceFor(12, 8)).toMatchObject({
      side: "bright",
      percent: 41.6,
      tiltDeg: -1.6,
    });
    expect(contestBalanceFor(10, 0)).toMatchObject({ side: "bright", percent: 8, tiltDeg: -8 });
    expect(contestBalanceFor(0, 10)).toMatchObject({ side: "dark", percent: 92, tiltDeg: 8 });
    expect(contestBalanceFor(0, 0)).toMatchObject({ side: "tie", percent: 50, tiltDeg: 0 });
    // Spring overshoot must never clip past the 8%..92% rail.
    expect(contestBalanceFor(500, 0).percent).toBe(8);
    expect(contestBalanceFor(0, 500).percent).toBe(92);

    // First paint: placed without the live transition class (no long sweep).
    expect(barEl.classList.contains("is-needle-live")).toBe(false);
    expect(thumb.style.getPropertyValue("--contest-needle-pos")).toBe("41.6%");
    expect(thumb.style.getPropertyValue("--contest-needle-x")).toBe("41.6cqi");
    expect(thumb.style.getPropertyValue("--contest-needle-tilt")).toBe("-1.6deg");
    expect(thumb.dataset.side).toBe("bright");
    expect(thumb.classList.contains("is-settled")).toBe(false);

    // Sun/crescent icons and an accessible legend live in the rail.
    expect(barEl.querySelectorAll(".contest-balance__icon--sun")).toHaveLength(1);
    expect(barEl.querySelectorAll(".contest-balance__icon--moon")).toHaveLength(1);
    expect(barEl.querySelectorAll(".contest-balance__needle-sun")).toHaveLength(1);
    expect(barEl.querySelectorAll(".contest-balance__needle-moon")).toHaveLength(1);
    const rail = barEl.querySelector<HTMLElement>(".contest-balance")!;
    // Low percentages are the Bright end, so the sun has to stand first.
    expect(rail.firstElementChild?.classList.contains("contest-balance__icon--sun")).toBe(true);
    expect(rail.lastElementChild?.classList.contains("contest-balance__icon--moon")).toBe(true);
    expect(rail.getAttribute("role")).toBe("img");
    expect(rail.getAttribute("aria-label")).toBe("Balance: Bright 12, Dark 8 — Bright leads by 4");
    expect(contestBalanceLabel(12, 8)).toBe("Balance: Bright 12, Dark 8 — Bright leads by 4");
    expect(contestBalanceLabel(8, 8)).toBe("Balance: Bright 8, Dark 8 — tied");

    // A later score change springs the needle with the scale spring.
    fixture.sync(makeSnapshot(undefined, 20, 2));
    expect(barEl.classList.contains("is-needle-live")).toBe(true);
    expect(needle().style.getPropertyValue("--contest-needle-pos")).toBe("15.6%");
    expect(needle().style.getPropertyValue("--contest-needle-tilt")).toBe("-6.5deg");
    expect(needle().dataset.side).toBe("bright");
    expect(rail.getAttribute("aria-label")).toBe("Balance: Bright 20, Dark 2 — Bright leads by 18");

    // Sequence settles on the Dark side with identical clamping.
    fixture.sync(makeSnapshot(undefined, 3, 19));
    expect(needle().style.getPropertyValue("--contest-needle-pos")).toBe("80.5%");
    expect(needle().dataset.side).toBe("dark");

    // Reset clears the live class and settled state so a new dream paints
    // straight to its opening balance instead of sweeping from the old one.
    needle().classList.add("is-settled");
    fixture.reset();
    fixture.sync(makeSnapshot(undefined, 5, 5));
    expect(barEl.classList.contains("is-needle-live")).toBe(false);
    expect(needle().classList.contains("is-settled")).toBe(false);
    expect(needle().style.getPropertyValue("--contest-needle-pos")).toBe("50%");
    expect(needle().dataset.side).toBe("tie");
  });

  it("exposes a reduced-motion data attribute for the rail", () => {
    const original = window.matchMedia;
    const media = vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion: reduce"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    Object.defineProperty(window, "matchMedia", { value: media, configurable: true });
    try {
      mountLayer(makeSnapshot(undefined, 12, 8));
      expect(bar().dataset.needleMotion).toBe("reduced");
    } finally {
      Object.defineProperty(window, "matchMedia", {
        value: original,
        configurable: true,
      });
    }
    contestScaleLayer.destroy?.();
  });
});

describe("contest +5 lead flips", () => {
  it("marks only Bright↔Dark lead flips, fires a tier-2 impact, and clears the transient class", async () => {
    vi.useFakeTimers();
    const initial = makeSnapshot(
      [
        [2, 1],
        [1, 2],
        [1, 1],
      ],
      12,
      8,
    );
    const fixture = mountLayer(initial);
    const stage = document.getElementById("stage") as HTMLElement;
    expect(document.querySelectorAll(".is-lead-flip")).toHaveLength(0);
    expect(stage.dataset.impactTier).toBeUndefined();

    // Companions: Bright → Dark. Memories: Dark → Bright. Places: Tie → Bright
    // (not a Bright↔Dark flip, so it must stay quiet).
    const flipped = makeSnapshot(
      [
        [1, 3],
        [3, 1],
        [2, 0],
      ],
      15,
      9,
    );
    fixture.sync(flipped);
    const companions = pill("companions");
    const memories = pill("memories");
    const places = pill("places");

    expect(companions.dataset.lead).toBe("dark");
    expect(companions.classList.contains("is-lead-flip")).toBe(true);
    expect(memories.dataset.lead).toBe("bright");
    expect(memories.classList.contains("is-lead-flip")).toBe(true);
    expect(places.dataset.lead).toBe("bright");
    expect(places.classList.contains("is-lead-flip")).toBe(false);

    // Medium impact: stage tier 2 + local hit-stop on the flipped pill.
    expect(stage.dataset.impactTier).toBe("2");
    expect(stage.classList.contains("fx-impact")).toBe(true);
    expect(companions.classList.contains("fx-hitstop")).toBe(true);

    // Re-syncing the identical snapshot must not retrigger the flip or impact.
    fixture.sync(flipped);
    expect(companions.classList.contains("is-lead-flip")).toBe(true);
    expect(stage.dataset.impactTier).toBe("2");

    await vi.advanceTimersByTimeAsync(CONTEST_LEAD_FLIP_MS);
    expect(companions.classList.contains("is-lead-flip")).toBe(false);
    expect(memories.classList.contains("is-lead-flip")).toBe(false);
    expect(places.classList.contains("is-lead-flip")).toBe(false);
    expect(stage.dataset.impactTier).toBeUndefined();
    expect(stage.classList.contains("fx-impact")).toBe(false);
  });

  it("never triggers on the first snapshot or immediately after a reset", () => {
    vi.useFakeTimers();
    const fixture = mountLayer(
      makeSnapshot(
        [
          [2, 1],
          [1, 2],
          [1, 1],
        ],
        12,
        8,
      ),
    );
    const stage = document.getElementById("stage") as HTMLElement;
    expect(document.querySelectorAll(".is-lead-flip")).toHaveLength(0);
    expect(stage.dataset.impactTier).toBeUndefined();

    // A reset forgets the previous snapshot: even an opposite lead is initial.
    fixture.reset();
    fixture.sync(
      makeSnapshot(
        [
          [1, 3],
          [3, 1],
          [1, 1],
        ],
        10,
        10,
      ),
    );
    expect(document.querySelectorAll(".is-lead-flip")).toHaveLength(0);
    expect(stage.dataset.impactTier).toBeUndefined();
  });

  it("keeps the transient pill highlight but skips the impact in ?fast mode", async () => {
    vi.useFakeTimers();
    const fixture = mountLayer(
      makeSnapshot(
        [
          [2, 1],
          [1, 2],
          [1, 1],
        ],
        12,
        8,
      ),
      true,
    );
    const stage = document.getElementById("stage") as HTMLElement;
    fixture.sync(
      makeSnapshot(
        [
          [1, 3],
          [3, 1],
          [1, 1],
        ],
        12,
        10,
      ),
    );
    const companions = pill("companions");
    expect(companions.classList.contains("is-lead-flip")).toBe(true);
    expect(stage.dataset.impactTier).toBeUndefined();
    expect(stage.classList.contains("fx-impact")).toBe(false);
    await vi.advanceTimersByTimeAsync(CONTEST_LEAD_FLIP_MS);
    expect(companions.classList.contains("is-lead-flip")).toBe(false);
  });
});

describe("spec-balance.css contract", () => {
  it("defines the 44px hit wrapper, needle spring, reduced-motion path and anchor positioning", () => {
    expect(CSS).toContain("#contest-scale-hit");
    expect(CSS).toMatch(/#contest-scale-hit\s*\{[^}]*display:\s*flex/s);
    expect(CSS).toMatch(/#contest-scale-hit\s*\{[^}]*align-items:\s*center/s);
    expect(CSS).toMatch(/#contest-scale-hit\s*\{[^}]*min-height:\s*44px/s);
    expect(CSS).toMatch(/#contest-scale-hit\s*\{[^}]*padding-block:\s*19px/s);
    expect(CSS).toMatch(/#contest-scale-hit\s*\{[^}]*margin-block:\s*-19px/s);

    expect(CSS).toContain("#contest-needle");
    expect(CSS).toMatch(/#contest-needle\s*\{[^}]*width:\s*14px/s);
    expect(CSS).toMatch(/#contest-needle\s*\{[^}]*height:\s*14px/s);
    expect(CSS).toMatch(/#contest-needle\s*\{[^}]*left:\s*var\(--contest-needle-pos/s);
    expect(CSS).toMatch(/#contest-needle\s*\{[^}]*rotate:\s*var\(--contest-needle-tilt/s);
    expect(CSS).toContain(".contest-balance__needle-sun");
    expect(CSS).toContain(".contest-balance__needle-moon");
    expect(CSS).toContain(
      "left 1410ms var(--spring-scale), translate 1410ms var(--spring-scale), rotate 1410ms var(--spring-scale)",
    );
    // Container units let the thumb travel on `translate` alone: no layout, no repaint.
    expect(CSS).toMatch(/\.contest-balance__track\s*\{[^}]*container-type:\s*inline-size/s);
    expect(CSS).toMatch(/#contest-needle\s*\{[^}]*translate:\s*var\(--contest-needle-x/s);
    expect(CSS).toContain("prefers-reduced-motion: no-preference");
    expect(CSS).toContain("prefers-reduced-motion: reduce");
    expect(CSS).toContain("left 150ms ease, translate 150ms ease, rotate 150ms ease");
    expect(CSS).toContain("#contest-needle.is-settled");
    expect(CSS).toContain(".contest-pill.is-lead-flip");

    expect(CSS).toContain("@supports (anchor-name: --a)");
    expect(CSS).toContain("anchor-name: --contest-bar");
    expect(CSS).toContain("position-anchor: --contest-bar");
    expect(CSS).toContain("position-area: block-end center");
    expect(CSS).toContain("position-try-fallbacks: flip-block");

    // Painted night only: this sheet never introduces flat black.
    expect(CSS).not.toMatch(/#000(?:000)?\b/i);
    expect(CSS).not.toMatch(/rgba?\(\s*0\s*,\s*0\s*,\s*0/);
  });
});
