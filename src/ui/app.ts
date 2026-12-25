import { PATIENT_DECKS } from "../game/campaign/patients";
import { giveCommand, newRecording, RecordedDream, replay, type DreamCommand } from "../game/campaign/recording";
import { PATIENT_STORIES, type PatientId, type WakingScene } from "../game/campaign/story";
import { howItWent } from "../game/campaign/waking";
import { Dream } from "../game/dream";
import {
  terrorCardId,
  type CardKind,
  type DreamSnapshot,
  type ExpansionConfig,
  type MemoryRanks,
} from "../game/types";
import { simulateMemoryDelta, targetingModeFromSelection } from "../game/preview";
import { DreamAudio } from "./audio";
import { BackGuard } from "./back-guard";
import { LucidityDial } from "./lucidity-dial";
import { Board } from "./board";
import { BrowserHost, syncMood } from "./browser-host";
import { campaignArtUrl } from "./campaign/campaign-art";
import { CampaignScreen, type WayIn } from "./campaign/campaign-screen";
import type { TownStageFactory } from "./campaign/town-stage";
import type { WakingStory } from "./campaign/waking-story";
import { stageBackgroundUrls } from "./card-art";
import { cardStatuses } from "./card-face";
import * as dialogs from "./dialogs";
import { byId, escapeHtml, hideVeil, runViewTransition } from "./dom";
import { triggerImpactFx } from "./effects";
import { getFeelFx } from "./feel-canvas";
import { CREDITS_LIST, RULES_LIST, WALKING_LIST } from "./help";
import { getPacingRate, initPacing, setPacingRate } from "./pacing";
import { isTutorialCompleted, SetupScreen, TUTORIAL_COMPLETED_KEY } from "./setup";
import { mountSpecLayers, type MountedSpecLayers } from "./spec/registry";
import {
  clearWakingCeremony,
  playWakingCeremony,
  wakingPoseFor,
} from "./spec/waking-ceremony";
import { TutorialDirector } from "./tutorial/director";
import { clearTutorialArtifacts, TutorialOverlay } from "./tutorial/overlay";
import { TUTORIAL_PRESET } from "./tutorial/preset";
import { loadSoundSettings, saveSoundSettings } from "./volume";

/** Taps this soon after the sheet opens belong to the tap that opened it. */
const SHEET_GUARD_MS = 260;

const KIND_NAMES: Record<CardKind, string> = {
  ally: "Ally",
  enemy: "Enemy",
  bmem: "Bright memory",
  dmem: "Dark memory",
  fear: "Fear",
  terror: "Night terror",
  loc: "Location",
};

interface TouchSheet {
  eyebrow: string;
  title: string;
  text: string;
  hint: string;
  delta?: string;
  /** Label of the committing button; null when the card can only be read. */
  action: string | null;
}

export interface AppOptions {
  /** Draws the campaign's walkable town; without it the campaign shows its patient list. */
  createTown?: TownStageFactory;
}

/** A patient's dream. `story` is set, once, when it ends (ending sheet included). */
interface CampaignRun {
  patient: PatientId;
  story: WakingStory | null;
  recorded: RecordedDream;
}

export class App {
  private dream: Dream | null = null;
  private busy = false;
  /** Bumped whenever an ending starts or the app leaves it; stale wakes bail. */
  private endingRun = 0;
  /** Bumped for every run/teardown; stale async flows compare it and bail. */
  private runToken = 0;
  /** True while the current run is the Guided Tutorial (ending sheet included). */
  private tutorialRun = false;
  /** The patient whose dream waits behind a tutorial started from town. */
  private tutorialFor: PatientId | null = null;
  /** Set while the current run is a patient's dream. */
  private campaignRun: CampaignRun | null = null;
  /** A dialog the player opened over a dream; the dream waits for it. */
  private question: Promise<void> | null = null;
  private readonly back: BackGuard;
  /** When a click was last turned down, by `performance.now()`. */
  private refusedAt = -Infinity;
  /** The player turned the Guided Tutorial down; do not ask again. */
  private knowsRules = false;
  private readonly audio: DreamAudio;
  private readonly board: Board;
  private readonly lucidityDial: LucidityDial;
  private readonly setup: SetupScreen;
  private readonly campaign: CampaignScreen;
  private readonly specLayers: MountedSpecLayers;
  private readonly fast: boolean;
  private readonly audioBtn: HTMLButtonElement | null;
  private readonly speedBtn: HTMLButtonElement | null;
  private readonly leaveBtn: HTMLElement | null;
  private resizeRafId: number | null = null;
  /** Per-run tutorial artifacts; null for standard runs and after teardown. */
  private host: BrowserHost | null = null;
  private director: TutorialDirector | null = null;
  private overlay: TutorialOverlay | null = null;
  private offDirector: (() => void) | null = null;
  /** Touch-only first-tap inspection before a consequential card commits. */
  private armedCardId: string | null = null;
  /** The tap that opened the sheet must not also press one of its buttons. */
  private sheetOpenedAt = 0;
  /** A tap that only closed the sheet must not also cancel an open picker. */
  private sheetClosedByPointer = false;
  private touchPeek: HTMLElement | null = null;
  private touchDrag: {
    cardId: string;
    pointerId: number;
    startY: number;
    committed: boolean;
  } | null = null;
  /** Ignore the synthetic click that follows an upward-drag commit. */
  private suppressTouchClickUntil = 0;

  /**
   * Strict tutorial steps gate the off-script chrome controls too (#bJour,
   * #bAudio, #bSpeed and the spec layer's #bPreview). This capture-phase
   * document listener runs before the buttons' own handlers (and before the
   * tactical-preview layer's #bPreview handler), absorbs the click and nudges
   * the coach: no journal, mute, speed change or preview happens. Free play
   * (Step 14), standard runs and Exit/Continue/inside-coach/board controls are
   * untouched.
   */
  private readonly guardTutorialChrome = (event: Event): void => {
    const director = this.director;
    if (!director?.active || !director.currentStep?.strictGate) return;
    const target = event.target instanceof Element ? event.target : null;
    const control = target?.closest<HTMLElement>("#bJour, #bAudio, #bSpeed, #bPreview, #bOptions");
    if (!control) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    director.nudge(`control:${control.id}`);
  };

  /** Phone only: the first tap outside an open sheet closes the sheet, no more. */
  private readonly swallowSheetDismissal = (event: Event): void => {
    if (!this.sheetClosedByPointer) return;
    this.sheetClosedByPointer = false;
    if (byId("wrap").dataset.board !== "phone") return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(".card, button")) return;
    event.stopPropagation();
  };

  // ── Phone menu (journal, sound, speed, Lucidity Dial) ───────────────────────

  private setPhoneMenu(open: boolean): void {
    const wrap = document.getElementById("wrap");
    if (!wrap || (wrap.dataset.menu === "open") === open) return;
    if (open) wrap.dataset.menu = "open";
    else delete wrap.dataset.menu;
    document.getElementById("bMenu")?.setAttribute("aria-expanded", String(open));
  }

  private setPhoneDial(open: boolean): void {
    const wrap = document.getElementById("wrap");
    if (!wrap) return;
    if (open) wrap.dataset.dial = "open";
    else delete wrap.dataset.dial;
  }

  private readonly onMenuClick = (): void => {
    this.setPhoneDial(false);
    this.setPhoneMenu(byId("wrap").dataset.menu !== "open");
  };

  private readonly onDialClick = (): void => {
    this.setPhoneMenu(false);
    this.setPhoneDial(true);
  };

  private readonly onCancelPickClick = (): void => {
    this.clearTouchArm();
    this.host?.cancelSelection();
  };

  private readonly onEndClick = (): void => {
    this.handleEndTurn();
  };

  private readonly onJourClick = (): void => {
    if (dialogs.hasPendingDialog()) return;
    this.setPhoneMenu(false);
    this.audio.playSfx("ui_click");
    this.openJournal();
  };

  private readonly onAudioClick = (): void => {
    this.toggleSound();
  };

  private toggleSound(): boolean {
    const muted = this.audio.toggleMute();
    saveSoundSettings(this.audio.soundSettings);
    this.showMuted(muted);
    if (!muted) this.audio.playSfx("ui_click");
    return muted;
  }

  private showMuted(muted: boolean): void {
    if (!this.audioBtn) return;
    this.audioBtn.textContent = muted ? "Sound: Muted" : "Sound: On";
    this.audioBtn.setAttribute("aria-pressed", String(muted));
  }

  /** Sound, rules and credits, and outside a dream also how to walk the town. */
  private openOptions(inDream = false): Promise<void> {
    const walking = { title: "Walking the town", html: WALKING_LIST };
    return dialogs.showOptions({
      sound: this.audio.soundSettings,
      onVolume: (kind, value) => {
        this.audio.setVolume(kind, value);
        saveSoundSettings(this.audio.soundSettings);
      },
      onVolumeSet: (kind) => {
        if (kind === "effects") this.audio.playSfx("ui_click");
      },
      onMute: () => this.toggleSound(),
      pages: [
        ...(inDream ? [] : [walking]),
        { title: "How to play a dream", html: RULES_LIST },
        { title: "Credits", html: CREDITS_LIST },
      ],
    });
  }

  private readonly onOptionsClick = (): void => {
    if (dialogs.hasPendingDialog()) return;
    this.setPhoneMenu(false);
    this.audio.playSfx("ui_click");
    void this.whileDreamWaits(this.openOptions(true));
  };

  /** Holds the running dream until `question` is answered and what follows from it is done. */
  private async whileDreamWaits(question: Promise<void>): Promise<void> {
    this.question = question;
    await question;
    if (this.question === question) this.question = null;
  }

  /** Says why a click does nothing, with a soft knock. */
  private refuse(reason: string, ms: number): void {
    this.board.flashCaption(reason, ms);
    if (performance.now() - this.refusedAt < 400) return;
    this.refusedAt = performance.now();
    this.audio.playFoley({ key: "knock", gain: 0.4, rate: 1.3 });
  }

  private readonly onSpeedClick = (): void => {
    const next = getPacingRate() === 1 ? 2 : 1;
    setPacingRate(next);
    this.syncSpeedButton();
    this.audio.playSfx("ui_click");
    this.board.flashCaption(
      next === 2 ? "2× pace · presentation beats shortened" : "1× pace · the dream breathes again",
      1600,
    );
  };

  private readonly onResize = (): void => {
    if (this.resizeRafId !== null) return;
    this.resizeRafId = window.requestAnimationFrame(() => {
      this.resizeRafId = null;
      if (this.dream && !byId("wrap").hidden) this.syncBoard();
    });
  };

  private readonly onDocumentPointerDown = (event: PointerEvent): void => {
    this.sheetClosedByPointer = false;
    const target = event.target;
    if (target instanceof Element) {
      if (!target.closest("#ctl-more, #bMenu")) this.setPhoneMenu(false);
      if (!target.closest("#lucidity-dial")) this.setPhoneDial(false);
      // The sheet's own buttons act on click; its text may be read or selected.
      if (target.closest("#touch-peek")) return;
    }
    if (!this.armedCardId) return;
    const cardEl =
      target instanceof Element
        ? target.closest<HTMLElement>(".card[data-card-id]")
        : null;
    if (cardEl?.dataset.cardId === this.armedCardId) {
      if (event.pointerType === "touch") {
        this.touchDrag = {
          cardId: this.armedCardId,
          pointerId: event.pointerId ?? 0,
          startY: event.clientY,
          committed: false,
        };
      }
      return;
    }
    this.touchDrag = null;
    this.clearTouchArm();
    this.sheetClosedByPointer = true;
  };

  private readonly onDocumentPointerMove = (event: PointerEvent): void => {
    const drag = this.touchDrag;
    if (!drag || drag.committed || event.pointerId !== drag.pointerId) return;
    if (drag.startY - event.clientY > 40) {
      this.commitTouchDrag();
    }
  };

  private readonly onDocumentPointerEnd = (event: PointerEvent): void => {
    const drag = this.touchDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.committed) {
      this.suppressTouchClickUntil = performance.now() + 350;
    }
    this.touchDrag = null;
  };

  private readonly onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    this.setPhoneMenu(false);
    this.setPhoneDial(false);
    if (this.armedCardId) this.clearTouchArm();
  };

  private syncSpeedButton(): void {
    const speedBtn = this.speedBtn;
    if (!speedBtn) return;
    const rate = getPacingRate();
    speedBtn.textContent = `Speed: ${rate}×`;
    speedBtn.setAttribute("aria-pressed", String(rate === 2));
    speedBtn.title =
      rate === 2
        ? "2× presentation pace — rules and random draws are unchanged"
        : "Shorten presentation beats (rules are unchanged)";
  }

  constructor(options: AppOptions = {}) {
    this.fast = new URLSearchParams(window.location.search).has("fast");
    initPacing();
    const backdrop = stageBackgroundUrls().neutral;
    const pagePaint = document.getElementById("page-paint");
    if (backdrop && pagePaint) pagePaint.style.backgroundImage = `url("${backdrop}")`;
    this.audio = new DreamAudio(this.fast, loadSoundSettings());
    this.board = new Board({
      onCardClick: (cardId, touch) => this.handleCardClick(cardId, Boolean(touch)),
      onOpenRoom: () => this.handleOpenRoom(),
      onAbilityRefresh: () => this.audio.playSfx("ability_refresh"),
      onCardFlip: (_cardId, isLocation) => {
        this.audio.playWhoosh?.(isLocation ? 0.82 : 1);
      },
    });
    this.lucidityDial = new LucidityDial();
    this.lucidityDial.mount(byId("wrap"));
    this.lucidityDial.onClose = () => {
      this.setPhoneDial(false);
      document.getElementById("bMenu")?.focus();
    };
    this.setup = new SetupScreen(
      byId("app"),
      (ranks) => this.startDream(ranks),
      () => this.audio.playSfx("ui_click"),
      () => this.startTutorial(),
      (rank, side) => this.audio.playRankChime?.(rank, side),
      (ranks, config, memoryIndices) => this.startExpansionDream(ranks, config, memoryIndices),
      undefined,
      () => this.openTown(),
      () => void this.openOptions(),
    );
    this.campaign = new CampaignScreen({
      createTown: options.createTown,
      onDream: (patient, way) => void this.enterPatientDream(patient, way),
      onFallAsleep: () => this.audio.setSubconsciousMode("submerged"),
      onTitle: () => this.showSetup(true),
      onClick: () => this.audio.playSfx("ui_click"),
      onMute: () => this.toggleSound(),
      isMuted: () => this.audio.isMuted,
      onOptions: () => this.openOptions(),
      sound: {
        play: (sound) => this.audio.playFoley(sound),
        music: (track) => this.audio.playCampaign(track),
        ambience: (mix, glideS) => this.audio.setAmbience(mix, glideS),
      },
      reducedMotion: this.fast || undefined,
    });
    this.specLayers = mountSpecLayers({
      board: this.board,
      audio: this.audio,
      getSnapshot: () => this.dream?.snapshot ?? null,
      getFast: () => this.fast,
      root: byId("wrap"),
    });

    document.addEventListener("click", this.guardTutorialChrome, true);
    document.addEventListener("click", this.swallowSheetDismissal, true);
    document.getElementById("bMenu")?.addEventListener("click", this.onMenuClick);
    document.getElementById("bDial")?.addEventListener("click", this.onDialClick);
    document.getElementById("bCancelPick")?.addEventListener("click", this.onCancelPickClick);
    byId("bEnd").addEventListener("click", this.onEndClick);
    byId("bJour").addEventListener("click", this.onJourClick);
    this.audioBtn = document.getElementById("bAudio") as HTMLButtonElement | null;
    this.audioBtn?.addEventListener("click", this.onAudioClick);
    this.showMuted(this.audio.isMuted);
    document.getElementById("bOptions")?.addEventListener("click", this.onOptionsClick);
    this.speedBtn = document.getElementById("bSpeed") as HTMLButtonElement | null;
    this.syncSpeedButton();
    this.speedBtn?.addEventListener("click", this.onSpeedClick);
    this.leaveBtn = document.getElementById("bLeave");
    this.leaveBtn?.addEventListener("click", this.onLeaveClick);
    window.addEventListener("resize", this.onResize);
    // A first-touch inspection is provisional: tapping anywhere outside that
    // card (or pressing Escape) dismisses the dock without committing anything.
    document.addEventListener("pointerdown", this.onDocumentPointerDown, { passive: true });
    // Upward touch drag (>40px) on the inspected card commits the action, so
    // the second tap is not the only path for a thumb resting low on the board.
    document.addEventListener("pointermove", this.onDocumentPointerMove, { passive: true });
    document.addEventListener("pointerup", this.onDocumentPointerEnd, { passive: true });
    document.addEventListener("pointercancel", this.onDocumentPointerEnd, { passive: true });
    document.addEventListener("keydown", this.onDocumentKeyDown);
    this.back = new BackGuard(() => this.goBack());
    this.showSetup();
  }

  destroy(): void {
    if (this.resizeRafId !== null) {
      window.cancelAnimationFrame(this.resizeRafId);
      this.resizeRafId = null;
    }
    document.removeEventListener("click", this.guardTutorialChrome, true);
    document.removeEventListener("click", this.swallowSheetDismissal, true);
    document.getElementById("bMenu")?.removeEventListener("click", this.onMenuClick);
    document.getElementById("bDial")?.removeEventListener("click", this.onDialClick);
    document.getElementById("bCancelPick")?.removeEventListener("click", this.onCancelPickClick);
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("pointerdown", this.onDocumentPointerDown);
    document.removeEventListener("pointermove", this.onDocumentPointerMove);
    document.removeEventListener("pointerup", this.onDocumentPointerEnd);
    document.removeEventListener("pointercancel", this.onDocumentPointerEnd);
    document.removeEventListener("keydown", this.onDocumentKeyDown);
    document.getElementById("bEnd")?.removeEventListener("click", this.onEndClick);
    document.getElementById("bJour")?.removeEventListener("click", this.onJourClick);
    this.audioBtn?.removeEventListener("click", this.onAudioClick);
    document.getElementById("bOptions")?.removeEventListener("click", this.onOptionsClick);
    window.removeEventListener("beforeunload", this.onLeavePage);
    this.back.dispose();
    this.speedBtn?.removeEventListener("click", this.onSpeedClick);
    this.leaveBtn?.removeEventListener("click", this.onLeaveClick);
    this.campaign.close();
    this.disposeRun();
    this.clearTouchArm();
    this.endingRun += 1;
    clearWakingCeremony();
    this.dream = null;
    this.busy = false;
    this.board.stopAmbient();
    this.board.destroyTooltip();
    this.board.busy = false;
    this.specLayers.destroy();
    this.lucidityDial.destroy();
    this.setup.dispose();
    this.audio.dispose();
  }

  /** One fresh BrowserHost per run; only tutorial hosts receive a director. */
  private createHost(director: TutorialDirector | null): BrowserHost {
    return new BrowserHost({
      board: this.board,
      getDream: () => this.dream,
      openQuestion: () => this.question,
      onFinished: (snapshot) => {
        void this.showEnd(snapshot);
      },
      audio: this.audio,
      dial: this.lucidityDial,
      fast: this.fast,
      director: director ?? undefined,
    });
  }

  /**
   * Tear down any active run (tutorial or standard): bump the run token so
   * stale async flows bail, stop the director, destroy the overlay, abort the
   * host's pending picker/dialog, and clear selection/targeting artifacts.
   * Safe when nothing is running.
   */
  private disposeRun(): void {
    this.runToken += 1;
    const director = this.director;
    const overlay = this.overlay;
    const host = this.host;
    this.director = null;
    this.overlay = null;
    this.host = null;
    this.offDirector?.();
    this.offDirector = null;
    this.tutorialRun = false;
    this.tutorialFor = null;
    this.campaignRun = null;
    this.question = null;
    window.removeEventListener("beforeunload", this.onLeavePage);
    this.board.dreamOf = null;
    if (this.leaveBtn) this.leaveBtn.hidden = true;
    if (director?.active) director.stop();
    overlay?.destroy();
    host?.dispose();
    dialogs.abortOpenDialog();
    this.audio.resyncSubconscious();
    const board = this.board;
    board.selectionIds = null;
    board.selectionTitle = null;
    board.setTargetingActor(null);
    if (document.getElementById("strip")) board.setCaption("");
    // Clear picker highlights right away; the next run rebuilds the view.
    document.querySelectorAll("#stage .cand, #stage .dim").forEach((element) => {
      element.classList.remove("cand", "dim");
    });
    // Defensive sweep: no tutorial DOM/classes may outlive a tutorial run.
    this.clearTutorialDom();
  }

  /** Remove any leftover tutorial artifacts/classes (also called after finish). */
  private clearTutorialDom(): void {
    const doc = document;
    // The overlay/HUD own every tutorial node, class and the #ap-counter
    // unwrap; reuse that single sweep instead of duplicating it here.
    clearTutorialArtifacts(doc);
    // The dialog shell is shared with standard flows; only reset it here.
    const dlg = doc.getElementById("dlg");
    if (dlg) {
      dlg.className = "box";
      dlg.style.maxWidth = "";
      delete dlg.dataset.wakingPose;
      if (!doc.getElementById("veil")?.hidden || dlg.childElementCount > 0) {
        // Only wipe content the tutorial teardown aborted. The ending sheet
        // and journal are re-rendered by showEnd/openJournal right after.
        dlg.replaceChildren();
      }
    }
    const veil = doc.getElementById("veil");
    if (veil && !veil.hidden) hideVeil();
  }

  /** Everything a run leaves behind, cleared before the title or the town takes over. The music is theirs to change. */
  private leaveRun(): void {
    this.disposeRun();
    this.clearTouchArm();
    this.endingRun += 1;
    clearWakingCeremony();
    this.dream = null;
    this.busy = false;
    this.board.stopAmbient();
    this.board.showPlace(null);
    this.board.destroyTooltip();
    this.board.busy = false;
    this.lucidityDial.hide();
    this.audio.resetSubconscious();
    byId("wrap").hidden = true;
    hideVeil();
  }

  private resetToTitleState(): void {
    this.leaveRun();
    this.audio.setSoundtrackMode("base");
    this.audio.resetMood();
    this.audio.setAmbience({});
    this.campaign.close();
    this.back.release();
    byId("app").hidden = false;
  }

  private showSetup(transition = false): void {
    const apply = () => {
      this.resetToTitleState();
      this.setup.showIntro();
    };
    if (transition) runViewTransition(apply);
    else apply();
  }

  // ── Campaign: title → town → a patient's dream → town ───────────────────────

  private openTown(): void {
    this.back.hold();
    this.showTown(() => this.campaign.open());
  }

  /** The browser's Back button, one step at a time. Answers whether another step is left. */
  private goBack(): boolean {
    const { campaignRun, tutorialFor } = this;
    if (this.question) dialogs.abortOpenDialog();
    else if (campaignRun?.story) this.returnToTown(campaignRun.patient, campaignRun.story.waking.scene);
    else if (campaignRun) void this.leaveCampaignDream();
    else if (tutorialFor) this.returnToTown(tutorialFor);
    else if (dialogs.hasPendingDialog()) dialogs.abortOpenDialog();
    else if (!this.campaign.back()) {
      this.showSetup(true);
      return false;
    }
    return true;
  }

  /** The dream is kept after every action. When that fails it would be lost with the page, so the browser asks first. */
  private readonly onLeavePage = (event: BeforeUnloadEvent): void => {
    const { campaignRun: run } = this;
    if (run && !run.story && (run.recorded.isBroken || !this.campaign.isKept)) event.preventDefault();
  };

  /** Back from a patient's dream; without a `waking` it was left and does not count. */
  private returnToTown(patient: PatientId, waking?: WakingScene): void {
    this.showTown(() => this.campaign.resume(patient, waking));
  }

  private showTown(arrive: () => void): void {
    this.disposeRun();
    const token = this.runToken;
    runViewTransition(() => {
      if (token !== this.runToken) return;
      this.leaveRun();
      byId("app").hidden = true;
      arrive();
    });
  }

  /** Offers the Guided Tutorial once, before anybody's first dream; not on the way back into an open one. */
  private async enterPatientDream(patient: PatientId, way: WayIn): Promise<void> {
    if (
      way === "new" &&
      !this.knowsRules &&
      this.campaign.dreamsPlayed === 0 &&
      !isTutorialCompleted(byId("app"))
    ) {
      const run = this.runToken;
      const answer = await dialogs.chooseOption(
        "Do you know how to dream?",
        [
          {
            id: "tutorial",
            label: "Play the Guided Tutorial",
            detail: "One short practice dream. The patient will wait for you.",
          },
          { id: "rules", label: "I know the rules", detail: "Go straight in." },
        ],
        { cancelable: true, cancelLabel: "Not yet", dismissible: true },
      );
      if (run !== this.runToken) return;
      if (answer === null) {
        this.audio.resetSubconscious();
        this.campaign.resume(patient);
        return;
      }
      if (answer === "tutorial") {
        this.startTutorial(patient);
        return;
      }
      this.knowsRules = true;
    }
    await this.startCampaignDream(patient, way);
  }

  /**
   * The patient's story sets the weights, so there is no ranking. The way
   * back leads to where the open dream was; one that cannot be dreamed again starts over.
   */
  private async startCampaignDream(patient: PatientId, way: WayIn = "new"): Promise<void> {
    const recording = way === "back" ? this.campaign.openDream(patient) : undefined;
    if (recording) {
      const run = this.runToken;
      const replayed = await replay(recording);
      if (run !== this.runToken) return;
      if (replayed) {
        this.startDream(PATIENT_DECKS[patient].ranks, patient, (host) => new RecordedDream(host, recording, replayed));
        return;
      }
    }
    this.startDream(PATIENT_DECKS[patient].ranks, patient);
  }

  private readonly onLeaveClick = (): void => {
    void this.leaveCampaignDream();
  };

  private async leaveCampaignDream(): Promise<void> {
    const { campaignRun } = this;
    if (!campaignRun || campaignRun.story || dialogs.hasPendingDialog()) return;
    this.setPhoneMenu(false);
    this.audio.playSfx("ui_click");
    const run = this.runToken;
    const ask = async (): Promise<void> => {
      const answer = await dialogs.chooseOption(
        "Leave this dream?",
        [
          {
            id: "leave",
            label: "Leave the dream",
            detail: "You wake in town and let this dream go. It does not count, and you can begin a new one.",
          },
        ],
        { cancelable: true, cancelLabel: "Stay asleep", dismissible: true, focusCancel: true },
      );
      if (answer !== "leave" || run !== this.runToken) return;
      this.campaign.leaveDream(campaignRun.patient);
      this.returnToTown(campaignRun.patient);
    };
    await this.whileDreamWaits(ask());
  }

  /**
   * Guided Tutorial launch (title CTA / Replay): no setup, ranking or chime.
   * Started from town, it leads on to `patient`'s dream.
   */
  private startTutorial(patient: PatientId | null = null): void {
    this.disposeRun();
    this.clearTouchArm();
    const launchToken = this.runToken;
    runViewTransition(() => {
      if (launchToken !== this.runToken) return;
      this.campaign.suspend();
      this.endingRun += 1;
      clearWakingCeremony();
      this.busy = false;
      this.board.busy = false;
      this.lucidityDial.hide();
      this.audio.setSoundtrackMode("base");
      this.audio.resetMood();
      this.audio.resetSubconscious();
      hideVeil();
      byId("app").hidden = true;
      byId("wrap").hidden = false;

      // Fresh director + host + Dream + overlay for every run, so Replay
      // Tutorial (or replay after a defeat) is fully deterministic.
      const director = new TutorialDirector();
      const host = this.createHost(director);
      const dream = new Dream({
        ranks: TUTORIAL_PRESET.ranks,
        host,
        tutorialPreset: TUTORIAL_PRESET,
      });
      this.director = director;
      this.host = host;
      this.dream = dream;
      this.tutorialRun = true;
      this.tutorialFor = patient;
      const overlay = new TutorialOverlay({
        director,
        board: this.board,
        root: byId("wrap"),
        onExit: () => this.exitTutorial(),
        getSnapshot: () => this.dream?.snapshot ?? null,
      });
      this.overlay = overlay;
      // Step changes clear a provisional touch inspection. Strict steps never
      // arm in the first place; free play keeps the normal touch UX.
      this.offDirector = director.onChange((event) => {
        if (
          event.type === "start" ||
          event.type === "advance" ||
          event.type === "stop" ||
          event.type === "finish"
        ) {
          this.clearTouchArm();
        }
      });

      // Order: clean board view + first snapshot, director.start(), overlay.show().
      this.board.resetView();
      this.board.sync(dream.snapshot);
      director.start();
      overlay.show();

      void this.runGame(async () => {
        await dream.start();
      });
    });
  }

  /**
   * Standard Start Dream: setup → ranking → Dream, with no preset or gating. Or
   * a patient's dream: a new one, or the one that `goOn` puts on the screen.
   */
  private startDream(
    ranks: MemoryRanks,
    patient: PatientId | null = null,
    goOn?: (host: BrowserHost) => RecordedDream,
  ): void {
    this.disposeRun();
    this.clearTouchArm();
    const launchToken = this.runToken;
    runViewTransition(() => {
      if (launchToken !== this.runToken) return;
      this.endingRun += 1;
      clearWakingCeremony();
      this.busy = false;
      this.board.busy = false;
      this.lucidityDial.hide();
      if (patient) {
        this.audio.playPatientDream(patient);
      } else {
        this.audio.setSoundtrackMode("base");
        this.audio.resetMood();
      }
      this.audio.resetSubconscious();
      const host = this.createHost(null);
      this.host = host;
      const recorded = patient ? (goOn?.(host) ?? this.beginRecorded(patient, host)) : null;
      const dream = recorded?.dream ?? new Dream({ ranks, host });
      this.dream = dream;
      if (patient && recorded) {
        this.campaign.suspend();
        this.campaignRun = { patient, story: null, recorded };
        this.board.dreamOf = `${PATIENT_STORIES[patient].name}'s dream`;
        window.addEventListener("beforeunload", this.onLeavePage);
        if (this.leaveBtn) this.leaveBtn.hidden = false;
      }
      byId("app").hidden = true;
      byId("wrap").hidden = false;
      hideVeil();
      this.board.resetView();
      if (patient) this.board.showPlace(campaignArtUrl(`room_${patient}`), !this.fast);
      this.board.sync(dream.snapshot);
      // A dream that goes on may have been closed before it had begun.
      void this.runGame(async () => {
        if (dream.snapshot.round === 0) await this.give(dream, { do: "start" });
      });
    });
  }

  /** Kept from before its first card, so that closing the page cannot deal another. */
  private beginRecorded(patient: PatientId, host: BrowserHost): RecordedDream {
    const seed = Math.floor(Math.random() * 2 ** 32);
    const recording = newRecording(patient, seed, this.campaign.carriedInto(patient));
    this.campaign.keepDream(patient, recording);
    return new RecordedDream(host, recording);
  }

  /** Carries out what the player does. A patient's dream is kept as soon as it is done. */
  private async give(dream: Dream, command: DreamCommand): Promise<void> {
    const { campaignRun, runToken: run } = this;
    if (!campaignRun) return giveCommand(dream, command);
    const recording = await campaignRun.recorded.give(command);
    if (recording && run === this.runToken && !campaignRun.story) {
      this.campaign.keepDream(campaignRun.patient, recording);
    }
  }

  /** Shadows of the Subconscious expansion run with Pool Mode, Depth 0–V, and optional Boss Fear. */
  private startExpansionDream(
    ranks: MemoryRanks,
    expansion: ExpansionConfig,
    memoryIndices: { bright: number[]; dark: number[] },
  ): void {
    this.disposeRun();
    this.clearTouchArm();
    const launchToken = this.runToken;
    runViewTransition(() => {
      if (launchToken !== this.runToken) return;
      this.endingRun += 1;
      clearWakingCeremony();
      this.busy = false;
      this.board.busy = false;
      this.audio.setPreferWave2Music(expansion.edition === "wave2");
      this.audio.setSoundtrackMode("expansion");
      this.audio.resetMood();
      this.audio.resetSubconscious();
      const host = this.createHost(null);
      this.host = host;
      const dream = new Dream({ ranks, host, expansion, memoryIndices });
      this.dream = dream;
      byId("app").hidden = true;
      byId("wrap").hidden = false;
      hideVeil();
      this.board.resetView();
      this.board.sync(dream.snapshot);
      this.lucidityDial.update(dream.snapshot);
      void this.runGame(async () => {
        await dream.start();
      });
    });
  }

  /**
   * Coach panel "Exit Tutorial": available on every step (including over a
   * board picker, option/upgrade dialog, summary or dark turn). Aborts the run
   * and returns to the Title screen with normal Start Dream left ungated, or to
   * the town when it was started there.
   */
  private exitTutorial(): void {
    if (!this.tutorialRun && !this.director && !this.overlay && !this.host && !this.dream) return;
    // Abort synchronously so no engine/timer continuation can slip through
    // while a view transition is being set up; showSetup's reset is idempotent.
    if (this.tutorialFor) {
      this.returnToTown(this.tutorialFor);
      return;
    }
    this.resetToTitleState();
    this.showSetup(true);
  }

  /** "Start Your First Real Dream": from the tutorial ending to standard setup+ranking. */
  private startRealFromTutorial(): void {
    if (this.tutorialFor) {
      void this.startCampaignDream(this.tutorialFor);
      return;
    }
    this.resetToTitleState();
    this.setup.showIntro();
    this.setup.startStandardFlow();
  }

  private handleEndTurn(): void {
    const dream = this.dream;
    if (!dream) return;
    // Preserve the busy guard/double-click absorption; the engine `_busy`
    // guard backs this up. A click that reaches an enabled button while the
    // tutorial forbids End Turn nudges via the director and does nothing.
    if (this.busy) return;
    const director = this.director;
    if (director && !director.canClickEndTurn()) return;
    const run = this.runToken;
    void this.runGame(async () => {
      await this.give(dream, { do: "endTurn" });
      if (run !== this.runToken) return;
      director?.endTurnResolved();
      if (dream.snapshot.outcome) director?.gameOver();
    });
  }

  private handleOpenRoom(): void {
    const dream = this.dream;
    if (!dream) return;
    if (this.busy) return;
    const director = this.director;
    if (director && !director.canClickLockedRoom()) return;
    const run = this.runToken;
    void this.runGame(async () => {
      await this.give(dream, { do: "openLockedRoom" });
      if (run !== this.runToken) return;
      director?.roomOpened();
      if (dream.snapshot.outcome) director?.gameOver();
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
      this.lucidityDial.update(snapshot);
      syncMood(this.audio, snapshot);
    }
  }

  private async runGame(work: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    const run = this.runToken;
    this.busy = true;
    this.board.busy = true;
    this.syncBoard();
    try {
      await work();
    } catch (error) {
      // A run that was left/aborted can reject (e.g. the engine refuses a
      // non-cancelable choice that dispose() answered null). That is expected
      // teardown, not a failure worth logging or flashing into a new run.
      if (run !== this.runToken) return;
      console.error("Lucid Dreaming flow failed", error);
      this.board.flashCaption("The dream flickered. Check the console for details.", 5000);
    } finally {
      // Never clear/re-sync a newer run's busy state or board.
      if (run === this.runToken) {
        this.busy = false;
        this.board.busy = false;
        this.syncBoard();
      }
    }
  }

  private clearTouchArm(): void {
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

  private commitTouchDrag(): void {
    const drag = this.touchDrag;
    this.touchDrag = null;
    if (!drag || drag.cardId !== this.armedCardId) return;
    this.suppressTouchClickUntil = performance.now() + 350;
    this.clearTouchArm();
    this.touchDrag = { ...drag, committed: true };
    this.handleCardClick(drag.cardId, false);
  }

  /**
   * First touch lifts the card and opens its full text in a bottom sheet. The
   * sheet's button commits; so do a second tap or an upward flick on the card.
   * It stays until the player acts: reading speed is not ours to guess. Mouse
   * and keyboard keep their single-action behaviour.
   */
  private armTouchCard(cardId: string, sheet: TouchSheet): void {
    this.clearTouchArm();
    const element = this.board.elementFor(cardId);
    if (!element) return;
    element.classList.add("is-touch-armed", "is-inspected");
    this.armedCardId = cardId;
    this.sheetOpenedAt = performance.now();

    const peek = document.createElement("div");
    peek.id = "touch-peek";
    peek.className = "touch-peek";
    peek.setAttribute("role", "group");
    peek.setAttribute("aria-label", sheet.title);
    peek.innerHTML =
      '<div class="touch-peek__body" role="status" aria-live="polite">' +
      `<span class="touch-peek__eyebrow">${escapeHtml(sheet.eyebrow)}</span>` +
      `<strong class="touch-peek__title">${escapeHtml(sheet.title)}</strong>` +
      `<p class="touch-peek__text">${escapeHtml(sheet.text)}</p>` +
      (sheet.delta
        ? `<p class="touch-peek__delta" data-contest-delta-note>${escapeHtml(sheet.delta)}</p>`
        : "") +
      (sheet.hint ? `<p class="touch-peek__hint">${escapeHtml(sheet.hint)}</p>` : "") +
      "</div>" +
      '<div class="touch-peek__actions">' +
      '<button type="button" class="ghost" data-sheet="close">Close</button>' +
      (sheet.action
        ? `<button type="button" class="go" data-sheet="commit">${escapeHtml(sheet.action)}</button>`
        : "") +
      "</div>";
    peek.addEventListener("click", (event) => {
      const button =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-sheet]")
          : null;
      if (!button || performance.now() - this.sheetOpenedAt < SHEET_GUARD_MS) return;
      this.clearTouchArm();
      if (button.dataset.sheet === "commit") this.handleCardClick(cardId, false);
    });
    byId("wrap").appendChild(peek);
    this.touchPeek = peek;
  }

  private armTouchFor(cardId: string, snapshot: DreamSnapshot): boolean {
    const card = snapshot.cards[cardId];
    const actor = snapshot.actors.find((item) => item.id === cardId);
    const base = {
      title: actor?.name ?? card?.name ?? "Card",
      text:
        actor?.text ??
        (card?.kind === "loc" ? `${card.text} Draw ${card.draw ?? 0}.` : (card?.text ?? "")),
    };
    if (this.board.selectionIds?.has(cardId)) {
      this.armTouchCard(cardId, {
        ...base,
        eyebrow: this.board.selectionTitle ?? "Choose a card",
        hint: `Flick up or tap again to choose.${
          this.host?.canCancelSelection ? " Tap an empty space to cancel." : ""
        }`,
        delta: this.touchDeltaFor(cardId, snapshot),
        action: "Choose",
      });
      return true;
    }
    if (actor) {
      const kind = actor.kind === "ally" ? "Ally" : "Ability";
      const ready = actor.rest === 0 && actor.playable && this.board.selectionIds === null;
      this.armTouchCard(cardId, {
        ...base,
        eyebrow:
          actor.rest > 0
            ? `${kind} · resting, ${actor.rest === 1 ? "wakes next turn" : `wakes in ${actor.rest} turns`}`
            : ready || this.board.selectionIds !== null
              ? kind
              : `${kind} · not now: ${actor.whyNot ?? "nothing to do"}`,
        hint: ready
          ? "Tap again to play. Flick up works too. Tap another card to read it instead."
          : "",
        action: ready ? "Play" : null,
      });
      return true;
    }
    const { zones } = snapshot;
    const faceUp =
      zones.scene.includes(cardId) || zones.activeLocation === cardId || zones.held === cardId;
    if (!card || !faceUp) return false;
    const statuses = cardStatuses(card);
    this.armTouchCard(cardId, {
      ...base,
      eyebrow: [
        cardId === zones.held && cardId !== zones.activeLocation ? "Held location" : KIND_NAMES[card.kind],
        ...(card.kind === "loc" ? [] : [`weight ${card.v}`]),
        ...statuses,
      ].join(" · "),
      hint: "",
      action: null,
    });
    return true;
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
    const dream = this.dream;
    if (!dream) return;
    if (touch && (this.touchDrag?.committed || performance.now() < this.suppressTouchClickUntil)) {
      return;
    }
    const run = this.runToken;
    const host = this.host;
    const director = this.director;
    const snapshot = dream.snapshot;
    const selection = this.board.selectionIds;
    const candidate = selection?.has(cardId) ?? false;
    const actor = snapshot.actors.find((item) => item.id === cardId);
    // Strict tutorial steps skip the first-touch inspection so a single
    // click/tap acts immediately on allowed targets. Free play and standard
    // games keep the normal touch-drag/peek UX untouched.
    const strictTutorial = Boolean(director?.active && director.currentStep?.strictGate);
    // Any face-up card can be read by touch, whether or not it can act now:
    // the board itself is too small to print every rule.
    const canArm = touch && !strictTutorial && (selection !== null || !this.busy);
    const commits =
      selection !== null ? candidate : Boolean(actor && actor.rest === 0 && actor.playable);
    if (canArm) {
      const again = this.armedCardId === cardId;
      if (again) {
        this.clearTouchArm();
        // Tapping a card that is only being read puts it back down.
        if (!commits) return;
      } else if (this.armTouchFor(cardId, snapshot)) {
        return;
      } else {
        this.clearTouchArm();
      }
    } else if (this.armedCardId !== null) {
      this.clearTouchArm();
    }
    // An open board picker consumes every card click: the host decides whether
    // it is an allowed pick, an off-target nudge, or a normal click.
    if (host?.handleCardClick(cardId)) return;
    if (this.busy) return;

    if (actor) {
      // Strict tutorial gating: a disallowed actor nudges the coach and never
      // starts a play (so no cost, rest, prompt or trigger happens).
      if (director && !director.canClickActor(actor.id)) return;
      if (actor.rest > 0) {
        this.refuse("It is resting.", 1800);
        return;
      }
      if (!actor.playable) {
        this.refuse(`Not now: ${actor.whyNot ?? "nothing to do right now"}`, 2600);
        return;
      }
      this.board.setTargetingActor(actor.id);
      void this.runGame(async () => {
        try {
          await this.give(dream, { do: "play", actor: actor.id });
        } finally {
          // The targeting arc belongs to the play flow; clear it when the
          // flow settles (or fails), unless a newer run has taken over.
          if (run === this.runToken) this.board.setTargetingActor(null);
        }
        // ACTOR_PLAYED fires only after play() resolved successfully: if the
        // await above rejects, this trigger is never reached. Steps 3/5/6/8/9
        // therefore stay active while their pickers are open.
        if (run !== this.runToken) return;
        director?.actorPlayed(actor.id);
        if (dream.snapshot.outcome) director?.gameOver();
      });
      return;
    }

    // Non-actor cards (scene/location preview, piles, locked room) are gated
    // only in strict tutorial steps; disallowed clicks nudge and open nothing.
    // Free play/inactive allow everything and never nudge.
    if (director && !director.canPickCard(cardId)) return;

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
      const timeLoop = zones.scene.includes(terrorCardId("timeloop"));
      dialogs.showPile(snapshot, "lockedRoom", {
        onClose: () => this.audio.resyncSubconscious(),
        // Phones have no room for the board button, so the pile offers it too.
        action: snapshot.lockedRoomOpened
          ? undefined
          : {
              label: "Open the locked room",
              note: timeLoop
                ? "Time Loop keeps the room shut."
                : "Opening it, once per dream, moves these cards into the scene and refreshes 1 ability.",
              disabled: timeLoop,
              run: () => this.handleOpenRoom(),
            },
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
    if (!this.dream || dialogs.hasPendingDialog()) return;
    const snapshot = this.dream.snapshot;
    dialogs.showJournal(snapshot, () => {
      if (snapshot.outcome) {
        // Returning from the journal reopens the ending sheet; the wake
        // ceremony (and its chime) only plays once per finished dream.
        void this.showEnd(this.dream?.snapshot ?? snapshot, { ceremony: false });
      } else hideVeil();
    });
  }

  /**
   * Tutorial completion (any game over, including a defeat by YOUR WORST FEAR): persist
   * the completion flag, finish the director if the host has not already done
   * so, and strip every tutorial artifact before the waking screen. Idempotent:
   * returning from the journal re-enters showEnd with the tutorial variant.
   */
  private completeTutorial(): void {
    try {
      localStorage.setItem(TUTORIAL_COMPLETED_KEY, "1");
    } catch {
      // Private mode / disabled storage: the run still completes normally.
    }
    const director = this.director;
    if (director && director.active) {
      // Any ending completes the tutorial; GAME_OVER is the scripted trigger,
      // complete() is the out-of-band fallback (e.g. a non-Step-14 outcome).
      if (!director.gameOver()) director.complete();
    }
    const overlay = this.overlay;
    const host = this.host;
    this.overlay = null;
    this.host = null;
    this.director = null;
    this.offDirector?.();
    this.offDirector = null;
    overlay?.destroy();
    host?.dispose();
    this.clearTouchArm();
    this.board.setTargetingActor(null);
    this.clearTutorialDom();
  }

  private async showEnd(
    snapshot: DreamSnapshot,
    options: { ceremony?: boolean } = {},
  ): Promise<void> {
    const run = ++this.endingRun;
    const tutorial = this.tutorialRun;
    if (tutorial) this.completeTutorial();
    const { campaignRun } = this;
    // Kept before the ceremony, so closing the page during it loses nothing.
    if (campaignRun && !campaignRun.story) {
      const { patient } = campaignRun;
      const carried = Object.values(snapshot.cards).find((card) => card.carried)?.id;
      const waking = howItWent(snapshot, patient, carried);
      campaignRun.story = { patient, waking, note: this.campaign.recordWaking(patient, waking.outcome) };
    }
    const withCeremony = options.ceremony !== false;
    if (withCeremony) {
      dialogs.abortOpenDialog();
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
    if (tutorial) {
      // Standard Waking Score & Contest Breakdown with tutorial-tailored CTAs.
      // The dream/snapshot stays available so "Read the dream journal" can
      // reopen this exact tutorial ending without re-running the ceremony.
      dialogs.showEnd(
        snapshot,
        {
          onJournal: () => {
            this.audio.playSfx("ui_click");
            this.openJournal();
          },
          onStartReal: () => {
            this.audio.playSfx("ui_click");
            this.startRealFromTutorial();
          },
          onReplayTutorial: () => {
            this.audio.playSfx("ui_click");
            this.startTutorial(this.tutorialFor);
          },
          onMainMenu: () => {
            this.audio.playSfx("ui_click");
            this.showSetup(true);
          },
        },
        { wakingPose: wakingPoseFor(snapshot), variant: "tutorial" },
      );
      return;
    }
    if (campaignRun?.story) {
      const { story } = campaignRun;
      const { patient, waking: { outcome, scene } } = story;
      const neverPractised = outcome !== "bright" && !isTutorialCompleted(byId("app"));
      dialogs.showEnd(
        snapshot,
        {
          onReturnToTown: () => {
            this.audio.playSfx("ui_click");
            this.returnToTown(patient, scene);
          },
          onRetryDream:
            outcome === "bright"
              ? undefined
              : () => {
                  this.audio.playSfx("ui_click");
                  void this.startCampaignDream(patient);
                },
          onPractise: neverPractised
            ? () => {
                this.audio.playSfx("ui_click");
                this.startTutorial(patient);
              }
            : undefined,
          onJournal: () => {
            this.audio.playSfx("ui_click");
            this.openJournal();
          },
        },
        { wakingPose: wakingPoseFor(snapshot), variant: "campaign", story },
      );
      return;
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
