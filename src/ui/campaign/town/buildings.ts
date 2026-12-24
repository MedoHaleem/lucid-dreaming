import { bush, C, BOXES, CLOTHS, facade, WALLS, type Facade, type House, type Side, type TownScene } from "./kit";
import { AWNING_POSTS, buildingHeight, FLOOR, groundY, KERB, SHOP_FLOOR, type Building, type Shop } from "./layout";
import {
  blend, cross, EDGE_ON, FINE_STROKES, hex, LONG_STROKES, norm, random, sagging, scale, Skin, STRIDE, type Look, type PaintMesh, type Rgb, type Vec3,
} from "./mesh";

/** Apartment blocks: lit rooms at street level, shutters and balconies above, tanks and dishes on the roof. */

/** Shops with a room behind the wall: how high the opening is and how deep the room. */
const ROOMS: Partial<Record<Shop["kind"], { high: number; deep: number }>> = {
  open: { high: 2.72, deep: 1.7 }, pharmacy: { high: 2.66, deep: 2.3 }, ahwa: { high: 3, deep: 2.6 },
};
const BROWN = hex("#7a5236");

/** How thick the concrete pillars on the corners of the houses are. */
export const PILLAR = 0.43;
/** The hut over the stairs on every roof. */
export const HUT = { x: 2.6, z: 2.8, high: 2.3 } as const;

export function building(scene: TownScene, b: Building): void {
  const { mesh } = scene;
  const next = random(b.seed);
  const [x0, x1] = b.x;
  const [z0, z1] = b.z;
  const [cx, cz, w, d] = [(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0];
  const top = buildingHeight(b);
  const wall = WALLS[b.wall];
  const body: Look = { color: wall.color, skin: wall.skin, id: mesh.freshId() };
  const redFrom = b.redTop ? top - FLOOR : top;
  mesh.box(cx, 0, cz, w, redFrom, d, body, `bt${b.front[0]}`);
  frontWall(facade(scene, b, b.front), b, redFrom, body);
  if (b.redTop) mesh.box(cx, redFrom, cz, w - 0.1, FLOOR, d - 0.1, { color: WALLS.redbrick.color, skin: Skin.brick }, "bt");
  // Concrete floor slabs show on the outside of most Cairo blocks. Next-door slabs overlap, so every other house has smaller ones.
  const slim = (b.seed % 2) * 0.02;
  for (let f = 1; f <= b.floors; f++) {
    const y = SHOP_FLOOR + FLOOR * (f - 1);
    mesh.box(cx, y - 0.16, cz, w + 0.14 - slim, 0.26, d + 0.14 - slim, { color: scale(C.concrete, 0.9 + next() * 0.25), skin: Skin.stone }, "");
  }
  for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) {
    // Where neighbours share a corner their two pillars are painted as one. All others keep an id of their own.
    const own = mesh.freshId();
    const near = (far: number): typeof scene.pillars => scene.pillars.filter((p) => Math.abs(p.x - px) < far && Math.abs(p.z - pz) < far);
    let id = near(PILLAR)[0]?.id ?? own;
    if (id === own) while (near(30).some((p) => p.id === id)) id = mesh.freshId();
    scene.pillars.push({ x: px, z: pz, id });
    mesh.box(px, 0, pz, PILLAR, top, PILLAR, { color: C.concrete, skin: Skin.stone, id }, "bt");
  }
  const { hut, onRoof } = roof(scene, b, next);
  shopfronts(scene, b, next);
  const placed: Pick<House, "bays" | "units"> = { bays: [], units: [] };
  upperFloors(scene, b, b.front, next, true, placed);
  for (const side of b.sides ?? []) upperFloors(scene, b, side, next, false, placed);
  const drain = pipework(facade(scene, b, b.front), b, next);
  scene.houses.push({ b, hut, onRoof, drain, ...placed });
}

/** The street wall, with holes where the rooms are. */
function frontWall(f: Facade, b: Building, top: number, look: Look): void {
  let from = 0;
  for (const shop of [...b.shops].sort((p, q) => p.at - q.at)) {
    const room = ROOMS[shop.kind];
    if (!room) continue;
    const [u0, u1] = [shop.at - shop.width / 2, shop.at + shop.width / 2];
    f.panel(from, u0, 0, SHOP_FLOOR, 0, look);
    f.panel(u0, u1, KERB + room.high, SHOP_FLOOR, 0, look);
    f.panel(u0, u1, 0, KERB, 0, look);
    from = u1;
  }
  f.panel(from, f.len, 0, SHOP_FLOOR, 0, look);
  if (top > SHOP_FLOOR) f.panel(0, f.len, SHOP_FLOOR, top, 0, look);
}

/** Drains, cables and meters, which every real wall here collects. */
function pipework(f: Facade, b: Building, next: () => number): House["drain"] {
  const top = buildingHeight(b);
  const drain: Look = { color: next() > 0.5 ? hex("#7f8bb0") : hex("#8a6a58"), map: FINE_STROKES, id: f.mesh.freshId() };
  const u = next() > 0.5 ? 0.42 : f.len - 0.42;
  f.mesh.bar(f.at(u, KERB + 0.2, 0.12), f.at(u, top + 0.1, 0.12), 0.055, drain, 6);
  f.mesh.bar(f.at(u, KERB + 0.22, 0.12), f.at(u, KERB + 0.04, 0.34), 0.055, drain, 6);
  for (let y = 1.4; y < top; y += 1.9) f.box(u, y, 0, 0.17, 0.06, 0.19, { color: C.metal });
  const cable: Look = { color: C.metalDark, map: FINE_STROKES, id: f.mesh.freshId() };
  for (let k = 0; k < 2; k++) {
    const y = SHOP_FLOOR - 0.24 - k * 0.07;
    f.mesh.wire(sagging(f.at(0.2, y, 0.05 + k * 0.03), f.at(f.len - 0.2, y - 0.05, 0.05 + k * 0.03), 0.09 + next() * 0.08, 7), 0.013, cable, 3);
  }
  // Dishes on brackets, each with its own loop of wire.
  for (let i = 0; i < 2; i++) {
    const [du, dy] = [f.len * (0.2 + next() * 0.6), SHOP_FLOOR + 0.6 + next() * (top - SHOP_FLOOR - 1.6)];
    const p = f.at(du, dy, 0.42);
    dish(f.mesh, p[0], dy, p[2], 0.3 + next() * 0.1);
    f.mesh.bar(f.at(du, dy, 0), p, 0.02, { color: C.metal, map: FINE_STROKES }, 4);
    f.mesh.wire(sagging(p, f.at(Math.min(f.len - 0.3, du + 2.4), dy + 0.5 - next(), 0.04), 0.35 + next() * 0.3, 7), 0.011, cable, 3);
  }
  const door = b.shops.find((shop) => shop.kind === "door");
  if (door) for (let i = 0; i < 3; i++) {
    const at = door.at + door.width / 2 + 0.42 + (i % 2) * 0.3;
    f.box(at, 1.5 + Math.floor(i / 2) * 0.42, 0, 0.24, 0.34, 0.12, { color: hex("#9aa3bd") });
    f.box(at, 1.66 + Math.floor(i / 2) * 0.42, 0.12, 0.13, 0.1, 0.01, { color: C.metalDark });
  }
  return { u, look: drain };
}

function roof(scene: TownScene, b: Building, next: () => number): Pick<House, "hut" | "onRoof"> {
  const { mesh } = scene;
  const top = buildingHeight(b);
  const [x0, x1] = b.x;
  const [z0, z1] = b.z;
  const lip: Look = { color: scale(WALLS[b.redTop ? "redbrick" : b.wall].color, 0.92), skin: WALLS[b.wall].skin };
  const high = 0.8;
  mesh.box((x0 + x1) / 2, top, z0 + 0.1, x1 - x0, high, 0.2, lip);
  mesh.box((x0 + x1) / 2, top, z1 - 0.1, x1 - x0, high, 0.2, lip);
  mesh.box(x0 + 0.1, top, (z0 + z1) / 2, 0.2, high, z1 - z0 - 0.4, lip);
  mesh.box(x1 - 0.1, top, (z0 + z1) / 2, 0.2, high, z1 - z0 - 0.4, lip);
  mesh.quad([x0, top + 0.02, z1], [x1, top + 0.02, z1], [x1, top + 0.02, z0], [x0, top + 0.02, z0], { color: C.concrete, id: mesh.freshId() }, [0, 1, 0]);
  const rebar: Look = { color: C.rust, map: FINE_STROKES };
  if (b.redTop) {
    for (const [px, pz] of [[x0 + 0.2, z0 + 0.2], [x1 - 0.2, z0 + 0.2], [x0 + 0.2, z1 - 0.2], [x1 - 0.2, z1 - 0.2]] as const) {
      mesh.box(px, top, pz, 0.36, 1.05, 0.36, { color: C.concrete, skin: Skin.stone });
      for (const [dx, dz] of [[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1], [0.1, 0.1]] as const) {
        mesh.bar([px + dx, top + 1, pz + dz], [px + dx * (1 + next()), top + 1.75 + next() * 0.4, pz + dz * (1 + next())], 0.014, rebar, 3);
      }
    }
  }
  const frontZ = b.front === "south" ? z1 : z0;
  const inward = b.front === "south" ? -1 : 1;
  const spot = (): [number, number] => [x0 + 1.4 + next() * (x1 - x0 - 2.8), frontZ + inward * (1 + next() * 2.4)];
  const onRoof: House["onRoof"] = [];
  const dishes = 2 + Math.floor(next() * 3);
  for (let i = 0; i < dishes; i++) {
    const [x, z] = spot();
    const size = 0.42 + next() * 0.24;
    dish(mesh, x, top, z, size);
    onRoof.push({ x, z, wide: size, deep: size });
  }
  const [tx, tz] = spot();
  const tanks = { x: Math.min(Math.max(tx, x0 + 1.6), x1 - 1.6), z: tz + inward * 0.5, wide: 1.15, deep: 0.7 };
  waterTanks(mesh, tanks.x, top, tanks.z, next);
  const mast = { x: x0 + 0.8 + next() * (x1 - x0 - 1.6), z: frontZ + inward * (0.6 + next()), wide: 0.05, deep: 0.05 };
  aerial(mesh, mast.x, top, mast.z, next);
  onRoof.push(tanks, mast);
  // The hut over the stairs.
  const hx = next() > 0.5 ? x0 + 2 : x1 - 2;
  const hz = (z0 + z1) / 2;
  mesh.box(hx, top, hz, HUT.x, HUT.high, HUT.z, { color: WALLS.brick.color, skin: Skin.brick });
  return { hut: { x: hx, z: hz }, onRoof };
}

/** Water is stored on every roof, in pairs of ribbed tanks on a steel stand. */
function waterTanks(mesh: PaintMesh, x: number, y: number, z: number, next: () => number): void {
  const steel: Look = { color: C.metal, map: FINE_STROKES, id: mesh.freshId() };
  const color = next() > 0.4 ? hex("#5f7fae") : hex("#a9b4cc");
  for (const s of [-0.56, 0.56]) {
    const ribs: [number, number][] = [[0.5, 0]];
    for (let i = 0; i < 4; i++) ribs.push([0.5, 0.1 + i * 0.27], [0.53, 0.14 + i * 0.27], [0.53, 0.2 + i * 0.27], [0.5, 0.24 + i * 0.27]);
    mesh.lathe(x + s, y + 0.8, z, [...ribs, [0.5, 1.14], [0.36, 1.28], [0.16, 1.32], [0.16, 1.38], [0, 1.39]], { color: scale(color, s < 0 ? 1 : 0.88) }, 12);
    for (const [dx, dz] of [[-0.36, -0.36], [0.36, 0.36], [-0.36, 0.36], [0.36, -0.36]] as const) mesh.bar([x + s + dx, y, z + dz], [x + s + dx, y + 0.8, z + dz], 0.03, steel, 4);
  }
  mesh.box(x, y + 0.74, z, 2.2, 0.06, 1.06, steel, "");
  mesh.wire([[x + 0.56, y + 0.86, z + 0.5], [x + 0.56, y + 0.86, z + 0.62], [x + 0.56, y + 0.05, z + 0.62]], 0.025, steel, 4);
}

function aerial(mesh: PaintMesh, x: number, y: number, z: number, next: () => number): void {
  const look: Look = { color: C.metal, map: FINE_STROKES, id: mesh.freshId() };
  const high = 2 + next() * 0.9;
  mesh.bar([x, y, z], [x, y + high, z], 0.022, look, 4);
  mesh.bar([x - 0.6, y + high - 0.1, z], [x + 0.6, y + high - 0.1, z], 0.014, look, 3);
  for (let i = 0; i < 6; i++) {
    const [at, long] = [x - 0.55 + i * 0.22, 0.4 - i * 0.045];
    mesh.bar([at, y + high - 0.1, z - long], [at, y + high - 0.1, z + long], 0.011, look, 3);
  }
}

/** All dishes point at the same satellite, which is what makes the skyline read as Cairo. */
const DISH_AXIS = norm([-0.69, 0.59, 0.43]);

export function dish(mesh: PaintMesh, x: number, y: number, z: number, r: number): void {
  const u = norm(cross([0, 1, 0], DISH_AXIS));
  const v = cross(DISH_AXIS, u);
  const o: Vec3 = [x, y + 0.75 + r * 0.5, z];
  const rim = (t: number, k: number, depth: number): Vec3 => [
    o[0] + (u[0] * Math.cos(t) + v[0] * Math.sin(t)) * r * k + DISH_AXIS[0] * depth,
    o[1] + (u[1] * Math.cos(t) + v[1] * Math.sin(t)) * r * k + DISH_AXIS[1] * depth,
    o[2] + (u[2] * Math.cos(t) + v[2] * Math.sin(t)) * r * k + DISH_AXIS[2] * depth,
  ];
  const look: Look = { color: C.dish, id: mesh.freshId(), map: FINE_STROKES };
  const back: Look = { ...look, color: scale(C.dish, 0.7) };
  for (let i = 0; i < 12; i++) {
    const [a, b] = [(i / 12) * Math.PI * 2, ((i + 1) / 12) * Math.PI * 2];
    mesh.quad(rim(a, 0.45, 0.03), rim(a, 1, 0.13), rim(b, 1, 0.13), rim(b, 0.45, 0.03), look);
    mesh.quad(rim(b, 0.45, 0.03), rim(b, 1, 0.13), rim(a, 1, 0.13), rim(a, 0.45, 0.03), back);
    mesh.quad(o, rim(a, 0.45, 0.03), rim(b, 0.45, 0.03), o, look);
    mesh.quad(o, rim(b, 0.45, 0.03), rim(a, 0.45, 0.03), o, back);
  }
  const arm: Look = { color: C.metal, map: FINE_STROKES };
  mesh.bar([x, y, z], [o[0] - DISH_AXIS[0] * 0.05, o[1], o[2] - DISH_AXIS[2] * 0.05], 0.03, arm, 4);
  mesh.bar(rim(-Math.PI / 2, 0.9, 0.1), [o[0] + DISH_AXIS[0] * r * 0.9, o[1] + DISH_AXIS[1] * r * 0.9, o[2] + DISH_AXIS[2] * r * 0.9], 0.016, arm, 3);
}

function shopfronts(scene: TownScene, b: Building, next: () => number): void {
  const f = facade(scene, b, b.front, EDGE_ON);
  for (const shop of b.shops) {
    if (shop.kind === "shutter") shutter(f, shop, next);
    else if (shop.kind === "door") streetDoor(f, shop);
    else if (shop.kind === "pharmacy") pharmacy(scene, f, shop, next);
    else if (shop.kind === "ahwa") ahwaFront(scene, f, shop, next);
    else openShop(scene, f, shop, next);
  }
}

/**
 * The inside of a shop: back and side walls, floor and ceiling, each lit a little less than the last.
 * `pieces` cuts the back wall and the ceiling up for `tubeLight`, which can only change from corner to corner.
 */
function room(f: Facade, shop: Shop, wall: Rgb, floor: Rgb, glow: number, ceiling = 0.5, pieces = 1): void {
  const { at, width: w } = shop;
  const { high, deep } = ROOMS[shop.kind]!;
  const [u0, u1, y0, y1] = [at - w / 2, at + w / 2, KERB, KERB + high];
  const plaster: Look = { color: wall, skin: Skin.plaster, glow };
  const cut = (from: number, to: number, i: number): number => from + ((to - from) * i) / pieces;
  const grid = (piece: (a: number, b: number, k: number) => void): void => {
    for (let i = 0; i < pieces; i++) for (let k = 0; k < pieces; k++) piece(cut(u0, u1, i), cut(u0, u1, i + 1), k);
  };
  const back: Look = { ...plaster, id: f.mesh.freshId() };
  grid((a, b, k) => f.panel(a, b, cut(y0, y1, k), cut(y0, y1, k + 1), -deep, back));
  f.sheet([[u0, y0, -deep], [u0, y0, 0], [u0, y1, 0], [u0, y1, -deep]], [1, 0, 0], { ...plaster, glow: glow * 0.74, id: f.mesh.freshId() });
  f.sheet([[u1, y0, -deep], [u1, y0, 0], [u1, y1, 0], [u1, y1, -deep]], [-1, 0, 0], { ...plaster, glow: glow * 0.74, id: f.mesh.freshId() });
  const above: Look = { ...plaster, glow: glow * ceiling, id: f.mesh.freshId() };
  grid((a, b, k) => f.sheet([[a, y1, cut(-deep, 0, k)], [b, y1, cut(-deep, 0, k)], [b, y1, cut(-deep, 0, k + 1)], [a, y1, cut(-deep, 0, k + 1)]], [0, -1, 0], above));
  // Cement tiles in two tones.
  const tiles = Math.max(4, Math.round(w / 0.42));
  const rows = Math.max(3, Math.round(deep / 0.42));
  const ids = [f.mesh.freshId(), f.mesh.freshId()];
  for (let i = 0; i < tiles; i++) for (let k = 0; k < rows; k++) {
    const [a, c, p, q] = [u0 + (i / tiles) * w, u0 + ((i + 1) / tiles) * w, -deep + (k / rows) * deep, -deep + ((k + 1) / rows) * deep];
    const dark = (i + k) % 2;
    f.sheet([[a, y0 + 0.004, p], [c, y0 + 0.004, p], [c, y0 + 0.004, q], [a, y0 + 0.004, q]], [0, 1, 0], { color: scale(floor, dark ? 0.55 : 1), glow: glow * 0.55, id: ids[dark]! });
  }
}

/** Lays the light of ceiling tubes over everything built since `from`: less far away, less on what turns from it, and bluer where it is weak. */
function tubeLight(mesh: PaintMesh, from: number, tubes: readonly (readonly [Vec3, Vec3])[]): void {
  const { data } = mesh;
  for (let at = from; at < data.length; at += STRIDE) {
    let light = 0.08;
    for (const [a, b] of tubes) {
      const along: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const reach = [0, 1, 2].reduce((sum, k) => sum + (data[at + k]! - a[k]!) * along[k]!, 0) / (along[0] ** 2 + along[1] ** 2 + along[2] ** 2);
      const t = Math.max(0, Math.min(1, reach));
      const to = [0, 1, 2].map((k) => a[k]! + along[k]! * t - data[at + k]!);
      const far = Math.hypot(...to);
      const facing = Math.max(0, to.reduce((sum, d, k) => sum + d * data[at + 3 + k]!, 0) / (far || 1));
      light += (2.4 * (0.3 + 0.7 * facing)) / (1 + 1.3 * far * far);
    }
    const lit = Math.min(1, light ** 1.4);
    for (const [k, tint] of [0.72, 0.86, 1.12].entries()) data[at + 6 + k] = Math.min(1, data[at + 6 + k]! * lit * (tint + (1 - tint) * lit));
  }
}

/** Bare bulb on its flex. */
function bulb(scene: TownScene, f: Facade, u: number, top: number, out: number, drop: number, size: number, color: Rgb = C.lit): void {
  const at = f.at(u, top - drop, out);
  scene.mesh.bar(f.at(u, top, out), at, 0.01, { color: C.metalDark }, 3);
  scene.mesh.lathe(at[0], at[1] - 0.17, at[2], [[0, 0], [0.065, 0.05], [0.05, 0.13], [0.022, 0.18]], { color, glow: 3 }, 8);
  if (size > 0) scene.halos.push({ at: [at[0], at[1] - 0.08, at[2]], size, color });
}

function shutter(f: Facade, shop: Shop, next: () => number): void {
  const paint = [C.shutterGreen, C.metal, C.shutterBlue, hex("#7d6f78")][Math.floor(next() * 4)]!;
  f.box(shop.at, KERB, 0, shop.width + 0.3, 2.95, 0.06, { color: C.concrete, skin: Skin.stone });
  // Rolled steel: each slat catches light on its upper edge.
  const slats = 17;
  const rise = 2.55 / slats;
  for (let i = 0; i < slats; i++) {
    const y = KERB + 0.06 + i * rise;
    const tone = scale(paint, 0.84 + next() * 0.3);
    const [u0, u1] = [shop.at - shop.width / 2, shop.at + shop.width / 2];
    f.sheet([[u0, y, 0.07], [u1, y, 0.07], [u1, y + rise * 0.72, 0.13], [u0, y + rise * 0.72, 0.13]], [0, -0.3, 1], { color: scale(tone, 0.72), map: LONG_STROKES, id: 20 + (i % 9) });
    f.sheet([[u0, y + rise * 0.72, 0.13], [u1, y + rise * 0.72, 0.13], [u1, y + rise, 0.07], [u0, y + rise, 0.07]], [0, 1, 1], { color: scale(tone, 1.3), map: LONG_STROKES, id: 30 + (i % 9) });
  }
  for (const s of [-1, 1]) f.box(shop.at + s * (shop.width / 2 + 0.05), KERB, 0.04, 0.12, 2.66, 0.14, { color: scale(paint, 0.6) });
  f.box(shop.at, 2.74, 0.04, shop.width + 0.24, 0.36, 0.28, { color: scale(paint, 0.78) });
  f.box(shop.at, KERB + 0.02, 0.1, shop.width, 0.09, 0.09, { color: scale(paint, 0.5) });
  for (const s of [-1, 1]) f.box(shop.at + s * shop.width * 0.3, KERB + 0.1, 0.13, 0.1, 0.13, 0.065, { color: C.brass });
}

/** Way up to the flats: two panelled leaves under a round fanlight. */
function streetDoor(f: Facade, shop: Shop): void {
  const { at, width } = shop;
  const stone: Look = { color: C.trim, skin: Skin.stone, id: f.mesh.freshId() };
  const r = width / 2;
  const spring = 2.18;
  for (const s of [-1, 1]) f.box(at + s * (r + 0.13), 0, 0, 0.26, spring, 0.16, stone);
  f.disc(at, spring, 0.16, r + 0.27, stone, 0, Math.PI, r);
  f.disc(at, spring, 0.15, r + 0.3, { ...stone, color: scale(C.trim, 0.6), id: 10 }, 0, Math.PI, r + 0.26);
  f.disc(at, spring, 0.05, r, { color: C.lit, glow: 1.05, id: f.mesh.freshId() }, 0, Math.PI);
  const iron: Look = { color: C.metalDark, map: FINE_STROKES, id: f.mesh.freshId() };
  for (let i = 1; i < 6; i++) f.mesh.bar(f.at(at, spring, 0.08), f.at(at + Math.cos((i / 6) * Math.PI) * r, spring + Math.sin((i / 6) * Math.PI) * r, 0.08), 0.014, iron, 3);
  f.disc(at, spring, 0.09, r * 0.45, iron, 0, Math.PI, r * 0.38);
  f.box(at, spring - 0.07, 0.03, width, 0.1, 0.12, { color: C.woodDark });
  for (const s of [-1, 1]) {
    const leaf = at + (s * width) / 4;
    const tone = scale(C.shutterGreen, s < 0 ? 0.95 : 0.8);
    f.box(leaf, KERB, 0.02, width / 2 - 0.02, spring - KERB - 0.07, 0.05, { color: tone, skin: Skin.wood });
    for (const [y, h] of [[0.16, 0.5], [0.76, 0.42], [1.28, 0.62]] as const) {
      f.box(leaf, KERB + y, 0.07, width / 2 - 0.2, h, 0.025, { color: scale(tone, 1.35), skin: Skin.wood });
      f.box(leaf, KERB + y + 0.06, 0.095, width / 2 - 0.32, h - 0.12, 0.012, { color: scale(tone, 0.8), skin: Skin.wood });
    }
  }
  f.box(at + 0.07, 1.1, 0.08, 0.05, 0.16, 0.05, { color: C.brass });
  f.box(at, 0, 0, width + 0.7, KERB + 0.1, 0.55, stone);
}

/** What stands on a shop's shelves and counter tells you its trade before the sign does. */
function wares(f: Facade, shop: Shop, next: () => number): void {
  const { at, width: w } = shop;
  const back = -ROOMS.open!.deep;
  const shelf = (y: number, wide = w - 0.2, u = at): void => f.box(u, y - 0.05, back, wide, 0.05, 0.3, { color: C.woodDark, glow: 0.4 });
  const pick = (list: readonly Rgb[]): Rgb => list[Math.floor(next() * list.length)]!;
  const pot = (u: number, y: number, out: number, r: number, h: number, look: Look): void => {
    const p = f.at(u, y, out);
    f.mesh.lathe(p[0], y, p[2], [[r * 0.86, 0], [r, h * 0.2], [r, h], [r * 0.9, h], [0, h * 0.86]], look, 10);
  };
  const row = (y: number, step: number, make: (u: number) => void): void => {
    shelf(y);
    for (let u = -w / 2 + 0.24; u < w / 2 - 0.2; u += step * (0.85 + next() * 0.3)) make(at + u);
  };
  switch (shop.sign) {
    case "حلاق": {
      // Mirror, bottles and the barber's red chair.
      f.box(at, 1.15, back, 1.5, 1.1, 0.05, { color: C.brass, glow: 0.5 });
      f.box(at, 1.21, back + 0.05, 1.38, 0.98, 0.01, { color: hex("#a9cfe0"), glow: 0.8 });
      row(1.04, 0.17, (u) => f.box(u, 1.04, back + 0.08, 0.07, 0.12 + next() * 0.16, 0.07, { color: pick(BOXES), glow: 0.75 }));
      const [seat, out] = [at + 0.3, -0.75];
      pot(seat, KERB, out, 0.22, 0.42, { color: hex("#c3cbd9"), glow: 0.45 });
      f.box(seat, KERB + 0.44, out - 0.28, 0.56, 0.14, 0.56, { color: hex("#a4322f"), glow: 0.5 });
      f.box(seat, KERB + 0.56, out + 0.2, 0.5, 0.72, 0.12, { color: hex("#8d2a2c"), glow: 0.5 });
      return;
    }
    case "مكتبة":
      for (const y of [0.55, 1.05, 1.55, 2.05]) row(y, 0.075, (u) => f.box(u, y, back + 0.05, 0.055, 0.24 + next() * 0.14, 0.2, { color: pick(CLOTHS), glow: 0.68 }));
      f.box(at - 0.5, KERB, -0.62, 1.2, 0.78, 0.42, { color: C.wood, skin: Skin.wood, glow: 0.35 });
      for (let i = 0; i < 6; i++) f.box(at - 0.8 + i * 0.13, KERB + 0.78 + (i % 3) * 0.05, -0.5, 0.24, 0.05, 0.2, { color: pick(BOXES), glow: 0.6 });
      return;
    case "مخبز":
      // Flat loaves on racks and a glowing oven mouth.
      for (const y of [0.8, 1.2, 1.6, 2]) row(y, 0.27, (u) => pot(u, y, back + 0.16, 0.12, 0.06, { color: scale(hex("#d9a45a"), 0.8 + next() * 0.4), glow: 0.8 }));
      f.disc(at + w * 0.32, 0.7, back + 0.32, 0.3, { color: hex("#ff7a2c"), glow: 1.8 }, 0, Math.PI);
      f.box(at, KERB, -0.5, w - 0.7, 0.72, 0.4, { color: hex("#d8c28f"), glow: 0.35, skin: Skin.wood });
      for (let i = 0; i < 26; i++) pot(at + (next() - 0.5) * (w - 1), KERB + 0.72 + next() * 0.12 + (i % 5) * 0.002, -0.3 + (next() - 0.5) * 0.22, 0.12, 0.05, { color: scale(hex("#d9a45a"), 0.75 + next() * 0.45), glow: 0.7 });
      return;
    case "كشري":
      // Great copper pots of rice, lentils and pasta behind a tiled counter.
      for (const y of [1.55, 2]) row(y, 0.2, (u) => pot(u, y, back + 0.15, 0.075, 0.1, { color: pick(BOXES), glow: 0.75 }));
      f.box(at, KERB, -0.62, w - 0.8, 0.84, 0.5, { color: hex("#dfe8ee"), glow: 0.42 });
      for (let i = 0; i < 9; i++) f.box(at - (w - 0.9) / 2 + (i + 0.5) * ((w - 0.9) / 9), KERB + 0.3, -0.12, 0.2, 0.2, 0.02, { color: i % 2 ? hex("#a4493a") : hex("#3f7a8b"), glow: 0.45 });
      for (let i = 0; i < 4; i++) {
        const u = at - 1.05 + i * 0.7;
        pot(u, KERB + 0.84, -0.38, 0.27, 0.34, { color: i % 2 ? hex("#c9834a") : hex("#c3cbd9"), glow: 0.5 });
        pot(u, KERB + 1.12, -0.38, 0.23, 0.12, { color: [hex("#f3e6bd"), hex("#a8653a"), hex("#e8b050"), hex("#b8423a")][i]!, glow: 0.72 });
      }
      return;
    case "عصير قصب":
      // Sheaves of sugar cane, the press and rows of tall glasses.
      for (let i = 0; i < 22; i++) {
        const u = at + w * 0.24 + (next() - 0.5) * 0.9;
        f.mesh.bar(f.at(u, KERB, -1.1 - next() * 0.4), f.at(u + (next() - 0.5) * 0.3, KERB + 2 + next() * 0.45, back + 0.1), 0.028, { color: blend(hex("#8faa3f"), hex("#7a5a7f"), next()), glow: 0.55, id: 200 + i }, 5);
      }
      for (const y of [1.45, 1.95]) row(y, 0.13, (u) => pot(u, y, back + 0.14, 0.04, 0.17, { color: hex("#cfe0b0"), glow: 0.85 }));
      f.box(at - 0.5, KERB, -0.6, 1.7, 0.86, 0.46, { color: hex("#c3cbd9"), glow: 0.42 });
      f.box(at - 0.9, KERB + 0.86, -0.5, 0.42, 0.55, 0.3, { color: hex("#4f8f6a"), glow: 0.5 });
      for (const y of [0.98, 1.2]) f.box(at - 0.9, KERB + y, -0.18, 0.34, 0.14, 0.08, { color: hex("#dfe3ea"), glow: 0.6 });
      for (let i = 0; i < 5; i++) pot(at - 0.45 + i * 0.16, KERB + 0.86, -0.3, 0.05, 0.2, { color: hex("#b9c860"), glow: 0.85 });
      return;
    case "خضار وفاكهة": {
      const fruit = ["#d98a2b", "#b8423a", "#8faa3f", "#d9b56a", "#6f9a4e", "#7a3f6a"].map(hex);
      for (const y of [1.35, 1.85]) row(y, 0.24, (u) => f.box(u, y, back + 0.06, 0.19, 0.16 + next() * 0.12, 0.2, { color: pick(BOXES), glow: 0.65 }));
      // Crates in tiers, spilling towards the pavement.
      for (let tier = 0; tier < 3; tier++) for (let i = 0; i < 5; i++) {
        const [u, y, out] = [at - w / 2 + 0.32 + (i * (w - 0.64)) / 4, KERB + 0.62 - tier * 0.24, -0.72 + tier * 0.34];
        f.box(u, y - 0.16, out - 0.02, 0.5, 0.18, 0.34, { color: hex("#9a6a3a"), glow: 0.4 });
        const tone = fruit[(i + tier * 2) % 6]!;
        for (let k = 0; k < 9; k++) pot(u - 0.17 + (k % 3) * 0.17, y + 0.01 + (k === 4 ? 0.05 : Math.floor(k / 3) * 0.004), out + 0.05 + Math.floor(k / 3) * 0.1, 0.075, 0.1, { color: scale(tone, 0.8 + next() * 0.45), glow: 0.62 });
      }
      return;
    }
    default: {
      let placed = 0;
      for (const y of [0.95, 1.5, 2.05]) row(y, 0.2, (u) => f.box(u, y, back + 0.06 + (placed++ % 2) * 0.01, 0.12 + next() * 0.08, 0.16 + next() * 0.24, 0.16, { color: pick(CLOTHS), glow: 0.65 }));
      f.box(at - w * 0.12, KERB, -0.6, w * 0.62, 0.86, 0.42, { color: C.wood, skin: Skin.wood, glow: 0.35 });
    }
  }
}

/** A lit shop: a small room full of its trade, under an awning. */
function openShop(scene: TownScene, f: Facade, shop: Shop, next: () => number): void {
  const { at, width } = shop;
  const { high } = ROOMS.open!;
  room(f, shop, C.lit, hex("#c9a27a"), 0.95);
  wares(f, shop, next);
  bulb(scene, f, at + width * 0.12, KERB + high, -0.7, 0.34, 0.3);
  const stone: Look = { color: C.trim, skin: Skin.stone, id: f.mesh.freshId() };
  for (const s of [-1, 1]) f.box(at + s * (width / 2 + 0.11), 0, 0, 0.24, KERB + high + 0.12, 0.13, stone);
  f.box(at, KERB + high, 0, width + 0.02, 0.14, 0.13, stone);
  f.box(at, 0, 0, width + 0.2, KERB + 0.04, 0.22, stone);
  if (shop.awning) awning(f, at, width + 0.5, 2.62, 1.45, hex(shop.awning[0]), hex(shop.awning[1]));
  if (shop.sign) {
    f.box(at, 2.78, 0.1, width + 0.42, 0.68, 0.1, { color: hex("#16285c") });
    f.sign(at, 2.84, 0.225, width + 0.26, 0.56, shop.sign, "#1f3f86", "#f3e6bd", 0.75);
    // Two small lamps bend over the board.
    for (const s of [-0.3, 0.3]) {
      f.mesh.wire([f.at(at + s * width, 3.46, 0.1), f.at(at + s * width, 3.62, 0.3), f.at(at + s * width, 3.56, 0.46)], 0.014, { color: C.metalDark }, 4);
      f.box(at + s * width, 3.48, 0.4, 0.15, 0.08, 0.12, { color: C.lit, glow: 1.8 }, "");
    }
  }
}

function awning(f: Facade, at: number, width: number, y: number, reach: number, a: Rgb, b: Rgb): void {
  const stripes = Math.max(4, Math.round(width / 0.42));
  for (let i = 0; i < stripes; i++) {
    const u0 = at - width / 2 + (i / stripes) * width;
    const u1 = at - width / 2 + ((i + 1) / stripes) * width;
    const drop = y - 0.55;
    const look: Look = { color: i % 2 ? b : a, id: 40 + i, skin: Skin.awning, sway: hangs(drop, 0.18, f.lee) };
    const mid = (y + 0.1 + drop) / 2 - 0.05;
    f.mesh.twoSided(f.at(u0, drop, reach), f.at(u1, drop, reach), f.at(u1, mid, reach * 0.52), f.at(u0, mid, reach * 0.52), look);
    f.mesh.twoSided(f.at(u0, mid, reach * 0.52), f.at(u1, mid, reach * 0.52), f.at(u1, y + 0.1, 0.12), f.at(u0, y + 0.1, 0.12), { ...look, color: scale(look.color, 1.12) });
    // Scalloped edge.
    const um = (u0 + u1) / 2;
    f.mesh.twoSided(f.at(u0, drop - 0.13, reach + 0.01), f.at(um, drop - 0.23, reach + 0.01), f.at(um, drop, reach), f.at(u0, drop, reach), look);
    f.mesh.twoSided(f.at(um, drop - 0.23, reach + 0.01), f.at(u1, drop - 0.13, reach + 0.01), f.at(u1, drop, reach), f.at(um, drop, reach), look);
  }
  for (const s of [-1, 1]) {
    const u = at + (s * width) / 2;
    f.mesh.bar(f.at(u, y - 0.55, reach), f.at(u, y - 0.75, 0.06), 0.018, { color: C.metal, skin: Skin.awning }, 4);
    f.mesh.bar(f.at(u, y - 0.55, reach), f.at(u, y + 0.1, 0.1), 0.018, { color: C.metal, skin: Skin.awning }, 4);
  }
}

function pharmacy(scene: TownScene, f: Facade, shop: Shop, next: () => number): void {
  const { at, width } = shop;
  const { high, deep } = ROOMS.pharmacy!;
  const frame: Look = { color: hex("#dfe8ee"), id: f.mesh.freshId() };
  const green = hex("#3f8f7a");
  const inside = f.mesh.data.length;
  room(f, shop, C.cool, hex("#b9cbd6"), 1.25, 0.9, 6);
  const [u0, u1, y1] = [at - width / 2, at + width / 2, KERB + high];
  const box = (): Rgb => BOXES[Math.floor(next() * BOXES.length)]!;
  // Shelves up to the ceiling on the back wall and one side. Boxes that overlap stand one a little before the other.
  let placed = 0;
  for (let row = 0; row < 5; row++) {
    const y = 0.78 + row * 0.4;
    f.box(at - 0.5, y - 0.04, -deep, width - 1.4, 0.035, 0.3, { color: hex("#8fb3c4"), glow: 0.55 });
    for (let u = u0 + 0.36; u < at - 0.5 + (width - 1.4) / 2 - 0.1; u += 0.13 + next() * 0.09) {
      f.box(u, y, -deep + 0.06 + (placed++ % 2) * 0.01, 0.09 + next() * 0.07, 0.12 + next() * 0.19, 0.16, { color: box(), glow: 0.8 });
    }
    f.box(u0 + 0.12, y - 0.04, -deep + 0.4, 0.24, 0.035, 1.5, { color: hex("#8fb3c4"), glow: 0.5 });
    for (let out = -deep + 0.5; out < -0.5; out += 0.16 + next() * 0.08) f.box(u0 + 0.12, y, out, 0.17, 0.12 + next() * 0.19, 0.11, { color: box(), glow: 0.72 });
  }
  // Counter with a till, a scale and a jar of sweets.
  f.box(at - 0.7, KERB, -1.3, 3.2, 0.86, 0.5, { color: green, glow: 0.45 });
  f.box(at - 0.7, KERB + 0.86, -1.34, 3.36, 0.06, 0.58, { color: hex("#eef4f4"), glow: 0.7 });
  f.box(at - 1.7, KERB + 0.92, -1.2, 0.4, 0.2, 0.32, { color: hex("#5d6b8a"), glow: 0.5 });
  f.box(at - 1.7, KERB + 1.12, -1.14, 0.34, 0.24, 0.05, { color: hex("#9fd8e8"), glow: 1.1 });
  const jar = f.at(at - 0.2, 0, -1.06);
  f.mesh.lathe(jar[0], KERB + 0.92, jar[2], [[0.1, 0], [0.12, 0.05], [0.12, 0.2], [0.07, 0.24], [0.07, 0.29], [0, 0.3]], { color: hex("#d9705a"), glow: 0.75 }, 10);
  const tubes = [at - 1.75, at + 0.35]; // Over the counter, so the corner behind Mariam is darker than Mariam.
  tubeLight(f.mesh, inside, tubes.map((u) => [f.at(u - 0.75, y1 - 0.09, -1.24), f.at(u + 0.75, y1 - 0.09, -1.24)] as const));
  for (const u of tubes) f.box(u, y1 - 0.09, -1.3, 1.5, 0.05, 0.12, { color: hex("#f2fbff"), glow: 2.6 }, "");
  // Shop window: white bars over a green panel, which hides their feet, and an open doorway behind Mariam.
  const door = u1 - 1.4;
  f.box((u0 + door) / 2, 0, -0.06, door - u0, 0.56, 0.195, { color: green, skin: Skin.plaster });
  f.box((u0 + door) / 2, 0.56, -0.08, door - u0 + 0.06, 0.06, 0.24, frame);
  for (let i = 0; i <= 3; i++) f.box(u0 + ((door - u0) * i) / 3, KERB, -0.04, i % 3 ? 0.06 : 0.13, high, 0.16, frame);
  f.box((u0 + door) / 2, 2.16, -0.02, door - u0, 0.05, 0.1, frame);
  f.box(u1, KERB, -0.04, 0.13, high, 0.16, frame);
  f.box(at, y1 - 0.02, -0.04, width + 0.14, 0.12, 0.18, frame);
  f.box((door + u1) / 2, 0, 0, 1.7, KERB + 0.07, 0.5, { color: hex("#a9bccb"), skin: Skin.stone });
  for (let i = 0; i < 18; i++) for (let k = 0; k < 4; k++) {
    // White and blue-grey tiles before the shop.
    const u = u0 - 0.6 + i * 0.42;
    f.sheet([[u, KERB + 0.006, 0.06 + k * 0.42], [u + 0.42, KERB + 0.006, 0.06 + k * 0.42], [u + 0.42, KERB + 0.006, 0.48 + k * 0.42], [u, KERB + 0.006, 0.48 + k * 0.42]],
      [0, 1, 0], { color: (i + k) % 2 ? hex("#7f93b4") : hex("#c3cfdc"), skin: Skin.stone, id: (i + k) % 2 ? 11 : 12 });
  }
  // Green light band, the sign, and the cross that is seen from down the street.
  f.box(at, 2.8, 0.04, width + 0.7, 0.76, 0.16, { color: hex("#2f8f6e"), glow: 0.5 });
  for (const y of [2.76, 3.54]) f.box(at, y, 0.14, width + 0.8, 0.055, 0.14, { color: hex("#8ff0c4"), glow: 1.5 });
  f.sign(at - 0.55, 2.84, 0.215, 3.6, 0.66, shop.sign ?? "", "#1f7558", "#f4fff4", 1.15);
  f.sign(at + 2.2, 2.88, 0.215, 1.35, 0.56, "٢٤ ساعة", "#1f7558", "#ffe8a6", 1.15);
  const cross = u0 - 0.78;
  f.mesh.bar(f.at(cross, 3.1, 0), f.at(cross, 3.1, 0.4), 0.03, { color: C.metalDark }, 5);
  for (const [k, look] of [[0, { color: hex("#1f7558"), glow: 0.7 }], [0.06, { color: hex("#8ff0c4"), glow: 1.9 }]] as const) {
    f.box(cross, 2.62 + k, 0.62 + k, 0.16 + k, 0.96 - 2 * k, 0.32 - 2 * k, look, "");
    f.box(cross, 2.94 + k, 0.3 + k, 0.17 + k, 0.32 - 2 * k, 0.96 - 2 * k, look, "");
  }
  scene.halos.push({ at: f.at(cross, 3.1, 0.78), size: 0.62, color: hex("#8ff0c4") });
}

/** Six-sided lantern with a pointed cap, hung from `y`. */
export function lantern(mesh: PaintMesh, x: number, y: number, z: number, size: number, glow = 2.4): void {
  const iron: Look = { color: C.metalDark, map: FINE_STROKES, id: mesh.freshId() };
  mesh.lathe(x, y - size * 0.3, z, [[size * 0.36, 0], [size * 0.2, size * 0.14], [size * 0.05, size * 0.24], [0, size * 0.3]], iron, 6);
  mesh.lathe(x, y - size, z, [[0, 0], [size * 0.2, size * 0.02], [size * 0.24, size * 0.09]], iron, 6);
  mesh.lathe(x, y - size * 0.92, z, [[size * 0.2, 0], [size * 0.3, size * 0.62]], { color: hex("#ffdf9a"), glow, id: mesh.freshId() }, 6);
  for (let i = 0; i < 6; i++) {
    const [c, s] = [Math.cos((i / 6) * Math.PI * 2), Math.sin((i / 6) * Math.PI * 2)];
    mesh.bar([x + c * size * 0.205, y - size * 0.92, z + s * size * 0.205], [x + c * size * 0.31, y - size * 0.3, z + s * size * 0.31], size * 0.022, iron, 3);
  }
}

/** The coffeehouse: a warm painted room open to the pavement, as in Café Terrace at Night. */
function ahwaFront(scene: TownScene, f: Facade, shop: Shop, next: () => number): void {
  const { at, width } = shop;
  const mesh = scene.mesh;
  const { high, deep } = ROOMS.ahwa!;
  const teal = hex("#2f6f86");
  room(f, shop, hex("#ffb95a"), hex("#c98a52"), 0.86);
  // Teal boards to the elbow, a rail, and a dark way through to the kitchen.
  f.box(at, KERB, -deep, width, 1, 0.05, { color: teal, glow: 0.36, skin: Skin.wood });
  for (let u = -width / 2 + 0.3; u < width / 2; u += 0.45) f.box(at + u, KERB + 0.06, -deep + 0.05, 0.03, 0.88, 0.02, { color: scale(teal, 0.6), glow: 0.3 });
  for (const s of [-1, 1]) f.box(at + s * (width / 2 - 0.03), KERB, -deep + 0.05, 0.06, 1, deep - 0.05, { color: teal, glow: 0.28, skin: Skin.wood });
  f.box(at, KERB + 1, -deep, width, 0.06, 0.1, { color: C.woodDark, glow: 0.35 });
  f.box(at + 3.9, KERB, -deep + 0.02, 0.9, 2.05, 0.085, { color: C.woodDark, glow: 0.3 });
  f.box(at + 3.9, KERB, -deep + 0.1, 0.74, 1.95, 0.01, { color: hex("#3a2030"), glow: 0.5 });
  // Behind the counter: rows of glasses.
  const bar = at + 1.9;
  for (let row = 0; row < 3; row++) {
    const y = 1.5 + row * 0.42;
    f.box(bar, y - 0.05, -deep, 2.5, 0.05, 0.28, { color: C.woodDark, glow: 0.4 });
    for (let u = -1.15; u < 1.18; u += 0.14 + next() * 0.05) {
      const p = f.at(bar + u, y, -deep + 0.15);
      const tall = 0.1 + next() * 0.13;
      mesh.lathe(p[0], y, p[2], [[0.035, 0], [0.048, tall], [0, tall]], { color: next() > 0.3 ? hex("#e6f0ec") : next() > 0.5 ? C.brass : hex("#5fa7a0"), glow: 0.95 }, 6);
    }
  }
  // Panelled counter with the samovar, trays and a pile of saucers.
  f.box(bar, KERB, -1.35, 2.7, 1.02, 0.5, { color: C.wood, skin: Skin.wood, glow: 0.3 });
  for (let i = 0; i < 4; i++) {
    f.box(bar - 1 + i * 0.67, KERB + 0.14, -0.85, 0.5, 0.72, 0.03, { color: hex("#8a5a34"), skin: Skin.wood, glow: 0.42 });
    f.box(bar - 1 + i * 0.67, KERB + 0.24, -0.82, 0.32, 0.52, 0.015, { color: C.wood, skin: Skin.wood, glow: 0.32 });
  }
  f.box(bar, KERB + 1.02, -1.4, 2.86, 0.07, 0.62, { color: C.brass, glow: 0.55 });
  const urn = f.at(bar + 0.85, 0, -1.06);
  mesh.lathe(urn[0], KERB + 1.09, urn[2], [[0.17, 0], [0.12, 0.06], [0.2, 0.2], [0.22, 0.36], [0.15, 0.52], [0.06, 0.58], [0.1, 0.62], [0.04, 0.72], [0, 0.76]], { color: C.brass, glow: 0.75 }, 12);
  mesh.bar(f.at(bar + 0.85, KERB + 1.28, -0.86), f.at(bar + 0.85, KERB + 1.24, -0.72), 0.02, { color: C.brass, glow: 0.6 }, 5);
  const tray = f.at(bar - 0.5, 0, -1.06);
  mesh.lathe(tray[0], KERB + 1.09, tray[2], [[0.24, 0], [0.26, 0.03], [0, 0.03]], { color: hex("#c3cbd9"), glow: 0.6 }, 14);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26;
    mesh.lathe(tray[0] + Math.cos(a) * 0.15, KERB + 1.12, tray[2] + Math.sin(a) * 0.15, [[0.024, 0], [0.032, 0.09], [0, 0.09]], { color: hex("#a4401c"), glow: 0.8 }, 7);
  }
  // A long settle under the pictures.
  const seat = at - 2.3;
  f.box(seat, KERB + 0.4, -deep + 0.1, 3.7, 0.08, 0.52, { color: hex("#8a5a34"), skin: Skin.wood, glow: 0.45 });
  f.box(seat, KERB + 0.48, -deep + 0.14, 3.6, 0.09, 0.46, { color: hex("#a4493a"), glow: 0.42 });
  for (let u = -1.8; u <= 1.81; u += 0.9) f.box(seat + u, KERB, -deep + 0.14, 0.07, 0.4, 0.44, { color: C.woodDark, glow: 0.3 });
  const pictures = ["#5f86c4", "#d9705a", "#8fb06a", "#e0b050"].map(hex);
  for (const [i, u] of [-4, -3.25, -0.85, -0.2].entries()) {
    const [w, h, y] = [0.42 + next() * 0.12, 0.36 + next() * 0.14, 1.52 + next() * 0.2];
    f.box(at + u, y, -deep, w, h, 0.05, { color: C.woodDark, glow: 0.4, skin: Skin.wood });
    f.box(at + u, y + 0.045, -deep + 0.05, w - 0.09, h - 0.09, 0.01, { color: pictures[i]!, glow: 0.75, map: FINE_STROKES });
    f.box(at + u + 0.03, y + 0.05, -deep + 0.06, w * 0.4, h * 0.36, 0.008, { color: scale(pictures[(i + 2) % 4]!, 0.75), glow: 0.6, map: FINE_STROKES });
  }
  // The match is on, as every night.
  const screen = at - 2.15;
  f.box(screen, 1.62, -deep, 1.24, 0.76, 0.09, { color: C.metalDark });
  f.box(screen, 1.67, -deep + 0.09, 1.14, 0.66, 0.01, { color: hex("#4fae5a"), glow: 1.25, map: FINE_STROKES });
  f.box(screen, 1.67, -deep + 0.1, 0.025, 0.66, 0.006, { color: hex("#e8f4e0"), glow: 1.2 });
  f.disc(screen, 2, -deep + 0.108, 0.14, { color: hex("#e8f4e0"), glow: 1.2, id: mesh.freshId() }, 0, Math.PI * 2, 0.115);
  for (const [du, dy, tone] of [[-0.3, 0.14, "#d9422f"], [-0.12, 0.4, "#d9422f"], [0.2, 0.2, "#f4f6f4"], [0.38, 0.46, "#f4f6f4"]] as const) {
    f.box(screen + du, 1.67 + dy, -deep + 0.11, 0.035, 0.08, 0.006, { color: hex(tone), glow: 1.3, map: FINE_STROKES });
  }
  for (const u of [-3, 0.6]) {
    const p = f.at(at + u, KERB + high - 0.3, -1.3);
    mesh.bar(f.at(at + u, KERB + high, -1.3), p, 0.012, { color: C.metalDark }, 3);
    lantern(mesh, p[0], p[1], p[2], 0.42);
  }
  const post: Look = { color: hex("#41598f"), skin: Skin.wood };
  for (const u of [-width / 2, -width / 6, width / 6, width / 2]) {
    f.box(at + u, KERB, -0.12, 0.2, high, 0.26, post);
    f.box(at + u, KERB + high - 0.24, -0.16, 0.34, 0.14, 0.34, post);
    f.box(at + u, 0, -0.16, 0.3, KERB + 0.24, 0.34, post);
  }
  // Patterned cement tiles run out to the kerb.
  for (let i = 0; i < 24; i++) for (let k = 0; k < 5; k++) {
    const [u, out] = [at - width / 2 + i * (width / 24), 0.02 + k * 0.38];
    const tone = (i + k) % 2 ? hex("#c98a52") : (i + 2 * k) % 4 ? hex("#7f93a4") : hex("#a4493a");
    f.sheet([[u, KERB + 0.006, out], [u + width / 24, KERB + 0.006, out], [u + width / 24, KERB + 0.006, out + 0.38], [u, KERB + 0.006, out + 0.38]],
      [0, 1, 0], { color: tone, skin: Skin.stone, id: 13 + ((i + 2 * k) % 4) });
  }
  awningDeep(scene, f, at, width + 0.7);
  // The board stands on the awning's edge, clear of the balconies.
  for (const u of [-1.9, 1.9]) mesh.bar(f.at(at + u, 2.5, 2.62), f.at(at + u, 3.4, 2.62), 0.03, { color: hex("#3b5a8f") }, 5);
  f.box(at, 2.6, 2.64, 4.7, 0.86, 0.08, { color: hex("#35508f"), skin: Skin.wood }, "");
  f.sign(at, 2.65, 2.735, 4.5, 0.76, shop.sign ?? "", "#2b4a8e", "#ffd98c", 0.95);
}

/** The ochre awning of Café Terrace at Night, stretched over the pavement, with lanterns along its edge. */
function awningDeep(scene: TownScene, f: Facade, at: number, width: number): void {
  const mesh = f.mesh;
  const count = Math.round(width / 0.5);
  for (let i = 0; i < count; i++) {
    const u0 = at - width / 2 + (i / count) * width;
    const u1 = at - width / 2 + ((i + 1) / count) * width;
    const um = (u0 + u1) / 2;
    const look: Look = { color: i % 2 ? hex("#e8b050") : hex("#d98a2b"), id: 60 + (i % 40), glow: 0 };
    const low: Look = { ...look, color: scale(look.color, 0.86), sway: hangs(2.55, 0.18, f.lee) };
    mesh.twoSided(f.at(u0, 2.7, 1.45), f.at(u1, 2.7, 1.45), f.at(u1, 3.04, 0.1), f.at(u0, 3.04, 0.1), look);
    mesh.twoSided(f.at(u0, 2.55, 2.75), f.at(u1, 2.55, 2.75), f.at(u1, 2.7, 1.45), f.at(u0, 2.7, 1.45), { ...look, color: scale(look.color, 1.08) });
    mesh.twoSided(f.at(u0, 2.34, 2.77), f.at(um, 2.24, 2.77), f.at(um, 2.55, 2.75), f.at(u0, 2.55, 2.75), low);
    mesh.twoSided(f.at(um, 2.24, 2.77), f.at(u1, 2.34, 2.77), f.at(u1, 2.55, 2.75), f.at(um, 2.55, 2.75), low);
  }
  const blue: Look = { color: hex("#3b5a8f"), id: mesh.freshId() };
  for (const { x, z } of AWNING_POSTS) {
    mesh.standsAt(x, z, 0.02, 0.02, 0.22, 0.65);
    mesh.bar([x, groundY(x, z), z], [x, 2.55, z], 0.04, blue, 6);
  }
  mesh.bar(f.at(at - width / 2, 2.53, 2.6), f.at(at + width / 2, 2.53, 2.6), 0.03, blue, 5);
  for (const u of [-0.34, -0.12, 0.16, 0.36]) {
    const p = f.at(at + u * width, 2.4, 2.3);
    mesh.bar(f.at(at + u * width, 2.62, 2.3), p, 0.01, { color: C.metalDark }, 3);
    lantern(mesh, p[0], p[1], p[2], 0.4);
    scene.halos.push({ at: [p[0], p[1] - 0.24, p[2]], size: 0.42, color: C.lit });
  }
}

function upperFloors(scene: TownScene, b: Building, side: Side, next: () => number, rich: boolean, placed: Pick<House, "bays" | "units">): void {
  const f = facade(scene, b, side);
  const bays = Math.max(1, Math.round(f.len / 3));
  const pitch = f.len / bays;
  const paint = [C.shutterGreen, C.shutterPale, C.shutterBlue, BROWN][b.seed % 4]!;
  const arched = b.wall === "plaster" || b.wall === "blue";
  // One old house on the street keeps its latticed bay window.
  const lattice = rich && b.id === "n3" ? 1 : -1;
  for (let floor = 1; floor < b.floors; floor++) {
    const y = SHOP_FLOOR + FLOOR * (floor - 1);
    for (let bay = 0; bay < bays; bay++) {
      const u = (bay + 0.5) * pitch;
      const lit = next() < 0.5;
      if (bay === lattice) {
        const wide = Math.min(pitch - 0.5, 2.2);
        mashrabiya(f, u, y + 0.2, wide);
        placed.bays.push({ side, u, y, wide, kind: "lattice", open: false, iron: false, free: [] });
        continue;
      }
      if (rich && next() < 0.6) {
        const wide = Math.min(pitch - 0.3, 2.7);
        placed.bays.push({ side, u, y, wide, kind: "balcony", ...balconyBay(f, u, y, wide, b, next, lit, paint) });
      } else {
        windowBay(f, u, y + 0.85, next, lit, paint, arched);
        placed.bays.push({ side, u, y, wide: 2.12, kind: "window", open: false, iron: false, free: [] });
      }
      if (next() < 0.42) {
        const unit = { side, u: u + pitch * 0.36, y: y + 0.35 + next() * 1.5 };
        airConditioner(f, unit.u, unit.y, next);
        placed.units.push(unit);
      }
    }
  }
  if (arched) {
    // Plastered houses get a stepped cornice.
    const top = buildingHeight(b) - (b.redTop ? FLOOR : 0);
    f.box(f.len / 2, top - 0.34, 0, f.len, 0.12, 0.12, { color: C.trim, skin: Skin.stone });
    for (let u = 0.3; u < f.len - 0.1; u += 0.5) f.box(u, top - 0.22, 0, 0.2, 0.14, 0.2, { color: C.trim, skin: Skin.stone });
  }
}

/** Wooden leaf with sloping slats, hinged at `u`; `side` is where it swings to and `open` how far, in radians. */
export function louvre(f: Facade, u: number, y: number, side: number, w: number, h: number, open: number, tone: Rgb): void {
  // Closed leaves lie over the window, open ones against the wall.
  const [du, dn] = [-side * Math.cos(open), Math.sin(open)];
  const flat = Math.abs(du);
  const face: Vec3 = [dn * side, 0, flat];
  const at = (t: number, yy: number, lift: number): Vec3 => [u + du * w * t + face[0] * lift, yy, 0.07 + dn * w * t + face[2] * lift];
  const dark: Look = { color: scale(tone, 0.42), id: f.mesh.freshId() };
  const back: [Vec3, Vec3, Vec3, Vec3] = [at(0, y, 0), at(1, y, 0), at(1, y + h, 0), at(0, y + h, 0)];
  f.sheet(back, face, dark);
  f.sheet(back, [-face[0], 0, -face[2]], { ...dark, color: tone });
  const frame: Look = { color: tone, id: f.mesh.freshId(), map: FINE_STROKES };
  const strip = (t0: number, t1: number, y0: number, y1: number, look: Look, lift = 0.03): void =>
    f.sheet([at(t0, y0, lift), at(t1, y0, lift), at(t1, y1, lift), at(t0, y1, lift)], face, look);
  strip(0, 0.13, y, y + h, frame);
  strip(0.87, 1, y, y + h, frame);
  for (const part of [0, 0.48, 0.94]) strip(0.13, 0.87, y + h * part, y + h * part + h * 0.06, frame);
  const slat: Look = { color: scale(tone, 1.18), id: f.mesh.freshId(), map: FINE_STROKES };
  const count = Math.round(h / 0.15);
  for (let i = 0; i < count; i++) {
    const y0 = y + 0.07 * h + (i / count) * h * 0.88;
    strip(0.13, 0.87, y0, y0 + (h * 0.5) / count, slat, 0.018);
  }
}

/**
 * A pane with somebody's room behind it. Nothing of the room is built: in place of a colour
 * the pane carries a note from which the shader paints what a look past it would meet. The
 * note holds the middle of the room along the wall within 8 metres, the tint of its walls, and its light:
 * lamps up to 0.7, a tube at 0.9, a television at 1.
 */
export function homeBehind(f: Facade, u: number, y: number, warm: boolean, glow: number): Look {
  const wrap = (n: number): number => n - Math.floor(n);
  const [x, , z] = f.at(u, y, 0);
  const middle = Math.abs(f.at(u + 1, y, 0)[0] - x) > 0.5 ? x : z;
  // Steps this far apart keep neighbours, above and beside, from looking alike.
  const tint = wrap(x * 0.11 + z * 0.05 + Math.floor((y - SHOP_FLOOR) / FLOOR) * 0.498);
  const chance = wrap(tint * 7.3);
  const light = warm && chance > 0.1 ? 0.7 * chance : wrap(tint * 23) > 0.5 ? 1 : 0.9;
  return { color: [wrap(middle / 8), tint, light], glow, skin: Skin.room, map: FINE_STROKES, id: f.mesh.freshId() };
}

function windowBay(f: Facade, u: number, y: number, next: () => number, lit: boolean, paint: Rgb, arched: boolean): void {
  const high = 1.42;
  const stone: Look = { color: C.trim, skin: Skin.stone, id: f.mesh.freshId() };
  const pane: Look = lit ? homeBehind(f, u, y, next() > 0.2, 0.85 + next() * 0.4) : { color: C.glass, id: f.mesh.freshId() };
  f.panel(u - 0.53, u + 0.53, y, y + high, 0.02, pane);
  for (const s of [-1, 1]) f.box(u + s * 0.6, y, 0, 0.14, high, 0.09, stone);
  f.box(u, y - 0.14, 0, 1.5, 0.14, 0.24, stone);
  if (arched) {
    f.disc(u, y + high, 0.02, 0.53, pane, 0, Math.PI);
    f.disc(u, y + high, 0.09, 0.68, stone, 0, Math.PI, 0.53);
    f.box(u, y + high + 0.5, 0.05, 0.16, 0.26, 0.09, stone);
  } else f.box(u, y + high, 0, 1.42, 0.16, 0.13, stone);
  // Sash bars. Curtains hang in the room behind.
  const bar: Look = { color: lit ? C.woodDark : scale(C.trim, 0.8), map: FINE_STROKES, id: f.mesh.freshId() };
  f.box(u, y, 0.03, 0.055, high + (arched ? 0.5 : 0), 0.04, bar);
  f.box(u, y + high * 0.62, 0.03, 1.06, 0.05, 0.04, bar);
  if (arched) f.box(u, y + high - 0.03, 0.03, 1.06, 0.06, 0.05, bar);
  // Spent on curtains once; without these two draws every later detail of the house would change.
  if (lit && next() > 0.45) next();
  const tone = scale(paint, 0.85 + next() * 0.35);
  const open = lit || next() > 0.4;
  for (const s of [-1, 1]) louvre(f, u + s * 0.54, y, s, 0.52, high, open ? Math.PI - 0.12 - next() * 0.6 : 0.03, tone);
  if (next() < 0.4) for (const du of [-0.36, 0, 0.36]) {
    const p = f.at(u + du, 0, 0.15);
    f.mesh.lathe(p[0], y, p[2], [[0.06, 0], [0.085, 0.12], [0, 0.12]], { color: hex("#9a4a34") }, 7);
    bush(f.mesh, [p[0], y + 0.2, p[2]], 0.11, 9, next);
  }
}

/** Turned-wood lattice that lets light and air through and keeps eyes out. */
function mashrabiya(f: Facade, u: number, y: number, w: number): void {
  const [h, d] = [2.1, 0.62];
  const wood: Look = { color: BROWN, skin: Skin.wood, id: f.mesh.freshId() };
  const light: Look = { color: C.litWarm, glow: 0.62, id: f.mesh.freshId() };
  f.box(u, y - 0.16, 0, w + 0.16, 0.16, d + 0.12, wood, "");
  f.box(u, y + h, 0, w + 0.24, 0.12, d + 0.2, wood, "");
  f.box(u, y + h + 0.12, 0, w, 0.12, d, { ...wood, color: scale(BROWN, 0.8) });
  for (const s of [-0.38, 0, 0.38]) f.sheet([[u + s * w - 0.08, y - 0.165, 0], [u + s * w + 0.08, y - 0.165, 0], [u + s * w + 0.08, y - 0.165, d], [u + s * w - 0.08, y - 0.62, 0]], [1, 0, 0], wood);
  for (const s of [-0.38, 0, 0.38]) f.box(u + s * w, y - 0.42, 0, 0.12, 0.26, 0.24, wood, "");
  f.box(u, y, 0, w - 0.06, h, d - 0.04, light);
  // Boards below, lattice above.
  f.box(u, y, 0, w, 0.52, d, wood);
  for (let i = 0; i < 4; i++) f.box(u - w / 2 + (i + 0.5) * (w / 4), y + 0.09, d, w / 4 - 0.12, 0.34, 0.03, { ...wood, color: scale(BROWN, 1.4), id: f.mesh.freshId() });
  // The uprights stand in the lowest bar.
  const slim: Look = { color: scale(BROWN, 1.15), map: FINE_STROKES, id: f.mesh.freshId() };
  for (let i = 0; i <= 14; i++) f.box(u - w / 2 + (i / 14) * w, y + 0.53, d - 0.03, i % 7 ? 0.05 : 0.11, h - 0.53, 0.05, slim);
  for (let k = 0; k <= 9; k++) f.box(u, y + 0.52 + (k / 9) * (h - 0.6), d - 0.03, w, k % 9 ? 0.045 : 0.1, 0.055, slim);
  for (const s of [-1, 1]) {
    for (let i = 0; i <= 4; i++) f.box(u + (s * w) / 2, y + 0.54, (i / 4) * (d - 0.06), 0.05, h - 0.54, 0.05, slim, "");
    for (let k = 0; k <= 9; k++) f.box(u + (s * w) / 2, y + 0.52 + (k / 9) * (h - 0.6), 0, 0.055, 0.045, d - 0.03, slim, "");
  }
}

function balconyBay(f: Facade, u: number, y: number, width: number, b: Building, next: () => number, lit: boolean, paint: Rgb): Pick<House["bays"][number], "open" | "iron" | "free"> {
  const mesh = f.mesh;
  const deep = 1;
  const stone: Look = { color: C.concrete, skin: Skin.stone, id: mesh.freshId() };
  const pane: Look = lit ? homeBehind(f, u, y, true, 0.95) : { color: C.glass, id: mesh.freshId() };
  f.panel(u - 0.56, u + 0.56, y + 0.08, y + 2.2, 0.02, pane);
  for (const s of [-1, 1]) f.box(u + s * 0.62, y + 0.08, 0, 0.12, 2.16, 0.08, { color: C.trim, skin: Skin.stone });
  f.box(u, y + 2.2, 0, 1.42, 0.14, 0.12, { color: C.trim, skin: Skin.stone });
  const bar: Look = { color: lit ? C.woodDark : scale(C.trim, 0.8), map: FINE_STROKES, id: mesh.freshId() };
  f.box(u, y + 0.08, 0.03, 0.06, 2.12, 0.04, bar);
  for (const part of [0.85, 1.6]) f.box(u, y + part, 0.03, 1.1, 0.05, 0.04, bar);
  const tone = scale(paint, 0.85 + next() * 0.3);
  for (const s of [-1, 1]) louvre(f, u + s * 0.57, y + 0.08, s, 0.54, 2.1, Math.PI - 0.1 - next() * 0.9, tone);
  // Slab with a drip edge; brackets only where no shop sign hangs below.
  f.box(u, y - 0.1, 0, width, 0.16, deep, stone, "");
  f.box(u, y - 0.15, deep - 0.1, width + 0.07, 0.24, 0.14, { ...stone, color: scale(C.concrete, 1.25) }, "");
  if (y > SHOP_FLOOR) for (const s of [-1, 1]) f.box(u + s * width * 0.36, y - 0.36, 0, 0.14, 0.28, deep * 0.42, stone, "");
  const kind = next();
  if (kind < 0.3) solidRail(f, u, y, width, deep, { color: scale(WALLS[b.wall].color, 1.1), skin: WALLS[b.wall].skin, id: mesh.freshId() });
  else if (kind < 0.55) blockRail(f, u, y, width, deep, next() > 0.5 ? hex("#c3b795") : hex("#a9b4cc"));
  else ironRail(f, u, y, width, deep);
  if (next() < 0.6) laundry(mesh, f.at(u - width / 2, y + 0.92, deep + 0.2), f.at(u + width / 2, y + 0.92, deep + 0.2), f.lee, next);
  const free: (-1 | 1)[] = [];
  for (const s of [-1, 1] as const) {
    if (next() >= 0.45) {
      free.push(s);
      continue;
    }
    const p = f.at(u + s * (width / 2 - 0.35), 0, deep - 0.32);
    mesh.lathe(p[0], y + 0.06, p[2], [[0.12, 0], [0.17, 0.26], [0, 0.26]], { color: hex("#9a4a34") }, 8);
    bush(mesh, [p[0], y + 0.62, p[2]], 0.3, 30, next, 1.2);
  }
  const open = next() >= 0.35;
  if (!open) {
    // Many balconies have been closed in with whatever glass was to hand.
    const steel: Look = { color: hex("#c3cbd9"), map: FINE_STROKES, id: mesh.freshId() };
    const panes = Math.max(3, Math.round(width / 0.7));
    for (let i = 0; i < panes; i++) {
      const [a, c] = [u - width / 2 + (i / panes) * width, u - width / 2 + ((i + 1) / panes) * width];
      f.box(a + 0.03, y + 1, deep - 0.08, 0.06, 1.42, 0.06, steel);
      if (i === 1) continue;
      f.panel(a + 0.05, c, y + 1.04, y + 2.38, deep - 0.05, lit && i % 2 ? { ...pane, glow: 0.6, id: 230 + i } : { color: scale(C.glass, 1.5 + (i % 2) * 0.5), id: 230 + i });
    }
    f.box(u + width / 2 - 0.03, y + 1, deep - 0.08, 0.06, 1.42, 0.06, steel);
    f.box(u, y + 2.38, 0, width + 0.1, 0.08, deep + 0.06, steel, "");
  }
  return { open, iron: kind >= 0.55, free };
}

function solidRail(f: Facade, u: number, y: number, width: number, deep: number, look: Look): void {
  f.box(u, y + 0.06, deep - 0.1, width, 0.84, 0.1, look);
  for (const s of [-1, 1]) f.box(u + s * (width / 2 - 0.05), y + 0.06, 0, 0.1, 0.84, deep - 0.1, look, "");
  const cap: Look = { color: C.trim, skin: Skin.stone, id: f.mesh.freshId() };
  f.box(u, y + 0.9, deep - 0.14, width + 0.08, 0.08, 0.18, cap, "");
  for (const s of [-1, 1]) f.box(u + s * (width / 2 - 0.05), y + 0.9, 0, 0.18, 0.08, deep - 0.14, cap, "");
  for (let i = 0; i < 3; i++) f.box(u - width / 2 + ((i + 0.5) * width) / 3, y + 0.2, deep, width / 3 - 0.22, 0.52, 0.03, { ...look, color: scale(look.color, 0.8), id: f.mesh.freshId() });
}

/** Pierced concrete blocks, the pattern of a thousand Cairo balconies. */
function blockRail(f: Facade, u: number, y: number, width: number, deep: number, color: Rgb): void {
  const look: Look = { color, skin: Skin.stone, id: f.mesh.freshId() };
  const hole: Look = { color: scale(C.concrete, 0.32), id: f.mesh.freshId() };
  const count = Math.max(4, Math.round(width / 0.42));
  const w = width / count;
  // The dark behind the blocks ends inside them, and the uprights stand in the lowest course.
  f.box(u, y + 0.08, deep - 0.09, width - 0.02, 0.8, 0.06, hole);
  for (const s of [-1, 1]) f.box(u + s * (width / 2 - 0.05), y + 0.06, 0, 0.1, 0.84, deep - 0.05, look, "");
  for (const yy of [0.06, 0.46, 0.84]) f.box(u, y + yy, deep - 0.05, width, 0.07, 0.07, look);
  for (let i = 0; i <= count; i++) f.box(u - width / 2 + i * w, y + 0.07, deep - 0.05, 0.06, 0.83, 0.06, look);
  for (let i = 0; i < count; i++) for (const yy of [0.13, 0.53]) {
    // A turned square in every block.
    const [c, m, r] = [u - width / 2 + (i + 0.5) * w, y + yy + 0.165, 0.165];
    const k = r * 0.62;
    for (const [a, p, q, e] of [[r, 0, 0, r], [0, r, -r, 0], [-r, 0, 0, -r], [0, -r, r, 0]] as const) {
      const s = k / r;
      f.sheet([[c + a, m + p, deep], [c + q, m + e, deep], [c + q * s, m + e * s, deep], [c + a * s, m + p * s, deep]], [0, 0, 1], look);
    }
  }
}

function ironRail(f: Facade, u: number, y: number, width: number, deep: number): void {
  const { mesh } = f;
  const iron: Look = { color: C.metal, map: FINE_STROKES, id: mesh.freshId() };
  const [u0, u1, out] = [u - width / 2, u + width / 2, deep - 0.05];
  for (const yy of [0.14, 0.76, 0.98]) {
    mesh.bar(f.at(u0, y + yy, out), f.at(u1, y + yy, out), yy > 0.9 ? 0.028 : 0.016, iron, 4);
    for (const at of [u0, u1]) mesh.bar(f.at(at, y + yy, 0), f.at(at, y + yy, out), yy > 0.9 ? 0.026 : 0.016, iron, 4);
  }
  const count = Math.round(width / 0.2);
  for (let k = 0; k <= count; k++) mesh.bar(f.at(u0 + (k / count) * width, y + 0.06, out), f.at(u0 + (k / count) * width, y + 0.76, out), 0.013, iron, 3);
  // A row of rings under the handrail.
  for (let k = 0; k < count; k += 1) f.disc(u0 + ((k + 0.5) / count) * width, y + 0.87, out + 0.012, 0.095, iron, 0, Math.PI * 2, 0.068);
  for (const at of [u0, u1]) for (let k = 1; k < 5; k++) mesh.bar(f.at(at, y + 0.06, (k / 5) * out), f.at(at, y + 0.76, (k / 5) * out), 0.013, iron, 3);
}

/** Lets everything below `edge` swing, the more the lower it hangs, and only ever to one side: along the wind (`lee` 1) or against it (-1). */
const hangs = (edge: number, share: number, lee: 1 | -1) => (at: Vec3): number => Math.max(0, edge - at[1]) * share * lee;

/** Cloths on a line. `lee` says which way the breeze lifts them, so that they never blow into the wall behind them. */
export function laundry(mesh: PaintMesh, a: Vec3, b: Vec3, lee: 1 | -1, next: () => number): void {
  const line = sagging(a, b, 0.05, 4);
  mesh.wire(line, 0.01, { color: C.trim, map: FINE_STROKES }, 3);
  const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const dir: Vec3 = [(b[0] - a[0]) / length, 0, (b[2] - a[2]) / length];
  for (let s = 0.12; s < length - 0.4; ) {
    const w = 0.32 + next() * 0.42;
    const h = 0.42 + next() * 0.55;
    const color = CLOTHS[Math.floor(next() * CLOTHS.length)]!;
    const y = a[1] - 0.04;
    const look: Look = { color, id: mesh.freshId(), sway: hangs(y, 0.1, lee) };
    const wave = (t: number, down: number): Vec3 => {
      const push = Math.sin(t * 7 + s * 5) * 0.05 * down;
      return [a[0] + dir[0] * (s + t * w) + dir[2] * push, y - down * h, a[2] + dir[2] * (s + t * w) - dir[0] * push];
    };
    for (let i = 0; i < 3; i++) mesh.twoSided(wave(i / 3, 1), wave((i + 1) / 3, 1), wave((i + 1) / 3, 0), wave(i / 3, 0), look);
    s += w + 0.05 + next() * 0.12;
  }
}

function airConditioner(f: Facade, u: number, y: number, next: () => number): void {
  const shell = hex("#b9b9c6");
  f.box(u, y, 0.08, 0.84, 0.58, 0.32, { color: shell }, "");
  const steel: Look = { color: C.metalDark, map: FINE_STROKES, id: f.mesh.freshId() };
  for (const s of [-0.3, 0.3]) f.box(u + s, y - 0.05, 0, 0.05, 0.05, 0.42, steel, "");
  // Fan behind its guard.
  f.disc(u + 0.12, y + 0.29, 0.405, 0.24, { color: C.metalDark, id: f.mesh.freshId() });
  f.disc(u + 0.12, y + 0.29, 0.412, 0.25, { color: scale(shell, 0.7), id: f.mesh.freshId() }, 0, Math.PI * 2, 0.215);
  const spin = next() * 3;
  for (let i = 0; i < 4; i++) f.disc(u + 0.12, y + 0.29, 0.41, 0.2, { color: scale(shell, 0.62), id: 240 + i }, spin + i * 1.571, spin + i * 1.571 + 0.7);
  f.disc(u + 0.12, y + 0.29, 0.416, 0.055, { color: shell, id: 245 });
  for (let i = 0; i < 4; i++) f.box(u - 0.29, y + 0.12 + i * 0.1, 0.4, 0.16, 0.035, 0.01, { color: scale(shell, 0.6), id: 246 });
  // Its drip hose runs down the wall.
  const long = 0.7 + next() * 0.9;
  f.mesh.wire([f.at(u - 0.36, y + 0.05, 0.2), f.at(u - 0.44, y - 0.1, 0.06), f.at(u - 0.4, y - long, 0.05)], 0.014, { color: hex("#d9d2c0") }, 4);
}
