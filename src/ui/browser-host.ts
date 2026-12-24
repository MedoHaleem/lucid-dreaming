import type { Dream } from "../game/dream";
import type {
  DreamAnswer,
  DreamChoice,
  DreamEvent,
  DreamHost,
  DreamSnapshot,
} from "../game/types";
import { activeLocationContentId, type DreamAudio } from "./audio";
import { sceneActorBalance } from "./stem-mixer";
import { ambienceForPlace } from "./ambience";
import type { Board } from "./board";
import * as dialogs from "./dialogs";
import { sleep } from "./dom";
import { sceneHasTerrorOrBoss } from "./expansion-audio";
import type { LucidityDial } from "./lucidity-dial";
import { scaledDuration } from "./pacing";
import type { TutorialDirector } from "./tutorial/director";
import { isBrightRefreshPromptTitle, isUpgradePromptTitle } from "./tutorial/prompts";

/**
 * Normal-speed readable beat for tutorial summaries (all four auto-dismiss so
 * the player never needs a click). `?fast` stays immediate and 2× pacing halves
 * it via `scaledDuration`; `summaryAutoDismissMs` still overrides both.
 */
const TUTORIAL_SUMMARY_BEAT_MS = 1200;

/** Feeds the score, scene and place to the soundtrack of this run, and the place to its ambience. */
export function syncMood(audio: DreamAudio, snapshot: DreamSnapshot): void {
  const place = activeLocationContentId(snapshot);
  if (audio.currentDreamer) {
    const fearIsHere = snapshot.zones.scene.some((id) => snapshot.cards[id]?.kind === "fear");
    audio.updateDreamMood(snapshot.score, fearIsHere, place);
  } else if (snapshot.expansion) {
    audio.updateExpansionMood(snapshot.score, sceneHasTerrorOrBoss(snapshot), place);
  } else {
    audio.updateMood(snapshot.score, place, sceneActorBalance(snapshot));
  }
  audio.setAmbience(ambienceForPlace(place), 1.6);
}

export interface BrowserHostDeps {
  board: Board;
  getDream(): Dream | null;
  onFinished(snapshot: DreamSnapshot): void;
  /** A question the player opened themselves. The dream waits for its answer. */
  openQuestion?(): Promise<unknown> | null;
  audio?: DreamAudio;
  /** Expansion reference card, kept in step with every render and prompt. */
  dial?: Pick<LucidityDial, "update">;
  fast?: boolean;
  /**
   * Present only for Guided Tutorial runs. When supplied the host enforces the
   * director's strict gates, auto-answers the scripted Step 6 refresh prompt,
   * emits tutorial triggers at the right moments, and auto-dismisses summaries.
   * Omit for standard runs (behaviour is unchanged).
   */
  director?: TutorialDirector;
  /** Tutorial summary beat; defaults to 0ms in fast mode and 1200ms at 1× otherwise. */
  summaryAutoDismissMs?: number;
}

interface ActiveSelection {
  ids: Set<string>;
  cancelable: boolean;
  /** Tutorial strict picker: off-target/outside/Escape nudge and stay open. */
  strict: boolean;
  resolve(cardId: string | null): void;
}

/**
 * Browser adapter for DreamHost: turns choice requests into stage highlights
 * and dialogs, turns presentation events into animations and overlays, and
 * returns the player's answer. No game rule lives here.
 *
 * Ticket 04 adds a per-run lifecycle: a tutorial run's host is disposed when
 * the run ends or is exited (`dispose()`), after which every late event,
 * choice or card click from the abandoned engine flow is ignored. `dispose()`
 * resolves any pending picker/dialog with the cancelled answer so the old
 * `Dream` promise unwinds instead of dangling.
 */
export class BrowserHost implements DreamHost {
  private activeSelection: ActiveSelection | null = null;
  private readonly stage = document.getElementById("stage");
  private disposed = false;
  /** True while a chooseOption dialog is awaiting input (Escape nudges in strict runs). */
  private optionOpen = false;

  private readonly onStageClick = (event: Event): void => {
    if (this.disposed) return;
    const active = this.activeSelection;
    if (!active) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(".card") || target.closest("button")) return;
    if (active.strict) {
      // Strict scripted picker: clicking empty space/backdrop must not cancel
      // or resolve it. Nudge the coach and leave the picker open.
      this.deps.director?.nudge("off-script");
      return;
    }
    if (!active.cancelable) return;
    this.finishSelection(null);
  };

  private readonly onKeyDown = (event: Event): void => {
    if (this.disposed) return;
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key !== "Escape") return;
    const veil = document.getElementById("veil");
    const veilOpen = Boolean(veil && !veil.hidden);
    const active = this.activeSelection;
    if (active) {
      if (veilOpen) return;
      if (active.strict) {
        this.deps.director?.nudge("off-script");
        return;
      }
      if (active.cancelable) this.finishSelection(null);
      return;
    }
    if (this.optionOpen && this.deps.director?.shouldForceNonCancelable()) {
      // Escape is not a Back button: a strict option dialog nudges and stays open.
      this.deps.director.nudge("off-script");
    }
  };

  constructor(private readonly deps: BrowserHostDeps) {
    if (!this.stage) throw new Error("Stage element is missing");
    this.stage.addEventListener("click", this.onStageClick);
    document.addEventListener("keydown", this.onKeyDown);
  }

  /** True once the app has left this run. */
  get isDisposed(): boolean {
    return this.disposed;
  }

  /** True while an open board picker may be cancelled by clicking an empty space. */
  get canCancelSelection(): boolean {
    return this.activeSelection?.cancelable ?? false;
  }

  /** The phone turn bar's Cancel button. A required pick stays open. */
  cancelSelection(): void {
    if (this.disposed || !this.canCancelSelection) return;
    this.finishSelection(null);
  }

  /** Phones show the open question, and a way out of it, in the turn bar. */
  private syncPickBar(title: string | null, cancelable: boolean): void {
    const bar = document.getElementById("pick-bar");
    if (!bar) return;
    bar.hidden = title === null;
    const label = document.getElementById("pick-bar-title");
    if (label) label.textContent = title ?? "";
    const cancel = document.getElementById("bCancelPick");
    if (cancel) cancel.hidden = !cancelable;
  }

  /** The director this host reports to, if this is a tutorial host. */
  get director(): TutorialDirector | undefined {
    return this.deps.director;
  }

  /**
   * Abort this host's run: ignore all later engine events, resolve any pending
   * picker with `null`, dismiss any pending dialog/summary (and its timer),
   * and clear selection UI. Idempotent. The app calls this before starting a
   * new run or returning to the title screen.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stage?.removeEventListener("click", this.onStageClick);
    document.removeEventListener("keydown", this.onKeyDown);
    this.optionOpen = false;
    const active = this.activeSelection;
    this.activeSelection = null;
    this.clearSelectionUi();
    // Resolve the engine's pending pick first, then abort any dialog/summary.
    // Both continuations run as microtasks after the caller finishes exiting;
    // `disposed` makes every subsequent engine event a no-op.
    active?.resolve(null);
    dialogs.abortOpenDialog();
  }

  private snapshot(): DreamSnapshot {
    const dream = this.deps.getDream();
    if (!dream) throw new Error("No dream is in progress");
    return dream.snapshot;
  }

  private async render(): Promise<DreamSnapshot | null> {
    if (this.disposed) return null;
    const dream = this.deps.getDream();
    if (!dream) return null;
    const snapshot = dream.snapshot;
    this.deps.board.sync(snapshot);
    if (this.deps.audio) syncMood(this.deps.audio, snapshot);
    this.deps.dial?.update(snapshot);
    return snapshot;
  }

  async present(event: DreamEvent): Promise<void> {
    const question = this.deps.openQuestion?.();
    if (question) await question;
    if (this.disposed) return;
    switch (event.type) {
      case "render":
        await this.render();
        break;
      case "wait":
        if (!this.deps.fast) await sleep(scaledDuration(event.ms));
        break;
      case "spot":
        this.deps.board.spotId = event.cardId;
        this.deps.board.spotTone = event.tone ?? "boon";
        this.deps.board.setCaption(event.caption);
        await this.render();
        if (!this.disposed) this.deps.audio?.playActor(this.snapshot(), event.cardId);
        break;
      case "unspot":
        this.deps.board.spotId = null;
        this.deps.board.spotTone = "boon";
        this.deps.board.setCaption("");
        await this.render();
        break;
      case "cue": {
        const rendered = await this.render();
        if (this.disposed) return;
        const snapshot = rendered ?? this.snapshot();
        // UPGRADE_CHOSEN is emitted by the engine's `upgradeChosen` cue: after
        // the whole upgrade flow succeeded (ability / act / ally), never for
        // Back. It may advance Step 13 → 14 before home exists (allowed).
        if (event.cue.kind === "upgradeChosen") this.deps.director?.upgradeChosen();
        this.deps.audio?.playCue(event.cue, snapshot, this.deps.board.spotId);
        await this.deps.board.playCue(event.cue, snapshot, Boolean(this.deps.fast));
        break;
      }
      case "showCards": {
        const snapshot = this.snapshot();
        // Every fan/card reveal is a duck-under: the master low-pass sweeps to
        // 440 Hz while the overlay is open, then resyncs to the board context.
        this.deps.audio?.setSubconsciousMode("submerged");
        try {
          await dialogs.showCards(
            snapshot,
            event.title,
            event.cardIds,
            event.buttonLabel,
            event.note,
          );
        } finally {
          if (!this.disposed) this.deps.audio?.resyncSubconscious();
        }
        if (this.disposed) return;
        await this.render();
        break;
      }
      case "summary": {
        // The dark turn is over: let the low-pass surface for the summary.
        this.deps.audio?.setDarkTurn(false);
        this.deps.dial?.update(this.snapshot());
        // All four tutorial summaries auto-dismiss (H2): the engine awaits
        // this promise, so a click must never be required to reach the next
        // round / finished / waking screen. Standard runs keep "Go on".
        const autoDismissMs = this.deps.director
          ? (this.deps.summaryAutoDismissMs ??
            (this.deps.fast ? 0 : scaledDuration(TUTORIAL_SUMMARY_BEAT_MS)))
          : undefined;
        await dialogs.showSummary(event.lines, { autoDismissMs, entries: event.entries });
        // Exiting mid-summary resolves the dialog as aborted; stop the stale
        // flow before it re-renders into whatever run is now active.
        if (this.disposed) return;
        await this.render();
        break;
      }
      case "finished": {
        const snapshot = this.snapshot();
        // A finished dream settles fully lucid before the waking presentation.
        this.deps.audio?.resetSubconscious();
        // GAME_OVER is idempotent in the director; App also checks the snapshot
        // after play()/endTurn() resolves. Firing here guarantees completion on
        // any ending (including a Step 14 defeat by YOUR WORST FEAR).
        this.deps.director?.gameOver();
        this.deps.onFinished(snapshot);
        break;
      }
    }
  }

  async choose(request: DreamChoice): Promise<DreamAnswer> {
    const question = this.deps.openQuestion?.();
    if (question) await question;
    if (this.disposed) return this.abortedAnswer(request);
    this.deps.dial?.update(this.snapshot());
    const director = this.deps.director;
    switch (request.kind) {
      case "pickOnBoard": {
        // H1: "A bright vision. Refresh 1 ability." opens inside
        // play("ability:challenge") at Step 6. Auto-answer it with the
        // scripted resting ability, with no picker UI, no promptOpened,
        // no cardPicked and no gating against Step 6's allowedInput.
        // In Step 14 free play it is a normal user prompt.
        if (
          director &&
          director.currentStep?.id === "challenge-the-unknown" &&
          isBrightRefreshPromptTitle(request.title)
        ) {
          const cardId = request.candidateIds.includes("ability:embrace")
            ? "ability:embrace"
            : (request.candidateIds[0] ?? null);
          return { kind: "pickOnBoard", cardId };
        }
        // Prompt kind first: Steps 2/4 advance to the pick step before the
        // picker opens, so the gate below is the step that owns the pick.
        director?.promptOpened("board");
        if (this.disposed) return this.abortedAnswer(request);
        const strict = director ? director.shouldForceNonCancelable() : false;
        const cardId = await this.pickOnBoard(
          request.title,
          request.candidateIds,
          request.cancelable,
          strict,
        );
        return { kind: "pickOnBoard", cardId };
      }
      case "chooseOption": {
        const isUpgrade = isUpgradePromptTitle(request.title);
        // Step 12 → 13 happens when "You grow stronger" opens. A re-opened
        // first dialog / the ability list is stale on Step 13 and ignored.
        director?.promptOpened(isUpgrade ? "upgrade" : "choice");
        if (this.disposed) return this.abortedAnswer(request);
        const strict = director ? director.shouldForceNonCancelable() : false;
        // Back is offered only when the engine allows cancelling AND the
        // director allows Back (Step 13). The engine's non-cancelable
        // "You grow stronger" ask never grows a Cancel button, even on Step 13.
        const cancelable = request.cancelable && (!strict || director?.canGoBack() === true);
        this.optionOpen = true;
        let optionId: string | null;
        try {
          optionId = await dialogs.chooseOption(request.title, request.options, {
            cancelable,
            cancelLabel: request.cancelLabel,
            note: request.note,
            // Guard every answer (including Back) through the director; a
            // rejected click nudges the coach and leaves the dialog open.
            guard: director ? (id) => director.canChooseOption(id) : undefined,
          });
        } finally {
          this.optionOpen = false;
        }
        if (this.disposed) return this.abortedAnswer(request);
        if (optionId !== null) director?.choicePicked(optionId);
        return { kind: "chooseOption", optionId };
      }
      case "pickFromFan": {
        director?.promptOpened("fan");
        if (this.disposed) return this.abortedAnswer(request);
        const strict = director ? director.shouldForceNonCancelable() : false;
        const cancelable = strict ? false : request.cancelable;
        this.deps.audio?.setSubconsciousMode("submerged");
        let cardId: string | null = null;
        try {
          cardId = await dialogs.pickFromFan(
            this.snapshot(),
            request.title,
            request.cardIds,
            cancelable,
            { guard: director ? (id) => director.canPickCard(id) : undefined },
          );
        } finally {
          if (!this.disposed) this.deps.audio?.resyncSubconscious();
        }
        if (this.disposed) return this.abortedAnswer(request);
        if (cardId !== null) director?.cardPicked(cardId);
        return { kind: "pickFromFan", cardId };
      }
      case "orderCards": {
        // Not used by the 14-step script. A strict tutorial step forces the
        // ordering sheet non-cancelable and gates card toggles through
        // canPickCard; free play/non-tutorial keeps the normal dialog.
        const strict = director ? director.shouldForceNonCancelable() : false;
        const cardIds = await dialogs.orderCards(
          this.snapshot(),
          request.title,
          request.cardIds,
          {
            cancelable: strict ? false : request.cancelable,
            guard: director ? (id) => director.canPickCard(id) : undefined,
          },
        );
        if (this.disposed) return this.abortedAnswer(request);
        return { kind: "orderCards", cardIds };
      }
    }
  }

  /** Let the app route a card click to the active board choice before normal play. */
  handleCardClick(cardId: string): boolean {
    if (this.disposed) return false;
    const active = this.activeSelection;
    if (!active) return false;
    const director = this.deps.director;
    if (!active.ids.has(cardId)) {
      // Off-target card in a strict picker: nudge, keep the picker open.
      if (active.strict) director?.nudge(`card:${cardId}`);
      return true;
    }
    // Only cards allowed by the active step may resolve a strict picker.
    // `canPickCard` also permits free play/inactive input without nudging.
    if (director && !director.canPickCard(cardId)) return true;
    this.finishSelection(cardId);
    return true;
  }

  private pickOnBoard(
    title: string,
    candidateIds: readonly string[],
    cancelable: boolean,
    strict: boolean,
  ): Promise<string | null> {
    return new Promise((resolve) => {
      const ids = new Set(candidateIds);
      // Strict scripted pickers never cancel; only allowed candidates resolve.
      const effectiveCancelable = strict ? false : cancelable;
      this.activeSelection = { ids, cancelable: effectiveCancelable, strict, resolve };
      this.deps.board.selectionIds = ids;
      this.deps.board.selectionTitle = title;
      this.deps.board.setCaption(
        title + (effectiveCancelable ? "   (click an empty space to cancel)" : ""),
      );
      this.syncPickBar(title, effectiveCancelable);
      void this.render();
    });
  }

  private clearSelectionUi(): void {
    this.syncPickBar(null, false);
    const board = this.deps.board;
    board.selectionIds = null;
    board.selectionTitle = null;
    if (document.getElementById("strip")) board.setCaption("");
  }

  private finishSelection(cardId: string | null): void {
    const active = this.activeSelection;
    if (!active) return;
    this.activeSelection = null;
    this.clearSelectionUi();
    // Schema-complete trigger: a real picker answer was chosen (never on cancel).
    if (cardId !== null) this.deps.director?.cardPicked(cardId);
    void this.render();
    active.resolve(cardId);
  }

  private abortedAnswer(request: DreamChoice): DreamAnswer {
    switch (request.kind) {
      case "pickOnBoard":
        return { kind: "pickOnBoard", cardId: null };
      case "chooseOption":
        return { kind: "chooseOption", optionId: null };
      case "pickFromFan":
        return { kind: "pickFromFan", cardId: null };
      case "orderCards":
        return { kind: "orderCards", cardIds: null };
    }
  }
}
