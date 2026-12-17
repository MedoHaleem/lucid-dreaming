import type { DreamCue, DreamSnapshot } from "../../game/types";
import type { DreamAudio } from "../audio";
import type { Board } from "../board";

/**
 * Shared context handed to presentation-only "spec layers". Layers may read
 * snapshots and DOM, play audio, and draw overlays, but must never mutate the
 * Dream or its zones. The board re-broadcasts every sync, reset and cue, so a
 * layer can stay self-contained and be discovered automatically.
 */
export interface SpecLayerContext {
  board: Board;
  audio: DreamAudio;
  getSnapshot(): DreamSnapshot | null;
  getFast(): boolean;
  /** The board wrapper (#wrap); persistent HUD elements can live here. */
  root: HTMLElement;
}

export interface SpecLayer {
  readonly name: string;
  /** Called once when the app boots. */
  init?(ctx: SpecLayerContext): void;
  /** Called after #stage has been rebuilt for a new dream. */
  onReset?(ctx: SpecLayerContext): void;
  /** Called after Board.sync has rendered the snapshot. */
  onSync?(snapshot: DreamSnapshot, ctx: SpecLayerContext): void;
  /** Called as the browser host starts playing a cue. */
  onCue?(cue: DreamCue, snapshot: DreamSnapshot, ctx: SpecLayerContext): void;
  destroy?(): void;
}
