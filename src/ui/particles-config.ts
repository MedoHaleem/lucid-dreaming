import type { ISourceOptions } from "@tsparticles/engine";
import { simplexNoisePathName } from "@tsparticles/path-simplex-noise";
import type { EmitterContainer } from "@tsparticles/plugin-emitters";
import type { LocationId } from "../game/types";
import type { StageAtmo, StageLean } from "./flow-field";

export type FearEmitterOptions = Parameters<NonNullable<EmitterContainer["addEmitter"]>>[0];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StageSize {
  w: number;
  h: number;
}

export interface SkyMood {
  lean: StageLean;
  atmo: StageAtmo;
  locationId: LocationId | null;
}

export type SkyProfile = "night" | "halo" | "ember" | "mist";
export type RibbonTone = "bright" | "dark" | "uncertain";

/** A single scheduled particle spawn fed into the tsParticles overlay container. */
export interface OverlayParticleSpec {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  opacity: number;
  lifeSec: number;
  delayMs: number;
  shape: "circle" | "line" | "star";
  trailLength: number;
  decay: number;
  gravity?: number;
  phase?: "peel" | "swirl" | "shatter" | "spark" | "ash" | "flake" | "ring" | "frame";
}

export interface MemoryRibbonPlan {
  samples: OverlayParticleSpec[];
  splash: OverlayParticleSpec[];
  durationMs: number;
}

const TAU = Math.PI * 2;

export function resolveSkyProfile(mood: SkyMood): SkyProfile {
  if (mood.atmo === "hell" || mood.locationId === "hell") return "ember";
  if (mood.atmo === "heaven" || mood.locationId === "heaven" || mood.locationId === "home") {
    return "halo";
  }
  if (mood.atmo === "uncertain" || mood.locationId === "dorm") return "mist";
  return "night";
}

function paintFill(colors: string[]): { fill: { color: { value: string[] }; enable: true } } {
  return { fill: { color: { value: colors }, enable: true } };
}

/**
 * Living night-sky backdrop configuration for the under-board tsParticles canvas.
 * Uses Simplex Noise path movement and painted trails, shifting palette and
 * turbulence to mirror the active Location while staying quiet in the centre.
 */
export function buildSkyOptions(mood: SkyMood): ISourceOptions {
  const profile = resolveSkyProfile(mood);

  if (profile === "ember") {
    return {
      fullScreen: { enable: false },
      detectRetina: true,
      fpsLimit: 36,
      background: { color: { value: "transparent" } },
      particles: {
        number: { value: 38 },
        paint: paintFill(["#ff5a3c", "#ff8c42", "#ffd36a", "#c94058", "#7d2b48"]),
        shape: { type: "circle" },
        size: { value: { min: 1.5, max: 3.8 } },
        opacity: {
          value: { min: 0.18, max: 0.58 },
          animation: { enable: true, speed: 1.4, sync: false },
        },
        effect: {
          type: "trail",
          options: { trail: { fade: true, length: 9, minWidth: 0.9, maxWidth: 3.2 } },
        },
        move: {
          enable: true,
          direction: "top",
          speed: { min: 1.4, max: 3.1 },
          outModes: { default: "out" },
          path: {
            enable: true,
            clamp: false,
            delay: { value: 0 },
            generator: simplexNoisePathName,
            options: {
              columns: 16,
              rows: 10,
              size: 28,
              increment: 0.008,
              factor: { angle: 0.032, length: 0.02 },
            },
          },
        },
      },
    };
  }

  if (profile === "halo") {
    return {
      fullScreen: { enable: false },
      detectRetina: true,
      fpsLimit: 36,
      background: { color: { value: "transparent" } },
      particles: {
        number: { value: 34 },
        paint: paintFill(["#ffd36a", "#fff2d6", "#e7bd68", "#4f78c4", "#2c5096"]),
        shape: { type: "circle" },
        size: { value: { min: 1.8, max: 4.5 } },
        opacity: {
          value: { min: 0.15, max: 0.5 },
          animation: { enable: true, speed: 0.65, sync: false },
        },
        effect: {
          type: "trail",
          options: { trail: { fade: true, length: 11, minWidth: 1, maxWidth: 3.4 } },
        },
        move: {
          enable: true,
          direction: "none",
          speed: { min: 0.35, max: 0.9 },
          outModes: { default: "out" },
          path: {
            enable: true,
            clamp: false,
            delay: { value: 0 },
            generator: simplexNoisePathName,
            options: {
              columns: 16,
              rows: 10,
              size: 32,
              increment: 0.003,
              factor: { angle: 0.018, length: 0.012 },
            },
          },
        },
      },
    };
  }

  if (profile === "mist") {
    return {
      fullScreen: { enable: false },
      detectRetina: true,
      fpsLimit: 36,
      background: { color: { value: "transparent" } },
      particles: {
        number: { value: 28 },
        paint: paintFill(["#d9d3e6", "#b8b1d2", "#9fb1dc", "#ebe6f7"]),
        shape: { type: "circle" },
        size: { value: { min: 3, max: 7.5 } },
        opacity: {
          value: { min: 0.08, max: 0.24 },
          animation: { enable: true, speed: 0.4, sync: false },
        },
        effect: {
          type: "trail",
          options: { trail: { fade: true, length: 9, minWidth: 1.4, maxWidth: 4.5 } },
        },
        move: {
          enable: true,
          direction: "right",
          speed: { min: 0.28, max: 0.72 },
          outModes: { default: "out" },
          path: {
            enable: true,
            clamp: false,
            delay: { value: 0 },
            generator: simplexNoisePathName,
            options: {
              columns: 14,
              rows: 10,
              size: 36,
              increment: 0.0025,
              factor: { angle: 0.014, length: 0.01 },
            },
          },
        },
      },
    };
  }

  // Default Starry Night swirl: Prussian blue, cobalt, ultramarine, and pale ochre.
  const nightColors =
    mood.lean === "bright"
      ? ["#102a49", "#31559c", "#d9b56a", "#e8c67a", "#ffd36a"]
      : mood.lean === "dark"
        ? ["#102a49", "#1c3674", "#31559c", "#4a3578", "#c7984f"]
        : ["#102a49", "#264892", "#31559c", "#d9b56a", "#e4c279"];

  return {
    fullScreen: { enable: false },
    detectRetina: true,
    fpsLimit: 36,
    background: { color: { value: "transparent" } },
    particles: {
      number: { value: 32 },
      paint: paintFill(nightColors),
      shape: { type: "circle" },
      size: { value: { min: 1.5, max: 3.5 } },
      opacity: {
        value: { min: 0.14, max: 0.44 },
        animation: { enable: true, speed: 0.55, sync: false },
      },
      effect: {
        type: "trail",
        options: { trail: { fade: true, length: 10, minWidth: 0.9, maxWidth: 2.8 } },
      },
      move: {
        enable: true,
        direction: "none",
        speed: { min: 0.4, max: 1.05 },
        outModes: { default: "out" },
        path: {
          enable: true,
          clamp: false,
          delay: { value: 0 },
          generator: simplexNoisePathName,
          options: {
            columns: 16,
            rows: 10,
            size: 30,
            increment: 0.0035,
            factor: { angle: 0.02, length: 0.012 },
          },
        },
      },
    },
  };
}

/** Transparent pass-through overlay container; zero idle cost until cues fire. */
export function buildOverlayBaseOptions(): ISourceOptions {
  return {
    fullScreen: { enable: false },
    detectRetina: true,
    fpsLimit: 60,
    background: { color: { value: "transparent" } },
    particles: {
      number: { value: 0 },
      move: { enable: true, outModes: { default: "destroy" } },
    },
  };
}

function samplePerimeterPoint(box: Box, t: number): { x: number; y: number; nx: number; ny: number } {
  const perimeter = 2 * (box.w + box.h);
  const d = ((t % 1) + 1) % 1 * perimeter;
  if (d < box.w) return { x: box.x + d, y: box.y, nx: 0, ny: -1 };
  if (d < box.w + box.h) return { x: box.x + box.w, y: box.y + (d - box.w), nx: 1, ny: 0 };
  if (d < 2 * box.w + box.h) {
    return { x: box.x + box.w - (d - box.w - box.h), y: box.y + box.h, nx: 0, ny: 1 };
  }
  return { x: box.x, y: box.y + box.h - (d - 2 * box.w - box.h), nx: -1, ny: 0 };
}

/**
 * Repainting darkness with "your Imaginary Friend":
 * deep violet flecks peel outward off the card border while warm cadmium-yellow
 * dashes swirl inward right as the card turns bright.
 */
export function buildImagTransmuteBurst(box: Box): OverlayParticleSpec[] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const radius = Math.hypot(box.w, box.h) * 0.44;
  const particles: OverlayParticleSpec[] = [];

  const violetColors = ["#6d4ec2", "#4a3578", "#9d8ad9", "#5c4196"];
  const peelCount = 20;
  for (let i = 0; i < peelCount; i++) {
    const pt = samplePerimeterPoint(box, i / peelCount);
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const speed = 2.6 + (i % 4) * 0.65;
    particles.push({
      x: pt.x,
      y: pt.y,
      vx: ux * speed - uy * 0.7,
      vy: uy * speed + ux * 0.7,
      color: violetColors[i % violetColors.length]!,
      size: 2.8 + (i % 3) * 0.9,
      opacity: 0.92,
      lifeSec: 0.58 + (i % 3) * 0.08,
      delayMs: (i % 5) * 20,
      shape: "circle",
      trailLength: 8,
      decay: 0.035,
      phase: "peel",
    });
  }

  const goldColors = ["#ffd36a", "#ffdf8b", "#fff2d6"];
  const swirlCount = 24;
  for (let i = 0; i < swirlCount; i++) {
    const angle = (TAU * i) / swirlCount;
    const ringR = radius * (0.95 + (i % 3) * 0.12);
    const sx = cx + Math.cos(angle) * ringR;
    const sy = cy + Math.sin(angle) * ringR;
    // Spiral inward: inward radial vector + tangential swirl.
    const inX = -Math.cos(angle);
    const inY = -Math.sin(angle);
    const tanX = -Math.sin(angle);
    const tanY = Math.cos(angle);
    const speed = 3.2 + (i % 3) * 0.55;
    particles.push({
      x: sx,
      y: sy,
      vx: (inX * 0.78 + tanX * 0.62) * speed,
      vy: (inY * 0.78 + tanY * 0.62) * speed,
      color: goldColors[i % goldColors.length]!,
      size: 2.6 + (i % 3) * 0.7,
      opacity: 0.95,
      lifeSec: 0.66 + (i % 3) * 0.06,
      delayMs: 55 + i * 11,
      shape: "circle",
      trailLength: 12,
      decay: 0.025,
      phase: "swirl",
    });
  }

  return particles;
}

/**
 * Weighing and absorbing memories ("Embrace", "Make Peace", and end-of-round sweep):
 * emits a curved ribbon of golden motes (bright) or twilight-violet motes (dark)
 * ending in a soft concentric splash halo over Your memory. When bleached by
 * Make Peace, the violet stream turns to weightless pale-silver dust mid-flight.
 */
export function buildMemoryRibbonPath(
  from: Box,
  to: Box,
  tone: RibbonTone,
  bleached: boolean,
): MemoryRibbonPlan {
  const x0 = from.x + from.w / 2;
  const y0 = from.y + from.h / 2;
  const x2 = to.x + to.w / 2;
  const y2 = to.y + to.h / 2;
  const dist = Math.hypot(x2 - x0, y2 - y0);
  const arch = Math.min(180, Math.max(64, dist * 0.24));
  const cx = (x0 + x2) / 2;
  const cy = Math.min(y0, y2) - arch;

  const brightColors = ["#ffd36a", "#ffdf8b", "#fff2d6", "#e8c064"];
  const darkColors = ["#9d8ad9", "#7b66bd", "#b7a0ef", "#6250a3"];
  const uncertainColors = ["#d9d3e6", "#e8c67a", "#b8b1d2"];
  const silverColors = ["#e6e8f4", "#f5f7ff", "#d8deee"];

  const durationMs = 460;
  const sampleCount = 20;
  const samples: OverlayParticleSpec[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const t = i / (sampleCount - 1);
    const omt = 1 - t;
    const x = omt * omt * x0 + 2 * omt * t * cx + t * t * x2;
    const y = omt * omt * y0 + 2 * omt * t * cy + t * t * y2;
    // Derivative of quadratic Bezier gives the ribbon tangent.
    const tx = 2 * omt * (cx - x0) + 2 * t * (x2 - cx);
    const ty = 2 * omt * (cy - y0) + 2 * t * (y2 - cy);
    const tLen = Math.hypot(tx, ty) || 1;
    const ux = tx / tLen;
    const uy = ty / tLen;
    const jitter = ((i % 3) - 1) * 5;

    let color: string;
    if (bleached) {
      color =
        t < 0.35
          ? darkColors[i % darkColors.length]!
          : t < 0.55
            ? "#c8c5e3"
            : silverColors[i % silverColors.length]!;
    } else if (tone === "bright") {
      color = brightColors[i % brightColors.length]!;
    } else if (tone === "dark") {
      color = darkColors[i % darkColors.length]!;
    } else {
      color = uncertainColors[i % uncertainColors.length]!;
    }

    samples.push({
      x: x - uy * jitter,
      y: y + ux * jitter,
      vx: ux * (bleached && t >= 0.45 ? 1.4 : 2.1),
      vy: uy * (bleached && t >= 0.45 ? 1.4 : 2.1) - (bleached && t >= 0.45 ? 0.8 : 0.2),
      color,
      size: bleached && t >= 0.45 ? 2.4 + (i % 2) * 0.8 : 2.8 + (i % 3) * 0.7,
      opacity: bleached && t >= 0.5 ? 0.78 : 0.9,
      lifeSec: 0.44 + (i % 3) * 0.06,
      delayMs: Math.round(t * durationMs),
      shape: "circle",
      trailLength: bleached && t >= 0.5 ? 8 : 11,
      decay: 0.04,
      gravity: bleached && t >= 0.45 ? -0.35 : 0,
    });
  }

  const splashPalette = bleached
    ? silverColors
    : tone === "bright"
      ? brightColors
      : tone === "dark"
        ? darkColors
        : uncertainColors;
  const splashCount = 16;
  const splash: OverlayParticleSpec[] = [];
  for (let i = 0; i < splashCount; i++) {
    const angle = (TAU * i) / splashCount;
    const speed = 2.1 + (i % 3) * 0.55;
    splash.push({
      x: x2 + Math.cos(angle) * 14,
      y: y2 + Math.sin(angle) * 14,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color: splashPalette[i % splashPalette.length]!,
      size: 2.3 + (i % 2) * 0.8,
      opacity: 0.86,
      lifeSec: 0.52,
      delayMs: durationMs - 20,
      shape: "circle",
      trailLength: 7,
      decay: 0.055,
      phase: "ring",
    });
  }

  return { samples, splash, durationMs };
}

/**
 * Flaking dream places apart ("Collapse", "Reshape", and "your Annoying Neighbor"):
 * elongated paint-stroke fragments peel from the Location card's four edges,
 * drifting upward and dissolving like flaking oil paint.
 */
export function buildLocationFlakeBurst(
  box: Box,
  variant: "bright" | "dark" | "collapse",
): OverlayParticleSpec[] {
  const palette =
    variant === "bright"
      ? ["#ffd36a", "#e7bd68", "#4d78c2", "#f6e7c6", "#c7984f"]
      : variant === "dark"
        ? ["#9d8ad9", "#5c4a98", "#31559c", "#d6c4ff", "#8a72b8"]
        : ["#e6c074", "#7b89c4", "#b8b1d2", "#51609a", "#f0e3c4"];

  const count = 28;
  const flakes: OverlayParticleSpec[] = [];
  for (let i = 0; i < count; i++) {
    const pt = samplePerimeterPoint(box, i / count);
    const driftX = pt.nx * (0.9 + (i % 4) * 0.35) + (((i * 19) % 7) - 3) * 0.25;
    const riseY = -(1.8 + (i % 5) * 0.55);
    flakes.push({
      x: pt.x + pt.nx * 2,
      y: pt.y + pt.ny * 2,
      vx: driftX,
      vy: riseY,
      color: palette[i % palette.length]!,
      size: 5.5 + (i % 4) * 1.8,
      opacity: 0.92,
      lifeSec: 0.72 + (i % 4) * 0.1,
      delayMs: (i % 6) * 26,
      shape: "line",
      trailLength: 6,
      decay: 0.028,
      gravity: -0.45,
      phase: "flake",
    });
  }
  return flakes;
}

/**
 * Localized emitter anchored behind YOUR WORST FEAR while face-up in the scene.
 * Thickens across appearances 1, 2, and 3 (values 11, 13, 15).
 */
export function buildFearAuraEmitter(
  box: Box,
  stage: StageSize,
  appearances: number,
): FearEmitterOptions {
  const tier = Math.min(3, Math.max(1, appearances));
  const cxPct = ((box.x + box.w / 2) / Math.max(1, stage.w)) * 100;
  const cyPct = ((box.y + box.h / 2) / Math.max(1, stage.h)) * 100;
  const wPct = ((box.w * 1.08) / Math.max(1, stage.w)) * 100;
  const hPct = ((box.h * 1.04) / Math.max(1, stage.h)) * 100;

  const quantity = tier === 1 ? 2 : tier === 2 ? 4 : 6;
  const delay = tier === 1 ? 0.18 : tier === 2 ? 0.12 : 0.08;
  const maxOpacity = tier === 1 ? 0.44 : tier === 2 ? 0.62 : 0.78;
  const maxSize = tier === 1 ? 4.2 : tier === 2 ? 5.6 : 7.2;
  const trailLen = tier === 1 ? 8 : tier === 2 ? 12 : 16;

  return {
    name: "fear-aura",
    autoPlay: true,
    fill: true,
    position: { x: Number(cxPct.toFixed(2)), y: Number(cyPct.toFixed(2)) },
    size: {
      mode: "percent",
      width: Number(wPct.toFixed(2)),
      height: Number(hPct.toFixed(2)),
    },
    rate: { quantity, delay },
    particles: {
      paint: paintFill(["#8c1d38", "#b82d46", "#3d2238", "#2d1d34", "#5c2544"]),
      shape: { type: "circle" },
      size: { value: { min: 1.8, max: maxSize } },
      opacity: {
        value: { min: 0.16, max: maxOpacity },
        animation: { enable: true, speed: 1.1, sync: false, startValue: "max", destroy: "min" },
      },
      life: {
        count: 1,
        duration: { value: { min: 0.9, max: 1.55 } },
      },
      effect: {
        type: "trail",
        options: { trail: { fade: true, length: trailLen, minWidth: 1, maxWidth: maxSize } },
      },
      move: {
        enable: true,
        direction: "top",
        speed: { min: 0.6 + tier * 0.22, max: 1.35 + tier * 0.35 },
        outModes: { default: "destroy" },
        path: {
          enable: true,
          clamp: false,
          delay: { value: 0 },
          generator: simplexNoisePathName,
          options: {
            columns: 24,
            rows: 16,
            size: 24,
            increment: 0.006,
            factor: { angle: 0.028, length: 0.015 },
          },
        },
      },
    },
  };
}

/**
 * Driving YOUR WORST FEAR back by the player's hand: shatters the dark crimson
 * aura outward into radiant gold sparks right as the upgrade prompt opens.
 */
export function buildFearEscapeBurst(box: Box): OverlayParticleSpec[] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const particles: OverlayParticleSpec[] = [];

  const crimsonShards = ["#b82d46", "#7a1d35", "#4a2540"];
  for (let i = 0; i < 16; i++) {
    const angle = (TAU * i) / 16;
    const speed = 3.2 + (i % 3) * 0.7;
    particles.push({
      x: cx + Math.cos(angle) * (box.w * 0.22),
      y: cy + Math.sin(angle) * (box.h * 0.22),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color: crimsonShards[i % crimsonShards.length]!,
      size: 3.4 + (i % 2) * 1.1,
      opacity: 0.84,
      lifeSec: 0.5,
      delayMs: 0,
      shape: "line",
      trailLength: 7,
      decay: 0.04,
      phase: "shatter",
    });
  }

  const goldSparks = ["#ffd36a", "#fff2d6", "#ffdf8b", "#ffe596"];
  for (let i = 0; i < 28; i++) {
    const angle = (TAU * i) / 28 + 0.11;
    const speed = 4.2 + (i % 5) * 0.85;
    particles.push({
      x: cx + Math.cos(angle) * 10,
      y: cy + Math.sin(angle) * 10,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 0.6,
      color: goldSparks[i % goldSparks.length]!,
      size: 2.6 + (i % 3) * 0.9,
      opacity: 0.98,
      lifeSec: 0.76 + (i % 3) * 0.09,
      delayMs: 30 + (i % 4) * 18,
      shape: i % 3 === 0 ? "star" : "circle",
      trailLength: 13,
      decay: 0.032,
      phase: "spark",
    });
  }

  return particles;
}

/**
 * YOUR WORST FEAR's 4th appearance: dissolves completely into harmless drifting ash.
 */
export function buildFearDissolveBurst(box: Box): OverlayParticleSpec[] {
  const ashColors = ["#c2c6da", "#9aa0b8", "#d9dceb", "#7d839e"];
  const count = 34;
  const particles: OverlayParticleSpec[] = [];
  for (let i = 0; i < count; i++) {
    const gx = ((i * 37) % 100) / 100;
    const gy = ((i * 61) % 100) / 100;
    particles.push({
      x: box.x + gx * box.w,
      y: box.y + gy * box.h,
      vx: (gx - 0.5) * 1.4,
      vy: -(1.2 + (i % 4) * 0.45),
      color: ashColors[i % ashColors.length]!,
      size: 2.2 + (i % 3) * 0.9,
      opacity: 0.78,
      lifeSec: 0.95 + (i % 4) * 0.14,
      delayMs: (i % 8) * 32,
      shape: "circle",
      trailLength: 6,
      decay: 0.022,
      gravity: -0.35,
      phase: "ash",
    });
  }
  return particles;
}

/**
 * Unsealing the Locked Room: releases an expanding lantern-gold ring of starlight
 * from the top-right corner as trapped visions fly out into the scene.
 */
export function buildUnlockRoomBurst(zone: Box): OverlayParticleSpec[] {
  const cx = zone.x + zone.w / 2;
  const cy = zone.y + zone.h / 2;
  const lanternColors = ["#ffd36a", "#ffdf8b", "#fff4d2", "#e5b459"];
  const count = 30;
  const particles: OverlayParticleSpec[] = [];

  for (let i = 0; i < count; i++) {
    const angle = (TAU * i) / count;
    const speed = 3.8 + (i % 3) * 0.45;
    particles.push({
      x: cx + Math.cos(angle) * 18,
      y: cy + Math.sin(angle) * 18,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color: lanternColors[i % lanternColors.length]!,
      size: 2.6 + (i % 3) * 0.8,
      opacity: 0.96,
      lifeSec: 0.72 + (i % 2) * 0.1,
      delayMs: (i % 3) * 16,
      shape: i % 4 === 0 ? "star" : "circle",
      trailLength: 11,
      decay: 0.036,
      phase: "ring",
    });
  }
  return particles;
}

/**
 * Waking a rested ability: a brief cascade of golden sparks traces the card's
 * four-edge frame right as it rotates upright again.
 */
export function buildAbilityWakeSparks(box: Box): OverlayParticleSpec[] {
  const goldColors = ["#ffd36a", "#ffdf8b", "#fff4d2"];
  const count = 28;
  const particles: OverlayParticleSpec[] = [];

  for (let i = 0; i < count; i++) {
    const t = i / count;
    const pt = samplePerimeterPoint(box, t);
    // Tangent along the perimeter plus slight outward shimmer.
    const tx = -pt.ny;
    const ty = pt.nx;
    particles.push({
      x: pt.x,
      y: pt.y,
      vx: tx * 1.1 + pt.nx * 0.9,
      vy: ty * 1.1 + pt.ny * 0.9 - 0.4,
      color: goldColors[i % goldColors.length]!,
      size: 2.2 + (i % 3) * 0.7,
      opacity: 0.95,
      lifeSec: 0.54,
      delayMs: Math.round(t * 240),
      shape: i % 5 === 0 ? "star" : "circle",
      trailLength: 9,
      decay: 0.045,
      phase: "frame",
    });
  }
  return particles;
}
