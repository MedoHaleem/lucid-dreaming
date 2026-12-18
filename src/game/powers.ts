import { ABILITY_KEYS, ABILITY_RULES } from "./abilities";
import type { ActionDescriptor, DreamContext } from "./contracts";
import { locationRestriction } from "./locations";
import type { AbilityKey, AllyId, Resolution } from "./types";
import { abilityActorId } from "./types";

export interface PowerAvailability {
  ok: boolean;
  reason: string | null;
}

export interface PowerRule {
  id: AllyId;
  name: string;
  value: number;
  text: string;
  available(ctx: DreamContext, selfCardId: string): PowerAvailability;
  resolve(ctx: DreamContext, selfCardId: string): Promise<Resolution>;
}

function ok(): PowerAvailability {
  return { ok: true, reason: null };
}

function no(reason: string): PowerAvailability {
  return { ok: false, reason };
}

function borrowedAction(key: AbilityKey): ActionDescriptor {
  return { kind: "ability", key, borrowed: true };
}

/**
 * The legal actions read from "any one of your 6 abilities": eligibility of
 * the base ability plus only the location restrictions that bind borrowed
 * abilities (Prison and Grave; School and Hospital are turn gates, not
 * ability requirements).
 */
function bestFriendChoices(ctx: DreamContext, selfCardId: string): AbilityKey[] {
  return ABILITY_KEYS.filter((key) => {
    if (key === "help") {
      if (locationRestriction(ctx, borrowedAction(key))) return false;
      return ctx.zones
        .sceneCards()
        .some((card) => card.kind === "ally" && card.id !== selfCardId);
    }
    if (locationRestriction(ctx, borrowedAction(key))) return false;
    return ABILITY_RULES[key].possible(ctx);
  });
}

const DAD: PowerRule = {
  id: "dad",
  name: "your Dad",
  value: 5,
  text: "Re-arrange the top 5 visions.",
  available(ctx) {
    return ctx.zones.visionCount() > 1 ? ok() : no("too few visions left");
  },
  async resolve(ctx) {
    const top = ctx.zones.visionIdsInOrder.slice(0, 5);
    // Dad fans all five identities out: they are known even if the order is cancelled.
    ctx.zones.markVisionsKnown(top);
    const ordered = await ctx.orderCards(
      "Your Dad: tap the cards in the order you want them. The first you tap comes first.",
      top,
    );
    if (!ordered) return false;
    ctx.zones.reorderTopVisions(ordered);
    ctx.log("your Dad puts things in order.");
    await ctx.cue({ kind: "deckShuffle" });
    await ctx.settle();
    return true;
  },
};

const MOM: PowerRule = {
  id: "mom",
  name: "your Mom",
  value: 5,
  text: "Put YOUR WORST FEAR farthest from you. Once per appearance.",
  available(ctx) {
    return ctx.fear.canUseMom() ? ok() : no(ctx.fear.momRefusal());
  },
  async resolve(ctx) {
    await ctx.fear.hideFromMom(ctx);
    return true;
  },
};

const IMAG: PowerRule = {
  id: "imag",
  name: "your Imaginary Friend",
  value: 2,
  text: "Turn a dark memory worth 5 or less into a bright one.",
  available(ctx) {
    return ctx.zones
      .sceneCards()
      .some((card) => card.kind === "dmem" && card.v <= 5)
      ? ok()
      : no("no dark memory worth 5 or less here");
  },
  async resolve(ctx) {
    const chosen = await ctx.pickOnBoard(
      "Turn which dark memory bright?",
      ctx.zones
        .sceneCards()
        .filter((card) => card.kind === "dmem" && card.v <= 5)
        .map((card) => card.id),
      true,
    );
    if (!chosen) return false;
    const card = ctx.zones.card(chosen);
    card.kind = "bmem";
    card.text = "Seen in a new light.";
    card.altered.transmuted = true;
    ctx.log(`${card.name} turns bright.`);
    await ctx.cue({ kind: "imagTransmute", cardId: chosen });
    await ctx.settle();
    return true;
  },
};

const BFF: PowerRule = {
  id: "bff",
  name: "your Best Friend",
  value: 3,
  text: "Does any one of your 6 abilities.",
  available(ctx, selfCardId) {
    return bestFriendChoices(ctx, selfCardId).length > 0 ? ok() : no("nothing to do right now");
  },
  async resolve(ctx, selfCardId) {
    const keys = bestFriendChoices(ctx, selfCardId);
    const chosen = await ctx.pickOnBoard(
      "Which ability does your Best Friend do?",
      keys.map((key) => abilityActorId(key)),
      true,
    );
    if (!chosen) return false;
    const key = chosen.slice("ability:".length) as AbilityKey;
    await ctx.cue({
      kind: "bffEchoTether",
      sourceId: selfCardId,
      targetIds: [abilityActorId(key)],
      meta: { upgraded: ctx.state.abilities[key].upgraded },
    });
    return ABILITY_RULES[key].resolve(
      ctx,
      ctx.state.abilities[key].upgraded,
      key === "help" ? { excludeCardId: selfCardId } : undefined,
    );
  },
};

const MATE: PowerRule = {
  id: "mate",
  name: "your Soul Mate",
  value: 4,
  text: "See the next 2 locations. One comes next, the other goes farthest from you.",
  available(ctx) {
    return ctx.zones.locationCount() > 0 ? ok() : no("no locations left");
  },
  async resolve(ctx, selfCardId) {
    const two = ctx.zones.locationIdsInOrder.slice(0, 2);
    const next = await ctx.pickFromFan(
      two.length > 1 ? "Which place comes next? The other goes farthest from you." : "The next location",
      two,
      false,
    );
    if (!next) return false;
    let other: string | null = null;
    if (two.length > 1) {
      other = two.find((id) => id !== next) ?? null;
      if (other) ctx.zones.promoteLocation(next, other);
    }
    await ctx.cue({
      kind: "mateSplitLocations",
      sourceId: selfCardId,
      meta: { promotedId: next, buriedId: other },
    });
    ctx.log("your Soul Mate looks ahead with you.");
    await ctx.settle();
    return true;
  },
};

function toyTargets(ctx: DreamContext) {
  const targets = ctx.zones
    .sceneCards()
    .filter((card) => ctx.zones.alignmentOf(card.id) === "dark");
  const location = ctx.zones.activeLocation();
  if (location && ctx.zones.alignmentOf(location.id) === "dark") targets.push(location);
  return targets.filter((card) => card.v > 0);
}

const TOY: PowerRule = {
  id: "toy",
  name: "your Favorite Toy",
  value: 2,
  text: "All dark cards here, and a dark location, now count 0.",
  available(ctx) {
    return toyTargets(ctx).length > 0 ? ok() : no("nothing dark left to lighten");
  },
  async resolve(ctx) {
    const targets = toyTargets(ctx);
    const items = targets.map((card) => ({ cardId: card.id, from: card.v }));
    for (const card of targets) {
      card.v = 0;
      card.altered.pacified = true;
    }
    ctx.log("your Favorite Toy takes the weight off. The darkness here counts 0.");
    if (items.length > 0) await ctx.cue({ kind: "toyZero", items });
    await ctx.settle();
    return true;
  },
};

const ANGEL: PowerRule = {
  id: "angel",
  name: "your Guardian Angel",
  value: 3,
  text: "Banish a dark card from the scene. The fear is shuffled back instead.",
  available(ctx) {
    return ctx.zones
      .sceneCards()
      .some((card) => {
        const alignment = ctx.zones.alignmentOf(card.id);
        return alignment === "dark" || alignment === "fear";
      })
      ? ok()
      : no("no dark card here");
  },
  async resolve(ctx) {
    const chosen = await ctx.pickOnBoard(
      "Banish which card?",
      ctx.zones
        .sceneCards()
        .filter((card) => {
          const alignment = ctx.zones.alignmentOf(card.id);
          return alignment === "dark" || alignment === "fear";
        })
        .map((card) => card.id),
      true,
    );
    if (!chosen) return false;
    if (!ctx.fear.isFear(chosen)) await ctx.cue({ kind: "angelBanish", cardId: chosen });
    const escaped = await ctx.banishFromScene(chosen);
    if (!escaped) {
      ctx.log(`your Guardian Angel banishes ${ctx.zones.card(chosen).name}.`);
      await ctx.settle();
    }
    return true;
  },
};

function brightReturnable(ctx: DreamContext, cardId: string): boolean {
  const card = ctx.zones.card(cardId);
  // Preserve the prototype's Pet rule: bright vision cards, not place cards.
  return ctx.zones.alignmentOf(cardId) === "bright" && card.kind !== "loc";
}

const PET: PowerRule = {
  id: "pet",
  name: "your Pet",
  value: 4,
  text: "Bring back a banished bright card.",
  available(ctx) {
    return ctx.zones.banishedIdsInOrder.some((id) => brightReturnable(ctx, id))
      ? ok()
      : no("no banished bright card yet");
  },
  async resolve(ctx) {
    const chosen = await ctx.pickFromFan(
      "Bring back which banished card?",
      ctx.zones.banishedIdsInOrder.filter((id) => brightReturnable(ctx, id)),
      true,
    );
    if (!chosen) return false;
    ctx.zones.addToScene(chosen);
    ctx.log(`your Pet brings back ${ctx.zones.card(chosen).name}.`);
    await ctx.cue({ kind: "petReturn", cardId: chosen });
    await ctx.settle();
    return true;
  },
};

export const POWER_IDS: readonly AllyId[] = [
  "dad",
  "mom",
  "imag",
  "bff",
  "mate",
  "toy",
  "angel",
  "pet",
];

export const POWER_RULES: Record<AllyId, PowerRule> = {
  dad: DAD,
  mom: MOM,
  imag: IMAG,
  bff: BFF,
  mate: MATE,
  toy: TOY,
  angel: ANGEL,
  pet: PET,
};
