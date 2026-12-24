import type { PatientId } from "../../../game/campaign/story";
import type { TownState } from "../town-stage";
import { ease } from "./motion";

/** Healed patients change their corner of the town: when that shows, and how near morning is. */

/** Seconds for the picture to go dark, to stay dark while things move, and to come back. */
const DARKEN = 0.22;
const DARK = 0.08;
const LIGHTEN = 0.3;
/** How close dawn is with nobody, one or both patients at peace. */
const DAWNS = [0, 0.4, 1] as const;
/** Half the way to the new light every so many seconds; the eye calls it done after about four of them. */
const DAWN_HALF = 1.3;

export interface Settling {
  /** Patients whose place has changed for good. */
  readonly settled: ReadonlySet<PatientId>;
  /** 0..1, how dark the picture is while something moves. */
  readonly dark: number;
  /** 0 is deep night, 1 the last hour before sunrise. */
  readonly dawn: number;
  /** Starts from a saved state. `held` still looks as before the healing until `settle`. */
  reset(state: TownState, held?: PatientId | null): void;
  /** Lets go of the held patient, in the dark or `atOnce`. Anybody else has nothing to change. */
  settle(patient: PatientId, atOnce: boolean): void;
  advance(dt: number): void;
  /** Completes a change that is still under way. */
  finish(): void;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Darkness at a moment of the change, from 0 to 1 and back. */
export const dip = (t: number): number =>
  t < DARKEN ? smooth(t / DARKEN) : smooth(1 - Math.min(1, Math.max(0, t - DARKEN - DARK) / LIGHTEN));

/** `onChange` hears of every new arrangement; `moved` is the patient who has just settled, if any. */
export function createSettling(onChange: (moved: PatientId | null) => void): Settling {
  let settled = new Set<PatientId>();
  let held: PatientId | null = null;
  let moving: PatientId | null = null;
  let clock = Infinity;
  let dawn = 0;
  const place = (): void => {
    if (!moving) return;
    const moved = moving;
    moving = null;
    settled = new Set([...settled, moved]);
    onChange(moved);
  };
  return {
    get settled() {
      return settled;
    },
    get dark() {
      return dip(clock);
    },
    get dawn() {
      return dawn;
    },
    reset({ patients }, wait = null) {
      const healed = (Object.keys(patients) as PatientId[]).filter((id) => patients[id] === "healed");
      held = healed.find((id) => id === wait) ?? null;
      settled = new Set(healed.filter((id) => id !== held));
      moving = null;
      clock = Infinity;
      dawn = DAWNS[settled.size]!;
      onChange(null);
    },
    settle(patient, atOnce) {
      if (patient !== held) return;
      held = null;
      moving = patient;
      if (atOnce) place();
      else clock = 0;
    },
    advance(dt) {
      clock += dt;
      if (moving && clock >= DARKEN) {
        // However slow the device, the frame in which things move is a dark one.
        clock = DARKEN;
        place();
      }
      const goal = DAWNS[settled.size]!;
      dawn = Math.abs(goal - dawn) < 0.002 ? goal : ease(dawn, goal, DAWN_HALF, dt);
    },
    finish() {
      clock = Infinity;
      place();
    },
  };
}
