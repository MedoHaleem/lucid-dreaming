import type {
  AbilityKey,
  ChoiceOption,
  DreamCue,
  DreamState,
  FanIntent,
  JournalEntryKind,
  RandomSource,
  Resolution,
  SpotTone,
} from "./types";
import type { DreamZones } from "./zones";
import type { FearLifecycle } from "./fear";
import type { ExpansionRuntime } from "./expansion";

export interface AskSettings {
  cancelable?: boolean;
  cancelLabel?: string;
  note?: string;
}

export interface ShowCardsSettings {
  note?: string;
  buttonLabel?: string;
}

/**
 * The internal surface shared by the action rules, location rules, powers and
 * the fear lifecycle. The browser never implements this; Dream does.
 */
export interface DreamContext {
  readonly zones: DreamZones;
  readonly fear: FearLifecycle;
  readonly state: DreamState;
  readonly rng: RandomSource;
  readonly expansion: ExpansionRuntime | null;

  log(kind: JournalEntryKind, text: string): void;
  /** Journal `text` just before the work's first line, and not at all when the work is cancelled. */
  withIntro(
    kind: JournalEntryKind,
    text: string,
    work: () => Promise<Resolution>,
  ): Promise<Resolution>;
  settle(ms?: number): Promise<void>;
  spot(cardId: string, caption: string, tone?: SpotTone): Promise<void>;
  unspot(): Promise<void>;
  cue(cue: DreamCue): Promise<void>;

  pickOnBoard(title: string, candidateIds: readonly string[], cancelable?: boolean): Promise<string | null>;
  pickFromFan(
    title: string,
    cardIds: readonly string[],
    cancelable?: boolean,
    intent?: FanIntent,
  ): Promise<string | null>;
  orderCards(title: string, cardIds: readonly string[]): Promise<string[] | null>;
  ask(title: string, options: readonly ChoiceOption[], settings?: AskSettings): Promise<string | null>;
  showCards(title: string, cardIds: readonly string[], settings?: ShowCardsSettings): Promise<void>;

  refresh(title: string): Promise<void>;
  refreshUpTo(count: number, title: string, options?: { excludeCardId?: string }): Promise<number>;
  restChosenReadyCoreAbility(title: string, restTurns: number): Promise<string | null>;
  grantRoundActionBonus(amount?: number): void;
  /** Depth III+: Run was used last scene and nothing lifts the cooldown. */
  isConsecutiveRunBlocked(): boolean;
  takeVision(cardId?: string): string | null;
  checkFinalScene(): void;
  revealVision(cardId: string): Promise<void>;
  /** Draw and reveal the top vision; returns the drawn card id (or null when the pile is empty). */
  drawVision(): Promise<string | null>;
  pushAway(cardId: string, options?: { fromFightOrRun?: boolean }): Promise<void>;
  /** Returns true when the card was YOUR WORST FEAR and escaped instead of being banished. */
  banishFromScene(cardId: string): Promise<boolean>;
  leaveLocation(keep: boolean, reason?: "run" | "collapse"): Promise<void>;
  usePower(cardId: string): Promise<Resolution>;
  canUsePower(cardId: string): boolean;

  /** Record a core ability used this round (for Hypnagogic Crossroads & Cloudscape). */
  recordAbilityUsed(key: AbilityKey): void;
  /** True while Nightlight or the Sunken Aquarium blocks ally pushes this round. */
  isAllyPushBlocked(): boolean;
  /** Block enemy and Night Terror ally pushes for the remainder of the current round. */
  blockAllyPushesForRound(): void;
  /** True while Travel Companion suppresses the active location's text this round. */
  isLocationTextBlanked(): boolean;
  /** Suppress the active location's passive/AP/after-dark text for the current round. */
  blankLocationTextForRound(): void;
  /** True while Time Loop is active in the scene (blocks all refreshes). */
  isTimeLoopActive(): boolean;
  /** True when a refresh would change at least one resting actor (Time Loop and Endless Stairwell count). */
  canRefreshAny(excludeCardId?: string): boolean;
  /** Ready actors a rest effect can pick; leaves out the one being used right now. */
  readyActorIds(): string[];

  /** Run the highest-value surviving enemy's dark effect (used by unupgraded Post-Dark Collapse). */
  runHighestSurvivingEnemy(): Promise<void>;

  actorIds(): string[];
  actorName(actorId: string): string;
  actorRest(actorId: string): number;
  setActorRest(actorId: string, rest: number): void;
}

export type ActionDescriptor =
  | { kind: "ability"; key: AbilityKey; borrowed: boolean }
  | { kind: "ally"; cardId: string; borrowed?: false };
