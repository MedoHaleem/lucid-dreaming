import type { DreamContext } from "./contracts";
import { EXPANSION_ENEMY_IDS } from "./expansion";
import {
  enemyCardId,
  type Card,
  type EnemyId,
} from "./types";

export interface EnemyRule {
  id: EnemyId;
  name: string;
  value: number;
  text: string;
  resolveDark(ctx: DreamContext, selfCard?: Card): Promise<void>;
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
      ctx.log("enemy_boss_exhaust", `your Boss exhausts ${ready.map((id) => ctx.actorName(id)).join(" and ")}.`);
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
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored);
    if (bright.length > 0) {
      await ctx.cue({ kind: "exLock", cardIds: bright.map((card) => card.id) });
    }
    for (const card of bright) {
      ctx.zones.lockInRoom(card.id, true);
      ctx.log("enemy_ex_lock", `your Ex locks ${card.name} in the locked room.`);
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
    ctx.log("enemy_bully_drag", `your Bully drags in ${ctx.zones.card(dragged).name}.`);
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
      ctx.log("enemy_dentist_drag", "your Dentist drags back what was far away.");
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
      if (ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored) {
        card.v = Math.max(0, card.v - 2);
        card.altered.drained = true;
        drainedIds.push(card.id);
      }
    }
    ctx.log("enemy_partner_drain", "your Business Partner drains 2 from each bright card here.");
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
        targetIds: [ctx.fear.cardId],
        zoneTo: "visions",
      });
      ctx.log("enemy_devil_call", `The Devil calls ${ctx.zones.card(ctx.fear.cardId).name}. It is coming next.`);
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
      ctx.log("enemy_neighbor_ruin", `your Annoying Neighbor ruins ${location.name}. It is banished.`);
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
    ctx.log("enemy_roommate_shuffle", "your Room Mate shuffles everything around.");
    if (!ctx.zones.shufflingBlocked) await ctx.cue({ kind: "deckShuffle" });
    await ctx.settle(700);
  },
};

const CRITIC: EnemyRule = {
  id: "critic",
  name: "your Inner Critic",
  value: 5,
  text: "Turn the highest unanchored bright memory worth 6 or less in the scene into a dark memory, keeping its value. If none is present, reduce the highest unanchored bright scene card's value by 3 (minimum 0).",
  async resolveDark(ctx) {
    const target = ctx.zones
      .sceneCards()
      .filter((card) => card.kind === "bmem" && !card.altered.anchored && card.v <= 6)
      .sort((a, b) => b.v - a.v)[0];
    if (target) {
      target.kind = "dmem";
      target.text = "Turned bitter by your Inner Critic.";
      target.altered.fragile = false;
      target.altered.transmuted = false;
      await ctx.cue({ kind: "darkSinge", cardId: target.id });
      ctx.log("enemy_critic_corrupt", `your Inner Critic turns ${target.name} into a dark memory.`);
      await ctx.settle(600);
      return;
    }
    const fallback = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored)
      .sort((a, b) => b.v - a.v)[0];
    if (!fallback) return;
    fallback.v = Math.max(0, fallback.v - 3);
    await ctx.cue({ kind: "partnerDrain", cardIds: [fallback.id] });
    ctx.log(
      "enemy_critic_corrupt",
      `your Inner Critic wears down ${fallback.name} (value ${fallback.v}).`,
    );
    await ctx.settle(600);
  },
};

const LANDLORD: EnemyRule = {
  id: "landlord",
  name: "your Landlord",
  value: 4,
  text: "Flip one random face-down locked-room card face-up, then release the highest face-up dark card from the locked room into the scene. If none is face-up, turn an active bright location uncertain.",
  async resolveDark(ctx) {
    const room = ctx.zones.lockedRoomCards();
    const faceDown = room.filter((card) => !card.seen);
    if (faceDown.length > 0) {
      const flip = ctx.rng.pick(faceDown);
      flip.seen = true;
      ctx.log("enemy_landlord_release", `your Landlord flips ${flip.name} face-up in the locked room.`);
    }
    const faceUpDark = room
      .filter((card) => {
        if (!card.seen) return false;
        const align = ctx.zones.alignmentOf(card.id);
        return align === "dark" || align === "fear";
      })
      .sort((a, b) => b.v - a.v)[0];
    if (faceUpDark) {
      ctx.zones.addToScene(faceUpDark.id);
      await ctx.cue({ kind: "cardDeal", cardId: faceUpDark.id });
      ctx.log("enemy_landlord_release", `your Landlord releases ${faceUpDark.name} from the locked room.`);
      await ctx.settle(600);
      return;
    }
    const location = ctx.zones.activeLocation();
    if (location && location.tone === "b") {
      location.tone = "?";
      await ctx.cue({ kind: "toneShift", sourceId: location.id, meta: { tone: "?" } });
      ctx.log("enemy_landlord_obscure", `your Landlord makes ${location.name} uncertain.`);
      await ctx.settle(500);
    }
  },
};

const CYNIC: EnemyRule = {
  id: "cynic",
  name: "your Cynical Relative",
  value: 3,
  text: "Revert all unanchored transmuted scene cards to dark memories, and restore all unanchored pacified scene cards—plus the single highest-original-value pacified card in your memory worth 6 or less—to their original value (clearing pacified).",
  async resolveDark(ctx) {
    let changed = false;
    for (const card of ctx.zones.sceneCards()) {
      if (card.altered.anchored) continue;
      if (card.altered.transmuted) {
        card.kind = "dmem";
        card.text = card.orig.kind === "dmem" ? card.orig.text : "Turned bitter by your Cynical Relative.";
        card.altered.transmuted = false;
        card.altered.fragile = false;
        await ctx.cue({ kind: "darkSinge", cardId: card.id });
        ctx.log("enemy_cynic_strip", `your Cynical Relative strips the light from ${card.name}.`);
        changed = true;
      } else if (card.altered.pacified) {
        card.v = card.orig.v;
        card.altered.pacified = false;
        ctx.log("enemy_cynic_restore", `your Cynical Relative restores ${card.name} to value ${card.v}.`);
        changed = true;
      }
    }
    let memoryRestore: Card | undefined;
    for (const card of ctx.zones.memoryCards()) {
      if (!card.altered.pacified || card.orig.v > 6) continue;
      if (!memoryRestore || card.orig.v > memoryRestore.orig.v) memoryRestore = card;
    }
    if (memoryRestore) {
      memoryRestore.v = memoryRestore.orig.v;
      memoryRestore.altered.pacified = false;
      ctx.log(
        "enemy_cynic_restore",
        `your Cynical Relative restores ${memoryRestore.name} to value ${memoryRestore.v}.`,
      );
      changed = true;
    }
    if (changed) await ctx.settle(600);
  },
};

const COLLECTOR: EnemyRule = {
  id: "collector",
  name: "your Debt Collector",
  value: 2,
  text: "If Debt Collector's value is below 6, increase its value by 2 and place it two cards beneath the top of the visions (it does not push an ally or enter memory this round). Otherwise (at value 6), rest one random ready core ability for 1.",
  async resolveDark(ctx, selfCard) {
    const cardId = selfCard?.id ?? enemyCardId("collector");
    if (ctx.zones.zoneOf(cardId) !== "scene") return;
    const card = selfCard ?? ctx.zones.card(cardId);
    if (card.v < 6) {
      card.v = Math.min(6, card.v + 2);
      ctx.zones.tuckIntoVisions(card.id, 2);
      ctx.log(
        "enemy_collector_copy",
        `your Debt Collector grows to value ${card.v} and tucks itself two cards beneath the top of the visions.`,
      );
      await ctx.settle(600);
      return;
    }
    const ready = ctx.actorIds().filter((id) => id.startsWith("ability:") && ctx.actorRest(id) === 0);
    if (ready.length > 0) {
      const target = ctx.rng.pick(ready);
      ctx.setActorRest(target, 1);
      ctx.log("enemy_collector_rest", `your Debt Collector rests ${ctx.actorName(target)} for 1 round.`);
      await ctx.cue({ kind: "bossSlam", actorIds: [target] });
    }
    await ctx.settle(600);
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

export { EXPANSION_ENEMY_IDS };

export const ALL_ENEMY_IDS: readonly EnemyId[] = [...ENEMY_IDS, ...EXPANSION_ENEMY_IDS];

export const ENEMY_RULES: Record<EnemyId, EnemyRule> = {
  boss: BOSS,
  ex: EX,
  bully: BULLY,
  dentist: DENTIST,
  partner: PARTNER,
  devil: DEVIL,
  neighbor: NEIGHBOR,
  roommate: ROOMMATE,
  critic: CRITIC,
  landlord: LANDLORD,
  cynic: CYNIC,
  collector: COLLECTOR,
};
