import {
  ALL_BRIGHT_MEMORIES,
  ALL_DARK_MEMORIES,
  BRIGHT_MEMORIES,
  DARK_MEMORIES,
  LUCIDITY_DEPTHS,
  isRankMultisetForCount,
  quickStartRanksForCount,
  rankMultisetForCount,
  resolveMemoryCount,
  type SampledMemories,
} from "../game/expansion";
import { hasStarted, healedCount, loadProgress } from "../game/campaign/progress";
import { PATIENT_IDS } from "../game/campaign/story";
import type { ExpansionConfig, MemoryRanks, RandomSource } from "../game/types";
import { cardArtUrl } from "./card-art";
import { escapeHtml, runCardViewTransition, runViewTransition } from "./dom";
import { ExpansionWizard } from "./expansion-config";
import { RULES_LIST } from "./help";
import { cardSigilMarkup } from "./ornaments";
import { weightTierFor } from "./spec/layers/rituals.layer";

const HELP_HTML = `<details class="box"><summary>How to play</summary>${RULES_LIST}</details>`;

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
function buildRankLimits(multiset: readonly number[]): Map<number, number> {
  const limits = new Map<number, number>();
  for (const rank of multiset) {
    limits.set(rank, (limits.get(rank) ?? 0) + 1);
  }
  return limits;
}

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
  cards: Array<{
    button: HTMLButtonElement;
    valEl: HTMLElement;
    stateEl: HTMLElement;
    statusEl: HTMLElement | null;
  }>;
  doneBtn: HTMLButtonElement;
  undoBtn: HTMLButtonElement;
}

export type ExpansionStartCallback = (
  ranks: MemoryRanks,
  config: ExpansionConfig,
  memoryIndices: { bright: number[]; dark: number[] },
) => void;

/** Set to "1" when a tutorial run completes (spec §6.1/§6.4). */
export const TUTORIAL_COMPLETED_KEY = "ld_tutorial_completed";
/** Persisted base-game MemoryRanks used by the "Same Dreamer" home button. */
export const LAST_RANKS_KEY = "ld_last_memory_ranks";

function readStorageItem(root: HTMLElement | undefined, key: string): string | null {
  const read = (storage: Storage | null | undefined): string | null | undefined => {
    try {
      return storage?.getItem ? storage.getItem(key) : undefined;
    } catch {
      return undefined;
    }
  };
  let viewStorage: Storage | null | undefined;
  try {
    viewStorage = root?.ownerDocument?.defaultView?.localStorage;
  } catch {
    viewStorage = undefined;
  }
  const fromView = read(viewStorage);
  if (fromView !== undefined) return fromView;
  try {
    const fallback = read(typeof localStorage !== "undefined" ? localStorage : undefined);
    return fallback === undefined ? null : fallback;
  } catch {
    return null;
  }
}

function writeStorageItem(root: HTMLElement | undefined, key: string, value: string): void {
  const write = (storage: Storage | null | undefined): boolean => {
    try {
      if (!storage?.setItem) return false;
      storage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  };
  let viewStorage: Storage | null | undefined;
  try {
    viewStorage = root?.ownerDocument?.defaultView?.localStorage;
  } catch {
    viewStorage = undefined;
  }
  if (write(viewStorage)) return;
  try {
    write(typeof localStorage !== "undefined" ? localStorage : undefined);
  } catch {
    // Private mode / disabled storage: persistence is best-effort.
  }
}

function isRankPermutation(values: unknown, length: number): values is number[] {
  if (!Array.isArray(values) || values.length !== length) return false;
  const seen = new Set<number>();
  for (const item of values) {
    if (typeof item !== "number" || !Number.isInteger(item) || item < 1 || item > length) {
      return false;
    }
    if (seen.has(item)) return false;
    seen.add(item);
  }
  return seen.size === length;
}

/** Loads the last completed base-game memory ranking, or null when missing/invalid. */
export function loadLastRanks(root?: HTMLElement): MemoryRanks | null {
  const raw = readStorageItem(root, LAST_RANKS_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const candidate = parsed as { bright?: unknown; dark?: unknown };
    if (
      !isRankPermutation(candidate.bright, BRIGHT_MEMORIES.length) ||
      !isRankPermutation(candidate.dark, DARK_MEMORIES.length)
    ) {
      return null;
    }
    return {
      bright: [...candidate.bright],
      dark: [...candidate.dark],
    };
  } catch {
    return null;
  }
}

/** Persists a valid base-game memory ranking for the "Same Dreamer" button. */
export function saveLastRanks(ranks: MemoryRanks, root?: HTMLElement): void {
  if (
    !isRankPermutation(ranks.bright, BRIGHT_MEMORIES.length) ||
    !isRankPermutation(ranks.dark, DARK_MEMORIES.length)
  ) {
    return;
  }
  writeStorageItem(
    root,
    LAST_RANKS_KEY,
    JSON.stringify({
      bright: [...ranks.bright],
      dark: [...ranks.dark],
    }),
  );
}

/**
 * Reads the tutorial-completion flag from the document's own storage. The
 * try/catch keeps private-mode / disabled-storage browsers working (the badge
 * simply shows, and the Guided Tutorial button stays present either way).
 */
export function isTutorialCompleted(root: HTMLElement): boolean {
  return readStorageItem(root, TUTORIAL_COMPLETED_KEY) === "1";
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
  private expansionMode = false;
  private sampledMemories: SampledMemories | null = null;
  private readonly wizard: ExpansionWizard;

  constructor(
    private readonly root: HTMLElement,
    private readonly onStart: (ranks: MemoryRanks) => void,
    private readonly onClickSound?: () => void,
    private readonly onTutorial?: () => void,
    /** Rank chime hook from the feel pass (integration tip); fifth so onTutorial stays fourth. */
    private readonly onRank?: (rank: number, side: "bright" | "dark") => void,
    private readonly onStartExpansion?: ExpansionStartCallback,
    expansionRng?: RandomSource,
    private readonly onCampaign?: () => void,
    private readonly onOptions?: () => void,
  ) {
    this.wizard = new ExpansionWizard(expansionRng);
  }

  showIntro(options: { revealExpansion?: boolean } = {}): void {
    this.side = "b";
    this.selected.clear();
    this.bright = null;
    this.dark = null;
    this.history = [];
    this.rankRefs = null;
    this.expansionMode = false;
    this.sampledMemories = null;
    this.wizard.close();
    this.clearDragTimer();
    this.resetDrag();
    const revealExpansion = options.revealExpansion === true;
    const showTutorialBadge = !isTutorialCompleted(this.root);
    const savedRanks = loadLastRanks(this.root);
    this.root.innerHTML =
      '<section class="setup setup-intro">' +
      '<button type="button" class="ghost setup-options" data-action="options">Options</button>' +
      '<div class="intro-copy">' +
      `<button type="button" class="title-halo" data-action="sun-secret" aria-label="Lucid Dreaming sun" aria-expanded="${revealExpansion}"><i></i><i></i><i></i><b></b></button>` +
      '<p class="eyebrow">A solo card game of starlight &amp; shadow</p>' +
      `<h1>Lucid Dreaming</h1>` +
      `<p class="lede">A solo card game. Wake with more bright than dark in your memory.</p>` +
      `<p class="mute setup-note">Before you fall asleep, you decide how much each memory weighs. Choose <b>New Dreamer</b> to assign fresh values, or <b>Same Dreamer</b> to reuse the values from your last base dream.</p>` +
      `<div class="row setup-actions setup-actions--modes">` +
      `<button type="button" class="go" data-action="begin">New Dreamer</button>` +
      `<button type="button" class="same-dreamer" data-action="same-dreamer"${
        savedRanks
          ? ' title="Start with the memory values from your last base dream"'
          : ' disabled aria-label="Same Dreamer (unavailable until you rank memories for a base dream)" title="Complete one New Dreamer ranking first to reuse those values"'
      }>Same Dreamer</button>` +
      `<button type="button" class="tut-entry" data-action="tutorial">Guided Tutorial` +
      (showTutorialBadge ? ` <span class="tut-badge">First Time?</span>` : "") +
      `</button>` +
      `</div>` +
      `<div class="row setup-actions setup-actions--campaign">` +
      `<button type="button" class="campaign-entry" data-action="campaign">` +
      `<b>The Banisher</b><small>${escapeHtml(this.campaignSubtitle())}</small>` +
      `</button>` +
      `</div>` +
      `<div class="row setup-actions setup-actions--expansion"${revealExpansion ? "" : " hidden"}>` +
      `<button type="button" class="exp-entry" data-action="expansion">` +
      `<span class="exp-entry__glyph" aria-hidden="true">☾</span>` +
      `<span>Shadows of the Subconscious</span>` +
      `<span class="exp-entry__tag">Expansion</span>` +
      `</button>` +
      `</div>` +
      "</div>" +
      HELP_HTML +
      "</section>";
    const sunButton = this.root.querySelector<HTMLButtonElement>('[data-action="sun-secret"]');
    const expRow = this.root.querySelector<HTMLElement>(".setup-actions--expansion");
    const expButton = this.root.querySelector<HTMLButtonElement>('[data-action="expansion"]');
    this.root.querySelector<HTMLButtonElement>('[data-action="begin"]')?.addEventListener("click", () => {
      this.onClickSound?.();
      this.startStandardFlow();
    });
    this.root
      .querySelector<HTMLButtonElement>('[data-action="same-dreamer"]')
      ?.addEventListener("click", () => {
        const lastRanks = loadLastRanks(this.root);
        if (!lastRanks) return;
        this.onClickSound?.();
        this.onStart(lastRanks);
      });
    this.root
      .querySelector<HTMLButtonElement>('[data-action="tutorial"]')
      ?.addEventListener("click", () => {
        this.onClickSound?.();
        this.onTutorial?.();
      });
    this.root
      .querySelector<HTMLButtonElement>('[data-action="campaign"]')
      ?.addEventListener("click", () => {
        this.onClickSound?.();
        this.onCampaign?.();
      });
    this.root.querySelector('[data-action="options"]')?.addEventListener("click", () => {
      this.onClickSound?.();
      this.onOptions?.();
    });
    sunButton?.addEventListener("click", () => {
      if (!expRow) return;
      const reveal = expRow.hidden;
      expRow.hidden = !reveal;
      sunButton.setAttribute("aria-expanded", String(reveal));
      this.onClickSound?.();
    });
    expButton?.addEventListener("click", () => {
      this.onClickSound?.();
      this.openExpansionWizard();
    });
  }

  /** Full-screen five-step expansion start wizard, launched from the intro's expansion entry. */
  openExpansionWizard(): void {
    if (this.wizard.isOpen) return;
    this.wizard.open(this.root, {
      onBegin: (_config, sampled) => {
        this.wizard.close();
        this.expansionMode = true;
        this.sampledMemories = sampled;
        this.selected.clear();
        this.bright = null;
        this.dark = null;
        this.history = [];
        this.rank("b");
      },
      onClose: () => {
        this.wizard.close();
        this.showIntro({ revealExpansion: true });
        this.root.querySelector<HTMLButtonElement>('[data-action="expansion"]')?.focus();
      },
      onClickSound: () => this.onClickSound?.(),
    });
  }

  /** What the campaign's button promises: a new story, or the one that was begun. */
  private campaignSubtitle(): string {
    const progress = loadProgress({
      getItem: (key) => readStorageItem(this.root, key),
      setItem: () => {},
    });
    if (!hasStarted(progress)) return "A story in a town that cannot sleep";
    const healed = healedCount(progress);
    return healed === PATIENT_IDS.length
      ? "The town sleeps. Walk it again"
      : `Continue the night: ${healed} of ${PATIENT_IDS.length} at peace`;
  }

  /**
   * Start the standard (non-tutorial) bright-memory ranking flow directly.
   * Public so the tutorial's Waking Score CTA ("Start Your First Real Dream",
   * ticket 04) can reuse the exact same entry point as the Start Dream button.
   * The caller owns the click sound (the Start Dream button plays its own).
   */
  startStandardFlow(): void {
    this.expansionMode = false;
    this.sampledMemories = null;
    this.wizard.close();
    this.selected.clear();
    this.bright = null;
    this.dark = null;
    this.history = [];
    this.rank("b");
  }

  private activeMemoryEntries(): Array<{ memory: string; memoryIndex: number; isExp: boolean }> {
    if (this.expansionMode && this.sampledMemories) {
      const source = this.side === "b" ? ALL_BRIGHT_MEMORIES : ALL_DARK_MEMORIES;
      const indices =
        this.side === "b" ? this.sampledMemories.brightIndices : this.sampledMemories.darkIndices;
      return indices.map((memoryIndex) => ({
        memory: source[memoryIndex] ?? "",
        memoryIndex,
        isExp: memoryIndex >= 10,
      }));
    }
    const base = this.side === "b" ? BRIGHT_MEMORIES : DARK_MEMORIES;
    return base.map((memory, memoryIndex) => ({ memory, memoryIndex, isExp: false }));
  }

  private isUncutRanking(): boolean {
    const cfg = this.wizard.config;
    return this.expansionMode && resolveMemoryCount(cfg) > 10;
  }

  private activeMemoryCount(): 10 | 15 | 20 {
    return this.expansionMode ? resolveMemoryCount(this.wizard.config) : 10;
  }

  private depthRankBadgeKind(rank: number | undefined): "fragile" | "repressed" | null {
    if (!this.expansionMode || this.wizard.config.depth < 1) return null;
    if (rank === undefined || rank < 8) return null;
    return this.side === "b" ? "fragile" : "repressed";
  }

  private syncRankStatusBadge(
    statusEl: HTMLElement | null,
    rank: number | undefined,
  ): void {
    if (!statusEl) return;
    const badge = this.depthRankBadgeKind(rank);
    if (!badge) {
      statusEl.hidden = true;
      statusEl.className = "status-badge";
      statusEl.textContent = "";
      return;
    }
    statusEl.hidden = false;
    statusEl.className = `status-badge status-badge--${badge}`;
    statusEl.textContent = badge === "fragile" ? "Fragile" : "Repressed";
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
    const entries = this.activeMemoryEntries();
    const total = entries.length;
    const uncut = this.isUncutRanking();
    const maxWeight = uncut ? 10 : total;
    const selectedCount = this.selected.size;
    const canUndo = this.history.length > 0;
    const refs = this.rankRefs;
    if (
      refs &&
      refs.side === this.side &&
      refs.section.isConnected &&
      this.root.contains(refs.section) &&
      refs.cards.length === total
    ) {
      for (let index = 0; index < total; index += 1) {
        const { memory } = entries[index]!;
        const { button, valEl, stateEl, statusEl } = refs.cards[index]!;
        const rank = this.selected.get(index);
        const tier = weightTierFor(rank);
        const badge = this.depthRankBadgeKind(rank);
        const state = rank === undefined ? "Tap to rank" : `Weight ${rank} of ${maxWeight}`;
        if (rank === undefined) button.removeAttribute("data-weight");
        else button.dataset.weight = String(rank);
        if (tier) {
          button.dataset.weightTier = tier;
          valEl.dataset.weightTier = tier;
        } else {
          delete button.dataset.weightTier;
          delete valEl.dataset.weightTier;
        }
        if (badge) button.dataset.expStatus = badge;
        else delete button.dataset.expStatus;
        this.syncRankStatusBadge(statusEl, rank);
        const badgeNote = badge ? ` ${badge === "fragile" ? "Fragile" : "Repressed"}.` : "";
        button.setAttribute("aria-label", `${memory}. ${state}.${badgeNote}`);
        valEl.textContent = rank === undefined ? "·" : String(rank);
        stateEl.textContent = state;
      }
      refs.doneBtn.disabled = selectedCount < total;
      refs.undoBtn.disabled = !canUndo;
      this.focusAfterDraw(focus);
      return;
    }

    const motif = cardSigilMarkup(this.side === "b" ? "sun" : "crescent");
    const cfg = this.wizard.config;
    const depthMeta = this.expansionMode ? LUCIDITY_DEPTHS[cfg.depth] : null;
    const poolLabel = cfg.poolMode === "deep-rem" ? "Deep REM Marathon" : "Dream-Weave Draft";
    const depthBanner = depthMeta
      ? `<div class="rk-depth-banner"><span>${escapeHtml(poolLabel)}</span><span>·</span><span>Depth ${escapeHtml(depthMeta.numeral)}: ${escapeHtml(depthMeta.name)}</span>${
          cfg.depth >= 1
            ? `<span>·</span><span>Weights 8–10 become ${this.side === "b" ? "Fragile" : "Repressed"}</span>`
            : ""
        }</div>`
      : "";
    const memCount = this.activeMemoryCount();
    const multiset = rankMultisetForCount(memCount);
    const rankNote = uncut
      ? memCount === 20
        ? `Tap them in order, from the one that weighs <b>least</b> (1) to the one that weighs <b>most</b> (10). 20+20 Uncut Memories use two 1–10 rank sets (${multiset.join(", ")}; sum 110 per side); each tap takes the next rank. Tap a numbered card to give its rank back. Drag a numbered card onto another to swap their weights, or onto an unnumbered card to move its weight.`
        : 'Tap them in order, from the one that weighs <b>least</b> (1) to the one that weighs <b>most</b> (10). 15+15 Extended memories use the 15-slot rank set 1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10; each tap takes the next rank. Tap a numbered card to give its rank back. Drag a numbered card onto another to swap their weights, or onto an unnumbered card to move its weight.'
      : `Tap them in order, from the one that weighs <b>least</b> (1) to the one that weighs <b>most</b> (${maxWeight}). Tap a numbered card to take its number back. Drag a numbered card onto another to swap their weights, or onto an unnumbered card to move its weight.`;

    this.root.innerHTML =
      `<section class="setup setup-rank setup-rank--${this.side}">` +
      '<header class="rank-head">' +
      `<p class="eyebrow">Before you sleep · ${this.side === "b" ? "bright memories" : "dark memories"}${this.expansionMode ? " · expansion" : ""}</p>` +
      `<h2>${this.side === "b" ? "Your bright memories" : "Your dark memories"}</h2>` +
      `<p class="rank-note">${rankNote}</p>` +
      depthBanner +
      "</header>" +
      `<div class="grid">${entries
        .map(({ memory, memoryIndex, isExp }, index) => {
          const artMarkup = rankArtMarkupFor(
            cardArtUrl(`${this.side === "b" ? "bmem" : "dmem"}:${memoryIndex}`),
          );
          const rank = this.selected.get(index);
          const tier = weightTierFor(rank);
          const tierAttr = tier ? ` data-weight-tier="${tier}"` : "";
          const badge = this.depthRankBadgeKind(rank);
          const badgeAttr = badge ? ` data-exp-status="${badge}"` : "";
          const badgeNote = badge ? ` ${badge === "fragile" ? "Fragile" : "Repressed"}.` : "";
          const state = rank === undefined ? "Tap to rank" : `Weight ${rank} of ${maxWeight}`;
          const rankAttr = rank === undefined ? "" : ` data-weight="${rank}"`;
          const quickStartRanks = quickStartRanksForCount(memCount);
          const defaultRank = uncut
            ? quickStartRanks[index]
            : undefined;
          const defaultAttr =
            defaultRank !== undefined ? ` data-default-rank="${defaultRank}"` : "";
          const statusSlot = this.expansionMode
            ? `<div class="rk-badges">${
                isExp ? '<span class="rk-exp-badge" title="Expansion memory">EXP</span>' : ""
              }<span class="status-badge${badge ? ` status-badge--${badge}` : ""}" data-rank-status${badge ? "" : " hidden"}>${
                badge === "fragile" ? "Fragile" : badge === "repressed" ? "Repressed" : ""
              }</span></div>`
            : "";
          const defaultBadge =
            defaultRank !== undefined
              ? `<span class="rk-default" title="Quick-Start default rank">${defaultRank}</span>`
              : "";
          return (
            `<button type="button" class="rk ${this.side}${isExp ? " is-exp" : ""}" data-rank-index="${index}" data-memory-index="${memoryIndex}"${rankAttr}${tierAttr}${badgeAttr}${defaultAttr} style="view-transition-name: rk-${this.side}-${index}; view-transition-class: dream-rk;" aria-label="${escapeHtml(memory)}. ${state}.${badgeNote}">` +
            artMarkup +
            '<span class="rk-shade" aria-hidden="true"></span>' +
            `<span class="rk-sigil" aria-hidden="true">${motif}</span>` +
            `<span class="v"${tierAttr}>${rank ?? "·"}</span>` +
            statusSlot +
            `<span class="rk-body"><span class="rk-nm">${escapeHtml(memory)}</span><span class="rk-state">${state}</span></span>` +
            defaultBadge +
            "</button>"
          );
        })
        .join("")}</div>` +
      `<div class="row setup-actions"><button type="button" class="go" data-action="done" ${selectedCount < total ? "disabled" : ""}>` +
      `${this.side === "b" ? "Next: dark memories" : "Fall asleep"}</button>` +
      `<button type="button" class="ghost" data-action="undo" aria-label="Undo last ranking action" ${canUndo ? "" : "disabled"}>Undo</button>` +
      `<button type="button" class="ghost" data-action="clear">Clear weights</button>` +
      (uncut
        ? '<button type="button" class="ghost" data-action="quick-start">Quick-start ranks</button>'
        : "") +
      "</div>" +
      "</section>";

    const cards: RankDomRefs["cards"] = [];
    this.root.querySelectorAll<HTMLButtonElement>("[data-rank-index]").forEach((button) => {
      const index = Number(button.dataset.rankIndex);
      const valEl = button.querySelector<HTMLElement>(".v");
      const stateEl = button.querySelector<HTMLElement>(".rk-state");
      const statusEl = button.querySelector<HTMLElement>("[data-rank-status]");
      if (valEl && stateEl) cards.push({ button, valEl, stateEl, statusEl });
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
    this.root
      .querySelector<HTMLButtonElement>('[data-action="quick-start"]')
      ?.addEventListener("click", () => {
        this.applyQuickStartRanks();
      });
    const section = this.root.querySelector<HTMLElement>(`.setup-rank--${this.side}`);
    this.rankRefs =
      section && doneBtn && undoBtn && cards.length === entries.length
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
    if (this.selected.has(index)) {
      this.pushHistory();
      this.selected.delete(index);
    } else {
      let value: number;
      if (this.isUncutRanking()) {
        const multiset = rankMultisetForCount(this.activeMemoryCount());
        const limits = buildRankLimits(multiset);
        const used = new Map<number, number>();
        for (const assigned of this.selected.values()) {
          used.set(assigned, (used.get(assigned) ?? 0) + 1);
        }
        const next = multiset.find(
          (rank) => (used.get(rank) ?? 0) < (limits.get(rank) ?? 0),
        );
        if (next === undefined) return;
        value = next;
      } else {
        const used = new Set(this.selected.values());
        let candidate = 1;
        while (used.has(candidate)) candidate += 1;
        value = candidate;
      }
      this.pushHistory();
      this.selected.set(index, value);
      this.onRank?.(value, this.side === "b" ? "bright" : "dark");
    }
    this.transitionDraw({ index });
  }

  /** Fill every memory with its printed/Quick-Start default rank (Uncut only). */
  private applyQuickStartRanks(): void {
    const entries = this.activeMemoryEntries();
    const quickStartRanks = quickStartRanksForCount(this.activeMemoryCount());
    this.pushHistory();
    this.selected = new Map(
      entries.map((_, index) => {
        const rank = quickStartRanks[index] ?? 1;
        return [index, rank] as const;
      }),
    );
    this.onClickSound?.();
    this.transitionDraw();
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
      // Swapping two numbered cards keeps the assigned rank set intact.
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
    this.wizard.reset();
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
    const entries = this.activeMemoryEntries();
    if (this.selected.size < entries.length) return;
    const values = entries.map((_, index) => this.selected.get(index));
    if (values.some((value) => value === undefined)) return;
    const complete = values as number[];
    const validRanks = this.isUncutRanking()
      ? isRankMultisetForCount(complete, this.activeMemoryCount())
      : isRankPermutation(complete, entries.length);
    if (!validRanks) return;
    if (this.side === "b") {
      this.bright = complete;
      this.rank("d");
    } else {
      this.dark = complete;
      if (!this.bright) return;
      if (this.expansionMode && this.sampledMemories && this.onStartExpansion) {
        this.onStartExpansion(
          { bright: this.bright, dark: this.dark },
          this.wizard.config,
          {
            bright: [...this.sampledMemories.brightIndices],
            dark: [...this.sampledMemories.darkIndices],
          },
        );
      } else {
        const ranks: MemoryRanks = { bright: [...this.bright], dark: [...this.dark] };
        saveLastRanks(ranks, this.root);
        this.onStart(ranks);
      }
    }
  }
}
