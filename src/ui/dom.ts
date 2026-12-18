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
  const dlg = document.getElementById("dlg");
  dlg?.querySelectorAll<HTMLVideoElement>("video.living-art, video.morph-art").forEach((video) => {
    try {
      video.pause?.();
    } catch {
      // Ignore in mocked/happy-dom environments.
    }
    video.remove();
  });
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

let cardTransitionDepth = 0;

function markCardTransition(active: boolean): void {
  if (typeof document === "undefined" || !document.documentElement) return;
  if (active) {
    cardTransitionDepth += 1;
    document.documentElement.dataset.vt = "cards";
    return;
  }
  cardTransitionDepth = Math.max(0, cardTransitionDepth - 1);
  if (cardTransitionDepth === 0) delete document.documentElement.dataset.vt;
}

/**
 * Wraps a DOM update that moves named cards (board zones or `.rk` ranking
 * slots) in a native same-document View Transition. The returned promise
 * settles as soon as the update has committed, so game pacing and resolver
 * cues never wait on the 460ms flight animation. Missing support, `?fast=1`
 * and reduced-motion all update synchronously. Interrupted transitions from
 * rapid clicks are swallowed by design; the newest snapshot always wins.
 */
export function runCardViewTransition(update: () => void): Promise<void> {
  try {
    if (new URLSearchParams(window.location.search).has("fast")) {
      update();
      return Promise.resolve();
    }
  } catch {
    // DOM-less tests fall through.
  }
  if (prefersReducedMotion() || typeof document === "undefined") {
    update();
    return Promise.resolve();
  }
  const doc = document as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== "function") {
    update();
    return Promise.resolve();
  }
  markCardTransition(true);
  let transition: ViewTransitionLike;
  try {
    transition = doc.startViewTransition(update);
  } catch {
    markCardTransition(false);
    update();
    return Promise.resolve();
  }
  try {
    transition.finished?.catch(() => {}).finally(() => markCardTransition(false));
    // `finished` normally exists; keep the guard for partial implementations.
    if (!transition.finished) markCardTransition(false);
    transition.ready?.catch(() => {});
    transition.updateCallbackDone?.catch(() => {});
  } catch {
    markCardTransition(false);
  }
  return (
    transition.updateCallbackDone ?? transition.ready ?? Promise.resolve()
  ).catch(() => {});
}
