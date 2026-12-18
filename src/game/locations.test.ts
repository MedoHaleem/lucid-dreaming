import { describe, expect, it } from "vitest";
import {
  createHarness,
  ensureInVisions,
  pickBoard,
  promoteLocation,
  stackKnownTop,
  stackTop,
} from "../test/helpers";
import { abilityActorId, FEAR_CARD_ID, locationCardId, powerCardId } from "./types";

function topNonFear(dream: ReturnType<typeof createHarness>["dream"], count: number): string[] {
  return dream.zones.visionIdsInOrder.filter((id) => id !== FEAR_CARD_ID).slice(0, count);
}

describe("location rules", () => {
  it("start() deals the top location, draws its visions, marks the round and logs its name", async () => {
    const { dream } = createHarness();
    const top = topNonFear(dream, 3);
    stackTop(dream, top);
    promoteLocation(dream, "heaven");

    await dream.start();

    const snapshot = dream.snapshot;
    expect(snapshot.round).toBe(1);
    expect(snapshot.zones.activeLocation).toBe(locationCardId("heaven"));
    expect(snapshot.zones.scene).toEqual(top);
    expect(snapshot.cards[locationCardId("heaven")]).toMatchObject({ rounds: 1, draw: 3 });
    expect(snapshot.log[0]).toBe("Heaven.");
    expect(snapshot.outcome).toBeNull();
  });

  it("Home sends away dark cards when one of its named memories or allies is present", async () => {
    const { dream } = createHarness();
    const top = [
      powerCardId("dad"),
      "bmem:2", // Building A Fort
      "enemy:boss",
      "dmem:0",
      powerCardId("mom"),
    ];
    stackKnownTop(dream, top);
    promoteLocation(dream, "home");

    await dream.start();

    const snapshot = dream.snapshot;
    expect(snapshot.zones.scene).toEqual([powerCardId("dad"), "bmem:2", powerCardId("mom")]);
    expect(snapshot.zones.visions).toContain("enemy:boss");
    expect(snapshot.zones.visions).toContain("dmem:0");
    expect(snapshot.log).toContain("Home sends away your Boss.");
    expect(dream.zones.card("dmem:0").kind).toBe("dmem");
  });

  it("Tree house pulls Favorite Toy out of the visions into the scene", async () => {
    const { dream } = createHarness();
    ensureInVisions(dream, powerCardId("toy"));
    stackKnownTop(dream, ["bmem:0", "bmem:1", "bmem:2"]);
    promoteLocation(dream, "tree");

    await dream.start();

    expect(dream.zones.hasInScene(powerCardId("toy"))).toBe(true);
    expect(dream.snapshot.zones.scene).toHaveLength(4);
    expect(dream.snapshot.log).toContain("your Favorite Toy is waiting in the tree house.");
  });

  it("Hangout refreshes a chosen resting actor", async () => {
    const { dream } = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        return pickBoard(abilityActorId("help"));
      },
    });
    stackTop(dream, topNonFear(dream, 4));
    dream.state.abilities.help.rest = 1;
    promoteLocation(dream, "hang");

    await dream.start();

    expect(dream.state.abilities.help.rest).toBe(0);
    expect(dream.snapshot.log).toContain("Ask for Help is ready again.");
  });

  it("Dormitory takes the bright or dark tone of the majority in its scene", async () => {
    const bright = createHarness();
    stackKnownTop(bright.dream, ["bmem:0", "bmem:1", "bmem:2", "bmem:3", "enemy:boss"]);
    promoteLocation(bright.dream, "dorm");
    await bright.dream.start();
    expect(bright.dream.zones.card(locationCardId("dorm")).tone).toBe("b");
    expect(bright.dream.snapshot.log).toContain("The dormitory feels bright.");

    const dark = createHarness();
    stackKnownTop(dark.dream, ["enemy:boss", "enemy:ex", "enemy:bully", "bmem:0", "bmem:1"]);
    promoteLocation(dark.dream, "dorm");
    await dark.dream.start();
    expect(dark.dream.zones.card(locationCardId("dorm")).tone).toBe("d");
    expect(dark.dream.snapshot.log).toContain("The dormitory feels dark.");
  });

  it("Happy Place banishes a dark memory when a bright memory is present", async () => {
    const { dream } = createHarness();
    stackKnownTop(dream, ["bmem:0", "dmem:0", "bmem:1"]);
    promoteLocation(dream, "happy");
    await dream.start();

    expect(dream.zones.hasInBanished("dmem:0")).toBe(true);
    expect(dream.snapshot.log).toContain(
      "The happy place banishes your Bad Break Up.",
    );
    expect(dream.snapshot.zones.scene).toEqual(["bmem:0", "bmem:1"]);
  });

  it("Hell keeps revealing until dark cards are the strict majority, capped at seven", async () => {
    const { dream } = createHarness();
    stackKnownTop(dream, [
      "bmem:0",
      "bmem:1",
      "bmem:2",
      "enemy:boss",
      "enemy:ex",
      "enemy:bully",
      "dmem:0",
    ]);
    promoteLocation(dream, "hell");

    await dream.start();

    expect(dream.snapshot.zones.scene).toHaveLength(7);
    const darkCount = dream.zones
      .sceneCards()
      .filter((card) => dream.zones.alignmentOf(card.id) !== "bright").length;
    expect(darkCount).toBe(4);
  });

  it("Work Place marks one ready actor used and Nursing Home banishes one non-fear card", async () => {
    const work = createHarness();
    stackTop(work.dream, topNonFear(work.dream, 5));
    promoteLocation(work.dream, "work");
    await work.dream.start();
    const used = work.dream.snapshot.actors.filter((actor) => actor.rest === 1);
    expect(used).toHaveLength(1);
    expect(work.dream.snapshot.log.some((line) => line.startsWith("Work drains "))).toBe(true);

    const nursing = createHarness();
    const top = topNonFear(nursing.dream, 4);
    stackTop(nursing.dream, top);
    promoteLocation(nursing.dream, "nursing");
    await nursing.dream.start();
    expect(nursing.dream.snapshot.zones.scene).toHaveLength(3);
    expect(nursing.dream.snapshot.zones.banished).toHaveLength(1);
    expect(top).toContain(nursing.dream.snapshot.zones.banished[0]);
    expect(
      nursing.dream.snapshot.log.some((line) => line.endsWith("is banished at the nursing home.")),
    ).toBe(true);
  });

  it("Dream House reveals one unseen locked-room card through a showCards event", async () => {
    const { dream, host } = createHarness();
    stackTop(dream, topNonFear(dream, 4));
    const seenBefore = dream.zones.lockedRoomCards().filter((card) => card.seen).length;
    expect(seenBefore).toBe(1);
    promoteLocation(dream, "dream");

    await dream.start();

    const seenAfter = dream.zones.lockedRoomCards().filter((card) => card.seen).length;
    expect(seenAfter).toBe(2);
    expect(host.events.some((event) => event.type === "showCards")).toBe(true);
    expect(dream.state.used).toBe(0);
  });

  it("Favorite Toy store holds the highest bright card for one more round, then enters memory", async () => {
    const { dream } = createHarness();
    stackKnownTop(dream, ["bmem:0", "bmem:1", "bmem:2", "bmem:3", "bmem:4", "bmem:5"]);
    promoteLocation(dream, "store");
    await dream.start();
    expect(dream.snapshot.zones.scene).toEqual(["bmem:0", "bmem:1", "bmem:2"]);

    await dream.endTurn();

    let snapshot = dream.snapshot;
    expect(snapshot.round).toBe(2);
    expect(snapshot.zones.activeLocation).toBe(locationCardId("store"));
    expect(snapshot.zones.memory).toEqual(["bmem:0", "bmem:1"]);
    expect(snapshot.zones.scene).toEqual(["bmem:2", "bmem:3", "bmem:4", "bmem:5"]);
    expect(snapshot.log).toContain("your Favorite Toy store returns.");

    await dream.endTurn();

    snapshot = dream.snapshot;
    expect(snapshot.round).toBe(3);
    expect(snapshot.zones.activeLocation).not.toBe(locationCardId("store"));
    expect(snapshot.zones.memory).toEqual(
      expect.arrayContaining([
        "bmem:0",
        "bmem:1",
        "bmem:2",
        "bmem:3",
        "bmem:4",
        "bmem:5",
        locationCardId("store"),
      ]),
    );
  });

  it("Favorite Toy store does not hold a card when YOUR WORST FEAR catches you", async () => {
    const { dream } = createHarness();
    ensureInVisions(dream, FEAR_CARD_ID);
    stackKnownTop(dream, [FEAR_CARD_ID, "bmem:5", "bmem:0"]);
    promoteLocation(dream, "store");
    await dream.start();

    await dream.endTurn();

    const snapshot = dream.snapshot;
    expect(snapshot.outcome).not.toBeNull();
    expect(snapshot.zones.held).toBeNull();
    expect(snapshot.zones.memory).toEqual(
      expect.arrayContaining([FEAR_CARD_ID, "bmem:5", "bmem:0", locationCardId("store")]),
    );
  });
});
