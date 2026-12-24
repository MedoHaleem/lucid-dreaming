import { ABILITY_KEYS, ABILITY_RULES } from "./abilities";
import { KAMAL_ALLIES } from "./campaign/kamal";
import { MARIAM_ALLIES } from "./campaign/mariam";
import type { ActionDescriptor, DreamContext } from "./contracts";
import { ALL_EXPANSION_ALLY_IDS, EXPANSION_ALLY_IDS } from "./expansion";
import { locationRestriction } from "./locations";
import {
  abilityActorId,
  terrorCardId,
  type AbilityKey,
  type AllyId,
  type ChoiceOption,
  type Resolution,
} from "./types";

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
  if (ctx.zones.hasInScene(terrorCardId("scream"))) return [];
  const paralysisActive = ctx.zones.hasInScene(terrorCardId("paralysis"));
  const noConsecutiveRun = ctx.isConsecutiveRunBlocked();
  return ABILITY_KEYS.filter((key) => {
    if (key === "run" && (paralysisActive || noConsecutiveRun)) return false;
    if (key === "help") {
      if (locationRestriction(ctx, borrowedAction(key))) return false;
      const intruderActive = ctx.zones.hasInScene(terrorCardId("intruder"));
      return ctx.zones
        .sceneCards()
        .some(
          (card) =>
            card.kind === "ally" &&
            card.id !== selfCardId &&
            (!intruderActive || ctx.canUsePower(card.id)),
        );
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
    // Dad fans all five identities out, so his power is spent even if the order is kept.
    ctx.zones.markVisionsKnown(top);
    const ordered = await ctx.orderCards(
      "Your Dad: tap the cards in the order you want them. The first you tap comes first.",
      top,
    );
    if (!ordered) {
      ctx.log("ally_dad_order", "your Dad looks ahead with you and leaves things as they are.");
      await ctx.settle();
      return true;
    }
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
    if (ctx.zones.hasInScene(terrorCardId("scream"))) return no("blocked by Silent Scream");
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
    const res = await ABILITY_RULES[key].resolve(
      ctx,
      ctx.state.abilities[key].upgraded,
      key === "help" ? { excludeCardId: selfCardId } : undefined,
    );
    if (res) ctx.recordAbilityUsed(key);
    return res;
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
      "promote",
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
      "recover",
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
  text: "Reveal all face-down cards in the locked room. You may swap one unanchored, non-Fear scene card with one locked-room card. If you lock a dark card this way, its value becomes 0 and it is marked pacified.",
  available(ctx) {
    return ctx.zones.lockedRoomIdsInOrder.length > 0 ? ok() : no("the locked room is empty");
  },
  async resolve(ctx) {
    const roomCards = ctx.zones.lockedRoomCards();
    if (roomCards.length === 0) return false;
    for (const card of roomCards) card.seen = true;
    await ctx.showCards(
      "Your Older Sibling reveals the locked room.",
      roomCards.map((card) => card.id),
      { buttonLabel: "Continue" },
    );
    const candidates = ctx.zones
      .sceneCards()
      .filter((card) => card.kind !== "fear" && !card.altered.anchored)
      .map((card) => card.id);
    if (candidates.length === 0) {
      ctx.log("ally_sibling_swap", "your Older Sibling reveals the locked room.");
      return true;
    }
    const scenePick = await ctx.pickOnBoard(
      "Choose a card in the scene to place in the locked room.",
      candidates,
      true,
    );
    if (!scenePick) {
      ctx.log("ally_sibling_swap", "your Older Sibling reveals the locked room.");
      return true;
    }
    const roomPick = await ctx.pickFromFan(
      "Choose a card from the locked room to bring into the scene.",
      ctx.zones.lockedRoomIdsInOrder,
      true,
      "swapIn",
    );
    if (!roomPick) {
      ctx.log("ally_sibling_swap", "your Older Sibling reveals the locked room.");
      return true;
    }
    const sceneCard = ctx.zones.card(scenePick);
    const sceneName = sceneCard.name;
    const roomName = ctx.zones.card(roomPick).name;
    ctx.zones.lockInRoom(scenePick, true);
    if (ctx.zones.alignmentOf(scenePick) === "dark") {
      sceneCard.v = 0;
      sceneCard.altered.pacified = true;
    }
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
  text: "Choose one: (a) Swap the values of one bright and one non-Fear dark scene card (clearing Fragile on the bright card, and clearing Repressed if the dark card's new value is below 8); or (b) Give one bright scene card +3 value and clear Fragile.",
  available(ctx) {
    return ctx.zones.sceneCards().some((card) => ctx.zones.alignmentOf(card.id) === "bright")
      ? ok()
      : no("no bright card in the scene");
  },
  async resolve(ctx) {
    const scene = ctx.zones.sceneCards();
    const brightIds = scene
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright")
      .map((card) => card.id);
    const darkIds = scene
      .filter((card) => ctx.zones.alignmentOf(card.id) === "dark" && card.kind !== "fear")
      .map((card) => card.id);
    const options: ChoiceOption[] = [];
    if (darkIds.length > 0) {
      options.push({
        id: "swap",
        label: "Swap a bright and a dark card",
        detail: "Clears Fragile on the bright card; clears Repressed if the dark card drops below 8.",
      });
    }
    if (brightIds.length > 0) {
      options.push({
        id: "boost",
        label: "Give a bright card +3 value",
        detail: "Clears Fragile on that bright card.",
      });
    }
    if (options.length === 0) return false;
    const choice = await ctx.ask("Your Therapist: choose one", options, { cancelable: true });
    if (!choice) return false;
    if (choice === "swap") {
      const brightId = await ctx.pickOnBoard(
        "Choose a bright card to swap values.",
        brightIds,
        true,
      );
      if (!brightId) return false;
      const darkId = await ctx.pickOnBoard("Choose a dark card to swap values.", darkIds, true);
      if (!darkId) return false;
      const bright = ctx.zones.card(brightId);
      const dark = ctx.zones.card(darkId);
      const prevBrightV = bright.v;
      bright.v = dark.v;
      dark.v = prevBrightV;
      bright.altered.fragile = false;
      if (dark.altered.repressed && dark.v < 8) {
        dark.altered.repressed = false;
        ctx.log("ally_therapist_cure", `${dark.name} is no longer Repressed.`);
      }
      ctx.log(
        "ally_therapist_swap",
        `your Therapist swaps the values of ${bright.name} (${bright.v}) and ${dark.name} (${dark.v}).`,
      );
      await ctx.settle();
      return true;
    }
    const brightId = await ctx.pickOnBoard(
      "Choose a bright card to gain +3 value.",
      brightIds,
      true,
    );
    if (!brightId) return false;
    const card = ctx.zones.card(brightId);
    card.v += 3;
    card.altered.fragile = false;
    ctx.log("ally_therapist_cure", `your Therapist helps ${card.name} (value ${card.v}).`);
    await ctx.settle();
    return true;
  },
};

const TEACHER: PowerRule = {
  id: "teacher",
  name: "your Favorite Teacher",
  value: 3,
  text: "Refresh up to two other resting abilities or recruited allies. If Fear or a Night Terror is in the scene, gain +1 action this round.",
  available(ctx, selfCardId) {
    const threat =
      ctx.fear.inScene() || ctx.zones.sceneCards().some((card) => card.kind === "terror");
    return ctx.canRefreshAny(selfCardId) || threat
      ? ok()
      : no("no resting actors and no Fear or Night Terror here");
  },
  async resolve(ctx, selfCardId) {
    await ctx.refreshUpTo(2, "Your Favorite Teacher: refresh which resting actor?", {
      excludeCardId: selfCardId,
    });
    const threat =
      ctx.fear.inScene() || ctx.zones.sceneCards().some((card) => card.kind === "terror");
    if (threat) {
      ctx.grantRoundActionBonus(1);
      ctx.log(
        "ally_teacher_light",
        "your Favorite Teacher sheds light on what comes next. You gain +1 action this round.",
      );
    } else {
      ctx.log("ally_teacher_light", "your Favorite Teacher sheds light on what comes next.");
    }
    return true;
  },
};

const BLANKET: PowerRule = {
  id: "blanket",
  name: "your Weighted Blanket",
  value: 2,
  text: "Anchor up to two bright scene cards for the scene, and each gains +1 value. (Anchored cards cannot be drained, flipped, locked, banished, or pushed away, and cannot be selected for Run, Collapse, or Older Sibling's swap.)",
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
    const anchor = (cardId: string) => {
      const card = ctx.zones.card(cardId);
      card.altered.anchored = true;
      card.v += 1;
      ctx.log(
        "ally_blanket_anchor",
        `your Weighted Blanket anchors ${card.name} for the scene (+1 value).`,
      );
    };
    const first = await ctx.pickOnBoard(
      "Anchor which bright card for the scene? It gains +1 value.",
      candidates,
      true,
    );
    if (!first) return false;
    anchor(first);
    const remaining = candidates.filter((id) => id !== first);
    if (remaining.length > 0) {
      const second = await ctx.pickOnBoard(
        "Anchor a second bright card? (cancel to stop)",
        remaining,
        true,
      );
      if (second) anchor(second);
    }
    await ctx.settle();
    return true;
  },
};

const FUTURE: PowerRule = {
  id: "future",
  name: "your Future Self",
  value: 5,
  text: "Choose one non-Fear card in the scene: either push a dark card farthest from you and refresh one other resting ability or recruited ally, or move a bright card directly into your memory with +2 value (clearing Fragile).",
  available(ctx) {
    return ctx.zones
      .sceneCards()
      .some((card) => {
        if (card.kind === "fear" || card.altered.anchored) return false;
        const align = ctx.zones.alignmentOf(card.id);
        return align === "dark" || align === "bright";
      })
      ? ok()
      : no("no non-Fear card in the scene");
  },
  async resolve(ctx, selfCardId) {
    const candidates = ctx.zones
      .sceneCards()
      .filter((card) => {
        if (card.kind === "fear" || card.altered.anchored) return false;
        const align = ctx.zones.alignmentOf(card.id);
        return align === "dark" || align === "bright";
      })
      .map((card) => card.id);
    const chosen = await ctx.pickOnBoard(
      "your Future Self: choose a dark card to push away or a bright card to save with +2.",
      candidates,
      true,
    );
    if (!chosen) return false;
    const card = ctx.zones.card(chosen);
    if (ctx.zones.alignmentOf(chosen) === "dark") {
      await ctx.cue({ kind: "fightPush", cardId: chosen });
      await ctx.pushAway(chosen);
      await ctx.refreshUpTo(1, "your Future Self: refresh 1 other resting ability or recruited ally?", {
        excludeCardId: selfCardId,
      });
      return true;
    }
    card.v += 2;
    card.altered.fragile = false;
    await ctx.cue({ kind: "embraceGlow", cardId: chosen });
    ctx.zones.moveToMemory(chosen);
    ctx.log("ally_future_save", `your Future Self carries ${card.name} into your memory (+2, value ${card.v}).`);
    await ctx.settle();
    return true;
  },
};

const COMPANION: PowerRule = {
  id: "companion",
  name: "your Travel Companion",
  value: 4,
  text: "If the active location is dark, turn it uncertain and ignore its location text this round; if it is uncertain, turn it bright (value 4) and ignore its location text this round. If it is already bright, give one bright card in the scene +2 value and refresh one other resting ability or recruited ally.",
  available(ctx, selfCardId) {
    const location = ctx.zones.activeLocation();
    if (!location) return no("no active location");
    if (location.tone !== "b") return ok();
    const hasBright = ctx.zones
      .sceneCards()
      .some((card) => ctx.zones.alignmentOf(card.id) === "bright");
    return hasBright || ctx.canRefreshAny(selfCardId)
      ? ok()
      : no("no bright card here or resting actor to refresh");
  },
  async resolve(ctx, selfCardId) {
    const location = ctx.zones.activeLocation();
    if (!location) return false;
    if (location.tone === "d") {
      location.tone = "?";
      ctx.blankLocationTextForRound();
      await ctx.cue({ kind: "toneShift", sourceId: location.id, meta: { tone: "?" } });
      ctx.log("ally_companion_shift", `your Travel Companion turns ${location.name} uncertain and hushes its rules this round.`);
      await ctx.settle();
      return true;
    }
    if (location.tone === "?") {
      location.tone = "b";
      location.v = 4;
      ctx.blankLocationTextForRound();
      await ctx.cue({ kind: "toneShift", sourceId: location.id, meta: { tone: "b" } });
      ctx.log("ally_companion_shift", `your Travel Companion turns ${location.name} bright (value 4) and hushes its rules this round.`);
      await ctx.settle();
      return true;
    }
    let didSomething = false;
    const brightIds = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright")
      .map((card) => card.id);
    if (brightIds.length > 0) {
      const targetId = await ctx.pickOnBoard(
        "your Travel Companion: choose a bright card to gain +2 value.",
        brightIds,
        true,
      );
      if (targetId) {
        const card = ctx.zones.card(targetId);
        card.v += 2;
        didSomething = true;
        ctx.log("ally_companion_lift", `your Travel Companion lifts ${card.name} to value ${card.v}.`);
      }
    }
    if (ctx.canRefreshAny(selfCardId)) {
      const refreshed = await ctx.refreshUpTo(1, "your Travel Companion: refresh 1 other resting ability or recruited ally?", {
        excludeCardId: selfCardId,
      });
      if (refreshed > 0) didSomething = true;
    }
    if (!didSomething) return false;
    await ctx.settle();
    return true;
  },
};

const INNERCHILD: PowerRule = {
  id: "innerchild",
  name: "your Inner Child",
  value: 3,
  text: "Choose one: if YOUR WORST FEAR is in the scene, it escapes (granting an upgrade as normal); otherwise, pacify one non-Fear dark card in the scene to value 0 (clearing Repressed) and give one bright card in the scene +2 value.",
  available(ctx) {
    if (ctx.fear.inScene()) return ok();
    const scene = ctx.zones.sceneCards();
    const hasDark = scene.some(
      (card) => ctx.zones.alignmentOf(card.id) === "dark" && card.kind !== "fear",
    );
    const hasBright = scene.some((card) => ctx.zones.alignmentOf(card.id) === "bright");
    return hasDark || hasBright ? ok() : no("no Fear, dark card, or bright card in the scene");
  },
  async resolve(ctx) {
    if (ctx.fear.inScene()) {
      await ctx.fear.escape(ctx, ctx.fear.cardId);
      return true;
    }
    let didSomething = false;
    const darkIds = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "dark" && card.kind !== "fear")
      .map((card) => card.id);
    if (darkIds.length > 0) {
      const chosenDark = await ctx.pickOnBoard(
        "your Inner Child: choose a dark card to pacify to 0 (clearing Repressed).",
        darkIds,
        true,
      );
      if (chosenDark) {
        const card = ctx.zones.card(chosenDark);
        const from = card.v;
        card.v = 0;
        card.altered.pacified = true;
        card.altered.repressed = false;
        didSomething = true;
        await ctx.cue({ kind: "toyZero", items: [{ cardId: chosenDark, from }] });
        ctx.log("ally_innerchild_pacify", `your Inner Child pacifies ${card.name} to value 0.`);
      }
    }
    const brightIds = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright")
      .map((card) => card.id);
    if (brightIds.length > 0) {
      const chosenBright = await ctx.pickOnBoard(
        "your Inner Child: choose a bright card to gain +2 value.",
        brightIds,
        true,
      );
      if (chosenBright) {
        const card = ctx.zones.card(chosenBright);
        card.v += 2;
        didSomething = true;
        ctx.log("ally_innerchild_brighten", `your Inner Child brightens ${card.name} to value ${card.v}.`);
      }
    }
    if (!didSomething) return false;
    await ctx.settle();
    return true;
  },
};

const NIGHTLIGHT: PowerRule = {
  id: "nightlight",
  name: "your Nightlight",
  value: 2,
  text: "Look at the top 3 visions: you may banish up to one non-Fear dark card among them, then return the rest in any order. This round, enemies and Night Terrors cannot push allies out of the scene.",
  available() {
    return ok();
  },
  async resolve(ctx) {
    ctx.blockAllyPushesForRound();
    const top = ctx.zones.visionIdsInOrder.slice(0, 3);
    if (top.length > 0) {
      ctx.zones.markVisionsKnown(top);
      const darkTop = top.filter(
        (id) =>
          ctx.zones.card(id).kind !== "fear" && ctx.zones.alignmentOf(id) === "dark",
      );
      let remaining = [...top];
      if (darkTop.length > 0) {
        const banishId = await ctx.pickFromFan(
          "your Nightlight: banish up to 1 dark card from the top 3 visions (cancel to keep all).",
          darkTop,
          true,
          "banish",
        );
        if (banishId) {
          const banishedName = ctx.zones.card(banishId).name;
          ctx.zones.banishVision(banishId);
          ctx.checkFinalScene();
          ctx.log("ally_nightlight_banish", `your Nightlight banishes ${banishedName} from the upcoming visions.`);
          remaining = remaining.filter((id) => id !== banishId);
        }
      }
      if (remaining.length > 1) {
        const ordered = await ctx.orderCards(
          "your Nightlight: put the remaining visions back on top in any order.",
          remaining,
        );
        if (ordered) ctx.zones.reorderTopVisions(ordered);
      }
    }
    ctx.log("ally_nightlight_steady", "your Nightlight keeps allies steady against pushes this round.");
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

export { ALL_EXPANSION_ALLY_IDS, EXPANSION_ALLY_IDS };

export const ALL_ALLY_IDS: readonly AllyId[] = [...POWER_IDS, ...ALL_EXPANSION_ALLY_IDS];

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
  future: FUTURE,
  companion: COMPANION,
  innerchild: INNERCHILD,
  nightlight: NIGHTLIGHT,
  ...MARIAM_ALLIES,
  ...KAMAL_ALLIES,
};
