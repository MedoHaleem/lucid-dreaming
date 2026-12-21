import type { ActorView, DreamSnapshot } from "../../../game/types";
import { escapeHtml } from "../../dom";
import type { SpecLayer, SpecLayerContext } from "../types";

/**
 * Phase 2.2 — diegetic location restriction visualizers.
 *
 * Runs after `Board.sync` on every render and turns the engine's location
 * restrictions into board dressing that is readable at a glance:
 *
 * - Hospital Room: the action HUD is rebuilt as AP pips. Pips 2..N are hollow
 *   pulse rings until the first ability is spent, then flatline with an ECG
 *   strike while the room refuses further non-borrowed abilities.
 * - Grave: Run and Collapse wear a stone/root overlay and a "Tomb-bound" badge.
 * - Prison: Ask for Help and every scene ally card sit behind faint iron bars
 *   (the cards stay inspectable; nothing here swallows clicks).
 * - School Playground: while the engine still owes a Challenge, it gets a
 *   pulsing chalk-gold ring + "Must Act First" tag and every other actor dims.
 *
 * The layer owns only its own classes, `data-actor-key`/`data-actor-id`
 * attributes, overlay children and the `#acts` HUD markup. It never mutates the
 * snapshot or the Dream and re-derives everything from the snapshot each sync,
 * so switching location, using an ability or resetting the dream cleans up
 * automatically. While a location's text is hushed (`locationTextBlanked`) its
 * rule is off, so nothing is drawn for it.
 */

const HOSPITAL_TITLE = "Hospital Room: Max 1 ability this turn";
const GRAVE_BADGE = "Tomb-bound";
const PLAYGROUND_TAG = "Must Act First";
/** The School's `whyNot` on every actor it holds back until Challenge is used. */
const PLAYGROUND_BLOCK = "Challenge first";

const GRAVE_KEYS: ReadonlySet<string> = new Set(["run", "collapse"]);
const RESTRICTED_LOCATIONS: ReadonlySet<string> = new Set([
  "hospital",
  "grave",
  "prison",
  "school",
]);

/** Every class this layer may put on a card. */
const STATE_CLASSES = [
  "actor-locked--grave",
  "actor-locked--prison",
  "actor-spotlight--playground",
  "actor-dim--playground",
] as const;

/** Every child this layer ever appends to a card. */
const DECORATION_SELECTOR =
  ".actor-lock-overlay, .actor-lock-badge, .actor-spotlight-ring, .actor-spotlight-tag";

/**
 * Root tendrils and stone cracks for the Grave lock. Inline SVG (not a data
 * URI) so the single-file release never carries an http(s) namespace string.
 */
const GRAVE_ROOTS_SVG = [
  '<svg class="actor-lock-roots" viewBox="0 0 120 160" preserveAspectRatio="none" aria-hidden="true" focusable="false">',
  '<path d="M4 158 C16 138 22 128 38 120 C52 113 56 100 50 86 C47 78 48 72 54 66" />',
  '<path d="M116 158 C104 142 94 134 78 130 C64 126 60 114 66 102 C69 95 68 88 62 82" />',
  '<path d="M3 12 C16 20 28 22 38 18 C48 14 58 18 64 28" />',
  '<path d="M117 8 C106 16 96 20 84 16 C72 12 62 16 56 24" />',
  '<path d="M26 158 C32 148 40 143 52 142" />',
  '<path d="M94 158 C88 146 80 142 70 140" />',
  '<path class="actor-lock-crack" d="M32 62 l7 6 -4 8 6 5 -2 8" />',
  '<path class="actor-lock-crack" d="M88 96 l-7 5 4 7 -6 6 2 7" />',
  '<path class="actor-lock-crack" d="M58 36 l5 6 -4 6 5 5" />',
  "</svg>",
].join("");

interface MappedActors {
  /** Every snapshot actor (abilities + recruited allies) keyed by actor id. */
  actors: Map<string, HTMLElement>;
  /** Ally cards still in the scene (not recruited, so absent from actors). */
  sceneAllies: Map<string, HTMLElement>;
}

interface LayerRuntime {
  ctx: SpecLayerContext | null;
  lastSnapshot: DreamSnapshot | null;
  /** Whether the last rendered HUD was the Hospital-specific AP-pip HUD. */
  hospitalHud: boolean;
}

const runtime: LayerRuntime = { ctx: null, lastSnapshot: null, hospitalHud: false };
const mappedCards = new Set<HTMLElement>();
const decoratedCards = new Set<HTMLElement>();

function stageElement(ctx: SpecLayerContext | null): HTMLElement | null {
  return document.getElementById("stage") ?? ctx?.root ?? null;
}

function cardElement(ctx: SpecLayerContext, cardId: string): HTMLElement | null {
  const fromBoard = ctx.board.elementFor(cardId);
  if (fromBoard) return fromBoard;
  const stage = stageElement(ctx);
  if (!stage) return null;
  for (const candidate of stage.querySelectorAll<HTMLElement>(".card[data-card-id]")) {
    if (candidate.dataset.cardId === cardId) return candidate;
  }
  return null;
}

/** Remove every trace of the previous sync before recomputing from scratch. */
function stripDecorations(ctx: SpecLayerContext | null, fullSweep = false): void {
  for (const card of decoratedCards) {
    card.classList.remove(...STATE_CLASSES);
    for (const decoration of card.querySelectorAll(DECORATION_SELECTOR)) decoration.remove();
  }
  decoratedCards.clear();

  for (const card of mappedCards) {
    card.removeAttribute("data-actor-key");
    card.removeAttribute("data-actor-id");
  }
  mappedCards.clear();

  if (!fullSweep) return;
  const stage = stageElement(ctx);
  if (!stage) return;
  for (const card of stage.querySelectorAll<HTMLElement>(
    ".card.actor-locked--grave, .card.actor-locked--prison, .card.actor-spotlight--playground, .card.actor-dim--playground",
  )) {
    card.classList.remove(...STATE_CLASSES);
    for (const decoration of card.querySelectorAll(DECORATION_SELECTOR)) decoration.remove();
  }
  for (const decoration of stage.querySelectorAll(DECORATION_SELECTOR)) decoration.remove();
}

function actorKeyFor(snapshot: DreamSnapshot, actor: ActorView): string | null {
  if (actor.kind === "ability") return actor.key ?? null;
  if (!actor.cardId) return null;
  return snapshot.cards[actor.cardId]?.contentId ?? actor.cardId;
}

/**
 * Map the snapshot's actors (and scene allies, which are not actors yet) onto
 * the repo's existing card elements. Board's `data-actor="ability"|"ally"`
 * semantics are left untouched; we add `data-actor-key` / `data-actor-id`.
 */
function mapActors(snapshot: DreamSnapshot, ctx: SpecLayerContext): MappedActors {
  const mapped: MappedActors = { actors: new Map(), sceneAllies: new Map() };

  for (const actor of snapshot.actors) {
    const element = cardElement(ctx, actor.id);
    if (!element) continue;
    element.dataset.actorId = actor.id;
    const key = actorKeyFor(snapshot, actor);
    if (key) element.dataset.actorKey = key;
    mappedCards.add(element);
    mapped.actors.set(actor.id, element);
  }

  for (const cardId of snapshot.zones.scene) {
    const card = snapshot.cards[cardId];
    if (!card || card.kind !== "ally") continue;
    if (mapped.actors.has(cardId)) continue;
    const element = cardElement(ctx, cardId);
    if (!element) continue;
    element.dataset.actorId = cardId;
    if (card.contentId) element.dataset.actorKey = card.contentId;
    mappedCards.add(element);
    mapped.sceneAllies.set(cardId, element);
  }

  return mapped;
}

function appendOverlay(element: HTMLElement, modifier: "grave" | "prison"): void {
  const overlay = document.createElement("span");
  overlay.className = `actor-lock-overlay actor-lock-overlay--${modifier}`;
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.pointerEvents = "none";
  if (modifier === "grave") overlay.innerHTML = GRAVE_ROOTS_SVG;
  element.appendChild(overlay);
}

function appendBadge(element: HTMLElement, label: string): void {
  const badge = document.createElement("span");
  badge.className = "actor-lock-badge";
  badge.setAttribute("aria-hidden", "true");
  badge.style.pointerEvents = "none";
  badge.textContent = label;
  element.appendChild(badge);
}

function decorateGrave(snapshot: DreamSnapshot, mapped: MappedActors): void {
  for (const actor of snapshot.actors) {
    if (actor.kind !== "ability" || !actor.key || !GRAVE_KEYS.has(actor.key)) continue;
    const element = mapped.actors.get(actor.id);
    if (!element) continue;
    decoratedCards.add(element);
    element.classList.add("actor-locked--grave");
    appendOverlay(element, "grave");
    appendBadge(element, GRAVE_BADGE);
  }
}

function decoratePrison(snapshot: DreamSnapshot, mapped: MappedActors): void {
  const locked = new Set<HTMLElement>();
  for (const actor of snapshot.actors) {
    if (actor.kind !== "ability" || actor.key !== "help") continue;
    const element = mapped.actors.get(actor.id);
    if (element) locked.add(element);
  }
  for (const element of mapped.sceneAllies.values()) locked.add(element);
  for (const element of locked) {
    decoratedCards.add(element);
    element.classList.add("actor-locked--prison");
    appendOverlay(element, "prison");
  }
}

/** The School Playground rule as the engine applies it: Challenge is ready and still owed. */
function playgroundChallengeReady(snapshot: DreamSnapshot): boolean {
  if (!snapshot.actors.some((actor) => actor.whyNot === PLAYGROUND_BLOCK)) return false;
  const challenge = snapshot.actors.find(
    (actor) => actor.kind === "ability" && actor.key === "challenge",
  );
  return Boolean(challenge && challenge.rest === 0 && challenge.playable);
}

function decoratePlayground(snapshot: DreamSnapshot, mapped: MappedActors): void {
  if (!playgroundChallengeReady(snapshot)) return;
  const challenge = snapshot.actors.find(
    (actor) => actor.kind === "ability" && actor.key === "challenge",
  );
  if (!challenge) return;
  const spotlight = mapped.actors.get(challenge.id);
  if (!spotlight) return;

  decoratedCards.add(spotlight);
  spotlight.classList.add("actor-spotlight--playground");
  const ring = document.createElement("span");
  ring.className = "actor-spotlight-ring";
  ring.setAttribute("aria-hidden", "true");
  ring.style.pointerEvents = "none";
  spotlight.appendChild(ring);
  const tag = document.createElement("span");
  tag.className = "actor-spotlight-tag";
  tag.setAttribute("aria-hidden", "true");
  tag.style.pointerEvents = "none";
  tag.textContent = PLAYGROUND_TAG;
  spotlight.appendChild(tag);

  for (const [actorId, element] of mapped.actors) {
    if (actorId === challenge.id) continue;
    decoratedCards.add(element);
    element.classList.add("actor-dim--playground");
  }
}

interface PipOptions {
  index: number;
  filled: boolean;
  hospital: boolean;
  uses: number;
}

function pipMarkup({ index, filled, hospital, uses }: PipOptions): string {
  const classes = ["ap-pip", filled ? "ap-pip--filled" : "ap-pip--spent"];
  let titleAttr = "";
  if (hospital && index >= 1) {
    classes.push("ap-pip--hospital-locked");
    classes.push(uses === 0 ? "ap-pip--hollow" : "ap-pip--flatlined");
    titleAttr = ` title="${HOSPITAL_TITLE}"`;
  }
  return `<span class="${classes.join(" ")}"${titleAttr} aria-hidden="true"></span>`;
}

/**
 * Hospital Room only: rebuild the action counter as a small pip HUD. Every
 * other location leaves Board's own `#acts` markup untouched (including its
 * literal "Actions left" text, count and `●○` pips); we only clear any stale
 * Hospital metadata from a previous sync.
 */
function renderActionsHud(snapshot: DreamSnapshot, location: string | null): void {
  const acts = document.getElementById("acts");
  if (!acts) return;

  if (location !== "hospital") {
    delete acts.dataset.apHud;
    if (location && RESTRICTED_LOCATIONS.has(location)) acts.dataset.restriction = location;
    else delete acts.dataset.restriction;
    acts.removeAttribute("title");
    runtime.hospitalHud = false;
    return;
  }

  const max = Math.max(0, Math.floor(snapshot.actions.max));
  const left = Math.max(0, Math.min(max, Math.floor(snapshot.actions.left)));
  const uses = snapshot.actions.uses;

  const pips: string[] = [];
  for (let index = 0; index < max; index += 1) {
    pips.push(pipMarkup({ index, filled: index < left, hospital: true, uses }));
  }

  const pipsLabel = `Actions left: ${left} of ${max}. ${HOSPITAL_TITLE}.`;
  const pipsClasses = ["ap-pips", "ap-pips--hospital"];
  if (uses >= 1) pipsClasses.push("ap-pips--flatlined");
  const titleAttr = ` title="${HOSPITAL_TITLE}"`;
  const hint = '<span class="ap-hint" aria-hidden="true">Max 1</span>';

  acts.innerHTML =
    `Actions left <b>${left}</b>` +
    `<span class="${pipsClasses.join(" ")}" role="img" aria-label="${escapeHtml(pipsLabel)}"${titleAttr}>` +
    `${pips.join("")}</span>` +
    hint;

  acts.dataset.apHud = "hospital";
  acts.dataset.restriction = "hospital";
  // The reason rides on the HUD as well as the pip strip so hovering either
  // surface (and any assistive query of #acts) finds "Hospital Room: Max 1
  // ability this turn".
  acts.title = HOSPITAL_TITLE;
  runtime.hospitalHud = true;
}

/** Remove our HUD metadata without touching Board's rendered content. */
function clearHudMetadata(): void {
  const acts = document.getElementById("acts");
  if (!acts) return;
  delete acts.dataset.apHud;
  delete acts.dataset.restriction;
  acts.removeAttribute("title");
}

/** Put Board's plain action counter back after the Hospital pip HUD is removed. */
function restoreBoardActionsHud(snapshot: DreamSnapshot | null): void {
  const acts = document.getElementById("acts");
  if (!acts) return;
  clearHudMetadata();
  if (!snapshot) {
    acts.innerHTML = "";
    return;
  }
  const { max, left } = snapshot.actions;
  const available = Math.max(0, Math.floor(left));
  acts.innerHTML =
    `Actions left <b>${available}</b>${"●".repeat(available)}` +
    `<span class="e">${"○".repeat(Math.max(0, Math.floor(max) - available))}</span>`;
}

function applyRestrictions(snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
  runtime.ctx = ctx;
  runtime.lastSnapshot = snapshot;

  // Always tear the previous frame down first: this is what makes switching
  // locations, spending an action and repeated syncs idempotent.
  stripDecorations(ctx);
  const mapped = mapActors(snapshot, ctx);

  const active = snapshot.zones.activeLocation
    ? snapshot.cards[snapshot.zones.activeLocation]
    : undefined;
  const location = snapshot.locationTextBlanked ? null : active?.contentId ?? null;

  if (location === "grave") decorateGrave(snapshot, mapped);
  else if (location === "prison") decoratePrison(snapshot, mapped);
  else if (location === "school") decoratePlayground(snapshot, mapped);

  renderActionsHud(snapshot, location);
}

const layer: SpecLayer = {
  name: "restrictions",

  init(ctx) {
    runtime.ctx = ctx;
    runtime.lastSnapshot = ctx.getSnapshot();
    runtime.hospitalHud = false;
    stripDecorations(ctx, true);
  },

  onReset(ctx) {
    runtime.ctx = ctx;
    stripDecorations(ctx);
    // Non-hospital states leave #acts alone: Board's own markup is still there.
    // If we owned the Hospital pip HUD, restore the plain Board counter.
    if (runtime.hospitalHud) restoreBoardActionsHud(runtime.lastSnapshot);
    else clearHudMetadata();
    runtime.lastSnapshot = null;
    runtime.hospitalHud = false;
  },

  onSync(snapshot, ctx) {
    applyRestrictions(snapshot, ctx);
  },

  destroy() {
    stripDecorations(runtime.ctx, true);
    if (runtime.hospitalHud) restoreBoardActionsHud(runtime.lastSnapshot);
    else clearHudMetadata();
    runtime.ctx = null;
    runtime.lastSnapshot = null;
    runtime.hospitalHud = false;
  },
};

export default layer satisfies SpecLayer;
