import {
  computeEndTurnPreview,
  simulateMemoryDelta,
  targetingModeFromSelection,
  type EndTurnPreview,
  type MemoryDeltaPreview,
} from "../../game/preview";
import type { DreamSnapshot } from "../../game/types";

/**
 * Guided-tutorial score preview badges (ticket 03, spec §5.2 Step 3 / H6).
 *
 * While a board targeting selection is open during the tutorial, each
 * candidate scene card gets a `.score-preview-badge` child. Strict steps may
 * narrow that set to the allowed choices (`allowedCardIds`): at Step 3 only
 * `bmem:5` is a legal pick, so only its badge is shown and ringed — forbidden
 * candidates no longer carry misleading score totals. Without an allow-list
 * (free play, general previews) every candidate is badged. The numbers come
 * from the pure `simulateMemoryDelta(snapshot, mode, cardId)` selector (T1's
 * immediate-Embrace semantics), so for the Step 3 picker (`bmem:5`, Embrace)
 * the badge shows:
 *
 *   +6 Bright                    base memory value
 *   Memories Contest: 0 → +5     changed contest impact (`contest.text`)
 *   +11 Bright total             `brightDelta` (base + contest swing)
 *
 * The real post-Embrace score is 11/0, so the badge matches the engine.
 *
 * Public API (also re-exported from `overlay.ts` / `index.ts`):
 *
 *   renderScorePreviewBadges(snapshot, board, document?, options?)
 *       Append/refresh the badges for `board.selectionIds` + `selectionTitle`.
 *       `options.allowedCardIds` optionally restricts which candidates get a
 *       badge (the overlay passes the active strict step's `pickCardIds`).
 *       Returns the badge elements. Calling it with no selection (or a
 *       selection that has no targeting preview mode) clears the badges.
 *   clearScorePreviewBadges(document?)
 *       Remove every `.score-preview-badge` in the document.
 *
 * Badges live inside the candidate `.card` element so they move with the
 * board's transform. They are `pointer-events: none` decorations
 * (`aria-hidden`), because the tutorial copy announces the same numbers; the
 * card itself keeps its own accessible label.
 */

/** The structural slice of `Board` this module needs (real `Board` satisfies it). */
export interface ScorePreviewBoard {
  selectionIds: ReadonlySet<string> | null;
  selectionTitle: string | null;
  elementFor?(cardId: string): HTMLElement | undefined;
}

export const SCORE_PREVIEW_BADGE_CLASS = "score-preview-badge";

/** Optional rendering controls for {@link renderScorePreviewBadges}. */
export interface ScorePreviewOptions {
  /**
   * Candidate ids that are legal choices right now. Omit to badge every
   * candidate (free play and general previews keep the original behaviour).
   */
  allowedCardIds?: ReadonlySet<string> | readonly string[];
}

interface BadgeEntry {
  cardId: string;
  delta: MemoryDeltaPreview;
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

function classed(doc: Document, tag: string, className: string, text?: string): HTMLElement {
  const element = doc.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function resolveCardElement(
  doc: Document,
  board: ScorePreviewBoard,
  cardId: string,
): HTMLElement | null {
  const fromBoard = board.elementFor?.(cardId);
  if (fromBoard && fromBoard.isConnected) return fromBoard;
  for (const card of doc.querySelectorAll<HTMLElement>("#stage .card[data-card-id]")) {
    if (card.dataset.cardId === cardId) return card;
  }
  return null;
}

function isAllowed(allowed: ScorePreviewOptions["allowedCardIds"], cardId: string): boolean {
  if (!allowed) return true;
  return Array.isArray(allowed)
    ? (allowed as readonly string[]).includes(cardId)
    : (allowed as ReadonlySet<string>).has(cardId);
}

/** Stable content signature: skip rebuilding identical badges on repeated syncs. */
function signatureFor(entries: readonly BadgeEntry[]): string {
  return entries
    .map(({ cardId, delta }) => {
      const contests = delta.contests
        .filter((contest) => contest.changed)
        .map((contest) => contest.text)
        .join(";");
      return [
        cardId,
        delta.mode,
        delta.baseBrightDelta,
        delta.baseDarkDelta,
        delta.brightDelta,
        delta.darkDelta,
        contests,
        delta.conditional ? "conditional" : "",
      ].join("~");
    })
    .join("|");
}

function buildBadge(doc: Document, entry: BadgeEntry, signature: string): HTMLElement {
  const { cardId, delta } = entry;
  const badge = classed(doc, "span", SCORE_PREVIEW_BADGE_CLASS);
  badge.dataset.previewTarget = cardId;
  badge.dataset.previewMode = delta.mode;
  badge.dataset.previewSig = signature;
  badge.dataset.brightDelta = signed(delta.baseBrightDelta);
  badge.dataset.brightTotal = signed(delta.brightDelta);
  badge.setAttribute("aria-hidden", "true");

  badge.appendChild(classed(doc, "span", "score-preview-badge__eyebrow", "Score Preview"));

  if (delta.baseBrightDelta !== 0) {
    badge.appendChild(
      classed(
        doc,
        "span",
        "score-preview-badge__line score-preview-badge__line--bright",
        `${signed(delta.baseBrightDelta)} Bright`,
      ),
    );
  }
  if (delta.baseDarkDelta !== 0) {
    badge.appendChild(
      classed(
        doc,
        "span",
        "score-preview-badge__line score-preview-badge__line--dark",
        `${signed(delta.baseDarkDelta)} Dark`,
      ),
    );
  }

  for (const contest of delta.contests) {
    if (!contest.changed) continue;
    const tone =
      contest.bonusAfter < contest.bonusBefore
        ? "score-preview-badge__contest--warning"
        : "score-preview-badge__contest--gain";
    badge.appendChild(
      classed(
        doc,
        "span",
        `score-preview-badge__contest ${tone}`,
        // `contest.text` already carries "Memories Contest: 0 → +5".
        `${contest.text}${delta.conditional ? " (if recruited)" : ""}`,
      ),
    );
  }

  if (delta.brightDelta !== 0) {
    badge.appendChild(
      classed(
        doc,
        "span",
        "score-preview-badge__total score-preview-badge__total--bright",
        `${signed(delta.brightDelta)} Bright total`,
      ),
    );
  }
  if (delta.darkDelta !== 0) {
    badge.appendChild(
      classed(
        doc,
        "span",
        "score-preview-badge__total score-preview-badge__total--dark",
        `${signed(delta.darkDelta)} Dark total`,
      ),
    );
  }
  if (
    delta.brightDelta === 0 &&
    delta.darkDelta === 0 &&
    delta.baseBrightDelta === 0 &&
    delta.baseDarkDelta === 0
  ) {
    badge.appendChild(classed(doc, "span", "score-preview-badge__total", "No score change"));
  }
  return badge;
}

/** True when the badges already in the DOM are exactly the ones we would render. */
function badgesCurrent(doc: Document, entries: readonly BadgeEntry[], signature: string): boolean {
  const existing = Array.from(doc.querySelectorAll<HTMLElement>(`.${SCORE_PREVIEW_BADGE_CLASS}`));
  if (existing.length !== entries.length) return false;
  const expected = new Set(entries.map((entry) => entry.cardId));
  for (const badge of existing) {
    if (badge.dataset.previewSig !== signature) return false;
    const cardId = badge.dataset.previewTarget ?? "";
    if (!expected.has(cardId)) return false;
    const card = badge.closest<HTMLElement>(".card");
    if (!card || card.dataset.cardId !== cardId) return false;
  }
  return true;
}

/**
 * Render (or refresh) the tutorial score preview badges for the open board
 * selection. Idempotent: repeated calls with the same snapshot/selection keep
 * the existing DOM nodes; any state change rebuilds them from scratch.
 */
export function renderScorePreviewBadges(
  snapshot: DreamSnapshot,
  board: ScorePreviewBoard,
  doc: Document = document,
  options: ScorePreviewOptions = {},
): HTMLElement[] {
  const selection = board.selectionIds;
  const mode = targetingModeFromSelection(snapshot, board.selectionTitle);
  if (!selection || selection.size === 0 || !mode) {
    clearScorePreviewBadges(doc);
    return [];
  }

  let baselinePreview: EndTurnPreview | undefined;
  const entries: BadgeEntry[] = [];
  for (const cardId of selection) {
    // Only live scene candidates can be previewed (matches the contest HUD).
    if (!snapshot.zones.scene.includes(cardId)) continue;
    if (!isAllowed(options.allowedCardIds, cardId)) continue;
    if (mode !== "embrace" && !baselinePreview) {
      baselinePreview = computeEndTurnPreview(snapshot);
    }
    const delta = simulateMemoryDelta(snapshot, mode, cardId, baselinePreview);
    if (delta) entries.push({ cardId, delta });
  }
  if (entries.length === 0) {
    clearScorePreviewBadges(doc);
    return [];
  }

  const signature = signatureFor(entries);
  if (badgesCurrent(doc, entries, signature)) {
    return Array.from(doc.querySelectorAll<HTMLElement>(`.${SCORE_PREVIEW_BADGE_CLASS}`));
  }

  clearScorePreviewBadges(doc);
  const rendered: HTMLElement[] = [];
  for (const entry of entries) {
    const card = resolveCardElement(doc, board, entry.cardId);
    if (!card) continue;
    const badge = buildBadge(doc, entry, signature);
    card.appendChild(badge);
    rendered.push(badge);
  }
  return rendered;
}

/** Remove every tutorial score preview badge from the document. */
export function clearScorePreviewBadges(doc: Document = document): void {
  for (const badge of doc.querySelectorAll(`.${SCORE_PREVIEW_BADGE_CLASS}`)) badge.remove();
}
