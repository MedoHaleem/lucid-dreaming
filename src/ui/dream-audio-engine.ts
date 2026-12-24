import type { DreamCue } from "../game/types";

/**
 * Web Audio graph helpers, zero-asset procedural micro-synths and the master
 * "subconscious" low-pass + limiter for the VFX / tactile pass.
 *
 * This repo plays decoded AudioBufferSourceNodes (there are no <audio>
 * elements), so the spec's MediaElementSource checklist maps onto a buffer
 * graph instead:
 *
 *   BGM source → channel gain → bgmBus → StereoPanner ─┐
 *   SFX source → gain → sfxBus ─────────────────────────┼→ master low-pass → compressor → master → destination
 *   DreamSynth + procedural oscillators / noise → bus ──┘
 *
 * The low-pass now sits on the shared output path, so submerged / showCards
 * fan overlays muffle BGM, SFX and every chime together (was BGM-only in the
 * Phase 4.1 pass). A DynamicsCompressorNode follows it as a gentle limiter.
 *
 * Everything here is intentionally defensive: a missing or partial Web Audio
 * implementation must never throw into gameplay. Each node builder catches its
 * own construction failures and the caller keeps the whole init in try/catch.
 */

export type SubconsciousMode = "lucid" | "submerged";

interface SubconsciousTarget {
  /** Low-pass cutoff frequency in Hz. */
  readonly frequency: number;
  /** Filter resonance (BiquadFilterNode.Q). */
  readonly q: number;
  /** setTargetAtTime time constant in seconds. */
  readonly timeConstant: number;
}

/** VFX pass targets: lucid opens to 20 kHz, submerged muffles to 440 Hz. */
export const SUBCONSCIOUS_TARGETS: Record<SubconsciousMode, SubconsciousTarget> = {
  lucid: { frequency: 20000, q: 0.7, timeConstant: 0.25 },
  submerged: { frequency: 440, q: 1.4, timeConstant: 0.18 },
};

/** Awakening sweep: 440 Hz → 20 kHz over 0.55 s, Q back to 0.7. */
export const AWAKEN_SWEEP = {
  fromHz: 440,
  toHz: 20000,
  durationS: 0.55,
  q: 0.7,
} as const;

/** Master limiter settings (dB, dB, ratio, seconds). */
const MASTER_COMPRESSOR = {
  threshold: -14,
  knee: 14,
  ratio: 12,
  attackS: 0.003,
  releaseS: 0.18,
} as const;

/** Preallocated, reusable white-noise texture length (one second). */
const NOISE_BUFFER_SECONDS = 1;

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
    /** Shared preallocated white-noise buffer length (VFX pass: 1 s). */
    noiseDurationS: NOISE_BUFFER_SECONDS,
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

interface AudioGraphOptions {
  bgmVolume: number;
  sfxVolume: number;
  masterGain: number;
  /** Filter state to start in when the graph is built. */
  initialMode: SubconsciousMode;
}

interface AudioGraph {
  master: GainNode;
  bgmBus: GainNode;
  sfxBus: GainNode;
  proceduralBus: GainNode;
  /** Master low-pass shared by BGM, SFX, DreamSynth and legacy procedural voices. */
  filter: BiquadFilterNode | null;
  /** Master limiter after the filter, or null when unsupported. */
  compressor: DynamicsCompressorNode | null;
  panner: StereoPannerNode | null;
  noiseBuffer: AudioBuffer | null;
  /** Where another bus joins the shared chain. */
  entry: AudioNode;
}

/**
 * Builds the bus graph and the shared output chain:
 *
 *   bgmBus → panner ─┐
 *   sfxBus ──────────┼→ master low-pass → limiter compressor → master → destination
 *   proceduralBus ───┘
 *
 * The filter now colours every audible channel (not just BGM), so a submerged
 * state / showCards fan overlay muffle is genuinely a master muffle. If the
 * filter, compressor or panner API is unavailable or throws, the remaining
 * chain is still wired and finally falls back to plain bus → master, so audio
 * never dies because of one missing node.
 */
export function buildAudioGraph(ctx: AudioContext, options: AudioGraphOptions): AudioGraph {
  const master = ctx.createGain();
  master.gain.value = options.masterGain;
  master.connect(ctx.destination);

  const bgmBus = ctx.createGain();
  bgmBus.gain.value = options.bgmVolume;

  const sfxBus = ctx.createGain();
  sfxBus.gain.value = options.sfxVolume;

  const proceduralBus = ctx.createGain();
  proceduralBus.gain.value = 1;

  let filter: BiquadFilterNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let panner: StereoPannerNode | null = null;
  let connected = false;
  let entry: AudioNode = master;
  const target = SUBCONSCIOUS_TARGETS[options.initialMode];

  // Each optional node is built on its own so one unsupported API does not
  // disable the rest of the chain (e.g. no BiquadFilter still keeps the limiter).
  try {
    if (typeof ctx.createBiquadFilter === "function") {
      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = target.frequency;
      filter.Q.value = target.q;
    }
  } catch {
    filter = null;
  }
  try {
    if (typeof ctx.createDynamicsCompressor === "function") {
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = MASTER_COMPRESSOR.threshold;
      compressor.knee.value = MASTER_COMPRESSOR.knee;
      compressor.ratio.value = MASTER_COMPRESSOR.ratio;
      compressor.attack.value = MASTER_COMPRESSOR.attackS;
      compressor.release.value = MASTER_COMPRESSOR.releaseS;
    }
  } catch {
    compressor = null;
  }
  try {
    if (typeof ctx.createStereoPanner === "function") {
      panner = ctx.createStereoPanner();
      panner.pan.value = 0;
    }
  } catch {
    panner = null;
  }

  try {
    // Shared output chain: entry (filter, then compressor) → master.
    if (filter && compressor) filter.connect(compressor);
    const tail = compressor ?? filter ?? master;
    if (tail !== master) tail.connect(master);
    entry = filter ?? compressor ?? master;

    // BGM keeps its stereo pan before joining the shared chain.
    if (panner) {
      bgmBus.connect(panner);
      panner.connect(entry);
    } else {
      bgmBus.connect(entry);
    }
    sfxBus.connect(entry);
    proceduralBus.connect(entry);
    connected = true;
  } catch {
    connected = false;
  }

  if (!connected) {
    // Drop any half-wired effects and degrade to the plain bus → master route.
    for (const node of [panner, filter, compressor]) {
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        // Nothing half-wired to clean up.
      }
    }
    filter = null;
    compressor = null;
    panner = null;
    entry = master;
    for (const bus of [bgmBus, sfxBus, proceduralBus]) {
      try {
        bus.disconnect();
      } catch {
        // A bus that never connected has nothing to undo.
      }
      try {
        bus.connect(master);
      } catch {
        // Everything is best-effort; the caller still gets the gain nodes.
      }
    }
  }

  return {
    master,
    bgmBus,
    sfxBus,
    proceduralBus,
    filter,
    compressor,
    panner,
    noiseBuffer: createWhiteNoiseBuffer(ctx),
    entry,
  };
}

/**
 * Pre-generates the shared 1 s white-noise buffer once per AudioContext. A
 * small LCG (rather than Math.random) keeps the riffle / whoosh texture
 * reproducible. DreamSynth reuses the same buffer for its card whooshes.
 */
export function createWhiteNoiseBuffer(
  ctx: AudioContext,
  seconds: number = NOISE_BUFFER_SECONDS,
): AudioBuffer | null {
  try {
    const sampleRate = ctx.sampleRate || 44100;
    const duration = Number.isFinite(seconds) && seconds > 0 ? seconds : NOISE_BUFFER_SECONDS;
    const length = Math.max(1, Math.round(sampleRate * duration));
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

function startTone(
  ctx: AudioContext,
  destination: AudioNode,
  type: OscillatorType,
  frequency: number,
  detuneCents: number,
  startAt: number,
  stopAt: number,
  onEnded?: () => void,
): void {
  const oscillator = ctx.createOscillator();
  oscillator.type = type;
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
  let remaining = spec.frequencies.length;
  const onToneEnded = () => {
    remaining -= 1;
    if (remaining === 0) disconnectNodes(gain);
  };
  for (const frequency of spec.frequencies) {
    startTone(ctx, gain, "sine", frequency, spec.detuneCents, start, end + 0.02, onToneEnded);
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

  let remaining = spec.bursts;
  for (let index = 0; index < spec.bursts; index++) {
    const burstStart = start + index * spec.spacingS;
    const burstEnd = burstStart + spec.burstS;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const gain = ctx.createGain();
    scheduleAttackDecay(gain.gain, burstStart, spec.peakGain, spec.attackS, burstEnd);
    source.onended = () => {
      disconnectNodes(source, gain);
      remaining -= 1;
      if (remaining === 0) disconnectNodes(bandpass);
    };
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

    oscillator.onended = () => {
      disconnectNodes(oscillator, gain);
    };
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
  let remaining = frequencies.length;
  const onToneEnded = () => {
    remaining -= 1;
    if (remaining === 0) disconnectNodes(lowpass, gain);
  };
  for (const frequency of frequencies) {
    startTone(ctx, lowpass, "triangle", frequency, 0, start, end + 0.03, onToneEnded);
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
  let remaining = spec.frequencies.length;
  const onToneEnded = () => {
    remaining -= 1;
    if (remaining === 0) disconnectNodes(gain);
  };
  for (const frequency of spec.frequencies) {
    startTone(ctx, gain, "sine", frequency, spec.detuneCents, start, end + 0.03, onToneEnded);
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
