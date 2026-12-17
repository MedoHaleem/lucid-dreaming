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
import { playBoardCue, resetCueVfx, triggerAbilitySheen } from "./effects";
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
