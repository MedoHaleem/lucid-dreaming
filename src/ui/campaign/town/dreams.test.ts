import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PATIENT_IDS, PATIENT_STORIES, type PatientId } from "../../../game/campaign/story";
import { blackboard, medicineBox, NAME_ROWS, nameRowAt, register, schoolDesk, shadowCustomer, SIGN_HERE, teacherTable } from "./dream-models";
import { CLASS, COUNTER, DESKS, DREAM_ROOMS, TABLE } from "./dream-rooms";
import { createDreamSet, DREAM_THINGS, type DreamStaging, dreamShots, LOOK_UP, stageDream, type Thing } from "./dreams";
import { AT_REST, eyesOf, lookAt } from "./ending";
import { hex, type PaintMesh, STRIDE } from "./mesh";
import type { CameraShot } from "./motion";
import { createRig, pose } from "./pose";
import { BONES } from "./skeleton";

type Point = readonly [number, number, number];
const FRAME = 1 / 30;
const apart = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const shotsOf = (patient: PatientId): number[] => Array.from({ length: dreamShots(patient) }, (_, i) => i);

function bounds({ data }: PaintMesh): { low: number[]; high: number[] } {
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (let i = 0; i < data.length; i += STRIDE) for (let k = 0; k < 3; k++) {
    low[k] = Math.min(low[k]!, data[i + k]!);
    high[k] = Math.max(high[k]!, data[i + k]!);
  }
  return { low, high };
}

/** Where the dreamer's hands hold something, and where the fingertips of a pointing hand are. */
function hands(patient: PatientId, { cast }: DreamStaging, time: number) {
  const acting = cast[patient]!;
  const { place, rest, leaving, hands: held, bow } = acting;
  const rig = createRig();
  pose(rig, place, { time, speed: 0, stride: 0, rest, leaving, talking: 0, look: lookAt(acting, eyesOf(patient)), ...(held && { hands: held }), ...(bow !== undefined && { bow }) });
  const grip = (side: 1 | -1): Point => {
    const at = BONES.indexOf(side > 0 ? "heldL" : "heldR") * 16 + 12;
    return [rig.bones[at]!, rig.bones[at + 1]!, rig.bones[at + 2]!];
  };
  return { left: grip(1), right: grip(-1) };
}

/** Where a point lands in the picture, -1..1 each way, with the lens that `view.ts` gives this shot. */
function framed(shot: CameraShot, aspect: number, point: Point): { x: number; y: number; ahead: boolean } {
  const lens = 2 * Math.atan(Math.tan((shot.fov * Math.PI) / 360) * Math.min(1.45, 1 / Math.sqrt(Math.min(1, aspect / 1.25))));
  const camera = new THREE.PerspectiveCamera((lens * 180) / Math.PI, aspect, 0.12, 700);
  camera.position.set(...shot.eye);
  camera.up.set(...(shot.up ?? [0, 1, 0]));
  camera.lookAt(...shot.at);
  camera.updateMatrixWorld();
  const ahead = new THREE.Vector3(...point).applyMatrix4(camera.matrixWorldInverse).z < 0;
  const { x, y } = new THREE.Vector3(...point).project(camera);
  return { x, y, ahead };
}
const PICTURES = [[16 / 9, false], [390 / 844, true]] as const;
const boxIn = ({ things }: DreamStaging): Thing => things.find(({ model }) => model.startsWith("box"))!;

describe("the models of the dreams", () => {
  it.each([
    ["school-desk", schoolDesk], ["shadow-customer", shadowCustomer], ["blackboard", blackboard],
    ["teacher-table", teacherTable], ["medicine-box", medicineBox], ["register", register],
  ] as const)("builds the %s at the size read off its pictures", (name, model) => {
    const { size } = JSON.parse(readFileSync(`docs/campaign/reference/views/${name}/parts.json`, "utf8")) as { size: Record<"wide" | "high" | "deep", number> };
    const { low, high } = bounds(model());
    expect(low[1]).toBeCloseTo(0, 3);
    for (const [k, side] of (["wide", "high", "deep"] as const).entries()) expect(Math.abs((high[k]! - low[k]!) * 100 - size[side])).toBeLessThan(1);
  });

  it.each([["near", true], ["far", false]] as const)("leaves no hole in a customer who stands %s", (_, near) => {
    const { data } = shadowCustomer(near);
    const edges = new Map<string, number>();
    const corner = (i: number): string => [0, 1, 2].map((k) => Math.round(data[i + k]! * 1e5)).join();
    for (let i = 0; i < data.length; i += STRIDE * 3) {
      // The face lies on the shawl like a patch.
      if (Math.abs(data[i + 6]! - hex("#0f2140")[0]) < 1e-6) continue;
      const corners = [0, 1, 2].map((k) => corner(i + k * STRIDE));
      for (let k = 0; k < 3; k++) {
        const [a, b] = [corners[k]!, corners[(k + 1) % 3]!];
        if (a === b) continue;
        edges.set(`${a} ${b}`, (edges.get(`${a} ${b}`) ?? 0) + 1);
        edges.set(`${b} ${a}`, (edges.get(`${b} ${a}`) ?? 0) - 1);
      }
    }
    // Only a hem may be open, and a hem is level all round.
    const open = [...edges].filter(([, count]) => count > 0).filter(([edge]) => {
      const [a, b] = edge.split(" ").map((point) => Number(point.split(",")[1]));
      return a !== b;
    });
    expect(open).toEqual([]);
  });

  it("keeps everything in the rooms on finite numbers and known brush strokes", () => {
    for (const patient of PATIENT_IDS) {
      const { mesh } = DREAM_ROOMS[patient]();
      expect(mesh.data.every(Number.isFinite)).toBe(true);
      // Rounds are kept in a table that belongs to the town; its first entry means none.
      expect(mesh.rounds).toHaveLength(1);
      for (const model of Object.values(DREAM_THINGS[patient])) expect(model().rounds).toHaveLength(1);
    }
  });
});

describe("the dreams in the town", () => {
  it("have a shot for every line of the answer", () => {
    for (const patient of PATIENT_IDS) {
      const { answer } = PATIENT_STORIES[patient].questions.find(({ id }) => id === "dream")!;
      expect(dreamShots(patient)).toBe(answer.length);
      expect(stageDream(patient, 99, 1)).toEqual(stageDream(patient, answer.length - 1, 1));
    }
  });

  it("show only things that can be built, each of them once", () => {
    for (const patient of PATIENT_IDS) for (const index of shotsOf(patient)) for (let t = 0; t < 14; t += 0.1) {
      const models = stageDream(patient, index, t).things.map(({ model }) => model);
      expect(new Set(models).size).toBe(models.length);
      for (const model of models) expect(DREAM_THINGS[patient]).toHaveProperty(model);
    }
  });

  it("move without a jump, apart from the look up from the register", () => {
    for (const patient of PATIENT_IDS) for (const index of shotsOf(patient)) for (const tall of [false, true]) {
      for (let t = 0; t < 16; t += FRAME) {
        const [a, b] = [stageDream(patient, index, t, tall), stageDream(patient, index, t + FRAME, tall)];
        const cut = patient === "kamal" && index === 1 && t < LOOK_UP && t + FRAME >= LOOK_UP;
        if (!cut) expect(apart(a.camera.eye, b.camera.eye), `${patient} ${index} at ${t.toFixed(2)}`).toBeLessThan(0.06);
        for (const thing of a.things) {
          const later = b.things.find(({ model }) => model === thing.model);
          if (later) expect(apart(thing.at, later.at)).toBeLessThan(0.06);
        }
      }
    }
  });

  it("come to rest for whoever wants no movement", () => {
    for (const patient of PATIENT_IDS) for (const index of shotsOf(patient)) {
      const { camera, cast } = stageDream(patient, index, AT_REST);
      expect(camera).toEqual(stageDream(patient, index, AT_REST + 1).camera);
      expect(cast).toEqual(stageDream(patient, index, AT_REST + 1).cast);
    }
  });

  it("frame the dreamer and what the line is about, clear of the lines below", () => {
    const seen = (patient: PatientId, index: number, times: readonly number[], point: (now: DreamStaging) => Point): void => {
      for (const [aspect, tall] of PICTURES) for (const t of times) {
        const now = stageDream(patient, index, t, tall);
        const { x, y, ahead } = framed(now.camera, aspect, point(now));
        const where = `${patient} ${index} at ${t}, ${tall ? "tall" : "wide"}: ${x.toFixed(2)}, ${y.toFixed(2)}`;
        expect(ahead, where).toBe(true);
        expect(Math.abs(x), where).toBeLessThan(0.9);
        expect(y, where).toBeGreaterThan(-0.55);
        expect(y, where).toBeLessThan(0.86);
      }
    };
    const face = (patient: PatientId) => ({ cast }: DreamStaging): Point => {
      const { place } = cast[patient]!;
      return [place.x, place.y + eyesOf(patient) * place.scale, place.z];
    };
    seen("mariam", 0, [0.5, 5, AT_REST], () => [-0.1, 1.5, -1.44]);
    seen("mariam", 1, [0.5, 3, 4.5], face("mariam"));
    seen("mariam", 1, [0.5, 3, 4.5, 7.5, AT_REST], (now) => boxIn(now).at);
    seen("mariam", 2, [0.5, 5, AT_REST], (now) => boxIn(now).at);
    seen("mariam", 3, [0.5, 3, 8, AT_REST], face("mariam"));
    seen("kamal", 0, [0.5, 5, AT_REST], face("kamal"));
    seen("kamal", 1, [0.2, 1.5, 3, LOOK_UP - 0.1], face("kamal"));
    seen("kamal", 2, [0.5, 3, AT_REST], ({ things }) => things[0]!.at);
    // Where he should have signed.
    seen("kamal", 2, [9, AT_REST], ({ things: [{ at }] }) => [at[0] + 0.16, at[1], at[2] - 0.13]);
  });
});

describe("Mariam's dream", () => {
  it("keeps the box in her hands while she reads it, and in one until it is handed over", () => {
    for (let t = 0; t < 4.9; t += 0.1) {
      const now = stageDream("mariam", 1, t);
      const [{ at: [x, y, z] }, { left, right }] = [boxIn(now), hands("mariam", now, t)];
      expect(apart(right, [x - 0.06, y, z]), `right hand at ${t.toFixed(1)}`).toBeLessThan(0.03);
      if (t < 3.5) expect(apart(left, [x + 0.06, y, z]), `left hand at ${t.toFixed(1)}`).toBeLessThan(0.03);
    }
  });

  it("turns the box over three times before she lets go of it", () => {
    const turns = [0, 1.2, 2.2, 3.2].map((t) => boxIn(stageDream("mariam", 1, t)).tip! / Math.PI);
    expect(turns).toEqual([0, 1, 2, 3].map((n) => expect.closeTo(n)));
  });

  it("changes the label only once the box is in the other hand, and goes on changing it", () => {
    const labelAt = (index: number, t: number): string => boxIn(stageDream("mariam", index, t)).model;
    const before = Array.from({ length: 50 }, (_, i) => labelAt(1, i / 10));
    expect(new Set(before).size).toBe(1);
    expect(labelAt(1, 7)).not.toBe(before[0]);
    expect(labelAt(2, 0)).toBe(labelAt(1, 99));
    expect(new Set(Array.from({ length: 60 }, (_, i) => labelAt(2, i / 10))).size).toBeGreaterThan(3);
  });

  it("empties the shop of everybody but her", () => {
    expect(stageDream("mariam", 0, 1).things.map(({ model }) => model)).toContain("queue");
    const gone = stageDream("mariam", 3, 6);
    expect(gone.things.map(({ model }) => model)).not.toContain("queue");
    expect(gone.things.find(({ model }) => model === "customer")!.at[2]).toBeGreaterThan(5);
    // She leans out over the counter and gets hold of nothing.
    const { right } = hands("mariam", gone, 6);
    expect(right[2]).toBeGreaterThan(COUNTER.z[1] - 0.12);
    expect(right[1]).toBeGreaterThan(COUNTER.top + 0.1);
  });
});

describe("Kamal's dream", () => {
  it("has a seat for each of forty names, and nobody in it", () => {
    expect(DESKS.length * 2).toBe(40);
    for (const { x, z } of DESKS) {
      expect(x - 0.6).toBeGreaterThan(CLASS.x[0]);
      expect(x + 0.6).toBeLessThan(CLASS.x[1]);
      expect(z + 0.6).toBeLessThan(CLASS.z[1]);
      expect(z - 0.6).toBeGreaterThan(TABLE.z + 0.5);
    }
  });

  it("opens the register with his right hand", () => {
    for (let t = 0.7; t < 2.3; t += 0.1) {
      const now = stageDream("kamal", 1, t);
      const cover = now.things.find(({ model }) => model === "firstWritten")!;
      const edge: Point = [cover.at[0] - Math.cos(cover.tip!) * 0.14, cover.at[1] - Math.sin(cover.tip!) * 0.17, cover.at[2] - 0.12];
      expect(apart(hands("kamal", now, t).right, edge), `at ${t.toFixed(1)}`).toBeLessThan(0.07);
    }
  });

  it("wipes every name out as his finger passes it, down to where he should sign", () => {
    const names = (t: number): number => stageDream("kamal", 2, t).things.filter(({ model }) => model.startsWith("row")).length;
    expect(names(0)).toBe(NAME_ROWS);
    let [last, t] = [NAME_ROWS, 0];
    for (; t < 8; t += FRAME) {
      expect(names(t)).toBeLessThanOrEqual(last);
      last = names(t);
      const now = stageDream("kamal", 2, t);
      if (last === 0) continue;
      const first = now.things.find(({ model }) => model.startsWith("row"))!;
      const { right } = hands("kamal", now, t);
      const row = first.at[2] - nameRowAt(Number(first.model.slice(3))) / 100;
      expect(Math.abs(right[2] + 0.035 - row), `finger at ${t.toFixed(2)}`).toBeLessThan(0.06);
    }
    expect(last).toBe(0);
    const { things } = stageDream("kamal", 2, 9);
    expect(things.map(({ model }) => model).sort()).toEqual(["first", "last"]);
    expect(SIGN_HERE.side[1]).toBeLessThan(0);
  });
});

describe("the set", () => {
  it("builds a room once, moves only what moved, and gives the town back", () => {
    const log: string[] = [];
    const set = createDreamSet({
      prop: () => ({ put: (at) => log.push(at ? "put" : "away") }),
      elsewhere: () => {
        log.push("built");
        return (shown) => log.push(shown ? "room" : "town");
      },
    });
    set.open("kamal");
    expect(log).toEqual(["built", "room"]);
    const { things } = stageDream("kamal", 0, 0);
    set.place(things);
    set.place(things);
    expect(log.slice(2)).toEqual(things.map(() => "put"));
    set.open("mariam");
    expect(log.slice(2 + things.length)).toEqual(["built", ...things.map(() => "away"), "town", "room"]);
    set.close();
    set.close();
    set.open("kamal");
    expect(log.filter((entry) => entry === "built")).toHaveLength(2);
    expect(log.slice(-2)).toEqual(["town", "room"]);
  });
});
