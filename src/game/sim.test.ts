/// <reference types="node" />
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHarness } from "../test/helpers";
import { PATIENT_DECKS } from "./campaign/patients";
import { Dream } from "./dream";
import { TERROR_IDS } from "./expansion";
import { POWER_RULES } from "./powers";
import {
  brightPointsLost,
  createExpertResponder,
  readBrightState,
  runCardMarginalAudit,
  runSimBatch,
  simulateSingleRun,
  type SimPolicy,
} from "./sim";
import {
  abilityActorId,
  powerCardId,
  terrorCardId,
  type DreamChoice,
  type ExpansionConfig,
} from "./types";

const MODE_A: ExpansionConfig = { poolMode: "dream-weave", depth: 2, edition: "full" };

/** A dream whose prompts are answered by the simulator's own policy. */
function createSimHarness() {
  const harness = createHarness({
    responder: (request) => createExpertResponder(() => harness.dream)(request),
  });
  return harness;
}

function placeInScene(dream: Dream, values: Record<string, number>): void {
  for (const [cardId, value] of Object.entries(values)) {
    dream.zones.addToScene(cardId);
    dream.zones.card(cardId).v = value;
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("simulator policy", () => {
  it("Pet brings back the best banished bright card", async () => {
    const { dream } = createSimHarness();
    for (const [index, value] of [3, 9, 5].entries()) {
      dream.zones.moveToBanished(`bmem:${index}`);
      dream.zones.card(`bmem:${index}`).v = value;
    }
    await dream.usePower(powerCardId("pet"));
    expect(dream.zones.sceneIdsInOrder).toEqual(["bmem:1"]);
  });

  it.each([["d", "b"], ["b", "d"], ["d", "?"]] as const)(
    "Soul Mate brings the better place next (top two: %s, %s)",
    async (first, second) => {
      const { dream } = createSimHarness();
      const top = dream.zones.locationIdsInOrder.slice(0, 2);
      dream.zones.card(top[0]!).tone = first;
      dream.zones.card(top[1]!).tone = second;
      await dream.usePower(powerCardId("mate"));
      expect(dream.zones.locationIdsInOrder[0]).toBe(first === "d" ? top[1] : top[0]);
    },
  );

  it("Lucid Sight reveals the mildest vision when neither is bright", () => {
    const { dream } = createSimHarness();
    const request: DreamChoice = {
      kind: "pickFromFan",
      title: "Lucid Sight: which vision do you reveal?",
      cardIds: [dream.fear.cardId, "dmem:0"],
      cancelable: false,
      intent: "reveal",
    };
    expect(createExpertResponder(() => dream)(request)).toMatchObject({ cardId: "dmem:0" });
  });

  it("Older Sibling keeps a bright scene when there is no threat to lock away", async () => {
    const { dream } = createSimHarness();
    placeInScene(dream, { "bmem:0": 4 });
    const room = [...dream.zones.lockedRoomIdsInOrder];
    await POWER_RULES.sibling.resolve(dream, powerCardId("sibling"));
    expect(dream.zones.sceneIdsInOrder).toEqual(["bmem:0"]);
    expect(dream.zones.lockedRoomIdsInOrder).toEqual(room);
  });

  it("Embrace saves the best bright card when nothing dark can be embraced", async () => {
    const { dream } = createSimHarness();
    placeInScene(dream, { "bmem:0": 2, "bmem:1": 8 });
    await dream.play(abilityActorId("embrace"));
    expect(dream.zones.memoryIdsInOrder).toEqual(["bmem:1"]);
  });

  it.each([
    { bright: [2, 6], dark: [4, 9], choice: "swap", after: { "bmem:0": 9, "bmem:1": 6, "dmem:0": 4, "dmem:1": 2 } },
    { bright: [8, 9], dark: [3, 5], choice: "boost", after: { "bmem:0": 8, "bmem:1": 12, "dmem:0": 3, "dmem:1": 5 } },
    { bright: [4, 6], dark: [3, 5], choice: "boost", after: { "bmem:0": 4, "bmem:1": 9, "dmem:0": 3, "dmem:1": 5 } },
  ])("Therapist picks $choice for bright $bright and dark $dark", async ({ bright, dark, after }) => {
    const { dream } = createSimHarness();
    placeInScene(dream, {
      "bmem:0": bright[0]!,
      "bmem:1": bright[1]!,
      "dmem:0": dark[0]!,
      "dmem:1": dark[1]!,
    });
    await POWER_RULES.therapist.resolve(dream, powerCardId("therapist"));
    for (const [cardId, value] of Object.entries(after)) {
      expect(dream.zones.card(cardId).v, cardId).toBe(value);
    }
  });

  it.each<[SimPolicy, number]>([["greedy", 20], ["lookahead", 2]])(
    "a cancelled play is skipped and the %s turn goes on",
    async (policy, runs) => {
      const help = abilityActorId("help");
      const realPlay = Dream.prototype.play;
      const realFork = Dream.prototype.fork;
      const forks = new WeakSet<Dream>();
      const cancelledTurns = new Set<string>();
      let run = 0;
      let repeats = 0;
      let continued = 0;
      vi.spyOn(Dream.prototype, "fork").mockImplementation(function (this: Dream, options) {
        const fork = realFork.call(this, options);
        forks.add(fork);
        return fork;
      });
      // A play that changes nothing is what a cancelled prompt leaves behind.
      vi.spyOn(Dream.prototype, "play").mockImplementation(async function (this: Dream, actorId) {
        if (!forks.has(this)) {
          const turn = `${run}:${this.state.round}`;
          if (actorId !== help && cancelledTurns.has(turn)) continued += 1;
          if (actorId === help && cancelledTurns.has(turn)) repeats += 1;
          if (actorId === help) cancelledTurns.add(turn);
        }
        if (actorId !== help) await realPlay.call(this, actorId);
      });

      for (run = 0; run < runs; run += 1) await simulateSingleRun(MODE_A, 7 + run * 7919, policy);

      expect(cancelledTurns.size).toBeGreaterThan(0);
      expect(continued).toBeGreaterThan(0);
      expect(repeats).toBe(0);
    },
  );

  it("lookahead forks do not know face-down locked-room cards", async () => {
    const realFork = Dream.prototype.fork;
    const room = (dream: Dream, seen: boolean) =>
      dream.zones.lockedRoomCards().filter((card) => card.seen === seen).map((card) => card.id);
    let forks = 0;
    let sameHiddenCards = 0;
    vi.spyOn(Dream.prototype, "fork").mockImplementation(function (this: Dream, options) {
      const fork = realFork.call(this, options);
      const hidden = room(this, false);
      expect(room(fork, true)).toEqual(room(this, true));
      expect(room(fork, false)).toHaveLength(hidden.length);
      expect(fork.zones.visionCount()).toBe(this.zones.visionCount());
      expect(fork.zones.zoneOf(fork.fear.cardId)).toBe(this.zones.zoneOf(this.fear.cardId));
      if (hidden.length > 0) {
        forks += 1;
        if (hidden.every((id) => room(fork, false).includes(id))) sameHiddenCards += 1;
      }
      return fork;
    });

    await simulateSingleRun(MODE_A, 11, "lookahead");

    expect(forks).toBeGreaterThan(5);
    expect(sameHiddenCards).toBeLessThan(forks / 4);
  });
});

describe("simulator statistics", () => {
  it("counts drained and flipped bright points, not allies the player replaced", () => {
    const { dream } = createSimHarness();
    const ids = [powerCardId("dad"), powerCardId("mom"), "bmem:0", "bmem:1"];
    placeInScene(dream, { [ids[0]!]: 5, [ids[1]!]: 5, "bmem:0": 6, "bmem:1": 4 });
    dream.zones.recruitAllyFromScene(ids[0]!, null);
    const before = readBrightState(dream, ids);

    dream.zones.recruitAllyFromScene(ids[1]!, ids[0]!);
    expect(dream.zones.card(ids[0]!).v).toBe(0);
    expect(brightPointsLost(before, readBrightState(dream, ids))).toBe(0);

    dream.zones.card("bmem:0").v -= 2;
    dream.zones.card("bmem:1").kind = "dmem";
    expect(brightPointsLost(before, readBrightState(dream, ids))).toBe(6);
  });

  it("the card audit lists every card its runs dealt and repeats for the same seed", async () => {
    const first = await runCardMarginalAudit(60, 5);
    const second = await runCardMarginalAudit(60, 5);
    const { results } = await runSimBatch("same runs", MODE_A, 60, 5);
    const dealt = new Set(results.flatMap((run) => run.draftedCards.map((card) => card.id)));
    const listed = first.cards.map((card) => card.cardId);

    expect([...listed].sort()).toEqual([...dealt].sort());
    expect(listed).toEqual(expect.arrayContaining(TERROR_IDS.map(terrorCardId)));
    expect(second).toEqual(first);
  });

  it("the card audit runs at the requested depth", async () => {
    const { baseline, cards } = await runCardMarginalAudit(5, 5, "greedy", 0);
    expect(baseline.depth).toBe(0);
    expect(cards.some((card) => card.kind === "terror")).toBe(false);
  });
});

describe("campaign sources", () => {
  it("plays the base deck and a patient's deck, and counts only that patient's own effects", async () => {
    const base = await runSimBatch("base", "base", 3, 11, "greedy");
    expect(base.summary).toMatchObject({ aborted: 0, depth: 0, effectRates: {} });

    const { mariam } = PATIENT_DECKS;
    const { summary } = await runSimBatch("mariam", { patient: mariam }, 40, 11, "greedy");
    expect(summary.aborted).toBe(0);
    expect(Object.keys(summary.effectRates).sort()).toEqual([
      "ally:mariam_senior",
      "enemy:mariam_phone",
      "enemy:mariam_prescription",
      "fear:mariam",
      "loc:mariam_dawn",
      "loc:mariam_queue",
    ]);
    expect(summary.effectRates["fear:mariam"]).toBeGreaterThan(50);
  });
});

describe("sim-balance command line", () => {
  const script = fileURLToPath(new URL("../../scripts/sim-balance.mjs", import.meta.url));
  const run = (...args: string[]) =>
    new Promise<{ code: number; output: string }>((resolve) => {
      execFile(process.execPath, [script, ...args], (error, stdout, stderr) => {
        resolve({ code: Number(error?.code ?? 0), output: stdout + stderr });
      });
    });

  it("rejects bad options with a non-zero exit and names the bad value", async () => {
    const cases: [string[], string][] = [
      [["--policy", "gredy"], 'Invalid --policy: "gredy"'],
      [["--mode", "everything"], 'Invalid --mode: "everything"'],
      [["--seed", "abc"], 'Invalid --seed: "abc"'],
      [["--runs", "1.5"], 'Invalid --runs: "1.5"'],
      [["--runs", "0"], 'Invalid --runs: "0"'],
      [["--depths", "2,"], 'Invalid --depths: ""'],
      [["--depths", "9"], 'Invalid --depths: "9"'],
      [["--depths", "II,VI"], 'Invalid --depths: "VI"'],
      [["--seed"], "Missing value for --seed"],
    ];
    const results = await Promise.all(cases.map(([args]) => run(...args)));
    for (const [index, [args, message]] of cases.entries()) {
      expect(results[index]!.code, args.join(" ")).toBe(1);
      expect(results[index]!.output).toContain(message);
    }
  }, 20_000);

  it("runs the card audit at Roman-numeral depths and reports ignored options", async () => {
    const [cards, compare] = await Promise.all([
      run("--mode", "cards", "--policy", "greedy", "--runs", "2", "--depths", "I,V"),
      run("--mode", "compare", "--policy", "greedy", "--runs", "1", "--depths", "0"),
    ]);
    expect(cards.code).toBe(0);
    expect(cards.output).toContain("Depth 1,");
    expect(cards.output).toContain("Depth 5,");
    expect(compare.code).toBe(0);
    expect(compare.output).toContain("--policy is ignored in compare mode");
  }, 20_000);

  it("compares both patients with the base deck and says it ignores depths", async () => {
    const args = ["--mode", "patients", "--policy", "greedy", "--runs", "2", "--depths", "I"];
    const { code, output } = await run(...args);
    expect(code).toBe(0);
    expect(output).toContain("--depths is ignored in patients mode");
    expect(output).toMatch(/^mariam .*pp vs base$/m);
    expect(output).toMatch(/^kamal .*pp vs base$/m);
    expect(output).toContain("loc:kamal_classroom");
  }, 20_000);
});
