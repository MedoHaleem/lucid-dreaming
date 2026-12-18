/**
 * Shared engine prompt titles used by the Guided Tutorial glue.
 *
 * The engine (`src/game/dream.ts` / `src/game/abilities.ts`) owns these
 * strings; this module is the single UI-side copy so `BrowserHost` and
 * `dialogs.ts` cannot drift apart on the upgrade dialogs or the Step 6 bright
 * refresh prompt. `prompts.test.ts` pins the constants against the titles the
 * real engine actually emits, so an engine copy change fails a test here.
 */

/** First upgrade dialog ("You grow stronger"): ability, ally slot or +1 action. */
export const UPGRADE_OFFER_PROMPT_TITLE = "You grow stronger";

/** Second upgrade dialog, opened by choosing "Upgrade an ability"; Back-capable. */
export const UPGRADE_ABILITY_PROMPT_TITLE = "Upgrade which ability?";

/** Both upgrade dialogs; together they form the Step 13 `.upgrade-modal` flow. */
export const UPGRADE_PROMPT_TITLES = [
  UPGRADE_OFFER_PROMPT_TITLE,
  UPGRADE_ABILITY_PROMPT_TITLE,
] as const;

export type UpgradePromptTitle = (typeof UPGRADE_PROMPT_TITLES)[number];

/** True for either upgrade dialog title (used for tagging and trigger kinds). */
export function isUpgradePromptTitle(title: string): title is UpgradePromptTitle {
  return (UPGRADE_PROMPT_TITLES as readonly string[]).includes(title);
}

/**
 * The bright-reveal refresh prompt raised inside Challenge at Step 6. The host
 * auto-answers only this title; the Locked Room's own "Refresh 1 ability."
 * prompt is a different string and must stay a normal user prompt.
 */
export const BRIGHT_REFRESH_PROMPT_TITLE = "A bright vision. Refresh 1 ability.";

export function isBrightRefreshPromptTitle(title: string): boolean {
  return title === BRIGHT_REFRESH_PROMPT_TITLE;
}
