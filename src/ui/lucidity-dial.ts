import { isBreachCard, LUCIDITY_DEPTHS, LUCIDITY_DIAL_REF } from "../game/expansion";
import type { DreamSnapshot } from "../game/types";
import { cardArtUrl, cardBackUrl } from "./card-art";
import { escapeHtml } from "./dom";

export interface LucidityDepthEntry {
  readonly depth: number;
  readonly numeral?: string;
  readonly name: string;
  readonly summary: string;
}

export function formatDepthNumeral(depth: number): string {
  return LUCIDITY_DEPTHS.find((entry) => entry.depth === depth)?.numeral ?? String(depth);
}

/**
 * Double-sided collectible reference card for Shadows of the Subconscious.
 * Hidden completely during base mode runs.
 * - Side A: active Pool Mode, Lucidity Depth 0–V cumulative rules, and Boss archetype.
 * - Side B: live Breach status, `ranLastScene` tracker, Night Terror count,
 *   and Post-Dark Collapse reminder.
 */
export class LucidityDial {
  readonly dock: HTMLElement;
  readonly card: HTMLDivElement;
  private readonly inner: HTMLDivElement;
  private readonly frontFace: HTMLDivElement;
  private readonly backFace: HTMLDivElement;
  private flipped = false;
  private lastSig = "";
  private depths: readonly LucidityDepthEntry[];

  constructor(depths: readonly LucidityDepthEntry[] = LUCIDITY_DEPTHS) {
    this.depths = depths;
    this.dock = document.createElement("aside");
    this.dock.id = "lucidity-dial-dock";
    this.dock.className = "lucidity-dial-dock";
    this.dock.hidden = true;
    this.dock.setAttribute("aria-label", "The Lucidity Dial reference card");

    this.card = document.createElement("div");
    this.card.id = "lucidity-dial";
    this.card.className = "lucidity-dial";
    this.card.dataset.side = "front";

    this.inner = document.createElement("div");
    this.inner.className = "lucidity-dial__inner";

    this.frontFace = document.createElement("div");
    this.frontFace.className = "lucidity-dial__face lucidity-dial__face--front";

    this.backFace = document.createElement("div");
    this.backFace.className = "lucidity-dial__face lucidity-dial__face--back is-exp-back";

    this.inner.append(this.frontFace, this.backFace);
    this.card.appendChild(this.inner);
    this.dock.appendChild(this.card);

    this.card.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-action="flip-dial"]')) {
        this.flip();
      }
    });
  }

  get isFlipped(): boolean {
    return this.flipped;
  }

  setDepthMetadata(depths: readonly LucidityDepthEntry[]): void {
    this.depths = depths;
    this.lastSig = "";
  }

  mount(parent: HTMLElement): void {
    if (!parent.contains(this.dock)) {
      parent.appendChild(this.dock);
    }
  }

  flip(): void {
    this.flipped = !this.flipped;
    this.card.classList.toggle("is-flipped", this.flipped);
    this.card.dataset.side = this.flipped ? "back" : "front";
    this.card.querySelectorAll<HTMLButtonElement>('[data-action="flip-dial"]').forEach((btn) => {
      btn.setAttribute("aria-pressed", String(this.flipped));
    });
  }

  hide(): void {
    this.dock.hidden = true;
    this.flipped = false;
    this.lastSig = "";
    this.card.classList.remove("is-flipped");
    this.card.dataset.side = "front";
  }

  destroy(): void {
    this.dock.remove();
  }

  update(snapshot: DreamSnapshot | null): void {
    const exp = snapshot?.expansion;
    if (!snapshot || !exp) {
      this.hide();
      return;
    }

    this.dock.hidden = false;

    const lockedDarkCount = snapshot.zones.lockedRoom.reduce((count, id) => {
      const card = snapshot.cards[id];
      return card && isBreachCard(card) ? count + 1 : count;
    }, 0);

    let terrorTotal = 0;
    let terrorInScene = 0;
    let terrorInMemory = 0;
    let pacifiedTerrors = 0;
    for (const [id, card] of Object.entries(snapshot.cards)) {
      if (card.kind !== "terror") continue;
      const inScene = snapshot.zones.scene.includes(id);
      const inMemory = snapshot.zones.memory.includes(id);
      if (
        snapshot.zones.visions.includes(id) ||
        inScene ||
        inMemory ||
        snapshot.zones.lockedRoom.includes(id)
      ) {
        terrorTotal += 1;
      }
      if (inScene) terrorInScene += 1;
      if (inMemory) terrorInMemory += 1;
      if (card.altered.pacified && (inScene || inMemory)) pacifiedTerrors += 1;
    }

    const sig = [
      exp.poolMode,
      exp.depth,
      exp.depthName,
      exp.bossId ?? "",
      exp.bossName ?? "",
      exp.ranLastScene ? 1 : 0,
      exp.breachActive ? 1 : 0,
      lockedDarkCount,
      terrorTotal,
      terrorInScene,
      terrorInMemory,
      pacifiedTerrors,
      exp.fullMemories ? 1 : 0,
      exp.memoryCount,
      exp.upgradesEarned,
      exp.upgradeCap,
      exp.fearCrumbleAt,
      exp.darkPlaceFatigueUsed ? 1 : 0,
      exp.darkPlaceFatigueCount,
      String(exp.darkPlaceFatigueLimit),
      String(exp.breachLimit),
      this.depths.length,
    ].join("|");

    if (sig === this.lastSig) return;
    this.lastSig = sig;

    const depthLabel = `Depth ${formatDepthNumeral(exp.depth)}`;
    const poolLabel =
      exp.poolMode === "deep-rem" ? "Deep REM Marathon" : "Dream-Weave Draft";
    const activeRules = this.depths.filter((entry) => entry.depth <= exp.depth);
    const frontArt = cardArtUrl("dial:lucidity");
    const backArt = cardBackUrl("location", true);

    const rulesMarkup =
      activeRules.length > 0
        ? `<ul class="lucidity-dial__rules">${activeRules
            .map(
              (entry) =>
                `<li><b>${escapeHtml(`Depth ${formatDepthNumeral(entry.depth)}`)} (${escapeHtml(entry.name)}):</b> ${escapeHtml(entry.summary)}</li>`,
            )
            .join("")}</ul>`
        : `<p class="lucidity-dial__reminder">${escapeHtml(exp.depthName)}</p>`;

    this.frontFace.innerHTML =
      (frontArt
        ? `<img class="lucidity-dial__art" src="${escapeHtml(frontArt)}" alt="" draggable="false">`
        : "") +
      '<div class="lucidity-dial__content">' +
      '<div class="lucidity-dial__head">' +
      `<div><div class="lucidity-dial__eyebrow">Reference · Side A · ${escapeHtml(LUCIDITY_DIAL_REF.name)}</div>` +
      '<div class="lucidity-dial__title">The Lucidity Dial</div></div>' +
      `<button type="button" class="lucidity-dial__flip" data-action="flip-dial" aria-pressed="${this.flipped}" aria-label="Flip the Lucidity Dial to live status">Side B ↻</button>` +
      "</div>" +
      `<p class="lucidity-dial__caption">${escapeHtml(LUCIDITY_DIAL_REF.text)}</p>` +
      '<div class="lucidity-dial__meta">' +
      `<span class="lucidity-dial__chip">${escapeHtml(poolLabel)}</span>` +
      `<span class="lucidity-dial__chip">${escapeHtml(depthLabel)} · ${escapeHtml(exp.depthName)}</span>` +
      (exp.fullMemories
        ? exp.memoryCount === 20
          ? '<span class="lucidity-dial__chip">20+20 Uncut · two 1–10 sets</span>' +
            '<span class="lucidity-dial__chip">Uncut ranks: 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10 (sum 110)</span>'
          : '<span class="lucidity-dial__chip">15+15 Extended · rank multiset</span>' +
            '<span class="lucidity-dial__chip">Uncut ranks: 1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10 (sum 83 · Quick-Start: 1–10, 2, 4, 5, 8, 9)</span>'
        : "") +
      (exp.bossName
        ? `<span class="lucidity-dial__chip lucidity-dial__chip--boss">Boss: ${escapeHtml(exp.bossName)}</span>`
        : "") +
      `<span class="lucidity-dial__chip">Fear: crumbles on appearance ${exp.fearCrumbleAt} · upgrades ${exp.upgradesEarned}/${exp.upgradeCap}</span>` +
      "</div>" +
      rulesMarkup +
      "</div>";

    const breachAlert = exp.breachActive || (exp.depth >= 2 && lockedDarkCount > 0);
    const runLocked = exp.depth >= 3 && exp.ranLastScene;
    const collapseActive = exp.depth >= 3;

    this.backFace.innerHTML =
      (backArt
        ? `<img class="lucidity-dial__art" src="${escapeHtml(backArt)}" alt="" draggable="false">`
        : "") +
      '<div class="lucidity-dial__content">' +
      '<div class="lucidity-dial__head">' +
      '<div><div class="lucidity-dial__eyebrow">Reference · Side B</div>' +
      '<div class="lucidity-dial__title">Subconscious Status</div></div>' +
      `<button type="button" class="lucidity-dial__flip" data-action="flip-dial" aria-pressed="${this.flipped}" aria-label="Flip the Lucidity Dial to depth rules">Side A ↻</button>` +
      "</div>" +
      '<div class="lucidity-dial__stats">' +
      `<div class="lucidity-dial__stat${breachAlert ? " lucidity-dial__stat--alert" : ""}">` +
      '<span class="lucidity-dial__stat-label">Waking Dark Breach</span>' +
      `<span class="lucidity-dial__stat-value">${
        exp.depth < 2
          ? "Inactive (Depth II+)"
          : exp.breachActive
            ? `Breached · ${lockedDarkCount} dark left`
            : lockedDarkCount > 0
              ? `At risk · ${
                  exp.breachLimit === "all"
                    ? lockedDarkCount
                    : Math.min(exp.breachLimit, lockedDarkCount)
                } of ${lockedDarkCount} dark locked`
              : "Clear · 0 dark locked"
      }</span></div>` +
      `<div class="lucidity-dial__stat${runLocked ? " lucidity-dial__stat--alert" : ""}">` +
      '<span class="lucidity-dial__stat-label">Run Tracker</span>' +
      `<span class="lucidity-dial__stat-value">${
        runLocked
          ? "Blocked (ran last scene)"
          : exp.ranLastScene
            ? "Ran last scene (ok < Depth III)"
            : "Run available"
      }</span></div>` +
      `<div class="lucidity-dial__stat${terrorInScene > 0 ? " lucidity-dial__stat--alert" : ""}">` +
      '<span class="lucidity-dial__stat-label">Night Terrors</span>' +
      `<span class="lucidity-dial__stat-value">${terrorTotal} active (${terrorInScene} scene · ${terrorInMemory} mem${
        pacifiedTerrors > 0 ? ` · ${pacifiedTerrors} pacified` : ""
      })</span></div>` +
      `<div class="lucidity-dial__stat${collapseActive ? " lucidity-dial__stat--alert" : ""}">` +
      '<span class="lucidity-dial__stat-label">Post-Dark Collapse</span>' +
      `<span class="lucidity-dial__stat-value">${collapseActive ? "Active · highest enemy acts first" : "Inactive (Depth III+)"}</span></div>` +
      "</div>" +
      '<div class="lucidity-dial__reminder">' +
      `Depth II+: at waking, up to two highest-value dark cards left in the Locked Room breach into memory (every dark card at Depth V). Dark-Place Fatigue: first dark location this run (every dark location's first arrival at Depth V). Depth III+: before unupgraded Collapse, the single highest-value surviving enemy resolves its dark effect — Reshape bypasses this. Fear crumbles on appearance ${exp.fearCrumbleAt}; upgrades earned ${exp.upgradesEarned}/${exp.upgradeCap}.` +
      "</div>" +
      "</div>";
  }
}
