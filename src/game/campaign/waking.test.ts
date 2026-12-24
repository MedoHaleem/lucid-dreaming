import { describe, expect, it } from "vitest";
import { createHarness, takeFirst } from "../../test/helpers";
import type { Dream } from "../dream";
import type { DreamSnapshot } from "../types";
import { PATIENT_DECKS } from "./patients";
import { PATIENT_IDS, PATIENT_STORIES } from "./story";
import { howItWent } from "./waking";

function dreamWith(memory: Record<string, number>, patient: "mariam" | "kamal" = "mariam"): Dream {
  const { dream } = createHarness({ patient: PATIENT_DECKS[patient] });
  for (const [id, value] of Object.entries(memory)) {
    dream.zones.card(id).v = value;
    dream.zones.moveToMemory(id);
  }
  return dream;
}

const over = (dream: Dream, byFear?: true): DreamSnapshot => ({
  ...dream.snapshot,
  outcome: { why: "", title: dream.snapshot.score.title, ...(byFear && { byFear }) },
});

describe("how a patient's dream went", () => {
  it("names two bright memories, the patient's own before stronger ones", () => {
    const own = PATIENT_DECKS.mariam.bright.slice(0, 4);
    const other = PATIENT_DECKS.mariam.bright[5]!;
    const one = over(dreamWith({ [other.id]: 10, [own[1]!.id]: 2 }));
    expect(howItWent(one, "mariam").kept).toEqual([own[1]!.name, other.name]);
    const all = over(dreamWith({ [other.id]: 10, [own[0]!.id]: 1, [own[1]!.id]: 2, [own[2]!.id]: 3 }));
    expect(howItWent(all, "mariam").kept).toEqual([own[2]!.name, own[1]!.name]);
  });

  it("names nothing when only dark cards, allies or places came back", () => {
    const { kept, outcome, scene } = howItWent(over(dreamWith({ "dmem:mariam_0": 5, "ally:dad": 3 })), "mariam");
    expect({ kept, outcome, scene }).toEqual({ kept: [], outcome: "dark", scene: "dark" });
  });

  it("tells the fear from the score, also when more bright than dark was there", () => {
    const dream = dreamWith({ "bmem:kamal_0": 30, "fear:kamal": 1 }, "kamal");
    expect(howItWent(over(dream, true), "kamal")).toMatchObject({ outcome: "dark", scene: "fear" });
    expect(howItWent(over(dreamWith({ "bmem:kamal_0": 5 }, "kamal")), "kamal")).toMatchObject({ outcome: "bright", scene: "bright" });
    expect(howItWent(over(dreamWith({}, "kamal")), "kamal")).toMatchObject({ outcome: "tie", scene: "tie" });
  });

  it("says what became of the memory that was carried in, once", () => {
    const [first, second] = PATIENT_DECKS.mariam.bright;
    const snapshot = over(dreamWith({ [first!.id]: 5 }));
    expect(howItWent(snapshot, "mariam", first!.id)).toMatchObject({ kept: [], carried: { name: first!.name, kept: true } });
    expect(howItWent(snapshot, "mariam", second!.id)).toMatchObject({ kept: [first!.name], carried: { name: second!.name, kept: false } });
    expect(howItWent(snapshot, "mariam").carried).toBeNull();
    expect(howItWent(snapshot, "mariam", "bmem:nobody").carried).toBeNull();
  });

  it("hears from the dream itself whether the fear ended it", async () => {
    const ends = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const { dream } = createHarness({ patient: PATIENT_DECKS.kamal, seed, responder: takeFirst });
      await dream.start();
      while (!dream.snapshot.outcome) await dream.endTurn();
      const { snapshot } = dream;
      const caught = snapshot.zones.memory.includes("fear:kamal");
      expect(howItWent(snapshot, "kamal").scene === "fear", `seed ${seed}`).toBe(caught);
      ends.add(String(caught));
    }
    expect(ends).toContain("true");
  });
});

describe("the scenes after a dream", () => {
  const scenes = PATIENT_IDS.flatMap((id) => Object.entries(PATIENT_STORIES[id].waking).map(([scene, lines]) => ({ id, scene, lines })));

  it("keep to the lengths and speakers of the script", () => {
    for (const { id, scene, lines } of scenes) {
      expect(lines.length, `${id}.${scene}`).toBeLessThanOrEqual(6);
      for (const { who, text } of lines) {
        expect(text.length, text).toBeLessThanOrEqual(180);
        expect([id, "banisher", "narrator"]).toContain(who);
      }
    }
  });

  it("send him back in only after the patient's own last word", () => {
    for (const { id, scene, lines } of scenes) if (scene !== "bright") expect(lines.at(-1)!.who, `${id}.${scene}`).toBe(id);
  });

  it("never call a dream short, because it may have run to its end", () => {
    for (const { lines } of scenes) for (const { text } of lines) expect(text).not.toMatch(/\bearly\b/i);
  });
});
