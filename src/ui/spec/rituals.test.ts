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
  WAKING_HOLD_MS,
  WAKING_STEP_MS,
  wakingPoseFor,
  wakingTiming,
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
  return snapshot;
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
    const { sync } = await mountBoard();

    for (const prefix of ["bmem", "dmem"]) {
      expect(cardEl(`${prefix}:0`).dataset.weightTier).toBeUndefined();
      expect(cardEl(`${prefix}:6`).dataset.weightTier).toBeUndefined();
      expect(cardEl(`${prefix}:7`).dataset.weightTier).toBe("heavy");
      expect(cardEl(`${prefix}:8`).dataset.weightTier).toBe("heavy");
      expect(cardEl(`${prefix}:9`).dataset.weightTier).toBe("apex");
    }
    expect(document.querySelectorAll("#stage .card[data-weight-tier]")).toHaveLength(6);

    // A non-memory card with a high template value must never be tagged.
    const snapshot = structuredClone(createHarness().dream.snapshot);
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

    // Memory pile and scene cards keep their tier (any zone).
    dream.zones.moveToMemory("bmem:7");
    dream.zones.addToScene("bmem:9");
    sync();
    expect(cardEl("bmem:7").dataset.weightTier).toBe("heavy");
    expect(cardEl("bmem:9").dataset.weightTier).toBe("apex");
    // Layer is read-only with respect to the game snapshot.
    const before = JSON.stringify(dream.snapshot);

    // A value change in the run (e.g. drafted/drained) does not erase the
    // assigned weight: the tier is keyed on origV, not the live v.
    const altered = structuredClone(dream.snapshot);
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
    board.sync(dream.snapshot);
    ritualsLayer.onSync?.(dream.snapshot, ctx);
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

  it("weighs Companions → Memories → Places, tilts the beam and pops +5 / -5 / 0 into the running total in ~2.9s", async () => {
    const snapshot = endingSnapshot(); // 14 bright / 17 dark → troubled; contests +5, -5, 0
    const before = JSON.stringify(snapshot);
    const audio = {
      awakenSweep: vi.fn(),
      setSubconsciousMode: vi.fn(),
      playProcedural: vi.fn(),
    };
    let settled = false;
    const pending = playWakingCeremony(snapshot, { audio });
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
    expect(overlay.dataset.pose).toBe("troubled");
    expect(overlay.dataset.state).toBe("weighing");

    // Pose marks land on #app-root/#stage; the backdrop is a sibling layer.
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--troubled")).toBe(true);
    expect(document.getElementById("app-root")?.dataset.wakingPose).toBe("troubled");
    expect(document.getElementById("stage")?.classList.contains("waking-pose--troubled")).toBe(true);
    const backdrop = document.getElementById("waking-backdrop") as HTMLElement;
    expect(backdrop.classList.contains("waking-backdrop--troubled")).toBe(true);
    expect(backdrop.getAttribute("aria-hidden")).toBe("true");
    expect(backdrop.querySelector(".waking-glitch")).not.toBeNull();
    expect(document.body.classList.contains("waking-ceremony-open")).toBe(true);

    // First beat: Companions active, beam already leaning toward the bright win.
    expect(overlay.querySelectorAll(".waking-step")).toHaveLength(3);
    expect(stepEl(overlay, 0).querySelector(".waking-step__name")?.textContent).toBe("Companions");
    expect(stepEl(overlay, 1).querySelector(".waking-step__name")?.textContent).toBe("Memories");
    expect(stepEl(overlay, 2).querySelector(".waking-step__name")?.textContent).toBe("Places");
    expect(stepEl(overlay, 0).dataset.state).toBe("active");
    expect(stepEl(overlay, 0).getAttribute("title")).toBe(DEFAULT_CONTESTS[0]!.bonusLine);
    expect(stepEl(overlay, 1).dataset.state).toBe("pending");
    expect(beamEl(overlay).dataset.tilt).toBe("bright");
    expect(beamEl(overlay).dataset.beamContest).toBe("Companions");
    expect(overlay.querySelector("[data-beam-bright]")?.textContent).toBe("2");
    expect(overlay.querySelector("[data-beam-dark]")?.textContent).toBe("1");
    expect(totalEl(overlay).textContent).toBe("0");
    expect(overlay.querySelector("[data-outcome]")?.textContent).toBe("You wake troubled");
    expect(overlay.querySelector("[data-final-score]")?.textContent).toBe("Bright 14 · Dark 17");

    // Troubled audio: submerge at once, gasp back open after the 180ms glitch.
    expect(audio.setSubconsciousMode).toHaveBeenCalledWith("submerged");
    expect(audio.awakenSweep).not.toHaveBeenCalled();
    expect(audio.playProcedural).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS); // 700ms
    expect(audio.awakenSweep).toHaveBeenCalledTimes(1);
    expect(stepEl(overlay, 0).dataset.state).toBe("resolved");
    expect(stepEl(overlay, 0).dataset.result).toBe("+5");
    expect(deltaEl(overlay, 0).textContent).toBe("+5");
    expect(deltaEl(overlay, 0).dataset.delta).toBe("+5");
    expect(totalEl(overlay).textContent).toBe("+5");
    expect(totalEl(overlay).dataset.sign).toBe("pos");
    expect(stepEl(overlay, 1).dataset.state).toBe("active");
    expect(beamEl(overlay).dataset.tilt).toBe("dark");
    expect(beamEl(overlay).dataset.beamContest).toBe("Memories");
    expect(stepEl(overlay, 2).dataset.state).toBe("pending");
    expect(overlay.dataset.state).toBe("weighing");
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS); // 1400ms
    expect(stepEl(overlay, 1).dataset.state).toBe("resolved");
    expect(stepEl(overlay, 1).dataset.result).toBe("-5");
    expect(deltaEl(overlay, 1).textContent).toBe("-5");
    expect(deltaEl(overlay, 1).dataset.delta).toBe("-5");
    expect(totalEl(overlay).textContent).toBe("0");
    expect(totalEl(overlay).dataset.sign).toBe("zero");
    expect(stepEl(overlay, 2).dataset.state).toBe("active");
    expect(beamEl(overlay).dataset.tilt).toBe("tie");
    expect(beamEl(overlay).dataset.beamContest).toBe("Places");
    expect(overlay.dataset.state).toBe("weighing");

    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS); // 2100ms
    expect(stepEl(overlay, 2).dataset.state).toBe("resolved");
    expect(stepEl(overlay, 2).dataset.result).toBe("0");
    expect(deltaEl(overlay, 2).textContent).toBe("0");
    expect(deltaEl(overlay, 2).dataset.delta).toBe("0");
    expect(totalEl(overlay).textContent).toBe("0");
    expect(overlay.dataset.state).toBe("revealed");
    expect(overlay.classList.contains("is-revealed")).toBe(true);
    expect(overlay.querySelector("[data-outcome]")?.textContent).toBe("You wake troubled");
    expect(overlay.querySelector("[data-final-score]")?.textContent).toBe("Bright 14 · Dark 17");
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(WAKING_HOLD_MS); // 2900ms
    await pending;
    expect(settled).toBe(true);
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(overlay.isConnected).toBe(false);
    expect(document.body.classList.contains("waking-ceremony-open")).toBe(false);
    expect(document.getElementById("veil")?.hidden).toBe(true); // App opens the dialog next
    expect(vi.getTimerCount()).toBe(0);

    // Backdrop and pose remain for the ending dialog until App clears them.
    expect(document.getElementById("waking-backdrop")).not.toBeNull();
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--troubled")).toBe(true);

    // Skip listeners are gone once it has settled.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(JSON.stringify(snapshot)).toBe(before);
  });

  it("peaceful wake opens the filter fully, rings one chime and fades in the dawn backdrop", async () => {
    const snapshot = endingSnapshot({
      bright: 22,
      dark: 7,
      contests: [
        contest("Allies and enemies", "allies", "enemies", 3, 1),
        contest("Memories", "bright memories", "dark memories", 2, 0),
        contest("Places", "bright places", "dark places", 1, 1),
      ],
    });
    const audio = {
      awakenSweep: vi.fn(),
      setSubconsciousMode: vi.fn(),
      playProcedural: vi.fn(),
    };
    const pending = playWakingCeremony(snapshot, { audio });
    const overlay = overlayEl();

    expect(overlay.dataset.pose).toBe("peace");
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--peace")).toBe(true);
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

    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS * 2);
    expect(totalEl(overlay).textContent).toBe("+10");
    expect(totalEl(overlay).dataset.sign).toBe("pos");
    expect(deltaEl(overlay, 0).textContent).toBe("+5");
    expect(deltaEl(overlay, 1).textContent).toBe("+5");
    expect(audio.playProcedural).toHaveBeenCalledTimes(1); // no double chime
    expect(audio.awakenSweep).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS + WAKING_HOLD_MS);
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(deltaEl(overlay, 2).textContent).toBe("0");
    expect(overlay.querySelector("[data-final-score]")?.textContent).toBe("Bright 22 · Dark 7");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a tied dream wakes unsure: fog bands, no chime, zero delta throughout", async () => {
    const tied = contest("Allies and enemies", "allies", "enemies", 1, 1);
    const tiedMemories = contest("Memories", "bright memories", "dark memories", 2, 2);
    const tiedPlaces = contest("Places", "bright places", "dark places", 0, 0);
    const snapshot = endingSnapshot({
      bright: 12,
      dark: 12,
      contests: [tied, tiedMemories, tiedPlaces],
    });
    const audio = {
      awakenSweep: vi.fn(),
      setSubconsciousMode: vi.fn(),
      playProcedural: vi.fn(),
    };
    const pending = playWakingCeremony(snapshot, { audio });
    const overlay = overlayEl();

    expect(overlay.dataset.pose).toBe("unsure");
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--unsure")).toBe(true);
    expect(document.getElementById("app-root")?.dataset.wakingPose).toBe("unsure");
    const backdrop = document.getElementById("waking-backdrop") as HTMLElement;
    expect(backdrop.classList.contains("waking-backdrop--unsure")).toBe(true);
    expect(backdrop.querySelectorAll(".waking-fog i")).toHaveLength(3);
    expect(overlay.querySelector("[data-outcome]")?.textContent).toBe("You wake unsure");
    expect(audio.setSubconsciousMode).not.toHaveBeenCalled();
    expect(audio.awakenSweep).not.toHaveBeenCalled();
    expect(audio.playProcedural).not.toHaveBeenCalled();

    expect(beamEl(overlay).dataset.tilt).toBe("tie");
    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS);
    expect(deltaEl(overlay, 0).textContent).toBe("0");
    expect(totalEl(overlay).textContent).toBe("0");
    expect(totalEl(overlay).dataset.sign).toBe("zero");
    expect(beamEl(overlay).dataset.tilt).toBe("tie");
    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS);
    expect(deltaEl(overlay, 1).textContent).toBe("0");
    expect(totalEl(overlay).textContent).toBe("0");
    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS);
    expect(deltaEl(overlay, 2).textContent).toBe("0");
    expect(overlay.dataset.state).toBe("revealed");
    await vi.advanceTimersByTimeAsync(WAKING_HOLD_MS);
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(overlay.querySelector("[data-final-score]")?.textContent).toBe("Bright 12 · Dark 12");
  });

  it("derives pose from score sign, with nightmare jolts always troubled", async () => {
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
    expect(wakingTiming(false)).toMatchObject({ stepMs: 700, holdMs: 800, totalMs: 2900 });
    expect(wakingTiming(true).totalMs).toBeLessThan(1000);
    expect(WAKING_CEREMONY_MS).toBe(2900);
    expect(WAKING_STEP_MS).toBe(700);
    expect(WAKING_HOLD_MS).toBe(800);
    expect(WAKING_CEREMONY_MS).toBe(WAKING_STEP_MS * 3 + WAKING_HOLD_MS);

    // A nightmare reason wins even though the raw score is bright-positive.
    const nightmare = endingSnapshot({
      bright: 30,
      dark: 5,
      why: "YOUR WORST FEAR caught up with you. You jolt awake.",
    });
    const audio = { awakenSweep: vi.fn(), setSubconsciousMode: vi.fn(), playProcedural: vi.fn() };
    const pending = playWakingCeremony(nightmare, { audio });
    expect(overlayEl().dataset.pose).toBe("troubled");
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--troubled")).toBe(true);
    expect(document.getElementById("waking-backdrop")?.classList.contains("waking-backdrop--troubled")).toBe(true);
    expect(audio.setSubconsciousMode).toHaveBeenCalledWith("submerged");
    expect(audio.playProcedural).not.toHaveBeenCalled();
    expect(audio.awakenSweep).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    // Skipping before the 180ms gasp still opens the filter once.
    expect(audio.awakenSweep).toHaveBeenCalledTimes(1);
  });

  it("skips on click, Enter, Space and Escape; skips via the visible Skip button; cleans up every timer and listener", async () => {
    const snapshot = endingSnapshot({ bright: 22, dark: 7 });

    // Click anywhere on the overlay after the first beat.
    let pending = playWakingCeremony(snapshot);
    let overlay = overlayEl();
    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS);
    expect(deltaEl(overlay, 0).textContent).toBe("+5");
    overlay.click();
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    expect(document.getElementById("waking-backdrop")).not.toBeNull();
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--peace")).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(document.getElementById("waking-ceremony")).toBeNull();

    // Keyboard skips: Enter, Space and Escape each resolve on the same tick.
    for (const key of ["Enter", " ", "Escape"]) {
      pending = playWakingCeremony(snapshot);
      overlay = overlayEl();
      expect(overlay.querySelector('[data-action="skip"]')).not.toBeNull();
      window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      await pending;
      expect(document.getElementById("waking-ceremony")).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
      expect(document.getElementById("waking-backdrop")).not.toBeNull();
    }

    // The visible Skip button (click bubbles to the overlay) works too.
    pending = playWakingCeremony(snapshot);
    document.querySelector<HTMLButtonElement>('#waking-ceremony [data-action="skip"]')?.click();
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    // clearWakingCeremony() (used by App.showSetup) aborts a live ceremony and
    // removes the backdrop + pose marks completely.
    pending = playWakingCeremony(snapshot);
    expect(document.getElementById("waking-ceremony")).not.toBeNull();
    clearWakingCeremony();
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(document.getElementById("waking-backdrop")).toBeNull();
    expect(document.getElementById("app-root")?.classList.contains("waking-pose--peace")).toBe(false);
    expect(document.getElementById("app-root")?.dataset.wakingPose).toBeUndefined();
    expect(document.getElementById("stage")?.classList.contains("waking-pose--peace")).toBe(false);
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

  it("fast mode compresses the same three weighings into a few frames", async () => {
    const snapshot = endingSnapshot(); // +5, -5, 0
    const pending = playWakingCeremony(snapshot, { fast: true });
    const overlay = overlayEl();
    expect(overlay.dataset.fast).toBe("true");
    expect(wakingTiming(true).totalMs).toBeLessThan(1000);

    await vi.advanceTimersByTimeAsync(12);
    expect(deltaEl(overlay, 0).textContent).toBe("+5");
    expect(stepEl(overlay, 1).dataset.state).toBe("active");
    await vi.advanceTimersByTimeAsync(12);
    expect(deltaEl(overlay, 1).textContent).toBe("-5");
    expect(stepEl(overlay, 2).dataset.state).toBe("active");
    await vi.advanceTimersByTimeAsync(12);
    expect(deltaEl(overlay, 2).textContent).toBe("0");
    expect(overlay.dataset.state).toBe("revealed");
    expect(document.getElementById("waking-ceremony")).not.toBeNull();

    await vi.advanceTimersByTimeAsync(12);
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("renders the running tally and beam values as CSS slot reels while keeping exact textContent", async () => {
    const pending = playWakingCeremony(endingSnapshot()); // +5, -5, 0
    const overlay = overlayEl();
    const total = totalEl(overlay);
    const bright = overlay.querySelector<HTMLElement>("[data-beam-bright]")!;
    const dark = overlay.querySelector<HTMLElement>("[data-beam-dark]")!;

    // Initial markup is untouched: plain "0" first render, no JS timers.
    expect(total.textContent).toBe("0");
    expect(total.querySelectorAll(".reel-digit")).toHaveLength(0);
    // Beat 1 already activated Companions (2 : 1), rolling the beam from its
    // initial "0" markup.
    expect(bright.textContent).toBe("2");
    expect(dark.textContent).toBe("1");
    expect(bright.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("0");
    expect(bright.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe("2");
    expect(dark.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("0");
    expect(dark.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe("1");

    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS); // 700: +5 resolved, step 2 active
    expect(total.textContent).toBe("+5");
    const totalDigit = total.querySelector<HTMLElement>(".reel-digit")!;
    expect(totalDigit.textContent).toBe("5");
    expect(totalDigit.dataset.from).toBe("0");
    expect(totalDigit.dataset.to).toBe("5");
    expect(totalDigit.classList.contains("reel-digit--roll")).toBe(true);
    expect(totalDigit.style.getPropertyValue("--reel-index")).toBe("0");
    expect(total.firstChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(total.firstChild?.textContent).toBe("+");
    // Beam now previews Memories (step 2): 1 bright / 2 dark, rolling 2→1 and 1→2.
    expect(bright.textContent).toBe("1");
    expect(dark.textContent).toBe("2");
    expect(bright.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("2");
    expect(bright.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe("1");
    expect(bright.querySelector<HTMLElement>(".reel-digit--roll")).not.toBeNull();
    expect(dark.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("1");
    expect(dark.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe("2");

    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS); // 1400: -5 resolved, step 3 active
    expect(total.textContent).toBe("0");
    expect(total.dataset.sign).toBe("zero");
    const resetDigit = total.querySelector<HTMLElement>(".reel-digit")!;
    expect(resetDigit.dataset.from).toBe("5");
    expect(resetDigit.dataset.to).toBe("0");
    expect(resetDigit.classList.contains("reel-digit--roll")).toBe(true);
    // Beam previews Places (1 : 1): bright stays 1 (no re-render), dark rolls 2→1.
    expect(bright.textContent).toBe("1");
    expect(bright.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("2");
    expect(dark.textContent).toBe("1");
    expect(dark.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("2");
    expect(dark.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe("1");

    await vi.advanceTimersByTimeAsync(WAKING_STEP_MS); // 2100: 0 resolved, reveal
    expect(total.textContent).toBe("0");
    // Unchanged value → same reel nodes are kept (no restart / duplicate spans).
    expect(total.querySelector<HTMLElement>(".reel-digit")).toBe(resetDigit);
    expect(overlay.dataset.state).toBe("revealed");
    expect(overlay.querySelector("[data-final-score]")?.textContent).toBe("Bright 14 · Dark 17");

    await vi.advanceTimersByTimeAsync(WAKING_HOLD_MS);
    await pending;
    expect(document.getElementById("waking-ceremony")).toBeNull();
    // Reels schedule no JS timers of their own.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("scales normal beat timing by the 1×/2× pacing rate while ?fast mode stays ~48ms", async () => {
    setPacingRate(2);
    expect(wakingTiming(false)).toEqual({ stepMs: 350, holdMs: 400, totalMs: 1450, glitchMs: 90 });
    expect(wakingTiming(true)).toEqual({ stepMs: 12, holdMs: 12, totalMs: 48, glitchMs: 12 });

    let settled = false;
    const pending = playWakingCeremony(endingSnapshot()).then(() => {
      settled = true;
    });
    const overlay = overlayEl();
    expect(totalEl(overlay).textContent).toBe("0");

    await vi.advanceTimersByTimeAsync(349);
    expect(stepEl(overlay, 0).dataset.state).toBe("active");
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1); // 350ms
    expect(stepEl(overlay, 0).dataset.state).toBe("resolved");
    expect(totalEl(overlay).textContent).toBe("+5");
    expect(stepEl(overlay, 1).dataset.state).toBe("active");

    await vi.advanceTimersByTimeAsync(350); // 700ms
    expect(stepEl(overlay, 1).dataset.state).toBe("resolved");
    expect(totalEl(overlay).textContent).toBe("0");
    expect(stepEl(overlay, 2).dataset.state).toBe("active");

    await vi.advanceTimersByTimeAsync(350); // 1050ms
    expect(stepEl(overlay, 2).dataset.state).toBe("resolved");
    expect(overlay.dataset.state).toBe("revealed");
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(400); // 1450ms total
    await pending;
    expect(settled).toBe(true);
    expect(document.getElementById("waking-ceremony")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    // `?fast=1` is independent of the player pace.
    setPacingRate(2);
    const fastPending = playWakingCeremony(endingSnapshot(), { fast: true });
    await vi.advanceTimersByTimeAsync(48);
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
});
