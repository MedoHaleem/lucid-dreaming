export type GameMode = "base" | "expansion";
export type PoolMode = "dream-weave" | "deep-rem";
export type LucidityDepth = 0 | 1 | 2 | 3 | 4 | 5;
export type BossArchetypeId = "void" | "doppel" | "clock" | "warden";
export type TerrorId = "paralysis" | "falling" | "awakening" | "teeth";

export interface ExpansionConfig {
  poolMode: PoolMode;
  depth: LucidityDepth;
  bossId?: BossArchetypeId | "random";
  /** Mode B (`deep-rem`) only: include all 15 bright + 15 dark memories (59-vision uncut pool). */
  fullMemories?: boolean;
}

export interface ExpansionSnapshot {
  poolMode: PoolMode;
  depth: LucidityDepth;
  depthName: string;
  bossId: BossArchetypeId | null;
  bossName: string | null;
  ranLastScene: boolean;
  breachActive: boolean;
  fullMemories: boolean;
  lockedRoomSize: number;
  fearCrumbleAt: 4 | 5;
  upgradeCap: number;
  upgradesEarned: number;
  darkPlaceFatigueUsed: boolean;
  breachLimit: number | "all";
  memoryBrightIndices: number[];
  memoryDarkIndices: number[];
}

export type AbilityKey = "help" | "fight" | "embrace" | "challenge" | "run" | "collapse";

export type AllyId =
  | "dad"
  | "mom"
  | "imag"
  | "bff"
  | "mate"
  | "toy"
  | "angel"
  | "pet"
  | "sibling"
  | "therapist"
  | "teacher"
  | "blanket";

export type EnemyId =
  | "boss"
  | "ex"
  | "bully"
  | "dentist"
  | "partner"
  | "devil"
  | "neighbor"
  | "roommate"
  | "critic"
  | "landlord"
  | "cynic"
  | "collector";

export type LocationId =
  | "home"
  | "school"
  | "store"
  | "tree"
  | "hang"
  | "dream"
  | "hell"
  | "heaven"
  | "dorm"
  | "prison"
  | "hospital"
  | "grave"
  | "happy"
  | "work"
  | "nursing"
  | "court"
  | "subway"
  | "attic"
  | "library"
  | "campfire"
  | "rooftop"
  | "mirror";

export type CardKind = "bmem" | "dmem" | "ally" | "enemy" | "loc" | "fear" | "terror";
export type Tone = "b" | "d" | "?";
export type Alignment = "bright" | "dark" | "uncertain" | "fear";

/** An action can resolve normally, decline/cancel, or end the current scene. */
export type Resolution = boolean | "end";

/** In-scene value/alignment modifications that the board can narrate. */
export interface CardAlterations {
  pacified: boolean;
  drained: boolean;
  transmuted: boolean;
  embraced: boolean;
  repressed: boolean;
  fragile: boolean;
  anchored: boolean;
}

export function freshAlterations(): CardAlterations {
  return {
    pacified: false,
    drained: false,
    transmuted: false,
    embraced: false,
    repressed: false,
    fragile: false,
    anchored: false,
  };
}

export interface CardSnapshot {
  kind: CardKind;
  v: number;
  text: string;
}

export interface Card {
  id: string;
  contentId: string;
  kind: CardKind;
  name: string;
  v: number;
  text: string;
  orig: CardSnapshot;
  /** Whether a card in the locked room has been seen. Scene cards are always face up. */
  seen: boolean;
  /** Locations only: the place's current bright/dark/uncertain tone. */
  tone?: Tone;
  /** Locations only: how many visions the place draws on arrival. */
  draw?: number;
  /** Locations only: how many rounds this place has been active. */
  rounds?: number;
  /** Locations only: the rule's tone before any in-run change (e.g. Dorm's "?"). */
  origTone?: Tone;
  /** Value/alignment modifications applied in the scene. Cleared by a fresh reset. */
  altered: CardAlterations;
  /** True for cards belonging to the Shadows of the Subconscious expansion. */
  isExpansion?: boolean;
}

export type CardView = Omit<Card, "orig" | "altered"> & {
  /** The card's base/template value (orig.v), kept for value-delta storytelling. */
  origV: number;
  altered: CardAlterations;
};

export interface MemoryRanks {
  bright: number[];
  dark: number[];
}

/**
 * Deterministic starting stacks for the guided tutorial.
 *
 * When passed to `new Dream({ tutorialPreset })`, the initial shuffle is
 * skipped: locations and visions are placed in exactly the given order, no
 * cards are taken for the locked room, and cards outside these stacks stay
 * unplaced. `seed` seeds the engine PRNG for every later random draw.
 */
export interface TutorialPreset {
  seed: number;
  /** Fixed memory card values, passed straight to card construction. */
  ranks: MemoryRanks;
  /** Exact top-to-bottom upcoming location ids. */
  locationIds: string[];
  /** Exact top-to-bottom vision ids, including the fear at its chosen position. */
  visionIds: string[];
}

export interface AllySlot {
  cardId: string;
  rest: number;
}

export interface ZoneView {
  visions: string[];
  scene: string[];
  memory: string[];
  banished: string[];
  lockedRoom: string[];
  locations: string[];
  allies: AllySlot[];
  activeLocation: string | null;
  held: string | null;
  finalScene: boolean;
}

export interface ActorView {
  id: string;
  kind: "ability" | "ally";
  key?: AbilityKey;
  cardId?: string;
  name: string;
  text: string;
  rest: number;
  upgraded: boolean;
  playable: boolean;
  whyNot: string | null;
}

export interface ContestResult {
  title: string;
  brightLabel: string;
  darkLabel: string;
  brightCount: number;
  darkCount: number;
  bonusLine: string;
}

export interface ScoreView {
  bright: number;
  dark: number;
  title: string;
  contests: ContestResult[];
  bonusLines: string[];
}

export interface OutcomeView {
  why: string;
  title: string;
}

export type VisionBookmarkAlign = "bright" | "dark" | "fear";

export interface VisionBookmark {
  align: VisionBookmarkAlign;
  label: string;
}

/**
 * Deterministic knowledge about the vision stack's top and bottom, derived
 * from public moves. Unknown cards are never listed.
 */
export interface VisionKnowledgeView {
  /** Keyed by card id. */
  known: Record<string, VisionBookmark>;
  /** FEAR_CARD_ID when the top vision is known to be the fear, else null. */
  topThreat: string | null;
}

export const JOURNAL_ENTRY_KINDS = [
  // abilities.ts (9)
  "ally_retreat_room",
  "ally_join",
  "ability_ask_help",
  "ability_embrace",
  "ability_challenge",
  "ability_run",
  "clock_banish_flee",
  "ability_collapse",
  "collapse_banish",
  // dream.ts (19)
  "loc_enter",
  "loc_return",
  "dark_place_fatigue",
  "final_scene",
  "vision_drifts_farthest",
  "actor_ready",
  "falling_banish",
  "fragile_drain",
  "ally_drifts_away",
  "repressed_drain",
  "dark_mem_banish",
  "doppel_echo",
  "loc_to_memory",
  "waking_dark_breach",
  "unlock_room",
  "lucid_deepens",
  "end_visions_out",
  "end_no_places",
  "end_fear_caught",
  // enemies.ts (15)
  "enemy_boss_exhaust",
  "enemy_ex_lock",
  "enemy_bully_drag",
  "enemy_dentist_drag",
  "enemy_partner_drain",
  "enemy_devil_call",
  "enemy_neighbor_ruin",
  "enemy_roommate_shuffle",
  "enemy_critic_corrupt",
  "enemy_landlord_release",
  "enemy_landlord_obscure",
  "enemy_cynic_strip",
  "enemy_cynic_restore",
  "enemy_collector_copy",
  "enemy_collector_rest",
  // expansion.ts (2)
  "terror_falling_draw",
  "terror_awakening_draw",
  // fear.ts (11)
  "boss_void_banish",
  "boss_doppel_mimic",
  "boss_clock_pull",
  "boss_clock_final_round",
  "boss_warden_lock",
  "fear_crumble",
  "fear_appear",
  "fear_boss_exhaust",
  "fear_escape",
  "mom_push_warden",
  "mom_hide_fear",
  // locations.ts (17)
  "loc_home_sweep",
  "loc_store_hold",
  "loc_tree_toy",
  "loc_dorm_bright",
  "loc_dorm_dark",
  "loc_dorm_uncertain",
  "loc_happy_banish",
  "loc_work_drain",
  "loc_nursing_banish",
  "loc_subway_corrupt",
  "loc_attic_escape",
  "loc_library_reveal",
  "loc_campfire_consume",
  "loc_rooftop_lift",
  "loc_mirror_bright",
  "loc_mirror_dark",
  "loc_mirror_uncertain",
  // powers.ts (11)
  "ally_dad_order",
  "ally_imag_transmute",
  "ally_mate_look",
  "ally_toy_light",
  "ally_angel_banish",
  "ally_pet_return",
  "ally_sibling_swap",
  "ally_therapist_cure",
  "ally_therapist_swap",
  "ally_teacher_light",
  "ally_blanket_anchor",
] as const;

export type JournalEntryKind = (typeof JOURNAL_ENTRY_KINDS)[number];

export type JournalFinishKind = "end_visions_out" | "end_no_places" | "end_fear_caught";

export interface JournalEntry {
  kind: JournalEntryKind;
  text: string;
}

/** Current round phase shown by the turn order meter. */
export type TurnPhase = "draw" | "player" | "dark";

export interface DreamSnapshot {
  cards: Record<string, CardView>;
  zones: ZoneView;
  visionKnowledge: VisionKnowledgeView;
  actors: ActorView[];
  actions: {
    max: number;
    left: number;
    used: number;
    uses: number;
    bonus: number;
    roundBonus: number;
  };
  slots: number;
  round: number;
  phase: TurnPhase;
  lockedRoomOpened: boolean;
  log: string[];
  journal: JournalEntry[];
  marks: number[];
  sceneLogStart: number;
  fear: {
    appearances: number;
    momUsed: boolean;
    pendingUpgrades: number;
    upgradesEarned: number;
    /** Upgrade cap for this run, or null when uncapped (base mode). */
    maxUpgrades: number | null;
    maxAppearances: number;
  };
  score: ScoreView;
  outcome: OutcomeView | null;
  expansion?: ExpansionSnapshot;
}

export interface ChoiceOption {
  id: string;
  label: string;
  detail?: string;
}

export type DreamChoice =
  | {
      kind: "pickOnBoard";
      title: string;
      candidateIds: string[];
      cancelable: boolean;
    }
  | {
      kind: "chooseOption";
      title: string;
      options: ChoiceOption[];
      cancelable: boolean;
      cancelLabel?: string;
      note?: string;
    }
  | {
      kind: "pickFromFan";
      title: string;
      cardIds: string[];
      cancelable: boolean;
    }
  | {
      kind: "orderCards";
      title: string;
      cardIds: string[];
      cancelable: boolean;
    };

export type DreamAnswer =
  | { kind: "pickOnBoard"; cardId: string | null }
  | { kind: "chooseOption"; optionId: string | null }
  | { kind: "pickFromFan"; cardId: string | null }
  | { kind: "orderCards"; cardIds: string[] | null };

export type SpotTone = "boon" | "threat" | "fear";

export type DreamCue =
  | { kind: "fightPush"; cardId: string }
  | { kind: "makePeaceZero"; cardId: string }
  | { kind: "embraceGlow"; cardId: string }
  | { kind: "collapseCrumble"; cardIds: string[] }
  | { kind: "runWind"; cardIds: string[] }
  | { kind: "helpLink"; sourceId: string; targetId: string }
  | { kind: "recruitValFade"; cardId: string }
  | { kind: "abilityRefresh"; actorId: string }
  | { kind: "imagTransmute"; cardId: string }
  | { kind: "toyZero"; items: { cardId: string; from: number }[] }
  | { kind: "angelBanish"; cardId: string }
  | { kind: "petReturn"; cardId: string }
  | { kind: "deckShuffle" }
  | { kind: "unlockRoom" }
  | { kind: "fearEnter"; cardId: string; appearances: number }
  | { kind: "fearCrumble"; cardId: string }
  | { kind: "fearEscape"; cardId: string }
  | { kind: "nightmareJolt" }
  | { kind: "heavenShield"; cardIds: string[] }
  | { kind: "partnerDrain"; cardIds: string[] }
  | { kind: "bossSlam"; actorIds: string[] }
  | { kind: "exLock"; cardIds: string[] }
  | { kind: "darkSinge"; cardId: string }
  | { kind: "enemyShove"; enemyId: string; victimId: string }
  | { kind: "cardDeal"; cardId: string }
  | { kind: "locationArrive"; cardId: string; tone: Tone }
  | { kind: "challengeReveal"; cardId: string }
  | { kind: "upgradeChosen" }
  | { kind: "turnEnd" }
  | {
      kind: "dentistPullFront";
      targetIds: string[];
      zoneFrom: "visions";
      zoneTo: "visions";
      meta: { count: number };
    }
  | { kind: "devilSummonTop"; sourceId: string; targetIds: string[]; zoneTo: "visions" }
  | {
      kind: "momTuckBottom";
      sourceId: string;
      targetIds: string[];
      zoneFrom: "visions";
      zoneTo: "visions";
    }
  | {
      kind: "mateSplitLocations";
      sourceId: string;
      meta: { promotedId: string; buriedId: string | null };
    }
  | {
      kind: "bullyYankEnemy";
      sourceId: string;
      targetIds: string[];
      zoneFrom: "visions";
      zoneTo: "scene";
    }
  | {
      kind: "hearthSweep";
      sourceId: string;
      targetIds: string[];
      zoneFrom: "scene";
      zoneTo: "visions";
    }
  | { kind: "sunbeamDissolve"; sourceId: string; targetIds: string[] }
  | { kind: "memoryFade"; sourceId: string; targetIds: string[] }
  | { kind: "toneShift"; sourceId: string; meta: { tone: Tone } }
  | { kind: "workDrain"; sourceId: string; targetIds: string[] }
  | {
      kind: "bffEchoTether";
      sourceId: string;
      targetIds: string[];
      meta: { upgraded: boolean };
    }
  | { kind: "hellEscalationFlip"; targetIds: string[]; meta: { step: number } };

export type DreamEvent =
  | { type: "render" }
  | { type: "wait"; ms: number }
  | { type: "spot"; cardId: string; caption: string; tone?: SpotTone }
  | { type: "unspot" }
  | { type: "cue"; cue: DreamCue }
  | {
      type: "showCards";
      title: string;
      cardIds: string[];
      buttonLabel: string;
      note?: string;
    }
  | { type: "summary"; lines: string[]; entries?: JournalEntry[] }
  | { type: "finished" };

export interface DreamHost {
  present(event: DreamEvent): Promise<void> | void;
  choose(request: DreamChoice): Promise<DreamAnswer>;
}

export interface AbilityState {
  rest: number;
  upgraded: boolean;
}

/** Mutable engine flags shared with the internal rule modules through DreamContext. */
export interface DreamState {
  abilities: Record<AbilityKey, AbilityState>;
  bonus: number;
  roundBonus: number;
  used: number;
  uses: number;
  challenged: boolean;
  round: number;
  phase: TurnPhase;
  lockedRoomOpened: boolean;
  slots: number;
  log: string[];
  journal: JournalEntry[];
  marks: number[];
  sceneLogStart: number;
  over: { why: string } | null;
}

export interface RandomSource {
  next(): number;
  int(maxExclusive: number): number;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: T[]): T[];
}

export function abilityActorId(key: AbilityKey): string {
  return `ability:${key}`;
}

export function powerCardId(id: AllyId): string {
  return `ally:${id}`;
}

export function enemyCardId(id: EnemyId): string {
  return `enemy:${id}`;
}

export function locationCardId(id: LocationId): string {
  return `loc:${id}`;
}

export function terrorCardId(id: TerrorId): string {
  return `terror:${id}`;
}

export function bossCardId(id: BossArchetypeId): string {
  return `fear:${id}`;
}

export const FEAR_CARD_ID = "fear:worst";
export const DIAL_CARD_ID = "dial:lucidity";

export const EXPANSION_CARD_ID_SET: ReadonlySet<string> = new Set([
  // Enemies (4)
  "enemy:critic",
  "enemy:landlord",
  "enemy:cynic",
  "enemy:collector",
  // Allies (4)
  "ally:sibling",
  "ally:therapist",
  "ally:teacher",
  "ally:blanket",
  // Locations (7)
  "loc:court",
  "loc:subway",
  "loc:attic",
  "loc:library",
  "loc:campfire",
  "loc:rooftop",
  "loc:mirror",
  // Bright Memories (5)
  "bmem:10",
  "bmem:11",
  "bmem:12",
  "bmem:13",
  "bmem:14",
  // Dark Memories (5)
  "dmem:10",
  "dmem:11",
  "dmem:12",
  "dmem:13",
  "dmem:14",
  // Night Terrors (4)
  "terror:paralysis",
  "terror:falling",
  "terror:awakening",
  "terror:teeth",
  // Bosses (4)
  "fear:void",
  "fear:doppel",
  "fear:clock",
  "fear:warden",
  // Reference (1)
  DIAL_CARD_ID,
]);

/** True for all 33 playable expansion card IDs + dial:lucidity (34-card manifest). */
export function isExpansionCardId(id: string): boolean {
  return EXPANSION_CARD_ID_SET.has(id);
}
