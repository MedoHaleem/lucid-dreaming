// @vitest-environment happy-dom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dream } from "../../game/dream";
import { HeadlessHost } from "../../game/headless-host";
import { computeEndTurnPreview } from "../../game/preview";
import { createRandom } from "../../game/random";
import {
  enemyCardId,
  FEAR_CARD_ID,
  powerCardId,
  type DreamSnapshot,
} from "../../game/types";
import { createHarness, DEFAULT_RANKS, setActiveLocation } from "../../test/helpers";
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

function previewToggle(): HTMLButtonElement | null {
  return document.getElementById("bPreview") as HTMLButtonElement | null;
}

function intentLegend(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".tactical-intent-legend");
}

function legendRows(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".tactical-intent-legend__row"));
}

function arcStepBadges(): SVGGElement[] {
  return Array.from(document.querySelectorAll<SVGGElement>("#tactical-overlay-svg .threat-arc-step"));
}

function fearBanner(): HTMLElement | null {
  return document.getElementById("tactical-fear-banner");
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
  it.each([
    ["rooftop", "the Quiet Rooftop → may strengthen a bright memory"],
    ["subway", "the Empty Subway → may turn a weak bright memory dark"],
  ] as const)("says what %s does after dark", (place, line) => {
    const dream: Dream = new Dream({
      ranks: DEFAULT_RANKS,
      host: new HeadlessHost(() => dream.snapshot, (request) => {
        throw new Error(`Unexpected choice: ${request.title}`);
      }),
      rng: createRandom(42),
      expansion: { poolMode: "deep-rem", depth: 1, fullMemories: false },
    });
    setActiveLocation(dream, place);
    dream.zones.addToScene(dream.zones.allCards().find((card) => card.kind === "bmem")!.id);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(makeContext(board, dream));
    hover(endButton());
    expect(legendRows().map((row) => row.textContent).join("\n")).toContain(line);
  });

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
    expect(intentLegend()).toBeNull();
    expect(arcStepBadges()).toHaveLength(0);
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
    expect(intentLegend()).toBeNull();
    expect(arcStepBadges()).toHaveLength(0);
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

  it("shows the dark cards acting again while Heaven's text is hushed", () => {
    const { dream } = createHarness();
    setActiveLocation(dream, "heaven");
    for (const id of ["dmem:0", "bmem:0"]) dream.zones.addToScene(id);
    const board = makeBoard();
    const snapshot: DreamSnapshot = { ...dream.snapshot, locationTextBlanked: true };
    board.sync(snapshot);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(makeContext(board, dream, { getSnapshot: () => snapshot }));

    hover(endButton());
    expect(stepBadges()).toHaveLength(1);
    expect(arcPaths()).toHaveLength(1);
    expect(srSummary()?.textContent).not.toContain("No dark cards will act.");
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
    const toggleBeforeDestroy = previewToggle();
    expect(toggleBeforeDestroy?.parentElement).toBe(document.getElementById("ctl"));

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
    // The layer-owned toggle is removed with every other node it added.
    expect(previewToggle()).toBeNull();
    expect(toggleBeforeDestroy?.isConnected).toBe(false);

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

describe("tactical preview — pinned touch / keyboard preview", () => {
  it("mounts #bPreview next to #bEnd and pins the preview across pointerup, pointerleave and blur", () => {
    const { dream } = createHarness();
    arrangeHomeStandoff(dream);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(makeContext(board, dream));

    const toggle = previewToggle();
    expect(toggle).not.toBeNull();
    expect(toggle?.type).toBe("button");
    expect(toggle?.parentElement).toBe(document.getElementById("ctl"));
    expect(toggle?.previousElementSibling).toBe(button);
    expect(toggle?.textContent).toBe("Preview scene end");
    expect(toggle?.getAttribute("aria-pressed")).toBe("false");
    expect(toggle?.disabled).toBe(false);

    toggle!.click();
    expect(stepBadges()).toHaveLength(3);
    expect(toggle?.textContent).toBe("Hide preview");
    expect(toggle?.getAttribute("aria-pressed")).toBe("true");
    expect(srSummary()?.textContent).toContain("4 threat arcs.");
    expect(intentLegend()).not.toBeNull();

    // A pinned preview survives every gesture that closes a transient hover one.
    button.dispatchEvent(new Event("pointerup", { bubbles: true }));
    button.dispatchEvent(new Event("pointercancel", { bubbles: true }));
    button.dispatchEvent(new Event("pointerleave", { bubbles: true }));
    button.dispatchEvent(new Event("mouseleave"));
    button.focus();
    button.blur();
    expect(stepBadges()).toHaveLength(3);
    expect(locationPill()?.textContent).toBe("Round 1/2 — Stays");
    expect(toggle?.textContent).toBe("Hide preview");
    expect(toggle?.getAttribute("aria-pressed")).toBe("true");

    // Hover preview still works on top of a pinned one; leaving it does not close.
    hover(button);
    expect(stepBadges()).toHaveLength(3);
    leave(button);
    expect(stepBadges()).toHaveLength(3);

    // Toggling again closes everything the preview added.
    toggle!.click();
    expect(stepBadges()).toHaveLength(0);
    expect(document.getElementById("tactical-overlay-svg")).toBeNull();
    expect(locationPill()).toBeNull();
    expect(intentLegend()).toBeNull();
    expect(arcStepBadges()).toHaveLength(0);
    expect(srSummary()).toBeNull();
    expect(toggle?.textContent).toBe("Preview scene end");
    expect(toggle?.getAttribute("aria-pressed")).toBe("false");
  });

  it("closes a pinned preview on #bEnd, Escape, outside click/pointerdown, sync, cue and reset", () => {
    const { dream } = createHarness();
    arrangeHomeStandoff(dream);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const ctx = makeContext(board, dream);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);
    const toggle = previewToggle()!;

    const open = (): void => {
      if (toggle.getAttribute("aria-pressed") !== "true") toggle.click();
      expect(stepBadges()).toHaveLength(3);
    };
    const expectClosed = (): void => {
      expect(stepBadges()).toHaveLength(0);
      expect(document.getElementById("tactical-overlay-svg")).toBeNull();
      expect(intentLegend()).toBeNull();
      expect(srSummary()).toBeNull();
      expect(toggle.textContent).toBe("Preview scene end");
      expect(toggle.getAttribute("aria-pressed")).toBe("false");
    };

    // Clicking the real end-turn button dismisses the preview; the app's own
    // listener still receives the click (the layer never stops propagation).
    const appClicks = vi.fn();
    button.addEventListener("click", appClicks);
    open();
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expectClosed();
    expect(appClicks).toHaveBeenCalledTimes(1);

    // Escape works even though focus is not on #bEnd.
    open();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expectClosed();

    // Clicking anywhere outside the preview pair closes it...
    open();
    document.getElementById("bJour")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expectClosed();

    // ...and so does an outside pointerdown (e.g. tapping the stage or a card).
    open();
    document.getElementById("stage")!.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true }),
    );
    expectClosed();

    // A sync, cue or reset invalidates the pinned snapshot.
    open();
    board.sync(dream.snapshot);
    layer.onSync?.(dream.snapshot, ctx);
    expectClosed();

    open();
    layer.onCue?.({ kind: "deckShuffle" }, dream.snapshot, ctx);
    expectClosed();

    open();
    layer.onReset?.(ctx);
    expectClosed();

    // The toggle still works after those cycles.
    open();
    toggle.click();
    expectClosed();
  });

  it("mirrors #bEnd's disabled state on #bPreview and refuses to pin while the board is busy", () => {
    const { dream } = createHarness();
    arrangeHomeStandoff(dream);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const ctx = makeContext(board, dream);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);
    const toggle = previewToggle()!;

    board.busy = true;
    board.sync(dream.snapshot);
    layer.onSync?.(dream.snapshot, ctx);
    expect(button.disabled).toBe(true);
    expect(toggle.disabled).toBe(true);
    // Dispatch directly: happy-dom, like browsers, will not click a disabled
    // button, but the handler must also refuse a synthetic activation.
    toggle.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(stepBadges()).toHaveLength(0);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.textContent).toBe("Preview scene end");
    button.focus();
    expect(stepBadges()).toHaveLength(0);
    button.blur();

    board.busy = false;
    board.sync(dream.snapshot);
    layer.onSync?.(dream.snapshot, ctx);
    expect(toggle.disabled).toBe(false);
    toggle.click();
    expect(stepBadges()).toHaveLength(3);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.textContent).toBe("Hide preview");
  });

  it("re-mounts #bPreview lazily when #bEnd or #ctl is rebuilt", async () => {
    mountDom({ button: false });
    const { dream } = createHarness();
    arrangeHomeStandoff(dream);
    const board = makeBoard();
    const ctx = makeContext(board, dream);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);

    // No #bEnd yet: the toggle still mounts, and moves beside #bEnd when it appears.
    const firstToggle = previewToggle();
    const ctl = document.getElementById("ctl")!;
    expect(firstToggle?.parentElement).toBe(ctl);
    const lateEnd = document.createElement("button");
    lateEnd.id = "bEnd";
    lateEnd.className = "go";
    lateEnd.textContent = "End turn";
    ctl.prepend(lateEnd);
    board.sync(dream.snapshot);
    layer.onSync?.(dream.snapshot, ctx);
    expect(document.getElementById("bEnd")).toBe(lateEnd);
    expect(previewToggle()).toBe(firstToggle);
    expect(firstToggle?.previousElementSibling).toBe(lateEnd);
    hover(lateEnd);
    expect(stepBadges()).toHaveLength(3);
    leave(lateEnd);
    expect(stepBadges()).toHaveLength(0);

    // Rebuilding the whole control bar: the old toggle leaves with it and the
    // observer re-mounts a fresh one beside the fresh #bEnd without a hook call.
    const wrap = document.getElementById("wrap")!;
    ctl.remove();
    const newCtl = document.createElement("div");
    newCtl.className = "row";
    newCtl.id = "ctl";
    newCtl.innerHTML =
      '<button class="go" id="bEnd">End turn</button><button id="bJour">Dream journal</button>';
    wrap.appendChild(newCtl);
    await new Promise<void>((done) => {
      window.setTimeout(done, 0);
    });

    const freshEnd = document.getElementById("bEnd") as HTMLButtonElement;
    const freshToggle = previewToggle();
    expect(freshEnd).not.toBe(lateEnd);
    expect(freshToggle).not.toBeNull();
    expect(freshToggle).not.toBe(firstToggle);
    expect(firstToggle?.isConnected).toBe(false);
    expect(freshToggle?.parentElement).toBe(newCtl);
    expect(freshToggle?.previousElementSibling).toBe(freshEnd);

    freshToggle!.click();
    expect(stepBadges()).toHaveLength(3);
    expect(freshToggle?.textContent).toBe("Hide preview");
    expect(freshToggle?.getAttribute("aria-pressed")).toBe("true");
    freshToggle!.click();
    expect(stepBadges()).toHaveLength(0);

    // Hooks and the fresh #bEnd keep working after the rebuild.
    layer.onSync?.(dream.snapshot, ctx);
    freshEnd.focus();
    expect(stepBadges()).toHaveLength(3);
    freshEnd.blur();
    expect(stepBadges()).toHaveLength(0);
  });
});

describe("tactical preview — enemy causal intent legend", () => {
  it("renders a numbered role=note legend from threatArcs, matches execution order and removes it on leave", () => {
    const { dream } = createHarness();
    arrangeHomeStandoff(dream);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    const ctx = makeContext(board, dream);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);
    const snapshot = dream.snapshot;
    const expected = computeEndTurnPreview(snapshot);

    hover(button);

    const legend = intentLegend();
    expect(legend).not.toBeNull();
    expect(legend?.parentElement).toBe(document.getElementById("stage"));
    expect(legend?.getAttribute("role")).toBe("note");
    expect(legend?.getAttribute("aria-label")).toBe("Possible outcomes if you end the scene");
    expect(legend?.getAttribute("aria-hidden")).toBeNull();
    expect(legend?.hasAttribute("aria-live")).toBe(false);
    expect(legend?.getAttribute("role")).not.toBe("status");

    const rows = legendRows();
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.dataset.fromUid)).toEqual([
      enemyCardId("ex"),
      enemyCardId("boss"),
      "dmem:0",
    ]);
    expect(rows.map((row) => row.dataset.arcKind)).toEqual([
      "shove-risk",
      "shove-risk",
      "corrupt-risk",
    ]);
    expect(
      rows.map((row) => row.querySelector(".tactical-intent-legend__step")?.textContent),
    ).toEqual(["1", "2", "3"]);
    const rowTexts = rows.map((row) => row.querySelector(".tactical-intent-legend__text")?.textContent);
    expect(rowTexts).toEqual([
      `${snapshot.cards[enemyCardId("ex")]!.name} → 1 ally may be pushed back`,
      `${snapshot.cards[enemyCardId("boss")]!.name} → 1 ally may be pushed back`,
      `${snapshot.cards["dmem:0"]!.name} → 2 bright memories may be banished`,
    ]);

    // Arcs and their numbered roundels match the execution badges on the cards.
    const paths = arcPaths();
    const stepByUid = new Map(expected.executionOrder.map((entry) => [entry.uid, entry.step]));
    expect(paths).toHaveLength(4);
    paths.forEach((path) => {
      const fromUid = path.getAttribute("data-from-uid")!;
      expect(path.getAttribute("data-from-step")).toBe(String(stepByUid.get(fromUid)));
      expect(path.querySelector("title")?.textContent).toContain(snapshot.cards[fromUid]!.name);
    });
    const markers = arcStepBadges();
    expect(markers).toHaveLength(4);
    expect(markers.map((marker) => marker.dataset.step)).toEqual(
      paths.map((path) => path.getAttribute("data-from-step")),
    );
    markers.forEach((marker) => {
      expect(marker.querySelector("text")?.textContent).toBe(marker.dataset.step);
      expect(marker.getAttribute("aria-hidden")).toBeNull();
      expect(marker.closest("#tactical-overlay-svg")?.getAttribute("aria-hidden")).toBe("true");
    });

    // No second live region: the existing hidden summary carries the same rows.
    const summary = srSummary();
    expect(summary?.getAttribute("role")).toBe("status");
    expect(summary?.textContent).toContain("Possible outcomes:");
    rowTexts.forEach((text, index) => {
      expect(summary?.textContent).toContain(`${index + 1}. ${text}`);
    });

    leave(button);
    expect(intentLegend()).toBeNull();
    expect(arcStepBadges()).toHaveLength(0);
    expect(arcPaths()).toHaveLength(0);
    expect(srSummary()).toBeNull();

    // A second ally makes each enemy's row plural and adds one arc per victim.
    dream.zones.addToScene(powerCardId("mom"));
    syncWith(board, layer, dream, ctx);
    hover(button);
    const pluralRows = legendRows();
    expect(pluralRows).toHaveLength(3);
    expect(
      pluralRows.map((row) => row.querySelector(".tactical-intent-legend__text")?.textContent),
    ).toEqual([
      `${snapshot.cards[enemyCardId("ex")]!.name} → 2 allies may be pushed back`,
      `${snapshot.cards[enemyCardId("boss")]!.name} → 2 allies may be pushed back`,
      `${snapshot.cards["dmem:0"]!.name} → 2 bright memories may be banished`,
    ]);
    expect(arcPaths()).toHaveLength(6);
    expect(arcStepBadges()).toHaveLength(6);
    expect(srSummary()?.textContent).toContain("6 threat arcs.");
    leave(button);
    expect(intentLegend()).toBeNull();
  });
});

describe("tactical preview — persistent fear banner", () => {
  function arrangeFear(dream: Dream): void {
    const { zones } = dream;
    const home = setActiveLocation(dream, "home");
    zones.card(home).rounds = 1;
    zones.card("dmem:0").v = 2;
    for (const id of ["dmem:0", "bmem:0", enemyCardId("boss"), powerCardId("dad")]) zones.addToScene(id);
    zones.addToScene(FEAR_CARD_ID);
  }

  it("shows a persistent status banner with a hint on how the fear leaves, links it from Jolt Awake and reuses one live region", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const home = setActiveLocation(dream, "home");
    zones.card(home).rounds = 1;
    zones.card("dmem:0").v = 2;
    for (const id of ["dmem:0", "bmem:0", enemyCardId("boss"), powerCardId("dad")]) zones.addToScene(id);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const button = endButton();
    button.setAttribute("aria-describedby", "turn-help");
    const ctx = makeContext(board, dream);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);

    expect(fearBanner()).toBeNull();
    expect(button.getAttribute("aria-describedby")).toBe("turn-help");
    expect(button.textContent).toBe("End turn");

    zones.addToScene(FEAR_CARD_ID);
    syncWith(board, layer, dream, ctx);

    const banner = fearBanner();
    expect(banner).not.toBeNull();
    expect(banner?.parentElement).toBe(document.getElementById("ctl"));
    expect(document.getElementById("ctl")?.firstElementChild).toBe(banner);
    expect(banner?.getAttribute("role")).toBe("status");
    expect(banner?.getAttribute("aria-live")).toBe("polite");
    expect(banner?.getAttribute("aria-atomic")).toBe("true");
    expect(banner?.textContent).toContain(
      "YOUR WORST FEAR is in the scene — ending the scene wakes you now.",
    );
    // Nothing can banish the fear, so the hint names what does work.
    expect(banner?.textContent).toContain("It cannot be banished, only driven away: Fight, Run");
    expect(button.textContent).toBe("Jolt Awake");
    expect(button.classList.contains("btn-fear-warning")).toBe(true);
    // The pre-existing description survives; the banner id is appended.
    expect(button.getAttribute("aria-describedby")).toBe("turn-help tactical-fear-banner");

    // Exactly one persistent live announcement and one banner node.
    expect(document.querySelectorAll("#tactical-fear-banner")).toHaveLength(1);
    const fearStatuses = [...document.querySelectorAll<HTMLElement>('[role="status"]')].filter(
      (node) => node.textContent?.includes("YOUR WORST FEAR is in the scene"),
    );
    expect(fearStatuses).toEqual([banner]);

    // Repeated syncs and previews reuse the same node instead of re-announcing.
    syncWith(board, layer, dream, ctx);
    expect(fearBanner()).toBe(banner);
    expect(button.getAttribute("aria-describedby")).toBe("turn-help tactical-fear-banner");
    hover(button);
    expect(fearBanner()).toBe(banner);
    expect(document.querySelectorAll("#tactical-fear-banner")).toHaveLength(1);
    const summary = srSummary();
    expect(summary?.textContent).toContain("Jolt Awake: YOUR WORST FEAR is in the scene.");
    expect(summary?.textContent).toContain("Possible outcomes:");
    leave(button);
    expect(fearBanner()).toBe(banner);
    expect(button.textContent).toBe("Jolt Awake");
    expect(button.classList.contains("btn-fear-warning")).toBe(true);

    // Fear leaves: the banner, the description link and the crimson state go.
    zones.moveToMemory(FEAR_CARD_ID);
    syncWith(board, layer, dream, ctx);
    expect(fearBanner()).toBeNull();
    expect(button.getAttribute("aria-describedby")).toBe("turn-help");
    expect(button.textContent).toBe("End turn");
    expect(button.classList.contains("btn-fear-warning")).toBe(false);
    expect(fearStatuses.every((node) => !node.isConnected)).toBe(true);

    // Destroying while fear is back removes the banner and restores the button.
    zones.addToScene(FEAR_CARD_ID);
    syncWith(board, layer, dream, ctx);
    expect(fearBanner()).not.toBeNull();
    expect(button.textContent).toBe("Jolt Awake");
    layer.destroy?.();
    expect(fearBanner()).toBeNull();
    expect(button.getAttribute("aria-describedby")).toBe("turn-help");
    expect(button.textContent).toBe("End turn");
    expect(button.classList.contains("btn-fear-warning")).toBe(false);
    expect(document.querySelectorAll("#tactical-fear-banner")).toHaveLength(0);
  });

  it("mounts the banner on init when fear is already in the scene and re-applies it if #bEnd is rebuilt", async () => {
    const { dream } = createHarness();
    arrangeFear(dream);
    const board = makeBoard();
    board.sync(dream.snapshot);
    const oldEnd = endButton();
    const ctx = makeContext(board, dream);
    const layer = track(createTacticalPreviewLayer());
    layer.init?.(ctx);

    expect(fearBanner()).not.toBeNull();
    expect(oldEnd.textContent).toBe("Jolt Awake");
    expect(oldEnd.classList.contains("btn-fear-warning")).toBe(true);
    expect(oldEnd.getAttribute("aria-describedby")).toBe("tactical-fear-banner");

    const ctl = document.getElementById("ctl")!;
    const newEnd = document.createElement("button");
    newEnd.id = "bEnd";
    newEnd.className = "go";
    newEnd.textContent = "End turn";
    oldEnd.replaceWith(newEnd);
    await new Promise<void>((done) => {
      window.setTimeout(done, 0);
    });

    // The observer re-attaches #bEnd and hands it the persistent warning state.
    expect(endButton()).toBe(newEnd);
    expect(newEnd.textContent).toBe("Jolt Awake");
    expect(newEnd.classList.contains("btn-fear-warning")).toBe(true);
    expect(newEnd.getAttribute("aria-describedby")).toBe("tactical-fear-banner");
    expect(fearBanner()?.parentElement).toBe(ctl);
    expect(previewToggle()?.previousElementSibling).toBe(newEnd);
    // The warning still behaves: hover adds the eyelid, leave keeps the banner.
    hover(newEnd);
    expect(document.querySelector(".eyelid-vignette")).not.toBeNull();
    expect(fearBanner()).not.toBeNull();
    leave(newEnd);
    expect(document.querySelector(".eyelid-vignette")).toBeNull();
    expect(newEnd.textContent).toBe("Jolt Awake");
  });
});

describe("tactical preview & touch CSS contract", () => {
  const TACTICAL_CSS = readFileSync(resolve(process.cwd(), "src/styles/spec-tactical.css"), "utf8");
  const TOUCH_CSS = readFileSync(resolve(process.cwd(), "src/styles/spec-touch.css"), "utf8");

  it("styles the preview toggle, causal legend, numbered arcs and persistent fear banner", () => {
    expect(TACTICAL_CSS).toContain("#ctl #bPreview");
    expect(TACTICAL_CSS).toContain('#ctl #bPreview[aria-pressed="true"]');
    expect(TACTICAL_CSS).toContain(".tactical-intent-legend");
    expect(TACTICAL_CSS).toContain(".tactical-intent-legend__step");
    expect(TACTICAL_CSS).toContain(".threat-arc-step");
    expect(TACTICAL_CSS).toContain("#tactical-overlay-svg .threat-arc-step text");
    expect(TACTICAL_CSS).toContain(".tactical-fear-banner");
    expect(TACTICAL_CSS).toContain("#ctl #bEnd.btn-fear-warning");
    // The legend sits inside the stage above arc z-index and is non-interactive.
    expect(TACTICAL_CSS).toMatch(/\.tactical-intent-legend\s*\{[^}]*pointer-events:\s*none/s);
    expect(TACTICAL_CSS).toMatch(/\.tactical-intent-legend\s*\{[^}]*z-index:\s*1600/s);
    // Mobile legend rules keep it inside the stage rather than over #ctl.
    expect(TACTICAL_CSS).toMatch(/@media \(max-width: 600px\)[\s\S]*\.tactical-intent-legend/);
  });

  it("provides >=44px touch targets, safe-area padding and non-hover essentials", () => {
    expect(TOUCH_CSS).toContain("(pointer: coarse)");
    expect(TOUCH_CSS).toContain("(hover: none)");
    expect(TOUCH_CSS).toContain("(any-pointer: coarse)");
    expect(TOUCH_CSS).toContain("env(safe-area-inset-bottom");
    expect(TOUCH_CSS).toContain("env(safe-area-inset-left");
    expect(TOUCH_CSS).toContain("env(safe-area-inset-right");
    for (const selector of [
      "#ctl #bPreview",
      "#ctl button",
      "#bRoom",
      ".contest-pill",
      ".rk",
      '#stage .card[role="button"]',
    ]) {
      expect(TOUCH_CSS).toContain(selector);
    }
    expect(TOUCH_CSS).toMatch(/min-height:\s*(44|48|52)px/);
    expect(TOUCH_CSS).toContain("min-width: 44px");
    expect(TOUCH_CSS).toContain("touch-action: pan-y");
    // Drag feedback and a suppressed-click state exist for pointer ranking.
    expect(TOUCH_CSS).toContain(".rk--dragging");
    expect(TOUCH_CSS).toContain(".rk--drop-target");
  });
});
