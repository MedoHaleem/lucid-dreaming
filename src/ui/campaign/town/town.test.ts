import { describe, expect, it } from "vitest";
import { PILLAR } from "./buildings";
import { GROUND } from "./details";
import { facade, type Side, type TownScene } from "./kit";
import { BUILDINGS, FLOOR, KERB, SHOP_FLOOR, type Building, type Shop } from "./layout";
import { cross, EDGE_ON, PaintMesh, Skin, STRIDE, type Vec3 } from "./mesh";
import { PAINT } from "./shaders";
import { buildTown } from "./town";

/** A flat triangle in a shop's own terms: `along` the wall, `up` and `out` into the street. */
interface Face {
  towards: "front" | "side" | "up";
  sign: number;
  /** Where it lies on its own axis, and the box around it on the two others. */
  plane: number;
  low: [number, number];
  high: [number, number];
  map: number;
  paint: string;
}

/** Everything flat of a shopfront that can be seen from the street, the room behind it included. */
function shopfront(data: readonly number[], b: Building, shop: Shop): Face[] {
  const [wall, out] = b.front === "south" ? [b.z[1], 1] : [b.z[0], -1];
  const faces: Face[] = [];
  for (let at = 0; at < data.length; at += STRIDE * 3) {
    const corners = [0, 1, 2].map((i) => {
      const [x, y, z] = data.slice(at + i * STRIDE, at + i * STRIDE + 3) as [number, number, number];
      return [x - b.x[0] - shop.at, y, (z - wall) * out] as const;
    });
    if (corners.some(([u, y, o]) => Math.abs(u) > shop.width / 2 + 0.7 || y > 3.2 || o < -2.7 || o > 0.6)) continue;
    const normal = data.slice(at + 3, at + 6);
    const axis = normal.findIndex((n) => Math.abs(n) > 0.9999);
    // Nobody sees what faces the ground.
    if (axis < 0 || (axis === 1 && normal[1]! < 0)) continue;
    const flat = corners.map((corner) => corner.filter((_, i) => i !== axis) as [number, number]);
    const edge = (pick: (...of: number[]) => number): [number, number] => [pick(...flat.map(([p]) => p)), pick(...flat.map(([, q]) => q))];
    const [low, high] = [edge(Math.min), edge(Math.max)];
    // Halves of rectangles only: the rims of loaves and fruit touch each other without showing.
    if (flat.some((corner) => corner.some((n, i) => n !== low[i] && n !== high[i]))) continue;
    faces.push({
      towards: (["side", "up", "front"] as const)[axis]!, sign: Math.sign(normal[axis]!), plane: corners[0]![axis]!, low, high,
      map: data[at + 10]!, paint: data.slice(at + 6, at + STRIDE).join(),
    });
  }
  return faces;
}

/**
 * Places where two different paints lie in one plane and somebody in the town could see it.
 * The picture would flicker between them there, line by line.
 */
function flicker(data: readonly number[]): string[] {
  interface Flat { corners: Vec3[]; axis: number; sign: number; plane: number; low: number[]; high: number[]; paint: string }
  const flats: Flat[] = [];
  const points = new Float64Array((data.length / STRIDE) * 3);
  for (let at = 0, i = 0; at < data.length; at += STRIDE, i += 3) for (let k = 0; k < 3; k++) points[i + k] = data[at + k]!;
  for (let i = 0; i < points.length; i += 9) {
    const corners = [0, 3, 6].map((k): Vec3 => [points[i + k]!, points[i + k + 1]!, points[i + k + 2]!]);
    const [a, b, c] = corners as [Vec3, Vec3, Vec3];
    const n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    const size = Math.hypot(...n);
    const axis = n.findIndex((part) => Math.abs(part) > 0.9999 * size);
    if (size < 1e-8 || axis < 0) continue;
    const span = (pick: (...of: number[]) => number): number[] => [0, 1, 2].map((k) => pick(a[k]!, b[k]!, c[k]!));
    flats.push({ corners, axis, sign: Math.sign(n[axis]!), plane: a[axis]!, low: span(Math.min), high: span(Math.max), paint: data.slice((i / 3) * STRIDE + 6, (i / 3 + 1) * STRIDE).join() });
  }
  flats.sort((p, q) => p.axis - q.axis || p.sign - q.sign || p.plane - q.plane);
  // Where the player stands: along the street, in the lane and on the square.
  const eyes: Vec3[] = [];
  for (let x = -36; x <= 40; x += 4) for (const z of x < 24 ? [-4, 0, 4] : [-8, -3, 3, 8]) eyes.push([x, 2.1, z]);
  for (let z = -8; z >= -28; z -= 4) eyes.push([2.8, 2.1, z], [5.2, 2.1, z]);
  const hides = (eye: Vec3, spot: Vec3): boolean => {
    const [dx, dy, dz] = [spot[0] - eye[0], spot[1] - eye[1], spot[2] - eye[2]];
    for (let i = 0; i < points.length; i += 9) {
      const [ax, ay, az] = [points[i]!, points[i + 1]!, points[i + 2]!];
      const [ux, uy, uz, vx, vy, vz] = [points[i + 3]! - ax, points[i + 4]! - ay, points[i + 5]! - az, points[i + 6]! - ax, points[i + 7]! - ay, points[i + 8]! - az];
      const [hx, hy, hz] = [dy * vz - dz * vy, dz * vx - dx * vz, dx * vy - dy * vx];
      const turn = ux * hx + uy * hy + uz * hz;
      if (Math.abs(turn) < 1e-9) continue;
      const [sx, sy, sz] = [eye[0] - ax, eye[1] - ay, eye[2] - az];
      const u = (sx * hx + sy * hy + sz * hz) / turn;
      if (u < 0 || u > 1) continue;
      const [qx, qy, qz] = [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux];
      const v = (dx * qx + dy * qy + dz * qz) / turn;
      if (v < 0 || u + v > 1) continue;
      const t = (vx * qx + vy * qy + vz * qz) / turn;
      if (t > 0 && t < 0.9995) return true;
    }
    return false;
  };
  const found = new Set<string>();
  for (const [i, p] of flats.entries()) for (let k = i + 1; k < flats.length; k++) {
    const q = flats[k]!;
    if (q.axis !== p.axis || q.sign !== p.sign || q.plane - p.plane > 0.001) break;
    if (q.paint === p.paint) continue;
    const [low, high] = [p.low.map((n, m) => Math.max(n, q.low[m]!)), p.high.map((n, m) => Math.min(n, q.high[m]!))];
    const sides = [0, 1, 2].filter((m) => m !== p.axis);
    if (sides.some((m) => high[m]! - low[m]! < 0.004)) continue;
    const spot = low.map((n, m) => (n + high[m]!) / 2) as unknown as [number, number, number];
    if (![p, q].every(({ corners }) => within(corners, spot, p.axis))) continue;
    spot[p.axis] = q.plane + p.sign * 0.0005;
    const size = sides.reduce((area, m) => area * (high[m]! - low[m]!), 1);
    const looks = eyes.map((eye) => {
      const away = Math.hypot(eye[0] - spot[0], eye[1] - spot[1], eye[2] - spot[2]);
      return { eye, pixels: (size * 1.2e6 * (eye[p.axis]! - spot[p.axis]!) * p.sign) / away ** 3 };
    }).filter(({ pixels }) => pixels > 4).sort((m, n) => n.pixels - m.pixels);
    if (looks.slice(0, 6).some(({ eye }) => !hides(eye, spot))) found.add(`${"xyz"[p.axis]} ${p.sign > 0 ? "+" : "-"} at ${spot.map((n) => n.toFixed(2)).join(", ")}`);
  }
  return [...found];
}

/** Whether a triangle covers a spot, both seen along one axis. */
function within(corners: readonly Vec3[], spot: Vec3, axis: number): boolean {
  const [m, n] = [0, 1, 2].filter((k) => k !== axis) as [number, number];
  const turns = corners.map((a, i) => {
    const b = corners[(i + 1) % 3]!;
    return (b[m]! - a[m]!) * (spot[n]! - a[n]!) - (b[n]! - a[n]!) * (spot[m]! - a[m]!);
  });
  return turns.every((turn) => turn > -1e-7) || turns.every((turn) => turn < 1e-7);
}

const SHOPFRONTS = BUILDINGS.filter((b) => b.front === "south" || b.front === "north").flatMap((b) => b.shops.map((shop) => ({ b, shop, name: `${b.id} ${shop.kind}` })));

describe("the town's geometry", () => {
  const { mesh, loose } = buildTown();

  it("has only finite numbers and stays light enough for a phone", () => {
    expect(mesh.data.every(Number.isFinite)).toBe(true);
    expect(mesh.triangles).toBeLessThan(260_000);
  });

  it("draws what a healing changes on its own, before and after", () => {
    const pieces = loose.map(({ patient, settled }) => `${patient} ${settled}`).sort();
    expect(pieces).toEqual(["kamal false", "kamal true", "mariam true"]);
    for (const piece of loose) {
      expect(piece.mesh.triangles).toBeGreaterThan(40);
      expect(piece.mesh.triangles).toBeLessThan(600);
      expect(piece.mesh.rounds).toBe(mesh.rounds);
    }
    const [empty, taken] = [false, true].map((settled) => loose.find((piece) => piece.patient === "kamal" && piece.settled === settled)!.mesh);
    expect(taken!.triangles).toBe(empty!.triangles);
  });

  it("gives the school the third floor Kamal taught on", () => {
    expect(BUILDINGS.find(({ id }) => id === "school")!.floors).toBe(3);
  });

  it("lights the pharmacy from the tubes on its ceiling", () => {
    // How bright everything that shines in the room behind the window is, by where it is and which way it faces.
    const shining = (where: (y: number, up: number, out: number) => boolean): number => {
      const found: number[] = [];
      for (let at = 0; at < mesh.data.length; at += STRIDE) {
        const [x, y, z, , up, out, r, g, b, , , glow] = mesh.data.slice(at, at + STRIDE) as number[];
        if (x! < 13.2 || x! > 19.2 || z! > -6.1 || z! < -8.31 || y! > 2.8 || !glow || !where(y!, up!, out!)) continue;
        found.push((0.299 * r! + 0.587 * g! + 0.114 * b!) * glow);
      }
      return found.reduce((sum, one) => sum + one, 0) / found.length;
    };
    const wall = (low: number, high: number): number => shining((y, _, out) => out > 0.9 && y >= low && y <= high);
    const tubes = shining((y, up) => up < -0.9 && y > 2.6 && y < 2.75);
    expect(wall(1.8, 2.6)).toBeLessThan(tubes * 0.5);
    expect(wall(0.1, 0.9)).toBeLessThan(wall(1.8, 2.6) * 0.7);
    expect(shining((y, up) => up > 0.9 && y < 0.2)).toBeLessThan(wall(1.8, 2.6) * 0.5);
  });

  describe("the lit windows of the apartments", () => {
    interface Pane { x: number; z: number; floor: number; along: number; middle: number; tint: number; light: number }
    /** One entry for every flat piece that shines on an upstairs wall; the latticed bay window has its own light. */
    const panes = (data: readonly number[]): { rooms: Pane[]; flat: string[] } => {
      const rooms = new Map<string, Pane>();
      const flat: string[] = [];
      for (let at = 0; at < data.length; at += STRIDE * 3) {
        const [glow, skin] = [data[at + 11]!, data[at + 12]!];
        const middle = (k: number): number => (data[at + k]! + data[at + STRIDE + k]! + data[at + STRIDE * 2 + k]!) / 3;
        const [x, y, z] = [middle(0), middle(1), middle(2)];
        const wall = BUILDINGS.find((b) => [b.x[0] - x, x - b.x[1], b.z[0] - z, z - b.z[1]].every((out) => out < 1.05));
        if (!glow || !wall || (skin !== Skin.room && y < SHOP_FLOOR + 0.08) || Math.abs(data[at + 4]!) > 0.01) continue;
        const [r, tint, light] = data.slice(at + 6, at + 9) as [number, number, number];
        if (skin !== Skin.room) {
          if (glow < 2 && wall.id !== "n3") flat.push(`${wall.id} ${[x, y, z].map((n) => n.toFixed(1)).join(" ")}`);
          continue;
        }
        const along = Math.abs(data[at + 3]!) > 0.5 ? z : x;
        const floor = Math.floor((y - SHOP_FLOOR) / FLOOR);
        // The note says where the middle of the room is, within the 8 metres around the window.
        const from = r * 8 + 8 * Math.round((along - r * 8) / 8);
        rooms.set([wall.id, data.slice(at + 3, at + 6), floor, from.toFixed(1)].join(" "), { x, z, floor, along, middle: from, tint, light });
      }
      return { rooms: [...rooms.values()], flat };
    };
    const { rooms, flat } = panes(mesh.data);

    it("each look into a room right behind them", () => {
      expect(flat).toEqual([]);
      expect(rooms.length).toBeGreaterThan(30);
      for (const { along, middle } of rooms) expect(Math.abs(along - middle)).toBeLessThan(1.4);
    });

    it("do so on the ground floor too", () => {
      const shining: number[] = [];
      for (const b of BUILDINGS) for (const [side, places] of Object.entries(GROUND[b.id]?.windows ?? {}) as [Side, readonly number[]][]) {
        const f = facade({ mesh: new PaintMesh() } as TownScene, b, side);
        for (const u of places) {
          const [x, , z] = f.at(u, 0, 0);
          for (let at = 0; at < mesh.data.length; at += STRIDE) {
            const [px, y, pz] = mesh.data.slice(at, at + 3) as [number, number, number];
            if (mesh.data[at + 11] && Math.hypot(px - x, pz - z) < 0.5 && y > 0.9 && y < 2.5) shining.push(mesh.data[at + 12]!);
          }
        }
      }
      expect(shining.length).toBeGreaterThan(20);
      expect(new Set(shining)).toEqual(new Set([Skin.room]));
    });

    it("are no copies of their neighbours", () => {
      const apart = (a: number, b: number): number => Math.abs(a - b - Math.round(a - b));
      for (const [i, one] of rooms.entries()) for (const other of rooms.slice(i + 1)) {
        if (Math.hypot(one.x - other.x, one.z - other.z) > 4 || Math.abs(one.floor - other.floor) > 1) continue;
        expect(apart(one.tint, other.tint), `${one.x} ${one.z}`).toBeGreaterThan(0.07);
      }
    });

    it("are mostly warm, and a few are lit by a television or a tube", () => {
      const cool = rooms.filter(({ light }) => light > 0.8).length / rooms.length;
      expect(cool).toBeGreaterThan(0.05);
      expect(cool).toBeLessThan(0.3);
    });

    it("look the same on every visit", () => {
      expect(panes(buildTown().mesh.data)).toEqual({ rooms, flat });
    });
  });

  it("shares no paint id with the empty sky or the people", () => {
    for (const { data } of [mesh, ...loose.map((piece) => piece.mesh)]) for (let at = 9; at < data.length; at += STRIDE) {
      const id = data[at]!;
      if (id < 1 || id > 254) throw new Error(`Paint id ${id}`);
    }
  });

  it("never shows two paints in one spot anywhere in the town", () => {
    expect(flicker(mesh.data)).toEqual([]);
  }, 30_000);

  it("paints corner pillars as one only where they stand in one spot", () => {
    // Strokes carry colour within one id, so a dark pillar down the street would leave patches on a bright one in front of it.
    const pillars = BUILDINGS.flatMap((b) => b.x.flatMap((x) => b.z.map((z) => {
      const ids = new Set<number>();
      for (let at = 0; at < mesh.data.length; at += STRIDE) {
        const [fromX, fromZ] = [Math.abs(mesh.data[at]! - x), Math.abs(mesh.data[at + 2]! - z)];
        if (Math.abs(fromX - PILLAR / 2) < 1e-6 && Math.abs(fromZ - PILLAR / 2) < 1e-6) ids.add(mesh.data[at + 9]!);
      }
      return { name: `${b.id} ${x},${z}`, x, z, ids: [...ids] };
    })));
    const wrong: string[] = [];
    for (const [i, p] of pillars.entries()) {
      expect(p.ids, p.name).toHaveLength(1);
      for (const q of pillars.slice(i + 1)) {
        const apart = Math.max(Math.abs(p.x - q.x), Math.abs(p.z - q.z));
        if (apart < PILLAR ? p.ids[0] !== q.ids[0] : apart < 30 && p.ids[0] === q.ids[0]) wrong.push(`${p.name} and ${q.name}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("gives every stroke a colour from its own side of its own object", () => {
    // A smooth lookup would blend in the neighbour's colour at an edge, which shows as striped strokes.
    expect(PAINT).not.toMatch(/texture(Lod)?\(tColor/);
    // A dark side would show as specks on a light one.
    expect(PAINT).toContain("dot(octD(there.xy),N)>=.9");
  });

  it.each(SHOPFRONTS)("never paints two things in one spot at $name", ({ b, shop }) => {
    // The picture would flicker between them, line by line.
    const faces = shopfront(mesh.data, b, shop).sort((p, q) => p.plane - q.plane);
    const clashes = new Set<string>();
    for (const [i, face] of faces.entries()) for (let k = i + 1; k < faces.length && faces[k]!.plane - face.plane < 0.001; k++) {
      const other = faces[k]!;
      if (other.towards !== face.towards || other.sign !== face.sign || other.paint === face.paint) continue;
      const low = [0, 1].map((n) => Math.max(face.low[n]!, other.low[n]!));
      const high = [0, 1].map((n) => Math.min(face.high[n]!, other.high[n]!));
      if (low.every((from, n) => high[n]! - from > 0.001)) clashes.add(`${face.towards} ${face.plane.toFixed(3)}: ${low.map((n) => n.toFixed(2))} to ${high.map((n) => n.toFixed(2))}`);
    }
    expect([...clashes]).toEqual([]);
  });

  it.each(SHOPFRONTS.filter(({ shop }) => shop.kind !== "shutter"))("keeps the strokes on every post whole at $name", ({ b, shop }) => {
    const half = shop.width / 2;
    const posts = {
      open: [-half - 0.11, half + 0.11],
      door: [-half - 0.13, half + 0.13],
      ahwa: [-half, -half / 3, half / 3, half],
      pharmacy: [...[0, 1, 2, 3].map((i) => -half + ((shop.width - 1.4) * i) / 3), half],
      shutter: [],
    }[shop.kind];
    const faces = shopfront(mesh.data, b, shop).filter(({ towards, low, high }) => towards !== "up" && low[towards === "side" ? 0 : 1] < 1.2 && high[towards === "side" ? 0 : 1] > 1.8);
    for (const post of posts) {
      const fronts = faces.filter(({ towards, plane, low, high }) => towards === "front" && plane > 0.1 && plane < 0.2 && low[0] < post && high[0] > post);
      const sides = faces.filter(({ towards, plane, low, high }) => towards === "side" && Math.abs(plane - post) < 0.14 && low[1] < 0.05 && high[1] > 0.1);
      expect([fronts.length, sides.length]).toEqual([2, 4]);
      // From the doorway a side is seen almost edge-on, where ordinary strokes fall apart into dots.
      expect([...fronts, ...sides].every(({ map }) => map === EDGE_ON)).toBe(true);
    }
  });

  it("keeps the side walls of every shop whole when seen from the doorway", () => {
    for (const { b, shop, name } of SHOPFRONTS.filter(({ shop }) => shop.kind !== "shutter" && shop.kind !== "door")) {
      const walls = shopfront(mesh.data, b, shop).filter(({ towards, plane, low, high }) =>
        towards === "side" && Math.abs(Math.abs(plane) - shop.width / 2) < 0.001 && high[0] > KERB + 2.5 && low[1] < -1.6);
      expect(walls.length, name).toBe(4);
      expect(walls.every(({ map }) => map === EDGE_ON), name).toBe(true);
    }
  });
});
