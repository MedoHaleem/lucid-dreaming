import { isBreachCard, LUCIDITY_DEPTHS, LUCIDITY_DIAL_REF } from "../game/expansion";
import type { DreamSnapshot, ExpansionSnapshot } from "../game/types";
import { cardArtUrl, cardBackUrl } from "./card-art";
import { escapeHtml } from "./dom";
import { depthSummaryFor } from "./expansion-config";

export interface LucidityDepthEntry {
  readonly depth: number;
  readonly numeral?: string;
  readonly name: string;
  readonly summary: string;
  readonly modeBTerrors: number;
}

export function formatDepthNumeral(depth: number): string {
  return LUCIDITY_DEPTHS.find((entry) => entry.depth === depth)?.numeral ?? String(depth);
}

/** Breach and fatigue reminder with this run's own limits. */
function limitsReminder(exp: ExpansionSnapshot): string {
  const breach =
    exp.breachLimit === "all"
      ? "every dark card left in the Locked Room breaches into memory"
      : `up to ${exp.breachLimit} highest-value dark cards left in the Locked Room breach into memory`;
  const fatigue =
    exp.darkPlaceFatigueLimit === "all"
      ? "every dark location's first arrival"
      : exp.darkPlaceFatigueLimit === 1
        ? "the first dark location this run"
        : `the first ${exp.darkPlaceFatigueLimit} dark locations this run`;
  return `Depth II+: at waking, ${breach}. Dark-Place Fatigue: ${fatigue}.`;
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
  /** The phone pop-up's Close button; the owner decides what closing means. */
  onClose: (() => void) | null = null;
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
    this.syncFaces();
    this.card.appendChild(this.inner);
    this.dock.appendChild(this.card);
    // Phones open the dial from the menu as a pop-up, so it needs a way out.
    const close = document.createElement("button");
    close.type = "button";
    close.className = "lucidity-dial-dock__close";
    close.textContent = "Close";
    close.addEventListener("click", () => this.onClose?.());
    this.dock.appendChild(close);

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
    const hadFocus = this.card.contains(document.activeElement);
    this.syncFaces();
    if (hadFocus) this.focusFlipButton();
  }

  /** Only the visible side may be reached by Tab, pointer or screen reader. */
  private syncFaces(): void {
    for (const [face, hidden] of [
      [this.frontFace, this.flipped],
      [this.backFace, !this.flipped],
    ] as const) {
      face.toggleAttribute("inert", hidden);
      if (hidden) face.setAttribute("aria-hidden", "true");
      else face.removeAttribute("aria-hidden");
    }
  }

  private focusFlipButton(): void {
    (this.flipped ? this.backFace : this.frontFace)
      .querySelector<HTMLButtonElement>('[data-action="flip-dial"]')
      ?.focus({ preventScroll: true });
  }

  hide(): void {
    this.dock.hidden = true;
    this.flipped = false;
    this.lastSig = "";
    this.card.classList.remove("is-flipped");
    this.card.dataset.side = "front";
    this.syncFaces();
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

    // Face-down cards stay a secret: only their number is public.
    const lockedCards = snapshot.zones.lockedRoom.flatMap((id) => snapshot.cards[id] ?? []);
    const lockedHiddenCount = lockedCards.filter((card) => !card.seen).length;
    const lockedDarkCount = lockedCards.filter((card) => card.seen && isBreachCard(card)).length;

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
      exp.edition,
      exp.depth,
      exp.depthName,
      exp.bossId ?? "",
      exp.bossName ?? "",
      exp.ranLastScene ? 1 : 0,
      exp.runBlocked ? 1 : 0,
      exp.breachActive ? 1 : 0,
      lockedDarkCount,
      lockedHiddenCount,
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
    const hadFocus = this.card.contains(document.activeElement);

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
                `<li><b>${escapeHtml(`Depth ${formatDepthNumeral(entry.depth)}`)} (${escapeHtml(entry.name)}):</b> ${escapeHtml(depthSummaryFor(entry, exp.edition))}</li>`,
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
    const runLocked = exp.runBlocked === true;
    const lockedHidden = lockedHiddenCount > 0 ? ` · ${lockedHiddenCount} face-down` : "";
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
            ? `Breached · ${lockedDarkCount} dark left face-up${lockedHidden}`
            : lockedDarkCount > 0
              ? `At risk · ${lockedDarkCount} dark face-up${lockedHidden}`
              : lockedHiddenCount > 0
                ? `Unknown · 0 dark face-up${lockedHidden}`
                : "Clear · 0 dark locked"
      }</span></div>` +
      `<div class="lucidity-dial__stat${runLocked ? " lucidity-dial__stat--alert" : ""}">` +
      '<span class="lucidity-dial__stat-label">Run Tracker</span>' +
      `<span class="lucidity-dial__stat-value">${
        runLocked
          ? "Blocked (ran last scene)"
          : exp.ranLastScene
            ? `Ran last scene (${exp.depth >= 3 ? "rule lifted here" : "ok < Depth III"})`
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
      `${escapeHtml(limitsReminder(exp))} Depth III+: before unupgraded Collapse, the single highest-value surviving enemy resolves its dark effect — Reshape bypasses this. Fear crumbles on appearance ${exp.fearCrumbleAt}; upgrades earned ${exp.upgradesEarned}/${exp.upgradeCap}.` +
      "</div>" +
      "</div>";
    if (hadFocus) this.focusFlipButton();
  }
}
