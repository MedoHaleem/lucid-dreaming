import type { DreamCue, DreamSnapshot, VisionBookmark } from "../../../game/types";
import type { SpecLayer, SpecLayerContext } from "../types";

/**
 * Lucid Bookmarks (spec §2.3).
 *
 * The layer reads only the public shape of the dream: `zones.visions` (slot
 * order) and `visionKnowledge` (bookmarks the player earned by moving cards
 * openly). It never looks a card name up in `snapshot.cards`, so an unknown
 * vision can only ever render as "Unknown Vision".
 *
 * Everything visual lives in one ephemeral overlay inside `#stage`: a rail of
 * 2px edge glints under the visions pile, a glass popover, and optional
 * scatter ghosts after a real shuffle clears the bookmarks.
 */

const MAX_SLICES = 8;
const SLICE_HEIGHT = 2;
const SLICE_GAP = 2;
const SLICE_PITCH = SLICE_HEIGHT + SLICE_GAP;
const SLICE_TOP_GAP = 3;
const SCATTER_MS = 760;
const POPOVER_ESTIMATE_W = 252;
const POPOVER_ESTIMATE_H = 196;

type SlotKey = "top-1" | "top-2" | "top-3" | "bottom-1" | "bottom-2" | "bottom-3";
type BookmarkAlign = VisionBookmark["align"];

interface SlotSpec {
  key: SlotKey;
  label: string;
}

interface BookmarkEntry {
  slot: SlotKey;
  slotLabel: string;
  index: number;
  known: boolean;
  align: BookmarkAlign | null;
  /** The bookmark's own label, or "Unknown Vision" — never a card lookup. */
  name: string;
  alignLabel: string;
  text: string;
}

interface SliceView {
  index: number;
  slot: SlotKey | null;
  known: boolean;
  align: BookmarkAlign | null;
  threat: boolean;
  /** Position in stage pixels the slice was last drawn at (for scatter ghosts). */
  x: number;
  y: number;
  w: number;
}

interface BookmarkView {
  entries: BookmarkEntry[];
  slices: SliceView[];
  summary: string;
  knownCount: number;
  threat: boolean;
  /** "<fear's name> is on top", or empty when no known fear is. */
  threatText: string;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PendingClear {
  slices: SliceView[];
  count: number;
}

interface BoundListener {
  target: EventTarget;
  type: string;
  handler: EventListener;
}

interface BookmarkState {
  ctx: SpecLayerContext | null;
  stage: HTMLElement | null;
  stageTarget: HTMLElement | null;
  overlay: HTMLElement | null;
  rail: HTMLElement | null;
  popover: HTMLElement | null;
  popoverList: HTMLElement | null;
  popoverThreat: HTMLElement | null;
  sr: HTMLElement | null;
  snapshot: DreamSnapshot | null;
  open: boolean;
  knownCount: number;
  slices: SliceView[];
  pendingClear: PendingClear | null;
  ghosts: HTMLElement[];
  scatterTimer: number | null;
  listeners: BoundListener[];
  zone: Box | null;
  labelShifted: boolean;
}

const state: BookmarkState = {
  ctx: null,
  stage: null,
  stageTarget: null,
  overlay: null,
  rail: null,
  popover: null,
  popoverList: null,
  popoverThreat: null,
  sr: null,
  snapshot: null,
  open: false,
  knownCount: 0,
  slices: [],
  pendingClear: null,
  ghosts: [],
  scatterTimer: null,
  listeners: [],
  zone: null,
  labelShifted: false,
};

const OVERLAY_MARKUP = [
  '<div class="vision-bookmarks-rail" role="group" tabindex="0" aria-label="Lucid Bookmarks"></div>',
  '<div class="vision-bookmarks-popover" role="tooltip" aria-hidden="true">',
  '<div class="vision-bookmarks-popover__head">',
  '<span class="vision-bookmarks-popover__title">Lucid Bookmarks</span>',
  '<span class="vision-bookmarks-popover__legend">what the dream lets you remember</span>',
  "</div>",
  '<p class="vision-bookmarks-popover__warning" hidden></p>',
  '<ul class="vision-bookmarks-popover__list"></ul>',
  "</div>",
  '<p class="vision-bookmarks-sr" aria-live="polite"></p>',
].join("");

function alignWord(align: BookmarkAlign): string {
  if (align === "bright") return "Bright";
  if (align === "dark") return "Dark";
  return "Fear";
}

function relatedTargetOf(event: Event): EventTarget | null {
  const related = (event as { relatedTarget?: EventTarget | null }).relatedTarget;
  return related ?? null;
}

/**
 * Pure description of the bookmarks for a snapshot. Slots are distinct: a
 * short pile never lists the same card twice, and top slots win ties.
 */
function buildBookmarkView(
  snapshot: DreamSnapshot,
  zone: Box | null,
  threat: boolean,
): BookmarkView {
  const visions = snapshot.zones?.visions ?? [];
  const knowledge = snapshot.visionKnowledge ?? { known: {}, topThreat: null };
  const knownMap = knowledge.known ?? {};
  const length = visions.length;

  const slotByIndex = new Map<number, SlotSpec>();
  for (let index = 0; index < Math.min(3, length); index += 1) {
    slotByIndex.set(index, { key: `top-${index + 1}` as SlotKey, label: `Top #${index + 1}` });
  }
  for (let depth = 0; depth < 3; depth += 1) {
    const index = length - 1 - depth;
    if (index < 0) continue;
    if (slotByIndex.has(index)) continue; // distinct slots: top listing wins.
    slotByIndex.set(index, {
      key: `bottom-${depth + 1}` as SlotKey,
      label: `Bottom #${depth + 1}`,
    });
  }

  // Listing order: Top #1..#3, then Bottom #1..#3 (deepest first), deduped.
  const orderedIndices: number[] = [];
  for (let index = 0; index < Math.min(3, length); index += 1) orderedIndices.push(index);
  for (let depth = 0; depth < 3; depth += 1) {
    const index = length - 1 - depth;
    if (index < 0) continue;
    if (!orderedIndices.includes(index)) orderedIndices.push(index);
  }

  const entries: BookmarkEntry[] = orderedIndices.map((index) => {
    const slot = slotByIndex.get(index)!;
    const cardId = visions[index]!;
    const bookmark = knownMap[cardId];
    if (!bookmark) {
      return {
        slot: slot.key,
        slotLabel: slot.label,
        index,
        known: false,
        align: null,
        name: "Unknown Vision",
        alignLabel: "",
        text: `${slot.label}: Unknown Vision`,
      };
    }
    const label = alignWord(bookmark.align);
    return {
      slot: slot.key,
      slotLabel: slot.label,
      index,
      known: true,
      align: bookmark.align,
      name: bookmark.label,
      alignLabel: label,
      text: `${slot.label}: ${bookmark.label} (${label})`,
    };
  });

  const count = Math.min(length, MAX_SLICES);
  const slices: SliceView[] = [];
  const railTop = zone ? zone.y + zone.h + SLICE_TOP_GAP : 0;
  for (let index = 0; index < count; index += 1) {
    let cardIndex: number | null;
    if (length <= MAX_SLICES) cardIndex = index;
    else if (index < 3) cardIndex = index;
    else if (index >= count - 3) cardIndex = length - (count - index);
    else cardIndex = null;

    let slot: SlotKey | null = null;
    let known = false;
    let align: BookmarkAlign | null = null;
    if (cardIndex !== null) {
      const spec = slotByIndex.get(cardIndex);
      if (spec) {
        slot = spec.key;
        const bookmark = knownMap[visions[cardIndex]!];
        if (bookmark) {
          known = true;
          align = bookmark.align;
        }
      }
    }
    slices.push({
      index,
      slot,
      known,
      align,
      threat: cardIndex === 0 && threat,
      x: zone ? zone.x : 0,
      y: railTop + index * SLICE_PITCH,
      w: zone ? zone.w : 0,
    });
  }

  // The bookmark carries the fear's own name, so a Boss Fear is named as itself.
  const threatText = threat ? `${knownMap[visions[0]!]?.label ?? "The fear"} is on top` : "";
  let summary: string;
  if (entries.length === 0) {
    summary = "Lucid Bookmarks. No visions remain in the pile.";
  } else {
    const intro = threat ? `${threatText}. ` : "";
    summary = `Lucid Bookmarks. ${intro}${entries.map((entry) => `${entry.text}.`).join(" ")}`;
  }

  return { entries, slices, summary, knownCount: Object.keys(knownMap).length, threat, threatText };
}

function zoneOf(ctx: SpecLayerContext): Box | null {
  const rect = ctx.board.zoneRect("zVis");
  if (rect) return { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  const element = document.getElementById("zVis");
  if (!element) return null;
  const x = Number.parseFloat(element.style.left);
  const y = Number.parseFloat(element.style.top);
  const w = Number.parseFloat(element.style.width);
  const h = Number.parseFloat(element.style.height);
  if ([x, y, w, h].every((value) => Number.isFinite(value))) return { x, y, w, h };
  const stage = document.getElementById("stage");
  if (stage) {
    const zoneRect = element.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    if (zoneRect.width > 0 || zoneRect.height > 0) {
      return {
        x: zoneRect.left - stageRect.left,
        y: zoneRect.top - stageRect.top,
        w: zoneRect.width,
        h: zoneRect.height,
      };
    }
  }
  return null;
}

function overlayMarkup(): HTMLElement {
  const overlay = document.createElement("div");
  overlay.id = "vision-bookmarks";
  overlay.className = "vision-bookmarks";
  overlay.innerHTML = OVERLAY_MARKUP;
  return overlay;
}

function cacheOverlay(overlay: HTMLElement): void {
  state.overlay = overlay;
  state.rail = overlay.querySelector<HTMLElement>(".vision-bookmarks-rail");
  state.popover = overlay.querySelector<HTMLElement>(".vision-bookmarks-popover");
  state.popoverList = overlay.querySelector<HTMLElement>(".vision-bookmarks-popover__list");
  state.popoverThreat = overlay.querySelector<HTMLElement>(".vision-bookmarks-popover__warning");
  state.sr = overlay.querySelector<HTMLElement>(".vision-bookmarks-sr");
}

/** Make sure the overlay exists inside the current (possibly rebuilt) stage. */
function ensureOverlay(): HTMLElement | null {
  const stage = document.getElementById("stage");
  if (!stage) return null;
  state.stage = stage;
  const existing = state.overlay;
  if (existing && existing.parentElement === stage) return existing;
  const found = stage.querySelector<HTMLElement>("#vision-bookmarks");
  if (found) {
    cacheOverlay(found);
    return found;
  }
  const overlay = overlayMarkup();
  stage.appendChild(overlay);
  cacheOverlay(overlay);
  return overlay;
}

function mountOverlay(): void {
  const stage = document.getElementById("stage");
  if (!stage) return;
  state.stage = stage;
  state.overlay?.remove();
  state.overlay = null;
  state.rail = null;
  state.popover = null;
  state.popoverList = null;
  state.popoverThreat = null;
  state.sr = null;
  const overlay = overlayMarkup();
  stage.appendChild(overlay);
  cacheOverlay(overlay);
}

function setPopoverOpen(open: boolean): void {
  if (!state.popover) return;
  state.open = open;
  state.popover.classList.toggle("is-open", open);
  state.popover.setAttribute("aria-hidden", String(!open));
  state.overlay?.classList.toggle("is-popover-open", open);
}

function isPileTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("#zVis")) return true;
  if (target.closest(".vision-bookmarks")) return true;
  const card = target.closest<HTMLElement>(".card[data-card-id]");
  if (card) {
    const cardId = card.dataset.cardId;
    const visions = state.snapshot?.zones.visions ?? [];
    if (cardId && visions.includes(cardId)) return true;
  }
  return false;
}

function bindStage(ctx: SpecLayerContext): void {
  const stage = document.getElementById("stage");
  if (state.stageTarget === stage && stage) {
    state.stage = stage;
    return;
  }
  detachListeners();
  state.stage = stage;
  state.stageTarget = stage;
  state.ctx = ctx;
  if (!stage) return;
  const add = (type: string, handler: EventListener) => {
    stage.addEventListener(type, handler);
    state.listeners.push({ target: stage, type, handler });
  };
  add("pointerover", handleStagePointerOver);
  add("pointerout", handleStagePointerOut);
  add("pointerleave", handleStageLeave);
  add("focusin", handleStageFocusIn);
  add("focusout", handleStageFocusOut);
}

function detachListeners(): void {
  for (const bound of state.listeners) bound.target.removeEventListener(bound.type, bound.handler);
  state.listeners = [];
  state.stageTarget = null;
}

function handleStagePointerOver(event: Event): void {
  if (isPileTarget(event.target)) setPopoverOpen(true);
  else if ((event as PointerEvent).pointerType === "touch") setPopoverOpen(false);
}

function handleStagePointerOut(event: Event): void {
  // Lifting a finger also "leaves" the pile; a tap keeps the list open until
  // the next tap somewhere else.
  if ((event as PointerEvent).pointerType === "touch") return;
  if (!isPileTarget(relatedTargetOf(event))) setPopoverOpen(false);
}

function handleStageLeave(event: Event): void {
  if ((event as PointerEvent).pointerType === "touch") return;
  setPopoverOpen(false);
}

function handleStageFocusIn(event: Event): void {
  if (isPileTarget(event.target)) setPopoverOpen(true);
  else setPopoverOpen(false);
}

function handleStageFocusOut(event: Event): void {
  if (!isPileTarget(relatedTargetOf(event))) setPopoverOpen(false);
}

function createSliceElement(slice: SliceView): HTMLElement {
  const element = document.createElement("span");
  const classes = ["vision-stack-slice"];
  classes.push(slice.align ? `vision-stack-slice--${slice.align}` : "vision-stack-slice--neutral");
  classes.push(slice.slot ? "vision-stack-slice--slot" : "vision-stack-slice--filler");
  if (slice.known) classes.push("vision-stack-slice--known");
  if (slice.threat) classes.push("vision-stack-slice--threat");
  element.className = classes.join(" ");
  element.dataset.sliceIndex = String(slice.index);
  element.dataset.known = String(slice.known);
  if (slice.slot) element.dataset.slot = slice.slot;
  if (slice.align) element.dataset.align = slice.align;
  if (slice.threat) element.dataset.threat = "true";
  element.setAttribute("aria-hidden", "true");
  return element;
}

function createEntryRow(entry: BookmarkEntry): HTMLLIElement {
  const row = document.createElement("li");
  row.className = "vision-bookmarks-popover__row";
  if (!entry.known) row.classList.add("vision-bookmarks-popover__row--unknown");
  row.dataset.slot = entry.slot;
  row.dataset.known = String(entry.known);
  if (entry.align) row.dataset.align = entry.align;

  const slot = document.createElement("span");
  slot.className = "vision-bookmarks-popover__slot";
  slot.textContent = `${entry.slotLabel}:`;
  const name = document.createElement("span");
  name.className = "vision-bookmarks-popover__name";
  name.textContent = entry.known ? entry.name : "Unknown Vision";
  row.append(slot, " ", name);
  if (entry.known && entry.align) {
    const alignment = document.createElement("span");
    alignment.className = `vision-bookmarks-popover__align vision-bookmarks-popover__align--${entry.align}`;
    alignment.textContent = `(${entry.alignLabel})`;
    row.append(" ", alignment);
  }
  return row;
}

function positionPopover(view: BookmarkView, zone: Box | null): void {
  if (!state.popover) return;
  if (!zone) return;
  const stage = state.stage;
  const stageW =
    stage?.clientWidth || Number.parseFloat(stage?.style.width ?? "") || 0;
  const stageH =
    stage?.clientHeight || Number.parseFloat(stage?.style.height ?? "") || 0;
  const count = view.slices.length;
  let left = zone.x;
  if (stageW > 0) left = Math.min(left, Math.max(6, stageW - POPOVER_ESTIMATE_W - 8));
  left = Math.max(6, left);
  let top = zone.y + zone.h + SLICE_TOP_GAP + count * SLICE_PITCH + 10;
  if (stageH > 0) top = Math.min(top, Math.max(6, stageH - POPOVER_ESTIMATE_H - 6));
  state.popover.style.left = `${Math.round(left)}px`;
  state.popover.style.top = `${Math.round(top)}px`;
}

function positionLabel(view: BookmarkView, zone: Box | null): void {
  const label = document.getElementById("zVisL");
  if (!label || !zone) return;
  const mobile = state.stage?.dataset.layout === "mobile";
  if (view.slices.length > 0 && !mobile) {
    // The slice rail takes the gap below the pile, so the caption slides to
    // the pile's lower-right shoulder where the next lane cannot reach it.
    label.style.left = `${zone.x + zone.w + 10}px`;
    label.style.top = `${zone.y + zone.h + 4}px`;
    state.labelShifted = true;
  } else {
    label.style.left = `${zone.x}px`;
    // On phones the caption covers the pile tile itself (see Board).
    label.style.top = `${mobile ? zone.y : zone.y + zone.h + 26}px`;
    state.labelShifted = false;
  }
}

function renderBookmarks(view: BookmarkView, zone: Box | null): void {
  const overlay = ensureOverlay();
  if (!overlay || !state.rail || !state.popover) return;

  positionLabel(view, zone);

  const rail = state.rail;
  rail.dataset.count = String(view.slices.length);
  rail.dataset.known = String(view.knownCount);
  rail.dataset.threat = String(view.threat);
  rail.setAttribute("aria-label", view.summary);
  if (zone) {
    const mobile = state.stage?.dataset.layout === "mobile";
    rail.style.left = `${zone.x}px`;
    // On the phone rail the slice glints sit on the lower lip of the small
    // pile (instead of pushing the VISIONS label into the locked-room column).
    rail.style.top = mobile
      ? `${Math.max(zone.y + 4, zone.y + zone.h - view.slices.length * SLICE_PITCH - 2)}px`
      : `${zone.y + zone.h + SLICE_TOP_GAP}px`;
    rail.style.width = `${zone.w}px`;
  }
  const fragment = document.createDocumentFragment();
  for (const slice of view.slices) fragment.appendChild(createSliceElement(slice));
  rail.replaceChildren(fragment);

  overlay.dataset.topThreat = String(view.threat);
  overlay.dataset.known = String(view.knownCount);
  overlay.dataset.slices = String(view.slices.length);

  if (state.popoverList) {
    const rows = view.entries.map(createEntryRow);
    if (rows.length === 0) {
      const empty = document.createElement("li");
      empty.className = "vision-bookmarks-popover__empty";
      empty.textContent = "No visions remain in the pile.";
      rows.push(empty);
    }
    state.popoverList.replaceChildren(...rows);
  }
  if (state.popoverThreat) {
    state.popoverThreat.hidden = !view.threat;
    state.popoverThreat.textContent = view.threatText;
  }
  if (state.sr) state.sr.textContent = view.summary;

  state.popover.classList.toggle("is-open", state.open);
  state.popover.setAttribute("aria-hidden", String(!state.open));
  positionPopover(view, zone);
}

function clearScatter(): void {
  if (state.scatterTimer !== null) {
    window.clearTimeout(state.scatterTimer);
    state.scatterTimer = null;
  }
  for (const ghost of state.ghosts) ghost.remove();
  state.ghosts = [];
}

/** Previous tinted glints drift outward and fade to neutral slate. */
function spawnScatter(pending: PendingClear): void {
  clearScatter();
  const overlay = state.overlay;
  if (!overlay || pending.slices.length === 0) return;
  const center = Math.max(0, (pending.count - 1) / 2);
  for (const slice of pending.slices) {
    if (!slice.align) continue;
    const ghost = document.createElement("span");
    ghost.className = [
      "vision-stack-slice",
      "vision-stack-slice--scatter",
      `vision-stack-slice--${slice.align}`,
      slice.threat ? "vision-stack-slice--threat" : "",
    ]
      .filter(Boolean)
      .join(" ");
    ghost.dataset.scatterIndex = String(slice.index);
    ghost.dataset.align = slice.align;
    if (slice.slot) ghost.dataset.slot = slice.slot;
    if (slice.threat) ghost.dataset.threat = "true";
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.left = `${slice.x}px`;
    ghost.style.top = `${slice.y}px`;
    ghost.style.width = `${slice.w}px`;
    const outward = (slice.index - center) * 15 + (slice.index % 2 === 0 ? 6 : -6);
    const fall = 9 + (slice.index % 3) * 6;
    ghost.style.setProperty("--scatter-x", `${Math.round(outward)}px`);
    ghost.style.setProperty("--scatter-y", `${Math.round(fall)}px`);
    overlay.appendChild(ghost);
    state.ghosts.push(ghost);
  }
  if (state.ghosts.length > 0) {
    state.scatterTimer = window.setTimeout(() => {
      state.scatterTimer = null;
      clearScatter();
    }, SCATTER_MS);
  }
}

function teardown(): void {
  clearScatter();
  detachListeners();
  if (state.labelShifted && state.zone) {
    const label = document.getElementById("zVisL");
    if (label) {
      label.style.left = `${state.zone.x}px`;
      const mobile = state.stage?.dataset.layout === "mobile";
      label.style.top = `${state.zone.y + state.zone.h + (mobile ? 15 : 26)}px`;
    }
  }
  state.overlay?.remove();
  state.overlay = null;
  state.rail = null;
  state.popover = null;
  state.popoverList = null;
  state.popoverThreat = null;
  state.sr = null;
  state.stage = null;
  state.snapshot = null;
  state.open = false;
  state.knownCount = 0;
  state.slices = [];
  state.pendingClear = null;
  state.zone = null;
  state.labelShifted = false;
}

const layer: SpecLayer = {
  name: "lucid-bookmarks",

  init(ctx: SpecLayerContext): void {
    teardown();
    state.ctx = ctx;
    bindStage(ctx);
    mountOverlay();
  },

  onReset(ctx: SpecLayerContext): void {
    teardown();
    state.ctx = ctx;
    bindStage(ctx);
    mountOverlay();
  },

  onSync(snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
    state.ctx = ctx;
    state.snapshot = snapshot;
    bindStage(ctx);
    ensureOverlay();
    const zone = zoneOf(ctx);
    state.zone = zone;
    const threat =
      snapshot.visionKnowledge?.topThreat != null &&
      snapshot.visionKnowledge.topThreat === snapshot.zones.visions[0];
    const view = buildBookmarkView(snapshot, zone, threat);

    // A non-empty bookmark set that empties between syncs is a real clear.
    // Keep the previous tinted slices around until the matching shuffle cue
    // arrives (Home settles between its shuffle and the deckShuffle cue).
    if (state.knownCount > 0 && view.knownCount === 0) {
      state.pendingClear = {
        slices: state.slices.filter((slice) => slice.align !== null).map((slice) => ({ ...slice })),
        count: state.slices.length,
      };
    } else if (view.knownCount > 0) {
      state.pendingClear = null;
    }
    state.knownCount = view.knownCount;
    state.slices = view.slices;
    renderBookmarks(view, zone);
  },

  onCue(cue: DreamCue, snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
    if (!state.overlay && !state.ctx) return;
    if (cue.kind !== "deckShuffle") {
      // Any other cue interrupts a pending clear (draws, bans, etc. do not
      // produce the scatter, only the shuffle cue right after a real clear).
      state.pendingClear = null;
      return;
    }
    const pending = state.pendingClear;
    state.pendingClear = null;
    if (!pending || pending.slices.length === 0) return;
    const known = snapshot.visionKnowledge?.known ?? {};
    // Dad's reorder also riffles (deckShuffle) but leaves knowledge in place.
    if (Object.keys(known).length > 0) return;
    state.ctx = ctx;
    if (!state.overlay) ensureOverlay();
    spawnScatter(pending);
    // The rail was already re-rendered neutral by the sync before the cue;
    // keep any open popover honest if the layout moved in the meantime.
    state.snapshot = snapshot;
    const zone = zoneOf(ctx);
    state.zone = zone;
    renderBookmarks(buildBookmarkView(snapshot, zone, false), zone);
  },

  destroy(): void {
    teardown();
    state.ctx = null;
  },
};

export default layer satisfies SpecLayer;
