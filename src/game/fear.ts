import type { DreamContext } from "./contracts";
import { FEAR_CARD_ID, bossCardId, powerCardId, type BossArchetypeId, type EnemyId } from "./types";
import type { DreamZones } from "./zones";

export interface FearLifecycleOptions {
  cardId?: string;
  bossId?: BossArchetypeId | null;
  baseOffset?: number;
  maxAppearances?: number;
  maxUpgrades?: number;
}

export interface EscapeOptions {
  grantUpgrade?: boolean;
}

const BOSS_ENTRY_EFFECTS: Record<
  BossArchetypeId,
  (ctx: DreamContext, fear: FearLifecycle) => Promise<void>
> = {
  async void(ctx) {
    const bottomId = ctx.zones.visionIdsInOrder.at(-1);
    if (!bottomId) return;
    const bottomName = ctx.zones.card(bottomId).name;
    ctx.zones.moveToBanished(bottomId);
    ctx.log("boss_void_banish", `The Void banishes ${bottomName} from the bottom of the visions.`);
    if (ctx.zones.visionCount() === 0) ctx.checkFinalScene();
    await ctx.settle(300);
  },
  async doppel(ctx, fear) {
    const pool = [...ctx.zones.sceneCards(), ...ctx.zones.memoryCards()].filter(
      (entry) => entry.kind === "enemy",
    );
    const highest = pool.sort((a, b) => b.v - a.v)[0] ?? null;
    if (ctx.expansion) {
      ctx.expansion.doppelCopiedEnemyId = highest ? (highest.contentId as EnemyId) : null;
    }
    if (highest) ctx.log("boss_doppel_mimic", `The Doppelgänger mimics ${highest.name}.`);
    fear.syncDynamicValue(ctx.zones);
    await ctx.settle(300);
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

  private baseValue: number;

  constructor(private readonly zones: DreamZones, options: FearLifecycleOptions = {}) {
    this.cardId = options.cardId ?? FEAR_CARD_ID;
    this.bossId = options.bossId ?? null;
    this.baseOffset = options.baseOffset ?? 13;
    this.maxAppearances = options.maxAppearances ?? 4;
    this.maxUpgrades = options.maxUpgrades ?? Number.POSITIVE_INFINITY;
    this.baseValue = this.baseOffset + 2;
  }

  isFear(cardId: string): boolean {
    return cardId === this.cardId;
  }

  inScene(zones: DreamZones = this.zones): boolean {
    return zones.hasInScene(this.cardId);
  }

  /** Sync dynamic boss value (The Doppelgänger gains +1 per embraced/transmuted memory). */
  syncDynamicValue(zones: DreamZones = this.zones): void {
    if (this.bossId !== "doppel") return;
    let card;
    try {
      card = zones.card(this.cardId);
    } catch {
      return;
    }
    const bonus = zones
      .memoryCards()
      .filter((entry) => entry.altered.embraced || entry.altered.transmuted).length;
    card.v = this.baseValue + bonus;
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
      const ordinal = this.maxAppearances === 5 ? "fifth" : "fourth";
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

  /** Named Boss Fear on-appearance triggers once the card has entered the scene. */
  async afterEnter(ctx: DreamContext, cardId: string): Promise<void> {
    if (!this.isFear(cardId) || !this.bossId) return;
    const card = ctx.zones.card(cardId);

    // Every named boss exhausts 1 ready ability (rest = 2) on appearance.
    const readyAbilities = ctx
      .actorIds()
      .filter((id) => id.startsWith("ability:") && ctx.actorRest(id) === 0);
    if (readyAbilities.length > 0) {
      const target = ctx.rng.pick(readyAbilities);
      ctx.setActorRest(target, 2);
      ctx.log("fear_boss_exhaust", `${card.name} exhausts ${ctx.actorName(target)}.`);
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

    const allowedByExhaustion =
      this.maxUpgrades === Number.POSITIVE_INFINITY ||
      (this.upgradesEarned < this.maxUpgrades && this.appearances < 3);

    if (grantUpgrade && allowedByExhaustion) {
      this.pendingUpgrades += 1;
      this.upgradesEarned += 1;
    }

    const name = ctx.zones.card(cardId).name;
    ctx.log("fear_escape", `You escape ${name}. It slips back into the depths of the dream.`);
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
    const isWarden = this.bossId === "warden" || this.cardId === bossCardId("warden");
    if (isWarden) ctx.zones.moveVisionAtDepth(this.cardId, 5);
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
