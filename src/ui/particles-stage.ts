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
  type EmitterContainer,
  type EmittersEngine,
} from "@tsparticles/plugin-emitters";
import { loadSlim } from "@tsparticles/slim";
import {
  buildAbilityWakeSparks,
  buildFearAuraEmitter,
  buildFearDissolveBurst,
  buildFearEscapeBurst,
  buildImagTransmuteBurst,
  buildLocationFlakeBurst,
  buildMemoryRibbonPath,
  buildOverlayBaseOptions,
  buildSkyOptions,
  buildUnlockRoomBurst,
  resolveSkyProfile,
  type Box,
  type FearEmitterOptions,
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
  addEmitter?(options: FearEmitterOptions): Promise<void>;
  removeEmitter?(name: string): void;
}

export interface ParticleRuntimeAdapter {
  supported(): boolean;
  loadSky(element: HTMLElement, options: ISourceOptions): Promise<StageContainerHandle | null>;
  loadOverlay(element: HTMLElement, options: ISourceOptions): Promise<StageContainerHandle | null>;
}

export interface ParticleStage {
  ready(): Promise<void>;
  resize(width: number, height: number): void;
  setSkyMood(mood: SkyMood): void;
  setFearAura(box: Box, appearances: number): void;
  clearFearAura(): void;
  playImagTransmute(box: Box): void;
  playMemoryRibbon(from: Box, to: Box, tone: RibbonTone, bleached: boolean): void;
  playLocationFlake(box: Box, variant: "bright" | "dark" | "collapse"): void;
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
  const emitterContainer = container as unknown as EmitterContainer;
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
    async addEmitter(options: FearEmitterOptions): Promise<void> {
      if (!container.destroyed && emitterContainer.addEmitter) {
        await emitterContainer.addEmitter(options);
      }
    },
    removeEmitter(name: string): void {
      if (!container.destroyed && emitterContainer.removeEmitter) {
        emitterContainer.removeEmitter(name);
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
  async loadSky(element: HTMLElement, options: ISourceOptions): Promise<StageContainerHandle | null> {
    await bootTsParticles();
    const id = `lucid-sky-${++instanceSeq}`;
    const container = await tsParticles.load({ id, element, options });
    return container ? wrapContainer(container) : null;
  },
  async loadOverlay(
    element: HTMLElement,
    options: ISourceOptions,
  ): Promise<StageContainerHandle | null> {
    await bootTsParticles();
    const id = `lucid-fx-${++instanceSeq}`;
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
    ...(spec.shape !== "circle"
      ? {
          rotate: {
            value: { min: 0, max: 360 },
            animation: { enable: true, speed: spec.shape === "line" ? 18 : 10, sync: false },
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
 * Mounts the dual-layer tsParticles stage:
 *  1. `skyHost` underneath the cards (living Starry Night sky + localized Fear aura)
 *  2. `fxHost` above the cards (pass-through overlay for card-coordinate bursts)
 */
export function mountParticleStage(
  skyHost: HTMLElement,
  fxHost: HTMLElement,
  options: MountParticleStageOptions = {},
): ParticleStage {
  const adapter = options.adapter ?? browserAdapter;
  const reducedMotion =
    options.reducedMotion ??
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  if (reducedMotion || !adapter.supported()) return NOOP_STAGE;

  let destroyed = false;
  let sky: StageContainerHandle | null = null;
  let fx: StageContainerHandle | null = null;
  let stageSize = { w: 1100, h: 860 };
  let currentMood: SkyMood = { lean: "neutral", atmo: "none", locationId: null };
  let moodKey = "neutral:night";
  let fearState: { box: Box; appearances: number; key: string } | null = null;
  const timers = new Set<number>();
  let idleTimer: number | null = null;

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

  const spawnBatch = (specs: readonly OverlayParticleSpec[]): void => {
    if (destroyed || specs.length === 0) return;
    fx?.play();
    for (const spec of specs) {
      schedule(spec.delayMs, () => {
        if (destroyed || !fx) return;
        fx.play();
        const dpr = fx.pixelRatio;
        const override = particleOverrideFor(spec);
        fx.addParticle(
          { x: spec.x * dpr, y: spec.y * dpr },
          override,
          (particle) => {
            particle.velocity.x = spec.vx * dpr;
            particle.velocity.y = spec.vy * dpr;
            return true;
          },
        );
      });
    }
    scheduleIdlePause();
  };

  const syncFearEmitter = async (): Promise<void> => {
    if (destroyed || !sky) return;
    sky.removeEmitter?.("fear-aura");
    if (!fearState) return;
    const emitter = buildFearAuraEmitter(fearState.box, stageSize, fearState.appearances);
    await sky.addEmitter?.(emitter);
  };

  const initPromise = (async () => {
    try {
      const [loadedSky, loadedFx] = await Promise.all([
        adapter.loadSky(skyHost, buildSkyOptions(currentMood)),
        adapter.loadOverlay(fxHost, buildOverlayBaseOptions()),
      ]);
      if (destroyed) {
        loadedSky?.destroy();
        loadedFx?.destroy();
        return;
      }
      sky = loadedSky;
      fx = loadedFx;
      sky?.resize();
      fx?.resize();
      // Keep the pass-through overlay paused at zero CPU cost until a cue fires.
      if (fx && timers.size === 0 && fx.count === 0) fx.pause();
      if (fearState) await syncFearEmitter();
    } catch {
      // Non-fatal: board visuals still work cleanly without WebGL/OffscreenCanvas particles.
    }
  })();

  return {
    ready: () => initPromise,

    resize(width: number, height: number): void {
      if (destroyed || width < 1 || height < 1) return;
      stageSize = { w: width, h: height };
      sky?.resize();
      fx?.resize();
    },

    setSkyMood(mood: SkyMood): void {
      if (destroyed) return;
      const nextKey = `${mood.lean}:${resolveSkyProfile(mood)}`;
      currentMood = mood;
      if (nextKey === moodKey) return;
      moodKey = nextKey;
      if (!sky) return;
      void sky.reset(buildSkyOptions(mood)).then(() => {
        if (!destroyed && fearState) void syncFearEmitter();
      });
    },

    setFearAura(box: Box, appearances: number): void {
      if (destroyed) return;
      const tier = Math.min(3, Math.max(1, appearances));
      const key = `${Math.round(box.x)}:${Math.round(box.y)}:${Math.round(box.w)}:${Math.round(box.h)}:${tier}:${stageSize.w}x${stageSize.h}`;
      if (fearState?.key === key) return;
      fearState = { box, appearances: tier, key };
      void syncFearEmitter();
    },

    clearFearAura(): void {
      if (!fearState) return;
      fearState = null;
      sky?.removeEmitter?.("fear-aura");
    },

    playImagTransmute(box: Box): void {
      spawnBatch(buildImagTransmuteBurst(box));
    },

    playMemoryRibbon(from: Box, to: Box, tone: RibbonTone, bleached: boolean): void {
      const plan = buildMemoryRibbonPath(from, to, tone, bleached);
      spawnBatch(plan.samples);
      spawnBatch(plan.splash);
    },

    playLocationFlake(box: Box, variant: "bright" | "dark" | "collapse"): void {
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
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = null;
      for (const id of timers) clearTimeout(id);
      timers.clear();
      fearState = null;
      sky?.destroy();
      fx?.destroy();
      sky = null;
      fx = null;
    },
  };
}
