// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  abilityActorId,
  locationCardId,
  powerCardId,
  type DreamSnapshot,
  type LocationId,
} from "../../game/types";
import { createHarness, setActiveLocation } from "../../test/helpers";
import { Board } from "../board";
import restrictionsLayer from "./layers/restrictions.layer";
import type { SpecLayerContext } from "./types";

// happy-dom swaps import.meta.url for an http URL, so resolve from the repo root.
const CSS = readFileSync(resolve(process.cwd(), "src/styles/spec-restrictions.css"), "utf8");
const BASE_CSS = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

const TOMB_BOUND = "Tomb-bound";
const MUST_ACT_FIRST = "Must Act First";
const HOSPITAL_TITLE = "Hospital Room: Max 1 ability this turn";

interface MountedBoard {
  board: Board;
  dream: ReturnType<typeof createHarness>["dream"];
  ctx: SpecLayerContext;
  onCardClick: ReturnType<typeof vi.fn>;
}

const disposers: Array<() => void> = [];

function mountDom(): void {
  document.body.innerHTML =
    '<div id="app-root"><main id="app"></main><div id="wrap"><div id="stage"></div>' +
    '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div></div></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

/** Switch the active place without running a round; all locations start in the pile. */
function activate(dream: MountedBoard["dream"], id: LocationId): void {
  if (dream.zones.activeLocationId === locationCardId(id)) return;
  setActiveLocation(dream, id);
}

/**
 * Mount a real Board plus the restrictions layer wired exactly like the spec
 * registry: init once, reset/sync listeners, then the first reset + sync.
 */
function mountRestrictions(active?: LocationId): MountedBoard {
  const { dream } = createHarness({ seed: 20261217 });
  const onCardClick = vi.fn();
  const board = new Board({ onCardClick, onOpenRoom: () => {} });
  const ctx: SpecLayerContext = {
    board,
    audio: {} as SpecLayerContext["audio"],
    getSnapshot: () => dream.snapshot,
    getFast: () => true,
    root: document.getElementById("wrap")!,
  };

  const offReset = board.addResetListener(() => restrictionsLayer.onReset?.(ctx));
  const offSync = board.addSyncListener((snapshot) => restrictionsLayer.onSync?.(snapshot, ctx));
  restrictionsLayer.init?.(ctx);
  board.resetView();
  if (active) activate(dream, active);
  board.sync(dream.snapshot);

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    offReset();
    offSync();
    restrictionsLayer.destroy?.();
  };
  disposers.push(dispose);

  return { board, dream, ctx, onCardClick };
}

function card(id: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    `#stage .card[data-card-id="${id}"]`,
  );
  if (!element) throw new Error(`Missing board card: ${id}`);
  return element;
}

function actsElement(): HTMLElement {
  const acts = document.getElementById("acts");
  if (!acts) throw new Error("Missing #acts");
  return acts;
}

/** A copy of the live snapshot with a spent action, without touching the Dream. */
function spentSnapshot(base: DreamSnapshot): DreamSnapshot {
  return {
    ...base,
    actions: {
      ...base.actions,
      used: 1,
      left: Math.max(0, base.actions.max - 1),
      uses: 1,
    },
  };
}

/** Board's untouched default HUD markup (the layer must leave it alone outside Hospital). */
function expectBoardDefaultHud(acts: HTMLElement, left: number, max = 3): void {
  expect(acts.innerHTML).toBe(
    `Actions left <b>${left}</b>${"●".repeat(left)}<span class="e">${"○".repeat(Math.max(0, max - left))}</span>`,
  );
}

describe("Phase 2.2 diegetic location restrictions", () => {
  beforeEach(mountDom);

  afterEach(() => {
    for (const dispose of disposers.splice(0).reverse()) dispose();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  describe("actor mapping and the shared AP pip HUD", () => {
    it("maps actor keys/ids onto existing cards without changing Board's data-actor semantics", () => {
      const { board, dream } = mountRestrictions("home");
      const expected: Array<[string, string]> = [
        ["help", "help"],
        ["fight", "fight"],
        ["embrace", "embrace"],
        ["challenge", "challenge"],
        ["run", "run"],
        ["collapse", "collapse"],
      ];
      for (const [key, actorKey] of expected) {
        const element = card(abilityActorId(key as Parameters<typeof abilityActorId>[0]));
        expect(element.dataset.actor).toBe("ability");
        expect(element.dataset.actorId).toBe(abilityActorId(key as Parameters<typeof abilityActorId>[0]));
        expect(element.dataset.actorKey).toBe(actorKey);
      }

      // Scene allies are not snapshot actors: their Board `data-actor` stays absent,
      // but the layer still records their key/id for restriction styling.
      dream.zones.addToScene(powerCardId("dad"));
      dream.zones.addToScene(powerCardId("mom"));
      board.sync(dream.snapshot);
      const dad = card(powerCardId("dad"));
      expect(dad.dataset.actor).toBeUndefined();
      expect(dad.dataset.actorId).toBe(powerCardId("dad"));
      expect(dad.dataset.actorKey).toBe("dad");

      // Recruiting turns the card into a Board ally actor; the key follows its contentId.
      dream.zones.recruitAllyFromScene(powerCardId("mom"), null);
      board.sync(dream.snapshot);
      const mom = card(powerCardId("mom"));
      expect(mom.dataset.actor).toBe("ally");
      expect(mom.dataset.actorId).toBe(powerCardId("mom"));
      expect(mom.dataset.actorKey).toBe("mom");

      // We never add or remove `.card` elements inside #stage.
      const snapshot = dream.snapshot;
      const expectedCards =
        Object.keys(snapshot.cards).length +
        snapshot.actors.filter((actor) => actor.kind === "ability").length;
      expect(document.querySelectorAll("#stage .card")).toHaveLength(expectedCards);
    });

    it("leaves Board's default action HUD untouched outside the Hospital", () => {
      const { board, dream } = mountRestrictions("home");
      const acts = actsElement();
      expect(acts.textContent).toContain("Actions left");
      expect(acts.textContent).toContain("Actions left 3");
      expect(acts.querySelector("b")?.textContent).toBe("3");
      expect(acts.dataset.apHud).toBeUndefined();
      expect(acts.dataset.restriction).toBeUndefined();
      expect(acts.hasAttribute("title")).toBe(false);
      expectBoardDefaultHud(acts, 3);
      expect(acts.querySelector(".ap-pip, .ap-pips, .ap-hint")).toBeNull();

      // Using an action outside the Hospital never locks or flatlines pips.
      const spent = spentSnapshot(dream.snapshot);
      board.sync(spent);
      expect(acts.textContent).toContain("Actions left 2");
      expectBoardDefaultHud(acts, 2);
      expect(acts.dataset.apHud).toBeUndefined();
      expect(acts.querySelectorAll(".ap-pip--hospital-locked, .ap-pip--hollow, .ap-pip--flatlined")).toHaveLength(0);
    });
  });

  describe("Hospital Room: one ability and the rest flatline", () => {
    it("shows hollow pulse-ring lock pips and the tooltip before the first ability", () => {
      mountRestrictions("hospital");
      const acts = actsElement();
      expect(acts.textContent).toContain("Actions left 3");
      expect(acts.querySelector("b")?.textContent).toBe("3");
      expect(acts.dataset.apHud).toBe("hospital");
      expect(acts.dataset.restriction).toBe("hospital");
      expect(acts.getAttribute("title")).toBe(HOSPITAL_TITLE);

      const pips = [...acts.querySelectorAll<HTMLElement>(".ap-pip")];
      expect(pips).toHaveLength(3);
      expect(pips[0]!.classList.contains("ap-pip--filled")).toBe(true);
      expect(pips[0]!.classList.contains("ap-pip--hospital-locked")).toBe(false);
      expect(pips[0]!.classList.contains("ap-pip--hollow")).toBe(false);
      expect(pips[0]!.hasAttribute("title")).toBe(false);
      for (const pip of pips.slice(1)) {
        expect(pip.classList.contains("ap-pip--filled")).toBe(true);
        expect(pip.classList.contains("ap-pip--hospital-locked")).toBe(true);
        expect(pip.classList.contains("ap-pip--hollow")).toBe(true);
        expect(pip.classList.contains("ap-pip--flatlined")).toBe(false);
        expect(pip.getAttribute("title")).toBe(HOSPITAL_TITLE);
      }

      const pipsHost = acts.querySelector<HTMLElement>(".ap-pips")!;
      expect(pipsHost.classList.contains("ap-pips--hospital")).toBe(true);
      expect(pipsHost.classList.contains("ap-pips--flatlined")).toBe(false);
      expect(pipsHost.getAttribute("title")).toBe(HOSPITAL_TITLE);
      expect(pipsHost.getAttribute("aria-label")).toBe(
        `Actions left: 3 of 3. ${HOSPITAL_TITLE}.`,
      );
      expect(acts.querySelector(".ap-hint")?.textContent).toBe("Max 1");

      // Hospital is a HUD story only: no actor cards are locked by the room.
      expect(
        document.querySelectorAll(
          "#stage .card.actor-locked--grave, #stage .card.actor-locked--prison",
        ),
      ).toHaveLength(0);
    });

    it("flatlines pips 2..N after one ability is spent without losing the action count", () => {
      const { board, dream } = mountRestrictions("hospital");
      const base = dream.snapshot;
      const spent = spentSnapshot(base);

      board.sync(spent);
      const acts = actsElement();
      expect(acts.textContent).toContain("Actions left 2");
      expect(acts.querySelector("b")?.textContent).toBe("2");

      const pips = [...acts.querySelectorAll<HTMLElement>(".ap-pip")];
      expect(pips).toHaveLength(3);
      // Pip 1 is not a hospital-locked pip; the remaining pips fill with left
      // AP but flatline, and the last pip shows the spent AP slot.
      expect(pips[0]!.classList.contains("ap-pip--filled")).toBe(true);
      expect(pips[0]!.classList.contains("ap-pip--flatlined")).toBe(false);
      expect(pips[0]!.classList.contains("ap-pip--hospital-locked")).toBe(false);
      for (const pip of pips.slice(1)) {
        expect(pip.classList.contains("ap-pip--flatlined")).toBe(true);
        expect(pip.classList.contains("ap-pip--hospital-locked")).toBe(true);
        expect(pip.classList.contains("ap-pip--hollow")).toBe(false);
      }
      expect(pips[1]!.classList.contains("ap-pip--filled")).toBe(true);
      expect(pips[2]!.classList.contains("ap-pip--spent")).toBe(true);
      expect(acts.querySelectorAll(".ap-pip--flatlined")).toHaveLength(2);
      expect(acts.querySelectorAll(".ap-pip--hollow")).toHaveLength(0);

      const pipsHost = acts.querySelector<HTMLElement>(".ap-pips")!;
      expect(pipsHost.classList.contains("ap-pips--flatlined")).toBe(true);
      expect(pipsHost.getAttribute("title")).toBe(HOSPITAL_TITLE);
      expect(acts.getAttribute("title")).toBe(HOSPITAL_TITLE);
      expect(pips[1]!.getAttribute("title")).toBe(HOSPITAL_TITLE);
      expect(pips[2]!.getAttribute("title")).toBe(HOSPITAL_TITLE);

      // Repeated syncs never duplicate pips; a bonus AP widens 2..N accordingly.
      board.sync(spent);
      board.sync(spent);
      expect(acts.querySelectorAll(".ap-pip")).toHaveLength(3);
      const withBonus: DreamSnapshot = {
        ...spent,
        actions: { ...spent.actions, max: 4, bonus: 1, left: 3 },
      };
      board.sync(withBonus);
      expect(acts.querySelectorAll(".ap-pip")).toHaveLength(4);
      expect(acts.querySelectorAll(".ap-pip--hospital-locked")).toHaveLength(3);
      expect(acts.querySelectorAll(".ap-pip--flatlined")).toHaveLength(3);

      // A fresh turn (uses 0, all AP back) returns to hollow rings.
      board.sync(base);
      expect(acts.querySelectorAll(".ap-pip")).toHaveLength(3);
      expect(acts.querySelectorAll(".ap-pip--hollow")).toHaveLength(2);
      expect(acts.querySelectorAll(".ap-pip--flatlined")).toHaveLength(0);
    });

    it("restores Board's plain action counter when the Hospital HUD is reset or destroyed", () => {
      const { board, dream, ctx } = mountRestrictions("hospital");
      expect(actsElement().dataset.apHud).toBe("hospital");
      expect(actsElement().querySelectorAll(".ap-pip")).toHaveLength(3);

      restrictionsLayer.onReset?.(ctx);
      let acts = actsElement();
      expect(acts.dataset.apHud).toBeUndefined();
      expect(acts.dataset.restriction).toBeUndefined();
      expect(acts.hasAttribute("title")).toBe(false);
      expect(acts.querySelectorAll(".ap-pip")).toHaveLength(0);
      expectBoardDefaultHud(acts, 3);

      // A fresh sync rebuilds the Hospital pips; destroying restores Board's markup again.
      board.sync(dream.snapshot);
      expect(actsElement().dataset.apHud).toBe("hospital");
      expect(actsElement().querySelectorAll(".ap-pip")).toHaveLength(3);
      restrictionsLayer.destroy?.();
      acts = actsElement();
      expect(acts.dataset.apHud).toBeUndefined();
      expect(acts.querySelectorAll(".ap-pip")).toHaveLength(0);
      expectBoardDefaultHud(acts, 3);
    });
  });

  describe("Grave: Run and Collapse are Tomb-bound", () => {
    it("locks Run and Collapse only, with one root overlay and one Tomb-bound badge each", () => {
      const { dream } = mountRestrictions("grave");
      const locked = [card(abilityActorId("run")), card(abilityActorId("collapse"))];
      for (const [index, element] of locked.entries()) {
        expect(element.dataset.actor).toBe("ability");
        expect(element.dataset.actorKey).toBe(index === 0 ? "run" : "collapse");
        expect(element.classList.contains("actor-locked--grave")).toBe(true);
        const overlays = element.querySelectorAll(".actor-lock-overlay.actor-lock-overlay--grave");
        expect(overlays).toHaveLength(1);
        expect(overlays[0]!.getAttribute("aria-hidden")).toBe("true");
        expect((overlays[0] as HTMLElement).style.pointerEvents).toBe("none");
        expect(overlays[0]!.querySelector("svg.actor-lock-roots")).not.toBeNull();
        expect(overlays[0]!.querySelectorAll("path").length).toBeGreaterThanOrEqual(6);
        const badges = element.querySelectorAll(".actor-lock-badge");
        expect(badges).toHaveLength(1);
        expect(badges[0]!.textContent).toBe(TOMB_BOUND);
        expect(badges[0]!.getAttribute("aria-hidden")).toBe("true");
        expect((badges[0] as HTMLElement).style.pointerEvents).toBe("none");
      }

      for (const key of ["help", "fight", "embrace", "challenge"] as const) {
        const element = card(abilityActorId(key));
        expect(element.classList.contains("actor-locked--grave")).toBe(false);
        expect(element.querySelector(".actor-lock-badge, .actor-lock-overlay")).toBeNull();
      }
      expect(document.querySelectorAll("#stage .actor-lock-badge")).toHaveLength(2);
      expect(document.querySelectorAll("#stage .actor-lock-overlay--grave")).toHaveLength(2);

      // Board's own flat/ready state and the plain HUD are untouched by the Grave.
      const run = card(abilityActorId("run"));
      expect(run.dataset.actor).toBe("ability");
      expect(run.dataset.rest).toBe("0");
      expect(run.dataset.playable).toBe("false");
      expect(run.classList.contains("off")).toBe(true);
      const acts = actsElement();
      expect(acts.dataset.apHud).toBeUndefined();
      expect(acts.dataset.restriction).toBe("grave");
      expect(acts.querySelectorAll(".ap-pip")).toHaveLength(0);
      expectBoardDefaultHud(acts, 3);
      expect(dream.snapshot.zones.activeLocation).toBe(locationCardId("grave"));
    });

    it("keeps exactly one badge and overlay per locked card across repeated syncs", () => {
      const { board, dream } = mountRestrictions("grave");
      for (let pass = 0; pass < 4; pass += 1) board.sync(dream.snapshot);
      expect(document.querySelectorAll("#stage .actor-lock-badge")).toHaveLength(2);
      expect(document.querySelectorAll("#stage .actor-lock-overlay--grave")).toHaveLength(2);
      for (const key of ["run", "collapse"] as const) {
        const element = card(abilityActorId(key));
        expect(element.querySelectorAll(".actor-lock-badge")).toHaveLength(1);
        expect(element.querySelectorAll(".actor-lock-overlay")).toHaveLength(1);
      }
    });
  });

  describe("Prison: iron bars over Help and scene allies", () => {
    it("bars Ask for Help and every scene ally, but not memory, enemies, other actors or recruited allies", () => {
      const { board, dream, onCardClick } = mountRestrictions();
      dream.zones.addToScene(powerCardId("dad"));
      dream.zones.addToScene(powerCardId("mom"));
      dream.zones.addToScene(powerCardId("bff"));
      dream.zones.addToScene("bmem:0");
      dream.zones.addToScene("enemy:boss");
      // Recruit one ally so an ally actor and scene allies coexist.
      dream.zones.recruitAllyFromScene(powerCardId("bff"), null);
      activate(dream, "prison");
      const snapshot = dream.snapshot;
      expect(snapshot.zones.scene).toEqual(
        expect.arrayContaining([powerCardId("dad"), powerCardId("mom"), "bmem:0", "enemy:boss"]),
      );
      expect(snapshot.actors.some((actor) => actor.id === powerCardId("dad"))).toBe(false);
      expect(snapshot.actors.some((actor) => actor.id === powerCardId("bff"))).toBe(true);
      board.sync(snapshot);

      const help = card(abilityActorId("help"));
      expect(help.dataset.actor).toBe("ability");
      expect(help.dataset.actorKey).toBe("help");
      expect(help.classList.contains("actor-locked--prison")).toBe(true);
      expect(help.classList.contains("off")).toBe(true);
      expect(help.dataset.playable).toBe("false");
      expect(help.querySelectorAll(".actor-lock-overlay.actor-lock-overlay--prison")).toHaveLength(1);
      expect(help.querySelector(".actor-lock-badge")).toBeNull();

      for (const id of [powerCardId("dad"), powerCardId("mom")]) {
        const ally = card(id);
        // Board semantics untouched: a scene ally is not a Board actor yet.
        expect(ally.dataset.actor).toBeUndefined();
        expect(ally.dataset.actorId).toBe(id);
        expect(ally.dataset.actorKey).toBe(id.split(":")[1]);
        expect(ally.classList.contains("actor-locked--prison")).toBe(true);
        const overlay = ally.querySelector<HTMLElement>(".actor-lock-overlay--prison");
        expect(overlay).not.toBeNull();
        expect(overlay!.getAttribute("aria-hidden")).toBe("true");
        expect(overlay!.style.pointerEvents).toBe("none");
        expect(ally.querySelector(".actor-lock-badge")).toBeNull();
      }

      // A recruited ally is no longer a scene ally, and the engine does not bar its power.
      const recruited = card(powerCardId("bff"));
      expect(recruited.dataset.actor).toBe("ally");
      expect(recruited.dataset.actorKey).toBe("bff");
      expect(recruited.classList.contains("actor-locked--prison")).toBe(false);
      expect(recruited.querySelector(".actor-lock-overlay")).toBeNull();

      for (const id of ["bmem:0", "enemy:boss", abilityActorId("run"), abilityActorId("fight")]) {
        const element = card(id);
        expect(element.classList.contains("actor-locked--prison")).toBe(false);
        expect(element.querySelector(".actor-lock-overlay--prison")).toBeNull();
      }
      expect(document.querySelectorAll("#stage .actor-lock-overlay--prison")).toHaveLength(3);
      expect(document.querySelectorAll("#stage .actor-lock-badge")).toHaveLength(0);

      // The bars never swallow inspection clicks.
      help.click();
      expect(onCardClick).toHaveBeenCalledWith(abilityActorId("help"));
      card(powerCardId("dad")).click();
      expect(onCardClick).toHaveBeenCalledWith(powerCardId("dad"));

      // Re-sync is idempotent and the HUD stays in its ordinary form.
      board.sync(dream.snapshot);
      expect(document.querySelectorAll("#stage .actor-lock-overlay--prison")).toHaveLength(3);
      const acts = actsElement();
      expect(acts.dataset.apHud).toBeUndefined();
      expect(acts.dataset.restriction).toBe("prison");
      expect(acts.querySelectorAll(".ap-pip")).toHaveLength(0);
      expectBoardDefaultHud(acts, 3);
    });
  });

  describe("School Playground: Challenge must act first", () => {
    it("spotlights a ready Challenge and dims every other actor (including recruited allies)", () => {
      const { board, dream } = mountRestrictions();
      dream.zones.addToScene(powerCardId("mom"));
      dream.zones.recruitAllyFromScene(powerCardId("mom"), null);
      dream.zones.addToScene(powerCardId("dad")); // stays a scene ally, not an actor
      activate(dream, "school");
      const snapshot = dream.snapshot;
      // Preconditions come from the real engine snapshot rather than hand-made flags.
      const challenge = snapshot.actors.find(
        (actor) => actor.kind === "ability" && actor.key === "challenge",
      )!;
      expect(challenge.rest).toBe(0);
      expect(challenge.playable).toBe(true);
      expect(snapshot.actions.uses).toBe(0);
      board.sync(snapshot);

      const challengeEl = card(abilityActorId("challenge"));
      expect(challengeEl.classList.contains("actor-spotlight--playground")).toBe(true);
      expect(challengeEl.classList.contains("actor-dim--playground")).toBe(false);
      expect(challengeEl.querySelectorAll(".actor-spotlight-tag")).toHaveLength(1);
      const tag = challengeEl.querySelector<HTMLElement>(".actor-spotlight-tag")!;
      expect(tag.textContent).toBe(MUST_ACT_FIRST);
      expect(tag.getAttribute("aria-hidden")).toBe("true");
      expect(tag.style.pointerEvents).toBe("none");
      const ring = challengeEl.querySelector<HTMLElement>(".actor-spotlight-ring");
      expect(ring).not.toBeNull();
      expect(ring!.getAttribute("aria-hidden")).toBe("true");
      expect(ring!.style.pointerEvents).toBe("none");

      const actorCards = [...document.querySelectorAll<HTMLElement>('#stage .card[data-actor]')];
      expect(actorCards).toHaveLength(7); // six abilities + one recruited ally
      expect(actorCards.filter((element) => element !== challengeEl)).toHaveLength(6);
      for (const element of actorCards) {
        if (element === challengeEl) continue;
        expect(element.classList.contains("actor-dim--playground")).toBe(true);
      }
      expect(document.querySelectorAll("#stage .card.actor-dim--playground")).toHaveLength(6);

      const recruited = card(powerCardId("mom"));
      expect(recruited.dataset.actor).toBe("ally");
      expect(recruited.classList.contains("actor-dim--playground")).toBe(true);

      // Scene ally cards are not Board actors, so the actor-dim class stays off them.
      const sceneAlly = card(powerCardId("dad"));
      expect(sceneAlly.dataset.actor).toBeUndefined();
      expect(sceneAlly.classList.contains("actor-dim--playground")).toBe(false);

      // Board's ready/off states are unchanged; the HUD is the ordinary pip HUD.
      expect(challengeEl.dataset.playable).toBe("true");
      expect(challengeEl.dataset.rest).toBe("0");
      expect(challengeEl.classList.contains("off")).toBe(false);
      expect(card(abilityActorId("fight")).classList.contains("off")).toBe(true);
      const acts = actsElement();
      expect(acts.dataset.apHud).toBeUndefined();
      expect(acts.dataset.restriction).toBe("school");
      expectBoardDefaultHud(acts, 3);

      // Stable on repeated syncs.
      board.sync(snapshot);
      expect(document.querySelectorAll("#stage .actor-spotlight-tag")).toHaveLength(1);
      expect(document.querySelectorAll("#stage .actor-spotlight-ring")).toHaveLength(1);
      expect(document.querySelectorAll("#stage .actor-dim--playground")).toHaveLength(6);
    });

    it("clears the spotlight and dimming once Challenge is used or no longer ready", () => {
      const { board, dream } = mountRestrictions("school");
      const base = dream.snapshot;
      expect(card(abilityActorId("challenge")).classList.contains("actor-spotlight--playground")).toBe(true);
      expect(document.querySelectorAll("#stage .actor-dim--playground")).toHaveLength(5);

      // Challenge used: the engine lifts "Challenge first" from the other actors.
      dream.state.challenged = true;
      board.sync(spentSnapshot(dream.snapshot));
      expect(
        document.querySelectorAll(
          ".actor-spotlight--playground, .actor-dim--playground, .actor-spotlight-tag, .actor-spotlight-ring",
        ),
      ).toHaveLength(0);
      const acts = actsElement();
      expect(acts.querySelector("b")?.textContent).toBe("2");
      expectBoardDefaultHud(acts, 2);
      expect(acts.querySelectorAll(".ap-pip")).toHaveLength(0);

      // An earlier use does not lift the rule while Challenge is still owed.
      dream.state.challenged = false;
      board.sync(spentSnapshot(dream.snapshot));
      expect(card(abilityActorId("challenge")).classList.contains("actor-spotlight--playground")).toBe(true);
      expect(document.querySelectorAll("#stage .actor-dim--playground")).toHaveLength(5);

      // Still owed but Challenge resting: no spotlight.
      const restingChallenge: DreamSnapshot = {
        ...base,
        actors: base.actors.map((actor) =>
          actor.kind === "ability" && actor.key === "challenge"
            ? { ...actor, rest: 1, playable: false }
            : actor,
        ),
      };
      board.sync(restingChallenge);
      expect(
        document.querySelectorAll(".actor-spotlight--playground, .actor-dim--playground"),
      ).toHaveLength(0);

      // Ready rest but no legal Challenge (e.g. no visions left): still no spotlight.
      const unplayableChallenge: DreamSnapshot = {
        ...base,
        actors: base.actors.map((actor) =>
          actor.kind === "ability" && actor.key === "challenge"
            ? { ...actor, rest: 0, playable: false }
            : actor,
        ),
      };
      board.sync(unplayableChallenge);
      expect(
        document.querySelectorAll(
          ".actor-spotlight--playground, .actor-dim--playground, .actor-spotlight-tag",
        ),
      ).toHaveLength(0);

      // Ready again restores the spotlight and dimming.
      board.sync(base);
      expect(card(abilityActorId("challenge")).classList.contains("actor-spotlight--playground")).toBe(true);
      expect(document.querySelectorAll("#stage .actor-dim--playground")).toHaveLength(5);
      expect(document.querySelectorAll("#stage .actor-spotlight-tag")).toHaveLength(1);
    });
  });

  describe("switching locations, reset and teardown", () => {
    it("draws no rule at all while the location's text is hushed", () => {
      const { board, dream } = mountRestrictions();
      const marks = "#stage :is([class*='actor-locked--'], [class*='actor-dim--'], [class*='actor-spotlight'])";
      for (const id of ["grave", "prison", "school", "hospital"] as const) {
        activate(dream, id);
        board.sync(dream.snapshot);
        expect(actsElement().dataset.restriction).toBe(id);
        expect(document.querySelectorAll(marks).length > 0, id).toBe(id !== "hospital");

        board.sync({ ...dream.snapshot, locationTextBlanked: true });
        expect(document.querySelectorAll(marks), id).toHaveLength(0);
        expect(actsElement().dataset.restriction, id).toBeUndefined();
        expectBoardDefaultHud(actsElement(), 3);
      }
    });

    it("clears every previous restriction when the active location changes", () => {
      const { board, dream } = mountRestrictions();
      dream.zones.addToScene(powerCardId("dad"));

      activate(dream, "grave");
      board.sync(dream.snapshot);
      expect(document.querySelectorAll("#stage .actor-lock-badge")).toHaveLength(2);
      expect(card(abilityActorId("run")).classList.contains("actor-locked--grave")).toBe(true);

      activate(dream, "prison");
      board.sync(dream.snapshot);
      expect(document.querySelectorAll("#stage .actor-lock-badge")).toHaveLength(0);
      expect(document.querySelectorAll("#stage .actor-lock-overlay--grave")).toHaveLength(0);
      expect(card(abilityActorId("run")).classList.contains("actor-locked--grave")).toBe(false);
      expect(card(abilityActorId("help")).classList.contains("actor-locked--prison")).toBe(true);
      expect(card(powerCardId("dad")).classList.contains("actor-locked--prison")).toBe(true);

      activate(dream, "school");
      board.sync(dream.snapshot);
      expect(document.querySelectorAll("#stage .actor-locked--prison")).toHaveLength(0);
      expect(document.querySelectorAll("#stage .actor-lock-overlay--prison")).toHaveLength(0);
      const challenge = card(abilityActorId("challenge"));
      expect(challenge.classList.contains("actor-spotlight--playground")).toBe(true);
      expect(document.querySelectorAll("#stage .actor-dim--playground")).toHaveLength(5);
      expect(card(powerCardId("dad")).classList.contains("actor-dim--playground")).toBe(false);

      activate(dream, "hospital");
      board.sync(dream.snapshot);
      expect(
        document.querySelectorAll(
          ".actor-spotlight--playground, .actor-dim--playground, .actor-spotlight-tag, .actor-spotlight-ring",
        ),
      ).toHaveLength(0);
      let acts = actsElement();
      expect(acts.dataset.apHud).toBe("hospital");
      expect(acts.querySelectorAll(".ap-pip--hospital-locked")).toHaveLength(2);
      expect(acts.querySelectorAll(".ap-pip--hollow")).toHaveLength(2);

      activate(dream, "home");
      board.sync(dream.snapshot);
      acts = actsElement();
      expect(acts.dataset.apHud).toBeUndefined();
      expect(acts.dataset.restriction).toBeUndefined();
      expect(acts.hasAttribute("title")).toBe(false);
      expect(
        acts.querySelectorAll(".ap-pip--hospital-locked, .ap-pip--hollow, .ap-pip--flatlined"),
      ).toHaveLength(0);
      expect(acts.querySelectorAll(".ap-pip")).toHaveLength(0);
      expect(acts.querySelector("b")?.textContent).toBe("3");
      expectBoardDefaultHud(acts, 3);

      // Mapping survives every location switch; actor cards keep their own state.
      expect(card(abilityActorId("run")).dataset.actorKey).toBe("run");
      expect(card(powerCardId("dad")).dataset.actorKey).toBe("dad");
      expect(card(abilityActorId("run")).dataset.actor).toBe("ability");
    });

    it("strips decorations on reset/destroy and re-applies cleanly after a real reset", () => {
      const { board, dream, ctx } = mountRestrictions("grave");
      expect(document.querySelectorAll("#stage .actor-lock-badge")).toHaveLength(2);

      // A manual onReset (what Board.resetView fires) removes all our artifacts + HUD.
      const boardHudBeforeReset = actsElement().innerHTML;
      restrictionsLayer.onReset?.(ctx);
      expect(
        document.querySelectorAll(
          ".actor-lock-badge, .actor-lock-overlay, .actor-locked--grave, .actor-spotlight--playground, .actor-dim--playground, .ap-pip",
        ),
      ).toHaveLength(0);
      expect(actsElement().dataset.apHud).toBeUndefined();
      expect(actsElement().hasAttribute("title")).toBe(false);
      expect(actsElement().innerHTML).toBe(boardHudBeforeReset);
      expect(card(abilityActorId("run")).hasAttribute("data-actor-key")).toBe(false);

      // A real reset rebuilds the stage; the next sync re-applies exactly once.
      board.resetView();
      board.sync(dream.snapshot);
      expect(document.querySelectorAll("#stage .actor-lock-badge")).toHaveLength(2);
      expect(document.querySelectorAll("#stage .actor-lock-overlay--grave")).toHaveLength(2);
      expect(card(abilityActorId("run")).dataset.actorKey).toBe("run");

      // Destroy removes our HUD + dressing but restores Board's plain action counter.
      const boardHudBeforeDestroy = actsElement().innerHTML;
      restrictionsLayer.destroy?.();
      expect(
        document.querySelectorAll(
          ".actor-lock-badge, .actor-lock-overlay, .actor-locked--grave, .ap-pip",
        ),
      ).toHaveLength(0);
      const acts = actsElement();
      expect(acts.dataset.apHud).toBeUndefined();
      expect(acts.dataset.restriction).toBeUndefined();
      expect(acts.hasAttribute("title")).toBe(false);
      expect(acts.textContent).toContain("Actions left");
      expect(acts.querySelector("b")?.textContent).toBe("3");
      expect(acts.innerHTML).toBe(boardHudBeforeDestroy);
    });
  });

  describe("computed cascade against the real base stylesheet", () => {
    it("applies the grave filter and playground dim, while Board selection dim still wins", () => {
      const style = document.createElement("style");
      style.textContent = `${BASE_CSS}\n${CSS}`;
      document.head.appendChild(style);
      try {
        const { board, dream } = mountRestrictions("grave");
        const run = card(abilityActorId("run"));
        const help = card(abilityActorId("help"));
        expect(getComputedStyle(run).filter).toContain("grayscale(0.75)");
        expect(getComputedStyle(run).filter).toContain("brightness(0.7)");
        expect(getComputedStyle(help).filter).not.toContain("grayscale");
        expect(getComputedStyle(run.querySelector<HTMLElement>(".actor-lock-badge")!).position).toBe(
          "absolute",
        );

        // During a Board target pick the locked card must dim like every other
        // non-candidate: our higher-specificity grave filter steps aside for `.dim`.
        board.selectionIds = new Set(["bmem:0"]);
        board.sync(dream.snapshot);
        expect(run.classList.contains("dim")).toBe(true);
        expect(getComputedStyle(run).filter).not.toContain("grayscale");
        expect(getComputedStyle(run).filter).toBe(getComputedStyle(help).filter);
        expect(getComputedStyle(run).opacity).toBe(getComputedStyle(help).opacity);
        board.selectionIds = null;

        activate(dream, "school");
        board.sync(dream.snapshot);
        const fight = card(abilityActorId("fight"));
        expect(fight.classList.contains("actor-dim--playground")).toBe(true);
        expect(getComputedStyle(fight).opacity).toBe("0.62");
        expect(getComputedStyle(help).opacity).toBe("0.62");
        const ring = card(abilityActorId("challenge")).querySelector<HTMLElement>(
          ".actor-spotlight-ring",
        )!;
        expect(getComputedStyle(ring).borderTopColor).toBe("rgba(255, 226, 162, 0.95)");
        expect(getComputedStyle(ring).pointerEvents).toBe("none");

        // ...and the playground dim also steps aside for a Board target pick.
        board.selectionIds = new Set(["bmem:0"]);
        board.sync(dream.snapshot);
        expect(fight.classList.contains("dim")).toBe(true);
        expect(getComputedStyle(fight).opacity).toBe(getComputedStyle(help).opacity);
        board.selectionIds = null;

        activate(dream, "prison");
        board.sync(dream.snapshot);
        const overlay = card(abilityActorId("help")).querySelector<HTMLElement>(
          ".actor-lock-overlay--prison",
        )!;
        expect(getComputedStyle(overlay).pointerEvents).toBe("none");
        expect(getComputedStyle(overlay).backgroundImage).toContain(
          "repeating-linear-gradient(90deg, rgba(15, 23, 42, 0.55) 0 3px, transparent 3px 16px)",
        );
        expect(getComputedStyle(card(abilityActorId("help"))).cursor).toBe("pointer");

        activate(dream, "hospital");
        board.sync(dream.snapshot);
        const hollow = document.querySelector<HTMLElement>(".ap-pip--hollow")!;
        expect(getComputedStyle(hollow).width).toBe("11px");
        expect(getComputedStyle(actsElement().querySelector<HTMLElement>(".ap-pips")!).pointerEvents).toBe(
          "auto",
        );
        expect(getComputedStyle(actsElement()).pointerEvents).toBe("none");
      } finally {
        style.remove();
      }
    });
  });
});

describe("spec-restrictions.css contract", () => {
  it("uses painted Starry Night colors and no external asset URLs", () => {
    expect(CSS).not.toMatch(/#000(?:000)?\b/i);
    expect(CSS).not.toMatch(/rgba?\(\s*0\s*,\s*0\s*,\s*0/);
    expect(CSS).not.toMatch(/:\s*black\b/i);
    expect(CSS).not.toMatch(/https?:\/\//i);
    expect(CSS).not.toMatch(/\bblack\b/i);
  });

  it("carries the required diegetic treatments, reduced-motion gates and pointer safety", () => {
    // Hospital pips: per-pip classes, hollow pulse pseudo, ECG flatline pseudo.
    expect(CSS).toContain(".ap-pip--hospital-locked");
    expect(CSS).toContain(".ap-pip--hollow::before");
    expect(CSS).toContain(".ap-pip--flatlined::after");
    expect(CSS).toContain("clip-path: polygon(");
    expect(CSS).toContain("animation: ap-pip-hollow-pulse");
    // Grave: grayscale/brightness filter, stone border + root paths, badge.
    expect(CSS).toContain("filter: grayscale(0.75) brightness(0.7)");
    expect(CSS).toContain(".actor-lock-overlay--grave");
    expect(CSS).toContain(".actor-lock-roots path");
    expect(CSS).toContain(".actor-lock-badge");
    // Prison: exact faint iron-bar repeating gradient, pointer-events: none.
    expect(CSS.replace(/\s+/g, " ")).toContain(
      "repeating-linear-gradient( 90deg, rgba(15, 23, 42, 0.55) 0 3px, transparent 3px 16px )",
    );
    expect(CSS).toContain(".actor-lock-overlay--prison");
    expect(CSS).toContain("pointer-events: none");
    // School: dim opacity and pulsing chalk-gold ring.
    expect(CSS).toContain(".actor-dim--playground");
    expect(CSS).toContain("opacity: 0.62");
    expect(CSS).toContain(".actor-spotlight--playground .actor-spotlight-ring");
    expect(CSS).toContain("@keyframes playground-chalk-pulse");
    expect(CSS).toContain("animation: playground-chalk-pulse");
    // Motion pulses only run when the player has not requested reduced motion.
    expect(CSS).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(CSS).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
