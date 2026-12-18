import type { DreamContext } from "./contracts";
import { EXPANSION_ENEMY_IDS } from "./expansion";
import {
  enemyCardId,
  freshAlterations,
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
    await ctx.cue({ kind: "deckShuffle" });
    await ctx.settle(700);
  },
};

const CRITIC: EnemyRule = {
  id: "critic",
  name: "your Inner Critic",
  value: 5,
  text: "Turns the highest un-anchored bright memory into a dark memory, keeping its value.",
  async resolveDark(ctx) {
    const target = ctx.zones
      .sceneCards()
      .filter((card) => card.kind === "bmem" && !card.altered.anchored)
      .sort((a, b) => b.v - a.v)[0];
    if (!target) return;
    target.kind = "dmem";
    target.text = "Turned bitter by your Inner Critic.";
    target.altered.fragile = false;
    await ctx.cue({ kind: "darkSinge", cardId: target.id });
    ctx.log("enemy_critic_corrupt", `your Inner Critic turns ${target.name} into a dark memory.`);
    await ctx.settle(600);
  },
};

const LANDLORD: EnemyRule = {
  id: "landlord",
  name: "your Landlord",
  value: 4,
  text: "Releases the highest dark card from the locked room; if none, turns a bright place uncertain.",
  async resolveDark(ctx) {
    const darkInRoom = ctx.zones
      .lockedRoomCards()
      .filter((card) => {
        const align = ctx.zones.alignmentOf(card.id);
        return align === "dark" || align === "fear";
      })
      .sort((a, b) => b.v - a.v)[0];
    if (darkInRoom) {
      darkInRoom.seen = false;
      ctx.zones.addToScene(darkInRoom.id);
      ctx.log("enemy_landlord_release", `your Landlord releases ${darkInRoom.name} from the locked room.`);
      await ctx.cue({ kind: "cardDeal", cardId: darkInRoom.id });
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

let fallbackCollectorCopySeq = 0;

const CYNIC: EnemyRule = {
  id: "cynic",
  name: "your Cynical Relative",
  value: 3,
  text: "Reverts un-anchored embraced or transmuted cards back to dark, and restores pacified dark cards (+1 value).",
  async resolveDark(ctx) {
    let changed = false;
    for (const card of ctx.zones.sceneCards()) {
      if (card.altered.anchored) continue;
      if (card.altered.embraced || card.altered.transmuted) {
        ctx.zones.resetCard(card.id);
        await ctx.cue({ kind: "darkSinge", cardId: card.id });
        ctx.log("enemy_cynic_strip", `your Cynical Relative strips the light from ${card.name}.`);
        changed = true;
      } else if (
        card.altered.pacified &&
        (card.orig.kind === "dmem" || card.orig.kind === "enemy" || card.orig.kind === "terror")
      ) {
        card.v = Math.max(card.v, card.orig.v) + 1;
        card.altered.pacified = false;
        ctx.log("enemy_cynic_restore", `your Cynical Relative restores ${card.name} to value ${card.v}.`);
        changed = true;
      }
    }
    if (changed) await ctx.settle(600);
  },
};

const COLLECTOR: EnemyRule = {
  id: "collector",
  name: "your Debt Collector",
  value: 2,
  text: "Adds a +2 copy of itself (max 6) on top of visions and rests 1 ready ability for 1 round.",
  async resolveDark(ctx, selfCard) {
    const sourceV = selfCard?.v ?? 2;
    const copyV = Math.min(6, sourceV + 2);
    const copyNum = ctx.expansion ? ++ctx.expansion.collectorCopies : ++fallbackCollectorCopySeq;
    const copyId = `enemy:collector#copy${copyNum}`;
    const copyCard: Card = {
      id: copyId,
      contentId: "collector",
      kind: "enemy",
      name: "your Debt Collector",
      v: copyV,
      text: COLLECTOR.text,
      orig: { kind: "enemy", v: copyV, text: COLLECTOR.text },
      seen: false,
      altered: freshAlterations(),
      isExpansion: true,
    };
    ctx.zones.addDynamicCard(copyCard);
    ctx.zones.insertVisionAtTop(copyId);
    await ctx.cue({
      kind: "devilSummonTop",
      sourceId: selfCard?.id ?? enemyCardId("collector"),
      targetIds: [copyId],
      zoneTo: "visions",
    });
    ctx.log("enemy_collector_copy", `your Debt Collector places a value-${copyV} copy on top of the visions.`);

    const readyAbilities = ctx
      .actorIds()
      .filter((id) => id.startsWith("ability:") && ctx.actorRest(id) === 0);
    if (readyAbilities.length > 0) {
      const target = ctx.rng.pick(readyAbilities);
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
