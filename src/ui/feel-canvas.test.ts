// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FEAR_CARD_ID, type DreamCue, type DreamSnapshot } from "../game/types";
import { createHarness, setActiveLocation } from "../test/helpers";
import type { Board } from "./board";
import {
  FEEL_MAX_PARTICLES,
  SNAP_DISTANCE_PX,
  clampDpr,
  getFeelFx,
  resetFeelFx,
  resolveScoreAnchor,
  snapPointToCandidates,
  toFeelRect,
  type FeelRect,
} from "./feel-canvas";
import feelCanvasLayer, {
  selectTetherPairs,
  setCueBurstFallbackEnabled,
  tetherHoverForCard,
} from "./spec/layers/feel-canvas.layer";
import type { SpecLayerContext } from "./spec/types";

const CSS = readFileSync(path.resolve(process.cwd(), "src/styles/spec-feel-canvas.css"), "utf8");

function createFakeContext() {
  return {
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    lineDashOffset: 0,
    save: vi.fn(),
    restore: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    setTransform: vi.fn(),
  };
}

type FakeContext = ReturnType<typeof createFakeContext>;
let fakeCtx: FakeContext;

interface QueuedFrame {
  id: number;
  callback: FrameRequestCallback;
}
let frameQueue: QueuedFrame[] = [];
let nextFrameId = 1;
let frameClock = 0;

function installRaf(): void {
  frameQueue = [];
  nextFrameId = 1;
  frameClock = 0;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(
    (callback: FrameRequestCallback): number => {
      const id = nextFrameId;
      nextFrameId += 1;
      frameQueue.push({ id, callback });
      return id;
    },
  );
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id: number): void => {
    frameQueue = frameQueue.filter((entry) => entry.id !== id);
  });
}

function pendingFrames(): number {
  return frameQueue.length;
}

function stepFrame(ms = 16): void {
  frameClock += ms;
  const due = frameQueue;
  frameQueue = [];
  for (const entry of due) entry.callback(frameClock);
}

const WINDOW_PROPS = ["devicePixelRatio", "innerWidth", "innerHeight"] as const;
type WindowProp = (typeof WINDOW_PROPS)[number];
let savedWindowProps: Array<[WindowProp, PropertyDescriptor | undefined]> = [];

function saveWindowProps(): void {
  savedWindowProps = WINDOW_PROPS.map((name) => [name, Object.getOwnPropertyDescriptor(window, name)]);
}

function restoreWindowProps(): void {
  for (const [name, descriptor] of savedWindowProps) {
    if (descriptor) Object.defineProperty(window, name, descriptor);
  }
  savedWindowProps = [];
}

function setWindowProp(name: WindowProp, value: number): void {
  Object.defineProperty(window, name, { configurable: true, value });
}

function setRect(el: Element, x: number, y: number, w: number, h: number): void {
  el.getBoundingClientRect = () =>
    ({
      x,
      y,
      left: x,
      top: y,
      right: x + w,
      bottom: y + h,
      width: w,
      height: h,
      toJSON: () => ({ x, y, left: x, top: y, right: x + w, bottom: y + h, width: w, height: h }),
    }) as DOMRect;
}

function mountDom(): void {
  document.body.innerHTML =
    '<div id="app-root"><div id="wrap">' +
    '<div id="contest-scale-bar"><div class="contest-drawer">' +
    '<div class="contest-drawer__score">Bright <b data-score="bright">3</b> · Dark <b data-score="dark">2</b></div>' +
    "</div></div>" +
    '<div id="stage"></div>' +
    '<div id="ctl"><button class="go" id="bEnd">End turn</button></div>' +
    "</div></div>" +
    '<div id="veil" hidden><div id="dlg"></div></div>';
}

beforeEach(() => {
  saveWindowProps();
  mountDom();
  fakeCtx = createFakeContext();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    (() => fakeCtx) as unknown as typeof HTMLCanvasElement.prototype.getContext,
  );
  installRaf();
  resetFeelFx();
  setCueBurstFallbackEnabled(true);
});

afterEach(() => {
  feelCanvasLayer.destroy?.();
  resetFeelFx();
  setCueBurstFallbackEnabled(true);
  vi.restoreAllMocks();
  restoreWindowProps();
  document.body.innerHTML = "";
});

// ── Pure helpers ─────────────────────────────────────────────────────────────

describe("feel-canvas pure helpers", () => {
  it("clamps DPR into the 1..2 window", () => {
    expect(clampDpr(1)).toBe(1);
    expect(clampDpr(1.5)).toBe(1.5);
    expect(clampDpr(2)).toBe(2);
    expect(clampDpr(3)).toBe(2);
    expect(clampDpr(4)).toBe(2);
    expect(clampDpr(0.5)).toBe(1);
    expect(clampDpr(0)).toBe(1);
    expect(clampDpr(-2)).toBe(1);
    expect(clampDpr(Number.NaN)).toBe(1);
    expect(clampDpr(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it("converts Element, DOMRect and plain rectangles to viewport CSS pixels", () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    setRect(el, 12, 18, 40, 60);
    expect(toFeelRect(el)).toEqual({ x: 12, y: 18, w: 40, h: 60 });
    expect(toFeelRect({ x: 1, y: 2, w: 3, h: 4 })).toEqual({ x: 1, y: 2, w: 3, h: 4 });
    expect(toFeelRect({ left: 5, top: 6, width: 7, height: 8 })).toEqual({
      x: 5,
      y: 6,
      w: 7,
      h: 8,
    });
    expect(toFeelRect(null)).toBeNull();
  });

  it("snaps to the closest candidate rect within 36px (inclusive), never outside", () => {
    const candidates: FeelRect[] = [{ x: 100, y: 100, w: 100, h: 100 }];
    // Inside the rect snaps to its centre.
    expect(snapPointToCandidates({ x: 120, y: 120 }, candidates)).toEqual({
      index: 0,
      point: { x: 150, y: 150 },
      distance: 0,
    });
    // 10px outside the left edge still snaps.
    const near = snapPointToCandidates({ x: 90, y: 120 }, candidates);
    expect(near).toEqual({ index: 0, point: { x: 150, y: 150 }, distance: 10 });
    // Boundary is inclusive: exactly 36px from the edge.
    const edge = snapPointToCandidates({ x: 64, y: 120 }, candidates);
    expect(edge?.distance).toBeCloseTo(SNAP_DISTANCE_PX);
    expect(edge?.index).toBe(0);
    // 37px outside does not snap.
    expect(snapPointToCandidates({ x: 63, y: 120 }, candidates)).toBeNull();
    expect(snapPointToCandidates({ x: 300, y: 300 }, candidates)).toBeNull();
  });

  it("picks the nearest candidate when several rects are within range", () => {
    const candidates: FeelRect[] = [
      { x: 0, y: 0, w: 50, h: 50 },
      { x: 40, y: 0, w: 50, h: 50 },
    ];
    // (95, 25) is 5px from the second rect's right edge, 45px from the first.
    expect(snapPointToCandidates({ x: 95, y: 25 }, candidates)?.index).toBe(1);
    // Inside the second rect wins even though both centres are candidates.
    expect(snapPointToCandidates({ x: 80, y: 25 }, candidates)?.index).toBe(1);
  });

  it("ties each enemy to every ally it may push, as the engine picks at random", () => {
    const { dream } = createHarness();
    for (const id of ["enemy:ex", "ally:pet", "ally:mom", "enemy:boss", "ally:toy", "bmem:1"]) {
      dream.zones.addToScene(id);
    }
    const every = ["enemy:ex", "enemy:boss"].flatMap((enemyId) =>
      ["ally:pet", "ally:mom", "ally:toy"].map((allyId) => ({ enemyId, allyId })),
    );
    const pairs = selectTetherPairs(dream.snapshot);
    expect(pairs).toHaveLength(6);
    expect(pairs).toEqual(expect.arrayContaining(every));

    // An anchored ally cannot be pushed, so nothing points at it.
    const anchored = structuredClone(dream.snapshot);
    anchored.cards["ally:mom"]!.altered.anchored = true;
    expect(selectTetherPairs(anchored).map((pair) => pair.allyId)).not.toContain("ally:mom");
    expect(selectTetherPairs(anchored)).toHaveLength(4);

    // Nightlight keeps every ally in the scene, and Heaven stops the dark cards.
    expect(selectTetherPairs({ ...dream.snapshot, allyPushBlocked: true })).toEqual([]);
    setActiveLocation(dream, "heaven");
    expect(selectTetherPairs(dream.snapshot)).toEqual([]);
  });

  it("classifies only in-scene enemies as tether hovers, never Collapse", () => {
    const snapshot = {
      cards: {
        "enemy:in": { kind: "enemy", v: 5 },
        "enemy:out": { kind: "enemy", v: 5 },
        "ally:in": { kind: "ally", v: 5 },
      },
      zones: { scene: ["enemy:in", "ally:in"] },
      actors: [
        { id: "ability:collapse", kind: "ability", key: "collapse" },
        { id: "ability:fight", kind: "ability", key: "fight" },
      ],
    } as unknown as DreamSnapshot;
    expect(tetherHoverForCard(snapshot, "enemy:in")).toBe("enemy");
    expect(tetherHoverForCard(snapshot, "enemy:out")).toBeNull();
    expect(tetherHoverForCard(snapshot, "ally:in")).toBeNull();
    // Collapse skips the enemy pushes, so its card previews none.
    expect(tetherHoverForCard(snapshot, "ability:collapse")).toBeNull();
    expect(tetherHoverForCard(snapshot, "ability:fight")).toBeNull();
    expect(tetherHoverForCard(snapshot, null)).toBeNull();
    expect(tetherHoverForCard(null, "enemy:in")).toBeNull();
  });

  it("resolves score anchors from the drawer, then falls back to the contest bar sides", () => {
    const bar = document.getElementById("contest-scale-bar")!;
    setRect(bar, 100, 0, 400, 50);
    // No score rects measured (happy-dom default zeros) → bar fallback.
    const brightFallback = resolveScoreAnchor("bright")!;
    const darkFallback = resolveScoreAnchor("dark")!;
    expect(brightFallback).not.toBeNull();
    expect(darkFallback).not.toBeNull();
    expect(brightFallback.x).toBeLessThan(200);
    expect(darkFallback.x).toBeGreaterThan(400);
    expect(darkFallback.x).toBeGreaterThan(brightFallback.x);
    expect(brightFallback.y).toBeGreaterThanOrEqual(0);
    expect(brightFallback.y).toBeLessThan(50);

    // When the actual score digits have geometry, those win.
    const bright = document.querySelector<HTMLElement>('[data-score="bright"]')!;
    const dark = document.querySelector<HTMLElement>('[data-score="dark"]')!;
    setRect(bright, 11, 12, 18, 16);
    setRect(dark, 77, 13, 20, 16);
    expect(resolveScoreAnchor("bright")).toEqual({ x: 11, y: 12, w: 18, h: 16 });
    expect(resolveScoreAnchor("dark")).toEqual({ x: 77, y: 13, w: 20, h: 16 });
  });
});

// ── Canvas driver ────────────────────────────────────────────────────────────

describe("feel-canvas pooled overlay", () => {
  it("lazily mounts one fixed, aria-hidden, DPR-clamped canvas at document.body", () => {
    setWindowProp("innerWidth", 1000);
    setWindowProp("innerHeight", 500);
    setWindowProp("devicePixelRatio", 3);
    expect(document.getElementById("fx-canvas")).toBeNull();

    const fx = getFeelFx();
    expect(fx.burst({ x: 100, y: 100, w: 40, h: 40 }, { count: 3, seed: 1, coalesce: false })).toBe(3);
    const canvas = document.getElementById("fx-canvas") as HTMLCanvasElement | null;
    expect(canvas).not.toBeNull();
    expect(canvas!.tagName).toBe("CANVAS");
    expect(canvas!.parentElement).toBe(document.body);
    expect(canvas!.getAttribute("aria-hidden")).toBe("true");
    // 3× DPR clamps to 2 → 2000×1000 backing store for a 1000×500 viewport.
    expect(canvas!.width).toBe(2000);
    expect(canvas!.height).toBe(1000);
    expect(canvas!.style.position).toBe("fixed");
    expect(canvas!.style.zIndex).toBe("55");
    expect(canvas!.style.pointerEvents).toBe("none");

    const stats = fx.getStats();
    expect(stats.mounted).toBe(true);
    expect(stats.dpr).toBe(2);
    expect(stats.width).toBe(1000);
    expect(stats.height).toBe(500);
    expect(stats.particles).toBe(3);
    expect(stats.running).toBe(true);
    expect(pendingFrames()).toBe(1);
    expect(getFeelFx()).toBe(fx);

    // A resize re-measures and re-clamps the backing store.
    setWindowProp("devicePixelRatio", 1.5);
    setWindowProp("innerWidth", 800);
    setWindowProp("innerHeight", 400);
    window.dispatchEvent(new Event("resize"));
    expect(canvas!.width).toBe(1200);
    expect(canvas!.height).toBe(600);
    expect(fx.getStats().dpr).toBe(1.5);
  });

  it("sleeps the single rAF loop when idle and restarts on the next emission", () => {
    const fx = getFeelFx();
    fx.burst({ x: 100, y: 100, w: 60, h: 60 }, { count: 8, lifeMs: 100, seed: 2, coalesce: false });
    expect(pendingFrames()).toBe(1);

    stepFrame(0);
    expect(pendingFrames()).toBe(1);
    for (let index = 0; index < 6; index += 1) stepFrame(50);
    expect(pendingFrames()).toBe(0);
    expect(fx.getStats().running).toBe(false);
    expect(fx.getStats().particles).toBe(0);

    fx.burst({ x: 300, y: 100, w: 60, h: 60 }, { count: 4, lifeMs: 100, seed: 3, coalesce: false });
    expect(pendingFrames()).toBe(1);
    stepFrame(16);
    expect(pendingFrames()).toBe(1);
    expect(fx.getStats().particles).toBeGreaterThan(0);
  });

  it("never exceeds the fixed 120-struct ring buffer", () => {
    const fx = getFeelFx();
    expect(FEEL_MAX_PARTICLES).toBe(120);
    expect(fx.burst({ x: 100, y: 100, w: 40, h: 40 }, { count: 120, lifeMs: 5000, seed: 1, coalesce: false })).toBe(120);
    expect(fx.getStats().particles).toBe(120);
    expect(fx.getStats().particleCapacity).toBe(120);

    // A second burst reuses/overwrites the oldest slots instead of growing.
    expect(fx.burst({ x: 300, y: 100, w: 40, h: 40 }, { count: 80, lifeMs: 5000, seed: 2, coalesce: false })).toBe(80);
    expect(fx.getStats().particles).toBeLessThanOrEqual(FEEL_MAX_PARTICLES);
    expect(fx.getStats().particleCapacity).toBe(120);
    expect(fx.getStats().emitted).toBe(200);

    // Oversized requests clamp to the ring capacity.
    expect(fx.burst({ x: 500, y: 100, w: 40, h: 40 }, { count: 500, lifeMs: 5000, seed: 3, coalesce: false })).toBe(120);
    expect(fx.getStats().particles).toBeLessThanOrEqual(120);
  });

  it("emits trails to bright/dark score anchors and to caller-supplied target rects", () => {
    const bright = document.querySelector<HTMLElement>('[data-score="bright"]')!;
    setRect(bright, 11, 12, 18, 16);
    setRect(document.getElementById("contest-scale-bar")!, 100, 0, 400, 50);

    const fx = getFeelFx();
    expect(
      fx.trail({ x: 100, y: 500, w: 80, h: 100 }, "bright", { count: 4, seed: 5 }),
    ).toBe(4);
    expect(fx.getStats().particles).toBe(4);
    expect(
      fx.trail({ x: 100, y: 500, w: 80, h: 100 }, { x: 500, y: 0, w: 100, h: 20 }, { count: 2, seed: 6 }),
    ).toBe(2);
    expect(fx.getStats().particles).toBe(6);
    expect(fx.stardustTrail({ x: 100, y: 500, w: 80, h: 100 }, "dark", { count: 2, seed: 7 })).toBe(2);
    expect(fx.getStats().particles).toBe(8);
    // No score anchor and no target rect → safe no-op.
    document.getElementById("contest-scale-bar")!.remove();
    expect(fx.trail({ x: 100, y: 500, w: 80, h: 100 }, "bright", { count: 4 })).toBe(0);
  });

  it("snaps the targeting arc within 36px and draws a reticle at the candidate centre", () => {
    const fx = getFeelFx();
    fx.setTargeting({
      source: { x: 100, y: 500, w: 80, h: 100 },
      candidates: [{ x: 200, y: 100, w: 100, h: 150 }],
      pointer: { x: 310, y: 150 },
    });
    expect(fx.getStats()).toMatchObject({ targeting: true, pointer: true, snapped: true });
    expect(pendingFrames()).toBe(1);

    stepFrame(16);
    expect(fakeCtx.quadraticCurveTo).toHaveBeenCalled();
    expect(fakeCtx.ellipse).toHaveBeenCalled();

    // 30px outside the edge still snaps; 37px releases the magnet.
    fx.setPointer({ x: 330, y: 150 });
    expect(fx.getStats().snapped).toBe(true);
    fx.setPointer({ x: 337, y: 150 });
    expect(fx.getStats().snapped).toBe(false);
    fx.setPointer({ x: 310, y: 150 });
    expect(fx.getStats().snapped).toBe(true);

    fx.setTargeting(null);
    expect(fx.getStats()).toMatchObject({ targeting: false, snapped: false });
    stepFrame(16);
    expect(pendingFrames()).toBe(0);
  });

  it("draws violet dashed tethers and clears them when the pair list empties", () => {
    const fx = getFeelFx();
    fx.setTethers([{ from: { x: 0, y: 0, w: 100, h: 100 }, to: { x: 300, y: 0, w: 100, h: 100 } }]);
    expect(fx.getStats().tethers).toBe(1);
    expect(pendingFrames()).toBe(1);
    stepFrame(16);
    expect(fakeCtx.setLineDash).toHaveBeenCalledWith([6, 7]);
    expect(fakeCtx.quadraticCurveTo).toHaveBeenCalled();

    // A crowded scene keeps every enemy → ally line (4 × 5).
    const rect = (x: number, y: number): FeelRect => ({ x, y, w: 10, h: 10 });
    const pairs = [0, 1, 2, 3].flatMap((enemy) =>
      [0, 1, 2, 3, 4].map((ally) => ({ from: rect(enemy * 20, 0), to: rect(ally * 20, 200) })),
    );
    fx.setTethers(pairs);
    expect(fx.getStats().tethers).toBe(20);

    fx.setTethers(null);
    expect(fx.getStats().tethers).toBe(0);
    stepFrame(16);
    expect(pendingFrames()).toBe(0);
  });

  it("pulses a target ring and expires it back to idle", () => {
    const fx = getFeelFx();
    expect(fx.pulse({ x: 100, y: 100, w: 80, h: 100 }, { tone: "gold", durationMs: 120 })).toBe(true);
    expect(fx.getStats().pulses).toBe(1);
    expect(pendingFrames()).toBe(1);
    for (let index = 0; index < 6; index += 1) stepFrame(50);
    expect(fx.getStats().pulses).toBe(0);
    expect(pendingFrames()).toBe(0);
  });

  it("clears live state immediately and destroy removes the canvas and loop", () => {
    const fx = getFeelFx();
    fx.burst({ x: 100, y: 100, w: 40, h: 40 }, { count: 6, lifeMs: 5000, seed: 1, coalesce: false });
    expect(document.getElementById("fx-canvas")).not.toBeNull();
    expect(pendingFrames()).toBe(1);

    fx.clear();
    expect(fx.getStats().particles).toBe(0);
    expect(fx.getStats().running).toBe(false);
    expect(pendingFrames()).toBe(0);
    // clear keeps the canvas mounted for reuse.
    expect(document.getElementById("fx-canvas")).not.toBeNull();

    fx.burst({ x: 200, y: 100, w: 40, h: 40 }, { count: 6, lifeMs: 5000, seed: 2, coalesce: false });
    expect(pendingFrames()).toBe(1);
    resetFeelFx();
    expect(document.getElementById("fx-canvas")).toBeNull();
    expect(pendingFrames()).toBe(0);
    // A fresh singleton starts unmounted; getFeelFx never reuses destroyed state.
    expect(getFeelFx().getStats().mounted).toBe(false);
  });

  it("is a safe no-op under prefers-reduced-motion: reduce", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(() => false),
        }) as unknown as MediaQueryList,
    );
    const fx = getFeelFx();
    expect(fx.burst({ x: 100, y: 100, w: 40, h: 40 }, { count: 4 })).toBe(0);
    expect(document.getElementById("fx-canvas")).toBeNull();
    expect(fx.getStats().mounted).toBe(false);
    expect(fx.getStats().running).toBe(false);
    expect(pendingFrames()).toBe(0);
    expect(fx.trail({ x: 100, y: 100, w: 40, h: 40 }, { x: 0, y: 0, w: 20, h: 20 })).toBe(0);
    expect(fx.pulse({ x: 0, y: 0, w: 20, h: 20 })).toBe(false);
  });
});

// ── Layer: selection arc / intent tethers / warning / cleanup ───────────────

interface MiniCard {
  kind: string;
  v: number;
}

function miniSnapshot(
  scene: string[],
  cards: Record<string, MiniCard>,
  actors: Array<{ id: string; kind: string; key?: string }> = [],
): DreamSnapshot {
  const full = Object.fromEntries(
    Object.entries(cards).map(([id, card]) => [id, { id, name: id, altered: {}, ...card }]),
  );
  const zones = { scene, memory: [], visions: [], lockedRoom: [], banished: [], activeLocation: null };
  return { cards: full, zones, actors } as unknown as DreamSnapshot;
}

interface LayerHarness {
  elements: Map<string, HTMLElement>;
  board: {
    selectionIds: ReadonlySet<string> | null;
    targetingActorId: string | null;
    elementFor(cardId: string): HTMLElement | undefined;
  };
  ctx: SpecLayerContext;
  endButton: HTMLButtonElement;
  card(
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    options?: { cand?: boolean; actorKey?: string },
  ): HTMLElement;
  mount(next: DreamSnapshot): void;
  sync(next: DreamSnapshot): void;
  setSnapshot(next: DreamSnapshot): void;
}

function makeLayerHarness(fast = false): LayerHarness {
  const stage = document.getElementById("stage")!;
  const elements = new Map<string, HTMLElement>();
  let current: DreamSnapshot = miniSnapshot([], {});
  const board = {
    selectionIds: null as ReadonlySet<string> | null,
    targetingActorId: null as string | null,
    elementFor(cardId: string): HTMLElement | undefined {
      return elements.get(cardId);
    },
  };
  const ctx = {
    board: board as unknown as Board,
    audio: {} as SpecLayerContext["audio"],
    getSnapshot: () => current,
    getFast: () => fast,
    root: document.getElementById("wrap")!,
  } as SpecLayerContext;

  const card: LayerHarness["card"] = (id, x, y, w, h, options = {}) => {
    const el = document.createElement("div");
    el.className = "card";
    el.dataset.cardId = id;
    if (options.actorKey) {
      el.dataset.actor = "ability";
      el.dataset.actorKey = options.actorKey;
    }
    if (options.cand) el.classList.add("cand");
    stage.appendChild(el);
    setRect(el, x, y, w, h);
    elements.set(id, el);
    return el;
  };

  return {
    elements,
    board,
    ctx,
    endButton: document.getElementById("bEnd") as HTMLButtonElement,
    card,
    setSnapshot(next) {
      current = next;
    },
    mount(next) {
      current = next;
      feelCanvasLayer.init?.(ctx);
      feelCanvasLayer.onReset?.(ctx);
      feelCanvasLayer.onSync?.(next, ctx);
    },
    sync(next) {
      current = next;
      feelCanvasLayer.onSync?.(next, ctx);
    },
  };
}

function pointerOver(el: Element): void {
  el.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
}

function pointerOut(el: Element): void {
  el.dispatchEvent(new MouseEvent("pointerout", { bubbles: true }));
}

function pointerMove(x: number, y: number): void {
  window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: x, clientY: y }));
}

function tetherScenario(): { snapshot: DreamSnapshot; harness: LayerHarness } {
  const cards: Record<string, MiniCard> = {
    "enemy:a": { kind: "enemy", v: 6 },
    "enemy:b": { kind: "enemy", v: 4 },
    "enemy:out": { kind: "enemy", v: 9 },
    "ally:low": { kind: "ally", v: 2 },
    "ally:high": { kind: "ally", v: 9 },
    "ally:mid": { kind: "ally", v: 6 },
    "ally:extra": { kind: "ally", v: 1 },
    "bmem:1": { kind: "bmem", v: 10 },
  };
  const snapshot = miniSnapshot(
    ["enemy:a", "ally:low", "ally:high", "enemy:b", "ally:mid", "ally:extra", "bmem:1"],
    cards,
    [
      { id: "ability:collapse", kind: "ability", key: "collapse" },
      { id: "ability:fight", kind: "ability", key: "fight" },
    ],
  );
  const harness = makeLayerHarness();
  harness.card("enemy:a", 100, 100, 100, 150);
  harness.card("enemy:b", 220, 100, 100, 150);
  harness.card("enemy:out", 340, 100, 100, 150);
  harness.card("ally:low", 100, 300, 100, 150);
  harness.card("ally:high", 220, 300, 100, 150);
  harness.card("ally:mid", 340, 300, 100, 150);
  harness.card("ally:extra", 460, 300, 100, 150);
  harness.card("bmem:1", 580, 300, 100, 150);
  harness.card("ability:collapse", 100, 520, 80, 100, { actorKey: "collapse" });
  harness.card("ability:fight", 200, 520, 80, 100, { actorKey: "fight" });
  harness.mount(snapshot);
  return { snapshot, harness };
}

describe("feel-canvas layer", () => {
  it("shows enemy→ally tethers on enemy / #bEnd hover and hides them on leave", () => {
    const { harness } = tetherScenario();
    const fx = getFeelFx();
    expect(fx.getStats().tethers).toBe(0);

    // Two enemies, four allies: every push the engine could draw.
    pointerOver(harness.elements.get("enemy:a")!);
    expect(fx.getStats().tethers).toBe(8);
    pointerOut(harness.elements.get("enemy:a")!);
    expect(fx.getStats().tethers).toBe(0);

    // Non-enemy scene card does nothing.
    pointerOver(harness.elements.get("ally:low")!);
    expect(fx.getStats().tethers).toBe(0);
    pointerOut(harness.elements.get("ally:low")!);

    // Collapse never pushes an ally, so its card draws no line.
    pointerOver(harness.elements.get("ability:collapse")!);
    expect(fx.getStats().tethers).toBe(0);
    pointerOut(harness.elements.get("ability:collapse")!);
    expect(fx.getStats().tethers).toBe(0);

    // #bEnd previews them too.
    pointerOver(harness.endButton);
    expect(fx.getStats().tethers).toBe(8);
    pointerOut(harness.endButton);
    expect(fx.getStats().tethers).toBe(0);

    // An enemy outside the scene is not an intent preview.
    pointerOver(harness.elements.get("enemy:out")!);
    expect(fx.getStats().tethers).toBe(0);
    pointerOut(harness.elements.get("enemy:out")!);
  });

  it("adds and cleans up the crimson #bEnd warning when the fear enters and leaves", () => {
    const cards: Record<string, MiniCard> = {
      [FEAR_CARD_ID]: { kind: "fear", v: 11 },
      "enemy:a": { kind: "enemy", v: 6 },
      "ally:high": { kind: "ally", v: 9 },
    };
    const withFear = miniSnapshot([FEAR_CARD_ID, "enemy:a", "ally:high"], cards);
    const withoutFear = miniSnapshot(["enemy:a", "ally:high"], cards);
    const harness = makeLayerHarness();
    harness.card(FEAR_CARD_ID, 100, 100, 100, 150);
    harness.card("enemy:a", 220, 100, 100, 150);
    harness.card("ally:high", 340, 300, 100, 150);

    harness.mount(withFear);
    expect(harness.endButton.classList.contains("feel-fear-warn")).toBe(true);
    expect(harness.endButton.dataset.feelFear).toBe("true");

    harness.sync(withoutFear);
    expect(harness.endButton.classList.contains("feel-fear-warn")).toBe(false);
    expect(harness.endButton.dataset.feelFear).toBeUndefined();

    // A Boss Fear has its own card id and warns just the same.
    harness.sync(miniSnapshot(["fear:warden"], { "fear:warden": { kind: "fear", v: 11 } }));
    expect(harness.endButton.classList.contains("feel-fear-warn")).toBe(true);
    harness.sync(withoutFear);

    harness.sync(withFear);
    expect(harness.endButton.classList.contains("feel-fear-warn")).toBe(true);

    feelCanvasLayer.onReset?.(harness.ctx);
    expect(harness.endButton.classList.contains("feel-fear-warn")).toBe(false);
    expect(harness.endButton.dataset.feelFear).toBeUndefined();

    harness.sync(withFear);
    expect(harness.endButton.classList.contains("feel-fear-warn")).toBe(true);
    feelCanvasLayer.destroy?.();
    expect(harness.endButton.classList.contains("feel-fear-warn")).toBe(false);
    expect(harness.endButton.dataset.feelFear).toBeUndefined();
  });

  it("drives the targeting arc from the ability card to the pointer and snaps to .cand within 36px", () => {
    const snapshot = miniSnapshot(
      ["enemy:a", "ally:high"],
      { "enemy:a": { kind: "enemy", v: 6 }, "ally:high": { kind: "ally", v: 9 } },
      [{ id: "ability:collapse", kind: "ability", key: "collapse" }],
    );
    const harness = makeLayerHarness();
    harness.card("ability:collapse", 100, 500, 80, 100, { actorKey: "collapse" });
    harness.card("enemy:a", 200, 100, 100, 150, { cand: true });
    harness.card("ally:high", 340, 300, 100, 150);
    harness.mount(snapshot);
    const fx = getFeelFx();

    // Selection alone (targeting actor + selection ids) arms the arc, but no
    // pointer has moved yet, so nothing is snapped.
    harness.board.targetingActorId = "ability:collapse";
    harness.board.selectionIds = new Set(["enemy:a"]);
    harness.sync(snapshot);
    expect(fx.getStats()).toMatchObject({ targeting: true, pointer: false, snapped: false });

    // 5px outside the candidate's right edge (x = 300) → snaps.
    pointerMove(305, 140);
    expect(fx.getStats()).toMatchObject({ pointer: true, snapped: true });
    stepFrame(16);
    expect(fakeCtx.quadraticCurveTo).toHaveBeenCalled();
    expect(fakeCtx.ellipse).toHaveBeenCalled();

    // Far from the card → free-aim, no snap.
    pointerMove(700, 620);
    expect(fx.getStats().snapped).toBe(false);

    // The `.cand` class is preferred, but selection ids remain a fallback.
    harness.elements.get("enemy:a")!.classList.remove("cand");
    pointerMove(305, 140);
    harness.sync(snapshot);
    expect(fx.getStats().snapped).toBe(true);

    // Selection ends → targeting clears.
    harness.board.selectionIds = null;
    harness.sync(snapshot);
    expect(fx.getStats()).toMatchObject({ targeting: false, snapped: false });
  });

  it("emits fallback cue bursts unless disabled, and coalesces duplicates", () => {
    const snapshot = miniSnapshot(["bmem:1"], { "bmem:1": { kind: "bmem", v: 4 } });
    const harness = makeLayerHarness();
    harness.card("bmem:1", 300, 200, 100, 150);
    harness.mount(snapshot);
    const fx = getFeelFx();

    setCueBurstFallbackEnabled(false);
    feelCanvasLayer.onCue?.({ kind: "imagTransmute", cardId: "bmem:1" } as DreamCue, snapshot, harness.ctx);
    expect(fx.getStats().particles).toBe(0);

    setCueBurstFallbackEnabled(true);
    feelCanvasLayer.onCue?.({ kind: "imagTransmute", cardId: "bmem:1" } as DreamCue, snapshot, harness.ctx);
    expect(fx.getStats().particles).toBe(16);

    // Same card + same centre within the coalesce window: no doubling.
    feelCanvasLayer.onCue?.({ kind: "imagTransmute", cardId: "bmem:1" } as DreamCue, snapshot, harness.ctx);
    expect(fx.getStats().particles).toBe(16);

    // A banish cue at a different card emits lavender dust.
    harness.card("dmem:1", 460, 200, 100, 150);
    setRect(harness.elements.get("dmem:1")!, 460, 200, 100, 150);
    const withSecond = miniSnapshot(
      ["bmem:1", "dmem:1"],
      { "bmem:1": { kind: "bmem", v: 4 }, "dmem:1": { kind: "dmem", v: 3 } },
    );
    harness.sync(withSecond);
    feelCanvasLayer.onCue?.(
      { kind: "collapseCrumble", cardIds: ["dmem:1"] } as DreamCue,
      withSecond,
      harness.ctx,
    );
    expect(fx.getStats().particles).toBeGreaterThan(16);
    expect(fx.getStats().particles).toBeLessThanOrEqual(FEEL_MAX_PARTICLES);
  });

  it("is inert in ?fast=1 mode (no canvas, listeners, tethers or warning)", () => {
    const cards: Record<string, MiniCard> = {
      [FEAR_CARD_ID]: { kind: "fear", v: 11 },
      "enemy:a": { kind: "enemy", v: 6 },
      "ally:high": { kind: "ally", v: 9 },
    };
    const snapshot = miniSnapshot([FEAR_CARD_ID, "enemy:a", "ally:high"], cards);
    const harness = makeLayerHarness(true);
    harness.card(FEAR_CARD_ID, 100, 100, 100, 150);
    harness.card("enemy:a", 220, 100, 100, 150);
    harness.card("ally:high", 340, 300, 100, 150);
    harness.mount(snapshot);

    expect(document.getElementById("fx-canvas")).toBeNull();
    expect(harness.endButton.classList.contains("feel-fear-warn")).toBe(false);
    pointerOver(harness.elements.get("enemy:a")!);
    expect(getFeelFx().getStats().tethers).toBe(0);
    pointerMove(300, 300);
    expect(document.getElementById("fx-canvas")).toBeNull();
    expect(pendingFrames()).toBe(0);
  });

  it("cleans up listeners, warning, state and the canvas on destroy", () => {
    const { harness, snapshot } = tetherScenario();
    pointerOver(harness.elements.get("enemy:a")!);
    expect(getFeelFx().getStats().tethers).toBe(8);
    expect(document.getElementById("fx-canvas")).not.toBeNull();

    feelCanvasLayer.onReset?.(harness.ctx);
    expect(getFeelFx().getStats().tethers).toBe(0);
    expect(getFeelFx().getStats().targeting).toBe(false);

    // The board re-renders after a reset; hover previews should work again.
    harness.sync(snapshot);
    pointerOver(harness.elements.get("enemy:a")!);
    expect(getFeelFx().getStats().tethers).toBe(8);

    feelCanvasLayer.destroy?.();
    expect(document.getElementById("fx-canvas")).toBeNull();

    // Listeners are gone: pointer activity can no longer arm the driver.
    pointerOver(harness.elements.get("enemy:a")!);
    pointerMove(300, 300);
    expect(getFeelFx().getStats().tethers).toBe(0);
    expect(getFeelFx().getStats().mounted).toBe(false);
    expect(pendingFrames()).toBe(0);
  });

  it("ships its CSS contract (fixed z55 canvas + crimson #bEnd warning + reduced motion)", () => {
    expect(CSS).toContain("#fx-canvas");
    expect(CSS).toMatch(/position:\s*fixed/);
    expect(CSS).toMatch(/z-index:\s*55/);
    expect(CSS).toMatch(/pointer-events:\s*none/);
    expect(CSS).toContain("#ctl #bEnd.feel-fear-warn");
    expect(CSS).toContain("@media (prefers-reduced-motion: reduce)");
    // The fear pulse is GPU-only: the button keeps a static shadow and the
    // pre-painted overlay animates opacity alone (never box-shadow).
    const buttonBlock = /#ctl #bEnd\.feel-fear-warn\s*\{([^}]*)\}/.exec(CSS)?.[1] ?? "";
    expect(buttonBlock).not.toContain("animation:");
    expect(CSS).toContain("feel-end-fear-glow");
    const keyframes = /@keyframes feel-end-fear-glow\s*\{([\s\S]*?)\n\}/.exec(CSS)?.[1] ?? "";
    expect(keyframes).toContain("opacity");
    expect(keyframes).not.toContain("box-shadow");
    expect(keyframes).not.toContain("filter");
    expect(keyframes).not.toContain("transform");
  });

  it("allows two-tone gold+lavender bursts at the same center, respects live reduced-motion, and clears hidden stale frames", () => {
    const fx = getFeelFx();
    const rect = { x: 200, y: 200, w: 100, h: 150 };
    expect(fx.burst(rect, { tone: "gold", count: 16 })).toBe(16);
    // Same center + same tone within 80ms coalesces:
    expect(fx.burst(rect, { tone: "gold", count: 16 })).toBe(0);
    // Same center + complementary tone still emits:
    expect(fx.burst(rect, { tone: "lavender", count: 12 })).toBe(12);
    expect(fx.getStats().particles).toBe(28);

    // Clearing targeting while tab is hidden clears the canvas when no work remains.
    fx.clear();
    fx.setTargeting({
      source: { x: 100, y: 500, w: 80, h: 100 },
      candidates: [rect],
      pointer: { x: 220, y: 240 },
    });
    stepFrame(16);
    fakeCtx.clearRect.mockClear();
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    fx.setTargeting(null);
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(fakeCtx.clearRect).toHaveBeenCalled();

    // Toggling reduced-motion ON after first mount immediately stops and blocks bursts.
    const matchMediaSpy = vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    );
    try {
      expect(fx.burst(rect, { tone: "gold", count: 10, coalesce: false })).toBe(0);
      expect(fx.getStats().particles).toBe(0);
    } finally {
      matchMediaSpy.mockRestore();
    }
  });
});
