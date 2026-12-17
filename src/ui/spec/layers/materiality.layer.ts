import type { ActorView, CardView, DreamSnapshot } from "../../../game/types";
import { FEAR_CARD_ID } from "../../../game/types";
import type { SpecLayer, SpecLayerContext } from "../types";

/**
 * Phase 3 — card materiality (spec §3.1–3.3).
 *
 * A self-contained presentation layer that:
 *  - tilts the hovered face-up card through `--px/--py/--rx/--ry` custom
 *    properties (the Board's inline `.card` transform is never touched; CSS
 *    only tilts `.card > .in` while `.is-tilting` is present),
 *  - classifies each card's current alignment (bright / dark / fear) and
 *    upgraded / resting actor states on every sync,
 *  - narrates value changes with an original-value ghost and cause pills,
 *  - escalates the worst fear's void across appearances 1 → 2 → 3,
 *  - adds reading-friendly rest eyes / pills and an awake pip.
 *
 * Everything here is read-only with respect to the snapshot: overlays are
 * decorative, aria-hidden, pointer-transparent DOM appended after Board.sync.
 */

const TILT_MAX_DEGREES = 14; // ±7deg around the card centre
const DARK_TILT_AMPLITUDE = 0.65;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

interface PendingMove {
  target: EventTarget | null;
  clientX: number;
  clientY: number;
}

type FearStage = 1 | 2 | 3;
type AlignmentKind = "bright" | "dark" | "fear" | null;
type AlterationPillKind = "pacified" | "drained" | "transmuted";

interface AlterationPill {
  kind: AlterationPillKind;
  text: string;
}

interface ValueOverlayModel {
  origV: number | null;
  pills: AlterationPill[];
}

// ── Pointer tilt state (module-scoped: the layer is a singleton) ─────────────

let stageElement: HTMLElement | null = null;
let activeCard: HTMLElement | null = null;
let pendingMove: PendingMove | null = null;
let frameQueued = false;
let frameHandle: number | null = null;
let frameUsesRaf = false;
let reducedMotion = false;
let motionQuery: MediaQueryList | null = null;
let motionHandler: ((event: MediaQueryListEvent) => void) | null = null;

// ── Small DOM helpers ────────────────────────────────────────────────────────

function findStage(ctx: SpecLayerContext): HTMLElement | null {
  return ctx.root.querySelector<HTMLElement>("#stage") ?? document.getElementById("stage");
}

function directChildWithClass(parent: HTMLElement, className: string): HTMLElement | null {
  for (const child of Array.from(parent.children)) {
    if (child.classList.contains(className)) return child as HTMLElement;
  }
  return null;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

// ── Reduced motion ───────────────────────────────────────────────────────────

function readReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia(REDUCED_MOTION_QUERY).matches;
  } catch {
    return false;
  }
}

function unwatchReducedMotion(): void {
  if (motionQuery && motionHandler) {
    if (typeof motionQuery.removeEventListener === "function") {
      motionQuery.removeEventListener("change", motionHandler);
    } else if (typeof motionQuery.removeListener === "function") {
      motionQuery.removeListener(motionHandler);
    }
  }
  motionQuery = null;
  motionHandler = null;
}

function watchReducedMotion(): void {
  unwatchReducedMotion();
  reducedMotion = readReducedMotion();
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
  try {
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    motionQuery = query;
    motionHandler = (event: MediaQueryListEvent): void => {
      reducedMotion = event.matches;
      if (reducedMotion) resetPointerState();
    };
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", motionHandler);
    } else if (typeof query.addListener === "function") {
      query.addListener(motionHandler);
    }
  } catch {
    motionQuery = null;
    motionHandler = null;
  }
}

// ── Tilt frame scheduling ───────────────────────────────────────────────────

function cancelScheduledFrame(): void {
  pendingMove = null;
  if (!frameQueued) return;
  frameQueued = false;
  if (frameHandle !== null) {
    if (frameUsesRaf) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameHandle);
    } else {
      clearTimeout(frameHandle);
    }
  }
  frameHandle = null;
}

function scheduleFrame(): void {
  if (frameQueued) return;
  frameQueued = true;
  const run = (): void => {
    frameQueued = false;
    frameHandle = null;
    const move = pendingMove;
    pendingMove = null;
    if (move) applyPointerMove(move);
  };
  try {
    if (typeof requestAnimationFrame === "function") {
      frameUsesRaf = true;
      frameHandle = requestAnimationFrame(run);
    } else {
      frameUsesRaf = false;
      frameHandle = setTimeout(run, 16) as unknown as number;
    }
  } catch {
    frameQueued = false;
    frameHandle = null;
    run();
  }
}

function clearActiveTilt(): void {
  const card = activeCard;
  activeCard = null;
  if (!card) return;
  card.classList.remove("is-tilting");
  card.style.removeProperty("--px");
  card.style.removeProperty("--py");
  card.style.removeProperty("--rx");
  card.style.removeProperty("--ry");
}

function resetPointerState(): void {
  cancelScheduledFrame();
  clearActiveTilt();
}

function applyPointerMove(move: PendingMove): void {
  if (reducedMotion || readReducedMotion()) {
    clearActiveTilt();
    return;
  }
  const stage = stageElement;
  if (!stage) return;

  const target = move.target;
  const candidate =
    target && typeof (target as Element).closest === "function"
      ? (target as Element).closest<HTMLElement>(".card")
      : null;
  const next =
    candidate &&
    stage.contains(candidate) &&
    !candidate.classList.contains("static") &&
    !candidate.classList.contains("down")
      ? candidate
      : null;

  if (next !== activeCard) {
    clearActiveTilt();
    activeCard = next;
  }
  const card = activeCard;
  if (!card) return;

  const rect = card.getBoundingClientRect();
  if (!(rect.width > 0) || !(rect.height > 0)) {
    clearActiveTilt();
    return;
  }

  const px = clamp01((move.clientX - rect.left) / rect.width);
  const py = clamp01((move.clientY - rect.top) / rect.height);
  // Dark cards are matte light-absorbing surfaces, so they answer the pointer
  // with a lower tilt amplitude (0.65×); their alignment class is set on sync.
  const amplitude = card.classList.contains("card--dark") ? DARK_TILT_AMPLITUDE : 1;
  const rotX = (0.5 - py) * TILT_MAX_DEGREES * amplitude;
  const rotY = (px - 0.5) * TILT_MAX_DEGREES * amplitude;

  card.style.setProperty("--px", `${(px * 100).toFixed(1)}%`);
  card.style.setProperty("--py", `${(py * 100).toFixed(1)}%`);
  card.style.setProperty("--rx", `${rotX.toFixed(2)}deg`);
  card.style.setProperty("--ry", `${rotY.toFixed(2)}deg`);
  card.classList.add("is-tilting");
}

function handlePointerMove(event: Event): void {
  if (reducedMotion || readReducedMotion()) {
    resetPointerState();
    return;
  }
  const pointer = event as PointerEvent;
  pendingMove = {
    target: pointer.target,
    clientX: pointer.clientX,
    clientY: pointer.clientY,
  };
  scheduleFrame();
}

function handlePointerLeave(): void {
  // A `pointerleave` on the stage itself is the browser's guarantee that the
  // pointer has left every board card, so the tilt can reset immediately.
  resetPointerState();
}

function attachStage(stage: HTMLElement): void {
  if (stageElement === stage) return;
  detachStage();
  stageElement = stage;
  stage.addEventListener("pointermove", handlePointerMove);
  stage.addEventListener("pointerleave", handlePointerLeave);
}

function detachStage(): void {
  if (!stageElement) return;
  stageElement.removeEventListener("pointermove", handlePointerMove);
  stageElement.removeEventListener("pointerleave", handlePointerLeave);
  stageElement = null;
}

// ── Alignment, actor and fear classification ─────────────────────────────────

function alignmentFor(card: CardView | undefined): AlignmentKind {
  if (!card) return null;
  if (card.kind === "fear") return "fear";
  if (card.kind === "ally" || card.kind === "bmem") return "bright";
  if (card.kind === "enemy" || card.kind === "dmem") return "dark";
  if (card.kind === "loc") {
    if (card.tone === "b") return "bright";
    if (card.tone === "d") return "dark";
  }
  return null;
}

function fearInScene(snapshot: DreamSnapshot): boolean {
  return snapshot.zones.scene.some(
    (cardId) => cardId === FEAR_CARD_ID || snapshot.cards[cardId]?.kind === "fear",
  );
}

function stageForTier(tier: number): FearStage {
  if (tier >= 3) return 3;
  if (tier >= 2) return 2;
  return 1;
}

function stageForValue(value: number): FearStage {
  if (value >= 15) return 3;
  if (value >= 13) return 2;
  return 1;
}

function fearStageFor(snapshot: DreamSnapshot, card: CardView | undefined): FearStage {
  // Appearances are authoritative while the fear is live; fall back to the
  // printed weight (11 → 13 → 15) for snapshots where only the value is set.
  if (snapshot.fear.appearances > 0) return stageForTier(Math.round(snapshot.fear.appearances));
  return stageForValue(card?.v ?? 11);
}

// ── Decorative markup ────────────────────────────────────────────────────────

const CLOSED_EYE_SVG =
  '<svg class="actor-eye-svg actor-eye-svg--closed" viewBox="0 0 32 20" aria-hidden="true" focusable="false">' +
  '<path d="M4 6.2c3.6 6.2 8 9.2 12 9.2s8.4-3 12-9.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
  '<path d="M8.2 13.9 6.4 17M14 16.3l-.9 3M20 16.3l.9 3M25.8 13.9l1.8 3.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
  "</svg>";

const HALF_OPEN_EYE_SVG =
  '<svg class="actor-eye-svg actor-eye-svg--half" viewBox="0 0 32 20" aria-hidden="true" focusable="false">' +
  '<path d="M3.6 9.6C7.2 4.6 11.3 2.4 16 2.4s8.8 2.2 12.4 7.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
  '<path d="M5.4 10.4h21.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
  '<path d="M8.4 11.5c2.2 3.4 4.7 5 7.6 5s5.4-1.6 7.6-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
  '<circle cx="16" cy="14.1" r="2.5" fill="currentColor"/>' +
  '<path d="M5 7.4 3 4.6M27 7.4l2-2.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
  "</svg>";

const READY_PIP_SVG =
  '<svg class="actor-ready-star" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
  '<path d="M12 2.2l2.8 6.2 6.7.7-5 4.4 1.4 6.6L12 16.6l-5.9 3.5 1.4-6.6-5-4.4 6.7-.7z" fill="currentColor"/>' +
  '<circle cx="12" cy="11.5" r="1.7" fill="rgba(44, 26, 7, 0.66)"/>' +
  "</svg>";

const FEAR_FRACTURE_PATHS: readonly string[] = [
  "M98 5 L84 32 L94 52 L72 79 L80 102 L56 129 L45 153 L51 179",
  "M84 32 L60 43 L43 35 L23 46 L8 42",
  "M72 79 L47 72 L27 82 L11 75",
  "M80 102 L102 112 L111 131 L99 147",
  "M56 129 L34 120 L15 127",
  "M94 52 L113 46 L119 29",
  "M60 43 L63 27 L53 17",
];

const FEAR_OVERLAY_INNER =
  '<div class="fear-void-core" aria-hidden="true"></div>' +
  '<svg class="fear-fracture-overlay" viewBox="0 0 120 180" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
  FEAR_FRACTURE_PATHS.map(
    (d, index) =>
      `<path class="fear-fracture-line${index === 0 ? " fear-fracture-line--deep" : ""}" d="${d}" vector-effect="non-scaling-stroke"/>`,
  ).join("") +
  "</svg>";

function actorStatusMarkup(tier: 1 | 2): string {
  const eye = tier === 2 ? CLOSED_EYE_SVG : HALF_OPEN_EYE_SVG;
  const label = tier === 2 ? "Rests 2" : "Wakes Next";
  return (
    `<span class="actor-eye" aria-hidden="true">${eye}</span>` +
    `<span class="actor-rest-pill" aria-hidden="true">${label}</span>`
  );
}

function valueOverlayMarkup(model: ValueOverlayModel): string {
  const ghost =
    model.origV !== null
      ? `<span class="val-orig-ghost" aria-hidden="true" data-orig-v="${model.origV}">${model.origV}</span>`
      : "";
  const pills = model.pills.length
    ? `<div class="material-pills" aria-hidden="true">${model.pills
        .map(
          (pill) =>
            `<span class="material-pill material-pill--${pill.kind}" aria-hidden="true">${pill.text}</span>`,
        )
        .join("")}</div>`
    : "";
  return ghost + pills;
}

function valueOverlayFor(card: CardView | undefined): ValueOverlayModel | null {
  if (!card) return null;
  const pills: AlterationPill[] = [];
  if (card.altered.pacified) pills.push({ kind: "pacified", text: "Pacified" });
  // Spec §3.3: the tag names the Partner modifier itself ("-2"), not the
  // observed value drop; the struck-through ghost carries the original.
  if (card.altered.drained) pills.push({ kind: "drained", text: "-2" });
  if (card.altered.transmuted) pills.push({ kind: "transmuted", text: "New Light" });
  const origV = card.origV !== card.v ? card.origV : null;
  if (origV === null && pills.length === 0) return null;
  return { origV, pills };
}

// ── Per-card reconciliation ─────────────────────────────────────────────────

function clearDecorativeOverlays(element: HTMLElement): void {
  element
    .querySelectorAll(
      ".material-foil, .material-fear, .material-overlay, .actor-status, .actor-ready-pip",
    )
    .forEach((node) => node.remove());
}

function ensureFoil(front: HTMLElement, desired: boolean): void {
  const existing = front.querySelector<HTMLElement>(".material-foil");
  if (!desired) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const foil = document.createElement("div");
  foil.className = "material-foil";
  foil.setAttribute("aria-hidden", "true");
  front.appendChild(foil);
}

function ensureFearOverlay(front: HTMLElement, stage: FearStage | null): void {
  const existing = front.querySelector<HTMLElement>(".material-fear");
  if (stage === null) {
    existing?.remove();
    return;
  }
  let overlay = existing;
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = "material-fear";
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML = FEAR_OVERLAY_INNER;
    front.appendChild(overlay);
  }
  const value = String(stage);
  overlay.setAttribute("data-fear-stage", value);
  overlay.querySelectorAll(".fear-void-core, .fear-fracture-overlay").forEach((node) => {
    node.setAttribute("data-fear-stage", value);
  });
}

function reconcileValueOverlay(inner: HTMLElement, card: CardView | undefined): void {
  const model = valueOverlayFor(card);
  const existing = directChildWithClass(inner, "material-overlay");
  if (!model) {
    existing?.remove();
    return;
  }
  let overlay = existing;
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = "material-overlay";
    overlay.setAttribute("aria-hidden", "true");
    inner.appendChild(overlay);
  }
  const signature = `${model.origV ?? ""}|${model.pills
    .map((pill) => `${pill.kind}:${pill.text}`)
    .join(",")}`;
  if (overlay.dataset.sig === signature) return;
  overlay.dataset.sig = signature;
  overlay.innerHTML = valueOverlayMarkup(model);
}

function reconcileActorStatus(inner: HTMLElement, actor: ActorView | undefined): void {
  let status = directChildWithClass(inner, "actor-status");
  let pip = directChildWithClass(inner, "actor-ready-pip");
  if (!actor) {
    status?.remove();
    pip?.remove();
    return;
  }

  const rest = actor.rest;
  if (rest >= 1) {
    pip?.remove();
    const tier: 1 | 2 = rest >= 2 ? 2 : 1;
    if (!status) {
      status = document.createElement("div");
      status.className = "actor-status";
      status.setAttribute("aria-hidden", "true");
      inner.appendChild(status);
    }
    const tierKey = String(tier);
    if (status.dataset.restStage !== tierKey) {
      status.dataset.restStage = tierKey;
      status.classList.toggle("actor-status--rest-2", tier === 2);
      status.classList.toggle("actor-status--rest-1", tier === 1);
      status.innerHTML = actorStatusMarkup(tier);
    }
    return;
  }

  status?.remove();
  if (actor.playable) {
    if (!pip) {
      pip = document.createElement("span");
      pip.className = "actor-ready-pip";
      pip.setAttribute("aria-hidden", "true");
      pip.innerHTML = READY_PIP_SVG;
      inner.appendChild(pip);
    }
  } else {
    pip?.remove();
  }
}

function reconcileCard(element: HTMLElement, snapshot: DreamSnapshot, fearLive: boolean): void {
  const cardId = element.dataset.cardId ?? "";
  const card = cardId ? snapshot.cards[cardId] : undefined;
  const actor = cardId ? snapshot.actors.find((item) => item.id === cardId) : undefined;
  const down = element.classList.contains("down");

  // Alignment uses the *current* kind/tone; origTone is only surfaced as data.
  const alignment = alignmentFor(card);
  element.classList.toggle("card--bright", alignment === "bright");
  element.classList.toggle("card--dark", alignment === "dark");
  element.classList.toggle("card--fear", alignment === "fear");
  element.classList.toggle("card--transmuted", Boolean(card?.altered.transmuted));
  if (card?.origTone !== undefined) element.dataset.origTone = card.origTone;
  else delete element.dataset.origTone;

  const upgraded = actor?.upgraded === true;
  element.classList.toggle("actor--upgraded", upgraded);
  const rest = actor?.rest ?? 0;
  element.classList.toggle("actor--rest-2", Boolean(actor) && rest >= 2);
  element.classList.toggle("actor--rest-1", Boolean(actor) && rest === 1);
  element.classList.toggle("actor--awake", Boolean(actor) && rest === 0 && actor?.playable === true);

  const isFearCard = card?.kind === "fear" || cardId === FEAR_CARD_ID;
  const fearStage = isFearCard && fearLive ? fearStageFor(snapshot, card) : null;
  if (fearStage !== null) element.dataset.fearStage = String(fearStage);
  else delete element.dataset.fearStage;

  // Face-down cards never carry readable overlays (and never leak a value ghost).
  if (down) {
    clearDecorativeOverlays(element);
    return;
  }

  const front = element.querySelector<HTMLElement>(".f");
  const inner = element.querySelector<HTMLElement>(".in");
  if (!front || !inner) return;

  ensureFoil(front, alignment === "bright" || upgraded);
  ensureFearOverlay(front, fearStage);
  reconcileValueOverlay(inner, card);
  reconcileActorStatus(inner, actor);
}

function syncMateriality(snapshot: DreamSnapshot, stage: HTMLElement): void {
  const fearLive = fearInScene(snapshot);
  const cards = Array.from(stage.querySelectorAll<HTMLElement>(".card"));
  for (const element of cards) {
    if (element.classList.contains("static")) continue;
    reconcileCard(element, snapshot, fearLive);
  }
}

// ── Layer lifecycle ─────────────────────────────────────────────────────────

const materialityLayer = {
  name: "materiality",

  init(ctx: SpecLayerContext): void {
    resetPointerState();
    unwatchReducedMotion();
    attachStageIfPresent(ctx);
    watchReducedMotion();
  },

  onReset(ctx: SpecLayerContext): void {
    resetPointerState();
    attachStageIfPresent(ctx);
  },

  onSync(snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
    const stage = findStage(ctx);
    if (!stage) return;
    attachStage(stage); // covers tests/hosts that init before the stage exists
    if (
      activeCard &&
      (!activeCard.isConnected ||
        !stage.contains(activeCard) ||
        activeCard.classList.contains("down") ||
        activeCard.classList.contains("static"))
    ) {
      clearActiveTilt();
    }
    syncMateriality(snapshot, stage);
  },

  destroy(): void {
    resetPointerState();
    unwatchReducedMotion();
    detachStage();
  },
} satisfies SpecLayer;

function attachStageIfPresent(ctx: SpecLayerContext): void {
  const stage = findStage(ctx);
  if (stage) attachStage(stage);
}

export default materialityLayer;
