import type { DreamCue } from "../game/types";
import { ENVELOPE_FLOOR } from "./dream-audio-engine";

/**
 * DreamSynth — the zero-asset procedural voice bank for the VFX / tactile pass.
 *
 * Every voice is synthesised from oscillators or the shared white-noise buffer
 * on the DreamAudio context: no network, no decoded assets, no extra
 * AudioContext. DreamAudio owns one instance and routes it into the
 * procedural bus so the master low-pass and limiter colour it with everything
 * else (rank chimes, score chimes, bonus triad, card whooshes, optional dread).
 *
 * Scheduling is deliberately defensive: a missing / partial Web Audio API must
 * never throw into gameplay. Each public method returns whether a voice was
 * actually scheduled, which is useful for tests and harmless for callers.
 */

/** Sides accepted from setup ("b" / "d"), scoring ("bright" / "dark" / "tie") and waking poses. */
export type DreamSynthSide =
  | "bright"
  | "dark"
  | "tie"
  | "b"
  | "d"
  | "peace"
  | "troubled"
  | "unsure";

/** Canonical score/chime sides once aliases have been resolved. */
export type NormalizedSynthSide = "bright" | "dark" | "tie";

/** `playChime` dispatches to the rank voices or to the waking score voice. */
export type ChimeTone = "bright" | "dark" | "score";

/** Minimum gap between retriggers of the same logical synth key. */
export const SYNTH_COOLDOWN_MS = 45;
const SYNTH_COOLDOWN_S = SYNTH_COOLDOWN_MS / 1000;

/** Ranks 1-10 climb one semitone per rank; nine semitones take C4 to A4 (440 Hz). */
export const RANK_CHIME = {
  baseHz: 261.6255653005986,
  semitonesPerRank: 1,
  minRank: 1,
  maxRank: 10,
  bright: {
    waveform: "triangle",
    peakGain: 0.085,
    attackS: 0.006,
    decayS: 0.42,
    detuneCents: 3,
  },
  dark: {
    waveform: "sawtooth",
    octaveRatio: 0.5,
    peakGain: 0.045,
    attackS: 0.008,
    decayS: 0.5,
    detuneCents: -5,
  },
} as const;

/** Three-note score chimes: bright = G major, tie = F major, dark = low G minor saw. */
export const SCORE_CHIME: Record<
  NormalizedSynthSide,
  {
    waveform: OscillatorType;
    frequencies: readonly number[];
    staggerS: number;
    attackS: number;
    decayS: number;
    peakGain: number;
    detuneCents: number;
  }
> = {
  bright: {
    waveform: "triangle",
    frequencies: [392, 493.88, 587.33],
    staggerS: 0.055,
    attackS: 0.008,
    decayS: 0.8,
    peakGain: 0.06,
    detuneCents: 3,
  },
  tie: {
    waveform: "triangle",
    frequencies: [349.23, 440, 523.25],
    staggerS: 0.055,
    attackS: 0.01,
    decayS: 0.85,
    peakGain: 0.055,
    detuneCents: 2,
  },
  dark: {
    waveform: "sawtooth",
    frequencies: [196, 233.08, 293.66],
    staggerS: 0.065,
    attackS: 0.012,
    decayS: 0.9,
    peakGain: 0.04,
    detuneCents: -4,
  },
};

/** The three sequential +5 bonus chimes, played 0 → 1 → 2 (E4 → G4 → C5). */
export const BONUS_CHIME_FREQUENCIES = [330, 392, 523] as const;

const BONUS_CHIME = {
  waveform: "triangle",
  peakGain: 0.075,
  attackS: 0.008,
  decayS: 0.55,
  detuneCents: 4,
} as const;

/** Band-pass white-noise whoosh for flips and Run draws. */
export const WHOOSH_SPEC = {
  durationS: 0.26,
  attackS: 0.012,
  centreFromHz: 520,
  centreToHz: 2400,
  q: 1.8,
  peakGain: 0.085,
  minPitch: 0.55,
  maxPitch: 2.1,
} as const;

/** Optional low-frequency fear "dread" bed; stages 1-3 grow louder and longer. */
const FEAR_DREAD_SPEC = {
  baseHz: 55,
  tritoneRatio: 1.4142135623730951,
  lowpassHz: 320,
  lowpassQ: 0.8,
  attackS: 0.18,
  decayS: 0.9,
  stageDecayS: 0.15,
  stageGains: [0.04, 0.055, 0.07] as const,
  sawDetuneCents: -6,
  triangleDetuneCents: 5,
} as const;

/** Resolve the many caller shorthands to one of the three canonical sides. */
export function normalizeSynthSide(
  side: DreamSynthSide | null | undefined,
  fallback: NormalizedSynthSide = "bright",
): NormalizedSynthSide {
  if (side === "dark" || side === "d" || side === "troubled") return "dark";
  if (side === "tie" || side === "unsure") return "tie";
  if (side === "bright" || side === "b" || side === "peace") return "bright";
  return fallback;
}

function clampRank(rank: number): number {
  const numeric = Number.isFinite(rank) ? Math.round(rank) : RANK_CHIME.minRank;
  return Math.min(RANK_CHIME.maxRank, Math.max(RANK_CHIME.minRank, numeric));
}

/**
 * Frequency for a rank 1-10 chime. Bright climbs C4 → A4 in semitones; the
 * dark variant is the same ladder one octave down on a sawtooth.
 */
export function rankChimeFrequency(rank: number, side: DreamSynthSide = "bright"): number {
  const variant = normalizeSynthSide(side, "bright");
  const octave = variant === "dark" ? RANK_CHIME.dark.octaveRatio : 1;
  const semitones = (clampRank(rank) - 1) * RANK_CHIME.semitonesPerRank;
  const hz = RANK_CHIME.baseHz * octave * 2 ** (semitones / 12);
  return Number(hz.toFixed(2));
}

/** Clamp an arbitrary caller value to the shared whoosh pitch window. */
export function whooshPitch(multiplier = 1): number {
  const value = Number.isFinite(multiplier) ? multiplier : 1;
  return Math.min(WHOOSH_SPEC.maxPitch, Math.max(WHOOSH_SPEC.minPitch, value));
}

function clampBonusIndex(index: number): number {
  const numeric = Number.isFinite(index) ? Math.round(index) : 0;
  return Math.min(BONUS_CHIME_FREQUENCIES.length - 1, Math.max(0, numeric));
}

function clampFearStage(stage: number): number {
  const numeric = Number.isFinite(stage) ? Math.round(stage) : 1;
  return Math.min(FEAR_DREAD_SPEC.stageGains.length, Math.max(1, numeric));
}

/**
 * Pitch multiplier for the cues that imply a card turning face-up or a draw.
 * `runWind` is the Run draw; `hellEscalationFlip` is a literal flip; the other
 * reveals are included as gentle draw whooshes. The 45 ms per-key cooldown
 * collapses a Board-flip callback and this cue when both fire for one event.
 */
export function whooshForCue(cue: DreamCue): number | null {
  switch (cue.kind) {
    case "runWind":
      return 1.18;
    case "hellEscalationFlip":
      return 0.92;
    case "cardDeal":
      return 1.3;
    case "locationArrive":
      return cue.tone === "d" ? 0.78 : cue.tone === "b" ? 0.96 : 0.86;
    case "challengeReveal":
      return 1.05;
    default:
      return null;
  }
}

interface DreamSynthOptions {
  ctx: AudioContext;
  /** Bus to play into — DreamAudio passes its procedural bus (master filter follows). */
  destination: AudioNode;
  /** Shared 1 s white-noise buffer, preallocated once per context by DreamAudio. */
  noiseBuffer: AudioBuffer | null;
  /** Cooldown clock in seconds; defaults to `ctx.currentTime`. */
  now?: () => number;
}

export class DreamSynth {
  private readonly ctx: AudioContext;
  private readonly destination: AudioNode;
  private readonly noiseBuffer: AudioBuffer | null;
  private readonly now: () => number;
  private readonly lastPlayed = new Map<string, number>();

  constructor(options: DreamSynthOptions) {
    this.ctx = options.ctx;
    this.destination = options.destination;
    this.noiseBuffer = options.noiseBuffer;
    this.now = options.now ?? (() => this.ctx.currentTime);
  }

  /** Rank 1-10 triangle chime; dark uses the lower sawtooth variant. */
  playRankChime(rank: number, side: DreamSynthSide = "bright"): boolean {
    const variant = normalizeSynthSide(side, "bright");
    const clamped = clampRank(rank);
    const dark = variant === "dark";
    const recipe = dark ? RANK_CHIME.dark : RANK_CHIME.bright;
    const frequency = rankChimeFrequency(clamped, dark ? "dark" : "bright");
    return this.attempt(`rank:${dark ? "dark" : "bright"}:${clamped}`, () => {
      this.scheduleNote(
        recipe.waveform,
        frequency,
        recipe.detuneCents,
        this.ctx.currentTime,
        recipe.attackS,
        recipe.decayS,
        recipe.peakGain,
      );
    });
  }

  /** Three-note waking score chime: bright, dark, or the neutral tie. */
  playScoreChime(side: DreamSynthSide = "tie"): boolean {
    const variant = normalizeSynthSide(side, "tie");
    const recipe = SCORE_CHIME[variant];
    return this.attempt(`score:${variant}`, () => {
      const start = this.ctx.currentTime;
      recipe.frequencies.forEach((frequency, index) => {
        const noteStart = start + index * recipe.staggerS;
        this.scheduleNote(
          recipe.waveform,
          frequency,
          recipe.detuneCents,
          noteStart,
          recipe.attackS,
          recipe.decayS,
          recipe.peakGain,
        );
      });
    });
  }

  /**
   * Convenience dispatcher: `"bright"` / `"dark"` play the rank chime at
   * `step`; `"score"` treats `step` as a signed score (positive → bright,
   * negative → dark, zero → tie) and plays the score chime.
   */
  playChime(step: number, tone: ChimeTone = "bright"): boolean {
    if (tone === "score") {
      const side: NormalizedSynthSide = step > 0 ? "bright" : step < 0 ? "dark" : "tie";
      return this.playScoreChime(side);
    }
    return this.playRankChime(step, tone === "dark" ? "dark" : "bright");
  }

  /** One of the three rising +5 bonus chimes; `index` is 0, 1 or 2. */
  playBonusChime(index: number): boolean {
    const clamped = clampBonusIndex(index);
    const frequency = BONUS_CHIME_FREQUENCIES[clamped]!;
    return this.attempt(`bonus:${clamped}`, () => {
      this.scheduleNote(
        BONUS_CHIME.waveform,
        frequency,
        BONUS_CHIME.detuneCents,
        this.ctx.currentTime,
        BONUS_CHIME.attackS,
        BONUS_CHIME.decayS,
        BONUS_CHIME.peakGain,
      );
    });
  }

  /** Band-pass white-noise whoosh on the shared 1 s buffer. */
  playWhoosh(pitchMultiplier = 1): boolean {
    const noise = this.noiseBuffer;
    if (!noise) return false;
    return this.attempt("whoosh", () => {
      const ctx = this.ctx;
      const pitch = whooshPitch(pitchMultiplier);
      const start = ctx.currentTime;
      const end = start + WHOOSH_SPEC.durationS;
      const from = Number((WHOOSH_SPEC.centreFromHz * pitch).toFixed(2));
      const to = Number((WHOOSH_SPEC.centreToHz * pitch).toFixed(2));

      const source = ctx.createBufferSource();
      source.buffer = noise;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(ENVELOPE_FLOOR, start);
      gain.gain.linearRampToValueAtTime(WHOOSH_SPEC.peakGain, start + WHOOSH_SPEC.attackS);
      gain.gain.exponentialRampToValueAtTime(ENVELOPE_FLOOR, end);

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = "bandpass";
      bandpass.Q.value = WHOOSH_SPEC.q;
      bandpass.Q.setValueAtTime(WHOOSH_SPEC.q, start);
      bandpass.frequency.value = from;
      bandpass.frequency.setValueAtTime(from, start);
      bandpass.frequency.exponentialRampToValueAtTime(to, end);

      source.onended = () => {
        disconnectNodes(source, gain, bandpass);
      };
      source.connect(gain);
      gain.connect(bandpass);
      bandpass.connect(this.destination);
      source.start(start);
      source.stop(end + 0.02);
    });
  }

  /** Optional low-frequency dread bed; `stage` 1-3 scales gain and length. */
  playFearDread(stage = 1): boolean {
    const clamped = clampFearStage(stage);
    const index = clamped - 1;
    const decayS = FEAR_DREAD_SPEC.decayS + index * FEAR_DREAD_SPEC.stageDecayS;
    const peakGain = FEAR_DREAD_SPEC.stageGains[index]!;
    return this.attempt(`fearDread:${clamped}`, () => {
      const ctx = this.ctx;
      const start = ctx.currentTime;
      const end = start + FEAR_DREAD_SPEC.attackS + decayS;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = FEAR_DREAD_SPEC.lowpassHz;
      lowpass.Q.value = FEAR_DREAD_SPEC.lowpassQ;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(ENVELOPE_FLOOR, start);
      gain.gain.linearRampToValueAtTime(peakGain, start + FEAR_DREAD_SPEC.attackS);
      gain.gain.exponentialRampToValueAtTime(ENVELOPE_FLOOR, end);

      lowpass.connect(gain);
      gain.connect(this.destination);
      let remaining = 2;
      const onToneEnded = () => {
        remaining -= 1;
        if (remaining === 0) disconnectNodes(lowpass, gain);
      };
      this.startTone(
        "sawtooth",
        FEAR_DREAD_SPEC.baseHz,
        FEAR_DREAD_SPEC.sawDetuneCents,
        lowpass,
        start,
        end + 0.04,
        onToneEnded,
      );
      this.startTone(
        "triangle",
        Number((FEAR_DREAD_SPEC.baseHz * FEAR_DREAD_SPEC.tritoneRatio).toFixed(2)),
        FEAR_DREAD_SPEC.triangleDetuneCents,
        lowpass,
        start,
        end + 0.04,
        onToneEnded,
      );
    });
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  /**
   * Cooldown gate keyed by the logical voice key. Distinct ranks / bonus
   * indices / sides keep their own timers, so a legitimate rapid run of
   * different notes is never swallowed, while the same key cannot retrigger
   * faster than 45 ms (aflurry of flips or double-fired cues).
   */
  private attempt(key: string, work: () => void): boolean {
    const now = this.now();
    const previous = this.lastPlayed.get(key);
    if (
      previous !== undefined &&
      Number.isFinite(now) &&
      now >= previous &&
      now - previous < SYNTH_COOLDOWN_S
    ) {
      return false;
    }
    if (Number.isFinite(now)) this.lastPlayed.set(key, now);
    try {
      work();
      return true;
    } catch {
      return false;
    }
  }

  private scheduleNote(
    waveform: OscillatorType,
    frequency: number,
    detuneCents: number,
    start: number,
    attackS: number,
    decayS: number,
    peakGain: number,
  ): void {
    const end = start + attackS + decayS;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(ENVELOPE_FLOOR, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + attackS);
    gain.gain.exponentialRampToValueAtTime(ENVELOPE_FLOOR, end);
    gain.connect(this.destination);
    this.startTone(waveform, frequency, detuneCents, gain, start, end + 0.03, () => {
      disconnectNodes(gain);
    });
  }

  private startTone(
    waveform: OscillatorType,
    frequency: number,
    detuneCents: number,
    destination: AudioNode,
    startAt: number,
    stopAt: number,
    onEnded?: () => void,
  ): void {
    const oscillator = this.ctx.createOscillator();
    oscillator.type = waveform;
    oscillator.frequency.value = frequency;
    oscillator.frequency.setValueAtTime(frequency, startAt);
    if (detuneCents !== 0) {
      oscillator.detune.value = detuneCents;
      oscillator.detune.setValueAtTime(detuneCents, startAt);
    }
    oscillator.onended = () => {
      disconnectNodes(oscillator);
      onEnded?.();
    };
    oscillator.connect(destination);
    oscillator.start(startAt);
    oscillator.stop(stopAt);
  }
}

function disconnectNodes(...nodes: (AudioNode | null | undefined)[]): void {
  for (const node of nodes) {
    if (!node) continue;
    try {
      node.disconnect();
    } catch {
      // Already disconnected or context closed.
    }
  }
}
