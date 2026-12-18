import { describe, expect, it } from "vitest";
import {
  createHarness,
  ensureInVisions,
  order,
  pickBoard,
  pickFan,
  presentedCues,
  promoteLocation,
} from "../test/helpers";
import { ENEMY_RULES } from "./enemies";
import { abilityActorId, enemyCardId, FEAR_CARD_ID, powerCardId } from "./types";

describe("Lucid Bookmarks (vision knowledge)", () => {
  it("marks a Fight push known at the bottom with its alignment and label", async () => {
    const brightTarget = powerCardId("dad");
    const bright = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        return pickBoard(brightTarget);
      },
    });
    bright.dream.zones.addToScene(brightTarget);
    await bright.dream.play(abilityActorId("fight"));

    expect(bright.dream.snapshot.zones.visions.at(-1)).toBe(brightTarget);
    expect(bright.dream.snapshot.visionKnowledge.known[brightTarget]).toEqual({
      align: "bright",
      label: "your Dad",
    });

    const darkTarget = enemyCardId("boss");
    const dark = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        return pickBoard(darkTarget);
      },
    });
    dark.dream.zones.addToScene(darkTarget);
    dark.dream.zones.card(darkTarget).v = 1;
    await dark.dream.play(abilityActorId("fight"));

    expect(dark.dream.snapshot.zones.visions.at(-1)).toBe(darkTarget);
    expect(dark.dream.snapshot.visionKnowledge.known[darkTarget]).toEqual({
      align: "dark",
      label: "your Boss",
    });
  });

  it("returns the drawn card id from drawVision and removes its bookmark", async () => {
    const harness = createHarness();
    const target = "bmem:0";
    ensureInVisions(harness.dream, target);
    harness.dream.zones.moveVisionToTop(target);
    expect(harness.dream.snapshot.visionKnowledge.known[target]).toEqual({
      align: "bright",
      label: harness.dream.zones.card(target).name,
    });

    const drawn = await harness.dream.drawVision();

    expect(drawn).toBe(target);
    expect(harness.dream.zones.hasInScene(target)).toBe(true);
    expect(harness.dream.snapshot.visionKnowledge.known[target]).toBeUndefined();
  });

  it("drawVision of a known top fear clears both the bookmark and topThreat, and returns null when empty", async () => {
    const harness = createHarness();
    harness.dream.zones.moveVisionToTop(FEAR_CARD_ID);
    expect(harness.dream.snapshot.visionKnowledge.topThreat).toBe(FEAR_CARD_ID);

    const drawn = await harness.dream.drawVision();

    expect(drawn).toBe(FEAR_CARD_ID);
    const knowledge = harness.dream.snapshot.visionKnowledge;
    expect(knowledge.topThreat).toBeNull();
    expect(knowledge.known[FEAR_CARD_ID]).toBeUndefined();
    expect(harness.dream.zones.hasInScene(FEAR_CARD_ID)).toBe(true);

    while (harness.dream.zones.visionCount() > 0) harness.dream.zones.takeFromVisions();
    expect(await harness.dream.drawVision()).toBeNull();
  });

  it("shuffleVisions clears every bookmark and any top threat", () => {
    const harness = createHarness();
    const { zones } = harness.dream;
    ensureInVisions(harness.dream, "bmem:0");
    ensureInVisions(harness.dream, "dmem:0");
    zones.moveVisionToBottom("bmem:0");
    zones.moveVisionToBottom("dmem:0");
    zones.moveVisionToTop(FEAR_CARD_ID);
    expect(harness.dream.snapshot.visionKnowledge.topThreat).toBe(FEAR_CARD_ID);
    expect(Object.keys(harness.dream.snapshot.visionKnowledge.known).length).toBeGreaterThanOrEqual(3);

    zones.shuffleVisions();

    const knowledge = harness.dream.snapshot.visionKnowledge;
    expect(knowledge.known).toEqual({});
    expect(knowledge.topThreat).toBeNull();
  });

  it("a shuffled returnToVisions clears all bookmarks instead of marking the returned card", () => {
    const harness = createHarness();
    const { zones } = harness.dream;
    ensureInVisions(harness.dream, "bmem:0");
    ensureInVisions(harness.dream, "bmem:1");
    zones.moveVisionToBottom("bmem:0");
    zones.addToScene("bmem:1");
    expect(harness.dream.snapshot.visionKnowledge.known["bmem:0"]).toBeDefined();

    zones.returnToVisions("bmem:1", { shuffle: true, fresh: true });

    const knowledge = harness.dream.snapshot.visionKnowledge;
    expect(knowledge.known).toEqual({});
    expect(knowledge.topThreat).toBeNull();
  });

  it("the Devil marks the fear on top and raises topThreat; Mom lowers it but keeps the bookmark", async () => {
    const harness = createHarness();
    const { dream } = harness;
    dream.zones.moveVisionToBottom(FEAR_CARD_ID);
    await ENEMY_RULES.devil.resolveDark(dream);

    let knowledge = dream.snapshot.visionKnowledge;
    expect(knowledge.topThreat).toBe(FEAR_CARD_ID);
    expect(knowledge.known[FEAR_CARD_ID]).toEqual({ align: "fear", label: "YOUR WORST FEAR" });

    await dream.usePower(powerCardId("mom"));

    knowledge = dream.snapshot.visionKnowledge;
    expect(dream.zones.visionIdsInOrder.at(-1)).toBe(FEAR_CARD_ID);
    expect(knowledge.topThreat).toBeNull();
    expect(knowledge.known[FEAR_CARD_ID]).toEqual({ align: "fear", label: "YOUR WORST FEAR" });
  });

  it("removes a bookmark whenever its card leaves the visions, but keeps the others", () => {
    const harness = createHarness();
    const { zones } = harness.dream;
    ensureInVisions(harness.dream, "bmem:0");
    ensureInVisions(harness.dream, "bmem:1");
    zones.moveVisionToBottom("bmem:0");
    zones.moveVisionToBottom("bmem:1");

    zones.takeFromVisions("bmem:1");

    expect(harness.dream.snapshot.visionKnowledge.known["bmem:0"]).toBeDefined();
    expect(harness.dream.snapshot.visionKnowledge.known["bmem:1"]).toBeUndefined();

    const exits: [string, (id: string) => void][] = [
      ["bmem:2", (id) => zones.addToScene(id)],
      ["bmem:3", (id) => zones.moveToMemory(id)],
      ["dmem:0", (id) => zones.moveToBanished(id)],
      ["dmem:1", (id) => zones.lockInRoom(id, true)],
    ];
    for (const [id, exit] of exits) {
      ensureInVisions(harness.dream, id);
      zones.moveVisionToTop(id);
      expect(harness.dream.snapshot.visionKnowledge.known[id]).toBeDefined();
      exit(id);
      expect(harness.dream.snapshot.visionKnowledge.known[id]).toBeUndefined();
    }
  });

  it("Dentist preserves known/unknown status among the moved tail three", () => {
    const harness = createHarness();
    const { zones } = harness.dream;
    const before = zones.visionIdsInOrder;
    const unknownTail = before[before.length - 1]!;
    const knownA = before[0]!;
    const knownB = before[1]!;

    zones.moveVisionToBottom(knownA);
    zones.moveVisionToBottom(knownB);
    const moved = zones.visionIdsInOrder.slice(-3);
    expect(moved).toEqual([unknownTail, knownA, knownB]);
    expect(harness.dream.snapshot.visionKnowledge.known[knownA]).toBeDefined();
    expect(harness.dream.snapshot.visionKnowledge.known[knownB]).toBeDefined();
    expect(harness.dream.snapshot.visionKnowledge.known[unknownTail]).toBeUndefined();

    zones.moveLastVisionsToFront(3);

    const knowledge = harness.dream.snapshot.visionKnowledge;
    expect(zones.visionIdsInOrder.slice(0, 3)).toEqual(moved);
    expect(knowledge.known[knownA]).toEqual({
      align: zones.alignmentOf(knownA) === "bright" ? "bright" : "dark",
      label: zones.card(knownA).name,
    });
    expect(knowledge.known[knownB]).toBeDefined();
    expect(knowledge.known[unknownTail]).toBeUndefined();
    expect(knowledge.topThreat).toBeNull();
  });

  it("Dentist raises topThreat when a known fear is the first of the moved tail three", () => {
    const harness = createHarness();
    const { zones } = harness.dream;
    zones.moveVisionToBottom(FEAR_CARD_ID);
    const first = zones.visionIdsInOrder[0]!;
    zones.moveVisionToBottom(first);
    const second = zones.visionIdsInOrder[0]!;
    zones.moveVisionToBottom(second);
    expect(zones.visionIdsInOrder.slice(-3)).toEqual([FEAR_CARD_ID, first, second]);
    expect(harness.dream.snapshot.visionKnowledge.topThreat).toBeNull();

    zones.moveLastVisionsToFront(3);

    const knowledge = harness.dream.snapshot.visionKnowledge;
    expect(zones.visionIdsInOrder[0]).toBe(FEAR_CARD_ID);
    expect(knowledge.known[FEAR_CARD_ID]).toEqual({ align: "fear", label: "YOUR WORST FEAR" });
    expect(knowledge.topThreat).toBe(FEAR_CARD_ID);
  });

  it("Dad marks all ordered top cards known, raises threat for a fear placed first, and his shuffle cue does not clear them", async () => {
    const harness = createHarness({
      responder: (request) => {
        if (request.kind !== "orderCards") throw new Error("Expected an order choice");
        return order([FEAR_CARD_ID, ...request.cardIds.filter((id) => id !== FEAR_CARD_ID)]);
      },
    });
    const { dream } = harness;
    const { zones } = dream;
    // Draw until the unknown fear reaches the top, then let Dad order the top five.
    while (zones.visionIdsInOrder[0] !== FEAR_CARD_ID) zones.takeFromVisions();
    expect(zones.visionCount()).toBeGreaterThan(5);
    expect(dream.snapshot.visionKnowledge.known).toEqual({});
    expect(dream.snapshot.visionKnowledge.topThreat).toBeNull();

    await dream.usePower(powerCardId("dad"));

    const top5 = zones.visionIdsInOrder.slice(0, 5);
    expect(top5[0]).toBe(FEAR_CARD_ID);
    const knowledge = dream.snapshot.visionKnowledge;
    for (const id of top5) {
      const expectedAlign = id === FEAR_CARD_ID ? "fear" : zones.alignmentOf(id) === "bright" ? "bright" : "dark";
      expect(knowledge.known[id]).toEqual({
        align: expectedAlign,
        label: id === FEAR_CARD_ID ? "YOUR WORST FEAR" : zones.card(id).name,
      });
    }
    expect(knowledge.topThreat).toBe(FEAR_CARD_ID);
    for (const id of zones.visionIdsInOrder.slice(5)) {
      expect(knowledge.known[id]).toBeUndefined();
    }
    // Dad's deckShuffle is only a riffle sound/anim; it must not clear the bookmarks.
    expect(presentedCues(harness).some((cue) => cue.kind === "deckShuffle")).toBe(true);
    expect(Object.keys(knowledge.known)).toHaveLength(5);
  });

  it("Dad also marks top cards known when he reorders them without a fear on top", async () => {
    const harness = createHarness({
      responder: (request) => {
        if (request.kind !== "orderCards") throw new Error("Expected an order choice");
        return order([...request.cardIds].reverse());
      },
    });
    const { dream } = harness;
    await dream.usePower(powerCardId("dad"));
    const top5 = dream.zones.visionIdsInOrder.slice(0, 5);
    const knowledge = dream.snapshot.visionKnowledge;
    for (const id of top5) {
      expect(knowledge.known[id]).toBeDefined();
    }
    expect(knowledge.topThreat).toBe(top5[0] === FEAR_CARD_ID ? FEAR_CARD_ID : null);
  });

  it("marks the alignment after a fresh reset (a transmuted card returns dark)", () => {
    const harness = createHarness();
    const { zones } = harness.dream;
    const card = zones.card("dmem:0");
    zones.addToScene("dmem:0");
    card.kind = "bmem";
    card.text = "Seen in a new light.";
    card.altered.transmuted = true;

    zones.returnToVisions("dmem:0", { shuffle: false, fresh: true });

    expect(zones.card("dmem:0").kind).toBe("dmem");
    expect(harness.dream.snapshot.visionKnowledge.known["dmem:0"]).toEqual({
      align: "dark",
      label: card.name,
    });
  });

  it("Lucid Sight marks both shown cards known; taking one removes only its bookmark", async () => {
    let offered: string[] = [];
    const harness = createHarness({
      responder: (request) => {
        if (request.kind !== "pickFromFan") throw new Error("Expected the Lucid Sight fan");
        offered = [...request.cardIds];
        return pickFan(request.cardIds[1] ?? null);
      },
    });
    const { dream } = harness;
    const top = dream.zones.visionIdsInOrder.slice(0, 2);
    expect(top).toHaveLength(2);
    expect(dream.snapshot.visionKnowledge.known).toEqual({});
    dream.state.abilities.challenge.upgraded = true;

    await dream.play(abilityActorId("challenge"));

    expect(offered).toEqual(top);
    expect(dream.zones.visionIdsInOrder[0]).toBe(top[0]);
    expect(dream.snapshot.visionKnowledge.known[top[0]]).toEqual({
      align: dream.zones.alignmentOf(top[0]!) === "bright" ? "bright" : "dark",
      label: dream.zones.card(top[0]!).name,
    });
    // The chosen card goes to the scene, so its bookmark is gone.
    expect(dream.zones.hasInScene(top[1]!)).toBe(true);
    expect(dream.snapshot.visionKnowledge.known[top[1]!]).toBeUndefined();
  });

  it("Lucid Sight is non-cancelable, refuses null, and marks both shown cards known", async () => {
    const harness = createHarness({
      responder: (request) => {
        if (request.kind !== "pickFromFan") throw new Error("Expected the Lucid Sight fan");
        expect(request.cancelable).toBe(false);
        return pickFan(null);
      },
    });
    const { dream } = harness;
    const top = dream.zones.visionIdsInOrder.slice(0, 2);
    expect(dream.snapshot.visionKnowledge.known).toEqual({});
    dream.state.abilities.challenge.upgraded = true;

    await expect(dream.play(abilityActorId("challenge"))).rejects.toThrow(
      "Host cancelled a required choice",
    );

    expect(dream.zones.visionIdsInOrder.slice(0, 2)).toEqual(top);
    for (const id of top) {
      expect(dream.snapshot.visionKnowledge.known[id]).toEqual({
        align: dream.zones.alignmentOf(id) === "bright" ? "bright" : "dark",
        label: dream.zones.card(id).name,
      });
    }
  });

  it("Lucid Sight raises topThreat when the fear is the revealed card left on top", async () => {
    // Find a seed where the unknown fear has at least one card behind it; draw
    // the cards above it (drawing never marks the taken cards as known).
    let seed = 0;
    for (let candidate = 1; candidate < 200; candidate += 1) {
      const probe = createHarness({ seed: candidate });
      const ids = probe.dream.zones.visionIdsInOrder;
      const index = ids.indexOf(FEAR_CARD_ID);
      if (index >= 1 && index < ids.length - 1) {
        seed = candidate;
        break;
      }
    }
    if (!seed) throw new Error("No seed placed the fear in the middle of the visions");

    const offered: string[][] = [];
    const harness = createHarness({
      seed,
      responder: (request) => {
        if (request.kind !== "pickFromFan") throw new Error("Expected the Lucid Sight fan");
        offered.push([...request.cardIds]);
        return pickFan(request.cardIds[1] ?? null);
      },
    });
    const { dream } = harness;
    const { zones } = dream;
    const fearIndex = zones.visionIdsInOrder.indexOf(FEAR_CARD_ID);
    for (let index = 0; index < fearIndex; index += 1) zones.takeFromVisions();
    const top = zones.visionIdsInOrder.slice(0, 2);
    expect(top[0]).toBe(FEAR_CARD_ID);
    expect(dream.snapshot.visionKnowledge.known).toEqual({});
    expect(dream.snapshot.visionKnowledge.topThreat).toBeNull();
    dream.state.abilities.challenge.upgraded = true;

    await dream.play(abilityActorId("challenge"));

    expect(offered).toEqual([top]);
    expect(zones.visionIdsInOrder[0]).toBe(FEAR_CARD_ID);
    const knowledge = dream.snapshot.visionKnowledge;
    expect(knowledge.known[FEAR_CARD_ID]).toEqual({
      align: "fear",
      label: "YOUR WORST FEAR",
    });
    expect(knowledge.known[top[1]!]).toBeUndefined();
    expect(knowledge.topThreat).toBe(FEAR_CARD_ID);
  });

  it("markVisionsKnown ignores cards that are not in the visions and unknown ids", () => {
    const harness = createHarness();
    const { zones } = harness.dream;
    const inVisions = zones.visionIdsInOrder[0]!;
    const inScene = "bmem:0";
    zones.addToScene(inScene);

    zones.markVisionsKnown([inVisions, inScene, "no:such-card"]);

    const knowledge = harness.dream.snapshot.visionKnowledge;
    expect(knowledge.known[inVisions]).toBeDefined();
    expect(knowledge.known[inScene]).toBeUndefined();
    expect(knowledge.known["no:such-card"]).toBeUndefined();
  });

  it("a cancelled Dad fan still marks all five shown cards known and leaves the rest unknown", async () => {
    const harness = createHarness({
      responder: (request) => {
        if (request.kind !== "orderCards") throw new Error("Expected Dad's order fan");
        return order(null);
      },
    });
    const { dream } = harness;
    const top = dream.zones.visionIdsInOrder.slice(0, 5);
    expect(dream.snapshot.visionKnowledge.known).toEqual({});

    await dream.usePower(powerCardId("dad"));

    const knowledge = dream.snapshot.visionKnowledge;
    for (const id of top) {
      const fear = id === FEAR_CARD_ID;
      expect(knowledge.known[id]).toEqual({
        align: fear ? "fear" : dream.zones.alignmentOf(id) === "bright" ? "bright" : "dark",
        label: fear ? "YOUR WORST FEAR" : dream.zones.card(id).name,
      });
    }
    expect(Object.keys(knowledge.known)).toHaveLength(5);
    for (const id of dream.zones.visionIdsInOrder.slice(5)) {
      expect(knowledge.known[id]).toBeUndefined();
    }
    expect(knowledge.topThreat).toBe(top[0] === FEAR_CARD_ID ? FEAR_CARD_ID : null);
  });

  it("a real End-Turn enemy shove (shuffle:true) clears bookmarks", async () => {
    const harness = createHarness();
    const { dream } = harness;
    // Keep the next round choice-free: Heaven has no enter() choice or draw-twist.
    promoteLocation(dream, "heaven");
    dream.zones.addToScene(enemyCardId("boss"));
    dream.zones.addToScene(powerCardId("dad"));
    ensureInVisions(dream, "bmem:0");
    dream.zones.moveVisionToBottom("bmem:0");
    expect(dream.snapshot.visionKnowledge.known["bmem:0"]).toBeDefined();

    await dream.endTurn();

    expect(dream.snapshot.visionKnowledge.known).toEqual({});
    expect(dream.snapshot.visionKnowledge.topThreat).toBeNull();
  });

  it("Room Mate's real shuffle clears bookmarks", async () => {
    const harness = createHarness();
    const { dream } = harness;
    ensureInVisions(dream, "bmem:0");
    dream.zones.moveVisionToBottom("bmem:0");
    dream.zones.moveVisionToTop(FEAR_CARD_ID);
    expect(Object.keys(dream.snapshot.visionKnowledge.known).length).toBeGreaterThanOrEqual(2);

    await ENEMY_RULES.roommate.resolveDark(dream);

    expect(dream.snapshot.visionKnowledge.known).toEqual({});
    expect(dream.snapshot.visionKnowledge.topThreat).toBeNull();
  });

  it("exposes a fresh plain-JSON view that callers cannot use to mutate the tracker", () => {
    const harness = createHarness();
    const { dream } = harness;
    ensureInVisions(dream, "bmem:0");
    dream.zones.moveVisionToBottom("bmem:0");

    const first = dream.snapshot.visionKnowledge;
    const second = dream.snapshot.visionKnowledge;
    expect(first).not.toBe(second);
    expect(first.known).not.toBe(second.known);
    expect(first.known["bmem:0"]).not.toBe(second.known["bmem:0"]);
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);

    first.known["bmem:0"]!.label = "tampered";
    expect(dream.snapshot.visionKnowledge.known["bmem:0"]!.label).toBe("your romantic date");
  });
});
