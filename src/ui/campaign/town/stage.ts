import { isPatient, PATIENT_IDS, PATIENT_STORIES, type PatientId } from "../../../game/campaign/story";
import { TOWNSPEOPLE, TOWNSPERSON_IDS, type TownspersonId } from "../../../game/campaign/townspeople";
import { prefersReducedMotion } from "../../dom";
import type { Acquaintance, TownStage, TownStageFactory, TownState } from "../town-stage";
import { createInput } from "./controls";
import { createApproach, createFootsteps, overheard, sideOf, townMix } from "./hearing";
import { AT_REST, eyesOf as eyesOfPlayer, GLASSES, lookAt, serve, stageEnding, type Staging, teaGlass } from "./ending";
import { createDreamSet, type DreamSet, type DreamStaging, stageDream } from "./dreams";
import { createHint } from "./hint";
import { createMarks, type Head, type Seen } from "./marks";
import { groundY, PATIENT_SPOTS, type PatientSpot, type Solid, solidsWith, spareChair, spotOf } from "./layout";
import {
  advance, answerShot, betweenShots, type CameraShot, chinDrop, clearOfPanel, createMotion, ease, followShot, type Meeting, meetingWith, meetInStreet, nearestPerson, nodTo,
  settledShot, talkShot, turnTo,
} from "./motion";
import { addPerson, type Expression, type PersonFigure, standIn } from "./people-view";
import type { PersonId } from "./people";
import { createPace } from "./pace";
import { type PoseInput, strideLength } from "./pose";
import { createSettling } from "./settling";
import { createStrolls, idleLook, inView, isSeated, STROLLS, settlesAt, type Walker } from "./strolls";
import { createView, type Prop } from "./view";
import "../../../styles/street.css";

/** The town the player walks in: ties the view, the walking and the people together. */

const CAST = ["banisher", "mariam", "kamal", ...TOWNSPERSON_IDS] as const;
const SCALE: Record<"banisher" | PatientId, number> = { banisher: 1, mariam: 0.93, kamal: 0.98 };
/** Nearer than this a person would fill the whole picture, so they are left out of it. */
const IN_THE_WAY = 0.8;
/** How high the banisher's eyes are, in metres. */
const EYES = 1.62;
/** How high his hat reaches while he walks, and half as wide as its brim. */
const HAT = { top: 1.92, half: 0.22 } as const;
const MAX_PIXELS = 2_600_000;
const LEAST_LINES = 420;
const CAMERA_MOVE = 0.95;
const FALL_SECONDS = 1.7;
const WAKE_SECONDS = 1.3;
const LISTEN_EVERY = 0.2;

/** What a scene shows so many seconds after its shot began. */
type Play = (time: number, tall: boolean) => Staging | DreamStaging;

interface Actor {
  yaw: number;
  nod: number;
  talking: number;
  ease: number;
  nextBlink: number;
}

const nameOf = (who: Acquaintance): string => (isPatient(who) ? PATIENT_STORIES[who] : TOWNSPEOPLE[who]).name;
const restOf = (id: PatientId, { seated }: PatientSpot): PoseInput["rest"] => (!seated ? "clasp" : id === "kamal" ? "sit" : "lap");

export const createTownStage: TownStageFactory = async ({ root, onTalk, onLost, onStep, onHear, onApproach }) => {
  const view = await createView();
  if (!view) return null;
  // The graphics card readies the shaders while the processor models the people.
  const extra = standIn(view);
  const ready = view.warmUp(extra.meshes);
  const people = {} as Record<"banisher" | PatientId, PersonFigure> & Partial<Record<TownspersonId, PersonFigure>>;
  const discard = (): void => {
    for (const figure of Object.values(people)) figure.dispose();
    extra.dispose();
    view.dispose();
  };
  try {
    for (const [i, who] of CAST.entries()) people[who] = await addPerson(view, who, i);
  } catch (error) {
    // An older browser may be unable to unpack them. The patient list need not wait for the shaders.
    void ready.then(discard, discard);
    throw error;
  }
  await ready;
  if (view.lost) {
    discard();
    return null;
  }

  const { canvas } = view;
  canvas.className = "street__canvas";
  canvas.setAttribute("aria-hidden", "true");
  const element = document.createElement("div");
  element.className = "street";
  const markers = document.createElement("div");
  markers.className = "street__markers";
  markers.setAttribute("aria-hidden", "true");
  const prompt = document.createElement("button");
  prompt.type = "button";
  prompt.className = "street__talk";
  prompt.hidden = true;
  prompt.innerHTML = '<kbd aria-hidden="true">E</kbd><span></span>';
  const hint = document.createElement("p");
  hint.className = "street__hint";
  hint.innerHTML =
    '<span class="street__keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>, arrow keys or gamepad stick walk · <kbd>Shift</kbd> hurry · drag to look</span>' +
    '<span class="street__thumbs">Left thumb walks, right thumb looks</span>';
  element.append(canvas, markers, prompt, hint);
  root.append(element);

  const marks = {} as Record<PatientId, { box: HTMLElement; far: HTMLElement }>;
  for (const id of PATIENT_IDS) {
    const box = document.createElement("div");
    box.className = "street__mark";
    box.innerHTML = `<i></i><b>${PATIENT_STORIES[id].name.split(" ").slice(-2, -1)[0] ?? id}</b><small></small>`;
    markers.append(box);
    marks[id] = { box, far: box.querySelector("small")! };
  }

  const still = prefersReducedMotion();
  const actors = Object.fromEntries(CAST.map((who, i) =>
    [who, { yaw: 0, nod: 0, talking: 0, ease: 0, nextBlink: 1 + i * 1.3 }])) as Record<PersonId, Actor>;
  let motion = createMotion();
  let state: TownState = { patients: { mariam: "new", kamal: "new" } };
  let near: Acquaintance | null = null;
  let focus: Acquaintance | null = null;
  /** Where the talk takes place. */
  let meeting: Meeting | null = null;
  let speaker: PersonId | null = null;
  /** Who the camera favours during a talk; stays on them while they pause. */
  let facing: PersonId | null = null;
  let stride = 0;
  const footstep = createFootsteps();
  const strolls = createStrolls();
  const passing = strolls.walkers.map((walker) => ({ walker, footstep: createFootsteps() }));
  const walkerOf = (who: Acquaintance | null): Walker | undefined => strolls.walkers.find(({ id }) => id === who);
  const approach = createApproach();
  let listenAt = 0;
  let clock = 0;
  const showHint = createHint();
  const placeMarks = createMarks();
  /** The camera has stepped back to show what the healing changed. */
  let witness = false;
  let shot: CameraShot = followShot(motion, 1);
  let cameraFrom: CameraShot | null = null;
  let cameraTime = 0;
  let fade = 0;
  /** 0 awake, 1 asleep; waking winds the same picture back. */
  let fall = 0;
  let falling: (() => void) | null = null;
  /** The ending or a dream that is told, while it has the picture; the street waits behind it. */
  let scene: { of: "ending" | "dream"; play: Play; time: number; now: Staging | DreamStaging } | null = null;
  let dreams: DreamSet | null = null;
  const glasses: Prop[] = [];
  const treading = (["banisher", ...PATIENT_IDS] as const).map((who) => ({ who, stride: 0, footstep: createFootsteps() }));
  let running = false;
  let frame = 0;
  let last = 0;
  let frames = 0;
  const pace = createPace();
  let disposed = false;

  const spots: Record<PatientId, PatientSpot> = { ...PATIENT_SPOTS };
  /** What stands still, and that with everybody who walks about. */
  let solids = solidsWith(new Set());
  let obstacles: readonly Solid[] = [...solids, ...strolls.bodies];
  const settling = createSettling((moved) => {
    for (const id of PATIENT_IDS) {
      spots[id] = spotOf(id, settling.settled.has(id));
      view.arrange(id, settling.settled.has(id));
    }
    solids = solidsWith(settling.settled);
    obstacles = [...solids, ...strolls.bodies];
    if (moved && moved === focus) meeting = meetingWith(moved, spots[moved]);
    if (!moved || moved !== focus) return;
    witness = true;
    cameraFrom = null;
  });
  const paint = (): void => {
    const dark = Math.max(fade, settling.dark);
    view.draw(shot, still ? 12 : clock, dark < 0.004 ? 0 : dark, fall, scene ? scene.now.dawn : settling.dawn);
  };

  const talkToNearest = (): void => {
    if (near && !focus) onTalk(near);
  };
  const input = createInput(element, canvas, talkToNearest);
  prompt.addEventListener("click", talkToNearest);

  /** Rows of paint really drawn, whatever the size of the screen. */
  let lines = 0;
  /** In CSS pixels. */
  let screen = { w: 1280, h: 720 };
  const fit = (): void => {
    const width = element.clientWidth || window.innerWidth;
    const height = element.clientHeight || window.innerHeight;
    screen = { w: width, h: height };
    const dense = Math.min(window.devicePixelRatio || 1, 2);
    const [w, h] = [Math.max(2, Math.round(width * dense)), Math.max(2, Math.round(height * dense))];
    const most = Math.sqrt(Math.min(1, MAX_PIXELS / (w * h)));
    const share = pace.scale * most;
    lines = h * share;
    view.resize(w, h, share, most);
  };
  const watcher = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    fit();
    if (!running) return;
    // A resized canvas is blank until something is drawn on it.
    paint();
  }) : null;
  watcher?.observe(element);
  canvas.addEventListener("webglcontextlost", () => {
    // Disposing of the town loses the context too; that one is no news.
    if (disposed) return;
    running = false;
    cancelAnimationFrame(frame);
    falling?.();
    falling = null;
    onLost?.();
  });

  const placeHero = (x: number, z: number, heading: number): void => {
    motion = createMotion({ x, z, heading });
    motion.yaw = heading;
  };

  const moveCamera = (dt: number): void => {
    const goal = !focus || !meeting ? followShot(motion, dt, spots)
      : witness && isPatient(focus) ? settledShot(focus, screen)
      : clearOfPanel((facing === "banisher" ? answerShot : talkShot)(meeting), screen);
    if (!cameraFrom) {
      shot = goal;
      return;
    }
    cameraTime += dt;
    const t = Math.min(1, cameraTime / CAMERA_MOVE);
    shot = betweenShots(cameraFrom, goal, t * t * (3 - 2 * t));
    if (t >= 1) cameraFrom = null;
  };

  const act = (
    who: PersonId, place: { x: number; z: number; heading: number }, eyesOn: { x: number; z: number; nod?: number } | null, dt: number,
    otherwise = { yaw: 0, nod: 0 },
  ): Expression => {
    const actor = actors[who];
    let { yaw, nod } = otherwise;
    if (eyesOn) {
      const turn = turnTo(place.heading, Math.atan2(eyesOn.x - place.x, eyesOn.z - place.z));
      // Whoever would have to look behind them does not try.
      if (Math.abs(turn) < 1.9) [yaw, nod] = [Math.max(-0.95, Math.min(0.95, turn)), eyesOn.nod ?? 0];
    } else if (who === "mariam") {
      // Mariam keeps checking the shelf; Kamal watches the empty chair.
      yaw = Math.sin(clock * 0.21) > 0.55 ? 0.7 : 0.05;
      nod = 0.16;
    } else if (who === "kamal") {
      yaw = 0.28 + Math.sin(clock * 0.17) * 0.1;
      nod = 0.2;
    }
    actor.yaw = ease(actor.yaw, yaw, 0.16, dt);
    actor.nod = ease(actor.nod, nod, 0.2, dt);
    // A dream is told over the picture; nobody in it speaks.
    actor.talking = ease(actor.talking, speaker === who && scene?.of !== "dream" ? 1 : 0, 0.14, dt);
    actor.ease = ease(actor.ease, isPatient(who) && state.patients[who] === "healed" ? 1 : 0, 0.4, dt);
    const own = CAST.indexOf(who);
    if (clock > actor.nextBlink + 0.16) actor.nextBlink = clock + 1.8 + 2.6 * Math.abs(Math.sin(clock * 12.9 + own));
    const since = clock - actor.nextBlink;
    const blink = since > 0 && since < 0.16 ? Math.sin((since / 0.16) * Math.PI) : 0;
    const syllable = Math.abs(Math.sin(clock * 11.3) * 0.6 + Math.sin(clock * 17.9) * 0.4);
    return {
      // Only the banisher sleeps: his eyes close as the dream begins and open again on waking.
      blink: who === "banisher" ? Math.max(blink, Math.min(1, fall * 3)) : blink, mouth: actor.talking * syllable, browLift: actor.talking * Math.sin(clock * 1.9) * 0.6, ease: actor.ease,
      gaze: { x: Math.sin(clock * 0.7 + own * 2) > 0.86 ? 0.5 : 0, y: 0 },
    };
  };

  const showPeople = (dt: number): void => {
    const gap = (id: PatientId): number => Math.hypot(spots[id].x - motion.x, spots[id].z - motion.z);
    const noticed = (isPatient(focus) ? focus : PATIENT_IDS.find((id) => gap(id) < 5)) ?? null;
    const passerBy = walkerOf(focus ?? near);
    const face = passerBy ? { x: passerBy.x, z: passerBy.z, headY: eyesOf(passerBy) } : noticed && spots[noticed];
    const heroFace = act("banisher", motion, face && { ...face, nod: nodTo(Math.hypot(face.x - motion.x, face.z - motion.z), EYES - face.headY) }, dt);
    const trail = Math.min(0.09, motion.speed * 0.028);
    people.banisher.setVisible(!witness && inPicture(motion));
    people.banisher.show(
      { x: motion.x, y: motion.y, z: motion.z, heading: motion.heading, scale: SCALE.banisher },
      {
        time: clock, speed: motion.speed, stride, rest: "hang", talking: actors.banisher.talking,
        look: { yaw: actors.banisher.yaw, nod: actors.banisher.nod + chinDrop(fall) },
      },
      heroFace, { x: -Math.sin(motion.heading) * trail, z: -Math.cos(motion.heading) * trail },
    );
    for (const id of PATIENT_IDS) {
      const spot = spots[id];
      const face = act(id, spot, witness && id === "kamal" ? spareChair(true) : gap(id) < 6.5 || focus === id ? motion : null, dt);
      people[id].show(
        { x: spot.x, y: groundY(spot.x, spot.z), z: spot.z, heading: spot.heading, scale: SCALE[id] },
        {
          time: clock + CAST.indexOf(id) * 3.1, speed: 0, stride: 0, rest: restOf(id, spot), talking: actors[id].talking,
          look: { yaw: actors[id].yaw, nod: actors[id].nod },
        },
        face, { x: 0, z: 0 },
      );
    }
    for (const walker of strolls.walkers) showWalker(walker, dt);
  };

  const staged = (play: Play, time: number): Staging | DreamStaging => play(still ? AT_REST : time, canvas.height > canvas.width);

  const playScene = (dt: number): void => {
    if (!scene) return;
    scene.time += dt;
    const now = (scene.now = staged(scene.play, scene.time));
    shot = now.camera;
    view.awake(now.awake);
    const ear = { x: shot.eye[0], z: shot.eye[2], yaw: Math.atan2(shot.at[0] - shot.eye[0], shot.at[2] - shot.eye[2]) };
    for (const tread of treading) {
      const { who } = tread;
      const acting = now.cast[who];
      if (!acting) {
        people[who].withdraw();
        continue;
      }
      const { place, speed, stride: at, rest, leaving, watch, ease: calm, hands, bow } = acting;
      const { yaw, nod } = lookAt(acting, eyesOfPlayer(who));
      const face = act(who, place, { x: watch[0], z: watch[2], nod }, dt, { yaw, nod });
      const trail = speed * 0.028;
      people[who].setVisible(true);
      people[who].show(
        place,
        {
          time: clock + CAST.indexOf(who) * 3.1, speed, stride: at, rest, leaving, talking: actors[who].talking,
          look: { yaw: actors[who].yaw, nod: actors[who].nod }, ...(hands && { hands }), ...(bow !== undefined && { bow }),
        },
        { ...face, ease: who === "banisher" || scene.of === "dream" ? calm : 1 }, { x: -Math.sin(place.heading) * trail, z: -Math.cos(place.heading) * trail },
      );
      const landed = tread.footstep(tread.stride, at, speed, place);
      tread.stride = at;
      const away = landed && overheard(ear, place.x, place.z);
      if (landed && away && !now.hushed) onStep?.({ ...landed, away });
    }
    if ("things" in now) dreams?.place(now.things);
    else serve(glasses, people, now);
  };

  /** Cuts to a shot of a scene; the first one of a scene takes the picture from the street. */
  const cutTo = (of: "ending" | "dream", play: Play): void => {
    if (scene && scene.of !== of) endScene();
    if (!scene) {
      for (const who of CAST) people[who]!.withdraw();
      fall = 0;
      fade = still ? 0 : 1;
      input.setActive(false);
      prompt.hidden = true;
      element.dataset.scene = of;
      element.hidden = false;
    }
    scene = { of, play, time: 0, now: staged(play, 0) };
    // Nobody turns their head from where it was in another shot.
    for (const tread of treading) {
      const acting = scene.now.cast[tread.who];
      if (!acting) continue;
      Object.assign(actors[tread.who], lookAt(acting, eyesOfPlayer(tread.who)));
      tread.stride = acting.stride;
    }
    start();
  };

  /** The street gets its picture back. */
  const endScene = (): void => {
    if (!scene) return;
    scene = null;
    for (const glass of glasses) glass.put(null);
    dreams?.close();
    view.awake(1);
    for (const who of CAST) people[who]!.setVisible(true);
    delete element.dataset.scene;
  };

  const inPicture = ({ x, z }: { x: number; z: number }): boolean => Math.hypot(shot.eye[0] - x, shot.eye[2] - z) > IN_THE_WAY;
  const eyesOf = (walker: Walker): number => {
    const { eyes, seatedEyes } = STROLLS[walker.id];
    return (isSeated(walker) && seatedEyes) || eyes;
  };

  const showWalker = (walker: Walker, dt: number): void => {
    const { id, x, z, heading, speed } = walker;
    const eyesOn = walker.heed > 0.3 ? { x: motion.x, z: motion.z, nod: nodTo(Math.hypot(motion.x - x, motion.z - z), eyesOf(walker) - EYES) } : null;
    const face = act(id, walker, eyesOn, dt, idleLook(walker, clock));
    const trail = Math.min(0.06, speed * 0.028);
    // What a healing changed is shown without anybody passing before it.
    people[id]!.setVisible(!witness && inPicture(walker));
    people[id]!.show(
      { x, y: walker.y, z, heading, scale: STROLLS[id].scale },
      {
        time: clock + CAST.indexOf(id) * 3.1, speed, stride: walker.stride, rest: walker.rest, talking: actors[id].talking,
        look: { yaw: actors[id].yaw, nod: actors[id].nod }, leaving: { rest: walker.leaving, done: walker.done }, heed: walker.heed,
      },
      face, { x: -Math.sin(heading) * trail, z: -Math.cos(heading) * trail },
    );
  };

  /** Everybody else gets on with the night, and is heard doing so. */
  const passTime = (dt: number): void => {
    const talk = focus ? { x: (motion.x + meeting!.x) / 2, z: (motion.z + meeting!.z) / 2 } : null;
    const before = strolls.walkers.map(({ stride: at }) => at);
    strolls.advance({ hero: motion, solids, called: isPatient(focus) ? null : focus, talk, still }, dt);
    for (const [i, { walker, footstep: foot }] of passing.entries()) {
      const landed = foot(before[i]!, walker.stride, walker.speed, walker);
      const away = landed && overheard(motion, walker.x, walker.z);
      if (landed && away) onStep?.({ ...landed, away });
    }
  };

  /** The banisher's head on the screen, hat included; null while he is not in the picture. */
  const headOnScreen = (density: number): Head | null => {
    if (!inPicture(motion)) return null;
    const { x, y, z } = motion;
    const [dx, dz] = [shot.at[0] - shot.eye[0], shot.at[2] - shot.eye[2]];
    const far = Math.hypot(dx, dz) || 1;
    const top = view.project([x, y + HAT.top, z]);
    const brim = view.project([x - (dz / far) * HAT.half, y + HAT.top, z + (dx / far) * HAT.half]);
    return top.ahead ? { x: top.x / density, top: top.y / density, half: Math.abs(brim.x - top.x) / density } : null;
  };

  const showMarkers = (dt: number): void => {
    const [w, h] = [element.clientWidth, element.clientHeight];
    const density = canvas.width / (w || 1) || 1;
    // Between two dots of the screen the letters blur, and the pieces of the paint come apart.
    const dots = window.devicePixelRatio || 1;
    const onDot = (at: number): number => Math.round(at * dots) / dots;
    const seen = (id: PatientId): Seen | null => {
      if (focus || near === id) return null;
      const spot = spots[id];
      const { x, y, ahead } = view.project([spot.x, groundY(spot.x, spot.z) + spot.headY + 0.55, spot.z]);
      return { x: x / density, y: y / density, ahead };
    };
    const places = placeMarks(still ? 9 : dt, { w, h }, headOnScreen(density), { mariam: seen("mariam"), kamal: seen("kamal") });
    for (const id of PATIENT_IDS) {
      const { box, far } = marks[id];
      const place = places[id];
      box.hidden = !place;
      if (!place) continue;
      box.dataset.edge = place.edge;
      box.style.transform = `translate(${onDot(place.x)}px, ${onDot(place.y)}px)`;
      far.textContent = `${Math.round(Math.hypot(spots[id].x - motion.x, spots[id].z - motion.z))} m`;
    }
  };

  const showPrompt = (): void => {
    const now = focus ? null : nearestPerson(motion, strolls.walkers.filter((walker) => inView(walker, motion)));
    if (now !== near) {
      near = now;
      element.dataset.near = near ?? "";
      if (near) prompt.lastElementChild!.textContent = `Talk to ${nameOf(near)}`;
    }
    prompt.hidden = !near || Boolean(focus);
  };

  const countFrame = (ms: number): void => {
    element.dataset.frames = String(++frames);
    // Slower graphics cards get fewer pixels rather than fewer frames.
    if (!document.hidden && ms < 400 && pace.frame(ms, lines > LEAST_LINES)) fit();
  };

  const tick = (now: number): void => {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    const ms = last ? now - last : 16;
    last = now;
    const dt = Math.min(0.1, ms / 1000);
    clock += dt;
    if (scene) {
      fade = ease(fade, 0, 0.3, dt);
      playScene(dt);
      paint();
      if (frames === 0) extra.dispose();
      countFrame(ms);
      return;
    }
    const before = motion.walked;
    const controls = input.read(dt);
    if (!focus) advance(motion, controls, dt, obstacles);
    passTime(dt);
    const step = motion.walked - before;
    const done = String(!showHint(step, dt, !focus));
    if (hint.dataset.done !== done) hint.dataset.done = done;
    const was = stride;
    stride = (stride + step / strideLength(motion.speed)) % 1;
    const landed = footstep(was, stride, motion.speed, motion);
    if (landed) onStep?.(landed);
    if (clock >= listenAt) {
      listenAt = clock + LISTEN_EVERY;
      onHear?.(townMix(motion));
      const met = approach(motion);
      if (met && !focus) onApproach?.(met, sideOf(motion, PATIENT_SPOTS[met].x, PATIENT_SPOTS[met].z));
    }
    fade = ease(fade, 0, 0.22, dt);
    settling.advance(dt);
    moveCamera(dt);
    if (falling) {
      fall = Math.min(1, fall + dt / FALL_SECONDS);
      fade = Math.max(0, fall * 1.7 - 0.7) ** 1.4;
      // The camera leans in as the eyes close.
      const lean = fall * fall * 0.4;
      shot = { ...shot, eye: shot.eye.map((v, i) => v + (shot.at[i]! - v) * lean) as [number, number, number] };
    } else if (fall > 0) {
      fall = Math.max(0, fall - dt / WAKE_SECONDS);
    }
    showPeople(dt);
    paint();
    if (frames === 0) extra.dispose();
    if (falling && fall === 1) {
      falling();
      falling = null;
    }
    showPrompt();
    showMarkers(dt);
    countFrame(ms);
  };

  const start = (): void => {
    if (running) return;
    running = true;
    last = 0;
    pace.rest();
    fit();
    frame = requestAnimationFrame(tick);
  };

  const stage: TownStage = {
    resume(next, options) {
      endScene();
      state = next;
      // Nobody waits for him there any more, but the player can still find the way.
      for (const id of PATIENT_IDS) marks[id].box.dataset.rest = String(next.patients[id] === "healed");
      witness = false;
      focus = null;
      meeting = null;
      facing = null;
      speaker = null;
      cameraFrom = null;
      settling.reset(next, options?.hold ? options.beside : null);
      if (options?.beside) {
        const spot = PATIENT_SPOTS[options.beside];
        placeHero(spot.stand.x, spot.stand.z, Math.atan2(spot.x - spot.stand.x, spot.z - spot.stand.z));
      }
      fade = still ? 0 : 1;
      if (still) fall = 0;
      element.hidden = false;
      listenAt = 0;
      input.setActive(true);
      start();
      element.dataset.ready = "true";
    },
    playEnding(line) {
      while (glasses.length < GLASSES) glasses.push(view.prop(teaGlass()));
      if (scene?.of !== "ending") {
        focus = null;
        speaker = null;
      }
      cutTo("ending", (time, tall) => stageEnding(line, time, tall));
      element.dataset.ready = "true";
    },
    playDream(patient, line) {
      if (line === null) {
        if (scene?.of !== "dream") return;
        endScene();
        cameraFrom = null;
        fade = still ? 0 : 1;
        return;
      }
      if (!running) return;
      dreams ??= createDreamSet(view);
      dreams.open(patient);
      cutTo("dream", (time, tall) => stageDream(patient, line, time, tall));
    },
    settle(patient) {
      settling.settle(patient, still || !running);
    },
    fallAsleep() {
      if (still || !running) return Promise.resolve();
      input.setActive(false);
      if (focus) {
        facing = "banisher";
        witness = false;
        cameraFrom = null;
      }
      return new Promise<void>((resolve) => (falling = resolve));
    },
    suspend() {
      running = false;
      falling?.();
      falling = null;
      cancelAnimationFrame(frame);
      endScene();
      settling.finish();
      input.setActive(false);
      element.hidden = true;
      element.dataset.ready = "false";
    },
    focus(who) {
      if (who === focus) return;
      if (!still) cameraFrom = shot;
      cameraTime = 0;
      focus = who;
      facing = who;
      witness = false;
      speaker = null;
      input.setActive(!who);
      element.dataset.focus = who ?? "";
      const walker = walkerOf(who);
      if (walker) {
        const { heading } = walker;
        const seated = isSeated(walker);
        meeting = meetInStreet({ ...settlesAt(walker), headY: eyesOf(walker), busy: STROLLS[walker.id].busy, ...(seated && { faces: heading }) }, motion, solids);
      } else meeting = isPatient(who) ? meetingWith(who, spots[who]) : null;
      if (!meeting) return;
      const { stand } = meeting;
      placeHero(stand.x, stand.z, Math.atan2(meeting.x - stand.x, meeting.z - stand.z));
    },
    speak(who) {
      speaker = who;
      if (who && focus && (who !== facing || witness)) {
        facing = who;
        witness = false;
        // Cut between faces, as a film would; only the first move glides.
        cameraFrom = null;
      }
    },
    dispose() {
      disposed = true;
      stage.suspend();
      watcher?.disconnect();
      input.dispose();
      for (const figure of Object.values(people)) figure.dispose();
      view.dispose();
      element.remove();
    },
  };
  return stage;
};
