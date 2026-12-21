import { describe, expect, it } from "vitest";
import { Dream } from "./dream";
import { bossCardId, terrorCardId, type ExpansionConfig } from "./expansion";
import { LOCATION_RULES } from "./locations";
import { computeEndTurnPreview } from "./preview";
import { createRandom } from "./random";
import {
  FEAR_CARD_ID,
  abilityActorId,
  enemyCardId,
  locationCardId,
  powerCardId,
  type AbilityKey,
  type DreamAnswer,
  type DreamChoice,
  type DreamEvent,
  type LocationId,
} from "./types";
import { DEFAULT_RANKS, order, pickBoard, pickFan, pickOption, takeFirst } from "../test/helpers";

const FIRST_TEN = {
  bright: Array.from({ length: 10 }, (_, index) => index),
  dark: Array.from({ length: 10 }, (_, index) => index),
};

const DEEP: ExpansionConfig = { poolMode: "deep-rem", depth: 0, memoryCount: 10 };

/** Depth V deals all eight Night Terrors. */
const ALL_TERRORS: ExpansionConfig = { ...DEEP, depth: 5, bossId: "clock" };

interface Setup {
  dream: Dream;
  choices: DreamChoice[];
  events: DreamEvent[];
}

/** A dream paused in the player phase of an empty scene at `location`. */
function dreamAt(
  location: LocationId,
  scene: readonly string[],
  options: {
    expansion?: ExpansionConfig | null;
    respond?: (request: DreamChoice, dream: Dream) => DreamAnswer | undefined;
    seed?: number;
  } = {},
): Setup {
  const choices: DreamChoice[] = [];
  const events: DreamEvent[] = [];
  let dream!: Dream;
  const expansion = options.expansion === undefined ? DEEP : options.expansion;
  dream = new Dream({
    ranks: DEFAULT_RANKS,
    rng: createRandom(options.seed ?? 7),
    host: {
      present(event) {
        events.push(event);
      },
      async choose(request) {
        choices.push(request);
        return options.respond?.(request, dream) ?? takeFirst(request, dream.snapshot);
      },
    },
    ...(expansion ? { expansion, memoryIndices: FIRST_TEN } : {}),
  });
  const placeId = locationCardId(location);
  const other = dream.zones.locationIdsInOrder.find((id) => id !== placeId)!;
  dream.zones.promoteLocation(placeId, other);
  dream.zones.drawNextLocation();
  dream.zones.activeLocationCard().rounds = 1;
  dream.state.round = 1;
  dream.state.phase = "player";
  for (const id of scene) dream.zones.addToScene(id);
  return { dream, choices, events };
}

const rests = (dream: Dream): string[] => dream.actorIds().filter((id) => dream.actorRest(id) > 0);

function rest(dream: Dream, ...keys: AbilityKey[]): void {
  for (const key of keys) dream.setActorRest(abilityActorId(key), 2);
}

const cancel = (request: DreamChoice): DreamAnswer =>
  request.kind === "pickOnBoard"
    ? pickBoard(null)
    : request.kind === "pickFromFan"
      ? pickFan(null)
      : request.kind === "orderCards"
        ? order(null)
        : pickOption(null);

describe("dark-phase rests cost the player a full round", () => {
  for (const [name, enemy, value] of [
    ["Debt Collector", "collector", 6],
    ["Saboteur", "saboteur", 3],
  ] as const) {
    it(`${name} leaves one actor resting next round and ready the round after`, async () => {
      const { dream } = dreamAt("tree", [enemyCardId(enemy)]);
      dream.zones.card(enemyCardId(enemy)).v = value;
      for (const place of ["prison", "grave"]) expect(dream.zones.activeLocationId).not.toContain(place);
      await dream.endTurn();
      const resting = rests(dream);
      expect(resting).toHaveLength(1);
      expect(dream.actorAvailability(resting[0]!).whyNot).toBe("resting");

      for (const id of dream.zones.sceneIdsInOrder) dream.zones.moveToMemory(id);
      await dream.endTurn();
      expect(dream.actorRest(resting[0]!)).toBe(0);
    });
  }
});

describe("rest effects skip the ability being used", () => {
  it("a Boss Fear revealed by Challenge cannot be paid with Challenge itself", async () => {
    const boss = bossCardId("clock");
    const { dream, choices } = dreamAt("tree", ["bmem:0"], {
      expansion: { ...DEEP, depth: 3, bossId: "clock" },
    });
    dream.zones.moveVisionToTop(boss);
    await dream.play(abilityActorId("challenge"));

    const restPick = choices.find((request) => request.title.includes("choose a ready ability to rest"));
    expect(restPick?.kind === "pickOnBoard" && restPick.candidateIds).not.toContain(
      abilityActorId("challenge"),
    );
    expect(rests(dream).sort()).toEqual([abilityActorId("challenge"), abilityActorId("help")].sort());
  });

  it("your Boss acting during Collapse exhausts two other actors", async () => {
    for (let seed = 1; seed <= 12; seed += 1) {
      const { dream, events } = dreamAt("tree", [enemyCardId("boss")], {
        expansion: { ...DEEP, depth: 3, bossId: "clock" },
        seed,
      });
      await dream.play(abilityActorId("collapse"));
      const slam = events.flatMap((event) =>
        event.type === "cue" && event.cue.kind === "bossSlam" ? [event.cue.actorIds] : [],
      )[0];
      expect(slam).toHaveLength(2);
      expect(slam).not.toContain(abilityActorId("collapse"));
    }
  });
});

describe("cancelled plays leave no journal line", () => {
  it("Reshape journals the collapse only after its card is chosen", async () => {
    let answer: "cancel" | "pick" = "cancel";
    const { dream } = dreamAt("tree", ["dmem:3"], {
      respond: (request) =>
        request.title.startsWith("Banish which card") && answer === "cancel" ? cancel(request) : undefined,
    });
    dream.state.abilities.collapse.upgraded = true;
    await dream.play(abilityActorId("collapse"));
    expect(dream.state.log).toEqual([]);
    expect(dream.state.used).toBe(0);

    answer = "pick";
    await dream.play(abilityActorId("collapse"));
    expect(dream.state.log[0]).toBe("The scene collapses.");
    expect(dream.state.log.filter((line) => line === "The scene collapses.")).toHaveLength(1);
  });

  it("Ask for Help journals the request only when the power happens, and before its effect", async () => {
    let answer: "cancel" | "pick" = "cancel";
    const { dream } = dreamAt("tree", [powerCardId("angel"), "dmem:3"], {
      respond: (request) =>
        request.title === "Banish which card?" && answer === "cancel" ? cancel(request) : undefined,
    });
    await dream.play(abilityActorId("help"));
    expect(dream.state.log).toEqual([]);
    expect(dream.state.journal).toEqual([]);

    answer = "pick";
    await dream.play(abilityActorId("help"));
    expect(dream.state.log).toEqual([
      "You ask your Guardian Angel for help.",
      `your Guardian Angel banishes ${dream.zones.card("dmem:3").name}.`,
    ]);
  });
});

describe("ally powers", () => {
  it("Dad spends his power even when the order is kept, because all five visions were seen", async () => {
    const { dream } = dreamAt("tree", [powerCardId("dad")], {
      expansion: null,
      respond: (request) => (request.kind === "orderCards" ? cancel(request) : undefined),
    });
    dream.zones.recruitAllyFromScene(powerCardId("dad"), null);
    const before = dream.zones.visionIdsInOrder;
    await dream.play(powerCardId("dad"));
    expect(dream.zones.visionIdsInOrder).toEqual(before);
    expect(dream.state.used).toBe(1);
    expect(dream.actorRest(powerCardId("dad"))).toBe(2);
  });

  it("Mom never pulls The Warden closer", async () => {
    const boss = bossCardId("warden");
    const { dream } = dreamAt("tree", [powerCardId("mom")], {
      expansion: { ...DEEP, depth: 3, bossId: "warden" },
    });
    dream.zones.recruitAllyFromScene(powerCardId("mom"), null);
    dream.zones.moveVisionToBottom(boss);
    const deep = dream.zones.visionIdsInOrder.indexOf(boss);
    expect(deep).toBeGreaterThan(5);
    await dream.play(powerCardId("mom"));
    expect(dream.zones.visionIdsInOrder.indexOf(boss)).toBe(deep);

    dream.zones.moveVisionToTop(boss);
    dream.fear.momUsed = false;
    dream.setActorRest(powerCardId("mom"), 0);
    await dream.play(powerCardId("mom"));
    expect(dream.zones.visionIdsInOrder.indexOf(boss)).toBe(5);
  });

  it("Shadow Intruder leaves only allies whose power can be used", async () => {
    const pet = powerCardId("pet"); // nothing bright is banished, so Pet cannot act
    const { dream, choices } = dreamAt("tree", [
      terrorCardId("intruder"),
      pet,
      powerCardId("bff"),
    ], { expansion: ALL_TERRORS });
    dream.zones.recruitAllyFromScene(powerCardId("bff"), null);
    expect(dream.actorAvailability(abilityActorId("help")).playable).toBe(false);
    await dream.play(powerCardId("bff"));
    const bffPick = choices.find((request) => request.title.startsWith("Which ability"));
    expect(bffPick?.kind === "pickOnBoard" && bffPick.candidateIds).not.toContain(abilityActorId("help"));

    const second = dreamAt("tree", [terrorCardId("intruder"), pet, powerCardId("angel")], {
      expansion: ALL_TERRORS,
    });
    await second.dream.play(abilityActorId("help"));
    const helpPick = second.choices[0]!;
    expect(helpPick.kind === "pickOnBoard" && helpPick.candidateIds).toEqual([powerCardId("angel")]);
  });

  it("Travel Companion is not offered when Time Loop blocks the only thing it could do", () => {
    const { dream } = dreamAt("tree", [terrorCardId("timeloop"), powerCardId("companion")], {
      expansion: ALL_TERRORS,
    });
    dream.zones.recruitAllyFromScene(powerCardId("companion"), null);
    rest(dream, "fight");
    expect(dream.zones.activeLocationCard().tone).toBe("b");
    expect(dream.actorAvailability(powerCardId("companion")).playable).toBe(false);
    dream.zones.moveToBanished(terrorCardId("timeloop"));
    expect(dream.actorAvailability(powerCardId("companion")).playable).toBe(true);
  });
});

describe("places", () => {
  it("Childhood Home sends dark cards farthest and shuffles only the fear", async () => {
    const { dream, events } = dreamAt(
      "home",
      [powerCardId("mom"), "dmem:1", FEAR_CARD_ID, enemyCardId("boss"), "bmem:4"],
      { expansion: null },
    );
    await LOCATION_RULES.home.enter!(dream, dream.zones.activeLocationCard());
    expect(dream.zones.sceneIdsInOrder).toEqual([powerCardId("mom"), "bmem:4"]);
    const visions = dream.zones.visionIdsInOrder.filter((id) => id !== FEAR_CARD_ID);
    expect(visions.slice(-2)).toEqual(["dmem:1", enemyCardId("boss")]);
    expect(dream.zones.hasVision(FEAR_CARD_ID)).toBe(true);
    expect(
      events.filter((event) => event.type === "cue" && event.cue.kind === "deckShuffle"),
    ).toHaveLength(1);
  });

  it("the Campfire asks for a memory only when something can be refreshed", async () => {
    for (const setup of ["nothing resting", "time loop"] as const) {
      const scene = setup === "time loop" ? ["bmem:3", terrorCardId("timeloop")] : ["bmem:3"];
      const { dream, choices } = dreamAt("campfire", scene, { expansion: ALL_TERRORS });
      if (setup === "time loop") rest(dream, "fight");
      await LOCATION_RULES.campfire.enter!(dream, dream.zones.activeLocationCard());
      expect(choices).toEqual([]);
      expect(dream.zones.hasInScene("bmem:3")).toBe(true);
    }
    const { dream } = dreamAt("campfire", ["bmem:3"]);
    rest(dream, "fight", "run");
    await LOCATION_RULES.campfire.enter!(dream, dream.zones.activeLocationCard());
    expect(rests(dream)).toEqual([]);
  });

  it("Endless Stairwell never spends a refresh on an actor already at rest 1", async () => {
    const { dream, choices } = dreamAt("stairwell", []);
    dream.setActorRest(abilityActorId("help"), 1);
    rest(dream, "fight", "run");
    expect(await dream.refreshUpTo(2, "Refresh")).toBe(2);
    expect(["help", "fight", "run"].map((key) => dream.actorRest(`ability:${key}`))).toEqual([1, 1, 1]);
    choices.length = 0;
    await dream.refresh("Refresh 1 ability.");
    expect(choices).toEqual([]);
    expect(dream.canRefreshAny()).toBe(false);
  });

  it("Crossroads counts Ask for Help when it leads to Run through your Best Friend", async () => {
    const { dream } = dreamAt("crossroads", [powerCardId("bff")], {
      respond: (request) =>
        request.title.startsWith("Which ability") ? pickBoard(abilityActorId("run")) : undefined,
    });
    await dream.play(abilityActorId("help"));
    expect(dream.zones.card(locationCardId("crossroads")).tone).toBe("?");
  });

  it("Run away from The Marionette loses three different cards", async () => {
    const boss = bossCardId("marionette");
    for (let seed = 1; seed <= 12; seed += 1) {
      const scene = [boss, "bmem:9", "bmem:8"];
      const { dream } = dreamAt("tree", scene, {
        expansion: { ...DEEP, depth: 3, bossId: "marionette" },
        seed,
      });
      await dream.play(abilityActorId("run"));
      const farthest = dream.state.log.filter((line) => line.endsWith("drifts farthest from you."));
      expect(new Set(farthest).size).toBe(farthest.length);
    }
  });

  it.each([
    ["clock", "The Clock banishes", "clock_banish_flee"],
    ["marionette", "The Marionette pulls", "vision_drifts_farthest"],
  ] as const)("names the extra card %s takes when you Run, before the summary", async (bossId, opening, kind) => {
    const boss = bossCardId(bossId);
    let named = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
      const { dream, events } = dreamAt("tree", [boss, "bmem:9", "bmem:8", "bmem:7"], {
        expansion: { ...DEEP, depth: 3, bossId },
        seed,
      });
      await dream.play(abilityActorId("run"));
      const summary = events.findIndex((event) => event.type === "summary");
      const at = events.findIndex((event) => event.type === "spot" && event.caption.startsWith(opening));
      if (at < 0) continue;
      named += 1;
      expect(at).toBeLessThan(summary);
      const spot = events[at] as Extract<DreamEvent, { type: "spot" }>;
      expect(spot.caption).toContain(dream.zones.card(spot.cardId).name);
      expect(dream.state.journal.some((entry) => entry.kind === kind)).toBe(true);
      // The spotlight is off again before the sheet opens.
      expect(events.slice(at, summary).some((event) => event.type === "unspot")).toBe(true);
    }
    expect(named).toBeGreaterThan(0);
  });

  it("Time Loop is accounted for while the round summary is open", async () => {
    const loop = terrorCardId("timeloop");
    const { dream, events } = dreamAt("tree", [loop, "bmem:2"], { expansion: ALL_TERRORS });
    const seen: Array<{ zone: string; persisting: string[] | undefined }> = [];
    const push = events.push.bind(events);
    events.push = (event) => {
      if (event.type === "summary") {
        seen.push({ zone: dream.zones.zoneOf(loop), persisting: dream.snapshot.zones.persisting });
      }
      return push(event);
    };
    await dream.endTurn();
    expect(seen[0]).toEqual({ zone: "held", persisting: [loop] });
    expect(dream.zones.hasInScene(loop)).toBe(true);
    expect(dream.snapshot.zones.persisting).toEqual([]);
  });

  it("reports the Run cooldown as lifted at Floating Cloudscape", () => {
    const depth3: ExpansionConfig = { ...DEEP, depth: 3, bossId: "clock" };
    const cloud = dreamAt("cloudscape", [], { expansion: depth3 }).dream;
    cloud.expansion!.ranLastScene = true;
    expect(cloud.snapshot.expansion?.runBlocked).toBe(false);
    expect(cloud.actorAvailability(abilityActorId("run")).playable).toBe(true);
    const tree = dreamAt("tree", [], { expansion: depth3 }).dream;
    tree.expansion!.ranLastScene = true;
    expect(tree.snapshot.expansion?.runBlocked).toBe(true);
    expect(tree.actorAvailability(abilityActorId("run")).playable).toBe(false);
  });
});

describe("end-turn preview follows the engine", () => {
  const ally = powerCardId("dad");
  const boss = enemyCardId("boss");

  it("shows no pushes at Sunken Aquarium or after Nightlight", () => {
    const arcs = (dream: Dream) =>
      computeEndTurnPreview(dream.snapshot).threatArcs.filter((arc) => arc.kind === "shove-risk");
    const { dream } = dreamAt("tree", [ally, boss]);
    expect(arcs(dream)).toHaveLength(1);
    dream.blockAllyPushesForRound();
    expect(arcs(dream)).toEqual([]);

    const aquarium = dreamAt("aquarium", [ally, boss]).dream;
    expect(arcs(aquarium)).toEqual([]);
    aquarium.blankLocationTextForRound();
    expect(arcs(aquarium)).toHaveLength(1);

    // Annoying Neighbor banishes the Aquarium first, so the pushes happen after all.
    const ruined = dreamAt("aquarium", [ally, boss, enemyCardId("neighbor")]).dream;
    expect(arcs(ruined)).toHaveLength(2);
  });

  it("treats Heaven as ordinary once its text is hushed", () => {
    const { dream } = dreamAt("heaven", ["dmem:2", "bmem:2"]);
    expect(computeEndTurnPreview(dream.snapshot).executionOrder).toEqual([]);
    dream.blankLocationTextForRound();
    const preview = computeEndTurnPreview(dream.snapshot);
    expect(preview.heavenActive).toBe(false);
    expect(preview.executionOrder).toHaveLength(1);
  });

  it("applies Backseat Driver, Landlord and Neighbor to the place in acting order", () => {
    const transition = (scene: string[], values: Record<string, number> = {}) => {
      const { dream } = dreamAt("tree", scene);
      for (const id of [...dream.zones.lockedRoomIdsInOrder]) dream.zones.moveToMemory(id);
      for (const [id, value] of Object.entries(values)) dream.zones.card(id).v = value;
      const preview = computeEndTurnPreview(dream.snapshot);
      return [preview.locTransition, preview.locTransitionUncertain];
    };
    const [backseat, landlord, neighbor] = ["backseat", "landlord", "neighbor"].map((id) =>
      enemyCardId(id as "backseat"),
    ) as [string, string, string];
    expect(transition([backseat])).toEqual(["DRIFT_TO_MEMORY", false]);
    expect(transition([neighbor])).toEqual(["BANISHED_BY_NEIGHBOR", false]);
    expect(transition([backseat, neighbor], { [backseat]: 3 })).toEqual(["DRIFT_TO_MEMORY", false]);
    expect(transition([backseat, neighbor], { [neighbor]: 3 })).toEqual(["BANISHED_BY_NEIGHBOR", false]);
    expect(transition([landlord, neighbor])).toEqual(["STAY_ROUND_2", false]);
  });

  it("lists what each Night Terror will do", () => {
    const threats = (id: "falling" | "undertow" | "intruder", extra: string[] = []) => {
      const { dream } = dreamAt("tree", [terrorCardId(id), "bmem:9", ally, ...extra], {
        expansion: ALL_TERRORS,
      });
      return computeEndTurnPreview(dream.snapshot).terrorThreats;
    };
    const falling = terrorCardId("falling");
    expect(threats("falling")).toEqual([
      { uid: falling, kind: "falling-banish", targetUids: ["bmem:9"], probabilistic: false },
    ]);
    expect(threats("falling", ["dmem:0"])[0]).toMatchObject({ probabilistic: true });
    expect(threats("undertow").map((threat) => [threat.kind, threat.targetUids])).toEqual([
      ["undertow-drain", ["bmem:9", ally]],
      ["undertow-push", [ally]],
    ]);
    expect(threats("intruder")).toMatchObject([{ kind: "intruder-lock", targetUids: ["bmem:9"] }]);
  });
});

it("fan prompts say what happens to the picked card", async () => {
  const intents: Record<string, string | undefined> = {};
  const note = (request: DreamChoice): undefined => {
    if (request.kind === "pickFromFan") intents[request.title] = request.intent;
    return undefined;
  };
  const { dream } = dreamAt("tree", [powerCardId("pet"), powerCardId("mate"), "bmem:5"], {
    expansion: null,
    respond: note,
  });
  dream.zones.moveToBanished("bmem:5");
  await dream.usePower(powerCardId("pet"));
  await dream.usePower(powerCardId("mate"));
  expect(intents).toEqual({
    "Bring back which banished card?": "recover",
    "Which place comes next? The other goes farthest from you.": "promote",
  });
});
