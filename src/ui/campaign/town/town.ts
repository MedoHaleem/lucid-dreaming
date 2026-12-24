import type { PatientId } from "../../../game/campaign/story";
import { building, dish, lantern, laundry } from "./buildings";
import { details } from "./details";
import { BOXES, bush, C, CLOTHS, type FarLights, type Sign, type TownScene } from "./kit";
import {
  BUILDINGS, CRATES, groundY, KAMAL_CHAIR, KERB, type Lamp, lampFoot, LAMPS, LOT_WALL, MOSQUE, type Palm, PALMS, PLANTERS, PROPS, RIVER_X,
  ROADS, SCHOOL_WALL, type Seat, seatAt, SHISHAS, spareChair, STOOL, STRINGS, TABLES, TREE,
} from "./layout";
import {
  blend, FINE_STROKES, hex, LONG_STROKES, PaintMesh, random, sagging, scale, Skin, type Look, type Vec3,
} from "./mesh";
import { blob, both, join, limb, merge, mould } from "./sdf";
import { car, microbus, tuktuk, wheel } from "./vehicles";

/** Puts every still thing of the town in its place. */

export function buildTown(): TownScene {
  const mesh = new PaintMesh();
  const scene: TownScene = { mesh, far: { groups: [], last: { z: 0, y: 0 } }, loose: [], signs: [], halos: [], pillars: [], houses: [] };
  ground(mesh);
  scene.far = river(mesh);
  for (const b of BUILDINGS) building(scene, b);
  backdrop(mesh);
  walls(scene);
  mosque(scene);
  for (const lamp of LAMPS) {
    if (lamp.post === "street") streetLamp(mesh, lamp);
    if (lamp.post === "corniche") cornicheLamp(mesh, lamp.x, lamp.z, lamp.y);
    if (lamp.halo > 0) scene.halos.push({ at: [lamp.x, lamp.y, lamp.z], size: lamp.halo, color: hex(lamp.color) });
  }
  strings(scene);
  for (const palm of PALMS) palmTree(mesh, palm);
  cats(mesh);
  squareTree(mesh);
  ahwa(scene);
  furniture(scene);
  // Last, so that nothing else in town changes its strokes.
  chair(loose(scene, "kamal", true), spareChair(true));
  stool(loose(scene, "mariam", true), STOOL);
  for (const house of scene.houses) details(scene, house);
  return scene;
}

/** A piece for things that are only there before (or, with `settled`, after) this patient is healed. */
function loose(scene: TownScene, patient: PatientId, settled: boolean): PaintMesh {
  const mesh = scene.mesh.apart();
  scene.loose.push({ patient, settled, mesh });
  return mesh;
}

function ground(mesh: PaintMesh): void {
  const paving: Look = { color: hex("#81758c"), skin: Skin.paving, id: mesh.freshId() };
  const street: Look = { color: hex("#55587a"), skin: Skin.road, id: mesh.freshId() };
  const flat = (x0: number, x1: number, z0: number, z1: number, y: number, look: Look): void =>
    mesh.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], look, [0, 1, 0]);
  for (const [x0, x1, z0, z1] of ROADS) flat(x0, x1, z0, z1, 0, street);
  flat(-32, 2, -6.2, -4, KERB, paving);
  flat(6, 23, -6.2, -4, KERB, paving);
  flat(-32, 23, 4, 6.2, KERB, paving);
  flat(RIVER_X, -32, -40, 40, KERB, paving);
  flat(23, 42.5, -10.5, 10.5, KERB, paving);
  // Ground behind walls, so gaps never show the void.
  const yard: Look = { color: hex("#54466a"), skin: Skin.road, id: mesh.freshId() };
  flat(-23.4, -11.6, -15, -6.2, KERB, yard);
  flat(7.6, 14.4, 6.2, 16, KERB, yard);
  flat(RIVER_X, 90, -110, -31, -0.02, yard);
  flat(RIVER_X, 90, 15, 110, -0.02, yard);
  flat(RIVER_X, 90, -31, 15, -0.03, yard);
  const kerb: Look = { color: hex("#8f86a8"), skin: Skin.stone };
  const edge = (x0: number, x1: number, z: number, face: 1 | -1): void =>
    mesh.box((x0 + x1) / 2, 0, z + face * 0.09, x1 - x0, KERB + 0.015, 0.18, kerb);
  edge(-32, 2, -4, -1);
  edge(6, 23, -4, -1);
  edge(-32, 23, 4, 1);
  // Kerbs across the ends of the street and along the mouth of the lane.
  for (const [x, z, long] of [[-32.09, 0, 8], [23.09, 0, 8], [1.91, -5.19, 2.02], [6.09, -5.19, 2.02]] as const) mesh.box(x, 0, z, 0.18, KERB + 0.015, long, kerb);
  // Lane markings wear thin in the middle of the road.
  const line: Look = { color: hex("#a99fb8"), id: mesh.freshId() };
  for (let x = -29; x < 21; x += 4.2) flat(x, x + 1.6, -0.07, 0.07, 0.012, line);
  // Manhole covers and a patch or two, for the eye to land on.
  for (const [x, z] of [[-24.4, 1.4], [-2.6, -1.6], [12.4, 1.9]] as const) {
    mesh.lathe(x, 0.004, z, [[0.36, 0], [0.36, 0.012], [0, 0.014]], { color: hex("#34375c"), skin: Skin.stone }, 14);
  }
}

function river(mesh: PaintMesh): FarLights {
  const water: Look = { color: hex("#16406f"), skin: Skin.water, map: LONG_STROKES, id: mesh.freshId() };
  mesh.quad([-260, -1.7, 220], [RIVER_X - 0.6, -1.7, 220], [RIVER_X - 0.6, -1.7, -220], [-260, -1.7, -220], water, [0, 1, 0]);
  const stone: Look = { color: hex("#77719a"), skin: Skin.stone, id: mesh.freshId() };
  mesh.quad([RIVER_X - 0.6, -1.7, -60], [RIVER_X - 0.6, -1.7, 60], [RIVER_X - 0.6, 0.2, 60], [RIVER_X - 0.6, 0.2, -60], stone, [-1, 0, 0]);
  mesh.box(RIVER_X - 0.3, -0.2, 0, 0.62, 0.52, 80, stone);
  // Capped stone piers with iron rails between them, on a course of worn blocks.
  const iron: Look = { color: hex("#4d6f8f"), map: FINE_STROKES, id: mesh.freshId() };
  const at = RIVER_X - 0.3;
  const pier = hex("#8b86ab");
  for (let z = -27; z <= 27; z += 2.7) {
    mesh.box(at, KERB, z, 0.5, 0.96, 0.5, { color: pier, skin: Skin.stone });
    mesh.box(at, KERB, z, 0.6, 0.24, 0.6, { color: scale(pier, 0.86), skin: Skin.stone });
    mesh.box(at, KERB + 0.96, z, 0.62, 0.12, 0.62, { color: scale(pier, 1.16), skin: Skin.stone });
    if (z > 26) continue;
    for (let i = 0; i < 3; i++) mesh.box(at, KERB, z + 0.25 + (i + 0.5) * 0.733, 0.4, 0.27, 0.71, { color: scale(pier, 0.82 + ((i * 7 + Math.round(z * 10)) % 5) * 0.06), skin: Skin.stone });
    for (const y of [0.52, 0.8, 1.06]) mesh.bar([at, y, z + 0.25], [at, y, z + 2.45], y > 1 ? 0.045 : 0.022, iron, 5);
    for (let i = 1; i < 6; i++) mesh.bar([at, 0.4, z + 0.25 + i * 0.367], [at, 1.06, z + 0.25 + i * 0.367], 0.018, iron, 4);
  }
  landing(mesh, stone);
  const far = farBank(mesh);
  felucca(mesh, -64, 17, 0.5);
  felucca(mesh, -88, -26, -0.35);
  felucca(mesh, -126, 34, 0.9);
  felucca(mesh, -134, -6, 0.4);
  return far;
}

/** Stone steps down to the water, and two rowing boats tied up beside them. */
function landing(mesh: PaintMesh, stone: Look): void {
  for (let i = 0; i < 7; i++) mesh.box(RIVER_X - 1.1, -1.75, 9 + i * 0.42, 1.1, 1.75 - i * 0.24, 0.42, { ...stone, id: mesh.freshId() });
  mesh.box(RIVER_X - 1.6, -1.75, 13.4, 2.1, 0.32, 3, { ...stone, id: mesh.freshId() });
  for (const [z, color] of [[17.4, "#4f8f86"], [-14, "#a4493a"]] as const) {
    const x = RIVER_X - 1.75;
    const paint: Look = { color: hex(color), id: mesh.freshId() };
    const within: Look = { color: hex("#4a3a4c"), id: mesh.freshId() };
    const ribs = [[-1.7, 0.05, 0.62], [-1.1, 0.46, 0.45], [0, 0.62, 0.38], [1.1, 0.46, 0.45], [1.7, 0.05, 0.62]] as const;
    for (let i = 0; i < 4; i++) {
      const [z0, w0, h0] = ribs[i]!;
      const [z1, w1, h1] = ribs[i + 1]!;
      for (const s of [-1, 1]) mesh.twoSided([x + s * w0, h0 - 1.7, z + z0], [x + s * w0 * 0.5, -1.72, z + z0], [x + s * w1 * 0.5, -1.72, z + z1], [x + s * w1, h1 - 1.7, z + z1], paint);
      mesh.quad([x - w0, h0 - 1.86, z + z0], [x - w1, h1 - 1.86, z + z1], [x + w1, h1 - 1.86, z + z1], [x + w0, h0 - 1.86, z + z0], within, [0, 1, 0]);
    }
    for (const dz of [-0.6, 0.5]) mesh.box(x, -1.4, z + dz, 0.96, 0.05, 0.26, { color: C.wood, map: FINE_STROKES }, "");
  }
}

/** Lit windows go out in so many groups; the lamps on the shore are one more. */
const BEDTIMES = 9;
/** Seen past the banisher at the wall, clear of the sails. */
const LAST_WINDOW = { z: -24, y: 16 };

function farBank(mesh: PaintMesh): FarLights {
  const next = random(77);
  const windows: { z: number; y: number; draw(on: PaintMesh): void }[] = [];
  const bank: Look = { color: hex("#1d2f5c"), skin: Skin.foliage };
  mesh.box(-215, -1.7, 0, 30, 2.6, 440, bank);
  const lit: Look = { color: C.lit, glow: 1, id: 251 };
  const cold: Look = { color: C.cool, glow: 0.8, id: 252 };
  const unlit: Look = { color: scale(C.glass, 0.8), id: 253 };
  for (let z = -210; z < 210; ) {
    const w = 8 + next() * 13;
    const h = 12 + next() * next() * 46;
    const x = -203 - next() * 9;
    const tone = blend(hex("#2c3d78"), hex("#4a4c86"), next());
    const front = x + 7;
    mesh.box(x, 0, z + w / 2, 14, h, w * 0.94, { color: tone, skin: Skin.plaster });
    if (next() > 0.4) mesh.box(x, h, z + w * (0.3 + next() * 0.4), 6, 2.4, w * 0.3, { color: scale(tone, 0.85) });
    // Rows of windows, some of them still awake.
    const columns = Math.floor((w * 0.94) / 2.1);
    for (let y = 2.4; y < h - 1.6; y += 3) for (let i = 0; i < columns; i++) {
      const at = z + w * 0.5 + (i - (columns - 1) / 2) * 2.1;
      const pick = next();
      const pane = (on: PaintMesh, look: Look): void =>
        on.quad([front + 0.06, y, at + 0.6], [front + 0.06, y, at - 0.6], [front + 0.06, y + 1.6, at - 0.6], [front + 0.06, y + 1.6, at + 0.6], look, [1, 0, 0]);
      if (pick < 0.36) windows.push({ z: at, y: y + 0.8, draw: (on) => pane(on, pick < 0.3 ? lit : cold) });
      else pane(mesh, unlit);
    }
    z += w + next() * 3.5;
  }
  const shore = mesh.apart();
  for (let z = -200; z < 200; z += 14) shore.box(-198, 3, z, 0.6, 0.9, 0.9, { color: C.litWarm, glow: 2.4 });
  // A low arched bridge downstream.
  const deck: Look = { color: hex("#33457f"), skin: Skin.stone };
  mesh.box(-120, 5, -104, 170, 1.5, 7, deck);
  for (let x = -190; x < -44; x += 21) mesh.box(x, -1.7, -104, 3.4, 7, 6, deck);
  for (let x = -198; x < -42; x += 10.5) mesh.box(x, 9.6, -100.6, 0.7, 0.8, 0.7, { color: C.lit, glow: 2.4 });
  const away = ({ z, y }: { z: number; y: number }): number => Math.hypot(z - LAST_WINDOW.z, y - LAST_WINDOW.y);
  const last = windows.reduce((a, b) => (away(b) < away(a) ? b : a));
  const groups = Array.from({ length: BEDTIMES }, () => mesh.apart());
  const own = mesh.apart();
  windows.forEach((window, i) => window.draw(window === last ? own : groups[(i * 7) % BEDTIMES]!));
  return { groups: [...groups, shore, own], last: { z: last.z, y: last.y } };
}

function felucca(mesh: PaintMesh, x: number, z: number, heading: number): void {
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  const at = (side: number, y: number, along: number): Vec3 => [x + side * c + along * s, -1.7 + y, z - side * s + along * c];
  const hull: Look = { color: hex("#5a4a6a"), id: mesh.freshId() };
  const inside: Look = { color: hex("#4a3a4c"), id: mesh.freshId() };
  const stations = [[-4.2, 0.9, 1.1], [-2.4, 1.35, 0.75], [0, 1.5, 0.65], [2.4, 1.2, 0.8], [4.8, 0.1, 1.5]] as const;
  for (let i = 0; i < stations.length - 1; i++) {
    const [a0, w0, h0] = stations[i]!;
    const [a1, w1, h1] = stations[i + 1]!;
    mesh.twoSided(at(-w0, h0, a0), at(-w0 * 0.6, 0, a0), at(-w1 * 0.6, 0, a1), at(-w1, h1, a1), hull);
    mesh.twoSided(at(w0, h0, a0), at(w0 * 0.6, 0, a0), at(w1 * 0.6, 0, a1), at(w1, h1, a1), hull);
    mesh.twoSided(at(-w0, h0 - 0.2, a0), at(w0, h0 - 0.2, a0), at(w1, h1 - 0.2, a1), at(-w1, h1 - 0.2, a1), inside);
  }
  mesh.bar(at(0, 0.4, 1.4), at(0, 7.7, 1.4), 0.1, { color: C.wood });
  // A long slanted yard carries the sail, its high end over the stern.
  mesh.bar(at(0, 1.3, 5.2), at(0, 15.2, -4.4), 0.08, { color: C.wood });
  // Pale cloth holds the light of the sky, whichever way it faces.
  const sail: Look = { color: hex("#a99fb4"), glow: 0.34, id: mesh.freshId() };
  const belly = (t: number, u: number): Vec3 => {
    const top = [0, 14.8 * t + 1.6 * (1 - t), -4.2 * t + 4.9 * (1 - t)] as const;
    const foot = [0, 1.6 + 0.9 * t, -3.1 * t + 4.9 * (1 - t)] as const;
    const swell = Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, t * 1.15)) * 1.3;
    return at(swell, top[1] + (foot[1] - top[1]) * u, top[2] + (foot[2] - top[2]) * u);
  };
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
    mesh.twoSided(belly(i / 6, j / 4), belly(i / 6, (j + 1) / 4), belly((i + 1) / 6, (j + 1) / 4), belly((i + 1) / 6, j / 4), sail);
  }
  mesh.box(at(0, 1, -3)[0], -0.6, at(0, 1, -3)[2], 0.3, 0.35, 0.3, { color: C.lit, glow: 2.6 });
}

function squareTree(mesh: PaintMesh): void {
  const next = random(5);
  mesh.lathe(TREE.x, KERB, TREE.z, [[1.6, 0], [1.6, 0.42], [1.35, 0.44], [1.3, 0.3], [0, 0.32]], { color: hex("#8f86a8"), skin: Skin.stone }, 20);
  const bark: Look = { color: C.trunk, skin: Skin.wood };
  mesh.lathe(TREE.x, KERB + 0.3, TREE.z, [[0.42, 0], [0.3, 0.6], [0.26, 1.7], [0.34, 2.3], [0.1, 2.7]], bark, 10);
  const boughs: Vec3[] = [[0, 4.6, 0], [1.4, 4, 0.4], [-1.3, 4.1, 0.7], [0.3, 4.1, -1.5], [0.4, 4, 1.5], [-0.9, 4.9, -0.8], [0.9, 5.2, -0.4], [0, 5.7, 0.4]];
  for (const [x, y, z] of boughs) {
    mesh.bar([TREE.x, KERB + 2.2, TREE.z], [TREE.x + x * 0.8, y - 0.2, TREE.z + z * 0.8], 0.1, bark, 5);
    bush(mesh, [TREE.x + x, y, TREE.z + z], 1.25, 170, next);
  }
}

function palmTree(mesh: PaintMesh, palm: Palm): void {
  const next = random(palm.seed * 31);
  mesh.standsAt(palm.x, palm.z, 0.14, 0.14, 0.34, 0.7);
  const rings = 9;
  const spine = Array.from({ length: rings + 1 }, (_, i): Vec3 => {
    const t = i / rings;
    return [palm.x + palm.lean * t * t * 1.6, KERB + t * palm.h, palm.z + palm.lean * 0.4 * t * t];
  });
  const bark: Look = { color: C.trunk, skin: Skin.wood, id: mesh.freshId() };
  for (let i = 0; i < rings; i++) mesh.bar(spine[i]!, spine[i + 1]!, 0.24 - (i / rings) * 0.08, bark, 9);
  const crown = spine[rings]!;
  const count = 19;
  for (let i = 0; i < count; i++) {
    const turn = (i / count) * Math.PI * 2 * 2.618 + next() * 0.3;
    const lift = 1.15 - (i / count) * 1.35;
    const reach = 2.7 + next() * 0.9;
    const [dx, dz] = [Math.cos(turn), Math.sin(turn)];
    const tone = blend(C.leafDark, i % 3 ? C.leaf : C.leafLit, 0.45 + next() * 0.45);
    // A frond holds on to the crown and swings at its tip.
    const swing = (at: Vec3): number => 0.1 * (Math.hypot(at[0] - crown[0], at[2] - crown[2]) / reach) ** 2;
    const look: Look = { color: tone, id: mesh.freshId(), map: FINE_STROKES, sway: swing };
    const rib = (t: number): Vec3 => [
      crown[0] + dx * reach * t, crown[1] + lift * 1.5 * Math.sin(t * 2.1) - 1.9 * t * t, crown[2] + dz * reach * t,
    ];
    const steps = 9;
    for (let k = 1; k <= steps; k++) {
      const [p, q] = [rib((k - 0.9) / steps), rib(k / steps)];
      const long = 0.62 * Math.sin(Math.PI * Math.min(0.97, 0.2 + (k / steps) * 0.8)) + 0.08;
      for (const s of [-1, 1]) {
        // Leaflets hang off both sides of the rib and droop.
        const tip: Vec3 = [q[0] - dz * s * long + dx * 0.22, q[1] - long * 0.42, q[2] + dx * s * long + dz * 0.22];
        const tip2: Vec3 = [tip[0] - dx * 0.16, tip[1] - 0.03, tip[2] - dz * 0.16];
        mesh.twoSided(p, q, tip, tip2, look);
      }
    }
  }
  for (let i = 0; i < 4; i++) bush(mesh, [crown[0] + Math.cos(i * 1.7) * 0.3, crown[1] - 0.45, crown[2] + Math.sin(i * 1.7) * 0.3], 0.2, 14, next);
}

function streetLamp(mesh: PaintMesh, lamp: Lamp): void {
  const { x, y: h, z } = lamp;
  const iron: Look = { color: hex("#40558c"), map: FINE_STROKES, id: mesh.freshId() };
  const foot = lampFoot(lamp);
  mesh.standsAt(foot.x, foot.z, 0.1, 0.1, 0.3, 0.75);
  mesh.lathe(foot.x, KERB, foot.z, [[0.17, 0], [0.17, 0.25], [0.1, 0.4], [0.075, 1.2]], iron, 8);
  mesh.bar([foot.x, 1.2, foot.z], [foot.x, h + 0.25, foot.z], 0.06, iron, 7);
  mesh.wire([[foot.x, h + 0.2, foot.z], [x + (foot.x - x) * 0.57, h + 0.52, z + (foot.z - z) * 0.57], [x, h + 0.36, z]], 0.045, iron, 5);
  mesh.lathe(x, h + 0.06, z, [[0.28, 0], [0.2, 0.18], [0.06, 0.32]], { color: hex("#51679f") }, 10);
  mesh.lathe(x, h - 0.14, z, [[0, 0], [0.15, 0.05], [0.2, 0.2]], { color: hex("#ffd59a"), glow: 3 }, 10);
}

/** Cast iron on a stepped foot, with one six-sided lantern, as on the old corniche. */
function cornicheLamp(mesh: PaintMesh, x: number, z: number, h: number): void {
  const iron: Look = { color: hex("#3f5588"), map: FINE_STROKES, id: mesh.freshId() };
  mesh.standsAt(x, z, 0.24, 0.24, 0.34, 0.75);
  mesh.lathe(x, KERB, z, [[0.36, 0], [0.36, 0.12], [0.28, 0.14], [0.26, 0.3], [0.2, 0.34], [0.17, 0.84], [0.21, 0.88], [0.21, 0.96], [0.12, 1.02], [0.09, 1.3], [0.12, 1.34], [0.08, 1.4]], iron, 8);
  mesh.bar([x, 1.45, z], [x, h - 0.42, z], 0.06, iron, 8);
  mesh.lathe(x, h - 0.5, z, [[0.06, 0], [0.12, 0.06], [0.07, 0.12], [0.16, 0.24], [0.2, 0.28]], iron, 8);
  for (const s of [-1, 1]) mesh.wire([[x, h - 1.15, z], [x, h - 1.02, z + s * 0.24], [x, h - 0.8, z + s * 0.3], [x, h - 0.72, z + s * 0.16], [x, h - 0.82, z + s * 0.08]], 0.018, iron, 4);
  lantern(mesh, x, h + 0.52, z, 0.78, 2.8);
}

function strings(scene: TownScene): void {
  const { mesh } = scene;
  for (const [i, line] of STRINGS.entries()) {
    const long = Math.hypot(line.b[0] - line.a[0], line.b[2] - line.a[2]);
    const points = sagging(line.a, line.b, line.sag, Math.round(long / 0.62));
    // The middle swings by an eighth of the sag: against the wind, away from the wall that one of the strings hangs along.
    const swing = (at: Vec3): number => {
      const t = ((at[0] - line.a[0]) * (line.b[0] - line.a[0]) + (at[2] - line.a[2]) * (line.b[2] - line.a[2])) / long ** 2;
      return -0.5 * line.sag * t * (1 - t);
    };
    mesh.wire(points, 0.012, { color: C.metalDark, map: FINE_STROKES, sway: swing }, 3);
    points.slice(1, -1).forEach((p, k) => {
      const color = [C.lit, C.litWarm, hex("#fff0c4")][(k + i) % 3]!;
      const sway = swing(p);
      mesh.lathe(p[0], p[1] - 0.17, p[2], [[0, 0], [0.055, 0.05], [0.045, 0.13], [0, 0.16]], { color, glow: 3.2, sway: () => sway }, 6);
      scene.halos.push({ at: [p[0], p[1] - 0.09, p[2]], size: 0.27, color, sway });
    });
  }
}

function backdrop(mesh: PaintMesh): void {
  const next = random(404);
  // Tall blocks stand well back, so the street keeps its sky.
  const block = (x: number, z: number, w: number, d: number, h: number, face: "n" | "s" | "e"): void => {
    const tone = blend(hex("#4a4f7e"), hex("#6a5570"), next());
    mesh.box(x, 0, z, w, h, d, { color: tone, skin: Skin.brick });
    for (let y = 3; y < h; y += 3) mesh.box(x, y, z, w + 0.2, 0.3, d + 0.2, { color: scale(tone, 1.25) }, "tb");
    const along = face === "e" ? d : w;
    for (let y = 1.2; y < h - 1.5; y += 3) for (let u = -along / 2 + 1.5; u < along / 2 - 1; u += 2.8) {
      const lit = next() < 0.34;
      const look: Look = lit ? { color: next() > 0.2 ? C.lit : C.cool, glow: 0.7 + next() * 0.35 } : { color: scale(C.glass, 1.4) };
      if (face === "e") mesh.box(x + w / 2 + 0.05, y, z + u, 0.1, 1.4, 1.1, look);
      else mesh.box(x + u, y, z + (face === "n" ? -1 : 1) * (d / 2 + 0.05), 1.1, 1.4, 0.1, look);
    }
    for (let i = 0; i < 4; i++) dish(mesh, x - w / 2 + 1 + next() * (w - 2), h, z + (next() - 0.5) * (d - 2), 0.6 + next() * 0.4);
  };
  block(-24, -40, 14, 10, 17, "s"); block(-7, -46, 12, 10, 15, "s"); block(22, -44, 15, 11, 20, "s"); block(40, -38, 12, 10, 16, "s");
  block(-27, 36, 13, 11, 18, "n"); block(-8, 42, 14, 10, 15, "n"); block(12, 38, 12, 10, 19, "n"); block(33, 40, 15, 11, 17, "n");
  block(70, -20, 12, 14, 15, "s"); block(70, 22, 12, 14, 18, "n");
}

function walls(scene: TownScene): void {
  const { mesh } = scene;
  const plaster: Look = { color: hex("#b7a27c"), skin: Skin.plaster };
  const cap: Look = { color: C.trim, skin: Skin.stone };
  const run = (x0: number, x1: number, z: number, h: number): void => {
    mesh.box((x0 + x1) / 2, 0, z, x1 - x0, h, 0.34, plaster);
    mesh.box((x0 + x1) / 2, h, z, x1 - x0 + 0.1, 0.12, 0.48, cap);
    for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / Math.max(1, Math.round((x1 - x0) / 3))) mesh.box(x, 0, z, 0.36, h + 0.22, 0.5, cap);
  };
  const [g0, g1] = SCHOOL_WALL.gate;
  run(SCHOOL_WALL.x[0], g0, SCHOOL_WALL.z, SCHOOL_WALL.h);
  run(g1, SCHOOL_WALL.x[1], SCHOOL_WALL.z, SCHOOL_WALL.h);
  const iron: Look = { color: hex("#3f6f9c"), map: FINE_STROKES };
  for (let x = g0 + 0.24; x < g1 - 0.1; x += 0.2) mesh.bar([x, 0.1, SCHOOL_WALL.z], [x, 2.2, SCHOOL_WALL.z], 0.024, iron, 4);
  for (const y of [0.4, 1.2, 2.05]) mesh.bar([g0 + 0.1, y, SCHOOL_WALL.z], [g1 - 0.1, y, SCHOOL_WALL.z], 0.03, iron, 4);
  mesh.box((g0 + g1) / 2, 2.55, SCHOOL_WALL.z, g1 - g0 + 0.8, 0.72, 0.2, { color: hex("#2f5d9c") });
  mesh.box(g0 - 0.1, 0, SCHOOL_WALL.z, 0.4, 3.3, 0.52, cap);
  mesh.box(g1 + 0.1, 0, SCHOOL_WALL.z, 0.4, 3.3, 0.52, cap);
  scene.signs.push({
    text: "مدرسة النيل", paper: "#2f5d9c", ink: "#f3e6bd", glow: 0.22,
    corners: [[g0 - 0.2, 2.6, -6.08], [g1 + 0.2, 2.6, -6.08], [g1 + 0.2, 3.2, -6.08], [g0 - 0.2, 3.2, -6.08]],
  });
  // Children painted the school wall: a river, a sun, a boat.
  const paintings: [number, number, number, number, string][] = [
    [-22.6, 0.5, 3.4, 0.5, "#4f86c4"], [-22.3, 1.05, 0.7, 0.7, "#c7984f"], [-21.1, 0.95, 0.9, 0.34, "#d9705a"], [-20.9, 1.3, 0.14, 0.62, "#eef0e6"],
    [-15.2, 0.5, 3, 0.42, "#4f8f86"], [-14.8, 0.95, 0.5, 0.9, "#5f9a6a"], [-13.8, 0.95, 0.44, 0.7, "#5f9a6a"], [-13, 1.3, 0.5, 0.5, "#d98a2b"],
  ];
  // Each a little thicker than the one it overlaps.
  for (const [i, [x, y, w, h, color]] of paintings.entries()) mesh.box(x + w / 2, y, SCHOOL_WALL.z + 0.175, w, h, 0.012 + i * 0.004, { color: hex(color) });
  run(LOT_WALL.x[0], LOT_WALL.x[1], LOT_WALL.z, LOT_WALL.h);
  // The town's edges: low walls that a person would not climb.
  const edge = (x0: number, x1: number, z0: number, z1: number, h: number): void => {
    mesh.box((x0 + x1) / 2, 0, (z0 + z1) / 2, Math.abs(x1 - x0), h, Math.abs(z1 - z0), plaster);
    mesh.box((x0 + x1) / 2, h, (z0 + z1) / 2, Math.abs(x1 - x0) + 0.16, 0.12, Math.abs(z1 - z0) + 0.16, cap);
  };
  edge(-32, -31.6, -27, -15, 2.6);
  edge(-32, -31.6, 15, 27, 2.6);
  edge(-40, -31.6, -27.2, -26.8, 1);
  edge(-40, -31.6, 26.8, 27.2, 1);
  edge(41, 42.4, -11, -8.5, 2.4);
  edge(41, 42.4, 8.5, 11, 2.4);
  edge(-3.3, -3, -31, -26, 2.6);
  edge(12.6, 13, -31, -24, 2.6);
  // Street plates, white on blue.
  const plate = (text: string, corners: Sign["corners"]): void => {
    scene.signs.push({ text, corners, paper: "#1f4b8f", ink: "#f4f6f4", glow: 0.16 });
  };
  // Clear of the shutter housing and the drain pipe behind them.
  plate("شارع النيل", [[-31.5, 2.75, -5.66], [-30, 2.75, -5.66], [-30, 3.15, -5.66], [-31.5, 3.15, -5.66]]);
  plate("كورنيش النيل", [[-32.24, 2.75, -9.4], [-32.24, 2.75, -7.5], [-32.24, 3.2, -7.5], [-32.24, 3.2, -9.4]]);
  plate("حارة الفنان", [[0.4, 2.7, -5.8], [1.7, 2.7, -5.8], [1.7, 3.1, -5.8], [0.4, 3.1, -5.8]]);
}

/** Seen from outside only, and left without a name. */
function mosque(scene: TownScene): void {
  const { mesh } = scene;
  const [x0, x1] = MOSQUE.x;
  const [z0, z1] = MOSQUE.z;
  const pale: Look = { color: hex("#b9a184"), skin: Skin.stone };
  const rose: Look = { color: hex("#8e6a68"), skin: Skin.stone };
  const cx = (x0 + x1) / 2;
  const deep = z1 - z0;
  // Striped courses, as on Cairo's old stone fronts.
  const course = 0.62;
  for (let i = 0; i * course < MOSQUE.h - 0.01; i++) mesh.box(cx, i * course, 0, x1 - x0, course, deep, i % 2 ? rose : pale, "bt");
  mesh.box(cx, MOSQUE.h, 0, x1 - x0 + 0.3, 0.3, deep + 0.3, pale, "");
  for (let z = z0 + 0.4; z < z1; z += 0.8) {
    mesh.box(x0 + 0.15, MOSQUE.h + 0.3, z, 0.3, 0.42, 0.46, pale);
    mesh.box(x0 + 0.15, MOSQUE.h + 0.72, z, 0.26, 0.26, 0.24, pale);
  }
  // Tall niche with a closed wooden door.
  mesh.box(x0 - 0.18, 0, 0, 0.36, 5.4, 3.6, pale);
  mesh.box(x0 - 0.37, 0.12, 0, 0.04, 4.2, 2.1, { color: hex("#33457f") });
  mesh.box(x0 - 0.42, 0.12, 0, 0.08, 2.9, 1.7, { color: C.wood, skin: Skin.wood });
  for (const s of [-1, 1]) mesh.box(x0 - 0.45, 1.5, s * 0.4, 0.08, 0.12, 0.12, { color: C.brass });
  mesh.box(x0 - 0.5, 0, 0, 1, 0.24, 3.4, pale);
  for (const z of [-5.4, 4.4, 6.6]) {
    mesh.box(x0 - 0.05, 1.5, z, 0.1, 2.5, 1, { color: hex("#6f5a66"), skin: Skin.stone });
    mesh.box(x0 - 0.11, 1.62, z, 0.03, 2.2, 0.72, { color: hex("#ffc98a"), glow: 0.55 });
    for (let i = 0; i < 3; i++) mesh.box(x0 - 0.14, 1.62, z - 0.24 + i * 0.24, 0.03, 2.2, 0.05, { color: C.woodDark });
  }
  const { dome, minaret } = MOSQUE;
  mesh.lathe(dome.x, MOSQUE.h + 0.3, dome.z, [[4, 0], [4, 1.5], [3.8, 1.6]], pale, 20);
  mesh.lathe(dome.x, MOSQUE.h + 1.9, dome.z, Array.from({ length: 13 }, (_, i): [number, number] => {
    const t = (i / 12) * (Math.PI / 2);
    return [3.75 * Math.cos(t) * (1 + 0.07 * Math.sin(t * 2)), 4.4 * Math.sin(t)];
  }), { color: hex("#4f7f96") }, 28);
  mesh.lathe(dome.x, MOSQUE.h + 6.3, dome.z, [[0.12, 0], [0.05, 0.4], [0.16, 0.6], [0.05, 0.8], [0, 1.4]], { color: C.brass }, 8);
  const [mx, mz] = [minaret.x, minaret.z];
  for (let i = 0; i < 6; i++) mesh.box(mx, MOSQUE.h + i * 0.7, mz, 2.4, 0.7, 2.4, i % 2 ? rose : pale, "b");
  mesh.lathe(mx, MOSQUE.h + 4.2, mz, [[1.15, 0], [1.02, 0.4], [0.95, 4.2], [1.1, 4.4], [1.5, 4.9], [1.5, 5.1]], pale, 8);
  mesh.lathe(mx, MOSQUE.h + 9.3, mz, [[1.5, 0], [1.5, 0.75], [1.4, 0.75], [1.4, 0]], rose, 8);
  mesh.lathe(mx, MOSQUE.h + 9.35, mz, [[0.78, 0], [0.7, 3.2], [0.85, 3.4], [1.12, 3.75], [1.12, 4.3], [1.02, 4.3]], pale, 10);
  mesh.lathe(mx, MOSQUE.h + 9.3, mz, [[1.28, 0.02], [1.28, 0.16]], { color: hex("#7fd0a4"), glow: 0.9 }, 10);
  mesh.lathe(mx, MOSQUE.h + 13.4, mz, [[0.5, 0], [0.44, 1.2], [0.62, 1.4], [0.74, 1.9], [0.5, 2.5], [0.14, 3], [0.05, 3.3], [0, 3.9]], pale, 10);
}

/** Sitting upright with the tail round the paws, as they do outside every ahwa. */
function cats(mesh: PaintMesh): void {
  const ears = both(limb([0.03, 0.375, 0.05], [0.045, 0.42, 0.047], 0.019, 0.005));
  const paws = both(limb([0.028, 0.14, 0.075], [0.028, 0.015, 0.1], 0.02, 0.022));
  const cat = merge(0.02, blob([0, 0.11, -0.03], [0.085, 0.115, 0.11]), blob([0, 0.22, 0.02], [0.056, 0.105, 0.062]), blob([0, 0.335, 0.06], [0.056, 0.05, 0.055]));
  const tail = merge(0.006, limb([0.05, 0.02, -0.12], [0.12, 0.02, -0.02], 0.019, 0.018), limb([0.12, 0.02, -0.02], [0.08, 0.02, 0.1], 0.018, 0.013));
  const { position, normal, index } = mould(
    (x, y, z) => join(join(join(cat(x, y, z), ears(x, y, z), 0.006), paws(x, y, z), 0.012), tail(x, y, z), 0.008), [-0.12, -0.01, -0.17], [0.16, 0.45, 0.15], 0.018);
  for (const { x, y, z, heading, coat } of PROPS.cats) {
    const [s, c] = [Math.sin(heading), Math.cos(heading)];
    const look: Look = { color: hex(coat), map: FINE_STROKES };
    if (y === KERB) mesh.standsAt(x, z, 0.04, 0.06, 0.18, 0.6, heading);
    const turned = (from: Float32Array, i: number): Vec3 => [from[i]! * c + from[i + 2]! * s, from[i + 1]!, from[i + 2]! * c - from[i]! * s];
    const at = (i: number): Vec3 => {
      const p = turned(position, i * 3);
      return [p[0] + x, p[1] + y, p[2] + z];
    };
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, d] = [index[i]!, index[i + 1]!, index[i + 2]!];
      mesh.tri(at(a), at(b), at(d), turned(normal, a * 3), turned(normal, b * 3), turned(normal, d * 3), look);
    }
  }
}

function ahwa(scene: TownScene): void {
  const { mesh } = scene;
  for (const table of TABLES) {
    // Some tables stand out in the road.
    const y = groundY(table.x, table.z);
    mesh.standsAt(table.x, table.z, 0.05, 0.05, 0.5, 0.4);
    const brass: Look = { color: C.brass };
    mesh.lathe(table.x, y + 0.68, table.z, [[0.3, 0], [0.33, 0.02], [0.33, 0.05], [0, 0.055]], brass, 16);
    mesh.bar([table.x, y, table.z], [table.x, y + 0.69, table.z], 0.028, { color: C.metalDark }, 5);
    for (let i = 0; i < 3; i++) {
      const a = i * 2.09;
      const [x, z] = [table.x + Math.cos(a) * 0.24, table.z + Math.sin(a) * 0.24];
      mesh.standsAt(x, z, 0.01, 0.01, 0.14, 0.4);
      mesh.bar([x, y, z], [table.x, y + 0.3, table.z], 0.018, { color: C.metalDark }, 4);
    }
    for (const a of table.chairs) chair(mesh, seatAt(table, a));
    if (table.game) {
      // Backgammon, mid-game, and one glass of tea.
      mesh.turnedBox(table.x, y + 0.735, table.z, 0.46, 0.03, 0.34, 0.5, { color: hex("#8a5a34"), map: FINE_STROKES });
      mesh.turnedBox(table.x, y + 0.766, table.z, 0.4, 0.006, 0.28, 0.5, { color: hex("#d9b98a"), map: FINE_STROKES });
      for (let i = 0; i < 9; i++) {
        const [dx, dz] = [((i % 5) - 2) * 0.075, (i < 5 ? -1 : 1) * 0.09];
        mesh.lathe(table.x + dx * 0.88 + dz * 0.48, y + 0.772, table.z - dx * 0.48 + dz * 0.88, [[0.017, 0], [0.017, 0.01], [0, 0.011]], { color: hex(i % 2 ? "#eef0e6" : "#5a2f2a") }, 8);
      }
      tea(mesh, table.x + 0.2, y + 0.735, table.z + 0.18);
    } else {
      tea(mesh, table.x + 0.12, y + 0.735, table.z - 0.08);
      tea(mesh, table.x - 0.14, y + 0.735, table.z + 0.05);
    }
  }
  chair(mesh, KAMAL_CHAIR);
  chair(loose(scene, "kamal", false), spareChair(false));
  for (const { x, z } of SHISHAS) shisha(mesh, x, z);
}

function tea(mesh: PaintMesh, x: number, y: number, z: number): void {
  mesh.lathe(x, y, z, [[0.045, 0], [0.05, 0.006], [0, 0.008]], { color: C.trim }, 10);
  mesh.lathe(x, y + 0.008, z, [[0.022, 0], [0.024, 0.055], [0.028, 0.085]], { color: hex("#a4401c"), glow: 0.5 }, 9);
}

function chair(mesh: PaintMesh, { x, z, heading }: Seat): void {
  const ground = groundY(x, z);
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  const at = (side: number, y: number, front: number): Vec3 => [x + side * c + front * s, ground + y, z - side * s + front * c];
  const wood: Look = { color: hex("#9a6a3a"), map: FINE_STROKES, id: mesh.freshId() };
  const legs: [number, number][] = [[-0.19, 0.18], [0.19, 0.18], [-0.19, -0.19], [0.19, -0.19]];
  mesh.standsAt(x, z, 0.14, 0.14, 0.24, 0.35, heading);
  for (const [a, b] of legs) {
    const foot = at(a, 0, b * 1.08);
    mesh.standsAt(foot[0], foot[2], 0.01, 0.01, 0.14, 0.4);
    mesh.bar(foot, at(a, b < 0 ? 0.9 : 0.45, b), 0.018, wood, 5);
  }
  mesh.turnedBox(x, ground + 0.44, z, 0.44, 0.035, 0.42, heading, { color: C.cane, map: FINE_STROKES });
  for (const y of [0.56, 0.68, 0.8]) mesh.bar(at(-0.19, y, -0.19), at(0.19, y, -0.19), 0.02, wood, 4);
  mesh.bar(at(-0.2, 0.9, -0.2), at(0.2, 0.9, -0.2), 0.028, wood, 5);
  for (const a of [-0.19, 0.19]) mesh.bar(at(a, 0.2, 0.18), at(a, 0.2, -0.19), 0.012, wood, 4);
}

/** A plain wooden stool with a round seat, from behind the pharmacy's counter. */
function stool(mesh: PaintMesh, { x, z, heading }: Seat): void {
  const ground = groundY(x, z);
  const wood: Look = { color: hex("#9a6a3a"), map: FINE_STROKES, id: mesh.freshId() };
  const leg = (i: number, y: number): Vec3 => {
    const [a, r] = [heading + Math.PI / 4 + (i * Math.PI) / 2, 0.19 - (y / STOOL.high) * 0.07];
    return [x + Math.sin(a) * r, ground + y, z + Math.cos(a) * r];
  };
  mesh.standsAt(x, z, 0.1, 0.1, 0.24, 0.35, heading);
  for (let i = 0; i < 4; i++) {
    mesh.standsAt(leg(i, 0)[0], leg(i, 0)[2], 0.01, 0.01, 0.14, 0.4);
    mesh.bar(leg(i, 0), leg(i, STOOL.high - 0.03), 0.02, wood, 6);
    const y = i % 2 ? 0.2 : 0.14;
    mesh.bar(leg(i, y), leg(i + 1, y), 0.012, wood, 4);
  }
  mesh.lathe(x, ground + STOOL.high - 0.045, z, [[0, 0], [0.165, 0.004], [0.18, 0.02], [0.172, 0.04], [0, 0.045]], { color: C.cane, map: FINE_STROKES }, 18);
}

function shisha(mesh: PaintMesh, x: number, z: number): void {
  mesh.standsAt(x, z, 0.06, 0.06, 0.24, 0.65);
  mesh.lathe(x, KERB, z, [[0.12, 0], [0.15, 0.1], [0.09, 0.24], [0.035, 0.3]], { color: hex("#2f7f8f") }, 12);
  mesh.lathe(x, KERB + 0.3, z, [[0.035, 0], [0.05, 0.08], [0.02, 0.16], [0.045, 0.26], [0.018, 0.36], [0.1, 0.4], [0.02, 0.44], [0.05, 0.52], [0, 0.56]], { color: C.brass }, 10);
  mesh.wire([[x, KERB + 0.34, z], [x + 0.2, KERB + 0.4, z - 0.1], [x + 0.34, KERB + 0.2, z - 0.22], [x + 0.5, KERB + 0.42, z - 0.3]], 0.014, { color: hex("#8a3f3a") }, 4);
}

function furniture(scene: TownScene): void {
  const { mesh } = scene;
  car(scene, PROPS.car, "#d7dbe4", true);
  car(scene, PROPS.car2, "#5f86b4", false);
  microbus(scene);
  tuktuk(scene);
  kiosk(scene);
  fruitCart(scene);
  kosharyCart(scene);
  waterJars(mesh);
  pigeonLoft(mesh);
  for (const seat of PROPS.benches) {
    mesh.standsAt(seat.x, seat.z, 0.16, 0.8, 0.3, 0.35);
    for (const s of [-1, 1]) {
      mesh.standsAt(seat.x, seat.z + s * 0.68, 0.2, 0.12, 0.24, 0.5);
      mesh.box(seat.x, KERB, seat.z + s * 0.68, 0.46, 0.2, 0.3, { color: hex("#77719a"), skin: Skin.stone });
      mesh.box(seat.x, KERB + 0.2, seat.z + s * 0.68, 0.38, 0.2, 0.24, { color: hex("#8680a8"), skin: Skin.stone });
    }
    for (let i = 0; i < 3; i++) mesh.box(seat.x, KERB + 0.4, seat.z - 0.65 + i * 0.65, 0.56, 0.11, 0.64, { color: scale(hex("#8f89b0"), 0.9 + ((i * 2) % 3) * 0.1), skin: Skin.stone }, "");
  }
  // Planters along the corniche and by the shops.
  const next = random(8);
  for (const { x, z } of PLANTERS) {
    mesh.standsAt(x, z, 0.15, 0.15, 0.34, 0.75);
    mesh.lathe(x, KERB, z, [[0.24, 0], [0.32, 0.42], [0.36, 0.46], [0.3, 0.46], [0.26, 0.4], [0, 0.4]], { color: hex("#8a4b3a") }, 12);
    bush(mesh, [x, KERB + 0.75, z], 0.4, 70, next);
  }
  // Crates and a football against the wall.
  for (const { x, y, z } of CRATES) {
    if (y === 0) mesh.standsAt(x, z, 0.2, 0.14, 0.26, 0.75);
    mesh.box(x, KERB + y, z, 0.46, 0.29, 0.34, { color: hex("#9a6a3a"), skin: Skin.wood });
  }
  mesh.standsAt(-12.6, -5.7, 0.02, 0.02, 0.16, 0.6);
  mesh.lathe(-12.6, KERB, -5.7, Array.from({ length: 9 }, (_, i): [number, number] => [0.11 * Math.sin((i / 8) * Math.PI), 0.11 - 0.11 * Math.cos((i / 8) * Math.PI)]), { color: hex("#eef0e6") }, 12);
  // Laundry across the lane.
  laundry(mesh, [2, 5.4, -11], [6, 5.6, -11.4], -1, next);
  laundry(mesh, [2, 6.2, -14.6], [6, 6, -14.2], -1, next);
}

function kiosk(scene: TownScene): void {
  const { mesh } = scene;
  const { x, z } = PROPS.kiosk;
  mesh.standsAt(x, z, 1.06, 0.71, 0.36, 0.75);
  mesh.box(x, KERB, z, 2.2, 2.3, 1.5, { color: C.shutterBlue, skin: Skin.wood });
  mesh.box(x, KERB + 2.3, z, 2.7, 0.14, 2, { color: hex("#d8c28f") }, "");
  mesh.box(x, KERB + 1, z + 0.76, 1.9, 1.05, 0.04, { color: C.lit, glow: 1 });
  mesh.box(x, KERB + 0.95, z + 0.95, 2.1, 0.07, 0.4, { color: C.trim });
  const next = random(66);
  for (let u = -0.85; u < 0.85; u += 0.16) {
    mesh.box(x + u, KERB + 1.02, z + 0.84, 0.11, 0.14 + next() * 0.2, 0.1, { color: BOXES[Math.floor(next() * BOXES.length)]!, glow: 0.7 });
    mesh.box(x + u, KERB + 1.6, z + 0.8, 0.12, 0.2 + next() * 0.16, 0.05, { color: CLOTHS[Math.floor(next() * CLOTHS.length)]!, glow: 0.6 });
  }
  scene.signs.push({
    text: "كشك", paper: "#8a3f3a", ink: "#f3e6bd", glow: 0.7,
    corners: [[x - 0.7, KERB + 2.02, z + 1.02], [x + 0.7, KERB + 2.02, z + 1.02], [x + 0.7, KERB + 2.44, z + 1.02], [x - 0.7, KERB + 2.44, z + 1.02]],
  });
}

function fruitCart(scene: TownScene): void {
  const { mesh } = scene;
  const { x, z } = PROPS.cart;
  mesh.standsAt(x, z, 0.8, 0.35, 0.55, 0.5);
  mesh.box(x, 0.55, z, 1.9, 0.2, 0.95, { color: hex("#4f8f86"), skin: Skin.wood });
  mesh.box(x, 0.75, z + 0.44, 1.9, 0.18, 0.06, { color: hex("#a4493a") });
  mesh.box(x, 0.75, z - 0.44, 1.9, 0.18, 0.06, { color: hex("#a4493a") });
  for (const side of [-0.7, 0.7]) wheel(mesh, x + side, 0, z, 0, 0.32, 0, 0.42);
  // Its wheels are on the pavement; on the side of the road two of its posts reach down to the ground.
  for (const dx of [-0.9, 0.9]) mesh.standsAt(x + dx, z - 0.42, 0.02, 0.02, 0.18, 0.4);
  for (const [dx, dz, foot] of [[-0.9, -0.42, 0], [0.9, -0.42, 0], [-0.9, 0.42, 0.7], [0.9, 0.42, 0.7]] as const) {
    mesh.bar([x + dx, foot, z + dz], [x + dx, 2.1, z + dz], 0.025, { color: C.wood }, 4);
  }
  for (let i = 0; i < 6; i++) {
    const look: Look = { color: i % 2 ? hex("#d8c28f") : hex("#a4493a"), id: 140 + i };
    const [u0, u1] = [x - 1.05 + i * 0.35, x - 0.7 + i * 0.35];
    mesh.twoSided([u0, 2.08, z + 0.62], [u1, 2.08, z + 0.62], [u1, 2.38, z], [u0, 2.38, z], look);
    mesh.twoSided([u1, 2.08, z - 0.62], [u0, 2.08, z - 0.62], [u0, 2.38, z], [u1, 2.38, z], look);
  }
  const next = random(9);
  const fruit = ["#d98a2b", "#b8423a", "#8faa3f", "#d9b56a"].map(hex);
  for (let i = 0; i < 90; i++) {
    const pile = Math.floor(i / 23) % 4;
    const [dx, dz] = [(pile - 1.5) * 0.45 + (next() - 0.5) * 0.38, (next() - 0.5) * 0.7];
    const y = 0.76 + 0.2 * Math.max(0, 1 - Math.hypot((dx - (pile - 1.5) * 0.45) / 0.24, dz / 0.42)) + next() * 0.03;
    mesh.lathe(x + dx, y, z + dz, [[0, 0], [0.05, 0.025], [0.05, 0.065], [0, 0.09]], { color: scale(fruit[pile]!, 0.8 + next() * 0.5) }, 6);
  }
  mesh.lathe(x, 1.88, z, [[0, 0], [0.06, 0.05], [0.04, 0.14], [0, 0.17]], { color: C.lit, glow: 3 }, 8);
  scene.halos.push({ at: [x, 1.95, z], size: 0.34, color: C.lit });
}

/** Glass-sided cart: bowls below, rice, lentils and fried onions behind the panes. */
function kosharyCart(scene: TownScene): void {
  const { mesh } = scene;
  const { x, z } = PROPS.koshary;
  mesh.standsAt(x, z, 0.75, 0.33, 0.5, 0.55);
  const y = KERB;
  const wood: Look = { color: hex("#a4493a"), skin: Skin.wood };
  mesh.box(x, y + 0.36, z, 1.7, 0.52, 0.86, wood, "");
  for (let i = 0; i < 8; i++) for (const s of [-1, 1]) {
    // A painted zigzag along the panel.
    const u = x - 0.8 + i * 0.2;
    mesh.quad([u, y + 0.5 + (i % 2) * 0.16, z + s * 0.436], [u + 0.2, y + 0.5 + ((i + 1) % 2) * 0.16, z + s * 0.436], [u + 0.2, y + 0.58 + ((i + 1) % 2) * 0.16, z + s * 0.436], [u, y + 0.58 + (i % 2) * 0.16, z + s * 0.436], { color: hex("#e8b050"), id: 180 }, [0, 0, s]);
    mesh.quad([u, y + 0.58 + (i % 2) * 0.16, z + s * 0.436], [u + 0.2, y + 0.58 + ((i + 1) % 2) * 0.16, z + s * 0.436], [u + 0.2, y + 0.5 + ((i + 1) % 2) * 0.16, z + s * 0.436], [u, y + 0.5 + (i % 2) * 0.16, z + s * 0.436], { color: hex("#e8b050"), id: 180 }, [0, 0, s]);
  }
  mesh.box(x, y + 0.88, z, 1.8, 0.06, 0.94, { color: C.brass }, "");
  const steel: Look = { color: hex("#c3cbd9"), map: FINE_STROKES, id: mesh.freshId() };
  for (const sx of [-0.84, 0, 0.84]) for (const sz of [-0.42, 0.42]) mesh.bar([x + sx, y + 0.9, z + sz], [x + sx, y + 1.72, z + sz], 0.022, steel, 4);
  for (const sz of [-0.42, 0.42]) mesh.bar([x - 0.84, y + 1.3, z + sz], [x + 0.84, y + 1.3, z + sz], 0.014, steel, 4);
  mesh.box(x, y + 1.3, z, 1.62, 0.025, 0.4, steel, "");
  mesh.box(x, y + 1.72, z, 1.96, 0.1, 1.06, { color: hex("#d8c28f"), skin: Skin.wood }, "");
  for (const [i, tone] of ["#f3e6bd", "#8a5a3a", "#e8b050", "#b8423a"].entries()) {
    mesh.lathe(x - 0.6 + i * 0.4, y + 0.94, z, [[0.13, 0], [0.18, 0.18], [0.15, 0.2], [0, 0.32]], { color: hex(tone), glow: 0.55, map: FINE_STROKES }, 10);
  }
  for (let i = 0; i < 9; i++) mesh.lathe(x - 0.7 + i * 0.175, y + 1.325, z, [[0.04, 0], [0.07, 0.07], [0, 0.07]], { color: BOXES[i % BOXES.length]!, glow: 0.5 }, 7);
  lantern(mesh, x, y + 1.72, z + 0.3, 0.3, 2.6);
  scene.halos.push({ at: [x, y + 1.54, z + 0.3], size: 0.36, color: C.lit });
  for (const s of [-0.55, 0.55]) for (const dz of [-0.4, 0.4]) wheel(mesh, x + s, y, z + dz, Math.PI / 2, 0.24, 0, 0);
  mesh.wire([[x + 0.85, y + 0.8, z - 0.3], [x + 1.2, y + 0.88, z - 0.3], [x + 1.2, y + 0.88, z + 0.3], [x + 0.85, y + 0.8, z + 0.3]], 0.022, steel, 5);
}

/** Clay jars of drinking water left out for whoever is thirsty. */
function waterJars(mesh: PaintMesh): void {
  const { x, z } = PROPS.jars;
  const wood: Look = { color: C.wood, map: FINE_STROKES, id: mesh.freshId() };
  mesh.box(x, KERB + 0.46, z, 1.3, 0.06, 0.5, wood, "");
  mesh.standsAt(x, z, 0.6, 0.18, 0.35, 0.45);
  for (const sx of [-0.6, 0, 0.6]) for (const sz of [-0.2, 0.2]) {
    mesh.standsAt(x + sx, z + sz, 0.02, 0.02, 0.14, 0.4);
    mesh.bar([x + sx, KERB, z + sz], [x + sx, KERB + 0.48, z + sz], 0.028, wood, 4);
  }
  mesh.bar([x - 0.6, KERB + 0.2, z + 0.2], [x + 0.6, KERB + 0.2, z + 0.2], 0.02, wood, 4);
  for (const [i, s] of [-0.32, 0.32].entries()) {
    mesh.lathe(x + s, KERB + 0.44, z, [[0, 0], [0.1, 0.04], [0.21, 0.2], [0.24, 0.36], [0.2, 0.5], [0.11, 0.58], [0.1, 0.66], [0.14, 0.7], [0.11, 0.72], [0, 0.7]], { color: hex(i ? "#b56a45" : "#c47a50") }, 9);
  }
  mesh.lathe(x + 0.32, KERB + 1.15, z, [[0.13, 0], [0.13, 0.03], [0, 0.04]], { color: hex("#c3cbd9") }, 9);
}

/** A hobbyist's wooden pigeon loft on its lattice tower, high over the roofs. */
function pigeonLoft(mesh: PaintMesh): void {
  const { x, z, roofY } = PROPS.loft;
  const green: Look = { color: hex("#7fae8f"), skin: Skin.wood, map: FINE_STROKES };
  const high = 4.4;
  const corner = (sx: number, sz: number, t: number): Vec3 => {
    const r = 1.1 - 0.2 * t;
    return [x + sx * r, roofY + t * high, z + sz * r];
  };
  const around: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  around.forEach(([a, b], i) => {
    const [p, q] = around[(i + 1) % 4]!;
    mesh.bar(corner(a, b, 0), corner(a, b, 1), 0.07, green, 4);
    for (let k = 0; k < 3; k++) {
      mesh.bar(corner(a, b, k / 3), corner(p, q, (k + 1) / 3), 0.035, green, 4);
      mesh.bar(corner(p, q, k / 3), corner(a, b, (k + 1) / 3), 0.035, green, 4);
      mesh.bar(corner(a, b, (k + 1) / 3), corner(p, q, (k + 1) / 3), 0.045, green, 4);
    }
  });
  const y = roofY + high;
  mesh.box(x, y, z, 2.7, 0.14, 2.7, { color: hex("#5f8a72"), skin: Skin.wood }, "");
  mesh.box(x, y + 0.14, z, 2.3, 1.6, 2.3, { color: hex("#7fae8f"), skin: Skin.wood });
  for (const s of [-1, 1]) {
    for (const u of [-0.55, 0.55]) {
      mesh.box(x + u, y + 0.75, z + s * 1.16, 0.42, 0.46, 0.03, { color: hex("#2a2f55") });
      mesh.box(x + s * 1.16, y + 0.75, z + u, 0.03, 0.46, 0.42, { color: hex("#2a2f55") });
    }
    mesh.box(x, y + 0.36, z + s * 1.17, 2.3, 0.2, 0.03, { color: hex("#d9b56a") });
    mesh.box(x + s * 1.17, y + 0.36, z, 0.03, 0.2, 2.3, { color: hex("#d9b56a") });
  }
  mesh.box(x, y + 1.74, z, 2.7, 0.12, 2.7, { color: hex("#d9b56a"), skin: Skin.wood }, "");
  const bird = (bx: number, by: number, bz: number): void => {
    mesh.lathe(bx, by, bz, [[0, 0], [0.08, 0.04], [0.09, 0.12], [0.04, 0.2], [0.05, 0.24], [0, 0.29]], { color: hex("#d7dbe4") }, 7);
  };
  for (const [dx, dz] of [[-0.9, 1.25], [0.2, 1.28], [0.7, 1.24], [-1.25, 0.3], [1.26, -0.4]] as const) bird(x + dx, y + 0.14, z + dz);
}
