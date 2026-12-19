import { describe, expect, it } from "vitest";
import { ABILITY_KEYS } from "./abilities";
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
  QUICK_START_MEMORY_RANKS,
  TERROR_IDS,
  TERROR_RULES,
  UNCUT_RANK_MULTISET,
  bossCardId,
  buildExpansionPool,
  isExpansionCardId,
  isUncutRankMultiset,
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

const TEN_MEM_INDICES = {
  bright: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
  dark: [0, 1, 2, 3, 4, 10, 11, 12, 13, 14],
};

const UNCUT_RANKS: MemoryRanks = {
  bright: [...UNCUT_RANK_MULTISET],
  dark: [...UNCUT_RANK_MULTISET],
};

const ALL_CORE_ACTOR_IDS = ABILITY_KEYS.map((key) => abilityActorId(key));

function defaultAnswer(request: DreamChoice): DreamAnswer {
  if (request.kind === "pickOnBoard") {
    const forcedRest =
      request.title.includes("Dark-Place Fatigue") ||
      request.title.includes("choose a ready ability to rest");
    const preferred = forcedRest
      ? (request.candidateIds.find((id) => id === abilityActorId("fight")) ??
        request.candidateIds[0] ??
        null)
      : (request.candidateIds[0] ?? null);
    return pickBoard(preferred);
  }
  if (request.kind === "pickFromFan") return pickFan(request.cardIds[0] ?? null);
  if (request.kind === "chooseOption") return pickOption(request.options[0]?.id ?? null);
  return { kind: "orderCards", cardIds: [...request.cardIds] };
}

function createExpansionDream(
  expansion: ExpansionConfig,
  opts: {
    seed?: number;
    ranks?: MemoryRanks;
    memoryIndices?: { bright: number[]; dark: number[] };
    responder?: (request: DreamChoice) => DreamAnswer | undefined;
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
      const custom = opts.responder?.(request);
      if (custom) return custom;
      return defaultAnswer(request);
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
  if (current === id) return id;
  if (current) dream.zones.moveActiveLocationTo("memory");
  const upcoming = dream.zones.locationIdsInOrder;
  if (!upcoming.includes(id)) throw new Error(`Location ${id} not upcoming`);
  const first = upcoming[0]!;
  if (first !== id) dream.zones.promoteLocation(id, first);
  dream.zones.drawNextLocation();
  return id;
}

function arrangeFirstLocation(
  dream: Dream,
  firstLoc: Parameters<typeof locationCardId>[0],
  secondOk: (secondCardId: string) => boolean = () => true,
): void {
  const id = locationCardId(firstLoc);
  const upcoming = dream.zones.locationIdsInOrder;
  if (!upcoming.includes(id)) throw new Error(`Location ${id} not upcoming`);
  const other = upcoming.find((entry) => entry !== id);
  if (!other) return;
  dream.zones.promoteLocation(id, other);
  for (let guard = 0; guard < upcoming.length + 2; guard++) {
    const order = dream.zones.locationIdsInOrder;
    const second = order[1];
    if (!second || secondOk(second)) return;
    dream.zones.promoteLocation(id, second);
  }
  throw new Error("Could not arrange location order");
}

function stackTopVisions(dream: Dream, ids: string[]): void {
  for (let i = ids.length - 1; i >= 0; i--) {
    const id = ids[i]!;
    if (!dream.zones.hasVision(id)) {
      dream.zones.returnToVisions(id, { shuffle: false, fresh: false });
    }
    dream.zones.moveVisionToTop(id);
  }
}

function finishVisions(dream: Dream): void {
  while (dream.zones.visionCount() > 0) dream.zones.takeFromVisions();
  dream.checkFinalScene();
}

async function revealFearCard(dream: Dream, cardId: string): Promise<void> {
  if (dream.zones.zoneOf(cardId) !== "visions") {
    dream.zones.returnToVisions(cardId, { shuffle: false, fresh: false });
  }
  dream.zones.moveVisionToTop(cardId);
  const taken = dream.takeVision();
  if (!taken) throw new Error("No vision to reveal");
  await dream.revealVision(taken);
}

function restOf(dream: Dream, actorId: string): number {
  return dream.actorRest(actorId);
}

function journalKinds(dream: Dream): string[] {
  return dream.snapshot.journal.map((entry) => entry.kind);
}

function hasCue(events: DreamEvent[], kind: string): boolean {
  return events.some((event) => event.type === "cue" && event.cue.kind === kind);
}

describe("expansion metadata & card ID routing", () => {
  it("keeps base memory arrays intact and exports all 20 bright/dark memories", () => {
    expect(BRIGHT_MEMORIES).toHaveLength(10);
    expect(DARK_MEMORIES).toHaveLength(10);
    expect(EXPANSION_BRIGHT_MEMORIES).toHaveLength(5);
    expect(EXPANSION_DARK_MEMORIES).toHaveLength(5);
    expect(ALL_BRIGHT_MEMORIES).toHaveLength(20);
    expect(ALL_DARK_MEMORIES).toHaveLength(20);
    expect(EXPANSION_BRIGHT_MEMORIES[0]).toBe("Stargazing On A Clear Night");
    expect(EXPANSION_DARK_MEMORIES[4]).toBe("your Burnout");
    expect(ALL_BRIGHT_MEMORIES[15]).toBe("Learning To Fly");
    expect(ALL_BRIGHT_MEMORIES[16]).toBe("Sunday Morning Pancakes");
    expect(ALL_DARK_MEMORIES[19]).toBe("your Sleepless Nights");
  });

  it("keeps the 74-component expansion manifest (33 Wave 1 + 40 Wave 2 + dial) with zero collector copies", () => {
    expect(EXPANSION_CARD_ID_SET.size).toBe(74);
    const playable = [...EXPANSION_CARD_ID_SET].filter((id) => id !== DIAL_CARD_ID);
    expect(playable).toHaveLength(73);
    expect(playable.some((id) => id.includes("#") || id.includes("copy"))).toBe(false);
    expect(LUCIDITY_DIAL_REF.id).toBe(DIAL_CARD_ID);
    expect(LUCIDITY_DIAL_REF.value).toBe(0);
    expect(LUCIDITY_DIAL_REF.text).toContain(
      "1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10",
    );
    for (const id of EXPANSION_CARD_ID_SET) {
      expect(isExpansionCardId(id)).toBe(true);
    }
    for (const copyId of [
      "enemy:collector#copy1",
      "enemy:collector#copy2",
      "enemy:collector#copy99",
    ]) {
      expect(isExpansionCardId(copyId)).toBe(false);
    }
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

  it("exports revised LUCIDITY_DEPTHS metadata with Mode A/B Night Terror counts and summaries", () => {
    expect(LUCIDITY_DEPTHS.map((entry) => entry.depth)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(LUCIDITY_DEPTHS.map((entry) => entry.modeATerrors)).toEqual([0, 1, 2, 3, 4, 4]);
    expect(LUCIDITY_DEPTHS.map((entry) => entry.modeBTerrors)).toEqual([0, 2, 4, 5, 6, 8]);
    const summary = (depth: LucidityDepth) =>
      LUCIDITY_DEPTHS.find((entry) => entry.depth === depth)!.summary;
    expect(summary(0)).toContain("0 Night Terrors");
    expect(summary(0)).toContain("Classic Fear (15 → 17 → 19, or → 21 in Mode B");
    expect(summary(1)).toContain("Repressed");
    expect(summary(1)).toContain("Fragile");
    expect(summary(2)).toContain("Waking Dark Breach");
    expect(summary(2)).toContain("Dark-Place Fatigue");
    expect(summary(3)).toContain("choose 1 ready core ability to rest 1");
    expect(summary(3)).toContain("cannot Run in two consecutive scenes");
    expect(summary(3)).toContain("single highest-value surviving enemy");
    expect(summary(3)).toContain("Reshape bypasses");
    expect(summary(4)).toContain("4* (Mode A) / 6* (Mode B)");
    expect(summary(4)).toContain("unupgraded Embrace and unupgraded Collapse enter rest 3");
    expect(summary(4)).toContain("Ask for Help and Challenge enter rest 3");
    expect(summary(4)).toContain("maximum 2 Fear upgrades");
    expect(summary(5)).toContain("Boss Fear starts at 17");
    expect(summary(5)).toContain("rest 2");
    expect(summary(5)).toContain("every dark card left in the locked room");
    expect(summary(5)).toContain("every dark location's first arrival");
    expect(summary(5)).toContain("rests the chosen ability 2");
    expect(summary(5)).toContain("Dark wins all tied contests");
  });

  it("exports all 8 Boss archetypes (4 Wave 1 + 4 Wave 2) with the shared chosen-rest trigger", () => {
    expect(BOSS_ARCHETYPES.map((boss) => boss.id)).toEqual([...BOSS_ARCHETYPE_IDS]);
    expect(BOSS_ARCHETYPES).toHaveLength(8);
    const byId = Object.fromEntries(BOSS_ARCHETYPES.map((boss) => [boss.id, boss]));
    expect(byId.void!.text).toContain("top non-Fear vision");
    expect(byId.void!.text).toContain("minimum 0");
    expect(byId.void!.text).toContain("Unupgraded Collapse cannot select The Void");
    expect(byId.doppel!.text).toContain("+2 value for each unpacified enemy");
    expect(byId.doppel!.text).toContain("During the dark phase");
    expect(byId.clock!.text).toContain("choose 1 ready core ability to rest 1");
    expect(byId.warden!.text).toContain("five cards deep");
    expect(byId.labyrinth!.text).toContain("shuffle the remaining location deck");
    expect(byId.mask!.text).toContain("Ask for Help costs +1 additional action");
    expect(byId.leviathan!.text).toContain("dark location in your memory");
    expect(byId.marionette!.text).toContain("drifts farthest from you");
  });

  it("exports the canonical Uncut rank multiset and Quick-Start ranks", () => {
    expect(UNCUT_RANK_MULTISET).toHaveLength(15);
    expect(UNCUT_RANK_MULTISET.reduce((total, value) => total + value, 0)).toBe(83);
    expect(UNCUT_RANK_MULTISET.filter((value) => value >= 8)).toHaveLength(5);
    expect(UNCUT_RANK_MULTISET.filter((value) => value <= 5)).toHaveLength(8);
    expect(UNCUT_RANK_MULTISET).toEqual([1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10]);

    expect(QUICK_START_MEMORY_RANKS).toHaveLength(15);
    expect(QUICK_START_MEMORY_RANKS.slice(0, 10)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(QUICK_START_MEMORY_RANKS.slice(10)).toEqual([2, 4, 5, 8, 9]);

    expect(isUncutRankMultiset(UNCUT_RANK_MULTISET)).toBe(true);
    expect(isUncutRankMultiset([...UNCUT_RANK_MULTISET].reverse())).toBe(true);
    expect(isUncutRankMultiset([1, 2, 3])).toBe(false);
    expect(isUncutRankMultiset([1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 9])).toBe(false);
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
      lockedRoomSize: 4,
      fearCrumbleAt: 4,
      upgradeCap: 3,
      darkPlaceFatigueUsed: false,
      breachLimit: 2,
    });
    expect(exp.dream.snapshot.expansion?.memoryBrightIndices).toHaveLength(10);
    expect(exp.dream.snapshot.expansion?.memoryDarkIndices).toHaveLength(10);
    expect(exp.dream.snapshot.cards[bossCardId("clock")]?.isExpansion).toBe(true);
    expect(exp.dream.snapshot.cards[powerCardId("dad")]?.isExpansion).toBeUndefined();
  });

  it("sampleExpansionMemories returns 10 distinct indices in 0..19 or all 15/20 for uncut Mode B", () => {
    const sampled = sampleExpansionMemories(createRandom(7), "dream-weave");
    expect(sampled.brightIndices).toHaveLength(10);
    expect(sampled.darkIndices).toHaveLength(10);
    expect(new Set(sampled.brightIndices).size).toBe(10);
    expect(new Set(sampled.darkIndices).size).toBe(10);
    for (const idx of [...sampled.brightIndices, ...sampled.darkIndices]) {
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThanOrEqual(19);
    }

    const uncut15 = sampleExpansionMemories(createRandom(7), "deep-rem", 15);
    expect(uncut15.brightIndices).toHaveLength(15);
    expect(uncut15.darkIndices).toHaveLength(15);

    const uncut20 = sampleExpansionMemories(createRandom(7), "deep-rem", true);
    expect(uncut20.brightIndices).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(uncut20.darkIndices).toEqual(Array.from({ length: 20 }, (_, i) => i));

    const modeACannotUncut = sampleExpansionMemories(createRandom(7), "dream-weave", true);
    expect(modeACannotUncut.brightIndices).toHaveLength(10);
  });
});

describe("dual-mode pool builder & locked room", () => {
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
      expect(new Set(pool.brightIndices).size).toBe(10);
      expect(new Set(pool.darkIndices).size).toBe(10);
      expect(pool.locationIds).toHaveLength(15);
      expect(pool.locationIds.filter((id) => LOCATION_RULES[id].tone === "b")).toHaveLength(7);
      expect(pool.locationIds.filter((id) => LOCATION_RULES[id].tone === "d")).toHaveLength(7);
      expect(pool.locationIds.filter((id) => LOCATION_RULES[id].tone === "?")).toHaveLength(1);
      expect(pool.terrorIds).toHaveLength(expectedTerrors[depth]);
      if (depth < 3) expect(pool.bossId).toBeNull();
      else expect(pool.bossId).not.toBeNull();
    }

    expect(
      buildExpansionPool(
        { poolMode: "dream-weave", depth: 2, bossId: "clock" },
        createRandom(5),
      ).bossId,
    ).toBeNull();
    expect(
      buildExpansionPool(
        { poolMode: "dream-weave", depth: 3, bossId: "clock" },
        createRandom(5),
      ).bossId,
    ).toBe("clock");
  });

  it("Mode B (deep-rem) uses all 16/16/36 cards, terrors 0/2/4/5/6/8 (stratified 1:1), and 15+15 / 20+20 memories", () => {
    const expectedTerrors = [0, 2, 4, 5, 6, 8];
    for (const depth of [0, 1, 2, 3, 4, 5] as LucidityDepth[]) {
      const pool = buildExpansionPool({ poolMode: "deep-rem", depth }, createRandom(9 + depth));
      expect(pool.allyIds).toHaveLength(16);
      expect(pool.enemyIds).toHaveLength(16);
      expect(pool.locationIds).toHaveLength(36);
      expect(pool.terrorIds).toHaveLength(expectedTerrors[depth]!);
      expect(new Set(pool.terrorIds).size).toBe(expectedTerrors[depth]);
      if (expectedTerrors[depth]! % 2 === 0 && expectedTerrors[depth]! > 0) {
        const enemyContest = pool.terrorIds.filter((id) => TERROR_RULES[id].contestIndex === 0);
        const memContest = pool.terrorIds.filter((id) => TERROR_RULES[id].contestIndex === 1);
        expect(enemyContest).toHaveLength(expectedTerrors[depth]! / 2);
        expect(memContest).toHaveLength(expectedTerrors[depth]! / 2);
      }
      expect(pool.brightIndices).toHaveLength(10);
      expect(pool.darkIndices).toHaveLength(10);
      if (depth === 5) expect([...pool.terrorIds].sort()).toEqual([...TERROR_IDS].sort());
      if (depth < 3) expect(pool.bossId).toBeNull();
      else expect(pool.bossId).not.toBeNull();
    }

    const ignoredBoss = buildExpansionPool(
      { poolMode: "deep-rem", depth: 1, bossId: "void" },
      createRandom(9),
    );
    expect(ignoredBoss.bossId).toBeNull();

    const uncut = buildExpansionPool(
      { poolMode: "deep-rem", depth: 5, fullMemories: true, bossId: "warden" },
      createRandom(9),
    );
    expect(uncut.brightIndices).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(uncut.darkIndices).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(uncut.allyIds).toHaveLength(16);
    expect(uncut.enemyIds).toHaveLength(16);
    expect(uncut.locationIds).toHaveLength(36);
    expect(uncut.terrorIds).toHaveLength(8);
    expect(uncut.bossId).toBe("warden");
    const visionCount =
      uncut.brightIndices.length +
      uncut.darkIndices.length +
      uncut.allyIds.length +
      uncut.enemyIds.length +
      uncut.terrorIds.length +
      1;
    expect(visionCount).toBe(81);
  });

  it("deals locked-room cards of the Wave 2 sizes with only the first card face-up", () => {
    const cases: {
      label: string;
      config: ExpansionConfig;
      opts: { ranks?: MemoryRanks; memoryIndices?: { bright: number[]; dark: number[] } };
      expected: number;
    }[] = [
      {
        label: "Mode A Depth 0",
        config: { poolMode: "dream-weave", depth: 0 },
        opts: { ranks: BASE_RANKS },
        expected: 3,
      },
      {
        label: "Mode A Depth II",
        config: { poolMode: "dream-weave", depth: 2 },
        opts: { ranks: BASE_RANKS },
        expected: 4,
      },
      {
        label: "Mode B 10+10 Depth 0",
        config: { poolMode: "deep-rem", depth: 0 },
        opts: { ranks: BASE_RANKS, memoryIndices: TEN_MEM_INDICES },
        expected: 4,
      },
      {
        label: "Mode B 10+10 Depth II",
        config: { poolMode: "deep-rem", depth: 2 },
        opts: { ranks: BASE_RANKS, memoryIndices: TEN_MEM_INDICES },
        expected: 6,
      },
      {
        label: "Mode B 15+15 Depth 0",
        config: { poolMode: "deep-rem", depth: 0, memoryCount: 15 },
        opts: { ranks: UNCUT_RANKS },
        expected: 5,
      },
      {
        label: "Mode B 15+15 Depth II",
        config: { poolMode: "deep-rem", depth: 2, memoryCount: 15 },
        opts: { ranks: UNCUT_RANKS },
        expected: 7,
      },
      {
        label: "Mode B 20+20 Uncut Depth 0",
        config: { poolMode: "deep-rem", depth: 0, fullMemories: true },
        opts: {},
        expected: 6,
      },
      {
        label: "Mode B 20+20 Uncut Depth II",
        config: { poolMode: "deep-rem", depth: 2, fullMemories: true },
        opts: {},
        expected: 8,
      },
    ];

    for (const entry of cases) {
      const { dream } = createExpansionDream(entry.config, entry.opts);
      const room = dream.zones.lockedRoomCards();
      expect(room, entry.label).toHaveLength(entry.expected);
      expect(room[0]?.seen, `${entry.label} first face-up`).toBe(true);
      expect(room.slice(1).every((card) => !card.seen), `${entry.label} rest face-down`).toBe(true);
      expect(dream.snapshot.expansion?.lockedRoomSize, entry.label).toBe(entry.expected);
    }
  });

  it("ignores explicit bossId below Depth III in Dream and replaces Classic Fear only at III+", () => {
    for (const poolMode of ["dream-weave", "deep-rem"] as const) {
      for (const depth of [0, 1, 2] as LucidityDepth[]) {
        const { dream } = createExpansionDream(
          { poolMode, depth, bossId: "clock" },
          poolMode === "deep-rem" ? { memoryIndices: TEN_MEM_INDICES } : {},
        );
        expect(dream.expansion?.bossId).toBeNull();
        expect(dream.snapshot.expansion?.bossId).toBeNull();
        expect(dream.zones.allCards().some((card) => card.id === bossCardId("clock"))).toBe(false);
        expect(dream.zones.allCards().some((card) => card.id === FEAR_CARD_ID)).toBe(true);
        expect(dream.fear.cardId).toBe(FEAR_CARD_ID);
      }
    }

    const bossDream = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "clock" },
      { memoryIndices: TEN_MEM_INDICES },
    ).dream;
    expect(bossDream.expansion?.bossId).toBe("clock");
    expect(bossDream.zones.allCards().some((card) => card.id === bossCardId("clock"))).toBe(true);
    expect(bossDream.zones.allCards().some((card) => card.id === FEAR_CARD_ID)).toBe(false);
    expect(bossDream.fear.cardId).toBe(bossCardId("clock"));
    expect(bossDream.snapshot.fear.maxAppearances).toBe(5);
  });
});

describe("fear lifecycle: values, crumble, upgrades, boss exhaust", () => {
  it("Classic Fear grows 15/17/19 and crumbles on the 4th appearance in Mode A, 5th in Mode B", async () => {
    for (const mode of ["dream-weave", "deep-rem"] as const) {
      const { dream } = createExpansionDream(
        { poolMode: mode, depth: 0 },
        mode === "deep-rem" ? { memoryIndices: TEN_MEM_INDICES } : {},
      );
      const crumbleAt = mode === "dream-weave" ? 4 : 5;
      expect(dream.expansion?.fearCrumbleAt).toBe(crumbleAt);
      expect(dream.fear.maxAppearances).toBe(crumbleAt);
      const values: number[] = [];
      for (let appearance = 1; appearance < crumbleAt; appearance++) {
        await revealFearCard(dream, FEAR_CARD_ID);
        expect(dream.zones.hasInScene(FEAR_CARD_ID)).toBe(true);
        values.push(dream.zones.card(FEAR_CARD_ID).v);
      }
      expect(values).toEqual(crumbleAt === 4 ? [15, 17, 19] : [15, 17, 19, 21]);
      await revealFearCard(dream, FEAR_CARD_ID);
      expect(dream.zones.hasInBanished(FEAR_CARD_ID)).toBe(true);
      expect(dream.fear.appearances).toBe(crumbleAt);
      expect(journalKinds(dream)).toContain("fear_crumble");
    }
  });

  it("Boss Fear at Depth III uses 15/17/19 (Mode A, 4th crumble) and 15/17/19/21 (Mode B, 5th crumble)", async () => {
    for (const mode of ["dream-weave", "deep-rem"] as const) {
      const { dream } = createExpansionDream(
        { poolMode: mode, depth: 3, bossId: "warden" },
        mode === "deep-rem" ? { memoryIndices: TEN_MEM_INDICES } : {},
      );
      const wardenId = bossCardId("warden");
      const crumbleAt = mode === "dream-weave" ? 4 : 5;
      const values: number[] = [];
      for (let appearance = 1; appearance < crumbleAt; appearance++) {
        await revealFearCard(dream, wardenId);
        expect(dream.zones.hasInScene(wardenId)).toBe(true);
        values.push(dream.zones.card(wardenId).v);
      }
      expect(values).toEqual(crumbleAt === 4 ? [15, 17, 19] : [15, 17, 19, 21]);
      await revealFearCard(dream, wardenId);
      expect(dream.zones.hasInBanished(wardenId)).toBe(true);
    }
  });

  it("Depth V Boss Fear starts at 17 and grows 17→19→21 (Mode B →23) with the same crumble threshold", async () => {
    for (const mode of ["dream-weave", "deep-rem"] as const) {
      const { dream } = createExpansionDream(
        { poolMode: mode, depth: 5, bossId: "warden" },
        mode === "deep-rem" ? { memoryIndices: TEN_MEM_INDICES } : {},
      );
      const wardenId = bossCardId("warden");
      expect(dream.zones.card(wardenId).v).toBe(17);
      const crumbleAt = mode === "dream-weave" ? 4 : 5;
      const values: number[] = [];
      for (let appearance = 1; appearance < crumbleAt; appearance++) {
        await revealFearCard(dream, wardenId);
        expect(dream.zones.hasInScene(wardenId)).toBe(true);
        values.push(dream.zones.card(wardenId).v);
      }
      expect(values).toEqual(crumbleAt === 4 ? [17, 19, 21] : [17, 19, 21, 23]);
      await revealFearCard(dream, wardenId);
      expect(dream.zones.hasInBanished(wardenId)).toBe(true);
      expect(dream.fear.appearances).toBe(crumbleAt);
    }
  });

  it("caps Fear upgrades at 3 below Depth IV and 2 at Depth IV+, awarding on successful escapes after 3+ appearances", async () => {
    const cases: { depth: LucidityDepth; cap: number }[] = [
      { depth: 0, cap: 3 },
      { depth: 3, cap: 3 },
      { depth: 4, cap: 2 },
      { depth: 5, cap: 2 },
    ];
    for (const entry of cases) {
      const { dream } = createExpansionDream(
        { poolMode: "deep-rem", depth: entry.depth, bossId: "warden" },
        { memoryIndices: TEN_MEM_INDICES },
      );
      const fearId = entry.depth >= 3 ? bossCardId("warden") : FEAR_CARD_ID;
      expect(dream.expansion?.upgradeCap).toBe(entry.cap);
      expect(dream.fear.maxUpgrades).toBe(entry.cap);
      dream.fear.appearances = 5;
      for (let index = 0; index < entry.cap + 1; index++) {
        await dream.fear.escape(dream, fearId);
      }
      expect(dream.fear.upgradesEarned).toBe(entry.cap);
      expect(dream.fear.pendingUpgrades).toBe(entry.cap);
      expect(dream.snapshot.expansion?.upgradesEarned).toBe(entry.cap);
    }
  });

  it("Early Lucid Spark grants one chosen ability upgrade at Depths 0–III while keeping the total upgrade cap", async () => {
    const low = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "chooseOption" && request.title.includes("Lucid Spark")) {
            return pickOption("embrace");
          }
          return undefined;
        },
      },
    );
    arrangeFirstLocation(low.dream, "store");
    stackTopVisions(low.dream, ["bmem:0", "bmem:1", "bmem:2"]);
    await low.dream.start();
    expect(low.dream.state.abilities.embrace.upgraded).toBe(true);
    expect(low.dream.fear.upgradesEarned).toBe(1);

    for (let index = 0; index < 4; index += 1) {
      await low.dream.fear.escape(low.dream, FEAR_CARD_ID);
    }
    expect(low.dream.fear.upgradesEarned).toBe(3);

    const high = createExpansionDream(
      { poolMode: "deep-rem", depth: 4 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    arrangeFirstLocation(high.dream, "store");
    stackTopVisions(high.dream, ["bmem:0", "bmem:1", "bmem:2"]);
    await high.dream.start();
    expect(high.choices.some((choice) => choice.title.includes("Lucid Spark"))).toBe(false);
    expect(high.dream.fear.upgradesEarned).toBe(0);
  });

  it("Boss appearance exhaust is player-chosen rest 1 at Depth III and rest 2 at Depth V", async () => {
    for (const entry of [
      { depth: 3 as LucidityDepth, rest: 1 },
      { depth: 5 as LucidityDepth, rest: 2 },
    ]) {
      let promptTitle = "";
      let candidates: string[] = [];
      const { dream, choices } = createExpansionDream(
        { poolMode: "deep-rem", depth: entry.depth, bossId: "warden" },
        {
          memoryIndices: TEN_MEM_INDICES,
          responder(request) {
            if (request.kind === "pickOnBoard" && request.title.includes("The Warden")) {
              promptTitle = request.title;
              candidates = [...request.candidateIds];
              return pickBoard(abilityActorId("challenge"));
            }
            return undefined;
          },
        },
      );
      const wardenId = bossCardId("warden");
      await revealFearCard(dream, wardenId);
      expect(choices.some((choice) => choice.title.includes("The Warden"))).toBe(true);
      expect(promptTitle).toContain(`choose a ready ability to rest ${entry.rest}`);
      expect([...candidates].sort()).toEqual([...ALL_CORE_ACTOR_IDS].sort());
      expect(restOf(dream, abilityActorId("challenge"))).toBe(entry.rest);
      expect(restOf(dream, abilityActorId("fight"))).toBe(0);
    }
  });
});

describe("Depth I & II modifiers", () => {
  it("Depth I Mode A marks 3 Repressed dark and 3 Fragile bright memories; reset preserves flags; Repressed resists unupgraded tools", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "dream-weave", depth: 1 },
      { ranks: BASE_RANKS },
    );
    const bright = dream.zones.allCards().filter((card) => card.kind === "bmem");
    const dark = dream.zones.allCards().filter((card) => card.kind === "dmem");
    expect(bright).toHaveLength(10);
    expect(dark).toHaveLength(10);
    const fragile = bright.filter((card) => card.altered.fragile);
    const repressed = dark.filter((card) => card.altered.repressed);
    expect(fragile).toHaveLength(3);
    expect(repressed).toHaveLength(3);
    expect(fragile.every((card) => card.orig.v >= 8)).toBe(true);
    expect(repressed.every((card) => card.orig.v >= 8)).toBe(true);

    const rep = repressed[0]!;
    const frag = fragile[0]!;
    dream.zones.resetCard(rep.id);
    dream.zones.resetCard(frag.id);
    expect(rep.altered.repressed).toBe(true);
    expect(frag.altered.fragile).toBe(true);

    dream.zones.addToScene(rep.id);
    expect(dream.actorAvailability(abilityActorId("embrace")).playable).toBe(false);
    expect(dream.canUsePower(powerCardId("toy"))).toBe(false);
    dream.state.abilities.embrace.upgraded = true;
    expect(dream.actorAvailability(abilityActorId("embrace")).playable).toBe(true);
  });

  it("Depth I extended 15+15 Mode B marks 5 Repressed and 5 Fragile from the 15-rank multiset", () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 1, memoryCount: 15 },
      { ranks: UNCUT_RANKS },
    );
    expect(dream.snapshot.expansion?.fullMemories).toBe(true);
    expect(dream.snapshot.expansion?.memoryCount).toBe(15);
    expect(dream.snapshot.expansion?.memoryBrightIndices).toHaveLength(15);
    expect(dream.snapshot.expansion?.memoryDarkIndices).toHaveLength(15);
    const bright = dream.zones.allCards().filter((card) => card.kind === "bmem");
    const dark = dream.zones.allCards().filter((card) => card.kind === "dmem");
    expect(bright).toHaveLength(15);
    expect(dark).toHaveLength(15);
    expect(bright.filter((card) => card.altered.fragile)).toHaveLength(5);
    expect(dark.filter((card) => card.altered.repressed)).toHaveLength(5);
    expect(bright.every((card) => card.altered.fragile === (card.orig.v >= 8))).toBe(true);
    expect(dark.every((card) => card.altered.repressed === (card.orig.v >= 8))).toBe(true);
  });

  it("Repressed drains 2 from the highest unanchored bright card, then banishes a bright memory", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 1 },
      { ranks: BASE_RANKS, memoryIndices: TEN_MEM_INDICES },
    );
    const dark = dream.zones.allCards().find((card) => card.kind === "dmem" && card.altered.repressed)!;
    const brights = dream.zones
      .allCards()
      .filter((card) => card.kind === "bmem" && !card.altered.fragile);
    const victim = brights[0]!;
    const anchored = brights[1]!;
    victim.v = 9;
    anchored.v = 10;
    anchored.altered.anchored = true;
    moveToActiveLocation(dream, "court");
    dream.zones.addToScene(dark.id);
    dream.zones.addToScene(victim.id);
    dream.zones.addToScene(anchored.id);
    finishVisions(dream);

    await dream.endTurn();
    expect(victim.v).toBe(7);
    expect(victim.altered.drained).toBe(true);
    expect(dream.zones.hasInBanished(victim.id)).toBe(true);
    expect(anchored.v).toBe(10);
    expect(dream.zones.hasInBanished(anchored.id)).toBe(false);
    expect(journalKinds(dream)).toContain("repressed_drain");
  });

  it("Fragile loses 2 when an enemy acts unless anchored", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 1 },
      { memoryIndices: TEN_MEM_INDICES, ranks: BASE_RANKS },
    );
    const fragile = dream.zones.card("bmem:12");
    const anchored = dream.zones.card("bmem:13");
    expect(fragile.altered.fragile).toBe(true);
    expect(anchored.altered.fragile).toBe(true);
    fragile.v = 8;
    anchored.v = 8;
    anchored.altered.anchored = true;
    dream.zones.addToScene(fragile.id);
    dream.zones.addToScene(anchored.id);
    dream.zones.addToScene(enemyCardId("roommate"));
    moveToActiveLocation(dream, "court");
    finishVisions(dream);

    await dream.endTurn();
    expect(fragile.v).toBe(6);
    expect(fragile.altered.drained).toBe(true);
    expect(anchored.v).toBe(8);
    expect(anchored.altered.drained).toBe(false);
    expect(anchored.altered.anchored).toBe(false);
    expect(journalKinds(dream)).toContain("fragile_drain");
  });

  it("Depth II–IV Waking Dark Breach moves up to two highest-value dark locked cards; Depth V moves all", async () => {
    for (const depth of [2, 3, 4, 5] as LucidityDepth[]) {
      const { dream } = createExpansionDream(
        { poolMode: "deep-rem", depth, bossId: "warden" },
        { memoryIndices: TEN_MEM_INDICES },
      );
      for (const id of dream.zones.lockedRoomIdsInOrder) dream.zones.moveToMemory(id);
      dream.zones.card("dmem:10").v = 9;
      dream.zones.card("dmem:11").v = 4;
      dream.zones.card("dmem:12").v = 7;
      const terror = dream.zones.allCards().find((card) => card.kind === "terror")!;
      terror.v = 5;
      const enemy = dream.zones.card(enemyCardId("roommate"));
      enemy.v = 2;
      const ally = dream.zones.card(powerCardId("dad"));
      dream.zones.lockInRoom("dmem:10", false);
      dream.zones.lockInRoom("dmem:11", false);
      dream.zones.lockInRoom("dmem:12", false);
      dream.zones.lockInRoom(terror.id, false);
      dream.zones.lockInRoom(enemy.id, false);
      dream.zones.lockInRoom(ally.id, false);
      finishVisions(dream);
      await dream.start();

      const limit = depth >= 5 ? 5 : 3;
      expect(dream.expansion?.breachLimit).toBe(depth >= 5 ? "all" : 3);
      expect(dream.snapshot.expansion?.breachActive).toBe(true);
      expect(dream.zones.hasInMemory("dmem:12")).toBe(true);
      expect(dream.zones.hasInMemory(ally.id)).toBe(false);
      expect(dream.zones.zoneOf(ally.id)).toBe("lockedRoom");
      if (limit === 5) {
        expect(dream.zones.hasInMemory("dmem:10")).toBe(true);
        expect(dream.zones.hasInMemory("dmem:11")).toBe(true);
        expect(dream.zones.hasInMemory(terror.id)).toBe(true);
        expect(dream.zones.hasInMemory(enemy.id)).toBe(true);
        expect(dream.zones.lockedRoomIdsInOrder).toEqual([ally.id]);
      } else {
        expect(dream.zones.hasInMemory("dmem:10")).toBe(true);
        expect(dream.zones.hasInMemory(terror.id)).toBe(true);
        expect(dream.zones.hasInMemory("dmem:11")).toBe(false);
        expect(dream.zones.hasInMemory(enemy.id)).toBe(false);
        expect(dream.zones.zoneOf("dmem:11")).toBe("lockedRoom");
        expect(dream.zones.zoneOf(enemy.id)).toBe("lockedRoom");
      }
      expect(journalKinds(dream).filter((kind) => kind === "waking_dark_breach")).toHaveLength(
        limit,
      );
    }
  });

  it("Dark-Place Fatigue triggers on the first dark location in Mode A (first 2 in Mode B) at Depth II–IV and never on bright or uncertain arrivals", async () => {
    const darkDream = createExpansionDream(
      { poolMode: "deep-rem", depth: 2 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Dark-Place Fatigue")) {
            return pickBoard(abilityActorId("challenge"));
          }
          return undefined;
        },
      },
    );
    arrangeFirstLocation(
      darkDream.dream,
      "court",
      (second) => darkDream.dream.zones.card(second).tone === "d",
    );
    stackTopVisions(darkDream.dream, ["bmem:0", "bmem:1", "bmem:2", "bmem:3"]);
    await darkDream.dream.start();
    expect(
      darkDream.choices.filter(
        (choice) => choice.kind === "pickOnBoard" && choice.title === "Dark-Place Fatigue: choose a ready ability to rest 1.",
      ),
    ).toHaveLength(1);
    expect(restOf(darkDream.dream, abilityActorId("challenge"))).toBe(1);
    expect(darkDream.dream.expansion?.darkPlaceFatigueUsed).toBe(true);
    expect(darkDream.dream.snapshot.expansion?.darkPlaceFatigueUsed).toBe(true);

    await darkDream.dream.play(abilityActorId("run"));
    const fatigueTitles = darkDream.choices.filter(
      (choice) => choice.kind === "pickOnBoard" && choice.title.includes("Dark-Place Fatigue"),
    );
    expect(fatigueTitles).toHaveLength(2);
    expect(darkDream.dream.expansion?.darkPlaceFatigueCount).toBe(2);

    const brightDream = createExpansionDream(
      { poolMode: "deep-rem", depth: 2 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    arrangeFirstLocation(brightDream.dream, "store");
    stackTopVisions(brightDream.dream, ["bmem:0", "bmem:1", "bmem:2"]);
    await brightDream.dream.start();
    expect(
      brightDream.choices.some((choice) => choice.title.includes("Dark-Place Fatigue")),
    ).toBe(false);
    expect(brightDream.dream.expansion?.darkPlaceFatigueUsed).toBe(false);

    const dormDream = createExpansionDream(
      { poolMode: "deep-rem", depth: 2 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    arrangeFirstLocation(dormDream.dream, "dorm");
    stackTopVisions(dormDream.dream, ["dmem:0", "dmem:1", "dmem:2", "dmem:3", "dmem:4"]);
    await dormDream.dream.start();
    expect(dormDream.choices.some((choice) => choice.title.includes("Dark-Place Fatigue"))).toBe(false);
    expect(dormDream.dream.expansion?.darkPlaceFatigueUsed).toBe(false);
    expect(dormDream.dream.zones.activeLocationCard().tone).toBe("d");
  });

  it("Depth V Dark-Place Fatigue triggers on every dark location's first arrival but not on the same location's return", async () => {
    const { dream, choices } = createExpansionDream(
      { poolMode: "deep-rem", depth: 5, bossId: "warden" },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Dark-Place Fatigue")) {
            const challenge = abilityActorId("challenge");
            return pickBoard(
              request.candidateIds.includes(challenge) ? challenge : request.candidateIds[0] ?? null,
            );
          }
          return undefined;
        },
      },
    );
    arrangeFirstLocation(dream, "court", (second) => dream.zones.card(second).tone === "d");
    stackTopVisions(dream, ["bmem:0", "bmem:1", "bmem:2", "bmem:3"]);
    await dream.start();
    expect(choices.filter((choice) => choice.title.includes("Dark-Place Fatigue"))).toHaveLength(1);
    expect(restOf(dream, abilityActorId("challenge"))).toBe(2);

    await dream.play(abilityActorId("run"));
    expect(choices.filter((choice) => choice.title.includes("Dark-Place Fatigue"))).toHaveLength(2);

    const returnDream = createExpansionDream(
      { poolMode: "deep-rem", depth: 5, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    arrangeFirstLocation(returnDream.dream, "court");
    stackTopVisions(returnDream.dream, ["bmem:0", "bmem:1", "bmem:2", "bmem:3"]);
    await returnDream.dream.start();
    expect(
      returnDream.choices.filter((choice) => choice.title.includes("Dark-Place Fatigue")),
    ).toHaveLength(1);
    await returnDream.dream.endTurn();
    expect(
      returnDream.choices.filter((choice) => choice.title.includes("Dark-Place Fatigue")),
    ).toHaveLength(1);
  });

  it("resolves Hell extraReveal before Dark-Place Fatigue, and Dark-Place Fatigue before a dark location's On Arrival", async () => {
    let sceneSizeAtFatigue = -1;
    let hellRef!: Dream;
    const hell = createExpansionDream(
      { poolMode: "deep-rem", depth: 2 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Dark-Place Fatigue")) {
            sceneSizeAtFatigue = hellRef.zones.sceneIdsInOrder.length;
            return pickBoard(abilityActorId("challenge"));
          }
          return undefined;
        },
      },
    );
    hellRef = hell.dream;
    arrangeFirstLocation(hellRef, "hell");
    stackTopVisions(hellRef, [
      "bmem:0",
      "bmem:1",
      "bmem:2",
      "bmem:3",
      "bmem:4",
      powerCardId("dad"),
      powerCardId("mom"),
    ]);
    await hellRef.start();
    expect(sceneSizeAtFatigue).toBe(7);
    expect(restOf(hellRef, abilityActorId("challenge"))).toBe(1);

    const work = createExpansionDream(
      { poolMode: "deep-rem", depth: 2 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Dark-Place Fatigue")) {
            return pickBoard(abilityActorId("challenge"));
          }
          return undefined;
        },
      },
    );
    arrangeFirstLocation(work.dream, "work");
    stackTopVisions(work.dream, ["bmem:0", "bmem:1", "bmem:2", "bmem:3", "bmem:4"]);
    await work.dream.start();
    const kinds = journalKinds(work.dream);
    const fatigueIndex = kinds.indexOf("dark_place_fatigue");
    const enterIndex = kinds.indexOf("loc_work_drain");
    expect(fatigueIndex).toBeGreaterThanOrEqual(0);
    expect(enterIndex).toBeGreaterThan(fatigueIndex);
  });
});

describe("Depth III–V modifiers", () => {
  it("Depth III blocks running in consecutive scenes and clears the restriction after a non-Run scene", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    arrangeFirstLocation(dream, "store", (second) => second === locationCardId("court"));
    stackTopVisions(dream, ["bmem:0", "bmem:1", "bmem:2", "bmem:3"]);
    dream.zones.drawNextLocation();
    expect(dream.zones.activeLocationId).toBe(locationCardId("store"));

    await dream.play(abilityActorId("run"));
    expect(dream.snapshot.expansion?.ranLastScene).toBe(true);
    expect(dream.zones.activeLocationId).toBe(locationCardId("court"));
    dream.state.abilities.run.rest = 0;
    const runAvailability = dream.actorAvailability(abilityActorId("run"));
    expect(runAvailability.playable).toBe(false);
    expect(runAvailability.whyNot).toContain("Run two scenes in a row");

    await dream.endTurn();
    expect(dream.snapshot.expansion?.ranLastScene).toBe(false);
  });

  it("Depth III Post-Dark Collapse resolves only the single highest surviving enemy for unupgraded Collapse, then drains Fragile with no ally shove", async () => {
    const { dream, events } = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "court");
    const fragile = dream.zones.card("bmem:12");
    const partner = dream.zones.card(enemyCardId("partner"));
    const roommate = dream.zones.card(enemyCardId("roommate"));
    const dad = dream.zones.card(powerCardId("dad"));
    fragile.v = 8;
    partner.v = 4;
    roommate.v = 2;
    dream.zones.addToScene(fragile.id);
    dream.zones.addToScene(partner.id);
    dream.zones.addToScene(roommate.id);
    dream.zones.addToScene(dad.id);
    finishVisions(dream);

    await dream.play(abilityActorId("collapse"));
    const kinds = journalKinds(dream);
    expect(kinds).toContain("enemy_partner_drain");
    expect(kinds).not.toContain("enemy_roommate_shuffle");
    expect(kinds).not.toContain("ally_drifts_away");
    expect(hasCue(events, "enemyShove")).toBe(false);
    expect(fragile.v).toBe(4);
    expect(fragile.altered.drained).toBe(true);
    expect(["memory", "banished"]).toContain(dream.zones.zoneOf(dad.id));
  });

  it("Depth III Reshape bypasses Post-Dark Collapse, and depths below III never trigger it", async () => {
    const reshape = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "warden" },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Banish which card")) {
            return pickBoard(powerCardId("dad"));
          }
          return undefined;
        },
      },
    );
    moveToActiveLocation(reshape.dream, "court");
    const fragile = reshape.dream.zones.card("bmem:12");
    const partner = reshape.dream.zones.card(enemyCardId("partner"));
    const dad = reshape.dream.zones.card(powerCardId("dad"));
    fragile.v = 8;
    partner.v = 4;
    reshape.dream.state.abilities.collapse.upgraded = true;
    reshape.dream.zones.addToScene(fragile.id);
    reshape.dream.zones.addToScene(partner.id);
    reshape.dream.zones.addToScene(dad.id);
    finishVisions(reshape.dream);

    await reshape.dream.play(abilityActorId("collapse"));
    const reshapeKinds = journalKinds(reshape.dream);
    expect(reshapeKinds).not.toContain("enemy_partner_drain");
    expect(fragile.v).toBe(8);
    expect(reshape.dream.zones.hasInMemory(partner.id)).toBe(true);
    expect(reshape.dream.zones.hasInBanished(dad.id)).toBe(true);

    const low = createExpansionDream(
      { poolMode: "deep-rem", depth: 2 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(low.dream, "court");
    const lowPartner = low.dream.zones.card(enemyCardId("partner"));
    const lowBmem = low.dream.zones.card("bmem:0");
    lowPartner.v = 4;
    lowBmem.v = 5;
    low.dream.zones.addToScene(lowPartner.id);
    low.dream.zones.addToScene(lowBmem.id);
    finishVisions(low.dream);
    await low.dream.play(abilityActorId("collapse"));
    expect(journalKinds(low.dream)).not.toContain("enemy_partner_drain");
  });

  it("Depth IV Heavy Recovery sets rest 3 for unupgraded Embrace/Collapse and utility abilities, rest 2 for upgraded forms, while Depths 0–III keep Light Rest", async () => {
    const unupgradedEmbrace = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(unupgradedEmbrace.dream, "store");
    unupgradedEmbrace.dream.zones.addToScene("bmem:0");
    await unupgradedEmbrace.dream.play(abilityActorId("embrace"));
    expect(unupgradedEmbrace.dream.state.abilities.embrace.rest).toBe(3);

    const upgradedEmbrace = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(upgradedEmbrace.dream, "store");
    upgradedEmbrace.dream.state.abilities.embrace.upgraded = true;
    upgradedEmbrace.dream.zones.addToScene("bmem:0");
    await upgradedEmbrace.dream.play(abilityActorId("embrace"));
    expect(upgradedEmbrace.dream.state.abilities.embrace.rest).toBe(2);

    const depthThreeEmbrace = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(depthThreeEmbrace.dream, "store");
    depthThreeEmbrace.dream.zones.addToScene("bmem:0");
    await depthThreeEmbrace.dream.play(abilityActorId("embrace"));
    expect(depthThreeEmbrace.dream.state.abilities.embrace.rest).toBe(2);

    const unupgradedCollapse = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(unupgradedCollapse.dream, "court");
    unupgradedCollapse.dream.zones.addToScene("bmem:0");
    finishVisions(unupgradedCollapse.dream);
    await unupgradedCollapse.dream.play(abilityActorId("collapse"));
    expect(unupgradedCollapse.dream.state.abilities.collapse.rest).toBe(3);

    const upgradedCollapse = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(upgradedCollapse.dream, "court");
    upgradedCollapse.dream.state.abilities.collapse.upgraded = true;
    upgradedCollapse.dream.zones.addToScene("bmem:0");
    finishVisions(upgradedCollapse.dream);
    await upgradedCollapse.dream.play(abilityActorId("collapse"));
    expect(upgradedCollapse.dream.state.abilities.collapse.rest).toBe(2);
  });

  it("Light Rest readies Ask for Help and Challenge next round at Depths 0–III, while Depth IV+ Heavy Recovery sets rest 3", async () => {
    for (const entry of [
      { depth: 3 as LucidityDepth, rest: 1 },
      { depth: 4 as LucidityDepth, rest: 3 },
    ]) {
      const { dream } = createExpansionDream(
        { poolMode: "deep-rem", depth: entry.depth, bossId: "warden" },
        { memoryIndices: TEN_MEM_INDICES },
      );
      moveToActiveLocation(dream, "store");
      dream.zones.addToScene(powerCardId("dad"));
      stackTopVisions(dream, ["bmem:0"]);
      await dream.play(abilityActorId("help"));
      expect(restOf(dream, abilityActorId("help"))).toBe(entry.rest);
      await dream.play(abilityActorId("challenge"));
      expect(restOf(dream, abilityActorId("challenge"))).toBe(entry.rest);
    }
  });

  it("Depth V awards tied contests to Dark and preview.ts mirrors the tie rule", () => {
    const { dream: tieDream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 5, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    tieDream.zones.moveToMemory(powerCardId("dad"));
    tieDream.zones.moveToMemory(enemyCardId("critic"));
    const score = tieDream.snapshot.score;
    expect(score.contests[0]?.bonusLine).toContain("Dark +5 (tie)");
    expect(score.contests[1]?.bonusLine).toContain("Dark +5 (tie)");
    expect(score.contests[2]?.bonusLine).toContain("Dark +5 (tie)");
    expect(score.dark).toBe(5 + 15);
    expect(score.bright).toBe(5);

    tieDream.zones.addToScene("bmem:0");
    const preview = simulateMemoryDelta(tieDream.snapshot, "embrace", "bmem:0");
    expect(preview).not.toBeNull();
    expect(preview?.darkDelta).toBe(-5);
    expect(preview?.brightDelta).toBe(tieDream.zones.card("bmem:0").v + 5);
  });
});

describe("expansion enemies", () => {
  it("Inner Critic flips the highest unanchored bright memory worth 6 or less, ignoring anchored and 7+ brights", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const target = dream.zones.card("bmem:0");
    const tooHigh = dream.zones.card("bmem:1");
    const anchored = dream.zones.card("bmem:2");
    target.v = 6;
    tooHigh.v = 7;
    anchored.v = 5;
    anchored.altered.anchored = true;
    dream.zones.addToScene(target.id);
    dream.zones.addToScene(tooHigh.id);
    dream.zones.addToScene(anchored.id);

    await ENEMY_RULES.critic.resolveDark(dream);
    expect(target.kind).toBe("dmem");
    expect(target.v).toBe(6);
    expect(tooHigh.kind).toBe("bmem");
    expect(tooHigh.v).toBe(7);
    expect(anchored.kind).toBe("bmem");
    expect(anchored.v).toBe(5);
  });

  it("Inner Critic falls back to -3 on the highest unanchored bright scene card (minimum 0)", async () => {
    const high = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const highBmem = high.dream.zones.card("bmem:0");
    const highAnchored = high.dream.zones.card("bmem:1");
    highBmem.v = 8;
    highAnchored.v = 10;
    highAnchored.altered.anchored = true;
    high.dream.zones.addToScene(highBmem.id);
    high.dream.zones.addToScene(highAnchored.id);
    await ENEMY_RULES.critic.resolveDark(high.dream);
    expect(highBmem.kind).toBe("bmem");
    expect(highBmem.v).toBe(5);
    expect(highAnchored.v).toBe(10);

    const floor = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const lowAlly = floor.dream.zones.card(powerCardId("blanket"));
    lowAlly.v = 2;
    floor.dream.zones.addToScene(lowAlly.id);
    await ENEMY_RULES.critic.resolveDark(floor.dream);
    expect(lowAlly.v).toBe(0);
    expect(lowAlly.kind).toBe("ally");
  });

  it("Landlord flips one random face-down locked card, releases the highest face-up dark card, else turns a bright location uncertain", async () => {
    const release = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    for (const id of release.dream.zones.lockedRoomIdsInOrder) {
      release.dream.zones.moveToMemory(id);
    }
    release.dream.zones.card("dmem:10").v = 3;
    release.dream.zones.card("dmem:11").v = 8;
    release.dream.zones.lockInRoom("dmem:10", true);
    release.dream.zones.lockInRoom("dmem:11", false);

    await ENEMY_RULES.landlord.resolveDark(release.dream);
    expect(release.dream.zones.hasInScene("dmem:11")).toBe(true);
    expect(release.dream.zones.card("dmem:11").seen).toBe(true);
    expect(release.dream.zones.zoneOf("dmem:10")).toBe("lockedRoom");
    expect(release.dream.zones.card("dmem:10").seen).toBe(true);

    const highFaceUp = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    for (const id of highFaceUp.dream.zones.lockedRoomIdsInOrder) {
      highFaceUp.dream.zones.moveToMemory(id);
    }
    highFaceUp.dream.zones.card("dmem:10").v = 9;
    highFaceUp.dream.zones.card("dmem:11").v = 2;
    highFaceUp.dream.zones.lockInRoom("dmem:10", true);
    highFaceUp.dream.zones.lockInRoom("dmem:11", false);
    await ENEMY_RULES.landlord.resolveDark(highFaceUp.dream);
    expect(highFaceUp.dream.zones.hasInScene("dmem:10")).toBe(true);
    expect(highFaceUp.dream.zones.zoneOf("dmem:11")).toBe("lockedRoom");
    expect(highFaceUp.dream.zones.card("dmem:11").seen).toBe(true);

    const obscure = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    for (const id of obscure.dream.zones.lockedRoomIdsInOrder) {
      obscure.dream.zones.moveToMemory(id);
    }
    moveToActiveLocation(obscure.dream, "library");
    obscure.dream.zones.lockInRoom("bmem:10", false);
    await ENEMY_RULES.landlord.resolveDark(obscure.dream);
    expect(obscure.dream.zones.card("bmem:10").seen).toBe(true);
    expect(obscure.dream.zones.zoneOf("bmem:10")).toBe("lockedRoom");
    expect(obscure.dream.zones.activeLocationCard().tone).toBe("?");
    expect(journalKinds(obscure.dream)).toContain("enemy_landlord_obscure");
  });

  it("Cynic reverts only unanchored transmuted scene cards, restores pacified scene cards and one highest-orig pacified memory card <=6 to exact original value", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const transmuted = dream.zones.card("dmem:10");
    transmuted.kind = "bmem";
    transmuted.altered.transmuted = true;
    const anchoredTransmuted = dream.zones.card("dmem:11");
    anchoredTransmuted.kind = "bmem";
    anchoredTransmuted.altered.transmuted = true;
    anchoredTransmuted.altered.anchored = true;
    const scenePacified = dream.zones.card(enemyCardId("roommate"));
    scenePacified.v = 0;
    scenePacified.altered.pacified = true;
    const anchoredPacified = dream.zones.card("dmem:13");
    anchoredPacified.v = 0;
    anchoredPacified.altered.pacified = true;
    anchoredPacified.altered.anchored = true;
    const sceneEmbraced = dream.zones.card("bmem:0");
    sceneEmbraced.altered.embraced = true;
    dream.zones.addToScene(transmuted.id);
    dream.zones.addToScene(anchoredTransmuted.id);
    dream.zones.addToScene(scenePacified.id);
    dream.zones.addToScene(anchoredPacified.id);
    dream.zones.addToScene(sceneEmbraced.id);

    const memoryEmbraced = dream.zones.card("bmem:1");
    memoryEmbraced.altered.embraced = true;
    dream.zones.moveToMemory(memoryEmbraced.id);
    const memoryHighest = dream.zones.card("dmem:4");
    memoryHighest.v = 0;
    memoryHighest.altered.pacified = true;
    dream.zones.moveToMemory(memoryHighest.id);
    const memoryLower = dream.zones.card("dmem:2");
    memoryLower.v = 0;
    memoryLower.altered.pacified = true;
    dream.zones.moveToMemory(memoryLower.id);
    const memoryTooHigh = dream.zones.card("dmem:14");
    memoryTooHigh.v = 0;
    memoryTooHigh.altered.pacified = true;
    dream.zones.moveToMemory(memoryTooHigh.id);

    await ENEMY_RULES.cynic.resolveDark(dream);
    expect(transmuted.kind).toBe("dmem");
    expect(transmuted.altered.transmuted).toBe(false);
    expect(anchoredTransmuted.kind).toBe("bmem");
    expect(anchoredTransmuted.altered.transmuted).toBe(true);
    expect(sceneEmbraced.kind).toBe("bmem");
    expect(sceneEmbraced.altered.embraced).toBe(true);
    expect(scenePacified.v).toBe(scenePacified.orig.v);
    expect(scenePacified.altered.pacified).toBe(false);
    expect(anchoredPacified.v).toBe(0);
    expect(anchoredPacified.altered.pacified).toBe(true);
    expect(memoryEmbraced.kind).toBe("bmem");
    expect(memoryEmbraced.altered.embraced).toBe(true);
    expect(memoryHighest.v).toBe(memoryHighest.orig.v);
    expect(memoryHighest.v).toBe(5);
    expect(memoryHighest.altered.pacified).toBe(false);
    expect(memoryLower.v).toBe(0);
    expect(memoryLower.altered.pacified).toBe(true);
    expect(memoryTooHigh.v).toBe(0);
    expect(memoryTooHigh.altered.pacified).toBe(true);
  });

  it("Debt Collector below 6 grows +2 and tucks itself two cards deep (known, no copy, no rest); at 6 rests one core ability and stays", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const collectorId = enemyCardId("collector");
    const collector = dream.zones.card(collectorId);
    dream.zones.addToScene(collectorId);
    collector.v = 2;
    const before = [...dream.zones.visionIdsInOrder];
    const cardCountBefore = dream.zones.allCards().length;

    await ENEMY_RULES.collector.resolveDark(dream, collector);
    expect(collector.v).toBe(4);
    expect(dream.zones.zoneOf(collectorId)).toBe("visions");
    const expectedOrder = [...before.slice(0, 2), collectorId, ...before.slice(2)];
    expect(dream.zones.visionIdsInOrder).toEqual(expectedOrder);
    expect(dream.snapshot.visionKnowledge.known[collectorId]).toBeDefined();
    expect(dream.zones.allCards().length).toBe(cardCountBefore);
    expect(dream.zones.allCards().some((card) => card.id.includes("#copy"))).toBe(false);
    expect(ALL_CORE_ACTOR_IDS.every((id) => restOf(dream, id) === 0)).toBe(true);
    expect(dream.zones.hasInScene(collectorId)).toBe(false);
    expect(dream.zones.hasInMemory(collectorId)).toBe(false);

    const capped = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const cappedCard = capped.dream.zones.card(collectorId);
    capped.dream.zones.addToScene(collectorId);
    cappedCard.v = 5;
    const cappedBefore = [...capped.dream.zones.visionIdsInOrder];
    await ENEMY_RULES.collector.resolveDark(capped.dream, cappedCard);
    expect(cappedCard.v).toBe(6);
    expect(capped.dream.zones.visionIdsInOrder.indexOf(collectorId)).toBe(2);
    expect(capped.dream.zones.visionIdsInOrder.slice(0, 2)).toEqual(cappedBefore.slice(0, 2));

    const terminal = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const terminalCard = terminal.dream.zones.card(collectorId);
    terminal.dream.zones.addToScene(collectorId);
    terminalCard.v = 6;
    const visionsBefore = [...terminal.dream.zones.visionIdsInOrder];
    await ENEMY_RULES.collector.resolveDark(terminal.dream, terminalCard);
    expect(terminal.dream.zones.hasInScene(collectorId)).toBe(true);
    expect(terminalCard.v).toBe(6);
    expect(terminal.dream.zones.visionIdsInOrder).toEqual(visionsBefore);
    const resting = ALL_CORE_ACTOR_IDS.filter((id) => restOf(terminal.dream, id) > 0);
    expect(resting).toHaveLength(1);
    expect(restOf(terminal.dream, resting[0]!)).toBe(1);
    expect(journalKinds(terminal.dream)).toContain("enemy_collector_rest");
  });

  it("a tucking Debt Collector leaves the scene before the enemy shove step and does not push an ally", async () => {
    const { dream, events } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "court");
    const collectorId = enemyCardId("collector");
    const collector = dream.zones.card(collectorId);
    collector.v = 2;
    dream.zones.addToScene(collectorId);
    dream.zones.addToScene(powerCardId("dad"));
    finishVisions(dream);

    await dream.endTurn();
    expect(collector.v).toBe(4);
    expect(dream.zones.zoneOf(collectorId)).toBe("visions");
    expect(dream.zones.hasInMemory(powerCardId("dad"))).toBe(true);
    expect(journalKinds(dream)).not.toContain("ally_drifts_away");
    expect(hasCue(events, "enemyShove")).toBe(false);
  });
});

describe("expansion allies & Hearth parity", () => {
  it("Older Sibling reveals all locked cards, swaps only unanchored non-Fear scene cards, and pacifies a dark card locked away", async () => {
    const seenCandidates: string[] = [];
    const seenRoomCards: string[] = [];
    const { dream, events } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Choose a card in the scene")) {
            seenCandidates.push(...request.candidateIds);
            return pickBoard("dmem:10");
          }
          if (request.kind === "pickFromFan" && request.title.includes("Choose a card from the locked room")) {
            seenRoomCards.push(...request.cardIds);
            return pickFan(request.cardIds[0] ?? null);
          }
          return undefined;
        },
      },
    );
    for (const id of dream.zones.lockedRoomIdsInOrder) dream.zones.moveToMemory(id);
    dream.zones.lockInRoom("dmem:11", false);
    dream.zones.lockInRoom("dmem:13", false);
    const anchored = dream.zones.card("bmem:0");
    anchored.altered.anchored = true;
    dream.zones.addToScene("dmem:10");
    dream.zones.addToScene(anchored.id);
    dream.zones.addToScene(FEAR_CARD_ID);

    const result = await POWER_RULES.sibling.resolve(dream, powerCardId("sibling"));
    expect(result).toBe(true);
    const revealEvent = events.find((event) => event.type === "showCards");
    expect(revealEvent && revealEvent.type === "showCards"
      ? revealEvent.cardIds
      : []).toEqual(expect.arrayContaining(["dmem:11", "dmem:13"]));
    expect(seenCandidates).toContain("dmem:10");
    expect(seenCandidates).not.toContain(anchored.id);
    expect(seenCandidates).not.toContain(FEAR_CARD_ID);
    expect(seenRoomCards).toEqual(expect.arrayContaining(["dmem:11", "dmem:13"]));
    const roomCard = seenRoomCards[0]!;
    expect(dream.zones.hasInScene(roomCard)).toBe(true);
    expect(dream.zones.zoneOf("dmem:10")).toBe("lockedRoom");
    expect(dream.zones.card("dmem:10").v).toBe(0);
    expect(dream.zones.card("dmem:10").altered.pacified).toBe(true);
    expect(dream.zones.card("dmem:10").seen).toBe(true);
    expect(dream.zones.card("dmem:13").seen).toBe(true);
  });

  it("Older Sibling returns true and only reveals when the player cancels the swap", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard") return pickBoard(null);
          if (request.kind === "pickFromFan") throw new Error("Room fan should not open");
          return undefined;
        },
      },
    );
    for (const id of dream.zones.lockedRoomIdsInOrder) dream.zones.moveToMemory(id);
    dream.zones.lockInRoom("dmem:11", false);
    dream.zones.addToScene("bmem:0");
    const result = await POWER_RULES.sibling.resolve(dream, powerCardId("sibling"));
    expect(result).toBe(true);
    expect(dream.zones.card("dmem:11").seen).toBe(true);
    expect(dream.zones.zoneOf("dmem:11")).toBe("lockedRoom");
    expect(dream.zones.hasInScene("bmem:0")).toBe(true);
  });

  it("Therapist modal boost works with only bright cards, adds +3 and clears Fragile", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 1 },
      {
        memoryIndices: TEN_MEM_INDICES,
        ranks: BASE_RANKS,
        responder(request) {
          if (request.kind === "chooseOption") {
            expect(request.options.map((option) => option.id)).toEqual(["boost"]);
            return pickOption("boost");
          }
          if (request.kind === "pickOnBoard") return pickBoard("bmem:12");
          return undefined;
        },
      },
    );
    const bright = dream.zones.card("bmem:12");
    bright.v = 4;
    expect(bright.altered.fragile).toBe(true);
    dream.zones.addToScene(bright.id);
    const result = await POWER_RULES.therapist.resolve(dream, powerCardId("therapist"));
    expect(result).toBe(true);
    expect(bright.v).toBe(7);
    expect(bright.altered.fragile).toBe(false);
  });

  it("Therapist swap clears Fragile on bright, clears Repressed below 8, excludes Fear, and keeps Repressed at 8+", async () => {
    const darkCandidates: string[] = [];
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 1 },
      {
        memoryIndices: TEN_MEM_INDICES,
        ranks: BASE_RANKS,
        responder(request) {
          if (request.kind === "chooseOption") return pickOption("swap");
          if (request.kind === "pickOnBoard" && request.title.includes("bright")) {
            return pickBoard("bmem:12");
          }
          if (request.kind === "pickOnBoard" && request.title.includes("dark")) {
            darkCandidates.push(...request.candidateIds);
            return pickBoard("dmem:12");
          }
          return undefined;
        },
      },
    );
    const bright = dream.zones.card("bmem:12");
    const dark = dream.zones.card("dmem:12");
    bright.v = 3;
    dark.v = 10;
    expect(bright.altered.fragile).toBe(true);
    expect(dark.altered.repressed).toBe(true);
    dream.zones.addToScene(bright.id);
    dream.zones.addToScene(dark.id);
    dream.zones.addToScene(FEAR_CARD_ID);

    const result = await POWER_RULES.therapist.resolve(dream, powerCardId("therapist"));
    expect(result).toBe(true);
    expect(bright.v).toBe(10);
    expect(dark.v).toBe(3);
    expect(bright.altered.fragile).toBe(false);
    expect(dark.altered.repressed).toBe(false);
    expect(darkCandidates).toContain(dark.id);
    expect(darkCandidates).not.toContain(FEAR_CARD_ID);

    const boundary = createExpansionDream(
      { poolMode: "deep-rem", depth: 1 },
      {
        memoryIndices: TEN_MEM_INDICES,
        ranks: BASE_RANKS,
        responder(request) {
          if (request.kind === "chooseOption") return pickOption("swap");
          if (request.kind === "pickOnBoard" && request.title.includes("bright")) {
            return pickBoard("bmem:12");
          }
          if (request.kind === "pickOnBoard" && request.title.includes("dark")) {
            return pickBoard("dmem:12");
          }
          return undefined;
        },
      },
    );
    const boundaryBright = boundary.dream.zones.card("bmem:12");
    const boundaryDark = boundary.dream.zones.card("dmem:12");
    boundaryBright.v = 10;
    boundaryDark.v = 9;
    boundary.dream.zones.addToScene(boundaryBright.id);
    boundary.dream.zones.addToScene(boundaryDark.id);
    await POWER_RULES.therapist.resolve(boundary.dream, powerCardId("therapist"));
    expect(boundaryBright.v).toBe(9);
    expect(boundaryDark.v).toBe(10);
    expect(boundaryDark.altered.repressed).toBe(true);
    expect(boundaryBright.altered.fragile).toBe(false);
  });

  it("Favorite Teacher draws no vision, refreshes up to two other resting actors including a recruited ally, and grants +1 action only with Fear or Night Terror", async () => {
    const teacherId = powerCardId("teacher");
    const dadId = powerCardId("dad");
    let refreshStep = 0;
    const refreshCandidates: string[][] = [];
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Your Favorite Teacher")) {
            refreshCandidates.push([...request.candidateIds]);
            refreshStep += 1;
            return pickBoard(refreshStep === 1 ? abilityActorId("fight") : dadId);
          }
          return undefined;
        },
      },
    );
    moveToActiveLocation(dream, "court");
    dream.zones.addToScene(FEAR_CARD_ID);
    dream.zones.addToScene(dadId);
    dream.zones.recruitAllyFromScene(dadId, null);
    dream.zones.addToScene(teacherId);
    dream.zones.recruitAllyFromScene(teacherId, null);
    dream.state.abilities.fight.rest = 2;
    dream.state.abilities.challenge.rest = 2;
    dream.state.abilities.run.rest = 2;
    dream.zones.setAllyRest(dadId, 2);
    dream.zones.setAllyRest(teacherId, 2);
    const visionsBefore = [...dream.zones.visionIdsInOrder];

    const result = await POWER_RULES.teacher.resolve(dream, teacherId);
    expect(result).toBe(true);
    expect(refreshCandidates).toHaveLength(2);
    expect(refreshCandidates[0]).toEqual(
      expect.arrayContaining([abilityActorId("fight"), abilityActorId("challenge"), abilityActorId("run"), dadId]),
    );
    expect(refreshCandidates[0]).not.toContain(teacherId);
    expect(refreshCandidates[1]).toContain(dadId);
    expect(refreshCandidates[1]).not.toContain(teacherId);
    expect(restOf(dream, abilityActorId("fight"))).toBe(0);
    expect(restOf(dream, dadId)).toBe(0);
    expect(restOf(dream, abilityActorId("challenge"))).toBe(2);
    expect(restOf(dream, abilityActorId("run"))).toBe(2);
    expect(restOf(dream, teacherId)).toBe(2);
    expect(dream.zones.visionIdsInOrder).toEqual(visionsBefore);
    expect(dream.state.roundBonus).toBe(1);
    expect(dream.snapshot.actions.max).toBe(4);

    dream.zones.moveToMemory(FEAR_CARD_ID);
    await dream.endTurn();
    expect(dream.state.roundBonus).toBe(0);
    expect(dream.snapshot.actions.max).toBe(3);

    const noThreat = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(noThreat.dream, "court");
    noThreat.dream.zones.addToScene("bmem:0");
    noThreat.dream.state.abilities.fight.rest = 2;
    const noThreatVisions = [...noThreat.dream.zones.visionIdsInOrder];
    await POWER_RULES.teacher.resolve(noThreat.dream, teacherId);
    expect(noThreat.dream.state.roundBonus).toBe(0);
    expect(noThreat.dream.zones.visionIdsInOrder).toEqual(noThreatVisions);

    const terrorThreat = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(terrorThreat.dream, "court");
    terrorThreat.dream.zones.addToScene(terrorCardId("teeth"));
    terrorThreat.dream.state.abilities.run.rest = 2;
    await POWER_RULES.teacher.resolve(terrorThreat.dream, teacherId);
    expect(terrorThreat.dream.state.roundBonus).toBe(1);
    expect(terrorThreat.dream.snapshot.actions.max).toBe(4);
  });

  it("Weighted Blanket anchors up to two bright scene cards for +1 each, and cancelling the second pick stops at one", async () => {
    let step = 0;
    const candidateSets: string[][] = [];
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Anchor")) {
            candidateSets.push([...request.candidateIds]);
            step += 1;
            if (step === 1) return pickBoard("bmem:0");
            return pickBoard(powerCardId("dad"));
          }
          return undefined;
        },
      },
    );
    const b0 = dream.zones.card("bmem:0");
    const b1 = dream.zones.card("bmem:1");
    const dadCard = dream.zones.card(powerCardId("dad"));
    b0.v = 4;
    b1.v = 3;
    dream.zones.addToScene(b0.id);
    dream.zones.addToScene(b1.id);
    dream.zones.addToScene(dadCard.id);
    dream.zones.addToScene("dmem:0");
    const result = await POWER_RULES.blanket.resolve(dream, powerCardId("blanket"));
    expect(result).toBe(true);
    expect(candidateSets[0]).toEqual(expect.arrayContaining([b0.id, b1.id, dadCard.id]));
    expect(candidateSets[0]).not.toContain("dmem:0");
    expect(candidateSets[1]).not.toContain(b0.id);
    expect(b0.altered.anchored).toBe(true);
    expect(b0.v).toBe(5);
    expect(dadCard.altered.anchored).toBe(true);
    expect(dadCard.v).toBe(6);
    expect(b1.altered.anchored).toBe(false);
    expect(b1.v).toBe(3);

    let cancelStep = 0;
    const cancel = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Anchor")) {
            cancelStep += 1;
            if (cancelStep === 1) return pickBoard("bmem:0");
            return pickBoard(null);
          }
          return undefined;
        },
      },
    );
    const cb0 = cancel.dream.zones.card("bmem:0");
    const cb1 = cancel.dream.zones.card("bmem:1");
    cb0.v = 2;
    cancel.dream.zones.addToScene(cb0.id);
    cancel.dream.zones.addToScene(cb1.id);
    expect(await POWER_RULES.blanket.resolve(cancel.dream, powerCardId("blanket"))).toBe(true);
    expect(cb0.altered.anchored).toBe(true);
    expect(cb0.v).toBe(3);
    expect(cb1.altered.anchored).toBe(false);
  });

  it("Weighted Blanket protects anchored cards from drain, flip, lock, banish, and enemy shove, then clears at scene end", async () => {
    const { dream, events } = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Anchor")) {
            if (request.candidateIds.includes("bmem:0") && request.title.includes("Anchor which bright")) {
              return pickBoard("bmem:0");
            }
            return pickBoard(powerCardId("dad"));
          }
          return undefined;
        },
      },
    );
    moveToActiveLocation(dream, "court");
    const bmem = dream.zones.card("bmem:0");
    const dad = dream.zones.card(powerCardId("dad"));
    const dmem = dream.zones.card("dmem:10");
    const roommate = dream.zones.card(enemyCardId("roommate"));
    const falling = dream.zones.card(terrorCardId("falling"));
    bmem.v = 4;
    dream.zones.addToScene(bmem.id);
    dream.zones.addToScene(dad.id);
    dream.zones.addToScene(dmem.id);
    dream.zones.addToScene(roommate.id);
    await POWER_RULES.blanket.resolve(dream, powerCardId("blanket"));
    expect(bmem.altered.anchored).toBe(true);
    expect(dad.altered.anchored).toBe(true);
    expect(bmem.v).toBe(5);
    expect(dad.v).toBe(6);

    await ENEMY_RULES.partner.resolveDark(dream);
    await ENEMY_RULES.critic.resolveDark(dream);
    await ENEMY_RULES.ex.resolveDark(dream);
    await LOCATION_RULES.subway.afterDark!(dream, dream.zones.activeLocationCard());
    expect(bmem.v).toBe(5);
    expect(dad.v).toBe(6);
    expect(bmem.kind).toBe("bmem");
    expect(dream.zones.zoneOf(bmem.id)).toBe("scene");
    expect(dream.zones.zoneOf(dad.id)).toBe("scene");

    dream.zones.addToScene(falling.id);
    finishVisions(dream);
    await dream.endTurn();
    const kinds = journalKinds(dream);
    expect(dream.zones.hasInMemory(bmem.id)).toBe(true);
    expect(dream.zones.hasInMemory(dad.id)).toBe(true);
    expect(bmem.v).toBe(5);
    expect(dad.v).toBe(6);
    expect(bmem.altered.anchored).toBe(false);
    expect(dad.altered.anchored).toBe(false);
    expect(kinds).not.toContain("dark_mem_banish");
    expect(kinds).not.toContain("falling_banish");
    expect(kinds).not.toContain("ally_drifts_away");
    expect(hasCue(events, "enemyShove")).toBe(false);
  });

  it("Weighted Blanket prevents selection for Fight, Run, and Collapse", async () => {
    const onlyAnchored = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(onlyAnchored.dream, "court");
    const lone = onlyAnchored.dream.zones.card("bmem:0");
    lone.altered.anchored = true;
    onlyAnchored.dream.zones.addToScene(lone.id);
    const fightAvailability = onlyAnchored.dream.actorAvailability(abilityActorId("fight"));
    expect(fightAvailability.playable).toBe(false);
    expect(fightAvailability.whyNot).toBe("no card in the scene");

    const fightCandidates: string[] = [];
    const fightDream = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Push which card")) {
            fightCandidates.push(...request.candidateIds);
            return pickBoard("bmem:1");
          }
          return undefined;
        },
      },
    );
    moveToActiveLocation(fightDream.dream, "court");
    const fAnchored = fightDream.dream.zones.card("bmem:0");
    fAnchored.altered.anchored = true;
    fightDream.dream.zones.addToScene(fAnchored.id);
    fightDream.dream.zones.addToScene("bmem:1");
    await fightDream.dream.play(abilityActorId("fight"));
    expect(fightCandidates).toEqual(["bmem:1"]);
    expect(fightDream.dream.zones.hasInScene(fAnchored.id)).toBe(true);
    expect(fightDream.dream.zones.hasVision("bmem:1")).toBe(true);

    const runDream = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(runDream.dream, "court");
    const rAnchored = runDream.dream.zones.card("bmem:0");
    rAnchored.altered.anchored = true;
    runDream.dream.zones.addToScene(rAnchored.id);
    runDream.dream.zones.addToScene("bmem:1");
    finishVisions(runDream.dream);
    await runDream.dream.play(abilityActorId("run"));
    expect(runDream.dream.zones.hasInMemory(rAnchored.id)).toBe(true);
    expect(runDream.dream.zones.hasVision("bmem:1")).toBe(true);
    expect(rAnchored.altered.anchored).toBe(false);

    const collapseDream = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(collapseDream.dream, "court");
    const cAnchored = collapseDream.dream.zones.card("bmem:0");
    cAnchored.altered.anchored = true;
    collapseDream.dream.zones.addToScene(cAnchored.id);
    collapseDream.dream.zones.addToScene("bmem:1");
    finishVisions(collapseDream.dream);
    await collapseDream.dream.play(abilityActorId("collapse"));
    expect(collapseDream.dream.zones.hasInBanished("bmem:1")).toBe(true);
    expect(collapseDream.dream.zones.hasInMemory(cAnchored.id)).toBe(true);
    expect(collapseDream.dream.zones.hasInBanished(cAnchored.id)).toBe(false);
  });

  it("Hearth set (loc:home) recognizes Weighted Blanket and Stargazing On A Clear Night", async () => {
    for (const hearthCard of [powerCardId("blanket"), "bmem:10"]) {
      const { dream } = createExpansionDream(
        { poolMode: "deep-rem", depth: 0 },
        { memoryIndices: TEN_MEM_INDICES },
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
  it("Courtroom blocks core and borrowed Embrace/Help but allows recruited ally powers and borrowed Fight", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "court");
    dream.zones.addToScene("bmem:0");
    dream.zones.addToScene(powerCardId("dad"));
    expect(dream.actorAvailability(abilityActorId("embrace")).playable).toBe(false);
    expect(dream.actorAvailability(abilityActorId("help")).playable).toBe(false);
    expect(
      LOCATION_RULES.court.restrict!(dream, {
        kind: "ability",
        key: "embrace",
        borrowed: true,
      }),
    ).toContain("Courtroom");
    expect(
      LOCATION_RULES.court.restrict!(dream, { kind: "ability", key: "help", borrowed: true }),
    ).toContain("Courtroom");
    expect(
      LOCATION_RULES.court.restrict!(dream, { kind: "ability", key: "fight", borrowed: true }),
    ).toBeNull();

    dream.zones.recruitAllyFromScene(powerCardId("dad"), null);
    expect(dream.actorAvailability(powerCardId("dad")).playable).toBe(true);

    let bffCandidates: string[] = [];
    const bffId = powerCardId("bff");
    const bffDream = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Best Friend")) {
            bffCandidates = [...request.candidateIds];
            return pickBoard(null);
          }
          return undefined;
        },
      },
    );
    moveToActiveLocation(bffDream.dream, "court");
    bffDream.dream.zones.addToScene("bmem:0");
    await POWER_RULES.bff.resolve(bffDream.dream, bffId);
    expect(bffCandidates).toContain(abilityActorId("fight"));
    expect(bffCandidates).not.toContain(abilityActorId("embrace"));
    expect(bffCandidates).not.toContain(abilityActorId("help"));
    expect(bffCandidates).toContain(abilityActorId("collapse"));
  });

  it("Empty Subway afterDark flips the lowest unanchored <=5 bright memory when dark >= bright", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "subway");
    const b0 = dream.zones.card("bmem:0");
    const b1 = dream.zones.card("bmem:1");
    const b2 = dream.zones.card("bmem:2");
    const b3 = dream.zones.card("bmem:3");
    b0.v = 5;
    b1.v = 6;
    b2.v = 4;
    b2.altered.anchored = true;
    b3.v = 2;
    dream.zones.addToScene(b0.id);
    dream.zones.addToScene(b1.id);
    dream.zones.addToScene(b2.id);
    dream.zones.addToScene(b3.id);
    dream.zones.addToScene("dmem:10");
    dream.zones.addToScene("dmem:11");
    await LOCATION_RULES.subway.afterDark!(dream, dream.zones.activeLocationCard());
    expect(b3.kind).toBe("bmem");
    expect(b0.kind).toBe("bmem");

    dream.zones.card("dmem:12").v = 1;
    dream.zones.addToScene("dmem:12");
    dream.zones.addToScene(enemyCardId("roommate"));
    await LOCATION_RULES.subway.afterDark!(dream, dream.zones.activeLocationCard());
    expect(b3.kind).toBe("dmem");
    expect(b3.v).toBe(2);
    expect(b0.kind).toBe("bmem");
    expect(b0.v).toBe(5);
    expect(b1.kind).toBe("bmem");
    expect(b2.kind).toBe("bmem");
    expect(b2.altered.anchored).toBe(true);
    expect(journalKinds(dream)).toContain("loc_subway_corrupt");
  });

  it("Locked Attic blocks Collapse and escapes one locked card resolving its reveal effect", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "attic");
    const collapseAvailability = dream.actorAvailability(abilityActorId("collapse"));
    expect(collapseAvailability.playable).toBe(false);
    expect(collapseAvailability.whyNot).toContain("Locked Attic");
    for (const id of dream.zones.lockedRoomIdsInOrder) dream.zones.moveToMemory(id);
    dream.zones.lockInRoom(terrorCardId("falling"), false);
    stackTopVisions(dream, ["bmem:0"]);
    const visionCountBefore = dream.zones.visionCount();
    await LOCATION_RULES.attic.enter!(dream, dream.zones.activeLocationCard());
    expect(dream.zones.hasInScene(terrorCardId("falling"))).toBe(true);
    expect(dream.zones.hasInScene("bmem:0")).toBe(true);
    expect(dream.zones.visionCount()).toBe(visionCountBefore - 1);
    expect(dream.zones.lockedRoomIdsInOrder).toHaveLength(0);
  });

  it("Infinite Library bookmarks top 3 and bottom 2, blocks shuffling, and inserts mid-pile face-down without bookmarks", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "library");
    await LOCATION_RULES.library.enter!(dream, dream.zones.activeLocationCard());
    const ids = [...dream.zones.visionIdsInOrder];
    const known = dream.snapshot.visionKnowledge.known;
    const expectedKnown = [...ids.slice(0, 3), ...ids.slice(-2)].sort();
    expect(Object.keys(known).sort()).toEqual(expectedKnown);
    dream.zones.shuffleVisions();
    expect(dream.zones.visionIdsInOrder).toEqual(ids);

    const mover = dream.zones.lockedRoomIdsInOrder.find((id) => !known[id])!;
    dream.zones.addToScene(mover);
    const beforeInsert = [...dream.zones.visionIdsInOrder];
    const knownBefore = { ...dream.snapshot.visionKnowledge.known };
    dream.zones.returnToVisions(mover, { shuffle: true, fresh: true });
    const mid = Math.floor(beforeInsert.length / 2);
    expect(dream.zones.visionIdsInOrder).toEqual([
      ...beforeInsert.slice(0, mid),
      mover,
      ...beforeInsert.slice(mid),
    ]);
    expect(dream.snapshot.visionKnowledge.known[mover]).toBeUndefined();
    for (const id of Object.keys(knownBefore)) {
      expect(dream.snapshot.visionKnowledge.known[id]).toEqual(knownBefore[id]);
    }
  });

  it("Infinite Library makes Tree house, Childhood Home, and Fear escapes skip random shuffling and preserve bookmarks", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const toyId = powerCardId("toy");
    if (!dream.zones.hasVision(toyId)) {
      dream.zones.returnToVisions(toyId, { shuffle: false, fresh: false });
    }
    dream.zones.moveVisionAtDepth(toyId, 5);
    dream.zones.clearKnownVisions();
    moveToActiveLocation(dream, "library");
    await LOCATION_RULES.library.enter!(dream, dream.zones.activeLocationCard());
    const knownAfterLibrary = { ...dream.snapshot.visionKnowledge.known };
    const idsBeforeTree = [...dream.zones.visionIdsInOrder];
    await LOCATION_RULES.tree.enter!(dream, dream.zones.activeLocationCard());
    expect(dream.zones.hasInScene(toyId)).toBe(true);
    expect(dream.zones.visionIdsInOrder).toEqual(idsBeforeTree.filter((id) => id !== toyId));
    for (const id of Object.keys(knownAfterLibrary)) {
      expect(dream.snapshot.visionKnowledge.known[id]).toEqual(knownAfterLibrary[id]);
    }

    const knownKeys = new Set(Object.keys(dream.snapshot.visionKnowledge.known));
    const darkCard = dream.zones
      .allCards()
      .find(
        (card) =>
          (card.kind === "enemy" || card.kind === "dmem") &&
          !knownKeys.has(card.id) &&
          !dream.zones.hasInScene(card.id),
      )!;
    dream.zones.addToScene(darkCard.id);
    const idsBeforeHome = [...dream.zones.visionIdsInOrder];
    await LOCATION_RULES.home.enter!(dream, dream.zones.activeLocationCard());
    const homeMid = Math.floor(idsBeforeHome.length / 2);
    expect(dream.zones.visionIdsInOrder).toEqual([
      ...idsBeforeHome.slice(0, homeMid),
      darkCard.id,
      ...idsBeforeHome.slice(homeMid),
    ]);
    expect(dream.zones.hasInScene(toyId)).toBe(true);
    for (const id of Object.keys(knownAfterLibrary)) {
      expect(dream.snapshot.visionKnowledge.known[id]).toEqual(knownAfterLibrary[id]);
    }

    dream.zones.addToScene(FEAR_CARD_ID);
    const idsBeforeFear = [...dream.zones.visionIdsInOrder];
    const knownAfterDetach = { ...dream.snapshot.visionKnowledge.known };
    await dream.fear.escape(dream, FEAR_CARD_ID);
    const fearMid = Math.floor(idsBeforeFear.length / 2);
    expect(dream.zones.visionIdsInOrder).toEqual([
      ...idsBeforeFear.slice(0, fearMid),
      FEAR_CARD_ID,
      ...idsBeforeFear.slice(fearMid),
    ]);
    expect(dream.snapshot.visionKnowledge.known[FEAR_CARD_ID]).toBeUndefined();
    for (const id of Object.keys(knownAfterDetach)) {
      expect(dream.snapshot.visionKnowledge.known[id]).toEqual(knownAfterDetach[id]);
    }
  });

  it("Campfire excludes anchored bright memories and refreshes up to two resting abilities or recruited allies", async () => {
    const banishedCandidates: string[] = [];
    const refreshCandidates: string[] = [];
    let refreshStep = 0;
    const teacherId = powerCardId("teacher");
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Campfire: banish")) {
            banishedCandidates.push(...request.candidateIds);
            return pickBoard("bmem:0");
          }
          if (request.kind === "pickOnBoard" && request.title.includes("Campfire refreshes")) {
            refreshCandidates.push(...request.candidateIds);
            refreshStep += 1;
            return pickBoard(refreshStep === 1 ? abilityActorId("fight") : teacherId);
          }
          return undefined;
        },
      },
    );
    moveToActiveLocation(dream, "campfire");
    const anchored = dream.zones.card("bmem:1");
    anchored.altered.anchored = true;
    dream.zones.addToScene("bmem:0");
    dream.zones.addToScene(anchored.id);
    dream.zones.addToScene(teacherId);
    dream.zones.recruitAllyFromScene(teacherId, null);
    dream.state.abilities.fight.rest = 2;
    dream.state.abilities.run.rest = 2;
    dream.zones.setAllyRest(teacherId, 2);

    await LOCATION_RULES.campfire.enter!(dream, dream.zones.activeLocationCard());
    expect(banishedCandidates).toEqual(["bmem:0"]);
    expect(dream.zones.hasInBanished("bmem:0")).toBe(true);
    expect(dream.zones.hasInScene(anchored.id)).toBe(true);
    expect(refreshCandidates).toEqual(
      expect.arrayContaining([abilityActorId("fight"), abilityActorId("run"), teacherId]),
    );
    expect(restOf(dream, abilityActorId("fight"))).toBe(0);
    expect(restOf(dream, teacherId)).toBe(0);
    expect(restOf(dream, abilityActorId("run"))).toBe(2);

    const onlyAnchored = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(onlyAnchored.dream, "campfire");
    const onlyCard = onlyAnchored.dream.zones.card("bmem:0");
    onlyCard.altered.anchored = true;
    onlyAnchored.dream.zones.addToScene(onlyCard.id);
    await LOCATION_RULES.campfire.enter!(
      onlyAnchored.dream,
      onlyAnchored.dream.zones.activeLocationCard(),
    );
    expect(onlyAnchored.choices).toHaveLength(0);
    expect(onlyAnchored.dream.zones.hasInScene(onlyCard.id)).toBe(true);
    expect(onlyAnchored.dream.zones.hasInBanished(onlyCard.id)).toBe(false);
  });

  it("Tree house prefers Favorite Toy, or falls back to the first value-2 ally in the visions", async () => {
    const withToy = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(withToy.dream, "tree");
    const toyId = powerCardId("toy");
    const blanketId = powerCardId("blanket");
    for (const id of [toyId, blanketId]) {
      if (!withToy.dream.zones.hasVision(id)) {
        withToy.dream.zones.returnToVisions(id, { shuffle: false, fresh: false });
      }
    }
    await LOCATION_RULES.tree.enter!(
      withToy.dream,
      withToy.dream.zones.activeLocationCard(),
    );
    expect(withToy.dream.zones.hasInScene(toyId)).toBe(true);
    expect(withToy.dream.zones.hasInScene(blanketId)).toBe(false);

    const fallback = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(fallback.dream, "tree");
    const imagId = powerCardId("imag");
    fallback.dream.zones.moveToMemory(toyId);
    for (const id of [imagId, blanketId]) {
      if (!fallback.dream.zones.hasVision(id)) {
        fallback.dream.zones.returnToVisions(id, { shuffle: false, fresh: false });
      }
    }
    fallback.dream.zones.moveVisionToTop(blanketId);
    await LOCATION_RULES.tree.enter!(
      fallback.dream,
      fallback.dream.zones.activeLocationCard(),
    );
    expect(fallback.dream.zones.hasInScene(blanketId)).toBe(true);
    expect(fallback.dream.zones.hasInScene(toyId)).toBe(false);
    expect(fallback.dream.zones.hasInScene(imagId)).toBe(false);
    expect(fallback.dream.zones.hasInMemory(toyId)).toBe(true);
  });

  it("Quiet Rooftop boosts 1 bright memory by +3 only when no enemies remain", async () => {
    let picks = 0;
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Quiet Rooftop")) {
            picks += 1;
            return pickBoard("bmem:1");
          }
          return undefined;
        },
      },
    );
    moveToActiveLocation(dream, "rooftop");
    const b0 = dream.zones.card("bmem:0");
    const b1 = dream.zones.card("bmem:1");
    b0.v = 4;
    b1.v = 5;
    dream.zones.addToScene(b0.id);
    dream.zones.addToScene(b1.id);
    await LOCATION_RULES.rooftop.afterDark!(dream, dream.zones.activeLocationCard());
    expect(b1.v).toBe(8);
    expect(b0.v).toBe(4);
    expect(picks).toBe(1);

    dream.zones.addToScene(enemyCardId("critic"));
    await LOCATION_RULES.rooftop.afterDark!(dream, dream.zones.activeLocationCard());
    expect(picks).toBe(1);
    expect(b1.v).toBe(8);
  });

  it("Mirror Hall matches the single strictly highest scene card and stays uncertain on ties", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const mirrorId = moveToActiveLocation(dream, "mirror");
    const b0 = dream.zones.card("bmem:0");
    const d0 = dream.zones.card("dmem:0");
    b0.v = 6;
    d0.v = 6;
    dream.zones.addToScene(b0.id);
    dream.zones.addToScene(d0.id);
    await LOCATION_RULES.mirror.afterDark!(dream, dream.zones.card(mirrorId));
    expect(dream.zones.card(mirrorId).tone).toBe("?");

    d0.v = 9;
    await LOCATION_RULES.mirror.afterDark!(dream, dream.zones.card(mirrorId));
    expect(dream.zones.card(mirrorId).tone).toBe("d");

    b0.v = 10;
    await LOCATION_RULES.mirror.afterDark!(dream, dream.zones.card(mirrorId));
    expect(dream.zones.card(mirrorId).tone).toBe("b");
  });
});

describe("night terrors", () => {
  it("Sleep Paralysis blocks Run, adds +1 AP to each core ability after the first, has no hard cap, and does not tax ally powers", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "store");
    dream.zones.addToScene("bmem:0");
    dream.zones.addToScene("bmem:1");
    dream.zones.addToScene("bmem:2");
    dream.zones.addToScene(terrorCardId("paralysis"));
    expect(dream.actorAvailability(abilityActorId("embrace")).playable).toBe(true);
    const runAvailability = dream.actorAvailability(abilityActorId("run"));
    expect(runAvailability.playable).toBe(false);
    expect(runAvailability.whyNot).toContain("Sleep Paralysis");

    dream.zones.addToScene(powerCardId("dad"));
    dream.zones.recruitAllyFromScene(powerCardId("dad"), null);

    await dream.play(abilityActorId("fight"));
    expect(dream.state.used).toBe(1);
    expect(dream.actorAvailability(abilityActorId("challenge")).playable).toBe(true);
    await dream.play(powerCardId("dad"));
    expect(dream.state.used).toBe(2);
    const challengeAvailability = dream.actorAvailability(abilityActorId("challenge"));
    expect(challengeAvailability.playable).toBe(false);
    expect(challengeAvailability.whyNot).toBe("no actions left");

    const extraActions = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(extraActions.dream, "store");
    extraActions.dream.grantRoundActionBonus(2);
    for (const id of ["bmem:1", "bmem:2", "bmem:3", terrorCardId("paralysis")]) {
      extraActions.dream.zones.addToScene(id);
    }
    stackTopVisions(extraActions.dream, ["bmem:0"]);
    await extraActions.dream.play(abilityActorId("fight"));
    await extraActions.dream.play(abilityActorId("challenge"));
    expect(extraActions.dream.state.used).toBe(3);
    expect(extraActions.dream.actorAvailability(abilityActorId("embrace")).playable).toBe(true);
  });

  it("Make Peace can pacify a Night Terror at value 0 while it still counts in its printed contest; unupgraded Embrace cannot target it", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "store");
    dream.state.abilities.embrace.upgraded = true;
    dream.zones.addToScene(terrorCardId("paralysis"));
    await dream.play(abilityActorId("embrace"));
    const terror = dream.zones.card(terrorCardId("paralysis"));
    expect(dream.zones.hasInMemory(terror.id)).toBe(true);
    expect(terror.v).toBe(0);
    expect(terror.altered.pacified).toBe(true);
    expect(terror.altered.embraced).toBe(true);
    const score = scoreDream(dream.zones);
    expect(score.contests[0]?.darkCount).toBe(1);
    expect(score.dark).toBe(5);

    const candidates: string[] = [];
    const unupgraded = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("Embrace which card")) {
            candidates.push(...request.candidateIds);
            return pickBoard("bmem:0");
          }
          return undefined;
        },
      },
    );
    moveToActiveLocation(unupgraded.dream, "store");
    unupgraded.dream.zones.addToScene("bmem:0");
    unupgraded.dream.zones.addToScene(terrorCardId("paralysis"));
    await unupgraded.dream.play(abilityActorId("embrace"));
    expect(candidates).toEqual(["bmem:0"]);
    expect(unupgraded.dream.zones.hasInScene(terrorCardId("paralysis"))).toBe(true);

    const onlyTerror = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(onlyTerror.dream, "store");
    onlyTerror.dream.zones.addToScene(terrorCardId("paralysis"));
    expect(onlyTerror.dream.actorAvailability(abilityActorId("embrace")).playable).toBe(false);
  });

  it("Falling Forever draws +1 on reveal and banishes the highest unanchored bright card after dark", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const fallingId = terrorCardId("falling");
    stackTopVisions(dream, [fallingId, "bmem:0"]);
    moveToActiveLocation(dream, "court");
    await dream.revealVision(dream.takeVision()!);
    expect(dream.zones.hasInScene(fallingId)).toBe(true);
    expect(dream.zones.hasInScene("bmem:0")).toBe(true);
    dream.zones.card("bmem:0").v = 1;
    dream.zones.addToScene(powerCardId("dad"));
    dream.zones.card(powerCardId("dad")).v = 5;
    finishVisions(dream);
    await dream.endTurn();
    expect(dream.zones.hasInBanished(powerCardId("dad"))).toBe(true);
    expect(journalKinds(dream)).toContain("falling_banish");
  });

  it("False Awakening draws +1 and clears bookmarks while preserving a known top Fear", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const awakeningId = terrorCardId("awakening");
    dream.zones.moveVisionToBottom("dmem:0");
    dream.zones.markVisionsKnown(["dmem:0"]);
    stackTopVisions(dream, [awakeningId, "bmem:0"]);
    await dream.revealVision(dream.takeVision()!);
    expect(dream.zones.hasInScene(awakeningId)).toBe(true);
    expect(dream.zones.hasInScene("bmem:0")).toBe(true);
    expect(Object.keys(dream.snapshot.visionKnowledge.known)).toHaveLength(0);
    expect(journalKinds(dream)).toContain("terror_awakening_draw");

    const wardenId = bossCardId("warden");
    dream.zones.moveVisionToTop(wardenId);
    const bottomId = dream.zones.visionIdsInOrder.at(-1)!;
    dream.zones.markVisionsKnown([bottomId]);
    dream.zones.clearKnownVisions({ preserveTopFear: true });
    expect(dream.snapshot.visionKnowledge.topThreat).toBe(wardenId);
    expect(dream.snapshot.visionKnowledge.known[bottomId]).toBeUndefined();
    expect(dream.snapshot.visionKnowledge.known[wardenId]?.align).toBe("fear");
  });

  it("Crumbling Teeth makes the first core ability each round rest 3, subsequent abilities follow Depth IV Heavy Recovery, and ally powers rest 2", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "store");
    dream.zones.addToScene(powerCardId("blanket"));
    dream.zones.recruitAllyFromScene(powerCardId("blanket"), null);
    dream.state.abilities.embrace.upgraded = true;
    dream.zones.addToScene("bmem:0");
    dream.zones.addToScene("bmem:1");
    dream.zones.addToScene("bmem:2");
    dream.zones.addToScene(terrorCardId("teeth"));
    dream.state.bonus = 1; // four actions so the test can cover challenge, high-impact and ally rest together
    stackTopVisions(dream, ["dmem:10"]);

    await dream.play(abilityActorId("fight"));
    expect(restOf(dream, abilityActorId("fight"))).toBe(3);
    await dream.play(abilityActorId("challenge"));
    expect(restOf(dream, abilityActorId("challenge"))).toBe(3);
    expect(restOf(dream, abilityActorId("fight"))).toBe(3);
    await dream.play(abilityActorId("embrace"));
    expect(restOf(dream, abilityActorId("embrace"))).toBe(2);
    await dream.play(powerCardId("blanket"));
    expect(restOf(dream, powerCardId("blanket"))).toBe(2);

    const roundReset = createExpansionDream(
      { poolMode: "deep-rem", depth: 4, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    arrangeFirstLocation(roundReset.dream, "store");
    stackTopVisions(roundReset.dream, ["bmem:0", "bmem:1", "bmem:2"]);
    await roundReset.dream.start();
    roundReset.dream.zones.addToScene(terrorCardId("teeth"));
    await roundReset.dream.play(abilityActorId("fight"));
    expect(restOf(roundReset.dream, abilityActorId("fight"))).toBe(3);
    stackTopVisions(roundReset.dream, [
      powerCardId("dad"),
      powerCardId("mom"),
      powerCardId("pet"),
      "bmem:3",
    ]);
    await roundReset.dream.endTurn();
    expect(restOf(roundReset.dream, abilityActorId("fight"))).toBe(2);
    roundReset.dream.zones.addToScene(terrorCardId("teeth"));
    await roundReset.dream.play(abilityActorId("challenge"));
    expect(restOf(roundReset.dream, abilityActorId("challenge"))).toBe(3);
  });

  it("scores paralysis/falling/undertow/intruder in Enemies contest and awakening/teeth/scream/timeloop in Memories contest", () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 5, bossId: "warden" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    for (const id of TERROR_IDS) dream.zones.moveToMemory(terrorCardId(id));
    expect(TERROR_RULES.paralysis.contestIndex).toBe(0);
    expect(TERROR_RULES.falling.contestIndex).toBe(0);
    expect(TERROR_RULES.undertow.contestIndex).toBe(0);
    expect(TERROR_RULES.intruder.contestIndex).toBe(0);
    expect(TERROR_RULES.awakening.contestIndex).toBe(1);
    expect(TERROR_RULES.teeth.contestIndex).toBe(1);
    expect(TERROR_RULES.scream.contestIndex).toBe(1);
    expect(TERROR_RULES.timeloop.contestIndex).toBe(1);
    const score = scoreDream(dream.zones);
    expect(score.contests[0]?.darkCount).toBe(4);
    expect(score.contests[1]?.darkCount).toBe(4);
    expect(score.dark).toBe(40 + 10);
  });
});

describe("boss archetypes", () => {
  it("The Void exhausts a chosen ability for 1, banishes the top non-Fear vision, drains 2 when dark, and resists unupgraded Collapse", async () => {
    let promptTitle = "";
    let candidates: string[] = [];
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "void" },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("The Void")) {
            promptTitle = request.title;
            candidates = [...request.candidateIds];
            return pickBoard(abilityActorId("help"));
          }
          return undefined;
        },
      },
    );
    const voidId = bossCardId("void");
    const b0 = dream.zones.card("bmem:0");
    const b1 = dream.zones.card("bmem:1");
    const anchored = dream.zones.card("bmem:2");
    b0.v = 3;
    b1.v = 1;
    anchored.v = 10;
    anchored.altered.anchored = true;
    dream.zones.addToScene(b0.id);
    dream.zones.addToScene(b1.id);
    dream.zones.addToScene(anchored.id);
    stackTopVisions(dream, [voidId, "dmem:10"]);
    await dream.revealVision(dream.takeVision()!);
    expect(promptTitle).toContain("The Void: choose a ready ability to rest 1.");
    expect([...candidates].sort()).toEqual([...ALL_CORE_ACTOR_IDS].sort());
    expect(restOf(dream, abilityActorId("help"))).toBe(1);
    expect(dream.zones.hasInBanished("dmem:10")).toBe(true);
    expect(b0.v).toBe(1);
    expect(b0.altered.drained).toBe(true);
    expect(b1.v).toBe(1);
    expect(anchored.v).toBe(10);

    const brightTop = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "void" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    brightTop.dream.zones.addToScene("bmem:0");
    brightTop.dream.zones.card("bmem:0").v = 5;
    stackTopVisions(brightTop.dream, [voidId, "bmem:1"]);
    await brightTop.dream.revealVision(brightTop.dream.takeVision()!);
    expect(brightTop.dream.zones.hasInBanished("bmem:1")).toBe(true);
    expect(brightTop.dream.zones.card("bmem:0").v).toBe(5);

    const floor = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "void" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    floor.dream.zones.addToScene("bmem:0");
    floor.dream.zones.card("bmem:0").v = 1;
    stackTopVisions(floor.dream, [voidId, "dmem:10"]);
    await floor.dream.revealVision(floor.dream.takeVision()!);
    expect(floor.dream.zones.card("bmem:0").v).toBe(0);

    const collapse = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "void" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(collapse.dream, "court");
    collapse.dream.zones.addToScene(voidId);
    finishVisions(collapse.dream);
    await collapse.dream.play(abilityActorId("collapse"));
    expect(collapse.dream.zones.hasInMemory(voidId)).toBe(true);
    expect(collapse.dream.zones.hasVision(voidId)).toBe(false);
    expect(collapse.dream.fear.upgradesEarned).toBe(0);
  });

  it("The Doppelgänger gains +2 value per unpacified enemy (value > 0) in memory", () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "doppel" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const partner = dream.zones.card(enemyCardId("partner"));
    const roommate = dream.zones.card(enemyCardId("roommate"));
    const ex = dream.zones.card(enemyCardId("ex"));
    const critic = dream.zones.card(enemyCardId("critic"));
    partner.v = 4;
    roommate.v = 2;
    ex.v = 5;
    ex.altered.pacified = true;
    critic.v = 0;
    for (const card of [partner, roommate, ex, critic]) dream.zones.moveToMemory(card.id);
    const doppelId = bossCardId("doppel");
    expect(dream.snapshot.cards[doppelId]?.v).toBe(15 + 2 * 2);
    expect(dream.zones.card(doppelId).v).toBe(19);
  });

  it("The Doppelgänger in the dark phase copies the highest enemy from scene or memory, and copying Debt Collector resolves only its terminal clause while staying as a Fear", async () => {
    const memoryCopy = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "doppel" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const doppelId = bossCardId("doppel");
    memoryCopy.dream.zones.card(enemyCardId("critic")).v = 5;
    memoryCopy.dream.zones.moveToMemory(enemyCardId("critic"));
    memoryCopy.dream.zones.card(enemyCardId("roommate")).v = 2;
    memoryCopy.dream.zones.card("bmem:0").v = 3;
    memoryCopy.dream.zones.addToScene("bmem:0");
    memoryCopy.dream.zones.addToScene(enemyCardId("roommate"));
    memoryCopy.dream.zones.addToScene(doppelId);
    moveToActiveLocation(memoryCopy.dream, "court");
    finishVisions(memoryCopy.dream);
    await memoryCopy.dream.endTurn();
    expect(memoryCopy.dream.zones.card("bmem:0").kind).toBe("dmem");
    expect(memoryCopy.dream.zones.hasInMemory("bmem:0")).toBe(true);
    const memoryKinds = journalKinds(memoryCopy.dream);
    expect(memoryKinds).toContain("doppel_echo");
    expect(memoryKinds).toContain("enemy_roommate_shuffle");

    const collectorCopy = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "doppel" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(collectorCopy.dream, "store");
    const collectorId = enemyCardId("collector");
    collectorCopy.dream.zones.card(collectorId).v = 2;
    collectorCopy.dream.zones.card(enemyCardId("neighbor")).v = 1;
    collectorCopy.dream.zones.moveToMemory(enemyCardId("neighbor"));
    collectorCopy.dream.zones.addToScene(collectorId);
    collectorCopy.dream.zones.addToScene(doppelId);
    finishVisions(collectorCopy.dream);
    await collectorCopy.dream.endTurn();
    const collectorKinds = journalKinds(collectorCopy.dream);
    expect(collectorKinds).toContain("doppel_echo");
    expect(collectorKinds).toContain("enemy_collector_rest");
    expect(collectorKinds).toContain("enemy_collector_copy");
    expect(collectorKinds).not.toContain("enemy_neighbor_ruin");
    const resting = ALL_CORE_ACTOR_IDS.filter((id) => restOf(collectorCopy.dream, id) > 0);
    expect(resting).toHaveLength(1);
    expect(restOf(collectorCopy.dream, resting[0]!)).toBe(1);
    expect(collectorCopy.dream.zones.card(collectorId).v).toBe(4);
    expect(collectorCopy.dream.zones.hasVision(collectorId)).toBe(true);
    expect(collectorCopy.dream.zones.zoneOf(locationCardId("store"))).toBe("memory");
    expect(collectorCopy.dream.snapshot.outcome?.why).toContain("caught up");
  });

  it("The Clock exhausts a chosen ability for 1 before pulling 2 farthest visions, forcing the final round, and banishing a bright card on Run", async () => {
    let clockRef!: Dream;
    let roundsAtPrompt = -1;
    let promptCandidates: string[] = [];
    const clock = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "clock" },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("The Clock")) {
            roundsAtPrompt = clockRef.zones.card(locationCardId("store")).rounds ?? -1;
            promptCandidates = [...request.candidateIds];
            return pickBoard(abilityActorId("challenge"));
          }
          return undefined;
        },
      },
    );
    clockRef = clock.dream;
    const clockId = bossCardId("clock");
    const storeId = moveToActiveLocation(clockRef, "store");
    clockRef.zones.card(storeId).rounds = 1;
    clockRef.zones.moveVisionToTop(clockId);
    const tailTwo = clockRef.zones.visionIdsInOrder.slice(-2);
    await clockRef.revealVision(clockRef.takeVision()!);
    expect(roundsAtPrompt).toBe(1);
    expect([...promptCandidates].sort()).toEqual([...ALL_CORE_ACTOR_IDS].sort());
    expect(restOf(clockRef, abilityActorId("challenge"))).toBe(1);
    expect(clockRef.zones.visionIdsInOrder.slice(0, 2)).toEqual(tailTwo);
    expect(clockRef.zones.card(storeId).rounds).toBe(2);

    clockRef.zones.addToScene(powerCardId("dad"));
    clockRef.zones.addToScene(powerCardId("mom"));
    clockRef.zones.addToScene(powerCardId("pet"));
    finishVisions(clockRef);
    const banishedBefore = clockRef.zones.banishedIdsInOrder.length;
    await clockRef.play(abilityActorId("run"));
    expect(clockRef.zones.banishedIdsInOrder.length).toBe(banishedBefore + 1);

    const noLeft = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "clock" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(noLeft.dream, "store");
    noLeft.dream.zones.addToScene(clockId);
    finishVisions(noLeft.dream);
    const banishedBeforeNoLeft = noLeft.dream.zones.banishedIdsInOrder.length;
    await noLeft.dream.play(abilityActorId("run"));
    expect(noLeft.dream.zones.banishedIdsInOrder.length).toBe(banishedBeforeNoLeft);
  });

  it("The Warden exhausts a chosen ability for 1, locks the highest unanchored ally face-up, and Mom pushes it only 5 cards deep", async () => {
    let promptCandidates: string[] = [];
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "warden" },
      {
        memoryIndices: TEN_MEM_INDICES,
        responder(request) {
          if (request.kind === "pickOnBoard" && request.title.includes("The Warden")) {
            promptCandidates = [...request.candidateIds];
            return pickBoard(abilityActorId("help"));
          }
          return undefined;
        },
      },
    );
    const wardenId = bossCardId("warden");
    dream.zones.addToScene(powerCardId("dad"));
    dream.zones.addToScene(powerCardId("toy"));
    dream.zones.moveVisionToTop(wardenId);
    await dream.revealVision(dream.takeVision()!);
    expect([...promptCandidates].sort()).toEqual([...ALL_CORE_ACTOR_IDS].sort());
    expect(restOf(dream, abilityActorId("help"))).toBe(1);
    expect(dream.zones.zoneOf(powerCardId("dad"))).toBe("lockedRoom");
    expect(dream.zones.card(powerCardId("dad")).seen).toBe(true);
    expect(dream.zones.hasInScene(powerCardId("toy"))).toBe(true);

    dream.zones.returnToVisions(wardenId, { shuffle: false, fresh: true });
    dream.zones.moveVisionToTop(wardenId);
    await dream.fear.hideFromMom(dream);
    expect(dream.zones.visionIdsInOrder.indexOf(wardenId)).toBe(5);
  });
});

describe("rules errata & waking", () => {
  it("dark-phase queue is snapshotted: an Inner Critic conversion does not act this round", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "court");
    const critic = dream.zones.card(enemyCardId("critic"));
    const target = dream.zones.card("bmem:0");
    const bystander = dream.zones.card("bmem:1");
    critic.v = 5;
    target.v = 3;
    bystander.v = 2;
    dream.zones.addToScene(critic.id);
    dream.zones.addToScene(target.id);
    dream.zones.addToScene(bystander.id);
    finishVisions(dream);

    await dream.endTurn();
    expect(target.kind).toBe("dmem");
    expect(dream.zones.hasInMemory(target.id)).toBe(true);
    expect(dream.zones.hasInMemory(bystander.id)).toBe(true);
    expect(dream.zones.hasInBanished(bystander.id)).toBe(false);
    expect(journalKinds(dream)).not.toContain("dark_mem_banish");
  });

  it("dark-phase queue is snapshotted: a Bully-dragged enemy does not resolve its dark effect but still shoves", async () => {
    const { dream, events } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "court");
    const bullyId = enemyCardId("bully");
    const partnerId = enemyCardId("partner");
    const bmem = dream.zones.card("bmem:0");
    const dad = dream.zones.card(powerCardId("dad"));
    const mom = dream.zones.card(powerCardId("mom"));
    bmem.v = 5;
    dream.zones.addToScene(bullyId);
    dream.zones.addToScene(bmem.id);
    dream.zones.addToScene(dad.id);
    dream.zones.addToScene(mom.id);
    finishVisions(dream);
    dream.zones.returnToVisions(partnerId, { shuffle: false, fresh: false });

    await dream.endTurn();
    expect(hasCue(events, "enemyShove")).toBe(true);
    const shoveCues = events.flatMap((event) =>
      event.type === "cue" && event.cue.kind === "enemyShove" ? [event.cue] : [],
    );
    expect(shoveCues).toHaveLength(2);
    expect(shoveCues.map((cue) => cue.enemyId)).toEqual(
      expect.arrayContaining([bullyId, partnerId]),
    );
    expect(bmem.v).toBe(5);
    expect(dad.v).toBe(5);
    const kinds = journalKinds(dream);
    expect(kinds).not.toContain("enemy_partner_drain");
    expect(kinds.filter((kind) => kind === "ally_drifts_away")).toHaveLength(2);
  });

  it("dark-phase caps banishment to one Dark Memory and turns extra Dark Memories into -2 attrition", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "court");
    const firstDark = dream.zones.card("dmem:10");
    const secondDark = dream.zones.card("dmem:11");
    const firstBright = dream.zones.card("bmem:0");
    const secondBright = dream.zones.card("bmem:1");
    firstDark.v = 8;
    secondDark.v = 4;
    firstBright.v = 6;
    secondBright.v = 6;
    for (const card of [firstDark, secondDark, firstBright, secondBright]) {
      dream.zones.addToScene(card.id);
    }
    finishVisions(dream);

    await dream.endTurn();

    const banishedBright = [firstBright, secondBright].filter((card) =>
      dream.zones.hasInBanished(card.id),
    );
    expect(banishedBright).toHaveLength(1);
    const survivor = [firstBright, secondBright].find((card) =>
      dream.zones.hasInMemory(card.id),
    )!;
    expect(survivor).toBeDefined();
    expect(survivor.v).toBe(4);
    expect(survivor.altered.drained).toBe(true);
    expect(dream.snapshot.diagnostics?.brightPtsBanishedByDarkMem).toBe(6);
  });

  it("an extra Repressed Dark Memory drains exactly 2 with dark_mem_drain instead of stacking its Repressed drain", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 1 },
      { ranks: BASE_RANKS, memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "court");
    const highest = dream.zones.allCards().find((card) => card.kind === "dmem")!;
    const extra = dream.zones
      .allCards()
      .find((card) => card.kind === "dmem" && card.id !== highest.id)!;
    const brightA = dream.zones.card("bmem:0");
    const brightB = dream.zones.card("bmem:1");
    highest.v = 9;
    highest.altered.repressed = false;
    extra.v = 8;
    extra.altered.repressed = true;
    brightA.v = 10;
    brightB.v = 8;
    for (const card of [highest, extra, brightA, brightB]) dream.zones.addToScene(card.id);
    finishVisions(dream);

    await dream.endTurn();
    const survivor = [brightA, brightB].find((card) => !dream.zones.hasInBanished(card.id))!;
    const originalValue = survivor.id === brightA.id ? 10 : 8;
    expect(survivor.v).toBe(originalValue - 2);
    expect(journalKinds(dream).filter((kind) => kind === "dark_mem_drain")).toHaveLength(1);
    expect(journalKinds(dream)).not.toContain("repressed_drain");
  });

  it("dark-phase ties resolve dark memories before enemies", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    moveToActiveLocation(dream, "court");
    const dmem = dream.zones.card("dmem:10");
    const roommate = dream.zones.card(enemyCardId("roommate"));
    const victim = dream.zones.card("bmem:0");
    dmem.v = 5;
    roommate.v = 5;
    victim.v = 5;
    dream.zones.addToScene(dmem.id);
    dream.zones.addToScene(roommate.id);
    dream.zones.addToScene(victim.id);
    finishVisions(dream);

    await dream.endTurn();
    const kinds = journalKinds(dream);
    const darkMemoryIndex = kinds.indexOf("dark_mem_banish");
    const enemyIndex = kinds.indexOf("enemy_roommate_shuffle");
    expect(darkMemoryIndex).toBeGreaterThanOrEqual(0);
    expect(enemyIndex).toBeGreaterThan(darkMemoryIndex);
    expect(dream.zones.hasInBanished(victim.id)).toBe(true);
  });

  it("waking moves recruited allies into memory at half printed value (rounded up) and still counts them in the Allies/Enemies contest", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const dadId = powerCardId("dad");
    dream.zones.addToScene(dadId);
    dream.zones.recruitAllyFromScene(dadId, null);
    dream.zones.card(enemyCardId("critic")).v = 5;
    dream.zones.moveToMemory(enemyCardId("critic"));
    finishVisions(dream);
    await dream.start();
    expect(dream.zones.zoneOf(dadId)).toBe("memory");
    expect(dream.zones.card(dadId).v).toBe(3);
    expect(dream.zones.snapshot().allies).toHaveLength(0);
    const score = dream.snapshot.score;
    expect(score.contests[0]?.brightCount).toBe(1);
    expect(score.contests[0]?.darkCount).toBe(1);
    expect(score.contests[0]?.bonusLine).toContain("Tie, no bonus");
    expect(score.bright).toBe(3);
    expect(score.dark).toBe(5);
    expect(journalKinds(dream)).toContain("ally_retreat_room");
  });
});

describe("timing and state edge cases from the revision", () => {
  it("The Void marks the final scene when it banishes the last non-Fear vision", async () => {
    const { dream } = createExpansionDream(
      { poolMode: "deep-rem", depth: 3, bossId: "void" },
      { memoryIndices: TEN_MEM_INDICES },
    );
    const voidId = bossCardId("void");
    const keep = dream.zones.visionIdsInOrder.find((id) => id !== voidId)!;
    for (const id of [...dream.zones.visionIdsInOrder]) {
      if (id !== keep) dream.zones.takeFromVisions(id);
    }
    dream.zones.addToScene(voidId);
    await dream.fear.afterEnter(dream, voidId);
    expect(dream.zones.visionCount()).toBe(0);
    expect(dream.zones.finalScene).toBe(true);
    expect(dream.zones.hasInBanished(keep)).toBe(true);
  });

  it("Critic and Subway clear the transmuted flag when they turn a bright memory dark", async () => {
    const critic = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    ).dream;
    const criticTarget = critic.zones.card("dmem:10");
    criticTarget.kind = "bmem";
    criticTarget.v = 5;
    criticTarget.altered.transmuted = true;
    critic.zones.addToScene(criticTarget.id);
    await ENEMY_RULES.critic.resolveDark(critic);
    expect(criticTarget.kind).toBe("dmem");
    expect(criticTarget.altered.transmuted).toBe(false);

    const subway = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    ).dream;
    const subwayTarget = subway.zones.card("dmem:10");
    subwayTarget.kind = "bmem";
    subwayTarget.v = 4;
    subwayTarget.altered.transmuted = true;
    subway.zones.addToScene(subwayTarget.id);
    subway.zones.addToScene("dmem:0");
    const loc = moveToActiveLocation(subway, "subway");
    await LOCATION_RULES.subway.afterDark!(subway, subway.zones.card(loc));
    expect(subwayTarget.kind).toBe("dmem");
    expect(subwayTarget.altered.transmuted).toBe(false);
  });

  it("On Arrival resolves only on the first round and Library keeps shuffling blocked for the stay", async () => {
    const hang = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    ).dream;
    moveToActiveLocation(hang, "hang");
    stackTopVisions(hang, ["bmem:0", "bmem:1", "bmem:2", "bmem:3"]);
    hang.setActorRest(abilityActorId("help"), 1);
    await hang.start();
    expect(hang.actorRest(abilityActorId("help"))).toBe(0);
    hang.setActorRest(abilityActorId("help"), 2);
    await hang.endTurn();
    expect(hang.zones.activeLocationId).toBe(locationCardId("hang"));
    expect(hang.actorRest(abilityActorId("help"))).toBe(1);

    const library = createExpansionDream(
      { poolMode: "deep-rem", depth: 0 },
      { memoryIndices: TEN_MEM_INDICES },
    ).dream;
    moveToActiveLocation(library, "library");
    stackTopVisions(library, ["bmem:0", "bmem:1", "bmem:2", "bmem:3", "bmem:4"]);
    await library.start();
    expect(library.zones.shufflingBlocked).toBe(true);
    await library.endTurn();
    expect(library.zones.activeLocationId).toBe(locationCardId("library"));
    expect(library.zones.shufflingBlocked).toBe(true);
  });
});
