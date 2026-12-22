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

  it("glides moved board cards on their own transform and never starts a page-wide View Transition", async () => {
    const { board, dream } = await mountBoard();
    const card = board.elementFor("bmem:0")!;
    expect(card.classList.contains("down")).toBe(true);
    const vt = mockStartViewTransition();

    dream.zones.addToScene("bmem:0");
    board.sync(dream.snapshot);
    expect(board.elementFor("bmem:0")).toBe(card);
    expect(card.classList.contains("down")).toBe(false);
    const inScene = card.style.transform;
    expect(inScene).toContain("translate(");

    dream.zones.moveToMemory("bmem:0");
    board.sync(dream.snapshot);
    expect(card.style.transform).toContain("translate(");
    expect(card.style.transform).not.toBe(inScene);

    expect(vt.start).not.toHaveBeenCalled();
    const named = [...document.querySelectorAll<HTMLElement>("#stage .card")].filter(
      (el) => el.style.getPropertyValue("view-transition-name") !== "",
    );
    expect(named).toHaveLength(0);
  });

  it("survives interrupted/rejected ranking transitions and clears the root-suppression marker", async () => {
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
    const update = vi.fn();
    await runCardViewTransition(update);
    expect(update).toHaveBeenCalledTimes(1);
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
