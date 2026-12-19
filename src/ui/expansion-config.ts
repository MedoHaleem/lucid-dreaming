import {
  BOSS_ARCHETYPES,
  LUCIDITY_DEPTHS,
  sampleExpansionMemories,
  type SampledMemories,
} from "../game/expansion";
import { createRandom } from "../game/random";
import type {
  BossArchetypeId,
  ExpansionConfig,
  LucidityDepth,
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
    const activeDepths = LUCIDITY_DEPTHS.filter((entry) => entry.depth <= cfg.depth);
    const activeBoss = cfg.bossId ?? "random";
    const fullMemories = cfg.poolMode === "deep-rem" && Boolean(cfg.fullMemories);
    const currentDepthMeta = LUCIDITY_DEPTHS.find((entry) => entry.depth === cfg.depth);

    slot.hidden = false;
    slot.innerHTML =
      '<div class="exp-config" role="region" aria-label="Shadows of the Subconscious setup">' +
      '<header class="exp-config__head">' +
      '<p class="exp-config__eyebrow">Expansion · 34-card print manifest &amp; Lucidity Depths 0–V</p>' +
      "<h2>Shadows of the Subconscious</h2>" +
      '<p class="exp-config__lede">Choose how the subconscious deck is woven, how deep you descend, and which Boss Fear stalks the dream.</p>' +
      "</header>" +
      '<div class="exp-config__group" role="group" aria-label="Pool mode">' +
      '<div class="exp-config__label"><span>Pool Mode</span><span class="exp-config__hint">Deck draft &amp; replay length</span></div>' +
      '<div class="exp-pill-group">' +
      `<button type="button" class="exp-pill" data-pool-mode="dream-weave" aria-pressed="${cfg.poolMode === "dream-weave"}">` +
      "<span>Dream-Weave Draft (Mode A)</span>" +
      "<small>2 of 3 allies &amp; enemies per bracket (8+8) · 15 places · 10/15 memories · 3–4 locked-room cards · Night Terrors 0/1/2/3/4/4 · Fear crumbles on the 4th appearance</small>" +
      "</button>" +
      `<button type="button" class="exp-pill" data-pool-mode="deep-rem" aria-pressed="${cfg.poolMode === "deep-rem"}">` +
      "<span>Deep REM Marathon (Mode B)</span>" +
      "<small>All 12 allies, 12 enemies, 22 places · 10+10 or 15+15 memories · 4–5 locked-room cards (5–6 uncut) · Night Terrors 0/2/3/4/4/4 · Fear crumbles on the 5th appearance</small>" +
      "</button>" +
      "</div>" +
      (cfg.poolMode === "deep-rem"
        ? '<div class="exp-pill-group">' +
          `<button type="button" class="exp-pill exp-pill--toggle" data-action="toggle-full-memories" aria-pressed="${fullMemories}">` +
          `<span class="exp-pill__check" aria-hidden="true">${fullMemories ? "✓" : ""}</span>` +
          "<span><span>15+15 Uncut Memories</span>" +
          "<small>Rank all 15 bright and 15 dark memories with the 15-slot rank multiset 1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10 (83 points per side; uncut 59-vision marathon)</small></span>" +
          "</button>" +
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
      BOSS_ARCHETYPES.map(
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

    slot.querySelectorAll<HTMLButtonElement>("[data-pool-mode]").forEach((button) => {
      button.addEventListener("click", () => {
        const mode = button.dataset.poolMode as PoolMode | undefined;
        if (mode !== "dream-weave" && mode !== "deep-rem") return;
        this.callbacks?.onClickSound?.();
        this.state = {
          ...this.state,
          poolMode: mode,
          fullMemories: mode === "deep-rem" ? Boolean(this.state.fullMemories) : false,
        };
        this.render();
      });
    });

    slot
      .querySelector<HTMLButtonElement>('[data-action="toggle-full-memories"]')
      ?.addEventListener("click", () => {
        if (this.state.poolMode !== "deep-rem") return;
        this.callbacks?.onClickSound?.();
        this.state = {
          ...this.state,
          fullMemories: !this.state.fullMemories,
        };
        this.render();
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
        const cfgToRun: ExpansionConfig = {
          ...this.state,
          fullMemories: this.state.poolMode === "deep-rem" && Boolean(this.state.fullMemories),
        };
        const rng = this.rng ?? createRandom();
        const sampled = sampleExpansionMemories(rng, cfgToRun.poolMode, cfgToRun.fullMemories);
        this.callbacks?.onBegin(cfgToRun, sampled);
      });
  }
}
