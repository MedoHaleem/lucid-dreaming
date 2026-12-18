import { loadTrailEffect } from "@tsparticles/effect-trail";
import {
  tsParticles,
  type Container,
  type ICoordinates,
  type IParticlesOptions,
  type ISourceOptions,
  type Particle,
  type RecursivePartial,
} from "@tsparticles/engine";
import { loadSimplexNoisePath } from "@tsparticles/path-simplex-noise";
import {
  loadEmittersPlugin,
  type EmittersEngine,
} from "@tsparticles/plugin-emitters";
import { loadSlim } from "@tsparticles/slim";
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
  buildSkyOptions,
  buildUnlockRoomBurst,
  resolveSkyProfile,
  type Box,
  type LocationFlakeVariant,
  type OverlayParticleSpec,
  type RibbonTone,
  type SkyMood,
} from "./particles-config";

export interface StageContainerHandle {
  readonly pixelRatio: number;
  readonly count: number;
  reset(options: ISourceOptions): Promise<void>;
  resize(): void;
  play(): void;
  pause(): void;
  destroy(): void;
  addParticle(
    position: ICoordinates,
    options: RecursivePartial<IParticlesOptions>,
    initializer?: (particle: Particle) => boolean,
  ): void;
}

export interface ParticleRuntimeAdapter {
  supported(): boolean;
  loadContainer(
    role: "sky" | "fear" | "fx",
    element: HTMLElement,
    options: ISourceOptions,
  ): Promise<StageContainerHandle | null>;
}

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
  adapter?: ParticleRuntimeAdapter;
  reducedMotion?: boolean;
}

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

let engineBoot: Promise<void> | null = null;

function bootTsParticles(): Promise<void> {
  if (!engineBoot) {
    engineBoot = (async () => {
      await loadSlim(tsParticles);
      await loadEmittersPlugin(tsParticles as EmittersEngine);
      await loadSimplexNoisePath(tsParticles);
      await loadTrailEffect(tsParticles);
      await tsParticles.init();
    })();
  }
  return engineBoot;
}

function wrapContainer(container: Container): StageContainerHandle {
  return {
    get pixelRatio() {
      return container.retina.pixelRatio || 1;
    },
    get count() {
      return container.destroyed ? 0 : container.particles.count;
    },
    async reset(options: ISourceOptions): Promise<void> {
      if (!container.destroyed) await container.reset(options);
    },
    resize(): void {
      if (!container.destroyed) container.canvas.resize();
    },
    play(): void {
      if (!container.destroyed && !container.animationStatus) container.play();
    },
    pause(): void {
      if (!container.destroyed && container.animationStatus) container.pause();
    },
    destroy(): void {
      if (!container.destroyed) container.destroy(false);
    },
    addParticle(
      position: ICoordinates,
      options: RecursivePartial<IParticlesOptions>,
      initializer?: (particle: Particle) => boolean,
    ): void {
      if (!container.destroyed) {
        container.particles.addParticle(position, options, undefined, initializer);
      }
    },
  };
}

let instanceSeq = 0;

const browserAdapter: ParticleRuntimeAdapter = {
  supported(): boolean {
    return (
      typeof HTMLCanvasElement !== "undefined" &&
      typeof HTMLCanvasElement.prototype.transferControlToOffscreen === "function"
    );
  },
  async loadContainer(
    role: "sky" | "fear" | "fx",
    element: HTMLElement,
    options: ISourceOptions,
  ): Promise<StageContainerHandle | null> {
    await bootTsParticles();
    const id = `lucid-${role}-${++instanceSeq}`;
    const container = await tsParticles.load({ id, element, options });
    return container ? wrapContainer(container) : null;
  },
};

function particleOverrideFor(spec: OverlayParticleSpec): RecursivePartial<IParticlesOptions> {
  const speed = Math.hypot(spec.vx, spec.vy);
  const angleDeg = (Math.atan2(spec.vy, spec.vx) * 180) / Math.PI;
  const paint =
    spec.shape === "line"
      ? {
          fill: { color: { value: spec.color }, enable: true, opacity: spec.opacity },
          stroke: {
            color: { value: spec.color },
            width: Math.max(1.8, spec.size * 0.42),
            opacity: spec.opacity,
          },
        }
      : {
          fill: { color: { value: spec.color }, enable: true, opacity: spec.opacity },
        };

  return {
    paint,
    shape: {
      type: spec.shape,
      ...(spec.shape === "line" ? { options: { line: { cap: "round" } } } : {}),
    },
    size: { value: spec.size },
    opacity: {
      value: { min: 0.04, max: spec.opacity },
      animation: {
        enable: true,
        speed: Number((1.35 / Math.max(0.25, spec.lifeSec)).toFixed(2)),
        startValue: "max",
        destroy: "min",
        sync: true,
      },
    },
    life: {
      count: 1,
      duration: { value: spec.lifeSec },
    },
    ...(spec.shape === "line"
      ? {
          rotate: {
            value: { min: 0, max: 360 },
            animation: { enable: true, speed: 18, sync: false },
            direction: "random",
          },
        }
      : {}),
    ...(spec.trailLength > 0
      ? {
          effect: {
            type: "trail",
            options: {
              trail: {
                fade: true,
                length: spec.trailLength,
                minWidth: 0.8,
                maxWidth: Math.max(2, spec.size * 1.1),
              },
            },
          },
        }
      : {}),
    move: {
      enable: true,
      direction: angleDeg,
      speed,
      decay: spec.decay,
      straight: true,
      outModes: { default: "destroy" },
      ...(spec.gravity
        ? {
            gravity: {
              enable: true,
              acceleration: Math.abs(spec.gravity),
              inverse: spec.gravity < 0,
            },
          }
        : {}),
    },
  };
}

/**
 * Mounts the tsParticles stage layers:
 *  - `skyHost` underneath the stage calm wash (masked living night sky around the perimeter)
 *  - `fearHost` behind scene cards (unmasked localized emitter active only while YOUR WORST FEAR is in scene)
 *  - `fxHost` above cards (transparent pass-through overlay paused whenever idle)
 */
export function mountParticleStage(
  skyHost: HTMLElement,
  fearHost: HTMLElement,
  fxHost: HTMLElement,
  options: MountParticleStageOptions = {},
): ParticleStage {
  const adapter = options.adapter ?? browserAdapter;
  const motionQuery =
    options.reducedMotion === undefined && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  if (options.reducedMotion === true || !adapter.supported()) return NOOP_STAGE;

  let destroyed = false;
  let sky: StageContainerHandle | null = null;
  let fear: StageContainerHandle | null = null;
  let fx: StageContainerHandle | null = null;
  let stageSize = { w: 1100, h: 860 };
  let currentMood: SkyMood = { atmo: "none", locationId: null };
  let profileKey = "night";
  let skyQueue: Promise<void> = Promise.resolve();
  let fearState: { box: Box; appearances: number; key: string } | null = null;
  let fearQueue: Promise<void> = Promise.resolve();
  const timers = new Set<number>();
  let idleTimer: number | null = null;
  let motionSuspended = Boolean(motionQuery?.matches);
  let booted = false;
  let initPromise: Promise<void> = Promise.resolve();

  const syncPlaybackState = (): void => {
    if (destroyed) return;
    if (motionSuspended || (typeof document !== "undefined" && document.hidden)) {
      sky?.pause();
      fear?.pause();
      fx?.pause();
      return;
    }
    sky?.play();
    if (fearState) fear?.play();
    if (timers.size > 0 || (fx?.count ?? 0) > 0) fx?.play();
  };

  let startBoot = (): void => {};

  // Pause/resume (or lazy-boot) the three tsParticles containers when the OS
  // reduced-motion preference or document visibility changes during a dream.
  const onMotionPreference = (event: MediaQueryListEvent): void => {
    if (destroyed) return;
    motionSuspended = event.matches;
    if (!motionSuspended && !booted) startBoot();
    syncPlaybackState();
  };
  const onVisibilityChange = (): void => {
    syncPlaybackState();
  };
  motionQuery?.addEventListener?.("change", onMotionPreference);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  const schedule = (delayMs: number, fn: () => void): void => {
    if (destroyed) return;
    if (delayMs <= 0) {
      fn();
      return;
    }
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!destroyed) fn();
    }, delayMs);
    timers.add(id);
  };

  const scheduleIdlePause = (): void => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      idleTimer = null;
      if (destroyed || !fx) return;
      if (timers.size === 0 && fx.count === 0) {
        fx.pause();
      } else {
        scheduleIdlePause();
      }
    }, 450);
  };

  const emitSpec = (spec: OverlayParticleSpec): void => {
    if (destroyed || !fx) return;
    const dpr = fx.pixelRatio;
    const speed = Math.hypot(spec.vx, spec.vy);
    const ux = speed > 0 ? spec.vx / speed : 0;
    const uy = speed > 0 ? spec.vy / speed : 0;
    fx.addParticle(
      { x: spec.x * dpr, y: spec.y * dpr },
      particleOverrideFor(spec),
      (particle) => {
        // tsParticles multiplies unit velocity by moveSpeed (which already scales by DPR).
        particle.velocity.x = ux;
        particle.velocity.y = uy;
        return true;
      },
    );
  };

  const spawnBatch = (specs: readonly OverlayParticleSpec[]): void => {
    if (destroyed || motionSuspended || specs.length === 0) return;
    const hidden = typeof document !== "undefined" && document.hidden;
    if (!hidden) fx?.play();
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
        if (destroyed || !fx) return;
        if (!(typeof document !== "undefined" && document.hidden)) fx.play();
        for (const spec of group) emitSpec(spec);
      });
    }
    scheduleIdlePause();
  };

  const queueSkyReset = (mood: SkyMood): void => {
    skyQueue = skyQueue
      .then(async () => {
        if (destroyed || !sky) return;
        await sky.reset(buildSkyOptions(mood));
      })
      .catch(() => {});
  };

  const queueFearSync = (): void => {
    const snapshotState = fearState;
    const size = { ...stageSize };
    fearQueue = fearQueue
      .then(async () => {
        if (destroyed || !fear) return;
        if (!snapshotState) {
          await fear.reset(buildFearStageOptions());
          if (!destroyed && !fearState) fear.pause();
          return;
        }
        const emitter = buildFearAuraEmitter(snapshotState.box, size, snapshotState.appearances);
        await fear.reset(buildFearStageOptions(emitter));
        if (!destroyed && fearState) {
          fear.resize();
          fear.play();
        }
      })
      .catch(() => {});
  };

  startBoot = (): void => {
    if (booted || destroyed) return;
    booted = true;
    initPromise = (async () => {
      try {
        const [loadedSky, loadedFear, loadedFx] = await Promise.all([
          adapter.loadContainer("sky", skyHost, buildSkyOptions(currentMood)),
          adapter.loadContainer("fear", fearHost, buildFearStageOptions()),
          adapter.loadContainer("fx", fxHost, buildOverlayBaseOptions()),
        ]);
        if (destroyed) {
          loadedSky?.destroy();
          loadedFear?.destroy();
          loadedFx?.destroy();
          return;
        }
        sky = loadedSky;
        fear = loadedFear;
        fx = loadedFx;
        sky?.resize();
        fear?.resize();
        fx?.resize();
        if (fear && !fearState) fear.pause();
        if (fx && timers.size === 0 && fx.count === 0) fx.pause();
        if (resolveSkyProfile(currentMood) !== "night") queueSkyReset(currentMood);
        if (fearState) queueFearSync();
        if (motionSuspended || (typeof document !== "undefined" && document.hidden)) {
          syncPlaybackState();
        }
      } catch {
        // Non-fatal: board visuals still work cleanly without OffscreenCanvas particles.
      }
    })();
  };

  if (!motionSuspended) startBoot();

  return {
    ready: () => initPromise,

    resize(width: number, height: number): void {
      if (destroyed || width < 1 || height < 1) return;
      if (width === stageSize.w && height === stageSize.h) return;
      stageSize = { w: width, h: height };
      sky?.resize();
      fear?.resize();
      fx?.resize();
    },

    setSkyMood(mood: SkyMood): void {
      if (destroyed) return;
      const nextKey = resolveSkyProfile(mood);
      currentMood = mood;
      if (nextKey === profileKey) return;
      profileKey = nextKey;
      if (!sky) return;
      queueSkyReset(mood);
    },

    setFearAura(box: Box, appearances: number): void {
      if (destroyed) return;
      const tier = Math.min(3, Math.max(1, appearances));
      const key = `${Math.round(box.x)}:${Math.round(box.y)}:${Math.round(box.w)}:${Math.round(box.h)}:${tier}:${stageSize.w}x${stageSize.h}`;
      if (fearState?.key === key) return;
      fearState = { box, appearances: tier, key };
      if (!fear) return;
      queueFearSync();
    },

    clearFearAura(): void {
      if (!fearState) return;
      fearState = null;
      if (!fear) return;
      queueFearSync();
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
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = null;
      for (const id of timers) clearTimeout(id);
      timers.clear();
      fearState = null;
      sky?.destroy();
      fear?.destroy();
      fx?.destroy();
      sky = null;
      fear = null;
      fx = null;
    },
  };
}
