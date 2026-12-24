import type { DreamContext } from "./contracts";
import { FEAR_CARD_ID, bossCardId, powerCardId, type BossArchetypeId } from "./types";
import type { DreamZones } from "./zones";

export interface FearLifecycleOptions {
  cardId?: string;
  bossId?: BossArchetypeId | null;
  baseOffset?: number;
  maxAppearances?: number;
  maxUpgrades?: number;
  /** A patient's fear: what it does once it has entered the scene. */
  onEnter?: (ctx: DreamContext) => Promise<void>;
}

export interface EscapeOptions {
  grantUpgrade?: boolean;
}

/** Mom pushes The Warden only this deep instead of farthest. */
const WARDEN_MOM_DEPTH = 5;

const BOSS_ENTRY_EFFECTS: Record<
  BossArchetypeId,
  (ctx: DreamContext, fear: FearLifecycle) => Promise<void>
> = {
  async void(ctx) {
    const topId = ctx.zones.visionIdsInOrder.find((id) => !ctx.fear.isFear(id));
    if (!topId) return;
    const banished = ctx.zones.card(topId);
    const isDark = ctx.zones.alignmentOf(topId) === "dark";
    ctx.zones.banishVision(topId);
    ctx.log("boss_void_banish", `The Void banishes ${banished.name} from the top of the visions.`);
    if (isDark) {
      const target = ctx.zones
        .sceneCards()
        .filter((card) => ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored)
        .sort((a, b) => b.v - a.v)[0];
      if (target) {
        target.v = Math.max(0, target.v - 2);
        target.altered.drained = true;
        await ctx.cue({ kind: "partnerDrain", cardIds: [target.id] });
        ctx.log("boss_void_banish", `The Void drains 2 from ${target.name}.`);
      }
    }
    ctx.checkFinalScene();
    await ctx.settle(300);
  },
  async doppel() {
    // Appearance only triggers the shared exhaustion; copying resolves in the Dark Phase.
  },
  async clock(ctx) {
    if (ctx.zones.visionCount() > 2) {
      const moved = ctx.zones.visionIdsInOrder.slice(-2);
      ctx.zones.moveLastVisionsToFront(2);
      await ctx.cue({
        kind: "dentistPullFront",
        targetIds: moved,
        zoneFrom: "visions",
        zoneTo: "visions",
        meta: { count: moved.length },
      });
      ctx.log("boss_clock_pull", "The Clock drags the 2 farthest visions forward.");
    }
    const location = ctx.zones.activeLocation();
    if (location) {
      location.rounds = Math.max(location.rounds ?? 0, 2);
      ctx.log("boss_clock_final_round", "The Clock forces this place's final round.");
    }
    await ctx.settle(300);
  },
  async warden(ctx) {
    const ally = ctx.zones
      .sceneCards()
      .filter((entry) => entry.kind === "ally" && !entry.altered.anchored)
      .sort((a, b) => b.v - a.v)[0];
    if (!ally) return;
    await ctx.cue({ kind: "exLock", cardIds: [ally.id] });
    ctx.zones.lockInRoom(ally.id, true);
    ctx.log("boss_warden_lock", `The Warden locks ${ally.name} in the locked room.`);
    await ctx.settle(350);
  },
  async labyrinth(ctx) {
    ctx.zones.shuffleVisions();
    ctx.zones.shuffleLocations();
    if (!ctx.zones.shufflingBlocked) await ctx.cue({ kind: "deckShuffle" });
    ctx.log("boss_labyrinth_scramble", "The Labyrinth scrambles the visions and remaining places.");
    await ctx.settle(300);
  },
  async mask(ctx) {
    const target = ctx.zones
      .sceneCards()
      .filter((card) => card.kind === "bmem" && !card.altered.anchored && card.v <= 4)
      .sort((a, b) => a.v - b.v)[0];
    if (target) {
      target.kind = "dmem";
      target.text = "Hidden behind The Mask.";
      target.altered.fragile = false;
      target.altered.transmuted = false;
      await ctx.cue({ kind: "darkSinge", cardId: target.id });
      ctx.log("boss_mask_corrupt", `The Mask turns ${target.name} into a dark memory.`);
      await ctx.settle(350);
      return;
    }
    const fallback = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored)
      .sort((a, b) => b.v - a.v)[0];
    if (!fallback) return;
    fallback.v = Math.max(0, fallback.v - 2);
    fallback.altered.drained = true;
    await ctx.cue({ kind: "partnerDrain", cardIds: [fallback.id] });
    ctx.log("boss_mask_corrupt", `The Mask drains 2 from ${fallback.name} (value ${fallback.v}).`);
    await ctx.settle(350);
  },
  async leviathan(ctx) {
    const room = ctx.zones.lockedRoomCards();
    const faceDown = room.filter((card) => !card.seen);
    if (faceDown.length > 0) {
      const flipped = ctx.rng.pick(faceDown);
      flipped.seen = true;
      ctx.log("boss_leviathan_release", `The Leviathan flips ${flipped.name} face-up in the locked room.`);
    }
    const faceUpDark = ctx.zones
      .lockedRoomCards()
      .filter((card) => {
        if (!card.seen) return false;
        const align = ctx.zones.alignmentOf(card.id);
        return align === "dark" || align === "fear";
      })
      .sort((a, b) => b.v - a.v)[0];
    if (faceUpDark) {
      ctx.zones.takeFromLockedRoom(faceUpDark.id);
      ctx.log("boss_leviathan_release", `The Leviathan drags ${faceUpDark.name} out of the locked room.`);
      await ctx.revealVision(faceUpDark.id);
      await ctx.settle(350);
      return;
    }
    const fallback = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored)
      .sort((a, b) => b.v - a.v)[0];
    if (!fallback) return;
    fallback.v = Math.max(0, fallback.v - 2);
    fallback.altered.drained = true;
    await ctx.cue({ kind: "partnerDrain", cardIds: [fallback.id] });
    ctx.log("boss_leviathan_release", `The Leviathan drains 2 from ${fallback.name} (value ${fallback.v}).`);
    await ctx.settle(350);
  },
  async marionette() {
    // Appearance only triggers the shared exhaustion; AP tax and escape push apply passively/on escape.
  },
};

/**
 * YOUR WORST FEAR (or a named Expansion Boss Fear) owns its whole lifecycle:
 * appearance count, value growth, boss entry effects, Mom's reset, escape
 * credit, crumbling and what banishment means for it.
 */
export class FearLifecycle {
  readonly cardId: string;
  readonly bossId: BossArchetypeId | null;
  readonly baseOffset: number;
  readonly maxAppearances: number;
  readonly maxUpgrades: number;

  appearances = 0;
  momUsed = false;
  pendingUpgrades = 0;
  upgradesEarned = 0;

  private readonly onEnter: FearLifecycleOptions["onEnter"];

  private baseValue: number;

  constructor(private readonly zones: DreamZones, options: FearLifecycleOptions = {}) {
    this.cardId = options.cardId ?? FEAR_CARD_ID;
    this.bossId = options.bossId ?? null;
    this.baseOffset = options.baseOffset ?? 13;
    this.maxAppearances = options.maxAppearances ?? 4;
    this.maxUpgrades = options.maxUpgrades ?? Number.POSITIVE_INFINITY;
    this.onEnter = options.onEnter;
    this.baseValue = this.baseOffset + 2;
  }

  /** Independent lifecycle copy bound to a forked zone set. */
  fork(zones: DreamZones): FearLifecycle {
    const clone = new FearLifecycle(zones, {
      cardId: this.cardId,
      bossId: this.bossId,
      baseOffset: this.baseOffset,
      maxAppearances: this.maxAppearances,
      maxUpgrades: this.maxUpgrades,
      onEnter: this.onEnter,
    });
    clone.appearances = this.appearances;
    clone.momUsed = this.momUsed;
    clone.pendingUpgrades = this.pendingUpgrades;
    clone.upgradesEarned = this.upgradesEarned;
    clone.baseValue = this.baseValue;
    return clone;
  }

  isFear(cardId: string): boolean {
    return cardId === this.cardId;
  }

  inScene(zones: DreamZones = this.zones): boolean {
    return zones.hasInScene(this.cardId);
  }

  /**
   * Sync dynamic boss value. The live Doppelgänger rule is +2 per unpacified
   * enemy in memory (no legacy embraced/transmuted-memory bonus exists here);
   * Leviathan is +1 per dark location in memory.
   */
  syncDynamicValue(zones: DreamZones = this.zones): void {
    if (this.bossId !== "doppel" && this.bossId !== "leviathan") return;
    let card;
    try {
      card = zones.card(this.cardId);
    } catch {
      return;
    }
    if (this.bossId === "doppel") {
      const bonus =
        2 *
        zones
          .memoryCards()
          .filter((entry) => entry.kind === "enemy" && entry.v > 0 && !entry.altered.pacified)
          .length;
      card.v = this.baseValue + bonus;
      return;
    }
    const darkLocBonus = zones
      .memoryCards()
      .filter((entry) => entry.kind === "loc" && entry.tone === "d").length;
    card.v = this.baseValue + darkLocBonus;
  }

  /** Returns true when the revealed fear survives into the scene. */
  async appear(ctx: DreamContext, cardId: string): Promise<boolean> {
    if (!this.isFear(cardId)) return true;
    this.appearances += 1;
    this.momUsed = false;
    const card = ctx.zones.card(cardId);

    if (this.appearances >= this.maxAppearances) {
      ctx.zones.addToScene(cardId);
      await ctx.settle(260);
      await ctx.cue({ kind: "fearCrumble", cardId });
      ctx.zones.moveToBanished(cardId);
      const ordinal =
        this.maxAppearances === 6
          ? "sixth"
          : this.maxAppearances === 5
            ? "fifth"
            : "fourth";
      ctx.log("fear_crumble", `${card.name} appears a ${ordinal} time and crumbles away.`);
      await ctx.settle();
      return false;
    }

    this.baseValue = this.baseOffset + 2 * this.appearances;
    card.v = this.baseValue;
    this.syncDynamicValue(ctx.zones);
    ctx.log("fear_appear", `${card.name} appears (value ${card.v}).`);
    return true;
  }

  /** On-appearance effects of a patient's fear or a Boss Fear, once the card has entered the scene. */
  async afterEnter(ctx: DreamContext, cardId: string): Promise<void> {
    if (!this.isFear(cardId)) return;
    await this.onEnter?.(ctx);
    if (!this.bossId) return;
    const card = ctx.zones.card(cardId);

    // Every named boss makes the player choose 1 ready core ability to rest
    // (rest 2 at Depth V) on appearance.
    const restTurns = ctx.expansion?.hasEnduringNightmare ? 2 : 1;
    const target = await ctx.restChosenReadyCoreAbility(
      `${card.name}: choose a ready ability to rest ${restTurns}.`,
      restTurns,
    );
    if (target) {
      ctx.log("fear_boss_exhaust", `${card.name} rests ${ctx.actorName(target)}.`);
      await ctx.cue({ kind: "bossSlam", actorIds: [target] });
      await ctx.settle(350);
    }

    await BOSS_ENTRY_EFFECTS[this.bossId](ctx, this);
  }

  /** The fear leaves the scene by the player's hand, reshuffles, and may earn an upgrade. */
  async escape(
    ctx: DreamContext,
    cardId: string = this.cardId,
    options: EscapeOptions = {},
  ): Promise<void> {
    const grantUpgrade = options.grantUpgrade ?? true;
    await ctx.cue({ kind: "fearEscape", cardId });
    ctx.zones.returnToVisions(cardId, { shuffle: true, fresh: true });
    this.baseValue = this.baseOffset + 2;
    this.syncDynamicValue(ctx.zones);

    const allowedByExhaustion = this.upgradesEarned < this.maxUpgrades;

    if (grantUpgrade && allowedByExhaustion) {
      this.pendingUpgrades += 1;
      this.upgradesEarned += 1;
    }

    const name = ctx.zones.card(cardId).name;
    ctx.log("fear_escape", `You escape ${name}. It slips back into the depths of the dream.`);
    if (!ctx.zones.shufflingBlocked) await ctx.cue({ kind: "deckShuffle" });
    if (this.bossId === "marionette") {
      const bright = ctx.zones
        .sceneCards()
        .filter((card) => ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored)
        .sort((a, b) => b.v - a.v)[0];
      if (bright) {
        await ctx.spot(bright.id, `${name} pulls ${bright.name} away with it.`, "fear");
        await ctx.unspot();
        await ctx.pushAway(bright.id);
      }
    }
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
    const isWarden = this.bossId === "warden" || this.cardId === bossCardId("warden");
    // Mom only ever pushes the fear away, never nearer.
    const wardenDeepAlready =
      isWarden && ctx.zones.visionIdsInOrder.indexOf(this.cardId) >= WARDEN_MOM_DEPTH;
    if (wardenDeepAlready) {
      this.momUsed = true;
      ctx.log("mom_push_warden", "your Mom checks on The Warden. It is already deep in the visions.");
      await ctx.settle();
      return;
    }
    if (isWarden) ctx.zones.moveVisionAtDepth(this.cardId, WARDEN_MOM_DEPTH);
    else ctx.zones.moveVisionToBottom(this.cardId);
    this.momUsed = true;
    await ctx.cue({
      kind: "momTuckBottom",
      sourceId: powerCardId("mom"),
      targetIds: [this.cardId],
      zoneFrom: "visions",
      zoneTo: "visions",
    });
    ctx.log(
      isWarden ? "mom_push_warden" : "mom_hide_fear",
      isWarden ? "your Mom pushes The Warden 5 cards deep." : "your Mom keeps the fear far away.",
    );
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
