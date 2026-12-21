/**
 * One-screen phone board geometry.
 *
 * Every part of a turn (piles, location, scene, abilities, allies and the turn
 * bar) has to be visible at once inside the browser's smallest visible height,
 * so nothing here scrolls. The scene is the only elastic row: everything else
 * has a floor and a ceiling, and the scene takes what is left.
 *
 * Pure arithmetic: no DOM reads, so it can be checked at many phone sizes.
 */

export interface PhoneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PhoneSceneGrid {
  cols: number;
  rows: number;
  cardW: number;
  cardH: number;
}

export interface PhoneGeometry {
  W: number;
  H: number;
  pad: number;
  gap: number;
  /** Slim tiles, left to right. */
  piles: {
    visions: PhoneRect;
    locations: PhoneRect;
    lockedRoom: PhoneRect;
    banished: PhoneRect;
    memory: PhoneRect;
  };
  location: PhoneRect;
  scene: PhoneRect;
  sceneGrid: PhoneSceneGrid;
  /** Six abilities then up to two allies. */
  actors: { x: number; y: number; w: number; h: number; cols: number; gap: number };
  /** The turn bar overlays the bottom of the stage; `#acts` sits at its left. */
  bar: PhoneRect;
}

export interface PhoneGeometryInput {
  /** Width available to the stage. */
  width: number;
  /** Height the stage may use without the page scrolling. */
  height: number;
  sceneCount: number;
  /** Reserve a line above the turn bar for the "ending wakes you" warning. */
  fearWarning?: boolean;
}

export const PHONE_MIN_STAGE_HEIGHT = 412;
export const PHONE_BAR_HEIGHT = 54;
export const PHONE_FEAR_HEIGHT = 40;
export const PHONE_ACTOR_COLS = 4;

const GAP = 6;
const PILE_GAP = 5;
const TOP = 4;
const MAX_CARD_W = 170;
/** A lone row may be tall enough to print the rules text on the card. */
const SINGLE_ROW_RATIO = 1.7;
const MULTI_ROW_RATIO = 1.5;

const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));

/** Pick the column count that gives the largest readable cards for `count`. */
export function phoneSceneGrid(count: number, width: number, height: number): PhoneSceneGrid {
  const n = Math.max(1, count);
  let best: PhoneSceneGrid | null = null;
  let bestScore = -1;
  for (let cols = 3; cols <= 6; cols += 1) {
    const rows = Math.ceil(n / cols);
    const slotW = Math.min(MAX_CARD_W, Math.floor((width - GAP * (cols - 1)) / cols));
    const slotH = Math.floor((height - GAP * (rows - 1)) / rows);
    const cardH = Math.min(slotH, Math.round(slotW * (rows === 1 ? SINGLE_ROW_RATIO : MULTI_ROW_RATIO)));
    // Never let a squat slot produce a card much wider than it is tall.
    const cardW = Math.min(slotW, Math.round(cardH / 0.88));
    const score = Math.min(cardW, cardH / 1.15);
    if (score > bestScore + 0.5) {
      bestScore = score;
      best = { cols, rows, cardW, cardH };
    }
  }
  return best!;
}

export function phoneGeometry(input: PhoneGeometryInput): PhoneGeometry {
  const W = Math.max(280, Math.round(input.width));
  const H = Math.max(PHONE_MIN_STAGE_HEIGHT, Math.floor(input.height));
  const pad = 6;
  const laneW = W - pad * 2;
  const fearH = input.fearWarning ? PHONE_FEAR_HEIGHT : 0;

  let pileH = Math.round(clamp(H * 0.08, 38, 52));
  let locH = Math.round(clamp(H * 0.108, 46, 74));
  let tileH = Math.round(clamp(H * 0.088, 44, 60));
  const sceneHeight = (): number =>
    H - (TOP + pileH + GAP + locH + GAP + GAP + tileH * 2 + GAP + GAP + fearH + PHONE_BAR_HEIGHT);

  // Tall phones: once two full rows of scene cards fit, share the rest out so
  // the location rule and the ability tiles grow instead of leaving a gap.
  const fullCardW = Math.min(MAX_CARD_W, Math.floor((laneW - GAP * 2) / 3));
  const spare = sceneHeight() - (2 * Math.round(fullCardW * MULTI_ROW_RATIO) + GAP);
  if (spare > 0) {
    locH += Math.round(Math.min(34, spare * 0.35));
    tileH += Math.round(Math.min(18, spare * 0.2));
    pileH += Math.round(Math.min(12, spare * 0.15));
  }

  const pileW = Math.floor((laneW - PILE_GAP * 4) / 5);
  const pileAt = (index: number): PhoneRect => ({
    x: pad + index * (pileW + PILE_GAP),
    y: TOP,
    w: pileW,
    h: pileH,
  });

  const location: PhoneRect = { x: pad, y: TOP + pileH + GAP, w: laneW, h: locH };
  const scene: PhoneRect = {
    x: pad,
    y: location.y + location.h + GAP,
    w: laneW,
    h: sceneHeight(),
  };
  const tileW = Math.floor((laneW - GAP * (PHONE_ACTOR_COLS - 1)) / PHONE_ACTOR_COLS);

  return {
    W,
    H,
    pad,
    gap: GAP,
    piles: {
      visions: pileAt(0),
      locations: pileAt(1),
      lockedRoom: pileAt(2),
      banished: pileAt(3),
      memory: pileAt(4),
    },
    location,
    scene,
    sceneGrid: phoneSceneGrid(input.sceneCount, scene.w, scene.h),
    actors: {
      x: pad,
      y: scene.y + scene.h + GAP,
      w: tileW,
      h: tileH,
      cols: PHONE_ACTOR_COLS,
      gap: GAP,
    },
    bar: { x: 0, y: H - PHONE_BAR_HEIGHT, w: W, h: PHONE_BAR_HEIGHT },
  };
}

/** Where scene card `index` of `count` sits: rows are centred in the lane. */
export function phoneSceneSlot(
  geometry: Pick<PhoneGeometry, "scene" | "sceneGrid" | "gap">,
  index: number,
  count: number,
): PhoneRect {
  const { scene, sceneGrid, gap } = geometry;
  const { cols, rows, cardW, cardH } = sceneGrid;
  const col = index % cols;
  const row = Math.floor(index / cols);
  const inRow = Math.min(cols, Math.max(1, count - row * cols));
  const rowW = inRow * cardW + (inRow - 1) * gap;
  const blockH = rows * cardH + (rows - 1) * gap;
  return {
    x: Math.round(scene.x + (scene.w - rowW) / 2 + col * (cardW + gap)),
    y: Math.round(scene.y + (scene.h - blockH) / 2 + row * (cardH + gap)),
    w: cardW,
    h: cardH,
  };
}

let probe: HTMLElement | null = null;

/**
 * The browser's *smallest* visible height (`100svh`: address and tool bars
 * shown). A board sized to it never needs the page to scroll, and it does not
 * jump while the bars slide away. Falls back to `innerHeight` without layout.
 */
export function smallViewportHeight(doc: Document = document): number {
  if (!probe || probe.ownerDocument !== doc || !probe.isConnected) {
    probe = doc.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText =
      "position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none;";
    doc.body.appendChild(probe);
  }
  const measured = probe.offsetHeight;
  return measured > 0 ? measured : (doc.defaultView?.innerHeight ?? 640);
}
