import { describe, expect, it } from "vitest";
import * as tutorial from "./index";

describe("src/ui/tutorial public index", () => {
  it("re-exports the preset, script, trigger helper and director from one entry point", () => {
    expect(tutorial.TUTORIAL_PRESET.seed).toBe(20260401);
    expect(tutorial.TUTORIAL_PRESET.visionIds).toHaveLength(11);
    expect(tutorial.TUTORIAL_RANKS.bright).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(tutorial.TUTORIAL_SEED).toBe(20260401);
    expect(tutorial.TUTORIAL_STEPS).toHaveLength(14);
    expect(tutorial.TUTORIAL_STEP_COUNT).toBe(14);
    expect(typeof tutorial.triggerMatches).toBe("function");
    expect(typeof tutorial.TutorialDirector).toBe("function");
  });

  it("the exported director runs the exported script with the exported preset's values", () => {
    const director = new tutorial.TutorialDirector();
    director.start();
    expect(director.currentStep).toBe(tutorial.TUTORIAL_STEPS[0]);
    expect(director.currentStep?.stepLabel).toBe("Step 1 of 14");
    expect(director.total).toBe(14);
    director.stop();
    expect(director.active).toBe(false);
  });
});
