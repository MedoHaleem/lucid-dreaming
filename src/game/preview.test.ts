import { describe, expect, it } from "vitest";
import { DEFAULT_RANKS, createHarness, setActiveLocation } from "../test/helpers";
import { Dream } from "./dream";
import { HeadlessHost } from "./headless-host";
import { createRandom } from "./random";
import {
  computeEndTurnPreview,
  simulateMemoryDelta,
  targetingModeFromSelection,
  type TargetPreviewMode,
} from "./preview";
import { enemyCardId, FEAR_CARD_ID, powerCardId } from "./types";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

describe("computeEndTurnPreview", () => {
  it("orders dark resolvers by value descending with scene order breaking ties and excludes fear", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const dmem = "dmem:0";
    const boss = enemyCardId("boss");
    const bully = enemyCardId("bully");
    const ex = enemyCardId("ex");
    zones.card(dmem).v = 4;
    zones.card(boss).v = 4;
    zones.card(bully).v = 3;
    zones.card(ex).v = 5;
    const scene = [
      dmem,
      boss,
      bully,
      ex,
      "bmem:0",
      powerCardId("dad"),
      FEAR_CARD_ID,
    ];
    for (const id of scene) zones.addToScene(id);

    const preview = computeEndTurnPreview(dream.snapshot);

    expect(preview.executionOrder).toEqual([
      { uid: ex, step: 1 },
      { uid: dmem, step: 2 },
      { uid: boss, step: 3 },
      { uid: bully, step: 4 },
    ]);
    // Fear is aligned "fear", never dark, so it never joins the dark loop.
    expect(preview.executionOrder.some((entry) => entry.uid === FEAR_CARD_ID)).toBe(false);
    expect(preview.fearInScene).toBe(true);
    expect(preview.fearUid).toBe(FEAR_CARD_ID);
    // Preview sorted a copy only: the scene order is untouched.
    expect(zones.sceneIdsInOrder).toEqual(scene);
  });

  it("ignores non-acting dark-aligned cards and reports no resolvers for an empty scene", () => {
    const { dream } = createHarness();
    const empty = computeEndTurnPreview(dream.snapshot);
    expect(empty).toEqual({
      heavenActive: false,
      pushesBlocked: false,
      fearInScene: false,
      fearUid: null,
      executionOrder: [],
      threatArcs: [],
      terrorThreats: [],
      locTransition: "NONE",
      locTransitionUncertain: false,
      locationRound: 0,
      heldByToyStoreUid: null,
      heldByToyStoreProjected: false,
      fallingBanishUid: null,
      afterDarkEffect: null,
      locationId: null,
    });

    // A dark-toned location sitting in the scene is dark-aligned but never acts.
    const darkLoc = "loc:prison";
    dream.zones.card(darkLoc).tone = "d";
    dream.zones.addToScene(darkLoc);
    expect(computeEndTurnPreview(dream.snapshot).executionOrder).toEqual([]);
  });

  it("detects the fear in the scene by id or kind", () => {
    const { dream } = createHarness();
    expect(computeEndTurnPreview(dream.snapshot).fearInScene).toBe(false);
    dream.zones.addToScene(FEAR_CARD_ID);
    const preview = computeEndTurnPreview(dream.snapshot);
    expect(preview.fearInScene).toBe(true);
    expect(preview.fearUid).toBe(FEAR_CARD_ID);
  });

  it("emits corrupt arcs from only the highest-value dmem and every enemy × ally shove arc, all probabilistic", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const dm1 = "dmem:0";
    const dm2 = "dmem:1";
    const bm1 = "bmem:0";
    const bm2 = "bmem:1";
    const e1 = enemyCardId("boss");
    const e2 = enemyCardId("ex");
    const a1 = powerCardId("dad");
    const scene = [dm1, bm1, dm2, bm2, e1, a1, e2];
    for (const id of scene) zones.addToScene(id);
    // The dmem values are below the enemies': arcs still show for the current board.
    zones.card(dm1).v = 1;
    zones.card(dm2).v = 2;

    const preview = computeEndTurnPreview(dream.snapshot);
    const corrupt = preview.threatArcs.filter((arc) => arc.kind === "corrupt-risk");
    const shove = preview.threatArcs.filter((arc) => arc.kind === "shove-risk");

    expect(corrupt).toEqual([
      { fromUid: dm2, toUid: bm1, kind: "corrupt-risk", probabilistic: true },
      { fromUid: dm2, toUid: bm2, kind: "corrupt-risk", probabilistic: true },
    ]);
    expect(shove).toEqual([
      { fromUid: e1, toUid: a1, kind: "shove-risk", probabilistic: true },
      { fromUid: e2, toUid: a1, kind: "shove-risk", probabilistic: true },
    ]);
    expect(preview.threatArcs).toEqual([...corrupt, ...shove]);
    expect(preview.threatArcs.every((arc) => arc.probabilistic)).toBe(true);
    // Arcs do not depend on the execution order: dmem are last but still appear.
    expect(preview.executionOrder.map((entry) => entry.uid)).toEqual([e2, e1, dm2, dm1]);
  });

  it("Heaven suppresses both dark resolvers and threat arcs", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const heaven = setActiveLocation(dream, "heaven");
    for (const id of ["dmem:0", "bmem:0", enemyCardId("boss"), powerCardId("dad")]) {
      zones.addToScene(id);
    }

    const preview = computeEndTurnPreview(dream.snapshot);

    expect(preview.heavenActive).toBe(true);
    expect(preview.executionOrder).toEqual([]);
    expect(preview.threatArcs).toEqual([]);
    expect(preview.locationId).toBe(heaven);
    expect(preview.locationRound).toBe(0);
    expect(preview.locTransition).toBe("STAY_ROUND_2");
  });

  it("mirrors the afterScene location transition rules", () => {
    const { dream } = createHarness();
    const { zones } = dream;

    expect(computeEndTurnPreview(dream.snapshot)).toMatchObject({
      locTransition: "NONE",
      locationRound: 0,
      locationId: null,
    });

    const home = setActiveLocation(dream, "home");
    zones.card(home).rounds = 0;
    let preview = computeEndTurnPreview(dream.snapshot);
    expect(preview).toMatchObject({
      locTransition: "STAY_ROUND_2",
      locationRound: 0,
      locationId: home,
      heldByToyStoreUid: null,
    });

    zones.card(home).rounds = 1;
    expect(computeEndTurnPreview(dream.snapshot).locTransition).toBe("STAY_ROUND_2");

    zones.card(home).rounds = 2;
    preview = computeEndTurnPreview(dream.snapshot);
    expect(preview).toMatchObject({
      locTransition: "DRIFT_TO_MEMORY",
      locationRound: 2,
      locationId: home,
    });

    // finalScene also pushes the location into memory even in round one.
    zones.card(home).rounds = 1;
    while (zones.visionCount() > 0) zones.takeFromVisions();
    expect(zones.finalScene).toBe(true);
    expect(computeEndTurnPreview(dream.snapshot).locTransition).toBe("DRIFT_TO_MEMORY");

    // A fear caught in the scene pushes the location into memory too.
    const feared = createHarness();
    const fearedHome = setActiveLocation(feared.dream, "home");
    feared.dream.zones.card(fearedHome).rounds = 1;
    feared.dream.zones.addToScene(FEAR_CARD_ID);
    expect(computeEndTurnPreview(feared.dream.snapshot)).toMatchObject({
      locTransition: "DRIFT_TO_MEMORY",
      locationRound: 1,
      fearInScene: true,
    });
  });

  it("Toy Store holds the highest bright scene card in round one only, with ties going to scene order", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const store = setActiveLocation(dream, "store");
    zones.card(store).rounds = 1;
    const dad = powerCardId("dad");
    for (const id of ["bmem:0", "bmem:5", dad, enemyCardId("boss")]) zones.addToScene(id);
    // bmem:5 has value 6; dad starts at 5, then we make it tie and exceed.
    let preview = computeEndTurnPreview(dream.snapshot);
    expect(preview).toMatchObject({ locTransition: "STAY_ROUND_2", heldByToyStoreUid: "bmem:5" });

    zones.card(dad).v = 6;
    preview = computeEndTurnPreview(dream.snapshot);
    expect(preview.heldByToyStoreUid).toBe("bmem:5"); // tie: bmem:5 is earlier in the scene

    zones.card(dad).v = 7;
    expect(computeEndTurnPreview(dream.snapshot).heldByToyStoreUid).toBe(dad);

    // Round two ends the store's hold and drifts the location to memory.
    zones.card(store).rounds = 2;
    preview = computeEndTurnPreview(dream.snapshot);
    expect(preview).toMatchObject({ locTransition: "DRIFT_TO_MEMORY", heldByToyStoreUid: null });

    // A caught fear also ends the hold even in round one.
    zones.card(store).rounds = 1;
    zones.addToScene(FEAR_CARD_ID);
    preview = computeEndTurnPreview(dream.snapshot);
    expect(preview).toMatchObject({ locTransition: "DRIFT_TO_MEMORY", heldByToyStoreUid: null });

    // finalScene ends the hold as well.
    const last = createHarness();
    const lastStore = setActiveLocation(last.dream, "store");
    last.dream.zones.card(lastStore).rounds = 1;
    last.dream.zones.addToScene("bmem:0");
    while (last.dream.zones.visionCount() > 0) last.dream.zones.takeFromVisions();
    expect(computeEndTurnPreview(last.dream.snapshot)).toMatchObject({
      locTransition: "DRIFT_TO_MEMORY",
      heldByToyStoreUid: null,
    });

    // A non-store location never holds a card, and a store with only dark cards holds none.
    const other = createHarness();
    setActiveLocation(other.dream, "home");
    other.dream.zones.addToScene("bmem:0");
    expect(computeEndTurnPreview(other.dream.snapshot).heldByToyStoreUid).toBeNull();

    const empty = createHarness();
    const emptyStore = setActiveLocation(empty.dream, "store");
    empty.dream.zones.card(emptyStore).rounds = 1;
    empty.dream.zones.addToScene(enemyCardId("boss"));
    expect(computeEndTurnPreview(empty.dream.snapshot)).toMatchObject({
      locTransition: "STAY_ROUND_2",
      heldByToyStoreUid: null,
      heldByToyStoreProjected: false,
    });
  });

  it("projects a surviving Annoying Neighbor banishing a bright location instead of Stay or Memory", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const store = setActiveLocation(dream, "store");
    zones.card(store).rounds = 1;
    zones.addToScene("bmem:0");
    zones.addToScene(enemyCardId("neighbor"));
    const raw = JSON.stringify(dream.snapshot);

    let preview = computeEndTurnPreview(dream.snapshot);

    expect(preview).toMatchObject({
      locTransition: "BANISHED_BY_NEIGHBOR",
      locationId: store,
      locationRound: 1,
      heldByToyStoreUid: null,
      heldByToyStoreProjected: false,
    });
    expect(preview.executionOrder.map((entry) => entry.uid)).toContain(enemyCardId("neighbor"));
    // The location will be banished, not projected into memory, so Places stays empty.
    const delta = simulateMemoryDelta(dream.snapshot, "embrace", "bmem:0")!;
    expect(delta.contests[2]).toMatchObject({
      brightBefore: 0,
      darkBefore: 0,
      brightAfter: 0,
      darkAfter: 0,
      bonusBefore: 0,
      bonusAfter: 0,
    });
    expect(JSON.stringify(dream.snapshot)).toBe(raw);

    // Any bright active location is at risk, and round two/fear do not turn it into a drift.
    const homeHarness = createHarness();
    const homeZones = homeHarness.dream.zones;
    const home = setActiveLocation(homeHarness.dream, "home");
    homeZones.addToScene(enemyCardId("neighbor"));
    expect(computeEndTurnPreview(homeHarness.dream.snapshot)).toMatchObject({
      locTransition: "BANISHED_BY_NEIGHBOR",
      heldByToyStoreUid: null,
    });
    homeZones.card(home).rounds = 2;
    expect(computeEndTurnPreview(homeHarness.dream.snapshot).locTransition).toBe(
      "BANISHED_BY_NEIGHBOR",
    );
  });

  it("does not banish under Heaven or a dark location", () => {
    const heavenHarness = createHarness();
    const heavenZones = heavenHarness.dream.zones;
    const heaven = setActiveLocation(heavenHarness.dream, "heaven");
    heavenZones.card(heaven).rounds = 0;
    heavenZones.addToScene(enemyCardId("neighbor"));
    heavenZones.addToScene("dmem:0");
    const heavenPreview = computeEndTurnPreview(heavenHarness.dream.snapshot);
    expect(heavenPreview).toMatchObject({
      heavenActive: true,
      locTransition: "STAY_ROUND_2",
      heldByToyStoreUid: null,
      heldByToyStoreProjected: false,
    });
    expect(heavenPreview.executionOrder).toEqual([]);

    const darkHarness = createHarness();
    const darkZones = darkHarness.dream.zones;
    const prison = setActiveLocation(darkHarness.dream, "prison");
    darkZones.card(prison).rounds = 0;
    darkZones.addToScene(enemyCardId("neighbor"));
    const darkPreview = computeEndTurnPreview(darkHarness.dream.snapshot);
    expect(darkPreview).toMatchObject({
      heavenActive: false,
      locTransition: "STAY_ROUND_2",
      heldByToyStoreUid: null,
    });
    expect(darkPreview.executionOrder.map((entry) => entry.uid)).toContain(
      enemyCardId("neighbor"),
    );
  });

  it("flags the Toy Store hold as projected only when dark cards can act before the store", () => {
    const quiet = createHarness();
    const quietZones = quiet.dream.zones;
    const quietStore = setActiveLocation(quiet.dream, "store");
    quietZones.card(quietStore).rounds = 1;
    quietZones.addToScene("bmem:0");
    expect(computeEndTurnPreview(quiet.dream.snapshot)).toMatchObject({
      locTransition: "STAY_ROUND_2",
      heldByToyStoreUid: "bmem:0",
      heldByToyStoreProjected: false,
      executionOrder: [],
    });

    // A dark memory will resolve before STORE.afterDark, so the pin is only a projection.
    quietZones.addToScene("dmem:0");
    let preview = computeEndTurnPreview(quiet.dream.snapshot);
    expect(preview.executionOrder.length).toBeGreaterThan(0);
    expect(preview).toMatchObject({
      heldByToyStoreUid: "bmem:0",
      heldByToyStoreProjected: true,
    });

    // An enemy also makes the hold projected (it can shove or otherwise remove the candidate).
    const threatened = createHarness();
    const threatenedZones = threatened.dream.zones;
    const threatenedStore = setActiveLocation(threatened.dream, "store");
    threatenedZones.card(threatenedStore).rounds = 1;
    threatenedZones.addToScene("bmem:0");
    threatenedZones.addToScene(enemyCardId("boss"));
    preview = computeEndTurnPreview(threatened.dream.snapshot);
    expect(preview).toMatchObject({
      heldByToyStoreUid: "bmem:0",
      heldByToyStoreProjected: true,
    });

    // No projected hold when there is no hold at all.
    quietZones.card(quietStore).rounds = 2;
    expect(computeEndTurnPreview(quiet.dream.snapshot)).toMatchObject({
      locTransition: "DRIFT_TO_MEMORY",
      heldByToyStoreUid: null,
      heldByToyStoreProjected: false,
    });
  });

  it("is pure on a deep-frozen snapshot and returns fresh objects each call", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const store = setActiveLocation(dream, "store");
    zones.card(store).rounds = 1;
    zones.moveToMemory("bmem:1");
    for (const id of ["dmem:0", "bmem:0", enemyCardId("boss"), powerCardId("dad"), FEAR_CARD_ID]) {
      zones.addToScene(id);
    }
    const raw = JSON.stringify(dream.snapshot);
    const frozen = deepFreeze(dream.snapshot);

    const preview = computeEndTurnPreview(frozen);
    expect(preview.executionOrder.length).toBeGreaterThan(0);
    expect(preview.threatArcs.length).toBeGreaterThan(0);
    expect(JSON.stringify(frozen)).toBe(raw);
    expect(JSON.stringify(zones.snapshot())).toBe(JSON.stringify(JSON.parse(raw).zones));

    const again = computeEndTurnPreview(frozen);
    expect(again).not.toBe(preview);
    expect(again.executionOrder).not.toBe(preview.executionOrder);
    expect(again.threatArcs).not.toBe(preview.threatArcs);
    expect(again.executionOrder[0]).not.toBe(preview.executionOrder[0]);
    expect(again.threatArcs[0]).not.toBe(preview.threatArcs[0]);

    // Mutating returned data must not leak into later calls.
    preview.executionOrder[0]!.step = 999;
    preview.threatArcs.length = 0;
    const third = computeEndTurnPreview(frozen);
    expect(third.executionOrder[0]!.step).toBe(1);
    expect(third.threatArcs.length).toBeGreaterThan(0);
  });

  it("excludes anchored targets and sub-6 Debt Collector from threatArcs, and surfaces Falling Forever and afterDark location effects", () => {
    let dream!: Dream;
    const host = new HeadlessHost(() => dream.snapshot, (request) => {
      throw new Error(`Unexpected choice: ${request.title}`);
    });
    dream = new Dream({
      ranks: DEFAULT_RANKS,
      host,
      rng: createRandom(42),
      expansion: { poolMode: "deep-rem", depth: 4, bossId: "void", fullMemories: false },
    });
    const { zones } = dream;
    const bright = "bmem:4";
    const dark = "dmem:3";
    const ally = powerCardId("dad");
    const collector = enemyCardId("collector");
    zones.card(bright).v = 8;
    zones.addToScene(bright);
    zones.addToScene(dark);
    zones.addToScene(ally);
    zones.card(collector).v = 4;
    zones.addToScene(collector);
    zones.card(bright).altered.anchored = true;
    zones.card(ally).altered.anchored = true;

    let preview = computeEndTurnPreview(dream.snapshot);
    expect(preview.threatArcs).toEqual([]);

    zones.card(bright).altered.anchored = false;
    zones.card(ally).altered.anchored = false;
    preview = computeEndTurnPreview(dream.snapshot);
    expect(preview.threatArcs.filter((arc) => arc.kind === "shove-risk")).toEqual([]);
    expect(preview.threatArcs.filter((arc) => arc.kind === "corrupt-risk")).toHaveLength(1);

    zones.card(collector).v = 6;
    preview = computeEndTurnPreview(dream.snapshot);
    expect(preview.threatArcs.filter((arc) => arc.kind === "shove-risk")).toHaveLength(1);

    const falling = "terror:falling";
    zones.addToScene(falling);
    setActiveLocation(dream, "subway");
    preview = computeEndTurnPreview(dream.snapshot);
    // The dark memory and the Collector act first, so the target is still open.
    expect(preview.fallingBanishUid).toBeNull();
    expect(preview.terrorThreats).toEqual([
      { uid: falling, kind: "falling-banish", targetUids: [bright, ally], probabilistic: true },
    ]);
    expect(preview.afterDarkEffect).toBe("subway");

    // A bright place the Annoying Neighbor banishes first never gets to its step.
    zones.moveActiveLocationTo("banished");
    setActiveLocation(dream, "rooftop");
    expect(computeEndTurnPreview(dream.snapshot).afterDarkEffect).toBe("rooftop");
    zones.addToScene(enemyCardId("neighbor"));
    preview = computeEndTurnPreview(dream.snapshot);
    expect(preview.locTransition).toBe("BANISHED_BY_NEIGHBOR");
    expect(preview.afterDarkEffect).toBeNull();

    dream.state.locationTextBlanked = true;
    preview = computeEndTurnPreview(dream.snapshot);
    expect(preview.afterDarkEffect).toBeNull();
    expect(preview.heldByToyStoreUid).toBeNull();
  });
});

/** Memory 2 allies / 3 enemies, scene 2 allies, a home that stays in round 0. */
function setupAlliesBoard() {
  const harness = createHarness();
  const { zones } = harness.dream;
  for (const id of [
    powerCardId("dad"),
    powerCardId("mom"),
    enemyCardId("boss"),
    enemyCardId("ex"),
    enemyCardId("bully"),
  ]) {
    zones.moveToMemory(id);
  }
  zones.addToScene(powerCardId("bff"));
  zones.addToScene(powerCardId("mate"));
  setActiveLocation(harness.dream, "home");
  return harness;
}

describe("simulateMemoryDelta", () => {
  it("returns null for cards that are not known scene cards", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    zones.moveToMemory("bmem:0");
    const home = setActiveLocation(dream, "home");
    zones.addToScene(powerCardId("dad"));
    const snapshot = dream.snapshot;

    expect(simulateMemoryDelta(snapshot, "embrace", "no:such-card")).toBeNull();
    expect(simulateMemoryDelta(snapshot, "embrace", "bmem:0")).toBeNull();
    expect(simulateMemoryDelta(snapshot, "embrace", home)).toBeNull();
    expect(simulateMemoryDelta(snapshot, "collapse", home)).toBeNull();
    expect(simulateMemoryDelta(snapshot, "recruit", "bmem:5")).toBeNull();
  });

  it("recruiting with full ally slots accounts for the replaced ally waking at value 0", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    zones.addToScene(powerCardId("dad")); // value 5 -> wakes at 3
    zones.recruitAllyFromScene(powerCardId("dad"), null);
    zones.addToScene(powerCardId("angel")); // value 3 -> wakes at 2
    const delta = simulateMemoryDelta(dream.snapshot, "recruit", powerCardId("angel"))!;

    // Keep Dad: 3 (slot) + 3 (Angel goes to memory) = 6.
    // Recruit Angel: Dad is replaced at 0 + Angel wakes at 2 = 2.
    expect(delta.baseBrightDelta).toBe(-4);
    expect(delta.brightDelta).toBe(-4);
    expect(delta.contests[0]).toMatchObject({
      brightBefore: 2,
      brightAfter: 2,
      changed: false,
    });
  });

  it("recruiting an ally keeps its ally body in the Allies Contest and removes only its value", () => {
    const harness = setupAlliesBoard();
    const snapshot = harness.dream.snapshot;
    const raw = JSON.stringify(snapshot);

    const delta = simulateMemoryDelta(snapshot, "recruit", powerCardId("bff"))!;

    expect(delta).not.toBeNull();
    expect(delta.mode).toBe("recruit");
    expect(delta.targetUid).toBe(powerCardId("bff"));
    expect(delta.conditional).toBe(true);
    expect(delta.contests.map((contest) => contest.id)).toEqual([
      "companions",
      "memories",
      "places",
    ]);

    const companions = delta.contests[0]!;
    expect(companions).toEqual({
      id: "companions",
      label: "Allies Contest",
      brightBefore: 4,
      darkBefore: 3,
      brightAfter: 4,
      darkAfter: 3,
      bonusBefore: 5,
      bonusAfter: 5,
      changed: false,
      text: "Allies Contest: +5 → +5",
    });
    expect(delta.warnings).toEqual([]);
    expect(delta.gains).toEqual([]);

    const memories = delta.contests[1]!;
    expect(memories).toMatchObject({
      id: "memories",
      label: "Memories Contest",
      brightBefore: 0,
      darkBefore: 0,
      brightAfter: 0,
      darkAfter: 0,
      bonusBefore: 0,
      bonusAfter: 0,
      changed: false,
      text: "Memories Contest: 0 → 0",
    });
    const places = delta.contests[2]!;
    expect(places).toMatchObject({
      id: "places",
      label: "Places Contest",
      brightBefore: 0,
      darkBefore: 0,
      brightAfter: 0,
      darkAfter: 0,
      bonusBefore: 0,
      bonusAfter: 0,
      changed: false,
      text: "Places Contest: 0 → 0",
    });

    // Bright values 5+5+3+4 = 17 plus the +5 bonus -> 22; recruiting BFF
    // wakes it into memory at half printed value (ceil(3/2) = 2), so the
    // projected bright total drops by 1.
    // Dark values 4+5+3 = 12 with no bonus; unchanged by recruiting.
    expect(delta.baseBrightDelta).toBe(-1);
    expect(delta.baseDarkDelta).toBe(0);
    expect(delta.brightDelta).toBe(-1);
    expect(delta.darkDelta).toBe(0);

    // The snapshot was not mutated and a repeat call gives equal fresh objects.
    expect(JSON.stringify(snapshot)).toBe(raw);
    const again = simulateMemoryDelta(snapshot, "recruit", powerCardId("bff"))!;
    expect(again).toEqual(delta);
    expect(again).not.toBe(delta);
    expect(again.contests).not.toBe(delta.contests);
    expect(again.contests[0]).not.toBe(delta.contests[0]);
    expect(again.warnings).not.toBe(delta.warnings);
  });

  it("does not mark the Allies Contest changed when recruiting keeps the ally count", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    for (const id of [
      powerCardId("dad"),
      powerCardId("mom"),
      powerCardId("bff"),
      powerCardId("mate"),
      powerCardId("toy"),
    ]) {
      zones.moveToMemory(id);
    }
    zones.moveToMemory(enemyCardId("boss"));
    zones.addToScene(powerCardId("angel"));
    const delta = simulateMemoryDelta(dream.snapshot, "recruit", powerCardId("angel"))!;

    expect(delta.contests[0]).toMatchObject({
      brightBefore: 6,
      darkBefore: 1,
      brightAfter: 6,
      darkAfter: 1,
      bonusBefore: 5,
      bonusAfter: 5,
      changed: false,
    });
    expect(delta.warnings).toEqual([]);
    expect(delta.gains).toEqual([]);
    // Angel (value 3) wakes at half printed value (ceil(3/2) = 2): only 1 point is lost.
    expect(delta.baseBrightDelta).toBe(-1);
    expect(delta.baseDarkDelta).toBe(0);
    expect(delta.brightDelta).toBe(-1);
    expect(delta.darkDelta).toBe(0);
  });

  it("embrace previews the immediate bright gain and Memories contest for a value-6 memory", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    // Target: bmem:5 = value 6. Other scene cards and a drifting location would
    // join an end-of-turn projection, but Embrace is immediate and ignores them.
    zones.addToScene("bmem:5");
    zones.addToScene("bmem:4");
    zones.addToScene("dmem:2");
    const home = setActiveLocation(dream, "home");
    zones.card(home).rounds = 2;
    const snapshot = dream.snapshot;
    const raw = JSON.stringify(snapshot);

    const delta = simulateMemoryDelta(snapshot, "embrace", "bmem:5")!;

    expect(delta.mode).toBe("embrace");
    expect(delta.targetUid).toBe("bmem:5");
    expect(delta.conditional).toBe(false);
    // +6 value and +5 for winning the Memories Contest.
    expect(delta.baseBrightDelta).toBe(6);
    expect(delta.baseDarkDelta).toBe(0);
    expect(delta.brightDelta).toBe(11);
    expect(delta.darkDelta).toBe(0);

    const memories = delta.contests[1]!;
    expect(memories).toEqual({
      id: "memories",
      label: "Memories Contest",
      brightBefore: 0,
      darkBefore: 0,
      brightAfter: 1,
      darkAfter: 0,
      bonusBefore: 0,
      bonusAfter: 5,
      changed: true,
      text: "Memories Contest: 0 → +5",
    });
    expect(delta.gains).toEqual([memories]);
    expect(delta.warnings).toEqual([]);

    // The baseline is current memory, not end-of-turn memory: the extra scene
    // cards and the drifting bright Home above are not counted.
    expect(delta.contests[0]).toMatchObject({
      id: "companions",
      brightBefore: 0,
      darkBefore: 0,
      brightAfter: 0,
      darkAfter: 0,
      bonusBefore: 0,
      bonusAfter: 0,
      changed: false,
      text: "Allies Contest: 0 → 0",
    });
    expect(delta.contests[2]).toMatchObject({
      id: "places",
      brightBefore: 0,
      darkBefore: 0,
      brightAfter: 0,
      darkAfter: 0,
      bonusBefore: 0,
      bonusAfter: 0,
      changed: false,
      text: "Places Contest: 0 → 0",
    });

    // The snapshot is untouched and every call returns fresh objects.
    expect(JSON.stringify(snapshot)).toBe(raw);
    const again = simulateMemoryDelta(snapshot, "embrace", "bmem:5")!;
    expect(again).toEqual(delta);
    expect(again).not.toBe(delta);
    expect(again.contests).not.toBe(delta.contests);
    expect(again.contests[1]).not.toBe(delta.contests[1]);
    expect(again.gains).not.toBe(delta.gains);
  });

  it("embrace previews a dark target as a dark gain including its Memories contest bonus", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    zones.addToScene("dmem:2"); // value 3
    zones.addToScene("bmem:5"); // other scene cards are outside the baseline
    const snapshot = dream.snapshot;
    const raw = JSON.stringify(snapshot);

    const delta = simulateMemoryDelta(snapshot, "embrace", "dmem:2")!;

    expect(delta.baseBrightDelta).toBe(0);
    expect(delta.baseDarkDelta).toBe(1);
    expect(delta.brightDelta).toBe(0);
    // Base Embrace halves the value 3 dark memory to 1, plus +5 for the dark side winning the Memories Contest.
    expect(delta.darkDelta).toBe(6);

    const memories = delta.contests[1]!;
    expect(memories).toEqual({
      id: "memories",
      label: "Memories Contest",
      brightBefore: 0,
      darkBefore: 0,
      brightAfter: 0,
      darkAfter: 1,
      bonusBefore: 0,
      bonusAfter: -5,
      changed: true,
      text: "Memories Contest: 0 → -5",
    });
    expect(delta.warnings).toEqual([memories]);
    expect(delta.gains).toEqual([]);
    expect(JSON.stringify(snapshot)).toBe(raw);
  });

  it("embrace with existing memory separates value-only base deltas from contest swings", () => {
    // Existing dark memory: its -5 Memories bonus is erased by adding a bright
    // memory, so the total dark delta moves although the base dark delta is 0.
    const darkHarness = createHarness();
    darkHarness.dream.zones.moveToMemory("dmem:0"); // value 1
    darkHarness.dream.zones.addToScene("bmem:5"); // value 6
    const darkDelta = simulateMemoryDelta(darkHarness.dream.snapshot, "embrace", "bmem:5")!;

    expect(darkDelta.baseBrightDelta).toBe(6);
    expect(darkDelta.baseDarkDelta).toBe(0);
    expect(darkDelta.brightDelta).toBe(6);
    expect(darkDelta.darkDelta).toBe(-5);
    const memoriesAfterDark = darkDelta.contests[1]!;
    expect(memoriesAfterDark).toEqual({
      id: "memories",
      label: "Memories Contest",
      brightBefore: 0,
      darkBefore: 1,
      brightAfter: 1,
      darkAfter: 1,
      bonusBefore: -5,
      bonusAfter: 0,
      changed: true,
      text: "Memories Contest: -5 → 0",
    });
    expect(darkDelta.gains).toEqual([memoriesAfterDark]);
    expect(darkDelta.warnings).toEqual([]);

    // Existing bright memory and ally: the Memories and Allies bonuses are
    // already won and unchanged, so the bright total moves only by the +6 value.
    const brightHarness = createHarness();
    brightHarness.dream.zones.moveToMemory("bmem:0"); // value 1
    brightHarness.dream.zones.moveToMemory(powerCardId("dad")); // value 5
    brightHarness.dream.zones.addToScene("bmem:5"); // value 6
    const brightDelta = simulateMemoryDelta(brightHarness.dream.snapshot, "embrace", "bmem:5")!;

    expect(brightDelta.baseBrightDelta).toBe(6);
    expect(brightDelta.baseDarkDelta).toBe(0);
    expect(brightDelta.brightDelta).toBe(6);
    expect(brightDelta.darkDelta).toBe(0);
    expect(brightDelta.contests[0]).toMatchObject({
      id: "companions",
      brightBefore: 1,
      darkBefore: 0,
      brightAfter: 1,
      darkAfter: 0,
      bonusBefore: 5,
      bonusAfter: 5,
      changed: false,
    });
    const memoriesAfterBright = brightDelta.contests[1]!;
    expect(memoriesAfterBright).toMatchObject({
      id: "memories",
      brightBefore: 1,
      darkBefore: 0,
      brightAfter: 2,
      darkAfter: 0,
      bonusBefore: 5,
      bonusAfter: 5,
      changed: false,
      text: "Memories Contest: +5 → +5",
    });
    expect(brightDelta.gains).toEqual([]);
    expect(brightDelta.warnings).toEqual([]);
    expect(brightDelta.contests[2]).toMatchObject({
      id: "places",
      brightBefore: 0,
      darkBefore: 0,
      brightAfter: 0,
      darkAfter: 0,
      bonusBefore: 0,
      bonusAfter: 0,
      changed: false,
    });
  });

  it("makePeace zeroes a dark memory's value without changing counts or bonuses", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    zones.addToScene("dmem:0"); // dark[0] = 1
    zones.card("dmem:0").v = 7;

    const delta = simulateMemoryDelta(dream.snapshot, "makePeace", "dmem:0")!;

    expect(delta.conditional).toBe(false);
    const memories = delta.contests[1]!;
    expect(memories).toMatchObject({
      brightBefore: 0,
      darkBefore: 1,
      brightAfter: 0,
      darkAfter: 1,
      bonusBefore: -5,
      bonusAfter: -5,
      changed: false,
      text: "Memories Contest: -5 → -5",
    });
    expect(delta.warnings).toEqual([]);
    expect(delta.gains).toEqual([]);
    expect(delta.baseBrightDelta).toBe(0);
    expect(delta.baseDarkDelta).toBe(-7);
    expect(delta.brightDelta).toBe(0);
    expect(delta.darkDelta).toBe(-7);
    // Pure: the real card keeps its value.
    expect(dream.snapshot.cards["dmem:0"]!.v).toBe(7);
    expect(zones.card("dmem:0").v).toBe(7);
  });

  it("makePeace zeroes a dark enemy's value too, and does nothing to a bright target", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const boss = enemyCardId("boss");
    zones.addToScene("dmem:0");
    zones.addToScene(boss);
    zones.addToScene("bmem:0");

    const onEnemy = simulateMemoryDelta(dream.snapshot, "makePeace", boss)!;
    expect(onEnemy.baseDarkDelta).toBe(-4);
    expect(onEnemy.baseBrightDelta).toBe(0);
    expect(onEnemy.darkDelta).toBe(-4);
    expect(onEnemy.brightDelta).toBe(0);

    const onBright = simulateMemoryDelta(dream.snapshot, "makePeace", "bmem:0")!;
    expect(onBright.baseDarkDelta).toBe(0);
    expect(onBright.baseBrightDelta).toBe(0);
    expect(onBright.darkDelta).toBe(0);
    expect(onBright.brightDelta).toBe(0);
    expect(onBright.warnings).toEqual([]);
    expect(onBright.gains).toEqual([]);
  });

  it("collapse removes the target and a drifting location, improving companions and losing the Places bonus", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    for (const id of [
      powerCardId("dad"),
      powerCardId("mom"),
      enemyCardId("ex"),
      enemyCardId("bully"),
    ]) {
      zones.moveToMemory(id);
    }
    zones.addToScene(enemyCardId("boss"));
    zones.addToScene("bmem:0");
    const home = setActiveLocation(dream, "home");
    zones.card(home).rounds = 2;
    const snapshot = dream.snapshot;
    const raw = JSON.stringify(snapshot);

    const delta = simulateMemoryDelta(snapshot, "collapse", enemyCardId("boss"))!;

    expect(delta.conditional).toBe(false);
    const companions = delta.contests[0]!;
    expect(companions).toEqual({
      id: "companions",
      label: "Allies Contest",
      brightBefore: 2,
      darkBefore: 3,
      brightAfter: 2,
      darkAfter: 2,
      bonusBefore: -5,
      bonusAfter: 0,
      changed: true,
      text: "Allies Contest: -5 → 0",
    });
    expect(delta.gains).toEqual([companions]);

    const places = delta.contests[2]!;
    expect(places).toEqual({
      id: "places",
      label: "Places Contest",
      brightBefore: 1,
      darkBefore: 0,
      brightAfter: 0,
      darkAfter: 0,
      bonusBefore: 5,
      bonusAfter: 0,
      changed: true,
      text: "Places Contest: +5 → 0",
    });
    expect(delta.warnings).toEqual([places]);
    expect(delta.contests[1]).toMatchObject({
      brightBefore: 1,
      darkBefore: 0,
      brightAfter: 1,
      darkAfter: 0,
      bonusBefore: 5,
      bonusAfter: 5,
      changed: false,
    });

    // Boss (4 dark) and Home (4 bright) leave, and both their +5 bonuses vanish.
    expect(delta.baseBrightDelta).toBe(-4);
    expect(delta.baseDarkDelta).toBe(-4);
    expect(delta.brightDelta).toBe(-9);
    expect(delta.darkDelta).toBe(-9);
    expect(JSON.stringify(snapshot)).toBe(raw);
  });

  it("collapse on a staying location only removes the target and its value", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    zones.moveToMemory(powerCardId("dad"));
    zones.moveToMemory(enemyCardId("ex"));
    zones.addToScene(enemyCardId("boss"));
    setActiveLocation(dream, "home"); // rounds 0 -> STAY_ROUND_2, not projected into memory
    const snapshot = dream.snapshot;

    const delta = simulateMemoryDelta(snapshot, "collapse", enemyCardId("boss"))!;

    expect(delta.gains.map((contest) => contest.id)).toEqual(["companions"]);
    expect(delta.warnings).toEqual([]);
    expect(delta.contests[0]).toMatchObject({
      brightBefore: 1,
      darkBefore: 2,
      brightAfter: 1,
      darkAfter: 1,
      bonusBefore: -5,
      bonusAfter: 0,
      changed: true,
    });
    // The location never entered the projection, so Places stays tied at 0 and is unchanged.
    expect(delta.contests[2]).toMatchObject({
      brightBefore: 0,
      darkBefore: 0,
      brightAfter: 0,
      darkAfter: 0,
      bonusBefore: 0,
      bonusAfter: 0,
      changed: false,
    });
    // Only the Boss value leaves the projection; the erased -5 bonus is the
    // difference between the base dark delta (-4) and the total (-9).
    expect(delta.baseBrightDelta).toBe(0);
    expect(delta.baseDarkDelta).toBe(-4);
    expect(delta.brightDelta).toBe(0);
    expect(delta.darkDelta).toBe(-9);
  });

  it("is pure on a deep-frozen snapshot for every mode and never exposes shared result objects", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const store = setActiveLocation(dream, "store");
    zones.card(store).rounds = 1;
    zones.moveToMemory("bmem:1");
    for (const id of ["dmem:0", "bmem:0", enemyCardId("boss"), powerCardId("dad"), FEAR_CARD_ID]) {
      zones.addToScene(id);
    }
    const raw = JSON.stringify(dream.snapshot);
    const frozen = deepFreeze(dream.snapshot);

    const targets: [TargetPreviewMode, string][] = [
      ["embrace", "bmem:0"],
      ["makePeace", "dmem:0"],
      ["collapse", enemyCardId("boss")],
      ["recruit", powerCardId("dad")],
    ];
    for (const [mode, uid] of targets) {
      expect(simulateMemoryDelta(frozen, mode, uid)).not.toBeNull();
    }
    expect(targetingModeFromSelection(frozen, "Embrace which card?")).toBe("embrace");
    expect(JSON.stringify(frozen)).toBe(raw);
    expect(JSON.stringify(zones.snapshot())).toBe(JSON.stringify(JSON.parse(raw).zones));

    const first = simulateMemoryDelta(frozen, "recruit", powerCardId("dad"))!;
    const second = simulateMemoryDelta(frozen, "recruit", powerCardId("dad"))!;
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    expect(second.contests).not.toBe(first.contests);
    expect(second.contests[0]).not.toBe(first.contests[0]);
    expect(second.warnings).not.toBe(first.warnings);
    expect(second.gains).not.toBe(first.gains);
    first.contests[0]!.brightBefore = 999;
    first.warnings.push(first.contests[0]!);
    expect(simulateMemoryDelta(frozen, "recruit", powerCardId("dad"))!.contests[0]!.brightBefore).not.toBe(999);
  });

  it("accounts for a staying Toy Store hold in recruit, makePeace, and collapse previews", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const store = setActiveLocation(dream, "store");
    zones.card(store).rounds = 1;
    // Mom (v=6) would be held by Toy Store; Dad (v=5) and enemy:boss (v=4) enter memory.
    const mom = powerCardId("mom");
    const dad = powerCardId("dad");
    const boss = enemyCardId("boss");
    zones.card(mom).v = 6;
    zones.card(dad).v = 5;
    zones.addToScene(mom);
    zones.addToScene(dad);
    zones.addToScene(boss);

    // Recruiting Dad wakes him into memory at half printed value (ceil(5/2) = 3)
    // while still counting as an ally body; Mom stays held by Toy Store. The
    // Allies Contest stays tied (1 vs 1), so 2 points leave the projection.
    const recruitDad = simulateMemoryDelta(dream.snapshot, "recruit", dad)!;
    expect(recruitDad.baseBrightDelta).toBe(-2);
    expect(recruitDad.brightDelta).toBe(-2);
    expect(recruitDad.contests[0]).toMatchObject({
      brightBefore: 1,
      darkBefore: 1,
      brightAfter: 1,
      darkAfter: 1,
      bonusBefore: 0,
      bonusAfter: 0,
      changed: false,
    });
    expect(recruitDad.warnings).toEqual([]);

    // Collapsing Boss banishes Toy Store and skips afterDark, so Mom is no longer held
    // and both Mom and Dad enter memory while Boss is banished.
    const collapseBoss = simulateMemoryDelta(dream.snapshot, "collapse", boss)!;
    expect(collapseBoss.baseBrightDelta).toBe(6);
    expect(collapseBoss.baseDarkDelta).toBe(-4);
    expect(collapseBoss.contests[0]).toMatchObject({
      brightBefore: 1,
      darkBefore: 1,
      brightAfter: 2,
      darkAfter: 0,
      bonusBefore: 0,
      bonusAfter: 5,
    });
  });
});

describe("targetingModeFromSelection", () => {
  it("maps the board-pick title prefixes to preview modes", () => {
    const { dream } = createHarness();
    const base = dream.snapshot;

    expect(targetingModeFromSelection(base, null)).toBeNull();
    expect(targetingModeFromSelection(base, "")).toBeNull();
    expect(targetingModeFromSelection(base, "Push which card farthest from you?")).toBeNull();
    expect(targetingModeFromSelection(base, "Banish which card?")).toBeNull();
    expect(targetingModeFromSelection(base, "Embrace which card?")).toBe("embrace");
    expect(targetingModeFromSelection(base, "Banish which card with the location?")).toBe("collapse");
    expect(targetingModeFromSelection(base, "Whom do you ask for help?")).toBe("recruit");
    // Titles may carry the board's extra cancel hint after the prefix.
    expect(targetingModeFromSelection(base, "Whom do you ask for help?   (click an empty space to cancel)")).toBe("recruit");
  });

  it("returns makePeace only when the Embrace ability actor is upgraded", () => {
    const { dream } = createHarness();
    dream.state.abilities.embrace.upgraded = true;
    const upgraded = dream.snapshot;
    expect(targetingModeFromSelection(upgraded, "Embrace which card?")).toBe("makePeace");
    expect(targetingModeFromSelection(upgraded, "Banish which card with the location?")).toBe("collapse");

    dream.state.abilities.embrace.upgraded = false;
    expect(targetingModeFromSelection(dream.snapshot, "Embrace which card?")).toBe("embrace");
  });
});
