import { LAMPS, SOLIDS, type Lamp, type Solid } from "./layout";
import { hex } from "./mesh";

/**
 * Lamp light over the whole town as seen from above. Each texel stores how much
 * coloured light arrives and from where, so the picture costs the same with
 * three lamps or fifty.
 */
export interface LightField {
  width: number;
  height: number;
  /** World x and z of the first texel's corner, and metres covered. */
  x: number;
  z: number;
  spanX: number;
  spanZ: number;
  /** Red, green, blue (a quarter of the light) and mean lamp height (an eighth). */
  light: Float32Array;
  /** Mean direction to the light (x, z over 12 m, centred on a half) and how open the sky is. */
  toward: Float32Array;
}

const CELL = 0.4;
/** The part of the town that is baked, in metres. */
export const X0 = -46;
export const X1 = 62;
export const Z0 = -42;
export const Z1 = 42;

function blocked(ax: number, az: number, bx: number, bz: number, walls: readonly Solid[]): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  for (const wall of walls) {
    if (wall.kind !== "box") continue;
    let near = 0;
    let far = 1;
    for (const [o, v, c, h] of [[ax, dx, wall.x, wall.hw], [az, dz, wall.z, wall.hd]] as const) {
      if (Math.abs(v) < 1e-9) {
        if (Math.abs(o - c) >= h) far = -1;
        continue;
      }
      const a = (c - h - o) / v;
      const b = (c + h - o) / v;
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    if (near < far - 1e-6) return true;
  }
  return false;
}

export function bakeLight(lamps: readonly Lamp[] = LAMPS, solids: readonly Solid[] = SOLIDS): LightField {
  const width = Math.round((X1 - X0) / CELL);
  const height = Math.round((Z1 - Z0) / CELL);
  const light = new Float32Array(width * height * 4);
  const toward = new Float32Array(width * height * 4);
  const walls = solids.filter((s) => s.kind === "box" && !s.see && s.h > 1.9);
  const weight = new Float32Array(width * height);
  for (const lamp of lamps) {
    const [r, g, b] = hex(lamp.color);
    const from = (v: number, start: number, size: number): number => Math.max(0, Math.min(size - 1, Math.floor((v - start) / CELL)));
    for (let j = from(lamp.z - lamp.radius, Z0, height); j <= from(lamp.z + lamp.radius, Z0, height); j++) {
      for (let i = from(lamp.x - lamp.radius, X0, width); i <= from(lamp.x + lamp.radius, X0, width); i++) {
        const x = X0 + (i + 0.5) * CELL;
        const z = Z0 + (j + 0.5) * CELL;
        const dx = lamp.x - x;
        const dz = lamp.z - z;
        const d2 = dx * dx + dz * dz;
        const edge = 1 - d2 / (lamp.radius * lamp.radius);
        if (edge <= 0 || blocked(lamp.x, lamp.z, x, z, walls)) continue;
        const power = (lamp.power * edge * edge) / (1 + d2 * 0.09);
        const at = (j * width + i) * 4;
        light[at] = light[at]! + r * power;
        light[at + 1] = light[at + 1]! + g * power;
        light[at + 2] = light[at + 2]! + b * power;
        light[at + 3] = light[at + 3]! + lamp.y * power;
        toward[at] = toward[at]! + dx * power;
        toward[at + 1] = toward[at + 1]! + dz * power;
        weight[at / 4] = weight[at / 4]! + power;
      }
    }
  }
  const pack = (v: number): number => Math.max(0, Math.min(1, v / 24 + 0.5));
  for (let k = 0; k < weight.length; k++) {
    const at = k * 4;
    const w = weight[k]!;
    light[at] = light[at]! / 4;
    light[at + 1] = light[at + 1]! / 4;
    light[at + 2] = light[at + 2]! / 4;
    light[at + 3] = (w > 0 ? light[at + 3]! / w : 3) / 8;
    toward[at] = pack(w > 0 ? toward[at]! / w : 0);
    toward[at + 1] = pack(w > 0 ? toward[at + 1]! / w : 0);
    const x = X0 + ((k % width) + 0.5) * CELL;
    const z = Z0 + (Math.floor(k / width) + 0.5) * CELL;
    toward[at + 2] = openness(x, z, walls);
    toward[at + 3] = 1;
  }
  return { width, height, x: X0, z: Z0, spanX: width * CELL, spanZ: height * CELL, light, toward };
}

/** Darker close to walls, darkest in corners. */
function openness(x: number, z: number, walls: readonly Solid[]): number {
  let open = 1;
  for (const wall of walls) {
    if (wall.kind !== "box") continue;
    const gap = Math.hypot(Math.max(0, Math.abs(x - wall.x) - wall.hw), Math.max(0, Math.abs(z - wall.z) - wall.hd));
    open *= 1 - 0.5 * Math.exp(-gap / 0.9) * Math.min(1, wall.h / 4);
  }
  return open;
}
