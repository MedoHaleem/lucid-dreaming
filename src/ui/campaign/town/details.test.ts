import { describe, expect, it } from "vitest";
import { HUT } from "./buildings";
import { GROUND } from "./details";
import { facade, type Side, type TownScene } from "./kit";
import { BUILDINGS, buildingHeight, type Building, type Shop } from "./layout";
import { PaintMesh, STRIDE } from "./mesh";
import { buildTown } from "./town";

const town = buildTown();
const house = (id: string): Building => BUILDINGS.find((b) => b.id === id)!;
/** How far a shopfront reaches along the wall on either side of its middle, frame and doorstep included. */
const half = ({ kind, width }: Shop): number => width / 2 + { shutter: 0.15, open: 0.25, door: 0.35, pharmacy: 0.07, ahwa: 0.17 }[kind];

/** Size of everything wholly inside a box in front of one wall, in a wall's own terms. */
function measure(id: string, side: Side, [u0, u1]: readonly [number, number], [y0, y1]: readonly [number, number], [o0, o1]: readonly [number, number]): number[] {
  const f = facade({ mesh: new PaintMesh() } as TownScene, house(id), side);
  const [o, along, out] = [f.at(0, 0, 0), f.at(1, 0, 0), f.at(0, 0, 1)];
  const { data } = town.mesh;
  const [low, high] = [[9, 99, 9], [-9, -9, -9]];
  const inside = ([u, y, d]: readonly number[]): boolean => u! >= u0 && u! <= u1 && y! >= y0 && y! <= y1 && d! >= o0 && d! <= o1;
  for (let at = 0; at < data.length; at += STRIDE * 3) {
    const corners = [0, 1, 2].map((k) => {
      const [x, y, z] = [data[at + k * STRIDE]! - o[0], data[at + k * STRIDE + 1]!, data[at + k * STRIDE + 2]! - o[2]];
      return [x * (along[0] - o[0]) + z * (along[2] - o[2]), y, x * (out[0] - o[0]) + z * (out[2] - o[2])];
    });
    if (corners.every(inside)) for (const corner of corners) corner.forEach((n, k) => {
      low[k] = Math.min(low[k]!, n);
      high[k] = Math.max(high[k]!, n);
    });
  }
  return [...low, ...high].map((n) => Math.round(n * 100));
}

describe("the details on the houses", () => {
  it("knows every house once", () => {
    expect(town.houses.map(({ b }) => b.id)).toEqual(BUILDINGS.map(({ id }) => id));
    for (const id of Object.keys(GROUND)) expect(house(id), id).toBeDefined();
  });

  it("keeps ground-floor windows and pillars clear of the shops, the corners and each other", () => {
    for (const [id, { windows = {}, pillars = [] }] of Object.entries(GROUND)) {
      const b = house(id);
      for (const side of new Set([b.front, ...(Object.keys(windows) as Side[])])) {
        const long = side === "north" || side === "south" ? b.x[1] - b.x[0] : b.z[1] - b.z[0];
        const spans = [
          ...(windows[side] ?? []).map((u) => [u - 0.6, u + 0.6]),
          ...(side === b.front ? [...pillars.map((u) => [u - 0.26, u + 0.26]), ...b.shops.map((shop) => [shop.at - half(shop), shop.at + half(shop)])] : []),
          [-1, 0.21], [long - 0.21, long + 1],
        ].sort((p, q) => p[0]! - q[0]!);
        spans.slice(1).forEach((span, i) => expect(span[0]! - spans[i]![1]!, `${id} ${side} at ${span[0]}`).toBeGreaterThanOrEqual(-0.001));
      }
    }
  });

  it("builds them at the sizes of parts.json", () => {
    // Window with its surround and sill, in the lane.
    const [wl, wb, , wr, wt, wo] = measure("l1", "east", [1.2, 2.6], [1, 2.45], [-0.001, 0.2]);
    expect([wr! - wl!, wb, wt, wo]).toEqual([120, 102, 242, 14]);
    // Pillar between two shops.
    expect(measure("s4", "north", [4.7, 5.3], [0, 3.4], [-0.001, 0.09])).toEqual([473, 0, 0, 525, 334, 8]);
    // Stones on one side of a street door.
    const [sl, sb, , sr, , so] = measure("n5", "south", [0.5, 0.86], [0.23, 2.17], [0.155, 0.21]);
    expect([sr! - sl!, sb, so]).toEqual([22, 23, 19]);
  });

  it("leaves 80 cm to walk in front of every roof hut's door", () => {
    const { data } = town.mesh;
    const corners = Array.from({ length: data.length / STRIDE }, (_, i) => [data[i * STRIDE]!, data[i * STRIDE + 1]!, data[i * STRIDE + 2]!] as const);
    for (const { b, hut } of town.houses) {
      const top = buildingHeight(b);
      const over = corners.filter(([x, y, z]) => x > b.x[0] && x < b.x[1] && z > b.z[0] && z < b.z[1] && y > top + 0.1);
      // The frame's face stands 3 cm off one wall of the hut.
      const off = (at: number, middle: number, size: number): number => Math.abs(at - middle) - size / 2 - 0.03;
      const frame = over.filter(([x, y, z]) => {
        const [p, q] = [off(x, hut.x, HUT.x), off(z, hut.z, HUT.z)];
        return Math.abs(y - top - 2.08) < 0.001 && Math.max(p, q) < 0.001 && Math.max(p, q) > -0.001;
      });
      const span = (k: 0 | 2): [number, number] => [Math.min(...frame.map((c) => c[k])), Math.max(...frame.map((c) => c[k]))];
      const [x, z] = [span(0), span(2)];
      const alongX = x[1] - x[0] > z[1] - z[0];
      const [across, face, middle] = alongX ? [x, z[0], hut.z] : [z, x[0], hut.x];
      expect(Math.round((across[1] - across[0]) * 100), b.id).toBe(87);
      const way = Math.sign(face - middle);
      const blocking = over.filter((c) => {
        const [u, d] = alongX ? [c[0], c[2]] : [c[2], c[0]];
        return u > across[0] && u < across[1] && (d - face) * way > 0.05 && (d - face) * way < 0.8 && c[1] < top + 2;
      });
      expect(blocking.length, `${b.id}: something stands in front of the door`).toBe(0);
    }
  });
});
