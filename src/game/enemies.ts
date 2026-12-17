import type { DreamContext } from "./contracts";
import { FEAR_CARD_ID, enemyCardId, type EnemyId } from "./types";

export interface EnemyRule {
  id: EnemyId;
  name: string;
  value: number;
  text: string;
  resolveDark(ctx: DreamContext): Promise<void>;
}

const BOSS: EnemyRule = {
  id: "boss",
  name: "your Boss",
  value: 4,
  text: "Exhausts 2 ready abilities.",
  async resolveDark(ctx) {
    const ready = ctx.rng.shuffle(ctx.actorIds().filter((id) => ctx.actorRest(id) === 0)).slice(0, 2);
    for (const actorId of ready) ctx.setActorRest(actorId, 2);
    if (ready.length > 0) {
      ctx.log(`your Boss exhausts ${ready.map((id) => ctx.actorName(id)).join(" and ")}.`);
      await ctx.cue({ kind: "bossSlam", actorIds: ready });
    }
    await ctx.settle(700);
  },
};

const EX: EnemyRule = {
  id: "ex",
  name: "your Ex",
  value: 5,
  text: "Locks all bright cards in the scene in the locked room.",
  async resolveDark(ctx) {
    const bright = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright");
    if (bright.length > 0) {
      await ctx.cue({ kind: "exLock", cardIds: bright.map((card) => card.id) });
    }
    for (const card of bright) {
      ctx.zones.lockInRoom(card.id, true);
      ctx.log(`your Ex locks ${card.name} in the locked room.`);
      await ctx.settle(500);
    }
  },
};

const BULLY: EnemyRule = {
  id: "bully",
  name: "your Bully",
  value: 3,
  text: "Drags in the enemy farthest from you.",
  async resolveDark(ctx) {
    const visionIds = ctx.zones.visionIdsInOrder;
    let dragged: string | null = null;
    for (let index = visionIds.length - 1; index >= 0; index--) {
      const id = visionIds[index];
      if (id && ctx.zones.card(id).kind === "enemy") {
        dragged = id;
        break;
      }
    }
    if (!dragged) return;
    ctx.takeVision(dragged);
    ctx.checkFinalScene();
    ctx.zones.addToScene(dragged);
    await ctx.cue({
      kind: "bullyYankEnemy",
      sourceId: enemyCardId("bully"),
      targetIds: [dragged],
      zoneFrom: "visions",
      zoneTo: "scene",
    });
    ctx.log(`your Bully drags in ${ctx.zones.card(dragged).name}.`);
    await ctx.settle(600);
  },
};

const DENTIST: EnemyRule = {
  id: "dentist",
  name: "your Dentist",
  value: 3,
  text: "Brings the 3 farthest visions close.",
  async resolveDark(ctx) {
    if (ctx.zones.visionCount() > 3) {
      const moved = ctx.zones.visionIdsInOrder.slice(-3);
      ctx.zones.moveLastVisionsToFront(3);
      await ctx.cue({
        kind: "dentistPullFront",
        targetIds: moved,
        zoneFrom: "visions",
        zoneTo: "visions",
        meta: { count: moved.length },
      });
      ctx.log("your Dentist drags back what was far away.");
    }
    await ctx.settle(700);
  },
};

const PARTNER: EnemyRule = {
  id: "partner",
  name: "your Business Partner",
  value: 4,
  text: "Lowers all bright cards in the scene by 2.",
  async resolveDark(ctx) {
    const drainedIds: string[] = [];
    for (const card of ctx.zones.sceneCards()) {
      if (ctx.zones.alignmentOf(card.id) === "bright") {
        card.v = Math.max(0, card.v - 2);
        card.altered.drained = true;
        drainedIds.push(card.id);
      }
    }
    ctx.log("your Business Partner drains 2 from each bright card here.");
    if (drainedIds.length > 0) await ctx.cue({ kind: "partnerDrain", cardIds: drainedIds });
    await ctx.settle(700);
  },
};

const DEVIL: EnemyRule = {
  id: "devil",
  name: "The Devil",
  value: 5,
  text: "Puts YOUR WORST FEAR on top of the visions.",
  async resolveDark(ctx) {
    if (ctx.fear.summonByDevil()) {
      await ctx.cue({
        kind: "devilSummonTop",
        sourceId: enemyCardId("devil"),
        targetIds: [FEAR_CARD_ID],
        zoneTo: "visions",
      });
      ctx.log("The Devil calls YOUR WORST FEAR. It is coming next.");
    }
    await ctx.settle(700);
  },
};

const NEIGHBOR: EnemyRule = {
  id: "neighbor",
  name: "your Annoying Neighbor",
  value: 2,
  text: "Banishes the location if it is bright.",
  async resolveDark(ctx) {
    const location = ctx.zones.activeLocation();
    if (location && ctx.zones.alignmentOf(location.id) === "bright") {
      ctx.log(`your Annoying Neighbor ruins ${location.name}. It is banished.`);
      await ctx.cue({ kind: "darkSinge", cardId: location.id });
      ctx.zones.moveActiveLocationTo("banished");
    }
    await ctx.settle(700);
  },
};

const ROOMMATE: EnemyRule = {
  id: "roommate",
  name: "your Room Mate",
  value: 2,
  text: "Shuffles the visions.",
  async resolveDark(ctx) {
    ctx.zones.shuffleVisions();
    ctx.log("your Room Mate shuffles everything around.");
    await ctx.cue({ kind: "deckShuffle" });
    await ctx.settle(700);
  },
};

export const ENEMY_IDS: readonly EnemyId[] = [
  "boss",
  "ex",
  "bully",
  "dentist",
  "partner",
  "devil",
  "neighbor",
  "roommate",
];

export const ENEMY_RULES: Record<EnemyId, EnemyRule> = {
  boss: BOSS,
  ex: EX,
  bully: BULLY,
  dentist: DENTIST,
  partner: PARTNER,
  devil: DEVIL,
  neighbor: NEIGHBOR,
  roommate: ROOMMATE,
};
