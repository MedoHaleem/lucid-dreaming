import { describe, expect, it } from "vitest";
import { DEFAULT_RANKS, takeFirst } from "../test/helpers";
import { PATIENT_DECKS } from "./campaign/patients";
import { Dream } from "./dream";
import { HeadlessHost } from "./headless-host";
import { createRandom } from "./random";
import type { ExpansionConfig } from "./types";

function deal(expansion?: ExpansionConfig): Dream {
  const dream: Dream = new Dream({
    ranks: DEFAULT_RANKS,
    host: new HeadlessHost(() => dream.snapshot, takeFirst),
    rng: createRandom(7),
    expansion,
  });
  return dream;
}

describe("deck lists", () => {
  // Deck order feeds the shuffle, so moving one entry changes every seeded dream.
  it.each<[string, ExpansionConfig | undefined, object]>([
    [
      "base",
      undefined,
      {
        cards: 52,
        total: 241,
        room: ["ally:dad", "ally:imag", "ally:mom"],
        visions: ["dmem:4", "bmem:9", "enemy:partner", "bmem:8", "enemy:roommate"],
        locations: ["loc:dorm", "loc:school", "loc:hospital"],
        fear: ["fear:worst", 32],
      },
    ],
    [
      "Mode A at Depth III",
      { poolMode: "dream-weave", depth: 3, edition: "full" },
      {
        cards: 55,
        total: 256,
        room: ["dmem:10", "dmem:16", "bmem:2", "bmem:5"],
        visions: ["enemy:bully", "ally:companion", "ally:teacher", "dmem:12", "dmem:13"],
        locations: ["loc:school", "loc:observatory", "loc:studio"],
        fear: ["fear:doppel", 31],
      },
    ],
    [
      "Wave 2 Mode B at Depth V",
      { poolMode: "deep-rem", depth: 5, edition: "wave2" },
      {
        cards: 78,
        total: 347,
        room: ["bmem:3", "enemy:boss", "ally:dad", "bmem:2", "enemy:saboteur", "ally:angel"],
        visions: ["ally:innerchild", "enemy:rival", "enemy:pursuer", "bmem:16", "dmem:16"],
        locations: ["loc:stairwell", "loc:store", "loc:stage"],
        fear: ["fear:labyrinth", 33],
      },
    ],
  ])("a fixed seed always deals the same %s dream", (_name, expansion, expected) => {
    const { zones, fear } = deal(expansion);
    expect({
      cards: zones.allCards().length,
      total: zones.allCards().reduce((sum, card) => sum + card.v, 0),
      room: zones.lockedRoomIdsInOrder,
      visions: zones.visionIdsInOrder.slice(0, 5),
      locations: zones.locationIdsInOrder.slice(0, 3),
      fear: [fear.cardId, zones.visionIdsInOrder.indexOf(fear.cardId)],
    }).toEqual(expected);
  });

  it("refuses to mix a patient's deck with an expansion or the tutorial", () => {
    const options = {
      ranks: DEFAULT_RANKS,
      host: { present: () => {}, choose: () => Promise.reject(new Error("no choice expected")) },
      patient: PATIENT_DECKS.mariam,
    };
    expect(() => new Dream({ ...options, expansion: { poolMode: "dream-weave", depth: 0 } })).toThrow(
      /cannot be combined/,
    );
    const tutorialPreset = { seed: 1, ranks: DEFAULT_RANKS, locationIds: [], visionIds: [] };
    expect(() => new Dream({ ...options, tutorialPreset })).toThrow(/cannot be combined/);
  });
});
