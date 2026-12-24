// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATIENT_DECKS } from "../game/campaign/patients";
import { abilityActorId } from "../game/types";
import { createHarness, takeFirst } from "../test/helpers";
import { Board, descriptionFitBounds, estimateDescriptionFit } from "./board";

function mountBoardDom(): void {
  document.body.innerHTML =
    '<div id="page-paint"></div><main id="app"></main><div id="wrap"><div id="stage"></div>' +
    '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

async function mountBoard() {
  const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
  await dream.start();
  const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
  board.resetView();
  board.sync(dream.snapshot);
  return { board, dream };
}

describe("locked-room stack", () => {
  beforeEach(mountBoardDom);

  it("keeps the whole stack inside the board for 1 to 12 cards", () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    const base = dream.snapshot;
    const pool = [...base.zones.lockedRoom, ...base.zones.visions];
    const wrap = document.getElementById("wrap")!;
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    for (const width of [1000, 1280, 1600]) {
      Object.defineProperty(wrap, "clientWidth", { value: width, configurable: true });
      for (let count = 1; count <= 12; count += 1) {
        board.resetView();
        board.sync({
          ...base,
          zones: {
            ...base.zones,
            lockedRoom: pool.slice(0, count),
            visions: pool.slice(count),
          },
        });
        const lefts = pool.slice(0, count).map((id) => {
          const element = board.elementFor(id)!;
          const x = Number(/translate\(\s*(-?[\d.]+)px/.exec(element.style.transform)?.[1]);
          expect(x + parseFloat(element.style.width), `${count} cards at ${width}px`).toBeLessThan(
            width,
          );
          return x;
        });
        // Every card still peeks out from under the next one.
        expect(new Set(lefts).size).toBe(count);
      }
    }
    board.stopAmbient();
  });
});

describe("keyboard and tactile card states", () => {
  beforeEach(mountBoardDom);

  it("exposes ready abilities as named keyboard buttons with a lift state", async () => {
    const { board, dream } = await mountBoard();
    const ready = dream.snapshot.actors.find(
      (actor) => actor.kind === "ability" && actor.playable && actor.rest === 0,
    );
    expect(ready).toBeDefined();
    const card = document.querySelector<HTMLElement>(`.card[data-card-id="${ready!.id}"]`)!;

    expect(card.dataset.lift).toBe("true");
    expect(card.getAttribute("role")).toBe("button");
    expect(card.tabIndex).toBe(0);
    expect(card.getAttribute("aria-label")).toContain("Ready to play");
    expect(card.querySelector(".sigil-lucid")).not.toBeNull();
    expect(card.querySelector(".sigil-lucid svg")).not.toBeNull();
    expect(card.querySelector(".impasto")).not.toBeNull();

    dream.setActorRest(ready!.id, 2);
    board.sync(dream.snapshot);
    expect(card.dataset.rest).toBe("2");
    expect(card.dataset.lift).toBe("false");
    expect(card.getAttribute("aria-label")).toContain("Resting");
    expect(card.style.transform).toContain("rotate(90deg)");
  });

  it("mounts the Starry Night stage ornaments and ambient canvas", async () => {
    const { board, dream } = await mountBoard();
    expect(document.querySelectorAll(".halo-memory i")).toHaveLength(4);
    expect(document.querySelector(".cypress-right")).not.toBeNull();
    expect(document.querySelector(".cypress-left")).not.toBeNull();
    expect(document.querySelector(".frame-swirls")).not.toBeNull();
    expect(document.querySelector("#flow-field")).not.toBeNull();
    expect(document.querySelector("#sky-particles")).not.toBeNull();
    expect(document.querySelector("#fear-particles")).not.toBeNull();
    expect(document.querySelector("#fx-particles")).not.toBeNull();
    expect(document.querySelectorAll(".bg-layer")).toHaveLength(3);

    const cards = [...document.querySelectorAll<HTMLElement>(".card")];
    expect(cards.every((card) => card.dataset.lift !== undefined)).toBe(true);
    expect(cards.some((card) => card.dataset.kind === "bmem")).toBe(true);

    // Resetting for a new dream replaces, rather than duplicates, the ambient stage.
    board.resetView();
    board.sync(dream.snapshot);
    expect(document.querySelectorAll("#stage-bg")).toHaveLength(1);
    expect(document.querySelectorAll("#sky-particles")).toHaveLength(1);
    expect(document.querySelectorAll("#fear-particles")).toHaveLength(1);
    expect(document.querySelectorAll("#fx-particles")).toHaveLength(1);
    expect(document.querySelectorAll(".halo-memory")).toHaveLength(1);
  });

  it("shows a place instead of the painted skies until it is taken away or the board starts anew", async () => {
    const { board, dream } = await mountBoard();
    const stage = document.getElementById("stage")!;
    const count = (selector: string): number => stage.querySelectorAll(selector).length;
    board.showPlace("room.webp", true);
    board.sync(dream.snapshot);
    expect(stage.dataset.place).toBe("");
    expect(stage.querySelector("#stage-bg")!.firstElementChild!.getAttribute("src")).toBe("room.webp");
    expect(count(".place-unwinds i")).toBeGreaterThan(3);

    // Every disc ends before the spiral does; only its own end removes it.
    const ended = (element: Element): boolean => element.dispatchEvent(new Event("animationend", { bubbles: true }));
    ended(stage.querySelector(".place-unwinds i")!);
    expect(count(".place-unwinds")).toBe(1);
    ended(stage.querySelector(".place-unwinds")!);
    expect(count(".place-unwinds")).toBe(0);
    expect(count(".bg-place")).toBe(1);

    board.showPlace("other.webp");
    expect(count(".bg-place")).toBe(1);
    expect(count(".place-unwinds")).toBe(0);
    board.showPlace(null);
    expect(count(".bg-place")).toBe(0);
    expect(stage.dataset.place).toBeUndefined();

    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    board.showPlace("room.webp", true);
    vi.restoreAllMocks();
    expect(count(".place-unwinds"), "with reduced motion it is simply there").toBe(0);
    board.resetView();
    expect(count(".bg-place")).toBe(0);
    expect(stage.dataset.place).toBeUndefined();
  });

  it("dims non-candidates and promotes only the active targets", async () => {
    const { board, dream } = await mountBoard();
    const fightId = abilityActorId("fight");
    const bmem = "bmem:0";
    const dmem = "dmem:0";
    dream.zones.addToScene(bmem);
    dream.zones.addToScene(dmem);
    board.selectionIds = new Set([bmem]);
    board.sync(dream.snapshot);

    const bmemEl = document.querySelector<HTMLElement>(`.card[data-card-id="${bmem}"]`)!;
    const dmemEl = document.querySelector<HTMLElement>(`.card[data-card-id="${dmem}"]`)!;
    const fightEl = document.querySelector<HTMLElement>(`.card[data-card-id="${fightId}"]`)!;
    expect(bmemEl.classList.contains("cand")).toBe(true);
    expect(bmemEl.dataset.lift).toBe("true");
    expect(bmemEl.tabIndex).toBe(0);
    expect(dmemEl.classList.contains("dim")).toBe(true);
    expect(dmemEl.dataset.lift).toBe("false");
    expect(dmemEl.tabIndex).toBe(-1);
    expect(fightEl.classList.contains("dim")).toBe(true);
    expect(fightEl.dataset.lift).toBe("false");

    board.selectionIds = null;
    board.sync(dream.snapshot);
    expect(bmemEl.classList.contains("cand")).toBe(false);
    expect(bmemEl.dataset.lift).toBe("true");
    expect(bmemEl.querySelector(".sigil-sun")).not.toBeNull();
    expect(dmemEl.querySelector(".sigil-crescent")).not.toBeNull();
  });

  it("names a patient's fear as a fear, not a Boss Fear", () => {
    const { dream } = createHarness({ patient: PATIENT_DECKS.mariam });
    dream.zones.addToScene("fear:mariam");
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    board.sync(dream.snapshot);
    const label = document
      .querySelector<HTMLElement>('.card[data-card-id="fear:mariam"]')!
      .getAttribute("aria-label");
    expect(label).toContain("The Wrong Name");
    expect(label).toContain("Your worst fear");
    expect(label).not.toContain("Boss fear");
    board.stopAmbient();
  });

  it("marks invalid ready abilities flat while keeping their explanation available", async () => {
    const { board, dream } = await mountBoard();
    // Clear the scene so Fight has no legal target; its rule is still advertised.
    for (const id of [...dream.snapshot.zones.scene]) {
      dream.zones.returnToVisions(id, { shuffle: false, fresh: true });
    }
    const fightId = abilityActorId("fight");
    dream.setActorRest(fightId, 0);
    board.sync(dream.snapshot);
    expect(dream.snapshot.zones.scene).toHaveLength(0);
    const card = document.querySelector<HTMLElement>(`.card[data-card-id="${fightId}"]`)!;
    expect(card.dataset.playable).toBe("false");
    expect(card.classList.contains("off")).toBe(true);
    expect(card.dataset.lift).toBe("false");
    expect(card.getAttribute("aria-label")).toContain("Unavailable");
  });

  it("keeps face-down piles out of the tab order while letting lock/banish piles open", async () => {
    const { board, dream } = await mountBoard();
    const visionId = dream.snapshot.zones.visions[0]!;
    const visionEl = document.querySelector<HTMLElement>(`.card[data-card-id="${visionId}"]`)!;
    expect(visionEl.classList.contains("down")).toBe(true);
    expect(visionEl.tabIndex).toBe(-1);
    expect(visionEl.dataset.lift).toBe("false");

    dream.zones.moveToBanished(visionId);
    board.sync(dream.snapshot);
    expect(visionEl.classList.contains("down")).toBe(false);
    expect(visionEl.dataset.lift).toBe("true");
    expect(visionEl.tabIndex).toBe(0);
    expect(visionEl.getAttribute("aria-label")).toContain(dream.snapshot.cards[visionId]!.name);

    dream.zones.lockInRoom(visionId, false);
    board.sync(dream.snapshot);
    expect(visionEl.classList.contains("down")).toBe(true);
    expect(visionEl.dataset.lift).toBe("true");
    expect(visionEl.tabIndex).toBe(0);
    expect(visionEl.getAttribute("aria-label")).toContain("locked room");
  });

  it("expands to fill widescreen viewports with larger cards and clean lane clearance", async () => {
    const { board, dream } = await mountBoard();
    const wrap = document.getElementById("wrap")!;
    const stage = document.getElementById("stage")!;
    const origInnerHeight = window.innerHeight;
    Object.defineProperty(wrap, "clientWidth", { value: 1896, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 1000, configurable: true });
    try {
      board.sync(dream.snapshot);
      expect(parseInt(stage.style.width, 10)).toBeGreaterThan(1600);
      expect(parseInt(stage.style.height, 10)).toBeGreaterThan(850);
      expect(parseInt(stage.style.height, 10)).toBeLessThanOrEqual(920);
      const sceneCardId = dream.snapshot.zones.scene[0]!;
      const sceneCard = document.querySelector<HTMLElement>(`.card[data-card-id="${sceneCardId}"]`)!;
      expect(parseInt(sceneCard.style.width, 10)).toBeGreaterThan(150);
      // In widescreen mode, Visions tucks below Locations instead of sitting beside it.
      const zLoc = document.getElementById("zLoc")!;
      const zVis = document.getElementById("zVis")!;
      expect(parseInt(zVis.style.top, 10)).toBeGreaterThan(
        parseInt(zLoc.style.top, 10) + parseInt(zLoc.style.height, 10),
      );
    } finally {
      Object.defineProperty(window, "innerHeight", { value: origInnerHeight, configurable: true });
    }
  });

  it("renders the turn order meter and updates active/completed phases", async () => {
    const { board, dream } = await mountBoard();
    const wrap = document.getElementById("wrap")!;
    const stage = document.getElementById("stage")!;
    const meter = document.getElementById("turn-order-meter")!;

    expect(meter).not.toBeNull();
    expect(meter.parentElement).toBe(wrap);
    expect(meter.nextElementSibling).toBe(stage);
    expect([...meter.querySelectorAll(".turn-order__label")].map((el) => el.textContent)).toEqual([
      "Card Draw",
      "Your Turn",
      "Dark Turn",
    ]);

    const step = (phase: string) =>
      meter.querySelector<HTMLElement>(`.turn-order__step[data-phase="${phase}"]`)!;

    // After dream.start(), it is Your Turn: Card Draw is complete.
    expect(meter.dataset.phase).toBe("player");
    expect(step("draw").dataset.complete).toBe("true");
    expect(step("player").dataset.active).toBe("true");
    expect(step("player").getAttribute("aria-current")).toBe("step");
    expect(step("dark").dataset.active).toBe("false");
    expect(meter.querySelector(".turn-order__desc")?.textContent).toContain("Round 1");

    // Dark Turn activates step 3 and marks steps 1 and 2 complete.
    dream.state.phase = "dark";
    board.sync(dream.snapshot);
    expect(meter.dataset.phase).toBe("dark");
    expect(step("draw").dataset.complete).toBe("true");
    expect(step("player").dataset.complete).toBe("true");
    expect(step("dark").dataset.active).toBe("true");
    expect(step("dark").getAttribute("aria-current")).toBe("step");
    expect(meter.querySelector(".turn-order__desc")?.textContent).toContain("Dark cards act");
  });

  it("hides the Open the locked room button once the room has been opened even if cards return", async () => {
    const { board, dream } = await mountBoard();
    const roomBtn = document.getElementById("bRoom") as HTMLButtonElement;
    expect(roomBtn.hidden).toBe(false);

    dream.state.lockedRoomOpened = true;
    dream.zones.lockInRoom(dream.snapshot.zones.visions[0]!, true);
    board.sync(dream.snapshot);
    expect(dream.snapshot.zones.lockedRoom.length).toBeGreaterThan(0);
    expect(roomBtn.hidden).toBe(true);
  });

  it("dynamically scales card descriptions between min and max px before truncating", async () => {
    const bounds = descriptionFitBounds(150, false, false);
    expect(bounds).toEqual({ minPx: 8, maxPx: 10, maxLines: 3 });

    const shortFit = estimateDescriptionFit("Shuffles the visions.", 150, false, false);
    expect(shortFit).toEqual({ sizePx: 10, truncated: false });

    const mediumFit = estimateDescriptionFit(
      "2 random cards drift away. All else, with the location, goes to your memory.",
      150,
      false,
      false,
    );
    expect(mediumFit.sizePx).toBeGreaterThanOrEqual(bounds.minPx);
    expect(mediumFit.sizePx).toBeLessThan(bounds.maxPx);
    expect(mediumFit.truncated).toBe(false);

    const longFit = estimateDescriptionFit(
      "On appearance: rests 1 ready ability (2), pulls the 2 farthest visions forward, and forces this place's final round. Run banishes 1 random bright card left behind.",
      150,
      false,
      false,
    );
    expect(longFit).toEqual({ sizePx: bounds.minPx, truncated: true });

    await mountBoard();
    const runEl = document.querySelector<HTMLElement>(`.card[data-card-id="${abilityActorId("run")}"]`)!;
    const txEl = runEl.querySelector<HTMLElement>(".tx")!;
    expect(txEl.style.getPropertyValue("--tx-size")).toMatch(/^\d+(\.\d+)?px$/);
  });
});
