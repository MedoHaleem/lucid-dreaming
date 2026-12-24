import type { DreamContext } from "../contracts";
import type { DeckList, MemoryEntry } from "../deck";
import type { Card, MemoryRanks } from "../types";
import type { PatientId } from "./story";

/** One patient's dream: a full deck, the weights their story gives it, and their fear. */
export interface PatientDeck extends DeckList {
  id: PatientId;
  ranks: MemoryRanks;
  /** Runs once the fear has entered the scene, before the player acts. */
  fearOnEnter?: (ctx: DreamContext) => Promise<void>;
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
