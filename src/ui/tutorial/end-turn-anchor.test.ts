// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { FEAR_CARD_ID } from "../../game/types";
import { createHarness, setActiveLocation } from "../../test/helpers";
import type { DreamAudio } from "../audio";
import { Board } from "../board";
import { createTacticalPreviewLayer } from "../spec/layers/tactical-preview.layer";
import type { SpecLayerContext } from "../spec/types";

function mountDom(): void {
  document.body.innerHTML =
    '<div id="app-root"><main id="app"></main><div id="wrap"><div id="stage"></div>' +
    '<div class="row" id="ctl"><button class="go" id="bEnd"><span id="end-turn-btn">End turn</span></button>' +
    '<button id="bJour">Dream journal</button></div></div></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("tactical preview + stable #end-turn-btn span", () => {
  it("switches the label inside the span for Jolt Awake and back without destroying the anchor", () => {
    mountDom();
    const { dream } = createHarness();
    const home = setActiveLocation(dream, "home");
    dream.zones.card(home).rounds = 1;
    dream.zones.addToScene(FEAR_CARD_ID);

    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    board.sync(dream.snapshot);

    const ctx: SpecLayerContext = {
      board,
      audio: {} as DreamAudio,
      getSnapshot: () => dream.snapshot,
      getFast: () => true,
      root: document.getElementById("wrap")!,
    };
    const layer = createTacticalPreviewLayer();
    layer.init?.(ctx);

    const button = document.getElementById("bEnd") as HTMLButtonElement;
    const span = document.getElementById("end-turn-btn") as HTMLSpanElement;
    expect(span).not.toBeNull();
    // Fear in the scene -> persistent warning label lives inside the anchor.
    expect(button.textContent).toBe("Jolt Awake");
    expect(span.textContent).toBe("Jolt Awake");
    expect(button.querySelector("#end-turn-btn")).toBe(span);
    expect(button.classList.contains("btn-fear-warning")).toBe(true);

    // Hovering does not remove the span either.
    button.dispatchEvent(new Event("mouseenter"));
    expect(button.querySelector("#end-turn-btn")).toBe(span);
    expect(span.textContent).toBe("Jolt Awake");
    button.dispatchEvent(new Event("mouseleave"));

    // Fear leaves the scene -> label restored on the same span.
    const withoutFear = {
      ...dream.snapshot,
      zones: {
        ...dream.snapshot.zones,
        scene: dream.snapshot.zones.scene.filter((id) => id !== FEAR_CARD_ID),
      },
    };
    layer.onSync?.(withoutFear, ctx);
    expect(button.querySelector("#end-turn-btn")).toBe(span);
    expect(span.textContent).toBe("End turn");
    expect(button.textContent).toBe("End turn");
    expect(button.classList.contains("btn-fear-warning")).toBe(false);

    layer.destroy?.();
    board.stopAmbient();
  });

  it("still works for legacy fixtures where #bEnd has no inner span", () => {
    mountDom();
    const button = document.getElementById("bEnd") as HTMLButtonElement;
    button.innerHTML = "End turn";
    const { dream } = createHarness();
    const home = setActiveLocation(dream, "home");
    dream.zones.card(home).rounds = 1;
    dream.zones.addToScene(FEAR_CARD_ID);

    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    board.sync(dream.snapshot);
    const ctx: SpecLayerContext = {
      board,
      audio: {} as DreamAudio,
      getSnapshot: () => dream.snapshot,
      getFast: () => true,
      root: document.getElementById("wrap")!,
    };
    const layer = createTacticalPreviewLayer();
    layer.init?.(ctx);
    expect(button.textContent).toBe("Jolt Awake");
    expect(button.querySelector("#end-turn-btn")).toBeNull();

    const withoutFear = {
      ...dream.snapshot,
      zones: {
        ...dream.snapshot.zones,
        scene: dream.snapshot.zones.scene.filter((id) => id !== FEAR_CARD_ID),
      },
    };
    layer.onSync?.(withoutFear, ctx);
    expect(button.textContent).toBe("End turn");
    layer.destroy?.();
    board.stopAmbient();
  });
});
