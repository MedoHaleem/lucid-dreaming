import { TOWNSPERSON_IDS, type TownspersonId } from "../../../game/campaign/townspeople";
import { groundY, type Solid } from "./layout";
import { ease, HERO_RADIUS, pushOut, turnTo } from "./motion";
import { type Rest, strideLength } from "./pose";
import { smoothstep } from "./sdf";

/** What the townspeople do all night, as plain arithmetic: their strolls, and how they make way for others. */

export interface Point {
  x: number;
  z: number;
}

/** Somewhere they stay for a while before they walk on. */
export interface Stop extends Point {
  /** Direction they turn to, in radians from south (+z) towards east (+x). */
  heading: number;
  seconds: number;
  /** What they do there, unless it is what they do on the way. */
  rest?: Rest;
  /** Where they sit; the stop itself is where they stand before and after. */
  seat?: Point;
}

export interface Stroll {
  /** Walking speed in metres a second, and how fast they turn, in radians a second. */
  pace: number;
  turns: number;
  scale: number;
  /** How high their eyes are, standing and seated. */
  eyes: number;
  seatedEyes?: number;
  /** What they do as they walk, and while they talk. */
  way: Rest;
  talk: Rest;
  /** The arm that stays out of the picture when we look past them: 1 is the left one, which carries most things. */
  busy: 1 | -1;
  /** Walked in order and then again from the start, where the night begins. */
  path: readonly (Point | Stop)[];
}

const { PI } = Math;
export const STROLLS: Record<TownspersonId, Stroll> = {
  // Out of the ahwa with full glasses, round the tables and back in past the cat.
  hamada: {
    pace: 1.3, turns: 3.6, scale: 0.97, eyes: 1.58, way: "tray", talk: "tray", busy: 1,
    path: [
      { x: -13.2, z: 5.4, heading: 0, seconds: 7 },
      { x: -12.2, z: 4.4 }, { x: -12, z: 3.5 },
      { x: -11.2, z: 3.6, heading: 0.6, seconds: 6 },
      { x: -11.3, z: 0.9 }, { x: -15.5, z: 0.8 },
      { x: -16.2, z: 3, heading: -0.5, seconds: 5 },
      { x: -17.2, z: 2.1 },
      { x: -18.7, z: 2.15, heading: 0.05, seconds: 6 },
      { x: -16.3, z: 1.8 }, { x: -15.5, z: 2.9 }, { x: -15.5, z: 4 }, { x: -14.5, z: 4.6 },
    ],
  },
  // From the greengrocer to the koshary cart, home, and out again for what she forgot.
  umm_karim: {
    pace: 0.8, turns: 2.2, scale: 0.9, eyes: 1.47, way: "bags", talk: "bags", busy: 1,
    path: [
      { x: 20, z: 5.2, heading: 0, seconds: 16 },
      { x: 16, z: 4.9 }, { x: 13.2, z: 4.5 }, { x: 12.4, z: 3.4 },
      { x: 10.7, z: 3.3, heading: 0, seconds: 13 },
      { x: 8.6, z: 1 }, { x: 7.6, z: -4 },
      { x: 7.5, z: -5.2, heading: PI, seconds: 10 },
      { x: 9.6, z: -4.6 }, { x: 13.4, z: -1.6 }, { x: 16.1, z: 1.4 }, { x: 16.3, z: 4.6 },
    ],
  },
  // Bread for the koshary shop and for the ahwa, as long as the oven is hot. He stops short of the awnings, which hang lower than his bread.
  sayed: {
    pace: 1.4, turns: 2.4, scale: 0.99, eyes: 1.62, way: "load", talk: "load", busy: 1,
    path: [
      { x: -24.4, z: 3.72, heading: 0, seconds: 9 },
      { x: -24.2, z: 3 }, { x: -21.4, z: 0.2 }, { x: -11.4, z: -0.2 },
      { x: -9.2, z: 3.68, heading: -0.9, seconds: 7 },
      { x: -7.6, z: 1 }, { x: -3.2, z: -2.6 },
      { x: -1.5, z: -3.72, heading: PI, seconds: 12 },
      { x: -4.6, z: -3.2 }, { x: -10, z: -2.2 }, { x: -20.4, z: -1.4 }, { x: -24.2, z: 2 },
    ],
  },
  // Studies on the bench by the river until she is hungry.
  salma: {
    pace: 1.1, turns: 3.4, scale: 0.92, eyes: 1.51, seatedEyes: 1.2, way: "phone", talk: "phone", busy: -1,
    path: [
      { x: -35.95, z: 6.3, heading: PI / 2, seconds: 42, rest: "bench", seat: { x: -36.5, z: 6.3 } },
      { x: -34.4, z: 5 }, { x: -31, z: 4.9 },
      { x: -26.1, z: 5.05, heading: 0.1, seconds: 15 },
      { x: -25.3, z: 3.4 }, { x: -25.8, z: 1.5 }, { x: -30.6, z: 1.3 },
      { x: -33.4, z: 2.6, heading: 2, seconds: 8 },
    ],
  },
  // Up and down the corniche, a look at the boats and a look at the street.
  idris: {
    pace: 0.75, turns: 2, scale: 1.03, eyes: 1.69, way: "behind", talk: "hang", busy: 1,
    path: [
      { x: -31.4, z: -1.1, heading: 1.5, seconds: 14 },
      { x: -34.9, z: -3.8 }, { x: -35.4, z: -7.2 }, { x: -36.8, z: -8.2 },
      { x: -38.4, z: -9.2, heading: -PI / 2, seconds: 12 },
      { x: -37.6, z: -5 }, { x: -37.4, z: 1.4 }, { x: -38.3, z: 3.6 },
      { x: -39.08, z: 4.05, heading: -PI / 2, seconds: 26, rest: "lean" },
      { x: -37.6, z: 3 }, { x: -34.6, z: -0.9 },
    ],
  },
};

export interface Walker extends Point {
  readonly id: TownspersonId;
  /** How high they stand; a kerb takes them a moment. */
  y: number;
  heading: number;
  /** Metres a second and place in the stride, for the legs. */
  speed: number;
  stride: number;
  rest: Rest;
  /** What they are giving up for `rest`, and how far that has come, 0..1. */
  leaving: Rest;
  done: number;
  /** 0..1, how far they have put their task aside for the hero. */
  heed: number;
  /** The place on their stroll they are at or on the way to. */
  next: number;
  /** Seconds left at this stop; null on the way. */
  stays: number | null;
  /** Seconds they will still wait for a hero who stands about without a word. */
  patience: number;
  /** Seconds without getting anywhere, and which way they try to get past: 1 is their right. */
  stuck: number;
  pass: 1 | -1;
  /** How often that has failed on the way to `next`. */
  tries: number;
}

export interface Street {
  hero: Point & { speed: number };
  solids: readonly Solid[];
  /** Who the hero is talking to, if it is one of them. */
  called: TownspersonId | null;
  /** The middle of a talk, which nobody walks through. */
  talk: Point | null;
  /** Nobody goes anywhere; for players who asked for less movement. */
  still: boolean;
}

export const WALKER_RADIUS = 0.3;
export const TALK_CLEAR = 0.75;
const CHANGE = 0.8;
const LONGEST_STEP = 1 / 30;
/** How near a waiting hero has to be to be noticed, and how far they go before they are news again. */
const NOTICE = 1.9;
const FORGET = 3.2;
const PATIENCE = 5;
const LOOK_AHEAD = 1.9;
/** How long they try one way past somebody, and how often before they give up on where they were going. */
const TRY = 1.6;
const TRIES = 3;
/** How far the feet go for each radian of a turn on the spot. */
const TREAD = 0.17;

const isStop = (at: Point | Stop): at is Stop => "seconds" in at;
const gapTo = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);
export const isSeated = ({ rest }: Walker): boolean => rest === "bench";

export function createWalker(id: TownspersonId): Walker {
  const { path, way } = STROLLS[id];
  const start = path[0] as Stop;
  const { x, z } = start.seat ?? start;
  return {
    id, x, z, y: groundY(x, z), heading: start.heading, speed: 0, stride: 0, rest: start.rest ?? way, leaving: start.rest ?? way, done: 1,
    heed: 0, next: 0, stays: start.seconds, patience: PATIENCE, stuck: 0, pass: 1, tries: 0,
  };
}

/** Whether they can see somebody without getting up. */
export const inView = (walker: Walker, at: Point): boolean =>
  !isSeated(walker) || Math.abs(turnTo(walker.heading, Math.atan2(at.x - walker.x, at.z - walker.z))) < 1.75;

/** Where they will be once they have sat down or stood up. */
export function settlesAt(walker: Walker): Point {
  const at = STROLLS[walker.id].path[walker.next]!;
  if (walker.stays === null || !isStop(at) || !at.seat) return { x: walker.x, z: walker.z };
  return isSeated(walker) ? at.seat : { x: at.x, z: at.z };
}

const turnBody = (walker: Walker, to: number, half: number, dt: number): number => {
  const gap = turnTo(walker.heading, to);
  const most = STROLLS[walker.id].turns * dt;
  walker.heading += Math.max(-most, Math.min(most, gap * (1 - Math.exp((-0.693147 * dt) / half))));
  return Math.abs(gap);
};

const goOn = (walker: Walker): void => {
  walker.next = (walker.next + 1) % STROLLS[walker.id].path.length;
  walker.stays = null;
  walker.stuck = walker.tries = 0;
};

/** Begins another pose; false until the last change is over and this one has come. */
function takeUp(walker: Walker, rest: Rest): boolean {
  if (walker.done < 1) return false;
  if (walker.rest === rest) return true;
  // Hands behind the back come forward by way of the sides.
  const detour = [walker.rest, rest].includes("behind") && [walker.rest, rest].includes("lean");
  walker.leaving = walker.rest;
  walker.rest = detour ? "hang" : rest;
  walker.done = 0;
  return false;
}

/** The way to go to get to `to` past everybody else: straight on, or a little to one side of whoever is in front. */
function wayPast(walker: Walker, to: Point, others: readonly Solid[]): Point {
  const far = gapTo(to, walker) || 1;
  const ahead = { x: (to.x - walker.x) / far, z: (to.z - walker.z) / far };
  const left = { x: ahead.z, z: -ahead.x };
  let aside = 0;
  for (const other of others) {
    const away = { x: other.x - walker.x, z: other.z - walker.z };
    const [along, across] = [away.x * ahead.x + away.z * ahead.z, away.x * left.x + away.z * left.z];
    const room = WALKER_RADIUS + (other.kind === "post" ? other.r : 0) + 0.18;
    if (along < 0 || along > Math.min(LOOK_AHEAD, far + 0.3) || Math.abs(across) > room) continue;
    // Two people who meet head-on both keep to their right.
    const side = Math.abs(across) < 0.2 ? walker.pass : Math.sign(across);
    aside -= side * (room - Math.abs(across) + 0.25) * (1 - along / (LOOK_AHEAD + 0.6)) * 2.6;
  }
  aside = Math.max(-1.6, Math.min(1.6, aside));
  const length = Math.hypot(1, aside);
  return { x: (ahead.x + left.x * aside) / length, z: (ahead.z + left.z * aside) / length };
}

/** `others` is everybody they have to walk around, which leaves out what stands still in the town. */
export function step(walker: Walker, street: Street, others: readonly Solid[], dt: number): void {
  const stroll = STROLLS[walker.id];
  const at = stroll.path[walker.next]!;
  const { hero } = street;
  const gap = gapTo(hero, walker);
  const called = street.called === walker.id;
  walker.done = Math.min(1, walker.done + dt / CHANGE);
  if (gap > FORGET || called) walker.patience = PATIENCE;
  const noticed = !street.talk && gap < NOTICE && hero.speed < 0.3 && walker.patience > 0 && inView(walker, hero);
  if (noticed) walker.patience -= dt;
  walker.heed = ease(walker.heed, called || noticed ? 1 : 0, 0.16, dt);
  const towardsHero = Math.atan2(hero.x - walker.x, hero.z - walker.z);
  const { heading } = walker;

  let moved = 0;
  if (called && !isSeated(walker)) {
    turnBody(walker, towardsHero, 0.13, dt);
    takeUp(walker, stroll.talk);
  } else if (walker.stays !== null && isStop(at)) {
    const rest = at.rest ?? stroll.way;
    // Nobody gets up into somebody who stands right in front of them.
    const leaving = walker.stays <= 0 && !called && !(isSeated(walker) && gapTo(hero, at) < WALKER_RADIUS + HERO_RADIUS);
    // A railing or a bench has to be in the right place before they lean or sit.
    const placed = leaving || turnBody(walker, at.heading, 0.16, dt) < 0.12;
    const ready = placed && takeUp(walker, leaving ? stroll.way : rest);
    if (leaving && ready) goOn(walker);
    else if (ready && !called && !noticed && !street.still) walker.stays -= dt;
  } else if (!noticed && takeUp(walker, stroll.way)) moved = walk(walker, at, street, others, dt);
  else if (noticed) turnBody(walker, towardsHero, 0.2, dt);

  if (walker.stays !== null && isStop(at) && at.seat) {
    // Sitting down and getting up move the whole person, in time with the pose.
    const share = smoothstep(0, 1, walker.done);
    const sat = isSeated(walker) ? (walker.leaving === "bench" ? 1 : share) : walker.leaving === "bench" ? 1 - share : 0;
    walker.x = at.x + (at.seat.x - at.x) * sat;
    walker.z = at.z + (at.seat.z - at.z) * sat;
  }
  walker.y = ease(walker.y, groundY(walker.x, walker.z), 0.05, dt);
  // Whoever turns on the spot takes small steps.
  const tread = Math.max(moved, Math.abs(turnTo(heading, walker.heading)) * TREAD);
  walker.speed = ease(walker.speed, tread / dt, 0.09, dt);
  if (walker.speed < 0.02) walker.speed = 0;
  walker.stride = (walker.stride + tread / strideLength(walker.speed)) % 1;
}

function walk(walker: Walker, at: Point | Stop, { solids }: Street, others: readonly Solid[], dt: number): number {
  const stroll = STROLLS[walker.id];
  const left = gapTo(at, walker);
  const course = wayPast(walker, at, others);
  const turn = turnBody(walker, Math.atan2(course.x, course.z), 0.14, dt);
  // They wait until they have turned, and slow down to stop where they mean to.
  const speed = Math.min(stroll.pace, isStop(at) ? 0.3 + left * 1.8 : Infinity) * Math.max(0, Math.cos(Math.min(Math.PI / 2, turn)));
  const go = Math.min(speed * dt, left);
  let to = pushOut(walker.x + course.x * go, walker.z + course.z * go, WALKER_RADIUS, others);
  to = pushOut(to.x, to.z, WALKER_RADIUS, solids);
  const moved = gapTo(to, walker);
  walker.x = to.x;
  walker.z = to.z;
  const now = gapTo(at, walker);
  if (left - now > stroll.pace * 0.25 * dt) walker.stuck = Math.max(0, walker.stuck - dt * 2);
  else if (turn < 1) walker.stuck += dt;
  // When somebody stands where they wanted to be, next to them will do, except on a bench or at a railing.
  let near = 0;
  if (walker.stuck > TRY) {
    walker.stuck = 0;
    walker.pass = walker.pass === 1 ? -1 : 1;
    walker.tries += 1;
    near = 1.2 * walker.tries;
  }
  if (walker.tries === TRIES || (walker.tries && isStop(at) && at.rest)) goOn(walker);
  else if (!isStop(at)) {
    if (now < Math.max(near, 0.4)) goOn(walker);
  } else if (now < 0.04 || now < near) {
    walker.stays = at.seconds;
    walker.tries = 0;
  }
  return moved;
}

export interface Strolls {
  readonly walkers: readonly Walker[];
  /** What the hero bumps into. */
  readonly bodies: readonly Solid[];
  advance(street: Street, frame: number): void;
}

export function createStrolls(ids: readonly TownspersonId[] = TOWNSPERSON_IDS): Strolls {
  const walkers = ids.map(createWalker);
  const post = (at: Point, r: number): Solid & { kind: "post" } => ({ kind: "post", x: at.x, z: at.z, r, h: 1.8, see: true });
  const bodies = walkers.map((walker) => post(walker, WALKER_RADIUS));
  const hero = post({ x: 0, z: 0 }, HERO_RADIUS);
  const talk = post({ x: 0, z: 0 }, TALK_CLEAR);
  return {
    walkers, bodies,
    advance(street, frame) {
      Object.assign(hero, { x: street.hero.x, z: street.hero.z });
      if (street.talk) Object.assign(talk, { x: street.talk.x, z: street.talk.z });
      const around = walkers.map((walker, i) =>
        [...bodies.filter((_, k) => k !== i), hero, ...(street.talk && street.called !== walker.id ? [talk] : [])]);
      for (let left = frame; left > 1e-6; left -= LONGEST_STEP) {
        for (const [i, walker] of walkers.entries()) {
          step(walker, street, around[i]!, Math.min(LONGEST_STEP, left));
          Object.assign(bodies[i]!, { x: walker.x, z: walker.z });
        }
      }
    },
  };
}

/** Where their eyes go when nobody asks for them, as a turn of the head. */
export function idleLook(walker: Walker, clock: number): { yaw: number; nod: number } {
  const wander = Math.sin(clock * 0.31 + walker.next) * Math.sin(clock * 0.13);
  const standing = walker.stays !== null;
  switch (walker.id) {
    case "hamada":
      return { yaw: wander * (standing ? 0.35 : 0.2), nod: standing ? 0.18 : 0.02 };
    case "umm_karim":
      return { yaw: wander * (standing ? 0.6 : 0.3), nod: standing ? 0.24 : 0.04 };
    case "sayed":
      // The bread goes where the head goes.
      return { yaw: wander * 0.08, nod: 0 };
    case "salma":
      return { yaw: 0.04, nod: 0.42 };
    case "idris":
      return { yaw: wander * 0.55, nod: walker.rest === "lean" ? 0.16 : 0.03 };
  }
}
