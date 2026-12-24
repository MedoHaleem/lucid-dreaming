import { HUT, louvre } from "./buildings";
import { C, facade, WALLS, type Facade, type House, type Side, type TownScene } from "./kit";
import { buildingHeight, CRATES, FLOOR, PLANTERS, PROPS, SHOP_FLOOR, type Shop } from "./layout";
import { blend, EDGE_ON, FINE_STROKES, hex, random, sagging, scale, Skin, type Look, type Vec3 } from "./mesh";

/**
 * What years add to a house: stones round the door, fallen plaster, pipes, cables, a gas bottle on the balcony.
 * Sizes come from docs/campaign/reference/views/houses/parts.json. Everything here has random numbers of its own
 * and is built after the rest of the town, so that no older wall changes its strokes.
 */

/** Ground-floor windows and the pillars between shops, by their middle along the wall. Walls nobody can see have none. */
export const GROUND: Readonly<Record<string, { windows?: Partial<Record<Side, readonly number[]>>; pillars?: readonly number[] }>> = {
  n1: { windows: { west: [2.2, 4.6, 7] }, pillars: [3.96] },
  school: { windows: { south: [2.4, 4.5, 6.6] } },
  n3: { pillars: [3.87] },
  n4: { windows: { east: [1.7, 4.4, 7.1] } },
  n5: { windows: { west: [2, 4.8, 7.4] } },
  pharmacy: { windows: { east: [6.3, 7.9] }, pillars: [8.27] },
  s1: { windows: { west: [2, 4.4, 6.8] }, pillars: [4.31] },
  s4: { pillars: [4.99] },
  s6: { windows: { east: [1.3, 2.9] } },
  q1: { windows: { south: [6.1, 16.4] }, pillars: [4.85, 10.55] },
  q2: { windows: { north: [12.3, 16.8] }, pillars: [6.5, 10.9] },
  l1: { windows: { east: [1.9, 4.3] } },
  l2: { windows: { west: [1.7, 6.9] } },
  l3: { windows: { south: [2.2, 4.6, 10.3, 12.7] } },
};

interface Patch {
  side: Side;
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}

export function details(scene: TownScene, house: House): void {
  const { b } = house;
  const next = random(b.seed * 97 + 5);
  const front = facade(scene, b, b.front);
  const close = facade(scene, b, b.front, EDGE_ON);
  const ground = GROUND[b.id];
  for (const [side, places] of Object.entries(ground?.windows ?? {}) as [Side, readonly number[]][]) {
    const f = facade(scene, b, side, EDGE_ON);
    for (const u of places) groundWindow(f, u, next, b.seed);
  }
  for (const shop of b.shops) if (shop.kind === "door") doorStones(close, shop);
  for (const u of ground?.pillars ?? []) close.box(u, 0, 0, 0.52, 3.34, 0.08, { color: scale(C.concrete, 1.08), skin: Skin.stone });
  const plastered = b.wall === "plaster" || b.wall === "blue";
  if (!plastered) for (const side of [b.front, ...(b.sides ?? [])]) frame(facade(scene, b, side), house, side);
  const bare = plastered ? fallenPlaster(scene, house, next) : [];
  canopies(front, house);
  hutDoor(scene, house, next);
  unitPipes(scene, house, next);
  cables(front, house, bare, next);
  drainBranches(front, house);
  gasBottles(front, house, next);
  roofEdge(scene, house, next);
}

/** Small window at street level, behind iron bars or closed shutters. */
function groundWindow(f: Facade, u: number, next: () => number, seed: number): void {
  const [low, high] = [1.15, 2.28];
  const stone: Look = { color: C.trim, skin: Skin.stone, id: f.mesh.freshId() };
  for (const s of [-1, 1]) f.box(u + s * 0.495, low, 0, 0.09, high - low, 0.05, stone);
  f.box(u, high, 0, 1.08, 0.14, 0.06, stone);
  f.box(u, low - 0.13, 0, 1.2, 0.13, 0.14, stone, "");
  const barred = next() < 0.5;
  const lit = barred && next() < 0.7;
  f.panel(u - 0.45, u + 0.45, low, high, 0.02, lit ? { color: C.lit, glow: 0.8 + next() * 0.3, id: f.mesh.freshId() } : { color: C.glass, id: f.mesh.freshId() });
  if (!barred) {
    const tone = scale([C.shutterGreen, C.shutterPale, C.shutterBlue, hex("#7a5236")][seed % 4]!, 0.8 + next() * 0.3);
    for (const s of [-1, 1]) louvre(f, u + s * 0.45, low, s, 0.445, high - low, 0.03, tone);
    return;
  }
  const sash: Look = { color: lit ? C.woodDark : scale(C.trim, 0.8), map: FINE_STROKES, id: f.mesh.freshId() };
  f.box(u, low, 0.022, 0.05, high - low, 0.02, sash);
  f.box(u, low + 0.7, 0.022, 0.9, 0.045, 0.024, sash);
  const iron: Look = { color: C.metalDark, map: FINE_STROKES, id: f.mesh.freshId() };
  for (let i = 0; i < 6; i++) f.mesh.bar(f.at(u - 0.4 + i * 0.16, low - 0.01, 0.085), f.at(u - 0.4 + i * 0.16, high + 0.01, 0.085), 0.012, iron, 4);
  for (const y of [low + 0.2, high - 0.2]) f.mesh.bar(f.at(u - 0.47, y, 0.085), f.at(u + 0.47, y, 0.085), 0.012, iron, 4);
}

/** Blocks up both sides of the street door and round its arch, light and dark in turn, with a keystone. */
function doorStones(f: Facade, { at, width }: Shop): void {
  const r = width / 2;
  const [spring, out, proud] = [2.18, 0.16, 0.19];
  const looks = [1.18, 0.82].map((k): Look => ({ color: scale(C.trim, k), skin: Skin.stone, id: f.mesh.freshId() }));
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) f.box(at + s * (r + 0.13), 0.23 + i * 0.217, out, 0.22, 0.2, proud - out, looks[i % 2]!, "");
  const key = 0.3 / (r + 0.13);
  const wedge = (Math.PI - key) / 8;
  const point = (t: number, k: number, o: number): Vec3 => [at + Math.cos(t) * k, spring + Math.sin(t) * k, o];
  for (let i = 0; i < 8; i++) {
    const from = i * wedge + (i > 3 ? key : 0) + 0.012;
    const [to, look] = [from + wedge - 0.024, looks[(i > 3 ? 7 - i : i) % 2 ? 0 : 1]!];
    const mid = (from + to) / 2;
    const [near, far] = [r + 0.01, r + 0.26];
    for (const [p, q] of [[from, mid], [mid, to]] as const) {
      f.sheet([point(p, near, proud), point(p, far, proud), point(q, far, proud), point(q, near, proud)], [0, 0, 1], look);
      f.sheet([point(p, far, out), point(q, far, out), point(q, far, proud), point(p, far, proud)], [Math.cos(mid), Math.sin(mid), 0], look);
      f.sheet([point(p, near, out), point(q, near, out), point(q, near, proud), point(p, near, proud)], [-Math.cos(mid), -Math.sin(mid), 0], look);
    }
    for (const [t, turn] of [[from, -1], [to, 1]] as const) {
      f.sheet([point(t, near, out), point(t, far, out), point(t, far, proud), point(t, near, proud)], [-Math.sin(t) * turn, Math.cos(t) * turn, 0], look);
    }
  }
  f.box(at, spring + r - 0.03, out - 0.01, 0.3, 0.34, 0.07, { ...looks[0]!, id: f.mesh.freshId() }, "");
}

/** Concrete columns and beams with brick filled in between them. A red top floor stands a little back from the rest. */
function frame(f: Facade, { b, bays }: House, side: Side): void {
  const own = bays.filter((bay) => bay.side === side);
  const pitch = f.len / Math.max(1, new Set(own.map(({ u }) => u)).size);
  for (const y of new Set(own.map((bay) => bay.y))) {
    const back = b.redTop && y + FLOOR >= buildingHeight(b) ? -0.05 : 0;
    const look: Look = { color: scale(C.concrete, 1.12), skin: Skin.stone, id: f.mesh.freshId() };
    f.box(f.len / 2, y + 2.275, back, f.len, 0.15, 0.03 - back, look, "");
    for (let u = pitch; u < f.len - 0.5; u += pitch) f.box(u, y + 0.1, back, 0.36, FLOOR - 0.26, 0.04 - back, { ...look, id: f.mesh.freshId() });
  }
}

/** Everything on a wall that a patch of brick or a pipe has to stay clear of. */
function taken({ b, bays, units, drain }: House): Patch[] {
  const spot = (side: Side, u: number, half: number, y0: number, y1: number): Patch => ({ side, u0: u - half, u1: u + half, y0, y1 });
  const top = buildingHeight(b);
  return [
    ...bays.map(({ side, u, y, wide, kind }) => (kind === "window" ? spot(side, u, 1.1, y + 0.68, y + 2.98) : spot(side, u, wide / 2 + 0.05, y - 0.45, y + 2.55))),
    // Air conditioners with their pipes and the loop of cable.
    ...units.flatMap(({ side, u, y }) => [spot(side, u, 0.46, y - 0.08, y + 0.62), spot(side, u + 0.45, 0.4, y - 1.05, y + 1.7)]),
    ...b.shops.map((shop) => spot(b.front, shop.at, shop.width / 2 + (shop.kind === "door" ? 0.38 : 0.28), 0, SHOP_FLOOR)),
    ...b.shops.filter((shop) => shop.kind === "door").map((shop) => spot(b.front, shop.at + shop.width / 2 + 0.57, 0.3, 1.4, 2.4)),
    ...(GROUND[b.id]?.pillars ?? []).map((u) => spot(b.front, u, 0.3, 0, SHOP_FLOOR)),
    ...(Object.entries(GROUND[b.id]?.windows ?? {}) as [Side, readonly number[]][]).flatMap(([side, places]) => places.map((u) => spot(side, u, 0.64, 1, 2.45))),
    spot(b.front, drain.u, 0.12, 0, top),
    ...Array.from({ length: b.floors }, (_, i) => spot(b.front, drain.u, 0.75, SHOP_FLOOR + FLOOR * i, SHOP_FLOOR + FLOOR * i + 0.5)),
    // The two cables over the shops, and what stands on the pavement in front of the wall.
    spot(b.front, 50, 60, 2.95, SHOP_FLOOR),
    ...[...PLANTERS, ...CRATES, PROPS.kiosk].flatMap(({ x, z }) => [b.front, ...(b.sides ?? [])].map((side) => {
      const along = side === "north" || side === "south";
      const away = along ? z - b.z[side === "north" ? 0 : 1] : x - b.x[side === "west" ? 0 : 1];
      return spot(Math.abs(away) < 3 ? side : b.front, along ? x - b.x[0] : z - b.z[0], Math.abs(away) < 3 ? 0.6 : 0, 0, 1.4);
    })),
    ...[b.front, ...(b.sides ?? [])].flatMap((side) => [
      ...Array.from({ length: b.floors }, (_, i) => spot(side, 50, 60, SHOP_FLOOR + FLOOR * i - 0.17, SHOP_FLOOR + FLOOR * i + 0.11)),
      spot(side, 50, 60, top - 0.36, top),
    ]),
  ];
}
const clear = (all: readonly Patch[], p: Patch): boolean =>
  !all.some((q) => q.side === p.side && q.u0 < p.u1 && q.u1 > p.u0 && q.y0 < p.y1 && q.y1 > p.y0);

/** Plaster comes off low on the wall, where damp rises, and higher up wherever there is room for a patch. */
function fallenPlaster(scene: TownScene, house: House, next: () => number): Patch[] {
  const { b } = house;
  const all = taken(house);
  const patches: Patch[] = [];
  const visible = (side: Side): boolean => side === b.front || Boolean(GROUND[b.id]?.windows?.[side]);
  const place = (low: boolean, sides: readonly Side[]): boolean => {
    for (let i = 0; i < 900; i++) {
      const side = sides[Math.floor(next() * sides.length)]!;
      const f = facade(scene, b, side, low ? EDGE_ON : 0);
      const size = 1 - Math.floor(i / 300) * 0.12;
      const [w, h] = low ? [1.5 * size, 0.9 * size] : [0.9, 0.45];
      const u = 0.35 + w / 2 + next() * (f.len - 0.7 - w);
      const y = low ? 0.15 : 2.46 + next() * (buildingHeight(b) - 2.9);
      const spot: Patch = { side, u0: u - w / 2, u1: u + w / 2, y0: y, y1: y + h };
      if (!clear(all, spot)) continue;
      all.push(spot);
      patches.push(spot);
      brickPatch(f, u, y + h / 2, w / 2, h / 2, next, WALLS[b.wall].color);
      return true;
    }
    return false;
  };
  const sides = [b.front, ...(b.sides ?? [])];
  place(true, sides.filter(visible));
  place(false, [b.front]);
  place(false, sides);
  return patches;
}

/** Bricks laid in mortar, inside a ragged rim of broken plaster. */
function brickPatch(f: Facade, u: number, y: number, w: number, h: number, next: () => number, wall: Look["color"]): void {
  const count = 14;
  // Squarer than an oval, since plaster breaks along the bricks.
  const reach = (t: number): number => 1 / Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t)), 0.78);
  const edge = Array.from({ length: count }, (_, i) => {
    const t = (i / count) * Math.PI * 2;
    const k = (0.8 + next() * 0.2) * reach(t);
    return [Math.cos(t) * k * w, Math.sin(t) * k * h] as const;
  });
  const at = (i: number, rim: number, out: number): Vec3 => {
    const [a, c] = edge[i % count]!;
    const long = Math.hypot(a, c);
    return [u + a * (1 - rim / long), y + c * (1 - rim / long), out];
  };
  /** From where to where a course of bricks between heights `c` and `d` lies inside the rim. */
  const span = (c: number, d: number): [number, number] => {
    let [from, to] = [-w, w];
    for (const [i, [p, q]] of edge.entries()) for (const v of [c, d]) {
      const [m, n] = edge[(i + 1) % count]!;
      // Left of every edge is inside, with 6 cm for the rim.
      const [rise, room] = [n - q, (m - p) * (v - q) + (n - q) * p - 0.06 * Math.hypot(m - p, n - q)];
      if (rise > 1e-6) to = Math.min(to, room / rise);
      else if (rise < -1e-6) from = Math.max(from, room / rise);
      else if (room < 0) return [0, 0];
    }
    return [from, to];
  };
  const mortar: Look = { color: scale(WALLS.brick.color, 0.5), id: f.mesh.freshId() };
  const rim: Look = { color: scale(wall, 1.35), skin: Skin.plaster, id: f.mesh.freshId() };
  for (let i = 0; i < count; i += 2) f.sheet([[u, y, 0.008], at(i, 0.05, 0.008), at(i + 1, 0.05, 0.008), at(i + 2, 0.05, 0.008)], [0, 0, 1], mortar);
  for (let i = 0; i < count; i++) f.sheet([at(i, 0, 0.004), at(i + 1, 0, 0.004), at(i + 1, 0.07, 0.022), at(i, 0.07, 0.022)], [0, 0, 1], rim);
  const ids = [f.mesh.freshId(), f.mesh.freshId(), f.mesh.freshId()];
  const [long, course] = [0.25, 0.1];
  for (let row = 0, c = -h; c < h; row++, c += course) {
    const [from, to] = span(c, c + course);
    for (let a = -w - (row % 2) * long * 0.5; a < w; a += long) {
      const [p, q] = [Math.max(a + 0.012, from), Math.min(a + long - 0.012, to)];
      if (q - p < 0.05) continue;
      const tone = blend(WALLS.brick.color, WALLS.redbrick.color, next());
      f.panel(u + p, u + q, y + c + 0.012, y + c + course - 0.012, 0.014, { color: scale(tone, 0.85 + next() * 0.45), map: FINE_STROKES, id: ids[(row + Math.round(a / long) + 90) % 3]! });
    }
  }
}

/** A thin slab keeps the sun off balconies that have no other floor above them. */
function canopies(f: Facade, { b, bays }: House): void {
  const top = buildingHeight(b);
  // Slabs that would nearly touch are poured as one.
  const slabs: [number, number][] = [];
  for (const { side, u, y, wide, open } of bays) {
    if (!open || side !== b.front || y + FLOOR < top) continue;
    const [from, to] = [u - wide / 2 - 0.1, u + wide / 2 + 0.1];
    const last = slabs.at(-1);
    if (last && from - last[1] < 0.4) last[1] = to;
    else slabs.push([from, to]);
  }
  for (const [from, to] of slabs) {
    const look: Look = { color: scale(C.concrete, 1.05), skin: Skin.stone, id: f.mesh.freshId() };
    f.box((from + to) / 2, top - 0.13, 0, to - from, 0.18, 1.03, look, "");
    f.box((from + to) / 2, top - 0.17, 1.02, to - from + 0.03, 0.24, 0.08, { ...look, color: scale(C.concrete, 1.3) }, "");
  }
}

/** The hut's door opens where the tanks, dishes and aerial leave 80 cm to walk, on the street side if it can. */
function hutDoor(scene: TownScene, { b, hut, onRoof }: House, next: () => number): void {
  const top = buildingHeight(b);
  const place = { x: [hut.x - HUT.x / 2, hut.x + HUT.x / 2], z: [hut.z - HUT.z / 2, hut.z + HUT.z / 2] } as const;
  const walls = [...new Set<Side>([b.front, "south", "north", "east", "west"])].map((side) => facade(scene, place, side));
  const reachable = (g: Facade, at: number): boolean => [-0.44, -0.22, 0, 0.22, 0.44].every((du) => [0.1, 0.27, 0.45, 0.62, 0.83].every((out) => {
    const [x, , z] = g.at(at + du, 0, out);
    const inside = x > b.x[0] + 0.2 && x < b.x[1] - 0.2 && z > b.z[0] + 0.2 && z < b.z[1] - 0.2;
    return inside && onRoof.every((thing) => Math.abs(x - thing.x) > thing.wide + 0.1 || Math.abs(z - thing.z) > thing.deep + 0.1);
  }));
  const spots = walls.flatMap((g) => [0, -0.35, 0.35, -0.75, 0.75].map((du) => ({ f: g, u: g.len / 2 + du })));
  const { f, u } = spots.find((spot) => reachable(spot.f, spot.u)) ?? spots[0]!;
  const tone = next() > 0.5 ? C.shutterBlue : C.woodDark;
  f.box(u, top + 0.02, 0, 0.87, 2.06, 0.03, { color: C.trim, skin: Skin.stone });
  f.box(u, top + 0.02, 0.03, 0.71, 1.98, 0.02, { color: tone, skin: Skin.wood });
  for (const y of [0.22, 1.08]) f.box(u, top + y, 0.05, 0.5, 0.7, 0.012, { color: scale(tone, 1.4), skin: Skin.wood });
  scene.mesh.box(hut.x, top + HUT.high, hut.z, HUT.x + 0.24, 0.14, HUT.z + 0.24, { color: scale(C.concrete, 1.15), skin: Skin.stone }, "");
}

/** Lagged pipes climb from the air conditioners, and their cables hang in a loop. */
function unitPipes(scene: TownScene, house: House, next: () => number): void {
  const all = taken({ ...house, units: [] });
  const ground = all.filter(({ y1 }) => y1 <= SHOP_FLOOR);
  for (const { side, u, y } of house.units) {
    if (next() < 0.5) continue;
    const f = facade(scene, house.b, side);
    const pipe: Look = { color: scale(C.trim, 1.25), map: FINE_STROKES, id: f.mesh.freshId() };
    const floor = SHOP_FLOOR + FLOOR * Math.floor((y - SHOP_FLOOR) / FLOOR);
    const end = Math.min(y + 1.64, floor + 2.68);
    const beside = u + 0.74;
    // Beside the unit where the wall is free, otherwise straight up from its top.
    const free = beside < f.len - 0.35 && clear(all, { side, u0: beside - 0.07, u1: beside + 0.07, y0: y + 0.2, y1: end });
    const line: Vec3[] = free
      ? [f.at(u + 0.4, y + 0.29, 0.2), f.at(beside - 0.12, y + 0.3, 0.13), f.at(beside, y + 0.44, 0.1), f.at(beside, end - 0.08, 0.1), f.at(beside, end, 0)]
      : [f.at(u + 0.13, y + 0.56, 0.2), f.at(u + 0.13, y + 0.76, 0.1), f.at(u + 0.13, end - 0.08, 0.1), f.at(u + 0.13, end, 0)];
    if (end - y > 1) f.mesh.wire(line, 0.05, pipe, 6);
    const inside = house.bays.some((bay) => bay.kind === "balcony" && bay.side === side && Math.abs(bay.u - u) < bay.wide / 2 + 0.4 && y >= bay.y && y < bay.y + FLOOR);
    // Over a door or a shop the loop ends above the floor slab, as it does inside a balcony.
    const over = !clear(ground, { side, u0: u - 0.05, u1: u + 0.45, y0: y - 1.05, y1: y });
    const drop = inside || over ? Math.min(1, y - floor - 0.2) : 1;
    if (drop > 0.3) f.mesh.wire([
      f.at(u, y + 0.02, 0.2),
      ...Array.from({ length: 9 }, (_, i) => f.at(u + 0.2 - Math.cos((i / 8) * Math.PI) * 0.2, y - drop + 0.2 - Math.sin((i / 8) * Math.PI) * 0.2, 0.11)),
      f.at(u + 0.4, y + 0.05, 0.1), f.at(u + 0.4, y + 0.12, 0),
    ], 0.015, { color: C.metalDark, map: FINE_STROKES }, 4);
  }
}

/** Three cables sag from insulator to insulator under the windows, and drop past the floor where a run ends. */
function cables(f: Facade, { b, bays, drain }: House, bare: readonly Patch[], next: () => number): void {
  const look: Look = { color: C.metalDark, map: FINE_STROKES, id: f.mesh.freshId() };
  const swag = (u0: number, u1: number, y: number, low: number): void => {
    for (let k = 0; k < 3; k++) f.mesh.wire(sagging(f.at(u0, y - k * 0.03, 0.05), f.at(u1, y - k * 0.03, 0.05), low * (0.7 + k * 0.15), 6), 0.013, look, 3);
  };
  // Runs stop 75 cm before the drain, and leave out a window with bare brick under it.
  const left = drain.u < f.len / 2;
  const own = bays.filter(({ side, kind, u, y }) => side === b.front && kind === "window" && clear(bare, { side, u0: u - 0.9, u1: u + 0.9, y0: y + 0.1, y1: y + 0.65 }))
    .sort((p, q) => p.y - q.y || p.u - q.u)
    .map(({ u, y }) => ({ y, u0: left ? Math.max(u - 0.825, drain.u + 0.75) : u - 0.825, u1: left ? u + 0.825 : Math.min(u + 0.825, drain.u - 0.75) }));
  for (const [i, { u0, u1, y }] of own.entries()) {
    const high = y + 0.54;
    for (const u of [u0, u1]) f.box(u, high - 0.08, 0, 0.1, 0.1, 0.1, { color: scale(C.trim, 1.5) }, "");
    swag(u0, u1, high, 0.2 + next() * 0.18);
    const after = own[i + 1];
    if (after && after.y === y && after.u0 - u1 < 1.9) swag(u1, after.u0, high, 0.16 + next() * 0.08);
    else f.mesh.wire([f.at(u1, high - 0.05, 0.06), f.at(u1 + 0.035, y + 0.16, 0.1), f.at(u1 + 0.035, y - 0.2, 0.1), f.at(u1 + 0.015, y - 0.28, 0.02)], 0.02, look, 4);
  }
}

/** On every floor a waste pipe joins the drain at a slant. */
function drainBranches(f: Facade, { b, drain }: House): void {
  const inward = drain.u < f.len / 2 ? 1 : -1;
  for (let floor = 1; floor < b.floors; floor++) {
    const y = SHOP_FLOOR + FLOOR * (floor - 1) + 0.16;
    const at = (along: number, up: number, out = 0.12): Vec3 => f.at(drain.u + inward * along, y + up, out);
    f.mesh.wire([at(0, 0), at(0.17, 0.15), at(0.52, 0.17), at(0.6, 0.17, 0.06), at(0.6, 0.17, 0)], 0.05, drain.look, 6);
    f.mesh.bar(at(0.6, 0.17, 0), at(0.6, 0.17, 0.05), 0.075, drain.look, 6);
    f.mesh.bar(at(0, -0.09), at(0, 0.09), 0.075, drain.look, 6);
    f.mesh.bar(at(0.13, 0.115), at(0.21, 0.155), 0.07, drain.look, 6);
  }
}

/** Cooking gas comes in bottles, kept out on the balcony with a hose through the wall. */
function gasBottles(f: Facade, { b, bays }: House, next: () => number): void {
  for (const { side, u, y, wide, open, iron, free } of bays) {
    // Behind a wall or a full rail nobody would see it.
    if (side !== b.front || !open || !iron || !free.length || next() < 0.3) continue;
    const s = free[Math.floor(next() * free.length)]!;
    const at = u + s * (wide / 2 - 0.32);
    const p = f.at(at, y + 0.06, 0.7);
    const paint: Look = { color: next() > 0.4 ? hex("#a4322f") : C.shutterBlue, map: FINE_STROKES, id: f.mesh.freshId() };
    f.mesh.lathe(p[0], p[1], p[2], [[0.12, 0], [0.12, 0.04], [0.16, 0.07], [0.16, 0.4], [0.13, 0.47], [0.06, 0.5], [0, 0.5]], paint, 10);
    f.mesh.lathe(p[0], p[1] + 0.49, p[2], [[0.1, 0], [0.11, 0.13], [0.08, 0.13], [0.08, 0]], { ...paint, color: scale(paint.color, 0.75) }, 8);
    f.mesh.bar([p[0], p[1] + 0.48, p[2]], [p[0], p[1] + 0.58, p[2]], 0.03, { color: C.brass }, 5);
    f.mesh.wire([[p[0], p[1] + 0.57, p[2]], f.at(at + s * 0.12, y + 0.55, 0.4), f.at(at + s * 0.1, y + 0.8, 0)], 0.012, { color: hex("#d98a2b"), map: FINE_STROKES }, 3);
  }
}

/** Stones along the parapet; on unfinished houses also stumps of columns, ready for a floor that never came. */
function roofEdge(scene: TownScene, { b }: House, next: () => number): void {
  const { mesh } = scene;
  const top = buildingHeight(b);
  const [[x0, x1], [z0, z1]] = [b.x, b.z];
  // Next-door copings meet, so every other house has smaller ones.
  const slim = (b.seed % 2) * 0.01;
  const [wide, thick] = [0.3 - slim * 2, 0.08 - slim];
  const stone: Look = { color: scale(C.trim, 1.08), skin: Skin.stone, id: mesh.freshId() };
  for (const z of [z0 + 0.1, z1 - 0.1]) mesh.box((x0 + x1) / 2, top + 0.8, z, x1 - x0 + 0.1 - slim * 2, thick, wide, stone, "");
  for (const x of [x0 + 0.1, x1 - 0.1]) mesh.box(x, top + 0.8, (z0 + z1) / 2, wide, thick, z1 - z0 - 0.2 - wide, stone, "ns");
  if (!b.redTop) return;
  const rebar: Look = { color: C.rust, map: FINE_STROKES, id: mesh.freshId() };
  for (const side of [b.front, ...(b.sides ?? [])]) {
    const f = facade(scene, b, side);
    const gaps = Math.max(2, Math.round(f.len / 3.5));
    for (let i = 1; i < gaps; i++) {
      const u = (i / gaps) * f.len;
      f.box(u, top, -0.33, 0.3, 0.95, 0.3, { color: C.concrete, skin: Skin.stone });
      for (const [du, out] of [[-0.09, -0.27], [0.09, -0.27], [-0.09, -0.09], [0.09, -0.09]] as const) {
        const lean = 1 + next() * 0.5;
        mesh.bar(f.at(u + du, top + 0.9, out), f.at(u + du * lean, top + 1.35 + next() * 0.35, out), 0.014, rebar, 3);
      }
    }
  }
}
