import { describe, expect, it } from "vitest";
import { createHarness, pickBoard, pickFan, pickOption } from "../test/helpers";
import { Dream, type DreamOptions } from "./dream";
import { ENEMY_RULES } from "./enemies";
import {
  ALL_BRIGHT_MEMORIES,
  ALL_DARK_MEMORIES,
  ALLY_BRACKETS,
  BOSS_ARCHETYPE_IDS,
  BOSS_ARCHETYPES,
  BRIGHT_MEMORIES,
  DARK_MEMORIES,
  DIAL_CARD_ID,
  ENEMY_BRACKETS,
  EXPANSION_BRIGHT_MEMORIES,
  EXPANSION_CARD_ID_SET,
  EXPANSION_DARK_MEMORIES,
  LUCIDITY_DEPTHS,
  LUCIDITY_DIAL_REF,
  TERROR_IDS,
  TERROR_RULES,
  bossCardId,
  buildExpansionPool,
  isExpansionCardId,
  sampleExpansionMemories,
  terrorCardId,
  type ExpansionConfig,
} from "./expansion";
import { LOCATION_RULES } from "./locations";
import { POWER_RULES } from "./powers";
import { simulateMemoryDelta } from "./preview";
import { createRandom } from "./random";
import { scoreDream } from "./scoring";
import {
  FEAR_CARD_ID,
  abilityActorId,
  enemyCardId,
  locationCardId,
  powerCardId,
  type DreamAnswer,
  type DreamChoice,
  type DreamEvent,
  type DreamHost,
  type LucidityDepth,
  type MemoryRanks,
} from "./types";

const BASE_RANKS: MemoryRanks = {
  bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  dark: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
};

function createExpansionDream(
  expansion: ExpansionConfig,
  opts: {
    seed?: number;
    ranks?: MemoryRanks;
    memoryIndices?: { bright: number[]; dark: number[] };
    responder?: (request: DreamChoice) => DreamAnswer;
  } = {},
) {
  const events: DreamEvent[] = [];
  const choices: DreamChoice[] = [];
  const host: DreamHost = {
    present(event) {
      events.push(event);
    },
    async choose(request) {
      choices.push(request);
      if (opts.responder) return opts.responder(request);
      if (request.kind === "pickOnBoard") return pickBoard(request.candidateIds[0] ?? null);
      if (request.kind === "pickFromFan") return pickFan(request.cardIds[0] ?? null);
      if (request.kind === "chooseOption") return pickOption(request.options[0]?.id ?? null);
      return { kind: "orderCards", cardIds: [...request.cardIds] };
    },
  };
  const dreamOpts: DreamOptions = {
    ranks: opts.ranks ?? BASE_RANKS,
    host,
    rng: createRandom(opts.seed ?? 42),
    expansion,
    memoryIndices: opts.memoryIndices,
  };
  const dream = new Dream(dreamOpts);
  return { dream, host, events, choices };
}

function moveToActiveLocation(dream: Dream, locId: Parameters<typeof locationCardId>[0]): string {
  const id = locationCardId(locId);
  const current = dream.zones.activeLocationId;
  if (current) dream.zones.moveActiveLocationTo("memory");
  while (dream.zones.locationIdsInOrder[0] !== id) {
    const first = dream.zones.locationIdsInOrder[0];
    if (!first) throw new Error(`Location ${id} not in deck`);
    dream.zones.promoteLocation(id, first);
    break;
  }
  dream.zones.drawNextLocation();
  return id;
}

function stackTopVisions(dream: Dream, ids: string[]): void {
  for (let i = ids.length - 1; i >= 0; i--) {
    const id = ids[i]!;
    if (!dream.zones.hasVision(id)) dream.zones.returnToVisions(id, { shuffle: false, fresh: false });
    dream.zones.moveVisionToTop(id);
  }
}

describe("expansion metadata & card ID routing", () => {
  it("keeps base memory arrays intact and exports all 15 bright/dark memories", () => {
    expect(BRIGHT_MEMORIES).toHaveLength(10);
    expect(DARK_MEMORIES).toHaveLength(10);
    expect(EXPANSION_BRIGHT_MEMORIES).toHaveLength(5);
    expect(EXPANSION_DARK_MEMORIES).toHaveLength(5);
    expect(ALL_BRIGHT_MEMORIES).toHaveLength(15);
    expect(ALL_DARK_MEMORIES).toHaveLength(15);
    expect(EXPANSION_BRIGHT_MEMORIES[0]).toBe("Stargazing On A Clear Night");
    expect(EXPANSION_DARK_MEMORIES[4]).toBe("your Burnout");
  });

  it("identifies all 33 playable expansion IDs, collector copies, and dial:lucidity", () => {
    expect(EXPANSION_CARD_ID_SET.size).toBe(34);
    expect(LUCIDITY_DIAL_REF.id).toBe(DIAL_CARD_ID);
    expect(LUCIDITY_DIAL_REF.value).toBe(0);
    for (const id of EXPANSION_CARD_ID_SET) {
      expect(isExpansionCardId(id)).toBe(true);
    }
    expect(isExpansionCardId("enemy:collector#copy1")).toBe(true);
    expect(isExpansionCardId("enemy:collector#copy99")).toBe(true);
    for (const baseId of [
      FEAR_CARD_ID,
      powerCardId("dad"),
      enemyCardId("boss"),
      locationCardId("home"),
      "bmem:0",
      "bmem:9",
      "dmem:0",
      "dmem:9",
    ]) {
      expect(isExpansionCardId(baseId)).toBe(false);
    }
  });

  it("exports LUCIDITY_DEPTHS (0–5) and BOSS_ARCHETYPES (4 bosses) metadata", () => {
    expect(LUCIDITY_DEPTHS.map((d) => d.depth)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(BOSS_ARCHETYPES.map((b) => b.id)).toEqual([...BOSS_ARCHETYPE_IDS]);
  });

  it("keeps snapshot.expansion undefined in base mode and populated in expansion mode", () => {
    const base = createHarness();
    expect(base.dream.snapshot.expansion).toBeUndefined();

    const exp = createExpansionDream({ poolMode: "dream-weave", depth: 3, bossId: "clock" });
    expect(exp.dream.snapshot.expansion).toMatchObject({
      poolMode: "dream-weave",
      depth: 3,
      bossId: "clock",
      bossName: "The Clock",
      ranLastScene: false,
    });
    expect(exp.dream.snapshot.expansion?.memoryBrightIndices).toHaveLength(10);
    expect(exp.dream.snapshot.expansion?.memoryDarkIndices).toHaveLength(10);
    expect(exp.dream.snapshot.cards[bossCardId("clock")]?.isExpansion).toBe(true);
    expect(exp.dream.snapshot.cards[powerCardId("dad")]?.isExpansion).toBeUndefined();
  });

  it("sampleExpansionMemories returns 10 distinct indices in 0..14 per side", () => {
    const sampled = sampleExpansionMemories(createRandom(7), "dream-weave");
    expect(sampled.brightIndices).toHaveLength(10);
    expect(sampled.darkIndices).toHaveLength(10);
    expect(new Set(sampled.brightIndices).size).toBe(10);
    expect(new Set(sampled.darkIndices).size).toBe(10);
    for (const idx of [...sampled.brightIndices, ...sampled.darkIndices]) {
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThanOrEqual(14);
    }
  });
});

describe("dual-mode pool builder", () => {
  it("Mode A (dream-weave) picks 2/3 per bracket, 10B/10D memories, 7B/7D/1? places, and scales Night Terrors 0/1/2/3/4/4", () => {
    const expectedTerrors: Record<LucidityDepth, number> = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 4 };
    for (const depth of [0, 1, 2, 3, 4, 5] as LucidityDepth[]) {
      const pool = buildExpansionPool({ poolMode: "dream-weave", depth }, createRandom(100 + depth));
      expect(pool.allyIds).toHaveLength(8);
      expect(pool.enemyIds).toHaveLength(8);
      for (const bracket of ALLY_BRACKETS) {
        expect(pool.allyIds.filter((id) => bracket.includes(id))).toHaveLength(2);
      }
      for (const bracket of ENEMY_BRACKETS) {
        expect(pool.enemyIds.filter((id) => bracket.includes(id))).toHaveLength(2);
      }
      expect(pool.brightIndices).toHaveLength(10);
      expect(pool.darkIndices).toHaveLength(10);
      expect(pool.locationIds).toHaveLength(15);
      expect(pool.locationIds.filter((id) => LOCATION_RULES[id].tone === "b")).toHaveLength(7);
      expect(pool.locationIds.filter((id) => LOCATION_RULES[id].tone === "d")).toHaveLength(7);
      expect(pool.locationIds.filter((id) => LOCATION_RULES[id].tone === "?")).toHaveLength(1);
      expect(pool.terrorIds).toHaveLength(expectedTerrors[depth]);
      if (depth < 3) expect(pool.bossId).toBeNull();
      else expect(pool.bossId).not.toBeNull();
    }
  });

  it("Mode B (deep-rem) uses 0 Night Terrors at Depth 0, 4 at Depth I+, and supports fullMemories (15+15 = 59 visions)", () => {
    const depth0 = buildExpansionPool({ poolMode: "deep-rem", depth: 0 }, createRandom(9));
    expect(depth0.allyIds).toHaveLength(12);
    expect(depth0.enemyIds).toHaveLength(12);
    expect(depth0.locationIds).toHaveLength(22);
    expect(depth0.terrorIds).toHaveLength(0);
    expect(depth0.brightIndices).toHaveLength(10);
    expect(depth0.darkIndices).toHaveLength(10);
    expect(depth0.bossId).toBeNull();

    const depth1 = buildExpansionPool({ poolMode: "deep-rem", depth: 1 }, createRandom(9));
    expect(depth1.terrorIds).toHaveLength(4);

    const uncut = sampleExpansionMemories(createRandom(9), "deep-rem", true);
    expect(uncut.brightIndices).toEqual(Array.from({ length: 15 }, (_, i) => i));
    expect(uncut.darkIndices).toEqual(Array.from({ length: 15 }, (_, i) => i));
    const fullPool = buildExpansionPool(
      { poolMode: "deep-rem", depth: 1, fullMemories: true },
      createRandom(9),
    );
    expect(fullPool.brightIndices).toHaveLength(15);
    expect(fullPool.darkIndices).toHaveLength(15);
    // 15B + 15D + 12 allies + 12 enemies + 4 terrors + 1 fear = 59 visions
    const visionCount =
      fullPool.brightIndices.length +
      fullPool.darkIndices.length +
      fullPool.allyIds.length +
      fullPool.enemyIds.length +
      fullPool.terrorIds.length +
      1;
    expect(visionCount).toBe(59);
  });

  it("uses exact canonical card names and updated HOME text", () => {
    expect(ENEMY_RULES.cynic.name).toBe("your Cynical Relative");
    expect(ENEMY_RULES.collector.name).toBe("your Debt Collector");
    expect(POWER_RULES.teacher.name).toBe("your Favorite Teacher");
    expect(TERROR_RULES.falling.name).toBe("Falling Forever");
    expect(TERROR_RULES.teeth.name).toBe("Crumbling Teeth");
    expect(LOCATION_RULES.home.text).toContain("Weighted Blanket");
    expect(LOCATION_RULES.home.text).toContain("Stargazing");
  });
});

describe("expansion enemies", () => {
  const fullMemoryIndices = {
    bright: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
    dark: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
  };

  it("Inner Critic turns highest un-anchored bmem into dmem keeping its value", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: fullMemoryIndices },
    );
    dream.zones.addToScene("bmem:10");
    dream.zones.addToScene("bmem:14");
    dream.zones.card("bmem:10").v = 9;
    dream.zones.card("bmem:10").altered.anchored = true;
    dream.zones.card("bmem:14").v = 7;

    await ENEMY_RULES.critic.resolveDark(dream);

    expect(dream.zones.card("bmem:10").kind).toBe("bmem");
    expect(dream.zones.card("bmem:14").kind).toBe("dmem");
    expect(dream.zones.card("bmem:14").v).toBe(7);
  });

  it("Landlord releases highest dark card from lockedRoom, or turns bright place uncertain", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: fullMemoryIndices },
    );
    for (const id of dream.zones.lockedRoomIdsInOrder) {
      dream.zones.moveToMemory(id);
    }
    dream.zones.lockInRoom("dmem:10", false);
    dream.zones.lockInRoom("dmem:14", false);
    dream.zones.card("dmem:10").v = 3;
    dream.zones.card("dmem:14").v = 8;

    await ENEMY_RULES.landlord.resolveDark(dream);
    expect(dream.zones.hasInScene("dmem:14")).toBe(true);
    expect(dream.zones.zoneOf("dmem:10")).toBe("lockedRoom");

    dream.zones.moveToMemory("dmem:10");
    const lib = moveToActiveLocation(dream, "library");
    expect(dream.zones.card(lib).tone).toBe("b");
    await ENEMY_RULES.landlord.resolveDark(dream);
    expect(dream.zones.card(lib).tone).toBe("?");
  });

  it("Cynic reverts un-anchored embraced/transmuted cards and restores pacified dark cards +1", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: fullMemoryIndices },
    );
    const transmuted = dream.zones.card("dmem:10");
    transmuted.kind = "bmem";
    transmuted.altered.transmuted = true;
    const anchoredTransmuted = dream.zones.card("dmem:11");
    anchoredTransmuted.kind = "bmem";
    anchoredTransmuted.altered.transmuted = true;
    anchoredTransmuted.altered.anchored = true;
    const pacified = dream.zones.card("dmem:12");
    pacified.v = 0;
    pacified.altered.pacified = true;
    const origPacifiedV = pacified.orig.v;

    dream.zones.addToScene(transmuted.id);
    dream.zones.addToScene(anchoredTransmuted.id);
    dream.zones.addToScene(pacified.id);

    await ENEMY_RULES.cynic.resolveDark(dream);

    expect(dream.zones.card("dmem:10").kind).toBe("dmem");
    expect(dream.zones.card("dmem:10").altered.transmuted).toBe(false);
    expect(dream.zones.card("dmem:11").kind).toBe("bmem");
    expect(dream.zones.card("dmem:12").v).toBe(origPacifiedV + 1);
    expect(dream.zones.card("dmem:12").altered.pacified).toBe(false);
  });

  it("Debt Collector places a +2 copy (max 6) on top of visions (known) and rests 1 ready ability", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 0 });
    const collector = dream.zones.card(enemyCardId("collector"));
    collector.v = 5;

    await ENEMY_RULES.collector.resolveDark(dream, collector);

    const topId = dream.zones.visionIdsInOrder[0]!;
    expect(topId).toMatch(/^enemy:collector#copy\d+$/);
    expect(isExpansionCardId(topId)).toBe(true);
    expect(dream.zones.card(topId).v).toBe(6);
    expect(dream.snapshot.visionKnowledge.known[topId]).toBeDefined();
    expect(dream.snapshot.actors.filter((a) => a.kind === "ability" && a.rest === 1)).toHaveLength(1);
  });
});

describe("expansion allies & Hearth parity", () => {
  const memIdx = {
    bright: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
    dark: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
  };

  it("Older Sibling peeks at lockedRoom and swaps 1 scene card with 1 lockedRoom card", async () => {
    let targetRoomCard = "";
    const { dream, events } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: memIdx,
        responder(req) {
          if (req.kind === "pickOnBoard") return pickBoard("bmem:10");
          if (req.kind === "pickFromFan") {
            targetRoomCard = req.cardIds[0]!;
            return pickFan(targetRoomCard);
          }
          throw new Error(`Unexpected: ${req.kind}`);
        },
      },
    );
    dream.zones.addToScene("bmem:10");
    await POWER_RULES.sibling.resolve(dream, powerCardId("sibling"));

    expect(events.some((e) => e.type === "showCards")).toBe(true);
    expect(dream.zones.zoneOf("bmem:10")).toBe("lockedRoom");
    expect(dream.zones.card("bmem:10").seen).toBe(true);
    expect(dream.zones.hasInScene(targetRoomCard)).toBe(true);
  });

  it("Therapist swaps values between bright and dark non-fear cards and clears Repressed below 8", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 1 },
      {
        memoryIndices: memIdx,
        responder(req) {
          if (req.kind === "pickOnBoard" && req.title.includes("bright")) return pickBoard("bmem:10");
          if (req.kind === "pickOnBoard" && req.title.includes("dark")) return pickBoard("dmem:14");
          throw new Error(`Unexpected: ${req.kind}`);
        },
      },
    );
    dream.zones.card("bmem:10").v = 3;
    dream.zones.card("dmem:14").v = 10;
    dream.zones.card("dmem:14").altered.repressed = true;
    dream.zones.addToScene("bmem:10");
    dream.zones.addToScene("dmem:14");

    await POWER_RULES.therapist.resolve(dream, powerCardId("therapist"));

    expect(dream.zones.card("bmem:10").v).toBe(10);
    expect(dream.zones.card("dmem:14").v).toBe(3);
    expect(dream.zones.card("dmem:14").altered.repressed).toBe(false);
  });

  it("Old Teacher draws 1 vision and refreshes 1 resting ability", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: memIdx,
        responder(req) {
          if (req.kind === "pickOnBoard") return pickBoard(abilityActorId("fight"));
          throw new Error(`Unexpected: ${req.kind}`);
        },
      },
    );
    dream.state.abilities.fight.rest = 2;
    const topBefore = dream.zones.visionIdsInOrder[0]!;
    await POWER_RULES.teacher.resolve(dream, powerCardId("teacher"));
    expect(dream.zones.hasInScene(topBefore)).toBe(true);
    expect(dream.state.abilities.fight.rest).toBe(0);
  });

  it("Weighted Blanket anchors a bright card against drain, lock, banish, push, Run drift, Collapse banish, and Sibling swap", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: memIdx,
        responder: () => pickBoard("bmem:10"),
      },
    );
    dream.zones.addToScene("bmem:10");
    dream.zones.card("bmem:10").v = 6;
    await POWER_RULES.blanket.resolve(dream, powerCardId("blanket"));
    expect(dream.zones.card("bmem:10").altered.anchored).toBe(true);

    await ENEMY_RULES.partner.resolveDark(dream);
    await ENEMY_RULES.ex.resolveDark(dream);
    await ENEMY_RULES.critic.resolveDark(dream);
    expect(dream.zones.hasInScene("bmem:10")).toBe(true);
    expect(dream.zones.card("bmem:10").v).toBe(6);
    expect(dream.zones.card("bmem:10").kind).toBe("bmem");

    // Sibling cannot offer an anchored card to swap into lockedRoom.
    expect(POWER_RULES.sibling.available(dream, powerCardId("sibling")).ok).toBe(false);

    // Run drift and Collapse banish skip the anchored card.
    moveToActiveLocation(dream, "store");
    await dream.play(abilityActorId("run"));
    expect(dream.zones.hasInMemory("bmem:10")).toBe(true);

    const collapseRun = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: memIdx, responder: () => pickBoard("bmem:10") },
    );
    moveToActiveLocation(collapseRun.dream, "store");
    collapseRun.dream.zones.addToScene("bmem:10");
    collapseRun.dream.zones.card("bmem:10").altered.anchored = true;
    await collapseRun.dream.play(abilityActorId("collapse"));
    expect(collapseRun.dream.zones.hasInBanished("bmem:10")).toBe(false);
    expect(collapseRun.dream.zones.hasInMemory("bmem:10")).toBe(true);
  });

  it("Hearth set (loc:home) recognizes Weighted Blanket and Stargazing On A Clear Night", async () => {
    for (const hearthCard of [powerCardId("blanket"), "bmem:10"]) {
      const { dream } = createExpansionDream(
        { poolMode: "deep-rem", depth: 0 },
        { memoryIndices: memIdx },
      );
      moveToActiveLocation(dream, "home");
      dream.zones.addToScene(hearthCard);
      dream.zones.addToScene(enemyCardId("critic"));
      await LOCATION_RULES.home.enter!(dream, dream.zones.activeLocationCard());
      expect(dream.zones.hasInScene(hearthCard)).toBe(true);
      expect(dream.zones.hasVision(enemyCardId("critic"))).toBe(true);
    }
  });
});

describe("expansion locations", () => {
  const memIdx = {
    bright: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
    dark: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
  };

  it("Courtroom blocks embrace, allies, and borrowed powers", () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 0 }, { memoryIndices: memIdx });
    moveToActiveLocation(dream, "court");
    expect(dream.actorAvailability(abilityActorId("embrace")).playable).toBe(false);
    dream.zones.addToScene(powerCardId("teacher"));
    dream.zones.recruitAllyFromScene(powerCardId("teacher"), null);
    expect(dream.actorAvailability(powerCardId("teacher")).playable).toBe(false);
    expect(LOCATION_RULES.court.restrict!(dream, { kind: "ability", key: "fight", borrowed: true })).toContain("Courtroom");
  });

  it("Empty Subway turns lowest un-anchored bmem dark when dark >= bright", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 0 }, { memoryIndices: memIdx });
    moveToActiveLocation(dream, "subway");
    dream.zones.addToScene("bmem:10");
    dream.zones.addToScene("bmem:11");
    dream.zones.addToScene("dmem:10");
    dream.zones.addToScene("dmem:11");
    dream.zones.card("bmem:10").v = 2;
    dream.zones.card("bmem:11").v = 5;
    await LOCATION_RULES.subway.enter!(dream, dream.zones.activeLocationCard());
    expect(dream.zones.card("bmem:10").kind).toBe("dmem");
    expect(dream.zones.card("bmem:11").kind).toBe("bmem");
  });

  it("Locked Attic blocks collapse and escapes 1 lockedRoom card on arrival", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 0 }, { memoryIndices: memIdx });
    moveToActiveLocation(dream, "attic");
    expect(dream.actorAvailability(abilityActorId("collapse")).playable).toBe(false);
    const roomBefore = dream.zones.lockedRoomIdsInOrder.length;
    await LOCATION_RULES.attic.enter!(dream, dream.zones.activeLocationCard());
    expect(dream.zones.lockedRoomIdsInOrder.length).toBe(roomBefore - 1);
    expect(dream.zones.sceneIdsInOrder).toHaveLength(1);
  });

  it("Infinite Library reveals top 3 & bottom 2 bookmarks and blocks shuffling for the round", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 0 }, { memoryIndices: memIdx });
    moveToActiveLocation(dream, "library");
    const ids = [...dream.zones.visionIdsInOrder];
    await LOCATION_RULES.library.enter!(dream, dream.zones.activeLocationCard());
    const known = dream.snapshot.visionKnowledge.known;
    for (const expectedId of [...ids.slice(0, 3), ...ids.slice(-2)]) {
      expect(known[expectedId]).toBeDefined();
    }
    dream.zones.shuffleVisions();
    expect(dream.zones.visionIdsInOrder).toEqual(ids);

    // returnToVisions with shuffle: true also preserves order and bookmarks under Library.
    const knownBefore = { ...dream.snapshot.visionKnowledge.known };
    dream.zones.addToScene("bmem:10");
    const idsAfterTake = [...dream.zones.visionIdsInOrder];
    dream.zones.returnToVisions("bmem:10", { shuffle: true, fresh: true });
    expect(dream.zones.visionIdsInOrder).toEqual([...idsAfterTake, "bmem:10"]);
    for (const [k, v] of Object.entries(knownBefore)) {
      if (k !== "bmem:10") expect(dream.snapshot.visionKnowledge.known[k]).toEqual(v);
    }
  });

  it("Campfire may banish 1 bright memory to refresh up to 2 resting abilities", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: memIdx,
        responder(req) {
          if (req.kind !== "pickOnBoard") throw new Error("Expected pickOnBoard");
          if (req.title.includes("banish")) return pickBoard("bmem:10");
          return pickBoard(req.candidateIds[0]!);
        },
      },
    );
    dream.zones.addToScene("bmem:10");
    dream.state.abilities.fight.rest = 2;
    dream.state.abilities.run.rest = 2;
    moveToActiveLocation(dream, "campfire");
    await LOCATION_RULES.campfire.enter!(dream, dream.zones.activeLocationCard());
    expect(dream.zones.hasInBanished("bmem:10")).toBe(true);
    expect(dream.state.abilities.fight.rest).toBe(0);
    expect(dream.state.abilities.run.rest).toBe(0);
  });

  it("Quiet Rooftop boosts 1 bright memory by +3 after dark when no enemies remain", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: memIdx, responder: () => pickBoard("bmem:10") },
    );
    moveToActiveLocation(dream, "rooftop");
    dream.zones.addToScene("bmem:10");
    dream.zones.card("bmem:10").v = 4;
    await LOCATION_RULES.rooftop.afterDark!(dream, dream.zones.activeLocationCard());
    expect(dream.zones.card("bmem:10").v).toBe(7);
  });

  it("Mirror Hall shifts tone to the strictly highest card, staying uncertain on ties", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 0 }, { memoryIndices: memIdx });
    const mirrorId = moveToActiveLocation(dream, "mirror");
    dream.zones.addToScene("bmem:10");
    dream.zones.addToScene("dmem:10");
    dream.zones.card("bmem:10").v = 6;
    dream.zones.card("dmem:10").v = 6;
    await LOCATION_RULES.mirror.afterDark!(dream, dream.zones.card(mirrorId));
    expect(dream.zones.card(mirrorId).tone).toBe("?");

    dream.zones.card("dmem:10").v = 9;
    await LOCATION_RULES.mirror.afterDark!(dream, dream.zones.card(mirrorId));
    expect(dream.zones.card(mirrorId).tone).toBe("d");
  });
});

describe("night terrors", () => {
  it("Sleep Paralysis blocks Run, caps core abilities at 1 (not ally powers), and is immune to Embrace", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 1 },
      { responder: () => pickBoard(powerCardId("dad")) },
    );
    dream.zones.addToScene(terrorCardId("paralysis"));
    dream.zones.addToScene(powerCardId("teacher"));
    dream.zones.recruitAllyFromScene(powerCardId("teacher"), null);
    expect(dream.actorAvailability(abilityActorId("run")).playable).toBe(false);
    expect(dream.actorAvailability(abilityActorId("embrace")).playable).toBe(false);

    // Core ability use triggers cap on other core abilities, while recruited ally power remains playable.
    dream.zones.addToScene(powerCardId("dad"));
    await dream.play(abilityActorId("fight"));
    expect(dream.actorAvailability(abilityActorId("challenge")).playable).toBe(false);
    expect(dream.actorAvailability(powerCardId("teacher")).playable).toBe(true);
  });

  it("Falling Forever draws +1 on reveal and banishes highest un-anchored bright card after dark", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 1 });
    const falling = terrorCardId("falling");
    const extraId = dream.zones.visionIdsInOrder.find(
      (id) => id !== falling && dream.zones.card(id).kind === "bmem",
    )!;
    stackTopVisions(dream, [falling, extraId]);
    moveToActiveLocation(dream, "court");
    dream.zones.addToScene(powerCardId("dad"));
    dream.zones.card(powerCardId("dad")).v = 5;

    await dream.revealVision(dream.takeVision()!);
    expect(dream.zones.hasInScene(falling)).toBe(true);
    expect(dream.zones.hasInScene(extraId)).toBe(true);

    // Ensure Dad is strictly highest bright card.
    dream.zones.card(extraId).v = 1;
    await dream.endTurn();
    expect(dream.zones.hasInBanished(powerCardId("dad"))).toBe(true);
  });

  it("False Awakening draws +1 and clears bookmarks while preserving top-stacked Fear", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 1 });
    const awakening = terrorCardId("awakening");
    const filler = dream.zones.visionIdsInOrder.find(
      (id) => id !== awakening && id !== FEAR_CARD_ID && dream.zones.card(id).kind === "bmem",
    )!;
    dream.zones.moveVisionToBottom(filler);
    dream.zones.markVisionsKnown([filler]);
    stackTopVisions(dream, [awakening, filler]);
    await dream.revealVision(dream.takeVision()!);
    expect(dream.zones.hasInScene(filler)).toBe(true);
    expect(Object.keys(dream.snapshot.visionKnowledge.known)).toHaveLength(0);

    // Preserving top-stacked Fear directly via clearKnownVisions.
    dream.zones.moveVisionToTop(FEAR_CARD_ID);
    const bottomId = dream.zones.visionIdsInOrder.at(-1)!;
    dream.zones.markVisionsKnown([bottomId]);
    dream.zones.clearKnownVisions({ preserveTopFear: true });
    expect(dream.snapshot.visionKnowledge.topThreat).toBe(FEAR_CARD_ID);
    expect(dream.snapshot.visionKnowledge.known[bottomId]).toBeUndefined();
  });

  it("Crumbling Teeth taxes core abilities to rest = 3 while recruited ally powers stay rest = 2", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 1 });
    dream.zones.addToScene(terrorCardId("teeth"));
    dream.zones.addToScene(powerCardId("dad"));
    dream.zones.addToScene(powerCardId("teacher"));
    dream.zones.recruitAllyFromScene(powerCardId("teacher"), null);
    await dream.play(abilityActorId("fight"));
    expect(dream.state.abilities.fight.rest).toBe(3);

    await dream.play(powerCardId("teacher"));
    expect(dream.actorRest(powerCardId("teacher"))).toBe(2);
  });

  it("scores paralysis/falling in Enemies contest (0) and awakening/teeth in Memories contest (1)", () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 1 });
    for (const id of TERROR_IDS) dream.zones.moveToMemory(terrorCardId(id));
    const score = scoreDream(dream.zones);
    expect(score.contests[0]?.darkCount).toBe(2);
    expect(score.contests[1]?.darkCount).toBe(2);
    expect(score.dark).toBe(20 + 10);
  });
});

describe("boss archetypes", () => {
  it("The Void exhausts 1 ability, banishes bottom vision, and resists un-upgraded Collapse", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "void" },
      {
        memoryIndices: {
          bright: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
          dark: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
        },
      },
    );
    const voidId = bossCardId("void");
    dream.zones.moveVisionToTop(voidId);
    const bottomId = dream.zones.visionIdsInOrder.at(-1)!;
    await dream.revealVision(dream.takeVision()!);

    expect(dream.snapshot.actors.filter((a) => a.kind === "ability" && a.rest === 2)).toHaveLength(1);
    expect(dream.zones.hasInBanished(bottomId)).toBe(true);

    moveToActiveLocation(dream, "store");
    dream.zones.addToScene("bmem:0");
    await dream.play(abilityActorId("collapse"));
    expect(dream.zones.hasInMemory(voidId) || dream.zones.hasInScene(voidId)).toBe(true);
    expect(dream.zones.hasVision(voidId)).toBe(false);
  });

  it("The Doppelgänger mimics highest Enemy and gains +1 per embraced/transmuted memory", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "doppel" },
      {
        memoryIndices: {
          bright: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
          dark: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
        },
      },
    );
    const doppelId = bossCardId("doppel");
    dream.zones.card(enemyCardId("partner")).v = 4;
    dream.zones.addToScene(enemyCardId("partner"));
    dream.zones.moveToMemory("bmem:0");
    dream.zones.card("bmem:0").altered.embraced = true;
    dream.zones.moveToMemory("dmem:0");
    dream.zones.card("dmem:0").altered.transmuted = true;

    dream.zones.moveVisionToTop(doppelId);
    await dream.revealVision(dream.takeVision()!);

    expect(dream.expansion?.doppelCopiedEnemyId).toBe("partner");
    expect(dream.zones.card(doppelId).v).toBe(11 + 2);
  });

  it("The Clock pulls 2 farthest visions forward, forces final round, and banishes a bright card on Run", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 3, bossId: "clock" });
    const clockId = bossCardId("clock");
    const storeId = moveToActiveLocation(dream, "store");
    dream.zones.card(storeId).rounds = 1;
    dream.zones.moveVisionToTop(clockId);
    const tailTwo = dream.zones.visionIdsInOrder.slice(-2);
    await dream.revealVision(dream.takeVision()!);

    expect(dream.zones.visionIdsInOrder.slice(0, 2)).toEqual(tailTwo);
    expect(dream.zones.card(storeId).rounds).toBe(2);

    dream.zones.addToScene(powerCardId("dad"));
    dream.zones.addToScene(powerCardId("mom"));
    dream.zones.addToScene(powerCardId("pet"));
    const banishedBefore = dream.zones.banishedIdsInOrder.length;
    await dream.play(abilityActorId("run"));
    expect(dream.zones.banishedIdsInOrder.length).toBe(banishedBefore + 1);

    // No fallback to drifted bright cards when zero bright cards remain in the scene.
    const noLeft = createExpansionDream({ poolMode: "deep-rem", depth: 3, bossId: "clock" });
    moveToActiveLocation(noLeft.dream, "store");
    noLeft.dream.zones.addToScene(bossCardId("clock"));
    noLeft.dream.zones.addToScene(powerCardId("dad"));
    const banishedBeforeNoLeft = noLeft.dream.zones.banishedIdsInOrder.length;
    await noLeft.dream.play(abilityActorId("run"));
    expect(noLeft.dream.zones.banishedIdsInOrder.length).toBe(banishedBeforeNoLeft);
  });

  it("The Warden locks highest un-anchored ally, and Mom pushes it only 5 cards deep", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 3, bossId: "warden" });
    const wardenId = bossCardId("warden");
    dream.zones.addToScene(powerCardId("dad"));
    dream.zones.addToScene(powerCardId("toy"));
    dream.zones.moveVisionToTop(wardenId);
    await dream.revealVision(dream.takeVision()!);
    expect(dream.zones.zoneOf(powerCardId("dad"))).toBe("lockedRoom");

    dream.zones.returnToVisions(wardenId, { shuffle: false, fresh: true });
    dream.zones.moveVisionToTop(wardenId);
    await dream.fear.hideFromMom(dream);
    expect(dream.zones.visionIdsInOrder.indexOf(wardenId)).toBe(5);
  });
});

describe("cumulative lucidity depths 0–V", () => {
  it("Depth I marks orig.v >= 8 dark memories Repressed and bright memories Fragile", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "dream-weave", depth: 1 },
      { ranks: BASE_RANKS },
    );
    const highBright = dream.zones.allCards().filter((c) => c.kind === "bmem" && c.orig.v >= 8);
    const highDark = dream.zones.allCards().filter((c) => c.kind === "dmem" && c.orig.v >= 8);
    expect(highBright).toHaveLength(3);
    expect(highDark).toHaveLength(3);
    expect(highBright.every((c) => c.altered.fragile)).toBe(true);
    expect(highDark.every((c) => c.altered.repressed)).toBe(true);

    // Repressed resists un-upgraded Embrace and Favorite Toy.
    const rep = highDark[0]!;
    dream.zones.addToScene(rep.id);
    expect(dream.actorAvailability(abilityActorId("embrace")).playable).toBe(false);
    expect(dream.canUsePower(powerCardId("toy"))).toBe(false);

    // Make Peace (upgraded Embrace) can still embrace it.
    dream.state.abilities.embrace.upgraded = true;
    expect(dream.actorAvailability(abilityActorId("embrace")).playable).toBe(true);
  });

  it("Depth I Repressed drains -2 from bright card and Fragile loses -2 when an Enemy acts", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 1 },
      { ranks: BASE_RANKS },
    );
    const rep = dream.zones.allCards().find((c) => c.kind === "dmem" && c.altered.repressed)!;
    const frag = dream.zones.allCards().find((c) => c.kind === "bmem" && c.altered.fragile)!;
    moveToActiveLocation(dream, "store");
    dream.zones.addToScene(rep.id);
    dream.zones.addToScene(frag.id);
    dream.zones.addToScene(enemyCardId("roommate"));
    const fragStartV = frag.v;

    await dream.endTurn();
    // Repressed drains -2, Fragile loses -2 because roommate acted (unless banished).
    if (dream.zones.hasInMemory(frag.id)) {
      expect(frag.v).toBe(fragStartV - 4);
      expect(frag.altered.drained).toBe(true);
    }
  });

  it("Depth II deals 4 locked-room cards, triggers Dark-Place Fatigue, and Waking Dark Breach on end", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 2 });
    expect(dream.zones.lockedRoomIdsInOrder).toHaveLength(4);

    // Clear lockedRoom and insert 1 ally + 1 terror + 1 dmem to test selective Breach.
    for (const id of dream.zones.lockedRoomIdsInOrder) dream.zones.moveToMemory(id);
    dream.zones.lockInRoom(powerCardId("dad"), false);
    dream.zones.lockInRoom(terrorCardId("teeth"), false);
    dream.zones.lockInRoom(enemyCardId("critic"), false);
    expect(dream.snapshot.expansion?.breachActive).toBe(true);

    // Dark-Place Fatigue rests 1 ready ability on arrival.
    const court = moveToActiveLocation(dream, "court");
    dream.zones.card(court).rounds = 0;
    await dream.start();
    expect(dream.snapshot.actors.filter((a) => a.kind === "ability" && a.rest === 1)).toHaveLength(1);

    // Trigger finish by emptying visions.
    while (dream.zones.visionCount() > 0) dream.takeVision();
    dream.checkFinalScene();
    await dream.endTurn();

    expect(dream.zones.hasInMemory(terrorCardId("teeth"))).toBe(true);
    expect(dream.zones.hasInMemory(enemyCardId("critic"))).toBe(true);
    expect(dream.zones.zoneOf(powerCardId("dad"))).toBe("lockedRoom");
  });

  it("Depth III blocks consecutive Run and applies Post-Dark Collapse with no upgrade on un-upgraded Collapse", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 3, bossId: "warden" });
    moveToActiveLocation(dream, "store");
    await dream.play(abilityActorId("run"));
    expect(dream.snapshot.expansion?.ranLastScene).toBe(true);
    expect(dream.actorAvailability(abilityActorId("run")).playable).toBe(false);

    // Un-upgraded Collapse with The Warden in scene grants NO upgrade.
    const wardenId = bossCardId("warden");
    dream.zones.addToScene(wardenId);
    // Clear scene except Warden so random Collapse targets Warden.
    for (const id of [...dream.zones.sceneIdsInOrder]) {
      if (id !== wardenId) dream.zones.moveToMemory(id);
    }
    dream.state.abilities.collapse.rest = 0;
    await dream.play(abilityActorId("collapse"));
    expect(dream.fear.pendingUpgrades).toBe(0);
    expect(dream.fear.upgradesEarned).toBe(0);
    // Post-Dark Collapse executes surviving enemies (and Doppel) and drains Fragile memories before picking.
    const postDark = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "doppel" },
      { ranks: BASE_RANKS },
    );
    moveToActiveLocation(postDark.dream, "store");
    const frag = postDark.dream.zones.allCards().find((c) => c.kind === "bmem" && c.altered.fragile)!;
    const fragStartV = frag.v;
    postDark.dream.zones.addToScene(frag.id);
    postDark.dream.zones.addToScene(enemyCardId("roommate"));
    postDark.dream.zones.addToScene(bossCardId("doppel"));
    postDark.dream.expansion!.doppelCopiedEnemyId = "partner";
    await postDark.dream.runSurvivingEnemies();
    // Roommate acted -> Fragile -2; Doppel echoed Partner -> -2 more.
    expect(frag.v).toBe(fragStartV - 4);
    expect(frag.altered.drained).toBe(true);
  });

  it("Depth IV sets Heavy Recovery rest=3 for Embrace & Collapse and caps Fear upgrades at 2", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 4, bossId: "warden" });
    dream.zones.addToScene("bmem:0");
    await dream.play(abilityActorId("embrace"));
    expect(dream.state.abilities.embrace.rest).toBe(3);

    const wardenId = bossCardId("warden");
    await dream.fear.escape(dream, wardenId);
    expect(dream.fear.upgradesEarned).toBe(1);
    dream.fear.appearances = 2;
    await dream.fear.escape(dream, wardenId);
    expect(dream.fear.upgradesEarned).toBe(2);
    dream.fear.appearances = 3;
    await dream.fear.escape(dream, wardenId);
    expect(dream.fear.upgradesEarned).toBe(2);
  });

  it("Depth V uses Enduring Nightmare (13/15/17/19, crumbles on 5th) and Dark Wins Contest Ties", async () => {
    const { dream } = createExpansionDream({ poolMode: "deep-rem", depth: 5, bossId: "warden" });
    const wardenId = bossCardId("warden");
    const expectedValues = [13, 15, 17, 19];
    for (let i = 0; i < expectedValues.length; i++) {
      dream.zones.returnToVisions(wardenId, { shuffle: false, fresh: false });
      dream.zones.moveVisionToTop(wardenId);
      await dream.revealVision(dream.takeVision()!);
      expect(dream.zones.card(wardenId).v).toBe(expectedValues[i]);
    }
    dream.zones.returnToVisions(wardenId, { shuffle: false, fresh: false });
    dream.zones.moveVisionToTop(wardenId);
    await dream.revealVision(dream.takeVision()!);
    expect(dream.zones.hasInBanished(wardenId)).toBe(true);

    // Tied contests award +5 to Dark (3 ties -> +15 Dark).
    const tieHarness = createExpansionDream(
      { poolMode: "deep-rem", depth: 5, bossId: "warden" },
      {
        memoryIndices: {
          bright: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
          dark: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
        },
      },
    );
    const tieDream = tieHarness.dream;
    tieDream.zones.moveToMemory(powerCardId("dad"));
    tieDream.zones.moveToMemory(enemyCardId("critic"));
    const score = tieDream.snapshot.score;
    expect(score.contests[0]?.bonusLine).toContain("Dark +5 (tie)");
    expect(score.contests[1]?.bonusLine).toContain("Dark +5 (tie)");
    expect(score.contests[2]?.bonusLine).toContain("Dark +5 (tie)");
    expect(score.dark).toBe(5 + 15);
    expect(score.bright).toBe(5);

    // preview.ts matches Depth V tie rule.
    tieDream.zones.addToScene("bmem:0");
    const preview = simulateMemoryDelta(tieDream.snapshot, "embrace", "bmem:0");
    expect(preview).not.toBeNull();
    // Moving 1 bmem into memory flips Memories contest from tie (-5 Dark) to Bright (+5 Bright).
    expect(preview?.darkDelta).toBe(-5);
    expect(preview?.brightDelta).toBe(tieDream.zones.card("bmem:0").v + 5);
  });
});
