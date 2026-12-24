import type { PatientId } from "../../game/campaign/story";
import type { AmbienceMix } from "../ambience";
import type { Footstep } from "./town/hearing";

export type PatientStatus = "new" | "talked" | "healed";

export interface TownState {
  patients: Record<PatientId, PatientStatus>;
}

/**
 * The walkable 3D town as the campaign screen sees it. Dialogue, saves and
 * dreams stay outside; the town only reports who the player wants to talk to.
 */
export interface TownStage {
  /**
   * Show the town and let the player walk. `beside` places the hero next to a
   * patient. With `hold` that patient still looks as they did before they were
   * healed, until `settle()`.
   */
  resume(state: TownState, options?: { beside?: PatientId; hold?: boolean }): void;
  /** The moment in the talk when a healed patient's place in town changes for good. */
  settle(patient: PatientId): void;
  /** Stop drawing and ignore input while a dream or another screen is up. */
  suspend(): void;
  /** Close-up on a patient while a conversation runs; null gives walking back. */
  focus(patient: PatientId | null): void;
  /** Whose mouth moves while a line is being written out. */
  speak(who: PatientId | "banisher" | null): void;
  /** Eyes close and the picture winds up; resolves when it is dark, or at once if the town is not moving. */
  fallAsleep(): Promise<void>;
  dispose(): void;
}

export interface TownStageOptions {
  /** Element that receives the canvas and the walking controls. */
  root: HTMLElement;
  onTalk(patient: PatientId): void;
  /** The graphics card gave up on the town; it has to be disposed of. */
  onLost?(): void;
  /** One foot landed. */
  onStep?(step: Footstep): void;
  /** What the player hears where they stand, a few times a second. */
  onHear?(mix: AmbienceMix): void;
  /** The player walks up to a patient. `side` is -1 left to 1 right. */
  onApproach?(patient: PatientId, side: number): void;
}

/** Resolves to null when this device cannot draw the town; the patient list is used instead. */
export type TownStageFactory = (options: TownStageOptions) => Promise<TownStage | null>;
