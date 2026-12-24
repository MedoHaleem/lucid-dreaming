import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CAMPAIGN_ENDING } from "../../../game/campaign/story";
import { AT_REST, eyesOf, GLASSES, LAST_SHOT, LOOK_ACROSS, lookAt, type Player, type Staging, stageEnding, teaGlass, walkAt, walkTime } from "./ending";
import { PROPS, solidsWith } from "./layout";
import { STRIDE } from "./mesh";
import { type CameraShot, clearance, pushOut } from "./motion";
import { strideLength } from "./pose";

const SOLIDS = solidsWith(new Set(["mariam", "kamal"] as const));
const FRAME = 1 / 30;
const shots = Array.from({ length: LAST_SHOT + 1 }, (_, i) => i);
const everyMoment = function* (step = FRAME, until = 25): Generator<{ index: number; t: number; tall: boolean; now: Staging }> {
  for (const index of shots) for (const tall of [false, true]) for (let t = 0; t <= until; t += step) yield { index, t, tall, now: stageEnding(index, t, tall) };
};
const castOf = ({ cast }: Staging) => Object.entries(cast) as [Player, NonNullable<Staging["cast"][Player]>][];

/** Where a point lands in the picture, -1..1 each way, with the lens that `view.ts` gives this shot. */
function framed(shot: CameraShot, aspect: number, point: readonly [number, number, number]): { x: number; y: number; ahead: boolean } {
  const lens = 2 * Math.atan(Math.tan((shot.fov * Math.PI) / 360) * Math.min(1.45, 1 / Math.sqrt(Math.min(1, aspect / 1.25))));
  const camera = new THREE.PerspectiveCamera((lens * 180) / Math.PI, aspect, 0.12, 700);
  camera.position.set(...shot.eye);
  camera.lookAt(...shot.at);
  camera.updateMatrixWorld();
  const ahead = new THREE.Vector3(...point).applyMatrix4(camera.matrixWorldInverse).z < 0;
  const { x, y } = new THREE.Vector3(...point).project(camera);
  return { x, y, ahead };
}

describe("a walk", () => {
  const walk = { from: { x: 0, z: 0 }, to: { x: 6, z: 2 }, pace: 1.2, wait: 0.5 };

  it("goes from standing still to standing still, all the way", () => {
    expect(walkAt(walk, 0)).toMatchObject({ x: 0, z: 0, speed: 0, stride: 0 });
    const end = walkAt(walk, walkTime(walk));
    expect([end.x, end.z, end.speed]).toEqual([expect.closeTo(6), expect.closeTo(2), expect.closeTo(0)]);
    expect(walkAt(walk, 99)).toEqual(walkAt(walk, walkTime(walk)));
  });

  it("moves the legs as far as the ground, so the feet stay planted", () => {
    const dt = 0.001;
    for (let t = 0; t < walkTime(walk); t += 0.05) {
      const [a, b] = [walkAt(walk, t), walkAt(walk, t + dt)];
      const moved = Math.hypot(b.x - a.x, b.z - a.z) / dt;
      expect(moved).toBeCloseTo(a.speed, 2);
      // Below this speed `strideLength` no longer changes and the legs hardly move.
      if (a.speed > 0.3 && b.speed > 0.3) expect((((b.stride - a.stride + 1) % 1) / dt) * strideLength(a.speed)).toBeCloseTo(a.speed, 1);
    }
  });
});

describe("the ending in the town", () => {
  it("has a shot for every line and one for the choice", () => {
    expect(LAST_SHOT).toBe(CAMPAIGN_ENDING.length);
  });

  it("shows whoever speaks, clear of the lines below and the band above", () => {
    for (const [index, { who }] of CAMPAIGN_ENDING.entries()) {
      if (who === "narrator") continue;
      for (const [aspect, tall] of [[16 / 9, false], [390 / 844, true]] as const) {
        for (const t of [0.5, 3, 6, AT_REST]) {
          const { camera, cast } = stageEnding(index, t, tall);
          const { place } = cast[who as Player]!;
          const { x, y, ahead } = framed(camera, aspect, [place.x, place.y + eyesOf(who as Player), place.z]);
          const where = `line ${index + 1} at ${t} s, ${tall ? "tall" : "wide"}: ${x.toFixed(2)}, ${y.toFixed(2)}`;
          expect(ahead, where).toBe(true);
          expect(Math.abs(x), where).toBeLessThan(0.85);
          expect(y, where).toBeGreaterThan(-0.5);
          expect(y, where).toBeLessThan(0.8);
        }
      }
    }
  });

  it("walks nobody through a wall, a lamp or each other", () => {
    for (const { index, t, now } of everyMoment(0.1)) {
      const cast = castOf(now);
      for (const [who, { place }] of cast) {
        const free = pushOut(place.x, place.z, 0.24, SOLIDS);
        expect(Math.hypot(free.x - place.x, free.z - place.z), `${who} in shot ${index} at ${t.toFixed(1)} s`).toBeLessThan(0.02);
        for (const [other, { place: at }] of cast) if (other !== who) expect(Math.hypot(at.x - place.x, at.z - place.z)).toBeGreaterThan(0.7);
      }
    }
  });

  it("moves nobody by a jump, and turns nobody in a blink", () => {
    let last = null as { index: number; tall: boolean; now: Staging } | null;
    for (const { index, tall, now } of everyMoment()) {
      if (last?.index === index && last.tall === tall) {
        for (const [who, { place }] of castOf(now)) {
          const before = last.now.cast[who]?.place;
          if (!before) continue;
          expect(Math.hypot(place.x - before.x, place.z - before.z)).toBeLessThan(1.5 * FRAME);
          expect(Math.abs(place.y - before.y)).toBeLessThan(0.02);
          expect(Math.abs(place.heading - before.heading), `${who} in shot ${index}`).toBeLessThan(5 * FRAME);
        }
      }
      last = { index, tall, now };
    }
  });

  it("keeps the camera out of the houses, and cuts only when he looks across", () => {
    let last = null as { index: number; tall: boolean; t: number; now: Staging } | null;
    for (const { index, t, tall, now } of everyMoment(0.1)) {
      const { eye } = now.camera;
      expect(clearance(eye, [eye[0], eye[1] + 0.01, eye[2]], SOLIDS), `shot ${index} at ${t.toFixed(1)} s`).toBe(1);
      if (last?.index === index && last.tall === tall) {
        const moved = Math.hypot(...eye.map((v, i) => v - last!.now.camera.eye[i]!));
        const cut = last.t < LOOK_ACROSS && t >= LOOK_ACROSS && index === LAST_SHOT - 1;
        if (cut) expect(moved).toBeGreaterThan(1);
        else expect(moved).toBeLessThan(0.3);
      }
      last = { index, tall, t, now };
    }
  });

  it("brings morning on, and puts out every light across the river but one", () => {
    const dawns = shots.slice(0, -2).map((index) => stageEnding(index, 5).dawn);
    expect(dawns).toEqual([...dawns].sort((a, b) => a - b));
    expect(stageEnding(LAST_SHOT, 0).dawn).toBe(1);
    expect(stageEnding(LAST_SHOT - 1, LOOK_ACROSS + 1).awake).toBeGreaterThan(0);
    expect(stageEnding(LAST_SHOT - 1, AT_REST).awake).toBe(0);
  });

  it("has the glass and the cat in the picture while three glasses are spoken of, and nobody cut in half", () => {
    const { cats } = PROPS;
    for (const [aspect, tall] of [[1280 / 596, false], [390 / 700, true]] as const) for (const t of [0, 4, AT_REST]) {
      const { camera, cast, onWall } = stageEnding(2, t, tall);
      const cat = cats[2];
      for (const point of [onWall!, [cat.x, cat.y, cat.z], [cat.x, cat.y + 0.45, cat.z]] as const) {
        const { x, y, ahead } = framed(camera, aspect, point as [number, number, number]);
        expect([ahead, Math.abs(x) < 0.85, Math.abs(y) < 0.85]).toEqual([true, true, true]);
      }
      // Near the camera a cat is only a yellow heap.
      expect(Math.hypot(cat.x - camera.eye[0], cat.z - camera.eye[2])).toBeGreaterThan(1.8);
      const { place } = cast.banisher!;
      const x = framed(camera, aspect, [place.x, 1.4, place.z]).x;
      const half = Math.abs(framed(camera, aspect, [place.x, 1.4, place.z + 0.32]).x - x);
      expect(Math.abs(x) + half < 1 || Math.abs(x) - half > 1, `${tall ? "tall" : "wide"} at ${t} s: ${x.toFixed(2)}, ${half.toFixed(2)}`).toBe(true);
    }
  });

  it("looks across the river within two seconds of its last line, with one window that stays lit", () => {
    expect(LOOK_ACROSS).toBeLessThanOrEqual(2);
    for (const t of [LOOK_ACROSS, 2, AT_REST]) for (const tall of [false, true]) {
      const { camera: { eye, at }, cast } = stageEnding(LAST_SHOT - 1, t, tall);
      expect(at[0]).toBeLessThan(eye[0] - 10);
      expect(Object.keys(cast)).toEqual(["banisher"]);
    }
  });

  it("never has more than three glasses", () => {
    for (const { now } of everyMoment(0.5)) {
      const count = castOf(now).reduce((sum, [, { glasses }]) => sum + glasses.length, now.onWall ? 1 : 0);
      expect(count).toBeLessThanOrEqual(GLASSES);
    }
    const three = stageEnding(2, 1);
    expect([three.onWall !== null, three.cast.kamal!.glasses.length, three.cast.mariam!.glasses.length]).toEqual([true, 1, 1]);
  });

  it("turns heads no further than necks go", () => {
    for (const { now } of everyMoment(0.25)) {
      for (const [who, acting] of castOf(now)) expect(Math.abs(lookAt(acting, eyesOf(who)).yaw)).toBeLessThanOrEqual(0.95);
    }
  });

  it("pours tea into a glass of the size of those in the ahwa", () => {
    const { data } = teaGlass();
    const heights = data.filter((_, i) => i % STRIDE === 1);
    expect(Math.min(...heights)).toBe(0);
    expect(Math.max(...heights)).toBeCloseTo(0.104);
  });
});
