/**
 * Feel FX canvas — the single pooled 2D overlay for spec §3 choreography.
 *
 * One fixed, pointer-transparent `<canvas id="fx-canvas">` is mounted lazily at
 * `document.body` when the first effect is emitted. It is capped at DPR 2,
 * owns a fixed ring buffer of 120 reusable particle structs (bursts + trails)
 * plus a small fixed pulse ring, and runs exactly one rAF loop that stops as
 * soon as no particles, pulses, targeting arc or intent tether is active.
 * Nothing here allocates a particle object during a frame; emission only
 * overwrites preallocated structs.
 *
 * Public API (stable — other modules import `getFeelFx()`):
 *
 *   const fx = getFeelFx();
 *   fx.burst(cardEl, { tone: "gold", count: 18 });        // stardust burst
 *   fx.stardustBurst(rect, { tone: "lavender" });         // same, long name
 *   fx.trail(memoryEl, "bright");                         // trail to the score
 *   fx.trail(memoryEl, { x, y, w, h });                   // caller-supplied target
 *   fx.stardustTrail(memoryEl, "dark", { count: 8 });     // long-name alias
 *   fx.pulse(memoryEl, { tone: "gold" });                 // target ring pulse
 *   fx.setTargeting({ source, candidates, pointer });     // layer / callers
 *   fx.setPointer({ x, y });                              // hot pointer updates
 *   fx.setTethers([{ from: enemyEl, to: allyEl }]);       // intent tethers
 *   fx.clear(); fx.destroy();
 *
 * Calling any method is a safe no-op under happy-dom (no 2D context), when
 * `document.body` is unavailable, for `prefers-reduced-motion: reduce`, or
 * after `destroy()` (the next `getFeelFx()` creates a fresh controller).
 * Score trails resolve `.contest-drawer__score [data-score="bright"|"dark"]`
 * first and fall back to the left/right side of `#contest-scale-bar`; pass an
 * Element / DOMRect / {x,y,w,h} to target a waking-overlay score instead.
 */

export type FeelTone = "gold" | "lavender";
export type FeelScoreSide = "bright" | "dark";

export interface FeelPoint {
  x: number;
  y: number;
}

export interface FeelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type RectMeasurement = {
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
};

export type FeelRectInput =
  | Element
  | DOMRect
  | FeelRect
  | { left: number; top: number; width: number; height: number };

export interface BurstOptions {
  tone?: FeelTone;
  count?: number;
  /** Starting spread around the source, CSS px. Defaults from the rect size. */
  spreadPx?: number;
  lifeMs?: number;
  seed?: number;
  /**
   * Suppress a burst from the same centre within 80ms (default true). This
   * lets effects.ts and the fallback cue layer both emit without doubling the
   * dust; pass `false` to stack bursts deliberately.
   */
  coalesce?: boolean;
}

export interface TrailOptions {
  tone?: FeelTone;
  count?: number;
  durationMs?: number;
  staggerMs?: number;
  delayMs?: number;
  arcLiftPx?: number;
  seed?: number;
}

export interface PulseOptions {
  tone?: FeelTone;
  durationMs?: number;
  expandPx?: number;
  width?: number;
}

export interface TargetingInput {
  source: FeelRectInput | null;
  candidates: ReadonlyArray<FeelRectInput>;
  pointer?: FeelPoint | null;
}

export interface TetherInput {
  from: FeelRectInput;
  to: FeelRectInput;
}

export interface FeelFxStats {
  mounted: boolean;
  running: boolean;
  particles: number;
  particleCapacity: number;
  pulses: number;
  tethers: number;
  targeting: boolean;
  pointer: boolean;
  snapped: boolean;
  dpr: number;
  width: number;
  height: number;
  frames: number;
  emitted: number;
}

const FEEL_CANVAS_ID = "fx-canvas";
const FEEL_Z_INDEX = 55;
export const FEEL_MAX_PARTICLES = 120;
const FEEL_MAX_PULSES = 8;
/** Room for every enemy → ally pair of a crowded scene (e.g. 4 × 6). */
const FEEL_MAX_TETHERS = 24;
const FEEL_MAX_CANDIDATES = 32;
export const SNAP_DISTANCE_PX = 36;
const FEEL_BURST_COALESCE_MS = 80;
const FEEL_MAX_BURST_HISTORY = 8;

const TAU = Math.PI * 2;

const GOLD_CORE = "rgb(255, 229, 168)";
const GOLD_GLOW = "rgb(255, 196, 98)";
const LAVENDER_CORE = "rgb(218, 203, 255)";
const LAVENDER_GLOW = "rgb(166, 132, 255)";
const GOLD_STROKE = "rgb(255, 218, 130)";
const VIOLET_STROKE = "rgb(188, 154, 255)";
/** Hoisted so the frame loop never allocates a dash array. */
const NO_DASH: number[] = [];
const TETHER_DASH: number[] = [6, 7];

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** DPR clamped to the spec's 1..2 window (bad/zero values fall back to 1). */
export function clampDpr(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  return Math.min(2, Math.max(1, value));
}

/** Convert an Element, DOMRect or plain rectangle into viewport CSS pixels. */
export function toFeelRect(input: FeelRectInput | null | undefined): FeelRect | null {
  if (!input) return null;
  try {
    const measured = input as { getBoundingClientRect?: () => RectMeasurement };
    if (typeof measured.getBoundingClientRect === "function") {
      const rect = measured.getBoundingClientRect();
      return {
        x: finite(rect.left, finite(rect.x, 0)),
        y: finite(rect.top, finite(rect.y, 0)),
        w: Math.max(0, finite(rect.width, 0)),
        h: Math.max(0, finite(rect.height, 0)),
      };
    }
    const box = input as { left?: number; top?: number; width?: number; height?: number };
    if (typeof box.left === "number" || typeof box.top === "number") {
      return {
        x: finite(box.left, 0),
        y: finite(box.top, 0),
        w: Math.max(0, finite(box.width, 0)),
        h: Math.max(0, finite(box.height, 0)),
      };
    }
    const plain = input as { x?: number; y?: number; w?: number; h?: number; width?: number; height?: number };
    if (typeof plain.x === "number" || typeof plain.y === "number") {
      return {
        x: finite(plain.x, 0),
        y: finite(plain.y, 0),
        w: Math.max(0, finite(plain.w ?? plain.width, 0)),
        h: Math.max(0, finite(plain.h ?? plain.height, 0)),
      };
    }
  } catch {
    return null;
  }
  return null;
}

/** Shortest distance from a point to a rectangle (0 while inside). */
function distanceToRect(px: number, py: number, rect: FeelRect): number {
  const dx = px < rect.x ? rect.x - px : px > rect.x + rect.w ? px - (rect.x + rect.w) : 0;
  const dy = py < rect.y ? rect.y - py : py > rect.y + rect.h ? py - (rect.y + rect.h) : 0;
  return Math.sqrt(dx * dx + dy * dy);
}

export interface SnapResult {
  index: number;
  /** The candidate centre that the arc snaps to. */
  point: FeelPoint;
  /** Distance from the pointer to the candidate rectangle edge. */
  distance: number;
}

/**
 * Pure snap helper: returns the closest candidate whose rectangle is within
 * `threshold` px of the pointer, snapping to that candidate's centre. Ties on
 * edge distance prefer the nearer centre; candidates outside the threshold
 * never win.
 */
export function snapPointToCandidates(
  pointer: FeelPoint,
  candidates: ReadonlyArray<FeelRect>,
  threshold: number = SNAP_DISTANCE_PX,
): SnapResult | null {
  let bestIndex = -1;
  let bestEdge = Infinity;
  let bestCenter = Infinity;
  for (let index = 0; index < candidates.length; index += 1) {
    const rect = candidates[index]!;
    const edge = distanceToRect(pointer.x, pointer.y, rect);
    if (edge > threshold + 1e-6) continue;
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    const cdx = pointer.x - cx;
    const cdy = pointer.y - cy;
    const center = cdx * cdx + cdy * cdy;
    if (edge < bestEdge - 1e-9 || (edge <= bestEdge + 1e-9 && center < bestCenter)) {
      bestIndex = index;
      bestEdge = edge;
      bestCenter = center;
    }
  }
  if (bestIndex < 0) return null;
  const best = candidates[bestIndex]!;
  return {
    index: bestIndex,
    point: { x: best.x + best.w / 2, y: best.y + best.h / 2 },
    distance: bestEdge,
  };
}

/**
 * Where a Bright / Dark stardust trail should land. Prefers the live score
 * inside the contest drawer, then falls back to the matching side of the HUD.
 */
export function resolveScoreAnchor(side: FeelScoreSide): FeelRect | null {
  if (typeof document === "undefined") return null;
  const score = document.querySelector<HTMLElement>(
    `.contest-drawer__score [data-score="${side}"]`,
  );
  const scoreRect = toFeelRect(score);
  if (scoreRect && scoreRect.w > 0 && scoreRect.h > 0) return scoreRect;

  const bar = document.getElementById("contest-scale-bar");
  const barRect = toFeelRect(bar);
  if (!barRect || barRect.w <= 0 || barRect.h <= 0) return null;
  const inset = Math.min(64, barRect.w * 0.22);
  const anchorW = Math.max(8, Math.min(28, barRect.w * 0.08));
  const anchorH = Math.max(8, Math.min(28, barRect.h * 0.8));
  const x =
    side === "bright"
      ? barRect.x + inset - anchorW / 2
      : barRect.x + barRect.w - inset - anchorW / 2;
  return { x, y: barRect.y + barRect.h / 2 - anchorH / 2, w: anchorW, h: anchorH };
}

function prefersReducedMotionForFx(): boolean {
  try {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function nowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

/** 0 = burst, 1 = trail. Preallocated and mutated; never replaced per frame. */
interface Dust {
  active: boolean;
  kind: 0 | 1;
  tone: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  duration: number;
  size: number;
  drag: number;
  gravity: number;
  twinkle: number;
  sx: number;
  sy: number;
  cx: number;
  cy: number;
  tx: number;
  ty: number;
}

interface Pulse {
  active: boolean;
  tone: 0 | 1;
  x: number;
  y: number;
  rx0: number;
  ry0: number;
  rx1: number;
  ry1: number;
  age: number;
  life: number;
  width: number;
}

interface Tether {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

function blankDust(): Dust {
  return {
    active: false,
    kind: 0,
    tone: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    age: 0,
    life: 0,
    duration: 0,
    size: 0,
    drag: 0,
    gravity: 0,
    twinkle: 0,
    sx: 0,
    sy: 0,
    cx: 0,
    cy: 0,
    tx: 0,
    ty: 0,
  };
}

function blankPulse(): Pulse {
  return {
    active: false,
    tone: 0,
    x: 0,
    y: 0,
    rx0: 0,
    ry0: 0,
    rx1: 0,
    ry1: 0,
    age: 0,
    life: 0,
    width: 0,
  };
}

function blankTether(): Tether {
  return { fromX: 0, fromY: 0, toX: 0, toY: 0 };
}

interface BurstHistoryEntry {
  x: number;
  y: number;
  tone: 0 | 1;
  at: number;
}

/**
 * The overlay controller. Use the `getFeelFx()` singleton — constructing a
 * second instance would fight over the same `<canvas id="fx-canvas">`.
 */
class FeelFx {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private mountFailed = false;
  private destroyed = false;

  private rafId: number | null = null;
  private lastTimestamp: number | null = null;
  private clock = 0;
  private frames = 0;
  private emitted = 0;

  private cssWidth = 0;
  private cssHeight = 0;
  private dpr = 1;

  private readonly dust: Dust[] = [];
  private dustCursor = 0;

  private readonly pulses: Pulse[] = [];
  private pulseCursor = 0;

  private readonly tethers: Tether[] = [];
  private tetherCount = 0;

  private targetActive = false;
  private targetSourceX = 0;
  private targetSourceY = 0;
  private targetHasPointer = false;
  private targetPointerX = 0;
  private targetPointerY = 0;
  private targetEndX = 0;
  private targetEndY = 0;

  private readonly candX = new Float64Array(FEEL_MAX_CANDIDATES);
  private readonly candY = new Float64Array(FEEL_MAX_CANDIDATES);
  private readonly candW = new Float64Array(FEEL_MAX_CANDIDATES);
  private readonly candH = new Float64Array(FEEL_MAX_CANDIDATES);
  private candCount = 0;

  private randomState = 0x9e3779b9;
  private readonly burstHistory: BurstHistoryEntry[] = [];
  private burstHistoryCursor = 0;
  private motionQuery: MediaQueryList | null = null;

  private readonly handleMotionChange = (event: MediaQueryListEvent): void => {
    if (this.destroyed) return;
    if (event.matches) this.clear();
  };

  private readonly handleResize = (): void => {
    if (this.destroyed || !this.canvas || !this.ctx) return;
    this.measure();
    if (this.hasWork()) this.wake();
  };

  private clearCanvas(): void {
    if (!this.ctx) return;
    try {
      this.ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
    } catch {
      /* a torn-down context is fine to ignore */
    }
  }

  private readonly handleVisibilityChange = (): void => {
    if (this.destroyed || typeof document === "undefined") return;
    if (document.hidden) {
      if (this.rafId !== null) {
        try {
          window.cancelAnimationFrame(this.rafId);
        } catch {
          /* ignore engines without cancelAnimationFrame */
        }
        this.rafId = null;
      }
      this.lastTimestamp = null;
    } else if (this.hasWork()) {
      this.wake();
    } else {
      this.clearCanvas();
    }
  };

  private readonly frame = (timestamp: number): void => {
    this.rafId = null;
    if (this.destroyed || !this.ctx) return;
    if (prefersReducedMotionForFx()) {
      this.clear();
      return;
    }
    const ts = Number.isFinite(timestamp)
      ? timestamp
      : (this.lastTimestamp ?? 0) + 1000 / 60;
    let dt = this.lastTimestamp === null ? 0 : (ts - this.lastTimestamp) / 1000;
    this.lastTimestamp = ts;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.05) dt = 0.05;
    this.clock += dt;

    this.update(dt);
    this.draw();
    this.frames += 1;

    if (this.hasWork()) {
      this.scheduleFrame();
    } else {
      this.lastTimestamp = null;
      this.clock = 0;
    }
  };

  constructor() {
    for (let index = 0; index < FEEL_MAX_PARTICLES; index += 1) this.dust.push(blankDust());
    for (let index = 0; index < FEEL_MAX_PULSES; index += 1) this.pulses.push(blankPulse());
    for (let index = 0; index < FEEL_MAX_TETHERS; index += 1) this.tethers.push(blankTether());
    for (let index = 0; index < FEEL_MAX_BURST_HISTORY; index += 1) {
      this.burstHistory.push({ x: 0, y: 0, tone: 0, at: -Infinity });
    }
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  // ── Frame scheduling ────────────────────────────────────────────────────────

  private ensureMounted(): boolean {
    if (this.destroyed) return false;
    if (prefersReducedMotionForFx()) {
      if (this.canvas && this.ctx) this.clear();
      return false;
    }
    if (this.canvas && this.ctx) return true;
    if (this.mountFailed) return false;
    if (typeof document === "undefined" || !document.body) return false;

    let canvas: HTMLCanvasElement | null = null;
    try {
      const existing = document.getElementById(FEEL_CANVAS_ID);
      canvas = existing instanceof HTMLCanvasElement ? existing : null;
      if (!canvas) canvas = document.createElement("canvas");
      canvas.id = FEEL_CANVAS_ID;
      canvas.setAttribute("aria-hidden", "true");
      canvas.setAttribute("role", "presentation");
      // Inline the geometry too so the overlay is safe even before the CSS
      // sheet is imported (spec-feel-canvas.css mirrors these declarations).
      canvas.style.position = "fixed";
      canvas.style.left = "0";
      canvas.style.top = "0";
      canvas.style.width = "100%";
      canvas.style.height = "100%";
      canvas.style.pointerEvents = "none";
      canvas.style.zIndex = String(FEEL_Z_INDEX);
      canvas.style.display = "block";
      const context = canvas.getContext("2d") as CanvasRenderingContext2D | null;
      if (!context) {
        this.mountFailed = true;
        return false;
      }
      this.canvas = canvas;
      this.ctx = context;
      if (!canvas.isConnected) document.body.appendChild(canvas);
      this.measure();
      window.addEventListener("resize", this.handleResize, { passive: true });
      window.addEventListener("orientationchange", this.handleResize, { passive: true });
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", this.handleVisibilityChange);
      }
      if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
        this.motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
        this.motionQuery.addEventListener?.("change", this.handleMotionChange);
      }
      return true;
    } catch {
      this.mountFailed = true;
      return false;
    }
  }

  private measure(): void {
    if (!this.canvas || !this.ctx) return;
    const viewW =
      typeof window !== "undefined" ? window.innerWidth : document.documentElement.clientWidth;
    const viewH =
      typeof window !== "undefined" ? window.innerHeight : document.documentElement.clientHeight;
    const width = Math.max(1, Math.round(finite(viewW, 1)));
    const height = Math.max(1, Math.round(finite(viewH, 1)));
    const dpr = clampDpr(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    this.cssWidth = width;
    this.cssHeight = height;
    this.dpr = dpr;
    const backingW = Math.max(1, Math.round(width * dpr));
    const backingH = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== backingW) this.canvas.width = backingW;
    if (this.canvas.height !== backingH) this.canvas.height = backingH;
    if (typeof this.ctx.setTransform === "function") {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  private scheduleFrame(): void {
    if (this.rafId !== null || this.destroyed) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return;
    try {
      this.rafId = window.requestAnimationFrame(this.frame);
    } catch {
      this.rafId = null;
    }
  }

  /** Start the single rAF loop (idempotent) if there is anything to draw. */
  private wake(): void {
    if (this.destroyed) return;
    if (!this.ensureMounted()) return;
    if (this.rafId !== null) return;
    if (!this.hasWork()) return;
    this.scheduleFrame();
  }

  private hasWork(): boolean {
    if (this.targetActive && this.targetHasPointer) return true;
    if (this.tetherCount > 0) return true;
    for (let index = 0; index < FEEL_MAX_PARTICLES; index += 1) {
      if (this.dust[index]!.active) return true;
    }
    for (let index = 0; index < FEEL_MAX_PULSES; index += 1) {
      if (this.pulses[index]!.active) return true;
    }
    return false;
  }

  // ── Public emission API ─────────────────────────────────────────────────────

  private nextRandom(): number {
    this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0;
    return this.randomState / 4294967296;
  }

  private seedRandom(seed: number | undefined): void {
    if (typeof seed === "number" && Number.isFinite(seed)) {
      this.randomState = seed >>> 0 || 1;
    } else {
      this.randomState = ((Date.now() & 0xffffffff) ^ (this.emitted * 2654435761)) >>> 0 || 1;
    }
  }

  private takeDust(): Dust {
    const slot = this.dust[this.dustCursor]!;
    this.dustCursor = (this.dustCursor + 1) % FEEL_MAX_PARTICLES;
    return slot;
  }

  private recentBurstAt(x: number, y: number, tone: 0 | 1, at: number): boolean {
    for (let index = 0; index < FEEL_MAX_BURST_HISTORY; index += 1) {
      const entry = this.burstHistory[index]!;
      if (entry.tone !== tone) continue;
      if (at - entry.at > FEEL_BURST_COALESCE_MS) continue;
      const dx = entry.x - x;
      const dy = entry.y - y;
      if (dx * dx + dy * dy <= 4) return true;
    }
    return false;
  }

  private recordBurst(x: number, y: number, tone: 0 | 1, at: number): void {
    const entry = this.burstHistory[this.burstHistoryCursor]!;
    entry.x = x;
    entry.y = y;
    entry.tone = tone;
    entry.at = at;
    this.burstHistoryCursor = (this.burstHistoryCursor + 1) % FEEL_MAX_BURST_HISTORY;
  }

  /**
   * Emits a radial stardust burst from an Element / DOMRect / plain rect.
   * Returns the number of particles emitted (0 when skipped: no canvas,
   * reduced motion, invalid source or coalesced duplicate).
   */
  burst(source: FeelRectInput, options: BurstOptions = {}): number {
    if (this.destroyed) return 0;
    const rect = toFeelRect(source);
    if (!rect || (rect.w <= 0 && rect.h <= 0)) return 0;
    if (!this.ensureMounted()) return 0;

    const centerX = rect.x + rect.w / 2;
    const centerY = rect.y + rect.h / 2;
    const tone: 0 | 1 = options.tone === "lavender" ? 1 : 0;
    const at = nowMs();
    if (options.coalesce !== false && this.recentBurstAt(centerX, centerY, tone, at)) return 0;
    this.recordBurst(centerX, centerY, tone, at);

    this.seedRandom(options.seed);
    const count = Math.max(1, Math.min(FEEL_MAX_PARTICLES, Math.floor(options.count ?? 18)));
    const lifeMs = Math.max(120, finite(options.lifeMs, 920));
    const spread = Math.max(8, finite(options.spreadPx, Math.max(36, Math.max(rect.w, rect.h) * 0.62)));

    for (let index = 0; index < count; index += 1) {
      const slot = this.takeDust();
      const angle = this.nextRandom() * TAU;
      const distance = Math.sqrt(this.nextRandom()) * spread * 0.35;
      slot.active = true;
      slot.kind = 0;
      slot.tone = tone;
      slot.x = centerX + (this.nextRandom() - 0.5) * rect.w * 0.55 + Math.cos(angle) * distance;
      slot.y = centerY + (this.nextRandom() - 0.5) * rect.h * 0.45 + Math.sin(angle) * distance;
      const speed = (spread * 0.55 + 26) * (0.35 + this.nextRandom() * 0.9);
      slot.vx = Math.cos(angle) * speed * 0.8;
      slot.vy = Math.sin(angle) * speed * 0.65 - 18 - this.nextRandom() * 24;
      slot.age = 0;
      slot.life = (lifeMs * (0.72 + this.nextRandom() * 0.55)) / 1000;
      slot.duration = 0;
      slot.size = 1.3 + this.nextRandom() * 2.4;
      slot.drag = 2.4 + this.nextRandom() * 1.5;
      slot.gravity = 90 + this.nextRandom() * 90;
      slot.twinkle = this.nextRandom() * TAU;
      this.emitted += 1;
    }
    this.wake();
    return count;
  }

  /** Long-name alias for {@link burst}. */
  stardustBurst(source: FeelRectInput, options: BurstOptions = {}): number {
    return this.burst(source, options);
  }

  /**
   * Streams stardust from a source to a Bright / Dark score anchor, or to any
   * caller-supplied target rect (e.g. the waking overlay score). Returns the
   * number of trail particles emitted.
   */
  trail(
    source: FeelRectInput,
    target: FeelScoreSide | FeelRectInput,
    options: TrailOptions = {},
  ): number {
    if (this.destroyed) return 0;
    const sourceRect = toFeelRect(source);
    if (!sourceRect || (sourceRect.w <= 0 && sourceRect.h <= 0)) return 0;

    let targetRect: FeelRect | null;
    let defaultTone: FeelTone;
    if (target === "bright" || target === "dark") {
      targetRect = resolveScoreAnchor(target);
      defaultTone = target === "bright" ? "gold" : "lavender";
    } else {
      targetRect = toFeelRect(target);
      defaultTone = "gold";
    }
    if (!targetRect) return 0;
    if (!this.ensureMounted()) return 0;

    this.seedRandom(options.seed);
    const tone: 0 | 1 = (options.tone ?? defaultTone) === "lavender" ? 1 : 0;
    const count = Math.max(1, Math.min(FEEL_MAX_PARTICLES, Math.floor(options.count ?? 8)));
    const durationMs = Math.max(160, finite(options.durationMs, 680));
    const staggerMs = Math.max(0, finite(options.staggerMs, 32));
    const delayMs = Math.max(0, finite(options.delayMs, 0));

    const sourceX = sourceRect.x + sourceRect.w / 2;
    const sourceY = sourceRect.y + sourceRect.h / 2;
    const targetX = targetRect.x + targetRect.w / 2;
    const targetY = targetRect.y + targetRect.h / 2;

    for (let index = 0; index < count; index += 1) {
      const slot = this.takeDust();
      const sx = sourceX + (this.nextRandom() - 0.5) * Math.max(8, sourceRect.w * 0.5);
      const sy = sourceY + (this.nextRandom() - 0.5) * Math.max(8, sourceRect.h * 0.4);
      const tx = targetX + (this.nextRandom() - 0.5) * Math.max(2, targetRect.w * 0.4);
      const ty = targetY + (this.nextRandom() - 0.5) * Math.max(2, targetRect.h * 0.4);
      const dx = tx - sx;
      const dy = ty - sy;
      const distance = Math.hypot(dx, dy) || 1;
      const lift = Math.max(
        42,
        finite(options.arcLiftPx, Math.min(160, Math.max(42, distance * 0.26))),
      );
      const side = (this.nextRandom() - 0.5) * Math.min(90, distance * 0.22);
      slot.active = true;
      slot.kind = 1;
      slot.tone = tone;
      slot.sx = sx;
      slot.sy = sy;
      slot.cx = (sx + tx) / 2 + side;
      slot.cy = (sy + ty) / 2 - lift;
      slot.tx = tx;
      slot.ty = ty;
      slot.x = sx;
      slot.y = sy;
      slot.vx = 0;
      slot.vy = 0;
      slot.age = -(delayMs + index * staggerMs) / 1000;
      slot.duration = durationMs / 1000;
      slot.life = slot.duration;
      slot.size = 1.6 + this.nextRandom() * 2;
      slot.twinkle = this.nextRandom() * TAU;
      this.emitted += 1;
    }
    this.wake();
    return count;
  }

  /** Long-name alias for {@link trail}. */
  stardustTrail(
    source: FeelRectInput,
    target: FeelScoreSide | FeelRectInput,
    options: TrailOptions = {},
  ): number {
    return this.trail(source, target, options);
  }

  /** Expands a soft ring around a target (waking memory pulse, transmute). */
  pulse(source: FeelRectInput, options: PulseOptions = {}): boolean {
    if (this.destroyed) return false;
    const rect = toFeelRect(source);
    if (!rect) return false;
    if (!this.ensureMounted()) return false;

    const slot = this.pulses[this.pulseCursor]!;
    this.pulseCursor = (this.pulseCursor + 1) % FEEL_MAX_PULSES;
    const centerX = rect.x + rect.w / 2;
    const centerY = rect.y + rect.h / 2;
    const baseX = Math.max(4, rect.w / 2 + 2);
    const baseY = Math.max(4, rect.h / 2 + 2);
    const expand = Math.max(12, finite(options.expandPx, Math.max(18, Math.min(52, Math.max(rect.w, rect.h) * 0.16))));
    slot.active = true;
    slot.tone = options.tone === "lavender" ? 1 : 0;
    slot.x = centerX;
    slot.y = centerY;
    slot.rx0 = baseX;
    slot.ry0 = baseY;
    slot.rx1 = baseX + expand;
    slot.ry1 = baseY + expand;
    slot.age = 0;
    slot.life = Math.max(0.12, finite(options.durationMs, 540) / 1000);
    slot.width = Math.max(1, finite(options.width, 2));
    this.wake();
    return true;
  }

  /** Long-name alias for {@link pulse}. */
  pulseTarget(source: FeelRectInput, options: PulseOptions = {}): boolean {
    return this.pulse(source, options);
  }

  // ── Layer state API ─────────────────────────────────────────────────────────

  setTargeting(input: TargetingInput | null): void {
    if (!input || !input.source) {
      this.targetActive = false;
      this.candCount = 0;
      if (input && input.pointer !== undefined) {
        if (input.pointer) {
          this.targetHasPointer = true;
          this.targetPointerX = input.pointer.x;
          this.targetPointerY = input.pointer.y;
        } else {
          this.targetHasPointer = false;
        }
      }
      if (!this.hasWork() && this.rafId === null) this.clearCanvas();
      return;
    }
    const source = toFeelRect(input.source);
    if (!source || (source.w <= 0 && source.h <= 0)) {
      this.targetActive = false;
      this.candCount = 0;
      if (!this.hasWork() && this.rafId === null) this.clearCanvas();
      return;
    }
    this.targetActive = true;
    this.targetSourceX = source.x + source.w / 2;
    this.targetSourceY = source.y;
    this.candCount = 0;
    for (let index = 0; index < input.candidates.length; index += 1) {
      if (this.candCount >= FEEL_MAX_CANDIDATES) break;
      const rect = toFeelRect(input.candidates[index]!);
      if (!rect) continue;
      this.candX[this.candCount] = rect.x;
      this.candY[this.candCount] = rect.y;
      this.candW[this.candCount] = rect.w;
      this.candH[this.candCount] = rect.h;
      this.candCount += 1;
    }
    if (input.pointer !== undefined) {
      if (input.pointer) {
        this.targetHasPointer = true;
        this.targetPointerX = input.pointer.x;
        this.targetPointerY = input.pointer.y;
      } else {
        this.targetHasPointer = false;
      }
    }
    if (this.targetActive && this.targetHasPointer) this.wake();
  }

  setPointer(pointer: FeelPoint | null): void {
    if (!pointer || !Number.isFinite(pointer.x) || !Number.isFinite(pointer.y)) {
      this.targetHasPointer = false;
      if (!this.hasWork() && this.rafId === null) this.clearCanvas();
      return;
    }
    this.targetPointerX = pointer.x;
    this.targetPointerY = pointer.y;
    this.targetHasPointer = true;
    if (this.targetActive) this.wake();
  }

  setTethers(tethers: ReadonlyArray<TetherInput> | null): void {
    this.tetherCount = 0;
    if (tethers) {
      for (let index = 0; index < tethers.length; index += 1) {
        if (this.tetherCount >= FEEL_MAX_TETHERS) break;
        const spec = tethers[index]!;
        const from = toFeelRect(spec.from);
        const to = toFeelRect(spec.to);
        if (!from || !to) continue;
        if ((from.w <= 0 && from.h <= 0) || (to.w <= 0 && to.h <= 0)) continue;
        const slot = this.tethers[this.tetherCount]!;
        slot.fromX = from.x + from.w / 2;
        slot.fromY = from.y + from.h / 2;
        slot.toX = to.x + to.w / 2;
        slot.toY = to.y + to.h / 2;
        this.tetherCount += 1;
      }
    }
    if (this.tetherCount > 0) this.wake();
    else if (!this.hasWork() && this.rafId === null) this.clearCanvas();
  }

  /** Current snap index for the live pointer; -1 when not snapping. */
  private updateSnap(): number {
    if (!this.targetActive || !this.targetHasPointer) return -1;
    const px = this.targetPointerX;
    const py = this.targetPointerY;
    let best = -1;
    let bestEdge = Infinity;
    let bestCenter = Infinity;
    for (let index = 0; index < this.candCount; index += 1) {
      const x = this.candX[index]!;
      const y = this.candY[index]!;
      const w = this.candW[index]!;
      const h = this.candH[index]!;
      const dx = px < x ? x - px : px > x + w ? px - (x + w) : 0;
      const dy = py < y ? y - py : py > y + h ? py - (y + h) : 0;
      const edge = Math.sqrt(dx * dx + dy * dy);
      if (edge > SNAP_DISTANCE_PX + 1e-6) continue;
      const cx = x + w / 2;
      const cy = y + h / 2;
      const cdx = px - cx;
      const cdy = py - cy;
      const center = cdx * cdx + cdy * cdy;
      if (edge < bestEdge - 1e-9 || (edge <= bestEdge + 1e-9 && center < bestCenter)) {
        best = index;
        bestEdge = edge;
        bestCenter = center;
      }
    }
    if (best >= 0) {
      this.targetEndX = this.candX[best]! + this.candW[best]! / 2;
      this.targetEndY = this.candY[best]! + this.candH[best]! / 2;
    } else {
      this.targetEndX = px;
      this.targetEndY = py;
    }
    return best;
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────────

  /** Removes every live effect and stops the loop but keeps the canvas mounted. */
  clear(): void {
    for (let index = 0; index < FEEL_MAX_PARTICLES; index += 1) this.dust[index]!.active = false;
    for (let index = 0; index < FEEL_MAX_PULSES; index += 1) this.pulses[index]!.active = false;
    for (let index = 0; index < FEEL_MAX_BURST_HISTORY; index += 1) {
      this.burstHistory[index]!.at = -Infinity;
    }
    this.tetherCount = 0;
    this.targetActive = false;
    this.targetHasPointer = false;
    this.candCount = 0;
    if (this.rafId !== null) {
      try {
        window.cancelAnimationFrame(this.rafId);
      } catch {
        /* ignore engines without cancelAnimationFrame */
      }
      this.rafId = null;
    }
    this.lastTimestamp = null;
    this.clock = 0;
    if (this.ctx) {
      try {
        this.ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
      } catch {
        /* a torn-down context is fine to ignore */
      }
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.clear();
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this.handleResize);
      window.removeEventListener("orientationchange", this.handleResize);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    }
    this.motionQuery?.removeEventListener?.("change", this.handleMotionChange);
    this.motionQuery = null;
    this.canvas?.remove();
    this.canvas = null;
    this.ctx = null;
    this.destroyed = true;
  }

  /** Read-only diagnostics for tests and the layer. */
  getStats(): FeelFxStats {
    let particles = 0;
    for (let index = 0; index < FEEL_MAX_PARTICLES; index += 1) {
      if (this.dust[index]!.active) particles += 1;
    }
    let pulses = 0;
    for (let index = 0; index < FEEL_MAX_PULSES; index += 1) {
      if (this.pulses[index]!.active) pulses += 1;
    }
    const snapped = this.updateSnap() >= 0;
    return {
      mounted: Boolean(this.canvas && this.ctx),
      running: this.rafId !== null,
      particles,
      particleCapacity: FEEL_MAX_PARTICLES,
      pulses,
      tethers: this.tetherCount,
      targeting: this.targetActive,
      pointer: this.targetHasPointer,
      snapped,
      dpr: this.dpr,
      width: this.cssWidth,
      height: this.cssHeight,
      frames: this.frames,
      emitted: this.emitted,
    };
  }

  // ── Simulation ──────────────────────────────────────────────────────────────

  private update(dt: number): void {
    for (let index = 0; index < FEEL_MAX_PARTICLES; index += 1) {
      const dust = this.dust[index]!;
      if (!dust.active) continue;
      dust.age += dt;
      if (dust.kind === 0) {
        if (dust.age >= dust.life) {
          dust.active = false;
          continue;
        }
        const drag = Math.max(0, 1 - dust.drag * dt);
        dust.vx *= drag;
        dust.vy = dust.vy * drag + dust.gravity * dt;
        dust.x += dust.vx * dt;
        dust.y += dust.vy * dt;
      } else if (dust.age >= dust.duration) {
        dust.active = false;
      }
    }
    for (let index = 0; index < FEEL_MAX_PULSES; index += 1) {
      const pulse = this.pulses[index]!;
      if (!pulse.active) continue;
      pulse.age += dt;
      if (pulse.age >= pulse.life) pulse.active = false;
    }
  }

  // ── Drawing ─────────────────────────────────────────────────────────────────

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
    if (typeof ctx.save === "function") ctx.save();
    ctx.globalAlpha = 1;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (typeof ctx.setLineDash === "function") ctx.setLineDash(NO_DASH);

    for (let index = 0; index < this.tetherCount; index += 1) this.drawTether(ctx, index);
    if (this.targetActive && this.targetHasPointer) this.drawTargeting(ctx);
    for (let index = 0; index < FEEL_MAX_PULSES; index += 1) this.drawPulse(ctx, index);
    for (let index = 0; index < FEEL_MAX_PARTICLES; index += 1) this.drawDust(ctx, index);

    ctx.globalAlpha = 1;
    if (typeof ctx.setLineDash === "function") ctx.setLineDash(NO_DASH);
    if (typeof ctx.restore === "function") ctx.restore();
  }

  private drawTether(ctx: CanvasRenderingContext2D, index: number): void {
    const tether = this.tethers[index]!;
    const dx = tether.toX - tether.fromX;
    const dy = tether.toY - tether.fromY;
    const distance = Math.hypot(dx, dy);
    if (distance < 6) return;
    const midX = (tether.fromX + tether.toX) / 2;
    const midY = (tether.fromY + tether.toY) / 2;
    const lift = Math.min(124, Math.max(38, distance * 0.2));
    const bend = Math.min(22, distance * 0.035) * (index % 2 === 0 ? 1 : -1);
    const ctrlX = midX + bend;
    const ctrlY = midY - lift;
    const pulse = 0.68 + 0.3 * (0.5 + 0.5 * Math.sin(this.clock * 3.25 + index * 1.35));

    // Soft violet aura first, then the animated dashed intent line.
    ctx.strokeStyle = VIOLET_STROKE;
    ctx.setLineDash(NO_DASH);
    ctx.globalAlpha = 0.13 * pulse;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(tether.fromX, tether.fromY);
    ctx.quadraticCurveTo(ctrlX, ctrlY, tether.toX, tether.toY);
    ctx.stroke();

    ctx.globalAlpha = 0.86 * pulse;
    ctx.lineWidth = 2;
    ctx.setLineDash(TETHER_DASH);
    ctx.lineDashOffset = -((this.clock * 28) % 13);
    ctx.beginPath();
    ctx.moveTo(tether.fromX, tether.fromY);
    ctx.quadraticCurveTo(ctrlX, ctrlY, tether.toX, tether.toY);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    ctx.lineDashOffset = 0;

    // Arrowhead aimed along the curve tangent at the ally end.
    const tx = tether.toX - ctrlX;
    const ty = tether.toY - ctrlY;
    const tangent = Math.hypot(tx, ty) || 1;
    const ux = tx / tangent;
    const uy = ty / tangent;
    const baseX = tether.toX - ux * 11;
    const baseY = tether.toY - uy * 11;
    const nx = -uy;
    const ny = ux;
    ctx.fillStyle = VIOLET_STROKE;
    ctx.globalAlpha = 0.9 * pulse;
    ctx.beginPath();
    ctx.moveTo(tether.toX, tether.toY);
    ctx.lineTo(baseX + nx * 4.6, baseY + ny * 4.6);
    ctx.lineTo(baseX - nx * 4.6, baseY - ny * 4.6);
    ctx.closePath();
    ctx.fill();

    // Small origin spark on the enemy end.
    ctx.beginPath();
    ctx.arc(tether.fromX, tether.fromY, 3.4, 0, TAU);
    ctx.fill();
  }

  private drawTargeting(ctx: CanvasRenderingContext2D): void {
    const snappedIndex = this.updateSnap();
    const sx = this.targetSourceX;
    const sy = this.targetSourceY;
    const ex = this.targetEndX;
    const ey = this.targetEndY;
    const dx = ex - sx;
    const dy = ey - sy;
    const distance = Math.hypot(dx, dy);
    const bow = Math.min(144, Math.max(34, distance * 0.22));
    const ctrlX = (sx + ex) / 2;
    const ctrlY = (sy + ey) / 2 - bow;
    const breath = 0.82 + 0.18 * Math.sin(this.clock * 4.1);

    ctx.strokeStyle = GOLD_STROKE;
    ctx.setLineDash(NO_DASH);
    ctx.globalAlpha = 0.14 * breath;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(ctrlX, ctrlY, ex, ey);
    ctx.stroke();

    ctx.globalAlpha = 0.36 * breath;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(ctrlX, ctrlY, ex, ey);
    ctx.stroke();

    ctx.globalAlpha = 0.95 * breath;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(ctrlX, ctrlY, ex, ey);
    ctx.stroke();

    // Three travelling motes along the arc (the "magnetic" pull).
    ctx.fillStyle = GOLD_CORE;
    for (let mote = 0; mote < 3; mote += 1) {
      const t = (this.clock * 0.62 + mote / 3) % 1;
      const inv = 1 - t;
      const mx = inv * inv * sx + 2 * inv * t * ctrlX + t * t * ex;
      const my = inv * inv * sy + 2 * inv * t * ctrlY + t * t * ey;
      ctx.globalAlpha = 0.35 + 0.65 * Math.sin(Math.PI * t);
      ctx.beginPath();
      ctx.arc(mx, my, 2.6 + mote * 0.4, 0, TAU);
      ctx.fill();
    }

    // Source origin orb on the ability's top edge.
    ctx.fillStyle = GOLD_STROKE;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(sx, sy, 3.2, 0, TAU);
    ctx.fill();

    if (snappedIndex >= 0) {
      const x = this.candX[snappedIndex]!;
      const y = this.candY[snappedIndex]!;
      const w = this.candW[snappedIndex]!;
      const h = this.candH[snappedIndex]!;
      const cx = x + w / 2;
      const cy = y + h / 2;
      const pulse = 1 + 0.032 * Math.sin(this.clock * 4.7);
      const rx = (w / 2 + 10) * pulse;
      const ry = (h / 2 + 10) * pulse;

      // Pulsing celestial ring: soft outer halo, bright ring, four orbiting stars.
      ctx.strokeStyle = GOLD_STROKE;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx + 3, ry + 3, 0, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 0.86;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = GOLD_CORE;
      for (let star = 0; star < 4; star += 1) {
        const angle = this.clock * 0.9 + (star * TAU) / 4;
        const px = cx + Math.cos(angle) * (rx + 5);
        const py = cy + Math.sin(angle) * (ry + 5);
        ctx.globalAlpha = 0.55 + 0.4 * Math.sin(this.clock * 5 + star * 1.7);
        ctx.beginPath();
        ctx.arc(px, py, 2.5, 0, TAU);
        ctx.fill();
      }
      // Centre crosshair glint.
      ctx.strokeStyle = GOLD_CORE;
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy);
      ctx.lineTo(cx + 7, cy);
      ctx.moveTo(cx, cy - 7);
      ctx.lineTo(cx, cy + 7);
      ctx.stroke();
    } else {
      // Free-aim cursor ring while outside the 36px magnetic snap radius.
      const radius = 7 + 1.8 * Math.sin(this.clock * 5.4);
      ctx.strokeStyle = GOLD_STROKE;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(ex, ey, radius + 3.5, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ex, ey, radius, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = GOLD_CORE;
      ctx.beginPath();
      ctx.arc(ex, ey, 2.2, 0, TAU);
      ctx.fill();
    }
  }

  private drawPulse(ctx: CanvasRenderingContext2D, index: number): void {
    const pulse = this.pulses[index]!;
    if (!pulse.active) return;
    const t = Math.min(1, Math.max(0, pulse.age / pulse.life));
    const ease = 1 - (1 - t) * (1 - t);
    const rx = pulse.rx0 + (pulse.rx1 - pulse.rx0) * ease;
    const ry = pulse.ry0 + (pulse.ry1 - pulse.ry0) * ease;
    ctx.strokeStyle = pulse.tone === 1 ? LAVENDER_GLOW : GOLD_GLOW;
    ctx.globalAlpha = (1 - t) * 0.82;
    ctx.lineWidth = pulse.width;
    ctx.beginPath();
    ctx.ellipse(pulse.x, pulse.y, rx, ry, 0, 0, TAU);
    ctx.stroke();
    if (rx > 4 && ry > 4) {
      ctx.strokeStyle = pulse.tone === 1 ? LAVENDER_CORE : GOLD_CORE;
      ctx.globalAlpha = (1 - t) * 0.55;
      ctx.lineWidth = Math.max(1, pulse.width * 0.6);
      ctx.beginPath();
      ctx.ellipse(pulse.x, pulse.y, rx - 3, ry - 3, 0, 0, TAU);
      ctx.stroke();
    }
  }

  private drawDust(ctx: CanvasRenderingContext2D, index: number): void {
    const dust = this.dust[index]!;
    if (!dust.active || dust.age < 0) return;
    const core = dust.tone === 1 ? LAVENDER_CORE : GOLD_CORE;
    const glow = dust.tone === 1 ? LAVENDER_GLOW : GOLD_GLOW;

    if (dust.kind === 0) {
      const progress = Math.min(1, Math.max(0, dust.age / dust.life));
      const fade = progress < 0.18 ? progress / 0.18 : 1 - (progress - 0.18) / 0.82;
      if (fade <= 0) return;
      const twinkle = 0.72 + 0.28 * Math.sin(dust.age * 11.5 + dust.twinkle);
      const alpha = Math.max(0, fade * twinkle);
      const size = dust.size * (0.55 + 0.55 * (1 - progress));
      ctx.fillStyle = glow;
      ctx.globalAlpha = alpha * 0.28;
      ctx.beginPath();
      ctx.arc(dust.x, dust.y, size * 2.6, 0, TAU);
      ctx.fill();
      ctx.fillStyle = core;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(dust.x, dust.y, size, 0, TAU);
      ctx.fill();
      return;
    }

    const t = dust.age / dust.duration;
    if (t <= 0 || t >= 1) return;
    const inv = 1 - t;
    const hx = inv * inv * dust.sx + 2 * inv * t * dust.cx + t * t * dust.tx;
    const hy = inv * inv * dust.sy + 2 * inv * t * dust.cy + t * t * dust.ty;
    const tailT = Math.max(0, t - 0.12);
    const invTail = 1 - tailT;
    const bx =
      invTail * invTail * dust.sx + 2 * invTail * tailT * dust.cx + tailT * tailT * dust.tx;
    const by =
      invTail * invTail * dust.sy + 2 * invTail * tailT * dust.cy + tailT * tailT * dust.ty;
    const alpha = Math.sin(Math.PI * Math.min(1, t / 0.94));

    ctx.strokeStyle = glow;
    ctx.setLineDash(NO_DASH);
    ctx.globalAlpha = alpha * 0.42;
    ctx.lineWidth = Math.max(1, dust.size * 0.85);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(hx, hy);
    ctx.stroke();

    ctx.fillStyle = glow;
    ctx.globalAlpha = alpha * 0.25;
    ctx.beginPath();
    ctx.arc(hx, hy, dust.size * 2.6, 0, TAU);
    ctx.fill();
    ctx.fillStyle = core;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(hx, hy, dust.size, 0, TAU);
    ctx.fill();
  }
}

let singleton: FeelFx | null = null;

/** The one pooled canvas controller; creates it lazily (no DOM at import). */
export function getFeelFx(): FeelFx {
  if (!singleton || singleton.isDestroyed()) singleton = new FeelFx();
  return singleton;
}

/** Clears all live effects without removing the canvas. No-op if never used. */
export function clearFeelFx(): void {
  singleton?.clear();
}

/** Destroys the canvas and drops the singleton (app teardown / tests). */
export function resetFeelFx(): void {
  singleton?.destroy();
  singleton = null;
}
