import { describe, expect, it } from "vitest";
import {
  createHarness,
  pickBoard,
  setActiveLocation,
  stackKnownTop,
  takeFirst,
} from "../../test/helpers";
import type { Dream } from "../dream";
import { ENEMY_RULES } from "../enemies";
import { HeadlessHost } from "../headless-host";
import { computeEndTurnPreview } from "../preview";
import { createRandom } from "../random";
import type { DreamAnswer, DreamChoice } from "../types";
import { PATIENT_DECKS } from "./patients";

const patient = PATIENT_DECKS.mariam;
const SENIOR = "ally:mariam_senior";
const PRESCRIPTION = "enemy:mariam_prescription";
const PHONE = "enemy:mariam_phone";

function place(dream: Dream, cards: Record<string, number>): void {
  for (const [id, value] of Object.entries(cards)) {
    dream.zones.addToScene(id);
    dream.zones.card(id).v = value;
  }
}

describe("the Senior Pharmacist", () => {
  it("takes 1 round off every resting ability and leaves allies alone", async () => {
    const { dream } = createHarness({ patient });
    expect(dream.powerAvailability(SENIOR)).toEqual({ ok: false, reason: "no ability is resting" });

    dream.zones.addToScene("ally:dad");
    dream.zones.recruitAllyFromScene("ally:dad", null);
    dream.setActorRest("ally:dad", 2);
    dream.setActorRest("ability:fight", 2);
    dream.setActorRest("ability:run", 1);

    await dream.usePower(SENIOR);

    expect(dream.actorRest("ability:fight")).toBe(1);
    expect(dream.actorRest("ability:run")).toBe(0);
    expect(dream.actorRest("ability:embrace")).toBe(0);
    expect(dream.actorRest("ally:dad")).toBe(2);
    expect(dream.state.log.at(-1)).toMatch(/^the Senior Pharmacist covers for Fight and Run/);
  });
});

describe("the Melting Prescription", () => {
  it("trades the highest bright card with the lowest dark memory", async () => {
    const { dream } = createHarness({ patient });
    place(dream, { "bmem:2": 4, "ally:dad": 9, "dmem:2": 6, "dmem:3": 2, [PRESCRIPTION]: 3 });
    dream.zones.card("dmem:3").altered.pacified = true;

    await ENEMY_RULES.mariam_prescription.resolveDark(dream, dream.zones.card(PRESCRIPTION));

    expect(dream.zones.sceneCards().map((card) => card.v)).toEqual([4, 2, 6, 9, 3]);
    expect(dream.zones.card("dmem:3").altered.pacified).toBe(false);
    expect(dream.state.log.at(-1)).toMatch(/^the Melting Prescription swaps your Dad/);
  });

  it("does nothing unless the bright card is higher, and never takes an Anchored card", async () => {
    const { dream } = createHarness({ patient });
    place(dream, { "bmem:2": 9, "bmem:9": 5, "dmem:2": 5 });
    dream.zones.card("bmem:2").altered.anchored = true;
    await ENEMY_RULES.mariam_prescription.resolveDark(dream);
    expect(dream.zones.sceneCards().map((card) => card.v)).toEqual([9, 5, 5]);
    expect(dream.state.log).toEqual([]);
  });
});

describe("the Ringing Phone", () => {
  it("costs one more real round for each ability used, and only for those", async () => {
    const restsNextRound = async (withPhone: boolean) => {
      const { dream } = createHarness({ patient, responder: takeFirst });
      setActiveLocation(dream, "prison");
      dream.state.round = 1;
      if (withPhone) place(dream, { [PHONE]: 4 });
      stackKnownTop(dream, ["bmem:2", "bmem:5", "bmem:6", "bmem:7"]);
      dream.state.abilitiesPlayedThisRound = ["fight", "help"];
      dream.setActorRest("ability:fight", 2);
      dream.setActorRest("ability:help", 1);
      dream.setActorRest("ability:embrace", 2);
      await dream.endTurn();
      return ["fight", "help", "embrace"].map((key) => dream.actorRest(`ability:${key}`));
    };

    expect(await restsNextRound(false)).toEqual([1, 0, 1]);
    expect(await restsNextRound(true)).toEqual([2, 1, 1]);
  });

  it("does not count an ability your Best Friend did", async () => {
    const { dream } = createHarness({
      patient,
      responder: (request) =>
        request.kind === "pickOnBoard"
          ? pickBoard(["ability:fight", "dmem:2"].find((id) => request.candidateIds.includes(id)) ?? null)
          : takeFirst(request, dream.snapshot),
    });
    setActiveLocation(dream, "prison");
    place(dream, { "ally:bff": 3, "dmem:2": 2, [PHONE]: 4 });
    dream.zones.recruitAllyFromScene("ally:bff", null);
    dream.setActorRest("ability:fight", 1);

    await dream.play("ally:bff");
    expect(dream.zones.hasInScene("dmem:2")).toBe(false);
    await ENEMY_RULES.mariam_phone.resolveDark(dream);
    expect(dream.actorRest("ability:fight")).toBe(1);

    await dream.play("ability:challenge");
    const rest = dream.actorRest("ability:challenge");
    await ENEMY_RULES.mariam_phone.resolveDark(dream);
    expect(dream.actorRest("ability:challenge")).toBe(rest + 1);
    expect(dream.actorRest("ability:fight")).toBe(1);
  });

  it("leaves an ability that is ready again alone", async () => {
    const { dream } = createHarness({ patient });
    dream.state.abilitiesPlayedThisRound = ["fight"];
    await ENEMY_RULES.mariam_phone.resolveDark(dream);
    expect(dream.actorRest("ability:fight")).toBe(0);
    expect(dream.state.log).toEqual([]);
  });
});

describe("the Pharmacy At Dawn", () => {
  it.each([
    { used: 2, value: 11 },
    { used: 3, value: 8 },
  ])("with $used of 3 actions used the highest bright memory ends at $value", async ({ used, value }) => {
    const { dream } = createHarness({ patient, responder: takeFirst });
    setActiveLocation(dream, "mariam_dawn");
    place(dream, { "ally:dad": 9, "bmem:2": 4, "bmem:mariam_0": 8 });
    dream.state.used = used;
    expect(computeEndTurnPreview(dream.snapshot).afterDarkEffect).toBe("mariam_dawn");

    await dream.endTurn();

    expect(dream.zones.hasInMemory("bmem:mariam_0")).toBe(true);
    expect(dream.zones.card("bmem:mariam_0").v).toBe(value);
    expect(dream.zones.card("bmem:2").v).toBe(4);
  });

  it("promises nothing when the Annoying Neighbor banishes it first", async () => {
    const { dream } = createHarness({ patient, responder: takeFirst });
    const dawn = setActiveLocation(dream, "mariam_dawn");
    place(dream, { "bmem:2": 4, "enemy:neighbor": 2 });
    const preview = computeEndTurnPreview(dream.snapshot);
    expect(preview.locTransition).toBe("BANISHED_BY_NEIGHBOR");
    expect(preview.afterDarkEffect).toBeNull();

    await dream.endTurn();
    expect(dream.zones.hasInBanished(dawn)).toBe(true);
    expect(dream.zones.card("bmem:2").v).toBe(4);
  });

  it("counts earned actions too", async () => {
    const { dream } = createHarness({ patient, responder: takeFirst });
    setActiveLocation(dream, "mariam_dawn");
    place(dream, { "bmem:2": 4 });
    dream.state.bonus = 1;
    dream.state.used = 3;
    await dream.endTurn();
    expect(dream.zones.card("bmem:2").v).toBe(7);
  });
});

describe("the Three A.M. Queue", () => {
  it("refuses the third ability of the turn, but not a borrowed one", () => {
    const { dream } = createHarness({ patient });
    setActiveLocation(dream, "mariam_queue");
    place(dream, { [PHONE]: 4 });
    dream.state.uses = 1;
    expect(dream.actorAvailability("ability:fight").playable).toBe(true);
    dream.state.uses = 2;
    expect(dream.actorAvailability("ability:fight")).toEqual({
      playable: false,
      whyNot: "only 2 abilities in the Three A.M. Queue",
    });
    expect(dream.powerAvailability("ally:bff").ok).toBe(true);
    expect(computeEndTurnPreview(dream.snapshot).afterDarkEffect).toBeNull();
  });
});

describe("The Wrong Name", () => {
  const restRun = (request: DreamChoice): DreamAnswer => {
    expect(request.title).toBe("The Wrong Name: choose a ready ability to rest 1.");
    return pickBoard("ability:run");
  };

  it("rests one chosen ability each time it appears", async () => {
    const { dream } = createHarness({ patient, responder: restRun });
    stackKnownTop(dream, ["fear:mariam"]);
    await dream.drawVision();
    expect(dream.actorRest("ability:run")).toBe(1);
    expect(dream.state.log).toEqual([
      "The Wrong Name appears (value 15).",
      "The Wrong Name rests Run.",
    ]);
  });

  it("does the same in a fork, without touching the original dream", async () => {
    const { dream } = createHarness({ patient });
    stackKnownTop(dream, ["fear:mariam"]);
    const fork: Dream = dream.fork({
      host: new HeadlessHost(() => fork.snapshot, restRun),
      rng: createRandom(1),
    });
    await fork.drawVision();
    expect(fork.actorRest("ability:run")).toBe(1);
    expect(dream.actorRest("ability:run")).toBe(0);
    expect(dream.fear.appearances).toBe(0);
  });
});
