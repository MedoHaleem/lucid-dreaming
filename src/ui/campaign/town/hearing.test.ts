import { describe, expect, it } from "vitest";
import { createApproach, createFootsteps, groundAt, overheard, sideOf, townMix, type Footstep } from "./hearing";
import { PATIENT_SPOTS, SPAWN } from "./layout";
import { HURRY_SPEED, WALK_SPEED } from "./motion";
import { strideLength } from "./pose";

const ear = (x: number, z: number, yaw = Math.PI / 2) => ({ x, z, yaw });

describe("the sound of each place", () => {
  it("is water by the river, glasses at the ahwa and humming tubes at the pharmacy", () => {
    const river = townMix(ear(SPAWN.x, SPAWN.z));
    const ahwa = townMix(ear(PATIENT_SPOTS.kamal.stand.x, PATIENT_SPOTS.kamal.stand.z));
    const pharmacy = townMix(ear(PATIENT_SPOTS.mariam.stand.x, PATIENT_SPOTS.mariam.stand.z));
    expect(river.amb_river!.level).toBeGreaterThan(0.6);
    expect(river.amb_pharmacy).toBeUndefined();
    expect(ahwa.amb_ahwa!.level).toBeGreaterThan(0.5);
    expect(pharmacy.amb_pharmacy!.level).toBeGreaterThan(0.5);
    expect(pharmacy.amb_river).toBeUndefined();
  });

  it("never jumps between two steps", () => {
    let before = townMix(ear(-36, 0));
    for (let x = -36; x < 40; x += 0.5) {
      const now = townMix(ear(x, 0));
      for (const key of ["amb_street", "amb_river", "amb_ahwa", "amb_pharmacy"] as const) {
        expect(Math.abs((now[key]?.level ?? 0) - (before[key]?.level ?? 0)), `${key} at ${x}`).toBeLessThan(0.1);
      }
      before = now;
    }
  });

  it("comes from the side it is on, wherever the player looks", () => {
    // Facing east, south is on the right; facing west, on the left.
    expect(sideOf(ear(0, 0, Math.PI / 2), 0, 9)).toBeCloseTo(1);
    expect(sideOf(ear(0, 0, -Math.PI / 2), 0, 9)).toBeCloseTo(-1);
    expect(sideOf(ear(0, 0, Math.PI / 2), 9, 0)).toBeCloseTo(0);
    expect(Math.abs(sideOf(ear(0, 0, Math.PI / 2), 0, 0.3))).toBeLessThan(0.2);
  });
});

describe("footsteps", () => {
  const walk = (speed: number, seconds: number, footstep = createFootsteps(), start = 0) => {
    const steps: Footstep[] = [];
    let stride = start;
    for (let t = 0; t < seconds; t += 1 / 60) {
      const next = (stride + speed / 60 / strideLength(speed)) % 1;
      const step = footstep(stride, next, speed, { x: 0, z: 0 });
      if (step) steps.push(step);
      stride = next;
    }
    return { steps, stride, footstep };
  };

  it("fall left and right in turn, faster and harder in a hurry", () => {
    const [slow, fast] = [walk(WALK_SPEED, 10).steps, walk(HURRY_SPEED, 10).steps];
    expect(slow.length).toBeGreaterThan(20);
    expect(slow.length).toBeLessThan(28);
    expect(fast.length).toBeGreaterThan(slow.length + 5);
    for (const [i, step] of slow.entries()) if (i > 0) expect(step.side).not.toBe(slow[i - 1]!.side);
    expect(slow[3]!.effort).toBe(0);
    expect(fast[3]!.effort).toBe(1);
  });

  it("puts a lifted foot down once when the player stops, and is silent while standing", () => {
    const { footstep } = walk(WALK_SPEED, 2);
    const last = [0.45, 0.3, 0.2, 0.1, 0].map((speed) => footstep(0.72, 0.725, speed, { x: 0, z: 0 })).filter(Boolean);
    expect(last).toHaveLength(1);
    expect(last[0]!.side).toBe("left");
    expect(last[0]!.weight).toBeLessThan(0.6);
    expect(footstep(0.725, 0.725, 0, { x: 0, z: 0 })).toBeNull();
  });

  it("of others are heard close by, from the side they walk on", () => {
    // Facing east, south is on the right.
    const hero = ear(0, 0, Math.PI / 2);
    expect(overheard(hero, 9, 0)).toBeNull();
    expect(overheard(hero, 2, 0)!.level).toBeGreaterThan(overheard(hero, 6, 0)!.level);
    expect(overheard(hero, 0, 2)!.pan).toBeGreaterThan(0.2);
    expect(overheard(hero, 0, -2)!.pan).toBeLessThan(-0.2);
  });

  it("sound of sand on the road and of stone beside it", () => {
    expect(groundAt(0, 0)).toBe("dust");
    expect(groundAt(4, -10)).toBe("dust");
    expect(groundAt(SPAWN.x, SPAWN.z)).toBe("stone");
    expect(groundAt(0, 5)).toBe("stone");
  });
});

describe("walking up to somebody", () => {
  it("is noticed once, and again only after having left", () => {
    const approach = createApproach();
    const { x, z } = PATIENT_SPOTS.kamal;
    expect(approach(ear(x - 12, z))).toBeNull();
    expect(approach(ear(x - 4, z))).toBe("kamal");
    expect(approach(ear(x - 6, z))).toBeNull();
    expect(approach(ear(x - 4, z))).toBeNull();
    expect(approach(ear(x - 9, z))).toBeNull();
    expect(approach(ear(x - 4, z))).toBe("kamal");
  });
});
