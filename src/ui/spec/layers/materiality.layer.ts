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
 *  - layers a collector foil (spectral ribbon, ridge diffraction, specular
 *    glare) behind the reading plates and lets an idle sweep keep it alive,
 *  - opts coarse-pointer / touch devices into a user-gesture-gated
 *    DeviceOrientation shimmer (desktop never touches the sensor).
 *
 * Everything here is read-only with respect to the snapshot: overlays are
 * decorative, aria-hidden, pointer-transparent DOM appended after Board.sync.
 */

const TILT_MAX_DEGREES = 14; // ±7deg around the card centre
const DARK_TILT_AMPLITUDE = 0.65;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const TOUCH_MEDIA_QUERY = "(pointer: coarse)";

// Gyroscope shimmer tuning. beta/gamma are clamped to ±45°, then normalized to
// -1..1, and the normalized pair drives pan (--px/--py) and tilt (--rx/--ry).
const GYRO_RANGE_DEGREES = 45;
const GYRO_PAN_SPAN = 0.4; // pan spans 10%..90% at full deflection
const GYRO_TILT_SCALE = 0.8; // up to 80% of the pointer tilt range
const GYRO_LERP = 0.16;
const GYRO_SETTLE_EPSILON = 0.0015;
const GYRO_ACTIVE_THRESHOLD = 0.012;

interface TiltValues {
  px: string;
  py: string;
  rx: string;
  ry: string;
}

type OrientationPermission = "granted" | "denied";

type DeviceOrientationConstructor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<OrientationPermission> | OrientationPermission;
};

type GyroPermission = "unknown" | "requesting" | "granted" | "denied" | "unavailable";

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
let activeInner: HTMLElement | null = null;
let activeFoilLayers: HTMLElement[] = [];
let activeCardRect: DOMRect | null = null;
let cardRectCache = new WeakMap<HTMLElement, DOMRect>();
let lastTiltKey = "";
let pendingMove: PendingMove | null = null;
let frameQueued = false;
let frameHandle: number | null = null;
let frameUsesRaf = false;
let reducedMotion = false;
let motionQuery: MediaQueryList | null = null;
let motionHandler: ((event: MediaQueryListEvent) => void) | null = null;
let watchedMatchMedia: typeof window.matchMedia | null = null;
const decoratedCards = new WeakSet<HTMLElement>();

// ── Gyroscope state (module-scoped: the layer is a singleton) ────────────────

let gyroPermission: GyroPermission = "unknown";
let gyroListening = false;
let gyroGestureBound = false;
let gyroGeneration = 0;
let gyroFrameHandle: number | null = null;
let gyroFrameUsesRaf = false;
let gyroFrameToken = 0;
let gyroTargetX = 0;
let gyroTargetY = 0;
let gyroCurrentX = 0;
let gyroCurrentY = 0;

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

// ── Tilt value plumbing ──────────────────────────────────────────────────────
//
// --px/--py/--rx/--ry are registered with `inherits: false` (see
// spec-materiality.css), so descendants do NOT see the values written on the
// card. Each consumer gets them copied directly: `.in` for the 3D tilt and the
// foil layers for their pointer-driven light. The card itself keeps a copy so
// other presentation code (and tests) can observe the active tilt.

function applyTiltVars(element: HTMLElement, values: TiltValues): void {
  element.style.setProperty("--px", values.px);
  element.style.setProperty("--py", values.py);
  element.style.setProperty("--rx", values.rx);
  element.style.setProperty("--ry", values.ry);
}

function clearTiltVarsOn(element: HTMLElement): void {
  element.style.removeProperty("--px");
  element.style.removeProperty("--py");
  element.style.removeProperty("--rx");
  element.style.removeProperty("--ry");
}

function writeTiltVars(card: HTMLElement, values: TiltValues): void {
  applyTiltVars(card, values);
  const inner = card.querySelector<HTMLElement>(".in");
  if (inner) applyTiltVars(inner, values);
  card.querySelectorAll<HTMLElement>(".material-foil__layer").forEach((layer) => {
    applyTiltVars(layer, values);
  });
}

function clearTiltVars(card: HTMLElement): void {
  clearTiltVarsOn(card);
  const inner = card.querySelector<HTMLElement>(".in");
  if (inner) clearTiltVarsOn(inner);
  card.querySelectorAll<HTMLElement>(".material-foil__layer").forEach(clearTiltVarsOn);
}

function tiltValues(
  panX: number,
  panY: number,
  rotX: number,
  rotY: number,
): TiltValues {
  return {
    px: `${(clamp01(panX) * 100).toFixed(1)}%`,
    py: `${(clamp01(panY) * 100).toFixed(1)}%`,
    rx: `${rotX.toFixed(2)}deg`,
    ry: `${rotY.toFixed(2)}deg`,
  };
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
  watchedMatchMedia = null;
}

function isReducedMotion(): boolean {
  if (
    motionQuery !== null &&
    typeof window !== "undefined" &&
    window.matchMedia === watchedMatchMedia
  ) {
    return reducedMotion;
  }
  return readReducedMotion();
}

function watchReducedMotion(): void {
  unwatchReducedMotion();
  reducedMotion = readReducedMotion();
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
  try {
    watchedMatchMedia = window.matchMedia;
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    motionQuery = query;
    motionHandler = (event: MediaQueryListEvent): void => {
      reducedMotion = event.matches;
      if (reducedMotion) {
        resetPointerState();
        stopGyro();
      } else if (gyroPermission === "granted" && isTouchEnvironment() && !gyroListening) {
        // Permission was already granted from an earlier user gesture; light
        // the sensor back up when the visitor welcomes motion again.
        startGyro();
      }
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

function invalidateActiveCardRect(): void {
  activeCardRect = null;
  cardRectCache = new WeakMap<HTMLElement, DOMRect>();
}

function clearActiveTilt(): void {
  const card = activeCard;
  const inner = activeInner;
  const layers = activeFoilLayers;
  activeCard = null;
  activeInner = null;
  activeFoilLayers = [];
  activeCardRect = null;
  lastTiltKey = "";
  if (!card) return;
  card.classList.remove("is-tilting");
  clearTiltVarsOn(card);
  if (inner) clearTiltVarsOn(inner);
  for (const layer of layers) clearTiltVarsOn(layer);
}

function resetPointerState(): void {
  cancelScheduledFrame();
  clearActiveTilt();
  resumeGyroAfterPointer();
}

function applyPointerMove(move: PendingMove): void {
  if (isReducedMotion()) {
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
    // Measure before clearActiveTilt() mutates DOM so switching cards never
    // triggers a forced synchronous layout.
    let nextRect: DOMRect | null = null;
    if (next) {
      const cached = cardRectCache.get(next);
      if (cached) {
        nextRect = cached;
      } else {
        nextRect = next.getBoundingClientRect();
        if (nextRect.width > 0 && nextRect.height > 0) cardRectCache.set(next, nextRect);
      }
    }
    clearActiveTilt();
    activeCard = next;
    if (next) {
      activeInner = next.querySelector<HTMLElement>(".in");
      activeFoilLayers = Array.from(next.querySelectorAll<HTMLElement>(".material-foil__layer"));
      activeCardRect = nextRect;
    }
    resumeGyroAfterPointer();
  }
  const card = activeCard;
  if (!card) return;

  const rect = activeCardRect ?? (activeCardRect = card.getBoundingClientRect());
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

  const values = tiltValues(px, py, rotX, rotY);
  const tiltKey = `${values.px}|${values.py}|${values.rx}|${values.ry}`;
  if (tiltKey !== lastTiltKey) {
    lastTiltKey = tiltKey;
    applyTiltVars(card, values);
    if (activeInner) applyTiltVars(activeInner, values);
    for (const layer of activeFoilLayers) applyTiltVars(layer, values);
  }
  card.classList.add("is-tilting");
}

function handlePointerMove(event: Event): void {
  const pointer = event as PointerEvent;
  // Touch drags are for tapping/scrolling. On coarse pointers the foil is
  // driven by the gyroscope (or idles), never by a finger's pointer position.
  if (pointer.pointerType === "touch") return;
  if (isReducedMotion()) {
    resetPointerState();
    return;
  }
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
  if (typeof window !== "undefined") {
    window.addEventListener("resize", invalidateActiveCardRect, { passive: true });
    window.addEventListener("scroll", invalidateActiveCardRect, { passive: true, capture: true });
  }
  if (gyroListening) stage.classList.add("is-gyro");
}

function detachStage(): void {
  if (!stageElement) return;
  stageElement.removeEventListener("pointermove", handlePointerMove);
  stageElement.removeEventListener("pointerleave", handlePointerLeave);
  if (typeof window !== "undefined") {
    window.removeEventListener("resize", invalidateActiveCardRect);
    window.removeEventListener("scroll", invalidateActiveCardRect, true);
  }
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
  if (value >= 19) return 3;
  if (value >= 17) return 2;
  return 1;
}

function fearStageFor(snapshot: DreamSnapshot, card: CardView | undefined): FearStage {
  // Appearances are authoritative while the fear is live; fall back to the
  // printed weight (15 → 17 → 19) for snapshots where only the value is set.
  if (snapshot.fear.appearances > 0) return stageForTier(Math.round(snapshot.fear.appearances));
  return stageForValue(card?.v ?? 15);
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

function actorStatusMarkup(tier: 1 | 2 | 3): string {
  const eye = tier === 1 ? HALF_OPEN_EYE_SVG : CLOSED_EYE_SVG;
  const label = tier === 3 ? "Rests 3" : tier === 2 ? "Rests 2" : "Wakes Next";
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
      ".material-foil, .material-prism, .material-fear, .material-overlay, .actor-status, .actor-ready-pip",
    )
    .forEach((node) => node.remove());
}

function ensurePrism(inner: HTMLElement, desired: boolean): void {
  const existing = directChildWithClass(inner, "material-prism");
  if (!desired) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const prism = document.createElement("span");
  prism.className = "material-prism";
  prism.setAttribute("aria-hidden", "true");
  inner.appendChild(prism);
}

// Three blending passes inside one wrapper: color-dodge spectral ribbon,
// overlay ridge diffraction, screen specular glare. Their values are written
// directly onto each layer (registered properties do not inherit).
const FOIL_LAYER_MARKUP =
  '<span class="material-foil__layer material-foil__spectral" aria-hidden="true"></span>' +
  '<span class="material-foil__layer material-foil__ridge" aria-hidden="true"></span>' +
  '<span class="material-foil__layer material-foil__glare" aria-hidden="true"></span>';

function ensureFoil(front: HTMLElement, desired: boolean): void {
  const existing = front.querySelector<HTMLElement>(".material-foil");
  if (!desired) {
    if (!existing) return;
    existing.remove();
    const card = front.closest<HTMLElement>(".card");
    if (card && card.classList.contains("is-gyro")) clearGyroFromCard(card);
    return;
  }
  if (existing) {
    if (!existing.querySelector(".material-foil__spectral")) {
      existing.innerHTML = FOIL_LAYER_MARKUP;
    }
    return;
  }
  const foil = document.createElement("div");
  foil.className = "material-foil";
  foil.setAttribute("aria-hidden", "true");
  foil.innerHTML = FOIL_LAYER_MARKUP;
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

function reconcileValueOverlay(inner: HTMLElement, card: CardView | undefined): boolean {
  const model = valueOverlayFor(card);
  const existing = directChildWithClass(inner, "material-overlay");
  if (!model) {
    existing?.remove();
    return false;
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
  if (overlay.dataset.sig === signature) return true;
  overlay.dataset.sig = signature;
  overlay.innerHTML = valueOverlayMarkup(model);
  return true;
}

function reconcileActorStatus(inner: HTMLElement, actor: ActorView | undefined): boolean {
  let status = directChildWithClass(inner, "actor-status");
  let pip = directChildWithClass(inner, "actor-ready-pip");
  if (!actor) {
    status?.remove();
    pip?.remove();
    return false;
  }

  const rest = actor.rest;
  if (rest >= 1) {
    pip?.remove();
    const tier: 1 | 2 | 3 = rest >= 3 ? 3 : rest >= 2 ? 2 : 1;
    if (!status) {
      status = document.createElement("div");
      status.className = "actor-status";
      status.setAttribute("aria-hidden", "true");
      inner.appendChild(status);
    }
    const tierKey = String(tier);
    if (status.dataset.restStage !== tierKey) {
      status.dataset.restStage = tierKey;
      status.classList.toggle("actor-status--rest-3", tier === 3);
      status.classList.toggle("actor-status--rest-2", tier === 2);
      status.classList.toggle("actor-status--rest-1", tier === 1);
      status.innerHTML = actorStatusMarkup(tier);
    }
    return true;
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
    return true;
  }
  pip?.remove();
  return false;
}

function reconcileCard(
  element: HTMLElement,
  snapshot: DreamSnapshot,
  fearLive: boolean,
  actorById: ReadonlyMap<string, ActorView>,
): void {
  const cardId = element.dataset.cardId ?? "";
  const card = cardId ? snapshot.cards[cardId] : undefined;
  const actor = cardId ? actorById.get(cardId) : undefined;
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
  element.classList.toggle("actor--rest-3", Boolean(actor) && rest >= 3);
  element.classList.toggle("actor--rest-2", Boolean(actor) && rest === 2);
  element.classList.toggle("actor--rest-1", Boolean(actor) && rest === 1);
  element.classList.toggle("actor--awake", Boolean(actor) && rest === 0 && actor?.playable === true);

  const isFearCard = card?.kind === "fear" || cardId === FEAR_CARD_ID;
  const fearStage = isFearCard && fearLive ? fearStageFor(snapshot, card) : null;
  if (fearStage !== null) element.dataset.fearStage = String(fearStage);
  else delete element.dataset.fearStage;

  // Face-down cards never carry readable overlays (and never leak a value ghost).
  if (down) {
    if (decoratedCards.has(element)) {
      clearDecorativeOverlays(element);
      decoratedCards.delete(element);
    }
    if (element.classList.contains("is-gyro")) clearGyroFromCard(element);
    return;
  }

  const front = element.querySelector<HTMLElement>(".f");
  const inner = element.querySelector<HTMLElement>(".in");
  if (!front || !inner) return;

  const hasFoil = alignment === "bright" || upgraded;
  const transmuted = Boolean(card?.altered.transmuted);
  ensureFoil(front, hasFoil);
  ensurePrism(inner, transmuted);
  ensureFearOverlay(front, fearStage);
  const hasOverlay = reconcileValueOverlay(inner, card);
  const hasStatus = reconcileActorStatus(inner, actor);
  if (hasFoil || transmuted || fearStage !== null || hasOverlay || hasStatus) {
    decoratedCards.add(element);
  } else {
    decoratedCards.delete(element);
  }
}

function syncMateriality(snapshot: DreamSnapshot, stage: HTMLElement): void {
  const fearLive = fearInScene(snapshot);
  const actorById = new Map<string, ActorView>();
  for (const actor of snapshot.actors) {
    actorById.set(actor.id, actor);
  }
  const cards = Array.from(stage.querySelectorAll<HTMLElement>(".card"));
  for (const element of cards) {
    if (element.classList.contains("static")) continue;
    reconcileCard(element, snapshot, fearLive, actorById);
  }
}

// ── Mobile gyroscope shimmer ────────────────────────────────────────────────
//
// Strictly opt-in and touch-only: the visitor must first click a setup action
// ([data-action="begin"] / [data-action="done"]), which is a user gesture
// suitable for DeviceOrientationEvent.requestPermission() on iOS. Desktop
// never asks for permission and never registers a sensor listener. Failures
// are swallowed; reset/destroy/reduced-motion tear the listener, rAF loop and
// tilt classes down again.

function isTouchEnvironment(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (typeof window.matchMedia === "function" && window.matchMedia(TOUCH_MEDIA_QUERY).matches) {
      return true;
    }
  } catch {
    // fall through to the other touch hints
  }
  try {
    const nav = typeof navigator !== "undefined" ? navigator : null;
    if (nav && typeof nav.maxTouchPoints === "number" && nav.maxTouchPoints > 0) return true;
    if ("ontouchstart" in window) return true;
  } catch {
    // ignore feature-detection failures
  }
  return false;
}

function orientationConstructor(): DeviceOrientationConstructor | null {
  if (typeof window === "undefined") return null;
  const ctor = (window as unknown as { DeviceOrientationEvent?: unknown }).DeviceOrientationEvent;
  return typeof ctor === "function" ? (ctor as DeviceOrientationConstructor) : null;
}

/** Clamp raw beta/gamma to ±45°. */
function clampGyroDegrees(value: number): number {
  return Math.min(GYRO_RANGE_DEGREES, Math.max(-GYRO_RANGE_DEGREES, value));
}

/** Clamp raw degrees to ±45° and normalize to -1..1. */
function normaliseGyro(value: number): number {
  return clampGyroDegrees(value) / GYRO_RANGE_DEGREES;
}

function clearGyroFromCard(card: HTMLElement): void {
  card.classList.remove("is-gyro");
  if (card === activeCard) return;
  card.classList.remove("is-tilting");
  clearTiltVars(card);
}

function clearGyroTilts(): void {
  const stage =
    stageElement ?? (typeof document !== "undefined" ? document.getElementById("stage") : null);
  if (!stage) return;
  stage.classList.remove("is-gyro");
  for (const card of Array.from(stage.querySelectorAll<HTMLElement>(".card.is-gyro"))) {
    clearGyroFromCard(card);
  }
}

function applyGyroTilt(): void {
  if (!gyroListening || reducedMotion) return;
  const stage = stageElement;
  if (!stage) return;
  const deflection = Math.max(Math.abs(gyroCurrentX), Math.abs(gyroCurrentY));
  const active = deflection >= GYRO_ACTIVE_THRESHOLD;
  const values = tiltValues(
    0.5 + gyroCurrentX * GYRO_PAN_SPAN,
    0.5 + gyroCurrentY * GYRO_PAN_SPAN,
    -gyroCurrentY * TILT_MAX_DEGREES * GYRO_TILT_SCALE,
    gyroCurrentX * TILT_MAX_DEGREES * GYRO_TILT_SCALE,
  );
  for (const foil of Array.from(stage.querySelectorAll<HTMLElement>(".material-foil"))) {
    const card = foil.closest<HTMLElement>(".card");
    // Pointer tilt stays primary if a mouse/pen is hovering a card.
    if (!card || card === activeCard) continue;
    if (card.classList.contains("down") || card.classList.contains("static")) continue;
    if (!active) {
      if (card.classList.contains("is-gyro")) clearGyroFromCard(card);
      continue;
    }
    writeTiltVars(card, values);
    card.classList.add("is-gyro", "is-tilting");
  }
}

function resumeGyroAfterPointer(): void {
  if (!gyroListening || reducedMotion) return;
  if (
    Math.abs(gyroTargetX) > 0.001 ||
    Math.abs(gyroTargetY) > 0.001 ||
    Math.abs(gyroCurrentX) > 0.001 ||
    Math.abs(gyroCurrentY) > 0.001
  ) {
    ensureGyroLoop();
  }
}

function ensureGyroLoop(): void {
  if (gyroFrameHandle !== null || !gyroListening || reducedMotion) return;
  const token = gyroFrameToken + 1;
  gyroFrameToken = token;
  const run = (): void => {
    // Stale callbacks (cancelled in a real browser, but still queued by simple
    // test schedulers) must not clear a newer frame's handle.
    if (token !== gyroFrameToken) return;
    gyroFrameHandle = null;
    gyroTick();
  };
  try {
    if (typeof requestAnimationFrame === "function") {
      gyroFrameUsesRaf = true;
      gyroFrameHandle = requestAnimationFrame(run);
    } else {
      gyroFrameUsesRaf = false;
      gyroFrameHandle = setTimeout(run, 16) as unknown as number;
    }
  } catch {
    gyroFrameHandle = null;
    gyroTick();
  }
}

function gyroTick(): void {
  if (!gyroListening || reducedMotion) return;
  gyroCurrentX += (gyroTargetX - gyroCurrentX) * GYRO_LERP;
  gyroCurrentY += (gyroTargetY - gyroCurrentY) * GYRO_LERP;
  const dx = gyroTargetX - gyroCurrentX;
  const dy = gyroTargetY - gyroCurrentY;
  if (Math.abs(dx) < GYRO_SETTLE_EPSILON && Math.abs(dy) < GYRO_SETTLE_EPSILON) {
    gyroCurrentX = gyroTargetX;
    gyroCurrentY = gyroTargetY;
    applyGyroTilt();
    return;
  }
  applyGyroTilt();
  ensureGyroLoop();
}

function handleDeviceOrientation(event: Event): void {
  if (!gyroListening) return;
  if (reducedMotion || readReducedMotion()) {
    stopGyro();
    return;
  }
  const orientation = event as DeviceOrientationEvent;
  const beta =
    typeof orientation.beta === "number" && Number.isFinite(orientation.beta) ? orientation.beta : 0;
  const gamma =
    typeof orientation.gamma === "number" && Number.isFinite(orientation.gamma)
      ? orientation.gamma
      : 0;
  gyroTargetX = normaliseGyro(gamma);
  gyroTargetY = normaliseGyro(beta);
  ensureGyroLoop();
}

function startGyro(): void {
  if (gyroListening || reducedMotion || readReducedMotion()) return;
  if (gyroPermission !== "granted" || !isTouchEnvironment()) return;
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    gyroPermission = "unavailable";
    return;
  }
  window.addEventListener("deviceorientation", handleDeviceOrientation);
  gyroListening = true;
  gyroTargetX = 0;
  gyroTargetY = 0;
  gyroCurrentX = 0;
  gyroCurrentY = 0;
  if (stageElement) stageElement.classList.add("is-gyro");
}

function stopGyro(forgetPermission = false): void {
  gyroFrameToken += 1;
  if (gyroListening) {
    gyroListening = false;
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("deviceorientation", handleDeviceOrientation);
    }
  }
  if (gyroFrameHandle !== null) {
    if (gyroFrameUsesRaf) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(gyroFrameHandle);
    } else {
      clearTimeout(gyroFrameHandle);
    }
    gyroFrameHandle = null;
  }
  gyroTargetX = 0;
  gyroTargetY = 0;
  gyroCurrentX = 0;
  gyroCurrentY = 0;
  clearGyroTilts();
  if (forgetPermission || gyroPermission === "requesting") gyroPermission = "unknown";
}

async function optInGyro(): Promise<void> {
  if (reducedMotion || readReducedMotion()) return;
  if (!isTouchEnvironment()) return;
  if (gyroListening || gyroPermission === "requesting") return;
  if (gyroPermission === "denied" || gyroPermission === "unavailable") return;
  if (gyroPermission === "granted") {
    // Already allowed, but not listening: only re-attach the listener.
    startGyro();
    return;
  }

  const generation = gyroGeneration;
  const ctor = orientationConstructor();
  if (!ctor) {
    gyroPermission = "unavailable";
    return;
  }
  const request = ctor.requestPermission;
  if (typeof request === "function") {
    gyroPermission = "requesting";
    let result: OrientationPermission | string | undefined;
    try {
      // Must be called synchronously inside the setup click's call stack.
      result = await request.call(ctor);
    } catch {
      result = "denied";
    }
    if (generation !== gyroGeneration) return;
    if (result !== "granted") {
      gyroPermission = "denied";
      return;
    }
  }
  if (generation !== gyroGeneration) return;
  gyroPermission = "granted";
  startGyro();
}

function handleGyroGesture(event: Event): void {
  const target = event.target;
  if (!target || typeof (target as Element).closest !== "function") return;
  const trigger = (target as Element).closest<HTMLElement>(
    '[data-action="begin"], [data-action="same-dreamer"], [data-action="done"]',
  );
  if (!trigger || trigger.hasAttribute("disabled")) return;
  void optInGyro();
}

function attachGyroGesture(): void {
  if (gyroGestureBound || typeof document === "undefined") return;
  document.addEventListener("click", handleGyroGesture);
  gyroGestureBound = true;
}

function detachGyroGesture(): void {
  if (!gyroGestureBound || typeof document === "undefined") return;
  document.removeEventListener("click", handleGyroGesture);
  gyroGestureBound = false;
}

// ── Layer lifecycle ─────────────────────────────────────────────────────────

const materialityLayer = {
  name: "materiality",

  init(ctx: SpecLayerContext): void {
    gyroGeneration += 1;
    stopGyro(true);
    resetPointerState();
    unwatchReducedMotion();
    attachStageIfPresent(ctx);
    attachGyroGesture();
    watchReducedMotion();
  },

  onReset(ctx: SpecLayerContext): void {
    // A dream starts with a board reset, just after the setup click that opted
    // into the sensor. Re-attach a running one to the fresh board, and leave a
    // permission prompt that is still open to finish on its own.
    const wasListening = gyroListening;
    if (wasListening) stopGyro();
    resetPointerState();
    attachStageIfPresent(ctx);
    if (wasListening) startGyro();
  },

  onSync(snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
    invalidateActiveCardRect();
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
      resumeGyroAfterPointer();
    }
    syncMateriality(snapshot, stage);
    if (activeCard) {
      activeInner = activeCard.querySelector<HTMLElement>(".in");
      activeFoilLayers = Array.from(activeCard.querySelectorAll<HTMLElement>(".material-foil__layer"));
    }
  },

  destroy(): void {
    gyroGeneration += 1;
    stopGyro(true);
    detachGyroGesture();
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
