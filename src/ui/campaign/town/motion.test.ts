import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PATIENT_IDS } from "../../../game/campaign/story";
import { bakeLight } from "./light";
import {
  AWNING_POSTS, groundY, KAMAL_CHAIR, lampFoot, LAMPS, PATIENT_SPOTS, seatAt, SOLIDS, solidsWith, SPAWN, spareChair, spotOf, STOOL, TABLES,
} from "./layout";
import {
  advance, answerShot, chinDrop, clearance, type Controls, createMotion, followShot, HURRY_SPEED, meetingWith, nearestPerson, nodTo, pushOut, settledShot, STEP,
  TALK_RANGE, talkShot, WALK_SPEED,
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
    // Half the picture's width in degrees; view.ts widens the lens on tall screens.
    for (const [aspect, half] of [[1280 / 720, 34], [390 / 844, 14.4]] as const) {
      expect(aside(settledShot("mariam", aspect), STOOL)).toBeLessThan(half * 0.6);
      for (const seat of [KAMAL_CHAIR, spareChair(true)]) expect(aside(settledShot("kamal", aspect), seat)).toBeLessThan(half * 0.9);
      for (const id of PATIENT_IDS) {
        const { eye, at } = settledShot(id, aspect);
        expect(buried(eye)).toBe(false);
        expect(clearance(eye, [at[0], at[1] + 0.4, at[2]])).toBe(1);
      }
    }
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
