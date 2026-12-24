/** How loud the player wants music, ambience and effects. Kept between visits when the browser allows it. */

export const VOLUME_KINDS = ["music", "ambience", "effects"] as const;
export type VolumeKind = (typeof VOLUME_KINDS)[number];
/** 0 is off, 1 the level the game was mixed at. */
export type Volumes = Record<VolumeKind, number>;

export interface SoundSettings {
  volumes: Volumes;
  muted: boolean;
}

const STORAGE_KEY = "lucid-dreaming.sound";

const level = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;

export function loadSoundSettings(): SoundSettings {
  let saved: Partial<Record<VolumeKind | "muted", unknown>> = {};
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? "{}");
    if (parsed && typeof parsed === "object") saved = parsed;
  } catch {
    // Unreadable or forbidden storage: play at the usual level.
  }
  return {
    volumes: { music: level(saved.music), ambience: level(saved.ambience), effects: level(saved.effects) },
    muted: saved.muted === true,
  };
}

export function saveSoundSettings({ volumes, muted }: SoundSettings): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify({ ...volumes, muted }));
  } catch {
    // Storage is a convenience, never a requirement.
  }
}
