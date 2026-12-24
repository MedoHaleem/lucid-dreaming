import type { PatientId } from "../../../game/campaign/story";
import { groundY, PROPS, RIVER_X } from "./layout";
import { FINE_STROKES, hex, PaintMesh } from "./mesh";
import { type CameraShot, turnTo } from "./motion";
import type { PersonFigure } from "./people-view";
import { type HandPlace, type Place, type PoseInput, type Rest, strideLength } from "./pose";
import { smoothstep } from "./sdf";
import type { Prop } from "./view";

/**
 * The ending, staged by the river wall: one shot for each of its lines and one
 * for the choice after them. Everything follows from the shot and the seconds
 * since it began, so a slow reader sees it come to rest and a fast one cuts on.
 */

export type Player = "banisher" | PatientId;
export type V3 = readonly [number, number, number];

export interface Acting {
  place: Place;
  speed: number;
  stride: number;
  rest: Rest;
  leaving: NonNullable<PoseInput["leaving"]>;
  /** What their eyes are on. */
  watch: V3;
  /** 0..1, how far the night has let go of the banisher's face. */
  ease: number;
  /** Hands with a glass of tea in them, 1 for the left, and how far those are tipped, in radians. */
  glasses: readonly (1 | -1)[];
  tip: number;
  /** For the rest `act`: where their hands go. */
  hands?: Partial<Record<1 | -1, HandPlace>>;
  /** How far they lean forward, in radians. */
  bow?: number;
}

export interface Staging {
  camera: CameraShot;
  /** Whoever is missing here is not in the picture. */
  cast: Partial<Record<Player, Acting>>;
  /** The third glass, while it stands on the wall. */
  onWall: V3 | null;
  dawn: number;
  /** Share of the lights across the river that are still on. */
  awake: number;
  /** The line itself is heard walking, so the feet are not. */
  hushed?: boolean;
}

/** By now every shot has come to rest; pictures without movement show this moment. */
export const AT_REST = 60;
/** His, hers and one for the man who refuses to sit down. */
export const GLASSES = 3;

const { PI } = Math;
const SCALE: Record<Player, number> = { banisher: 1, mariam: 0.93, kamal: 0.98 };
const EYES: Record<Player, number> = { banisher: 1.62, mariam: 1.5, kamal: 1.58 };

/** Where each of them stands by the wall, between the lamp and the cat. */
const SPOT: Record<Player, { x: number; z: number }> = {
  banisher: { x: RIVER_X + 0.32, z: 1.2 }, mariam: { x: -37.7, z: 0.72 }, kamal: { x: -37.62, z: 2.05 },
};
const CAT = PROPS.cats[2];
const COOLING: V3 = [CAT.x + 0.16, CAT.y, CAT.z - 0.2];
const TO_RIVER = -PI / 2;
const RIVER: V3 = [-70, 0.6, -4];

const towards = (from: { x: number; z: number }, to: { x: number; z: number }): number => Math.atan2(to.x - from.x, to.z - from.z);
const face = (who: Player): V3 => [SPOT[who].x, groundY(SPOT[who].x, SPOT[who].z) + EYES[who], SPOT[who].z];
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const between = (a: V3, b: V3, t: number): [number, number, number] => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const ramp = (from: number, to: number, t: number): number => smoothstep(0, 1, (t - from) / (to - from));

/** Kerbs are taken over a few steps. */
const heightAt = (x: number, z: number): number => {
  let sum = 0;
  for (let i = -4; i <= 4; i++) sum += groundY(x + i * 0.08, z);
  return sum / 9;
};

export interface Walk {
  from: { x: number; z: number };
  to: { x: number; z: number };
  /** Metres a second. */
  pace: number;
  /** Seconds before the first step; without it they are on their way already. */
  wait?: number;
}
const SET_OFF = 0.8;
const PULL_UP = 0.9;

/** How long a walk takes, from the start of the shot. */
export function walkTime({ from, to, pace, wait }: Walk): number {
  const starting = wait === undefined ? 0 : SET_OFF;
  return (wait ?? 0) + Math.hypot(to.x - from.x, to.z - from.z) / pace + (starting + PULL_UP) / 2;
}

/** A straight walk with planted feet: the legs follow from the speed at every moment. */
export function walkAt(walk: Walk, t: number): { x: number; z: number; heading: number; speed: number; stride: number } {
  const { from, to, pace, wait } = walk;
  const up = wait === undefined ? 0 : SET_OFF;
  const end = walkTime(walk);
  const now = Math.max(0, Math.min(end, t) - (wait ?? 0));
  const cruise = end - (wait ?? 0) - up - PULL_UP;
  // A stride takes less time the faster they walk, as `strideLength` has it.
  const rate = pace / strideLength(pace);
  const u = up ? Math.min(1, now / up) : 1;
  const steady = Math.max(0, Math.min(cruise, now - up));
  const v = Math.max(0, Math.min(1, (now - up - cruise) / PULL_UP));
  const far = pace * ((up * u * u) / 2 + steady + PULL_UP * (v - (v * v) / 2));
  const steps = rate * ((up * u ** 1.5 * 2) / 3 + steady + (PULL_UP * (1 - (1 - v) ** 1.5) * 2) / 3);
  const share = far / (Math.hypot(to.x - from.x, to.z - from.z) || 1);
  return { x: mix(from.x, to.x, share), z: mix(from.z, to.z, share), heading: towards(from, to), speed: pace * Math.min(u, 1 - v), stride: steps % 1 };
}

interface Part {
  /** Without a height they stand on the town's ground. */
  at?: { x: number; y?: number; z: number };
  heading: number;
  speed?: number;
  stride?: number;
  rest?: Rest;
  /** What they gave up for `rest`, and between which seconds. */
  was?: readonly [rest: Rest, from: number, to: number];
  watch: V3;
  ease?: number;
  glasses?: Acting["glasses"];
  tip?: number;
  hands?: Acting["hands"];
  bow?: number;
}

export function act(who: Player, t: number, { at = SPOT[who], heading, speed = 0, stride = 0, rest = "hang", was, watch, ease = 0, glasses = [], tip = 0, hands, bow }: Part): Acting {
  return {
    place: { x: at.x, y: at.y ?? heightAt(at.x, at.z), z: at.z, heading, scale: SCALE[who] },
    speed, stride, rest, watch, ease, glasses, tip,
    leaving: was ? { rest: was[0], done: Math.max(0, Math.min(1, (t - was[1]) / (was[2] - was[1]))) } : { rest, done: 1 },
    ...(hands && { hands }), ...(bow !== undefined && { bow }),
  };
}

/** A camera that glides from one place to another and settles there. */
export const glide = (from: CameraShot, to: CameraShot, seconds: number, t: number): CameraShot => {
  const k = 1 - (1 - Math.min(1, t / seconds)) ** 2.4;
  return { eye: between(from.eye, to.eye, k), at: between(from.at, to.at, k), fov: mix(from.fov, to.fov, k) };
};
export const shot = (eye: [number, number, number], at: [number, number, number], fov: number): CameraShot => ({ eye, at, fov });
/** Which way they turn once a walk has brought them there. */
const arriving = (walk: Walk, heading: number, t: number): number => {
  const end = walkTime(walk);
  return walkAt(walk, t).heading + turnTo(walkAt(walk, t).heading, heading) * ramp(end - 0.45, end + 0.5, t);
};

const facing = (who: Player, other: Player, bias = 0): number => towards(SPOT[who], SPOT[other]) + bias;
/** Between the two who came to see him. */
const HIM = facing("banisher", "mariam", -0.42);
const ALONG: Walk = { from: { x: -37.25, z: 5.4 }, to: SPOT.banisher, pace: 1.05 };
const COMING: Record<PatientId, Walk> = {
  mariam: { from: { x: -30.2, z: 0.5 }, to: SPOT.mariam, pace: 1.2 },
  kamal: { from: { x: -30.05, z: 1.85 }, to: SPOT.kamal, pace: 1.2 },
};
/** Already on their way home: the street has them for a moment only. */
const LEAVING: Record<PatientId, Walk> = {
  mariam: { from: { x: -34.9, z: -0.1 }, to: { x: -14, z: -0.5 }, pace: 1.2 },
  kamal: { from: { x: -35.3, z: 2.1 }, to: { x: -14, z: 0.9 }, pace: 1.2 },
};
const ONWARD: Walk = { from: { x: -38.95, z: -1.4 }, to: { x: RIVER_X + 0.32, z: -20.3 }, pace: 1 };
/** Seconds until the last shot but one leaves the street for the river: its line is about the window over there. */
export const LOOK_ACROSS = 1.8;
/** When he lifts his glass, with the river before him. */
const SIP = LOOK_ACROSS + 3.4;

type Shot = (t: number, tall: boolean) => Staging;

const SHOTS: readonly Shot[] = [
  // The corniche before dawn. He comes along the wall, past the cat, and leans on the rail.
  (t, tall) => {
    const walk = walkAt(ALONG, t);
    const end = walkTime(ALONG);
    return {
      camera: glide(shot(tall ? [-33.4, 2.3, 7.4] : [-33.9, 2.4, 6.6], [-40.4, 1.25, -1.6], 44), shot(tall ? [-34.6, 1.9, 5.6] : [-35.4, 1.8, 4.7], [-40.6, 1.05, -0.9], 42), 13, t),
      cast: {
        banisher: act("banisher", t, {
          at: walk, heading: arriving(ALONG, TO_RIVER, t), speed: walk.speed, stride: walk.stride, rest: "lean", was: ["hang", end + 0.3, end + 1.5],
          watch: t > 1.2 && t < end - 0.6 ? [CAT.x, CAT.y + 0.35, CAT.z] : RIVER,
        }),
      },
      onWall: null, dawn: 0.42 + 0.06 * ramp(0, 12, t), awake: 0.8,
    };
  },
  // Out of Nile Street, with the glasses and the first light behind them.
  (t, tall) => {
    const [mariam, kamal] = [walkAt(COMING.mariam, t), walkAt(COMING.kamal, t)];
    const met = t > walkTime(COMING.kamal) - 1.6;
    return {
      camera: glide(shot([-41.2, 1.95, 2.5], [-34, 1.2, 0.9], tall ? 46 : 38), shot([-41.15, 2, 3.72], [-37.5, 1.08, tall ? 1.1 : 0.95], tall ? 50 : 42), 7.5, t),
      cast: {
        banisher: act("banisher", t, { heading: mix(TO_RIVER, HIM, ramp(0.5, 2, t)), rest: "hang", was: ["lean", 0.2, 1.3], watch: t < 0.4 ? RIVER : [mariam.x, 1.6, mariam.z + 0.5] }),
        mariam: act("mariam", t, {
          at: mariam, heading: arriving(COMING.mariam, facing("mariam", "banisher", -0.12), t), speed: mariam.speed, stride: mariam.stride, rest: "glasses", glasses: [1, -1],
          watch: t > 2.4 && t < 4 ? [kamal.x, 1.6, kamal.z] : face("banisher"),
        }),
        kamal: act("kamal", t, {
          at: kamal, heading: arriving(COMING.kamal, facing("kamal", "banisher", 0.12), t), speed: kamal.speed, stride: kamal.stride, rest: "glass", glasses: [-1],
          watch: met ? face("banisher") : [mariam.x, 1.5, mariam.z],
        }),
      },
      onWall: null, dawn: 0.52 + 0.08 * ramp(0, 8, t), awake: 0.6,
    };
  },
  // Three glasses: his is cooling beside the cat.
  (t, tall) => ({
    // From over the water all three of them fit beside the cat. A narrow picture has room for Kamal, the glass and the cat only.
    camera: tall ? glide(shot([-42.45, 1.92, 2.6], [-38.4, 1.1, 2.62], 43), shot([-42.25, 1.9, 2.6], [-38.4, 1.1, 2.62], 41), 9, t)
      : glide(shot([-41.75, 1.78, 1.02], [-38, 1.14, 1.88], 45), shot([-41.5, 1.75, 1.05], [-38, 1.12, 1.88], 43), 9, t),
    cast: {
      banisher: act("banisher", t, { heading: HIM, watch: t > 3.6 && t < 6 ? COOLING : face("kamal") }),
      mariam: act("mariam", t, { heading: facing("mariam", "banisher", -0.2), rest: "glass", glasses: [-1], watch: face("kamal") }),
      kamal: act("kamal", t, {
        // A step along the wall, or the banisher would hide the glass in his hand.
        at: { x: SPOT.kamal.x, z: SPOT.kamal.z + (tall ? 0 : 0.3) }, heading: facing("kamal", "banisher", 0.1), rest: "glass", glasses: [-1],
        watch: t < 1.8 ? face("mariam") : t > 3.2 && t < 5.4 ? COOLING : face("banisher"),
      }),
    },
    onWall: COOLING, dawn: 0.64, awake: 0.45,
  }),
  // "Drink your tea."
  (t) => ({
    camera: glide(shot([-39, 1.7, 1.42], [SPOT.mariam.x, 1.32, SPOT.mariam.z], 47), shot([-38.88, 1.66, 1.36], [SPOT.mariam.x, 1.31, SPOT.mariam.z], 44), 9, t),
    cast: {
      mariam: act("mariam", t, { heading: facing("mariam", "banisher"), rest: "glass", glasses: [-1], watch: t > 2.6 && t < 4.4 ? COOLING : face("banisher") }),
      kamal: act("kamal", t, { heading: facing("kamal", "banisher"), rest: "glass", glasses: [-1], watch: face("mariam") }),
    },
    onWall: COOLING, dawn: 0.72, awake: 0.35,
  }),
  // He has taken it. The city is asleep behind him.
  (t) => ({
    camera: glide(shot([-37.72, 1.7, 1.75], [SPOT.banisher.x, 1.42, SPOT.banisher.z], 49), shot([-37.86, 1.68, 1.7], [SPOT.banisher.x, 1.41, SPOT.banisher.z], 47), 9, t),
    cast: {
      banisher: act("banisher", t, { heading: HIM, rest: "glass", glasses: [-1], ease: 0.55 * ramp(2, 4.5, t), watch: t > 4.6 ? face("kamal") : t > 2.4 ? RIVER : face("mariam") }),
    },
    onWall: null, dawn: 0.78, awake: 0.3,
  }),
  // Ustaz Kamal lays a hand on his heart. Mariam has the empty glasses.
  (t) => ({
    camera: glide(shot([-39.05, 1.68, 1.5], [SPOT.kamal.x, 1.4, SPOT.kamal.z], 44), shot([-38.9, 1.66, 1.56], [SPOT.kamal.x, 1.41, SPOT.kamal.z], 41), 9, t),
    cast: {
      mariam: act("mariam", t, { heading: facing("mariam", "banisher"), rest: "glasses", glasses: [1, -1], watch: face("banisher") }),
      kamal: act("kamal", t, { heading: facing("kamal", "banisher"), rest: "heart", was: ["hang", 0.5, 1.5], watch: [SPOT.banisher.x, face("banisher")[1] - 0.9 * Math.sin(PI * ramp(1, 2.8, t)), SPOT.banisher.z] }),
    },
    onWall: null, dawn: 0.84, awake: 0.25,
  }),
  // They go home up the street; then the river, and one lit window.
  (t, tall) => {
    const across = t >= LOOK_ACROSS;
    const cast: Staging["cast"] = {};
    if (!across) {
      for (const who of ["mariam", "kamal"] as const) {
        const walk = walkAt(LEAVING[who], t);
        cast[who] = act(who, t, {
          at: walk, heading: walk.heading, speed: walk.speed, stride: walk.stride,
          rest: who === "mariam" ? "glasses" : "behind", glasses: who === "mariam" ? [1, -1] : [], watch: [-10, 1.5, 0],
        });
      }
    }
    const lift = ramp(SIP, SIP + 1.1, t) - ramp(SIP + 2.6, SIP + 3.6, t);
    const lowering = t > SIP + 2.3;
    cast.banisher = act("banisher", t, {
      heading: TO_RIVER, glasses: [-1], tip: 0.5 * smoothstep(0.7, 1, lift), ease: 0.6,
      ...(lowering ? { rest: "glass", was: ["sip", SIP + 2.6, SIP + 3.6] as const } : { rest: "sip", was: ["glass", SIP, SIP + 1.1] as const }),
      watch: across ? [-190, 12, -24] : RIVER,
    });
    return {
      camera: across
        ? glide(shot([-36.6, 1.95, 2.35], [-60, tall ? 2.6 : 1.4, -3.2], tall ? 40 : 34), shot([-37.3, 1.9, 2.0], [-60, tall ? 2.8 : 1.7, -3.4], tall ? 32 : 25), 11, t - LOOK_ACROSS)
        : glide(shot([-43.6, 2.1, -1.5], [-38, 1.2, 1.5], 42), shot([-42.3, 1.9, -0.9], [-38.2, 1.3, 1.35], 40), LOOK_ACROSS, t),
      cast, onWall: null, hushed: true, dawn: across ? 0.8 : 0.9, awake: across ? 0.22 * (1 - Math.min(1, (t - LOOK_ACROSS) / 4)) : 0.25,
    };
  },
  // Morning, while the player chooses: he follows the river and the picture rises over the town.
  (t, tall) => {
    const walk = walkAt(ONWARD, t);
    const end = walkTime(ONWARD);
    return {
      camera: glide(shot([-43.5, 2.2, 5.5], [-36.6, 1.6, -3.5], 48), shot(tall ? [-52, 11, 15] : [-51, 9.5, 13], [-30, 4.4, -6.5], 48), 22, t),
      cast: { banisher: act("banisher", t, { at: walk, heading: arriving(ONWARD, TO_RIVER, t), speed: walk.speed, stride: walk.stride, rest: "lean", was: ["hang", end + 0.3, end + 1.5], watch: t < end ? [walk.x, 1.5, -40] : RIVER, ease: 0.6 }) },
      onWall: COOLING, dawn: 1, awake: 0,
    };
  },
];

/** The last shot belongs to the choice after the lines. */
export const LAST_SHOT = SHOTS.length - 1;

/** What the ending shows `t` seconds into a shot; `tall` is a picture higher than wide. */
export const stageEnding = (index: number, t: number, tall = false): Staging => SHOTS[Math.max(0, Math.min(LAST_SHOT, index))]!(t, tall);

/** Head turn that brings a point into view: half of the nod is left to the eyes. */
export function lookAt({ place, watch }: Acting, eyes: number): { yaw: number; nod: number } {
  const [dx, dy, dz] = [watch[0] - place.x, watch[1] - place.y - eyes, watch[2] - place.z];
  const yaw = turnTo(place.heading, Math.atan2(dx, dz));
  return { yaw: Math.max(-0.95, Math.min(0.95, yaw)), nod: Math.max(-0.3, Math.min(0.4, Math.atan2(-dy, Math.max(0.6, Math.hypot(dx, dz))) * 0.6)) };
}
export const eyesOf = (who: Player): number => EYES[who];

/** One glass of tea as on the ahwa's tables, without its saucer, standing on the origin. */
export function teaGlass(): PaintMesh {
  const mesh = new PaintMesh();
  const look = { map: FINE_STROKES };
  mesh.lathe(0, 0, 0, [[0, 0], [0.026, 0.001], [0.027, 0.012]], { ...look, id: 249, color: hex("#cfd8e6"), glow: 0.1 }, 10);
  mesh.lathe(0, 0.012, 0, [[0.027, 0], [0.026, 0.035], [0.031, 0.072], [0, 0.0725]], { ...look, id: 250, color: hex("#a4401c"), glow: 0.5 }, 10);
  mesh.lathe(0, 0.084, 0, [[0.031, 0], [0.034, 0.02], [0.03, 0.02], [0.028, 0]], { ...look, id: 249, color: hex("#dfe8f2"), glow: 0.3 }, 10);
  return mesh;
}
/** From a glass's foot to where fingers hold it. */
const GRIP = 0.055;

/** Puts the glasses into the hands that hold them, once the people have been shown. */
export function serve(props: readonly Prop[], people: Partial<Record<Player, PersonFigure>>, { cast, onWall }: Pick<Staging, "cast" | "onWall">): void {
  let next = 0;
  for (const [who, { glasses, tip, place }] of Object.entries(cast) as [Player, Acting][]) {
    for (const side of glasses) {
      const [x, y, z] = people[who]!.grip(side);
      // It tips around the fingers and not around its foot.
      const back = Math.sin(tip) * GRIP;
      props[next++]!.put([x + Math.sin(place.heading) * back, y - Math.cos(tip) * GRIP, z + Math.cos(place.heading) * back], -tip, place.heading);
    }
  }
  if (onWall) props[next++]!.put(onWall);
  for (; next < props.length; next++) props[next]!.put(null);
}
