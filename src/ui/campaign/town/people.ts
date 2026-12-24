import type { TownspersonId } from "../../../game/campaign/townspeople";
import banisherModel from "../../../assets/campaign/people/banisher.bin?url&inline";
import hamadaModel from "../../../assets/campaign/people/hamada.bin?url&inline";
import idrisModel from "../../../assets/campaign/people/idris.bin?url&inline";
import kamalModel from "../../../assets/campaign/people/kamal.bin?url&inline";
import mariamModel from "../../../assets/campaign/people/mariam.bin?url&inline";
import salmaModel from "../../../assets/campaign/people/salma.bin?url&inline";
import sayedModel from "../../../assets/campaign/people/sayed.bin?url&inline";
import ummKarimModel from "../../../assets/campaign/people/umm_karim.bin?url&inline";
import { hex, type Rgb } from "./mesh";
import { BONES, JOINT } from "./skeleton";

/**
 * The banisher, the two patients and the townspeople. Their shapes are modelled with GeoMeshy in
 * assets/campaign-models and packed by scripts/build-campaign-models.mjs; this
 * file unpacks them. `pose.ts` moves the bones; the shader paints them.
 */

export type PersonId = "banisher" | "mariam" | "kamal" | TownspersonId;

/** A model with three corners of its own for every triangle, so each plane is flat. */
export interface PersonModel {
  corners: number;
  position: Float32Array;
  /** The triangle's own direction, then how much light reaches the corner. */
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
  const packed = Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0));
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
    const at0 = first * 3;
    const [ax, ay, az] = [p[at0 + 3]! - p[at0]!, p[at0 + 4]! - p[at0 + 1]!, p[at0 + 5]! - p[at0 + 2]!];
    const [bx, by, bz] = [p[at0 + 6]! - p[at0]!, p[at0 + 7]! - p[at0 + 1]!, p[at0 + 8]! - p[at0 + 2]!];
    const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const size = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) out.normal[(first + k) * 4 + i] = Math.round((n[i]! / size) * 127);
  }
  return out;
}

export const MODELS: Record<PersonId, () => Promise<PersonModel>> = {
  banisher: () => unpack(banisherModel), mariam: () => unpack(mariamModel), kamal: () => unpack(kamalModel),
  hamada: () => unpack(hamadaModel), umm_karim: () => unpack(ummKarimModel), sayed: () => unpack(sayedModel), salma: () => unpack(salmaModel), idris: () => unpack(idrisModel),
};
