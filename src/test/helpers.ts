import type { PatientDeck } from "../game/campaign/patient";
import { Dream } from "../game/dream";
import { HeadlessHost, type HeadlessResponder } from "../game/headless-host";
import { createRandom } from "../game/random";
import type {
  DreamAnswer,
  DreamChoice,
  DreamCue,
  DreamEvent,
  DreamSnapshot,
  LocationId,
  MemoryRanks,
} from "../game/types";

export const DEFAULT_RANKS: MemoryRanks = {
  bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  dark: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
};

export interface Harness {
  dream: Dream;
  host: HeadlessHost;
}

export interface HarnessOptions {
  seed?: number;
  ranks?: MemoryRanks;
  responder?: HeadlessResponder;
  patient?: PatientDeck;
  carry?: string;
}

export function createHarness(options: HarnessOptions = {}): Harness {
  let dream!: Dream;
  const responder =
    options.responder ??
    ((request: DreamChoice): DreamAnswer => {
      throw new Error(`Unexpected choice: ${request.title}`);
    });
  const host = new HeadlessHost(() => dream.snapshot, responder);
  dream = new Dream({
    ranks: options.ranks ?? DEFAULT_RANKS,
    host,
    rng: createRandom(options.seed ?? 42),
    patient: options.patient,
    carry: options.carry,
  });
  return { dream, host };
}

export const pickBoard = (cardId: string | null): DreamAnswer => ({
  kind: "pickOnBoard",
  cardId,
});

export const pickFan = (cardId: string | null): DreamAnswer => ({
  kind: "pickFromFan",
  cardId,
});

export const order = (cardIds: string[] | null): DreamAnswer => ({
  kind: "orderCards",
  cardIds,
});

export const pickOption = (optionId: string | null): DreamAnswer => ({
  kind: "chooseOption",
  optionId,
});

/** Answers every choice by taking the first option/card; sufficient for simple flows. */
export const takeFirst: HeadlessResponder = (request: DreamChoice): DreamAnswer => {
  switch (request.kind) {
    case "pickOnBoard":
      return pickBoard(request.candidateIds[0] ?? null);
    case "pickFromFan":
      return pickFan(request.cardIds[0] ?? null);
    case "orderCards":
      return order([...request.cardIds]);
    case "chooseOption":
      return pickOption(request.options[0]?.id ?? null);
  }
};

/** Move chosen cards to the top so the next draws reveal them in that order. */
export function stackTop(dream: Dream, cardIds: readonly string[]): void {
  for (const cardId of [...cardIds].reverse()) dream.zones.moveVisionToTop(cardId);
}

/** Make a known card available in the draw pile before arranging the top cards. */
export function ensureInVisions(dream: Dream, cardId: string): void {
  if (dream.zones.zoneOf(cardId) !== "visions") {
    dream.zones.returnToVisions(cardId, { shuffle: false, fresh: true });
  }
}

/** Put known cards on top, pulling them into the draw pile if they started in the room. */
export function stackKnownTop(dream: Dream, cardIds: readonly string[]): void {
  for (const cardId of cardIds) ensureInVisions(dream, cardId);
  stackTop(dream, cardIds);
}

/** Put a named location on top of the location draw pile, ready for startRound or drawNextLocation. */
export function promoteLocation(dream: Dream, id: LocationId): string {
  const target = `loc:${id}`;
  const other = dream.zones.locationIdsInOrder.find((cardId) => cardId !== target);
  if (!other) throw new Error("No second location to swap with");
  dream.zones.promoteLocation(target, other);
  return target;
}

/** Set the active location without running a full round. */
export function setActiveLocation(dream: Dream, id: LocationId): string {
  promoteLocation(dream, id);
  return dream.zones.drawNextLocation();
}

export function cardIn(snapshot: DreamSnapshot, cardId: string) {
  const card = snapshot.cards[cardId];
  if (!card) throw new Error(`No card in snapshot: ${cardId}`);
  return card;
}

export function abilityIn(snapshot: DreamSnapshot, actorId: string) {
  const actor = snapshot.actors.find((item) => item.id === actorId);
  if (!actor) throw new Error(`No actor in snapshot: ${actorId}`);
  return actor;
}

export function choiceTitle(request: DreamChoice): string {
  return request.title;
}

export interface CapturedCue {
  cue: DreamCue;
  /** The snapshot at the exact moment the cue was presented. */
  snapshot: DreamSnapshot;
}

/**
 * Records every cue together with the snapshot visible when it was emitted.
 * Use this to assert pre-mutation cues (targets still in their source slot)
 * and post-mutation cues (targets already in their new slot).
 */
export function captureCueSnapshots(harness: Harness): CapturedCue[] {
  const captured: CapturedCue[] = [];
  const original = harness.host.present.bind(harness.host);
  harness.host.present = (event: DreamEvent): void => {
    if (event.type === "cue") captured.push({ cue: event.cue, snapshot: harness.dream.snapshot });
    original(event);
  };
  return captured;
}

/** Plain list of the cues a host has presented so far. */
export function presentedCues(harness: Harness): DreamCue[] {
  return harness.host.events.flatMap((event) => (event.type === "cue" ? [event.cue] : []));
}
