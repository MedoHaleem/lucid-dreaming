import type { DreamContext } from "./contracts";
import {
  abilityActorId,
  embracedDarkValue,
  terrorCardId,
  type AbilityKey,
  type ChoiceOption,
  type Resolution,
} from "./types";

export interface AbilityCost {
  actionPoints: number;
  hospitalUses: number;
  restTurns: number;
}

export interface AbilityResolveOptions {
  excludeCardId?: string;
}

export interface AbilityRule {
  key: AbilityKey;
  name: string;
  upgradedName: string;
  text: string;
  upgradedText: string;
  cost(upgraded: boolean): AbilityCost;
  /** The ability's own requirement, after turn and location restrictions. */
  possible(ctx: DreamContext): boolean;
  whyNot(ctx: DreamContext): string;
  resolve(ctx: DreamContext, upgraded: boolean, options?: AbilityResolveOptions): Promise<Resolution>;
}

function standardCost(upgraded: boolean, key: AbilityKey): AbilityCost {
  return {
    actionPoints: key === "help" && upgraded ? 0 : 1,
    hospitalUses: 1,
    // Light Rest: utility actions ready next round; high-impact actions still skip a round.
    restTurns: key === "help" || key === "challenge" ? 1 : 2,
  };
}

const HELP: AbilityRule = {
  key: "help",
  name: "Ask for Help",
  upgradedName: "Open Heart",
  text: "Recruit an ally from the scene, or use its power once.",
  upgradedText: "Recruit an ally from the scene, or use its power once. Costs no action.",
  cost: (upgraded) => standardCost(upgraded, "help"),
  possible(ctx) {
    const intruderActive = ctx.zones.hasInScene(terrorCardId("intruder"));
    return ctx.zones
      .sceneCards()
      .some((card) => card.kind === "ally" && (!intruderActive || ctx.canUsePower(card.id)));
  },
  whyNot: (ctx) =>
    ctx.zones.hasInScene(terrorCardId("intruder")) &&
    ctx.zones.sceneCards().some((card) => card.kind === "ally")
      ? "recruiting blocked by Shadow Intruder and no usable ally power"
      : "no ally in the scene",
  async resolve(ctx, _upgraded, resolveOptions) {
    const excludeCardId = resolveOptions?.excludeCardId;
    const intruderActive = ctx.zones.hasInScene(terrorCardId("intruder"));
    const helperId = await ctx.pickOnBoard(
      "Whom do you ask for help?",
      ctx.zones
        .sceneCards()
        .filter(
          (card) =>
            card.kind === "ally" &&
            card.id !== excludeCardId &&
            (!intruderActive || ctx.canUsePower(card.id)),
        )
        .map((card) => card.id),
      true,
    );
    if (!helperId) return false;

    const helper = ctx.zones.card(helperId);
    await ctx.cue({ kind: "helpLink", sourceId: abilityActorId("help"), targetId: helperId });
    const full = ctx.zones.allySlots.length >= ctx.state.slots;
    const options: ChoiceOption[] = [];
    if (ctx.canUsePower(helper.id)) {
      options.push({ id: "use", label: `Use its power once. ${helper.name} stays in the scene` });
    }
    if (!intruderActive) {
      options.push({
        id: "recruit",
        label: full
          ? "Recruit it in place of an ally you have"
          : "Recruit it as a lasting ability (it stops counting for score)",
      });
    }
    if (options.length === 0) return false;

    const choice = await ctx.ask(helper.name, options, { cancelable: true, note: helper.text });
    if (!choice) return false;

    if (choice === "recruit") {
      let oldAllyId: string | null = null;
      if (full) {
        oldAllyId = await ctx.pickOnBoard(
          "Which ally moves to your memory (value 0)?",
          ctx.zones.allySlots.map((slot) => slot.cardId),
          true,
        );
        if (!oldAllyId) return false;
        ctx.log("ally_retreat_room", `${ctx.zones.card(oldAllyId).name} moves to your memory (value 0).`);
      }
      await ctx.cue({ kind: "recruitValFade", cardId: helperId });
      ctx.zones.recruitAllyFromScene(helperId, oldAllyId);
      ctx.log("ally_join", `${helper.name} joins you.`);
      await ctx.settle(500);
      return true;
    }

    return ctx.withIntro("ability_ask_help", `You ask ${helper.name} for help.`, () =>
      ctx.usePower(helperId),
    );
  },
};

const FIGHT: AbilityRule = {
  key: "fight",
  name: "Fight",
  upgradedName: "Stand Tall",
  text: "Push 1 card in the scene farthest from you.",
  upgradedText: "Push up to 2 cards in the scene farthest from you.",
  cost: (upgraded) => standardCost(upgraded, "fight"),
  possible(ctx) {
    return ctx.zones.sceneCards().some((card) => !card.altered.anchored);
  },
  whyNot: () => "no card in the scene",
  async resolve(ctx, upgraded) {
    const first = await ctx.pickOnBoard(
      "Push which card farthest from you?",
      ctx.zones
        .sceneCards()
        .filter((card) => !card.altered.anchored)
        .map((card) => card.id),
      true,
    );
    if (!first) return false;
    if (!ctx.fear.isFear(first)) await ctx.cue({ kind: "fightPush", cardId: first });
    await ctx.pushAway(first, { fromFightOrRun: true });

    if (upgraded) {
      const secondCandidates = ctx.zones
        .sceneCards()
        .filter((card) => !card.altered.anchored)
        .map((card) => card.id);
      if (secondCandidates.length > 0) {
        const second = await ctx.pickOnBoard(
          "Push a second card?",
          secondCandidates,
          true,
        );
        if (second) {
          if (!ctx.fear.isFear(second)) await ctx.cue({ kind: "fightPush", cardId: second });
          await ctx.pushAway(second, { fromFightOrRun: true });
        }
      }
    }
    return true;
  },
};

function canEmbraceCard(
  ctx: DreamContext,
  card: { id: string; kind: string; altered: { repressed: boolean } },
  upgraded: boolean,
): boolean {
  return (
    !ctx.fear.isFear(card.id) &&
    (card.kind !== "terror" || upgraded) &&
    (upgraded || !card.altered.repressed)
  );
}

const EMBRACE: AbilityRule = {
  key: "embrace",
  name: "Embrace",
  upgradedName: "Make Peace",
  text: "Save a card from the scene straight to your memory. A Dark Memory loses half its value (rounded down).",
  upgradedText:
    "Save a card from the scene straight to your memory. A dark card or Night Terror counts 0 and is pacified.",
  cost: (upgraded) => standardCost(upgraded, "embrace"),
  possible(ctx) {
    const upgraded = ctx.state.abilities.embrace.upgraded;
    return ctx.zones.sceneCards().some((card) => canEmbraceCard(ctx, card, upgraded));
  },
  whyNot: () => "no card to embrace",
  async resolve(ctx, upgraded) {
    const cardId = await ctx.pickOnBoard(
      "Embrace which card?",
      ctx.zones
        .sceneCards()
        .filter((card) => canEmbraceCard(ctx, card, upgraded))
        .map((card) => card.id),
      true,
    );
    if (!cardId) return false;

    const card = ctx.zones.card(cardId);
    if (upgraded && ctx.zones.alignmentOf(cardId) === "dark") {
      await ctx.cue({ kind: "makePeaceZero", cardId });
      card.v = 0;
      card.altered.pacified = true;
    } else if (!upgraded && card.kind === "dmem") {
      card.v = embracedDarkValue(card.v);
    }
    if (ctx.expansion) card.altered.embraced = true;
    await ctx.cue({ kind: "embraceGlow", cardId });
    ctx.zones.moveToMemory(cardId);
    ctx.log("ability_embrace", `You embrace ${card.name}.`);
    await ctx.settle();
    return true;
  },
};

const CHALLENGE: AbilityRule = {
  key: "challenge",
  name: "Challenge",
  upgradedName: "Lucid Sight",
  text: "Reveal 1 more vision. If it is bright, refresh a used ability.",
  upgradedText: "Look at the next 2 visions and reveal 1. If it is bright, refresh a used ability.",
  cost: (upgraded) => standardCost(upgraded, "challenge"),
  possible(ctx) {
    return ctx.zones.visionCount() > 0;
  },
  whyNot: () => "no visions left",
  async resolve(ctx, upgraded) {
    let cardId: string | null;
    if (upgraded && ctx.zones.visionCount() > 1) {
      const top = ctx.zones.visionIdsInOrder.slice(0, 2);
      // Lucid Sight shows both identities to the player and requires choosing one.
      ctx.zones.markVisionsKnown(top);
      const chosen = await ctx.pickFromFan("Lucid Sight: which vision do you reveal?", top, false, "reveal");
      if (!chosen) return false;
      cardId = ctx.takeVision(chosen);
    } else {
      cardId = ctx.takeVision();
    }
    if (!cardId) return false;

    ctx.state.challenged = true;
    ctx.log("ability_challenge", `You challenge the dream: ${ctx.zones.card(cardId).name}.`);
    await ctx.cue({ kind: "challengeReveal", cardId });
    await ctx.revealVision(cardId);
    if (ctx.zones.alignmentOf(cardId) === "bright") {
      await ctx.refresh("A bright vision. Refresh 1 ability.");
    }
    return true;
  },
};

const RUN: AbilityRule = {
  key: "run",
  name: "Run",
  upgradedName: "Slip Away",
  text: "2 random cards drift away. All else, with the location, goes to your memory.",
  upgradedText: "You choose the 2 cards that drift away. All else, with the location, goes to your memory.",
  cost: (upgraded) => standardCost(upgraded, "run"),
  possible: () => true,
  whyNot: () => "blocked by the Grave",
  async resolve(ctx, upgraded) {
    const sceneIds = ctx.zones
      .sceneCards()
      .filter((card) => !card.altered.anchored)
      .map((card) => card.id);
    const count = Math.min(2, sceneIds.length);
    let drift: string[] = [];

    if (upgraded) {
      for (let index = 0; index < count; index++) {
        const candidates = sceneIds.filter((id) => !drift.includes(id));
        const chosen = await ctx.pickOnBoard(
          `Choose card ${index + 1} of ${count} to leave behind`,
          candidates,
          true,
        );
        if (!chosen) return false;
        drift.push(chosen);
      }
    } else {
      drift = ctx.rng.shuffle([...sceneIds]).slice(0, count);
    }
    // Escaping The Marionette pushes away the highest bright card still here, so
    // the cards already chosen to drift leave first.
    if (ctx.fear.bossId === "marionette") {
      drift = [
        ...drift.filter((id) => !ctx.fear.isFear(id)),
        ...drift.filter((id) => ctx.fear.isFear(id)),
      ];
    }

    const clockInScene = ctx.fear.bossId === "clock" && ctx.fear.inScene();
    ctx.recordAbilityUsed("run");
    ctx.log("ability_run", "You run.");
    await ctx.cue({ kind: "runWind", cardIds: drift });
    for (const cardId of drift) await ctx.pushAway(cardId, { fromFightOrRun: true });
    if (clockInScene) {
      const remainingBright = ctx.zones
        .sceneCards()
        .filter((card) => ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored);
      if (remainingBright.length > 0) {
        const lost = ctx.rng.pick(remainingBright);
        const line = `The Clock banishes ${lost.name} as you flee.`;
        await ctx.spot(lost.id, line, "fear");
        await ctx.cue({ kind: "darkSinge", cardId: lost.id });
        await ctx.unspot();
        ctx.zones.moveToBanished(lost.id);
        ctx.log("clock_banish_flee", line);
      }
    }
    if (ctx.expansion) ctx.expansion.ranThisScene = true;
    await ctx.leaveLocation(true, "run");
    return "end";
  },
};

const COLLAPSE: AbilityRule = {
  key: "collapse",
  name: "Collapse",
  upgradedName: "Reshape",
  text: "Banish the location and 1 random card. The rest goes to your memory.",
  upgradedText:
    "Banish the location and 1 card you choose. The rest goes to your memory. Bypasses Post-Dark Collapse.",
  cost: (upgraded) => standardCost(upgraded, "collapse"),
  possible: () => true,
  whyNot: () => "blocked by the Grave",
  async resolve(ctx, upgraded) {
    // Reshape can still be cancelled at its pick, so it is journaled after that.
    if (!upgraded) {
      ctx.log("ability_collapse", "The scene collapses.");
      if (ctx.expansion?.hasPostDarkCollapse) await ctx.runHighestSurvivingEnemy();
    }

    const voidProtected = !upgraded && ctx.fear.bossId === "void";
    const candidates = ctx.zones
      .sceneCards()
      .filter((card) => !card.altered.anchored && !(voidProtected && ctx.fear.isFear(card.id)))
      .map((card) => card.id);
    let chosen: string | null = null;
    if (upgraded && candidates.length > 0) {
      chosen = await ctx.pickOnBoard("Banish which card with the location?", candidates, true);
      if (!chosen) return false;
    } else if (candidates.length > 0) {
      chosen = ctx.rng.pick(candidates);
    }
    if (upgraded) ctx.log("ability_collapse", "The scene collapses.");

    const crumbleIds: string[] = [];
    if (ctx.zones.activeLocationId) crumbleIds.push(ctx.zones.activeLocationId);
    if (chosen && !ctx.fear.isFear(chosen)) crumbleIds.push(chosen);
    if (crumbleIds.length > 0) {
      await ctx.cue({ kind: "collapseCrumble", cardIds: crumbleIds });
    }
    if (chosen) {
      const escaped = await ctx.banishFromScene(chosen);
      if (!escaped) {
        ctx.log("collapse_banish", `${ctx.zones.card(chosen).name} is banished.`);
        await ctx.settle();
      }
    }
    await ctx.leaveLocation(false, "collapse");
    return "end";
  },
};

export const ABILITY_KEYS: readonly AbilityKey[] = ["help", "fight", "embrace", "challenge", "run", "collapse"];

export const ABILITY_RULES: Record<AbilityKey, AbilityRule> = {
  help: HELP,
  fight: FIGHT,
  embrace: EMBRACE,
  challenge: CHALLENGE,
  run: RUN,
  collapse: COLLAPSE,
};
