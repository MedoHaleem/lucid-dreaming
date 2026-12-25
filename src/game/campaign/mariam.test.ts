import { describe, expect, it } from "vitest";
import {
  createHarness,
  pickBoard,
  promoteLocation,
  setActiveLocation,
  stackKnownTop,
  takeFirst,
} from "../../test/helpers";
import type { Dream } from "../dream";
import { ENEMY_RULES } from "../enemies";
import { HeadlessHost } from "../headless-host";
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
  it("takes 2 from the highest bright card and grows by 2", async () => {
    const { dream } = createHarness({ patient });
    place(dream, { "bmem:2": 4, "ally:dad": 9, "dmem:2": 6, [PRESCRIPTION]: 3 });
    await ENEMY_RULES.mariam_prescription.resolveDark(dream, dream.zones.card(PRESCRIPTION));
    expect(dream.zones.sceneCards().map((card) => card.v)).toEqual([4, 7, 6, 5]);
    expect(dream.state.log.at(-1)).toBe(
      "the Melting Prescription runs over your Dad (now 7) and spreads (value 5).",
    );
  });

  it("stops at 0, never takes from an Anchored card, and grows all the same", async () => {
    const { dream } = createHarness({ patient });
    place(dream, { "bmem:2": 9, "bmem:9": 1, [PRESCRIPTION]: 3 });
    dream.zones.card("bmem:2").altered.anchored = true;
    const act = () => ENEMY_RULES.mariam_prescription.resolveDark(dream, dream.zones.card(PRESCRIPTION));
    await act();
    expect(dream.zones.sceneCards().map((card) => card.v)).toEqual([9, 0, 5]);
    await act();
    expect(dream.zones.sceneCards().map((card) => card.v)).toEqual([9, 0, 7]);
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
  const arrive = async (top: string[], pick: string | null) => {
    const asked: string[][] = [];
    const { dream } = createHarness({
      patient,
      responder: (request) => {
        if (request.kind !== "pickOnBoard") throw new Error(request.title);
        asked.push(request.candidateIds);
        return pickBoard(pick);
      },
    });
    promoteLocation(dream, "mariam_dawn");
    stackKnownTop(dream, top);
    await dream.start();
    return { dream, asked };
  };

  it("hands over one dark card of the player's choice", async () => {
    const { dream, asked } = await arrive(["dmem:2", "enemy:boss", "bmem:2"], "enemy:boss");
    expect(asked).toEqual([["dmem:2", "enemy:boss"]]);
    expect(dream.zones.visionIdsInOrder.at(-1)).toBe("enemy:boss");
    expect(dream.zones.sceneIdsInOrder).toEqual(["dmem:2", "bmem:2"]);
  });

  it("leaves everything where it is when the player declines", async () => {
    const { dream } = await arrive(["dmem:2", "enemy:boss", "bmem:2"], null);
    expect(dream.zones.sceneIdsInOrder).toEqual(["dmem:2", "enemy:boss", "bmem:2"]);
  });

  it("asks nothing without a dark card", async () => {
    const { asked } = await arrive(["bmem:9", "ally:dad", "bmem:2"], null);
    expect(asked).toEqual([]);
  });
});

describe("the Three A.M. Queue", () => {
  it.each([
    { resting: 0, cards: 4 },
    { resting: 2, cards: 6 },
    { resting: 5, cards: 7 },
  ])("brings $cards cards with $resting abilities resting", async ({ resting, cards }) => {
    const { dream } = createHarness({ patient, responder: takeFirst });
    promoteLocation(dream, "mariam_queue");
    stackKnownTop(dream, ["bmem:2", "bmem:5", "bmem:6", "bmem:7", "bmem:9", "ally:dad", "ally:mom"]);
    for (const key of ["fight", "run", "help", "embrace", "challenge"].slice(0, resting)) {
      dream.setActorRest(`ability:${key}`, 2);
    }
    await dream.start();
    expect(dream.zones.sceneIdsInOrder).toHaveLength(cards);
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
