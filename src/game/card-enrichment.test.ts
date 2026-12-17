import { describe, expect, it } from "vitest";
import {
  createHarness,
  pickBoard,
  setActiveLocation,
  stackKnownTop,
  promoteLocation,
} from "../test/helpers";
import { ENEMY_RULES } from "./enemies";
import {
  abilityActorId,
  enemyCardId,
  locationCardId,
  powerCardId,
  type DreamChoice,
  type MemoryRanks,
} from "./types";

const RANKS: MemoryRanks = {
  bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  dark: [7, 2, 3, 4, 5, 6, 7, 8, 9, 10],
};

const FRESH = { pacified: false, drained: false, transmuted: false };

function pickOne(cardId: string) {
  return (request: DreamChoice) => {
    if (request.kind !== "pickOnBoard") throw new Error("Expected a board pick");
    return pickBoard(cardId);
  };
}

describe("card snapshot enrichment", () => {
  it("exposes origV and default altered flags on every CardView, without the internal orig snapshot", () => {
    const { dream } = createHarness({ ranks: RANKS });
    const snapshot = dream.snapshot;
    for (const card of Object.values(snapshot.cards)) {
      expect(typeof card.origV).toBe("number");
      expect(card.altered).toEqual(FRESH);
      expect("orig" in card).toBe(false);
    }
    expect(snapshot.cards["bmem:0"]!.origV).toBe(1);
    expect(snapshot.cards["dmem:0"]!.origV).toBe(7);
    expect(snapshot.cards[powerCardId("dad")]!.origV).toBe(5);
    expect(snapshot.cards[enemyCardId("boss")]!.origV).toBe(4);
  });

  it("stores the rule tone as origTone only for locations, and keeps it across in-run tone changes", async () => {
    const { dream } = createHarness();
    let snapshot = dream.snapshot;
    expect(snapshot.cards[locationCardId("dorm")]).toMatchObject({ tone: "?", origTone: "?" });
    expect(snapshot.cards[locationCardId("hospital")]).toMatchObject({ tone: "d", origTone: "d" });
    expect(snapshot.cards[locationCardId("heaven")]).toMatchObject({ tone: "b", origTone: "b" });
    expect(snapshot.cards[locationCardId("school")]).toMatchObject({ tone: "d", origTone: "d" });
    expect(snapshot.cards["bmem:0"]!.origTone).toBeUndefined();
    expect("origTone" in snapshot.cards["bmem:0"]!).toBe(false);
    expect(snapshot.cards[powerCardId("dad")]!.origTone).toBeUndefined();
    expect(snapshot.cards[enemyCardId("boss")]!.origTone).toBeUndefined();

    stackKnownTop(dream, ["bmem:0", "bmem:1", "bmem:2", "bmem:3", enemyCardId("boss")]);
    promoteLocation(dream, "dorm");
    await dream.start();
    snapshot = dream.snapshot;
    expect(snapshot.cards[locationCardId("dorm")]).toMatchObject({ tone: "b", origTone: "?" });
    expect(dream.zones.card(locationCardId("dorm")).origTone).toBe("?");
  });

  it("Business Partner marks each drained bright card, keeps origV, and never drains dark cards", async () => {
    const { dream } = createHarness({ ranks: RANKS });
    const ally = powerCardId("dad");
    dream.zones.addToScene(ally);
    dream.zones.addToScene("bmem:0");
    dream.zones.addToScene("dmem:0");
    dream.zones.addToScene(enemyCardId("boss"));

    await ENEMY_RULES.partner.resolveDark(dream);

    const snapshot = dream.snapshot;
    expect(snapshot.cards[ally]).toMatchObject({
      v: 3,
      origV: 5,
      altered: { pacified: false, drained: true, transmuted: false },
    });
    expect(snapshot.cards["bmem:0"]).toMatchObject({
      v: 0,
      origV: 1,
      altered: { pacified: false, drained: true, transmuted: false },
    });
    expect(snapshot.cards["dmem:0"]).toMatchObject({ v: 7, origV: 7, altered: FRESH });
    expect(snapshot.cards[enemyCardId("boss")]).toMatchObject({ v: 4, origV: 4, altered: FRESH });
  });

  it("Make Peace marks a zeroed dark card pacified with origV preserved; base Embrace does not", async () => {
    const makePeace = createHarness({ ranks: RANKS, responder: pickOne("dmem:0") });
    makePeace.dream.zones.addToScene("dmem:0");
    makePeace.dream.state.abilities.embrace.upgraded = true;
    await makePeace.dream.play(abilityActorId("embrace"));

    expect(makePeace.dream.snapshot.cards["dmem:0"]).toMatchObject({
      kind: "dmem",
      v: 0,
      origV: 7,
      altered: { pacified: true, drained: false, transmuted: false },
    });
    expect(makePeace.dream.zones.hasInMemory("dmem:0")).toBe(true);

    const base = createHarness({ ranks: RANKS, responder: pickOne("dmem:0") });
    base.dream.zones.addToScene("dmem:0");
    await base.dream.play(abilityActorId("embrace"));

    expect(base.dream.snapshot.cards["dmem:0"]).toMatchObject({
      kind: "dmem",
      v: 7,
      origV: 7,
      altered: FRESH,
    });
  });

  it("Favorite Toy marks every zeroed target pacified, including a dark location, but not bright cards", async () => {
    const { dream } = createHarness({ ranks: RANKS });
    const enemy = enemyCardId("boss");
    const brightAlly = powerCardId("dad");
    dream.zones.addToScene(enemy);
    dream.zones.addToScene("dmem:0");
    dream.zones.addToScene(brightAlly);
    const hospital = setActiveLocation(dream, "hospital");

    await dream.usePower(powerCardId("toy"));

    const snapshot = dream.snapshot;
    expect(snapshot.cards[enemy]).toMatchObject({
      v: 0,
      origV: 4,
      altered: { pacified: true, drained: false, transmuted: false },
    });
    expect(snapshot.cards["dmem:0"]).toMatchObject({
      v: 0,
      origV: 7,
      altered: { pacified: true, drained: false, transmuted: false },
    });
    expect(snapshot.cards[hospital]).toMatchObject({
      v: 0,
      origV: 4,
      altered: { pacified: true, drained: false, transmuted: false },
    });
    expect(snapshot.cards[brightAlly]).toMatchObject({ v: 5, origV: 5, altered: FRESH });
  });

  it("Imaginary Friend marks the transmuted card and keeps its value and origV", async () => {
    const { dream } = createHarness({ ranks: RANKS, responder: pickOne("dmem:1") });
    dream.zones.addToScene("dmem:1");

    await dream.usePower(powerCardId("imag"));

    const snapshot = dream.snapshot;
    expect(snapshot.cards["dmem:1"]).toMatchObject({
      kind: "bmem",
      text: "Seen in a new light.",
      v: 2,
      origV: 2,
      altered: { pacified: false, drained: false, transmuted: true },
    });
    expect(dream.zones.alignmentOf("dmem:1")).toBe("bright");
  });

  it("resetCard clears all three flags and restores kind/value/text, while ordinary addToScene keeps them", async () => {
    const { dream } = createHarness({ ranks: RANKS });
    const { zones } = dream;
    const enemy = enemyCardId("boss");
    const ally = powerCardId("dad");

    // Pacified by Favorite Toy and drained by Business Partner.
    zones.addToScene(enemy);
    zones.addToScene(ally);
    await dream.usePower(powerCardId("toy"));
    await ENEMY_RULES.partner.resolveDark(dream);
    expect(dream.snapshot.cards[enemy]!.altered.pacified).toBe(true);
    expect(dream.snapshot.cards[ally]!.altered.drained).toBe(true);
    expect(dream.snapshot.cards[ally]!.v).toBe(3);

    // Ordinary addToScene is not a fresh reset: the flags persist.
    zones.addToScene(enemy);
    zones.addToScene(ally);
    expect(dream.snapshot.cards[enemy]!.altered.pacified).toBe(true);
    expect(dream.snapshot.cards[ally]!.altered.drained).toBe(true);

    // A fresh return to the visions restores orig and clears every flag.
    zones.returnToVisions(enemy, { shuffle: false, fresh: true });
    zones.returnToVisions(ally, { shuffle: false, fresh: true });

    const snapshot = dream.snapshot;
    expect(snapshot.cards[enemy]).toMatchObject({ v: 4, origV: 4, kind: "enemy", altered: FRESH });
    expect(snapshot.cards[ally]).toMatchObject({ v: 5, origV: 5, kind: "ally", altered: FRESH });

    // A transmuted card also resets back to dark and loses its flag.
    const transmuted = createHarness({ ranks: RANKS, responder: pickOne("dmem:1") });
    transmuted.dream.zones.addToScene("dmem:1");
    await transmuted.dream.usePower(powerCardId("imag"));
    expect(transmuted.dream.snapshot.cards["dmem:1"]!.altered.transmuted).toBe(true);
    transmuted.dream.zones.returnToVisions("dmem:1", { shuffle: false, fresh: true });
    const reset = transmuted.dream.snapshot.cards["dmem:1"]!;
    expect(reset).toMatchObject({
      v: 2,
      origV: 2,
      kind: "dmem",
      text: "Banishes a bright memory.",
      altered: FRESH,
    });
  });

  it("returns altered as a copied plain object so snapshot consumers cannot mutate engine state", async () => {
    const { dream } = createHarness({ ranks: RANKS });
    dream.zones.addToScene(enemyCardId("boss"));
    await dream.usePower(powerCardId("toy"));
    const snapshot = dream.snapshot;
    const enemy = enemyCardId("boss");
    expect(snapshot.cards[enemy]!.altered.pacified).toBe(true);

    snapshot.cards[enemy]!.altered.pacified = false;
    snapshot.cards[enemy]!.altered.drained = true;

    const fresh = dream.snapshot;
    expect(fresh.cards[enemy]!.altered).toEqual({
      pacified: true,
      drained: false,
      transmuted: false,
    });
    expect(JSON.parse(JSON.stringify(fresh.cards[enemy]!.altered))).toEqual({
      pacified: true,
      drained: false,
      transmuted: false,
    });
  });
});
