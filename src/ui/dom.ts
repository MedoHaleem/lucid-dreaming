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

/** Answers cannot be pressed this soon after they appear: the press was meant for whatever they replaced. */
const ANSWER_GUARD_MS = 400;

/** `shownAt` is a `performance.now()` reading. */
export const isTooSoon = (shownAt: number): boolean => performance.now() - shownAt < ANSWER_GUARD_MS;

function cleanupDialogVideos(dialog: HTMLElement | null): void {
  dialog?.querySelectorAll<HTMLVideoElement>("video.living-art, video.morph-art").forEach((video) => {
    try {
      video.pause?.();
    } catch {
      // Ignore in mocked/happy-dom environments.
    }
    video.remove();
  });
}

const MODAL_FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

let veilReturnFocus: HTMLElement | null = null;
let veilKeyTrapBound = false;

function backgroundRoots(): HTMLElement[] {
  const appRoot = document.getElementById("app-root");
  if (appRoot) return [appRoot];
  const roots: HTMLElement[] = [];
  const app = document.getElementById("app");
  const wrap = document.getElementById("wrap");
  if (app) roots.push(app);
  if (wrap) roots.push(wrap);
  return roots;
}

function setBackgroundInert(inert: boolean): void {
  for (const root of backgroundRoots()) {
    const inertEl = root as HTMLElement & { inert?: boolean };
    inertEl.inert = inert;
    if (inert) root.setAttribute("aria-hidden", "true");
    else root.removeAttribute("aria-hidden");
  }
}

function modalFocusableElements(): HTMLElement[] {
  const dlg = document.getElementById("dlg");
  const containers: HTMLElement[] = [];
  if (dlg) containers.push(dlg);
  const coach = document.querySelector<HTMLElement>(".tutorial-coach-panel.is-over-veil");
  if (coach) containers.push(coach);
  const result: HTMLElement[] = [];
  for (const container of containers) {
    for (const el of container.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR)) {
      if (el.hidden || el.closest("[hidden]")) continue;
      result.push(el);
    }
  }
  return result;
}

function onVeilKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
  const veil = document.getElementById("veil");
  if (!veil || veil.hidden) return;
  const focusable = modalFocusableElements();
  if (focusable.length === 0) {
    event.preventDefault();
    return;
  }
  const active = document.activeElement;
  const currentIndex = active instanceof HTMLElement ? focusable.indexOf(active) : -1;
  let nextIndex: number;
  if (event.shiftKey) {
    nextIndex = currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1;
  } else {
    nextIndex = currentIndex < 0 || currentIndex >= focusable.length - 1 ? 0 : currentIndex + 1;
  }
  event.preventDefault();
  focusable[nextIndex]?.focus();
}

/** Reset the shared dialog element before a new overlay fills it. */
export function prepareDialog(): HTMLDivElement {
  const dialog = byId<HTMLDivElement>("dlg");
  cleanupDialogVideos(dialog);
  dialog.className = "box";
  dialog.style.maxWidth = "";
  delete dialog.dataset.wakingPose;
  dialog.removeAttribute("aria-labelledby");
  dialog.removeAttribute("aria-describedby");
  dialog.replaceChildren();
  return dialog;
}

export function showVeil(): void {
  const veil = byId("veil");
  if (veil.hidden) {
    const active = document.activeElement;
    veilReturnFocus =
      active instanceof HTMLElement && !veil.contains(active) ? active : null;
  }
  veil.hidden = false;
  setBackgroundInert(true);
  if (!veilKeyTrapBound && typeof document !== "undefined") {
    document.addEventListener("keydown", onVeilKeyDown, true);
    veilKeyTrapBound = true;
  }
}

export function hideVeil(): void {
  const veil = document.getElementById("veil");
  const wasOpen = Boolean(veil && !veil.hidden);
  cleanupDialogVideos(document.getElementById("dlg"));
  if (veil) veil.hidden = true;
  setBackgroundInert(false);
  if (veilKeyTrapBound && typeof document !== "undefined") {
    document.removeEventListener("keydown", onVeilKeyDown, true);
    veilKeyTrapBound = false;
  }
  if (wasOpen) {
    const restore = veilReturnFocus;
    veilReturnFocus = null;
    const active = document.activeElement;
    const focusLost =
      !active ||
      active === document.body ||
      active === document.documentElement ||
      (veil !== null && veil.contains(active));
    if (
      focusLost &&
      restore?.isConnected &&
      !restore.hidden &&
      !restore.closest("[hidden]") &&
      !(restore as HTMLButtonElement).disabled
    ) {
      try {
        restore.focus();
      } catch {
        // Ignore unfocusable elements in minimal DOM mocks.
      }
    }
  }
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

let cachedSearch: string | null = null;
let cachedFastMode = false;

function isFastMode(): boolean {
  try {
    const search = window.location.search;
    if (search !== cachedSearch) {
      cachedSearch = search;
      cachedFastMode = new URLSearchParams(search).has("fast");
    }
    return cachedFastMode;
  } catch {
    // No window/location (DOM-less tests fall through to a direct update).
    return false;
  }
}

/**
 * Progressive same-document View Transition for the setup → ranking → dark
 * ranking → board hand-offs. Modern browsers cross-fade the whole page while
 * older engines (and tests) simply run the update synchronously. Cue-level
 * motion is never wrapped here: card animations remain interruptible.
 */
export function runViewTransition(update: () => void): void {
  // The deterministic e2e / audit mode expects synchronous hand-offs.
  if (isFastMode()) {
    update();
    return;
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
 * Wraps a DOM update that moves named cards (the `.rk` ranking slots) in a
 * native same-document View Transition. The returned promise
 * settles as soon as the update has committed, so game pacing and resolver
 * cues never wait on the flight animation. Missing support, `?fast=1`
 * and reduced-motion all update synchronously. Interrupted transitions from
 * rapid clicks are swallowed by design; the newest snapshot always wins.
 */
export function runCardViewTransition(
  update: () => void,
  onCleanup?: () => void,
): Promise<void> {
  if (isFastMode()) {
    try {
      update();
    } finally {
      onCleanup?.();
    }
    return Promise.resolve();
  }
  if (prefersReducedMotion() || typeof document === "undefined") {
    try {
      update();
    } finally {
      onCleanup?.();
    }
    return Promise.resolve();
  }
  const doc = document as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== "function") {
    try {
      update();
    } finally {
      onCleanup?.();
    }
    return Promise.resolve();
  }
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    markCardTransition(false);
    onCleanup?.();
  };
  markCardTransition(true);
  let transition: ViewTransitionLike;
  try {
    transition = doc.startViewTransition(update);
  } catch {
    release();
    update();
    return Promise.resolve();
  }
  try {
    transition.finished?.catch(() => {}).finally(release);
    // `finished` normally exists; keep the guard for partial implementations.
    if (!transition.finished) release();
    transition.ready?.catch(() => {});
    transition.updateCallbackDone?.catch(() => {});
  } catch {
    release();
  }
  return (
    transition.updateCallbackDone ?? transition.ready ?? Promise.resolve()
  ).catch(() => {});
}
