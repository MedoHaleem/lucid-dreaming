import {
  ALL_BRIGHT_MEMORIES,
  ALL_DARK_MEMORIES,
  BRIGHT_MEMORIES,
  DARK_MEMORIES,
  EXPANSION_BRIGHT_MEMORIES,
  EXPANSION_DARK_MEMORIES,
} from "./memories";
import {
  DIAL_CARD_ID,
  EXPANSION_CARD_ID_SET,
  bossCardId,
  isExpansionCardId,
  terrorCardId,
  type AllyId,
  type BossArchetypeId,
  type Card,
  type EnemyId,
  type ExpansionConfig,
  type ExpansionSnapshot,
  type GameMode,
  type JournalEntryKind,
  type LocationId,
  type LucidityDepth,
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
  bossCardId,
  isExpansionCardId,
  terrorCardId,
  type BossArchetypeId,
  type ExpansionConfig,
  type ExpansionSnapshot,
  type GameMode,
  type LucidityDepth,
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
 * Night Terrors scale 0 / 1 / 2 / 3 / 4 / 4 in Mode A and 0 / 2 / 3 / 4 / 4 / 4 in
 * Mode B (Deep REM Marathon); Depth 0 adds zero penalty modifiers.
 */
export const LUCIDITY_DEPTHS: readonly LucidityDepthMeta[] = [
  {
    depth: 0,
    numeral: "0",
    name: "Lucid Threshold",
    summary:
      "Expansion card pools active; no Depth penalties. Mode A and Mode B use 0 Night Terrors and Classic Fear (15 → 17 → 19, or → 21 in Mode B).",
    modeATerrors: 0,
    modeBTerrors: 0,
  },
  {
    depth: 1,
    numeral: "I",
    name: "Subconscious Drift",
    summary:
      "Memories originally ranked 8–10 gain Repressed (dark) or Fragile (bright). Night Terrors active: 1 (Mode A) / 2 (Mode B).",
    modeATerrors: 1,
    modeBTerrors: 2,
  },
  {
    depth: 2,
    numeral: "II",
    name: "Deep Vault",
    summary:
      "Deal +1 extra card to the locked room at setup. Waking Dark Breach: at waking, up to two highest-value dark cards still in the locked room move into memory. Dark-Place Fatigue: the first time you arrive at a dark location this run, choose one ready core ability to rest for 1. Night Terrors: 2 (Mode A) / 3 (Mode B).",
    modeATerrors: 2,
    modeBTerrors: 3,
  },
  {
    depth: 3,
    numeral: "III",
    name: "Lucid Fracture",
    summary:
      "Replace Classic Fear with a Boss Fear (on appearance, choose 1 ready core ability to rest 1). You cannot Run in two consecutive scenes. Post-Dark Collapse: before resolving unupgraded Collapse, the single highest-value surviving enemy resolves its dark effect (Reshape bypasses this). Night Terrors: 3 (Mode A) / 4 (Mode B).",
    modeATerrors: 3,
    modeBTerrors: 4,
  },
  {
    depth: 4,
    numeral: "IV",
    name: "Remnant Exhaustion",
    summary:
      "All 4 Night Terrors active. Heavy Recovery: unupgraded Embrace and unupgraded Collapse enter rest 3 instead of rest 2 (upgrading to Make Peace / Reshape restores rest 2). Exhausted Resolve: maximum 2 Fear upgrades per run (awarded on your first two successful Fear escapes, even if an earlier appearance drifted via Run).",
    modeATerrors: 4,
    modeBTerrors: 4,
  },
  {
    depth: 5,
    numeral: "V",
    name: "Eclipse of the Mind",
    summary:
      "Enduring Nightmare: Boss Fear starts at 17 (17 → 19 → 21, or → 23 in Mode B) and its appearance exhaust sets your chosen ready core ability to rest 2. Total Breach & Fatigue: every dark card left in the locked room breaches at waking, Dark-Place Fatigue triggers on every dark location's first arrival, and Dark wins all tied contests.",
    modeATerrors: 4,
    modeBTerrors: 4,
  },
];

export interface BossArchetypeMeta {
  id: BossArchetypeId;
  cardId: string;
  name: string;
  summary: string;
  text: string;
}

export const BOSS_ARCHETYPE_IDS: readonly BossArchetypeId[] = [
  "void",
  "doppel",
  "clock",
  "warden",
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
];

export function bossArchetypeMeta(id: BossArchetypeId): BossArchetypeMeta {
  const found = BOSS_ARCHETYPES.find((entry) => entry.id === id);
  if (!found) throw new Error(`Unknown boss archetype: ${id}`);
  return found;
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

export const TERROR_IDS: readonly TerrorId[] = [
  "paralysis",
  "falling",
  "awakening",
  "teeth",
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
};

export interface TerrorRevealActions {
  log(kind: JournalEntryKind, text: string): void;
  drawVision(): Promise<string | null>;
  clearKnownVisions(options?: { preserveTopFear?: boolean }): void;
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
  text: "Tracks active Lucidity Depth (0–V), Boss Fear archetype, Waking Dark Breach status, Run cooldown, and the 15-slot Uncut Memories rank multiset 1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10.",
  isExpansion: true,
};

export const EXPANSION_ALLY_IDS: readonly AllyId[] = [
  "sibling",
  "therapist",
  "teacher",
  "blanket",
];

export const EXPANSION_ENEMY_IDS: readonly EnemyId[] = [
  "critic",
  "landlord",
  "cynic",
  "collector",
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

export const ALLY_BRACKETS: readonly (readonly AllyId[])[] = [
  ["dad", "mom", "sibling"],
  ["mate", "pet", "therapist"],
  ["bff", "angel", "teacher"],
  ["imag", "toy", "blanket"],
];

export const ENEMY_BRACKETS: readonly (readonly EnemyId[])[] = [
  ["ex", "devil", "critic"],
  ["boss", "partner", "landlord"],
  ["bully", "dentist", "cynic"],
  ["neighbor", "roommate", "collector"],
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
];

export const UNCERTAIN_LOCATION_POOL: readonly LocationId[] = ["dorm", "mirror"];

export const EXPANSION_MEMORY_COUNT = 10;

export const UNCUT_RANK_MULTISET = [
  1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10,
] as const;

export const QUICK_START_MEMORY_RANKS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 2, 4, 5, 8, 9,
] as const;

export function isUncutRankMultiset(values: readonly number[]): boolean {
  if (values.length !== UNCUT_RANK_MULTISET.length) return false;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.every((value, index) => value === UNCUT_RANK_MULTISET[index]);
}

export interface SampledMemories {
  brightIndices: number[];
  darkIndices: number[];
}

/**
 * Sample bright & dark memory indices (0..14) so SetupScreen presents the exact
 * ranked list. Mode B (`deep-rem`) with `fullMemories: true` returns all 15+15
 * indices (uncut 59-vision pool); otherwise returns 10 distinct shuffled indices per side.
 */
export function sampleExpansionMemories(
  rng: RandomSource,
  mode: PoolMode,
  fullMemories = false,
): SampledMemories {
  const brightPool = ALL_BRIGHT_MEMORIES.map((_, index) => index);
  const darkPool = ALL_DARK_MEMORIES.map((_, index) => index);
  if (mode === "deep-rem" && fullMemories) {
    return { brightIndices: brightPool, darkIndices: darkPool };
  }
  return {
    brightIndices: rng.shuffle(brightPool).slice(0, EXPANSION_MEMORY_COUNT),
    darkIndices: rng.shuffle(darkPool).slice(0, EXPANSION_MEMORY_COUNT),
  };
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
 * Dual-mode expansion pool builder:
 * - Mode A (`dream-weave`): 2 of 3 allies/enemies per bracket [5,4,3,2],
 *   10B/10D memories, 7B/7D/1? locations (15), 0/1/2/3/4/4 Night Terrors by depth,
 *   Classic Fear at Depth 0–II or 1 Boss Fear at Depth III+.
 * - Mode B (`deep-rem`): all 12 allies, 12 enemies, 22 locations, 0/2/3/4/4/4 Night Terrors
 *   by depth, 10B/10D memories (or 15B/15D when `fullMemories` is true),
 *   Classic Fear at Depth 0–II or 1 Boss Fear at Depth III+.
 */
export function buildExpansionPool(
  config: ExpansionConfig,
  rng: RandomSource,
  memoryIndices?: { bright: number[]; dark: number[] },
): ExpansionPoolSelection {
  const sampled = memoryIndices
    ? { brightIndices: [...memoryIndices.bright], darkIndices: [...memoryIndices.dark] }
    : sampleExpansionMemories(rng, config.poolMode, config.fullMemories);

  let bossId: BossArchetypeId | null = null;
  if (config.depth >= 3) {
    bossId =
      config.bossId && config.bossId !== "random"
        ? config.bossId
        : rng.pick(BOSS_ARCHETYPE_IDS);
  }

  if (config.poolMode === "deep-rem") {
    const allyIds = ALLY_BRACKETS.flat() as AllyId[];
    const enemyIds = ENEMY_BRACKETS.flat() as EnemyId[];
    const locationIds = [
      ...BRIGHT_LOCATION_POOL,
      ...DARK_LOCATION_POOL,
      ...UNCERTAIN_LOCATION_POOL,
    ] as LocationId[];
    const terrorCount = lucidityDepthMeta(config.depth).modeBTerrors;
    const terrorIds = rng.shuffle([...TERROR_IDS]).slice(0, terrorCount);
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

  const allyIds = ALLY_BRACKETS.flatMap((bracket) => rng.shuffle([...bracket]).slice(0, 2));
  const enemyIds = ENEMY_BRACKETS.flatMap((bracket) => rng.shuffle([...bracket]).slice(0, 2));
  const locationIds = [
    ...rng.shuffle([...BRIGHT_LOCATION_POOL]).slice(0, 7),
    ...rng.shuffle([...DARK_LOCATION_POOL]).slice(0, 7),
    ...rng.shuffle([...UNCERTAIN_LOCATION_POOL]).slice(0, 1),
  ];
  const terrorCount = lucidityDepthMeta(config.depth).modeATerrors;
  const terrorIds = rng.shuffle([...TERROR_IDS]).slice(0, terrorCount);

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
  readonly depth: LucidityDepth;
  readonly bossId: BossArchetypeId | null;
  readonly fullMemories: boolean;
  readonly memoryBrightIndices: number[];
  readonly memoryDarkIndices: number[];

  ranLastScene = false;
  breachTriggered = false;
  darkPlaceFatigueUsed = false;
  /** True during the current scene when Run was executed, cleared after the next non-run scene ends. */
  ranThisScene = false;

  constructor(
    config: ExpansionConfig,
    bossId: BossArchetypeId | null,
    memoryBrightIndices: number[],
    memoryDarkIndices: number[],
  ) {
    this.poolMode = config.poolMode;
    this.depth = config.depth;
    this.bossId = bossId;
    this.fullMemories =
      config.poolMode === "deep-rem" && memoryBrightIndices.length > 10;
    this.memoryBrightIndices = [...memoryBrightIndices];
    this.memoryDarkIndices = [...memoryDarkIndices];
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
    if (this.fullMemories) return deep ? 6 : 5;
    return deep ? 5 : 4;
  }

  get fearCrumbleAt(): 4 | 5 {
    return this.poolMode === "deep-rem" ? 5 : 4;
  }

  get upgradeCap(): number {
    return this.depth >= 4 ? 2 : 3;
  }

  get breachLimit(): number | "all" {
    return this.depth >= 5 ? "all" : 2;
  }

  toSnapshot(upgradesEarned = 0): ExpansionSnapshot {
    const depthMeta = lucidityDepthMeta(this.depth);
    const bossMeta = this.bossId ? bossArchetypeMeta(this.bossId) : null;

    return {
      poolMode: this.poolMode,
      depth: this.depth,
      depthName: depthMeta.name,
      bossId: this.bossId,
      bossName: bossMeta?.name ?? null,
      ranLastScene: this.ranLastScene,
      breachActive: this.breachTriggered,
      fullMemories: this.fullMemories,
      lockedRoomSize: this.lockedRoomSize,
      fearCrumbleAt: this.fearCrumbleAt,
      upgradeCap: this.upgradeCap,
      upgradesEarned,
      darkPlaceFatigueUsed: this.darkPlaceFatigueUsed,
      breachLimit: this.breachLimit,
      memoryBrightIndices: [...this.memoryBrightIndices],
      memoryDarkIndices: [...this.memoryDarkIndices],
    };
  }
}
