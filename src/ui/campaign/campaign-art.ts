const modules = import.meta.glob<string>("../../assets/campaign/*.webp", {
  eager: true,
  import: "default",
});

const ART_BY_STEM = new Map<string, string>();
for (const [assetPath, url] of Object.entries(modules)) {
  const match = assetPath.match(/\/([^/]+)\.webp$/);
  if (match?.[1]) ART_BY_STEM.set(match[1], url);
}

/** Resolves a campaign painting (e.g. `portrait_mariam`, `entry_kamal`, `town_night`). */
export function campaignArtUrl(stem: string): string | null {
  return ART_BY_STEM.get(stem) ?? null;
}
