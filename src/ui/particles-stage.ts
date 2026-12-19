import {
  buildAbilityWakeSparks,
  buildFearAuraEmitter,
  buildFearDissolveBurst,
  buildFearEscapeBurst,
  buildFearStageOptions,
  buildImagTransmuteBurst,
  buildLocationFlakeBurst,
  buildMemoryRibbonPath,
  buildOverlayBaseOptions,
  buildUnlockRoomBurst,
  resolveSkyProfile,
  type Box,
  type FearAuraConfig,
  type LocationFlakeVariant,
  type OverlayParticleSpec,
  type RibbonTone,
  type SkyMood,
} from "./particles-config";

export interface ParticleStage {
  ready(): Promise<void>;
  resize(width: number, height: number): void;
  setSkyMood(mood: SkyMood): void;
  setFearAura(box: Box, appearances: number): void;
  clearFearAura(): void;
  playImagTransmute(box: Box): void;
  playMemoryRibbon(from: Box, to: Box, tone: RibbonTone, bleached: boolean): void;
  playLocationFlake(box: Box, variant: LocationFlakeVariant): void;
  playFearEscape(box: Box): void;
  playFearDissolve(box: Box): void;
  playUnlockRoom(zone: Box): void;
  playAbilityWake(box: Box): void;
  destroy(): void;
}

export interface MountParticleStageOptions {
  reducedMotion?: boolean;
  /** Optional hook for deterministic unit tests (e.g. happy-dom). */
  createContext?: (
    canvas: HTMLCanvasElement,
    role: "fear" | "fx",
  ) => CanvasRenderingContext2D | null;
  supported?: () => boolean;
}

interface FxParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  opacity: number;
  age: number;
  life: number;
  shape: "circle" | "line";
  trailLength: number;
  decay: number;
  gravity: number;
  angle: number;
  spin: number;
}

interface FearParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  maxOpacity: number;
  color: string;
  phase: number;
  trailLen: number;
}

const TAU = Math.PI * 2;
const FEAR_FRAME_INTERVAL_MS = 34;

const NOOP_STAGE: ParticleStage = {
  ready: () => Promise.resolve(),
  resize() {},
  setSkyMood() {},
  setFearAura() {},
  clearFearAura() {},
  playImagTransmute() {},
  playMemoryRibbon() {},
  playLocationFlake() {},
  playFearEscape() {},
  playFearDissolve() {},
  playUnlockRoom() {},
  playAbilityWake() {},
  destroy() {},
};

let cachedCanvas2dSupport: boolean | null = null;

function hasCanvas2dSupport(): boolean {
  if (cachedCanvas2dSupport !== null) return cachedCanvas2dSupport;
  if (typeof document === "undefined" || typeof HTMLCanvasElement === "undefined") {
    cachedCanvas2dSupport = false;
    return false;
  }
  try {
    const probe = document.createElement("canvas");
    cachedCanvas2dSupport = probe.getContext("2d") !== null;
  } catch {
    cachedCanvas2dSupport = false;
  }
  return cachedCanvas2dSupport;
}

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createFxPool(size: number): FxParticle[] {
  const pool: FxParticle[] = new Array(size);
  for (let i = 0; i < size; i++) {
    pool[i] = {
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      color: "#ffd36a",
      size: 2,
      opacity: 1,
      age: 0,
      life: 0.5,
      shape: "circle",
      trailLength: 0,
      decay: 0,
      gravity: 0,
      angle: 0,
      spin: 0,
    };
  }
  return pool;
}

function createFearPool(size: number): FearParticle[] {
  const pool: FearParticle[] = new Array(size);
  for (let i = 0; i < size; i++) {
    pool[i] = {
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      life: 1,
      size: 2,
      maxOpacity: 0.5,
      color: "#8c1d38",
      phase: 0,
      trailLen: 6,
    };
  }
  return pool;
}

/**
 * Mounts the zero-allocation lazy Canvas 2D particle stage:
 *  - `skyHost` holds no canvas (ambient sky is unified in `#flow-field`)
 *  - `fearHost` lazily mounts a DPR-1 `<canvas>` only while YOUR WORST FEAR is in scene,
 *    paced at ~30 fps via `setTimeout` + single `requestAnimationFrame` and removed on clear
 *  - `fxHost` lazily mounts a DPR-1 `<canvas>` only during transient bursts/ribbons,
 *    reusing a fixed preallocated pool and unmounting once idle
 */
export function mountParticleStage(
  _skyHost: HTMLElement,
  fearHost: HTMLElement,
  fxHost: HTMLElement,
  options: MountParticleStageOptions = {},
): ParticleStage {
  const supported =
    options.supported?.() ?? (options.createContext ? true : hasCanvas2dSupport());
  const motionQuery =
    options.reducedMotion === undefined && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  if (options.reducedMotion === true || !supported) return NOOP_STAGE;

  const overlayCfg = buildOverlayBaseOptions();
  const fearStageCfg = buildFearStageOptions();
  const getCtx = (
    canvas: HTMLCanvasElement,
    role: "fear" | "fx",
  ): CanvasRenderingContext2D | null => {
    if (options.createContext) return options.createContext(canvas, role);
    try {
      return canvas.getContext("2d");
    } catch {
      return null;
    }
  };

  let destroyed = false;
  let stageSize = { w: 1100, h: 860 };
  let skyProfile = "night";
  let motionSuspended = Boolean(motionQuery?.matches);

  // --- Fear lazy layer state ---
  let fearState: { box: Box; appearances: number; key: string; config: FearAuraConfig } | null =
    null;
  let fearCanvas: HTMLCanvasElement | null = null;
  let fearCtx: CanvasRenderingContext2D | null = null;
  let fearPool: FearParticle[] | null = null;
  let fearCursor = 0;
  let fearTimer = 0;
  let fearRaf = 0;
  let fearLast = 0;
  let fearTime = 0;
  let fearSpawnAccum = 0;
  const fearRng = makeRng(0xfea4a0a1);

  // --- FX lazy layer state ---
  let fxCanvas: HTMLCanvasElement | null = null;
  let fxCtx: CanvasRenderingContext2D | null = null;
  let fxPool: FxParticle[] | null = null;
  let fxCursor = 0;
  let fxActiveCount = 0;
  let fxRaf = 0;
  let fxLast = 0;
  const timers = new Set<number>();
  let idleUnmountTimer: number | null = null;

  const isHidden = (): boolean => typeof document !== "undefined" && document.hidden;

  const configureCanvas = (canvas: HTMLCanvasElement): void => {
    const w = Math.max(1, Math.round(stageSize.w));
    const h = Math.max(1, Math.round(stageSize.h));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    canvas.style.width = "100%";
    canvas.style.height = "100%";
  };

  const stopFearLoop = (): void => {
    if (fearTimer) {
      window.clearTimeout(fearTimer);
      fearTimer = 0;
    }
    if (fearRaf) {
      cancelAnimationFrame(fearRaf);
      fearRaf = 0;
    }
  };

  const unmountFearCanvas = (): void => {
    stopFearLoop();
    if (fearPool) {
      for (let i = 0; i < fearPool.length; i++) fearPool[i]!.active = false;
    }
    if (fearCanvas) {
      fearCanvas.remove();
      fearCanvas = null;
    }
    fearCtx = null;
    fearSpawnAccum = 0;
  };

  const spawnFearTendril = (cfg: FearAuraConfig, initialAge = 0): void => {
    if (!fearPool) return;
    const len = fearPool.length;
    let slot = fearPool[fearCursor]!;
    for (let i = 0; i < len; i++) {
      const idx = (fearCursor + i) % len;
      if (!fearPool[idx]!.active) {
        slot = fearPool[idx]!;
        fearCursor = (idx + 1) % len;
        break;
      }
      if (i === len - 1) {
        fearCursor = (fearCursor + 1) % len;
      }
    }

    const { box } = cfg;
    const padX = box.w * 0.1;
    const padY = box.h * 0.06;
    const life = cfg.lifeSec.min + fearRng() * (cfg.lifeSec.max - cfg.lifeSec.min);
    const speed = cfg.speed.min + fearRng() * (cfg.speed.max - cfg.speed.min);
    slot.active = true;
    slot.x = box.x - padX + fearRng() * (box.w + padX * 2);
    slot.y = box.y + padY + fearRng() * (box.h + padY * 0.6);
    slot.vx = (fearRng() - 0.5) * 0.45;
    slot.vy = -speed;
    slot.age = initialAge * life;
    slot.life = life;
    slot.size = cfg.size.min + fearRng() * (cfg.size.max - cfg.size.min);
    slot.maxOpacity = cfg.opacity.min + fearRng() * (cfg.opacity.max - cfg.opacity.min);
    slot.color = cfg.colors[Math.floor(fearRng() * cfg.colors.length)]!;
    slot.phase = fearRng() * TAU;
    slot.trailLen = cfg.trailLength;
  };

  const drawFearFrame = (dt: number): void => {
    if (!fearCtx || !fearCanvas || !fearState || !fearPool) return;
    const cfg = fearState.config;
    const ctx = fearCtx;
    const w = fearCanvas.width;
    const h = fearCanvas.height;

    fearTime += dt;
    fearSpawnAccum += dt;
    while (fearSpawnAccum >= cfg.spawnIntervalSec) {
      fearSpawnAccum -= cfg.spawnIntervalSec;
      for (let i = 0; i < cfg.spawnCount; i++) spawnFearTendril(cfg);
    }

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.lineCap = "round";

    // Soft pulsing crimson/violet void aura behind the Fear card (scaled by tier 1..3).
    const cx = cfg.box.x + cfg.box.w / 2;
    const cy = cfg.box.y + cfg.box.h / 2;
    const pulse = 0.88 + 0.12 * Math.sin(fearTime * 2.6);
    const rx = cfg.box.w * (0.58 + cfg.tier * 0.06) * pulse;
    const ry = cfg.box.h * (0.56 + cfg.tier * 0.05) * pulse;

    ctx.fillStyle = "#2d1d34";
    ctx.globalAlpha = (0.14 + cfg.tier * 0.06) * pulse;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "#8c1d38";
    ctx.globalAlpha = (0.1 + cfg.tier * 0.055) * pulse;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.82, ry * 0.82, 0, 0, TAU);
    ctx.fill();

    const dt60 = dt * 60;
    for (let i = 0; i < fearPool.length; i++) {
      const p = fearPool[i]!;
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      const sway = Math.sin(p.age * 4.2 + p.phase) * 0.55;
      const vx = p.vx + sway;
      p.x += vx * dt60;
      p.y += p.vy * dt60;

      const t = p.age / p.life;
      const alpha = p.maxOpacity * (1 - t);
      if (alpha <= 0.01) continue;

      const trailScale = Math.min(p.age * 60, p.trailLen) * 0.65;
      const tailX = p.x - vx * trailScale;
      const tailY = p.y - p.vy * trailScale;

      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(p.x, p.y);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1, p.size * (0.85 - t * 0.35));
      ctx.globalAlpha = alpha * 0.55;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.7, p.size * (0.55 - t * 0.2)), 0, TAU);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha;
      ctx.fill();
    }

    ctx.restore();
  };

  const scheduleFearTick = (): void => {
    if (destroyed || motionSuspended || isHidden() || !fearState || !fearCtx) return;
    if (fearTimer || fearRaf) return;
    fearTimer = window.setTimeout(() => {
      fearTimer = 0;
      if (destroyed || motionSuspended || isHidden() || !fearState || !fearCtx) return;
      fearRaf = requestAnimationFrame(fearFrame);
    }, FEAR_FRAME_INTERVAL_MS);
  };

  const fearFrame = (now: number): void => {
    fearRaf = 0;
    if (destroyed || motionSuspended || isHidden() || !fearState || !fearCtx) return;
    const dt = Math.min(0.05, Math.max(0.008, (now - fearLast) / 1000));
    fearLast = now;
    drawFearFrame(dt);
    scheduleFearTick();
  };

  const ensureFearMounted = (): boolean => {
    if (destroyed || motionSuspended || !fearState) return false;
    if (!fearCanvas) {
      const canvas = document.createElement("canvas");
      configureCanvas(canvas);
      const ctx = getCtx(canvas, "fear");
      if (!ctx) return false;
      fearHost.appendChild(canvas);
      fearCanvas = canvas;
      fearCtx = ctx;
      if (!fearPool) fearPool = createFearPool(fearStageCfg.poolSize);
      // Seed initial tendrils so the aura reads on the very first frame.
      const seedCount = fearState.config.spawnCount * 3;
      for (let i = 0; i < seedCount; i++) {
        spawnFearTendril(fearState.config, (i / seedCount) * 0.6);
      }
      drawFearFrame(0.016);
    }
    return true;
  };

  // --- FX lazy canvas & fixed-pool simulation ---
  const clearFxIdleTimer = (): void => {
    if (idleUnmountTimer !== null) {
      window.clearTimeout(idleUnmountTimer);
      idleUnmountTimer = null;
    }
  };

  const clearPendingTimers = (): void => {
    for (const id of timers) window.clearTimeout(id);
    timers.clear();
  };

  const stopFxLoop = (): void => {
    if (fxRaf) {
      cancelAnimationFrame(fxRaf);
      fxRaf = 0;
    }
  };

  const unmountFxCanvas = (): void => {
    clearFxIdleTimer();
    stopFxLoop();
    if (fxPool) {
      for (let i = 0; i < fxPool.length; i++) fxPool[i]!.active = false;
    }
    fxActiveCount = 0;
    if (fxCanvas) {
      fxCanvas.remove();
      fxCanvas = null;
    }
    fxCtx = null;
  };

  const scheduleFxIdleUnmount = (): void => {
    clearFxIdleTimer();
    idleUnmountTimer = window.setTimeout(() => {
      idleUnmountTimer = null;
      if (destroyed) return;
      if (fxActiveCount === 0 && timers.size === 0) {
        unmountFxCanvas();
      }
    }, overlayCfg.idleUnmountMs);
  };

  const ensureFxMounted = (): boolean => {
    if (destroyed || motionSuspended) return false;
    clearFxIdleTimer();
    if (!fxCanvas) {
      const canvas = document.createElement("canvas");
      configureCanvas(canvas);
      const ctx = getCtx(canvas, "fx");
      if (!ctx) return false;
      fxHost.appendChild(canvas);
      fxCanvas = canvas;
      fxCtx = ctx;
      if (!fxPool) fxPool = createFxPool(overlayCfg.poolSize);
    }
    return true;
  };

  const emitSpec = (spec: OverlayParticleSpec): void => {
    if (!fxPool) return;
    const len = fxPool.length;
    let slotIdx = fxCursor;
    let slot = fxPool[slotIdx]!;
    for (let i = 0; i < len; i++) {
      const idx = (fxCursor + i) % len;
      if (!fxPool[idx]!.active) {
        slotIdx = idx;
        slot = fxPool[idx]!;
        fxCursor = (idx + 1) % len;
        break;
      }
      if (i === len - 1) {
        fxCursor = (fxCursor + 1) % len;
      }
    }

    if (!slot.active) {
      slot.active = true;
      fxActiveCount++;
    }
    slot.x = spec.x;
    slot.y = spec.y;
    slot.vx = spec.vx;
    slot.vy = spec.vy;
    slot.color = spec.color;
    slot.size = spec.size;
    slot.opacity = spec.opacity;
    slot.age = 0;
    slot.life = Math.max(0.05, spec.lifeSec);
    slot.shape = spec.shape;
    slot.trailLength = spec.trailLength;
    slot.decay = spec.decay;
    slot.gravity = spec.gravity ?? 0;
    slot.angle = Math.atan2(spec.vy, spec.vx);
    slot.spin = (slotIdx % 2 === 0 ? 1 : -1) * (1.8 + (slotIdx % 5) * 0.45);
  };

  const drawFxFrame = (dt: number): void => {
    if (!fxCtx || !fxCanvas || !fxPool) return;
    const ctx = fxCtx;
    const w = fxCanvas.width;
    const h = fxCanvas.height;
    const dt60 = dt * 60;

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.lineCap = "round";

    let alive = 0;
    for (let i = 0; i < fxPool.length; i++) {
      const p = fxPool[i]!;
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      alive++;

      if (p.decay > 0) {
        const damp = Math.pow(1 - p.decay, dt60);
        p.vx *= damp;
        p.vy *= damp;
      }
      if (p.gravity !== 0) {
        p.vy += p.gravity * 0.12 * dt60;
      }
      p.x += p.vx * dt60;
      p.y += p.vy * dt60;

      const progress = p.age / p.life;
      const alpha = Math.max(0, p.opacity * (1 - progress));
      if (alpha <= 0.01) continue;

      if (p.trailLength > 0) {
        const trailFactor = Math.min(p.age * 60, p.trailLength) * 0.55;
        const tailX = p.x - p.vx * trailFactor;
        const tailY = p.y - p.vy * trailFactor;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(0.8, p.size * 0.85 * (1 - progress * 0.3));
        ctx.globalAlpha = alpha * 0.48;
        ctx.stroke();
      }

      if (p.shape === "line") {
        p.angle += p.spin * dt;
        const halfLen = p.size * 1.15;
        const cos = Math.cos(p.angle) * halfLen;
        const sin = Math.sin(p.angle) * halfLen;
        ctx.beginPath();
        ctx.moveTo(p.x - cos, p.y - sin);
        ctx.lineTo(p.x + cos, p.y + sin);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.8, p.size * 0.42);
        ctx.globalAlpha = alpha;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.5, p.size * (1 - progress * 0.25)), 0, TAU);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = alpha;
        ctx.fill();
      }
    }

    ctx.restore();
    fxActiveCount = alive;
  };

  const fxFrame = (now: number): void => {
    fxRaf = 0;
    if (destroyed || motionSuspended || isHidden() || !fxCtx) return;
    const dt = Math.min(0.05, Math.max(0.008, (now - fxLast) / 1000));
    fxLast = now;
    drawFxFrame(dt);
    if (fxActiveCount > 0) {
      fxRaf = requestAnimationFrame(fxFrame);
    } else if (timers.size === 0) {
      scheduleFxIdleUnmount();
    }
  };

  const ensureFxLoop = (): void => {
    if (destroyed || motionSuspended || isHidden() || !fxCtx || fxRaf) return;
    fxLast = performance.now();
    fxRaf = requestAnimationFrame(fxFrame);
  };

  const schedule = (delayMs: number, fn: () => void): void => {
    if (destroyed || motionSuspended) return;
    if (delayMs <= 0) {
      fn();
      return;
    }
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!destroyed && !motionSuspended) fn();
    }, delayMs);
    timers.add(id);
  };

  const spawnBatch = (specs: readonly OverlayParticleSpec[]): void => {
    if (destroyed || motionSuspended || specs.length === 0) return;
    if (!ensureFxMounted()) return;

    const byDelay = new Map<number, OverlayParticleSpec[]>();
    for (const spec of specs) {
      const delay = spec.delayMs > 0 ? spec.delayMs : 0;
      let group = byDelay.get(delay);
      if (!group) {
        group = [];
        byDelay.set(delay, group);
      }
      group.push(spec);
    }

    for (const [delayMs, group] of byDelay) {
      schedule(delayMs, () => {
        if (destroyed || motionSuspended || !ensureFxMounted()) return;
        for (const spec of group) emitSpec(spec);
        ensureFxLoop();
      });
    }
  };

  const onMotionPreference = (event: MediaQueryListEvent): void => {
    if (destroyed) return;
    motionSuspended = event.matches;
    if (motionSuspended) {
      clearPendingTimers();
      unmountFearCanvas();
      unmountFxCanvas();
      return;
    }
    if (fearState && !isHidden() && ensureFearMounted()) {
      fearLast = performance.now();
      scheduleFearTick();
    }
  };

  const onVisibilityChange = (): void => {
    if (destroyed) return;
    if (isHidden()) {
      stopFearLoop();
      stopFxLoop();
      return;
    }
    if (motionSuspended) return;
    if (fearState && ensureFearMounted()) {
      fearLast = performance.now();
      scheduleFearTick();
    }
    if (fxActiveCount > 0 && fxCtx) {
      ensureFxLoop();
    }
  };

  motionQuery?.addEventListener?.("change", onMotionPreference);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  return {
    ready: () => Promise.resolve(),

    resize(width: number, height: number): void {
      if (destroyed || width < 1 || height < 1) return;
      if (width === stageSize.w && height === stageSize.h) return;
      stageSize = { w: width, h: height };
      if (fearCanvas) configureCanvas(fearCanvas);
      if (fxCanvas) configureCanvas(fxCanvas);
      if (fearState) {
        fearState.config = buildFearAuraEmitter(
          fearState.box,
          stageSize,
          fearState.appearances,
        );
      }
    },

    setSkyMood(mood: SkyMood): void {
      if (destroyed) return;
      skyProfile = resolveSkyProfile(mood);
      void skyProfile;
    },

    setFearAura(box: Box, appearances: number): void {
      if (destroyed) return;
      const tier = Math.min(3, Math.max(1, Math.round(appearances)));
      const key = `${Math.round(box.x)}:${Math.round(box.y)}:${Math.round(box.w)}:${Math.round(box.h)}:${tier}:${stageSize.w}x${stageSize.h}`;
      if (fearState?.key === key && fearCanvas) return;
      fearState = {
        box,
        appearances: tier,
        key,
        config: buildFearAuraEmitter(box, stageSize, tier),
      };
      if (motionSuspended || isHidden()) return;
      if (ensureFearMounted()) {
        fearLast = performance.now();
        scheduleFearTick();
      }
    },

    clearFearAura(): void {
      if (!fearState && !fearCanvas) return;
      fearState = null;
      unmountFearCanvas();
    },

    playImagTransmute(box: Box): void {
      spawnBatch(buildImagTransmuteBurst(box));
    },

    playMemoryRibbon(from: Box, to: Box, tone: RibbonTone, bleached: boolean): void {
      const plan = buildMemoryRibbonPath(from, to, tone, bleached);
      spawnBatch(plan.samples);
      spawnBatch(plan.splash);
    },

    playLocationFlake(box: Box, variant: LocationFlakeVariant): void {
      spawnBatch(buildLocationFlakeBurst(box, variant));
    },

    playFearEscape(box: Box): void {
      this.clearFearAura();
      spawnBatch(buildFearEscapeBurst(box));
    },

    playFearDissolve(box: Box): void {
      this.clearFearAura();
      spawnBatch(buildFearDissolveBurst(box));
    },

    playUnlockRoom(zone: Box): void {
      spawnBatch(buildUnlockRoomBurst(zone));
    },

    playAbilityWake(box: Box): void {
      spawnBatch(buildAbilityWakeSparks(box));
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      motionQuery?.removeEventListener?.("change", onMotionPreference);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      clearPendingTimers();
      fearState = null;
      unmountFearCanvas();
      unmountFxCanvas();
    },
  };
}
