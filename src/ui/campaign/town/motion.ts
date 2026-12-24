import { PATIENT_IDS, type PatientId } from "../../../game/campaign/story";
import { groundY, PATIENT_SPOTS, type PatientSpot, SOLIDS, SPAWN, type Solid } from "./layout";

/** Walking, bumping into things and the follow camera, as plain arithmetic. */

export const WALK_SPEED = 1.9;
export const HURRY_SPEED = 3.3;
const HERO_RADIUS = 0.32;
export const TALK_RANGE = 2.6;

export const STEP = 1 / 60;
const MAX_FRAME = 0.1;

export interface Controls {
  /** Camera-relative stick, each -1..1; ahead is positive. */
  ahead: number;
  right: number;
  hurry: boolean;
  /** Look change since the last frame, in radians. */
  lookYaw: number;
  lookPitch: number;
}

export interface TownMotion {
  x: number;
  y: number;
  z: number;
  /** Radians from south (+z) towards east (+x). */
  heading: number;
  speed: number;
  /** Metres walked, which drives the legs. */
  walked: number;
  yaw: number;
  pitch: number;
  /** Seconds since the player last turned the camera. */
  sinceLook: number;
  boom: number;
  time: number;
}

export function createMotion(at: { x: number; z: number; heading: number } = SPAWN): TownMotion {
  return {
    x: at.x, y: groundY(at.x, at.z), z: at.z, heading: at.heading, speed: 0, walked: 0,
    yaw: at.heading, pitch: 0.05, sinceLook: 9, boom: 4.6, time: 0,
  };
}

/** Frame-rate independent smoothing: half the gap closes every `half` seconds. */
export const ease = (from: number, to: number, half: number, dt: number): number =>
  to + (from - to) * Math.exp((-0.693147 * dt) / half);

export const turnTo = (from: number, to: number): number => {
  const gap = (to - from) % (Math.PI * 2);
  return gap > Math.PI ? gap - Math.PI * 2 : gap < -Math.PI ? gap + Math.PI * 2 : gap;
};

/** Pushes a circle out of every solid it overlaps; two passes settle corners. */
export function pushOut(x: number, z: number, r: number, solids: readonly Solid[] = SOLIDS): { x: number; z: number } {
  let px = x;
  let pz = z;
  for (let pass = 0; pass < 2; pass++) {
    for (const solid of solids) {
      const dx = px - solid.x;
      const dz = pz - solid.z;
      if (solid.kind === "post") {
        const reach = r + solid.r;
        const gap = Math.hypot(dx, dz);
        if (gap >= reach) continue;
        const k = gap > 1e-6 ? reach / gap : 0;
        px = solid.x + (gap > 1e-6 ? dx * k : reach);
        pz = solid.z + dz * k;
        continue;
      }
      const cx = Math.max(-solid.hw, Math.min(solid.hw, dx));
      const cz = Math.max(-solid.hd, Math.min(solid.hd, dz));
      const ox = dx - cx;
      const oz = dz - cz;
      const gap = Math.hypot(ox, oz);
      if (gap >= r) continue;
      if (gap > 1e-6) {
        px = solid.x + cx + (ox / gap) * r;
        pz = solid.z + cz + (oz / gap) * r;
      } else if (solid.hw - Math.abs(dx) < solid.hd - Math.abs(dz)) {
        px = solid.x + Math.sign(dx || 1) * (solid.hw + r);
      } else {
        pz = solid.z + Math.sign(dz || 1) * (solid.hd + r);
      }
    }
  }
  return { x: px, z: pz };
}

function stepOnce(m: TownMotion, controls: Controls, dt: number, solids: readonly Solid[]): void {
  m.time += dt;
  const push = Math.min(1, Math.hypot(controls.ahead, controls.right));
  const top = controls.hurry ? HURRY_SPEED : WALK_SPEED;
  m.speed = ease(m.speed, push * top, push * top > m.speed ? 0.09 : 0.07, dt);
  if (m.speed < 0.02 && push === 0) m.speed = 0;
  if (push > 0.05) {
    const want = m.yaw + Math.atan2(-controls.right, controls.ahead);
    m.heading += turnTo(m.heading, want) * (1 - Math.exp((-0.693147 * dt) / 0.075));
  }
  if (m.speed > 0) {
    const from = { x: m.x, z: m.z };
    const next = pushOut(m.x + Math.sin(m.heading) * m.speed * dt, m.z + Math.cos(m.heading) * m.speed * dt, HERO_RADIUS, solids);
    m.x = next.x;
    m.z = next.z;
    const moved = Math.hypot(m.x - from.x, m.z - from.z);
    m.walked += moved;
    // A wall slows the legs as well as the body.
    m.speed = Math.min(m.speed, Math.max(moved / dt, 0));
  }
  m.y = ease(m.y, groundY(m.x, m.z), 0.05, dt);
  // The camera drifts back behind a walking hero once the player stops steering it.
  m.sinceLook += dt;
  if (m.sinceLook > 1.2 && m.speed > 0.5) {
    const lag = turnTo(m.yaw, m.heading);
    if (Math.abs(lag) < 2.4) m.yaw += lag * (1 - Math.exp((-0.693147 * dt) / 0.9));
    m.pitch = ease(m.pitch, 0.05, 1.2, dt);
  }
}

/** Advances the town by a frame, in short steps so that slow devices walk the same path. */
export function advance(m: TownMotion, controls: Controls, frame: number, solids: readonly Solid[] = SOLIDS): void {
  if (controls.lookYaw || controls.lookPitch) {
    m.yaw += controls.lookYaw;
    m.pitch = Math.max(-0.42, Math.min(0.62, m.pitch + controls.lookPitch));
    m.sinceLook = 0;
  }
  // The last step is as long as what is left, so the walk is even at any refresh rate.
  for (let left = Math.min(MAX_FRAME, frame); left > 1e-6; left -= STEP) stepOnce(m, controls, Math.min(STEP, left), solids);
}

export function nearestPatient(m: Pick<TownMotion, "x" | "z">): PatientId | null {
  let best: PatientId | null = null;
  let range = TALK_RANGE;
  for (const id of PATIENT_IDS) {
    const spot = PATIENT_SPOTS[id];
    const gap = Math.hypot(m.x - spot.x, m.z - spot.z);
    if (gap < range) {
      range = gap;
      best = id;
    }
  }
  return best;
}

export interface CameraShot {
  eye: [number, number, number];
  at: [number, number, number];
  fov: number;
}

const BOOM = 4.7;
const CAMERA_GAP = 0.28;

/** How far a ray can travel, 0..1, before it meets a solid. */
export function clearance(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  solids: readonly Solid[] = SOLIDS,
): number {
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
  let best = 1;
  for (const solid of solids) {
    if (solid.see) continue;
    const hw = (solid.kind === "box" ? solid.hw : solid.r) + CAMERA_GAP;
    const hd = (solid.kind === "box" ? solid.hd : solid.r) + CAMERA_GAP;
    let near = 0;
    let far = 1;
    for (const [o, v, lo, hi] of [
      [from[0], d[0], solid.x - hw, solid.x + hw],
      [from[1], d[1], -1, solid.h + CAMERA_GAP],
      [from[2], d[2], solid.z - hd, solid.z + hd],
    ] as const) {
      if (Math.abs(v) < 1e-9) {
        if (o < lo || o > hi) far = -1;
        continue;
      }
      const a = (lo - o) / v;
      const b = (hi - o) / v;
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    if (near <= far && near < best) best = near;
  }
  return best;
}

/** Third-person camera behind the hero's right shoulder. */
export function followShot(m: TownMotion, dt: number): CameraShot {
  const fx = Math.sin(m.yaw);
  const fz = Math.cos(m.yaw);
  const cp = Math.cos(m.pitch);
  const head = [m.x, m.y + 1.5, m.z] as const;
  // The hero stands a little left of centre, which leaves the street open; a wall beside the hero takes that room back.
  const aside = 0.42 * 0.9 * clearance(head, [m.x - fz * 0.42, head[1], m.z + fx * 0.42]);
  const pivot: [number, number, number] = [m.x - fz * aside, head[1], m.z + fx * aside];
  const want = [pivot[0] - fx * cp * BOOM, pivot[1] + Math.sin(m.pitch) * BOOM + 0.28, pivot[2] - fz * cp * BOOM] as const;
  const length = Math.max(0.1, clearance(pivot, want) * BOOM);
  m.boom = length < m.boom ? ease(m.boom, length, 0.035, dt) : ease(m.boom, length, 0.3, dt);
  const k = m.boom / BOOM;
  const eye: [number, number, number] = [
    pivot[0] + (want[0] - pivot[0]) * k,
    Math.max(0.35, pivot[1] + (want[1] - pivot[1]) * k),
    pivot[2] + (want[2] - pivot[2]) * k,
  ];
  return { eye, at: [pivot[0] + fx * 3, pivot[1] - Math.sin(m.pitch) * 3 + 0.12, pivot[2] + fz * 3], fov: 55 };
}

/** Nod that brings eyes `gap` metres away and `below` this much lower into view; the eyes do the other half. */
export const nodTo = (gap: number, below: number): number => Math.atan2(below, Math.max(0.6, gap)) * 0.5;

/** The banisher's chin sinks as he falls asleep, 0..1, and comes up again as he wakes. */
export const chinDrop = (fall: number): number => 0.35 * fall * fall * (3 - 2 * fall);

/** Over the patient's shoulder to the banisher's face, for his own lines. */
export function answerShot(patient: PatientId, spot: PatientSpot = PATIENT_SPOTS[patient]): CameraShot {
  const { x, z } = spot.stand;
  const reach = Math.hypot(spot.x - x, spot.z - z);
  const to = { x: (spot.x - x) / reach, z: (spot.z - z) / reach };
  const side = patient === "mariam" ? -0.5 : 0.55;
  const y = groundY(x, z) + 1.62;
  return { eye: [x + to.x * 1.3 + to.z * side, y + 0.02, z + to.z * 1.3 - to.x * side], at: [x, y - 0.26, z], fov: 42 };
}

/** Steps back, past the banisher, to show what a healing changed: Mariam on her stool, or Kamal's chair at the next table. */
export function settledShot(patient: PatientId, aspect: number): CameraShot {
  const tall = aspect < 1;
  if (patient === "mariam") return { eye: [19.9, 1.5, -2.35], at: [18.6, tall ? 0.3 : 0.38, -5.28], fov: 42 };
  // A narrow screen has to look from across the street to see both tables.
  return { eye: tall ? [-15.6, 1.8, -5.2] : [-15.5, 1.5, -0.5], at: [-15.4, tall ? 0 : 0.3, 3.9], fov: 42 };
}

/** From beside the banisher to the patient's face. */
export function talkShot(patient: PatientId, spot: PatientSpot = PATIENT_SPOTS[patient]): CameraShot {
  // A little to the side of the banisher's own eyes, so the patient looks just past us.
  const angle = Math.atan2(spot.stand.x - spot.x, spot.stand.z - spot.z) + (patient === "mariam" ? 0.14 : 0.36);
  const reach = patient === "mariam" ? 1.25 : 1.32;
  const y = groundY(spot.x, spot.z) + spot.headY;
  return {
    eye: [spot.x + Math.sin(angle) * reach, y + 0.06, spot.z + Math.cos(angle) * reach],
    // Looking a little low lifts the face above the conversation panel.
    at: [spot.x, y - 0.24, spot.z],
    fov: 42,
  };
}
