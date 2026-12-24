import type { DreamContext } from "../contracts";
import type { DeckList, MemoryEntry } from "../deck";
import type { Card, MemoryRanks, RandomSource } from "../types";
import type { PatientId } from "./story";

/** One patient's dream: a full deck, the weights their story gives it, and their fear. */
export interface PatientDeck extends DeckList {
  id: PatientId;
  ranks: MemoryRanks;
  /** The two bright memories the patient offers; the player may carry one of them in. */
  carry: readonly [string, string];
  /** Runs once the fear has entered the scene, before the player acts. */
  fearOnEnter?: (ctx: DreamContext) => Promise<void>;
}

/** Every place draws at least this many cards, so the first round always reveals them. */
export const FIRST_CARDS = 3;

/**
 * Puts one of the patient's own cards among the first of a dealt dream: the
 * memory carried in, or else whichever comes first in the visions. It trades
 * places with the card that was there, so the fear, the piles and their sizes
 * stay as they were dealt.
 */
export function openOnPatient(
  patient: PatientDeck,
  piles: { visionIds: string[]; roomIds: string[] },
  rng: RandomSource,
  carry?: string,
): void {
  const { visionIds, roomIds } = piles;
  // Not the fear: its id is the patient's name alone.
  const own = (id: string): boolean => id.includes(`:${patient.id}_`);
  const from = carry ? visionIds.indexOf(carry) : visionIds.findIndex(own);
  if (from >= 0 && from < FIRST_CARDS) return;
  const [pile, index] = from >= 0 ? [visionIds, from] : [roomIds, roomIds.indexOf(carry!)];
  const to = rng.int(FIRST_CARDS);
  [visionIds[to], pile[index]] = [pile[index]!, visionIds[to]!];
}

/** Bright scene cards an effect may touch, strongest first. Anchored cards are protected. */
export function openBright(ctx: DreamContext): Card[] {
  return ctx.zones
    .sceneCards()
    .filter((card) => ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored)
    .sort((a, b) => b.v - a.v);
}

export function patientMemories(
  kind: "bmem" | "dmem",
  patient: PatientId,
  names: readonly string[],
): MemoryEntry[] {
  return names.map((name, index) => ({ id: `${kind}:${patient}_${index}`, name }));
}
