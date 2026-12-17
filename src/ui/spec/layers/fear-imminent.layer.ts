import { FEAR_CARD_ID } from "../../../game/types";
import type { DreamSnapshot } from "../../../game/types";
import type { SpecLayer } from "../types";

const FEAR_IMMINENT_CLASS = "visions-fear-imminent";

function syncFearImminent(snapshot: DreamSnapshot | null): void {
  const pile = document.getElementById("zVis");
  if (!pile) return;
  pile.classList.toggle(
    FEAR_IMMINENT_CLASS,
    snapshot?.visionKnowledge.topThreat === FEAR_CARD_ID,
  );
}

/**
 * Keeps the persistent crimson throb on the visions pile while the top card is
 * known to be YOUR WORST FEAR (`visionKnowledge.topThreat`). Pure presentation:
 * it reads the snapshot and toggles one class; it never mutates game state.
 */
const fearImminentLayer: SpecLayer = {
  name: "fear-imminent",
  init(ctx) {
    syncFearImminent(ctx.getSnapshot());
  },
  onReset() {
    syncFearImminent(null);
  },
  onSync(snapshot) {
    syncFearImminent(snapshot);
  },
  onCue(_cue, snapshot) {
    syncFearImminent(snapshot);
  },
  destroy() {
    syncFearImminent(null);
  },
};

export default fearImminentLayer;
