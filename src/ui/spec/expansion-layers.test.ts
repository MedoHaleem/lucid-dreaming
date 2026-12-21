// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dream } from "../../game/dream";
import { HeadlessHost } from "../../game/headless-host";
import { computeEndTurnPreview } from "../../game/preview";
import { createRandom } from "../../game/random";
import type { DreamSnapshot, LocationId } from "../../game/types";
import { DEFAULT_RANKS, setActiveLocation, takeFirst } from "../../test/helpers";
import type { DreamAudio } from "../audio";
import { Board } from "../board";
import { resetFeelFx } from "../feel-canvas";
import { mountSpecLayers, type MountedSpecLayers } from "./registry";

/* The spec layers on an expansion dream: Boss Fears, Night Terrors, Depth V. */

const FALLING = "terror:falling";
const UNDERTOW = "terror:undertow";
const INTRUDER = "terror:intruder";

interface Mounted {
  dream: Dream;
  sync(patch?: Partial<DreamSnapshot>): DreamSnapshot;
}

let layers: MountedSpecLayers | null = null;

function q(selector: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

/** Depth V deals every Night Terror and gives Dark the tied contests. */
function mountExpansion(depth: 1 | 5 = 5): Mounted {
  let dream!: Dream;
  const host = new HeadlessHost(() => dream.snapshot, takeFirst);
  dream = new Dream({
    ranks: DEFAULT_RANKS,
    host,
    rng: createRandom(42),
    expansion: { poolMode: "deep-rem", depth, bossId: "warden", edition: "full", fullMemories: true },
  });
  let current = dream.snapshot;
  const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
  board.resetView();
  layers = mountSpecLayers({
    board,
    audio: { playProcedural: vi.fn() } as unknown as DreamAudio,
    getSnapshot: () => current,
    getFast: () => false,
    root: document.getElementById("wrap")!,
  });
  return {
    dream,
    sync(patch = {}) {
      current = { ...dream.snapshot, ...patch };
      board.sync(current);
      return current;
    },
  };
}

/** Preview the end of the scene and read back what the player is told. */
function previewEnd(): { rows: string[]; steps: (string | null)[]; arcs: string[]; spoken: string } {
  q("#bEnd").dispatchEvent(new Event("mouseenter"));
  const rows = [...document.querySelectorAll<HTMLElement>(".tactical-intent-legend__row")];
  return {
    rows: rows.map((row) => row.querySelector(".tactical-intent-legend__text")!.textContent!),
    steps: rows.map((row) => row.querySelector(".tactical-intent-legend__step")?.textContent || null),
    arcs: [...document.querySelectorAll("#tactical-overlay-svg path title")].map((title) => title.textContent!),
    spoken: document.querySelector(".tactical-preview-sr")?.textContent ?? "",
  };
}

beforeEach(() => {
  document.body.innerHTML =
    '<div id="app-root"><main id="app"></main><div id="wrap"><div id="stage"></div>' +
    '<div id="ctl"><button id="bEnd">End turn</button><button id="bJour"></button></div></div></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
});

afterEach(() => {
  layers?.destroy();
  layers = null;
  resetFeelFx();
  document.body.innerHTML = "";
});

describe("Boss Fears in the spec layers", () => {
  it("treats a known boss on top of the visions like the base fear, by its own name", () => {
    const { dream, sync } = mountExpansion();
    const boss = dream.snapshot.zones.visions.find((id) => dream.snapshot.cards[id]!.kind === "fear")!;
    const name = dream.snapshot.cards[boss]!.name;
    expect(boss).toBe("fear:warden");
    expect(name).not.toBe("YOUR WORST FEAR");

    dream.zones.moveVisionToTop(boss);
    sync();
    expect(q("#zVis").classList.contains("visions-fear-imminent")).toBe(true);
    const warning = q(".vision-bookmarks-popover__warning");
    expect(warning.hidden).toBe(false);
    expect(warning.textContent).toBe(`${name} is on top`);
    expect(q("#vision-bookmarks").textContent).toContain(`${name} is on top.`);
    expect(q("#vision-bookmarks").textContent).not.toContain("YOUR WORST FEAR");

    dream.zones.moveVisionToBottom(boss);
    sync();
    expect(q("#zVis").classList.contains("visions-fear-imminent")).toBe(false);
    expect(warning.hidden).toBe(true);
    expect(warning.textContent).toBe("");
  });

  it("warns at the End-turn button about a boss in the scene, and says how it can leave", () => {
    const { dream, sync } = mountExpansion();
    dream.zones.addToScene("fear:warden");
    const name = sync().cards["fear:warden"]!.name;

    expect(q("#bEnd").classList.contains("feel-fear-warn")).toBe(true);
    const banner = q("#tactical-fear-banner").textContent!;
    expect(banner).toContain(`${name} is in the scene`);
    expect(banner).toContain("cannot be banished");
    expect(banner).toContain("Fight, Run");
    expect(banner).not.toContain("YOUR WORST FEAR");
    expect(previewEnd().spoken).toContain(`Jolt Awake: ${name} is in the scene.`);
  });
});

describe("Night Terrors in the end-turn preview", () => {
  it("numbers a lone terror and names its one certain victim", () => {
    const { dream, sync } = mountExpansion();
    for (const id of [FALLING, "bmem:3", "ally:dad"]) dream.zones.addToScene(id);
    dream.zones.card("bmem:3").v = 9;
    const { cards } = sync();
    const { rows, steps, arcs, spoken } = previewEnd();
    expect(rows[0]).toBe(`${cards[FALLING]!.name} → ${cards["bmem:3"]!.name} is banished`);
    expect(steps[0]).toBe("1");
    expect(q(`.card[data-card-id="${FALLING}"] .preview-exec-badge`).textContent).toBe("1");
    expect(arcs).toEqual([`${cards[FALLING]!.name} → ${cards["bmem:3"]!.name}: is banished`]);
    expect(spoken).not.toContain("No dark cards will act.");
    expect(spoken).toContain(rows[0]!);
    expect(spoken).toContain("1 threat arc.");
  });

  it("acts after the dark cards, whose results leave every terror's victim open", () => {
    const { dream, sync } = mountExpansion();
    const scene = ["dmem:2", FALLING, UNDERTOW, INTRUDER, "bmem:3", "ally:dad", "ally:mom"];
    for (const id of scene) dream.zones.addToScene(id);
    const snapshot = sync();
    const name = (id: string): string => snapshot.cards[id]!.name;
    const { rows, steps, arcs, spoken } = previewEnd();
    expect(rows.slice(0, 5)).toEqual([
      `${name("dmem:2")} → 1 bright memory may be banished`,
      `${name(FALLING)} → 1 of 3 bright cards may be banished`,
      `${name(UNDERTOW)} → up to 3 bright cards lose 2`,
      `${name(UNDERTOW)} → 1 of 2 allies may be pushed back`,
      `${name(INTRUDER)} → 1 of 3 bright cards may be locked away`,
    ]);
    expect(steps.slice(0, 5)).toEqual(["1", "2", "3", "3", "4"]);
    // One line per terror and victim: Undertow's drain and push share theirs.
    expect(arcs).toHaveLength(1 + 3 + 3 + 3);
    expect(arcs).toContain(`${name(UNDERTOW)} → ${name("ally:dad")}: may lose 2, may be pushed back`);
    expect(spoken).toContain("10 threat arcs.");
  });

  it("says that no dark cards act only when no terror acts either", () => {
    const { dream, sync } = mountExpansion();
    dream.zones.addToScene("bmem:3");
    sync();
    expect(previewEnd().spoken).toContain("No dark cards will act.");
  });
});

describe("the active location in the end-turn preview", () => {
  it.each([
    ["subway", "may turn a weak bright memory dark"],
    ["rooftop", "may strengthen a bright memory"],
    ["mirror", "sides with the strongest card"],
    ["aquarium", "may ready a resting ability or ally"],
    ["studio", "may restore a banished memory"],
    ["basement", "may drain 2 from bright cards"],
    ["waxmuseum", "may lock away the strongest bright card"],
    ["crossroads", "may turn bright or dark by the abilities you used"],
    ["poolrooms", "sides with the stronger half of the scene"],
  ] as [LocationId, string][])("mentions what %s may do after the dark", (id, text) => {
    const { dream, sync } = mountExpansion();
    const location = setActiveLocation(dream, id);
    const row = `${sync().cards[location]!.name} → ${text}`;
    const shown = previewEnd();
    expect(shown.rows).toEqual([row]);
    expect(shown.steps).toEqual([null]);
    expect(shown.spoken).toContain(row);
    q("#bEnd").dispatchEvent(new Event("mouseleave"));

    // Hushed for the round, it does nothing.
    sync({ locationTextBlanked: true });
    expect(previewEnd().rows).toEqual([]);
  });

  it("marks a transition that hidden cards or chance can still change", () => {
    const { dream, sync } = mountExpansion();
    const location = setActiveLocation(dream, "home");
    dream.zones.card(location).rounds = 1;
    // The Landlord clouds a bright place unless the hidden card is dark, and
    // only a place that stays bright is banished by the Neighbor.
    for (const id of [...dream.zones.lockedRoomIdsInOrder]) dream.zones.moveToMemory(id);
    dream.zones.lockInRoom("bmem:0", false);
    dream.zones.addToScene("enemy:landlord");
    dream.zones.addToScene("enemy:neighbor");
    dream.zones.card("enemy:landlord").v = 9;
    dream.zones.card("enemy:neighbor").v = 1;
    const snapshot = sync();
    expect(computeEndTurnPreview(snapshot).locTransitionUncertain).toBe(true);
    const spoken = previewEnd().spoken;
    const pill = q(".preview-location-pill");
    expect(pill.dataset.uncertain).toBe("true");
    expect(pill.textContent).toMatch(/\?$/);
    expect(spoken).toContain("may still change that");
    q("#bEnd").dispatchEvent(new Event("mouseleave"));

    dream.zones.moveToMemory("enemy:landlord");
    dream.zones.moveToMemory("enemy:neighbor");
    sync();
    expect(previewEnd().spoken).not.toContain("may still change that");
    expect(q(".preview-location-pill").dataset.uncertain).toBeUndefined();
    expect(q(".preview-location-pill").textContent).not.toMatch(/\?$/);
  });
});

describe("the contest scale at Depth V", () => {
  function tie(depth: 1 | 5): DreamSnapshot {
    const { dream, sync } = mountExpansion(depth);
    dream.zones.moveToMemory("ally:mom");
    dream.zones.moveToMemory("enemy:boss");
    return sync();
  }
  const pill = '.contest-pill[data-contest="companions"]';
  const shownBonus = (): string[] =>
    [...document.querySelectorAll<HTMLElement>(`${pill} .contest-pill__bonus:not([hidden])`)].map(
      (chip) => `${chip.dataset.side} ${chip.textContent}`,
    );
  const total = (side: "bright" | "dark"): number[] =>
    ["base", "bonus-total", "total"].map((part) => Number(q(`[data-${part}="${side}"]`).textContent));

  it("shows a tie as Dark's +5, with drawer sums that add up to the score", () => {
    const { score } = tie(5);
    expect(score.contests.filter((contest) => contest.tieToDark)).toHaveLength(3);
    expect(q(pill).dataset.lead).toBe("dark");
    expect(shownBonus()).toEqual(["dark Tie +5"]);
    expect(q(pill).getAttribute("aria-label")).toContain("Tie, Dark takes +5");
    expect(q(pill).title).toContain("Dark +5 (tie)");
    expect(q('.contest-drawer__row[data-contest="companions"] [data-drawer-bonus]').textContent).toBe(
      "Dark +5 (tie)",
    );
    const [base, bonus, sum] = total("dark");
    expect(bonus).toBe(15);
    expect(base! + bonus!).toBe(sum);
    expect(sum).toBe(score.dark);
    expect(total("bright")[2]).toBe(score.bright);
  });

  it("keeps a plain tie at zero on a lower depth", () => {
    const { score } = tie(1);
    expect(shownBonus()).toEqual([]);
    expect(q(pill).getAttribute("aria-label")).toContain("Tie, no bonus");
    expect(q('.contest-drawer__row[data-contest="companions"] [data-drawer-bonus]').textContent).toBe("Tie 0");
    expect(total("dark")[1]).toBe(0);
    expect(total("dark")[2]).toBe(score.dark);
  });
});
