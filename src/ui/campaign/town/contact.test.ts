import { describe, expect, it } from "vitest";
import { bakeContact, SHADOW_CELL, SHADOW_TOP } from "./contact";
import {
  AWNING_POSTS, BUILDINGS, CRATES, groundY, KAMAL_CHAIR, lampFoot, LAMPS, PALMS, PLANTERS, PROPS, seatAt, SHISHAS, spareChair, STOOL, TABLES,
} from "./layout";
import { X0, Z0 } from "./light";
import { STRIDE } from "./mesh";
import { TOWN_FRAGMENT } from "./shaders";
import { buildTown } from "./town";

const town = buildTown();
const field = bakeContact([town.mesh, ...town.loose.map(({ mesh }) => mesh)].map(({ footprints }) => footprints));

/** How dark the ground is at a place in the town, 0 to 1. */
const dark = (x: number, z: number, layer = 0): number => {
  const { width, data } = field;
  return data[(Math.floor((z - Z0) / SHADOW_CELL) * width + Math.floor((x - X0) / SHADOW_CELL)) * 4 + layer]! / 255;
};
/** The same, for a place given as steps to the side of something and along it. */
const beside = ({ x, z, heading }: { x: number; z: number; heading: number }, side: number, along: number): number =>
  dark(x + side * Math.cos(heading) + along * Math.sin(heading), z - side * Math.sin(heading) + along * Math.cos(heading));

describe("the shadows of still things", () => {
  it.each(["car", "car2"] as const)("are darkest under the body and at the tyres of the %s", (name) => {
    const car = PROPS[name];
    const [body, tyre, door, step] = [beside(car, 0, 0), beside(car, 0.76, 1.29), beside(car, 0.95, 0), beside(car, 1.15, 0)];
    expect(body).toBeGreaterThan(0.6);
    expect(tyre).toBeGreaterThan(body);
    expect(body).toBeGreaterThan(door);
    expect(door).toBeGreaterThan(step);
    expect(step).toBeGreaterThan(0.05);
    expect(beside(car, 1.8, 0)).toBe(0);
  });

  it.each([
    { name: "tuk-tuk", at: PROPS.tuktuk, touches: [[0, 0.98], [0.57, -0.95], [-0.57, -0.95]] },
    { name: "microbus", at: PROPS.microbus, touches: [[0.78, 1.5], [-0.78, 1.5], [0.78, -1.5], [-0.78, -1.5]] },
    { name: "fruit cart", at: { ...PROPS.cart, heading: 0 }, touches: [[0.7, 0.42], [-0.7, 0.42], [0.9, -0.42], [-0.9, -0.42]] },
    { name: "koshary cart", at: { ...PROPS.koshary, heading: 0 }, touches: [[0.55, 0.4], [-0.55, 0.4], [0.55, -0.4], [-0.55, -0.4]] },
    { name: "table with the water jars", at: { ...PROPS.jars, heading: 0 }, touches: [[0.6, 0.2], [-0.6, 0.2], [0.6, -0.2], [-0.6, -0.2]] },
  ])("hold the $name down, most of all where it touches the ground", ({ at, touches }) => {
    expect(beside(at, 0, 0)).toBeGreaterThan(0.4);
    for (const [side, along] of touches) expect(beside(at, side!, along!), `${side}, ${along}`).toBeGreaterThan(beside(at, 0, 0) + 0.1);
  });

  it("lie under every table and chair of the ahwa", () => {
    for (const table of TABLES) {
      expect(dark(table.x, table.z), `table ${table.x}, ${table.z}`).toBeGreaterThan(0.25);
      for (const angle of table.chairs) expect(beside(seatAt(table, angle), 0, 0), `chair ${angle}`).toBeGreaterThan(0.2);
    }
    expect(beside(KAMAL_CHAIR, 0, 0)).toBeGreaterThan(0.2);
    // The four legs of a chair stand darker than the ground under its seat.
    for (const [side, along] of [[0.19, 0.2], [-0.19, 0.2], [0.19, -0.2], [-0.19, -0.2]] as const) {
      expect(beside(KAMAL_CHAIR, side, along)).toBeGreaterThan(beside(KAMAL_CHAIR, 0, 0) + 0.1);
    }
  });

  it.each([
    { name: "planters", places: PLANTERS },
    { name: "lamp posts", places: LAMPS.filter(({ post }) => post !== "none").map(lampFoot) },
    { name: "awning posts", places: AWNING_POSTS },
    { name: "crates", places: CRATES.filter(({ y }) => y === 0) },
    { name: "water pipes", places: SHISHAS },
    { name: "palms", places: PALMS },
    { name: "feet of the benches", places: PROPS.benches.flatMap(({ x, z }) => [{ x, z: z - 0.68 }, { x, z: z + 0.68 }]) },
  ])("are smaller at the $name", ({ places }) => {
    for (const { x, z } of places) {
      expect(dark(x, z), `${x}, ${z}`).toBeGreaterThan(0.4);
      // Something else may stand close by, but never on every side.
      expect(Math.min(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => dark(x + dx! * 0.8, z + dz! * 0.8))), `around ${x}, ${z}`).toBe(0);
    }
  });

  it("are averaged over a whole stroke", () => {
    // Far away a stroke is longer than the shadow of a lamp post. With the dark of a single spot it would lie there like a stain.
    expect(TOWN_FRAGMENT).toMatch(/textureLod\(tContact,[^;]+,log2\([^;]*stroke/);
  });

  it("come and go with what a healing changes", () => {
    const layer = (patient: string, settled: boolean): number => 1 + town.loose.findIndex((piece) => piece.patient === patient && piece.settled === settled);
    const [before, after, stool] = [layer("kamal", false), layer("kamal", true), layer("mariam", true)];
    const [empty, taken] = [spareChair(false), spareChair(true)];
    expect([0, before, after].map((each) => dark(empty.x, empty.z, each) > 0.2)).toEqual([false, true, false]);
    expect([before, after].map((each) => dark(taken.x, taken.z, each) > 0.2)).toEqual([false, true]);
    expect([0, stool].map((each) => dark(STOOL.x, STOOL.z, each) > 0.2)).toEqual([false, true]);
  });

  it("stop at the walls of every house", () => {
    for (const { id, x: [x0, x1], z: [z0, z1] } of BUILDINGS) for (let x = x0 + 0.05; x < x1; x += 0.1) for (let z = z0 + 0.05; z < z1; z += 0.1) {
      if ([0, 1, 2, 3].some((layer) => dark(x, z, layer) > 0)) throw new Error(`${id} at ${x.toFixed(2)}, ${z.toFixed(2)}`);
    }
  });

  it("fall on the road, the pavement and the kerb between them, and on nothing that stands there", () => {
    for (const { data } of [town.mesh, ...town.loose.map(({ mesh }) => mesh)]) for (let at = 0; at < data.length; at += STRIDE) {
      const [x, y, z, , up] = data.slice(at, at + 5) as [number, number, number, number, number];
      if (up < 0.6 || y > SHADOW_TOP || y < -0.01 || [0, 1, 2, 3].every((layer) => dark(x, z, layer) === 0)) continue;
      if (Math.abs(y - groundY(x, z)) > 0.08) throw new Error(`Something at ${x.toFixed(2)}, ${y.toFixed(3)}, ${z.toFixed(2)}`);
    }
  });
});
