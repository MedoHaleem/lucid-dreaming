import type { DreamCue, DreamSnapshot } from "../game/types";
import { prefersReducedMotion, sleep } from "./dom";
import { getFeelFx } from "./feel-canvas";
import { scaledDuration } from "./pacing";
import { cardRibbonTone } from "./particles-config";
import type { ParticleStage } from "./particles-stage";

export interface EffectsContext {
  stage: HTMLDivElement;
  fxLayer: HTMLDivElement;
  /** Element that carries stage-wide ambient chrome (`#app-root`, fallback `#stage`). */
  root?: HTMLElement;
  cardElement(cardId: string): HTMLDivElement | undefined;
  /** Stage-pixel box of a card on the previous sync, for FLIP-like moves. */
  previousCardBox?(cardId: string): { x: number; y: number; w: number; h: number } | null;
  zoneRect(zoneId: string): { x: number; y: number; w: number; h: number } | null;
  particles?: ParticleStage | null;
  embraceBleached?: boolean;
  /** Board caption, for cues that have to name cards before those cards leave. */
  setCaption?: (text: string) => void;
  fast: boolean;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TransientRecord {
  timer: number;
  cancel: () => void;
}

/** One pending cleanup timer per element + transient class, so retriggers never strip early. */
const transientTimers = new WeakMap<Element, Map<string, TransientRecord>>();
const activeTransientTimers = new Set<TransientRecord>();

let fxGeneration = 0;
const activeFxTimers = new Set<number>();
const activeFxCleanups = new Set<() => void>();
const activeFxAnimations = new Set<Animation>();

function trackTimer(ms: number, fn: () => void): number {
  const timer = window.setTimeout(() => {
    activeFxTimers.delete(timer);
    fn();
  }, ms);
  activeFxTimers.add(timer);
  return timer;
}

function untrackTimer(timer: number | null | undefined): void {
  if (timer == null) return;
  activeFxTimers.delete(timer);
  window.clearTimeout(timer);
}

function trackAnimation(animation: Animation | null | undefined): Animation | null {
  if (!animation) return null;
  activeFxAnimations.add(animation);
  const untrack = () => activeFxAnimations.delete(animation);
  try {
    animation.finished?.then(untrack, untrack);
  } catch {
    /* older engines may not expose a thenable `finished` */
  }
  return animation;
}

function addTransientClass(element: Element | null | undefined, cls: string, ms: number): void {
  if (!element) return;
  const classes = cls.split(/\s+/).filter(Boolean);
  if (classes.length === 0) return;
  let timers = transientTimers.get(element);
  if (!timers) {
    timers = new Map();
    transientTimers.set(element, timers);
  }
  let needsReflow = false;
  for (const name of classes) {
    const existing = timers.get(name);
    if (existing) {
      window.clearTimeout(existing.timer);
      activeTransientTimers.delete(existing);
    }
    if (element.classList.contains(name)) needsReflow = true;
  }
  if (needsReflow) {
    element.classList.remove(...classes);
    // Restart keyframe only when the same effect retriggers back-to-back.
    if (element instanceof HTMLElement) void element.offsetWidth;
  }
  element.classList.add(...classes);
  for (const name of classes) {
    const clearEntry = () => {
      activeTransientTimers.delete(record);
      element.classList.remove(name);
      const pending = transientTimers.get(element);
      if (pending?.get(name) === record) {
        pending.delete(name);
        if (pending.size === 0) transientTimers.delete(element);
      }
    };
    const record: TransientRecord = {
      timer: window.setTimeout(clearEntry, ms),
      cancel: () => {
        window.clearTimeout(record.timer);
        clearEntry();
      },
    };
    timers.set(name, record);
    activeTransientTimers.add(record);
  }
}

/** Gold/lavender stardust from the pooled overlay; silently absent in tests. */
function emitStardust(
  element: Element | null | undefined,
  tone: "gold" | "lavender",
  count = 18,
): void {
  if (!element) return;
  try {
    getFeelFx().burst(element, { tone, count });
  } catch {
    // The canvas is decoration; it must never block a resolver cue.
  }
}

function parseTranslate(transform: string): { x: number; y: number } | null {
  const match = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/.exec(transform);
  if (!match) return null;
  return { x: parseFloat(match[1]!), y: parseFloat(match[2]!) };
}

/**
 * Stage-pixel bounding box for a board element. Real browsers measure the
 * rendered rect; happy-dom returns zeros, so fall back to the inline translate
 * and size that Board.renderCard writes.
 */
function elementBox(
  stage: HTMLElement,
  element: HTMLElement | null | undefined,
  stageRect?: DOMRect,
): Box | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    const resolvedStageRect = stageRect ?? stage.getBoundingClientRect();
    // Children are positioned from the stage's padding box (inside its 1px border).
    const originX = resolvedStageRect.left + stage.clientLeft;
    const originY = resolvedStageRect.top + stage.clientTop;
    return {
      x: rect.left - originX,
      y: rect.top - originY,
      w: rect.width,
      h: rect.height,
    };
  }
  const w = parseFloat(element.style.width) || 100;
  const h = parseFloat(element.style.height) || Math.round(w * 1.5);
  const position = parseTranslate(element.style.transform || "");
  if (position) return { x: position.x, y: position.y, w, h };
  return { x: parseFloat(element.style.left) || 0, y: parseFloat(element.style.top) || 0, w, h };
}

function zoneBox(ctx: EffectsContext, zoneId: string, stageRect?: DOMRect): Box | null {
  const layout = ctx.zoneRect(zoneId);
  if (layout && layout.w > 0 && layout.h > 0) {
    return { x: layout.x, y: layout.y, w: layout.w, h: layout.h };
  }
  const element = document.getElementById(zoneId);
  return element ? elementBox(ctx.stage, element, stageRect) : null;
}

function stageSize(stage: HTMLElement): { w: number; h: number } {
  const styleW = parseFloat(stage.style.width);
  const styleH = parseFloat(stage.style.height);
  if (styleW > 0 && styleH > 0) return { w: styleW, h: styleH };
  const rect = stage.getBoundingClientRect();
  const w = styleW || rect.width || stage.clientWidth || 960;
  const h = styleH || rect.height || stage.clientHeight || 640;
  return { w, h };
}

function centerOf(box: Box): { x: number; y: number } {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

/** Removes a temporary node when its animation settles, with a timer fallback. */
function finishLater(node: Element, ms: number, animation?: Animation | null): void {
  trackAnimation(animation);
  let removed = false;
  let timer: number | null = null;
  const remove = () => {
    if (removed) return;
    removed = true;
    activeFxCleanups.delete(remove);
    if (timer !== null) {
      untrackTimer(timer);
      timer = null;
    }
    node.remove();
  };
  activeFxCleanups.add(remove);
  timer = trackTimer(ms, remove);
  if (animation) {
    try {
      animation.finished.then(remove, remove);
    } catch {
      /* older engines may not expose a thenable `finished` */
    }
  }
}

/** Runs WAAPI keyframes on a temporary node, falling back to a CSS class and timer. */
function animateTemporary(
  node: HTMLElement,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
  fallbackClass: string,
  cleanupMs: number,
): void {
  let animation: Animation | null = null;
  if (!prefersReducedMotion() && typeof node.animate === "function") {
    try {
      animation = node.animate(keyframes, { fill: "both", ...options });
    } catch {
      animation = null;
    }
  }
  if (!animation) {
    if (fallbackClass) node.classList.add(fallbackClass);
    finishLater(node, cleanupMs);
    return;
  }
  finishLater(node, cleanupMs, animation);
}

/** Removes a CSS-animated overlay once its keyframes finish (timer fallback included). */
function removeOnAnimationEnd(node: Element, ms: number): void {
  let removed = false;
  let timer: number | null = null;
  const remove = () => {
    if (removed) return;
    removed = true;
    activeFxCleanups.delete(remove);
    node.removeEventListener("animationend", remove);
    if (timer !== null) {
      untrackTimer(timer);
      timer = null;
    }
    node.remove();
  };
  activeFxCleanups.add(remove);
  node.addEventListener("animationend", remove, { once: true });
  timer = trackTimer(ms, remove);
}

/** Clones a face-up card's artwork into a temporary non-`.card` overlay element. */
function cloneCardFace(element: HTMLElement, box: Box, extraClass: string): HTMLDivElement {
  const clone = document.createElement("div");
  clone.className = `ghost-clone ${extraClass}`;
  clone.setAttribute("aria-hidden", "true");
  const cardId = element.dataset.cardId;
  if (cardId) clone.dataset.cardId = cardId;
  const kind = element.dataset.kind;
  if (kind) clone.dataset.kind = kind;
  clone.style.left = `${Math.round(box.x)}px`;
  clone.style.top = `${Math.round(box.y)}px`;
  clone.style.width = `${Math.round(box.w)}px`;
  clone.style.height = `${Math.round(box.h)}px`;
  clone.style.fontSize = element.style.fontSize || `${box.w / 10}px`;
  const inner = element.querySelector<HTMLElement>(".in");
  if (inner) {
    const clonedInner = inner.cloneNode(true) as HTMLElement;
    clonedInner.querySelectorAll("video, .material-foil").forEach((node) => node.remove());
    clone.appendChild(clonedInner);
  }
  return clone;
}

/* ── Local hit-stop + magnitude-scaled stage impact ─────────────────────────── */

export type ImpactTier = 1 | 2 | 3;

export interface ImpactProfile {
  tier: ImpactTier;
  /** Peak horizontal/vertical displacement, in CSS pixels. */
  amplitudePx: number;
  rotationDeg: number;
  /** Local freeze on the acting / struck cards before the stage answers. */
  hitStopMs: number;
  durationMs: number;
  easing: "ease-out";
}

/** Tiered local hit-stop lengths (small / medium / large). */
export const IMPACT_HITSTOP_MS = { 1: 50, 2: 65, 3: 95 } as const;
/** Duration of the tier-3 crimson edge vignette. */
export const IMPACT_VIGNETTE_MS = 120;

const IMPACT_TIER_CLASSES = ["fx-impact--1", "fx-impact--2", "fx-impact--3"];
const IMPACT_SHAKE_CLASSES = ["fx-shake-1", "fx-shake-2", "fx-shake-3"];
const IMPACT_CSS_PROPS = [
  "--fx-impact-x",
  "--fx-impact-y",
  "--fx-impact-rot",
  "--fx-impact-duration",
  "--fx-impact-delay",
] as const;

/** Magnitude table for the three impact tiers (pure, exported for tests). */
export function impactProfile(tier: ImpactTier): ImpactProfile {
  switch (tier) {
    case 1:
      return {
        tier: 1,
        amplitudePx: 2,
        rotationDeg: 0,
        hitStopMs: IMPACT_HITSTOP_MS[1],
        durationMs: 200,
        easing: "ease-out",
      };
    case 2:
      return {
        tier: 2,
        amplitudePx: 4,
        rotationDeg: 0,
        hitStopMs: IMPACT_HITSTOP_MS[2],
        durationMs: 300,
        easing: "ease-out",
      };
    default:
      return {
        tier: 3,
        amplitudePx: 8,
        rotationDeg: 1,
        hitStopMs: IMPACT_HITSTOP_MS[3],
        durationMs: 500,
        easing: "ease-out",
      };
  }
}

interface HitStopRecord {
  timer: number;
  animations: Animation[];
}

/** One live hit-stop per card, so a retrigger extends the freeze without leaks. */
const hitStops = new Map<HTMLElement, HitStopRecord>();

interface ActiveImpact {
  host: HTMLElement;
  timer: number;
  animation?: Animation | null;
}

let activeImpact: ActiveImpact | null = null;
let impactVignette: { node: HTMLElement; timer: number } | null = null;
const activeDissolves = new Set<() => void>();

function clearHitStop(element: HTMLElement): void {
  const record = hitStops.get(element);
  if (!record) return;
  hitStops.delete(element);
  window.clearTimeout(record.timer);
  element.classList.remove("fx-hitstop");
  for (const animation of record.animations) {
    try {
      if (animation.playState === "paused") animation.play();
    } catch {
      /* an animation may have been cancelled by its own cue cleanup */
    }
  }
}

/**
 * Freezes one card's in-flight motion for `ms` without touching the Dream
 * timeline, other cards, input or particles. The CSS class pauses every CSS
 * animation on the card subtree; running WAAPI animations are paused as well.
 */
function hitStopElement(element: HTMLElement, ms: number): void {
  const previous = hitStops.get(element);
  const carried = previous?.animations ?? [];
  if (previous) window.clearTimeout(previous.timer);
  element.classList.add("fx-hitstop");
  const animations = [...carried];
  try {
    if (typeof element.getAnimations === "function") {
      for (const animation of element.getAnimations({ subtree: true })) {
        if (animations.includes(animation)) continue;
        try {
          if (animation.playState === "running") {
            animation.pause();
            animations.push(animation);
          }
        } catch {
          /* pause() can throw on a cancelled animation; the CSS class still holds */
        }
      }
    }
  } catch {
    /* getAnimations is an enhancement; the CSS pause class is the fallback */
  }
  const record: HitStopRecord = {
    animations,
    timer: window.setTimeout(() => {
      if (hitStops.get(element) !== record) return;
      hitStops.delete(element);
      element.classList.remove("fx-hitstop");
      for (const animation of record.animations) {
        try {
          if (animation.playState === "paused") animation.play();
        } catch {
          /* ignore animations torn down with their card */
        }
      }
    }, ms),
  };
  hitStops.set(element, record);
}

function clearImpact(): void {
  if (!activeImpact) return;
  const { host, timer, animation } = activeImpact;
  activeImpact = null;
  window.clearTimeout(timer);
  try {
    animation?.cancel();
  } catch {
    // The WAAPI animation may already have finished.
  }
  host.classList.remove("fx-impact", ...IMPACT_TIER_CLASSES, ...IMPACT_SHAKE_CLASSES);
  delete host.dataset.impactTier;
  for (const prop of IMPACT_CSS_PROPS) host.style.removeProperty(prop);
}

function clearImpactVignette(): void {
  if (!impactVignette) return;
  window.clearTimeout(impactVignette.timer);
  impactVignette.node.remove();
  impactVignette = null;
}

function spawnImpactVignette(layer: HTMLElement, delayMs: number): void {
  clearImpactVignette();
  const node = document.createElement("div");
  node.className = "fx-impact-vignette";
  node.setAttribute("aria-hidden", "true");
  node.style.setProperty("--fx-impact-delay", `${delayMs}ms`);
  layer.appendChild(node);
  const timer = window.setTimeout(() => {
    if (impactVignette?.node !== node) return;
    impactVignette = null;
    node.remove();
  }, delayMs + IMPACT_VIGNETTE_MS + 40);
  impactVignette = { node, timer };
}

function applyStageImpact(stage: HTMLElement, profile: ImpactProfile): void {
  clearImpact();
  stage.style.setProperty("--fx-impact-x", `${profile.amplitudePx}px`);
  stage.style.setProperty("--fx-impact-y", `${profile.amplitudePx}px`);
  stage.style.setProperty("--fx-impact-rot", `${profile.rotationDeg}deg`);
  stage.style.setProperty("--fx-impact-duration", `${profile.durationMs}ms`);
  stage.style.setProperty("--fx-impact-delay", `${profile.hitStopMs}ms`);
  stage.dataset.impactTier = String(profile.tier);
  // Modern engines get an independent-property WAAPI shake so `#stage`'s own
  // transform (and the cards' inline computeLayout transforms) are untouched.
  // happy-dom/jsdom (and engines without Element.animate) keep the CSS-variable
  // fallback, which also keeps layout tests inspecting classes deterministic.
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const canWaapi =
    typeof stage.animate === "function" && !/happy-dom|happydom|jsdom/i.test(ua);
  let animation: Animation | null = null;
  if (canWaapi) {
    const px = profile.amplitudePx;
    const deg = profile.rotationDeg;
    try {
      animation = stage.animate(
        [
          { translate: "0px 0px", rotate: "0deg" },
          { translate: `${-px}px ${px * 0.7}px`, rotate: `${-deg}deg` },
          { translate: `${px * 0.85}px ${-px * 0.6}px`, rotate: `${deg * 0.8}deg` },
          { translate: `${-px * 0.5}px ${-px * 0.4}px`, rotate: `${-deg * 0.4}deg` },
          { translate: `${px * 0.25}px ${px * 0.2}px`, rotate: "0deg" },
          { translate: "0px 0px", rotate: "0deg" },
        ],
        {
          duration: profile.durationMs,
          delay: profile.hitStopMs,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "none",
        },
      );
    } catch {
      animation = null;
    }
  }
  if (!animation) {
    // Restart the variable-driven keyframes even when the same tier retriggers.
    stage.classList.remove("fx-impact", ...IMPACT_TIER_CLASSES, ...IMPACT_SHAKE_CLASSES);
    void stage.offsetWidth;
    stage.classList.add("fx-impact", `fx-impact--${profile.tier}`, `fx-shake-${profile.tier}`);
  }
  const timer = window.setTimeout(() => {
    if (activeImpact?.timer !== timer) return;
    clearImpact();
  }, profile.hitStopMs + profile.durationMs + 40);
  activeImpact = { host: stage, timer, animation };
}

export interface ImpactOptions {
  /** Adds the 120ms crimson edge vignette (fearEnter 2/3, nightmareJolt). */
  vignette?: boolean;
}

/**
 * Plays the local hit-stop + CSS-variable-driven stage shake for an impact
 * cue. Only the supplied acting/struck cards freeze; the Dream, the input
 * layer and particles keep running. Fast mode and reduced motion skip
 * everything (no classes, nodes or timers).
 */
export function triggerImpactFx(
  ctx: Pick<EffectsContext, "stage" | "fxLayer" | "fast">,
  tier: ImpactTier,
  targets: Array<HTMLElement | null | undefined> = [],
  options: ImpactOptions = {},
): boolean {
  if (ctx.fast || prefersReducedMotion()) return false;
  const profile = impactProfile(tier);
  const seen = new Set<HTMLElement>();
  for (const target of targets) {
    if (!target || seen.has(target)) continue;
    seen.add(target);
    hitStopElement(target, profile.hitStopMs);
  }
  applyStageImpact(ctx.stage, profile);
  if (options.vignette && ctx.fxLayer) spawnImpactVignette(ctx.fxLayer, profile.hitStopMs);
  return true;
}

/* ── Dream-dissolve: per-clone SVG displacement filter ──────────────────────── */

/** Default displacement ramp duration. */
export const DREAM_DISSOLVE_MS = 800;
/** Displacement reaches 460px (> 400) before the clone is removed. */
export const DREAM_DISSOLVE_MAX_SCALE = 460;
const DISSOLVE_MAX_FRAMES = 240;
let dissolveSequence = 0;

export interface DreamDissolveOptions {
  durationMs?: number;
  /** Deterministic turbulence seed; omitted → randomized per clone. */
  seed?: number;
  /** `css` forces the no-SVG-filter fallback (also used by tests). */
  driver?: "auto" | "raf" | "css";
}

interface DissolveFilter {
  svg: SVGSVGElement;
  id: string;
  displacement: SVGElement;
}

interface SharedDissolveFilter {
  svg: SVGSVGElement;
  turbulence: SVGElement;
  displacement: SVGElement;
}

interface CardDissolveEntry {
  element: HTMLElement;
  durationMs: number;
  startTime: number | null;
  frames: number;
  finish: () => void;
  fallbackToCss: () => void;
}

let sharedDissolveFilter: SharedDissolveFilter | null = null;
let sharedDissolveDoc: Document | null = null;
const activeCardDissolves = new Map<HTMLElement, () => void>();
const rafDissolveEntries = new Map<HTMLElement, CardDissolveEntry>();
let sharedDissolveRafId: number | null = null;

/**
 * One hidden, shared `#dream-dissolve` feTurbulence → feDisplacementMap
 * definition for actual board cards. It is mounted on first use and left
 * idle with scale="0" between cues, so cards pay no SVG-filter cost at rest.
 */
function ensureSharedDissolveFilter(doc: Document): SharedDissolveFilter | null {
  try {
    if (
      sharedDissolveFilter &&
      sharedDissolveDoc === doc &&
      sharedDissolveFilter.svg.isConnected
    ) {
      return sharedDissolveFilter;
    }
    if (typeof doc.createElementNS !== "function" || !doc.body) return null;
    // Take the namespace from an SVG node so the single-file bundle never
    // embeds an http(s) URL literal (the release packager forbids them).
    const namespace = doc.createElement("svg").namespaceURI;
    if (!namespace) return null;
    doc.getElementById("dream-dissolve-defs")?.remove();
    const svg = doc.createElementNS(namespace, "svg") as SVGSVGElement;
    svg.id = "dream-dissolve-defs";
    svg.setAttribute("class", "dream-dissolve-defs");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    const defs = doc.createElementNS(namespace, "defs");
    const filter = doc.createElementNS(namespace, "filter");
    filter.setAttribute("id", "dream-dissolve");
    filter.setAttribute("x", "-25%");
    filter.setAttribute("y", "-25%");
    filter.setAttribute("width", "150%");
    filter.setAttribute("height", "150%");
    filter.setAttribute("color-interpolation-filters", "sRGB");
    const turbulence = doc.createElementNS(namespace, "feTurbulence") as SVGElement;
    turbulence.setAttribute("id", "dream-dissolve-turb");
    turbulence.setAttribute("type", "fractalNoise");
    turbulence.setAttribute("baseFrequency", "0.032");
    turbulence.setAttribute("numOctaves", "3");
    turbulence.setAttribute("seed", "7");
    turbulence.setAttribute("result", "noise");
    const displacement = doc.createElementNS(namespace, "feDisplacementMap") as SVGElement;
    displacement.setAttribute("id", "dream-dissolve-disp");
    displacement.setAttribute("in", "SourceGraphic");
    displacement.setAttribute("in2", "noise");
    displacement.setAttribute("scale", "0");
    displacement.setAttribute("xChannelSelector", "R");
    displacement.setAttribute("yChannelSelector", "G");
    filter.append(turbulence, displacement);
    defs.appendChild(filter);
    svg.appendChild(defs);
    doc.body.appendChild(svg);
    sharedDissolveFilter = { svg, turbulence, displacement };
    sharedDissolveDoc = doc;
    return sharedDissolveFilter;
  } catch {
    return null;
  }
}

/** Reset the shared displacement filter after all live dissolves have ended. */
function settleSharedDissolveFilter(): void {
  if (activeCardDissolves.size > 0) return;
  if (sharedDissolveRafId !== null) {
    try {
      window.cancelAnimationFrame(sharedDissolveRafId);
    } catch {
      // ignore
    }
    sharedDissolveRafId = null;
  }
  try {
    sharedDissolveFilter?.displacement.setAttribute("scale", "0");
    sharedDissolveFilter?.turbulence.setAttribute("seed", "7");
  } catch {
    // Partial SVG implementation: nothing to reset.
  }
}

function stopSharedDissolveRaf(): void {
  if (sharedDissolveRafId === null) return;
  try {
    window.cancelAnimationFrame(sharedDissolveRafId);
  } catch {
    // ignore
  }
  sharedDissolveRafId = null;
}

function stepSharedDissolve(timestamp: number): void {
  sharedDissolveRafId = null;
  if (rafDissolveEntries.size === 0 || !sharedDissolveFilter) {
    settleSharedDissolveFilter();
    return;
  }
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const time = typeof timestamp === "number" && Number.isFinite(timestamp) ? timestamp : now;
  let maxEased = 0;
  const completed: CardDissolveEntry[] = [];
  for (const entry of [...rafDissolveEntries.values()]) {
    entry.frames += 1;
    if (entry.startTime === null) entry.startTime = time;
    const raw = entry.durationMs > 0 ? (time - entry.startTime) / entry.durationMs : 1;
    const p = Math.min(1, Math.max(0, raw));
    const eased = p * p * (3 - 2 * p);
    if (eased > maxEased) maxEased = eased;
    entry.element.style.opacity = String(1 - Math.pow(p, 1.4));
    entry.element.style.translate = `0px ${(-18 * eased).toFixed(1)}px`;
    if (raw >= 1 || entry.frames >= DISSOLVE_MAX_FRAMES) {
      completed.push(entry);
    }
  }
  try {
    sharedDissolveFilter.displacement.setAttribute(
      "scale",
      (DREAM_DISSOLVE_MAX_SCALE * maxEased).toFixed(1),
    );
  } catch {
    // Partial SVG implementation: ignore attribute updates.
  }
  for (const entry of completed) {
    entry.finish();
  }
  if (rafDissolveEntries.size > 0) {
    try {
      sharedDissolveRafId = window.requestAnimationFrame(stepSharedDissolve);
    } catch {
      sharedDissolveRafId = null;
      for (const entry of [...rafDissolveEntries.values()]) {
        entry.fallbackToCss();
      }
    }
  } else {
    settleSharedDissolveFilter();
  }
}

/**
 * Warps and evaporates the actual board card (not a clone) through the shared
 * `#dream-dissolve` SVG filter. The card is marked `data-being-destroyed`
 * only for the duration; filter, opacity, translate and the attribute are
 * restored/removed on the final frame, or via the bounded timer fallback.
 */
export function playCardDreamDissolve(
  ctx: Pick<EffectsContext, "stage" | "fxLayer" | "fast">,
  element: HTMLElement | undefined,
  options: DreamDissolveOptions = {},
): HTMLElement | null {
  if (!element || ctx.fast || prefersReducedMotion()) return null;
  // Clean up any in-flight dissolve on the same card before starting a new one.
  activeCardDissolves.get(element)?.();

  const doc = element.ownerDocument ?? document;
  const durationMs = Math.max(200, options.durationMs ?? DREAM_DISSOLVE_MS);
  const seed = options.seed ?? Math.floor(Math.random() * 900) + 1;
  const filter = options.driver === "css" ? null : ensureSharedDissolveFilter(doc);
  element.dataset.beingDestroyed = "true";
  element.classList.add("card--dissolving");

  let finished = false;
  let fallbackTimer: number | null = null;
  const finish = () => {
    if (finished) return;
    finished = true;
    rafDissolveEntries.delete(element);
    if (activeCardDissolves.get(element) === finish) {
      activeCardDissolves.delete(element);
    }
    if (fallbackTimer !== null) {
      untrackTimer(fallbackTimer);
      fallbackTimer = null;
    }
    element.removeAttribute("data-being-destroyed");
    delete element.dataset.beingDestroyed;
    element.classList.remove("card--dissolving", "card--dissolving-fallback");
    element.style.removeProperty("filter");
    element.style.removeProperty("opacity");
    element.style.removeProperty("translate");
    if (rafDissolveEntries.size === 0) stopSharedDissolveRaf();
    settleSharedDissolveFilter();
  };
  activeCardDissolves.set(element, finish);

  const canRaf =
    Boolean(filter) &&
    typeof window.requestAnimationFrame === "function" &&
    options.driver !== "css";
  if (!canRaf) {
    element.classList.add("card--dissolving-fallback");
    fallbackTimer = trackTimer(durationMs + 140, finish);
    return element;
  }

  const shared = filter!;
  const wasEmpty = rafDissolveEntries.size === 0;
  if (wasEmpty) {
    shared.turbulence.setAttribute("seed", String(seed));
    shared.displacement.setAttribute("scale", "0");
  }
  element.style.setProperty("filter", "url(#dream-dissolve)");
  element.style.opacity = "1";
  element.style.translate = "0px 0.0px";

  const entry: CardDissolveEntry = {
    element,
    durationMs,
    startTime: null,
    frames: 0,
    finish,
    fallbackToCss: () => {
      if (finished) return;
      rafDissolveEntries.delete(element);
      element.style.removeProperty("filter");
      element.classList.add("card--dissolving-fallback");
      if (fallbackTimer !== null) untrackTimer(fallbackTimer);
      fallbackTimer = trackTimer(durationMs + 140, finish);
    },
  };
  rafDissolveEntries.set(element, entry);
  fallbackTimer = trackTimer(durationMs + 180, finish);

  if (sharedDissolveRafId === null) {
    try {
      sharedDissolveRafId = window.requestAnimationFrame(stepSharedDissolve);
    } catch {
      sharedDissolveRafId = null;
      for (const pending of [...rafDissolveEntries.values()]) {
        pending.fallbackToCss();
      }
    }
  }
  return element;
}

function createDissolveFilterSvg(doc: Document, id: string, seed: number): DissolveFilter | null {
  try {
    if (typeof doc.createElementNS !== "function") return null;
    // Take the namespace from a parsed/created SVG node so the single-file
    // release never embeds an http(s) URL literal.
    const namespace = doc.createElement("svg").namespaceURI;
    if (!namespace) return null;
    const svg = doc.createElementNS(namespace, "svg") as SVGSVGElement;
    svg.setAttribute("class", "dream-dissolve-defs");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    const defs = doc.createElementNS(namespace, "defs");
    const filter = doc.createElementNS(namespace, "filter");
    filter.setAttribute("id", id);
    filter.setAttribute("x", "-30%");
    filter.setAttribute("y", "-30%");
    filter.setAttribute("width", "160%");
    filter.setAttribute("height", "160%");
    filter.setAttribute("color-interpolation-filters", "sRGB");
    const turbulence = doc.createElementNS(namespace, "feTurbulence");
    turbulence.setAttribute("type", "fractalNoise");
    turbulence.setAttribute("baseFrequency", "0.03");
    turbulence.setAttribute("numOctaves", "3");
    turbulence.setAttribute("seed", String(seed));
    turbulence.setAttribute("result", "dissolve-noise");
    const displacement = doc.createElementNS(namespace, "feDisplacementMap") as SVGElement;
    displacement.setAttribute("in", "SourceGraphic");
    displacement.setAttribute("in2", "dissolve-noise");
    displacement.setAttribute("scale", "0");
    displacement.setAttribute("xChannelSelector", "R");
    displacement.setAttribute("yChannelSelector", "G");
    displacement.setAttribute("result", "dissolve");
    filter.append(turbulence, displacement);
    defs.appendChild(filter);
    svg.appendChild(defs);
    return { svg, id, displacement };
  } catch {
    return null;
  }
}

/**
 * Clones a card face into a `data-being-destroyed="true"` ghost, attaches its
 * own `feTurbulence` + `feDisplacementMap` filter and ramps displacement from
 * 0 to 460 while fading the clone over ~800ms. Cleans up the clone (and the
 * filter embedded inside it) on the final frame, with a timer fallback if rAF
 * stalls. When SVG filters or rAF are unavailable it falls back to a CSS blur
 * dissolve, still marked as being destroyed and still removed by a timer.
 */
export function playDreamDissolve(
  ctx: Pick<EffectsContext, "stage" | "fxLayer" | "fast">,
  element: HTMLElement | undefined,
  options: DreamDissolveOptions = {},
): HTMLDivElement | null {
  if (!element || ctx.fast || prefersReducedMotion()) return null;
  const box = elementBox(ctx.stage, element);
  if (!box) return null;
  const durationMs = Math.max(200, options.durationMs ?? DREAM_DISSOLVE_MS);
  const seed = options.seed ?? Math.floor(Math.random() * 900) + 1;
  const clone = cloneCardFace(element, box, "ghost-clone--dissolve dream-dissolve-clone");
  clone.setAttribute("data-being-destroyed", "true");
  clone.dataset.beingDestroyed = "true";
  const doc = clone.ownerDocument ?? document;
  const filterId = `dream-dissolve-${++dissolveSequence}`;
  const filter = createDissolveFilterSvg(doc, filterId, seed);
  // Embed the filter definition inside the clone so removing the clone also
  // removes its `feTurbulence` / `feDisplacementMap` graph.
  if (filter) clone.appendChild(filter.svg);
  ctx.fxLayer.appendChild(clone);

  let finished = false;
  let rafId: number | null = null;
  let fallbackTimer: number | null = null;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (rafId !== null) {
      try {
        window.cancelAnimationFrame(rafId);
      } catch {
        /* ignore engines without cancelAnimationFrame */
      }
      rafId = null;
    }
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    activeDissolves.delete(finish);
    clone.remove();
  };
  activeDissolves.add(finish);

  const canRaf =
    options.driver !== "css" &&
    Boolean(filter) &&
    typeof window.requestAnimationFrame === "function";
  if (!canRaf) {
    // CSS fallback: blur/scale/fade keyframes, plus a timer so happy-dom and
    // engines without rAF never leak the ghost.
    clone.classList.add("ghost-clone--dissolve-fallback");
    fallbackTimer = window.setTimeout(finish, durationMs + 140);
    return clone;
  }

  clone.style.filter = `url(#${filterId})`;
  const displacement = filter!.displacement;
  const apply = (progress: number) => {
    const p = Math.min(1, Math.max(0, progress));
    const scale = DREAM_DISSOLVE_MAX_SCALE * p;
    displacement.setAttribute("scale", scale.toFixed(1));
    clone.style.opacity = String(Math.max(0, 1 - p));
  };
  apply(0);
  let startTime: number | null = null;
  let frameCount = 0;
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const step = (timestamp: number) => {
    if (finished) return;
    rafId = null;
    frameCount += 1;
    const time = typeof timestamp === "number" && Number.isFinite(timestamp) ? timestamp : now();
    if (startTime === null) startTime = time;
    const progress = durationMs > 0 ? (time - startTime) / durationMs : 1;
    if (progress >= 1 || frameCount >= DISSOLVE_MAX_FRAMES) {
      apply(1);
      finish();
      return;
    }
    apply(progress);
    try {
      rafId = window.requestAnimationFrame(step);
    } catch {
      rafId = null;
      fallbackTimer = window.setTimeout(finish, 120);
    }
  };
  try {
    rafId = window.requestAnimationFrame(step);
    // If rAF is throttled/stopped (hidden tab, hostile test clock), the clone
    // still leaves on a bounded timer.
    fallbackTimer = window.setTimeout(finish, durationMs + 160);
  } catch {
    rafId = null;
    clone.style.removeProperty("filter");
    clone.classList.add("ghost-clone--dissolve-fallback");
    fallbackTimer = window.setTimeout(finish, durationMs + 140);
  }
  return clone;
}

/** Builds a stage-sized tether SVG through the HTML parser (keeps the bundle URL-free). */
function createTetherSvg(
  svgClass: string,
  pathClass: string,
  d: string,
  dims: { w: number; h: number },
): SVGSVGElement {
  const host = document.createElement("div");
  host.innerHTML =
    `<svg class="tether-svg ${svgClass}" viewBox="0 0 ${Math.round(dims.w)} ${Math.round(dims.h)}" ` +
    `width="${Math.round(dims.w)}" height="${Math.round(dims.h)}" aria-hidden="true">` +
    `<path class="tether ${pathClass}" d="${d}"></path></svg>`;
  const svg = host.querySelector("svg");
  if (!svg) throw new Error("tether svg failed to build");
  return svg;
}

/* ── Persistent ember vignette (hellEscalationFlip) ─────────────────────────── */

let hellHost: HTMLElement | null = null;
let hellDecayTimer: number | null = null;
let hellClassTimer: number | null = null;
let hellGeneration = 0;

function clearHellTimers(): void {
  hellGeneration += 1;
  if (hellDecayTimer !== null) {
    window.clearTimeout(hellDecayTimer);
    hellDecayTimer = null;
  }
  if (hellClassTimer !== null) {
    window.clearTimeout(hellClassTimer);
    hellClassTimer = null;
  }
}

/** Clears cross-cue ambient state, timers, and animations when the board resets. */
export function resetCueVfx(): void {
  fxGeneration += 1;
  clearHellTimers();
  for (const element of [...hitStops.keys()]) clearHitStop(element);
  clearImpact();
  clearImpactVignette();
  for (const cancel of [...activeDissolves]) cancel();
  activeDissolves.clear();
  stopSharedDissolveRaf();
  for (const finish of [...activeCardDissolves.values()]) finish();
  activeCardDissolves.clear();
  rafDissolveEntries.clear();
  settleSharedDissolveFilter();
  sharedDissolveFilter = null;
  sharedDissolveDoc = null;
  for (const record of [...activeTransientTimers]) record.cancel();
  activeTransientTimers.clear();
  for (const cleanup of [...activeFxCleanups]) cleanup();
  activeFxCleanups.clear();
  for (const timer of [...activeFxTimers]) window.clearTimeout(timer);
  activeFxTimers.clear();
  for (const anim of [...activeFxAnimations]) {
    try {
      anim.cancel();
    } catch {
      // ignore
    }
  }
  activeFxAnimations.clear();
  if (hellHost) {
    hellHost.style.removeProperty("--hell-vignette");
    hellHost.classList.remove("hell-vignette-host");
    hellHost = null;
  }
}

function valCenter(
  stage: HTMLElement,
  card: HTMLElement | undefined,
  stageRect?: DOMRect,
): { x: number; y: number } | null {
  if (!card) return null;
  const val = card.querySelector<HTMLElement>(".val");
  if (val) {
    const rect = val.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const resolvedStageRect = stageRect ?? stage.getBoundingClientRect();
      return {
        x: rect.left - (resolvedStageRect.left + stage.clientLeft) + rect.width / 2,
        y: rect.top - (resolvedStageRect.top + stage.clientTop) + rect.height / 2,
      };
    }
  }
  const box = elementBox(stage, card, stageRect);
  return box ? { x: box.x + 18, y: box.y + 18 } : null;
}

function spawnElement(layer: HTMLElement, className: string, ms: number): HTMLDivElement {
  const node = document.createElement("div");
  node.className = className;
  layer.appendChild(node);
  finishLater(node, ms);
  return node;
}

function spawnRing(layer: HTMLElement, x: number, y: number, className: string, ms: number): void {
  const ring = spawnElement(layer, className, ms);
  ring.style.left = `${Math.round(x)}px`;
  ring.style.top = `${Math.round(y)}px`;
}

const MAX_LIVE_PARTICLES = 80;

function spawnParticles(
  layer: HTMLElement,
  cx: number,
  cy: number,
  count: number,
  className: string,
  spread: number,
  ms: number,
  riseBias = 0,
): void {
  const liveCount = layer.querySelectorAll(".fx-particle").length;
  const spawnCount = Math.min(count, Math.max(0, MAX_LIVE_PARTICLES - liveCount));
  if (spawnCount <= 0) return;

  const frag = document.createDocumentFragment();
  const spawned: HTMLDivElement[] = [];
  for (let i = 0; i < spawnCount; i++) {
    const angle = (Math.PI * 2 * i) / spawnCount + ((i * 37) % 10) * 0.05;
    const dist = spread * (0.45 + ((i * 53) % 100) / 160);
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist + riseBias;
    const p = document.createElement("div");
    p.className = `fx-particle ${className}`;
    p.style.left = `${Math.round(cx)}px`;
    p.style.top = `${Math.round(cy)}px`;
    p.style.setProperty("--dx", `${Math.round(dx)}px`);
    p.style.setProperty("--dy", `${Math.round(dy)}px`);
    p.style.animationDelay = `${(i % 5) * 28}ms`;
    frag.appendChild(p);
    spawned.push(p);
  }
  layer.appendChild(frag);

  let removed = false;
  let timer: number | null = null;
  const cleanup = () => {
    if (removed) return;
    removed = true;
    activeFxCleanups.delete(cleanup);
    if (timer !== null) {
      untrackTimer(timer);
      timer = null;
    }
    for (const node of spawned) node.remove();
  };
  activeFxCleanups.add(cleanup);
  timer = trackTimer(ms, cleanup);
}

export function triggerAbilitySheen(element: HTMLElement | undefined): void {
  addTransientClass(element, "fx-sheen", 720);
}

/** Plays a visual effect cue on the browser stage without mutating game state. */
/** Long enough to read two card names (halved at 2× pace). */
const RUN_LEAVING_MS = 1600;

function leavingCaption(names: readonly string[]): string {
  const list = names.join(" and ");
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} ${names.length === 1 ? "drifts" : "drift"} away.`;
}

export async function playBoardCue(
  ctx: EffectsContext,
  cue: DreamCue,
  snapshot: DreamSnapshot,
): Promise<void> {
  const wait = async (ms: number) => {
    if (!ctx.fast) await sleep(scaledDuration(ms));
  };
  const reducedMotion = prefersReducedMotion();
  /** New resolver cue animations collapse to a brief beat when reduced motion is requested. */
  const dur = (ms: number) => (reducedMotion ? Math.min(ms, 90) : ms);
  const stagger = reducedMotion ? 0 : 70;

  switch (cue.kind) {
    case "fightPush": {
      const el = ctx.cardElement(cue.cardId);
      const box = elementBox(ctx.stage, el);
      addTransientClass(el, "fx-recoil", 520);
      if (box) {
        const arc = spawnElement(ctx.fxLayer, "fx-recoil-arc", 480);
        arc.style.left = `${Math.round(box.x - 10)}px`;
        arc.style.top = `${Math.round(box.y - 10)}px`;
        arc.style.width = `${Math.round(box.w + 20)}px`;
        arc.style.height = `${Math.round(box.h + 20)}px`;
      }
      await wait(260);
      break;
    }

    case "makePeaceZero": {
      const el = ctx.cardElement(cue.cardId);
      const val = el?.querySelector(".val");
      const pt = valCenter(ctx.stage, el);
      addTransientClass(val, "fx-val-dissolve", 460);
      if (pt) spawnRing(ctx.fxLayer, pt.x, pt.y, "fx-ring fx-ring-peace", 520);
      emitStardust(el, "gold", 10);
      triggerImpactFx(ctx, 1, [el]);
      await wait(360);
      break;
    }

    case "embraceGlow": {
      const el = ctx.cardElement(cue.cardId);
      const box = elementBox(ctx.stage, el);
      const mem = ctx.zoneRect("zMem");
      addTransientClass(el, "fx-embrace", 950);
      if (box) {
        spawnRing(ctx.fxLayer, box.x + box.w / 2, box.y + box.h / 2, "fx-ring fx-ring-gold", 680);
        if (mem) {
          const tone = cardRibbonTone(snapshot.cards[cue.cardId]);
          ctx.particles?.playMemoryRibbon(box, mem, tone, Boolean(ctx.embraceBleached));
        }
      }
      await wait(140);
      break;
    }

    case "collapseCrumble": {
      const stageRect = ctx.stage.getBoundingClientRect();
      const entries = cue.cardIds.map((id) => {
        const el = ctx.cardElement(id);
        return { id, el, box: elementBox(ctx.stage, el, stageRect) };
      });
      const struck: HTMLElement[] = [];
      for (const { id, el, box } of entries) {
        if (el) struck.push(el);
        if (box) {
          // The real card warps and evaporates through the shared on-demand
          // SVG displacement filter (restored on its final frame).
          playCardDreamDissolve(ctx, el);
          emitStardust(el, "lavender", 18);
          emitStardust(el, "gold", 10);
          const cracks = spawnElement(ctx.fxLayer, "fx-fracture", 520);
          cracks.style.left = `${Math.round(box.x)}px`;
          cracks.style.top = `${Math.round(box.y)}px`;
          cracks.style.width = `${Math.round(box.w)}px`;
          cracks.style.height = `${Math.round(box.h)}px`;
          if (snapshot.cards[id]?.kind === "loc") {
            ctx.particles?.playLocationFlake(box, "collapse");
          }
          spawnParticles(
            ctx.fxLayer,
            box.x + box.w / 2,
            box.y + box.h / 2,
            10,
            "fx-p-ash",
            Math.max(box.w, box.h) * 0.55,
            640,
            -26,
          );
        }
      }
      triggerImpactFx(ctx, 2, struck);
      await wait(840);
      break;
    }

    case "runWind": {
      const targets = cue.cardIds.map((id) => ctx.cardElement(id));
      spawnElement(ctx.fxLayer, "fx-wind-sweep", 720);
      for (const el of targets) {
        addTransientClass(el, "fx-wind-drift", 680);
      }
      if (cue.cardIds.length === 0) {
        await wait(240);
        break;
      }
      // Run ends the scene and the summary sheet follows at once, so this is the
      // only moment to see which cards leave: name them and hold before they go.
      const tags = targets.flatMap((el) => {
        if (!el) return [];
        el.classList.add("fx-leaving");
        const tag = document.createElement("span");
        tag.className = "fx-leaving-tag";
        tag.setAttribute("aria-hidden", "true");
        tag.textContent = "Drifts away";
        el.appendChild(tag);
        return [tag];
      });
      ctx.stage.dataset.leaving = "on";
      ctx.setCaption?.(leavingCaption(cue.cardIds.map((id) => snapshot.cards[id]?.name ?? "A card")));
      try {
        await wait(RUN_LEAVING_MS);
      } finally {
        for (const el of targets) el?.classList.remove("fx-leaving");
        for (const tag of tags) tag.remove();
        delete ctx.stage.dataset.leaving;
        ctx.setCaption?.("");
      }
      break;
    }

    case "helpLink": {
      const stageRect = ctx.stage.getBoundingClientRect();
      const src = ctx.cardElement(cue.sourceId);
      const dst = ctx.cardElement(cue.targetId);
      const boxes = [src, dst].map((el) => elementBox(ctx.stage, el, stageRect));
      addTransientClass(src, "fx-help-pulse", 720);
      addTransientClass(dst, "fx-help-pulse", 720);
      for (const box of boxes) {
        if (box) {
          spawnRing(ctx.fxLayer, box.x + box.w / 2, box.y + box.h / 2, "fx-ring fx-ring-gold", 640);
        }
      }
      await wait(240);
      break;
    }

    case "recruitValFade": {
      const el = ctx.cardElement(cue.cardId);
      const val = el?.querySelector(".val");
      addTransientClass(val, "fx-val-fadeout", 340);
      await wait(280);
      break;
    }

    case "abilityRefresh": {
      triggerAbilitySheen(ctx.cardElement(cue.actorId));
      await wait(160);
      break;
    }

    case "imagTransmute": {
      const el = ctx.cardElement(cue.cardId);
      const box = elementBox(ctx.stage, el);
      addTransientClass(el, "fx-imag-spin", 680);
      if (box) {
        const wipe = spawnElement(ctx.fxLayer, "fx-gold-wipe", 640);
        wipe.style.left = `${Math.round(box.x)}px`;
        wipe.style.top = `${Math.round(box.y)}px`;
        wipe.style.width = `${Math.round(box.w)}px`;
        wipe.style.height = `${Math.round(box.h)}px`;
        ctx.particles?.playImagTransmute(box);
        emitStardust(el, "lavender", 16);
        emitStardust(el, "gold", 16);
        spawnParticles(ctx.fxLayer, box.x + box.w / 2, box.y + box.h / 2, 10, "fx-p-gold", 68, 680, -16);
      }
      await wait(440);
      break;
    }

    case "toyZero": {
      const generation = fxGeneration;
      const stageRect = ctx.stage.getBoundingClientRect();
      const entries = cue.items.map((item) => {
        const el = ctx.cardElement(item.cardId);
        const val = el?.querySelector<HTMLElement>(".val");
        const pt = valCenter(ctx.stage, el, stageRect);
        return { item, el, val, pt };
      });
      const struck: HTMLElement[] = [];
      for (const { item, el, val, pt } of entries) {
        if (el) struck.push(el);
        emitStardust(el, "gold", 10);
        addTransientClass(val, "fx-val-tick", 480);
        if (pt) spawnRing(ctx.fxLayer, pt.x, pt.y, "fx-ring fx-ring-soft", 540);
        if (val && item.from > 0 && !ctx.fast) {
          const mid = Math.max(0, Math.floor(item.from / 2));
          val.textContent = String(mid);
          trackTimer(180, () => {
            if (generation === fxGeneration && val.isConnected) val.textContent = "0";
          });
        }
      }
      triggerImpactFx(ctx, 1, struck);
      await wait(380);
      break;
    }

    case "angelBanish": {
      const el = ctx.cardElement(cue.cardId);
      const box = elementBox(ctx.stage, el);
      addTransientClass(el, "fx-angel-flash", 520);
      if (box) {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        playCardDreamDissolve(ctx, el);
        emitStardust(el, "gold", 18);
        emitStardust(el, "lavender", 10);
        spawnRing(ctx.fxLayer, cx, cy, "fx-ring fx-ring-halo", 620);
        spawnParticles(ctx.fxLayer, cx, cy, 12, "fx-p-halo", 75, 620, -20);
      }
      triggerImpactFx(ctx, 1, [el]);
      await wait(840);
      break;
    }

    case "petReturn": {
      const el = ctx.cardElement(cue.cardId);
      addTransientClass(el, "fx-pet-glow", 920);
      const ban = ctx.zoneRect("zBan");
      if (ban) {
        const cx = ban.x + ban.w / 2;
        const cy = ban.y + ban.h / 2;
        spawnRing(ctx.fxLayer, cx, cy, "fx-ring fx-ring-gold", 700);
        spawnParticles(ctx.fxLayer, cx, cy, 12, "fx-p-gold", 70, 780, -35);
      }
      await wait(200);
      break;
    }

    case "deckShuffle": {
      const targets = snapshot.zones.visions
        .slice(0, 8)
        .map((id, idx) => ({ el: ctx.cardElement(id), idx }));
      for (const { el, idx } of targets) {
        if (!el) continue;
        const cls = idx % 2 === 0 ? "fx-riffle-l" : "fx-riffle-r";
        el.style.setProperty("--riffle-delay", `${idx * 24}ms`);
        addTransientClass(el, cls, 420);
      }
      await wait(280);
      break;
    }

    case "unlockRoom": {
      const room = ctx.zoneRect("zRoom");
      if (room) {
        const cx = room.x + room.w / 2;
        const cy = room.y + room.h / 2;
        spawnRing(ctx.fxLayer, cx, cy, "fx-ring fx-ring-unlock", 680);
        const key = spawnElement(ctx.fxLayer, "fx-keyhole", 560);
        key.style.left = `${Math.round(cx)}px`;
        key.style.top = `${Math.round(cy)}px`;
        key.innerHTML =
          '<svg width="46" height="46" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="9" r="4"/><path d="M10 12h4l1.5 8h-7z"/></svg>';
        ctx.particles?.playUnlockRoom(room);
        spawnParticles(ctx.fxLayer, cx, cy, 12, "fx-p-gold", 85, 640);
      }
      await wait(360);
      break;
    }

    case "fearEnter": {
      const level = Math.min(3, Math.max(1, cue.appearances));
      const vig = spawnElement(ctx.fxLayer, `fx-fear-vignette fx-vig-${level}`, 900);
      vig.dataset.level = String(level);
      // Appearance 1 is a mild impact; a returning fear (2/3) lands at tier 3
      // with the extra 120ms crimson edge vignette.
      triggerImpactFx(ctx, 3, [ctx.cardElement(cue.cardId)], { vignette: true });
      await wait(380);
      break;
    }

    case "fearCrumble": {
      const el = ctx.cardElement(cue.cardId);
      const box = elementBox(ctx.stage, el);
      triggerImpactFx(ctx, 3, [el], { vignette: true });
      if (box) {
        playCardDreamDissolve(ctx, el);
        emitStardust(el, "lavender", 24);
        emitStardust(el, "gold", 12);
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        const cracks = spawnElement(ctx.fxLayer, "fx-fracture fx-fracture-crimson", 960);
        cracks.style.left = `${Math.round(box.x)}px`;
        cracks.style.top = `${Math.round(box.y)}px`;
        cracks.style.width = `${Math.round(box.w)}px`;
        cracks.style.height = `${Math.round(box.h)}px`;
        ctx.particles?.playFearDissolve(box);
        spawnParticles(ctx.fxLayer, cx, cy, 20, "fx-p-ash", 110, 1050, -55);
      }
      await wait(880);
      break;
    }

    case "fearEscape": {
      const el = ctx.cardElement(cue.cardId);
      const box = elementBox(ctx.stage, el);
      addTransientClass(el, "fx-angel-flash", 520);
      if (box) {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        spawnRing(ctx.fxLayer, cx, cy, "fx-ring fx-ring-lucid", 780);
        ctx.particles?.playFearEscape(box);
        spawnParticles(ctx.fxLayer, cx, cy, 18, "fx-p-gold", 115, 820, -25);
      }
      await wait(420);
      break;
    }

    case "nightmareJolt": {
      spawnElement(ctx.fxLayer, "fx-nightmare-jolt", 680);
      triggerImpactFx(ctx, 3, [], { vignette: true });
      await wait(540);
      break;
    }

    case "heavenShield": {
      const stageRect = ctx.stage.getBoundingClientRect();
      const entries = cue.cardIds.map((id) => {
        const el = ctx.cardElement(id);
        return { el, box: elementBox(ctx.stage, el, stageRect) };
      });
      for (const { el, box } of entries) {
        addTransientClass(el, "fx-heaven-blocked", 680);
        if (box) {
          const shield = spawnElement(ctx.fxLayer, "fx-heaven-shield", 680);
          shield.style.left = `${Math.round(box.x - 4)}px`;
          shield.style.top = `${Math.round(box.y - 4)}px`;
          shield.style.width = `${Math.round(box.w + 8)}px`;
          shield.style.height = `${Math.round(box.h + 8)}px`;
        }
      }
      await wait(480);
      break;
    }

    case "partnerDrain": {
      const stageRect = ctx.stage.getBoundingClientRect();
      const entries = cue.cardIds.map((id) => {
        const el = ctx.cardElement(id);
        return { el, pt: valCenter(ctx.stage, el, stageRect) };
      });
      const struck: HTMLElement[] = [];
      for (const { el, pt } of entries) {
        if (el) struck.push(el);
        addTransientClass(el, "fx-drain-flash", 560);
        if (pt) {
          const badge = spawnElement(ctx.fxLayer, "fx-float-badge", 860);
          badge.textContent = `-${cue.amount ?? 2}`;
          badge.style.left = `${Math.round(pt.x)}px`;
          badge.style.top = `${Math.round(pt.y)}px`;
        }
      }
      triggerImpactFx(ctx, 1, struck);
      await wait(420);
      break;
    }

    case "bossSlam": {
      const stageRect = ctx.stage.getBoundingClientRect();
      const entries = cue.actorIds.map((id) => {
        const el = ctx.cardElement(id);
        return { el, box: elementBox(ctx.stage, el, stageRect) };
      });
      const struck: HTMLElement[] = [];
      for (const { el, box } of entries) {
        if (el) struck.push(el);
        addTransientClass(el, "fx-boss-slam", 520);
        if (box) {
          spawnRing(ctx.fxLayer, box.x + box.w / 2, box.y + box.h / 2, "fx-ring fx-ring-threat", 520);
        }
      }
      triggerImpactFx(ctx, 2, struck);
      await wait(320);
      break;
    }

    case "exLock": {
      const stageRect = ctx.stage.getBoundingClientRect();
      const entries = cue.cardIds.map((id) => {
        const el = ctx.cardElement(id);
        return { el, box: elementBox(ctx.stage, el, stageRect) };
      });
      const struck: HTMLElement[] = [];
      for (const { el, box } of entries) {
        if (el) struck.push(el);
        addTransientClass(el, "fx-ex-lock", 540);
        if (box) {
          spawnRing(ctx.fxLayer, box.x + box.w / 2, box.y + box.h / 2, "fx-ring fx-ring-violet", 540);
        }
      }
      triggerImpactFx(ctx, 2, struck);
      await wait(360);
      break;
    }

    case "darkSinge": {
      const el = ctx.cardElement(cue.cardId);
      const box = elementBox(ctx.stage, el);
      addTransientClass(el, "fx-dark-singe", 520);
      if (box) {
        const card = snapshot.cards[cue.cardId];
        if (card?.kind === "loc" && card.tone === "b") {
          ctx.particles?.playLocationFlake(box, "bright");
        }
        spawnParticles(
          ctx.fxLayer,
          box.x + box.w / 2,
          box.y + box.h / 2,
          10,
          "fx-p-singe",
          Math.max(box.w, box.h) * 0.5,
          560,
          -20,
        );
      }
      triggerImpactFx(ctx, 1, [el]);
      await wait(360);
      break;
    }

    case "enemyShove": {
      addTransientClass(ctx.cardElement(cue.enemyId), "fx-shove-lunge", 360);
      addTransientClass(ctx.cardElement(cue.victimId), "fx-shove-bump", 420);
      await wait(280);
      break;
    }

    /* ── Phase 1.2 resolver cue VFX (spec §1.2 A–C) ─────────────────────────── */

    case "dentistPullFront": {
      const zone = zoneBox(ctx, "zVis");
      const count = Math.max(0, Math.min(3, Math.floor(cue.meta.count)));
      if (zone && count > 0) {
        const duration = dur(420);
        for (let index = 0; index < count; index++) {
          const ghost = document.createElement("div");
          ghost.className = "ghost-card-back ghost-card-back--dentist";
          ghost.setAttribute("aria-hidden", "true");
          ghost.style.left = `${Math.round(zone.x + 10)}px`;
          ghost.style.top = `${Math.round(zone.y + 14)}px`;
          ghost.style.width = `${Math.round(zone.w)}px`;
          ghost.style.height = `${Math.round(zone.h)}px`;
          ghost.style.zIndex = "40";
          ctx.fxLayer.appendChild(ghost);
          animateTemporary(
            ghost,
            [
              {
                transform: "translate(0px, 0px) rotate(0deg) scale(1)",
                boxShadow: "0 10px 22px rgba(5, 7, 25, 0.5), inset 0 0 0 1px rgba(255, 235, 190, 0.08)",
                offset: 0,
              },
              {
                transform: "translate(-48px, -18px) rotate(-4deg) scale(1.06)",
                boxShadow: "0 18px 34px rgba(5, 7, 25, 0.6), 0 0 12px rgba(255, 255, 255, 0.18)",
                offset: 0.52,
              },
              { transform: "translate(-38px, -10px) rotate(-2deg) scale(1.03)", offset: 0.72 },
              {
                transform: "translate(0px, 0px) rotate(0deg) scale(1)",
                boxShadow: "0 0 18px rgba(255, 255, 255, 0.75), 0 0 6px rgba(255, 255, 255, 0.9)",
                offset: 1,
              },
            ],
            { duration, delay: index * stagger, easing: "cubic-bezier(0.24, 0.82, 0.3, 1)" },
            "ghost-card-back--css-slam",
            duration + index * stagger + 110,
          );
        }
      }
      await wait(dur(320));
      break;
    }

    case "devilSummonTop": {
      const zone = zoneBox(ctx, "zVis");
      const zoneEl = document.getElementById("zVis");
      addTransientClass(zoneEl, "cue-devil-veins", dur(550));
      if (zone) {
        const overlay = document.createElement("div");
        overlay.className = "devil-veins-overlay";
        overlay.setAttribute("aria-hidden", "true");
        overlay.style.left = `${Math.round(zone.x - 16)}px`;
        overlay.style.top = `${Math.round(zone.y - 16)}px`;
        overlay.style.width = `${Math.round(zone.w + 32)}px`;
        overlay.style.height = `${Math.round(zone.h + 32)}px`;
        ctx.fxLayer.appendChild(overlay);
        removeOnAnimationEnd(overlay, dur(620));
      }
      await wait(dur(380));
      break;
    }

    case "momTuckBottom": {
      // The persistent flag is driven by visionKnowledge in fear-imminent.layer;
      // clearing here keeps direct cue playback honest too.
      document.getElementById("zVis")?.classList.remove("visions-fear-imminent");
      const zone = zoneBox(ctx, "zVis");
      if (zone) {
        const ghost = document.createElement("div");
        ghost.className = "ghost-card-back ghost-card-back--mom";
        ghost.setAttribute("aria-hidden", "true");
        ghost.style.left = `${Math.round(zone.x)}px`;
        ghost.style.top = `${Math.round(zone.y)}px`;
        ghost.style.width = `${Math.round(zone.w)}px`;
        ghost.style.height = `${Math.round(zone.h)}px`;
        ghost.style.zIndex = "1";
        ctx.fxLayer.appendChild(ghost);
        animateTemporary(
          ghost,
          [
            { transform: "translateY(0px) scale(1)", opacity: 1 },
            { transform: "translateY(8px) scale(0.98)", opacity: 0.85, offset: 0.55 },
            { transform: "translateY(18px) scale(0.94)", opacity: 0 },
          ],
          { duration: dur(480), easing: "cubic-bezier(0.3, 0.6, 0.4, 1)" },
          "ghost-card-back--css-mom",
          dur(480) + 110,
        );
      }
      await wait(dur(300));
      break;
    }

    case "mateSplitLocations": {
      const zone = zoneBox(ctx, "zLoc");
      if (zone) {
        const promoted = document.createElement("div");
        promoted.className = "ghost-card-back ghost-slab ghost-card-back--promoted";
        promoted.setAttribute("aria-hidden", "true");
        promoted.style.left = `${Math.round(zone.x)}px`;
        promoted.style.top = `${Math.round(zone.y)}px`;
        promoted.style.width = `${Math.round(zone.w)}px`;
        promoted.style.height = `${Math.round(zone.h)}px`;
        promoted.style.zIndex = "61";
        ctx.fxLayer.appendChild(promoted);
        animateTemporary(
          promoted,
          [
            {
              transform: "translateY(-14px) scale(0.96)",
              opacity: 0.35,
              boxShadow: "0 0 0 rgba(251, 191, 36, 0)",
              offset: 0,
            },
            {
              transform: "translateY(-6px) scale(1)",
              opacity: 1,
              boxShadow:
                "0 0 22px rgba(251, 191, 36, 0.42), 0 0 32px rgba(244, 114, 182, 0.32), inset 0 0 0 1px rgba(255, 228, 170, 0.55)",
              offset: 0.55,
            },
            {
              transform: "translateY(0px) scale(1)",
              opacity: 1,
              boxShadow:
                "0 0 24px rgba(251, 191, 36, 0.5), 0 0 36px rgba(244, 114, 182, 0.38), inset 0 0 0 1px rgba(255, 228, 170, 0.68)",
              offset: 1,
            },
          ],
          { duration: dur(450), easing: "cubic-bezier(0.22, 0.82, 0.28, 1)" },
          "ghost-card-back--css-promoted",
          dur(450) + 120,
        );
        if (cue.meta.buriedId) {
          const buried = document.createElement("div");
          buried.className = "ghost-card-back ghost-slab ghost-card-back--buried";
          buried.setAttribute("aria-hidden", "true");
          buried.style.left = `${Math.round(zone.x)}px`;
          buried.style.top = `${Math.round(zone.y)}px`;
          buried.style.width = `${Math.round(zone.w)}px`;
          buried.style.height = `${Math.round(zone.h)}px`;
          buried.style.zIndex = "58";
          ctx.fxLayer.appendChild(buried);
          const delay = reducedMotion ? 0 : 60;
          animateTemporary(
            buried,
            [
              { transform: "translateY(0px) scale(1)", opacity: 0.9 },
              { transform: "translateY(6px) scale(0.96)", opacity: 0.7, offset: 0.55 },
              { transform: "translateY(14px) scale(0.93)", opacity: 0 },
            ],
            {
              duration: dur(450),
              delay,
              easing: "cubic-bezier(0.26, 0.7, 0.32, 1)",
            },
            "ghost-card-back--css-buried",
            dur(450) + delay + 120,
          );
        }
      }
      addTransientClass(document.getElementById("zLoc"), "cue-mate-split", dur(450));
      await wait(dur(320));
      break;
    }

    case "bullyYankEnemy": {
      const stageRect = ctx.stage.getBoundingClientRect();
      const targetId = cue.targetIds[0];
      const targetEl = targetId ? ctx.cardElement(targetId) : undefined;
      const zvis = zoneBox(ctx, "zVis", stageRect);
      const sourceBox = elementBox(ctx.stage, ctx.cardElement(cue.sourceId), stageRect);
      const targetBox = elementBox(ctx.stage, targetEl, stageRect);
      const start = sourceBox ? centerOf(sourceBox) : zvis ? { x: zvis.x + zvis.w / 2, y: zvis.y } : null;
      const end = zvis ? { x: zvis.x + zvis.w / 2, y: zvis.y + zvis.h } : null;
      if (start && end) {
        const dims = stageSize(ctx.stage);
        const midX = (start.x + end.x) / 2 + 10;
        const midY = (start.y + end.y) / 2 - 24;
        const svg = createTetherSvg(
          "bully-tether-svg",
          "bully-tether",
          `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`,
          dims,
        );
        ctx.fxLayer.appendChild(svg);
        removeOnAnimationEnd(svg, dur(240));
      }
      if (targetEl && targetId) {
        const duration = dur(380);
        const lead = dur(180);
        addTransientClass(targetEl, "fx-bully-yank", duration + lead + 100);
        const to = targetEl.style.transform;
        let from = ctx.previousCardBox?.(targetId) ?? null;
        if (
          !from ||
          !targetBox ||
          (Math.abs(from.x - targetBox.x) < 0.5 && Math.abs(from.y - targetBox.y) < 0.5)
        ) {
          from = zvis;
        }
        if (to && from) {
          const fromT = `translate(${Math.round(from.x)}px, ${Math.round(from.y)}px) rotate(-8deg) scale(0.86)`;
          let animation: Animation | null = null;
          if (!reducedMotion && typeof targetEl.animate === "function") {
            try {
              animation = trackAnimation(
                targetEl.animate(
                  [
                    { transform: fromT, filter: "brightness(0.82) saturate(0.7)" },
                    { transform: to, filter: "brightness(1.08) saturate(1.05)" },
                  ],
                  {
                    duration,
                    delay: lead,
                    easing: "cubic-bezier(0.2, 1.35, 0.4, 1)",
                    fill: "backwards",
                  },
                ),
              );
            } catch {
              animation = null;
            }
          }
          if (!reducedMotion && !animation) {
            addTransientClass(targetEl, "fx-bully-yank--css", duration + lead + 80);
          }
        }
      }
      await wait(dur(560));
      break;
    }

    case "hearthSweep": {
      const stageRect = ctx.stage.getBoundingClientRect();
      const dims = stageSize(ctx.stage);
      const locEl = ctx.cardElement(cue.sourceId);
      const locBox = elementBox(ctx.stage, locEl, stageRect);
      const zloc = zoneBox(ctx, "zLoc", stageRect);
      const zvis = zoneBox(ctx, "zVis", stageRect);
      const targets = cue.targetIds.map((id, index) => {
        const el = ctx.cardElement(id);
        return { el, box: elementBox(ctx.stage, el, stageRect), index };
      });
      const center = locBox ? centerOf(locBox) : zloc ? centerOf(zloc) : null;
      if (center) {
        const base = Math.round(Math.min(dims.w, dims.h) * 0.42);
        const ring = document.createElement("div");
        ring.className = "hearth-ring hearth-sweep-ring";
        ring.setAttribute("aria-hidden", "true");
        ring.style.left = `${Math.round(center.x - base / 2)}px`;
        ring.style.top = `${Math.round(center.y - base / 2)}px`;
        ring.style.width = `${base}px`;
        ring.style.height = `${base}px`;
        ctx.fxLayer.appendChild(ring);
        animateTemporary(
          ring,
          [
            { transform: "scale(0.2)", opacity: 0.95 },
            { transform: "scale(1.15)", opacity: 0.82, offset: 0.48 },
            { transform: "scale(2.8)", opacity: 0 },
          ],
          { duration: dur(600), easing: "cubic-bezier(0.16, 0.8, 0.3, 1)" },
          "hearth-ring--css",
          dur(600) + 110,
        );
      }
      if (locEl) addTransientClass(locEl, "fx-hearth-loc", dur(640));
      const dest = zvis ? centerOf(zvis) : null;
      for (const { el, box, index } of targets) {
        if (!el) continue;
        addTransientClass(el, "fx-hearth-source", dur(520));
        if (!box || !dest) continue;
        const clone = cloneCardFace(el, box, "ghost-clone--hearth hearth-clone");
        const dx = dest.x - (box.x + box.w / 2);
        const dy = dest.y - (box.y + box.h / 2);
        clone.style.setProperty("--hearth-dx", `${Math.round(dx)}px`);
        clone.style.setProperty("--hearth-dy", `${Math.round(dy)}px`);
        ctx.fxLayer.appendChild(clone);
        const delay = reducedMotion ? 0 : index * 45;
        const duration = dur(460);
        animateTemporary(
          clone,
          [
            { transform: "translate(0px, 0px) rotate(0deg) scale(1)", opacity: 1 },
            {
              transform: `translate(${Math.round(dx * 0.5)}px, ${Math.round(dy * 0.5 - 18)}px) rotate(-3deg) scale(0.88)`,
              opacity: 0.94,
              offset: 0.52,
            },
            {
              transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px) rotate(-6deg) scale(0.75)`,
              opacity: 0,
            },
          ],
          { duration, delay, easing: "cubic-bezier(0.24, 0.78, 0.3, 1)" },
          "ghost-clone--css-hearth",
          duration + delay + 110,
        );
      }
      await wait(dur(400));
      break;
    }

    case "sunbeamDissolve": {
      const stageRect = ctx.stage.getBoundingClientRect();
      const entries = cue.targetIds.map((id) => {
        const el = ctx.cardElement(id);
        return { el, box: elementBox(ctx.stage, el, stageRect) };
      });
      for (const { el, box } of entries) {
        if (!el) continue;
        addTransientClass(el, "fx-sunbeam-source", dur(560));
        if (!box) continue;
        const shaft = document.createElement("div");
        shaft.className = "sunbeam-shaft";
        shaft.setAttribute("aria-hidden", "true");
        shaft.style.left = `${Math.round(box.x - box.w * 0.16)}px`;
        shaft.style.top = `${Math.round(box.y - 12)}px`;
        shaft.style.width = `${Math.round(box.w * 1.32)}px`;
        shaft.style.height = `${Math.round(box.h + 24)}px`;
        ctx.fxLayer.appendChild(shaft);
        removeOnAnimationEnd(shaft, dur(580));
        const clone = cloneCardFace(el, box, "ghost-clone--sunbeam sunbeam-clone");
        ctx.fxLayer.appendChild(clone);
        animateTemporary(
          clone,
          [
            { transform: "translateY(0px) scale(1)", filter: "brightness(1) blur(0px)", opacity: 1 },
            { transform: "translateY(-22px) scale(1.04)", filter: "brightness(2.2) blur(4px)", opacity: 0 },
          ],
          { duration: dur(520), easing: "cubic-bezier(0.22, 0.72, 0.28, 1)" },
          "ghost-clone--css-sunbeam",
          dur(520) + 110,
        );
      }
      await wait(dur(360));
      break;
    }

    case "memoryFade": {
      const stageRect = ctx.stage.getBoundingClientRect();
      const entries = cue.targetIds.map((id) => {
        const el = ctx.cardElement(id);
        return { el, box: elementBox(ctx.stage, el, stageRect) };
      });
      const filter = "sepia(0.85) contrast(0.8) blur(5px)";
      for (const { el, box } of entries) {
        if (!el) continue;
        addTransientClass(el, "fx-memory-fade-source", dur(800));
        if (!box) continue;
        const clone = cloneCardFace(el, box, "ghost-clone--memory-fade memory-fade-clone");
        ctx.fxLayer.appendChild(clone);
        animateTemporary(
          clone,
          [
            { transform: "translate(0px, 0px)", filter, opacity: 1 },
            { transform: "translate(10px, -8px)", filter, opacity: 0 },
          ],
          { duration: dur(750), easing: "cubic-bezier(0.3, 0.2, 0.35, 1)" },
          "ghost-clone--css-memory-fade",
          dur(750) + 110,
        );
      }
      await wait(dur(440));
      break;
    }

    case "toneShift": {
      const toneKey = cue.meta.tone === "b" ? "bright" : cue.meta.tone === "d" ? "dark" : "uncertain";
      const dims = stageSize(ctx.stage);
      const wash = document.createElement("div");
      wash.className = `tone-wash tone-wipe tone-wash--${toneKey}`;
      wash.setAttribute("aria-hidden", "true");
      wash.style.width = `${Math.round(dims.w)}px`;
      wash.style.height = `${Math.round(dims.h)}px`;
      ctx.fxLayer.appendChild(wash);
      removeOnAnimationEnd(wash, dur(600));
      addTransientClass(
        document.getElementById("stage-bg"),
        `tone-wash-bg tone-wash-bg--${toneKey}`,
        dur(560),
      );
      const el = ctx.cardElement(cue.sourceId);
      if (el) {
        addTransientClass(el, `fx-tone-wash fx-tone-wash--${toneKey}`, dur(560));
        const badge = el.querySelector<HTMLElement>(".tg");
        if (badge) addTransientClass(badge, "fx-tone-flip", dur(560));
      }
      await wait(dur(380));
      break;
    }

    case "workDrain": {
      const targetId = cue.targetIds[0];
      const el = targetId ? ctx.cardElement(targetId) : undefined;
      const box = elementBox(ctx.stage, el);
      if (el) {
        const duration = dur(480);
        const depressMs = dur(140);
        addTransientClass(el, "fx-work-drain", duration);
        let animation: Animation | null = null;
        if (!reducedMotion && typeof el.animate === "function") {
          try {
            animation = trackAnimation(
              el.animate(
                [
                  { translate: "0 0", offset: 0 },
                  { translate: "0 3px", offset: 0.3 },
                  { translate: "0 3px", offset: 0.68 },
                  { translate: "0 0", offset: 1 },
                ],
                { duration: depressMs, easing: "ease-out" },
              ),
            );
          } catch {
            animation = null;
          }
        }
        if (!reducedMotion && !animation) {
          addTransientClass(el, "fx-work-drain--css", depressMs + 40);
        }
        const inner = el.querySelector<HTMLElement>(".in");
        if (!reducedMotion && inner && typeof inner.animate === "function") {
          try {
            trackAnimation(
              inner.animate(
                [
                  { filter: "saturate(1)", offset: 0 },
                  { filter: "saturate(0.6)", offset: 0.22 },
                  { filter: "saturate(0.6)", offset: 0.72 },
                  { filter: "saturate(1)", offset: 1 },
                ],
                { duration, easing: "ease-out" },
              ),
            );
          } catch {
            /* resting tint from the board still communicates the drained state */
          }
        }
      }
      if (box) {
        const ripple = document.createElement("div");
        ripple.className = "tax-ripple";
        ripple.setAttribute("aria-hidden", "true");
        ripple.style.left = `${Math.round(box.x - 5)}px`;
        ripple.style.top = `${Math.round(box.y - 5)}px`;
        ripple.style.width = `${Math.round(box.w + 10)}px`;
        ripple.style.height = `${Math.round(box.h + 10)}px`;
        ctx.fxLayer.appendChild(ripple);
        removeOnAnimationEnd(ripple, dur(540));
        const badge = document.createElement("div");
        badge.className = "tax-rest-badge";
        badge.setAttribute("aria-hidden", "true");
        badge.innerHTML =
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/></svg>';
        badge.style.left = `${Math.round(box.x + box.w / 2)}px`;
        badge.style.top = `${Math.round(box.y - 8)}px`;
        ctx.fxLayer.appendChild(badge);
        removeOnAnimationEnd(badge, dur(600));
      }
      triggerImpactFx(ctx, 1, [el]);
      await wait(dur(260));
      break;
    }

    case "bffEchoTether": {
      const stageRect = ctx.stage.getBoundingClientRect();
      const targetId = cue.targetIds[0];
      const sourceEl = ctx.cardElement(cue.sourceId);
      const targetEl = targetId ? ctx.cardElement(targetId) : undefined;
      const sourceBox = elementBox(ctx.stage, sourceEl, stageRect);
      const targetBox = elementBox(ctx.stage, targetEl, stageRect);
      const zvis = zoneBox(ctx, "zVis", stageRect);
      const sourceCenter = sourceBox ? centerOf(sourceBox) : zvis ? centerOf(zvis) : null;
      if (sourceCenter && targetBox) {
        const dims = stageSize(ctx.stage);
        const end = { x: targetBox.x + targetBox.w / 2, y: targetBox.y + 4 };
        const controlX = (sourceCenter.x + end.x) / 2;
        const controlY =
          Math.min(sourceCenter.y, end.y) -
          Math.max(54, Math.min(150, Math.abs(end.x - sourceCenter.x) * 0.24));
        const svg = createTetherSvg(
          "bff-tether-svg",
          "bff-tether",
          `M ${sourceCenter.x.toFixed(1)} ${sourceCenter.y.toFixed(1)} Q ${controlX.toFixed(1)} ${controlY.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`,
          dims,
        );
        ctx.fxLayer.appendChild(svg);
        removeOnAnimationEnd(svg, dur(580));

        const pill = document.createElement("div");
        pill.className = `bff-echo-pill${cue.meta.upgraded ? " bff-echo-pill--upgraded" : ""}`;
        pill.setAttribute("aria-hidden", "true");
        pill.textContent = cue.meta.upgraded ? "UPGRADED ECHO" : "ECHO";
        pill.style.left = `${Math.round(end.x)}px`;
        pill.style.top = `${Math.round(targetBox.y - 10)}px`;
        ctx.fxLayer.appendChild(pill);
        removeOnAnimationEnd(pill, dur(620));
      }
      if (sourceEl) addTransientClass(sourceEl, "fx-bff-source", dur(580));
      if (targetEl) addTransientClass(targetEl, "fx-bff-target", dur(580));
      await wait(dur(340));
      break;
    }

    case "hellEscalationFlip": {
      const step = Math.max(1, Math.floor(cue.meta.step));
      const dealMs = dur(Math.max(120, 340 - step * 35));
      const targetId = cue.targetIds[0];
      const el = targetId ? ctx.cardElement(targetId) : undefined;
      if (el) {
        el.style.setProperty("--hell-deal-ms", `${dealMs}ms`);
        addTransientClass(el, "fx-hell-flip", dealMs + 260);
        const inner = el.querySelector<HTMLElement>(".in");
        if (inner) {
          let animation: Animation | null = null;
          if (!reducedMotion && typeof inner.animate === "function") {
            try {
              // The deal replaces the card's flip, which has all but landed. Two
              // transform animations on one element also cannot run off the main
              // thread, so end the hidden one.
              for (const running of inner.getAnimations?.() ?? []) {
                if ((running as CSSAnimation).animationName?.startsWith("card-flip-")) running.cancel();
              }
              animation = trackAnimation(
                inner.animate(
                  [
                    {
                      transform: "translateY(-34px) rotate(-8deg) scale(0.86)",
                      opacity: 0.25,
                      filter: "brightness(2.6) saturate(1.4)",
                    },
                    {
                      transform: "translateY(4px) rotate(2deg) scale(1.03)",
                      opacity: 1,
                      filter: "brightness(1.3) saturate(1.15)",
                      offset: 0.62,
                    },
                    {
                      transform: "translateY(0px) rotate(0deg) scale(1)",
                      opacity: 1,
                      filter: "brightness(1) saturate(1)",
                    },
                  ],
                  // `backwards` avoids pinning the final keyframe, so `.in` returns
                  // to CSS (materiality tilt / the base card transform) after the deal.
                  { duration: dealMs, easing: "cubic-bezier(0.2, 1.12, 0.35, 1)", fill: "backwards" },
                ),
              );
            } catch {
              animation = null;
            }
          }
          if (!reducedMotion && !animation) {
            addTransientClass(el, "fx-hell-flip--css", dealMs + 40);
          }
        }
      }

      const root = ctx.root ?? document.getElementById("app-root") ?? ctx.stage;
      if (hellHost && hellHost !== root) {
        hellHost.style.removeProperty("--hell-vignette");
        hellHost.classList.remove("hell-vignette-host");
      }
      hellHost = root;
      clearHellTimers();
      const generation = hellGeneration;
      root.classList.add("hell-vignette-host");
      root.style.setProperty("--hell-vignette", String(Math.min(0.75, step * 0.12)));
      // The embers hold through the deal animation; decay starts only once this
      // flip has finished, i.e. 650ms after the last deal (fast mode skips wait).
      await wait(dealMs);
      if (generation !== hellGeneration || hellHost !== root) break;
      // Hold the embers while Hell keeps flipping, then let the box-shadow ease out.
      hellDecayTimer = window.setTimeout(() => {
        hellDecayTimer = null;
        root.style.setProperty("--hell-vignette", "0");
        hellClassTimer = window.setTimeout(() => {
          hellClassTimer = null;
          if (hellHost === root) {
            root.classList.remove("hell-vignette-host");
            hellHost = null;
          }
        }, 700);
      }, 650);
      break;
    }

    case "cardDeal":
    case "locationArrive":
    case "challengeReveal":
    case "upgradeChosen":
    case "turnEnd":
      break;
  }
}
