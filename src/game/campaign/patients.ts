import { BASE_DECK, type MemoryEntry } from "../deck";
import { emptyChairEnters, KAMAL_FEAR } from "./kamal";
import { MARIAM_FEAR, wrongNameEnters } from "./mariam";
import { patientMemories, type PatientDeck } from "./patient";
import type { PatientId } from "./story";

/** The base list with some cards traded for a patient's, one for one. */
function swap<T extends string>(ids: readonly T[], trades: Partial<Record<T, T>>): T[] {
  return ids.map((id) => trades[id] ?? id);
}

function without(memories: readonly MemoryEntry[], names: readonly string[]): MemoryEntry[] {
  return memories.filter((memory) => !names.includes(memory.name));
}

const MARIAM: PatientDeck = {
  id: "mariam",
  bright: [
    ...patientMemories("bmem", "mariam", [
      "the Child Who Got Better",
      "Tea Before Sunrise",
      "your Sister's Voice Note",
      "your First White Coat",
    ]),
    // Leaves Helping A Stranger, the Fort, Favorite Trip, Happy Food, Favorite Song and laughter.
    ...without(BASE_DECK.bright, [
      "your romantic date",
      "your Best Present",
      "your Favorite Hobby",
      "your Dream Job",
    ]),
  ],
  dark: [
    ...patientMemories("dmem", "mariam", [
      "the Box You Didn't Check",
      "Twelve Hours Standing",
      "the Shaking Hand",
      "the Sharp Word You Regret",
    ]),
    // Leaves Insecurities, Health Issues, Money Issues, Wrong Choice, Loneliness and Humiliation.
    ...without(BASE_DECK.dark, [
      "your Bad Break Up",
      "your Loss Of A Beloved",
      "your Hurtful Rejection",
      "your Addiction",
    ]),
  ],
  ranks: {
    bright: [10, 6, 9, 7, 8, 3, 2, 4, 5, 1],
    dark: [10, 7, 8, 5, 6, 3, 1, 9, 2, 4],
  },
  // the Child Who Got Better, your Sister's Voice Note.
  carry: ["bmem:mariam_0", "bmem:mariam_2"],
  allyIds: swap(BASE_DECK.allyIds, { mate: "mariam_senior" }),
  enemyIds: swap(BASE_DECK.enemyIds, { dentist: "mariam_prescription", partner: "mariam_phone" }),
  terrorIds: [],
  locationIds: swap(BASE_DECK.locationIds, { heaven: "mariam_dawn", hell: "mariam_queue" }),
  fear: MARIAM_FEAR,
  fearOnEnter: wrongNameEnters,
};

const KAMAL: PatientDeck = {
  id: "kamal",
  bright: [
    ...patientMemories("bmem", "kamal", [
      "A Student Says Hello",
      "Chalk On your Sleeves",
      "the Class Trip Up The Nile",
      "A Call From Abroad",
    ]),
    // Leaves Helping A Stranger, the Fort, Favorite Hobby, Happy Food, Favorite Song and laughter.
    ...without(BASE_DECK.bright, [
      "your romantic date",
      "your Best Present",
      "your Favorite Trip",
      "your Dream Job",
    ]),
  ],
  dark: [
    ...patientMemories("dmem", "kamal", [
      "the Unanswered Register",
      "the Silent Black Phone",
      "your Last School Bell",
      "the Face You Can't Place",
    ]),
    // Leaves Loss Of A Beloved, Insecurities, Health Issues, Rejection, Loneliness and Humiliation.
    ...without(BASE_DECK.dark, [
      "your Bad Break Up",
      "your Money Issues",
      "your Wrong Choice",
      "your Addiction",
    ]),
  ],
  ranks: {
    bright: [10, 6, 9, 7, 8, 1, 5, 2, 3, 4],
    dark: [10, 7, 5, 8, 6, 3, 4, 2, 9, 1],
  },
  // A Student Says Hello, A Call From Abroad.
  carry: ["bmem:kamal_0", "bmem:kamal_3"],
  allyIds: swap(BASE_DECK.allyIds, { mate: "kamal_ahwagy" }),
  enemyIds: swap(BASE_DECK.enemyIds, { dentist: "kamal_map", partner: "kamal_street" }),
  terrorIds: [],
  locationIds: swap(BASE_DECK.locationIds, { heaven: "kamal_ahwa", hell: "kamal_classroom" }),
  fear: KAMAL_FEAR,
  fearOnEnter: emptyChairEnters,
};

export const PATIENT_DECKS: Record<PatientId, PatientDeck> = { mariam: MARIAM, kamal: KAMAL };
