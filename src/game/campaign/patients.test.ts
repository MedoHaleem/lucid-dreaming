import { describe, expect, it } from "vitest";
import { createHarness, DEFAULT_RANKS, takeFirst } from "../../test/helpers";
import { BASE_DECK } from "../deck";
import { ALL_ENEMY_IDS, ENEMY_RULES } from "../enemies";
import { isBossFearId, isExpansionCardId } from "../expansion";
import { ALL_LOCATION_IDS, LOCATION_RULES } from "../locations";
import { ALL_ALLY_IDS, POWER_RULES } from "../powers";
import { createRandom } from "../random";
import type { Card, CardKind } from "../types";
import { FIRST_CARDS, openOnPatient, type PatientDeck } from "./patient";
import { PATIENT_DECKS } from "./patients";
import { PATIENT_IDS, PATIENT_STORIES } from "./story";

const patients = PATIENT_IDS.map((id) => [id, PATIENT_DECKS[id]] as const);

function dealt(patient?: PatientDeck): readonly Card[] {
  return createHarness({ patient }).dream.zones.allCards();
}

/** The card values of one kind (and place tone), lowest first. */
function values(cards: readonly Card[], kind: CardKind, tone?: string): number[] {
  return cards
    .filter((card) => card.kind === kind && card.tone === tone)
    .map((card) => card.v)
    .sort((a, b) => a - b);
}

describe.each(patients)("%s's deck", (id, patient) => {
  const own = dealt(patient).filter((card) => card.id.includes(`:${id}`));

  it("deals 58 cards worth exactly what the base deck is worth, kind by kind", () => {
    const { dream } = createHarness({ patient });
    const cards = dream.zones.allCards();
    const abilities = dream.snapshot.actors.filter((actor) => actor.kind === "ability");
    expect(new Set(cards.map((card) => card.id)).size + abilities.length).toBe(58);

    const base = dealt();
    for (const kind of ["bmem", "dmem", "ally", "enemy", "fear"] as const) {
      expect(values(cards, kind), kind).toEqual(values(base, kind));
    }
    for (const tone of ["b", "d", "?"]) {
      expect(values(cards, "loc", tone), tone).toEqual(values(base, "loc", tone));
    }
  });

  it("gives every memory the weight the story sets, whatever ranks are passed in", () => {
    const { dream } = createHarness({ patient, ranks: { bright: [], dark: [] } });
    for (const side of ["bright", "dark"] as const) {
      expect([...patient.ranks[side]].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      const weights = patient[side].map((memory) => dream.zones.card(memory.id).v);
      expect(weights).toEqual(patient.ranks[side]);

      // Heavy, but not simply the four heaviest.
      const ownWeights = weights.slice(0, 4);
      expect(ownWeights.reduce((sum, weight) => sum + weight, 0)).toBeGreaterThan(22);
      expect(Math.min(...ownWeights)).toBeLessThan(7);
    }
  });

  it("trades 14 cards and keeps the rest, the Guardian Angel and six memories a side among them", () => {
    expect(own).toHaveLength(14);
    const baseIds = new Set(dealt().map((card) => card.id));
    const added = dealt(patient).filter((card) => !baseIds.has(card.id));
    expect(added.map((card) => card.id)).toEqual(own.map((card) => card.id));
    expect(patient.allyIds).toContain("angel");
    expect(patient.allyIds).not.toContain("mate");
    for (const gone of ["dentist", "partner"]) expect(patient.enemyIds).not.toContain(gone);
    for (const gone of ["heaven", "hell"]) expect(patient.locationIds).not.toContain(gone);
    expect(patient.bright.filter((memory) => BASE_DECK.bright.includes(memory))).toHaveLength(6);
    expect(patient.dark.filter((memory) => BASE_DECK.dark.includes(memory))).toHaveLength(6);
    const names = [...patient.bright, ...patient.dark].map((memory) => memory.name);
    for (const gone of ["your romantic date", "your Addiction", "your Bad Break Up"]) {
      expect(names).not.toContain(gone);
    }
  });

  it("has a fear of its own that is not a Boss Fear", () => {
    const { dream } = createHarness({ patient });
    expect(dream.fear.cardId).toBe(`fear:${id}`);
    expect(dream.zones.hasVision(`fear:${id}`)).toBe(true);
    expect(dream.zones.allCards().filter((card) => card.kind === "fear")).toHaveLength(1);
    expect(isBossFearId(`fear:${id}`)).toBe(false);
    expect(patient.fear.text).toContain(
      "If it reaches your memory, you wake troubled at once, whatever the score. It cannot be banished.",
    );
  });

  it("stays out of the lists that decide base and expansion deals", () => {
    const pools: readonly string[] = [
      ...ALL_ALLY_IDS,
      ...ALL_ENEMY_IDS,
      ...ALL_LOCATION_IDS,
      ...[...BASE_DECK.bright, ...BASE_DECK.dark].map((memory) => memory.id),
    ];
    for (const card of own) {
      expect(pools, card.id).not.toContain(card.contentId);
      expect(isExpansionCardId(card.id), card.id).toBe(false);
    }
  });

  it("tells the player what each place does after dark before they end the turn", () => {
    for (const place of patient.locationIds) {
      const rule = LOCATION_RULES[place];
      // The Toy Store pins the card it keeps instead of writing a line.
      if (place !== "store") expect(Boolean(rule.afterDarkText), place).toBe(Boolean(rule.afterDark));
    }
  });

  it("puts bright memories on the bright side and lets dark ones banish them", async () => {
    for (const memory of patient.bright.slice(0, 4)) {
      const { dream } = createHarness({ patient });
      const weight = dream.zones.card(memory.id).v;
      dream.zones.moveToMemory(memory.id);
      expect(dream.snapshot.score.contests[1]).toMatchObject({ brightCount: 1, darkCount: 0 });
      expect(dream.snapshot.score.bright).toBe(weight + 5);
    }
    for (const memory of patient.dark.slice(0, 4)) {
      const { dream } = createHarness({ patient, responder: takeFirst });
      dream.zones.addToScene(memory.id);
      dream.zones.addToScene("bmem:2");
      await dream.endTurn();
      expect(dream.zones.hasInBanished("bmem:2"), memory.name).toBe(true);
      expect(dream.state.log).toContain(`${memory.name} banishes Building A Fort.`);
    }
  });
});

describe.each(patients)("the first round of %s's dream", (id, patient) => {
  const own = (cardId: string): boolean => cardId.includes(`:${id}_`);
  const carries = [undefined, ...patient.carry];

  it("draws at least the cards that are set for it, at every place", () => {
    for (const place of patient.locationIds) {
      expect(LOCATION_RULES[place].draw, place).toBeGreaterThanOrEqual(FIRST_CARDS);
    }
  });

  it("holds a card of the patient's in 10,000 deals, or the memory carried in", () => {
    const deck = dealt(patient).filter((card) => card.kind !== "loc").map((card) => card.id).sort();
    const wrong: string[] = [];
    const reached = new Set<number>();
    for (const carry of carries) {
      for (let seed = 0; seed < 10_000; seed++) {
        const { zones } = createHarness({ patient, carry, seed }).dream;
        const visions = zones.visionIdsInOrder;
        const room = zones.lockedRoomIdsInOrder;
        const first = visions.slice(0, FIRST_CARDS);
        const fearAt = visions.indexOf(patient.fear.cardId);
        if (carry) reached.add(first.indexOf(carry));
        const fine =
          (carry ? first.includes(carry) : first.some(own)) &&
          room.length === 3 &&
          fearAt >= Math.ceil((visions.length - 1) / 2) &&
          room.every((cardId, index) => zones.card(cardId).seen === (index === 0));
        const whole = seed % 100 > 0 || [...visions, ...room].sort().join() === deck.join();
        if (!fine || !whole) wrong.push(`${carry} ${seed}`);
      }
    }
    expect(wrong).toEqual([]);
    expect([...reached].sort(), "it is not always the same card in the row").toEqual([0, 1, 2]);
  }, 60_000);

  it("trades two cards at most, and never the fear", () => {
    for (let seed = 0; seed < 300; seed++) {
      const cards = createRandom(seed).shuffle(
        dealt(patient).filter((card) => card.kind !== "loc" && card.kind !== "fear").map((card) => card.id),
      );
      cards.splice(30, 0, patient.fear.cardId);
      for (const carry of carries) {
        const [roomIds, visionIds] = [cards.slice(0, 3), cards.slice(3)];
        openOnPatient(patient, { roomIds, visionIds }, createRandom(seed), carry);
        const after = [...roomIds, ...visionIds];
        expect(roomIds).toHaveLength(3);
        expect([0, 2]).toContain(after.filter((cardId, index) => cardId !== cards[index]).length);
        expect([...after].sort()).toEqual([...cards].sort());
        expect(after[30]).toBe(patient.fear.cardId);
      }
    }
  });

  it("reveals it face up once the dream starts", async () => {
    for (const carry of carries) {
      for (let seed = 0; seed < 300; seed++) {
        const { dream, host } = createHarness({ patient, carry, seed, responder: takeFirst });
        await dream.start();
        const revealed = host.events.flatMap((event) =>
          event.type === "cue" && event.cue.kind === "cardDeal" ? [event.cue.cardId] : [],
        );
        expect(carry ? revealed.includes(carry) : revealed.some(own), `${carry} ${seed}`).toBe(true);
      }
    }
  });

  it("marks the carried memory and no other card", () => {
    const [first] = patient.carry;
    const marked = (carry?: string): string[] =>
      Object.values(createHarness({ patient, carry }).dream.snapshot.cards)
        .filter((card) => card.carried)
        .map((card) => card.id);
    expect(marked(first)).toEqual([first]);
    expect(marked()).toEqual([]);
  });

  it("takes only a memory the patient offers", () => {
    for (const memory of patient.carry) expect(patient.bright.map((entry) => entry.id)).toContain(memory);
    expect(() => createHarness({ patient, carry: "bmem:2" })).toThrow(/no such memory/);
    expect(() => createHarness({ ranks: DEFAULT_RANKS, carry: patient.carry[0] })).toThrow(/no such memory/);
  });

  it("is asked for and agreed to in lines of the script's length", () => {
    const { offer } = PATIENT_STORIES[id];
    expect(offer.map(({ who }) => who)).toEqual(["banisher", id]);
    for (const { text } of offer) expect(text.length, text).toBeLessThanOrEqual(130);
  });
});

describe("the unique cards", () => {
  it("are the ones in the PRD, with its values", () => {
    const cards = Object.fromEntries(
      patients.map(([id, patient]) => [
        id,
        dealt(patient)
          .filter((card) => card.id.includes(`:${id}`) && !card.kind.endsWith("mem"))
          .map((card) => [card.id, card.name, card.v]),
      ]),
    );
    expect(cards).toEqual({
      mariam: [
        ["ally:mariam_senior", "the Senior Pharmacist", 4],
        ["enemy:mariam_prescription", "the Melting Prescription", 3],
        ["enemy:mariam_phone", "the Ringing Phone", 4],
        ["fear:mariam", "The Wrong Name", 15],
        ["loc:mariam_queue", "the Three A.M. Queue", 4],
        ["loc:mariam_dawn", "the Pharmacy At Dawn", 4],
      ],
      kamal: [
        ["ally:kamal_ahwagy", "the Ahwagy Who Remembers", 4],
        ["enemy:kamal_map", "the Unlabelled Map", 3],
        ["enemy:kamal_street", "the Erased Street", 4],
        ["fear:kamal", "The Empty Chair", 15],
        ["loc:kamal_classroom", "the Silent Classroom", 4],
        ["loc:kamal_ahwa", "the Ahwa Of Stars", 4],
      ],
    });
    const memories = patients.map(([id, { bright, dark }]) =>
      [...bright, ...dark].filter((memory) => memory.id.includes(id)).map((m) => [m.id, m.name]),
    );
    expect(memories).toEqual([
      [
        ["bmem:mariam_0", "the Child Who Got Better"],
        ["bmem:mariam_1", "Tea Before Sunrise"],
        ["bmem:mariam_2", "your Sister's Voice Note"],
        ["bmem:mariam_3", "your First White Coat"],
        ["dmem:mariam_0", "the Box You Didn't Check"],
        ["dmem:mariam_1", "Twelve Hours Standing"],
        ["dmem:mariam_2", "the Shaking Hand"],
        ["dmem:mariam_3", "the Sharp Word You Regret"],
      ],
      [
        ["bmem:kamal_0", "A Student Says Hello"],
        ["bmem:kamal_1", "Chalk On your Sleeves"],
        ["bmem:kamal_2", "the Class Trip Up The Nile"],
        ["bmem:kamal_3", "A Call From Abroad"],
        ["dmem:kamal_0", "the Unanswered Register"],
        ["dmem:kamal_1", "the Silent Black Phone"],
        ["dmem:kamal_2", "your Last School Bell"],
        ["dmem:kamal_3", "the Face You Can't Place"],
      ],
    ]);
  });

  it("each sit in the rule table under their own id", () => {
    for (const table of [POWER_RULES, ENEMY_RULES, LOCATION_RULES]) {
      for (const [id, rule] of Object.entries(table)) expect(rule.id).toBe(id);
    }
  });
});
