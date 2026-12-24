import type { PatientId } from "../../../game/campaign/story";

/**
 * The riverside town in metres: x runs east, z runs south, y is up. The Nile
 * is in the west; the main street runs from the corniche to the square.
 */

export type Wall = "brick" | "redbrick" | "plaster" | "blue";

export interface Shop {
  /** Centre along the facade, in metres from the building's west corner. */
  at: number;
  width: number;
  kind: "open" | "shutter" | "pharmacy" | "ahwa" | "door";
  sign?: string;
  awning?: readonly [string, string];
}

export interface Building {
  id: string;
  x: readonly [number, number];
  z: readonly [number, number];
  floors: number;
  wall: Wall;
  /** Side facing the player, where the shops and balconies are. */
  front: "north" | "south" | "east" | "west";
  /** Other sides worth windows. */
  sides?: readonly ("north" | "south" | "east" | "west")[];
  shops: readonly Shop[];
  /** A newer red-brick storey on top. */
  redTop?: boolean;
  seed: number;
}

export interface Lamp {
  x: number;
  y: number;
  z: number;
  color: string;
  power: number;
  radius: number;
  /** Which lamp model stands here; "none" is light without a post. */
  post: "street" | "corniche" | "none";
  /** Drawn halo size in metres; 0 hides it. */
  halo: number;
  /** Direction the street lamp's arm points, in radians from east. */
  arm?: number;
}

export type Solid =
  | { kind: "box"; x: number; z: number; hw: number; hd: number; h: number; see?: boolean }
  | { kind: "post"; x: number; z: number; r: number; h: number; see?: boolean };

export const SHOP_FLOOR = 3.5;
export const FLOOR = 3;
export const KERB = 0.12;

export const RIVER_X = -39.4;

export const SPAWN = { x: -34.4, z: 0.6, heading: Math.PI / 2 } as const;

export interface PatientSpot {
  x: number;
  z: number;
  /** Direction they face, in radians from south (+z) towards east (+x). */
  heading: number;
  /** Where the banisher stands to talk. */
  stand: { x: number; z: number };
  seated: boolean;
  headY: number;
}

export const PATIENT_SPOTS: Record<PatientId, PatientSpot> = {
  mariam: { x: 18.6, z: -5.28, heading: 0.1, stand: { x: 19.1, z: -3.6 }, seated: false, headY: 1.56 },
  kamal: { x: -13.6, z: 3.55, heading: Math.PI + 0.5, stand: { x: -12.5, z: 2.1 }, seated: true, headY: 1.24 },
};
const MARIAM_SEATED: PatientSpot = { ...PATIENT_SPOTS.mariam, seated: true, headY: 1.18 };
/** Where a patient is now: once at peace, Mariam has sat down. */
export const spotOf = (id: PatientId, settled: boolean): PatientSpot => (settled && id === "mariam" ? MARIAM_SEATED : PATIENT_SPOTS[id]);

const AWNING_OCHRE = ["#d98a2b", "#c7984f"] as const;
const AWNING_GREEN = ["#3f7a6b", "#d8c28f"] as const;
const AWNING_RED = ["#a4493a", "#d8c28f"] as const;
const AWNING_BLUE = ["#35589c", "#b9cbd6"] as const;

export const BUILDINGS: readonly Building[] = [
  // North side, facing the street from behind z = -6
  { id: "n1", x: [-32, -23.4], z: [-15, -6], floors: 3, wall: "brick", front: "south", sides: ["west", "east"], redTop: true, seed: 11,
    shops: [{ at: 2.2, width: 2.6, kind: "shutter" }, { at: 5.9, width: 2.8, kind: "open", sign: "حلاق", awning: AWNING_BLUE }] },
  { id: "school", x: [-22, -13], z: [-22, -14.5], floors: 3, wall: "plaster", front: "south", sides: ["east"], seed: 12, shops: [] },
  { id: "n3", x: [-11.6, -4.8], z: [-15, -6], floors: 3, wall: "plaster", front: "south", sides: ["west"], seed: 13,
    shops: [{ at: 2, width: 2.6, kind: "open", sign: "مكتبة", awning: AWNING_GREEN }, { at: 5.2, width: 1.3, kind: "door" }] },
  { id: "n4", x: [-4.8, 2], z: [-15, -6], floors: 2, wall: "brick", front: "south", sides: ["east"], redTop: true, seed: 14,
    shops: [{ at: 3.3, width: 3.4, kind: "open", sign: "مخبز", awning: AWNING_RED }] },
  { id: "n5", x: [6, 11.4], z: [-15, -6], floors: 3, wall: "redbrick", front: "south", sides: ["west"], seed: 15,
    shops: [{ at: 1.5, width: 1.3, kind: "door" }, { at: 3.9, width: 2.2, kind: "shutter" }] },
  { id: "pharmacy", x: [11.4, 23], z: [-15, -6], floors: 2, wall: "plaster", front: "south", sides: ["east"], seed: 16,
    shops: [{ at: 4.8, width: 6.2, kind: "pharmacy", sign: "صيدلية الشفاء" }, { at: 9.9, width: 2.4, kind: "shutter" }] },
  // South side, facing north from behind z = 6
  { id: "s1", x: [-32, -21.4], z: [6, 15], floors: 2, wall: "redbrick", front: "north", sides: ["west"], seed: 21,
    shops: [{ at: 2.4, width: 2.8, kind: "shutter" }, { at: 7, width: 4.2, kind: "open", sign: "كشري", awning: AWNING_RED }] },
  { id: "ahwa", x: [-21.4, -9], z: [6, 15], floors: 2, wall: "blue", front: "north", seed: 22,
    shops: [{ at: 6.4, width: 9, kind: "ahwa", sign: "قهوة النجوم" }] },
  { id: "s3", x: [-9, -2], z: [6, 15], floors: 3, wall: "brick", front: "north", sides: ["west"], redTop: true, seed: 23,
    shops: [{ at: 1.4, width: 1.3, kind: "door" }, { at: 4.5, width: 2.8, kind: "shutter" }] },
  { id: "s4", x: [-2, 7.6], z: [6, 15], floors: 2, wall: "plaster", front: "north", sides: ["east"], seed: 24,
    shops: [{ at: 2.6, width: 3.2, kind: "open", sign: "عصير قصب", awning: AWNING_GREEN }, { at: 7, width: 2.6, kind: "shutter" }] },
  { id: "s6", x: [14.4, 23], z: [6, 15], floors: 3, wall: "brick", front: "north", sides: ["west", "east"], seed: 26,
    shops: [{ at: 2.3, width: 2.8, kind: "shutter" }, { at: 6, width: 2.8, kind: "open", sign: "خضار وفاكهة", awning: AWNING_OCHRE }] },
  // Around the square
  { id: "q1", x: [23, 41], z: [-20, -10], floors: 3, wall: "brick", front: "south", sides: ["west"], redTop: true, seed: 31,
    shops: [{ at: 3, width: 2.8, kind: "shutter" }, { at: 8, width: 1.4, kind: "door" }, { at: 13, width: 3.4, kind: "open", awning: AWNING_BLUE }] },
  { id: "q2", x: [23, 41], z: [10, 20], floors: 2, wall: "plaster", front: "north", sides: ["west"], seed: 32,
    shops: [{ at: 4, width: 2.8, kind: "shutter" }, { at: 9, width: 2.8, kind: "shutter" }, { at: 14.5, width: 1.4, kind: "door" }] },
  // Behind the lane
  { id: "l1", x: [-4.8, 2], z: [-26, -15.4], floors: 3, wall: "redbrick", front: "east", seed: 41, shops: [{ at: 7.6, width: 1.3, kind: "door" }] },
  { id: "l2", x: [6, 13], z: [-24, -15.4], floors: 2, wall: "brick", front: "west", seed: 42, shops: [{ at: 4, width: 1.3, kind: "door" }] },
  { id: "l3", x: [-3, 14], z: [-39, -31], floors: 3, wall: "plaster", front: "south", seed: 43, shops: [{ at: 7, width: 1.4, kind: "door" }] },
];

const SODIUM = "#ffa64a";
const OCHRE = "#ffb765";
const COOL = "#cfe6ff";

const streetLamp = (x: number, side: -1 | 1): Lamp => ({
  x, y: 5.1, z: side * 3.3, color: SODIUM, power: 3.2, radius: 8.5, post: "street", halo: 1.5, arm: side < 0 ? Math.PI / 2 : -Math.PI / 2,
});
const cornicheLamp = (z: number): Lamp => ({
  x: -38.3, y: 3.9, z, color: OCHRE, power: 1.6, radius: 10, post: "corniche", halo: 1.35,
});
const glow = (x: number, y: number, z: number, color: string, power: number, radius: number, halo = 0): Lamp => ({
  x, y, z, color, power, radius, post: "none", halo,
});

export const LAMPS: readonly Lamp[] = [
  cornicheLamp(-22), cornicheLamp(-11), cornicheLamp(0), cornicheLamp(11), cornicheLamp(22),
  streetLamp(-27, -1), streetLamp(-7.2, -1), streetLamp(9.2, 1), streetLamp(24.5, -1), streetLamp(-23, 1),
  // Shopfronts spill onto the pavement
  glow(18.6, 2.3, -5.8, COOL, 1.2, 2.7), glow(16.4, 2.4, -5.8, COOL, 0.5, 2.3), glow(14.2, 2.4, -5.8, COOL, 0.5, 2.3),
  glow(-17.6, 2.7, 4.4, OCHRE, 2.3, 5.4), glow(-12.6, 2.7, 4.4, OCHRE, 2.3, 5.4),
  glow(-26.1, 2.3, -5, OCHRE, 1.1, 5), glow(-9.6, 2.3, -5, OCHRE, 1, 5), glow(-1.5, 2.3, -5, SODIUM, 1.3, 5.5),
  glow(-25, 2.4, 5, SODIUM, 1.2, 5.5), glow(0.6, 2.4, 5, OCHRE, 1.1, 5.5), glow(20.4, 2.4, 5, OCHRE, 1.1, 5.5),
  glow(36, 2.4, -9, OCHRE, 1.1, 6), glow(10.4, 2.2, 4.3, OCHRE, 0.9, 4.5),
  // The square, the lane and its courtyard
  { x: 31.8, y: 5.4, z: 5.6, color: SODIUM, power: 2.8, radius: 9, post: "street", halo: 1.5, arm: -Math.PI / 2 },
  glow(41.9, 3, 0, "#ffd9a0", 1.6, 9), glow(4, 3.2, -15, SODIUM, 1.3, 7, 0.9), glow(4, 3.6, -27, OCHRE, 1.6, 8, 1),
];

/** Bulb strings hung across the street: two ends and how far they sag. */
export const STRINGS: readonly { a: readonly [number, number, number]; b: readonly [number, number, number]; sag: number }[] = [
  { a: [-20.6, 4.5, 5.9], b: [-23.2, 4.9, -5.9], sag: 0.9 },
  { a: [-9.6, 4.4, 5.9], b: [-11.4, 4.9, -5.9], sag: 0.9 },
  { a: [-20.6, 4.4, 5.9], b: [-9.6, 4.4, 5.9], sag: 0.5 },
  { a: [7.4, 4.7, 5.9], b: [6.2, 5, -5.9], sag: 0.9 },
];

export interface Palm {
  x: number;
  z: number;
  h: number;
  lean: number;
  seed: number;
}

export const PALMS: readonly Palm[] = [
  { x: -33.6, z: -17, h: 9.2, lean: 0.4, seed: 1 }, { x: -33.4, z: 17.5, h: 8.2, lean: -0.5, seed: 2 },
  { x: -19.4, z: -8.6, h: 7.6, lean: 0.5, seed: 3 }, { x: -15.2, z: -10.4, h: 9.6, lean: -0.3, seed: 4 },
  { x: 11, z: 9.6, h: 8.8, lean: 0.3, seed: 5 }, { x: 26.4, z: 7.6, h: 7.4, lean: 0.35, seed: 6 },
  { x: 37.6, z: -7.4, h: 9, lean: -0.4, seed: 7 }, { x: -33.6, z: -29, h: 10, lean: 0.2, seed: 8 },
];

export const SCHOOL_WALL = { x: [-23.4, -11.6], z: -6.2, h: 2.3, gate: [-18.6, -16.2] } as const;
export const LOT_WALL = { x: [7.6, 14.4], z: 6.2, h: 2.2 } as const;
export const TREE = { x: 32, z: 0.4 } as const;
export const MOSQUE = { x: [42.5, 58], z: [-8.5, 8.5], h: 6.2, minaret: { x: 45.4, z: -6.1 }, dome: { x: 51, z: 0.6 } } as const;

/** Where a lamp stands: a street lamp's arm holds the light a metre out from its post. */
export function lampFoot({ x, z, post, arm = 0 }: Lamp): { x: number; z: number } {
  return post === "street" ? { x: x - Math.cos(arm) * 1.05, z: z - Math.sin(arm) * 1.05 } : { x, z };
}

/** Seats at the ahwa: table centre and the chairs' angles around it. The way along the kerb to Kamal stays clear. */
export const TABLES: readonly { x: number; z: number; chairs: readonly number[]; game?: boolean }[] = [
  { x: -14.05, z: 2.85, chairs: [], game: true },
  { x: -16.9, z: 4.3, chairs: [0.9, 2.5, 4.6] },
  { x: -18.6, z: 3.2, chairs: [1.4, 4.9] },
  { x: -18.2, z: 5.1, chairs: [1.7, 4.4] },
  { x: -10.6, z: 4.55, chairs: [1.2, 4.7] },
];
export interface Seat {
  x: number;
  z: number;
  heading: number;
}

/** A chair pulled up to a table, `angle` around it. */
export const seatAt = (table: { x: number; z: number }, angle: number): Seat =>
  ({ x: table.x + Math.sin(angle) * 0.72, z: table.z + Math.cos(angle) * 0.72, heading: angle + Math.PI });

export const KAMAL_CHAIR: Seat = { x: PATIENT_SPOTS.kamal.x, z: PATIENT_SPOTS.kamal.z, heading: PATIENT_SPOTS.kamal.heading };
/** The chair across from Kamal. Nobody sits in it until he is at peace; then the next table takes it. */
export const spareChair = (taken: boolean): Seat => (taken ? seatAt(TABLES[1]!, 3.55) : { x: -14.55, z: 2.05, heading: 0.55 });
/** What Mariam sits on once she is at peace, and how high its seat is. */
export const STOOL = { x: PATIENT_SPOTS.mariam.x, z: PATIENT_SPOTS.mariam.z - 0.04, heading: PATIENT_SPOTS.mariam.heading, high: 0.45 } as const;

export const SHISHAS = [{ x: -18.75, z: 5.62 }, { x: -11.9, z: 5.2 }] as const;
/** Posts under the front edge of the ahwa's awning. */
export const AWNING_POSTS = [{ x: -19.7, z: 3.4 }, { x: -15, z: 3.4 }, { x: -10.3, z: 3.4 }] as const;
export const PLANTERS = [
  { x: -33, z: -7.4 }, { x: -33, z: 7.4 }, { x: -33, z: -13 }, { x: -33, z: 13 }, { x: -20.2, z: 5.4 }, { x: -10, z: 5.4 },
  { x: 12, z: -5.4 }, { x: 24, z: 9 }, { x: 24, z: -9 },
] as const;
/** Wooden crates against the shops; `y` is where they stand on one another. */
export const CRATES = [
  { x: -3.9, y: 0, z: -5.4 }, { x: -3.4, y: 0, z: -5.5 }, { x: -3.7, y: 0.3, z: -5.45 }, { x: 21.7, y: 0, z: 5.4 }, { x: 21.2, y: 0, z: 5.5 },
] as const;

export const PROPS = {
  kiosk: { x: 27.2, z: -7.6 },
  cart: { x: 1.2, z: 4.3 },
  koshary: { x: 10.4, z: 4.75 },
  jars: { x: -14.6, z: -5.55 },
  tuktuk: { x: 5.1, z: -20.4, heading: 0.25 },
  microbus: { x: -34.7, z: 21.4, heading: 0 },
  car: { x: -28.2, z: 3.1, heading: Math.PI / 2 },
  car2: { x: 19.4, z: 3.1, heading: Math.PI / 2 },
  loft: { x: 9.2, z: -20, roofY: SHOP_FLOOR + FLOOR },
  /** Street cats: one waits by the ahwa, one has the warm bonnet of the parked car, one watches the river. */
  cats: [{ x: -15.3, y: KERB, z: 4.9, heading: 2.6, coat: "#c98a4a" }, { x: 21, y: 0.93, z: 3.0, heading: -2.4, coat: "#4a4358" }, { x: RIVER_X - 0.3, y: 1.2, z: 2.7, heading: -1.2, coat: "#d9cbb0" }],
  benches: [{ x: -36.6, z: -6 }, { x: -36.6, z: 6 }, { x: -36.6, z: 16 }],
} as const;

const box = (x0: number, x1: number, z0: number, z1: number, h: number, see = false): Solid => ({
  kind: "box", x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: Math.abs(x1 - x0) / 2, hd: Math.abs(z1 - z0) / 2, h, ...(see ? { see } : {}),
});
const post = (x: number, z: number, r: number, h: number, see = false): Solid => ({ kind: "post", x, z, r, h, ...(see ? { see } : {}) });

export const buildingHeight = (b: Building): number => SHOP_FLOOR + FLOOR * (b.floors - 1);

/** Never moves, whoever is healed. */
const FIXED: readonly Solid[] = [
  ...BUILDINGS.map((b) => box(b.x[0], b.x[1], b.z[0], b.z[1], buildingHeight(b) + 0.9)),
  box(SCHOOL_WALL.x[0], SCHOOL_WALL.gate[0], -6.4, -6, SCHOOL_WALL.h),
  box(SCHOOL_WALL.gate[0], SCHOOL_WALL.gate[1], -6.35, -6.05, 2, true),
  box(SCHOOL_WALL.gate[1], SCHOOL_WALL.x[1], -6.4, -6, SCHOOL_WALL.h),
  box(LOT_WALL.x[0], LOT_WALL.x[1], 6, 6.4, LOT_WALL.h),
  box(MOSQUE.x[0], MOSQUE.x[1], MOSQUE.z[0], MOSQUE.z[1], MOSQUE.h),
  // Its portal and the step before it.
  box(MOSQUE.x[0] - 0.5, MOSQUE.x[0], -1.8, 1.8, 5.4), box(MOSQUE.x[0] - 1, MOSQUE.x[0], -1.7, 1.7, 0.36, true),
  // Edges of the walkable town: river railing, corniche ends, the square's corners, the courtyard.
  box(RIVER_X - 1, RIVER_X, -40, 40, 1, true),
  box(-40, -31, -27.4, -26.4, 1.1, true), box(-40, -31, 26.4, 27.4, 1.1, true),
  box(-32, -30.5, -27, -15, 2.6), box(-32, -30.5, 15, 27, 2.6),
  box(41, 42.5, -11, -8.4, 2.4), box(41, 42.5, 8.4, 11, 2.4),
  box(-5, -3, -31.2, -26, 2.6), box(12.6, 14, -31.2, -24, 2.6),
  // Street furniture
  ...LAMPS.filter((lamp) => lamp.post !== "none").map((lamp) => post(lampFoot(lamp).x, lampFoot(lamp).z, 0.16, lamp.y, true)),
  ...PLANTERS.map(({ x, z }) => post(x, z, 0.36, 1.1, true)),
  ...CRATES.map(({ x, z }) => box(x - 0.23, x + 0.23, z - 0.17, z + 0.17, 0.6, true)),
  ...SHISHAS.map(({ x, z }) => post(x, z, 0.16, 0.9, true)),
  ...AWNING_POSTS.map(({ x, z }) => post(x, z, 0.06, 2.5, true)),
  ...PALMS.map((palm) => post(palm.x, palm.z, 0.3, palm.h, true)),
  ...TABLES.map((table) => post(table.x, table.z, 0.42, 0.75, true)),
  ...TABLES.flatMap((table) => table.chairs.map((a) => post(seatAt(table, a).x, seatAt(table, a).z, 0.27, 0.9, true))),
  post(KAMAL_CHAIR.x, KAMAL_CHAIR.z, 0.34, 0.9, true),
  post(TREE.x, TREE.z, 1.7, 0.6, true), post(TREE.x, TREE.z, 0.42, 3),
  box(PROPS.kiosk.x - 1.2, PROPS.kiosk.x + 1.2, PROPS.kiosk.z - 0.9, PROPS.kiosk.z + 0.9, 2.5),
  box(PROPS.cart.x - 1.1, PROPS.cart.x + 1.1, PROPS.cart.z - 0.6, PROPS.cart.z + 0.6, 1.9),
  box(PROPS.koshary.x - 0.95, PROPS.koshary.x + 0.95, PROPS.koshary.z - 0.5, PROPS.koshary.z + 0.5, 1.9),
  box(PROPS.jars.x - 0.75, PROPS.jars.x + 0.75, PROPS.jars.z - 0.35, PROPS.jars.z + 0.35, 1.2, true),
  box(PROPS.tuktuk.x - 0.75, PROPS.tuktuk.x + 0.75, PROPS.tuktuk.z - 1.35, PROPS.tuktuk.z + 1.35, 1.7),
  box(PROPS.microbus.x - 0.95, PROPS.microbus.x + 0.95, PROPS.microbus.z - 2.45, PROPS.microbus.z + 2.45, 2),
  box(PROPS.car.x - 2.1, PROPS.car.x + 2.1, PROPS.car.z - 0.85, PROPS.car.z + 0.85, 1.4, true),
  box(PROPS.car2.x - 2.1, PROPS.car2.x + 2.1, PROPS.car2.z - 0.85, PROPS.car2.z + 0.85, 1.4, true),
  ...PROPS.benches.map((bench) => box(bench.x - 0.3, bench.x + 0.3, bench.z - 0.95, bench.z + 0.95, 0.5, true)),
];

/**
 * Everything the hero bumps into, given who is at peace. `see` marks things the camera
 * may pass through; boxes up to 1.9 m let lamp light over them.
 */
export function solidsWith(settled: ReadonlySet<PatientId>): readonly Solid[] {
  const spare = spareChair(settled.has("kamal"));
  const mariam = spotOf("mariam", settled.has("mariam"));
  // Whoever sits puts their feet out, so there is more of them to walk round.
  return [...FIXED, post(spare.x, spare.z, 0.34, 0.9, true), post(mariam.x, mariam.z, mariam.seated ? 0.46 : 0.4, mariam.headY + 0.14, true)];
}
/** The town while everybody still waits for help. */
export const SOLIDS = solidsWith(new Set());

/** Road surfaces, x then z: the main street, the lane and its courtyard. */
export const ROADS: readonly (readonly [x0: number, x1: number, z0: number, z1: number])[] = [
  [-32, 23, -4, 4], [2, 6, -15.4, -4], [-5, 14, -31, -15.4],
];

/** Height of the ground: everything beside the roads is one step up. */
export const groundY = (x: number, z: number): number =>
  ROADS.some(([x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1) ? 0 : KERB;
