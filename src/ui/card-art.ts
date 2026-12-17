const cardModules = import.meta.glob<string>("../assets/cards/*.webp", {
  eager: true,
  import: "default",
});

const backgroundModules = import.meta.glob<string>("../assets/backgrounds/*.webp", {
  eager: true,
  import: "default",
});

const ART_BY_STEM = new Map<string, string>();
for (const [assetPath, url] of Object.entries(cardModules)) {
  const match = assetPath.match(/\/([^/]+)\.webp$/);
  if (match?.[1]) ART_BY_STEM.set(match[1], url);
}

const BG_BY_STEM = new Map<string, string>();
for (const [assetPath, url] of Object.entries(backgroundModules)) {
  const match = assetPath.match(/\/([^/]+)\.webp$/);
  if (match?.[1]) BG_BY_STEM.set(match[1], url);
}

/** Resolves the Starry Night artwork URL for a card or ability actor id (e.g. `bmem:0`, `ability:fight`). */
export function cardArtUrl(id: string): string | null {
  const stem = id.replaceAll(":", "_");
  return ART_BY_STEM.get(stem) ?? null;
}

/** Resolves the Starry Night card back URL for vision or location decks. */
export function cardBackUrl(kind: "vision" | "location"): string | null {
  return ART_BY_STEM.get(kind === "location" ? "back_location" : "back_vision") ?? null;
}

export interface StageBackgrounds {
  neutral: string | null;
  bright: string | null;
  dark: string | null;
}

/** Resolves the three score-reactive Starry Night stage backgrounds. */
export function stageBackgroundUrls(): StageBackgrounds {
  return {
    neutral: BG_BY_STEM.get("bg_neutral") ?? null,
    bright: BG_BY_STEM.get("bg_bright") ?? null,
    dark: BG_BY_STEM.get("bg_dark") ?? null,
  };
}
