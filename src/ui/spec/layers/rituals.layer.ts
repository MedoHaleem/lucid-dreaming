import type { DreamSnapshot } from "../../../game/types";
import type { SpecLayer, SpecLayerContext } from "../types";

/**
 * Phase 4.2 A — pre-game memory weight materiality, persisted into the run.
 *
 * The setup screen tags each ranked memory with `data-weight-tier="heavy"`
 * (assigned 8–9) or `="apex"` (assigned 10). Memory cards keep their assigned
 * rank as `origV`, so this presentation-only layer copies the same tier onto
 * every face-up board element for a bright or dark memory (scene, banished pile,
 * opened locked-room cards). A face-down card, in any pile, never
 * carries a tier: its rim would tell the player what is hidden.
 *
 * `spec-rituals.css` owns every visual; this module only keeps attributes in
 * sync and never mutates the snapshot.
 */

export type WeightTier = "heavy" | "apex";

const MEMORY_CARD_SELECTOR = '.card[data-card-id^="bmem:"], .card[data-card-id^="dmem:"]';

/** Shared by the setup screen and the board layer so both always agree. */
export function weightTierFor(weight: number | null | undefined): WeightTier | null {
  if (weight === null || weight === undefined || !Number.isFinite(weight)) return null;
  if (weight === 10) return "apex";
  if (weight === 8 || weight === 9) return "heavy";
  return null;
}

function stageRoot(ctx: SpecLayerContext): ParentNode | null {
  const inRoot = ctx.root.querySelector<HTMLElement>("#stage");
  if (inRoot) return inRoot;
  if (ctx.root.id === "stage") return ctx.root;
  return document.getElementById("stage") ?? ctx.root;
}

function applyTiers(snapshot: DreamSnapshot, root: ParentNode): void {
  const seen = new Set<HTMLElement>();
  for (const element of root.querySelectorAll<HTMLElement>(MEMORY_CARD_SELECTOR)) {
    seen.add(element);
    const cardId = element.dataset.cardId;
    const card = cardId ? snapshot.cards[cardId] : undefined;
    const faceUp = !element.classList.contains("down");
    const tier =
      faceUp && card && (card.kind === "bmem" || card.kind === "dmem") ? weightTierFor(card.origV) : null;
    if (tier) element.dataset.weightTier = tier;
    else delete element.dataset.weightTier;
  }
  // Board.resetView rebuilds the stage, but a stale attribute from any other
  // card that carried one must never survive a sync.
  for (const element of root.querySelectorAll<HTMLElement>(".card[data-weight-tier]")) {
    if (!seen.has(element)) delete element.dataset.weightTier;
  }
}

const layer = {
  name: "rituals",
  onReset(ctx: SpecLayerContext): void {
    const root = stageRoot(ctx);
    if (!root) return;
    root
      .querySelectorAll<HTMLElement>(".card[data-weight-tier]")
      .forEach((element) => delete element.dataset.weightTier);
  },
  onSync(snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
    const root = stageRoot(ctx);
    if (root) applyTiers(snapshot, root);
  },
} satisfies SpecLayer;

export default layer;
