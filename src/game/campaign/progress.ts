import type { WakingOutcome } from "../types";
import { PATIENT_DECKS } from "./patients";
import { isRecording, type DreamRecording } from "./recording";
import { PATIENT_IDS, type PatientId } from "./story";

/** One key for every version, so an unreadable save is replaced instead of left behind. */
export const CAMPAIGN_KEY = "ld_campaign";
const VERSION = 1;

/** `talked` means they gave permission, so their dream can be entered. */
export type PatientStatus = "new" | "talked" | "healed";

export interface PatientProgress {
  status: PatientStatus;
  /** Dreams played to the end. */
  tries: number;
  lastWaking: WakingOutcome | null;
  /** Card id of the memory the player last chose to carry in. Absent until they choose one. */
  carry?: string;
  /** Their dream, while it is neither finished nor given up. */
  dream?: DreamRecording;
}

export interface CampaignProgress {
  version: typeof VERSION;
  patients: Record<PatientId, PatientProgress>;
  endingSeen: boolean;
}

export type ProgressStorage = Pick<Storage, "getItem" | "setItem">;

function eachPatient(
  make: (patient: PatientId) => PatientProgress,
): Record<PatientId, PatientProgress> {
  return Object.fromEntries(PATIENT_IDS.map((id) => [id, make(id)])) as Record<
    PatientId,
    PatientProgress
  >;
}

function change(
  progress: CampaignProgress,
  patient: PatientId,
  next: Partial<PatientProgress>,
): CampaignProgress {
  const patients = { ...progress.patients, [patient]: { ...progress.patients[patient], ...next } };
  return { ...progress, patients };
}

// ── Transitions ───────────────────────────────────────────────────────────────

export function restart(): CampaignProgress {
  return {
    version: VERSION,
    patients: eachPatient(() => ({ status: "new", tries: 0, lastWaking: null })),
    endingSeen: false,
  };
}

export function talked(progress: CampaignProgress, patient: PatientId): CampaignProgress {
  return progress.patients[patient].status === "new"
    ? change(progress, patient, { status: "talked" })
    : progress;
}

/** The memory for the next new dream. One that is still open stays until the new one is dealt in its place. */
export function carrying(
  progress: CampaignProgress,
  patient: PatientId,
  carry: string,
): CampaignProgress {
  return change(progress, patient, { carry });
}

/** How far a dream has come, so that the player can go on from there. */
export function dreaming(
  progress: CampaignProgress,
  patient: PatientId,
  dream: DreamRecording,
): CampaignProgress {
  return change(progress, patient, { dream });
}

/** Given up part-way: it does not count as a try. */
export function dreamLeft(progress: CampaignProgress, patient: PatientId): CampaignProgress {
  return change(progress, patient, { dream: undefined });
}

/** Waking at peace heals for good; any other waking leaves the dream open to another try. */
export function dreamEnded(
  progress: CampaignProgress,
  patient: PatientId,
  outcome: WakingOutcome,
): CampaignProgress {
  const { status, tries } = progress.patients[patient];
  return change(progress, patient, {
    status: outcome === "bright" || status === "healed" ? "healed" : "talked",
    tries: tries + 1,
    lastWaking: outcome,
    dream: undefined,
  });
}

export function endingSeen(progress: CampaignProgress): CampaignProgress {
  return { ...progress, endingSeen: true };
}

// ── Readings ──────────────────────────────────────────────────────────────────

export function healedCount(progress: CampaignProgress): number {
  return PATIENT_IDS.filter((id) => progress.patients[id].status === "healed").length;
}

export function endingIsDue(progress: CampaignProgress): boolean {
  return !progress.endingSeen && healedCount(progress) === PATIENT_IDS.length;
}

export function hasStarted(progress: CampaignProgress): boolean {
  return PATIENT_IDS.some((id) => progress.patients[id].status !== "new");
}

// ── Save and load ─────────────────────────────────────────────────────────────

function isPatientProgress(value: unknown): value is PatientProgress {
  if (!value || typeof value !== "object") return false;
  const { status, tries, lastWaking } = value as Record<string, unknown>;
  return (
    ["new", "talked", "healed"].includes(status as string) &&
    Number.isInteger(tries) &&
    (tries as number) >= 0 &&
    (lastWaking === null || ["bright", "dark", "tie"].includes(lastWaking as string))
  );
}

/**
 * Anything missing, damaged or from another version starts a new campaign. A
 * memory the patient does not offer is only forgotten: the dream plays without.
 * So is a damaged dream; the patient is still there to begin another.
 */
export function loadProgress(storage: ProgressStorage | null): CampaignProgress {
  try {
    const saved = JSON.parse(storage?.getItem(CAMPAIGN_KEY) ?? "null") as CampaignProgress | null;
    if (
      saved?.version === VERSION &&
      typeof saved.endingSeen === "boolean" &&
      PATIENT_IDS.every((id) => isPatientProgress(saved.patients[id]))
    ) {
      for (const id of PATIENT_IDS) {
        const { carry, dream } = saved.patients[id];
        if (carry !== undefined && !PATIENT_DECKS[id].carry.includes(carry)) {
          delete saved.patients[id].carry;
        }
        if (dream !== undefined && !isRecording(dream, id)) delete saved.patients[id].dream;
      }
      return saved;
    }
  } catch {
    // Unreadable storage or broken text: start over.
  }
  return restart();
}

/** Answers whether it was kept. */
export function saveProgress(storage: ProgressStorage | null, progress: CampaignProgress): boolean {
  try {
    storage?.setItem(CAMPAIGN_KEY, JSON.stringify(progress));
    return storage !== null;
  } catch {
    // Private mode or full storage: the campaign still plays, it is just not kept.
    return false;
  }
}
