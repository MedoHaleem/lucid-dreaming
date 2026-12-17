export type MusicMood = "neutral" | "bright" | "dark";

export type SfxKey =
  | "ui_click"
  | "card_deal"
  | "location_bright"
  | "location_dark"
  | "location_uncertain"
  | "turn_end"
  | "wake_bright"
  | "wake_dark"
  | "wake_tie"
  | "ability_fight"
  | "ability_embrace"
  | "ability_make_peace"
  | "ability_collapse"
  | "ability_run"
  | "ability_help"
  | "ability_recruit"
  | "ability_challenge"
  | "ability_refresh"
  | "power_imag"
  | "power_toy"
  | "power_angel"
  | "power_pet"
  | "deck_shuffle"
  | "unlock_room"
  | "fear_enter"
  | "fear_crumble"
  | "fear_escape"
  | "upgrade_pick"
  | "nightmare_jolt"
  | "heaven_shield"
  | "enemy_partner"
  | "enemy_boss"
  | "enemy_ex"
  | "enemy_dark_singe"
  | "enemy_shove";

export const ALL_SFX_KEYS: readonly SfxKey[] = [
  "ui_click",
  "card_deal",
  "location_bright",
  "location_dark",
  "location_uncertain",
  "turn_end",
  "wake_bright",
  "wake_dark",
  "wake_tie",
  "ability_fight",
  "ability_embrace",
  "ability_make_peace",
  "ability_collapse",
  "ability_run",
  "ability_help",
  "ability_recruit",
  "ability_challenge",
  "ability_refresh",
  "power_imag",
  "power_toy",
  "power_angel",
  "power_pet",
  "deck_shuffle",
  "unlock_room",
  "fear_enter",
  "fear_crumble",
  "fear_escape",
  "upgrade_pick",
  "nightmare_jolt",
  "heaven_shield",
  "enemy_partner",
  "enemy_boss",
  "enemy_ex",
  "enemy_dark_singe",
  "enemy_shove",
];

const musicModules = import.meta.glob<string>("../assets/music/*.mp3", {
  eager: true,
  import: "default",
});

const sfxModules = import.meta.glob<string>("../assets/sfx/*.mp3", {
  eager: true,
  import: "default",
});

const MUSIC_BY_MOOD = new Map<MusicMood, string>();
for (const [assetPath, url] of Object.entries(musicModules)) {
  const match = assetPath.match(/\/music_(neutral|bright|dark)\.mp3$/);
  if (match?.[1]) MUSIC_BY_MOOD.set(match[1] as MusicMood, url);
}

const SFX_BY_KEY = new Map<string, string>();
for (const [assetPath, url] of Object.entries(sfxModules)) {
  const match = assetPath.match(/\/([^/]+)\.mp3$/);
  if (match?.[1]) SFX_BY_KEY.set(match[1], url);
}

export function musicUrl(mood: MusicMood): string | null {
  return MUSIC_BY_MOOD.get(mood) ?? null;
}

export function sfxUrl(key: SfxKey): string | null {
  return SFX_BY_KEY.get(key) ?? null;
}
