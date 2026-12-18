import type { ActionDescriptor, DreamContext } from "./contracts";
import type { Card, LocationId, Tone } from "./types";

export interface LocationRule {
  id: LocationId;
  name: string;
  tone: Tone;
  draw: number;
  value: number;
  text: string;
  /** Show the location's rule as the arrival caption. */
  announce?: boolean;
  enter?(ctx: DreamContext, location: Card): Promise<void>;
  /** A reason this place blocks an action, before the ability's own requirement is checked. */
  restrict?(ctx: DreamContext, action: ActionDescriptor): string | null;
  /** A location-owned step after dark cards and enemy pushes, before the scene is cleaned up. */
  afterDark?(ctx: DreamContext, location: Card): Promise<void>;
  /** Heaven: neither dark cards nor enemy pushes act this turn. */
  blocksDarkTurn?: boolean;
}

export const LOCATION_IDS: readonly LocationId[] = [
  "home",
  "school",
  "store",
  "tree",
  "hang",
  "dream",
  "hell",
  "heaven",
  "dorm",
  "prison",
  "hospital",
  "grave",
  "happy",
  "work",
  "nursing",
];

const HOME_NAMES = new Set(["your Mom", "your Dad", "your Favorite Toy", "Building A Fort"]);

const HOME: LocationRule = {
  id: "home",
  name: "your Childhood Home",
  tone: "b",
  draw: 5,
  value: 4,
  announce: true,
  text: "With Mom, Dad, Favorite Toy or Fort here, all dark cards drift away.",
  async enter(ctx, location) {
    const scene = ctx.zones.sceneCards();
    if (!scene.some((card) => HOME_NAMES.has(card.name))) return;

    const darkCards = scene.filter((item) => ctx.zones.alignmentOf(item.id) !== "bright");
    if (darkCards.length > 0) {
      // Emitted before the removal loop so the scene cards still have rects.
      await ctx.cue({
        kind: "hearthSweep",
        sourceId: location.id,
        targetIds: darkCards.map((card) => card.id),
        zoneFrom: "scene",
        zoneTo: "visions",
      });
    }
    for (const card of darkCards) {
      ctx.zones.returnToVisions(card.id, { shuffle: true, fresh: true });
      ctx.log(`Home sends away ${card.name}.`);
      await ctx.settle();
    }
    if (darkCards.length > 0) await ctx.cue({ kind: "deckShuffle" });
  },
};

const SCHOOL: LocationRule = {
  id: "school",
  name: "your School Playground",
  tone: "d",
  draw: 5,
  value: 4,
  text: "You must Challenge before any other action, if Challenge is ready.",
  restrict(ctx, action) {
    if (action.borrowed) return null;
    if (action.kind === "ability" && action.key === "challenge") return null;
    const challengeReady =
      !ctx.state.challenged &&
      ctx.state.abilities.challenge.rest === 0 &&
      ctx.zones.visionCount() > 0;
    return challengeReady ? "Challenge first" : null;
  },
};

const STORE: LocationRule = {
  id: "store",
  name: "your Favorite Toy store",
  tone: "b",
  draw: 3,
  value: 4,
  text: "The highest bright card stays for the next round.",
  async afterDark(ctx, location) {
    if (ctx.zones.finalScene || (location.rounds ?? 0) >= 2 || ctx.fear.inScene()) return;
    const held = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright")
      .sort((left, right) => right.v - left.v)[0];
    if (!held) return;
    ctx.zones.holdForNextRound(held.id);
    ctx.log(`${held.name} stays in the toy store.`);
    await ctx.settle();
  },
};

const TREE: LocationRule = {
  id: "tree",
  name: "your Tree house",
  tone: "b",
  draw: 3,
  value: 4,
  announce: true,
  text: "your Favorite Toy comes out of the visions into the scene.",
  async enter(ctx) {
    const toyId = ctx.zones.visionIdsInOrder.find(
      (id) => ctx.zones.card(id).contentId === "toy",
    );
    if (!toyId) return;

    ctx.takeVision(toyId);
    ctx.checkFinalScene();
    ctx.zones.addToScene(toyId);
    ctx.zones.shuffleVisions();
    ctx.log("your Favorite Toy is waiting in the tree house.");
    await ctx.cue({ kind: "deckShuffle" });
    await ctx.settle();
  },
};

const HANG: LocationRule = {
  id: "hang",
  name: "your Favorite Hangout spot",
  tone: "b",
  draw: 4,
  value: 4,
  announce: true,
  text: "Refresh 1 used ability.",
  async enter(ctx) {
    await ctx.refresh("The hangout spot refreshes 1 ability. Choose which.");
  },
};

const DREAM: LocationRule = {
  id: "dream",
  name: "your Dream House",
  tone: "b",
  draw: 4,
  value: 4,
  announce: true,
  text: "Peek at one hidden card in the locked room.",
  async enter(ctx) {
    const unseen = ctx.zones.lockedRoomCards().filter((card) => !card.seen);
    if (unseen.length === 0) return;
    const glimpse = ctx.rng.pick(unseen);
    glimpse.seen = true;
    await ctx.settle(300);
    await ctx.showCards("A glimpse of the locked room. It stays face up.", [glimpse.id], {
      buttonLabel: "Continue",
    });
  },
};

const HELL: LocationRule = {
  id: "hell",
  name: "Hell",
  tone: "d",
  draw: 3,
  value: 4,
  announce: true,
  text: "Reveals until most cards are dark (3 to 7 cards).",
  async enter(ctx) {
    let step = 0;
    while (ctx.zones.sceneIdsInOrder.length < 7 && ctx.zones.visionCount() > 0) {
      const scene = ctx.zones.sceneCards();
      const darkCount = scene.filter((card) => ctx.zones.alignmentOf(card.id) !== "bright").length;
      if (darkCount * 2 > scene.length) break;
      const drawn = await ctx.drawVision();
      if (!drawn) break;
      if (!ctx.zones.hasInScene(drawn)) continue;
      step += 1;
      await ctx.cue({
        kind: "hellEscalationFlip",
        targetIds: [drawn],
        meta: { step },
      });
    }
  },
};

const HEAVEN: LocationRule = {
  id: "heaven",
  name: "Heaven",
  tone: "b",
  draw: 3,
  value: 4,
  text: "Dark cards have no effect.",
  blocksDarkTurn: true,
};

const DORM: LocationRule = {
  id: "dorm",
  name: "your Dormitory",
  tone: "?",
  draw: 5,
  value: 4,
  announce: true,
  text: "Bright or dark, whichever most of its cards are.",
  async enter(ctx, location) {
    const scene = ctx.zones.sceneCards();
    const dark = scene.filter((card) => ctx.zones.alignmentOf(card.id) !== "bright").length;
    const bright = scene.length - dark;
    const tone: Tone = bright > dark ? "b" : dark > bright ? "d" : "?";
    location.tone = tone;
    await ctx.cue({ kind: "toneShift", sourceId: location.id, meta: { tone } });
    ctx.log(`The dormitory feels ${tone === "b" ? "bright" : tone === "d" ? "dark" : "uncertain"}.`);
  },
};

const PRISON: LocationRule = {
  id: "prison",
  name: "your Prison",
  tone: "d",
  draw: 4,
  value: 4,
  text: "Allies in the scene cannot be asked for help.",
  restrict(_ctx, action) {
    if (action.kind === "ability" && action.key === "help") return "blocked by the Prison";
    return null;
  },
};

const HOSPITAL: LocationRule = {
  id: "hospital",
  name: "your Hospital Room",
  tone: "d",
  draw: 3,
  value: 4,
  text: "Only 1 ability this turn.",
  restrict(ctx, action) {
    if (action.borrowed) return null;
    return ctx.state.uses >= 1 ? "only 1 ability in the Hospital Room" : null;
  },
};

const GRAVE: LocationRule = {
  id: "grave",
  name: "your Grave",
  tone: "d",
  draw: 3,
  value: 4,
  text: "Run and Collapse are blocked.",
  restrict(_ctx, action) {
    if (action.kind === "ability" && (action.key === "run" || action.key === "collapse")) {
      return "blocked by the Grave";
    }
    return null;
  },
};

const HAPPY: LocationRule = {
  id: "happy",
  name: "your Happy Place",
  tone: "b",
  draw: 3,
  value: 4,
  announce: true,
  text: "If a bright memory is here, a dark memory is banished.",
  async enter(ctx, location) {
    const scene = ctx.zones.sceneCards();
    if (!scene.some((card) => card.kind === "bmem")) return;
    const darkMemories = scene.filter((card) => card.kind === "dmem");
    if (darkMemories.length === 0) return;
    const banished = ctx.rng.pick(darkMemories);
    await ctx.cue({
      kind: "sunbeamDissolve",
      sourceId: location.id,
      targetIds: [banished.id],
    });
    ctx.zones.moveToBanished(banished.id);
    ctx.log(`The happy place banishes ${banished.name}.`);
    await ctx.settle();
  },
};

const WORK: LocationRule = {
  id: "work",
  name: "your Work Place",
  tone: "d",
  draw: 5,
  value: 4,
  announce: true,
  text: "One random ability is marked used.",
  async enter(ctx, location) {
    const ready = ctx.actorIds().filter((id) => ctx.actorRest(id) === 0);
    if (ready.length === 0) return;
    const drained = ctx.rng.pick(ready);
    ctx.setActorRest(drained, 1);
    await ctx.cue({ kind: "workDrain", sourceId: location.id, targetIds: [drained] });
    ctx.log(`Work drains ${ctx.actorName(drained)}.`);
    await ctx.settle();
  },
};

const NURSING: LocationRule = {
  id: "nursing",
  name: "your Nursing Home",
  tone: "d",
  draw: 4,
  value: 4,
  announce: true,
  text: "1 card is randomly banished.",
  async enter(ctx, location) {
    const candidates = ctx.zones.sceneCards().filter((card) => !ctx.fear.isFear(card.id));
    if (candidates.length === 0) return;
    const banished = ctx.rng.pick(candidates);
    await ctx.cue({
      kind: "memoryFade",
      sourceId: location.id,
      targetIds: [banished.id],
    });
    ctx.zones.moveToBanished(banished.id);
    ctx.log(`${banished.name} is banished at the nursing home.`);
    await ctx.settle();
  },
};

export const LOCATION_RULES: Record<LocationId, LocationRule> = {
  home: HOME,
  school: SCHOOL,
  store: STORE,
  tree: TREE,
  hang: HANG,
  dream: DREAM,
  hell: HELL,
  heaven: HEAVEN,
  dorm: DORM,
  prison: PRISON,
  hospital: HOSPITAL,
  grave: GRAVE,
  happy: HAPPY,
  work: WORK,
  nursing: NURSING,
};

export function currentLocationRule(ctx: DreamContext): LocationRule | null {
  const location = ctx.zones.activeLocation();
  if (!location) return null;
  return LOCATION_RULES[location.contentId as LocationId] ?? null;
}

export function locationRestriction(
  ctx: DreamContext,
  action: ActionDescriptor,
): string | null {
  return currentLocationRule(ctx)?.restrict?.(ctx, action) ?? null;
}
