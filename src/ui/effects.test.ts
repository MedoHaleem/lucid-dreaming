// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHarness } from "../test/helpers";
import {
  abilityActorId,
  enemyCardId,
  FEAR_CARD_ID,
  locationCardId,
  powerCardId,
  type DreamCue,
} from "../game/types";
import { Board } from "./board";
import { playBoardCue } from "./effects";
import type { ParticleStage } from "./particles-stage";

function mountBoardDom(): void {
  document.body.innerHTML =
    '<main id="app"></main><div id="wrap"><div id="stage"></div>' +
    '<button id="bEnd"></button><button id="bJour"></button></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

describe("stage backgrounds, atmosphere, and visual effects", () => {
  beforeEach(mountBoardDom);

  it("shifts Starry Night background opacity based on bright vs dark score lean", () => {
    const { dream } = createHarness();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();

    const stage = document.getElementById("stage")!;
    const brightBg = stage.querySelector<HTMLElement>(".bg-bright")!;
    const darkBg = stage.querySelector<HTMLElement>(".bg-dark")!;

    board.sync(dream.snapshot);
    expect(stage.dataset.lean).toBe("neutral");
    expect(Number(brightBg.style.opacity)).toBe(0);
    expect(Number(darkBg.style.opacity)).toBe(0);

    // Lean bright
    dream.zones.moveToMemory("bmem:9");
    board.sync(dream.snapshot);
    expect(stage.dataset.lean).toBe("bright");
    expect(Number(brightBg.style.opacity)).toBeGreaterThan(0.25);
    expect(Number(darkBg.style.opacity)).toBe(0);

    // Lean dark
    dream.zones.moveToMemory("dmem:8");
    dream.zones.moveToMemory("dmem:9");
    board.sync(dream.snapshot);
    expect(stage.dataset.lean).toBe("dark");
    expect(Number(darkBg.style.opacity)).toBeGreaterThan(0.25);
    expect(Number(brightBg.style.opacity)).toBe(0);
  });

  it("sets dynamic #stage atmosphere for bright, dark, uncertain, hell, and heaven locations", () => {
    const { dream } = createHarness();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    const stage = document.getElementById("stage")!;

    const checkAtmo = (loc: "home" | "prison" | "dorm" | "hell" | "heaven", expected: string) => {
      const id = locationCardId(loc);
      const snapshot = dream.snapshot;
      snapshot.zones.activeLocation = id;
      board.sync(snapshot);
      expect(stage.dataset.atmo).toBe(expected);
    };

    checkAtmo("home", "bright");
    checkAtmo("prison", "dark");
    checkAtmo("dorm", "uncertain");
    checkAtmo("hell", "hell");
    checkAtmo("heaven", "heaven");
  });

  it("distinguishes boon vs threat spotlights and triggers refresh sheen when rest reaches 0", () => {
    const { dream } = createHarness();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();

    const fightId = abilityActorId("fight");
    dream.setActorRest(fightId, 1);
    board.sync(dream.snapshot);
    const fightEl = document.querySelector<HTMLElement>(`.card[data-card-id="${fightId}"]`)!;
    expect(fightEl.classList.contains("fx-sheen")).toBe(false);

    dream.setActorRest(fightId, 0);
    board.sync(dream.snapshot);
    expect(fightEl.classList.contains("fx-sheen")).toBe(true);

    const bossId = enemyCardId("boss");
    board.spotId = bossId;
    board.spotTone = "threat";
    board.sync(dream.snapshot);
    const bossEl = document.querySelector<HTMLElement>(`.card[data-card-id="${bossId}"]`)!;
    expect(bossEl.classList.contains("spot")).toBe(true);
    expect(bossEl.dataset.spotTone).toBe("threat");
  });

  it("plays every DreamCue without error and spawns expected visual elements", async () => {
    const { dream } = createHarness();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    dream.zones.addToScene("bmem:0");
    dream.zones.addToScene("dmem:0");
    dream.zones.addToScene(FEAR_CARD_ID);
    const snapshot = dream.snapshot;
    board.sync(snapshot);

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
      // T1 resolver cues: no-op placeholders until T2 adds their VFX.
      {
        kind: "dentistPullFront",
        targetIds: ["bmem:0"],
        zoneFrom: "visions",
        zoneTo: "visions",
        meta: { count: 1 },
      },
      { kind: "devilSummonTop", sourceId: enemyCardId("devil"), targetIds: [FEAR_CARD_ID], zoneTo: "visions" },
      {
        kind: "momTuckBottom",
        sourceId: powerCardId("mom"),
        targetIds: [FEAR_CARD_ID],
        zoneFrom: "visions",
        zoneTo: "visions",
      },
      {
        kind: "mateSplitLocations",
        sourceId: powerCardId("mate"),
        meta: { promotedId: locationCardId("home"), buriedId: locationCardId("school") },
      },
      {
        kind: "bullyYankEnemy",
        sourceId: enemyCardId("bully"),
        targetIds: ["dmem:0"],
        zoneFrom: "visions",
        zoneTo: "scene",
      },
      {
        kind: "hearthSweep",
        sourceId: locationCardId("home"),
        targetIds: ["dmem:0"],
        zoneFrom: "scene",
        zoneTo: "visions",
      },
      { kind: "sunbeamDissolve", sourceId: locationCardId("happy"), targetIds: ["dmem:0"] },
      { kind: "memoryFade", sourceId: locationCardId("nursing"), targetIds: ["bmem:0"] },
      { kind: "toneShift", sourceId: locationCardId("dorm"), meta: { tone: "b" } },
      { kind: "workDrain", sourceId: locationCardId("work"), targetIds: [abilityActorId("fight")] },
      {
        kind: "bffEchoTether",
        sourceId: powerCardId("bff"),
        targetIds: [abilityActorId("fight")],
        meta: { upgraded: false },
      },
      { kind: "hellEscalationFlip", targetIds: ["dmem:0"], meta: { step: 1 } },
    ];

    for (const cue of cues) {
      await board.playCue(cue, snapshot, true);
    }

    const fxLayer = document.getElementById("fx-layer")!;
    expect(fxLayer.querySelector(".fx-float-badge")?.textContent).toBe("-2");
    expect(fxLayer.querySelector(".fx-fear-vignette")).not.toBeNull();
    expect(fxLayer.querySelector(".fx-keyhole")).not.toBeNull();
    expect(fxLayer.querySelector(".fx-heaven-shield")).not.toBeNull();
    expect(fxLayer.querySelector(".fx-wind-sweep")).not.toBeNull();
    expect(fxLayer.querySelector(".fx-nightmare-jolt")).not.toBeNull();
  });

  it("dispatches all six tsParticles mechanics from their DreamCues", async () => {
    const { dream } = createHarness();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    const homeId = locationCardId("home");
    dream.zones.addToScene("bmem:0");
    dream.zones.addToScene("dmem:0");
    dream.zones.addToScene(FEAR_CARD_ID);
    const snapshot = dream.snapshot;
    snapshot.zones.activeLocation = homeId;
    board.sync(snapshot);

    const particles: ParticleStage = {
      ready: () => Promise.resolve(),
      resize: vi.fn(),
      setSkyMood: vi.fn(),
      setFearAura: vi.fn(),
      clearFearAura: vi.fn(),
      playImagTransmute: vi.fn(),
      playMemoryRibbon: vi.fn(),
      playLocationFlake: vi.fn(),
      playFearEscape: vi.fn(),
      playFearDissolve: vi.fn(),
      playUnlockRoom: vi.fn(),
      playAbilityWake: vi.fn(),
      destroy: vi.fn(),
    };

    const stage = document.getElementById("stage") as HTMLDivElement;
    const fxLayer = document.getElementById("fx-layer") as HTMLDivElement;
    const ctx = {
      stage,
      fxLayer,
      cardElement: (id: string) =>
        stage.querySelector<HTMLDivElement>(`.card[data-card-id="${id}"]`) ?? undefined,
      zoneRect: () => ({ x: 900, y: 500, w: 150, h: 225 }),
      particles,
      fast: true,
    };

    await playBoardCue(ctx, { kind: "imagTransmute", cardId: "dmem:0" }, snapshot);
    await playBoardCue({ ...ctx, embraceBleached: true }, { kind: "embraceGlow", cardId: "dmem:0" }, snapshot);
    await playBoardCue(ctx, { kind: "collapseCrumble", cardIds: [homeId] }, snapshot);
    await playBoardCue(ctx, { kind: "darkSinge", cardId: homeId }, snapshot);
    await playBoardCue(ctx, { kind: "fearEscape", cardId: FEAR_CARD_ID }, snapshot);
    await playBoardCue(ctx, { kind: "fearCrumble", cardId: FEAR_CARD_ID }, snapshot);
    await playBoardCue(ctx, { kind: "unlockRoom" }, snapshot);

    expect(particles.playImagTransmute).toHaveBeenCalledTimes(1);
    expect(particles.playMemoryRibbon).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      "dark",
      true,
    );
    expect(particles.playLocationFlake).toHaveBeenCalledTimes(2);
    expect(particles.playFearEscape).toHaveBeenCalledTimes(1);
    expect(particles.playFearDissolve).toHaveBeenCalledTimes(1);
    expect(particles.playUnlockRoom).toHaveBeenCalledTimes(1);
  });
});
