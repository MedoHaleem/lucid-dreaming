import type { DreamCue, DreamSnapshot } from "../../game/types";
import type { SpecLayer, SpecLayerContext } from "./types";

interface LayerModule {
  default?: SpecLayer;
  layer?: SpecLayer;
}

export interface MountedSpecLayers {
  readonly layers: readonly SpecLayer[];
  destroy(): void;
}

/**
 * Auto-discovers presentation layers in `./layers/*.layer.ts`.
 *
 * Adding a layer is therefore additive: it owns its markup, listeners and CSS
 * file without touching App, Board or another ticket's module. Each hook is
 * invoked in a try/catch so one benign overlay failure never stops the game.
 */
export function mountSpecLayers(ctx: SpecLayerContext): MountedSpecLayers {
  const modules = import.meta.glob("./layers/*.layer.ts", { eager: true }) as Record<
    string,
    LayerModule
  >;
  const layers: SpecLayer[] = [];

  const guard = (layer: SpecLayer, hook: () => void): void => {
    try {
      hook();
    } catch (error) {
      console.error(`Spec layer ${layer.name} failed`, error);
    }
  };

  for (const path of Object.keys(modules).sort()) {
    const module = modules[path];
    const layer = module?.default ?? module?.layer;
    if (!layer) continue;
    layers.push(layer);
    guard(layer, () => layer.init?.(ctx));
  }

  const offReset = ctx.board.addResetListener(() => {
    for (const layer of layers) guard(layer, () => layer.onReset?.(ctx));
  });
  const offSync = ctx.board.addSyncListener((snapshot: DreamSnapshot) => {
    for (const layer of layers) guard(layer, () => layer.onSync?.(snapshot, ctx));
  });
  const offCue = ctx.board.addCueListener((cue: DreamCue, snapshot: DreamSnapshot) => {
    for (const layer of layers) guard(layer, () => layer.onCue?.(cue, snapshot, ctx));
  });

  return {
    layers,
    destroy(): void {
      offReset();
      offSync();
      offCue();
      for (const layer of layers) guard(layer, () => layer.destroy?.());
    },
  };
}
