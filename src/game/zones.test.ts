import { describe, expect, it } from "vitest";
import { createHarness } from "../test/helpers";
import { FEAR_CARD_ID, locationCardId, powerCardId, type DreamSnapshot } from "./types";

function occurrences(snapshot: DreamSnapshot, cardId: string) {
  const { zones } = snapshot;
  return [
    ...zones.visions,
    ...zones.scene,
    ...zones.memory,
    ...zones.banished,
    ...zones.lockedRoom,
    ...zones.locations,
    ...zones.allies.map((slot) => slot.cardId),
    ...(zones.activeLocation ? [zones.activeLocation] : []),
    ...(zones.held ? [zones.held] : []),
  ].filter((id) => id === cardId).length;
}

describe("DreamZones", () => {
  it("moves a card between zones without duplicating membership", () => {
    const { dream } = createHarness();
    const ally = powerCardId("dad");
    expect(occurrences(dream.snapshot, ally)).toBe(1);
    const originalZone = dream.zones.zoneOf(ally);

    dream.zones.addToScene(ally);
    expect(dream.zones.zoneOf(ally)).toBe("scene");
    expect(occurrences(dream.snapshot, ally)).toBe(1);
    expect(originalZone).not.toBe("scene");

    dream.zones.moveToMemory(ally);
    expect(dream.zones.zoneOf(ally)).toBe("memory");
    expect(occurrences(dream.snapshot, ally)).toBe(1);

    dream.zones.moveToBanished(ally);
    expect(dream.zones.zoneOf(ally)).toBe("banished");
    expect(occurrences(dream.snapshot, ally)).toBe(1);
  });

  it("marks the final scene only when the draw pile is emptied by taking a vision", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    expect(zones.finalScene).toBe(false);
    const last = zones.visionIdsInOrder.at(-1);
    expect(last).toBeDefined();

    while (zones.visionCount() > 1) zones.takeFromVisions();
    expect(zones.finalScene).toBe(false);
    zones.takeFromVisions();
    expect(zones.finalScene).toBe(true);

    zones.returnToVisions(last!, { shuffle: false, fresh: true });
    expect(zones.visionCount()).toBe(1);
    expect(zones.finalScene).toBe(true);
  });

  it("restores a card's original kind, value and text when a move asks for freshness", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const darkMemory = "dmem:0";
    const card = zones.card(darkMemory);
    const original = { ...card.orig };
    card.kind = "bmem";
    card.v = 0;
    card.text = "Seen in a new light.";
    card.seen = true;

    zones.returnToVisions(darkMemory, { shuffle: false, fresh: true });
    expect(card.kind).toBe(original.kind);
    expect(card.v).toBe(original.v);
    expect(card.text).toBe(original.text);
    expect(card.seen).toBe(true);
  });

  it("owns locked-room visibility and clears seen when the room is opened", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const firstRoom = zones.lockedRoomIdsInOrder[0];
    expect(firstRoom).toBeDefined();
    expect(zones.card(firstRoom!).seen).toBe(true);

    const incoming = zones.visionIdsInOrder[0]!;
    zones.lockInRoom(incoming, true);
    expect(zones.zoneOf(incoming)).toBe("lockedRoom");
    expect(zones.card(incoming).seen).toBe(true);

    const drained = zones.drainLockedRoom();
    expect(drained).toContain(incoming);
    expect(zones.lockedRoomIdsInOrder).toHaveLength(0);
    expect(drained.every((id) => zones.card(id).seen === false)).toBe(true);
  });

  it("replaces a recruited ally into your memory with value 0 and ticks ally rest", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const dad = powerCardId("dad");
    const mom = powerCardId("mom");

    zones.addToScene(dad);
    zones.recruitAllyFromScene(dad, null);
    expect(zones.allySlots.map((slot) => slot.cardId)).toEqual([dad]);
    expect(zones.card(dad).v).toBe(5);

    zones.card(dad).v = 3;
    zones.addToScene(mom);
    zones.recruitAllyFromScene(mom, dad);
    expect(zones.allySlots.map((slot) => slot.cardId)).toEqual([mom]);
    expect(zones.zoneOf(dad)).toBe("memory");
    expect(zones.card(dad).seen).toBe(true);
    expect(zones.card(dad).v).toBe(0);

    zones.setAllyRest(mom, 2);
    zones.tickAllyRests();
    expect(zones.allySlot(mom)?.rest).toBe(1);
    zones.tickAllyRests();
    expect(zones.allySlot(mom)?.rest).toBe(0);
  });

  it("keeps a held card outside the scene until the next scene begins", () => {
    const { dream } = createHarness();
    const { zones } = dream;
    const ally = powerCardId("toy");
    zones.addToScene(ally);
    zones.holdForNextRound(ally);
    expect(zones.heldId).toBe(ally);
    expect(zones.hasInScene(ally)).toBe(false);

    zones.beginSceneFromHeld();
    expect(zones.heldId).toBeNull();
    expect(zones.sceneIdsInOrder).toEqual([ally]);
  });

  it("classifies locations by their current tone and the fear separately", () => {
    const { dream } = createHarness();
    const hospital = locationCardId("hospital");
    expect(dream.zones.alignmentOf(hospital)).toBe("dark");
    dream.zones.card(hospital).tone = "b";
    expect(dream.zones.alignmentOf(hospital)).toBe("bright");
    dream.zones.card(hospital).tone = "?";
    expect(dream.zones.alignmentOf(hospital)).toBe("uncertain");
    expect(dream.zones.alignmentOf(FEAR_CARD_ID)).toBe("fear");
  });
});
