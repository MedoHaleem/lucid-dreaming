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
}

export type CardView = Omit<Card, "orig">;

export interface MemoryRanks {
  bright: number[];
  dark: number[];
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

export interface DreamSnapshot {
  cards: Record<string, CardView>;
  zones: ZoneView;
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
  | { kind: "embraceGlow"; cardId: string; bleached?: boolean }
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
  | { kind: "turnEnd" };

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
