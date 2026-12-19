// @vitest-environment happy-dom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FEAR_CARD_ID, powerCardId } from "../../game/types";
import type { Dream } from "../../game/dream";
import type { HeadlessHost } from "../../game/headless-host";
import { createHarness, ensureInVisions, presentedCues, takeFirst } from "../../test/helpers";
import type { DreamAudio } from "../audio";
import { Board } from "../board";
import bookmarksLayer from "./layers/bookmarks.layer";
import contestScaleLayer from "./layers/contest-scale.layer";
import { mountSpecLayers } from "./registry";
import type { SpecLayerContext } from "./types";

/* ── DOM / fixture helpers ─────────────────────────────────────────────────── */

function mountDom(): void {
  document.body.innerHTML =
    '<div id="page-paint"></div><main id="app"></main>' +
    '<div id="wrap"><div id="stage"></div>' +
    '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

interface Fixture {
  board: Board;
  dream: Dream;
  host: HeadlessHost;
  ctx: SpecLayerContext;
}

function q<T extends Element = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

function qa<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] {
  return [...root.querySelectorAll<T>(selector)];
}

/** Dispatch a bubbling event, optionally with a relatedTarget (for pointerout/focusout). */
function fire(type: string, target: EventTarget, relatedTarget?: EventTarget): void {
  const event = new Event(type, { bubbles: true });
  if (relatedTarget) Object.defineProperty(event, "relatedTarget", { value: relatedTarget });
  target.dispatchEvent(event);
}

function syncLayers(fx: Fixture): void {
  const snapshot = fx.dream.snapshot;
  fx.board.sync(snapshot);
  bookmarksLayer.onSync?.(snapshot, fx.ctx);
  contestScaleLayer.onSync?.(snapshot, fx.ctx);
}

async function mountGame(): Promise<Fixture> {
  mountDom();
  const { dream, host } = createHarness({ seed: 20261217, responder: takeFirst });
  await dream.start();
  const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
  const ctx: SpecLayerContext = {
    board,
    audio: {} as unknown as DreamAudio,
    getSnapshot: () => dream.snapshot,
    getFast: () => true,
    root: document.getElementById("wrap")!,
  };
  const fx: Fixture = { board, dream, host, ctx };
  // Mirror App: layers boot before the first reset, then get onReset and onSync.
  bookmarksLayer.init?.(ctx);
  contestScaleLayer.init?.(ctx);
  board.resetView();
  bookmarksLayer.onReset?.(ctx);
  contestScaleLayer.onReset?.(ctx);
  syncLayers(fx);
  return fx;
}

afterEach(() => {
  vi.useRealTimers();
  bookmarksLayer.destroy?.();
  contestScaleLayer.destroy?.();
});

/** Top: [fear, ally:pet, unknown]. Bottom: [ally:dad, enemy:ex, ally:toy]. */
function arrangeBookmarks(dream: Dream): void {
  const zones = dream.zones;
  for (const id of ["ally:pet", "ally:dad", "enemy:ex", "ally:toy", FEAR_CARD_ID]) {
    ensureInVisions(dream, id);
  }
  zones.moveVisionToTop("ally:pet");
  zones.moveVisionToTop(FEAR_CARD_ID);
  zones.moveVisionToBottom("ally:dad");
  zones.moveVisionToBottom("enemy:ex");
  zones.moveVisionToBottom("ally:toy");
}

/** Memory: 2 allies, 3 enemies. Scene: 2 allies. Companions = 4 : 3 (+5). */
function arrangeContest(dream: Dream): void {
  const zones = dream.zones;
  for (const id of [...dream.snapshot.zones.scene]) {
    zones.returnToVisions(id, { shuffle: false, fresh: true });
  }
  for (const id of [...dream.snapshot.zones.memory]) {
    zones.returnToVisions(id, { shuffle: false, fresh: true });
  }
  const memory = ["ally:mom", "ally:dad", "enemy:boss", "enemy:ex", "enemy:neighbor"];
  const scene = ["ally:pet", "ally:toy"];
  for (const id of [...memory, ...scene]) ensureInVisions(dream, id);
  for (const id of memory) zones.moveToMemory(id);
  for (const id of scene) zones.addToScene(id);
}

function alignWord(align: "bright" | "dark" | "fear"): string {
  return align === "bright" ? "Bright" : align === "dark" ? "Dark" : "Fear";
}

/* ── Lucid Bookmarks (spec §2.3) ───────────────────────────────────────────── */

describe("Lucid Bookmarks on the visions stack (spec §2.3)", () => {
  it("draws at most eight 2px edge glints and tints only known top/bottom bookmarks", async () => {
    const fx = await mountGame();
    const cardsBefore = qa("#stage .card").length;
    // With no known bookmarks yet, the fear-on-top warning stays hidden.
    expect(q(".vision-bookmarks-popover__warning").hidden).toBe(true);
    expect(qa<HTMLElement>(".vision-stack-slice").every((slice) => slice.dataset.known === "false")).toBe(
      true,
    );
    arrangeBookmarks(fx.dream);
    syncLayers(fx);

    const snapshot = fx.dream.snapshot;
    expect(snapshot.zones.visions.length).toBeGreaterThan(8);
    expect(snapshot.zones.visions[0]).toBe(FEAR_CARD_ID);
    expect(snapshot.visionKnowledge.topThreat).toBe(FEAR_CARD_ID);
    expect(Object.keys(snapshot.visionKnowledge.known).sort()).toEqual(
      ["ally:dad", "ally:pet", "ally:toy", "enemy:ex", FEAR_CARD_ID].sort(),
    );

    const slices = qa<HTMLElement>("#vision-bookmarks .vision-stack-slice");
    expect(slices).toHaveLength(8);
    expect(slices.every((slice) => slice.tagName === "SPAN")).toBe(true);
    expect(
      slices.every(
        (slice) =>
          !slice.classList.contains("card") &&
          !slice.classList.contains("cand") &&
          slice.getAttribute("aria-hidden") === "true",
      ),
    ).toBe(true);
    // The overlay never adds board cards (e2e asserts an exact #stage .card count).
    expect(qa("#stage .card")).toHaveLength(cardsBefore);
    expect(cardsBefore).toBe(58);

    // Top #1: fear (known, top threat) -> crimson pulsing glint.
    expect(slices[0]!.dataset.slot).toBe("top-1");
    expect(slices[0]!.dataset.known).toBe("true");
    expect(slices[0]!.dataset.align).toBe("fear");
    expect(slices[0]!.dataset.threat).toBe("true");
    expect(slices[0]!.classList.contains("vision-stack-slice--fear")).toBe(true);
    // Top #2: ally:pet (known bright) -> warm gold glint.
    expect(slices[1]!.dataset.slot).toBe("top-2");
    expect(slices[1]!.dataset.align).toBe("bright");
    expect(slices[1]!.classList.contains("vision-stack-slice--bright")).toBe(true);
    // Top #3 is unknown: neutral slate, no align/name hint at all.
    expect(slices[2]!.dataset.slot).toBe("top-3");
    expect(slices[2]!.dataset.known).toBe("false");
    expect(slices[2]!.dataset.align).toBeUndefined();
    expect(slices[2]!.classList.contains("vision-stack-slice--neutral")).toBe(true);
    // Middle filler slices (the pile is longer than 8) stay neutral and unslotted.
    expect(slices[3]!.dataset.slot).toBeUndefined();
    expect(slices[4]!.dataset.slot).toBeUndefined();
    expect(slices[3]!.dataset.align).toBeUndefined();
    expect(slices[4]!.dataset.align).toBeUndefined();
    // Bottom listing: #1 deepest = ally:toy, #2 = enemy:ex, #3 = ally:dad.
    expect(slices[5]!.dataset.slot).toBe("bottom-3");
    expect(slices[5]!.dataset.align).toBe("bright");
    expect(slices[6]!.dataset.slot).toBe("bottom-2");
    expect(slices[6]!.dataset.align).toBe("dark");
    expect(slices[6]!.classList.contains("vision-stack-slice--dark")).toBe(true);
    expect(slices[7]!.dataset.slot).toBe("bottom-1");
    expect(slices[7]!.dataset.align).toBe("bright");

    // The glint rail sits in the gap under the pile; the caption moves aside
    // so nothing overlaps the next lane.
    const zone = fx.board.zoneRect("zVis")!;
    const rail = q(".vision-bookmarks-rail");
    expect(parseFloat(rail.style.left)).toBe(zone.x);
    expect(parseFloat(rail.style.top)).toBe(zone.y + zone.h + 3);
    expect(parseFloat(rail.style.width)).toBe(zone.w);
    expect(parseFloat(rail.style.top) + 8 * 4).toBeLessThanOrEqual(zone.y + zone.h + 46);
    const label = document.getElementById("zVisL")!;
    expect(parseFloat(label.style.left)).toBe(zone.x + zone.w + 10);
    expect(parseFloat(label.style.top)).toBe(zone.y + zone.h + 4);

    // Accessible summary: known slots are named, unknown stays unknown.
    expect(rail.tabIndex).toBe(0);
    expect(rail.getAttribute("role")).toBe("group");
    const aria = rail.getAttribute("aria-label") ?? "";
    expect(aria).toContain("YOUR WORST FEAR is on top.");
    expect(aria).toContain("Top #1: YOUR WORST FEAR (Fear).");
    expect(aria).toContain("Top #2: your Pet (Bright).");
    expect(aria).toContain("Top #3: Unknown Vision.");
    expect(aria).toContain("Bottom #1: your Favorite Toy (Bright).");
    expect(aria).toContain("Bottom #2: your Ex (Dark).");
    expect(aria).toContain("Bottom #3: your Dad (Bright).");
    expect(q(".vision-bookmarks-sr").textContent).toBe(aria);
    expect(aria).not.toContain(snapshot.cards[snapshot.zones.visions[2]!]!.name);
  });

  it("shows a glass popover with known labels, alignment and Unknown Vision; never leaks unknown names", async () => {
    const fx = await mountGame();
    arrangeBookmarks(fx.dream);
    syncLayers(fx);
    const snapshot = fx.dream.snapshot;
    const visions = snapshot.zones.visions;
    const unknownId = visions[2]!;
    const hiddenName = snapshot.cards[unknownId]!.name;
    expect(snapshot.visionKnowledge.known[unknownId]).toBeUndefined();

    const popover = q(".vision-bookmarks-popover");
    expect(popover.getAttribute("role")).toBe("tooltip");
    expect(popover.classList.contains("is-open")).toBe(false);
    expect(popover.getAttribute("aria-hidden")).toBe("true");

    // Hovering a vision card (a sibling of #zVis) opens the popover via the
    // delegated pointerover on #stage.
    const topCard = fx.board.elementFor(visions[0]!)!;
    topCard.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(popover.classList.contains("is-open")).toBe(true);
    expect(popover.getAttribute("aria-hidden")).toBe("false");

    expect(popover.textContent).toContain("Top #1: YOUR WORST FEAR (Fear)");
    expect(popover.textContent).toContain("Top #2: your Pet (Bright)");
    expect(popover.textContent).toContain("Top #3: Unknown Vision");
    expect(popover.textContent).toContain("Bottom #1: your Favorite Toy (Bright)");
    expect(popover.textContent).toContain("Bottom #2: your Ex (Dark)");
    expect(popover.textContent).toContain("Bottom #3: your Dad (Bright)");
    expect(popover.textContent).not.toContain(hiddenName);
    expect(popover.textContent).not.toContain(unknownId);

    const unknownRow = q('.vision-bookmarks-popover__row[data-slot="top-3"]');
    expect(unknownRow.dataset.known).toBe("false");
    expect(unknownRow.dataset.align).toBeUndefined();
    expect(unknownRow.textContent).toBe("Top #3: Unknown Vision");
    expect(unknownRow.textContent).not.toContain("(");
    expect(unknownRow.classList.contains("vision-bookmarks-popover__row--unknown")).toBe(true);
    expect(q('.vision-bookmarks-popover__row[data-slot="top-2"]').textContent).toBe(
      "Top #2: your Pet (Bright)",
    );
    expect(q('.vision-bookmarks-popover__row[data-slot="bottom-1"]').textContent).toBe(
      "Bottom #1: your Favorite Toy (Bright)",
    );
    const warning = q(".vision-bookmarks-popover__warning");
    expect(warning.hidden).toBe(false);

    // Moving between vision cards keeps the popover open.
    const nextCard = fx.board.elementFor(visions[1]!)!;
    fire("pointerout", topCard, nextCard);
    expect(popover.classList.contains("is-open")).toBe(true);
    nextCard.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(popover.classList.contains("is-open")).toBe(true);

    // Leaving the pile closes it.
    nextCard.dispatchEvent(new Event("pointerout", { bubbles: true }));
    expect(popover.classList.contains("is-open")).toBe(false);

    // #zVis itself counts as the pile too.
    const zone = q("#zVis");
    zone.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(popover.classList.contains("is-open")).toBe(true);
    zone.dispatchEvent(new Event("pointerout", { bubbles: true }));
    expect(popover.classList.contains("is-open")).toBe(false);

    // Keyboard focus on the rail opens it; focusout closes it.
    const rail = q(".vision-bookmarks-rail");
    rail.dispatchEvent(new Event("focusin", { bubbles: true }));
    expect(popover.classList.contains("is-open")).toBe(true);
    rail.dispatchEvent(new Event("focusout", { bubbles: true }));
    expect(popover.classList.contains("is-open")).toBe(false);

    // Leaving the stage closes it even without a relatedTarget.
    topCard.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(popover.classList.contains("is-open")).toBe(true);
    q("#stage").dispatchEvent(new Event("pointerleave"));
    expect(popover.classList.contains("is-open")).toBe(false);
  });

  it("dedupes short piles: top and bottom listings never repeat a slot", async () => {
    const fx = await mountGame();
    while (fx.dream.zones.visionCount() > 4) fx.dream.zones.takeFromVisions();
    const remaining = [...fx.dream.zones.visionIdsInOrder];
    expect(remaining).toHaveLength(4);
    const second = remaining[1]!;
    const last = remaining[3]!;
    fx.dream.zones.moveVisionToTop(second);
    fx.dream.zones.moveVisionToBottom(last);
    syncLayers(fx);

    const snapshot = fx.dream.snapshot;
    expect(snapshot.zones.visions).toEqual([second, remaining[0]!, remaining[2]!, last]);
    const slices = qa<HTMLElement>(".vision-stack-slice");
    expect(slices).toHaveLength(4);
    expect(slices.map((slice) => slice.dataset.slot)).toEqual([
      "top-1",
      "top-2",
      "top-3",
      "bottom-1",
    ]);
    expect(slices[0]!.dataset.known).toBe("true");
    expect(slices[1]!.dataset.known).toBe("false");
    expect(slices[2]!.dataset.known).toBe("false");
    expect(slices[3]!.dataset.known).toBe("true");

    fx.board.elementFor(snapshot.zones.visions[0]!)!.dispatchEvent(
      new Event("pointerover", { bubbles: true }),
    );
    const rows = qa(".vision-bookmarks-popover__row");
    expect(rows.map((row) => row.dataset.slot)).toEqual([
      "top-1",
      "top-2",
      "top-3",
      "bottom-1",
    ]);
    const firstKnown = snapshot.visionKnowledge.known[second]!;
    const lastKnown = snapshot.visionKnowledge.known[last]!;
    expect(rows[0]!.textContent).toBe(
      `Top #1: ${firstKnown.label} (${alignWord(firstKnown.align)})`,
    );
    expect(rows[1]!.textContent).toBe("Top #2: Unknown Vision");
    expect(rows[2]!.textContent).toBe("Top #3: Unknown Vision");
    expect(rows[3]!.textContent).toBe(
      `Bottom #1: ${lastKnown.label} (${alignWord(lastKnown.align)})`,
    );
    const popoverText = q(".vision-bookmarks-popover").textContent;
    expect(popoverText).not.toContain("Bottom #2");
    expect(popoverText).not.toContain("Bottom #3");
    // The two unknown middle cards must not leak through any other path.
    expect(popoverText).not.toContain(snapshot.cards[remaining[0]!]!.name);
    expect(popoverText).not.toContain(snapshot.cards[remaining[2]!]!.name);
  });

  it("scatters the previously tinted glints on a real shuffle, dedupes rapid cues and cleans up", async () => {
    const fx = await mountGame();
    arrangeBookmarks(fx.dream);
    syncLayers(fx);
    // Only the rail's glints (scatter ghosts reuse the tint classes).
    const tintedSelector =
      ".vision-bookmarks-rail .vision-stack-slice--bright, " +
      ".vision-bookmarks-rail .vision-stack-slice--dark, " +
      ".vision-bookmarks-rail .vision-stack-slice--fear";
    expect(qa(tintedSelector)).toHaveLength(5);

    vi.useFakeTimers();
    // A real shuffle clears knowledge, then emits its deckShuffle cue.
    fx.dream.zones.shuffleVisions();
    syncLayers(fx);
    expect(Object.keys(fx.dream.snapshot.visionKnowledge.known)).toHaveLength(0);
    expect(qa(tintedSelector)).toHaveLength(0);
    expect(qa(".vision-stack-slice")).toHaveLength(8);
    expect(qa(".vision-stack-slice--scatter")).toHaveLength(0);

    bookmarksLayer.onCue?.({ kind: "deckShuffle" }, fx.dream.snapshot, fx.ctx);
    const ghosts = qa<HTMLElement>(".vision-stack-slice--scatter");
    expect(ghosts).toHaveLength(5);
    expect(ghosts.filter((ghost) => ghost.dataset.align === "fear")).toHaveLength(1);
    expect(ghosts.filter((ghost) => ghost.dataset.align === "dark")).toHaveLength(1);
    expect(ghosts.filter((ghost) => ghost.dataset.align === "bright")).toHaveLength(3);
    expect(
      ghosts.every(
        (ghost) =>
          !ghost.classList.contains("card") &&
          !ghost.classList.contains("cand") &&
          ghost.style.left !== "" &&
          ghost.style.top !== "" &&
          ghost.style.width !== "" &&
          ghost.style.getPropertyValue("--scatter-x") !== "" &&
          ghost.style.getPropertyValue("--scatter-y") !== "",
      ),
    ).toBe(true);
    // The cleared rail is neutral while the ghosts drift.
    expect(qa(tintedSelector)).toHaveLength(0);

    // A rapid follow-up cue must not double the ghosts.
    bookmarksLayer.onCue?.({ kind: "deckShuffle" }, fx.dream.snapshot, fx.ctx);
    expect(qa(".vision-stack-slice--scatter")).toHaveLength(5);

    const clearedJson = JSON.stringify(fx.dream.snapshot);
    vi.advanceTimersByTime(1000);
    expect(qa(".vision-stack-slice--scatter")).toHaveLength(0);
    expect(JSON.stringify(fx.dream.snapshot)).toBe(clearedJson);
    vi.useRealTimers();
  });

  it("does not scatter on Dad's reorder riffle because knowledge stays", async () => {
    const fx = await mountGame();
    ensureInVisions(fx.dream, "ally:pet");
    fx.dream.zones.moveVisionToBottom("ally:pet");
    syncLayers(fx);
    expect(Object.keys(fx.dream.snapshot.visionKnowledge.known).length).toBeGreaterThan(0);

    await fx.dream.usePower(powerCardId("dad"));
    const riffle = presentedCues(fx).filter((cue) => cue.kind === "deckShuffle");
    expect(riffle).toHaveLength(1);
    syncLayers(fx);
    const snapshot = fx.dream.snapshot;
    expect(Object.keys(snapshot.visionKnowledge.known).length).toBeGreaterThanOrEqual(5);
    expect(qa(".vision-stack-slice--scatter")).toHaveLength(0);

    bookmarksLayer.onCue?.(riffle[0]!, snapshot, fx.ctx);
    expect(qa(".vision-stack-slice--scatter")).toHaveLength(0);
    // The top three of Dad's ordered stack are still tinted.
    expect(
      qa(".vision-stack-slice--bright, .vision-stack-slice--dark, .vision-stack-slice--fear").length,
    ).toBeGreaterThan(0);
    expect(qa(".vision-stack-slice")[0]!.dataset.known).toBe("true");
    expect(qa(".vision-stack-slice")[1]!.dataset.known).toBe("true");
    expect(qa(".vision-stack-slice")[2]!.dataset.known).toBe("true");
  });

  it("remounts one clean overlay after a reset and rebuilds on the next sync", async () => {
    const fx = await mountGame();
    arrangeBookmarks(fx.dream);
    syncLayers(fx);
    const topCard = fx.board.elementFor(fx.dream.snapshot.zones.visions[0]!)!;
    topCard.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(q(".vision-bookmarks-popover").classList.contains("is-open")).toBe(true);

    fx.board.resetView();
    bookmarksLayer.onReset?.(fx.ctx);
    expect(qa("#vision-bookmarks")).toHaveLength(1);
    expect(qa(".vision-stack-slice")).toHaveLength(0);
    expect(q(".vision-bookmarks-popover").classList.contains("is-open")).toBe(false);

    syncLayers(fx);
    expect(qa("#vision-bookmarks")).toHaveLength(1);
    expect(qa(".vision-stack-slice")).toHaveLength(8);
    expect(qa("#vision-bookmarks .vision-stack-slice--fear")).toHaveLength(1);
  });
});

/* ── Contest scale HUD & target delta preview (spec §2.4) ──────────────────── */

describe("Contest scale HUD and target delta preview (spec §2.4)", () => {
  it("mounts as the first HUD child and paints three dual-tone tug-of-war tallies", async () => {
    const fx = await mountGame();
    const wrap = q("#wrap");
    const stage = q("#stage");
    const bar = q("#contest-scale-bar");
    const hit = q("#contest-scale-hit");
    expect(wrap.firstElementChild).toBe(hit);
    expect(hit.querySelector("#contest-scale-bar")).toBe(bar);
    const turnMeter = q("#turn-order-meter");
    expect(bar.firstElementChild).toBe(turnMeter);
    expect(hit.nextElementSibling).toBe(stage);

    // Interacting with the embedded turn-order meter must not open the contest drawer.
    turnMeter.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(bar.classList.contains("is-open")).toBe(false);
    turnMeter.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(bar.classList.contains("is-open")).toBe(false);
    expect(qa(".contest-pill", bar)).toHaveLength(3);
    expect(qa(".contest-pill", bar).map((pill) => pill.dataset.contest)).toEqual([
      "companions",
      "memories",
      "places",
    ]);

    arrangeContest(fx.dream);
    syncLayers(fx);
    const snapshot = fx.dream.snapshot;
    expect(snapshot.zones.memory).toEqual([
      "ally:mom",
      "ally:dad",
      "enemy:boss",
      "enemy:ex",
      "enemy:neighbor",
    ]);
    // The live HUD reads the current memory score (2 allies vs 3 enemies);
    // the projected baseline including the scene is what the target preview
    // compares (4 vs 3 below).
    expect(snapshot.score.contests.map((contest) => [contest.brightCount, contest.darkCount])).toEqual([
      [2, 3],
      [0, 0],
      [0, 0],
    ]);

    const companions = q('.contest-pill[data-contest="companions"]');
    expect(companions.dataset.lead).toBe("dark");
    expect(companions.textContent).toContain("Allies");
    expect(companions.textContent).toContain("Enemies");
    expect(companions.textContent).toContain("2 : 3");
    expect(companions.querySelector(".contest-pill__count--bright")!.textContent).toBe("2");
    expect(companions.querySelector(".contest-pill__count--dark")!.textContent).toBe("3");
    expect(companions.querySelector<HTMLElement>(".contest-pill__fill--bright")!.style.flexGrow).toBe(
      "2",
    );
    expect(companions.querySelector<HTMLElement>(".contest-pill__fill--dark")!.style.flexGrow).toBe(
      "3",
    );
    expect(companions.style.getPropertyValue("--bright-pct")).toBe("40%");

    // Gold +5 dot on the dark (winning) side, hidden on the bright side.
    const brightDot = companions.querySelector<HTMLElement>(
      '.contest-pill__bonus[data-side="bright"]',
    )!;
    const darkDot = companions.querySelector<HTMLElement>('.contest-pill__bonus[data-side="dark"]')!;
    expect(brightDot.hidden).toBe(true);
    expect(darkDot.hidden).toBe(false);
    expect(darkDot.textContent).toBe("+5");
    expect(companions.getAttribute("aria-label")).toContain("Allies Contest");
    expect(companions.getAttribute("aria-label")).toContain("2 allies, 3 enemies");
    expect(companions.getAttribute("aria-label")).toContain("Dark wins +5");
    expect(companions.getAttribute("title")).toContain("2 : 3");
    expect(companions.tabIndex).toBe(0);
    expect(companions.getAttribute("role")).toBe("group");
    expect(companions.getAttribute("aria-controls")).toBe("contest-scale-drawer");
    expect(companions.getAttribute("aria-expanded")).toBe("false");

    for (const id of ["memories", "places"]) {
      const pill = q(`.contest-pill[data-contest="${id}"]`);
      expect(pill.dataset.lead).toBe("tie");
      expect(qa(".contest-pill__bonus:not([hidden])", pill)).toHaveLength(0);
      expect(pill.getAttribute("aria-label")).toContain("Tie, no bonus");
    }

    // Hover expands the breakdown drawer with exact counts, bonuses and totals.
    const drawer = q(".contest-drawer");
    expect(drawer.id).toBe("contest-scale-drawer");
    expect(drawer.classList.contains("is-open")).toBe(false);
    expect(drawer.getAttribute("aria-hidden")).toBe("true");
    fire("pointerover", bar);
    expect(bar.classList.contains("is-open")).toBe(true);
    expect(drawer.classList.contains("is-open")).toBe(true);
    expect(drawer.getAttribute("aria-hidden")).toBe("false");
    expect(companions.getAttribute("aria-expanded")).toBe("true");

    expect(
      q('.contest-drawer__row[data-contest="companions"] .contest-drawer__counts').textContent,
    ).toBe("2 allies · 3 enemies");
    expect(
      q('.contest-drawer__row[data-contest="memories"] .contest-drawer__counts').textContent,
    ).toBe("0 bright memories · 0 dark memories");
    expect(
      q('.contest-drawer__row[data-contest="places"] .contest-drawer__counts').textContent,
    ).toBe("0 bright places · 0 dark places");
    expect(
      q('.contest-drawer__row[data-contest="companions"] [data-drawer-bonus]').textContent,
    ).toBe("Dark +5");
    expect(
      q('.contest-drawer__row[data-contest="memories"] [data-drawer-bonus]').textContent,
    ).toBe("Tie 0");

    // Base values mirror scoreDream: bright 5+5=10, dark 4+5+2=11; dark wins
    // the current Companions contest, so dark gets the +5 bonus.
    expect(q('[data-base="bright"]').textContent).toBe("10");
    expect(q('[data-bonus-total="bright"]').textContent).toBe("+0");
    expect(q('[data-total="bright"]').textContent).toBe("10");
    expect(q('[data-score="bright"]').textContent).toBe("10");
    expect(q('[data-base="dark"]').textContent).toBe("11");
    expect(q('[data-bonus-total="dark"]').textContent).toBe("+5");
    expect(q('[data-total="dark"]').textContent).toBe("16");
    expect(q('[data-score="dark"]').textContent).toBe("16");
    expect(drawer.textContent).toContain("Dark +5");
    expect(drawer.textContent).not.toContain("undefined");

    // Leaving the bar closes the drawer; focus-within opens it for keyboard users.
    fire("pointerout", companions);
    expect(bar.classList.contains("is-open")).toBe(false);
    expect(drawer.classList.contains("is-open")).toBe(false);
    expect(companions.getAttribute("aria-expanded")).toBe("false");
    const memoriesPill = q('.contest-pill[data-contest="memories"]');
    memoriesPill.dispatchEvent(new Event("focusin", { bubbles: true }));
    expect(bar.classList.contains("is-open")).toBe(true);
    expect(drawer.getAttribute("aria-hidden")).toBe("false");
    expect(companions.getAttribute("aria-expanded")).toBe("true");
    fire("focusout", memoriesPill);
    expect(bar.classList.contains("is-open")).toBe(false);
    expect(companions.getAttribute("aria-expanded")).toBe("false");

    // The tallies follow the next snapshot sync: another ally ties Companions
    // 3 : 3, removes the +5 dot and lifts both base values.
    fx.dream.zones.moveToMemory("ally:angel");
    syncLayers(fx);
    expect(companions.dataset.lead).toBe("tie");
    expect(companions.textContent).toContain("3 : 3");
    expect(qa(".contest-pill__bonus:not([hidden])", companions)).toHaveLength(0);
    expect(companions.getAttribute("aria-label")).toContain("Tie, no bonus");
    expect(q('[data-score="bright"]').textContent).toBe("13");
    expect(q('[data-score="dark"]').textContent).toBe("11");
  });

  it("keeps the Companions +5 when recruiting an ally and raises no warning or pill delta", async () => {
    const fx = await mountGame();
    arrangeContest(fx.dream);
    syncLayers(fx);
    fx.board.selectionTitle = "Whom do you ask for help?";
    fx.board.selectionIds = new Set(["ally:pet", "ally:toy"]);
    syncLayers(fx);

    const companions = q('.contest-pill[data-contest="companions"]');
    const memories = q('.contest-pill[data-contest="memories"]');
    const places = q('.contest-pill[data-contest="places"]');
    const note = q(".contest-delta-note");
    const row = q('.contest-drawer__row[data-contest="companions"]');
    const before = JSON.stringify(fx.dream.snapshot);
    const ariaBefore = companions.getAttribute("aria-label");
    const titleBefore = companions.getAttribute("title");
    expect(note.classList.contains("is-active")).toBe(false);
    expect(companions.classList.contains("contest-pill--warning")).toBe(false);

    const ally = fx.board.elementFor("ally:pet")!;
    ally.dispatchEvent(new Event("pointerover", { bubbles: true }));

    // A recruited ally wakes into memory at half printed value (rounded up) and
    // still counts as an ally body, so the projected Allies Contest remains
    // 4 : 3 (+5) and the preview produces no contest delta at all.
    for (const pill of [companions, memories, places]) {
      expect(pill.classList.contains("contest-pill--warning")).toBe(false);
      expect(pill.classList.contains("contest-pill--gain")).toBe(false);
      expect(pill.classList.contains("contest-pill--preview")).toBe(false);
      expect(pill.dataset.delta).toBeUndefined();
    }
    expect(companions.getAttribute("aria-label")).toBe(ariaBefore);
    expect(companions.getAttribute("title")).toBe(titleBefore);
    expect(companions.getAttribute("aria-label")).toContain("Dark wins +5");
    expect(companions.getAttribute("aria-label")).not.toContain("Preview:");
    expect(note.classList.contains("is-active")).toBe(false);
    expect(note.textContent).toBe("");
    expect(qa(".contest-delta-note__item")).toHaveLength(0);
    expect(row.classList.contains("contest-drawer__row--warning")).toBe(false);
    expect(row.classList.contains("contest-drawer__row--gain")).toBe(false);
    expect(row.querySelector(".contest-drawer__delta")!.textContent).toBe("");
    // Pure preview: memory, zones and totals are untouched.
    expect(JSON.stringify(fx.dream.snapshot)).toBe(before);
    expect(fx.dream.snapshot.zones.memory).toEqual([
      "ally:mom",
      "ally:dad",
      "enemy:boss",
      "enemy:ex",
      "enemy:neighbor",
    ]);

    // pointerout leaves every surface clean and the snapshot untouched.
    ally.dispatchEvent(new Event("pointerout", { bubbles: true }));
    expect(companions.classList.contains("contest-pill--warning")).toBe(false);
    expect(companions.classList.contains("contest-pill--preview")).toBe(false);
    expect(companions.dataset.delta).toBeUndefined();
    expect(companions.getAttribute("aria-label")).toBe(ariaBefore);
    expect(note.classList.contains("is-active")).toBe(false);
    expect(note.textContent).toBe("");
    expect(row.classList.contains("contest-drawer__row--warning")).toBe(false);
    expect(row.querySelector(".contest-drawer__delta")!.textContent).toBe("");
    expect(JSON.stringify(fx.dream.snapshot)).toBe(before);

    // Hovering again and leaving targeting mode also leaves no delta behind.
    ally.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(companions.classList.contains("contest-pill--warning")).toBe(false);
    expect(companions.classList.contains("contest-pill--preview")).toBe(false);
    fx.board.selectionTitle = null;
    fx.board.selectionIds = null;
    syncLayers(fx);
    expect(companions.classList.contains("contest-pill--warning")).toBe(false);
    expect(companions.dataset.delta).toBeUndefined();
    expect(note.classList.contains("is-active")).toBe(false);
    expect(JSON.stringify(fx.dream.snapshot)).toBe(before);
  });

  it("shows a mint gain when Collapse would flip the projected Allies contest", async () => {
    const fx = await mountGame();
    arrangeContest(fx.dream);
    fx.dream.zones.addToScene("enemy:bully");
    fx.board.selectionTitle = "Banish which card with the location";
    fx.board.selectionIds = new Set(["ally:pet", "ally:toy", "enemy:bully"]);
    syncLayers(fx);
    const before = JSON.stringify(fx.dream.snapshot);

    fx.board.elementFor("enemy:bully")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
    const companions = q('.contest-pill[data-contest="companions"]');
    const note = q(".contest-delta-note");
    expect(companions.classList.contains("contest-pill--gain")).toBe(true);
    expect(companions.classList.contains("contest-pill--warning")).toBe(false);
    expect(companions.dataset.delta).toBe("Allies Contest: 0 → +5");
    expect(note.dataset.tone).toBe("gain");
    expect(note.textContent).toContain("Allies Contest: 0 → +5");
    expect(qa(".contest-delta-note__item--gain")).toHaveLength(1);
    expect(JSON.stringify(fx.dream.snapshot)).toBe(before);

    fx.board.elementFor("enemy:bully")!.dispatchEvent(new Event("pointerout", { bubbles: true }));
    expect(companions.classList.contains("contest-pill--gain")).toBe(false);
    expect(note.classList.contains("is-active")).toBe(false);
    expect(JSON.stringify(fx.dream.snapshot)).toBe(before);
  });

  it("reserves the measured contest bar height in the board layout", async () => {
    const fx = await mountGame();
    const bar = q("#contest-scale-bar");
    const stage = q("#stage");
    const wrap = q("#wrap");
    const originalHeight = window.innerHeight;
    Object.defineProperty(wrap, "clientWidth", { value: 1400, configurable: true });
    Object.defineProperty(bar, "offsetHeight", { value: 64, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    try {
      syncLayers(fx);
      const stageHeight = Number.parseInt(stage.style.height, 10);
      // chromeH = 58 (fallback #ctl) + 30 + 64 (bar) + 8 (gap) = 160.
      expect(stageHeight).toBeGreaterThan(200);
      expect(stageHeight).toBeLessThanOrEqual(800 - 160);
    } finally {
      Object.defineProperty(window, "innerHeight", { value: originalHeight, configurable: true });
    }
  });

  it("toggles the breakdown from a pill/bar click, keeps a pinned drawer through hover-out, and closes on outside tap or Escape", async () => {
    const fx = await mountGame();
    arrangeContest(fx.dream);
    syncLayers(fx);
    const bar = q("#contest-scale-bar");
    const drawer = q(".contest-drawer");
    const companions = q('.contest-pill[data-contest="companions"]');
    const memories = q('.contest-pill[data-contest="memories"]');
    const click = (target: EventTarget): void => {
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    };
    const closed = (): void => {
      expect(bar.classList.contains("is-open")).toBe(false);
      expect(drawer.classList.contains("is-open")).toBe(false);
      expect(drawer.getAttribute("aria-hidden")).toBe("true");
      for (const pill of qa(".contest-pill", bar)) {
        expect(pill.getAttribute("aria-expanded")).toBe("false");
      }
    };
    const open = (): void => {
      expect(bar.classList.contains("is-open")).toBe(true);
      expect(drawer.classList.contains("is-open")).toBe(true);
      expect(drawer.getAttribute("aria-hidden")).toBe("false");
      for (const pill of qa(".contest-pill", bar)) {
        expect(pill.getAttribute("aria-expanded")).toBe("true");
      }
    };

    closed();
    // First tap/click opens and pins the drawer.
    click(companions);
    open();
    // Pointer hover-out (and pointer-leave) must not close a pinned drawer.
    fire("pointerover", companions);
    fire("pointerout", companions);
    fire("pointerleave", bar);
    open();
    // Clicks inside the breakdown keep it open.
    click(drawer);
    open();
    // A second click on the same pill toggles it closed.
    click(companions);
    closed();
    // Bar background chrome toggles it open too.
    click(bar);
    open();
    // Outside pointer tap closes.
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    closed();
    // Outside click closes as well.
    click(bar);
    open();
    click(document.body);
    closed();
    // Escape closes from anywhere while open.
    click(companions);
    open();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    closed();
    // Enter / Space on a focused pill toggle too.
    memories.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    open();
    memories.dispatchEvent(
      new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
    );
    closed();
  });

  it("treats touch pointers as taps instead of hover so a first tap opens and a second tap closes", async () => {
    const fx = await mountGame();
    arrangeContest(fx.dream);
    syncLayers(fx);
    const bar = q("#contest-scale-bar");
    const drawer = q(".contest-drawer");
    const companions = q('.contest-pill[data-contest="companions"]');
    const pointer = (type: string, target: EventTarget, pointerType = "touch"): void => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "pointerType", { value: pointerType });
      target.dispatchEvent(event);
    };
    const click = (target: EventTarget): void => {
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    };

    // Touch pointerover is hover noise and must not pre-open the drawer.
    pointer("pointerover", bar);
    pointer("pointerover", companions);
    expect(bar.classList.contains("is-open")).toBe(false);
    expect(drawer.getAttribute("aria-hidden")).toBe("true");

    // Browsers may focus a tabindex="0" pill before dispatching click; the tap
    // still pins the drawer open instead of toggling the focus preview shut.
    companions.dispatchEvent(new Event("focusin", { bubbles: true }));
    expect(bar.classList.contains("is-open")).toBe(true);
    click(companions);
    expect(bar.classList.contains("is-open")).toBe(true);
    expect(drawer.getAttribute("aria-hidden")).toBe("false");
    expect(companions.getAttribute("aria-expanded")).toBe("true");

    // Touch pointerout/leave after the tap must not close the pinned drawer.
    pointer("pointerout", companions);
    pointer("pointerleave", bar);
    expect(bar.classList.contains("is-open")).toBe(true);

    // Second tap toggles closed.
    click(companions);
    expect(bar.classList.contains("is-open")).toBe(false);
    expect(companions.getAttribute("aria-expanded")).toBe("false");

    // Tapping the bar chrome opens; an outside touch pointerdown closes.
    pointer("pointerover", bar);
    expect(bar.classList.contains("is-open")).toBe(false);
    click(bar);
    expect(bar.classList.contains("is-open")).toBe(true);
    pointer("pointerdown", document.body);
    expect(bar.classList.contains("is-open")).toBe(false);
    expect(drawer.getAttribute("aria-hidden")).toBe("true");
  });

  it("rolls pill counts and drawer score/totals as slot reels while textContent stays exact", async () => {
    const fx = await mountGame();
    arrangeContest(fx.dream);
    syncLayers(fx);
    const companions = q('.contest-pill[data-contest="companions"]');
    const countBright = companions.querySelector<HTMLElement>(".contest-pill__count--bright")!;
    const countDark = companions.querySelector<HTMLElement>(".contest-pill__count--dark")!;
    expect(countBright.textContent).toBe("2");
    expect(countDark.textContent).toBe("3");
    expect(companions.textContent).toContain("2 : 3");

    const brightDigits = [...countBright.querySelectorAll<HTMLElement>(".reel-digit")];
    expect(brightDigits).toHaveLength(1);
    expect([brightDigits[0]!.dataset.from, brightDigits[0]!.dataset.to]).toEqual(["0", "2"]);
    expect(brightDigits[0]!.classList.contains("reel-digit--roll")).toBe(true);
    expect(brightDigits[0]!.style.getPropertyValue("--reel-index")).toBe("0");
    const darkDigits = [...countDark.querySelectorAll<HTMLElement>(".reel-digit")];
    expect([darkDigits[0]!.dataset.from, darkDigits[0]!.dataset.to]).toEqual(["0", "3"]);
    expect(countDark.querySelector(".reel-digit--roll")).not.toBeNull();
    // The colon separator is plain text between the two reels.
    expect(companions.querySelector(".contest-pill__numbers")?.textContent).toBe("2 : 3");

    // Drawer score: Bright 10 (from the "0" placeholder, growing to two digits).
    const scoreBright = q('[data-score="bright"]');
    expect(scoreBright.textContent).toBe("10");
    expect(
      [...scoreBright.querySelectorAll<HTMLElement>(".reel-digit")].map((digit) => [
        digit.dataset.from,
        digit.dataset.to,
      ]),
    ).toEqual([
      ["", "1"],
      ["0", "0"],
    ]);
    // Drawer totals keep the plus sign as plain text and roll only the digit.
    const bonusDark = q('[data-bonus-total="dark"]');
    expect(bonusDark.textContent).toBe("+5");
    expect(bonusDark.firstChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(bonusDark.firstChild?.textContent).toBe("+");
    expect(
      [...bonusDark.querySelectorAll<HTMLElement>(".reel-digit")].map((digit) => [
        digit.dataset.from,
        digit.dataset.to,
      ]),
    ).toEqual([["0", "5"]]);
    expect(q('[data-total="dark"]').textContent).toBe("16");
    expect(q('[data-score="dark"]').textContent).toBe("16");
    expect(q('[data-base="dark"]').textContent).toBe("11");

    // Re-syncing the same snapshot is a no-op for the reel nodes.
    const firstDigitNode = countBright.querySelector(".reel-digit");
    syncLayers(fx);
    expect(countBright.querySelector(".reel-digit")).toBe(firstDigitNode);
    expect(countBright.textContent).toBe("2");

    // Next snapshot: 2 → 3 rolls from the previous value; unchanged "3" stays.
    fx.dream.zones.moveToMemory("ally:angel");
    syncLayers(fx);
    expect(countBright.textContent).toBe("3");
    expect(countBright.querySelector<HTMLElement>(".reel-digit")?.dataset.from).toBe("2");
    expect(countBright.querySelector<HTMLElement>(".reel-digit")?.dataset.to).toBe("3");
    expect(countDark.textContent).toBe("3");
    expect(q('[data-score="bright"]').textContent).toBe("13");
    expect(q('[data-score="dark"]').textContent).toBe("11");
    expect(q('[data-total="dark"]').textContent).toBe("11");
    expect(q('[data-bonus-total="dark"]').textContent).toBe("+0");
    // Existing aria/title text still reads the numeric snapshot, never spans.
    expect(companions.getAttribute("aria-label")).toContain("3 allies, 3 enemies");
  });
});

describe("spec layer auto-discovery", () => {
  it("mounts both readability layers through the registry and survives a full reset", async () => {
    mountDom();
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    const ctx: SpecLayerContext = {
      board,
      audio: {} as unknown as DreamAudio,
      getSnapshot: () => dream.snapshot,
      getFast: () => true,
      root: document.getElementById("wrap")!,
    };
    const mounted = mountSpecLayers(ctx);
    try {
      expect(mounted.layers.map((layer) => layer.name)).toEqual(
        expect.arrayContaining(["lucid-bookmarks", "contest-scale"]),
      );
      board.resetView();
      board.sync(dream.snapshot);
      expect(qa("#wrap > #contest-scale-hit > #contest-scale-bar")).toHaveLength(1);
      expect(q("#wrap").firstElementChild).toBe(q("#contest-scale-hit"));
      expect(qa(".contest-pill")).toHaveLength(3);
      expect(qa("#vision-bookmarks")).toHaveLength(1);
      expect(qa(".vision-stack-slice")).toHaveLength(
        Math.min(8, dream.snapshot.zones.visions.length),
      );

      // Board.resetView() wipes #stage and re-broadcasts onReset; the layers
      // must come back exactly once on the next sync.
      board.resetView();
      board.sync(dream.snapshot);
      expect(qa("#vision-bookmarks")).toHaveLength(1);
      expect(qa("#contest-scale-bar")).toHaveLength(1);
      expect(qa(".vision-stack-slice")).toHaveLength(
        Math.min(8, dream.snapshot.zones.visions.length),
      );
    } finally {
      mounted.destroy();
    }
  });
});

/* ── Stylesheet contract ───────────────────────────────────────────────────── */

describe("spec-readability.css", () => {
  // happy-dom rewrites import.meta.url to an http URL, so fall back to the
  // vitest working directory (the package root) for the stylesheet.
  const cssUrl = new URL("../../styles/spec-readability.css", import.meta.url);
  const cssPath =
    cssUrl.protocol === "file:"
      ? fileURLToPath(cssUrl)
      : resolve(process.cwd(), "src/styles/spec-readability.css");
  const css = readFileSync(cssPath, "utf8");

  it("encodes the 2px glint slices, the three keyed tints and the tug-of-war HUD", () => {
    expect(css).toContain(".vision-stack-slice {");
    expect(css).toMatch(/\.vision-stack-slice\s*\{[^}]*height:\s*2px/);
    expect(css).toContain("#fbbf24");
    expect(css).toContain("#a855f7");
    expect(css).toContain("#e11d48");
    expect(css).toContain(".vision-stack-slice--bright");
    expect(css).toContain(".vision-stack-slice--dark");
    expect(css).toContain(".vision-stack-slice--fear");
    expect(css).toContain(".vision-stack-slice--scatter");
    expect(css).toContain(".vision-bookmarks-popover");
    expect(css).toContain("#contest-scale-bar");
    expect(css).toContain(".contest-pill");
    expect(css).toContain(".contest-drawer");
    expect(css).toContain(".contest-delta-note");
    expect(css).toContain(".contest-pill--warning");
    expect(css).toContain(".contest-pill--gain");
    // Slot reels: exact CSS timing, stagger, fill mode and reduced-motion guard.
    expect(css).toContain(".reel-digit");
    expect(css).toContain(".reel-digit--roll");
    expect(css).toContain("data-from");
    expect(css).toContain("data-to");
    expect(css).toContain("1.2em");
    expect(css).toContain("400ms");
    expect(css).toContain("cubic-bezier(0.34, 1.56, 0.64, 1)");
    expect(css).toContain("calc(var(--reel-index, 0) * 50ms)");
    expect(css).toContain("animation-fill-mode: both");
    expect(css).toContain("tabular-nums");
    expect(css).toContain("@keyframes reel-digit-roll-in");
    expect(css).toContain("@keyframes reel-digit-roll-out");
    // Touch/accessibility enhancements: hover-only styling is scoped, the
    // drawer is opened by JS state, and anchor positioning is progressive.
    expect(css).toContain("@media (hover: hover)");
    expect(css).toContain(".contest-pill[aria-expanded=\"true\"]");
    expect(css).toContain("@media (pointer: coarse)");
    expect(css).toContain("@supports (anchor-name: --a)");
    expect(css).toContain("position-anchor: --contest-scale-anchor");
    expect(css).not.toContain("#contest-scale-bar:hover .contest-drawer");
    expect(css).not.toContain("#contest-scale-bar:focus-within .contest-drawer");
    expect(css).toContain("prefers-reduced-motion: reduce");
    // Fear pulse and warning pulse respect reduced motion.
    expect(css).toContain("@media (prefers-reduced-motion: no-preference)");
    // Painted night only: never pure black.
    expect(css).not.toMatch(/#000(?:000)?\b/i);
    expect(css).not.toMatch(/rgba?\(\s*0\s*,\s*0\s*,\s*0/);
    expect(css).not.toMatch(/:\s*black\b/i);
  });
});
