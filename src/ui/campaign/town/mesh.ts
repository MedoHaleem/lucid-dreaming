/** Collects painted geometry: every vertex knows its colour, its object and how strokes lie on it. */

export type Rgb = readonly [number, number, number];
/** Lets the page breathe between heavy steps of building the town. */
export const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

export type Vec3 = readonly [number, number, number];

export const hex = (value: string): Rgb => {
  const channel = (at: number): number => (parseInt(value.slice(at, at + 2), 16) / 255) ** 2.2;
  return [channel(1), channel(3), channel(5)];
};
export const scale = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
export const blend = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];

export function random(seed: number): () => number {
  let state = (seed * 2654435761) >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Surface patterns the scene shader knows. */
export const Skin = {
  plain: 0, brick: 1, plaster: 2, road: 3, paving: 4, foliage: 5, wood: 6, water: 7, stone: 8, awning: 9, room: 10,
} as const;
export type SkinId = (typeof Skin)[keyof typeof Skin];

/** Stroke mappings above the round-object table. */
export const FINE_STROKES = 201;
export const LONG_STROKES = 202;
/** For shopfronts, seen from very close: strokes grow longer on a side that is almost edge-on, so that they keep their shape. */
export const EDGE_ON = 203;

/** Which way the night breeze blows across the town. */
export const WIND: Vec3 = [0.6, 0, 0.8];

export interface Look {
  color: Rgb;
  /** Strokes never carry colour across objects with different ids. */
  id?: number;
  /** Above 0 the surface shines by itself. */
  glow?: number;
  skin?: SkinId;
  /** 0 lays strokes flat on world axes; otherwise a mapping from this file or `addRound`. */
  map?: number;
  /** How far a strong breeze pushes a point along `WIND`, in metres; below 0 it goes the other way. What does not say so never moves. */
  sway?: (at: Vec3) => number;
}

/** Where something rests on the ground: a box turned by its heading, and the shadow it leaves there. */
export interface Footprint {
  x: number;
  z: number;
  hw: number;
  hd: number;
  heading: number;
  /** Metres beyond the box over which the shadow fades. */
  reach: number;
  /** 0 to 1; where shadows meet, they add up. */
  dark: number;
}

/** position, normal, colour, (id, map, glow, skin), sway */
export const STRIDE = 14;

export class PaintMesh {
  readonly data: number[] = [];
  readonly footprints: Footprint[] = [];

  constructor(
    /** Axis (x, y, z) and radius of every round object, for wrapping strokes around it. */
    readonly rounds: [number, number, number, number][] = [[0, 0, 0, 0]],
    private readonly ids = { next: 1 },
  ) {}

  get triangles(): number {
    return this.data.length / STRIDE / 3;
  }

  /** A piece that can be drawn or left out on its own. It shares this mesh's ids and round objects. */
  apart(): PaintMesh {
    return new PaintMesh(this.rounds, this.ids);
  }

  /** A piece with ids of its own: whatever is added to it, the strokes of everything built elsewhere stay as they are. */
  aside(): PaintMesh {
    return new PaintMesh(this.rounds);
  }

  /** Takes in all that was built in another piece. */
  take(piece: PaintMesh): void {
    for (const value of piece.data) this.data.push(value);
  }

  /** Neighbouring objects get different ids; 253 of them repeat safely across a town. 0 is the empty sky, 255 the people and signs. */
  freshId(): number {
    this.ids.next = (this.ids.next + 89) % 253;
    return 1 + this.ids.next;
  }

  addRound(x: number, y: number, z: number, r: number): number {
    if (this.rounds.length >= 200) throw new Error("Too many round objects");
    this.rounds.push([x, y, z, r]);
    return this.rounds.length - 1;
  }

  /** Notes that something rests on the ground here, which gets a shadow in the picture. See `Footprint`. */
  standsAt(x: number, z: number, hw: number, hd: number, reach: number, dark: number, heading = 0): void {
    this.footprints.push({ x, z, hw, hd, heading, reach, dark });
  }

  vertex(p: Vec3, n: Vec3, look: Look): void {
    this.data.push(
      p[0], p[1], p[2], n[0], n[1], n[2], look.color[0], look.color[1], look.color[2],
      look.id ?? 254, look.map ?? 0, look.glow ?? 0, look.skin ?? Skin.plain, look.sway?.(p) ?? 0,
    );
  }

  tri(a: Vec3, b: Vec3, c: Vec3, na: Vec3, nb: Vec3, nc: Vec3, look: Look): void {
    this.vertex(a, na, look);
    this.vertex(b, nb, look);
    this.vertex(c, nc, look);
  }

  /** Corners counter-clockwise as seen from the front. */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, look: Look, normal?: Vec3): void {
    const n = normal ?? normalOf(a, b, c);
    this.tri(a, b, c, n, n, n, look);
    this.tri(a, c, d, n, n, n, look);
  }

  twoSided(a: Vec3, b: Vec3, c: Vec3, d: Vec3, look: Look): void {
    this.quad(a, b, c, d, look);
    this.quad(d, c, b, a, look);
  }

  /** Axis-aligned box standing on `y`. `skip` lists hidden faces: n s e w t b. */
  box(cx: number, y: number, cz: number, w: number, h: number, d: number, look: Look, skip = "b"): void {
    const [x0, x1, y1, z0, z1] = [cx - w / 2, cx + w / 2, y + h, cz - d / 2, cz + d / 2];
    const named: Look = { ...look, id: look.id ?? this.freshId() };
    if (!skip.includes("s")) this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], named, [0, 0, 1]);
    if (!skip.includes("n")) this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], named, [0, 0, -1]);
    if (!skip.includes("e")) this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], named, [1, 0, 0]);
    if (!skip.includes("w")) this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], named, [-1, 0, 0]);
    if (!skip.includes("t")) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], named, [0, 1, 0]);
    // The dark underside must not be brushed onto the front.
    if (!skip.includes("b")) this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], { ...named, id: this.freshId() }, [0, -1, 0]);
  }

  /** Box turned about its own upright axis; `heading` is measured like the hero's. */
  turnedBox(cx: number, y: number, cz: number, w: number, h: number, d: number, heading: number, look: Look): void {
    const named: Look = { ...look, id: look.id ?? this.freshId() };
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const at = (x: number, yy: number, z: number): Vec3 => [cx + x * c + z * s, yy, cz - x * s + z * c];
    const [x0, x1, y1, z0, z1] = [-w / 2, w / 2, y + h, -d / 2, d / 2];
    this.quad(at(x0, y, z1), at(x1, y, z1), at(x1, y1, z1), at(x0, y1, z1), named);
    this.quad(at(x1, y, z0), at(x0, y, z0), at(x0, y1, z0), at(x1, y1, z0), named);
    this.quad(at(x1, y, z1), at(x1, y, z0), at(x1, y1, z0), at(x1, y1, z1), named);
    this.quad(at(x0, y, z0), at(x0, y, z1), at(x0, y1, z1), at(x0, y1, z0), named);
    this.quad(at(x0, y1, z1), at(x1, y1, z1), at(x1, y1, z0), at(x0, y1, z0), named);
  }

  /** Turned profile of [radius, height] pairs around an upright axis. */
  lathe(cx: number, y: number, cz: number, profile: readonly (readonly [number, number])[], look: Look, segments = 16): void {
    const wide = Math.max(...profile.map((p) => p[0]));
    const named: Look = {
      ...look, id: look.id ?? this.freshId(), map: look.map ?? (wide > 0.22 ? this.addRound(cx, y, cz, wide) : FINE_STROKES),
    };
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, h0] = profile[i]!;
      const [r1, h1] = profile[i + 1]!;
      const slope = Math.hypot(h1 - h0, r1 - r0) || 1;
      const [out, up] = [(h1 - h0) / slope, (r0 - r1) / slope];
      for (let s = 0; s < segments; s++) {
        const a0 = (s / segments) * Math.PI * 2;
        const a1 = ((s + 1) / segments) * Math.PI * 2;
        const at = (a: number, r: number, h: number): Vec3 => [cx + Math.cos(a) * r, y + h, cz + Math.sin(a) * r];
        const n = (a: number): Vec3 => [Math.cos(a) * out, up, Math.sin(a) * out];
        this.tri(at(a0, r0, h0), at(a1, r1, h1), at(a1, r0, h0), n(a0), n(a1), n(a1), named);
        this.tri(at(a0, r0, h0), at(a0, r1, h1), at(a1, r1, h1), n(a0), n(a0), n(a1), named);
      }
    }
  }

  /** Straight bar between two points. */
  bar(a: Vec3, b: Vec3, r: number, look: Look, sides = 5): void {
    const named: Look = { map: FINE_STROKES, ...look, id: look.id ?? this.freshId() };
    const d = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const u = norm(cross(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d));
    const v = cross(d, u);
    const ring = (o: Vec3, t: number): { p: Vec3; n: Vec3 } => {
      const n: Vec3 = [
        u[0] * Math.cos(t) + v[0] * Math.sin(t), u[1] * Math.cos(t) + v[1] * Math.sin(t), u[2] * Math.cos(t) + v[2] * Math.sin(t),
      ];
      return { p: [o[0] + n[0] * r, o[1] + n[1] * r, o[2] + n[2] * r], n };
    };
    for (let i = 0; i < sides; i++) {
      const [t0, t1] = [(i / sides) * Math.PI * 2, ((i + 1) / sides) * Math.PI * 2];
      const [p0, p1, q0, q1] = [ring(a, t0), ring(a, t1), ring(b, t0), ring(b, t1)];
      this.tri(p0.p, p1.p, q1.p, p0.n, p1.n, q1.n, named);
      this.tri(p0.p, q1.p, q0.p, p0.n, q1.n, q0.n, named);
    }
  }

  /** Bars along a line of points. */
  wire(points: readonly Vec3[], r: number, look: Look, sides = 4): void {
    const named: Look = { ...look, id: look.id ?? this.freshId() };
    for (let i = 0; i < points.length - 1; i++) this.bar(points[i]!, points[i + 1]!, r, named, sides);
  }
}

export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
export const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const normalOf = (a: Vec3, b: Vec3, c: Vec3): Vec3 =>
  norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));

/** Points along a hanging cable. */
export function sagging(a: Vec3, b: Vec3, sag: number, steps: number): Vec3[] {
  return Array.from({ length: steps + 1 }, (_, i): Vec3 => {
    const t = i / steps;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  });
}
