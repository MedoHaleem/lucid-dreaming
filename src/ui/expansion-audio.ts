import type { DreamSnapshot, ScoreView } from "../game/types";

export type ExpansionTrackKey =
  | "exp_core"
  | "exp_bright"
  | "exp_dark"
  | "exp_terror"
  | "exp_wake_bright"
  | "exp_wake_dark";

export const EXPANSION_TRACK_KEYS: readonly ExpansionTrackKey[] = [
  "exp_core",
  "exp_bright",
  "exp_dark",
  "exp_terror",
  "exp_wake_bright",
  "exp_wake_dark",
];

const expansionMusicModules = import.meta.glob<string>(
  "../assets/music/expansion/*.{mp3,ogg,webm}",
  { eager: true, import: "default" },
);

const EXP_MUSIC_BY_KEY = new Map<string, string>();
for (const [assetPath, url] of Object.entries(expansionMusicModules)) {
  const match = assetPath.match(/\/([^/]+)\.(?:mp3|ogg|webm)$/i);
  if (match?.[1]) EXP_MUSIC_BY_KEY.set(match[1], url);
}

/** Resolves the bundled URL for an expansion music track, or null when unavailable. */
export function expansionTrackUrl(key: ExpansionTrackKey): string | null {
  return EXP_MUSIC_BY_KEY.get(key) ?? null;
}

/** True when at least one expansion BGM track is bundled. */
export function hasExpansionMusic(): boolean {
  return (
    EXP_MUSIC_BY_KEY.has("exp_core") ||
    EXP_MUSIC_BY_KEY.has("exp_bright") ||
    EXP_MUSIC_BY_KEY.has("exp_dark") ||
    EXP_MUSIC_BY_KEY.has("exp_terror")
  );
}

/** True if the active scene currently contains a Night Terror or Fear/Boss card. */
export function sceneHasTerrorOrBoss(
  snapshot: Pick<DreamSnapshot, "zones" | "cards"> | null | undefined,
): boolean {
  if (!snapshot) return false;
  for (const id of snapshot.zones.scene) {
    const kind = snapshot.cards[id]?.kind;
    if (kind === "terror" || kind === "fear") return true;
  }
  return false;
}

/**
 * Picks the active expansion soundtrack loop with gentle hysteresis matching
 * `selectMusicMood()`, elevating to `exp_terror` whenever a Night Terror or
 * Fear Boss is present in the scene.
 */
export function selectExpansionTrack(
  score: Pick<ScoreView, "bright" | "dark">,
  sceneThreat = false,
  current: ExpansionTrackKey = "exp_core",
): ExpansionTrackKey {
  if (sceneThreat) return "exp_terror";
  const delta = score.bright - score.dark;
  if (delta >= 4) return "exp_bright";
  if (delta <= -4) return "exp_dark";
  if (Math.abs(delta) <= 2) return "exp_core";
  if (current === "exp_terror") return "exp_core";
  return current;
}

/** Picks the waking stinger track for an expansion run ending. */
export function expansionWakingTrackKey(
  score: Pick<ScoreView, "bright" | "dark">,
): "exp_wake_bright" | "exp_wake_dark" {
  return score.bright > score.dark ? "exp_wake_bright" : "exp_wake_dark";
}
