import { describe, expect, it } from "vitest";
import { HURRY_SPEED, WALK_SPEED } from "./motion";
import { createRig, pose, strideLength } from "./pose";
import { BONES, JOINT } from "./skeleton";

/** Where both ankles are, walking south at `speed`, `steps` moments in each stride. */
function walk(speed: number, steps: number): { along: number; up: number }[][] {
  const rig = createRig();
  const length = strideLength(speed);
  return [0, 1].map((side) =>
    Array.from({ length: steps }, (_, i) => {
      const stride = i / steps;
      pose(rig, { x: 0, y: 0, z: stride * length, heading: 0, scale: 1 }, {
        time: 0, speed, stride, look: { yaw: 0, nod: 0 }, talking: 0, rest: "hang",
      });
      const at = side * 9 + 6;
      return { along: rig.legs[at + 2]!, up: rig.legs[at + 1]! };
    }));
}

describe("walking", () => {
  it.each([["walks", WALK_SPEED], ["hurries", HURRY_SPEED]])("keeps the standing foot where it was put when the hero %s", (_, speed) => {
    const steps = 200;
    const length = strideLength(speed);
    for (const foot of walk(speed, steps)) {
      const ground = Math.min(...foot.map(({ up }) => up));
      let planted = 0;
      let slid = 0;
      for (let i = 0; i < steps; i++) {
        const next = foot[(i + 1) % steps]!;
        // Only while the whole sole is down: rolling over the toes lifts the ankle and carries it forward.
        if (foot[i]!.up > ground + 0.002 || next.up > ground + 0.002) continue;
        planted++;
        slid += Math.abs(next.along + (i + 1 === steps ? length : 0) - foot[i]!.along);
      }
      expect(planted / steps).toBeGreaterThan(0.15);
      expect(slid).toBeLessThan(0.03);
    }
  });
});

describe("sitting on a stool", () => {
  it("puts both feet on the ground, the knees in front and the hands together in the lap", () => {
    const rig = createRig();
    pose(rig, { x: 0, y: 0, z: 0, heading: 0, scale: 1 }, { time: 0, speed: 0, stride: 0, look: { yaw: 0, nod: 0 }, talking: 0, rest: "lap" });
    const wrist = (side: 1 | -1): number[] => {
      const [m, at] = [rig.bones, BONES.indexOf(side > 0 ? "handL" : "handR") * 16];
      const [x, y, z] = [JOINT.wrist[0] * side, JOINT.wrist[1], JOINT.wrist[2]];
      return [0, 1, 2].map((r) => m[at + r]! * x + m[at + 4 + r]! * y + m[at + 8 + r]! * z + m[at + 12 + r]!);
    };
    for (const leg of [0, 9]) {
      const [, hipY, , , kneeY, kneeZ, , ankleY] = rig.legs.slice(leg, leg + 9) as unknown as number[];
      expect(ankleY).toBeCloseTo(JOINT.ankle[1], 2);
      expect(kneeZ).toBeGreaterThan(0.3);
      expect(Math.abs(hipY! - kneeY!)).toBeLessThan(0.12);
    }
    const [left, right] = [wrist(1), wrist(-1)];
    expect(Math.hypot(...left.map((v, k) => v - right[k]!))).toBeLessThan(0.2);
    for (const [, y, z] of [left, right]) {
      expect(y).toBeGreaterThan(0.6);
      expect(y).toBeLessThan(0.8);
      expect(z).toBeGreaterThan(0.15);
    }
  });
});

describe("talking", () => {
  it("raises and lowers the hand without a jump", () => {
    const bone = BONES.indexOf("handR") * 16;
    /** Roughly the fingertips, a hand's length past the wrist. */
    const tip = [0, 1, 2].map((k) => (JOINT.wrist[k]! + (JOINT.wrist[k]! - JOINT.elbow[k]!) * 0.7) * (k === 0 ? -1 : 1));
    const at = (talking: number): number[] => {
      const rig = createRig();
      pose(rig, { x: 0, y: 0, z: 0, heading: 0, scale: 1 }, {
        time: 0, speed: 0, stride: 0, look: { yaw: 0, nod: 0 }, talking, rest: "hang",
      });
      const m = rig.bones;
      return [0, 1, 2].map((r) => m[bone + r]! * tip[0]! + m[bone + 4 + r]! * tip[1]! + m[bone + 8 + r]! * tip[2]! + m[bone + 12 + r]!);
    };
    const gap = (a: number[], b: number[]): number => Math.hypot(...a.map((v, k) => v - b[k]!));
    expect(gap(at(0), at(1))).toBeGreaterThan(0.3);
    for (let talking = 0; talking < 1; talking += 0.004) expect(gap(at(talking), at(talking + 0.004)), String(talking)).toBeLessThan(0.012);
  });
});
