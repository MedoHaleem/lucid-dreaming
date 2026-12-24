// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TownStage, TownState } from "../town-stage";
import { spotOf } from "./layout";
import type { CameraShot } from "./motion";
import type { Place, PoseInput } from "./pose";
import { createTownStage } from "./stage";

/** The stage with everything that needs a graphics card replaced by notes of what was asked of it. */
const { drawn, arranged, shown } = vi.hoisted(() => ({
  drawn: [] as { shot: CameraShot; fade: number; dawn: number }[],
  arranged: {} as Record<string, boolean>,
  shown: {} as Record<string, { place: Place; input: PoseInput; visible: boolean }>,
}));
vi.mock("./view", () => ({
  createView: async () => ({
    canvas: Object.assign(document.createElement("canvas"), { width: 1280, height: 720 }), lost: false, shared: {}, scene: {}, feet: [],
    resize() {}, dispose() {}, warmUp: async () => {}, project: () => ({ x: 0, y: 0, ahead: true }),
    arrange: (patient: string, settled: boolean) => (arranged[patient] = settled),
    draw: (shot: CameraShot, _time: number, fade: number, _fall: number, dawn: number) => drawn.push({ shot, fade, dawn }),
  }),
}));
vi.mock("./people-view", () => ({
  standIn: () => ({ meshes: [], dispose() {} }),
  addPerson: async (_view: unknown, who: string) => ({
    show: (place: Place, input: PoseInput) => (shown[who] = { visible: shown[who]?.visible ?? true, place, input }),
    setVisible: (visible: boolean) => shown[who] && (shown[who].visible = visible),
    dispose() {},
  }),
}));

const HEALED: TownState = { patients: { mariam: "healed", kamal: "talked" } };
let stage: TownStage;
let frames: FrameRequestCallback[];
let now: number;
let still: boolean;

const run = (seconds: number): void => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    now += 1000 / 60;
    for (const frame of frames.splice(0)) frame(now);
  }
};
const rest = (): string => shown.mariam!.input.rest;
const open = async (): Promise<void> => {
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  stage = (await createTownStage({ root, onTalk() {} }))!;
};

beforeEach(async () => {
  [frames, now, still] = [[], 0, false];
  drawn.length = 0;
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  vi.stubGlobal("matchMedia", () => ({ matches: still, addEventListener() {}, removeEventListener() {} }));
  await open();
});
afterEach(() => {
  stage.dispose();
  vi.unstubAllGlobals();
});

describe("a patient who has just been healed", () => {
  const wake = (): void => {
    stage.resume(HEALED, { beside: "mariam", hold: true });
    stage.focus("mariam");
    run(3);
  };

  it("looks as before until the town settles, then changes in the dark", () => {
    wake();
    expect(rest()).toBe("clasp");
    expect(arranged).toEqual({ mariam: false, kamal: false });
    const standing = drawn.at(-1)!.shot.eye[1];
    drawn.length = 0;
    stage.settle("mariam");
    run(1);
    expect(rest()).toBe("lap");
    expect(arranged).toEqual({ mariam: true, kamal: false });
    expect(Math.max(...drawn.map(({ fade }) => fade))).toBe(1);
    expect(drawn.at(-1)!.fade).toBe(0);
    // The picture cuts to all of her while it is dark, and back to her face when she speaks.
    for (const [i, { shot }] of drawn.entries()) if (i > 0 && shot.eye[2] !== drawn[i - 1]!.shot.eye[2]) expect(drawn[i]!.fade).toBe(1);
    expect(shown.banisher!.visible).toBe(false);
    stage.speak("mariam");
    run(0.1);
    expect(standing - drawn.at(-1)!.shot.eye[1]).toBeCloseTo(spotOf("mariam", false).headY - spotOf("mariam", true).headY);
    stage.speak("banisher");
    run(0.1);
    expect(shown.banisher!.visible).toBe(true);
  });

  it("is settled from the start on every later visit", () => {
    stage.resume(HEALED);
    run(0.1);
    expect(rest()).toBe("lap");
    expect(drawn.at(-1)!.dawn).toBeGreaterThan(0);
    stage.settle("mariam");
    run(1);
    expect(rest()).toBe("lap");
  });

  it("settles without a town to look at, and only when held", () => {
    stage.settle("mariam");
    wake();
    stage.settle("kamal");
    run(1);
    expect(arranged).toEqual({ mariam: false, kamal: false });
    stage.suspend();
    stage.settle("mariam");
    expect(arranged).toEqual({ mariam: true, kamal: false });
  });

  it("is settled at once when the town stops in the middle of the change", () => {
    wake();
    stage.settle("mariam");
    run(0.05);
    stage.suspend();
    expect(arranged.mariam).toBe(true);
  });

  it("changes without a blink of the picture when motion is unwelcome", async () => {
    stage.dispose();
    still = true;
    await open();
    wake();
    drawn.length = 0;
    stage.settle("mariam");
    run(1);
    expect(rest()).toBe("lap");
    expect(Math.max(...drawn.map(({ fade }) => fade))).toBe(0);
  });
});

describe("the markers", () => {
  it("stay over a healed patient, but quietly", () => {
    stage.resume(HEALED);
    run(0.1);
    const mark = (name: string): HTMLElement => [...document.querySelectorAll<HTMLElement>(".street__mark")].find((box) => box.textContent!.includes(name))!;
    expect([mark("Mariam").hidden, mark("Mariam").dataset.rest]).toEqual([false, "true"]);
    expect([mark("Kamal").hidden, mark("Kamal").dataset.rest]).toEqual([false, "false"]);
  });
});
