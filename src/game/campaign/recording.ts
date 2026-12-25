import { Dream } from "../dream";
import { createRandom } from "../random";
import type { DreamAnswer, DreamChoice, DreamHost } from "../types";
import { PATIENT_DECKS } from "./patients";
import type { PatientId } from "./story";

/** One thing the player does in a dream. */
export type DreamCommand =
  | { do: "start" | "endTurn" | "openLockedRoom" }
  | { do: "play"; actor: string };

/** What the player picked: a card, an option, an order of cards, or nothing. */
type Pick = string | string[] | null;

export type DreamStep = DreamCommand & { answers: Pick[] };

/**
 * A patient's dream as what was done in it, from which the same rules make the
 * same dream again, the draws to come included. Only finished commands are in it.
 */
export interface DreamRecording {
  patient: PatientId;
  carry?: string;
  seed: number;
  steps: DreamStep[];
  /** What the dream looked like after the last step, to notice when the rules have changed since. */
  print: string;
}

function pickOf(answer: DreamAnswer): Pick {
  switch (answer.kind) {
    case "chooseOption":
      return answer.optionId;
    case "orderCards":
      return answer.cardIds;
    default:
      return answer.cardId;
  }
}

/** The dream itself refuses a pick that does not fit the request. */
function answerTo({ kind }: DreamChoice, pick: Pick): DreamAnswer {
  if (kind === "orderCards") return { kind, cardIds: pick as string[] | null };
  if (kind === "chooseOption") return { kind, optionId: pick as string | null };
  return { kind, cardId: pick as string | null };
}

export function giveCommand(dream: Dream, command: DreamCommand): Promise<void> {
  return command.do === "play" ? dream.play(command.actor) : dream[command.do]();
}

function deal({ patient, carry, seed }: Omit<DreamRecording, "print">, host: DreamHost): Dream {
  const deck = PATIENT_DECKS[patient];
  return new Dream({ ranks: deck.ranks, host, patient: deck, carry, rng: createRandom(seed) });
}

/** Wording may change between versions without making the dream another one. */
const WORDS = new Set([
  "name", "text", "log", "journal", "whyNot", "title", "why", "brightLabel", "darkLabel", "bonusLine",
]);

function printOf(dream: Dream): string {
  const state = JSON.stringify(dream.snapshot, (key, value: unknown) => (WORDS.has(key) ? undefined : value));
  let hash = 0x811c9dc5;
  for (let i = 0; i < state.length; i++) hash = Math.imul(hash ^ state.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

/** A dream that is about to begin. Its seed decides every draw, so coming back cannot draw again. */
export function newRecording(patient: PatientId, seed: number, carry?: string): DreamRecording {
  const dealt = { patient, seed, steps: [], ...(carry && { carry }) };
  const nobody: DreamHost = {
    present() {},
    choose: () => Promise.reject(new Error("Nobody is dreaming yet")),
  };
  return { ...dealt, print: printOf(deal(dealt, nobody)) };
}

/** Whether a saved value has the form of this patient's recording. `replay` finds out if it still holds. */
export function isRecording(value: unknown, patient: PatientId): value is DreamRecording {
  if (!value || typeof value !== "object") return false;
  const { patient: whose, carry, seed, steps, print } = value as Record<string, unknown>;
  return (
    whose === patient &&
    (carry === undefined || typeof carry === "string") &&
    Number.isInteger(seed) &&
    typeof print === "string" &&
    Array.isArray(steps) &&
    steps.every(
      (step: Partial<DreamStep & { actor: unknown }> | null) =>
        Array.isArray(step?.answers) &&
        (step.do === "play"
          ? typeof step.actor === "string"
          : step.do === "start" || step.do === "endTurn" || step.do === "openLockedRoom"),
    )
  );
}

/** Dreams a recording again with nobody watching. Null when it does not lead where it did. */
export async function replay(recording: DreamRecording): Promise<Dream | null> {
  let picks: Pick[] = [];
  const host: DreamHost = {
    present() {},
    async choose(request) {
      if (picks.length === 0) throw new Error(`The recording has no answer to: ${request.title}`);
      return answerTo(request, picks.shift()!);
    },
  };
  try {
    const dream = deal(recording, host);
    for (const step of recording.steps) {
      picks = [...step.answers];
      await giveCommand(dream, step);
      if (picks.length > 0) return null;
    }
    return !dream.state.over && printOf(dream) === recording.print ? dream : null;
  } catch {
    return null;
  }
}

/** A patient's dream on the player's screen, written down as it is played. */
export class RecordedDream {
  readonly dream: Dream;
  /** Null once there is nothing to come back to. */
  private recording: DreamRecording | null;
  private picks: Pick[] = [];
  private broken = false;

  /** `replayed` is where `recording` led; without it the dream is dealt anew. */
  constructor(host: DreamHost, recording: DreamRecording, replayed?: Dream) {
    this.recording = recording;
    const listening: DreamHost = {
      present: (event) => host.present(event),
      choose: async (request) => {
        const answer = await host.choose(request);
        this.picks.push(pickOf(answer));
        return answer;
      },
    };
    this.dream = replayed
      ? replayed.fork({ host: listening, rng: replayed.rng })
      : deal(recording, listening);
  }

  /** A command broke, so what is played from here on cannot be come back to. */
  get isBroken(): boolean {
    return this.broken;
  }

  /**
   * Plays one command and answers with the recording up to it, or null when
   * there is nothing to come back to: the dream is over, or a command broke
   * and what follows it could not be dreamed again.
   */
  async give(command: DreamCommand): Promise<DreamRecording | null> {
    const { recording } = this;
    this.recording = null;
    this.picks = [];
    try {
      await giveCommand(this.dream, command);
    } catch (error) {
      this.broken = true;
      throw error;
    }
    if (!recording || this.dream.state.over) return null;
    this.recording = {
      ...recording,
      steps: [...recording.steps, { ...command, answers: this.picks }],
      print: printOf(this.dream),
    };
    return this.recording;
  }
}
