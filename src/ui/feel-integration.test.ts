// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHarness, takeFirst } from "../test/helpers";
import { Board, restingAngle } from "./board";
import { runCardViewTransition } from "./dom";

function mountBoardDom(): void {
  document.documentElement.removeAttribute("data-vt");
  document.body.innerHTML =
    '<div id="app-root"><main id="app"></main><div id="wrap"><div id="stage"></div>' +
    '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div></div>';
}

function mockStartViewTransition() {
  let calls = 0;
  const ready = Promise.resolve();
  const finished = Promise.resolve();
  const updateCallbackDone = Promise.resolve();
  const start = vi.fn((update: () => void | Promise<void>) => {
    calls += 1;
    const result = update();
    if (result && typeof (result as Promise<void>).catch === "function") {
      (result as Promise<void>).catch(() => {});
    }
    return { ready, finished, updateCallbackDone };
  });
  Object.defineProperty(document, "startViewTransition", {
    configurable: true,
    value: start,
  });
  return { start, get calls() { return calls; } };
}

async function mountBoard(onFlip?: (cardId: string, isLocation: boolean) => void) {
  const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
  await dream.start();
  const board = new Board({
    onCardClick: () => {},
    onOpenRoom: () => {},
    onCardFlip: onFlip,
  });
  board.resetView();
  board.sync(dream.snapshot);
  return { board, dream };
}

describe("card View Transitions and organic resting angles", () => {
  beforeEach(() => {
    mountBoardDom();
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
    document.documentElement.removeAttribute("data-vt");
  });

  it("assigns transition names transiently only to moved cards and clears them on finish", async () => {
    const { board, dream } = await mountBoard();
    const cards = [...document.querySelectorAll<HTMLElement>("#stage .card")];
    expect(cards.length).toBeGreaterThan(20);
    // Stationary cards carry no permanent view-transition-name so Chromium
    // never snapshots all 58 cards on a single move.
    expect(cards.every((card) => card.style.getPropertyValue("view-transition-name") === "")).toBe(true);

    let resolveFinished!: () => void;
    const finished = new Promise<void>((resolve) => {
      resolveFinished = resolve;
    });
    let activeNamed: string[] = [];
    let activeClassed = 0;
    const start = vi.fn((update: () => void | Promise<void>) => {
      activeNamed = cards
        .map((card) => card.style.getPropertyValue("view-transition-name"))
        .filter(Boolean);
      activeClassed = cards.filter(
        (card) => card.style.getPropertyValue("view-transition-class") === "dream-card",
      ).length;
      const done = Promise.resolve(update());
      return { ready: Promise.resolve(), finished, updateCallbackDone: done };
    });
    Object.defineProperty(document, "startViewTransition", { configurable: true, value: start });

    dream.zones.addToScene("bmem:0");
    await board.syncWithTransitions(dream.snapshot);
    expect(activeNamed).toHaveLength(1);
    expect(activeNamed[0]).toMatch(/^card-[a-z0-9]+-bmem-0$/);
    expect(activeClassed).toBe(1);

    resolveFinished();
    await finished;
    await Promise.resolve();
    expect(cards.every((card) => card.style.getPropertyValue("view-transition-name") === "")).toBe(true);
    expect(cards.every((card) => card.style.getPropertyValue("view-transition-class") === "")).toBe(true);
  });

  it("wraps only zone-changing syncs in startViewTransition and still commits synchronously without support", async () => {
    const { board, dream } = await mountBoard();
    const card = board.elementFor("bmem:0")!;
    const pressed = card.classList.contains("down");
    expect(pressed).toBe(true);
    // No support: ordinary sync runs synchronously.
    board.syncWithTransitions(dream.snapshot);
    expect(board.elementFor("bmem:0")).toBe(card);

    const vt = mockStartViewTransition();
    // Selected scene card moves scene → memory.
    dream.zones.addToScene("bmem:0");
    await board.syncWithTransitions(dream.snapshot);
    expect(card.classList.contains("down")).toBe(false);
    const callsAfterAdd = vt.calls;
    dream.zones.moveToMemory("bmem:0");
    await board.syncWithTransitions(dream.snapshot);
    expect(vt.calls).toBe(callsAfterAdd + 1);
    // No zones changed: no extra transition.
    await board.syncWithTransitions(dream.snapshot);
    expect(vt.calls).toBe(callsAfterAdd + 1);
    // The transition's update callback really performed the render.
    expect(card.style.transform).toContain("translate(");
  });

  it("survives interrupted/rejected transitions and clears the root-suppression marker", async () => {
    const { board, dream } = await mountBoard();
    let rejectFinished!: (reason: Error) => void;
    const interrupted = new Promise<void>((_resolve, reject) => {
      rejectFinished = reject;
    });
    const start = vi.fn((update: () => void | Promise<void>) => {
      const done = Promise.resolve(update());
      return {
        ready: Promise.resolve(),
        finished: interrupted,
        updateCallbackDone: done,
      };
    });
    Object.defineProperty(document, "startViewTransition", { configurable: true, value: start });
    dream.zones.addToScene("bmem:0");
    await board.syncWithTransitions(dream.snapshot);
    expect(start).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.vt).toBe("cards");
    rejectFinished(new Error("skipped"));
    await interrupted.catch(() => {});
    await Promise.resolve();
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });

  it("skips transition flight in fast mode, reduced motion and without the API", async () => {
    const vt = mockStartViewTransition();
    const update = vi.fn();
    history.replaceState({}, "", "/?fast=1");
    await runCardViewTransition(update);
    expect(vt.start).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);

    history.replaceState({}, "", "/");
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          onchange: null,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
        }) as unknown as MediaQueryList,
    );
    update.mockClear();
    await runCardViewTransition(update);
    expect(vt.start).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("sets deterministic ±2.6° tabletop rest angles for scene and memory cards only", async () => {
    const { board, dream } = await mountBoard();
    const angle = restingAngle("bmem:0");
    expect(angle).toBeGreaterThanOrEqual(-2.55);
    expect(angle).toBeLessThanOrEqual(2.55);
    expect(restingAngle("bmem:0")).toBe(angle);
    expect(new Set(["bmem:0", "bmem:1", "dmem:0", "ally:angel"]).size).toBeGreaterThan(0);
    const distinct = new Set(
      ["bmem:0", "bmem:1", "dmem:0", "ally:angel", "loc:hell", "enemy:ex"].map(restingAngle),
    );
    expect(distinct.size).toBeGreaterThan(1);

    dream.zones.addToScene("bmem:0");
    dream.zones.addToScene("ally:angel");
    board.sync(dream.snapshot);
    const sceneCard = board.elementFor("bmem:0")!;
    expect(sceneCard.style.transform).toContain("rotate(");
    expect(sceneCard.style.transform).toContain(`${angle}deg`);

    const actor = dream.snapshot.actors.find((item) => item.kind === "ability")!;
    const actorEl = board.elementFor(actor.id)!;
    expect(restingAngle(actor.id)).toBeTypeOf("number");
    expect(actorEl.style.transform).toMatch(/rotate\(0deg\)/);

    // Resting abilities keep their functional 90° portrait orientation.
    dream.setActorRest(actor.id, 1);
    board.sync(dream.snapshot);
    expect(actorEl.style.transform).toContain("rotate(90deg)");
  });

  it("fires the flip audio hook only when a down card turns face-up", async () => {
    const flips: string[] = [];
    const { board, dream } = await mountBoard((cardId) => flips.push(cardId));
    expect(flips).not.toContain("bmem:0");
    dream.zones.addToScene("bmem:0");
    board.sync(dream.snapshot);
    expect(flips).toContain("bmem:0");
    const count = flips.length;
    board.sync(dream.snapshot);
    expect(flips.length).toBe(count);
  });
});
