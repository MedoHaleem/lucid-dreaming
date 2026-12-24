import { Matrix4, PerspectiveCamera, Vector4 } from "three";
import { describe, expect, it } from "vitest";
import { PATIENT_IDS, type PatientId } from "../../../game/campaign/story";
import { groundY, PATIENT_SPOTS } from "./layout";
import { createMarks, EDGE, type Head, type Mark, markSize, type PlaceMarks, type Seen } from "./marks";
import { advance, type CameraShot, type Controls, createMotion, followShot, nearestPerson, type TownMotion } from "./motion";

const DT = 1 / 60;
const DESKTOP = { w: 1280, h: 720 };
const PHONE = { w: 390, h: 844 };
const SIDEWAYS = { w: 844, h: 390 };
const REST: Controls = { ahead: 0, right: 0, hurry: false, lookYaw: 0, lookPitch: 0 };

/** Where a point lands on the screen, as `view.ts` works it out. */
function through({ eye, at, fov }: CameraShot, { w, h }: { w: number; h: number }): (x: number, y: number, z: number) => Seen {
  const lens = 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * Math.min(1.45, 1 / Math.sqrt(Math.min(1, w / h / 1.25))));
  const camera = new PerspectiveCamera((lens * 180) / Math.PI, w / h, 0.12, 700);
  camera.position.set(...eye);
  camera.lookAt(...at);
  camera.updateMatrixWorld();
  const all = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return (x, y, z) => {
    const spot = new Vector4(x, y, z, 1).applyMatrix4(all);
    const far = Math.abs(spot.w) || 1e-6;
    return { x: ((spot.x / far) * 0.5 + 0.5) * w, y: (0.5 - (spot.y / far) * 0.5) * h, ahead: spot.w > 0 };
  };
}

interface Frame {
  screen: { w: number; h: number };
  /** Where the patients themselves are in the picture. */
  seen: Record<PatientId, Seen | null>;
  hat: Head | null;
  marks: Record<PatientId, Mark | null>;
}

/** The names during a walk, one frame after the other. */
function walk(screen: { w: number; h: number }, m: TownMotion, seconds: number, controls: (time: number) => Partial<Controls>): Frame[] {
  const place = createMarks();
  const frames: Frame[] = [];
  let shot = followShot(m, 1);
  for (let time = 0; time < seconds; time += DT) {
    if (time > 0) {
      advance(m, { ...REST, ...controls(time) }, DT);
      shot = followShot(m, DT);
    }
    const project = through(shot, screen);
    const [dx, dz] = [shot.at[0] - shot.eye[0], shot.at[2] - shot.eye[2]];
    const far = Math.hypot(dx, dz);
    const [top, brim] = [project(m.x, m.y + 1.92, m.z), project(m.x - (dz / far) * 0.22, m.y + 1.92, m.z + (dx / far) * 0.22)];
    const visible = Math.hypot(shot.eye[0] - m.x, shot.eye[2] - m.z) > 0.8;
    const hat = visible && top.ahead ? { x: top.x, top: top.y, half: Math.abs(brim.x - top.x) } : null;
    const near = nearestPerson(m);
    const seen = Object.fromEntries(PATIENT_IDS.map((id) => {
      const { x, z, headY } = PATIENT_SPOTS[id];
      return [id, near === id ? null : project(x, groundY(x, z) + headY + 0.55, z)];
    })) as Record<PatientId, Seen | null>;
    frames.push({ screen, seen, hat, marks: place(DT, screen, hat, seen) });
  }
  return frames;
}

const onHat = ({ x, y }: Mark, hat: Head, screen = DESKTOP): boolean => Math.abs(x - hat.x) < markSize(screen).half + hat.half && y + markSize(screen).high > hat.top;
const onEachOther = (a: Mark, b: Mark, screen = DESKTOP): boolean => Math.abs(a.x - b.x) < 2 * markSize(screen).half - 0.01 && Math.abs(a.y - b.y) < markSize(screen).high - 0.01;
const covered = (frames: Frame[]): string[] => frames.flatMap(({ screen, hat, marks: { mariam, kamal } }, i) => [
  ...[mariam, kamal].flatMap((mark) => (mark && hat && onHat(mark, hat, screen) ? [`hat at ${(i * DT).toFixed(2)} s`] : [])),
  ...(mariam && kamal && onEachOther(mariam, kamal, screen) ? [`names at ${(i * DT).toFixed(2)} s`] : []),
]);
/** The furthest a name moves in one frame beyond what its patient does in the picture. */
const jump = (frames: Frame[]): number => Math.max(...frames.slice(1).flatMap(({ marks, seen }, i) => PATIENT_IDS.map((id) => {
  const [a, b, from, to] = [frames[i]!.marks[id], marks[id], frames[i]!.seen[id], seen[id]];
  return !a || !b || (a.edge && b.edge && a.edge !== b.edge) ? 0 : Math.hypot(b.x - a.x, b.y - a.y) - Math.hypot(to!.x - from!.x, to!.y - from!.y);
})));

describe("the patients' names", () => {
  for (const [name, screen] of Object.entries({ DESKTOP, PHONE, SIDEWAYS })) {
    it(`never cover the banisher's hat or each other down the street (${name.toLowerCase()})`, () => {
      for (const z of [-2.6, -1, 0.6, 1.6]) {
        const frames = walk(screen, createMotion({ x: -34.4, z, heading: Math.PI / 2 }), 26, () => ({ ahead: 1, hurry: true }));
        expect(covered(frames), `along z = ${z}`).toEqual([]);
        expect(jump(frames), `along z = ${z}`).toBeLessThan(16);
      }
      const drifting = walk(screen, createMotion(), 26, (time) => ({ ahead: 1, right: Math.sin(time * 0.9) * 0.8 }));
      expect(covered(drifting)).toEqual([]);
      // The camera swings round him here, and his hat comes up to a name as fast.
      expect(jump(drifting)).toBeLessThan(26);
    });

    it(`stay clear while the player looks around (${name.toLowerCase()})`, () => {
      for (const [x, z] of [[-34.4, 0.6], [-20, 0], [0, 0], [10, 1]] as const) {
        for (const lookPitch of [0, 0.004, -0.004]) {
          const frames = walk(screen, createMotion({ x, z, heading: Math.PI / 2 }), 9, () => ({ lookYaw: 0.012, lookPitch }));
          expect(covered(frames), `at ${x}, ${z}, pitch ${lookPitch}`).toEqual([]);
        }
      }
    });
  }

  const steady = (place: PlaceMarks, head: Head | null, mariam: Seen | null, kamal: Seen | null = null, dt = DT): Record<PatientId, Mark | null> => place(dt, DESKTOP, head, { mariam, kamal });
  const at = (x: number, y = 320): Seen => ({ x, y, ahead: true });
  const HAT: Head = { x: 600, half: 20, top: 370 };

  it("stand over their patients when nothing is in the way", () => {
    expect(steady(createMarks(), HAT, at(300))).toEqual({ mariam: { x: 300, y: 320, edge: "" }, kamal: null });
  });

  it("climb straight up over the hat, a little for every pixel it comes nearer", () => {
    let last = 320;
    for (let x = 400; x <= 600; x += 1) {
      const { mariam } = steady(createMarks(), HAT, at(x));
      expect(mariam!.x).toBe(x);
      expect(last - mariam!.y).toBeGreaterThanOrEqual(0);
      expect(last - mariam!.y).toBeLessThan(2);
      last = mariam!.y;
    }
    expect(last + markSize(DESKTOP).high).toBeLessThan(HAT.top);
  });

  it("go round a hat that leaves no room above, and do not change sides for a trifle", () => {
    const place = createMarks();
    const high = { ...HAT, top: 130, half: 60 };
    const sides = Array.from({ length: 120 }, (_, i) => steady(place, high, at(600 + (i % 2 ? 12 : -12), 200)).mariam!.x < 600);
    expect(new Set(sides).size).toBe(1);
    expect(onHat(steady(place, high, at(600, 200)).mariam!, high)).toBe(false);
  });

  it("point to the side somebody is on, also behind the camera, without wavering straight behind it", () => {
    const { eye, at: to, fov } = followShot(createMotion({ x: 0, z: 0, heading: Math.PI / 2 }), 1);
    const project = through({ eye, at: to, fov }, DESKTOP);
    // He looks east, so south is to the right.
    expect(steady(createMarks(), null, project(-20, 2, 15)).mariam).toMatchObject({ edge: "right", x: DESKTOP.w - EDGE.side });
    expect(steady(createMarks(), null, project(-20, 2, -15)).mariam).toMatchObject({ edge: "left", x: EDGE.side });
    const place = createMarks();
    const edges = Array.from({ length: 40 }, (_, i) => steady(place, null, project(-20, 2, eye[2] + (i % 2 ? 0.5 : -0.5))).mariam!.edge);
    expect(new Set(edges).size).toBe(1);
  });

  it("stand one over the other at the same edge", () => {
    const behind: Seen = { x: 1000, y: 0, ahead: false };
    const { mariam, kamal } = steady(createMarks(), HAT, behind, behind);
    expect([mariam!.edge, kamal!.edge]).toEqual(["right", "right"]);
    expect(onEachOther(mariam!, kamal!)).toBe(false);
  });

  it("make room before a name that was away comes back", () => {
    const place = createMarks();
    for (let i = 0; i < 60; i++) steady(place, null, at(300));
    const back = Array.from({ length: 60 }, () => steady(place, null, at(300), at(320)));
    expect(back[0]!.kamal).toBeNull();
    expect(back.at(-1)!.kamal).not.toBeNull();
    for (const { mariam, kamal } of back) if (kamal) expect(onEachOther(mariam!, kamal)).toBe(false);
  });
});
