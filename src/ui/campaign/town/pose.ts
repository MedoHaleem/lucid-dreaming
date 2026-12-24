import { crossed, type P3, smoothstep, unit } from "./sdf";
import { BONES, type Bone, JOINT } from "./skeleton";

/** Moves the bones: walking with planted feet, standing, talking and sitting. */

type M3 = readonly [number, number, number, number, number, number, number, number, number];

const rad = Math.PI / 180;
const add = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const times = (a: P3, k: number): P3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = (a: P3): number => Math.hypot(a[0], a[1], a[2]);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const between = (a: P3, b: P3, t: number): P3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const mm = (a: M3, b: M3): M3 => {
  const r: number[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(a[i * 3]! * b[j]! + a[i * 3 + 1]! * b[3 + j]! + a[i * 3 + 2]! * b[6 + j]!);
  return r as unknown as M3;
};
const mv = (m: M3, v: P3): P3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const rx = (a: number): M3 => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const ry = (a: number): M3 => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const rz = (a: number): M3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
/** Shortest turn that carries one direction onto another. */
const arc = (from: P3, to: P3): M3 => {
  const [a, b] = [unit(from), unit(to)];
  const v = crossed(a, b);
  const c = dot(a, b);
  const k = 1 / (1 + c + 1e-6);
  return [
    v[0] * v[0] * k + c, v[0] * v[1] * k - v[2], v[0] * v[2] * k + v[1], v[1] * v[0] * k + v[2], v[1] * v[1] * k + c, v[1] * v[2] * k - v[0],
    v[2] * v[0] * k - v[1], v[2] * v[1] * k + v[0], v[2] * v[2] * k + c,
  ];
};
const sided = (p: P3, side: 1 | -1): P3 => [p[0] * side, p[1], p[2]];

export interface Place {
  x: number;
  y: number;
  z: number;
  heading: number;
  scale: number;
}

export interface PoseInput {
  time: number;
  /** Metres per second over the ground; 0 stands still. */
  speed: number;
  /** Position in the stride, 0..1; see `strideLength`. */
  stride: number;
  /** Head turn relative to the body, radians: right-handed yaw and nod. */
  look: { yaw: number; nod: number };
  /** 0..1, how much the person is speaking right now. */
  talking: number;
  /** Hands held together in front, or seated: at a table, or with both hands in the lap. */
  rest: "hang" | "clasp" | "sit" | "lap";
}

/** Bone matrices ready for the shader and the leg joints that push the coat. */
export interface Rig {
  bones: Float32Array;
  /** Hip, knee and ankle of the left then the right leg, in world space. */
  legs: Float32Array;
}

export const createRig = (): Rig => ({ bones: new Float32Array(BONES.length * 16), legs: new Float32Array(18) });

interface Joint {
  /** Resting joint, posed joint and turn. */
  h: P3;
  p: P3;
  r: M3;
}

const LEG = size(sub(JOINT.knee, JOINT.hip)) + size(sub(JOINT.ankle, JOINT.knee));
const ANKLE = JOINT.ankle[1];
const HEEL = 0.07;
const BALL = 0.135;
const TOE = 0.2;
/** The arms are modelled held out. These turns, left then right, let them hang from the shoulder and elbow. */
const DROP = ([1, -1] as const).map((side) => arc(sided(sub(JOINT.elbow, JOINT.shoulder), side), sided([0.21, -0.975, 0], side)));
const STRAIGHTEN = ([1, -1] as const).map((side) => arc(sided(sub(JOINT.wrist, JOINT.elbow), side), sided([0.12, -0.985, 0.12], side)));
const undo = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

/** Longer strides at speed, as people take them. */
export function strideLength(speed: number): number {
  const rate = Math.sqrt((Math.max(0.2, speed) * 60) / (0.004 * 1.8));
  return 2 * ((Math.max(0.2, speed) * 60) / rate) * 0.86;
}

/** Ankle height, reach and foot pitch at a moment of the stride. */
function ankle(at: number, stride: number, onGround: number): { y: number; z: number; pitch: number } {
  const u = ((at % 1) + 1) % 1;
  const half = onGround / 2;
  let reach: number;
  let pitch: number;
  let lift = 0;
  if (u < onGround) {
    reach = stride * (half - u) - 0.07;
    const r = u / onGround;
    pitch = r < 0.15 ? 16 * (1 - smoothstep(0, 1, r / 0.15)) : r < 0.55 ? 0 : -50 * ((r - 0.55) / 0.45) ** 1.6;
  } else {
    const s = (u - onGround) / (1 - onGround);
    const m = -stride * (1 - onGround);
    const [s2, s3] = [s * s, s * s * s];
    reach = -stride * half * (2 * s3 - 3 * s2 + 1) + m * (s3 - 2 * s2 + s) + stride * half * (-2 * s3 + 3 * s2) + m * (s3 - s2) - 0.07;
    pitch = -50 + 66 * smoothstep(0, 1, s / 0.85);
    lift = 0.045 * Math.sin(Math.PI * s);
  }
  const q = pitch * rad;
  const pivot = q >= 0 ? -HEEL : BALL;
  const y = lift - pivot * Math.sin(q) + ANKLE * Math.cos(q);
  // The toe never dips through the ground on its way forward.
  const toe = y + TOE * Math.sin(q) - ANKLE * Math.cos(q);
  return { y: y - Math.min(0, toe), z: reach + pivot - pivot * Math.cos(q) - ANKLE * Math.sin(q), pitch: q };
}

/** Two-bone reach: where the middle joint goes and how both bones turn. */
function reach(start: P3, goal: P3, restA: P3, restB: P3, restC: P3, pole: P3): { mid: P3; end: P3; first: M3; second: M3 } {
  const to = sub(goal, start);
  const [l1, l2] = [size(sub(restB, restA)), size(sub(restC, restB))];
  const d = Math.min(size(to), l1 + l2 - 1e-4);
  const dir = unit(to);
  const x = (d * d + l1 * l1 - l2 * l2) / (2 * d);
  const y = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const out = unit(sub(pole, times(dir, dot(pole, dir))));
  const mid = add(start, add(times(dir, x), times(out, y)));
  const end = add(start, times(dir, d));
  return { mid, end, first: arc(sub(restB, restA), sub(mid, start)), second: arc(sub(restC, restB), sub(end, mid)) };
}

export function pose(rig: Rig, place: Place, input: PoseInput): void {
  const { time, speed } = input;
  const seated = input.rest === "sit" || input.rest === "lap";
  const go = seated ? 0 : smoothstep(0.1, 0.9, speed);
  const u = input.stride;
  const cycle = Math.PI * 2 * u;
  const stride = strideLength(speed);
  const onGround = 0.5 + Math.max(0.02, (-0.16 * ((speed * 120) / stride) + 29.08) / 100);
  const breath = Math.sin(time * 1.7);
  const drift = Math.sin(time * 0.43) * (1 - go);

  const joints = {} as Record<Bone, Joint>;
  const turn = 6 * rad * Math.cos(cycle) * go;
  const sway = 0.018 * Math.sin(cycle - 0.31) * go + 0.012 * drift;
  const tilt = -2.4 * rad * Math.sin(cycle - 0.6) * go + 0.9 * rad * drift;
  const lean = (seated ? -5 : 1.5 + go * (1.5 + 2 * Math.max(0, speed - 1))) * rad;
  const hipTurn = mm(ry(turn), rz(tilt));

  const feet = ([1, -1] as const).map((side, i) => {
    const step = ankle(u + i * 0.5, stride, onGround);
    if (seated) return { at: [side * 0.13, ANKLE, 0.42 + (side > 0 ? 0.03 : -0.05)] as P3, pitch: 0 };
    const still: P3 = [side * 0.112, ANKLE, side > 0 ? 0.045 : -0.035];
    return { at: between(still, [sway * 0.2 + side * 0.075, step.y, step.z], go), pitch: step.pitch * go };
  });

  let height = seated ? 0.52 : 0.935;
  if (!seated) {
    // The pelvis hangs as low as the shorter leg needs.
    ([1, -1] as const).forEach((side, i) => {
      const o = mv(hipTurn, sub([side * JOINT.hip[0], 0.935, 0], JOINT.hips));
      const [dx, dz] = [feet[i]!.at[0] - sway - o[0], feet[i]!.at[2] - o[2]];
      const top = feet[i]!.at[1] + Math.sqrt(Math.max(0, (LEG * 0.996) ** 2 - dx * dx - dz * dz)) - o[1] - 0.055;
      const gap = Math.max(0.032 - Math.abs(height - top), 0) / 0.032;
      height = Math.min(height, top) - gap * gap * 0.008;
    });
  }
  const hips: P3 = [seated ? 0 : sway, height + 0.055, seated ? -0.04 : 0];
  joints.hips = { h: JOINT.hips, p: hips, r: hipTurn };
  const chestTurn = mm(ry(-turn * 0.9), mm(rx(lean + breath * 0.006), rz(-tilt * 0.8)));
  const chest = add(hips, mv(mm(rx(lean * 0.5), rz(tilt * 0.4)), sub(JOINT.chest, JOINT.hips)));
  joints.chest = { h: JOINT.chest, p: add(chest, [0, breath * 0.0015, 0]), r: chestTurn };
  const neck = add(joints.chest.p, mv(chestTurn, sub(JOINT.neck, JOINT.chest)));
  const chat = input.talking * (Math.sin(time * 5.1) * 0.5 + Math.sin(time * 3.3 + 1) * 0.5);
  joints.head = {
    h: JOINT.neck, p: neck,
    r: mm(ry(input.look.yaw + drift * 0.03), mm(rx(input.look.nod - 2 * rad + chat * 0.045 + breath * 0.004), rz(chat * 0.02 + drift * 0.012))),
  };

  ([1, -1] as const).forEach((side, i) => {
    const tag = side > 0 ? "L" : "R";
    const [hip, knee, ank] = [sided(JOINT.hip, side), sided(JOINT.knee, side), sided(JOINT.ankle, side)];
    const from = add(hips, mv(hipTurn, sub(hip, JOINT.hips)));
    const leg = reach(from, feet[i]!.at, hip, knee, ank, [side * (seated ? 0.28 : 0.12), 0, 1]);
    joints[`thigh${tag}`] = { h: hip, p: from, r: leg.first };
    joints[`shin${tag}`] = { h: knee, p: leg.mid, r: leg.second };
    joints[`foot${tag}`] = { h: ank, p: leg.end, r: mm(ry(seated || go < 1 ? side * 0.16 * (1 - go) : 0), rx(-feet[i]!.pitch)) };

    const [sho, elb, wri] = [sided(JOINT.shoulder, side), sided(JOINT.elbow, side), sided(JOINT.wrist, side)];
    const at = add(joints.chest.p, mv(chestTurn, sub(sho, JOINT.chest)));
    const swing = (-Math.cos(cycle + (side > 0 ? 0 : Math.PI)) * (18 + 8 * speed) * 0.78 * go - 3) * rad;
    const upper = mm(rx(-swing), rz(side * 1.5 * drift * rad));
    const bend = (13 + 6 * go + Math.max(0, swing / rad) * 0.45 + (speed > 2.5 ? 26 * go : 0)) * rad;
    const lower = mm(upper, rx(-bend));
    const hang = { elbow: add(at, mv(upper, mv(DROP[i]!, sub(elb, sho)))), upper: mm(upper, DROP[i]!), lower: mm(lower, STRAIGHTEN[i]!) };
    const wrist = add(hang.elbow, mv(hang.lower, sub(wri, elb)));
    const goal = handGoal(input, side, time, hips, joints.chest.p, wrist);
    if (goal) {
      const arm = reach(at, goal.at, sho, elb, wri, between(sub(hang.elbow, at), [side * 0.85, -0.55, -0.45], goal.raised));
      // The palm turns with the task, not with the bone.
      joints[`arm${tag}`] = { h: sho, p: at, r: arm.first };
      joints[`fore${tag}`] = { h: elb, p: arm.mid, r: arm.second };
      joints[`hand${tag}`] = { h: wri, p: arm.end, r: mm(arm.second, mm(undo(STRAIGHTEN[i]!), mm(ry(side * goal.twist), mm(rx(goal.flex), mm(rz(-side * goal.fold), mm(STRAIGHTEN[i]!, rx(-8 * rad * (1 - goal.raised)))))))) };
    } else {
      joints[`arm${tag}`] = { h: sho, p: at, r: hang.upper };
      joints[`fore${tag}`] = { h: elb, p: hang.elbow, r: hang.lower };
      joints[`hand${tag}`] = { h: wri, p: wrist, r: mm(hang.lower, rx(-8 * rad)) };
    }
  });

  write(rig, place, joints);
}

/** Where a wrist goes and how the hand sits on it. */
interface Reach {
  at: P3;
  /** Turns the palm from facing the other hand (0) upward, or downward when negative. */
  twist: number;
  /** Bends the hand toward the thumb's side when negative. */
  flex: number;
  /** Bends the hand toward its palm, or back when negative. */
  fold: number;
  /** 0 is an arm that still hangs, 1 one that has left that pose altogether. */
  raised: number;
}

function handGoal(input: PoseInput, side: 1 | -1, time: number, hips: P3, chest: P3, hanging: P3): Reach | null {
  const talk = input.talking;
  const beat = Math.sin(time * 2.6 + side) * 0.5 + Math.sin(time * 4.1) * 0.3;
  if (input.rest === "sit") {
    // One hand by the tea, the other on the knee; both speak a little.
    const quiet: P3 = side > 0 ? [0.17, 0.79, 0.37] : [-0.15, 0.66, 0.27];
    const open: P3 = [side * 0.24, chest[1] + 0.05 + beat * 0.05, 0.38];
    return { at: between(quiet, open, talk * (side > 0 ? 0.35 : 0.9)), twist: lerp(-1.25, 0.5, talk * (side > 0 ? 0.3 : 1)), flex: 0, fold: lerp(-0.45, 0.1, talk), raised: 1 };
  }
  if (input.rest === "lap") {
    const held: P3 = [side * 0.07, 0.7 + (side > 0 ? 0.02 : 0), 0.24 + (side > 0 ? 0.02 : 0)];
    const open: P3 = [side * 0.22, chest[1] + 0.02 + beat * 0.045, 0.34];
    return { at: between(held, open, talk * 0.7), twist: lerp(-1.25, 0.45, talk), flex: lerp(-0.1, -0.2, talk), fold: lerp(0, 0.1, talk), raised: 1 };
  }
  if (input.rest === "clasp") {
    const held: P3 = [side * 0.078, hips[1] + 0.055 + (side > 0 ? 0.014 : -0.004), 0.2 + (side > 0 ? 0.022 : -0.006)];
    const open: P3 = [side * 0.2, chest[1] + 0.02 + beat * 0.045, 0.32];
    return { at: between(held, open, talk * 0.8), twist: lerp(-0.1, 0.55, talk), flex: lerp(-0.1, -0.3, talk), fold: lerp(1.05, 0.15, talk), raised: 1 };
  }
  // The banisher speaks with one hand, which rises from where it hangs.
  if (talk > 0.01 && side < 0) {
    const raised = smoothstep(0, 1, talk);
    return { at: between(hanging, [-0.2, chest[1] + 0.06 + beat * 0.05, 0.36], raised), twist: 0.4 * raised, flex: -0.3 * raised, fold: 0, raised };
  }
  return null;
}

function write(rig: Rig, place: Place, joints: Record<Bone, Joint>): void {
  const [c, s, k] = [Math.cos(place.heading), Math.sin(place.heading), place.scale];
  const world = (p: P3): P3 => [place.x + (p[0] * c + p[2] * s) * k, place.y + p[1] * k, place.z + (-p[0] * s + p[2] * c) * k];
  BONES.forEach((bone, i) => {
    const { h, p, r } = joints[bone];
    const origin = world(sub(p, mv(r, h)));
    for (let col = 0; col < 3; col++) {
      const [x, y, z] = [r[col]!, r[3 + col]!, r[6 + col]!];
      rig.bones.set([(x * c + z * s) * k, y * k, (-x * s + z * c) * k, 0], i * 16 + col * 4);
    }
    rig.bones.set([...origin, 1], i * 16 + 12);
  });
  (["L", "R"] as const).forEach((tag, i) => {
    const end = joints[`foot${tag}`].p;
    rig.legs.set([...world(joints[`thigh${tag}`].p), ...world(joints[`shin${tag}`].p), ...world(end)], i * 9);
  });
}
