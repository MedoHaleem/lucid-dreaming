import {
  BOSS_ARCHETYPES,
  LUCIDITY_DEPTHS,
  WAVE2_BOSS_ARCHETYPE_IDS,
  resolveMemoryCount,
  sampleExpansionMemories,
  type SampledMemories,
} from "../game/expansion";
import { createRandom } from "../game/random";
import type {
  BossArchetypeId,
  ExpansionConfig,
  ExpansionEdition,
  LucidityDepth,
  MemoryCount,
  PoolMode,
  RandomSource,
} from "../game/types";
import { escapeHtml } from "./dom";

export interface ExpansionConfigCallbacks {
  onBegin(config: ExpansionConfig, sampled: SampledMemories): void;
  onClose(): void;
  onClickSound?(): void;
}

/**
 * Self-contained controller for the Shadows of the Subconscious inline
 * configurator rendered directly inside `.setup-intro`.
 */
export class ExpansionConfigPanel {
  private openState = false;
  private slot: HTMLElement | null = null;
  private callbacks: ExpansionConfigCallbacks | null = null;
  private state: ExpansionConfig = {
    poolMode: "dream-weave",
    depth: 0,
    bossId: "random",
    fullMemories: false,
    edition: "full",
  };

  constructor(private readonly rng?: RandomSource) {}

  get isOpen(): boolean {
    return this.openState;
  }

  get config(): ExpansionConfig {
    return { ...this.state };
  }

  reset(): void {
    this.openState = false;
    this.slot = null;
    this.callbacks = null;
  }

  attach(slot: HTMLElement, callbacks: ExpansionConfigCallbacks): void {
    this.slot = slot;
    this.callbacks = callbacks;
    this.syncVisibility();
  }

  toggle(): void {
    if (this.openState) this.close();
    else this.open();
  }

  open(): void {
    this.openState = true;
    this.render();
  }

  close(): void {
    this.openState = false;
    this.syncVisibility();
  }

  private syncVisibility(): void {
    if (!this.slot) return;
    if (!this.openState) {
      this.slot.hidden = true;
      this.slot.innerHTML = "";
    } else {
      this.render();
    }
  }

  private render(): void {
    const slot = this.slot;
    if (!slot || !this.openState) return;
    const cfg = this.state;
    const edition: ExpansionEdition = cfg.edition ?? "full";
    const isWave2Only = edition === "wave2";
    const activeDepths = LUCIDITY_DEPTHS.filter((entry) => entry.depth <= cfg.depth);
    const activeBoss = cfg.bossId ?? "random";
    const rawMemoryCount = resolveMemoryCount(cfg);
    const memoryCount: MemoryCount = isWave2Only && rawMemoryCount === 20 ? 15 : rawMemoryCount;
    const fullMemories = cfg.poolMode === "deep-rem" && memoryCount > 10;
    const currentDepthMeta = LUCIDITY_DEPTHS.find((entry) => entry.depth === cfg.depth);
    const visibleBosses = isWave2Only
      ? BOSS_ARCHETYPES.filter((boss) => WAVE2_BOSS_ARCHETYPE_IDS.includes(boss.id))
      : BOSS_ARCHETYPES;

    slot.hidden = false;
    slot.innerHTML =
      '<div class="exp-config" role="region" aria-label="Shadows of the Subconscious setup">' +
      '<header class="exp-config__head">' +
      `<p class="exp-config__eyebrow">${
        isWave2Only
          ? "Wave 2 Standalone · Architects of the Liminal &amp; Lucidity Depths 0–V"
          : "Expansion · 126-component collection (Waves 1 + 2) &amp; Lucidity Depths 0–V"
      }</p>` +
      `<h2>${
        isWave2Only
          ? "Architects of the Liminal"
          : "Shadows of the Subconscious · Architects of the Liminal"
      }</h2>` +
      '<p class="exp-config__lede">Choose how the subconscious deck is woven, how deep you descend, and which Boss Fear stalks the dream.</p>' +
      "</header>" +
      '<div class="exp-config__group" role="group" aria-label="Edition">' +
      '<div class="exp-config__label"><span>Edition</span><span class="exp-config__hint">Card pool &amp; expansion soundtrack</span></div>' +
      '<div class="exp-pill-group">' +
      `<button type="button" class="exp-pill" data-edition="full" aria-pressed="${!isWave2Only}">` +
      "<span>Full Collection (Waves 1 + 2)</span>" +
      "<small>All 16 allies, 16 enemies, 36 places, 8 Night Terrors &amp; 8 Boss Fears · Wave 1 soundtrack</small>" +
      "</button>" +
      `<button type="button" class="exp-pill" data-edition="wave2" aria-pressed="${isWave2Only}">` +
      "<span>Wave 2 Standalone</span>" +
      "<small>Base + Architects of the Liminal (8+8, 15 places, 4 Night Terrors &amp; 4 Boss Fears) · Wave 2 Lyria 4 soundtrack</small>" +
      "</button>" +
      "</div>" +
      "</div>" +
      '<div class="exp-config__group" role="group" aria-label="Pool mode">' +
      '<div class="exp-config__label"><span>Pool Mode</span><span class="exp-config__hint">Deck draft &amp; replay length</span></div>' +
      '<div class="exp-pill-group">' +
      `<button type="button" class="exp-pill" data-pool-mode="dream-weave" aria-pressed="${cfg.poolMode === "dream-weave"}">` +
      "<span>Dream-Weave Draft (Mode A)</span>" +
      "<small>2 of 4 allies &amp; enemies per bracket (8+8) · 15 places · 10+10 sampled memories · 3–4 locked-room cards · Night Terrors 0/1/2*/3/4*/4* · Fear crumbles on the 4th appearance</small>" +
      "</button>" +
      `<button type="button" class="exp-pill" data-pool-mode="deep-rem" aria-pressed="${cfg.poolMode === "deep-rem"}">` +
      "<span>Deep REM Marathon (Mode B)</span>" +
      "<small>All 16 allies, 16 enemies, 36 places · 10+10, 15+15, or 20+20 memories · 4–8 locked-room cards · Night Terrors 0/2*/4*/5/6*/8* · Fear crumbles on the 5th (6th at 20+20) appearance</small>" +
      "</button>" +
      "</div>" +
      (cfg.poolMode === "deep-rem"
        ? '<div class="exp-pill-group">' +
          `<button type="button" class="exp-pill" data-memory-count="10" aria-pressed="${memoryCount === 10}">` +
          "<span>10+10 Sampled</span><small>52–60 visions · ranks 1–10 (sum 55) · crumble on 5th</small></button>" +
          `<button type="button" class="exp-pill" data-memory-count="15" aria-pressed="${memoryCount === 15}">` +
          "<span>15+15 Extended</span><small>62–70 visions · 15-slot multiset (sum 83) · crumble on 5th</small></button>" +
          (isWave2Only
            ? ""
            : `<button type="button" class="exp-pill exp-pill--toggle" data-action="toggle-full-memories" data-memory-count="20" aria-pressed="${memoryCount === 20}">` +
              `<span class="exp-pill__check" aria-hidden="true">${memoryCount === 20 ? "✓" : ""}</span>` +
              "<span><span>20+20 Uncut Memories</span>" +
              "<small>All 20 bright &amp; 20 dark memories · two 1–10 sets (sum 110; 72–80 visions) · crumble on 6th</small></span>" +
              "</button>") +
          "</div>"
        : "") +
      "</div>" +
      '<div class="exp-config__group" role="group" aria-label="Lucidity Depth">' +
      '<div class="exp-config__label"><span>Lucidity Depth</span><span class="exp-config__hint">Rules accumulate from 0 through your chosen depth</span></div>' +
      '<div class="exp-pill-group">' +
      LUCIDITY_DEPTHS.map(
        (entry) =>
          `<button type="button" class="exp-pill exp-pill--depth" data-depth="${entry.depth}" aria-pressed="${cfg.depth === entry.depth}">` +
          `<span>Depth ${escapeHtml(entry.numeral)}</span>` +
          `<small>${escapeHtml(entry.name)}</small>` +
          "</button>",
      ).join("") +
      "</div>" +
      '<div class="exp-depth-summary">' +
      `<div class="exp-depth-summary__title">Active through Depth ${escapeHtml(currentDepthMeta?.numeral ?? String(cfg.depth))} · ${escapeHtml(currentDepthMeta?.name ?? "")}</div>` +
      `<ul class="exp-depth-summary__list">${activeDepths
        .map(
          (entry) =>
            `<li><b>Depth ${escapeHtml(entry.numeral)}:</b> ${escapeHtml(entry.summary)}</li>`,
        )
        .join("")}</ul>` +
      "</div>" +
      "</div>" +
      '<div class="exp-config__group" role="group" aria-label="Boss Archetype">' +
      `<div class="exp-config__label"><span>Boss Archetype</span><span class="exp-config__hint">${
        cfg.depth >= 3
          ? "Active this run (Depth III+)"
          : "Boss Fear replaces Classic Fear at Depth III+ — pick one to preview"
      }</span></div>` +
      '<div class="exp-pill-group">' +
      `<button type="button" class="exp-pill" data-boss-id="random" aria-pressed="${activeBoss === "random"}">` +
      "<span>Random</span><small>Surprise boss at Depth III+ (Classic Fear at 0–II)</small></button>" +
      visibleBosses.map(
        (boss) =>
          `<button type="button" class="exp-pill" data-boss-id="${boss.id}" aria-pressed="${activeBoss === boss.id}">` +
          `<span>${escapeHtml(boss.name)}</span>` +
          `<small>${escapeHtml(boss.summary)}</small>` +
          "</button>",
      ).join("") +
      "</div>" +
      "</div>" +
      '<div class="exp-config__actions">' +
      '<button type="button" class="exp-begin" data-action="begin-expansion">Begin Expansion Dream</button>' +
      '<button type="button" class="ghost" data-action="exp-back">Back</button>' +
      "</div>" +
      "</div>";

    slot.querySelectorAll<HTMLButtonElement>("[data-edition]").forEach((button) => {
      button.addEventListener("click", () => {
        const nextEdition = button.dataset.edition as ExpansionEdition | undefined;
        if (nextEdition !== "full" && nextEdition !== "wave2") return;
        this.callbacks?.onClickSound?.();
        const curBoss = this.state.bossId ?? "random";
        const nextBoss =
          nextEdition === "wave2" &&
          curBoss !== "random" &&
          !WAVE2_BOSS_ARCHETYPE_IDS.includes(curBoss)
            ? "random"
            : curBoss;
        const curCount = resolveMemoryCount(this.state);
        const nextCount: MemoryCount =
          nextEdition === "wave2" && curCount === 20 ? 15 : curCount;
        this.state = {
          ...this.state,
          edition: nextEdition,
          bossId: nextBoss,
          memoryCount: this.state.poolMode === "deep-rem" ? nextCount : 10,
          fullMemories: this.state.poolMode === "deep-rem" && nextCount > 10,
        };
        this.render();
      });
    });

    slot.querySelectorAll<HTMLButtonElement>("[data-pool-mode]").forEach((button) => {
      button.addEventListener("click", () => {
        const mode = button.dataset.poolMode as PoolMode | undefined;
        if (mode !== "dream-weave" && mode !== "deep-rem") return;
        this.callbacks?.onClickSound?.();
        this.state = {
          ...this.state,
          poolMode: mode,
          fullMemories: mode === "deep-rem" ? fullMemories : false,
          memoryCount: mode === "deep-rem" ? memoryCount : 10,
        };
        this.render();
      });
    });

    slot.querySelectorAll<HTMLButtonElement>("[data-memory-count]").forEach((button) => {
      button.addEventListener("click", () => {
        if (this.state.poolMode !== "deep-rem") return;
        const count = Number(button.dataset.memoryCount) as MemoryCount;
        if (count !== 10 && count !== 15 && count !== 20) return;
        this.callbacks?.onClickSound?.();
        const isToggle = button.dataset.action === "toggle-full-memories";
        const nextCount: MemoryCount = isToggle && memoryCount === 20 ? 10 : count;
        this.state = {
          ...this.state,
          memoryCount: nextCount,
          fullMemories: nextCount > 10,
        };
        this.render();
      });
    });

    slot.querySelectorAll<HTMLButtonElement>("[data-depth]").forEach((button) => {
      button.addEventListener("click", () => {
        const depth = Number(button.dataset.depth) as LucidityDepth;
        if (!Number.isInteger(depth) || depth < 0 || depth > 5) return;
        this.callbacks?.onClickSound?.();
        this.state = { ...this.state, depth };
        this.render();
      });
    });

    slot.querySelectorAll<HTMLButtonElement>("[data-boss-id]").forEach((button) => {
      button.addEventListener("click", () => {
        const bossId = button.dataset.bossId as BossArchetypeId | "random" | undefined;
        if (!bossId) return;
        this.callbacks?.onClickSound?.();
        this.state = { ...this.state, bossId };
        this.render();
      });
    });

    slot.querySelector<HTMLButtonElement>('[data-action="exp-back"]')?.addEventListener("click", () => {
      this.callbacks?.onClickSound?.();
      this.close();
      this.callbacks?.onClose();
    });

    slot
      .querySelector<HTMLButtonElement>('[data-action="begin-expansion"]')
      ?.addEventListener("click", () => {
        this.callbacks?.onClickSound?.();
        const resolvedCount = resolveMemoryCount(this.state);
        const editionToRun: ExpansionEdition = this.state.edition ?? "full";
        const clampedCount: MemoryCount =
          editionToRun === "wave2" && resolvedCount === 20 ? 15 : resolvedCount;
        const cfgToRun: ExpansionConfig = {
          ...this.state,
          edition: editionToRun,
          memoryCount: clampedCount,
          fullMemories: this.state.poolMode === "deep-rem" && clampedCount > 10,
        };
        const rng = this.rng ?? createRandom();
        const sampled = sampleExpansionMemories(
          rng,
          cfgToRun.poolMode,
          clampedCount,
          editionToRun,
        );
        this.callbacks?.onBegin(cfgToRun, sampled);
      });
  }
}
