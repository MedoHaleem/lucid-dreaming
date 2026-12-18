// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DreamCue, DreamSnapshot } from "../../game/types";
import { TutorialDirector } from "./director";
import { TutorialOverlay } from "./overlay";
import { TUTORIAL_STEPS, type TutorialStep } from "./script";

/** Minimal shell mirroring the real index.html board chrome. */
function mountShell(): { stage: HTMLDivElement; wrap: HTMLDivElement } {
  document.body.innerHTML =
    '<div id="app-root"><main id="app"></main>' +
    '<div id="wrap">' +
    '<div id="contest-scale-bar" class="contest-scale-bar"></div>' +
    '<div id="stage"></div>' +
    '<div class="row" id="ctl" role="group" aria-label="Turn controls">' +
    '<button class="go" id="bEnd"><span id="end-turn-btn">End turn</span></button>' +
    '<button id="bJour">Dream journal</button>' +
    "</div></div></div>" +
    '<div id="veil" hidden><div id="dlg" class="box" role="dialog" aria-modal="true"></div></div>';
  return {
    stage: document.getElementById("stage") as HTMLDivElement,
    wrap: document.getElementById("wrap") as HTMLDivElement,
  };
}

/**
 * A tiny stand-in for Board that exposes the exact three subscription hooks the
 * overlay uses plus selection state. Tests fire sync/reset/cue by hand.
 */
class FakeBoard {
  selectionIds: ReadonlySet<string> | null = null;
  selectionTitle: string | null = null;
  syncListeners: Array<(snapshot: DreamSnapshot) => void> = [];
  resetListeners: Array<() => void> = [];
  cueListeners: Array<(cue: DreamCue, snapshot: DreamSnapshot) => void> = [];
  elementFor = (_cardId: string): HTMLDivElement | undefined => undefined;

  addSyncListener(listener: (snapshot: DreamSnapshot) => void): () => void {
    this.syncListeners.push(listener);
    return () => {
      this.syncListeners = this.syncListeners.filter((item) => item !== listener);
    };
  }

  addResetListener(listener: () => void): () => void {
    this.resetListeners.push(listener);
    return () => {
      this.resetListeners = this.resetListeners.filter((item) => item !== listener);
    };
  }

  addCueListener(listener: (cue: DreamCue, snapshot: DreamSnapshot) => void): () => void {
    this.cueListeners.push(listener);
    return () => {
      this.cueListeners = this.cueListeners.filter((item) => item !== listener);
    };
  }

  emitSync(snapshot: DreamSnapshot): void {
    for (const listener of [...this.syncListeners]) listener(snapshot);
  }

  emitReset(): void {
    for (const listener of [...this.resetListeners]) listener();
  }

  emitCue(cue: DreamCue): void {
    for (const listener of [...this.cueListeners]) listener(cue, {} as DreamSnapshot);
  }
}

/** A director that starts on one chosen real script step (for step 14 etc.). */
function singleStepDirector(step: TutorialStep): TutorialDirector {
  return new TutorialDirector([step]);
}

function mountOverlay(director: TutorialDirector, onExit = vi.fn()) {
  const { stage, wrap } = mountShell();
  const board = new FakeBoard();
  const overlay = new TutorialOverlay({
    director,
    board: board as never,
    root: wrap,
    onExit,
  });
  return { overlay, board, stage, wrap, onExit };
}

const overlays: TutorialOverlay[] = [];
const directors: TutorialDirector[] = [];

function track<T extends TutorialOverlay>(overlay: T): T {
  overlays.push(overlay);
  return overlay;
}

function trackDirector<T extends TutorialDirector>(director: T): T {
  directors.push(director);
  return director;
}

function press(keyValue: string, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: keyValue, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  for (const overlay of overlays.splice(0).reverse()) overlay.destroy();
  for (const director of directors.splice(0)) if (director.active) director.stop();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("TutorialOverlay — coach panel", () => {
  it("renders the step pill, title, trusted body HTML and the Exit Tutorial button on start", () => {
    const director = trackDirector(new TutorialDirector());
    const { overlay, onExit } = mountOverlay(director);
    track(overlay);

    director.start();
    overlay.show();

    const panel = document.querySelector<HTMLElement>(".tutorial-coach-panel");
    expect(panel).not.toBeNull();
    expect(panel?.querySelector(".tutorial-step-pill")?.textContent).toBe("Step 1 of 14");
    expect(panel?.querySelector(".tutorial-coach-title")?.textContent).toBe(
      "Welcome to Lucid Dreaming",
    );
    const body = panel?.querySelector<HTMLElement>(".tutorial-coach-body");
    expect(body?.getAttribute("aria-live")).toBe("polite");
    expect(body?.innerHTML).toContain("<b>Memory</b>");
    expect(panel?.querySelector(".tutorial-continue")?.textContent).toBe("Continue →");

    const exit = panel?.querySelector<HTMLButtonElement>(".tutorial-exit");
    expect(exit?.textContent).toBe("Exit Tutorial");
    expect(exit?.getAttribute("aria-label")).toBe("Exit Tutorial to Main Menu");
    exit?.click();
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("only shows Continue when the step allows manual next, and Continue advances via the director", () => {
    const director = trackDirector(new TutorialDirector());
    const { overlay } = mountOverlay(director);
    track(overlay);
    director.start();
    overlay.show();

    expect(document.querySelector(".tutorial-continue")).not.toBeNull();
    (document.querySelector(".tutorial-continue") as HTMLButtonElement).click();
    expect(director.state.stepNumber).toBe(2);
    expect(document.querySelector(".tutorial-step-pill")?.textContent).toBe("Step 2 of 14");
    expect(document.querySelector(".tutorial-continue")).toBeNull();
    expect(document.querySelector(".tutorial-coach-title")?.textContent).toBe(
      "Action Points & Embrace",
    );
  });

  it("Enter and Space advance manual steps but are ignored on gated steps and when a button is focused", () => {
    const director = trackDirector(new TutorialDirector());
    const { overlay } = mountOverlay(director);
    track(overlay);
    director.start();
    overlay.show();

    press("Enter");
    expect(director.state.stepNumber).toBe(2);

    // Step 2 is not a manual-next step: Enter and Space do nothing.
    press("Enter");
    press(" ");
    expect(director.state.stepNumber).toBe(2);

    // A focused button owns its own Enter/Space activation.
    const exit = document.querySelector<HTMLButtonElement>(".tutorial-exit")!;
    exit.focus();
    press("Enter", exit);
    expect(director.state.stepNumber).toBe(2);

    // Escape never advances or exits the tutorial by itself.
    press("Escape");
    expect(director.state.stepNumber).toBe(2);
  });

  it("advances a manual step with Space and removes itself when the tutorial finishes", () => {
    const director = trackDirector(singleStepDirector(TUTORIAL_STEPS[10]!));
    const { overlay } = mountOverlay(director);
    track(overlay);
    director.start();
    overlay.show();
    expect(document.querySelector(".tutorial-step-pill")?.textContent).toBe("Step 11 of 14");
    press(" ");
    expect(director.finished).toBe(true);
    expect(document.querySelector(".tutorial-coach-panel")).toBeNull();
    expect(document.querySelector(".tutorial-backdrop")).toBeNull();
    expect(document.querySelector(".tutorial-focus")).toBeNull();
  });

  it("hides the overlay when stopped and can be shown again on a replay", () => {
    const director = trackDirector(new TutorialDirector());
    const { overlay, stage } = mountOverlay(director);
    track(overlay);
    director.start();
    overlay.show();
    expect(document.querySelector(".tutorial-coach-panel")).not.toBeNull();

    director.stop();
    expect(document.querySelector(".tutorial-coach-panel")).toBeNull();
    expect(stage.querySelector(".tutorial-backdrop")).toBeNull();

    director.start();
    overlay.show();
    expect(document.querySelector(".tutorial-coach-panel")).not.toBeNull();
    expect(document.querySelector(".tutorial-step-pill")?.textContent).toBe("Step 1 of 14");
  });
});

describe("TutorialOverlay — spotlight focus", () => {
  it("applies .tutorial-focus to every matching target and removes it on step change and stop", () => {
    const director = trackDirector(new TutorialDirector());
    const { overlay, stage } = mountOverlay(director);
    track(overlay);

    stage.innerHTML =
      '<div id="score-hud"></div><div id="zMem" class="zone"><span id="memory-zone"></span></div>' +
      '<div class="card" data-card-id="bmem:5"></div>';

    director.start();
    overlay.show();

    const score = document.getElementById("score-hud")!;
    const memory = document.getElementById("memory-zone")!;
    expect(score.classList.contains("tutorial-focus")).toBe(true);
    expect(memory.classList.contains("tutorial-focus")).toBe(true);

    director.manualNext(); // step 2: #ap-counter + ability:embrace
    expect(score.classList.contains("tutorial-focus")).toBe(false);
    expect(memory.classList.contains("tutorial-focus")).toBe(false);
    const embrace = document.createElement("div");
    embrace.dataset.actorId = "ability:embrace";
    stage.appendChild(embrace);
    overlay.refreshFocus();
    expect(embrace.classList.contains("tutorial-focus")).toBe(true);

    director.stop();
    expect(document.querySelectorAll(".tutorial-focus")).toHaveLength(0);
    expect(document.querySelector(".tutorial-coach-panel")).toBeNull();
  });

  it("focuses dynamic targets that appear after the step activates, via DOM mutation", async () => {
    // Step 9 spotlights the recruited ally actor, which only exists once the
    // board renders it after recruitment.
    const director = trackDirector(singleStepDirector(TUTORIAL_STEPS[8]!));
    const { overlay } = mountOverlay(director);
    track(overlay);
    director.start();
    overlay.show();
    expect(director.currentStep?.id).toBe("use-your-allies-power");

    const actor = document.createElement("div");
    actor.className = "card";
    actor.dataset.actorId = "ally:angel";
    document.getElementById("stage")!.appendChild(actor);

    // MutationObserver picks the late nodes up on a microtask.
    await Promise.resolve();
    await Promise.resolve();
    expect(actor.classList.contains("tutorial-focus")).toBe(true);
    overlay.refreshFocus();
    expect(document.querySelectorAll(".tutorial-focus")).toHaveLength(1);
  });

  it("focuses a target inside the #dlg modal (e.g. .upgrade-modal) even though it is outside #wrap", () => {
    const director = trackDirector(singleStepDirector(TUTORIAL_STEPS[12]!));
    const { overlay } = mountOverlay(director);
    track(overlay);
    director.start();
    overlay.show();

    const modal = document.createElement("div");
    modal.className = "upgrade-modal";
    document.getElementById("dlg")!.appendChild(modal);
    overlay.refreshFocus();
    expect(modal.classList.contains("tutorial-focus")).toBe(true);

    // Adding the modal after the step is active is also picked up by the observer.
    modal.classList.remove("upgrade-modal");
    overlay.refreshFocus();
    expect(document.querySelectorAll(".tutorial-focus")).toHaveLength(0);
    modal.classList.add("upgrade-modal");
    return Promise.resolve()
      .then(() => Promise.resolve())
      .then(() => {
        expect(modal.classList.contains("tutorial-focus")).toBe(true);
      });
  });
});

describe("TutorialOverlay — nudge and backdrop", () => {
  it("adds .tutorial-coach-nudge for 280ms on each nudge and restarts the timer", () => {
    vi.useFakeTimers();
    const director = trackDirector(new TutorialDirector());
    const { overlay } = mountOverlay(director);
    track(overlay);
    director.start();
    overlay.show();
    const panel = document.querySelector<HTMLElement>(".tutorial-coach-panel")!;

    director.nudge("actor:ability:fight");
    expect(panel.classList.contains("tutorial-coach-nudge")).toBe(true);
    vi.advanceTimersByTime(200);
    director.nudge("actor:ability:fight");
    expect(panel.classList.contains("tutorial-coach-nudge")).toBe(true);
    vi.advanceTimersByTime(200);
    expect(panel.classList.contains("tutorial-coach-nudge")).toBe(true);
    vi.advanceTimersByTime(80);
    expect(panel.classList.contains("tutorial-coach-nudge")).toBe(false);
  });

  it("mounts the backdrop inside #stage and hides it on step 14 / free play", () => {
    const director = trackDirector(singleStepDirector(TUTORIAL_STEPS[13]!));
    const { overlay, stage } = mountOverlay(director);
    track(overlay);
    director.start();
    overlay.show();

    const backdrop = stage.querySelector<HTMLElement>(".tutorial-backdrop");
    expect(backdrop).not.toBeNull();
    expect(backdrop?.classList.contains("is-hidden")).toBe(true);
    // The panel is still present in free play (no Continue; no spotlight).
    expect(document.querySelector(".tutorial-coach-panel")).not.toBeNull();
    expect(document.querySelectorAll(".tutorial-focus")).toHaveLength(0);

    director.stop();
    expect(document.querySelector(".tutorial-backdrop")).toBeNull();
  });

  it("hides the backdrop during dark-turn cues and restores it on the next step", () => {
    vi.useFakeTimers();
    const director = trackDirector(new TutorialDirector());
    const { overlay, board, stage } = mountOverlay(director);
    track(overlay);
    director.start();
    overlay.show();
    const backdrop = stage.querySelector<HTMLElement>(".tutorial-backdrop")!;
    expect(backdrop.classList.contains("is-hidden")).toBe(false);

    board.emitCue({ kind: "turnEnd" });
    expect(backdrop.classList.contains("is-hidden")).toBe(true);
    board.emitCue({ kind: "darkSinge", cardId: "bmem:5" });
    expect(backdrop.classList.contains("is-hidden")).toBe(true);

    // The run advances after the dark turn resolves: the next step shows the dimmer again.
    director.manualNext();
    expect(backdrop.classList.contains("is-hidden")).toBe(false);

    // A stall without a new step eventually restores the dimmer by itself.
    board.emitCue({ kind: "turnEnd" });
    expect(backdrop.classList.contains("is-hidden")).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(backdrop.classList.contains("is-hidden")).toBe(false);
  });

  it("re-attaches the backdrop after the board reset rebuilds #stage", () => {
    const director = trackDirector(new TutorialDirector());
    const { overlay, board, stage } = mountOverlay(director);
    track(overlay);
    director.start();
    overlay.show();

    // Board.resetView() rewrites #stage.innerHTML, then notifies reset listeners.
    stage.innerHTML = '<div id="strip"></div><div id="acts"></div>';
    board.emitReset();
    expect(stage.querySelector(".tutorial-backdrop")).not.toBeNull();
    expect(document.querySelector(".tutorial-coach-panel")).not.toBeNull();
  });
});
