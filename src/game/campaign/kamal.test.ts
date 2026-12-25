import { describe, expect, it } from "vitest";
import {
  createHarness,
  promoteLocation,
  stackKnownTop,
  takeFirst,
} from "../../test/helpers";
import type { Dream } from "../dream";
import { ENEMY_RULES } from "../enemies";
import { HeadlessHost } from "../headless-host";
import { createRandom } from "../random";
import { PATIENT_DECKS } from "./patients";

const patient = PATIENT_DECKS.kamal;
const AHWAGY = "ally:kamal_ahwagy";
const STREET = "enemy:kamal_street";
const FEAR = "fear:kamal";

function place(dream: Dream, cards: Record<string, number>): void {
  for (const [id, value] of Object.entries(cards)) {
    dream.zones.addToScene(id);
    dream.zones.card(id).v = value;
  }
}

/** Empties the locked room and puts only `ids` in it. */
function lockOnly(dream: Dream, ...ids: string[]): void {
  for (const locked of [...dream.zones.lockedRoomIdsInOrder]) dream.zones.moveToMemory(locked);
  for (const id of ids) dream.zones.lockInRoom(id, false);
}

describe("the Ahwagy Who Remembers", () => {
  const ask = async (pick: string | null) => {
    const { dream } = createHarness({
      patient,
      responder: (request) => {
        expect(request).toMatchObject({ kind: "pickFromFan", cardIds: ["dmem:kamal_0", "bmem:kamal_0"] });
        return { kind: "pickFromFan", cardId: pick };
      },
    });
    lockOnly(dream, "dmem:kamal_0", "bmem:kamal_0");
    const used = await dream.usePower(AHWAGY);
    return { dream, used };
  };

  it("brings the chosen card out of the locked room and leaves the rest in sight", async () => {
    const { dream, used } = await ask("bmem:kamal_0");
    expect(used).toBe(true);
    expect(dream.zones.hasInScene("bmem:kamal_0")).toBe(true);
    expect(dream.zones.card("bmem:kamal_0").v).toBe(10);
    expect(dream.zones.lockedRoomCards().map((card) => [card.id, card.seen])).toEqual([["dmem:kamal_0", true]]);
    expect(dream.state.log.at(-1)).toBe(
      "the Ahwagy Who Remembers brings A Student Says Hello out of the locked room.",
    );
  });

  it("still counts as used when nothing is taken, because the room was seen", async () => {
    const { dream, used } = await ask(null);
    expect(used).toBe(true);
    expect(dream.zones.lockedRoomCards().every((card) => card.seen)).toBe(true);
    expect(dream.zones.sceneIdsInOrder).toEqual([]);
  });

  it("has nothing to do once the room is empty", () => {
    const { dream } = createHarness({ patient });
    lockOnly(dream);
    expect(dream.powerAvailability(AHWAGY)).toEqual({ ok: false, reason: "the locked room is empty" });
  });
});

describe("the Erased Street", () => {
  it("lowers the highest bright card by 1 for each dark card, itself included and the fear not", async () => {
    const { dream } = createHarness({ patient });
    place(dream, { "bmem:2": 4, "bmem:kamal_0": 10, "dmem:1": 2, [STREET]: 4, [FEAR]: 15 });
    await ENEMY_RULES.kamal_street.resolveDark(dream, dream.zones.card(STREET));
    expect(dream.zones.sceneCards().map((card) => card.v)).toEqual([4, 8, 2, 4, 15]);
    expect(dream.state.log.at(-1)).toBe(
      "the Erased Street wears down A Student Says Hello by 2 (value 8).",
    );
  });

  it("stops at 0 and skips an Anchored card", async () => {
    const { dream } = createHarness({ patient });
    place(dream, { "bmem:2": 1, "bmem:kamal_0": 10, "dmem:1": 2, [STREET]: 4 });
    dream.zones.card("bmem:kamal_0").altered.anchored = true;
    await ENEMY_RULES.kamal_street.resolveDark(dream);
    expect(dream.zones.sceneCards().map((card) => card.v)).toEqual([0, 10, 2, 4]);
  });
});

describe("the Unlabelled Map", () => {
  it.each([
    [9, 4],
    [8, 4],
    [1, 0],
  ])("takes the highest bright card from %i to %i", async (before, after) => {
    const { dream } = createHarness({ patient });
    place(dream, { "bmem:2": before, "ally:dad": 0, "dmem:1": 10 });
    await ENEMY_RULES.kamal_map.resolveDark(dream);
    expect(dream.zones.sceneCards().map((card) => card.v)).toEqual([after, 0, 10]);
    expect(dream.state.log.at(-1)).toMatch(/^the Unlabelled Map blots out half of Building A Fort/);
  });
});

describe("the Ahwa Of Stars", () => {
  it.each([
    { third: "bmem:2", value: 4 },
    { third: "ally:dad", value: 0 },
  ])("on arrival with $third the highest dark card is worth $value", async ({ third, value }) => {
    const { dream } = createHarness({ patient, responder: takeFirst });
    promoteLocation(dream, "kamal_ahwa");
    stackKnownTop(dream, ["dmem:1", "dmem:8", third]);
    await dream.start();
    expect(dream.zones.activeLocationId).toBe("loc:kamal_ahwa");
    expect(dream.zones.card("dmem:8").v).toBe(value);
    expect(dream.zones.card("dmem:1").v).toBe(6);
  });

  it("softens an enemy when it is the highest", async () => {
    const { dream } = createHarness({ patient, responder: takeFirst });
    promoteLocation(dream, "kamal_ahwa");
    stackKnownTop(dream, ["bmem:2", "enemy:boss", "bmem:9"]);
    await dream.start();
    expect(dream.zones.card("enemy:boss").v).toBe(2);
  });
});

describe("the Silent Classroom", () => {
  const arrive = async (opened: boolean) => {
    const { dream } = createHarness({ patient, responder: takeFirst });
    dream.state.lockedRoomOpened = opened;
    promoteLocation(dream, "kamal_classroom");
    stackKnownTop(dream, ["bmem:kamal_0", "bmem:4", "dmem:1", "ally:dad"]);
    dream.zones.card("bmem:4").v = 3;
    await dream.start();
    return dream;
  };

  it("shuts the lowest bright card in the locked room, face up", async () => {
    const dream = await arrive(false);
    expect(dream.zones.zoneOf("bmem:4")).toBe("lockedRoom");
    expect(dream.zones.card("bmem:4").seen).toBe(true);
    expect(dream.zones.sceneIdsInOrder).toEqual(["bmem:kamal_0", "dmem:1", "ally:dad"]);
  });

  it("does not lose the card when the room was opened before", async () => {
    const dream = await arrive(true);
    expect(dream.zones.visionIdsInOrder.at(-1)).toBe("bmem:4");
    expect(dream.zones.lockedRoomIdsInOrder).not.toContain("bmem:4");
  });
});

describe("The Empty Chair", () => {
  it("fades the highest bright memory here by 3 each time it appears", async () => {
    const { dream } = createHarness({ patient });
    place(dream, { "ally:dad": 9, "bmem:2": 2, "bmem:kamal_0": 8 });
    stackKnownTop(dream, [FEAR]);
    await dream.drawVision();
    expect(dream.zones.sceneCards().map((card) => card.v)).toEqual([9, 2, 5, 15]);
    expect(dream.state.log).toEqual([
      "The Empty Chair appears (value 15).",
      "The Empty Chair fades A Student Says Hello (value 5).",
    ]);
  });

  it("does the same in a fork, without touching the original dream", async () => {
    const { dream } = createHarness({ patient });
    place(dream, { "bmem:2": 2 });
    stackKnownTop(dream, [FEAR]);
    const fork: Dream = dream.fork({
      host: new HeadlessHost(() => fork.snapshot, takeFirst),
      rng: createRandom(1),
    });
    await fork.drawVision();
    expect(fork.zones.card("bmem:2").v).toBe(0);
    expect(dream.zones.card("bmem:2").v).toBe(2);
    expect(dream.zones.hasVision(FEAR)).toBe(true);
  });
});
