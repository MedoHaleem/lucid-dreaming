/**
 * The slow ambient current under the stage. Golden brushstroke dashes orbit
 * four warm perimeter eddies; a much sparser, cooler drift crosses the indigo
 * valley in the middle. The simulation is DOM-free so it can be tested, while
 * mountFlowField owns the canvas and pointer smoothing.
 */

import type { LocationId } from "../game/types";
import { GOLDEN_HALO_CORNERS, resolveSkyProfile, type SkyProfile } from "./particles-config";

export type StageLean = "neutral" | "bright" | "dark";
export type StageAtmo = "none" | "bright" | "dark" | "uncertain" | "hell" | "heaven";

export interface FlowSample {
  vx: number;
  vy: number;
  /** -1 is a deep indigo valley, +1 is a warm gold swirl. */
  warmth: number;
}

export interface FlowParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  /** Stable per-particle random choice for palette and stroke shape. */
  tone: number;
  gold: boolean;
  warm: number;
}

interface Vortex {
  x: number;
  y: number;
  radius: number;
  invR2: number;
  turn: number;
  warmth: number;
  pull: number;
}

export interface FlowFieldOptions {
  count?: number;
  goldRatio?: number;
  rng?: () => number;
}

export interface AmbientField {
  resize(width: number, height: number): void;
  setMood(lean: StageLean, atmo?: StageAtmo, locationId?: string | null): void;
  destroy(): void;
}

const TAU = Math.PI * 2;

function makeVortex(
  x: number,
  y: number,
  radius: number,
  turn: number,
  warmth: number,
  pull: number,
): Vortex {
  return { x, y, radius, invR2: 1 / (radius * radius), turn, warmth, pull };
}

/** The four golden eddies live on the perimeter, leaving a calm central hole. */
export const GOLDEN_VORTICES: readonly Vortex[] = [
  makeVortex(0.13, 0.11, 0.29, 1.38, 1.08, 0.13),
  makeVortex(0.87, 0.11, 0.27, -1.24, 0.98, 0.11),
  makeVortex(0.9, 0.8, 0.31, 1.28, 1.06, 0.13),
  makeVortex(0.08, 0.88, 0.27, -1.1, 0.82, 0.11),
];

const VALLEY_VORTICES: readonly Vortex[] = [
  makeVortex(0.52, 0.44, 0.64, 0.34, -0.78, 0),
  makeVortex(0.62, 0.72, 0.22, -0.62, 0.36, 0.04),
  makeVortex(0.36, 0.68, 0.25, 0.58, -0.34, 0.04),
];

const ALL_VORTICES: readonly Vortex[] = [...GOLDEN_VORTICES, ...VALLEY_VORTICES];

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * How far a normalized point sits outside the calm Dream Scene clearing.
 * 0 inside the clearing, 1 out near the painted perimeter.
 */
export function perimeterFactor(x: number, y: number): number {
  const dx = (x - 0.5) / 0.36;
  const dy = (y - 0.45) / 0.38;
  const distance = Math.sqrt(dx * dx + dy * dy);
  return smoothstep(0.42, 1.16, distance);
}

/** Curl-like field: tangential eddies around the perimeter, slow valley in the middle. */
export function sampleFlow(x: number, y: number, time = 0): FlowSample {
  let vx = 0;
  let vy = 0;
  let warmth = -0.34;
  const perimeter = perimeterFactor(x, y);
  warmth -= (1 - perimeter) * 0.28;

  for (const vortex of ALL_VORTICES) {
    const dx = x - vortex.x;
    const dy = y - vortex.y;
    const distSq = dx * dx + dy * dy;
    const distance = Math.sqrt(distSq) + 0.0001;
    const falloff = Math.exp(-(distance * distance) * vortex.invR2);
    vx += (-dy / distance) * vortex.turn * falloff - (dx / distance) * vortex.pull * falloff;
    vy += (dx / distance) * vortex.turn * falloff - (dy / distance) * vortex.pull * falloff;
    // The broad cool centre must not extinguish the golden perimeter eddies;
    // its warmth term is strongest inside the clearing.
    const valleyWeight = vortex.warmth < 0 ? 0.08 + 0.92 * (1 - perimeter) : 1;
    warmth += vortex.warmth * falloff * valleyWeight;
  }

  // A faint atmospheric meander keeps the outer currents from looking circular.
  vx += Math.sin(y * 11 + time * 0.17) * 0.14 * perimeter;
  vy += Math.cos(x * 8 - time * 0.13) * 0.1 * perimeter;

  const speed = Math.sqrt(vx * vx + vy * vy);
  const limit = 1.4;
  if (speed > limit) {
    vx *= limit / speed;
    vy *= limit / speed;
  }
  // The active lane stays calm: only 24% of the outer current moves through it.
  const calm = 0.24 + 0.76 * perimeter;
  return { vx: vx * calm, vy: vy * calm, warmth: clamp(warmth, -1, 1) };
}

function spawnPoint(
  rng: () => number,
  gold: boolean,
): { x: number; y: number } {
  let best = { x: 0.5, y: 0.5 };
  let bestScore = gold ? -2 : 2;
  for (let attempt = 0; attempt < 7; attempt++) {
    let x: number;
    let y: number;
    if (gold) {
      const vortex = GOLDEN_VORTICES[Math.floor(rng() * GOLDEN_VORTICES.length)]!;
      const angle = rng() * TAU;
      // Slightly centre-weighted inside the eddy, so the golden clusters read.
      const radius = vortex.radius * (0.12 + 0.82 * Math.pow(rng(), 0.82));
      x = clamp(vortex.x + Math.cos(angle) * radius, 0.03, 0.97);
      y = clamp(vortex.y + Math.sin(angle) * radius, 0.03, 0.97);
    } else {
      x = 0.08 + rng() * 0.84;
      y = 0.1 + rng() * 0.8;
    }
    const warmth = sampleFlow(x, y).warmth;
    if ((gold && warmth > 0.12) || (!gold && warmth < 0.06)) return { x, y };
    if ((gold && warmth > bestScore) || (!gold && warmth < bestScore)) {
      best = { x, y };
      bestScore = warmth;
    }
  }
  return best;
}

/** A DOM-free particle population whose golden members outnumber the cool drift. */
export class FlowFieldModel {
  readonly particles: FlowParticle[] = [];
  private readonly rng: () => number;
  private readonly count: number;
  private readonly goldCount: number;

  constructor(options: FlowFieldOptions = {}) {
    this.rng = options.rng ?? Math.random;
    this.count = Math.max(4, Math.round(options.count ?? 58));
    this.goldCount = Math.round(this.count * (options.goldRatio ?? 0.74));
    for (let index = 0; index < this.count; index++) {
      this.particles.push(this.spawn(index < this.goldCount, true));
    }
  }

  get goldenCount(): number {
    return this.goldCount;
  }

  /** Advance every stroke along the field. dt is clamped so tab sleeps stay gentle. */
  step(dt: number, time: number, profile: SkyProfile = "night"): void {
    const delta = clamp(dt, 0, 0.05);
    for (let index = 0; index < this.particles.length; index++) {
      const particle = this.particles[index]!;
      const flow = sampleFlow(particle.x, particle.y, time);
      let vx = flow.vx;
      let vy = flow.vy;
      let speedScale = 1;
      if (profile === "ember") {
        // Hell rises upward with livelier ember turbulence.
        vx = flow.vx * 0.72 + Math.sin(particle.y * 14 + time * 1.9 + particle.tone * TAU) * 0.32;
        vy = flow.vy * 0.45 - (0.95 + particle.tone * 0.65);
        speedScale = 1.45;
      } else if (profile === "mist") {
        // Uncertain Dormitory drifts slowly across the clearing as pale mist.
        vx = flow.vx * 0.35 + 0.48 + particle.tone * 0.24;
        vy = flow.vy * 0.32 + Math.sin(time * 0.4 + particle.tone * TAU) * 0.08;
        speedScale = 0.68;
      }
      particle.vx = vx;
      particle.vy = vy;
      const speed =
        (particle.gold ? 0.019 : 0.0085) *
        speedScale *
        (0.32 + 0.68 * perimeterFactor(particle.x, particle.y));
      particle.x += vx * speed * delta;
      particle.y += vy * speed * delta;
      particle.age += delta;
      particle.warm += (flow.warmth - particle.warm) * Math.min(1, delta * 1.2);
      if (
        particle.age >= particle.life ||
        particle.x < -0.02 ||
        particle.x > 1.02 ||
        particle.y < -0.02 ||
        particle.y > 1.02
      ) {
        const next = this.spawn(particle.gold, false);
        if (profile === "ember" && particle.y < -0.02) {
          next.y = 0.86 + this.rng() * 0.14;
        } else if (profile === "mist" && particle.x > 1.02) {
          next.x = 0.01 + this.rng() * 0.08;
        }
        this.particles[index] = next;
      }
    }
  }

  private spawn(gold: boolean, initial: boolean): FlowParticle {
    const rng = this.rng;
    const { x, y } = spawnPoint(rng, gold);
    const life = gold ? 7.5 + rng() * 10 : 8 + rng() * 9;
    const flow = sampleFlow(x, y);
    return {
      x,
      y,
      vx: flow.vx,
      vy: flow.vy,
      age: initial ? rng() * life * 0.82 : 0,
      life,
      size: gold ? 1 + rng() * 1.85 : 0.65 + rng() * 1.05,
      tone: rng(),
      gold,
      warm: flow.warmth,
    };
  }
}

type Rgb = readonly [number, number, number];

const GOLD_DEFAULT_CSS: readonly string[] = (
  [
    [255, 211, 106],
    [247, 190, 94],
    [255, 232, 172],
    [223, 166, 84],
  ] as readonly Rgb[]
).map(([r, g, b]) => `rgb(${r},${g},${b})`);
const COOL_DEFAULT_CSS: readonly string[] = (
  [
    [96, 122, 198],
    [75, 102, 176],
    [130, 124, 204],
    [68, 92, 160],
  ] as readonly Rgb[]
).map(([r, g, b]) => `rgb(${r},${g},${b})`);
const GOLD_HALO_CSS: readonly string[] = (
  [
    [255, 211, 106],
    [255, 242, 214],
    [231, 189, 104],
    [255, 224, 142],
  ] as readonly Rgb[]
).map(([r, g, b]) => `rgb(${r},${g},${b})`);
const COOL_HALO_CSS: readonly string[] = (
  [
    [79, 120, 196],
    [44, 80, 150],
    [110, 149, 216],
  ] as readonly Rgb[]
).map(([r, g, b]) => `rgb(${r},${g},${b})`);
const GOLD_EMBER_CSS: readonly string[] = (
  [
    [255, 90, 60],
    [255, 140, 66],
    [255, 211, 106],
    [201, 64, 88],
  ] as readonly Rgb[]
).map(([r, g, b]) => `rgb(${r},${g},${b})`);
const COOL_EMBER_CSS: readonly string[] = (
  [
    [125, 43, 72],
    [158, 68, 102],
    [176, 86, 114],
  ] as readonly Rgb[]
).map(([r, g, b]) => `rgb(${r},${g},${b})`);
const GOLD_MIST_CSS: readonly string[] = (
  [
    [217, 211, 230],
    [184, 177, 210],
    [235, 230, 247],
    [159, 177, 220],
  ] as readonly Rgb[]
).map(([r, g, b]) => `rgb(${r},${g},${b})`);
const COOL_MIST_CSS: readonly string[] = (
  [
    [184, 177, 210],
    [159, 177, 220],
    [201, 196, 224],
  ] as readonly Rgb[]
).map(([r, g, b]) => `rgb(${r},${g},${b})`);

interface Mood {
  lean: StageLean;
  atmo: StageAtmo;
  locationId: string | null;
  profile: SkyProfile;
  gold: readonly string[];
  cool: readonly string[];
  goldShare: number;
  glow: number;
}

interface PointerState {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  strength: number;
  targetStrength: number;
}

function drawHaloRings(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  glow: number,
): void {
  for (let i = 0; i < GOLDEN_HALO_CORNERS.length; i++) {
    const corner = GOLDEN_HALO_CORNERS[i]!;
    const phase = ((time + corner.phaseOffset) % corner.periodSec) / corner.periodSec;
    const radius = corner.minRadius + (corner.maxRadius - corner.minRadius) * phase;
    const fade = Math.sin(phase * Math.PI);
    const alpha = Math.min(0.42, (0.04 + 0.34 * fade) * glow);
    if (alpha <= 0.01) continue;
    const cx = corner.x * width;
    const cy = corner.y * height;
    const color = corner.colors[i % corner.colors.length]!;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.3;
    ctx.globalAlpha = alpha;
    ctx.stroke();
  }
}

function draw(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  model: FlowFieldModel,
  pointer: PointerState,
  mood: Mood,
  time: number,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const isEmber = mood.profile === "ember";
  const isMist = mood.profile === "mist";

  for (const particle of model.particles) {
    if (particle.gold && particle.tone > mood.goldShare) continue;
    const speed = Math.sqrt(particle.vx * particle.vx + particle.vy * particle.vy) || 1;
    const tx = particle.vx / speed;
    const ty = particle.vy / speed;
    const x = particle.x * width;
    const y = particle.y * height;

    let near = 0;
    if (pointer.strength > 0.01) {
      const dx = (particle.x - pointer.x) * width;
      const dy = (particle.y - pointer.y) * height;
      near = Math.exp(-(dx * dx + dy * dy) / (2 * 105 * 105)) * pointer.strength;
    }

    const baseLength = (particle.gold ? 5.2 : 3.2) + particle.size * 4.8 + near * 4.5;
    const length = isMist ? baseLength * 1.45 : isEmber ? baseLength * 0.92 : baseLength;
    const baseAlpha = particle.gold ? 0.15 + particle.size * 0.07 : 0.078 + particle.size * 0.04;
    const breath = 0.78 + 0.22 * Math.sin(particle.age * (isEmber ? 1.65 : 0.72) + particle.tone * TAU);
    let alpha = baseAlpha * breath * mood.glow;
    alpha *= 0.78 + 0.28 * Math.max(0, particle.warm + 0.1);
    alpha *= 1 + near * 0.95;
    if (isMist) alpha = Math.min(0.26, alpha * 0.65);
    else alpha = Math.min(0.66, alpha);

    const palette = particle.gold ? mood.gold : mood.cool;
    const color = palette[Math.floor(particle.tone * palette.length) % palette.length]!;
    const bend = isMist ? (particle.tone - 0.5) * length * 0.45 : (particle.tone - 0.5) * length * 1.15;
    const x1 = x - tx * length * 0.58;
    const y1 = y - ty * length * 0.58;
    const x2 = x + tx * length * 0.42;
    const y2 = y + ty * length * 0.42;
    const cx = (x1 + x2) / 2 - ty * bend;
    const cy = (y1 + y2) / 2 + tx * bend;

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth =
      particle.size * (isMist ? 2.1 : particle.gold ? 1.05 : 0.78) * (1 + near * 0.35);
    ctx.stroke();

    // Leading ember spark or Starry Night impasto tip.
    if (isEmber ? particle.tone > 0.58 : particle.tone > 0.84) {
      ctx.beginPath();
      ctx.arc(x2, y2, particle.size * (isEmber ? 0.66 : 0.54) * (1 + near * 0.4), 0, TAU);
      ctx.fillStyle = color;
      ctx.globalAlpha = Math.min(0.76, alpha * (isEmber ? 1.35 : 1.22));
      ctx.fill();
    }
    // Broken-off impasto dashes trail some gold strokes.
    if (!isMist && particle.gold && particle.tone < 0.3) {
      ctx.beginPath();
      ctx.arc(x1 - tx * 5.5, y1 - ty * 5.5, particle.size * 0.36, 0, TAU);
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha * 0.72;
      ctx.fill();
    }
  }

  if (mood.profile === "halo") {
    drawHaloRings(ctx, width, height, time, mood.glow);
  }

  ctx.restore();
}

const NOOP_AMBIENT: AmbientField = {
  resize() {},
  setMood() {},
  destroy() {},
};

/** Ambient-only PRNG: visuals stay repeatable and never consume game/test entropy. */
function ambientRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Canvas ambient field. Returns a no-op controller when Canvas 2D is absent
 * (for example in the happy-dom unit tests) or when motion is reduced.
 */
export function mountFlowField(stage: HTMLElement, canvas: HTMLCanvasElement): AmbientField {
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    ctx = null;
  }
  if (!ctx) return NOOP_AMBIENT;
  const drawing = ctx;
  const motionQuery =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
  let reduceMotion = motionQuery?.matches ?? false;

  const model = new FlowFieldModel({ count: 66, goldRatio: 0.74, rng: ambientRandom(0x51a7e11) });
  const pointer: PointerState = { x: 0.5, y: 0.5, targetX: 0.5, targetY: 0.5, strength: 0, targetStrength: 0 };
  const FRAME_INTERVAL_MS = 34;
  // With no pointer over the board the drift ticks on the same document-timeline
  // grid as the paced CSS pulses (ambient-pacer.layer.ts), so both share frames.
  const REST_GRID_MS = 50;
  const mood: Mood = {
    lean: "neutral",
    atmo: "none",
    locationId: null,
    profile: "night",
    gold: GOLD_DEFAULT_CSS,
    cool: COOL_DEFAULT_CSS,
    goldShare: 1,
    glow: 1,
  };
  let width = 0;
  let height = 0;
  let timer = 0;
  let raf = 0;
  let pointerRaf = 0;
  let last = 0;
  let time = 0;
  let destroyed = false;
  let stageRect: DOMRect | null = null;
  let pointerDirty = false;
  const pointerAura = stage.querySelector<HTMLElement>(".pointer-aura");

  const applyMood = (): void => {
    mood.profile = resolveSkyProfile({
      atmo: mood.atmo,
      locationId: mood.locationId as LocationId | null,
    });
    if (mood.profile === "ember") {
      mood.gold = GOLD_EMBER_CSS;
      mood.cool = COOL_EMBER_CSS;
    } else if (mood.profile === "halo") {
      mood.gold = GOLD_HALO_CSS;
      mood.cool = COOL_HALO_CSS;
    } else if (mood.profile === "mist") {
      mood.gold = GOLD_MIST_CSS;
      mood.cool = COOL_MIST_CSS;
    } else {
      mood.gold = GOLD_DEFAULT_CSS;
      mood.cool = COOL_DEFAULT_CSS;
    }
    mood.goldShare = mood.lean === "dark" ? 0.74 : mood.lean === "bright" ? 1 : 0.9;
    mood.glow = mood.lean === "bright" ? 1.12 : mood.lean === "dark" ? 0.86 : 1;
    if (mood.profile === "ember") mood.glow *= 0.96;
    if (mood.profile === "halo") mood.glow *= 1.08;
  };
  applyMood();

  const paint = (): void => {
    if (width < 1 || height < 1) return;
    draw(drawing, width, height, model, pointer, mood, time);
  };

  const syncPointerAura = (): void => {
    if (!pointerAura) return;
    pointerAura.style.setProperty("--pointer-px", `${(pointer.targetX * width).toFixed(1)}px`);
    pointerAura.style.setProperty("--pointer-py", `${(pointer.targetY * height).toFixed(1)}px`);
  };

  const cancelScheduled = (): void => {
    if (timer) {
      window.clearTimeout(timer);
      timer = 0;
    }
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    if (pointerRaf) {
      cancelAnimationFrame(pointerRaf);
      pointerRaf = 0;
    }
  };

  const nextTickDelay = (): number => {
    if (pointer.targetStrength > 0 || pointer.strength > 0.02) return FRAME_INTERVAL_MS;
    return REST_GRID_MS - (performance.now() % REST_GRID_MS);
  };

  const scheduleNextTick = (): void => {
    if (destroyed || reduceMotion || document.hidden || width < 1 || height < 1) return;
    if (timer || raf) return;
    timer = window.setTimeout(() => {
      timer = 0;
      if (destroyed || reduceMotion || document.hidden) return;
      raf = requestAnimationFrame(frame);
    }, nextTickDelay());
  };

  const frame = (now: number): void => {
    raf = 0;
    if (destroyed || reduceMotion || document.hidden) return;
    if (pointerDirty) {
      pointerDirty = false;
      syncPointerAura();
    }
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    time += dt;
    model.step(dt, time, mood.profile);
    const ease = Math.min(1, dt * 6);
    pointer.strength += (pointer.targetStrength - pointer.strength) * ease;
    pointer.x += (pointer.targetX - pointer.x) * Math.min(1, dt * 8);
    pointer.y += (pointer.targetY - pointer.y) * Math.min(1, dt * 8);
    paint();
    scheduleNextTick();
  };

  const invalidateRect = (): void => {
    stageRect = null;
  };

  const onPointerEnter = (): void => {
    if (reduceMotion) return;
    stageRect = stage.getBoundingClientRect();
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (reduceMotion) return;
    const rect = stageRect ?? (stageRect = stage.getBoundingClientRect());
    if (rect.width <= 0 || rect.height <= 0) return;
    pointer.targetX = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    pointer.targetY = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    if (pointer.strength < 0.02) {
      pointer.x = pointer.targetX;
      pointer.y = pointer.targetY;
    }
    const target = event.target;
    const overReadyCard =
      target instanceof Element && target.closest('.card[data-lift="true"]') !== null;
    pointer.targetStrength = overReadyCard ? 0.95 : 0.42;
    pointerDirty = true;
    if (!raf && !pointerRaf && !document.hidden) {
      pointerRaf = requestAnimationFrame(() => {
        pointerRaf = 0;
        if (destroyed || reduceMotion || document.hidden) return;
        if (pointerDirty) {
          pointerDirty = false;
          syncPointerAura();
        }
      });
    }
    stage.classList.add("is-pointing");
  };

  const onPointerLeave = (): void => {
    stageRect = null;
    pointer.targetStrength = 0;
    stage.classList.remove("is-pointing");
  };

  const onVisibility = (): void => {
    if (document.hidden) {
      cancelScheduled();
      return;
    }
    if (!reduceMotion && !destroyed && width > 0 && height > 0 && !timer && !raf) {
      last = performance.now();
      scheduleNextTick();
    }
  };

  // Respect a live OS/browser reduced-motion toggle without requiring a board
  // remount: stop the timer/rAF loop and paint one static frame, or resume gently.
  const onMotionPreference = (event: MediaQueryListEvent): void => {
    if (destroyed) return;
    reduceMotion = event.matches;
    if (reduceMotion) {
      cancelScheduled();
      pointer.targetStrength = 0;
      stage.classList.remove("is-pointing");
      time = 8;
      paint();
      return;
    }
    if (!timer && !raf && width > 0 && height > 0 && !document.hidden) {
      last = performance.now();
      scheduleNextTick();
    }
  };
  motionQuery?.addEventListener?.("change", onMotionPreference);

  stage.addEventListener("pointerenter", onPointerEnter, { passive: true });
  stage.addEventListener("pointermove", onPointerMove, { passive: true });
  stage.addEventListener("pointerleave", onPointerLeave, { passive: true });
  window.addEventListener("scroll", invalidateRect, { passive: true });
  document.addEventListener("visibilitychange", onVisibility);

  const ambient: AmbientField = {
    resize(nextWidth: number, nextHeight: number): void {
      if (destroyed || nextWidth < 1 || nextHeight < 1) return;
      stageRect = null;
      const dpr = 1;
      if (
        nextWidth === width &&
        nextHeight === height &&
        (timer !== 0 || raf !== 0 || reduceMotion)
      ) {
        return;
      }
      width = nextWidth;
      height = nextHeight;
      const pixelWidth = Math.round(width * dpr);
      const pixelHeight = Math.round(height * dpr);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      drawing.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (reduceMotion) {
        time = 8;
        // Seed a sparse static composition, then stop: no ambient motion.
        paint();
        return;
      }
      paint();
      if (stage.classList.contains("is-pointing")) syncPointerAura();
      if (!timer && !raf && !destroyed && !document.hidden) {
        last = performance.now();
        scheduleNextTick();
      }
    },
    setMood(lean: StageLean, atmo: StageAtmo = "none", locationId: string | null = null): void {
      mood.lean = lean;
      mood.atmo = atmo;
      mood.locationId = locationId;
      applyMood();
      if (reduceMotion && width > 0 && height > 0) paint();
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      cancelScheduled();
      stage.removeEventListener("pointerenter", onPointerEnter);
      stage.removeEventListener("pointermove", onPointerMove);
      stage.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("scroll", invalidateRect);
      document.removeEventListener("visibilitychange", onVisibility);
      motionQuery?.removeEventListener?.("change", onMotionPreference);
      stageRect = null;
      stage.classList.remove("is-pointing");
      pointerAura?.style.removeProperty("--pointer-px");
      pointerAura?.style.removeProperty("--pointer-py");
    },
  };
  return ambient;
}
