// @vitest-environment happy-dom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FEAR_CARD_ID, type DreamSnapshot } from "../../game/types";
import { createHarness, takeFirst, type Harness } from "../../test/helpers";
import { Board } from "../board";
import materialityLayer from "./layers/materiality.layer";
import type { SpecLayerContext } from "./types";

const CSS_PATH = resolve(process.cwd(), "src/styles/spec-materiality.css");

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
});

describe("3.2 two-stage rest visuals", () => {
  it("marks rest-2 and rest-1 with eyes, pills and awake pips without duplicates", async () => {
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

    // Any rest >= 2 uses the deep-sleep tier.
    dream.setActorRest("ability:run", 3);
    sync();
    const run = cardEl("ability:run");
    expect(run.classList.contains("actor--rest-2")).toBe(true);
    expect(run.querySelector(".actor-rest-pill")!.textContent).toBe("Rests 2");

    // Waking restores the ready pip and removes all stale overlays/classes.
    dream.setActorRest(fightId, 0);
    dream.setActorRest(helpId, 0);
    dream.setActorRest("ability:run", 0);
    sync();
    expect(fight.classList.contains("actor--rest-2")).toBe(false);
    expect(fight.classList.contains("actor--rest-1")).toBe(false);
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
      [1, 11, "1"],
      [2, 13, "2"],
      [3, 15, "3"],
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

  it("falls back to card.v (11/13/15) when appearances are unavailable and clamps to stage 3", async () => {
    const { dream, sync } = await mountBoard();
    const base = dream.snapshot;

    sync(fearSnapshot(base, 0, 13));
    expect(cardEl(FEAR_CARD_ID).dataset.fearStage).toBe("2");
    expect(document.querySelectorAll("#stage .material-fear")).toHaveLength(1);

    sync(fearSnapshot(base, 0, 15));
    expect(cardEl(FEAR_CARD_ID).dataset.fearStage).toBe("3");

    sync(fearSnapshot(base, 4, 15));
    expect(cardEl(FEAR_CARD_ID).dataset.fearStage).toBe("3");
    expect(document.querySelectorAll("#stage .material-fear")).toHaveLength(1);
  });
});

describe("spec-materiality.css contract", () => {
  const css = readFileSync(CSS_PATH, "utf8");

  it("tilts .in only, guards .down, and keeps the Board placement transform free", () => {
    expect(css).toContain(
      "transform: perspective(750px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg));",
    );
    expect(css).toContain("#stage .card:not(.static):not(.down) > .in");
    expect(css).toContain("#stage .card.is-tilting:not(.down) > .in");
    expect(css).not.toMatch(/\.card\s*\{[^}]*transform\s*:/);
    expect(css).toContain("mix-blend-mode: screen");
    expect(css).toContain("rgba(255, 251, 235, 0.32)");
    expect(css).toContain("rgba(9, 9, 18, 0.88)");
    expect(css).toContain("rgba(5, 6, 20, 0.55)");
    expect(css).not.toMatch(/#000(?:000)?\b/i);
    expect(css).not.toMatch(/rgba?\(\s*0\s*,\s*0\s*,\s*0/);
    expect(css).not.toMatch(/:\s*black\b/i);
  });

  it("overrides the base rest opacity with more specific rules and respects reduced motion", () => {
    expect(css).toContain("#stage .card.actor--rest-2:not(.dim)");
    expect(css).toContain("opacity: 0.48");
    expect(css).toContain("saturate(0.35)");
    expect(css).toContain("#stage .card.actor--rest-1:not(.dim)");
    expect(css).toContain("opacity: 0.74");
    expect(css).toContain("saturate(0.75)");
    expect(css).toContain("rgba(250, 204, 21, 0.45)");
    expect(css).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(css).toContain("material-fear-breathe 4s");
    expect(css).toContain("material-rest-wake 2.2s");
  });
});
