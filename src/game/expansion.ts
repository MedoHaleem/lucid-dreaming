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
}

/**
 * Single source of truth for cumulative Lucidity Depths (0–V).
 * Mode B (Deep REM Marathon) always includes all 4 Night Terrors regardless of
 * depth; Depth 0 adds zero penalty modifiers.
 */
export const LUCIDITY_DEPTHS: readonly LucidityDepthMeta[] = [
  {
    depth: 0,
    numeral: "0",
    name: "Lucid Threshold",
    summary: "Expansion pools active. 0 Night Terrors in both Mode A and Mode B (no depth penalties).",
    modeATerrors: 0,
  },
  {
    depth: 1,
    numeral: "I",
    name: "Subconscious Drift",
    summary: "Memories ranked 8–10 become Repressed (dark) or Fragile (bright). +1 Night Terror in Mode A.",
    modeATerrors: 1,
  },
  {
    depth: 2,
    numeral: "II",
    name: "Deep Vault",
    summary: "4 hidden locked-room cards, Waking Dark Breach before scoring, Dark-Place Fatigue. 2 Night Terrors in Mode A.",
    modeATerrors: 2,
  },
  {
    depth: 3,
    numeral: "III",
    name: "Lucid Fracture",
    summary: "No consecutive Run, Post-Dark Collapse, Named Boss Fear. 3 Night Terrors in Mode A.",
    modeATerrors: 3,
  },
  {
    depth: 4,
    numeral: "IV",
    name: "Remnant Exhaustion",
    summary: "All 4 Night Terrors, Heavy Recovery (Embrace & Collapse rest 3), max 2 Fear upgrades.",
    modeATerrors: 4,
  },
  {
    depth: 5,
    numeral: "V",
    name: "Eclipse of the Mind",
    summary: "Enduring Nightmare (13/15/17/19, crumbles on 5th) and Dark wins contest ties.",
    modeATerrors: 4,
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
    summary: "Exhausts 1 ready ability and banishes the bottom vision. Un-upgraded Collapse cannot banish it.",
    text: "On appearance: rests 1 ready ability (2) and banishes the bottom vision. Un-upgraded Collapse cannot banish The Void.",
  },
  {
    id: "doppel",
    cardId: bossCardId("doppel"),
    name: "The Doppelgänger",
    summary: "Copies the highest Enemy's dark effect and gains +1 value per embraced or transmuted memory.",
    text: "On appearance: rests 1 ready ability (2) and copies the highest Enemy's dark effect. +1 value per embraced or transmuted memory.",
  },
  {
    id: "clock",
    cardId: bossCardId("clock"),
    name: "The Clock",
    summary: "Pulls 2 farthest visions forward and forces the location's final round. Run banishes 1 bright card.",
    text: "On appearance: rests 1 ready ability (2), pulls the 2 farthest visions forward, and forces this place's final round. Run banishes 1 random bright card left behind.",
  },
  {
    id: "warden",
    cardId: bossCardId("warden"),
    name: "The Warden",
    summary: "Locks the highest un-anchored Ally into the locked room. Mom pushes it only 5 cards deep.",
    text: "On appearance: rests 1 ready ability (2) and locks the highest un-anchored Ally here into the locked room. Mom pushes it only 5 cards deep.",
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
    text: "While here, Run is blocked and you may use only 1 ability this round. Immune to Embrace.",
  },
  falling: {
    id: "falling",
    cardId: terrorCardId("falling"),
    name: "Falling Forever",
    value: 5,
    contestIndex: 0,
    text: "On reveal, draw +1 vision. After Dark Phase, if still here, banishes the highest un-anchored bright card. Immune to Embrace.",
  },
  awakening: {
    id: "awakening",
    cardId: terrorCardId("awakening"),
    name: "False Awakening",
    value: 5,
    contestIndex: 1,
    text: "On reveal, draw +1 vision and forget all Lucid Bookmarks except top-stacked Fear. Immune to Embrace.",
  },
  teeth: {
    id: "teeth",
    cardId: terrorCardId("teeth"),
    name: "Crumbling Teeth",
    value: 5,
    contestIndex: 1,
    text: "While here, any core ability you use enters rest 3 instead of 2. Immune to Embrace.",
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
  text: "Tracks active Lucidity Depth (0–V), Boss Fear archetype, Waking Dark Breach status, and Run cooldown.",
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
 *   10B/10D memories, 7B/7D/1? locations (15), 0/1/2/3/4/4 Night Terrors by depth, 1 Fear.
 * - Mode B (`deep-rem`): all 12 allies, 12 enemies, 22 locations, 0 Night Terrors at Depth 0
 *   and all 4 at Depth I+, 10B/10D memories (or 15B/15D when `fullMemories` is true), 1 Fear.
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
  if (config.bossId && config.bossId !== "random") {
    bossId = config.bossId;
  } else if (config.depth >= 3) {
    bossId = rng.pick(BOSS_ARCHETYPE_IDS);
  }

  if (config.poolMode === "deep-rem") {
    const allyIds = ALLY_BRACKETS.flat() as AllyId[];
    const enemyIds = ENEMY_BRACKETS.flat() as EnemyId[];
    const locationIds = [
      ...BRIGHT_LOCATION_POOL,
      ...DARK_LOCATION_POOL,
      ...UNCERTAIN_LOCATION_POOL,
    ] as LocationId[];
    return {
      allyIds,
      enemyIds,
      locationIds,
      terrorIds: config.depth === 0 ? [] : [...TERROR_IDS],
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

export function isBreachCard(card: Pick<Card, "kind">): boolean {
  return card.kind === "enemy" || card.kind === "dmem" || card.kind === "terror";
}

/** Mutable runtime state for an active expansion run. */
export class ExpansionRuntime {
  readonly poolMode: PoolMode;
  readonly depth: LucidityDepth;
  readonly bossId: BossArchetypeId | null;
  readonly memoryBrightIndices: number[];
  readonly memoryDarkIndices: number[];

  ranLastScene = false;
  breachTriggered = false;
  collectorCopies = 0;
  doppelCopiedEnemyId: EnemyId | null = null;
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

  toSnapshot(lockedRoomCards: readonly Card[]): ExpansionSnapshot {
    const depthMeta = lucidityDepthMeta(this.depth);
    const bossMeta = this.bossId ? bossArchetypeMeta(this.bossId) : null;
    const breachActive =
      this.breachTriggered || (this.hasDeepVault && lockedRoomCards.some((card) => isBreachCard(card)));

    return {
      poolMode: this.poolMode,
      depth: this.depth,
      depthName: depthMeta.name,
      bossId: this.bossId,
      bossName: bossMeta?.name ?? null,
      ranLastScene: this.ranLastScene,
      breachActive,
      memoryBrightIndices: [...this.memoryBrightIndices],
      memoryDarkIndices: [...this.memoryDarkIndices],
    };
  }
}
