// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import {
  mountParticleStage,
  type ParticleRuntimeAdapter,
  type StageContainerHandle,
} from "./particles-stage";

function makeFakeContainer() {
  const addedParticles: Array<{ x: number; y: number; vx: number; vy: number }> = [];
  const handle: StageContainerHandle = {
    pixelRatio: 2,
    get count() {
      return addedParticles.length;
    },
    reset: vi.fn(async () => {}),
    resize: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    destroy: vi.fn(),
    addParticle: vi.fn((pos, _opts, initializer) => {
      const fake = { velocity: { x: 0, y: 0 } };
      initializer?.(fake as never);
      addedParticles.push({ x: pos.x, y: pos.y, vx: fake.velocity.x, vy: fake.velocity.y });
    }),
  };
  return { handle, addedParticles };
}

describe("tsParticles stage controller", () => {
  it("falls back safely in environments without OffscreenCanvas transfer", () => {
    const stage = mountParticleStage(
      document.createElement("div"),
      document.createElement("div"),
      document.createElement("div"),
    );

    expect(() => {
      stage.resize(1400, 900);
      stage.setSkyMood({ atmo: "heaven", locationId: "heaven" });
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

  it("mounts sky + overlay paused, lazily mounts Fear emitter, and sets unit velocity vectors", async () => {
    const sky = makeFakeContainer();
    const fear = makeFakeContainer();
    const fx = makeFakeContainer();
    const adapter: ParticleRuntimeAdapter = {
      supported: () => true,
      loadContainer: vi.fn(async (role) =>
        role === "sky" ? sky.handle : role === "fear" ? fear.handle : fx.handle,
      ),
    };

    const stage = mountParticleStage(
      document.createElement("div"),
      document.createElement("div"),
      document.createElement("div"),
      { adapter, reducedMotion: false },
    );
    stage.resize(1880, 900);
    await stage.ready();

    // All three containers mount once; idle Fear and FX containers start paused at zero cost.
    expect(adapter.loadContainer).toHaveBeenCalledTimes(3);
    expect(fear.handle.pause).toHaveBeenCalledTimes(1);
    expect(fx.handle.pause).toHaveBeenCalledTimes(1);

    const flush = async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
    };

    // Changing location profile resets sky once per distinct profile.
    stage.setSkyMood({ atmo: "hell", locationId: "hell" });
    stage.setSkyMood({ atmo: "hell", locationId: "hell" });
    await flush();
    expect(sky.handle.reset).toHaveBeenCalledTimes(1);

    // Anchoring Fear aura resets and plays the dedicated behind-cards Fear container.
    stage.setFearAura({ x: 500, y: 40, w: 170, h: 255 }, 1);
    await flush();
    expect(fear.handle.reset).toHaveBeenCalledTimes(1);
    expect(fear.handle.play).toHaveBeenCalledTimes(1);

    // Escalating Fear refreshes its emitter config cleanly via the queue.
    stage.setFearAura({ x: 500, y: 40, w: 170, h: 255 }, 2);
    await flush();
    expect(fear.handle.reset).toHaveBeenCalledTimes(2);

    // Overlay bursts emit particles with normalized unit velocities (avoiding speed^2 * dpr^2 bug).
    stage.playFearEscape({ x: 500, y: 40, w: 170, h: 255 });
    await flush();
    expect(fear.handle.reset).toHaveBeenCalledTimes(3);
    expect(fx.addedParticles.length).toBeGreaterThan(0);
    for (const p of fx.addedParticles) {
      expect(Math.hypot(p.vx, p.vy)).toBeCloseTo(1, 3);
    }

    stage.destroy();
    expect(sky.handle.destroy).toHaveBeenCalledTimes(1);
    expect(fear.handle.destroy).toHaveBeenCalledTimes(1);
    expect(fx.handle.destroy).toHaveBeenCalledTimes(1);
  });

  it("cancels scheduled burst timers cleanly when destroyed", async () => {
    vi.useFakeTimers();
    try {
      const sky = makeFakeContainer();
      const fx = makeFakeContainer();
      const adapter: ParticleRuntimeAdapter = {
        supported: () => true,
        loadContainer: vi.fn(async (role) => (role === "sky" ? sky.handle : fx.handle)),
      };

      const stage = mountParticleStage(
        document.createElement("div"),
        document.createElement("div"),
        document.createElement("div"),
        { adapter, reducedMotion: false },
      );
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

  it("lazy-boots tsParticles if OS prefers-reduced-motion starts on and later turns off", async () => {
    let changeHandler: ((event: MediaQueryListEvent) => void) | null = null;
    const mql = {
      matches: true,
      media: "(prefers-reduced-motion: reduce)",
      addEventListener: vi.fn((type: string, cb: (event: MediaQueryListEvent) => void) => {
        if (type === "change") changeHandler = cb;
      }),
      removeEventListener: vi.fn(),
    };
    const matchMediaSpy = vi
      .spyOn(window, "matchMedia")
      .mockReturnValue(mql as unknown as MediaQueryList);
    try {
      const sky = makeFakeContainer();
      const fear = makeFakeContainer();
      const fx = makeFakeContainer();
      const adapter: ParticleRuntimeAdapter = {
        supported: () => true,
        loadContainer: vi.fn(async (role) =>
          role === "sky" ? sky.handle : role === "fear" ? fear.handle : fx.handle,
        ),
      };

      const stage = mountParticleStage(
        document.createElement("div"),
        document.createElement("div"),
        document.createElement("div"),
        { adapter },
      );
      await stage.ready();
      expect(adapter.loadContainer).not.toHaveBeenCalled();
      expect(changeHandler).not.toBeNull();

      mql.matches = false;
      changeHandler!({ matches: false } as MediaQueryListEvent);
      await stage.ready();
      expect(adapter.loadContainer).toHaveBeenCalledTimes(3);
      stage.destroy();
    } finally {
      matchMediaSpy.mockRestore();
    }
  });
});
