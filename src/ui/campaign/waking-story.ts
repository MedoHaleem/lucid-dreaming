import type { PatientId, WakingScene } from "../../game/campaign/story";
import type { PatientWaking } from "../../game/campaign/waking";
import { escapeHtml } from "../dom";
import { campaignArtUrl } from "./campaign-art";

/** What the results of a patient's dream tell before the score. */
export interface WakingStory {
  patient: PatientId;
  waking: PatientWaking;
  /** What it means for the patient. */
  note: string;
}

/** Follows the dream's own last sentence, such as "The visions have run out." The fear's says it all. */
const BALANCE: Record<WakingScene, string> = {
  bright: "You came back with more bright than dark.",
  dark: "You came back with more dark than bright.",
  tie: "You came back with as much dark as bright.",
  fear: "",
};

/** How the dream ended and what is left of it, a sentence or two a paragraph. */
export function wakingLines({ scene, kept, carried }: PatientWaking, why: string): string[] {
  const lines = [`${why} ${BALANCE[scene]}`.trim()];
  if (carried) lines.push(`You went in with ${carried.name}, and ${carried.kept ? "you still have it" : "came back without it"}.`);
  if (kept.length > 0) lines.push(`${carried?.kept ? "Also kept" : "Kept"}: ${kept.join(" and ")}.`);
  else if (!carried?.kept) lines.push("No bright memory came back with you.");
  return lines;
}

/** The patient's portrait, for beside the results. The text names them, so it needs no words of its own. */
export function wakingPortrait({ patient }: WakingStory): string {
  const url = campaignArtUrl(`portrait_${patient}`);
  return url ? `<img class="waking__portrait" src="${escapeHtml(url)}" alt="">` : "";
}
