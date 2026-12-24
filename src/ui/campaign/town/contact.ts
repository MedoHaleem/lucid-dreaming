import { BUILDINGS } from "./layout";
import { X0, X1, Z0, Z1 } from "./light";
import type { Footprint } from "./mesh";

/**
 * The shadows of still things where they touch the ground, seen from above and
 * worked out once. It covers the same part of the town as the lamp light.
 */
export interface ContactField {
  width: number;
  height: number;
  /** How dark the ground is, in four layers that can be shown one by one. */
  data: Uint8ClampedArray;
}

/** Metres along one texel, small enough for a tyre. */
export const SHADOW_CELL = 0.1;

/** Whatever faces up below this height is ground: the road, the pavement, a kerb or a doorstep. */
export const SHADOW_TOP = 0.2;

const indoors = (x: number, z: number): boolean => BUILDINGS.some((b) => x > b.x[0] && x < b.x[1] && z > b.z[0] && z < b.z[1]);

export function bakeContact(layers: readonly (readonly Footprint[])[]): ContactField {
  const width = Math.round((X1 - X0) / SHADOW_CELL);
  const height = Math.round((Z1 - Z0) / SHADOW_CELL);
  const data = new Uint8ClampedArray(width * height * 4);
  for (const [layer, footprints] of layers.entries()) for (const { x, z, hw, hd, heading, reach, dark } of footprints) {
    const [s, c] = [Math.sin(heading), Math.cos(heading)];
    const far = Math.hypot(hw, hd) + reach;
    for (let j = Math.floor((z - far - Z0) / SHADOW_CELL); j <= (z + far - Z0) / SHADOW_CELL; j++) {
      for (let i = Math.floor((x - far - X0) / SHADOW_CELL); i <= (x + far - X0) / SHADOW_CELL; i++) {
        const [atX, atZ] = [X0 + (i + 0.5) * SHADOW_CELL, Z0 + (j + 0.5) * SHADOW_CELL];
        if (indoors(atX, atZ)) continue;
        const [dx, dz] = [atX - x, atZ - z];
        const gap = Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - hw), Math.max(0, Math.abs(dx * s + dz * c) - hd));
        const near = Math.max(0, 1 - gap / reach);
        const at = (j * width + i) * 4 + layer;
        data[at] = data[at]! + 255 * dark * near * near * (3 - 2 * near);
      }
    }
  }
  return { width, height, data };
}
