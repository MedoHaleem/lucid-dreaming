import type { PatientId } from "../../../game/campaign/story";
import { LABEL_COUNT, medicineBox, NAME_ROWS, nameRow, nameRowAt, PAGE, registerPage, shadowCustomer, SIGN_HERE, stamp } from "./dream-models";
import { AISLE, CLASS, COUNTER, DREAM_ROOMS, TABLE } from "./dream-rooms";
import { act, between, glide, ramp, shot, type Staging, type V3 } from "./ending";
import { PaintMesh } from "./mesh";
import type { HandPlace, Place } from "./pose";
import type { Prop, TownView } from "./view";

/**
 * What the patients see when they sleep, staged while they tell it: one shot for each line of the answer. As in
 * the ending, everything follows from the shot and the seconds since it began.
 */

/** Something in the picture that is moved by hand, or that comes and goes. */
export interface Thing {
  model: string;
  at: V3;
  /** Turned about its upright axis first, and then tipped towards `heading`. */
  turn?: number;
  tip?: number;
  heading?: number;
  /** `at` is this high above its foot, and it tips around that point. */
  middle?: number;
}

export interface DreamStaging extends Staging {
  things: readonly Thing[];
}

const { PI } = Math;
/** Nobody takes a step in a dream that is heard, and it is never morning. */
const DREAMT = { onWall: null, dawn: 0, awake: 1, hushed: true } as const;

const unit = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const mirrored = ([x, y, z]: V3, side: 1 | -1): V3 => [x * side, y, z];
const own = ({ x, y, z, heading, scale }: Place, [px, py, pz]: V3): V3 => {
  const [c, s, dx, dz] = [Math.cos(heading), Math.sin(heading), px - x, pz - z];
  return [(dx * c - dz * s) / scale, (py - y) / scale, (dx * s + dz * c) / scale];
};
/** A hand that has `point`, in the room's metres, `reach` along its fingers. Directions are the person's own, for a left hand. */
function hand(place: Place, side: 1 | -1, point: V3, fingers: V3, palm: V3, reach = 0.128): HandPlace {
  const [f, p, at] = [unit(mirrored(fingers, side)), unit(mirrored(palm, side)), own(place, point)];
  return { at: [0, 1, 2].map((i) => at[i]! - f[i]! * reach - p[i]! * 0.029) as [number, number, number], fingers: [...f], palm: [...p] };
}
const moved = (a: HandPlace, b: HandPlace, k: number): HandPlace =>
  ({ at: between(a.at, b.at, k), fingers: [...unit(between(a.fingers, b.fingers, k))], palm: [...unit(between(a.palm, b.palm, k))] });

// ---------- Mariam: the queue goes out into the dark ----------

const MARIAM: Place = { x: 0.1, y: 0, z: -2.44, heading: 0, scale: 0.93 };
/** Whoever is next, close against the counter. */
const FIRST = { x: -0.1, z: -1.44, heading: PI } as const;
const QUEUE = 13;
/** Half the height of a box lying flat, over the open hand of a customer. */
const palmOf = ({ x, z, heading }: { x: number; z: number; heading: number }): V3 => {
  const [side, front] = [-0.105, 0.315];
  return [x + side * Math.cos(heading) + front * Math.sin(heading), 0.955, z - side * Math.sin(heading) + front * Math.cos(heading)];
};
const PALM = palmOf(FIRST);
/** Where she holds a box to read it. */
const READING: V3 = [MARIAM.x, 1.13, -2.08];
const BOX = { half: 0.06, middle: 0.0275 } as const;

/** Everybody behind the first, each a little out of line. */
function queue(): PaintMesh {
  const mesh = new PaintMesh();
  const far = shadowCustomer(false);
  for (let i = 0; i < QUEUE; i++) {
    const [z, bend] = [-0.62 + i * 0.86, (x: number): number => 1.1 * (1 - Math.cos(x * 0.2))];
    const sway = 0.09 * Math.sin(i * 2.4);
    stamp(mesh, far, { x: FIRST.x + bend(i) + sway, y: -0.12 * Number(z > 0.4), z, heading: PI + Math.atan2(bend(i + 1) - bend(i), 0.86) + 0.12 * Math.sin(i * 1.7) });
  }
  return mesh;
}

const customer = ({ x, z, heading }: { x: number; z: number; heading: number }, y = 0): Thing => ({ model: "customer", at: [x, y, z], turn: heading });
const box = (label: number, at: V3, tip: number, turn = 0): Thing => ({ model: `box${label % LABEL_COUNT}`, at, tip, turn, middle: BOX.middle });
/** Tipped so far, a box lies on its back with its label up. */
const FLAT = -PI / 2;
/** Between two handed checks of the same box. */
const CHECKS = [0.5, 1.5, 2.5] as const;
const PASS = 3.7;
/** When the label is first another one. */
const CHANGED = 5.9;

const atEnds = (centre: V3, side: 1 | -1): HandPlace => hand(MARIAM, side, [centre[0] + side * BOX.half, centre[1], centre[2]], [-0.35, 0.2, 0.92], [-0.93, 0, -0.36]);
const onCounter = (side: 1 | -1): HandPlace => hand(MARIAM, side, [MARIAM.x + side * 0.24, COUNTER.top + 0.035, -2.04], [-0.2, -0.06, 0.97], [-0.1, -1, -0.05]);

type Shot = (t: number, tall: boolean) => DreamStaging;

const PHARMACY: readonly Shot[] = [
  // Over her shoulder: shelves, white light, and a queue without an end.
  (t, tall) => ({
    ...DREAMT,
    camera: glide(shot(tall ? [0.62, 1.86, -3.7] : [1.2, 1.78, -3.75], [-0.05, 1.12, -0.6], 46), shot(tall ? [0.6, 1.92, -3.62] : [1.08, 1.84, -3.58], [0.02, 1.08, 0.0], 44), 11, t),
    cast: { mariam: act("mariam", t, { at: MARIAM, heading: 0, rest: "act", hands: { 1: onCounter(1), [-1]: onCounter(-1) }, bow: 0.06, watch: t > 3 && t < 5 ? [1.2, 1.5, 3] : [FIRST.x, 1.5, FIRST.z] }) },
    things: [customer(FIRST), { model: "queue", at: [0, 0, 0] }],
  }),
  // Name, strength, dose: she turns the box over three times and hands it across.
  (t, tall) => {
    const k = ramp(PASS, PASS + 1.2, t);
    const over = between(READING, PALM, k);
    const centre: V3 = [over[0], over[1] + 0.07 * Math.sin(PI * k), over[2]];
    const turns = CHECKS.reduce((sum, from) => sum + ramp(from, from + 0.6, t), 0);
    const gone = ramp(PASS + 1.35, PASS + 2.3, t);
    const letGo = ramp(PASS - 0.1, PASS + 0.7, t);
    const near = shot(tall ? [0.5, 1.5, -2.02] : [0.62, 1.36, -2.06], [PALM[0], PALM[1], PALM[2] - 0.04], 40);
    return {
      ...DREAMT,
      camera: t < PASS + 1
        ? glide(shot(tall ? [1.5, 1.6, -0.95] : [1.28, 1.52, -1.12], [0.0, 1.14, -2.1], 42), shot(tall ? [1.4, 1.58, -1.05] : [1.14, 1.5, -1.22], [0.0, 1.12, -2.05], 40), 5, t)
        : glide(shot(tall ? [1.4, 1.58, -1.05] : [1.14, 1.5, -1.22], [0.0, 1.12, -2.05], 40), near, 2.4, t - PASS - 1),
      cast: {
        mariam: act("mariam", t, {
          at: MARIAM, heading: 0, rest: "act", bow: 0.1 + 0.42 * k * (1 - gone),
          hands: { 1: moved(atEnds(READING, 1), onCounter(1), letGo), [-1]: moved(atEnds(centre, -1), onCounter(-1), gone) },
          watch: t < PASS + 2 ? centre : PALM,
        }),
      },
      things: [customer(FIRST), { model: "queue", at: [0, 0, 0] }, box(t < CHANGED ? 0 : 1, centre, PI * turns + (PI + FLAT) * k)],
    };
  },
  // "Changes to what?" It does not keep still for long enough to be read.
  (t, tall) => ({
    ...DREAMT,
    camera: glide(shot(tall ? [0.3, 1.4, -2.02] : [0.36, 1.28, -2.04], [PALM[0], PALM[1] - 0.01, PALM[2]], 34), shot(tall ? [0.24, 1.36, -1.98] : [0.27, 1.23, -1.98], [PALM[0], PALM[1], PALM[2]], 31), 7, t),
    cast: {},
    things: [customer(FIRST), { model: "queue", at: [0, 0, 0] }, box(1 + Math.floor((t + 0.3) / 1.1), PALM, FLAT)],
  }),
  // They have gone, all of them, and she still reaches over the glass.
  (t, tall) => {
    const z = 0.1 + 0.95 * Math.min(t, 24);
    const leaving = { x: FIRST.x - 0.012 * z * z, z, heading: -Math.atan(0.024 * z) };
    const reach = ramp(0.3, 1.5, t);
    const out = hand(MARIAM, -1, [-0.06, 1.16, -1.68], [0.02, 0.08, 1], [-0.25, -0.95, 0.05]);
    const y = -0.12 * ramp(0.3, 0.8, z) + 0.012 * Math.sin(t * 6);
    const palm = palmOf(leaving);
    return {
      ...DREAMT,
      camera: glide(shot(tall ? [-0.75, 1.66, -3.85] : [-1.2, 1.5, -2.98], [tall ? 0.14 : 0.04, 1.12, -1.35], tall ? 44 : 46), shot(tall ? [-0.85, 1.7, -4.05] : [-1.42, 1.56, -3.2], [tall ? 0.16 : 0.06, 1.12, -1.4], tall ? 44 : 46), 12, t),
      cast: {
        mariam: act("mariam", t, {
          at: MARIAM, heading: 0, rest: "act", bow: 0.06 + 0.4 * reach, hands: { 1: onCounter(1), [-1]: moved(onCounter(-1), out, reach) },
          watch: [leaving.x, 1.5, Math.min(z, 9)],
        }),
      },
      things: [customer(leaving, y), box(3, [palm[0], palm[1] + y, palm[2]], FLAT, leaving.heading)],
    };
  },
];

// ---------- Kamal: nobody answers the register ----------

const KAMAL: Place = { x: AISLE, y: CLASS.floor, z: TABLE.z - 0.69, heading: 0, scale: 0.98 };
const TABLETOP = CLASS.floor + 0.78;
/** The register lies before him, its foot towards him. */
const BOOK: V3 = [AISLE, TABLETOP, TABLE.z - 0.325];
const THICK = PAGE.thick / 100;
/** A point of the open register, given in its own centimetres. */
const onBook = (side: number, front: number, up = 0): V3 => [BOOK[0] - side / 100, BOOK[1] + THICK + up, BOOK[2] - front / 100];
const EMPTY_CLASS: V3 = [AISLE - 0.4, CLASS.floor + 0.9, 2];

/** The two halves of the register; `open` runs from 0, shut, to 1. */
function halves(open: number, blank: boolean): Thing[] {
  const shut = PI * (1 - open);
  const [last, first] = blank ? ["last", "first"] : ["lastWritten", "firstWritten"];
  return [
    { model: last!, at: BOOK, turn: PI },
    // The cover opens to his right, as an Arabic book does.
    { model: first!, at: [BOOK[0], BOOK[1] + 2 * THICK * (1 - open), BOOK[2]], turn: PI, tip: -shut, heading: -PI / 2 },
  ];
}
const beside = (side: 1 | -1): HandPlace => hand(KAMAL, side, [AISLE + side * 0.32, TABLETOP + 0.035, BOOK[2] - 0.03], [-0.25, -0.08, 0.96], [-0.08, -1, -0.05]);
/** Seconds after which the picture turns from him to the desks. */
export const LOOK_UP = 4.6;
const [OPENS, OPENED] = [0.7, 2.3];
/** When the finger is on the first name, and how long it takes over each. */
const [READS, EACH] = [0.8, 0.45];
const DONE = READS + EACH * NAME_ROWS;
const FINGERTIP = 0.175;

const CLASSROOM: readonly Shot[] = [
  // Third floor, river damp and chalk. From the last row he is a long way off.
  (t, tall) => ({
    ...DREAMT,
    camera: glide(shot(tall ? [AISLE + 1.4, 8.75, 4.5] : [AISLE + 2.7, 8.7, 4.55], [AISLE - 0.75, 7.42, -3.1], tall ? 44 : 50), shot(tall ? [AISLE + 1.2, 8.6, 3.5] : [AISLE + 2.3, 8.55, 3.5], [AISLE - 0.6, 7.45, -3.2], tall ? 42 : 47), 13, t),
    cast: { kamal: act("kamal", t, { at: KAMAL, heading: 0, rest: "behind", watch: t > 2.5 && t < 5.5 ? [CLASS.x[0], 8.1, 0] : EMPTY_CLASS }) },
    things: halves(0, false),
  }),
  // He opens the register. Then what he sees when he looks up from it.
  (t, tall) => {
    const open = ramp(OPENS, OPENED, t);
    const swing = PI * (1 - open);
    const edge: V3 = [BOOK[0] - Math.cos(swing) * 0.14, BOOK[1] + THICK * 1.5 + Math.sin(swing) * 0.17, BOOK[2] - 0.12];
    const holding = hand(KAMAL, -1, edge, [0.45, -0.25, 0.86], [0.35, -0.85, 0.1]);
    const right = t < OPENS ? moved(beside(-1), holding, ramp(0, OPENS, t)) : moved(holding, beside(-1), ramp(OPENED, OPENED + 0.7, t));
    const up = t > 3.1;
    return {
      ...DREAMT,
      camera: t < LOOK_UP
        ? glide(shot(tall ? [AISLE - 0.75, 8.2, -1.7] : [AISLE - 1.15, 8.08, -1.95], [AISLE, 7.55, -3.35], 42), shot(tall ? [AISLE - 0.68, 8.16, -1.85] : [AISLE - 1.0, 8.05, -2.08], [AISLE, 7.57, -3.4], 40), LOOK_UP, t)
        : glide(shot(tall ? [AISLE + 0.42, 8.5, -4.36] : [AISLE + 0.62, 8.42, -4.34], [AISLE - 0.35, 7.2, 0.4], 50), shot(tall ? [AISLE + 0.46, 8.52, -4.36] : [AISLE + 0.7, 8.45, -4.34], [AISLE - 0.5, 7.16, 0.6], 47), 9, t - LOOK_UP),
      cast: { kamal: act("kamal", t, { at: KAMAL, heading: 0, rest: "act", bow: 0.1 + 0.38 * (ramp(0, OPENS, t) - ramp(OPENED - 0.4, OPENED + 0.9, t)), hands: { 1: beside(1), [-1]: right }, watch: up ? (t > LOOK_UP + 2 ? [AISLE + 1.2, 7.3, 2] : EMPTY_CLASS) : BOOK }) },
      things: halves(open, false),
    };
  },
  // His finger goes down the last page, and every name is gone once it has passed.
  (t, tall) => {
    const row = Math.max(0, Math.min(NAME_ROWS - 1, (t - READS) / EACH));
    const { side: [s0, s1], front: [f0, f1] } = SIGN_HERE;
    const sign = ramp(DONE, DONE + 0.9, t);
    const at = between(onBook(-9.5, nameRowAt(row)), onBook((s0 + s1) / 2 + 1.5, (f0 + f1) / 2 - 0.6), sign);
    const left = Array.from({ length: NAME_ROWS }, (_, i) => i).filter((i) => t < READS + EACH * (i + 0.6));
    const pointing = hand(KAMAL, -1, [at[0], at[1] + 0.012, at[2]], [0.3, -0.6, 0.74], [0.1, -0.74, -0.66], FINGERTIP);
    const [far, close] = tall
      ? [shot([AISLE + 0.02, 8.24, -3.14], [AISLE + 0.02, 7.28, -3.25], 36), shot([AISLE + 0.12, 8.1, -3.27], [AISLE + 0.13, 7.28, -3.4], 34)]
      : [shot([AISLE + 0.02, 8.12, -3.14], [AISLE, 7.28, -3.25], 34), shot([AISLE + 0.1, 8.02, -3.27], [AISLE + 0.1, 7.28, -3.4], 32)];
    return {
      ...DREAMT,
      camera: { ...glide(far, close, DONE + 3, t), up: [0.1, 0, 1] },
      cast: { kamal: act("kamal", t, { at: KAMAL, heading: 0, rest: "act", bow: 0.34 - 0.08 * sign, hands: { [-1]: pointing }, watch: at }) },
      things: [...halves(1, true), ...left.map((i): Thing => ({ model: `row${i}`, at: BOOK, turn: PI }))],
    };
  },
];

const DREAMS: Record<PatientId, readonly Shot[]> = { mariam: PHARMACY, kamal: CLASSROOM };
/** One shot for every line of the answer. */
export const dreamShots = (patient: PatientId): number => DREAMS[patient].length;

/** What a dream shows `t` seconds into one of its shots; `tall` is a picture higher than wide. */
export function stageDream(patient: PatientId, index: number, t: number, tall = false): DreamStaging {
  const shots = DREAMS[patient];
  return shots[Math.max(0, Math.min(shots.length - 1, index))]!(t, tall);
}

/** How to build each thing that a dream may show. */
export const DREAM_THINGS: Record<PatientId, Readonly<Record<string, () => PaintMesh>>> = {
  mariam: {
    customer: () => shadowCustomer(), queue,
    ...Object.fromEntries(Array.from({ length: LABEL_COUNT }, (_, i) => [`box${i}`, () => medicineBox(i)])),
  },
  kamal: {
    last: () => registerPage(-1), first: () => registerPage(1), lastWritten: () => registerPage(-1, true), firstWritten: () => registerPage(1, true),
    ...Object.fromEntries(Array.from({ length: NAME_ROWS }, (_, i) => [`row${i}`, () => nameRow(i)])),
  },
};

export interface DreamSet {
  /** Shows a dream instead of the town. The first time also builds it. */
  open(patient: PatientId): void;
  place(things: readonly Thing[]): void;
  /** Gives the town back. */
  close(): void;
}

/** The rooms and the things in them, built once somebody dreams of them. */
export function createDreamSet(view: Pick<TownView, "prop" | "elsewhere">): DreamSet {
  interface Built {
    show(shown: boolean): void;
    props: Map<string, { prop: Prop; was: string }>;
  }
  const built = new Map<PatientId, Built>();
  let current: Built | null = null;
  const build = (patient: PatientId): Built => ({
    show: view.elsewhere(DREAM_ROOMS[patient]()),
    props: new Map(Object.entries(DREAM_THINGS[patient]).map(([name, model]) => [name, { prop: view.prop(model()), was: "" }])),
  });
  const set: DreamSet = {
    open(patient) {
      const next = built.get(patient) ?? build(patient);
      built.set(patient, next);
      if (next === current) return;
      set.close();
      current = next;
      next.show(true);
    },
    place(things) {
      if (!current) return;
      for (const [name, kept] of current.props) {
        const thing = things.find(({ model }) => model === name);
        const now = thing ? JSON.stringify(thing) : "";
        // Most things stand still, and moving one costs a walk over its corners.
        if (now === kept.was) continue;
        kept.was = now;
        if (!thing) {
          kept.prop.put(null);
          continue;
        }
        const { at: [x, y, z], tip = 0, heading = 0, turn = 0, middle = 0 } = thing;
        kept.prop.put([x - Math.sin(heading) * Math.sin(tip) * middle, y - Math.cos(tip) * middle, z - Math.cos(heading) * Math.sin(tip) * middle], tip, heading, turn);
      }
    },
    close() {
      if (!current) return;
      set.place([]);
      current.show(false);
      current = null;
    },
  };
  return set;
}
