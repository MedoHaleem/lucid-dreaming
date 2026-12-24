import {
  simulateMemoryDelta,
  targetingModeFromSelection,
  type ContestId,
  type MemoryDeltaContest,
  type MemoryDeltaPreview,
} from "../../../game/preview";
import { countOf } from "../../../game/scoring";
import type { CardView, DreamSnapshot } from "../../../game/types";
import { prefersReducedMotion } from "../../dom";
import { triggerImpactFx } from "../../effects";
import { setReelText } from "../../reel";
import type { SpecLayer, SpecLayerContext } from "../types";

/**
 * Live +5 contest scale and target delta preview (spec §2.4).
 *
 * A compact top-HUD bar mirrors the three memory contests from
 * `snapshot.score.contests`; hovering, focusing or tapping a pill opens a
 * breakdown built from `snapshot.zones.memory` and the score totals. Tapping a
 * pill (or the bar) toggles the breakdown; an outside tap or Escape closes it.
 * While an ability is
 * choosing a board target, hovering a scene candidate asks the pure
 * `simulateMemoryDelta` selector what the memory would score afterwards and
 * paints the affected contest pill amber (bonus loss) or mint (bonus gain).
 *
 * The bar also carries a central sun-vs-crescent balance rail: the needle is
 * placed from `score.bright - score.dark` normalised by the score total, so a
 * +5 contest lead flip smoothly swings it with the shared scale spring. Lead
 * flips between Bright and Dark get a medium impact and a transient
 * `.is-lead-flip` highlight on the affected pill. The touch wrapper
 * (`#contest-scale-hit`) adds a 44px target without moving the bar visually.
 *
 * Nothing here mutates the snapshot: the preview is derived on demand.
 */

/** ms the transient `.is-lead-flip` highlight stays on a pill. */
export const CONTEST_LEAD_FLIP_MS = 700;

export type ContestBalanceSide = "bright" | "dark" | "tie";

export interface ContestBalancePosition {
  side: ContestBalanceSide;
  /**
   * 8..92 (% of the balance track, from the sun on the left to the crescent on
   * the right), clamped so spring overshoot never clips.
   */
  percent: number;
  /** Slight lean, in degrees, toward the side of the lead (negative is left). */
  tiltDeg: number;
  /** `(bright - dark) / max(1, bright + dark)`, clamped to -1..1. */
  normalized: number;
}

/**
 * Pure needle mapping shared by the HUD layer and the waking ceremony.
 * The needle slides toward whoever leads: a tie is centred at 50%, an all-Bright
 * score reaches the sun at 8% and an all-Dark one the crescent at 92%.
 */
export function contestBalanceFor(bright: number, dark: number): ContestBalancePosition {
  const b = Number.isFinite(bright) ? bright : 0;
  const d = Number.isFinite(dark) ? dark : 0;
  const diff = b - d;
  const normalized = Math.max(-1, Math.min(1, diff / Math.max(1, b + d)));
  const percent = Math.round((50 - normalized * 42) * 10) / 10;
  const tiltDeg = diff === 0 ? 0 : Math.round(normalized * -8 * 10) / 10;
  return {
    side: diff > 0 ? "bright" : diff < 0 ? "dark" : "tie",
    percent,
    tiltDeg,
    normalized,
  };
}

/** Points the thumb at a balance; the stylesheet owns how it gets there. */
export function placeContestNeedle(needle: HTMLElement, balance: ContestBalancePosition): void {
  needle.style.setProperty("--contest-needle-pos", `${balance.percent}%`);
  // The same position in container units, so CSS can move the thumb with `translate`.
  needle.style.setProperty("--contest-needle-x", `${balance.percent}cqi`);
  needle.style.setProperty("--contest-needle-tilt", `${balance.tiltDeg}deg`);
  needle.dataset.side = balance.side;
}

/** Accessible legend for the decorative sun/crescent rail. */
export function contestBalanceLabel(bright: number, dark: number): string {
  const b = Number.isFinite(bright) ? bright : 0;
  const d = Number.isFinite(dark) ? dark : 0;
  const diff = b - d;
  const lead = diff === 0 ? "tied" : diff > 0 ? `Bright leads by ${diff}` : `Dark leads by ${-diff}`;
  return `Balance: Bright ${b}, Dark ${d} — ${lead}`;
}

const CONTEST_ORDER: readonly {
  id: ContestId;
  caption: string;
  label: string;
  fallbackTitle: string;
  fallbackBright: string;
  fallbackDark: string;
  brightName: string;
  darkName: string;
}[] = [
  {
    id: "companions",
    caption: "Companions",
    label: "Allies Contest",
    fallbackTitle: "Allies and enemies",
    fallbackBright: "allies",
    fallbackDark: "enemies",
    brightName: "Allies",
    darkName: "Enemies",
  },
  {
    id: "memories",
    caption: "Memories",
    label: "Memories Contest",
    fallbackTitle: "Memories",
    fallbackBright: "bright memories",
    fallbackDark: "dark memories",
    brightName: "Bright",
    darkName: "Dark",
  },
  {
    id: "places",
    caption: "Places",
    label: "Places Contest",
    fallbackTitle: "Places",
    fallbackBright: "bright places",
    fallbackDark: "dark places",
    brightName: "Bright",
    darkName: "Dark",
  },
];

type ContestDefinition = (typeof CONTEST_ORDER)[number];

interface ContestView {
  id: ContestId;
  caption: string;
  label: string;
  title: string;
  brightLabel: string;
  darkLabel: string;
  brightName: string;
  darkName: string;
  bright: number;
  dark: number;
  /** +5 bright wins, -5 dark wins, 0 tie (bright perspective). */
  bonus: number;
  /** The counts tie, but the dream gives Dark the +5 anyway (Depth V). */
  tieToDark: boolean;
}

interface PillRefs {
  root: HTMLElement;
  countBright: HTMLElement;
  countDark: HTMLElement;
  fillBright: HTMLElement;
  fillDark: HTMLElement;
  bonusBright: HTMLElement;
  bonusDark: HTMLElement;
}

interface RowRefs {
  root: HTMLElement;
  label: HTMLElement;
  bonus: HTMLElement;
  counts: HTMLElement;
  delta: HTMLElement;
}

interface TotalRefs {
  scoreBright: HTMLElement;
  scoreDark: HTMLElement;
  brightBase: HTMLElement;
  brightBonus: HTMLElement;
  brightTotal: HTMLElement;
  darkBase: HTMLElement;
  darkBonus: HTMLElement;
  darkTotal: HTMLElement;
}

interface BoundListener {
  target: EventTarget;
  type: string;
  handler: EventListener;
}

interface ContestState {
  ctx: SpecLayerContext | null;
  stage: HTMLElement | null;
  stageTarget: HTMLElement | null;
  /** 44px touch wrapper, mounted once as #wrap's first child. */
  hit: HTMLElement | null;
  bar: HTMLElement | null;
  balance: HTMLElement | null;
  needle: HTMLElement | null;
  drawer: HTMLElement | null;
  note: HTMLElement | null;
  pills: Map<ContestId, PillRefs>;
  rows: Map<ContestId, RowRefs>;
  totals: TotalRefs | null;
  /** One cleanup timer per pill's transient `.is-lead-flip` highlight. */
  flipTimers: Map<ContestId, number>;
  views: ContestView[];
  snapshot: DreamSnapshot | null;
  open: boolean;
  /** True while the drawer was explicitly opened by a tap/click/keyboard toggle. */
  pinned: boolean;
  hoveredCardId: string | null;
  preview: MemoryDeltaPreview | null;
  barListeners: BoundListener[];
  stageListeners: BoundListener[];
}

const state: ContestState = {
  ctx: null,
  stage: null,
  stageTarget: null,
  hit: null,
  bar: null,
  balance: null,
  needle: null,
  drawer: null,
  note: null,
  pills: new Map(),
  rows: new Map(),
  totals: null,
  flipTimers: new Map(),
  views: [],
  snapshot: null,
  open: false,
  pinned: false,
  hoveredCardId: null,
  preview: null,
  barListeners: [],
  stageListeners: [],
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function relatedTargetOf(event: Event): EventTarget | null {
  const related = (event as { relatedTarget?: EventTarget | null }).relatedTarget;
  return related ?? null;
}

/** Mirrors scoreDream's alignment reading, using only the plain snapshot view. */
function alignmentOfView(card: CardView): "bright" | "dark" | "uncertain" | "fear" {
  if (card.kind === "fear") return "fear";
  if (card.kind === "loc") {
    return card.tone === "b" ? "bright" : card.tone === "d" ? "dark" : "uncertain";
  }
  return card.kind === "ally" || card.kind === "bmem" ? "bright" : "dark";
}

function fallbackCounts(snapshot: DreamSnapshot | null): { bright: number; dark: number }[] {
  const counts = CONTEST_ORDER.map(() => ({ bright: 0, dark: 0 }));
  if (!snapshot) return counts;
  for (const cardId of snapshot.zones.memory) {
    const card = snapshot.cards[cardId];
    if (!card) continue;
    switch (card.kind) {
      case "ally":
        counts[0]!.bright += 1;
        break;
      case "enemy":
        counts[0]!.dark += 1;
        break;
      case "bmem":
        counts[1]!.bright += 1;
        break;
      case "dmem":
        counts[1]!.dark += 1;
        break;
      case "loc":
        if (card.tone === "b") counts[2]!.bright += 1;
        else if (card.tone === "d") counts[2]!.dark += 1;
        break;
      default:
        break;
    }
  }
  return counts;
}

function contestViews(snapshot: DreamSnapshot | null): ContestView[] {
  const fallback = fallbackCounts(snapshot);
  return CONTEST_ORDER.map((definition, index) => {
    const scored = snapshot?.score?.contests?.[index];
    const counts = fallback[index]!;
    const bright = scored ? scored.brightCount : counts.bright;
    const dark = scored ? scored.darkCount : counts.dark;
    const tieToDark = Boolean(scored?.tieToDark);
    const bonus = bright > dark ? 5 : dark > bright || tieToDark ? -5 : 0;
    return {
      id: definition.id,
      caption: definition.caption,
      label: definition.label,
      title: scored?.title ?? definition.fallbackTitle,
      brightLabel: scored?.brightLabel ?? definition.fallbackBright,
      darkLabel: scored?.darkLabel ?? definition.fallbackDark,
      brightName: definition.brightName,
      darkName: definition.darkName,
      bright,
      dark,
      bonus,
      tieToDark,
    };
  });
}

interface MemoryMetrics {
  brightBase: number;
  darkBase: number;
  brightBonus: number;
  darkBonus: number;
}

/** Sums the memory card values and the contests' +5 bonuses, mirroring scoreDream. */
function memoryMetrics(snapshot: DreamSnapshot | null, views: readonly ContestView[]): MemoryMetrics {
  let brightBase = 0;
  let darkBase = 0;
  if (snapshot) {
    for (const cardId of snapshot.zones.memory) {
      const card = snapshot.cards[cardId];
      if (!card) continue;
      const alignment = alignmentOfView(card);
      if (alignment === "bright") brightBase += card.v;
      else if (alignment === "dark" || alignment === "fear") darkBase += card.v;
    }
  }
  let brightBonus = 0;
  let darkBonus = 0;
  for (const view of views) {
    if (view.bonus > 0) brightBonus += view.bonus;
    else if (view.bonus < 0) darkBonus += -view.bonus;
  }
  return { brightBase, darkBase, brightBonus, darkBonus };
}

function bonusWord(view: ContestView): string {
  if (view.tieToDark) return "Dark +5 (tie)";
  if (view.bonus > 0) return "Bright +5";
  if (view.bonus < 0) return "Dark +5";
  return "Tie 0";
}

function contestAriaLabel(
  view: ContestView,
  delta?: MemoryDeltaContest,
  suffix = "",
): string {
  const lead = view.tieToDark
    ? "Tie, Dark takes +5"
    : view.bonus > 0
      ? "Bright wins +5"
      : view.bonus < 0
        ? "Dark wins +5"
        : "Tie, no bonus";
  let text = `${view.label} (${view.title}): ${countOf(view.bright, view.brightLabel)}, ${countOf(view.dark, view.darkLabel)}. ${lead}.`;
  if (delta?.changed) text += ` Preview: ${delta.text}${suffix}.`;
  return text;
}

function contestTitle(view: ContestView, delta?: MemoryDeltaContest, suffix = ""): string {
  let text = `${view.label} — ${view.title}: ${view.bright} : ${view.dark} (${countOf(view.bright, view.brightLabel)}, ${countOf(view.dark, view.darkLabel)}) · ${bonusWord(view)}`;
  if (delta?.changed) text += ` · preview ${delta.text}${suffix}`;
  return text;
}

function pillMarkup(view: ContestDefinition): string {
  return [
    `<div class="contest-pill contest-pill--${view.id}" data-contest="${view.id}" data-lead="tie" tabindex="0" role="group" aria-label="" aria-controls="contest-scale-drawer" aria-expanded="false">`,
    '<div class="contest-pill__head" aria-hidden="true">',
    `<span class="contest-pill__caption">${view.caption}</span>`,
    "</div>",
    '<div class="contest-pill__tally" aria-hidden="true">',
    `<span class="contest-pill__name contest-pill__name--bright">${view.brightName}</span>`,
    '<span class="contest-pill__numbers">',
    '<b class="contest-pill__count contest-pill__count--bright">0</b> ',
    '<span class="contest-pill__sep">:</span> ',
    '<b class="contest-pill__count contest-pill__count--dark">0</b>',
    "</span>",
    ` <span class="contest-pill__name contest-pill__name--dark">${view.darkName}</span>`,
    "</div>",
    '<div class="contest-pill__rail" aria-hidden="true">',
    '<span class="contest-pill__track">',
    '<i class="contest-pill__fill contest-pill__fill--bright"></i>',
    '<i class="contest-pill__fill contest-pill__fill--dark"></i>',
    "</span>",
    '<span class="contest-pill__bonus" data-side="bright" hidden>+5</span>',
    '<span class="contest-pill__bonus" data-side="dark" hidden>+5</span>',
    "</div>",
    "</div>",
  ].join("");
}

function drawerRowMarkup(view: ContestDefinition): string {
  return [
    `<li class="contest-drawer__row" data-contest="${view.id}">`,
    `<span class="contest-drawer__label">${view.label}</span>`,
    '<span class="contest-drawer__bonus" data-drawer-bonus>0</span>',
    '<span class="contest-drawer__counts"></span>',
    '<span class="contest-drawer__delta"></span>',
    "</li>",
  ].join("");
}

/**
 * The central sun-vs-crescent balance rail. It is decorative (`role="img"`)
 * and its aria-label carries the exact Bright/Dark legend; the thumb is a
 * 14px sun/crescent motif whose position + slight lean are JS-driven.
 */
function balanceMarkup(): string {
  return [
    '<div class="contest-balance" data-balance role="img" aria-label="Balance: Bright 0, Dark 0 — tied">',
    '<span class="contest-balance__icon contest-balance__icon--sun" aria-hidden="true">☀</span>',
    '<span class="contest-balance__track" aria-hidden="true">',
    '<span class="contest-balance__center"></span>',
    '<span class="contest-balance__needle" id="contest-needle" data-side="tie">',
    '<span class="contest-balance__needle-sun" aria-hidden="true">☀</span>',
    '<span class="contest-balance__needle-moon" aria-hidden="true">☾</span>',
    "</span>",
    "</span>",
    '<span class="contest-balance__icon contest-balance__icon--moon" aria-hidden="true">☾</span>',
    "</div>",
  ].join("");
}

function buildBar(): HTMLElement {
  const bar = el("div", "contest-scale-bar");
  bar.id = "contest-scale-bar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Contest scale");
  bar.dataset.needleMotion = prefersReducedMotion() ? "reduced" : "spring";
  bar.innerHTML = [
    '<div class="contest-scale-bar__pills">',
    ...CONTEST_ORDER.map((definition) => pillMarkup(definition)),
    "</div>",
    balanceMarkup(),
    '<div class="contest-drawer" id="contest-scale-drawer" role="region" aria-label="Contest breakdown" aria-hidden="true">',
    '<div class="contest-drawer__head">',
    '<span class="contest-drawer__eyebrow">Contest scale</span>',
    '<span class="contest-drawer__score">Bright <b data-score="bright">0</b><span class="contest-drawer__score-sep">·</span>Dark <b data-score="dark">0</b></span>',
    "</div>",
    '<ul class="contest-drawer__list">',
    ...CONTEST_ORDER.map((definition) => drawerRowMarkup(definition)),
    "</ul>",
    '<div class="contest-drawer__totals">',
    '<div class="contest-drawer__total contest-drawer__total--bright">',
    '<span class="contest-drawer__total-name">Bright total</span>',
    '<span class="contest-drawer__math">base <b data-base="bright">0</b> + contests <b data-bonus-total="bright">+0</b> = <b data-total="bright">0</b></span>',
    "</div>",
    '<div class="contest-drawer__total contest-drawer__total--dark">',
    '<span class="contest-drawer__total-name">Dark total</span>',
    '<span class="contest-drawer__math">base <b data-base="dark">0</b> + contests <b data-bonus-total="dark">+0</b> = <b data-total="dark">0</b></span>',
    "</div>",
    "</div>",
    '<p class="contest-drawer__hint">Base memory values + the three +5 contests. Tap a contest to toggle this breakdown; hover a target while choosing one to preview the swing.</p>',
    "</div>",
    '<div class="contest-delta-note" role="status" aria-live="polite"></div>',
  ].join("");
  return bar;
}

/** Wraps the bar in a 44px touch target without changing its layout footprint. */
function buildHit(bar: HTMLElement): HTMLElement {
  const hit = el("div", "contest-scale-hit");
  hit.id = "contest-scale-hit";
  hit.appendChild(bar);
  return hit;
}

function cacheBar(bar: HTMLElement): void {
  state.bar = bar;
  state.hit = bar.closest<HTMLElement>("#contest-scale-hit");
  state.balance = bar.querySelector<HTMLElement>(".contest-balance");
  state.needle = bar.querySelector<HTMLElement>("#contest-needle");
  state.drawer = bar.querySelector<HTMLElement>(".contest-drawer");
  state.note = bar.querySelector<HTMLElement>(".contest-delta-note");
  state.pills = new Map();
  state.rows = new Map();
  for (const definition of CONTEST_ORDER) {
    const root = bar.querySelector<HTMLElement>(`.contest-pill[data-contest="${definition.id}"]`);
    if (root) {
      const refs: PillRefs = {
        root,
        countBright: root.querySelector<HTMLElement>(".contest-pill__count--bright")!,
        countDark: root.querySelector<HTMLElement>(".contest-pill__count--dark")!,
        fillBright: root.querySelector<HTMLElement>(".contest-pill__fill--bright")!,
        fillDark: root.querySelector<HTMLElement>(".contest-pill__fill--dark")!,
        bonusBright: root.querySelector<HTMLElement>('.contest-pill__bonus[data-side="bright"]')!,
        bonusDark: root.querySelector<HTMLElement>('.contest-pill__bonus[data-side="dark"]')!,
      };
      root.setAttribute("aria-controls", "contest-scale-drawer");
      root.setAttribute("aria-expanded", String(state.open));
      state.pills.set(definition.id, refs);
    }
    const row = bar.querySelector<HTMLElement>(`.contest-drawer__row[data-contest="${definition.id}"]`);
    if (row) {
      state.rows.set(definition.id, {
        root: row,
        label: row.querySelector<HTMLElement>(".contest-drawer__label")!,
        bonus: row.querySelector<HTMLElement>("[data-drawer-bonus]")!,
        counts: row.querySelector<HTMLElement>(".contest-drawer__counts")!,
        delta: row.querySelector<HTMLElement>(".contest-drawer__delta")!,
      });
    }
  }
  state.totals = {
    scoreBright: bar.querySelector<HTMLElement>('[data-score="bright"]')!,
    scoreDark: bar.querySelector<HTMLElement>('[data-score="dark"]')!,
    brightBase: bar.querySelector<HTMLElement>('[data-base="bright"]')!,
    brightBonus: bar.querySelector<HTMLElement>('[data-bonus-total="bright"]')!,
    brightTotal: bar.querySelector<HTMLElement>('[data-total="bright"]')!,
    darkBase: bar.querySelector<HTMLElement>('[data-base="dark"]')!,
    darkBonus: bar.querySelector<HTMLElement>('[data-bonus-total="dark"]')!,
    darkTotal: bar.querySelector<HTMLElement>('[data-total="dark"]')!,
  };
}

function ensureBarMounted(ctx: SpecLayerContext): void {
  const root = ctx.root;
  if (
    state.bar &&
    state.hit &&
    state.hit.parentElement === root &&
    root.firstElementChild === state.hit &&
    state.hit.contains(state.bar)
  ) {
    cacheBar(state.bar);
    return;
  }
  state.hit?.remove();
  state.bar?.remove();
  // Also clear orphaned bars/wrappers left behind by a previous mount.
  for (const node of root.querySelectorAll<HTMLElement>("#contest-scale-hit, #contest-scale-bar")) {
    node.remove();
  }
  const bar = buildBar();
  const hit = buildHit(bar);
  root.insertBefore(hit, root.firstChild);
  cacheBar(bar);
  bindBarListeners();
}

function setDrawerOpen(open: boolean, pin = false): void {
  state.open = open;
  state.pinned = open ? pin : false;
  state.bar?.classList.toggle("is-open", open);
  state.drawer?.classList.toggle("is-open", open);
  state.drawer?.setAttribute("aria-hidden", String(!open));
  for (const pill of state.pills.values()) {
    pill.root.setAttribute("aria-expanded", String(open));
  }
}

/** Opens (or keeps open) the breakdown; a previous click-pin survives hover/focus. */
function openDrawer(pin = false): void {
  setDrawerOpen(true, pin || state.pinned);
}

/** Tap/click/keyboard toggle: first press pins the drawer, the next closes it. */
function toggleDrawer(): void {
  if (state.open && state.pinned) setDrawerOpen(false);
  else setDrawerOpen(true, true);
}

function pointerTypeOf(event: Event): string {
  const type = (event as { pointerType?: unknown }).pointerType;
  return typeof type === "string" ? type : "";
}

function isTouchPointer(event: Event): boolean {
  return pointerTypeOf(event) === "touch";
}

/** The bar or its 44px touch wrapper; listeners live on the wrapper. */
function barHost(): HTMLElement | null {
  return state.hit ?? state.bar;
}

function isWithinBar(target: EventTarget | null): target is Node {
  if (!(target instanceof Node)) return false;
  const host = barHost();
  return Boolean(host && host.contains(target));
}

function isWithinTurnMeter(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("#turn-order-meter"));
}

function handleBarPointerOver(event: Event): void {
  if (!state.bar) return;
  // Touch taps are handled by `click`; letting synthetic hover open the drawer
  // first would make the very first tap toggle it straight back closed.
  if (isTouchPointer(event)) return;
  const target = event.target;
  if (isWithinTurnMeter(target)) {
    if (!state.pinned) setDrawerOpen(false);
    return;
  }
  if (isWithinBar(target)) openDrawer();
}

function handleBarPointerOut(event: Event): void {
  if (!state.bar) return;
  if (isTouchPointer(event) || state.pinned) return;
  const related = relatedTargetOf(event);
  if (!isWithinBar(related)) setDrawerOpen(false);
}

function handleBarLeave(event?: Event): void {
  if (event && isTouchPointer(event)) return;
  if (state.pinned) return;
  setDrawerOpen(false);
}

function handleBarFocusIn(event: Event): void {
  if (!state.bar) return;
  const target = event.target;
  if (isWithinTurnMeter(target)) return;
  if (isWithinBar(target)) openDrawer();
}

function handleBarFocusOut(event: Event): void {
  if (!state.bar) return;
  const related = relatedTargetOf(event);
  if (isWithinBar(related)) return;
  // A pinned drawer stays open while the pointer interacts with it (or while
  // focus is momentarily lost to a non-focusable element); the outside
  // pointer/click listeners close it. Keyboard Tab-away passes a real
  // `relatedTarget` outside the bar and closes immediately.
  if (state.pinned && related === null) return;
  setDrawerOpen(false);
}

function handleBarClick(event: MouseEvent): void {
  if (!state.bar) return;
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  // Clicks inside the breakdown or turn order meter keep the drawer alone.
  if (target.closest(".contest-drawer, .contest-delta-note, #turn-order-meter")) return;
  // Pills, their labels/counts and the bar chrome all toggle the drawer.
  event.preventDefault();
  toggleDrawer();
}

function handleBarKeyDown(event: KeyboardEvent): void {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "Escape") {
    if (!state.open) return;
    event.preventDefault();
    event.stopPropagation();
    setDrawerOpen(false);
    return;
  }
  if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") return;
  const target = event.target instanceof Element ? event.target : null;
  if (!target?.closest(".contest-pill") || !isWithinBar(target)) return;
  event.preventDefault();
  toggleDrawer();
}

function handleDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Escape" || !state.open) return;
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  setDrawerOpen(false);
}

function handleOutsidePointer(event: Event): void {
  if (!state.open || !state.bar) return;
  const target = event.target;
  if (isWithinBar(target)) return;
  setDrawerOpen(false);
}

function bindBarListeners(): void {
  detachBarListeners();
  const host = barHost();
  if (!host) return;
  const add = (type: string, handler: EventListener) => {
    host.addEventListener(type, handler);
    state.barListeners.push({ target: host, type, handler });
  };
  add("pointerover", handleBarPointerOver);
  add("pointerout", handleBarPointerOut);
  add("pointerleave", handleBarLeave);
  add("focusin", handleBarFocusIn);
  add("focusout", handleBarFocusOut);
  add("click", handleBarClick as EventListener);
  add("keydown", handleBarKeyDown as EventListener);
  // Outside taps and Escape close a pinned drawer even when focus has moved
  // away from the HUD. These document listeners are detached on teardown.
  const doc = host.ownerDocument ?? document;
  const addDocument = (type: string, handler: EventListener) => {
    doc.addEventListener(type, handler);
    state.barListeners.push({ target: doc, type, handler });
  };
  addDocument("keydown", handleDocumentKeyDown as EventListener);
  addDocument("pointerdown", handleOutsidePointer);
  addDocument("click", handleOutsidePointer);
}

function detachBarListeners(): void {
  for (const bound of state.barListeners) bound.target.removeEventListener(bound.type, bound.handler);
  state.barListeners = [];
}

function leadOfBonus(bonus: number): ContestBalanceSide {
  return bonus > 0 ? "bright" : bonus < 0 ? "dark" : "tie";
}

/** Marks a pill whose +5 lead just crossed from Bright to Dark or back. */
function markLeadFlip(pill: PillRefs, contestId: ContestId): void {
  const previousTimer = state.flipTimers.get(contestId);
  if (previousTimer !== undefined) window.clearTimeout(previousTimer);
  pill.root.classList.remove("is-lead-flip");
  // Restart the one-shot keyframe even when the lead flips straight back.
  void pill.root.offsetWidth;
  pill.root.classList.add("is-lead-flip");
  const timer = window.setTimeout(() => {
    pill.root.classList.remove("is-lead-flip");
    if (state.flipTimers.get(contestId) === timer) state.flipTimers.delete(contestId);
  }, CONTEST_LEAD_FLIP_MS);
  state.flipTimers.set(contestId, timer);

  const ctx = state.ctx;
  const stage = (document.getElementById("stage") ?? state.stage) as HTMLDivElement | null;
  if (!ctx || !stage) return;
  try {
    const fxLayer = (document.getElementById("fx-layer") ?? stage) as HTMLDivElement;
    triggerImpactFx({ stage, fxLayer, fast: ctx.getFast() }, 2, [pill.root]);
  } catch {
    // A presentation-only impact must never stop the HUD from updating.
  }
}

function clearLeadFlipMarks(): void {
  for (const timer of state.flipTimers.values()) window.clearTimeout(timer);
  state.flipTimers.clear();
  for (const pill of state.pills.values()) pill.root.classList.remove("is-lead-flip");
}

function renderBar(
  snapshot: DreamSnapshot | null,
  previousSnapshot: DreamSnapshot | null = null,
): void {
  const views = contestViews(snapshot);
  const previousViews = previousSnapshot ? contestViews(previousSnapshot) : null;
  state.views = views;
  if (!state.bar) return;

  for (const view of views) {
    const pill = state.pills.get(view.id);
    const row = state.rows.get(view.id);
    if (!pill) continue;
    const total = view.bright + view.dark;
    const lead = leadOfBonus(view.bonus);
    const previousLead = previousViews
      ? leadOfBonus(previousViews.find((entry) => entry.id === view.id)?.bonus ?? 0)
      : null;
    const flipped =
      previousSnapshot !== null &&
      ((previousLead === "bright" && lead === "dark") ||
        (previousLead === "dark" && lead === "bright"));
    pill.root.dataset.lead = lead;
    pill.root.style.setProperty(
      "--bright-pct",
      total === 0 ? "50%" : `${Math.round((view.bright / total) * 100)}%`,
    );
    // Slot reels: textContent stays the exact count; only changes roll.
    setReelText(pill.countBright, String(view.bright));
    setReelText(pill.countDark, String(view.dark));
    pill.bonusBright.hidden = view.bonus <= 0;
    pill.bonusDark.hidden = view.bonus >= 0;
    pill.bonusDark.textContent = view.tieToDark ? "Tie +5" : "+5";
    pill.fillBright.style.flexGrow = String(total === 0 ? 1 : view.bright);
    pill.fillDark.style.flexGrow = String(total === 0 ? 1 : view.dark);
    pill.fillBright.classList.toggle("contest-pill__fill--empty", total === 0);
    pill.fillDark.classList.toggle("contest-pill__fill--empty", total === 0);
    pill.root.setAttribute("aria-label", contestAriaLabel(view));
    pill.root.setAttribute("title", contestTitle(view));
    pill.root.classList.remove("contest-pill--warning", "contest-pill--gain", "contest-pill--preview");
    delete pill.root.dataset.delta;
    if (flipped) markLeadFlip(pill, view.id);

    if (row) {
      row.label.textContent = view.label;
      row.bonus.textContent = bonusWord(view);
      row.bonus.className = `contest-drawer__bonus contest-drawer__bonus--${
        view.bonus > 0 ? "bright" : view.bonus < 0 ? "dark" : "tie"
      }`;
      row.bonus.dataset.bonus = String(view.bonus);
      const brightCount = el("b", "contest-drawer__count-bright", countOf(view.bright, view.brightLabel));
      const darkCount = el("b", "contest-drawer__count-dark", countOf(view.dark, view.darkLabel));
      row.counts.replaceChildren(brightCount, " · ", darkCount);
      row.root.classList.remove("contest-drawer__row--warning", "contest-drawer__row--gain");
      row.delta.textContent = "";
    }
  }

  const metrics = memoryMetrics(snapshot, views);
  const brightTotal = snapshot?.score?.bright ?? 0;
  const darkTotal = snapshot?.score?.dark ?? 0;
  if (state.totals) {
    setReelText(state.totals.scoreBright, String(brightTotal));
    setReelText(state.totals.scoreDark, String(darkTotal));
    setReelText(state.totals.brightBase, String(metrics.brightBase));
    setReelText(state.totals.brightBonus, `+${metrics.brightBonus}`);
    setReelText(state.totals.brightTotal, String(brightTotal));
    setReelText(state.totals.darkBase, String(metrics.darkBase));
    setReelText(state.totals.darkBonus, `+${metrics.darkBonus}`);
    setReelText(state.totals.darkTotal, String(darkTotal));
  }

  // Sun-vs-crescent needle: first paint sets the thumb without a long sweep;
  // later snapshots keep `.is-needle-live` so CSS springs it to the new spot.
  const balance = contestBalanceFor(brightTotal, darkTotal);
  const firstNeedlePaint = previousSnapshot === null;
  if (state.bar) {
    state.bar.dataset.needleMotion = prefersReducedMotion() ? "reduced" : "spring";
    state.bar.dataset.balance = balance.side;
    state.bar.classList.toggle("is-needle-live", !firstNeedlePaint);
  }
  if (state.needle) {
    placeContestNeedle(state.needle, balance);
    state.needle.dataset.percent = String(balance.percent);
    if (firstNeedlePaint) {
      state.needle.classList.remove("is-settled");
      delete state.needle.dataset.settled;
    }
  }
  if (state.balance) {
    state.balance.dataset.side = balance.side;
    const legend = contestBalanceLabel(brightTotal, darkTotal);
    state.balance.setAttribute("aria-label", legend);
    state.balance.setAttribute("title", legend);
  }
  applyPreview(state.preview);
}

function applyPreview(preview: MemoryDeltaPreview | null): void {
  state.preview = preview;
  if (!state.bar) return;
  // Recruiting is only one branch of Ask for Help; make the caveat visible
  // wherever the projected delta is announced or displayed.
  const suffix = preview?.conditional ? " (if recruited)" : "";

  for (const view of state.views) {
    const pill = state.pills.get(view.id);
    const row = state.rows.get(view.id);
    const delta = preview?.contests.find((contest) => contest.id === view.id);
    const changed = Boolean(delta?.changed);
    const warning = changed && delta!.bonusAfter < delta!.bonusBefore;
    const gain = changed && delta!.bonusAfter > delta!.bonusBefore;
    const deltaText = changed ? `${delta!.text}${suffix}` : "";
    if (pill) {
      pill.root.classList.toggle("contest-pill--warning", warning);
      pill.root.classList.toggle("contest-pill--gain", gain);
      pill.root.classList.toggle("contest-pill--preview", changed);
      if (changed) pill.root.dataset.delta = deltaText;
      else delete pill.root.dataset.delta;
      pill.root.setAttribute(
        "aria-label",
        contestAriaLabel(view, changed ? delta : undefined, suffix),
      );
      pill.root.setAttribute(
        "title",
        contestTitle(view, changed ? delta : undefined, suffix),
      );
    }
    if (row) {
      row.root.classList.toggle("contest-drawer__row--warning", warning);
      row.root.classList.toggle("contest-drawer__row--gain", gain);
      row.delta.textContent = deltaText;
    }
  }

  if (!state.note) return;
  state.note.replaceChildren();
  const changed = preview ? preview.contests.filter((contest) => contest.changed) : [];
  if (changed.length === 0) {
    state.note.classList.remove("is-active");
    delete state.note.dataset.tone;
    return;
  }
  let warnings = 0;
  let gains = 0;
  for (const contest of changed) {
    const item = el("span", "contest-delta-note__item", `${contest.text}${suffix}`);
    if (contest.bonusAfter < contest.bonusBefore) {
      item.classList.add("contest-delta-note__item--warning");
      warnings += 1;
    } else {
      item.classList.add("contest-delta-note__item--gain");
      gains += 1;
    }
    state.note.appendChild(item);
  }
  state.note.dataset.tone = warnings > 0 && gains > 0 ? "mixed" : warnings > 0 ? "warning" : "gain";
  state.note.classList.add("is-active");
}

function updateTargetPreview(ctx: SpecLayerContext): void {
  const snapshot = state.snapshot;
  let preview: MemoryDeltaPreview | null = null;
  if (snapshot && state.hoveredCardId) {
    const mode = targetingModeFromSelection(snapshot, ctx.board.selectionTitle);
    if (mode) {
      const selection = ctx.board.selectionIds;
      const allowed = selection === null || selection === undefined || selection.has(state.hoveredCardId);
      if (allowed && snapshot.zones.scene.includes(state.hoveredCardId)) {
        preview = simulateMemoryDelta(snapshot, mode, state.hoveredCardId);
      }
    }
  }
  applyPreview(preview);
}

function setHoveredCard(cardId: string | null): void {
  state.hoveredCardId = cardId;
  if (state.ctx) updateTargetPreview(state.ctx);
}

function cardIdFromTarget(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const card = target.closest<HTMLElement>(".card[data-card-id]");
  return card?.dataset.cardId ?? null;
}

function handleStagePointerOver(event: Event): void {
  const snapshot = state.snapshot;
  if (!snapshot) return;
  const cardId = cardIdFromTarget(event.target);
  if (cardId && snapshot.zones.scene.includes(cardId)) {
    setHoveredCard(cardId);
  } else if (state.hoveredCardId !== null) {
    setHoveredCard(null);
  }
}

function handleStagePointerOut(event: Event): void {
  const snapshot = state.snapshot;
  if (!snapshot) return;
  const fromCard = cardIdFromTarget(event.target);
  if (!fromCard) return;
  const related = relatedTargetOf(event);
  if (related instanceof Node) {
    const fromElement = event.target instanceof Element ? event.target.closest(".card") : null;
    if (fromElement && fromElement.contains(related)) return;
  }
  const relatedCard = cardIdFromTarget(related);
  if (relatedCard && snapshot.zones.scene.includes(relatedCard)) {
    setHoveredCard(relatedCard);
  } else {
    setHoveredCard(null);
  }
}

function handleStageLeave(): void {
  if (state.hoveredCardId !== null) setHoveredCard(null);
}

function bindStage(ctx: SpecLayerContext): void {
  const stage = document.getElementById("stage");
  if (state.stageTarget === stage && stage) {
    state.stage = stage;
    return;
  }
  detachStageListeners();
  state.stage = stage;
  state.stageTarget = stage;
  state.ctx = ctx;
  if (!stage) return;
  const add = (type: string, handler: EventListener) => {
    stage.addEventListener(type, handler);
    state.stageListeners.push({ target: stage, type, handler });
  };
  add("pointerover", handleStagePointerOver);
  add("pointerout", handleStagePointerOut);
  add("pointerleave", handleStageLeave);
}

function detachStageListeners(): void {
  for (const bound of state.stageListeners) bound.target.removeEventListener(bound.type, bound.handler);
  state.stageListeners = [];
  state.stageTarget = null;
}

function teardown(): void {
  clearLeadFlipMarks();
  detachBarListeners();
  detachStageListeners();
  state.hit?.remove();
  state.bar?.remove();
  state.hit = null;
  state.bar = null;
  state.balance = null;
  state.needle = null;
  state.drawer = null;
  state.note = null;
  state.pills = new Map();
  state.rows = new Map();
  state.totals = null;
  state.views = [];
  state.stage = null;
  state.snapshot = null;
  state.open = false;
  state.pinned = false;
  state.hoveredCardId = null;
  state.preview = null;
}

const layer: SpecLayer = {
  name: "contest-scale",

  init(ctx: SpecLayerContext): void {
    teardown();
    state.ctx = ctx;
    bindStage(ctx);
    ensureBarMounted(ctx);
    renderBar(null);
  },

  onReset(ctx: SpecLayerContext): void {
    clearLeadFlipMarks();
    state.ctx = ctx;
    state.snapshot = null;
    state.hoveredCardId = null;
    state.preview = null;
    ensureBarMounted(ctx);
    bindStage(ctx);
    setDrawerOpen(false);
    renderBar(null, null);
  },

  onSync(snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
    state.ctx = ctx;
    const previousSnapshot = state.snapshot;
    state.snapshot = snapshot;
    ensureBarMounted(ctx);
    bindStage(ctx);
    if (state.hoveredCardId && !snapshot.zones.scene.includes(state.hoveredCardId)) {
      state.hoveredCardId = null;
    }
    renderBar(snapshot, previousSnapshot);
    updateTargetPreview(ctx);
  },

  onCue(): void {
    // Cues are presentation-only: the score bar follows the next sync.
  },

  destroy(): void {
    teardown();
    state.ctx = null;
  },
};

export default layer satisfies SpecLayer;
