// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mountParticleStage } from "./particles-stage";

function makeFakeContext() {
  const calls = {
    clearRect: 0,
    stroke: 0,
    fill: 0,
    arc: 0,
    ellipse: 0,
    moveTo: 0,
    lineTo: 0,
  };
  const ctx = {
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    clearRect: vi.fn(() => {
      calls.clearRect++;
    }),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(() => {
      calls.moveTo++;
    }),
    lineTo: vi.fn(() => {
      calls.lineTo++;
    }),
    arc: vi.fn(() => {
      calls.arc++;
    }),
    ellipse: vi.fn(() => {
      calls.ellipse++;
    }),
    stroke: vi.fn(() => {
      calls.stroke++;
    }),
    fill: vi.fn(() => {
      calls.fill++;
    }),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

describe("lazy Canvas 2D particle stage controller", () => {
  it("falls back safely to NOOP_STAGE when Canvas 2D is absent", () => {
    const skyHost = document.createElement("div");
    const fearHost = document.createElement("div");
    const fxHost = document.createElement("div");
    const stage = mountParticleStage(skyHost, fearHost, fxHost);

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

    expect(skyHost.querySelectorAll("canvas")).toHaveLength(0);
    expect(fearHost.querySelectorAll("canvas")).toHaveLength(0);
    expect(fxHost.querySelectorAll("canvas")).toHaveLength(0);
  });

  it("mounts zero canvases while idle, lazily mounts DPR-1 Fear and FX canvases, and unmounts them when idle", async () => {
    vi.useFakeTimers();
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
    const cancelSpy = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      const skyHost = document.createElement("div");
      const fearHost = document.createElement("div");
      const fxHost = document.createElement("div");
      const fearFake = makeFakeContext();
      const fxFake = makeFakeContext();

      const stage = mountParticleStage(skyHost, fearHost, fxHost, {
        reducedMotion: false,
        createContext: (_canvas, role) => (role === "fear" ? fearFake.ctx : fxFake.ctx),
      });
      await stage.ready();
      stage.resize(1880, 900);
      stage.setSkyMood({ atmo: "hell", locationId: "hell" });

      // Idle board mounts zero canvases inside #sky-particles, #fear-particles, #fx-particles.
      expect(skyHost.querySelectorAll("canvas")).toHaveLength(0);
      expect(fearHost.querySelectorAll("canvas")).toHaveLength(0);
      expect(fxHost.querySelectorAll("canvas")).toHaveLength(0);
      expect(rafSpy).not.toHaveBeenCalled();

      // Fear aura lazily attaches a single DPR-1 canvas and uses timer-paced ~30fps ticks.
      stage.setFearAura({ x: 500, y: 40, w: 170, h: 255 }, 1);
      const fearCanvas = fearHost.querySelector<HTMLCanvasElement>("canvas");
      expect(fearCanvas).not.toBeNull();
      expect(fearCanvas!.width).toBe(1880);
      expect(fearCanvas!.height).toBe(900);
      expect(fearFake.calls.ellipse).toBeGreaterThanOrEqual(2);
      // No immediate rAF spin until the 34ms cadence timer fires.
      expect(rafSpy).not.toHaveBeenCalled();
      vi.advanceTimersByTime(35);
      expect(rafSpy).toHaveBeenCalledTimes(1);
      rafCallbacks.shift()!(100);
      expect(fearFake.calls.stroke).toBeGreaterThan(0);

      // Escalating Fear reuses the same canvas without duplicating DOM nodes.
      stage.setFearAura({ x: 500, y: 40, w: 170, h: 255 }, 3);
      expect(fearHost.querySelectorAll("canvas")).toHaveLength(1);

      // Fear escape clears and unmounts Fear's canvas while lazily mounting FX's DPR-1 canvas.
      stage.playFearEscape({ x: 500, y: 40, w: 170, h: 255 });
      expect(fearHost.querySelectorAll("canvas")).toHaveLength(0);
      const fxCanvas = fxHost.querySelector<HTMLCanvasElement>("canvas");
      expect(fxCanvas).not.toBeNull();
      expect(fxCanvas!.width).toBe(1880);
      expect(fxCanvas!.height).toBe(900);

      // Advance delayed spark timers and pump rAF frames until every particle expires.
      let now = 200;
      for (let step = 0; step < 60; step++) {
        vi.advanceTimersByTime(40);
        now += 40;
        while (rafCallbacks.length > 0) {
          const cb = rafCallbacks.shift()!;
          cb(now);
        }
      }

      // Both circles, rotating line strokes, and trails were drawn.
      expect(fxFake.calls.arc).toBeGreaterThan(0);
      expect(fxFake.calls.stroke).toBeGreaterThan(0);
      expect(fxFake.calls.lineTo).toBeGreaterThan(0);

      // After the idle grace window, FX canvas unmounts completely (0 idle VRAM).
      vi.advanceTimersByTime(350);
      expect(fxHost.querySelectorAll("canvas")).toHaveLength(0);

      stage.destroy();
      expect(skyHost.querySelectorAll("canvas")).toHaveLength(0);
      expect(fearHost.querySelectorAll("canvas")).toHaveLength(0);
      expect(fxHost.querySelectorAll("canvas")).toHaveLength(0);
    } finally {
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("cancels scheduled burst timers cleanly when destroyed", async () => {
    vi.useFakeTimers();
    const rafSpy = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(() => 1);
    const cancelSpy = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    try {
      const fxHost = document.createElement("div");
      const fxFake = makeFakeContext();
      const stage = mountParticleStage(
        document.createElement("div"),
        document.createElement("div"),
        fxHost,
        { reducedMotion: false, createContext: () => fxFake.ctx },
      );
      await stage.ready();

      stage.playAbilityWake({ x: 40, y: 620, w: 150, h: 218 });
      expect(fxHost.querySelectorAll("canvas")).toHaveLength(1);
      const callsBeforeDestroy = fxFake.calls.clearRect;
      stage.destroy();

      expect(fxHost.querySelectorAll("canvas")).toHaveLength(0);
      vi.advanceTimersByTime(1000);
      expect(fxHost.querySelectorAll("canvas")).toHaveLength(0);
      expect(fxFake.calls.clearRect).toBe(callsBeforeDestroy);
    } finally {
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("respects live OS prefers-reduced-motion toggles without leaving idle canvases", async () => {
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
      const fearHost = document.createElement("div");
      const fxHost = document.createElement("div");
      const fearFake = makeFakeContext();
      const fxFake = makeFakeContext();

      const stage = mountParticleStage(document.createElement("div"), fearHost, fxHost, {
        createContext: (_canvas, role) => (role === "fear" ? fearFake.ctx : fxFake.ctx),
      });
      await stage.ready();
      expect(changeHandler).not.toBeNull();

      // While reduced motion is active, Fear and FX cues mount no canvases.
      stage.setFearAura({ x: 300, y: 100, w: 150, h: 225 }, 2);
      stage.playUnlockRoom({ x: 1180, y: 16, w: 180, h: 225 });
      expect(fearHost.querySelectorAll("canvas")).toHaveLength(0);
      expect(fxHost.querySelectorAll("canvas")).toHaveLength(0);

      // Turning reduced motion off mounts the pending Fear aura canvas.
      mql.matches = false;
      changeHandler!({ matches: false } as MediaQueryListEvent);
      expect(fearHost.querySelectorAll("canvas")).toHaveLength(1);

      // Turning reduced motion back on immediately unmounts active canvases.
      mql.matches = true;
      changeHandler!({ matches: true } as MediaQueryListEvent);
      expect(fearHost.querySelectorAll("canvas")).toHaveLength(0);
      expect(fxHost.querySelectorAll("canvas")).toHaveLength(0);

      stage.destroy();
    } finally {
      matchMediaSpy.mockRestore();
    }
  });
});
