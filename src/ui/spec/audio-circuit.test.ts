// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DreamSnapshot } from "../../game/types";
import { createHarness, setActiveLocation, takeFirst } from "../../test/helpers";
import {
  BONUS_CHIME_FREQUENCIES,
  DreamAudio,
  PROCEDURAL_SPEC,
  RANK_CHIME,
  SYNTH_COOLDOWN_MS,
  WHOOSH_SPEC,
  rankChimeFrequency,
} from "../audio";
import { Board } from "../board";
import { BrowserHost } from "../browser-host";

/**
 * Phase 4.1 audio circuit tests.
 *
 * These run against a tiny in-memory Web Audio double so the real DreamAudio
 * wiring is exercised end-to-end (lazy context, BGM filter chain, mood
 * automation, every micro-synth) without needing a browser or a real
 * AudioContext. The double only implements the handful of node/param methods
 * the engine uses and records every scheduled automation event.
 */

type ParamEvent =
  | { type: "setValueAtTime"; value: number; time: number }
  | { type: "linearRampToValueAtTime"; value: number; time: number }
  | { type: "exponentialRampToValueAtTime"; value: number; time: number }
  | { type: "setTargetAtTime"; value: number; time: number; timeConstant: number }
  | { type: "cancelScheduledValues"; time: number };

class FakeParam {
  value: number;
  readonly events: ParamEvent[] = [];

  constructor(value: number) {
    this.value = value;
  }

  setValueAtTime(value: number, time: number): this {
    this.value = value;
    this.events.push({ type: "setValueAtTime", value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): this {
    this.value = value;
    this.events.push({ type: "linearRampToValueAtTime", value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    this.value = value;
    this.events.push({ type: "exponentialRampToValueAtTime", value, time });
    return this;
  }

  setTargetAtTime(value: number, time: number, timeConstant: number): this {
    this.value = value;
    this.events.push({ type: "setTargetAtTime", value, time, timeConstant });
    return this;
  }

  cancelScheduledValues(time: number): this {
    this.events.push({ type: "cancelScheduledValues", time });
    return this;
  }
}

class FakeNode {
  readonly connections: FakeNode[] = [];

  constructor(readonly kind: string) {}

  connect(destination: FakeNode): FakeNode {
    this.connections.push(destination);
    return destination;
  }

  disconnect(): void {
    this.connections.length = 0;
  }
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);

  constructor() {
    super("gain");
  }
}

class FakeBiquad extends FakeNode {
  type = "lowpass";
  readonly frequency = new FakeParam(350);
  readonly Q = new FakeParam(1);

  constructor() {
    super("biquad");
  }
}

class FakePanner extends FakeNode {
  readonly pan = new FakeParam(0);

  constructor() {
    super("panner");
  }
}

class FakeCompressor extends FakeNode {
  readonly threshold = new FakeParam(-24);
  readonly knee = new FakeParam(30);
  readonly ratio = new FakeParam(12);
  readonly attack = new FakeParam(0.003);
  readonly release = new FakeParam(0.25);

  constructor() {
    super("compressor");
  }
}

class FakeOscillator extends FakeNode {
  type: OscillatorType = "sine";
  readonly frequency = new FakeParam(440);
  readonly detune = new FakeParam(0);
  readonly starts: number[] = [];
  readonly stops: number[] = [];

  constructor() {
    super("oscillator");
  }

  start(when = 0): void {
    this.starts.push(when);
  }

  stop(when = 0): void {
    this.stops.push(when);
  }
}

class FakeBufferSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  readonly starts: { when: number; offset: number }[] = [];
  readonly stops: number[] = [];

  constructor() {
    super("bufferSource");
  }

  start(when = 0, offset = 0): void {
    this.starts.push({ when, offset });
  }

  stop(when = 0): void {
    this.stops.push(when);
  }
}

interface FakeBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  readonly destination = new FakeNode("destination");
  readonly nodes: FakeNode[] = [];
  readonly buffers: FakeBuffer[] = [];
  currentTime = 0;
  state: "running" | "suspended" | "closed" = "running";
  sampleRate = 48000;

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  protected track<T extends FakeNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }

  createGain(): FakeGain {
    return this.track(new FakeGain());
  }

  createBiquadFilter(): FakeBiquad {
    return this.track(new FakeBiquad());
  }

  createStereoPanner(): FakePanner {
    return this.track(new FakePanner());
  }

  createDynamicsCompressor(): FakeCompressor {
    return this.track(new FakeCompressor());
  }

  createOscillator(): FakeOscillator {
    return this.track(new FakeOscillator());
  }

  createBufferSource(): FakeBufferSource {
    return this.track(new FakeBufferSource());
  }

  createBuffer(numberOfChannels: number, length: number, sampleRate: number): FakeBuffer {
    const data = new Float32Array(length);
    const buffer: FakeBuffer = {
      numberOfChannels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: () => data,
    };
    this.buffers.push(buffer);
    return buffer;
  }

  resume(): Promise<void> {
    this.state = "running";
    return Promise.resolve();
  }

  decodeAudioData(): Promise<never> {
    return Promise.reject(new Error("decode is stubbed in the circuit double"));
  }

  close(): Promise<void> {
    this.state = "closed";
    return Promise.resolve();
  }
}

type WindowWithAudio = { AudioContext?: unknown; webkitAudioContext?: unknown };
const audioWindow = window as unknown as WindowWithAudio;
let savedAudioContext: unknown;
let savedWebkitAudioContext: unknown;
const globalWithFetch = globalThis as unknown as { fetch?: typeof fetch };
const windowWithFetch = window as unknown as { fetch?: typeof fetch };
let savedGlobalFetch: typeof fetch | undefined;
let savedWindowFetch: typeof fetch | undefined;
const offlineFetch = (() =>
  Promise.reject(new Error("offline circuit test"))) as unknown as typeof fetch;

function nodesOf<T extends FakeNode>(ctx: FakeAudioContext, ctor: new () => T): T[] {
  return ctx.nodes.filter((node): node is T => node instanceof ctor);
}

interface Rig {
  audio: DreamAudio;
  ctx: FakeAudioContext;
  filter: FakeBiquad;
  compressor: FakeCompressor;
  panner: FakePanner;
  master: FakeGain;
  bgmBus: FakeGain;
  sfxBus: FakeGain;
  proceduralBus: FakeGain;
  noiseBuffer: FakeBuffer;
}

/**
 * Creates a DreamAudio and lazily builds its graph by playing a chime, then
 * forgets the bootstrap nodes so each assertion sees only its own voices.
 */
function createRig(): Rig {
  const audio = new DreamAudio(false);
  audio.playProcedural("wakingChime");
  const ctx = FakeAudioContext.instances.at(-1);
  if (!ctx) throw new Error("AudioContext was not lazily created");
  const gains = nodesOf(ctx, FakeGain);
  const master = gains.find((gain) => gain.connections.includes(ctx.destination));
  const bgmBus = gains.find((gain) => Math.abs(gain.gain.value - 0.44) < 1e-9);
  const sfxBus = gains.find((gain) => Math.abs(gain.gain.value - 0.46) < 1e-9);
  const filter = nodesOf(ctx, FakeBiquad)[0];
  const compressor = nodesOf(ctx, FakeCompressor)[0];
  const panner = nodesOf(ctx, FakePanner)[0];
  const proceduralBus = gains.find(
    (gain) =>
      gain !== master &&
      gain !== bgmBus &&
      gain !== sfxBus &&
      filter !== undefined &&
      gain.connections.includes(filter),
  );
  const noiseBuffer = ctx.buffers[0];
  if (
    !master ||
    !bgmBus ||
    !sfxBus ||
    !proceduralBus ||
    !filter ||
    !compressor ||
    !panner ||
    !noiseBuffer
  ) {
    throw new Error("Audio graph is incomplete");
  }
  ctx.nodes.length = 0;
  return {
    audio,
    ctx,
    filter,
    compressor,
    panner,
    master,
    bgmBus,
    sfxBus,
    proceduralBus,
    noiseBuffer,
  };
}

describe("DreamAudio Phase 4.1 low-pass subconscious graph", () => {
  beforeEach(() => {
    FakeAudioContext.instances.length = 0;
    savedAudioContext = audioWindow.AudioContext;
    savedWebkitAudioContext = audioWindow.webkitAudioContext;
    savedGlobalFetch = globalWithFetch.fetch;
    savedWindowFetch = windowWithFetch.fetch;
    // toggleMute() wakes the BGM loader; keep the circuit test fully offline.
    globalWithFetch.fetch = offlineFetch;
    windowWithFetch.fetch = offlineFetch;
    audioWindow.AudioContext = FakeAudioContext;
  });

  afterEach(() => {
    audioWindow.AudioContext = savedAudioContext;
    audioWindow.webkitAudioContext = savedWebkitAudioContext;
    globalWithFetch.fetch = savedGlobalFetch;
    windowWithFetch.fetch = savedWindowFetch;
  });

  it("routes every bus through the shared low-pass and limiter: BGM → panner, SFX/procedural → filter → compressor → master", () => {
    const { ctx, filter, compressor, panner, master, bgmBus, sfxBus, proceduralBus } = createRig();

    expect(filter.type).toBe("lowpass");
    expect(filter.frequency.value).toBe(20000);
    expect(filter.Q.value).toBe(0.7);
    expect(panner.pan.value).toBe(0);
    expect(compressor.threshold.value).toBe(-14);
    expect(compressor.knee.value).toBe(14);
    expect(compressor.ratio.value).toBe(12);
    expect(compressor.attack.value).toBe(0.003);
    expect(compressor.release.value).toBe(0.18);

    expect(bgmBus.connections).toEqual([panner]);
    expect(panner.connections).toEqual([filter]);
    expect(sfxBus.connections).toEqual([filter]);
    expect(proceduralBus.connections).toEqual([filter]);
    expect(filter.connections).toEqual([compressor]);
    expect(compressor.connections).toEqual([master]);
    expect(master.connections).toEqual([ctx.destination]);
    expect(master.gain.value).toBe(1);

    // No audible bus bypasses the master low-pass.
    expect(bgmBus.connections).not.toContain(master);
    expect(sfxBus.connections).not.toContain(master);
    expect(proceduralBus.connections).not.toContain(master);
    expect(filter.connections).not.toContain(master);
  });

  it("schedules lucid ↔ submerged targets with setTargetAtTime on cutoff and Q", () => {
    const { audio, ctx, filter } = createRig();

    ctx.currentTime = 2;
    audio.setSubconsciousMode("submerged");
    expect(filter.frequency.events).toContainEqual({
      type: "setTargetAtTime",
      value: 440,
      time: 2,
      timeConstant: 0.18,
    });
    expect(filter.Q.events).toContainEqual({
      type: "setTargetAtTime",
      value: 1.4,
      time: 2,
      timeConstant: 0.18,
    });

    ctx.currentTime = 2.5;
    audio.setSubconsciousMode("lucid");
    expect(filter.frequency.events).toContainEqual({
      type: "setTargetAtTime",
      value: 20000,
      time: 2.5,
      timeConstant: 0.25,
    });
    expect(filter.Q.events).toContainEqual({
      type: "setTargetAtTime",
      value: 0.7,
      time: 2.5,
      timeConstant: 0.25,
    });
    expect(audio.currentSubconsciousMode).toBe("lucid");
  });

  it("remembers a mode requested before the context exists and builds the filter at that target", () => {
    const audio = new DreamAudio(false);
    audio.setSubconsciousMode("submerged");
    expect(audio.currentSubconsciousMode).toBe("submerged");

    audio.playProcedural("wakingChime");
    const ctx = FakeAudioContext.instances.at(-1);
    expect(ctx).toBeTruthy();
    const filter = nodesOf(ctx!, FakeBiquad)[0]!;
    expect(filter.frequency.value).toBe(440);
    expect(filter.Q.value).toBe(1.4);
    // Already built at the target, so no setTargetAtTime transition is pending.
    expect(filter.frequency.events).toEqual([]);
    expect(filter.Q.events).toEqual([]);
  });

  it("awakenSweep runs an exponential 440 → 20000 Hz sweep over 0.55 s and returns Q to 0.7", () => {
    const { audio, ctx, filter } = createRig();
    audio.setSubconsciousMode("submerged");
    ctx.currentTime = 1;
    filter.frequency.events.length = 0;
    filter.Q.events.length = 0;

    audio.awakenSweep();

    expect(filter.frequency.events).toContainEqual({
      type: "setValueAtTime",
      value: 440,
      time: 1,
    });
    expect(filter.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 20000,
      time: 1.55,
    });
    expect(filter.Q.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 0.7,
      time: 1.55,
    });
    expect(audio.currentSubconsciousMode).toBe("lucid");
  });

  it("submerges in grave/hospital and during dark turns, then surfaces at summary/finish or a sweep", () => {
    const { audio, ctx, filter } = createRig();
    const lastTarget = () =>
      filter.frequency.events.filter((event) => event.type === "setTargetAtTime").at(-1);

    audio.updateMood({ bright: 20, dark: 10 }, "grave");
    expect(audio.currentSubconsciousMode).toBe("submerged");
    expect(lastTarget()).toMatchObject({ value: 440 });

    // Re-syncing the same place must not schedule another transition.
    const scheduled = filter.frequency.events.length;
    audio.updateMood({ bright: 20, dark: 10 }, "grave");
    audio.setLocationContext("grave");
    expect(filter.frequency.events.length).toBe(scheduled);

    audio.setLocationContext("hospital");
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.setLocationContext("home");
    expect(audio.currentSubconsciousMode).toBe("lucid");
    expect(lastTarget()).toMatchObject({ value: 20000 });

    // Dark turn: the turnEnd cue submerges even in a lucid location.
    ctx.currentTime = 4;
    audio.playCue({ kind: "turnEnd" });
    expect(audio.currentSubconsciousMode).toBe("submerged");
    expect(lastTarget()).toMatchObject({ value: 440, time: 4 });

    // A mid-turn render still reports the same location: stay submerged.
    audio.updateMood({ bright: 20, dark: 10 }, "home");
    expect(audio.currentSubconsciousMode).toBe("submerged");

    // BrowserHost.present("summary") clears the dark-turn override.
    audio.setDarkTurn(false);
    expect(audio.currentSubconsciousMode).toBe("lucid");

    // BrowserHost.present("finished") / App.showSetup surface fully.
    audio.playCue({ kind: "turnEnd" });
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.resetSubconscious();
    expect(audio.currentSubconsciousMode).toBe("lucid");
  });

  it("unlockRoom and abilityRefresh cues trigger the awakening sweep", () => {
    const { audio, ctx, filter } = createRig();
    audio.setSubconsciousMode("submerged");
    ctx.currentTime = 3;
    filter.frequency.events.length = 0;

    audio.playCue({ kind: "unlockRoom" });
    expect(audio.currentSubconsciousMode).toBe("lucid");
    expect(filter.frequency.events).toContainEqual({
      type: "setValueAtTime",
      value: 440,
      time: 3,
    });
    expect(filter.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 20000,
      time: 3.55,
    });

    ctx.currentTime = 5;
    audio.setSubconsciousMode("submerged");
    filter.frequency.events.length = 0;
    audio.playCue({ kind: "abilityRefresh", actorId: "ability:fight" });
    expect(audio.currentSubconsciousMode).toBe("lucid");
    expect(filter.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 20000,
      time: 5.55,
    });
  });
});

describe("DreamAudio Phase 4.1 zero-asset procedural micro-synths", () => {
  beforeEach(() => {
    FakeAudioContext.instances.length = 0;
    savedAudioContext = audioWindow.AudioContext;
    savedWebkitAudioContext = audioWindow.webkitAudioContext;
    savedGlobalFetch = globalWithFetch.fetch;
    savedWindowFetch = windowWithFetch.fetch;
    globalWithFetch.fetch = offlineFetch;
    windowWithFetch.fetch = offlineFetch;
    audioWindow.AudioContext = FakeAudioContext;
  });

  afterEach(() => {
    audioWindow.AudioContext = savedAudioContext;
    audioWindow.webkitAudioContext = savedWebkitAudioContext;
    globalWithFetch.fetch = savedGlobalFetch;
    windowWithFetch.fetch = savedWindowFetch;
  });

  it("embraceGlow: two +4-cent sine voices at 587.33/880 Hz, 8 ms attack, 420 ms exponential decay, 0.08→0.0001", () => {
    const { audio, ctx, proceduralBus } = createRig();
    audio.playProcedural("embraceGlow");

    const oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators).toHaveLength(2);
    expect(oscillators.map((osc) => osc.type)).toEqual(["sine", "sine"]);
    expect(oscillators.map((osc) => osc.frequency.value)).toEqual([587.33, 880]);
    expect(oscillators.map((osc) => osc.detune.value)).toEqual([4, 4]);
    expect(oscillators.every((osc) => osc.starts[0] === 0)).toBe(true);
    expect(oscillators.every((osc) => osc.stops[0]! > 0.428)).toBe(true);

    const envelopes = nodesOf(ctx, FakeGain);
    expect(envelopes).toHaveLength(1);
    const envelope = envelopes[0]!;
    expect(envelope.connections).toEqual([proceduralBus]);
    expect(envelope.gain.events).toContainEqual({
      type: "setValueAtTime",
      value: 0.0001,
      time: 0,
    });
    expect(envelope.gain.events).toContainEqual({
      type: "linearRampToValueAtTime",
      value: 0.08,
      time: 0.008,
    });
    expect(envelope.gain.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 0.0001,
      time: 0.008 + 0.42,
    });
  });

  it("deckShuffle: one pre-generated 1 s noise buffer, 4×45 ms band-pass bursts 55 ms apart, 1400→2200 Hz Q 2.2 peak 0.06", () => {
    const { audio, ctx } = createRig();
    const spec = PROCEDURAL_SPEC.deckShuffle;
    expect(ctx.buffers).toHaveLength(1);
    const noise = ctx.buffers[0]!;
    expect(noise.duration).toBeCloseTo(1, 5);
    expect(noise.sampleRate).toBe(48000);
    expect(noise.getChannelData(0).some((sample) => Math.abs(sample) > 0.1)).toBe(true);

    audio.playProcedural("deckShuffle");
    const sources = nodesOf(ctx, FakeBufferSource);
    expect(sources).toHaveLength(4);
    sources.forEach((source, index) => {
      expect(source.buffer).toBe(noise);
      expect(source.starts[0]!.when).toBeCloseTo(index * spec.spacingS, 6);
      expect(source.stops[0]! - source.starts[0]!.when).toBeGreaterThanOrEqual(spec.burstS);
    });

    const bandpass = nodesOf(ctx, FakeBiquad)[0]!;
    expect(bandpass.type).toBe("bandpass");
    expect(bandpass.Q.value).toBe(2.2);
    expect(bandpass.frequency.events).toContainEqual({
      type: "setValueAtTime",
      value: 1400,
      time: 0,
    });
    const totalS = (spec.bursts - 1) * spec.spacingS + spec.burstS;
    expect(bandpass.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 2200,
      time: totalS,
    });

    const envelopes = nodesOf(ctx, FakeGain);
    expect(envelopes).toHaveLength(4);
    envelopes.forEach((envelope, index) => {
      const burstStart = index * spec.spacingS;
      expect(envelope.gain.events).toContainEqual({
        type: "linearRampToValueAtTime",
        value: 0.06,
        time: burstStart + spec.attackS,
      });
      expect(envelope.gain.events).toContainEqual({
        type: "exponentialRampToValueAtTime",
        value: 0.0001,
        time: burstStart + spec.burstS,
      });
    });

    // The same noise buffer is reused for later riffles (generated once).
    audio.playProcedural("deckShuffle");
    expect(ctx.buffers).toHaveLength(1);
    const allSources = nodesOf(ctx, FakeBufferSource);
    expect(allSources).toHaveLength(8);
    expect(allSources.every((source) => source.buffer === noise)).toBe(true);
  });

  it("fearHeartbeat: 62→38 Hz over 110 ms, then 160 ms later 54→34 Hz over 130 ms, sine, peak 0.14", () => {
    const { audio, ctx } = createRig();
    audio.playProcedural("fearHeartbeat");

    const oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators).toHaveLength(2);
    expect(oscillators.map((osc) => osc.type)).toEqual(["sine", "sine"]);
    expect(oscillators.map((osc) => osc.starts[0])).toEqual([0, 0.16]);

    expect(oscillators[0]!.frequency.events).toContainEqual({
      type: "setValueAtTime",
      value: 62,
      time: 0,
    });
    expect(oscillators[0]!.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 38,
      time: 0.11,
    });
    expect(oscillators[1]!.frequency.events).toContainEqual({
      type: "setValueAtTime",
      value: 54,
      time: 0.16,
    });
    expect(oscillators[1]!.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 34,
      time: 0.16 + 0.13,
    });

    const envelopes = nodesOf(ctx, FakeGain);
    expect(envelopes).toHaveLength(2);
    const attack = PROCEDURAL_SPEC.fearHeartbeat.attackS;
    expect(envelopes[0]!.gain.events).toContainEqual({
      type: "linearRampToValueAtTime",
      value: 0.14,
      time: attack,
    });
    expect(envelopes[1]!.gain.events).toContainEqual({
      type: "linearRampToValueAtTime",
      value: 0.14,
      time: 0.16 + attack,
    });
  });

  it("warmPadBright / warmPadDark: triangle chord → 900 Hz low-pass → 350 ms swell + 400 ms release at 0.05", () => {
    const { audio, ctx, proceduralBus } = createRig();
    audio.playProcedural("warmPadBright");

    let oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators.map((osc) => osc.type)).toEqual(["triangle", "triangle"]);
    expect(oscillators.map((osc) => osc.frequency.value)).toEqual([293.66, 440]);
    const lowpass = nodesOf(ctx, FakeBiquad)[0]!;
    expect(lowpass.type).toBe("lowpass");
    expect(lowpass.frequency.value).toBe(900);
    expect(oscillators.every((osc) => osc.connections[0] === lowpass)).toBe(true);

    const envelope = nodesOf(ctx, FakeGain)[0]!;
    expect(envelope.connections).toEqual([proceduralBus]);
    expect(lowpass.connections).toEqual([envelope]);
    expect(envelope.gain.events).toContainEqual({
      type: "linearRampToValueAtTime",
      value: 0.05,
      time: 0.35,
    });
    expect(envelope.gain.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 0.0001,
      time: 0.35 + 0.4,
    });
    expect(oscillators.every((osc) => osc.stops[0]! >= 0.35 + 0.4)).toBe(true);

    ctx.nodes.length = 0;
    audio.playProcedural("warmPadDark");
    oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators.map((osc) => osc.type)).toEqual(["triangle", "triangle"]);
    expect(oscillators.map((osc) => osc.frequency.value)).toEqual([293.66, 349.23]);
  });

  it("wakingChime is a soft major-fifth sine chime (392 + 587.33 Hz)", () => {
    const { audio, ctx, proceduralBus } = createRig();
    audio.playProcedural("wakingChime");

    const oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators).toHaveLength(2);
    expect(oscillators.map((osc) => osc.type)).toEqual(["sine", "sine"]);
    expect(oscillators.map((osc) => osc.frequency.value)).toEqual([392, 587.33]);
    expect(oscillators.every((osc) => osc.starts[0] === 0)).toBe(true);

    const envelopes = nodesOf(ctx, FakeGain);
    expect(envelopes).toHaveLength(1);
    const envelope = envelopes[0]!;
    expect(envelope.connections).toEqual([proceduralBus]);
    expect(envelope.gain.events).toContainEqual({
      type: "linearRampToValueAtTime",
      value: PROCEDURAL_SPEC.wakingChime.peakGain,
      time: PROCEDURAL_SPEC.wakingChime.attackS,
    });
    expect(envelope.gain.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 0.0001,
      time: PROCEDURAL_SPEC.wakingChime.attackS + PROCEDURAL_SPEC.wakingChime.decayS,
    });
  });

  it("playCue layers the procedural voices on top of the existing SFX mapping", () => {
    const { audio, ctx, filter } = createRig();

    audio.playCue({ kind: "embraceGlow", cardId: "bmem:0" });
    expect(nodesOf(ctx, FakeOscillator).map((osc) => osc.frequency.value)).toEqual([587.33, 880]);

    ctx.nodes.length = 0;
    audio.playCue({ kind: "deckShuffle" });
    expect(nodesOf(ctx, FakeBufferSource)).toHaveLength(4);

    ctx.nodes.length = 0;
    audio.playCue({ kind: "fearEnter", cardId: "fear:worst", appearances: 1 });
    const thumps = nodesOf(ctx, FakeOscillator);
    expect(thumps.map((osc) => osc.type)).toEqual(["sine", "sine"]);
    expect(thumps.map((osc) => osc.starts[0])).toEqual([0, 0.16]);
    expect(
      thumps.map(
        (osc) =>
          osc.frequency.events.find((event) => event.type === "setValueAtTime")?.value,
      ),
    ).toEqual([62, 54]);

    ctx.nodes.length = 0;
    audio.playCue({ kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "d" } });
    expect(nodesOf(ctx, FakeOscillator).map((osc) => osc.frequency.value)).toEqual([293.66, 349.23]);

    ctx.nodes.length = 0;
    audio.playCue({ kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "b" } });
    expect(nodesOf(ctx, FakeOscillator).map((osc) => osc.frequency.value)).toEqual([293.66, 440]);

    ctx.nodes.length = 0;
    audio.playCue({
      kind: "hearthSweep",
      sourceId: "loc:home",
      targetIds: ["dmem:0"],
      zoneFrom: "scene",
      zoneTo: "visions",
    });
    expect(nodesOf(ctx, FakeOscillator).map((osc) => osc.frequency.value)).toEqual([293.66, 440]);

    ctx.currentTime = 2;
    filter.frequency.events.length = 0;
    audio.playCue({ kind: "unlockRoom" });
    expect(audio.currentSubconsciousMode).toBe("lucid");
    expect(filter.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 20000,
      time: 2.55,
    });
  });

  it("respects mute — nothing is scheduled while muted and voices return when unmuted", () => {
    const { audio, ctx } = createRig();
    audio.toggleMute();
    expect(audio.isMuted).toBe(true);
    ctx.nodes.length = 0;

    audio.playProcedural("embraceGlow");
    audio.playProcedural("fearHeartbeat");
    audio.playProcedural("deckShuffle");
    audio.playCue({ kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "b" } });
    audio.playRankChime(2);
    audio.playScoreChime("bright");
    audio.playBonusChime(0);
    audio.playWhoosh();
    audio.playFearDread(1);
    expect(ctx.nodes).toHaveLength(0);

    audio.toggleMute();
    expect(audio.isMuted).toBe(false);
    ctx.nodes.length = 0;
    audio.playProcedural("embraceGlow");
    expect(nodesOf(ctx, FakeOscillator)).toHaveLength(2);
    expect(nodesOf(ctx, FakeOscillator).every((osc) => osc.type === "sine")).toBe(true);
    ctx.nodes.length = 0;
    audio.playRankChime(7);
    const chime = nodesOf(ctx, FakeOscillator);
    expect(chime).toHaveLength(1);
    expect(chime[0]!.type).toBe("triangle");
  });

  it("never throws and schedules nothing when AudioContext is missing entirely", () => {
    audioWindow.AudioContext = undefined;
    audioWindow.webkitAudioContext = undefined;
    const audio = new DreamAudio(false);
    expect(() => {
      audio.setSubconsciousMode("submerged");
      audio.setLocationContext("grave");
      audio.playProcedural("fearHeartbeat");
      audio.playProcedural("embraceGlow");
      audio.playCue({ kind: "deckShuffle" });
      audio.playCue({ kind: "embraceGlow", cardId: "bmem:0" });
      audio.playCue({ kind: "turnEnd" });
      audio.playCue({ kind: "unlockRoom" });
      audio.playRankChime(3);
      audio.playChime(8, "dark");
      audio.playChime(4, "score");
      audio.playScoreChime("tie");
      audio.playBonusChime(2);
      audio.playWhoosh(1.4);
      audio.playFearDread(3);
      audio.awakenSweep();
      audio.toggleMute();
      audio.toggleMute();
    }).not.toThrow();
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(audio.currentSubconsciousMode).toBe("lucid");
  });

  it("degrades gracefully when the filter, panner or compressor API is unavailable", () => {
    class NoFilterContext extends FakeAudioContext {
      override createBiquadFilter(): FakeBiquad {
        throw new Error("BiquadFilterNode unsupported");
      }
    }
    class NoPannerContext extends FakeAudioContext {
      override createStereoPanner(): FakePanner {
        throw new Error("StereoPannerNode unsupported");
      }
    }
    class NoEffectsContext extends FakeAudioContext {
      override createBiquadFilter(): FakeBiquad {
        throw new Error("BiquadFilterNode unsupported");
      }
      override createStereoPanner(): FakePanner {
        throw new Error("StereoPannerNode unsupported");
      }
      override createDynamicsCompressor(): FakeCompressor {
        throw new Error("DynamicsCompressorNode unsupported");
      }
    }

    audioWindow.AudioContext = NoFilterContext;
    const first = new DreamAudio(false);
    expect(() => first.playProcedural("embraceGlow")).not.toThrow();
    const firstCtx = FakeAudioContext.instances.at(-1)!;
    const firstGains = nodesOf(firstCtx, FakeGain);
    const firstMaster = firstGains.find((gain) => gain.connections.includes(firstCtx.destination));
    const firstBgmBus = firstGains.find((gain) => Math.abs(gain.gain.value - 0.44) < 1e-9);
    const firstCompressor = nodesOf(firstCtx, FakeCompressor)[0];
    const firstPanner = nodesOf(firstCtx, FakePanner)[0];
    expect(firstMaster).toBeTruthy();
    // No filter: the panner still feeds the limiter, then the master.
    expect(firstBgmBus?.connections).toEqual([firstPanner]);
    expect(firstPanner?.connections).toEqual([firstCompressor]);
    expect(firstCompressor?.connections).toEqual([firstMaster]);
    expect(nodesOf(firstCtx, FakeBiquad)).toHaveLength(0);
    expect(nodesOf(firstCtx, FakeOscillator)).toHaveLength(2);

    audioWindow.AudioContext = NoPannerContext;
    const second = new DreamAudio(false);
    expect(() => second.playProcedural("wakingChime")).not.toThrow();
    const secondCtx = FakeAudioContext.instances.at(-1)!;
    const secondGains = nodesOf(secondCtx, FakeGain);
    const secondMaster = secondGains.find((gain) =>
      gain.connections.includes(secondCtx.destination),
    );
    const secondBgmBus = secondGains.find((gain) => Math.abs(gain.gain.value - 0.44) < 1e-9);
    const secondFilter = nodesOf(secondCtx, FakeBiquad)[0];
    const secondCompressor = nodesOf(secondCtx, FakeCompressor)[0];
    expect(secondBgmBus?.connections).toEqual([secondFilter]);
    expect(secondFilter?.connections).toEqual([secondCompressor]);
    expect(secondCompressor?.connections).toEqual([secondMaster]);
    expect(nodesOf(secondCtx, FakePanner)).toHaveLength(0);
    expect(nodesOf(secondCtx, FakeOscillator)).toHaveLength(2);

    audioWindow.AudioContext = NoEffectsContext;
    const third = new DreamAudio(false);
    expect(() => third.playProcedural("wakingChime")).not.toThrow();
    const thirdCtx = FakeAudioContext.instances.at(-1)!;
    const thirdGains = nodesOf(thirdCtx, FakeGain);
    const thirdMaster = thirdGains.find((gain) => gain.connections.includes(thirdCtx.destination));
    const thirdBgmBus = thirdGains.find((gain) => Math.abs(gain.gain.value - 0.44) < 1e-9);
    const thirdSfxBus = thirdGains.find((gain) => Math.abs(gain.gain.value - 0.46) < 1e-9);
    const thirdProcedural = thirdGains.find(
      (gain) =>
        gain !== thirdMaster &&
        gain !== thirdBgmBus &&
        gain !== thirdSfxBus &&
        Math.abs(gain.gain.value - 1) < 1e-9,
    );
    expect(thirdBgmBus?.connections).toEqual([thirdMaster]);
    expect(thirdSfxBus?.connections).toEqual([thirdMaster]);
    expect(thirdProcedural?.connections).toEqual([thirdMaster]);
    expect(nodesOf(thirdCtx, FakeBiquad)).toHaveLength(0);
    expect(nodesOf(thirdCtx, FakeCompressor)).toHaveLength(0);
    expect(nodesOf(thirdCtx, FakeOscillator)).toHaveLength(2);
  });
});

describe("DreamSynth chimes, whooshes, cooldown and master-chain routing", () => {
  beforeEach(() => {
    FakeAudioContext.instances.length = 0;
    savedAudioContext = audioWindow.AudioContext;
    savedWebkitAudioContext = audioWindow.webkitAudioContext;
    savedGlobalFetch = globalWithFetch.fetch;
    savedWindowFetch = windowWithFetch.fetch;
    globalWithFetch.fetch = offlineFetch;
    windowWithFetch.fetch = offlineFetch;
    audioWindow.AudioContext = FakeAudioContext;
  });

  afterEach(() => {
    audioWindow.AudioContext = savedAudioContext;
    audioWindow.webkitAudioContext = savedWebkitAudioContext;
    globalWithFetch.fetch = savedGlobalFetch;
    windowWithFetch.fetch = savedWindowFetch;
  });

  it("rank chimes are triangle, rise a semitone per rank from 261.63 to 440 Hz, and dark is a lower sawtooth", () => {
    const { audio, ctx, proceduralBus } = createRig();
    audio.playRankChime(1);
    let oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators).toHaveLength(1);
    expect(oscillators[0]!.type).toBe("triangle");
    expect(oscillators[0]!.frequency.value).toBe(261.63);
    expect(oscillators[0]!.detune.value).toBe(RANK_CHIME.bright.detuneCents);
    expect(oscillators[0]!.starts[0]).toBe(0);
    const envelope = nodesOf(ctx, FakeGain)[0]!;
    expect(envelope.connections).toEqual([proceduralBus]);
    expect(envelope.gain.events).toContainEqual({
      type: "linearRampToValueAtTime",
      value: RANK_CHIME.bright.peakGain,
      time: RANK_CHIME.bright.attackS,
    });
    expect(envelope.gain.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 0.0001,
      time: RANK_CHIME.bright.attackS + RANK_CHIME.bright.decayS,
    });

    ctx.nodes.length = 0;
    audio.playRankChime(10);
    oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators).toHaveLength(1);
    expect(oscillators[0]!.type).toBe("triangle");
    expect(oscillators[0]!.frequency.value).toBe(440);

    ctx.nodes.length = 0;
    audio.playRankChime(3, "dark");
    oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators).toHaveLength(1);
    expect(oscillators[0]!.type).toBe("sawtooth");
    expect(oscillators[0]!.frequency.value).toBe(146.83);
    expect(oscillators[0]!.frequency.value).toBeLessThan(rankChimeFrequency(3, "bright"));
  });

  it("score chimes are three staggered notes: bright/tie triangles, dark low sawtooth", () => {
    const { audio, ctx } = createRig();
    audio.playScoreChime("bright");
    let oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators.map((osc) => osc.type)).toEqual(["triangle", "triangle", "triangle"]);
    expect(oscillators.map((osc) => osc.frequency.value)).toEqual([392, 493.88, 587.33]);
    expect(oscillators.map((osc) => osc.starts[0])).toEqual([0, 0.055, 0.11]);
    expect(nodesOf(ctx, FakeGain)).toHaveLength(3);

    ctx.nodes.length = 0;
    audio.playScoreChime("dark");
    oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators.map((osc) => osc.type)).toEqual(["sawtooth", "sawtooth", "sawtooth"]);
    expect(oscillators.map((osc) => osc.frequency.value)).toEqual([196, 233.08, 293.66]);
    expect(oscillators.map((osc) => osc.starts[0])).toEqual([0, 0.065, 0.13]);

    ctx.nodes.length = 0;
    audio.playScoreChime("tie");
    oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators.map((osc) => osc.frequency.value)).toEqual([349.23, 440, 523.25]);
    expect(oscillators.every((osc) => osc.type === "triangle")).toBe(true);
  });

  it("bonus chimes are the 330 → 392 → 523 Hz rising triangle triad (index 0..2)", () => {
    const { audio, ctx } = createRig();
    for (let index = 0; index < BONUS_CHIME_FREQUENCIES.length; index += 1) {
      ctx.nodes.length = 0;
      expect(audio.playBonusChime(index)).toBe(true);
      const oscillators = nodesOf(ctx, FakeOscillator);
      expect(oscillators).toHaveLength(1);
      expect(oscillators[0]!.type).toBe("triangle");
      expect(oscillators[0]!.frequency.value).toBe(BONUS_CHIME_FREQUENCIES[index]);
    }
    // Out-of-range indices clamp to the last triad note once its cooldown has passed.
    ctx.currentTime = 1;
    ctx.nodes.length = 0;
    audio.playBonusChime(99);
    expect(nodesOf(ctx, FakeOscillator)[0]!.frequency.value).toBe(523);
  });

  it("whoosh is band-pass white noise on the shared 1 s buffer; pitch scales the sweep into the master chain", () => {
    const { audio, ctx, noiseBuffer, proceduralBus } = createRig();
    expect(ctx.buffers).toHaveLength(1);
    expect(noiseBuffer.duration).toBe(1);

    audio.playWhoosh(1.5);
    const sources = nodesOf(ctx, FakeBufferSource);
    expect(sources).toHaveLength(1);
    expect(sources[0]!.buffer).toBe(noiseBuffer);
    expect(sources[0]!.starts[0]!.when).toBe(0);
    expect(sources[0]!.stops[0]!).toBeCloseTo(WHOOSH_SPEC.durationS + 0.02, 5);

    const bandpass = nodesOf(ctx, FakeBiquad)[0]!;
    expect(bandpass.type).toBe("bandpass");
    expect(bandpass.Q.value).toBe(WHOOSH_SPEC.q);
    expect(bandpass.frequency.events).toContainEqual({
      type: "setValueAtTime",
      value: 780,
      time: 0,
    });
    expect(bandpass.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 3600,
      time: WHOOSH_SPEC.durationS,
    });
    const gain = nodesOf(ctx, FakeGain)[0]!;
    expect(gain.connections).toEqual([bandpass]);
    expect(bandpass.connections).toEqual([proceduralBus]);
    expect(gain.gain.events).toContainEqual({
      type: "linearRampToValueAtTime",
      value: WHOOSH_SPEC.peakGain,
      time: WHOOSH_SPEC.attackS,
    });
    expect(nodesOf(ctx, FakeOscillator)).toHaveLength(0);

    // Extreme multipliers clamp to the pitch window (2.1 → 5040 Hz start).
    ctx.currentTime = 0.1;
    ctx.nodes.length = 0;
    audio.playWhoosh(99);
    const clamped = nodesOf(ctx, FakeBiquad)[0]!;
    expect(clamped.frequency.events).toContainEqual({
      type: "setValueAtTime",
      value: Number((WHOOSH_SPEC.centreFromHz * WHOOSH_SPEC.maxPitch).toFixed(2)),
      time: 0.1,
    });
    expect(clamped.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: Number((WHOOSH_SPEC.centreToHz * WHOOSH_SPEC.maxPitch).toFixed(2)),
      time: 0.1 + WHOOSH_SPEC.durationS,
    });
  });

  it("enforces a 45 ms per-key cooldown while allowing distinct keys immediately", () => {
    const { audio, ctx } = createRig();
    ctx.currentTime = 1;
    expect(audio.playRankChime(4)).toBe(true);
    expect(audio.playRankChime(4)).toBe(false);
    expect(nodesOf(ctx, FakeOscillator)).toHaveLength(1);

    // Different rank / bonus / score keys are independent.
    expect(audio.playRankChime(5)).toBe(true);
    expect(audio.playBonusChime(0)).toBe(true);
    expect(nodesOf(ctx, FakeOscillator)).toHaveLength(3);

    // 44 ms after the first rank 4, it is still cooling down.
    ctx.currentTime = 1 + (SYNTH_COOLDOWN_MS - 1) / 1000;
    ctx.nodes.length = 0;
    expect(audio.playRankChime(4)).toBe(false);
    expect(nodesOf(ctx, FakeOscillator)).toHaveLength(0);

    // One millisecond later the cooldown has elapsed.
    ctx.currentTime = 1 + (SYNTH_COOLDOWN_MS + 1) / 1000;
    expect(audio.playRankChime(4)).toBe(true);
    expect(nodesOf(ctx, FakeOscillator)).toHaveLength(1);

    // The whoosh key is likewise throttled and recovers after 45 ms.
    ctx.currentTime = 5;
    ctx.nodes.length = 0;
    expect(audio.playWhoosh()).toBe(true);
    expect(audio.playWhoosh()).toBe(false);
    expect(nodesOf(ctx, FakeBufferSource)).toHaveLength(1);
    ctx.currentTime = 5.05;
    expect(audio.playWhoosh(1.4)).toBe(true);
    expect(nodesOf(ctx, FakeBufferSource)).toHaveLength(2);

    // Score sides have their own cooldown keys.
    ctx.currentTime = 9;
    ctx.nodes.length = 0;
    expect(audio.playScoreChime("bright")).toBe(true);
    expect(audio.playScoreChime("bright")).toBe(false);
    expect(audio.playScoreChime("dark")).toBe(true);
    expect(nodesOf(ctx, FakeOscillator)).toHaveLength(6);
  });

  it("playCue maps runWind to a whoosh and dedupes a same-tick flip callback", () => {
    const { audio, ctx } = createRig();
    ctx.currentTime = 2;
    audio.playCue({ kind: "runWind", cardIds: ["bmem:0", "dmem:0"] });
    expect(nodesOf(ctx, FakeBufferSource)).toHaveLength(1);
    const bandpass = nodesOf(ctx, FakeBiquad)[0]!;
    expect(bandpass.type).toBe("bandpass");
    expect(bandpass.frequency.events).toContainEqual({
      type: "setValueAtTime",
      value: Number((WHOOSH_SPEC.centreFromHz * 1.18).toFixed(2)),
      time: 2,
    });
    expect(bandpass.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: Number((WHOOSH_SPEC.centreToHz * 1.18).toFixed(2)),
      time: 2 + WHOOSH_SPEC.durationS,
    });

    // The Board callback that fires for the same render shares the "whoosh" key.
    expect(audio.playWhoosh(1.18)).toBe(false);

    ctx.currentTime = 2.1;
    ctx.nodes.length = 0;
    audio.playCue({ kind: "turnEnd" });
    expect(nodesOf(ctx, FakeBufferSource)).toHaveLength(0);
    expect(nodesOf(ctx, FakeOscillator)).toHaveLength(0);
  });

  it("playChime aliases rank/score voices and playFearDread builds the optional low dread bed", () => {
    const { audio, ctx } = createRig();
    audio.playChime(8);
    let oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators.map((osc) => osc.type)).toEqual(["triangle"]);
    expect(oscillators[0]!.frequency.value).toBe(392);

    ctx.nodes.length = 0;
    audio.playChime(-3, "score");
    oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators.map((osc) => osc.type)).toEqual(["sawtooth", "sawtooth", "sawtooth"]);
    expect(oscillators.map((osc) => osc.frequency.value)).toEqual([196, 233.08, 293.66]);

    ctx.nodes.length = 0;
    audio.playChime(4, "dark");
    oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators[0]!.type).toBe("sawtooth");
    expect(oscillators[0]!.frequency.value).toBe(155.56);

    ctx.nodes.length = 0;
    audio.playChime(0, "score");
    oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators.map((osc) => osc.frequency.value)).toEqual([349.23, 440, 523.25]);

    ctx.nodes.length = 0;
    expect(audio.playFearDread(2)).toBe(true);
    oscillators = nodesOf(ctx, FakeOscillator);
    expect(oscillators.map((osc) => osc.type)).toEqual(["sawtooth", "triangle"]);
    expect(oscillators.map((osc) => osc.frequency.value)).toEqual([55, 77.78]);
    const lowpass = nodesOf(ctx, FakeBiquad).find((node) => node.type === "lowpass")!;
    expect(lowpass.frequency.value).toBe(320);
    expect(oscillators.every((osc) => osc.connections[0] === lowpass)).toBe(true);
    expect(nodesOf(ctx, FakeGain)[0]!.gain.events).toContainEqual({
      type: "linearRampToValueAtTime",
      value: 0.055,
      time: 0.18,
    });
  });

  it("muffles the synth bus at 440 Hz and recovers to 20 kHz through resyncSubconscious", () => {
    const { audio, ctx, filter, proceduralBus } = createRig();
    expect(proceduralBus.connections).toEqual([filter]);
    expect(filter.frequency.value).toBe(20000);

    ctx.currentTime = 4;
    audio.setSubconsciousMode("submerged");
    expect(filter.frequency.events.at(-1)).toMatchObject({
      type: "setTargetAtTime",
      value: 440,
    });

    // A voice scheduled while submerged lands on the same bus, so it is muffled too.
    ctx.nodes.length = 0;
    expect(audio.playWhoosh()).toBe(true);
    expect(nodesOf(ctx, FakeBiquad)[0]!.connections).toEqual([proceduralBus]);
    expect(proceduralBus.connections).toEqual([filter]);

    audio.resyncSubconscious();
    expect(audio.currentSubconsciousMode).toBe("lucid");
    expect(filter.frequency.events.at(-1)).toMatchObject({
      type: "setTargetAtTime",
      value: 20000,
    });
  });
});

describe("BrowserHost Phase 4.1 mood wiring", () => {
  beforeEach(() => {
    FakeAudioContext.instances.length = 0;
    savedAudioContext = audioWindow.AudioContext;
    savedWebkitAudioContext = audioWindow.webkitAudioContext;
    savedGlobalFetch = globalWithFetch.fetch;
    savedWindowFetch = windowWithFetch.fetch;
    globalWithFetch.fetch = offlineFetch;
    windowWithFetch.fetch = offlineFetch;
    audioWindow.AudioContext = FakeAudioContext;
    document.body.innerHTML =
      '<div id="page-paint"></div><main id="app"></main><div id="wrap"><div id="stage"></div>' +
      '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div></div>' +
      '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
  });

  afterEach(() => {
    audioWindow.AudioContext = savedAudioContext;
    audioWindow.webkitAudioContext = savedWebkitAudioContext;
    globalWithFetch.fetch = savedGlobalFetch;
    windowWithFetch.fetch = savedWindowFetch;
  });

  it("feeds the active location to the filter, submerges for turnEnd, and surfaces at summary/finished", async () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    setActiveLocation(dream, "grave");
    await dream.start();

    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    const { audio } = createRig();
    const finished: DreamSnapshot[] = [];
    const host = new BrowserHost({
      board,
      getDream: () => dream,
      onFinished: (snapshot) => finished.push(snapshot),
      audio,
      fast: true,
    });

    // render() passes the active location ("grave") into the filter context.
    await host.present({ type: "render" });
    expect(audio.currentSubconsciousMode).toBe("submerged");

    // The turnEnd cue submerges the music for the dark resolution.
    await host.present({ type: "cue", cue: { kind: "turnEnd" } });
    expect(audio.currentSubconsciousMode).toBe("submerged");

    // The place drifting into memory mid-turn must not surface the music yet.
    dream.zones.moveActiveLocationTo("memory");
    await host.present({ type: "render" });
    expect(audio.currentSubconsciousMode).toBe("submerged");

    // summary clears the dark-turn override as the modal opens.
    const summary = host.present({ type: "summary", lines: ["The grave recedes."] });
    expect(audio.currentSubconsciousMode).toBe("lucid");
    document.querySelector<HTMLButtonElement>('#dlg [data-action="continue"]')?.click();
    await summary;
    expect(audio.currentSubconsciousMode).toBe("lucid");

    // A second dark turn is cleared fully by `finished`, which notifies onFinished.
    await host.present({ type: "cue", cue: { kind: "turnEnd" } });
    expect(audio.currentSubconsciousMode).toBe("submerged");
    await host.present({ type: "finished" });
    expect(audio.currentSubconsciousMode).toBe("lucid");
    expect(finished).toHaveLength(1);

    board.stopAmbient();
  });

  it("submerges for the Dream House locked-room peek and resyncs when the glimpse closes", async () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    setActiveLocation(dream, "dream");
    const glimpseId = dream.zones.lockedRoomIdsInOrder[0]!;
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    const { audio, filter } = createRig();
    const host = new BrowserHost({
      board,
      getDream: () => dream,
      onFinished: () => {},
      audio,
      fast: true,
    });

    await host.present({ type: "render" });
    expect(audio.currentSubconsciousMode).toBe("lucid");
    const pending = host.present({
      type: "showCards",
      title: "A glimpse of the locked room. It stays face up.",
      cardIds: [glimpseId],
      buttonLabel: "Continue",
    });

    // The peek modal itself submerges the music while it is open.
    expect(audio.currentSubconsciousMode).toBe("submerged");
    expect(filter.frequency.events.at(-1)).toMatchObject({ type: "setTargetAtTime", value: 440 });

    const close = [...document.querySelectorAll<HTMLButtonElement>("#dlg button")].find(
      (item) => item.textContent === "Continue",
    );
    expect(close).toBeTruthy();
    close!.click();
    await pending;

    // Closing the glimpse re-evaluates the stored state (Dream House is lucid).
    expect(audio.currentSubconsciousMode).toBe("lucid");
    expect(filter.frequency.events.at(-1)).toMatchObject({
      type: "setTargetAtTime",
      value: 20000,
    });
  });

  it("still resyncs the filter if the peek dialog throws", async () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    setActiveLocation(dream, "dream");
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    const { audio } = createRig();
    const host = new BrowserHost({
      board,
      getDream: () => dream,
      onFinished: () => {},
      audio,
      fast: true,
    });
    await host.present({ type: "render" });
    document.getElementById("dlg")?.remove();

    await expect(
      host.present({
        type: "showCards",
        title: "A glimpse of the locked room. It stays face up.",
        cardIds: [dream.zones.lockedRoomIdsInOrder[0]!],
        buttonLabel: "Continue",
      }),
    ).rejects.toThrow("Missing element #dlg");
    expect(audio.currentSubconsciousMode).toBe("lucid");
  });

  it("preserves waking pose filter across post-finish updateMood and silences BGM even when muted", () => {
    const { audio, ctx } = createRig();
    audio.resetSubconscious();
    audio.playWaking({ bright: 5, dark: 18 });
    audio.setSubconsciousMode("submerged");

    // Post-finish syncBoard() calls updateMood(..., null, ...); must not overwrite waking filter.
    audio.updateMood({ bright: 5, dark: 18 }, null);
    expect(audio.currentSubconsciousMode).toBe("submerged");

    // Resetting mood for a new dream restores normal updateMood behavior.
    audio.resetMood();
    audio.updateMood({ bright: 10, dark: 2 }, null);
    expect(audio.currentSubconsciousMode).toBe("lucid");

    // Muted playWaking still marks wakingActive so unmuting does not resume BGM.
    audio.toggleMute();
    audio.playWaking({ bright: 12, dark: 4 });
    audio.setSubconsciousMode("submerged");
    audio.updateMood({ bright: 12, dark: 4 }, null);
    expect(audio.currentSubconsciousMode).toBe("submerged");

    // Interrupted AudioContext (iOS WebKit) is resumed on unmute/interaction.
    const mutableCtx = ctx as { state: string };
    mutableCtx.state = "interrupted";
    audio.toggleMute();
    expect(ctx.state).toBe("running");
  });

  it("cancels in-flight BGM transition and fallback waking MP3 on waking/reset", async () => {
    const { audio, ctx } = createRig();
    const internal = audio as unknown as {
      transitionTo(mood: "neutral" | "bright" | "dark"): Promise<void>;
      loadBgm: (...args: unknown[]) => Promise<unknown>;
      loadSfx: (...args: unknown[]) => Promise<unknown>;
      activeChannel: unknown;
      activeStinger: { source: FakeBufferSource } | null;
      sfxBuffers: Map<string, FakeBuffer>;
    };

    // 1. In-flight BGM transition with activeChannel === null must not start after playWaking().
    let resolveBgm!: (buf: FakeBuffer) => void;
    internal.loadBgm = () =>
      new Promise((resolve) => {
        resolveBgm = resolve;
      });
    const bgmPending = internal.transitionTo("neutral");
    audio.playWaking({ bright: 15, dark: 5 });
    resolveBgm(ctx.createBuffer(1, 48000 * 60, 48000));
    await bgmPending;
    expect(internal.activeChannel).toBeNull();

    // 2. Fallback wake MP3 loaded asynchronously must not play after resetMood().
    audio.resetMood();
    let resolveWakeSfx!: (buf: FakeBuffer) => void;
    internal.loadSfx = () =>
      new Promise((resolve) => {
        resolveWakeSfx = resolve;
      });
    const sourcesBefore = ctx.nodes.filter((node) => node instanceof FakeBufferSource).length;
    audio.playWaking({ bright: 15, dark: 5 });
    audio.resetMood();
    resolveWakeSfx(ctx.createBuffer(1, 48000 * 5, 48000));
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.nodes.filter((node) => node instanceof FakeBufferSource).length).toBe(sourcesBefore);

    // 3. Cached fallback wake MP3 is tracked as activeStinger and stopped on resetMood().
    const cachedWake = ctx.createBuffer(1, 48000 * 5, 48000);
    internal.sfxBuffers.set("wake_bright", cachedWake);
    audio.playWaking({ bright: 15, dark: 5 });
    expect(internal.activeStinger).not.toBeNull();
    const stingerSource = internal.activeStinger!.source;
    audio.resetMood();
    expect(internal.activeStinger).toBeNull();
    expect(stingerSource.stops).toHaveLength(1);
  });
});
