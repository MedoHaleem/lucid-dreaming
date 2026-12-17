import { BRIGHT_MEMORIES, DARK_MEMORIES } from "../game/memories";
import type { MemoryRanks } from "../game/types";
import { cardArtUrl } from "./card-art";
import { escapeHtml } from "./dom";
import { cardSigilMarkup } from "./ornaments";
import { weightTierFor } from "./spec/layers/rituals.layer";

const HELP_HTML = `<details class="box"><summary>How to play</summary><ul>
<li>Each round a location fills with visions. Use up to 3 abilities, then end your turn.</li>
<li>A used ability turns sideways and rests for the next round.</li>
<li>Then dark cards act (highest first), each enemy still here pushes one ally back into the visions, and the rest goes to your memory.</li>
<li>A location lasts 2 rounds at most. Once the visions run out, that scene is the last.</li>
<li>YOUR WORST FEAR ends the dream if it reaches your memory. Get rid of it by your own hand to earn an upgrade.</li>
<li>On waking, +5 goes to the side with more in each of three contests: allies or enemies, bright or dark memories, bright or dark places.</li>
<li>You win if bright beats dark. A tie means you wake unsure.</li></ul></details>`;

export class SetupScreen {
  private side: "b" | "d" = "b";
  private selected = new Map<number, number>();
  private bright: number[] | null = null;
  private dark: number[] | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly onStart: (ranks: MemoryRanks) => void,
    private readonly onClickSound?: () => void,
  ) {}

  showIntro(): void {
    this.side = "b";
    this.selected.clear();
    this.bright = null;
    this.dark = null;
    this.root.innerHTML =
      '<section class="setup setup-intro">' +
      '<div class="intro-copy">' +
      '<div class="title-halo" aria-hidden="true"><i></i><i></i><i></i><b></b></div>' +
      '<p class="eyebrow">A solo card game of starlight &amp; shadow</p>' +
      `<h1>Lucid Dreaming</h1>` +
      `<p class="lede">A solo card game. Wake with more bright than dark in your memory.</p>` +
      `<p class="mute setup-note">Before you fall asleep, you decide how much each memory weighs. Think about which ones matter most to you.</p>` +
      `<div class="row setup-actions"><button type="button" class="go" data-action="begin">Begin a new dream</button></div>` +
      "</div>" +
      HELP_HTML +
      "</section>";
    this.root.querySelector<HTMLButtonElement>('[data-action="begin"]')?.addEventListener("click", () => {
      this.onClickSound?.();
      this.selected.clear();
      this.bright = null;
      this.dark = null;
      this.rank("b");
    });
  }

  private rank(side: "b" | "d"): void {
    this.side = side;
    this.selected.clear();
    this.drawRank();
    window.scrollTo(0, 0);
  }

  private drawRank(): void {
    const list = this.side === "b" ? BRIGHT_MEMORIES : DARK_MEMORIES;
    const selectedCount = this.selected.size;
    this.root.innerHTML =
      `<section class="setup setup-rank setup-rank--${this.side}">` +
      '<header class="rank-head">' +
      `<p class="eyebrow">Before you sleep · ${this.side === "b" ? "bright memories" : "dark memories"}</p>` +
      `<h2>${this.side === "b" ? "Your bright memories" : "Your dark memories"}</h2>` +
      `<p class="rank-note">Tap them in order, from the one that weighs <b>least</b> (1) to the one that weighs <b>most</b> (10). Tap a numbered card to take its number back.</p>` +
      "</header>" +
      `<div class="grid">${list
        .map((memory, index) => {
          const art = cardArtUrl(`${this.side === "b" ? "bmem" : "dmem"}:${index}`);
          const artMarkup = art
            ? `<img class="rk-art" src="${escapeHtml(art)}" alt="" draggable="false">`
            : "";
          const rank = this.selected.get(index);
          const tier = weightTierFor(rank);
          const tierAttr = tier ? ` data-weight-tier="${tier}"` : "";
          const motif = cardSigilMarkup(this.side === "b" ? "sun" : "crescent");
          const state = rank === undefined ? "Tap to rank" : `Weight ${rank} of 10`;
          return (
            `<button type="button" class="rk ${this.side}" data-rank-index="${index}"${tierAttr} aria-label="${escapeHtml(memory)}. ${state}.">` +
            artMarkup +
            '<span class="rk-shade" aria-hidden="true"></span>' +
            `<span class="rk-sigil" aria-hidden="true">${motif}</span>` +
            `<span class="v"${tierAttr}>${rank ?? "·"}</span>` +
            `<span class="rk-body"><span class="rk-nm">${escapeHtml(memory)}</span><span class="rk-state">${state}</span></span>` +
            "</button>"
          );
        })
        .join("")}</div>` +
      `<div class="row setup-actions"><button type="button" class="go" data-action="done" ${selectedCount < 10 ? "disabled" : ""}>` +
      `${this.side === "b" ? "Next: dark memories" : "Fall asleep"}</button>` +
      `<button type="button" class="ghost" data-action="clear">Clear weights</button></div>` +
      "</section>";

    this.root.querySelectorAll<HTMLButtonElement>("[data-rank-index]").forEach((button) => {
      const index = Number(button.dataset.rankIndex);
      button.addEventListener("click", () => {
        this.onClickSound?.();
        this.tapRank(index);
      });
    });
    this.root.querySelector<HTMLButtonElement>('[data-action="done"]')?.addEventListener("click", () => {
      this.onClickSound?.();
      this.doneRank();
    });
    this.root.querySelector<HTMLButtonElement>('[data-action="clear"]')?.addEventListener("click", () => {
      this.onClickSound?.();
      this.selected.clear();
      this.drawRank();
    });
  }

  private tapRank(index: number): void {
    if (this.selected.has(index)) {
      this.selected.delete(index);
    } else {
      const used = new Set(this.selected.values());
      let value = 1;
      while (used.has(value)) value += 1;
      this.selected.set(index, value);
    }
    this.drawRank();
  }

  private doneRank(): void {
    if (this.selected.size < 10) return;
    const list = this.side === "b" ? BRIGHT_MEMORIES : DARK_MEMORIES;
    const values = list.map((_, index) => this.selected.get(index));
    if (values.some((value) => value === undefined)) return;
    const complete = values as number[];
    if (this.side === "b") {
      this.bright = complete;
      this.rank("d");
    } else {
      this.dark = complete;
      if (this.bright) this.onStart({ bright: this.bright, dark: this.dark });
    }
  }
}
