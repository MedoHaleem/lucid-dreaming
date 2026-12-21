// @vitest-environment happy-dom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  enemyCardId,
  locationCardId,
  type ContestResult,
  type DreamSnapshot,
  type ScoreView,
} from "../../game/types";
import { Dream } from "../../game/dream";
import { HeadlessHost } from "../../game/headless-host";
import { createRandom } from "../../game/random";
import { createHarness, takeFirst, type Harness } from "../../test/helpers";
import { App } from "../app";
import type { DreamAudio } from "../audio";
import { Board } from "../board";
import { showEnd } from "../dialogs";
import { resetPacingForTests, setPacingRate } from "../pacing";
import { SetupScreen } from "../setup";
import ritualsLayer, { weightTierFor } from "./layers/rituals.layer";
import type { SpecLayerContext } from "./types";
import {
  clearWakingCeremony,
  contestDelta,
  playWakingCeremony,
  WAKING_CEREMONY_MS,
  WAKING_CONTEST_STEP_MS,
  WAKING_FAST_CEREMONY_MS,
  WAKING_FAST_HOLD_MS,
  WAKING_FAST_STEP_MS,
  WAKING_GLITCH_MS,
  WAKING_HOLD_MS,
  WAKING_MEMORY_STEP_MS,
  WAKING_REDUCED_CEREMONY_MAX_MS,
  WAKING_REDUCED_CONTEST_STEP_MS,
  WAKING_REDUCED_HOLD_MS,
  WAKING_REDUCED_MEMORY_STEP_MS,
  WAKING_STEP_MS,
  wakingCeremonyMs,
  wakingMemoryEntries,
  wakingPoseFor,
  wakingTiming,
  type WakingMemoryEntry,
} from "./waking-ceremony";

const CSS_PATH = resolve(process.cwd(), "src/styles/spec-rituals.css");
const CSS = readFileSync(CSS_PATH, "utf8");
const BASE_CSS = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

const DEFAULT_CONTESTS: ContestResult[] = [
  {
    title: "Allies and enemies",
    brightLabel: "allies",
    darkLabel: "enemies",
    brightCount: 2,
    darkCount: 1,
    bonusLine: "Allies and enemies: 2 allies, 1 enemies. Bright +5",
  },
  {
    title: "Memories",
    brightLabel: "bright memories",
    darkLabel: "dark memories",
    brightCount: 1,
    darkCount: 2,
    bonusLine: "Memories: 1 bright memories, 2 dark memories. Dark +5",
  },
  {
    title: "Places",
    brightLabel: "bright places",
    darkLabel: "dark places",
    brightCount: 1,
    darkCount: 1,
    bonusLine: "Places: 1 bright places, 1 dark places. Tie, no bonus",
  },
];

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

interface EndingOptions {
  bright?: number;
  dark?: number;
  title?: string;
  why?: string;
  contests?: ContestResult[];
  /** Card ids placed in `zones.memory`, in left-to-right tally order. */
  memory?: string[];
}

function endingSnapshot(options: EndingOptions = {}): DreamSnapshot {
  const { dream } = createHarness({ seed: 20261217 });
  const snapshot = structuredClone(dream.snapshot);
  const contests = options.contests ?? DEFAULT_CONTESTS;
  const bright = options.bright ?? 14;
  const dark = options.dark ?? 17;
  const title =
    options.title ??
    (bright > dark ? "You wake at peace" : dark > bright ? "You wake troubled" : "You wake unsure");
  const score: ScoreView = {
    bright,
    dark,
    title,
    contests,
    bonusLines: contests.map((entry) => entry.bonusLine),
  };
  snapshot.score = score;
  snapshot.outcome = { why: options.why ?? "The visions have run out.", title };
  if (options.memory) snapshot.zones.memory = [...options.memory];
  return snapshot;
}

/** Memory fixture whose score totals are the real memory values + contest bonuses. */
const MEMORY_IDS = ["bmem:7", "dmem:7", "ally:mom", "enemy:boss"];

interface MemoryEnding {
  snapshot: DreamSnapshot;
  entries: WakingMemoryEntry[];
  bright: number;
  dark: number;
}

function memoryEnding(
  memory: readonly string[] = MEMORY_IDS,
  contests: readonly ContestResult[] = DEFAULT_CONTESTS,
): MemoryEnding {
  const { dream } = createHarness({ seed: 20261217 });
  const snapshot = structuredClone(dream.snapshot);
  snapshot.zones.memory = [...memory];
  const entries = wakingMemoryEntries(snapshot);
  let bright = 0;
  let dark = 0;
  for (const entry of entries) {
    if (entry.side === "bright") bright += entry.value;
    else if (entry.side === "dark") dark += entry.value;
  }
  const contestList = contests.map((entry) => ({ ...entry }));
  for (const contest of contestList) {
    if (contest.brightCount > contest.darkCount) bright += 5;
    else if (contest.darkCount > contest.brightCount) dark += 5;
  }
  const title =
    bright > dark ? "You wake at peace" : dark > bright ? "You wake troubled" : "You wake unsure";
  snapshot.score = {
    bright,
    dark,
    title,
    contests: contestList,
    bonusLines: contestList.map((entry) => entry.bonusLine),
  };
  snapshot.outcome = { why: "The visions have run out.", title };
  return { snapshot, entries, bright, dark };
}

function memoryTotals(entries: readonly WakingMemoryEntry[], upto: number): {
  bright: number;
  dark: number;
} {
  let bright = 0;
  let dark = 0;
  for (let index = 0; index < upto && index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (entry.side === "bright") bright += entry.value;
    else if (entry.side === "dark") dark += entry.value;
  }
  return { bright, dark };
}

/** Renders inert `.card[data-card-id]` targets for the ceremony's board pulse. */
function mountMemoryCards(ids: readonly string[]): Map<string, HTMLElement> {
  const stage = document.getElementById("stage");
  const cards = new Map<string, HTMLElement>();
  if (!stage) throw new Error("No #stage");
  ids.forEach((id, index) => {
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.cardId = id;
    card.getBoundingClientRect = () =>
      ({
        x: 20 + index * 90,
        y: 40,
        left: 20 + index * 90,
        top: 40,
        right: 100 + index * 90,
        bottom: 160,
        width: 80,
        height: 120,
        toJSON: () => ({}),
      }) as DOMRect;
    stage.appendChild(card);
    cards.set(id, card);
  });
  return cards;
}

function mountShell(options: { appRoot?: boolean; fullApp?: boolean } = {}): void {
  const { appRoot = true, fullApp = false } = options;
  const controls = fullApp
    ? '<div class="row" id="ctl" role="group" aria-label="Turn controls">' +
      '<button class="go" id="bEnd">End turn</button>' +
      '<button id="bJour">Dream journal</button>' +
      '<button type="button" id="bAudio" aria-pressed="false">Sound: On</button></div>'
    : '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div>';
  document.body.innerHTML =
    (fullApp ? '<div id="page-paint" aria-hidden="true"></div>' : "") +
    (appRoot ? '<div id="app-root">' : "") +
    '<main id="app"></main>' +
    `<div id="wrap" hidden><div id="stage"></div>${controls}</div>` +
    (appRoot ? "</div>" : "") +
    '<div id="veil" hidden><div id="dlg" class="box" role="dialog" aria-modal="true"></div></div>';
}

afterEach(() => {
  clearWakingCeremony();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

/* ─────────────────────────────────────────────────────────────────────────────
   A. Pre-game weight tiers on the setup screen
   ───────────────────────────────────────────────────────────────────────────── */

describe("pre-game weight tiers on the setup screen", () => {
  interface SetupMounted {
    screen: SetupScreen;
    onStart: ReturnType<typeof vi.fn>;
    root: HTMLElement;
  }

  function mountSetup(): SetupMounted {
    document.body.innerHTML = '<main id="app"></main>';
    const root = document.getElementById("app") as HTMLElement;
    const onStart = vi.fn();
    const screen = new SetupScreen(root, onStart as unknown as (ranks: unknown) => void, vi.fn());
    screen.showIntro();
    document.querySelector<HTMLButtonElement>('[data-action="begin"]')?.click();
    return { screen, onStart, root };
  }

  function card(index: number): HTMLButtonElement {
    const element = document.querySelector<HTMLButtonElement>(`[data-rank-index="${index}"]`);
    if (!element) throw new Error(`No ranking card ${index}`);
    return element;
  }

  function tap(index: number): void {
    card(index).click();
  }

  it("tags assigned 8/9 as heavy and 10 as apex on the button and numeral, live on every tap", () => {
    mountSetup();

    expect(document.querySelectorAll<HTMLButtonElement>(".rk")).toHaveLength(10);
    expect(document.querySelectorAll("#app [data-weight-tier]")).toHaveLength(0);

    for (let index = 0; index < 7; index += 1) tap(index);
    expect(document.querySelectorAll("#app [data-weight-tier]")).toHaveLength(0);
    expect(card(6).querySelector(".v")?.textContent).toBe("7");

    tap(7); // assigned 8
    expect(card(7).dataset.weightTier).toBe("heavy");
    expect(card(7).querySelector(".v")?.getAttribute("data-weight-tier")).toBe("heavy");
    expect(card(7).querySelector(".v")?.textContent).toBe("8");
    expect(card(7).getAttribute("aria-label")).toContain("Weight 8 of 10");

    tap(8); // assigned 9
    expect(card(8).dataset.weightTier).toBe("heavy");
    expect(card(8).querySelector(".v")?.getAttribute("data-weight-tier")).toBe("heavy");
    expect(card(8).querySelector(".v")?.textContent).toBe("9");

    tap(9); // assigned 10 → apex, not heavy
    expect(card(9).dataset.weightTier).toBe("apex");
    expect(card(9).querySelector(".v")?.getAttribute("data-weight-tier")).toBe("apex");
    expect(card(9).querySelector(".v")?.textContent).toBe("10");
    expect(card(9).dataset.weightTier).not.toBe("heavy");

    expect(
      [...document.querySelectorAll<HTMLElement>(".rk[data-weight-tier]")].map((element) => ({
        index: element.dataset.rankIndex,
        tier: element.dataset.weightTier,
      })),
    ).toEqual([
      { index: "7", tier: "heavy" },
      { index: "8", tier: "heavy" },
      { index: "9", tier: "apex" },
    ]);
    // Only the three tier buttons carry a tier on their numeral badge.
    expect(document.querySelectorAll(".rk .v[data-weight-tier]")).toHaveLength(3);

    // Taking a rank back updates live and leaves the higher ranks alone.
    tap(7);
    expect(card(7).dataset.weightTier).toBeUndefined();
    expect(card(7).querySelector(".v")?.hasAttribute("data-weight-tier")).toBe(false);
    expect(card(8).dataset.weightTier).toBe("heavy");
    expect(card(9).dataset.weightTier).toBe("apex");

    // Re-tapping re-assigns the lowest unused value (8), so it is heavy again.
    tap(7);
    expect(card(7).dataset.weightTier).toBe("heavy");
    expect(card(7).querySelector(".v")?.textContent).toBe("8");
  });

  it("applies the same tiers to dark memories and still passes the ranked values", () => {
    const { onStart } = mountSetup();

    for (let index = 0; index < 10; index += 1) tap(index);
    document.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();
    expect(document.querySelector("#app h2")?.textContent).toBe("Your dark memories");
    expect(document.querySelectorAll("#app [data-weight-tier]")).toHaveLength(0);

    for (let index = 0; index < 7; index += 1) tap(index);
    expect(document.querySelectorAll("#app [data-weight-tier]")).toHaveLength(0);

    tap(7); // dark index 7 → weight 8
    tap(9); // dark index 9 → weight 9
    tap(8); // dark index 8 → weight 10
    expect(card(7).dataset.weightTier).toBe("heavy");
    expect(card(9).dataset.weightTier).toBe("heavy");
    expect(card(8).dataset.weightTier).toBe("apex");
    expect(
      [...document.querySelectorAll<HTMLElement>(".rk[data-weight-tier]")]
        .map((element) => `${element.dataset.rankIndex}:${element.dataset.weightTier}`)
        .sort(),
    ).toEqual(["7:heavy", "8:apex", "9:heavy"]);

    expect(onStart).not.toHaveBeenCalled();
    document.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith({
      bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      dark: [1, 2, 3, 4, 5, 6, 7, 8, 10, 9],
    });
  });

  it("keeps heavy/apex rank badges absolutely anchored so no card drops or grows", () => {
    const style = document.createElement("style");
    style.textContent = `${BASE_CSS}\n${CSS}`;
    document.head.appendChild(style);
    try {
      mountSetup();
      for (let index = 0; index < 10; index += 1) tap(index);

      const brightCards = [...document.querySelectorAll<HTMLElement>(".rk")];
      const brightTiered = brightCards.filter((element) => element.dataset.weightTier);
      expect(brightTiered).toHaveLength(3);
      expect(brightTiered.map((element) => element.dataset.weightTier)).toEqual([
        "heavy",
        "heavy",
        "apex",
      ]);
      for (const element of brightCards) {
        const badge = element.querySelector<HTMLElement>(".v")!;
        // The base `.rk .v` absolute corners must survive every tier rule: the
        // circle lights up in place instead of joining the flex flow and
        // pushing the name plate (and the card) downward.
        expect(getComputedStyle(badge).position).toBe("absolute");
        expect(getComputedStyle(badge).top).toBe("8px");
        expect(getComputedStyle(badge).left).toBe("8px");
      }
      // ...and the tier still glows.
      expect(
        getComputedStyle(brightTiered[0]!.querySelector<HTMLElement>(".v")!).boxShadow,
      ).not.toBe("none");
      // happy-dom keeps the authored hex; browsers normalise it to rgb().
      expect(getComputedStyle(brightTiered[0]!).borderColor.toLowerCase()).toMatch(
        /^(#ffe2a6|rgb\(255, 226, 166\))$/,
      );

      document.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();
      expect(document.querySelector("#app h2")?.textContent).toBe("Your dark memories");
      for (let index = 0; index < 10; index += 1) tap(index);

      const darkCards = [...document.querySelectorAll<HTMLElement>(".rk")];
      const darkTiered = darkCards.filter((element) => element.dataset.weightTier);
      expect(darkTiered).toHaveLength(3);
      for (const element of darkCards) {
        const badge = element.querySelector<HTMLElement>(".v")!;
        expect(getComputedStyle(badge).position).toBe("absolute");
        expect(getComputedStyle(badge).top).toBe("8px");
        expect(getComputedStyle(badge).left).toBe("8px");
      }
      expect(
        getComputedStyle(darkTiered[0]!.querySelector<HTMLElement>(".v")!).boxShadow,
      ).not.toBe("none");
      expect(getComputedStyle(darkTiered[0]!).borderColor.toLowerCase()).toMatch(
        /^(#a997ea|rgb\(169, 151, 234\))$/,
      );
    } finally {
      style.remove();
    }
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
   A. Persisted weight tiers on the board (rituals.layer.ts)
   ───────────────────────────────────────────────────────────────────────────── */

describe("rituals layer — persisted board weight tiers", () => {
  interface MountedBoard {
    dream: Harness["dream"];
    board: Board;
    ctx: SpecLayerContext;
    sync(snapshot?: DreamSnapshot): void;
  }

  const openBoards: Board[] = [];

  afterEach(() => {
    // The flow-field ambient loop schedules rAF/timers; stop it so a later
    // fake-timer test in this file never sees a stray animation frame.
    for (const board of openBoards.splice(0)) board.stopAmbient();
  });

  async function mountBoard(): Promise<MountedBoard> {
    mountShell();
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    openBoards.push(board);
    board.resetView();
    const ctx: SpecLayerContext = {
      board,
      audio: {} as unknown as SpecLayerContext["audio"],
      getSnapshot: () => dream.snapshot,
      getFast: () => false,
      root: document.getElementById("wrap") as HTMLElement,
    };
    const sync = (snapshot?: DreamSnapshot): void => {
      const snap = snapshot ?? dream.snapshot;
      board.sync(snap);
      ritualsLayer.onSync?.(snap, ctx);
    };
    sync();
    return { dream, board, ctx, sync };
  }

  /** Same snapshot with every memory lying face-up in the scene (piles lie face-down). */
  function faceUpMemories(source: DreamSnapshot): DreamSnapshot {
    const snapshot = structuredClone(source);
    const isMemory = (id: string): boolean => /^[bd]mem:/.test(id);
    const ids = Object.keys(snapshot.cards).filter(isMemory);
    const { zones } = snapshot;
    zones.visions = zones.visions.filter((id) => !isMemory(id));
    zones.memory = zones.memory.filter((id) => !isMemory(id));
    zones.lockedRoom = zones.lockedRoom.filter((id) => !isMemory(id));
    zones.scene = [...zones.scene.filter((id) => !isMemory(id)), ...ids];
    return snapshot;
  }

  function cardEl(cardId: string): HTMLElement {
    const element = document.querySelector<HTMLElement>(`#stage .card[data-card-id="${cardId}"]`);
    if (!element) throw new Error(`Missing card element: ${cardId}`);
    return element;
  }

  it("maps assigned weights 8/9 to heavy and 10 to apex, and nothing else", () => {
    expect(weightTierFor(undefined)).toBeNull();
    expect(weightTierFor(null)).toBeNull();
    expect(weightTierFor(Number.NaN)).toBeNull();
    expect(weightTierFor(1)).toBeNull();
    expect(weightTierFor(7)).toBeNull();
    expect(weightTierFor(8)).toBe("heavy");
    expect(weightTierFor(9)).toBe("heavy");
    expect(weightTierFor(10)).toBe("apex");
    expect(weightTierFor(11)).toBeNull();
  });

  it("sets tiers on bmem/dmem cards from origV, ignoring every other card", async () => {
    const { dream, sync } = await mountBoard();

    // Face-down cards never carry a tier: it would tell what is hidden.
    expect(document.querySelectorAll("#stage .card.down").length).toBeGreaterThan(0);
    expect(document.querySelectorAll("#stage .card.down[data-weight-tier]")).toHaveLength(0);

    sync(faceUpMemories(dream.snapshot));
    for (const prefix of ["bmem", "dmem"]) {
      expect(cardEl(`${prefix}:0`).dataset.weightTier).toBeUndefined();
      expect(cardEl(`${prefix}:6`).dataset.weightTier).toBeUndefined();
      expect(cardEl(`${prefix}:7`).dataset.weightTier).toBe("heavy");
      expect(cardEl(`${prefix}:8`).dataset.weightTier).toBe("heavy");
      expect(cardEl(`${prefix}:9`).dataset.weightTier).toBe("apex");
    }
    expect(document.querySelectorAll("#stage .card[data-weight-tier]")).toHaveLength(6);

    // A non-memory card with a high template value must never be tagged.
    const snapshot = faceUpMemories(createHarness().dream.snapshot);
    const enemy = enemyCardId("boss");
    const location = locationCardId("heaven");
    snapshot.cards[enemy]!.origV = 10;
    snapshot.cards[location]!.origV = 9;
    sync(snapshot);
    expect(cardEl(enemy).dataset.weightTier).toBeUndefined();
    expect(cardEl(location).dataset.weightTier).toBeUndefined();
    expect(document.querySelectorAll("#stage .card[data-weight-tier]")).toHaveLength(6);
  });

  it("keeps the assigned tier when a memory is moved or altered, and clears it when origV drops", async () => {
    const { dream, sync } = await mountBoard();

    // Banished and scene cards lie face-up and keep their tier; the memory pile is face-down.
    dream.zones.moveToBanished("bmem:7");
    dream.zones.addToScene("bmem:9");
    sync();
    expect(cardEl("bmem:7").dataset.weightTier).toBe("heavy");
    expect(cardEl("bmem:9").dataset.weightTier).toBe("apex");
    dream.zones.moveToMemory("bmem:7");
    sync();
    expect(cardEl("bmem:7").dataset.weightTier).toBeUndefined();
    // Layer is read-only with respect to the game snapshot.
    const before = JSON.stringify(dream.snapshot);

    // A value change in the run (e.g. drafted/drained) does not erase the
    // assigned weight: the tier is keyed on origV, not the live v.
    const altered = faceUpMemories(dream.snapshot);
    altered.cards["dmem:7"]!.v = 0;
    altered.cards["dmem:7"]!.altered.pacified = true;
    altered.cards["dmem:8"]!.v = 3;
    altered.cards["dmem:8"]!.altered.drained = true;
    sync(altered);
    expect(cardEl("dmem:7").dataset.weightTier).toBe("heavy");
    expect(cardEl("dmem:8").dataset.weightTier).toBe("heavy");

    // Lowering origV below 8 removes the attribute everywhere.
    const lowered = structuredClone(altered);
    lowered.cards["bmem:7"]!.origV = 7;
    lowered.cards["bmem:8"]!.origV = 1;
    lowered.cards["bmem:9"]!.origV = 7;
    lowered.cards["dmem:7"]!.origV = 7;
    lowered.cards["dmem:8"]!.origV = 7;
    lowered.cards["dmem:9"]!.origV = 7;
    sync(lowered);
    expect(document.querySelectorAll("#stage .card[data-weight-tier]")).toHaveLength(0);

    expect(JSON.stringify(dream.snapshot)).toBe(before);
  });

  it("clears its attributes on reset and tolerates a stage without #app-root", async () => {
    mountShell({ appRoot: false });
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    openBoards.push(board);
    board.resetView();
    const ctx: SpecLayerContext = {
      board,
      audio: {} as unknown as SpecLayerContext["audio"],
      getSnapshot: () => dream.snapshot,
      getFast: () => false,
      root: document.getElementById("wrap") as HTMLElement,
    };
    const snapshot = faceUpMemories(dream.snapshot);
    board.sync(snapshot);
    ritualsLayer.onSync?.(snapshot, ctx);
    expect(document.querySelectorAll("#stage .card[data-weight-tier]")).toHaveLength(6);

    ritualsLayer.onReset?.(ctx);
    expect(document.querySelectorAll("#stage .card[data-weight-tier]")).toHaveLength(0);
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
   B. Waking ceremony
   ───────────────────────────────────────────────────────────────────────────── */

describe("waking ceremony", () => {
  beforeEach(() => {
    mountShell();
    vi.useFakeTimers();
  });

  afterEach(() => {
    resetPacingForTests();
  });

  function overlayEl(): HTMLElement {
    const element = document.getElementById("waking-ceremony");
    if (!element) throw new Error("No waking ceremony overlay");
    return element;
  }

  function stepEl(root: HTMLElement, index: number): HTMLElement {
    const element = root.querySelector<HTMLElement>(`.waking-step[data-step="${index}"]`);
    if (!element) throw new Error(`No step ${index}`);
    return element;
  }

  function deltaEl(root: HTMLElement, index: number): HTMLElement {
    return stepEl(root, index).querySelector<HTMLElement>(".waking-step__delta") as HTMLElement;
  }

  function totalEl(root: HTMLElement): HTMLElement {
    return root.querySelector<HTMLElement>("[data-running-total]") as HTMLElement;
  }

  function beamEl(root: HTMLElement): HTMLElement {
    return root.querySelector<HTMLElement>(".waking-beam") as HTMLElement;
  }

  function tallyEl(root: HTMLElement, side: "bright" | "dark"): HTMLElement {
    return root.querySelector<HTMLElement>(`[data-tally-${side}]`) as HTMLElement;
  }

  function memoryCard(cardId: string): HTMLElement {
    const card = [...document.querySelectorAll<HTMLElement>("#stage .card[data-card-id]")].find(
      (element) => element.dataset.cardId === cardId,
    );
    if (!card) throw new Error(`No memory card element: ${cardId}`);
    return card;
  }

  function mountNeedle(): HTMLElement {
    const needle = document.createElement("span");
    needle.id = "contest-needle";
    (document.getElementById("wrap") ?? document.body).appendChild(needle);
    return needle;
  }

  function audioSpies() {
    return {
      awakenSweep: vi.fn(),
      setSubconsciousMode: vi.fn(),
      playProcedural: vi.fn(),
      playScoreChime: vi.fn(),
      playBonusChime: vi.fn(),
      playChime: vi.fn(),
    };
  }

  function stubReducedMotion(reduced: boolean): () => void {
    const original = window.matchMedia;
    const mock = vi.fn((query: string) => ({
      matches: reduced && query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    Object.defineProperty(window, "matchMedia", { value: mock, configurable: true });
    return () =>
      Object.defineProperty(window, "matchMedia", { value: original, configurable: true });
  }

  it("walks memory left→right every 300ms, pulses the real card + trail, resolves three contests every 420ms and reveals the title last", async () => {
    const { snapshot, entries, bright, dark } = memoryEnding();
    const before = JSON.stringify(snapshot);
    expect(entries.map((entry) => entry.side)).toEqual(["bright", "dark", "bright", "dark"]);
    const cards = mountMemoryCards(MEMORY_IDS);
    const needle = mountNeedle();
    const audio = audioSpies();
    const getCardElement = vi.fn((cardId: string) => cards.get(cardId) ?? null);
    const onTrail = vi.fn();
    const onImpact = vi.fn();
    let settled = false;
    const pending = playWakingCeremony(snapshot, {
      audio,
      getCardElement,
      onTrail,
      onImpact,
    });
    void pending.then(() => {
      settled = true;
    });

    const overlay = overlayEl();
    expect(overlay.getAttribute("role")).toBe("dialog");
    expect(overlay.getAttribute("aria-modal")).toBe("true");
    expect(overlay.getAttribute("aria-label")).toBe("Waking ceremony");
    expect(overlay.closest("#veil")).toBeNull();
    expect(document.querySelector("#dlg #waking-ceremony, #veil #waking-ceremony")).toBeNull();
    expect(document.getElementById("veil")?.hidden).toBe(true);
    expect(document.getElementById("dlg")?.children).toHaveLength(0);
    expect(overlay.dataset.state).toBe("weighing");
    expect(overlay.dataset.phase).toBe("memories");
    expect(overlay.dataset.memoryCount).toBe("4");
    expect(overlay.dataset.totalMs).toBe("3260");
    expect(document.body.classList.contains("waking-ceremony-open")).toBe(true);
    expect(document.getElementById("waking-backdrop")).not.toBeNull();

    // ── t=0: first memory beat is already alive ────────────────────────────
    expect(memoryCard(MEMORY_IDS[0]!).classList.contains("is-tally-pulsing")).toBe(true);
    expect(memoryCard(MEMORY_IDS[0]!).dataset.tallySide).toBe("bright");
    expect(memoryCard(MEMORY_IDS[1]!).classList.contains("is-tally-pulsing")).toBe(false);
    expect(memoryCard(MEMORY_IDS[2]!).classList.contains("is-tally-pulsing")).toBe(false);
    expect(memoryCard(MEMORY_IDS[3]!).classList.contains("is-tally-pulsing")).toBe(false);
    expect(tallyEl(overlay, "bright").textContent).toBe(String(entries[0]!.value));
    expect(tallyEl(overlay, "dark").textContent).toBe("0");
    expect(overlay.querySelector("[data-memory-progress]")?.textContent).toBe("1 / 4");
    expect(
      overlay.querySelector<HTMLElement>('[data-memory-pip="0"]')?.classList.contains("is-active"),
    ).toBe(true);
    expect(beamEl(overlay).dataset.tilt).toBe("tie");
    expect(beamEl(overlay).dataset.beamContest).toBe("Memory tally");
    expect(overlay.querySelector("[data-beam-label]")?.textContent).toBe("Counting memories");
    expect(overlay.querySelector("[data-beam-bright]")?.textContent).toBe("0");
    expect(overlay.querySelector("[data-beam-dark]")?.textContent).toBe("0");
    for (let index = 0; index < 3; index += 1) {
      expect(stepEl(overlay, index).dataset.state).toBe("pending");
    }
    expect(totalEl(overlay).textContent).toBe("0");
    expect(overlay.querySelector("[data-final]")?.getAttribute("aria-hidden")).toBe("true");
    expect(needle.classList.contains("is-settled")).toBe(false);

    // First memory: real-card lookup, DOMRect trail, score chime, no impact yet.
    expect(getCardElement).toHaveBeenCalledWith(MEMORY_IDS[0]);
    expect(onTrail).toHaveBeenCalledTimes(1);
    expect(onTrail.mock.calls[0]![1]).toBe("bright");
    expect(onTrail.mock.calls[0]![0]).toMatchObject({
      left: 20,
      top: 40,
      width: 80,
      height: 120,
    });
    expect(audio.playScoreChime).toHaveBeenCalledTimes(1);
    expect(audio.playScoreChime).toHaveBeenCalledWith("bright");
    expect(audio.playBonusChime).not.toHaveBeenCalled();
    expect(audio.playChime).not.toHaveBeenCalled();
    expect(onImpact).not.toHaveBeenCalled();
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(WAKING_MEMORY_STEP_MS); // 300
    expect(memoryCard(MEMORY_IDS[0]!).classList.contains("is-tally-pulsing")).toBe(false);
    expect(memoryCard(MEMORY_IDS[1]!).classList.contains("is-tally-pulsing")).toBe(true);
    expect(memoryCard(MEMORY_IDS[1]!).dataset.tallySide).toBe("dark");
    expect(tallyEl(overlay, "bright").textContent).toBe(
      String(memoryTotals(entries, 2).bright),
    );
    expect(tallyEl(overlay, "dark").textContent).toBe(String(memoryTotals(entries, 2).dark));
    expect(overlay.querySelector("[data-memory-progress]")?.textContent).toBe("2 / 4");
    expect(
      overlay.querySelector<HTMLElement>('[data-memory-pip="0"]')?.dataset.state,
    ).toBe("counted");
    expect(
      overlay.querySelector<HTMLElement>('[data-memory-pip="1"]')?.classList.contains("is-active"),
    ).toBe(true);
    expect(onTrail).toHaveBeenCalledTimes(2);
    expect(audio.playScoreChime.mock.calls.map((call) => call[0])).toEqual(["bright", "dark"]);
    expect(onImpact).not.toHaveBeenCalled();
    expect(overlay.dataset.phase).toBe("memories");

    await vi.advanceTimersByTimeAsync(WAKING_MEMORY_STEP_MS); // 600
    expect(memoryCard(MEMORY_IDS[2]!).classList.contains("is-tally-pulsing")).toBe(true);
    expect(tallyEl(overlay, "bright").textContent).toBe(String(memoryTotals(entries, 3).bright));
    expect(onTrail).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(WAKING_MEMORY_STEP_MS); // 900: last memory pulse
    expect(memoryCard(MEMORY_IDS[3]!).classList.contains("is-tally-pulsing")).toBe(true);
    expect(tallyEl(overlay, "bright").textContent).toBe(String(memoryTotals(entries, 4).bright));
    expect(tallyEl(overlay, "dark").textContent).toBe(String(memoryTotals(entries, 4).dark));
    expect(overlay.querySelector("[data-memory-progress]")?.textContent).toBe("4 / 4");
    expect(onTrail).toHaveBeenCalledTimes(4);
    expect(onTrail.mock.calls.map((call) => call[1])).toEqual([
      "bright",
      "dark",
      "bright",
      "dark",
    ]);
    expect(overlay.dataset.phase).toBe("memories");

    // ── 420ms contest beats: Companions → Memories → Places ───────────────
    await vi.advanceTimersByTimeAsync(WAKING_MEMORY_STEP_MS); // 1200: Companions resolves
    expect(memoryCard(MEMORY_IDS[3]!).classList.contains("is-tally-pulsing")).toBe(false);
    expect(overlay.dataset.phase).toBe("contests");
    expect(overlay.dataset.state).toBe("weighing");
    expect(stepEl(overlay, 0).dataset.state).toBe("resolved");
    expect(stepEl(overlay, 0).dataset.result).toBe("+5");
    expect(deltaEl(overlay, 0).textContent).toBe("+5");
    expect(stepEl(overlay, 1).dataset.state).toBe("pending");
    expect(stepEl(overlay, 2).dataset.state).toBe("pending");
    expect(beamEl(overlay).dataset.tilt).toBe("bright");
    expect(beamEl(overlay).dataset.beamContest).toBe("Companions");
    expect(overlay.querySelector("[data-beam-bright]")?.textContent).toBe("2");
    expect(overlay.querySelector("[data-beam-dark]")?.textContent).toBe("1");
    expect(totalEl(overlay).textContent).toBe("+5");
    expect(totalEl(overlay).dataset.sign).toBe("pos");
    expect(tallyEl(overlay, "bright").textContent).toBe(
      String(memoryTotals(entries, 4).bright + 5),
    );
    expect(audio.playBonusChime.mock.calls.map((call) => call[0])).toEqual([0]);
    expect(onImpact.mock.calls.map((call) => call[0])).toEqual([2]);
    expect(onTrail).toHaveBeenCalledTimes(4);
    expect(overlay.querySelector("[data-final]")?.getAttribute("aria-hidden")).toBe("true");

    await vi.advanceTimersByTimeAsync(WAKING_CONTEST_STEP_MS); // 1620: Memories resolves
    expect(stepEl(overlay, 1).dataset.state).toBe("resolved");
    expect(stepEl(overlay, 1).dataset.result).toBe("-5");
    expect(deltaEl(overlay, 1).textContent).toBe("-5");
    expect(beamEl(overlay).dataset.tilt).toBe("dark");
    expect(beamEl(overlay).dataset.beamContest).toBe("Memories");
    expect(overlay.querySelector("[data-beam-bright]")?.textContent).toBe("1");
    expect(overlay.querySelector("[data-beam-dark]")?.textContent).toBe("2");
    expect(totalEl(overlay).textContent).toBe("0");
    expect(totalEl(overlay).dataset.sign).toBe("zero");
    expect(tallyEl(overlay, "dark").textContent).toBe(
      String(memoryTotals(entries, 4).dark + 5),
    );
    expect(audio.playBonusChime.mock.calls.map((call) => call[0])).toEqual([0, 1]);
    expect(onImpact).toHaveBeenCalledTimes(2);
    expect(overlay.dataset.state).toBe("weighing");
    expect(overlay.querySelector("[data-final]")?.getAttribute("aria-hidden")).toBe("true");

    await vi.advanceTimersByTimeAsync(WAKING_CONTEST_STEP_MS); // 2040: Places resolves
    expect(stepEl(overlay, 2).dataset.state).toBe("resolved");
    expect(stepEl(overlay, 2).dataset.result).toBe("0");
    expect(deltaEl(overlay, 2).textContent).toBe("0");
    expect(beamEl(overlay).dataset.tilt).toBe("tie");
    expect(beamEl(overlay).dataset.beamContest).toBe("Places");
    expect(overlay.querySelector("[data-beam-bright]")?.textContent).toBe("1");
    expect(overlay.querySelector("[data-beam-dark]")?.textContent).toBe("1");
    expect(totalEl(overlay).textContent).toBe("0");
    expect(audio.playBonusChime.mock.calls.map((call) => call[0])).toEqual([0, 1, 2]);
    expect(onImpact).toHaveBeenCalledTimes(3);
    expect(overlay.dataset.state).toBe("weighing");
    expect(overlay.querySelector("[data-final]")?.getAttribute("aria-hidden")).toBe("true");
    expect(settled).toBe(false);

    // ── Reveal only after all three contests have settled ─────────────────
    await vi.advanceTimersByTimeAsync(WAKING_CONTEST_STEP_MS); // 2460
    expect(overlay.dataset.state).toBe("revealed");
    expect(overlay.dataset.phase).toBe("revealed");
    expect(overlay.classList.contains("is-revealed")).toBe(true);
    expect(overlay.querySelector("[data-final]")?.getAttribute("aria-hidden")).toBe("false");
    expect(overlay.querySelector("[data-outcome]")?.textContent).toBe(snapshot.score.title);
    expect(overlay.querySelector("[data-final-score]")?.textContent).toBe(
      `Bright ${bright} · Dark ${dark}`,
    );
    expect(tallyEl(overlay, "bright").textContent).toBe(String(bright));
    expect(tallyEl(overlay, "dark").textContent).toBe(String(dark));
    expect(needle.classList.contains("is-settled")).toBe(true);
    expect(needle.dataset.settled).toBe("true");
    expect(needle.dataset.side).toBe(bright > dark ? "bright" : dark > bright ? "dark" : "tie");
    expect(needle.style.getPropertyValue("--contest-needle-pos")).not.toBe("");
    expect(document.getElementById("waking-ceremony")).not.toBeNull();
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(WAKING_HOLD_MS); // 3260 total
    await pending;
    expect(settled).toBe(true);
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(overlay.isConnected).toBe(false);
    expect(document.body.classList.contains("waking-ceremony-open")).toBe(false);
    expect(document.getElementById("veil")?.hidden).toBe(true); // App opens the dialog next
    expect(vi.getTimerCount()).toBe(0);
    expect(document.querySelectorAll(".is-tally-pulsing")).toHaveLength(0);

    // Backdrop and pose remain for the ending dialog until App clears them.
    expect(document.getElementById("waking-backdrop")).not.toBeNull();
    expect(JSON.stringify(snapshot)).toBe(before);

    // Skip listeners are gone once it has settled.
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(document.getElementById("waking-ceremony")).toBeNull();
  });

  it("counts Night Terrors and Depth V ties for the dark, so the steps add up to the engine score", async () => {
    let dream!: Dream;
    const host = new HeadlessHost(() => dream.snapshot, takeFirst);
    const ranks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    dream = new Dream({
      ranks: { bright: ranks, dark: ranks },
      host,
      rng: createRandom(7),
      expansion: { poolMode: "deep-rem", depth: 5, bossId: "warden", edition: "full", memoryCount: 10 },
    });
    const terror = Object.keys(dream.snapshot.cards).find((id) => id.startsWith("terror:"))!;
    for (const id of ["ally:mom", "enemy:boss", terror]) dream.zones.moveToMemory(id);
    const snapshot = structuredClone(dream.snapshot);
    const { score } = snapshot;
    const tie = score.contests.findIndex((entry) => entry.tieToDark);
    expect(tie).toBeGreaterThanOrEqual(0);
    expect(contestDelta(score.contests[tie]!)).toBe(-5);
    expect(wakingMemoryEntries(snapshot).find((entry) => entry.cardId === terror)?.side).toBe("dark");

    const pending = playWakingCeremony(snapshot);
    const overlay = overlayEl();
    const timing = wakingTiming(false);
    // Just before the reveal beat, which writes the final totals itself.
    await vi.advanceTimersByTimeAsync(
      timing.memoryStepMs * wakingMemoryEntries(snapshot).length +
        timing.contestStepMs * score.contests.length -
        1,
    );
    expect(tallyEl(overlay, "bright").textContent).toBe(String(score.bright));
    expect(tallyEl(overlay, "dark").textContent).toBe(String(score.dark));
    expect(overlay.dataset.state).toBe("weighing");
    expect(stepEl(overlay, tie).textContent).toContain("tie to Dark");
    expect(deltaEl(overlay, tie).textContent).toBe("-5");
    clearWakingCeremony();
    await pending;
  });

  it("fast mode compresses memory + contest beats to 8ms each and skips trail/impact theatre", async () => {
    const { snapshot, entries, bright, dark } = memoryEnding();
    const cards = mountMemoryCards(MEMORY_IDS);
    const audio = audioSpies();
    const onTrail = vi.fn();
    const onImpact = vi.fn();
    const pending = playWakingCeremony(snapshot, {
      audio,
      getCardElement: (cardId) => cards.get(cardId),
      onTrail,
      onImpact,
      fast: true,
    });
    const overlay = overlayEl();
    expect(overlay.dataset.fast).toBe("true");
    expect(overlay.dataset.reducedMotion).toBeUndefined();
    expect(wakingTiming(true, 4).totalMs).toBe(4 * WAKING_FAST_STEP_MS + 3 * WAKING_FAST_STEP_MS + WAKING_FAST_HOLD_MS);
    expect(overlay.dataset.totalMs).toBe("64");
    expect(document.querySelectorAll("#stage .is-tally-pulsing")).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(WAKING_FAST_STEP_MS); // 8: memory 1
    expect(memoryCard(MEMORY_IDS[0]!).classList.contains("is-tally-pulsing")).toBe(false);
    expect(memoryCard(MEMORY_IDS[1]!).classList.contains("is-tally-pulsing")).toBe(true);
    await vi.advanceTimersByTimeAsync(WAKING_FAST_STEP_MS * 2); // 24: all memories counted, last pulses
    expect(memoryCard(MEMORY_IDS[3]!).classList.contains("is-tally-pulsing")).toBe(true);
    expect(tallyEl(overlay, "bright").textContent).toBe(String(memoryTotals(entries, 4).bright));
    expect(tallyEl(overlay, "dark").textContent).toBe(String(memoryTotals(entries, 4).dark));
    expect(onTrail).not.toHaveBeenCalled();
    expect(onImpact).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(WAKING_FAST_STEP_MS); // 32: Companions
    expect(stepEl(overlay, 0).dataset.state).toBe("resolved");
    expect(overlay.dataset.phase).toBe("contests");
    await vi.advanceTimersByTimeAsync(WAKING_FAST_STEP_MS); // 40: Memories
    expect(stepEl(overlay, 1).dataset.state).toBe("resolved");
    await vi.advanceTimersByTimeAsync(WAKING_FAST_STEP_MS); // 48: Places
    expect(stepEl(overlay, 2).dataset.state).toBe("resolved");
    expect(overlay.dataset.state).toBe("weighing");
    expect(overlay.querySelector("[data-final]")?.getAttribute("aria-hidden")).toBe("true");

    await vi.advanceTimersByTimeAsync(WAKING_FAST_STEP_MS); // 56: reveal
    expect(overlay.dataset.state).toBe("revealed");
    expect(overlay.querySelector("[data-outcome]")?.textContent).toBe(snapshot.score.title);
    expect(overlay.querySelector("[data-final-score]")?.textContent).toBe(
      `Bright ${bright} · Dark ${dark}`,
    );
    expect(tallyEl(overlay, "bright").textContent).toBe(String(bright));
    expect(tallyEl(overlay, "dark").textContent).toBe(String(dark));

    await vi.advanceTimersByTimeAsync(WAKING_FAST_HOLD_MS); // 64: finish
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    expect(onTrail).not.toHaveBeenCalled();
    expect(onImpact).not.toHaveBeenCalled();
    expect(audio.playScoreChime.mock.calls.map((call) => call[0])).toEqual([
      "bright",
      "dark",
      "bright",
      "dark",
    ]);
    expect(audio.playBonusChime.mock.calls.map((call) => call[0])).toEqual([0, 1, 2]);
    expect(document.querySelectorAll(".is-tally-pulsing")).toHaveLength(0);
  });

  it("reduced motion keeps the causal tally in bounded fixed beats with static highlight only", async () => {
    const restore = stubReducedMotion(true);
    try {
      const memory = MEMORY_IDS.slice(0, 3);
      const { snapshot, entries, bright, dark } = memoryEnding(memory);
      expect(entries).toHaveLength(3);
      const cards = mountMemoryCards(memory);
      const needle = mountNeedle();
      const audio = audioSpies();
      const onTrail = vi.fn();
      const onImpact = vi.fn();
      const pending = playWakingCeremony(snapshot, {
        audio,
        getCardElement: (cardId) => cards.get(cardId),
        onTrail,
        onImpact,
      });
      const overlay = overlayEl();
      expect(overlay.dataset.reducedMotion).toBe("true");
      expect(overlay.dataset.fast).toBeUndefined();
      expect(wakingTiming(false, 3, true)).toMatchObject({
        memoryStepMs: WAKING_REDUCED_MEMORY_STEP_MS,
        contestStepMs: WAKING_REDUCED_CONTEST_STEP_MS,
        holdMs: WAKING_REDUCED_HOLD_MS,
        totalMs: 3 * 50 + 3 * 50 + 300,
      });
      expect(overlay.dataset.totalMs).toBe("600");
      expect(document.querySelectorAll("#stage .is-tally-pulsing")).toHaveLength(1);
      expect(onTrail).not.toHaveBeenCalled();
      expect(onImpact).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(50); // memory 1
      expect(tallyEl(overlay, "bright").textContent).toBe(
        String(memoryTotals(entries, 2).bright),
      );
      expect(tallyEl(overlay, "dark").textContent).toBe(String(memoryTotals(entries, 2).dark));
      expect(onTrail).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(100); // t=150: Companions resolves
      expect(stepEl(overlay, 0).dataset.state).toBe("resolved");
      expect(overlay.dataset.phase).toBe("contests");
      expect(onImpact).not.toHaveBeenCalled();
      expect(audio.playBonusChime.mock.calls.map((call) => call[0])).toEqual([0]);

      await vi.advanceTimersByTimeAsync(150); // t=300: reveal
      expect(overlay.dataset.state).toBe("revealed");
      expect(overlay.querySelector("[data-final]")?.getAttribute("aria-hidden")).toBe("false");
      expect(overlay.querySelector("[data-outcome]")?.textContent).toBe(snapshot.score.title);
      expect(tallyEl(overlay, "bright").textContent).toBe(String(bright));
      expect(tallyEl(overlay, "dark").textContent).toBe(String(dark));
      expect(needle.classList.contains("is-settled")).toBe(true);
      expect(onTrail).not.toHaveBeenCalled();
      expect(onImpact).not.toHaveBeenCalled();
      expect(document.getElementById("waking-ceremony")).not.toBeNull();

      await vi.advanceTimersByTimeAsync(300); // t=600 total
      await pending;
      expect(document.getElementById("waking-ceremony")).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
      expect(document.querySelectorAll(".is-tally-pulsing")).toHaveLength(0);

      // Any realistic memory count stays inside the 1.5s reduced-motion budget.
      expect(wakingTiming(false, 80, true).totalMs).toBeLessThan(1500);
      expect(WAKING_REDUCED_CEREMONY_MAX_MS).toBeLessThan(1500);
    } finally {
      restore();
    }
  });

  it("derives pose from score sign, exposes detailed timing constants, and keeps the nightmare jolt troubled", async () => {
    expect(wakingPoseFor(endingSnapshot({ bright: 20, dark: 5 }))).toBe("peace");
    expect(wakingPoseFor(endingSnapshot({ bright: 5, dark: 20 }))).toBe("troubled");
    expect(wakingPoseFor(endingSnapshot({ bright: 10, dark: 10 }))).toBe("unsure");
    expect(
      wakingPoseFor(
        endingSnapshot({
          bright: 30,
          dark: 5,
          why: "YOUR WORST FEAR caught up with you. You jolt awake.",
        }),
      ),
    ).toBe("troubled");

    expect(contestDelta({ brightCount: 3, darkCount: 1 })).toBe(5);
    expect(contestDelta({ brightCount: 1, darkCount: 3 })).toBe(-5);
    expect(contestDelta({ brightCount: 2, darkCount: 2 })).toBe(0);

    // Phase timing: 300ms per memory, 420ms per contest, 800ms held reveal.
    expect(wakingTiming(false)).toMatchObject({
      stepMs: 420,
      memoryStepMs: 300,
      contestStepMs: 420,
      holdMs: 800,
      totalMs: 2060,
      glitchMs: 180,
      memoryMs: 0,
      contestMs: 1260,
      memoryCount: 0,
      fast: false,
      reducedMotion: false,
    });
    expect(wakingTiming(false, 4)).toMatchObject({
      memoryMs: 1200,
      contestMs: 1260,
      totalMs: 3260,
      memoryCount: 4,
    });
    expect(wakingTiming(true)).toMatchObject({
      memoryStepMs: 8,
      contestStepMs: 8,
      holdMs: 8,
      totalMs: 32,
    });
    expect(wakingTiming(true, 4).totalMs).toBe(64);
    expect(wakingTiming(false, 4, true)).toMatchObject({
      memoryStepMs: 50,
      contestStepMs: 50,
      holdMs: 300,
      memoryMs: 200,
      totalMs: 650,
      glitchMs: 0,
      reducedMotion: true,
    });
    expect(wakingTiming(false, 80, true).totalMs).toBeLessThan(1500);
    expect(wakingCeremonyMs(4)).toBe(3260);
    expect(wakingCeremonyMs(4, true)).toBe(64);
    expect(wakingCeremonyMs(4, false, true)).toBe(650);

    expect(WAKING_CEREMONY_MS).toBe(2060);
    expect(WAKING_CEREMONY_MS).toBe(3 * WAKING_CONTEST_STEP_MS + WAKING_HOLD_MS);
    expect(WAKING_STEP_MS).toBe(WAKING_CONTEST_STEP_MS);
    expect(WAKING_CONTEST_STEP_MS).toBe(420);
    expect(WAKING_MEMORY_STEP_MS).toBe(300);
    expect(WAKING_HOLD_MS).toBe(800);
    expect(WAKING_FAST_STEP_MS).toBe(8);
    expect(WAKING_FAST_HOLD_MS).toBe(8);
    expect(WAKING_FAST_CEREMONY_MS).toBe(32);
    expect(WAKING_REDUCED_MEMORY_STEP_MS).toBe(50);
    expect(WAKING_REDUCED_CONTEST_STEP_MS).toBe(50);
    expect(WAKING_REDUCED_HOLD_MS).toBe(300);
    expect(WAKING_REDUCED_CEREMONY_MAX_MS).toBeLessThan(1500);

    // Pure memory enumeration keeps snapshot order and mirrors score alignment.
    const { snapshot, entries } = memoryEnding();
    expect(wakingMemoryEntries(snapshot).map((entry) => entry.cardId)).toEqual(MEMORY_IDS);
    expect(entries.map((entry) => entry.side)).toEqual(["bright", "dark", "bright", "dark"]);
    expect(entries.every((entry) => entry.value > 0)).toBe(true);

    // A nightmare reason wins even though the raw score is bright-positive.
    const nightmare = endingSnapshot({
      bright: 30,
      dark: 5,
      why: "YOUR WORST FEAR caught up with you. You jolt awake.",
    });
    const audio = audioSpies();
    const pending = playWakingCeremony(nightmare, { audio });
    expect(overlayEl().dataset.pose).toBe("troubled");
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--troubled")).toBe(
      true,
    );
    expect(
      document.getElementById("waking-backdrop")?.classList.contains("waking-backdrop--troubled"),
    ).toBe(true);
    expect(audio.setSubconsciousMode).toHaveBeenCalledWith("submerged");
    expect(audio.playProcedural).not.toHaveBeenCalled();
    expect(audio.awakenSweep).not.toHaveBeenCalled();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    // Skipping before the 180ms gasp still opens the filter once.
    expect(audio.awakenSweep).toHaveBeenCalledTimes(1);
  });

  it("peaceful wake opens the filter, chimes each memory score, and snaps the reveal to the final totals", async () => {
    const snapshot = endingSnapshot({
      bright: 22,
      dark: 7,
      memory: MEMORY_IDS,
      contests: [
        contest("Allies and enemies", "allies", "enemies", 3, 1),
        contest("Memories", "bright memories", "dark memories", 2, 0),
        contest("Places", "bright places", "dark places", 1, 1),
      ],
    });
    const cards = mountMemoryCards(MEMORY_IDS);
    const needle = mountNeedle();
    const audio = audioSpies();
    const pending = playWakingCeremony(snapshot, {
      audio,
      getCardElement: (cardId) => cards.get(cardId),
    });
    const overlay = overlayEl();

    expect(overlay.dataset.pose).toBe("peace");
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--peace")).toBe(
      true,
    );
    expect(document.getElementById("app-root")?.dataset.wakingPose).toBe("peace");
    const backdrop = document.getElementById("waking-backdrop") as HTMLElement;
    expect(backdrop.classList.contains("waking-backdrop--peace")).toBe(true);
    expect(backdrop.querySelector(".waking-dawn-glow")).not.toBeNull();
    expect(overlay.querySelector("[data-outcome]")?.textContent).toBe("You wake at peace");

    expect(audio.setSubconsciousMode).toHaveBeenCalledTimes(1);
    expect(audio.setSubconsciousMode).toHaveBeenCalledWith("lucid");
    expect(audio.awakenSweep).toHaveBeenCalledTimes(1);
    expect(audio.playProcedural).toHaveBeenCalledTimes(1);
    expect(audio.playProcedural).toHaveBeenCalledWith("wakingChime");
    expect(audio.playScoreChime).toHaveBeenCalledTimes(1);
    expect(audio.playScoreChime).toHaveBeenCalledWith("bright");

    // Past two memory beats and into the contests, the opening chime never doubles.
    await vi.advanceTimersByTimeAsync(WAKING_MEMORY_STEP_MS * 2);
    expect(audio.playProcedural).toHaveBeenCalledTimes(1);
    expect(audio.awakenSweep).toHaveBeenCalledTimes(1);
    expect(audio.playScoreChime).toHaveBeenCalledTimes(3);

    // The tally sequence ends at the scored totals (22 / 7), not just the raw
    // memory sum, because the reveal is authoritative.
    const revealAt = WAKING_MEMORY_STEP_MS * MEMORY_IDS.length + WAKING_CONTEST_STEP_MS * 3;
    await vi.advanceTimersByTimeAsync(revealAt - WAKING_MEMORY_STEP_MS * 2);
    expect(overlay.dataset.state).toBe("revealed");
    expect(tallyEl(overlay, "bright").textContent).toBe("22");
    expect(tallyEl(overlay, "dark").textContent).toBe("7");
    expect(overlay.querySelector("[data-outcome]")?.textContent).toBe("You wake at peace");
    await vi.advanceTimersByTimeAsync(WAKING_HOLD_MS);
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(needle.classList.contains("is-settled")).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(audio.playScoreChime).toHaveBeenCalledTimes(4);
    expect(audio.playBonusChime.mock.calls.map((call) => call[0])).toEqual([0, 1, 2]);
  });

  it("troubled waking submerges, gasps back open after the 180ms glitch, and a tie wakes unsure with fog", async () => {
    const troubled = endingSnapshot(); // 14 bright / 17 dark → troubled; contests +5, -5, 0
    const audio = audioSpies();
    let pending = playWakingCeremony(troubled, { audio });
    let overlay = overlayEl();
    expect(overlay.dataset.pose).toBe("troubled");
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--troubled")).toBe(
      true,
    );
    expect(
      document.getElementById("waking-backdrop")?.classList.contains("waking-backdrop--troubled"),
    ).toBe(true);
    expect(document.querySelector("#waking-backdrop .waking-glitch")).not.toBeNull();
    expect(audio.setSubconsciousMode).toHaveBeenCalledWith("submerged");
    expect(audio.awakenSweep).not.toHaveBeenCalled();
    expect(audio.playProcedural).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(WAKING_GLITCH_MS);
    expect(audio.awakenSweep).toHaveBeenCalledTimes(1);
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(audio.awakenSweep).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    const tied = contest("Allies and enemies", "allies", "enemies", 1, 1);
    const tiedMemories = contest("Memories", "bright memories", "dark memories", 2, 2);
    const tiedPlaces = contest("Places", "bright places", "dark places", 0, 0);
    const tiedSnapshot = endingSnapshot({
      bright: 12,
      dark: 12,
      contests: [tied, tiedMemories, tiedPlaces],
    });
    const unsureAudio = audioSpies();
    pending = playWakingCeremony(tiedSnapshot, { audio: unsureAudio });
    overlay = overlayEl();
    expect(overlay.dataset.pose).toBe("unsure");
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--unsure")).toBe(
      true,
    );
    expect(document.getElementById("app-root")?.dataset.wakingPose).toBe("unsure");
    const backdrop = document.getElementById("waking-backdrop") as HTMLElement;
    expect(backdrop.classList.contains("waking-backdrop--unsure")).toBe(true);
    expect(backdrop.querySelectorAll(".waking-fog i")).toHaveLength(3);
    expect(overlay.querySelector("[data-outcome]")?.textContent).toBe("You wake unsure");
    expect(unsureAudio.setSubconsciousMode).not.toHaveBeenCalled();
    expect(unsureAudio.awakenSweep).not.toHaveBeenCalled();
    expect(unsureAudio.playProcedural).not.toHaveBeenCalled();

    // No memories: zero-delta contests fire at 0 / 420 / 840, reveal at 1260.
    expect(beamEl(overlay).dataset.tilt).toBe("tie");
    expect(stepEl(overlay, 0).dataset.state).toBe("resolved");
    expect(deltaEl(overlay, 0).textContent).toBe("0");
    expect(totalEl(overlay).textContent).toBe("0");
    expect(totalEl(overlay).dataset.sign).toBe("zero");
    await vi.advanceTimersByTimeAsync(WAKING_CONTEST_STEP_MS);
    expect(deltaEl(overlay, 1).textContent).toBe("0");
    expect(totalEl(overlay).textContent).toBe("0");
    await vi.advanceTimersByTimeAsync(WAKING_CONTEST_STEP_MS);
    expect(deltaEl(overlay, 2).textContent).toBe("0");
    expect(overlay.dataset.state).toBe("weighing");
    await vi.advanceTimersByTimeAsync(WAKING_CONTEST_STEP_MS);
    expect(overlay.dataset.state).toBe("revealed");
    expect(overlay.querySelector("[data-final-score]")?.textContent).toBe(
      "Bright 12 · Dark 12",
    );
    await vi.advanceTimersByTimeAsync(WAKING_HOLD_MS);
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("skips on click, Enter, Space, Escape and the Skip button; cleans every timer, listener and pulse class", async () => {
    const { snapshot } = memoryEnding();
    const cards = mountMemoryCards(MEMORY_IDS);
    const needle = mountNeedle();
    const before = JSON.stringify(snapshot);
    const options = {
      getCardElement: (cardId: string) => cards.get(cardId),
    };

    // Click anywhere on the overlay after the second memory beat.
    let audio = audioSpies();
    let onImpact = vi.fn();
    let onTrail = vi.fn();
    let pending = playWakingCeremony(snapshot, { ...options, audio, onImpact, onTrail });
    let overlay = overlayEl();
    const pose = overlay.dataset.pose;
    expect(memoryCard(MEMORY_IDS[0]!).classList.contains("is-tally-pulsing")).toBe(true);
    await vi.advanceTimersByTimeAsync(WAKING_MEMORY_STEP_MS);
    expect(memoryCard(MEMORY_IDS[1]!).classList.contains("is-tally-pulsing")).toBe(true);
    overlay.click();
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    expect(document.querySelectorAll(".is-tally-pulsing")).toHaveLength(0);
    expect(document.getElementById("waking-backdrop")).not.toBeNull();
    expect(document.getElementById("app-root")?.classList.contains(`waking-pose--${pose}`)).toBe(
      true,
    );
    expect(needle.classList.contains("is-settled")).toBe(true);
    // Skipping completes the visual tally silently: no impact/bonus chimes.
    expect(onImpact).not.toHaveBeenCalled();
    expect(audio.playBonusChime).not.toHaveBeenCalled();
    // Two memory beats had already fired before the click; the remaining two
    // are completed silently (no score chime, trail or impact).
    expect(audio.playScoreChime).toHaveBeenCalledTimes(2);
    expect(onTrail).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(snapshot)).toBe(before);
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(document.getElementById("waking-ceremony")).toBeNull();

    // Keyboard skips: Enter, Space and Escape each resolve on the same tick.
    for (const key of ["Enter", " ", "Escape"]) {
      audio = audioSpies();
      pending = playWakingCeremony(snapshot, { ...options, audio });
      overlay = overlayEl();
      expect(overlay.querySelector('[data-action="skip"]')).not.toBeNull();
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
      await pending;
      expect(document.getElementById("waking-ceremony")).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
      expect(document.querySelectorAll(".is-tally-pulsing")).toHaveLength(0);
      expect(document.getElementById("waking-backdrop")).not.toBeNull();
    }

    // The visible Skip button (click bubbles to the overlay) works too.
    pending = playWakingCeremony(snapshot, options);
    document.querySelector<HTMLButtonElement>('#waking-ceremony [data-action="skip"]')?.click();
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    // clearWakingCeremony() (used by App.showSetup) aborts a live ceremony and
    // removes the backdrop + pose marks without running reveal/audio/focus side effects.
    const abortAudio = audioSpies();
    const troubledSnapshot = {
      ...snapshot,
      score: { ...snapshot.score, bright: 5, dark: 20 },
    };
    pending = playWakingCeremony(troubledSnapshot, {
      ...options,
      audio: abortAudio,
    });
    expect(document.getElementById("waking-ceremony")).not.toBeNull();
    expect(document.querySelectorAll(".is-tally-pulsing")).toHaveLength(1);
    clearWakingCeremony();
    await pending;
    expect(abortAudio.awakenSweep).not.toHaveBeenCalled();
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(document.getElementById("waking-backdrop")).toBeNull();
    expect(document.querySelectorAll(".is-tally-pulsing")).toHaveLength(0);
    for (const hostId of ["app-root", "stage"]) {
      const host = document.getElementById(hostId);
      expect(host?.dataset.wakingPose).toBeUndefined();
      expect(host?.classList.contains("waking-pose--peace")).toBe(false);
      expect(host?.classList.contains("waking-pose--troubled")).toBe(false);
      expect(host?.classList.contains("waking-pose--unsure")).toBe(false);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("moves focus into the ceremony, traps Tab and Shift+Tab, and restores focus after skipping", async () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Open ceremony";
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const pending = playWakingCeremony(endingSnapshot({ bright: 22, dark: 7 }));
    const overlay = overlayEl();
    const skip = overlay.querySelector<HTMLButtonElement>('[data-action="skip"]')!;
    expect(document.activeElement).toBe(skip);

    // A second focusable proves the trap wraps in both directions.
    const extra = document.createElement("button");
    extra.textContent = "Extra focusable";
    overlay.appendChild(extra);
    const tab = (target: HTMLElement, shiftKey = false): KeyboardEvent => {
      const event = new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event;
    };

    // Forward from the first item moves to the second; forward from the last wraps.
    expect(tab(skip).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(extra);
    expect(tab(extra).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(skip);
    // Shift+Tab from the first item wraps to the last.
    expect(tab(skip, true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(extra);
    extra.remove();
    skip.focus();

    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("restores focus after the ceremony auto-closes, unless the opener is gone", async () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Open ceremony";
    document.body.appendChild(trigger);
    trigger.focus();

    const pending = playWakingCeremony(endingSnapshot({ bright: 22, dark: 7 }));
    expect(document.activeElement).toBe(
      overlayEl().querySelector<HTMLButtonElement>('[data-action="skip"]'),
    );
    await vi.advanceTimersByTimeAsync(WAKING_CEREMONY_MS);
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // If the remembered element left the document while waking, focus is not sent to it.
    const transient = document.createElement("button");
    transient.textContent = "Temporary opener";
    document.body.appendChild(transient);
    transient.focus();
    const second = playWakingCeremony(endingSnapshot({ bright: 22, dark: 7 }));
    transient.remove();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    await second;
    expect(document.activeElement).not.toBe(transient);
  });

  it("renders visible Bright/Dark tallies, beam counts and the contest swing as slot reels while keeping exact text", async () => {
    const memory = ["bmem:0", "dmem:0"];
    const { snapshot, entries, bright, dark } = memoryEnding(memory);
    const [brightEntry, darkEntry] = entries;
    expect(brightEntry?.side).toBe("bright");
    expect(darkEntry?.side).toBe("dark");
    const cards = mountMemoryCards(memory);
    const pending = playWakingCeremony(snapshot, {
      getCardElement: (cardId) => cards.get(cardId),
    });
    const overlay = overlayEl();
    const tallyBright = tallyEl(overlay, "bright");
    const tallyDark = tallyEl(overlay, "dark");
    const brightBeam = overlay.querySelector<HTMLElement>("[data-beam-bright]")!;
    const darkBeam = overlay.querySelector<HTMLElement>("[data-beam-dark]")!;
    const total = totalEl(overlay);

    // t=0: the first memory already rolled its tally counter from the plain "0".
    expect(tallyBright.textContent).toBe(String(brightEntry!.value));
    expect(tallyDark.textContent).toBe("0");
    expect(tallyDark.querySelectorAll(".reel-digit")).toHaveLength(0);
    const firstTallyDigit = tallyBright.querySelector<HTMLElement>(".reel-digit")!;
    expect(firstTallyDigit.dataset.from).toBe("0");
    expect(firstTallyDigit.dataset.to).toBe(String(brightEntry!.value));
    expect(firstTallyDigit.classList.contains("reel-digit--roll")).toBe(true);
    // The beam is still empty during the memory phase.
    expect(brightBeam.textContent).toBe("0");
    expect(darkBeam.textContent).toBe("0");
    expect(total.textContent).toBe("0");

    await vi.advanceTimersByTimeAsync(WAKING_MEMORY_STEP_MS); // 300: dark memory rolls
    expect(tallyDark.textContent).toBe(String(darkEntry!.value));
    const darkDigit = tallyDark.querySelector<HTMLElement>(".reel-digit")!;
    expect(darkDigit.dataset.from).toBe("0");
    expect(darkDigit.dataset.to).toBe(String(darkEntry!.value));
    expect(darkDigit.classList.contains("reel-digit--roll")).toBe(true);

    await vi.advanceTimersByTimeAsync(WAKING_MEMORY_STEP_MS); // 600: Companions resolves
    expect(brightBeam.textContent).toBe("2");
    expect(darkBeam.textContent).toBe("1");
    expect(brightBeam.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("0");
    expect(brightBeam.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe("2");
    expect(darkBeam.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("0");
    expect(darkBeam.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe("1");
    expect(total.textContent).toBe("+5");
    const totalDigit = total.querySelector<HTMLElement>(".reel-digit")!;
    expect(totalDigit.textContent).toBe("5");
    expect(totalDigit.dataset.from).toBe("0");
    expect(totalDigit.dataset.to).toBe("5");
    expect(total.firstChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(total.firstChild?.textContent).toBe("+");
    expect(tallyBright.textContent).toBe(String(brightEntry!.value + 5));
    expect(tallyBright.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe(
      String(brightEntry!.value),
    );
    expect(tallyBright.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe(
      String(brightEntry!.value + 5),
    );

    await vi.advanceTimersByTimeAsync(WAKING_CONTEST_STEP_MS); // 1020: Memories resolves
    expect(total.textContent).toBe("0");
    expect(total.dataset.sign).toBe("zero");
    const resetDigit = total.querySelector<HTMLElement>(".reel-digit")!;
    expect(resetDigit.dataset.from).toBe("5");
    expect(resetDigit.dataset.to).toBe("0");
    expect(resetDigit.classList.contains("reel-digit--roll")).toBe(true);
    expect(brightBeam.textContent).toBe("1");
    expect(brightBeam.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("2");
    expect(brightBeam.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe("1");
    expect(darkBeam.textContent).toBe("2");
    expect(darkBeam.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("1");
    expect(darkBeam.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe("2");
    expect(tallyDark.textContent).toBe(String(darkEntry!.value + 5));

    await vi.advanceTimersByTimeAsync(WAKING_CONTEST_STEP_MS); // 1440: Places resolves
    expect(total.textContent).toBe("0");
    // Unchanged value → same reel nodes are kept (no restart / duplicate spans).
    expect(total.querySelector<HTMLElement>(".reel-digit")).toBe(resetDigit);
    expect(brightBeam.textContent).toBe("1");
    expect(brightBeam.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("2");
    expect(darkBeam.textContent).toBe("1");
    expect(darkBeam.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("2");
    expect(darkBeam.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe("1");
    expect(overlay.dataset.state).toBe("weighing");

    await vi.advanceTimersByTimeAsync(WAKING_CONTEST_STEP_MS); // 1860: reveal
    expect(overlay.dataset.state).toBe("revealed");
    expect(tallyBright.textContent).toBe(String(bright));
    expect(tallyDark.textContent).toBe(String(dark));
    expect(overlay.querySelector("[data-final-score]")?.textContent).toBe(
      `Bright ${bright} · Dark ${dark}`,
    );
    expect(overlay.querySelector("[data-final]")?.getAttribute("aria-hidden")).toBe("false");

    await vi.advanceTimersByTimeAsync(WAKING_HOLD_MS); // 2660 total
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    // Reels schedule no JS timers of their own.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("scales 300/420/800 beats by the 1×/2× pacing rate while ?fast stays 8ms per beat", async () => {
    setPacingRate(2);
    expect(wakingTiming(false)).toMatchObject({
      memoryStepMs: 150,
      contestStepMs: 210,
      stepMs: 210,
      holdMs: 400,
      glitchMs: 90,
      totalMs: 1030,
    });
    expect(wakingTiming(false, 3)).toMatchObject({
      memoryStepMs: 150,
      contestStepMs: 210,
      holdMs: 400,
      memoryMs: 450,
      totalMs: 1480,
    });
    expect(wakingTiming(true, 3)).toMatchObject({
      memoryStepMs: 8,
      contestStepMs: 8,
      stepMs: 8,
      holdMs: 8,
      totalMs: 56,
      glitchMs: 8,
    });
    expect(wakingTiming(true).totalMs).toBe(WAKING_FAST_CEREMONY_MS);

    const memory = MEMORY_IDS.slice(0, 3);
    const { snapshot, entries } = memoryEnding(memory);
    const cards = mountMemoryCards(memory);
    let settled = false;
    const pending = playWakingCeremony(snapshot, {
      getCardElement: (cardId) => cards.get(cardId),
    }).then(() => {
      settled = true;
    });
    const overlay = overlayEl();
    expect(overlay.dataset.totalMs).toBe("1480");
    expect(tallyEl(overlay, "bright").textContent).toBe(
      String(memoryTotals(entries, 1).bright),
    );

    await vi.advanceTimersByTimeAsync(149); // still memory 0
    expect(tallyEl(overlay, "bright").textContent).toBe(
      String(memoryTotals(entries, 1).bright),
    );
    await vi.advanceTimersByTimeAsync(1); // 150: memory 1
    expect(tallyEl(overlay, "bright").textContent).toBe(
      String(memoryTotals(entries, 2).bright),
    );
    await vi.advanceTimersByTimeAsync(150); // 300: memory 2
    expect(tallyEl(overlay, "dark").textContent).toBe(String(memoryTotals(entries, 3).dark));

    await vi.advanceTimersByTimeAsync(149); // 449: Companions not yet resolved
    expect(stepEl(overlay, 0).dataset.state).toBe("pending");
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1); // 450: Companions
    expect(stepEl(overlay, 0).dataset.state).toBe("resolved");
    expect(totalEl(overlay).textContent).toBe("+5");

    await vi.advanceTimersByTimeAsync(210); // 660: Memories
    expect(stepEl(overlay, 1).dataset.state).toBe("resolved");
    await vi.advanceTimersByTimeAsync(210); // 870: Places
    expect(stepEl(overlay, 2).dataset.state).toBe("resolved");
    expect(overlay.dataset.state).toBe("weighing");

    await vi.advanceTimersByTimeAsync(209); // 1079
    expect(overlay.dataset.state).toBe("weighing");
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1); // 1080: reveal
    expect(overlay.dataset.state).toBe("revealed");
    expect(overlay.querySelector("[data-outcome]")?.textContent).toBe(snapshot.score.title);

    await vi.advanceTimersByTimeAsync(399); // 1479
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1); // 1480 total
    await pending;
    expect(settled).toBe(true);
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    // `?fast=1` is independent of the player pace.
    setPacingRate(2);
    const fastPending = playWakingCeremony(snapshot, {
      fast: true,
      getCardElement: (cardId) => cards.get(cardId),
    });
    expect(overlayEl().dataset.totalMs).toBe("56");
    await vi.advanceTimersByTimeAsync(55);
    expect(document.getElementById("waking-ceremony")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await fastPending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("opens the unchanged ending dialog with every action after the ceremony resolves", async () => {
    const snapshot = endingSnapshot({ bright: 22, dark: 7 });
    const pending = playWakingCeremony(snapshot, { fast: true });
    await vi.advanceTimersByTimeAsync(wakingTiming(true).totalMs);
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();

    const onDreamAgain = vi.fn();
    const onJournal = vi.fn();
    showEnd(snapshot, { onDreamAgain, onJournal }, { wakingPose: wakingPoseFor(snapshot) });

    const veil = document.getElementById("veil") as HTMLElement;
    const dialog = document.getElementById("dlg") as HTMLElement;
    expect(veil.hidden).toBe(false);
    expect(dialog.querySelector("h2")?.textContent).toBe("You wake at peace");
    expect(dialog.querySelector("p")?.textContent).toBe("The visions have run out.");
    expect(dialog.textContent).toContain("Bright 22, dark 7.");
    expect(dialog.querySelectorAll("ul li").length).toBeGreaterThan(0);
    expect(dialog.querySelector("details summary")?.textContent).toBe("What you carried back");
    expect(dialog.querySelector('[data-action="again"]')?.textContent).toBe("Dream again");
    expect(dialog.querySelector('[data-action="journal"]')?.textContent).toBe("Read the dream journal");
    expect(dialog.dataset.wakingPose).toBe("peace");

    dialog.querySelector<HTMLButtonElement>('[data-action="journal"]')?.click();
    expect(onJournal).toHaveBeenCalledTimes(1);
    expect(veil.hidden).toBe(false); // the callback opens the journal; showEnd does not close it
    dialog.querySelector<HTMLButtonElement>('[data-action="again"]')?.click();
    expect(onDreamAgain).toHaveBeenCalledTimes(1);
    expect(veil.hidden).toBe(true);

    // The old two-argument signature still works and clears any stale pose.
    showEnd(snapshot, { onDreamAgain, onJournal });
    expect(dialog.dataset.wakingPose).toBeUndefined();
    expect(dialog.querySelector('[data-action="again"]')).not.toBeNull();
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
   B. App wiring: ceremony → end dialog → journal return → Dream again
   ───────────────────────────────────────────────────────────────────────────── */

describe("App waking flow", () => {
  beforeEach(() => {
    mountShell({ fullApp: true });
    vi.useFakeTimers();
  });

  interface PrivateApp {
    dream: { snapshot: DreamSnapshot } | null;
    audio: { playWaking(score: Pick<ScoreView, "bright" | "dark">): void };
    showEnd(snapshot: DreamSnapshot, options?: { ceremony?: boolean }): Promise<void>;
  }

  it("plays the ceremony once, then the ending dialog; journal return does not replay it; Dream again clears the backdrop", async () => {
    const app = new App();
    const priv = app as unknown as PrivateApp;
    const snapshot = endingSnapshot({ bright: 22, dark: 7 });
    priv.dream = { snapshot };
    const playWaking = vi.spyOn(priv.audio, "playWaking");

    const ending = priv.showEnd(snapshot);
    expect(document.getElementById("waking-ceremony")).not.toBeNull();
    expect(document.getElementById("veil")?.hidden).toBe(true);
    expect(document.getElementById("dlg")?.children).toHaveLength(0);
    expect(playWaking).toHaveBeenCalledTimes(1);
    expect(playWaking).toHaveBeenCalledWith(snapshot.score);
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--peace")).toBe(true);
    expect(document.getElementById("waking-backdrop")).not.toBeNull();

    await vi.advanceTimersByTimeAsync(WAKING_CEREMONY_MS);
    await ending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(document.getElementById("veil")?.hidden).toBe(false);
    const dialog = document.getElementById("dlg") as HTMLElement;
    expect(dialog.querySelector("h2")?.textContent).toBe("You wake at peace");
    expect(dialog.querySelector("p")?.textContent).toBe("The visions have run out.");
    expect(dialog.querySelector('[data-action="again"]')).not.toBeNull();
    expect(dialog.querySelector('[data-action="journal"]')).not.toBeNull();
    expect(dialog.querySelector("details")?.textContent).toContain("What you carried back");
    expect(dialog.dataset.wakingPose).toBe("peace");
    expect(document.getElementById("waking-backdrop")).not.toBeNull();
    expect(playWaking).toHaveBeenCalledTimes(1);

    // "Read the dream journal" opens the journal; closing it reopens the ending
    // sheet directly — no second ceremony, no second waking stinger.
    dialog.querySelector<HTMLButtonElement>('[data-action="journal"]')?.click();
    expect(document.getElementById("veil")?.hidden).toBe(false);
    expect(document.querySelector("#dlg h2")?.textContent).toBe("Dream journal");
    document.querySelector<HTMLButtonElement>('#dlg [data-action="close"]')?.click();
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(document.querySelector("#dlg h2")?.textContent).toBe("You wake at peace");
    expect(document.querySelector('#dlg [data-action="again"]')).not.toBeNull();
    expect(document.querySelector('#dlg [data-action="journal"]')).not.toBeNull();
    expect(playWaking).toHaveBeenCalledTimes(1);
    expect(document.getElementById("waking-backdrop")).not.toBeNull();

    // "Dream again" returns to a clean setup screen: no backdrop, no pose.
    document.querySelector<HTMLButtonElement>('#dlg [data-action="again"]')?.click();
    expect(document.getElementById("wrap")?.hidden).toBe(true);
    expect(document.getElementById("app")?.hidden).toBe(false);
    expect(document.querySelector("#app h1")?.textContent).toBe("Lucid Dreaming");
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(document.getElementById("waking-backdrop")).toBeNull();
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--peace")).toBe(false);
    expect(document.getElementById("app-root")?.dataset.wakingPose).toBeUndefined();
    expect(document.getElementById("veil")?.hidden).toBe(true);
  });
});

describe("App locked-room peek audio wiring", () => {
  interface PrivateApp {
    dream: ReturnType<typeof createHarness>["dream"] | null;
    audio: DreamAudio;
    handleCardClick(cardId: string): void;
  }

  beforeEach(() => {
    mountShell({ fullApp: true });
  });

  it("submerges for the locked-room pile, resyncs on Close, and leaves the banished pile alone", () => {
    const app = new App();
    const priv = app as unknown as PrivateApp;
    const { dream } = createHarness({ seed: 20261217 });
    priv.dream = dream;
    expect(priv.audio.currentSubconsciousMode).toBe("lucid");

    const lockedId = dream.zones.lockedRoomIdsInOrder[0]!;
    priv.handleCardClick(lockedId);
    expect(priv.audio.currentSubconsciousMode).toBe("submerged");
    expect(document.getElementById("veil")?.hidden).toBe(false);
    expect(document.querySelector("#dlg h2")?.textContent).toBe("The locked room");
    document.querySelector<HTMLButtonElement>('#dlg [data-action="close"]')?.click();
    expect(document.getElementById("veil")?.hidden).toBe(true);
    expect(priv.audio.currentSubconsciousMode).toBe("lucid");

    // The banished pile on its own does not touch the subconscious filter.
    dream.zones.moveToBanished("enemy:boss");
    priv.handleCardClick("enemy:boss");
    expect(priv.audio.currentSubconsciousMode).toBe("lucid");
    expect(document.querySelector("#dlg h2")?.textContent).toBe("Banished cards");
    document.querySelector<HTMLButtonElement>('#dlg [data-action="close"]')?.click();
    expect(priv.audio.currentSubconsciousMode).toBe("lucid");
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
   CSS contract checks (paint lives in spec-rituals.css)
   ───────────────────────────────────────────────────────────────────────────── */

describe("spec-rituals.css contract", () => {
  it("styles setup and persisted board tiers for bright and dark heavy/apex memories", () => {
    expect(CSS).toContain('.rk.b[data-weight-tier="heavy"]');
    expect(CSS).toContain('.rk.b[data-weight-tier="apex"]');
    expect(CSS).toContain('.rk.d[data-weight-tier="heavy"]');
    expect(CSS).toContain('.rk.d[data-weight-tier="apex"]');
    expect(CSS).toContain('#stage .card[data-kind="bmem"][data-weight-tier]');
    expect(CSS).toContain('#stage .card[data-kind="bmem"][data-weight-tier="apex"]');
    expect(CSS).toContain('#stage .card[data-kind="dmem"][data-weight-tier]');
    expect(CSS).toContain('#stage .card[data-kind="dmem"][data-weight-tier="apex"]');
    expect(CSS).toMatch(/data-weight-tier[^{]*\.val\b|data-weight-tier[^}]*\.val\b/);
  });

  it("paints the three waking backdrops with the exact spec colours and effects", () => {
    expect(CSS).toContain("linear-gradient(180deg, #1e293b 0%, #9a3412 45%, #fde68a 100%)");
    expect(CSS).toContain("#090d16");
    expect(CSS).toContain("@keyframes waking-glitch");
    expect(CSS).toContain("180ms");
    expect(CSS).toContain(".waking-fog i");
    expect(CSS).toMatch(/\.waking-fog i\s*\{[^}]*opacity:\s*0\.35/);
    expect(CSS).toContain("waking-pose--peace");
    expect(CSS).toContain("waking-pose--troubled");
    expect(CSS).toContain("waking-pose--unsure");
    expect(CSS).toContain("waking-backdrop--peace");
    expect(CSS).toContain("waking-backdrop--troubled");
    expect(CSS).toContain("waking-backdrop--unsure");
    expect(CSS).toContain("#waking-backdrop");
    expect(CSS).toContain(".waking-ceremony");
  });

  it("gates its animations behind prefers-reduced-motion: no-preference and never uses flat black", () => {
    expect(CSS).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(CSS).not.toMatch(/#000(?:000)?\b/i);
    expect(CSS).not.toMatch(/rgba?\(\s*0\s*,\s*0\s*,\s*0/);
    expect(CSS).not.toMatch(/:\s*black\b/i);
  });

  it("styles the sequential tally: Bright/Dark counters, memory pips, board pulse and settled banner", () => {
    expect(CSS).toContain(".waking-tallies");
    expect(CSS).toContain(".waking-tally-count__value");
    expect(CSS).toContain(".waking-memory-pip");
    expect(CSS).toContain(".waking-memory-pip.is-active");
    expect(CSS).toContain("#stage .card.is-tally-pulsing");
    expect(CSS).toContain('[data-tally-side="dark"]');
    expect(CSS).toContain("@keyframes waking-card-tally-pulse");
    expect(CSS).toContain("@keyframes waking-pip-pop");
    expect(CSS).toMatch(/\.waking-tally-count__value\.is-popping/);
    expect(CSS).toMatch(/\.waking-beam__bar\s*\{[^}]*transition:\s*transform 0\.36s/s);
    expect(CSS).toMatch(/\.waking-final\s*\{[^}]*visibility:\s*hidden/s);
    expect(CSS).toMatch(
      /\[data-state="revealed"\]\s*\.waking-final\s*\{[^}]*visibility:\s*visible/s,
    );
    // Reduced-motion override keeps static highlights but drops the motion.
    expect(CSS).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.waking-beam__bar[\s\S]*?transition:\s*none/s,
    );
    expect(CSS).toContain('data-reduced-motion="true"');
  });
});
