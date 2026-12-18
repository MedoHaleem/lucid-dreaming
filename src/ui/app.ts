import { Dream } from "../game/dream";
import type { DreamSnapshot, MemoryRanks } from "../game/types";
import { simulateMemoryDelta, targetingModeFromSelection } from "../game/preview";
import { activeLocationContentId, DreamAudio } from "./audio";
import { Board } from "./board";
import { BrowserHost } from "./browser-host";
import { stageBackgroundUrls } from "./card-art";
import * as dialogs from "./dialogs";
import { byId, escapeHtml, hideVeil, runViewTransition } from "./dom";
import { triggerImpactFx } from "./effects";
import { getFeelFx } from "./feel-canvas";
import { getPacingRate, initPacing, setPacingRate } from "./pacing";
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
  /** Touch-only first-tap inspection before a consequential card commits. */
  private armedCardId: string | null = null;
  private armedTimer: number | null = null;
  private touchPeek: HTMLElement | null = null;
  private touchDrag: {
    cardId: string;
    pointerId: number;
    startY: number;
  } | null = null;
  /** Ignore the synthetic click that follows an upward-drag commit. */
  private suppressTouchClickUntil = 0;

  constructor() {
    this.fast = new URLSearchParams(window.location.search).has("fast");
    initPacing();
    const backdrop = stageBackgroundUrls().neutral;
    const pagePaint = document.getElementById("page-paint");
    if (backdrop && pagePaint) pagePaint.style.backgroundImage = `url("${backdrop}")`;
    this.audio = new DreamAudio(this.fast);
    this.board = new Board({
      onCardClick: (cardId, touch) => this.handleCardClick(cardId, Boolean(touch)),
      onOpenRoom: () => {
        void this.runGame(async () => {
          await this.dream?.openLockedRoom();
        });
      },
      onAbilityRefresh: () => this.audio.playSfx("ability_refresh"),
      onCardFlip: (_cardId, isLocation) => {
        this.audio.playWhoosh?.(isLocation ? 0.82 : 1);
      },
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
      undefined,
      (rank, side) => this.audio.playRankChime?.(rank, side),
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
    const speedBtn = document.getElementById("bSpeed") as HTMLButtonElement | null;
    const syncSpeedButton = () => {
      if (!speedBtn) return;
      const rate = getPacingRate();
      speedBtn.textContent = `Speed: ${rate}×`;
      speedBtn.setAttribute("aria-pressed", String(rate === 2));
      speedBtn.title =
        rate === 2
          ? "2× presentation pace — rules and random draws are unchanged"
          : "Shorten presentation beats (rules are unchanged)";
    };
    syncSpeedButton();
    speedBtn?.addEventListener("click", () => {
      const next = getPacingRate() === 1 ? 2 : 1;
      setPacingRate(next);
      syncSpeedButton();
      this.audio.playSfx("ui_click");
      this.board.flashCaption(
        next === 2 ? "2× pace · presentation beats shortened" : "1× pace · the dream breathes again",
        1600,
      );
    });
    window.addEventListener("resize", () => {
      if (this.dream && !byId("wrap").hidden) this.syncBoard();
    });
    // A first-touch inspection is provisional: tapping anywhere outside that
    // card (or pressing Escape) dismisses the dock without committing anything.
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!this.armedCardId) return;
        const target = event.target;
        const cardEl =
          target instanceof Element
            ? target.closest<HTMLElement>(".card[data-card-id]")
            : null;
        if (cardEl?.dataset.cardId === this.armedCardId) {
          if ((event as PointerEvent).pointerType === "touch") {
            this.touchDrag = {
              cardId: this.armedCardId,
              pointerId: (event as PointerEvent).pointerId ?? 0,
              startY: (event as PointerEvent).clientY,
            };
          }
          return;
        }
        this.touchDrag = null;
        this.clearTouchArm();
      },
      { passive: true },
    );
    // Upward touch drag (>40px) on the inspected card commits the action, so
    // the second tap is not the only path for a thumb resting low on the board.
    document.addEventListener(
      "pointermove",
      (event) => {
        const drag = this.touchDrag;
        if (!drag || (event as PointerEvent).pointerId !== drag.pointerId) return;
        if (drag.startY - (event as PointerEvent).clientY > 40) {
          this.commitTouchDrag();
        }
      },
      { passive: true },
    );
    const endTouchDrag = (event: PointerEvent) => {
      if (!this.touchDrag || event.pointerId !== this.touchDrag.pointerId) return;
      this.touchDrag = null;
    };
    document.addEventListener("pointerup", endTouchDrag, { passive: true });
    document.addEventListener("pointercancel", endTouchDrag, { passive: true });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.armedCardId) this.clearTouchArm();
    });
    this.showSetup();
  }

  private showSetup(transition = false): void {
    const apply = () => {
      this.clearTouchArm();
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
    };
    if (transition) runViewTransition(apply);
    else apply();
  }

  private startDream(ranks: MemoryRanks): void {
    runViewTransition(() => {
      this.clearTouchArm();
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
    });
  }

  private syncBoard(): void {
    if (this.dream) {
      const snapshot = this.dream.snapshot;
      if (this.armedCardId) {
        const armed = this.board.elementFor(this.armedCardId);
        if (!armed || !armed.isConnected) this.clearTouchArm();
      }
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

  private clearTouchArm(): void {
    if (this.armedTimer !== null) {
      window.clearTimeout(this.armedTimer);
      this.armedTimer = null;
    }
    this.touchDrag = null;
    if (this.armedCardId) {
      this.board
        .elementFor(this.armedCardId)
        ?.classList.remove("is-touch-armed", "is-inspected");
    }
    this.armedCardId = null;
    this.touchPeek?.remove();
    this.touchPeek = null;
  }

  /**
   * First touch lifts the card and floats its full text above the thumb. The
   * second touch (or the card's normal keyboard/pointer path) commits. Mouse
   * and keyboard keep their single-action behaviour.
   */
  private commitTouchDrag(): void {
    const drag = this.touchDrag;
    this.touchDrag = null;
    if (!drag || drag.cardId !== this.armedCardId) return;
    this.suppressTouchClickUntil = performance.now() + 350;
    this.clearTouchArm();
    this.handleCardClick(drag.cardId, false);
  }

  private armTouchCard(
    cardId: string,
    eyebrow: string,
    title: string,
    text: string,
    hint: string,
    deltaNote = "",
  ): void {
    this.clearTouchArm();
    const element = this.board.elementFor(cardId);
    if (!element) return;
    element.classList.add("is-touch-armed", "is-inspected");
    this.armedCardId = cardId;

    const peek = document.createElement("div");
    peek.id = "touch-peek";
    peek.className = "touch-peek";
    peek.setAttribute("role", "status");
    peek.setAttribute("aria-live", "polite");
    peek.innerHTML =
      `<span class="touch-peek__eyebrow">${escapeHtml(eyebrow)}</span>` +
      `<strong class="touch-peek__title">${escapeHtml(title)}</strong>` +
      `<p class="touch-peek__text">${escapeHtml(text)}</p>` +
      (deltaNote
        ? `<p class="touch-peek__delta" data-contest-delta-note>${escapeHtml(deltaNote)}</p>`
        : "") +
      `<p class="touch-peek__hint">${escapeHtml(hint)}</p>`;
    byId("wrap").appendChild(peek);
    this.touchPeek = peek;
    this.armedTimer = window.setTimeout(() => this.clearTouchArm(), 7000);
  }

  private armTouchFor(cardId: string, snapshot: DreamSnapshot): void {
    const selection = this.board.selectionIds;
    if (selection && selection.has(cardId)) {
      const card = snapshot.cards[cardId];
      this.armTouchCard(
        cardId,
        "Tap again to choose",
        card?.name ?? "Memory",
        card?.text ?? "",
        "Flick up or tap again to choose. Tap an empty space to cancel.",
        this.touchDeltaFor(cardId, snapshot),
      );
      return;
    }
    const actor = snapshot.actors.find((item) => item.id === cardId);
    if (actor) {
      this.armTouchCard(
        cardId,
        "Tap again to play",
        actor.name,
        actor.text,
        "Flick up to commit. Tap another card to inspect it instead. Resting abilities turn sideways.",
      );
    }
  }

  /** Projected memory swing shown inside the touch dock for a chosen target. */
  private touchDeltaFor(cardId: string, snapshot: DreamSnapshot): string {
    try {
      const mode = targetingModeFromSelection(snapshot, this.board.selectionTitle);
      if (!mode) return "";
      const preview = simulateMemoryDelta(snapshot, mode, cardId);
      if (!preview) return "";
      const bits = preview.contests.filter((contest) => contest.changed).map((contest) => contest.text);
      const signed = (value: number) => (value > 0 ? `+${value}` : String(value));
      if (preview.brightDelta !== 0 || preview.darkDelta !== 0) {
        bits.push(`Bright ${signed(preview.brightDelta)} · Dark ${signed(preview.darkDelta)}`);
      }
      return bits.length > 0 ? `Projected: ${bits.join(" · ")}` : "";
    } catch {
      return "";
    }
  }

  private handleCardClick(cardId: string, touch = false): void {
    if (!this.dream) return;
    if (touch && performance.now() < this.suppressTouchClickUntil) return;
    const snapshot = this.dream.snapshot;
    const selection = this.board.selectionIds;
    const candidate = selection?.has(cardId) ?? false;
    const actor = snapshot.actors.find((item) => item.id === cardId);
    const canArm =
      touch &&
      !this.busy &&
      (selection !== null
        ? candidate
        : Boolean(actor && actor.rest === 0 && actor.playable));
    if (canArm) {
      if (this.armedCardId === cardId) {
        this.clearTouchArm();
      } else {
        this.armTouchFor(cardId, snapshot);
        return;
      }
    } else if (this.armedCardId !== null) {
      this.clearTouchArm();
    }
    if (this.host.handleCardClick(cardId)) return;
    if (this.busy) return;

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
      this.board.setTargetingActor(actor.id);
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
        await playWakingCeremony(snapshot, {
          audio: this.audio,
          fast: this.fast,
          getCardElement: (cardId) => this.board.elementFor(cardId) ?? null,
          onTrail: (fromRect, side) => {
            try {
              // Target the overlay's visible tally counters so the stardust
              // lands where the player is actually reading the numbers.
              const target = document.querySelector<HTMLElement>(
                `#waking-ceremony [data-tally-${side}]`,
              );
              getFeelFx().trail(fromRect, target ?? side, {
                count: 5,
                tone: side === "bright" ? "gold" : "lavender",
                durationMs: 360,
              });
            } catch {
              // Stardust is decoration; tallest priority is never blocking waking.
            }
          },
          onImpact: (tier) => {
            const stage = document.getElementById("stage") as HTMLDivElement | null;
            const fxLayer = document.getElementById("fx-layer") as HTMLDivElement | null;
            if (stage && fxLayer) {
              triggerImpactFx({ stage, fxLayer, fast: this.fast }, tier, []);
            }
          },
        });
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
          this.showSetup(true);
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
