import { Dream } from "../game/dream";
import type { DreamSnapshot, MemoryRanks } from "../game/types";
import { activeLocationContentId, DreamAudio } from "./audio";
import { Board } from "./board";
import { BrowserHost } from "./browser-host";
import { stageBackgroundUrls } from "./card-art";
import * as dialogs from "./dialogs";
import { byId, hideVeil } from "./dom";
import { SetupScreen } from "./setup";
import { mountSpecLayers } from "./spec/registry";
import {
  clearWakingCeremony,
  playWakingCeremony,
  wakingPoseFor,
} from "./spec/waking-ceremony";

export class App {
  private dream: Dream | null = null;
  private busy = false;
  /** Bumped whenever an ending starts or the app leaves it; stale wakes bail. */
  private endingRun = 0;
  private readonly audio: DreamAudio;
  private readonly board: Board;
  private readonly host: BrowserHost;
  private readonly setup: SetupScreen;
  private readonly fast: boolean;

  constructor() {
    this.fast = new URLSearchParams(window.location.search).has("fast");
    const backdrop = stageBackgroundUrls().neutral;
    const pagePaint = document.getElementById("page-paint");
    if (backdrop && pagePaint) pagePaint.style.backgroundImage = `url("${backdrop}")`;
    this.audio = new DreamAudio(this.fast);
    this.board = new Board({
      onCardClick: (cardId) => this.handleCardClick(cardId),
      onOpenRoom: () => {
        void this.runGame(async () => {
          await this.dream?.openLockedRoom();
        });
      },
      onAbilityRefresh: () => this.audio.playSfx("ability_refresh"),
    });
    this.host = new BrowserHost({
      board: this.board,
      getDream: () => this.dream,
      onFinished: (snapshot) => {
        void this.showEnd(snapshot);
      },
      audio: this.audio,
      fast: this.fast,
    });
    this.setup = new SetupScreen(
      byId("app"),
      (ranks) => this.startDream(ranks),
      () => this.audio.playSfx("ui_click"),
    );
    mountSpecLayers({
      board: this.board,
      audio: this.audio,
      getSnapshot: () => this.dream?.snapshot ?? null,
      getFast: () => this.fast,
      root: byId("wrap"),
    });

    byId("bEnd").addEventListener("click", () => {
      void this.runGame(async () => {
        await this.dream?.endTurn();
      });
    });
    byId("bJour").addEventListener("click", () => {
      this.audio.playSfx("ui_click");
      this.openJournal();
    });
    const audioBtn = document.getElementById("bAudio") as HTMLButtonElement | null;
    audioBtn?.addEventListener("click", () => {
      const muted = this.audio.toggleMute();
      audioBtn.textContent = muted ? "Sound: Muted" : "Sound: On";
      audioBtn.setAttribute("aria-pressed", String(muted));
      if (!muted) this.audio.playSfx("ui_click");
    });
    window.addEventListener("resize", () => {
      if (this.dream && !byId("wrap").hidden) this.syncBoard();
    });
    this.showSetup();
  }

  private showSetup(): void {
    this.endingRun += 1;
    clearWakingCeremony();
    this.dream = null;
    this.busy = false;
    this.board.stopAmbient();
    this.board.busy = false;
    this.audio.resetMood();
    this.audio.resetSubconscious();
    byId("app").hidden = false;
    byId("wrap").hidden = true;
    hideVeil();
    this.setup.showIntro();
  }

  private startDream(ranks: MemoryRanks): void {
    this.endingRun += 1;
    clearWakingCeremony();
    this.busy = false;
    this.board.busy = false;
    const dream = new Dream({ ranks, host: this.host });
    this.dream = dream;
    byId("app").hidden = true;
    byId("wrap").hidden = false;
    hideVeil();
    this.board.resetView();
    this.board.sync(dream.snapshot);
    void this.runGame(async () => {
      await dream.start();
    });
  }

  private syncBoard(): void {
    if (this.dream) {
      const snapshot = this.dream.snapshot;
      this.board.sync(snapshot);
      this.audio.updateMood(snapshot.score, activeLocationContentId(snapshot));
    }
  }

  private async runGame(work: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.board.busy = true;
    this.syncBoard();
    try {
      await work();
    } catch (error) {
      console.error("Lucid Dreaming flow failed", error);
      this.board.flashCaption("The dream flickered. Check the console for details.", 5000);
    } finally {
      this.busy = false;
      this.board.busy = false;
      this.syncBoard();
    }
  }

  private handleCardClick(cardId: string): void {
    if (!this.dream) return;
    if (this.host.handleCardClick(cardId)) return;
    if (this.busy) return;

    const snapshot = this.dream.snapshot;
    const actor = snapshot.actors.find((item) => item.id === cardId);
    if (actor) {
      if (actor.rest > 0) {
        this.board.flashCaption("It is resting.", 1800);
        return;
      }
      if (!actor.playable) {
        this.board.flashCaption(`Not now: ${actor.whyNot ?? "nothing to do right now"}`, 2600);
        return;
      }
      const dream = this.dream;
      void this.runGame(async () => {
        await dream.play(actor.id);
      });
      return;
    }

    const card = snapshot.cards[cardId];
    if (!card) return;
    const { zones } = snapshot;
    if (zones.banished.includes(cardId)) {
      this.audio.playSfx("ui_click");
      dialogs.showPile(snapshot, "banished");
      return;
    }
    if (zones.lockedRoom.includes(cardId)) {
      this.audio.playSfx("ui_click");
      this.audio.setSubconsciousMode("submerged");
      dialogs.showPile(snapshot, "lockedRoom", {
        onClose: () => this.audio.resyncSubconscious(),
      });
      return;
    }

    const faceUp =
      zones.scene.includes(cardId) ||
      zones.activeLocation === cardId ||
      zones.held === cardId;
    if (faceUp) {
      this.audio.playSfx("ui_click");
      dialogs.showCardPreview(snapshot, cardId);
    }
  }

  private openJournal(): void {
    if (!this.dream) return;
    const snapshot = this.dream.snapshot;
    dialogs.showJournal(snapshot, () => {
      if (snapshot.outcome) {
        // Returning from the journal reopens the ending sheet; the wake
        // ceremony (and its chime) only plays once per finished dream.
        void this.showEnd(this.dream?.snapshot ?? snapshot, { ceremony: false });
      } else hideVeil();
    });
  }

  private async showEnd(
    snapshot: DreamSnapshot,
    options: { ceremony?: boolean } = {},
  ): Promise<void> {
    const run = ++this.endingRun;
    const withCeremony = options.ceremony !== false;
    if (withCeremony) {
      this.audio.playWaking(snapshot.score);
      try {
        await playWakingCeremony(snapshot, { audio: this.audio, fast: this.fast });
      } catch {
        // The waking ritual is presentation only: always open the ending.
      }
      if (run !== this.endingRun) return;
    }
    dialogs.showEnd(
      snapshot,
      {
        onDreamAgain: () => {
          this.audio.playSfx("ui_click");
          this.showSetup();
        },
        onJournal: () => {
          this.audio.playSfx("ui_click");
          this.openJournal();
        },
      },
      { wakingPose: wakingPoseFor(snapshot) },
    );
  }
}
