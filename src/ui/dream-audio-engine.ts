import type { DreamCue } from "../game/types";

/**
 * Phase 4.1 Web Audio graph helpers and zero-asset procedural micro-synths.
 *
 * This repo plays decoded AudioBufferSourceNodes (there are no <audio>
 * elements), so the spec's MediaElementSource checklist maps onto a buffer
 * graph instead:
 *
 *   BGM source → channel gain → bgmBus → low-pass BiquadFilter → StereoPanner → master → destination
 *   SFX source → gain → sfxBus ────────────────────────────────────────────────→ master → destination
 *   procedural oscillators / noise → envelope → proceduralBus ────────────────→ master → destination
 *
 * Everything here is intentionally defensive: a missing or partial Web Audio
 * implementation must never throw into gameplay. Each node builder catches its
 * own construction failures and the caller keeps the whole init in try/catch.
 */

export type SubconsciousMode = "lucid" | "submerged";

export interface SubconsciousTarget {
  /** Low-pass cutoff frequency in Hz. */
  readonly frequency: number;
  /** Filter resonance (BiquadFilterNode.Q). */
  readonly q: number;
  /** setTargetAtTime time constant in seconds. */
  readonly timeConstant: number;
}

/** Spec §4.1 targets for the two subconscious low-pass states. */
export const SUBCONSCIOUS_TARGETS: Record<SubconsciousMode, SubconsciousTarget> = {
  lucid: { frequency: 18000, q: 0.7, timeConstant: 0.25 },
  submerged: { frequency: 460, q: 1.4, timeConstant: 0.18 },
};

/** Spec §4.1 awakening sweep: 460 Hz → 18 kHz over 0.55 s, Q back to 0.7. */
export const AWAKEN_SWEEP = {
  fromHz: 460,
  toHz: 18000,
  durationS: 0.55,
  q: 0.7,
} as const;

/** Sanity floor for exponential ramps — Web Audio forbids ramping to/from zero. */
export const ENVELOPE_FLOOR = 0.0001;

/** Places whose active presence submerges the music (spec §4.1). */
export const SUBMERGED_LOCATIONS = ["grave", "hospital"] as const;

export function isSubmergedLocation(contentId: string | null | undefined): boolean {
  return contentId === "grave" || contentId === "hospital";
}

export const PROCEDURAL_NAMES = [
  "embraceGlow",
  "deckShuffle",
  "fearHeartbeat",
  "warmPadBright",
  "warmPadDark",
  "wakingChime",
] as const;

export type ProceduralName = (typeof PROCEDURAL_NAMES)[number];

/**
 * Numeric recipe for every micro-synth. Kept as data so tests can assert the
 * spec §4.1 values without a real AudioContext.
 */
export const PROCEDURAL_SPEC = {
  embraceGlow: {
    frequencies: [587.33, 880], // D5 + A5, a harmonic glass chime
    detuneCents: 4,
    attackS: 0.008,
    decayS: 0.42,
    peakGain: 0.08,
  },
  deckShuffle: {
    noiseDurationS: 0.35,
    bursts: 4,
    burstS: 0.045,
    spacingS: 0.055,
    centreFromHz: 1400,
    centreToHz: 2200,
    q: 2.2,
    attackS: 0.006,
    peakGain: 0.06,
  },
  fearHeartbeat: {
    thumps: [
      { startS: 0, fromHz: 62, toHz: 38, durationS: 0.11 },
      { startS: 0.16, fromHz: 54, toHz: 34, durationS: 0.13 },
    ],
    attackS: 0.012,
    peakGain: 0.14,
  },
  warmPad: {
    brightHz: [293.66, 440],
    darkHz: [293.66, 349.23],
    lowpassHz: 900,
    swellS: 0.35,
    releaseS: 0.4,
    peakGain: 0.05,
  },
  wakingChime: {
    frequencies: [392, 587.33], // G4 + D5, a gentle major fifth
    detuneCents: 2,
    attackS: 0.04,
    decayS: 1.2,
    peakGain: 0.06,
  },
} as const;

/**
 * Which zero-asset synth a cue adds on top of its bundled piano/violin SFX.
 * Pure and total so callers (and tests) can reason about every DreamCue.
 */
export function proceduralForCue(cue: DreamCue): ProceduralName[] {
  switch (cue.kind) {
    case "embraceGlow":
      return ["embraceGlow"];
    case "deckShuffle":
      return ["deckShuffle"];
    case "fearEnter":
      return ["fearHeartbeat"];
    case "toneShift":
      // "?" (a tied-dorm uncertain tone) still leans into the warm major swell:
      // nothing about it says the place has turned dark.
      return [cue.meta.tone === "d" ? "warmPadDark" : "warmPadBright"];
    case "hearthSweep":
      return ["warmPadBright"];
    default:
      return [];
  }
}

export interface AudioGraphOptions {
  bgmVolume: number;
  sfxVolume: number;
  masterGain: number;
  /** Filter state to start in when the graph is built. */
  initialMode: SubconsciousMode;
}

export interface AudioGraph {
  master: GainNode;
  bgmBus: GainNode;
  sfxBus: GainNode;
  proceduralBus: GainNode;
  filter: BiquadFilterNode | null;
  panner: StereoPannerNode | null;
  noiseBuffer: AudioBuffer | null;
}

/**
 * Builds the master/bus graph and the BGM low-pass + panner chain.
 *
 * If BiquadFilterNode or StereoPannerNode is unavailable (or throws), BGM falls
 * back to the plain bus→master route so music still plays. Returns null only
 * when the core gain nodes cannot be built; the caller treats that as "no
 * audio this session".
 */
export function buildAudioGraph(ctx: AudioContext, options: AudioGraphOptions): AudioGraph {
  const master = ctx.createGain();
  master.gain.value = options.masterGain;
  master.connect(ctx.destination);

  const bgmBus = ctx.createGain();
  bgmBus.gain.value = options.bgmVolume;

  const sfxBus = ctx.createGain();
  sfxBus.gain.value = options.sfxVolume;
  sfxBus.connect(master);

  const proceduralBus = ctx.createGain();
  proceduralBus.gain.value = 1;
  proceduralBus.connect(master);

  let filter: BiquadFilterNode | null = null;
  let panner: StereoPannerNode | null = null;
  let bgmConnected = false;
  try {
    const target = SUBCONSCIOUS_TARGETS[options.initialMode];
    if (typeof ctx.createBiquadFilter === "function") {
      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = target.frequency;
      filter.Q.value = target.q;
    }
    if (typeof ctx.createStereoPanner === "function") {
      panner = ctx.createStereoPanner();
      panner.pan.value = 0;
    }
    let tail: AudioNode = bgmBus;
    if (filter) {
      tail.connect(filter);
      tail = filter;
    }
    if (panner) {
      tail.connect(panner);
      tail = panner;
    }
    tail.connect(master);
    bgmConnected = true;
  } catch {
    bgmConnected = false;
  }
  if (!bgmConnected) {
    // Degrade to unfiltered BGM rather than losing music entirely.
    filter = null;
    panner = null;
    try {
      bgmBus.disconnect();
    } catch {
      // Nothing half-wired to clean up.
    }
    try {
      bgmBus.connect(master);
    } catch {
      // Everything is best-effort; the caller still gets the gain nodes.
    }
  }

  return {
    master,
    bgmBus,
    sfxBus,
    proceduralBus,
    filter,
    panner,
    noiseBuffer: createWhiteNoiseBuffer(ctx),
  };
}

/**
 * Pre-generates the 0.35 s white-noise buffer once per AudioContext. A small
 * LCG (rather than Math.random) keeps the paper-riffle texture reproducible.
 */
export function createWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  try {
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(
      1,
      Math.round(sampleRate * PROCEDURAL_SPEC.deckShuffle.noiseDurationS),
    );
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let state = 0x2f6e2b1;
    for (let index = 0; index < data.length; index++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      data[index] = (state / 0x100000000) * 2 - 1;
    }
    return buffer;
  } catch {
    return null;
  }
}

// ── Micro-synth helpers ──────────────────────────────────────────────────────

/** Short attack to `peak`, then exponential decay to the envelope floor at `end`. */
function scheduleAttackDecay(
  gain: AudioParam,
  start: number,
  peak: number,
  attack: number,
  end: number,
): void {
  gain.setValueAtTime(ENVELOPE_FLOOR, start);
  gain.linearRampToValueAtTime(peak, start + attack);
  gain.exponentialRampToValueAtTime(ENVELOPE_FLOOR, end);
}

function startTone(
  ctx: AudioContext,
  destination: AudioNode,
  type: OscillatorType,
  frequency: number,
  detuneCents: number,
  startAt: number,
  stopAt: number,
): void {
  const oscillator = ctx.createOscillator();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  oscillator.frequency.setValueAtTime(frequency, startAt);
  if (detuneCents !== 0) {
    oscillator.detune.value = detuneCents;
    oscillator.detune.setValueAtTime(detuneCents, startAt);
  }
  oscillator.connect(destination);
  oscillator.start(startAt);
  oscillator.stop(stopAt);
}

/** embraceGlow — harmonic glass chime: two slightly detuned sines. */
function playEmbraceGlow(ctx: AudioContext, destination: AudioNode): void {
  const spec = PROCEDURAL_SPEC.embraceGlow;
  const start = ctx.currentTime;
  const attackEnd = start + spec.attackS;
  const end = attackEnd + spec.decayS;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(ENVELOPE_FLOOR, start);
  gain.gain.linearRampToValueAtTime(spec.peakGain, attackEnd);
  gain.gain.exponentialRampToValueAtTime(ENVELOPE_FLOOR, end);
  gain.connect(destination);
  for (const frequency of spec.frequencies) {
    startTone(ctx, gain, "sine", frequency, spec.detuneCents, start, end + 0.02);
  }
}

/** deckShuffle — four short band-passed noise bursts whose centre rises 1400→2200 Hz. */
function playDeckShuffle(
  ctx: AudioContext,
  destination: AudioNode,
  noiseBuffer: AudioBuffer | null,
): void {
  if (!noiseBuffer) return;
  const spec = PROCEDURAL_SPEC.deckShuffle;
  const start = ctx.currentTime;
  const end = start + (spec.bursts - 1) * spec.spacingS + spec.burstS;

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = "bandpass";
  bandpass.Q.value = spec.q;
  bandpass.Q.setValueAtTime(spec.q, start);
  bandpass.frequency.value = spec.centreFromHz;
  bandpass.frequency.setValueAtTime(spec.centreFromHz, start);
  bandpass.frequency.exponentialRampToValueAtTime(spec.centreToHz, end);
  bandpass.connect(destination);

  const bufferDuration =
    typeof noiseBuffer.duration === "number" && noiseBuffer.duration > 0
      ? noiseBuffer.duration
      : spec.noiseDurationS;

  for (let index = 0; index < spec.bursts; index++) {
    const burstStart = start + index * spec.spacingS;
    const burstEnd = burstStart + spec.burstS;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const gain = ctx.createGain();
    scheduleAttackDecay(gain.gain, burstStart, spec.peakGain, spec.attackS, burstEnd);
    source.connect(gain);
    gain.connect(bandpass);
    // Spread reads across the pre-generated buffer so the bursts do not repeat identically.
    const offset = Math.min(
      index * 0.06,
      Math.max(0, bufferDuration - spec.burstS - 0.01),
    );
    source.start(burstStart, offset);
    source.stop(burstEnd + 0.006);
  }
}

/** fearHeartbeat — dual-thump sub-bass: 62→38 Hz, then 160 ms later 54→34 Hz. */
function playFearHeartbeat(ctx: AudioContext, destination: AudioNode): void {
  const spec = PROCEDURAL_SPEC.fearHeartbeat;
  const base = ctx.currentTime;
  for (const thump of spec.thumps) {
    const start = base + thump.startS;
    const dropEnd = start + thump.durationS;

    const oscillator = ctx.createOscillator();
    oscillator.type = "sine";
    oscillator.frequency.value = thump.fromHz;
    oscillator.frequency.setValueAtTime(thump.fromHz, start);
    oscillator.frequency.exponentialRampToValueAtTime(thump.toHz, dropEnd);

    const gain = ctx.createGain();
    scheduleAttackDecay(gain.gain, start, spec.peakGain, spec.attackS, dropEnd);

    oscillator.connect(gain);
    gain.connect(destination);
    oscillator.start(start);
    oscillator.stop(dropEnd + 0.04);
  }
}

/** warmPadBright / warmPadDark — triangle chord → 900 Hz low-pass, 350 ms swell + 400 ms release. */
function playWarmPad(ctx: AudioContext, destination: AudioNode, tone: "bright" | "dark"): void {
  const spec = PROCEDURAL_SPEC.warmPad;
  const frequencies = tone === "dark" ? spec.darkHz : spec.brightHz;
  const start = ctx.currentTime;
  const swellEnd = start + spec.swellS;
  const end = swellEnd + spec.releaseS;

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = spec.lowpassHz;
  lowpass.frequency.setValueAtTime(spec.lowpassHz, start);
  lowpass.Q.value = 0.7;

  const gain = ctx.createGain();
  scheduleAttackDecay(gain.gain, start, spec.peakGain, spec.swellS, end);

  lowpass.connect(gain);
  gain.connect(destination);
  for (const frequency of frequencies) {
    startTone(ctx, lowpass, "triangle", frequency, 0, start, end + 0.03);
  }
}

/** wakingChime — soft major-fifth chime (G4 + D5) for T7's peaceful wake. */
function playWakingChime(ctx: AudioContext, destination: AudioNode): void {
  const spec = PROCEDURAL_SPEC.wakingChime;
  const start = ctx.currentTime;
  const end = start + spec.attackS + spec.decayS;
  const gain = ctx.createGain();
  scheduleAttackDecay(gain.gain, start, spec.peakGain, spec.attackS, end);
  gain.connect(destination);
  for (const frequency of spec.frequencies) {
    startTone(ctx, gain, "sine", frequency, spec.detuneCents, start, end + 0.03);
  }
}

/**
 * Schedules one named micro-synth against an already-built context. Never
 * throws: missing AudioContext methods or partial node implementations simply
 * return false and leave gameplay untouched.
 */
export function playProceduralName(
  ctx: AudioContext,
  destination: AudioNode,
  name: ProceduralName,
  noiseBuffer: AudioBuffer | null = null,
): boolean {
  try {
    switch (name) {
      case "embraceGlow":
        playEmbraceGlow(ctx, destination);
        return true;
      case "deckShuffle":
        playDeckShuffle(ctx, destination, noiseBuffer);
        return true;
      case "fearHeartbeat":
        playFearHeartbeat(ctx, destination);
        return true;
      case "warmPadBright":
        playWarmPad(ctx, destination, "bright");
        return true;
      case "warmPadDark":
        playWarmPad(ctx, destination, "dark");
        return true;
      case "wakingChime":
        playWakingChime(ctx, destination);
        return true;
      default:
        return false;
    }
  } catch {
    return false;
  }
}
