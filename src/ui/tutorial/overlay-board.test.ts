// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dream } from "../../game/dream";
import { HeadlessHost } from "../../game/headless-host";
import type { DreamAnswer, DreamChoice, DreamSnapshot } from "../../game/types";
import { Board } from "../board";
import { TutorialDirector } from "./director";
import { TutorialOverlay } from "./overlay";
import { TUTORIAL_PRESET } from "./preset";
import { TUTORIAL_STEPS } from "./script";

/**
 * Integration coverage for the overlay against the REAL Board + engine-like
 * DOM: HUD anchors, score text, focus, score-preview badges at the Step 3
 * Embrace picker, reset re-attachment and full teardown.
 */

function mountShell(): void {
  document.body.innerHTML =
    '<div id="app-root"><main id="app"></main>' +
    '<div id="wrap">' +
    '<div id="contest-scale-bar" class="contest-scale-bar" role="region" aria-label="Contest scale"></div>' +
    '<div id="stage"></div>' +
    '<div class="row" id="ctl" role="group" aria-label="Turn controls">' +
    '<button class="go" id="bEnd"><span id="end-turn-btn">End turn</span></button>' +
    '<button id="bJour">Dream journal</button>' +
    "</div></div></div>" +
    '<div id="veil" hidden><div id="dlg" class="box" role="dialog" aria-modal="true"></div></div>';
}

interface PickGate {
  request: DreamChoice | null;
  resolve: ((answer: DreamAnswer) => void) | null;
}

function makeTutorial(): { dream: Dream; gate: PickGate; snapshot: () => DreamSnapshot } {
  const gate: PickGate = { request: null, resolve: null };
  let dream!: Dream;
  const host = new HeadlessHost(
    () => dream.snapshot,
    (request) =>
      new Promise<DreamAnswer>((resolve) => {
        gate.request = request;
        gate.resolve = resolve;
      }),
  );
  dream = new Dream({
    ranks: TUTORIAL_PRESET.ranks,
    host,
    tutorialPreset: {
      seed: TUTORIAL_PRESET.seed,
      ranks: {
        bright: [...TUTORIAL_PRESET.ranks.bright],
        dark: [...TUTORIAL_PRESET.ranks.dark],
      },
      locationIds: [...TUTORIAL_PRESET.locationIds],
      visionIds: [...TUTORIAL_PRESET.visionIds],
    },
  });
  return { dream, gate, snapshot: () => dream.snapshot };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

const disposers: Array<() => void> = [];

beforeEach(() => {
  mountShell();
});

afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function mount(director: TutorialDirector, onExit = vi.fn()) {
  const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
  const overlay = new TutorialOverlay({
    director,
    board,
    root: document.getElementById("wrap")!,
    onExit,
  });
  const dispose = (): void => {
    overlay.destroy();
    board.stopAmbient();
    if (director.active) director.stop();
  };
  disposers.push(dispose);
  return { board, overlay, onExit };
}

describe("TutorialOverlay + real Board — HUD anchors and score", () => {
  it("creates every tutorial HUD anchor, keeps #wrap's first child, and updates the score HUD from sync", async () => {
    const { dream } = makeTutorial();
    const director = new TutorialDirector();
    const { board, overlay } = mount(director);
    director.start();
    await dream.start();
    board.resetView();
    board.sync(dream.snapshot);
    overlay.show();

    // #wrap's first element child is still the contest bar (never wrapped/replaced).
    expect(document.getElementById("wrap")!.firstElementChild?.id).toBe("contest-scale-bar");

    const scoreHud = document.getElementById("score-hud")!;
    expect(scoreHud.textContent).toBe("Bright 0 · Dark 0");
    expect(scoreHud.closest("#wrap")).not.toBeNull();
    expect(scoreHud.classList.contains("tutorial-focus")).toBe(true);

    const memory = document.getElementById("memory-zone")!;
    expect(memory.parentElement?.id).toBe("zMem");
    expect(memory.classList.contains("tutorial-focus")).toBe(true);
    expect(memory.parentElement?.classList.contains("zone")).toBe(true);

    expect(document.getElementById("locked-room-zone")?.parentElement?.id).toBe("zRoom");
    expect(document.getElementById("contest-hud")?.parentElement?.id).toBe("contest-scale-bar");
    expect(document.getElementById("end-turn-btn")?.textContent).toBe("End turn");

    // #acts still carries Board's exact default markup, wrapped by #ap-counter.
    const acts = document.getElementById("acts")!;
    const wrapper = document.getElementById("ap-counter")!;
    expect(wrapper.parentElement).toBe(acts);
    expect(wrapper.textContent).toBe("Actions left 3●●●");
    expect(acts.innerHTML).toBe(
      '<span id="ap-counter" class="tutorial-hud-anchor tutorial-ap-anchor">' +
        'Actions left <b>3</b>●●●<span class="e"></span></span>',
    );

    // Step 2 means #ap-counter + ability:embrace are focused.
    director.manualNext();
    expect(wrapper.classList.contains("tutorial-focus")).toBe(true);
    expect(document.getElementById("score-hud")!.classList.contains("tutorial-focus")).toBe(false);
    expect(
      document
        .querySelector('[data-actor-id="ability:embrace"]')
        ?.classList.contains("tutorial-focus"),
    ).toBe(true);

    // A sync that changes the score updates the HUD text (0/0 -> 11/0 after Embrace).
    const updated: DreamSnapshot = {
      ...dream.snapshot,
      score: { ...dream.snapshot.score, bright: 11, dark: 0 },
    };
    board.sync(updated);
    expect(document.getElementById("score-hud")!.textContent).toBe("Bright 11 · Dark 0");
    // After the re-sync the AP wrapper is re-established exactly once.
    expect(document.querySelectorAll("#ap-counter")).toHaveLength(1);
    expect(document.getElementById("ap-counter")!.textContent).toBe("Actions left 3●●●");
  });

  it("re-establishes the backdrop, anchors and AP wrapper after board.resetView() rebuilds #stage", async () => {
    const { dream } = makeTutorial();
    const director = new TutorialDirector();
    const { board, overlay } = mount(director);
    director.start();
    await dream.start();
    board.resetView();
    board.sync(dream.snapshot);
    overlay.show();
    expect(document.getElementById("memory-zone")).not.toBeNull();

    board.resetView();
    // Backdrop is re-attached by the reset listener immediately (before the next sync).
    expect(document.querySelector("#stage .tutorial-backdrop")).not.toBeNull();
    expect(document.getElementById("memory-zone")).toBeNull();

    board.sync(dream.snapshot);
    expect(document.getElementById("memory-zone")?.parentElement?.id).toBe("zMem");
    expect(document.getElementById("locked-room-zone")?.parentElement?.id).toBe("zRoom");
    expect(document.getElementById("ap-counter")?.parentElement?.id).toBe("acts");
    expect(document.querySelector(".tutorial-coach-panel")).not.toBeNull();
  });

  it("leaves no tutorial artifacts and restores Board's default #acts markup on destroy", async () => {
    const { dream } = makeTutorial();
    const director = new TutorialDirector();
    const { board, overlay } = mount(director);
    director.start();
    await dream.start();
    board.resetView();
    board.sync(dream.snapshot);
    overlay.show();
    expect(document.getElementById("ap-counter")).not.toBeNull();

    overlay.destroy();

    expect(document.querySelector(".tutorial-backdrop")).toBeNull();
    expect(document.querySelector(".tutorial-coach-panel")).toBeNull();
    expect(document.querySelector(".tutorial-focus")).toBeNull();
    expect(document.querySelector(".score-preview-badge")).toBeNull();
    expect(document.getElementById("score-hud")).toBeNull();
    expect(document.getElementById("memory-zone")).toBeNull();
    expect(document.getElementById("locked-room-zone")).toBeNull();
    expect(document.getElementById("contest-hud")).toBeNull();
    expect(document.getElementById("ap-counter")).toBeNull();
    expect(document.getElementById("acts")!.innerHTML).toBe(
      'Actions left <b>3</b>●●●<span class="e"></span>',
    );
    // The stable End Turn anchor survives; the board chrome is intact.
    expect(document.getElementById("bEnd")?.textContent).toBe("End turn");
    expect(document.getElementById("end-turn-btn")).not.toBeNull();

    // No listeners left behind: a later sync creates nothing.
    director.stop();
    director.start();
    board.sync(dream.snapshot);
    expect(document.querySelector(".tutorial-coach-panel")).toBeNull();
    expect(document.getElementById("score-hud")).toBeNull();
  });
});

describe("TutorialOverlay + real Board — Step 3 score preview badge", () => {
  it("shows +6 Bright / Memories Contest: 0 → +5 / +11 Bright total for bmem:5 and removes it after the pick", async () => {
    const { dream } = makeTutorial();
    const director = new TutorialDirector();
    const { board, overlay } = mount(director);
    director.start();
    await dream.start();
    board.resetView();
    board.sync(dream.snapshot);
    overlay.show();

    // Step 1 -> 2 (Continue). The scene is the real preset deal after tree.enter:
    // bmem:5 (value 6), enemy:roommate, dmem:2; memory [] and score 0/0.
    director.manualNext();
    expect(director.canClickActor("ability:embrace"), "step 2 allows Embrace").toBe(true);
    expect(dream.snapshot.zones.scene).toEqual(["bmem:5", "enemy:roommate", "dmem:2"]);

    // BrowserHost.pickOnBoard sets selectionIds/selectionTitle and calls
    // board.sync(); T4 calls promptOpened("board") when the picker opens.
    board.selectionIds = new Set(["bmem:5", "enemy:roommate", "dmem:2"]);
    board.selectionTitle = "Embrace which card?";
    board.sync(dream.snapshot);
    // Before the step advance the picker is open while Step 1 is still current;
    // no allow-list applies there, so every candidate is badged (general preview).
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(3);
    director.promptOpened("board");
    await flush();

    // Real pre-Embrace state: 0/0 with bmem:5 = 6 in the scene. Step 3 allows
    // only bmem:5, so only its badge may exist (forbidden candidates lose the
    // misleading +7/+8 Dark totals).
    expect(director.currentStep?.id).toBe("claim-the-memory");
    expect(dream.snapshot.score.bright).toBe(0);
    expect(dream.snapshot.cards["bmem:5"]?.v).toBe(6);
    expect(document.querySelectorAll("#stage .card.cand")).toHaveLength(3);

    const badges = Array.from(document.querySelectorAll<HTMLElement>(".score-preview-badge"));
    expect(badges).toHaveLength(1);
    expect(badges[0]?.dataset.previewTarget).toBe("bmem:5");
    expect(
      document.querySelector('#stage .card[data-card-id="enemy:roommate"] .score-preview-badge'),
    ).toBeNull();
    expect(
      document.querySelector('#stage .card[data-card-id="dmem:2"] .score-preview-badge'),
    ).toBeNull();
    const card = document.querySelector<HTMLElement>('#stage .card[data-card-id="bmem:5"]')!;
    const badge = card.querySelector<HTMLElement>(".score-preview-badge")!;
    expect(badge).not.toBeNull();
    expect(badge.textContent).toContain("+6 Bright");
    expect(badge.textContent).toContain("Memories Contest: 0 → +5");
    expect(badge.textContent).toContain("+11 Bright total");
    expect(badge.dataset.brightDelta).toBe("+6");
    expect(badge.dataset.brightTotal).toBe("+11");
    expect(badge.getAttribute("aria-hidden")).toBe("true");

    // Step 3 spotlight: the bmem:5 card and the single allowed preview badge.
    expect(card.classList.contains("tutorial-focus")).toBe(true);
    expect(badge.classList.contains("tutorial-focus")).toBe(true);
    expect(document.querySelectorAll(".score-preview-badge.tutorial-focus")).toHaveLength(1);

    // The projection's total is the real post-Embrace score (11/0): 6 card
    // value + the +5 Memories contest (T1's immediate-Embrace preview fix).
    expect(badge.dataset.brightTotal).toBe("+11");

    // BrowserHost.finishSelection() clears the selection and renders.
    board.selectionIds = null;
    board.selectionTitle = null;
    board.sync(dream.snapshot);
    await flush();
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(0);
    // Step 3 is still current until T4 reports ACTOR_PLAYED after play resolves.
    expect(card.classList.contains("tutorial-focus")).toBe(true);

    director.actorPlayed("ability:embrace");
    expect(director.currentStep?.id).toBe("push-back-threats");
    expect(card.classList.contains("tutorial-focus")).toBe(false);
    expect(
      document
        .querySelector('[data-actor-id="ability:fight"]')
        ?.classList.contains("tutorial-focus"),
    ).toBe(true);
    // A sync with the real post-Embrace score (11/0) updates the HUD.
    board.selectionIds = null;
    board.selectionTitle = null;
    board.sync({
      ...dream.snapshot,
      score: { ...dream.snapshot.score, bright: 11, dark: 0 },
    });
    expect(document.getElementById("score-hud")!.textContent).toBe("Bright 11 · Dark 0");
  });

  it("removes stale badges when a non-targeting picker (Fight) opens on a later step", async () => {
    const { dream, gate } = makeTutorial();
    const director = new TutorialDirector();
    const { board, overlay } = mount(director);
    director.start();
    await dream.start();
    board.resetView();
    board.sync(dream.snapshot);
    overlay.show();

    // Step 3 picker mocked directly on a fresh scene: badges render.
    board.selectionIds = new Set(["bmem:5", "enemy:roommate", "dmem:2"]);
    board.selectionTitle = "Embrace which card?";
    board.sync(dream.snapshot);
    overlay.sync(dream.snapshot);
    await flush();
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(3);

    // Swap to a non-targeting selection: Push which card farthest from you?
    board.selectionIds = new Set(["enemy:roommate", "dmem:2"]);
    board.selectionTitle = "Push which card farthest from you?";
    board.sync(dream.snapshot);
    await flush();
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(0);
    expect(gate.request).toBeNull();
  });

  it("never shows score badges outside a tutorial overlay or after stop", async () => {
    const { dream } = makeTutorial();
    const director = new TutorialDirector();
    const { board, overlay } = mount(director);
    director.start();
    await dream.start();
    board.resetView();
    board.sync(dream.snapshot);
    overlay.show();

    board.selectionIds = new Set(["bmem:5", "enemy:roommate", "dmem:2"]);
    board.selectionTitle = "Embrace which card?";
    board.sync(dream.snapshot);
    await flush();
    expect(document.querySelectorAll(".score-preview-badge").length).toBeGreaterThan(0);

    director.stop();
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(0);
    // A board sync after the tutorial stopped must not resurrect anything.
    board.sync(dream.snapshot);
    await flush();
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(0);
    expect(document.querySelector(".tutorial-coach-panel")).toBeNull();
  });
});

describe("TutorialOverlay + real Board — keyboard escape hatch is not an exit", () => {
  it("keeps the tutorial active on Escape (ticket 04 owns the strict gate)", async () => {
    const { dream } = makeTutorial();
    const director = new TutorialDirector();
    const { board, overlay, onExit } = mount(director);
    director.start();
    await dream.start();
    board.resetView();
    board.sync(dream.snapshot);
    overlay.show();

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(onExit).not.toHaveBeenCalled();
    expect(director.active).toBe(true);
    expect(director.currentStep?.id).toBe(TUTORIAL_STEPS[0]!.id);
  });
});
