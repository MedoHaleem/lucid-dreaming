import type { SpecLayer } from "../types";

/**
 * Ambient pacer: keeps decorative motion from driving the frame rate.
 *
 * One endless CSS animation is enough to make the browser composite the whole
 * board on every display refresh, even when nothing the player can see has
 * changed. The slow pulses on the board move well under a pixel (or a few
 * percent of opacity) per refresh, so this layer quantises them:
 *
 *  - every endless animation advances in 50ms or 100ms steps, and
 *  - all of them start on the same 100ms grid of the document timeline,
 *
 * so any number of pulses lands on the same few frames and the compositor
 * sleeps in between. Only the effect-level easing is replaced; the duration,
 * keyframes and per-keyframe easing curves in the stylesheets still apply.
 *
 * The same stepping is used for the few location fades that repaint a
 * full-stage layer on each frame they are active.
 *
 * The layer also marks the stage `.is-acting` from each sync or cue until the
 * board has settled, so stylesheets can hold ambient extras during a turn.
 */

/** Shared start grid. Every step length below must divide it. */
export const AMBIENT_GRID_MS = 100;
/** Pulses faster than this use the finer step so their throb stays smooth. */
const SLOW_PULSE_MS = 2500;
/** Shorter loops are deliberate jitters (e.g. the fear tremor); leave them be. */
const MIN_LOOP_MS = 1000;

/** Longest card settle (690ms flip) plus a beat between resolver steps. */
const ACTING_MS = 1600;
const ACTING_CLASS = "is-acting";

/** Transitions that repaint a full-stage layer, by property. */
const FULL_STAGE_FADES: readonly { selector: string; property: RegExp }[] = [
  { selector: ".sky-wash", property: /^--sky-/ },
  { selector: ".astrolabe", property: /^(?:rotate|color)$/ },
];

export function ambientStepMs(durationMs: number): number {
  return durationMs >= SLOW_PULSE_MS ? AMBIENT_GRID_MS : AMBIENT_GRID_MS / 2;
}

function durationOf(animation: Animation): number {
  const duration = animation.effect?.getTiming().duration;
  return typeof duration === "number" && Number.isFinite(duration) ? duration : 0;
}

/** Quantise one animation. Returns whether it was changed. */
export function paceAnimation(animation: Animation, stepMs?: number): boolean {
  const duration = durationOf(animation);
  if (duration <= 0 || !animation.effect) return false;
  const steps = Math.max(1, Math.round(duration / (stepMs ?? ambientStepMs(duration))));
  animation.effect.updateTiming({ easing: `steps(${steps})` });
  if (typeof animation.startTime === "number") {
    animation.startTime = Math.round(animation.startTime / AMBIENT_GRID_MS) * AMBIENT_GRID_MS;
  }
  return true;
}

function animationsFor(event: AnimationEvent | TransitionEvent): Animation[] {
  const target = event.target;
  if (!(target instanceof Element) || typeof target.getAnimations !== "function") return [];
  // Pseudo-element animations are only reachable through the host's subtree.
  return target.getAnimations({ subtree: Boolean(event.pseudoElement) });
}

function onAnimationStart(event: AnimationEvent): void {
  for (const animation of animationsFor(event)) {
    if ((animation as CSSAnimation).animationName !== event.animationName) continue;
    if (animation.effect?.getTiming().iterations !== Infinity) continue;
    if (durationOf(animation) < MIN_LOOP_MS) continue;
    paceAnimation(animation);
  }
}

function onTransitionRun(event: TransitionEvent): void {
  const target = event.target;
  if (!(target instanceof Element) || event.pseudoElement) return;
  const paced = FULL_STAGE_FADES.some(
    (fade) => fade.property.test(event.propertyName) && target.matches(fade.selector),
  );
  if (!paced) return;
  for (const animation of animationsFor(event)) {
    if ((animation as CSSTransition).transitionProperty === event.propertyName) {
      paceAnimation(animation, AMBIENT_GRID_MS);
    }
  }
}

let actingTimer: number | null = null;

function settle(): void {
  if (actingTimer !== null) window.clearTimeout(actingTimer);
  actingTimer = null;
  document.getElementById("stage")?.classList.remove(ACTING_CLASS);
}

function markActing(): void {
  if (actingTimer !== null) window.clearTimeout(actingTimer);
  actingTimer = window.setTimeout(settle, ACTING_MS);
  document.getElementById("stage")?.classList.add(ACTING_CLASS);
}

const ambientPacerLayer: SpecLayer = {
  name: "ambient-pacer",

  init(): void {
    document.addEventListener("animationstart", onAnimationStart);
    document.addEventListener("transitionrun", onTransitionRun);
  },

  onReset: settle,
  onSync: markActing,
  onCue: markActing,

  destroy(): void {
    settle();
    document.removeEventListener("animationstart", onAnimationStart);
    document.removeEventListener("transitionrun", onTransitionRun);
  },
};

export default ambientPacerLayer;
