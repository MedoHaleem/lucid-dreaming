import { BRIGHT_MEMORIES, DARK_MEMORIES } from "../game/memories";
import type { MemoryRanks } from "../game/types";
import { cardArtUrl } from "./card-art";
import { escapeHtml, runCardViewTransition, runViewTransition } from "./dom";
import { cardSigilMarkup } from "./ornaments";
import { weightTierFor } from "./spec/layers/rituals.layer";

const HELP_HTML = `<details class="box"><summary>How to play</summary><ul>
<li>Each round a location fills with visions. Use up to 3 abilities, then end your turn.</li>
<li>A used ability turns sideways and rests for the next round.</li>
<li>Then dark cards act (highest first), each enemy still here pushes one ally back into the visions, and the rest goes to your memory.</li>
<li>A location lasts 2 rounds at most. Once the visions run out, that scene is the last.</li>
<li>YOUR WORST FEAR ends the dream if it reaches your memory. Get rid of it by your own hand to earn an upgrade.</li>
<li>On waking, +5 goes to the side with more in each of three contests: allies or enemies, bright or dark memories, bright or dark places.</li>
<li>You win if bright beats dark. A tie means you wake unsure.</li></ul></details>`;

/** A frozen copy of the rank map, pushed before every ranking mutation. */
type RankSnapshot = ReadonlyArray<readonly [number, number]>;

/** Where keyboard focus should land after a re-render. */
interface RankFocus {
  index?: number;
  action?: "undo" | "clear" | "done";
}

interface DragState {
  pointerId: number;
  sourceIndex: number;
  startX: number;
  startY: number;
  dragging: boolean;
  sourceEl: HTMLButtonElement;
  targetEl: HTMLButtonElement | null;
}

/** Pointer travel (px) before a press on a numbered card becomes a drag. */
const DRAG_THRESHOLD_PX = 8;
const HISTORY_LIMIT = 50;

const rankArtMarkupCache = new Map<string, string>();

function rankArtMarkupFor(artUrl: string | null): string {
  if (!artUrl) return "";
  let cached = rankArtMarkupCache.get(artUrl);
  if (cached === undefined) {
    cached = `<img class="rk-art" src="${escapeHtml(artUrl)}" alt="" draggable="false">`;
    rankArtMarkupCache.set(artUrl, cached);
  }
  return cached;
}

interface RankDomRefs {
  side: "b" | "d";
  section: HTMLElement;
  cards: Array<{ button: HTMLButtonElement; valEl: HTMLElement; stateEl: HTMLElement }>;
  doneBtn: HTMLButtonElement;
  undoBtn: HTMLButtonElement;
}

/** Set to "1" when a tutorial run completes (spec §6.1/§6.4). */
export const TUTORIAL_COMPLETED_KEY = "ld_tutorial_completed";

/**
 * Reads the tutorial-completion flag from the document's own storage. The
 * try/catch keeps private-mode / disabled-storage browsers working (the badge
 * simply shows, and the Guided Tutorial button stays present either way).
 */
export function isTutorialCompleted(root: HTMLElement): boolean {
  const read = (storage: Storage | null | undefined): boolean | null => {
    try {
      return storage?.getItem ? storage.getItem(TUTORIAL_COMPLETED_KEY) === "1" : null;
    } catch {
      return null;
    }
  };
  let viewStorage: Storage | null | undefined;
  try {
    viewStorage = root.ownerDocument?.defaultView?.localStorage;
  } catch {
    viewStorage = undefined;
  }
  const fromView = read(viewStorage);
  if (fromView !== null) return fromView;
  try {
    return read(typeof localStorage !== "undefined" ? localStorage : undefined) === true;
  } catch {
    return false;
  }
}

export class SetupScreen {
  private side: "b" | "d" = "b";
  private selected = new Map<number, number>();
  private bright: number[] | null = null;
  private dark: number[] | null = null;
  /** Snapshots of `selected`, newest last. Undo pops one action at a time. */
  private history: RankSnapshot[] = [];
  private drag: DragState | null = null;
  /** Set after a drag so the browser's trailing click cannot rank a card. */
  private suppressClick = false;
  private dragEndTimer: number | null = null;
  private rankRefs: RankDomRefs | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly onStart: (ranks: MemoryRanks) => void,
    private readonly onClickSound?: () => void,
    private readonly onTutorial?: () => void,
    /** Rank chime hook from the feel pass (integration tip); fifth so onTutorial stays fourth. */
    private readonly onRank?: (rank: number, side: "bright" | "dark") => void,
  ) {}

  showIntro(): void {
    this.side = "b";
    this.selected.clear();
    this.bright = null;
    this.dark = null;
    this.history = [];
    this.rankRefs = null;
    this.clearDragTimer();
    this.resetDrag();
    const showTutorialBadge = !isTutorialCompleted(this.root);
    this.root.innerHTML =
      '<section class="setup setup-intro">' +
      '<div class="intro-copy">' +
      '<div class="title-halo" aria-hidden="true"><i></i><i></i><i></i><b></b></div>' +
      '<p class="eyebrow">A solo card game of starlight &amp; shadow</p>' +
      `<h1>Lucid Dreaming</h1>` +
      `<p class="lede">A solo card game. Wake with more bright than dark in your memory.</p>` +
      `<p class="mute setup-note">Before you fall asleep, you decide how much each memory weighs. Think about which ones matter most to you.</p>` +
      `<div class="row setup-actions setup-actions--modes">` +
      `<button type="button" class="go" data-action="begin">Start Dream</button>` +
      `<button type="button" class="tut-entry" data-action="tutorial">Guided Tutorial` +
      (showTutorialBadge ? ` <span class="tut-badge">First Time?</span>` : "") +
      `</button>` +
      `</div>` +
      "</div>" +
      HELP_HTML +
      "</section>";
    this.root.querySelector<HTMLButtonElement>('[data-action="begin"]')?.addEventListener("click", () => {
      this.onClickSound?.();
      this.startStandardFlow();
    });
    this.root
      .querySelector<HTMLButtonElement>('[data-action="tutorial"]')
      ?.addEventListener("click", () => {
        this.onClickSound?.();
        this.onTutorial?.();
      });
  }

  /**
   * Start the standard (non-tutorial) bright-memory ranking flow directly.
   * Public so the tutorial's Waking Score CTA ("Start Your First Real Dream",
   * ticket 04) can reuse the exact same entry point as the Start Dream button.
   * The caller owns the click sound (the Start Dream button plays its own).
   */
  startStandardFlow(): void {
    this.selected.clear();
    this.bright = null;
    this.dark = null;
    this.history = [];
    this.rank("b");
  }

  private rank(side: "b" | "d"): void {
    this.side = side;
    this.selected.clear();
    this.history = [];
    this.rankRefs = null;
    this.clearDragTimer();
    this.resetDrag();
    // Intro → bright ranking and bright → dark ranking share the same gentle
    // crossfade as the board hand-off (a direct redraw in older engines).
    runViewTransition(() => {
      this.drawRank({ index: 0 });
      window.scrollTo(0, 0);
    });
  }

  private drawRank(focus?: RankFocus): void {
    this.resetDrag();
    const list = this.side === "b" ? BRIGHT_MEMORIES : DARK_MEMORIES;
    const selectedCount = this.selected.size;
    const canUndo = this.history.length > 0;
    const refs = this.rankRefs;
    if (
      refs &&
      refs.side === this.side &&
      refs.section.isConnected &&
      this.root.contains(refs.section) &&
      refs.cards.length === list.length
    ) {
      for (let index = 0; index < list.length; index += 1) {
        const memory = list[index]!;
        const { button, valEl, stateEl } = refs.cards[index]!;
        const rank = this.selected.get(index);
        const tier = weightTierFor(rank);
        const state = rank === undefined ? "Tap to rank" : `Weight ${rank} of 10`;
        if (rank === undefined) button.removeAttribute("data-weight");
        else button.dataset.weight = String(rank);
        if (tier) {
          button.dataset.weightTier = tier;
          valEl.dataset.weightTier = tier;
        } else {
          delete button.dataset.weightTier;
          delete valEl.dataset.weightTier;
        }
        button.setAttribute("aria-label", `${memory}. ${state}.`);
        valEl.textContent = rank === undefined ? "·" : String(rank);
        stateEl.textContent = state;
      }
      refs.doneBtn.disabled = selectedCount < 10;
      refs.undoBtn.disabled = !canUndo;
      this.focusAfterDraw(focus);
      return;
    }

    const motif = cardSigilMarkup(this.side === "b" ? "sun" : "crescent");
    this.root.innerHTML =
      `<section class="setup setup-rank setup-rank--${this.side}">` +
      '<header class="rank-head">' +
      `<p class="eyebrow">Before you sleep · ${this.side === "b" ? "bright memories" : "dark memories"}</p>` +
      `<h2>${this.side === "b" ? "Your bright memories" : "Your dark memories"}</h2>` +
      `<p class="rank-note">Tap them in order, from the one that weighs <b>least</b> (1) to the one that weighs <b>most</b> (10). Tap a numbered card to take its number back. Drag a numbered card onto another to swap their weights, or onto an unnumbered card to move its weight.</p>` +
      "</header>" +
      `<div class="grid">${list
        .map((memory, index) => {
          const artMarkup = rankArtMarkupFor(cardArtUrl(`${this.side === "b" ? "bmem" : "dmem"}:${index}`));
          const rank = this.selected.get(index);
          const tier = weightTierFor(rank);
          const tierAttr = tier ? ` data-weight-tier="${tier}"` : "";
          const state = rank === undefined ? "Tap to rank" : `Weight ${rank} of 10`;
          const rankAttr = rank === undefined ? "" : ` data-weight="${rank}"`;
          return (
            `<button type="button" class="rk ${this.side}" data-rank-index="${index}"${rankAttr}${tierAttr} style="view-transition-name: rk-${this.side}-${index}; view-transition-class: dream-rk;" aria-label="${escapeHtml(memory)}. ${state}.">` +
            artMarkup +
            '<span class="rk-shade" aria-hidden="true"></span>' +
            `<span class="rk-sigil" aria-hidden="true">${motif}</span>` +
            `<span class="v"${tierAttr}>${rank ?? "·"}</span>` +
            `<span class="rk-body"><span class="rk-nm">${escapeHtml(memory)}</span><span class="rk-state">${state}</span></span>` +
            "</button>"
          );
        })
        .join("")}</div>` +
      `<div class="row setup-actions"><button type="button" class="go" data-action="done" ${selectedCount < 10 ? "disabled" : ""}>` +
      `${this.side === "b" ? "Next: dark memories" : "Fall asleep"}</button>` +
      `<button type="button" class="ghost" data-action="undo" aria-label="Undo last ranking action" ${canUndo ? "" : "disabled"}>Undo</button>` +
      `<button type="button" class="ghost" data-action="clear">Clear weights</button></div>` +
      "</section>";

    const cards: RankDomRefs["cards"] = [];
    this.root.querySelectorAll<HTMLButtonElement>("[data-rank-index]").forEach((button) => {
      const index = Number(button.dataset.rankIndex);
      const valEl = button.querySelector<HTMLElement>(".v");
      const stateEl = button.querySelector<HTMLElement>(".rk-state");
      if (valEl && stateEl) cards.push({ button, valEl, stateEl });
      button.addEventListener("click", () => {
        // A drag ends in a click; it must never also rank or unrank the card.
        if (this.suppressClick) return;
        this.onClickSound?.();
        this.tapRank(index);
      });
      button.addEventListener("pointerdown", (event) => this.onCardPointerDown(event, index, button));
    });
    const doneBtn = this.root.querySelector<HTMLButtonElement>('[data-action="done"]');
    doneBtn?.addEventListener("click", () => {
      this.onClickSound?.();
      this.doneRank();
    });
    const undoBtn = this.root.querySelector<HTMLButtonElement>('[data-action="undo"]');
    undoBtn?.addEventListener("click", () => {
      this.onClickSound?.();
      this.undoRank();
    });
    this.root.querySelector<HTMLButtonElement>('[data-action="clear"]')?.addEventListener("click", () => {
      this.onClickSound?.();
      this.clearRanks();
    });
    const section = this.root.querySelector<HTMLElement>(`.setup-rank--${this.side}`);
    this.rankRefs =
      section && doneBtn && undoBtn && cards.length === list.length
        ? { side: this.side, section, cards, doneBtn, undoBtn }
        : null;
    this.focusAfterDraw(focus);
  }

  /** Move keyboard focus to the freshly rendered counterpart of the control used. */
  private focusAfterDraw(focus?: RankFocus): void {
    if (!focus) return;
    let target: HTMLButtonElement | null = null;
    if (focus.index !== undefined) {
      target = this.root.querySelector<HTMLButtonElement>(`[data-rank-index="${focus.index}"]`);
    } else if (focus.action === "undo") {
      target =
        this.root.querySelector<HTMLButtonElement>('[data-action="undo"]:not(:disabled)') ??
        this.root.querySelector<HTMLButtonElement>('[data-action="clear"]');
    } else if (focus.action === "clear") {
      target = this.root.querySelector<HTMLButtonElement>('[data-action="clear"]');
    } else if (focus.action === "done") {
      target = this.root.querySelector<HTMLButtonElement>('[data-action="done"]');
    }
    target?.focus();
  }

  private pushHistory(): void {
    this.history.push(Array.from(this.selected.entries()));
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
  }

  private tapRank(index: number): void {
    this.pushHistory();
    if (this.selected.has(index)) {
      this.selected.delete(index);
    } else {
      const used = new Set(this.selected.values());
      let value = 1;
      while (used.has(value)) value += 1;
      this.selected.set(index, value);
      this.onRank?.(value, this.side === "b" ? "bright" : "dark");
    }
    this.transitionDraw({ index });
  }

  private undoRank(): void {
    const previous = this.history.pop();
    if (!previous) return;
    this.selected = new Map(previous.map(([index, weight]) => [index, weight] as const));
    this.transitionDraw({ action: "undo" });
  }

  private clearRanks(): void {
    if (this.selected.size > 0) {
      this.pushHistory();
      this.selected.clear();
    }
    this.transitionDraw({ action: "clear" });
  }

  // ── Pointer drag-to-swap ────────────────────────────────────────────────────

  private onCardPointerDown(
    event: PointerEvent,
    index: number,
    button: HTMLButtonElement,
  ): void {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // A second finger during a multi-touch gesture must not start a drag.
    // (Synthetic events in tests leave pointerType empty and isPrimary false.)
    if (event.pointerType === "touch" && event.isPrimary === false) return;
    // Only a numbered card carries a weight to swap or move.
    if (!this.selected.has(index)) return;
    this.resetDrag();
    this.drag = {
      pointerId: event.pointerId ?? 0,
      sourceIndex: index,
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
      sourceEl: button,
      targetEl: null,
    };
    window.addEventListener("pointermove", this.onDragMove, { passive: false });
    window.addEventListener("pointerup", this.onDragEnd);
    window.addEventListener("pointercancel", this.onDragEnd);
  }

  private readonly onDragMove = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.dragging) {
      const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (distance < DRAG_THRESHOLD_PX) return;
      drag.dragging = true;
      drag.sourceEl.classList.add("rk--dragging");
      drag.sourceEl.setAttribute("data-dragging", "true");
      this.root.classList.add("setup-rank--dragging");
    }
    if (event.cancelable) event.preventDefault();
    const drop = this.dropTargetFor(event, drag.sourceEl);
    if (drop !== drag.targetEl) {
      drag.targetEl?.classList.remove("rk--drop-target");
      drop?.classList.add("rk--drop-target");
      drag.targetEl = drop;
    }
  };

  private readonly onDragEnd = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const didDrag = drag.dragging;
    const sourceIndex = drag.sourceIndex;
    const drop =
      event.type === "pointercancel" ? null : this.dropTargetFor(event, drag.sourceEl);
    this.resetDrag();
    if (!didDrag) return;
    // Suppress only the click synthesised for this pointer sequence, never a
    // later deliberate tap. A task-boundary timer runs after that click.
    this.suppressClick = true;
    this.clearDragTimer(false);
    this.dragEndTimer = window.setTimeout(() => {
      this.dragEndTimer = null;
      this.suppressClick = false;
    }, 0);
    if (!drop) return;
    const targetIndex = Number(drop.dataset.rankIndex);
    if (!Number.isInteger(targetIndex) || targetIndex === sourceIndex) return;
    this.moveRank(sourceIndex, targetIndex);
  };

  private rankElementFrom(target: EventTarget | null): HTMLButtonElement | null {
    if (!(target instanceof Element)) return null;
    const element = target.closest<HTMLButtonElement>(".rk");
    return element && this.root.contains(element) ? element : null;
  }

  /**
   * Resolve the `.rk` under the pointer. Mouse pointerup targets the element
   * under the cursor; touch pointers are implicitly captured by the source, so
   * fall back to hit-testing the final client coordinates.
   */
  private dropTargetFor(event: PointerEvent, sourceEl: HTMLButtonElement): HTMLButtonElement | null {
    const direct = this.rankElementFrom(event.target);
    if (direct && direct !== sourceEl) return direct;
    if (typeof document.elementFromPoint === "function") {
      try {
        const hit = document.elementFromPoint(event.clientX, event.clientY);
        const ranked = this.rankElementFrom(hit);
        if (ranked && ranked !== sourceEl) return ranked;
      } catch {
        // No layout (happy-dom / detached document): fall through to no target.
      }
    }
    return null;
  }

  private moveRank(sourceIndex: number, targetIndex: number): void {
    const sourceWeight = this.selected.get(sourceIndex);
    if (sourceWeight === undefined || targetIndex === sourceIndex) return;
    const targetWeight = this.selected.get(targetIndex);
    this.pushHistory();
    if (targetWeight === undefined) {
      // Moving onto an unnumbered card carries the weight across, leaving the
      // source unnumbered. The set of assigned weights is unchanged.
      this.selected.delete(sourceIndex);
      this.selected.set(targetIndex, sourceWeight);
    } else {
      // Swapping two numbered cards keeps every weight 1..10 intact.
      this.selected.set(sourceIndex, targetWeight);
      this.selected.set(targetIndex, sourceWeight);
    }
    this.onClickSound?.();
    const landed = this.selected.get(targetIndex);
    if (landed !== undefined) this.onRank?.(landed, this.side === "b" ? "bright" : "dark");
    this.transitionDraw({ index: targetIndex });
  }

  /** Ranking edits animate named `.rk` cards instead of cross-fading the page. */
  private transitionDraw(focus?: RankFocus): void {
    void runCardViewTransition(() => this.drawRank(focus));
  }

  private detachDragListeners(): void {
    window.removeEventListener("pointermove", this.onDragMove);
    window.removeEventListener("pointerup", this.onDragEnd);
    window.removeEventListener("pointercancel", this.onDragEnd);
  }

  private clearDragTimer(resetSuppress = true): void {
    if (this.dragEndTimer !== null) {
      clearTimeout(this.dragEndTimer);
      this.dragEndTimer = null;
    }
    if (resetSuppress) this.suppressClick = false;
  }

  dispose(): void {
    this.clearDragTimer();
    this.resetDrag();
    this.rankRefs = null;
  }

  private resetDrag(): void {
    this.detachDragListeners();
    const drag = this.drag;
    this.drag = null;
    if (drag) {
      drag.sourceEl.classList.remove("rk--dragging");
      drag.sourceEl.removeAttribute("data-dragging");
      drag.targetEl?.classList.remove("rk--drop-target");
    }
    this.root.classList.remove("setup-rank--dragging");
  }

  private doneRank(): void {
    if (this.selected.size < 10) return;
    const list = this.side === "b" ? BRIGHT_MEMORIES : DARK_MEMORIES;
    const values = list.map((_, index) => this.selected.get(index));
    if (values.some((value) => value === undefined)) return;
    const complete = values as number[];
    if (this.side === "b") {
      this.bright = complete;
      this.rank("d");
    } else {
      this.dark = complete;
      if (this.bright) this.onStart({ bright: this.bright, dark: this.dark });
    }
  }
}
