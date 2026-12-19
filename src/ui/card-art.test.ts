import { describe, expect, it } from "vitest";
import { WAVE2_CARD_ID_SET } from "../game/expansion";
import { createHarness } from "../test/helpers";
import { cardArtUrl, cardBackUrl, stageBackgroundUrls } from "./card-art";

describe("card artwork registry", () => {
  it("provides Starry Night artwork for every card, ability, card back, and stage background", () => {
    const { dream } = createHarness();
    const snapshot = dream.snapshot;
    const cardIds = Object.keys(snapshot.cards);
    const abilityIds = snapshot.actors
      .filter((actor) => actor.kind === "ability")
      .map((actor) => actor.id);
    const allIds = [...cardIds, ...abilityIds];

    expect(allIds).toHaveLength(58);
    const missing = allIds.filter((id) => !cardArtUrl(id));
    expect(missing).toEqual([]);
    expect(cardBackUrl("vision")).toBeTruthy();
    expect(cardBackUrl("location")).toBeTruthy();

    const backgrounds = stageBackgroundUrls();
    expect(backgrounds.neutral).toBeTruthy();
    expect(backgrounds.bright).toBeTruthy();
    expect(backgrounds.dark).toBeTruthy();
  });

  it("provides Starry Night artwork for all 40 Wave 2 (Architects of the Liminal) cards", () => {
    expect(WAVE2_CARD_ID_SET.size).toBe(40);
    const missing = [...WAVE2_CARD_ID_SET].filter((id) => !cardArtUrl(id));
    expect(missing).toEqual([]);
  });
});
