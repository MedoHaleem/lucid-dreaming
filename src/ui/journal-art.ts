import type { JournalEntryKind } from "../game/types";

const journalModules = import.meta.glob<string>("../assets/journal/*.webp", {
  eager: true,
  import: "default",
});

const STAMP_BY_KIND = new Map<string, string>();
for (const [assetPath, url] of Object.entries(journalModules)) {
  const match = assetPath.match(/\/([^/]+)\.webp$/);
  if (match?.[1]) STAMP_BY_KIND.set(match[1], url);
}

/** Return the embedded WebP data URI for a journal event template, or null if absent. */
export function journalStampUrl(kind: JournalEntryKind): string | null {
  return STAMP_BY_KIND.get(kind) ?? null;
}

/** Return all bundled journal stamp stems (used by coverage tests). */
export function journalStampStems(): string[] {
  return [...STAMP_BY_KIND.keys()].sort();
}
