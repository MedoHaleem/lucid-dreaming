import { computeEndTurnPreview } from "../../../game/preview";
import type { EndTurnPreview, TerrorThreat } from "../../../game/preview";
import type { DreamCue, DreamSnapshot } from "../../../game/types";
import type { SpecLayer, SpecLayerContext } from "../types";

/**
 * Phase 2.1 — end-turn consequence preview and worst-fear ("Jolt Awake") warning.
 *
 * Presentation-only spec layer: hovering, focusing or long-pressing #bEnd, or
 * toggling the layer-owned #bPreview button, asks the pure
 * `computeEndTurnPreview(snapshot)` selector what the current board is about to
 * do and paints the answer inside #stage. A pinned preview survives pointerup,
 * pointerleave and blur so touch and keyboard users never depend on a fragile
 * long-press. Nothing here touches the Dream, its zones or the snapshot; every
 * node and class this layer adds is removed on close / sync / reset / cue /
 * destroy.
 */

const LONG_PRESS_MS = 450;
const HEARTBEAT_THROTTLE_MS = 500;
const END_LABEL = "End turn";
const FEAR_LABEL = "Jolt Awake";
const PREVIEW_LABEL = "Preview scene end";
const HIDE_PREVIEW_LABEL = "Hide preview";
const PREVIEW_BUTTON_ID = "bPreview";
const FEAR_BANNER_ID = "tactical-fear-banner";
const FEAR_FALLBACK_NAME = "YOUR WORST FEAR";
const FEAR_HINT_TEXT = "It cannot be banished, only driven away: Fight, Run or another ability.";
const TOY_STORE_PROJECTED_NOTE = "Projected — dark cards resolve first";
const UNCERTAIN_LOCATION_NOTE = "Hidden cards or chance may still change that";
/** What the active location may do once every dark card and Night Terror is done. */
const AFTER_DARK_TEXT: Record<NonNullable<EndTurnPreview["afterDarkEffect"]>, string> = {
  subway: "may turn a weak bright memory dark",
  rooftop: "may strengthen a bright memory",
  mirror: "sides with the strongest card",
  aquarium: "may ready a resting ability or ally",
  studio: "may restore a banished memory",
  basement: "may drain 2 from bright cards",
  waxmuseum: "may lock away the strongest bright card",
  crossroads: "may turn bright or dark by the abilities you used",
  poolrooms: "sides with the stronger half of the scene",
};
const PREVIEW_NODE_SELECTOR = [
  ".preview-exec-badge",
  "#tactical-overlay-svg",
  ".tactical-intent-legend",
  ".preview-location-pill",
  ".toystore-held-pin-badge",
  ".eyelid-vignette",
  ".tactical-preview-sr",
].join(", ");

/**
 * #bEnd may carry the stable tutorial anchor `<span id="end-turn-btn">`
 * (index.html). Keep the label inside that span so switching to "Jolt Awake"
 * and back never removes the anchor; fixtures without the span (the existing
 * tactical-preview tests) still get the plain button textContent.
 */
function endLabelTarget(target: HTMLButtonElement): HTMLElement {
  return target.querySelector<HTMLElement>("#end-turn-btn") ?? target;
}

function readEndLabel(target: HTMLButtonElement): string {
  return (endLabelTarget(target).textContent ?? "").trim();
}

function writeEndLabel(target: HTMLButtonElement, label: string): void {
  const inner = target.querySelector<HTMLElement>("#end-turn-btn");
  if (inner) {
    if (inner.textContent !== label) inner.textContent = label;
  } else if (target.textContent !== label) {
    target.textContent = label;
  }
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ArcGeometry {
  startX: number;
  startY: number;
  controlX: number;
  controlY: number;
  endX: number;
  endY: number;
}

interface Point {
  x: number;
  y: number;
}

type ArcKind = EndTurnPreview["threatArcs"][number]["kind"] | TerrorThreat["kind"];

/** One "source → possible targets" row of the visible causal legend. */
interface IntentRow {
  uid: string;
  step: number | null;
  kind: ArcKind | "after-dark";
  text: string;
}

/** One drawn line from a card that acts to a card it can hit. */
interface PreviewArc {
  fromUid: string;
  toUid: string;
  kind: ArcKind;
  probabilistic: boolean;
  outcome: string;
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
function arcGeometry(from: Box, to: Box): ArcGeometry {
  const startX = from.x + from.w / 2;
  const startY = from.y + from.h;
  const endX = to.x + to.w / 2;
  const endY = to.y;
  const dx = endX - startX;
  const lift = Math.max(18, Math.min(64, Math.abs(dx) * 0.18));
  return {
    startX,
    startY,
    controlX: startX + dx / 2,
    controlY: Math.min(startY, endY) - lift,
    endX,
    endY,
  };
}

function quadraticArc(geometry: ArcGeometry): string {
  const coord = (value: number): string => value.toFixed(1);
  const { startX, startY, controlX, controlY, endX, endY } = geometry;
  return `M ${coord(startX)} ${coord(startY)} Q ${coord(controlX)} ${coord(controlY)} ${coord(endX)} ${coord(endY)}`;
}

/** Point on the quadratic Bézier at `t` (0 = source card, 1 = target card). */
function pointOnArc(geometry: ArcGeometry, t: number): Point {
  const inverse = 1 - t;
  const a = inverse * inverse;
  const b = 2 * inverse * t;
  const c = t * t;
  return {
    x: a * geometry.startX + b * geometry.controlX + c * geometry.endX,
    y: a * geometry.startY + b * geometry.controlY + c * geometry.endY,
  };
}

/** Every card that will act, in order: the dark cards, then the Night Terrors. */
function actingOrder(preview: EndTurnPreview): EndTurnPreview["executionOrder"] {
  const terrors = new Set(preview.terrorThreats.map((threat) => threat.uid));
  const first = preview.executionOrder.length + 1;
  return [
    ...preview.executionOrder,
    ...[...terrors].map((uid, index) => ({ uid, step: first + index })),
  ];
}

function executionSteps(preview: EndTurnPreview): Map<string, number> {
  const steps = new Map<string, number>();
  for (const entry of actingOrder(preview)) steps.set(entry.uid, entry.step);
  return steps;
}

/** What a Night Terror does to one card, e.g. "may be banished" or "loses 2". */
function terrorOutcome({ kind, probabilistic }: TerrorThreat): string {
  if (kind === "undertow-drain") return probabilistic ? "may lose 2" : "loses 2";
  const verb = probabilistic ? "may be" : "is";
  if (kind === "falling-banish") return `${verb} banished`;
  if (kind === "undertow-push") return `${verb} pushed back`;
  return `${verb} locked away`;
}

/**
 * One arc per source and possible victim. Undertow can drain and push the same
 * ally; those two share a line, drawn as the push.
 */
function previewArcs(preview: EndTurnPreview): PreviewArc[] {
  const terrorArcs = new Map<string, PreviewArc>();
  for (const threat of preview.terrorThreats) {
    for (const toUid of threat.targetUids) {
      const key = `${threat.uid} ${toUid}`;
      const drained = terrorArcs.get(key);
      const outcome = terrorOutcome(threat);
      terrorArcs.set(key, {
        fromUid: threat.uid,
        toUid,
        kind: threat.kind,
        probabilistic: threat.probabilistic,
        outcome: drained ? `${drained.outcome}, ${outcome}` : outcome,
      });
    }
  }
  return [
    ...preview.threatArcs.map((arc) => ({
      ...arc,
      outcome: arc.kind === "shove-risk" ? "may be pushed back" : "may be banished",
    })),
    ...terrorArcs.values(),
  ];
}

function terrorRowText(threat: TerrorThreat, snapshot: DreamSnapshot): string {
  const source = snapshot.cards[threat.uid]?.name ?? threat.uid;
  const count = threat.targetUids.length;
  if (count === 1) {
    const uid = threat.targetUids[0]!;
    return `${source} → ${snapshot.cards[uid]?.name ?? uid} ${terrorOutcome(threat)}`;
  }
  if (threat.kind === "undertow-drain") {
    return `${source} → ${threat.probabilistic ? "up to " : ""}${count} bright cards lose 2`;
  }
  const targets = threat.kind === "undertow-push" ? "allies" : "bright cards";
  return `${source} → 1 of ${count} ${targets} ${terrorOutcome(threat)}`;
}

/**
 * Turns the preview into compact causal sentences. The dark resolvers come
 * first, grouped by card and ordered by execution step: a dark memory banishes
 * one random bright memory; an enemy pushes one random ally back into the
 * visions. Both are probabilistic, hence "may". The Night Terrors follow, then
 * the location's own after-dark effect.
 */
function intentRows(preview: EndTurnPreview, snapshot: DreamSnapshot): IntentRow[] {
  interface Group {
    shove: Set<string>;
    corrupt: Set<string>;
  }
  const steps = executionSteps(preview);
  const groups = new Map<string, Group>();
  for (const arc of preview.threatArcs) {
    let group = groups.get(arc.fromUid);
    if (!group) {
      group = { shove: new Set(), corrupt: new Set() };
      groups.set(arc.fromUid, group);
    }
    if (arc.kind === "shove-risk") group.shove.add(arc.toUid);
    else group.corrupt.add(arc.toUid);
  }
  const orderedUids = [
    ...preview.executionOrder.map((entry) => entry.uid).filter((uid) => groups.has(uid)),
    ...[...groups.keys()].filter((uid) => !steps.has(uid)),
  ];
  const rows: IntentRow[] = [];
  for (const uid of orderedUids) {
    const group = groups.get(uid);
    if (!group) continue;
    const name = snapshot.cards[uid]?.name ?? uid;
    const step = steps.get(uid) ?? null;
    if (group.shove.size > 0) {
      const count = group.shove.size;
      rows.push({
        uid,
        step,
        kind: "shove-risk",
        text: `${name} → ${count} ${count === 1 ? "ally" : "allies"} may be pushed back`,
      });
    }
    if (group.corrupt.size > 0) {
      const count = group.corrupt.size;
      rows.push({
        uid,
        step,
        kind: "corrupt-risk",
        text: `${name} → ${count} bright ${count === 1 ? "memory" : "memories"} may be banished`,
      });
    }
  }
  for (const threat of preview.terrorThreats) {
    rows.push({
      uid: threat.uid,
      step: steps.get(threat.uid) ?? null,
      kind: threat.kind,
      text: terrorRowText(threat, snapshot),
    });
  }
  if (preview.afterDarkEffect !== null && preview.locationId !== null) {
    const name = snapshot.cards[preview.locationId]?.name ?? preview.locationId;
    rows.push({
      uid: preview.locationId,
      step: null,
      kind: "after-dark",
      text: `${name} → ${AFTER_DARK_TEXT[preview.afterDarkEffect]}`,
    });
  }
  return rows;
}

/** The fear in the scene by its own name (a Boss Fear has one), or null without one. */
function sceneFearName(preview: EndTurnPreview, snapshot: DreamSnapshot): string | null {
  if (preview.fearUid === null) return null;
  return snapshot.cards[preview.fearUid]?.name ?? FEAR_FALLBACK_NAME;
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

/** Visually-hidden live-region text: the visual overlays above are all aria-hidden. */
function previewSummaryText(preview: EndTurnPreview, snapshot: DreamSnapshot): string {
  const parts: string[] = [];
  const acting = actingOrder(preview);
  if (acting.length === 0) {
    parts.push("No dark cards will act.");
  } else {
    const order = acting
      .map((entry) => `${entry.step}. ${snapshot.cards[entry.uid]?.name ?? entry.uid}`)
      .join("; ");
    parts.push(`Dark resolution order: ${order}.`);
  }
  const arcCount = previewArcs(preview).length;
  parts.push(`${arcCount} threat ${arcCount === 1 ? "arc" : "arcs"}.`);
  const rows = intentRows(preview, snapshot);
  if (rows.length > 0) {
    const outcomes = rows
      .map((row) => (row.step === null ? row.text : `${row.step}. ${row.text}`))
      .join("; ");
    parts.push(`Possible outcomes: ${outcomes}.`);
  }
  const pillLabel = locationPillLabel(preview);
  parts.push(pillLabel ? `Location: ${pillLabel}.` : "No active location.");
  if (pillLabel && preview.locTransitionUncertain) parts.push(`${UNCERTAIN_LOCATION_NOTE}.`);
  if (preview.heldByToyStoreUid !== null) {
    const heldName =
      snapshot.cards[preview.heldByToyStoreUid]?.name ?? preview.heldByToyStoreUid;
    parts.push(
      preview.heldByToyStoreProjected
        ? `Toy Store: ${heldName} — Held by Toy Store into Round 2. ${TOY_STORE_PROJECTED_NOTE}.`
        : `Toy Store: ${heldName} — Held by Toy Store into Round 2.`,
    );
  }
  const fearName = sceneFearName(preview, snapshot);
  if (fearName !== null) parts.push(`Jolt Awake: ${fearName} is in the scene.`);
  return parts.join(" ");
}

/** The visible `role="note"` legend that names every source's possible victims. */
function buildIntentLegend(preview: EndTurnPreview, snapshot: DreamSnapshot): HTMLElement | null {
  const rows = intentRows(preview, snapshot);
  if (rows.length === 0) return null;
  const legend = document.createElement("div");
  legend.className = "tactical-intent-legend";
  legend.setAttribute("role", "note");
  legend.setAttribute("aria-label", "Possible outcomes if you end the scene");
  const lead = document.createElement("span");
  lead.className = "tactical-intent-legend__lead";
  lead.textContent = "If the scene ends";
  const list = document.createElement("ul");
  list.className = "tactical-intent-legend__rows";
  for (const row of rows) {
    const item = document.createElement("li");
    item.className = "tactical-intent-legend__row";
    item.dataset.fromUid = row.uid;
    item.dataset.arcKind = row.kind;
    if (row.step !== null) {
      const step = document.createElement("span");
      step.className = "tactical-intent-legend__step";
      step.setAttribute("aria-hidden", "true");
      step.textContent = String(row.step);
      item.appendChild(step);
    }
    const text = document.createElement("span");
    text.className = "tactical-intent-legend__text";
    text.textContent = row.text;
    item.appendChild(text);
    list.appendChild(item);
  }
  legend.append(lead, list);
  return legend;
}

/** Small SVG roundel on an arc, numbered with the source's execution step. */
function arcStepMarker(
  namespace: string,
  step: number,
  point: Point,
  fromUid: string,
): SVGGElement {
  const group = document.createElementNS(namespace, "g") as SVGGElement;
  group.setAttribute("class", "threat-arc-step");
  group.setAttribute("data-from-uid", fromUid);
  group.setAttribute("data-step", String(step));
  const circle = document.createElementNS(namespace, "circle");
  circle.setAttribute("cx", point.x.toFixed(1));
  circle.setAttribute("cy", point.y.toFixed(1));
  circle.setAttribute("r", "8");
  const label = document.createElementNS(namespace, "text");
  label.setAttribute("x", point.x.toFixed(1));
  label.setAttribute("y", point.y.toFixed(1));
  label.setAttribute("text-anchor", "middle");
  label.setAttribute("dominant-baseline", "central");
  label.textContent = String(step);
  group.append(circle, label);
  return group;
}

function addDescribedBy(target: HTMLElement, id: string): void {
  const tokens = (target.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
  if (tokens.includes(id)) return;
  tokens.push(id);
  target.setAttribute("aria-describedby", tokens.join(" "));
}

function removeDescribedBy(target: HTMLElement, id: string): void {
  const current = target.getAttribute("aria-describedby");
  if (current === null) return;
  const tokens = current.split(/\s+/).filter((token) => token && token !== id);
  if (tokens.length > 0) target.setAttribute("aria-describedby", tokens.join(" "));
  else target.removeAttribute("aria-describedby");
}

function buildFearBanner(fearName: string): HTMLElement {
  const banner = document.createElement("p");
  banner.id = FEAR_BANNER_ID;
  banner.className = "tactical-fear-banner";
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");
  banner.setAttribute("aria-atomic", "true");
  const mark = document.createElement("span");
  mark.className = "tactical-fear-banner__mark";
  mark.setAttribute("aria-hidden", "true");
  mark.textContent = "!";
  const body = document.createElement("span");
  body.className = "tactical-fear-banner__body";
  const lead = document.createElement("strong");
  lead.textContent = fearName;
  body.append(lead, document.createTextNode(` is in the scene — ending the scene wakes you now. `));
  const hint = document.createElement("span");
  hint.className = "tactical-fear-banner__hint";
  hint.textContent = FEAR_HINT_TEXT;
  body.appendChild(hint);
  banner.append(mark, body);
  return banner;
}

export function createTacticalPreviewLayer(): SpecLayer {
  let ctx: SpecLayerContext | null = null;
  let button: HTMLButtonElement | null = null;
  let previewButton: HTMLButtonElement | null = null;
  let previewButtonOwned = false;
  let observer: MutationObserver | null = null;
  let ctlObserver: MutationObserver | null = null;
  let observedCtl: HTMLElement | null = null;
  let observingChrome = false;
  let pinned = false;
  let previewing = false;
  let longPressTimer: number | null = null;
  let warningActive = false;
  let warnedFearName = FEAR_FALLBACK_NAME;
  let lastHeartbeatAt = Number.NEGATIVE_INFINITY;
  let badges: HTMLElement[] = [];
  let pills: HTMLElement[] = [];
  let pinBadges: HTMLElement[] = [];
  let pinnedCards: HTMLElement[] = [];
  let legends: HTMLElement[] = [];
  let svg: SVGSVGElement | null = null;
  let eyelid: HTMLElement | null = null;
  let srSummary: HTMLElement | null = null;
  let fearBanner: HTMLElement | null = null;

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
    for (const legend of legends) legend.remove();
    legends = [];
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

  // ── Preview toggle (#bPreview) ──────────────────────────────────────────────

  /**
   * Keep the layer-owned toggle beside #bEnd. If #ctl or #bEnd was rebuilt the
   * stale button is dropped and a fresh one is mounted. It can be created
   * before #bEnd exists and is moved next to it once #bEnd appears.
   */
  function syncPreviewButton(): HTMLButtonElement | null {
    const ctl = document.getElementById("ctl");
    if (!ctl) {
      if (previewButton) {
        previewButton.removeEventListener("click", onPreviewToggle);
        if (previewButtonOwned) previewButton.remove();
        previewButton = null;
        previewButtonOwned = false;
      }
      return null;
    }
    let current = previewButton;
    if (current && !current.isConnected) {
      current.removeEventListener("click", onPreviewToggle);
      if (previewButtonOwned) current.remove();
      current = null;
      previewButton = null;
      previewButtonOwned = false;
    }
    if (!current) {
      const existing = ctl.querySelector<HTMLButtonElement>(`#${PREVIEW_BUTTON_ID}`);
      if (existing) {
        current = existing;
        previewButtonOwned = false;
      } else {
        current = document.createElement("button");
        current.type = "button";
        current.id = PREVIEW_BUTTON_ID;
        current.className = "preview-toggle";
        previewButtonOwned = true;
      }
      previewButton = current;
      current.addEventListener("click", onPreviewToggle);
    }
    // Prefer #bEnd → #bPreview → rest of the bar, without fighting a pre-existing
    // toggle that the page already positioned itself.
    if (button && button.parentElement === ctl && current.parentElement === ctl) {
      if (current.previousElementSibling !== button) {
        button.insertAdjacentElement("afterend", current);
      }
    } else if (current.parentElement !== ctl) {
      ctl.appendChild(current);
    }
    const label = pinned ? HIDE_PREVIEW_LABEL : PREVIEW_LABEL;
    if (current.textContent !== label) {
      // Phones show only the first word; the full label stays the accessible name.
      const [verb, ...rest] = label.split(" ");
      const tail = document.createElement("span");
      tail.className = "preview-toggle__tail";
      tail.textContent = ` ${rest.join(" ")}`;
      current.replaceChildren(verb!, tail);
    }
    const pressed = String(pinned);
    if (current.getAttribute("aria-pressed") !== pressed) {
      current.setAttribute("aria-pressed", pressed);
    }
    const disabled = button?.disabled ?? false;
    if (current.disabled !== disabled) current.disabled = disabled;
    return current;
  }

  /** Resolve #bEnd and keep the preview toggle in step with it. */
  function ensureChrome(): HTMLButtonElement | null {
    if (observingChrome) syncCtlObserver();
    const target = ensureButton();
    syncPreviewButton();
    return target;
  }

  function hidePreview(): void {
    cancelLongPress();
    previewing = false;
    pinned = false;
    clearPreviewDom();
    syncPreviewButton();
  }

  function onPreviewToggle(event: Event): void {
    event.preventDefault();
    if (pinned) {
      hidePreview();
      return;
    }
    pinned = true;
    showPreview();
    if (!previewing && pinned) {
      pinned = false;
      syncPreviewButton();
    }
  }

  // ── Persistent fear warning ─────────────────────────────────────────────────

  function ensureFearBanner(): HTMLElement | null {
    if (!ctx) return null;
    let banner = fearBanner;
    if (banner && !banner.isConnected) {
      // A rebuilt #ctl/#wrap detached the live region; the next mount is a new
      // state change and should be announced afresh rather than duplicated.
      banner.remove();
      banner = null;
      fearBanner = null;
    }
    if (!banner) {
      const existing = document.getElementById(FEAR_BANNER_ID);
      banner = existing ?? buildFearBanner(warnedFearName);
      fearBanner = banner;
    }
    const ctl = document.getElementById("ctl");
    if (ctl) {
      if (banner.parentElement !== ctl || ctl.firstElementChild !== banner) {
        ctl.insertBefore(banner, ctl.firstChild);
      }
    } else if (!banner.isConnected) {
      const root = ctx.root?.isConnected ? ctx.root : document.body;
      root.appendChild(banner);
    }
    return banner;
  }

  function removeFearBanner(): void {
    if (fearBanner) {
      fearBanner.remove();
      fearBanner = null;
    }
    document.querySelectorAll(`#${FEAR_BANNER_ID}`).forEach((node) => node.remove());
  }

  function restoreEndButton(target: HTMLButtonElement | null): void {
    if (target) {
      removeDescribedBy(target, FEAR_BANNER_ID);
      if (
        warningActive ||
        target.classList.contains("btn-fear-warning") ||
        readEndLabel(target) === FEAR_LABEL
      ) {
        writeEndLabel(target, END_LABEL);
        target.classList.remove("btn-fear-warning");
      }
    }
    warningActive = false;
  }

  function applyFearWarning(fearName: string | null): void {
    const target = ensureChrome();
    if (!target) {
      restoreEndButton(button);
      removeFearBanner();
      return;
    }
    if (fearName !== null) {
      warnedFearName = fearName;
      if (readEndLabel(target) !== FEAR_LABEL) writeEndLabel(target, FEAR_LABEL);
      target.classList.add("btn-fear-warning");
      warningActive = true;
      // The banner is the single persistent live announcement for the fear
      // state; repeated previews reuse it and never rebuild/re-announce it.
      const banner = ensureFearBanner();
      if (banner) addDescribedBy(target, FEAR_BANNER_ID);
    } else {
      restoreEndButton(target);
      removeFearBanner();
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
    const steps = executionSteps(preview);

    // 1. Execution-order badges on every dark card and Night Terror that will act.
    for (const entry of actingOrder(preview)) {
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

    // 2. SVG threat layer: one quadratic arc for every possible victim pair,
    //    with a numbered roundel matching the source's execution step.
    const arcs = previewArcs(preview);
    if (arcs.length > 0) {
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
        const labelsPerSource = new Map<string, number>();
        for (const arc of arcs) {
          const fromElement = findCard(arc.fromUid);
          const toElement = findCard(arc.toUid);
          if (!fromElement || !toElement) continue;
          const fromBox = boxOf(fromElement, originX, originY);
          const toBox = boxOf(toElement, originX, originY);
          if (!fromBox || !toBox) continue;
          const geometry = arcGeometry(fromBox, toBox);
          const kind = arc.kind === "shove-risk" || arc.kind === "undertow-push" ? "shove" : "corrupt";
          const step = steps.get(arc.fromUid);
          const fromName = snapshot.cards[arc.fromUid]?.name ?? arc.fromUid;
          const toName = snapshot.cards[arc.toUid]?.name ?? arc.toUid;
          const path = document.createElementNS(namespace, "path") as SVGPathElement;
          path.setAttribute(
            "class",
            `threat-arc threat-arc--${kind}${arc.probabilistic ? " threat-arc--probabilistic" : ""}`,
          );
          path.setAttribute("d", quadraticArc(geometry));
          path.setAttribute("fill", "none");
          path.setAttribute("stroke", "rgba(244, 63, 94, 0.65)");
          path.setAttribute("stroke-width", "2");
          path.setAttribute("stroke-linecap", "round");
          if (arc.probabilistic) path.setAttribute("stroke-dasharray", "5 5");
          path.setAttribute("data-from-uid", arc.fromUid);
          path.setAttribute("data-to-uid", arc.toUid);
          path.setAttribute("data-arc-kind", arc.kind);
          if (step !== undefined) path.setAttribute("data-from-step", String(step));
          // The overlay itself is aria-hidden; this title only enriches the SVG
          // (and any exported markup) without adding a second announcement.
          const arcTitle = document.createElementNS(namespace, "title");
          arcTitle.textContent = `${fromName} → ${toName}: ${arc.outcome}`;
          path.appendChild(arcTitle);
          overlay.appendChild(path);
          if (step !== undefined) {
            const ordinal = labelsPerSource.get(arc.fromUid) ?? 0;
            labelsPerSource.set(arc.fromUid, ordinal + 1);
            // Fan repeated labels from the same source along its arcs so they
            // do not stack on the same point of the curve.
            const t = Math.min(0.64, 0.24 + ordinal * 0.13);
            overlay.appendChild(arcStepMarker(namespace, step, pointOnArc(geometry, t), arc.fromUid));
          }
        }
        svg = overlay;
      }
    }

    // 2b. Compact causal legend: which dark source can touch how many targets.
    const legend = buildIntentLegend(preview, snapshot);
    if (legend) {
      stage.appendChild(legend);
      legends.push(legend);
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
        if (preview.locTransitionUncertain) {
          pill.dataset.uncertain = "true";
          pill.textContent = `${pillLabel}?`;
          pill.title = `${UNCERTAIN_LOCATION_NOTE}.`;
        }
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
    const target = ensureChrome();
    if (!ctx || !target || target.disabled) {
      if (previewing || pinned) hidePreview();
      else syncPreviewButton();
      return;
    }
    const snapshot = ctx.getSnapshot();
    if (!snapshot || !document.getElementById("stage")) {
      hidePreview();
      return;
    }
    // The selector is pure; rebuilding from scratch keeps repeated show() calls
    // idempotent even if the board changed without a sync in between.
    const preview = computeEndTurnPreview(snapshot);
    clearPreviewDom();
    previewing = true;
    applyFearWarning(sceneFearName(preview, snapshot));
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
    cancelLongPress();
    if (pinned) return;
    hidePreview();
  }

  function onFocus(): void {
    showPreview();
  }

  function onBlur(): void {
    cancelLongPress();
    if (pinned) return;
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
    cancelLongPress();
    if (pinned) return;
    hidePreview();
  }

  function onClick(): void {
    // Clicking the end-turn button always dismisses any preview (pinned or not)
    // and leaves the actual turn resolution to the app's own listener.
    hidePreview();
  }

  function onKeyDown(event: Event): void {
    if ((event as KeyboardEvent).key === "Escape") hidePreview();
  }

  function onContextMenu(event: Event): void {
    if (previewing || longPressTimer !== null) event.preventDefault();
  }

  /** Escape and clicks outside the end-turn / preview pair close a pinned preview. */
  function onDocumentKeyDown(event: Event): void {
    if ((event as KeyboardEvent).key === "Escape" && previewing) hidePreview();
  }

  function onDocumentPointer(event: Event): void {
    if (!pinned || !previewing) return;
    const target = event.target;
    if (target instanceof Node) {
      if (previewButton?.contains(target) || button?.contains(target)) return;
    }
    hidePreview();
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
    if (button) {
      attach(button);
      if (warningActive) {
        // A rebuilt #bEnd has to inherit the persistent warning state.
        writeEndLabel(button, FEAR_LABEL);
        button.classList.add("btn-fear-warning");
        if (fearBanner?.isConnected) addDescribedBy(button, FEAR_BANNER_ID);
      }
    }
    return button;
  }

  /**
   * #ctl and #bEnd are outside the stage, so `Board.resetView()` does not
   * normally touch them — but if another layer or host rebuilds them, re-mount
   * the toggle and re-attach the warning rather than waiting for the next
   * pointer gesture on a dead node.
   */
  function syncCtlObserver(): void {
    if (!ctx || typeof MutationObserver === "undefined") return;
    const ctl = document.getElementById("ctl");
    if (ctl === observedCtl) return;
    if (ctlObserver) {
      ctlObserver.disconnect();
      ctlObserver = null;
    }
    observedCtl = ctl;
    if (!ctl) return;
    ctlObserver = new MutationObserver(() => {
      if (!ctx) return;
      ensureChrome();
      if (warningActive) ensureFearBanner();
    });
    ctlObserver.observe(ctl, { childList: true });
  }

  function observeChrome(): void {
    if (!ctx || typeof MutationObserver === "undefined") return;
    observingChrome = true;
    if (!observer) {
      const root = ctx.root?.isConnected ? ctx.root : document.getElementById("wrap");
      if (root) {
        observer = new MutationObserver(() => {
          if (!ctx) return;
          syncCtlObserver();
          ensureChrome();
          if (warningActive) ensureFearBanner();
        });
        observer.observe(root, { childList: true });
      }
    }
    syncCtlObserver();
  }

  function teardown(): void {
    cancelLongPress();
    previewing = false;
    pinned = false;
    clearPreviewDom();
    observingChrome = false;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (ctlObserver) {
      ctlObserver.disconnect();
      ctlObserver = null;
    }
    observedCtl = null;
    document.removeEventListener("keydown", onDocumentKeyDown, true);
    document.removeEventListener("click", onDocumentPointer, true);
    document.removeEventListener("pointerdown", onDocumentPointer, true);
    restoreEndButton(button);
    const liveEnd = document.getElementById("bEnd") as HTMLButtonElement | null;
    if (liveEnd && liveEnd !== button) restoreEndButton(liveEnd);
    removeFearBanner();
    if (button) detach(button);
    button = null;
    if (previewButton) {
      previewButton.removeEventListener("click", onPreviewToggle);
      if (previewButtonOwned) previewButton.remove();
      else {
        previewButton.textContent = PREVIEW_LABEL;
        previewButton.setAttribute("aria-pressed", "false");
      }
      previewButton = null;
      previewButtonOwned = false;
    }
    fearBanner = null;
    warningActive = false;
    ctx = null;
    lastHeartbeatAt = Number.NEGATIVE_INFINITY;
  }

  return {
    name: "tactical-preview",

    init(nextCtx: SpecLayerContext): void {
      teardown();
      ctx = nextCtx;
      ensureChrome();
      observeChrome();
      document.addEventListener("keydown", onDocumentKeyDown, true);
      document.addEventListener("click", onDocumentPointer, true);
      document.addEventListener("pointerdown", onDocumentPointer, true);
      const snapshot = ctx.getSnapshot();
      applyFearWarning(snapshot ? sceneFearName(computeEndTurnPreview(snapshot), snapshot) : null);
    },

    onReset(nextCtx: SpecLayerContext): void {
      ctx = nextCtx;
      ensureChrome();
      hidePreview();
      applyFearWarning(null);
    },

    onSync(snapshot: DreamSnapshot, nextCtx: SpecLayerContext): void {
      ctx = nextCtx;
      ensureChrome();
      // A sync means the board (selection, flow, round) changed under any open
      // preview: clear it, then re-derive the persistent fear warning.
      hidePreview();
      applyFearWarning(sceneFearName(computeEndTurnPreview(snapshot), snapshot));
    },

    onCue(_cue: DreamCue, snapshot: DreamSnapshot, nextCtx: SpecLayerContext): void {
      ctx = nextCtx;
      ensureChrome();
      // A cue means the board is animating a resolution: drop any open preview
      // and rebuild the persistent warning from the snapshot handed with the cue.
      hidePreview();
      applyFearWarning(sceneFearName(computeEndTurnPreview(snapshot), snapshot));
    },

    destroy(): void {
      teardown();
    },
  };
}

const layer = createTacticalPreviewLayer();
export default layer satisfies SpecLayer;
