import { PATIENT_IDS, PATIENT_STORIES, type PatientId } from "../../../game/campaign/story";
import { prefersReducedMotion } from "../../dom";
import type { TownStage, TownStageFactory, TownState } from "../town-stage";
import { createInput } from "./controls";
import { createApproach, createFootsteps, sideOf, townMix } from "./hearing";
import { createHint } from "./hint";
import { groundY, PATIENT_SPOTS, type PatientSpot, solidsWith, spareChair, spotOf } from "./layout";
import {
  advance, answerShot, type CameraShot, chinDrop, createMotion, ease, followShot, nearestPatient, nodTo, settledShot, talkShot, turnTo,
} from "./motion";
import { addPerson, type Expression, type PersonFigure, standIn } from "./people-view";
import type { PersonId } from "./people";
import { createPace } from "./pace";
import { type PoseInput, strideLength } from "./pose";
import { createSettling } from "./settling";
import { createView } from "./view";
import "../../../styles/street.css";

/** The town the player walks in: ties the view, the walking and the people together. */

const SHADOW: Record<PersonId, number> = { banisher: 0, mariam: 1, kamal: 2 };
const SCALE: Record<PersonId, number> = { banisher: 1, mariam: 0.93, kamal: 0.98 };
/** How high the banisher's eyes are, in metres. */
const EYES = 1.62;
const MAX_PIXELS = 2_600_000;
const LEAST_LINES = 420;
const CAMERA_MOVE = 0.95;
const FALL_SECONDS = 1.7;
const WAKE_SECONDS = 1.3;
const LISTEN_EVERY = 0.2;

interface Actor {
  yaw: number;
  nod: number;
  talking: number;
  ease: number;
  nextBlink: number;
}

const restOf = (id: PatientId, { seated }: PatientSpot): PoseInput["rest"] => (!seated ? "clasp" : id === "kamal" ? "sit" : "lap");

export const createTownStage: TownStageFactory = async ({ root, onTalk, onLost, onStep, onHear, onApproach }) => {
  const view = await createView();
  if (!view) return null;
  // The graphics card readies the shaders while the processor models the people.
  const extra = standIn(view);
  const ready = view.warmUp(extra.meshes);
  const people = {} as Record<PersonId, PersonFigure>;
  const discard = (): void => {
    for (const figure of Object.values(people)) figure.dispose();
    extra.dispose();
    view.dispose();
  };
  try {
    for (const who of ["banisher", "mariam", "kamal"] as const) people[who] = await addPerson(view, who, SHADOW[who]);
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
  const actors = Object.fromEntries((["banisher", "mariam", "kamal"] as const).map((who, i) =>
    [who, { yaw: 0, nod: 0, talking: 0, ease: 0, nextBlink: 1 + i * 1.3 }])) as Record<PersonId, Actor>;
  let motion = createMotion();
  let state: TownState = { patients: { mariam: "new", kamal: "new" } };
  let near: PatientId | null = null;
  let focus: PatientId | null = null;
  let speaker: PersonId | null = null;
  /** Who the camera favours during a talk; stays on them while they pause. */
  let facing: PersonId | null = null;
  let stride = 0;
  const footstep = createFootsteps();
  const approach = createApproach();
  let listenAt = 0;
  let clock = 0;
  const showHint = createHint();
  /** The camera has stepped back to show what the healing changed. */
  let witness = false;
  let shot: CameraShot = followShot(motion, 1);
  let cameraFrom: CameraShot | null = null;
  let cameraTime = 0;
  let fade = 0;
  /** 0 awake, 1 asleep; waking winds the same picture back. */
  let fall = 0;
  let falling: (() => void) | null = null;
  let running = false;
  let frame = 0;
  let last = 0;
  let frames = 0;
  const pace = createPace();
  let disposed = false;

  const spots: Record<PatientId, PatientSpot> = { ...PATIENT_SPOTS };
  let solids = solidsWith(new Set());
  const settling = createSettling((moved) => {
    for (const id of PATIENT_IDS) {
      spots[id] = spotOf(id, settling.settled.has(id));
      view.arrange(id, settling.settled.has(id));
    }
    solids = solidsWith(settling.settled);
    if (!moved || moved !== focus) return;
    witness = true;
    cameraFrom = null;
  });
  const paint = (): void => {
    const dark = Math.max(fade, settling.dark);
    view.draw(shot, still ? 12 : clock, dark < 0.004 ? 0 : dark, fall, settling.dawn);
  };

  const talkToNearest = (): void => {
    if (near && !focus) onTalk(near);
  };
  const input = createInput(element, canvas, talkToNearest);
  prompt.addEventListener("click", talkToNearest);

  /** Rows of paint really drawn, whatever the size of the screen. */
  let lines = 0;
  const fit = (): void => {
    const width = element.clientWidth || window.innerWidth;
    const height = element.clientHeight || window.innerHeight;
    const dense = Math.min(window.devicePixelRatio || 1, 2);
    const [w, h] = [Math.max(2, Math.round(width * dense)), Math.max(2, Math.round(height * dense))];
    const share = pace.scale * Math.sqrt(Math.min(1, MAX_PIXELS / (w * h)));
    lines = h * share;
    view.resize(w, h, share);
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
    const goal = !focus ? followShot(motion, dt)
      : witness ? settledShot(focus, canvas.width / canvas.height)
      : (facing === "banisher" ? answerShot : talkShot)(focus, spots[focus]);
    if (!cameraFrom) {
      shot = goal;
      return;
    }
    cameraTime += dt;
    const t = Math.min(1, cameraTime / CAMERA_MOVE);
    const k = t * t * (3 - 2 * t);
    const mix = (a: readonly number[], b: readonly number[]): [number, number, number] =>
      [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * k) as [number, number, number];
    shot = { eye: mix(cameraFrom.eye, goal.eye), at: mix(cameraFrom.at, goal.at), fov: cameraFrom.fov + (goal.fov - cameraFrom.fov) * k };
    if (t >= 1) cameraFrom = null;
  };

  const act = (who: PersonId, place: { x: number; z: number; heading: number }, eyesOn: { x: number; z: number; nod?: number } | null, dt: number): Expression => {
    const actor = actors[who];
    let [yaw, nod] = [0, 0];
    if (eyesOn) {
      const turn = turnTo(place.heading, Math.atan2(eyesOn.x - place.x, eyesOn.z - place.z));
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
    actor.talking = ease(actor.talking, speaker === who ? 1 : 0, 0.14, dt);
    actor.ease = ease(actor.ease, who !== "banisher" && state.patients[who] === "healed" ? 1 : 0, 0.4, dt);
    if (clock > actor.nextBlink + 0.16) actor.nextBlink = clock + 1.8 + 2.6 * Math.abs(Math.sin(clock * 12.9 + SHADOW[who]));
    const since = clock - actor.nextBlink;
    const blink = since > 0 && since < 0.16 ? Math.sin((since / 0.16) * Math.PI) : 0;
    const syllable = Math.abs(Math.sin(clock * 11.3) * 0.6 + Math.sin(clock * 17.9) * 0.4);
    return {
      // Only the banisher sleeps: his eyes close as the dream begins and open again on waking.
      blink: who === "banisher" ? Math.max(blink, Math.min(1, fall * 3)) : blink, mouth: actor.talking * syllable, browLift: actor.talking * Math.sin(clock * 1.9) * 0.6, ease: actor.ease,
      gaze: { x: Math.sin(clock * 0.7 + SHADOW[who] * 2) > 0.86 ? 0.5 : 0, y: 0 },
    };
  };

  const showPeople = (dt: number): void => {
    const gap = (id: PatientId): number => Math.hypot(spots[id].x - motion.x, spots[id].z - motion.z);
    const noticed = focus ?? PATIENT_IDS.find((id) => gap(id) < 5) ?? null;
    const heroFace = act("banisher", motion, noticed ? { ...spots[noticed], nod: nodTo(gap(noticed), EYES - spots[noticed].headY) } : null, dt);
    const trail = Math.min(0.09, motion.speed * 0.028);
    people.banisher.setVisible(!witness && Math.hypot(shot.eye[0] - motion.x, shot.eye[2] - motion.z) > 0.8);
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
          time: clock + SHADOW[id] * 3.1, speed: 0, stride: 0, rest: restOf(id, spot), talking: actors[id].talking,
          look: { yaw: actors[id].yaw, nod: actors[id].nod },
        },
        face, { x: 0, z: 0 },
      );
    }
  };

  const showMarkers = (): void => {
    const [w, h] = [element.clientWidth, element.clientHeight];
    const density = canvas.width / (w || 1) || 1;
    for (const id of PATIENT_IDS) {
      const { box, far } = marks[id];
      const spot = spots[id];
      const gap = Math.hypot(spot.x - motion.x, spot.z - motion.z);
      const hidden = Boolean(focus) || near === id;
      box.hidden = hidden;
      if (hidden) continue;
      const at = view.project([spot.x, groundY(spot.x, spot.z) + spot.headY + 0.55, spot.z]);
      let [x, y] = [at.x / density, at.y / density];
      if (!at.ahead) [x, y] = [x < w / 2 ? w : 0, h * 0.5];
      const side = 46;
      const inside = at.ahead && x > side && x < w - side && y > 70 && y < h - 90;
      x = Math.max(side, Math.min(w - side, x));
      y = Math.max(70, Math.min(h - 90, y));
      box.dataset.edge = inside ? "" : x < w / 2 ? "left" : "right";
      box.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      far.textContent = `${Math.round(gap)} m`;
    }
  };

  const showPrompt = (): void => {
    const now = focus ? null : nearestPatient(motion);
    if (now !== near) {
      near = now;
      element.dataset.near = near ?? "";
      if (near) prompt.lastElementChild!.textContent = `Talk to ${PATIENT_STORIES[near].name}`;
    }
    prompt.hidden = !near || Boolean(focus);
  };

  const tick = (now: number): void => {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    const ms = last ? now - last : 16;
    last = now;
    const dt = Math.min(0.1, ms / 1000);
    clock += dt;
    const before = motion.walked;
    const controls = input.read(dt);
    if (!focus) {
      advance(motion, controls, dt, solids);
    }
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
    showMarkers();
    element.dataset.frames = String(++frames);
    // Slower graphics cards get fewer pixels rather than fewer frames.
    if (!document.hidden && ms < 400 && pace.frame(ms, lines > LEAST_LINES)) fit();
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
      state = next;
      // Nobody waits for him there any more, but the player can still find the way.
      for (const id of PATIENT_IDS) marks[id].box.dataset.rest = String(next.patients[id] === "healed");
      witness = false;
      focus = null;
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
      settling.finish();
      input.setActive(false);
      element.hidden = true;
      element.dataset.ready = "false";
    },
    focus(patient) {
      if (patient === focus) return;
      if (!still) cameraFrom = shot;
      cameraTime = 0;
      focus = patient;
      facing = patient;
      witness = false;
      speaker = null;
      input.setActive(!patient);
      element.dataset.focus = patient ?? "";
      if (patient) {
        const spot = PATIENT_SPOTS[patient];
        const heading = Math.atan2(spot.x - spot.stand.x, spot.z - spot.stand.z);
        placeHero(spot.stand.x, spot.stand.z, heading);
      }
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
