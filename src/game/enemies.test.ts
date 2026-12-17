import { describe, expect, it } from "vitest";
import { createHarness, setActiveLocation } from "../test/helpers";
import { ENEMY_RULES } from "./enemies";
import { enemyCardId, FEAR_CARD_ID, locationCardId, powerCardId } from "./types";

describe("enemy dark rules", () => {
  it("Boss exhausts two ready actors", async () => {
    const { dream } = createHarness();
    await ENEMY_RULES.boss.resolveDark(dream);
    expect(dream.snapshot.actors.filter((actor) => actor.rest === 2)).toHaveLength(2);
    expect(dream.snapshot.log.some((line) => line.startsWith("your Boss exhausts "))).toBe(true);
  });

  it("Ex locks every bright scene card face up in the locked room", async () => {
    const { dream } = createHarness();
    dream.zones.addToScene(powerCardId("dad"));
    dream.zones.addToScene("bmem:0");
    dream.zones.addToScene(enemyCardId("boss"));
    await ENEMY_RULES.ex.resolveDark(dream);

    for (const id of [powerCardId("dad"), "bmem:0"]) {
      expect(dream.zones.zoneOf(id)).toBe("lockedRoom");
      expect(dream.zones.card(id).seen).toBe(true);
    }
    expect(dream.zones.zoneOf(enemyCardId("boss"))).toBe("scene");
    expect(dream.snapshot.log.filter((line) => line.startsWith("your Ex locks "))).toHaveLength(2);
  });

  it("Bully drags in the enemy farthest back in the visions and marks a drained deck final", async () => {
    const { dream } = createHarness();
    const ids = [...dream.zones.visionIdsInOrder];
    const farEnemy = [...ids].reverse().find((id) => dream.zones.card(id).kind === "enemy");
    expect(farEnemy).toBeDefined();
    await ENEMY_RULES.bully.resolveDark(dream);

    expect(dream.zones.hasInScene(farEnemy!)).toBe(true);
    expect(dream.snapshot.log.at(-1)).toBe(
      `your Bully drags in ${dream.zones.card(farEnemy!).name}.`,
    );
  });

  it("Dentist moves the last three visions to the top of the draw pile", async () => {
    const { dream } = createHarness();
    const before = [...dream.zones.visionIdsInOrder];
    await ENEMY_RULES.dentist.resolveDark(dream);
    expect(dream.zones.visionIdsInOrder).toEqual([...before.slice(-3), ...before.slice(0, -3)]);
    expect(dream.snapshot.log).toContain("your Dentist drags back what was far away.");
  });

  it("Business Partner lowers only bright scene cards by two, not below zero", async () => {
    const { dream } = createHarness();
    const ally = powerCardId("dad");
    const darkMemory = "dmem:0";
    const darkEnemy = enemyCardId("boss");
    dream.zones.addToScene(ally);
    dream.zones.addToScene("bmem:0");
    dream.zones.addToScene(darkMemory);
    dream.zones.addToScene(darkEnemy);
    dream.zones.card("bmem:0").v = 1;
    dream.zones.card(darkEnemy).v = 4;

    await ENEMY_RULES.partner.resolveDark(dream);

    expect(dream.zones.card(ally).v).toBe(3);
    expect(dream.zones.card("bmem:0").v).toBe(0);
    expect(dream.zones.card(darkMemory).v).toBeGreaterThan(0);
    expect(dream.zones.card(darkEnemy).v).toBe(4);
  });

  it("Devil puts the fear on top of the draw pile and Annoying Neighbor ruins a bright place", async () => {
    const devil = createHarness();
    devil.dream.zones.moveVisionToBottom(FEAR_CARD_ID);
    await ENEMY_RULES.devil.resolveDark(devil.dream);
    expect(devil.dream.zones.visionIdsInOrder[0]).toBe(FEAR_CARD_ID);

    const neighbor = createHarness();
    const store = setActiveLocation(neighbor.dream, "store");
    await ENEMY_RULES.neighbor.resolveDark(neighbor.dream);
    expect(neighbor.dream.zones.activeLocationId).toBeNull();
    expect(neighbor.dream.zones.hasInBanished(store)).toBe(true);
    expect(neighbor.dream.snapshot.log).toContain(
      `your Annoying Neighbor ruins ${neighbor.dream.zones.card(store).name}. It is banished.`,
    );

    const darkPlace = createHarness();
    setActiveLocation(darkPlace.dream, "prison");
    await ENEMY_RULES.neighbor.resolveDark(darkPlace.dream);
    expect(darkPlace.dream.zones.activeLocationId).toBe(locationCardId("prison"));
  });

  it("Room Mate shuffles the visions", async () => {
    const { dream } = createHarness();
    await ENEMY_RULES.roommate.resolveDark(dream);
    expect(dream.snapshot.log).toContain("your Room Mate shuffles everything around.");
  });
});
