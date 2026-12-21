// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ExpansionRuntime,
  buildExpansionPool,
  type LucidityDepth,
  type MemoryCount,
  type PoolMode,
} from "../game/expansion";
import { createRandom } from "../game/random";
import {
  freshAlterations,
  type CardView,
  type DreamSnapshot,
  type ExpansionSnapshot,
} from "../game/types";
import { cardArtUrl, cardBackUrl, isExpansionCard } from "./card-art";
import type { WizardStepId } from "./expansion-config";
import { cardBackElement, cardBackMarkup, faceFor, staticFaceElement } from "./card-face";
import {
  EXPANSION_TRACK_KEYS,
  WAVE2_TRACK_KEYS,
  expansionTrackUrl,
  expansionWakingTrackKey,
  hasExpansionMusic,
  hasWave2Music,
  sceneHasTerrorOrBoss,
  selectExpansionTrack,
  wave2TrackUrl,
} from "./expansion-audio";
import { LucidityDial } from "./lucidity-dial";
import { SetupScreen } from "./setup";
import { Board } from "./board";
import { DreamAudio } from "./audio";
import { showPile } from "./dialogs";
import { setStudioManifestForTest, type StudioManifest } from "./studio-assets";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function baseSnapshot(overrides: Partial<DreamSnapshot> = {}): DreamSnapshot {
  return {
    cards: {},
    zones: {
      visions: [],
      scene: [],
      memory: [],
      banished: [],
      lockedRoom: [],
      locations: [],
      allies: [],
      activeLocation: null,
      held: null,
      finalScene: false,
    },
    visionKnowledge: { known: {}, topThreat: null },
    actors: [],
    actions: { max: 3, left: 3, used: 0, uses: 0, bonus: 0, roundBonus: 0 },
    slots: 1,
    round: 1,
    phase: "player",
    lockedRoomOpened: false,
    log: [],
    journal: [],
    marks: [],
    sceneLogStart: 0,
    fear: {
      appearances: 0,
      momUsed: false,
      pendingUpgrades: 0,
      upgradesEarned: 0,
      maxUpgrades: null,
      maxAppearances: 4,
    },
    score: { bright: 0, dark: 0, title: "Still Asleep", contests: [], bonusLines: [] },
    outcome: null,
    ...overrides,
  };
}

function makeCard(partial: Partial<CardView> & Pick<CardView, "id" | "kind" | "name">): CardView {
  return {
    contentId: partial.id.split(":")[1] ?? partial.id,
    v: 5,
    origV: 5,
    text: "Rule text.",
    seen: true,
    altered: freshAlterations(),
    ...partial,
  };
}

function setupScreenWithExpansion(seed = 42) {
  document.body.innerHTML = '<main id="app"></main>';
  const root = document.getElementById("app") as HTMLElement;
  const onStartExpansion = vi.fn();
  const screen = new SetupScreen(
    root,
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    onStartExpansion,
    createRandom(seed),
  );
  screen.showIntro();
  return { root, screen, onStartExpansion };
}

function openExpansionWizardFromTitle(root: HTMLElement): void {
  root.querySelector<HTMLButtonElement>('[data-action="sun-secret"]')?.click();
  root.querySelector<HTMLButtonElement>('[data-action="expansion"]')?.click();
}

function wizardStep(root: HTMLElement): string {
  return root.querySelector<HTMLElement>(".exp-wizard")?.dataset.wizardStep ?? "";
}

function advanceWizardTo(root: HTMLElement, target: WizardStepId): void {
  let next = root.querySelector<HTMLButtonElement>('[data-action="exp-next"]');
  while (wizardStep(root) !== target && next) {
    next.click();
    next = root.querySelector<HTMLButtonElement>('[data-action="exp-next"]');
  }
  if (wizardStep(root) !== target) throw new Error(`Could not reach wizard step ${target}`);
}

describe("Shadows of the Subconscious — SetupScreen wizard", () => {
  it("keeps base buttons intact, reveals the expansion entry from the sun, and opens a full-screen wizard", () => {
    document.body.innerHTML = '<main id="app"></main>';
    const root = document.getElementById("app") as HTMLElement;
    const screen = new SetupScreen(root, vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn());
    screen.showIntro();

    expect(root.querySelector('[data-action="begin"]')?.textContent).toContain("New Dreamer");
    expect(root.querySelector('[data-action="same-dreamer"]')?.textContent).toContain("Same Dreamer");
    expect(root.querySelector('[data-action="tutorial"]')?.textContent).toContain("Guided Tutorial");
    const expRow = root.querySelector<HTMLElement>(".setup-actions--expansion");
    const sunButton = root.querySelector<HTMLButtonElement>('[data-action="sun-secret"]');
    expect(expRow?.hidden).toBe(true);
    expect(root.querySelector('[data-action="expansion"]')?.textContent).toContain(
      "Shadows of the Subconscious",
    );

    sunButton?.click();
    expect(expRow?.hidden).toBe(false);
    expect(sunButton?.getAttribute("aria-expanded")).toBe("true");
    expect(root.querySelector(".exp-wizard")).toBeNull();

    root.querySelector<HTMLButtonElement>('[data-action="expansion"]')?.click();
    expect(root.querySelector(".setup-intro")).toBeNull();
    const wizard = root.querySelector<HTMLElement>(".exp-wizard");
    expect(wizard).not.toBeNull();
    expect(wizard?.dataset.wizardStep).toBe("edition");
    expect(root.querySelectorAll(".exp-wizard__rail-step")).toHaveLength(5);
    expect(root.querySelector<HTMLImageElement>(".exp-wizard__art-img")?.src).toBeTruthy();

    root.querySelector<HTMLButtonElement>('[data-action="exp-close"]')?.click();
    expect(root.querySelector(".exp-wizard")).toBeNull();
    expect(root.querySelector(".setup-intro")).not.toBeNull();
    // Returning to the title keeps the sun-revealed expansion entry visible and focused.
    expect(root.querySelector<HTMLElement>(".setup-actions--expansion")?.hidden).toBe(false);
    expect(root.querySelector('[data-action="sun-secret"]')?.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement?.getAttribute("data-action")).toBe("expansion");

    // Back on Step 1 returns to the title the same way.
    root.querySelector<HTMLButtonElement>('[data-action="expansion"]')?.click();
    expect(wizardStep(root)).toBe("edition");
    expect(root.querySelector('[data-action="exp-back"]')?.textContent).toBe("Back to title");
    root.querySelector<HTMLButtonElement>('[data-action="exp-back"]')?.click();
    expect(root.querySelector(".exp-wizard")).toBeNull();
    expect(root.querySelector<HTMLElement>(".setup-actions--expansion")?.hidden).toBe(false);

    // The sun still hides the entry again.
    root.querySelector<HTMLButtonElement>('[data-action="sun-secret"]')?.click();
    expect(root.querySelector<HTMLElement>(".setup-actions--expansion")?.hidden).toBe(true);
    expect(root.querySelector('[data-action="sun-secret"]')?.getAttribute("aria-expanded")).toBe("false");
  });

  it("walks the five steps with a visited-only rail, focused headings, and selections that never auto-advance", () => {
    const { root } = setupScreenWithExpansion();
    openExpansionWizardFromTitle(root);

    expect(wizardStep(root)).toBe("edition");
    expect(document.activeElement?.id).toBe("exp-wizard-heading");
    expect(root.querySelector("#exp-wizard-heading")?.textContent).toBe("Edition");
    const rail = () =>
      Array.from(root.querySelectorAll<HTMLButtonElement>(".exp-wizard__rail-step"));
    expect(rail().map((button) => button.dataset.step)).toEqual([
      "edition",
      "pool",
      "depth",
      "boss",
      "summary",
    ]);
    expect(rail()[0]?.getAttribute("aria-current")).toBe("step");
    expect(rail().slice(1).every((button) => button.disabled)).toBe(true);

    // Selecting an option only selects it and keeps focus on the choice.
    root.querySelector<HTMLButtonElement>('[data-edition="wave2"]')?.click();
    expect(wizardStep(root)).toBe("edition");
    expect(root.querySelector('[data-edition="wave2"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement?.getAttribute("data-edition")).toBe("wave2");
    expect(root.querySelector("#exp-wizard-heading")?.textContent).toBe("Edition");

    root.querySelector<HTMLButtonElement>('[data-action="exp-next"]')?.click();
    expect(wizardStep(root)).toBe("pool");
    expect(document.activeElement?.id).toBe("exp-wizard-heading");
    expect(root.querySelector("#exp-wizard-heading")?.textContent).toBe("Pool Mode");
    expect(rail()[1]?.getAttribute("aria-current")).toBe("step");
    expect(rail().slice(0, 2).every((button) => !button.disabled)).toBe(true);
    expect(rail().slice(2).every((button) => button.disabled)).toBe(true);

    // Visited rail steps jump back; unvisited ones stay disabled.
    rail()[0]?.click();
    expect(wizardStep(root)).toBe("edition");
    expect(root.querySelector('[data-edition="wave2"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(rail()[1]?.disabled).toBe(false);

    root.querySelector<HTMLButtonElement>('[data-action="exp-next"]')?.click();
    expect(root.querySelector('[data-action="exp-back"]')?.textContent).toBe("Back");
    root.querySelector<HTMLButtonElement>('[data-action="exp-back"]')?.click();
    expect(wizardStep(root)).toBe("edition");
    root.querySelector<HTMLButtonElement>('[data-action="exp-next"]')?.click();

    advanceWizardTo(root, "summary");
    expect(root.querySelector('[data-action="exp-next"]')).toBeNull();
    expect(root.querySelector('[data-action="begin-expansion"]')?.textContent).toBe(
      "Begin Expansion Dream",
    );
    expect(root.querySelectorAll("[data-review-step]")).toHaveLength(4);
    expect(rail().every((button) => !button.disabled)).toBe(true);
    expect(rail()[4]?.getAttribute("aria-current")).toBe("step");
  });

  it.each(["full", "wave2"] as const)("quotes the pools the engine deals for the %s edition", (edition) => {
    const facts = (poolMode: PoolMode, memoryCount: MemoryCount, depth: LucidityDepth) => {
      const config = { poolMode, depth, bossId: "random", edition, memoryCount } as const;
      const pool = buildExpansionPool(config, createRandom(3));
      const memories = pool.brightIndices.length + pool.darkIndices.length;
      return {
        pool,
        visions: pool.allyIds.length + pool.enemyIds.length + memories + pool.terrorIds.length,
        lockedRoom: new ExpansionRuntime(config, pool.bossId, pool.brightIndices, pool.darkIndices)
          .lockedRoomSize,
      };
    };
    const { root } = setupScreenWithExpansion();
    openExpansionWizardFromTitle(root);
    root.querySelector<HTMLButtonElement>(`[data-edition="${edition}"]`)?.click();
    advanceWizardTo(root, "pool");
    const detail = (): string => root.querySelector(".exp-detail")?.textContent ?? "";

    const draft = facts("dream-weave", 10, 5);
    expect(detail()).toContain(
      `${facts("dream-weave", 10, 0).lockedRoom}–${draft.lockedRoom} locked-room cards`,
    );
    expect(detail()).toContain(`${draft.pool.locationIds.length} places`);
    expect(detail()).toContain(`/${draft.pool.terrorIds.length}*`);

    root.querySelector<HTMLButtonElement>('[data-pool-mode="deep-rem"]')?.click();
    const counts: MemoryCount[] = edition === "wave2" ? [10, 15] : [10, 15, 20];
    const deep = facts("deep-rem", counts.at(-1)!, 5);
    expect(detail()).toContain(
      `All ${deep.pool.allyIds.length} allies, ${deep.pool.enemyIds.length} enemies, ${deep.pool.locationIds.length} places`,
    );
    expect(detail()).toContain(
      `${facts("deep-rem", 10, 0).lockedRoom}–${deep.lockedRoom} locked-room cards`,
    );
    expect(detail()).toContain(`/${deep.pool.terrorIds.length}* · Fear`);
    for (const count of counts) {
      root.querySelector<HTMLButtonElement>(`[data-memory-count="${count}"]`)?.click();
      const [low, high] = [facts("deep-rem", count, 0), facts("deep-rem", count, 5)];
      expect(detail()).toContain(`${low.visions}–${high.visions} visions`);
    }

    advanceWizardTo(root, "depth");
    root.querySelector<HTMLButtonElement>('[data-depth="5"]')?.click();
    expect(root.querySelector('[data-depth="5"] .exp-depth-rung__meta')?.textContent).toContain(
      `Mode B ${deep.pool.terrorIds.length}*`,
    );
    expect(root.querySelector(".exp-detail")?.textContent).toContain(
      `${deep.pool.terrorIds.length}* (Mode B)`,
    );
  });

  it("reviews Dream-Weave with its own vision count, not Deep REM's", () => {
    const { root } = setupScreenWithExpansion();
    openExpansionWizardFromTitle(root);
    advanceWizardTo(root, "summary");
    expect(root.textContent).toContain("36–40 visions · Fear crumbles on the 4th");
    expect(root.textContent).not.toContain("52–60");
  });

  it("renders choice artwork and keeps full rule details in the selected-option panel", () => {
    const { root } = setupScreenWithExpansion();
    openExpansionWizardFromTitle(root);

    // Edition: generated illustrations + selected edition detail.
    expect(root.querySelectorAll(".exp-choice-grid--edition .exp-choice__media img")).toHaveLength(2);
    expect(root.querySelector(".exp-detail__text")?.textContent).toContain(
      "Wave 1 expansion soundtrack",
    );
    root.querySelector<HTMLButtonElement>('[data-edition="wave2"]')?.click();
    expect(root.querySelector(".exp-detail__text")?.textContent).toContain(
      "Wave 2 Lyria 4 soundtrack",
    );
    expect(root.querySelector(".exp-detail__text")?.textContent).toContain("15+15");
    expect(root.querySelector(".exp-wizard__brand-title")?.textContent).toBe(
      "Architects of the Liminal",
    );
    root.querySelector<HTMLButtonElement>('[data-edition="full"]')?.click();

    advanceWizardTo(root, "pool");
    expect(root.querySelector('[data-pool-mode="dream-weave"]')?.getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(root.querySelector("[data-memory-count]")).toBeNull();
    expect(root.querySelector(".exp-detail__text")?.textContent).toContain(
      "2 of 4 allies & enemies per bracket (8+8)",
    );
    expect(root.querySelector(".exp-detail__text")?.textContent).toContain(
      "Fear crumbles on the 4th appearance",
    );

    root.querySelector<HTMLButtonElement>('[data-pool-mode="deep-rem"]')?.click();
    expect(root.querySelectorAll("[data-memory-count]")).toHaveLength(3);
    expect(root.querySelector('[data-memory-count="10"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector(".exp-detail__text")?.textContent).toContain(
      "All 16 allies, 16 enemies, 36 places",
    );
    root.querySelector<HTMLButtonElement>('[data-memory-count="15"]')?.click();
    expect(root.querySelector('[data-memory-count="15"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector(".exp-detail")?.textContent).toContain("15-slot multiset");
    expect(document.activeElement?.getAttribute("data-memory-count")).toBe("15");

    advanceWizardTo(root, "depth");
    expect(
      root.querySelector<HTMLImageElement>('.exp-depth-dial img[alt="The Lucidity Dial"]')?.src,
    ).toBeTruthy();
    expect(root.querySelectorAll("[data-depth]")).toHaveLength(6);
    expect(root.querySelector('[data-depth="0"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector('[data-depth="0"] .exp-depth-rung__meta')?.textContent).toContain(
      "Mode A 0",
    );
    expect(root.querySelector(".exp-detail")?.textContent).toContain("Lucid Threshold");

    const scrollBefore = root.querySelector<HTMLElement>(".exp-wizard__scroll");
    if (scrollBefore) scrollBefore.scrollTop = 140;
    root.querySelector<HTMLButtonElement>('[data-depth="4"]')?.click();
    expect(root.querySelector<HTMLElement>(".exp-wizard__scroll")?.scrollTop).toBe(140);
    expect(root.querySelector('[data-depth="4"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector('[data-depth="4"] .exp-depth-rung__meta')?.textContent).toContain(
      "Mode A 4*",
    );
    expect(root.querySelector('[data-depth="4"] .exp-depth-rung__meta')?.textContent).toContain(
      "Mode B 6*",
    );
    expect(root.querySelectorAll(".exp-depth-summary__list li")).toHaveLength(5);
    const cumulative = root.querySelector(".exp-depth-summary__list")?.textContent ?? "";
    expect(cumulative).toContain("Depth IV");
    expect(cumulative).toContain("Heavy Recovery");
    expect(root.querySelector(".exp-detail__title")?.textContent).toContain("Remnant Exhaustion");
    expect(root.querySelector(".exp-detail__text")?.textContent).toContain("Heavy Recovery");

    advanceWizardTo(root, "boss");
    expect(root.querySelector("[data-boss-banner]")).toBeNull();
    expect(root.querySelectorAll("[data-boss-id]")).toHaveLength(9);
    expect(root.querySelectorAll(".exp-choice-grid--boss img").length).toBeGreaterThanOrEqual(9);
    expect(root.querySelector('[data-boss-id="random"]')?.getAttribute("aria-pressed")).toBe("true");
    root.querySelector<HTMLButtonElement>('[data-boss-id="void"]')?.click();
    expect(root.querySelector('[data-boss-id="void"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector(".exp-detail")?.textContent).toContain(
      "Unupgraded Collapse cannot select The Void for banishment",
    );
    expect(document.activeElement?.getAttribute("data-boss-id")).toBe("void");

    advanceWizardTo(root, "summary");
    expect(
      root.querySelector('[data-review-step="depth"] .exp-review__capsule')?.textContent,
    ).toBe("Active rules: 0 → I → II → III → IV");
  });

  it("keeps Wave 2 Standalone parity: caps memory count at 15+15, filters to 4 Wave 2 bosses, and resets Wave 1 boss picks", () => {
    const { root } = setupScreenWithExpansion();
    openExpansionWizardFromTitle(root);

    advanceWizardTo(root, "pool");
    root.querySelector<HTMLButtonElement>('[data-pool-mode="deep-rem"]')?.click();
    root.querySelector<HTMLButtonElement>('[data-memory-count="20"]')?.click();
    expect(root.querySelector('[data-memory-count="20"]')?.getAttribute("aria-pressed")).toBe("true");

    advanceWizardTo(root, "boss");
    root.querySelector<HTMLButtonElement>('[data-boss-id="clock"]')?.click();
    expect(root.querySelector('[data-boss-id="clock"]')?.getAttribute("aria-pressed")).toBe("true");

    root.querySelector<HTMLButtonElement>('[data-step="edition"]')?.click();
    expect(wizardStep(root)).toBe("edition");
    root.querySelector<HTMLButtonElement>('[data-edition="wave2"]')?.click();
    expect(root.querySelector('[data-edition="wave2"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector(".exp-wizard__brand-title")?.textContent).toBe(
      "Architects of the Liminal",
    );

    root.querySelector<HTMLButtonElement>('[data-step="pool"]')?.click();
    expect(wizardStep(root)).toBe("pool");
    expect(root.querySelector('[data-memory-count="20"]')).toBeNull();
    expect(root.querySelectorAll("[data-memory-count]")).toHaveLength(2);
    expect(root.querySelector('[data-memory-count="15"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector(".exp-subgroup__hint")?.textContent).toContain("15+15");
    const wave2PoolCopy = root.querySelector(".exp-wizard__scroll")?.textContent ?? "";
    expect(wave2PoolCopy).toContain("15+15 memories (Wave 2 Standalone caps at 15+15)");
    expect(wave2PoolCopy).not.toContain("20+20");

    root.querySelector<HTMLButtonElement>('[data-step="boss"]')?.click();
    expect(wizardStep(root)).toBe("boss");
    expect(root.querySelector('[data-boss-id="clock"]')).toBeNull();
    expect(root.querySelector('[data-boss-id="random"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelectorAll("[data-boss-id]")).toHaveLength(5); // random + 4 Wave 2 bosses
    for (const id of ["labyrinth", "mask", "leviathan", "marionette"]) {
      expect(root.querySelector(`[data-boss-id="${id}"]`)).not.toBeNull();
    }
  });

  it("shows the Classic Fear banner at Depth 0–II, review cards on Summary, and jump-back editing", () => {
    const { root } = setupScreenWithExpansion();
    openExpansionWizardFromTitle(root);

    advanceWizardTo(root, "boss");
    const banner = root.querySelector<HTMLElement>("[data-boss-banner]");
    expect(banner?.textContent).toContain("Classic Fear appears at Depth 0–II");
    expect(banner?.textContent).toContain("Depth III+");
    expect(root.querySelector(".exp-detail__text")?.textContent).toContain(
      "Surprise boss at Depth III+ (Classic Fear at 0–II)",
    );
    expect(root.querySelectorAll("[data-boss-id]")).toHaveLength(9);
    root.querySelector<HTMLButtonElement>('[data-boss-id="clock"]')?.click();

    advanceWizardTo(root, "summary");
    const review = (step: string) =>
      root.querySelector<HTMLElement>(`[data-review-step="${step}"]`);
    expect(review("edition")?.textContent).toContain("Full Collection (Waves 1 + 2)");
    expect(review("pool")?.textContent).toContain("Dream-Weave Draft (Mode A)");
    expect(review("pool")?.textContent).toContain("10+10 Sampled");
    expect(review("depth")?.textContent).toContain("Depth 0 · Lucid Threshold");
    expect(review("depth")?.querySelector(".exp-review__capsule")?.textContent).toBe(
      "Active rules: 0",
    );
    expect(review("boss")?.textContent).toContain("The Clock");
    expect(review("boss")?.textContent).toContain("Classic Fear at Depth 0–II");
    expect(review("boss")?.querySelector("img")?.getAttribute("src")).toBeTruthy();
    expect(root.querySelector(".exp-review-next")?.textContent).toContain(
      "Next: rank your bright then dark memories",
    );

    // Review cards jump back; the rail jumps straight back to the visited Summary.
    review("depth")?.click();
    expect(wizardStep(root)).toBe("depth");
    expect(root.querySelector('[data-step="summary"]')?.getAttribute("aria-current")).toBeNull();
    expect(root.querySelector<HTMLButtonElement>('[data-step="summary"]')?.disabled).toBe(false);
    root.querySelector<HTMLButtonElement>('[data-step="summary"]')?.click();
    expect(wizardStep(root)).toBe("summary");

    review("pool")?.click();
    expect(wizardStep(root)).toBe("pool");
    root.querySelector<HTMLButtonElement>('[data-action="exp-next"]')?.click();
    expect(wizardStep(root)).toBe("depth");
  });

  it("updates selections in place so artwork, focus, and scroll survive option clicks", () => {
    const { root } = setupScreenWithExpansion();
    openExpansionWizardFromTitle(root);

    const backdrop = root.querySelector<HTMLImageElement>(".exp-wizard__art-img");
    const editionArt = root.querySelector<HTMLImageElement>('[data-edition="full"] img');
    root.querySelector<HTMLButtonElement>('[data-edition="wave2"]')?.click();
    expect(root.querySelector('[data-edition="wave2"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector(".exp-detail__text")?.textContent).toContain(
      "Wave 2 Lyria 4 soundtrack",
    );
    expect(root.querySelector(".exp-wizard__art-img")).toBe(backdrop);
    expect(root.querySelector('[data-edition="full"] img')).toBe(editionArt);
    expect(document.activeElement?.getAttribute("data-edition")).toBe("wave2");
    root.querySelector<HTMLButtonElement>('[data-edition="full"]')?.click();
    expect(root.querySelector(".exp-wizard__brand-title")?.textContent).toBe(
      "Shadows of the Subconscious · Architects of the Liminal",
    );

    advanceWizardTo(root, "pool");
    const deepRemButton = root.querySelector<HTMLButtonElement>('[data-pool-mode="deep-rem"]');
    deepRemButton?.click();
    expect(root.querySelector('[data-pool-mode="deep-rem"]')).toBe(deepRemButton);
    expect(root.querySelectorAll("[data-memory-count]")).toHaveLength(3);
    const fifteenButton = root.querySelector<HTMLButtonElement>('[data-memory-count="15"]');
    fifteenButton?.click();
    expect(root.querySelector('[data-memory-count="15"]')).toBe(fifteenButton);
    expect(root.querySelector(".exp-detail")?.textContent).toContain("15-slot multiset");

    advanceWizardTo(root, "depth");
    const dial = root.querySelector<HTMLImageElement>('.exp-depth-dial img[alt="The Lucidity Dial"]');
    root.querySelector<HTMLButtonElement>('[data-depth="3"]')?.click();
    expect(root.querySelector('.exp-depth-dial img[alt="The Lucidity Dial"]')).toBe(dial);
    expect(root.querySelector(".exp-detail__text")?.textContent).toContain(
      "Replace Classic Fear with a Boss Fear",
    );

    advanceWizardTo(root, "boss");
    const clockArt = root.querySelector<HTMLImageElement>('[data-boss-id="clock"] img');
    root.querySelector<HTMLButtonElement>('[data-boss-id="mask"]')?.click();
    expect(root.querySelector('[data-boss-id="clock"] img')).toBe(clockArt);
    expect(root.querySelector(".exp-detail__title")?.textContent).toBe("The Mask");
    expect(document.activeElement?.getAttribute("data-boss-id")).toBe("mask");
  });

  it("closes on Escape, returns to the revealed title, and reopens at Step 1 with selections retained", () => {
    const { root } = setupScreenWithExpansion();
    openExpansionWizardFromTitle(root);

    root.querySelector<HTMLButtonElement>('[data-edition="wave2"]')?.click();
    advanceWizardTo(root, "pool");
    root.querySelector<HTMLButtonElement>('[data-pool-mode="deep-rem"]')?.click();
    root.querySelector<HTMLButtonElement>('[data-memory-count="15"]')?.click();
    advanceWizardTo(root, "depth");
    root.querySelector<HTMLButtonElement>('[data-depth="2"]')?.click();
    advanceWizardTo(root, "boss");
    root.querySelector<HTMLButtonElement>('[data-boss-id="mask"]')?.click();

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(root.querySelector(".exp-wizard")).toBeNull();
    expect(root.querySelector(".setup-intro")).not.toBeNull();
    expect(root.querySelector<HTMLElement>(".setup-actions--expansion")?.hidden).toBe(false);
    expect(root.querySelector('[data-action="sun-secret"]')?.getAttribute("aria-expanded")).toBe("true");

    root.querySelector<HTMLButtonElement>('[data-action="expansion"]')?.click();
    expect(wizardStep(root)).toBe("edition");
    expect(root.querySelector('[data-edition="wave2"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector<HTMLButtonElement>('[data-step="pool"]')?.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('[data-step="boss"]')?.disabled).toBe(true);

    advanceWizardTo(root, "pool");
    expect(root.querySelector('[data-pool-mode="deep-rem"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector('[data-memory-count="15"]')?.getAttribute("aria-pressed")).toBe("true");
    advanceWizardTo(root, "depth");
    expect(root.querySelector('[data-depth="2"]')?.getAttribute("aria-pressed")).toBe("true");
    advanceWizardTo(root, "boss");
    expect(root.querySelector('[data-boss-id="mask"]')?.getAttribute("aria-pressed")).toBe("true");

    // A fresh screen starts from the documented defaults.
    const fresh = setupScreenWithExpansion();
    openExpansionWizardFromTitle(fresh.root);
    expect(fresh.root.querySelector('[data-edition="full"]')?.getAttribute("aria-pressed")).toBe("true");
    advanceWizardTo(fresh.root, "pool");
    expect(
      fresh.root.querySelector('[data-pool-mode="dream-weave"]')?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(fresh.root.querySelector("[data-memory-count]")).toBeNull();
    advanceWizardTo(fresh.root, "depth");
    expect(fresh.root.querySelector('[data-depth="0"]')?.getAttribute("aria-pressed")).toBe("true");
    advanceWizardTo(fresh.root, "boss");
    expect(fresh.root.querySelector('[data-boss-id="random"]')?.getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("supports Mode B 15+15 Extended memories ranking with the 15-slot Rank Multiset and badges on rank 8+ at Depth I+", () => {
    const { root, onStartExpansion } = setupScreenWithExpansion(7);
    openExpansionWizardFromTitle(root);
    advanceWizardTo(root, "pool");
    root.querySelector<HTMLButtonElement>('[data-pool-mode="deep-rem"]')?.click();
    root.querySelector<HTMLButtonElement>('[data-memory-count="15"]')?.click();
    expect(root.querySelector('[data-memory-count="15"]')?.getAttribute("aria-pressed")).toBe("true");
    advanceWizardTo(root, "depth");
    root.querySelector<HTMLButtonElement>('[data-depth="1"]')?.click();
    advanceWizardTo(root, "summary");
    root.querySelector<HTMLButtonElement>('[data-action="begin-expansion"]')?.click();

    expect(root.querySelector('[data-action="quick-start"]')?.textContent).toBe("Quick-start ranks");
    expect(root.querySelector(".rank-note")?.textContent).toContain("15+15 Extended memories");
    expect(root.querySelector(".rank-note")?.textContent).not.toContain("Uncut Memories");
    const multiset = [1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10];
    const brightCards = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-rank-index]"));
    expect(brightCards).toHaveLength(15);
    for (let i = 0; i < 14; i += 1) {
      root.querySelector<HTMLButtonElement>(`[data-rank-index="${i}"]`)?.click();
    }
    expect(root.querySelector<HTMLButtonElement>('[data-action="done"]')?.disabled).toBe(true);
    root.querySelector<HTMLButtonElement>('[data-rank-index="14"]')?.click();
    expect(root.querySelector<HTMLButtonElement>('[data-action="done"]')?.disabled).toBe(false);
    // Tapping in order assigns the 15-slot multiset, while labels cap at Weight N of 10.
    const brightWeights = Array.from({ length: 15 }, (_, i) =>
      Number(root.querySelector(`[data-rank-index="${i}"]`)?.getAttribute("data-weight")),
    );
    expect(brightWeights).toEqual(multiset);
    expect(root.querySelector('[data-rank-index="0"] .rk-state')?.textContent).toBe("Weight 1 of 10");
    expect(root.querySelector('[data-rank-index="14"] .rk-state')?.textContent).toBe("Weight 10 of 10");
    expect(root.querySelector('[data-rank-index="14"]')?.getAttribute("aria-label")).toContain(
      "Weight 10 of 10. Fragile.",
    );
    // Ranks 8, 8, 9, 9, 10 (five slots) carry Fragile at Depth I+.
    expect(root.querySelectorAll(".status-badge--fragile:not([hidden])")).toHaveLength(5);

    root.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();
    const darkCards = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-rank-index]"));
    expect(darkCards).toHaveLength(15);
    for (let i = 0; i < 15; i += 1) {
      root.querySelector<HTMLButtonElement>(`[data-rank-index="${i}"]`)?.click();
    }
    const darkWeights = Array.from({ length: 15 }, (_, i) =>
      Number(root.querySelector(`[data-rank-index="${i}"]`)?.getAttribute("data-weight")),
    );
    expect(darkWeights).toEqual(multiset);
    expect(root.querySelectorAll(".status-badge--repressed:not([hidden])")).toHaveLength(5);
    root.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();

    expect(onStartExpansion).toHaveBeenCalledTimes(1);
    const [ranks, config, memoryIndices] = onStartExpansion.mock.calls[0]!;
    expect(ranks.bright).toEqual(multiset);
    expect(ranks.dark).toEqual(multiset);
    expect(config).toEqual({
      poolMode: "deep-rem",
      depth: 1,
      bossId: "random",
      fullMemories: true,
      memoryCount: 15,
      edition: "full",
    });
    expect(memoryIndices.bright).toHaveLength(15);
    expect(memoryIndices.dark).toHaveLength(15);
  });

  it("fills all 15 Extended rank slots instantly with Quick-start ranks", () => {
    const { root, onStartExpansion } = setupScreenWithExpansion(11);
    openExpansionWizardFromTitle(root);
    advanceWizardTo(root, "pool");
    root.querySelector<HTMLButtonElement>('[data-pool-mode="deep-rem"]')?.click();
    root.querySelector<HTMLButtonElement>('[data-memory-count="15"]')?.click();
    advanceWizardTo(root, "depth");
    root.querySelector<HTMLButtonElement>('[data-depth="1"]')?.click();
    advanceWizardTo(root, "summary");
    root.querySelector<HTMLButtonElement>('[data-action="begin-expansion"]')?.click();

    const quickStart = root.querySelector<HTMLButtonElement>('[data-action="quick-start"]');
    expect(quickStart?.textContent).toBe("Quick-start ranks");
    quickStart?.click();
    const expected = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 2, 4, 5, 8, 9];
    expect(root.querySelector<HTMLButtonElement>('[data-action="done"]')?.disabled).toBe(false);
    expect(
      Array.from({ length: 15 }, (_, i) =>
        Number(root.querySelector(`[data-rank-index="${i}"]`)?.getAttribute("data-weight")),
      ),
    ).toEqual(expected);
    expect(root.querySelector('[data-rank-index="9"] .rk-state')?.textContent).toBe("Weight 10 of 10");
    expect(root.querySelector('[data-rank-index="14"] .rk-state')?.textContent).toBe("Weight 9 of 10");
    expect(root.querySelectorAll(".rk-default")).toHaveLength(15);
    expect(root.querySelectorAll(".status-badge--fragile:not([hidden])")).toHaveLength(5);

    root.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();
    // Dark side starts unranked and Quick-start fills it too.
    expect(root.querySelectorAll("[data-weight]")).toHaveLength(0);
    root.querySelector<HTMLButtonElement>('[data-action="quick-start"]')?.click();
    expect(root.querySelector<HTMLButtonElement>('[data-action="done"]')?.disabled).toBe(false);
    expect(
      Array.from({ length: 15 }, (_, i) =>
        Number(root.querySelector(`[data-rank-index="${i}"]`)?.getAttribute("data-weight")),
      ),
    ).toEqual(expected);
    root.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();

    expect(onStartExpansion).toHaveBeenCalledTimes(1);
    const [ranks, config] = onStartExpansion.mock.calls[0]!;
    expect(ranks.bright).toEqual(expected);
    expect(ranks.dark).toEqual(expected);
    expect(config).toEqual({
      poolMode: "deep-rem",
      depth: 1,
      bossId: "random",
      fullMemories: true,
      memoryCount: 15,
      edition: "full",
    });
  });

  it("shows Fragile/Repressed badges on rank slots 8–10 at Depth I+ only and passes sampled indices", () => {
    const { root, screen, onStartExpansion } = setupScreenWithExpansion(99);
    openExpansionWizardFromTitle(root);
    advanceWizardTo(root, "depth");
    root.querySelector<HTMLButtonElement>('[data-depth="0"]')?.click();
    advanceWizardTo(root, "summary");
    root.querySelector<HTMLButtonElement>('[data-action="begin-expansion"]')?.click();

    expect(root.querySelector('[data-action="quick-start"]')).toBeNull();
    expect(root.querySelectorAll(".rk-default")).toHaveLength(0);
    // Depth 0: NO Fragile badges even at weights 8, 9, 10.
    for (let i = 0; i < 10; i += 1) {
      root.querySelector<HTMLButtonElement>(`[data-rank-index="${i}"]`)?.click();
    }
    expect(root.querySelectorAll(".status-badge--fragile:not([hidden])")).toHaveLength(0);

    // Move to dark memories at Depth 0: NO Repressed badges.
    root.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();
    for (let i = 0; i < 10; i += 1) {
      root.querySelector<HTMLButtonElement>(`[data-rank-index="${i}"]`)?.click();
    }
    expect(root.querySelectorAll(".status-badge--repressed:not([hidden])")).toHaveLength(0);

    // Start again at Depth I: Fragile on bright 8–10, Repressed on dark 8–10.
    screen.showIntro();
    openExpansionWizardFromTitle(root);
    advanceWizardTo(root, "depth");
    root.querySelector<HTMLButtonElement>('[data-depth="1"]')?.click();
    advanceWizardTo(root, "boss");
    root.querySelector<HTMLButtonElement>('[data-boss-id="void"]')?.click();
    advanceWizardTo(root, "summary");
    root.querySelector<HTMLButtonElement>('[data-action="begin-expansion"]')?.click();

    const brightCards = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-rank-index]"));
    expect(brightCards).toHaveLength(10);
    for (let i = 0; i < 10; i += 1) {
      root.querySelector<HTMLButtonElement>(`[data-rank-index="${i}"]`)?.click();
    }
    expect(root.querySelectorAll(".status-badge--fragile:not([hidden])")).toHaveLength(3);
    expect(root.querySelector('[data-rank-index="7"]')?.getAttribute("data-exp-status")).toBe("fragile");
    expect(root.querySelector('[data-rank-index="6"]')?.hasAttribute("data-exp-status")).toBe(false);

    // Unranking slot 9 removes its Fragile badge dynamically.
    root.querySelector<HTMLButtonElement>('[data-rank-index="9"]')?.click();
    expect(root.querySelectorAll(".status-badge--fragile:not([hidden])")).toHaveLength(2);
    root.querySelector<HTMLButtonElement>('[data-rank-index="9"]')?.click();
    expect(root.querySelectorAll(".status-badge--fragile:not([hidden])")).toHaveLength(3);

    root.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();
    for (let i = 0; i < 10; i += 1) {
      root.querySelector<HTMLButtonElement>(`[data-rank-index="${i}"]`)?.click();
    }
    expect(root.querySelectorAll(".status-badge--repressed:not([hidden])")).toHaveLength(3);
    root.querySelector<HTMLButtonElement>('[data-rank-index="8"]')?.click();
    expect(root.querySelectorAll(".status-badge--repressed:not([hidden])")).toHaveLength(2);
    root.querySelector<HTMLButtonElement>('[data-rank-index="8"]')?.click();
    expect(root.querySelectorAll(".status-badge--repressed:not([hidden])")).toHaveLength(3);

    root.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();
    expect(onStartExpansion).toHaveBeenCalledTimes(1);
    const [ranks, config, memoryIndices] = onStartExpansion.mock.calls[0]!;
    expect(ranks.bright).toHaveLength(10);
    expect(ranks.dark).toHaveLength(10);
    expect(config).toEqual({
      poolMode: "dream-weave",
      depth: 1,
      bossId: "void",
      fullMemories: false,
      edition: "full",
    });
    expect(memoryIndices.bright).toHaveLength(10);
    expect(memoryIndices.dark).toHaveLength(10);
  });
});

describe("Shadows of the Subconscious — distinct card backs & faces", () => {
  it("never falls back to base back_vision or back_location URLs when expansion=true", () => {
    const baseVision = cardBackUrl("vision", false);
    const baseLocation = cardBackUrl("location", false);
    const expVision = cardBackUrl("vision", true);
    const expLocation = cardBackUrl("location", true);

    expect(expVision).toBeTruthy();
    expect(expLocation).toBeTruthy();
    expect(expVision).not.toBe(baseVision);
    expect(expLocation).not.toBe(baseLocation);

    const expectedCardIds = [
      "enemy:critic", "enemy:landlord", "enemy:cynic", "enemy:collector",
      "ally:sibling", "ally:therapist", "ally:teacher", "ally:blanket",
      "loc:court", "loc:subway", "loc:attic", "loc:library", "loc:campfire", "loc:rooftop", "loc:mirror",
      "bmem:10", "bmem:11", "bmem:12", "bmem:13", "bmem:14",
      "dmem:10", "dmem:11", "dmem:12", "dmem:13", "dmem:14",
      "terror:paralysis", "terror:falling", "terror:awakening", "terror:teeth",
      "fear:void", "fear:doppel", "fear:clock", "fear:warden",
      "dial:lucidity",
    ];
    for (const id of expectedCardIds) {
      expect(cardArtUrl(id), `Expected bundled artwork URL for ${id}`).toBeTruthy();
    }

    const expMarkupV = cardBackMarkup("vision", true);
    const expMarkupL = cardBackMarkup("location", true);
    expect(expMarkupV).toContain("is-exp-back");
    expect(expMarkupL).toContain("is-exp-back");
    expect(expMarkupV).toContain("Subconscious");
    expect(expMarkupL).toContain("Shadow Realm");

    const baseMarkupV = cardBackMarkup("vision", false);
    expect(baseMarkupV).not.toContain("is-exp-back");

    const backEl = cardBackElement(120, true);
    expect(backEl.classList.contains("card--exp")).toBe(true);
    expect(backEl.querySelector(".k.is-exp-back")).not.toBeNull();
  });

  it("resolves expansion card artwork and shares isExpansionCard", () => {
    expect(cardArtUrl("enemy:collector")).toBeTruthy();
    expect(isExpansionCard(undefined, "enemy:critic")).toBe(true);
    expect(isExpansionCard({ isExpansion: true }, "custom:card")).toBe(true);
    expect(isExpansionCard({ isExpansion: false }, "enemy:boss")).toBe(false);
  });

  it("renders Night Terrors (.ft), Boss Fears (BOSS FEAR), base Fear (FEAR), and status badges", () => {
    const terror = makeCard({
      id: "terror:paralysis",
      kind: "terror",
      name: "Sleep Paralysis",
      v: 5,
      isExpansion: true,
    });
    const boss = makeCard({
      id: "fear:void",
      kind: "fear",
      name: "The Void",
      v: 12,
      isExpansion: true,
    });
    const baseFear = makeCard({
      id: "fear:worst",
      kind: "fear",
      name: "Your Worst Fear",
      v: 10,
    });
    const mem = makeCard({
      id: "dmem:10",
      kind: "dmem",
      name: "your Imposter Syndrome",
      v: 9,
      isExpansion: true,
      altered: { ...freshAlterations(), repressed: true, anchored: true },
    });

    const snap = baseSnapshot({
      cards: {
        [terror.id]: terror,
        [boss.id]: boss,
        [baseFear.id]: baseFear,
        [mem.id]: mem,
      },
    });

    const terrorFace = faceFor(snap, terror.id);
    expect(terrorFace.cls).toBe("ft");
    expect(terrorFace.html).toContain(">TERROR<");
    expect(terrorFace.html).toContain("sigil-eclipse");

    const bossFace = faceFor(snap, boss.id);
    expect(bossFace.cls).toBe("ff");
    expect(bossFace.html).toContain(">BOSS FEAR<");

    const baseFearFace = faceFor(snap, baseFear.id);
    expect(baseFearFace.cls).toBe("ff");
    expect(baseFearFace.html).toContain(">FEAR<");
    expect(baseFearFace.html).not.toContain("BOSS FEAR");

    const memFace = faceFor(snap, mem.id);
    expect(memFace.html).toContain("status-badge--repressed");
    expect(memFace.html).toContain("status-badge--anchored");

    const staticTerror = staticFaceElement(snap, terror.id, 160);
    expect(staticTerror.classList.contains("card--exp")).toBe(true);
    expect(staticTerror.querySelector(".f.ft")).not.toBeNull();
  });

  it("uses distinct expansion card backs inside showPile(lockedRoom) for face-down expansion cards", () => {
    document.body.innerHTML = '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
    const expHidden = makeCard({
      id: "enemy:critic",
      kind: "enemy",
      name: "The Critic",
      seen: false,
      isExpansion: true,
    });
    const baseHidden = makeCard({
      id: "enemy:boss",
      kind: "enemy",
      name: "Your Boss",
      seen: false,
    });
    const snap = baseSnapshot({
      cards: { [expHidden.id]: expHidden, [baseHidden.id]: baseHidden },
      zones: { ...baseSnapshot().zones, lockedRoom: [expHidden.id, baseHidden.id] },
    });

    showPile(snap, "lockedRoom");
    const backs = Array.from(document.querySelectorAll<HTMLElement>("#dlg .fanrow .card"));
    expect(backs).toHaveLength(2);
    expect(backs[0]!.classList.contains("card--exp")).toBe(true);
    expect(backs[0]!.querySelector(".k.is-exp-back")).not.toBeNull();
    expect(backs[1]!.classList.contains("card--exp")).toBe(false);
    expect(backs[1]!.querySelector(".k.is-exp-back")).toBeNull();
  });
});

const TEST_AUDIO_MANIFEST: StudioManifest = {
  version: 1,
  loops: {},
  morphs: {
    fear_1_to_2: { url: "./a.webm", posterUrl: "./a.webp", bytes: 1, durationS: 1 },
    fear_2_to_3: { url: "./b.webm", posterUrl: "./b.webp", bytes: 1, durationS: 1 },
    transmute_starlight: { url: "./c.webm", posterUrl: "./c.webp", bytes: 1, durationS: 1 },
  },
  parallax: {},
  stems: {
    durationS: 48,
    loopStart: 0,
    loopEnd: 48,
    tracks: {
      core: { url: "./core.ogg", bytes: 1, durationS: 48 },
      bright: { url: "./bright.ogg", bytes: 1, durationS: 48 },
      dark: { url: "./dark.ogg", bytes: 1, durationS: 48 },
      tension: { url: "./tension.ogg", bytes: 1, durationS: 48 },
    },
  },
  stingers: {
    wake_bright: { url: "./wake_bright.ogg", bytes: 1, durationS: 8 },
    wake_dark: { url: "./wake_dark.ogg", bytes: 1, durationS: 8 },
    wake_tie: { url: "./wake_tie.ogg", bytes: 1, durationS: 8 },
  },
};

function makeTrackedAudioContext() {
  interface TrackedSource {
    loop: boolean;
    loopStart: number;
    loopEnd: number;
    started: boolean;
    stopped: boolean;
    buffer: unknown;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }
  const sources: TrackedSource[] = [];
  const makeParam = (initial = 0) => {
    const p = {
      value: initial,
      setValueAtTime: vi.fn((v: number) => {
        p.value = v;
      }),
      setTargetAtTime: vi.fn((v: number) => {
        p.value = v;
      }),
      linearRampToValueAtTime: vi.fn((v: number) => {
        p.value = v;
      }),
      exponentialRampToValueAtTime: vi.fn((v: number) => {
        p.value = v;
      }),
      cancelScheduledValues: vi.fn(),
    };
    return p;
  };
  const ctx = {
    currentTime: 0,
    sampleRate: 44100,
    state: "running",
    destination: {},
    resume: vi.fn(async () => {}),
    suspend: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    decodeAudioData: vi.fn(async () => ({ duration: 48, numberOfChannels: 2, sampleRate: 44100 })),
    createGain: vi.fn(() => ({ gain: makeParam(1), connect: vi.fn(), disconnect: vi.fn() })),
    createOscillator: vi.fn(() => ({
      type: "triangle",
      frequency: makeParam(440),
      detune: makeParam(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
    })),
    createBiquadFilter: vi.fn(() => ({
      type: "lowpass",
      frequency: makeParam(20000),
      Q: makeParam(0.7),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: makeParam(-14),
      knee: makeParam(14),
      ratio: makeParam(12),
      attack: makeParam(0.003),
      release: makeParam(0.18),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createStereoPanner: vi.fn(() => ({ pan: makeParam(0), connect: vi.fn(), disconnect: vi.fn() })),
    createBuffer: vi.fn(() => ({ duration: 1, getChannelData: () => new Float32Array(128) })),
    createBufferSource: vi.fn(() => {
      const src: TrackedSource = {
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        started: false,
        stopped: false,
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        onended: null,
        start: vi.fn(() => {
          src.started = true;
        }),
        stop: vi.fn(() => {
          src.stopped = true;
        }),
      };
      sources.push(src);
      return src;
    }),
  };
  const activeLoops = () => sources.filter((s) => s.started && !s.stopped && s.loop);
  const activeAll = () => sources.filter((s) => s.started && !s.stopped);
  return { ctx: ctx as unknown as AudioContext, sources, activeLoops, activeAll };
}

async function flushMicrotasks(ticks = 8): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

describe("DreamAudio — zero overlap in expansion mode", () => {
  afterEach(() => {
    setStudioManifestForTest(undefined);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("stops base stemMixer when entering expansion and blocks updateMood/unlock/resume from restarting base stems", async () => {
    vi.useFakeTimers();
    setStudioManifestForTest(TEST_AUDIO_MANIFEST);
    const fake = makeTrackedAudioContext();
    vi.stubGlobal("AudioContext", function FakeCtor() {
      return fake.ctx;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) })),
    );

    const audio = new DreamAudio(false);
    document.dispatchEvent(new Event("pointerdown"));
    await flushMicrotasks();
    // Base mode: 4 phase-locked stem loops are playing.
    expect(fake.activeLoops()).toHaveLength(4);

    // Switch to expansion: all 4 base stems must stop immediately before exp_core starts.
    audio.setSoundtrackMode("expansion");
    await flushMicrotasks();
    const baseStems = fake.sources.slice(0, 4);
    expect(baseStems.every((s) => s.stopped)).toBe(true);
    expect(fake.activeLoops()).toHaveLength(1);

    // Calling updateMood, duplicate unlock, or visibility resume must not restart base music.
    audio.updateMood({ bright: 20, dark: 0 }, "home");
    audio.updateMood({ bright: 0, dark: 20 }, "grave");
    document.dispatchEvent(new Event("pointerdown"));
    document.dispatchEvent(new Event("visibilitychange"));
    await flushMicrotasks();
    expect(fake.activeLoops()).toHaveLength(1);
    expect(fake.sources).toHaveLength(5);

    audio.dispose();
    expect(fake.activeAll()).toHaveLength(0);
  });

  it("prevents overlap on rapid track switches and cancels fade timers on switch/back/dispose", async () => {
    vi.useFakeTimers();
    setStudioManifestForTest(TEST_AUDIO_MANIFEST);
    const fake = makeTrackedAudioContext();
    vi.stubGlobal("AudioContext", function FakeCtor() {
      return fake.ctx;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) })),
    );

    const audio = new DreamAudio(false);
    audio.setSoundtrackMode("expansion");
    document.dispatchEvent(new Event("pointerdown"));
    await flushMicrotasks();
    expect(audio.currentExpansionTrack).toBe("exp_core");
    expect(fake.activeLoops()).toHaveLength(1);
    const coreSource = fake.activeLoops()[0]!;

    // Rapid switches before the 960ms fade completes: never more than 1 loop plays.
    audio.updateExpansionMood({ bright: 0, dark: 8 }, false); // exp_dark
    await vi.advanceTimersByTimeAsync(150);
    expect(fake.activeLoops().length).toBeLessThanOrEqual(1);

    audio.updateExpansionMood({ bright: 0, dark: 8 }, true); // exp_terror
    await vi.advanceTimersByTimeAsync(150);
    expect(fake.activeLoops().length).toBeLessThanOrEqual(1);

    audio.updateExpansionMood({ bright: 10, dark: 0 }, false); // exp_bright
    await vi.advanceTimersByTimeAsync(150);
    expect(fake.activeLoops().length).toBeLessThanOrEqual(1);

    // Reverting to exp_core cancels the pending fade-out so exp_core survives cleanly.
    audio.updateExpansionMood({ bright: 0, dark: 0 }, false); // exp_core
    await vi.advanceTimersByTimeAsync(1200);
    await flushMicrotasks();
    expect(coreSource.stopped).toBe(false);
    expect(fake.activeLoops()).toHaveLength(1);

    // Switching to exp_dark and finishing the fade replaces exp_core cleanly (strictly 1 loop).
    audio.updateExpansionMood({ bright: 0, dark: 8 }, false);
    await vi.advanceTimersByTimeAsync(1000);
    await flushMicrotasks();
    expect(coreSource.stopped).toBe(true);
    expect(fake.activeLoops()).toHaveLength(1);

    // Returning to base stops the expansion loop and starts base stems with zero overlap.
    const expDarkSource = fake.activeLoops()[0]!;
    audio.setSoundtrackMode("base");
    await flushMicrotasks();
    expect(expDarkSource.stopped).toBe(true);
    expect(fake.activeLoops()).toHaveLength(4);

    // Switch back to expansion, start a fade, then dispose mid-fade: 0 timers & 0 active sources.
    audio.setSoundtrackMode("expansion");
    await flushMicrotasks();
    expect(fake.activeLoops()).toHaveLength(1);
    audio.updateExpansionMood({ bright: 0, dark: 10 }, true);
    await vi.advanceTimersByTimeAsync(200);
    audio.dispose();
    expect(fake.activeAll()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2000);
    await flushMicrotasks();
    expect(fake.activeAll()).toHaveLength(0);
  });

  it("stops the active expansion loop when playWaking fires and never overlaps a stinger", async () => {
    vi.useFakeTimers();
    setStudioManifestForTest(TEST_AUDIO_MANIFEST);
    const fake = makeTrackedAudioContext();
    vi.stubGlobal("AudioContext", function FakeCtor() {
      return fake.ctx;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) })),
    );

    const audio = new DreamAudio(false);
    audio.setSoundtrackMode("expansion");
    document.dispatchEvent(new Event("pointerdown"));
    await flushMicrotasks();
    expect(fake.activeLoops()).toHaveLength(1);
    const expLoop = fake.activeLoops()[0]!;

    audio.playWaking({ bright: 20, dark: 4 });
    await flushMicrotasks();
    expect(expLoop.stopped).toBe(true);
    expect(fake.activeLoops()).toHaveLength(0);
    expect(fake.activeAll()).toHaveLength(1);

    // Updating mood on the waking screen must not restart expansion music.
    audio.updateExpansionMood({ bright: 0, dark: 12 }, true);
    await flushMicrotasks();
    expect(fake.activeLoops()).toHaveLength(0);
    expect(fake.activeAll()).toHaveLength(1);

    audio.dispose();
    expect(fake.activeAll()).toHaveLength(0);
  });

  it("blocks a base transitionTo() fade from restarting base music after switching to expansion", async () => {
    vi.useFakeTimers();
    setStudioManifestForTest(null);
    const fake = makeTrackedAudioContext();
    vi.stubGlobal("AudioContext", function FakeCtor() {
      return fake.ctx;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) })),
    );

    const audio = new DreamAudio(false);
    // Start base fallback loop (no studio manifest).
    document.dispatchEvent(new Event("pointerdown"));
    await flushMicrotasks();
    // Base neutral loop (or null if manifestless stems are absent); switch to dark to trigger fade if active.
    audio.updateMood({ bright: 0, dark: 10 });
    await vi.advanceTimersByTimeAsync(150);
    // Enter expansion mid-fade and finish timers: base transitionTo must bail post-fade.
    audio.setSoundtrackMode("expansion");
    await vi.advanceTimersByTimeAsync(1500);
    await flushMicrotasks();
    expect(fake.activeLoops()).toHaveLength(1);
    expect(audio.currentSoundtrackMode).toBe("expansion");
    audio.dispose();
    expect(fake.activeAll()).toHaveLength(0);
  });
});

describe("CardTooltip — hidden inline descriptions on board", () => {
  it("flags face-up cards with descriptions for tooltip display, omits empty-text cards, and never leaks face-down cards", () => {
    document.body.innerHTML =
      '<div id="wrap"><div id="stage"></div><button id="bEnd">End</button></div>';
    const board = new Board({ onCardClick: vi.fn(), onOpenRoom: vi.fn() });
    board.resetView();

    const blanket = makeCard({
      id: "ally:blanket",
      kind: "ally",
      name: "your Weighted Blanket",
      text: "Anchor up to two bright scene cards for the scene, and each gains +1 value. (Anchored cards cannot be drained, flipped, locked, banished, or pushed away, and cannot be selected for Run, Collapse, or Older Sibling's swap.)",
      isExpansion: true,
      altered: { ...freshAlterations(), anchored: true },
    });
    const stargazing = makeCard({
      id: "bmem:10",
      kind: "bmem",
      name: "Stargazing On A Clear Night",
      text: "",
      isExpansion: true,
    });
    const hiddenEnemy = makeCard({
      id: "enemy:critic",
      kind: "enemy",
      name: "your Inner Critic",
      text: "Turn the highest unanchored bright memory worth 6 or less in the scene into a dark memory, keeping its value. If none is present, reduce the highest unanchored bright scene card's value by 3 (minimum 0).",
      seen: false,
      isExpansion: true,
    });

    const snap = baseSnapshot({
      cards: {
        [blanket.id]: blanket,
        [stargazing.id]: stargazing,
        [hiddenEnemy.id]: hiddenEnemy,
      },
      zones: {
        ...baseSnapshot().zones,
        scene: [blanket.id, stargazing.id],
        visions: [hiddenEnemy.id],
      },
    });

    board.sync(snap);

    const blanketEl = board.elementFor(blanket.id)!;
    const starEl = board.elementFor(stargazing.id)!;
    const hiddenEl = board.elementFor(hiddenEnemy.id)!;

    // Long description stays in DOM for accessibility, flagged for CSS hiding + tooltip hint.
    expect(blanketEl.dataset.longDesc).toBe("true");
    expect(blanketEl.querySelector(".bd")?.getAttribute("data-long-desc")).toBe("true");
    expect(blanketEl.querySelector(".desc-hint")).not.toBeNull();
    expect(blanketEl.querySelector(".tx")?.textContent).toContain("Anchor up to two bright scene cards");
    expect(blanketEl.hasAttribute("title")).toBe(false);

    // Empty-text memory stays spotless with no tooltip/hint.
    expect(starEl.dataset.longDesc).toBeUndefined();
    expect(starEl.querySelector(".bd")?.hasAttribute("data-long-desc")).toBe(false);
    expect(starEl.querySelector(".desc-hint")).toBeNull();

    // Face-down vision card never exposes tooltip flag or tooltip.
    expect(hiddenEl.classList.contains("down")).toBe(true);
    expect(hiddenEl.dataset.longDesc).toBeUndefined();

    const tip = document.getElementById("card-tooltip")!;
    expect(tip).not.toBeNull();
    expect(tip.hidden).toBe(true);

    // Hovering a face-down card never opens the tooltip.
    hiddenEl.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(tip.hidden).toBe(true);

    // Hovering an empty-text memory never opens the tooltip.
    starEl.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(tip.hidden).toBe(true);

    // Mock bounding box near top edge to verify clamping + flip-below placement.
    vi.spyOn(blanketEl, "getBoundingClientRect").mockReturnValue({
      left: 4,
      top: 4,
      right: 120,
      bottom: 160,
      width: 116,
      height: 156,
      x: 4,
      y: 4,
      toJSON: () => ({}),
    });
    vi.spyOn(tip, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 260,
      bottom: 110,
      width: 260,
      height: 110,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Hovering face-up blanket opens tooltip with full description & status badge, clamped.
    blanketEl.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(tip.hidden).toBe(false);
    expect(tip.dataset.placement).toBe("below");
    expect(Number.parseInt(tip.style.left, 10)).toBeGreaterThanOrEqual(12);
    expect(Number.parseInt(tip.style.top, 10)).toBeGreaterThanOrEqual(12);
    expect(tip.textContent).toContain("your Weighted Blanket");
    expect(tip.textContent).toContain("Anchor up to two bright scene cards");
    expect(tip.textContent).toContain("ANCHORED");

    // pointerout dismisses tooltip.
    blanketEl.dispatchEvent(new Event("pointerout", { bubbles: true }));
    expect(tip.hidden).toBe(true);

    // focusin opens tooltip, pointerdown dismisses it.
    blanketEl.dispatchEvent(new Event("focusin", { bubbles: true }));
    expect(tip.hidden).toBe(false);
    blanketEl.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(tip.hidden).toBe(true);

    // focusin opens tooltip, focusout dismisses it.
    blanketEl.dispatchEvent(new Event("focusin", { bubbles: true }));
    expect(tip.hidden).toBe(false);
    blanketEl.dispatchEvent(new Event("focusout", { bubbles: true }));
    expect(tip.hidden).toBe(true);

    // Reading-scale static face still renders full .tx inline.
    const reading = staticFaceElement(snap, blanket.id, 300);
    expect(reading.dataset.scale).toBe("reading");
    expect(reading.querySelector(".tx")?.textContent).toContain("Anchor up to two bright scene cards");

    board.stopAmbient();
    board.destroyTooltip();
    expect(document.getElementById("card-tooltip")).toBeNull();
  });
});

describe("Shadows of the Subconscious — Lucidity Dial & Audio", () => {
  it("stays hidden in base mode and flips cleanly between Side A and Side B in expansion mode", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const dial = new LucidityDial();
    dial.mount(parent);

    dial.update(baseSnapshot());
    expect(dial.dock.hidden).toBe(true);

    const snap = baseSnapshot({
      cards: {
        "terror:paralysis": makeCard({
          id: "terror:paralysis",
          kind: "terror",
          name: "Sleep Paralysis",
          isExpansion: true,
        }),
        "enemy:critic": makeCard({
          id: "enemy:critic",
          kind: "enemy",
          name: "The Critic",
          isExpansion: true,
        }),
      },
      zones: {
        ...baseSnapshot().zones,
        scene: ["terror:paralysis"],
        lockedRoom: ["enemy:critic"],
      },
      expansion: {
        poolMode: "dream-weave",
        edition: "full",
        depth: 3,
        depthName: "Lucid Fracture",
        bossId: "warden",
        bossName: "The Warden",
        ranLastScene: true,
        runBlocked: true,
        breachActive: true,
        fullMemories: false,
        memoryCount: 10,
        lockedRoomSize: 4,
        fearCrumbleAt: 4,
        upgradeCap: 3,
        upgradesEarned: 0,
        darkPlaceFatigueUsed: false,
        darkPlaceFatigueCount: 0,
        darkPlaceFatigueLimit: 1,
        breachLimit: 2,
        memoryBrightIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        memoryDarkIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      },
    });

    dial.update(snap);
    expect(dial.dock.hidden).toBe(false);
    expect(dial.isFlipped).toBe(false);
    expect(dial.card.textContent).toContain("The Warden");
    expect(dial.card.textContent).toContain("Depth III");
    expect(dial.card.textContent).toContain("Breached");
    expect(dial.card.textContent).toContain("Blocked (ran last scene)");
    expect(dial.card.textContent).toContain("1 active (1 scene");

    dial.card.querySelector<HTMLButtonElement>('[data-action="flip-dial"]')?.click();
    expect(dial.isFlipped).toBe(true);
    expect(dial.card.classList.contains("is-flipped")).toBe(true);

    dial.card
      .querySelector<HTMLButtonElement>('.lucidity-dial__face--back [data-action="flip-dial"]')
      ?.click();
    expect(dial.isFlipped).toBe(false);
    expect(dial.card.classList.contains("is-flipped")).toBe(false);
  });

  /** A Depth V run with one face-up and two face-down cards in the Locked Room. */
  function dialSnapshot(
    expansion: Partial<ExpansionSnapshot> = {},
    lockedSeen: [boolean, boolean, boolean] = [true, false, false],
  ): DreamSnapshot {
    const locked = ["enemy:critic", "dmem:3", "bmem:3"];
    return baseSnapshot({
      cards: {
        "enemy:critic": makeCard({
          id: "enemy:critic",
          kind: "enemy",
          name: "The Critic",
          seen: lockedSeen[0],
        }),
        "dmem:3": makeCard({ id: "dmem:3", kind: "dmem", name: "Dark", seen: lockedSeen[1] }),
        "bmem:3": makeCard({ id: "bmem:3", kind: "bmem", name: "Bright", seen: lockedSeen[2] }),
      },
      zones: { ...baseSnapshot().zones, lockedRoom: locked },
      expansion: {
        poolMode: "deep-rem",
        edition: "wave2",
        depth: 5,
        depthName: "The Abyss",
        bossId: "warden",
        bossName: "The Warden",
        ranLastScene: false,
        runBlocked: false,
        breachActive: false,
        fullMemories: false,
        memoryCount: 10,
        lockedRoomSize: 6,
        fearCrumbleAt: 5,
        upgradeCap: 2,
        upgradesEarned: 0,
        darkPlaceFatigueUsed: false,
        darkPlaceFatigueCount: 0,
        darkPlaceFatigueLimit: "all",
        breachLimit: "all",
        memoryBrightIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        memoryDarkIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        ...expansion,
      },
    });
  }

  function mountDial(): LucidityDial {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const dial = new LucidityDial();
    dial.mount(parent);
    return dial;
  }

  it("counts only face-up dark cards in the Locked Room and never hints at the face-down ones", () => {
    const dial = mountDial();
    dial.update(dialSnapshot());
    expect(dial.card.textContent).toContain("At risk · 1 dark face-up · 2 face-down");

    // Nothing dark is face-up: the same markup whether the hidden cards are dark or bright.
    const hidden = dialSnapshot({}, [false, false, false]);
    dial.update(hidden);
    expect(dial.card.textContent).toContain("Unknown · 0 dark face-up · 3 face-down");
    const darkMarkup = dial.card.innerHTML;
    const bright = structuredClone(hidden);
    for (const id of bright.zones.lockedRoom) bright.cards[id]!.kind = "bmem";
    const other = mountDial();
    other.update(bright);
    expect(other.card.innerHTML).toBe(darkMarkup);
  });

  it("reads the Run tracker from the engine's block, not from the depth", () => {
    const dial = mountDial();
    dial.update(dialSnapshot({ ranLastScene: true, runBlocked: true }));
    expect(dial.card.textContent).toContain("Blocked (ran last scene)");
    // Floating Cloudscape or a hushed place lifts the rule: Run is allowed again.
    dial.update(dialSnapshot({ ranLastScene: true, runBlocked: false }));
    expect(dial.card.textContent).not.toContain("Blocked");
    expect(dial.card.textContent).toContain("rule lifted here");
  });

  it("quotes this run's own breach and fatigue limits in the reminder", () => {
    const dial = mountDial();
    const reminder = (): string => dial.card.textContent ?? "";
    dial.update(dialSnapshot());
    expect(reminder()).toContain("every dark card left in the Locked Room breaches");
    expect(reminder()).toContain("every dark location's first arrival");
    dial.update(dialSnapshot({ depth: 3, breachLimit: 4, darkPlaceFatigueLimit: 2 }));
    expect(reminder()).toContain("up to 4 highest-value dark cards");
    expect(reminder()).toContain("the first 2 dark locations this run");
    expect(reminder()).not.toMatch(/up to two/);
    dial.update(dialSnapshot({ depth: 3, breachLimit: 2, darkPlaceFatigueLimit: 1 }));
    expect(reminder()).toContain("up to 2 highest-value dark cards");
    expect(reminder()).toContain("the first dark location this run");
  });

  it("quotes only the Night Terrors the Wave 2 pool really has on Side A", () => {
    const dial = mountDial();
    dial.update(dialSnapshot());
    expect(dial.card.textContent).toContain("4* (Mode B)");
    expect(dial.card.textContent).not.toContain("8* (Mode B)");
    dial.update(dialSnapshot({ edition: "full" }));
    expect(dial.card.textContent).toContain("8* (Mode B)");
  });

  it("takes the hidden face out of the tab order and keeps focus on the visible flip button", () => {
    const dial = mountDial();
    dial.update(dialSnapshot());
    const face = (side: "front" | "back"): HTMLElement =>
      dial.card.querySelector<HTMLElement>(`.lucidity-dial__face--${side}`)!;
    const flipButton = (side: "front" | "back"): HTMLButtonElement =>
      face(side).querySelector<HTMLButtonElement>('[data-action="flip-dial"]')!;
    const expectVisible = (visible: "front" | "back", hidden: "front" | "back"): void => {
      expect(face(visible).hasAttribute("inert")).toBe(false);
      expect(face(visible).hasAttribute("aria-hidden")).toBe(false);
      expect(face(hidden).hasAttribute("inert")).toBe(true);
      expect(face(hidden).getAttribute("aria-hidden")).toBe("true");
    };
    expectVisible("front", "back");

    flipButton("front").focus();
    flipButton("front").click();
    expectVisible("back", "front");
    expect(document.activeElement).toBe(flipButton("back"));

    // A refresh rebuilds the faces: focus stays on the same control.
    dial.update(dialSnapshot({ ranLastScene: true, runBlocked: true }));
    expect(document.activeElement).toBe(flipButton("back"));

    dial.update(baseSnapshot());
    dial.update(dialSnapshot());
    expectVisible("front", "back");
  });

  it("selects expansion tracks by score and scene terror/boss presence without throwing when empty", () => {
    expect(selectExpansionTrack({ bright: 0, dark: 0 }, false, "exp_core")).toBe("exp_core");
    expect(selectExpansionTrack({ bright: 6, dark: 1 }, false, "exp_core")).toBe("exp_bright");
    expect(selectExpansionTrack({ bright: 1, dark: 6 }, false, "exp_core")).toBe("exp_dark");
    expect(selectExpansionTrack({ bright: 10, dark: 0 }, true, "exp_bright")).toBe("exp_terror");
    expect(selectExpansionTrack({ bright: 3, dark: 0 }, false, "exp_terror")).toBe("exp_core");

    expect(expansionWakingTrackKey({ bright: 10, dark: 5 })).toBe("exp_wake_bright");
    expect(expansionWakingTrackKey({ bright: 5, dark: 5 })).toBe("exp_wake_dark");
    expect(
      expansionWakingTrackKey({ bright: 24, dark: 15, title: "You wake troubled" }),
    ).toBe("exp_wake_dark");

    expect(
      sceneHasTerrorOrBoss(
        baseSnapshot({
          cards: {
            "terror:teeth": makeCard({ id: "terror:teeth", kind: "terror", name: "The Shattering Teeth" }),
          },
          zones: { ...baseSnapshot().zones, scene: ["terror:teeth"] },
        }),
      ),
    ).toBe(true);
    expect(sceneHasTerrorOrBoss(baseSnapshot())).toBe(false);

    // All 6 bundled MP3 expansion tracks (Wave 1 + Wave 2 Lyria 4) resolve cleanly via import.meta.glob.
    expect(hasExpansionMusic()).toBe(true);
    expect(hasWave2Music()).toBe(true);
    for (const key of EXPANSION_TRACK_KEYS) {
      const url = expansionTrackUrl(key);
      expect(url, `Expected bundled URL for ${key}`).toBeTruthy();
      expect(expansionTrackUrl(key, true), `Expected Wave 2 URL for ${key}`).toBeTruthy();
    }
    for (const key of WAVE2_TRACK_KEYS) {
      expect(wave2TrackUrl(key), `Expected Wave 2 Lyria 4 track for ${key}`).toBeTruthy();
    }
  });

  it("switches expansion fetch URL cleanly when toggling setPreferWave2Music", async () => {
    setStudioManifestForTest(TEST_AUDIO_MANIFEST);
    const fake = makeTrackedAudioContext();
    vi.stubGlobal("AudioContext", function FakeCtor() {
      return fake.ctx;
    });
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(16),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const audio = new DreamAudio(false);
    audio.setSoundtrackMode("expansion");
    document.dispatchEvent(new Event("pointerdown"));
    await flushMicrotasks();
    const firstUrl = String(fetchMock.mock.calls.at(-1)?.[0] ?? "");
    expect(firstUrl).toBe(expansionTrackUrl("exp_core", false));

    audio.setPreferWave2Music(true);
    await flushMicrotasks();
    const secondUrl = String(fetchMock.mock.calls.at(-1)?.[0] ?? "");
    expect(secondUrl).toBe(expansionTrackUrl("exp_core", true));
    expect(secondUrl).not.toBe(firstUrl);

    audio.setPreferWave2Music(false);
    await flushMicrotasks();
    const thirdUrl = String(fetchMock.mock.calls.at(-1)?.[0] ?? "");
    expect(thirdUrl).toBe(expansionTrackUrl("exp_core", false));

    audio.dispose();
  });
});
