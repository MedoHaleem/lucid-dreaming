import type { DreamCue, ScoreView } from "../game/types";
import { musicUrl, sfxUrl, type MusicMood, type SfxKey } from "./sound-assets";

const BGM_VOLUME = 0.44;
const SFX_VOLUME = 0.46;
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
      return { key: "location_uncertain" };
    case "workDrain":
      return { key: "enemy_partner" };
    case "bffEchoTether":
      return { key: "upgrade_pick" };
    case "hellEscalationFlip":
      return { key: "card_deal" };
  }
}

async function urlToArrayBuffer(url: string): Promise<ArrayBuffer> {
  if (url.startsWith("data:")) {
    const comma = url.indexOf(",");
    const base64 = url.slice(comma + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }
  const response = await fetch(url);
  return response.arrayBuffer();
}

interface BgmChannel {
  mood: MusicMood;
  gain: GainNode;
  source: AudioBufferSourceNode;
}

/**
 * Browser Web Audio engine for Lucid Dreaming:
 * - Plays strictly ONE Lyria piano/violin loop at a time, fading out completely
 *   before fading in a new mood so tracks never overlap or clash
 * - Plays 35 warm felt-piano and muted-violin SFX with zero external requests
 * - Unlocks cleanly on the first user gesture and fails silently in headless tests
 */
export class DreamAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private bgmBuffers = new Map<MusicMood, AudioBuffer>();
  private bgmLoading = new Map<MusicMood, Promise<AudioBuffer | null>>();
  private activeChannel: BgmChannel | null = null;
  private fadeTimer: number | null = null;
  private transitionGen = 0;
  private unlocked = false;
  private targetMood: MusicMood = "neutral";
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private sfxLoading = new Map<SfxKey, Promise<AudioBuffer | null>>();
  private muted = false;
  private lastRefreshSfxAt = 0;

  constructor(private readonly silent = false) {
    if (silent || typeof window === "undefined") return;
    const unlock = () => {
      this.ensureStarted();
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
    document.addEventListener("pointerdown", unlock, { passive: true });
    document.addEventListener("keydown", unlock, { passive: true });
  }

  get isMuted(): boolean {
    return this.muted;
  }

  get currentMood(): MusicMood {
    return this.targetMood;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.ensureStarted();
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(this.muted ? 0 : 1, now + 0.14);
    }
    return this.muted;
  }

  updateMood(score: Pick<ScoreView, "bright" | "dark">): void {
    const nextMood = selectMusicMood(score, this.targetMood);
    if (nextMood === this.targetMood) return;
    this.targetMood = nextMood;
    if (this.unlocked) void this.transitionTo(nextMood);
  }

  resetMood(): void {
    if (this.targetMood === "neutral") return;
    this.targetMood = "neutral";
    if (this.unlocked) void this.transitionTo("neutral");
  }

  playSfx(key: SfxKey, gainScale = 1): void {
    if (this.silent || this.muted) return;
    if (key === "ability_refresh") {
      const nowMs = Date.now();
      if (nowMs - this.lastRefreshSfxAt < 260) return;
      this.lastRefreshSfxAt = nowMs;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    const cached = this.sfxBuffers.get(key);
    if (cached) {
      this.triggerBuffer(ctx, cached, gainScale);
      return;
    }
    void this.loadSfx(ctx, key).then((buffer) => {
      if (buffer && !this.muted && this.ctx) {
        this.triggerBuffer(this.ctx, buffer, gainScale);
      }
    });
  }

  playCue(cue: DreamCue): void {
    const mapped = sfxForCue(cue);
    if (mapped) this.playSfx(mapped.key, mapped.gain ?? 1);
  }

  playWaking(score: Pick<ScoreView, "bright" | "dark">): void {
    if (score.bright > score.dark) this.playSfx("wake_bright");
    else if (score.dark > score.bright) this.playSfx("wake_dark");
    else this.playSfx("wake_tie");
  }

  private ensureContext(): AudioContext | null {
    if (this.silent || typeof window === "undefined") return null;
    if (this.ctx) return this.ctx;
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      const ctx = new AudioCtor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 1;
      master.connect(ctx.destination);

      const bgmBus = ctx.createGain();
      bgmBus.gain.value = BGM_VOLUME;
      bgmBus.connect(master);

      const sfxBus = ctx.createGain();
      sfxBus.gain.value = SFX_VOLUME;
      sfxBus.connect(master);

      this.ctx = ctx;
      this.master = master;
      this.bgmBus = bgmBus;
      this.sfxBus = sfxBus;
      return ctx;
    } catch {
      return null;
    }
  }

  private ensureStarted(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      this.unlocked = true;
      void this.transitionTo(this.targetMood);
      // Warm remaining moods in the background so later mood switches start promptly.
      for (const mood of ["neutral", "bright", "dark"] as const) {
        if (mood !== this.targetMood) void this.loadBgm(ctx, mood);
      }
    }
  }

  private stopChannel(channel: BgmChannel | null): void {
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

  private async transitionTo(mood: MusicMood): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx || !this.bgmBus) return;

    if (this.activeChannel?.mood === mood) {
      if (this.fadeTimer !== null) {
        window.clearTimeout(this.fadeTimer);
        this.fadeTimer = null;
        this.transitionGen += 1;
        const now = ctx.currentTime;
        this.activeChannel.gain.gain.cancelScheduledValues(now);
        this.activeChannel.gain.gain.setValueAtTime(this.activeChannel.gain.gain.value, now);
        this.activeChannel.gain.gain.linearRampToValueAtTime(1, now + 0.6);
      }
      return;
    }

    const gen = ++this.transitionGen;
    if (this.fadeTimer !== null) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }

    const bufferPromise = this.loadBgm(ctx, mood);
    const outgoing = this.activeChannel;

    if (outgoing) {
      // Fade the currently playing song completely to silence BEFORE starting the next song.
      const now = ctx.currentTime;
      outgoing.gain.gain.cancelScheduledValues(now);
      outgoing.gain.gain.setValueAtTime(outgoing.gain.gain.value, now);
      outgoing.gain.gain.linearRampToValueAtTime(0, now + FADE_OUT_S);

      await new Promise<void>((resolve) => {
        this.fadeTimer = window.setTimeout(() => {
          this.fadeTimer = null;
          resolve();
        }, Math.round(FADE_OUT_S * 1000) + 60);
      });

      if (this.activeChannel === outgoing) {
        this.stopChannel(outgoing);
        this.activeChannel = null;
      }
      if (gen !== this.transitionGen) return;
    }

    const buffer = await bufferPromise;
    if (!buffer || gen !== this.transitionGen || !this.ctx || !this.bgmBus) return;

    // Defensive cleanup: guarantee strictly one BGM channel exists.
    if (this.activeChannel) {
      this.stopChannel(this.activeChannel);
      this.activeChannel = null;
    }

    const startAt = this.ctx.currentTime + 0.04;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, startAt);
    gain.gain.linearRampToValueAtTime(1, startAt + FADE_IN_S);
    gain.connect(this.bgmBus);

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    if (buffer.duration > MP3_LOOP_TRIM_S * 4) {
      source.loopStart = MP3_LOOP_TRIM_S;
      source.loopEnd = buffer.duration - MP3_LOOP_TRIM_S;
    }
    source.connect(gain);
    source.start(startAt, MP3_LOOP_TRIM_S);

    this.activeChannel = { mood, gain, source };
  }

  private loadBgm(ctx: AudioContext, mood: MusicMood): Promise<AudioBuffer | null> {
    const cached = this.bgmBuffers.get(mood);
    if (cached) return Promise.resolve(cached);
    const existing = this.bgmLoading.get(mood);
    if (existing) return existing;
    const url = musicUrl(mood);
    if (!url) return Promise.resolve(null);

    const pending = (async () => {
      try {
        const raw = await urlToArrayBuffer(url);
        const decoded = await ctx.decodeAudioData(raw);
        this.bgmBuffers.set(mood, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.bgmLoading.delete(mood);
      }
    })();
    this.bgmLoading.set(mood, pending);
    return pending;
  }

  private loadSfx(ctx: AudioContext, key: SfxKey): Promise<AudioBuffer | null> {
    const existing = this.sfxLoading.get(key);
    if (existing) return existing;
    const url = sfxUrl(key);
    if (!url) return Promise.resolve(null);
    const pending = (async () => {
      try {
        const raw = await urlToArrayBuffer(url);
        const decoded = await ctx.decodeAudioData(raw);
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

  private triggerBuffer(ctx: AudioContext, buffer: AudioBuffer, gainScale: number): void {
    if (!this.sfxBus) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1.1, gainScale));
    source.connect(gain);
    gain.connect(this.sfxBus);
    source.start();
  }
}
