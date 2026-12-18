import type { ContestResult, DreamSnapshot, ScoreView } from "../../game/types";
import { escapeHtml, prefersReducedMotion } from "../dom";
import { getPacingRate } from "../pacing";
import { setReelText } from "../reel";

/**
 * Phase 4.2 B — the waking ceremony (spec §4.2 B).
 *
 * When a dream finishes, the three +5 contests are weighed one after another
 * (Companions → Memories → Places) on a small balance beam. Each 450ms beat
 * tilts the beam toward the winner and pops a +5 / -5 / 0 badge into the
 * running contest swing. The last beat reveals the score title, then the
 * overlay removes itself and the normal end dialog takes over.
 *
 * This module is presentation-only: it never mutates the snapshot, never
 * blocks on audio, and never uses `#veil`/`#dlg` (the autoplay harness treats
 * an open veil as a dialog). It is driven entirely by timers, can be skipped
 * at any moment with a click / Enter / Space / Escape, and cleans up every
 * node, listener and timer when it settles — whether it was skipped or ran
 * out the clock.
 */

export type WakingPose = "peace" | "troubled" | "unsure";

export type WakingDelta = 5 | 0 | -5;

/** Normal ceremony length: three 700ms weighings and an 800ms held reveal. */
export const WAKING_STEP_MS = 700;
export const WAKING_HOLD_MS = 800;
export const WAKING_CEREMONY_MS = WAKING_STEP_MS * 3 + WAKING_HOLD_MS;

/** `?fast=1` shortens the same beats to a handful of frames (~48ms total). */
export const WAKING_FAST_STEP_MS = 12;
export const WAKING_FAST_CEREMONY_MS = WAKING_FAST_STEP_MS * 4;
export const WAKING_GLITCH_MS = 180;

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

/** Duck-typed slice of `DreamAudio` the ceremony may touch (all optional). */
export interface WakingCeremonyAudio {
  awakenSweep?(): void;
  setSubconsciousMode?(mode: "lucid" | "submerged"): void;
  playProcedural?(name: "wakingChime"): void;
}

export interface WakingCeremonyOptions {
  audio?: WakingCeremonyAudio | null;
  /** Near-instant beats for the `?fast=1` e2e/autoplay mode. */
  fast?: boolean;
}

export interface WakingTiming {
  stepMs: number;
  holdMs: number;
  totalMs: number;
  glitchMs: number;
}

export function wakingTiming(fast = false): WakingTiming {
  if (fast) {
    return {
      stepMs: WAKING_FAST_STEP_MS,
      holdMs: WAKING_FAST_STEP_MS,
      totalMs: WAKING_FAST_CEREMONY_MS,
      glitchMs: WAKING_FAST_STEP_MS,
    };
  }
  // Player-controlled 1× / 2× pacing only shortens the normal ceremony; the
  // e2e `?fast=1` path above stays untouched. Every beat timeout below is
  // derived from these scaled values, so the whole sequence stays in sync.
  const rate = getPacingRate();
  const pace = (ms: number) => Math.max(1, Math.round(ms / rate));
  const stepMs = pace(WAKING_STEP_MS);
  const holdMs = pace(WAKING_HOLD_MS);
  return {
    stepMs,
    holdMs,
    totalMs: stepMs * STEP_LABELS.length + holdMs,
    glitchMs: pace(WAKING_GLITCH_MS),
  };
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

/** The +5 bonus the contest awards: +5 bright, -5 dark, 0 on a tie. */
export function contestDelta(
  contest: Pick<ContestResult, "brightCount" | "darkCount">,
): WakingDelta {
  if (contest.brightCount > contest.darkCount) return 5;
  if (contest.darkCount > contest.brightCount) return -5;
  return 0;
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
  delta: WakingDelta;
}

function buildSteps(score: ScoreView): WakingStepModel[] {
  const contests = Array.isArray(score?.contests) ? score.contests : [];
  return contests.slice(0, STEP_LABELS.length).map((contest, index) => ({
    index,
    label: STEP_LABELS[index] ?? contest.title,
    title: contest.title,
    bonusLine: contest.bonusLine,
    counts: `${contest.brightCount} ${contest.brightLabel} · ${contest.darkCount} ${contest.darkLabel}`,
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

function overlayMarkup(score: ScoreView, steps: readonly WakingStepModel[]): string {
  const firstStep = steps[0];
  return (
    '<div class="waking-ceremony__panel">' +
    '<p class="waking-eyebrow">The dream settles</p>' +
    '<h2 class="waking-heading">The dream weighs you</h2>' +
    '<div class="waking-beam" data-tilt="tie" data-beam-contest="' +
    escapeHtml(firstStep?.label ?? "") +
    '" aria-hidden="true">' +
    '<div class="waking-beam__bar">' +
    '<span class="waking-beam__pan waking-beam__pan--bright"><b>Bright</b><i data-beam-bright>0</i></span>' +
    '<span class="waking-beam__pan waking-beam__pan--dark"><b>Dark</b><i data-beam-dark>0</i></span>' +
    "</div>" +
    '<span class="waking-beam__post"></span><span class="waking-beam__foot"></span>' +
    `<span class="waking-beam__contest" data-beam-label>${escapeHtml(firstStep?.label ?? "The contests")}</span>` +
    "</div>" +
    `<ol class="waking-steps" aria-label="Contests weighed">${stepsMarkup(steps)}</ol>` +
    '<div class="waking-tally" data-tally>' +
    '<span class="waking-tally__label">Contest swing</span>' +
    '<span class="waking-tally__value" data-running-total data-sign="zero">0</span>' +
    "</div>" +
    '<div class="waking-final" data-final>' +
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
    // Audio is decoration: a missing/partial audio engine never stops waking.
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
 * the overlay has been removed (auto at ~2.9s, ~48ms in fast mode, or on the
 * first click / Enter / Space / Escape). The backlog is left in place until
 * `clearWakingCeremony()` so the ending dialog keeps its atmosphere.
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
  const motionReduced = !options.fast && prefersReducedMotion();
  // Vestibular-safe ceremony: keep the causal tally, but replace the 2.9s
  // weigh/glitch theatre with three quiet 120ms beats and a short held reveal.
  const timing = motionReduced
    ? { stepMs: 120, holdMs: 360, totalMs: 720, glitchMs: 0 }
    : wakingTiming(Boolean(options.fast));
  const audio = options.audio ?? null;

  return new Promise<void>((resolve) => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timers = new Set<number>();
    const resolvedSteps = new Set<number>();
    let running = 0;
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
    if (options.fast) overlay.dataset.fast = "true";
    if (motionReduced) overlay.dataset.reducedMotion = "true";
    overlay.innerHTML = overlayMarkup(score, steps);
    document.body.appendChild(overlay);
    document.body.classList.add("waking-ceremony-open");
    mountBackdrop(pose);

    const beam = overlay.querySelector<HTMLElement>(".waking-beam");
    const beamLabel = overlay.querySelector<HTMLElement>("[data-beam-label]");
    const beamBright = overlay.querySelector<HTMLElement>("[data-beam-bright]");
    const beamDark = overlay.querySelector<HTMLElement>("[data-beam-dark]");
    const totalEl = overlay.querySelector<HTMLElement>("[data-running-total]");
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

    function updateTotal(): void {
      if (!totalEl) return;
      // The tally is a CSS-driven slot reel; textContent stays the exact
      // signed value ("+5", "0", "-10") and no JS timer is scheduled.
      setReelText(totalEl, formatSigned(running));
      totalEl.dataset.sign = running > 0 ? "pos" : running < 0 ? "neg" : "zero";
      totalEl.classList.remove("is-popping");
      // Restart the pop animation on every step (offsetWidth is 0 in happy-dom).
      void totalEl.offsetWidth;
      totalEl.classList.add("is-popping");
    }

    function activateStep(index: number): void {
      const step = steps[index];
      if (!step) return;
      const row = overlay.querySelector<HTMLElement>(`[data-step="${index}"]`);
      if (row) {
        row.dataset.state = "active";
        row.classList.add("is-active");
      }
      if (beam) {
        beam.dataset.tilt = tiltFor(step.delta);
        beam.dataset.beamContest = step.label;
      }
      if (beamLabel) beamLabel.textContent = step.label;
      if (beamBright) setReelText(beamBright, String(score.contests[index]?.brightCount ?? 0));
      if (beamDark) setReelText(beamDark, String(score.contests[index]?.darkCount ?? 0));
      const winner =
        step.delta > 0 ? "Bright takes +5." : step.delta < 0 ? "Dark takes -5." : "Tie, no swing.";
      setStatus(`Weighing ${step.label}: ${step.counts}. ${winner}`);
    }

    function resolveStep(index: number): void {
      if (resolvedSteps.has(index)) return;
      const step = steps[index];
      if (!step) return;
      resolvedSteps.add(index);
      running += step.delta;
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
          badge.classList.add("is-popped");
        }
      }
      updateTotal();
      setStatus(`${step.label}: ${step.counts}. ${deltaPhrase(step.delta)}. Running total ${formatSigned(running)}.`);
    }

    function reveal(): void {
      if (revealed) return;
      revealed = true;
      overlay.dataset.state = "revealed";
      overlay.classList.add("is-revealed");
      setStatus(`${score.title}. Bright ${score.bright}, dark ${score.dark}.`);
    }

    function completeAll(): void {
      for (let index = 0; index < steps.length; index += 1) resolveStep(index);
      reveal();
    }

    function openGasp(): void {
      if (gaspOpened) return;
      gaspOpened = true;
      safeCall(() => audio?.awakenSweep?.());
    }

    function cleanup(): void {
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
      overlay.removeEventListener("click", onClick);
      window.removeEventListener("keydown", onKeyDown, true);
      overlay.remove();
      document.body.classList.remove("waking-ceremony-open");
      if (activeCeremony === handle) activeCeremony = null;
      // Skipping before the 180ms gasp must still surface the audio filter;
      // once it has opened naturally this is a no-op.
      if (pose === "troubled") openGasp();
      if (previouslyFocused?.isConnected) focusSafely(previouslyFocused);
    }

    function finish(skipped: boolean): void {
      if (finished) return;
      finished = true;
      if (skipped) completeAll();
      cleanup();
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

    handle = { abort: () => finish(true) };
    activeCeremony = handle;

    overlay.addEventListener("click", onClick);
    window.addEventListener("keydown", onKeyDown, true);

    // Beat 1 begins immediately; each 700ms beat resolves one contest and
    // tilts the beam toward the next. At 3×700ms the outcome is revealed and
    // 800ms later the overlay leaves for the ending dialog.
    if (steps.length > 0) activateStep(0);
    else setStatus("Weighing the dream…");
    for (let index = 0; index < steps.length; index += 1) {
      later((index + 1) * timing.stepMs, () => {
        resolveStep(index);
        if (index + 1 < steps.length) activateStep(index + 1);
      });
    }
    later(timing.stepMs * STEP_LABELS.length, reveal);
    later(timing.totalMs, () => finish(false));

    // Audio cues: a peaceful waking opens the filter fully and rings one
    // gentle major-fifth chime; a troubled waking dives submerged and gasps
    // back open after the 180ms glitch pulse. Everything is optional/guarded.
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
  });
}
