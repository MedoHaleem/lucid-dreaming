// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHarness, setActiveLocation, takeFirst } from "../../test/helpers";
import { Board } from "../board";
import { setStudioManifestForTest, type StudioManifest } from "../studio-assets";
import parallaxSanctuaryLayer from "./layers/parallax-sanctuary.layer";
import type { SpecLayerContext } from "./types";

const CSS_PATH = resolve(process.cwd(), "src/styles/spec-parallax.css");

const TEST_MANIFEST: StudioManifest = {
  version: 1,
  loops: {},
  morphs: {
    fear_1_to_2: { url: "./assets/cards/morphs/fear_1_to_2.webm", posterUrl: "./assets/cards/morphs/fear_stage_2.webp", bytes: 180000, durationS: 3.6 },
    fear_2_to_3: { url: "./assets/cards/morphs/fear_2_to_3.webm", posterUrl: "./assets/cards/morphs/fear_stage_3.webp", bytes: 180000, durationS: 3.8 },
    transmute_starlight: { url: "./assets/cards/morphs/transmute_starlight.webm", posterUrl: "./assets/cards/morphs/dmem_transmuted.webp", bytes: 180000, durationS: 3.6 },
  },
  parallax: {
    home: {
      planes: [
        { url: "./assets/parallax/home/plane_0.webp", depth: 0.35, bytes: 90000 },
        { url: "./assets/parallax/home/plane_1.webp", depth: 0.7, bytes: 95000 },
        { url: "./assets/parallax/home/plane_2.webp", depth: 1.15, bytes: 80000 },
      ],
    },
  },
  stems: {
    durationS: 116,
    loopStart: 0,
    loopEnd: 116,
    tracks: {
      core: { url: "./assets/music/stems/core.ogg", bytes: 1500000, durationS: 116 },
      bright: { url: "./assets/music/stems/bright.ogg", bytes: 1500000, durationS: 116 },
      dark: { url: "./assets/music/stems/dark.ogg", bytes: 1500000, durationS: 116 },
      tension: { url: "./assets/music/stems/tension.ogg", bytes: 1500000, durationS: 116 },
    },
  },
  stingers: {
    wake_bright: { url: "./assets/music/stingers/wake_bright.ogg", bytes: 200000, durationS: 16 },
    wake_dark: { url: "./assets/music/stingers/wake_dark.ogg", bytes: 200000, durationS: 16 },
    wake_tie: { url: "./assets/music/stingers/wake_tie.ogg", bytes: 200000, durationS: 16 },
  },
};

function mountDom(): void {
  document.body.innerHTML =
    '<div id="page-paint"></div><main id="app"></main>' +
    '<div id="wrap"><div id="stage"></div>' +
    '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

function stubMatchMedia(reduced: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? reduced : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

beforeEach(() => {
  mountDom();
  setStudioManifestForTest(TEST_MANIFEST);
  stubMatchMedia(false);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
});

afterEach(() => {
  parallaxSanctuaryLayer.destroy?.();
  setStudioManifestForTest(undefined);
  vi.unstubAllGlobals();
});

describe("parallax-sanctuary layer", () => {
  it("mounts parallax planes inside #stage-bg before .stage-calm and updates pointer offsets", async () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    setActiveLocation(dream, "home");
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();

    const stage = document.getElementById("stage")!;
    stage.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    const ctx: SpecLayerContext = {
      board,
      audio: {} as SpecLayerContext["audio"],
      getSnapshot: () => dream.snapshot,
      getFast: () => false,
      root: document.getElementById("wrap") as HTMLElement,
    };

    parallaxSanctuaryLayer.init?.(ctx);
    await Promise.resolve();
    board.sync(dream.snapshot);
    parallaxSanctuaryLayer.onSync?.(dream.snapshot, ctx);

    const host = document.getElementById("parallax-sanctuary")!;
    expect(host.classList.contains("is-active")).toBe(true);
    expect(host.querySelectorAll(".parallax-plane")).toHaveLength(3);
    const stageBgChildren = Array.from(document.getElementById("stage-bg")!.children);
    expect(stageBgChildren.indexOf(host)).toBeLessThan(
      stageBgChildren.indexOf(document.querySelector(".stage-calm")!),
    );

    stage.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 1000, clientY: 600 }));
    const planes = Array.from(host.querySelectorAll<HTMLElement>(".parallax-plane"));
    expect(planes[0]!.style.transform).toBe("translate3d(-6.30px, -4.20px, 0)");
    expect(planes[1]!.style.transform).toBe("translate3d(-12.60px, -8.40px, 0)");
    expect(planes[2]!.style.transform).toBe("translate3d(-20.70px, -13.80px, 0)");

    // Non-parallax location clears active state
    setActiveLocation(dream, "school");
    board.sync(dream.snapshot);
    parallaxSanctuaryLayer.onSync?.(dream.snapshot, ctx);
    expect(host.classList.contains("is-active")).toBe(false);
  });

  it("flattens the planes in place once the pointer rests", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
      await dream.start();
      setActiveLocation(dream, "home");
      const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
      board.resetView();
      const stage = document.getElementById("stage")!;
      stage.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
      const ctx: SpecLayerContext = {
        board,
        audio: {} as SpecLayerContext["audio"],
        getSnapshot: () => dream.snapshot,
        getFast: () => false,
        root: document.getElementById("wrap") as HTMLElement,
      };
      parallaxSanctuaryLayer.init?.(ctx);
      // A new dream starts with the view centred, as the app does.
      parallaxSanctuaryLayer.onReset?.(ctx);
      await Promise.resolve();
      board.sync(dream.snapshot);
      parallaxSanctuaryLayer.onSync?.(dream.snapshot, ctx);
      const host = document.getElementById("parallax-sanctuary")!;
      const plane = host.querySelector<HTMLElement>(".parallax-plane")!;
      // Mounting must not promote planes that have not moved.
      expect(host.classList.contains("is-travelling")).toBe(false);
      expect(plane.style.transform).toBe("none");

      stage.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 1000, clientY: 600 }));
      expect(host.classList.contains("is-travelling")).toBe(true);
      expect(plane.style.transform).toBe("translate3d(-6.30px, -4.20px, 0)");

      vi.advanceTimersByTime(900);
      expect(host.classList.contains("is-travelling")).toBe(false);
      expect(plane.style.transform).toBe("translate(-6.3px, -4.2px)");
    } finally {
      vi.useRealTimers();
    }
  });

  it("promotes planes only while they travel and never filters them", () => {
    const css = readFileSync(CSS_PATH, "utf8");
    expect(css).toMatch(/#parallax-sanctuary\.is-travelling \.parallax-plane\s*\{\s*will-change:\s*transform/);
    expect(css).not.toMatch(/^\.parallax-plane\s*\{[^}]*(?:will-change|translate3d)/m);
    expect(css).not.toMatch(/\bfilter\s*:/i);
  });
});
