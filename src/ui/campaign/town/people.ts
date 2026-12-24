import type { TownspersonId } from "../../../game/campaign/townspeople";
import banisherModel from "../../../assets/campaign/people/banisher.bin?url&inline";
import hamadaModel from "../../../assets/campaign/people/hamada.bin?url&inline";
import idrisModel from "../../../assets/campaign/people/idris.bin?url&inline";
import kamalModel from "../../../assets/campaign/people/kamal.bin?url&inline";
import mariamModel from "../../../assets/campaign/people/mariam.bin?url&inline";
import salmaModel from "../../../assets/campaign/people/salma.bin?url&inline";
import sayedModel from "../../../assets/campaign/people/sayed.bin?url&inline";
import ummKarimModel from "../../../assets/campaign/people/umm_karim.bin?url&inline";
import { urlToArrayBuffer } from "../../data-url";
import { hex, type Rgb } from "./mesh";
import { BONES, JOINT, PAINTS } from "./skeleton";

/**
 * The banisher, the two patients and the townspeople. Their shapes are modelled with GeoMeshy in
 * assets/campaign-models and packed by scripts/build-campaign-models.mjs; this
 * file unpacks them. `pose.ts` moves the bones; the shader paints them.
 */

export type PersonId = "banisher" | "mariam" | "kamal" | TownspersonId;

/** A model with three corners of its own for every triangle, so a real edge can stay sharp. */
export interface PersonModel {
  corners: number;
  position: Float32Array;
  /** The way the cloth or skin faces here (see `soften`), then how much light reaches the corner. */
  normal: Int8Array;
  /** The rounded direction the outline grows along, then 0 or, for loose cloth, 64 and its height above the innermost layer. */
  soft: Int8Array;
  /** Square root of the linear colour, then the paint (see `PAINTS`). */
  color: Uint8Array;
  /** Upright axis the strokes wrap around (x, z). */
  wrap: Float32Array;
  joint: Uint8Array;
  weight: Uint8Array;
  /** The first corners belong to the face, which has a shader of its own. */
  face: number;
}

export interface FaceLook {
  /** Whose eyes, brows and lips this face shares: a young man's, a woman's or an old man's. The modelled head has to match. */
  like: "banisher" | "mariam" | "kamal";
  /** Lines on the forehead and round the mouth, 0..1. */
  age: number;
  /** Opens the eyes wider than the shared ones: 1 is a wide-eyed young face. */
  wide?: number;
  /** Thickness of the brows, compared with the shared ones. */
  brows?: number;
  skin: Rgb;
  blush: Rgb;
  shadow: Rgb;
  iris: Rgb;
  line: Rgb;
  brow: Rgb;
  lip: Rgb;
  /** Colour and strength of painted stubble. */
  stubble: Rgb;
  stubbleAmount: number;
  browTilt: number;
  smile: number;
  /** Tired shade under the eyes, 0..1. */
  tired: number;
}

export const FACES: Record<PersonId, FaceLook> = {
  banisher: {
    like: "banisher", age: 0,
    skin: hex("#dfaf8a"), blush: hex("#c9744f"), shadow: hex("#7d4c3a"), iris: hex("#3a2d22"), line: hex("#21130f"), brow: hex("#17110f"),
    lip: hex("#b0705a"), stubble: hex("#6d5145"), stubbleAmount: 0.16, browTilt: 0.22, smile: -0.0032, tired: 0.08,
  },
  mariam: {
    like: "mariam", age: 0,
    skin: hex("#e2ae82"), blush: hex("#cf7450"), shadow: hex("#7c4434"), iris: hex("#3a2117"), line: hex("#1c0f12"), brow: hex("#2a1a1a"),
    lip: hex("#bd6354"), stubble: hex("#cc9670"), stubbleAmount: 0, browTilt: -0.17, smile: -0.0026, tired: 0.7,
  },
  kamal: {
    like: "kamal", age: 0,
    skin: hex("#e6ba99"), blush: hex("#c67a60"), shadow: hex("#664040"), iris: hex("#2c1a12"), line: hex("#2a1614"), brow: hex("#4d484f"),
    lip: hex("#a8614f"), stubble: hex("#8f8a90"), stubbleAmount: 0.22, browTilt: -0.24, smile: -0.0024, tired: 0.8,
  },
  hamada: {
    like: "banisher", age: 0, wide: 0.9, brows: 1.25,
    skin: hex("#d08e5a"), blush: hex("#bd6239"), shadow: hex("#6d3f2c"), iris: hex("#4a2a18"), line: hex("#1d100c"), brow: hex("#14100f"),
    lip: hex("#a86a54"), stubble: hex("#5c4236"), stubbleAmount: 0.05, browTilt: -0.02, smile: 0.007, tired: 0,
  },
  umm_karim: {
    like: "mariam", age: 1,
    skin: hex("#d89c68"), blush: hex("#c8694a"), shadow: hex("#5e3424"), iris: hex("#3a2316"), line: hex("#21120f"), brow: hex("#3a2a26"),
    lip: hex("#aa6250"), stubble: hex("#bd8c66"), stubbleAmount: 0, browTilt: 0.1, smile: 0.002, tired: 0.95,
  },
  sayed: {
    like: "banisher", age: 0.25, brows: 1.3,
    skin: hex("#be8156"), blush: hex("#a8583a"), shadow: hex("#5c3524"), iris: hex("#2c1a11"), line: hex("#180d0a"), brow: hex("#120e0d"),
    lip: hex("#a8664f"), stubble: hex("#2a1f1c"), stubbleAmount: 0.5, browTilt: 0.17, smile: 0.0002, tired: 0.2,
  },
  salma: {
    like: "mariam", age: 0, brows: 1.25,
    skin: hex("#c8936a"), blush: hex("#bd6a4c"), shadow: hex("#6c3f2e"), iris: hex("#7a4420"), line: hex("#1a0e0d"), brow: hex("#23150f"),
    lip: hex("#b0604e"), stubble: hex("#b98a66"), stubbleAmount: 0, browTilt: 0.13, smile: 0.004, tired: 0,
  },
  idris: {
    like: "kamal", age: 0.9, brows: 1.2,
    skin: hex("#a86c4e"), blush: hex("#a85a3f"), shadow: hex("#56301f"), iris: hex("#5a3018"), line: hex("#140b09"), brow: hex("#86796f"),
    lip: hex("#74463a"), stubble: hex("#b9b4b0"), stubbleAmount: 0.3, browTilt: 0.1, smile: 0.0012, tired: 0.35,
  },
};

/** Where the strokes of each bone wrap: from joint to joint. */
const AXIS: readonly (readonly [readonly number[], readonly number[]])[] = BONES.map((bone) => {
  const j = JOINT;
  const limbs: Record<string, readonly [readonly number[], readonly number[]]> = {
    hips: [j.hips, j.chest], chest: [j.hips, j.chest], head: [[0, 1.53, 0], [0, 1.7, 0]], thigh: [j.hip, j.knee], shin: [j.knee, j.ankle],
    foot: [j.ankle, j.ankle], arm: [j.shoulder, j.elbow], fore: [j.elbow, j.wrist], hand: [j.wrist, [0.54, 0.79, 0.02]], held: [[0, 0, 0], [0, 1, 0]],
  };
  const side = bone.endsWith("R") ? -1 : 1;
  const [a, b] = limbs[bone.replace(/[LR]$/, "")]!;
  return [[a[0]! * side, a[1]!, a[2]!], [b[0]! * side, b[1]!, b[2]!]] as const;
});

const VERSION = 2;

/** Unpacks one model; the layout is written by scripts/build-campaign-models.mjs. */
export async function unpack(url: string): Promise<PersonModel> {
  const packed = await urlToArrayBuffer(url);
  const data = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
  let at = 0;
  const take = <T>(kind: new (buffer: ArrayBuffer, start: number, length: number) => T, length: number, size: number): T => {
    const out = new kind(data, at, length);
    at += length * size;
    return out;
  };
  const [version, points, triangles, faces] = take(Uint32Array, 4, 4) as unknown as [number, number, number, number];
  if (version !== VERSION) throw new Error("The people were packed by another version of build-campaign-models.mjs");
  const box = take(Float32Array, 6, 4);
  const shorts = (n: number): Uint16Array[] => Array.from({ length: n }, () => take(Uint16Array, points, 2));
  const bytes = (n: number, length = points): Uint8Array[] => Array.from({ length: n }, () => take(Uint8Array, length, 1));
  const place = shorts(3);
  const index = Array.from({ length: 3 }, () => take(Uint16Array, triangles, 2));
  const round = Array.from({ length: 3 }, () => take(Int8Array, points, 1));
  const [open, hangs] = bytes(2) as [Uint8Array, Uint8Array];
  const bones = bytes(4);
  const weights = bytes(4);
  const tint = bytes(3, triangles);
  const [paint] = bytes(1, triangles) as [Uint8Array];

  const corners = triangles * 3;
  const out: PersonModel = {
    corners, position: new Float32Array(corners * 3), normal: new Int8Array(corners * 4), soft: new Int8Array(corners * 4), color: new Uint8Array(corners * 4),
    wrap: new Float32Array(corners * 2), joint: new Uint8Array(corners * 4), weight: new Uint8Array(corners * 4), face: faces * 3,
  };
  const p = out.position;
  for (let t = 0; t < triangles; t++) {
    const first = t * 3;
    for (let k = 0; k < 3; k++) {
      const v = index[k]![t]!;
      const c = first + k;
      for (let i = 0; i < 3; i++) {
        p[c * 3 + i] = box[i]! + (place[i]![v]! / 65535) * box[3 + i]!;
        out.soft[c * 4 + i] = round[i]![v]!;
        out.color[c * 4 + i] = tint[i]![t]!;
      }
      for (let i = 0; i < 4; i++) {
        out.joint[c * 4 + i] = bones[i]![v]!;
        out.weight[c * 4 + i] = weights[i]![v]!;
      }
      out.color[c * 4 + 3] = paint[t]!;
      out.normal[c * 4 + 3] = open[v]!;
      out.soft[c * 4 + 3] = hangs[v]!;
      const [a, b] = AXIS[bones[0]![v]!]!;
      const along = Math.max(0, Math.min(1, (p[c * 3 + 1]! - a[1]!) / (b[1]! - a[1]! || 1)));
      out.wrap[c * 2] = a[0]! + (b[0]! - a[0]!) * along;
      out.wrap[c * 2 + 1] = a[2]! + (b[2]! - a[2]!) * along;
    }
  }
  soften(out, index);
  return out;
}

/** Planes that meet at a sharper angle than this keep an edge between them: lapels, a brim, the rim of a pair of glasses. */
const CREASE = Math.cos((58 * Math.PI) / 180);
/** How many triangles away a plane's colour runs into the colours around it. */
const WASHES = 2;
/** Colours further apart than this (of 255) are a pattern and stay apart: stripes, or tea in its glass. */
const PATTERN = 56;
/** On the coat only the edging of the belt stands out, and only a little. Faces and hair have no patterns, just light and shade. */
const PATTERNS: Partial<Record<(typeof PAINTS)[number], number>> = { coat: 24, face: Infinity, hair: Infinity };

/**
 * Turns planes into rounded cloth and skin. The models give each triangle a colour and a direction of its own, which
 * from close by reads as cut glass; here both run on across every edge that is not a crease, the colour
 * only where it is no pattern. Parts of a model share no points, so a collar never runs into the coat under it. `index` names the points of each triangle.
 */
export function soften({ corners, position: p, normal, color }: Pick<PersonModel, "corners" | "position" | "normal" | "color">, index: readonly ArrayLike<number>[]): void {
  const triangles = corners / 3;
  const flat = new Float32Array(corners);
  /** How much each corner counts: its angle, so that the way a quad was cut in two makes no difference. */
  const angle = new Float32Array(corners);
  const side = (from: number, to: number): [number, number, number] => [p[to * 3]! - p[from * 3]!, p[to * 3 + 1]! - p[from * 3 + 1]!, p[to * 3 + 2]! - p[from * 3 + 2]!];
  for (let t = 0; t < triangles; t++) {
    const first = t * 3;
    const [[ax, ay, az], [bx, by, bz]] = [side(first, first + 1), side(first, first + 2)];
    const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const size = Math.hypot(...n) || 1;
    for (let i = 0; i < 3; i++) flat[first + i] = n[i]! / size;
    for (let k = 0; k < 3; k++) {
      const [u, v] = [side(first + k, first + ((k + 1) % 3)), side(first + k, first + ((k + 2) % 3))];
      const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
      angle[first + k] = Math.acos(Math.max(-1, Math.min(1, cos)));
    }
  }

  // Corners that lie at one point of one rounded surface get the same number, and so do those of one plain colour.
  const [round, plain] = [Int32Array.from({ length: corners }, (_, c) => c), Int32Array.from({ length: corners }, (_, c) => c)];
  const root = (same: Int32Array, c: number): number => {
    while (same[c] !== c) c = same[c] = same[same[c]!]!;
    return c;
  };
  const edges = new Map<number, number[]>();
  for (let c = 0; c < corners; c++) {
    const next = c % 3 === 2 ? c - 2 : c + 1;
    const [from, to] = [index[c % 3]![Math.floor(c / 3)]!, index[next % 3]![Math.floor(c / 3)]!];
    const key = Math.min(from, to) * 65536 + Math.max(from, to);
    const known = edges.get(key);
    // Each side of the edge as its two corners, the lower point first.
    const own = from < to ? [c, next] : [next, c];
    if (!known) {
      edges.set(key, own);
      continue;
    }
    for (let i = 0; i < known.length; i += 2) {
      const [a, b] = [Math.floor(known[i]! / 3) * 3, Math.floor(c / 3) * 3];
      if (flat[a]! * flat[b]! + flat[a + 1]! * flat[b + 1]! + flat[a + 2]! * flat[b + 2]! < CREASE) continue;
      const apart = Math.max(...[0, 1, 2].map((k) => Math.abs(color[a * 4 + k]! - color[b * 4 + k]!)));
      for (const same of apart > (PATTERNS[PAINTS[color[a * 4 + 3]!]!] ?? PATTERN) ? [round] : [round, plain]) {
        same[root(same, own[0]!)] = root(same, known[i]!);
        same[root(same, own[1]!)] = root(same, known[i + 1]!);
      }
    }
    known.push(...own);
  }
  for (const same of [round, plain]) for (let c = 0; c < corners; c++) same[c] = root(same, c);

  /** Shares a value of each corner among all corners of its point. */
  const share = (same: Int32Array, of: (corner: number, i: number) => number): { sum: Float32Array; weight: Float32Array } => {
    const [sum, weight] = [new Float32Array(corners * 3), new Float32Array(corners)];
    for (let c = 0; c < corners; c++) {
      const to = same[c]!;
      weight[to] = weight[to]! + angle[c]!;
      for (let i = 0; i < 3; i++) sum[to * 3 + i] = sum[to * 3 + i]! + of(c, i) * angle[c]!;
    }
    return { sum, weight };
  };
  const { sum } = share(round, (c, i) => flat[c - (c % 3) + i]!);
  for (let c = 0; c < corners; c++) {
    const at = round[c]! * 3;
    const size = Math.hypot(sum[at]!, sum[at + 1]!, sum[at + 2]!);
    for (let i = 0; i < 3; i++) normal[c * 4 + i] = Math.round((size > 1e-6 ? sum[at + i]! / size : flat[c - (c % 3) + i]!) * 127);
  }
  const tint = Float32Array.from({ length: corners }, (_, at) => color[Math.floor(at / 3) * 12 + (at % 3)]!);
  for (let wash = 1; wash <= WASHES; wash++) {
    const { sum: all, weight } = share(plain, (c, i) => tint[c - (c % 3) + i]!);
    const mixed = (c: number, i: number): number => all[plain[c]! * 3 + i]! / (weight[plain[c]!]! || 1);
    if (wash === WASHES) for (let c = 0; c < corners; c++) for (let i = 0; i < 3; i++) color[c * 4 + i] = Math.round(mixed(c, i));
    else for (let t = 0; t < triangles; t++) for (let i = 0; i < 3; i++) tint[t * 3 + i] = (mixed(t * 3, i) + mixed(t * 3 + 1, i) + mixed(t * 3 + 2, i)) / 3;
  }
}

export const MODELS: Record<PersonId, () => Promise<PersonModel>> = {
  banisher: () => unpack(banisherModel), mariam: () => unpack(mariamModel), kamal: () => unpack(kamalModel),
  hamada: () => unpack(hamadaModel), umm_karim: () => unpack(ummKarimModel), sayed: () => unpack(sayedModel), salma: () => unpack(salmaModel), idris: () => unpack(idrisModel),
};
