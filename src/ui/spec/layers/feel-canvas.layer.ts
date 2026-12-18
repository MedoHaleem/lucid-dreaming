import { FEAR_CARD_ID, type DreamCue, type DreamSnapshot } from "../../../game/types";
import {
  clearFeelFx,
  getFeelFx,
  resetFeelFx,
  toFeelRect,
  type FeelPoint,
  type FeelRect,
  type FeelTone,
} from "../../feel-canvas";
import type { SpecLayer, SpecLayerContext } from "../types";

/**
 * Feel-canvas layer — spec §3 DOM/state driver for the pooled overlay.
 *
 * The layer owns no pixels itself: it translates the snapshot and the board's
 * targeting state into geometry for `feel-canvas.ts`:
 *   - board.targetingActorId + board.selectionIds → gold targeting arc from
 *     the ability's top edge, pointer-tracked, snapping to the closest
 *     `.card.cand` within 36px and showing a pulsing celestial reticle;
 *   - hovering an in-scene enemy, the Collapse ability card, or #bEnd →
 *     violet dashed intent tethers from each in-scene enemy to the current
 *     highest-value in-scene allies (N = enemies.length, top N allies);
 *   - FEAR_CARD_ID in the scene → crimson `feel-fear-warn` treatment on #bEnd,
 *     removed when the fear leaves, on reset and on destroy;
 *   - fallback stardust bursts on imagTransmute / angelBanish /
 *     collapseCrumble / fearCrumble. If effects.ts also emits directly through
 *     `getFeelFx().burst()`, identical bursts from the same centre coalesce
 *     within 80ms; call `setCueBurstFallbackEnabled(false)` to disable this
 *     layer's fallback entirely.
 *
 * Fast mode (`?fast=1`) skips every overlay behaviour so deterministic e2e
 * runs stay idle. Reduced motion is enforced inside `feel-canvas.ts` (no
 * canvas is mounted; the static crimson warning still applies).
 */

export interface TetherPair {
  enemyId: string;
  allyId: string;
}

export type TetherHoverIntent = "enemy" | "collapse" | null;

const FEAR_WARN_CLASS = "feel-fear-warn";

/** Pure: does the scene currently hold YOUR WORST FEAR? */
export function fearInScene(snapshot: DreamSnapshot | null): boolean {
  return Boolean(snapshot && snapshot.zones.scene.includes(FEAR_CARD_ID));
}

/**
 * Pure: pair each in-scene enemy (scene order) with the highest-value
 * in-scene allies sorted by current value (descending; ties keep scene order).
 * N = number of enemies, so only the top N allies are tethered; fewer allies
 * simply yields fewer pairs.
 */
export function selectTetherPairs(snapshot: DreamSnapshot): TetherPair[] {
  const scene = snapshot.zones.scene;
  const enemies: string[] = [];
  const allies: Array<{ id: string; value: number; order: number }> = [];
  for (let index = 0; index < scene.length; index += 1) {
    const cardId = scene[index]!;
    const card = snapshot.cards[cardId];
    if (!card) continue;
    if (card.kind === "enemy") {
      enemies.push(cardId);
    } else if (card.kind === "ally") {
      allies.push({ id: cardId, value: card.v, order: index });
    }
  }
  allies.sort((a, b) => b.value - a.value || a.order - b.order);
  const pairCount = Math.min(enemies.length, allies.length);
  const pairs: TetherPair[] = [];
  for (let index = 0; index < pairCount; index += 1) {
    pairs.push({ enemyId: enemies[index]!, allyId: allies[index]!.id });
  }
  return pairs;
}

/**
 * Pure: which hover intent a card represents. Only in-scene enemies and the
 * Collapse ability qualify; an out-of-scene enemy or any other card → null.
 */
export function tetherHoverForCard(
  snapshot: DreamSnapshot | null,
  cardId: string | null,
): TetherHoverIntent {
  if (!snapshot || !cardId) return null;
  const card = snapshot.cards[cardId];
  if (card && card.kind === "enemy" && snapshot.zones.scene.includes(cardId)) return "enemy";
  for (const actor of snapshot.actors) {
    if (actor.id !== cardId) continue;
    return actor.kind === "ability" && actor.key === "collapse" ? "collapse" : null;
  }
  return null;
}

let ctx: SpecLayerContext | null = null;
let snapshot: DreamSnapshot | null = null;
let hoveredCardId: string | null = null;
let endHovered = false;
let pointer: FeelPoint | null = null;
let attached = false;
let warnedButton: HTMLElement | null = null;
let cueBurstFallbackEnabled = true;
let viewportRafId: number | null = null;

/** Turn the layer's onCue burst fallback off when the effects pipeline emits. */
export function setCueBurstFallbackEnabled(enabled: boolean): void {
  cueBurstFallbackEnabled = enabled;
}

function enabled(): boolean {
  return Boolean(ctx && !ctx.getFast());
}

function eventElement(event: Event): Element | null {
  const target = event.target;
  if (!target || typeof (target as Element).closest !== "function") return null;
  return target as Element;
}

function cardInStage(target: Element): HTMLElement | null {
  const card = target.closest<HTMLElement>(".card");
  if (!card || !card.closest("#stage")) return null;
  return card;
}

function isEndTurnTarget(target: Element): boolean {
  return Boolean(target.closest("#bEnd"));
}

function readPointer(event: Event): FeelPoint | null {
  const mouse = event as MouseEvent;
  const x = mouse.clientX;
  const y = mouse.clientY;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

// ── Painted DOM state (warning / targeting / tethers) ────────────────────────

function applyFearWarning(): void {
  if (typeof document === "undefined") return;
  const button = document.getElementById("bEnd");
  const warn = enabled() && fearInScene(snapshot);
  if (warnedButton && warnedButton !== button) {
    warnedButton.classList.remove(FEAR_WARN_CLASS);
    delete warnedButton.dataset.feelFear;
  }
  if (!button) {
    warnedButton = null;
    return;
  }
  button.classList.toggle(FEAR_WARN_CLASS, warn);
  if (warn) button.dataset.feelFear = "true";
  else delete button.dataset.feelFear;
  warnedButton = warn ? button : null;
}

function clearWarning(): void {
  if (typeof document !== "undefined") {
    const stale = document.querySelectorAll<HTMLElement>(`.${FEAR_WARN_CLASS}`);
    for (let index = 0; index < stale.length; index += 1) {
      const node = stale[index]!;
      node.classList.remove(FEAR_WARN_CLASS);
      delete node.dataset.feelFear;
    }
  }
  warnedButton = null;
}

function syncTargeting(): void {
  if (!ctx) return;
  const fx = getFeelFx();
  const selection = ctx.board.selectionIds;
  const actorId = ctx.board.targetingActorId;
  if (!selection || selection.size === 0 || !actorId) {
    fx.setTargeting(null);
    return;
  }
  const sourceRect = toFeelRect(ctx.board.elementFor(actorId));
  if (!sourceRect || (sourceRect.w <= 0 && sourceRect.h <= 0)) {
    fx.setTargeting(null);
    return;
  }

  const candidates: FeelRect[] = [];
  const stage = document.getElementById("stage");
  if (stage) {
    const nodes = stage.querySelectorAll<HTMLElement>(".card.cand");
    for (let index = 0; index < nodes.length; index += 1) {
      const rect = toFeelRect(nodes[index]!);
      if (rect && (rect.w > 0 || rect.h > 0)) candidates.push(rect);
    }
  }
  if (candidates.length === 0) {
    // Fallback for DOM-less/partially rendered states: derive the candidate
    // rectangles from the board selection ids (the same set Board marks .cand).
    for (const id of selection) {
      const rect = toFeelRect(ctx.board.elementFor(id));
      if (rect && (rect.w > 0 || rect.h > 0)) candidates.push(rect);
    }
  }
  fx.setTargeting({ source: sourceRect, candidates, pointer });
}

function syncTethers(): void {
  if (!ctx) return;
  const fx = getFeelFx();
  if (!snapshot) {
    fx.setTethers(null);
    return;
  }
  const intent = endHovered ? "end" : tetherHoverForCard(snapshot, hoveredCardId);
  if (!intent) {
    fx.setTethers(null);
    return;
  }
  const pairs = selectTetherPairs(snapshot);
  const tethers: Array<{ from: FeelRect; to: FeelRect }> = [];
  for (let index = 0; index < pairs.length; index += 1) {
    const pair = pairs[index]!;
    const from = toFeelRect(ctx.board.elementFor(pair.enemyId));
    const to = toFeelRect(ctx.board.elementFor(pair.allyId));
    if (!from || !to) continue;
    if ((from.w <= 0 && from.h <= 0) || (to.w <= 0 && to.h <= 0)) continue;
    tethers.push({ from, to });
  }
  fx.setTethers(tethers);
}

function refresh(): void {
  if (!ctx) return;
  applyFearWarning();
  if (!enabled()) {
    clearFeelFx();
    return;
  }
  syncTargeting();
  syncTethers();
}

// ── Event handlers ───────────────────────────────────────────────────────────

function onPointerOver(event: Event): void {
  if (!enabled()) return;
  const target = eventElement(event);
  if (!target) return;
  if (isEndTurnTarget(target)) {
    if (!endHovered) {
      endHovered = true;
      refresh();
    }
    return;
  }
  const card = cardInStage(target);
  if (!card) return;
  const cardId = card.dataset.cardId ?? null;
  if (cardId !== hoveredCardId) {
    hoveredCardId = cardId;
    refresh();
  }
}

function onPointerOut(event: Event): void {
  if (!enabled()) return;
  const target = eventElement(event);
  if (!target) return;
  const related = (event as MouseEvent).relatedTarget as Element | null;
  if (isEndTurnTarget(target)) {
    if (related && target.closest("#bEnd")?.contains(related)) return;
    if (endHovered) {
      endHovered = false;
      refresh();
    }
    return;
  }
  const card = cardInStage(target);
  if (!card) return;
  if (related && card.contains(related)) return;
  const cardId = card.dataset.cardId ?? null;
  if (cardId && cardId === hoveredCardId) {
    hoveredCardId = null;
    refresh();
  }
}

function onPointerMove(event: Event): void {
  if (!enabled()) return;
  const next = readPointer(event);
  if (!next) return;
  pointer = next;
  getFeelFx().setPointer(next);
}

function onPointerDown(event: Event): void {
  if (!enabled()) return;
  const next = readPointer(event);
  if (!next) return;
  pointer = next;
  getFeelFx().setPointer(next);
}

function onFocusIn(event: Event): void {
  if (!enabled()) return;
  const target = eventElement(event);
  if (!target || !isEndTurnTarget(target) || endHovered) return;
  endHovered = true;
  refresh();
}

function onFocusOut(event: Event): void {
  if (!enabled()) return;
  const target = eventElement(event);
  if (!target || !isEndTurnTarget(target)) return;
  // Keep hover intent while focus moves within the button.
  const related = (event as FocusEvent).relatedTarget as Element | null;
  if (related && target.closest("#bEnd")?.contains(related)) return;
  if (endHovered && document.activeElement !== document.getElementById("bEnd")) {
    endHovered = false;
    refresh();
  }
}

function onWindowBlur(): void {
  hoveredCardId = null;
  endHovered = false;
  pointer = null;
  refresh();
}

function cancelViewportRaf(): void {
  if (viewportRafId !== null) {
    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(viewportRafId);
    viewportRafId = null;
  }
}

function hasActiveGeometry(): boolean {
  if (!ctx || !enabled()) return false;
  const hasTargeting = Boolean(ctx.board.selectionIds?.size && ctx.board.targetingActorId);
  const hasHover = Boolean(endHovered || hoveredCardId);
  return hasTargeting || hasHover;
}

function onViewportChange(): void {
  if (!hasActiveGeometry()) return;
  if (viewportRafId !== null) return;
  const flush = (): void => {
    viewportRafId = null;
    if (!ctx || !enabled()) return;
    if (ctx.board.selectionIds?.size && ctx.board.targetingActorId) syncTargeting();
    if (endHovered || hoveredCardId) syncTethers();
  };
  if (typeof requestAnimationFrame === "function") {
    viewportRafId = requestAnimationFrame(flush);
  } else {
    flush();
  }
}

// ── Listener lifecycle ───────────────────────────────────────────────────────

function attach(): void {
  if (attached || typeof window === "undefined" || typeof document === "undefined") return;
  attached = true;
  document.addEventListener("pointerover", onPointerOver, true);
  document.addEventListener("pointerout", onPointerOut, true);
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("focusout", onFocusOut, true);
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerdown", onPointerDown, { passive: true });
  window.addEventListener("resize", onViewportChange, { passive: true });
  window.addEventListener("scroll", onViewportChange, true);
  window.addEventListener("blur", onWindowBlur);
}

function detach(): void {
  cancelViewportRaf();
  if (!attached || typeof window === "undefined" || typeof document === "undefined") {
    attached = false;
    return;
  }
  attached = false;
  document.removeEventListener("pointerover", onPointerOver, true);
  document.removeEventListener("pointerout", onPointerOut, true);
  document.removeEventListener("focusin", onFocusIn, true);
  document.removeEventListener("focusout", onFocusOut, true);
  window.removeEventListener("pointermove", onPointerMove);
  window.removeEventListener("pointerdown", onPointerDown);
  window.removeEventListener("resize", onViewportChange);
  window.removeEventListener("scroll", onViewportChange, true);
  window.removeEventListener("blur", onWindowBlur);
}

function resetInteraction(): void {
  cancelViewportRaf();
  hoveredCardId = null;
  endHovered = false;
  pointer = null;
}

function burstFromCard(cardId: string, tone: FeelTone, count: number): void {
  if (!ctx) return;
  const rect = toFeelRect(ctx.board.elementFor(cardId));
  if (!rect || (rect.w <= 0 && rect.h <= 0)) return;
  getFeelFx().burst(rect, { tone, count });
}

function emitCueFallback(cue: DreamCue): void {
  if (!cueBurstFallbackEnabled || !enabled()) return;
  switch (cue.kind) {
    case "imagTransmute":
      burstFromCard(cue.cardId, "gold", 16);
      break;
    case "angelBanish":
      burstFromCard(cue.cardId, "lavender", 16);
      break;
    case "collapseCrumble":
      for (const cardId of cue.cardIds) burstFromCard(cardId, "lavender", 12);
      break;
    case "fearCrumble":
      burstFromCard(cue.cardId, "lavender", 24);
      break;
    default:
      break;
  }
}

const feelCanvasLayer: SpecLayer = {
  name: "feel-canvas",

  init(nextCtx: SpecLayerContext): void {
    detach();
    resetInteraction();
    ctx = nextCtx;
    snapshot = nextCtx.getSnapshot() ?? null;
    clearWarning();
    clearFeelFx();
    if (!enabled()) return;
    attach();
    refresh();
  },

  onReset(nextCtx: SpecLayerContext): void {
    ctx = nextCtx;
    snapshot = null;
    resetInteraction();
    clearWarning();
    clearFeelFx();
  },

  onSync(nextSnapshot: DreamSnapshot, nextCtx: SpecLayerContext): void {
    ctx = nextCtx;
    snapshot = nextSnapshot;
    if (hoveredCardId && !nextSnapshot.cards[hoveredCardId] && !nextSnapshot.actors.some((a) => a.id === hoveredCardId)) {
      hoveredCardId = null;
    }
    refresh();
  },

  onCue(cue: DreamCue, nextSnapshot: DreamSnapshot, nextCtx: SpecLayerContext): void {
    ctx = nextCtx;
    snapshot = nextSnapshot;
    refresh();
    emitCueFallback(cue);
  },

  destroy(): void {
    detach();
    clearWarning();
    resetInteraction();
    snapshot = null;
    ctx = null;
    resetFeelFx();
  },
};

export default feelCanvasLayer;
