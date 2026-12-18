/**
 * Zero-dependency slot-reel numeric readouts (game-feel layer).
 *
 * `setReelText(el, next, previous?)` owns the *content* of a numeric readout:
 * every digit becomes a `<span class="reel-digit" data-from data-to>` while
 * signs, spaces, separators and words stay as plain text nodes. The element's
 * `textContent` is therefore always the exact new value (`"+10"`, `"2 : 3"`,
 * `"Bright 14 · Dark 17"` …), which keeps screen readers and text assertions
 * happy.
 *
 * The roll itself is pure CSS (see `spec-readability.css`): a rolling digit's
 * `::before` / `::after` pseudo-elements slide the old and new glyph through a
 * clipped 1.2em column. The roll lasts 400ms with a 50ms left-to-right stagger
 * and `animation-fill-mode: both`, so this module schedules **no timers** and
 * needs no cleanup. `prefers-reduced-motion` is handled by the stylesheet.
 */

/** Duration of one digit's roll in `spec-readability.css` (documentation/test constant). */
export const REEL_ROLL_MS = 400;
/** Extra delay between consecutive rolling digits, left → right. */
export const REEL_STAGGER_MS = 50;

function isAsciiDigit(character: string): boolean {
  return character >= "0" && character <= "9";
}

function digitsOf(text: string): string[] {
  const digits: string[] = [];
  for (const character of text) {
    if (isAsciiDigit(character)) digits.push(character);
  }
  return digits;
}

function digitGroupsOf(text: string): string[] {
  const groups: string[] = [];
  let current = "";
  for (const character of text) {
    if (isAsciiDigit(character)) {
      current += character;
    } else if (current.length > 0) {
      groups.push(current);
      current = "";
    }
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

/**
 * Updates a numeric readout with a slot-reel roll from `previous` (or the
 * element's current text when `previous` is omitted) to `next`.
 *
 * - First render (no old text) builds static digit spans and skips the roll.
 * - Re-setting the same text is a no-op: the existing nodes are untouched.
 * - Missing DOM (`null` / `undefined` / detached / DOM-less) never throws.
 * - Only digits whose glyph actually changes get the rolling class; unchanged
 *   digits and every non-digit character render exactly as before.
 * - When the number grows (`9` → `10`) the new leading digit rolls in from
 *   blank; when it shrinks (`10` → `9`) the surviving digit rolls from the
 *   previous value at the same right-aligned position.
 */
export function setReelText(
  el: HTMLElement | null | undefined,
  next: string | number,
  previous?: string | number,
): void {
  if (!el || typeof el !== "object") return;
  const nextText = String(next);
  const currentText = typeof el.textContent === "string" ? el.textContent : "";
  // No change → leave the (possibly plain-text) nodes exactly as they are.
  if (currentText === nextText) return;

  const doc =
    el.ownerDocument ?? (typeof document !== "undefined" ? document : null);
  if (!doc) {
    // DOM-less host: degrade to plain text rather than throwing.
    try {
      el.textContent = nextText;
    } catch {
      /* a fully frozen fake element is fine to ignore */
    }
    return;
  }
  if (typeof el.replaceChildren !== "function" || typeof doc.createElement !== "function") {
    try {
      el.textContent = nextText;
    } catch {
      /* ignore read-only mocks */
    }
    return;
  }

  const oldText = previous !== undefined ? String(previous) : currentText;
  const oldGroups = digitGroupsOf(oldText);
  const nextGroups = digitGroupsOf(nextText);
  const nextDigits = digitsOf(nextText);
  // Right-align digits within each contiguous number group when group counts
  // match so independent numbers (e.g. "Bright 22 · Dark 17" → "Bright 22 · Dark 7")
  // never cross-wire digits; fall back to global right-alignment otherwise.
  const fromDigits: string[] = new Array(nextDigits.length).fill("");
  if (oldGroups.length > 0 && oldGroups.length === nextGroups.length) {
    let cursor = 0;
    for (let groupIndex = 0; groupIndex < nextGroups.length; groupIndex += 1) {
      const oldGroup = oldGroups[groupIndex]!;
      const nextGroup = nextGroups[groupIndex]!;
      for (let index = 0; index < nextGroup.length; index += 1) {
        const fromEnd = nextGroup.length - 1 - index;
        const oldIndex = oldGroup.length - 1 - fromEnd;
        fromDigits[cursor++] = oldIndex >= 0 ? oldGroup[oldIndex]! : "";
      }
    }
  } else {
    const oldDigits = digitsOf(oldText);
    for (let index = 0; index < nextDigits.length; index += 1) {
      if (oldDigits.length === 0) {
        fromDigits[index] = nextDigits[index]!;
        continue;
      }
      const fromEnd = nextDigits.length - 1 - index;
      const oldIndex = oldDigits.length - 1 - fromEnd;
      fromDigits[index] = oldIndex >= 0 ? oldDigits[oldIndex]! : "";
    }
  }
  const canRoll = oldText.length > 0 && oldText !== nextText;

  const fragment = doc.createDocumentFragment();
  let digitIndex = 0;
  let rollIndex = 0;
  for (const character of nextText) {
    if (isAsciiDigit(character)) {
      const span = doc.createElement("span");
      span.className = "reel-digit";
      const from = fromDigits[digitIndex] ?? character;
      span.setAttribute("data-from", from);
      span.setAttribute("data-to", character);
      span.textContent = character;
      if (canRoll && from !== character) {
        span.classList.add("reel-digit--roll");
        // Stagger only across the digits that actually roll, left → right.
        span.style.setProperty("--reel-index", String(rollIndex));
        rollIndex += 1;
      }
      fragment.appendChild(span);
      digitIndex += 1;
    } else {
      fragment.appendChild(doc.createTextNode(character));
    }
  }
  el.replaceChildren(fragment);
}
