/**
 * The people's bones and the paints their models name. Plain data with no
 * imports, so `scripts/build-campaign-models.mjs` can bind models with it.
 */

type P3 = readonly [number, number, number];

/** Joints of the modelled body, arms held out a little; the other side mirrors x. */
export const JOINT = {
  hips: [0, 0.99, 0], chest: [0, 1.14, 0], neck: [0, 1.5, -0.02],
  hip: [0.095, 0.935, 0], knee: [0.1, 0.5, 0.006], ankle: [0.102, 0.09, -0.012],
  shoulder: [0.185, 1.425, -0.012], elbow: [0.359, 1.193, -0.022], wrist: [0.492, 0.965, 0.01],
} as const satisfies Record<string, P3>;

/** `held` is what a hand carries, modelled upright around the point where it is gripped; `pose.ts` puts it there. */
export const BONES = [
  "hips", "chest", "head", "thighL", "shinL", "footL", "armL", "foreL", "handL", "thighR", "shinR", "footR", "armR", "foreR", "handR", "heldL", "heldR",
] as const;
export type Bone = (typeof BONES)[number];

/** How the shader treats a surface. The face comes first: it has a shader of its own. */
export const PAINTS = ["face", "skin", "cloth", "coat", "hair", "felt", "gold", "leather", "metal", "tie", "scarf", "knit", "band", "map", "white", "print", "stripe"] as const;
export type Paint = (typeof PAINTS)[number];
