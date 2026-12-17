import { describe, expect, it } from "vitest";
import { createHarness } from "../test/helpers";
import { scoreDream } from "./scoring";
import { locationCardId, powerCardId } from "./types";

describe("scoreDream", () => {
  it("adds card values and the three +5 contests, ignoring uncertain places", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const ally = powerCardId("dad");
    const enemy = "enemy:boss";
    const brightMemory = "bmem:0";
    const darkMemory = "dmem:0";
    const brightPlace = locationCardId("store");
    const darkPlace = locationCardId("prison");
    const uncertainPlace = locationCardId("dorm");

    zones.card(brightMemory).v = 6;
    zones.card(darkMemory).v = 9;
    zones.card(brightPlace).v = 4;
    zones.card(darkPlace).v = 4;
    zones.card(uncertainPlace).v = 4;
    for (const id of [ally, enemy, brightMemory, darkMemory, brightPlace, darkPlace, uncertainPlace]) {
      zones.moveToMemory(id);
    }

    const tied = scoreDream(zones);
    expect(tied).toMatchObject({ bright: 15, dark: 17, title: "You wake troubled" });
    expect(tied.bonusLines).toEqual([
      "Allies and enemies: 1 allies, 1 enemies. Tie, no bonus",
      "Memories: 1 bright memories, 1 dark memories. Tie, no bonus",
      "Places: 1 bright places, 1 dark places. Tie, no bonus",
    ]);

    const anotherBrightMemory = "bmem:1";
    zones.card(anotherBrightMemory).v = 3;
    zones.moveToMemory(anotherBrightMemory);
    const brightWins = scoreDream(zones);
    expect(brightWins).toMatchObject({
      bright: 23,
      dark: 17,
      title: "You wake at peace",
    });
    expect(brightWins.bonusLines[1]).toBe(
      "Memories: 2 bright memories, 1 dark memories. Bright +5",
    );
  });

  it("counts YOUR WORST FEAR as a dark card in the total, not in the memory contest", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    zones.moveToMemory("fear:worst");
    const score = scoreDream(zones);
    expect(score.dark).toBe(11);
    expect(score.contests[1]).toMatchObject({
      brightCount: 0,
      darkCount: 0,
      bonusLine: "Memories: 0 bright memories, 0 dark memories. Tie, no bonus",
    });
  });
});
