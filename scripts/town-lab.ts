import { answerShot, createMotion, followShot, type Meeting, meetingWith, meetInStreet, talkShot, type CameraShot } from "../src/ui/campaign/town/motion";
import { groundY, PATIENT_SPOTS, solidsWith } from "../src/ui/campaign/town/layout";
import { addPerson, type Expression, type PersonFigure } from "../src/ui/campaign/town/people-view";
import { FACES, type FaceLook, type PersonId } from "../src/ui/campaign/town/people";
import { hex, type Rgb } from "../src/ui/campaign/town/mesh";
import type { TownspersonId } from "../src/game/campaign/townspeople";
import { createStrolls, idleLook, isSeated, STROLLS, settlesAt } from "../src/ui/campaign/town/strolls";
import type { PoseInput, Rest } from "../src/ui/campaign/town/pose";
import { AT_REST, eyesOf, GLASSES, lookAt, type Player, serve, stageEnding, teaGlass } from "../src/ui/campaign/town/ending";
import { createDreamSet, stageDream } from "../src/ui/campaign/town/dreams";
import { createView } from "../src/ui/campaign/town/view";

/** Poses the town for `scripts/town-capture.mjs`; served by Vite, never built. */

/** One person in a picture of a cast; whatever is left out stands still and looks ahead. */
interface Extra {
  who: PersonId;
  x: number;
  z: number;
  heading: number;
  scale?: number;
  rest?: Rest;
  leaving?: PoseInput["leaving"];
  heed?: number;
  speed?: number;
  stride?: number;
  talking?: number;
  yaw?: number;
  nod?: number;
  mouth?: number;
  blink?: number;
  ease?: number;
}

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
  /** Fills the street with the townspeople as they are after so many seconds of the night. */
  night?: number;
  /** Stops one of them for a talk at that moment; `answer` looks back at the hero. */
  stop?: TownspersonId;
  /** Only these people, instead of the banisher and the patients. */
  cast?: readonly Extra[];
  /** A shot of the ending, counted from 0, so many seconds after it began; without them, once it has come to rest. */
  ending?: [shot: number, seconds?: number];
  /** A shot of what a patient dreams, in the same way. */
  dream?: [patient: "mariam" | "kamal", shot: number, seconds?: number];
  /** Tries other faces out: any part of a `FaceLook`, with colours as "#rrggbb". */
  faces?: Partial<Record<PersonId, Record<string, string | number>>>;
}

const built = performance.now();
const view = await createView();
if (!view) throw new Error("This browser has no WebGL 2");
document.body.append(view.canvas);
const people: Partial<Record<PersonId, PersonFigure>> = {};
/** Everybody casts a shadow of their own, whoever came first. */
const person = async (who: PersonId): Promise<PersonFigure> => (people[who] ??= await addPerson(view, who, Object.keys(FACES).indexOf(who)));

async function gather(cast: readonly Extra[], time: number): Promise<void> {
  for (const { who, x, z, heading, scale = 1, rest = "hang", leaving, heed, speed = 0, stride = 0, talking = 0, yaw = 0, nod = 0, mouth = 0, blink = 0, ease = 0 } of cast) {
    const figure = await person(who);
    figure.setVisible(true);
    figure.show({ x, y: groundY(x, z), z, heading, scale }, { time, speed, stride, look: { yaw, nod }, talking, rest, ...(leaving && { leaving }), ...(heed !== undefined && { heed }) },
      { blink, mouth, browLift: 0, gaze: { x: 0, y: 0 }, ease }, { x: 0, z: 0 });
  }
}

/** The street after `seconds` in which the hero stood out of everybody's way, and then stopped somebody if `stop` says so. */
const streetAfter = (seconds: number, stop?: TownspersonId): { cast: Extra[]; meeting: Meeting | null } => {
  const strolls = createStrolls();
  const street = { hero: { x: 90, z: 90, speed: 0 }, solids: solidsWith(new Set()), called: null, talk: null, still: false };
  strolls.advance(street, seconds);
  let meeting: Meeting | null = null;
  const walker = strolls.walkers.find(({ id }) => id === stop);
  if (walker) {
    const { heading, id } = walker;
    const { eyes, seatedEyes, busy } = STROLLS[id];
    const seated = isSeated(walker);
    const ahead = { x: walker.x + Math.sin(heading) * 1.8, z: walker.z + Math.cos(heading) * 1.8 };
    meeting = meetInStreet({ ...settlesAt(walker), headY: (seated && seatedEyes) || eyes, busy, ...(seated && { faces: heading }) }, ahead, street.solids);
    const { stand } = meeting;
    strolls.advance({ ...street, hero: { ...stand, speed: 0 }, called: id, talk: { x: (stand.x + meeting.x) / 2, z: (stand.z + meeting.z) / 2 } }, 4);
  }
  const cast = strolls.walkers.map((each): Extra => {
    const { id: who, x, z, heading, rest, speed, stride, leaving, done, heed } = each;
    return { who, x, z, heading, rest, speed, stride, heed, scale: STROLLS[who].scale, leaving: { rest: leaving, done }, ...(each === walker ? {} : idleLook(each, seconds)) };
  });
  return { cast, meeting };
};

const glasses = Array.from({ length: GLASSES }, () => view.prop(teaGlass()));

const dreams = createDreamSet(view);

async function playing(pose: Pose): Promise<{ shot: CameraShot; dawn: number }> {
  const [index, seconds = AT_REST] = pose.dream ? [pose.dream[1], pose.dream[2]] : pose.ending!;
  const tall = (pose.height ?? 900) > (pose.width ?? 1600);
  const dream = pose.dream && stageDream(pose.dream[0], index, seconds, tall);
  const scene = dream ?? stageEnding(index, seconds, tall);
  for (const figure of Object.values(people)) figure.withdraw();
  for (const [who, acting] of Object.entries(scene.cast) as [Player, NonNullable<(typeof scene.cast)[Player]>][]) {
    const figure = await person(who);
    const speaking = pose.speaking === who;
    const { place, speed, stride, rest, leaving, ease, hands, bow } = acting;
    figure.setVisible(true);
    figure.show(place, { time: seconds, speed, stride, look: lookAt(acting, eyesOf(who)), talking: speaking ? 1 : 0, rest, leaving, ...(hands && { hands }), ...(bow !== undefined && { bow }) },
      { blink: 0, mouth: speaking ? pose.mouth ?? 0.7 : 0, browLift: 0, gaze: { x: 0, y: 0 }, ease: dream || who === "banisher" ? ease : 1 }, { x: 0, z: 0 });
  }
  if (dream) {
    dreams.open(pose.dream![0]);
    dreams.place(dream.things);
  }
  serve(glasses, people, scene);
  view!.awake(scene.awake);
  return { shot: scene.camera, dawn: scene.dawn };
}

/** Dresses people in another face; the next picture of them shows it. */
function tryFaces(faces: NonNullable<Pose["faces"]>): void {
  for (const [who, changes] of Object.entries(faces) as [PersonId, Record<string, string | number>][]) {
    const look = Object.fromEntries(Object.entries(changes).map(([key, value]): [string, string | number | Rgb] =>
      [key, typeof value === "string" && value.startsWith("#") ? hex(value) : value]));
    Object.assign(FACES[who], look as Partial<FaceLook>);
    people[who]?.dispose();
    delete people[who];
  }
}

async function stand(pose: Pose, meeting: Meeting | null): Promise<void> {
  for (const figure of Object.values(people)) figure.setVisible(false);
  for (const foot of view!.feet) foot.z = 0;
  if (pose.faces) tryFaces(pose.faces);
  if (pose.cast) return gather(pose.cast, pose.time ?? 12);
  const [banisher, mariam, kamal] = [await person("banisher"), await person("mariam"), await person("kamal")];
  for (const figure of [banisher, mariam, kamal]) figure.setVisible(true);
  const time = pose.time ?? 12;
  const [x, z, heading] = pose.hero ?? (meeting
    ? [meeting.stand.x, meeting.stand.z, Math.atan2(meeting.x - meeting.stand.x, meeting.z - meeting.stand.z)]
    : [-34.4, 0.6, Math.PI / 2]);
  const face = (who: PersonId): Expression => ({
    blink: pose.blink ?? 0, mouth: pose.speaking === who ? pose.mouth ?? 0.7 : 0, browLift: 0, gaze: { x: 0, y: 0 }, ease: pose.ease ?? 0,
  });
  const input = (who: PersonId, rest: Rest): PoseInput => ({
    time, speed: 0, stride: 0, look: { yaw: 0, nod: 0 }, talking: pose.speaking === who ? 1 : 0, rest,
  });
  banisher.show({ x, y: groundY(x, z), z, heading, scale: 1 },
    { ...input("banisher", "hang"), speed: pose.speed ?? 0, stride: pose.stride ?? 0 }, face("banisher"), { x: 0, z: 0 });
  for (const who of ["mariam", "kamal"] as const) {
    const spot = PATIENT_SPOTS[who];
    (who === "mariam" ? mariam : kamal).show({ x: spot.x, y: groundY(spot.x, spot.z), z: spot.z, heading: spot.heading, scale: who === "mariam" ? 0.93 : 0.98 },
      input(who, who === "mariam" ? "clasp" : "sit"), face(who), { x: 0, z: 0 });
  }
}

const lab = {
  ready: true,
  buildMs: Math.round(performance.now() - built),
  async pose(pose: Pose): Promise<string> {
    const { width = 1600, height = 900, scale = 1, time = 12 } = pose;
    view.resize(width, height, scale);
    if (!pose.dream) dreams.close();
    if (pose.ending || pose.dream) {
      const { shot, dawn } = await playing(pose);
      view.draw(pose.shot ?? shot, (pose.dream?.[2] ?? pose.ending?.[1]) ?? time, pose.fade ?? 0, 0, dawn);
      return view.canvas.toDataURL("image/jpeg", 0.92);
    }
    view.awake(1);
    for (const glass of glasses) glass.put(null);
    const street = pose.night === undefined ? null : streetAfter(pose.night, pose.stop);
    const meeting = street?.meeting ?? (pose.talk ? meetingWith(pose.talk) : null);
    let shot = pose.shot ?? (meeting && (pose.answer ? answerShot : talkShot)(meeting));
    if (!shot) {
      const [x, z, heading] = pose.hero ?? [-34.4, 0.6, Math.PI / 2];
      const motion = createMotion({ x, z, heading });
      for (let i = 0; i < 90; i++) shot = followShot(motion, 1 / 60);
    }
    await stand(pose, meeting);
    if (street) await gather(street.cast.map((one) => (one.who === pose.speaking ? { ...one, talking: 1, mouth: pose.mouth ?? 0.7 } : one)), time);
    view.draw(shot!, time, pose.fade ?? 0, pose.fall ?? 0);
    return view.canvas.toDataURL("image/jpeg", 0.92);
  },
  /** Mean milliseconds a frame takes, measured by waiting for the graphics card. */
  async time(pose: Pose, frames = 40): Promise<number> {
    await lab.pose(pose);
    const gl = view.canvas.getContext("webgl2")!;
    const pixel = new Uint8Array(4);
    const shot = pose.shot ?? (pose.dream ? stageDream(...pose.dream.slice(0, 2) as ["mariam" | "kamal", number], pose.dream[2] ?? AT_REST).camera : talkShot(meetingWith("mariam")));
    const start = performance.now();
    for (let i = 0; i < frames; i++) {
      view.draw(shot, i / 60, 0);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    }
    return (performance.now() - start) / frames;
  },
};
Object.assign(window, { lab });
