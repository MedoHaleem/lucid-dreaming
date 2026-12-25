import type { DreamCue, DreamSnapshot } from "../game/types";

/** The campaign's effects: footsteps, things people handle, and a voice for each card a patient brings. */

const NOTE_NAMES = ["D", "A", "F", "C"] as const;
type NoteName = (typeof NOTE_NAMES)[number];
const INSTRUMENTS = ["oud", "qanun", "felt", "ney"] as const;
export type Instrument = (typeof INSTRUMENTS)[number];
const GROUNDS = ["stone", "dust"] as const;
const TAKES = [1, 2, 3, 4, 5] as const;
export const STEP_TAKES = TAKES.length;
const THINGS = [
  "keys", "tea", "dice", "clack", "chair", "chair_far", "shop_bell", "counter_bell",
  "paper", "page", "pills", "stamp", "labels", "phone", "phone_ting", "receiver",
  "eraser", "drip", "pen", "tray", "school_bell", "desk_lock", "shutter", "tremble", "clock",
  "knock", "boxes", "boat", "bags", "crust", "asleep", "breath_in", "breath_out",
] as const;

export type FoleyKey =
  | `step_${(typeof GROUNDS)[number]}_${(typeof TAKES)[number]}`
  | `${Instrument}_${NoteName}`
  | (typeof THINGS)[number];

/** Every effect the campaign can play. */
export const FOLEY_KEYS: readonly FoleyKey[] = [
  ...GROUNDS.flatMap((ground) => TAKES.map((take) => `step_${ground}_${take}` as const)),
  ...INSTRUMENTS.flatMap((instrument) => NOTE_NAMES.map((note) => `${instrument}_${note}` as const)),
  ...THINGS,
];

const modules = import.meta.glob<string>("../assets/sfx/campaign/*.mp3", { eager: true, import: "default" });

const URL_BY_KEY = new Map<string, string>();
for (const [assetPath, url] of Object.entries(modules)) {
  const match = assetPath.match(/\/([^/]+)\.mp3$/);
  if (match?.[1]) URL_BY_KEY.set(match[1], url);
}

export const foleyUrl = (key: FoleyKey): string | null => URL_BY_KEY.get(key) ?? null;

/** The next note of an instrument; `turn` counts up, so nobody repeats a note straight away. */
export const noteFor = (instrument: Instrument, turn: number): FoleyKey => `${instrument}_${NOTE_NAMES[turn % NOTE_NAMES.length]!}`;

export interface Foley {
  key: FoleyKey;
  gain?: number;
  rate?: number;
  /** -1 is left, 1 right. */
  pan?: number;
  /** Seconds to wait first. */
  delay?: number;
  /** Heard past the muffling of a dark turn, as something in the same room. */
  close?: boolean;
}

const sound = (key: FoleyKey, gain = 0.7, rate = 1): Foley => ({ key, gain, rate });

/** What a card sounds like when it comes into the dream, by its content id. */
const ARRIVES: Readonly<Record<string, Foley>> = {
  mariam_phone: sound("phone_ting"),
  mariam_prescription: sound("paper", 0.6),
  mariam_senior: sound("pen", 0.7),
  mariam_dawn: sound("shutter", 0.6),
  mariam_queue: sound("counter_bell", 0.5),
  mariam: sound("labels", 0.9),
  kamal_street: sound("eraser", 0.6),
  kamal_map: sound("paper", 0.6, 0.78),
  kamal_ahwagy: sound("tray", 0.6),
  kamal_ahwa: sound("dice", 0.7),
  kamal_classroom: sound("school_bell", 0.6),
  kamal: sound("chair_far", 0.95),
  "bmem:mariam_0": sound("qanun_F", 0.45),
  "bmem:mariam_1": sound("tea", 0.4),
  "bmem:mariam_2": sound("qanun_A", 0.45),
  "bmem:mariam_3": sound("qanun_C", 0.45),
  "bmem:kamal_0": sound("oud_F", 0.5),
  "bmem:kamal_1": sound("oud_A", 0.5),
  "bmem:kamal_2": sound("oud_C", 0.5),
  "bmem:kamal_3": sound("phone_ting", 0.4, 0.84),
  "dmem:mariam_0": sound("pills", 0.6),
  "dmem:mariam_1": sound("clock", 0.6),
  "dmem:mariam_2": sound("tremble", 0.5),
  "dmem:mariam_3": sound("knock", 0.8, 0.8),
  "dmem:kamal_0": sound("page", 0.6),
  "dmem:kamal_1": sound("receiver", 0.7),
  "dmem:kamal_2": sound("school_bell", 0.3, 0.72),
  "dmem:kamal_3": sound("breath_out", 0.5),
};

/** What it sounds like when it does something. A card without one repeats the sound it came with, a place stays quiet. */
const ACTS: Readonly<Record<string, Foley>> = {
  mariam_phone: sound("phone", 0.95),
  mariam_prescription: sound("drip", 0.9),
  mariam_dawn: sound("qanun_A", 0.7),
  kamal_street: sound("eraser", 0.95),
  kamal_ahwa: sound("tea", 0.7),
};

type Cards = Pick<DreamSnapshot, "cards">;

const contentOf = ({ cards }: Cards, id: string | null | undefined): string | null => (id ? (cards[id]?.contentId ?? null) : null);

/** A patient's own card lights up because it is about to act. */
export function foleyForActor({ cards }: Cards, cardId: string): Foley | null {
  const card = cards[cardId];
  if (!card?.contentId) return null;
  const own = ACTS[card.contentId] ?? (card.kind === "loc" ? undefined : ARRIVES[card.contentId]);
  return own ? { ...own, close: true } : null;
}

/** The patient's side of an event, on top of the sound the game always makes. `actor` is the card in the light. */
export function foleyForCue(cue: DreamCue, snapshot: Cards & Pick<DreamSnapshot, "zones">, actor: string | null): Foley | null {
  const fear = Object.values(snapshot.cards).find((card) => card.kind === "fear")?.contentId;
  switch (cue.kind) {
    case "cardDeal":
    case "locationArrive":
    case "fearEnter": {
      const own = ARRIVES[contentOf(snapshot, cue.cardId) ?? ""];
      return own ? { ...own, delay: cue.kind === "cardDeal" ? 0.08 : 0.3 } : null;
    }
    case "helpLink":
      return foleyForActor(snapshot, cue.targetId);
    case "bossSlam":
      return !actor && fear === "mariam" ? { ...sound("stamp", 0.9), close: true } : null;
    case "exLock":
      // The classroom locks a card while it is in the light itself, on arrival.
      return (!actor || actor === snapshot.zones.activeLocation) && contentOf(snapshot, snapshot.zones.activeLocation) === "kamal_classroom" ? { ...sound("desk_lock", 0.95), close: true } : null;
    case "nightmareJolt":
      return fear === "mariam" ? sound("boxes", 0.9) : fear === "kamal" ? sound("chair", 1, 0.8) : null;
    case "fearEscape":
    case "fearCrumble":
      return fear === "mariam" ? { ...sound("shop_bell", 0.5), delay: 0.5 } : fear === "kamal" ? { ...sound("clack", 0.7), delay: 0.5 } : null;
    default:
      return null;
  }
}

/** True when the acting card has a voice of its own, so the borrowed one steps back. */
export const hasOwnVoice = (snapshot: Cards, actor: string | null): boolean => actor !== null && foleyForActor(snapshot, actor) !== null;
