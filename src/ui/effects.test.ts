// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
import {
  DREAM_DISSOLVE_MAX_SCALE,
  DREAM_DISSOLVE_MS,
  IMPACT_HITSTOP_MS,
  IMPACT_VIGNETTE_MS,
  impactProfile,
  playBoardCue,
  playCardDreamDissolve,
  playDreamDissolve,
  resetCueVfx,
  triggerAbilitySheen,
  triggerImpactFx,
} from "./effects";
import { resetPacingForTests, setPacingRate } from "./pacing";
import type { ParticleStage } from "./particles-stage";

function mountBoardDom(): void {
  document.body.innerHTML =
    '<main id="app"></main><div id="wrap"><div id="stage"></div>' +
    '<button id="bEnd"></button><button id="bJour"></button></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

function mountRootedBoardDom(): void {
  document.body.innerHTML =
    '<div id="app-root"><main id="app"></main><div id="wrap"><div id="stage"></div>' +
    '<button id="bEnd"></button><button id="bJour"></button></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div></div>';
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

  it("tracks transient-class timers per element so a retrigger is not stripped by the old timer", () => {
    vi.useFakeTimers();
    try {
      const element = document.createElement("div");
      document.body.appendChild(element);
      triggerAbilitySheen(element);
      expect(element.classList.contains("fx-sheen")).toBe(true);
      vi.advanceTimersByTime(500);
      // Retrigger before the first 720ms cleanup fires.
      triggerAbilitySheen(element);
      vi.advanceTimersByTime(500); // t=1000: past the old cleanup (720), before the new one (1220)
      expect(element.classList.contains("fx-sheen")).toBe(true);
      vi.advanceTimersByTime(220);
      expect(element.classList.contains("fx-sheen")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips WAAPI translate/scale deals when reduced motion is requested", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: true,
          media: query,
          onchange: null,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
        }) as unknown as MediaQueryList,
    );
    const { dream } = createHarness();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    const boss = enemyCardId("boss");
    dream.zones.addToScene(boss);
    dream.zones.addToScene("dmem:0");
    board.sync(dream.snapshot);
    const snapshot = dream.snapshot;
    const animate = vi.spyOn(Element.prototype, "animate");

    await board.playCue(
      { kind: "hellEscalationFlip", targetIds: [boss], meta: { step: 2 } },
      snapshot,
      true,
    );
    await board.playCue(
      {
        kind: "bullyYankEnemy",
        sourceId: enemyCardId("bully"),
        targetIds: ["dmem:0"],
        zoneFrom: "visions",
        zoneTo: "scene",
      },
      snapshot,
      true,
    );

    expect(animate).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("names and marks the cards Run leaves behind before they go", async () => {
    const { dream } = createHarness();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    for (const id of ["bmem:0", "dmem:0", "bmem:1"]) dream.zones.addToScene(id);
    const snapshot = dream.snapshot;
    board.sync(snapshot);
    const names = ["bmem:0", "dmem:0"].map((id) => snapshot.cards[id]!.name);
    const caption = () => document.getElementById("strip")!.textContent ?? "";
    const marked = () => [...document.querySelectorAll<HTMLElement>(".fx-leaving")].map((el) => el.dataset.cardId);

    vi.useFakeTimers();
    try {
      let done = false;
      const cue = board
        .playCue({ kind: "runWind", cardIds: ["bmem:0", "dmem:0"] }, snapshot, false)
        .then(() => void (done = true));
      await vi.advanceTimersByTimeAsync(1200);
      expect(done).toBe(false);
      expect(marked().sort()).toEqual(["bmem:0", "dmem:0"]);
      expect(document.querySelectorAll(".fx-leaving-tag")).toHaveLength(2);
      for (const name of names) expect(caption().toLowerCase()).toContain(name.toLowerCase());
      expect(caption()).toMatch(/drift away\.$/);

      await vi.advanceTimersByTimeAsync(600);
      await cue;
      expect(marked()).toEqual([]);
      expect(document.querySelector(".fx-leaving-tag")).toBeNull();
      expect(document.getElementById("stage")!.dataset.leaving).toBeUndefined();
      expect(caption()).toBe("");
    } finally {
      vi.useRealTimers();
      board.stopAmbient();
    }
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

describe("Phase 1.2 resolver cue VFX (spec §1.2)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mountRootedBoardDom();
  });

  afterEach(() => {
    resetCueVfx();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function newBoard(): { board: Board; dream: ReturnType<typeof createHarness>["dream"] } {
    const { dream } = createHarness();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    return { board, dream };
  }

  it("spawns dentist ghosts, devil veins, the mom silhouette, and mate slabs with transient classes", async () => {
    const { board, dream } = newBoard();
    const snapshot = dream.snapshot;
    board.sync(snapshot);
    const fxLayer = document.getElementById("fx-layer")!;
    const zVis = board.zoneRect("zVis")!;
    const zLoc = board.zoneRect("zLoc")!;
    const pile = document.getElementById("zVis")!;
    const animateSpy = vi.spyOn(Element.prototype, "animate");

    await board.playCue(
      {
        kind: "dentistPullFront",
        targetIds: snapshot.zones.visions.slice(-3),
        zoneFrom: "visions",
        zoneTo: "visions",
        meta: { count: 3 },
      },
      snapshot,
      true,
    );

    const ghosts = [...fxLayer.querySelectorAll<HTMLElement>(".ghost-card-back--dentist")];
    expect(ghosts).toHaveLength(3);
    expect(ghosts[0]!.style.left).toBe(`${Math.round(zVis.x + 10)}px`);
    expect(ghosts[0]!.style.top).toBe(`${Math.round(zVis.y + 14)}px`);
    expect(ghosts[0]!.style.width).toBe(`${Math.round(zVis.w)}px`);
    expect(ghosts[0]!.style.height).toBe(`${Math.round(zVis.h)}px`);
    expect(ghosts.every((ghost) => ghost.style.zIndex === "40")).toBe(true);

    const ghostCalls = animateSpy.mock.calls
      .map(([keyframes, options]) => ({
        keyframes: keyframes as Keyframe[],
        options: (options ?? {}) as KeyframeAnimationOptions,
      }))
      .filter((call) => call.options.duration === 420);
    expect(ghostCalls.map((call) => call.options.delay)).toEqual([0, 70, 140]);
    expect(ghostCalls[0]!.options.easing).toBe("cubic-bezier(0.24, 0.82, 0.3, 1)");
    expect(JSON.stringify(ghostCalls[0]!.keyframes)).toContain("translate(-48px, -18px)");
    expect(JSON.stringify(ghostCalls[0]!.keyframes)).toContain("scale(1.06)");
    expect(JSON.stringify(ghostCalls[0]!.keyframes)).toContain("rgba(255, 255, 255, 0.75)");

    vi.advanceTimersByTime(1200);
    expect(fxLayer.querySelectorAll(".ghost-card-back--dentist")).toHaveLength(0);

    await board.playCue(
      {
        kind: "devilSummonTop",
        sourceId: enemyCardId("devil"),
        targetIds: [FEAR_CARD_ID],
        zoneTo: "visions",
      },
      snapshot,
      true,
    );
    expect(pile.classList.contains("cue-devil-veins")).toBe(true);
    expect(fxLayer.querySelector(".devil-veins-overlay")).not.toBeNull();
    vi.advanceTimersByTime(700);
    expect(pile.classList.contains("cue-devil-veins")).toBe(false);
    expect(fxLayer.querySelector(".devil-veins-overlay")).toBeNull();

    pile.classList.add("visions-fear-imminent");
    await board.playCue(
      {
        kind: "momTuckBottom",
        sourceId: powerCardId("mom"),
        targetIds: [FEAR_CARD_ID],
        zoneFrom: "visions",
        zoneTo: "visions",
      },
      snapshot,
      true,
    );
    expect(pile.classList.contains("visions-fear-imminent")).toBe(false);
    const momGhost = fxLayer.querySelector<HTMLElement>(".ghost-card-back--mom");
    expect(momGhost).not.toBeNull();
    expect(momGhost!.style.zIndex).toBe("1");
    vi.advanceTimersByTime(700);
    expect(fxLayer.querySelector(".ghost-card-back--mom")).toBeNull();

    await board.playCue(
      {
        kind: "mateSplitLocations",
        sourceId: powerCardId("mate"),
        meta: { promotedId: locationCardId("home"), buriedId: locationCardId("school") },
      },
      snapshot,
      true,
    );
    expect(fxLayer.querySelectorAll(".ghost-card-back--promoted")).toHaveLength(1);
    expect(fxLayer.querySelectorAll(".ghost-card-back--buried")).toHaveLength(1);
    const promoted = fxLayer.querySelector<HTMLElement>(".ghost-card-back--promoted")!;
    expect(promoted.style.left).toBe(`${Math.round(zLoc.x)}px`);
    expect(promoted.style.width).toBe(`${Math.round(zLoc.w)}px`);
    expect(document.getElementById("zLoc")!.classList.contains("cue-mate-split")).toBe(true);
    vi.advanceTimersByTime(1500);
    expect(fxLayer.querySelectorAll(".ghost-card-back")).toHaveLength(0);
    expect(document.getElementById("zLoc")!.classList.contains("cue-mate-split")).toBe(false);

    // With a single remaining location only the promoted slab is drawn.
    await board.playCue(
      {
        kind: "mateSplitLocations",
        sourceId: powerCardId("mate"),
        meta: { promotedId: locationCardId("home"), buriedId: null },
      },
      snapshot,
      true,
    );
    expect(fxLayer.querySelectorAll(".ghost-card-back--promoted")).toHaveLength(1);
    expect(fxLayer.querySelectorAll(".ghost-card-back--buried")).toHaveLength(0);
    vi.advanceTimersByTime(1500);
  });

  it("draws the bully tension line + FLIP, hearth ring + clones, sunbeam shaft + clone, and memory-fade clone", async () => {
    const { board, dream } = newBoard();
    const enemyId = enemyCardId("boss");
    dream.zones.addToScene(enemyCardId("bully"));
    board.sync(dream.snapshot);
    const bossEl = board.elementFor(enemyId)!;
    const bossPre = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(bossEl.style.transform)!;
    const preX = Number(bossPre[1]);
    const preY = Number(bossPre[2]);

    dream.zones.addToScene(enemyId);
    dream.zones.addToScene("dmem:0");
    dream.zones.addToScene("dmem:1");
    dream.zones.addToScene("bmem:0");
    const snapshot = dream.snapshot;
    board.sync(snapshot);
    const fxLayer = document.getElementById("fx-layer")!;
    const zVis = board.zoneRect("zVis")!;
    const animateSpy = vi.spyOn(Element.prototype, "animate");

    await board.playCue(
      {
        kind: "bullyYankEnemy",
        sourceId: enemyCardId("bully"),
        targetIds: [enemyId],
        zoneFrom: "visions",
        zoneTo: "scene",
      },
      snapshot,
      true,
    );
    const bullyTether = fxLayer.querySelector<SVGPathElement>("path.bully-tether");
    expect(bullyTether).not.toBeNull();
    expect(bullyTether!.getAttribute("d")).toMatch(/^M .+ Q .+ .+$/);
    expect(bullTetherParentIsSvg(bullyTether!)).toBe(true);
    expect(fxLayer.querySelector("svg.tether-svg.bully-tether-svg")).not.toBeNull();
    expect(bossEl.classList.contains("fx-bully-yank")).toBe(true);
    const flip = animateSpy.mock.calls
      .map(([keyframes, options]) => ({
        keyframes: keyframes as Keyframe[],
        options: (options ?? {}) as KeyframeAnimationOptions,
      }))
      .find((call) => call.options.duration === 380);
    expect(flip).toBeDefined();
    expect(flip!.options.delay).toBe(180);
    expect(flip!.options.easing).toBe("cubic-bezier(0.2, 1.35, 0.4, 1)");
    expect(String(flip!.keyframes[0]!.transform)).toBe(
      `translate(${Math.round(preX)}px, ${Math.round(preY)}px) rotate(-8deg) scale(0.86)`,
    );
    expect(String(flip!.keyframes[1]!.transform)).toBe(bossEl.style.transform);
    vi.advanceTimersByTime(300);
    expect(fxLayer.querySelector("path.bully-tether")).toBeNull();
    vi.advanceTimersByTime(1600);
    expect(bossEl.classList.contains("fx-bully-yank")).toBe(false);

    await board.playCue(
      {
        kind: "hearthSweep",
        sourceId: locationCardId("home"),
        targetIds: ["dmem:0", "dmem:1"],
        zoneFrom: "scene",
        zoneTo: "visions",
      },
      snapshot,
      true,
    );
    const ring = fxLayer.querySelector<HTMLElement>(".hearth-ring");
    expect(ring).not.toBeNull();
    const ringCall = animateSpy.mock.calls
      .map(([keyframes, options]) => ({
        keyframes: keyframes as Keyframe[],
        options: (options ?? {}) as KeyframeAnimationOptions,
      }))
      .find((call) => call.options.duration === 600);
    expect(JSON.stringify(ringCall!.keyframes)).toContain("scale(0.2)");
    expect(JSON.stringify(ringCall!.keyframes)).toContain("scale(2.8)");
    const hearthClones = [
      ...fxLayer.querySelectorAll<HTMLElement>(".ghost-clone--hearth"),
    ];
    expect(hearthClones).toHaveLength(2);
    expect(hearthClones.map((clone) => clone.dataset.cardId).sort()).toEqual(["dmem:0", "dmem:1"]);
    expect(hearthClones[0]!.querySelector(".in .f")).not.toBeNull();
    const dmemEl = board.elementFor("dmem:0")!;
    const dmemX = Number(/translate\((-?[\d.]+)px/.exec(dmemEl.style.transform)![1]);
    const dmemBox = board.elementFor("dmem:0")!;
    const clone = hearthClones.find((item) => item.dataset.cardId === "dmem:0")!;
    const dx = parseFloat(clone.style.getPropertyValue("--hearth-dx"));
    expect(dx).toBe(
      Math.round(zVis.x + zVis.w / 2 - (dmemX + parseFloat(dmemBox.style.width) / 2)),
    );
    const hearthCloneCalls = animateSpy.mock.calls
      .map(([keyframes, options]) => ({
        keyframes: keyframes as Keyframe[],
        options: (options ?? {}) as KeyframeAnimationOptions,
      }))
      .filter((call) => call.options.duration === 460);
    expect(hearthCloneCalls).toHaveLength(2);
    expect(JSON.stringify(hearthCloneCalls[0]!.keyframes)).toContain("rotate(-6deg)");
    expect(JSON.stringify(hearthCloneCalls[0]!.keyframes)).toContain("scale(0.75)");
    expect(dmemEl.classList.contains("fx-hearth-source")).toBe(true);
    vi.advanceTimersByTime(1600);
    expect(fxLayer.querySelectorAll(".ghost-clone--hearth")).toHaveLength(0);
    expect(fxLayer.querySelector(".hearth-ring")).toBeNull();
    expect(dmemEl.classList.contains("fx-hearth-source")).toBe(false);

    await board.playCue(
      { kind: "sunbeamDissolve", sourceId: locationCardId("happy"), targetIds: ["dmem:0"] },
      snapshot,
      true,
    );
    expect(fxLayer.querySelector(".sunbeam-shaft")).not.toBeNull();
    expect(fxLayer.querySelectorAll(".sunbeam-clone")).toHaveLength(1);
    expect(dmemEl.classList.contains("fx-sunbeam-source")).toBe(true);
    const sunbeamCall = animateSpy.mock.calls
      .map(([keyframes, options]) => ({
        keyframes: keyframes as Keyframe[],
        options: (options ?? {}) as KeyframeAnimationOptions,
      }))
      .find((call) => call.options.duration === 520);
    expect(JSON.stringify(sunbeamCall!.keyframes)).toContain("brightness(2.2) blur(4px)");
    expect(JSON.stringify(sunbeamCall!.keyframes)).toContain("translateY(-22px) scale(1.04)");
    vi.advanceTimersByTime(1600);
    expect(fxLayer.querySelector(".sunbeam-shaft")).toBeNull();
    expect(fxLayer.querySelectorAll(".sunbeam-clone")).toHaveLength(0);
    expect(dmemEl.classList.contains("fx-sunbeam-source")).toBe(false);

    await board.playCue(
      { kind: "memoryFade", sourceId: locationCardId("nursing"), targetIds: ["bmem:0"] },
      snapshot,
      true,
    );
    expect(fxLayer.querySelectorAll(".memory-fade-clone")).toHaveLength(1);
    const bmemEl = board.elementFor("bmem:0")!;
    expect(bmemEl.classList.contains("fx-memory-fade-source")).toBe(true);
    const fadeCall = animateSpy.mock.calls
      .map(([keyframes, options]) => ({
        keyframes: keyframes as Keyframe[],
        options: (options ?? {}) as KeyframeAnimationOptions,
      }))
      .find((call) => call.options.duration === 750);
    expect(JSON.stringify(fadeCall!.keyframes)).toContain(
      "sepia(0.85) contrast(0.8) blur(5px)",
    );
    expect(JSON.stringify(fadeCall!.keyframes)).toContain("translate(10px, -8px)");
    vi.advanceTimersByTime(1600);
    expect(fxLayer.querySelectorAll(".ghost-clone")).toHaveLength(0);
    expect(bmemEl.classList.contains("fx-memory-fade-source")).toBe(false);
  });

  it("washes toneShift colors, stamps the work-drain ripple, and draws the BFF echo tether + pill", async () => {
    const { board, dream } = newBoard();
    dream.zones.addToScene(powerCardId("bff"));
    dream.zones.addToScene(enemyCardId("boss"));
    const snapshot = dream.snapshot;
    board.sync(snapshot);
    const fxLayer = document.getElementById("fx-layer")!;
    const stageBg = document.getElementById("stage-bg")!;
    const dormEl = board.elementFor(locationCardId("dorm"))!;
    const dormBadge = dormEl.querySelector<HTMLElement>(".tg")!;

    await board.playCue(
      { kind: "toneShift", sourceId: locationCardId("dorm"), meta: { tone: "b" } },
      snapshot,
      true,
    );
    expect(fxLayer.querySelector(".tone-wash--bright")).not.toBeNull();
    expect(stageBg.classList.contains("tone-wash-bg")).toBe(true);
    expect(stageBg.classList.contains("tone-wash-bg--bright")).toBe(true);
    expect(dormEl.classList.contains("fx-tone-wash--bright")).toBe(true);
    expect(dormBadge.classList.contains("fx-tone-flip")).toBe(true);
    vi.advanceTimersByTime(800);
    expect(fxLayer.querySelector(".tone-wash")).toBeNull();
    expect(stageBg.classList.contains("tone-wash-bg")).toBe(false);
    expect(dormEl.classList.contains("fx-tone-wash")).toBe(false);
    expect(dormBadge.classList.contains("fx-tone-flip")).toBe(false);

    await board.playCue(
      { kind: "toneShift", sourceId: locationCardId("dorm"), meta: { tone: "d" } },
      snapshot,
      true,
    );
    expect(fxLayer.querySelector(".tone-wash--dark")).not.toBeNull();
    expect(dormEl.classList.contains("fx-tone-wash--dark")).toBe(true);
    vi.advanceTimersByTime(800);
    expect(fxLayer.querySelector(".tone-wash")).toBeNull();

    const actorEl = board.elementFor(abilityActorId("fight"))!;
    const actorAnimate = vi.spyOn(actorEl, "animate");
    await board.playCue(
      { kind: "workDrain", sourceId: locationCardId("work"), targetIds: [abilityActorId("fight")] },
      snapshot,
      true,
    );
    expect(fxLayer.querySelector(".tax-ripple")).not.toBeNull();
    expect(fxLayer.querySelector(".tax-rest-badge")).not.toBeNull();
    expect(fxLayer.querySelector(".tax-rest-badge svg")).not.toBeNull();
    expect(actorEl.classList.contains("fx-work-drain")).toBe(true);
    const depress = actorAnimate.mock.calls
      .map(([keyframes]) => keyframes as Keyframe[])
      .find((keyframes) => keyframes.some((frame) => frame.translate === "0 3px"));
    expect(depress).toBeDefined();
    vi.advanceTimersByTime(800);
    expect(fxLayer.querySelector(".tax-ripple")).toBeNull();
    expect(fxLayer.querySelector(".tax-rest-badge")).toBeNull();
    expect(actorEl.classList.contains("fx-work-drain")).toBe(false);

    await board.playCue(
      {
        kind: "bffEchoTether",
        sourceId: powerCardId("bff"),
        targetIds: [abilityActorId("fight")],
        meta: { upgraded: false },
      },
      snapshot,
      true,
    );
    const tether = fxLayer.querySelector<SVGPathElement>("path.bff-tether");
    expect(tether).not.toBeNull();
    expect(tether!.getAttribute("class")).toContain("tether");
    expect(tether!.getAttribute("d")).toMatch(/^M .+ Q .+ .+$/);
    expect(fxLayer.querySelector("svg.bff-tether-svg")).not.toBeNull();
    const pill = fxLayer.querySelector<HTMLElement>(".bff-echo-pill");
    expect(pill?.textContent).toBe("ECHO");
    expect(board.elementFor(powerCardId("bff"))!.classList.contains("fx-bff-source")).toBe(true);
    expect(actorEl.classList.contains("fx-bff-target")).toBe(true);
    vi.advanceTimersByTime(900);
    expect(fxLayer.querySelector("path.bff-tether")).toBeNull();
    expect(fxLayer.querySelector(".bff-echo-pill")).toBeNull();
    expect(actorEl.classList.contains("fx-bff-target")).toBe(false);

    await board.playCue(
      {
        kind: "bffEchoTether",
        sourceId: powerCardId("bff"),
        targetIds: [abilityActorId("fight")],
        meta: { upgraded: true },
      },
      snapshot,
      true,
    );
    const upgradedPill = fxLayer.querySelector<HTMLElement>(".bff-echo-pill");
    expect(upgradedPill?.textContent).toBe("UPGRADED ECHO");
    expect(upgradedPill?.classList.contains("bff-echo-pill--upgraded")).toBe(true);
    vi.advanceTimersByTime(900);
    expect(fxLayer.querySelector(".bff-echo-pill")).toBeNull();
  });

  it("ends the hidden card flip, and nothing else, when a Hell deal takes over", async () => {
    const { board, dream } = newBoard();
    const enemyId = enemyCardId("boss");
    dream.zones.addToScene(enemyId);
    const snapshot = dream.snapshot;
    board.sync(snapshot);
    const inner = board.elementFor(enemyId)!.querySelector<HTMLElement>(".in")!;
    const flip = { animationName: "card-flip-up", cancel: vi.fn() };
    const lunge = { animationName: "fx-lunge-kf", cancel: vi.fn() };
    const tilt = { transitionProperty: "transform", cancel: vi.fn() };
    Object.defineProperty(inner, "getAnimations", { configurable: true, value: () => [flip, lunge, tilt] });

    await board.playCue({ kind: "hellEscalationFlip", targetIds: [enemyId], meta: { step: 1 } }, snapshot, true);
    expect(flip.cancel).toHaveBeenCalledTimes(1);
    expect(lunge.cancel).not.toHaveBeenCalled();
    expect(tilt.cancel).not.toHaveBeenCalled();
  });

  it("raises --hell-vignette on #app-root with a per-step deal duration and decays after the last flip", async () => {
    const { board, dream } = newBoard();
    const enemyId = enemyCardId("boss");
    dream.zones.addToScene(enemyId);
    const snapshot = dream.snapshot;
    board.sync(snapshot);
    const enemyEl = board.elementFor(enemyId)!;
    const root = document.getElementById("app-root")!;
    const animateSpy = vi.spyOn(Element.prototype, "animate");

    await board.playCue(
      { kind: "hellEscalationFlip", targetIds: [enemyId], meta: { step: 1 } },
      snapshot,
      true,
    );
    expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.12");
    expect(root.classList.contains("hell-vignette-host")).toBe(true);
    expect(enemyEl.style.getPropertyValue("--hell-deal-ms")).toBe("305ms");
    expect(enemyEl.classList.contains("fx-hell-flip")).toBe(true);
    const deal = animateSpy.mock.calls
      .map(([keyframes, options]) => ({
        keyframes: keyframes as Keyframe[],
        options: (options ?? {}) as KeyframeAnimationOptions,
      }))
      .find((call) => call.options.duration === 305);
    expect(deal).toBeDefined();

    vi.advanceTimersByTime(500);
    expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.12");
    await board.playCue(
      { kind: "hellEscalationFlip", targetIds: [enemyId], meta: { step: 2 } },
      snapshot,
      true,
    );
    expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.24");
    expect(enemyEl.style.getPropertyValue("--hell-deal-ms")).toBe("270ms");
    vi.advanceTimersByTime(600);
    expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.24");
    vi.advanceTimersByTime(50);
    expect(root.style.getPropertyValue("--hell-vignette")).toBe("0");
    expect(root.classList.contains("hell-vignette-host")).toBe(true);
    vi.advanceTimersByTime(700);
    expect(root.classList.contains("hell-vignette-host")).toBe(false);

    await board.playCue(
      { kind: "hellEscalationFlip", targetIds: [enemyId], meta: { step: 10 } },
      snapshot,
      true,
    );
    expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.75");
    expect(enemyEl.style.getPropertyValue("--hell-deal-ms")).toBe("120ms");
  });

  it("falls back to #stage for the hell vignette when #app-root is absent", async () => {
    mountBoardDom();
    const { board, dream } = newBoard();
    const enemyId = enemyCardId("boss");
    dream.zones.addToScene(enemyId);
    const snapshot = dream.snapshot;
    board.sync(snapshot);
    const stage = document.getElementById("stage")!;

    await board.playCue(
      { kind: "hellEscalationFlip", targetIds: [enemyId], meta: { step: 3 } },
      snapshot,
      true,
    );
    expect(stage.style.getPropertyValue("--hell-vignette")).toBe("0.36");
    expect(stage.classList.contains("hell-vignette-host")).toBe(true);
    vi.advanceTimersByTime(650);
    expect(stage.style.getPropertyValue("--hell-vignette")).toBe("0");
    vi.advanceTimersByTime(700);
    expect(stage.classList.contains("hell-vignette-host")).toBe(false);
  });
});

function bullTetherParentIsSvg(path: SVGPathElement): boolean {
  return path.ownerSVGElement?.classList.contains("tether-svg") ?? false;
}

/* ── Game-feel slice: hit-stop, scaled impact shake, dream dissolve, pacing ── */

function manualStage(): {
  stage: HTMLDivElement;
  fxLayer: HTMLDivElement;
  card: HTMLDivElement;
  snapshot: ReturnType<typeof createHarness>["dream"]["snapshot"];
} {
  const stage = document.getElementById("stage") as HTMLDivElement;
  stage.innerHTML = '<div id="fx-layer"></div>';
  const card = document.createElement("div");
  card.className = "card";
  card.dataset.cardId = "bmem:0";
  card.style.width = "100px";
  card.style.height = "150px";
  card.style.transform = "translate(40px, 60px)";
  card.innerHTML = '<div class="in"><div class="f"><div class="val">3</div></div></div>';
  stage.appendChild(card);
  const fxLayer = stage.querySelector<HTMLDivElement>("#fx-layer")!;
  return { stage, fxLayer, card, snapshot: createHarness().dream.snapshot };
}

function manualCtx(
  fixture: ReturnType<typeof manualStage>,
  fast = false,
): {
  stage: HTMLDivElement;
  fxLayer: HTMLDivElement;
  cardElement: (id: string) => HTMLDivElement | undefined;
  zoneRect: () => null;
  fast: boolean;
} {
  return {
    stage: fixture.stage,
    fxLayer: fixture.fxLayer,
    cardElement: (id: string) => (id === "bmem:0" ? fixture.card : undefined),
    zoneRect: () => null,
    fast,
  };
}

function mockReducedMotion(): void {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  );
}

describe("hit-stop and magnitude-scaled impact shake", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mountRootedBoardDom();
  });

  afterEach(() => {
    resetCueVfx();
    resetPacingForTests();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("maps tiers to 2/4/8px, 50/65/95ms hit-stop, 200/300/500ms ease-out and a ±1deg tier-3 lean", () => {
    expect(impactProfile(1)).toEqual({
      tier: 1,
      amplitudePx: 2,
      rotationDeg: 0,
      hitStopMs: 50,
      durationMs: 200,
      easing: "ease-out",
    });
    expect(impactProfile(2)).toEqual({
      tier: 2,
      amplitudePx: 4,
      rotationDeg: 0,
      hitStopMs: 65,
      durationMs: 300,
      easing: "ease-out",
    });
    expect(impactProfile(3)).toEqual({
      tier: 3,
      amplitudePx: 8,
      rotationDeg: 1,
      hitStopMs: 95,
      durationMs: 500,
      easing: "ease-out",
    });
    expect(IMPACT_HITSTOP_MS).toEqual({ 1: 50, 2: 65, 3: 95 });
    expect(IMPACT_VIGNETTE_MS).toBe(120);
  });

  it("freezes only the struck cards for the tier's hit-stop, pauses WAAPI, then shakes the stage via CSS variables and cleans up", () => {
    const { stage, fxLayer } = manualStage();
    const a = document.createElement("div");
    const b = document.createElement("div");
    const idle = document.createElement("div");
    stage.append(a, b, idle);
    const animation = {
      playState: "running" as string,
      pause: vi.fn(() => {
        animation.playState = "paused";
      }),
      play: vi.fn(() => {
        animation.playState = "running";
      }),
    };
    Object.defineProperty(a, "getAnimations", {
      value: () => [animation],
      configurable: true,
    });

    const applied = triggerImpactFx({ stage, fxLayer, fast: false }, 2, [a, a, b, null, undefined]);
    expect(applied).toBe(true);
    // WAAPI pause (CSS class is the fallback/companion).
    expect(animation.pause).toHaveBeenCalledTimes(1);
    expect(a.classList.contains("fx-hitstop")).toBe(true);
    expect(b.classList.contains("fx-hitstop")).toBe(true);
    expect(idle.classList.contains("fx-hitstop")).toBe(false);
    // CSS-variable driven tier 2 shake, delayed behind the hit-stop.
    expect(stage.classList.contains("fx-impact")).toBe(true);
    expect(stage.classList.contains("fx-impact--2")).toBe(true);
    expect(stage.classList.contains("fx-shake-2")).toBe(true);
    expect(stage.dataset.impactTier).toBe("2");
    expect(stage.style.getPropertyValue("--fx-impact-x")).toBe("4px");
    expect(stage.style.getPropertyValue("--fx-impact-y")).toBe("4px");
    expect(stage.style.getPropertyValue("--fx-impact-rot")).toBe("0deg");
    expect(stage.style.getPropertyValue("--fx-impact-duration")).toBe("300ms");
    expect(stage.style.getPropertyValue("--fx-impact-delay")).toBe("65ms");

    vi.advanceTimersByTime(IMPACT_HITSTOP_MS[2]);
    expect(a.classList.contains("fx-hitstop")).toBe(false);
    expect(b.classList.contains("fx-hitstop")).toBe(false);
    expect(animation.play).toHaveBeenCalledTimes(1);
    expect(stage.classList.contains("fx-impact")).toBe(true);

    vi.advanceTimersByTime(300);
    // 365ms: still inside the 65ms lead-in + 300ms shake (+ 40ms pad).
    expect(stage.classList.contains("fx-impact")).toBe(true);
    vi.advanceTimersByTime(40);
    expect(stage.classList.contains("fx-impact")).toBe(false);
    expect(stage.classList.contains("fx-impact--2")).toBe(false);
    expect(stage.classList.contains("fx-shake-2")).toBe(false);
    expect(stage.dataset.impactTier).toBeUndefined();
    expect(stage.style.getPropertyValue("--fx-impact-x")).toBe("");
    expect(stage.style.getPropertyValue("--fx-impact-duration")).toBe("");
  });

  it("adds the 120ms crimson edge vignette on tier 3 and removes it before the shake settles", () => {
    const { stage, fxLayer } = manualStage();
    expect(triggerImpactFx({ stage, fxLayer, fast: false }, 3, [], { vignette: true })).toBe(true);
    expect(stage.classList.contains("fx-impact--3")).toBe(true);
    expect(stage.style.getPropertyValue("--fx-impact-x")).toBe("8px");
    expect(stage.style.getPropertyValue("--fx-impact-rot")).toBe("1deg");
    expect(stage.style.getPropertyValue("--fx-impact-duration")).toBe("500ms");
    const vignette = fxLayer.querySelector<HTMLElement>(".fx-impact-vignette");
    expect(vignette).not.toBeNull();
    expect(vignette!.getAttribute("aria-hidden")).toBe("true");
    expect(vignette!.style.getPropertyValue("--fx-impact-delay")).toBe("95ms");

    vi.advanceTimersByTime(IMPACT_HITSTOP_MS[3] + IMPACT_VIGNETTE_MS + 40);
    expect(fxLayer.querySelector(".fx-impact-vignette")).toBeNull();
    expect(stage.classList.contains("fx-impact--3")).toBe(true);
    vi.advanceTimersByTime(400);
    expect(stage.classList.contains("fx-impact")).toBe(false);
    expect(stage.dataset.impactTier).toBeUndefined();
  });

  it("skips the impact entirely in fast mode and for reduced motion (no classes, nodes or timers)", () => {
    const { stage, fxLayer, card } = manualStage();
    expect(triggerImpactFx({ stage, fxLayer, fast: true }, 3, [card], { vignette: true })).toBe(
      false,
    );
    expect(stage.classList.contains("fx-impact")).toBe(false);
    expect(stage.dataset.impactTier).toBeUndefined();
    expect(stage.style.getPropertyValue("--fx-impact-x")).toBe("");
    expect(card.classList.contains("fx-hitstop")).toBe(false);
    expect(fxLayer.children).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);

    mockReducedMotion();
    expect(triggerImpactFx({ stage, fxLayer, fast: false }, 3, [card], { vignette: true })).toBe(
      false,
    );
    expect(stage.classList.contains("fx-impact")).toBe(false);
    expect(card.classList.contains("fx-hitstop")).toBe(false);
    expect(fxLayer.children).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("maps every cue to its tier/targets and cleans up while the Dream timeline keeps running", async () => {
    const fixture = manualStage();
    const { stage, fxLayer, card, snapshot } = fixture;
    const ctx = manualCtx(fixture);
    const cases: Array<{
      name: string;
      cue: DreamCue;
      tier: 1 | 2 | 3;
      hitStop: boolean;
      vignette: boolean;
    }> = [
      { name: "partnerDrain", cue: { kind: "partnerDrain", cardIds: ["bmem:0"] }, tier: 1, hitStop: true, vignette: false },
      {
        name: "workDrain",
        cue: { kind: "workDrain", sourceId: locationCardId("work"), targetIds: ["bmem:0"] },
        tier: 1,
        hitStop: true,
        vignette: false,
      },
      { name: "darkSinge", cue: { kind: "darkSinge", cardId: "bmem:0" }, tier: 1, hitStop: true, vignette: false },
      { name: "toyZero", cue: { kind: "toyZero", items: [{ cardId: "bmem:0", from: 2 }] }, tier: 1, hitStop: true, vignette: false },
      { name: "makePeaceZero", cue: { kind: "makePeaceZero", cardId: "bmem:0" }, tier: 1, hitStop: true, vignette: false },
      { name: "collapseCrumble", cue: { kind: "collapseCrumble", cardIds: ["bmem:0"] }, tier: 2, hitStop: true, vignette: false },
      { name: "angelBanish", cue: { kind: "angelBanish", cardId: "bmem:0" }, tier: 1, hitStop: true, vignette: false },
      { name: "exLock", cue: { kind: "exLock", cardIds: ["bmem:0"] }, tier: 2, hitStop: true, vignette: false },
      { name: "bossSlam", cue: { kind: "bossSlam", actorIds: ["bmem:0"] }, tier: 2, hitStop: true, vignette: false },
      { name: "fearEnter#1", cue: { kind: "fearEnter", cardId: "bmem:0", appearances: 1 }, tier: 3, hitStop: true, vignette: true },
      { name: "fearEnter#2", cue: { kind: "fearEnter", cardId: "bmem:0", appearances: 2 }, tier: 3, hitStop: true, vignette: true },
      { name: "fearEnter#3", cue: { kind: "fearEnter", cardId: "bmem:0", appearances: 3 }, tier: 3, hitStop: true, vignette: true },
      { name: "fearCrumble", cue: { kind: "fearCrumble", cardId: "bmem:0" }, tier: 3, hitStop: true, vignette: true },
      { name: "nightmareJolt", cue: { kind: "nightmareJolt" }, tier: 3, hitStop: false, vignette: true },
    ];

    for (const item of cases) {
      const pending = playBoardCue(ctx, item.cue, snapshot);
      expect(stage.dataset.impactTier, item.name).toBe(String(item.tier));
      expect(stage.classList.contains(`fx-impact--${item.tier}`), item.name).toBe(true);
      expect(card.classList.contains("fx-hitstop"), item.name).toBe(item.hitStop);
      expect(
        fxLayer.querySelector(".fx-impact-vignette") !== null,
        `${item.name} vignette`,
      ).toBe(item.vignette);
      // The cue stays async (the caller's beat wait is untouched) and the
      // stage is never frozen with a lock class.
      expect(stage.classList.contains("fx-hitstop")).toBe(false);
      await vi.advanceTimersByTimeAsync(1400);
      await pending;
      expect(stage.classList.contains("fx-impact"), item.name).toBe(false);
      expect(card.classList.contains("fx-hitstop"), item.name).toBe(false);
      expect(fxLayer.querySelector(".fx-impact-vignette"), item.name).toBeNull();
      resetCueVfx();
    }
  });

  it("shows how much a drain really took", async () => {
    const fixture = manualStage();
    const cue: DreamCue = { kind: "partnerDrain", cardIds: ["bmem:0"], amount: 5 };
    await playBoardCue(manualCtx(fixture, true), cue, fixture.snapshot);
    expect(fixture.fxLayer.querySelector(".fx-float-badge")?.textContent).toBe("-5");
    resetCueVfx();
  });

  it("scales non-fast cue waits by the player pacing rate (2×), while fast mode resolves immediately", async () => {
    const fixture = manualStage();
    const snapshot = fixture.snapshot;
    const cue: DreamCue = { kind: "partnerDrain", cardIds: ["bmem:0"] };
    setPacingRate(2);
    let settled = false;
    const pending = playBoardCue(manualCtx(fixture), cue, snapshot).then(() => {
      settled = true;
    });
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(10); // 420ms / 2 = 210ms
    expect(settled).toBe(true);
    await pending;
    resetCueVfx();

    let fastSettled = false;
    const fastPending = playBoardCue(manualCtx(fixture, true), cue, snapshot).then(() => {
      fastSettled = true;
    });
    await fastPending;
    expect(fastSettled).toBe(true);
  });
});

describe("dream-dissolve displacement on actual cards", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mountRootedBoardDom();
  });

  afterEach(() => {
    resetCueVfx();
    resetPacingForTests();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("warps the actual crumbling card through the shared #dream-dissolve filter and restores it after cleanup", async () => {
    const fixture = manualStage();
    const { stage, fxLayer, card, snapshot } = fixture;
    const pending = playBoardCue(
      manualCtx(fixture),
      { kind: "collapseCrumble", cardIds: ["bmem:0"] },
      snapshot,
    );

    // The real board card carries the being-destroyed state, not a ghost clone.
    expect(fxLayer.querySelector('[data-being-destroyed="true"]')).toBeNull();
    expect(card.getAttribute("data-being-destroyed")).toBe("true");
    expect(card.classList.contains("card--dissolving")).toBe(true);
    expect(card.classList.contains("fx-crumble")).toBe(false);
    expect(card.style.filter).toContain("url(#dream-dissolve)");

    const defs = document.getElementById("dream-dissolve-defs");
    expect(defs).not.toBeNull();
    expect(defs!.querySelector("filter#dream-dissolve")).not.toBeNull();
    const turbulence = defs!.querySelector("feTurbulence");
    expect(turbulence).not.toBeNull();
    expect(turbulence!.getAttribute("type")).toBe("fractalNoise");
    expect(Number(turbulence!.getAttribute("baseFrequency"))).toBeCloseTo(0.032, 5);
    expect(turbulence!.getAttribute("numOctaves")).toBe("3");
    expect(turbulence!.getAttribute("id")).toBe("dream-dissolve-turb");

    const displacement = defs!.querySelector("feDisplacementMap");
    expect(displacement).not.toBeNull();
    expect(displacement!.getAttribute("id")).toBe("dream-dissolve-disp");
    expect(displacement!.getAttribute("in")).toBe("SourceGraphic");
    expect(displacement!.getAttribute("in2")).toBe("noise");
    expect(displacement!.getAttribute("xChannelSelector")).toBe("R");
    expect(displacement!.getAttribute("yChannelSelector")).toBe("G");
    expect(Number(displacement!.getAttribute("scale"))).toBe(0);

    // Existing fracture + original card feedback is preserved.
    expect(fxLayer.querySelector(".fx-fracture")).not.toBeNull();

    // Mid-flight: rAF has ramped displacement up, and the actual card fades.
    await vi.advanceTimersByTimeAsync(350);
    const midScale = Number(displacement!.getAttribute("scale"));
    expect(midScale).toBeGreaterThan(100);
    expect(midScale).toBeLessThan(DREAM_DISSOLVE_MAX_SCALE);
    expect(Number(card.style.opacity)).toBeLessThan(1);
    expect(Number(card.style.opacity)).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(750);
    await pending;
    // The card is restored and the shared filter returns to a resting zero.
    expect(card.hasAttribute("data-being-destroyed")).toBe(false);
    expect(card.classList.contains("card--dissolving")).toBe(false);
    expect(card.style.filter).toBe("");
    expect(card.style.opacity).toBe("");
    expect(card.style.translate).toBe("");
    expect(Number(displacement!.getAttribute("scale"))).toBe(0);
    expect(fxLayer.querySelector(".fx-fracture")).toBeNull();
    expect(stage.querySelectorAll(".card")).toHaveLength(1);
    expect(card.isConnected).toBe(true);
  });

  it("uses the same actual-card filter for fearCrumble with a crimson fracture and cleans it up", async () => {
    const fixture = manualStage();
    const { fxLayer, card, snapshot } = fixture;
    const pending = playBoardCue(
      manualCtx(fixture),
      { kind: "fearCrumble", cardId: "bmem:0" },
      snapshot,
    );
    expect(card.getAttribute("data-being-destroyed")).toBe("true");
    expect(document.querySelector("#dream-dissolve feDisplacementMap")).not.toBeNull();
    expect(fxLayer.querySelector(".fx-fracture.fx-fracture-crimson")).not.toBeNull();
    expect(card.classList.contains("fx-fear-crumble")).toBe(false);
    expect(fxLayer.querySelector(".fx-impact-vignette")).not.toBeNull();
    expect(fixture.stage.dataset.impactTier).toBe("3");

    await vi.advanceTimersByTimeAsync(1200);
    await pending;
    expect(card.hasAttribute("data-being-destroyed")).toBe(false);
    expect(card.style.filter).toBe("");
    expect(fxLayer.querySelector(".fx-impact-vignette")).toBeNull();
    expect(fxLayer.querySelector(".fx-fracture")).toBeNull();
  });

  it("falls back to a CSS dissolve for actual cards and still clears the marker", async () => {
    const fixture = manualStage();
    const { stage, fxLayer, card } = fixture;
    const ctx = { stage, fxLayer, fast: false };
    const result = playCardDreamDissolve(ctx, card, { driver: "css" });
    expect(result).toBe(card);
    expect(card.getAttribute("data-being-destroyed")).toBe("true");
    expect(card.classList.contains("card--dissolving-fallback")).toBe(true);
    await vi.advanceTimersByTimeAsync(DREAM_DISSOLVE_MS + 160);
    expect(card.hasAttribute("data-being-destroyed")).toBe(false);
    expect(card.classList.contains("card--dissolving-fallback")).toBe(false);
  });

  it("still supports the standalone clone dissolve helper with its own embedded filter", async () => {
    const fixture = manualStage();
    const { stage, fxLayer, card } = fixture;
    const ctx = { stage, fxLayer, fast: false };
    const seed = 987;
    const clone = playDreamDissolve(ctx, card, { driver: "css", seed });
    expect(clone).not.toBeNull();
    expect(clone!.getAttribute("data-being-destroyed")).toBe("true");
    expect(clone!.classList.contains("ghost-clone--dissolve-fallback")).toBe(true);
    await vi.advanceTimersByTimeAsync(DREAM_DISSOLVE_MS + 150);
    expect(clone!.isConnected).toBe(false);
    expect(fxLayer.querySelector('[data-being-destroyed="true"]')).toBeNull();
  });

  it("skips the actual-card dissolve and impacts in fast mode and reduced motion without stray rAF", async () => {
    const fixture = manualStage();
    const { stage, fxLayer, card, snapshot } = fixture;
    const raf = vi.spyOn(window, "requestAnimationFrame");
    await playBoardCue(
      manualCtx(fixture, true),
      { kind: "collapseCrumble", cardIds: ["bmem:0"] },
      snapshot,
    );
    expect(card.hasAttribute("data-being-destroyed")).toBe(false);
    expect(card.classList.contains("card--dissolving")).toBe(false);
    expect(raf).not.toHaveBeenCalled();
    resetCueVfx();

    mockReducedMotion();
    expect(playCardDreamDissolve({ stage, fxLayer, fast: false }, card)).toBeNull();
    expect(triggerImpactFx({ stage, fxLayer, fast: false }, 3, [card], { vignette: true })).toBe(
      false,
    );
    const pending = playBoardCue(
      manualCtx(fixture),
      { kind: "collapseCrumble", cardIds: ["bmem:0"] },
      snapshot,
    );
    expect(card.hasAttribute("data-being-destroyed")).toBe(false);
    expect(raf).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(900);
    await pending;
    expect(card.hasAttribute("data-being-destroyed")).toBe(false);
  });
});
