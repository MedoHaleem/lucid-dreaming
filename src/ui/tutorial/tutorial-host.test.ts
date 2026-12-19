// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dream } from "../../game/dream";
import type { DreamSnapshot } from "../../game/types";
import { Board } from "../board";
import { BrowserHost } from "../browser-host";
import { TutorialDirector, type TutorialDirectorEvent } from "./director";
import { TUTORIAL_PRESET } from "./preset";

/**
 * Ticket 04 — BrowserHost + real Dream/Board + real TutorialDirector.
 *
 * Drives the validated 14-step tutorial through the real browser host (no App
 * shell): strict picker/dialog gates, prompt triggers, the Step 6 auto-answered
 * refresh, auto-dismissed summaries, upgrade-modal tagging / UPGRADE_CHOSEN,
 * free play and teardown. App-level launch/ending/CTA coverage lives in
 * `../tutorial-app.test.ts`.
 */

function mountShell(): void {
  document.body.innerHTML =
    '<div id="app-root"><main id="app"></main><div id="wrap">' +
    '<div id="contest-scale-bar" class="contest-scale-bar"></div>' +
    '<div id="stage"></div>' +
    '<div class="row" id="ctl"><button class="go" id="bEnd"><span id="end-turn-btn">End turn</span></button>' +
    '<button id="bJour">Dream journal</button></div>' +
    "</div></div>" +
    '<div id="veil" hidden><div id="dlg" class="box" role="dialog" aria-modal="true"></div></div>';
}

interface MountedTutorial {
  dream: Dream;
  board: Board;
  director: TutorialDirector;
  host: BrowserHost;
  finishes: DreamSnapshot[];
  events: TutorialDirectorEvent[];
  dispose(): void;
}

function mountTutorial(
  options: { summaryAutoDismissMs?: number; fast?: boolean } = {},
): MountedTutorial {
  const finishes: DreamSnapshot[] = [];
  const events: TutorialDirectorEvent[] = [];
  const director = new TutorialDirector();
  director.onChange((event) => events.push(event));
  let dream!: Dream;
  const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
  const host = new BrowserHost({
    board,
    getDream: () => dream,
    onFinished: (snapshot) => {
      finishes.push(snapshot);
    },
    fast: options.fast ?? true,
    director,
    ...(options.summaryAutoDismissMs !== undefined
      ? { summaryAutoDismissMs: options.summaryAutoDismissMs }
      : {}),
  });
  dream = new Dream({
    ranks: TUTORIAL_PRESET.ranks,
    host,
    tutorialPreset: TUTORIAL_PRESET,
  });
  board.resetView();
  board.sync(dream.snapshot);
  return {
    dream,
    board,
    director,
    host,
    finishes,
    events,
    dispose: () => {
      if (director.active) director.stop();
      host.dispose();
      board.stopAmbient();
    },
  };
}

const mounted: MountedTutorial[] = [];

function mount(options: { summaryAutoDismissMs?: number; fast?: boolean } = {}): MountedTutorial {
  const m = mountTutorial(options);
  mounted.push(m);
  return m;
}

async function waitFor(
  predicate: () => boolean,
  label: string,
  timeoutMs = 1500,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out: ${label}`)), ms);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

function buttonTexts(): string[] {
  return [...document.querySelectorAll<HTMLButtonElement>("#dlg button")].map(
    (button) => button.textContent?.trim() ?? "",
  );
}

function optionIds(): string[] {
  return [...document.querySelectorAll<HTMLButtonElement>("#dlg button[data-option-id]")].map(
    (button) => button.dataset.optionId ?? "",
  );
}

function option(optionId: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(
    `#dlg button[data-option-id="${optionId}"]`,
  );
  if (!button) throw new Error(`No option ${optionId} in [#${optionIds().join(", ")}]`);
  return button;
}

function clickOption(optionId: string): void {
  option(optionId).click();
}

/** Start the tutorial and drive the scripted opening through Step 2's continue. */
async function startAtStep2(m: MountedTutorial): Promise<void> {
  m.director.start();
  await m.dream.start();
  expect(m.director.currentStep?.id).toBe("welcome");
  expect(m.director.manualNext()).toBe(true);
  expect(m.director.currentStep?.id).toBe("action-points-embrace");
}

/** Steps 2–7: embrace bmem:5, fight enemy:roommate, auto-refresh Challenge, End Turn. */
async function driveToStep8(m: MountedTutorial): Promise<void> {
  await startAtStep2(m);

  let play = m.dream.play("ability:embrace");
  await waitFor(() => m.board.selectionIds !== null, "embrace picker");
  expect(m.host.handleCardClick("bmem:5")).toBe(true);
  await withTimeout(play, 1000, "embrace play");
  m.director.actorPlayed("ability:embrace");
  expect(m.director.currentStep?.id).toBe("push-back-threats");

  play = m.dream.play("ability:fight");
  await waitFor(() => m.board.selectionIds !== null, "fight picker");
  expect(m.host.handleCardClick("enemy:roommate")).toBe(true);
  await withTimeout(play, 1000, "fight play");
  m.director.actorPlayed("ability:fight");
  expect(m.director.currentStep?.id).toBe("challenge-the-unknown");

  await withTimeout(m.dream.play("ability:challenge"), 1000, "challenge play");
  m.director.actorPlayed("ability:challenge");
  expect(m.director.currentStep?.id).toBe("the-dark-turn");

  await withTimeout(m.dream.endTurn(), 1000, "step 7 endTurn (summaries auto-dismiss)");
  m.director.endTurnResolved();
  expect(m.director.currentStep?.id).toBe("companions-in-the-dream");
}

/** Steps 8–12: help → angel picker → recruit → angel banish → End Turn → Next → Run. */
async function driveFromStep8ToUpgradeDialog(
  m: MountedTutorial,
): Promise<{ runPlay: Promise<void> }> {
  const play = m.dream.play("ability:help");
  await waitFor(() => m.board.selectionIds !== null, "help picker");
  expect([...(m.board.selectionIds ?? [])]).toEqual(["ally:angel", "ally:dad"]);
  m.host.handleCardClick("ally:angel");
  await waitFor(
    () => document.querySelector("#dlg h2")?.textContent === "your Guardian Angel",
    "angel option dialog",
  );
  // Step 8 strict option modal: only [use, recruit]; use is rejected with a
  // nudge and the dialog stays open; no Cancel is rendered at all.
  expect(optionIds()).toEqual(["use", "recruit"]);
  expect(buttonTexts().some((text) => text === "Cancel" || text === "Back")).toBe(false);
  const nudgesBeforeOption = m.director.nudgeCount;
  clickOption("use");
  expect(m.director.nudgeCount).toBe(nudgesBeforeOption + 1);
  expect(m.director.lastNudgeReason).toBe("option:use");
  expect(document.getElementById("veil")?.hidden).toBe(false);
  expect(document.getElementById("dlg")?.querySelector("h2")?.textContent).toBe(
    "your Guardian Angel",
  );
  // Escape is rejected too (nudges, keeps the modal open).
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(m.director.nudgeCount).toBe(nudgesBeforeOption + 2);
  expect(document.getElementById("veil")?.hidden).toBe(false);
  clickOption("recruit");
  await withTimeout(play, 1000, "help play");
  m.director.actorPlayed("ability:help");
  expect(m.director.currentStep?.id).toBe("use-your-allies-power");

  let angelPlay = m.dream.play("ally:angel");
  await waitFor(() => m.board.selectionIds !== null, "banish picker");
  expect([...(m.board.selectionIds ?? [])]).toEqual(["dmem:3"]);
  m.host.handleCardClick("dmem:3");
  await withTimeout(angelPlay, 1000, "angel play");
  m.director.actorPlayed("ally:angel");
  expect(m.director.currentStep?.id).toBe("contests-and-the-locked-room");

  await withTimeout(m.dream.endTurn(), 1000, "step 10 endTurn (summaries auto-dismiss)");
  m.director.endTurnResolved();
  expect(m.director.currentStep?.id).toBe("your-worst-fear");
  expect(m.director.manualNext()).toBe(true);
  expect(m.director.currentStep?.id).toBe("escape-to-grow-stronger");

  const runPlay = m.dream.play("ability:run");
  await waitFor(
    () => document.querySelector("#dlg h2")?.textContent === "You grow stronger",
    "upgrade offer",
  );
  expect(m.director.currentStep?.id).toBe("permanent-upgrade");
  // Wrap in an object: returning the pending promise directly from an async
  // helper would adopt/await it, deadlocking on the open upgrade dialog.
  // Mark the rejection handled for failure/teardown paths; later `await`s and
  // `.rejects` still observe the original rejection.
  void runPlay.catch(() => {});
  return { runPlay };
}

beforeEach(() => {
  mountShell();
});

afterEach(() => {
  for (const m of mounted.splice(0).reverse()) {
    try {
      m.dispose();
    } catch {
      // best effort after a test already disposed it
    }
  }
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("BrowserHost tutorial gating — board pickers", () => {
  it("strict picker rejects off-target cards, outside clicks and Escape with a nudge; only the allowed pick resolves and mutates", async () => {
    const m = mount();
    await startAtStep2(m);
    const cardPicked = vi.spyOn(m.director, "cardPicked");

    const play = m.dream.play("ability:embrace");
    await waitFor(() => m.board.selectionIds !== null, "embrace picker");
    // Step 2 advanced to Step 3 when the board prompt opened.
    expect(m.director.currentStep?.id).toBe("claim-the-memory");
    expect([...(m.board.selectionIds ?? [])]).toEqual(["bmem:5", "enemy:roommate", "dmem:2"]);
    expect(m.board.selectionTitle).toBe("Embrace which card?");
    // Strict pickers force cancelable = false: no "empty space to cancel" hint.
    expect(document.getElementById("strip")?.textContent).toBe("Embrace which card?");
    expect(document.getElementById("strip")?.textContent).not.toContain("cancel");

    let nudges = m.director.nudgeCount;
    const expectNudge = (reason: string): void => {
      nudges += 1;
      expect(m.director.nudgeCount).toBe(nudges);
      expect(m.director.lastNudgeReason).toBe(reason);
      expect(m.board.selectionIds).not.toBeNull();
    };

    // A candidate offered by the engine but not allowed by this step.
    expect(m.host.handleCardClick("enemy:roommate")).toBe(true);
    expectNudge("card:enemy:roommate");

    // A non-candidate card.
    expect(m.host.handleCardClick("ability:fight")).toBe(true);
    expectNudge("card:ability:fight");

    // Clicking empty stage space / backdrop.
    document.getElementById("stage")!.click();
    expectNudge("off-script");

    // Escape must not cancel a strict picker.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expectNudge("off-script");

    // Still pending: no cardPicked trigger, no state mutation, step unchanged.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(m.director.currentStep?.id).toBe("claim-the-memory");
    expect(cardPicked).not.toHaveBeenCalled();
    expect(m.dream.snapshot.zones.memory).toEqual([]);
    expect(m.dream.snapshot.actions.used).toBe(0);

    // Allowed candidate resolves, clears selection/caption and fires cardPicked.
    expect(m.host.handleCardClick("bmem:5")).toBe(true);
    await withTimeout(play, 1000, "embrace play");
    expect(m.director.nudgeCount).toBe(nudges);
    expect(cardPicked).toHaveBeenCalledTimes(1);
    expect(cardPicked).toHaveBeenCalledWith("bmem:5");
    expect(m.board.selectionIds).toBeNull();
    expect(m.board.selectionTitle).toBeNull();
    expect(document.getElementById("strip")?.textContent).toBe("");
    expect(m.dream.snapshot.zones.memory).toEqual(["bmem:5"]);
    expect(m.dream.snapshot.score.bright).toBe(11);
    // Step 3 stays active until the play resolves and App reports ACTOR_PLAYED.
    expect(m.director.currentStep?.id).toBe("claim-the-memory");
    expect(m.director.actorPlayed("ability:embrace")).toBe(true);
    expect(m.director.currentStep?.id).toBe("push-back-threats");
  });

  it("keeps standard cancelable picks and click-to-continue summaries when no director is supplied", async () => {
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    const host = new BrowserHost({
      board,
      getDream: () => null,
      onFinished: () => {},
      fast: true,
    });
    board.resetView();

    // A non-tutorial board pick keeps the old "empty space to cancel" hint and
    // Escape cancels it (no director, no nudge, no lingering selection).
    const picked = host.choose({
      kind: "pickOnBoard",
      title: "Pick a card",
      candidateIds: ["bmem:5"],
      cancelable: true,
    });
    expect([...(board.selectionIds ?? [])]).toEqual(["bmem:5"]);
    expect(document.getElementById("strip")?.textContent).toContain(
      "click an empty space to cancel",
    );
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await expect(picked).resolves.toEqual({ kind: "pickOnBoard", cardId: null });
    expect(board.selectionIds).toBeNull();
    expect(document.getElementById("strip")?.textContent).toBe("");

    // A standard summary still waits for "Go on" (tutorial-only auto-dismiss).
    let done = false;
    const summary = host.present({ type: "summary", lines: ["A line."] });
    void summary.then(() => {
      done = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(done).toBe(false);
    expect(document.querySelector("#dlg h2")?.textContent).toBe(
      "The dream, as you remember it",
    );
    document.querySelector<HTMLButtonElement>('#dlg [data-action="continue"]')?.click();
    await summary;
    expect(done).toBe(true);
    host.dispose();
  });
});

describe("BrowserHost tutorial summary auto-dismiss", () => {
  it("keeps the default summary readable at normal speed (~1200ms), with ?fast immediate and an explicit override winning", async () => {
    vi.useFakeTimers();
    try {
      // Normal speed, default beat: visible at 1000ms and 1199ms, gone by ~1200ms.
      const m = mount({ fast: false });
      const summary = m.host.present({ type: "summary", lines: ["The dream, as you remember it"] });
      expect(document.getElementById("veil")?.hidden).toBe(false);
      expect(document.querySelector("#dlg h2")?.textContent).toBe("The dream, as you remember it");
      await vi.advanceTimersByTimeAsync(1000);
      expect(document.getElementById("veil")?.hidden).toBe(false);
      await vi.advanceTimersByTimeAsync(199);
      expect(document.getElementById("veil")?.hidden).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      await summary;
      expect(document.getElementById("veil")?.hidden).toBe(true);

      // ?fast stays immediate (no timer, no click).
      const fast = mount({ fast: true });
      const fastSummary = fast.host.present({ type: "summary", lines: ["Fast summary"] });
      await fastSummary;
      expect(document.getElementById("veil")?.hidden).toBe(true);

      // Explicit override still wins at normal speed.
      const override = mount({ fast: false, summaryAutoDismissMs: 5000 });
      const held = override.host.present({ type: "summary", lines: ["Held summary"] });
      await vi.advanceTimersByTimeAsync(1400);
      expect(document.getElementById("veil")?.hidden).toBe(false);
      await vi.advanceTimersByTimeAsync(3600);
      await held;
      expect(document.getElementById("veil")?.hidden).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("BrowserHost tutorial gating — Step 6 refresh auto-answer", () => {
  it("answers 'A bright vision. Refresh 1 ability.' silently with embrace and never opens a picker", async () => {
    const m = mount();
    await startAtStep2(m);

    let play = m.dream.play("ability:embrace");
    await waitFor(() => m.board.selectionIds !== null, "embrace picker");
    m.host.handleCardClick("bmem:5");
    await withTimeout(play, 1000, "embrace play");
    m.director.actorPlayed("ability:embrace");

    play = m.dream.play("ability:fight");
    await waitFor(() => m.board.selectionIds !== null, "fight picker");
    m.host.handleCardClick("enemy:roommate");
    await withTimeout(play, 1000, "fight play");
    m.director.actorPlayed("ability:fight");
    expect(m.director.currentStep?.id).toBe("challenge-the-unknown");

    const promptOpened = vi.spyOn(m.director, "promptOpened");
    const cardPicked = vi.spyOn(m.director, "cardPicked");
    const nudgesBefore = m.director.nudgeCount;

    await withTimeout(m.dream.play("ability:challenge"), 1500, "challenge play with auto-refresh");

    // No picker, dialog, nudge or trigger: the refresh prompt never reached the
    // player and was not routed through Step 6's allowedInput.
    expect(m.board.selectionIds).toBeNull();
    expect(m.board.selectionTitle).toBeNull();
    expect(document.getElementById("veil")?.hidden).toBe(true);
    expect(promptOpened).not.toHaveBeenCalledWith("board");
    expect(cardPicked).not.toHaveBeenCalled();
    expect(m.director.nudgeCount).toBe(nudgesBefore);

    // Scripted answer was ability:embrace: embrace rest 0, fight rest 2, challenge rest 1.
    const snapshot = m.dream.snapshot;
    expect(snapshot.zones.scene).toEqual(["dmem:2", "ally:pet"]);
    expect(snapshot.actions.used).toBe(3);
    expect(snapshot.actions.left).toBe(0);
    const rest = Object.fromEntries(snapshot.actors.map((actor) => [actor.id, actor.rest]));
    expect(rest["ability:embrace"]).toBe(0);
    expect(rest["ability:fight"]).toBe(2);
    expect(rest["ability:challenge"]).toBe(1);

    // Step 6 stayed active throughout and advances only on the resolved play.
    expect(m.director.currentStep?.id).toBe("challenge-the-unknown");
    expect(m.director.actorPlayed("ability:challenge")).toBe(true);
    expect(m.director.currentStep?.id).toBe("the-dark-turn");
  });

  it("does NOT auto-answer the same refresh prompt during Step 14 free play", async () => {
    const m = mount();
    m.director.start();
    // Script the director to Step 14 (all triggers are real director triggers).
    m.director.manualNext();
    m.director.promptOpened("board");
    m.director.actorPlayed("ability:embrace");
    m.director.promptOpened("board");
    m.director.actorPlayed("ability:fight");
    m.director.actorPlayed("ability:challenge");
    m.director.endTurnResolved();
    m.director.actorPlayed("ability:help");
    m.director.actorPlayed("ally:angel");
    m.director.endTurnResolved();
    m.director.manualNext();
    m.director.promptOpened("upgrade");
    m.director.upgradeChosen();
    expect(m.director.currentStep?.id).toBe("final-scene-free-play");
    expect(m.director.shouldForceNonCancelable()).toBe(false);

    const pending = m.host.choose({
      kind: "pickOnBoard",
      title: "A bright vision. Refresh 1 ability.",
      candidateIds: ["ability:fight", "ability:embrace"],
      cancelable: false,
    });
    // A real picker opens; the player (not the host) answers it.
    expect(m.board.selectionIds).not.toBeNull();
    expect([...(m.board.selectionIds ?? [])]).toEqual(["ability:fight", "ability:embrace"]);
    expect(m.board.selectionTitle).toBe("A bright vision. Refresh 1 ability.");
    expect(m.host.handleCardClick("ability:embrace")).toBe(true);
    await expect(pending).resolves.toEqual({ kind: "pickOnBoard", cardId: "ability:embrace" });
    expect(m.board.selectionIds).toBeNull();
  });
});

describe("BrowserHost tutorial full flow", () => {
  it("drives steps 1→14 with real triggers: option gating, upgrade-modal + Back, summaries auto-dismiss, GAME_OVER at 53/11", async () => {
    const m = mount();
    const promptOpened = vi.spyOn(m.director, "promptOpened");
    const upgradeChosen = vi.spyOn(m.director, "upgradeChosen");

    // ── Steps 2–7 (board pickers, Step 6 refresh auto-answer, Step 7 summary) ─
    await driveToStep8(m);
    expect(promptOpened.mock.calls.map(([kind]) => kind)).toEqual(["board", "board"]);
    expect(m.director.nudgeCount).toBe(0);
    // Step 7 summary auto-dismissed: two rounds progressed with no user click.
    expect(m.dream.snapshot.round).toBe(2);
    expect(document.getElementById("veil")?.hidden).toBe(true);

    // ── Steps 8–12 through the help picker + option dialog ───────────────────
    const { runPlay } = await driveFromStep8ToUpgradeDialog(m);
    // `your Guardian Angel`: [use, recruit], no Cancel during strict Step 8.
    expect(m.director.currentStep?.id).toBe("permanent-upgrade");

    // ── Step 13: both dialogs are tagged .upgrade-modal; Back is offered only
    // on the ability list and never fires UPGRADE_CHOSEN; any answer allowed.
    const offer = document.getElementById("dlg")!;
    expect(offer.querySelector("h2")?.textContent).toBe("You grow stronger");
    expect(offer.classList.contains("upgrade-modal")).toBe(true);
    expect(optionIds()).toEqual(["upgrade", "ally", "act"]);
    expect(buttonTexts()).toEqual([
      "Upgrade an ability",
      "Add space for another ally",
      "Get +1 action, permanently",
    ]);
    expect(buttonTexts().some((text) => text === "Cancel" || text === "Back")).toBe(false);

    const nudgesBeforeUpgrade = m.director.nudgeCount;
    clickOption("upgrade");
    await waitFor(
      () => document.querySelector("#dlg h2")?.textContent === "Upgrade which ability?",
      "ability list",
    );
    const list = document.getElementById("dlg")!;
    expect(list.classList.contains("upgrade-modal")).toBe(true);
    expect(optionIds()).toEqual(["help", "fight", "embrace", "challenge", "run", "collapse"]);
    const back = [...list.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Back",
    );
    expect(back).toBeTruthy();
    expect(back?.dataset.optionId).toBeUndefined();
    back!.click();

    // Back re-opens "You grow stronger" without completing the upgrade.
    await waitFor(
      () => document.querySelector("#dlg h2")?.textContent === "You grow stronger",
      "re-opened upgrade offer",
    );
    expect(m.director.currentStep?.id).toBe("permanent-upgrade");
    expect(upgradeChosen).not.toHaveBeenCalled();
    expect(m.director.nudgeCount).toBe(nudgesBeforeUpgrade);
    expect(m.dream.snapshot.actors.some((actor) => actor.id === "ability:embrace" && actor.upgraded)).toBe(false);

    clickOption("upgrade");
    await waitFor(
      () => document.querySelector("#dlg h2")?.textContent === "Upgrade which ability?",
      "ability list again",
    );
    clickOption("embrace");
    await withTimeout(runPlay, 2000, "run play through upgrade + home");

    // UPGRADE_CHOSEN fired exactly once, on the engine's upgradeChosen cue
    // (never for Back). Step 14 is ungated and the home final scene exists.
    expect(upgradeChosen).toHaveBeenCalledTimes(1);
    expect(m.director.currentStep?.id).toBe("final-scene-free-play");
    expect(m.director.active).toBe(true);
    expect(m.director.finished).toBe(false);
    expect(m.director.shouldForceNonCancelable()).toBe(false);
    expect(m.director.canClickActor("anything")).toBe(true); // free play never nudges
    expect(m.director.canPickCard("anything")).toBe(true);
    expect(m.board.selectionIds).toBeNull();
    expect(document.getElementById("veil")?.hidden).toBe(true);
    const finalScene = m.dream.snapshot;
    expect(finalScene.round).toBe(4);
    expect(finalScene.zones.activeLocation).toBe("loc:home");
    expect(finalScene.zones.scene).toEqual(["ally:mom", "bmem:7"]);
    expect(finalScene.actors.find((actor) => actor.id === "ability:embrace")?.upgraded).toBe(true);

    // ── Step 14 free play: End Turn ends at 53/11 "You wake at peace" ────────
    const nudgesAtFreePlay = m.director.nudgeCount;
    await withTimeout(m.dream.endTurn(), 2000, "final End Turn");
    expect(m.dream.snapshot.outcome).toEqual({
      why: "The visions have run out.",
      title: "You wake at peace",
    });
    expect(m.dream.snapshot.score).toMatchObject({ bright: 53, dark: 11 });
    expect(m.finishes).toHaveLength(1);
    expect(m.finishes[0]?.score).toMatchObject({ bright: 53, dark: 11 });
    expect(m.finishes[0]?.outcome?.title).toBe("You wake at peace");
    // `finished` drove GAME_OVER; Step 14 → finish, idempotent afterwards.
    expect(m.director.finished).toBe(true);
    expect(m.director.active).toBe(false);
    expect(m.director.currentStep).toBeNull();
    expect(m.director.nudgeCount).toBe(nudgesAtFreePlay);
    expect(m.director.endTurnResolved()).toBe(false);
    expect(m.director.gameOver()).toBe(false);
    expect(m.director.finished).toBe(true);
    expect(m.finishes).toHaveLength(1);
  });
});

describe("BrowserHost teardown joins", () => {
  it("dispose mid-board-picker resolves the engine pick, clears selection, and ignores late events", async () => {
    const m = mount();
    await startAtStep2(m);
    const play = m.dream.play("ability:embrace");
    await waitFor(() => m.board.selectionIds !== null, "embrace picker");

    m.director.stop();
    m.host.dispose();

    await withTimeout(play, 1500, "aborted embrace play should unwind");
    expect(m.board.selectionIds).toBeNull();
    expect(m.board.selectionTitle).toBeNull();
    expect(document.getElementById("strip")?.textContent).toBe("");
    expect(document.getElementById("veil")?.hidden).toBe(true);
    expect(m.finishes).toEqual([]);
    expect(m.director.active).toBe(false);
    expect(m.director.finished).toBe(false);
    // Nothing was mutated or fired by the abort.
    expect(m.dream.snapshot.zones.memory).toEqual([]);
    expect(m.dream.snapshot.actions.used).toBe(0);

    // Late host calls from the abandoned flow are ignored entirely.
    expect(m.host.isDisposed).toBe(true);
    expect(m.host.handleCardClick("bmem:5")).toBe(false);
    await expect(
      m.host.choose({
        kind: "chooseOption",
        title: "Late prompt",
        options: [{ id: "x", label: "X" }],
        cancelable: false,
      }),
    ).resolves.toEqual({ kind: "chooseOption", optionId: null });
    await expect(
      m.host.choose({ kind: "pickOnBoard", title: "Late pick", candidateIds: ["bmem:5"], cancelable: false }),
    ).resolves.toEqual({ kind: "pickOnBoard", cardId: null });
    expect(document.getElementById("veil")?.hidden).toBe(true);
    await m.host.present({ type: "render" });
    await m.host.present({ type: "summary", lines: ["Late summary"] });
    await m.host.present({ type: "finished" });
    expect(m.board.selectionIds).toBeNull();
    expect(m.finishes).toEqual([]);
    expect(document.getElementById("veil")?.hidden).toBe(true);
    expect(m.director.currentStep).toBeNull();
  });

  it("dispose mid-option-dialog resolves it as cancelled and unwinds the non-cancelable upgrade ask", async () => {
    const m = mount();
    await driveToStep8(m);
    const { runPlay } = await driveFromStep8ToUpgradeDialog(m);
    expect(document.getElementById("dlg")?.classList.contains("upgrade-modal")).toBe(true);
    expect(document.getElementById("veil")?.hidden).toBe(false);

    m.director.stop();
    m.host.dispose();

    // The engine rejects a null answer to its non-cancelable "You grow stronger"
    // ask; App's token-aware runGame catch swallows it for an exited run.
    await expect(withTimeout(runPlay, 1500, "aborted run play")).rejects.toThrow(
      "Host cancelled a required choice",
    );
    expect(document.getElementById("veil")?.hidden).toBe(true);
    expect(m.director.active).toBe(false);
    expect(m.director.finished).toBe(false);
    expect(m.finishes).toEqual([]);
    expect(m.dream.snapshot.outcome).toBeNull();
    expect(m.dream.snapshot.actors.some((actor) => actor.upgraded)).toBe(false);
  });

  it("dispose mid-summary clears the auto-dismiss timer, closes the veil and lets endTurn unwind", async () => {
    const m = mount({ summaryAutoDismissMs: 5000 });
    await startAtStep2(m);
    let play = m.dream.play("ability:embrace");
    await waitFor(() => m.board.selectionIds !== null, "embrace picker");
    m.host.handleCardClick("bmem:5");
    await withTimeout(play, 1000, "embrace play");
    m.director.actorPlayed("ability:embrace");
    play = m.dream.play("ability:fight");
    await waitFor(() => m.board.selectionIds !== null, "fight picker");
    m.host.handleCardClick("enemy:roommate");
    await withTimeout(play, 1000, "fight play");
    m.director.actorPlayed("ability:fight");
    await withTimeout(m.dream.play("ability:challenge"), 1500, "challenge play");
    m.director.actorPlayed("ability:challenge");
    expect(m.director.currentStep?.id).toBe("the-dark-turn");

    const turn = m.dream.endTurn();
    await waitFor(
      () =>
        document.getElementById("veil")?.hidden === false &&
        document.querySelector("#dlg h2")?.textContent === "The dream, as you remember it",
      "summary dialog",
    );
    expect(document.querySelector('#dlg [data-action="continue"]')).not.toBeNull();

    m.director.stop();
    m.host.dispose();
    await withTimeout(turn, 1500, "endTurn should unwind after summary abort");
    expect(document.getElementById("veil")?.hidden).toBe(true);
    expect(m.finishes).toEqual([]);
    expect(m.board.selectionIds).toBeNull();
    expect(m.director.active).toBe(false);
    expect(m.dream.snapshot.outcome).toBeNull(); // no ending was triggered
    expect(m.director.currentStep).toBeNull();
  });
});
