// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dream } from "../game/dream";
import { createRandom } from "../game/random";
import type { DreamSnapshot, ExpansionConfig, MemoryRanks } from "../game/types";
import { App } from "./app";
import type { DreamAudio } from "./audio";
import type { BrowserHost } from "./browser-host";
import { chooseOption } from "./dialogs";
import { getPacingRate, resetPacingForTests } from "./pacing";
import { TUTORIAL_COMPLETED_KEY } from "./setup";
import type { TutorialDirector } from "./tutorial/director";
import type { TutorialOverlay } from "./tutorial/overlay";

/**
 * Ticket 04 — App wiring for the Guided Tutorial, against the real DOM shell
 * from index.html, the real Dream engine, BrowserHost, Board, TutorialDirector
 * and TutorialOverlay. `?fast` is supplied through happy-dom's URL so waits are
 * skipped and view transitions are synchronous; the waking ceremony stays fast
 * (≈112ms), so these tests wait on user-visible state instead of fixed sleeps.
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

const SHELL = [
  '<div id="page-paint" aria-hidden="true"></div>',
  '<div id="app-root">',
  '<main id="app"></main>',
  '<div id="wrap" hidden>',
  '<div id="stage"></div>',
  '<div class="row" id="ctl" role="group" aria-label="Turn controls">',
  '<button class="go" id="bEnd"><span id="end-turn-btn">End turn</span></button>',
  '<button id="bJour">Dream journal</button>',
  '<button type="button" id="bAudio" aria-pressed="false">Sound: On</button>',
  '<button type="button" id="bSpeed" aria-pressed="false" title="Shorten presentation beats (rules are unchanged)">Speed: 1×</button>',
  "</div></div></div>",
  '<div id="veil" hidden><div id="dlg" class="box" role="dialog" aria-modal="true"></div></div>',
].join("");

interface AppInternals {
  busy: boolean;
  dream: Dream | null;
  director: TutorialDirector | null;
  host: BrowserHost | null;
  overlay: TutorialOverlay | null;
  tutorialRun: boolean;
  audio: { isMuted: boolean };
}

function internals(app: App): AppInternals {
  return app as unknown as AppInternals;
}

function pill(): string {
  return document.querySelector(".tutorial-step-pill")?.textContent?.trim() ?? "";
}

async function waitFor(predicate: () => boolean, label: string, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

async function waitStep(step: number): Promise<void> {
  await waitFor(() => pill() === `Step ${step} of 14`, `step ${step} (pill was "${pill()}")`);
}

async function waitIdle(app: App): Promise<void> {
  await waitFor(() => !internals(app).busy, "app idle");
}

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element ${selector}`);
  return element;
}

async function clickActor(app: App, actorId: string): Promise<void> {
  await waitIdle(app);
  requireElement<HTMLElement>(`[data-actor-id="${actorId}"]`).click();
}

function clickCard(cardId: string): void {
  requireElement<HTMLElement>(`[data-card-id="${cardId}"]`).click();
}

async function clickContinue(app: App): Promise<void> {
  await waitIdle(app);
  requireElement<HTMLButtonElement>('[data-tutorial-action="continue"]').click();
}

async function clickEndTurn(app: App): Promise<void> {
  await waitIdle(app);
  const button = requireElement<HTMLButtonElement>("#bEnd");
  if (button.disabled) throw new Error("End Turn is disabled");
  button.click();
}

async function launchTutorial(): Promise<App> {
  const app = new App();
  apps.push(app);
  requireElement<HTMLButtonElement>('[data-action="tutorial"]').click();
  await waitStep(1);
  // `dream.start()` (the opening deal) is fast but still async: wait until
  // the run is idle before interacting, exactly as a player would.
  await waitIdle(app);
  return app;
}

/**
 * Every App owns document-level listeners, an overlay MutationObserver and
 * per-run hosts; dispose them through the same "return to Title" teardown the
 * UI uses before happy-dom throws the shell away for the next test.
 */
const apps: App[] = [];

function shutdownApps(): void {
  for (const app of apps.splice(0).reverse()) {
    try {
      (app as unknown as { showSetup(transition?: boolean): void }).showSetup();
    } catch {
      // best effort after a failed test
    }
  }
}

/** Steps 1→8 up to and including the "your Guardian Angel" option dialog. */
async function driveToHelpDialog(app: App): Promise<void> {
  await waitStep(1);
  await clickContinue(app);
  await waitStep(2);

  await clickActor(app, "ability:embrace");
  await waitStep(3);
  await waitFor(
    () => Boolean(document.querySelector('[data-card-id="bmem:5"].cand')),
    "embrace picker",
  );
  clickCard("bmem:5");
  await waitStep(4);

  await clickActor(app, "ability:fight");
  await waitStep(5);
  await waitFor(
    () => Boolean(document.querySelector('[data-card-id="enemy:roommate"].cand')),
    "fight picker",
  );
  clickCard("enemy:roommate");
  await waitStep(6);

  await clickActor(app, "ability:challenge");
  await waitStep(7);

  await clickEndTurn(app);
  await waitStep(8);

  await clickActor(app, "ability:help");
  await waitFor(
    () => Boolean(document.querySelector('[data-card-id="ally:angel"].cand')),
    "help picker",
  );
  clickCard("ally:angel");
  await waitFor(
    () => Boolean(document.querySelector('#dlg [data-option-id="recruit"]')),
    "angel option dialog",
  );
}

/** From the Step 8 option dialog to the Step 13 "You grow stronger" offer. */
async function advanceFromHelpToUpgradeOffer(app: App): Promise<void> {
  requireElement<HTMLButtonElement>('#dlg [data-option-id="recruit"]').click();
  await waitStep(9);

  await clickActor(app, "ally:angel");
  await waitFor(
    () => Boolean(document.querySelector('[data-card-id="dmem:3"].cand')),
    "banish picker",
  );
  clickCard("dmem:3");
  await waitStep(10);

  await clickEndTurn(app);
  await waitStep(11);

  await clickContinue(app);
  await waitStep(12);

  await clickActor(app, "ability:run");
  await waitStep(13);
  await waitFor(
    () => Boolean(document.querySelector('#dlg [data-option-id="upgrade"]')),
    "upgrade offer",
  );
}

/** Steps 1→14, choosing Upgrade → Embrace → Make Peace (free play starts). */
async function driveToStep14(app: App): Promise<void> {
  await driveToHelpDialog(app);
  await advanceFromHelpToUpgradeOffer(app);

  const offer = requireElement<HTMLDivElement>("#dlg");
  expect(offer.classList.contains("upgrade-modal")).toBe(true);
  expect(offer.querySelector("h2")?.textContent).toBe("You grow stronger");
  requireElement<HTMLButtonElement>('#dlg [data-option-id="upgrade"]').click();
  await waitFor(
    () => document.querySelector("#dlg h2")?.textContent === "Upgrade which ability?",
    "ability list",
  );
  expect(document.getElementById("dlg")?.classList.contains("upgrade-modal")).toBe(true);
  requireElement<HTMLButtonElement>('#dlg [data-option-id="embrace"]').click();

  await waitStep(14);
  await waitIdle(app);
}

function expectNoTutorialArtifacts(): void {
  const selectors = [
    ".tutorial-coach-panel",
    ".tutorial-coach-nudge",
    ".tutorial-backdrop",
    ".tutorial-focus",
    ".tutorial-active",
    ".tutorial-score-hud",
    ".tutorial-zone-anchor",
    ".tutorial-contest-anchor",
    "#score-hud",
    "#memory-zone",
    "#locked-room-zone",
    "#contest-hud",
    "#ap-counter",
    "#veil .upgrade-modal",
  ];
  for (const selector of selectors) {
    expect(document.querySelectorAll(selector), `${selector} should be gone`).toHaveLength(0);
  }
}

async function expectTitle(app: App): Promise<void> {
  await waitFor(
    () => document.querySelector("#app h1")?.textContent === "Lucid Dreaming",
    "title screen",
  );
  expect(document.getElementById("app")?.hidden).toBe(false);
  expect(document.getElementById("wrap")?.hidden).toBe(true);
  expect(document.getElementById("veil")?.hidden).toBe(true);
  expect(document.querySelectorAll("#stage .cand, #stage .dim")).toHaveLength(0);
  expect(internals(app).dream).toBeNull();
  expect(internals(app).director).toBeNull();
  expect(internals(app).host).toBeNull();
  expect(internals(app).overlay).toBeNull();
  expect(internals(app).tutorialRun).toBe(false);
  expect(internals(app).busy).toBe(false);
  expectNoTutorialArtifacts();
}

function arrangeStorage(): void {
  installStorage();
  store.clear();
}

beforeEach(() => {
  document.body.innerHTML = SHELL;
  arrangeStorage();
  const happyWindow = window as unknown as { happyDOM?: { setURL(url: string): void } };
  happyWindow.happyDOM?.setURL("http://localhost/?fast");
  vi.restoreAllMocks();
});

afterEach(() => {
  shutdownApps();
  resetPacingForTests();
  document.body.innerHTML = "";
  store.clear();
  vi.restoreAllMocks();
});

describe("App tutorial lifecycle — full run and ending", () => {
  it(
    "launches from Title without setup, gates steps 1–14, completes at 53/11, and offers journal/replay/main-menu",
    async () => {
      const app = await launchTutorial();
      expect(document.querySelector(".setup-rank")).toBeNull();
      expect(document.getElementById("app")?.hidden).toBe(true);
      expect(document.getElementById("wrap")?.hidden).toBe(false);
      expect(pill()).toBe("Step 1 of 14");
      expect(document.getElementById("score-hud")?.textContent).toBe("Bright 0 · Dark 0");
      expect(document.querySelectorAll(".tutorial-focus").length).toBeGreaterThan(0);
      const director = internals(app).director!;
      expect(director).not.toBeNull();
      expect(internals(app).host?.director).toBe(director);
      expect(internals(app).overlay).not.toBeNull();

      // Step 1 strict gating: End Turn nudges and does nothing; an off-script
      // actor click nudges and never mutates state or starts a play.
      const nudgesAtStart = director.nudgeCount;
      requireElement<HTMLButtonElement>("#bEnd").click();
      expect(director.nudgeCount).toBe(nudgesAtStart + 1);
      expect(director.lastNudgeReason).toBe("end-turn");
      expect(director.currentStep?.id).toBe("welcome");
      expect(internals(app).busy).toBe(false);

      const before = internals(app).dream!.snapshot;
      await clickActor(app, "ability:embrace");
      await waitFor(() => director.nudgeCount === nudgesAtStart + 2, "actor nudge");
      expect(director.lastNudgeReason).toBe("actor:ability:embrace");
      expect(internals(app).dream!.snapshot.actions.used).toBe(0);
      expect(internals(app).dream!.snapshot.zones.scene).toEqual(before.zones.scene);
      expect(director.currentStep?.id).toBe("welcome");

      await driveToStep14(app);
      expect(director.currentStep?.id).toBe("final-scene-free-play");
      expect(director.shouldForceNonCancelable()).toBe(false);
      expect(document.getElementById("veil")?.hidden).toBe(true);
      // Free play: backdrop hidden, no spotlight left.
      expect(document.querySelectorAll(".tutorial-focus")).toHaveLength(0);
      expect(
        document.querySelector(".tutorial-backdrop")?.classList.contains("is-hidden"),
      ).toBe(true);

      await clickEndTurn(app);
      await waitFor(
        () => Boolean(document.querySelector('#dlg [data-action="start-real"]')),
        "tutorial ending dialog",
        6000,
      );
      expect(localStorage.getItem(TUTORIAL_COMPLETED_KEY)).toBe("1");
      expect(director.finished).toBe(true);
      expect(director.active).toBe(false);
      const ending = requireElement<HTMLDivElement>("#dlg");
      expect(ending.querySelector("h2")?.textContent).toBe("You wake at peace");
      expect(ending.textContent).toContain("Bright 53, dark 11.");
      expect(ending.textContent).toContain("Read the dream journal");
      const actions = [...ending.querySelectorAll<HTMLButtonElement>("[data-action]")];
      expect(actions.map((action) => action.dataset.action)).toEqual([
        "start-real",
        "replay-tutorial",
        "main-menu",
        "journal",
      ]);
      expect(actions.map((action) => action.textContent?.trim())).toEqual([
        "Start Your First Real Dream",
        "Replay Tutorial",
        "Main Menu",
        "Read the dream journal",
      ]);
      expect(actions[0]?.classList.contains("go")).toBe(true);
      expect(document.activeElement).toBe(actions[0]);
      expect(document.getElementById("veil")?.hidden).toBe(false);
      // Completion stripped every tutorial artifact/class, including the HUD,
      // backdrop, coach panel, focus and #acts wrapper.
      expectNoTutorialArtifacts();
      expect(document.getElementById("acts")?.innerHTML).not.toContain("ap-counter");
      expect(internals(app).tutorialRun).toBe(true);
      expect(internals(app).director).toBeNull();
      expect(internals(app).overlay).toBeNull();
      expect(internals(app).host).toBeNull();

      // Journal round-trip reopens the SAME tutorial-tailored ending, no ceremony.
      ending.querySelector<HTMLButtonElement>('[data-action="journal"]')!.click();
      await waitFor(
        () => document.querySelector("#dlg h2")?.textContent === "Dream journal",
        "journal dialog",
      );
      requireElement<HTMLButtonElement>('#dlg [data-action="close"]').click();
      await waitFor(
        () => Boolean(document.querySelector('#dlg [data-action="start-real"]')),
        "tutorial ending after journal",
      );
      expect(document.querySelector("#dlg h2")?.textContent).toBe("You wake at peace");
      expect(document.getElementById("waking-ceremony")).toBeNull();
      expect([...document.querySelectorAll("#dlg [data-action]")].map((el) => el.getAttribute("data-action"))).toEqual([
        "start-real",
        "replay-tutorial",
        "main-menu",
        "journal",
      ]);

      // Replay Tutorial: fresh deterministic Dream/director/host/overlay, no
      // setup, localStorage stays set.
      const firstDirector = director;
      const firstDream = internals(app).dream;
      requireElement<HTMLButtonElement>('#dlg [data-action="replay-tutorial"]').click();
      await waitStep(1);
      await waitIdle(app);
      expect(internals(app).director).not.toBe(firstDirector);
      expect(internals(app).dream).not.toBe(firstDream);
      expect(internals(app).director?.currentStep?.id).toBe("welcome");
      expect(document.getElementById("veil")?.hidden).toBe(true);
      expect(document.querySelector("#score-hud")?.textContent).toBe("Bright 0 · Dark 0");
      expect(localStorage.getItem(TUTORIAL_COMPLETED_KEY)).toBe("1");
      expect(pill()).toBe("Step 1 of 14");

      // A full replay lands on the exact same deterministic ending.
      await driveToStep14(app);
      await clickEndTurn(app);
      await waitFor(
        () => Boolean(document.querySelector('#dlg [data-action="start-real"]')),
        "second tutorial ending",
        6000,
      );
      expect(document.querySelector("#dlg h2")?.textContent).toBe("You wake at peace");
      expect(document.querySelector("#dlg")?.textContent).toContain("Bright 53, dark 11.");
      expect(localStorage.getItem(TUTORIAL_COMPLETED_KEY)).toBe("1");

      // Main Menu: return to Title; the badge is gone because completion was
      // persisted, while Guided Tutorial stays top-level and replayable.
      requireElement<HTMLButtonElement>('#dlg [data-action="main-menu"]').click();
      await expectTitle(app);
      expect(document.querySelector(".tut-badge")).toBeNull();
      expect(document.querySelector('[data-action="tutorial"]')?.textContent).toBe("Guided Tutorial");
      requireElement<HTMLButtonElement>('[data-action="tutorial"]').click();
      await waitStep(1);
      await waitIdle(app);
      expect(internals(app).director?.currentStep?.id).toBe("welcome");
      expect(document.getElementById("score-hud")?.textContent).toBe("Bright 0 · Dark 0");
    },
    25000,
  );
});

describe("App tutorial exit — clean teardown at every kind of pause", () => {
  it(
    "Exit mid-board-picker returns to Title cleanly; standard Start Dream then runs ungated",
    async () => {
      const app = await launchTutorial();
      await clickContinue(app);
      await waitStep(2);
      await clickActor(app, "ability:embrace");
      await waitStep(3);
      await waitFor(
        () => Boolean(document.querySelector('[data-card-id="bmem:5"].cand')),
        "embrace picker",
      );
      const oldHost = internals(app).host!;
      const consoleError = vi.spyOn(console, "error");

      requireElement<HTMLButtonElement>('[data-tutorial-action="exit"]').click();
      await expectTitle(app);
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(consoleError).not.toHaveBeenCalled();
      expect(oldHost.isDisposed).toBe(true);
      expect(document.getElementById("strip")?.textContent).toBe("");
      expect(document.querySelectorAll("#stage .cand, #stage .dim")).toHaveLength(0);
      expect(document.querySelector("#app h1")?.textContent).toBe("Lucid Dreaming");

      // Immediately start the normal Start Dream flow: setup → ranking (no
      // tutorial artifacts, no director/host gating, no tutorial overlay).
      requireElement<HTMLButtonElement>('[data-action="begin"]').click();
      expect(document.querySelector(".setup-rank h2")?.textContent).toBe("Your bright memories");
      expect(internals(app).director).toBeNull();
      for (let index = 0; index < 10; index += 1) {
        requireElement<HTMLButtonElement>(`[data-rank-index="${index}"]`).click();
      }
      requireElement<HTMLButtonElement>('[data-action="done"]').click();
      await waitFor(
        () => document.querySelector(".setup-rank h2")?.textContent === "Your dark memories",
        "dark ranking",
      );
      for (let index = 0; index < 10; index += 1) {
        requireElement<HTMLButtonElement>(`[data-rank-index="${index}"]`).click();
      }
      requireElement<HTMLButtonElement>('[data-action="done"]').click();
      await waitFor(
        () =>
          document.getElementById("wrap")?.hidden === false &&
          document.getElementById("app")?.hidden === true,
        "standard board",
      );
      await answerOpening(app);
      expect(internals(app).director).toBeNull();
      expect(internals(app).overlay).toBeNull();
      expect(internals(app).host?.director).toBeUndefined();
      expectNoTutorialArtifacts();
      expect(document.getElementById("acts")?.textContent).toContain("Actions left");

      // Standard play is ungated: End Turn opens the normal click-to-continue
      // summary (it does NOT auto-dismiss like the tutorial's).
      const endTurn = requireElement<HTMLButtonElement>("#bEnd");
      await waitFor(() => !endTurn.disabled, "standard End Turn enabled", 3000);
      endTurn.click();
      await waitFor(
        () => document.querySelector("#dlg h2")?.textContent === "The dream, as you remember it",
        "standard summary",
        5000,
      );
      await new Promise((resolve) => setTimeout(resolve, 350));
      expect(document.querySelector("#dlg h2")?.textContent).toBe(
        "The dream, as you remember it",
      );
      expect(document.getElementById("veil")?.hidden).toBe(false);
      requireElement<HTMLButtonElement>('#dlg [data-action="continue"]').click();
      await waitFor(() => document.getElementById("veil")?.hidden === true, "standard summary closed");
      await waitFor(() => !internals(app).busy, "standard End Turn resolved", 4000);
      expect(consoleError).not.toHaveBeenCalled();
      expect(document.querySelectorAll(".tutorial-coach-panel, .tutorial-focus, #score-hud")).toHaveLength(0);
      expect(localStorage.getItem(TUTORIAL_COMPLETED_KEY)).toBeNull();
    },
    25000,
  );

  it(
    "Exit mid-option dialog aborts it, returns to Title and does not leave a late dialog or error",
    async () => {
      const app = await launchTutorial();
      await driveToHelpDialog(app);
      const oldHost = internals(app).host!;
      expect(document.getElementById("veil")?.hidden).toBe(false);
      expect(document.querySelectorAll("#dlg [data-option-id]")).toHaveLength(2);
      const consoleError = vi.spyOn(console, "error");

      requireElement<HTMLButtonElement>('[data-tutorial-action="exit"]').click();
      await expectTitle(app);
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(consoleError).not.toHaveBeenCalled();
      expect(oldHost.isDisposed).toBe(true);
      expect(document.getElementById("dlg")?.childElementCount).toBe(0);
      expect(document.getElementById("dlg")?.classList.contains("upgrade-modal")).toBe(false);
      expect(document.getElementById("strip")?.textContent).toBe("");
      expect(localStorage.getItem(TUTORIAL_COMPLETED_KEY)).toBeNull();
      expect(document.querySelector('#dlg [data-action="start-real"]')).toBeNull();

      // The title CTA is usable immediately; Start Dream opens ranking cleanly.
      requireElement<HTMLButtonElement>('[data-action="begin"]').click();
      expect(document.querySelector(".setup-rank h2")?.textContent).toBe("Your bright memories");
      expect(internals(app).director).toBeNull();
    },
    15000,
  );

  it(
    "Exit mid-upgrade dialog (non-cancelable ask) swallows the abort, cleans up, and a fresh run works",
    async () => {
      const app = await launchTutorial();
      await driveToHelpDialog(app);
      await advanceFromHelpToUpgradeOffer(app);
      const oldHost = internals(app).host!;
      const oldDream = internals(app).dream!;
      const oldDirector = internals(app).director!;
      expect(document.getElementById("dlg")?.classList.contains("upgrade-modal")).toBe(true);
      expect(document.getElementById("veil")?.hidden).toBe(false);
      const consoleError = vi.spyOn(console, "error");

      requireElement<HTMLButtonElement>('[data-tutorial-action="exit"]').click();
      await expectTitle(app);
      await new Promise((resolve) => setTimeout(resolve, 100));
      // Dream.ask rejects when its non-cancelable choice is answered null; the
      // token-aware runGame catch must swallow it (no console error, no
      // "dream flickered" caption, no error flash over the Title).
      expect(consoleError).not.toHaveBeenCalled();
      expect(document.getElementById("strip")?.textContent).toBe("");
      expect(oldHost.isDisposed).toBe(true);
      expect(oldDream.snapshot.outcome).toBeNull();
      expect(oldDirector.active).toBe(false);
      expect(oldDirector.finished).toBe(false);
      expect(localStorage.getItem(TUTORIAL_COMPLETED_KEY)).toBeNull();
      expect(document.querySelector('#dlg [data-action="start-real"]')).toBeNull();
      expect(document.getElementById("dlg")?.childElementCount).toBe(0);
      expect(document.querySelector(".upgrade-modal")).toBeNull();

      // A fresh tutorial launch immediately after the aborted non-cancelable
      // ask is a clean Step 1 run; the old flow cannot clobber it.
      requireElement<HTMLButtonElement>('[data-action="tutorial"]').click();
      await waitStep(1);
      await waitIdle(app);
      expect(internals(app).director).not.toBe(oldDirector);
      expect(internals(app).director?.currentStep?.id).toBe("welcome");
      expect(internals(app).director?.nudgeCount).toBe(0);
      expect(document.getElementById("veil")?.hidden).toBe(true);
      expect(document.getElementById("app")?.hidden).toBe(true);
      expect(document.getElementById("wrap")?.hidden).toBe(false);
      expect(document.querySelector("#score-hud")?.textContent).toBe("Bright 0 · Dark 0");
      // Give any stale timers/microtasks a chance to fire; nothing changes.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(pill()).toBe("Step 1 of 14");
      expect(document.getElementById("veil")?.hidden).toBe(true);
      expect(internals(app).director?.currentStep?.id).toBe("welcome");
      expect(consoleError).not.toHaveBeenCalled();
    },
    15000,
  );

  it(
    "Exit mid-summary (coach panel above the veil) aborts the auto-dismiss timer and unwinds cleanly",
    async () => {
      const app = await launchTutorial();
      // Test-only seam: hold the Step 7 summary open long enough to press Exit.
      // All other tutorials in this suite use the default fast 0ms auto-dismiss.
      const host = internals(app).host!;
      (host as unknown as { deps: { summaryAutoDismissMs?: number } }).deps.summaryAutoDismissMs =
        5000;
      const consoleError = vi.spyOn(console, "error");

      await clickContinue(app);
      await waitStep(2);
      await clickActor(app, "ability:embrace");
      await waitStep(3);
      await waitFor(
        () => Boolean(document.querySelector('[data-card-id="bmem:5"].cand')),
        "embrace picker",
      );
      clickCard("bmem:5");
      await waitStep(4);
      await clickActor(app, "ability:fight");
      await waitStep(5);
      await waitFor(
        () => Boolean(document.querySelector('[data-card-id="enemy:roommate"].cand')),
        "fight picker",
      );
      clickCard("enemy:roommate");
      await waitStep(6);
      await clickActor(app, "ability:challenge");
      await waitStep(7);

      await clickEndTurn(app);
      await waitFor(
        () =>
          document.getElementById("veil")?.hidden === false &&
          document.querySelector("#dlg h2")?.textContent === "The dream, as you remember it",
        "summary dialog",
      );
      // Overlay relocates the coach panel to <body> with `.is-over-veil` so
      // Exit Tutorial remains readable/clickable above the veil.
      await waitFor(
        () =>
          Boolean(
            document.querySelector(
              '.tutorial-coach-panel.is-over-veil [data-tutorial-action="exit"]',
            ),
          ),
        "exit button above the veil",
      );
      expect(document.querySelector('#dlg [data-action="continue"]')).not.toBeNull();

      requireElement<HTMLButtonElement>(
        '.tutorial-coach-panel.is-over-veil [data-tutorial-action="exit"]',
      ).click();
      await expectTitle(app);
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(consoleError).not.toHaveBeenCalled();
      expect(host.isDisposed).toBe(true);
      expect(document.getElementById("dlg")?.childElementCount).toBe(0);
      expect(localStorage.getItem(TUTORIAL_COMPLETED_KEY)).toBeNull();
      expect(document.querySelector('#dlg [data-action="start-real"]')).toBeNull();
      expect(document.querySelectorAll("#stage .cand, #stage .dim")).toHaveLength(0);
      expect(document.getElementById("strip")?.textContent).toBe("");
    },
    15000,
  );
});

describe("App tutorial completion — any ending and the primary CTA", () => {
  it(
    "completes on a defeat by YOUR WORST FEAR with dynamic score, and Start Your First Real Dream opens standard ranking",
    async () => {
      const app = await launchTutorial();
      const director = internals(app).director!;
      const base = internals(app).dream!.snapshot;

      // Locked Room trigger gating is general even though this preset never
      // uses it: a strict step nudges "locked-room" instead of opening.
      const lockedNudges = director.nudgeCount;
      (app as unknown as { handleOpenRoom(): void }).handleOpenRoom();
      expect(director.nudgeCount).toBe(lockedNudges + 1);
      expect(director.lastNudgeReason).toBe("locked-room");
      expect(internals(app).busy).toBe(false);

      // Any tutorial game over completes (not only "You wake at peace"): use
      // the App's own ending seam with a fear-defeat final snapshot.
      const troubled: DreamSnapshot = {
        ...base,
        score: { ...base.score, bright: 20, dark: 40, title: "You wake troubled" },
        outcome: {
          why: "YOUR WORST FEAR caught up with you. You jolt awake.",
          title: "You wake troubled",
        },
      };
      await (
        app as unknown as {
          showEnd(snapshot: DreamSnapshot, options?: { ceremony?: boolean }): Promise<void>;
        }
      ).showEnd(troubled, { ceremony: false });

      expect(localStorage.getItem(TUTORIAL_COMPLETED_KEY)).toBe("1");
      expect(director.finished).toBe(true);
      const ending = requireElement<HTMLDivElement>("#dlg");
      expect(ending.querySelector("h2")?.textContent).toBe("You wake troubled");
      expect(ending.textContent).toContain("Bright 20, dark 40.");
      expect(ending.textContent).toContain("YOUR WORST FEAR caught up with you.");
      expect(ending.querySelector('[data-action="start-real"]')).not.toBeNull();
      expectNoTutorialArtifacts();
      expect(internals(app).director).toBeNull();
      expect(internals(app).overlay).toBeNull();
      expect(internals(app).host).toBeNull();
      expect(internals(app).tutorialRun).toBe(true);

      // Primary CTA: standard intro → bright ranking (fresh, no tutorial state).
      requireElement<HTMLButtonElement>('#dlg [data-action="start-real"]').click();
      expect(document.querySelector(".setup-rank h2")?.textContent).toBe("Your bright memories");
      expect(document.getElementById("app")?.hidden).toBe(false);
      expect(document.getElementById("wrap")?.hidden).toBe(true);
      expect(document.getElementById("veil")?.hidden).toBe(true);
      expect(internals(app).tutorialRun).toBe(false);
      expect(internals(app).director).toBeNull();
      expectNoTutorialArtifacts();

      // Complete the standard ranking → normal board starts with no tutorial
      // director/host/overlay and no tutorial DOM.
      for (let index = 0; index < 10; index += 1) {
        requireElement<HTMLButtonElement>(`[data-rank-index="${index}"]`).click();
      }
      requireElement<HTMLButtonElement>('[data-action="done"]').click();
      await waitFor(
        () => document.querySelector(".setup-rank h2")?.textContent === "Your dark memories",
        "dark ranking after tutorial CTA",
      );
      for (let index = 0; index < 10; index += 1) {
        requireElement<HTMLButtonElement>(`[data-rank-index="${index}"]`).click();
      }
      requireElement<HTMLButtonElement>('[data-action="done"]').click();
      await waitFor(
        () =>
          document.getElementById("wrap")?.hidden === false &&
          document.getElementById("app")?.hidden === true,
        "standard board after tutorial CTA",
      );
      await answerOpening(app);
      expect(internals(app).director).toBeNull();
      expect(internals(app).overlay).toBeNull();
      expect(internals(app).host?.director).toBeUndefined();
      expectNoTutorialArtifacts();
      expect(document.getElementById("acts")?.textContent).toContain("Actions left");
      expect(document.querySelector("#app h1")).toBeNull();
    },
    20000,
  );
});

describe("App tutorial touch input", () => {
  it("strict steps bypass the two-tap touch inspection so one tap acts immediately", async () => {
    const app = await launchTutorial();
    await clickContinue(app);
    await waitStep(2);
    await waitIdle(app);
    const card = requireElement<HTMLElement>('[data-actor-id="ability:embrace"]');
    card.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true }));
    card.click();
    await waitStep(3);
    await waitFor(
      () => Boolean(document.querySelector('[data-card-id="bmem:5"].cand')),
      "embrace picker after a single touch tap",
    );
    // No provisional touch dock/armed class was created on the strict step.
    expect(document.getElementById("touch-peek")).toBeNull();
    expect(document.querySelector("#wrap .is-touch-armed, #wrap .is-inspected")).toBeNull();
    expect(internals(app).director?.currentStep?.id).toBe("claim-the-memory");
    expect(internals(app).director?.nudgeCount).toBe(0);
    expect(internals(app).busy).toBe(true); // embrace is awaiting the pick
  });
});

describe("App tutorial chrome gating — strict steps vs free play", () => {
  it(
    "Step 1 absorbs journal, mute, speed and preview clicks with control nudges; Step 14 restores all four",
    async () => {
      const app = await launchTutorial();
      const director = internals(app).director!;
      const audio = internals(app).audio;
      expect(getPacingRate()).toBe(1);
      expect(audio.isMuted).toBe(false);
      expect(requireElement<HTMLButtonElement>("#bAudio").textContent).toBe("Sound: On");
      expect(requireElement<HTMLButtonElement>("#bSpeed").textContent).toBe("Speed: 1×");
      expect(requireElement<HTMLButtonElement>("#bPreview").getAttribute("aria-pressed")).toBe("false");
      const nudgesAtStart = director.nudgeCount;

      const previewNodes = () =>
        document.querySelector(
          "#tactical-overlay-svg, .tactical-intent-legend, .preview-exec-badge, .preview-location-pill, .tactical-preview-sr",
        );

      // #bJour: no journal, no veil, coach nudged.
      requireElement<HTMLButtonElement>("#bJour").click();
      expect(director.nudgeCount).toBe(nudgesAtStart + 1);
      expect(director.lastNudgeReason).toBe("control:bJour");
      expect(document.getElementById("veil")?.hidden).toBe(true);
      expect(document.querySelector("#dlg h2")).toBeNull();
      expect(director.currentStep?.id).toBe("welcome");

      // #bAudio: still unmuted, label and aria untouched, coach nudged.
      requireElement<HTMLButtonElement>("#bAudio").click();
      expect(director.nudgeCount).toBe(nudgesAtStart + 2);
      expect(director.lastNudgeReason).toBe("control:bAudio");
      expect(audio.isMuted).toBe(false);
      expect(requireElement<HTMLButtonElement>("#bAudio").textContent).toBe("Sound: On");
      expect(requireElement<HTMLButtonElement>("#bAudio").getAttribute("aria-pressed")).toBe("false");

      // #bSpeed: speed stays 1×, label and aria untouched, coach nudged.
      requireElement<HTMLButtonElement>("#bSpeed").click();
      expect(director.nudgeCount).toBe(nudgesAtStart + 3);
      expect(director.lastNudgeReason).toBe("control:bSpeed");
      expect(getPacingRate()).toBe(1);
      expect(requireElement<HTMLButtonElement>("#bSpeed").textContent).toBe("Speed: 1×");
      expect(requireElement<HTMLButtonElement>("#bSpeed").getAttribute("aria-pressed")).toBe("false");

      // #bPreview: no tactical preview mounted, label and aria untouched, nudged.
      requireElement<HTMLButtonElement>("#bPreview").click();
      expect(director.nudgeCount).toBe(nudgesAtStart + 4);
      expect(director.lastNudgeReason).toBe("control:bPreview");
      expect(requireElement<HTMLButtonElement>("#bPreview").getAttribute("aria-pressed")).toBe("false");
      expect(requireElement<HTMLButtonElement>("#bPreview").textContent).toBe("Preview scene end");
      expect(previewNodes()).toBeNull();
      expect(document.getElementById("veil")?.hidden).toBe(true);
      expect(director.currentStep?.id).toBe("welcome");
      expect(internals(app).busy).toBe(false);

      // Step 14 free play: the same four controls perform their real actions
      // and no longer nudge.
      await driveToStep14(app);
      expect(director.currentStep?.id).toBe("final-scene-free-play");
      expect(director.nudgeCount).toBe(nudgesAtStart + 4);

      requireElement<HTMLButtonElement>("#bJour").click();
      await waitFor(
        () => document.querySelector("#dlg h2")?.textContent === "Dream journal",
        "journal at Step 14",
      );
      expect(document.getElementById("veil")?.hidden).toBe(false);
      requireElement<HTMLButtonElement>('#dlg [data-action="close"]').click();
      await waitFor(() => document.getElementById("veil")?.hidden === true, "journal closed at Step 14");

      const audioBtn = requireElement<HTMLButtonElement>("#bAudio");
      audioBtn.click();
      expect(audio.isMuted).toBe(true);
      expect(audioBtn.textContent).toBe("Sound: Muted");
      expect(audioBtn.getAttribute("aria-pressed")).toBe("true");
      audioBtn.click();
      expect(audio.isMuted).toBe(false);
      expect(audioBtn.textContent).toBe("Sound: On");
      expect(audioBtn.getAttribute("aria-pressed")).toBe("false");

      const speedBtn = requireElement<HTMLButtonElement>("#bSpeed");
      speedBtn.click();
      expect(getPacingRate()).toBe(2);
      expect(speedBtn.textContent).toBe("Speed: 2×");
      expect(speedBtn.getAttribute("aria-pressed")).toBe("true");
      speedBtn.click();
      expect(getPacingRate()).toBe(1);
      expect(speedBtn.textContent).toBe("Speed: 1×");
      expect(speedBtn.getAttribute("aria-pressed")).toBe("false");

      const previewBtn = requireElement<HTMLButtonElement>("#bPreview");
      previewBtn.click();
      expect(previewBtn.getAttribute("aria-pressed")).toBe("true");
      expect(previewBtn.textContent).toBe("Hide preview");
      expect(previewNodes()).not.toBeNull();
      previewBtn.click();
      expect(previewBtn.getAttribute("aria-pressed")).toBe("false");
      expect(previewBtn.textContent).toBe("Preview scene end");

      expect(director.nudgeCount).toBe(nudgesAtStart + 4);
      expect(director.currentStep?.id).toBe("final-scene-free-play");
      expect(document.getElementById("veil")?.hidden).toBe(true);
      expect(internals(app).tutorialRun).toBe(true);
    },
    20000,
  );
});

/** The first place may open sheets or pickers: press a button, else take the first card. */
async function answerOpening(app: App): Promise<void> {
  await waitFor(() => {
    if (!internals(app).busy) return true;
    const answer =
      document.querySelector<HTMLElement>("#veil:not([hidden]) #dlg button:not(:disabled)") ??
      document.querySelector<HTMLElement>('#veil:not([hidden]) #dlg .fanc[role="button"]') ??
      document.querySelector<HTMLElement>("#stage .card.cand");
    answer?.click();
    return false;
  }, "opening scene");
}

/** A fixed deal: a random first place may block the ability a test plays (the Courtroom). */
function fixDeal(): void {
  vi.spyOn(Math, "random").mockImplementation(createRandom(1).next);
}

async function startStandardBoard(app: App): Promise<void> {
  fixDeal();
  requireElement<HTMLButtonElement>('[data-action="begin"]').click();
  await waitFor(
    () => document.querySelector(".setup-rank h2")?.textContent === "Your bright memories",
    "standard bright ranking",
  );
  for (let index = 0; index < 10; index += 1) {
    requireElement<HTMLButtonElement>(`[data-rank-index="${index}"]`).click();
  }
  requireElement<HTMLButtonElement>('[data-action="done"]').click();
  await waitFor(
    () => document.querySelector(".setup-rank h2")?.textContent === "Your dark memories",
    "standard dark ranking",
  );
  for (let index = 0; index < 10; index += 1) {
    requireElement<HTMLButtonElement>(`[data-rank-index="${index}"]`).click();
  }
  requireElement<HTMLButtonElement>('[data-action="done"]').click();
  await waitFor(
    () =>
      document.getElementById("wrap")?.hidden === false &&
      document.getElementById("app")?.hidden === true,
    "standard board",
  );
  await answerOpening(app);
}

describe("App standard-run chrome — tutorial gating never leaks", () => {
  it(
    "journal, mute, speed and preview all work in a normal game",
    async () => {
      const app = new App();
      apps.push(app);
      await startStandardBoard(app);
      expect(internals(app).director).toBeNull();
      expect(internals(app).tutorialRun).toBe(false);

      // Journal opens and closes normally.
      requireElement<HTMLButtonElement>("#bJour").click();
      await waitFor(
        () => document.querySelector("#dlg h2")?.textContent === "Dream journal",
        "standard journal",
      );
      expect(document.getElementById("veil")?.hidden).toBe(false);
      requireElement<HTMLButtonElement>('#dlg [data-action="close"]').click();
      await waitFor(() => document.getElementById("veil")?.hidden === true, "standard journal closed");

      // Mute toggles (and back).
      const audioBtn = requireElement<HTMLButtonElement>("#bAudio");
      audioBtn.click();
      expect(internals(app).audio.isMuted).toBe(true);
      expect(audioBtn.textContent).toBe("Sound: Muted");
      expect(audioBtn.getAttribute("aria-pressed")).toBe("true");
      audioBtn.click();
      expect(internals(app).audio.isMuted).toBe(false);
      expect(audioBtn.textContent).toBe("Sound: On");

      // Speed toggles 1× → 2× → 1×.
      const speedBtn = requireElement<HTMLButtonElement>("#bSpeed");
      speedBtn.click();
      expect(getPacingRate()).toBe(2);
      expect(speedBtn.textContent).toBe("Speed: 2×");
      speedBtn.click();
      expect(getPacingRate()).toBe(1);
      expect(speedBtn.textContent).toBe("Speed: 1×");

      // Tactical preview pins and unpins normally.
      const previewBtn = requireElement<HTMLButtonElement>("#bPreview");
      previewBtn.click();
      expect(previewBtn.getAttribute("aria-pressed")).toBe("true");
      expect(previewBtn.textContent).toBe("Hide preview");
      previewBtn.click();
      expect(previewBtn.getAttribute("aria-pressed")).toBe("false");
      expect(previewBtn.textContent).toBe("Preview scene end");

      // None of the four clicks nudged anything or created tutorial artifacts.
      expectNoTutorialArtifacts();
      expect(document.querySelector(".tutorial-coach-nudge, .tutorial-coach-panel")).toBeNull();
      expect(internals(app).director).toBeNull();
    },
    15000,
  );

  it(
    "arms touch candidates during standard board pickers, suppresses post-drag clicks, and blocks journal aborting modals",
    async () => {
      const app = new App();
      apps.push(app);
      await startStandardBoard(app);

      // Start Embrace (opens a cancelable board picker while runGame holds busy=true).
      const embraceCard = requireElement<HTMLElement>('[data-actor-id="ability:embrace"]');
      embraceCard.click();
      await waitFor(
        () => document.querySelectorAll("#stage .card.cand").length > 0,
        "standard embrace picker",
      );
      const firstCand = requireElement<HTMLElement>("#stage .card.cand");
      const candId = firstCand.dataset.cardId!;

      // First touch tap on a picker candidate arms it and shows the inspection dock.
      const touchDown = new Event("pointerdown", { bubbles: true });
      Object.defineProperty(touchDown, "pointerType", { value: "touch" });
      firstCand.dispatchEvent(touchDown);
      firstCand.click();
      expect(document.getElementById("touch-peek")).not.toBeNull();
      expect(document.getElementById("touch-peek")?.textContent).toContain(
        "Tap an empty space to cancel.",
      );
      expect(document.querySelectorAll("#stage .card.cand").length).toBeGreaterThan(0);

      // Escape while Dream journal is open closes the journal without cancelling the picker.
      requireElement<HTMLButtonElement>("#bJour").click();
      await waitFor(
        () => document.querySelector("#dlg h2")?.textContent === "Dream journal",
        "journal over picker",
      );
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      await waitFor(() => document.getElementById("veil")?.hidden === true, "journal closed via Escape");
      expect(document.querySelectorAll("#stage .card.cand").length).toBeGreaterThan(0);

      // Re-arm and commit via upward drag; even if finger stays down >350ms, trailing click is suppressed.
      const touchDown2 = new Event("pointerdown", { bubbles: true });
      Object.defineProperty(touchDown2, "pointerType", { value: "touch" });
      firstCand.dispatchEvent(touchDown2);
      firstCand.click();
      expect(document.getElementById("touch-peek")).not.toBeNull();

      const dragDown = new PointerEvent("pointerdown", {
        bubbles: true,
        pointerId: 9,
        pointerType: "touch",
        clientY: 300,
      });
      firstCand.dispatchEvent(dragDown);
      document.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 9,
          pointerType: "touch",
          clientY: 200,
        }),
      );
      await waitIdle(app);
      expect(internals(app).dream!.snapshot.zones.memory).toContain(candId);

      // Lift finger and fire trailing synthetic click: must NOT open a card preview modal.
      document.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          pointerId: 9,
          pointerType: "touch",
          clientY: 200,
        }),
      );
      const trailingDown = new Event("pointerdown", { bubbles: true });
      Object.defineProperty(trailingDown, "pointerType", { value: "touch" });
      firstCand.dispatchEvent(trailingDown);
      firstCand.click();
      expect(document.getElementById("veil")?.hidden).toBe(true);

      // Opening journal must NOT abort a pending required option dialog.
      const pending = chooseOption("You grow stronger", [{ id: "act", label: "+1 action" }], {
        cancelable: false,
      });
      requireElement<HTMLButtonElement>("#bJour").click();
      expect(document.querySelector("#dlg h2")?.textContent).toBe("You grow stronger");
      requireElement<HTMLButtonElement>('#dlg button[data-option-id="act"]').click();
      expect(await pending).toBe("act");
    },
    15000,
  );

  it(
    "offers no touch cancel while a pick is required",
    async () => {
      const app = new App();
      apps.push(app);
      await startStandardBoard(app);
      await waitIdle(app);
      const cardId = internals(app).dream!.snapshot.zones.scene[0]!;
      const answer = internals(app).host!.choose({
        kind: "pickOnBoard",
        title: "Which card?",
        candidateIds: [cardId],
        cancelable: false,
      });
      await waitFor(() => document.querySelector("#stage .card.cand") !== null, "required picker");
      const card = requireElement<HTMLElement>("#stage .card.cand");
      const touchDown = new Event("pointerdown", { bubbles: true });
      Object.defineProperty(touchDown, "pointerType", { value: "touch" });
      card.dispatchEvent(touchDown);
      card.click();
      const hint = document.getElementById("touch-peek")?.textContent ?? "";
      expect(hint).toContain("Flick up or tap again to choose.");
      expect(hint).not.toContain("cancel");
      card.click();
      expect(await answer).toEqual({ kind: "pickOnBoard", cardId });
    },
    15000,
  );
});

describe("App expansion wiring — Lucidity Dial and music follow the run", () => {
  it(
    "refreshes the dial and the terror music on every render, prompt and summary",
    async () => {
      fixDeal();
      const app = new App();
      apps.push(app);
      const ranks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const indices = ranks.map((rank) => rank - 1);
      (
        app as unknown as {
          startExpansionDream(
            ranks: MemoryRanks,
            config: ExpansionConfig,
            indices: { bright: number[]; dark: number[] },
          ): void;
        }
      ).startExpansionDream(
        { bright: ranks, dark: ranks },
        { poolMode: "deep-rem", depth: 4, bossId: "warden", edition: "full", memoryCount: 10 },
        { bright: indices, dark: [...indices] },
      );
      await waitFor(() => internals(app).dream !== null, "expansion run");
      await answerOpening(app);
      const { dream, host } = internals(app);
      const audio = (app as unknown as { audio: DreamAudio }).audio;
      const dialText = (): string => document.querySelector(".lucidity-dial")?.textContent ?? "";
      const expansionMood = vi.spyOn(audio, "updateExpansionMood");
      const baseMood = vi.spyOn(audio, "updateMood");

      // The engine changes in the middle of a flow: no end-of-flow sync has run yet.
      expect(dialText()).toContain("Run available");
      dream!.expansion!.ranLastScene = true;
      const terror = Object.keys(dream!.snapshot.cards).find((id) => id.startsWith("terror:"))!;
      dream!.zones.addToScene(terror);
      await host!.present({ type: "render" });
      expect(dialText()).not.toContain("Run available");
      expect(expansionMood).toHaveBeenLastCalledWith(expect.anything(), true, expect.anything());
      expect(baseMood).not.toHaveBeenCalled();

      dream!.expansion!.ranLastScene = false;
      const answer = host!.choose({
        kind: "chooseOption",
        title: "A prompt",
        options: [{ id: "ok", label: "Fine" }],
        cancelable: false,
      });
      expect(dialText()).toContain("Run available");
      requireElement<HTMLButtonElement>('#dlg button[data-option-id="ok"]').click();
      await answer;

      dream!.expansion!.ranLastScene = true;
      const summary = host!.present({ type: "summary", lines: ["The scene ends."] });
      expect(dialText()).not.toContain("Run available");
      await waitFor(() => document.querySelector("#dlg li") !== null, "summary sheet");
      [...document.querySelectorAll<HTMLButtonElement>("#dlg button")].at(-1)?.click();
      await summary;
    },
    15000,
  );
});
