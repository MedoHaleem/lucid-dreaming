// @vitest-environment happy-dom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FEAR_CARD_ID, type DreamSnapshot } from "../../game/types";
import { createHarness, takeFirst, type Harness } from "../../test/helpers";
import { Board } from "../board";
import { stageOrnamentsMarkup } from "../ornaments";
import materialityLayer from "./layers/materiality.layer";
import type { SpecLayerContext } from "./types";

const CSS_PATH = resolve(process.cwd(), "src/styles/spec-materiality.css");
const ATMOSPHERE_CSS_PATH = resolve(process.cwd(), "src/styles/spec-atmosphere.css");
const STYLES_CSS_PATH = resolve(process.cwd(), "src/styles.css");
const READABILITY_CSS_PATH = resolve(process.cwd(), "src/styles/spec-readability.css");
const MOBILE_CSS_PATH = resolve(process.cwd(), "src/styles/spec-mobile.css");
const ORIGINAL_ORIENTATION_EVENT = window.DeviceOrientationEvent;

function mountDom(): void {
  document.body.innerHTML =
    '<div id="page-paint"></div><main id="app"></main>' +
    '<div id="wrap"><div id="stage"></div>' +
    '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

function cardEl(cardId: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    `#stage .card[data-card-id="${cardId}"]`,
  );
  if (!element) throw new Error(`Missing card element: ${cardId}`);
  return element;
}

interface Mounted {
  dream: Harness["dream"];
  board: Board;
  ctx: SpecLayerContext;
  sync(snapshot?: DreamSnapshot): void;
}

async function mountBoard(): Promise<Mounted> {
  const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
  await dream.start();
  const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
  board.resetView();
  const ctx: SpecLayerContext = {
    board,
    audio: {} as unknown as SpecLayerContext["audio"],
    getSnapshot: () => dream.snapshot,
    getFast: () => false,
    root: document.getElementById("wrap") as HTMLElement,
  };
  materialityLayer.init?.(ctx);
  const sync = (snapshot?: DreamSnapshot): void => {
    const snap = snapshot ?? dream.snapshot;
    board.sync(snap);
    materialityLayer.onSync?.(snap, ctx);
  };
  sync();
  return { dream, board, ctx, sync };
}

interface FrameQueue {
  requestAnimationFrame: ReturnType<typeof vi.fn>;
  cancelAnimationFrame: ReturnType<typeof vi.fn>;
  pending(): number;
  flush(): void;
}

/** rAF queue so tests can assert throttling and step frames deterministically. */
function stubFrames(): FrameQueue {
  const queue: FrameRequestCallback[] = [];
  const requestAnimationFrame = vi.fn((callback: FrameRequestCallback): number => {
    queue.push(callback);
    return queue.length;
  });
  const cancelAnimationFrame = vi.fn((_handle: number): void => {});
  vi.stubGlobal("requestAnimationFrame", requestAnimationFrame);
  vi.stubGlobal("cancelAnimationFrame", cancelAnimationFrame);
  return {
    requestAnimationFrame,
    cancelAnimationFrame,
    pending: () => queue.length,
    flush: () => {
      for (const callback of queue.splice(0)) callback(0);
    },
  };
}

function stubRect(
  element: HTMLElement,
  rect: { left: number; top: number; width: number; height: number },
): void {
  const domRect = {
    ...rect,
    x: rect.left,
    y: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({ ...rect }),
  } as DOMRect;
  element.getBoundingClientRect = (): DOMRect => domRect;
}

function pointerMove(target: EventTarget, clientX: number, clientY: number): void {
  target.dispatchEvent(
    new MouseEvent("pointermove", { bubbles: true, cancelable: true, clientX, clientY }),
  );
}

function pointerLeave(target: EventTarget): void {
  target.dispatchEvent(new MouseEvent("pointerleave", { bubbles: false, cancelable: true }));
}

function pointerMoveTyped(
  target: EventTarget,
  clientX: number,
  clientY: number,
  pointerType: string,
): void {
  const event = new MouseEvent("pointermove", { bubbles: true, cancelable: true, clientX, clientY });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  target.dispatchEvent(event);
}

interface MediaControls {
  setReduced(value: boolean): void;
}

/** Query-aware matchMedia stub so gyro tests can separate coarse/reduced. */
function stubMedia(options: { reduced?: boolean; coarse?: boolean } = {}): MediaControls {
  let reduced = options.reduced ?? false;
  const coarse = options.coarse ?? false;
  const changeListeners = new Set<(event: MediaQueryListEvent) => void>();
  vi.spyOn(window, "matchMedia").mockImplementation((query: string): MediaQueryList => {
    const isReduced = query.includes("prefers-reduced-motion");
    const isCoarse = query.includes("pointer: coarse");
    return {
      matches: isReduced ? reduced : isCoarse ? coarse : false,
      media: query,
      onchange: null,
      addEventListener: (type: string, listener: EventListenerOrEventListenerObject): void => {
        if (isReduced && type === "change" && typeof listener === "function") {
          changeListeners.add(listener as (event: MediaQueryListEvent) => void);
        }
      },
      removeEventListener: (type: string, listener: EventListenerOrEventListenerObject): void => {
        if (isReduced && type === "change" && typeof listener === "function") {
          changeListeners.delete(listener as (event: MediaQueryListEvent) => void);
        }
      },
      addListener: (): void => {},
      removeListener: (): void => {},
      dispatchEvent: (): boolean => false,
    } as unknown as MediaQueryList;
  });
  return {
    setReduced(value: boolean): void {
      reduced = value;
      for (const listener of Array.from(changeListeners)) {
        listener({ matches: value, media: "(prefers-reduced-motion: reduce)" } as MediaQueryListEvent);
      }
    },
  };
}

/** Install a fake DeviceOrientationEvent (happy-dom has no permission API). */
function stubOrientation(
  requestPermission?: () => Promise<"granted" | "denied"> | "granted" | "denied",
): void {
  class FakeDeviceOrientationEvent extends Event {
    static requestPermission = requestPermission;
    beta: number | null = null;
    gamma: number | null = null;
    alpha: number | null = null;
    absolute = false;
  }
  Object.defineProperty(window, "DeviceOrientationEvent", {
    configurable: true,
    writable: true,
    value: FakeDeviceOrientationEvent,
  });
}

function removeOrientationConstructor(): void {
  Object.defineProperty(window, "DeviceOrientationEvent", {
    configurable: true,
    writable: true,
    value: undefined,
  });
}

function fireOrientation(beta: number | null, gamma: number | null): void {
  const event = new Event("deviceorientation");
  Object.defineProperty(event, "beta", { value: beta });
  Object.defineProperty(event, "gamma", { value: gamma });
  window.dispatchEvent(event);
}

function addSetupTrigger(action: "begin" | "done"): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.action = action;
  document.getElementById("app")!.appendChild(button);
  return button;
}

async function flushPromises(): Promise<void> {
  for (let index = 0; index < 6; index += 1) await Promise.resolve();
}

function orientationCalls(spy: { mock: { calls: readonly unknown[][] } }): number {
  return spy.mock.calls.filter((call) => call[0] === "deviceorientation").length;
}

function reducedMotionSpy(matches: boolean): void {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  );
}

function fearSnapshot(base: DreamSnapshot, appearances: number, value: number): DreamSnapshot {
  const snap = structuredClone(base);
  snap.zones.visions = snap.zones.visions.filter((id) => id !== FEAR_CARD_ID);
  if (!snap.zones.scene.includes(FEAR_CARD_ID)) {
    snap.zones.scene = [...snap.zones.scene, FEAR_CARD_ID];
  }
  snap.cards[FEAR_CARD_ID]!.v = value;
  snap.fear.appearances = appearances;
  return snap;
}

beforeEach(mountDom);

afterEach(() => {
  materialityLayer.destroy?.();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(window, "DeviceOrientationEvent", {
    configurable: true,
    writable: true,
    value: ORIGINAL_ORIENTATION_EVENT,
  });
  document.body.innerHTML = "";
});

describe("3.1 pointer-tracked tilt", () => {
  it("writes --px/--py/--rx/--ry on a throttled rAF and clears them on stage pointerleave", async () => {
    await mountBoard();
    const card = cardEl("ally:imag");
    stubRect(card, { left: 100, top: 200, width: 200, height: 300 });
    const frames = stubFrames();
    const boardTransform = card.style.transform;

    // A descendant target still resolves through closest(".card").
    pointerMove(card.querySelector(".bd")!, 250, 275);
    expect(frames.requestAnimationFrame).toHaveBeenCalledTimes(1);
    expect(card.style.getPropertyValue("--rx")).toBe("");
    expect(card.classList.contains("is-tilting")).toBe(false);

    // A second move before the frame coalesces into the same rAF.
    pointerMove(card, 200, 200);
    expect(frames.requestAnimationFrame).toHaveBeenCalledTimes(1);
    frames.flush();

    expect(card.style.getPropertyValue("--px")).toBe("50.0%");
    expect(card.style.getPropertyValue("--py")).toBe("0.0%");
    expect(card.style.getPropertyValue("--rx")).toBe("7.00deg");
    expect(card.style.getPropertyValue("--ry")).toBe("0.00deg");
    expect(card.classList.contains("is-tilting")).toBe(true);

    // --px/--py/--rx/--ry are registered with inherits:false, so the layer
    // mirrors them onto the real consumers: `.in` for tilt, the foil layers
    // for light, and each layer's own blend pass.
    const inner = card.querySelector<HTMLElement>(".in")!;
    const spectral = card.querySelector<HTMLElement>(".material-foil__spectral")!;
    const ridge = card.querySelector<HTMLElement>(".material-foil__ridge")!;
    const glare = card.querySelector<HTMLElement>(".material-foil__glare")!;
    expect(inner.style.getPropertyValue("--px")).toBe("50.0%");
    expect(inner.style.getPropertyValue("--py")).toBe("0.0%");
    expect(inner.style.getPropertyValue("--rx")).toBe("7.00deg");
    expect(inner.style.getPropertyValue("--ry")).toBe("0.00deg");
    expect(spectral.style.getPropertyValue("--px")).toBe("50.0%");
    expect(spectral.style.getPropertyValue("--py")).toBe("0.0%");
    expect(spectral.style.getPropertyValue("--rx")).toBe("7.00deg");
    expect(spectral.style.getPropertyValue("--ry")).toBe("0.00deg");
    expect(ridge.style.getPropertyValue("--ry")).toBe("0.00deg");
    expect(glare.style.getPropertyValue("--px")).toBe("50.0%");

    // The Board's inline placement transform is untouched; CSS owns the .in tilt.
    expect(card.style.transform).toBe(boardTransform);
    expect(card.style.transform).toContain("translate(");
    expect(card.style.transform).not.toContain("perspective");

    pointerMove(card, 250, 275);
    frames.flush();
    expect(card.style.getPropertyValue("--px")).toBe("75.0%");
    expect(card.style.getPropertyValue("--py")).toBe("25.0%");
    expect(card.style.getPropertyValue("--rx")).toBe("3.50deg");
    expect(card.style.getPropertyValue("--ry")).toBe("3.50deg");

    pointerLeave(document.getElementById("stage")!);
    expect(card.classList.contains("is-tilting")).toBe(false);
    expect(card.style.getPropertyValue("--px")).toBe("");
    expect(card.style.getPropertyValue("--py")).toBe("");
    expect(card.style.getPropertyValue("--rx")).toBe("");
    expect(card.style.getPropertyValue("--ry")).toBe("");
    expect(inner.style.getPropertyValue("--px")).toBe("");
    expect(inner.style.getPropertyValue("--rx")).toBe("");
    expect(spectral.style.getPropertyValue("--px")).toBe("");
    expect(ridge.style.getPropertyValue("--ry")).toBe("");
    expect(glare.style.getPropertyValue("--px")).toBe("");
  });

  it("moves tilt between cards and clears when the pointer leaves the cards", async () => {
    await mountBoard();
    const bright = cardEl("ally:imag");
    const dark = cardEl("dmem:2");
    stubRect(bright, { left: 0, top: 0, width: 200, height: 300 });
    stubRect(dark, { left: 400, top: 0, width: 200, height: 300 });
    const frames = stubFrames();

    pointerMove(bright, 150, 75); // px .75, py .25
    frames.flush();
    expect(bright.classList.contains("is-tilting")).toBe(true);

    pointerMove(dark, 550, 75);
    // Throttled: the old card is untouched until the frame runs.
    expect(bright.classList.contains("is-tilting")).toBe(true);
    frames.flush();
    expect(bright.classList.contains("is-tilting")).toBe(false);
    expect(bright.style.getPropertyValue("--rx")).toBe("");
    expect(dark.classList.contains("is-tilting")).toBe(true);

    // Pointer moved to the stage backing: no card under it, so tilt clears.
    pointerMove(document.getElementById("stage")!, 10, 10);
    frames.flush();
    expect(dark.classList.contains("is-tilting")).toBe(false);
    expect(dark.style.getPropertyValue("--ry")).toBe("");
  });

  it("tilts dark cards at 0.65x amplitude", async () => {
    await mountBoard();
    const bright = cardEl("ally:imag");
    const dark = cardEl("dmem:2");
    stubRect(bright, { left: 0, top: 0, width: 200, height: 300 });
    stubRect(dark, { left: 400, top: 0, width: 200, height: 300 });
    const frames = stubFrames();

    pointerMove(bright, 150, 75);
    frames.flush();
    expect(bright.style.getPropertyValue("--rx")).toBe("3.50deg");
    expect(bright.style.getPropertyValue("--ry")).toBe("3.50deg");

    pointerMove(dark, 550, 75);
    frames.flush();
    expect(dark.classList.contains("card--dark")).toBe(true);
    expect(dark.style.getPropertyValue("--px")).toBe("75.0%");
    expect(dark.style.getPropertyValue("--py")).toBe("25.0%");
    const darkTilt = (3.5 * 0.65).toFixed(2);
    expect(dark.style.getPropertyValue("--rx")).toBe(`${darkTilt}deg`);
    expect(dark.style.getPropertyValue("--ry")).toBe(`${darkTilt}deg`);
    // The dark card's amplitude is 65% of the 3.50deg bright-card tilt.
    expect(parseFloat(dark.style.getPropertyValue("--rx"))).toBeLessThan(3.5);
  });

  it("skips face-down cards and skips tilt entirely under reduced motion", async () => {
    const { dream } = await mountBoard();
    const frames = stubFrames();

    const downId = dream.snapshot.zones.visions[0]!;
    const down = cardEl(downId);
    expect(down.classList.contains("down")).toBe(true);
    stubRect(down, { left: 0, top: 0, width: 200, height: 300 });
    pointerMove(down, 150, 75);
    frames.flush();
    expect(down.classList.contains("is-tilting")).toBe(false);
    expect(down.style.getPropertyValue("--rx")).toBe("");

    const bright = cardEl("ally:imag");
    stubRect(bright, { left: 0, top: 0, width: 200, height: 300 });
    pointerMove(bright, 150, 75);
    frames.flush();
    expect(bright.classList.contains("is-tilting")).toBe(true);
    expect(frames.requestAnimationFrame).toHaveBeenCalledTimes(2);

    reducedMotionSpy(true);
    pointerMove(bright, 250, 75);
    frames.flush();
    expect(bright.classList.contains("is-tilting")).toBe(false);
    expect(bright.style.getPropertyValue("--rx")).toBe("");
    // Reduced motion never schedules a tilt frame.
    expect(frames.requestAnimationFrame).toHaveBeenCalledTimes(2);

    reducedMotionSpy(false);
    pointerMove(bright, 150, 75);
    frames.flush();
    expect(bright.classList.contains("is-tilting")).toBe(true);
  });

  it("classifies cards by current alignment and marks upgraded abilities", async () => {
    const { dream, sync } = await mountBoard();

    expect(cardEl("ally:imag").classList.contains("card--bright")).toBe(true);
    expect(cardEl("ally:imag").classList.contains("card--dark")).toBe(false);
    expect(cardEl("dmem:2").classList.contains("card--dark")).toBe(true);
    expect(cardEl("enemy:neighbor").classList.contains("card--dark")).toBe(true);
    expect(cardEl("loc:hell").classList.contains("card--dark")).toBe(true);
    expect(cardEl("loc:heaven").classList.contains("card--bright")).toBe(true);
    expect(cardEl(FEAR_CARD_ID).classList.contains("card--fear")).toBe(true);
    expect(cardEl("ability:fight").classList.contains("card--bright")).toBe(false);
    expect(cardEl("loc:hell").dataset.origTone).toBe("d");
    expect(cardEl("ally:imag").dataset.origTone).toBeUndefined();

    // Bright cards get the foil layer; dark cards do not.
    const ally = cardEl("ally:imag");
    expect(ally.querySelector(".material-foil")).not.toBeNull();
    expect(ally.querySelector(".material-foil")!.getAttribute("aria-hidden")).toBe("true");
    expect(cardEl("dmem:2").querySelector(".material-foil")).toBeNull();

    dream.state.abilities.fight.upgraded = true;
    sync();
    const fight = cardEl("ability:fight");
    expect(fight.classList.contains("actor--upgraded")).toBe(true);
    expect(fight.querySelector(".material-foil")).not.toBeNull();

    // Downgrading removes both the class and the shader.
    dream.state.abilities.fight.upgraded = false;
    sync();
    expect(fight.classList.contains("actor--upgraded")).toBe(false);
    expect(fight.querySelector(".material-foil")).toBeNull();
  });

  it("builds a three-pass collector foil (spectral ribbon, ridge diffraction, glare) inside .f", async () => {
    const { dream, sync } = await mountBoard();
    const foil = cardEl("ally:imag").querySelector<HTMLElement>(".material-foil")!;
    expect(foil.getAttribute("aria-hidden")).toBe("true");
    expect(foil.parentElement?.classList.contains("f")).toBe(true);
    expect(foil.closest(".bd")).toBeNull();

    const layers = Array.from(foil.querySelectorAll<HTMLElement>(".material-foil__layer"));
    expect(layers).toHaveLength(3);
    expect(layers.map((layer) => layer.className)).toEqual([
      "material-foil__layer material-foil__spectral",
      "material-foil__layer material-foil__ridge",
      "material-foil__layer material-foil__glare",
    ]);
    for (const layer of layers) {
      expect(layer.getAttribute("aria-hidden")).toBe("true");
      expect(layer.getAttribute("style") ?? "").toBe("");
    }

    // Re-syncing reconciles in place; upgraded abilities get the same layers.
    sync();
    sync();
    expect(foil.querySelectorAll(".material-foil__layer")).toHaveLength(3);
    dream.state.abilities.fight.upgraded = true;
    sync();
    const fightFoil = cardEl("ability:fight").querySelector<HTMLElement>(".material-foil")!;
    expect(fightFoil.querySelectorAll(".material-foil__layer")).toHaveLength(3);
    expect(fightFoil.querySelector(".material-foil__ridge")).not.toBeNull();
    expect(cardEl("dmem:2").querySelector(".material-foil__layer")).toBeNull();
  });

  it("ignores touch pointer moves for tilt while mouse/pen still drive the foil", async () => {
    await mountBoard();
    const ally = cardEl("ally:imag");
    stubRect(ally, { left: 100, top: 200, width: 200, height: 300 });
    const frames = stubFrames();
    const inner = ally.querySelector<HTMLElement>(".in")!;

    pointerMoveTyped(ally, 250, 275, "touch");
    expect(frames.requestAnimationFrame).not.toHaveBeenCalled();
    expect(ally.classList.contains("is-tilting")).toBe(false);
    expect(ally.style.getPropertyValue("--px")).toBe("");
    expect(inner.style.getPropertyValue("--px")).toBe("");

    pointerMoveTyped(ally, 250, 275, "mouse");
    expect(frames.requestAnimationFrame).toHaveBeenCalledTimes(1);
    frames.flush();
    expect(ally.classList.contains("is-tilting")).toBe(true);
    expect(ally.style.getPropertyValue("--px")).toBe("75.0%");
    expect(inner.style.getPropertyValue("--px")).toBe("75.0%");
  });
});

describe("mobile gyroscope shimmer", () => {
  it("never requests permission or registers a sensor listener on desktop setup clicks", async () => {
    stubMedia({ coarse: false });
    const requestPermission = vi.fn(() => "granted" as const);
    stubOrientation(requestPermission);
    const addSpy = vi.spyOn(window, "addEventListener");
    await mountBoard();
    const frames = stubFrames();

    addSetupTrigger("begin").click();
    addSetupTrigger("done").click();
    await flushPromises();

    expect(requestPermission).not.toHaveBeenCalled();
    expect(orientationCalls(addSpy)).toBe(0);
    expect(document.getElementById("stage")!.classList.contains("is-gyro")).toBe(false);

    fireOrientation(30, -30);
    frames.flush();
    expect(frames.requestAnimationFrame).not.toHaveBeenCalled();
    const ally = cardEl("ally:imag");
    expect(ally.classList.contains("is-tilting")).toBe(false);
    expect(ally.style.getPropertyValue("--px")).toBe("");
  });

  it("opts in on touch from a setup gesture, clamps/lerps into foil tilt, survives a reset and tears down on destroy", async () => {
    stubMedia({ coarse: true });
    const requestPermission = vi.fn(async () => "granted" as const);
    stubOrientation(requestPermission);
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");
    const { ctx } = await mountBoard();
    const stage = document.getElementById("stage")!;
    const frames = stubFrames();
    const ally = cardEl("ally:imag");
    const allyInner = ally.querySelector<HTMLElement>(".in")!;
    const spectral = ally.querySelector<HTMLElement>(".material-foil__spectral")!;
    const ridge = ally.querySelector<HTMLElement>(".material-foil__ridge")!;
    const glare = ally.querySelector<HTMLElement>(".material-foil__glare")!;

    addSetupTrigger("begin").click();
    await flushPromises();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(orientationCalls(addSpy)).toBe(1);
    expect(stage.classList.contains("is-gyro")).toBe(true);
    // No sample yet: nothing has moved and no frame is spinning.
    expect(ally.classList.contains("is-tilting")).toBe(false);
    expect(frames.requestAnimationFrame).not.toHaveBeenCalled();

    // Over-range beta/gamma must clamp to ±45° (normalized ±1).
    fireOrientation(90, -90);
    expect(frames.requestAnimationFrame).toHaveBeenCalledTimes(1);
    expect(frames.pending()).toBe(1);

    // First frame eases toward the target instead of snapping to it.
    frames.flush();
    const firstPx = parseFloat(ally.style.getPropertyValue("--px"));
    expect(firstPx).toBeLessThan(50);
    expect(firstPx).toBeGreaterThan(10);
    expect(ally.classList.contains("is-tilting")).toBe(true);
    expect(ally.classList.contains("is-gyro")).toBe(true);
    expect(allyInner.style.getPropertyValue("--px")).toBe(ally.style.getPropertyValue("--px"));
    expect(allyInner.style.getPropertyValue("--rx")).toBe(ally.style.getPropertyValue("--rx"));
    expect(spectral.style.getPropertyValue("--px")).toBe(ally.style.getPropertyValue("--px"));
    expect(ridge.style.getPropertyValue("--ry")).toBe(ally.style.getPropertyValue("--ry"));

    // Let the lerp settle: pan reaches 10%/90% and tilt -11.2° (clamped, 0.8×).
    for (let index = 0; index < 80; index += 1) frames.flush();
    expect(ally.style.getPropertyValue("--px")).toBe("10.0%");
    expect(ally.style.getPropertyValue("--py")).toBe("90.0%");
    expect(ally.style.getPropertyValue("--rx")).toBe("-11.20deg");
    expect(ally.style.getPropertyValue("--ry")).toBe("-11.20deg");
    expect(spectral.style.getPropertyValue("--py")).toBe("90.0%");
    expect(glare.style.getPropertyValue("--px")).toBe("10.0%");
    expect(frames.pending()).toBe(0);
    // Non-foil cards never receive gyro tilt (still pointer-only).
    expect(cardEl("dmem:2").classList.contains("is-tilting")).toBe(false);
    expect(cardEl("dmem:2").style.getPropertyValue("--px")).toBe("");

    // A dream starts with a board reset right after the setup click: the loop
    // and the values clear, but the sensor stays on.
    materialityLayer.onReset?.(ctx);
    expect(orientationCalls(addSpy) - orientationCalls(removeSpy)).toBe(1);
    expect(stage.classList.contains("is-gyro")).toBe(true);
    expect(ally.classList.contains("is-tilting")).toBe(false);
    expect(ally.classList.contains("is-gyro")).toBe(false);
    expect(ally.style.getPropertyValue("--px")).toBe("");
    expect(allyInner.style.getPropertyValue("--rx")).toBe("");
    expect(spectral.style.getPropertyValue("--px")).toBe("");
    expect(frames.pending()).toBe(0);

    // The next tilt drives the fresh board without another gesture or prompt.
    fireOrientation(45, 45);
    for (let index = 0; index < 80; index += 1) frames.flush();
    expect(ally.style.getPropertyValue("--px")).toBe("90.0%");
    addSetupTrigger("done").click();
    await flushPromises();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(orientationCalls(addSpy)).toBe(2);
    expect(stage.classList.contains("is-gyro")).toBe(true);

    // Destroy removes the sensor listener and the document gesture hook.
    materialityLayer.destroy?.();
    expect(orientationCalls(removeSpy)).toBe(2);
    expect(stage.classList.contains("is-gyro")).toBe(false);
    addSetupTrigger("begin").click();
    await flushPromises();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(orientationCalls(addSpy)).toBe(2);
    fireOrientation(30, 30);
    frames.flush();
    expect(ally.style.getPropertyValue("--px")).toBe("");
  });

  it("honours a permission prompt that is still open when the board replaces the setup", async () => {
    stubMedia({ coarse: true });
    let answer!: (result: "granted") => void;
    const requestPermission = vi.fn(
      () => new Promise<"granted" | "denied">((resolvePrompt) => (answer = resolvePrompt)),
    );
    stubOrientation(requestPermission);
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");
    const { ctx } = await mountBoard();
    const frames = stubFrames();

    addSetupTrigger("begin").click();
    materialityLayer.onReset?.(ctx);
    expect(orientationCalls(addSpy)).toBe(0);
    answer("granted");
    await flushPromises();
    expect(orientationCalls(addSpy)).toBe(1);
    expect(document.getElementById("stage")!.classList.contains("is-gyro")).toBe(true);
    fireOrientation(45, 45);
    for (let index = 0; index < 80; index += 1) frames.flush();
    expect(cardEl("ally:imag").style.getPropertyValue("--px")).toBe("90.0%");

    // An answer after teardown must not start the sensor.
    materialityLayer.destroy?.();
    materialityLayer.init?.(ctx);
    addSetupTrigger("done").click();
    expect(requestPermission).toHaveBeenCalledTimes(2);
    materialityLayer.destroy?.();
    answer("granted");
    await flushPromises();
    expect(orientationCalls(addSpy)).toBe(1);
    expect(orientationCalls(removeSpy)).toBe(1);
  });

  it("respects prefers-reduced-motion at opt-in and when it toggles at runtime", async () => {
    const media = stubMedia({ coarse: true, reduced: true });
    const requestPermission = vi.fn(async () => "granted" as const);
    stubOrientation(requestPermission);
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");
    await mountBoard();
    const frames = stubFrames();
    addSetupTrigger("begin").click();
    await flushPromises();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(orientationCalls(addSpy)).toBe(0);
    expect(document.getElementById("stage")!.classList.contains("is-gyro")).toBe(false);

    // Motion becomes welcome: the still-unprompted visitor must click again.
    media.setReduced(false);
    addSetupTrigger("done").click();
    await flushPromises();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(orientationCalls(addSpy)).toBe(1);

    fireOrientation(45, 45);
    for (let index = 0; index < 80; index += 1) frames.flush();
    const ally = cardEl("ally:imag");
    expect(ally.classList.contains("is-tilting")).toBe(true);
    expect(ally.style.getPropertyValue("--px")).toBe("90.0%");
    expect(ally.style.getPropertyValue("--py")).toBe("90.0%");
    expect(ally.style.getPropertyValue("--ry")).toBe("11.20deg");

    // Reducing motion at runtime tears the sensor down and clears the foil.
    media.setReduced(true);
    expect(orientationCalls(removeSpy)).toBe(1);
    expect(ally.classList.contains("is-tilting")).toBe(false);
    expect(ally.classList.contains("is-gyro")).toBe(false);
    expect(ally.style.getPropertyValue("--px")).toBe("");
    expect(frames.pending()).toBe(0);
    fireOrientation(45, 45);
    frames.flush();
    expect(ally.style.getPropertyValue("--px")).toBe("");

    // Motion returns: the granted permission resumes without another prompt.
    media.setReduced(false);
    expect(orientationCalls(addSpy)).toBe(2);
    fireOrientation(45, 45);
    for (let index = 0; index < 80; index += 1) frames.flush();
    expect(ally.style.getPropertyValue("--px")).toBe("90.0%");
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it("handles declined permission and a missing/rejecting sensor API without listening or throwing", async () => {
    stubMedia({ coarse: true });
    const requestPermission = vi.fn(async () => "denied" as const);
    stubOrientation(requestPermission);
    const addSpy = vi.spyOn(window, "addEventListener");
    const { ctx } = await mountBoard();
    const frames = stubFrames();
    const stage = document.getElementById("stage")!;

    addSetupTrigger("begin").click();
    await flushPromises();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(orientationCalls(addSpy)).toBe(0);
    expect(stage.classList.contains("is-gyro")).toBe(false);
    // Declining is remembered for the session: no nagging re-prompt.
    addSetupTrigger("done").click();
    await flushPromises();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(orientationCalls(addSpy)).toBe(0);

    // A rejecting prompt behaves like a decline.
    materialityLayer.destroy?.();
    const rejecting = vi.fn(async () => {
      throw new Error("blocked by policy");
    });
    stubOrientation(rejecting);
    materialityLayer.init?.(ctx);
    addSetupTrigger("begin").click();
    await flushPromises();
    expect(rejecting).toHaveBeenCalledTimes(1);
    expect(orientationCalls(addSpy)).toBe(0);
    expect(stage.classList.contains("is-gyro")).toBe(false);

    // Missing DeviceOrientationEvent → unavailable, no listener, no frame.
    materialityLayer.destroy?.();
    removeOrientationConstructor();
    materialityLayer.init?.(ctx);
    addSetupTrigger("done").click();
    await flushPromises();
    expect(orientationCalls(addSpy)).toBe(0);
    expect(stage.classList.contains("is-gyro")).toBe(false);
    fireOrientation(45, 45);
    frames.flush();
    expect(frames.requestAnimationFrame).not.toHaveBeenCalled();
    expect(cardEl("ally:imag").style.getPropertyValue("--px")).toBe("");
  });
});

describe("3.2 three-stage rest visuals", () => {
  it("marks rest-3, rest-2 and rest-1 with eyes, pills and awake pips without duplicates", async () => {
    const { dream, sync } = await mountBoard();
    const fightId = "ability:fight";
    const helpId = "ability:help";
    const fight = cardEl(fightId);
    const help = cardEl(helpId);

    // Rest 0 & playable: awake star pip, no rest classes.
    expect(fight.classList.contains("actor--awake")).toBe(true);
    expect(fight.querySelector(".actor-ready-pip")).not.toBeNull();
    expect(fight.querySelector(".actor-ready-pip")!.getAttribute("aria-hidden")).toBe("true");
    expect(fight.classList.contains("actor--rest-1")).toBe(false);
    expect(fight.classList.contains("actor--rest-2")).toBe(false);
    expect(document.querySelectorAll("#stage .actor-ready-pip")).toHaveLength(6);

    dream.setActorRest(fightId, 2);
    dream.setActorRest(helpId, 1);
    sync();

    expect(fight.classList.contains("actor--rest-2")).toBe(true);
    expect(fight.classList.contains("actor--rest-1")).toBe(false);
    expect(fight.classList.contains("actor--awake")).toBe(false);
    expect(fight.querySelector(".actor-ready-pip")).toBeNull();
    const fightStatus = fight.querySelector<HTMLElement>(".actor-status")!;
    expect(fightStatus).not.toBeNull();
    expect(fightStatus.dataset.restStage).toBe("2");
    expect(fightStatus.classList.contains("actor-status--rest-2")).toBe(true);
    expect(fightStatus.getAttribute("aria-hidden")).toBe("true");
    expect(fightStatus.querySelector(".actor-eye-svg--closed")).not.toBeNull();
    expect(fightStatus.querySelector(".actor-eye")!.getAttribute("aria-hidden")).toBe("true");
    const fightPill = fightStatus.querySelector<HTMLElement>(".actor-rest-pill")!;
    expect(fightPill.textContent).toBe("Rests 2");
    expect(fightPill.getAttribute("aria-hidden")).toBe("true");
    // Board-owned data stays authoritative.
    expect(fight.dataset.rest).toBe("2");
    expect(fight.getAttribute("aria-label")).toContain("Resting for 2 more rounds.");

    expect(help.classList.contains("actor--rest-1")).toBe(true);
    expect(help.classList.contains("actor--rest-2")).toBe(false);
    expect(help.querySelector(".actor-ready-pip")).toBeNull();
    const helpStatus = help.querySelector<HTMLElement>(".actor-status")!;
    expect(helpStatus.dataset.restStage).toBe("1");
    expect(helpStatus.classList.contains("actor-status--rest-1")).toBe(true);
    expect(helpStatus.querySelector(".actor-eye-svg--half")).not.toBeNull();
    expect(helpStatus.querySelector(".actor-rest-pill")!.textContent).toBe("Wakes Next");

    // Repeated syncs reconcile in place: one status, one eye, one pill per actor.
    sync();
    sync();
    sync();
    expect(document.querySelectorAll("#stage .actor-status")).toHaveLength(2);
    expect(fight.querySelectorAll(".actor-status")).toHaveLength(1);
    expect(fight.querySelectorAll(".actor-eye")).toHaveLength(1);
    expect(fight.querySelectorAll(".actor-rest-pill")).toHaveLength(1);
    expect(fight.querySelectorAll(".actor-ready-pip")).toHaveLength(0);

    // Rest 3 has its own deepest tier, class and label.
    dream.setActorRest("ability:run", 3);
    sync();
    const run = cardEl("ability:run");
    expect(run.classList.contains("actor--rest-3")).toBe(true);
    expect(run.classList.contains("actor--rest-2")).toBe(false);
    expect(run.dataset.rest).toBe("3");
    expect(run.getAttribute("aria-label")).toContain("Resting for 3 more rounds.");
    const runStatus = run.querySelector<HTMLElement>(".actor-status")!;
    expect(runStatus.dataset.restStage).toBe("3");
    expect(runStatus.classList.contains("actor-status--rest-3")).toBe(true);
    expect(runStatus.querySelector(".actor-rest-pill")!.textContent).toBe("Rests 3");

    // Waking restores the ready pip and removes all stale overlays/classes.
    dream.setActorRest(fightId, 0);
    dream.setActorRest(helpId, 0);
    dream.setActorRest("ability:run", 0);
    sync();
    expect(fight.classList.contains("actor--rest-2")).toBe(false);
    expect(fight.classList.contains("actor--rest-1")).toBe(false);
    expect(run.classList.contains("actor--rest-3")).toBe(false);
    expect(fight.classList.contains("actor--awake")).toBe(true);
    expect(fight.querySelector(".actor-status")).toBeNull();
    expect(fight.querySelector(".actor-ready-pip")).not.toBeNull();
    expect(document.querySelectorAll("#stage .actor-status")).toHaveLength(0);
    expect(document.querySelectorAll("#stage .actor-ready-pip")).toHaveLength(6);
  });

  it("treats recruited allies as actor cards and omits the pip when unavailable", async () => {
    const { dream, sync } = await mountBoard();
    dream.zones.recruitAllyFromScene("ally:imag", null);
    dream.setActorRest("ally:imag", 1);
    sync();

    const ally = cardEl("ally:imag");
    expect(ally.dataset.actor).toBe("ally");
    expect(ally.classList.contains("card--bright")).toBe(true);
    expect(ally.classList.contains("actor--rest-1")).toBe(true);
    expect(ally.querySelector(".actor-rest-pill")!.textContent).toBe("Wakes Next");

    // A ready but unplayable ability is not "awake": no star pip.
    for (const id of [...dream.snapshot.zones.scene]) {
      dream.zones.returnToVisions(id, { shuffle: false, fresh: true });
    }
    dream.setActorRest("ally:imag", 0);
    sync();
    const fight = cardEl("ability:fight");
    expect(fight.dataset.rest).toBe("0");
    expect(fight.dataset.playable).toBe("false");
    expect(fight.classList.contains("actor--awake")).toBe(false);
    expect(fight.querySelector(".actor-ready-pip")).toBeNull();
    expect(ally.classList.contains("actor--rest-1")).toBe(false);
    expect(ally.querySelector(".actor-status")).toBeNull();
  });
});

describe("3.3 value-delta ghosts and alteration badges", () => {
  it("shows a struck-through original weight and -2 tag for Business Partner drains", async () => {
    const { dream, sync } = await mountBoard();
    const ally = cardEl("ally:imag");
    expect(ally.querySelector(".material-overlay")).toBeNull();

    const live = dream.zones.card("ally:imag")!;
    expect(live.orig.v).toBe(2);
    live.v = 0;
    live.altered.drained = true;
    sync();

    expect(ally.querySelector(".val")!.textContent).toBe("0");
    const overlay = ally.querySelector<HTMLElement>(".material-overlay")!;
    expect(overlay).not.toBeNull();
    expect(overlay.parentElement).toBe(ally.querySelector(".in"));
    expect(overlay.getAttribute("aria-hidden")).toBe("true");
    expect(ally.querySelector(".hd .val-orig-ghost")).toBeNull(); // never disturbs .hd flex layout
    expect(ally.querySelector(".bd .material-overlay")).toBeNull();

    const ghost = ally.querySelector<HTMLElement>(".val-orig-ghost")!;
    expect(ghost.textContent).toBe("2");
    expect(ghost.getAttribute("aria-hidden")).toBe("true");
    expect(ghost.dataset.origV).toBe("2");
    const pill = ally.querySelector<HTMLElement>(".material-pill--drained")!;
    expect(pill.textContent).toBe("-2");
    expect(pill.getAttribute("aria-hidden")).toBe("true");
    expect(ally.querySelector(".material-pill--pacified")).toBeNull();
    expect(ally.querySelector(".material-pill--transmuted")).toBeNull();
    // Brightness/foil survived the face rebuild caused by the value change.
    expect(ally.classList.contains("card--bright")).toBe(true);
    expect(ally.querySelector(".material-foil")).not.toBeNull();
    expect(cardEl("dmem:2").querySelector(".material-overlay")).toBeNull();

    sync();
    sync();
    expect(ally.querySelectorAll(".val-orig-ghost")).toHaveLength(1);
    expect(ally.querySelectorAll(".material-pill")).toHaveLength(1);

    // Clearing the alteration reconciles the overlay away.
    live.v = live.orig.v;
    live.altered.drained = false;
    sync();
    expect(ally.querySelector(".material-overlay")).toBeNull();
    expect(ally.querySelector(".val-orig-ghost")).toBeNull();
    expect(ally.querySelector(".material-pill")).toBeNull();
  });

  it("always shows the literal -2 drained tag even when the observed value drop is not 2", async () => {
    const { dream, sync } = await mountBoard();
    const live = dream.zones.card("ally:imag")!;
    live.orig.v = 6;
    live.v = 2;
    live.altered.drained = true;
    sync();

    const ally = cardEl("ally:imag");
    expect(ally.querySelector(".val")!.textContent).toBe("2");
    expect(ally.querySelector<HTMLElement>(".val-orig-ghost")!.textContent).toBe("6");
    expect(ally.querySelector<HTMLElement>(".material-pill--drained")!.textContent).toBe("-2");
  });

  it("shows Pacified for zeroed dark cards from Make Peace / Favorite Toy", async () => {
    const { dream, sync } = await mountBoard();
    const live = dream.zones.card("dmem:2")!;
    expect(live.orig.v).toBe(3);
    live.v = 0;
    live.altered.pacified = true;
    sync();

    const card = cardEl("dmem:2");
    expect(card.classList.contains("card--dark")).toBe(true);
    expect(card.querySelector(".val")!.textContent).toBe("0");
    expect(card.querySelector<HTMLElement>(".val-orig-ghost")!.textContent).toBe("3");
    const pill = card.querySelector<HTMLElement>(".material-pill--pacified")!;
    expect(pill.textContent).toBe("Pacified");
    expect(pill.getAttribute("aria-hidden")).toBe("true");
    expect(card.querySelector(".material-pill--drained")).toBeNull();
    expect(card.querySelector(".material-pill--transmuted")).toBeNull();
  });

  it("shows the prism rim and New Light badge for Imaginary Friend transmutations", async () => {
    const { dream, sync } = await mountBoard();
    const live = dream.zones.card("dmem:2")!;
    live.kind = "bmem";
    live.altered.transmuted = true;
    // Value is unchanged: New Light must still appear, with no value ghost.
    sync();

    const card = cardEl("dmem:2");
    expect(card.dataset.kind).toBe("bmem");
    expect(card.classList.contains("card--transmuted")).toBe(true);
    expect(card.classList.contains("card--bright")).toBe(true);
    expect(card.classList.contains("card--dark")).toBe(false);
    expect(card.querySelector(".val")!.textContent).toBe("3");
    expect(card.querySelector(".val-orig-ghost")).toBeNull();
    const pill = card.querySelector<HTMLElement>(".material-pill--transmuted")!;
    expect(pill.textContent).toBe("New Light");
    expect(pill.getAttribute("aria-hidden")).toBe("true");
    expect(card.querySelector(".material-foil")).not.toBeNull();

    // A reset of the flag removes the prism class and the badge.
    live.kind = "dmem";
    live.altered.transmuted = false;
    sync();
    expect(card.classList.contains("card--transmuted")).toBe(false);
    expect(card.classList.contains("card--bright")).toBe(false);
    expect(card.classList.contains("card--dark")).toBe(true);
    expect(card.querySelector(".material-overlay")).toBeNull();
  });

  it("leaves a clean snapshot untouched and never adds .card elements to the stage", async () => {
    const { dream, board, ctx, sync } = await mountBoard();
    const beforeCount = document.querySelectorAll("#stage .card").length;
    expect(beforeCount).toBe(58);

    dream.setActorRest("ability:fight", 2);
    dream.state.abilities.help.upgraded = true;
    dream.zones.card("ally:imag")!.altered.transmuted = true;
    const live = dream.zones.card("dmem:2")!;
    live.v = 0;
    live.altered.pacified = true;
    const snapshot = dream.snapshot;
    const snapshotJson = JSON.stringify(snapshot);
    sync(snapshot);
    sync(snapshot);

    const frames = stubFrames();
    const ally = cardEl("ally:imag");
    stubRect(ally, { left: 0, top: 0, width: 200, height: 300 });
    pointerMove(ally, 150, 75);
    frames.flush();
    pointerLeave(document.getElementById("stage")!);
    materialityLayer.onSync?.(snapshot, ctx);
    materialityLayer.onSync?.(snapshot, ctx);
    board.sync(snapshot);

    // The layer is read-only: identical JSON before and after every hook.
    expect(JSON.stringify(snapshot)).toBe(snapshotJson);
    expect(document.querySelectorAll("#stage .card").length).toBe(beforeCount);

    const overlays = document.querySelectorAll(
      "#stage .material-foil, #stage .material-fear, #stage .material-overlay, #stage .actor-status, #stage .actor-ready-pip",
    );
    expect(overlays.length).toBeGreaterThan(0);
    for (const node of overlays) {
      expect(node.getAttribute("aria-hidden")).toBe("true");
      expect(node.classList.contains("card")).toBe(false);
    }
    expect(document.querySelectorAll("#stage .bd .material-overlay")).toHaveLength(0);
  });
});

describe("3.1 YOUR WORST FEAR escalation", () => {
  it("adds one void overlay and data-fear-stage 1 → 2 → 3 as appearances escalate", async () => {
    const { dream, sync } = await mountBoard();
    const base = dream.snapshot;

    // No fear in the opening scene: fear card exists but has no escalation.
    expect(cardEl(FEAR_CARD_ID).classList.contains("card--fear")).toBe(true);
    expect(cardEl(FEAR_CARD_ID).dataset.fearStage).toBeUndefined();
    expect(document.querySelectorAll("#stage .material-fear")).toHaveLength(0);

    const stages: [number, number, string][] = [
      [1, 15, "1"],
      [2, 17, "2"],
      [3, 19, "3"],
    ];
    let last: DreamSnapshot | null = null;
    for (const [appearances, value, stage] of stages) {
      const snap = fearSnapshot(base, appearances, value);
      last = snap;
      sync(snap);

      const fear = cardEl(FEAR_CARD_ID);
      expect(fear.classList.contains("down")).toBe(false);
      expect(fear.classList.contains("card--fear")).toBe(true);
      expect(fear.dataset.fearStage).toBe(stage);
      const overlays = fear.querySelectorAll<HTMLElement>(".material-fear");
      expect(overlays).toHaveLength(1);
      const overlay = overlays[0]!;
      expect(overlay.getAttribute("data-fear-stage")).toBe(stage);
      expect(overlay.getAttribute("aria-hidden")).toBe("true");
      expect(overlay.parentElement?.classList.contains("f")).toBe(true);
      expect(overlay.closest(".bd")).toBeNull();
      expect(fear.querySelector(".bd")).not.toBeNull();
      const core = overlay.querySelector<HTMLElement>(".fear-void-core")!;
      const fractures = overlay.querySelector<HTMLElement>(".fear-fracture-overlay")!;
      expect(core.getAttribute("data-fear-stage")).toBe(stage);
      expect(core.getAttribute("aria-hidden")).toBe("true");
      expect(fractures.getAttribute("data-fear-stage")).toBe(stage);
      expect(fractures.getAttribute("aria-hidden")).toBe("true");
      expect(fractures.querySelectorAll(".fear-fracture-line").length).toBeGreaterThan(4);
    }

    // Re-syncing the same stage is idempotent (no duplicate overlays).
    sync(last!);
    sync(last!);
    expect(cardEl(FEAR_CARD_ID).querySelectorAll(".material-fear")).toHaveLength(1);

    // The fear leaves the scene: escalation markup and attribute disappear.
    sync(base);
    expect(cardEl(FEAR_CARD_ID).dataset.fearStage).toBeUndefined();
    expect(cardEl(FEAR_CARD_ID).querySelector(".material-fear")).toBeNull();
    expect(document.querySelectorAll("#stage .material-fear")).toHaveLength(0);
  });

  it("falls back to card.v (15/17/19) when appearances are unavailable and clamps to stage 3", async () => {
    const { dream, sync } = await mountBoard();
    const base = dream.snapshot;

    sync(fearSnapshot(base, 0, 17));
    expect(cardEl(FEAR_CARD_ID).dataset.fearStage).toBe("2");
    expect(document.querySelectorAll("#stage .material-fear")).toHaveLength(1);

    sync(fearSnapshot(base, 0, 19));
    expect(cardEl(FEAR_CARD_ID).dataset.fearStage).toBe("3");

    sync(fearSnapshot(base, 4, 19));
    expect(cardEl(FEAR_CARD_ID).dataset.fearStage).toBe("3");
    expect(document.querySelectorAll("#stage .material-fear")).toHaveLength(1);
  });
});

describe("spec-materiality.css contract", () => {
  const css = readFileSync(CSS_PATH, "utf8");
  const atmosphereCss = readFileSync(ATMOSPHERE_CSS_PATH, "utf8");
  const ornaments = stageOrnamentsMarkup();

  it("tilts .in only while actively tilting, guards .down, and keeps the Board placement transform free", () => {
    expect(css).toContain(
      "transform: perspective(750px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg));",
    );
    expect(css).toContain("#stage .card.is-tilting:not(.static):not(.down) > .in");
    expect(css).not.toMatch(/\.card\s*\{[^}]*transform\s*:/);
    expect(css).toContain("mix-blend-mode: screen");
    expect(css).toContain("rgba(255, 251, 235, 0.32)");
    expect(css).toContain("rgba(9, 9, 18, 0.88)");
    expect(css).toContain("rgba(5, 6, 20, 0.55)");
    expect(css).not.toMatch(/#000(?:000)?\b/i);
    expect(css).not.toMatch(/rgba?\(\s*0\s*,\s*0\s*,\s*0/);
    expect(css).not.toMatch(/:\s*black\b/i);
  });

  it("dims rest-2/rest-1 on leaf faces only (3D-safe) and respects reduced motion", () => {
    // Rest dimming lives on `.f`/`.k` leaves: the card itself stays neutral so
    // preserve-3d is not flattened and the eye/pill overlay keeps full ink.
    const cardReset = css.match(
      /#stage \.card\.actor--rest-2:not\(\.dim\),\s*#stage \.card\.actor--rest-1:not\(\.dim\)\s*\{([^}]*)\}/,
    );
    expect(cardReset).not.toBeNull();
    expect(cardReset![1]).toMatch(/opacity:\s*1\s*;/);
    expect(cardReset![1]).toMatch(/filter:\s*none\s*;/);
    // No card-level rest rule may carry the old dimming again.
    expect(css).not.toMatch(
      /#stage \.card\.actor--rest-[12]:not\(\.dim\)\s*\{\s*(?:opacity:\s*0\.|filter:\s*saturate)/,
    );

    for (const tier of ["rest-2", "rest-1"]) {
      expect(css).toContain(`#stage .card.actor--${tier}:not(.dim) > .in > .f,`);
      expect(css).toContain(`#stage .card.actor--${tier}:not(.dim) > .in > .k {`);
    }
    expect(css).toContain("#stage .card.actor--rest-2:not(.dim) > .in > .f,\n#stage .card.actor--rest-2:not(.dim) > .in > .k {\n  opacity: 0.48;\n  filter: saturate(0.35) drop-shadow(0 6px 8px rgba(5, 7, 25, 0.5));");
    expect(css).toContain("#stage .card.actor--rest-1:not(.dim) > .in > .f,\n#stage .card.actor--rest-1:not(.dim) > .in > .k {\n  opacity: 0.74;\n  filter: saturate(0.75) drop-shadow(0 6px 8px rgba(5, 7, 25, 0.5));");
    expect(css).toContain("#stage .card.actor--rest-1:not(.dim) > .in > .f {\n  border-color: rgba(250, 204, 21, 0.45);");
    expect(css).not.toContain("actor--rest-1:not(.dim) > .in > .f,\n#stage .card.actor--rest-1:not(.dim) > .in > .k {\n  border-color");
    expect(css).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(css).toContain("material-fear-breathe 4s");

    // Rest-wake is a pre-painted halo on the card's ::after; only opacity
    // moves. The old leaf animation that repainted border-color/box-shadow is
    // gone, and candidates keep sole ownership of their own ::after ring.
    const wakeRule = css.match(
      /#stage \.card\.actor--rest-1:not\(\.dim\):not\(\.cand\):not\(:focus-visible\)::after\s*\{([^}]*)\}/,
    )?.[1];
    expect(wakeRule).toContain("box-shadow:");
    expect(wakeRule).toContain("opacity: 0.82;");
    expect(wakeRule).toContain("pointer-events: none;");
    expect(css).toContain(
      "#stage .card.actor--rest-1:not(.dim):not(.cand):not(:focus-visible)::after {\n    animation: material-rest-wake 2.2s ease-in-out infinite alternate;",
    );
    expect(css).not.toMatch(
      /#stage \.card\.actor--rest-1:not\(\.dim\):not\(:focus-visible\) > \.in > \.f\s*\{[^}]*animation:/,
    );
    const wakeFrames = css.match(/@keyframes material-rest-wake\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(wakeFrames).toContain("opacity:");
    expect(wakeFrames).not.toContain("box-shadow");
    expect(wakeFrames).not.toContain("border-color");
  });

  it("animates the transmuted prism conic border on the GPU compositor and holds it still under reduced motion", () => {
    const prismBefore = css.match(/\.material-prism::before\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(prismBefore).toContain("background: conic-gradient(");
    expect(css).toMatch(
      /@keyframes prism-spin\s*\{\s*from\s*\{\s*transform:\s*rotate\(0deg\);\s*\}\s*to\s*\{\s*transform:\s*rotate\(360deg\);\s*\}\s*\}/,
    );

    const prismMotion = css.indexOf("animation: prism-spin 5s linear infinite;");
    expect(prismMotion).toBeGreaterThan(-1);
    const prismMotionMedia = css.lastIndexOf("@media (prefers-reduced-motion: no-preference)", prismMotion);
    expect(prismMotionMedia).toBeGreaterThan(-1);
    expect(css.slice(prismMotionMedia, prismMotion)).toContain(
      ".card--transmuted:not(.down) .material-prism::before",
    );

    const prismReduce = css.match(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.card--transmuted:not\(\.down\) \.material-prism::before\s*\{([^}]*)\}/,
    )?.[1];
    expect(prismReduce).toContain("animation: none;");
  });

  it("registers typed non-inheriting tilt and pan custom properties without CPU-painted --spin", () => {
    const registrations: [string, string, string][] = [
      ["--rx", "<angle>", "0deg"],
      ["--ry", "<angle>", "0deg"],
      ["--px", "<percentage>", "50%"],
      ["--py", "<percentage>", "50%"],
    ];
    for (const [name, syntax, initial] of registrations) {
      const rule = css.match(new RegExp(`@property\\s+${name}\\s*\\{([^}]*)\\}`));
      expect(rule, `${name} @property`).not.toBeNull();
      const body = rule![1]!;
      expect(body).toContain(`syntax: "${syntax}"`);
      expect(body).toMatch(/inherits:\s*false/);
      expect(body).toContain(`initial-value: ${initial}`);
    }
    expect(css).not.toContain("@property --spin");
  });

  it("layers a color-dodge spectral ribbon, counter-rotated overlay ridge and screen glare under the reading plates", () => {
    expect(css).toContain("mix-blend-mode: color-dodge");
    expect(css).toContain("mix-blend-mode: overlay");
    expect(css).toContain("mix-blend-mode: screen");
    expect(css).toContain("repeating-linear-gradient");
    expect(css).toContain("mask-image: radial-gradient(");
    expect(css).toContain("transform: rotate(calc(var(--ry, 0deg) * -1.5)) scale(1.1);");
    // Foil passes live at z-index 3, beneath `.hd`/`.bd` (z-index 4).
    expect(css).toMatch(/\.material-foil__layer\s*\{[^}]*z-index:\s*3\s*;/);
    expect(css).not.toMatch(/\.material-foil__layer\s*\{[^}]*z-index:\s*(?:[4-9]|\d{2,})\s*;/);
    expect(css).toMatch(/\.material-foil\s*\{[^}]*\}/);
    const wrapperRule = css.match(/\.material-foil\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(wrapperRule).not.toContain("z-index");
    expect(wrapperRule).not.toContain("opacity");
    expect(wrapperRule).not.toContain("transform");
  });

  it("runs the foil idle sweep via GPU-only keyframes under reduced-motion:no-preference and pauses it while tilting", () => {
    const motionStart = css.indexOf("@media (prefers-reduced-motion: no-preference)");
    expect(motionStart).toBeGreaterThan(-1);
    expect(css.indexOf("animation: material-foil-sweep 9s ease-in-out infinite alternate;")).toBeGreaterThan(
      motionStart,
    );
    expect(css.indexOf("animation: material-foil-ridge-drift 11s ease-in-out infinite alternate;")).toBeGreaterThan(
      motionStart,
    );
    expect(css.indexOf("animation: material-foil-glare 7.5s ease-in-out infinite alternate;")).toBeGreaterThan(
      motionStart,
    );
    expect(css).toContain("animation-play-state: paused");
    const sweepFrames = css.match(/@keyframes material-foil-sweep\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(sweepFrames).toContain("translate:");
    expect(sweepFrames).toContain("rotate:");
    expect(sweepFrames).not.toContain("--spin");
    expect(css).toContain(".card.is-tilting .material-foil__spectral");
    expect(css).toContain(".card.is-tilting .material-foil__ridge");
    expect(css).toContain(".card.is-tilting .material-foil__glare");
  });

  it("mounts film grain, a sky wash and a round-driven astrolabe behind the card plane", () => {
    expect(ornaments).toContain('class="film-grain"');
    expect(ornaments).toContain('class="sky-wash"');
    expect(ornaments).toContain('class="astrolabe"');
    expect(ornaments).toContain('class="atmo-bloom"');
    expect(ornaments).toContain("astrolabe__moon");
    expect(atmosphereCss).toContain("feTurbulence");
    expect(atmosphereCss).toContain("%23grain");
    expect(atmosphereCss).toContain("rotate: var(--astro-rot, 0deg)");
    expect(atmosphereCss).toContain("rotate 1100ms var(--spring-flip)");
    expect(atmosphereCss).not.toContain("astrolabe-spin");
    expect(atmosphereCss).toContain("--sky-glow");
    expect(atmosphereCss).toContain("vector-effect: non-scaling-stroke");
    expect(atmosphereCss).not.toContain("atmo-bloom-breathe");
    expect(atmosphereCss).not.toContain("film-grain-jitter");
    expect(atmosphereCss).not.toContain("mix-blend-mode");
    expect(atmosphereCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(atmosphereCss).toContain("var(--atmo-c");
  });

  it("pre-paints candidate, rest-wake and contest-warning halos and animates only opacity", () => {
    const stylesCss = readFileSync(STYLES_CSS_PATH, "utf8");
    const readabilityCss = readFileSync(READABILITY_CSS_PATH, "utf8");

    // Candidate: the old box-shadow keyframes are gone; the stage ring paints
    // its shadow once and pulses opacity through cand-pulse-gpu.
    expect(stylesCss).not.toMatch(/@keyframes\s+cand-pulse\s*\{/);
    expect(stylesCss).not.toContain("animation: cand-pulse 1.15s");
    const candFrames =
      stylesCss.match(/@keyframes cand-pulse-gpu\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(candFrames).toContain("opacity:");
    expect(candFrames).not.toContain("box-shadow");
    const candRule = stylesCss.match(/#stage \.card\.cand::after\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(candRule).toContain("box-shadow:");
    expect(candRule).toContain("animation: cand-pulse-gpu 1.1s ease-in-out infinite alternate;");
    const baseCand = stylesCss.match(/\.card\.cand::after\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(baseCand).toContain("box-shadow:");
    expect(baseCand).not.toContain("animation:");

    // Contest warning: the outer amber glow lives on ::after, which alone
    // pulses opacity; the pill keeps only the static inset highlight.
    const warningFrames =
      readabilityCss.match(/@keyframes contest-pill-warning-pulse\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(warningFrames).toContain("opacity:");
    expect(warningFrames).not.toContain("box-shadow");
    const warningAfter =
      readabilityCss.match(/\.contest-pill--warning::after\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(warningAfter).toContain("box-shadow:");
    expect(warningAfter).toContain("opacity: 0.72;");
    expect(warningAfter).toContain("pointer-events: none;");
    const warningAnim = readabilityCss.indexOf(
      "animation: contest-pill-warning-pulse 1.1s ease-in-out infinite;",
    );
    expect(warningAnim).toBeGreaterThan(-1);
    expect(
      readabilityCss.slice(
        readabilityCss.lastIndexOf("@media (prefers-reduced-motion: no-preference)", warningAnim),
        warningAnim,
      ),
    ).toContain(".contest-pill--warning::after");
    const warningRule =
      readabilityCss.match(/^\.contest-pill--warning\s*\{([^}]*)\}/m)?.[1] ?? "";
    expect(warningRule).not.toContain("0 0 16px");
  });

  it("uses 525ms lift / 690ms flip-settle springs and enforces the 11px micro-copy floor", () => {
    const stylesCss = readFileSync(STYLES_CSS_PATH, "utf8");
    const mobileCss = readFileSync(MOBILE_CSS_PATH, "utf8");
    const readabilityCss = readFileSync(READABILITY_CSS_PATH, "utf8");

    const baseCard = stylesCss.match(/^\.card\s*\{([^}]*)\}/m)?.[1] ?? "";
    expect(baseCard).toContain(
      "transition: transform 690ms var(--spring-flip), translate 525ms var(--spring-lift);",
    );
    const stageCard = stylesCss.match(/#stage \.card\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(stageCard).toContain(
      "transition: transform 690ms var(--spring-flip), translate 525ms var(--spring-lift);",
    );
    const stageFace = stylesCss.match(/#stage \.card > \.in\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(stageFace).toContain("transition: transform 690ms var(--spring-flip);");
    expect(mobileCss).toContain("scale 525ms var(--spring-lift)");
    expect(mobileCss).not.toContain("220ms var(--spring-lift)");

    expect(css).toContain("font: 700 clamp(11px, 0.66em, 12px) / 1.15 var(--sans);");
    expect(css).toContain("font: 700 clamp(11px, 0.64em, 12px) / 1.15 var(--sans);");
    const eyebrow =
      readabilityCss.match(/\.contest-drawer__eyebrow\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(eyebrow).toContain("font: 700 11px/1.2 var(--sans);");
    const totalName =
      readabilityCss.match(/\.contest-drawer__total-name\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(totalName).toContain("font: 700 11px/1.2 var(--sans);");
    const hint = readabilityCss.match(/\.contest-drawer__hint\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(hint).toContain("font: italic 11.5px/1.4 var(--sans);");
    expect(readabilityCss).not.toContain("font-size: 9.5px;");
    expect(readabilityCss).not.toContain("font: italic 10.5px/1.4 var(--sans);");
    expect(readabilityCss).not.toContain("font: 700 10.5px/1.2 var(--sans);");
    expect(readabilityCss).not.toContain("font: 700 10px/1.2 var(--sans);");
  });

  it("uses a finite 150ms ease allowance under reduced motion while stopping ambient loops", () => {
    const stylesCss = readFileSync(STYLES_CSS_PATH, "utf8");
    expect(stylesCss).not.toContain("0.001ms");
    expect(stylesCss).toContain("animation-duration: 150ms !important;");
    expect(stylesCss).toContain("animation-delay: 0ms !important;");
    expect(stylesCss).toContain("animation-timing-function: ease !important;");
    expect(stylesCss).toContain("transition-duration: 150ms !important;");
    expect(stylesCss).toContain("transition-timing-function: ease !important;");
    expect(stylesCss).toContain(".starlight-halo i,");
    expect(stylesCss).toContain("#zVis.visions-fear-imminent");
    const reducedBlock = stylesCss.slice(stylesCss.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reducedBlock).toContain("animation: none !important;");
  });
});
