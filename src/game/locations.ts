import { KAMAL_LOCATIONS } from "./campaign/kamal";
import { MARIAM_LOCATIONS } from "./campaign/mariam";
import type { ActionDescriptor, DreamContext } from "./contracts";
import { ALL_EXPANSION_LOCATION_IDS, EXPANSION_LOCATION_IDS } from "./expansion";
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
  /** What the end-turn preview says about `afterDark`. The Toy Store pins its card instead. */
  afterDarkText?: string;
  /** A location-owned step when the dreamer leaves this place via Run. */
  onLeaveByRun?(ctx: DreamContext, location: Card): Promise<void>;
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
  "your Nightlight",
  "Sunday Morning Pancakes",
]);

const HOME: LocationRule = {
  id: "home",
  name: "your Childhood Home",
  tone: "b",
  draw: 5,
  value: 4,
  announce: true,
  text: "With Mom, Dad, Favorite Toy, Fort, Weighted Blanket, Stargazing, Nightlight or Sunday Morning Pancakes here, all dark cards drift away.",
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
    // "Drift away" sends a card farthest from you; only the fear is shuffled back in.
    for (const card of darkCards) {
      ctx.zones.returnToVisions(card.id, { shuffle: card.kind === "fear", fresh: true });
      ctx.log("loc_home_sweep", `Home sends away ${card.name}.`);
      await ctx.settle();
    }
    if (darkCards.some((card) => card.kind === "fear") && !ctx.zones.shufflingBlocked) {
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
  text: "Dark cards do not act when the scene ends.",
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
  afterDarkText: "may turn a weak bright memory dark",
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
    if (!ctx.canRefreshAny()) return;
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
  afterDarkText: "may strengthen a bright memory",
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
  afterDarkText: "sides with the strongest card",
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

function resolveCrossroadsTransition(
  ctx: DreamContext,
  location: Card,
): Promise<void> {
  if (location.contentId !== "crossroads" || ctx.isLocationTextBlanked()) {
    return Promise.resolve();
  }
  const used = ctx.state.abilitiesUsedThisRound;
  const soft = used.includes("embrace") || used.includes("help");
  const hard = used.includes("fight") || used.includes("run");
  const tone: Tone = soft && !hard ? "b" : hard && !soft ? "d" : "?";
  location.tone = tone;
  ctx.log(
    tone === "b" ? "loc_crossroads_bright" : tone === "d" ? "loc_crossroads_dark" : "loc_crossroads_uncertain",
    `the Hypnagogic Crossroads turns ${tone === "b" ? "bright" : tone === "d" ? "dark" : "uncertain"}.`,
  );
  return ctx.cue({ kind: "toneShift", sourceId: location.id, meta: { tone } });
}

const OBSERVATORY: LocationRule = {
  id: "observatory",
  name: "the Starlit Observatory",
  tone: "b",
  draw: 5,
  value: 4,
  announce: true,
  text: "Arrival: Look at the top 3 visions: you may push up to one dark card among them farthest from you, then return the rest to the top in any order (you may place Lucid Bookmarks).",
  async enter(ctx) {
    const top = ctx.zones.visionIdsInOrder.slice(0, 3);
    if (top.length === 0) return;
    ctx.zones.markVisionsKnown(top);
    const darkTop = top.filter(
      (id) => ctx.zones.card(id).kind !== "fear" && ctx.zones.alignmentOf(id) === "dark",
    );
    let remaining = [...top];
    if (darkTop.length > 0) {
      const pushId = await ctx.pickFromFan(
        "the Starlit Observatory: push up to 1 dark card farthest away (cancel to keep all).",
        darkTop,
        true,
        "push",
      );
      if (pushId) {
        ctx.zones.moveVisionToBottom(pushId);
        ctx.log("loc_observatory_push", `the Starlit Observatory sends ${ctx.zones.card(pushId).name} farthest away.`);
        remaining = remaining.filter((id) => id !== pushId);
      }
    }
    if (remaining.length > 1) {
      const ordered = await ctx.orderCards(
        "the Starlit Observatory: return the remaining visions to the top in any order.",
        remaining,
      );
      if (ordered) ctx.zones.reorderTopVisions(ordered);
    }
    ctx.log("loc_observatory_chart", "the Starlit Observatory charts the nearest visions.");
    await ctx.settle(350);
  },
};

const GREENHOUSE: LocationRule = {
  id: "greenhouse",
  name: "the Greenhouse Conservatory",
  tone: "b",
  draw: 4,
  value: 4,
  announce: true,
  text: "Arrival: Clear Fragile from all bright memories currently in the scene, and increase the lowest-value bright card in the scene by +2.",
  async enter(ctx) {
    const scene = ctx.zones.sceneCards();
    let cleared = 0;
    for (const card of scene) {
      if (card.kind === "bmem" && card.altered.fragile) {
        card.altered.fragile = false;
        cleared += 1;
      }
    }
    const lowestBright = scene
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright")
      .sort((a, b) => a.v - b.v)[0];
    if (lowestBright) {
      lowestBright.v += 2;
      ctx.log(
        "loc_greenhouse_bloom",
        `the Greenhouse Conservatory lifts ${lowestBright.name} to value ${lowestBright.v}${cleared > 0 ? " and steadies Fragile memories" : ""}.`,
      );
    } else if (cleared > 0) {
      ctx.log("loc_greenhouse_bloom", "the Greenhouse Conservatory clears Fragile from bright memories here.");
    }
    await ctx.settle(350);
  },
};

const AQUARIUM: LocationRule = {
  id: "aquarium",
  name: "the Sunken Aquarium",
  tone: "b",
  draw: 4,
  value: 4,
  text: "Passive & After-Dark: While active, enemies and Night Terrors cannot push allies out of the scene. After dark cards act each round, if at least one ally is in the scene, refresh one resting ability or recruited ally.",
  afterDarkText: "may ready a resting ability or ally",
  async afterDark(ctx) {
    if (!ctx.zones.sceneCards().some((card) => card.kind === "ally")) return;
    await ctx.refreshUpTo(1, "the Sunken Aquarium: refresh 1 resting ability or recruited ally?");
    await ctx.settle(300);
  },
};

const SECRETROOM: LocationRule = {
  id: "secretroom",
  name: "the Secret Room",
  tone: "b",
  draw: 4,
  value: 4,
  announce: true,
  text: "Arrival: Flip one random face-down card in the locked room face-up. Then you may swap one non-Fear card in the scene with one face-up bright card in the locked room.",
  async enter(ctx) {
    const room = ctx.zones.lockedRoomCards();
    const faceDown = room.filter((card) => !card.seen);
    if (faceDown.length > 0) {
      const flipped = ctx.rng.pick(faceDown);
      flipped.seen = true;
      ctx.log("loc_secretroom_reveal", `the Secret Room reveals ${flipped.name} in the locked room.`);
    }
    const faceUpBright = ctx.zones
      .lockedRoomCards()
      .filter((card) => card.seen && ctx.zones.alignmentOf(card.id) === "bright")
      .map((card) => card.id);
    const sceneCandidates = ctx.zones
      .sceneCards()
      .filter((card) => card.kind !== "fear" && !card.altered.anchored)
      .map((card) => card.id);
    if (faceUpBright.length === 0 || sceneCandidates.length === 0) return;
    const scenePick = await ctx.pickOnBoard(
      "the Secret Room: swap a scene card with a face-up bright locked card (cancel to skip).",
      sceneCandidates,
      true,
    );
    if (!scenePick) return;
    const roomPick = await ctx.pickFromFan(
      "the Secret Room: choose a face-up bright card from the locked room.",
      faceUpBright,
      true,
      "swapIn",
    );
    if (!roomPick) return;
    const sceneName = ctx.zones.card(scenePick).name;
    const roomName = ctx.zones.card(roomPick).name;
    ctx.zones.lockInRoom(scenePick, true);
    ctx.zones.addToScene(roomPick);
    ctx.log("loc_secretroom_swap", `the Secret Room swaps ${sceneName} with ${roomName}.`);
    await ctx.settle(350);
  },
};

const CLOUDSCAPE: LocationRule = {
  id: "cloudscape",
  name: "the Floating Cloudscape",
  tone: "b",
  draw: 3,
  value: 4,
  text: "Passive: While active, the Depth III+ No Back-to-Back Run rule is ignored, and the first time you use Fight or Run each round, refresh one other resting ability or recruited ally.",
};

const STUDIO: LocationRule = {
  id: "studio",
  name: "the Sunlit Studio",
  tone: "b",
  draw: 3,
  value: 4,
  text: "After-Dark: After dark cards act each round, if no dark cards remain in the scene, return the highest-value banished bright memory originally worth 5 or less directly into your memory.",
  afterDarkText: "may restore a banished memory",
  async afterDark(ctx) {
    const hasDark = ctx.zones
      .sceneCards()
      .some((card) => ctx.zones.alignmentOf(card.id) !== "bright");
    if (hasDark) return;
    const candidate = ctx.zones.banishedIdsInOrder
      .map((id) => ctx.zones.card(id))
      .filter((card) => card.kind === "bmem" && card.orig.v <= 5)
      .sort((a, b) => b.v - a.v || b.orig.v - a.orig.v)[0];
    if (!candidate) return;
    ctx.zones.moveToMemory(candidate.id);
    ctx.log("loc_studio_restore", `the Sunlit Studio restores ${candidate.name} directly into your memory.`);
    await ctx.cue({ kind: "petReturn", cardId: candidate.id });
    await ctx.settle(350);
  },
};

const TERMINAL: LocationRule = {
  id: "terminal",
  name: "the Departing Terminal",
  tone: "d",
  draw: 5,
  value: 4,
  announce: true,
  text: "Arrival & Clock: This location lasts only 1 round (immediately entering its final round on arrival). On arrival, the highest-value unanchored ally in the scene drifts farthest from you.",
  async enter(ctx, location) {
    location.rounds = Math.max(location.rounds ?? 0, 2);
    ctx.log("loc_terminal_final", "the Departing Terminal enters its final round immediately.");
    const ally = ctx.zones
      .sceneCards()
      .filter((card) => card.kind === "ally" && !card.altered.anchored)
      .sort((a, b) => b.v - a.v)[0];
    if (ally) {
      await ctx.pushAway(ally.id);
    }
    await ctx.settle(300);
  },
};

const BASEMENT: LocationRule = {
  id: "basement",
  name: "the Flooded Basement",
  tone: "d",
  draw: 5,
  value: 4,
  text: "After-Dark: After dark cards act each round, if two or more dark cards remain in the scene, reduce every unanchored bright scene card's value by 2 (minimum 0).",
  afterDarkText: "may drain 2 from bright cards",
  async afterDark(ctx) {
    const scene = ctx.zones.sceneCards();
    const darkCount = scene.filter((card) => ctx.zones.alignmentOf(card.id) !== "bright").length;
    if (darkCount < 2) return;
    const drainedIds: string[] = [];
    for (const card of scene) {
      if (ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored) {
        card.v = Math.max(0, card.v - 2);
        card.altered.drained = true;
        drainedIds.push(card.id);
      }
    }
    if (drainedIds.length > 0) {
      await ctx.cue({ kind: "partnerDrain", cardIds: drainedIds });
      ctx.log("loc_basement_drain", "the Flooded Basement drains 2 from every unanchored bright card here.");
      await ctx.settle(400);
    }
  },
};

const LABYRINTH: LocationRule = {
  id: "labyrinth",
  name: "the Shifting Labyrinth",
  tone: "d",
  draw: 4,
  value: 4,
  text: "Passive: While active, Fight and Run each cost +1 additional action, and cards pushed out of the scene by Fight or Run are shuffled into the visions pile instead of placed farthest from you.",
};

const STAGE: LocationRule = {
  id: "stage",
  name: "the Unprepared Stage",
  tone: "d",
  draw: 4,
  value: 4,
  announce: true,
  text: "Arrival & Passive: On arrival, if no ally is in the scene, choose one ready core ability to rest for 2. While active, Ask for Help and unupgraded Embrace each cost +1 additional action.",
  async enter(ctx, location) {
    if (ctx.zones.sceneCards().some((card) => card.kind === "ally")) return;
    const chosen = await ctx.restChosenReadyCoreAbility(
      "the Unprepared Stage: choose a ready ability to rest 2.",
      2,
    );
    if (chosen) {
      await ctx.cue({ kind: "workDrain", sourceId: location.id, targetIds: [chosen] });
      ctx.log("loc_stage_fatigue", `the Unprepared Stage rests ${ctx.actorName(chosen)} for 2 rounds.`);
      await ctx.settle(350);
    }
  },
};

const WAXMUSEUM: LocationRule = {
  id: "waxmuseum",
  name: "the Wax Museum",
  tone: "d",
  draw: 3,
  value: 4,
  text: "Passive & After-Dark: While active, recruited allies' powers cannot be used. After dark cards act each round, if at least one enemy remains in the scene, lock the highest-value unanchored bright scene card face-up in the locked room.",
  afterDarkText: "may lock away the strongest bright card",
  restrict(_ctx, action) {
    if (action.kind === "ally") return "blocked by the Wax Museum";
    return null;
  },
  async afterDark(ctx) {
    const scene = ctx.zones.sceneCards();
    if (!scene.some((card) => card.kind === "enemy")) return;
    const bright = scene
      .filter((card) => ctx.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored)
      .sort((a, b) => b.v - a.v)[0];
    if (!bright) return;
    await ctx.cue({ kind: "exLock", cardIds: [bright.id] });
    ctx.zones.lockInRoom(bright.id, true);
    ctx.log("loc_waxmuseum_lock", `the Wax Museum locks ${bright.name} face-up in the locked room.`);
    await ctx.settle(400);
  },
};

const STAIRWELL: LocationRule = {
  id: "stairwell",
  name: "the Endless Stairwell",
  tone: "d",
  draw: 3,
  value: 4,
  announce: true,
  text: "Arrival & Passive: On arrival, move the 2 farthest visions to the top of the visions pile. While active, Run costs +1 additional action, and any refresh effect reduces a resting target's rest to 1 instead of 0.",
  async enter(ctx) {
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
      ctx.log("loc_stairwell_pull", "the Endless Stairwell pulls the 2 farthest visions to the top.");
      await ctx.settle(350);
    }
  },
};

const CROSSROADS: LocationRule = {
  id: "crossroads",
  name: "the Hypnagogic Crossroads",
  tone: "?",
  draw: 4,
  value: 4,
  text: "Transition: After dark cards act each round (or when leaving via Run), if you used Embrace or Ask for Help that round and neither Fight nor Run, this location becomes bright; if you used Fight or Run and neither Embrace nor Ask for Help, it becomes dark; else uncertain.",
  afterDarkText: "may turn bright or dark by the abilities you used",
  async afterDark(ctx, location) {
    await resolveCrossroadsTransition(ctx, location);
  },
  async onLeaveByRun(ctx, location) {
    await resolveCrossroadsTransition(ctx, location);
  },
};

const POOLROOMS: LocationRule = {
  id: "poolrooms",
  name: "the Indoor Poolrooms",
  tone: "?",
  draw: 3,
  value: 4,
  text: "Passive & After-Dark: While uncertain, Repressed dark memories in the scene do not drain value from bright cards. After dark cards act each round, this location becomes the side (bright or dark) with the strictly higher total value remaining in the scene (or uncertain if tied).",
  afterDarkText: "sides with the stronger half of the scene",
  async afterDark(ctx, location) {
    let brightSum = 0;
    let darkSum = 0;
    for (const card of ctx.zones.sceneCards()) {
      const align = ctx.zones.alignmentOf(card.id);
      if (align === "bright") brightSum += card.v;
      else if (align === "dark" || align === "fear") darkSum += card.v;
    }
    const tone: Tone = brightSum > darkSum ? "b" : darkSum > brightSum ? "d" : "?";
    location.tone = tone;
    await ctx.cue({ kind: "toneShift", sourceId: location.id, meta: { tone } });
    ctx.log(
      tone === "b" ? "loc_poolrooms_bright" : tone === "d" ? "loc_poolrooms_dark" : "loc_poolrooms_uncertain",
      `the Indoor Poolrooms settles as ${tone === "b" ? "bright" : tone === "d" ? "dark" : "uncertain"}.`,
    );
  },
};

export { ALL_EXPANSION_LOCATION_IDS, EXPANSION_LOCATION_IDS };

export const ALL_LOCATION_IDS: readonly LocationId[] = [...LOCATION_IDS, ...ALL_EXPANSION_LOCATION_IDS];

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
  observatory: OBSERVATORY,
  greenhouse: GREENHOUSE,
  aquarium: AQUARIUM,
  secretroom: SECRETROOM,
  cloudscape: CLOUDSCAPE,
  studio: STUDIO,
  terminal: TERMINAL,
  basement: BASEMENT,
  labyrinth: LABYRINTH,
  stage: STAGE,
  waxmuseum: WAXMUSEUM,
  stairwell: STAIRWELL,
  crossroads: CROSSROADS,
  poolrooms: POOLROOMS,
  ...MARIAM_LOCATIONS,
  ...KAMAL_LOCATIONS,
};

export function currentLocationRule(ctx: DreamContext): LocationRule | null {
  if (ctx.isLocationTextBlanked()) return null;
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
