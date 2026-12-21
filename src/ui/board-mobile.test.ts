// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHarness, takeFirst } from "../test/helpers";
import { Board } from "./board";

function mountBoardDom(): void {
  document.body.innerHTML =
    '<div id="page-paint"></div><main id="app"></main><div id="wrap"><div id="stage"></div>' +
    '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

function translateOf(element: HTMLElement): { x: number; y: number } {
  const match = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/.exec(
    element.style.transform,
  );
  if (!match) throw new Error(`No translate in ${element.style.transform}`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

describe("phone board layout", () => {
  beforeEach(mountBoardDom);
  afterEach(() => vi.unstubAllGlobals());

  it("lays the whole turn out on one 390×664 screen, with nothing to scroll", async () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    const wrap = document.getElementById("wrap")!;
    Object.defineProperty(wrap, "clientWidth", { value: 390, configurable: true });
    vi.stubGlobal("innerHeight", 664);
    board.resetView();
    board.sync(dream.snapshot);

    const stage = document.getElementById("stage")!;
    expect(stage.dataset.layout).toBe("mobile");
    expect(stage.style.width).toBe("390px");
    expect(wrap.dataset.board).toBe("phone");
    const H = parseInt(stage.style.height, 10);
    expect(H).toBeGreaterThan(412);
    expect(H).toBeLessThanOrEqual(664);

    const W = 390;
    for (const element of document.querySelectorAll<HTMLElement>(".card")) {
      const { x, y } = translateOf(element);
      const w = parseFloat(element.style.width);
      const h = parseFloat(element.style.height);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(W + 0.01);
      expect(y + h).toBeLessThanOrEqual(parseInt(stage.style.height, 10) + 0.01);
    }

    // Six abilities sit in two rows of four; the last two tiles are for allies.
    const abilities = [...document.querySelectorAll<HTMLElement>('.card[data-actor="ability"]')];
    expect(abilities).toHaveLength(6);
    const rows = new Set(abilities.map((ability) => Math.round(translateOf(ability).y)));
    expect(rows.size).toBe(2);
    for (const ability of abilities) {
      expect(parseFloat(ability.style.fontSize)).toBeGreaterThanOrEqual(11);
      expect(parseFloat(ability.style.height)).toBeGreaterThanOrEqual(44);
      // The turn bar covers the last 54px of the stage.
      expect(translateOf(ability).y + parseFloat(ability.style.height)).toBeLessThanOrEqual(H - 54);
    }

    // Pile tiles carry their count and a short caption.
    const captions = [...stage.querySelectorAll<HTMLElement>(".zl")].map((label) => label.dataset);
    expect(captions.map((data) => data.short).sort()).toEqual(
      ["Banished", "Locked", "Memory", "Places", "Visions"],
    );
    expect(captions.find((data) => data.short === "Visions")?.count).toBe(
      String(dream.snapshot.zones.visions.length),
    );

    // All five zone frames stay inside the stage.
    for (const zone of document.querySelectorAll<HTMLElement>(".zone")) {
      const left = parseFloat(zone.style.left);
      const width = parseFloat(zone.style.width);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + width).toBeLessThanOrEqual(W + 0.01);
    }
    board.stopAmbient();
  });

  it("drops the phone switch when the window grows to a desktop width", async () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    const wrap = document.getElementById("wrap")!;
    Object.defineProperty(wrap, "clientWidth", { value: 390, configurable: true });
    board.resetView();
    board.sync(dream.snapshot);
    expect(wrap.dataset.board).toBe("phone");
    Object.defineProperty(wrap, "clientWidth", { value: 1200, configurable: true });
    board.sync(dream.snapshot);
    expect(wrap.dataset.board).toBeUndefined();
    expect(document.getElementById("stage")!.dataset.sceneText).toBeUndefined();
    expect(document.querySelector(".card.is-narrow")).toBeNull();
    board.stopAmbient();
  });

  it("forwards whether a card click came from touch so the app can arm it first", async () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    const clicks: Array<{ id: string; touch: boolean | undefined }> = [];
    const board = new Board({
      onCardClick: (id, touch) => clicks.push({ id, touch }),
      onOpenRoom: () => {},
    });
    board.resetView();
    board.sync(dream.snapshot);
    const ready = dream.snapshot.actors.find(
      (actor) => actor.kind === "ability" && actor.rest === 0 && actor.playable,
    )!;
    const element = board.elementFor(ready.id)!;

    const pointerDown = new Event("pointerdown");
    Object.defineProperty(pointerDown, "pointerType", { value: "touch" });
    element.dispatchEvent(pointerDown);
    element.click();
    expect(clicks.pop()).toEqual({ id: ready.id, touch: true });

    const mouseDown = new Event("pointerdown");
    Object.defineProperty(mouseDown, "pointerType", { value: "mouse" });
    element.dispatchEvent(mouseDown);
    element.click();
    expect(clicks.pop()).toEqual({ id: ready.id, touch: undefined });

    // Keyboard activation is never treated as a confirming touch.
    element.click();
    expect(clicks.pop()).toEqual({ id: ready.id, touch: undefined });

    // A cancelled touch gesture never leaks into a subsequent keyboard activation.
    const canceledTouch = new Event("pointerdown");
    Object.defineProperty(canceledTouch, "pointerType", { value: "touch" });
    element.dispatchEvent(canceledTouch);
    element.dispatchEvent(new Event("pointercancel"));
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(clicks.pop()).toEqual({ id: ready.id, touch: undefined });

    // Flash caption restores the active picker caption when it expires.
    vi.useFakeTimers();
    try {
      board.setCaption("Embrace which card?   (click an empty space to cancel)");
      board.flashCaption("2× pace", 10);
      expect(document.getElementById("strip")?.textContent).toBe("2× pace");
      vi.advanceTimersByTime(10);
      expect(document.getElementById("strip")?.textContent).toBe(
        "Embrace which card?   (click an empty space to cancel)",
      );
    } finally {
      vi.useRealTimers();
    }
    board.stopAmbient();
  });

  it("fits a 296px container (320px viewport minus body padding) without horizontal overflow", async () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    const wrap = document.getElementById("wrap")!;
    Object.defineProperty(wrap, "clientWidth", { value: 296, configurable: true });
    board.resetView();
    board.sync(dream.snapshot);

    const stage = document.getElementById("stage")!;
    expect(stage.dataset.layout).toBe("mobile");
    expect(stage.style.width).toBe("296px");
    for (const element of document.querySelectorAll<HTMLElement>(".card")) {
      const { x } = translateOf(element);
      const w = parseFloat(element.style.width);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(296 + 0.01);
    }
    board.stopAmbient();
  });
});
