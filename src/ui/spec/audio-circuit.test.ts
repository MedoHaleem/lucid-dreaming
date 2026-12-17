// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DreamSnapshot } from "../../game/types";
import { createHarness, setActiveLocation, takeFirst } from "../../test/helpers";
import { DreamAudio, PROCEDURAL_SPEC } from "../audio";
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
  panner: FakePanner;
  master: FakeGain;
  bgmBus: FakeGain;
  sfxBus: FakeGain;
  proceduralBus: FakeGain;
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
  const proceduralBus = gains.find(
    (gain) =>
      gain !== master &&
      gain !== bgmBus &&
      gain !== sfxBus &&
      master !== undefined &&
      gain.connections.includes(master),
  );
  const filter = nodesOf(ctx, FakeBiquad)[0];
  const panner = nodesOf(ctx, FakePanner)[0];
  if (!master || !bgmBus || !sfxBus || !proceduralBus || !filter || !panner) {
    throw new Error("Audio graph is incomplete");
  }
  ctx.nodes.length = 0;
  return { audio, ctx, filter, panner, master, bgmBus, sfxBus, proceduralBus };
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

  it("builds bgmBus → low-pass filter → panner → master → destination; SFX and procedural voices bypass the filter", () => {
    const { ctx, filter, panner, master, bgmBus, sfxBus, proceduralBus } = createRig();

    expect(filter.type).toBe("lowpass");
    expect(filter.frequency.value).toBe(18000);
    expect(filter.Q.value).toBe(0.7);
    expect(panner.pan.value).toBe(0);

    expect(bgmBus.connections).toEqual([filter]);
    expect(filter.connections).toEqual([panner]);
    expect(panner.connections).toEqual([master]);
    expect(master.connections).toEqual([ctx.destination]);
    expect(master.gain.value).toBe(1);

    expect(sfxBus.connections).toEqual([master]);
    expect(proceduralBus.connections).toEqual([master]);
    expect(bgmBus.connections).not.toContain(master);
    expect(sfxBus.connections).not.toContain(filter);
    expect(proceduralBus.connections).not.toContain(filter);
  });

  it("schedules lucid ↔ submerged targets with setTargetAtTime on cutoff and Q", () => {
    const { audio, ctx, filter } = createRig();

    ctx.currentTime = 2;
    audio.setSubconsciousMode("submerged");
    expect(filter.frequency.events).toContainEqual({
      type: "setTargetAtTime",
      value: 460,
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
      value: 18000,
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
    expect(filter.frequency.value).toBe(460);
    expect(filter.Q.value).toBe(1.4);
    // Already built at the target, so no setTargetAtTime transition is pending.
    expect(filter.frequency.events).toEqual([]);
    expect(filter.Q.events).toEqual([]);
  });

  it("awakenSweep runs an exponential 460 → 18000 Hz sweep over 0.55 s and returns Q to 0.7", () => {
    const { audio, ctx, filter } = createRig();
    audio.setSubconsciousMode("submerged");
    ctx.currentTime = 1;
    filter.frequency.events.length = 0;
    filter.Q.events.length = 0;

    audio.awakenSweep();

    expect(filter.frequency.events).toContainEqual({
      type: "setValueAtTime",
      value: 460,
      time: 1,
    });
    expect(filter.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 18000,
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
    expect(lastTarget()).toMatchObject({ value: 460 });

    // Re-syncing the same place must not schedule another transition.
    const scheduled = filter.frequency.events.length;
    audio.updateMood({ bright: 20, dark: 10 }, "grave");
    audio.setLocationContext("grave");
    expect(filter.frequency.events.length).toBe(scheduled);

    audio.setLocationContext("hospital");
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.setLocationContext("home");
    expect(audio.currentSubconsciousMode).toBe("lucid");
    expect(lastTarget()).toMatchObject({ value: 18000 });

    // Dark turn: the turnEnd cue submerges even in a lucid location.
    ctx.currentTime = 4;
    audio.playCue({ kind: "turnEnd" });
    expect(audio.currentSubconsciousMode).toBe("submerged");
    expect(lastTarget()).toMatchObject({ value: 460, time: 4 });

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
      value: 460,
      time: 3,
    });
    expect(filter.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 18000,
      time: 3.55,
    });

    ctx.currentTime = 5;
    audio.setSubconsciousMode("submerged");
    filter.frequency.events.length = 0;
    audio.playCue({ kind: "abilityRefresh", actorId: "ability:fight" });
    expect(audio.currentSubconsciousMode).toBe("lucid");
    expect(filter.frequency.events).toContainEqual({
      type: "exponentialRampToValueAtTime",
      value: 18000,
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

  it("deckShuffle: one pre-generated 0.35 s noise buffer, 4×45 ms band-pass bursts 55 ms apart, 1400→2200 Hz Q 2.2 peak 0.06", () => {
    const { audio, ctx } = createRig();
    const spec = PROCEDURAL_SPEC.deckShuffle;
    expect(ctx.buffers).toHaveLength(1);
    const noise = ctx.buffers[0]!;
    expect(noise.duration).toBeCloseTo(0.35, 5);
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
      value: 18000,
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
    expect(ctx.nodes).toHaveLength(0);

    audio.toggleMute();
    expect(audio.isMuted).toBe(false);
    ctx.nodes.length = 0;
    audio.playProcedural("embraceGlow");
    expect(nodesOf(ctx, FakeOscillator)).toHaveLength(2);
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
      audio.awakenSweep();
      audio.toggleMute();
      audio.toggleMute();
    }).not.toThrow();
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(audio.currentSubconsciousMode).toBe("lucid");
  });

  it("degrades to a direct bgmBus → master route when the filter or panner API is unavailable", () => {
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

    audioWindow.AudioContext = NoFilterContext;
    const first = new DreamAudio(false);
    expect(() => first.playProcedural("embraceGlow")).not.toThrow();
    const firstCtx = FakeAudioContext.instances.at(-1)!;
    const firstGains = nodesOf(firstCtx, FakeGain);
    const firstMaster = firstGains.find((gain) => gain.connections.includes(firstCtx.destination));
    const firstBgmBus = firstGains.find((gain) => Math.abs(gain.gain.value - 0.44) < 1e-9);
    expect(firstMaster).toBeTruthy();
    expect(firstBgmBus?.connections).toEqual([firstMaster]);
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
    expect(secondBgmBus?.connections).toEqual([secondMaster]);
    expect(nodesOf(secondCtx, FakeOscillator)).toHaveLength(2);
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
    expect(filter.frequency.events.at(-1)).toMatchObject({ type: "setTargetAtTime", value: 460 });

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
      value: 18000,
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
});
