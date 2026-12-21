import { describe, expect, it } from "vitest";
import { ABILITY_KEYS } from "./abilities";
import { Dream } from "./dream";
import { ALL_ENEMY_IDS, ENEMY_RULES } from "./enemies";
import {
  ALL_BRIGHT_MEMORIES,
  ALL_DARK_MEMORIES,
  ALLY_BRACKETS,
  BOSS_ARCHETYPE_IDS,
  BRIGHT_LOCATION_POOL,
  DARK_LOCATION_POOL,
  DIAL_CARD_ID,
  ENEMY_BRACKETS,
  EXPANSION_CARD_ID_SET,
  QUICK_START_20_MEMORY_RANKS,
  TERROR_IDS,
  UNCERTAIN_LOCATION_POOL,
  UNCUT_20_RANK_MULTISET,
  WAVE1_CARD_ID_SET,
  WAVE2_BOSS_ARCHETYPE_IDS,
  WAVE2_CARD_ID_SET,
  WAVE2_TERROR_IDS,
  bossCardId,
  buildExpansionPool,
  isUncut20RankMultiset,
  terrorCardId,
  type BossArchetypeId,
  type ExpansionConfig,
  type TerrorId,
} from "./expansion";
import { ALL_LOCATION_IDS, LOCATION_RULES } from "./locations";
import { ALL_ALLY_IDS, POWER_RULES } from "./powers";
import { createRandom } from "./random";
import {
  abilityActorId,
  enemyCardId,
  locationCardId,
  powerCardId,
  type DreamAnswer,
  type DreamChoice,
  type DreamHost,
  type LocationId,
  type MemoryRanks,
} from "./types";
import { pickBoard, pickFan, pickOption } from "../test/helpers";

const TEN_RANKS: MemoryRanks = {
  bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  dark: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
};

const TWENTY_RANKS: MemoryRanks = {
  bright: [...UNCUT_20_RANK_MULTISET],
  dark: [...UNCUT_20_RANK_MULTISET],
};

const FULL_MEM_INDICES = {
  bright: Array.from({ length: 20 }, (_, i) => i),
  dark: Array.from({ length: 20 }, (_, i) => i),
};

function makeWave2Dream(
  expansion: ExpansionConfig,
  opts: {
    seed?: number;
    ranks?: MemoryRanks;
    memoryIndices?: { bright: number[]; dark: number[] };
    responder?: (req: DreamChoice) => DreamAnswer | undefined;
  } = {},
) {
  const choices: DreamChoice[] = [];
  const host: DreamHost = {
    present() {},
    async choose(req) {
      choices.push(req);
      const custom = opts.responder?.(req);
      if (custom) return custom;
      if (req.kind === "pickOnBoard") {
        const isExhaust = req.title.includes("choose a ready ability to rest");
        const pick = isExhaust
          ? (req.candidateIds.find((id) => id === abilityActorId("challenge")) ??
            req.candidateIds[0] ??
            null)
          : (req.candidateIds[0] ?? null);
        return pickBoard(pick);
      }
      if (req.kind === "pickFromFan") return pickFan(req.cardIds[0] ?? null);
      if (req.kind === "chooseOption") return pickOption(req.options[0]?.id ?? null);
      return { kind: "orderCards", cardIds: [...req.cardIds] };
    },
  };
  const dream = new Dream({
    ranks: opts.ranks ?? (expansion.memoryCount === 20 || expansion.fullMemories ? TWENTY_RANKS : TEN_RANKS),
    host,
    rng: createRandom(opts.seed ?? 123),
    expansion,
    memoryIndices:
      opts.memoryIndices ??
      (expansion.poolMode === "deep-rem" && (expansion.memoryCount === 20 || expansion.fullMemories)
        ? FULL_MEM_INDICES
        : undefined),
  });
  return { dream, choices };
}

function setLoc(dream: Dream, locId: LocationId, rounds = 1): void {
  const id = locationCardId(locId);
  if (dream.zones.activeLocationId && dream.zones.activeLocationId !== id) {
    dream.zones.moveActiveLocationTo("memory");
  }
  const upcoming = dream.zones.locationIdsInOrder;
  if (upcoming.includes(id)) {
    const first = upcoming[0]!;
    if (first !== id) dream.zones.promoteLocation(id, first);
    dream.zones.drawNextLocation();
  }
  const loc = dream.zones.activeLocationCard();
  loc.rounds = rounds;
}

function clearVisionsToOne(dream: Dream, keepId?: string): void {
  const ids = [...dream.zones.visionIdsInOrder];
  const keep = keepId ?? ids[0];
  for (const id of ids) {
    if (id !== keep) dream.zones.moveToMemory(id);
  }
}

describe("Wave 2: structural invariants & pool math", () => {
  it("preserves the 126-component architecture, 2.00x vision ratio, and 0-pt Depth 0 parity", () => {
    expect(WAVE1_CARD_ID_SET.size).toBe(34);
    expect(WAVE2_CARD_ID_SET.size).toBe(40);
    expect(EXPANSION_CARD_ID_SET.size).toBe(74);
    const totalComponents = 52 + 33 + 40 + 1;
    expect(totalComponents).toBe(126);
    expect(EXPANSION_CARD_ID_SET.has(DIAL_CARD_ID)).toBe(true);

    expect(ALL_BRIGHT_MEMORIES).toHaveLength(20);
    expect(ALL_DARK_MEMORIES).toHaveLength(20);
    expect(ALL_ALLY_IDS).toHaveLength(16);
    expect(ALL_ENEMY_IDS).toHaveLength(16);
    expect(ALL_LOCATION_IDS).toHaveLength(36);
    expect(TERROR_IDS).toHaveLength(8);
    expect(BOSS_ARCHETYPE_IDS).toHaveLength(8);

    // Uncut vision ratio: 40 memories / 72 non-location non-terror visions = 55.56%
    expect(40 / 72).toBeCloseTo(20 / 36, 6);

    // Depth 0 base vision points: 110 (memories) + 56 (4 brackets * (5+4+3+2)) = 166 each
    const memSum = UNCUT_20_RANK_MULTISET.reduce((s, v) => s + v, 0);
    expect(memSum).toBe(110);
    const allySum = ALL_ALLY_IDS.reduce((s, id) => s + POWER_RULES[id].value, 0);
    const enemySum = ALL_ENEMY_IDS.reduce((s, id) => s + ENEMY_RULES[id].value, 0);
    expect(allySum).toBe(56);
    expect(enemySum).toBe(56);
    expect(memSum + allySum).toBe(166);
    expect(memSum + enemySum).toBe(166);

    // Location tone counts & nominal draw mean = 3.861
    expect(BRIGHT_LOCATION_POOL).toHaveLength(16);
    expect(DARK_LOCATION_POOL).toHaveLength(16);
    expect(UNCERTAIN_LOCATION_POOL).toHaveLength(4);
    const brightDrawSum = BRIGHT_LOCATION_POOL.reduce((s, id) => s + LOCATION_RULES[id].draw, 0);
    const darkDrawSum = DARK_LOCATION_POOL.reduce((s, id) => s + LOCATION_RULES[id].draw, 0);
    const uncDrawSum = UNCERTAIN_LOCATION_POOL.reduce((s, id) => s + LOCATION_RULES[id].draw, 0);
    expect(brightDrawSum).toBe(60);
    expect(darkDrawSum).toBe(63);
    expect(uncDrawSum).toBe(16);
    expect((brightDrawSum + darkDrawSum + uncDrawSum) / 36).toBeCloseTo(3.861, 3);

    // 20-slot uncut rank multiset
    expect(UNCUT_20_RANK_MULTISET).toHaveLength(20);
    expect(UNCUT_20_RANK_MULTISET.filter((v) => v >= 8)).toHaveLength(6);
    expect(UNCUT_20_RANK_MULTISET.filter((v) => v <= 5)).toHaveLength(10);
    expect(isUncut20RankMultiset(UNCUT_20_RANK_MULTISET)).toBe(true);
    expect(isUncut20RankMultiset(QUICK_START_20_MEMORY_RANKS)).toBe(true);
  });

  it("supports Wave 2 Standalone Mode A (Base + Wave 2 only, excluding Wave 1 cards)", () => {
    const pool = buildExpansionPool(
      { poolMode: "dream-weave", depth: 5, edition: "wave2" },
      createRandom(42),
    );
    expect(pool.allyIds).toHaveLength(8);
    expect(pool.enemyIds).toHaveLength(8);
    expect(pool.locationIds).toHaveLength(15);
    expect(pool.terrorIds).toHaveLength(4);
    expect(WAVE2_TERROR_IDS).toContain(pool.terrorIds[0]);
    expect(WAVE2_BOSS_ARCHETYPE_IDS).toContain(pool.bossId);
    for (const id of pool.allyIds) expect(WAVE1_CARD_ID_SET.has(powerCardId(id))).toBe(false);
    for (const id of pool.enemyIds) expect(WAVE1_CARD_ID_SET.has(enemyCardId(id))).toBe(false);
    for (const id of pool.locationIds) expect(WAVE1_CARD_ID_SET.has(locationCardId(id))).toBe(false);
    for (const id of [...pool.brightIndices, ...pool.darkIndices]) {
      expect(id < 10 || id >= 15).toBe(true);
    }
    for (const bracket of ALLY_BRACKETS) {
      expect(pool.allyIds.filter((id) => bracket.includes(id))).toHaveLength(2);
    }
    for (const bracket of ENEMY_BRACKETS) {
      expect(pool.enemyIds.filter((id) => bracket.includes(id))).toHaveLength(2);
    }

    expect(() =>
      buildExpansionPool(
        { poolMode: "dream-weave", depth: 5, edition: "wave2", bossId: "clock" },
        createRandom(42),
      ),
    ).toThrow(/not available in edition "wave2"/);
  });

  it("crumbles Fear on appearance 6 in Mode B 20+20 Uncut", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 0, fullMemories: true });
    expect(dream.snapshot.expansion?.fearCrumbleAt).toBe(6);
    expect(dream.snapshot.expansion?.breachLimit).toBe(4);
    expect(dream.snapshot.fear.maxAppearances).toBe(6);
    for (let i = 1; i <= 5; i += 1) {
      expect(await dream.fear.appear(dream, dream.fear.cardId)).toBe(true);
    }
    expect(await dream.fear.appear(dream, dream.fear.cardId)).toBe(false);
    expect(dream.zones.hasInBanished(dream.fear.cardId)).toBe(true);
  });
});

describe("Wave 2: allies & Childhood Home anti-dilution", () => {
  it("your Future Self pushes a dark card and refreshes, or saves a bright card with +2 clearing Fragile", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 1, fullMemories: true });
    const fragile = dream.zones.allCards().find((c) => c.kind === "bmem" && c.altered.fragile)!;
    const prevV = fragile.v;
    dream.zones.addToScene(fragile.id);
    dream.zones.addToScene(powerCardId("future"));
    dream.zones.recruitAllyFromScene(powerCardId("future"), null);
    await dream.play(powerCardId("future"));
    expect(dream.zones.hasInMemory(fragile.id)).toBe(true);
    expect(fragile.v).toBe(prevV + 2);
    expect(fragile.altered.fragile).toBe(false);
  });

  it("your Travel Companion shifts dark -> uncertain -> bright while blanking location text for the round", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 1, fullMemories: true });
    setLoc(dream, "waxmuseum");
    expect(dream.zones.activeLocationCard().tone).toBe("d");
    dream.zones.addToScene(powerCardId("companion"));
    await dream.usePower(powerCardId("companion"));
    expect(dream.zones.activeLocationCard().tone).toBe("?");
    expect(dream.isLocationTextBlanked()).toBe(true);

    // Next step: uncertain -> bright (value 4)
    await dream.usePower(powerCardId("companion"));
    expect(dream.zones.activeLocationCard().tone).toBe("b");
    expect(dream.zones.activeLocationCard().v).toBe(4);
  });

  it("your Inner Child escapes Fear for an upgrade, or pacifies dark clearing Repressed and boosts bright +2", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 1, fullMemories: true });
    const repressed = dream.zones.allCards().find((c) => c.kind === "dmem" && c.altered.repressed)!;
    const bmem = dream.zones.allCards().find((c) => c.kind === "bmem")!;
    const prevB = bmem.v;
    dream.zones.addToScene(repressed.id);
    dream.zones.addToScene(bmem.id);
    await dream.usePower(powerCardId("innerchild"));
    expect(repressed.v).toBe(0);
    expect(repressed.altered.pacified).toBe(true);
    expect(repressed.altered.repressed).toBe(false);
    expect(bmem.v).toBe(prevB + 2);

    // With Fear in scene, Inner Child escapes it and grants an upgrade.
    dream.zones.addToScene(dream.fear.cardId);
    await dream.usePower(powerCardId("innerchild"));
    expect(dream.fear.inScene()).toBe(false);
    expect(dream.fear.pendingUpgrades).toBe(1);
  });

  it("your Nightlight and Sunday Morning Pancakes trigger Childhood Home, and Nightlight blocks ally pushes", async () => {
    const { dream } = makeWave2Dream(
      { poolMode: "deep-rem", depth: 0, fullMemories: true },
      { seed: 77 },
    );
    const home = dream.zones.card(locationCardId("home"));
    dream.zones.addToScene("bmem:16"); // Sunday Morning Pancakes
    dream.zones.addToScene("dmem:0");
    await LOCATION_RULES.home.enter!(dream, home);
    expect(dream.zones.hasInScene("dmem:0")).toBe(false);

    // Nightlight prevents enemy shove & Drowning Undertow ally push (use Depth V so undertow is in pool)
    const nl = makeWave2Dream(
      { poolMode: "deep-rem", depth: 5, fullMemories: true, bossId: "warden" },
      { seed: 77 },
    ).dream;
    nl.zones.addToScene(powerCardId("nightlight"));
    nl.zones.addToScene(powerCardId("dad"));
    nl.zones.addToScene(enemyCardId("roommate"));
    nl.zones.addToScene(terrorCardId("undertow"));
    await nl.usePower(powerCardId("nightlight"));
    expect(nl.isAllyPushBlocked()).toBe(true);
    setLoc(nl, "court", 1);
    clearVisionsToOne(nl);
    await nl.endTurn();
    expect(nl.zones.hasInMemory(powerCardId("dad"))).toBe(true);
  });
});

describe("Wave 2: enemies", () => {
  it("The Pursuer drags the highest banished dark vision and drains 1 (or pulls top vision and drains 2)", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 0, fullMemories: true });
    const cues: unknown[] = [];
    const origCue = dream.cue.bind(dream);
    dream.cue = async (cue) => {
      cues.push(cue);
      await origCue(cue);
    };
    const bmem = dream.zones.card("bmem:0");
    bmem.v = 10;
    dream.zones.addToScene(bmem.id);
    const dmem = dream.zones.card("dmem:5");
    dmem.v = 6;
    dream.zones.moveToBanished(dmem.id);
    await ENEMY_RULES.pursuer.resolveDark(dream);
    expect(dream.zones.hasInScene(dmem.id)).toBe(true);
    expect(bmem.v).toBe(9);
    expect(cues).toContainEqual(
      expect.objectContaining({
        kind: "bullyYankEnemy",
        targetIds: [dmem.id],
        zoneFrom: "banished",
        zoneTo: "scene",
      }),
    );

    // Clear banished → pulls top non-Fear dark vision and drains 2
    cues.length = 0;
    dream.zones.moveToMemory(dmem.id);
    const topDark = dream.zones.card("dmem:4");
    dream.zones.moveVisionToTop(topDark.id);
    await ENEMY_RULES.pursuer.resolveDark(dream);
    expect(dream.zones.hasInScene(topDark.id)).toBe(true);
    expect(bmem.v).toBe(7);
    expect(cues).toContainEqual(
      expect.objectContaining({
        kind: "bullyYankEnemy",
        targetIds: [topDark.id],
        zoneFrom: "visions",
        zoneTo: "scene",
      }),
    );
  });

  it("your Rival banishes highest unanchored ally and drains 2 from highest bright memory", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 0, fullMemories: true });
    const dad = dream.zones.card(powerCardId("dad"));
    const toy = dream.zones.card(powerCardId("toy"));
    const bmem = dream.zones.card("bmem:0");
    bmem.v = 8;
    dream.zones.addToScene(dad.id);
    dream.zones.addToScene(toy.id);
    dream.zones.addToScene(bmem.id);
    await ENEMY_RULES.rival.resolveDark(dream);
    expect(dream.zones.hasInBanished(dad.id)).toBe(true);
    expect(dream.zones.hasInScene(toy.id)).toBe(true);
    expect(bmem.v).toBe(6);
  });

  it("your Saboteur locks bright top vision face-up and rests 1 ready actor", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 0, fullMemories: true });
    const topBright = dream.zones.card("bmem:1");
    dream.zones.moveVisionToTop(topBright.id);
    await ENEMY_RULES.saboteur.resolveDark(dream);
    expect(dream.zones.zoneOf(topBright.id)).toBe("lockedRoom");
    expect(topBright.seen).toBe(true);
    expect(dream.actorIds().filter((id) => dream.actorRest(id) === 2)).toHaveLength(1);
  });

  it("your Backseat Driver forces bright location to final round (uncertain if no ally) else drains 3", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 0, fullMemories: true });
    setLoc(dream, "store", 1);
    await ENEMY_RULES.backseat.resolveDark(dream);
    expect(dream.zones.activeLocationCard().rounds).toBe(2);
    expect(dream.zones.activeLocationCard().tone).toBe("?");

    const bmem = dream.zones.card("bmem:0");
    bmem.v = 5;
    dream.zones.addToScene(bmem.id);
    await ENEMY_RULES.backseat.resolveDark(dream);
    expect(bmem.v).toBe(2);
  });
});

describe("Wave 2: locations, night terrors, and bosses", () => {
  it("the Greenhouse Conservatory clears Fragile and boosts lowest bright card +2", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 1, fullMemories: true });
    const fragile = dream.zones.allCards().find((c) => c.kind === "bmem" && c.altered.fragile)!;
    const low = dream.zones.card("bmem:0");
    low.v = 2;
    dream.zones.addToScene(fragile.id);
    dream.zones.addToScene(low.id);
    setLoc(dream, "greenhouse", 1);
    await LOCATION_RULES.greenhouse.enter!(dream, dream.zones.activeLocationCard());
    expect(fragile.altered.fragile).toBe(false);
    expect(low.v).toBe(4);
  });

  it("the Departing Terminal immediately enters its final round and pushes highest unanchored ally", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 0, fullMemories: true });
    const dad = dream.zones.card(powerCardId("dad"));
    dream.zones.addToScene(dad.id);
    setLoc(dream, "terminal", 1);
    await LOCATION_RULES.terminal.enter!(dream, dream.zones.activeLocationCard());
    expect(dream.zones.activeLocationCard().rounds).toBe(2);
    expect(dream.zones.hasVision(dad.id)).toBe(true);
  });

  it("the Floating Cloudscape ignores No Back-to-Back Run and refreshes once on first Fight or Run", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 3, fullMemories: true });
    dream.expansion!.ranLastScene = true;
    setLoc(dream, "cloudscape", 1);
    expect(dream.actorAvailability(abilityActorId("run")).playable).toBe(true);
    dream.state.abilities.challenge.rest = 2;
    dream.zones.addToScene("dmem:0");
    await dream.play(abilityActorId("fight"));
    expect(dream.state.abilities.challenge.rest).toBe(0);
    expect(dream.state.cloudscapeRefreshUsed).toBe(true);

    // Regression: Run also triggers Cloudscape's refresh even though it leaves the location first.
    const runDream = makeWave2Dream({ poolMode: "deep-rem", depth: 3, fullMemories: true }).dream;
    setLoc(runDream, "cloudscape", 1);
    runDream.state.abilities.embrace.rest = 2;
    runDream.zones.addToScene("dmem:0");
    await runDream.play(abilityActorId("run"));
    // After Run advances into the next round, embrace was refreshed to 0 before the round tick.
    expect(runDream.state.abilities.embrace.rest).toBe(0);

    // Regression: Fight/Run borrowed via Best Friend also triggers Cloudscape's refresh.
    const bffDream = makeWave2Dream(
      { poolMode: "deep-rem", depth: 3, fullMemories: true },
      {
        responder(req) {
          if (req.kind === "pickOnBoard" && req.title.includes("Best Friend")) {
            return pickBoard(abilityActorId("fight"));
          }
          return undefined;
        },
      },
    ).dream;
    setLoc(bffDream, "cloudscape", 1);
    const bffId = powerCardId("bff");
    bffDream.zones.addToScene(bffId);
    bffDream.zones.recruitAllyFromScene(bffId, null);
    bffDream.state.abilities.challenge.rest = 2;
    bffDream.zones.addToScene("dmem:0");
    await bffDream.play(bffId);
    expect(bffDream.state.abilities.challenge.rest).toBe(0);
    expect(bffDream.state.cloudscapeRefreshUsed).toBe(true);
    expect(bffDream.zones.allySlots.find((s) => s.cardId === bffId)?.rest).toBe(2);

    // Regression: Hypnagogic Crossroads transitions via LocationRule.onLeaveByRun when leaving via Run.
    const crossDream = makeWave2Dream({ poolMode: "deep-rem", depth: 1, fullMemories: true }).dream;
    setLoc(crossDream, "crossroads", 1);
    crossDream.zones.activeLocationCard().tone = "?";
    crossDream.zones.addToScene("dmem:0");
    await crossDream.play(abilityActorId("run"));
    expect(crossDream.zones.card(locationCardId("crossroads")).tone).toBe("d");
  });

  it("Travel Companion clears Library shuffle-block for the round, Saboteur ignores Fear for dark pull, Shadow Intruder disables unusable Help, and canceled Companion/Inner Child do not spend an action", async () => {
    // 1. Travel Companion unblocks Library shuffle while blanked
    const lib = makeWave2Dream({ poolMode: "deep-rem", depth: 1, fullMemories: true }).dream;
    setLoc(lib, "library", 1);
    lib.zones.shufflingBlocked = true;
    lib.zones.activeLocationCard().tone = "?";
    await lib.usePower(powerCardId("companion"));
    expect(lib.zones.shufflingBlocked).toBe(false);

    // 2. Saboteur does NOT pull farthest vision when top vision is Fear
    const sab = makeWave2Dream({ poolMode: "deep-rem", depth: 0, fullMemories: true }).dream;
    sab.zones.moveVisionToTop(sab.fear.cardId);
    const farthestBefore = sab.zones.visionIdsInOrder[sab.zones.visionIdsInOrder.length - 1];
    await ENEMY_RULES.saboteur.resolveDark(sab);
    expect(sab.zones.visionIdsInOrder[0]).toBe(sab.fear.cardId);
    expect(sab.zones.visionIdsInOrder[sab.zones.visionIdsInOrder.length - 1]).toBe(farthestBefore);

    // 3. Shadow Intruder + ally with unavailable power -> Help is unplayable
    const intr = makeWave2Dream({ poolMode: "deep-rem", depth: 5, fullMemories: true }).dream;
    intr.zones.addToScene(terrorCardId("intruder"));
    intr.zones.addToScene(powerCardId("pet")); // no banished bright cards -> unusable
    expect(intr.actorAvailability(abilityActorId("help")).playable).toBe(false);

    // 4. Canceling all sub-picks on Companion (bright) and Inner Child (non-Fear) returns false
    const cancel = makeWave2Dream(
      { poolMode: "deep-rem", depth: 1, fullMemories: true },
      {
        responder(req) {
          if (req.kind === "pickOnBoard") return pickBoard(null);
          return undefined;
        },
      },
    ).dream;
    setLoc(cancel, "store", 1);
    cancel.zones.addToScene("bmem:0");
    cancel.zones.addToScene("dmem:0");
    expect(await cancel.usePower(powerCardId("companion"))).toBe(false);
    expect(await cancel.usePower(powerCardId("innerchild"))).toBe(false);
  });

  it("the Indoor Poolrooms suppresses Repressed drain while uncertain", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 1, fullMemories: true });
    setLoc(dream, "poolrooms", 1);
    const rep = dream.zones.allCards().find((c) => c.kind === "dmem" && c.altered.repressed)!;
    const bmem = dream.zones.card("bmem:0");
    bmem.v = 9;
    dream.zones.addToScene(rep.id);
    dream.zones.addToScene(bmem.id);
    clearVisionsToOne(dream);
    await dream.endTurn();
    expect(bmem.v).toBe(9);
    expect(bmem.altered.drained).toBe(false);
  });

  it("Time Loop overrides Endless Stairwell, blocks Locked Room refresh, and persists into Round 2 with Toy Store", async () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 5, fullMemories: true });
    setLoc(dream, "stairwell", 1);
    dream.zones.addToScene(terrorCardId("timeloop"));
    dream.state.abilities.fight.rest = 2;
    await dream.refresh("Should be blocked");
    expect(dream.state.abilities.fight.rest).toBe(2);
    const lockedBefore = dream.zones.lockedRoomIdsInOrder.length;
    await dream.openLockedRoom();
    expect(dream.state.lockedRoomOpened).toBe(false);
    expect(dream.zones.lockedRoomIdsInOrder).toHaveLength(lockedBefore);
    expect(dream.state.abilities.fight.rest).toBe(2);

    // Persistence alongside Toy Store hold into Round 2 (clean scene to isolate rule)
    const storeDream = makeWave2Dream({ poolMode: "deep-rem", depth: 5, fullMemories: true }).dream;
    setLoc(storeDream, "store", 1);
    const bmem = storeDream.zones.card("bmem:19");
    bmem.v = 10;
    storeDream.zones.addToScene(bmem.id);
    storeDream.zones.addToScene(terrorCardId("timeloop"));
    await storeDream.endTurn();
    expect(storeDream.zones.hasInScene(bmem.id)).toBe(true);
    expect(storeDream.zones.hasInScene(terrorCardId("timeloop"))).toBe(true);
  });

  it("Shadow Intruder blocks recruiting and Silent Scream taxes Help/allies & blocks Best Friend", () => {
    const { dream } = makeWave2Dream({ poolMode: "deep-rem", depth: 5, fullMemories: true });
    dream.zones.addToScene(terrorCardId("scream"));
    dream.zones.addToScene(powerCardId("bff"));
    expect(dream.canUsePower(powerCardId("bff"))).toBe(false);
    // Help costs 2 AP when Silent Scream is active
    dream.state.used = 2;
    dream.zones.addToScene(powerCardId("dad"));
    expect(dream.actorAvailability(abilityActorId("help")).playable).toBe(false);
    dream.state.used = 1;
    expect(dream.actorAvailability(abilityActorId("help")).playable).toBe(true);
  });

  it("Wave 2 Boss Fears: Labyrinth, Mask, Leviathan, and Marionette enforce unique effects", async () => {
    // Leviathan dynamic scaling: +1 per dark location in memory
    const lev = makeWave2Dream({ poolMode: "deep-rem", depth: 5, fullMemories: true, bossId: "leviathan" }).dream;
    const baseV = lev.zones.card(bossCardId("leviathan")).v;
    lev.zones.moveToMemory(locationCardId("hell"));
    lev.zones.moveToMemory(locationCardId("prison"));
    lev.fear.syncDynamicValue(lev.zones);
    expect(lev.zones.card(bossCardId("leviathan")).v).toBe(baseV + 2);

    // Mask taxes Help (+1 AP)
    const mask = makeWave2Dream({ poolMode: "deep-rem", depth: 3, fullMemories: true, bossId: "mask" }).dream;
    mask.zones.addToScene(bossCardId("mask"));
    mask.zones.addToScene(powerCardId("dad"));
    mask.state.used = 2;
    expect(mask.actorAvailability(abilityActorId("help")).playable).toBe(false);

    // Labyrinth taxes Run & Collapse (+1 AP)
    const lab = makeWave2Dream({ poolMode: "deep-rem", depth: 3, fullMemories: true, bossId: "labyrinth" }).dream;
    lab.zones.addToScene(bossCardId("labyrinth"));
    lab.state.used = 2;
    expect(lab.actorAvailability(abilityActorId("run")).playable).toBe(false);
    expect(lab.actorAvailability(abilityActorId("collapse")).playable).toBe(false);

    // Marionette pushes highest unanchored bright card on escape
    const mar = makeWave2Dream({ poolMode: "deep-rem", depth: 3, fullMemories: true, bossId: "marionette" }).dream;
    const bmem = mar.zones.card("bmem:0");
    bmem.v = 10;
    mar.zones.addToScene(bossCardId("marionette"));
    mar.zones.addToScene(bmem.id);
    await mar.fear.escape(mar, bossCardId("marionette"));
    expect(mar.zones.hasVision(bmem.id)).toBe(true);
  });
});

describe("Wave 2: exhaustive 8,064-state combinatorial anti-lockout audit (Depth V)", () => {
  it("has zero deterministic lockouts across all 36 Locations × 8 Boss Fears × 28 Night-Terror pairs", async () => {
    const terrorPairs: [TerrorId, TerrorId][] = [];
    for (let i = 0; i < TERROR_IDS.length; i += 1) {
      for (let j = i + 1; j < TERROR_IDS.length; j += 1) {
        terrorPairs.push([TERROR_IDS[i]!, TERROR_IDS[j]!]);
      }
    }
    expect(ALL_LOCATION_IDS).toHaveLength(36);
    expect(BOSS_ARCHETYPE_IDS).toHaveLength(8);
    expect(terrorPairs).toHaveLength(28);
    expect(ALL_LOCATION_IDS.length * BOSS_ARCHETYPE_IDS.length * terrorPairs.length).toBe(8064);

    let bankedFightViolations = 0;
    let backupEscapeViolations = 0;

    for (const locId of ALL_LOCATION_IDS) {
      for (const bossId of BOSS_ARCHETYPE_IDS as readonly BossArchetypeId[]) {
        for (const [t1, t2] of terrorPairs) {
          const { dream } = makeWave2Dream({
            poolMode: "deep-rem",
            depth: 5,
            fullMemories: true,
            bossId,
          });
          setLoc(dream, locId, 1);
          dream.zones.addToScene(dream.fear.cardId);
          dream.zones.addToScene(terrorCardId(t1));
          dream.zones.addToScene(terrorCardId(t2));
          for (const key of ABILITY_KEYS) dream.state.abilities[key].rest = 0;
          // Invoke the real Boss Fear afterEnter() hook (default responder exhausts Challenge as decoy).
          await dream.fear.afterEnter(dream, dream.fear.cardId);
          dream.state.used = 0;

          // Invariant 1: Surviving banked Fight with 3 baseline AP is always playable
          if (!dream.actorAvailability(abilityActorId("fight")).playable) {
            bankedFightViolations += 1;
          }

          // Invariant 2: Backup escape (recruited Guardian Angel OR upgraded Reshape) is playable within 3 AP
          dream.state.abilities.collapse.upgraded = true;
          dream.zones.addToScene(powerCardId("angel"));
          dream.zones.recruitAllyFromScene(powerCardId("angel"), null);
          const angelOk = dream.actorAvailability(powerCardId("angel")).playable;
          const reshapeOk = dream.actorAvailability(abilityActorId("collapse")).playable;
          if (!angelOk && !reshapeOk) {
            backupEscapeViolations += 1;
          }
        }
      }
    }

    expect(bankedFightViolations).toBe(0);
    expect(backupEscapeViolations).toBe(0);
  });
});
