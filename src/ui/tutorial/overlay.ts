import type { DreamCue, DreamSnapshot } from "../../game/types";
import type { Board } from "../board";
import { escapeHtml } from "../dom";
import type { TutorialDirector, TutorialDirectorEvent } from "./director";
import { clearTutorialHud, TutorialHud } from "./hud";
import { clearScorePreviewBadges, renderScorePreviewBadges } from "./score-preview";
import type { TutorialStep } from "./script";

/**
 * Tutorial presentation layer (ticket 03, spec §5.2 / §6.2–6.3 / H6–H7).
 *
 * `TutorialOverlay` owns every visible tutorial artifact and reacts to the
 * DOM-free `TutorialDirector`. It never mutates game state: it only reads
 * `director.state.step`, board snapshots/cues and DOM nodes.
 *
 * What it owns
 * ------------
 * `.tutorial-backdrop`   Full-viewport dimmer, mounted INSIDE `#stage` so its
 *                        z-index 900 shares a stacking context with board cards
 *                        and zones (`.tutorial-focus` z-index 960 paints above
 *                        it inside `#stage`). While mounted, the overlay puts
 *                        `tutorial-active` on `#stage`, which sets
 *                        `perspective: none` so `position: fixed` escapes
 *                        `#stage`'s `overflow: hidden`/`perspective` and covers
 *                        the viewport. `#ctl` is lifted to z-index 950 by the
 *                        same class; `#contest-scale-bar` already paints above
 *                        `#stage` as a sibling. It is hidden (`.is-hidden`) on
 *                        free-play steps and during dark-turn cues.
 * `.tutorial-coach-panel` Glass card (z-index 980) appended to `#wrap`; when
 *                        the `#veil` dialog is open it is temporarily relocated
 *                        to `<body>` with `.is-over-veil` (z-index 5100) so the
 *                        coach copy + Exit Tutorial stay readable/clickable
 *                        above the z-5000 veil (otherwise `#wrap`'s z-1 context
 *                        would always stay below the veil).
 * `.tutorial-focus`      Applied to every node matching the active step's
 *                        `spotlightSelectors` (document-wide, so `#dlg` modals
 *                        included), re-applied on board sync/reset and DOM
 *                        mutations; removed on step change/stop/destroy.
 * `.score-preview-badge` Rendered by `score-preview.ts` on candidate cards while
 *                        a targeting selection is open, re-rendered on sync. On
 *                        strict steps only the allowed `pickCardIds` are badged
 *                        (Step 3: `bmem:5` only), so forbidden candidates no
 *                        longer carry misleading score totals.
 * `.tutorial-coach-nudge` 280ms shake class on the panel for director nudges.
 * HUD anchors            `hud.ts` creates `#score-hud`, `#memory-zone`,
 *                        `#locked-room-zone`, `#contest-hud` and the `#ap-counter`
 *                        wrapper; all removed (and `#acts` unwrapped) on teardown.
 *
 * Public API (ticket 04)
 * ----------------------
 *   const overlay = new TutorialOverlay({ director, board, root: #wrap, onExit });
 *   overlay.show();                 // on every tutorial start/replay (idempotent)
 *   overlay.sync(snapshot?);        // optional explicit push after board.sync
 *   overlay.refreshFocus();         // re-query spotlight targets on demand
 *   overlay.nudge();                // pulse the coach panel (also via director)
 *   overlay.hide();                 // remove the visuals but keep listeners
 *   overlay.destroy();              // unsubscribe + remove every artifact
 *
 * The overlay also subscribes to the director's `onChange` itself, so calling
 * `director.start()` is enough to make it appear (start/advance render,
 * nudge pulses, stop/finish clear). `show()` is therefore safe to call on
 * every start/replay. It listens to `board.addSyncListener` (snapshot + score
 * preview + anchors), `addResetListener` (re-attach the backdrop after
 * `resetView()` rebuilds `#stage`) and `addCueListener` (hide the dimmer during
 * dark-turn cues). A microtask-debounced MutationObserver over `<body>` handles
 * late targets (e.g. `.upgrade-modal`, recruited ally actors, badges).
 *
 * Keyboard: Enter/Space advance `allowedInput.manualNext` steps (unless a
 * button/input owns focus), Continue calls `director.manualNext()`, and Escape
 * is deliberately left alone — the tutorial's strict gate rejects cancels
 * (ticket 04 owns that policy); Exit Tutorial is always the explicit button.
 */

export interface TutorialOverlayOptions {
  director: TutorialDirector;
  board: Board;
  /** Mount root; defaults to #wrap (or body). The backdrop still attaches to #stage. */
  root?: HTMLElement | null;
  /** Wired to the coach panel's Exit Tutorial button. */
  onExit?: () => void;
  /** Test seam / multi-document support; defaults to the global document. */
  document?: Document;
  /** Optional latest-snapshot source used by show()/sync() before a board sync. */
  getSnapshot?: () => DreamSnapshot | null;
}

const COACH_PANEL_CLASS = "tutorial-coach-panel";
const BACKDROP_CLASS = "tutorial-backdrop";
const FOCUS_CLASS = "tutorial-focus";
const NUDGE_CLASS = "tutorial-coach-nudge";

/**
 * Remove every tutorial artifact from `doc`: the spotlight/nudge/over-veil
 * classes, the coach panel and backdrop, score-preview badges, the HUD anchors
 * plus the `#ap-counter` unwrap, and the `tutorial-active` lift. Idempotent.
 * Shared by the overlay's own teardown and App's defensive sweep so this
 * ownership lives in one place instead of being duplicated per caller.
 */
export function clearTutorialArtifacts(doc: Document = document): void {
  doc
    .querySelectorAll(".tutorial-focus, .tutorial-coach-nudge, .is-over-veil")
    .forEach((element) => {
      element.classList.remove("tutorial-focus", "tutorial-coach-nudge", "is-over-veil");
    });
  doc
    .querySelectorAll(`.${COACH_PANEL_CLASS}, .${BACKDROP_CLASS}`)
    .forEach((element) => element.remove());
  clearScorePreviewBadges(doc);
  clearTutorialHud(doc);
  doc
    .querySelectorAll(".tutorial-active")
    .forEach((element) => element.classList.remove("tutorial-active"));
}

/** How long `.tutorial-coach-nudge` stays on the panel (matches the CSS animation). */
const NUDGE_MS = 280;
/** Fallback restore for the dimmer after the last dark-turn cue (next step restores immediately). */
const DARK_CUE_RESTORE_MS = 1800;
const MOBILE_BREAKPOINT = 768;
const DESKTOP_EDGE = 16;
const DESKTOP_BOTTOM = 20;
const MOBILE_EDGE = 12;

/** Cues that begin the end-of-turn (Dark Turn) presentation; the dimmer hides until it ends. */
const DARK_TURN_START_CUES: ReadonlySet<DreamCue["kind"]> = new Set([
  "turnEnd",
  "darkSinge",
  "enemyShove",
  "nightmareJolt",
]);

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function overlapArea(a: Box, b: Box): number {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0 && height > 0 ? width * height : 0;
}

function panelKey(step: TutorialStep): string {
  return [
    step.id,
    step.stepLabel,
    step.title,
    step.bodyHtml,
    step.dockPosition,
    step.allowedInput.manualNext === true ? "manual-next" : "",
  ].join("\u0000");
}

const NOISE_MUTATION_ANCESTOR =
  '#fx-layer, [id$="-particles"], #stage-bg, .tutorial-coach-panel, .tutorial-backdrop';

const TRANSIENT_VISUAL_CLASSES: ReadonlySet<string> = new Set([
  "is-tilting",
  "is-gyro",
  "tutorial-focus",
  "tutorial-coach-nudge",
  "is-over-veil",
  "is-hidden",
  "tutorial-active",
  "fx-hitstop",
  "fx-impact",
  "fx-impact--subtle",
  "fx-impact--moderate",
  "fx-impact--dramatic",
  "fx-shake-subtle",
  "fx-shake-moderate",
  "fx-shake-dramatic",
  "card--dissolving",
  "card--dissolving-fallback",
  "hell-vignette-host",
  "is-lead-flip",
  "is-needle-live",
  "is-settled",
  "is-active",
]);

function isNoiseNode(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  return node.matches(
    '#fx-layer, [id$="-particles"], #stage-bg, .tutorial-coach-panel, .tutorial-backdrop, .fx-particle, .fx-ring',
  );
}

function onlyTransientClassesChanged(target: Element, oldValue: string | null): boolean {
  if (oldValue === null) return false;
  const currentValue = target.getAttribute("class") ?? "";
  if (oldValue === currentValue) return true;
  const prev = new Set(oldValue.split(/\s+/).filter(Boolean));
  const next = new Set(currentValue.split(/\s+/).filter(Boolean));
  for (const token of prev) {
    if (!next.has(token) && !TRANSIENT_VISUAL_CLASSES.has(token)) return false;
  }
  for (const token of next) {
    if (!prev.has(token) && !TRANSIENT_VISUAL_CLASSES.has(token)) return false;
  }
  return true;
}

function isRelevantMutation(mutation: MutationRecord): boolean {
  const target = mutation.target;
  if (target instanceof Element && target.closest(NOISE_MUTATION_ANCESTOR)) {
    return false;
  }
  if (mutation.type === "attributes") {
    if (mutation.attributeName === "class" && target instanceof Element) {
      return !onlyTransientClassesChanged(target, mutation.oldValue);
    }
    return true;
  }
  if (mutation.type === "childList") {
    if (mutation.addedNodes.length === 0 && mutation.removedNodes.length === 0) return false;
    for (const node of Array.from(mutation.addedNodes)) {
      if (!isNoiseNode(node)) return true;
    }
    for (const node of Array.from(mutation.removedNodes)) {
      if (!isNoiseNode(node)) return true;
    }
    return false;
  }
  return true;
}

function defaultHorizontal(step: TutorialStep): "right" | "center" {
  return step.dockPosition === "top" ? "right" : "center";
}

export class TutorialOverlay {
  private readonly director: TutorialDirector;
  private readonly board: Board;
  private readonly doc: Document;
  private readonly win: Window | null;
  private readonly onExit?: () => void;
  private readonly getSnapshot?: () => DreamSnapshot | null;

  private root: HTMLElement;
  private hud: TutorialHud;

  private lastSnapshot: DreamSnapshot | null = null;
  private shown = false;
  private destroyed = false;

  /** Elements that currently carry `.tutorial-focus` (ours). */
  private focusTargets = new Set<Element>();
  private renderedPanelKey: string | null = null;
  private nudgeTimer: number | null = null;
  private darkCueTimer: number | null = null;
  private darkTurnCue = false;
  private observer: MutationObserver | null = null;
  private mutationScheduled = false;

  private readonly offDirector: () => void;
  private readonly offSync: () => void;
  private readonly offReset: () => void;
  private readonly offCue: () => void;

  constructor(options: TutorialOverlayOptions) {
    this.director = options.director;
    this.board = options.board;
    this.doc = options.document ?? (typeof document !== "undefined" ? document : (null as never));
    this.win = this.doc.defaultView ?? (typeof window !== "undefined" ? window : null);
    this.onExit = options.onExit;
    this.getSnapshot = options.getSnapshot;
    this.root = options.root ?? this.doc.getElementById("wrap") ?? this.doc.body;
    this.hud = new TutorialHud({ document: this.doc, root: this.root });
    this.lastSnapshot = options.getSnapshot?.() ?? null;

    this.offDirector = this.director.onChange(this.handleDirectorEvent);
    this.offSync = this.board.addSyncListener(this.handleBoardSync);
    this.offReset = this.board.addResetListener(this.handleBoardReset);
    this.offCue = this.board.addCueListener(this.handleBoardCue);
    this.doc.addEventListener("keydown", this.handleKeyDown);
    this.win?.addEventListener("resize", this.handleResize);

    // Constructed mid-run? Show immediately (replay/collision-proof).
    if (this.director.currentStep) this.show();
  }

  // ── Public API (ticket 04) ────────────────────────────────────────────────

  /** Show the overlay for the director's current step. Safe on every start/replay. */
  show(): void {
    if (this.destroyed) return;
    this.shown = true;
    this.clearDarkTurnCue();
    this.clearNudgeTimer();
    this.refresh();
  }

  /**
   * Push the latest board snapshot and refresh every artifact. Optional — the
   * overlay already listens to board syncs; call this after an out-of-band
   * state change (e.g. selectionIds set without a sync).
   */
  sync(snapshot?: DreamSnapshot | null): void {
    if (this.destroyed) return;
    this.updateSnapshot(snapshot);
    if (!this.shown) return;
    this.refresh();
  }

  /** Remove the visuals without unsubscribing; `show()`/director.start() brings them back. */
  hide(): void {
    if (this.destroyed) return;
    this.shown = false;
    this.clearMountedDom();
  }

  /** Re-query spotlight selectors and re-apply `.tutorial-focus` (idempotent). */
  refreshFocus(): void {
    if (this.destroyed) return;
    const step = this.shown ? this.director.currentStep : null;
    this.applyFocus(step);
    if (step && this.panelEl()) this.positionPanel(step);
  }

  /** Shake/flash the coach panel for 280ms (also triggered by director nudge events). */
  nudge(): void {
    if (this.destroyed) return;
    const panel = this.panelEl();
    if (!panel) return;
    this.clearNudgeTimer();
    // Restart the CSS animation even when the class is already present.
    panel.classList.remove(NUDGE_CLASS);
    void panel.offsetWidth;
    panel.classList.add(NUDGE_CLASS);
    this.nudgeTimer = this.setTimeout(() => {
      this.nudgeTimer = null;
      panel.classList.remove(NUDGE_CLASS);
    }, NUDGE_MS);
  }

  /** Unsubscribe and remove every tutorial artifact; #acts is unwrapped exactly as Board left it. */
  destroy(): void {
    if (this.destroyed) return;
    this.clearMountedDom();
    this.destroyed = true;
    this.shown = false;
    this.offDirector();
    this.offSync();
    this.offReset();
    this.offCue();
    this.doc.removeEventListener("keydown", this.handleKeyDown);
    this.win?.removeEventListener("resize", this.handleResize);
  }

  // ── Director / board events ───────────────────────────────────────────────

  private readonly handleDirectorEvent = (event: TutorialDirectorEvent): void => {
    if (this.destroyed) return;
    switch (event.type) {
      case "start":
        this.shown = true;
        this.clearDarkTurnCue();
        this.clearNudgeTimer();
        this.panelEl()?.classList.remove(NUDGE_CLASS);
        this.refresh();
        break;
      case "advance":
        this.clearDarkTurnCue();
        this.clearNudgeTimer();
        this.panelEl()?.classList.remove(NUDGE_CLASS);
        if (this.shown) this.refresh();
        else this.clearMountedDom();
        break;
      case "nudge":
        if (this.shown) this.nudge();
        break;
      case "stop":
      case "finish":
        this.shown = false;
        this.clearMountedDom();
        break;
    }
  };

  private readonly handleBoardSync = (snapshot: DreamSnapshot): void => {
    this.lastSnapshot = snapshot;
    if (this.destroyed || !this.shown) return;
    if (this.director.currentStep) this.refresh(snapshot);
    else this.clearMountedDom();
  };

  private readonly handleBoardReset = (): void => {
    if (this.destroyed || !this.shown || !this.director.currentStep) return;
    // Board.resetView() rebuilds #stage.innerHTML: old cards/zones/anchors and
    // the backdrop are gone. Drop stale focus/badges and re-attach the backdrop
    // now; the following Board.sync re-creates zones and the HUD anchors.
    this.focusTargets.clear();
    clearScorePreviewBadges(this.doc);
    this.ensureBackdrop(this.doc.getElementById("stage"));
    this.refreshFocus();
  };

  private readonly handleBoardCue = (cue: DreamCue): void => {
    if (this.destroyed || !this.shown || !this.director.currentStep) return;
    if (!this.darkTurnCue && !DARK_TURN_START_CUES.has(cue.kind)) return;
    this.darkTurnCue = true;
    this.updateBackdropVisibility();
    this.clearDarkTimer();
    // Every cue during the Dark Turn keeps the dimmer hidden; the next step (or
    // the fallback timer when the run stalls on a summary) restores it.
    this.darkCueTimer = this.setTimeout(() => {
      this.darkCueTimer = null;
      this.darkTurnCue = false;
      this.updateBackdropVisibility();
    }, DARK_CUE_RESTORE_MS);
  };

  private readonly handleResize = (): void => {
    if (this.destroyed) return;
    const step = this.shown ? this.director.currentStep : null;
    if (step && this.panelEl()) this.positionPanel(step);
  };

  private readonly handleKeyDown = (event: Event): void => {
    const keyEvent = event as KeyboardEvent;
    if (this.destroyed || !this.shown) return;
    if (!this.panelEl() || !this.director.currentStep) return;
    if (keyEvent.defaultPrevented || keyEvent.repeat) return;
    if (keyEvent.altKey || keyEvent.ctrlKey || keyEvent.metaKey) return;
    if (keyEvent.isComposing) return;
    const key = keyEvent.key;
    if (key !== "Enter" && key !== " " && key !== "Spacebar" && key !== "Space") return;
    const step = this.director.currentStep;
    if (step.allowedInput.manualNext !== true || step.allowedInput.freePlay === true) return;
    if (this.isInteractiveFocus(keyEvent.target)) return;
    keyEvent.preventDefault();
    this.director.manualNext();
  };

  private isInteractiveFocus(target: EventTarget | null): boolean {
    const candidates: Array<Element | null> = [
      this.doc.activeElement,
      target instanceof Element ? target : null,
    ];
    for (const element of candidates) {
      if (!element) continue;
      const tag = element.tagName;
      if (tag === "BUTTON" || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "A") {
        return true;
      }
      if ((element as HTMLElement).isContentEditable) return true;
      if (element.closest("button, input, textarea, select, a[href], [contenteditable='true']")) {
        return true;
      }
    }
    return false;
  }

  // ── Refresh pipeline ──────────────────────────────────────────────────────

  private updateSnapshot(snapshot?: DreamSnapshot | null): DreamSnapshot | null {
    if (snapshot) this.lastSnapshot = snapshot;
    else if (snapshot === undefined) {
      const read = this.getSnapshot?.();
      if (read) this.lastSnapshot = read;
    }
    return this.lastSnapshot;
  }

  private refresh(snapshot?: DreamSnapshot | null): void {
    if (this.destroyed) return;
    this.updateSnapshot(snapshot);
    if (!this.shown) {
      this.clearMountedDom();
      return;
    }
    const step = this.director.currentStep;
    if (!step) {
      this.clearMountedDom();
      return;
    }
    if (!this.ensureMounted()) return;

    const panel = this.panelEl();
    if (panel) this.renderPanel(step, panel);
    this.syncPanelHost();
    this.updateBackdropVisibility();
    this.hud.sync(this.lastSnapshot);
    this.renderScorePreview(this.lastSnapshot);
    this.applyFocus(step);
    this.positionPanel(step);
  }

  private ensureMounted(): boolean {
    if (!this.root.isConnected) {
      const nextRoot = this.doc.getElementById("wrap") ?? this.doc.body;
      if (nextRoot && nextRoot !== this.root) {
        this.hud.destroy();
        this.root = nextRoot;
        this.hud = new TutorialHud({ document: this.doc, root: this.root });
      }
    }
    // Guard every class write: MutationObservers fire on classList.add even
    // when the token is already present in some DOM implementations (notably
    // happy-dom), so an unguarded add here would re-trigger our own observer
    // on every refresh and spin forever.
    if (!this.root.classList.contains("tutorial-active")) {
      this.root.classList.add("tutorial-active");
    }
    const stage = this.doc.getElementById("stage");
    if (stage && !stage.classList.contains("tutorial-active")) {
      stage.classList.add("tutorial-active");
    }
    this.ensurePanel();
    this.ensureBackdrop(stage);
    this.startObserver();
    return true;
  }

  private ensurePanel(): HTMLElement {
    let panel = this.doc.querySelector<HTMLElement>(`.${COACH_PANEL_CLASS}`);
    if (!panel) {
      panel = this.doc.createElement("div");
      panel.className = COACH_PANEL_CLASS;
      panel.setAttribute("role", "region");
      panel.setAttribute("aria-label", "Guided Tutorial coach");
      this.root.appendChild(panel);
    }
    return panel;
  }

  private ensureBackdrop(stage: HTMLElement | null): HTMLElement {
    const host: HTMLElement = stage ?? this.root;
    let backdrop = this.doc.querySelector<HTMLElement>(`.${BACKDROP_CLASS}`);
    if (!backdrop) {
      backdrop = this.doc.createElement("div");
      backdrop.className = BACKDROP_CLASS;
      backdrop.setAttribute("aria-hidden", "true");
      backdrop.dataset.hidden = "false";
    }
    if (backdrop.parentElement !== host) host.appendChild(backdrop);
    return backdrop;
  }

  private panelEl(): HTMLElement | null {
    return (
      this.root.querySelector<HTMLElement>(`.${COACH_PANEL_CLASS}`) ??
      this.doc.querySelector<HTMLElement>(`.${COACH_PANEL_CLASS}`)
    );
  }

  private backdropEl(): HTMLElement | null {
    return this.doc.querySelector<HTMLElement>(`.${BACKDROP_CLASS}`);
  }

  // ── Coach panel ───────────────────────────────────────────────────────────

  private renderPanel(step: TutorialStep, panel: HTMLElement): void {
    if (panel.dataset.dock !== step.dockPosition) panel.dataset.dock = step.dockPosition;
    if (panel.dataset.step !== step.id) panel.dataset.step = step.id;
    // Phones dock the coach over the turn bar; a step that ends with End Turn
    // has to leave that button reachable.
    const endsTurn = String(step.allowedInput.allowEndTurn === true);
    if (panel.dataset.endsTurn !== endsTurn) panel.dataset.endsTurn = endsTurn;
    const key = panelKey(step);
    if (this.renderedPanelKey === key && panel.firstElementChild) return;
    this.renderedPanelKey = key;

    const manualNext = step.allowedInput.manualNext === true;
    panel.innerHTML =
      '<div class="tutorial-coach-header">' +
      `<span class="tutorial-step-pill">${escapeHtml(step.stepLabel)}</span>` +
      '<button type="button" class="tutorial-exit" data-tutorial-action="exit" aria-label="Exit Tutorial to Main Menu">Exit Tutorial</button>' +
      "</div>" +
      `<h2 class="tutorial-coach-title">${escapeHtml(step.title)}</h2>` +
      `<div class="tutorial-coach-body" aria-live="polite" aria-atomic="true">${this.inputCopy(step.bodyHtml)}</div>` +
      (manualNext
        ? '<div class="tutorial-coach-footer"><button type="button" class="go tutorial-continue" data-tutorial-action="continue">Continue →</button></div>'
        : "");

    panel
      .querySelector<HTMLButtonElement>('[data-tutorial-action="exit"]')
      ?.addEventListener("click", () => {
        this.onExit?.();
      });
    panel
      .querySelector<HTMLButtonElement>('[data-tutorial-action="continue"]')
      ?.addEventListener("click", () => {
        this.director.manualNext();
      });
  }

  /** The script says "Click"; on a phone or any touch screen it says "Tap". */
  private inputCopy(html: string): string {
    const touch =
      this.root.dataset.board === "phone" ||
      Boolean(this.win?.matchMedia?.("(pointer: coarse)").matches);
    return touch ? html.replace(/\bClick\b/g, "Tap").replace(/\bclick\b/g, "tap") : html;
  }

  /**
   * Keep the panel inside #wrap normally, but relocate it to <body> while the
   * #veil dialog is open so its z-index can exceed the z-5000 veil (a child of
   * the z-1 #wrap stacking context can never rise above it). The Exit button
   * and instructions therefore stay readable/clickable during modal steps.
   */
  private syncPanelHost(): void {
    const panel = this.panelEl();
    if (!panel) return;
    const veil = this.doc.getElementById("veil");
    const overVeil = Boolean(veil && !veil.hidden);
    if (overVeil) {
      if (panel.parentElement !== this.doc.body) this.doc.body.appendChild(panel);
      if (!panel.classList.contains("is-over-veil")) panel.classList.add("is-over-veil");
    } else {
      if (panel.parentElement !== this.root) this.root.appendChild(panel);
      if (panel.classList.contains("is-over-veil")) panel.classList.remove("is-over-veil");
    }
  }

  private updateBackdropVisibility(): void {
    const backdrop = this.backdropEl();
    if (!backdrop) return;
    const step = this.director.currentStep;
    const hidden =
      !step ||
      step.strictGate === false ||
      step.allowedInput.freePlay === true ||
      this.darkTurnCue;
    if (backdrop.classList.contains("is-hidden") !== hidden) {
      backdrop.classList.toggle("is-hidden", hidden);
    }
    const flag = String(hidden);
    if (backdrop.dataset.hidden !== flag) backdrop.dataset.hidden = flag;
  }

  /**
   * Choose a horizontal placement (desktop) or top/bottom dock (mobile) that
   * keeps the panel off the active spotlight targets where the viewport allows.
   * CSS still owns the base `top: 16px` / `bottom: 20px` / `max-width: 440px`
   * anchors; this only adds `data-horizontal` and `.is-flipped`.
   */
  private positionPanel(step: TutorialStep): void {
    const panel = this.panelEl();
    if (!panel) return;
    const win = this.win;
    const vw = win?.innerWidth ?? 0;
    const vh = win?.innerHeight ?? 0;
    if (vw <= 0 || vh <= 0) {
      const fallback = defaultHorizontal(step);
      if (panel.dataset.horizontal !== fallback) panel.dataset.horizontal = fallback;
      return;
    }
    const targets = this.visibleTargetBoxes(vw, vh);
    const mobile = vw < MOBILE_BREAKPOINT;
    if (mobile) {
      if (panel.dataset.horizontal !== "mobile") panel.dataset.horizontal = "mobile";
      const width = Math.max(240, Math.min(panel.offsetWidth || vw - MOBILE_EDGE * 2, vw - MOBILE_EDGE * 2));
      const height = panel.offsetHeight || 170;
      const topBox: Box = {
        left: MOBILE_EDGE,
        top: MOBILE_EDGE,
        right: MOBILE_EDGE + width,
        bottom: MOBILE_EDGE + height,
      };
      const bottomBox: Box = {
        left: MOBILE_EDGE,
        top: vh - MOBILE_EDGE - height,
        right: MOBILE_EDGE + width,
        bottom: vh - MOBILE_EDGE,
      };
      const defaultBox = step.dockPosition === "top" ? topBox : bottomBox;
      const otherBox = step.dockPosition === "top" ? bottomBox : topBox;
      const scoreOf = (box: Box): number =>
        targets.reduce((sum, target) => sum + overlapArea(box, target), 0);
      const flip = scoreOf(otherBox) + 2000 < scoreOf(defaultBox);
      if (panel.classList.contains("is-flipped") !== flip) panel.classList.toggle("is-flipped", flip);
      return;
    }
    if (panel.classList.contains("is-flipped")) panel.classList.remove("is-flipped");
    const width = panel.offsetWidth || 440;
    const height = panel.offsetHeight || 170;
    const top = step.dockPosition === "top";
    const candidates: ReadonlyArray<"right" | "left" | "center"> = top
      ? ["right", "left", "center"]
      : ["center", "right", "left"];
    let best: "right" | "left" | "center" = candidates[0]!;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const candidate of candidates) {
      const left =
        candidate === "right"
          ? vw - DESKTOP_EDGE - width
          : candidate === "left"
            ? DESKTOP_EDGE
            : Math.round((vw - width) / 2);
      const topY = top ? DESKTOP_EDGE : vh - DESKTOP_BOTTOM - height;
      const box: Box = { left, top: topY, right: left + width, bottom: topY + height };
      const score = targets.reduce((sum, target) => sum + overlapArea(box, target), 0);
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
        if (score === 0) break;
      }
    }
    if (panel.dataset.horizontal !== best) panel.dataset.horizontal = best;
  }

  private visibleTargetBoxes(vw: number, vh: number): Box[] {
    const boxes: Box[] = [];
    for (const element of this.doc.querySelectorAll<HTMLElement>(`.${FOCUS_CLASS}`)) {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw) continue;
      boxes.push({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    }
    return boxes;
  }

  // ── Focus / badges ────────────────────────────────────────────────────────

  private renderScorePreview(snapshot: DreamSnapshot | null): void {
    if (!snapshot) {
      clearScorePreviewBadges(this.doc);
      return;
    }
    // Strict steps may restrict which candidates are legitimate choices (Step
    // 3 allows only bmem:5). Free play has no pickCardIds, so every candidate
    // keeps its badge as before, as do general previews with no allow-list.
    const step = this.director.currentStep;
    const allowedCardIds = step?.strictGate ? step.allowedInput.pickCardIds : undefined;
    renderScorePreviewBadges(
      snapshot,
      this.board,
      this.doc,
      allowedCardIds ? { allowedCardIds } : undefined,
    );
  }

  private applyFocus(step: TutorialStep | null): void {
    const desired = new Set<Element>();
    if (this.shown && step) {
      for (const selector of step.spotlightSelectors) {
        let matches: NodeListOf<Element>;
        try {
          matches = this.doc.querySelectorAll(selector);
        } catch {
          continue;
        }
        matches.forEach((element) => desired.add(element));
      }
    }
    for (const element of this.focusTargets) {
      if (!desired.has(element)) element.classList.remove(FOCUS_CLASS);
    }
    // Sweep strays too (e.g. nodes another layer cloned, or a previous overlay).
    this.doc.querySelectorAll(`.${FOCUS_CLASS}`).forEach((element) => {
      if (!desired.has(element)) element.classList.remove(FOCUS_CLASS);
    });
    for (const element of desired) {
      if (!element.classList.contains(FOCUS_CLASS)) element.classList.add(FOCUS_CLASS);
    }
    this.focusTargets = desired;
  }

  // ── MutationObserver ──────────────────────────────────────────────────────

  private startObserver(): void {
    if (this.observer || typeof MutationObserver === "undefined") return;
    const target = this.doc.body ?? this.root;
    if (!target) return;
    this.observer = new MutationObserver(this.handleMutations);
    this.observer.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "hidden"],
      attributeOldValue: true,
    });
  }

  private readonly handleMutations = (mutations: MutationRecord[]): void => {
    if (this.destroyed || this.mutationScheduled) return;
    if (!this.shown || !this.director.currentStep) return;
    if (!mutations.some(isRelevantMutation)) return;
    this.mutationScheduled = true;
    const run = (): void => {
      this.mutationScheduled = false;
      if (this.destroyed || !this.shown || !this.director.currentStep) return;
      this.refresh();
    };
    if (typeof queueMicrotask === "function") queueMicrotask(run);
    else Promise.resolve().then(run);
  };

  // ── Teardown ──────────────────────────────────────────────────────────────

  private clearMountedDom(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    this.mutationScheduled = false;
    this.clearNudgeTimer();
    this.clearDarkTimer();
    this.darkTurnCue = false;
    this.focusTargets = new Set();
    clearTutorialArtifacts(this.doc);
    this.renderedPanelKey = null;
  }

  private clearDarkTurnCue(): void {
    this.clearDarkTimer();
    this.darkTurnCue = false;
  }

  private clearNudgeTimer(): void {
    if (this.nudgeTimer !== null) {
      this.clearTimer(this.nudgeTimer);
      this.nudgeTimer = null;
    }
  }

  private clearDarkTimer(): void {
    if (this.darkCueTimer !== null) {
      this.clearTimer(this.darkCueTimer);
      this.darkCueTimer = null;
    }
  }

  private setTimeout(callback: () => void, ms: number): number {
    if (this.win) return this.win.setTimeout(callback, ms);
    return globalThis.setTimeout(callback, ms) as unknown as number;
  }

  private clearTimer(id: number): void {
    if (this.win) this.win.clearTimeout(id);
    else globalThis.clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
  }
}
