import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { PATIENT_IDS, type PatientId } from "../../../game/campaign/story";
import { bakeLight } from "./light";
import {
  AWNING_POSTS, groundY, KAMAL_CHAIR, lampFoot, LAMPS, PATIENT_SPOTS, seatAt, type Solid, SOLIDS, solidsWith, SPAWN, spareChair, spotOf, STOOL, TABLES,
} from "./layout";
import {
  advance, answerShot, type CameraShot, chinDrop, clearance, clearOfPanel, type Controls, createMotion, followShot, HURRY_SPEED, isBehindPost, meetingWith, nearestPerson, nodTo, pushOut,
  settledShot, STEP, TALK_RANGE, talkShot, type TownMotion, turnTo, WALK_SPEED,
} from "./motion";

const REST: Controls = { ahead: 0, right: 0, hurry: false, lookYaw: 0, lookPitch: 0 };
const RADIUS = 0.32;
const HEALED = solidsWith(new Set(PATIENT_IDS));

const inside = (x: number, z: number, margin = 0): boolean =>
  SOLIDS.some((s) => s.kind === "post"
    ? Math.hypot(x - s.x, z - s.z) < s.r - margin
    : Math.abs(x - s.x) < s.hw - margin && Math.abs(z - s.z) < s.hd - margin);

/** Every half-metre spot the hero can walk to from the start, by flood fill. */
function reachable(solids = SOLIDS): Map<string, [number, number]> {
  const cell = 0.25;
  const key = (i: number, j: number): string => `${i},${j}`;
  const seen = new Map<string, [number, number]>();
  const queue: [number, number][] = [[Math.round(SPAWN.x / cell), Math.round(SPAWN.z / cell)]];
  while (queue.length) {
    const [i, j] = queue.pop()!;
    const [x, z] = [i * cell, j * cell];
    if (seen.has(key(i, j)) || Math.abs(x) > 80 || Math.abs(z) > 80) continue;
    const free = pushOut(x, z, RADIUS, solids);
    if (Math.hypot(free.x - x, free.z - z) > 0.02) continue;
    seen.set(key(i, j), [x, z]);
    queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  return seen;
}

describe("walking the town", () => {
  it("walks forward at a walking pace and faster in a hurry", () => {
    for (const [hurry, speed] of [[false, WALK_SPEED], [true, HURRY_SPEED]] as const) {
      const m = createMotion();
      for (let i = 0; i < 180; i++) advance(m, { ...REST, ahead: 1, hurry }, 1 / 60);
      expect(m.speed).toBeCloseTo(speed, 1);
      expect(m.x - SPAWN.x).toBeGreaterThan(speed * 2.6);
      expect(Math.abs(m.z - SPAWN.z)).toBeLessThan(0.01);
    }
  });

  it("turns right when asked to go right, and left for left", () => {
    // The hero starts facing east, so right is south (+z).
    const right = createMotion();
    for (let i = 0; i < 60; i++) advance(right, { ...REST, right: 1 }, 1 / 60);
    expect(right.z).toBeGreaterThan(SPAWN.z + 0.5);
    const left = createMotion();
    for (let i = 0; i < 60; i++) advance(left, { ...REST, right: -1 }, 1 / 60);
    expect(left.z).toBeLessThan(SPAWN.z - 0.5);
  });

  it("is no faster diagonally", () => {
    const m = createMotion();
    for (let i = 0; i < 120; i++) advance(m, { ...REST, ahead: 1, right: 1 }, 1 / 60);
    expect(m.speed).toBeLessThanOrEqual(WALK_SPEED + 1e-6);
  });

  it("walks the same path on slow and fast devices", () => {
    const run = (frame: number): [number, number] => {
      const m = createMotion();
      for (let t = 0; t < 4 - 1e-9; t += frame) advance(m, { ...REST, ahead: 1, right: 0.2 }, frame);
      return [m.x, m.z];
    };
    const [fast, slow] = [run(STEP), run(STEP * 4)];
    expect(Math.hypot(fast[0] - slow[0], fast[1] - slow[1])).toBeLessThan(0.15);
  });

  it("moves a little in every frame, whatever the screen's refresh rate", () => {
    for (const rate of [60, 75, 144, 160]) {
      const m = createMotion();
      for (let i = 0; i < rate; i++) advance(m, { ...REST, ahead: 1 }, 1 / rate);
      for (let i = 0; i < 40; i++) {
        const { x } = m;
        advance(m, { ...REST, ahead: 1 }, 1 / rate);
        expect((m.x - x) * rate, `${rate} Hz`).toBeCloseTo(WALK_SPEED, 1);
      }
    }
  });

  it("never walks into anything solid, whatever the player does", () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let run = 0; run < 12; run++) {
      const m = createMotion();
      let controls = REST;
      for (let i = 0; i < 1500; i++) {
        if (i % 40 === 0) {
          controls = { ahead: random() * 2 - 0.6, right: random() * 2 - 1, hurry: random() > 0.4, lookYaw: (random() - 0.5) * 0.05, lookPitch: 0 };
        }
        advance(m, controls, 1 / 60);
        if (inside(m.x, m.z, 0.02)) throw new Error(`inside something at ${m.x.toFixed(2)}, ${m.z.toFixed(2)}`);
      }
    }
  });

  it("starts in the open, out of talking range", () => {
    expect(pushOut(SPAWN.x, SPAWN.z, RADIUS)).toEqual({ x: SPAWN.x, z: SPAWN.z });
    expect(nearestPerson({ ...SPAWN, heading: 0 })).toBeNull();
  });
});

describe("whom the prompt names", () => {
  const towards = (from: { x: number; z: number }, to: { x: number; z: number }) => ({ ...from, heading: Math.atan2(to.x - from.x, to.z - from.z) });
  const { kamal } = PATIENT_SPOTS;

  it("is whoever the hero stands in front of, though a patient sits close by", () => {
    // The stops Hamada makes around Kamal's table.
    for (const at of [{ x: -13.2, z: 5.4 }, { x: -11.2, z: 3.6 }, { x: -16.2, z: 3 }]) {
      const hamada = { id: "hamada", ...at };
      for (let turn = 0; turn < 6.2; turn += 0.4) {
        const hero = { x: at.x + Math.sin(turn), z: at.z + Math.cos(turn) };
        if (Math.hypot(kamal.x - hero.x, kamal.z - hero.z) > 1) expect(nearestPerson(towards(hero, at), [hamada]), `${at.x}, ${at.z}`).toBe("hamada");
      }
    }
  });

  it("is nobody who is only passing further off", () => {
    expect(nearestPerson({ ...SPAWN, heading: 0 }, [{ id: "idris", x: SPAWN.x, z: SPAWN.z + 2.1 }])).toBeNull();
    expect(nearestPerson({ ...SPAWN, heading: 0 }, [{ id: "idris", x: SPAWN.x, z: SPAWN.z + 1.9 }])).toBe("idris");
  });
});

describe("the town's plan", () => {
  const spots = reachable();

  it("lets the player walk up to both patients", () => {
    for (const id of PATIENT_IDS) {
      const near = [...spots.values()].filter(([x, z]) => nearestPerson({ x, z, heading: 0 }) === id);
      expect(near.length, id).toBeGreaterThan(12);
      const { stand } = PATIENT_SPOTS[id];
      expect(near.some(([x, z]) => Math.hypot(x - stand.x, z - stand.z) < 0.4), `${id} stand`).toBe(true);
    }
  });

  it("keeps the player inside the town", () => {
    for (const [x, z] of spots.values()) {
      expect(x).toBeGreaterThan(-40);
      expect(x).toBeLessThan(43);
      expect(Math.abs(z)).toBeLessThan(32);
    }
    expect(spots.size).toBeGreaterThan(4000);
  });

  it("stops the hero at the lamp post, not under the light", () => {
    const street = LAMPS.filter((lamp) => lamp.post === "street");
    expect(street.length).toBeGreaterThan(4);
    for (const lamp of street) {
      const foot = lampFoot(lamp);
      expect(Math.hypot(foot.x - lamp.x, foot.z - lamp.z)).toBeCloseTo(1.05);
      expect(inside(foot.x, foot.z)).toBe(true);
      expect(inside(lamp.x, lamp.z)).toBe(false);
    }
  });

  it("has every road at one level and every kerb a step above", () => {
    for (const [x, z] of [[0, 0], [-31, 3.9], [4, -5], [9.5, -28], [0, -28]] as const) expect(groundY(x, z), `${x}, ${z}`).toBe(0);
    for (const [x, z] of [[-34, 0], [0, 5], [0, -5], [30, 0]] as const) expect(groundY(x, z), `${x}, ${z}`).toBeGreaterThan(0.1);
  });

  it("has no lamp shut up inside a wall", () => {
    for (const lamp of LAMPS) {
      const light = bakeLight([lamp]).light.reduce((sum, value, i) => (i % 4 < 3 ? sum + value : sum), 0);
      expect(light, `${lamp.x}, ${lamp.z}`).toBeGreaterThan(1);
    }
  });

  it("puts each talk within range and faces the patient", () => {
    for (const id of PATIENT_IDS) {
      const { x, z, stand } = PATIENT_SPOTS[id];
      expect(Math.hypot(x - stand.x, z - stand.z)).toBeLessThan(TALK_RANGE);
      expect(nearestPerson({ ...stand, heading: 0 })).toBe(id);
      expect(Math.hypot(pushOut(stand.x, stand.z, RADIUS).x - stand.x, pushOut(stand.x, stand.z, RADIUS).z - stand.z)).toBeLessThan(0.05);
    }
  });
});

describe("a town with everybody at peace", () => {
  it("still lets the player walk up to both of them", () => {
    const spots = [...reachable(HEALED).values()];
    for (const id of PATIENT_IDS) {
      const { stand } = spotOf(id, true);
      expect(spots.some(([x, z]) => Math.hypot(x - stand.x, z - stand.z) < 0.4), id).toBe(true);
      expect(nearestPerson({ ...stand, heading: 0 })).toBe(id);
    }
  });

  it("frees the place where the empty chair stood and fills its new one", () => {
    const [before, after] = [spareChair(false), spareChair(true)];
    const pushed = (at: { x: number; z: number }, solids = SOLIDS): number => {
      const free = pushOut(at.x, at.z, RADIUS, solids);
      return Math.hypot(free.x - at.x, free.z - at.z);
    };
    expect(pushed(before)).toBeGreaterThan(0.3);
    expect(pushed(before, HEALED)).toBeLessThan(0.1);
    expect(pushed(after, HEALED)).toBeGreaterThan(0.3);
  });

  it("puts the taken chair at a table, clear of the other chairs and posts", () => {
    const taken = spareChair(true);
    const others = [KAMAL_CHAIR, ...TABLES.flatMap((table) => table.chairs.map((angle) => seatAt(table, angle)))];
    for (const { x, z } of others) expect(Math.hypot(x - taken.x, z - taken.z)).toBeGreaterThan(0.6);
    for (const { x, z } of AWNING_POSTS) expect(Math.hypot(x - taken.x, z - taken.z)).toBeGreaterThan(0.4);
    expect(Math.min(...TABLES.map(({ x, z }) => Math.hypot(x - taken.x, z - taken.z)))).toBeLessThan(0.8);
  });

  it("seats Mariam lower, on a stool under her, and leaves Kamal where he is", () => {
    const [stands, sits] = [spotOf("mariam", false), spotOf("mariam", true)];
    expect([stands.seated, sits.seated]).toEqual([false, true]);
    expect(stands.headY - sits.headY).toBeGreaterThan(0.3);
    expect(Math.hypot(sits.x - STOOL.x, sits.z - STOOL.z)).toBeLessThan(0.1);
    expect(spotOf("kamal", true)).toBe(PATIENT_SPOTS.kamal);
  });
});

describe("heads", () => {
  it("look down at somebody who sits and straight at somebody as tall", () => {
    expect(nodTo(1.8, 0)).toBe(0);
    expect(nodTo(1.8, 0.4)).toBeGreaterThan(0.08);
    // Even at arm's length the chin stays off the chest.
    expect(nodTo(0.2, 0.45)).toBeLessThan(0.35);
  });

  it("sink as the banisher falls asleep", () => {
    expect(chinDrop(0)).toBe(0);
    expect(chinDrop(1)).toBeCloseTo(0.35);
    for (let tenth = 0; tenth < 10; tenth++) expect(chinDrop((tenth + 1) / 10)).toBeGreaterThan(chinDrop(tenth / 10));
  });
});

describe("the camera", () => {
  const blocks = SOLIDS.filter((s) => !s.see);
  const buried = ([x, y, z]: readonly [number, number, number]): boolean =>
    blocks.some((s) => y < s.h && (s.kind === "box"
      ? Math.abs(x - s.x) < s.hw && Math.abs(z - s.z) < s.hd
      : Math.hypot(x - s.x, z - s.z) < s.r));

  it("never ends up inside a building or under the ground", () => {
    let seed = 99;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const spots = [...reachable().values()];
    for (let i = 0; i < 2500; i++) {
      const [x, z] = spots[Math.floor(random() * spots.length)]!;
      const m = createMotion({ x, z, heading: random() * Math.PI * 2 });
      m.pitch = -0.42 + random() * 1.04;
      // Long enough for the camera to settle.
      let shot = followShot(m, 1);
      shot = followShot(m, 1);
      if (buried(shot.eye)) throw new Error(`camera buried at ${shot.eye.map((v) => v.toFixed(2)).join(", ")} for ${x}, ${z}, yaw ${m.yaw.toFixed(2)}`);
      expect(shot.eye[1]).toBeGreaterThanOrEqual(0.35);
    }
  });

  it("keeps its distance when the hero stands against a wall", () => {
    // Facing the ahwa's back wall from every side, with the open street behind.
    for (let turn = -1; turn <= 1; turn += 0.1) {
      const m = createMotion({ x: -11.9, z: 5.68, heading: turn });
      for (let i = 0; i < 30; i++) followShot(m, 0.2);
      expect(m.boom, `turned ${turn.toFixed(1)}`).toBeGreaterThan(2.4);
    }
  });

  it("sees both faces in every talk", () => {
    for (const id of PATIENT_IDS) for (const settled of [false, true]) {
      const spot = spotOf(id, settled);
      for (const shot of [talkShot(meetingWith(id, spot)), answerShot(meetingWith(id, spot))]) {
        expect(buried(shot.eye), id).toBe(false);
        expect(clearance(shot.eye, [shot.at[0], shot.at[1] + 0.2, shot.at[2]])).toBe(1);
      }
    }
  });

  it("meets a seated face at its own height", () => {
    const [stands, sits] = [false, true].map((settled) => talkShot(meetingWith("mariam", spotOf("mariam", settled)))) as [ReturnType<typeof talkShot>, ReturnType<typeof talkShot>];
    const lower = spotOf("mariam", false).headY - spotOf("mariam", true).headY;
    expect(stands.eye[1] - sits.eye[1]).toBeCloseTo(lower);
    expect(stands.at[1] - sits.at[1]).toBeCloseTo(lower);
  });

  it("steps back far enough to show what the healing changed, on wide and tall screens", () => {
    /** Degrees between the middle of the picture and a point, from side to side. */
    const aside = ({ eye, at }: ReturnType<typeof settledShot>, to: { x: number; z: number }): number => {
      const turn = Math.atan2(to.x - eye[0], to.z - eye[2]) - Math.atan2(at[0] - eye[0], at[2] - eye[2]);
      return Math.abs(((turn * 180) / Math.PI + 540) % 360 - 180);
    };
    /** Half the picture's width in degrees; view.ts widens the lens on tall screens. */
    const halfOf = ({ fov }: CameraShot, { w, h }: { w: number; h: number }): number =>
      (Math.atan(Math.tan((fov * Math.PI) / 360) * Math.min(1.45, 1 / Math.sqrt(Math.min(1, w / h / 1.25))) * (w / h)) * 180) / Math.PI;
    for (const screen of [{ w: 1280, h: 720 }, { w: 390, h: 844 }]) {
      expect(aside(settledShot("mariam", screen), STOOL)).toBeLessThan(halfOf(settledShot("mariam", screen), screen) * 0.6);
      for (const seat of [KAMAL_CHAIR, spareChair(true)]) expect(aside(settledShot("kamal", screen), seat)).toBeLessThan(halfOf(settledShot("kamal", screen), screen) * 0.9);
      for (const id of PATIENT_IDS) {
        const { eye, at } = settledShot(id, screen);
        expect(buried(eye)).toBe(false);
        expect(clearance(eye, [at[0], at[1] + 0.4, at[2]])).toBe(1);
      }
      for (const seat of [KAMAL_CHAIR, spareChair(true)]) expect(isBehindPost(settledShot("kamal", screen).eye, seat, HEALED)).toBe(false);
    }
  });

  it("keeps what a healing changed beside the panel of a phone held sideways", () => {
    const screen = { w: 844, h: 390 };
    for (const [id, seat] of [["mariam", STOOL], ["kamal", KAMAL_CHAIR], ["kamal", spareChair(true)]] as const) {
      const { eye, at, fov, shift } = settledShot(id, screen);
      const camera = new PerspectiveCamera(fov, screen.w / screen.h, 0.12, 700);
      camera.position.set(...eye);
      camera.lookAt(...at);
      camera.updateMatrixWorld();
      const x = new Vector3(seat.x, 0.6, seat.z).project(camera).x + shift![0];
      expect(x, id).toBeGreaterThan(-0.95);
      expect(x, id).toBeLessThan(-0.2);
    }
  });
});

describe("the face during a talk", () => {
  /** What the talk panel with four answers leaves free, measured in the browser: left, top, right, bottom in CSS pixels. */
  const SCREENS = [
    { name: "a laptop", w: 1280, h: 720, free: [0, 60, 1280, 440] },
    { name: "a large screen", w: 1920, h: 1080, free: [0, 60, 1920, 780] },
    { name: "a phone", w: 390, h: 844, free: [0, 88, 390, 396] },
    { name: "a phone held sideways", w: 844, h: 390, free: [0, 58, 350, 390] },
  ] as const;

  for (const { name, w, h, free: [left, top, right, bottom] } of SCREENS) it(`is clear of the panel on ${name}`, () => {
    for (const id of PATIENT_IDS) for (const healed of [false, true]) {
      const spot = spotOf(id, healed);
      const { eye, at, fov, shift = [0, 0] } = clearOfPanel(talkShot(meetingWith(id, spot)), { w, h });
      const camera = new PerspectiveCamera(((2 * Math.atan(Math.tan((fov * Math.PI) / 360) * Math.min(1.45, 1 / Math.sqrt(Math.min(1, w / h / 1.25))))) * 180) / Math.PI, w / h, 0.12, 700);
      camera.position.set(...eye);
      camera.lookAt(...at);
      camera.updateMatrixWorld();
      // From the crown to the chin.
      for (const up of [0.1, -0.16]) {
        const seen = new Vector3(spot.x, groundY(spot.x, spot.z) + spot.headY + up, spot.z).project(camera);
        const [x, y] = [((seen.x + shift[0] + 1) / 2) * w, ((1 - seen.y - shift[1]) / 2) * h];
        const where = `${id}${healed ? ", healed" : ""}, ${up}: ${x.toFixed(0)}, ${y.toFixed(0)}`;
        expect(x > left && x < right, where).toBe(true);
        expect(y > top && y < bottom, where).toBe(true);
      }
    }
  });
});

describe("the camera beside a patient", () => {
  const SCREENS = [1600 / 900, 390 / 844];
  /** The banisher from his hat to his knees: heights above his soles, and half as wide as he is there. */
  const BANISHER = [[1.85, 0.12], [1.68, 0.2], [1.6, 0.13], [1.5, 0.21], [1.4, 0.265], [1.25, 0.3], [1.1, 0.34], [0.85, 0.36], [0.5, 0.34]] as const;
  /** Healing seats Mariam lower and leaves Kamal where he is. */
  const PATIENTS = [["mariam", false], ["mariam", true], ["kamal", false]] as const;
  const spotsWith = (healed: boolean) => ({ mariam: spotOf("mariam", healed), kamal: spotOf("kamal", healed) });
  /** Middle of a patient's head and half its size. Whoever sits leans back. */
  const headOf = (id: PatientId, healed: boolean): { at: [number, number, number]; wide: number; high: number } => {
    const { x, z, heading, seated } = spotOf(id, healed);
    const back = seated ? 0.07 : 0;
    const up = id === "kamal" ? 1.19 : healed ? 1.14 : 1.53;
    return { at: [x - Math.sin(heading) * back, groundY(x, z) + up, z - Math.cos(heading) * back], wide: 0.11, high: 0.17 };
  };

  /** Where a point is in the picture, -1..1 both ways, through the lens that view.ts uses. */
  function through({ eye, at, fov }: CameraShot, aspect: number): (x: number, y: number, z: number) => Vector3 {
    const wider = Math.min(1.45, 1 / Math.sqrt(Math.min(1, aspect / 1.25)));
    const camera = new PerspectiveCamera((Math.atan(Math.tan((fov * Math.PI) / 360) * wider) * 360) / Math.PI, aspect, 0.01, 200);
    camera.position.set(...eye);
    camera.lookAt(...at);
    camera.updateMatrixWorld();
    return (x, y, z) => new Vector3(x, y, z).project(camera);
  }

  /** How the patient's head is seen: covered by the banisher, cut off by the edge of the picture, or neither, if they are ahead of him at all. */
  function seen(shot: CameraShot, m: TownMotion, id: PatientId, healed: boolean, aspect: number): "behind him" | "covered" | "cut off" | "well" {
    const project = through(shot, aspect);
    const { at, wide, high } = headOf(id, healed);
    const depth = (x: number, z: number): number => (x - shot.eye[0]) * (shot.at[0] - shot.eye[0]) + (z - shot.eye[2]) * (shot.at[2] - shot.eye[2]);
    if (depth(at[0], at[2]) < depth(m.x, m.z)) return "behind him";
    /** Both edges of something so wide, as seen from the camera. */
    const edges = (x: number, y: number, z: number, half: number): { y: number; from: number; to: number } => {
      const [dx, dz] = [x - shot.eye[0], z - shot.eye[2]];
      const far = Math.hypot(dx, dz);
      const [a, b] = [-1, 1].map((side) => project(x - (side * dz * half) / far, y, z + (side * dx * half) / far)) as [Vector3, Vector3];
      return { y: a.y, from: Math.min(a.x, b.x), to: Math.max(a.x, b.x) };
    };
    const rows = [-1, -0.5, 0, 0.5, 1].map((k) => edges(at[0], at[1] + k * high, at[2], wide));
    if (rows.some(({ y, from, to }) => from < -1 || to > 1 || Math.abs(y) > 1)) return "cut off";
    // The stage leaves the banisher out of a picture that he would fill.
    if (Math.hypot(shot.eye[0] - m.x, shot.eye[2] - m.z) <= 0.8) return "well";
    const body = BANISHER.map(([y, half]) => edges(m.x, m.y + y, m.z, half));
    const covered = rows.some((row) => body.some((low, i) => {
      const top = body[i - 1];
      if (!top || row.y > top.y || row.y < low.y) return false;
      const k = (row.y - low.y) / (top.y - low.y);
      return row.to > low.from + (top.from - low.from) * k && row.from < low.to + (top.to - low.to) * k;
    }));
    return covered ? "covered" : "well";
  }

  /** Straight walks up to a patient from every side that is open, a little to the left and right of them too. */
  function* walksTo(id: PatientId, solids: readonly Solid[]): Generator<{ name: string; from: { x: number; z: number; heading: number }; hurry: boolean }> {
    const spot = PATIENT_SPOTS[id];
    for (let turn = 0; turn < 24; turn++) for (const beside of [-0.3, 0, 0.3]) {
      const angle = (turn / 24) * Math.PI * 2;
      const at = (gap: number): { x: number; z: number } =>
        ({ x: spot.x + Math.sin(angle) * gap + Math.cos(angle) * beside, z: spot.z + Math.cos(angle) * gap - Math.sin(angle) * beside });
      let gap = 1.2;
      const free = ({ x, z }: { x: number; z: number }): boolean => pushOut(x, z, RADIUS, solids).x === x && pushOut(x, z, RADIUS, solids).z === z;
      while (gap < 6 && free(at(gap))) gap += 0.05;
      if (gap < 1.5) continue;
      for (const hurry of [false, true]) yield { name: `${id} from ${turn * 15} degrees, ${beside} beside${hurry ? ", in a hurry" : ""}`, from: { ...at(gap - 0.05), heading: angle + Math.PI }, hurry };
    }
  }

  it("shows the patient's head beside the banisher whenever he can talk to them", () => {
    const bad: string[] = [];
    for (const [id, healed] of PATIENTS) {
      const solids = healed ? HEALED : SOLIDS;
      let walks = 0;
      for (const { name, from, hurry } of walksTo(id, solids)) {
        walks++;
        const m = createMotion(from);
        for (let i = 0; i < 30; i++) followShot(m, 0.2, spotsWith(healed));
        const spot = PATIENT_SPOTS[id];
        // Until he has come as near as he can and stood there for a moment.
        for (let time = 0, stood = 0, gap = Infinity; stood < 0.5; time += STEP) {
          const now = Math.hypot(m.x - spot.x, m.z - spot.z);
          const there = now >= gap && time > 0.5;
          if (there) stood += STEP;
          else gap = now;
          advance(m, there ? REST : { ...REST, ahead: 1, hurry }, STEP, solids);
          const shot = followShot(m, STEP, spotsWith(healed));
          if (nearestPerson(m) !== id || Math.round(time / STEP) % 2) continue;
          for (const aspect of SCREENS) {
            const how = seen(shot, m, id, healed, aspect);
            // Right in front of somebody and with a wall behind him no lens is wide enough for their whole head.
            if (how === "covered" || (how === "cut off" && now > 1)) bad.push(`${name}${healed ? ", healed" : ""}: ${how} at ${aspect.toFixed(2)}, ${now.toFixed(2)} m, ${time.toFixed(2)} s`);
          }
        }
      }
      expect(walks, id).toBeGreaterThan(40);
    }
    expect(bad).toEqual([]);
  });

  it("shows it wherever he stands and whichever way he looks", () => {
    const bad: string[] = [];
    for (const [id, healed] of PATIENTS) {
      const near = [...reachable(healed ? HEALED : SOLIDS).values()]
        .filter(([x, z]) => Math.hypot(x - PATIENT_SPOTS[id].x, z - PATIENT_SPOTS[id].z) < TALK_RANGE && x % 0.5 === 0 && z % 0.5 === 0);
      expect(near.length, id).toBeGreaterThan(20);
      for (const [x, z] of near) for (let turn = 0; turn < 16; turn++) {
        const m = createMotion({ x, z, heading: (turn / 16) * Math.PI * 2 });
        let shot = followShot(m, 0.3, spotsWith(healed));
        for (let i = 0; i < 20; i++) shot = followShot(m, 0.3, spotsWith(healed));
        if (nearestPerson(m) === id && seen(shot, m, id, healed, SCREENS[0]!) === "covered") bad.push(`${id}${healed ? ", healed" : ""} from ${x}, ${z} looking ${turn}/16`);
      }
    }
    expect(bad).toEqual([]);
  });

  /** Which way the picture looks, in radians like a heading. */
  const looks = ({ eye, at }: CameraShot): number => Math.atan2(at[0] - eye[0], at[2] - eye[2]);
  /** How far the camera moves beside the hero and how far the picture turns from one frame to the next, at most. */
  function follow(m: TownMotion, solids: readonly Solid[], pushes: Iterable<Controls>, healed = false): { slide: number; turn: number; shots: CameraShot[]; asides: number[] } {
    const still = Array.from({ length: 30 }, () => followShot(m, 0.2, spotsWith(healed))).at(-1)!;
    /** Metres from the hero to the middle of the picture. */
    const aside = (shot: CameraShot): number => Math.abs((shot.eye[0] - m.x) * Math.cos(looks(shot)) - (shot.eye[2] - m.z) * Math.sin(looks(shot)));
    let before = { shot: still, x: m.x, z: m.z };
    const most = { slide: 0, turn: 0, shots: [still], asides: [aside(still)] };
    for (const controls of pushes) {
      advance(m, controls, STEP, solids);
      const shot = followShot(m, STEP, spotsWith(healed));
      const move = [0, 2].map((i) => shot.eye[i]! - before.shot.eye[i]!) as [number, number];
      most.slide = Math.max(most.slide, Math.hypot(move[0] - (m.x - before.x), move[1] - (m.z - before.z)));
      most.turn = Math.max(most.turn, Math.abs(turnTo(looks(before.shot), looks(shot))));
      most.shots.push(shot);
      most.asides.push(aside(shot));
      before = { shot, x: m.x, z: m.z };
    }
    return most;
  }
  const frames = (seconds: number, controls: Partial<Controls>): Controls[] => Array.from({ length: Math.round(seconds / STEP) }, () => ({ ...REST, ...controls }));

  it("eases aside and back, also when he turns round at the edge of talking distance", () => {
    const { stand, x, z } = PATIENT_SPOTS.kamal;
    const heading = Math.atan2(x - stand.x, z - stand.z);
    const m = createMotion({ x: x - Math.sin(heading) * 5.5, z: z - Math.cos(heading) * 5.5, heading });
    const [come, closer, back, leave] = [frames(1.8, { ahead: 1 }), frames(0.6, { ahead: 1 }), frames(0.5, { ahead: -1 }), frames(2, { ahead: -1 })];
    const dither = [...back, ...closer, ...back, ...closer, ...back, ...closer];
    const { slide, turn, asides } = follow(m, SOLIDS, [...come, ...dither, ...leave]);
    // The camera always follows a hero who turns round. A patient in front of him adds next to nothing to that.
    const street = follow(createMotion({ x: 0, z: 0, heading }), SOLIDS, dither);
    expect(slide).toBeLessThan(street.slide + 0.02);
    expect(turn).toBeLessThan(street.turn + 0.005);
    expect(asides[come.length]).toBeGreaterThan(0.6);
    expect(asides.at(-1)).toBeLessThan(0.45);
  });

  it("begins and ends a turn of the picture without a jolt", () => {
    const bad: string[] = [];
    for (const [id, healed] of PATIENTS) {
      const solids = healed ? HEALED : SOLIDS;
      for (const { name, from, hurry } of walksTo(id, solids)) {
        const { shots } = follow(createMotion(from), solids, [...frames(hurry ? 1.6 : 2.8, { ahead: 1, hurry }), ...frames(0.5, {})], healed);
        const turns = shots.slice(1).map((shot, i) => turnTo(looks(shots[i]!), looks(shot)));
        const jolt = Math.max(...turns.slice(1).map((turn, i) => Math.abs(turn - turns[i]!)));
        // Little more than a degree a frame: the walking camera itself stops no softer.
        if (jolt > 0.022) bad.push(`${name}${healed ? ", healed" : ""}: ${jolt.toFixed(3)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("leaves the picture to a player who turns it", () => {
    for (const drag of [0.012, -0.012]) {
      const { x, z } = PATIENT_SPOTS.kamal;
      const close = { x: x - Math.sin(-0.6), z: z - Math.cos(-0.6), heading: -0.6 };
      const { shots } = follow(createMotion(close), SOLIDS, [...frames(1, { lookYaw: drag }), ...frames(1, {})]);
      const turned = shots.map((shot) => turnTo(looks(shots[0]!), looks(shot)));
      expect(turned[60]).toBeCloseTo(drag * 60, 3);
      expect(turned.at(-1)).toBeCloseTo(drag * 60, 3);
      // Even in the very first picture.
      const fresh = createMotion(close);
      advance(fresh, { ...REST, lookYaw: drag }, STEP);
      expect(looks(followShot(fresh, STEP))).toBeCloseTo(close.heading + drag, 3);
    }
  });

  it("keeps a walking hero on his way when the player nudges the picture", () => {
    const bad: string[] = [];
    for (const id of ["mariam", "kamal"] as const) {
      const { stand, x, z } = PATIENT_SPOTS[id];
      const heading = Math.atan2(x - stand.x, z - stand.z);
      for (const nudge of [0.01, -0.01]) for (const seconds of [1.4, 1.6, 1.8, 2]) {
        const m = createMotion({ x: x - Math.sin(heading) * 5, z: z - Math.cos(heading) * 5, heading });
        follow(m, [], frames(seconds, { ahead: 1 }));
        const before = m.heading;
        follow(m, [], [{ ...REST, ahead: 1, lookYaw: nudge }, ...frames(3, { ahead: 1 })]);
        const swerve = Math.abs(turnTo(before, m.heading));
        if (swerve > 0.03) bad.push(`${id} after ${seconds} s: ${swerve.toFixed(2)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("stays out of walls and props all the way", () => {
    const bad: string[] = [];
    for (const [id, healed] of PATIENTS) {
      const solids = healed ? HEALED : SOLIDS;
      // Everywhere in town the camera passes the thin posts of the street lamps.
      const things = solids.filter((s) => !s.see || s.h < 5);
      for (const { name, from, hurry } of walksTo(id, solids)) {
        const { shots } = follow(createMotion(from), solids, frames(hurry ? 1.6 : 2.8, { ahead: 1, hurry }), healed);
        if (shots.some(({ eye: [x, y, z] }) => things.some((s) => y < s.h && (s.kind === "box" ? Math.abs(x - s.x) < s.hw && Math.abs(z - s.z) < s.hd : Math.hypot(x - s.x, z - s.z) < s.r)))) bad.push(name);
      }
    }
    expect(bad).toEqual([]);
  });

  it("does not lead him off his way, and takes a new push of the stick into the picture", () => {
    const { x, z } = PATIENT_SPOTS.kamal;
    const heading = 0.4;
    const m = createMotion({ x: x - Math.sin(heading) * 5, z: z - Math.cos(heading) * 5, heading });
    let shot = followShot(m, 1);
    while (Math.hypot(m.x - x, m.z - z) > 1) {
      advance(m, { ...REST, ahead: 1 }, STEP);
      shot = followShot(m, STEP);
      expect(m.heading).toBeCloseTo(heading, 6);
    }
    expect(Math.abs(turnTo(heading, looks(shot)))).toBeGreaterThan(0.1);
    for (const controls of frames(0.4, {})) {
      advance(m, controls, STEP);
      shot = followShot(m, STEP);
    }
    for (const controls of frames(0.4, { ahead: 1 })) advance(m, controls, STEP);
    expect(turnTo(looks(shot), m.heading)).toBeCloseTo(0, 1);
  });
});

describe("three.js", () => {
  it("is imported only by the town, which loads on demand", () => {
    const root = path.resolve(import.meta.dirname, "../../..");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));
    const users = files.filter((file) => /from "three|import\("three/.test(readFileSync(path.join(root, file), "utf8")));
    expect(users.length).toBeGreaterThan(0);
    expect(users.filter((file) => !file.startsWith("ui/campaign/town/"))).toEqual([]);
    const outside = files.filter((file) => !file.startsWith("ui/campaign/town/"))
      .filter((file) => /^import (?!type).*campaign\/town\//m.test(readFileSync(path.join(root, file), "utf8")));
    expect(outside).toEqual([]);
  });
});
