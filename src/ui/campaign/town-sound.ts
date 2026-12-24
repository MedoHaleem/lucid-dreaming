import type { LineSound, PatientId, Speaker } from "../../game/campaign/story";
import type { TownspersonId } from "../../game/campaign/townspeople";
import type { WakingOutcome } from "../../game/types";
import type { AmbienceMix } from "../ambience";
import type { CampaignTrackKey } from "../campaign-audio";
import { noteFor, STEP_TAKES, type Foley, type FoleyKey, type Instrument } from "../foley";
import type { Footstep } from "./town/hearing";

/** The part of the sound engine the campaign screen needs. */
export interface SoundOutput {
  play(sound: Foley): void;
  music(track: CampaignTrackKey): void;
  ambience(mix: AmbienceMix, glideS?: number): void;
}

const VOICES: Record<Speaker, Instrument | null> = {
  mariam: "qanun", kamal: "oud", banisher: "felt", narrator: null, hamada: "ney", umm_karim: "ney", sayed: "ney", salma: "ney", idris: "ney",
};
/** The street shares one reed flute. Fourths and fifths up or down tell the players apart and stay in the music's key. */
const PITCH: Partial<Record<Speaker, number>> = { umm_karim: 2 ** (5 / 12), sayed: 2 ** (-5 / 12), salma: 2 ** (7 / 12), idris: 2 ** (-7 / 12) };
/** What is in their hands when the player stops them. */
const GREETINGS: Record<TownspersonId, Foley> = {
  hamada: { key: "tray", gain: 0.3 }, umm_karim: { key: "bags", gain: 0.45 }, sayed: { key: "crust", gain: 0.45 },
  salma: { key: "phone_ting", gain: 0.22, rate: 1.2 }, idris: { key: "boat", gain: 0.25, pan: -0.3 },
};
const KEEPSAKES: Record<PatientId, FoleyKey> = { mariam: "keys", kamal: "tea" };
/** Before the town has been drawn, and when it cannot be. */
const FROM_AFAR: AmbienceMix = { amb_street: { level: 0.5 }, amb_river: { level: 0.3 } };
/** The tubes over the counter, and the river under the classroom. */
const ASLEEP: Record<PatientId, AmbienceMix> = { mariam: { amb_pharmacy: { level: 0.6 } }, kamal: { amb_river: { level: 0.35 } } };
const BY_THE_RIVER: AmbienceMix = { amb_river: { level: 0.9 } };

const quieter = (mix: AmbienceMix, share: number): AmbienceMix =>
  Object.fromEntries(Object.entries(mix).map(([key, layer]) => [key, { ...layer, level: layer.level * share }]));

/** Decides what is heard between the title and a dream; the engine plays it. */
export class TownSound {
  private around: AmbienceMix = FROM_AFAR;
  private lastTake = 0;
  private turn = 0;
  /** From closing the eyes until the street is back, the town is out of hearing. */
  private sleeping = false;

  constructor(private readonly out: SoundOutput, private readonly random: () => number = Math.random) {}

  /** In the street or on the patient list, with nobody talking. */
  arrive(onList: boolean): void {
    this.out.music("town");
    this.settle(onList);
  }

  settle(onList: boolean): void {
    this.sleeping = false;
    this.out.ambience(onList ? quieter(this.around, 0.45) : this.around, 1.2);
  }

  hear(mix: AmbienceMix): void {
    this.around = mix;
    if (!this.sleeping) this.out.ambience(mix);
  }

  step({ ground, effort, weight, side, away }: Footstep): void {
    if (away && this.sleeping) return;
    let take = 1 + Math.floor(this.random() * (STEP_TAKES - 1));
    if (take >= this.lastTake) take += 1;
    this.lastTake = take;
    this.out.play({
      key: `step_${ground}_${take as 1}`,
      gain: (0.55 + 0.3 * effort) * weight * (away?.level ?? 1) * (0.88 + 0.24 * this.random()),
      rate: 0.96 + 0.08 * this.random() + 0.05 * effort,
      pan: away?.pan ?? (side === "left" ? -0.08 : 0.08),
    });
  }

  approach(patient: PatientId, side: number, healed: boolean): void {
    const key = healed ? (patient === "mariam" ? "tea" : "clack") : patient === "mariam" ? "keys" : "dice";
    this.out.play({ key, gain: 0.3, pan: side * 0.6 });
  }

  talk(patient: PatientId): void {
    this.out.music(`talk_${patient}`);
    this.out.play({ key: patient === "mariam" ? "shop_bell" : "chair", gain: 0.3 });
  }

  /** The player stops somebody in the street; the town goes on around them. */
  greet(who: TownspersonId): void {
    this.out.play(GREETINGS[who]);
  }

  /** While a patient tells their dream, one line after another: the town is gone, and the room hums or drips instead. */
  dream(patient: PatientId, line: number | null): void {
    if (line === null) {
      this.settle(false);
      return;
    }
    if (line === 0) {
      this.sleeping = true;
      this.out.play({ key: "felt_D", gain: 0.5, rate: 0.5 });
      this.out.ambience(ASLEEP[patient], 1.2);
    }
    const cue = patient === "mariam" ? line === 3 && ({ key: "shop_bell", gain: 0.22, rate: 0.7, delay: 0.5 } as const) : line === 1 && ({ key: "page", gain: 0.5, rate: 0.85, delay: 1.1 } as const);
    if (cue) this.out.play(cue);
  }

  /** One soft note as each person begins to speak. */
  voice(who: Speaker): void {
    const instrument = VOICES[who];
    const rate = PITCH[who];
    if (instrument) this.out.play({ key: noteFor(instrument, this.turn++), gain: instrument === "felt" ? 0.34 : 0.26, ...(rate && { rate }) });
  }

  line(mark: LineSound): void {
    switch (mark) {
      case "keys":
        this.out.play({ key: "keys", gain: 0.8 });
        this.out.play({ key: "qanun_D", gain: 0.4, delay: 0.75 });
        break;
      case "tea":
        this.out.play({ key: "tea", gain: 0.8 });
        this.out.play({ key: "oud_D", gain: 0.45, delay: 1.1 });
        break;
      case "sits":
        this.out.play({ key: "chair", gain: 0.7 });
        this.out.play({ key: "breath_out", gain: 0.35, delay: 0.7 });
        break;
      case "company":
        this.out.play({ key: "chair", gain: 0.7, rate: 0.94 });
        this.out.play({ key: "tea", gain: 0.5, delay: 0.9 });
        break;
      case "glasses":
        for (const [i, rate] of [1, 1.06, 0.95].entries()) this.out.play({ key: "tea", gain: 0.5 - i * 0.08, rate, delay: i * 0.75, pan: (i - 1) * 0.3 });
        break;
      case "farewell":
        // Two people walking off to the left, one quick and one slow, until only the water is left.
        for (const { steps, every, rate, first } of [{ steps: 13, every: 0.36, rate: 1.12, first: 0.3 }, { steps: 9, every: 0.52, rate: 0.88, first: 0.5 }]) {
          for (let i = 0; i < steps; i++) {
            const key = `step_stone_${(1 + ((i * 2) % STEP_TAKES)) as 1}` as const;
            this.out.play({ key, gain: 0.32 * (1 - i / steps) ** 1.5, rate, delay: first + i * every, pan: -0.2 - i * 0.05 });
          }
        }
        break;
    }
  }

  /** "May I look?" is not a question like the others. */
  ask(): void {
    this.out.play({ key: "felt_D", gain: 0.6 });
    this.out.play({ key: "felt_A", gain: 0.5, delay: 0.12 });
  }

  offer(patient: PatientId): void {
    this.out.play({ key: KEEPSAKES[patient], gain: 0.35 });
  }

  asleep(patient: PatientId): void {
    this.sleeping = true;
    // The picture and the music sink under water here; this is what is left.
    this.out.play({ key: "asleep", gain: 0.8, close: true });
    this.out.play({ key: KEEPSAKES[patient], gain: 0.3, rate: 0.6, delay: 0.5 });
    this.out.ambience({}, 1.6);
  }

  wake(patient: PatientId, outcome: WakingOutcome): void {
    this.out.music(outcome === "bright" ? "peace" : `talk_${patient}`);
    this.settle(false);
    this.out.play({ key: "breath_in", gain: 0.6 });
    if (outcome === "bright") this.out.play({ key: "breath_out", gain: 0.45, delay: 0.8 });
    if (outcome === "dark") this.out.play({ key: patient === "mariam" ? "keys" : "tremble", gain: 0.45, delay: 0.6 });
  }

  leave(patient: PatientId, onList: boolean): void {
    this.out.play({ key: patient === "mariam" ? "keys" : "clack", gain: patient === "mariam" ? 0.25 : 0.4 });
    this.arrive(onList);
  }

  /** The patient list is the banisher's notebook. */
  turnPage(onList: boolean): void {
    this.out.play({ key: "page", gain: 0.6 });
    this.settle(onList);
  }

  ending(): void {
    this.out.music("ending");
    this.out.ambience(BY_THE_RIVER, 2.5);
    this.out.play({ key: "boat", gain: 0.35, delay: 3, pan: -0.4 });
  }
}
