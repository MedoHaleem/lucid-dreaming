// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { createHarness } from "../test/helpers";
import { abilityActorId, locationCardId } from "../game/types";
import { cardBackElement, faceFor, staticFaceElement } from "./card-face";

describe("card face markup and scale", () => {
  it("pairs each family with its own sigil and reading surface", () => {
    const { dream } = createHarness();
    const snapshot = dream.snapshot;
    const ability = faceFor(snapshot, abilityActorId("fight"));
    expect(ability.cls).toBe("fa");
    expect(ability.html).toContain("sigil-lucid");

    const brightMemory = faceFor(snapshot, "bmem:0");
    expect(brightMemory.cls).toBe("fb");
    expect(brightMemory.html).toContain("sigil-sun");
    expect(brightMemory.html).toContain("impasto");

    const darkMemory = faceFor(snapshot, "dmem:0");
    expect(darkMemory.cls).toBe("fd");
    expect(darkMemory.html).toContain("sigil-crescent");

    const fear = faceFor(snapshot, "fear:worst");
    expect(fear.cls).toBe("ff");
    expect(fear.html).toContain("sigil-eclipse");

    for (const tone of ["home", "prison", "dorm"] as const) {
      const location = faceFor(snapshot, locationCardId(tone));
      expect(location.html).toMatch(/sigil-(sun|crescent|mist)/);
    }
  });

  it("uses reading-scale type only where the card has room for it", () => {
    const { dream } = createHarness();
    const snapshot = dream.snapshot;

    expect(staticFaceElement(snapshot, "bmem:0", 300).dataset.scale).toBe("reading");
    expect(staticFaceElement(snapshot, "bmem:0", 150).dataset.scale).toBe("grid");
    // A landscape location in a pile is 250×155; the 480×298 preview has room for 15px rules.
    expect(staticFaceElement(snapshot, locationCardId("hell"), 250).dataset.scale).toBe("grid");
    expect(staticFaceElement(snapshot, locationCardId("hell"), 480).dataset.scale).toBe("reading");
  });

  it("keeps card backs opaque to reading text and carries the frame sigil", () => {
    const back = cardBackElement(150);
    expect(back.querySelector(".back-frame .sigil-crescent")).not.toBeNull();
    expect(back.querySelector(".impasto")).not.toBeNull();
    expect(back.querySelector(".bd")).toBeNull();
  });
});
