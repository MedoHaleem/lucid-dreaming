import type { CardView, ContestResult, DreamSnapshot, ScoreView } from "../../game/types";
import { escapeHtml, prefersReducedMotion } from "../dom";
import { getPacingRate } from "../pacing";
import { setReelText } from "../reel";
import { contestBalanceFor } from "./layers/contest-scale.layer";

/**
 * Phase 4.2 B — the waking ceremony (spec §3 "Sequential end-of-dream waking
 * tally" + §4 "Reduced motion").
 *
 * A finished dream is tallied in three sequential movements:
 *
 *   A. Memory tally — `zones.memory` is walked left → right on a 300ms beat
 *      (150ms at 2× pace, 8ms in `?fast=1`). The actual board card pulses
 *      (`.is-tally-pulsing`), an optional stardust trail flies toward the
 *      Bright or Dark score (`onTrail`), and the two visible tally counters
 *      roll with the shared slot reels as each card's value is credited.
 *   B. Contests — three 420ms beats (210ms at 2×, 8ms fast), in the fixed
 *      order Companions → Memories → Places. Each beat tilts the beam, rolls
 *      its counts, resolves that row's +5 / -5 / 0 badge and running contest
 *      swing, credits the matching tally, plays the rising bonus chime and
 *      fires a medium impact (`onImpact(2)`). The final banner is NOT revealed
 *      until all three have settled.
 *   C. Reveal — the Bright/Dark counters snap/roll to the authoritative
 *      `score.bright` / `score.dark` totals, `#contest-needle` gets
 *      `.is-settled`, and the waking title + final score appear for the hold.
 *
 * Timing is derived only from `wakingTiming` (see below); all timers live in
 * one local set and are cleared on settlement, skip or `clearWakingCeremony`.
 *
 * Reduced-motion path: fixed ~50ms memory/contest beats, a 300ms hold and no
 * dust or impacts; the pulse class keeps a static highlight and the reels show
 * the exact new numbers. The total stays under 1.5s for any realistic memory
 * count. `?fast=1` keeps the same sequence but compresses every beat to 8ms.
 *
 * This module is presentation-only: it never mutates the snapshot, never
 * blocks on audio, and never uses `#veil`/`#dlg` (the autoplay harness treats
 * an open veil as a dialog). It is driven entirely by timers, can be skipped
 * at any moment with a click / Enter / Space / Escape, and cleans up every
 * node, listener, timer and transient board class when it settles — whether
 * it was skipped or ran out the clock.
 */

export type WakingPose = "peace" | "troubled" | "unsure";

export type WakingDelta = 5 | 0 | -5;

export type WakingTallySide = "bright" | "dark";

/** Per-memory-card beat on the full-motion 1× path (150ms at 2× pace). */
export const WAKING_MEMORY_STEP_MS = 300;
/** Per-contest beat on the full-motion 1× path (210ms at 2× pace). */
export const WAKING_CONTEST_STEP_MS = 420;
/**
 * Back-compat alias for the contest beat: older callers imported
 * `WAKING_STEP_MS` when the ceremony was three 700ms weighings. It now equals
 * `WAKING_CONTEST_STEP_MS`; use `wakingTiming(...).memoryStepMs` for Phase A.
 */
export const WAKING_STEP_MS = WAKING_CONTEST_STEP_MS;
export const WAKING_HOLD_MS = 800;
const WAKING_CONTEST_COUNT = 3;
export const WAKING_GLITCH_MS = 180;

/**
 * Base ceremony length with NO accumulated memory cards: three 420ms contest
 * beats + the 800ms held reveal. A finished snapshot adds
 * `memoryCount * WAKING_MEMORY_STEP_MS`; call `wakingTiming(false, count)` or
 * `wakingCeremonyMs(count)` for the exact duration.
 */
export const WAKING_CEREMONY_MS =
  WAKING_CONTEST_COUNT * WAKING_CONTEST_STEP_MS + WAKING_HOLD_MS;

/** `?fast=1` compresses every memory/contest beat to 8ms and the hold to 8ms. */
export const WAKING_FAST_STEP_MS = 8;
export const WAKING_FAST_HOLD_MS = 8;
export const WAKING_FAST_CEREMONY_MS =
  WAKING_CONTEST_COUNT * WAKING_FAST_STEP_MS + WAKING_FAST_HOLD_MS;

/** Vestibular-safe path: fixed ~50ms beats, no flight/pulse theatre. */
export const WAKING_REDUCED_MEMORY_STEP_MS = 50;
export const WAKING_REDUCED_CONTEST_STEP_MS = 50;
export const WAKING_REDUCED_HOLD_MS = 300;
/** Cap for the reduced-motion memory phase; total stays below 1.5s. */
const WAKING_REDUCED_MEMORY_BUDGET_MS = 850;
export const WAKING_REDUCED_CEREMONY_MAX_MS =
  WAKING_REDUCED_MEMORY_BUDGET_MS +
  WAKING_CONTEST_COUNT * WAKING_REDUCED_CONTEST_STEP_MS +
  WAKING_REDUCED_HOLD_MS;

const STEP_LABELS = ["Companions", "Memories", "Places"] as const;
const POSE_CLASSES = ["waking-pose--peace", "waking-pose--troubled", "waking-pose--unsure"] as const;
const SKIP_KEYS = new Set(["Enter", " ", "Spacebar", "Escape"]);
const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");
const NIGHTMARE_REASON = /your worst fear caught up|jolt(?:ed)? awake/i;

/**
 * Duck-typed slice of `DreamAudio` the ceremony may touch (all optional).
 * `playScoreChime` is preferred for each memory credit, `playBonusChime` for
 * each contest bonus; `playChime(step, tone)` is the generic fallback used only
 * when the specialised voice is absent.
 */
export interface WakingCeremonyAudio {
  awakenSweep?(): void;
  setSubconsciousMode?(mode: "lucid" | "submerged"): void;
  playProcedural?(name: "wakingChime"): void;
  /** Three-note score chime for a memory card (or tally) landing on a side. */
  playScoreChime?(side: "bright" | "dark"): void;
  /** Rising triad: `index` 0 → 1 → 2 for Companions → Memories → Places. */
  playBonusChime?(index: number): void;
  /** Generic fallback chime `(beatIndex, tone)`; accepts "bright" | "dark". */
  playChime?(step: number, tone?: string): void;
}

export interface WakingCeremonyOptions {
  audio?: WakingCeremonyAudio | null;
  /** Near-instant beats for the `?fast=1` e2e/autoplay mode. */
  fast?: boolean;
  /** Injected board lookup; falls back to `.card[data-card-id="…"]` in the document. */
  getCardElement?(cardId: string): HTMLElement | null | undefined;
  /**
   * Stardust trail hook for a memory card. Called once per crediting memory
   * on the full-motion, non-fast path with the card's current DOMRect.
   */
  onTrail?(from: DOMRect, side: "bright" | "dark"): void;
  /**
   * Stage impact hook for each contest bonus. Called with tier 2 once per
   * contest on the full-motion, non-fast path.
   */
  onImpact?(tier: 1 | 2 | 3): void;
}

export interface WakingTiming {
  /** Legacy alias for `contestStepMs` (pre-memory-phase callers). */
  stepMs: number;
  memoryStepMs: number;
  contestStepMs: number;
  holdMs: number;
  totalMs: number;
  glitchMs: number;
  /** Total duration of Phase A (memoryCount × memoryStepMs). */
  memoryMs: number;
  /** Total duration of Phase B (3 contest beats). */
  contestMs: number;
  memoryCount: number;
  fast: boolean;
  reducedMotion: boolean;
}

interface TimingInputs {
  memoryStepMs: number;
  contestStepMs: number;
  holdMs: number;
  glitchMs: number;
  memoryCount: number;
  fast: boolean;
  reducedMotion: boolean;
}

function makeTiming(input: TimingInputs): WakingTiming {
  const memoryMs = input.memoryCount * input.memoryStepMs;
  const contestMs = WAKING_CONTEST_COUNT * input.contestStepMs;
  return {
    stepMs: input.contestStepMs,
    memoryStepMs: input.memoryStepMs,
    contestStepMs: input.contestStepMs,
    holdMs: input.holdMs,
    totalMs: memoryMs + contestMs + input.holdMs,
    glitchMs: input.glitchMs,
    memoryMs,
    contestMs,
    memoryCount: input.memoryCount,
    fast: input.fast,
    reducedMotion: input.reducedMotion,
  };
}

/**
 * Exact beats for a ceremony with `memoryCount` accumulated memory cards.
 *
 * - `fast`: every memory/contest beat is 8ms, hold 8ms (32ms + 8ms/card).
 * - reduced motion: 50ms beats (shortened only when many memories would push
 *   the memory phase over the 850ms budget), 300ms hold; total ≤ 1300ms.
 * - normal: 300 / 420 / 800ms, divided by the player's 1× / 2× pace.
 */
export function wakingTiming(
  fast = false,
  memoryCount = 0,
  reducedMotion = false,
): WakingTiming {
  const memories = Number.isFinite(memoryCount) && memoryCount > 0 ? Math.floor(memoryCount) : 0;
  if (fast) {
    return makeTiming({
      memoryStepMs: WAKING_FAST_STEP_MS,
      contestStepMs: WAKING_FAST_STEP_MS,
      holdMs: WAKING_FAST_HOLD_MS,
      glitchMs: WAKING_FAST_STEP_MS,
      memoryCount: memories,
      fast: true,
      reducedMotion: false,
    });
  }
  if (reducedMotion) {
    const memoryStepMs =
      memories > 0
        ? Math.max(
            1,
            Math.min(
              WAKING_REDUCED_MEMORY_STEP_MS,
              Math.floor(WAKING_REDUCED_MEMORY_BUDGET_MS / memories),
            ),
          )
        : WAKING_REDUCED_MEMORY_STEP_MS;
    return makeTiming({
      memoryStepMs,
      contestStepMs: WAKING_REDUCED_CONTEST_STEP_MS,
      holdMs: WAKING_REDUCED_HOLD_MS,
      glitchMs: 0,
      memoryCount: memories,
      fast: false,
      reducedMotion: true,
    });
  }
  // Player-controlled 1× / 2× pacing only shortens the normal ceremony; the
  // e2e `?fast=1` and reduced-motion paths above stay untouched. Every beat
  // timeout in `playWakingCeremony` is derived from these scaled values.
  const rate = getPacingRate();
  const pace = (ms: number) => Math.max(1, Math.round(ms / rate));
  return makeTiming({
    memoryStepMs: pace(WAKING_MEMORY_STEP_MS),
    contestStepMs: pace(WAKING_CONTEST_STEP_MS),
    holdMs: pace(WAKING_HOLD_MS),
    glitchMs: pace(WAKING_GLITCH_MS),
    memoryCount: memories,
    fast: false,
    reducedMotion: false,
  });
}

/** Convenience wrapper: exact ceremony duration for a memory count. */
export function wakingCeremonyMs(
  memoryCount = 0,
  fast = false,
  reducedMotion = false,
): number {
  return wakingTiming(fast, memoryCount, reducedMotion).totalMs;
}

/**
 * Which waking backdrop the dream earned. A nightmare jolt always wins over
 * the numeric score (the fear card's 11 dark points usually already do).
 */
export function wakingPoseFor(snapshot: DreamSnapshot): WakingPose {
  const score = snapshot.score;
  if (NIGHTMARE_REASON.test(snapshot.outcome?.why ?? "")) return "troubled";
  const finalScore = score.bright - score.dark;
  if (finalScore > 0) return "peace";
  if (finalScore < 0) return "troubled";
  return "unsure";
}

/** The +5 bonus the contest awards: +5 bright, -5 dark (Depth V ties included), 0 on a tie. */
export function contestDelta(
  contest: Pick<ContestResult, "brightCount" | "darkCount" | "tieToDark">,
): WakingDelta {
  if (contest.brightCount > contest.darkCount) return 5;
  if (contest.darkCount > contest.brightCount || contest.tieToDark) return -5;
  return 0;
}

export interface WakingMemoryEntry {
  cardId: string;
  name: string;
  kind: CardView["kind"] | null;
  side: WakingTallySide | null;
  value: number;
}

function memorySideOf(card: CardView): WakingTallySide | null {
  if (card.kind === "fear") return "dark";
  if (card.kind === "ally" || card.kind === "bmem") return "bright";
  if (card.kind === "enemy" || card.kind === "dmem" || card.kind === "terror") return "dark";
  if (card.kind === "loc") {
    return card.tone === "b" ? "bright" : card.tone === "d" ? "dark" : null;
  }
  return null;
}

/**
 * Pure left-to-right memory tally derived from `zones.memory`: every card is
 * pulsed, while only bright/dark-aligned values move a tally (an uncertain
 * location is still counted as a card, but credits neither side).
 */
export function wakingMemoryEntries(snapshot: DreamSnapshot): WakingMemoryEntry[] {
  const memory = Array.isArray(snapshot?.zones?.memory) ? snapshot.zones.memory : [];
  return memory.map((cardId) => {
    const card = snapshot.cards?.[cardId];
    if (!card) {
      return { cardId, name: cardId, kind: null, side: null, value: 0 };
    }
    return {
      cardId,
      name: card.name || cardId,
      kind: card.kind,
      side: memorySideOf(card),
      value: Number.isFinite(card.v) ? card.v : 0,
    };
  });
}

function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

function tiltFor(delta: WakingDelta): "bright" | "dark" | "tie" {
  if (delta > 0) return "bright";
  if (delta < 0) return "dark";
  return "tie";
}

function deltaPhrase(delta: WakingDelta): string {
  if (delta > 0) return `Bright wins +${delta}`;
  if (delta < 0) return `Dark wins ${delta}`;
  return "Tie, no swing";
}

interface WakingStepModel {
  index: number;
  label: string;
  title: string;
  bonusLine: string;
  counts: string;
  brightCount: number;
  darkCount: number;
  delta: WakingDelta;
}

function buildSteps(score: ScoreView): WakingStepModel[] {
  const contests = Array.isArray(score?.contests) ? score.contests : [];
  return contests.slice(0, STEP_LABELS.length).map((contest, index) => ({
    index,
    label: STEP_LABELS[index] ?? contest.title,
    title: contest.title,
    bonusLine: contest.bonusLine,
    counts:
      `${contest.brightCount} ${contest.brightLabel} · ${contest.darkCount} ${contest.darkLabel}` +
      (contest.tieToDark ? " · tie to Dark" : ""),
    brightCount: contest.brightCount,
    darkCount: contest.darkCount,
    delta: contestDelta(contest),
  }));
}

function stepsMarkup(steps: readonly WakingStepModel[]): string {
  return steps
    .map(
      (step) =>
        `<li class="waking-step" data-step="${step.index}" data-state="pending" title="${escapeHtml(step.bonusLine || step.title)}">` +
        `<span class="waking-step__name">${escapeHtml(step.label)}</span>` +
        `<span class="waking-step__counts">${escapeHtml(step.counts)}</span>` +
        '<span class="waking-step__delta" data-delta-badge aria-hidden="true">·</span>' +
        "</li>",
    )
    .join("");
}

function talliesMarkup(): string {
  return [
    '<div class="waking-tallies" data-tallies data-lead="tie" role="group" aria-label="Bright and Dark totals">',
    '<div class="waking-tally-count waking-tally-count--bright">',
    '<span class="waking-tally-count__name">Bright</span>',
    '<b class="waking-tally-count__value" data-tally-bright>0</b>',
    "</div>",
    '<span class="waking-tallies__mark" aria-hidden="true">✦</span>',
    '<div class="waking-tally-count waking-tally-count--dark">',
    '<span class="waking-tally-count__name">Dark</span>',
    '<b class="waking-tally-count__value" data-tally-dark>0</b>',
    "</div>",
    "</div>",
  ].join("");
}

function memoryStripMarkup(entries: readonly WakingMemoryEntry[]): string {
  const pips = entries
    .map(
      (entry, index) =>
        `<i class="waking-memory-pip" data-memory-pip="${index}" data-side="${entry.side ?? "none"}" data-state="pending"></i>`,
    )
    .join("");
  return (
    `<div class="waking-memory-strip${entries.length === 0 ? " is-empty" : ""}" data-memory-strip>` +
    '<span class="waking-memory-strip__label">Memories</span>' +
    `<span class="waking-memory-strip__pips" aria-hidden="true">${pips}</span>` +
    `<span class="waking-memory-strip__progress" data-memory-progress>0 / ${entries.length}</span>` +
    "</div>"
  );
}

function overlayMarkup(
  score: ScoreView,
  steps: readonly WakingStepModel[],
  entries: readonly WakingMemoryEntry[],
): string {
  const firstStep = steps[0];
  const initialBeamLabel =
    entries.length > 0 ? "Counting memories" : (firstStep?.label ?? "The contests");
  return (
    '<div class="waking-ceremony__panel">' +
    '<p class="waking-eyebrow">The dream settles</p>' +
    '<h2 class="waking-heading">The dream weighs you</h2>' +
    '<div class="waking-beam" data-tilt="tie" data-beam-contest="' +
    escapeHtml(entries.length > 0 ? "Memory tally" : (firstStep?.label ?? "")) +
    '" aria-hidden="true">' +
    '<div class="waking-beam__bar">' +
    '<span class="waking-beam__pan waking-beam__pan--bright"><b>Bright</b><i data-beam-bright>0</i></span>' +
    '<span class="waking-beam__pan waking-beam__pan--dark"><b>Dark</b><i data-beam-dark>0</i></span>' +
    "</div>" +
    '<span class="waking-beam__post"></span><span class="waking-beam__foot"></span>' +
    `<span class="waking-beam__contest" data-beam-label>${escapeHtml(initialBeamLabel)}</span>` +
    "</div>" +
    talliesMarkup() +
    memoryStripMarkup(entries) +
    `<ol class="waking-steps" aria-label="Contests weighed">${stepsMarkup(steps)}</ol>` +
    '<div class="waking-tally" data-tally>' +
    '<span class="waking-tally__label">Contest swing</span>' +
    '<span class="waking-tally__value" data-running-total data-sign="zero">0</span>' +
    "</div>" +
    '<div class="waking-final" data-final aria-hidden="true">' +
    `<p class="waking-outcome" data-outcome>${escapeHtml(score.title)}</p>` +
    `<p class="waking-score" data-final-score>Bright ${escapeHtml(score.bright)} · Dark ${escapeHtml(score.dark)}</p>` +
    "</div>" +
    '<p class="waking-hint" aria-hidden="true">Click anywhere or press Enter, Space or Escape to wake</p>' +
    "</div>" +
    '<button type="button" class="waking-skip" data-action="skip">Skip</button>' +
    '<p class="waking-status" role="status" aria-live="polite" data-status></p>'
  );
}

function backdropMarkup(pose: WakingPose): string {
  if (pose === "troubled") {
    return '<div class="waking-glitch"></div><div class="waking-breath"></div>';
  }
  if (pose === "unsure") {
    return '<div class="waking-fog"><i></i><i></i><i></i></div>';
  }
  return '<div class="waking-dawn-glow"></div>';
}

function poseHosts(): HTMLElement[] {
  const hosts: HTMLElement[] = [];
  for (const id of ["app-root", "stage"]) {
    const host = document.getElementById(id);
    if (host) hosts.push(host);
  }
  return hosts;
}

/** Paints the outcome-specific backdrop behind the ceremony and end dialog. */
function mountBackdrop(pose: WakingPose): void {
  if (!document.body) return;
  backdropElement?.remove();
  const backdrop = document.createElement("div");
  backdrop.id = "waking-backdrop";
  backdrop.className = `waking-backdrop waking-backdrop--${pose}`;
  backdrop.dataset.wakingPose = pose;
  backdrop.setAttribute("aria-hidden", "true");
  backdrop.innerHTML = backdropMarkup(pose);
  document.body.appendChild(backdrop);
  backdropElement = backdrop;
  for (const host of poseHosts()) {
    host.classList.remove(...POSE_CLASSES);
    host.classList.add(`waking-pose--${pose}`);
    host.dataset.wakingPose = pose;
  }
}

function removeBackdrop(): void {
  backdropElement?.remove();
  backdropElement = null;
  document.getElementById("waking-backdrop")?.remove();
  for (const host of poseHosts()) {
    host.classList.remove(...POSE_CLASSES);
    delete host.dataset.wakingPose;
  }
  document.body?.classList.remove("waking-ceremony-open");
}

function safeCall(work: () => void): void {
  try {
    work();
  } catch {
    // Audio/particles are decoration: a missing or partial engine never stops waking.
  }
}

function focusSafely(target: HTMLElement): void {
  try {
    target.focus({ preventScroll: true });
  } catch {
    try {
      target.focus();
    } catch {
      // Focus is an enhancement; a partial DOM must not stop the ceremony.
    }
  }
}

function emptyRect(): DOMRect {
  return {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    toJSON: () => ({}),
  } as DOMRect;
}

interface ActiveCeremony {
  abort(): void;
}

let activeCeremony: ActiveCeremony | null = null;
let backdropElement: HTMLElement | null = null;

/**
 * Cancels any running ceremony (resolving its promise after cleanup) and
 * removes the waking backdrop + pose marks. Safe to call at any time; App
 * calls it when returning to setup or starting a new dream.
 */
export function clearWakingCeremony(): void {
  const running = activeCeremony;
  activeCeremony = null;
  running?.abort();
  removeBackdrop();
}

/**
 * Runs the skippable waking ceremony for a finished snapshot. Resolves once
 * the overlay has been removed (after the memory + contest tally and held
 * reveal, on the first click / Enter / Space / Escape, or after the tiny fast
 * beats). The backdrop is left in place until `clearWakingCeremony()` so the
 * ending dialog keeps its atmosphere.
 */
export function playWakingCeremony(
  snapshot: DreamSnapshot,
  options: WakingCeremonyOptions = {},
): Promise<void> {
  if (typeof document === "undefined" || !document.body) return Promise.resolve();
  activeCeremony?.abort();

  const pose = wakingPoseFor(snapshot);
  const score = snapshot.score;
  const steps = buildSteps(score);
  const entries = wakingMemoryEntries(snapshot);
  const fast = Boolean(options.fast);
  const motionReduced = !fast && prefersReducedMotion();
  // Vestibular-safe path: fixed ~50ms beats, static highlights, exact reels.
  // `?fast=1` stays tiny and independent of the player's 1× / 2× pace.
  const timing = wakingTiming(fast, entries.length, motionReduced);
  const motionTheatre = !fast && !motionReduced;
  const audio = options.audio ?? null;

  return new Promise<void>((resolve) => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timers = new Set<number>();
    const resolvedSteps = new Set<number>();
    let running = 0;
    let tallyBright = 0;
    let tallyDark = 0;
    let countedMemory = 0;
    let activePulse: { element: HTMLElement; timer: number } | null = null;
    let activePip: HTMLElement | null = null;
    let revealed = false;
    let finished = false;
    let gaspOpened = false;
    let handle: ActiveCeremony | null = null;

    const overlay = document.createElement("div");
    overlay.id = "waking-ceremony";
    overlay.className = "waking-ceremony";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Waking ceremony");
    overlay.setAttribute("tabindex", "-1");
    overlay.dataset.pose = pose;
    overlay.dataset.state = "weighing";
    overlay.dataset.phase = entries.length > 0 ? "memories" : "contests";
    overlay.dataset.memoryCount = String(entries.length);
    overlay.dataset.totalMs = String(timing.totalMs);
    if (options.fast) overlay.dataset.fast = "true";
    if (motionReduced) overlay.dataset.reducedMotion = "true";
    overlay.innerHTML = overlayMarkup(score, steps, entries);
    document.body.appendChild(overlay);
    document.body.classList.add("waking-ceremony-open");
    mountBackdrop(pose);

    const beam = overlay.querySelector<HTMLElement>(".waking-beam");
    const beamLabel = overlay.querySelector<HTMLElement>("[data-beam-label]");
    const beamBright = overlay.querySelector<HTMLElement>("[data-beam-bright]");
    const beamDark = overlay.querySelector<HTMLElement>("[data-beam-dark]");
    const totalEl = overlay.querySelector<HTMLElement>("[data-running-total]");
    const talliesEl = overlay.querySelector<HTMLElement>("[data-tallies]");
    const tallyBrightEl = overlay.querySelector<HTMLElement>("[data-tally-bright]");
    const tallyDarkEl = overlay.querySelector<HTMLElement>("[data-tally-dark]");
    const progressEl = overlay.querySelector<HTMLElement>("[data-memory-progress]");
    const finalEl = overlay.querySelector<HTMLElement>("[data-final]");
    const finalScoreEl = overlay.querySelector<HTMLElement>("[data-final-score]");
    const outcomeEl = overlay.querySelector<HTMLElement>("[data-outcome]");
    const statusEl = overlay.querySelector<HTMLElement>("[data-status]");
    const skipButton = overlay.querySelector<HTMLButtonElement>('[data-action="skip"]');

    const later = (ms: number, work: () => void): void => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        if (!finished) work();
      }, ms);
      timers.add(id);
    };

    function setStatus(text: string): void {
      if (statusEl) statusEl.textContent = text;
    }

    function restartPop(el: HTMLElement | null): void {
      if (!el) return;
      el.classList.remove("is-popping");
      // Restart the pop animation on every beat (offsetWidth is 0 in happy-dom).
      void el.offsetWidth;
      el.classList.add("is-popping");
    }

    function updateTally(el: HTMLElement | null, value: number, pop = true): void {
      if (!el) return;
      // Slot reel: textContent stays the exact number and no JS timer is scheduled.
      setReelText(el, String(value));
      if (pop) restartPop(el);
    }

    function updateTalliesLead(): void {
      if (!talliesEl) return;
      talliesEl.dataset.lead =
        tallyBright > tallyDark ? "bright" : tallyDark > tallyBright ? "dark" : "tie";
    }

    function updateTotal(pop = true): void {
      if (!totalEl) return;
      // The swing is a CSS-driven slot reel; textContent stays the exact signed value.
      setReelText(totalEl, formatSigned(running));
      totalEl.dataset.sign = running > 0 ? "pos" : running < 0 ? "neg" : "zero";
      if (pop) restartPop(totalEl);
    }

    function setPipState(index: number, state: "pending" | "active" | "counted"): void {
      const pip = overlay.querySelector<HTMLElement>(`[data-memory-pip="${index}"]`);
      if (!pip) return;
      pip.dataset.state = state;
      pip.classList.toggle("is-active", state === "active");
    }

    function markAllPipsCounted(): void {
      for (let index = 0; index < entries.length; index += 1) setPipState(index, "counted");
    }

    function stopPulse(): void {
      if (activePulse) {
        const { element, timer } = activePulse;
        window.clearTimeout(timer);
        timers.delete(timer);
        element.classList.remove("is-tally-pulsing");
        delete element.dataset.tallySide;
        activePulse = null;
      }
      if (activePip) {
        activePip.classList.remove("is-active");
        activePip.dataset.state = "counted";
        activePip = null;
      }
    }

    function findCardElement(cardId: string): HTMLElement | null {
      try {
        const injected = options.getCardElement?.(cardId);
        if (injected) return injected;
      } catch {
        // A broken injected lookup falls through to the document query.
      }
      if (typeof document.querySelectorAll !== "function") return null;
      const cards = document.querySelectorAll<HTMLElement>(".card[data-card-id]");
      for (const card of cards) {
        if (card.dataset.cardId === cardId) return card;
      }
      return null;
    }

    function transcriptFor(entry: WakingMemoryEntry, index: number): string {
      const label = entry.name || entry.cardId;
      const base = `Memory ${index + 1} of ${entries.length}: ${label}`;
      if (entry.side === "bright") {
        return `${base} adds ${entry.value} to Bright.`;
      }
      if (entry.side === "dark") {
        return `${base} adds ${entry.value} to Dark.`;
      }
      return `${base} stays unaligned.`;
    }

    function countMemory(index: number, silent = false): void {
      const entry = entries[index];
      if (!entry) return;
      countedMemory = Math.max(countedMemory, index + 1);
      overlay.dataset.memoryIndex = String(index);
      if (!silent) stopPulse();

      if (entry.side === "bright") {
        tallyBright += entry.value;
        updateTally(tallyBrightEl, tallyBright, !silent);
      } else if (entry.side === "dark") {
        tallyDark += entry.value;
        updateTally(tallyDarkEl, tallyDark, !silent);
      }
      updateTalliesLead();
      if (progressEl) progressEl.textContent = `${index + 1} / ${entries.length}`;

      if (silent) {
        setPipState(index, "counted");
        setStatus(transcriptFor(entry, index));
        return;
      }

      // Earlier pips settle; the current one holds the active highlight.
      for (let earlier = 0; earlier < index; earlier += 1) setPipState(earlier, "counted");
      const pip = overlay.querySelector<HTMLElement>(`[data-memory-pip="${index}"]`);
      if (pip) {
        pip.dataset.state = "active";
        pip.classList.add("is-active");
        activePip = pip;
      }

      // Pulse the real board card (fixed id lookup, or injected getter).
      const cardEl = findCardElement(entry.cardId);
      if (cardEl) {
        cardEl.classList.add("is-tally-pulsing");
        if (entry.side) cardEl.dataset.tallySide = entry.side;
        else delete cardEl.dataset.tallySide;
        const pulseMs =
          timing.memoryStepMs > 24 ? timing.memoryStepMs - 30 : Math.max(1, timing.memoryStepMs);
        let timer = 0;
        timer = window.setTimeout(() => {
          timers.delete(timer);
          if (activePulse?.timer === timer) {
            cardEl.classList.remove("is-tally-pulsing");
            delete cardEl.dataset.tallySide;
            activePulse = null;
          }
          if (activePip === pip) {
            pip?.classList.remove("is-active");
            if (pip) pip.dataset.state = "counted";
            activePip = null;
          }
        }, pulseMs);
        timers.add(timer);
        activePulse = { element: cardEl, timer };
      }

      if (entry.side) {
        // Motion theatre only: reduced motion keeps the static highlight and
        // ?fast=1 stays tiny, so neither emits stardust or impact callbacks.
        if (motionTheatre) {
          const rect = cardEl ? cardEl.getBoundingClientRect() : emptyRect();
          const side = entry.side;
          safeCall(() => options.onTrail?.(rect, side));
        }
        if (typeof audio?.playScoreChime === "function") {
          safeCall(() => audio?.playScoreChime?.(entry.side as WakingTallySide));
        } else {
          safeCall(() => audio?.playChime?.(index, entry.side as WakingTallySide));
        }
      }
      setStatus(transcriptFor(entry, index));
    }

    function resolveStep(index: number, silent = false): void {
      if (resolvedSteps.has(index)) return;
      const step = steps[index];
      if (!step) return;
      resolvedSteps.add(index);
      if (!silent) stopPulse();

      const row = overlay.querySelector<HTMLElement>(`[data-step="${index}"]`);
      if (row) {
        row.dataset.state = "resolved";
        row.dataset.result = formatSigned(step.delta);
        row.classList.remove("is-active");
        row.classList.add("is-resolved");
        const badge = row.querySelector<HTMLElement>("[data-delta-badge]");
        if (badge) {
          badge.textContent = formatSigned(step.delta);
          badge.dataset.delta = formatSigned(step.delta);
          badge.classList.remove("is-popped");
          void badge.offsetWidth;
          badge.classList.add("is-popped");
        }
      }

      // Tilt the beam toward the winner and roll the contest counts.
      if (!silent) overlay.dataset.phase = "contests";
      if (beam) {
        beam.dataset.tilt = tiltFor(step.delta);
        beam.dataset.beamContest = step.label;
      }
      if (beamLabel) beamLabel.textContent = step.label;
      if (beamBright) setReelText(beamBright, String(step.brightCount));
      if (beamDark) setReelText(beamDark, String(step.darkCount));

      // Running contest swing and the authoritative Bright/Dark tallies.
      running += step.delta;
      updateTotal(!silent);
      if (step.delta > 0) {
        tallyBright += 5;
        updateTally(tallyBrightEl, tallyBright, !silent);
      } else if (step.delta < 0) {
        tallyDark += 5;
        updateTally(tallyDarkEl, tallyDark, !silent);
      }
      updateTalliesLead();

      if (!silent) {
        const tone = tiltFor(step.delta);
        if (typeof audio?.playBonusChime === "function") {
          safeCall(() => audio?.playBonusChime?.(index));
        } else {
          safeCall(() => audio?.playChime?.(entries.length + index, tone));
        }
        if (motionTheatre) {
          safeCall(() => options.onImpact?.(2));
        }
      }
      setStatus(
        `${step.label}: ${step.counts}. ${deltaPhrase(step.delta)}. Running swing ${formatSigned(running)}. Bright ${tallyBright}, Dark ${tallyDark}.`,
      );
    }

    function settleNeedle(): void {
      const needle = document.getElementById("contest-needle");
      if (!needle) return;
      const balance = contestBalanceFor(score.bright ?? 0, score.dark ?? 0);
      needle.style.setProperty("--contest-needle-pos", `${balance.percent}%`);
      needle.style.setProperty("--contest-needle-tilt", `${balance.tiltDeg}deg`);
      needle.dataset.side = balance.side;
      needle.dataset.settled = "true";
      needle.classList.remove("is-settled");
      void needle.offsetWidth;
      needle.classList.add("is-settled");
    }

    function reveal(): void {
      if (revealed) return;
      revealed = true;
      stopPulse();
      // Catch up any remaining memory/contest beats silently (skip path).
      for (let index = countedMemory; index < entries.length; index += 1) countMemory(index, true);
      for (let index = 0; index < steps.length; index += 1) {
        if (!resolvedSteps.has(index)) resolveStep(index, true);
      }
      // Final totals come from the scored snapshot, so a skipped tally and a
      // fully played tally land on exactly the same numbers.
      tallyBright = Number.isFinite(score.bright) ? score.bright : tallyBright;
      tallyDark = Number.isFinite(score.dark) ? score.dark : tallyDark;
      updateTally(tallyBrightEl, tallyBright, false);
      updateTally(tallyDarkEl, tallyDark, false);
      updateTalliesLead();
      markAllPipsCounted();
      if (progressEl) progressEl.textContent = `${entries.length} / ${entries.length}`;

      overlay.dataset.state = "revealed";
      overlay.dataset.phase = "revealed";
      overlay.classList.add("is-revealed");
      if (finalEl) finalEl.setAttribute("aria-hidden", "false");
      if (outcomeEl) outcomeEl.textContent = score.title;
      if (finalScoreEl) {
        setReelText(finalScoreEl, `Bright ${score.bright} · Dark ${score.dark}`);
      }
      settleNeedle();
      setStatus(`${score.title}. Bright ${score.bright}, dark ${score.dark}.`);
    }

    function openGasp(): void {
      if (gaspOpened) return;
      gaspOpened = true;
      safeCall(() => audio?.awakenSweep?.());
    }

    function cleanup(aborted: boolean): void {
      stopPulse();
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
      overlay.removeEventListener("click", onClick);
      window.removeEventListener("keydown", onKeyDown, true);
      overlay.remove();
      document.body?.classList.remove("waking-ceremony-open");
      if (activeCeremony === handle) activeCeremony = null;
      if (!aborted) {
        // Skipping before the 180ms gasp must still surface the audio filter;
        // once it has opened naturally this is a no-op.
        if (pose === "troubled") openGasp();
        if (previouslyFocused?.isConnected) focusSafely(previouslyFocused);
      }
    }

    function finish(skipped: boolean, aborted = false): void {
      if (finished) return;
      finished = true;
      if (skipped && !aborted) reveal();
      cleanup(aborted);
      resolve();
    }

    function onClick(event: MouseEvent): void {
      event.preventDefault();
      finish(true);
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Tab") {
        const focusable = Array.from(
          overlay.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        if (focusable.length === 0) {
          event.preventDefault();
          focusSafely(overlay);
          return;
        }
        const active = document.activeElement;
        const currentIndex = active instanceof HTMLElement ? focusable.indexOf(active) : -1;
        let nextIndex: number;
        if (event.shiftKey) {
          nextIndex = currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1;
        } else {
          nextIndex =
            currentIndex < 0 || currentIndex >= focusable.length - 1 ? 0 : currentIndex + 1;
        }
        event.preventDefault();
        focusSafely(focusable[nextIndex] ?? overlay);
        return;
      }
      if (!SKIP_KEYS.has(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      finish(true);
    }

    handle = { abort: () => finish(false, true) };
    activeCeremony = handle;

    overlay.addEventListener("click", onClick);
    window.addEventListener("keydown", onKeyDown, true);

    // Audio cues: a peaceful waking opens the filter fully and rings one
    // gentle major-fifth chime; a troubled waking dives submerged and gasps
    // back open after the 180ms glitch pulse. Everything is optional/guarded.
    // These run before the first synchronous tally beat so score chimes layer
    // on top of the opened filter rather than underneath it.
    if (pose === "peace") {
      safeCall(() => audio?.setSubconsciousMode?.("lucid"));
      safeCall(() => audio?.awakenSweep?.());
      safeCall(() => audio?.playProcedural?.("wakingChime"));
    } else if (pose === "troubled") {
      safeCall(() => audio?.setSubconsciousMode?.("submerged"));
      later(timing.glitchMs, openGasp);
    }

    // Put keyboard focus on the visible skip control (or the dialog itself if
    // the skip control is absent); the window-level keydown listener traps Tab
    // and still catches Enter/Space/Escape from anywhere.
    focusSafely(skipButton ?? overlay);

    // Beat schedule:
    //   memories 0..N-1 at i * memoryStepMs (first one immediate)
    //   contests 0..2 at N * memoryStepMs + j * contestStepMs
    //   reveal at N * memoryStepMs + 3 * contestStepMs
    //   overlay leaves at totalMs (+ hold)
    const contestStart = entries.length * timing.memoryStepMs;
    for (let index = 0; index < entries.length; index += 1) {
      const at = index * timing.memoryStepMs;
      if (at === 0) countMemory(index);
      else later(at, () => countMemory(index));
    }
    for (let index = 0; index < steps.length; index += 1) {
      const at = contestStart + index * timing.contestStepMs;
      if (at === 0) resolveStep(index);
      else later(at, () => resolveStep(index));
    }
    const revealAt = contestStart + steps.length * timing.contestStepMs;
    if (revealAt === 0) reveal();
    else later(revealAt, reveal);
    later(timing.totalMs, () => finish(false));
  });
}
