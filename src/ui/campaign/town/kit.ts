import type { PatientId } from "../../../game/campaign/story";
import type { Building } from "./layout";
import { blend, cross, FINE_STROKES, hex, norm, Skin, type Look, type PaintMesh, type Rgb, type Vec3, WIND } from "./mesh";

/** Colours and small parts shared by everything that builds the town. */

export interface Sign {
  text: string;
  /** Bottom-left, bottom-right, top-right, top-left as read from the street. */
  corners: readonly [Vec3, Vec3, Vec3, Vec3];
  paper: string;
  ink: string;
  glow: number;
}

export interface Halo {
  at: Vec3;
  size: number;
  color: Rgb;
  /** That of the light it surrounds (see `Look`), so that they move together. */
  sway?: number;
}

/** Something that stands in town only before a patient is healed, or only after. */
export interface Loose {
  patient: PatientId;
  settled: boolean;
  mesh: PaintMesh;
}

/** Lights across the river that go out as morning comes, in the order they do. The last one stays on. */
export interface FarLights {
  groups: PaintMesh[];
  /** The window that stays lit. */
  last: { z: number; y: number };
}

export interface TownScene {
  mesh: PaintMesh;
  far: FarLights;
  loose: Loose[];
  signs: Sign[];
  halos: Halo[];
  /** Corner pillars so far, for the houses that share a corner. */
  pillars: { x: number; z: number; id: number }[];
  houses: House[];
}

export type Side = Building["front"];

/** Where a house got its windows and pipes, for the details that are added around them. */
export interface House {
  b: Building;
  /** Middle of the hut over the stairs. */
  hut: { x: number; z: number };
  /** What stands on the roof beside the hut, and how far it reaches from its middle. */
  onRoof: { x: number; z: number; wide: number; deep: number }[];
  drain: { u: number; look: Look };
  /** `y` is the floor. A balcony without glass is `open`; `free` lists its corners without a plant, -1 or 1. */
  bays: { side: Side; u: number; y: number; wide: number; kind: "window" | "balcony" | "lattice"; open: boolean; iron: boolean; free: readonly (-1 | 1)[] }[];
  /** Air conditioners, by their middle and lower edge. */
  units: { side: Side; u: number; y: number }[];
}

export interface Facade {
  mesh: PaintMesh;
  len: number;
  /** 1 if the breeze blows away from this wall and -1 if it blows against it. */
  lee: 1 | -1;
  at(u: number, y: number, out: number): Vec3;
  /** Box centred at `u` along the wall, its back on the wall plane plus `out`. */
  box(u: number, y: number, out: number, w: number, h: number, d: number, look: Look, skip?: string): void;
  sign(u: number, y: number, out: number, w: number, h: number, text: string, paper: string, ink: string, glow?: number): void;
  /** Flat piece of wall facing the street, `out` in front of the wall plane. */
  panel(u0: number, u1: number, y0: number, y1: number, out: number, look: Look): void;
  /** Any flat piece given by (u, y, out) corners, turned so that it faces `towards`. */
  sheet(corners: readonly [Vec3, Vec3, Vec3, Vec3], towards: Vec3, look: Look): void;
  /** Slice of a flat disc facing the street, from angle `from` to `to`; 0 points along the wall, a quarter turn is up. */
  disc(u: number, y: number, out: number, r: number, look: Look, from?: number, to?: number, inner?: number): void;
}

export const C = {
  concrete: hex("#6d6f8c"), trim: hex("#8d8ba0"), shutterGreen: hex("#3f7a6b"), shutterPale: hex("#b9cbd6"), shutterBlue: hex("#3d6a9c"),
  metal: hex("#5d6b8a"), metalDark: hex("#2a3152"), wood: hex("#6b4630"), woodDark: hex("#43301f"), cane: hex("#a8783f"),
  lit: hex("#ffc566"), litWarm: hex("#ff9d3c"), cool: hex("#dff0ff"), glass: hex("#16254f"), dish: hex("#d9cfae"),
  rust: hex("#8a4b3a"), leaf: hex("#2f5d4a"), leafLit: hex("#6f9a4e"), leafDark: hex("#17324a"), trunk: hex("#6e5638"), brass: hex("#b98a3c"),
} as const;

export const WALLS: Record<Building["wall"], { color: Rgb; skin: Look["skin"] }> = {
  brick: { color: hex("#8d735c"), skin: Skin.brick },
  redbrick: { color: hex("#9a5641"), skin: Skin.brick },
  plaster: { color: hex("#cdb283"), skin: Skin.plaster },
  blue: { color: hex("#5b78b4"), skin: Skin.plaster },
};

export const CLOTHS = ["#eef0e6", "#d9705a", "#b9cbd6", "#e6d3a4", "#5f86c4", "#eef0e6", "#4f8f86"].map(hex);

export const BOXES = ["#e9efe9", "#5fa7c9", "#d9705a", "#8fc4a4", "#f0e2b0", "#7d8fd0", "#eef0e6"].map(hex);

/** `map` is how strokes lie on everything built here that does not say so itself. */
export function facade(scene: TownScene, b: Pick<Building, "x" | "z">, side: Side, map = 0): Facade {
  const { mesh } = scene;
  const alongX = side === "north" || side === "south";
  const [ox, oz] = side === "south" ? [b.x[0], b.z[1]] : side === "north" ? [b.x[0], b.z[0]] : side === "east" ? [b.x[1], b.z[0]] : [b.x[0], b.z[0]];
  const [nx, nz] = side === "south" ? [0, 1] : side === "north" ? [0, -1] : side === "east" ? [1, 0] : [-1, 0];
  const [ux, uz] = alongX ? [1, 0] : [0, 1];
  // Reading direction as seen from the street.
  const right = alongX ? nz : -nx;
  const at = (u: number, y: number, out: number): Vec3 => [ox + ux * u + nx * out, y, oz + uz * u + nz * out];
  const hidden = side === "south" ? "n" : side === "north" ? "s" : side === "east" ? "w" : "e";
  return {
    mesh,
    len: alongX ? b.x[1] - b.x[0] : b.z[1] - b.z[0],
    lee: nx * WIND[0] + nz * WIND[2] > 0 ? 1 : -1,
    at,
    box(u, y, out, w, h, d, look, skip = "") {
      const c = at(u, y, out + d / 2);
      mesh.box(c[0], y, c[2], alongX ? w : d, h, alongX ? d : w, { map, ...look }, hidden + skip);
    },
    sign(u, y, out, w, h, text, paper, ink, glow = 0) {
      const l = u - (right * w) / 2;
      const r = u + (right * w) / 2;
      scene.signs.push({ text, corners: [at(l, y, out), at(r, y, out), at(r, y + h, out), at(l, y + h, out)], paper, ink, glow });
    },
    panel(u0, u1, y0, y1, out, look) {
      const [l, r] = right > 0 ? [u0, u1] : [u1, u0];
      mesh.quad(at(l, y0, out), at(r, y0, out), at(r, y1, out), at(l, y1, out), { map, ...look });
    },
    sheet(corners, towards, own) {
      const look = { map, ...own };
      const [p, q, r, s] = corners.map(([u, y, out]) => at(u, y, out)) as [Vec3, Vec3, Vec3, Vec3];
      const want: Vec3 = [ux * towards[0] + nx * towards[2], towards[1], uz * towards[0] + nz * towards[2]];
      const n = cross([r[0] - p[0], r[1] - p[1], r[2] - p[2]], [s[0] - q[0], s[1] - q[1], s[2] - q[2]]);
      if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] >= 0) mesh.quad(p, q, r, s, look);
      else mesh.quad(s, r, q, p, look);
    },
    disc(u, y, out, r, look, from = 0, to = Math.PI * 2, inner = 0) {
      const steps = Math.max(2, Math.round(((to - from) / Math.PI) * 8));
      const rim = (i: number, k: number): Vec3 => {
        const t = from + ((to - from) * i) / steps;
        return at(u + right * Math.cos(t) * k, y + Math.sin(t) * k, out);
      };
      for (let i = 0; i < steps; i++) mesh.quad(rim(i, inner), rim(i, r), rim(i + 1, r), rim(i + 1, inner), { map, ...look }, [nx, 0, nz]);
    },
  };
}

/** Leaves as loose dabs of paint around a middle point. */
export function bush(mesh: PaintMesh, at: Vec3, r: number, dabs: number, next: () => number, squash = 0.85): void {
  const ids = [mesh.freshId(), mesh.freshId(), mesh.freshId(), mesh.freshId()];
  for (let i = 0; i < dabs; i++) {
    const y = next() * 2 - 1;
    const t = next() * Math.PI * 2;
    const flat = Math.sqrt(1 - y * y);
    const n: Vec3 = [Math.cos(t) * flat, y, Math.sin(t) * flat];
    const k = r * (0.72 + next() * 0.34);
    const p: Vec3 = [at[0] + n[0] * k, at[1] + n[1] * k * squash, at[2] + n[2] * k];
    const spin = next() * 3.1;
    const u0 = norm(cross(Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], n));
    const v0 = cross(n, u0);
    const size = r * (0.2 + next() * 0.2);
    const u: Vec3 = [0, 1, 2].map((j) => (u0[j]! * Math.cos(spin) + v0[j]! * Math.sin(spin)) * size) as unknown as Vec3;
    const v: Vec3 = [0, 1, 2].map((j) => (v0[j]! * Math.cos(spin) - u0[j]! * Math.sin(spin)) * size * 0.45) as unknown as Vec3;
    const shade = blend(C.leafDark, next() > 0.72 ? C.leafLit : C.leaf, 0.35 + 0.65 * next() * (0.6 + 0.4 * y));
    const corner = (a: number, b: number): Vec3 => [p[0] + u[0] * a + v[0] * b, p[1] + u[1] * a + v[1] * b, p[2] + u[2] * a + v[2] * b];
    const look: Look = { color: shade, id: ids[i % 4]!, map: FINE_STROKES, sway: () => r * 0.05 };
    mesh.quad(corner(-1, -0.6), corner(1, -0.6), corner(1, 0.6), corner(-1, 0.6), look, n);
    mesh.quad(corner(-1, 0.6), corner(1, 0.6), corner(1, -0.6), corner(-1, -0.6), look, n);
  }
}
