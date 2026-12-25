// @vitest-environment happy-dom
import { readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PATIENT_DECKS } from "../game/campaign/patients";
import { PATIENT_IDS, PATIENT_STORIES } from "../game/campaign/story";
import { Dream } from "../game/dream";
import { ALL_LOCATION_IDS } from "../game/locations";
import type { DreamHost, DreamSnapshot } from "../game/types";
import { AMBIENCE_KEYS, ambienceForPlace, ambienceUrl } from "./ambience";
import { DreamAudio } from "./audio";
import {
  CAMPAIGN_LOOP_SECONDS,
  campaignLoopKey,
  campaignTrackUrl,
  campaignWakingKey,
  dreamTrack,
  type CampaignTrackKey,
} from "./campaign-audio";
import { FOLEY_KEYS, foleyForActor, foleyForCue, foleyUrl, noteFor, type Foley } from "./foley";
import { loadSoundSettings, saveSoundSettings } from "./volume";

const TRACKS = readdirSync("src/assets/music/campaign")
  .filter((name) => name.endsWith(".mp3"))
  .map((name) => name.slice(0, -4) as CampaignTrackKey);

type Kind = DreamSnapshot["cards"][string]["kind"];

/** A scene of `[card id, content id, kind]`, the first location being the active one. */
function scene(...cards: [string, string, Kind][]): DreamSnapshot {
  return {
    cards: Object.fromEntries(cards.map(([id, contentId, kind]) => [id, { contentId, kind }])),
    zones: { activeLocation: cards.find(([, , kind]) => kind === "loc")?.[0] ?? null },
  } as unknown as DreamSnapshot;
}

describe("campaign music", () => {
  it("has a file for every mood of every patient, and one more for every other moment", () => {
    const expected = [
      "town", "ending", "peace", "wake_bright", "wake_dark", "wake_tie",
      ...PATIENT_IDS.flatMap((id) => [`talk_${id}`, ...["core", "bright", "dark", "fear"].map((mood) => `${id}_${mood}`)]),
    ];
    expect([...TRACKS].sort()).toEqual(expected.sort());
    for (const key of TRACKS) expect(campaignTrackUrl(campaignLoopKey(key)), key).toBeTruthy();
  });

  it("knows how long every loop is; the pieces that play once have no length", () => {
    const once = TRACKS.filter((key) => CAMPAIGN_LOOP_SECONDS[key] === undefined);
    expect(once.sort()).toEqual(["peace", "wake_bright", "wake_dark", "wake_tie"]);
    for (const seconds of Object.values(CAMPAIGN_LOOP_SECONDS)) expect(seconds).toBeGreaterThan(30);
  });

  it("follows the dream without wavering over a small change of the score", () => {
    const track = (bright: number, dark: number, current?: CampaignTrackKey, fear = false) => dreamTrack("kamal", { bright, dark }, fear, current);
    expect(track(0, 0)).toBe("kamal_core");
    expect(track(6, 2)).toBe("kamal_bright");
    expect(track(5, 2, "kamal_bright")).toBe("kamal_bright");
    expect(track(5, 2, "kamal_core")).toBe("kamal_core");
    expect(track(4, 2, "kamal_bright")).toBe("kamal_core");
    expect(track(1, 9)).toBe("kamal_dark");
    expect(track(20, 0, "kamal_bright", true)).toBe("kamal_fear");
  });

  it("wakes to its own piece, whatever the outcome", () => {
    const score = (title: string) => campaignWakingKey({ title } as Parameters<typeof campaignWakingKey>[0]);
    expect(score("You wake at peace")).toBe("wake_bright");
    expect(new Set([score("You wake at peace"), score("You wake troubled"), score("You wake unsure")])).toHaveProperty("size", 3);
  });
});

describe("ambience", () => {
  it("has a file for every sound, and a sound for every place", () => {
    for (const key of AMBIENCE_KEYS) expect(ambienceUrl(key), key).toBeTruthy();
    for (const place of ALL_LOCATION_IDS) {
      expect(Object.keys(ambienceForPlace(place)), place).not.toHaveLength(0);
    }
    expect(ambienceForPlace(null)).toEqual({});
    expect(ambienceForPlace("nowhere")).toEqual({});
  });
});

describe("effects", () => {
  const cue = (kind: string, extra: object = {}) => ({ kind, ...extra }) as Parameters<typeof foleyForCue>[0];

  it("has one file for each of them, and no file that nothing plays", () => {
    const files = readdirSync("src/assets/sfx/campaign").map((name) => name.replace(".mp3", ""));
    expect(files.sort()).toEqual([...FOLEY_KEYS].sort());
    for (const key of FOLEY_KEYS) expect(foleyUrl(key), key).toBeTruthy();
  });

  it("gives every card a patient brings a sound that is bundled", () => {
    for (const id of PATIENT_IDS) {
      const host = { present: async () => {}, choose: async () => ({ kind: "pickOnBoard", cardId: null }) } as unknown as DreamHost;
      const { snapshot } = new Dream({ ranks: PATIENT_DECKS[id].ranks, patient: PATIENT_DECKS[id], host });
      const own = Object.entries(snapshot.cards).filter(([, card]) => card.contentId.includes(id));
      // An ally, two enemies, two places, eight memories and the fear.
      expect(own, id).toHaveLength(14);
      for (const [cardId, { contentId }] of own) {
        const arrival = foleyForCue(cue("cardDeal", { cardId }), snapshot, null);
        expect(arrival, contentId).not.toBeNull();
        expect(foleyUrl(arrival!.key), contentId).toBeTruthy();
      }
    }
  });

  it("adds nothing to the cards everybody dreams of", () => {
    const base = scene(["x", "boss", "enemy"], ["l", "home", "loc"]);
    for (const kind of ["cardDeal", "locationArrive", "fearEnter"]) expect(foleyForCue(cue(kind, { cardId: "x" }), base, null)).toBeNull();
    for (const kind of ["bossSlam", "exLock", "nightmareJolt", "fearEscape"]) expect(foleyForCue(cue(kind, { cardIds: [] }), base, null), kind).toBeNull();
    expect(foleyForActor(base, "x")).toBeNull();
  });

  it("lets a patient's card speak up through the dark turn, and a place only when it has something new to say", () => {
    const now = scene(["p", "mariam_phone", "enemy"], ["m", "kamal_map", "enemy"], ["q", "mariam_queue", "loc"], ["a", "kamal_ahwa", "loc"]);
    expect(foleyForActor(now, "p")).toMatchObject({ key: "phone", close: true });
    expect(foleyForActor(now, "m")).toMatchObject({ key: "paper", close: true });
    expect(foleyForActor(now, "q")).toBeNull();
    expect(foleyForActor(now, "a")).toMatchObject({ key: "tea" });
  });

  it("knows the classroom's lock and each patient's fear from the same cue in other dreams", () => {
    const lock = (place: string, actor: string | null = null) => foleyForCue(cue("exLock", { cardIds: [] }), scene(["l", place, "loc"]), actor);
    expect(lock("kamal_classroom")).toMatchObject({ key: "desk_lock" });
    expect(lock("kamal_classroom", "l"), "on arrival the place itself is in the light").toMatchObject({ key: "desk_lock" });
    expect(lock("kamal_classroom", "enemy:ex")).toBeNull();
    expect(lock("prison")).toBeNull();
    const jolt = (who: string) => foleyForCue(cue("nightmareJolt"), scene(["f", who, "fear"]), null)?.key;
    expect([jolt("mariam"), jolt("kamal"), jolt("fear")]).toEqual(["boxes", "chair", undefined]);
  });

  it("never plays the same note of an instrument twice in a row", () => {
    const notes = [0, 1, 2, 3, 4].map((turn) => noteFor("oud", turn));
    expect(new Set(notes.slice(0, 4)).size).toBe(4);
    expect(notes[4]).toBe(notes[0]);
    for (const note of notes) expect(foleyUrl(note), note).toBeTruthy();
  });
});

describe("volumes", () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("come back as they were left, and are full the first time", () => {
    expect(loadSoundSettings()).toEqual({ volumes: { music: 1, ambience: 1, effects: 1 }, muted: false });
    const wanted = { volumes: { music: 0.3, ambience: 0, effects: 0.8 }, muted: true };
    saveSoundSettings(wanted);
    expect(loadSoundSettings()).toEqual(wanted);
  });

  it("ignore a damaged or impossible value", () => {
    for (const saved of ["no", "null", "[]", '{"music":"loud","effects":7,"ambience":-1,"muted":"yes"}']) {
      localStorage.setItem("lucid-dreaming.sound", saved);
      const { volumes, muted } = loadSoundSettings();
      expect(muted).toBe(false);
      expect(volumes.music).toBe(1);
      for (const value of Object.values(volumes)) expect(value >= 0 && value <= 1).toBe(true);
    }
  });
});

// ── The engine, against a small stand-in for Web Audio ───────────────────────

class Param {
  value = 1;
  setValueAtTime = (value: number): void => void (this.value = value);
  linearRampToValueAtTime = this.setValueAtTime;
  exponentialRampToValueAtTime = this.setValueAtTime;
  setTargetAtTime = this.setValueAtTime;
  cancelScheduledValues = (): void => {};
}

class Node {
  to: Node[] = [];
  gain = new Param();
  frequency = new Param();
  Q = new Param();
  pan = new Param();
  threshold = new Param();
  knee = new Param();
  ratio = new Param();
  attack = new Param();
  release = new Param();
  playbackRate = new Param();
  detune = new Param();
  type = "";
  buffer: { duration: number } | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  onended: (() => void) | null = null;
  started: number[] = [];
  stopped = false;
  constructor(readonly kind: string) {}
  connect(node: Node): Node {
    this.to.push(node);
    return node;
  }
  disconnect(): void {}
  start(...when: number[]): void {
    this.started = when;
  }
  stop(): void {
    this.stopped = true;
  }
  /** Every node its sound goes through. */
  path(): Node[] {
    return [this, ...this.to.flatMap((node) => node.path())];
  }
}

let nodes: Node[] = [];
let contexts: Context[] = [];

class Context {
  constructor() {
    contexts.push(this);
  }
  currentTime = 1;
  state = "running";
  sampleRate = 44100;
  destination = new Node("destination");
  private make = (kind: string) => (): Node => {
    const node = new Node(kind);
    nodes.push(node);
    return node;
  };
  createGain = this.make("gain");
  createBiquadFilter = this.make("filter");
  createDynamicsCompressor = this.make("compressor");
  createStereoPanner = this.make("panner");
  createBufferSource = this.make("source");
  createOscillator = this.make("oscillator");
  createBuffer = (_channels: number, length: number) => ({ duration: length / 44100, getChannelData: () => new Float32Array(length) });
  decodeAudioData = async () => ({ duration: 90 });
  resume = async () => {};
  suspend = async () => {};
  close = async () => {};
}

describe("sound engine", () => {
  let audio: DreamAudio;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  const sources = () => nodes.filter(({ kind, buffer }) => kind === "source" && buffer?.duration === 90);
  const playing = () => sources().filter(({ stopped }) => !stopped);
  const start = async (settings?: ConstructorParameters<typeof DreamAudio>[1]) => {
    audio = new DreamAudio(false, settings);
    document.dispatchEvent(new Event("pointerdown"));
    await settle();
  };

  beforeEach(() => {
    nodes = [];
    contexts = [];
    vi.stubGlobal("AudioContext", Context);
    vi.stubGlobal("fetch", async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8), json: async () => null }));
  });

  afterEach(() => {
    audio.dispose();
    vi.unstubAllGlobals();
  });

  it("repeats a campaign loop over exactly its own length", async () => {
    await start();
    audio.playCampaign("town");
    await settle();
    const town = playing().find(({ loopEnd }) => loopEnd > 0 && loopEnd - 0.25 === CAMPAIGN_LOOP_SECONDS.town)!;
    expect(town).toBeDefined();
    expect(town.loop).toBe(true);
    expect(audio.currentSoundtrackMode).toBe("campaign");
  });

  it("plays the piece for a healed patient once", async () => {
    await start();
    audio.playCampaign("peace");
    await settle();
    expect(playing().at(-1)!.loop).toBe(false);
  });

  it("keeps the dreamer until the town or the title takes over", async () => {
    await start();
    audio.playPatientDream("mariam");
    expect(audio.currentDreamer).toBe("mariam");
    audio.updateDreamMood({ bright: 1, dark: 12 }, false, "mariam_queue");
    expect(audio.currentCampaignTrack).toBe("mariam_dark");
    audio.playCampaign("town");
    expect(audio.currentDreamer).toBeNull();
    audio.updateDreamMood({ bright: 1, dark: 12 }, false, null);
    expect(audio.currentCampaignTrack).toBe("town");
    audio.setSoundtrackMode("base");
    expect(audio.currentSoundtrackMode).toBe("base");
  });

  it("lets a close effect past the filter, and nothing else", async () => {
    await start();
    const heard = async (sound: Foley) => {
      const before = sources().length;
      audio.playFoley(sound);
      await settle();
      return sources()[before]!.path().map(({ kind }) => kind);
    };
    expect(await heard({ key: "keys", gain: 0.5 })).toContain("filter");
    const close = await heard({ key: "phone", close: true });
    expect(close).not.toContain("filter");
    expect(close).toContain("compressor");
  });

  it("drops sounds that were still to come when the scene changes", async () => {
    await start();
    audio.playCampaign("ending");
    await settle();
    audio.playFoley({ key: "step_stone_1", delay: 2 });
    audio.playFoley({ key: "keys" });
    await settle();
    const [step, keys] = sources().slice(-2);
    expect(step!.started).toEqual([3]);
    audio.playCampaign("town");
    expect(step!.stopped).toBe(true);
    expect(keys!.stopped).toBe(false);
  });

  it("lets a delayed sound finish once it has begun", async () => {
    await start();
    audio.playCampaign("ending");
    await settle();
    audio.playFoley({ key: "boat", delay: 2 });
    await settle();
    contexts.at(-1)!.currentTime = 4;
    audio.playCampaign("town");
    expect(sources().at(-1)!.started).toEqual([3]);
    expect(sources().at(-1)!.stopped).toBe(false);
  });

  it("still plays the fear's way out when the dream's music turns at that moment", async () => {
    await start();
    audio.playPatientDream("mariam");
    audio.updateDreamMood({ bright: 1, dark: 1 }, true, null);
    await settle();
    audio.playFoley({ key: "shop_bell", delay: 0.5 });
    await settle();
    const bell = sources().find(({ started }) => started[0] === 1.5)!;
    audio.updateDreamMood({ bright: 1, dark: 1 }, false, null);
    expect(audio.currentCampaignTrack).toBe("mariam_core");
    expect(bell.stopped).toBe(false);
    audio.playCampaign("town");
    expect(bell.stopped).toBe(true);
  });

  it("plays the waking piece as music: silent with the music down, however loud the effects", async () => {
    await start({ volumes: { music: 0, ambience: 1, effects: 1 }, muted: false });
    audio.playPatientDream("kamal");
    await settle();
    const before = sources().length;
    audio.playWaking({ title: "You wake at peace" } as Parameters<DreamAudio["playWaking"]>[0]);
    await settle();
    const waking = sources()[before]!;
    expect(waking.path().some(({ kind, gain }) => kind === "gain" && gain.value === 0)).toBe(true);
  });

  it("starts nothing for somebody who muted it last time", async () => {
    await start({ volumes: { music: 1, ambience: 1, effects: 1 }, muted: true });
    audio.playCampaign("town");
    audio.setAmbience({ amb_river: { level: 1 } });
    audio.playFoley({ key: "keys" });
    await settle();
    expect(nodes).toHaveLength(0);
    audio.toggleMute();
    await settle();
    expect(playing().length).toBeGreaterThanOrEqual(2);
  });

  it("goes quiet around the sleeper on waking, whatever the board still draws", async () => {
    await start();
    audio.playPatientDream("kamal");
    audio.setAmbience({ amb_ahwa: { level: 1 } });
    audio.playWaking({ title: "You wake at peace" } as Parameters<DreamAudio["playWaking"]>[0]);
    audio.setAmbience({ amb_ahwa: { level: 1 } });
    expect(audio.currentAmbience).toEqual({});
    audio.playCampaign("town");
    audio.setAmbience({ amb_street: { level: 1 } });
    expect(audio.currentAmbience).toEqual({ amb_street: { level: 1 } });
  });
});

it("every sound a line asks for belongs to a line people say", () => {
  const marked = PATIENT_IDS.flatMap((id) => [...PATIENT_STORIES[id].consent, ...PATIENT_STORIES[id].waking.bright]).filter(({ sound }) => sound);
  expect(marked.map(({ sound }) => sound)).toEqual(["keys", "sits", "tea", "company"]);
});
