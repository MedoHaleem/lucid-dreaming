/** Finds the sharpest picture this device can keep up with. */

const WINDOW = 24;
/** Slower than this per frame feels heavy; faster than `EASY_MS` leaves room for more. */
const SLOW_MS = 24;
const EASY_MS = 18;
/** Each step down leaves this share of the lines. */
export const STEP = 0.82;
/** Frames wait for the screen, so one drop may help without showing it; this many in a row settle it. */
const DROPS = 3;
/** Waits before a sharper picture, and before smaller ones that did not help, are tried again. */
const RAISE_WAIT_MS = 6000;
const CAP_WAIT_MS = 20_000;
const LONGEST_WAIT_MS = 120_000;

export interface Pace {
  /** Share of the full resolution in each direction, up to 1. */
  readonly scale: number;
  /** Reports one frame; answers true when `scale` changed. `canShrink` is false at the smallest useful picture. */
  frame(ms: number, canShrink: boolean): boolean;
  /** Forgets half-counted frames, after a break in drawing. */
  rest(): void;
}

export function createPace(): Pace {
  let scale = 1;
  let times: number[] = [];
  /** Where the drops began, until it is known whether they help. */
  let trial: { scale: number; ms: number; drops: number } | null = null;
  /** Fewer pixels did not help: the screen or the processor sets the pace. */
  let capped = false;
  let cappedFor = 0;
  let capWait = CAP_WAIT_MS;
  let easyFor = 0;
  let wait = RAISE_WAIT_MS;
  let raised = false;

  const judge = (typical: number, canShrink: boolean): void => {
    if (trial) {
      if (typical <= trial.ms * 0.92) {
        capWait = CAP_WAIT_MS;
        trial = null;
      } else if (trial.drops < DROPS && canShrink) {
        trial.drops++;
        scale *= STEP;
      } else {
        scale = trial.scale;
        capped = true;
        cappedFor = 0;
        trial = null;
      }
      return;
    }
    if (typical > SLOW_MS) {
      easyFor = 0;
      if (capped) {
        // A busy moment may have hidden the gain, so this is not for ever.
        cappedFor += typical * WINDOW;
        if (cappedFor < capWait) return;
        capped = false;
        capWait = Math.min(LONGEST_WAIT_MS, capWait * 2);
      }
      if (!canShrink) return;
      // A sharper picture that failed is tried again later and later.
      if (raised) wait = Math.min(LONGEST_WAIT_MS, wait * 2);
      raised = false;
      trial = { scale, ms: typical, drops: 1 };
      scale *= STEP;
      return;
    }
    if (typical <= EASY_MS) capped = false;
    // Screens of 48 and 50 Hz are never faster than this, so they count too, but for less.
    easyFor += (typical * WINDOW) / (typical > EASY_MS ? 3 : 1);
    if (scale === 1 || easyFor < wait) return;
    easyFor = 0;
    raised = true;
    scale = Math.min(1, scale / STEP);
    if (scale > 0.99) scale = 1;
  };

  return {
    get scale() {
      return scale;
    },
    frame(ms, canShrink) {
      times.push(ms);
      if (times.length < WINDOW) return false;
      const typical = times.sort((a, b) => a - b)[WINDOW / 2]!;
      times = [];
      const before = scale;
      judge(typical, canShrink);
      return scale !== before;
    },
    rest() {
      times = [];
      trial = null;
      capped = false;
      easyFor = 0;
    },
  };
}
