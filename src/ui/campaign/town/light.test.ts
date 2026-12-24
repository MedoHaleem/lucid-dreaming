import { describe, expect, it } from "vitest";
import { bakeLight } from "./light";

describe("lamp light over the town", () => {
  const field = bakeLight();
  /** Red, green and blue that arrive at a place, seen from above. */
  const lightAt = (x: number, z: number): [number, number, number] => {
    const at = (Math.floor(((z - field.z) / field.spanZ) * field.height) * field.width + Math.floor(((x - field.x) / field.spanX) * field.width)) * 4;
    return [field.light[at]!, field.light[at + 1]!, field.light[at + 2]!];
  };
  const strength = (x: number, z: number): number => Math.max(...lightAt(x, z));

  it("spills cool light from the pharmacy, most at its door and hardly any on the road", () => {
    const door = strength(18.6, -5.3);
    const [r, , b] = lightAt(18.6, -5.3);
    expect(b).toBeGreaterThan(r);
    for (const x of [13.6, 14.8, 16]) {
      expect(strength(x, -5.3)).toBeLessThan(door * 0.75);
      expect(strength(x, -5.3)).toBeGreaterThan(door * 0.25);
    }
    for (const x of [13.6, 14.8, 16, 18.6]) expect(lightAt(x, -3.6)[2]).toBeLessThan(door * 0.2);
  });
});
