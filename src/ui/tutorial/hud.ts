import type { DreamSnapshot } from "../../game/types";

/**
 * Tutorial HUD anchors (ticket 03, spec §5.2 spotlights / H6 / H7).
 *
 * The tutorial spotlights real, stable ids that the base game did not have.
 * This class creates and maintains them ONLY while a tutorial overlay is
 * mounted; `destroy()` removes every one of them and restores the default
 * `#acts` markup:
 *
 *   #score-hud         compact "Bright 11 · Dark 0" pill, appended to #wrap
 *                      (fixed top-left, z-index 950 — above the dimmer).
 *   #memory-zone       transparent anchor covering #zMem (the existing zone).
 *   #locked-room-zone  transparent anchor covering #zRoom.
 *   #contest-hud       transparent anchor covering #contest-scale-bar.
 *   #ap-counter        span wrapping #acts's children so the AP pill can be
 *                      ringed without changing Board's non-tutorial markup.
 *                      Board.sync rewrites #acts.innerHTML every sync, so the
 *                      overlay calls `sync()` after each board sync to re-wrap.
 *   #end-turn-btn      NOT created here: index.html owns the stable span inside
 *                      #bEnd; the tactical preview layer preserves it.
 *
 * Nothing here touches game state; the only snapshot input is `snapshot.score`.
 */

export interface TutorialHudOptions {
  /** Root to mount #score-hud into (the real #wrap). */
  root: HTMLElement;
  document?: Document;
}

export const SCORE_HUD_ID = "score-hud";
export const AP_COUNTER_ID = "ap-counter";
export const MEMORY_ZONE_ID = "memory-zone";
export const LOCKED_ROOM_ZONE_ID = "locked-room-zone";
export const CONTEST_HUD_ID = "contest-hud";

const SCORE_HUD_CLASS = "tutorial-score-hud";
const ZONE_ANCHOR_CLASS = "tutorial-zone-anchor";
const CONTEST_ANCHOR_CLASS = "tutorial-contest-anchor";
const AP_ANCHOR_CLASS = "tutorial-hud-anchor tutorial-ap-anchor";

/** Every id this module creates, plus `#ap-counter` for the unwrap in teardown. */
export const TUTORIAL_HUD_IDS = [
  SCORE_HUD_ID,
  MEMORY_ZONE_ID,
  LOCKED_ROOM_ZONE_ID,
  CONTEST_HUD_ID,
] as const;

/**
 * Remove every tutorial HUD anchor this module owns and unwrap `#ap-counter`,
 * restoring Board's exact non-tutorial `#acts` markup. Idempotent; shared by
 * `TutorialHud.destroy()` and `clearTutorialArtifacts()`.
 */
export function clearTutorialHud(doc: Document = document): void {
  const wrapper = doc.getElementById(AP_COUNTER_ID);
  if (wrapper) {
    const acts = wrapper.parentElement;
    if (acts && acts.id === "acts") {
      while (wrapper.firstChild) acts.insertBefore(wrapper.firstChild, wrapper);
    }
    wrapper.remove();
  }
  for (const id of TUTORIAL_HUD_IDS) doc.getElementById(id)?.remove();
  doc.querySelectorAll(`.${ZONE_ANCHOR_CLASS}, .${CONTEST_ANCHOR_CLASS}`).forEach((node) => {
    node.remove();
  });
}

/** Formats the exact #score-hud text, e.g. "Bright 11 · Dark 0". */
export function scoreHudText(snapshot: Pick<DreamSnapshot, "score"> | null): string {
  const bright = Math.max(0, Math.floor(snapshot?.score.bright ?? 0));
  const dark = Math.max(0, Math.floor(snapshot?.score.dark ?? 0));
  return `Bright ${bright} · Dark ${dark}`;
}

export class TutorialHud {
  private readonly doc: Document;
  private readonly root: HTMLElement;
  private destroyed = false;

  constructor(options: TutorialHudOptions) {
    this.doc = options.document ?? options.root.ownerDocument ?? document;
    this.root = options.root;
  }

  /**
   * Create/update every tutorial HUD artifact for the current board state.
   * Idempotent: safe to call after every Board.sync and on DOM mutations.
   */
  sync(snapshot: DreamSnapshot | null): void {
    if (this.destroyed) return;
    this.ensureScoreHud(snapshot);
    this.ensureZoneAnchor(MEMORY_ZONE_ID, "zMem");
    this.ensureZoneAnchor(LOCKED_ROOM_ZONE_ID, "zRoom");
    this.ensureContestAnchor();
    this.ensureApCounter();
  }

  /** Remove every artifact this class owns and unwrap #acts. */
  destroy(): void {
    this.destroyed = true;
    clearTutorialHud(this.doc);
  }

  // ── #score-hud ────────────────────────────────────────────────────────────

  private ensureScoreHud(snapshot: DreamSnapshot | null): HTMLElement {
    let hud = this.doc.getElementById(SCORE_HUD_ID);
    if (!hud || !hud.classList.contains(SCORE_HUD_CLASS)) {
      hud?.remove();
      hud = this.doc.createElement("div");
      hud.id = SCORE_HUD_ID;
      hud.className = SCORE_HUD_CLASS;
      hud.setAttribute("role", "status");
      hud.setAttribute("aria-live", "polite");
      hud.setAttribute("aria-atomic", "true");
      this.root.appendChild(hud);
    }
    const text = scoreHudText(snapshot);
    if (hud.textContent !== text) hud.textContent = text;
    const bright = String(Math.max(0, Math.floor(snapshot?.score.bright ?? 0)));
    const dark = String(Math.max(0, Math.floor(snapshot?.score.dark ?? 0)));
    if (hud.dataset.bright !== bright) hud.dataset.bright = bright;
    if (hud.dataset.dark !== dark) hud.dataset.dark = dark;
    return hud;
  }

  // ── zone + contest anchors ────────────────────────────────────────────────

  private ensureZoneAnchor(id: string, hostId: string): HTMLElement | null {
    return this.ensureAnchor(id, hostId, ZONE_ANCHOR_CLASS);
  }

  private ensureContestAnchor(): HTMLElement | null {
    return this.ensureAnchor(CONTEST_HUD_ID, "contest-scale-bar", CONTEST_ANCHOR_CLASS);
  }

  private ensureAnchor(id: string, hostId: string, className: string): HTMLElement | null {
    const host = this.doc.getElementById(hostId);
    if (!host) return null;
    let anchor = this.doc.getElementById(id);
    if (!anchor || !anchor.classList.contains(className)) {
      anchor?.remove();
      anchor = this.doc.createElement("span");
      anchor.id = id;
      anchor.className = className;
      anchor.setAttribute("aria-hidden", "true");
    }
    if (anchor.parentElement !== host) host.appendChild(anchor);
    return anchor;
  }

  // ── #ap-counter (wrap #acts after each Board.sync) ────────────────────────

  /**
   * Wrap the current children of #acts in `<span id="ap-counter">`. Board.sync
   * rewrites #acts.innerHTML on every sync, so this is re-established after
   * each sync (and by the overlay's MutationObserver). The wrapper preserves
   * the existing nodes and the pill's geometry; `unwrapApCounter()` restores
   * Board's exact non-tutorial markup.
   */
  private ensureApCounter(): void {
    const acts = this.doc.getElementById("acts");
    if (!acts) return;
    const existing = this.doc.getElementById(AP_COUNTER_ID);
    if (existing && existing.parentElement === acts) return;
    existing?.remove();
    const wrapper = this.doc.createElement("span");
    wrapper.id = AP_COUNTER_ID;
    wrapper.className = AP_ANCHOR_CLASS;
    for (const node of Array.from(acts.childNodes)) wrapper.appendChild(node);
    acts.appendChild(wrapper);
  }
}
