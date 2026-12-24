/** Metres after which the player clearly knows how to walk. */
const LEARNT = 3;
/** Seconds of standing still before the hint comes back, and the metres that send it away again. */
const STUCK = 20;
const OFF_AGAIN = 0.4;

/**
 * When the line about walking shows: at first, and again for a player who seems lost.
 * Give it the metres walked since the last call; `free` is false during a talk.
 */
export function createHint(): (step: number, dt: number, free: boolean) => boolean {
  let left = LEARNT;
  let stood = 0;
  return (step, dt, free) => {
    stood = free && step === 0 ? stood + dt : 0;
    if (left <= 0 && stood >= STUCK) left = OFF_AGAIN;
    left -= step;
    return left > 0;
  };
}
