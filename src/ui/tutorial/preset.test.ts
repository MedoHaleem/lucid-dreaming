import { describe, expect, it } from "vitest";
import { TUTORIAL_PRESET, TUTORIAL_RANKS } from "./preset";

describe("TUTORIAL_PRESET (curated, deterministic tutorial stacks)", () => {
  it("fixes the seed to the validated value", () => {
    expect(TUTORIAL_PRESET.seed).toBe(20260401);
  });

  it("uses the ascending default 1..10 ranks for both bright and dark memories", () => {
    expect(TUTORIAL_RANKS).toEqual({
      bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      dark: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    });
    expect(TUTORIAL_PRESET.ranks).toEqual(TUTORIAL_RANKS);
    expect(TUTORIAL_PRESET.ranks.bright).toHaveLength(10);
    expect(TUTORIAL_PRESET.ranks.dark).toHaveLength(10);
  });

  it("uses the exact top-to-bottom location stack [tree, hell, home]", () => {
    expect(TUTORIAL_PRESET.locationIds).toEqual(["loc:tree", "loc:hell", "loc:home"]);
  });

  it("uses the exact 11-card top-to-bottom vision stack validated by the exploration report", () => {
    expect(TUTORIAL_PRESET.visionIds).toEqual([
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
    ]);
    expect(TUTORIAL_PRESET.visionIds).toHaveLength(11);
    expect(new Set(TUTORIAL_PRESET.visionIds).size).toBe(11);
  });

  it("is a plain TutorialPreset object whose keys are exactly the engine contract", () => {
    expect(Object.keys(TUTORIAL_PRESET).sort()).toEqual([
      "locationIds",
      "ranks",
      "seed",
      "visionIds",
    ]);
    expect(Object.keys(TUTORIAL_PRESET.ranks).sort()).toEqual(["bright", "dark"]);
  });
});
