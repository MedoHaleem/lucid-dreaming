import { computeEndTurnPreview } from "../../../game/preview";
import type { EndTurnPreview } from "../../../game/preview";
import type { DreamCue, DreamSnapshot } from "../../../game/types";
import type { SpecLayer, SpecLayerContext } from "../types";

/**
 * Phase 2.1 — end-turn consequence preview and worst-fear ("Jolt Awake") warning.
 *
 * Presentation-only spec layer: hovering, focusing or long-pressing #bEnd asks
 * the pure `computeEndTurnPreview(snapshot)` selector what the current board is
 * about to do and paints the answer inside #stage. Nothing here touches the
 * Dream, its zones or the snapshot; every node and class this layer adds is
 * removed on leave / blur / click / sync / reset / cue / destroy.
 */

const LONG_PRESS_MS = 450;
const HEARTBEAT_THROTTLE_MS = 500;
const END_LABEL = "End turn";
const FEAR_LABEL = "Jolt Awake";
const TOY_STORE_PROJECTED_NOTE = "Projected — dark cards resolve first";
const PREVIEW_NODE_SELECTOR = [
  ".preview-exec-badge",
  "#tactical-overlay-svg",
  ".preview-location-pill",
  ".toystore-held-pin-badge",
  ".eyelid-vignette",
  ".tactical-preview-sr",
].join(", ");

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** T3 (audio) exposes this optionally; the layer stays decoupled from that ticket. */
interface HeartbeatAudio {
  playProcedural?: (name: string) => void;
}

/**
 * Card geometry in stage pixels. A real browser gives us viewport rects; a
 * headless DOM (happy-dom) has no layout, so fall back to the inline translate
 * and size that Board writes on every card element.
 */
function boxOf(element: HTMLElement, originX: number, originY: number): Box | null {
  const rect = element.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    return { x: rect.left - originX, y: rect.top - originY, w: rect.width, h: rect.height };
  }
  const transform = element.style.transform ?? "";
  const translated = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/.exec(transform);
  const width = Number.parseFloat(element.style.width);
  const height = Number.parseFloat(element.style.height);
  if (
    !translated ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }
  const scaleMatch = /scale\(\s*(-?[\d.]+)\s*\)/.exec(transform);
  const scale = scaleMatch ? Number.parseFloat(scaleMatch[1]!) : 1;
  if (!Number.isFinite(scale) || scale <= 0) return null;
  // Board's transform-origin is 50% 60%; only a spotlighted card is scaled, and
  // spotlighting forces a sync (which clears this preview), so scale is normally 1.
  return {
    x: Number.parseFloat(translated[1]!) - ((scale - 1) * width) / 2,
    y: Number.parseFloat(translated[2]!) - ((scale - 1) * height) * 0.6,
    w: width * scale,
    h: height * scale,
  };
}

/**
 * Quadratic threat arc from the source card's centre-bottom to the target
 * card's centre-top, bowing above the scene lane so opposing pairs stay legible.
 */
function quadraticArc(from: Box, to: Box): string {
  const startX = from.x + from.w / 2;
  const startY = from.y + from.h;
  const endX = to.x + to.w / 2;
  const endY = to.y;
  const dx = endX - startX;
  const lift = Math.max(18, Math.min(64, Math.abs(dx) * 0.18));
  const controlX = startX + dx / 2;
  const controlY = Math.min(startY, endY) - lift;
  const coord = (value: number): string => value.toFixed(1);
  return `M ${coord(startX)} ${coord(startY)} Q ${coord(controlX)} ${coord(controlY)} ${coord(endX)} ${coord(endY)}`;
}

/**
 * `"Round 1/2 — Stays"`, `"Round 2/2 → Memory"` or
 * `"Round 1/2 → Banished"` derived from the pure preview.
 */
function locationPillLabel(preview: EndTurnPreview): string | null {
  if (preview.locationId === null || preview.locTransition === "NONE") return null;
  const round = Math.max(1, preview.locationRound);
  if (preview.locTransition === "STAY_ROUND_2") return `Round ${round}/2 — Stays`;
  if (preview.locTransition === "DRIFT_TO_MEMORY") return `Round ${round}/2 → Memory`;
  return `Round ${round}/2 → Banished`;
}

/** Visually-hidden live-region text: the overlays above are all aria-hidden. */
function previewSummaryText(preview: EndTurnPreview, snapshot: DreamSnapshot): string {
  const parts: string[] = [];
  if (preview.executionOrder.length === 0) {
    parts.push("No dark cards will act.");
  } else {
    const order = preview.executionOrder
      .map((entry) => `${entry.step}. ${snapshot.cards[entry.uid]?.name ?? entry.uid}`)
      .join("; ");
    parts.push(`Dark resolution order: ${order}.`);
  }
  parts.push(
    `${preview.threatArcs.length} threat ${preview.threatArcs.length === 1 ? "arc" : "arcs"}.`,
  );
  const pillLabel = locationPillLabel(preview);
  parts.push(pillLabel ? `Location: ${pillLabel}.` : "No active location.");
  if (preview.heldByToyStoreUid !== null) {
    const heldName =
      snapshot.cards[preview.heldByToyStoreUid]?.name ?? preview.heldByToyStoreUid;
    parts.push(
      preview.heldByToyStoreProjected
        ? `Toy Store: ${heldName} — Held by Toy Store into Round 2. ${TOY_STORE_PROJECTED_NOTE}.`
        : `Toy Store: ${heldName} — Held by Toy Store into Round 2.`,
    );
  }
  if (preview.fearInScene) parts.push("Jolt Awake: YOUR WORST FEAR is in the scene.");
  return parts.join(" ");
}

export function createTacticalPreviewLayer(): SpecLayer {
  let ctx: SpecLayerContext | null = null;
  let button: HTMLButtonElement | null = null;
  let previewing = false;
  let longPressTimer: number | null = null;
  let warningActive = false;
  let lastHeartbeatAt = Number.NEGATIVE_INFINITY;
  let badges: HTMLElement[] = [];
  let pills: HTMLElement[] = [];
  let pinBadges: HTMLElement[] = [];
  let pinnedCards: HTMLElement[] = [];
  let svg: SVGSVGElement | null = null;
  let eyelid: HTMLElement | null = null;
  let srSummary: HTMLElement | null = null;

  // ── DOM cleanup ────────────────────────────────────────────────────────────

  function cancelLongPress(): void {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function clearPreviewDom(): void {
    for (const badge of badges) badge.remove();
    badges = [];
    if (svg) {
      svg.remove();
      svg = null;
    }
    for (const pill of pills) pill.remove();
    pills = [];
    for (const pin of pinBadges) pin.remove();
    pinBadges = [];
    for (const card of pinnedCards) {
      card.classList.remove("toystore-held-pin");
      delete card.dataset.projected;
      if (card.title === TOY_STORE_PROJECTED_NOTE) card.removeAttribute("title");
    }
    pinnedCards = [];
    if (eyelid) {
      eyelid.remove();
      eyelid = null;
    }
    if (srSummary) {
      srSummary.remove();
      srSummary = null;
    }
    // Defensive sweep: `Board.resetView()` can rebuild #stage outside this layer.
    document.querySelectorAll(PREVIEW_NODE_SELECTOR).forEach((node) => node.remove());
    document
      .querySelectorAll<HTMLElement>(".card.toystore-held-pin")
      .forEach((card) => {
        card.classList.remove("toystore-held-pin");
        delete card.dataset.projected;
        if (card.title === TOY_STORE_PROJECTED_NOTE) card.removeAttribute("title");
      });
  }

  function hidePreview(): void {
    cancelLongPress();
    previewing = false;
    clearPreviewDom();
  }

  // ── Fear warning (persists without hover) ───────────────────────────────────

  function clearWarningOn(target: HTMLButtonElement | null): void {
    if (
      target &&
      (warningActive ||
        target.classList.contains("btn-fear-warning") ||
        target.textContent?.trim() === FEAR_LABEL)
    ) {
      target.textContent = END_LABEL;
      target.classList.remove("btn-fear-warning");
    }
    warningActive = false;
  }

  function applyFearWarning(fear: boolean): void {
    const target = ensureButton();
    if (!target) {
      warningActive = false;
      return;
    }
    if (fear) {
      if (target.textContent !== FEAR_LABEL) target.textContent = FEAR_LABEL;
      target.classList.add("btn-fear-warning");
      warningActive = true;
    } else {
      clearWarningOn(target);
    }
  }

  // ── Preview geometry / rendering ────────────────────────────────────────────

  function findCard(uid: string): HTMLElement | null {
    const fromBoard = ctx?.board.elementFor(uid);
    if (fromBoard) return fromBoard;
    const stage = document.getElementById("stage");
    if (!stage) return null;
    for (const card of stage.querySelectorAll<HTMLElement>(".card[data-card-id]")) {
      if (card.dataset.cardId === uid) return card;
    }
    return null;
  }

  function mountEyelid(): void {
    if (eyelid) return;
    const host = document.getElementById("app-root") ?? document.body;
    if (!host) return;
    const overlay = document.createElement("div");
    overlay.className = "eyelid-vignette";
    overlay.setAttribute("aria-hidden", "true");
    host.appendChild(overlay);
    eyelid = overlay;
  }

  function pulseHeartbeat(): void {
    if (!ctx) return;
    const now = Date.now();
    if (now - lastHeartbeatAt < HEARTBEAT_THROTTLE_MS) return;
    lastHeartbeatAt = now;
    const audio = ctx.audio as unknown as HeartbeatAudio | undefined;
    try {
      audio?.playProcedural?.("fearHeartbeat");
    } catch {
      // Audio is strictly optional; a synth failure must never block the preview.
    }
  }

  function renderPreview(preview: EndTurnPreview, snapshot: DreamSnapshot): void {
    const stage = document.getElementById("stage");
    if (!stage) return;

    // 1. Execution order badges on the dark resolvers that will act.
    for (const entry of preview.executionOrder) {
      const card = findCard(entry.uid);
      if (!card) continue;
      const badge = document.createElement("span");
      badge.className = "preview-exec-badge";
      badge.textContent = String(entry.step);
      badge.setAttribute("aria-hidden", "true");
      badge.dataset.previewStep = String(entry.step);
      badge.dataset.previewUid = entry.uid;
      card.appendChild(badge);
      badges.push(badge);
    }

    // 2. SVG threat layer: one quadratic arc for every possible victim pair.
    if (preview.threatArcs.length > 0) {
      const stageRect = stage.getBoundingClientRect();
      const originX = stageRect.left + (stage.clientLeft || 0);
      const originY = stageRect.top + (stage.clientTop || 0);
      const width =
        stage.clientWidth ||
        Number.parseFloat(stage.style.width) ||
        Math.round(stageRect.width) ||
        760;
      const height =
        stage.clientHeight ||
        Number.parseFloat(stage.style.height) ||
        Math.round(stageRect.height) ||
        580;
      // The HTML parser puts this <svg> in the SVG namespace; taking the
      // namespace from the node avoids baking an http URL into the release.
      const template = document.createElement("template");
      template.innerHTML = '<svg id="tactical-overlay-svg"></svg>';
      const overlay = template.content.firstElementChild as SVGSVGElement | null;
      if (overlay) {
        overlay.setAttribute("width", String(width));
        overlay.setAttribute("height", String(height));
        overlay.setAttribute("viewBox", `0 0 ${width} ${height}`);
        overlay.setAttribute("preserveAspectRatio", "none");
        overlay.setAttribute("aria-hidden", "true");
        overlay.setAttribute("focusable", "false");
        stage.appendChild(overlay);
        const namespace = overlay.namespaceURI ?? "";
        for (const arc of preview.threatArcs) {
          const fromElement = findCard(arc.fromUid);
          const toElement = findCard(arc.toUid);
          if (!fromElement || !toElement) continue;
          const fromBox = boxOf(fromElement, originX, originY);
          const toBox = boxOf(toElement, originX, originY);
          if (!fromBox || !toBox) continue;
          const kind = arc.kind === "corrupt-risk" ? "corrupt" : "shove";
          const path = document.createElementNS(namespace, "path") as SVGPathElement;
          path.setAttribute(
            "class",
            `threat-arc threat-arc--${kind}${arc.probabilistic ? " threat-arc--probabilistic" : ""}`,
          );
          path.setAttribute("d", quadraticArc(fromBox, toBox));
          path.setAttribute("fill", "none");
          path.setAttribute("stroke", "rgba(244, 63, 94, 0.65)");
          path.setAttribute("stroke-width", "2");
          path.setAttribute("stroke-linecap", "round");
          if (arc.probabilistic) path.setAttribute("stroke-dasharray", "5 5");
          path.setAttribute("data-from-uid", arc.fromUid);
          path.setAttribute("data-to-uid", arc.toUid);
          path.setAttribute("data-arc-kind", arc.kind);
          overlay.appendChild(path);
        }
        svg = overlay;
      }
    }

    // 3. Location round status pill, anchored to the active location card.
    const pillLabel = locationPillLabel(preview);
    if (pillLabel !== null && preview.locationId !== null) {
      const location = findCard(preview.locationId);
      if (location) {
        const pill = document.createElement("span");
        pill.className = "preview-location-pill";
        pill.setAttribute("aria-hidden", "true");
        pill.dataset.locTransition = preview.locTransition;
        pill.dataset.locationRound = String(preview.locationRound);
        pill.textContent = pillLabel;
        if (preview.locTransition === "DRIFT_TO_MEMORY") {
          pill.classList.add("preview-location-pill--drift");
        } else if (preview.locTransition === "BANISHED_BY_NEIGHBOR") {
          pill.classList.add("preview-location-pill--banished");
        }
        location.appendChild(pill);
        pills.push(pill);
      }
    }

    // 4. Toy Store keeps its highest bright card into round two.
    if (preview.heldByToyStoreUid !== null) {
      const held = findCard(preview.heldByToyStoreUid);
      if (held) {
        held.classList.add("toystore-held-pin");
        pinnedCards.push(held);
        const pin = document.createElement("span");
        pin.className = "toystore-held-pin-badge";
        pin.setAttribute("aria-hidden", "true");
        pin.textContent = "Held by Toy Store";
        if (preview.heldByToyStoreProjected) {
          held.dataset.projected = "true";
          pin.dataset.projected = "true";
          pin.title = TOY_STORE_PROJECTED_NOTE;
          pin.setAttribute("aria-label", `Held by Toy Store. ${TOY_STORE_PROJECTED_NOTE}.`);
          held.title = TOY_STORE_PROJECTED_NOTE;
        }
        held.appendChild(pin);
        pinBadges.push(pin);
      }
    }

    // 5. One quiet live region speaks the whole preview; the visual overlays
    // above stay decorative and aria-hidden.
    const summary = document.createElement("p");
    summary.className = "tactical-preview-sr";
    summary.setAttribute("role", "status");
    summary.setAttribute("aria-live", "polite");
    summary.textContent = previewSummaryText(preview, snapshot);
    stage.appendChild(summary);
    srSummary = summary;
  }

  function showPreview(): void {
    const target = ensureButton();
    if (!ctx || !target || target.disabled) {
      if (previewing) hidePreview();
      return;
    }
    const snapshot = ctx.getSnapshot();
    if (!snapshot) {
      hidePreview();
      return;
    }
    // The selector is pure; rebuilding from scratch keeps repeated show() calls
    // idempotent even if the board changed without a sync in between.
    const preview = computeEndTurnPreview(snapshot);
    clearPreviewDom();
    previewing = true;
    applyFearWarning(preview.fearInScene);
    renderPreview(preview, snapshot);
    if (preview.fearInScene) {
      mountEyelid();
      pulseHeartbeat();
    }
  }

  // ── #bEnd listeners ─────────────────────────────────────────────────────────

  function onMouseEnter(): void {
    showPreview();
  }

  function onMouseLeave(): void {
    hidePreview();
  }

  function onFocus(): void {
    showPreview();
  }

  function onBlur(): void {
    hidePreview();
  }

  function onPointerDown(event: Event): void {
    const buttonIndex = (event as MouseEvent).button;
    if (typeof buttonIndex === "number" && buttonIndex !== 0) return;
    cancelLongPress();
    longPressTimer = window.setTimeout(() => {
      longPressTimer = null;
      showPreview();
    }, LONG_PRESS_MS);
  }

  function onPointerEnd(): void {
    hidePreview();
  }

  function onClick(): void {
    hidePreview();
  }

  function onKeyDown(event: Event): void {
    if ((event as KeyboardEvent).key === "Escape") hidePreview();
  }

  function onContextMenu(event: Event): void {
    if (previewing || longPressTimer !== null) event.preventDefault();
  }

  function attach(target: HTMLButtonElement): void {
    target.addEventListener("mouseenter", onMouseEnter);
    target.addEventListener("mouseleave", onMouseLeave);
    target.addEventListener("focus", onFocus);
    target.addEventListener("blur", onBlur);
    target.addEventListener("pointerdown", onPointerDown);
    target.addEventListener("pointerup", onPointerEnd);
    target.addEventListener("pointercancel", onPointerEnd);
    target.addEventListener("pointerleave", onPointerEnd);
    target.addEventListener("click", onClick);
    target.addEventListener("keydown", onKeyDown);
    target.addEventListener("contextmenu", onContextMenu);
  }

  function detach(target: HTMLButtonElement): void {
    target.removeEventListener("mouseenter", onMouseEnter);
    target.removeEventListener("mouseleave", onMouseLeave);
    target.removeEventListener("focus", onFocus);
    target.removeEventListener("blur", onBlur);
    target.removeEventListener("pointerdown", onPointerDown);
    target.removeEventListener("pointerup", onPointerEnd);
    target.removeEventListener("pointercancel", onPointerEnd);
    target.removeEventListener("pointerleave", onPointerEnd);
    target.removeEventListener("click", onClick);
    target.removeEventListener("keydown", onKeyDown);
    target.removeEventListener("contextmenu", onContextMenu);
  }

  /** Resolve #bEnd eagerly at init/sync/reset and lazily if it appears later. */
  function ensureButton(): HTMLButtonElement | null {
    const current = document.getElementById("bEnd") as HTMLButtonElement | null;
    if (current === button) return button;
    if (button) detach(button);
    button = current;
    if (button) attach(button);
    return button;
  }

  function teardown(): void {
    cancelLongPress();
    previewing = false;
    clearPreviewDom();
    clearWarningOn(button);
    if (button) detach(button);
    button = null;
    ctx = null;
    warningActive = false;
    lastHeartbeatAt = Number.NEGATIVE_INFINITY;
  }

  return {
    name: "tactical-preview",

    init(nextCtx: SpecLayerContext): void {
      teardown();
      ctx = nextCtx;
      ensureButton();
      const snapshot = ctx.getSnapshot();
      if (snapshot) applyFearWarning(computeEndTurnPreview(snapshot).fearInScene);
    },

    onReset(nextCtx: SpecLayerContext): void {
      ctx = nextCtx;
      ensureButton();
      hidePreview();
      applyFearWarning(false);
    },

    onSync(snapshot: DreamSnapshot, nextCtx: SpecLayerContext): void {
      ctx = nextCtx;
      ensureButton();
      // A sync means the board (selection, flow, round) changed under any open
      // preview: clear it, then re-derive the persistent fear warning.
      hidePreview();
      applyFearWarning(computeEndTurnPreview(snapshot).fearInScene);
    },

    onCue(_cue: DreamCue, snapshot: DreamSnapshot, nextCtx: SpecLayerContext): void {
      ctx = nextCtx;
      ensureButton();
      // A cue means the board is animating a resolution: drop any open preview
      // and rebuild the persistent warning from the snapshot handed with the cue.
      hidePreview();
      applyFearWarning(computeEndTurnPreview(snapshot).fearInScene);
    },

    destroy(): void {
      teardown();
    },
  };
}

const layer = createTacticalPreviewLayer();
export default layer satisfies SpecLayer;
