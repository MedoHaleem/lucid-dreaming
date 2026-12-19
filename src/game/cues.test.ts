import { describe, expect, it } from "vitest";
import {
  captureCueSnapshots,
  createHarness,
  ensureInVisions,
  pickBoard,
  pickFan,
  promoteLocation,
  stackKnownTop,
  stackTop,
  type CapturedCue,
} from "../test/helpers";
import { ENEMY_RULES } from "./enemies";
import { LOCATION_RULES } from "./locations";
import {
  abilityActorId,
  enemyCardId,
  FEAR_CARD_ID,
  locationCardId,
  powerCardId,
  type DreamCue,
} from "./types";

function findCue<K extends DreamCue["kind"]>(
  captured: readonly CapturedCue[],
  kind: K,
): (CapturedCue & { cue: Extract<DreamCue, { kind: K }> }) | undefined {
  return captured.find(
    (entry): entry is CapturedCue & { cue: Extract<DreamCue, { kind: K }> } =>
      entry.cue.kind === kind,
  );
}

function cuesOfKind<K extends DreamCue["kind"]>(
  captured: readonly CapturedCue[],
  kind: K,
): (CapturedCue & { cue: Extract<DreamCue, { kind: K }> })[] {
  return captured.filter(
    (entry): entry is CapturedCue & { cue: Extract<DreamCue, { kind: K }> } =>
      entry.cue.kind === kind,
  ) as (CapturedCue & { cue: Extract<DreamCue, { kind: K }> })[];
}

describe("new resolver cues", () => {
  it("Dentist emits dentistPullFront after moving the tail three to the front", async () => {
    const harness = createHarness();
    const before = [...harness.dream.zones.visionIdsInOrder];
    const moved = before.slice(-3);
    const captured = captureCueSnapshots(harness);

    await ENEMY_RULES.dentist.resolveDark(harness.dream);

    const hit = findCue(captured, "dentistPullFront");
    expect(hit).toBeDefined();
    expect(hit!.cue).toEqual({
      kind: "dentistPullFront",
      targetIds: moved,
      zoneFrom: "visions",
      zoneTo: "visions",
      meta: { count: 3 },
    });
    // Post-mutation cue: the moved cards are already at the front at cue time.
    expect(hit!.snapshot.zones.visions.slice(0, 3)).toEqual(moved);
    expect(harness.dream.zones.visionIdsInOrder).toEqual([...moved, ...before.slice(0, -3)]);
  });

  it("Dentist emits no cue when three or fewer visions remain", async () => {
    const harness = createHarness();
    while (harness.dream.zones.visionCount() > 3) harness.dream.zones.takeFromVisions();
    const captured = captureCueSnapshots(harness);
    await ENEMY_RULES.dentist.resolveDark(harness.dream);
    expect(findCue(captured, "dentistPullFront")).toBeUndefined();
  });

  it("Devil emits devilSummonTop when the fear is summoned, with top threat already known", async () => {
    const harness = createHarness();
    harness.dream.zones.moveVisionToBottom(FEAR_CARD_ID);
    const captured = captureCueSnapshots(harness);

    await ENEMY_RULES.devil.resolveDark(harness.dream);

    const hit = findCue(captured, "devilSummonTop");
    expect(hit).toBeDefined();
    expect(hit!.cue).toEqual({
      kind: "devilSummonTop",
      sourceId: enemyCardId("devil"),
      targetIds: [FEAR_CARD_ID],
      zoneTo: "visions",
    });
    expect(hit!.snapshot.zones.visions[0]).toBe(FEAR_CARD_ID);
    expect(hit!.snapshot.visionKnowledge.topThreat).toBe(FEAR_CARD_ID);
    expect(hit!.snapshot.visionKnowledge.known[FEAR_CARD_ID]).toEqual({
      align: "fear",
      label: "YOUR WORST FEAR",
    });
  });

  it("Devil emits no cue when the fear is not in the visions", async () => {
    const harness = createHarness();
    harness.dream.zones.addToScene(FEAR_CARD_ID);
    const captured = captureCueSnapshots(harness);
    await ENEMY_RULES.devil.resolveDark(harness.dream);
    expect(findCue(captured, "devilSummonTop")).toBeUndefined();
  });

  it("Mom emits momTuckBottom after tucking the fear at the bottom and lowering top threat", async () => {
    const harness = createHarness();
    harness.dream.zones.moveVisionToTop(FEAR_CARD_ID);
    expect(harness.dream.snapshot.visionKnowledge.topThreat).toBe(FEAR_CARD_ID);
    const captured = captureCueSnapshots(harness);

    await harness.dream.usePower(powerCardId("mom"));

    const hit = findCue(captured, "momTuckBottom");
    expect(hit).toBeDefined();
    expect(hit!.cue).toEqual({
      kind: "momTuckBottom",
      sourceId: powerCardId("mom"),
      targetIds: [FEAR_CARD_ID],
      zoneFrom: "visions",
      zoneTo: "visions",
    });
    expect(hit!.snapshot.zones.visions.at(-1)).toBe(FEAR_CARD_ID);
    expect(hit!.snapshot.visionKnowledge.topThreat).toBeNull();
    expect(hit!.snapshot.visionKnowledge.known[FEAR_CARD_ID]).toEqual({
      align: "fear",
      label: "YOUR WORST FEAR",
    });
  });

  it("Soul Mate emits mateSplitLocations with the promoted and buried location ids", async () => {
    const harness = createHarness({
      responder: (request) => {
        if (request.kind !== "pickFromFan") throw new Error("Expected a fan choice");
        return pickFan(request.cardIds[1] ?? null);
      },
    });
    const before = harness.dream.zones.locationIdsInOrder;
    const chosen = before[1]!;
    const other = before[0]!;
    const captured = captureCueSnapshots(harness);

    await harness.dream.usePower(powerCardId("mate"));

    const hit = findCue(captured, "mateSplitLocations");
    expect(hit).toBeDefined();
    expect(hit!.cue).toEqual({
      kind: "mateSplitLocations",
      sourceId: powerCardId("mate"),
      meta: { promotedId: chosen, buriedId: other },
    });
    expect(hit!.snapshot.zones.locations[0]).toBe(chosen);
    expect(hit!.snapshot.zones.locations.at(-1)).toBe(other);
  });

  it("Soul Mate with a single location left still emits the cue with buriedId null", async () => {
    const harness = createHarness({
      responder: (request) => {
        if (request.kind !== "pickFromFan") throw new Error("Expected a fan choice");
        return pickFan(request.cardIds[0] ?? null);
      },
    });
    while (harness.dream.zones.locationCount() > 1) harness.dream.zones.takeNextLocation();
    const only = harness.dream.zones.locationIdsInOrder[0]!;
    const captured = captureCueSnapshots(harness);

    await harness.dream.usePower(powerCardId("mate"));

    const hit = findCue(captured, "mateSplitLocations");
    expect(hit).toBeDefined();
    expect(hit!.cue).toEqual({
      kind: "mateSplitLocations",
      sourceId: powerCardId("mate"),
      meta: { promotedId: only, buriedId: null },
    });
    expect(harness.dream.zones.locationIdsInOrder).toEqual([only]);
  });

  it("Bully emits bullyYankEnemy after dragging the farthest enemy into the scene", async () => {
    const harness = createHarness();
    const farEnemy = [...harness.dream.zones.visionIdsInOrder]
      .reverse()
      .find((id) => harness.dream.zones.card(id).kind === "enemy")!;
    const captured = captureCueSnapshots(harness);

    await ENEMY_RULES.bully.resolveDark(harness.dream);

    const hit = findCue(captured, "bullyYankEnemy");
    expect(hit).toBeDefined();
    expect(hit!.cue).toEqual({
      kind: "bullyYankEnemy",
      sourceId: enemyCardId("bully"),
      targetIds: [farEnemy],
      zoneFrom: "visions",
      zoneTo: "scene",
    });
    expect(hit!.snapshot.zones.scene).toContain(farEnemy);
    expect(hit!.snapshot.zones.visions).not.toContain(farEnemy);
    expect(hit!.snapshot.visionKnowledge.known[farEnemy]).toBeUndefined();
  });

  it("Bully emits no cue when no enemy is left in the visions", async () => {
    const harness = createHarness();
    for (const id of harness.dream.zones.visionIdsInOrder) {
      if (harness.dream.zones.card(id).kind === "enemy") harness.dream.zones.addToScene(id);
    }
    const captured = captureCueSnapshots(harness);
    await ENEMY_RULES.bully.resolveDark(harness.dream);
    expect(findCue(captured, "bullyYankEnemy")).toBeUndefined();
  });

  it("Home emits hearthSweep before removing its dark cards, then a real shuffle clears bookmarks", async () => {
    const harness = createHarness();
    const top = [powerCardId("dad"), "bmem:2", enemyCardId("boss"), "dmem:0", powerCardId("mom")];
    stackKnownTop(harness.dream, top);
    promoteLocation(harness.dream, "home");
    const knownTail = harness.dream.zones.visionIdsInOrder.find((id) => !top.includes(id))!;
    harness.dream.zones.moveVisionToBottom(knownTail);
    expect(harness.dream.snapshot.visionKnowledge.known[knownTail]).toBeDefined();
    const captured = captureCueSnapshots(harness);

    await harness.dream.start();

    const hit = findCue(captured, "hearthSweep");
    expect(hit).toBeDefined();
    expect(hit!.cue).toEqual({
      kind: "hearthSweep",
      sourceId: locationCardId("home"),
      targetIds: [enemyCardId("boss"), "dmem:0"],
      zoneFrom: "scene",
      zoneTo: "visions",
    });
    // Pre-mutation cue: the dark cards still sit in the scene at cue time.
    expect(hit!.snapshot.zones.scene).toEqual(top);
    expect(hit!.snapshot.zones.visions).not.toContain(enemyCardId("boss"));

    const snapshot = harness.dream.snapshot;
    expect(snapshot.zones.scene).toEqual([powerCardId("dad"), "bmem:2", powerCardId("mom")]);
    expect(snapshot.zones.visions).toContain(enemyCardId("boss"));
    expect(snapshot.zones.visions).toContain("dmem:0");

    const cues = harness.host.events.flatMap((event) => (event.type === "cue" ? [event.cue] : []));
    const hearthIndex = cues.findIndex((cue) => cue.kind === "hearthSweep");
    const shuffleIndex = cues.findIndex((cue) => cue.kind === "deckShuffle");
    expect(hearthIndex).toBeGreaterThanOrEqual(0);
    expect(shuffleIndex).toBeGreaterThan(hearthIndex);
    // Home returns with shuffle:true, so the real shuffle clears every bookmark.
    expect(snapshot.visionKnowledge.known).toEqual({});
  });

  it("Home emits no hearthSweep when nothing dark is in the scene", async () => {
    const harness = createHarness();
    stackKnownTop(harness.dream, [
      powerCardId("dad"),
      "bmem:0",
      "bmem:1",
      "bmem:2",
      powerCardId("mom"),
    ]);
    promoteLocation(harness.dream, "home");
    const captured = captureCueSnapshots(harness);
    await harness.dream.start();
    expect(findCue(captured, "hearthSweep")).toBeUndefined();
    expect(harness.dream.snapshot.zones.scene).toHaveLength(5);
  });

  it("Happy Place emits sunbeamDissolve before banishing the chosen dark memory", async () => {
    const harness = createHarness();
    stackKnownTop(harness.dream, ["bmem:0", "dmem:0", "bmem:1"]);
    promoteLocation(harness.dream, "happy");
    const captured = captureCueSnapshots(harness);

    await harness.dream.start();

    const hit = findCue(captured, "sunbeamDissolve");
    expect(hit).toBeDefined();
    expect(hit!.cue).toEqual({
      kind: "sunbeamDissolve",
      sourceId: locationCardId("happy"),
      targetIds: ["dmem:0"],
    });
    // Pre-mutation: the target is still face-up in the scene and not yet banished.
    expect(hit!.snapshot.zones.scene).toEqual(["bmem:0", "dmem:0", "bmem:1"]);
    expect(hit!.snapshot.zones.banished).toEqual([]);
    expect(hit!.snapshot.cards["dmem:0"]?.kind).toBe("dmem");

    const snapshot = harness.dream.snapshot;
    expect(snapshot.zones.banished).toEqual(["dmem:0"]);
    expect(snapshot.zones.scene).toEqual(["bmem:0", "bmem:1"]);
  });

  it("Happy Place emits no sunbeamDissolve when no dark memory can be banished", async () => {
    const harness = createHarness();
    stackKnownTop(harness.dream, ["dmem:0", "dmem:1", "dmem:2"]);
    promoteLocation(harness.dream, "happy");
    const captured = captureCueSnapshots(harness);
    await harness.dream.start();
    expect(findCue(captured, "sunbeamDissolve")).toBeUndefined();
    expect(harness.dream.snapshot.zones.scene).toHaveLength(3);
  });

  it("Nursing Home emits memoryFade before banishing its random target", async () => {
    const harness = createHarness();
    stackKnownTop(harness.dream, ["bmem:0", "bmem:1", "bmem:2", "bmem:3"]);
    promoteLocation(harness.dream, "nursing");
    const captured = captureCueSnapshots(harness);

    await harness.dream.start();

    const snapshot = harness.dream.snapshot;
    expect(snapshot.zones.banished).toHaveLength(1);
    const banished = snapshot.zones.banished[0]!;
    const hit = findCue(captured, "memoryFade");
    expect(hit).toBeDefined();
    expect(hit!.cue).toEqual({
      kind: "memoryFade",
      sourceId: locationCardId("nursing"),
      targetIds: [banished],
    });
    // Pre-mutation: the target is still in the scene and nothing is banished yet.
    expect(hit!.snapshot.zones.scene).toContain(banished);
    expect(hit!.snapshot.zones.scene).toHaveLength(4);
    expect(hit!.snapshot.zones.banished).toEqual([]);
    expect(snapshot.zones.scene).toHaveLength(3);
    expect(snapshot.zones.scene).not.toContain(banished);
  });

  it("Dormitory emits toneShift after setting the new tone and before logging it", async () => {
    const bright = createHarness();
    stackKnownTop(bright.dream, ["bmem:0", "bmem:1", "bmem:2", "bmem:3", enemyCardId("boss")]);
    promoteLocation(bright.dream, "dorm");
    const brightCaptured = captureCueSnapshots(bright);
    await bright.dream.start();

    const brightHit = findCue(brightCaptured, "toneShift");
    expect(brightHit).toBeDefined();
    expect(brightHit!.cue).toEqual({
      kind: "toneShift",
      sourceId: locationCardId("dorm"),
      meta: { tone: "b" },
    });
    expect(brightHit!.snapshot.cards[locationCardId("dorm")]).toMatchObject({
      tone: "b",
      origTone: "?",
    });
    expect(brightHit!.snapshot.log).not.toContain("The dormitory feels bright.");
    expect(bright.dream.snapshot.log).toContain("The dormitory feels bright.");

    const dark = createHarness();
    stackKnownTop(dark.dream, [
      enemyCardId("boss"),
      enemyCardId("ex"),
      enemyCardId("bully"),
      "bmem:0",
      "bmem:1",
    ]);
    promoteLocation(dark.dream, "dorm");
    const darkCaptured = captureCueSnapshots(dark);
    await dark.dream.start();
    expect(findCue(darkCaptured, "toneShift")!.cue).toEqual({
      kind: "toneShift",
      sourceId: locationCardId("dorm"),
      meta: { tone: "d" },
    });
    expect(dark.dream.snapshot.cards[locationCardId("dorm")]).toMatchObject({
      tone: "d",
      origTone: "?",
    });
  });

  it("Dormitory can emit toneShift with the uncertain tone on a tied scene", async () => {
    const harness = createHarness();
    for (const id of ["bmem:0", "bmem:1", enemyCardId("boss"), enemyCardId("ex")]) {
      harness.dream.zones.addToScene(id);
    }
    const dorm = harness.dream.zones.card(locationCardId("dorm"));
    const captured = captureCueSnapshots(harness);

    await LOCATION_RULES.dorm.enter!(harness.dream, dorm);

    const hit = findCue(captured, "toneShift");
    expect(hit!.cue).toEqual({
      kind: "toneShift",
      sourceId: locationCardId("dorm"),
      meta: { tone: "?" },
    });
    expect(hit!.snapshot.cards[locationCardId("dorm")]).toMatchObject({
      tone: "?",
      origTone: "?",
    });
  });

  it("Work Place emits workDrain after marking the random actor used", async () => {
    const harness = createHarness();
    stackTop(harness.dream, harness.dream.zones.visionIdsInOrder.filter((id) => id !== FEAR_CARD_ID).slice(0, 5));
    promoteLocation(harness.dream, "work");
    const captured = captureCueSnapshots(harness);

    await harness.dream.start();

    const drained = harness.dream.snapshot.actors.find((actor) => actor.rest === 1);
    expect(drained).toBeDefined();
    const hit = findCue(captured, "workDrain");
    expect(hit).toBeDefined();
    expect(hit!.cue).toEqual({
      kind: "workDrain",
      sourceId: locationCardId("work"),
      targetIds: [drained!.id],
    });
    // Post-mutation cue: the actor is already resting at cue time.
    expect(hit!.snapshot.actors.find((actor) => actor.id === drained!.id)?.rest).toBe(1);
    expect(hit!.snapshot.log.some((line) => line.startsWith("Work drains "))).toBe(false);
    expect(harness.dream.snapshot.log.some((line) => line.startsWith("Work drains "))).toBe(true);
  });

  it("Best Friend emits bffEchoTether before borrowing the ability and reports its upgrade state", async () => {
    const enemy = enemyCardId("boss");
    const base = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        if (request.title === "Which ability does your Best Friend do?") {
          return pickBoard(abilityActorId("fight"));
        }
        return pickBoard(enemy);
      },
    });
    base.dream.zones.addToScene(powerCardId("bff"));
    base.dream.zones.addToScene(enemy);
    const baseCaptured = captureCueSnapshots(base);

    await base.dream.usePower(powerCardId("bff"));

    const baseHit = findCue(baseCaptured, "bffEchoTether");
    expect(baseHit).toBeDefined();
    expect(baseHit!.cue).toEqual({
      kind: "bffEchoTether",
      sourceId: powerCardId("bff"),
      targetIds: [abilityActorId("fight")],
      meta: { upgraded: false },
    });
    // Emitted before the borrowed ability resolves: enemy still in scene, Fight not resting yet.
    expect(baseHit!.snapshot.zones.scene).toContain(enemy);
    expect(baseHit!.snapshot.actors.find((actor) => actor.id === abilityActorId("fight"))?.rest).toBe(0);
    const cueKinds = baseCaptured.map((entry) => entry.cue.kind);
    expect(cueKinds.indexOf("bffEchoTether")).toBeLessThan(cueKinds.indexOf("fightPush"));

    const upgraded = createHarness({
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
        if (request.title === "Which ability does your Best Friend do?") {
          return pickBoard(abilityActorId("fight"));
        }
        if (request.title === "Push a second card?") return pickBoard(null);
        return pickBoard(enemy);
      },
    });
    upgraded.dream.zones.addToScene(powerCardId("bff"));
    upgraded.dream.zones.addToScene(enemy);
    upgraded.dream.state.abilities.fight.upgraded = true;
    const upgradedCaptured = captureCueSnapshots(upgraded);

    await upgraded.dream.usePower(powerCardId("bff"));

    expect(findCue(upgradedCaptured, "bffEchoTether")!.cue).toEqual({
      kind: "bffEchoTether",
      sourceId: powerCardId("bff"),
      targetIds: [abilityActorId("fight")],
      meta: { upgraded: true },
    });
  });

  it("Hell emits hellEscalationFlip for every extra forced draw with steps starting at 1", async () => {
    const harness = createHarness();
    const top = [
      "bmem:0",
      "bmem:1",
      "bmem:2",
      enemyCardId("boss"),
      enemyCardId("ex"),
      enemyCardId("bully"),
      "dmem:0",
    ];
    stackKnownTop(harness.dream, top);
    promoteLocation(harness.dream, "hell");
    const captured = captureCueSnapshots(harness);

    await harness.dream.start();

    const hits = cuesOfKind(captured, "hellEscalationFlip");
    expect(hits.map((hit) => hit.cue)).toEqual([
      { kind: "hellEscalationFlip", targetIds: [enemyCardId("boss")], meta: { step: 1 } },
      { kind: "hellEscalationFlip", targetIds: [enemyCardId("ex")], meta: { step: 2 } },
      { kind: "hellEscalationFlip", targetIds: [enemyCardId("bully")], meta: { step: 3 } },
      { kind: "hellEscalationFlip", targetIds: ["dmem:0"], meta: { step: 4 } },
    ]);
    // Each cue fires after its draw: the card is already face-up in the scene.
    for (const hit of hits) {
      const drawn = hit.cue.targetIds[0]!;
      expect(hit.snapshot.zones.scene).toContain(drawn);
      expect(hit.snapshot.zones.visions).not.toContain(drawn);
    }
    expect(harness.dream.snapshot.zones.scene).toHaveLength(7);
  });

  it("Hell restarts its step counter at 1 when its extra reveal loop runs again", async () => {
    const harness = createHarness();
    for (const id of ["bmem:0", "bmem:1", enemyCardId("boss"), enemyCardId("ex")]) {
      harness.dream.zones.addToScene(id);
    }
    const next = enemyCardId("bully");
    ensureInVisions(harness.dream, next);
    harness.dream.zones.moveVisionToTop(next);
    const captured = captureCueSnapshots(harness);

    await LOCATION_RULES.hell.extraReveal!(
      harness.dream,
      harness.dream.zones.card(locationCardId("hell")),
    );

    const hits = cuesOfKind(captured, "hellEscalationFlip");
    expect(hits.map((hit) => hit.cue)).toEqual([
      { kind: "hellEscalationFlip", targetIds: [next], meta: { step: 1 } },
    ]);
    expect(harness.dream.snapshot.zones.scene).toHaveLength(5);
  });

  it("Hell skips hellEscalationFlip when a fourth-appearance fear crumbles out of the scene", async () => {
    const harness = createHarness();
    harness.dream.fear.appearances = 3;
    for (const id of ["bmem:0", "bmem:1", "bmem:2"]) {
      harness.dream.zones.addToScene(id);
    }
    ensureInVisions(harness.dream, FEAR_CARD_ID);
    const tail = [
      FEAR_CARD_ID,
      enemyCardId("boss"),
      enemyCardId("ex"),
      enemyCardId("bully"),
      "dmem:0",
    ];
    stackKnownTop(harness.dream, tail);
    const captured = captureCueSnapshots(harness);

    await LOCATION_RULES.hell.extraReveal!(
      harness.dream,
      harness.dream.zones.card(locationCardId("hell")),
    );

    const hits = cuesOfKind(captured, "hellEscalationFlip");
    expect(hits.some((hit) => hit.cue.targetIds.includes(FEAR_CARD_ID))).toBe(false);
    expect(hits.map((hit) => hit.cue.meta.step)).toEqual([1, 2, 3, 4]);
    for (const hit of hits) {
      expect(hit.snapshot.zones.scene).toContain(hit.cue.targetIds[0]);
    }
    expect(harness.dream.zones.hasInBanished(FEAR_CARD_ID)).toBe(true);
  });
});
