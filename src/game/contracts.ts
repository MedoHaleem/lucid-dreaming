import type {
  AbilityKey,
  ChoiceOption,
  DreamCue,
  DreamState,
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
  settle(ms?: number): Promise<void>;
  spot(cardId: string, caption: string, tone?: SpotTone): Promise<void>;
  unspot(): Promise<void>;
  cue(cue: DreamCue): Promise<void>;

  pickOnBoard(title: string, candidateIds: readonly string[], cancelable?: boolean): Promise<string | null>;
  pickFromFan(title: string, cardIds: readonly string[], cancelable?: boolean): Promise<string | null>;
  orderCards(title: string, cardIds: readonly string[]): Promise<string[] | null>;
  ask(title: string, options: readonly ChoiceOption[], settings?: AskSettings): Promise<string | null>;
  showCards(title: string, cardIds: readonly string[], settings?: ShowCardsSettings): Promise<void>;

  refresh(title: string): Promise<void>;
  refreshUpTo(count: number, title: string, options?: { excludeCardId?: string }): Promise<number>;
  restChosenReadyCoreAbility(title: string, restTurns: number): Promise<string | null>;
  grantRoundActionBonus(amount?: number): void;
  takeVision(cardId?: string): string | null;
  checkFinalScene(): void;
  revealVision(cardId: string): Promise<void>;
  /** Draw and reveal the top vision; returns the drawn card id (or null when the pile is empty). */
  drawVision(): Promise<string | null>;
  pushAway(cardId: string): Promise<void>;
  /** Returns true when the card was YOUR WORST FEAR and escaped instead of being banished. */
  banishFromScene(cardId: string): Promise<boolean>;
  leaveLocation(keep: boolean): Promise<void>;
  usePower(cardId: string): Promise<Resolution>;
  canUsePower(cardId: string): boolean;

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
