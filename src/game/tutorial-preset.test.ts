import { describe, expect, it } from "vitest";
import { createHarness } from "../test/helpers";
import { Dream } from "./dream";
import { HeadlessHost } from "./headless-host";
import { createRandom } from "./random";
import type { MemoryRanks, TutorialPreset } from "./types";

const TUTORIAL_RANKS: MemoryRanks = {
  bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  dark: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
};

const TUTORIAL_PRESET: TutorialPreset = {
  seed: 20260401,
  ranks: TUTORIAL_RANKS,
  // Deliberately not in build/LOCATION_IDS order and not alphabetical.
  locationIds: ["loc:heaven", "loc:tree", "loc:dream"],
  // Deliberately not in build order; includes the fear at a fixed position.
  visionIds: [
    "bmem:5",
    "enemy:bully",
    "dmem:2",
    "ally:mom",
    "ally:pet",
    "ally:dad",
    "dmem:3",
    "fear:worst",
    "enemy:boss",
    "bmem:7",
    "dmem:1",
  ],
};

function createTutorialDream(preset: TutorialPreset = TUTORIAL_PRESET): {
  dream: Dream;
  host: HeadlessHost;
} {
  let dream!: Dream;
  const host = new HeadlessHost(
    () => dream.snapshot,
    () => {
      throw new Error("Initialization must not ask the host for a choice");
    },
  );
  dream = new Dream({
    // Different from the preset ranks on purpose: the preset's ranks must win.
    ranks: {
      bright: [...TUTORIAL_RANKS.bright].reverse(),
      dark: [...TUTORIAL_RANKS.dark].reverse(),
    },
    host,
    // Different from the preset seed on purpose: the preset's seed must win.
    rng: createRandom(999),
    tutorialPreset: preset,
  });
  return { dream, host };
}

describe("Dream tutorial preset initialization", () => {
  it("uses fixed preset ranks, a preset-seeded RNG, and exact stack order with no shuffle", () => {
    const { dream } = createTutorialDream();
    const snapshot = dream.snapshot;
    const zones = snapshot.zones;

    // Fixed 1..10 ranks passed straight through, not the reversed options.ranks.
    for (let index = 0; index < 10; index++) {
      expect(snapshot.cards[`bmem:${index}`]?.v).toBe(index + 1);
      expect(snapshot.cards[`dmem:${index}`]?.v).toBe(index + 1);
    }
    expect(snapshot.cards["bmem:5"]?.v).toBe(6);
    expect(snapshot.cards["bmem:7"]?.v).toBe(8);
    expect(snapshot.cards["dmem:2"]?.v).toBe(3);

    // Exact top-to-bottom order, including the fear at its preset position.
    // No initial shuffle, no fear insertion, no room cards taken off the top.
    expect(zones.visions).toEqual(TUTORIAL_PRESET.visionIds);
    expect(zones.locations).toEqual(TUTORIAL_PRESET.locationIds);
    expect(dream.zones.visionIdsInOrder).toEqual(TUTORIAL_PRESET.visionIds);
    expect(dream.zones.locationIdsInOrder).toEqual(TUTORIAL_PRESET.locationIds);
    expect(zones.lockedRoom).toEqual([]);
    expect(zones.scene).toEqual([]);
    expect(zones.memory).toEqual([]);
    expect(zones.activeLocation).toBeNull();
    expect(zones.held).toBeNull();
    expect(zones.finalScene).toBe(false);

    // The first two random draws are the first two draws of createRandom(seed):
    // the constructor seeded from preset.seed and did not consume any of it.
    expect(dream.rng.next()).toBe(0.46507471753284335);
    expect(dream.rng.next()).toBe(0.8177711239550263);
  });

  it("leaves every card outside the preset unplaced, with no locked-room or seen cards", () => {
    const { dream } = createTutorialDream();
    const snapshot = dream.snapshot;
    const presetIds = new Set([
      ...TUTORIAL_PRESET.visionIds,
      ...TUTORIAL_PRESET.locationIds,
    ]);
    const unplaced = dream.zones
      .allCards()
      .filter((card) => !presetIds.has(card.id));

    expect(unplaced.length).toBeGreaterThan(0);
    expect(unplaced.some((card) => card.id === "bmem:0")).toBe(true);
    expect(unplaced.some((card) => card.id === "loc:home")).toBe(true);
    for (const card of unplaced) {
      expect(dream.zones.zoneOf(card.id)).toBe("unplaced");
      expect(snapshot.cards[card.id]?.seen).toBe(false);
    }

    // The full preset is active in exactly the two specified stacks; no card
    // was pulled out for the locked room and nothing was auto-selected.
    expect(snapshot.zones.visions).toHaveLength(TUTORIAL_PRESET.visionIds.length);
    expect(snapshot.zones.locations).toHaveLength(TUTORIAL_PRESET.locationIds.length);
    expect(snapshot.zones.lockedRoom).toEqual([]);
    expect(snapshot.zones.scene).toEqual([]);
    expect(snapshot.zones.activeLocation).toBeNull();
    expect(snapshot.cards["bmem:5"]?.seen).toBe(false);
  });

  it("keeps the randomized deal, fear insertion and locked room unchanged without a preset", () => {
    const { dream } = createHarness({ seed: 42 });
    const snapshot = dream.snapshot;

    // Regression gold captured from the engine before the preset extension.
    expect(snapshot.zones.visions).toEqual([
      "enemy:dentist",
      "enemy:neighbor",
      "bmem:9",
      "ally:dad",
      "enemy:roommate",
      "ally:pet",
      "bmem:1",
      "ally:angel",
      "bmem:3",
      "dmem:4",
      "enemy:bully",
      "ally:bff",
      "dmem:9",
      "enemy:ex",
      "bmem:0",
      "dmem:1",
      "dmem:3",
      "dmem:0",
      "bmem:4",
      "bmem:7",
      "dmem:7",
      "enemy:partner",
      "bmem:6",
      "dmem:2",
      "fear:worst",
      "ally:mate",
      "dmem:8",
      "bmem:8",
      "dmem:6",
      "bmem:5",
      "ally:imag",
      "enemy:boss",
      "dmem:5",
      "ally:mom",
    ]);
    expect(snapshot.zones.lockedRoom).toEqual(["enemy:devil", "ally:toy", "bmem:2"]);
    expect(snapshot.zones.locations).toEqual([
      "loc:dorm",
      "loc:hang",
      "loc:tree",
      "loc:work",
      "loc:grave",
      "loc:prison",
      "loc:dream",
      "loc:hospital",
      "loc:school",
      "loc:hell",
      "loc:store",
      "loc:happy",
      "loc:heaven",
      "loc:nursing",
      "loc:home",
    ]);
    const seen = Object.values(snapshot.cards)
      .filter((card) => card.seen)
      .map((card) => card.id);
    expect(seen).toEqual(["enemy:devil"]);
  });
});
