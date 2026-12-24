import type { PatientId } from "../../../game/campaign/story";
import { blackboard, schoolDesk, type Standing, stamp, teacherTable } from "./dream-models";
import { BOXES, C, WALLS } from "./kit";
import type { Lamp, Solid } from "./layout";
import { FINE_STROKES, hex, type Look, PaintMesh, random, Skin, type Vec3 } from "./mesh";
import type { Elsewhere } from "./view";

/** The two rooms the patients go back to in their sleep, each closed around whoever dreams of it. */

type Range = readonly [number, number];
type Brick = (x: Range, y: Range, z: Range, look: Look, skip?: string) => void;

const bricks = (mesh: PaintMesh): Brick => ([x0, x1], [y0, y1], [z0, z1], look, skip = "b") =>
  mesh.box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, look, skip);

const solid = ([x0, x1]: Range, [z0, z1]: Range, h: number): Solid => ({ kind: "box", x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2, h });
const light = (x: number, y: number, z: number, color: string, power: number, radius: number): Lamp => ({ x, y, z, color, power, radius, post: "none", halo: 0 });

/** Two colours of square tiles, laid flat. */
function tiles(mesh: PaintMesh, [x0, x1]: Range, y: number, [z0, z1]: Range, size: number, colors: readonly [string, string], ids: readonly [number, number]): void {
  const [across, along] = [Math.round((x1 - x0) / size), Math.round((z1 - z0) / size)];
  const [w, d] = [(x1 - x0) / across, (z1 - z0) / along];
  for (let i = 0; i < across; i++) for (let k = 0; k < along; k++) {
    const [x, z, odd] = [x0 + i * w, z0 + k * d, (i + k) % 2];
    mesh.quad([x, y, z + d], [x + w, y, z + d], [x + w, y, z], [x, y, z], { color: hex(colors[odd]!), skin: Skin.stone, id: ids[odd]! }, [0, 1, 0]);
  }
}

// ---------- Mariam's counter ----------

/** The counter between her and the queue, in metres. */
export const COUNTER = { x: [-1.98, 1.38], z: [-2.2, -1.72], top: 0.86 } as const;
const SHOP = { x: [-3.4, 3.4], z: [-4.3, 0], high: 2.9 } as const;
/** How far the dark in front of the shop goes. */
const NIGHT = 41;

function pharmacy(): Elsewhere {
  const mesh = new PaintMesh();
  const brick = bricks(mesh);
  const next = random(5);
  const { x: [x0, x1], z: [z0, z1], high } = SHOP;
  const pale: Look = { color: hex("#b9cbd6"), skin: Skin.plaster, id: mesh.freshId() };
  const green = hex("#3f8f7a");
  const frame: Look = { color: hex("#dfe8ee"), id: mesh.freshId(), map: FINE_STROKES };

  mesh.quad([-NIGHT, -0.12, NIGHT], [NIGHT, -0.12, NIGHT], [NIGHT, -0.12, -12], [-NIGHT, -0.12, -12], { color: hex("#2b3358"), skin: Skin.road, id: mesh.freshId() }, [0, 1, 0]);
  tiles(mesh, [x0, x1], 0, [z0, z1 + 0.5], 0.42, ["#7f93b4", "#c3cfdc"], [11, 12]);
  brick([x0 - 0.1, x1 + 0.1], [-0.12, -0.004], [z0, z1 + 0.5], { color: hex("#a9bccb"), skin: Skin.stone });
  brick([x0 - 0.1, x1 + 0.1], [0, high], [z0 - 0.1, z0], pale);
  for (const [a, b] of [[x0 - 0.1, x0], [x1, x1 + 0.1]] as const) brick([a, b], [0, high], [z0, z1], pale);
  brick([x0 - 0.1, x1 + 0.1], [high, high + 0.1], [z0 - 0.1, z1], { color: hex("#cfdbe2"), skin: Skin.plaster }, "");

  // Shelves up to the ceiling on three sides, always full.
  const box = (): Look => ({ color: BOXES[Math.floor(next() * BOXES.length)]!, glow: 0.62, map: FINE_STROKES });
  const board: Look = { color: hex("#8fb3c4"), glow: 0.42, map: FINE_STROKES };
  let placed = 0;
  for (let row = 0; row < 5; row++) {
    const y = 0.5 + row * 0.44;
    brick([x0, x1], [y - 0.04, y], [z0, z0 + 0.32], board, "");
    for (let x = x0 + 0.1; x < x1 - 0.16; x += 0.15 + next() * 0.09) {
      const z = z0 + 0.27 + (placed++ % 2) * 0.012;
      brick([x, x + 0.1 + next() * 0.07], [y, y + 0.13 + next() * 0.19], [z - 0.16, z], box(), "bn");
    }
    for (const side of [-1, 1] as const) {
      const wall = side < 0 ? x0 : x1;
      const out = (near: number, far: number): Range => (side < 0 ? [wall + near, wall + far] : [wall - far, wall - near]);
      brick(out(0, 0.3), [y - 0.04, y], [z0 + 0.4, -0.5], board, "");
      for (let z = z0 + 0.5; z < -0.72; z += 0.17 + next() * 0.09) brick(out(0.05, 0.25 + (placed++ % 2) * 0.012), [y, y + 0.13 + next() * 0.19], [z, z + 0.12], box());
    }
  }

  // The counter, its front a lit case under glass.
  const { x: [c0, c1], z: [back, front], top } = COUNTER;
  const body: Look = { color: green, glow: 0.3, id: mesh.freshId(), map: FINE_STROKES };
  brick([c0 + 0.08, c1 - 0.08], [0, top - 0.05], [back + 0.05, front - 0.24], body);
  brick([c0 + 0.08, c1 - 0.08], [0, 0.34], [front - 0.24, front - 0.04], body);
  for (const x of [c0 + 0.08, c1 - 0.12]) brick([x, x + 0.04], [0.34, top - 0.05], [front - 0.24, front - 0.04], frame);
  brick([c0, c1], [top - 0.05, top], [back, front], { color: hex("#2c5f66"), glow: 0.55, id: mesh.freshId(), map: FINE_STROKES }, "");
  brick([c0 + 0.1, c1 - 0.1], [0.57, 0.585], [front - 0.24, front - 0.06], board, "");
  for (const y of [0.34, 0.585]) for (let x = c0 + 0.2; x < c1 - 0.28; x += 0.17 + next() * 0.08) brick([x, x + 0.12], [y, y + 0.07 + next() * 0.08], [front - 0.2, front - 0.1], box());
  // A till and a jar of sweets, out of the way of her hands.
  brick([c0 + 0.24, c0 + 0.64], [top, top + 0.18], [back + 0.1, back + 0.42], { color: hex("#5d6b8a"), glow: 0.35, map: FINE_STROKES });
  brick([c0 + 0.27, c0 + 0.61], [top + 0.18, top + 0.42], [back + 0.18, back + 0.23], { color: hex("#9fd8e8"), glow: 0.9, map: FINE_STROKES });
  mesh.lathe(c1 - 0.3, top, back + 0.28, [[0.1, 0], [0.12, 0.05], [0.12, 0.2], [0.07, 0.24], [0.07, 0.29], [0, 0.3]], { color: hex("#d9705a"), glow: 0.6, map: FINE_STROKES }, 10);

  // White tubes under the ceiling: the same light as in the shop.
  for (const x of [-1.9, 0.2, 2.2]) for (const z of [-3.1, -1.2]) brick([x - 0.75, x + 0.75], [high - 0.07, high - 0.015], [z - 0.06, z + 0.06], { color: hex("#f2fbff"), glow: 2.4 }, "");

  // Open to the night on the whole width.
  for (const x of [x0 - 0.06, x1 - 0.1]) brick([x, x + 0.16], [0, high], [z1 - 0.1, z1 + 0.08], frame);
  brick([x0 - 0.35, x1 + 0.35], [high - 0.1, high + 0.72], [z1 - 0.02, z1 + 0.16], { color: hex("#2f8f6e"), glow: 0.5 }, "");
  for (const y of [high - 0.14, high + 0.68]) brick([x0 - 0.4, x1 + 0.4], [y, y + 0.055], [z1 + 0.1, z1 + 0.24], { color: hex("#8ff0c4"), glow: 1.4 }, "");

  return {
    mesh, river: false,
    lamps: [light(-1.6, 2.7, -2.2, "#dff0ff", 0.42, 9), light(1.7, 2.7, -2.2, "#dff0ff", 0.42, 9), light(0, 2.6, 1.4, "#a8e6d2", 0.5, 8)],
    walls: [solid([x0 - 0.1, x1 + 0.1], [z0 - 0.1, z0], high), solid([x0 - 0.1, x0], [z0, z1], high), solid([x1, x1 + 0.1], [z0, z1], high)],
  };
}

// ---------- Kamal's class ----------

/** The classroom, two floors above the corniche. */
export const CLASS = { x: [-39, -31.2], z: [-5, 4.9], floor: 6.5, high: 3.2 } as const;
const MIDDLE = (CLASS.x[0] + CLASS.x[1]) / 2;
/** Everything stands on this line, down the middle of the class. */
export const AISLE = MIDDLE;
export const TABLE: Standing = { x: MIDDLE, y: CLASS.floor, z: -2.95, heading: 0 };
/** Forty names, so twenty desks for two; the teacher faces them. */
export const DESKS: readonly Standing[] = Array.from({ length: 20 }, (_, i) => ({
  x: MIDDLE + ((i % 4) - 1.5) * 1.72, y: CLASS.floor, z: -1.02 + Math.floor(i / 4) * 1.26, heading: Math.PI,
}));
const WINDOWS = [-2.75, 0.05, 2.85].map((z): Range => [z - 0.92, z + 0.92]);

function classroom(): Elsewhere {
  const mesh = new PaintMesh();
  const { x: [x0, x1], z: [z0, z1], floor, high } = CLASS;
  const raised = bricks(mesh);
  const brick: Brick = (x, [y0, y1], z, look, skip) => raised(x, [floor + y0, floor + y1], z, look, skip);
  const dado: Look = { color: hex("#4c8a83"), skin: Skin.plaster, id: mesh.freshId() };
  const cream: Look = { color: hex("#d3c08f"), skin: Skin.plaster, id: mesh.freshId() };
  const line: Look = { color: hex("#2f5a5c"), id: mesh.freshId() };
  const wood: Look = { color: C.wood, map: FINE_STROKES, id: mesh.freshId() };
  const [sill, head] = [0.95, 2.65];

  tiles(mesh, [x0, x1], floor, [z0, z1], 0.6, ["#8d8172", "#a59a86"], [11, 12]);
  brick([x0 - 0.2, x1 + 0.2], [-0.4, -0.01], [z0 - 0.2, z1 + 0.2], { color: WALLS.plaster.color, skin: Skin.plaster }, "");
  brick([x0 - 0.2, x1 + 0.2], [high, high + 0.2], [z0 - 0.2, z1 + 0.2], { color: hex("#b7ab8c"), skin: Skin.plaster }, "");
  const wall = (x: Range, z: Range): void => {
    brick(x, [0, sill], z, dado);
    brick(x, [sill, high], z, cream);
  };
  wall([x0, x1], [z0 - 0.2, z0]);
  wall([x0, x1], [z1, z1 + 0.2]);
  wall([x1, x1 + 0.2], [z0 - 0.2, z1 + 0.2]);
  brick([x0, x1], [sill - 0.02, sill + 0.03], [z0, z0 + 0.012], line);
  brick([x0, x1], [sill - 0.02, sill + 0.03], [z1 - 0.012, z1], line);
  brick([x1 - 0.012, x1], [sill - 0.02, sill + 0.03], [z0, z1], line);

  // Three windows over the river, with nothing behind them but the night.
  const outer: Range = [x0 - 0.2, x0];
  brick(outer, [0, sill], [z0 - 0.2, z1 + 0.2], dado);
  brick(outer, [head, high], [z0 - 0.2, z1 + 0.2], cream, "");
  const edges = [z0 - 0.2, ...WINDOWS.flat(), z1 + 0.2];
  for (let i = 0; i < edges.length; i += 2) brick(outer, [sill, head], [edges[i]!, edges[i + 1]!], cream);
  for (const [a, b] of WINDOWS) {
    const pane = (z: Range, y: Range): void => brick([x0 - 0.13, x0 - 0.06], y, z, wood, "");
    brick([x0 - 0.22, x0 + 0.07], [sill - 0.05, sill], [a - 0.05, b + 0.05], wood, "");
    for (const z of [a, (a + b) / 2 - 0.03, b - 0.06]) pane([z, z + 0.06], [sill, head]);
    for (const y of [sill, sill + 1.15, head - 0.06]) pane([a, b], [y, y + 0.055]);
  }

  // The door, shut, and a map of the Nile that he taught by.
  brick([x1 - 0.05, x1], [0, 2.15], [-4.35, -3.3], wood);
  brick([x1 - 0.07, x1 - 0.05], [0.12, 2.05], [-4.25, -3.4], { color: hex("#5b7f86"), map: FINE_STROKES });
  mesh.bar([x1 - 0.1, floor + 1.02, -3.5], [x1 - 0.1, floor + 1.02, -3.62], 0.014, { color: C.brass });
  brick([x1 - 0.03, x1], [1.12, 2.72], [-0.6, 0.62], { color: hex("#d8c288"), map: FINE_STROKES });
  for (const y of [1.08, 2.7]) mesh.bar([x1 - 0.03, floor + y, -0.68], [x1 - 0.03, floor + y, 0.7], 0.022, wood);
  const river: Vec3[] = [[0.1, 1.2], [0.02, 1.45], [0.16, 1.62], [-0.06, 1.82], [0.05, 2.05], [-0.04, 2.3]].map(([z, y]) => [x1 - 0.04, floor + y!, z!]);
  mesh.wire(river, 0.022, { color: hex("#3f77a8"), map: FINE_STROKES });
  for (const z of [-0.26, 0.16]) mesh.bar(river[river.length - 1]!, [x1 - 0.04, floor + 2.58, z], 0.015, { color: hex("#3f77a8") });

  stamp(mesh, blackboard(), { x: MIDDLE, y: floor, z: z0 + 0.32, heading: 0 });
  stamp(mesh, teacherTable(), TABLE);
  const desk = schoolDesk();
  for (const place of DESKS) stamp(mesh, desk, place);

  // One lamp hangs over the teacher's table.
  mesh.bar([MIDDLE, floor + high, TABLE.z], [MIDDLE, floor + 2.5, TABLE.z], 0.012, { color: C.metalDark });
  mesh.lathe(MIDDLE, floor + 2.3, TABLE.z, [[0.23, 0], [0.12, 0.13], [0.04, 0.2], [0, 0.21]], { color: hex("#3b6f63"), map: FINE_STROKES }, 14);
  mesh.lathe(MIDDLE, floor + 2.25, TABLE.z, [[0, 0], [0.05, 0.015], [0.065, 0.06], [0.03, 0.12]], { color: hex("#ffe2a0"), glow: 2.4, map: FINE_STROKES }, 10);

  return {
    mesh, river: true,
    lamps: [
      light(MIDDLE, floor + 2.25, TABLE.z, "#ffcf87", 1.2, 7.5),
      ...WINDOWS.map(([a, b]) => light(x0 + 0.5, floor + 2, (a + b) / 2, "#7fa6e6", 0.5, 5.5)),
    ],
    walls: [solid([x0 - 0.2, x0], [z0, z1], 4), solid([x1, x1 + 0.2], [z0, z1], 4), solid([x0, x1], [z0 - 0.2, z0], 4), solid([x0, x1], [z1, z1 + 0.2], 4)],
  };
}

export const DREAM_ROOMS: Record<PatientId, () => Elsewhere> = { mariam: pharmacy, kamal: classroom };
