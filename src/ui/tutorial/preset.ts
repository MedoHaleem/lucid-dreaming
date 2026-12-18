import type { MemoryRanks, TutorialPreset } from "../../game/types";

/**
 * Curated, deterministic stacks for the Guided Tutorial ("The First Dream").
 *
 * The values below are the ones validated against the real engine in the
 * Guided Tutorial flow (see `docs/guided-tutorial-qa.md` and the flow tests);
 * changing any of them changes card values, the deal order, the Run drift
 * result, or the final 51/11 score asserted by the tutorial flow tests.
 *
 * Pass `TUTORIAL_PRESET` straight to `new Dream({ tutorialPreset: TUTORIAL_PRESET })`.
 * The engine copies the arrays in its constructor and consumes no randomness
 * before Run, so the preset path stays RNG-free until Step 12.
 *
 * Do not mutate this object at runtime; treat it as read-only.
 */

/** Fixed default ranks: the index of a memory is its rank, so value = index + 1. */
export const TUTORIAL_RANKS: MemoryRanks = {
  bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  dark: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
};

/** Seed for the engine PRNG: makes Run's drift set `[fear:worst, bmem:7]` exact. */
export const TUTORIAL_SEED = 20260401;

export const TUTORIAL_PRESET: TutorialPreset = {
  seed: TUTORIAL_SEED,
  ranks: TUTORIAL_RANKS,
  /** Top-to-bottom active location stack: tree (bright) → hell (dark) → home (bright). */
  locationIds: ["loc:tree", "loc:hell", "loc:home"],
  /**
   * Top-to-bottom visions draw pile (11 cards, no shuffle, empty locked room).
   * Card values with the fixed ranks: bmem:5=6, enemy:roommate=2, dmem:2=3,
   * ally:pet=4, ally:angel=3, ally:dad=5, dmem:3=4, fear:worst=11, enemy:boss=4,
   * bmem:7=8, ally:mom=5.
   */
  visionIds: [
    "bmem:5",
    "enemy:roommate",
    "dmem:2",
    "ally:pet",
    "ally:angel",
    "ally:dad",
    "dmem:3",
    "fear:worst",
    "enemy:boss",
    "bmem:7",
    "ally:mom",
  ],
};
