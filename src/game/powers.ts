import { ABILITY_KEYS, ABILITY_RULES } from "./abilities";
import type { ActionDescriptor, DreamContext } from "./contracts";
import { EXPANSION_ALLY_IDS } from "./expansion";
import { locationRestriction } from "./locations";
import { abilityActorId, terrorCardId, type AbilityKey, type AllyId, type Resolution } from "./types";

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
  const paralysisActive = ctx.zones.hasInScene(terrorCardId("paralysis"));
  const noConsecutiveRun = Boolean(ctx.expansion?.hasNoConsecutiveRun && ctx.expansion.ranLastScene);
  return ABILITY_KEYS.filter((key) => {
    if (key === "run" && (paralysisActive || noConsecutiveRun)) return false;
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
    ctx.log("ally_dad_order", "your Dad puts things in order.");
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
    ctx.log("ally_imag_transmute", `${card.name} turns bright.`);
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
    ctx.log("ally_mate_look", "your Soul Mate looks ahead with you.");
    await ctx.settle();
    return true;
  },
};

function toyTargets(ctx: DreamContext) {
  const targets = ctx.zones
    .sceneCards()
    .filter((card) => ctx.zones.alignmentOf(card.id) === "dark" && !card.altered.repressed);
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
    ctx.log("ally_toy_light", "your Favorite Toy takes the weight off. The darkness here counts 0.");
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
      ctx.log("ally_angel_banish", `your Guardian Angel banishes ${ctx.zones.card(chosen).name}.`);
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
    ctx.log("ally_pet_return", `your Pet brings back ${ctx.zones.card(chosen).name}.`);
    await ctx.cue({ kind: "petReturn", cardId: chosen });
    await ctx.settle();
    return true;
  },
};

const SIBLING: PowerRule = {
  id: "sibling",
  name: "your Older Sibling",
  value: 5,
  text: "Peek at the locked room, then swap 1 card in the scene with 1 card in the locked room.",
  available(ctx) {
    if (ctx.zones.lockedRoomIdsInOrder.length === 0) return no("the locked room is empty");
    if (!ctx.zones.sceneCards().some((card) => !card.altered.anchored)) {
      return no("no un-anchored card in the scene to swap");
    }
    return ok();
  },
  async resolve(ctx) {
    const roomCards = ctx.zones.lockedRoomCards();
    const swappableIds = ctx.zones
      .sceneCards()
      .filter((card) => !card.altered.anchored)
      .map((card) => card.id);
    if (roomCards.length === 0 || swappableIds.length === 0) return false;
    for (const card of roomCards) card.seen = true;
    await ctx.showCards(
      "Your Older Sibling peeks into the locked room.",
      roomCards.map((card) => card.id),
      { buttonLabel: "Continue" },
    );
    const scenePick = await ctx.pickOnBoard(
      "Choose a card in the scene to place in the locked room.",
      swappableIds,
      true,
    );
    if (!scenePick) return false;
    const roomPick = await ctx.pickFromFan(
      "Choose a card from the locked room to bring into the scene.",
      ctx.zones.lockedRoomIdsInOrder,
      true,
    );
    if (!roomPick) return false;
    const sceneName = ctx.zones.card(scenePick).name;
    const roomName = ctx.zones.card(roomPick).name;
    ctx.zones.lockInRoom(scenePick, true);
    ctx.zones.card(roomPick).seen = false;
    ctx.zones.addToScene(roomPick);
    ctx.log("ally_sibling_swap", `your Older Sibling swaps ${sceneName} with ${roomName}.`);
    await ctx.settle();
    return true;
  },
};

const THERAPIST: PowerRule = {
  id: "therapist",
  name: "your Therapist",
  value: 4,
  text: "Swap values of 1 bright card and 1 dark card here (except Fear). Clears Repressed if below 8.",
  available(ctx) {
    const scene = ctx.zones.sceneCards();
    const hasBright = scene.some((card) => ctx.zones.alignmentOf(card.id) === "bright");
    const hasDark = scene.some(
      (card) => ctx.zones.alignmentOf(card.id) === "dark" && card.kind !== "fear",
    );
    if (!hasBright) return no("no bright card in the scene");
    if (!hasDark) return no("no dark card in the scene");
    return ok();
  },
  async resolve(ctx) {
    const brightIds = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright")
      .map((card) => card.id);
    const darkIds = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "dark" && card.kind !== "fear")
      .map((card) => card.id);
    const brightId = await ctx.pickOnBoard("Choose a bright card to swap values.", brightIds, true);
    if (!brightId) return false;
    const darkId = await ctx.pickOnBoard("Choose a dark card to swap values.", darkIds, true);
    if (!darkId) return false;
    const bright = ctx.zones.card(brightId);
    const dark = ctx.zones.card(darkId);
    const prevBrightV = bright.v;
    bright.v = dark.v;
    dark.v = prevBrightV;
    if (dark.altered.repressed && dark.v < 8) {
      dark.altered.repressed = false;
      ctx.log("ally_therapist_cure", `${dark.name} is no longer Repressed.`);
    }
    ctx.log("ally_therapist_swap", `your Therapist swaps the values of ${bright.name} (${bright.v}) and ${dark.name} (${dark.v}).`);
    await ctx.settle();
    return true;
  },
};

const TEACHER: PowerRule = {
  id: "teacher",
  name: "your Favorite Teacher",
  value: 3,
  text: "Reveal 1 vision, then refresh 1 used ability.",
  available(ctx) {
    const hasVision = ctx.zones.visionCount() > 0;
    const hasResting = ctx.actorIds().some((id) => ctx.actorRest(id) > 0);
    return hasVision || hasResting ? ok() : no("no visions or resting abilities");
  },
  async resolve(ctx) {
    if (ctx.zones.visionCount() > 0) {
      await ctx.drawVision();
    }
    await ctx.refresh("Your Favorite Teacher refreshes 1 ability. Choose which.");
    ctx.log("ally_teacher_light", "your Favorite Teacher sheds light on what comes next.");
    return true;
  },
};

const BLANKET: PowerRule = {
  id: "blanket",
  name: "your Weighted Blanket",
  value: 2,
  text: "Anchor 1 bright card in the scene this round so it cannot be drained, flipped, locked, banished, or pushed.",
  available(ctx) {
    return ctx.zones
      .sceneCards()
      .some((card) => ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored)
      ? ok()
      : no("no un-anchored bright card here");
  },
  async resolve(ctx) {
    const candidates = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored)
      .map((card) => card.id);
    const chosen = await ctx.pickOnBoard("Anchor which bright card this round?", candidates, true);
    if (!chosen) return false;
    const card = ctx.zones.card(chosen);
    card.altered.anchored = true;
    ctx.log("ally_blanket_anchor", `your Weighted Blanket anchors ${card.name} for this round.`);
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

export { EXPANSION_ALLY_IDS };

export const ALL_ALLY_IDS: readonly AllyId[] = [...POWER_IDS, ...EXPANSION_ALLY_IDS];

export const POWER_RULES: Record<AllyId, PowerRule> = {
  dad: DAD,
  mom: MOM,
  imag: IMAG,
  bff: BFF,
  mate: MATE,
  toy: TOY,
  angel: ANGEL,
  pet: PET,
  sibling: SIBLING,
  therapist: THERAPIST,
  teacher: TEACHER,
  blanket: BLANKET,
};
