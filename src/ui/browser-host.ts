import type { Dream } from "../game/dream";
import type {
  DreamAnswer,
  DreamChoice,
  DreamEvent,
  DreamHost,
  DreamSnapshot,
} from "../game/types";
import { activeLocationContentId, type DreamAudio } from "./audio";
import type { Board } from "./board";
import * as dialogs from "./dialogs";
import { sleep } from "./dom";
import { scaledDuration } from "./pacing";

export interface BrowserHostDeps {
  board: Board;
  getDream(): Dream | null;
  onFinished(snapshot: DreamSnapshot): void;
  audio?: DreamAudio;
  fast?: boolean;
}

interface ActiveSelection {
  ids: Set<string>;
  cancelable: boolean;
  resolve(cardId: string | null): void;
}

/**
 * Browser adapter for DreamHost: turns choice requests into stage highlights
 * and dialogs, turns presentation events into animations and overlays, and
 * returns the player's answer. No game rule lives here.
 */
export class BrowserHost implements DreamHost {
  private activeSelection: ActiveSelection | null = null;
  private readonly stage = document.getElementById("stage");

  constructor(private readonly deps: BrowserHostDeps) {
    if (!this.stage) throw new Error("Stage element is missing");
    this.stage.addEventListener("click", (event) => {
      if (!this.activeSelection?.cancelable) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(".card") || target.closest("button")) return;
      this.finishSelection(null);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.activeSelection?.cancelable) {
        this.finishSelection(null);
      }
    });
  }

  private snapshot(): DreamSnapshot {
    const dream = this.deps.getDream();
    if (!dream) throw new Error("No dream is in progress");
    return dream.snapshot;
  }

  private render(): void {
    const dream = this.deps.getDream();
    if (dream) {
      const snapshot = dream.snapshot;
      this.deps.board.sync(snapshot);
      this.deps.audio?.updateMood(snapshot.score, activeLocationContentId(snapshot));
    }
  }

  async present(event: DreamEvent): Promise<void> {
    switch (event.type) {
      case "render":
        this.render();
        break;
      case "wait":
        if (!this.deps.fast) await sleep(scaledDuration(event.ms));
        break;
      case "spot":
        this.deps.board.spotId = event.cardId;
        this.deps.board.spotTone = event.tone ?? "boon";
        this.deps.board.setCaption(event.caption);
        this.render();
        break;
      case "unspot":
        this.deps.board.spotId = null;
        this.deps.board.spotTone = "boon";
        this.deps.board.setCaption("");
        this.render();
        break;
      case "cue": {
        this.render();
        const snapshot = this.snapshot();
        this.deps.audio?.playCue(event.cue, snapshot);
        await this.deps.board.playCue(event.cue, snapshot, Boolean(this.deps.fast));
        break;
      }
      case "showCards": {
        const snapshot = this.snapshot();
        const dreamPeek = activeLocationContentId(snapshot) === "dream";
        if (dreamPeek) this.deps.audio?.setSubconsciousMode("submerged");
        try {
          await dialogs.showCards(
            snapshot,
            event.title,
            event.cardIds,
            event.buttonLabel,
            event.note,
          );
        } finally {
          if (dreamPeek) this.deps.audio?.resyncSubconscious();
        }
        this.render();
        break;
      }
      case "summary":
        // The dark turn is over: let the low-pass surface for the summary.
        this.deps.audio?.setDarkTurn(false);
        await dialogs.showSummary(event.lines);
        this.render();
        break;
      case "finished":
        // A finished dream settles fully lucid before the waking presentation.
        this.deps.audio?.resetSubconscious();
        this.deps.onFinished(this.snapshot());
        break;
    }
  }

  async choose(request: DreamChoice): Promise<DreamAnswer> {
    switch (request.kind) {
      case "pickOnBoard": {
        const cardId = await this.pickOnBoard(
          request.title,
          request.candidateIds,
          request.cancelable,
        );
        return { kind: "pickOnBoard", cardId };
      }
      case "chooseOption": {
        const optionId = await dialogs.chooseOption(request.title, request.options, {
          cancelable: request.cancelable,
          cancelLabel: request.cancelLabel,
          note: request.note,
        });
        return { kind: "chooseOption", optionId };
      }
      case "pickFromFan": {
        const cardId = await dialogs.pickFromFan(
          this.snapshot(),
          request.title,
          request.cardIds,
          request.cancelable,
        );
        return { kind: "pickFromFan", cardId };
      }
      case "orderCards": {
        const cardIds = await dialogs.orderCards(
          this.snapshot(),
          request.title,
          request.cardIds,
        );
        return { kind: "orderCards", cardIds };
      }
    }
  }

  /** Let the app route a card click to the active board choice before normal play. */
  handleCardClick(cardId: string): boolean {
    if (!this.activeSelection) return false;
    if (this.activeSelection.ids.has(cardId)) this.finishSelection(cardId);
    return true;
  }

  private pickOnBoard(
    title: string,
    candidateIds: readonly string[],
    cancelable: boolean,
  ): Promise<string | null> {
    return new Promise((resolve) => {
      const ids = new Set(candidateIds);
      this.activeSelection = { ids, cancelable, resolve };
      this.deps.board.selectionIds = ids;
      this.deps.board.selectionTitle = title;
      this.deps.board.setCaption(
        title + (cancelable ? "   (click an empty space to cancel)" : ""),
      );
      this.render();
    });
  }

  private finishSelection(cardId: string | null): void {
    const active = this.activeSelection;
    if (!active) return;
    this.activeSelection = null;
    this.deps.board.selectionIds = null;
    this.deps.board.selectionTitle = null;
    this.deps.board.setCaption("");
    this.render();
    active.resolve(cardId);
  }
}
