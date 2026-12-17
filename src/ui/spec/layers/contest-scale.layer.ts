import {
  simulateMemoryDelta,
  targetingModeFromSelection,
  type ContestId,
  type MemoryDeltaContest,
  type MemoryDeltaPreview,
} from "../../../game/preview";
import type { CardView, DreamSnapshot } from "../../../game/types";
import type { SpecLayer, SpecLayerContext } from "../types";

/**
 * Live +5 contest scale and target delta preview (spec §2.4).
 *
 * A compact top-HUD bar mirrors the three memory contests from
 * `snapshot.score.contests`; hovering/focusing a pill opens a breakdown built
 * from `snapshot.zones.memory` and the score totals. While an ability is
 * choosing a board target, hovering a scene candidate asks the pure
 * `simulateMemoryDelta` selector what the memory would score afterwards and
 * paints the affected contest pill amber (bonus loss) or mint (bonus gain).
 *
 * Nothing here mutates the snapshot: the preview is derived on demand.
 */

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
  bar: HTMLElement | null;
  drawer: HTMLElement | null;
  note: HTMLElement | null;
  pills: Map<ContestId, PillRefs>;
  rows: Map<ContestId, RowRefs>;
  totals: TotalRefs | null;
  views: ContestView[];
  snapshot: DreamSnapshot | null;
  open: boolean;
  hoveredCardId: string | null;
  preview: MemoryDeltaPreview | null;
  barListeners: BoundListener[];
  stageListeners: BoundListener[];
}

const state: ContestState = {
  ctx: null,
  stage: null,
  stageTarget: null,
  bar: null,
  drawer: null,
  note: null,
  pills: new Map(),
  rows: new Map(),
  totals: null,
  views: [],
  snapshot: null,
  open: false,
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
    const bonus = bright > dark ? 5 : dark > bright ? -5 : 0;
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

function bonusWord(bonus: number): string {
  if (bonus > 0) return "Bright +5";
  if (bonus < 0) return "Dark +5";
  return "Tie 0";
}

function contestAriaLabel(
  view: ContestView,
  delta?: MemoryDeltaContest,
  suffix = "",
): string {
  const lead =
    view.bonus > 0
      ? "Bright wins +5"
      : view.bonus < 0
        ? "Dark wins +5"
        : "Tie, no bonus";
  let text = `${view.label} (${view.title}): ${view.bright} ${view.brightLabel}, ${view.dark} ${view.darkLabel}. ${lead}.`;
  if (delta?.changed) text += ` Preview: ${delta.text}${suffix}.`;
  return text;
}

function contestTitle(view: ContestView, delta?: MemoryDeltaContest, suffix = ""): string {
  const lead = view.bonus > 0 ? "Bright +5" : view.bonus < 0 ? "Dark +5" : "Tie 0";
  let text = `${view.label} — ${view.title}: ${view.bright} : ${view.dark} (${view.bright} ${view.brightLabel}, ${view.dark} ${view.darkLabel}) · ${lead}`;
  if (delta?.changed) text += ` · preview ${delta.text}${suffix}`;
  return text;
}

function pillMarkup(view: ContestDefinition): string {
  return [
    `<div class="contest-pill contest-pill--${view.id}" data-contest="${view.id}" data-lead="tie" tabindex="0" role="group" aria-label="">`,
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

function buildBar(): HTMLElement {
  const bar = el("div", "contest-scale-bar");
  bar.id = "contest-scale-bar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Contest scale");
  bar.innerHTML = [
    '<div class="contest-scale-bar__pills">',
    ...CONTEST_ORDER.map((definition) => pillMarkup(definition)),
    "</div>",
    '<div class="contest-drawer" role="region" aria-label="Contest breakdown" aria-hidden="true">',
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
    '<p class="contest-drawer__hint">Base memory values + the three +5 contests. Hover a target while choosing one to preview the swing.</p>',
    "</div>",
    '<div class="contest-delta-note" role="status" aria-live="polite"></div>',
  ].join("");
  return bar;
}

function cacheBar(bar: HTMLElement): void {
  state.bar = bar;
  state.drawer = bar.querySelector<HTMLElement>(".contest-drawer");
  state.note = bar.querySelector<HTMLElement>(".contest-delta-note");
  state.pills = new Map();
  state.rows = new Map();
  for (const definition of CONTEST_ORDER) {
    const root = bar.querySelector<HTMLElement>(`.contest-pill[data-contest="${definition.id}"]`);
    if (root) {
      state.pills.set(definition.id, {
        root,
        countBright: root.querySelector<HTMLElement>(".contest-pill__count--bright")!,
        countDark: root.querySelector<HTMLElement>(".contest-pill__count--dark")!,
        fillBright: root.querySelector<HTMLElement>(".contest-pill__fill--bright")!,
        fillDark: root.querySelector<HTMLElement>(".contest-pill__fill--dark")!,
        bonusBright: root.querySelector<HTMLElement>('.contest-pill__bonus[data-side="bright"]')!,
        bonusDark: root.querySelector<HTMLElement>('.contest-pill__bonus[data-side="dark"]')!,
      });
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
  if (state.bar && state.bar.parentElement === root && root.firstElementChild === state.bar) {
    cacheBar(state.bar);
    return;
  }
  if (state.bar) state.bar.remove();
  const existing = root.querySelector<HTMLElement>("#contest-scale-bar");
  if (existing) existing.remove();
  const bar = buildBar();
  root.insertBefore(bar, root.firstChild);
  cacheBar(bar);
  bindBarListeners();
}

function setDrawerOpen(open: boolean): void {
  state.open = open;
  state.bar?.classList.toggle("is-open", open);
  state.drawer?.classList.toggle("is-open", open);
  state.drawer?.setAttribute("aria-hidden", String(!open));
}

function handleBarPointerOver(event: Event): void {
  if (!state.bar) return;
  const target = event.target;
  if (target instanceof Node && state.bar.contains(target)) setDrawerOpen(true);
}

function handleBarPointerOut(event: Event): void {
  if (!state.bar) return;
  const related = relatedTargetOf(event);
  if (!(related instanceof Node) || !state.bar.contains(related)) setDrawerOpen(false);
}

function handleBarLeave(): void {
  setDrawerOpen(false);
}

function handleBarFocusIn(event: Event): void {
  if (!state.bar) return;
  const target = event.target;
  if (target instanceof Node && state.bar.contains(target)) setDrawerOpen(true);
}

function handleBarFocusOut(event: Event): void {
  if (!state.bar) return;
  const related = relatedTargetOf(event);
  if (!(related instanceof Node) || !state.bar.contains(related)) setDrawerOpen(false);
}

function bindBarListeners(): void {
  detachBarListeners();
  const bar = state.bar;
  if (!bar) return;
  const add = (type: string, handler: EventListener) => {
    bar.addEventListener(type, handler);
    state.barListeners.push({ target: bar, type, handler });
  };
  add("pointerover", handleBarPointerOver);
  add("pointerout", handleBarPointerOut);
  add("pointerleave", handleBarLeave);
  add("focusin", handleBarFocusIn);
  add("focusout", handleBarFocusOut);
}

function detachBarListeners(): void {
  for (const bound of state.barListeners) bound.target.removeEventListener(bound.type, bound.handler);
  state.barListeners = [];
}

function renderBar(snapshot: DreamSnapshot | null): void {
  const views = contestViews(snapshot);
  state.views = views;
  if (!state.bar) return;

  for (const view of views) {
    const pill = state.pills.get(view.id);
    const row = state.rows.get(view.id);
    if (!pill) continue;
    const total = view.bright + view.dark;
    pill.root.dataset.lead = view.bonus > 0 ? "bright" : view.bonus < 0 ? "dark" : "tie";
    pill.root.style.setProperty(
      "--bright-pct",
      total === 0 ? "50%" : `${Math.round((view.bright / total) * 100)}%`,
    );
    pill.countBright.textContent = String(view.bright);
    pill.countDark.textContent = String(view.dark);
    pill.bonusBright.hidden = view.bonus <= 0;
    pill.bonusDark.hidden = view.bonus >= 0;
    pill.fillBright.style.flexGrow = String(total === 0 ? 1 : view.bright);
    pill.fillDark.style.flexGrow = String(total === 0 ? 1 : view.dark);
    pill.fillBright.classList.toggle("contest-pill__fill--empty", total === 0);
    pill.fillDark.classList.toggle("contest-pill__fill--empty", total === 0);
    pill.root.setAttribute("aria-label", contestAriaLabel(view));
    pill.root.setAttribute("title", contestTitle(view));
    pill.root.classList.remove("contest-pill--warning", "contest-pill--gain", "contest-pill--preview");
    delete pill.root.dataset.delta;

    if (row) {
      row.label.textContent = view.label;
      row.bonus.textContent = bonusWord(view.bonus);
      row.bonus.className = `contest-drawer__bonus contest-drawer__bonus--${
        view.bonus > 0 ? "bright" : view.bonus < 0 ? "dark" : "tie"
      }`;
      row.bonus.dataset.bonus = String(view.bonus);
      const brightCount = el("b", "contest-drawer__count-bright", `${view.bright} ${view.brightLabel}`);
      const darkCount = el("b", "contest-drawer__count-dark", `${view.dark} ${view.darkLabel}`);
      row.counts.replaceChildren(brightCount, " · ", darkCount);
      row.root.classList.remove("contest-drawer__row--warning", "contest-drawer__row--gain");
      row.delta.textContent = "";
    }
  }

  const metrics = memoryMetrics(snapshot, views);
  if (state.totals) {
    const brightTotal = snapshot?.score?.bright ?? 0;
    const darkTotal = snapshot?.score?.dark ?? 0;
    state.totals.scoreBright.textContent = String(brightTotal);
    state.totals.scoreDark.textContent = String(darkTotal);
    state.totals.brightBase.textContent = String(metrics.brightBase);
    state.totals.brightBonus.textContent = `+${metrics.brightBonus}`;
    state.totals.brightTotal.textContent = String(brightTotal);
    state.totals.darkBase.textContent = String(metrics.darkBase);
    state.totals.darkBonus.textContent = `+${metrics.darkBonus}`;
    state.totals.darkTotal.textContent = String(darkTotal);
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
  detachBarListeners();
  detachStageListeners();
  state.bar?.remove();
  state.bar = null;
  state.drawer = null;
  state.note = null;
  state.pills = new Map();
  state.rows = new Map();
  state.totals = null;
  state.views = [];
  state.stage = null;
  state.snapshot = null;
  state.open = false;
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
    state.ctx = ctx;
    state.snapshot = null;
    state.hoveredCardId = null;
    state.preview = null;
    ensureBarMounted(ctx);
    bindStage(ctx);
    setDrawerOpen(false);
    renderBar(null);
  },

  onSync(snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
    state.ctx = ctx;
    state.snapshot = snapshot;
    ensureBarMounted(ctx);
    bindStage(ctx);
    if (state.hoveredCardId && !snapshot.zones.scene.includes(state.hoveredCardId)) {
      state.hoveredCardId = null;
    }
    renderBar(snapshot);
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
