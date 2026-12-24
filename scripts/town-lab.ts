import { answerShot, clearOfPanel, createMotion, followShot, type Meeting, meetingWith, meetInStreet, settledShot, talkShot, type CameraShot } from "../src/ui/campaign/town/motion";
import { groundY, solidsWith, spotOf } from "../src/ui/campaign/town/layout";
import { addPerson, type Expression, type PersonFigure } from "../src/ui/campaign/town/people-view";
import { FACES, type FaceLook, type PersonId } from "../src/ui/campaign/town/people";
import { hex, type Rgb } from "../src/ui/campaign/town/mesh";
import type { TownspersonId } from "../src/game/campaign/townspeople";
import { PATIENT_IDS, type PatientId } from "../src/game/campaign/story";
import { createStrolls, idleLook, isSeated, STROLLS, settlesAt } from "../src/ui/campaign/town/strolls";
import type { PoseInput, Rest } from "../src/ui/campaign/town/pose";
import { AT_REST, eyesOf, GLASSES, lookAt, type Player, serve, stageEnding, teaGlass } from "../src/ui/campaign/town/ending";
import { createDreamSet, stageDream } from "../src/ui/campaign/town/dreams";
import { STEP } from "../src/ui/campaign/town/pace";
import { createView } from "../src/ui/campaign/town/view";

/** Poses the town for `scripts/town-capture.mjs` and `scripts/town-look.mjs`; served by Vite, never built. */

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
  talk?: PatientId;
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
  /** How near morning is, 0 to 1. */
  dawn?: number;
  /** Patients already at peace: their corner of the town has changed. */
  healed?: readonly PatientId[];
  /** Steps back to show what the healing of this patient changed. */
  settled?: PatientId;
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
  /** The dream's room without its people, and with only these of the things in it. */
  only?: readonly string[];
  /** Tries other faces out: any part of a `FaceLook`, with colours as "#rrggbb". */
  faces?: Partial<Record<PersonId, Record<string, string | number>>>;
}

/** A patch of a picture around a place in the town, so that it stays on its subject when the camera moves. */
interface Area {
  name: string;
  at: [x: number, y: number, z: number];
  /** Width and height in metres, as seen by the camera. */
  size: [w: number, h: number];
}

/** What a patch of the picture looks like, each from 0 to 255. */
interface Measure {
  name: string;
  /** Average grey level. */
  brightness: number;
  /** How far the grey levels lie apart (their standard deviation). */
  contrast: number;
  /** Average distance between the strongest and the weakest of red, green and blue. */
  colour: number;
  /** Where it was measured, as shares of the picture: left, top, width, height. */
  box: [number, number, number, number];
}

interface Cost {
  calls: number;
  triangles: number;
  /** Milliseconds the processor spends on handing a frame over. */
  submitMs: number;
  /** Milliseconds on the graphics card for the scene, the painter, the varnish and the edges; empty where the browser cannot tell. */
  passMs: number[];
  /** Milliseconds of a frame whose picture has just become sharper or coarser. */
  rescaleMs: number;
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
const streetAfter = (seconds: number, healed: ReadonlySet<PatientId>, stop?: TownspersonId): { cast: Extra[]; meeting: Meeting | null } => {
  const strolls = createStrolls();
  const street = { hero: { x: 90, z: 90, speed: 0 }, solids: solidsWith(healed), called: null, talk: null, still: false };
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
  for (const [who, acting] of Object.entries(pose.only ? {} : scene.cast) as [Player, NonNullable<(typeof scene.cast)[Player]>][]) {
    const figure = await person(who);
    const speaking = pose.speaking === who;
    const { place, speed, stride, rest, leaving, ease, hands, bow } = acting;
    figure.setVisible(true);
    figure.show(place, { time: seconds, speed, stride, look: lookAt(acting, eyesOf(who)), talking: speaking ? 1 : 0, rest, leaving, ...(hands && { hands }), ...(bow !== undefined && { bow }) },
      { blink: 0, mouth: speaking ? pose.mouth ?? 0.7 : 0, browLift: 0, gaze: { x: 0, y: 0 }, ease: dream || who === "banisher" ? ease : 1 }, { x: 0, z: 0 });
  }
  if (dream) {
    dreams.open(pose.dream![0]);
    dreams.place(pose.only ? dream.things.filter(({ model }) => pose.only!.includes(model)) : dream.things);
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

async function stand(pose: Pose, meeting: Meeting | null, healed: ReadonlySet<PatientId>): Promise<void> {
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
  for (const who of PATIENT_IDS) {
    const spot = spotOf(who, healed.has(who));
    (who === "mariam" ? mariam : kamal).show({ x: spot.x, y: groundY(spot.x, spot.z), z: spot.z, heading: spot.heading, scale: who === "mariam" ? 0.93 : 0.98 },
      input(who, !spot.seated ? "clasp" : who === "kamal" ? "sit" : "lap"), { ...face(who), ...(healed.has(who) && { ease: 1 }) }, { x: 0, z: 0 });
  }
}

/** Measures the picture just drawn; call it before the browser clears the canvas. */
function measure(areas: readonly Area[]): Measure[] {
  const { width, height } = view!.canvas;
  const copy = document.createElement("canvas");
  Object.assign(copy, { width, height });
  const pen = copy.getContext("2d", { willReadFrequently: true })!;
  pen.drawImage(view!.canvas, 0, 0);
  return areas.map(({ name, at: [x, y, z], size: [w, h] }) => {
    const middle = view!.project([x, y, z]);
    if (!middle.ahead) throw new Error(`${name} is behind the camera`);
    const metre = Math.abs(view!.project([x, y + 0.5, z]).y - view!.project([x, y - 0.5, z]).y);
    const left = Math.max(0, Math.round(middle.x - (w * metre) / 2));
    const top = Math.max(0, Math.round(middle.y - (h * metre) / 2));
    const wide = Math.min(width, Math.round(middle.x + (w * metre) / 2)) - left;
    const high = Math.min(height, Math.round(middle.y + (h * metre) / 2)) - top;
    if (wide < 2 || high < 2) throw new Error(`${name} is outside the picture`);
    const { data } = pen.getImageData(left, top, wide, high);
    let [sum, squares, colour] = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
      const grey = 0.299 * r + 0.587 * g + 0.114 * b;
      sum += grey;
      squares += grey * grey;
      colour += Math.max(r, g, b) - Math.min(r, g, b);
    }
    const count = data.length / 4;
    const brightness = sum / count;
    return {
      name, brightness, contrast: Math.sqrt(Math.max(0, squares / count - brightness * brightness)), colour: colour / count,
      box: [left / width, top / height, wide / width, high / height],
    };
  });
}

const gl = view.canvas.getContext("webgl2")!;
const pixel = new Uint8Array(4);
/** Waits for the graphics card. */
const settle = (): void => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
const median = (all: number[]): number => all.sort((a, b) => a - b)[all.length >> 1]!;

/** The camera of the last picture. */
let camera: CameraShot;

const lab = {
  ready: true,
  buildMs: Math.round(performance.now() - built),
  async pose(pose: Pose): Promise<string> {
    const { width = 1600, height = 900, scale = 1, time = 12 } = pose;
    view.resize(width, height, scale);
    if (!pose.dream) dreams.close();
    if (pose.ending || pose.dream) {
      const { shot, dawn } = await playing(pose);
      camera = pose.shot ?? shot;
      view.draw(camera, (pose.dream?.[2] ?? pose.ending?.[1]) ?? time, pose.fade ?? 0, 0, dawn);
      return view.canvas.toDataURL("image/jpeg", 0.92);
    }
    view.awake(1);
    for (const glass of glasses) glass.put(null);
    const healed = new Set(pose.healed);
    for (const id of PATIENT_IDS) view.arrange(id, healed.has(id));
    const street = pose.night === undefined ? null : streetAfter(pose.night, healed, pose.stop);
    const meeting = street?.meeting ?? (pose.talk ? meetingWith(pose.talk, spotOf(pose.talk, healed.has(pose.talk))) : null);
    let shot = pose.shot ?? (pose.settled ? settledShot(pose.settled, { w: width, h: height }) : meeting && clearOfPanel((pose.answer ? answerShot : talkShot)(meeting), { w: width, h: height }));
    if (!shot) {
      const [x, z, heading] = pose.hero ?? [-34.4, 0.6, Math.PI / 2];
      const motion = createMotion({ x, z, heading });
      const spots = { mariam: spotOf("mariam", healed.has("mariam")), kamal: spotOf("kamal", healed.has("kamal")) };
      for (let i = 0; i < 90; i++) shot = followShot(motion, 1 / 60, spots);
    }
    await stand(pose, meeting, healed);
    if (street) await gather(street.cast.map((one) => (one.who === pose.speaking ? { ...one, talking: 1, mouth: pose.mouth ?? 0.7 } : one)), time);
    camera = shot!;
    view.draw(camera, time, pose.fade ?? 0, pose.fall ?? 0, pose.dawn ?? 0);
    return view.canvas.toDataURL("image/jpeg", 0.92);
  },
  /** A picture, and how bright and colourful each area of it is. */
  async look(pose: Pose, areas: readonly Area[]): Promise<{ picture: string; areas: Measure[] }> {
    const picture = await lab.pose(pose);
    return { picture, areas: measure(areas) };
  },
  /** Milliseconds a usual frame takes, measured by waiting for the graphics card. */
  async time(pose: Pose, frames = 40): Promise<number> {
    await lab.pose(pose);
    const times: number[] = [];
    for (let i = 0; i < frames; i++) {
      const start = performance.now();
      view.draw(camera, i / 60, 0);
      settle();
      times.push(performance.now() - start);
    }
    return median(times);
  },
  /** What a usual frame asks of the graphics card, and what it costs when the size of the picture changes. */
  async cost(pose: Pose, frames = 40): Promise<Cost> {
    await lab.pose(pose);
    const { width = 1600, height = 900 } = pose;
    const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
    let [calls, triangles] = [0, 0];
    let into: WebGLFramebuffer | null | undefined;
    let passes: WebGLQuery[] = [];
    const count = (vertices: number, copies = 1): void => {
      calls++;
      triangles += (vertices / 3) * copies;
    };
    // The view keeps its passes to itself, but each of them draws into a picture of its own.
    const watched = gl as unknown as Record<string, unknown>;
    const { drawArrays, drawElementsInstanced, bindFramebuffer } = gl;
    watched.drawArrays = (...all: Parameters<typeof drawArrays>) => (count(all[2]), drawArrays.apply(gl, all));
    watched.drawElementsInstanced = (...all: Parameters<typeof drawElementsInstanced>) => (count(all[1], all[4]), drawElementsInstanced.apply(gl, all));
    watched.bindFramebuffer = (...all: Parameters<typeof bindFramebuffer>) => {
      if (timer && all[1] !== into) {
        if (passes.length > 0) gl.endQuery(timer.TIME_ELAPSED_EXT);
        const query = gl.createQuery()!;
        passes.push(query);
        gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      }
      into = all[1];
      bindFramebuffer.apply(gl, all);
    };
    const [submitted, onCard]: [number[], number[][]] = [[], []];
    try {
      for (let i = 0; i < frames; i++) {
        [calls, triangles, passes, into] = [0, 0, [], undefined];
        const start = performance.now();
        view.draw(camera, i / 60, 0);
        submitted.push(performance.now() - start);
        if (passes.length > 0) gl.endQuery(timer!.TIME_ELAPSED_EXT);
        settle();
        for (let wait = 0; wait < 50 && !passes.every((query) => gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)); wait++) await new Promise((next) => setTimeout(next));
        const whole = !timer || !gl.getParameter(timer.GPU_DISJOINT_EXT);
        if (whole) for (const [k, query] of passes.entries()) if (gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) (onCard[k] ??= []).push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
        for (const query of passes) gl.deleteQuery(query);
      }
    } finally {
      for (const name of ["drawArrays", "drawElementsInstanced", "bindFramebuffer"]) delete watched[name];
    }
    const changes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const start = performance.now();
      view.resize(width, height, i % 2 ? 1 : STEP);
      view.draw(camera, i / 60, 0);
      settle();
      changes.push(performance.now() - start);
    }
    return { calls, triangles: Math.round(triangles), submitMs: median(submitted), passMs: onCard.map(median), rescaleMs: median(changes) };
  },
};
Object.assign(window, { lab });
