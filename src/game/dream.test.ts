import { describe, expect, it } from "vitest";
import {
  createHarness,
  pickBoard,
  pickOption,
  promoteLocation,
  stackKnownTop,
} from "../test/helpers";
import type { Dream } from "./dream";
import { HeadlessHost } from "./headless-host";
import { createRandom } from "./random";
import {
  abilityActorId,
  FEAR_CARD_ID,
  locationCardId,
  powerCardId,
} from "./types";

describe("Dream round and choice flows", () => {
  it("endTurn resolves dark cards, an enemy push and memory, then starts the returning round", async () => {
    const { dream, host } = createHarness();
    stackKnownTop(dream, [
      powerCardId("dad"),
      "bmem:0",
      "dmem:0",
      "enemy:boss",
      "bmem:1",
    ]);
    promoteLocation(dream, "school");
    await dream.start();
    expect(dream.snapshot.zones.scene).toHaveLength(5);

    await dream.endTurn();

    const snapshot = dream.snapshot;
    expect(snapshot.round).toBe(2);
    expect(snapshot.zones.activeLocation).toBe(locationCardId("school"));
    expect(snapshot.cards[locationCardId("school")].rounds).toBe(2);
    expect(snapshot.zones.memory).toEqual(
      expect.arrayContaining(["dmem:0", "enemy:boss"]),
    );
    expect(snapshot.zones.memory).toHaveLength(3);
    expect(snapshot.zones.visions).toContain(powerCardId("dad"));
    expect(snapshot.zones.banished).toHaveLength(1);
    expect(snapshot.cards[snapshot.zones.banished[0]!]?.kind).toBe("bmem");
    expect(snapshot.log.some((line) => line.startsWith("your Boss exhausts "))).toBe(true);
    expect(
      host.events.some(
        (event) => event.type === "spot" && event.caption === "your Boss pushes an ally away.",
      ),
    ).toBe(true);
    expect(snapshot.log.some((line) => line.includes(" banishes "))).toBe(true);
    expect(snapshot.actors.filter((actor) => actor.rest === 1)).toHaveLength(2);
    expect(snapshot.marks.length).toBeGreaterThan(0);
  });

  it("openLockedRoom reveals its cards and refreshes a chosen resting actor", async () => {
    const { dream, host } = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        return pickBoard(abilityActorId("help"));
      },
    });
    const room = dream.zones.lockedRoomIdsInOrder;
    expect(room).toHaveLength(3);
    dream.state.abilities.help.rest = 1;

    await dream.openLockedRoom();

    const snapshot = dream.snapshot;
    expect(snapshot.zones.lockedRoom).toHaveLength(0);
    expect(snapshot.zones.scene).toHaveLength(3);
    expect(snapshot.zones.scene).toEqual(expect.arrayContaining([...room]));
    expect(room.every((id) => snapshot.cards[id]?.seen === false)).toBe(true);
    expect(snapshot.lockedRoomOpened).toBe(true);
    expect(dream.state.abilities.help.rest).toBe(0);
    expect(snapshot.log).toContain("You open the locked room.");
    expect(snapshot.log).toContain("Ask for Help is ready again.");
    expect(host.choices[0]).toMatchObject({
      kind: "pickOnBoard",
      title: "The locked room clears your mind. Refresh 1 ability.",
      cancelable: false,
    });

    // Even if a new card is locked later, the room cannot be opened a second time.
    const later = dream.zones.visionIdsInOrder[0]!;
    dream.zones.lockInRoom(later, true);
    await dream.openLockedRoom();
    expect(dream.zones.zoneOf(later)).toBe("lockedRoom");
    expect(dream.snapshot.log.filter((line) => line === "You open the locked room.")).toHaveLength(1);
  });

  it("tracks turn phases from draw to player to dark and back to draw/player", async () => {
    const phasesSeen: Array<{ event: string; phase: string }> = [];
    const { dream, host } = createHarness();
    const originalPresent = host.present.bind(host);
    host.present = (event) => {
      if (event.type === "cue" && (event.cue.kind === "cardDeal" || event.cue.kind === "turnEnd")) {
        phasesSeen.push({ event: event.cue.kind, phase: dream.snapshot.phase });
      }
      originalPresent(event);
    };
    stackKnownTop(dream, ["bmem:0", "bmem:1", "bmem:2"]);
    promoteLocation(dream, "heaven");

    expect(dream.snapshot.phase).toBe("draw");
    await dream.start();
    expect(phasesSeen.some((entry) => entry.event === "cardDeal" && entry.phase === "draw")).toBe(true);
    expect(dream.snapshot.phase).toBe("player");

    await dream.endTurn();
    expect(phasesSeen.some((entry) => entry.event === "turnEnd" && entry.phase === "dark")).toBe(true);
    expect(dream.snapshot.phase).toBe("player");
  });

  it("escaping the fear during Fight offers an upgrade, and choosing +1 action raises the budget", async () => {
    const { dream, host } = createHarness({
      responder: (request) => {
        if (request.kind === "pickOnBoard") return pickBoard(FEAR_CARD_ID);
        if (request.kind === "chooseOption") {
          expect(request.title).toBe("You grow stronger");
          expect(request.options.map((option) => option.id)).toEqual([
            "upgrade",
            "ally",
            "act",
          ]);
          return pickOption("act");
        }
        throw new Error(`Unexpected choice: ${request.kind}`);
      },
    });
    dream.zones.addToScene(FEAR_CARD_ID);

    await dream.play(abilityActorId("fight"));

    const snapshot = dream.snapshot;
    expect(dream.fear.pendingUpgrades).toBe(0);
    expect(dream.fear.appearances).toBe(0);
    expect(dream.zones.hasVision(FEAR_CARD_ID)).toBe(true);
    expect(dream.zones.card(FEAR_CARD_ID).v).toBe(15);
    expect(snapshot.actions).toMatchObject({ max: 4, left: 3, used: 1, bonus: 1 });
    expect(dream.state.abilities.fight.rest).toBe(2);
    expect(snapshot.log).toContain("Your lucid state deepens.");
    expect(host.choices.map((choice) => choice.kind)).toEqual([
      "pickOnBoard",
      "chooseOption",
    ]);
  });

  it("choosing Upgrade an ability replaces the chosen rule and marks it upgraded", async () => {
    const titles: string[] = [];
    const { dream } = createHarness({
      responder: (request) => {
        if (request.kind === "pickOnBoard") return pickBoard(FEAR_CARD_ID);
        if (request.kind === "chooseOption") {
          titles.push(request.title);
          if (request.title === "You grow stronger") return pickOption("upgrade");
          expect(request.cancelLabel).toBe("Back");
          const fight = request.options.find((option) => option.id === "fight");
          expect(fight).toMatchObject({ label: "Fight becomes Stand Tall" });
          return pickOption("fight");
        }
        throw new Error(`Unexpected choice: ${request.kind}`);
      },
    });
    dream.zones.addToScene(FEAR_CARD_ID);

    await dream.play(abilityActorId("fight"));

    expect(titles).toEqual(["You grow stronger", "Upgrade which ability?"]);
    expect(dream.state.abilities.fight.upgraded).toBe(true);
    const fight = dream.snapshot.actors.find((actor) => actor.id === abilityActorId("fight"));
    expect(fight?.name).toBe("Stand Tall");
    expect(dream.state.bonus).toBe(0);
  });

  it("finishes a final scene after the location and scene have entered memory", async () => {
    const { dream, host } = createHarness();
    stackKnownTop(dream, ["bmem:0", "bmem:1", "bmem:2"]);
    promoteLocation(dream, "heaven");
    await dream.start();
    while (dream.zones.visionCount() > 0) dream.takeVision();
    dream.checkFinalScene();

    await dream.endTurn();

    const snapshot = dream.snapshot;
    expect(snapshot.outcome).toEqual({
      why: "The visions have run out.",
      title: "You wake at peace",
    });
    expect(snapshot.zones.memory).toEqual(
      expect.arrayContaining([
        "bmem:0",
        "bmem:1",
        "bmem:2",
        locationCardId("heaven"),
      ]),
    );
    expect(snapshot.zones.activeLocation).toBeNull();
    expect(snapshot.zones.scene).toHaveLength(0);
    expect(host.events.filter((event) => event.type === "finished")).toHaveLength(1);
    expect(snapshot.score.bright).toBe(20);
    expect(snapshot.score.dark).toBe(0);
  });

  it("a used ability rests through the next round and readies at the following round's start", async () => {
    const { dream } = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error(`Unexpected choice: ${request.title}`);
        return pickBoard(request.candidateIds[0] ?? null);
      },
    });
    promoteLocation(dream, "heaven");
    await dream.start();
    dream.zones.addToScene("bmem:0");

    await dream.play(abilityActorId("fight"));
    expect(dream.state.abilities.fight.rest).toBe(2);
    expect(dream.snapshot.round).toBe(1);

    await dream.endTurn();
    expect(dream.snapshot.round).toBe(2);
    expect(dream.state.abilities.fight.rest).toBe(1);
    expect(dream.actorAvailability(abilityActorId("fight")).playable).toBe(false);

    await dream.endTurn();
    expect(dream.snapshot.round).toBe(3);
    expect(dream.state.abilities.fight.rest).toBe(0);
    expect(dream.actorAvailability(abilityActorId("fight")).whyNot).not.toBe("resting");
  });

  it("fork returns an independent Dream behind the supported host seam", async () => {
    const { dream } = createHarness();
    promoteLocation(dream, "heaven");
    await dream.start();
    let forkRef: Dream | null = null;
    const fork = dream.fork({
      host: new HeadlessHost(
        () => forkRef!.snapshot,
        () => {
          throw new Error("fork test does not choose");
        },
      ),
      rng: createRandom(99),
      shuffleUnknownVisions: true,
      shuffleLocations: true,
    });
    forkRef = fork;

    expect(fork.snapshot.zones.scene).toEqual(dream.snapshot.zones.scene);
    expect(fork.snapshot.cards).toEqual(dream.snapshot.cards);
    const cardId = dream.snapshot.zones.visions[0]!;
    fork.zones.addToScene(cardId);
    expect(fork.zones.hasInScene(cardId)).toBe(true);
    expect(dream.zones.hasInScene(cardId)).toBe(false);
    expect(dream.zones.visionIdsInOrder).toContain(cardId);
  });

  it("wakes the dreamer when the fear is still in the scene after the dream's turn", async () => {
    const { dream, host } = createHarness();
    stackKnownTop(dream, [FEAR_CARD_ID, "bmem:0", "bmem:1"]);
    promoteLocation(dream, "heaven");
    await dream.start();

    await dream.endTurn();

    const snapshot = dream.snapshot;
    expect(snapshot.outcome?.why).toBe("YOUR WORST FEAR caught up with you. You jolt awake.");
    expect(snapshot.zones.memory).toContain(FEAR_CARD_ID);
    expect(snapshot.zones.memory).toContain(locationCardId("heaven"));
    expect(snapshot.score.dark).toBeGreaterThanOrEqual(15);
    expect(host.events.some((event) => event.type === "summary")).toBe(true);
    expect(host.events.at(-1)).toEqual({ type: "finished" });
  });
});
