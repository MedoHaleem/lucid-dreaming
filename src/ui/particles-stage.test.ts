// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import {
  mountParticleStage,
  type ParticleRuntimeAdapter,
  type StageContainerHandle,
} from "./particles-stage";

function makeFakeContainer() {
  const addedParticles: Array<{ x: number; y: number; color?: string }> = [];
  const emitters = new Map<string, unknown>();
  const handle: StageContainerHandle = {
    pixelRatio: 1,
    get count() {
      return addedParticles.length;
    },
    reset: vi.fn(async () => {}),
    resize: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    destroy: vi.fn(),
    addParticle: vi.fn((pos, opts) => {
      const paint = opts?.paint as { fill?: { color?: { value?: string } } } | undefined;
      addedParticles.push({ x: pos.x, y: pos.y, color: paint?.fill?.color?.value });
    }),
    addEmitter: vi.fn(async (opts) => {
      if (opts.name) emitters.set(opts.name, opts);
    }),
    removeEmitter: vi.fn((name: string) => {
      emitters.delete(name);
    }),
  };
  return { handle, addedParticles, emitters };
}

describe("dual-layer tsParticles stage controller", () => {
  it("falls back safely in environments without OffscreenCanvas transfer", () => {
    const skyHost = document.createElement("div");
    const fxHost = document.createElement("div");
    const stage = mountParticleStage(skyHost, fxHost);

    expect(() => {
      stage.resize(1400, 900);
      stage.setSkyMood({ lean: "bright", atmo: "heaven", locationId: "heaven" });
      stage.setFearAura({ x: 300, y: 100, w: 150, h: 225 }, 2);
      stage.playImagTransmute({ x: 300, y: 100, w: 150, h: 225 });
      stage.playMemoryRibbon(
        { x: 300, y: 100, w: 150, h: 225 },
        { x: 1200, y: 600, w: 150, h: 225 },
        "dark",
        true,
      );
      stage.playLocationFlake({ x: 400, y: 380, w: 300, h: 186 }, "bright");
      stage.playFearEscape({ x: 300, y: 100, w: 150, h: 225 });
      stage.playFearDissolve({ x: 300, y: 100, w: 150, h: 225 });
      stage.playUnlockRoom({ x: 1180, y: 16, w: 180, h: 225 });
      stage.playAbilityWake({ x: 40, y: 620, w: 150, h: 218 });
      stage.clearFearAura();
      stage.destroy();
    }).not.toThrow();
  });

  it("mounts dual sky and overlay containers, shifts sky mood on location change, and manages Fear aura", async () => {
    const sky = makeFakeContainer();
    const fx = makeFakeContainer();
    const adapter: ParticleRuntimeAdapter = {
      supported: () => true,
      loadSky: vi.fn(async () => sky.handle),
      loadOverlay: vi.fn(async () => fx.handle),
    };

    const skyHost = document.createElement("div");
    const fxHost = document.createElement("div");
    const stage = mountParticleStage(skyHost, fxHost, { adapter, reducedMotion: false });
    stage.resize(1880, 900);
    await stage.ready();

    expect(adapter.loadSky).toHaveBeenCalledTimes(1);
    expect(adapter.loadOverlay).toHaveBeenCalledTimes(1);

    // Changing location mood resets sky options once per distinct mood.
    stage.setSkyMood({ lean: "dark", atmo: "hell", locationId: "hell" });
    stage.setSkyMood({ lean: "dark", atmo: "hell", locationId: "hell" });
    await Promise.resolve();
    expect(sky.handle.reset).toHaveBeenCalledTimes(1);

    // Anchoring Fear aura adds the localized emitter to the under-board sky layer.
    stage.setFearAura({ x: 500, y: 40, w: 170, h: 255 }, 1);
    await Promise.resolve();
    expect(sky.handle.addEmitter).toHaveBeenCalledTimes(1);
    expect(sky.emitters.has("fear-aura")).toBe(true);

    // Escalating Fear from appearance 1 to 2 refreshes the emitter.
    stage.setFearAura({ x: 500, y: 40, w: 170, h: 255 }, 2);
    await Promise.resolve();
    expect(sky.handle.removeEmitter).toHaveBeenCalledWith("fear-aura");
    expect(sky.handle.addEmitter).toHaveBeenCalledTimes(2);

    // Clearing removes the localized Fear emitter.
    stage.clearFearAura();
    expect(sky.emitters.has("fear-aura")).toBe(false);

    // Overlay bursts emit particles onto the pass-through overlay container.
    stage.playFearEscape({ x: 500, y: 40, w: 170, h: 255 });
    expect(fx.addedParticles.length).toBeGreaterThan(0);

    stage.destroy();
    expect(sky.handle.destroy).toHaveBeenCalledTimes(1);
    expect(fx.handle.destroy).toHaveBeenCalledTimes(1);
  });

  it("cancels scheduled burst timers cleanly when destroyed", async () => {
    vi.useFakeTimers();
    try {
      const sky = makeFakeContainer();
      const fx = makeFakeContainer();
      const adapter: ParticleRuntimeAdapter = {
        supported: () => true,
        loadSky: vi.fn(async () => sky.handle),
        loadOverlay: vi.fn(async () => fx.handle),
      };

      const stage = mountParticleStage(document.createElement("div"), document.createElement("div"), {
        adapter,
        reducedMotion: false,
      });
      await stage.ready();

      stage.playAbilityWake({ x: 40, y: 620, w: 150, h: 218 });
      const countBeforeDestroy = fx.addedParticles.length;
      stage.destroy();

      vi.advanceTimersByTime(1000);
      expect(fx.addedParticles.length).toBe(countBeforeDestroy);
    } finally {
      vi.useRealTimers();
    }
  });
});
