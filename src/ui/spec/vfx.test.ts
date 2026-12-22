// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHarness } from "../../test/helpers";
import {
  abilityActorId,
  enemyCardId,
  FEAR_CARD_ID,
  locationCardId,
  powerCardId,
  type DreamCue,
} from "../../game/types";
import type { DreamAudio } from "../audio";
import { Board } from "../board";
import { resetCueVfx } from "../effects";
import { mountSpecLayers, type MountedSpecLayers } from "./registry";

const css = readFileSync(
  path.resolve(process.cwd(), "src/styles/spec-vfx.css"),
  "utf8",
);

function mountDom(withRoot = true): void {
  document.body.innerHTML =
    (withRoot ? '<div id="app-root">' : "") +
    '<main id="app"></main><div id="wrap"><div id="stage"></div>' +
    '<button id="bEnd"></button><button id="bJour"></button></div>' +
    (withRoot ? "</div>" : "") +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

type Harness = ReturnType<typeof createHarness>;

function mountBoardLayers(harness: Harness): { board: Board; layers: MountedSpecLayers } {
  const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
  board.resetView();
  const layers = mountSpecLayers({
    board,
    audio: {} as unknown as DreamAudio,
    getSnapshot: () => harness.dream.snapshot,
    getFast: () => true,
    root: document.getElementById("wrap")!,
  });
  return { board, layers };
}

const TEMP_NODE_SELECTOR = [
  ".ghost-card-back",
  ".ghost-clone",
  ".bff-echo-pill",
  ".tax-ripple",
  ".tax-rest-badge",
  ".hearth-ring",
  ".sunbeam-shaft",
  ".tone-wash",
  ".devil-veins-overlay",
  ".tether-svg",
  ".fx-impact-vignette",
].join(", ");

const TRANSIENT_CLASSES = [
  "fx-hearth-source",
  "fx-hearth-loc",
  "fx-sunbeam-source",
  "fx-memory-fade-source",
  "fx-tone-wash",
  "fx-work-drain",
  "fx-bff-source",
  "fx-bff-target",
  "fx-hell-flip",
  "fx-bully-yank",
  "fx-tone-flip",
  "fx-hitstop",
];

describe("spec-vfx.css recipes", () => {
  it("declares every Phase 1.2 recipe, exact durations/easings, and a reduced-motion guard for tremor", () => {
    for (const token of [
      ".ghost-card-back",
      ".ghost-card-back--dentist",
      ".ghost-card-back--mom",
      ".ghost-card-back--promoted",
      ".ghost-card-back--buried",
      ".ghost-clone",
      ".cue-devil-veins",
      ".visions-fear-imminent",
      ".bully-tether",
      ".bff-tether",
      ".bff-echo-pill",
      ".hearth-ring",
      ".sunbeam-shaft",
      ".tone-wash",
      ".tone-wash-bg",
      ".fx-tone-flip",
      ".tax-ripple",
      ".tax-rest-badge",
      ".hell-vignette-host",
      "--hell-vignette",
      "--hell-deal-ms",
    ]) {
      expect(css, `expected spec-vfx.css to contain ${token}`).toContain(token);
    }

    expect(css).toContain("stroke-dasharray: 6 4;");
    expect(css).toContain("stroke-dasharray: 8 5;");
    expect(css).toContain("cubic-bezier(0.2, 1.35, 0.4, 1)");
    expect(css).toMatch(/rgba\(251, 191, 36, 0\.35\)/);
    expect(css).toMatch(/sepia\(0\.85\) contrast\(0\.8\) blur\(5px\)/);
    expect(css).toMatch(/linear-gradient\(\s*125deg/);
    expect(css).toContain("translateY(18px) scale(0.94)");
    // The ember glow is painted once; only its opacity follows the variable.
    const vignette = css.match(/#app-root\.hell-vignette-host::before,[^{]*\{([^}]*)\}/)?.[1] ?? "";
    expect(vignette).toContain("box-shadow: inset 0 0 72px rgb(220, 38, 38);");
    expect(vignette).toContain("opacity: var(--hell-vignette, 0);");
    expect(vignette).toContain("transition: opacity 650ms ease-out;");
    expect(css).toContain("animation: visions-fear-throb 2.4s ease-in-out infinite;");
    expect(css).toContain("rgba(190, 24, 45, 0.65)");

    // Game-feel: local hit-stop, variable-driven impact shake tiers, tier-3
    // vignette and the dream-dissolve ghost/fallback recipes.
    for (const token of [
      ".fx-hitstop",
      "#stage.fx-impact",
      "#stage.fx-impact.fx-shake-3",
      "--fx-impact-x",
      "--fx-impact-y",
      "--fx-impact-rot",
      "--fx-impact-duration",
      "--fx-impact-delay",
      "@keyframes fx-impact-shake",
      "translate3d(",
      ".fx-impact-vignette",
      "@keyframes fx-impact-vignette-kf",
      ".ghost-clone--dissolve",
      ".ghost-clone--dissolve-fallback",
      "@keyframes dream-dissolve-fallback-kf",
      "data-being-destroyed",
    ]) {
      expect(css, `expected spec-vfx.css to contain ${token}`).toContain(token);
    }
    expect(css).toContain("animation-play-state: paused !important;");
    expect(css).toContain("animation-play-state: running !important;");
    expect(css).toContain(
      "animation: fx-impact-shake var(--fx-impact-duration, 300ms) ease-out var(--fx-impact-delay, 0ms) both;",
    );
    expect(css).toContain("animation: fx-impact-vignette-kf 120ms ease-out var(--fx-impact-delay, 60ms) both;");
    expect(css).toContain("animation: dream-dissolve-fallback-kf 800ms cubic-bezier(0.25, 0.46, 0.45, 0.94) both;");

    // Heavy tremor lives behind the no-preference media guard.
    const guardIndex = css.indexOf("@media (prefers-reduced-motion: no-preference)");
    expect(guardIndex).toBeGreaterThan(0);
    const reducedGuard = css.slice(guardIndex);
    expect(reducedGuard).toContain("cue-devil-tremor");
    expect(reducedGuard).toContain("1.5px");
    expect(css.slice(0, guardIndex)).not.toContain("animation: cue-devil-tremor");

    // Starry Night token hygiene: no pure black in the new layer.
    expect(css).not.toMatch(/#000(?:000)?\b/i);
    expect(css).not.toMatch(/rgba?\(\s*0\s*,\s*0\s*,\s*0/);
  });
});

describe("fear-imminent spec layer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mountDom();
  });

  afterEach(() => {
    resetCueVfx();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("is auto-discovered and mirrors snapshot.visionKnowledge.topThreat onto #zVis", () => {
    const harness = createHarness();
    const { board, layers } = mountBoardLayers(harness);
    try {
      expect(layers.layers.some((layer) => layer.name === "fear-imminent")).toBe(true);

      board.sync(harness.dream.snapshot);
      let pile = document.getElementById("zVis")!;
      expect(pile.classList.contains("visions-fear-imminent")).toBe(false);

      // Devil-style move: the fear is known and on top → persistent crimson throb.
      harness.dream.zones.moveVisionToTop(FEAR_CARD_ID);
      expect(harness.dream.snapshot.visionKnowledge.topThreat).toBe(FEAR_CARD_ID);
      board.sync(harness.dream.snapshot);
      expect(pile.classList.contains("visions-fear-imminent")).toBe(true);

      // Mom-style move / any real shuffle: topThreat clears → class clears.
      harness.dream.zones.moveVisionToBottom(FEAR_CARD_ID);
      expect(harness.dream.snapshot.visionKnowledge.topThreat).toBeNull();
      board.sync(harness.dream.snapshot);
      expect(pile.classList.contains("visions-fear-imminent")).toBe(false);

      // A non-fear card on top is known but is not a threat.
      const topNonFear = harness.dream.snapshot.zones.visions.find((id) => id !== FEAR_CARD_ID)!;
      harness.dream.zones.moveVisionToTop(topNonFear);
      board.sync(harness.dream.snapshot);
      expect(pile.classList.contains("visions-fear-imminent")).toBe(false);

      // Reset rebuilds #stage, and the next sync re-derives the class for the new DOM.
      harness.dream.zones.moveVisionToTop(FEAR_CARD_ID);
      board.sync(harness.dream.snapshot);
      expect(document.getElementById("zVis")!.classList.contains("visions-fear-imminent")).toBe(true);
      board.resetView();
      expect(document.getElementById("zVis")).toBeNull();
      board.sync(harness.dream.snapshot);
      pile = document.getElementById("zVis")!;
      expect(pile.classList.contains("visions-fear-imminent")).toBe(true);
    } finally {
      layers.destroy();
    }
    expect(document.getElementById("zVis")!.classList.contains("visions-fear-imminent")).toBe(false);
  });

  it("toggles from the cue-time snapshot before any sync (devil raises, mom clears)", async () => {
    const harness = createHarness();
    const { board, layers } = mountBoardLayers(harness);
    try {
      board.sync(harness.dream.snapshot);
      const pile = document.getElementById("zVis")!;
      expect(pile.classList.contains("visions-fear-imminent")).toBe(false);

      harness.dream.zones.moveVisionToTop(FEAR_CARD_ID);
      const raised = harness.dream.snapshot;
      expect(raised.visionKnowledge.topThreat).toBe(FEAR_CARD_ID);
      // No board.sync here: the layer's onCue hook must apply the cue-time snapshot.
      await board.playCue(
        {
          kind: "devilSummonTop",
          sourceId: enemyCardId("devil"),
          targetIds: [FEAR_CARD_ID],
          zoneTo: "visions",
        },
        raised,
        true,
      );
      expect(pile.classList.contains("visions-fear-imminent")).toBe(true);
      vi.advanceTimersByTime(1000);

      harness.dream.zones.moveVisionToBottom(FEAR_CARD_ID);
      const cleared = harness.dream.snapshot;
      expect(cleared.visionKnowledge.topThreat).toBeNull();
      await board.playCue(
        {
          kind: "momTuckBottom",
          sourceId: powerCardId("mom"),
          targetIds: [FEAR_CARD_ID],
          zoneFrom: "visions",
          zoneTo: "visions",
        },
        cleared,
        true,
      );
      expect(pile.classList.contains("visions-fear-imminent")).toBe(false);
    } finally {
      layers.destroy();
    }
  });
});

describe("hell ember vignette via Board.playCue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mountDom();
  });

  afterEach(() => {
    resetCueVfx();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("escalates on #app-root, caps at 0.75, and decays 650ms after the last flip", async () => {
    const harness = createHarness();
    const { board, layers } = mountBoardLayers(harness);
    try {
      const enemyId = enemyCardId("boss");
      harness.dream.zones.addToScene(enemyId);
      board.sync(harness.dream.snapshot);
      const root = document.getElementById("app-root")!;
      const snapshot = harness.dream.snapshot;

      await board.playCue(
        { kind: "hellEscalationFlip", targetIds: [enemyId], meta: { step: 4 } },
        snapshot,
        true,
      );
      expect(root.classList.contains("hell-vignette-host")).toBe(true);
      expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.48");

      vi.advanceTimersByTime(400);
      await board.playCue(
        { kind: "hellEscalationFlip", targetIds: [enemyId], meta: { step: 7 } },
        snapshot,
        true,
      );
      expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.75");

      vi.advanceTimersByTime(640);
      expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.75");
      vi.advanceTimersByTime(10);
      expect(root.style.getPropertyValue("--hell-vignette")).toBe("0");
      expect(root.classList.contains("hell-vignette-host")).toBe(true);
      vi.advanceTimersByTime(700);
      expect(root.classList.contains("hell-vignette-host")).toBe(false);
    } finally {
      layers.destroy();
    }
  });

  it("starts the 650ms ember decay only after the flip's deal animation completes", async () => {
    const harness = createHarness();
    const { board, layers } = mountBoardLayers(harness);
    try {
      const enemyId = enemyCardId("boss");
      harness.dream.zones.addToScene(enemyId);
      board.sync(harness.dream.snapshot);
      const root = document.getElementById("app-root")!;
      const snapshot = harness.dream.snapshot;

      // Step 4 deals for max(120, 340 - 4*35) = 200ms in normal motion.
      const pending = board.playCue(
        { kind: "hellEscalationFlip", targetIds: [enemyId], meta: { step: 4 } },
        snapshot,
        false,
      );
      expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.48");
      await vi.advanceTimersByTimeAsync(200);
      await pending;
      expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.48");

      // The old implementation armed decay at cue start, so time 650 would already be dark.
      await vi.advanceTimersByTimeAsync(449); // cue time 649
      expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.48");
      await vi.advanceTimersByTimeAsync(1); // cue time 650: still inside the post-deal hold
      expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.48");
      await vi.advanceTimersByTimeAsync(199); // cue time 849
      expect(root.style.getPropertyValue("--hell-vignette")).toBe("0.48");
      await vi.advanceTimersByTimeAsync(1); // 650ms after the 200ms deal: cue time 850
      expect(root.style.getPropertyValue("--hell-vignette")).toBe("0");
      expect(root.classList.contains("hell-vignette-host")).toBe(true);
      await vi.advanceTimersByTimeAsync(700);
      expect(root.classList.contains("hell-vignette-host")).toBe(false);
    } finally {
      layers.destroy();
    }
  });
});

describe("resolver cue VFX cleanup", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mountDom();
  });

  afterEach(() => {
    resetCueVfx();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("plays all 12 resolver cues without adding .card nodes and removes every temporary node", async () => {
    const harness = createHarness();
    for (const id of [
      "bmem:0",
      "dmem:0",
      "dmem:1",
      powerCardId("bff"),
      enemyCardId("bully"),
      enemyCardId("boss"),
    ]) {
      harness.dream.zones.addToScene(id);
    }
    const { board, layers } = mountBoardLayers(harness);
    try {
      board.sync(harness.dream.snapshot);
      const snapshot = harness.dream.snapshot;
      const fxLayer = document.getElementById("fx-layer")!;
      const stage = document.getElementById("stage")!;
      const initialCards = stage.querySelectorAll(".card").length;
      expect(initialCards).toBeGreaterThan(0);
      const fightEl = stage.querySelector<HTMLElement>('[data-card-id="ability:fight"]')!;
      expect(fightEl.dataset.actor).toBe("ability");
      expect(fightEl.dataset.actorId).toBe("ability:fight");
      expect(fightEl.dataset.actorKey).toBe("fight");

      const cues: DreamCue[] = [
        {
          kind: "dentistPullFront",
          targetIds: snapshot.zones.visions.slice(-3),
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
          targetIds: [enemyCardId("boss")],
          zoneFrom: "visions",
          zoneTo: "scene",
        },
        {
          kind: "hearthSweep",
          sourceId: locationCardId("home"),
          targetIds: ["dmem:0", "dmem:1"],
          zoneFrom: "scene",
          zoneTo: "visions",
        },
        { kind: "sunbeamDissolve", sourceId: locationCardId("happy"), targetIds: ["dmem:0"] },
        { kind: "memoryFade", sourceId: locationCardId("nursing"), targetIds: ["bmem:0"] },
        { kind: "toneShift", sourceId: locationCardId("dorm"), meta: { tone: "b" } },
        {
          kind: "workDrain",
          sourceId: locationCardId("work"),
          targetIds: [abilityActorId("fight")],
        },
        {
          kind: "bffEchoTether",
          sourceId: powerCardId("bff"),
          targetIds: [abilityActorId("fight")],
          meta: { upgraded: true },
        },
        { kind: "hellEscalationFlip", targetIds: [enemyCardId("boss")], meta: { step: 2 } },
      ];

      for (const cue of cues) {
        await board.playCue(cue, snapshot, true);
      }

      // No overlay masquerades as a real board card (e2e asserts exactly 58 .card nodes).
      expect(stage.querySelectorAll(".card").length).toBe(initialCards);
      expect(fxLayer.querySelectorAll(".card").length).toBe(0);

      // Every recipe is on screen at this point (fake timers have not fired).
      expect(fxLayer.querySelector(".ghost-card-back")).not.toBeNull();
      expect(fxLayer.querySelector(".ghost-clone")).not.toBeNull();
      expect(fxLayer.querySelector(".devil-veins-overlay")).not.toBeNull();
      expect(document.getElementById("zVis")!.classList.contains("cue-devil-veins")).toBe(true);
      expect(fxLayer.querySelector(".bully-tether")).not.toBeNull();
      expect(fxLayer.querySelector(".bff-tether")).not.toBeNull();
      expect(fxLayer.querySelector(".bff-echo-pill")?.textContent).toBe("UPGRADED ECHO");
      expect(fxLayer.querySelector(".tax-ripple")).not.toBeNull();
      expect(fxLayer.querySelector(".tax-rest-badge")).not.toBeNull();
      expect(fxLayer.querySelector(".hearth-ring")).not.toBeNull();
      expect(fxLayer.querySelector(".sunbeam-shaft")).not.toBeNull();
      expect(fxLayer.querySelector(".tone-wash")).not.toBeNull();
      expect(fxLayer.querySelector(".memory-fade-clone")).not.toBeNull();
      expect(document.getElementById("app-root")!.classList.contains("hell-vignette-host")).toBe(true);

      vi.advanceTimersByTime(3000);

      // Nothing temporary survives; every transient class is gone.
      expect(fxLayer.querySelectorAll(TEMP_NODE_SELECTOR)).toHaveLength(0);
      expect(fxLayer.querySelectorAll("svg").length).toBe(0);
      expect(stage.querySelectorAll(TEMP_NODE_SELECTOR)).toHaveLength(0);
      for (const cls of TRANSIENT_CLASSES) {
        expect(stage.querySelectorAll(`.${cls}`).length, `leftover .${cls}`).toBe(0);
      }
      expect(document.getElementById("zVis")!.classList.contains("cue-devil-veins")).toBe(false);
      expect(document.getElementById("zLoc")!.classList.contains("cue-mate-split")).toBe(false);
      expect(document.getElementById("stage-bg")!.className).not.toContain("tone-wash-bg");
      expect(document.getElementById("app-root")!.classList.contains("hell-vignette-host")).toBe(false);
      expect(document.getElementById("app-root")!.style.getPropertyValue("--hell-vignette")).toBe("0");
      expect(stage.querySelectorAll(".card").length).toBe(initialCards);
    } finally {
      layers.destroy();
    }
  });

  it("drops the FLIP origin box after the next sync and falls back to #zVis when none was captured", async () => {
    const harness = createHarness();
    const { board, layers } = mountBoardLayers(harness);
    const enemyId = enemyCardId("boss");
    try {
      board.sync(harness.dream.snapshot);
      const enemyEl = board.elementFor(enemyId)!;
      const before = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(enemyEl.style.transform)!;
      const preX = Number(before[1]);
      const preY = Number(before[2]);
      expect(preX).toBeGreaterThan(0);

      harness.dream.zones.addToScene(enemyId);
      board.sync(harness.dream.snapshot);
      const snapshot = harness.dream.snapshot;
      const animate = vi.spyOn(enemyEl, "animate");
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
      const call = animate.mock.calls.find(
        ([, options]) => (options as KeyframeAnimationOptions | undefined)?.duration === 380,
      );
      expect(call).toBeDefined();
      expect(String((call![0] as Keyframe[])[0]!.transform)).toBe(
        `translate(${Math.round(preX)}px, ${Math.round(preY)}px) rotate(-8deg) scale(0.86)`,
      );
      expect(String((call![0] as Keyframe[])[1]!.transform)).toBe(enemyEl.style.transform);

      vi.advanceTimersByTime(3000);
      expect(enemyEl.classList.contains("fx-bully-yank")).toBe(false);
    } finally {
      layers.destroy();
      board.stopAmbient();
    }
  });

  it("cleans up hit-stop, stage impact, the 120ms vignette and dissolve ghosts in normal motion", async () => {
    const harness = createHarness();
    harness.dream.zones.addToScene("bmem:0");
    const { board, layers } = mountBoardLayers(harness);
    try {
      board.sync(harness.dream.snapshot);
      const snapshot = harness.dream.snapshot;
      const stage = document.getElementById("stage")!;
      const fxLayer = document.getElementById("fx-layer")!;
      const card = board.elementFor("bmem:0")!;
      expect(card).toBeDefined();
      const initialCards = stage.querySelectorAll(".card").length;

      const pending = board.playCue(
        { kind: "collapseCrumble", cardIds: ["bmem:0"] },
        snapshot,
        false,
      );
      // Synchronous impact: hit-stop on the struck card, tier-2 shake vars and
      // the real card warping through the shared SVG displacement filter.
      expect(stage.classList.contains("fx-impact")).toBe(true);
      expect(stage.classList.contains("fx-impact--2")).toBe(true);
      expect(stage.dataset.impactTier).toBe("2");
      expect(stage.style.getPropertyValue("--fx-impact-duration")).toBe("300ms");
      expect(card.classList.contains("fx-hitstop")).toBe(true);
      expect(card.getAttribute("data-being-destroyed")).toBe("true");
      expect(card.style.filter).toContain("url(#dream-dissolve)");
      expect(document.querySelector("#dream-dissolve feTurbulence")).not.toBeNull();
      const displacement = document.querySelector("#dream-dissolve feDisplacementMap");
      expect(displacement?.getAttribute("xChannelSelector")).toBe("R");
      expect(displacement?.getAttribute("yChannelSelector")).toBe("G");

      await vi.advanceTimersByTimeAsync(1000);
      await pending;
      expect(stage.classList.contains("fx-impact")).toBe(false);
      expect(stage.dataset.impactTier).toBeUndefined();
      expect(card.classList.contains("fx-hitstop")).toBe(false);
      expect(card.hasAttribute("data-being-destroyed")).toBe(false);
      expect(card.style.filter).toBe("");
      expect(Number(displacement?.getAttribute("scale"))).toBe(0);
      expect(fxLayer.querySelectorAll("svg")).toHaveLength(0);
      expect(fxLayer.querySelectorAll(TEMP_NODE_SELECTOR)).toHaveLength(0);
      expect(stage.querySelectorAll(".fx-hitstop")).toHaveLength(0);
      expect(stage.querySelectorAll(".card").length).toBe(initialCards);

      // Tier-3 fearEnter carries the extra 120ms crimson edge vignette.
      harness.dream.zones.addToScene(FEAR_CARD_ID);
      board.sync(harness.dream.snapshot);
      const fearSnapshot = harness.dream.snapshot;
      const pendingFear = board.playCue(
        { kind: "fearEnter", cardId: FEAR_CARD_ID, appearances: 2 },
        fearSnapshot,
        false,
      );
      expect(stage.classList.contains("fx-impact--3")).toBe(true);
      expect(stage.style.getPropertyValue("--fx-impact-rot")).toBe("1deg");
      const vignette = fxLayer.querySelector<HTMLElement>(".fx-impact-vignette");
      expect(vignette).not.toBeNull();
      expect(fxLayer.querySelector(".fx-fear-vignette.fx-vig-2")).not.toBeNull();
      // 95ms hit-stop lead-in + 120ms vignette + 40ms cleanup pad.
      await vi.advanceTimersByTimeAsync(300);
      expect(fxLayer.querySelector(".fx-impact-vignette")).toBeNull();
      await vi.advanceTimersByTimeAsync(620);
      await pendingFear;
      expect(stage.classList.contains("fx-impact")).toBe(false);
      expect(stage.classList.contains("fx-impact--3")).toBe(false);
      expect(fxLayer.querySelectorAll(TEMP_NODE_SELECTOR)).toHaveLength(0);
    } finally {
      layers.destroy();
      board.stopAmbient();
    }
  });
});
