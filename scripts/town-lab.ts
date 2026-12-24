import { answerShot, createMotion, followShot, talkShot, type CameraShot } from "../src/ui/campaign/town/motion";
import { groundY, PATIENT_SPOTS } from "../src/ui/campaign/town/layout";
import { addPerson, type Expression } from "../src/ui/campaign/town/people-view";
import type { PersonId } from "../src/ui/campaign/town/people";
import type { PoseInput } from "../src/ui/campaign/town/pose";
import { createView } from "../src/ui/campaign/town/view";

/** Poses the town for `scripts/town-capture.mjs`; served by Vite, never built. */

interface Pose {
  width?: number;
  height?: number;
  scale?: number;
  time?: number;
  /** Where the hero stands, or a camera of your own. */
  hero?: [x: number, z: number, heading: number];
  talk?: "mariam" | "kamal";
  shot?: CameraShot;
  /** Hero's walk: speed in metres per second and place in the stride. */
  speed?: number;
  stride?: number;
  speaking?: PersonId;
  mouth?: number;
  blink?: number;
  ease?: number;
  fade?: number;
  fall?: number;
  /** Looks back at the hero during a talk. */
  answer?: boolean;
}

const built = performance.now();
const view = await createView();
if (!view) throw new Error("This browser has no WebGL 2");
document.body.append(view.canvas);
const people = { banisher: await addPerson(view, "banisher", 0), mariam: await addPerson(view, "mariam", 1), kamal: await addPerson(view, "kamal", 2) };

function stand(pose: Pose): void {
  const time = pose.time ?? 12;
  const [x, z, heading] = pose.hero ?? (pose.talk
    ? [PATIENT_SPOTS[pose.talk].stand.x, PATIENT_SPOTS[pose.talk].stand.z,
      Math.atan2(PATIENT_SPOTS[pose.talk].x - PATIENT_SPOTS[pose.talk].stand.x, PATIENT_SPOTS[pose.talk].z - PATIENT_SPOTS[pose.talk].stand.z)]
    : [-34.4, 0.6, Math.PI / 2]);
  const face = (who: PersonId): Expression => ({
    blink: pose.blink ?? 0, mouth: pose.speaking === who ? pose.mouth ?? 0.7 : 0, browLift: 0, gaze: { x: 0, y: 0 }, ease: pose.ease ?? 0,
  });
  const input = (who: PersonId, rest: PoseInput["rest"]): PoseInput => ({
    time, speed: 0, stride: 0, look: { yaw: 0, nod: 0 }, talking: pose.speaking === who ? 1 : 0, rest,
  });
  people.banisher.show({ x, y: groundY(x, z), z, heading, scale: 1 },
    { ...input("banisher", "hang"), speed: pose.speed ?? 0, stride: pose.stride ?? 0 }, face("banisher"), { x: 0, z: 0 });
  for (const who of ["mariam", "kamal"] as const) {
    const spot = PATIENT_SPOTS[who];
    people[who].show({ x: spot.x, y: groundY(spot.x, spot.z), z: spot.z, heading: spot.heading, scale: who === "mariam" ? 0.93 : 0.98 },
      input(who, who === "mariam" ? "clasp" : "sit"), face(who), { x: 0, z: 0 });
  }
}

const lab = {
  ready: true,
  buildMs: Math.round(performance.now() - built),
  async pose(pose: Pose): Promise<string> {
    const { width = 1600, height = 900, scale = 1, time = 12 } = pose;
    view.resize(width, height, scale);
    let shot = pose.shot ?? (pose.talk ? (pose.answer ? answerShot : talkShot)(pose.talk) : null);
    if (!shot) {
      const [x, z, heading] = pose.hero ?? [-34.4, 0.6, Math.PI / 2];
      const motion = createMotion({ x, z, heading });
      for (let i = 0; i < 90; i++) shot = followShot(motion, 1 / 60);
    }
    stand(pose);
    view.draw(shot!, time, pose.fade ?? 0, pose.fall ?? 0);
    return view.canvas.toDataURL("image/jpeg", 0.92);
  },
  /** Mean milliseconds a frame takes, measured by waiting for the graphics card. */
  async time(pose: Pose, frames = 40): Promise<number> {
    await lab.pose(pose);
    const gl = view.canvas.getContext("webgl2")!;
    const pixel = new Uint8Array(4);
    const shot = pose.shot ?? talkShot("mariam");
    const start = performance.now();
    for (let i = 0; i < frames; i++) {
      view.draw(shot, i / 60, 0);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    }
    return (performance.now() - start) / frames;
  },
};
Object.assign(window, { lab });
