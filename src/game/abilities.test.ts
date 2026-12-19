import { describe, expect, it } from "vitest";
import {
  abilityIn,
  createHarness,
  pickBoard,
  pickFan,
  pickOption,
  stackTop,
} from "../test/helpers";
import {
  abilityActorId,
  enemyCardId,
  powerCardId,
} from "./types";

describe("action abilities", () => {
  it("Fight pushes the chosen card away fresh, then charges one action and rest", async () => {
    const target = powerCardId("dad");
    const harness = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        return pickBoard(target);
      },
    });
    const { dream, host } = harness;
    dream.zones.addToScene(target);
    dream.zones.card(target).v = 1;

    await dream.play(abilityActorId("fight"));

    expect(dream.zones.hasInScene(target)).toBe(false);
    expect(dream.zones.hasVision(target)).toBe(true);
    expect(dream.zones.card(target).v).toBe(5);
    expect(dream.state.used).toBe(1);
    expect(dream.state.uses).toBe(1);
    expect(dream.state.abilities.fight.rest).toBe(2);
    expect(abilityIn(dream.snapshot, abilityActorId("fight"))).toMatchObject({
      playable: false,
      whyNot: "resting",
    });
    expect(host.choices[0]).toMatchObject({
      kind: "pickOnBoard",
      title: "Push which card farthest from you?",
    });
    expect(dream.snapshot.log).toContain("your Dad drifts farthest from you.");
  });

  it("cancelling Fight charges nothing and rests nobody", async () => {
    const harness = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        return pickBoard(null);
      },
    });
    const { dream } = harness;
    dream.zones.addToScene(powerCardId("dad"));

    await dream.play(abilityActorId("fight"));

    expect(dream.state.abilities.fight.rest).toBe(0);
    expect(dream.state.used).toBe(0);
    expect(dream.state.uses).toBe(0);
    expect(dream.zones.hasInScene(powerCardId("dad"))).toBe(true);
  });

  it("Stand Tall asks for a second card and accepts stopping after the first", async () => {
    const first = powerCardId("dad");
    const second = powerCardId("mom");
    let picks = 0;
    const harness = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        picks += 1;
        return pickBoard(picks === 1 ? first : null);
      },
    });
    const { dream, host } = harness;
    dream.zones.addToScene(first);
    dream.zones.addToScene(second);
    dream.state.abilities.fight.upgraded = true;

    expect(abilityIn(dream.snapshot, abilityActorId("fight")).name).toBe("Stand Tall");
    await dream.play(abilityActorId("fight"));

    expect(picks).toBe(2);
    expect(dream.zones.hasInScene(first)).toBe(false);
    expect(dream.zones.hasInScene(second)).toBe(true);
    expect(host.choices[1]).toMatchObject({ title: "Push a second card?" });
  });

  it("Make Peace sets a dark card's value to zero in memory while base Embrace halves a dark memory", async () => {
    const darkMemory = "dmem:0";
    const upgraded = createHarness({
      responder: (request) =>
        request.kind === "pickOnBoard" ? pickBoard(darkMemory) : pickFan(null),
    });
    upgraded.dream.zones.addToScene(darkMemory);
    upgraded.dream.state.abilities.embrace.upgraded = true;
    await upgraded.dream.play(abilityActorId("embrace"));
    expect(upgraded.dream.zones.hasInMemory(darkMemory)).toBe(true);
    expect(upgraded.dream.zones.card(darkMemory).v).toBe(0);

    const base = createHarness({
      responder: (request) =>
        request.kind === "pickOnBoard" ? pickBoard(darkMemory) : pickFan(null),
    });
    base.dream.zones.addToScene(darkMemory);
    base.dream.zones.card(darkMemory).v = 7;
    await base.dream.play(abilityActorId("embrace"));
    expect(base.dream.zones.hasInMemory(darkMemory)).toBe(true);
    expect(base.dream.zones.card(darkMemory).v).toBe(3);
  });

  it("Lucid Sight reveals one of the next two and refreshes a resting actor when it is bright", async () => {
    let fanCount = 0;
    let refreshTarget: string | null = null;
    const harness = createHarness({
      responder: (request) => {
        if (request.kind === "pickFromFan") {
          fanCount += 1;
          return pickFan(request.cardIds[0] ?? null);
        }
        if (request.kind === "pickOnBoard") {
          expect(request.title).toBe("A bright vision. Refresh 1 ability.");
          expect(request.candidateIds).toContain(refreshTarget);
          return pickBoard(refreshTarget);
        }
        throw new Error(`Unexpected choice ${request.kind}`);
      },
    });
    const { dream, host } = harness;
    const topIds = dream.zones.visionIdsInOrder;
    const brightId = topIds.find((id) => dream.zones.alignmentOf(id) === "bright");
    const otherId = topIds.find((id) => id !== brightId);
    if (!brightId || !otherId) throw new Error("Test setup needs a bright vision");
    stackTop(dream, [brightId, otherId]);
    dream.state.abilities.challenge.upgraded = true;
    dream.state.abilities.help.rest = 1;
    refreshTarget = abilityActorId("help");

    await dream.play(abilityActorId("challenge"));

    expect(fanCount).toBe(1);
    expect(dream.state.challenged).toBe(true);
    expect(dream.zones.hasInScene(brightId)).toBe(true);
    expect(dream.state.abilities.help.rest).toBe(0);
    expect(dream.state.abilities.challenge.rest).toBe(1);
    expect(dream.state.used).toBe(1);
    expect(host.choices[0]).toMatchObject({
      kind: "pickFromFan",
      title: "Lucid Sight: which vision do you reveal?",
      cancelable: false,
    });
    expect(host.choices[1]).toMatchObject({
      kind: "pickOnBoard",
      title: "A bright vision. Refresh 1 ability.",
    });
    expect(dream.snapshot.log).toContain("Ask for Help is ready again.");
  });

  it("Open Heart is free with no actions left; its cost belongs to the ability", async () => {
    const ally = powerCardId("dad");
    const harness = createHarness({
      responder: (request) => {
        if (request.kind === "pickOnBoard") return pickBoard(ally);
        if (request.kind === "chooseOption") return pickOption("recruit");
        throw new Error(`Unexpected choice ${request.kind}`);
      },
    });
    const { dream } = harness;
    dream.zones.addToScene(ally);
    dream.state.abilities.help.upgraded = true;
    dream.state.used = 3;

    expect(abilityIn(dream.snapshot, abilityActorId("help"))).toMatchObject({
      name: "Open Heart",
      playable: true,
      whyNot: null,
    });
    await dream.play(abilityActorId("help"));

    expect(dream.zones.allySlots.map((slot) => slot.cardId)).toEqual([ally]);
    expect(dream.state.used).toBe(3);
    expect(dream.state.uses).toBe(1);
    expect(dream.state.abilities.help.rest).toBe(1);
    expect(dream.snapshot.log).toContain("your Dad joins you.");
  });

  it("charges base Help one action, and reports no actions left after the budget is spent", async () => {
    const ally = powerCardId("dad");
    const harness = createHarness({
      responder: (request) => {
        if (request.kind === "pickOnBoard") return pickBoard(ally);
        if (request.kind === "chooseOption") return pickOption("recruit");
        throw new Error(`Unexpected choice ${request.kind}`);
      },
    });
    const { dream } = harness;
    dream.zones.addToScene(ally);
    dream.state.used = 2;

    expect(dream.actorAvailability(abilityActorId("fight")).playable).toBe(true);
    await dream.play(abilityActorId("help"));
    expect(dream.state.used).toBe(3);
    expect(dream.state.uses).toBe(1);
    expect(dream.actorAvailability(abilityActorId("fight")).whyNot).toBe("no actions left");
  });

  it("still charges the action when a recruited Best Friend borrows Help and replaces itself", async () => {
    const bff = powerCardId("bff");
    const helper = powerCardId("dad");
    const harness = createHarness({
      responder: (request) => {
        if (request.kind === "pickOnBoard") {
          if (request.title === "Which ability does your Best Friend do?") {
            return pickBoard(abilityActorId("help"));
          }
          if (request.title === "Whom do you ask for help?") return pickBoard(helper);
          if (request.title === "Which ally moves to your memory (value 0)?") {
            return pickBoard(bff);
          }
        }
        if (request.kind === "chooseOption" && request.title === "your Dad") {
          return pickOption("recruit");
        }
        throw new Error(`Unexpected choice: ${request.title}`);
      },
    });
    const { dream } = harness;
    dream.zones.addToScene(bff);
    dream.zones.recruitAllyFromScene(bff, null);
    dream.zones.addToScene(helper);

    await dream.play(bff);

    expect(dream.state.used).toBe(1);
    expect(dream.state.uses).toBe(1);
    expect(dream.zones.allySlots.map((slot) => slot.cardId)).toEqual([helper]);
    expect(dream.zones.zoneOf(bff)).toBe("memory");
    expect(dream.zones.card(bff).v).toBe(0);
    expect(dream.zones.card(bff).seen).toBe(true);
    expect(dream.snapshot.log.some((line) => line.endsWith("moves to your memory (value 0)."))).toBe(true);
    expect(dream.snapshot.log.some((line) => line.endsWith("joins you."))).toBe(true);
  });
});

describe("location restrictions in availability", () => {
  it("Hospital Room blocks every actor after one use", () => {
    const harness = createHarness();
    const { dream } = harness;
    dream.zones.addToScene(powerCardId("dad"));
    dream.state.uses = 1;
    const active = (() => {
      const target = "loc:hospital";
      const other = dream.zones.locationIdsInOrder.find((id) => id !== target)!;
      dream.zones.promoteLocation(target, other);
      return dream.zones.drawNextLocation();
    })();

    expect(active).toBe("loc:hospital");
    expect(dream.actorAvailability(abilityActorId("fight")).whyNot).toBe(
      "only 1 ability in the Hospital Room",
    );
    expect(dream.actorAvailability(abilityActorId("challenge")).whyNot).toBe(
      "only 1 ability in the Hospital Room",
    );
    dream.state.uses = 0;
    expect(dream.actorAvailability(abilityActorId("fight")).playable).toBe(true);
  });

  it("School Playground forces Challenge only while Challenge is ready and visions remain", () => {
    const { dream } = createHarness();
    dream.zones.addToScene(powerCardId("dad"));
    const other = dream.zones.locationIdsInOrder.find((id) => id !== "loc:school")!;
    dream.zones.promoteLocation("loc:school", other);
    dream.zones.drawNextLocation();

    expect(dream.actorAvailability(abilityActorId("fight")).whyNot).toBe("Challenge first");
    expect(dream.actorAvailability(abilityActorId("challenge")).playable).toBe(true);
    dream.state.abilities.challenge.rest = 1;
    expect(dream.actorAvailability(abilityActorId("fight")).playable).toBe(true);
  });

  it("Prison blocks Help, Grave blocks Run and Collapse", () => {
    const prison = createHarness();
    prison.dream.zones.addToScene(powerCardId("dad"));
    const prisonOther = prison.dream.zones.locationIdsInOrder.find((id) => id !== "loc:prison")!;
    prison.dream.zones.promoteLocation("loc:prison", prisonOther);
    prison.dream.zones.drawNextLocation();
    expect(prison.dream.actorAvailability(abilityActorId("help")).whyNot).toBe(
      "blocked by the Prison",
    );

    const grave = createHarness();
    const graveOther = grave.dream.zones.locationIdsInOrder.find((id) => id !== "loc:grave")!;
    grave.dream.zones.promoteLocation("loc:grave", graveOther);
    grave.dream.zones.drawNextLocation();
    expect(grave.dream.actorAvailability(abilityActorId("run")).whyNot).toBe("blocked by the Grave");
    expect(grave.dream.actorAvailability(abilityActorId("collapse")).whyNot).toBe(
      "blocked by the Grave",
    );
    expect(grave.dream.actorAvailability(abilityActorId("fight")).whyNot).toBe(
      "no card in the scene",
    );
  });

  it("Help with no ally reports its own baseline reason, not a location restriction", () => {
    const { dream } = createHarness();
    dream.zones.addToScene(enemyCardId("boss"));
    expect(dream.actorAvailability(abilityActorId("help")).whyNot).toBe("no ally in the scene");
  });
});
