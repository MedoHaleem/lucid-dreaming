import { describe, expect, it } from "vitest";
import { createHarness } from "../test/helpers";
import { enemyCardId, FEAR_CARD_ID } from "./types";
import type { Dream } from "./dream";

async function revealFearAgain(dream: Dream): Promise<void> {
  dream.zones.returnToVisions(FEAR_CARD_ID, { shuffle: false, fresh: false });
  dream.zones.moveVisionToTop(FEAR_CARD_ID);
  const taken = dream.takeVision();
  expect(taken).toBe(FEAR_CARD_ID);
  await dream.revealVision(FEAR_CARD_ID);
}

describe("FearLifecycle", () => {
  it("grows on each appearance, resets Mom's lock, and crumbles on the fourth", async () => {
    const { dream } = createHarness();
    const { zones, fear } = dream;
    zones.moveVisionToTop(FEAR_CARD_ID);
    await dream.revealVision(dream.takeVision()!);

    expect(fear.appearances).toBe(1);
    expect(zones.card(FEAR_CARD_ID).v).toBe(11);
    expect(zones.hasInScene(FEAR_CARD_ID)).toBe(true);
    expect(dream.snapshot.fear.momUsed).toBe(false);

    fear.momUsed = true;
    await revealFearAgain(dream);
    expect(fear.appearances).toBe(2);
    expect(zones.card(FEAR_CARD_ID).v).toBe(13);
    expect(fear.momUsed).toBe(false);

    await revealFearAgain(dream);
    expect(fear.appearances).toBe(3);
    expect(zones.card(FEAR_CARD_ID).v).toBe(15);

    await revealFearAgain(dream);
    expect(fear.appearances).toBe(4);
    expect(zones.hasInScene(FEAR_CARD_ID)).toBe(false);
    expect(zones.hasInBanished(FEAR_CARD_ID)).toBe(true);
    expect(dream.snapshot.log).toContain("YOUR WORST FEAR appears a fourth time and crumbles away.");
  });

  it("owns escape: return fresh to the visions and earn exactly one upgrade", async () => {
    const { dream } = createHarness();
    const { zones, fear } = dream;
    zones.addToScene(FEAR_CARD_ID);
    zones.card(FEAR_CARD_ID).v = 15;
    const visionCount = zones.visionCount();

    await fear.escape(dream);

    expect(zones.hasInScene(FEAR_CARD_ID)).toBe(false);
    expect(zones.hasVision(FEAR_CARD_ID)).toBe(true);
    expect(zones.visionCount()).toBe(visionCount + 1);
    expect(zones.card(FEAR_CARD_ID).v).toBe(11);
    expect(fear.pendingUpgrades).toBe(1);
    expect(dream.snapshot.log).toContain(
      "You escape YOUR WORST FEAR. It slips back into the depths of the dream.",
    );
    expect(fear.takePendingUpgrade()).toBe(true);
    expect(fear.takePendingUpgrade()).toBe(false);
  });

  it("turns every banishment intent into an escape, while ordinary cards banish normally", async () => {
    const { dream } = createHarness();
    const { zones, fear } = dream;
    const enemy = enemyCardId("boss");
    zones.addToScene(FEAR_CARD_ID);
    zones.addToScene(enemy);

    expect(await dream.banishFromScene(FEAR_CARD_ID)).toBe(true);
    expect(zones.hasVision(FEAR_CARD_ID)).toBe(true);
    expect(zones.hasInBanished(FEAR_CARD_ID)).toBe(false);
    expect(fear.pendingUpgrades).toBe(1);

    expect(await dream.banishFromScene(enemy)).toBe(false);
    expect(zones.hasInBanished(enemy)).toBe(true);
    expect(zones.hasInScene(enemy)).toBe(false);
    expect(fear.pendingUpgrades).toBe(1);
  });

  it("lets Mom move the fear to the bottom once, then refuses until the fear appears again", async () => {
    const { dream } = createHarness();
    const { zones, fear } = dream;
    expect(fear.canUseMom()).toBe(true);

    await fear.hideFromMom(dream);
    expect(fear.momUsed).toBe(true);
    expect(zones.visionIdsInOrder.at(-1)).toBe(FEAR_CARD_ID);
    expect(fear.canUseMom()).toBe(false);
    expect(fear.momRefusal()).toBe("already used until the fear shows again");

    await revealFearAgain(dream);
    expect(fear.momUsed).toBe(false);
  });

  it("calls only the fear back for the Devil", () => {
    const { dream } = createHarness();
    const { zones, fear } = dream;
    const other = zones.visionIdsInOrder[0]!;
    if (other === FEAR_CARD_ID) throw new Error("test setup needs an ordinary top vision");

    expect(fear.summonByDevil()).toBe(true);
    expect(zones.visionIdsInOrder[0]).toBe(FEAR_CARD_ID);
    expect(other).not.toBe(FEAR_CARD_ID);
  });
});
