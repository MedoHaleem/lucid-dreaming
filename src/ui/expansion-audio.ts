import type { DreamSnapshot, ScoreView, WakingScore } from "../game/types";

export type ExpansionTrackKey =
  | "exp_core"
  | "exp_bright"
  | "exp_dark"
  | "exp_terror"
  | "exp_wake_bright"
  | "exp_wake_dark";

export type Wave2TrackKey =
  | "liminal_core"
  | "liminal_bright"
  | "liminal_dark"
  | "liminal_terror"
  | "liminal_wake_bright"
  | "liminal_wake_dark";

export const EXPANSION_TRACK_KEYS: readonly ExpansionTrackKey[] = [
  "exp_core",
  "exp_bright",
  "exp_dark",
  "exp_terror",
  "exp_wake_bright",
  "exp_wake_dark",
];

export const WAVE2_TRACK_KEYS: readonly Wave2TrackKey[] = [
  "liminal_core",
  "liminal_bright",
  "liminal_dark",
  "liminal_terror",
  "liminal_wake_bright",
  "liminal_wake_dark",
];

const EXP_TO_WAVE2: Readonly<Record<ExpansionTrackKey, Wave2TrackKey>> = {
  exp_core: "liminal_core",
  exp_bright: "liminal_bright",
  exp_dark: "liminal_dark",
  exp_terror: "liminal_terror",
  exp_wake_bright: "liminal_wake_bright",
  exp_wake_dark: "liminal_wake_dark",
};

const expansionMusicModules = import.meta.glob<string>(
  "../assets/music/expansion/*.{mp3,ogg,webm}",
  { eager: true, import: "default" },
);

const wave2MusicModules = import.meta.glob<string>(
  "../assets/music/wave2/*.{mp3,ogg,webm}",
  { eager: true, import: "default" },
);

const EXP_MUSIC_BY_KEY = new Map<string, string>();
for (const [assetPath, url] of Object.entries(expansionMusicModules)) {
  const match = assetPath.match(/\/([^/]+)\.(?:mp3|ogg|webm)$/i);
  if (match?.[1]) EXP_MUSIC_BY_KEY.set(match[1], url);
}

const WAVE2_MUSIC_BY_KEY = new Map<string, string>();
for (const [assetPath, url] of Object.entries(wave2MusicModules)) {
  const match = assetPath.match(/\/([^/]+)\.(?:mp3|ogg|webm)$/i);
  if (match?.[1]) WAVE2_MUSIC_BY_KEY.set(match[1], url);
}

/** Resolves the bundled URL for a Wave 2 (Architects of the Liminal, Lyria 4) track. */
export function wave2TrackUrl(key: Wave2TrackKey): string | null {
  return WAVE2_MUSIC_BY_KEY.get(key) ?? null;
}

/** True when at least one Wave 2 BGM track is bundled. */
export function hasWave2Music(): boolean {
  return (
    WAVE2_MUSIC_BY_KEY.has("liminal_core") ||
    WAVE2_MUSIC_BY_KEY.has("liminal_bright") ||
    WAVE2_MUSIC_BY_KEY.has("liminal_dark") ||
    WAVE2_MUSIC_BY_KEY.has("liminal_terror")
  );
}

/** Resolves the bundled URL for an expansion music track (optionally preferring Wave 2 Lyria 4). */
export function expansionTrackUrl(
  key: ExpansionTrackKey,
  preferWave2 = false,
): string | null {
  if (preferWave2) {
    const w2 = WAVE2_MUSIC_BY_KEY.get(EXP_TO_WAVE2[key]);
    if (w2) return w2;
  }
  return EXP_MUSIC_BY_KEY.get(key) ?? null;
}

/** True when at least one expansion BGM track (Wave 1 or Wave 2) is bundled. */
export function hasExpansionMusic(): boolean {
  return (
    EXP_MUSIC_BY_KEY.has("exp_core") ||
    EXP_MUSIC_BY_KEY.has("exp_bright") ||
    EXP_MUSIC_BY_KEY.has("exp_dark") ||
    EXP_MUSIC_BY_KEY.has("exp_terror") ||
    hasWave2Music()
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

export type { WakingScore };

/** Classifies a waking score by its authoritative title, falling back to totals. */
export function wakingOutcome(score: WakingScore): "bright" | "dark" | "tie" {
  if (score.title === "You wake at peace") return "bright";
  if (score.title === "You wake troubled") return "dark";
  if (score.title === "You wake unsure") return "tie";
  if (score.bright > score.dark) return "bright";
  if (score.dark > score.bright) return "dark";
  return "tie";
}

/** Picks the waking stinger track for an expansion run ending. */
export function expansionWakingTrackKey(
  score: WakingScore,
): "exp_wake_bright" | "exp_wake_dark" {
  return wakingOutcome(score) === "bright" ? "exp_wake_bright" : "exp_wake_dark";
}
