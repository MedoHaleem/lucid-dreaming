import {
  ALL_BRIGHT_MEMORIES,
  ALL_DARK_MEMORIES,
  BRIGHT_MEMORIES,
  DARK_MEMORIES,
  EXPANSION_BRIGHT_MEMORIES,
  EXPANSION_DARK_MEMORIES,
  WAVE2_BRIGHT_MEMORIES,
  WAVE2_DARK_MEMORIES,
} from "./memories";
import {
  DIAL_CARD_ID,
  EXPANSION_CARD_ID_SET,
  WAVE1_CARD_ID_SET,
  WAVE2_CARD_ID_SET,
  bossCardId,
  isExpansionCardId,
  isWave2CardId,
  terrorCardId,
  type AllyId,
  type BossArchetypeId,
  type Card,
  type EnemyId,
  type ExpansionConfig,
  type ExpansionEdition,
  type ExpansionSnapshot,
  type GameMode,
  type JournalEntryKind,
  type LocationId,
  type LucidityDepth,
  type MemoryCount,
  type PoolMode,
  type RandomSource,
  type TerrorId,
} from "./types";

export {
  ALL_BRIGHT_MEMORIES,
  ALL_DARK_MEMORIES,
  BRIGHT_MEMORIES,
  DARK_MEMORIES,
  DIAL_CARD_ID,
  EXPANSION_BRIGHT_MEMORIES,
  EXPANSION_CARD_ID_SET,
  EXPANSION_DARK_MEMORIES,
  WAVE1_CARD_ID_SET,
  WAVE2_BRIGHT_MEMORIES,
  WAVE2_CARD_ID_SET,
  WAVE2_DARK_MEMORIES,
  bossCardId,
  isExpansionCardId,
  isWave2CardId,
  terrorCardId,
  type BossArchetypeId,
  type ExpansionConfig,
  type ExpansionEdition,
  type ExpansionSnapshot,
  type GameMode,
  type LucidityDepth,
  type MemoryCount,
  type PoolMode,
  type TerrorId,
};

export interface LucidityDepthMeta {
  depth: LucidityDepth;
  numeral: string;
  name: string;
  summary: string;
  modeATerrors: number;
  modeBTerrors: number;
}

/**
 * Single source of truth for cumulative Lucidity Depths (0–V).
 * Night Terrors scale 0 / 1 / 2* / 3 / 4* / 4* in Mode A and
 * 0 / 2* / 4* / 5 / 6* / 8* in Mode B (Deep REM Marathon);
 * even counts (*) are stratified 1:1 between Enemy-contest and Memory-contest.
 */
export const LUCIDITY_DEPTHS: readonly LucidityDepthMeta[] = [
  {
    depth: 0,
    numeral: "0",
    name: "Lucid Threshold",
    summary:
      "Expansion card pools active; no Depth penalties. Early Lucid Spark: start with 1 chosen ability upgrade (counts toward the total upgrade cap of 3). Mode A and Mode B use 0 Night Terrors and Classic Fear (15 → 17 → 19, or → 21 in Mode B, → 23 in 20+20).",
    modeATerrors: 0,
    modeBTerrors: 0,
  },
  {
    depth: 1,
    numeral: "I",
    name: "Subconscious Drift",
    summary:
      "Memories originally ranked 8–10 gain Repressed (dark) or Fragile (bright). Early Lucid Spark active (total upgrade cap 3). Night Terrors active: 1 (Mode A) / 2* (Mode B).",
    modeATerrors: 1,
    modeBTerrors: 2,
  },
  {
    depth: 2,
    numeral: "II",
    name: "Deep Vault",
    summary:
      "Deal extra cards to the locked room at setup (Mode A: 4; Mode B: 6/7/8). Waking Dark Breach: up to 2 highest dark cards in Mode A (3 in Mode B 10+10/15+15, 4 in 20+20) breach at waking. Dark-Place Fatigue: first dark location in Mode A (first 2 in Mode B) rests 1 chosen ready core ability for 1. Early Lucid Spark active (total upgrade cap 3). Night Terrors: 2* (Mode A) / 4* (Mode B).",
    modeATerrors: 2,
    modeBTerrors: 4,
  },
  {
    depth: 3,
    numeral: "III",
    name: "Lucid Fracture",
    summary:
      "Replace Classic Fear with a Boss Fear (on appearance, choose 1 ready core ability to rest 1). You cannot Run in two consecutive scenes. Post-Dark Collapse: before resolving unupgraded Collapse, the single highest-value surviving enemy resolves its dark effect (Reshape bypasses this). Early Lucid Spark active (total upgrade cap 3). Night Terrors: 3 (Mode A) / 5 (Mode B).",
    modeATerrors: 3,
    modeBTerrors: 5,
  },
  {
    depth: 4,
    numeral: "IV",
    name: "Remnant Exhaustion",
    summary:
      "Night Terrors: 4* (Mode A) / 6* (Mode B). Heavy Recovery: unupgraded Embrace and unupgraded Collapse enter rest 3 instead of rest 2 (upgrading to Make Peace / Reshape restores rest 2), and Light Rest no longer applies (Ask for Help and Challenge enter rest 3). Exhausted Resolve: no Early Lucid Spark; total permanent upgrades capped at 2 per run (maximum 2 Fear upgrades).",
    modeATerrors: 4,
    modeBTerrors: 6,
  },
  {
    depth: 5,
    numeral: "V",
    name: "Eclipse of the Mind",
    summary:
      "All Night Terrors active: 4* (Mode A) / 8* (Mode B). Enduring Nightmare: Boss Fear starts at 17 and its appearance exhaust sets your chosen ready core ability to rest 2. No Early Lucid Spark; total permanent upgrades capped at 2 per run. Total Breach & Fatigue: every dark card left in the locked room breaches at waking, Dark-Place Fatigue triggers on every dark location's first arrival and rests the chosen ability 2, and Dark wins all tied contests.",
    modeATerrors: 4,
    modeBTerrors: 8,
  },
];

export interface BossArchetypeMeta {
  id: BossArchetypeId;
  cardId: string;
  name: string;
  summary: string;
  text: string;
}

export const WAVE1_BOSS_ARCHETYPE_IDS: readonly BossArchetypeId[] = [
  "void",
  "doppel",
  "clock",
  "warden",
];

export const WAVE2_BOSS_ARCHETYPE_IDS: readonly BossArchetypeId[] = [
  "labyrinth",
  "mask",
  "leviathan",
  "marionette",
];

export const BOSS_ARCHETYPE_IDS: readonly BossArchetypeId[] = [
  ...WAVE1_BOSS_ARCHETYPE_IDS,
  ...WAVE2_BOSS_ARCHETYPE_IDS,
];

export const BOSS_ARCHETYPES: readonly BossArchetypeMeta[] = [
  {
    id: "void",
    cardId: bossCardId("void"),
    name: "The Void",
    summary:
      "Choose 1 ready core ability to rest 1 (rest 2 at Depth V), banish the top non-Fear vision, and if it was dark drain 2 from the highest unanchored bright scene card. Unupgraded Collapse cannot banish it.",
    text: "On appearance, choose 1 ready core ability to rest 1 (rest 2 at Depth V), then banish the top non-Fear vision; if that banished card is dark, also reduce the highest unanchored bright scene card's value by 2 (minimum 0). Unupgraded Collapse cannot select The Void for banishment.",
  },
  {
    id: "doppel",
    cardId: bossCardId("doppel"),
    name: "The Doppelgänger",
    summary:
      "Choose 1 ready core ability to rest 1 (rest 2 at Depth V). In the dark phase, copies the highest-value enemy's dark effect and gains +2 value per unpacified enemy in memory.",
    text: "On appearance, choose 1 ready core ability to rest 1 (rest 2 at Depth V). During the dark phase, acts at its value to copy the dark effect of the highest-value enemy in the scene or your memory. Gains +2 value for each unpacified enemy (value > 0) in your memory.",
  },
  {
    id: "clock",
    cardId: bossCardId("clock"),
    name: "The Clock",
    summary:
      "Choose 1 ready core ability to rest 1 (rest 2 at Depth V), move the two farthest visions to the top, and force the current location into its final round. Running while it is present banishes 1 random unanchored bright card left behind.",
    text: "On appearance, choose 1 ready core ability to rest 1 (rest 2 at Depth V), move the two farthest visions to the top, and force the current location into its final round. If you Run while it is present, one random unanchored bright card left behind is banished.",
  },
  {
    id: "warden",
    cardId: bossCardId("warden"),
    name: "The Warden",
    summary:
      "Choose 1 ready core ability to rest 1 (rest 2 at Depth V) and lock the highest unanchored ally in the scene face-up into the locked room. Mom pushes The Warden only five cards deep rather than to the bottom.",
    text: "On appearance, choose 1 ready core ability to rest 1 (rest 2 at Depth V), and lock the highest unanchored ally in the scene face-up into the locked room. Mom pushes The Warden only five cards deep rather than to the bottom.",
  },
  {
    id: "labyrinth",
    cardId: bossCardId("labyrinth"),
    name: "The Labyrinth",
    summary:
      "Choose 1 ready core ability to rest 1 (rest 2 at Depth V), shuffle visions (unless Infinite Library) and locations. Run and Collapse each cost +1 action while present.",
    text: "On appearance, choose 1 ready core ability to rest 1 (rest 2 at Depth V), shuffle the visions pile (clearing all Lucid Bookmarks unless shuffle-blocked by the Infinite Library) and shuffle the remaining location deck. While present, Run and Collapse each cost +1 additional action.",
  },
  {
    id: "mask",
    cardId: bossCardId("mask"),
    name: "The Mask",
    summary:
      "Choose 1 ready core ability to rest 1 (rest 2 at Depth V), and turn the lowest unanchored bright memory worth 4 or less dark (else drain 2 from highest bright). Ask for Help costs +1 action.",
    text: "On appearance, choose 1 ready core ability to rest 1 (rest 2 at Depth V), and turn the lowest-value unanchored bright memory worth 4 or less in the scene into a dark memory, keeping its value (if none is present, reduce the highest unanchored bright scene card's value by 2, minimum 0). While present, Ask for Help costs +1 additional action.",
  },
  {
    id: "leviathan",
    cardId: bossCardId("leviathan"),
    name: "The Leviathan",
    summary:
      "Choose 1 ready core ability to rest 1 (rest 2 at Depth V), flip 1 face-down locked card and release the highest face-up dark card (else drain 2). +1 value per dark location in memory.",
    text: "On appearance, choose 1 ready core ability to rest 1 (rest 2 at Depth V), flip one random face-down locked card face-up, and release the highest-value face-up dark card from the locked room into the scene, resolving any reveal effect (if none, reduce the highest unanchored bright scene card's value by 2, minimum 0). Gains +1 value for each dark location in your memory.",
  },
  {
    id: "marionette",
    cardId: bossCardId("marionette"),
    name: "The Marionette",
    summary:
      "Choose 1 ready core ability to rest 1 (rest 2 at Depth V). Recruited ally powers cost +1 action. Escaping pushes the highest unanchored bright scene card farthest away.",
    text: "On appearance, choose 1 ready core ability to rest 1 (rest 2 at Depth V). While present, using a recruited ally's power costs +1 additional action. Whenever The Marionette escapes, the highest-value unanchored bright card remaining in the scene drifts farthest from you.",
  },
];

export function bossArchetypeMeta(id: BossArchetypeId): BossArchetypeMeta {
  const found = BOSS_ARCHETYPES.find((entry) => entry.id === id);
  if (!found) throw new Error(`Unknown boss archetype: ${id}`);
  return found;
}

/** True for the named Boss Fears; the base fear and the patients' fears are not bosses. */
export function isBossFearId(cardId: string): boolean {
  return BOSS_ARCHETYPES.some((boss) => boss.cardId === cardId);
}

export function lucidityDepthMeta(depth: LucidityDepth): LucidityDepthMeta {
  const found = LUCIDITY_DEPTHS.find((entry) => entry.depth === depth);
  if (!found) throw new Error(`Unknown lucidity depth: ${depth}`);
  return found;
}

export interface TerrorRule {
  id: TerrorId;
  cardId: string;
  name: string;
  value: number;
  /** 0 = Allies/Enemies contest (Enemies), 1 = Memories contest (Dark Memories). */
  contestIndex: 0 | 1;
  text: string;
}

export const WAVE1_TERROR_IDS: readonly TerrorId[] = [
  "paralysis",
  "falling",
  "awakening",
  "teeth",
];

export const WAVE2_TERROR_IDS: readonly TerrorId[] = [
  "undertow",
  "intruder",
  "scream",
  "timeloop",
];

export const TERROR_IDS: readonly TerrorId[] = [
  ...WAVE1_TERROR_IDS,
  ...WAVE2_TERROR_IDS,
];

export const TERROR_RULES: Record<TerrorId, TerrorRule> = {
  paralysis: {
    id: "paralysis",
    cardId: terrorCardId("paralysis"),
    name: "Sleep Paralysis",
    value: 5,
    contestIndex: 0,
    text: "While present, Run is blocked, and each core ability you use after your first each round costs +1 additional action.",
  },
  falling: {
    id: "falling",
    cardId: terrorCardId("falling"),
    name: "Falling Forever",
    value: 5,
    contestIndex: 0,
    text: "On reveal, draw one additional vision. After the dark phase, if still present, banish the highest unanchored bright scene card.",
  },
  awakening: {
    id: "awakening",
    cardId: terrorCardId("awakening"),
    name: "False Awakening",
    value: 5,
    contestIndex: 1,
    text: "On reveal, draw one additional vision and erase all Lucid Bookmarks except a Fear known to be on top of the visions.",
  },
  teeth: {
    id: "teeth",
    cardId: terrorCardId("teeth"),
    name: "Crumbling Teeth",
    value: 5,
    contestIndex: 1,
    text: "While present, the first core ability you use each round enters rest 3 instead of rest 2.",
  },
  undertow: {
    id: "undertow",
    cardId: terrorCardId("undertow"),
    name: "Drowning Undertow",
    value: 5,
    contestIndex: 0,
    text: "On reveal, draw 1 additional vision. After dark cards act, reduce every unanchored bright scene card's value by 2 (minimum 0), and push one random unanchored ally in the scene back into the visions pile (shuffled).",
  },
  intruder: {
    id: "intruder",
    cardId: terrorCardId("intruder"),
    name: "Shadow Intruder",
    value: 5,
    contestIndex: 0,
    text: "While present, allies cannot be recruited into ally slots (one-shot Ask for Help powers may still be used). After dark cards act, lock the highest-value unanchored bright card remaining in the scene face-up in the locked room.",
  },
  scream: {
    id: "scream",
    cardId: terrorCardId("scream"),
    name: "Silent Scream",
    value: 5,
    contestIndex: 1,
    text: "While present, Ask for Help and using any recruited ally's power each cost +1 additional action, and borrowed abilities (Best Friend) cannot be performed.",
  },
  timeloop: {
    id: "timeloop",
    cardId: terrorCardId("timeloop"),
    name: "Time Loop",
    value: 5,
    contestIndex: 1,
    text: "On reveal, draw 1 additional vision and move the farthest vision to the top of the pile. While present, resting abilities and recruited allies cannot be refreshed, and the locked room cannot be opened. At the end of Round 1 of a 2-round location (unless the dream ends), keep Time Loop on the active location into Round 2 instead of moving it to memory.",
  },
};

export interface TerrorRevealActions {
  log(kind: JournalEntryKind, text: string): void;
  drawVision(): Promise<string | null>;
  clearKnownVisions(options?: { preserveTopFear?: boolean }): void;
  moveLastVisionsToFront(count: number): void;
  visionCount(): number;
}

/** Rule-table dispatch for Night Terror on-reveal triggers. */
export const TERROR_REVEAL_EFFECTS: Partial<
  Record<TerrorId, (actions: TerrorRevealActions) => Promise<void>>
> = {
  async falling(actions) {
    actions.log("terror_falling_draw", "Falling Forever drags another vision into the scene.");
    await actions.drawVision();
  },
  async awakening(actions) {
    actions.log("terror_awakening_draw", "False Awakening pulls another vision and clouds your Lucid Bookmarks.");
    await actions.drawVision();
    actions.clearKnownVisions({ preserveTopFear: true });
  },
  async undertow(actions) {
    actions.log("terror_undertow_draw", "Drowning Undertow pulls another vision into the scene.");
    await actions.drawVision();
  },
  async timeloop(actions) {
    actions.log("terror_timeloop_draw", "Time Loop drags another vision and loops the farthest back to the top.");
    await actions.drawVision();
    if (actions.visionCount() > 1) actions.moveLastVisionsToFront(1);
  },
};

export function terrorContestIndex(card: Pick<Card, "kind" | "contentId">): 0 | 1 | null {
  if (card.kind !== "terror") return null;
  const rule = TERROR_RULES[card.contentId as TerrorId];
  return rule ? rule.contestIndex : null;
}

export interface LucidityDialReference {
  id: typeof DIAL_CARD_ID;
  name: string;
  value: 0;
  kind: "reference";
  text: string;
  isExpansion: true;
}

/** Reference card metadata (kept outside playable decks). */
export const LUCIDITY_DIAL_REF: LucidityDialReference = {
  id: DIAL_CARD_ID,
  name: "the Lucidity Dial",
  value: 0,
  kind: "reference",
  text: "Tracks active Lucidity Depth (0–V), Boss Fear archetype, Waking Dark Breach status, Run cooldown, the 15-slot Extended rank multiset (1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10; sum 83), and the 20+20 Uncut Memories double 1–10 set (sum 110).",
  isExpansion: true,
};

export const EXPANSION_ALLY_IDS: readonly AllyId[] = [
  "sibling",
  "therapist",
  "teacher",
  "blanket",
];

export const WAVE2_ALLY_IDS: readonly AllyId[] = [
  "future",
  "companion",
  "innerchild",
  "nightlight",
];

export const ALL_EXPANSION_ALLY_IDS: readonly AllyId[] = [
  ...EXPANSION_ALLY_IDS,
  ...WAVE2_ALLY_IDS,
];

export const EXPANSION_ENEMY_IDS: readonly EnemyId[] = [
  "critic",
  "landlord",
  "cynic",
  "collector",
];

export const WAVE2_ENEMY_IDS: readonly EnemyId[] = [
  "pursuer",
  "rival",
  "saboteur",
  "backseat",
];

export const ALL_EXPANSION_ENEMY_IDS: readonly EnemyId[] = [
  ...EXPANSION_ENEMY_IDS,
  ...WAVE2_ENEMY_IDS,
];

export const EXPANSION_LOCATION_IDS: readonly LocationId[] = [
  "court",
  "subway",
  "attic",
  "library",
  "campfire",
  "rooftop",
  "mirror",
];

export const WAVE2_LOCATION_IDS: readonly LocationId[] = [
  "observatory",
  "greenhouse",
  "aquarium",
  "secretroom",
  "cloudscape",
  "studio",
  "terminal",
  "basement",
  "labyrinth",
  "stage",
  "waxmuseum",
  "stairwell",
  "crossroads",
  "poolrooms",
];

export const ALL_EXPANSION_LOCATION_IDS: readonly LocationId[] = [
  ...EXPANSION_LOCATION_IDS,
  ...WAVE2_LOCATION_IDS,
];

export const ALLY_BRACKETS: readonly (readonly AllyId[])[] = [
  ["dad", "mom", "sibling", "future"],
  ["mate", "pet", "therapist", "companion"],
  ["bff", "angel", "teacher", "innerchild"],
  ["imag", "toy", "blanket", "nightlight"],
];

export const ENEMY_BRACKETS: readonly (readonly EnemyId[])[] = [
  ["ex", "devil", "critic", "pursuer"],
  ["boss", "partner", "landlord", "rival"],
  ["bully", "dentist", "cynic", "saboteur"],
  ["neighbor", "roommate", "collector", "backseat"],
];

export const BRIGHT_LOCATION_POOL: readonly LocationId[] = [
  "home",
  "store",
  "tree",
  "hang",
  "dream",
  "heaven",
  "happy",
  "library",
  "campfire",
  "rooftop",
  "observatory",
  "greenhouse",
  "aquarium",
  "secretroom",
  "cloudscape",
  "studio",
];

export const DARK_LOCATION_POOL: readonly LocationId[] = [
  "school",
  "hell",
  "prison",
  "hospital",
  "grave",
  "work",
  "nursing",
  "court",
  "subway",
  "attic",
  "terminal",
  "basement",
  "labyrinth",
  "stage",
  "waxmuseum",
  "stairwell",
];

export const UNCERTAIN_LOCATION_POOL: readonly LocationId[] = [
  "dorm",
  "mirror",
  "crossroads",
  "poolrooms",
];

export const EXPANSION_MEMORY_COUNT = 10;

export const UNCUT_RANK_MULTISET = [
  1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10,
] as const;

export const UNCUT_20_RANK_MULTISET = [
  1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10,
] as const;

export const QUICK_START_MEMORY_RANKS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 2, 4, 5, 8, 9,
] as const;

export const QUICK_START_20_MEMORY_RANKS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
] as const;

export function rankMultisetForCount(count: MemoryCount): readonly number[] {
  if (count === 20) return UNCUT_20_RANK_MULTISET;
  if (count === 15) return UNCUT_RANK_MULTISET;
  return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
}

export function quickStartRanksForCount(count: MemoryCount): readonly number[] {
  if (count === 20) return QUICK_START_20_MEMORY_RANKS;
  if (count === 15) return QUICK_START_MEMORY_RANKS;
  return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
}

export function isUncutRankMultiset(values: readonly number[]): boolean {
  if (values.length !== UNCUT_RANK_MULTISET.length) return false;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.every((value, index) => value === UNCUT_RANK_MULTISET[index]);
}

export function isUncut20RankMultiset(values: readonly number[]): boolean {
  if (values.length !== UNCUT_20_RANK_MULTISET.length) return false;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.every((value, index) => value === UNCUT_20_RANK_MULTISET[index]);
}

export function isRankMultisetForCount(values: readonly number[], count: MemoryCount): boolean {
  const expected = rankMultisetForCount(count);
  if (values.length !== expected.length) return false;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.every((value, index) => value === expected[index]);
}

export function resolveMemoryCount(
  config: Pick<ExpansionConfig, "poolMode" | "fullMemories" | "memoryCount">,
): MemoryCount {
  if (config.poolMode !== "deep-rem") return 10;
  if (config.memoryCount === 20 || config.memoryCount === 15 || config.memoryCount === 10) {
    return config.memoryCount;
  }
  return config.fullMemories ? 20 : 10;
}

/**
 * Wave 2 Standalone carries only 15 bright + 15 dark memories, so its deep-rem
 * count caps at 15+15. Mirrors the pool size used by `sampleExpansionMemories`.
 */
export function clampMemoryCountForEdition(
  edition: ExpansionEdition,
  count: MemoryCount,
): MemoryCount {
  return edition === "wave2" && count === 20 ? 15 : count;
}

export interface SampledMemories {
  brightIndices: number[];
  darkIndices: number[];
}

/**
 * Sample bright & dark memory indices so SetupScreen presents the exact ranked list.
 * - Full edition (`"full"`): indices come from 0..19. Mode B supports 10, 15, or 20 (uncut).
 * - Wave 2 standalone (`"wave2"`): indices come from base (0..9) + Wave 2 (15..19).
 */
export function sampleExpansionMemories(
  rng: RandomSource,
  mode: PoolMode,
  fullMemoriesOrCount: boolean | MemoryCount = false,
  edition: ExpansionEdition = "full",
): SampledMemories {
  const memoryCount: MemoryCount =
    mode !== "deep-rem"
      ? 10
      : typeof fullMemoriesOrCount === "number"
        ? fullMemoriesOrCount
        : fullMemoriesOrCount
          ? 20
          : 10;
  const allowedIndices =
    edition === "wave2"
      ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 16, 17, 18, 19]
      : ALL_BRIGHT_MEMORIES.map((_, index) => index);
  const brightPool = [...allowedIndices];
  const darkPool = [...allowedIndices];
  if (mode === "deep-rem" && memoryCount >= brightPool.length) {
    return { brightIndices: brightPool, darkIndices: darkPool };
  }
  return {
    brightIndices: rng.shuffle(brightPool).slice(0, memoryCount),
    darkIndices: rng.shuffle(darkPool).slice(0, memoryCount),
  };
}

/**
 * Stratified Night Terror sampler:
 * Even counts draw exactly 1:1 from Enemy-contest and Memory-contest pools.
 * Odd counts draw `floor(n/2)` from each pool plus 1 from the remaining union.
 */
export function sampleStratifiedTerrors(
  pool: readonly TerrorId[],
  count: number,
  rng: RandomSource,
): TerrorId[] {
  const enemyPool = rng.shuffle(pool.filter((id) => TERROR_RULES[id].contestIndex === 0));
  const memPool = rng.shuffle(pool.filter((id) => TERROR_RULES[id].contestIndex === 1));
  const half = Math.floor(count / 2);
  const pickedEnemy = enemyPool.slice(0, half);
  const pickedMem = memPool.slice(0, half);
  const selected: TerrorId[] = [...pickedEnemy, ...pickedMem];
  if (selected.length < count) {
    const rest = rng.shuffle([...enemyPool.slice(half), ...memPool.slice(half)]);
    selected.push(...rest.slice(0, count - selected.length));
  }
  return rng.shuffle(selected);
}

export interface ExpansionPoolSelection {
  allyIds: AllyId[];
  enemyIds: EnemyId[];
  locationIds: LocationId[];
  terrorIds: TerrorId[];
  bossId: BossArchetypeId | null;
  brightIndices: number[];
  darkIndices: number[];
}

/**
 * Dual-mode expansion pool builder (Full 126-component collection & Wave 2 Standalone):
 * - Mode A (`dream-weave`): 2 allies/enemies per bracket (8+8), 10B/10D memories,
 *   7B/7D/1? locations (15), Night Terrors 0/1/2/3/4/4 (stratified 1:1 at even counts),
 *   Classic Fear at Depth 0–II or 1 Boss Fear at Depth III+.
 * - Mode B (`deep-rem`): all 16 allies, 16 enemies, 36 locations,
 *   Night Terrors 0/2/4/5/6/8 (stratified 1:1 at even counts),
 *   10+10, 15+15, or 20+20 memories, Classic Fear at Depth 0–II or 1 Boss Fear at Depth III+.
 */
export function buildExpansionPool(
  config: ExpansionConfig,
  rng: RandomSource,
  memoryIndices?: { bright: number[]; dark: number[] },
): ExpansionPoolSelection {
  const edition: ExpansionEdition = config.edition ?? "full";
  const memoryCount = resolveMemoryCount(config);
  const sampled = memoryIndices
    ? { brightIndices: [...memoryIndices.bright], darkIndices: [...memoryIndices.dark] }
    : sampleExpansionMemories(rng, config.poolMode, memoryCount, edition);

  const bossPool =
    edition === "wave2" ? WAVE2_BOSS_ARCHETYPE_IDS : BOSS_ARCHETYPE_IDS;
  const terrorPool =
    edition === "wave2" ? WAVE2_TERROR_IDS : TERROR_IDS;

  let bossId: BossArchetypeId | null = null;
  if (config.depth >= 3) {
    if (config.bossId && config.bossId !== "random") {
      if (!bossPool.includes(config.bossId)) {
        throw new Error(
          `Boss archetype "${config.bossId}" is not available in edition "${edition}".`,
        );
      }
      bossId = config.bossId;
    } else {
      bossId = rng.pick(bossPool);
    }
  }

  const filterEdition = <T extends string>(ids: readonly T[], kindPrefix: string): T[] =>
    edition === "wave2"
      ? ids.filter((id) => !WAVE1_CARD_ID_SET.has(`${kindPrefix}:${id}`))
      : [...ids];

  if (config.poolMode === "deep-rem") {
    const allyIds = ALLY_BRACKETS.flatMap((bracket) => filterEdition(bracket, "ally")) as AllyId[];
    const enemyIds = ENEMY_BRACKETS.flatMap((bracket) => filterEdition(bracket, "enemy")) as EnemyId[];
    const locationIds = [
      ...filterEdition(BRIGHT_LOCATION_POOL, "loc"),
      ...filterEdition(DARK_LOCATION_POOL, "loc"),
      ...filterEdition(UNCERTAIN_LOCATION_POOL, "loc"),
    ] as LocationId[];
    const terrorCount = Math.min(
      terrorPool.length,
      lucidityDepthMeta(config.depth).modeBTerrors,
    );
    const terrorIds = sampleStratifiedTerrors(terrorPool, terrorCount, rng);
    return {
      allyIds,
      enemyIds,
      locationIds,
      terrorIds,
      bossId,
      brightIndices: sampled.brightIndices,
      darkIndices: sampled.darkIndices,
    };
  }

  const allyIds = ALLY_BRACKETS.flatMap((bracket) =>
    rng.shuffle(filterEdition(bracket, "ally")).slice(0, 2),
  );
  const enemyIds = ENEMY_BRACKETS.flatMap((bracket) =>
    rng.shuffle(filterEdition(bracket, "enemy")).slice(0, 2),
  );
  const locationIds = [
    ...rng.shuffle(filterEdition(BRIGHT_LOCATION_POOL, "loc")).slice(0, 7),
    ...rng.shuffle(filterEdition(DARK_LOCATION_POOL, "loc")).slice(0, 7),
    ...rng.shuffle(filterEdition(UNCERTAIN_LOCATION_POOL, "loc")).slice(0, 1),
  ];
  const terrorCount = Math.min(
    terrorPool.length,
    lucidityDepthMeta(config.depth).modeATerrors,
  );
  const terrorIds = sampleStratifiedTerrors(terrorPool, terrorCount, rng);

  return {
    allyIds,
    enemyIds,
    locationIds,
    terrorIds,
    bossId,
    brightIndices: sampled.brightIndices,
    darkIndices: sampled.darkIndices,
  };
}

/** True for dark cards (enemies, dark memories, Night Terrors) that can breach from the locked room at waking. */
export function isBreachCard(card: Pick<Card, "kind">): boolean {
  return card.kind === "enemy" || card.kind === "dmem" || card.kind === "terror";
}

/** Mutable runtime state for an active expansion run. */
export class ExpansionRuntime {
  readonly poolMode: PoolMode;
  readonly edition: ExpansionEdition;
  readonly depth: LucidityDepth;
  readonly bossId: BossArchetypeId | null;
  readonly memoryCount: MemoryCount;
  readonly fullMemories: boolean;
  readonly memoryBrightIndices: number[];
  readonly memoryDarkIndices: number[];

  ranLastScene = false;
  breachTriggered = false;
  darkPlaceFatigueCount = 0;
  /** True during the current scene when Run was executed, cleared after the next non-run scene ends. */
  ranThisScene = false;

  constructor(
    config: ExpansionConfig,
    bossId: BossArchetypeId | null,
    memoryBrightIndices: number[],
    memoryDarkIndices: number[],
  ) {
    this.poolMode = config.poolMode;
    this.edition = config.edition ?? "full";
    this.depth = config.depth;
    this.bossId = bossId;
    this.memoryBrightIndices = [...memoryBrightIndices];
    this.memoryDarkIndices = [...memoryDarkIndices];
    this.memoryCount =
      config.poolMode !== "deep-rem"
        ? 10
        : memoryBrightIndices.length >= 20
          ? 20
          : memoryBrightIndices.length >= 15
            ? 15
            : 10;
    this.fullMemories = config.poolMode === "deep-rem" && this.memoryCount > 10;
  }

  get darkPlaceFatigueUsed(): boolean {
    return this.darkPlaceFatigueCount > 0;
  }

  get darkPlaceFatigueLimit(): number | "all" {
    if (this.depth >= 5) return "all";
    return this.poolMode === "deep-rem" ? 2 : 1;
  }

  get hasRemainingDarkPlaceFatigue(): boolean {
    const limit = this.darkPlaceFatigueLimit;
    return limit === "all" || this.darkPlaceFatigueCount < limit;
  }

  get hasRepressedAndFragile(): boolean {
    return this.depth >= 1;
  }

  get hasDeepVault(): boolean {
    return this.depth >= 2;
  }

  get hasNoConsecutiveRun(): boolean {
    return this.depth >= 3;
  }

  get hasPostDarkCollapse(): boolean {
    return this.depth >= 3;
  }

  get hasHeavyRecovery(): boolean {
    return this.depth >= 4;
  }

  get hasExhaustedResolve(): boolean {
    return this.depth >= 4;
  }

  get hasEnduringNightmare(): boolean {
    return this.depth >= 5;
  }

  get darkWinsContestTies(): boolean {
    return this.depth >= 5;
  }

  get lockedRoomSize(): number {
    const deep = this.depth >= 2;
    if (this.poolMode === "dream-weave") return deep ? 4 : 3;
    if (this.memoryCount === 20) return deep ? 8 : 6;
    if (this.memoryCount === 15) return deep ? 7 : 5;
    return deep ? 6 : 4;
  }

  get fearCrumbleAt(): 4 | 5 | 6 {
    if (this.poolMode === "dream-weave") return 4;
    if (this.memoryCount === 20) return 6;
    return 5;
  }

  get upgradeCap(): number {
    return this.depth >= 4 ? 2 : 3;
  }

  /** Independent copy preserving expansion mode and in-run counters. */
  fork(): ExpansionRuntime {
    const clone = new ExpansionRuntime(
      {
        poolMode: this.poolMode,
        edition: this.edition,
        depth: this.depth,
        bossId: this.bossId ?? "random",
        fullMemories: this.fullMemories,
        memoryCount: this.memoryCount,
      },
      this.bossId,
      this.memoryBrightIndices,
      this.memoryDarkIndices,
    );
    clone.ranLastScene = this.ranLastScene;
    clone.breachTriggered = this.breachTriggered;
    clone.darkPlaceFatigueCount = this.darkPlaceFatigueCount;
    clone.ranThisScene = this.ranThisScene;
    return clone;
  }

  get breachLimit(): number | "all" {
    if (this.depth >= 5) return "all";
    if (this.poolMode === "dream-weave") return 2;
    if (this.memoryCount === 20) return 4;
    return 3;
  }

  toSnapshot(upgradesEarned = 0): ExpansionSnapshot {
    const depthMeta = lucidityDepthMeta(this.depth);
    const bossMeta = this.bossId ? bossArchetypeMeta(this.bossId) : null;

    return {
      poolMode: this.poolMode,
      edition: this.edition,
      depth: this.depth,
      depthName: depthMeta.name,
      bossId: this.bossId,
      bossName: bossMeta?.name ?? null,
      ranLastScene: this.ranLastScene,
      breachActive: this.breachTriggered,
      fullMemories: this.fullMemories,
      memoryCount: this.memoryCount,
      lockedRoomSize: this.lockedRoomSize,
      fearCrumbleAt: this.fearCrumbleAt,
      upgradeCap: this.upgradeCap,
      upgradesEarned,
      darkPlaceFatigueUsed: this.darkPlaceFatigueUsed,
      darkPlaceFatigueCount: this.darkPlaceFatigueCount,
      darkPlaceFatigueLimit: this.darkPlaceFatigueLimit,
      breachLimit: this.breachLimit,
      memoryBrightIndices: [...this.memoryBrightIndices],
      memoryDarkIndices: [...this.memoryDarkIndices],
    };
  }
}
