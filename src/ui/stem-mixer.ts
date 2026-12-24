import type { ScoreView } from "../game/types";
import { urlToArrayBuffer } from "./data-url";
import type { StemName, StudioManifest } from "./studio-assets";

export interface StemWeights {
  readonly core: number;
  readonly bright: number;
  readonly dark: number;
  readonly tension: number;
}

export interface SceneActorBalance {
  readonly enemies: number;
  readonly allies: number;
}

/** Counts enemy (including fear) and ally cards currently in the scene. */
export function sceneActorBalance(
  snapshot: { readonly zones: { readonly scene: readonly string[] }; readonly cards: Readonly<Record<string, { readonly kind: string } | undefined>> },
): SceneActorBalance {
  let enemies = 0;
  let allies = 0;
  for (const cardId of snapshot.zones.scene) {
    const kind = snapshot.cards[cardId]?.kind;
    if (kind === "enemy" || kind === "fear") enemies += 1;
    else if (kind === "ally") allies += 1;
  }
  return { enemies, allies };
}

const STEM_NAMES: readonly StemName[] = ["core", "bright", "dark", "tension"];

/**
 * Maps bright-vs-dark score and scene enemy pressure onto the 4 Lyria 4 stems.
 * Core anchors the dream bed; Bright/Dark crossfade with the contest balance;
 * Tension swells whenever enemies outnumber allies in the scene.
 */
export function computeStemMix(
  score: Pick<ScoreView, "bright" | "dark">,
  sceneBalance?: SceneActorBalance,
): StemWeights {
  const b = Number.isFinite(score.bright) ? score.bright : 0;
  const d = Number.isFinite(score.dark) ? score.dark : 0;
  const diff = b - d;
  const norm = Math.max(-1, Math.min(1, diff / Math.max(1, b + d)));

  const bright = norm > 0 ? Math.min(0.85, Number((norm * 0.95).toFixed(4))) : 0;
  const dark = norm < 0 ? Math.min(0.85, Number((-norm * 0.95).toFixed(4))) : 0;
  const enemyLead = sceneBalance ? sceneBalance.enemies - sceneBalance.allies : 0;
  const tension =
    enemyLead > 0 ? Math.min(0.75, Number((0.35 + enemyLead * 0.18).toFixed(4))) : 0;

  return {
    core: 0.78,
    bright,
    dark,
    tension,
  };
}

interface ActiveStemChannel {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
}

/**
 * Plays up to 4 phase-locked Lyria 4 stems started on the exact same
 * `AudioContext` timestamp (`loopStart` / `loopEnd`) and mixes them through
 * individual `GainNode`s routed into `DreamAudio.bgmBus` (sharing the 440 Hz
 * subconscious low-pass filter with `DreamSynth`).
 */
export class StemMixer {
  private readonly channels = new Map<StemName, ActiveStemChannel>();
  private loadingPromise: Promise<boolean> | null = null;
  private active = false;
  private disposed = false;
  private latestWeights: StemWeights = { core: 0.78, bright: 0, dark: 0, tension: 0 };

  constructor(
    private readonly ctx: AudioContext,
    private readonly destination: AudioNode,
  ) {}

  get isActive(): boolean {
    return this.active;
  }

  async loadAndStart(
    manifest: StudioManifest,
    initialWeights: StemWeights,
  ): Promise<boolean> {
    this.latestWeights = initialWeights;
    if (this.active) return true;
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = (async () => {
      try {
        const tracks = manifest.stems?.tracks;
        if (!tracks) return false;
        const decodedEntries = await Promise.all(
          STEM_NAMES.map(async (name) => {
            const track = tracks[name];
            if (!track?.url) throw new Error(`Missing stem url for ${name}`);
            const raw = await urlToArrayBuffer(track.url);
            const buffer = await this.ctx.decodeAudioData(raw);
            return [name, buffer] as const;
          }),
        );
        if (this.disposed) return false;

        const minDuration = Math.min(...decodedEntries.map(([, buf]) => buf.duration));
        const loopStart = Math.max(0, manifest.stems.loopStart ?? 0);
        const loopEnd = Math.min(
          minDuration,
          manifest.stems.loopEnd > loopStart ? manifest.stems.loopEnd : minDuration,
        );
        const startAt = this.ctx.currentTime + 0.06;

        for (const [name, buffer] of decodedEntries) {
          const gain = this.ctx.createGain();
          const weight = this.latestWeights[name];
          gain.gain.value = weight;
          try {
            gain.gain.setValueAtTime(weight, startAt);
          } catch {
            // Partial mocked AudioParam: initial .value already set.
          }
          gain.connect(this.destination);

          const source = this.ctx.createBufferSource();
          source.buffer = buffer;
          source.loop = true;
          if (loopEnd > loopStart) {
            source.loopStart = loopStart;
            source.loopEnd = loopEnd;
          }
          source.connect(gain);
          source.start(startAt, loopStart);
          this.channels.set(name, { source, gain });
        }

        this.active = true;
        return true;
      } catch {
        this.stop();
        return false;
      } finally {
        this.loadingPromise = null;
      }
    })();

    return this.loadingPromise;
  }

  setWeights(weights: StemWeights, timeConstant = 0.35): void {
    this.latestWeights = weights;
    if (!this.active) return;
    const now = this.ctx.currentTime;
    for (const name of STEM_NAMES) {
      const channel = this.channels.get(name);
      if (!channel) continue;
      const target = weights[name];
      try {
        channel.gain.gain.cancelScheduledValues(now);
        channel.gain.gain.setTargetAtTime(target, now, timeConstant);
      } catch {
        channel.gain.gain.value = target;
      }
    }
  }

  stop(): void {
    this.disposed = true;
    this.active = false;
    for (const channel of this.channels.values()) {
      try {
        channel.source.stop();
      } catch {
        // Already stopped.
      }
      try {
        channel.source.disconnect();
        channel.gain.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.channels.clear();
  }
}
