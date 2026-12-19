import type { ActionDescriptor, DreamContext } from "./contracts";
import { EXPANSION_LOCATION_IDS } from "./expansion";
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
  /** Extra reveal loop resolved after normal draws, before Dark-Place Fatigue / enter. */
  extraReveal?(ctx: DreamContext, location: Card): Promise<void>;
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

const HOME_NAMES = new Set([
  "your Mom",
  "your Dad",
  "your Favorite Toy",
  "Building A Fort",
  "your Weighted Blanket",
  "Stargazing On A Clear Night",
]);

const HOME: LocationRule = {
  id: "home",
  name: "your Childhood Home",
  tone: "b",
  draw: 5,
  value: 4,
  announce: true,
  text: "With Mom, Dad, Favorite Toy, Fort, Weighted Blanket or Stargazing here, all dark cards drift away.",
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
      ctx.log("loc_home_sweep", `Home sends away ${card.name}.`);
      await ctx.settle();
    }
    if (darkCards.length > 0 && !ctx.zones.shufflingBlocked) {
      await ctx.cue({ kind: "deckShuffle" });
    }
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
    ctx.log("loc_store_hold", `${held.name} stays in the toy store.`);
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
  text: "Search the visions for Favorite Toy, or any value-2 ally if Favorite Toy is not in the visions. Put it into the scene and shuffle the visions.",
  async enter(ctx) {
    const toyId = ctx.zones.visionIdsInOrder.find(
      (id) => ctx.zones.card(id).contentId === "toy",
    );
    const targetId =
      toyId ??
      ctx.zones.visionIdsInOrder.find((id) => {
        const card = ctx.zones.card(id);
        return card.kind === "ally" && card.orig.v === 2;
      });
    if (!targetId) return;
    const target = ctx.zones.card(targetId);
    const isToy = target.contentId === "toy";
    ctx.takeVision(targetId);
    ctx.checkFinalScene();
    ctx.zones.addToScene(targetId);
    ctx.zones.shuffleVisions();
    if (isToy) {
      ctx.log("loc_tree_toy", "your Favorite Toy is waiting in the tree house.");
    } else {
      ctx.log("loc_tree_toy", `${target.name} is waiting in the tree house.`);
    }
    if (!ctx.zones.shufflingBlocked) await ctx.cue({ kind: "deckShuffle" });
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
  async extraReveal(ctx) {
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
    ctx.log(
      tone === "b" ? "loc_dorm_bright" : tone === "d" ? "loc_dorm_dark" : "loc_dorm_uncertain",
      `The dormitory feels ${tone === "b" ? "bright" : tone === "d" ? "dark" : "uncertain"}.`,
    );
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
    ctx.log("loc_happy_banish", `The happy place banishes ${banished.name}.`);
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
    ctx.log("loc_work_drain", `Work drains ${ctx.actorName(drained)}.`);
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
    const candidates = ctx.zones
      .sceneCards()
      .filter((card) => !ctx.fear.isFear(card.id) && !card.altered.anchored);
    if (candidates.length === 0) return;
    const banished = ctx.rng.pick(candidates);
    await ctx.cue({
      kind: "memoryFade",
      sourceId: location.id,
      targetIds: [banished.id],
    });
    ctx.zones.moveToBanished(banished.id);
    ctx.log("loc_nursing_banish", `${banished.name} is banished at the nursing home.`);
    await ctx.settle();
  },
};

const COURT: LocationRule = {
  id: "court",
  name: "the Courtroom",
  tone: "d",
  draw: 4,
  value: 4,
  text: "Embrace and Ask for Help are blocked. Borrowed abilities cannot perform Embrace or Ask for Help. (Recruited allies may still use their powers.)",
  restrict(_ctx, action) {
    if (action.kind === "ability" && (action.key === "embrace" || action.key === "help")) {
      return "blocked by the Courtroom";
    }
    return null;
  },
};

const SUBWAY: LocationRule = {
  id: "subway",
  name: "the Empty Subway",
  tone: "d",
  draw: 5,
  value: 4,
  announce: true,
  text: "After dark cards act, if dark scene cards equal or outnumber bright scene cards, the lowest unanchored bright memory worth 5 or less turns into a dark memory.",
  async afterDark(ctx) {
    const scene = ctx.zones.sceneCards();
    const darkCount = scene.filter((card) => ctx.zones.alignmentOf(card.id) !== "bright").length;
    const brightCount = scene.length - darkCount;
    if (darkCount < brightCount) return;
    const target = scene
      .filter((card) => card.kind === "bmem" && !card.altered.anchored && card.v <= 5)
      .sort((a, b) => a.v - b.v)[0];
    if (!target) return;
    target.kind = "dmem";
    target.text = "Turned hollow in the Empty Subway.";
    target.altered.fragile = false;
    target.altered.transmuted = false;
    await ctx.cue({ kind: "darkSinge", cardId: target.id });
    ctx.log("loc_subway_corrupt", `the Empty Subway turns ${target.name} into a dark memory.`);
    await ctx.settle(500);
  },
};

const ATTIC: LocationRule = {
  id: "attic",
  name: "the Locked Attic",
  tone: "d",
  draw: 3,
  value: 4,
  announce: true,
  text: "Collapse is blocked. On arrival, one random locked-room card escapes face-up into the scene (resolving reveal effects).",
  restrict(_ctx, action) {
    if (action.kind === "ability" && action.key === "collapse") return "blocked by the Locked Attic";
    return null;
  },
  async enter(ctx) {
    const roomIds = ctx.zones.lockedRoomIdsInOrder;
    if (roomIds.length === 0) return;
    const escapedId = ctx.rng.pick(roomIds);
    const escaped = ctx.zones.card(escapedId);
    escaped.seen = true;
    await ctx.revealVision(escapedId);
    if (ctx.zones.hasInScene(escapedId)) {
      ctx.log("loc_attic_escape", `${escaped.name} escapes from the locked room into the attic.`);
    }
    await ctx.settle(500);
  },
};

const LIBRARY: LocationRule = {
  id: "library",
  name: "the Infinite Library",
  tone: "b",
  draw: 5,
  value: 4,
  announce: true,
  text: "On arrival, reveal the top three and bottom two visions face-up in place as Lucid Bookmarks. Shuffling is blocked while at this location.",
  async enter(ctx) {
    const ids = ctx.zones.visionIdsInOrder;
    const top = ids.slice(0, 3);
    const bottom = ids.length > 3 ? ids.slice(-2) : [];
    const revealed = [...new Set([...top, ...bottom])];
    ctx.zones.markVisionsKnown(revealed);
    ctx.zones.shufflingBlocked = true;
    ctx.log("loc_library_reveal", "the Infinite Library reveals your nearest and farthest visions. Shuffling is blocked while at this location.");
    await ctx.settle(400);
  },
};

const CAMPFIRE: LocationRule = {
  id: "campfire",
  name: "the Campfire",
  tone: "b",
  draw: 4,
  value: 4,
  announce: true,
  text: "On arrival, you may banish one bright memory from the scene to refresh up to two resting abilities or recruited allies.",
  async enter(ctx) {
    const bmems = ctx.zones
      .sceneCards()
      .filter((card) => card.kind === "bmem" && !card.altered.anchored)
      .map((card) => card.id);
    if (bmems.length === 0) return;
    const chosen = await ctx.pickOnBoard(
      "the Campfire: banish 1 bright memory to refresh up to 2 resting abilities or recruited allies?",
      bmems,
      true,
    );
    if (!chosen) return;
    const name = ctx.zones.card(chosen).name;
    await ctx.cue({ kind: "sunbeamDissolve", sourceId: ctx.zones.activeLocationId ?? chosen, targetIds: [chosen] });
    ctx.zones.moveToBanished(chosen);
    ctx.log("loc_campfire_consume", `the Campfire consumes ${name}.`);
    await ctx.refreshUpTo(2, "the Campfire refreshes which resting ability or recruited ally?");
    await ctx.settle(400);
  },
};

const ROOFTOP: LocationRule = {
  id: "rooftop",
  name: "the Quiet Rooftop",
  tone: "b",
  draw: 3,
  value: 4,
  text: "After dark cards act, if no enemies remain in the scene, choose one bright memory in the scene to gain +3 value.",
  async afterDark(ctx) {
    const scene = ctx.zones.sceneCards();
    if (scene.some((card) => card.kind === "enemy")) return;
    const bmems = scene.filter((card) => card.kind === "bmem").map((card) => card.id);
    if (bmems.length === 0) return;
    const chosen = await ctx.pickOnBoard(
      "the Quiet Rooftop: choose 1 bright memory to gain +3.",
      bmems,
      false,
    );
    if (!chosen) return;
    const card = ctx.zones.card(chosen);
    card.v += 3;
    ctx.log("loc_rooftop_lift", `the Quiet Rooftop lifts ${card.name} to value ${card.v}.`);
    await ctx.settle(400);
  },
};

const MIRROR: LocationRule = {
  id: "mirror",
  name: "the Mirror Hall",
  tone: "?",
  draw: 4,
  value: 4,
  text: "After dark cards act, becomes bright or dark to match the single highest-value scene card. A tie for highest (or empty scene) leaves it uncertain.",
  async afterDark(ctx, location) {
    const scene = ctx.zones.sceneCards();
    let tone: Tone = "?";
    if (scene.length > 0) {
      const sorted = [...scene].sort((a, b) => b.v - a.v);
      const best = sorted[0]!;
      const second = sorted[1];
      if (!second || best.v > second.v) {
        tone = ctx.zones.alignmentOf(best.id) === "bright" ? "b" : "d";
      }
    }
    location.tone = tone;
    await ctx.cue({ kind: "toneShift", sourceId: location.id, meta: { tone } });
    ctx.log(
      tone === "b" ? "loc_mirror_bright" : tone === "d" ? "loc_mirror_dark" : "loc_mirror_uncertain",
      `the Mirror Hall reflects ${tone === "b" ? "bright" : tone === "d" ? "dark" : "uncertainty"}.`,
    );
  },
};

export { EXPANSION_LOCATION_IDS };

export const ALL_LOCATION_IDS: readonly LocationId[] = [...LOCATION_IDS, ...EXPANSION_LOCATION_IDS];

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
  court: COURT,
  subway: SUBWAY,
  attic: ATTIC,
  library: LIBRARY,
  campfire: CAMPFIRE,
  rooftop: ROOFTOP,
  mirror: MIRROR,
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
