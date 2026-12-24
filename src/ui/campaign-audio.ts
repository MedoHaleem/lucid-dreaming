import loopSeconds from "../assets/music/campaign/loops.json";
import type { PatientId } from "../game/campaign/story";
import { wakingOutcome, type ScoreView, type WakingScore } from "../game/types";

type DreamMood = "core" | "bright" | "dark" | "fear";

export type CampaignTrackKey =
  | "town"
  | "ending"
  | "peace"
  | "wake_bright"
  | "wake_dark"
  | "wake_tie"
  | `talk_${PatientId}`
  | `${PatientId}_${DreamMood}`;

/**
 * Length of every loop in seconds, written by `scripts/build-campaign-music.mjs`;
 * a track without one plays once. The files carry a little of the same music
 * before and after the loop, so any window of exactly this length repeats
 * without a seam whatever padding the MP3 decoder leaves in.
 */
export const CAMPAIGN_LOOP_SECONDS: Partial<Record<CampaignTrackKey, number>> = loopSeconds;

/** Where the repeating window starts inside a file. */
export const LOOP_LEAD_S = 0.25;

const modules = import.meta.glob<string>("../assets/music/campaign/*.mp3", { eager: true, import: "default" });

const URL_BY_KEY = new Map<string, string>();
for (const [assetPath, url] of Object.entries(modules)) {
  const match = assetPath.match(/\/([^/]+)\.mp3$/);
  if (match?.[1]) URL_BY_KEY.set(`campaign:${match[1]}`, url);
}

/** Campaign tracks share the loop player with the expansion, so their names say whose they are. */
export type CampaignLoopKey = `campaign:${CampaignTrackKey}`;

export const campaignLoopKey = (key: CampaignTrackKey): CampaignLoopKey => `campaign:${key}`;

export const isCampaignLoop = (key: string): key is CampaignLoopKey => key.startsWith("campaign:");

export const campaignTrackUrl = (key: CampaignLoopKey): string | null => URL_BY_KEY.get(key) ?? null;

/**
 * The music of a patient's dream: their own melody, warmer when bright leads,
 * wrong when dark leads, and hunted while their worst fear is in the scene. A
 * small change of the score does not switch it back and forth.
 */
export function dreamTrack(
  patient: PatientId,
  score: Pick<ScoreView, "bright" | "dark">,
  fearIsHere: boolean,
  current?: CampaignTrackKey,
): CampaignTrackKey {
  if (fearIsHere) return `${patient}_fear`;
  const lead = score.bright - score.dark;
  if (lead >= 4) return `${patient}_bright`;
  if (lead <= -4) return `${patient}_dark`;
  if (Math.abs(lead) > 2 && (current === `${patient}_bright` || current === `${patient}_dark`)) return current;
  return `${patient}_core`;
}

/** The short piece on waking. */
export const campaignWakingKey = (score: WakingScore): CampaignTrackKey => `wake_${wakingOutcome(score)}`;
