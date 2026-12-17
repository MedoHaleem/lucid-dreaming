import type { DreamContext } from "./contracts";
import { FEAR_CARD_ID, powerCardId } from "./types";
import type { DreamZones } from "./zones";

/**
 * YOUR WORST FEAR owns its whole lifecycle: appearance count, value growth,
 * Mom's reset, escape credit, crumbling and what banishment means for it.
 * Effects ask this module to turn an intention into the fear's outcome.
 */
export class FearLifecycle {
  readonly cardId = FEAR_CARD_ID;
  appearances = 0;
  momUsed = false;
  pendingUpgrades = 0;

  constructor(private readonly zones: DreamZones) {}

  isFear(cardId: string): boolean {
    return cardId === this.cardId;
  }

  inScene(zones: DreamZones = this.zones): boolean {
    return zones.hasInScene(this.cardId);
  }

  /** Returns true when the revealed fear survives into the scene. */
  async appear(ctx: DreamContext, cardId: string): Promise<boolean> {
    if (!this.isFear(cardId)) return true;
    this.appearances += 1;
    this.momUsed = false;
    const card = ctx.zones.card(cardId);

    if (this.appearances >= 4) {
      ctx.zones.addToScene(cardId);
      await ctx.settle(260);
      await ctx.cue({ kind: "fearCrumble", cardId });
      ctx.zones.moveToBanished(cardId);
      ctx.log("YOUR WORST FEAR appears a fourth time and crumbles away.");
      await ctx.settle();
      return false;
    }

    card.v = 9 + 2 * this.appearances;
    ctx.log(`YOUR WORST FEAR appears (value ${card.v}).`);
    return true;
  }

  /** The fear leaves the scene by the player's hand, reshuffles, and earns an upgrade. */
  async escape(ctx: DreamContext, cardId: string = this.cardId): Promise<void> {
    await ctx.cue({ kind: "fearEscape", cardId });
    ctx.zones.returnToVisions(cardId, { shuffle: true, fresh: true });
    this.pendingUpgrades += 1;
    ctx.log("You escape YOUR WORST FEAR. It slips back into the depths of the dream.");
    await ctx.cue({ kind: "deckShuffle" });
    await ctx.settle();
  }

  /** Banishment intent from any effect passes through the fear's exception. */
  async banishFromScene(ctx: DreamContext, cardId: string): Promise<void> {
    if (this.isFear(cardId)) {
      await this.escape(ctx, cardId);
      return;
    }
    ctx.zones.moveToBanished(cardId);
  }

  async hideFromMom(ctx: DreamContext): Promise<void> {
    ctx.zones.moveVisionToBottom(this.cardId);
    this.momUsed = true;
    await ctx.cue({
      kind: "momTuckBottom",
      sourceId: powerCardId("mom"),
      targetIds: [this.cardId],
      zoneFrom: "visions",
      zoneTo: "visions",
    });
    ctx.log("your Mom keeps the fear far away.");
    await ctx.settle();
  }

  canUseMom(): boolean {
    return !this.momUsed && this.zones.hasVision(this.cardId);
  }

  momRefusal(): string {
    return this.momUsed ? "already used until the fear shows again" : "the fear is not in the visions";
  }

  summonByDevil(): boolean {
    if (!this.zones.hasVision(this.cardId)) return false;
    this.zones.moveVisionToTop(this.cardId);
    return true;
  }

  takePendingUpgrade(): boolean {
    if (this.pendingUpgrades <= 0) return false;
    this.pendingUpgrades -= 1;
    return true;
  }
}
