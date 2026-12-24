import { wakingOutcome, type DreamSnapshot, type WakingOutcome } from "../types";
import type { PatientId, WakingScene } from "./story";

/** How a patient's dream went. The results screen and the town tell it from here. */
export interface PatientWaking {
  outcome: WakingOutcome;
  /** Which scene waits in town: `outcome`, unless the worst fear ended the dream. */
  scene: WakingScene;
  /** The names of one or two bright memories that came back, or none. The patient's own go first, then the strongest. */
  kept: string[];
  /** The memory the banisher took in with him, if he did. It is not named again in `kept`. */
  carried: { name: string; kept: boolean } | null;
}

/** Longer lists stop being a story; the results screen has them all under the score. */
const NAMED = 2;

/** Reads a finished dream. `carriedId` is the memory card the player took in, if there was one. */
export function howItWent(snapshot: DreamSnapshot, patient: PatientId, carriedId?: string | null): PatientWaking {
  const { cards, zones } = snapshot;
  const outcome = wakingOutcome(snapshot.score);
  const own = (id: string): number => Number(id.startsWith(`bmem:${patient}_`));
  const kept = zones.memory
    .filter((id) => id !== carriedId && cards[id]?.kind === "bmem")
    .sort((a, b) => own(b) - own(a) || cards[b]!.v - cards[a]!.v)
    .slice(0, NAMED)
    .map((id) => cards[id]!.name);
  const carried = carriedId ? cards[carriedId] : undefined;
  return {
    outcome,
    scene: snapshot.outcome?.byFear ? "fear" : outcome,
    kept,
    carried: carried ? { name: carried.name, kept: zones.memory.includes(carried.id) } : null,
  };
}
