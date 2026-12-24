import { BOXES, C } from "./kit";
import { cross, FINE_STROKES, hex, type Look, norm, PaintMesh, random, STRIDE, type Vec3 } from "./mesh";
import { limb, merge, mould, type P3, type Shape } from "./sdf";

/**
 * The things the patients dream of, each alone around the origin: x runs to its own left, y up and z forward.
 * Sizes are centimetres read off docs/campaign/reference/views; parts.json beside those pictures lists them.
 */

type Range = readonly [number, number];

/** Building in centimetres; every part is brushed finely, because dreams are seen from close by. */
function workshop(mesh: PaintMesh) {
  const fine = (look: Look): Look => ({ map: FINE_STROKES, ...look, id: look.id ?? mesh.freshId() });
  const at = (side: number, up: number, front: number): Vec3 => [side / 100, up / 100, front / 100];
  const box = ([s0, s1]: Range, [u0, u1]: Range, [f0, f1]: Range, look: Look): void =>
    mesh.box((s0 + s1) / 200, u0 / 100, (f0 + f1) / 200, (s1 - s0) / 100, (u1 - u0) / 100, (f1 - f0) / 100, fine(look), "");
  /** A flat outline of [front, up] corners, as thick as `side` is wide. */
  const cut = ([s0, s1]: Range, outline: readonly Range[], own: Look): void => {
    const look = fine(own);
    const next = (i: number): Range => outline[(i + 1) % outline.length]!;
    const area = outline.reduce((sum, [f, u], i) => sum + u * next(i)[0] - f * next(i)[1], 0);
    const round = area > 0 ? outline : [...outline].reverse();
    round.forEach(([f, u], i) => {
      const [g, v] = round[(i + 1) % round.length]!;
      mesh.quad(at(s1, u, f), at(s0, u, f), at(s0, v, g), at(s1, v, g), look);
      if (i === 0 || i === round.length - 1) return;
      const [first, last] = [round[0]!, round[i + 1]!];
      mesh.tri(at(s1, first[1], first[0]), at(s1, u, f), at(s1, last[1], last[0]), [1, 0, 0], [1, 0, 0], [1, 0, 0], look);
      mesh.tri(at(s0, first[1], first[0]), at(s0, last[1], last[0]), at(s0, u, f), [-1, 0, 0], [-1, 0, 0], [-1, 0, 0], look);
    });
  };
  /** The same part on both sides. */
  const pair = (draw: (side: (range: Range) => Range) => void): void => {
    draw(([a, b]) => [a, b]);
    draw(([a, b]) => [-b, -a]);
  };
  /** Oval rings of [up, half width, half depth, middle in front], one above the other. */
  const loft = (rows: readonly (readonly [number, number, number, number])[], own: Look, around = 18): void => {
    const look = fine(own);
    const point = (row: number, i: number): Vec3 => {
      const [up, wide, deep, middle] = rows[Math.max(0, Math.min(rows.length - 1, row))]!;
      const a = (i / around) * Math.PI * 2;
      return at(Math.cos(a) * wide, up, middle + Math.sin(a) * deep);
    };
    const less = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const normal = (row: number, i: number): Vec3 => norm(cross(less(point(row + 1, i), point(row - 1, i)), less(point(row, i + 1), point(row, i - 1))));
    for (let row = 0; row < rows.length - 1; row++) for (let i = 0; i < around; i++) {
      const [a, b, c, d] = [[row, i], [row + 1, i], [row + 1, i + 1], [row, i + 1]] as const;
      const corner = ([r, k]: readonly [number, number]): [Vec3, Vec3] => [point(r, k), normal(r, k)];
      const [[pa, na], [pb, nb], [pc, nc], [pd, nd]] = [corner(a), corner(b), corner(c), corner(d)];
      mesh.tri(pa, pb, pc, na, nb, nc, look);
      mesh.tri(pa, pc, pd, na, nc, nd, look);
    }
  };
  /** Clay: a soft shape, in metres, inside a box given in centimetres. */
  const clay = (shape: Shape, low: P3, high: P3, cell: number, own: Look): void => {
    const look = fine(own);
    const { position, normal, index } = mould(shape, at(...low), at(...high), cell / 100);
    const corner = (from: Float32Array, i: number): Vec3 => [from[i * 3]!, from[i * 3 + 1]!, from[i * 3 + 2]!];
    for (let k = 0; k < index.length; k += 3) {
      const [a, b, c] = [index[k]!, index[k + 1]!, index[k + 2]!];
      mesh.tri(corner(position, a), corner(position, b), corner(position, c), corner(normal, a), corner(normal, b), corner(normal, c), look);
    }
  };
  /** A mark on a flat face, a hair in front of it: on top of something, or on its front. */
  const mark = (on: "top" | "front", [s0, s1]: Range, [a0, a1]: Range, height: number, look: Look): void => {
    const corners = on === "top"
      ? [at(s0, height, a1), at(s1, height, a1), at(s1, height, a0), at(s0, height, a0)] as const
      : [at(s0, a0, height), at(s1, a0, height), at(s1, a1, height), at(s0, a1, height)] as const;
    mesh.quad(...corners, fine(look), on === "top" ? [0, 1, 0] : [0, 0, 1]);
  };
  return { at, box, cut, pair, loft, clay, mark };
}

export interface Standing {
  x: number;
  y: number;
  z: number;
  heading: number;
}

/** Ids that a model's parts got in the scene it was copied into. */
const NAMED = new WeakMap<PaintMesh, Map<PaintMesh, Map<number, number>>>();
/** Where the paint id is among a corner's numbers. */
const ID = 9;

/** Copies a model into a scene, turned to `heading`. Its parts get ids of the scene, or strokes would run on into the wall behind. */
export function stamp(into: PaintMesh, model: PaintMesh, { x, y, z, heading }: Standing): void {
  const models = NAMED.get(into) ?? new Map<PaintMesh, Map<number, number>>();
  NAMED.set(into, models);
  const ids = models.get(model) ?? new Map<number, number>();
  models.set(model, ids);
  const named = (id: number): number => {
    if (!ids.has(id)) ids.set(id, into.freshId());
    return ids.get(id)!;
  };
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const { data } = model;
  for (let i = 0; i < data.length; i += STRIDE) {
    const [px, py, pz, nx, ny, nz] = [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!, data[i + 4]!, data[i + 5]!];
    into.data.push(x + px * c + pz * s, y + py, z - px * s + pz * c, nx * c + nz * s, ny, -nx * s + nz * c, ...data.slice(i + 6, i + ID), named(data[i + ID]!), ...data.slice(i + ID + 1, i + STRIDE));
  }
}

/** A desk for two with its bench, as in Egyptian state schools. Its front is turned to the teacher. */
export function schoolDesk(): PaintMesh {
  const mesh = new PaintMesh();
  const { box, cut, pair } = workshop(mesh);
  const wood: Look = { color: C.wood, id: mesh.freshId() };
  const plank: Look = { color: hex("#7d5538"), id: mesh.freshId() };
  const steel: Look = { color: C.metalDark, id: mesh.freshId() };
  box([-57.4, 57.4], [74.1, 76], [35.3, 56.4], plank);
  cut([-57.4, 57.4], [[35.3, 74.1], [35.3, 76], [-6.3, 70.6], [-6.3, 68.7]], plank);
  box([-54, 54], [56.1, 60.5], [4.4, 50.4], wood);
  box([-51.5, 51.5], [60.5, 74.1], [48.4, 50.4], wood);
  pair((side) => {
    cut(side([49.6, 51.5]), [[50.4, 60.5], [50.4, 74.1], [35.3, 74.1], [-1, 69.4], [2, 60.5]], wood);
    box(side([51.5, 54.3]), [0, 74.1], [50.4, 53.4], steel);
    cut(side([51.5, 54.3]), [[10.6, 0.5], [13.5, 0.5], [13.5, 45], [0.8, 70], [-2.2, 69.2], [10.6, 44.4]], steel);
    box(side([49.6, 52.4]), [0.5, 34], [-27.5, -24.6], steel);
    box(side([51.5, 54.3]), [0, 58.4], [-55.4, -52.7], steel);
    box(side([51.5, 54.3]), [0.5, 3.3], [-52.7, 50.4], steel);
    box(side([51.5, 54.3]), [33.9, 36], [-52.7, 50.4], steel);
    box(side([50.8, 55.2]), [0, 3.3], [49.7, 54], steel);
    box(side([50.8, 55.2]), [0, 3.3], [-55.8, -51.1], steel);
  });
  box([-51.5, 51.5], [0.5, 3.3], [50.4, 53.4], steel);
  box([-51.5, 51.5], [0.5, 3.3], [-55.4, -52.7], steel);
  box([-51.5, 51.5], [33.9, 36], [-27.5, -24.6], steel);
  box([-51.5, 51.5], [36, 38], [13.5, 50.4], wood);
  box([-56.7, 56.7], [36, 38], [-52.7, -21.5], plank);
  return mesh;
}

/** Somebody in the queue: a coat, a shawl and no face. The right hand is held out for a box; far ones are coarser. */
export function shadowCustomer(near = true): PaintMesh {
  const mesh = new PaintMesh();
  const { at, loft, clay } = workshop(mesh);
  const [sleeve, finger, around] = near ? [2.6, 0.6, 20] : [5, 2.6, 12];
  const coat: Look = { color: hex("#1c3a66"), id: mesh.freshId() };
  const shawl: Look = { color: hex("#24487c"), id: mesh.freshId() };
  loft([[0, 0.1, 0.1, 0.6], [0, 27.6, 27.2, 0.6], [2, 28, 27.4, 0.6], [30, 25.6, 25.8, 0.6], [60, 23.4, 24, 0.4], [90, 21, 21.4, 0], [112, 19.4, 19.6, -0.4], [126, 17, 16, -3]], coat, around);
  const hood: [number, number, number, number][] = [
    [111, 24, 18, -0.6], [110.6, 27.4, 21, -0.6], [114, 29.4, 21.8, -0.8], [120, 28.8, 20.6, -1.8], [126, 26.6, 18.6, -2.8], [130, 23.8, 17.3, -3.8],
    [134, 18.8, 17.4, -2.8], [138, 15.4, 18, -1.4], [145, 15, 18.4, -0.4], [152, 15.1, 18.3, 0], [158, 14.1, 16.9, 0.2], [164, 11.5, 13.9, 0.6], [168, 7.5, 9.2, 0.8], [169.6, 3.4, 4.2, 0.8], [170, 0.1, 0.1, 0.8],
  ];
  loft(hood, shawl, around);
  // Where a face would be.
  const dark: Look = { color: hex("#0f2140"), map: FINE_STROKES, id: mesh.freshId() };
  const [rings, spokes] = near ? [4, 28] : [2, 14];
  /** A point of the egg-shaped opening, a hair in front of the shawl: `out` runs from its middle to its edge. */
  const opening = (out: number, spoke: number): Vec3 => {
    const a = (spoke / spokes) * Math.PI * 2;
    const [side, up] = [10.6 * out * Math.cos(a), 152.5 + (a < Math.PI ? 11.6 : 15.7) * out * Math.sin(a)];
    const above = hood.findIndex(([row], i) => i > 1 && row >= up);
    const [low, high] = [hood[above - 1]!, hood[above]!];
    const [, wide, deep, middle] = low.map((v, i) => v + ((high[i]! - v) * (up - low[0])) / (high[0] - low[0])) as [number, number, number, number];
    return at(side, up, middle + deep * Math.sqrt(1 - (side / wide) ** 2) + 0.35);
  };
  for (let ring = 0; ring < rings; ring++) for (let i = 0; i < spokes; i++) {
    const [a, b, c, d] = [opening(ring / rings, i), opening((ring + 1) / rings, i), opening((ring + 1) / rings, i + 1), opening(ring / rings, i + 1)];
    const ahead: Vec3 = [0, 0, 1];
    mesh.tri(a, b, c, ahead, ahead, ahead, dark);
    if (ring > 0) mesh.tri(a, c, d, ahead, ahead, ahead, dark);
  }
  const arm = (...points: readonly P3[]): [P3, P3] => [at(...points[0]!) as P3, at(...points[1]!) as P3];
  const right = merge(0.012,
    limb(...arm([-24, 116, -1], [-26.2, 95, 0]), 0.055, 0.063), limb(...arm([-26.2, 95, 0], [-14.5, 91, 21]), 0.063, 0.046));
  // `mould` leaves the outermost cells of its box open, so every box here keeps two cells clear of the shape.
  clay(right, [-44, 78, -17], [-2, 128, 36], sleeve, coat);
  // An open palm, four fingers that come up a little at the tips, and a thumb to the side.
  const fingers = [[-14.4, -16, 38.8], [-11.9, -12.3, 41.8], [-9.4, -8.6, 41.6], [-7, -4.9, 38.6]] as const;
  const hand = merge(0.0025,
    limb(...arm([-14.6, 91, 21], [-12, 91, 26]), 0.027, 0.026), limb(...arm([-12.6, 91, 25], [-12.6, 91.1, 28.6]), 0.02, 0.018), limb(...arm([-9.4, 91, 25], [-8.6, 91.1, 28.6]), 0.02, 0.018),
    ...fingers.flatMap(([from, to, tip]) => [limb(...arm([from, 91.2, 29], [(from + to) / 2, 91, 35]), 0.0095, 0.009), limb(...arm([(from + to) / 2, 91, 35], [to, 92.6, tip]), 0.009, 0.0075)]),
    limb(...arm([-14, 91.2, 25], [-18, 93.4, 31.5]), 0.014, 0.011));
  clay(hand, near ? [-21, 86, 16] : [-26, 82, 12], [1, 99, 48], finger, { color: hex("#2d5288") });
  const left = limb(...arm([24, 116, -2], [27, 68, 0]), 0.058, 0.054);
  clay(left, [6, 50, -20], [43, 128, 16], sleeve, coat);
  clay(limb(...arm([27, 66, 1], [26.4, 55, 2.4]), 0.034, 0.028), [17, 45, -9], [37, 76, 12], near ? 1.6 : 2.6, { color: hex("#2d5288") });
  return mesh;
}

/** A blackboard on feet of its own. */
export function blackboard(): PaintMesh {
  const mesh = new PaintMesh();
  const { at, box, pair } = workshop(mesh);
  const wood: Look = { color: C.cane, id: mesh.freshId() };
  const board = hex("#1f4a3a");
  box([-97.3, 97.3], [76.5, 184.4], [-2.5, 3.6], { color: board });
  box([-102.9, 102.9], [184.4, 190], [-3.5, 4.8], wood);
  box([-102.9, 102.9], [70.9, 76.5], [-3.5, 4.8], wood);
  pair((side) => {
    box(side([97.3, 102.9]), [76.5, 184.4], [-3.5, 4.8], wood);
    box(side([103.2, 108.9]), [4.6, 145.5], [-3.5, 3.5], wood);
    for (const up of [[124, 140], [71, 87]] as const) box(side([102.9, 103.2]), up, [-2.4, 2.4], { color: C.metalDark });
    box(side([77.9, 122.9]), [0, 4.6], [-25.3, 25.3], wood);
  });
  box([-77.6, 77.6], [69, 71.4], [4.8, 14.2], wood);
  box([-77.6, 77.6], [71.4, 74], [12.8, 14.2], wood);
  // Where a wet cloth went over yesterday's lesson, stroke by stroke, and two stubs of chalk.
  const wiped: Look = { color: hex("#285445"), map: FINE_STROKES, id: mesh.freshId() };
  const cloth = [[-74, 141, -14, 149, 5.6], [-66, 134.5, 6, 144, 5], [-77, 128, -4, 137.5, 6], [-60, 121.5, 10, 131, 4.6], [-70, 117, -22, 123.5, 3.6],
    [-26, 100, 52, 110, 5.2], [-34, 94, 60, 105.5, 4.4], [-18, 89.5, 68, 99.5, 5.4], [6, 87.5, 62, 93.5, 3.4]] as const;
  cloth.forEach(([s0, u0, s1, u1, thick], i) => {
    const [front, end] = [3.7 + i * 0.02, 4 + (i % 3) * 3];
    mesh.quad(at(s0 + end, u0 - thick / 2, front), at(s1, u1 - thick / 2, front), at(s1 - end, u1 + thick / 2, front), at(s0, u0 + thick / 2, front), wiped, [0, 0, 1]);
  });
  for (const s of [-22, -12]) box([s, s + 6], [71.4, 72.6], [8, 9.2], { color: C.cool });
  return mesh;
}

/** The teacher's table; its closed panel looks at the class. */
export function teacherTable(): PaintMesh {
  const mesh = new PaintMesh();
  const { box, pair } = workshop(mesh);
  const wood: Look = { color: C.wood, id: mesh.freshId() };
  const plank: Look = { color: hex("#7d5538"), id: mesh.freshId() };
  box([-66, 66], [74.8, 78], [-49.5, 49.5], plank);
  pair((side) => {
    for (const front of [[38.8, 45.1], [-45.1, -38.8]] as const) box(side([55.3, 61.6]), [0, 74.8], front, wood);
    box(side([56.6, 60.2]), [63.6, 74.8], [-38.8, 38.8], wood);
  });
  // Towards the class: a panel between two rails.
  box([-55.3, 55.3], [69, 74.8], [40, 44.4], wood);
  box([-55.3, 55.3], [34.7, 40.5], [40, 44.4], wood);
  box([-55.3, 55.3], [40.5, 69], [40.8, 42.8], plank);
  // Towards the teacher: a drawer on the right, a fixed board on the left.
  box([-55.3, 55.3], [58.2, 74.8], [-42.4, -40], wood);
  box([-14.7, 55.3], [60.5, 72.6], [-43.4, -42.4], plank);
  box([-55.3, -17.8], [60.5, 72.6], [-43.4, -42.4], plank);
  box([-40.1, -33.6], [66.2, 67.5], [-45, -43.4], { color: C.brass });
  return mesh;
}

/** How the label looks each time somebody else reads it: its colour, and how long the lines on it are. */
const LABELS = [
  { ink: BOXES[1]!, lines: [4.2, 7.6, 3.3] },
  { ink: BOXES[2]!, lines: [7.2, 3, 5.4] },
  { ink: hex("#d9a441"), lines: [2.6, 6.2, 7.6] },
  { ink: BOXES[5]!, lines: [5.6, 4.4, 7] },
] as const;
export const LABEL_COUNT = LABELS.length;

/** A flat box of tablets on its long edge. Its label is front and back; nobody could read either. */
export function medicineBox(label = 0): PaintMesh {
  const mesh = new PaintMesh();
  const { box } = workshop(mesh);
  const { ink, lines } = LABELS[label]!;
  const glow = 0.55;
  const card: Look = { color: hex("#eef0e6"), glow, id: 3 };
  box([-6, 6], [0, 5.5], [-1, 1], card);
  // The band runs around all four sides.
  box([-6.03, 6.03], [0, 1.13], [-1.03, 1.03], { color: ink, glow, id: 4 });
  box([-6.03, 6.03], [1.28, 1.52], [-1.03, 1.03], { color: ink, glow, id: 4 });
  for (const front of [[1, 1.04], [-1.04, -1]] as const) {
    box([-5.25, -3.25], [2.3, 4.52], front, { color: ink, glow, id: 5 });
    lines.forEach((long, i) => box([-2.5, -2.5 + long], [4.05 - i * 0.87, 4.52 - i * 0.87], front, { color: hex("#7d828c"), glow, id: 6 }));
  }
  return mesh;
}

/** Half the width of the open register, and how deep and thick it lies. */
export const PAGE = { wide: 20.6, deep: 32, thick: 2.1 } as const;
const HALF = PAGE.deep / 2;
/** Forty names: two beside each other on every third ruled line of both pages. */
export const NAME_ROWS = 10;
const NAME_COLUMNS = [0, 8.3] as const;
const RULE = 0.754;
/** The ruled line that a name stands on. */
export const nameRowAt = (row: number): number => -HALF + 4.7 + (row + 1) * 3 * RULE;
/** Where the teacher signs, on the last page. */
export const SIGN_HERE = { side: [-19, -13], front: [HALF - 3.95, HALF - 1.6] } as const;
/** The red line on the right of each page, where a name begins. */
const margin = (half: 1 | -1): number => (half > 0 ? 16.8 : -3.4);

/**
 * One page of the open register with the cover under it, lying down. The reader sits in front of it, and it is an
 * Arabic book: -1, on the reader's left, is its last page.
 */
export function registerPage(half: 1 | -1, written = false): PaintMesh {
  const mesh = new PaintMesh();
  const { box, mark } = workshop(mesh);
  const over = ([a, b]: Range): Range => (half > 0 ? [a, b] : [-b, -a]);
  const top = PAGE.thick;
  box(over([0, PAGE.wide]), [0, 0.5], [-HALF, HALF], { color: hex("#7c2f2c"), id: 20 });
  box(over([0.45, 20.1]), [0.5, top], [-HALF + 0.5, HALF - 0.5], { color: hex("#e9dfbe"), id: 21 });
  box(over([0, 0.45]), [0.5, top + 0.06], [-HALF, HALF], { color: hex("#1f3136"), id: 26 });
  const [rule, red, frame] = [{ color: hex("#7fa3c2"), id: 22 }, { color: hex("#c25a4a"), id: 23 }, { color: hex("#3a4668"), id: 24 }];
  for (let line = 0; line <= NAME_ROWS * 3; line++) {
    const f = -HALF + 4.7 + line * RULE;
    mark("top", over([0.45, 19.7]), [f - 0.03, f + 0.03], top + 0.02, rule);
  }
  mark("top", [margin(half) - 0.04, margin(half) + 0.04], [-HALF + 0.5, HALF - 0.5], top + 0.03, red);
  if (half < 0) {
    const { side: [s0, s1], front: [f0, f1] } = SIGN_HERE;
    for (const f of [f0, f1]) mark("top", [s0 - 0.06, s1 + 0.06], [f - 0.06, f + 0.06], top + 0.04, frame);
    for (const s of [s0, s1]) mark("top", [s - 0.06, s + 0.06], [f0, f1], top + 0.04, frame);
  }
  if (written) for (let row = 0; row < NAME_ROWS; row++) ink(mesh, half, row);
  return mesh;
}

/** One name of two or three words, written leftwards: loops, tails and dots that spell nothing. */
function name(mesh: PaintMesh, half: 1 | -1, row: number, column: 0 | 1): void {
  const { at } = workshop(mesh);
  const next = random(60 + row * 2 + (half > 0 ? 1 : 0) + column * 40);
  const look: Look = { color: hex("#1d2748"), map: FINE_STROKES, id: 25 };
  const line = nameRowAt(row) - 0.35;
  const h = PAGE.thick + 0.05;
  const stroke = (points: readonly Range[], thick: number): void => {
    for (let i = 0; i < points.length - 1; i++) {
      const [[s0, f0], [s1, f1]] = [points[i]!, points[i + 1]!];
      const l = Math.hypot(s1 - s0, f1 - f0) || 1;
      const [ns, nf] = [(-(f1 - f0) / l) * thick, ((s1 - s0) / l) * thick];
      // A little longer at both ends, so that a bend has no gap.
      const [es, ef] = [((s1 - s0) / l) * 0.04, ((f1 - f0) / l) * 0.04];
      mesh.quad(at(s0 - es + ns, h, f0 - ef + nf), at(s1 + es + ns, h, f1 + ef + nf), at(s1 + es - ns, h, f1 + ef - nf), at(s0 - es - ns, h, f0 - ef - nf), look, [0, 1, 0]);
    }
  };
  const start = margin(half) - 0.7 - NAME_COLUMNS[column];
  let side = start;
  // A third word only where the next name leaves room for it.
  for (let word = 0; word < 2 || (word < 3 && start - side < 4.4); word++) {
    if (next() > 0.4) {
      // An alif stands by itself.
      stroke([[side, line - 1.25], [side - 0.05, line]], 0.07);
      side -= 0.42;
    }
    const joined: [number, number][] = [[side, line - 0.45], [side - 0.1, line]];
    const letters = 1 + Math.floor(next() * 3);
    for (let i = 0; i < letters; i++) {
      const [x] = joined[joined.length - 1]!;
      const kind = next();
      if (kind < 0.3) joined.push([x - 0.25, line], [x - 0.3, line - 1.05], [x - 0.36, line]);
      else if (kind < 0.65) joined.push([x - 0.2, line], [x - 0.36, line - 0.42], [x - 0.6, line - 0.36], [x - 0.66, line]);
      else joined.push([x - 0.25, line], [x - 0.33, line - 0.32], [x - 0.42, line]);
      if (next() > 0.45) for (let dot = 0; dot < 1 + Math.floor(next() * 2); dot++) {
        const [s, f] = [x - 0.3 - dot * 0.26, line + (kind < 0.65 ? 0.34 : -0.62)];
        stroke([[s, f], [s - 0.13, f]], 0.08);
      }
    }
    const [x] = joined[joined.length - 1]!;
    joined.push([x - 0.2, line + 0.02], [x - 0.34, line + 0.36], [x - 0.75, line + 0.46], [x - 1.05, line + 0.12]);
    stroke(joined, 0.075);
    side = x - 1.6;
  }
}

/** What stands on one line of a page. */
function ink(mesh: PaintMesh, half: 1 | -1, row: number): void {
  for (const column of [0, 1] as const) name(mesh, half, row, column);
}

/** The names of one row: on both pages, or on one of them. */
export function nameRow(row: number, pages: readonly (1 | -1)[] = [1, -1]): PaintMesh {
  const mesh = new PaintMesh();
  for (const half of pages) ink(mesh, half, row);
  return mesh;
}

/** Both pages, for measuring. */
export function register(): PaintMesh {
  const mesh = new PaintMesh();
  for (const half of [1, -1] as const) stamp(mesh, registerPage(half), { x: 0, y: 0, z: 0, heading: 0 });
  return mesh;
}
