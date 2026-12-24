import { PATIENT_IDS, type PatientId } from "../../../game/campaign/story";
import { groundY, PATIENT_SPOTS, type PatientSpot, SOLIDS, SPAWN, type Solid } from "./layout";
import { smoothstep } from "./sdf";

/** Walking, bumping into things and the follow camera, as plain arithmetic. */

export const WALK_SPEED = 1.9;
export const HURRY_SPEED = 3.3;
export const HERO_RADIUS = 0.32;
export const TALK_RANGE = 2.6;
/** How near to come to somebody who is only passing. */
export const PASSING_RANGE = 2;
/** Metres that a radian of turning is worth to somebody who chooses whom to speak to. */
const FACING = 0.6;

/** Metres the camera stands to the hero's right, which leaves the street open. */
const SHOULDER = 0.38;

export const STEP = 1 / 60;
const MAX_FRAME = 0.1;
/** Seconds after the last look around in which the camera leaves the steering to the player. */
const STEERING = 1.2;
/** Radians the stick moves before it counts as another push. */
const NEW_PUSH = 0.3;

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
  /** Where the stick pointed when it was last pushed anew. */
  stick: number;
  /** How far `yaw` has turned since then to make room for a patient, which leaves the way of the hero alone. */
  swing: number;
  /** What was left of `swing` when the player took the picture over. His way still leaves it out, until the camera is behind him again. */
  kept: number;
  /** Radians a second by which `swing` grows. */
  turning: number;
  /** Metres the camera stands to the hero's right. */
  aside: number;
  /** The side of him on which the patient is seen: 1 is the right, 0 not decided yet. */
  side: 1 | 0 | -1;
  boom: number;
  time: number;
}

export function createMotion(at: { x: number; z: number; heading: number } = SPAWN): TownMotion {
  return {
    x: at.x, y: groundY(at.x, at.z), z: at.z, heading: at.heading, speed: 0, walked: 0,
    yaw: at.heading, pitch: 0.05, sinceLook: 9, stick: 0, swing: 0, kept: 0, turning: 0, aside: SHOULDER, side: 0, boom: 4.6, time: 0,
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
  const stick = Math.atan2(-controls.right, controls.ahead);
  // Each push of the stick goes by the picture the player sees then; until the next one the hero keeps his way, though the picture turns.
  if (push <= 0.05 || Math.abs(turnTo(m.stick, stick)) > NEW_PUSH) [m.stick, m.swing, m.kept] = [stick, 0, 0];
  if (push > 0.05) {
    const want = m.yaw - m.swing - m.kept + stick;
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
  if (m.sinceLook > STEERING && m.speed > 0.5) {
    const lag = turnTo(m.yaw - m.swing, m.heading);
    if (Math.abs(lag) < 2.4) {
      const share = 1 - Math.exp((-0.693147 * dt) / 0.9);
      m.yaw += lag * share;
      m.kept -= m.kept * share;
    }
    m.pitch = ease(m.pitch, 0.05, 1.2, dt);
  }
}

/** Advances the town by a frame, in short steps so that slow devices walk the same path. */
export function advance(m: TownMotion, controls: Controls, frame: number, solids: readonly Solid[] = SOLIDS): void {
  if (controls.lookYaw || controls.lookPitch) {
    m.yaw += controls.lookYaw;
    m.kept += m.swing;
    m.swing = m.turning = 0;
    m.pitch = Math.max(-0.42, Math.min(0.62, m.pitch + controls.lookPitch));
    m.sinceLook = 0;
  }
  // The last step is as long as what is left, so the walk is even at any refresh rate.
  for (let left = Math.min(MAX_FRAME, frame); left > 1e-6; left -= STEP) stepOnce(m, controls, Math.min(STEP, left), solids);
}

/**
 * Whoever the hero would speak to: a patient within `TALK_RANGE` or somebody passing within
 * `PASSING_RANGE`. The nearest wins, and whoever the hero faces counts as nearer than somebody to the side.
 */
export function nearestPerson<T extends string = never>(
  hero: Pick<TownMotion, "x" | "z" | "heading">, passing: readonly { id: T; x: number; z: number }[] = [],
): PatientId | T | null {
  let best: PatientId | T | null = null;
  let least = Infinity;
  const consider = (id: PatientId | T, at: { x: number; z: number }, range: number): void => {
    const [dx, dz] = [at.x - hero.x, at.z - hero.z];
    const gap = Math.hypot(dx, dz);
    const effort = gap + FACING * Math.abs(turnTo(hero.heading, Math.atan2(dx, dz)));
    if (gap < range && effort < least) [best, least] = [id, effort];
  };
  for (const id of PATIENT_IDS) consider(id, PATIENT_SPOTS[id], TALK_RANGE);
  for (const person of passing) consider(person.id, person, PASSING_RANGE);
  return best;
}

export interface CameraShot {
  eye: [number, number, number];
  at: [number, number, number];
  fov: number;
  /** Moves the whole picture on the screen without turning the camera: shares of half its width to the right and half its height up. */
  shift?: readonly [right: number, up: number];
  /** What is up in the picture, for a camera that looks straight down; the sky otherwise. */
  up?: readonly [number, number, number];
  /** During a talk the light is on the speaker's face; `amount` says how far it has moved there, 0 to 1. */
  lit?: { at: [number, number, number]; amount: number };
}

/** The picture on the way from one shot to another: camera and light move as one. */
export function betweenShots(from: CameraShot, to: CameraShot, k: number): CameraShot {
  const mix = (a: readonly number[], b: readonly number[]): [number, number, number] =>
    [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * k) as [number, number, number];
  const [left, came] = [from.lit ?? to.lit, to.lit ?? from.lit];
  const [was, will] = [from.shift ?? [0, 0], to.shift ?? [0, 0]];
  return {
    eye: mix(from.eye, to.eye), at: mix(from.at, to.at), fov: from.fov + (to.fov - from.fov) * k,
    ...((from.shift || to.shift) && { shift: [was[0] + (will[0] - was[0]) * k, was[1] + (will[1] - was[1]) * k] as const }),
    ...(left && came && { lit: { at: mix(left.at, came.at), amount: (from.lit?.amount ?? 0) * (1 - k) + (to.lit?.amount ?? 0) * k } }),
  };
}

const BOOM = 4.7;
/** How much higher than the hero's shoulders the camera stands, in metres. */
const LIFT = 0.28;
/** Metres the camera keeps from everything solid, and those it needs at least. */
const CAMERA_GAP = 0.28;
const WALL_GAP = 0.12;

/** How far a ray can travel, 0..1, before it meets a solid. */
export function clearance(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  solids: readonly Solid[] = SOLIDS,
  gap = CAMERA_GAP,
): number {
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
  let best = 1;
  for (const solid of solids) {
    if (solid.see) continue;
    const hw = (solid.kind === "box" ? solid.hw : solid.r) + gap;
    const hd = (solid.kind === "box" ? solid.hd : solid.r) + gap;
    let near = 0;
    let far = 1;
    for (const [o, v, lo, hi] of [
      [from[0], d[0], solid.x - hw, solid.x + hw],
      [from[1], d[1], -1, solid.h + gap],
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

/** Where the camera begins to make room for a patient, in metres from them. By `TALK_RANGE` it is done. */
const MAKE_ROOM = 4.6;
/** Metres the camera steps aside for a patient, and the share of its distance that keeps the hero on a narrow screen. */
const ASIDE = 1;
const ON_SCREEN = 0.215;
/** Radians a second the picture turns for a patient at most, how fast it gets there and stops again, and the seconds by which it is early for whoever hurries. */
const TURN = 2.6;
const SPEED_UP = 35;
const EARLY = 0.12;
/** A patient changes sides once that saves so many radians of turning. */
const CHANGE_SIDES = 1;
/** Half as wide as a head, with a little air around it. */
const HEAD = 0.17;

/** Half as wide as the banisher, `y` metres above his soles: narrow at the hat, wide at the elbows. */
const coatAt = (y: number): number => Math.max(0.2, Math.min(0.36, 0.2 + (1.55 - y) * 0.45));

/** Keeps the patient the hero comes up to beside him: the camera steps aside, and close by the picture turns a little too. */
function makeRoom(m: TownMotion, dt: number, spots: Record<PatientId, PatientSpot>, reach: (aside: number) => number): void {
  const away = ({ x, z }: { x: number; z: number }): number => Math.hypot(x - m.x, z - m.z);
  const spot = away(spots.mariam) < away(spots.kamal) ? spots.mariam : spots.kamal;
  // Whoever sits leans back a little.
  const back = spot.seated ? 0.07 : 0;
  const head = { x: spot.x - Math.sin(spot.heading) * back, z: spot.z - Math.cos(spot.heading) * back };
  const chin = groundY(spot.x, spot.z) + spot.headY - 0.17;
  const way = m.yaw - m.swing;
  const left = turnTo(way, Math.atan2(head.x - m.x, head.z - m.z));
  const near = 1 - smoothstep(TALK_RANGE + 0.1, MAKE_ROOM, away(head));
  const ahead = 1 - smoothstep(1, 1.9, Math.abs(left));
  // Their bodies keep them this far apart at least.
  const gap = Math.max(0.66, away(head) - EARLY * m.speed);
  // Any nearer and the hero is left out of the picture.
  const boom = Math.max(0.8, m.boom);
  const eye = m.y + 1.5 + (Math.sin(m.pitch) + LIFT / BOOM) * boom;
  const coat = coatAt(eye + ((chin - eye) * boom) / (boom + gap) - m.y);
  /** How far the picture has to turn until the coat no longer hides the head, with the camera so far to the hero's right. */
  const turn = (side: number, aside: number): number => {
    const slope = (coat - side * reach(aside)) / boom;
    return Math.atan(slope) + Math.asin(Math.min(1, (coat + HEAD) / (gap * Math.hypot(1, slope)))) + side * left;
  };
  const room = Math.max(SHOULDER, Math.min(ASIDE, m.boom * ON_SCREEN));
  // A new walk has nothing to ease from. Two frames may come at the same moment.
  const pace = m.side === 0 ? 9 : Math.max(dt, 0.001);
  if (m.side === 0) m.side = left > 0 ? -1 : 1;
  else if (m.sinceLook > STEERING && turn(-m.side, -m.side * room) + CHANGE_SIDES * near < turn(m.side, m.side * room)) m.side = m.side === 1 ? -1 : 1;
  m.aside = ease(m.aside, SHOULDER + near * ahead * (m.side * room - SHOULDER), 0.2, pace);
  const needed = m.side * ahead * smoothstep(0.1, 0.6, m.boom) * near * near * Math.max(0, turn(m.side, m.aside));
  const most = TURN * smoothstep(STEERING, STEERING + 1, m.sinceLook);
  const late = needed - m.swing;
  // No faster than it can still stop in time.
  const rate = Math.abs(needed) > Math.abs(m.swing)
    ? Math.sign(late) * Math.min(most, Math.abs(late) / pace, Math.sqrt(2 * SPEED_UP * Math.abs(late)))
    : (ease(m.swing, needed, 0.4, pace) - m.swing) / pace;
  m.turning += Math.max(-SPEED_UP * pace, Math.min(SPEED_UP * pace, rate - m.turning));
  m.swing += m.turning * pace;
  m.yaw = way + m.swing;
}

/** Third-person camera behind the hero's right shoulder, or beside him when he comes up to a patient. */
export function followShot(m: TownMotion, dt: number, spots: Record<PatientId, PatientSpot> = PATIENT_SPOTS): CameraShot {
  const head = [m.x, m.y + 1.5, m.z] as const;
  /** A wall beside the hero takes the room to that side back. */
  const reach = (aside: number): number =>
    aside * clearance(head, [m.x - (Math.cos(m.yaw) * aside) / 0.9, head[1], m.z + (Math.sin(m.yaw) * aside) / 0.9]);
  makeRoom(m, dt, spots, reach);
  const fx = Math.sin(m.yaw);
  const fz = Math.cos(m.yaw);
  const cp = Math.cos(m.pitch);
  const aside = reach(m.aside);
  const pivot: [number, number, number] = [m.x - fz * aside, head[1], m.z + fx * aside];
  const behind = (yaw: number): [number, number, number] =>
    [pivot[0] - Math.sin(yaw) * cp * BOOM, pivot[1] + Math.sin(m.pitch) * BOOM + LIFT, pivot[2] - Math.cos(yaw) * cp * BOOM];
  const want = behind(m.yaw);
  // It comes closer before it has turned as far as a wall, and is never late for one.
  const length = Math.max(0.1, Math.min(clearance(pivot, want), clearance(pivot, behind(m.yaw + m.swing))) * BOOM);
  const most = Math.max(0.1, clearance(pivot, want, SOLIDS, WALL_GAP) * BOOM);
  m.boom = Math.min(most, ease(m.boom, length, length < m.boom ? 0.12 : 0.3, dt));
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

/** Two people talking: where each of them stands, and from which side the camera looks at them. */
export interface Meeting {
  x: number;
  z: number;
  /** How high the other person's eyes are. */
  headY: number;
  /** Where the banisher stands. */
  stand: { x: number; z: number };
  /** Looking at them: metres to their face, and radians to the side of the banisher's own eyes. */
  reach: number;
  turn: number;
  /** Looking past them at the banisher: metres to their right. */
  aside: number;
}

const FRAMING: Record<PatientId, Pick<Meeting, "reach" | "turn" | "aside">> = {
  mariam: { reach: 1.25, turn: 0.14, aside: -0.5 },
  kamal: { reach: 1.32, turn: 0.36, aside: 0.55 },
};
export const meetingWith = (patient: PatientId, spot: PatientSpot = PATIENT_SPOTS[patient]): Meeting => ({ ...spot, ...FRAMING[patient] });

/** Over the other person's shoulder to the banisher's face, for his own lines. */
export function answerShot(meeting: Meeting): CameraShot {
  const { x, z } = meeting.stand;
  const reach = Math.hypot(meeting.x - x, meeting.z - z);
  const to = { x: (meeting.x - x) / reach, z: (meeting.z - z) / reach };
  const y = groundY(x, z) + 1.62;
  return { eye: [x + to.x * 1.3 + to.z * meeting.aside, y + 0.02, z + to.z * 1.3 - to.x * meeting.aside], at: [x, y - 0.26, z], fov: 42, lit: { at: [x, y, z], amount: 1 } };
}

/** Whether the talk panel stands beside the picture instead of below it: a phone held sideways, as in `campaign.css`. */
export const isPanelBeside = ({ w, h }: { w: number; h: number }): boolean => h <= 480 && w > h;

/** Puts a face where the talk panel, with all its answers, leaves room for it. */
export function clearOfPanel(shot: CameraShot, screen: { w: number; h: number }): CameraShot {
  if (isPanelBeside(screen)) return { ...shot, shift: [-0.57, -0.12] };
  return screen.h > screen.w ? { ...shot, shift: [0, 0.15] } : shot;
}

/** From beside the banisher to the other person's face, so that they look just past us. */
export function talkShot(meeting: Meeting): CameraShot {
  const angle = Math.atan2(meeting.stand.x - meeting.x, meeting.stand.z - meeting.z) + meeting.turn;
  const y = groundY(meeting.x, meeting.z) + meeting.headY;
  return {
    eye: [meeting.x + Math.sin(angle) * meeting.reach, y + 0.06, meeting.z + Math.cos(angle) * meeting.reach],
    // Looking a little low lifts the face above the conversation panel.
    at: [meeting.x, y - 0.24, meeting.z],
    fov: 42,
    lit: { at: [meeting.x, y, meeting.z], amount: 1 },
  };
}

/** Somebody the banisher stops in the street. `faces` is set for whoever stays seated. */
export interface Stranger extends Pick<Meeting, "x" | "z" | "headY"> {
  faces?: number;
  /** The arm that should stay out of the picture, 1 for the left. */
  busy: 1 | -1;
}

const ARMS_LENGTH = 1.4;
/** Half as wide as a person, in metres. */
const SHOULDERS = 0.32;
/** Ways to stand in front of somebody, from where the banisher already is to the other side of them. */
const ROUND_THEM = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.5, -1.5, 2.2, -2.2, Math.PI] as const;

/** Whether a post stands before somebody's face or shoulders. The walking camera looks past posts; a close-up cannot. */
export function isBehindPost(eye: readonly number[], person: { x: number; z: number }, solids: readonly Solid[] = SOLIDS): boolean {
  const [dx, dz] = [person.x - eye[0]!, person.z - eye[2]!];
  const far = Math.hypot(dx, dz) || 1;
  return solids.some((solid) => {
    if (solid.kind !== "post" || solid.h < 1.4) return false;
    const [x, z] = [solid.x - eye[0]!, solid.z - eye[2]!];
    const ahead = (x * dx + z * dz) / far;
    const aside = Math.abs(x * dz - z * dx) / far;
    return ahead > 0 && ahead < far && aside < SHOULDERS * (ahead / far) + solid.r;
  });
}

/** Finds room for a talk in the street: a free spot in front of them and a clear view of both faces. */
export function meetInStreet(person: Stranger, hero: { x: number; z: number }, solids: readonly Solid[] = SOLIDS): Meeting {
  const from = Math.atan2(hero.x - person.x, hero.z - person.z);
  const ahead = person.faces === undefined ? from : person.faces + Math.max(-0.6, Math.min(0.6, turnTo(person.faces, from)));
  const { x, z, headY } = person;
  const face: [number, number, number] = [x, groundY(x, z) + headY, z];
  const meeting = (angle: number, side: number): Meeting =>
    ({ x, z, headY, stand: { x: x + Math.sin(angle) * ARMS_LENGTH, z: z + Math.cos(angle) * ARMS_LENGTH }, reach: 1.3, turn: 0.32 * side, aside: 0.52 * side });
  // A post at somebody's shoulder is worth a few steps to the side, but not a walk around them.
  for (const [strict, angle] of [...ROUND_THEM.filter((angle) => Math.abs(angle) < 1.1).map((angle) => [true, angle] as const), ...ROUND_THEM.map((angle) => [false, angle] as const)]) {
    if (person.faces !== undefined && Math.abs(angle) > 0.7) continue;
    for (const side of [person.busy, -person.busy]) {
      const found = meeting(ahead + angle, side);
      const { stand } = found;
      const free = pushOut(stand.x, stand.z, HERO_RADIUS, solids);
      if (Math.hypot(free.x - stand.x, free.z - stand.z) > 0.02) break;
      if (strict && (isBehindPost(talkShot(found).eye, person, solids) || isBehindPost(answerShot(found).eye, stand, solids))) continue;
      const banisher: [number, number, number] = [stand.x, groundY(stand.x, stand.z) + 1.6, stand.z];
      if (clearance(face, talkShot(found).eye, solids) === 1 && clearance(banisher, answerShot(found).eye, solids) === 1) return found;
    }
  }
  return meeting(ahead, person.busy);
}

/** Steps back, past the banisher, to show what a healing changed: Mariam on her stool, or Kamal's chair at the next table. */
export function settledShot(patient: PatientId, screen: { w: number; h: number }): CameraShot {
  const [beside, tall] = [isPanelBeside(screen), screen.h > screen.w];
  if (patient === "mariam") return { eye: [19.9, 1.5, -2.35], at: [18.6, tall ? 0.3 : 0.38, -5.28], fov: 42, ...(beside && { shift: [-0.57, 0] as const }) };
  // Past the front of the next table, where the chair has its back to the street and the awning's post stands between it and Kamal.
  // A narrow picture has room for both only from across the street.
  if (beside) return { eye: [-16.5, 1.9, -5.5], at: [-15.42, 0.7, 3.6], fov: 30, shift: [-0.57, 0] };
  return tall ? { eye: [-16.5, 1.9, -5.5], at: [-15.42, -0.1, 3.6], fov: 40 } : { eye: [-17.6, 1.7, 0.4], at: [-15.7, 0.4, 3.8], fov: 38 };
}
