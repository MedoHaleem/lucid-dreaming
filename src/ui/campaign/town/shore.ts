import { dish } from "./buildings";
import { C, facade, type Side, type TownScene } from "./kit";
import { RIVER_X } from "./layout";
import { blend, FINE_STROKES, hex, random, scale, Skin, type Look, type PaintMesh, type Rgb, type Vec3 } from "./mesh";

/**
 * What is only ever seen from afar: the bridge, the boats, and the houses beyond the walkable town.
 * Sizes are in docs/campaign/reference/views: nile-bridge, felucca, nile-block and nile-shore.
 */

/** The river's surface. Sizes named `up` are measured from it. */
const WATER = -1.7;

/** The road over the river: its middle, its surface above the water, and where it meets the two banks. */
export const BRIDGE = { z: -104, up: 8.2, x: [-200, -40], span: 20 } as const;

/** Any flat piece, turned so that it faces `towards`. */
function plate(mesh: PaintMesh, a: Vec3, b: Vec3, c: Vec3, d: Vec3, towards: Vec3, look: Look): void {
  const [p, q] = [[c[0] - a[0], c[1] - a[1], c[2] - a[2]], [d[0] - b[0], d[1] - b[1], d[2] - b[2]]] as const;
  const facing = (p[1] * q[2] - p[2] * q[1]) * towards[0] + (p[2] * q[0] - p[0] * q[2]) * towards[1] + (p[0] * q[1] - p[1] * q[0]) * towards[2];
  if (facing >= 0) mesh.quad(a, b, c, d, look);
  else mesh.quad(d, c, b, a, look);
}

/** A post with a light on it, too far away for more. */
function farLamp(mesh: PaintMesh, x: number, foot: number, light: number, z: number, iron: Look, color: Rgb, size = 0.7): void {
  mesh.box(x, foot, z, 0.14, light - foot, 0.14, iron, "tb");
  mesh.box(x, light, z, size, size * 1.15, size, { color, glow: 2.4 }, "");
}

// ---------- The bridge ----------

/** Steel arches between stone piers, from quay to quay, and the road on land at both ends. */
export function bridge(mesh: PaintMesh): void {
  const { z, up, span, x: [west, east] } = BRIDGE;
  const y = (above: number): number => WATER + above;
  const stone: Look = { color: hex("#4a5a92"), skin: Skin.stone };
  const pale: Look = { color: hex("#6e7db4"), skin: Skin.stone };
  const road: Look = { color: hex("#5d6ca4"), skin: Skin.stone, id: mesh.freshId() };
  const steel: Look = { color: scale(C.metalDark, 1.5), id: mesh.freshId() };
  const iron: Look = { color: C.metal, id: mesh.freshId(), map: FINE_STROKES };
  const under = 7.45;
  const lamps = (x: number): void => {
    for (const s of [-1, 1]) farLamp(mesh, x, y(up), y(11.4), z + s * 3.4, iron, C.lit);
  };

  for (let x = west + span; x < east; x += span) {
    const foot: Look = { ...stone, id: mesh.freshId() };
    mesh.box(x, WATER, z, 2.4, 3.96, 5.6, foot, "tb");
    // Rounded against the current.
    for (const s of [-1, 1]) mesh.lathe(x, WATER, z + s * 2.8, [[1.2, 0], [1.2, 3.96]], { ...foot, map: FINE_STROKES }, 10);
    mesh.box(x, y(3.96), z, 2.7, 0.28, 8.2, pale, "");
    mesh.box(x, y(4.24), z, 1.7, under - 4.24, 7.2, stone, "tb");
    // A block above the pier breaks the railing and carries the lamp.
    for (const s of [-1, 1]) mesh.box(x, y(up), z + s * 3.52, 1.7, 1.1, 0.6, pale);
    lamps(x);
  }

  const soffit = (u: number): number => 6.51 - 2.26 * (u / 9) ** 2;
  const reach = span / 2 - 0.85;
  for (let from: number = west; from < east; from += span) {
    const middle = from + span / 2;
    mesh.box(middle, y(under), z, span, up - under, 7.6, road, "ew");
    for (const s of [-1, 1]) {
      const at = (u: number, above: number, front: number): Vec3 => [middle + u, y(above), z + s * front];
      const steps = 8;
      for (let i = 0; i < steps; i++) {
        const [a, b] = [(i / steps) * 2 * reach - reach, ((i + 1) / steps) * 2 * reach - reach];
        for (const [front, out] of [[3.45, s], [3.2, -s]] as const) {
          plate(mesh, at(a, soffit(a), front), at(b, soffit(b), front), at(b, soffit(b) + 0.58, front), at(a, soffit(a) + 0.58, front), [0, 0, out], steel);
        }
        plate(mesh, at(a, soffit(a), 3.2), at(b, soffit(b), 3.2), at(b, soffit(b), 3.45), at(a, soffit(a), 3.45), [0, -1, 0], steel);
      }
      for (let i = -8; i <= 8; i++) {
        const u = i * 1.05;
        mesh.twoSided(at(u - 0.11, soffit(u) + 0.55, 3.32), at(u + 0.11, soffit(u) + 0.55, 3.32), at(u + 0.11, under, 3.32), at(u - 0.11, under, 3.32), steel);
      }
      for (const above of [8.55, 9.11]) mesh.box(middle, y(above), z + s * 3.6, span, 0.09, 0.09, iron, "ewb");
      for (let i = 0; i < 8; i++) {
        const u = -8.75 + i * 2.5;
        mesh.twoSided(at(u - 0.07, up, 3.6), at(u + 0.07, up, 3.6), at(u + 0.07, 9.18, 3.6), at(u - 0.07, 9.18, 3.6), iron);
      }
    }
  }

  for (const x of [west, east]) {
    mesh.box(x, WATER, z, 3.2, up - 0.1, 8.6, stone);
    for (const s of [-1, 1]) mesh.box(x, y(up - 0.1), z + s * 4.05, 3.2, 1.2, 0.5, pale);
    lamps(x);
  }

  // On land: level to the houses, then down to the street behind them; across the river it runs on between them.
  const land = (points: readonly (readonly [x: number, up: number])[]): void => {
    for (let i = 0; i < points.length - 1; i++) {
      const [[x0, u0], [x1, u1]] = [points[i]!, points[i + 1]!];
      plate(mesh, [x0, y(u0), z - 3.7], [x1, y(u1), z - 3.7], [x1, y(u1), z + 3.7], [x0, y(u0), z + 3.7], [0, 1, 0], road);
      for (const s of [-1, 1]) {
        const wall = z + s * 3.7;
        mesh.twoSided([x0, WATER, wall], [x1, WATER, wall], [x1, y(u1 + 0.95), wall], [x0, y(u0 + 0.95), wall], road);
      }
    }
  };
  land([[east, up], [-20, up], [40, 2.6]]);
  land([[-250, up], [-225, up], [west, up]]);
  for (const x of [-24, -220]) lamps(x);
}

// ---------- Boats ----------

/** Where a boat is cut across: metres towards the bow, half its width at the rail, the rail above the water, half its width at the water, and how much further on the rail is than the water below it. */
type Station = readonly [along: number, rail: number, high: number, water: number, rake?: number];
/** Metres towards the bow at a height: the ends lean out, in a curve. */
const lengthwise = ([along, , high, , rake = 0]: Station, up: number): number => along - rake * Math.max(0, 1 - up / high) ** 1.7;
/** A point of the boat: to its side, above the water, towards the bow. */
type Aboard = (side: number, up: number, along: number) => Vec3;

const aboard = (x: number, z: number, heading: number): Aboard => {
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  return (side, up, along) => [x + side * c + along * s, WATER + up, z - side * s + along * c];
};

/** Rounded sides in bands of paint, listed from the rail down by where each ends below it; the last colour goes on to the water. */
function hull(mesh: PaintMesh, at: Aboard, stations: readonly Station[], bands: readonly (readonly [below: number, color: Rgb])[], side: Rgb, within: Rgb, rail: number, top: Rgb): void {
  const looks = [...bands.map(([, color]) => color), side].map((color): Look => ({ color, id: mesh.freshId(), map: FINE_STROKES }));
  const inside: Look = { color: within, id: mesh.freshId(), map: FINE_STROKES };
  const wood: Look = { color: top, id: mesh.freshId(), map: FINE_STROKES };
  /** Half the width at a height: widest just under the rail, and drawn in towards the water. */
  const half = ([, w, high, water]: Station, up: number): number => {
    const turn = high * 0.42;
    return up > turn ? w * (0.94 + (0.06 * (up - turn)) / (high - turn)) : water + ((w * 0.94 - water) * Math.max(0, up)) / turn;
  };
  const down = (one: Station): number[] => [one[2], ...bands.map(([below]) => one[2] - below), one[2] * 0.42, -0.05];
  const out = (a: Station, b: Station, s: number): Vec3 => {
    const [p, q] = [at(s, 0, (a[0] + b[0]) / 2), at(0, 0, (a[0] + b[0]) / 2)];
    return [p[0] - q[0], 0, p[2] - q[2]];
  };
  for (let i = 0; i < stations.length - 1; i++) {
    const [a, b] = [stations[i]!, stations[i + 1]!];
    const [from, to] = [down(a), down(b)];
    for (const s of [-1, 1]) {
      const away = out(a, b, s);
      for (let k = 0; k < from.length - 1; k++) {
        const look = looks[Math.min(k, looks.length - 1)]!;
        plate(mesh, at(s * half(a, from[k]!), from[k]!, lengthwise(a, from[k]!)), at(s * half(b, to[k]!), to[k]!, lengthwise(b, to[k]!)), at(s * half(b, to[k + 1]!), to[k + 1]!, lengthwise(b, to[k + 1]!)), at(s * half(a, from[k + 1]!), from[k + 1]!, lengthwise(a, from[k + 1]!)), away, look);
      }
      const inner = ([, w]: Station): number => Math.max(0, w - rail);
      plate(mesh, at(s * inner(a), a[2], a[0]), at(s * inner(b), b[2], b[0]), at(s * b[3] * 0.8, 0.12, lengthwise(b, 0.12)), at(s * a[3] * 0.8, 0.12, lengthwise(a, 0.12)), [-away[0], 0, -away[2]], inside);
      plate(mesh, at(s * a[1], a[2], a[0]), at(s * b[1], b[2], b[0]), at(s * inner(b), b[2], b[0]), at(s * inner(a), a[2], a[0]), [0, 1, 0], wood);
    }
    plate(mesh, at(-a[3] * 0.8, 0.12, lengthwise(a, 0.12)), at(a[3] * 0.8, 0.12, lengthwise(a, 0.12)), at(b[3] * 0.8, 0.12, lengthwise(b, 0.12)), at(-b[3] * 0.8, 0.12, lengthwise(b, 0.12)), [0, 1, 0], inside);
  }
  // A flat stern, where the boat does not end in a point.
  const last = stations[0]!;
  if (last[1] < 0.3) return;
  const levels = [last[2], last[2] * 0.42, -0.05];
  const ahead = at(0, 0, last[0] + 1);
  const here = at(0, 0, last[0]);
  for (const [k, facing] of [[0, -1], [1, -1], [0, 1], [1, 1]] as const) {
    const [hi, lo] = [levels[k]!, levels[k + 1]!];
    plate(mesh, at(-half(last, hi), hi, lengthwise(last, hi)), at(half(last, hi), hi, lengthwise(last, hi)), at(half(last, lo), lo, lengthwise(last, lo)), at(-half(last, lo), lo, lengthwise(last, lo)),
      [(ahead[0] - here[0]) * facing, 0, (ahead[2] - here[2]) * facing], facing < 0 ? looks.at(-1)! : inside);
  }
}

const FELUCCA: readonly Station[] = [
  [-4.2, 0.95, 1.12, 0.62, -0.18], [-3, 1.28, 0.92, 1], [-1, 1.5, 0.8, 1.24], [1, 1.46, 0.82, 1.18], [2.7, 1.08, 1.02, 0.74], [3.9, 0.52, 1.32, 0.24, 0.45], [4.6, 0.06, 1.6, 0.03, 0.95],
];

export function felucca(mesh: PaintMesh, x: number, z: number, heading: number): void {
  const at = aboard(x, z, heading);
  hull(mesh, at, FELUCCA, [[0.08, C.wood], [0.22, C.shutterPale], [0.34, hex("#a4493a")]], hex("#5a4a6a"), hex("#4a3a4c"), 0.12, scale(C.wood, 1.25));
  const wood: Look = { color: C.wood, id: mesh.freshId() };
  const rope: Look = { color: C.woodDark, id: mesh.freshId() };
  const bow = FELUCCA.at(-1)!;
  mesh.wire([...[-0.05, 0.3, 0.8, 1.6].map((up) => at(0, up, lengthwise(bow, up))), at(0, 2, 4.85)], 0.08, wood, 4);
  mesh.twoSided(at(0, -0.1, -4), at(0, 1.45, -4.2), at(0, 1.45, -4.46), at(0, -0.1, -4.72), wood);
  mesh.bar(at(0, 1.42, -4.4), at(0, 1.3, -3.3), 0.03, wood, 4);
  for (const [along, wide, high] of [[-2.4, 2.4, 0.62], [-0.6, 2.7, 0.55], [2.1, 2.1, 0.68]] as const) {
    const [px, py, pz] = at(0, high, along);
    mesh.turnedBox(px, py, pz, wide, 0.06, 0.28, heading, wood);
  }
  const masthead = at(0, 7.7, 1.4);
  mesh.bar(at(0, 0.1, 1.4), masthead, 0.1, wood);
  // A long slanted yard carries the sail, its high end over the stern.
  const [low, middle, high] = [at(0, 1.3, 5.2), at(0, 8.25, 0.4), at(0, 15.2, -4.4)];
  mesh.bar(low, middle, 0.09, wood);
  mesh.bar(at(0, 8.05, 0.54), high, 0.06, wood);
  // Only on the side away from the swelling sail.
  mesh.bar(masthead, at(-1.45, 0.8, -0.4), 0.02, rope, 3);
  mesh.bar(at(0, 2.5, -3.1), at(0.4, 1.1, -4.1), 0.02, rope, 3);
  // Pale cloth holds the light of the sky, whichever way it faces. It is sewn from strips.
  const cloth = hex("#a99fb4");
  const ids = [mesh.freshId(), mesh.freshId()];
  const belly = (t: number, u: number): Vec3 => {
    const top = [14.8 * t + 1.6 * (1 - t), -4.2 * t + 4.9 * (1 - t)] as const;
    const foot = [1.6 + 0.9 * t, -3.1 * t + 4.9 * (1 - t)] as const;
    const swell = Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, t * 1.15)) * 1.3;
    return at(swell, top[0] + (foot[0] - top[0]) * u, top[1] + (foot[1] - top[1]) * u);
  };
  const strips = 7;
  for (let i = 0; i < strips; i++) for (let j = 0; j < 4; j++) {
    const [t0, t1, u0, u1] = [i / strips, (i + 1) / strips, j / 4, (j + 1) / 4];
    mesh.twoSided(belly(t0, u1), belly(t1, u1), belly(t1, u0), belly(t0, u0), { color: scale(cloth, i % 2 ? 0.8 : 1.12), glow: 0.34, id: ids[i % 2]! });
  }
  const [lx, , lz] = at(0, 0, -3);
  mesh.box(lx, -0.6, lz, 0.3, 0.35, 0.3, { color: C.lit, glow: 2.6 });
}

const ROWING: readonly Station[] = [
  [-1.7, 0.05, 0.62, 0.03, -0.22], [-1.35, 0.32, 0.51, 0.18, -0.1], [-0.7, 0.55, 0.41, 0.38], [0, 0.62, 0.38, 0.44], [0.7, 0.55, 0.41, 0.38], [1.35, 0.32, 0.51, 0.18, 0.1], [1.7, 0.05, 0.62, 0.03, 0.22],
];

/** Tied to the river wall, with its oars laid in. */
export function rowingBoat(mesh: PaintMesh, x: number, z: number, color: Rgb): void {
  const at = aboard(x, z, 0);
  hull(mesh, at, ROWING, [[0.15, color]], scale(color, 0.72), hex("#4a3a4c"), 0.06, C.shutterPale);
  const wood: Look = { color: C.wood, id: mesh.freshId(), map: FINE_STROKES };
  for (const s of [-1, 1]) mesh.wire([0, 0.25, 0.62, 0.72].map((up) => at(0, up, s * lengthwise(ROWING.at(-1)!, up))), 0.05, wood, 4);
  for (const [along, wide] of [[-0.75, 0.92], [0, 1.06], [0.75, 0.92]] as const) mesh.box(x, WATER + 0.26, z + along, wide, 0.04, 0.22, wood, "");
  const oar: Look = { color: scale(C.cane, 0.9), id: mesh.freshId(), map: FINE_STROKES };
  for (const s of [-1, 1]) {
    mesh.bar(at(s * 0.2, 0.34, -1), at(s * 0.26, 0.36, 0.9), 0.02, oar, 4);
    mesh.box(x + s * 0.27, WATER + 0.35, z + 1.1, 0.12, 0.02, 0.42, oar, "");
  }
  mesh.wire([at(0, 0.7, 1.73), at(0.5, 0.75, 2.1), [RIVER_X - 0.62, 0.1, z + 2.4]], 0.012, { color: C.cane }, 3);
}

// ---------- Houses ----------

/** A stair hut and a water tank, `y` being the roof. Only from close by do the tank's `legs` show. */
function onTheRoof(mesh: PaintMesh, x: number, y: number, z: number, tone: Rgb, hut: boolean, legs = false): void {
  if (hut) mesh.box(x, y, z, 3, 2.6, 3.2, { color: scale(tone, 0.85), skin: Skin.plaster });
  const steel: Look = { color: C.metal, map: FINE_STROKES, id: mesh.freshId() };
  if (legs) {
    mesh.box(x, y + 0.5, z + 3.4, 1.3, 0.1, 1.3, steel, "");
    for (const [dx, dz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]] as const) mesh.box(x + dx, y, z + 3.4 + dz, 0.1, 0.5, 0.1, steel, "tb");
  } else mesh.box(x, y, z + 3.4, 0.9, 0.6, 0.9, steel, "tb");
  mesh.lathe(x, y + 0.6, z + 3.4, [[0.8, 0], [0.8, 1.6], [0, 1.9]], { color: scale(C.metal, 1.25), map: FINE_STROKES }, legs ? 8 : 6);
}

/** Floor lines, balconies and a fuller roof for one house across the river. `columns` windows stand 2.1 m apart in rows of 3 m from 2.4 m up. */
export function farHouse(mesh: PaintMesh, front: number, z: number, wide: number, high: number, columns: number, tone: Rgb, next: () => number): void {
  const line: Look = { color: scale(tone, 1.35), id: mesh.freshId() };
  const balcony: Look = { color: scale(tone, 1.2), id: mesh.freshId() };
  const shadow: Look = { color: scale(tone, 0.45), id: mesh.freshId() };
  const [z0, z1] = [z - wide / 2, z + wide / 2];
  const first = Math.floor(next() * Math.min(2, columns));
  const others = [first, columns - 1 - first].filter((i, k, all) => all.indexOf(i) === k);
  for (let y = 5.4; y < high - 1.6; y += 3) {
    mesh.quad([front + 0.12, y - 0.85, z1], [front + 0.12, y - 0.85, z0], [front + 0.12, y - 0.55, z0], [front + 0.12, y - 0.55, z1], line);
    for (const i of others) {
      const at = z + (i - (columns - 1) / 2) * 2.1;
      // Of its two ends only the one towards the town can be seen.
      mesh.box(front + 0.6, y - 0.5, at, 1.2, 0.85, 1.9, balcony, z < 0 ? "bwtn" : "bwts");
      mesh.quad([front + 0.14, y - 0.5, at - 0.95], [front + 1.2, y - 0.5, at - 0.95], [front + 1.2, y - 0.5, at + 0.95], [front + 0.14, y - 0.5, at + 0.95], shadow, [0, -1, 0]);
    }
  }
  mesh.box(front - 7, high, z, 14.4, 0.7, wide + 0.4, { color: scale(tone, 1.1) }, "w");
  onTheRoof(mesh, front - 2.4 - next() * 2, high + 0.7, z + (next() - 0.5) * (wide - 6) - 1.7, tone, next() > 0.5);
}

/** What the plain blocks behind the town lack. Their windows are 1.1 by 1.4 m, 2.8 m apart in rows of 3 m from 1.2 m up. */
export function blockDetails(scene: TownScene, mesh: PaintMesh, x: number, z: number, w: number, d: number, high: number, tone: Rgb, side: Side): void {
  const f = facade({ ...scene, mesh }, { x: [x - w / 2, x + w / 2], z: [z - d / 2, z + d / 2] }, side);
  const columns: number[] = [];
  for (let u = 1.5; u < f.len - 1; u += 2.8) columns.push(u);
  const sill: Look = { color: scale(tone, 1.45), id: mesh.freshId() };
  const ends = side === "north" || side === "south" ? "ew" : "ns";
  const balcony: Look = { color: scale(tone, 1.2), skin: Skin.plaster, id: mesh.freshId() };
  for (let y = 4.2; y < high - 1.5; y += 3) for (const [i, u] of columns.entries()) {
    if (i === 1 || i === columns.length - 2) f.box(u, y - 0.86, 0, 2.5, 0.95, 1.1, balcony);
    else f.box(u, y - 0.14, 0, 1.4, 0.12, 0.2, sill, `b${ends}`);
  }
  // The end that the riverside walk looks at.
  if (x < -23) {
    const end = facade({ ...scene, mesh }, { x: [x - w / 2, x + w / 2], z: [z - d / 2, z + d / 2] }, "west");
    const next = random(Math.round(Math.abs(z)));
    for (let y = 1.2; y < high - 1.5; y += 3) for (const u of [end.len * 0.27, end.len * 0.73]) {
      end.panel(u - 0.6, u + 0.6, y, y + 1.6, 0.05, next() < 0.2 ? { color: C.lit, glow: 0.8 } : { color: scale(C.glass, 1.4), id: 253 });
    }
  }
  rim(mesh, x, high, z, w, d, { color: scale(tone, 1.1), skin: Skin.brick });
  onTheRoof(mesh, x + w * 0.22, high, z - 1.6, tone, true, true);
}

/** A low wall round a flat roof, `y` being the roof. It stands out a little, so it starts below the edge and is closed underneath. */
function rim(mesh: PaintMesh, x: number, y: number, z: number, w: number, d: number, own: Look): void {
  const look: Look = { ...own, id: mesh.freshId() };
  for (const s of [-1, 1]) {
    mesh.box(x, y - 0.2, z + s * (d / 2 - 0.05), w + 0.3, 1.2, 0.3, look, "");
    mesh.box(x + s * (w / 2 - 0.05), y - 0.2, z, 0.3, 1.2, d - 0.4, look, "ns");
  }
}

/** A house on our own bank beyond the town. Its front looks over the river; the side towards the town has windows where no other house hides it. */
function shoreHouse(scene: TownScene, mesh: PaintMesh, z: number, wide: number, floors: number, open: boolean, next: () => number): void {
  const [x0, x1] = [-30, -18];
  const x = (x0 + x1) / 2;
  const high = 3.6 + 3 * floors;
  const tone = blend(hex("#4f5686"), hex("#7a6078"), next());
  const towards = z < 0 ? "south" : "north";
  const unseen = z < 0 ? "en" : "es";
  mesh.box(x, 0, z, x1 - x0, high, wide, { color: tone, skin: Skin.plaster }, `b${unseen}`);
  const line: Look = { color: scale(tone, 1.3), id: mesh.freshId() };
  const balcony: Look = { color: scale(tone, 1.18), skin: Skin.plaster, id: mesh.freshId() };
  const frame: Look = { color: scale(tone, 1.45), id: mesh.freshId() };
  for (let k = 0; k < floors; k++) mesh.box(x, 3.45 + k * 3, z, x1 - x0 + 0.24, 0.3, wide + 0.24, line, `t${unseen}`);
  const pane = (): Look => (next() < 0.34 ? { color: next() > 0.2 ? C.lit : C.cool, glow: 0.7 + next() * 0.35 } : { color: scale(C.glass, 1.4), id: 253 });
  for (const side of open ? (["west", towards] as const) : (["west"] as const)) {
    const f = facade({ ...scene, mesh }, { x: [x0, x1], z: [z - wide / 2, z + wide / 2] }, side);
    const count = side === "west" ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const u = (f.len * (i + 0.5)) / count;
      for (let k = 0; k < floors; k++) {
        const y = 4.7 + k * 3;
        f.panel(u - 0.6, u + 0.6, y, y + 1.5, 0.05, pane());
        if (side === "west" && i % 2) f.box(u, y - 0.92, 0, 2.6, 1, 1.1, balcony, "t");
      }
      if (side !== "west") continue;
      f.panel(u - 1.5, u + 1.5, 0.1, 2.8, 0.05, next() < 0.34 ? { color: C.litWarm, glow: 0.8 } : { color: scale(C.shutterGreen, 0.7), id: mesh.freshId() });
      f.box(u, 2.8, 0, 3.2, 0.32, 0.3, frame, "tns");
    }
  }
  rim(mesh, x, high, z, x1 - x0, wide, { color: scale(tone, 1.1), skin: Skin.plaster });
  onTheRoof(mesh, x0 + 3 + next() * 3, high, z - 2 + next() * 2, tone, true);
  if (Math.abs(z) < 80) dish(mesh, x0 + 1.2, high, z + (next() - 0.5) * (wide - 4), 0.7);
}

// ---------- The banks ----------

/** A palm of a few strokes, for places nobody comes near. */
function farPalm(mesh: PaintMesh, x: number, z: number, high: number, next: () => number): void {
  const bark: Look = { color: C.trunk, id: mesh.freshId() };
  const bend = (next() - 0.5) * 1.2;
  mesh.bar([x, -0.05, z], [x + bend, high, z], 0.18, bark, 4);
  const ids = [mesh.freshId(), mesh.freshId()];
  const count = 10;
  for (let i = 0; i < count; i++) {
    const turn = i * 2.4 + next() * 0.4;
    const [dx, dz] = [Math.cos(turn), Math.sin(turn)];
    const [long, lift] = [2.5 + next() * 0.7, 0.9 - (i / count) * 1.3];
    const rib = (t: number, side: number): Vec3 => [x + bend + dx * long * t - dz * side, high + lift * 2.2 * t - 2.1 * t * t, z + dz * long * t + dx * side];
    const look: Look = { color: blend(C.leafDark, i % 3 ? C.leaf : C.leafLit, 0.5 + next() * 0.4), id: ids[i % 2]!, map: FINE_STROKES };
    mesh.twoSided(rib(0, -0.12), rib(0, 0.12), rib(0.55, 0.42), rib(0.55, -0.42), look);
    const [a, b, tip] = [rib(0.55, -0.42), rib(0.55, 0.42), rib(1, 0)];
    mesh.tri(a, b, tip, [0, 1, 0], [0, 1, 0], [0, 1, 0], look);
    mesh.tri(tip, b, a, [0, -1, 0], [0, -1, 0], [0, -1, 0], look);
  }
}

const NORTH: readonly (readonly [z: number, wide: number, floors: number])[] = [[-60, 13, 7], [-75, 14, 5], [-90, 12, 8], [-119, 14, 6], [-135, 15, 9], [-152, 16, 6], [-172, 18, 8]];
const SOUTH: readonly (readonly [z: number, wide: number, floors: number])[] = [[62, 14, 6], [79, 14, 4], [97, 15, 7], [116, 14, 5], [136, 16, 8]];

/** Our own bank goes on past the town, with its wall, its palms and its houses. */
export function nearBank(scene: TownScene, mesh: PaintMesh): void {
  const next = random(58);
  const stone: Look = { color: hex("#77719a"), skin: Skin.stone };
  const iron: Look = { color: C.metalDark, id: mesh.freshId(), map: FINE_STROKES };
  for (const s of [-1, 1]) {
    mesh.box(RIVER_X - 0.3, WATER, s * 130, 0.62, 1 - WATER, 179.9, { ...stone, id: mesh.freshId() });
    mesh.box(RIVER_X - 0.3, 1, s * 130, 0.8, 0.14, 179.9, { ...stone, color: scale(stone.color, 1.2), id: mesh.freshId() }, "");
    for (let z = 50; z < 190; z += 16) if (Math.abs(s * z - BRIDGE.z) > 6) farLamp(mesh, RIVER_X + 1.2, -0.05, 4, s * z, iron, C.litWarm, 0.5);
    for (let z = 58; z < 190; z += z < 100 ? 14 : 28) if (Math.abs(s * z - BRIDGE.z) > 7) farPalm(mesh, -34.2, s * z, 7 + next() * 3, next);
  }
  // The first house on either side of the town, and the one across the bridge's road.
  const seen = [NORTH[0], NORTH[3], SOUTH[0]];
  for (const house of [...NORTH, ...SOUTH]) shoreHouse(scene, mesh, ...house, seen.includes(house), next);
}

/** The far shore's walk, its wall and its trees. `lamps` are where its lamps stand. */
export function farShore(mesh: PaintMesh, lamps: readonly number[]): void {
  const next = random(31);
  const wall: Look = { color: hex("#3b4b82"), skin: Skin.stone, id: mesh.freshId() };
  mesh.box(-197.4, WATER, 0, 5.4, 2.7, 439, wall);
  mesh.box(-194.6, 0.7, 0, 0.7, 0.7, 439, { color: hex("#5566a0"), skin: Skin.stone, id: mesh.freshId() }, "");
  const iron: Look = { color: C.metalDark, id: mesh.freshId() };
  for (const z of lamps) {
    mesh.box(-198, 1, z, 0.16, 2, 0.16, iron, "tb");
    const at = z + 5 + next() * 4;
    if (next() < 0.25 || Math.abs(at - BRIDGE.z) < 8) continue;
    const [r, high] = [1.5 + next() * 1.1, 2.2 + next() * 1.4];
    const crown: Look = { color: blend(hex("#17324a"), hex("#2f5d4a"), 0.3 + next() * 0.6), skin: Skin.foliage, map: FINE_STROKES };
    mesh.box(-196.2, 1, at, 0.3, 1.2, 0.3, { color: C.trunk }, "tbw");
    mesh.lathe(-196.2, 1.9, at, [[0, 0], [r, high * 0.35], [r * 0.75, high * 0.75], [0, high]], crown, 7);
  }
}
