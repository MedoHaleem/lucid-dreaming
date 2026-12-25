import { describe, expect, it } from "vitest";
import { createRandom } from "../random";
import type { DreamAnswer, DreamChoice, DreamHost, RandomSource } from "../types";
import type { Dream } from "../dream";
import { PATIENT_DECKS } from "./patients";
import {
  giveCommand,
  isRecording,
  newRecording,
  RecordedDream,
  replay,
  type DreamCommand,
  type DreamRecording,
} from "./recording";
import { PATIENT_IDS, type PatientId } from "./story";

/** A player who does anything the dream allows, cancelling included. */
function answerAtRandom(request: DreamChoice, rng: RandomSource): DreamAnswer {
  const cancels = request.cancelable && rng.next() < 0.2;
  switch (request.kind) {
    case "pickOnBoard":
      return { kind: request.kind, cardId: cancels ? null : (request.candidateIds[0] && rng.pick(request.candidateIds)) || null };
    case "pickFromFan":
      return { kind: request.kind, cardId: cancels ? null : (request.cardIds[0] && rng.pick(request.cardIds)) || null };
    case "orderCards":
      return { kind: request.kind, cardIds: cancels ? null : rng.shuffle([...request.cardIds]) };
    case "chooseOption":
      return { kind: request.kind, optionId: cancels ? null : rng.pick(request.options).id };
  }
}

function hostAtRandom(rng: RandomSource): DreamHost {
  return { present() {}, choose: async (request) => answerAtRandom(request, rng) };
}

function nextCommand({ snapshot }: Dream, rng: RandomSource): DreamCommand {
  const ready = snapshot.actors.filter(({ playable, rest }) => playable && rest === 0);
  if (!snapshot.lockedRoomOpened && rng.next() < 0.05) return { do: "openLockedRoom" };
  if (ready.length === 0 || rng.next() < 0.2) return { do: "endTurn" };
  return { do: "play", actor: rng.pick(ready).id };
}

/** Everything about a dream that could make it go another way: what is seen, what is hidden and what will be drawn. */
function whole(dream: Dream): unknown {
  return { snapshot: dream.snapshot, rest: JSON.parse(JSON.stringify({ ...dream, options: null, rng: null })) };
}

async function playOn(dream: Dream, give: (command: DreamCommand) => Promise<unknown>, rng: RandomSource): Promise<unknown[]> {
  const seen: unknown[] = [];
  for (let i = 0; i < 400 && !dream.state.over; i++) {
    await give(nextCommand(dream, rng));
    seen.push(whole(dream));
  }
  expect(dream.state.over).not.toBeNull();
  return seen;
}

interface Played {
  recordings: DreamRecording[];
  states: unknown[];
  commands: DreamStepLog[];
}
type DreamStepLog = DreamRecording["steps"][number];

/** One dream from start to waking, with the recording and the dream after every command. */
async function played(patient: PatientId, seed: number, carry?: string): Promise<Played> {
  const rng = createRandom(seed + 5000);
  const first = newRecording(patient, seed, carry);
  const recorded = new RecordedDream(hostAtRandom(rng), first);
  const recordings = [first];
  const states = [whole(recorded.dream)];
  let command: DreamCommand = { do: "start" };
  for (let i = 0; i < 400 && !recorded.dream.state.over; i++) {
    const recording = await recorded.give(command);
    states.push(whole(recorded.dream));
    if (recording) recordings.push(recording);
    else expect(recorded.dream.state.over).not.toBeNull();
    command = nextCommand(recorded.dream, rng);
  }
  expect(recorded.dream.state.over).not.toBeNull();
  return { recordings, states, commands: recordings.at(-1)!.steps };
}

const SEEDS = 30;
const CASES = PATIENT_IDS.flatMap((patient) =>
  [undefined, ...PATIENT_DECKS[patient].carry].map((carry) => ({ patient, carry })),
);

describe("a dream dreamed again from its recording", () => {
  it.each(CASES)("is the same after every command: $patient, carrying $carry", async ({ patient, carry }) => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { recordings, states } = await played(patient, seed, carry);
      expect(recordings.length).toBe(states.length - 1);
      for (const [i, recording] of recordings.entries()) {
        const saved = JSON.parse(JSON.stringify(recording)) as DreamRecording;
        expect(isRecording(saved, patient)).toBe(true);
        const again = await replay(saved);
        expect(again && whole(again), `seed ${seed}, command ${i}`).toEqual(states[i]);
      }
    }
  }, 60000);

  it.each(CASES)("goes on the same way to the same waking: $patient, carrying $carry", async ({ patient, carry }) => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { recordings } = await played(patient, seed, carry);
      const recording = recordings[Math.floor(recordings.length * ((seed % 7) / 7))]!;
      // One plays on in the dream that was never interrupted, the other on the browser's side of a fork.
      const [whole1, whole2] = [await replay(recording), await replay(recording)];
      const straightRng = createRandom(seed + 9000);
      const forkedRng = createRandom(seed + 9000);
      const straight = whole1!;
      Object.assign(straight, { options: { ...(straight as unknown as { options: object }).options, host: hostAtRandom(straightRng) } });
      const forked = new RecordedDream(hostAtRandom(forkedRng), recording, whole2!);
      if (recording.steps.length === 0) {
        await straight.start();
        await forked.give({ do: "start" });
      }
      expect(whole(forked.dream)).toEqual(whole(straight));
      const there = await playOn(straight, (command) => giveCommand(straight, command), straightRng);
      const here = await playOn(forked.dream, (command) => forked.give(command), forkedRng);
      expect(here).toEqual(there);
    }
  }, 60000);

  it("draws the same when the same thing is done after coming back", async () => {
    const { recordings, states, commands } = await played("mariam", 3);
    for (let i = 1; i < commands.length; i++) {
      const { answers, ...command } = commands[i]!;
      const picks = [...answers];
      const recorded = new RecordedDream(
        {
          present() {},
          async choose({ kind }) {
            const pick = picks.shift() ?? null;
            return (kind === "orderCards" ? { kind, cardIds: pick } : kind === "chooseOption" ? { kind, optionId: pick } : { kind, cardId: pick }) as DreamAnswer;
          },
        },
        recordings[i]!,
        (await replay(recordings[i]!))!,
      );
      await recorded.give(command);
      expect(whole(recorded.dream)).toEqual(states[i + 1]);
    }
  });

  it("only looks at the dream when it is shown", async () => {
    const dream = (await replay((await played("kamal", 4)).recordings[5]!))!;
    const draws = [dream.rng.next, dream.rng.int, dream.rng.pick, dream.rng.shuffle];
    const refuse = (): never => {
      throw new Error("drawn");
    };
    Object.assign(dream.rng, { next: refuse, int: refuse, pick: refuse, shuffle: refuse });
    expect(() => dream.snapshot).not.toThrow();
    expect(draws).toHaveLength(4);
  });
});

describe("what is written down", () => {
  it("leaves out an action that was interrupted", async () => {
    const { recordings, commands } = await played("mariam", 2);
    const at = commands.findIndex(({ do: what, answers }) => what === "play" && answers.length > 0);
    const { answers: _answers, ...command } = commands[at]!;
    const before = recordings[at]!;
    const recorded = new RecordedDream(
      { present() {}, choose: () => new Promise(() => {}) },
      before,
      (await replay(before))!,
    );
    const text = JSON.stringify(before);
    let finished = false;
    void recorded.give(command).then(() => (finished = true));
    await new Promise((done) => setTimeout(done, 5));
    expect(finished).toBe(false);
    expect(JSON.stringify(before)).toBe(text);
  });

  it("ends for good when a command breaks", async () => {
    const recording = newRecording("kamal", 8);
    let broken = false;
    const rng = createRandom(1);
    const recorded = new RecordedDream(
      {
        present() {
          if (broken) throw new Error("broken");
        },
        choose: async (request) => answerAtRandom(request, rng),
      },
      recording,
    );
    expect(await recorded.give({ do: "start" })).not.toBeNull();
    expect(recorded.isBroken).toBe(false);
    broken = true;
    await expect(recorded.give({ do: "endTurn" })).rejects.toThrow("broken");
    broken = false;
    expect(await recorded.give({ do: "endTurn" })).toBeNull();
    expect(recorded.isBroken).toBe(true);
  });

  it("stays small", async () => {
    const lengths: number[] = [];
    for (let seed = 1; seed <= 10; seed++) {
      lengths.push(JSON.stringify((await played("mariam", seed)).recordings.at(-1)).length);
    }
    expect(Math.max(...lengths)).toBeLessThan(12_000);
  });
});

describe("a recording that does not hold", () => {
  const change = (recording: DreamRecording, next: Partial<DreamRecording>): DreamRecording => ({ ...recording, ...next });

  it("is refused without throwing", async () => {
    const { recordings } = await played("mariam", 6);
    const good = recordings.at(-1)!;
    const { steps } = good;
    const answered = steps.findIndex(({ answers }) => answers.length > 0);
    const withStep = (index: number, step: unknown) => steps.map((old, i) => (i === index ? step : old)) as typeof steps;
    expect(await replay(good)).not.toBeNull();
    for (const [label, bad] of Object.entries({
      "another look": change(good, { print: "0" }),
      "another seed": change(good, { seed: good.seed + 1 }),
      "a missing step": change(good, { steps: steps.slice(0, -1) }),
      "a memory nobody offers": change(good, { carry: "bmem:5" }),
      "an unknown actor": change(good, { steps: withStep(1, { do: "play", actor: "ability:sing", answers: [] }) }),
      "a missing answer": change(good, { steps: withStep(answered, { ...steps[answered], answers: [] }) }),
      "one answer too many": change(good, { steps: withStep(answered, { ...steps[answered], answers: [...steps[answered]!.answers, null] }) }),
      "an answer of another kind": change(good, { steps: withStep(answered, { ...steps[answered], answers: steps[answered]!.answers.map(() => 7) }) }),
    })) {
      expect(await replay(bad), label).toBeNull();
    }
  });

  it("is refused when the dream was over already", async () => {
    const { recordings } = await played("kamal", 7);
    const over = change(recordings.at(-1)!, { steps: [...recordings.at(-1)!.steps, ...Array(40).fill({ do: "endTurn", answers: [] })] });
    expect(await replay(over)).toBeNull();
  });

  it("is told by its form", () => {
    const good = newRecording("mariam", 1, "bmem:mariam_0");
    expect(isRecording(good, "mariam")).toBe(true);
    for (const bad of [
      null, 7, "dream", [], {},
      { ...good, patient: "kamal" },
      { ...good, seed: 1.5 },
      { ...good, carry: 4 },
      { ...good, print: undefined },
      { ...good, steps: "start" },
      { ...good, steps: [null] },
      { ...good, steps: [{ do: "start" }] },
      { ...good, steps: [{ do: "play", answers: [] }] },
      { ...good, steps: [{ do: "constructor", answers: [] }] },
    ]) {
      expect(isRecording(bad, "mariam"), JSON.stringify(bad)).toBe(false);
    }
  });
});
