import { describe, expect, it } from "vitest";
import { HURRY_SPEED, WALK_SPEED } from "./motion";
import { createRig, pose, type PoseInput, type Rest, type Rig, strideLength } from "./pose";
import { type Bone, BONES, JOINT } from "./skeleton";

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

describe("what the townspeople do", () => {
  const still = { time: 0, speed: 0, stride: 0, look: { yaw: 0, nod: 0 }, talking: 0 };
  const matrix = (rig: Rig, bone: Bone): Float32Array => rig.bones.subarray(BONES.indexOf(bone) * 16, BONES.indexOf(bone) * 16 + 16);
  const wrist = (rig: Rig, side: 1 | -1): number[] => {
    const m = matrix(rig, side > 0 ? "handL" : "handR");
    const [x, y, z] = [JOINT.wrist[0] * side, JOINT.wrist[1], JOINT.wrist[2]];
    return [0, 1, 2].map((r) => m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]!);
  };
  const held = (rig: Rig, side: 1 | -1): number[] => [...matrix(rig, side > 0 ? "heldL" : "heldR").subarray(12, 15)];
  const gap = (a: number[], b: number[]): number => Math.hypot(...a.map((v, k) => v - b[k]!));
  const posed = (input: Partial<PoseInput> & { rest: Rest }): Rig => {
    const rig = createRig();
    pose(rig, { x: 0, y: 0, z: 0, heading: 0, scale: 1 }, { ...still, ...input });
    return rig;
  };

  it.each([
    ["tray", "L", 1.2], ["phone", "R", 1.29], ["bench", "R", 0.98], ["load", "L", 1.78], ["bags", "L", 0.75], ["bags", "R", 0.75],
  ] as const)("holds the %s in its place (%s)", (rest, hand, height) => {
    const side = hand === "L" ? 1 : -1;
    for (const walk of [{}, ...(rest === "bench" ? [] : [0, 0.25, 0.5, 0.75].map((stride) => ({ speed: 1, stride })))]) {
      const rig = posed({ rest, ...walk });
      expect(Math.abs(held(rig, side)[1]! - height)).toBeLessThan(0.09);
      expect(gap(held(rig, side), wrist(rig, side))).toBeLessThan(rest === "load" ? 0.4 : 0.15);
      // Trays and bread stay level.
      if (rest === "tray" || rest === "load") expect(matrix(rig, "heldL")[5]!).toBeGreaterThan(0.99);
    }
  });

  it("puts Salma on the bench with her feet on the ground", () => {
    const rig = posed({ rest: "bench" });
    expect(rig.legs[1]!).toBeCloseTo(0.585, 1);
    for (const ankle of [7, 16]) expect(rig.legs[ankle]!).toBeCloseTo(JOINT.ankle[1], 2);
  });

  it("puts the captain's hands behind him, or on the railing in front", () => {
    for (const side of [1, -1] as const) {
      expect(wrist(posed({ rest: "behind" }), side)[2]!).toBeLessThan(-0.18);
      expect(wrist(posed({ rest: "lean" }), side)[2]!).toBeGreaterThan(0.45);
    }
  });

  it("goes from one thing to the next without a jump, and around the hips", () => {
    for (const [from, to] of [["behind", "hang"], ["hang", "behind"], ["hang", "lean"], ["phone", "bench"], ["phone", "hang"], ["bench", "phone"]] as const) {
      const at = (done: number): Rig => posed({ rest: to, leaving: { rest: from, done } });
      for (const side of [1, -1] as const) {
        expect(gap(wrist(at(0), side), wrist(posed({ rest: from }), side)), `${from} to ${to}`).toBeLessThan(0.001);
        for (let done = 0; done < 1; done += 0.01) expect(gap(wrist(at(done), side), wrist(at(done + 0.01), side)), `${from} to ${to}`).toBeLessThan(0.02);
        if (from === "behind") expect(wrist(at(0.5), side)[0]! * side).toBeGreaterThan(0.3);
      }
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
