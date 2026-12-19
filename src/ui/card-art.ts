import { isExpansionCardId } from "../game/expansion";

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

/** True when a card snapshot or id belongs to Shadows of the Subconscious. */
export function isExpansionCard(
  card: { readonly isExpansion?: boolean } | null | undefined,
  cardId: string,
): boolean {
  return Boolean(card?.isExpansion) || isExpansionCardId(cardId);
}

/** Resolves the Starry Night artwork URL for a card or ability actor id (e.g. `bmem:0`, `ability:fight`, `enemy:collector`). */
export function cardArtUrl(id: string): string | null {
  const stem = id.replaceAll(":", "_");
  return ART_BY_STEM.get(stem) ?? null;
}

/**
 * Resolves the card back URL for vision or location decks.
 * When `expansion` is true, looks up `back_exp_location` / `back_exp_vision`
 * and NEVER falls back to the base game `back_location` / `back_vision` image.
 */
export function cardBackUrl(kind: "vision" | "location", expansion = false): string | null {
  if (expansion) {
    return ART_BY_STEM.get(kind === "location" ? "back_exp_location" : "back_exp_vision") ?? null;
  }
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
    neutral: backgroundArtUrl("bg_neutral"),
    bright: backgroundArtUrl("bg_bright"),
    dark: backgroundArtUrl("bg_dark"),
  };
}

/** Resolves a named backdrop or illustration in `src/assets/backgrounds/` (e.g. `wizard_edition`). */
export function backgroundArtUrl(stem: string): string | null {
  return BG_BY_STEM.get(stem) ?? null;
}
