import { FEAR_CARD_ID, type DreamCue, type DreamSnapshot, type LocationId, type SpotTone } from "../game/types";
import { stageBackgroundUrls } from "./card-art";
import { cardBackMarkup, faceFor } from "./card-face";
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
}

interface CardElement extends HTMLDivElement {
  _x?: number;
  _y?: number;
  _sig?: string;
  _zt?: number;
  _prevRest?: number;
  _wasDown?: boolean;
}

const MARK_ICONS = {
  ally: '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="13" r="5"/><path d="M3 24c0-6 4-8 9-8s9 2 9 8z"/><ellipse cx="12" cy="4" rx="6" ry="2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  enemy:
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="13" r="5"/><path d="M3 24c0-6 4-8 9-8s9 2 9 8z"/><path d="M8 9Q4 7 5 2Q9 5 10 9zM16 9Q20 7 19 2Q15 5 14 9z"/></svg>',
  door: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 22V10a7 7 0 0 1 14 0v12z"/><circle cx="15" cy="15" r="1.2" fill="currentColor"/></svg>',
  spiral:
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 12m0 0c1-1 2.500 0 2 1.500s-3 2-4 .500-0-4 2-5 6 0 6 4-4 8-8 7-8-6-5-10 9-5 11 1"/></svg>',
};

/**
 * The browser stage. It owns DOM card elements, placement geometry and
 * highlight/spot state; the dream snapshot stays the only gameplay source.
 */
export class Board {
  private readonly stage = byId<HTMLDivElement>("stage");
  private readonly elements = new Map<string, CardElement>();
  private captionTimer: number | null = null;

  busy = false;
  spotId: string | null = null;
  spotTone: SpotTone = "boon";
  selectionIds: ReadonlySet<string> | null = null;
  private lastPointerType: string | null = null;
  private lastLayout: Layout | null = null;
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
  /** Last snapshot's zone membership, used to decide whether a sync moved cards. */
  private lastZoneSignature = "";
  /** Stable key for namespacing each card's view-transition-name. */
  private viewTransitionPrefix = "b";

  /** The caption/title of the active board pick, used by targeting previews. */
  selectionTitle: string | null = null;
  /** The ability model that opened the current board target choice (for the arc). */
  targetingActorId: string | null = null;

  constructor(private readonly callbacks: BoardCallbacks) {}

  /** Stop ambient animation and pointer listeners while the board is off-screen. */
  stopAmbient(): void {
    this.ambient?.destroy();
    this.ambient = null;
    this.particles?.destroy();
    this.particles = null;
  }

  resetView(): void {
    this.stopAmbient();
    resetCueVfx();
    for (const element of this.elements.values()) {
      if (element._zt !== undefined) clearTimeout(element._zt);
    }
    if (this.captionTimer !== null) clearTimeout(this.captionTimer);
    this.elements.clear();
    this.cardBoxes.clear();
    this.previousCardBoxes.clear();
    this.knownMemoryIds.clear();
    this.embraceRibboned.clear();
    this.peaceZeroed.clear();
    this.captionTimer = null;
    this.spotId = null;
    this.spotTone = "boon";
    this.selectionIds = null;
    this.selectionTitle = null;
    this.targetingActorId = null;
    this.lastLayout = null;
    this.lastZoneSignature = "";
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
    const canvas = this.stage.querySelector<HTMLCanvasElement>("#flow-field");
    this.ambient = canvas ? mountFlowField(this.stage, canvas) : null;
    const skyHost = this.stage.querySelector<HTMLElement>("#sky-particles");
    const fearHost = this.stage.querySelector<HTMLElement>("#fear-particles");
    const fxHost = this.stage.querySelector<HTMLElement>("#fx-particles");
    this.particles = skyHost && fearHost && fxHost ? mountParticleStage(skyHost, fearHost, fxHost) : null;
    const roomButton = byId<HTMLButtonElement>("bRoom");
    roomButton.addEventListener("click", () => this.callbacks.onOpenRoom());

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
    byId("strip").textContent = text;
  }

  /** Remember which ability plaque opened the current board target choice. */
  setTargetingActor(actorId: string | null): void {
    this.targetingActorId = actorId;
  }

  flashCaption(text: string, ms: number): void {
    this.setCaption(text);
    this.captionTimer = window.setTimeout(() => {
      this.captionTimer = null;
      if (byId("strip").textContent === text) byId("strip").textContent = "";
    }, ms);
  }

  sync(snapshot: DreamSnapshot): void {
    this.lastZoneSignature = this.zoneSignature(snapshot);
    const layout = this.computeLayout(snapshot);
    this.lastLayout = layout;
    const previousBoxes = new Map(this.cardBoxes);
    this.updateBackdrop(snapshot);
    this.emitMemorySweepRibbons(snapshot, layout);
    const ids = [
      ...Object.keys(snapshot.cards),
      ...snapshot.actors.filter((actor) => actor.kind === "ability").map((actor) => actor.id),
    ];
    for (const id of ids) this.renderCard(snapshot, id, layout);
    this.previousCardBoxes = previousBoxes;
    this.syncFearAura(snapshot, layout);
    this.renderMarkers(snapshot);

    const { max, left } = snapshot.actions;
    byId("acts").innerHTML =
      `Actions left <b>${left}</b>${"●".repeat(left)}` +
      `<span class="e">${"○".repeat(Math.max(0, max - left))}</span>`;

    const over = snapshot.outcome !== null;
    const disabled = this.busy || this.selectionIds !== null || over;
    const roomButton = byId<HTMLButtonElement>("bRoom");
    roomButton.hidden = snapshot.zones.lockedRoom.length === 0;
    roomButton.disabled = disabled;
    byId<HTMLButtonElement>("bEnd").disabled = disabled;
    for (const listener of this.syncListeners) listener(snapshot);
  }

  /** Zone membership text used to spot scene→memory / locked-room moves. */
  private zoneSignature(snapshot: DreamSnapshot): string {
    const z = snapshot.zones;
    return [
      z.visions.join(","),
      z.locations.join(","),
      z.scene.join(","),
      z.memory.join(","),
      z.banished.join(","),
      z.lockedRoom.join(","),
      z.held ?? "",
      z.activeLocation ?? "",
    ].join("|");
  }

  /**
   * Sync that notices cross-zone card movement and wraps it in a native View
   * Transition. Presentation-only: without support, in fast mode or reduced
   * motion it runs the ordinary synchronous sync. Resolves once the DOM update
   * has committed so cues never wait for the visual flight to finish.
   */
  syncWithTransitions(snapshot: DreamSnapshot): Promise<void> {
    const next = this.zoneSignature(snapshot);
    const moved = this.lastZoneSignature !== "" && this.lastZoneSignature !== next;
    if (!moved) {
      this.sync(snapshot);
      return Promise.resolve();
    }
    return runCardViewTransition(() => this.sync(snapshot));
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
    const brightOpacity = delta > 0 ? Math.min(1, 0.25 + (delta / 20) * 0.75) : 0;
    const darkOpacity = delta < 0 ? Math.min(1, 0.25 + (-delta / 20) * 0.75) : 0;

    const brightEl = this.stage.querySelector<HTMLElement>(".bg-bright");
    const darkEl = this.stage.querySelector<HTMLElement>(".bg-dark");
    if (brightEl) brightEl.style.opacity = brightOpacity.toFixed(3);
    if (darkEl) darkEl.style.opacity = darkOpacity.toFixed(3);
    this.stage.dataset.lean = delta > 0 ? "bright" : delta < 0 ? "dark" : "neutral";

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
    this.stage.dataset.atmo = atmo;
    // Exact-place atmosphere: Home/Heaven warm gold-indigo, Hell/Prison/Grave
    // crimson-plum, and Dormitory keyed to the current bright/dark alignment.
    if (activeLoc?.contentId) this.stage.dataset.location = activeLoc.contentId;
    else delete this.stage.dataset.location;
    // The astrolabe advances 30° per round via its rotate transition.
    this.stage.style.setProperty("--astro-rot", `${Math.max(0, snapshot.round) * 30}deg`);
    const lean: StageLean = delta > 0 ? "bright" : delta < 0 ? "dark" : "neutral";
    this.ambient?.setMood(lean, atmo);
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

  private syncFearAura(snapshot: DreamSnapshot, layout: Layout): void {
    if (!snapshot.zones.scene.includes(FEAR_CARD_ID)) {
      this.particles?.clearFearAura();
      return;
    }
    const target = this.targetFor(snapshot, FEAR_CARD_ID, layout);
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
      let zone = document.getElementById(key);
      if (!zone) {
        zone = document.createElement("div");
        zone.id = key;
        zone.className = "zone";
        const label = document.createElement("div");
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
      }
    }
  }

  private computeLayout(snapshot: DreamSnapshot): Layout {
    const stage = this.stage;
    const measuredW = stage.parentElement?.clientWidth ?? 0;
    const parentW = measuredW > 0 ? measuredW : 760;
    if (parentW < 760) {
      const ctl = document.getElementById("ctl");
      if (ctl) ctl.style.maxWidth = `${parentW}px`;
      const mobile = this.buildMobileLayout(snapshot, parentW);
      stage.style.width = `${mobile.W}px`;
      this.applyLayoutGeometry(mobile);
      return mobile;
    }
    const availW = Math.max(760, parentW);
    const ctl = document.getElementById("ctl");
    const ctlH = ctl?.offsetHeight ?? 0;
    // The contest-scale HUD sits above the stage inside #wrap; reserve its
    // measured height (plus its bottom gap) so the board still fits the fold.
    const contestBarH = document.getElementById("contest-scale-bar")?.offsetHeight ?? 0;
    const chromeH = (ctlH > 0 ? ctlH : 58) + 30 + (contestBarH > 0 ? contestBarH + 8 : 0);
    const hMax = Math.max(580, window.innerHeight - chromeH);
    const W = Math.max(760, Math.min(availW, Math.round(hMax * 2.15)));
    stage.style.width = `${W}px`;
    if (ctl) ctl.style.maxWidth = `${W}px`;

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
    const W = Math.max(320, Math.round(parentW));
    const pad = Math.max(10, Math.min(14, Math.round(W * 0.032)));
    const laneW = W - pad * 2;
    const top = 12;

    // Compact pile rail at the right of the location stack.
    const pileW = Math.max(70, Math.min(82, Math.round(laneW * 0.23)));
    const pileH = Math.round(pileW * 1.46);
    const pileGap = 10;
    const railX = W - pad - pileW * 2 - pileGap;
    const railY2 = top + pileH + 30;
    const locW = Math.max(140, railX - pad - 12);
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
    const stage = this.stage;
    const { cw, ch, top, H, W } = layout;
    const rx = Math.round(cw * 0.34);
    const mobile = layout.mode === "mobile";
    stage.dataset.layout = layout.mode;

    stage.style.height = `${H}px`;
    const halo = this.stage.querySelector<HTMLElement>(".halo-memory");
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
      const element = byId<HTMLDivElement>(id);
      element.style.left = `${zone.x}px`;
      element.style.top = `${zone.y}px`;
      element.style.width = `${zone.w}px`;
      element.style.height = `${zone.h}px`;
      const label = byId<HTMLDivElement>(`${id}L`);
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
      const marker = document.getElementById(`mk${index}`);
      if (!marker) continue;
      marker.style.left = `${layout.zMem.x + Math.round(cw / 2) - 41}px`;
      marker.style.top = `${mkTop + index * mkStep}px`;
    }

    const strip = byId("strip");
    strip.style.top = `${layout.stripY}px`;
    const stripInset = mobile ? 0 : layout.mode === "wide" ? 0 : Math.round(W * 0.08);
    strip.style.left = `${layout.laneLeft + stripInset}px`;
    strip.style.width = `${Math.max(mobile ? 100 : 320, layout.laneRight - layout.laneLeft - stripInset * 2)}px`;
    strip.style.right = "auto";

    const acts = byId("acts");
    acts.style.top = `${layout.actsY}px`;
    acts.style.left = `${layout.pad + 4}px`;

    const roomButton = byId<HTMLButtonElement>("bRoom");
    roomButton.style.left = `${layout.zRoom.x}px`;
    roomButton.style.top = `${top + ch + 46}px`;
    roomButton.style.width = `${cw + rx}px`;
  }

  private ensureElement(cardId: string, snapshot: DreamSnapshot): CardElement {
    const existing = this.elements.get(cardId);
    if (existing) return existing;
    const element = document.createElement("div") as CardElement;
    element.className = "card down";
    element.dataset.cardId = cardId;
    // Stable per-card names let native View Transitions animate individual
    // cards across zones instead of cross-fading the whole stage.
    const safeId = cardId.replace(/[^a-zA-Z0-9_-]/g, "-");
    element.style.setProperty(
      "view-transition-name",
      `card-${this.viewTransitionPrefix}-${safeId}`,
    );
    element.style.setProperty("view-transition-class", "dream-card");
    element.innerHTML = '<div class="in"><div class="f"></div><div class="k"></div></div>';
    const back = element.querySelector<HTMLDivElement>(".k");
    if (back) {
      const isLoc = snapshot.cards[cardId]?.kind === "loc";
      back.className = `k ${isLoc ? "bl" : "bv"}`;
      back.innerHTML = cardBackMarkup(isLoc ? "location" : "vision");
    }
    element.addEventListener("pointerdown", (event) => {
      this.lastPointerType = (event as PointerEvent).pointerType ?? null;
    });
    element.addEventListener("click", () => {
      const touch = this.lastPointerType === "touch";
      this.lastPointerType = null;
      // Mouse/keyboard callers keep the original single-argument callback shape;
      // touch is the only path that needs to distinguish a first inspection tap.
      if (touch) this.callbacks.onCardClick(cardId, true);
      else this.callbacks.onCardClick(cardId);
    });
    element.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
        event.preventDefault();
        element.click();
      }
    });
    this.stage.appendChild(element);
    this.elements.set(cardId, element);
    return element;
  }

  private renderCard(snapshot: DreamSnapshot, cardId: string, layout: Layout): void {
    const target = this.targetFor(snapshot, cardId, layout);
    if (!target) return;
    const element = this.ensureElement(cardId, snapshot);

    const face = faceFor(snapshot, cardId);
    const signature = face.cls + face.html;
    if (element._sig !== signature) {
      element._sig = signature;
      const front = element.querySelector<HTMLDivElement>(".f");
      if (front) {
        front.className = `f ${face.cls}`;
        front.innerHTML = face.html;
      }
    }

    const actor = snapshot.actors.find((item) => item.id === cardId);
    const card = snapshot.cards[cardId];
    if (card) element.dataset.kind = card.kind;
    else delete element.dataset.kind;
    if (actor) {
      const recovered = element._prevRest !== undefined && element._prevRest > 0 && actor.rest === 0;
      element._prevRest = actor.rest;
      element.dataset.actor = actor.kind;
      element.dataset.actorId = actor.id;
      if (actor.key) element.dataset.actorKey = actor.key;
      else delete element.dataset.actorKey;
      element.dataset.rest = String(actor.rest);
      element.dataset.playable = String(actor.playable);
      if (recovered) {
        triggerAbilitySheen(element);
        this.particles?.playAbilityWake({ x: target.x, y: target.y, w: target.w, h: target.h });
        this.callbacks.onAbilityRefresh?.();
      }
    } else {
      element._prevRest = undefined;
      delete element.dataset.actor;
      delete element.dataset.actorId;
      delete element.dataset.actorKey;
      delete element.dataset.rest;
      delete element.dataset.playable;
    }
    const isLocation = card?.kind === "loc";
    // At the narrow mobile grid a 108px ability card needs a ~12px base so its
    // rules stay legible; desktop keeps its existing compact scale.
    const fontUnit = isLocation ? 16 : layout.mode === "mobile" ? 8.8 : 9.4;
    element.style.width = `${target.w}px`;
    element.style.height = `${target.h}px`;
    element.style.fontSize = `${target.w / fontUnit}px`;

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
      if (snapshot.zones.scene.includes(cardId) || snapshot.zones.memory.includes(cardId)) {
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
    element.style.transform = `translate(${x}px,${y}px) rotate(${rotation}deg) scale(${scale})`;
    const wasDown = element._wasDown;
    element._wasDown = !target.up;
    element.classList.toggle("down", !target.up);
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
      element.style.zIndex = String(spotted ? 1500 : 900);
      element._zt = window.setTimeout(() => {
        element.style.zIndex = String(target.z);
        element._zt = undefined;
      }, 700);
    } else {
      element.style.zIndex = String(target.z);
    }

    element.classList.toggle("spot", spotted);
    if (spotted) element.dataset.spotTone = this.spotTone;
    else delete element.dataset.spotTone;
    const candidate = this.selectionIds?.has(cardId) ?? false;
    element.classList.toggle("cand", candidate);
    element.classList.toggle("dim", this.selectionIds !== null && !candidate);
    const off =
      actor !== undefined && this.selectionIds === null && actor.rest === 0 && !actor.playable;
    element.classList.toggle("off", off);

    const resting = actor !== undefined && actor.rest > 0;
    const readyActor = actor !== undefined && actor.rest === 0 && actor.playable;
    const pileClickable =
      actor === undefined && card !== undefined
        ? snapshot.zones.banished.includes(cardId) || snapshot.zones.lockedRoom.includes(cardId)
        : false;
    const lift =
      this.selectionIds !== null
        ? candidate
        : candidate || readyActor || (target.up && card !== undefined) || pileClickable;
    element.dataset.lift = String(lift && !off && !resting);

    const focusable =
      this.selectionIds !== null
        ? candidate
        : actor !== undefined || target.up || pileClickable;
    element.tabIndex = focusable ? 0 : -1;
    if (focusable) {
      element.setAttribute("role", "button");
      element.setAttribute(
        "aria-label",
        this.ariaLabelFor(snapshot, cardId, actor, card, target.up, pileClickable),
      );
    } else {
      element.removeAttribute("role");
      element.removeAttribute("aria-label");
    }
  }

  private ariaLabelFor(
    snapshot: DreamSnapshot,
    cardId: string,
    actor: DreamSnapshot["actors"][number] | undefined,
    card: DreamSnapshot["cards"][string] | undefined,
    faceUp: boolean,
    pileClickable: boolean,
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
      fear: "Your worst fear",
      loc: "Location",
    }[card.kind];
    if (!faceUp) {
      if (!pileClickable) return "Face-down card.";
      return snapshot.zones.lockedRoom.includes(cardId)
        ? "Face-down card in the locked room. Open the locked room."
        : "Face-down card in the banished pile. Open the banished pile.";
    }
    return `${tag}: ${card.name}. Weight ${card.v}. ${card.text}`;
  }

  private renderMarkers(snapshot: DreamSnapshot): void {
    const memory = snapshot.zones.memory
      .map((cardId) => snapshot.cards[cardId])
      .filter((card): card is NonNullable<typeof card> => Boolean(card));
    const counts: [number, number][] = [
      [
        memory.filter((card) => card.kind === "ally").length,
        memory.filter((card) => card.kind === "enemy").length,
      ],
      [
        memory.filter((card) => card.kind === "loc" && card.tone === "b").length,
        memory.filter((card) => card.kind === "loc" && card.tone === "d").length,
      ],
      [
        memory.filter((card) => card.kind === "bmem").length,
        memory.filter((card) => card.kind === "dmem").length,
      ],
    ];
    counts.forEach(([left, right], index) => {
      const marker = document.getElementById(`mk${index}`);
      if (marker) marker.dataset.l = left > right ? "l" : right > left ? "r" : "t";
    });
  }

  private targetFor(snapshot: DreamSnapshot, cardId: string, L: Layout): Target | null {
    const actor = snapshot.actors.find((item) => item.id === cardId);
    if (actor) {
      if (L.mode === "mobile") {
        const cols = L.cols ?? 3;
        const gridGap = L.gridGap ?? 8;
        const index =
          actor.kind === "ability"
            ? snapshot.actors
                .filter((item) => item.kind === "ability")
                .findIndex((item) => item.id === cardId)
            : 6 + snapshot.zones.allies.findIndex((slot) => slot.cardId === cardId);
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
        const index = snapshot.actors
          .filter((item) => item.kind === "ability")
          .findIndex((item) => item.id === cardId);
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
      const index = snapshot.zones.allies.findIndex((slot) => slot.cardId === cardId);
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
    let index = z.visions.indexOf(cardId);
    if (index >= 0) return pile(L.zVis, index, false, 60, compactPile);
    index = z.locations.indexOf(cardId);
    if (index >= 0) return pile(L.zLoc, index, false, 60, compactPile);
    const laneW = L.laneRight - L.laneLeft;
    const clampToLane = (desiredX: number, width: number) =>
      Math.max(L.laneLeft, Math.min(L.laneRight - width, desiredX));
    index = z.scene.indexOf(cardId);
    if (index >= 0) {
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
    index = z.memory.indexOf(cardId);
    if (index >= 0) return pile(L.zMem, z.memory.length - 1 - index, false, 60, compactPile);
    index = z.banished.indexOf(cardId);
    if (index >= 0) return pile(L.zBan, z.banished.length - 1 - index, true, 60, compactPile);
    index = z.lockedRoom.indexOf(cardId);
    if (index >= 0) {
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

function pile(zone: Rect, depth: number, up: boolean, zIndex: number, compact = false): Target {
  // On the narrow phone rail a pile must stay inside its zone frame; desktop
  // stacks keep their tactile diagonal drift.
  const shift = compact ? Math.min(depth, 6) * Math.min(1.2, zone.w * 0.015) : Math.min(depth, 40) * 0.55;
  return {
    x: zone.x + shift,
    y: zone.y + shift,
    w: zone.w,
    h: zone.h,
    up,
    z: zIndex - depth,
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
