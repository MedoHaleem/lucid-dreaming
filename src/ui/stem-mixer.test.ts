// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { DreamAudio } from "./audio";
import { computeStemMix, StemMixer } from "./stem-mixer";
import { setStudioManifestForTest, type StudioManifest } from "./studio-assets";

const TEST_MANIFEST: StudioManifest = {
  version: 1,
  loops: {},
  morphs: {
    fear_1_to_2: { url: "./assets/cards/morphs/fear_1_to_2.webm", posterUrl: "./assets/cards/morphs/fear_stage_2.webp", bytes: 180000, durationS: 3.6 },
    fear_2_to_3: { url: "./assets/cards/morphs/fear_2_to_3.webm", posterUrl: "./assets/cards/morphs/fear_stage_3.webp", bytes: 180000, durationS: 3.8 },
    transmute_starlight: { url: "./assets/cards/morphs/transmute_starlight.webm", posterUrl: "./assets/cards/morphs/dmem_transmuted.webp", bytes: 180000, durationS: 3.6 },
  },
  parallax: {},
  stems: {
    durationS: 116,
    loopStart: 0,
    loopEnd: 116,
    tracks: {
      core: { url: "./assets/music/stems/core.ogg", bytes: 1500000, durationS: 116 },
      bright: { url: "./assets/music/stems/bright.ogg", bytes: 1500000, durationS: 116 },
      dark: { url: "./assets/music/stems/dark.ogg", bytes: 1500000, durationS: 116 },
      tension: { url: "./assets/music/stems/tension.ogg", bytes: 1500000, durationS: 116 },
    },
  },
  stingers: {
    wake_bright: { url: "./assets/music/stingers/wake_bright.ogg", bytes: 200000, durationS: 16 },
    wake_dark: { url: "./assets/music/stingers/wake_dark.ogg", bytes: 200000, durationS: 16 },
    wake_tie: { url: "./assets/music/stingers/wake_tie.ogg", bytes: 200000, durationS: 16 },
  },
};

function makeFakeAudioContext() {
  const started: { when: number; offset: number; loopStart: number; loopEnd: number; loop: boolean }[] = [];
  const gains: { value: number; setTargetAtTime: ReturnType<typeof vi.fn>; setValueAtTime: ReturnType<typeof vi.fn>; linearRampToValueAtTime: ReturnType<typeof vi.fn>; cancelScheduledValues: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn> }[] = [];
  const gainNodes: { gain: ReturnType<typeof makeParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
  const filters: { type: string; frequency: { value: number; setTargetAtTime: ReturnType<typeof vi.fn>; cancelScheduledValues: ReturnType<typeof vi.fn>; setValueAtTime: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn> }; Q: { value: number; setTargetAtTime: ReturnType<typeof vi.fn>; cancelScheduledValues: ReturnType<typeof vi.fn>; setValueAtTime: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn> }; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
  const edges: { from: unknown; to: unknown }[] = [];
  const sources: { buffer: unknown; loop: boolean; loopStart: number; loopEnd: number; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn> }[] = [];

  const makeParam = (initial = 0) => {
    const p = {
      value: initial,
      setValueAtTime: vi.fn((v: number) => {
        p.value = v;
      }),
      setTargetAtTime: vi.fn((v: number) => {
        p.value = v;
      }),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    };
    return p;
  };

  const trackConnect = <T extends { connect?: unknown }>(node: T): T => {
    node.connect = vi.fn((target: unknown) => {
      edges.push({ from: node, to: target });
      return target;
    });
    return node;
  };

  const ctx = {
    currentTime: 1.5,
    sampleRate: 48000,
    state: "running",
    destination: {},
    resume: vi.fn(async () => {}),
    decodeAudioData: vi.fn(async () => ({ duration: 116, numberOfChannels: 2, sampleRate: 48000 })),
    createGain: vi.fn(() => {
      const param = makeParam(1);
      const gainObj = trackConnect({
        gain: param,
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      gains.push(param);
      gainNodes.push(gainObj);
      return gainObj;
    }),
    createOscillator: vi.fn(() =>
      trackConnect({
        type: "triangle",
        frequency: makeParam(440),
        detune: makeParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      }),
    ),
    createBiquadFilter: vi.fn(() => {
      const f = trackConnect({
        type: "lowpass",
        frequency: makeParam(20000),
        Q: makeParam(0.7),
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      filters.push(f);
      return f;
    }),
    createDynamicsCompressor: vi.fn(() =>
      trackConnect({
        threshold: makeParam(-14),
        knee: makeParam(14),
        ratio: makeParam(12),
        attack: makeParam(0.003),
        release: makeParam(0.18),
        connect: vi.fn(),
        disconnect: vi.fn(),
      }),
    ),
    createStereoPanner: vi.fn(() =>
      trackConnect({
        pan: makeParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      }),
    ),
    createBuffer: vi.fn(() => ({
      duration: 1,
      getChannelData: () => new Float32Array(48000),
    })),
    createBufferSource: vi.fn(() => {
      const src = trackConnect({
        buffer: null as unknown,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        connect: vi.fn(),
        disconnect: vi.fn(),
        stop: vi.fn(),
        start: vi.fn((when = 0, offset = 0) => {
          started.push({
            when,
            offset,
            loopStart: src.loopStart,
            loopEnd: src.loopEnd,
            loop: src.loop,
          });
        }),
      });
      sources.push(src);
      return src;
    }),
  };
  const reaches = (from: unknown, target: unknown): boolean => {
    const visited = new Set<unknown>();
    const queue: unknown[] = [from];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur === target) return true;
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const edge of edges) {
        if (edge.from === cur) queue.push(edge.to);
      }
    }
    return false;
  };
  return { ctx: ctx as unknown as AudioContext, started, gains, gainNodes, filters, edges, sources, reaches };
}

afterEach(() => {
  setStudioManifestForTest(undefined);
  vi.unstubAllGlobals();
});

describe("computeStemMix", () => {
  it("anchors core on ties and crossfades bright/dark stems cleanly", () => {
    expect(computeStemMix({ bright: 10, dark: 10 })).toEqual({
      core: 0.78,
      bright: 0,
      dark: 0,
      tension: 0,
    });

    const brightLead = computeStemMix({ bright: 24, dark: 8 }, { enemies: 1, allies: 2 });
    expect(brightLead.core).toBe(0.78);
    expect(brightLead.bright).toBeCloseTo(0.475, 3);
    expect(brightLead.dark).toBe(0);
    expect(brightLead.tension).toBe(0);

    const darkDanger = computeStemMix({ bright: 5, dark: 25 }, { enemies: 3, allies: 1 });
    expect(darkDanger.core).toBe(0.78);
    expect(darkDanger.bright).toBe(0);
    expect(darkDanger.dark).toBeGreaterThan(0.6);
    expect(darkDanger.tension).toBeCloseTo(0.71, 2);
  });
});

describe("StemMixer", () => {
  it("starts all 4 stems on the exact same AudioContext timestamp with matching loopStart/loopEnd", async () => {
    const { ctx, started } = makeFakeAudioContext();
    const fetchMock = vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(16),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const mixer = new StemMixer(ctx, ctx.destination as unknown as AudioNode);
    const ok = await mixer.loadAndStart(TEST_MANIFEST, {
      core: 0.78,
      bright: 0.4,
      dark: 0,
      tension: 0.35,
    });

    expect(ok).toBe(true);
    expect(mixer.isActive).toBe(true);
    expect(started).toHaveLength(4);
    const timestamps = new Set(started.map((s) => s.when));
    expect(timestamps.size).toBe(1);
    expect(started.every((s) => s.loop && s.loopStart === 0 && s.loopEnd === 116)).toBe(true);
  });

  it("shares the 440 Hz subconscious BiquadFilterNode with DreamSynth via DreamAudio", async () => {
    setStudioManifestForTest(TEST_MANIFEST);
    const fake = makeFakeAudioContext();
    vi.stubGlobal("AudioContext", function FakeAudioCtor() {
      return fake.ctx;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(16),
      })),
    );

    const audio = new DreamAudio(false);
    document.dispatchEvent(new Event("pointerdown"));
    await new Promise((r) => setTimeout(r, 20));

    // Verify graph wiring: all 4 stem sources + DreamSynth reach the SAME shared master filter.
    const masterFilter = fake.filters[0];
    expect(masterFilter).toBeDefined();
    expect(fake.sources).toHaveLength(4);
    expect(fake.sources.every((src) => fake.reaches(src, masterFilter))).toBe(true);
    // `buildAudioGraph` creates [master(0), bgmBus(1), sfxBus(2), proceduralBus(3)].
    const bgmBus = fake.gainNodes[1];
    const proceduralBus = fake.gainNodes[3];
    const stemGainNodes = fake.gainNodes.slice(4, 8);
    expect(stemGainNodes).toHaveLength(4);
    expect(stemGainNodes.every((g) => fake.edges.some((e) => e.from === g && e.to === bgmBus))).toBe(true);
    expect(fake.reaches(bgmBus, masterFilter)).toBe(true);
    expect(fake.reaches(proceduralBus, masterFilter)).toBe(true);

    audio.playChime(1, "bright");
    const synthGain = fake.gainNodes[fake.gainNodes.length - 1];
    expect(fake.edges.some((e) => e.from === synthGain && e.to === proceduralBus)).toBe(true);

    audio.setSubconsciousMode("submerged");
    expect(masterFilter?.frequency.setTargetAtTime).toHaveBeenCalledWith(440, 1.5, 0.18);
    audio.setSubconsciousMode("lucid");
    expect(masterFilter?.frequency.setTargetAtTime).toHaveBeenCalledWith(20000, 1.5, 0.25);
  });

  it("decodes data:audio/ogg;base64 stems via atob without calling fetch", async () => {
    const { ctx, started } = makeFakeAudioContext();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const dataUrl = "data:audio/ogg;base64,T2dnUwACAAAAAAAAAAA=";
    const dataManifest: StudioManifest = {
      ...TEST_MANIFEST,
      stems: {
        ...TEST_MANIFEST.stems,
        tracks: {
          core: { url: dataUrl, bytes: 16, durationS: 116 },
          bright: { url: dataUrl, bytes: 16, durationS: 116 },
          dark: { url: dataUrl, bytes: 16, durationS: 116 },
          tension: { url: dataUrl, bytes: 16, durationS: 116 },
        },
      },
    };

    const mixer = new StemMixer(ctx, ctx.destination as unknown as AudioNode);
    const ok = await mixer.loadAndStart(dataManifest, { core: 0.78, bright: 0, dark: 0, tension: 0 });
    expect(ok).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(started).toHaveLength(4);
  });

  it("falls back cleanly to embedded BGM when manifest or fetch fails", async () => {
    const { ctx } = makeFakeAudioContext();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404 })));

    const mixer = new StemMixer(ctx, ctx.destination as unknown as AudioNode);
    const ok = await mixer.loadAndStart(TEST_MANIFEST, { core: 0.78, bright: 0, dark: 0, tension: 0 });
    expect(ok).toBe(false);
    expect(mixer.isActive).toBe(false);
  });

  it("silences stems during playWaking, prevents stacked stingers, and stops them on resetMood", async () => {
    setStudioManifestForTest(TEST_MANIFEST);
    const fake = makeFakeAudioContext();
    vi.stubGlobal("AudioContext", function FakeAudioCtor() {
      return fake.ctx;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(16),
      })),
    );

    const audio = new DreamAudio(false);
    document.dispatchEvent(new Event("pointerdown"));
    await new Promise((r) => setTimeout(r, 20));

    // Stem gain nodes are indices 4..7 after [master, bgmBus, sfxBus, proceduralBus].
    const stemGains = fake.gainNodes.slice(4, 8);
    expect(stemGains[0]!.gain.value).toBeCloseTo(0.78, 2);

    // First waking stinger silences all stems and plays a stinger source.
    audio.playWaking({ bright: 20, dark: 5 });
    await new Promise((r) => setTimeout(r, 20));
    expect(stemGains.every((g) => g.gain.value === 0)).toBe(true);
    expect(fake.sources).toHaveLength(5);
    const firstStinger = fake.sources[4]!;

    // A score update while still on the waking screen must not restart the BGM stems.
    audio.updateMood({ bright: 25, dark: 5 });
    expect(stemGains.every((g) => g.gain.value === 0)).toBe(true);

    // Starting a second waking stinger stops the first instead of overlapping.
    audio.playWaking({ bright: 2, dark: 18 });
    await new Promise((r) => setTimeout(r, 20));
    expect(firstStinger.stop).toHaveBeenCalled();
    const secondStinger = fake.sources[5]!;

    // Starting a new dream (resetMood) stops the active stinger and restores core bed.
    audio.resetMood();
    expect(secondStinger.stop).toHaveBeenCalled();
    expect(stemGains[0]!.gain.value).toBeCloseTo(0.78, 2);
    audio.dispose();
  });

  it("brings the stem mix back for a base dream after an expansion ending", async () => {
    setStudioManifestForTest(TEST_MANIFEST);
    const fake = makeFakeAudioContext();
    vi.stubGlobal("AudioContext", function FakeAudioCtor() {
      return fake.ctx;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(16),
      })),
    );
    const settle = () => new Promise((r) => setTimeout(r, 20));
    const playingLoops = () =>
      fake.sources.filter((src) => src.loop && src.start.mock.calls.length > 0 && src.stop.mock.calls.length === 0);

    const audio = new DreamAudio(false);
    document.dispatchEvent(new Event("pointerdown"));
    await settle();
    expect(playingLoops()).toHaveLength(4);

    audio.setSoundtrackMode("expansion");
    audio.resetMood();
    await settle();
    audio.playWaking({ bright: 20, dark: 5 });
    await settle();
    expect(playingLoops().length).toBeLessThan(4);

    // "Dream again" returns to the title while the ending music still plays.
    audio.setSoundtrackMode("base");
    audio.resetMood();
    await settle();
    const stems = playingLoops();
    expect(stems).toHaveLength(4);
    expect(new Set(stems.map((src) => src.start.mock.calls[0]![0])).size).toBe(1);

    // Only those four loops: no single-track fallback plays on top of them.
    audio.updateMood({ bright: 20, dark: 2 }, "home", { allies: 1, enemies: 0 });
    await settle();
    expect(playingLoops()).toEqual(stems);
    const stemGains = stems.map((src) => fake.edges.find((edge) => edge.from === src)!.to as { gain: { value: number } });
    expect(stemGains[0]!.gain.value).toBeCloseTo(0.78, 2);
    expect(stemGains[1]!.gain.value).toBeGreaterThan(0);
    audio.dispose();
  });

  it("stays silent while the tab is hidden, whatever plays, and returns unless muted", async () => {
    setStudioManifestForTest(TEST_MANIFEST);
    const fake = makeFakeAudioContext();
    const ctx = fake.ctx as unknown as { state: string; resume(): Promise<void>; suspend(): Promise<void> };
    ctx.resume = vi.fn(async () => {
      ctx.state = "running";
    });
    ctx.suspend = vi.fn(async () => {
      ctx.state = "suspended";
    });
    vi.stubGlobal("AudioContext", function FakeAudioCtor() {
      return fake.ctx;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(16),
      })),
    );
    let hidden = false;
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    const setHidden = (value: boolean): void => {
      hidden = value;
      document.dispatchEvent(new Event("visibilitychange"));
    };
    const settle = () => new Promise((r) => setTimeout(r, 20));

    const audio = new DreamAudio(false);
    try {
      document.dispatchEvent(new Event("pointerdown"));
      await settle();
      setHidden(true);
      expect(ctx.state).toBe("suspended");

      // Every way a cue can sound: a sample, a synth voice, a chime and the ending.
      const sources = fake.sources.length;
      audio.playSfx("ability_refresh");
      audio.playProcedural("wakingChime");
      audio.playChime(1, "bright");
      audio.playCue({ kind: "darkSinge", cardId: "bmem:0" });
      await settle();
      expect(fake.sources).toHaveLength(sources);
      audio.playWaking({ bright: 20, dark: 5 });
      audio.resetMood();
      await settle();
      expect(ctx.state).toBe("suspended");
      expect(ctx.resume).not.toHaveBeenCalled();

      setHidden(false);
      expect(ctx.state).toBe("running");

      // Hidden while a resume is still pending: that one is called off too.
      ctx.state = "suspended";
      const suspends = vi.mocked(ctx.suspend).mock.calls.length;
      setHidden(true);
      expect(ctx.suspend).toHaveBeenCalledTimes(suspends + 1);
      setHidden(false);

      // Muted before the return: it stays silent.
      setHidden(true);
      audio.toggleMute();
      setHidden(false);
      await settle();
      expect(ctx.state).toBe("suspended");
    } finally {
      audio.dispose();
      vi.restoreAllMocks();
    }
  });

  it("ignores a late-resolving waking stinger after resetMood", async () => {
    setStudioManifestForTest(TEST_MANIFEST);
    const fake = makeFakeAudioContext();
    let resolveStinger: (() => void) | null = null;
    const realFetch = vi.fn(async (url: string) => {
      if (String(url).includes("stingers")) {
        await new Promise<void>((resolve) => {
          resolveStinger = resolve;
        });
      }
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
    });
    vi.stubGlobal("AudioContext", function FakeAudioCtor() {
      return fake.ctx;
    });
    vi.stubGlobal("fetch", realFetch);

    const audio = new DreamAudio(false);
    document.dispatchEvent(new Event("pointerdown"));
    await new Promise((r) => setTimeout(r, 20));

    audio.playWaking({ bright: 20, dark: 5 });
    await new Promise((r) => setTimeout(r, 10));
    expect(resolveStinger).not.toBeNull();

    // Player clicks New Dream before the waking stinger finishes decoding.
    audio.resetMood();
    resolveStinger!();
    await new Promise((r) => setTimeout(r, 20));

    // Only the 4 stem sources should ever have been started.
    expect(fake.sources).toHaveLength(4);
    audio.dispose();
  });
});
