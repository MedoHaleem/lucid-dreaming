export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return character;
    }
  });
}

/** Reset the shared dialog element before a new overlay fills it. */
export function prepareDialog(): HTMLDivElement {
  const dialog = byId<HTMLDivElement>("dlg");
  dialog.className = "box";
  dialog.style.maxWidth = "";
  dialog.replaceChildren();
  return dialog;
}

export function showVeil(): void {
  byId("veil").hidden = false;
}

export function hideVeil(): void {
  byId("veil").hidden = true;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  } catch {
    return false;
  }
}

interface ViewTransitionLike {
  finished?: Promise<void>;
  ready?: Promise<void>;
  updateCallbackDone?: Promise<void>;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => ViewTransitionLike;
};

/**
 * Progressive same-document View Transition for the setup → ranking → dark
 * ranking → board hand-offs. Modern browsers cross-fade the whole page while
 * older engines (and tests) simply run the update synchronously. Cue-level
 * motion is never wrapped here: card animations remain interruptible.
 */
export function runViewTransition(update: () => void): void {
  try {
    // The deterministic e2e / audit mode expects synchronous hand-offs.
    if (new URLSearchParams(window.location.search).has("fast")) {
      update();
      return;
    }
  } catch {
    // No window/location (DOM-less tests fall through to a direct update).
  }
  if (prefersReducedMotion() || typeof document === "undefined") {
    update();
    return;
  }
  const doc = document as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== "function") {
    update();
    return;
  }
  try {
    const transition = doc.startViewTransition(update);
    // Rapid repeat clicks can reject an interrupted transition; that is benign.
    transition.finished?.catch(() => {});
    transition.ready?.catch(() => {});
  } catch {
    update();
  }
}
