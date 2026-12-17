import { describe, expect, it } from "vitest";
import { abilityActorId, enemyCardId, FEAR_CARD_ID, type DreamCue } from "../game/types";
import { selectMusicMood, sfxForCue } from "./audio";
import { ALL_SFX_KEYS, musicUrl, sfxUrl } from "./sound-assets";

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
    ];

    for (const cue of cues) {
      const mapped = sfxForCue(cue);
      expect(mapped).not.toBeNull();
      expect(sfxUrl(mapped!.key)).toBeTruthy();
    }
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
