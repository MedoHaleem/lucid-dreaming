import { describe, expect, it } from "vitest";
import {
  createHarness,
  order,
  pickBoard,
  pickFan,
  setActiveLocation,
} from "../test/helpers";
import { abilityActorId, FEAR_CARD_ID, locationCardId, powerCardId } from "./types";

describe("ally powers", () => {
  it("Dad hands the top five visions back in the chosen order", async () => {
    const { dream, host } = createHarness({
      responder: (request) => {
        if (request.kind !== "orderCards") throw new Error("Expected a fan order choice");
        return order([...request.cardIds].reverse());
      },
    });
    const before = dream.zones.visionIdsInOrder.slice(0, 5);
    await dream.usePower(powerCardId("dad"));
    expect(dream.zones.visionIdsInOrder.slice(0, 5)).toEqual([...before].reverse());
    expect(host.choices[0]).toMatchObject({ kind: "orderCards", cardIds: before });
    expect(dream.snapshot.log).toContain("your Dad puts things in order.");
  });

  it("Mom puts the fear at the bottom and then reports why she cannot help again", async () => {
    const { dream } = createHarness();
    const mom = powerCardId("mom");
    expect(dream.canUsePower(mom)).toBe(true);
    await dream.usePower(mom);
    expect(dream.zones.visionIdsInOrder.at(-1)).toBe(FEAR_CARD_ID);
    expect(dream.fear.momUsed).toBe(true);
    expect(dream.canUsePower(mom)).toBe(false);
    expect(dream.powerAvailability(mom)).toMatchObject({
      ok: false,
      reason: "already used until the fear shows again",
    });
  });

  it("Imaginary Friend turns only a low-valued dark memory bright", async () => {
    const memory = "dmem:0";
    let offered: string[] = [];
    const { dream } = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        offered = [...request.candidateIds];
        return pickBoard(memory);
      },
    });
    dream.zones.addToScene(memory);
    dream.zones.card(memory).v = 5;
    await dream.usePower(powerCardId("imag"));
    expect(offered).toEqual([memory]);
    expect(dream.zones.card(memory)).toMatchObject({
      kind: "bmem",
      text: "Seen in a new light.",
      v: 5,
    });
    expect(dream.zones.alignmentOf(memory)).toBe("bright");
  });

  it("Best Friend borrows a legal base ability and asks for its targets", async () => {
    const bff = powerCardId("bff");
    const enemy = "enemy:boss";
    let offered: string[] = [];
    const { dream, host } = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        if (request.title === "Which ability does your Best Friend do?") {
          offered = [...request.candidateIds];
          return pickBoard(abilityActorId("fight"));
        }
        return pickBoard(enemy);
      },
    });
    dream.zones.addToScene(bff);
    dream.zones.addToScene(enemy);

    await dream.usePower(bff);

    expect(offered).toContain(abilityActorId("fight"));
    expect(dream.zones.hasInScene(enemy)).toBe(false);
    expect(dream.zones.hasVision(enemy)).toBe(true);
    expect(host.choices).toHaveLength(2);
    expect(dream.zones.hasInScene(bff)).toBe(true);
  });

  it("Best Friend's list excludes Help in the Prison but still sees the other abilities", async () => {
    const bff = powerCardId("bff");
    let offered: string[] = [];
    const { dream } = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        offered = [...request.candidateIds];
        return pickBoard(null);
      },
    });
    dream.zones.addToScene(bff);
    dream.zones.addToScene(powerCardId("dad"));
    setActiveLocation(dream, "prison");

    await dream.usePower(bff);

    expect(offered).not.toContain(abilityActorId("help"));
    expect(offered).toContain(abilityActorId("fight"));
    expect(dream.canUsePower(bff)).toBe(true);
  });

  it("Best Friend borrowing Help excludes itself from Help targets to prevent self-looping", async () => {
    const bff = powerCardId("bff");
    const dad = powerCardId("dad");
    let helpCandidates: string[] = [];
    const { dream } = createHarness({
      responder: (request) => {
        if (request.kind === "pickOnBoard") {
          if (request.title === "Which ability does your Best Friend do?") {
            return pickBoard(abilityActorId("help"));
          }
          if (request.title === "Whom do you ask for help?") {
            helpCandidates = [...request.candidateIds];
            return pickBoard(dad);
          }
        }
        if (request.kind === "chooseOption") {
          return { kind: "chooseOption", optionId: "recruit" };
        }
        throw new Error(`Unexpected request: ${request.kind}`);
      },
    });
    dream.zones.addToScene(bff);
    dream.zones.addToScene(dad);

    await dream.usePower(bff);

    expect(helpCandidates).toEqual([dad]);
    expect(helpCandidates).not.toContain(bff);
    expect(dream.zones.allySlot(dad)).not.toBeNull();
    expect(dream.zones.hasInScene(bff)).toBe(true);
  });

  it("Soul Mate puts the chosen place first and the other farthest away", async () => {
    const { dream, host } = createHarness({
      responder: (request) => {
        if (request.kind !== "pickFromFan") throw new Error("Expected a fan choice");
        return pickFan(request.cardIds[1] ?? null);
      },
    });
    const before = dream.zones.locationIdsInOrder;
    const chosen = before[1]!;
    const other = before[0]!;

    await dream.usePower(powerCardId("mate"));

    const after = dream.zones.locationIdsInOrder;
    expect(after[0]).toBe(chosen);
    expect(after.at(-1)).toBe(other);
    expect(after).toHaveLength(before.length);
    expect(host.choices[0]).toMatchObject({
      kind: "pickFromFan",
      title: "Which place comes next? The other goes farthest from you.",
      cancelable: false,
    });
  });

  it("Favorite Toy zeroes dark cards in the scene and a dark location, leaving bright ones alone", async () => {
    const { dream } = createHarness();
    const enemy = "enemy:boss";
    const darkMemory = "dmem:0";
    const brightAlly = powerCardId("dad");
    dream.zones.addToScene(enemy);
    dream.zones.addToScene(darkMemory);
    dream.zones.addToScene(brightAlly);
    setActiveLocation(dream, "hospital");

    expect(dream.canUsePower(powerCardId("toy"))).toBe(true);
    await dream.usePower(powerCardId("toy"));

    expect(dream.zones.card(enemy).v).toBe(0);
    expect(dream.zones.card(darkMemory).v).toBe(0);
    expect(dream.zones.card(locationCardId("hospital")).v).toBe(0);
    expect(dream.zones.card(brightAlly).v).toBe(5);
    expect(dream.canUsePower(powerCardId("toy"))).toBe(false);
  });

  it("Guardian Angel banishes a dark card normally but turns the fear into an escape", async () => {
    const enemy = "enemy:boss";
    const normal = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        return pickBoard(enemy);
      },
    });
    normal.dream.zones.addToScene(enemy);
    await normal.dream.usePower(powerCardId("angel"));
    expect(normal.dream.zones.hasInBanished(enemy)).toBe(true);
    expect(normal.dream.snapshot.log).toContain(
      "your Guardian Angel banishes your Boss.",
    );

    const feared = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        return pickBoard(FEAR_CARD_ID);
      },
    });
    feared.dream.zones.addToScene(FEAR_CARD_ID);
    await feared.dream.usePower(powerCardId("angel"));
    expect(feared.dream.zones.hasInBanished(FEAR_CARD_ID)).toBe(false);
    expect(feared.dream.zones.hasVision(FEAR_CARD_ID)).toBe(true);
    expect(feared.dream.fear.pendingUpgrades).toBe(1);
  });

  it("Pet offers only banished bright vision cards, not bright locations", async () => {
    const { dream } = createHarness({
      responder: (request) => {
        if (request.kind !== "pickFromFan") throw new Error("Expected a fan choice");
        return pickFan(request.cardIds[0] ?? null);
      },
    });
    const ally = powerCardId("dad");
    const place = locationCardId("store");
    dream.zones.moveToBanished(ally);
    dream.zones.moveToBanished(place);

    await dream.usePower(powerCardId("pet"));

    expect(dream.zones.hasInScene(ally)).toBe(true);
    expect(dream.zones.hasInBanished(place)).toBe(true);
    expect(dream.snapshot.log).toContain("your Pet brings back your Dad.");
  });
});
