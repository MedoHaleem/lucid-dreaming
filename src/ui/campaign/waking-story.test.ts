import { describe, expect, it } from "vitest";
import type { PatientWaking } from "../../game/campaign/waking";
import { wakingLines } from "./waking-story";

const END = "The visions have run out.";
const waking = (given: Partial<PatientWaking>): PatientWaking => ({ outcome: "dark", scene: "dark", kept: [], carried: null, ...given });

describe("the story on the results screen", () => {
  it("says how the dream ended and what is left", () => {
    expect(wakingLines(waking({ outcome: "bright", scene: "bright", kept: ["Tea Before Sunrise", "Building A Fort"] }), END)).toEqual([
      `${END} You came back with more bright than dark.`,
      "Kept: Tea Before Sunrise and Building A Fort.",
    ]);
    expect(wakingLines(waking({}), END)).toEqual([`${END} You came back with more dark than bright.`, "No bright memory came back with you."]);
  });

  it("says that the score did not decide it when the fear ended the dream", () => {
    expect(wakingLines(waking({ scene: "fear", kept: ["Tea Before Sunrise"] }), "It caught up with you.")[0]).toBe(
      "It caught up with you. Once the fear reaches your memory, the score no longer counts.",
    );
  });

  it("tells what became of the memory that was carried in", () => {
    const name = "Tea Before Sunrise";
    expect(wakingLines(waking({ carried: { name, kept: true } }), END).slice(1)).toEqual([`You went in with ${name}, and you still have it.`]);
    expect(wakingLines(waking({ carried: { name, kept: true }, kept: ["Building A Fort"] }), END).slice(1)).toEqual([
      `You went in with ${name}, and you still have it.`,
      "Also kept: Building A Fort.",
    ]);
    expect(wakingLines(waking({ carried: { name, kept: false } }), END).slice(1)).toEqual([
      `You went in with ${name}, and came back without it.`,
      "No bright memory came back with you.",
    ]);
  });
});
