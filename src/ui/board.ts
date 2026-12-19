import { terrorContestIndex } from "../game/expansion";
import { FEAR_CARD_ID, type DreamCue, type DreamSnapshot, type LocationId, type SpotTone, type TurnPhase } from "../game/types";
import { isExpansionCard, stageBackgroundUrls } from "./card-art";
import { cardBackMarkup, faceFor, faceSignature } from "./card-face";
import { CardTooltip, type CardTooltipData, type CardTooltipTone } from "./card-tooltip";
import { byId, escapeHtml, runCardViewTransition } from "./dom";
import { playBoardCue, resetCueVfx, triggerAbilitySheen } from "./effects";
import { mountFlowField, type AmbientField, type StageAtmo, type StageLean } from "./flow-field";
import { stageOrnamentsMarkup } from "./ornaments";
import { cardRibbonTone } from "./particles-config";
import { mountParticleStage, type ParticleStage } from "./particles-stage";

export interface BoardCallbacks {
  /** `touch` is true when the click came from a touch pointer (two-step UX). */
  onCardClick(cardId: string, touch?: boolean): void;
  onOpenRoom(): void;
  onAbilityRefresh?(): void;
  /** Fired when a face-down card is turned face-up during a sync (audio hook). */
  onCardFlip?(cardId: string, location: boolean): void;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Layout {
  mode: "classic" | "wide" | "mobile";
  cw: number;
  ch: number;
  lw: number;
  lh: number;
  gap: number;
  top: number;
  sy: number;
  ly: number;
  stripY: number;
  slot: number;
  aw: number;
  ah: number;
  actsY: number;
  by: number;
  H: number;
  W: number;
  pad: number;
  actorStartX: number;
  laneLeft: number;
  laneRight: number;
  off: number;
  zLoc: Rect;
  zVis: Rect;
  zRoom: Rect;
  zBan: Rect;
  zMem: Rect;
  /** Mobile actor grid: columns and row gap (unused on desktop). */
  cols?: number;
  gridGap?: number;
}

interface Target extends Rect {
  up: boolean;
  z: number;
  rot?: number;
  buried?: boolean;
}

interface PendingDescriptionFit {
  element: CardElement;
  cardWidth: number;
  isLocation: boolean;
  mobile: boolean;
}

interface CardElement extends HTMLDivElement {
  _x?: number;
  _y?: number;
  _sig?: string;
  _zt?: number;
  _flipTimer?: number;
  _buried?: boolean;
  _prevRest?: number;
  _wasDown?: boolean;
  _w?: number;
  _h?: number;
  _fs?: number;
  _txFitKey?: string;
  _tf?: string;
  _z?: number;
  _aria?: string;
  _focusable?: boolean;
  _roleBtn?: boolean;
  _lift?: string;
  _kind?: string;
  _isExp?: boolean;
  _actor?: string;
  _rest?: string;
  _playable?: string;
  _down?: boolean;
  _spot?: boolean;
  _spotTone?: string;
  _cand?: boolean;
  _dim?: boolean;
  _off?: boolean;
  _lastPointerType?: string | null;
}

interface SyncIndex {
  actorsById: Map<string, DreamSnapshot["actors"][number]>;
  abilityIndex: Map<string, number>;
  allyIndex: Map<string, number>;
  recruitedIds: Set<string>;
  visionsIndex: Map<string, number>;
  locationsIndex: Map<string, number>;
  sceneIndex: Map<string, number>;
  memoryIndex: Map<string, number>;
  banishedIndex: Map<string, number>;
  lockedRoomIndex: Map<string, number>;
}

const MARK_ICONS = {
  ally: '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="13" r="5"/><path d="M3 24c0-6 4-8 9-8s9 2 9 8z"/><ellipse cx="12" cy="4" rx="6" ry="2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  enemy:
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="13" r="5"/><path d="M3 24c0-6 4-8 9-8s9 2 9 8z"/><path d="M8 9Q4 7 5 2Q9 5 10 9zM16 9Q20 7 19 2Q15 5 14 9z"/></svg>',
  door: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 22V10a7 7 0 0 1 14 0v12z"/><circle cx="15" cy="15" r="1.2" fill="currentColor"/></svg>',
  spiral:
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 12m0 0c1-1 2.500 0 2 1.500s-3 2-4 .500-0-4 2-5 6 0 6 4-4 8-8 7-8-6-5-10 9-5 11 1"/></svg>',
};

const TURN_PHASES: readonly { id: TurnPhase; label: string; desc: string }[] = [
  { id: "draw", label: "Card Draw", desc: "Drawing location & visions" },
  { id: "player", label: "Your Turn", desc: "Play abilities, allies, or end turn" },
  { id: "dark", label: "Dark Turn", desc: "Dark cards act, enemies push, scene settles" },
];

/**
 * The browser stage. It owns DOM card elements, placement geometry and
 * highlight/spot state; the dream snapshot stays the only gameplay source.
 */
export class Board {
  private readonly stage = byId<HTMLDivElement>("stage");
  private readonly elements = new Map<string, CardElement>();
  private captionTimer: number | null = null;
  private baseCaption = "";

  busy = false;
  spotId: string | null = null;
  spotTone: SpotTone = "boon";
  selectionIds: ReadonlySet<string> | null = null;
  private lastLayout: Layout | null = null;
  private readonly tooltip = new CardTooltip();
  private ambient: AmbientField | null = null;
  private particles: ParticleStage | null = null;
  private readonly cardBoxes = new Map<string, Rect>();
  /** Stage-pixel rectangles from the sync before the current one (FLIP "First"). */
  private previousCardBoxes = new Map<string, Rect>();
  private readonly knownMemoryIds = new Set<string>();
  private readonly embraceRibboned = new Set<string>();
  private readonly peaceZeroed = new Set<string>();
  private readonly syncListeners = new Set<(snapshot: DreamSnapshot) => void>();
  private readonly resetListeners = new Set<() => void>();
  private readonly cueListeners = new Set<(cue: DreamCue, snapshot: DreamSnapshot) => void>();
  /** Last snapshot's per-card zone bucket, used to name only moved cards in View Transitions. */
  private lastCardZones = new Map<string, string>();
  private vtGeneration = 0;
  private readonly vtNamed = new Map<CardElement, number>();
  private lastGeometryKey = "";
  private lastActsKey = "";
  private lastStageWidth = "";
  private lastCtlMaxWidth = "";
  private lastMeterMaxWidth = "";
  private lastTurnMeterKey = "";
  private lastBrightOpacity = "";
  private lastDarkOpacity = "";
  private lastLean = "";
  private lastAtmo = "";
  private lastLocation: string | undefined = undefined;
  private lastAstroRot = "";
  private bgBrightEl: HTMLElement | null = null;
  private bgDarkEl: HTMLElement | null = null;
  private haloEl: HTMLElement | null = null;
  private stripEl: HTMLDivElement | null = null;
  private actsEl: HTMLDivElement | null = null;
  private roomBtnEl: HTMLButtonElement | null = null;
  private turnMeterEl: HTMLDivElement | null = null;
  private turnMeterDescEl: HTMLSpanElement | null = null;
  private turnMeterSteps = new Map<TurnPhase, HTMLLIElement>();
  private markerEls: HTMLDivElement[] = [];
  private readonly zoneEls = new Map<string, { zone: HTMLDivElement; label: HTMLDivElement }>();
  /** Stable key for namespacing each card's view-transition-name. */
  private viewTransitionPrefix = "b";

  /** The caption/title of the active board pick, used by targeting previews. */
  selectionTitle: string | null = null;
  /** The ability model that opened the current board target choice (for the arc). */
  targetingActorId: string | null = null;

  constructor(private readonly callbacks: BoardCallbacks) {}

  /** Stop ambient animation and pointer listeners while the board is off-screen. */
  stopAmbient(): void {
    this.tooltip.hide();
    this.ambient?.destroy();
    this.ambient = null;
    this.particles?.destroy();
    this.particles = null;
    if (this.captionTimer !== null) {
      clearTimeout(this.captionTimer);
      this.captionTimer = null;
    }
    for (const element of this.elements.values()) {
      if (element._zt !== undefined) {
        clearTimeout(element._zt);
        element._zt = undefined;
      }
      if (element._flipTimer !== undefined) {
        clearTimeout(element._flipTimer);
        element._flipTimer = undefined;
      }
    }
    this.clearAllViewTransitionNames();
  }

  destroyTooltip(): void {
    this.tooltip.destroy();
  }

  resetView(): void {
    this.stopAmbient();
    this.tooltip.attach(this.stage);
    resetCueVfx();
    this.elements.clear();
    this.cardBoxes.clear();
    this.previousCardBoxes.clear();
    this.knownMemoryIds.clear();
    this.embraceRibboned.clear();
    this.peaceZeroed.clear();
    this.zoneEls.clear();
    this.markerEls = [];
    this.bgBrightEl = null;
    this.bgDarkEl = null;
    this.haloEl = null;
    this.stripEl = null;
    this.actsEl = null;
    this.roomBtnEl = null;
    this.turnMeterEl = null;
    this.turnMeterDescEl = null;
    this.turnMeterSteps.clear();
    this.spotId = null;
    this.spotTone = "boon";
    this.selectionIds = null;
    this.selectionTitle = null;
    this.targetingActorId = null;
    this.baseCaption = "";
    this.lastLayout = null;
    this.lastCardZones.clear();
    this.vtGeneration += 1;
    this.vtNamed.clear();
    this.lastGeometryKey = "";
    this.lastActsKey = "";
    this.lastStageWidth = "";
    this.lastCtlMaxWidth = "";
    this.lastMeterMaxWidth = "";
    this.lastTurnMeterKey = "";
    this.lastBrightOpacity = "";
    this.lastDarkOpacity = "";
    this.lastLean = "neutral";
    this.lastAtmo = "none";
    this.lastLocation = undefined;
    this.lastAstroRot = "";
    this.viewTransitionPrefix = Math.random().toString(36).slice(2, 8);
    this.stage.dataset.atmo = "none";
    this.stage.dataset.lean = "neutral";
    delete this.stage.dataset.location;
    this.stage.style.removeProperty("--astro-rot");
    this.stage.setAttribute("aria-label", "Dream board");

    const bg = stageBackgroundUrls();
    const bgImg = (cls: string, url: string | null) =>
      url ? `<img class="bg-layer ${cls}" src="${escapeHtml(url)}" alt="" draggable="false">` : "";

    this.stage.innerHTML =
      `<div id="stage-bg">${bgImg("bg-neutral", bg.neutral)}${bgImg("bg-bright", bg.bright)}${bgImg("bg-dark", bg.dark)}` +
      '<div id="sky-particles" aria-hidden="true"></div>' +
      '<div class="stage-calm" aria-hidden="true"></div><div class="stage-atmo" aria-hidden="true"></div>' +
      '<canvas id="flow-field" aria-hidden="true"></canvas><div class="pointer-aura" aria-hidden="true"></div></div>' +
      `<div id="stage-ornaments" aria-hidden="true">${stageOrnamentsMarkup()}</div>` +
      '<div id="fear-particles" aria-hidden="true"></div>' +
      '<div id="fx-particles" aria-hidden="true"></div>' +
      '<div id="fx-layer"></div>' +
      '<div id="strip" role="status" aria-live="polite"></div><div id="acts"></div>' +
      '<button type="button" id="bRoom">Open the locked room</button>';
    this.bgBrightEl = this.stage.querySelector<HTMLElement>(".bg-bright");
    this.bgDarkEl = this.stage.querySelector<HTMLElement>(".bg-dark");
    this.haloEl = this.stage.querySelector<HTMLElement>(".halo-memory");
    this.stripEl = byId<HTMLDivElement>("strip");
    this.actsEl = byId<HTMLDivElement>("acts");
    const canvas = this.stage.querySelector<HTMLCanvasElement>("#flow-field");
    this.ambient = canvas ? mountFlowField(this.stage, canvas) : null;
    const skyHost = this.stage.querySelector<HTMLElement>("#sky-particles");
    const fearHost = this.stage.querySelector<HTMLElement>("#fear-particles");
    const fxHost = this.stage.querySelector<HTMLElement>("#fx-particles");
    this.particles = skyHost && fearHost && fxHost ? mountParticleStage(skyHost, fearHost, fxHost) : null;
    const roomButton = byId<HTMLButtonElement>("bRoom");
    this.roomBtnEl = roomButton;
    roomButton.addEventListener("click", () => this.callbacks.onOpenRoom());
    this.ensureTurnMeter();

    const marker = (left: string, right: string) =>
      `<span class="l">${left}</span><span class="r">${right}</span>`;
    const marks = [
      marker(MARK_ICONS.ally, MARK_ICONS.enemy),
      marker(MARK_ICONS.door, MARK_ICONS.door),
      marker(MARK_ICONS.spiral, MARK_ICONS.spiral),
    ];
    marks.forEach((html, index) => {
      const element = document.createElement("div");
      element.className = "mk";
      element.id = `mk${index}`;
      element.dataset.l = "t";
      element.innerHTML = html;
      this.stage.appendChild(element);
      this.markerEls.push(element);
    });
    for (const listener of this.resetListeners) listener();
  }

  /** Presentation layers subscribe here; every hook returns its unsubscriber. */
  addSyncListener(listener: (snapshot: DreamSnapshot) => void): () => void {
    this.syncListeners.add(listener);
    return () => this.syncListeners.delete(listener);
  }

  addResetListener(listener: () => void): () => void {
    this.resetListeners.add(listener);
    return () => this.resetListeners.delete(listener);
  }

  addCueListener(listener: (cue: DreamCue, snapshot: DreamSnapshot) => void): () => void {
    this.cueListeners.add(listener);
    return () => this.cueListeners.delete(listener);
  }

  /** The DOM element currently drawing a card or an actor, if it has one. */
  elementFor(cardId: string): HTMLDivElement | undefined {
    return this.elements.get(cardId);
  }

  /** The last computed rectangle for a board zone, in stage pixels. */
  zoneRect(zoneId: "zLoc" | "zVis" | "zRoom" | "zBan" | "zMem"): Rect | null {
    return this.lastLayout ? this.lastLayout[zoneId] : null;
  }

  setCaption(text: string): void {
    if (this.captionTimer !== null) {
      clearTimeout(this.captionTimer);
      this.captionTimer = null;
    }
    this.baseCaption = text;
    (this.stripEl ?? byId("strip")).textContent = text;
  }

  /** Remember which ability plaque opened the current board target choice. */
  setTargetingActor(actorId: string | null): void {
    this.targetingActorId = actorId;
  }

  flashCaption(text: string, ms: number): void {
    if (this.captionTimer !== null) {
      clearTimeout(this.captionTimer);
      this.captionTimer = null;
    }
    (this.stripEl ?? byId("strip")).textContent = text;
    this.captionTimer = window.setTimeout(() => {
      this.captionTimer = null;
      const strip = this.stripEl ?? byId("strip");
      if (strip.textContent === text) strip.textContent = this.baseCaption;
    }, ms);
  }

  private buildSyncIndex(snapshot: DreamSnapshot): SyncIndex {
    const actorsById = new Map<string, DreamSnapshot["actors"][number]>();
    const abilityIndex = new Map<string, number>();
    let abilityPos = 0;
    for (const actor of snapshot.actors) {
      actorsById.set(actor.id, actor);
      if (actor.kind === "ability") {
        abilityIndex.set(actor.id, abilityPos++);
      }
    }
    const recruitedIds = new Set<string>();
    const allyIndex = new Map<string, number>();
    const allies = snapshot.zones.allies;
    for (let i = 0; i < allies.length; i++) {
      const id = allies[i]!.cardId;
      recruitedIds.add(id);
      allyIndex.set(id, i);
    }
    return {
      actorsById,
      abilityIndex,
      allyIndex,
      recruitedIds,
      visionsIndex: indexList(snapshot.zones.visions),
      locationsIndex: indexList(snapshot.zones.locations),
      sceneIndex: indexList(snapshot.zones.scene),
      memoryIndex: indexList(snapshot.zones.memory),
      banishedIndex: indexList(snapshot.zones.banished),
      lockedRoomIndex: indexList(snapshot.zones.lockedRoom),
    };
  }

  sync(snapshot: DreamSnapshot): void {
    this.lastCardZones = this.cardZones(snapshot);
    const layout = this.computeLayout(snapshot);
    this.lastLayout = layout;
    const index = this.buildSyncIndex(snapshot);
    const previousBoxes = new Map(this.cardBoxes);
    const pendingFits: PendingDescriptionFit[] = [];
    this.updateBackdrop(snapshot);
    this.emitMemorySweepRibbons(snapshot, layout);
    for (const id of Object.keys(snapshot.cards)) {
      this.renderCard(snapshot, id, layout, index, pendingFits);
    }
    for (const id of index.abilityIndex.keys()) {
      this.renderCard(snapshot, id, layout, index, pendingFits);
    }
    if (pendingFits.length > 0) this.fitPendingDescriptions(pendingFits);
    this.previousCardBoxes = previousBoxes;
    this.syncFearAura(snapshot, layout, index);
    this.renderMarkers(snapshot);

    const acts = this.actsEl ?? byId("acts");
    const { max, left } = snapshot.actions;
    const nextActsKey = `${left}/${max}`;
    if (this.lastActsKey !== nextActsKey || acts.dataset.apHud === "hospital") {
      this.lastActsKey = nextActsKey;
      acts.innerHTML =
        `Actions left <b>${left}</b>${"●".repeat(left)}` +
        `<span class="e">${"○".repeat(Math.max(0, max - left))}</span>`;
    }

    const over = snapshot.outcome !== null;
    const disabled = this.busy || this.selectionIds !== null || over;
    const roomButton = this.roomBtnEl ?? byId<HTMLButtonElement>("bRoom");
    roomButton.hidden = snapshot.lockedRoomOpened || snapshot.zones.lockedRoom.length === 0;
    roomButton.disabled = disabled;
    byId<HTMLButtonElement>("bEnd").disabled = disabled;
    this.renderTurnMeter(snapshot);
    for (const listener of this.syncListeners) listener(snapshot);
  }

  private ensureTurnMeter(): HTMLDivElement | null {
    const wrap = this.stage.parentElement;
    if (!wrap) return null;
    const contestBar = document.getElementById("contest-scale-bar");
    const hostInContestBar = Boolean(contestBar && wrap.contains(contestBar));
    let meter =
      this.turnMeterEl && this.turnMeterEl.isConnected
        ? this.turnMeterEl
        : (document.getElementById("turn-order-meter") as HTMLDivElement | null);
    if (!meter) {
      meter = document.createElement("div");
      meter.id = "turn-order-meter";
      meter.className = "turn-order";
      meter.setAttribute("role", "region");
      meter.setAttribute("aria-label", "Turn order");
      meter.innerHTML =
        '<ol class="turn-order__steps">' +
        TURN_PHASES.map((phase, index) => {
          const sep = index > 0 ? '<li class="turn-order__sep" aria-hidden="true">›</li>' : "";
          return (
            `${sep}<li class="turn-order__step" data-phase="${phase.id}" data-active="false" data-complete="false">` +
            `<span class="turn-order__dot" aria-hidden="true"></span>` +
            `<span class="turn-order__label">${phase.label}</span>` +
            "</li>"
          );
        }).join("") +
        "</ol>" +
        '<span class="turn-order__desc" aria-live="polite"></span>';
    }
    if (hostInContestBar && contestBar) {
      // Share one slim top HUD bar with the contest pills and balance rail.
      if (meter.parentElement !== contestBar || contestBar.firstElementChild !== meter) {
        contestBar.insertBefore(meter, contestBar.firstElementChild);
      }
      meter.style.maxWidth = "";
      this.lastMeterMaxWidth = "";
    } else if (meter.parentElement !== wrap || meter.nextElementSibling !== this.stage) {
      // Standalone fallback when the contest-scale layer is not mounted.
      wrap.insertBefore(meter, this.stage);
    }
    this.turnMeterEl = meter;
    this.turnMeterDescEl = meter.querySelector<HTMLSpanElement>(".turn-order__desc");
    this.turnMeterSteps.clear();
    for (const phase of TURN_PHASES) {
      const step = meter.querySelector<HTMLLIElement>(`.turn-order__step[data-phase="${phase.id}"]`);
      if (step) this.turnMeterSteps.set(phase.id, step);
    }
    return meter;
  }

  private renderTurnMeter(snapshot: DreamSnapshot): void {
    const meter = this.ensureTurnMeter();
    if (!meter) return;
    const key = `${snapshot.round}|${snapshot.phase}|${snapshot.outcome ? "over" : "live"}`;
    if (this.lastTurnMeterKey === key) return;
    this.lastTurnMeterKey = key;
    meter.dataset.phase = snapshot.phase;
    const activeIndex = Math.max(
      0,
      TURN_PHASES.findIndex((phase) => phase.id === snapshot.phase),
    );
    TURN_PHASES.forEach((phase, index) => {
      const stepEl = this.turnMeterSteps.get(phase.id);
      if (!stepEl) return;
      const isActive = !snapshot.outcome && index === activeIndex;
      const isComplete = Boolean(snapshot.outcome) || index < activeIndex;
      stepEl.dataset.active = String(isActive);
      stepEl.dataset.complete = String(isComplete);
      if (isActive) stepEl.setAttribute("aria-current", "step");
      else stepEl.removeAttribute("aria-current");
    });
    if (this.turnMeterDescEl) {
      const current = TURN_PHASES[activeIndex];
      this.turnMeterDescEl.textContent = snapshot.outcome
        ? "Dream ended — waking up"
        : `${snapshot.round > 0 ? `Round ${snapshot.round} · ` : ""}${current?.desc ?? ""}`;
    }
  }

  /** Per-card zone bucket map used to identify only cards changing zones. */
  private cardZones(snapshot: DreamSnapshot): Map<string, string> {
    const map = new Map<string, string>();
    const z = snapshot.zones;
    for (const id of z.visions) map.set(id, "visions");
    for (const id of z.locations) map.set(id, "locations");
    for (const id of z.scene) map.set(id, "scene");
    for (const id of z.memory) map.set(id, "memory");
    for (const id of z.banished) map.set(id, "banished");
    for (const id of z.lockedRoom) map.set(id, "lockedRoom");
    for (const ally of z.allies) map.set(ally.cardId, "allies");
    if (z.held) map.set(z.held, "held");
    if (z.activeLocation) map.set(z.activeLocation, "activeLocation");
    return map;
  }

  private clearAllViewTransitionNames(): void {
    for (const element of this.vtNamed.keys()) {
      element.style.removeProperty("view-transition-name");
      element.style.removeProperty("view-transition-class");
    }
    this.vtNamed.clear();
  }

  /**
   * Sync that notices cross-zone card movement and wraps only the moved cards
   * in a native View Transition (leaving stationary deck/board cards unnamed so
   * Chromium never snapshots all 58 cards). Presentation-only: without support,
   * in fast mode, reduced motion, or bulk shuffles (>8 cards) it runs the
   * ordinary synchronous sync where CSS transforms handle the glide.
   */
  syncWithTransitions(snapshot: DreamSnapshot): Promise<void> {
    if (this.lastCardZones.size === 0) {
      this.sync(snapshot);
      return Promise.resolve();
    }
    const nextZones = this.cardZones(snapshot);
    const movedIds: string[] = [];
    for (const [id, zone] of nextZones) {
      if (this.lastCardZones.get(id) !== zone) movedIds.push(id);
    }
    if (movedIds.length === 0 || movedIds.length > 8) {
      this.sync(snapshot);
      return Promise.resolve();
    }

    const gen = ++this.vtGeneration;
    const namedElements: CardElement[] = [];
    for (const cardId of movedIds) {
      const element = this.elements.get(cardId);
      if (!element) continue;
      const safeId = cardId.replace(/[^a-zA-Z0-9_-]/g, "-");
      element.style.setProperty("view-transition-name", `card-${this.viewTransitionPrefix}-${safeId}`);
      element.style.setProperty("view-transition-class", "dream-card");
      this.vtNamed.set(element, gen);
      namedElements.push(element);
    }
    if (namedElements.length === 0) {
      this.sync(snapshot);
      return Promise.resolve();
    }

    const cleanup = (): void => {
      for (const element of namedElements) {
        if (this.vtNamed.get(element) !== gen) continue;
        element.style.removeProperty("view-transition-name");
        element.style.removeProperty("view-transition-class");
        this.vtNamed.delete(element);
      }
    };
    return runCardViewTransition(() => this.sync(snapshot), cleanup);
  }

  async playCue(cue: DreamCue, snapshot: DreamSnapshot, fast: boolean): Promise<void> {
    const fxLayer = document.getElementById("fx-layer") as HTMLDivElement | null;
    if (!fxLayer) return;
    const previousBoxes = new Map(this.previousCardBoxes);
    for (const listener of this.cueListeners) listener(cue, snapshot);
    if (cue.kind === "makePeaceZero") {
      this.peaceZeroed.add(cue.cardId);
    }
    let embraceBleached = false;
    if (cue.kind === "embraceGlow") {
      this.embraceRibboned.add(cue.cardId);
      embraceBleached = this.peaceZeroed.delete(cue.cardId);
    }
    await playBoardCue(
      {
        stage: this.stage,
        fxLayer,
        root: document.getElementById("app-root") ?? this.stage,
        cardElement: (cardId) => this.elements.get(cardId),
        previousCardBox: (cardId) => previousBoxes.get(cardId) ?? null,
        zoneRect: (zoneId) => {
          if (!this.lastLayout) return null;
          if (zoneId === "zLoc") return this.lastLayout.zLoc;
          if (zoneId === "zVis") return this.lastLayout.zVis;
          if (zoneId === "zRoom") return this.lastLayout.zRoom;
          if (zoneId === "zBan") return this.lastLayout.zBan;
          if (zoneId === "zMem") return this.lastLayout.zMem;
          return null;
        },
        particles: this.particles,
        embraceBleached,
        fast,
      },
      cue,
      snapshot,
    );
  }

  private updateBackdrop(snapshot: DreamSnapshot): void {
    const delta = snapshot.score.bright - snapshot.score.dark;
    const brightOpacity = (delta > 0 ? Math.min(1, 0.25 + (delta / 20) * 0.75) : 0).toFixed(3);
    const darkOpacity = (delta < 0 ? Math.min(1, 0.25 + (-delta / 20) * 0.75) : 0).toFixed(3);

    const brightEl = this.bgBrightEl;
    const darkEl = this.bgDarkEl;
    if (brightEl && this.lastBrightOpacity !== brightOpacity) {
      this.lastBrightOpacity = brightOpacity;
      brightEl.style.opacity = brightOpacity;
    }
    if (darkEl && this.lastDarkOpacity !== darkOpacity) {
      this.lastDarkOpacity = darkOpacity;
      darkEl.style.opacity = darkOpacity;
    }
    const lean: StageLean = delta > 0 ? "bright" : delta < 0 ? "dark" : "neutral";
    if (this.lastLean !== lean) {
      this.lastLean = lean;
      this.stage.dataset.lean = lean;
    }

    const activeLoc = snapshot.zones.activeLocation
      ? snapshot.cards[snapshot.zones.activeLocation]
      : null;
    let atmo: StageAtmo = "none";
    if (activeLoc) {
      if (activeLoc.contentId === "hell") atmo = "hell";
      else if (activeLoc.contentId === "heaven") atmo = "heaven";
      else if (activeLoc.tone === "b") atmo = "bright";
      else if (activeLoc.tone === "d") atmo = "dark";
      else atmo = "uncertain";
    }
    if (this.lastAtmo !== atmo) {
      this.lastAtmo = atmo;
      this.stage.dataset.atmo = atmo;
    }
    // Exact-place atmosphere: Home/Heaven warm gold-indigo, Hell/Prison/Grave
    // crimson-plum, and Dormitory keyed to the current bright/dark alignment.
    const nextLocation = activeLoc?.contentId;
    if (this.lastLocation !== nextLocation) {
      this.lastLocation = nextLocation;
      if (nextLocation) this.stage.dataset.location = nextLocation;
      else delete this.stage.dataset.location;
    }
    // The astrolabe advances 30° per round via its rotate transition.
    const astroRot = `${Math.max(0, snapshot.round) * 30}deg`;
    if (this.lastAstroRot !== astroRot) {
      this.lastAstroRot = astroRot;
      this.stage.style.setProperty("--astro-rot", astroRot);
    }
    this.ambient?.setMood(lean, atmo, activeLoc?.contentId ?? null);
    this.particles?.setSkyMood({
      atmo,
      locationId: (activeLoc?.contentId as LocationId | undefined) ?? null,
    });
  }

  private emitMemorySweepRibbons(snapshot: DreamSnapshot, layout: Layout): void {
    const currentMemory = new Set(snapshot.zones.memory);
    for (const cardId of snapshot.zones.memory) {
      if (this.knownMemoryIds.has(cardId)) continue;
      if (this.embraceRibboned.has(cardId)) {
        this.embraceRibboned.delete(cardId);
        continue;
      }
      const prevBox = this.cardBoxes.get(cardId);
      const card = snapshot.cards[cardId];
      if (!prevBox || !card) continue;
      this.particles?.playMemoryRibbon(prevBox, layout.zMem, cardRibbonTone(card), false);
    }
    this.knownMemoryIds.clear();
    for (const cardId of currentMemory) this.knownMemoryIds.add(cardId);
  }

  private syncFearAura(snapshot: DreamSnapshot, layout: Layout, index: SyncIndex): void {
    const fearId =
      snapshot.zones.scene.find((id) => snapshot.cards[id]?.kind === "fear") ?? FEAR_CARD_ID;
    if (!index.sceneIndex.has(fearId)) {
      this.particles?.clearFearAura();
      return;
    }
    const target = this.targetFor(snapshot, fearId, layout, index);
    if (!target) {
      this.particles?.clearFearAura();
      return;
    }
    this.particles?.setFearAura(
      { x: target.x, y: target.y, w: target.w, h: target.h },
      Math.max(1, snapshot.fear.appearances),
    );
  }

  private ensureZones(): void {
    const zones: [string, string][] = [
      ["zLoc", "Locations"],
      ["zVis", "Visions"],
      ["zRoom", "Locked room"],
      ["zBan", "Banished"],
      ["zMem", "Your memory"],
    ];
    const anchor = document.getElementById("fx-layer");
    for (const [key, title] of zones) {
      const cached = this.zoneEls.get(key);
      if (cached && cached.zone.isConnected && cached.label.isConnected) continue;
      let zone = document.getElementById(key) as HTMLDivElement | null;
      let label = document.getElementById(`${key}L`) as HTMLDivElement | null;
      if (!zone) {
        zone = document.createElement("div");
        zone.id = key;
        zone.className = "zone";
        label = document.createElement("div");
        label.id = `${key}L`;
        label.className = "zl";
        label.textContent = title;
        if (anchor) {
          this.stage.insertBefore(zone, anchor);
          this.stage.insertBefore(label, anchor);
        } else {
          this.stage.prepend(zone);
          this.stage.prepend(label);
        }
      } else if (!label) {
        label = byId<HTMLDivElement>(`${key}L`);
      }
      this.zoneEls.set(key, { zone, label });
    }
  }

  private computeLayout(snapshot: DreamSnapshot): Layout {
    const stage = this.stage;
    const measuredW = stage.parentElement?.clientWidth ?? 0;
    const parentW = measuredW > 0 ? measuredW : 760;
    if (parentW < 760) {
      const ctl = document.getElementById("ctl");
      const ctlMax = `${parentW}px`;
      if (ctl && this.lastCtlMaxWidth !== ctlMax) {
        this.lastCtlMaxWidth = ctlMax;
        ctl.style.maxWidth = ctlMax;
      }
      const contestHit = document.getElementById("contest-scale-hit");
      if (contestHit) contestHit.style.maxWidth = ctlMax;
      if (this.turnMeterEl && this.turnMeterEl.parentElement?.id !== "contest-scale-bar" && this.lastMeterMaxWidth !== ctlMax) {
        this.lastMeterMaxWidth = ctlMax;
        this.turnMeterEl.style.maxWidth = ctlMax;
      }
      const mobile = this.buildMobileLayout(snapshot, parentW);
      const stageWidth = `${mobile.W}px`;
      if (this.lastStageWidth !== stageWidth) {
        this.lastStageWidth = stageWidth;
        stage.style.width = stageWidth;
      }
      this.applyLayoutGeometry(mobile);
      return mobile;
    }
    const availW = Math.max(760, parentW);
    const ctl = document.getElementById("ctl");
    const ctlH = ctl?.offsetHeight ?? 0;
    // The contest-scale HUD sits above the stage inside #wrap; reserve its
    // measured height (plus its bottom gap) so the board still fits the fold.
    const contestBar = document.getElementById("contest-scale-bar");
    const contestBarH = contestBar?.offsetHeight ?? 0;
    const turnMeter = document.getElementById("turn-order-meter");
    const turnMeterH =
      turnMeter && !contestBar?.contains(turnMeter) ? turnMeter.offsetHeight : 0;
    const chromeH =
      (ctlH > 0 ? ctlH : 58) +
      30 +
      (contestBarH > 0 ? contestBarH + 8 : 0) +
      (turnMeterH > 0 ? turnMeterH + 8 : 0);
    const hMax = Math.max(580, window.innerHeight - chromeH);
    const W = Math.max(760, Math.min(availW, Math.round(hMax * 2.15)));
    const stageWidth = `${W}px`;
    if (this.lastStageWidth !== stageWidth) {
      this.lastStageWidth = stageWidth;
      stage.style.width = stageWidth;
    }
    if (ctl && this.lastCtlMaxWidth !== stageWidth) {
      this.lastCtlMaxWidth = stageWidth;
      ctl.style.maxWidth = stageWidth;
    }
    const contestHit = document.getElementById("contest-scale-hit");
    if (contestHit && contestHit.style.maxWidth !== stageWidth) {
      contestHit.style.maxWidth = stageWidth;
    }
    if (this.turnMeterEl && !contestBar?.contains(this.turnMeterEl) && this.lastMeterMaxWidth !== stageWidth) {
      this.lastMeterMaxWidth = stageWidth;
      this.turnMeterEl.style.maxWidth = stageWidth;
    }

    const actorCount = 6 + snapshot.slots;
    const pad = Math.round(Math.min(24, Math.max(16, W * 0.014)));
    const maxCardWidth = 240;

    const buildClassic = (cardWidth: number): Layout => {
      const ch = Math.round(cardWidth * 1.5);
      const lw = Math.round(cardWidth * 2.1);
      const lh = Math.round(lw * 0.62);
      const gap = Math.round(cardWidth * 0.14);
      const top = 14;
      const sy = top + ch + 46;
      const ly = sy + ch + gap + 8;
      const stripY = ly + lh + 6;
      const rawSlot = Math.floor((W - pad * 2 - cardWidth - 24) / actorCount);
      const aw = Math.min(cardWidth, Math.floor(rawSlot * 0.9));
      const ah = Math.round(aw * 1.45);
      const slot = Math.min(rawSlot, Math.round(aw * 1.24));
      const off = Math.round((ah - aw) / 2);
      const actsY = stripY + 38;
      const by = actsY + 38;
      const H = by + ah + 22;
      const rx = Math.round(cardWidth * 0.34);
      return {
        mode: "classic",
        cw: cardWidth,
        ch,
        lw,
        lh,
        gap,
        top,
        sy,
        ly,
        stripY,
        slot,
        aw,
        ah,
        actsY,
        by,
        H,
        W,
        pad,
        actorStartX: pad + off,
        laneLeft: pad,
        laneRight: W - pad,
        off,
        zLoc: { x: pad, y: top, w: lw, h: lh },
        zVis: { x: pad + lw + gap * 2, y: top, w: cardWidth, h: ch },
        zRoom: { x: W - pad - cardWidth - rx, y: top, w: cardWidth, h: ch },
        zBan: { x: W - pad - 2 * cardWidth - rx - gap * 3, y: top, w: cardWidth, h: ch },
        zMem: { x: W - pad - cardWidth, y: H - ch - 52, w: cardWidth, h: ch },
      };
    };

    const buildWide = (cardWidth: number): Layout => {
      const ch = Math.round(cardWidth * 1.5);
      const lw = Math.round(cardWidth * 2.1);
      const lh = Math.round(lw * 0.62);
      const gap = Math.round(cardWidth * 0.14);
      const top = 16;
      const rx = Math.round(cardWidth * 0.34);
      const zLoc: Rect = { x: pad, y: top, w: lw, h: lh };
      const zVis: Rect = { x: pad, y: top + lh + 48, w: cardWidth, h: ch };
      const zRoom: Rect = { x: W - pad - cardWidth - rx, y: top, w: cardWidth, h: ch };
      const zBan: Rect = { x: zRoom.x - gap * 2 - cardWidth, y: top, w: cardWidth, h: ch };
      const sideGap = Math.max(20, Math.round(cardWidth * 0.2));
      const laneLeft = zLoc.x + zLoc.w + sideGap;
      const laneRight = zBan.x - sideGap;
      const sy = top + 4;
      const ly = sy + ch + gap + 8;
      const stripY = ly + lh + 6;
      const rawSlot = Math.floor((W - pad * 2 - cardWidth - 24) / actorCount);
      const aw = Math.min(cardWidth, Math.floor(rawSlot * 0.9));
      const ah = Math.round(aw * 1.45);
      const slot = Math.min(rawSlot, Math.round(aw * 1.24));
      const off = Math.round((ah - aw) / 2);
      const leftWingBottom = zVis.y + ch + 48;
      const actsY = Math.max(stripY + 38, leftWingBottom + 8);
      const by = actsY + 40;
      const H = by + ah + 20;
      return {
        mode: "wide",
        cw: cardWidth,
        ch,
        lw,
        lh,
        gap,
        top,
        sy,
        ly,
        stripY,
        slot,
        aw,
        ah,
        actsY,
        by,
        H,
        W,
        pad,
        actorStartX: pad + off,
        laneLeft,
        laneRight,
        off,
        zLoc,
        zVis,
        zRoom,
        zBan,
        zMem: { x: W - pad - cardWidth, y: H - ch - 52, w: cardWidth, h: ch },
      };
    };

    const solve = (maxW: number, builder: (cardWidth: number) => Layout): Layout => {
      let cw = Math.max(66, Math.min(maxCardWidth, maxW));
      let candidate = builder(cw);
      while (candidate.H > hMax && cw > 66) {
        cw -= 2;
        candidate = builder(cw);
      }
      return candidate;
    };

    const classic = solve(Math.floor((W - pad * 2) / 7.5), buildClassic);
    const wideMaxCw = Math.floor((W - pad * 2) / 9.2);
    const wide = W >= 1120 && wideMaxCw >= 86 ? solve(wideMaxCw, buildWide) : null;
    const layout = wide && wide.cw >= classic.cw + 8 ? wide : classic;
    this.applyLayoutGeometry(layout);
    return layout;
  }

  /**
   * Phones get a true single-column board rather than a 760px canvas hidden in
   * a horizontal scroller. Locations stay on the left; visions, locked room,
   * banished and memory form a compact 2×2 pile rail; the scene gets the full
   * lane; and abilities + allies become a 3-column action grid so every card
   * and status pill stays reachable without sideways scrolling or clipping.
   */
  private buildMobileLayout(snapshot: DreamSnapshot, parentW: number): Layout {
    const W = Math.max(280, Math.round(parentW));
    const pad = Math.max(10, Math.min(14, Math.round(W * 0.032)));
    const laneW = W - pad * 2;
    const top = 12;

    // Compact pile rail at the right of the location stack.
    const pileW = Math.max(58, Math.min(82, Math.round(laneW * 0.23)));
    const pileH = Math.round(pileW * 1.46);
    const pileGap = laneW < 310 ? 8 : 10;
    const railX = W - pad - pileW * 2 - pileGap;
    const railY2 = top + pileH + 30;
    const locW = Math.max(110, railX - pad - 12);
    const locH = Math.round(locW * 0.6);
    const locLabelY = top + locH + 17;
    const railBottom = railY2 + pileH + 24;
    const topBlockBottom = Math.max(locLabelY + 16, railBottom) + 8;

    // Scene lane: a true 3-column grid (wrapping to extra rows for crowded
    // scenes) so nine cards never pile on top of each other on a phone.
    const sy = topBlockBottom + 8;
    const gap = 8;
    const cw = Math.max(78, Math.min(108, Math.floor((laneW - gap * 2) / 3)));
    const ch = Math.round(cw * 1.5);
    const sceneRows = Math.max(1, Math.ceil(snapshot.zones.scene.length / 3));
    const ly = sy + sceneRows * ch + (sceneRows - 1) * gap + 18;
    const lw = Math.round(laneW * 0.78);
    const lh = Math.round(lw * 0.52);
    const stripY = ly + lh + 12;
    const actsY = stripY + 34;
    const by = actsY + 40;
    const cols = 3;
    const gridGap = 8;
    const aw = Math.floor((laneW - gridGap * (cols - 1)) / cols);
    const ah = Math.round(aw * 1.45);
    const actors = 6 + snapshot.slots;
    const rows = Math.ceil(actors / cols);
    const H = by + rows * ah + (rows - 1) * gridGap + 26;

    return {
      mode: "mobile",
      cw,
      ch,
      lw,
      lh,
      gap,
      top,
      sy,
      ly,
      stripY,
      slot: aw + gridGap,
      aw,
      ah,
      actsY,
      by,
      H,
      W,
      pad,
      actorStartX: pad,
      laneLeft: pad,
      laneRight: W - pad,
      off: 0,
      cols,
      gridGap,
      zLoc: { x: pad, y: top, w: locW, h: locH },
      zVis: { x: railX, y: top, w: pileW, h: pileH },
      zRoom: { x: railX + pileW + pileGap, y: top, w: pileW, h: pileH },
      zBan: { x: railX, y: railY2, w: pileW, h: pileH },
      zMem: { x: railX + pileW + pileGap, y: railY2, w: pileW, h: pileH },
    };
  }

  private applyLayoutGeometry(layout: Layout): void {
    const { cw, ch, top, H, W } = layout;
    const geometryKey = [
      layout.mode,
      W,
      H,
      cw,
      ch,
      layout.lw,
      layout.lh,
      layout.sy,
      layout.ly,
      layout.stripY,
      layout.actsY,
      layout.by,
      layout.laneLeft,
      layout.laneRight,
      layout.pad,
      layout.zLoc.x, layout.zLoc.y, layout.zLoc.w, layout.zLoc.h,
      layout.zVis.x, layout.zVis.y, layout.zVis.w, layout.zVis.h,
      layout.zRoom.x, layout.zRoom.y, layout.zRoom.w, layout.zRoom.h,
      layout.zBan.x, layout.zBan.y, layout.zBan.w, layout.zBan.h,
      layout.zMem.x, layout.zMem.y, layout.zMem.w, layout.zMem.h,
    ].join("|");
    if (this.lastGeometryKey === geometryKey) return;
    this.lastGeometryKey = geometryKey;

    const stage = this.stage;
    const rx = Math.round(cw * 0.34);
    const mobile = layout.mode === "mobile";
    stage.dataset.layout = layout.mode;

    stage.style.height = `${H}px`;
    const halo = this.haloEl ?? this.stage.querySelector<HTMLElement>(".halo-memory");
    if (halo) {
      const size = Math.round(Math.min(480, Math.max(210, cw * 2.05)));
      halo.style.width = `${size}px`;
      halo.style.height = `${size}px`;
      halo.style.left = `${Math.round(layout.zMem.x + layout.zMem.w / 2 - size / 2)}px`;
      halo.style.top = `${Math.round(layout.zMem.y + layout.zMem.h / 2 - size / 2)}px`;
    }
    this.ambient?.resize(W, H);
    this.particles?.resize(W, H);
    this.ensureZones();

    const zoneEntries: [keyof Pick<Layout, "zLoc" | "zVis" | "zRoom" | "zBan" | "zMem">, string][] = [
      ["zLoc", "zLoc"],
      ["zVis", "zVis"],
      ["zRoom", "zRoom"],
      ["zBan", "zBan"],
      ["zMem", "zMem"],
    ];
    for (const [key, id] of zoneEntries) {
      const zone = layout[key];
      const cached = this.zoneEls.get(id);
      const element = cached?.zone ?? byId<HTMLDivElement>(id);
      element.style.left = `${zone.x}px`;
      element.style.top = `${zone.y}px`;
      element.style.width = `${zone.w}px`;
      element.style.height = `${zone.h}px`;
      const label = cached?.label ?? byId<HTMLDivElement>(`${id}L`);
      if (mobile && (key === "zRoom" || key === "zMem")) {
        // Right-column pills are wider than their 76px pile; right-align them
        // to the stage edge so "LOCKED ROOM" / "YOUR MEMORY" are never clipped.
        label.style.left = "auto";
        label.style.right = `${W - (zone.x + zone.w)}px`;
      } else {
        label.style.left = `${zone.x}px`;
        label.style.right = "auto";
      }
      const labelGap = mobile ? 15 : key === "zLoc" && layout.mode === "wide" ? 16 : 26;
      label.style.top = `${zone.y + zone.h + labelGap}px`;
    }

    const bRoomBottom = top + ch + 84;
    const mkStep = cw < 115 ? 36 : 42;
    const mkTop = Math.max(bRoomBottom + 8, layout.zMem.y - (mkStep * 2 + 44));
    for (let index = 0; index < 3; index++) {
      const marker = this.markerEls[index] ?? document.getElementById(`mk${index}`);
      if (!marker) continue;
      marker.style.left = `${layout.zMem.x + Math.round(cw / 2) - 41}px`;
      marker.style.top = `${mkTop + index * mkStep}px`;
    }

    const strip = this.stripEl ?? byId("strip");
    strip.style.top = `${layout.stripY}px`;
    const stripInset = mobile ? 0 : layout.mode === "wide" ? 0 : Math.round(W * 0.08);
    strip.style.left = `${layout.laneLeft + stripInset}px`;
    strip.style.width = `${Math.max(mobile ? 100 : 320, layout.laneRight - layout.laneLeft - stripInset * 2)}px`;
    strip.style.right = "auto";

    const acts = this.actsEl ?? byId("acts");
    acts.style.top = `${layout.actsY}px`;
    acts.style.left = `${layout.pad + 4}px`;

    const roomButton = this.roomBtnEl ?? byId<HTMLButtonElement>("bRoom");
    roomButton.style.left = `${layout.zRoom.x}px`;
    roomButton.style.top = `${top + ch + 46}px`;
    roomButton.style.width = `${cw + rx}px`;
  }

  private ensureElement(cardId: string, snapshot: DreamSnapshot): CardElement {
    const existing = this.elements.get(cardId);
    if (existing) return existing;
    const element = document.createElement("div") as CardElement;
    element.className = "card down";
    element._down = true;
    element.dataset.cardId = cardId;
    element.innerHTML = '<div class="in"><div class="f"></div><div class="k"></div></div>';
    const back = element.querySelector<HTMLDivElement>(".k");
    if (back) {
      const isLoc = snapshot.cards[cardId]?.kind === "loc";
      const isExp = isExpansionCard(snapshot.cards[cardId], cardId);
      back.className = `k ${isLoc ? "bl" : "bv"}${isExp ? " is-exp-back" : ""}`;
      back.innerHTML = cardBackMarkup(isLoc ? "location" : "vision", isExp);
      if (isExp) {
        element.classList.add("card--exp");
        element._isExp = true;
      }
    }
    element.addEventListener("pointerdown", (event) => {
      element._lastPointerType = (event as PointerEvent).pointerType ?? null;
    });
    element.addEventListener("pointercancel", () => {
      element._lastPointerType = null;
    });
    element.addEventListener("click", () => {
      const touch = element._lastPointerType === "touch";
      element._lastPointerType = null;
      // Mouse/keyboard callers keep the original single-argument callback shape;
      // touch is the only path that needs to distinguish a first inspection tap.
      if (touch) this.callbacks.onCardClick(cardId, true);
      else this.callbacks.onCardClick(cardId);
    });
    element.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
        event.preventDefault();
        element._lastPointerType = null;
        element.click();
      }
    });
    this.stage.appendChild(element);
    this.elements.set(cardId, element);
    return element;
  }

  private renderCard(
    snapshot: DreamSnapshot,
    cardId: string,
    layout: Layout,
    index: SyncIndex,
    pendingFits: PendingDescriptionFit[],
  ): void {
    const target = this.targetFor(snapshot, cardId, layout, index);
    if (!target) return;
    const element = this.ensureElement(cardId, snapshot);

    const actor = index.actorsById.get(cardId);
    const card = snapshot.cards[cardId];
    const signature = faceSignature(snapshot, cardId, actor, index.recruitedIds.has(cardId));
    if (element._sig !== signature) {
      element._sig = signature;
      const face = faceFor(snapshot, cardId);
      const front = element.querySelector<HTMLDivElement>(".f");
      if (front) {
        front.className = `f ${face.cls}`;
        front.innerHTML = face.html;
      }
    }

    const nextKind = card?.kind;
    if (element._kind !== nextKind) {
      element._kind = nextKind;
      if (nextKind) element.dataset.kind = nextKind;
      else delete element.dataset.kind;
    }
    const isExp = isExpansionCard(card, cardId);
    if (element._isExp !== isExp) {
      element._isExp = isExp;
      element.classList.toggle("card--exp", isExp);
    }
    if (actor) {
      const recovered = element._prevRest !== undefined && element._prevRest > 0 && actor.rest === 0;
      element._prevRest = actor.rest;
      if (element._actor !== actor.kind) {
        element._actor = actor.kind;
        element.dataset.actor = actor.kind;
      }
      if (element.dataset.actorId !== actor.id) {
        element.dataset.actorId = actor.id;
      }
      const nextKey = actor.key;
      if (nextKey) {
        if (element.dataset.actorKey !== nextKey) element.dataset.actorKey = nextKey;
      } else if (element.dataset.actorKey !== undefined) {
        delete element.dataset.actorKey;
      }
      const nextRest = String(actor.rest);
      if (element._rest !== nextRest) {
        element._rest = nextRest;
        element.dataset.rest = nextRest;
      }
      const nextPlayable = String(actor.playable);
      if (element._playable !== nextPlayable) {
        element._playable = nextPlayable;
        element.dataset.playable = nextPlayable;
      }
      if (recovered) {
        triggerAbilitySheen(element);
        this.particles?.playAbilityWake({ x: target.x, y: target.y, w: target.w, h: target.h });
        this.callbacks.onAbilityRefresh?.();
      }
    } else {
      element._prevRest = undefined;
      if (element._actor !== undefined) {
        element._actor = undefined;
        delete element.dataset.actor;
      }
      if (element.dataset.actorId !== undefined) {
        delete element.dataset.actorId;
      }
      if (element.dataset.actorKey !== undefined) {
        delete element.dataset.actorKey;
      }
      if (element._rest !== undefined) {
        element._rest = undefined;
        delete element.dataset.rest;
      }
      if (element._playable !== undefined) {
        element._playable = undefined;
        delete element.dataset.playable;
      }
    }
    const isLocation = card?.kind === "loc";
    // At the narrow mobile grid a 108px ability card needs a ~12px base so its
    // rules stay legible; desktop keeps its existing compact scale.
    const fontUnit = isLocation ? 16 : layout.mode === "mobile" ? 8.8 : 9.4;
    const fs = target.w / fontUnit;
    if (element._w !== target.w) {
      element._w = target.w;
      element.style.width = `${target.w}px`;
    }
    if (element._h !== target.h) {
      element._h = target.h;
      element.style.height = `${target.h}px`;
    }
    if (element._fs !== fs) {
      element._fs = fs;
      element.style.fontSize = `${fs}px`;
    }

    const txFitKey = `${signature}|${target.w}|${target.h}|${layout.mode}`;
    if (target.up && element._txFitKey !== txFitKey) {
      element._txFitKey = txFitKey;
      pendingFits.push({
        element,
        cardWidth: target.w,
        isLocation,
        mobile: layout.mode === "mobile",
      });
    } else if (!target.up) {
      element._txFitKey = undefined;
    }

    const spotted = this.spotId === cardId;
    const scale = spotted ? Math.max(1.22, Math.min(1.55, 340 / target.w)) : 1;
    let x = Math.round(target.x);
    let y = Math.round(target.y);
    let rotation = target.rot ?? 0;
    // Tabletop cards settle at a slight, deterministic angle. Scene cards and
    // the memory pile look handled rather than machine-aligned; actor rest
    // rotations (90deg sideways), the setup grid and fans stay perfectly
    // upright / deterministic.
    if (card && actor === undefined) {
      if (index.sceneIndex.has(cardId) || index.memoryIndex.has(cardId)) {
        rotation += restingAngle(cardId);
      }
    }
    if (spotted) {
      const margin = 16;
      const extraX = target.w * 0.5 * (scale - 1);
      const extraTop = target.h * 0.6 * (scale - 1);
      const extraBottom = target.h * 0.4 * (scale - 1);
      if (x - extraX < margin) x = Math.round(margin + extraX);
      if (x + target.w + extraX > layout.W - margin) {
        x = Math.round(layout.W - margin - target.w - extraX);
      }
      if (y - extraTop < margin) y = Math.round(margin + extraTop);
      if (y + target.h + extraBottom > layout.H - margin) {
        y = Math.round(layout.H - margin - target.h - extraBottom);
      }
    }
    const tf = `translate(${x}px,${y}px) rotate(${rotation}deg) scale(${scale})`;
    if (element._tf !== tf) {
      element._tf = tf;
      element.style.transform = tf;
    }
    const wasDown = element._wasDown;
    const isDown = !target.up;
    element._wasDown = isDown;
    if (element._down !== isDown) {
      element._down = isDown;
      element.classList.toggle("down", isDown);
    }
    if (wasDown !== undefined && wasDown !== isDown) {
      this.triggerCardFlip(element, !isDown);
    }
    const buried = Boolean(target.buried) && !spotted && !(this.selectionIds?.has(cardId) ?? false);
    if (element._buried !== buried) {
      element._buried = buried;
      element.classList.toggle("is-buried", buried);
    }
    const tipPayload = this.tooltipDataFor(cardId, actor, card, isDown, index.recruitedIds.has(cardId));
    if (tipPayload) element.dataset.longDesc = "true";
    else delete element.dataset.longDesc;
    this.tooltip.setTarget(element, tipPayload);
    if (wasDown === true && target.up) {
      this.callbacks.onCardFlip?.(cardId, card?.kind === "loc");
    }

    const moved = element._x !== undefined && (element._x !== x || element._y !== y);
    element._x = x;
    element._y = y;
    this.cardBoxes.set(cardId, { x: target.x, y: target.y, w: target.w, h: target.h });
    if (element._zt !== undefined) {
      clearTimeout(element._zt);
      element._zt = undefined;
    }
    if (moved || spotted) {
      const z = spotted ? 1500 : 900;
      if (element._z !== z) {
        element._z = z;
        element.style.zIndex = String(z);
      }
      element._zt = window.setTimeout(() => {
        element._z = target.z;
        element.style.zIndex = String(target.z);
        element._zt = undefined;
      }, 700);
    } else if (element._z !== target.z) {
      element._z = target.z;
      element.style.zIndex = String(target.z);
    }

    if (element._spot !== spotted) {
      element._spot = spotted;
      element.classList.toggle("spot", spotted);
    }
    const nextSpotTone = spotted ? this.spotTone : undefined;
    if (element._spotTone !== nextSpotTone) {
      element._spotTone = nextSpotTone;
      if (nextSpotTone) element.dataset.spotTone = nextSpotTone;
      else delete element.dataset.spotTone;
    }
    const candidate = this.selectionIds?.has(cardId) ?? false;
    if (element._cand !== candidate) {
      element._cand = candidate;
      element.classList.toggle("cand", candidate);
    }
    const dim = this.selectionIds !== null && !candidate;
    if (element._dim !== dim) {
      element._dim = dim;
      element.classList.toggle("dim", dim);
    }
    const off =
      actor !== undefined && this.selectionIds === null && actor.rest === 0 && !actor.playable;
    if (element._off !== off) {
      element._off = off;
      element.classList.toggle("off", off);
    }

    const resting = actor !== undefined && actor.rest > 0;
    const readyActor = actor !== undefined && actor.rest === 0 && actor.playable;
    const pileClickable =
      actor === undefined && card !== undefined
        ? index.banishedIndex.has(cardId) || index.lockedRoomIndex.has(cardId)
        : false;
    const lift =
      this.selectionIds !== null
        ? candidate
        : candidate || readyActor || (target.up && card !== undefined) || pileClickable;
    const liftVal = String(lift && !off && !resting);
    if (element._lift !== liftVal) {
      element._lift = liftVal;
      element.dataset.lift = liftVal;
    }

    const focusable =
      this.selectionIds !== null
        ? candidate
        : actor !== undefined || target.up || pileClickable;
    if (element._focusable !== focusable) {
      element._focusable = focusable;
      element.tabIndex = focusable ? 0 : -1;
    }
    if (focusable) {
      if (element._roleBtn !== true) {
        element._roleBtn = true;
        element.setAttribute("role", "button");
      }
      const aria = this.ariaLabelFor(snapshot, cardId, actor, card, target.up, pileClickable, index);
      if (element._aria !== aria) {
        element._aria = aria;
        element.setAttribute("aria-label", aria);
      }
    } else {
      if (element._roleBtn) {
        element._roleBtn = false;
        element.removeAttribute("role");
      }
      if (element._aria !== undefined) {
        element._aria = undefined;
        element.removeAttribute("aria-label");
      }
    }
  }

  private tooltipDataFor(
    cardId: string,
    actor: DreamSnapshot["actors"][number] | undefined,
    card: DreamSnapshot["cards"][string] | undefined,
    isDown: boolean,
    recruited: boolean,
  ): CardTooltipData | null {
    if (isDown) return null;
    if (actor?.kind === "ability") {
      if (!actor.text.trim()) return null;
      return {
        cardId,
        name: actor.name,
        text: actor.text,
        tag: "ABILITY",
        value: null,
        tone: "ability",
        isExp: false,
        statuses: [],
      };
    }
    if (!card) return null;
    const text =
      card.kind === "loc" ? `${card.text} Draw ${card.draw ?? 0}.` : card.text;
    if (!text.trim()) return null;
    const isExp = isExpansionCard(card, cardId);
    const statuses: string[] = [];
    if (card.altered.repressed) statuses.push("repressed");
    if (card.altered.fragile) statuses.push("fragile");
    if (card.altered.anchored) statuses.push("anchored");
    if (card.altered.embraced) statuses.push("embraced");

    let tone: CardTooltipTone;
    let tag: string;
    if (card.kind === "loc") {
      tone = card.tone === "b" ? "bright" : card.tone === "d" ? "dark" : "uncertain";
      tag = "LOCATION";
    } else if (card.kind === "terror") {
      tone = "terror";
      tag = "TERROR";
    } else if (card.kind === "fear") {
      tone = "fear";
      tag = cardId === FEAR_CARD_ID ? "FEAR" : "BOSS FEAR";
    } else if (card.kind === "ally") {
      tone = "bright";
      tag = "ALLY";
    } else if (card.kind === "bmem") {
      tone = "bright";
      tag = "MEMORY";
    } else if (card.kind === "dmem") {
      tone = "dark";
      tag = "MEMORY";
    } else {
      tone = "dark";
      tag = "ENEMY";
    }

    return {
      cardId,
      name: card.name,
      text,
      tag,
      value: recruited ? null : card.v,
      tone,
      isExp,
      statuses,
    };
  }

  private ariaLabelFor(
    _snapshot: DreamSnapshot,
    cardId: string,
    actor: DreamSnapshot["actors"][number] | undefined,
    card: DreamSnapshot["cards"][string] | undefined,
    faceUp: boolean,
    pileClickable: boolean,
    index: SyncIndex,
  ): string {
    if (actor) {
      const state =
        actor.rest > 0
          ? `Resting for ${actor.rest} more round${actor.rest === 1 ? "" : "s"}.`
          : actor.playable
            ? "Ready to play."
            : `Unavailable: ${actor.whyNot ?? "not right now"}.`;
      return `${actor.name}. ${actor.text} ${state}`;
    }
    if (!card) return "Card";
    const tag = {
      ally: "Ally",
      enemy: "Enemy",
      bmem: "Bright memory",
      dmem: "Dark memory",
      fear: cardId === FEAR_CARD_ID ? "Your worst fear" : "Boss fear",
      terror: "Night terror",
      loc: "Location",
    }[card.kind];
    if (!faceUp) {
      if (!pileClickable) return "Face-down card.";
      return index.lockedRoomIndex.has(cardId)
        ? "Face-down card in the locked room. Open the locked room."
        : "Face-down card in the banished pile. Open the banished pile.";
    }
    return `${tag}: ${card.name}. Weight ${card.v}. ${card.text}`;
  }

  private renderMarkers(snapshot: DreamSnapshot): void {
    let allies = 0;
    let enemies = 0;
    let brightLocs = 0;
    let darkLocs = 0;
    let brightMems = 0;
    let darkMems = 0;
    for (const cardId of snapshot.zones.memory) {
      const card = snapshot.cards[cardId];
      if (!card) continue;
      if (card.kind === "ally") allies += 1;
      else if (card.kind === "enemy") enemies += 1;
      else if (card.kind === "loc") {
        if (card.tone === "b") brightLocs += 1;
        else if (card.tone === "d") darkLocs += 1;
      } else if (card.kind === "bmem") brightMems += 1;
      else if (card.kind === "dmem") darkMems += 1;
      else if (card.kind === "terror") {
        const contest = terrorContestIndex(card);
        if (contest === 0) enemies += 1;
        else if (contest === 1) darkMems += 1;
      }
    }
    const counts: [number, number][] = [
      [allies, enemies],
      [brightLocs, darkLocs],
      [brightMems, darkMems],
    ];
    counts.forEach(([left, right], index) => {
      const marker = this.markerEls[index] ?? document.getElementById(`mk${index}`);
      if (marker) marker.dataset.l = left > right ? "l" : right > left ? "r" : "t";
    });
  }

  /** Enable preserve-3d and flip animation only for the 690ms flip duration. */
  private triggerCardFlip(element: CardElement, toFaceUp: boolean): void {
    if (element._flipTimer !== undefined) {
      clearTimeout(element._flipTimer);
      element._flipTimer = undefined;
    }
    element.classList.remove("is-flipping-up", "is-flipping-down");
    element.classList.add("is-flipping", toFaceUp ? "is-flipping-up" : "is-flipping-down");
    element._flipTimer = window.setTimeout(() => {
      element.classList.remove("is-flipping", "is-flipping-up", "is-flipping-down");
      element._flipTimer = undefined;
    }, 720);
  }

  /**
   * Batched FastDOM description fitter: writes maxPx across all newly rendered
   * cards first, measures once in a single layout pass, and binary-searches the
   * 0.5px grid only for the few cards that overflow at maxPx.
   */
  private fitPendingDescriptions(pending: readonly PendingDescriptionFit[]): void {
    interface FitJob {
      bd: HTMLElement;
      tx: HTMLElement;
      text: string;
      cardWidth: number;
      isLocation: boolean;
      mobile: boolean;
      minPx: number;
      maxPx: number;
      lo: number;
      hi: number;
      best: number;
    }

    const jobs: FitJob[] = [];
    for (const item of pending) {
      const bd = item.element.querySelector<HTMLElement>(".bd");
      const tx = bd?.querySelector<HTMLElement>(".tx");
      if (!bd || !tx) continue;
      const text = tx.textContent?.trim() ?? "";
      if (!text) {
        delete bd.dataset.truncated;
        continue;
      }
      const { minPx, maxPx } = descriptionFitBounds(item.cardWidth, item.isLocation, item.mobile);
      tx.style.setProperty("--tx-size", `${maxPx}px`);
      jobs.push({
        bd,
        tx,
        text,
        cardWidth: item.cardWidth,
        isLocation: item.isLocation,
        mobile: item.mobile,
        minPx,
        maxPx,
        lo: Math.round(minPx * 2),
        hi: Math.round(maxPx * 2) - 1,
        best: -1,
      });
    }
    if (jobs.length === 0) return;

    // Single batched read pass after all maxPx writes.
    const shrinking: FitJob[] = [];
    const fallback: FitJob[] = [];
    for (const job of jobs) {
      const clientH = job.tx.clientHeight;
      const scrollH = job.tx.scrollHeight;
      if (clientH <= 0 || scrollH <= 0) {
        fallback.push(job);
      } else if (scrollH <= clientH + 1) {
        delete job.bd.dataset.truncated;
      } else {
        shrinking.push(job);
      }
    }

    for (const job of fallback) {
      const estimate = estimateDescriptionFit(job.text, job.cardWidth, job.isLocation, job.mobile);
      job.tx.style.setProperty("--tx-size", `${estimate.sizePx}px`);
      if (estimate.truncated) job.bd.dataset.truncated = "true";
      else delete job.bd.dataset.truncated;
    }

    // Batched binary search across overflowing cards (≤4 layout passes total).
    while (shrinking.length > 0) {
      let anyActive = false;
      for (const job of shrinking) {
        if (job.lo > job.hi) continue;
        anyActive = true;
        const mid = (job.lo + job.hi) >> 1;
        job.tx.style.setProperty("--tx-size", `${mid / 2}px`);
      }
      if (!anyActive) break;
      for (const job of shrinking) {
        if (job.lo > job.hi) continue;
        const mid = (job.lo + job.hi) >> 1;
        if (job.tx.scrollHeight <= job.tx.clientHeight + 1) {
          job.best = mid;
          job.lo = mid + 1;
        } else {
          job.hi = mid - 1;
        }
      }
    }

    for (const job of shrinking) {
      const minSteps = Math.round(job.minPx * 2);
      if (job.best >= minSteps) {
        job.tx.style.setProperty("--tx-size", `${job.best / 2}px`);
        delete job.bd.dataset.truncated;
      } else {
        job.tx.style.setProperty("--tx-size", `${job.minPx}px`);
        job.bd.dataset.truncated = "true";
      }
    }
  }

  private targetFor(
    snapshot: DreamSnapshot,
    cardId: string,
    L: Layout,
    syncIndex: SyncIndex,
  ): Target | null {
    const actor = syncIndex.actorsById.get(cardId);
    if (actor) {
      if (L.mode === "mobile") {
        const cols = L.cols ?? 3;
        const gridGap = L.gridGap ?? 8;
        const index =
          actor.kind === "ability"
            ? (syncIndex.abilityIndex.get(cardId) ?? -1)
            : 6 + (syncIndex.allyIndex.get(cardId) ?? -1);
        const col = index % cols;
        const row = Math.floor(index / cols);
        return {
          x: L.actorStartX + col * (L.aw + gridGap),
          y: L.by + row * (L.ah + gridGap),
          w: L.aw,
          h: L.ah,
          // A sideways card is wider than its grid cell on a phone and would
          // cover its neighbours; the leaf faces dim and the eye/rest pill carry
          // the state instead, keeping every tap target exposed.
          rot: 0,
          up: true,
          z: actor.kind === "ability" ? 200 + index : 220 + index,
        };
      }
      if (actor.kind === "ability") {
        const index = syncIndex.abilityIndex.get(cardId) ?? -1;
        return {
          x: L.actorStartX + index * L.slot,
          y: L.by,
          w: L.aw,
          h: L.ah,
          rot: actor.rest > 0 ? 90 : 0,
          up: true,
          z: 200 + index,
        };
      }
      const index = syncIndex.allyIndex.get(cardId) ?? -1;
      return {
        x: L.actorStartX + (6 + index) * L.slot,
        y: L.by,
        w: L.aw,
        h: L.ah,
        rot: actor.rest > 0 ? 90 : 0,
        up: true,
        z: 210 + index,
      };
    }

    const card = snapshot.cards[cardId];
    if (!card) return null;
    const z = snapshot.zones;

    const compactPile = L.mode === "mobile";
    let index = syncIndex.visionsIndex.get(cardId);
    if (index !== undefined) return pile(L.zVis, index, false, 60, compactPile, z.visions.length);
    index = syncIndex.locationsIndex.get(cardId);
    if (index !== undefined) return pile(L.zLoc, index, false, 60, compactPile, z.locations.length);
    const laneW = L.laneRight - L.laneLeft;
    const clampToLane = (desiredX: number, width: number) =>
      Math.max(L.laneLeft, Math.min(L.laneRight - width, desiredX));
    index = syncIndex.sceneIndex.get(cardId);
    if (index !== undefined) {
      const n = z.scene.length;
      if (L.mode === "mobile") {
        const cols = 3;
        const sw = L.cw;
        const sh = L.ch;
        const col = index % cols;
        const row = Math.floor(index / cols);
        const total = cols * sw + (cols - 1) * 8;
        const startX = L.laneLeft + Math.max(0, (laneW - total) / 2);
        return {
          x: startX + col * (sw + 8),
          y: L.sy + row * (L.ch + 8) + Math.round((L.ch - sh) / 2),
          w: sw,
          h: sh,
          up: true,
          z: 100 + index,
        };
      }
      const sw = Math.min(L.cw, Math.floor((laneW - (n - 1) * L.gap) / n));
      const sh = Math.round(sw * 1.5);
      const total = n * sw + (n - 1) * L.gap;
      const startX = clampToLane((L.W - total) / 2, total);
      return {
        x: startX + index * (sw + L.gap),
        y: L.sy + Math.round((L.ch - sh) / 2),
        w: sw,
        h: sh,
        up: true,
        z: 100 + index,
      };
    }
    const locX = clampToLane((L.W - L.lw) / 2, L.lw);
    if (L.mode === "mobile") {
      const hasHeld = z.held !== null && z.held !== z.activeLocation;
      if (z.activeLocation === cardId || z.held === cardId) {
        if (hasHeld && z.activeLocation !== null) {
          const activeW = Math.round(laneW * 0.55);
          const heldW = Math.round(laneW * 0.35);
          const activeH = Math.round(activeW * 0.6);
          const heldH = Math.round(heldW * 0.68);
          const total = activeW + heldW + L.gap;
          const startX = L.laneLeft + Math.max(0, (laneW - total) / 2);
          if (z.activeLocation === cardId) {
            return {
              x: startX,
              y: L.ly + Math.round((L.lh - activeH) / 2),
              w: activeW,
              h: activeH,
              up: true,
              z: 90,
            };
          }
          return {
            x: startX + activeW + L.gap,
            y: L.ly + Math.round((L.lh - heldH) / 2),
            w: heldW,
            h: heldH,
            up: true,
            z: 91,
          };
        }
        if (z.activeLocation === cardId) {
          return {
            x: L.laneLeft + Math.max(0, (laneW - L.lw) / 2),
            y: L.ly,
            w: L.lw,
            h: L.lh,
            up: true,
            z: 90,
          };
        }
        const heldW = Math.round(L.lw * 0.68);
        const heldH = Math.round(heldW * 0.64);
        return {
          x: L.laneLeft + Math.max(0, (laneW - heldW) / 2),
          y: L.ly + Math.round((L.lh - heldH) / 2),
          w: heldW,
          h: heldH,
          up: true,
          z: 91,
        };
      }
    }
    if (z.activeLocation === cardId) {
      return { x: locX, y: L.ly, w: L.lw, h: L.lh, up: true, z: 90 };
    }
    if (z.held === cardId) {
      return {
        x: locX + L.lw + L.gap,
        y: L.ly,
        w: Math.round(L.lh / 1.5),
        h: L.lh,
        up: true,
        z: 91,
      };
    }
    index = syncIndex.memoryIndex.get(cardId);
    if (index !== undefined) {
      return pile(L.zMem, z.memory.length - 1 - index, false, 60, compactPile, z.memory.length);
    }
    index = syncIndex.banishedIndex.get(cardId);
    if (index !== undefined) {
      return pile(L.zBan, z.banished.length - 1 - index, true, 60, compactPile, z.banished.length);
    }
    index = syncIndex.lockedRoomIndex.get(cardId);
    if (index !== undefined) {
      // Mobile pile rails are flush with the stage safe edge, so keep the
      // stack aligned to its zone instead of stepping past the right margin.
      const stackStep = L.mode === "mobile" ? 0 : Math.round(L.cw * 0.16);
      return {
        x: L.zRoom.x + index * stackStep,
        y: L.zRoom.y + index * (L.mode === "mobile" ? 2 : 3),
        w: L.mode === "mobile" ? L.zRoom.w : L.cw,
        h: L.mode === "mobile" ? L.zRoom.h : L.ch,
        up: card.seen,
        z: 60 + index,
      };
    }
    return null;
  }
}

function indexList(ids: readonly string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < ids.length; i++) map.set(ids[i]!, i);
  return map;
}

function pile(
  zone: Rect,
  depth: number,
  up: boolean,
  zIndex: number,
  compact = false,
  count = 1,
): Target {
  // On the narrow phone rail a pile must stay inside its zone frame; desktop
  // stacks keep their tactile diagonal drift. Only top 2, every 5th step, and
  // the bottom edge card stay rendered — occluded interior cards are culled.
  const shift = compact ? Math.min(depth, 6) * Math.min(1.2, zone.w * 0.015) : Math.min(depth, 40) * 0.55;
  const keepVisible = depth <= 1 || depth % 5 === 0 || depth >= count - 1;
  return {
    x: zone.x + shift,
    y: zone.y + shift,
    w: zone.w,
    h: zone.h,
    up,
    z: zIndex - depth,
    buried: !keepVisible,
  };
}

/**
 * Deterministic organic tabletop resting angle in roughly ±2.6°. The hash is
 * stable for a card id across re-renders, so a card never jitters between
 * frames or resets when the board syncs. Setup slots and fans stay at 0°.
 */
export function restingAngle(cardId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < cardId.length; index += 1) {
    hash ^= cardId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const bucket = ((hash >>> 0) % 7) - 3;
  return bucket * 0.85;
}

export interface DescriptionFitBounds {
  minPx: number;
  maxPx: number;
  maxLines: number;
}

export function descriptionFitBounds(
  cardWidth: number,
  isLocation: boolean,
  mobile: boolean,
): DescriptionFitBounds {
  if (isLocation) {
    return {
      minPx: 8,
      maxPx: Math.min(10.5, Math.max(8.5, Math.round((cardWidth / 28) * 2) / 2)),
      maxLines: 2,
    };
  }
  if (mobile) {
    return { minPx: 7.5, maxPx: 9.5, maxLines: 3 };
  }
  return {
    minPx: 8,
    maxPx: Math.min(10, Math.max(8.5, Math.round((cardWidth / 15) * 2) / 2)),
    maxLines: 3,
  };
}

/** Deterministic fallback sizing when real layout metrics are unavailable (e.g. happy-dom). */
export function estimateDescriptionFit(
  text: string,
  cardWidth: number,
  isLocation: boolean,
  mobile: boolean,
): { sizePx: number; truncated: boolean } {
  const { minPx, maxPx, maxLines } = descriptionFitBounds(cardWidth, isLocation, mobile);
  const innerWidth = Math.max(56, cardWidth - (isLocation ? 26 : 20));
  for (let size = maxPx; size >= minPx; size = Math.round((size - 0.5) * 2) / 2) {
    const charsPerLine = Math.max(6, innerWidth / (size * 0.52));
    const lines = Math.ceil((text.length * 1.12) / charsPerLine);
    if (lines <= maxLines) return { sizePx: size, truncated: false };
  }
  return { sizePx: minPx, truncated: true };
}
