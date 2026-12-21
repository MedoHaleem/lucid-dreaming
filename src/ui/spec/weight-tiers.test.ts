// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createHarness } from "../../test/helpers";
import type { DreamAudio } from "../audio";
import { Board } from "../board";
import ritualsLayer from "./layers/rituals.layer";
import type { SpecLayerContext } from "./types";

/* A weight tier shows a memory's value, so a face-down card must never have one. */

const CSS = readFileSync(resolve(process.cwd(), "src/styles/spec-rituals.css"), "utf8");
/** With the default ranks, index 9 has value 10 (apex) and 7 and 8 are heavy. */
const APEX = "bmem:9";
const HEAVY = "dmem:7";

function mountRituals(): { dream: ReturnType<typeof createHarness>["dream"]; sync(): void } {
  document.body.innerHTML =
    '<div id="app-root"><main id="app"></main><div id="wrap"><div id="stage"></div>' +
    '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div></div></div>';
  const { dream } = createHarness();
  const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
  const ctx: SpecLayerContext = {
    board,
    audio: {} as unknown as DreamAudio,
    getSnapshot: () => dream.snapshot,
    getFast: () => true,
    root: document.getElementById("wrap")!,
  };
  board.resetView();
  ritualsLayer.onReset(ctx);
  const sync = (): void => {
    board.sync(dream.snapshot);
    ritualsLayer.onSync(dream.snapshot, ctx);
  };
  sync();
  return { dream, sync };
}

function card(id: string): HTMLElement {
  return document.querySelector<HTMLElement>(`#stage .card[data-card-id="${id}"]`)!;
}

function expectHidden(id: string): void {
  expect(card(id).classList.contains("down")).toBe(true);
  expect(card(id).dataset.weightTier).toBeUndefined();
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("memory weight tiers and face-down cards", () => {
  it("never tags a face-down card in the visions, the memory pile or the locked room", () => {
    const { dream, sync } = mountRituals();
    expectHidden(APEX);
    expectHidden(HEAVY);

    dream.zones.moveToMemory(APEX);
    dream.zones.lockInRoom(HEAVY, false);
    sync();
    expectHidden(APEX);
    expectHidden(HEAVY);
    expect(document.querySelectorAll("#stage .card.down[data-weight-tier]")).toHaveLength(0);
  });

  it("adds the tier when a card turns face-up and clears it when it turns down again", () => {
    const { dream, sync } = mountRituals();
    dream.zones.addToScene(APEX);
    dream.zones.lockInRoom(HEAVY, true);
    sync();
    expect(card(APEX).dataset.weightTier).toBe("apex");
    expect(card(HEAVY).dataset.weightTier).toBe("heavy");

    dream.zones.moveToMemory(APEX);
    dream.zones.returnToVisions(HEAVY, { shuffle: false, fresh: true });
    sync();
    expectHidden(APEX);
    expectHidden(HEAVY);
  });

  it("keeps every tier rim off a face-down card in CSS as well", () => {
    // Rims sit on the card itself; the rules inside its hidden face are safe.
    const rims = CSS.match(/#stage \.card[^\s{},]*\[data-weight-tier[^\s{},]*::before/g) ?? [];
    expect(rims.length).toBeGreaterThanOrEqual(4);
    for (const selector of rims) expect(selector).toContain(":not(.down)");
  });
});
