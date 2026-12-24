import type { PatientId } from "../game/campaign/story";
import { wakingOutcome, type DreamCue, type DreamSnapshot, type ScoreView, type WakingScore } from "../game/types";
import { AmbienceMixer, type AmbienceMix } from "./ambience";
import {
  CAMPAIGN_LOOP_SECONDS,
  LOOP_LEAD_S,
  campaignLoopKey,
  campaignTrackUrl,
  campaignWakingKey,
  dreamTrack,
  isCampaignLoop,
  type CampaignLoopKey,
  type CampaignTrackKey,
} from "./campaign-audio";
import {
  AWAKEN_SWEEP,
  SUBCONSCIOUS_TARGETS,
  buildAudioGraph,
  createWhiteNoiseBuffer,
  isSubmergedLocation,
  playProceduralName,
  proceduralForCue,
  type ProceduralName,
  type SubconsciousMode,
} from "./dream-audio-engine";
import {
  DreamSynth,
  whooshForCue,
  type ChimeTone,
  type DreamSynthSide,
} from "./dream-synth";
import {
  expansionTrackUrl,
  expansionWakingTrackKey,
  hasExpansionMusic,
  selectExpansionTrack,
  type ExpansionTrackKey,
} from "./expansion-audio";
import { urlToArrayBuffer } from "./data-url";
import { musicUrl, sfxUrl, type MusicMood, type SfxKey } from "./sound-assets";
import { computeStemMix, StemMixer, type SceneActorBalance } from "./stem-mixer";
import {
  loadStudioManifest,
  type StingerKey,
  type StudioManifest,
} from "./studio-assets";
import { FOLEY_KEYS, foleyForActor, foleyForCue, foleyUrl, hasOwnVoice, type Foley, type FoleyKey } from "./foley";
import type { SoundSettings, VolumeKind, Volumes } from "./volume";

export {
  AWAKEN_SWEEP,
  PROCEDURAL_NAMES,
  PROCEDURAL_SPEC,
  SUBMERGED_LOCATIONS,
  SUBCONSCIOUS_TARGETS,
  isSubmergedLocation,
  proceduralForCue,
} from "./dream-audio-engine";
export type { ProceduralName, SubconsciousMode } from "./dream-audio-engine";
export {
  BONUS_CHIME_FREQUENCIES,
  RANK_CHIME,
  SCORE_CHIME,
  SYNTH_COOLDOWN_MS,
  WHOOSH_SPEC,
  normalizeSynthSide,
  rankChimeFrequency,
  whooshForCue,
  whooshPitch,
} from "./dream-synth";
export type { ChimeTone, DreamSynthSide, NormalizedSynthSide } from "./dream-synth";

const BGM_VOLUME = 0.44;
const SFX_VOLUME = 0.46;
const AMBIENCE_VOLUME = 0.38;
const MP3_LOOP_TRIM_S = 0.05;
const FADE_OUT_S = 0.9;
const FADE_IN_S = 1.1;

/**
 * Selects a single active music mood from bright vs dark score with gentle
 * hysteresis so two different songs never overlap or ping-pong on small ties.
 */
export function selectMusicMood(
  score: Pick<ScoreView, "bright" | "dark">,
  current: MusicMood = "neutral",
): MusicMood {
  const delta = score.bright - score.dark;
  if (delta >= 4) return "bright";
  if (delta <= -4) return "dark";
  if (Math.abs(delta) <= 2) return "neutral";
  return current;
}

export function sfxForCue(cue: DreamCue): { key: SfxKey; gain?: number } | null {
  switch (cue.kind) {
    case "fightPush":
      return { key: "ability_fight" };
    case "makePeaceZero":
      return { key: "ability_make_peace" };
    case "embraceGlow":
      return { key: "ability_embrace" };
    case "collapseCrumble":
      return { key: "ability_collapse" };
    case "runWind":
      return { key: "ability_run" };
    case "helpLink":
      return { key: "ability_help" };
    case "recruitValFade":
      return { key: "ability_recruit" };
    case "abilityRefresh":
      return { key: "ability_refresh" };
    case "imagTransmute":
      return { key: "power_imag" };
    case "toyZero":
      return { key: "power_toy" };
    case "angelBanish":
      return { key: "power_angel" };
    case "petReturn":
      return { key: "power_pet" };
    case "deckShuffle":
      return { key: "deck_shuffle" };
    case "unlockRoom":
      return { key: "unlock_room" };
    case "fearEnter":
      return { key: "fear_enter", gain: 0.72 + Math.min(2, Math.max(0, cue.appearances - 1)) * 0.1 };
    case "fearCrumble":
      return { key: "fear_crumble" };
    case "fearEscape":
      return { key: "fear_escape" };
    case "nightmareJolt":
      return { key: "nightmare_jolt" };
    case "heavenShield":
      return { key: "heaven_shield" };
    case "partnerDrain":
      return { key: "enemy_partner" };
    case "bossSlam":
      return { key: "enemy_boss" };
    case "exLock":
      return { key: "enemy_ex" };
    case "darkSinge":
      return { key: "enemy_dark_singe" };
    case "enemyShove":
      return { key: "enemy_shove" };
    case "cardDeal":
      return { key: "card_deal", gain: 0.45 };
    case "locationArrive":
      return {
        key:
          cue.tone === "b"
            ? "location_bright"
            : cue.tone === "d"
              ? "location_dark"
              : "location_uncertain",
      };
    case "challengeReveal":
      return { key: "ability_challenge" };
    case "upgradeChosen":
      return { key: "upgrade_pick" };
    case "turnEnd":
      return { key: "turn_end", gain: 0.62 };
    case "dentistPullFront":
      return { key: "deck_shuffle" };
    case "devilSummonTop":
      return { key: "fear_enter" };
    case "momTuckBottom":
      return { key: "card_deal" };
    case "mateSplitLocations":
      return { key: "card_deal" };
    case "bullyYankEnemy":
      return { key: "enemy_shove" };
    case "hearthSweep":
      return { key: "location_bright" };
    case "sunbeamDissolve":
      return { key: "power_angel" };
    case "memoryFade":
      return { key: "enemy_dark_singe" };
    case "toneShift":
      return {
        key:
          cue.meta.tone === "b"
            ? "location_bright"
            : cue.meta.tone === "d"
              ? "location_dark"
              : "location_uncertain",
      };
    case "workDrain":
      return { key: "enemy_partner" };
    case "bffEchoTether":
      return { key: "upgrade_pick" };
    case "hellEscalationFlip":
      return { key: "card_deal" };
  }
}

/** Active location's contentId (e.g. "grave"), or null when no place is active. */
export function activeLocationContentId(
  snapshot: Pick<DreamSnapshot, "zones" | "cards">,
): string | null {
  const active = snapshot.zones.activeLocation;
  if (!active) return null;
  return snapshot.cards[active]?.contentId ?? null;
}

/** Tracks that play one at a time and hand over with a fade: the expansion's and the campaign's. */
type LoopKey = ExpansionTrackKey | CampaignLoopKey;

export type SoundtrackMode = "base" | "expansion" | "campaign";

interface TrackChannel<K extends string> {
  key: K;
  gain: GainNode;
  source: AudioBufferSourceNode;
}

interface ChannelSlot<K extends string> {
  channel: TrackChannel<K> | null;
  fadeTimer: number | null;
  fadeResolve: (() => void) | null;
  loadingKey: K | null;
  gen: number;
  buffers: Map<K, AudioBuffer>;
  loading: Map<K, Promise<AudioBuffer | null>>;
  resolveUrl: (key: K) => string | null;
  load: (ctx: AudioContext, key: K) => Promise<AudioBuffer | null>;
  isAllowed: () => boolean;
  onBeforeStart: () => void;
}

function createChannelSlot<K extends string>(
  resolveUrl: (key: K) => string | null,
  load: (ctx: AudioContext, key: K) => Promise<AudioBuffer | null>,
  isAllowed: () => boolean,
  onBeforeStart: () => void,
): ChannelSlot<K> {
  return {
    channel: null,
    fadeTimer: null,
    fadeResolve: null,
    loadingKey: null,
    gen: 0,
    buffers: new Map<K, AudioBuffer>(),
    loading: new Map<K, Promise<AudioBuffer | null>>(),
    resolveUrl,
    load,
    isAllowed,
    onBeforeStart,
  };
}

/**
 * Browser Web Audio engine for Lucid Dreaming:
 * - Plays strictly ONE Lyria piano/violin loop at a time, fading out completely
 *   before fading in a new mood so tracks never overlap or clash
 * - Plays 35 warm felt-piano and muted-violin SFX with zero external requests
 * - Routes BGM through a low-pass "subconscious" filter + stereo panner
 *   (lucid / submerged / awakening sweep) and schedules zero-asset micro-synths
 * - Unlocks cleanly on the first user gesture and fails silently in headless tests
 */
export class DreamAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private proceduralBus: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private synth: DreamSynth | null = null;
  private get activeChannel(): TrackChannel<MusicMood> | null {
    return this.bgmSlot.channel;
  }

  private readonly bgmSlot: ChannelSlot<MusicMood> = createChannelSlot(
    musicUrl,
    (ctx, key) => this.loadBgm(ctx, key),
    () => !this.wakingActive && !this.isLoopAudioActive(),
    () => {
      this.stopSlotChannel(this.expSlot);
    },
  );
  private readonly expSlot: ChannelSlot<LoopKey> = createChannelSlot(
    (key) => (isCampaignLoop(key) ? campaignTrackUrl(key) : expansionTrackUrl(key, this.preferWave2Music)),
    (ctx, key) => this.loadExpTrack(ctx, key),
    () => !this.wakingActive && this.isLoopAudioActive(),
    () => {
      if (this.stemMixer) {
        this.stemMixer.stop();
        this.stemMixer = null;
        this.stemBooted = false;
      }
      this.stopSlotChannel(this.bgmSlot);
    },
  );
  private soundtrackMode: SoundtrackMode = "base";
  private preferWave2Music = false;
  private targetExpTrack: ExpansionTrackKey = "exp_core";
  private campaignTrack: CampaignTrackKey = "town";
  /** Whose dream is being played, if any. */
  private dreamer: PatientId | null = null;
  private ambience: AmbienceMix = {};
  private ambienceMixer: AmbienceMixer | null = null;
  private ambienceBus: GainNode | null = null;
  /** Where the ambience joins the shared output chain. */
  private chainEntry: AudioNode | null = null;
  /** The same, past the filter that muffles dark turns. */
  private chainTail: AudioNode | null = null;
  /** Effects that keep their edge while everything else is muffled. */
  private closeBus: GainNode | null = null;
  private readonly foleyBuffers = new Map<FoleyKey, Promise<AudioBuffer | null>>();
  /** When each delayed effect begins. */
  private readonly upcoming = new Map<AudioBufferSourceNode, number>();
  private readonly volumes: Volumes = { music: 1, ambience: 1, effects: 1 };
  private cachedManifest: StudioManifest | null = null;
  private unlocked = false;
  private disposed = false;
  private targetMood: MusicMood = "neutral";
  private lastScore: Pick<ScoreView, "bright" | "dark"> = { bright: 0, dark: 0 };
  private lastSceneBalance: SceneActorBalance | undefined = undefined;
  private stemMixer: StemMixer | null = null;
  private stemBooted = false;
  private stingerBuffers = new Map<StingerKey, AudioBuffer>();
  private stingerLoading = new Map<StingerKey, Promise<AudioBuffer | null>>();
  private pendingStingers: Readonly<Record<StingerKey, { url: string }>> | null = null;
  private activeStinger: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private stingerGen = 0;
  private wakingActive = false;
  private stingerIdleId: number | null = null;
  private stingerTimerId: number | null = null;
  private muteSuspendTimer: number | null = null;
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private sfxLoading = new Map<SfxKey, Promise<AudioBuffer | null>>();
  private muted = false;
  private lastRefreshSfxAt = 0;
  /** Desired low-pass state; remembered before the lazy AudioContext exists. */
  private subconsciousMode: SubconsciousMode = "lucid";
  private appliedSubconsciousMode: SubconsciousMode | null = null;
  /** Dark-turn resolution submerges the music until the summary/finish. */
  private darkTurn = false;
  private locationSubmerged = false;
  /** undefined = no location context has ever been reported yet. */
  private locationContext: string | null | undefined = undefined;
  private readonly onUnlock: (() => void) | null = null;

  /** A hidden tab stays silent: cues that play out behind it are dropped, not queued. */
  private isTabHidden(): boolean {
    return typeof document !== "undefined" && document.hidden;
  }

  private resumeIfNeeded(ctx: AudioContext): void {
    if (this.isTabHidden()) return;
    const state = ctx.state as string;
    if (state !== "running" && state !== "closed") {
      void ctx.resume?.().catch(() => {});
    }
  }

  private readonly onVisibilityChange = (): void => {
    if (this.disposed || !this.ctx || typeof document === "undefined") return;
    if (document.hidden) {
      // Not only a running one: a resume that is still pending must not land later.
      if (this.ctx.state !== "closed") {
        void this.ctx.suspend?.().catch(() => {});
      }
    } else if (!this.muted) {
      this.resumeIfNeeded(this.ctx);
    }
  };

  constructor(private readonly silent = false, settings?: SoundSettings) {
    if (settings) {
      Object.assign(this.volumes, settings.volumes);
      this.muted = settings.muted;
    }
    if (silent || typeof window === "undefined" || typeof document === "undefined") return;
    const unlock = () => {
      // Turning the sound on is a gesture too, so a muted game starts nothing before it.
      if (!this.muted) this.ensureStarted();
      this.removeUnlockListeners();
    };
    this.onUnlock = unlock;
    document.addEventListener("pointerdown", unlock, { passive: true });
    document.addEventListener("keydown", unlock, { passive: true });
    document.addEventListener("visibilitychange", this.onVisibilityChange);
  }

  private removeUnlockListeners(): void {
    if (!this.onUnlock || typeof document === "undefined") return;
    document.removeEventListener("pointerdown", this.onUnlock);
    document.removeEventListener("keydown", this.onUnlock);
  }

  get isMuted(): boolean {
    return this.muted;
  }

  get currentMood(): MusicMood {
    return this.targetMood;
  }

  get currentSoundtrackMode(): SoundtrackMode {
    return this.soundtrackMode;
  }

  get currentCampaignTrack(): CampaignTrackKey {
    return this.campaignTrack;
  }

  get currentAmbience(): AmbienceMix {
    return this.ambience;
  }

  get soundSettings(): SoundSettings {
    return { volumes: { ...this.volumes }, muted: this.muted };
  }

  setVolume(kind: VolumeKind, value: number): void {
    this.volumes[kind] = Math.max(0, Math.min(1, value));
    const buses: Record<VolumeKind, readonly (readonly [GainNode | null, number])[]> = {
      music: [[this.bgmBus, BGM_VOLUME]],
      ambience: [[this.ambienceBus, AMBIENCE_VOLUME]],
      effects: [[this.sfxBus, SFX_VOLUME], [this.closeBus, SFX_VOLUME], [this.proceduralBus, 1]],
    };
    for (const [bus, full] of buses[kind]) {
      if (bus && this.ctx) bus.gain.setTargetAtTime(full * this.volumes[kind], this.ctx.currentTime, 0.03);
    }
  }

  get currentExpansionTrack(): ExpansionTrackKey {
    return this.targetExpTrack;
  }

  /** The low-pass state the engine is aiming for ("lucid" | "submerged"). */
  get currentSubconsciousMode(): SubconsciousMode {
    return this.subconsciousMode;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.disposed) return this.muted;
    if (this.muted) {
      if (this.ctx && this.master) {
        if (this.muteSuspendTimer !== null) {
          window.clearTimeout(this.muteSuspendTimer);
          this.muteSuspendTimer = null;
        }
        const now = this.ctx.currentTime;
        const currentGain = this.master.gain.value;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setValueAtTime(currentGain, now);
        this.master.gain.linearRampToValueAtTime(0, now + 0.14);
        const ctx = this.ctx;
        this.muteSuspendTimer = window.setTimeout(() => {
          this.muteSuspendTimer = null;
          if (this.muted && !this.disposed && this.ctx === ctx && ctx.state !== "closed") {
            void ctx.suspend?.().catch(() => {});
          }
        }, 160);
      }
      return this.muted;
    }

    if (this.muteSuspendTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.muteSuspendTimer);
      this.muteSuspendTimer = null;
    }
    this.ensureStarted();
    if (this.ctx) this.resumeIfNeeded(this.ctx);
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      const currentGain = this.master.gain.value;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(currentGain, now);
      this.master.gain.linearRampToValueAtTime(1, now + 0.14);
    }
    // A mode requested while muted was remembered, not applied; catch up now.
    this.applySubconsciousMode();
    this.applyAmbience();
    return this.muted;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.removeUnlockListeners();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
    }
    if (typeof window !== "undefined") {
      if (this.muteSuspendTimer !== null) {
        window.clearTimeout(this.muteSuspendTimer);
        this.muteSuspendTimer = null;
      }
      if (this.stingerIdleId !== null) {
        (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(
          this.stingerIdleId,
        );
        this.stingerIdleId = null;
      }
      if (this.stingerTimerId !== null) {
        window.clearTimeout(this.stingerTimerId);
        this.stingerTimerId = null;
      }
    }
    this.cancelSlot(this.bgmSlot);
    this.cancelSlot(this.expSlot);
    this.wakingActive = false;
    this.stopActiveStinger();
    this.stemMixer?.stop();
    this.stemMixer = null;
    this.stemBooted = false;
    this.ambienceMixer?.stop();
    this.ambienceMixer = null;
    this.cachedManifest = null;
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.bgmBus = null;
    this.sfxBus = null;
    this.proceduralBus = null;
    this.ambienceBus = null;
    this.closeBus = null;
    this.chainEntry = null;
    this.chainTail = null;
    this.foleyBuffers.clear();
    this.upcoming.clear();
    this.filter = null;
    this.noiseBuffer = null;
    this.synth = null;
    this.pendingStingers = null;
    if (ctx && ctx.state !== "closed") {
      try {
        void ctx.close?.().catch(() => {});
      } catch {
        // Context already closed or mocked without close().
      }
    }
  }

  private isLoopAudioActive(): boolean {
    return this.soundtrackMode === "campaign" || (this.soundtrackMode === "expansion" && hasExpansionMusic());
  }

  private get targetLoop(): LoopKey {
    return this.soundtrackMode === "campaign" ? campaignLoopKey(this.campaignTrack) : this.targetExpTrack;
  }

  // ── Campaign ───────────────────────────────────────────────────────────────

  /** The town, a talk or the ending: fades over from whatever plays now. */
  playCampaign(track: CampaignTrackKey): void {
    if (track !== this.campaignTrack) this.hushUpcoming();
    this.dreamer = null;
    this.startCampaignTrack(track);
  }

  /** A patient's dream; `updateDreamMood` moves its music along with the score. */
  playPatientDream(patient: PatientId): void {
    this.hushUpcoming();
    this.dreamer = patient;
    this.startCampaignTrack(`${patient}_core`);
  }

  get currentDreamer(): PatientId | null {
    return this.dreamer;
  }

  updateDreamMood(
    score: Pick<ScoreView, "bright" | "dark">,
    fearIsHere: boolean,
    locationContentId: string | null,
  ): void {
    if (!this.dreamer || this.wakingActive) return;
    this.lastScore = score;
    this.setLocationContext(locationContentId);
    const track = dreamTrack(this.dreamer, score, fearIsHere, this.campaignTrack);
    if (track !== this.campaignTrack) this.startCampaignTrack(track);
  }

  private startCampaignTrack(track: CampaignTrackKey): void {
    const entered = this.soundtrackMode !== "campaign";
    this.campaignTrack = track;
    this.wakingActive = false;
    this.stopActiveStinger();
    if (entered) {
      this.setSoundtrackMode("campaign");
      this.warmFoley();
    } else if (this.unlocked) void this.transitionLoopTo(this.targetLoop);
    this.forgetOtherLoops();
  }

  /** Decoded music is large: only what this scene can still play stays in memory. */
  private forgetOtherLoops(): void {
    const campaign = this.soundtrackMode === "campaign";
    for (const key of this.expSlot.buffers.keys()) {
      const useful = campaign
        ? key === this.targetLoop || key === "campaign:town" || (this.dreamer !== null && key.startsWith(`campaign:${this.dreamer}_`))
        : !isCampaignLoop(key);
      if (!useful) this.expSlot.buffers.delete(key);
    }
  }

  /** The sounds of the place around the player. They glide to their new levels over `glideS` seconds. */
  setAmbience(mix: AmbienceMix, glideS?: number): void {
    // The board behind the waking screen still draws itself; its place has gone quiet.
    if (this.wakingActive && Object.keys(mix).length > 0) return;
    this.ambience = mix;
    this.applyAmbience(glideS);
  }

  private applyAmbience(glideS?: number): void {
    if (!this.unlocked || this.muted || this.disposed || !this.ctx || !this.chainEntry) return;
    if (!this.ambienceMixer) {
      if (Object.keys(this.ambience).length === 0) return;
      this.ambienceBus = this.ctx.createGain();
      this.ambienceBus.gain.value = AMBIENCE_VOLUME * this.volumes.ambience;
      this.ambienceBus.connect(this.chainEntry);
      this.ambienceMixer = new AmbienceMixer(this.ctx, this.ambienceBus);
    }
    this.ambienceMixer.set(this.ambience, glideS);
  }

  /**
   * Updates the adaptive BGM mood. The optional location contentId (e.g.
   * "grave", "hospital") also feeds the subconscious filter so existing
   * `updateMood(score)` callers/tests keep working unchanged.
   */
  updateMood(
    score: Pick<ScoreView, "bright" | "dark">,
    locationContentId?: string | null,
    sceneBalance?: SceneActorBalance,
  ): void {
    this.lastScore = score;
    this.lastSceneBalance = sceneBalance;
    const nextMood = selectMusicMood(score, this.targetMood);
    this.targetMood = nextMood;
    if (this.wakingActive) return;
    if (locationContentId !== undefined) this.setLocationContext(locationContentId);
    if (this.isLoopAudioActive()) return;
    if (this.stemMixer?.isActive) {
      this.stemMixer.setWeights(computeStemMix(score, sceneBalance));
    }
    if (this.unlocked && !this.stemMixer?.isActive && !this.stemBooted) {
      void this.transitionTo(nextMood);
    }
  }

  /**
   * Switches between Wave 1 (Shadows of the Subconscious) and Wave 2
   * (Architects of the Liminal, Lyria 4) expansion music loops and stingers.
   */
  setPreferWave2Music(prefer: boolean): void {
    if (this.preferWave2Music === prefer) return;
    this.preferWave2Music = prefer;
    this.expSlot.buffers.clear();
    this.expSlot.loading.clear();
    if (this.soundtrackMode === "expansion" && hasExpansionMusic()) {
      this.cancelSlot(this.expSlot);
      if (this.unlocked && !this.wakingActive) {
        void this.transitionLoopTo(this.targetExpTrack);
      }
    }
  }

  /**
   * Switches between the base Dream soundtrack, the expansion's and the
   * campaign's. Degrades gracefully to base music if no expansion audio tracks
   * are bundled.
   */
  setSoundtrackMode(mode: SoundtrackMode): void {
    if (this.soundtrackMode === mode) return;
    this.soundtrackMode = mode;
    if (mode !== "campaign") {
      this.dreamer = null;
      this.hushUpcoming();
      this.forgetOtherLoops();
    }
    if (mode !== "base") {
      this.targetExpTrack = "exp_core";
      if (!this.isLoopAudioActive()) return;
      this.leaveLoop();
      this.cancelSlot(this.bgmSlot);
      const stems = this.stemMixer;
      this.stemMixer = null;
      if (stems) this.stemBooted = false;
      if (stems && mode === "campaign") {
        stems.setWeights({ core: 0, bright: 0, dark: 0, tension: 0 }, 0.15);
        window.setTimeout(() => stems.stop(), 900);
      } else {
        stems?.stop();
      }
      if (this.wakingActive) return;
      if (this.unlocked) void this.transitionLoopTo(this.targetLoop);
      return;
    }

    this.leaveLoop();
    this.targetExpTrack = "exp_core";
    if (this.stemMixer?.isActive) {
      if (this.wakingActive) return;
      this.stemMixer.setWeights(computeStemMix(this.lastScore, this.lastSceneBalance));
    } else if (this.unlocked && !this.stemBooted && this.ctx) {
      // Boot even while a waking plays: bootMusic starts the stems silent then,
      // and the resetMood() that ends the waking raises them.
      void this.bootMusic(this.ctx);
    }
  }

  /**
   * Updates the adaptive expansion soundtrack (falling back to base mood music
   * whenever expansion tracks are not bundled).
   */
  updateExpansionMood(
    score: Pick<ScoreView, "bright" | "dark">,
    sceneThreat: boolean,
    locationContentId?: string | null,
  ): void {
    this.lastScore = score;
    const nextTrack = selectExpansionTrack(score, sceneThreat, this.targetExpTrack);
    this.targetExpTrack = nextTrack;
    if (!this.isLoopAudioActive()) {
      this.updateMood(score, locationContentId);
      return;
    }
    if (this.wakingActive) return;
    if (locationContentId !== undefined) this.setLocationContext(locationContentId);
    if (this.unlocked) void this.transitionLoopTo(nextTrack);
  }

  resetMood(): void {
    this.wakingActive = false;
    this.stopActiveStinger();
    this.lastScore = { bright: 0, dark: 0 };
    this.lastSceneBalance = undefined;
    this.targetExpTrack = "exp_core";
    const moodChanged = this.targetMood !== "neutral";
    this.targetMood = "neutral";
    if (this.isLoopAudioActive()) {
      if (this.unlocked) void this.transitionLoopTo(this.targetLoop);
      return;
    }
    if (this.stemMixer?.isActive) {
      this.stemMixer.setWeights(computeStemMix(this.lastScore));
    }
    if (
      this.unlocked &&
      !this.stemMixer?.isActive &&
      !this.stemBooted &&
      (moodChanged || !this.activeChannel)
    ) {
      void this.transitionTo("neutral");
    }
  }

  /**
   * Spec §4.1 subconscious low-pass state. Uses setTargetAtTime on both the
   * cutoff and Q. If the AudioContext does not exist yet the desired state is
   * remembered and applied when the graph is first built.
   */
  setSubconsciousMode(mode: SubconsciousMode): void {
    this.subconsciousMode = mode;
    if (this.silent || this.muted) return;
    this.applySubconsciousMode();
  }

  /**
   * Tells the filter which place is active: `grave` and `hospital` submerge
   * the music, everything else is lucid. Re-applied only when the active place
   * changes, so an awakenSweep (e.g. opening the locked room while in the
   * grave) is not cancelled by the very next render.
   */
  setLocationContext(contentId: string | null): void {
    if (contentId === this.locationContext) return;
    this.locationContext = contentId;
    this.locationSubmerged = isSubmergedLocation(contentId);
    this.applyDesiredSubconsciousMode();
  }

  /**
   * Dark-turn resolution submerges the music; the browser host clears this on
   * `summary` / `finished` (or App resets it for a new dream).
   */
  setDarkTurn(active: boolean): void {
    this.darkTurn = active;
    this.applyDesiredSubconsciousMode();
  }

  /**
   * Awakening sweep (unlockRoom / abilityRefresh): exponential 440 Hz → 20 kHz
   * over 0.55 s with Q returning to 0.7. Ends in the lucid state. Safe to call
   * before the AudioContext/filter exists.
   */
  awakenSweep(): void {
    this.subconsciousMode = "lucid";
    if (this.silent || this.muted) return;
    const ctx = this.ctx;
    const filter = this.filter;
    if (!ctx || !filter) return;
    try {
      const now = ctx.currentTime;
      filter.frequency.cancelScheduledValues(now);
      filter.frequency.setValueAtTime(AWAKEN_SWEEP.fromHz, now);
      filter.frequency.exponentialRampToValueAtTime(
        AWAKEN_SWEEP.toHz,
        now + AWAKEN_SWEEP.durationS,
      );
      const qNow =
        Number.isFinite(filter.Q.value) && filter.Q.value > 0
          ? filter.Q.value
          : AWAKEN_SWEEP.q;
      filter.Q.cancelScheduledValues(now);
      filter.Q.setValueAtTime(qNow, now);
      filter.Q.exponentialRampToValueAtTime(
        AWAKEN_SWEEP.q,
        now + AWAKEN_SWEEP.durationS,
      );
      this.appliedSubconsciousMode = "lucid";
    } catch {
      // Partial filter implementation: leave the current filter state alone.
    }
  }

  /** Clears all mood overrides (new dream, or a finished dream settling awake). */
  resetSubconscious(): void {
    this.darkTurn = false;
    this.locationSubmerged = false;
    this.locationContext = undefined;
    this.setSubconsciousMode("lucid");
  }

  /**
   * Re-evaluate the desired filter state from the remembered dark-turn and
   * location flags. Also updates the remembered mode while muted/silent.
   */
  resyncSubconscious(): void {
    this.applyDesiredSubconsciousMode();
  }

  /**
   * Plays one of the zero-asset micro-synths from spec §4.1. Also exposed for
   * T4's End-Turn fear hover (`playProcedural?.("fearHeartbeat")`) and T7's
   * peaceful wake (`playProcedural?.("wakingChime")`). Respects mute/silent and
   * never throws when Web Audio is missing.
   */
  playProcedural(name: ProceduralName): void {
    if (this.silent || this.muted || this.isTabHidden()) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || !this.proceduralBus) return;
      this.resumeIfNeeded(ctx);
      let noise = this.noiseBuffer;
      if (name === "deckShuffle" && !noise) {
        noise = createWhiteNoiseBuffer(ctx);
        this.noiseBuffer = noise;
      }
      playProceduralName(ctx, this.proceduralBus, name, noise);
    } catch {
      // A micro-synth is decorative; a broken audio API must never hit gameplay.
    }
  }

  // ── DreamSynth voices (VFX / tactile pass) ─────────────────────────────────
  //
  // Every voice below shares the existing lazy AudioContext, procedural bus
  // and master low-pass + limiter. They respect mute / silent (`?fast=1`) and
  // never throw; the boolean return only reports whether a voice was scheduled.

  /** Rank 1-10 triangle chime; dark uses the lower sawtooth variant. */
  playRankChime(rank: number, side: DreamSynthSide = "bright"): boolean {
    return this.withSynth((synth) => synth.playRankChime(rank, side));
  }

  /**
   * Generic chime alias: tone "bright" / "dark" plays the rank chime at `step`;
   * tone "score" treats `step` as a signed score and plays the score chime.
   */
  playChime(step: number, tone: ChimeTone = "bright"): boolean {
    return this.withSynth((synth) => synth.playChime(step, tone));
  }

  /** Three-note waking score chime: bright, dark, or the neutral tie. */
  playScoreChime(side: DreamSynthSide = "tie"): boolean {
    return this.withSynth((synth) => synth.playScoreChime(side));
  }

  /** One of the three rising +5 bonus chimes; `index` is 0, 1 or 2. */
  playBonusChime(index: number): boolean {
    return this.withSynth((synth) => synth.playBonusChime(index));
  }

  /** Band-pass white-noise whoosh on the shared 1 s buffer (flips / Run draws). */
  playWhoosh(pitchMultiplier = 1): boolean {
    return this.withSynth((synth) => synth.playWhoosh(pitchMultiplier));
  }

  /** Optional low-frequency fear dread bed; `stage` 1-3 scales gain and length. */
  playFearDread(stage = 1): boolean {
    return this.withSynth((synth) => synth.playFearDread(stage));
  }

  private withSynth(work: (synth: DreamSynth) => boolean): boolean {
    if (this.silent || this.muted || this.isTabHidden()) return false;
    try {
      const ctx = this.ensureContext();
      if (!ctx || !this.synth) return false;
      this.resumeIfNeeded(ctx);
      return work(this.synth);
    } catch {
      // A chime or whoosh is decorative; a broken audio API must never hit gameplay.
      return false;
    }
  }

  playSfx(key: SfxKey, gainScale = 1): void {
    if (this.silent || this.muted || this.isTabHidden()) return;
    if (key === "ability_refresh") {
      const nowMs = Date.now();
      if (nowMs - this.lastRefreshSfxAt < 260) return;
      this.lastRefreshSfxAt = nowMs;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    this.resumeIfNeeded(ctx);
    const cached = this.sfxBuffers.get(key);
    if (cached) {
      this.triggerBuffer(ctx, cached, gainScale);
      return;
    }
    void this.loadSfx(ctx, key).then((buffer) => {
      if (buffer && !this.disposed && !this.muted && !this.isTabHidden() && this.ctx === ctx) {
        this.triggerBuffer(ctx, buffer, gainScale);
      }
    });
  }

  /** One of the campaign's own effects. */
  playFoley(sound: Foley): void {
    if (this.silent || this.muted || this.isTabHidden()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.resumeIfNeeded(ctx);
    void this.loadFoley(ctx, sound.key).then((buffer) => {
      if (buffer && !this.disposed && !this.muted && !this.isTabHidden() && this.ctx === ctx) {
        this.triggerBuffer(ctx, buffer, sound.gain ?? 1, sound);
      }
    });
  }

  private loadFoley(ctx: AudioContext, key: FoleyKey): Promise<AudioBuffer | null> {
    const known = this.foleyBuffers.get(key);
    if (known) return known;
    const url = foleyUrl(key);
    if (!url) return Promise.resolve(null);
    const pending = urlToArrayBuffer(url)
      .then((raw) => ctx.decodeAudioData(raw))
      .catch(() => {
        this.foleyBuffers.delete(key);
        return null;
      });
    this.foleyBuffers.set(key, pending);
    return pending;
  }

  /** Decodes the effects one after the other, so the first footstep is not late. */
  private warmFoley(): void {
    const { ctx } = this;
    if (!ctx || !this.unlocked || this.muted) return;
    void (async () => {
      for (const key of FOLEY_KEYS) {
        if (this.ctx !== ctx || this.soundtrackMode !== "campaign") return;
        await this.loadFoley(ctx, key);
      }
    })();
  }

  /** The player moved on: sounds that were still to come belong to the scene before. */
  private hushUpcoming(): void {
    const now = this.ctx?.currentTime ?? 0;
    for (const [source, start] of this.upcoming) if (start > now) source.stop();
    this.upcoming.clear();
  }

  /** A card lights up because it is about to act; a patient's own cards then use their own voice. */
  playActor(snapshot: DreamSnapshot, cardId: string): void {
    const own = foleyForActor(snapshot, cardId);
    if (own) this.playFoley(own);
  }

  /** `actor` is the card in the light, if any. */
  playCue(cue: DreamCue, snapshot?: DreamSnapshot, actor: string | null = null): void {
    // Mood triggers (spec §4.1): the low-pass dives during the dark resolution
    // and reopens on unlockRoom / abilityRefresh.
    if (cue.kind === "turnEnd") {
      let darkResolve = true;
      if (snapshot) {
        darkResolve =
          (activeLocationContentId(snapshot) !== "heaven" || snapshot.locationTextBlanked === true) &&
          snapshot.zones.scene.some((id) => {
            const kind = snapshot.cards[id]?.kind;
            return kind === "dmem" || kind === "enemy" || kind === "terror";
          });
      }
      this.setDarkTurn(darkResolve);
    }
    if (cue.kind === "unlockRoom" || cue.kind === "abilityRefresh") this.awakenSweep();
    const mapped = sfxForCue(cue);
    // Next to a voice of its own, the sound a card shares with others steps back.
    const share = snapshot && hasOwnVoice(snapshot, actor) ? 0.55 : 1;
    if (mapped) this.playSfx(mapped.key, (mapped.gain ?? 1) * share);
    const own = snapshot && foleyForCue(cue, snapshot, actor);
    if (own) this.playFoley(own);
    for (const name of proceduralForCue(cue)) this.playProcedural(name);
    // Run draws and obvious face-up reveals get a band-pass noise whoosh.
    // Board flip callbacks share the "whoosh" cooldown, so a render + cue for
    // the same flip collapses into one sound.
    const whoosh = whooshForCue(cue);
    if (whoosh !== null) this.playWhoosh(whoosh);
  }

  private stopActiveStinger(): void {
    this.stingerGen += 1;
    const active = this.activeStinger;
    this.activeStinger = null;
    if (!active) return;
    try {
      active.source.stop();
    } catch {
      // Source may already be stopped.
    }
    try {
      active.source.disconnect();
      active.gain.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  private startStinger(ctx: AudioContext, buffer: AudioBuffer, gainScale: number): void {
    if (!this.bgmBus) return;
    const active = this.activeStinger;
    this.activeStinger = null;
    if (active) {
      try {
        active.source.stop();
      } catch {
        // Source may already be stopped.
      }
      try {
        active.source.disconnect();
        active.gain.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    // Waking is music, so it follows the music volume, as loud as it always was.
    const clampedGain = Math.max(0, Math.min(1.1, gainScale)) * (SFX_VOLUME / BGM_VOLUME);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = clampedGain;
    source.connect(gain);
    gain.connect(this.bgmBus);
    const entry = { source, gain };
    this.activeStinger = entry;
    source.onended = () => {
      if (this.activeStinger === entry) this.activeStinger = null;
      try {
        source.disconnect();
        gain.disconnect();
      } catch {
        // Already disconnected or context closed.
      }
    };
    source.start();
  }

  private silenceBgmForWaking(): void {
    this.stemMixer?.setWeights({ core: 0, bright: 0, dark: 0, tension: 0 }, 0.18);
    this.cancelSlot(this.bgmSlot);
    this.leaveLoop();
  }

  /** Ends the running loop; the campaign's fades out behind whatever comes next. */
  private leaveLoop(): void {
    const { channel } = this.expSlot;
    if (channel && this.ctx && isCampaignLoop(channel.key)) {
      this.expSlot.channel = null;
      const now = this.ctx.currentTime;
      const { gain } = channel.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(0, now + 0.7);
      channel.source.stop(now + 0.75);
      channel.source.onended = () => channel.gain.disconnect();
    }
    this.cancelSlot(this.expSlot);
  }

  private playWakingFallback(key: StingerKey, gen: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.bgmBus) return;
    this.resumeIfNeeded(ctx);
    const cached = this.sfxBuffers.get(key);
    if (cached) {
      this.startStinger(ctx, cached, 1);
      return;
    }
    void this.loadSfx(ctx, key).then((buffer) => {
      if (
        !buffer ||
        gen !== this.stingerGen ||
        !this.wakingActive ||
        this.disposed ||
        this.muted ||
        this.ctx !== ctx ||
        !this.bgmBus
      ) {
        return;
      }
      this.startStinger(ctx, buffer, 1);
    });
  }

  playWaking(score: WakingScore): void {
    const outcome = wakingOutcome(score);
    const key: StingerKey =
      outcome === "bright" ? "wake_bright" : outcome === "dark" ? "wake_dark" : "wake_tie";
    if (this.silent || this.disposed) return;
    this.stopActiveStinger();
    const gen = this.stingerGen;
    this.wakingActive = true;
    this.silenceBgmForWaking();
    this.setAmbience({}, 1.2);
    if (this.muted) return;
    const expKey: LoopKey | null =
      this.soundtrackMode === "campaign"
        ? campaignLoopKey(campaignWakingKey(score))
        : this.soundtrackMode === "expansion"
          ? expansionWakingTrackKey(score)
          : null;
    if (expKey) {
      if (this.expSlot.resolveUrl(expKey)) {
        const ctx = this.ensureContext();
        if (ctx && this.bgmBus) {
          this.resumeIfNeeded(ctx);
          void this.loadExpTrack(ctx, expKey).then((decoded) => {
            if (
              gen !== this.stingerGen ||
              !this.wakingActive ||
              this.disposed ||
              this.muted ||
              this.ctx !== ctx ||
              !this.bgmBus
            ) {
              return;
            }
            if (decoded) this.startStinger(ctx, decoded, 0.95);
            else this.playWakingFallback(key, gen);
          });
          return;
        }
      }
    }
    const stinger = this.stingerBuffers.get(key);
    if (stinger && this.ctx && this.bgmBus) {
      this.resumeIfNeeded(this.ctx);
      this.startStinger(this.ctx, stinger, 0.95);
      return;
    }
    const pendingEntry = this.pendingStingers?.[key];
    if (pendingEntry?.url) {
      const ctx = this.ensureContext();
      if (ctx && this.bgmBus) {
        this.resumeIfNeeded(ctx);
        void this.loadStinger(ctx, key, pendingEntry.url).then((decoded) => {
          if (
            gen !== this.stingerGen ||
            !this.wakingActive ||
            this.disposed ||
            this.muted ||
            this.ctx !== ctx ||
            !this.bgmBus
          ) {
            return;
          }
          if (decoded) this.startStinger(ctx, decoded, 0.95);
          else this.playWakingFallback(key, gen);
        });
        return;
      }
    }
    this.playWakingFallback(key, gen);
  }

  private ensureContext(): AudioContext | null {
    if (this.silent || this.disposed || typeof window === "undefined") return null;
    if (this.ctx) return this.ctx;
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      const ctx = new AudioCtor();
      try {
        const graph = buildAudioGraph(ctx, {
          bgmVolume: BGM_VOLUME * this.volumes.music,
          sfxVolume: SFX_VOLUME * this.volumes.effects,
          masterGain: this.muted ? 0 : 1,
          initialMode: this.subconsciousMode,
        });
        this.ctx = ctx;
        this.master = graph.master;
        this.bgmBus = graph.bgmBus;
        this.sfxBus = graph.sfxBus;
        this.proceduralBus = graph.proceduralBus;
        this.proceduralBus.gain.value = this.volumes.effects;
        this.chainEntry = graph.entry;
        this.chainTail = graph.compressor ?? graph.master;
        this.filter = graph.filter;
        this.noiseBuffer = graph.noiseBuffer;
        this.synth = new DreamSynth({
          ctx,
          destination: graph.proceduralBus,
          noiseBuffer: graph.noiseBuffer,
        });
        // The filter was created at the desired target, so nothing is pending.
        this.appliedSubconsciousMode = graph.filter ? this.subconsciousMode : null;
        return ctx;
      } catch {
        try {
          void ctx.close();
        } catch {
          // Context may be partially constructed; nothing else to clean up.
        }
        return null;
      }
    } catch {
      return null;
    }
  }

  private applyDesiredSubconsciousMode(): void {
    const submerged = this.darkTurn || this.locationSubmerged;
    this.setSubconsciousMode(submerged ? "submerged" : "lucid");
  }

  private applySubconsciousMode(): void {
    const ctx = this.ctx;
    const filter = this.filter;
    if (!ctx || !filter) return;
    if (this.appliedSubconsciousMode === this.subconsciousMode) return;
    const target = SUBCONSCIOUS_TARGETS[this.subconsciousMode];
    try {
      const now = ctx.currentTime;
      filter.frequency.cancelScheduledValues(now);
      filter.frequency.setTargetAtTime(target.frequency, now, target.timeConstant);
      filter.Q.cancelScheduledValues(now);
      filter.Q.setTargetAtTime(target.q, now, target.timeConstant);
      this.appliedSubconsciousMode = this.subconsciousMode;
    } catch {
      // Partial/mocked AudioParam: leave the filter where it is.
    }
  }

  private ensureStarted(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.resumeIfNeeded(ctx);
    if (!this.unlocked) {
      this.unlocked = true;
      void this.bootMusic(ctx);
      this.applyAmbience();
    }
  }

  private async bootMusic(ctx: AudioContext): Promise<void> {
    if (this.stemBooted || this.disposed) return;
    this.stemBooted = true;
    try {
      const manifest = this.cachedManifest ?? (await loadStudioManifest());
      if (this.disposed || this.ctx !== ctx) return;
      if (manifest) {
        this.cachedManifest = manifest;
        this.pendingStingers = manifest.stingers;
      }
      if (this.isLoopAudioActive()) {
        this.stemBooted = false;
        if (manifest) this.scheduleStingerPreload(ctx, manifest.stingers);
        if (!this.wakingActive) void this.transitionLoopTo(this.targetLoop);
        return;
      }
      if (manifest && this.bgmBus) {
        const mixer = new StemMixer(ctx, this.bgmBus);
        this.stemMixer = mixer;
        const initialWeights = this.wakingActive
          ? { core: 0, bright: 0, dark: 0, tension: 0 }
          : computeStemMix(this.lastScore, this.lastSceneBalance);
        const ok = await mixer.loadAndStart(manifest, initialWeights);
        if (
          this.disposed ||
          this.ctx !== ctx ||
          this.stemMixer !== mixer ||
          this.isLoopAudioActive()
        ) {
          mixer.stop();
          if (this.stemMixer === mixer) {
            this.stemMixer = null;
            this.stemBooted = false;
          }
          if (!this.disposed && this.ctx === ctx && this.isLoopAudioActive() && !this.wakingActive) {
            void this.transitionLoopTo(this.targetLoop);
          }
          return;
        }
        if (ok) {
          mixer.setWeights(
            this.wakingActive
              ? { core: 0, bright: 0, dark: 0, tension: 0 }
              : computeStemMix(this.lastScore, this.lastSceneBalance),
          );
          this.scheduleStingerPreload(ctx, manifest.stingers);
          return;
        }
        this.stemMixer = null;
      }
    } catch {
      this.stemMixer = null;
    }
    if (this.disposed || this.ctx !== ctx) return;
    this.stemBooted = false;
    if (this.isLoopAudioActive()) {
      if (!this.wakingActive) void this.transitionLoopTo(this.targetLoop);
      return;
    }
    if (!this.wakingActive) void this.transitionTo(this.targetMood);
    // Warm remaining moods in the background so later mood switches start promptly.
    for (const mood of ["neutral", "bright", "dark"] as const) {
      if (mood !== this.targetMood) void this.loadBgm(ctx, mood);
    }
  }

  private scheduleStingerPreload(
    ctx: AudioContext,
    stingers: Readonly<Record<StingerKey, { url: string }>>,
  ): void {
    if (this.disposed || typeof window === "undefined") return;
    const ric = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      }
    ).requestIdleCallback;
    if (typeof ric === "function") {
      this.stingerIdleId = ric(
        () => {
          this.stingerIdleId = null;
          if (!this.disposed && this.ctx === ctx) {
            void this.preloadStingers(ctx, stingers);
          }
        },
        { timeout: 2500 },
      );
      return;
    }
    this.stingerTimerId = window.setTimeout(() => {
      this.stingerTimerId = null;
      if (!this.disposed && this.ctx === ctx) {
        void this.preloadStingers(ctx, stingers);
      }
    }, 2500);
  }

  private loadStinger(
    ctx: AudioContext,
    key: StingerKey,
    url: string,
  ): Promise<AudioBuffer | null> {
    const cached = this.stingerBuffers.get(key);
    if (cached) return Promise.resolve(cached);
    const existing = this.stingerLoading.get(key);
    if (existing) return existing;
    const pending = (async () => {
      try {
        const raw = await urlToArrayBuffer(url);
        if (this.disposed || this.ctx !== ctx) return null;
        const decoded = await ctx.decodeAudioData(raw);
        this.stingerBuffers.set(key, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.stingerLoading.delete(key);
      }
    })();
    this.stingerLoading.set(key, pending);
    return pending;
  }

  private async preloadStingers(
    ctx: AudioContext,
    stingers: Readonly<Record<StingerKey, { url: string }>>,
  ): Promise<void> {
    for (const key of ["wake_bright", "wake_dark", "wake_tie"] as const) {
      if (this.disposed || this.ctx !== ctx) return;
      const entry = stingers?.[key];
      if (!entry?.url || this.stingerBuffers.has(key)) continue;
      await this.loadStinger(ctx, key, entry.url);
    }
  }

  private clearSlotFade<K extends string>(slot: ChannelSlot<K>): void {
    if (slot.fadeTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(slot.fadeTimer);
    }
    slot.fadeTimer = null;
    const resolve = slot.fadeResolve;
    slot.fadeResolve = null;
    resolve?.();
  }

  private stopSlotChannel<K extends string>(slot: ChannelSlot<K>): void {
    const channel = slot.channel;
    slot.channel = null;
    if (!channel) return;
    try {
      channel.source.stop();
    } catch {
      // Source may already be stopped.
    }
    try {
      channel.source.disconnect();
      channel.gain.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  private cancelSlot<K extends string>(slot: ChannelSlot<K>): void {
    slot.gen += 1;
    this.clearSlotFade(slot);
    slot.loadingKey = null;
    this.stopSlotChannel(slot);
  }

  private async transitionSlot<K extends string>(slot: ChannelSlot<K>, key: K): Promise<void> {
    if (!slot.isAllowed()) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.bgmBus) return;

    if (slot.channel?.key === key) {
      if (slot.fadeTimer !== null) {
        slot.gen += 1;
        this.clearSlotFade(slot);
        slot.loadingKey = null;
        const now = ctx.currentTime;
        const currentGain = slot.channel.gain.gain.value;
        slot.channel.gain.gain.cancelScheduledValues(now);
        slot.channel.gain.gain.setValueAtTime(currentGain, now);
        slot.channel.gain.gain.linearRampToValueAtTime(1, now + 0.6);
      }
      return;
    }
    if (slot.channel === null && slot.fadeTimer === null && slot.loadingKey === key) {
      return;
    }

    const gen = ++slot.gen;
    if (slot.fadeTimer !== null) {
      this.clearSlotFade(slot);
    }
    slot.loadingKey = key;

    const bufferPromise = slot.load(ctx, key);
    const outgoing = slot.channel;

    if (outgoing) {
      // Fade the currently playing song completely to silence BEFORE starting the next song.
      const now = ctx.currentTime;
      const currentGain = outgoing.gain.gain.value;
      outgoing.gain.gain.cancelScheduledValues(now);
      outgoing.gain.gain.setValueAtTime(currentGain, now);
      outgoing.gain.gain.linearRampToValueAtTime(0, now + FADE_OUT_S);

      await new Promise<void>((resolve) => {
        slot.fadeResolve = resolve;
        slot.fadeTimer = window.setTimeout(() => {
          slot.fadeTimer = null;
          slot.fadeResolve = null;
          resolve();
        }, Math.round(FADE_OUT_S * 1000) + 60);
      });

      if (gen !== slot.gen || !slot.isAllowed() || this.disposed) return;
      if (slot.channel === outgoing) {
        this.stopSlotChannel(slot);
      }
    }

    const buffer = await bufferPromise;
    if (gen !== slot.gen) return;
    slot.loadingKey = null;
    if (!buffer || !slot.isAllowed() || !this.ctx || !this.bgmBus || this.disposed) {
      return;
    }

    // Defensive invariant: zero overlapping channels or opposing soundtrack beds.
    slot.onBeforeStart();
    this.stopSlotChannel(slot);

    const startAt = this.ctx.currentTime + 0.04;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, startAt);
    gain.gain.linearRampToValueAtTime(1, startAt + FADE_IN_S);
    gain.connect(this.bgmBus);

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const length = isCampaignLoop(key) ? CAMPAIGN_LOOP_SECONDS[key.slice("campaign:".length) as CampaignTrackKey] : undefined;
    source.loop = length !== undefined || !isCampaignLoop(key);
    let startFrom = MP3_LOOP_TRIM_S;
    if (length !== undefined) {
      startFrom = LOOP_LEAD_S;
      source.loopStart = LOOP_LEAD_S;
      source.loopEnd = Math.min(buffer.duration, LOOP_LEAD_S + length);
    } else if (buffer.duration > MP3_LOOP_TRIM_S * 4) {
      source.loopStart = MP3_LOOP_TRIM_S;
      source.loopEnd = buffer.duration - MP3_LOOP_TRIM_S;
    }
    source.connect(gain);
    source.start(startAt, startFrom);

    slot.channel = { key, gain, source };
  }

  private loadSlotTrack<K extends string>(
    ctx: AudioContext,
    slot: ChannelSlot<K>,
    key: K,
  ): Promise<AudioBuffer | null> {
    const cached = slot.buffers.get(key);
    if (cached) return Promise.resolve(cached);
    const existing = slot.loading.get(key);
    if (existing) return existing;
    const url = slot.resolveUrl(key);
    if (!url) return Promise.resolve(null);

    const pending = (async () => {
      try {
        const raw = await urlToArrayBuffer(url);
        if (this.disposed || this.ctx !== ctx) return null;
        const decoded = await ctx.decodeAudioData(raw);
        if (this.disposed || this.ctx !== ctx || slot.resolveUrl(key) !== url) return null;
        slot.buffers.set(key, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        slot.loading.delete(key);
      }
    })();
    slot.loading.set(key, pending);
    return pending;
  }

  private transitionTo(mood: MusicMood): Promise<void> {
    return this.transitionSlot(this.bgmSlot, mood);
  }

  private transitionLoopTo(key: LoopKey): Promise<void> {
    return this.transitionSlot(this.expSlot, key);
  }

  private loadExpTrack(ctx: AudioContext, key: LoopKey): Promise<AudioBuffer | null> {
    return this.loadSlotTrack(ctx, this.expSlot, key);
  }

  private loadBgm(ctx: AudioContext, mood: MusicMood): Promise<AudioBuffer | null> {
    return this.loadSlotTrack(ctx, this.bgmSlot, mood);
  }

  private loadSfx(ctx: AudioContext, key: SfxKey): Promise<AudioBuffer | null> {
    const existing = this.sfxLoading.get(key);
    if (existing) return existing;
    const url = sfxUrl(key);
    if (!url) return Promise.resolve(null);
    const pending = (async () => {
      try {
        const raw = await urlToArrayBuffer(url);
        if (this.disposed || this.ctx !== ctx) return null;
        const decoded = await ctx.decodeAudioData(raw);
        if (this.disposed || this.ctx !== ctx) return null;
        this.sfxBuffers.set(key, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.sfxLoading.delete(key);
      }
    })();
    this.sfxLoading.set(key, pending);
    return pending;
  }

  private triggerBuffer(
    ctx: AudioContext,
    buffer: AudioBuffer,
    gainScale: number,
    { rate = 1, pan = 0, delay = 0, close = false }: Partial<Foley> = {},
  ): void {
    const bus = close ? this.closeOutput(ctx) : this.sfxBus;
    if (!bus) return;
    const clampedGain = Math.max(0, Math.min(1.1, gainScale));
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    if (rate !== 1) source.playbackRate.value = rate;
    let output: AudioNode = bus;
    let side: StereoPannerNode | null = null;
    if (pan !== 0 && typeof ctx.createStereoPanner === "function") {
      side = ctx.createStereoPanner();
      side.pan.value = Math.max(-1, Math.min(1, pan));
      side.connect(output);
      output = side;
    }
    let gain: GainNode | null = null;
    if (clampedGain === 1) {
      source.connect(output);
    } else {
      gain = ctx.createGain();
      gain.gain.value = clampedGain;
      source.connect(gain);
      gain.connect(output);
    }
    source.onended = () => {
      this.upcoming.delete(source);
      try {
        source.disconnect();
        gain?.disconnect();
        side?.disconnect();
      } catch {
        // Already disconnected or context closed.
      }
    };
    if (delay > 0) {
      const start = ctx.currentTime + delay;
      this.upcoming.set(source, start);
      source.start(start);
    } else {
      source.start();
    }
  }

  private closeOutput(ctx: AudioContext): GainNode | null {
    if (!this.closeBus && this.chainTail) {
      this.closeBus = ctx.createGain();
      this.closeBus.gain.value = SFX_VOLUME * this.volumes.effects;
      this.closeBus.connect(this.chainTail);
    }
    return this.closeBus;
  }
}
