// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dream } from "../../game/dream";
import { computeEndTurnPreview } from "../../game/preview";
import {
  enemyCardId,
  FEAR_CARD_ID,
  powerCardId,
  type DreamSnapshot,
} from "../../game/types";
import { createHarness, setActiveLocation } from "../../test/helpers";
import type { DreamAudio } from "../audio";
import { Board } from "../board";
import { createTacticalPreviewLayer } from "./layers/tactical-preview.layer";
import { mountSpecLayers } from "./registry";
import type { SpecLayer, SpecLayerContext } from "./types";

function mountDom(options: { appRoot?: boolean; button?: boolean } = {}): void {
  const { appRoot = true, button = true } = options;
  const board =
    '<div id="wrap"><div id="stage"></div><div class="row" id="ctl">' +
    (button ? '<button class="go" id="bEnd">End turn</button>' : "") +
    '<button id="bJour">Dream journal</button></div></div>';
  document.body.innerHTML =
    (appRoot ? `<div id="app-root"><main id="app"></main>${board}</div>` : board) +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

function audioStub(playProcedural: (name: string) => void = vi.fn()): DreamAudio {
  return { playProcedural } as unknown as DreamAudio;
}

function makeBoard(): Board {
  const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
  board.resetView();
  return board;
}

function makeContext(
  board: Board,
  dream: Dream,
  options: { audio?: DreamAudio; getSnapshot?: () => DreamSnapshot | null } = {},
): SpecLayerContext {
  return {
    board,
    audio: options.audio ?? audioStub(),
    getSnapshot: options.getSnapshot ?? (() => dream.snapshot),
    getFast: () => false,
    root: document.getElementById("wrap")!,
  };
}

function endButton(): HTMLButtonElement {
  return document.getElementById("bEnd") as HTMLButtonElement;
}

function hover(button: HTMLElement): void {
  button.dispatchEvent(new Event("mouseenter"));
}

function leave(button: HTMLElement): void {
  button.dispatchEvent(new Event("mouseleave"));
}

function stepBadges(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".preview-exec-badge"));
}

function arcPaths(): SVGPathElement[] {
  return Array.from(document.querySelectorAll<SVGPathElement>("#tactical-overlay-svg path"));
}

function locationPill(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".preview-location-pill");
}

function srSummary(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".tactical-preview-sr");
}

function cardElement(cardId: string): HTMLElement {
  const card = document.querySelector<HTMLElement>(`.card[data-card-id="${cardId}"]`);
  if (!card) throw new Error(`No card element for ${cardId}`);
  return card;
}

/** Badges live inside their card, so document order follows the board, not the steps. */
function badgeStepFor(cardId: string): string | null {
  return cardElement(cardId).querySelector<HTMLElement>(".preview-exec-badge")?.textContent ?? null;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/** Home in round one with dmem + enemy resolvers, bmem targets and an ally. */
function arrangeHomeStandoff(dream: Dream): { home: string; order: string[] } {
  const { zones } = dream;
  const home = setActiveLocation(dream, "home");
  zones.card(home).rounds = 1;
  const dmem = "dmem:0";
  zones.card(dmem).v = 2;
  zones.card("bmem:0").v = 6;
  zones.card("bmem:1").v = 3;
  const scene = [dmem, "bmem:0", "bmem:1", enemyCardId("boss"), enemyCardId("ex"), powerCardId("dad")];
  for (const id of scene) zones.addToScene(id);
  return { home, order: [enemyCardId("ex"), enemyCardId("boss"), dmem] };
}

/** Toy Store in round one holding the highest bright scene card (bmem:0, value 7). */
function arrangeStoreHold(dream: Dream): { store: string; held: string } {
  const { zones } = dream;
  const store = setActiveLocation(dream, "store");
  zones.card(store).rounds = 1;
  zones.card("bmem:0").v = 7;
  zones.card("bmem:1").v = 4;
  zones.card("dmem:0").v = 2;
  zones.card(powerCardId("dad")).v = 5;
  const scene = ["bmem:0", "bmem:1", "dmem:0", enemyCardId("boss"), powerCardId("dad")];
  for (const id of scene) zones.addToScene(id);
  return { store, held: "bmem:0" };
}

/** Mirror the registry: Board renders first, then the layer's onSync hook runs. */
function syncWith(board: Board, layer: SpecLayer | null, dream: Dream, ctx: SpecLayerContext): void {
  const snapshot = dream.snapshot;
  board.sync(snapshot);
  layer?.onSync?.(snapshot, ctx);
}

let cleanups: Array<() => void> = [];

beforeEach(() => {
  cleanups = [];
  mountDom();
});

afterEach(() => {
  for (const cleanup of cleanups.reverse()) cleanup();
  cleanups = [];
  vi.useRealTimers();
  document.body.innerHTML = "";
});

function track(layer: SpecLayer): SpecLayer {
  cleanups.push(() => layer.destroy?.());
  return layer;
}

describe("tactical end-turn preview layer", () => {
  it("paints execution badges, threat arcs and the location pill from the pure preview, then clears on leave", () => {
    const { dream } = createHarness();
    const { order } = arrangeHomeStandoff(dream);
    const board = makeBoard();
    const snapshot = dream.snapshot;
    board.sync(snapshot);
    const cardsBefore = document.querySelectorAll("#stage .card").length;
    const button = endButton();
    const playProcedural = vi.fn();
    const ctx = makeContext(board, dream, { audio: audioStub(playProcedural) });
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);

    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(locationPill()).toBeNull();
    expect(srSummary()).toBeNull();
    expect(button.textContent).toBe("End turn");
    expect(button.classList.contains("btn-fear-warning")).toBe(false);

    hover(button);

    const expected = computeEndTurnPreview(snapshot);
    expect(expected.executionOrder.map((entry) => entry.uid)).toEqual(order);

    // 1. Numbered execution badges sit inside the matching dark resolver cards.
    const badges = stepBadges();
    expect(badges).toHaveLength(3);
    expect(badges.every((badge) => badge.getAttribute("aria-hidden") === "true")).toBe(true);
    expect(order).toEqual(["enemy:ex", "enemy:boss", "dmem:0"]);
    expected.executionOrder.forEach((entry) => {
      expect(badgeStepFor(entry.uid)).toBe(String(entry.step));
    });
    badges.forEach((badge) => {
      const card = badge.closest<HTMLElement>(".card");
      expect(order).toContain(card?.dataset.cardId);
    });

    // 2. One quadratic SVG path per threat arc, with class-coloured, dashed risk.
    const svg = document.getElementById("tactical-overlay-svg") as SVGSVGElement | null;
    expect(svg).not.toBeNull();
    expect(svg?.parentElement).toBe(document.getElementById("stage"));
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("viewBox")).toMatch(/^0 0 \d+(\.\d+)? \d+(\.\d+)?$/);
    const paths = arcPaths();
    expect(expected.threatArcs.filter((arc) => arc.kind === "corrupt-risk")).toHaveLength(2);
    expect(expected.threatArcs.filter((arc) => arc.kind === "shove-risk")).toHaveLength(2);
    expect(paths).toHaveLength(expected.threatArcs.length);
    expect(paths).toHaveLength(4);
    expect(paths.filter((path) => (path.getAttribute("class") ?? "").includes("threat-arc--corrupt"))).toHaveLength(2);
    expect(paths.filter((path) => (path.getAttribute("class") ?? "").includes("threat-arc--shove"))).toHaveLength(2);
    expect(paths.every((path) => path.getAttribute("stroke") === "rgba(244, 63, 94, 0.65)")).toBe(true);
    expect(paths.every((path) => path.getAttribute("stroke-dasharray") === "5 5")).toBe(true);
    expect(paths.every((path) => path.getAttribute("d")?.includes(" Q "))).toBe(true);

    // A corrupt arc runs from the source card's centre-bottom to the target's centre-top.
    const corrupt = paths.find((path) => (path.getAttribute("class") ?? "").includes("threat-arc--corrupt"))!;
    const fromId = corrupt.getAttribute("data-from-uid")!;
    const toId = corrupt.getAttribute("data-to-uid")!;
    const box = (cardId: string) => {
      const card = cardElement(cardId);
      const translated = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(card.style.transform)!;
      return {
        x: Number.parseFloat(translated[1]!),
        y: Number.parseFloat(translated[2]!),
        w: Number.parseFloat(card.style.width),
        h: Number.parseFloat(card.style.height),
      };
    };
    const from = box(fromId);
    const to = box(toId);
    const arc = /^M (-?[\d.]+) (-?[\d.]+) Q (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+)$/.exec(
      corrupt.getAttribute("d") ?? "",
    );
    expect(arc).not.toBeNull();
    const [startX, startY, , , endX, endY] = arc!.slice(1).map(Number);
    expect(startX).toBe(Number((from.x + from.w / 2).toFixed(1)));
    expect(startY).toBe(Number((from.y + from.h).toFixed(1)));
    expect(endX).toBe(Number((to.x + to.w / 2).toFixed(1)));
    expect(endY).toBe(Number(to.y.toFixed(1)));

    // 3. Location pill lives on the active location card.
    const pill = locationPill();
    expect(pill?.textContent).toBe("Round 1/2 — Stays");
    expect(pill?.parentElement).toBe(cardElement("loc:home"));
    expect(pill?.getAttribute("aria-hidden")).toBe("true");

    // No fear on this board, no pin outside the Toy Store, and no extra .card.
    expect(document.querySelector(".card.toystore-held-pin")).toBeNull();
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    expect(playProcedural).not.toHaveBeenCalled();
    expect(button.textContent).toBe("End turn");
    expect(button.classList.contains("btn-fear-warning")).toBe(false);
    expect(button.disabled).toBe(false);
    expect(document.querySelectorAll("#stage .card")).toHaveLength(cardsBefore);

    // 4. One visually-hidden live region announces the whole preview.
    const summary = srSummary();
    expect(summary).not.toBeNull();
    expect(summary?.getAttribute("role")).toBe("status");
    expect(summary?.getAttribute("aria-live")).toBe("polite");
    expect(summary?.getAttribute("aria-hidden")).toBeNull();
    expect(summary?.parentElement).toBe(document.getElementById("stage"));
    const expectedOrder = expected.executionOrder
      .map((entry) => `${entry.step}. ${snapshot.cards[entry.uid]!.name}`)
      .join("; ");
    expect(summary?.textContent).toContain(`Dark resolution order: ${expectedOrder}.`);
    expect(summary?.textContent).toContain("4 threat arcs.");
    expect(summary?.textContent).toContain("Location: Round 1/2 — Stays.");
    expect(summary?.textContent).not.toContain("Jolt Awake");
    expect(summary?.textContent).not.toContain("Toy Store");

    leave(button);
    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(locationPill()).toBeNull();
    expect(srSummary()).toBeNull();
    expect(button.textContent).toBe("End turn");
    expect(document.querySelectorAll("#stage .card")).toHaveLength(cardsBefore);

    // Keyboard focus previews too, and blur cleans it up.
    button.focus();
    expect(stepBadges()).toHaveLength(3);
    expect(locationPill()?.textContent).toBe("Round 1/2 — Stays");
    expect(srSummary()?.textContent).toContain("4 threat arcs.");
    button.blur();
    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(srSummary()).toBeNull();
  });

  it("pins the Toy Store's held bright card in round one and advances the pill to Memory in round two", () => {
    const { dream } = createHarness();
    const { store, held } = arrangeStoreHold(dream);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const ctx = makeContext(board, dream);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);

    hover(button);

    expect(locationPill()?.textContent).toBe("Round 1/2 — Stays");
    const heldCard = cardElement(held);
    expect(heldCard.classList.contains("toystore-held-pin")).toBe(true);
    expect(heldCard.dataset.projected).toBe("true");
    expect(heldCard.title).toBe("Projected — dark cards resolve first");
    const pin = heldCard.querySelector<HTMLElement>(".toystore-held-pin-badge");
    expect(pin?.textContent).toBe("Held by Toy Store");
    expect(pin?.getAttribute("aria-hidden")).toBe("true");
    expect(pin?.dataset.projected).toBe("true");
    expect(pin?.title).toBe("Projected — dark cards resolve first");
    expect(pin?.getAttribute("aria-label")).toContain("Projected — dark cards resolve first");
    expect(document.querySelectorAll(".card.toystore-held-pin")).toHaveLength(1);
    expect(document.querySelectorAll(".toystore-held-pin-badge")).toHaveLength(1);
    expect(srSummary()?.textContent).toContain("Held by Toy Store into Round 2.");
    expect(srSummary()?.textContent).toContain("Projected — dark cards resolve first.");
    expect(srSummary()?.textContent).toContain(dream.snapshot.cards[held]!.name);
    // The pin is the only card-level badge besides execution numbers.
    expect(stepBadges()).toHaveLength(2);
    expect(badgeStepFor(enemyCardId("boss"))).toBe("1");
    expect(badgeStepFor("dmem:0")).toBe("2");

    // Sync clears the open preview before the layer is re-queried.
    dream.zones.card(store).rounds = 2;
    syncWith(board, layer, dream, ctx);
    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(locationPill()).toBeNull();
    expect(document.querySelector(".toystore-held-pin-badge")).toBeNull();
    expect(heldCard.classList.contains("toystore-held-pin")).toBe(false);
    expect(heldCard.dataset.projected).toBeUndefined();
    expect(heldCard.hasAttribute("title")).toBe(false);
    expect(srSummary()).toBeNull();

    hover(button);
    expect(locationPill()?.textContent).toBe("Round 2/2 → Memory");
    expect(locationPill()?.dataset.locTransition).toBe("DRIFT_TO_MEMORY");
    expect(document.querySelector(".card.toystore-held-pin")).toBeNull();
    expect(document.querySelector(".toystore-held-pin-badge")).toBeNull();
    expect(srSummary()?.textContent).toContain("Location: Round 2/2 → Memory.");

    // Back to round one: the pin is rebuilt idempotently from the latest snapshot.
    dream.zones.card(store).rounds = 1;
    syncWith(board, layer, dream, ctx);
    hover(button);
    expect(locationPill()?.textContent).toBe("Round 1/2 — Stays");
    expect(cardElement(held).classList.contains("toystore-held-pin")).toBe(true);
    expect(document.querySelectorAll(".toystore-held-pin-badge")).toHaveLength(1);
    expect(cardElement(held).dataset.projected).toBe("true");
  });

  it("keeps the Toy Store pin unprojected when no dark cards act and announces the hold", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const store = setActiveLocation(dream, "store");
    zones.card(store).rounds = 1;
    const bright = "bmem:0";
    zones.addToScene(bright);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(makeContext(board, dream));

    hover(button);

    expect(locationPill()?.textContent).toBe("Round 1/2 — Stays");
    const held = cardElement(bright);
    expect(held.classList.contains("toystore-held-pin")).toBe(true);
    expect(held.dataset.projected).toBeUndefined();
    expect(held.hasAttribute("title")).toBe(false);
    const pin = held.querySelector<HTMLElement>(".toystore-held-pin-badge")!;
    expect(pin.textContent).toBe("Held by Toy Store");
    expect(pin.dataset.projected).toBeUndefined();
    expect(pin.hasAttribute("title")).toBe(false);
    const text = srSummary()?.textContent ?? "";
    expect(text).toContain("No dark cards will act.");
    expect(text).toContain("0 threat arcs.");
    expect(text).toContain("Location: Round 1/2 — Stays.");
    expect(text).toContain(
      `Toy Store: ${dream.snapshot.cards[bright]!.name} — Held by Toy Store into Round 2.`,
    );
    expect(text).not.toContain("Projected");
    leave(button);
    expect(document.querySelector(".card.toystore-held-pin")).toBeNull();
    expect(srSummary()).toBeNull();
  });

  it("marks a bright Toy Store as Banished by the Annoying Neighbor instead of held or drifting", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const store = setActiveLocation(dream, "store");
    zones.card(store).rounds = 1;
    zones.addToScene("bmem:0");
    zones.addToScene(enemyCardId("neighbor"));
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(makeContext(board, dream));

    hover(button);

    const pill = locationPill();
    expect(pill?.textContent).toBe("Round 1/2 → Banished");
    expect(pill?.classList.contains("preview-location-pill--banished")).toBe(true);
    expect(pill?.classList.contains("preview-location-pill--drift")).toBe(false);
    expect(pill?.dataset.locTransition).toBe("BANISHED_BY_NEIGHBOR");
    expect(pill?.parentElement).toBe(cardElement(store));
    expect(document.querySelector(".card.toystore-held-pin")).toBeNull();
    expect(document.querySelector(".toystore-held-pin-badge")).toBeNull();
    const text = srSummary()?.textContent ?? "";
    expect(text).toContain("Location: Round 1/2 → Banished.");
    expect(text).toContain(dream.snapshot.cards[enemyCardId("neighbor")]!.name);
    expect(text).not.toContain("Toy Store:");
    leave(button);
    expect(locationPill()).toBeNull();
    expect(srSummary()).toBeNull();
  });

  it("warns with Jolt Awake whenever fear is in the scene and adds the eyelid + throttled heartbeat only on preview", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const home = setActiveLocation(dream, "home");
    zones.card(home).rounds = 1;
    zones.card("dmem:0").v = 2;
    for (const id of ["dmem:0", "bmem:0", enemyCardId("boss"), powerCardId("dad")]) zones.addToScene(id);
    const board = makeBoard();
    board.sync(dream.snapshot);
    vi.useFakeTimers();
    const button = endButton();
    const playProcedural = vi.fn();
    const ctx = makeContext(board, dream, { audio: audioStub(playProcedural) });
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);

    expect(button.textContent).toBe("End turn");
    expect(button.classList.contains("btn-fear-warning")).toBe(false);

    // Fear arrives: the warning is live without any hover, but no eyelid or preview yet.
    zones.addToScene(FEAR_CARD_ID);
    syncWith(board, layer, dream, ctx);
    expect(button.textContent).toBe("Jolt Awake");
    expect(button.classList.contains("btn-fear-warning")).toBe(true);
    expect(button.disabled).toBe(false);
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    expect(stepBadges()).toHaveLength(0);
    expect(playProcedural).not.toHaveBeenCalled();

    hover(button);
    expect(document.querySelector(".eyelid-vignette")?.parentElement).toBe(document.getElementById("app-root"));
    expect(document.querySelector(".eyelid-vignette")?.getAttribute("aria-hidden")).toBe("true");
    expect(playProcedural).toHaveBeenCalledTimes(1);
    expect(playProcedural).toHaveBeenCalledWith("fearHeartbeat");
    // Fear never joins the dark execution order, but the remaining resolvers and arcs still show.
    expect(stepBadges()).toHaveLength(2);
    expect(badgeStepFor(enemyCardId("boss"))).toBe("1");
    expect(badgeStepFor("dmem:0")).toBe("2");
    expect(badgeStepFor(FEAR_CARD_ID)).toBeNull();
    expect(arcPaths()).toHaveLength(2);
    // A caught fear also ends the location's stay early.
    expect(locationPill()?.textContent).toBe("Round 1/2 → Memory");
    expect(srSummary()?.textContent).toContain("Jolt Awake: YOUR WORST FEAR is in the scene.");
    expect(srSummary()?.textContent).toContain("Location: Round 1/2 → Memory.");
    expect(button.textContent).toBe("Jolt Awake");
    expect(button.classList.contains("btn-fear-warning")).toBe(true);

    leave(button);
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(srSummary()).toBeNull();
    expect(button.textContent).toBe("Jolt Awake");
    expect(button.classList.contains("btn-fear-warning")).toBe(true);
    expect(playProcedural).toHaveBeenCalledTimes(1);

    // Focus previews again; the heartbeat is throttled within 500ms, then fires again after it.
    button.focus();
    expect(document.querySelector(".eyelid-vignette")).not.toBeNull();
    expect(playProcedural).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    button.blur();
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    button.focus();
    expect(document.querySelector(".eyelid-vignette")).not.toBeNull();
    expect(playProcedural).toHaveBeenCalledTimes(2);
    button.blur();

    // Fear leaves: restore the label, the warning class and the eyelid behaviour.
    zones.moveToMemory(FEAR_CARD_ID);
    syncWith(board, layer, dream, ctx);
    expect(button.textContent).toBe("End turn");
    expect(button.classList.contains("btn-fear-warning")).toBe(false);
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    hover(button);
    expect(button.textContent).toBe("End turn");
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    expect(locationPill()?.textContent).toBe("Round 1/2 — Stays");
    expect(playProcedural).toHaveBeenCalledTimes(2);
    leave(button);

    // Destroying while the warning is active restores the button and detaches listeners.
    zones.addToScene(FEAR_CARD_ID);
    syncWith(board, layer, dream, ctx);
    expect(button.textContent).toBe("Jolt Awake");
    hover(button);
    expect(document.querySelector(".eyelid-vignette")).not.toBeNull();
    layer.destroy?.();
    expect(button.textContent).toBe("End turn");
    expect(button.classList.contains("btn-fear-warning")).toBe(false);
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    expect(stepBadges()).toHaveLength(0);
    hover(button);
    expect(stepBadges()).toHaveLength(0);
    expect(button.textContent).toBe("End turn");
  });

  it("shows no execution badges or threat arcs in Heaven, but keeps the location round pill", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const heaven = setActiveLocation(dream, "heaven");
    zones.card(heaven).rounds = 1;
    for (const id of ["dmem:0", "bmem:0", enemyCardId("boss"), powerCardId("dad")]) zones.addToScene(id);
    expect(computeEndTurnPreview(dream.snapshot).heavenActive).toBe(true);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const ctx = makeContext(board, dream);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);

    hover(button);
    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(document.querySelectorAll("#tactical-overlay-svg path")).toHaveLength(0);
    // The preview did run: the location pill proves it was not simply skipped.
    expect(locationPill()?.textContent).toBe("Round 1/2 — Stays");
    expect(locationPill()?.parentElement).toBe(cardElement("loc:heaven"));
    expect(srSummary()?.textContent).toContain("No dark cards will act.");
    expect(srSummary()?.textContent).toContain("0 threat arcs.");
    expect(srSummary()?.textContent).toContain("Location: Round 1/2 — Stays.");
    leave(button);
    expect(locationPill()).toBeNull();
    expect(srSummary()).toBeNull();
  });

  it("does not alter #bEnd's disabled state or swallow clicks, and skips preview while it is disabled", () => {
    const { dream } = createHarness();
    arrangeHomeStandoff(dream);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const clicks = vi.fn();
    button.addEventListener("click", clicks);
    const ctx = makeContext(board, dream);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);

    hover(button);
    expect(stepBadges()).toHaveLength(3);
    expect(button.disabled).toBe(false);
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicks).toHaveBeenCalledTimes(1);
    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(button.disabled).toBe(false);

    board.busy = true;
    board.sync(dream.snapshot);
    layer.onSync?.(dream.snapshot, ctx);
    expect(button.disabled).toBe(true);
    hover(button);
    expect(stepBadges()).toHaveLength(0);
    button.focus();
    expect(stepBadges()).toHaveLength(0);
    button.blur();

    board.busy = false;
    board.sync(dream.snapshot);
    layer.onSync?.(dream.snapshot, ctx);
    expect(button.disabled).toBe(false);
    hover(button);
    expect(stepBadges()).toHaveLength(3);
  });

  it("opens the preview on a 450ms long-press and clears it on pointerup, pointercancel and pointerleave", () => {
    const { dream } = createHarness();
    arrangeHomeStandoff(dream);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const ctx = makeContext(board, dream);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);
    vi.useFakeTimers();

    const pointerdown = () => button.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    pointerdown();
    expect(stepBadges()).toHaveLength(0);
    vi.advanceTimersByTime(449);
    expect(stepBadges()).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(stepBadges()).toHaveLength(3);
    button.dispatchEvent(new Event("pointerup", { bubbles: true }));
    expect(stepBadges()).toHaveLength(0);

    pointerdown();
    vi.advanceTimersByTime(450);
    expect(stepBadges()).toHaveLength(3);
    button.dispatchEvent(new Event("pointercancel", { bubbles: true }));
    expect(stepBadges()).toHaveLength(0);

    pointerdown();
    vi.advanceTimersByTime(450);
    expect(stepBadges()).toHaveLength(3);
    button.dispatchEvent(new Event("pointerleave", { bubbles: true }));
    expect(stepBadges()).toHaveLength(0);

    // Releasing before the threshold cancels the pending preview.
    pointerdown();
    vi.advanceTimersByTime(200);
    button.dispatchEvent(new Event("pointerup", { bubbles: true }));
    vi.advanceTimersByTime(1000);
    expect(stepBadges()).toHaveLength(0);

    // So does a click that lands before the threshold.
    pointerdown();
    vi.advanceTimersByTime(100);
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    vi.advanceTimersByTime(1000);
    expect(stepBadges()).toHaveLength(0);
  });

  it("clears an open preview on sync/cue/reset and wires itself through mountSpecLayers", () => {
    const { dream } = createHarness();
    const { home } = arrangeHomeStandoff(dream);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const playProcedural = vi.fn();
    const ctx = makeContext(board, dream, { audio: audioStub(playProcedural) });
    const mounted = mountSpecLayers(ctx);
    cleanups.push(() => mounted.destroy());

    const layer = mounted.layers.find((entry) => entry.name === "tactical-preview");
    expect(layer).toBeDefined();

    hover(button);
    expect(stepBadges()).toHaveLength(3);
    expect(locationPill()?.parentElement).toBe(cardElement(home));
    expect(srSummary()).not.toBeNull();

    // A second mouseenter rebuilds from the latest snapshot without duplicating nodes.
    dream.zones.addToScene(enemyCardId("bully"));
    hover(button);
    const afterBully = computeEndTurnPreview(dream.snapshot);
    expect(stepBadges()).toHaveLength(4);
    afterBully.executionOrder.forEach((entry) => {
      expect(badgeStepFor(entry.uid)).toBe(String(entry.step));
    });
    expect(afterBully.executionOrder.map((entry) => entry.uid)).toEqual([
      enemyCardId("ex"),
      enemyCardId("boss"),
      enemyCardId("bully"),
      "dmem:0",
    ]);
    expect(arcPaths()).toHaveLength(afterBully.threatArcs.length);

    // Board.sync fires as the board changes under an open preview: it must clear.
    board.sync(dream.snapshot);
    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(locationPill()).toBeNull();
    expect(srSummary()).toBeNull();
    expect(button.textContent).toBe("End turn");

    hover(button);
    expect(stepBadges()).toHaveLength(4);
    layer!.onCue?.({ kind: "deckShuffle" }, dream.snapshot, ctx);
    expect(stepBadges()).toHaveLength(0);
    expect(srSummary()).toBeNull();

    // Fear sync through the Board listener keeps the warning on without a hover.
    dream.zones.addToScene(FEAR_CARD_ID);
    board.sync(dream.snapshot);
    expect(button.textContent).toBe("Jolt Awake");
    expect(button.classList.contains("btn-fear-warning")).toBe(true);
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    hover(button);
    expect(document.querySelector(".eyelid-vignette")).not.toBeNull();
    expect(playProcedural).toHaveBeenCalledWith("fearHeartbeat");
    expect(locationPill()?.textContent).toBe("Round 1/2 → Memory");
    dream.zones.moveToMemory(FEAR_CARD_ID);
    board.sync(dream.snapshot);
    expect(button.textContent).toBe("End turn");
    expect(button.classList.contains("btn-fear-warning")).toBe(false);
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    expect(srSummary()).toBeNull();

    // resetView rebuilds #stage and calls onReset: preview, pills and classes are gone.
    hover(button);
    expect(stepBadges()).toHaveLength(4);
    board.resetView();
    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(locationPill()).toBeNull();
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    expect(srSummary()).toBeNull();
    expect(button.textContent).toBe("End turn");

    board.sync(dream.snapshot);
    hover(button);
    expect(stepBadges()).toHaveLength(4);
    expect(locationPill()?.textContent).toBe("Round 1/2 — Stays");
  });

  it("removes every preview node, class and listener on destroy", () => {
    const { dream } = createHarness();
    arrangeStoreHold(dream);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const ctx = makeContext(board, dream);
    const layer = createTacticalPreviewLayer();
    layer.init?.(ctx);

    hover(button);
    expect(stepBadges()).toHaveLength(2);
    expect(document.getElementById("tactical-overlay-svg")).not.toBeNull();
    expect(locationPill()?.textContent).toBe("Round 1/2 — Stays");
    expect(document.querySelector(".card.toystore-held-pin")).not.toBeNull();
    expect(document.querySelector(".toystore-held-pin-badge")?.textContent).toBe("Held by Toy Store");
    expect(cardElement("bmem:0").dataset.projected).toBe("true");

    layer.destroy?.();

    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(locationPill()).toBeNull();
    expect(document.querySelector(".card.toystore-held-pin")).toBeNull();
    expect(document.querySelector(".toystore-held-pin-badge")).toBeNull();
    expect(cardElement("bmem:0").dataset.projected).toBeUndefined();
    expect(cardElement("bmem:0").hasAttribute("title")).toBe(false);
    expect(srSummary()).toBeNull();
    expect(document.querySelectorAll("#stage .card")).toHaveLength(58);
    expect(button.textContent).toBe("End turn");

    // Listeners are detached: hovering no longer paints anything.
    hover(button);
    button.focus();
    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(locationPill()).toBeNull();
    expect(srSummary()).toBeNull();
    expect(document.querySelector(".card.toystore-held-pin")).toBeNull();
  });

  it("re-queries #bEnd lazily when the button is missing at init", () => {
    mountDom({ button: false });
    const { dream } = createHarness();
    arrangeHomeStandoff(dream);
    const board = makeBoard();
    const ctx = makeContext(board, dream);
    const layer = track(createTacticalPreviewLayer());

    expect(() => layer.init?.(ctx)).not.toThrow();

    const button = document.createElement("button");
    button.id = "bEnd";
    button.className = "go";
    button.textContent = "End turn";
    document.getElementById("ctl")!.prepend(button);

    board.sync(dream.snapshot);
    layer.onSync?.(dream.snapshot, ctx);
    hover(button);
    expect(stepBadges()).toHaveLength(3);
    leave(button);
    expect(stepBadges()).toHaveLength(0);
  });

  it("never mutates the snapshot across repeated preview cycles, even when deep-frozen", () => {
    const { dream } = createHarness();
    arrangeStoreHold(dream);
    const frozen = deepFreeze(dream.snapshot);
    const before = JSON.stringify(frozen);
    const gameBefore = JSON.stringify(dream.snapshot);
    const board = makeBoard();
    board.sync(frozen);
    const button = endButton();
    const ctx = makeContext(board, dream, {
      audio: audioStub(vi.fn()),
      getSnapshot: () => frozen,
    });
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);

    const expected = computeEndTurnPreview(frozen);
    expect(Object.isFrozen(frozen)).toBe(true);
    expect(expected.executionOrder.length).toBeGreaterThan(0);
    expect(expected.threatArcs.length).toBeGreaterThan(0);
    expect(() => computeEndTurnPreview(frozen)).not.toThrow();

    for (let cycle = 0; cycle < 10; cycle += 1) {
      expect(() => hover(button)).not.toThrow();
      expect(stepBadges()).toHaveLength(expected.executionOrder.length);
      expect(arcPaths()).toHaveLength(expected.threatArcs.length);
      expect(locationPill()?.textContent).toBe("Round 1/2 — Stays");
      expect(cardElement("bmem:0").classList.contains("toystore-held-pin")).toBe(true);
      expect(() => leave(button)).not.toThrow();
      expect(stepBadges()).toHaveLength(0);
      expect(document.getElementById("tactical-overlay-svg")).toBeNull();
      expect(locationPill()).toBeNull();
      expect(document.querySelector(".toystore-held-pin")).toBeNull();
    }

    expect(JSON.stringify(frozen)).toBe(before);
    expect(JSON.stringify(dream.snapshot)).toBe(gameBefore);
    expect(computeEndTurnPreview(frozen)).toEqual(expected);
  });

  it("tolerates a missing or throwing playProcedural hook and mounts the eyelid on body without #app-root", () => {
    mountDom({ appRoot: false });
    const { dream } = createHarness();
    const { zones } = dream;
    const home = setActiveLocation(dream, "home");
    zones.card(home).rounds = 1;
    zones.addToScene(FEAR_CARD_ID);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();

    // 1. Audio without playProcedural at all; init alone derives the warning from the snapshot.
    const noAudio = track(createTacticalPreviewLayer());
    noAudio.init?.(makeContext(board, dream, { audio: {} as DreamAudio }));
    expect(button.textContent).toBe("Jolt Awake");
    expect(button.classList.contains("btn-fear-warning")).toBe(true);
    expect(() => hover(button)).not.toThrow();
    expect(document.querySelector(".eyelid-vignette")?.parentElement).toBe(document.body);
    expect(stepBadges()).toHaveLength(0);
    leave(button);
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    noAudio.destroy?.();

    // 2. Audio whose playProcedural throws must not block the preview.
    const brokenAudio = track(createTacticalPreviewLayer());
    brokenAudio.init?.(
      makeContext(board, dream, {
        audio: audioStub(() => {
          throw new Error("audio graph unavailable");
        }),
      }),
    );
    expect(() => hover(button)).not.toThrow();
    expect(document.querySelector(".eyelid-vignette")?.parentElement).toBe(document.body);
    expect(button.textContent).toBe("Jolt Awake");
    leave(button);
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
  });
});
