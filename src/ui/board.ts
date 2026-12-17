import type { DreamCue, DreamSnapshot, SpotTone } from "../game/types";
import { stageBackgroundUrls } from "./card-art";
import { cardBackMarkup, faceFor } from "./card-face";
import { byId, escapeHtml } from "./dom";
import { playBoardCue, triggerAbilitySheen } from "./effects";
import { mountFlowField, type AmbientField, type StageAtmo, type StageLean } from "./flow-field";
import { stageOrnamentsMarkup } from "./ornaments";

export interface BoardCallbacks {
  onCardClick(cardId: string): void;
  onOpenRoom(): void;
  onAbilityRefresh?(): void;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Layout {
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
  off: number;
  zLoc: Rect;
  zVis: Rect;
  zRoom: Rect;
  zBan: Rect;
  zMem: Rect;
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
  private lastLayout: Layout | null = null;
  private ambient: AmbientField | null = null;

  constructor(private readonly callbacks: BoardCallbacks) {}

  /** Stop ambient animation and pointer listeners while the board is off-screen. */
  stopAmbient(): void {
    this.ambient?.destroy();
    this.ambient = null;
  }

  resetView(): void {
    this.stopAmbient();
    for (const element of this.elements.values()) {
      if (element._zt !== undefined) clearTimeout(element._zt);
    }
    if (this.captionTimer !== null) clearTimeout(this.captionTimer);
    this.elements.clear();
    this.captionTimer = null;
    this.spotId = null;
    this.spotTone = "boon";
    this.selectionIds = null;
    this.lastLayout = null;
    this.stage.dataset.atmo = "none";
    this.stage.dataset.lean = "neutral";
    this.stage.setAttribute("aria-label", "Dream board");

    const bg = stageBackgroundUrls();
    const bgImg = (cls: string, url: string | null) =>
      url ? `<img class="bg-layer ${cls}" src="${escapeHtml(url)}" alt="" draggable="false">` : "";

    this.stage.innerHTML =
      `<div id="stage-bg">${bgImg("bg-neutral", bg.neutral)}${bgImg("bg-bright", bg.bright)}${bgImg("bg-dark", bg.dark)}` +
      '<div class="stage-calm" aria-hidden="true"></div><div class="stage-atmo" aria-hidden="true"></div>' +
      '<canvas id="flow-field" aria-hidden="true"></canvas><div class="pointer-aura" aria-hidden="true"></div></div>' +
      `<div id="stage-ornaments" aria-hidden="true">${stageOrnamentsMarkup()}</div>` +
      '<div id="fx-layer"></div>' +
      '<div id="strip" role="status" aria-live="polite"></div><div id="acts"></div>' +
      '<button type="button" id="bRoom">Open the locked room</button>';
    const canvas = this.stage.querySelector<HTMLCanvasElement>("#flow-field");
    this.ambient = canvas ? mountFlowField(this.stage, canvas) : null;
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
  }

  setCaption(text: string): void {
    if (this.captionTimer !== null) {
      clearTimeout(this.captionTimer);
      this.captionTimer = null;
    }
    byId("strip").textContent = text;
  }

  flashCaption(text: string, ms: number): void {
    this.setCaption(text);
    this.captionTimer = window.setTimeout(() => {
      this.captionTimer = null;
      if (byId("strip").textContent === text) byId("strip").textContent = "";
    }, ms);
  }

  sync(snapshot: DreamSnapshot): void {
    const layout = this.computeLayout(snapshot);
    this.lastLayout = layout;
    this.updateBackdrop(snapshot);
    const ids = [
      ...Object.keys(snapshot.cards),
      ...snapshot.actors.filter((actor) => actor.kind === "ability").map((actor) => actor.id),
    ];
    for (const id of ids) this.renderCard(snapshot, id, layout);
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
  }

  async playCue(cue: DreamCue, snapshot: DreamSnapshot, fast: boolean): Promise<void> {
    const fxLayer = document.getElementById("fx-layer") as HTMLDivElement | null;
    if (!fxLayer) return;
    await playBoardCue(
      {
        stage: this.stage,
        fxLayer,
        cardElement: (cardId) => this.elements.get(cardId),
        zoneRect: (zoneId) => {
          if (!this.lastLayout) return null;
          if (zoneId === "zLoc") return this.lastLayout.zLoc;
          if (zoneId === "zVis") return this.lastLayout.zVis;
          if (zoneId === "zRoom") return this.lastLayout.zRoom;
          if (zoneId === "zBan") return this.lastLayout.zBan;
          if (zoneId === "zMem") return this.lastLayout.zMem;
          return null;
        },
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
    const lean: StageLean = delta > 0 ? "bright" : delta < 0 ? "dark" : "neutral";
    this.ambient?.setMood(lean, atmo);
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
    const W = Math.max(760, stage.parentElement?.clientWidth ?? 760);
    stage.style.width = `${W}px`;
    const actorCount = 6 + snapshot.slots;
    const hMax = Math.max(600, window.innerHeight - 110);
    let cw = Math.min(132, Math.floor((W - 32) / (7 + 6 * 0.14)));

    const dimensions = (cardWidth: number) => {
      const ch = Math.round(cardWidth * 1.5);
      const lw = Math.round(cardWidth * 2.1);
      const lh = Math.round(lw * 0.62);
      const gap = Math.round(cardWidth * 0.14);
      const top = 14;
      const sy = top + ch + 34;
      const ly = sy + ch + gap + 6;
      const stripY = ly + lh + 6;
      const slot = Math.floor((W - 32 - cardWidth - 24) / actorCount);
      const aw = Math.min(cardWidth, Math.floor(slot * 0.9));
      const ah = Math.round(aw * 1.45);
      const actsY = stripY + 44;
      const by = actsY + 30;
      const H = by + ah + 24;
      return { cw: cardWidth, ch, lw, lh, gap, top, sy, ly, stripY, slot, aw, ah, actsY, by, H };
    };

    let P = dimensions(cw);
    while (P.H > hMax && cw > 66) {
      cw -= 2;
      P = dimensions(cw);
    }

    const { ch, lw, lh, gap, top, H } = P;
    const rx = Math.round(cw * 0.34);
    const layout: Layout = {
      ...P,
      W,
      off: Math.round((P.ah - P.aw) / 2),
      zLoc: { x: 16, y: top, w: lw, h: lh },
      zVis: { x: 16 + lw + gap * 2, y: top, w: cw, h: ch },
      zRoom: { x: W - 16 - cw - rx, y: top, w: cw, h: ch },
      zBan: { x: W - 16 - 2 * cw - rx - gap * 3, y: top, w: cw, h: ch },
      zMem: { x: W - 16 - cw, y: H - ch - 46, w: cw, h: ch },
    };
    stage.style.height = `${H}px`;
    const halo = this.stage.querySelector<HTMLElement>(".halo-memory");
    if (halo) {
      const size = Math.round(Math.min(340, Math.max(210, cw * 2.05)));
      halo.style.width = `${size}px`;
      halo.style.height = `${size}px`;
      halo.style.left = `${Math.round(layout.zMem.x + layout.zMem.w / 2 - size / 2)}px`;
      halo.style.top = `${Math.round(layout.zMem.y + layout.zMem.h / 2 - size / 2)}px`;
    }
    this.ambient?.resize(W, H);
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
      label.style.left = `${zone.x}px`;
      label.style.top = `${zone.y + zone.h + 26}px`;
    }

    for (let index = 0; index < 3; index++) {
      const marker = document.getElementById(`mk${index}`);
      if (!marker) continue;
      marker.style.left = `${layout.zMem.x + Math.round(cw / 2) - 41}px`;
      marker.style.top = `${layout.zMem.y - 132 + index * 42}px`;
    }

    byId("strip").style.top = `${P.stripY}px`;
    byId("acts").style.top = `${P.actsY}px`;
    const roomButton = byId<HTMLButtonElement>("bRoom");
    roomButton.style.left = `${layout.zRoom.x}px`;
    roomButton.style.top = `${top + ch + 46}px`;
    roomButton.style.width = `${cw + rx}px`;
    return layout;
  }

  private ensureElement(cardId: string, snapshot: DreamSnapshot): CardElement {
    const existing = this.elements.get(cardId);
    if (existing) return existing;
    const element = document.createElement("div") as CardElement;
    element.className = "card down";
    element.dataset.cardId = cardId;
    element.innerHTML = '<div class="in"><div class="f"></div><div class="k"></div></div>';
    const back = element.querySelector<HTMLDivElement>(".k");
    if (back) {
      const isLoc = snapshot.cards[cardId]?.kind === "loc";
      back.className = `k ${isLoc ? "bl" : "bv"}`;
      back.innerHTML = cardBackMarkup(isLoc ? "location" : "vision");
    }
    element.addEventListener("click", () => this.callbacks.onCardClick(cardId));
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
      element.dataset.rest = String(actor.rest);
      element.dataset.playable = String(actor.playable);
      if (recovered) {
        triggerAbilitySheen(element);
        this.callbacks.onAbilityRefresh?.();
      }
    } else {
      element._prevRest = undefined;
      delete element.dataset.actor;
      delete element.dataset.rest;
      delete element.dataset.playable;
    }
    const isLocation = card?.kind === "loc";
    const fontUnit = isLocation ? 16 : 9.4;
    element.style.width = `${target.w}px`;
    element.style.height = `${target.h}px`;
    element.style.fontSize = `${target.w / fontUnit}px`;

    const scale = this.spotId === cardId ? 1.55 : 1;
    const x = Math.round(target.x);
    const y = Math.round(target.y);
    element.style.transform = `translate(${x}px,${y}px) rotate(${target.rot ?? 0}deg) scale(${scale})`;
    element.classList.toggle("down", !target.up);

    const moved = element._x !== undefined && (element._x !== x || element._y !== y);
    element._x = x;
    element._y = y;
    if (element._zt !== undefined) {
      clearTimeout(element._zt);
      element._zt = undefined;
    }
    if (moved || this.spotId === cardId) {
      element.style.zIndex = String(this.spotId === cardId ? 1500 : 900);
      element._zt = window.setTimeout(() => {
        element.style.zIndex = String(target.z);
        element._zt = undefined;
      }, 700);
    } else {
      element.style.zIndex = String(target.z);
    }

    const spotted = this.spotId === cardId;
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
      if (actor.kind === "ability") {
        const index = snapshot.actors
          .filter((item) => item.kind === "ability")
          .findIndex((item) => item.id === cardId);
        return {
          x: 16 + L.off + index * L.slot,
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
        x: 16 + L.off + (6 + index) * L.slot,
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

    let index = z.visions.indexOf(cardId);
    if (index >= 0) return pile(L.zVis, index, false, 60);
    index = z.locations.indexOf(cardId);
    if (index >= 0) return pile(L.zLoc, index, false, 60);
    index = z.scene.indexOf(cardId);
    if (index >= 0) {
      const n = z.scene.length;
      const sw = Math.min(L.cw, Math.floor((L.W - 32 - (n - 1) * L.gap) / n));
      const sh = Math.round(sw * 1.5);
      const total = n * sw + (n - 1) * L.gap;
      return {
        x: (L.W - total) / 2 + index * (sw + L.gap),
        y: L.sy + Math.round((L.ch - sh) / 2),
        w: sw,
        h: sh,
        up: true,
        z: 100 + index,
      };
    }
    if (z.activeLocation === cardId) {
      return { x: (L.W - L.lw) / 2, y: L.ly, w: L.lw, h: L.lh, up: true, z: 90 };
    }
    if (z.held === cardId) {
      return {
        x: (L.W + L.lw) / 2 + L.gap,
        y: L.ly,
        w: Math.round(L.lh / 1.5),
        h: L.lh,
        up: true,
        z: 91,
      };
    }
    index = z.memory.indexOf(cardId);
    if (index >= 0) return pile(L.zMem, z.memory.length - 1 - index, false, 60);
    index = z.banished.indexOf(cardId);
    if (index >= 0) return pile(L.zBan, z.banished.length - 1 - index, true, 60);
    index = z.lockedRoom.indexOf(cardId);
    if (index >= 0) {
      return {
        x: L.zRoom.x + index * Math.round(L.cw * 0.16),
        y: L.zRoom.y + index * 3,
        w: L.cw,
        h: L.ch,
        up: card.seen,
        z: 60 + index,
      };
    }
    return null;
  }
}

function pile(zone: Rect, depth: number, up: boolean, zIndex: number): Target {
  return {
    x: zone.x + Math.min(depth, 40) * 0.55,
    y: zone.y + Math.min(depth, 40) * 0.55,
    w: zone.w,
    h: zone.h,
    up,
    z: zIndex - depth,
  };
}
