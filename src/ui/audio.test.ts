import { describe, expect, it } from "vitest";
import { abilityActorId, enemyCardId, FEAR_CARD_ID, type DreamCue } from "../game/types";
import { createHarness, setActiveLocation } from "../test/helpers";
import {
  activeLocationContentId,
  AWAKEN_SWEEP,
  BONUS_CHIME_FREQUENCIES,
  DreamAudio,
  isSubmergedLocation,
  normalizeSynthSide,
  PROCEDURAL_NAMES,
  PROCEDURAL_SPEC,
  proceduralForCue,
  RANK_CHIME,
  rankChimeFrequency,
  SCORE_CHIME,
  selectMusicMood,
  sfxForCue,
  SUBMERGED_LOCATIONS,
  SUBCONSCIOUS_TARGETS,
  SYNTH_COOLDOWN_MS,
  WHOOSH_SPEC,
  whooshForCue,
  whooshPitch,
} from "./audio";
import { ALL_SFX_KEYS, musicUrl, sfxUrl, type SfxKey } from "./sound-assets";

describe("piano & violin music and SFX registry", () => {
  it("bundles all 3 Lyria background music moods and all 35 piano/violin SFX", () => {
    expect(musicUrl("neutral")).toBeTruthy();
    expect(musicUrl("bright")).toBeTruthy();
    expect(musicUrl("dark")).toBeTruthy();

    expect(ALL_SFX_KEYS).toHaveLength(35);
    const missing = ALL_SFX_KEYS.filter((key) => !sfxUrl(key));
    expect(missing).toEqual([]);
  });

  it("maps every DreamCue to a bundled piano/violin SFX key", () => {
    const cues: DreamCue[] = [
      { kind: "fightPush", cardId: "bmem:0" },
      { kind: "makePeaceZero", cardId: "dmem:0" },
      { kind: "embraceGlow", cardId: "bmem:0" },
      { kind: "collapseCrumble", cardIds: ["bmem:0"] },
      { kind: "runWind", cardIds: ["bmem:0"] },
      { kind: "helpLink", sourceId: abilityActorId("help"), targetId: "bmem:0" },
      { kind: "recruitValFade", cardId: "bmem:0" },
      { kind: "abilityRefresh", actorId: abilityActorId("fight") },
      { kind: "imagTransmute", cardId: "dmem:0" },
      { kind: "toyZero", items: [{ cardId: "dmem:0", from: 4 }] },
      { kind: "angelBanish", cardId: "dmem:0" },
      { kind: "petReturn", cardId: "bmem:0" },
      { kind: "deckShuffle" },
      { kind: "unlockRoom" },
      { kind: "fearEnter", cardId: FEAR_CARD_ID, appearances: 2 },
      { kind: "fearCrumble", cardId: FEAR_CARD_ID },
      { kind: "fearEscape", cardId: FEAR_CARD_ID },
      { kind: "nightmareJolt" },
      { kind: "heavenShield", cardIds: ["dmem:0"] },
      { kind: "partnerDrain", cardIds: ["bmem:0"] },
      { kind: "bossSlam", actorIds: [abilityActorId("fight")] },
      { kind: "exLock", cardIds: ["bmem:0"] },
      { kind: "darkSinge", cardId: "bmem:0" },
      { kind: "enemyShove", enemyId: enemyCardId("boss"), victimId: "bmem:0" },
      { kind: "cardDeal", cardId: "bmem:0" },
      { kind: "locationArrive", cardId: "loc:home", tone: "b" },
      { kind: "locationArrive", cardId: "loc:prison", tone: "d" },
      { kind: "locationArrive", cardId: "loc:dorm", tone: "?" },
      { kind: "challengeReveal", cardId: "bmem:0" },
      { kind: "upgradeChosen" },
      { kind: "turnEnd" },
      {
        kind: "dentistPullFront",
        targetIds: ["bmem:0", "bmem:1", "bmem:2"],
        zoneFrom: "visions",
        zoneTo: "visions",
        meta: { count: 3 },
      },
      {
        kind: "devilSummonTop",
        sourceId: enemyCardId("devil"),
        targetIds: [FEAR_CARD_ID],
        zoneTo: "visions",
      },
      {
        kind: "momTuckBottom",
        sourceId: "ally:mom",
        targetIds: [FEAR_CARD_ID],
        zoneFrom: "visions",
        zoneTo: "visions",
      },
      {
        kind: "mateSplitLocations",
        sourceId: "ally:mate",
        meta: { promotedId: "loc:home", buriedId: "loc:school" },
      },
      {
        kind: "bullyYankEnemy",
        sourceId: enemyCardId("bully"),
        targetIds: [enemyCardId("boss")],
        zoneFrom: "visions",
        zoneTo: "scene",
      },
      {
        kind: "hearthSweep",
        sourceId: "loc:home",
        targetIds: ["enemy:boss"],
        zoneFrom: "scene",
        zoneTo: "visions",
      },
      { kind: "sunbeamDissolve", sourceId: "loc:happy", targetIds: ["dmem:0"] },
      { kind: "memoryFade", sourceId: "loc:nursing", targetIds: ["bmem:0"] },
      { kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "b" } },
      { kind: "workDrain", sourceId: "loc:work", targetIds: [abilityActorId("fight")] },
      {
        kind: "bffEchoTether",
        sourceId: "ally:bff",
        targetIds: [abilityActorId("fight")],
        meta: { upgraded: false },
      },
      { kind: "hellEscalationFlip", targetIds: ["enemy:boss"], meta: { step: 1 } },
    ];

    for (const cue of cues) {
      const mapped = sfxForCue(cue);
      expect(mapped).not.toBeNull();
      expect(sfxUrl(mapped!.key)).toBeTruthy();
    }
  });

  it("maps the new resolver cues to embedded existing SFX keys", () => {
    const expected: Record<string, SfxKey> = {
      dentistPullFront: "deck_shuffle",
      devilSummonTop: "fear_enter",
      momTuckBottom: "card_deal",
      mateSplitLocations: "card_deal",
      bullyYankEnemy: "enemy_shove",
      hearthSweep: "location_bright",
      sunbeamDissolve: "power_angel",
      memoryFade: "enemy_dark_singe",
      toneShift: "location_dark",
      workDrain: "enemy_partner",
      bffEchoTether: "upgrade_pick",
      hellEscalationFlip: "card_deal",
    };
    const cues: DreamCue[] = [
      {
        kind: "dentistPullFront",
        targetIds: ["bmem:0"],
        zoneFrom: "visions",
        zoneTo: "visions",
        meta: { count: 1 },
      },
      { kind: "devilSummonTop", sourceId: "enemy:devil", targetIds: [FEAR_CARD_ID], zoneTo: "visions" },
      {
        kind: "momTuckBottom",
        sourceId: "ally:mom",
        targetIds: [FEAR_CARD_ID],
        zoneFrom: "visions",
        zoneTo: "visions",
      },
      { kind: "mateSplitLocations", sourceId: "ally:mate", meta: { promotedId: "loc:home", buriedId: null } },
      {
        kind: "bullyYankEnemy",
        sourceId: "enemy:bully",
        targetIds: ["enemy:boss"],
        zoneFrom: "visions",
        zoneTo: "scene",
      },
      {
        kind: "hearthSweep",
        sourceId: "loc:home",
        targetIds: ["dmem:0"],
        zoneFrom: "scene",
        zoneTo: "visions",
      },
      { kind: "sunbeamDissolve", sourceId: "loc:happy", targetIds: ["dmem:0"] },
      { kind: "memoryFade", sourceId: "loc:nursing", targetIds: ["bmem:0"] },
      { kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "d" } },
      { kind: "workDrain", sourceId: "loc:work", targetIds: [abilityActorId("help")] },
      {
        kind: "bffEchoTether",
        sourceId: "ally:bff",
        targetIds: [abilityActorId("help")],
        meta: { upgraded: true },
      },
      { kind: "hellEscalationFlip", targetIds: ["dmem:0"], meta: { step: 2 } },
    ];
    for (const cue of cues) {
      expect(sfxForCue(cue)?.key).toBe(expected[cue.kind]);
      expect(sfxUrl(expected[cue.kind])).toBeTruthy();
    }
  });

  it("maps toneShift to the SFX for the shifted tone", () => {
    expect(sfxForCue({ kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "b" } })?.key).toBe(
      "location_bright",
    );
    expect(sfxForCue({ kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "d" } })?.key).toBe(
      "location_dark",
    );
    expect(sfxForCue({ kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "?" } })?.key).toBe(
      "location_uncertain",
    );
  });

  it("selects strictly one BGM mood with hysteresis so tracks never overlap", () => {
    expect(selectMusicMood({ bright: 10, dark: 10 }, "neutral")).toBe("neutral");
    expect(selectMusicMood({ bright: 15, dark: 10 }, "neutral")).toBe("bright");
    // Hysteresis keeps bright at +3 until returning close to balanced (<= 2)
    expect(selectMusicMood({ bright: 13, dark: 10 }, "bright")).toBe("bright");
    expect(selectMusicMood({ bright: 12, dark: 10 }, "bright")).toBe("neutral");
    expect(selectMusicMood({ bright: 5, dark: 10 }, "neutral")).toBe("dark");
    expect(selectMusicMood({ bright: 7, dark: 10 }, "dark")).toBe("dark");
    expect(selectMusicMood({ bright: 8, dark: 10 }, "dark")).toBe("neutral");
  });
});

describe("Phase 4.1 subconscious filter targets and procedural cue mapping", () => {
  it("uses the VFX pass low-pass cutoffs (20 kHz lucid / 440 Hz submerged), Q and time constants", () => {
    expect(SUBCONSCIOUS_TARGETS).toEqual({
      lucid: { frequency: 20000, q: 0.7, timeConstant: 0.25 },
      submerged: { frequency: 440, q: 1.4, timeConstant: 0.18 },
    });
    expect(AWAKEN_SWEEP).toEqual({ fromHz: 440, toHz: 20000, durationS: 0.55, q: 0.7 });
  });

  it("DreamSynth recipes: 45 ms cooldown, triangle rank ladder C4→A4, lower saw dark, 330/392/523 bonus triad", () => {
    expect(SYNTH_COOLDOWN_MS).toBe(45);
    expect(BONUS_CHIME_FREQUENCIES).toEqual([330, 392, 523]);

    expect(RANK_CHIME.bright.waveform).toBe("triangle");
    expect(RANK_CHIME.dark.waveform).toBe("sawtooth");
    expect(SCORE_CHIME.bright.waveform).toBe("triangle");
    expect(SCORE_CHIME.tie.waveform).toBe("triangle");
    expect(SCORE_CHIME.dark.waveform).toBe("sawtooth");
    expect(SCORE_CHIME.bright.frequencies).toEqual([392, 493.88, 587.33]);
    expect(SCORE_CHIME.tie.frequencies).toEqual([349.23, 440, 523.25]);
    expect(SCORE_CHIME.dark.frequencies).toEqual([196, 233.08, 293.66]);

    const ladder = Array.from({ length: 10 }, (_, index) =>
      rankChimeFrequency(index + 1, "bright"),
    );
    expect(ladder[0]).toBe(261.63);
    expect(ladder[9]).toBe(440);
    for (let index = 1; index < ladder.length; index += 1) {
      expect(ladder[index]! / ladder[index - 1]!).toBeCloseTo(2 ** (1 / 12), 3);
    }
    for (let index = 1; index < ladder.length; index += 1) {
      expect(ladder[index]!).toBeGreaterThan(ladder[index - 1]!);
    }

    // Dark is the same semitone ladder one octave down (and sawtooth in the voice).
    expect(rankChimeFrequency(1, "dark")).toBe(130.81);
    expect(rankChimeFrequency(10, "dark")).toBe(220);
    expect(rankChimeFrequency(10, "d")).toBe(220);
    // Ranks clamp into 1..10 instead of producing nonsense frequencies.
    expect(rankChimeFrequency(0, "bright")).toBe(261.63);
    expect(rankChimeFrequency(99, "bright")).toBe(440);
    expect(rankChimeFrequency(Number.NaN, "bright")).toBe(261.63);

    expect(normalizeSynthSide("b")).toBe("bright");
    expect(normalizeSynthSide("d")).toBe("dark");
    expect(normalizeSynthSide("peace")).toBe("bright");
    expect(normalizeSynthSide("troubled")).toBe("dark");
    expect(normalizeSynthSide("unsure")).toBe("tie");
    expect(normalizeSynthSide(undefined)).toBe("bright");

    expect(WHOOSH_SPEC.centreFromHz).toBe(520);
    expect(WHOOSH_SPEC.centreToHz).toBe(2400);
    expect(whooshPitch()).toBe(1);
    expect(whooshPitch(0)).toBe(WHOOSH_SPEC.minPitch);
    expect(whooshPitch(99)).toBe(WHOOSH_SPEC.maxPitch);
  });

  it("maps Run draws and obvious flip/reveal cues to whooshes, leaving other cues alone", () => {
    expect(whooshForCue({ kind: "runWind", cardIds: ["bmem:0", "dmem:0"] })).toBeGreaterThan(0);
    expect(
      whooshForCue({ kind: "hellEscalationFlip", targetIds: ["dmem:0"], meta: { step: 2 } }),
    ).toBeGreaterThan(0);
    expect(whooshForCue({ kind: "cardDeal", cardId: "bmem:0" })).toBeGreaterThan(0);
    expect(whooshForCue({ kind: "locationArrive", cardId: "loc:home", tone: "b" })).toBeGreaterThan(0);
    expect(whooshForCue({ kind: "challengeReveal", cardId: "bmem:0" })).toBeGreaterThan(0);
    expect(whooshForCue({ kind: "turnEnd" })).toBeNull();
    expect(whooshForCue({ kind: "deckShuffle" })).toBeNull();
    expect(whooshForCue({ kind: "embraceGlow", cardId: "bmem:0" })).toBeNull();
    expect(whooshForCue({ kind: "nightmareJolt" })).toBeNull();
  });

  it("submerges only the grave and the hospital room", () => {
    expect(SUBMERGED_LOCATIONS).toEqual(["grave", "hospital"]);
    for (const id of ["grave", "hospital"]) expect(isSubmergedLocation(id)).toBe(true);
    for (const id of [
      "home",
      "school",
      "store",
      "tree",
      "hang",
      "dream",
      "hell",
      "heaven",
      "dorm",
      "prison",
      "happy",
      "work",
      "nursing",
    ]) {
      expect(isSubmergedLocation(id)).toBe(false);
    }
    expect(isSubmergedLocation(null)).toBe(false);
    expect(isSubmergedLocation(undefined)).toBe(false);
  });

  it("matches the spec recipes for all six zero-asset micro-synths", () => {
    expect(PROCEDURAL_NAMES).toEqual([
      "embraceGlow",
      "deckShuffle",
      "fearHeartbeat",
      "warmPadBright",
      "warmPadDark",
      "wakingChime",
    ]);
    expect(PROCEDURAL_SPEC.embraceGlow).toMatchObject({
      frequencies: [587.33, 880],
      detuneCents: 4,
      attackS: 0.008,
      decayS: 0.42,
      peakGain: 0.08,
    });
    expect(PROCEDURAL_SPEC.deckShuffle).toMatchObject({
      noiseDurationS: 1,
      bursts: 4,
      burstS: 0.045,
      spacingS: 0.055,
      centreFromHz: 1400,
      centreToHz: 2200,
      q: 2.2,
      peakGain: 0.06,
    });
    expect(PROCEDURAL_SPEC.fearHeartbeat.thumps).toEqual([
      { startS: 0, fromHz: 62, toHz: 38, durationS: 0.11 },
      { startS: 0.16, fromHz: 54, toHz: 34, durationS: 0.13 },
    ]);
    expect(PROCEDURAL_SPEC.fearHeartbeat.peakGain).toBe(0.14);
    expect(PROCEDURAL_SPEC.warmPad).toMatchObject({
      brightHz: [293.66, 440],
      darkHz: [293.66, 349.23],
      lowpassHz: 900,
      swellS: 0.35,
      releaseS: 0.4,
      peakGain: 0.05,
    });
    expect(PROCEDURAL_SPEC.wakingChime).toMatchObject({
      frequencies: [392, 587.33],
      peakGain: 0.06,
    });
  });

  it("maps cues to the right micro-synth, including the toneShift chord", () => {
    expect(proceduralForCue({ kind: "embraceGlow", cardId: "bmem:0" })).toEqual([
      "embraceGlow",
    ]);
    expect(proceduralForCue({ kind: "deckShuffle" })).toEqual(["deckShuffle"]);
    expect(
      proceduralForCue({ kind: "fearEnter", cardId: FEAR_CARD_ID, appearances: 1 }),
    ).toEqual(["fearHeartbeat"]);
    expect(
      proceduralForCue({ kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "b" } }),
    ).toEqual(["warmPadBright"]);
    expect(
      proceduralForCue({ kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "d" } }),
    ).toEqual(["warmPadDark"]);
    expect(
      proceduralForCue({ kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "?" } }),
    ).toEqual(["warmPadBright"]);
    expect(
      proceduralForCue({
        kind: "hearthSweep",
        sourceId: "loc:home",
        targetIds: ["dmem:0"],
        zoneFrom: "scene",
        zoneTo: "visions",
      }),
    ).toEqual(["warmPadBright"]);
    // unlockRoom / abilityRefresh trigger the filter sweep, not a synth.
    expect(proceduralForCue({ kind: "unlockRoom" })).toEqual([]);
    expect(proceduralForCue({ kind: "abilityRefresh", actorId: abilityActorId("fight") })).toEqual(
      [],
    );
    expect(proceduralForCue({ kind: "turnEnd" })).toEqual([]);
  });

  it("derives the active location contentId from a real snapshot for the filter context", () => {
    const { dream } = createHarness();
    expect(activeLocationContentId(dream.snapshot)).toBeNull();
    setActiveLocation(dream, "grave");
    expect(activeLocationContentId(dream.snapshot)).toBe("grave");
    expect(isSubmergedLocation(activeLocationContentId(dream.snapshot))).toBe(true);
  });
});

describe("DreamAudio fallbacks without an AudioContext", () => {
  it("never throws when Web Audio is unavailable (node) across every public audio hook", () => {
    const audio = new DreamAudio(false);
    expect(() => {
      audio.setSubconsciousMode("submerged");
      audio.setLocationContext("grave");
      audio.updateMood({ bright: 99, dark: 0 }, "hospital");
      audio.awakenSweep();
      for (const name of PROCEDURAL_NAMES) audio.playProcedural(name);
      audio.playCue({ kind: "embraceGlow", cardId: "bmem:0" });
      audio.playCue({ kind: "deckShuffle" });
      audio.playCue({ kind: "fearEnter", cardId: FEAR_CARD_ID, appearances: 1 });
      audio.playCue({ kind: "toneShift", sourceId: "loc:dorm", meta: { tone: "d" } });
      audio.playCue({
        kind: "hearthSweep",
        sourceId: "loc:home",
        targetIds: [],
        zoneFrom: "scene",
        zoneTo: "visions",
      });
      audio.playCue({ kind: "turnEnd" });
      audio.playCue({ kind: "unlockRoom" });
      audio.playCue({ kind: "abilityRefresh", actorId: abilityActorId("fight") });
      audio.playRankChime(4, "dark");
      audio.playChime(3);
      audio.playChime(-5, "score");
      audio.playScoreChime("bright");
      audio.playBonusChime(1);
      audio.playWhoosh(1.2);
      audio.playFearDread(2);
      audio.playSfx("ui_click");
      audio.playWaking({ bright: 9, dark: 3 });
      audio.toggleMute();
      audio.toggleMute();
      audio.resetMood();
      audio.resetSubconscious();
      audio.resyncSubconscious();
    }).not.toThrow();
  });

  it("silent mode (fast/e2e) is a complete no-op and never throws", () => {
    const audio = new DreamAudio(true);
    expect(() => {
      audio.setSubconsciousMode("submerged");
      audio.playProcedural("fearHeartbeat");
      audio.playProcedural("deckShuffle");
      audio.playCue({ kind: "embraceGlow", cardId: "bmem:0" });
      audio.playCue({ kind: "turnEnd" });
      audio.playCue({ kind: "unlockRoom" });
      audio.playRankChime(1, "bright");
      audio.playChime(9, "dark");
      audio.playScoreChime("dark");
      audio.playBonusChime(2);
      audio.playWhoosh();
      audio.playFearDread(3);
      audio.awakenSweep();
      audio.playSfx("ui_click");
      audio.toggleMute();
      audio.resetSubconscious();
    }).not.toThrow();
  });

  it("still tracks the desired mood state before a context exists", () => {
    const audio = new DreamAudio(false);
    expect(audio.currentSubconsciousMode).toBe("lucid");

    audio.setLocationContext("grave");
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.setLocationContext("home");
    expect(audio.currentSubconsciousMode).toBe("lucid");
    audio.setLocationContext("hospital");
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.setLocationContext(null);
    expect(audio.currentSubconsciousMode).toBe("lucid");

    // Dark-turn resolution submerges; re-rendering a lucid location mid-turn
    // must not surface the music early.
    audio.playCue({ kind: "turnEnd" });
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.updateMood({ bright: 99, dark: 0 }, "home");
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.setDarkTurn(false);
    expect(audio.currentSubconsciousMode).toBe("lucid");

    // unlockRoom / abilityRefresh sweep the filter fully open.
    audio.setDarkTurn(true);
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.playCue({ kind: "unlockRoom" });
    expect(audio.currentSubconsciousMode).toBe("lucid");
    audio.playCue({ kind: "abilityRefresh", actorId: abilityActorId("fight") });
    expect(audio.currentSubconsciousMode).toBe("lucid");

    audio.playCue({ kind: "turnEnd" });
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.resetSubconscious();
    expect(audio.currentSubconsciousMode).toBe("lucid");
    audio.setSubconsciousMode("submerged");
    expect(audio.currentSubconsciousMode).toBe("submerged");
  });

  it("submerges on turnEnd only when the snapshot has acting dark cards", () => {
    const audio = new DreamAudio(false);

    // Empty scene: nothing resolves, so the filter stays lucid.
    const empty = createHarness();
    audio.playCue({ kind: "turnEnd" }, empty.dream.snapshot);
    expect(audio.currentSubconsciousMode).toBe("lucid");

    // Heaven suppresses every acting dark card even though the scene is stacked.
    const heaven = createHarness();
    setActiveLocation(heaven.dream, "heaven");
    heaven.dream.zones.addToScene("dmem:0");
    heaven.dream.zones.addToScene(enemyCardId("boss"));
    audio.playCue({ kind: "turnEnd" }, heaven.dream.snapshot);
    expect(audio.currentSubconsciousMode).toBe("lucid");

    // With its text hushed (Travel Companion), Heaven's rule is off and the dark acts.
    audio.playCue({ kind: "turnEnd" }, { ...heaven.dream.snapshot, locationTextBlanked: true });
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.setDarkTurn(false);

    // A dark memory or an enemy makes the dark turn real.
    const dark = createHarness();
    dark.dream.zones.addToScene("dmem:0");
    audio.playCue({ kind: "turnEnd" }, dark.dream.snapshot);
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.setDarkTurn(false);
    expect(audio.currentSubconsciousMode).toBe("lucid");

    const enemy = createHarness();
    enemy.dream.zones.addToScene(enemyCardId("boss"));
    audio.playCue({ kind: "turnEnd" }, enemy.dream.snapshot);
    expect(audio.currentSubconsciousMode).toBe("submerged");

    // `playCue` without a snapshot keeps its historical unconditional behaviour.
    audio.setDarkTurn(false);
    audio.playCue({ kind: "turnEnd" });
    expect(audio.currentSubconsciousMode).toBe("submerged");
  });

  it("resyncSubconscious re-derives submerged/lucid from grave or dark-turn state, even while muted", () => {
    const audio = new DreamAudio(false);

    audio.setLocationContext("grave");
    audio.setSubconsciousMode("lucid");
    expect(audio.currentSubconsciousMode).toBe("lucid");
    audio.resyncSubconscious();
    expect(audio.currentSubconsciousMode).toBe("submerged");

    audio.setLocationContext("home");
    expect(audio.currentSubconsciousMode).toBe("lucid");
    audio.setDarkTurn(true);
    audio.setSubconsciousMode("lucid");
    audio.resyncSubconscious();
    expect(audio.currentSubconsciousMode).toBe("submerged");

    audio.setDarkTurn(false);
    audio.setSubconsciousMode("submerged");
    audio.resyncSubconscious();
    expect(audio.currentSubconsciousMode).toBe("lucid");

    // A mode resynced while muted is remembered and applied when unmuted.
    audio.toggleMute();
    expect(audio.isMuted).toBe(true);
    audio.setDarkTurn(true);
    audio.setSubconsciousMode("lucid");
    audio.resyncSubconscious();
    expect(audio.currentSubconsciousMode).toBe("submerged");
    audio.toggleMute();
    expect(audio.isMuted).toBe(false);
    expect(audio.currentSubconsciousMode).toBe("submerged");
  });
});
