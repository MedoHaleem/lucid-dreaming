export type AbilityKey = "help" | "fight" | "embrace" | "challenge" | "run" | "collapse";

export type AllyId = "dad" | "mom" | "imag" | "bff" | "mate" | "toy" | "angel" | "pet";

export type EnemyId =
  | "boss"
  | "ex"
  | "bully"
  | "dentist"
  | "partner"
  | "devil"
  | "neighbor"
  | "roommate";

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
  | "nursing";

export type CardKind = "bmem" | "dmem" | "ally" | "enemy" | "loc" | "fear";
export type Tone = "b" | "d" | "?";
export type Alignment = "bright" | "dark" | "uncertain" | "fear";

/** An action can resolve normally, decline/cancel, or end the current scene. */
export type Resolution = boolean | "end";

/** In-scene value/alignment modifications that the board can narrate. */
export interface CardAlterations {
  pacified: boolean;
  drained: boolean;
  transmuted: boolean;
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
  };
  slots: number;
  round: number;
  log: string[];
  marks: number[];
  sceneLogStart: number;
  fear: {
    appearances: number;
    momUsed: boolean;
    pendingUpgrades: number;
  };
  score: ScoreView;
  outcome: OutcomeView | null;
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
  | { type: "summary"; lines: string[] }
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
  used: number;
  uses: number;
  challenged: boolean;
  round: number;
  slots: number;
  log: string[];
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

export const FEAR_CARD_ID = "fear:worst";
