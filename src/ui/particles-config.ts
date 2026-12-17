import type { ISourceOptions } from "@tsparticles/engine";
import { simplexNoisePathName } from "@tsparticles/path-simplex-noise";
import type { EmitterContainer } from "@tsparticles/plugin-emitters";
import type { CardView, LocationId } from "../game/types";
import type { StageAtmo } from "./flow-field";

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
  atmo: StageAtmo;
  locationId: LocationId | null;
}

export type SkyProfile = "night" | "halo" | "ember" | "mist";
export type RibbonTone = "bright" | "dark" | "uncertain";
export type LocationFlakeVariant = "bright" | "collapse";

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
  shape: "circle" | "line";
  trailLength: number;
  decay: number;
  gravity?: number;
}

export interface MemoryRibbonPlan {
  samples: OverlayParticleSpec[];
  splash: OverlayParticleSpec[];
}

const TAU = Math.PI * 2;

export function cardRibbonTone(card: CardView | undefined): RibbonTone {
  if (!card) return "uncertain";
  if (card.kind === "bmem" || card.kind === "ally" || card.tone === "b") return "bright";
  if (card.kind === "dmem" || card.kind === "enemy" || card.kind === "fear" || card.tone === "d") {
    return "dark";
  }
  return "uncertain";
}

export function resolveSkyProfile(mood: SkyMood): SkyProfile {
  if (mood.atmo === "hell" || mood.locationId === "hell") return "ember";
  if (mood.atmo === "heaven" || mood.locationId === "heaven" || mood.locationId === "home") {
    return "halo";
  }
  if (mood.atmo === "uncertain") return "mist";
  return "night";
}

function paintFill(colors: string[]): { fill: { color: { value: string[] }; enable: true } } {
  return { fill: { color: { value: colors }, enable: true } };
}

interface SkyPreset {
  count: number;
  colors: string[];
  shape: "circle" | "line";
  size: { min: number; max: number };
  opacity: { min: number; max: number };
  opacitySpeed: number;
  trail: { length: number; minWidth: number; maxWidth: number };
  direction: "none" | "top" | "right";
  speed: { min: number; max: number };
  noise: { columns: number; rows: number; size: number; increment: number; angle: number; length: number };
  emitters?: FearEmitterOptions[];
}

function createSkyConfig(preset: SkyPreset): ISourceOptions {
  return {
    fullScreen: { enable: false },
    detectRetina: true,
    fpsLimit: 36,
    zLayers: 1,
    background: { color: { value: "transparent" } },
    emitters: preset.emitters ?? [],
    particles: {
      number: { value: preset.count },
      paint:
        preset.shape === "line"
          ? {
              fill: { color: { value: preset.colors }, enable: true },
              stroke: { color: { value: preset.colors }, width: 1.6 },
            }
          : paintFill(preset.colors),
      shape: {
        type: preset.shape,
        ...(preset.shape === "line" ? { options: { line: { cap: "round" } } } : {}),
      },
      size: { value: preset.size },
      opacity: {
        value: preset.opacity,
        animation: { enable: true, speed: preset.opacitySpeed, sync: false },
      },
      effect: {
        type: "trail",
        options: { trail: { fade: true, ...preset.trail } },
      },
      move: {
        enable: true,
        direction: preset.direction,
        speed: preset.speed,
        outModes: { default: "out" },
        path: {
          enable: true,
          clamp: false,
          delay: { value: 0 },
          generator: simplexNoisePathName,
          options: {
            columns: preset.noise.columns,
            rows: preset.noise.rows,
            size: preset.noise.size,
            increment: preset.noise.increment,
            factor: { angle: preset.noise.angle, length: preset.noise.length },
          },
        },
      },
    },
  };
}

function goldenHaloEmitters(): FearEmitterOptions[] {
  const corners = [
    { x: 14, y: 16 },
    { x: 86, y: 18 },
    { x: 16, y: 84 },
    { x: 86, y: 82 },
  ];
  return corners.map((pos, idx) => ({
    name: `star-halo-${idx}`,
    autoPlay: true,
    position: pos,
    rate: { quantity: 1, delay: 1.6 + idx * 0.35 },
    particles: {
      paint: {
        fill: { enable: false },
        stroke: { color: { value: ["#ffd36a", "#fff2d6", "#e7bd68"] }, width: 1.3 },
      },
      shape: { type: "circle" },
      size: {
        value: { min: 4, max: 22 },
        animation: { enable: true, speed: 9, startValue: "min", destroy: "max", sync: true },
      },
      opacity: {
        value: { min: 0.04, max: 0.38 },
        animation: { enable: true, speed: 0.55, startValue: "max", destroy: "min", sync: true },
      },
      life: { count: 1, duration: { value: 1.8 } },
      move: { enable: false, path: { enable: false } },
    },
  }));
}

/**
 * Living night-sky backdrop configuration for the under-board tsParticles canvas.
 * Uses Simplex Noise path movement and painted trails, shifting palette and
 * turbulence to mirror the active Location while staying masked around the edges.
 */
export function buildSkyOptions(mood: SkyMood): ISourceOptions {
  const profile = resolveSkyProfile(mood);

  if (profile === "ember") {
    return createSkyConfig({
      count: 38,
      colors: ["#ff5a3c", "#ff8c42", "#ffd36a", "#c94058", "#7d2b48"],
      shape: "circle",
      size: { min: 1.5, max: 3.8 },
      opacity: { min: 0.18, max: 0.58 },
      opacitySpeed: 1.4,
      trail: { length: 9, minWidth: 0.9, maxWidth: 3.2 },
      direction: "top",
      speed: { min: 1.4, max: 3.1 },
      noise: { columns: 16, rows: 10, size: 96, increment: 0.008, angle: 0.032, length: 0.02 },
    });
  }

  if (profile === "halo") {
    return createSkyConfig({
      count: 34,
      colors: ["#ffd36a", "#fff2d6", "#e7bd68", "#4f78c4", "#2c5096"],
      shape: "circle",
      size: { min: 1.8, max: 4.5 },
      opacity: { min: 0.15, max: 0.5 },
      opacitySpeed: 0.65,
      trail: { length: 11, minWidth: 1, maxWidth: 3.4 },
      direction: "none",
      speed: { min: 0.35, max: 0.9 },
      noise: { columns: 16, rows: 10, size: 104, increment: 0.003, angle: 0.018, length: 0.012 },
      emitters: goldenHaloEmitters(),
    });
  }

  if (profile === "mist") {
    return createSkyConfig({
      count: 28,
      colors: ["#d9d3e6", "#b8b1d2", "#9fb1dc", "#ebe6f7"],
      shape: "circle",
      size: { min: 3, max: 7.5 },
      opacity: { min: 0.08, max: 0.24 },
      opacitySpeed: 0.4,
      trail: { length: 9, minWidth: 1.4, maxWidth: 4.5 },
      direction: "right",
      speed: { min: 0.28, max: 0.72 },
      noise: { columns: 14, rows: 10, size: 112, increment: 0.0025, angle: 0.014, length: 0.01 },
    });
  }

  return createSkyConfig({
    count: 32,
    colors: ["#102a49", "#264892", "#31559c", "#d9b56a", "#e4c279"],
    shape: "circle",
    size: { min: 1.5, max: 3.5 },
    opacity: { min: 0.14, max: 0.44 },
    opacitySpeed: 0.55,
    trail: { length: 10, minWidth: 0.9, maxWidth: 2.8 },
    direction: "none",
    speed: { min: 0.4, max: 1.05 },
    noise: { columns: 16, rows: 10, size: 104, increment: 0.0035, angle: 0.02, length: 0.012 },
  });
}

/** Transparent pass-through overlay container; zero idle cost until cues fire. */
export function buildOverlayBaseOptions(): ISourceOptions {
  return {
    fullScreen: { enable: false },
    detectRetina: true,
    fpsLimit: 60,
    zLayers: 1,
    background: { color: { value: "transparent" } },
    particles: {
      number: { value: 0 },
      move: { enable: true, outModes: { default: "destroy" } },
    },
  };
}

/** Unmasked behind-cards container dedicated to YOUR WORST FEAR's localized emitter. */
export function buildFearStageOptions(emitter?: FearEmitterOptions): ISourceOptions {
  return {
    fullScreen: { enable: false },
    detectRetina: true,
    fpsLimit: 36,
    zLayers: 1,
    background: { color: { value: "transparent" } },
    emitters: emitter ? [emitter] : [],
    particles: {
      number: { value: 0 },
      move: {
        enable: true,
        outModes: { default: "destroy" },
        path: {
          enable: true,
          clamp: false,
          delay: { value: 0 },
          generator: simplexNoisePathName,
          options: { size: 96, increment: 0.006, factor: { angle: 0.028, length: 0.015 } },
        },
      },
    },
  };
}

function samplePerimeterPoint(box: Box, t: number): { x: number; y: number; nx: number; ny: number } {
  const perimeter = 2 * (box.w + box.h);
  const d = (((t % 1) + 1) % 1) * perimeter;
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
 * brushstroke dashes curl inward along a contracting spiral as the card turns bright.
 */
export function buildImagTransmuteBurst(box: Box): OverlayParticleSpec[] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const maxRadius = Math.hypot(box.w, box.h) * 0.52;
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
      vx: ux * speed - uy * 0.6,
      vy: uy * speed + ux * 0.6,
      color: violetColors[i % violetColors.length]!,
      size: 2.8 + (i % 3) * 0.9,
      opacity: 0.92,
      lifeSec: 0.58 + (i % 3) * 0.08,
      delayMs: (i % 5) * 18,
      shape: "circle",
      trailLength: 8,
      decay: 0.035,
    });
  }

  // Two interleaved contracting spiral arms of cadmium-yellow dashes swirling inward.
  const goldColors = ["#ffd36a", "#ffdf8b", "#fff2d6"];
  const spiralSteps = 28;
  for (let i = 0; i < spiralSteps; i++) {
    const t = i / (spiralSteps - 1);
    const armOffset = (i % 2) * Math.PI;
    const angle = armOffset + t * TAU * 1.75;
    const r = maxRadius * (1 - t * 0.78);
    const sx = cx + Math.cos(angle) * r;
    const sy = cy + Math.sin(angle) * r;
    const inX = -Math.cos(angle);
    const inY = -Math.sin(angle);
    const tanX = -Math.sin(angle);
    const tanY = Math.cos(angle);
    const speed = 2.8 + (1 - t) * 1.6;
    particles.push({
      x: sx,
      y: sy,
      vx: (inX * 0.55 + tanX * 0.83) * speed,
      vy: (inY * 0.55 + tanY * 0.83) * speed,
      color: goldColors[i % goldColors.length]!,
      size: 4.8 + (i % 3) * 1.2,
      opacity: 0.95,
      lifeSec: 0.56 + (i % 3) * 0.06,
      delayMs: 35 + Math.round(t * 280),
      shape: "line",
      trailLength: 10,
      decay: 0.03,
    });
  }

  return particles;
}

/**
 * Weighing and absorbing memories ("Embrace", "Make Peace", and end-of-round sweep):
 * emits a curved ribbon of golden motes (bright) or twilight-violet motes (dark)
 * splashing into two concentric halos over Your memory. When bleached by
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
      vx: ux * (bleached && t >= 0.45 ? 1.5 : 2.3),
      vy: uy * (bleached && t >= 0.45 ? 1.5 : 2.3) - (bleached && t >= 0.45 ? 0.7 : 0.2),
      color,
      size: bleached && t >= 0.45 ? 2.4 + (i % 2) * 0.8 : 2.8 + (i % 3) * 0.7,
      opacity: bleached && t >= 0.5 ? 0.8 : 0.9,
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

  // Two concentric splash rings over Your memory (inner soft halo + outer ripple).
  const splash: OverlayParticleSpec[] = [];
  const rings: Array<{ count: number; radius: number; speed: number; delayOffset: number }> = [
    { count: 14, radius: 12, speed: 1.9, delayOffset: -20 },
    { count: 18, radius: 28, speed: 3.1, delayOffset: 55 },
  ];
  for (const ring of rings) {
    for (let i = 0; i < ring.count; i++) {
      const angle = (TAU * i) / ring.count;
      splash.push({
        x: x2 + Math.cos(angle) * ring.radius,
        y: y2 + Math.sin(angle) * ring.radius,
        vx: Math.cos(angle) * ring.speed,
        vy: Math.sin(angle) * ring.speed,
        color: splashPalette[i % splashPalette.length]!,
        size: 2.2 + (i % 2) * 0.8,
        opacity: 0.84,
        lifeSec: 0.54,
        delayMs: durationMs + ring.delayOffset,
        shape: "circle",
        trailLength: 7,
        decay: 0.055,
      });
    }
  }

  return { samples, splash };
}

/**
 * Flaking dream places apart ("Collapse", "Reshape", and "your Annoying Neighbor"):
 * elongated paint-stroke fragments peel from the Location card's four edges,
 * drifting upward and dissolving like flaking oil paint.
 */
export function buildLocationFlakeBurst(
  box: Box,
  variant: LocationFlakeVariant,
): OverlayParticleSpec[] {
  const palette =
    variant === "bright"
      ? ["#ffd36a", "#e7bd68", "#4d78c2", "#f6e7c6", "#c7984f"]
      : ["#e6c074", "#7b89c4", "#b8b1d2", "#51609a", "#f0e3c4"];

  const count = 28;
  const flakes: OverlayParticleSpec[] = [];
  for (let i = 0; i < count; i++) {
    const pt = samplePerimeterPoint(box, i / count);
    const driftX = pt.nx * (0.9 + (i % 4) * 0.35) + (((i * 19) % 7) - 3) * 0.25;
    const riseY = -(1.9 + (i % 5) * 0.55);
    flakes.push({
      x: pt.x + pt.nx * 2,
      y: pt.y + pt.ny * 2,
      vx: driftX,
      vy: riseY,
      color: palette[i % palette.length]!,
      size: 5.8 + (i % 4) * 1.8,
      opacity: 0.92,
      lifeSec: 0.72 + (i % 4) * 0.1,
      delayMs: (i % 6) * 24,
      shape: "line",
      trailLength: 6,
      decay: 0.028,
      gravity: -0.45,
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
  const wPct = ((box.w * 1.1) / Math.max(1, stage.w)) * 100;
  const hPct = ((box.h * 1.06) / Math.max(1, stage.h)) * 100;

  const quantity = tier === 1 ? 2 : tier === 2 ? 4 : 6;
  const delay = tier === 1 ? 0.18 : tier === 2 ? 0.12 : 0.08;
  const maxOpacity = tier === 1 ? 0.46 : tier === 2 ? 0.64 : 0.8;
  const maxSize = tier === 1 ? 4.4 : tier === 2 ? 5.8 : 7.4;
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
        speed: { min: 0.65 + tier * 0.22, max: 1.4 + tier * 0.35 },
        outModes: { default: "destroy" },
        path: {
          enable: true,
          clamp: false,
          delay: { value: 0 },
          generator: simplexNoisePathName,
          options: {
            size: 96,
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
      lifeSec: 0.52,
      delayMs: 0,
      shape: "line",
      trailLength: 7,
      decay: 0.04,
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
      lifeSec: 0.8 + (i % 3) * 0.09,
      delayMs: 30 + (i % 4) * 18,
      shape: "circle",
      trailLength: 13,
      decay: 0.032,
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
      shape: "circle",
      trailLength: 11,
      decay: 0.036,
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
      shape: "circle",
      trailLength: 9,
      decay: 0.045,
    });
  }
  return particles;
}
