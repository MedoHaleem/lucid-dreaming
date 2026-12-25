import type { ChoiceOption, DreamSnapshot, JournalEntry } from "../game/types";
import { FEAR_DECIDES, wakingLines, wakingPortrait, type WakingStory } from "./campaign/waking-story";
import { isExpansionCard } from "./card-art";
import { cardBackElement, staticFaceElement } from "./card-face";
import {
  byId,
  escapeHtml,
  hideVeil,
  isTooSoon,
  prefersReducedMotion,
  prepareDialog,
  showVeil,
} from "./dom";
import { journalStampUrl } from "./journal-art";
import { livingLoopForCard, loadStudioManifest } from "./studio-assets";
import type { WakingPose } from "./spec/waking-ceremony";
import { isUpgradePromptTitle } from "./tutorial/prompts";
import { VOLUME_KINDS, type SoundSettings, type VolumeKind } from "./volume";

export interface OptionDialogSettings {
  cancelable: boolean;
  cancelLabel?: string;
  note?: string;
  /** Escape cancels, and an Enter still held from before presses nothing. */
  dismissible?: boolean;
  /** Start on the cancel button, when an option throws something away. */
  focusCancel?: boolean;
  /**
   * Tutorial / host gate consulted before an option (or the cancel button) can
   * resolve the dialog. Return false to keep the dialog open; the caller owns
   * any coach nudge. Omitted in non-tutorial flows.
   */
  guard?: (optionId: string | null) => boolean;
}

export interface EndDialogCallbacks {
  onDreamAgain?: () => void;
  onJournal(): void;
  /** Tutorial-tailored footer CTAs (ticket 04). Ignored unless variant === "tutorial". */
  onStartReal?: () => void;
  onReplayTutorial?: () => void;
  onMainMenu?: () => void;
  /** Campaign footer CTAs. Ignored unless variant === "campaign". */
  onReturnToTown?: () => void;
  /** Omitted when the dreamer woke at peace: there is nothing left to retry. */
  onRetryDream?: () => void;
  /** Offered after a lost dream to somebody who never played the tutorial. */
  onPractise?: () => void;
}

/** Optional presentation context for the ending sheet (T7 waking pose). */
export interface EndDialogOptions {
  wakingPose?: WakingPose;
  /** "tutorial" and "campaign" swap the footer for their own CTAs. */
  variant?: "standard" | "tutorial" | "campaign";
  /** A patient's dream tells its story first, with the score folded up under it. */
  story?: WakingStory;
}

export interface OptionsDialogSettings {
  sound: SoundSettings;
  onVolume(kind: VolumeKind, value: number): void;
  /** The player let go of a slider, so they can hear what they chose. */
  onVolumeSet(kind: VolumeKind): void;
  /** Turns the sound on or off and returns whether it is now muted. */
  onMute(): boolean;
  /** Folded pages under the sliders. */
  pages: readonly { title: string; html: string }[];
}

export interface SummaryDialogSettings {
  /**
   * Auto-dismiss after this many milliseconds (tutorial runs; 0 = immediately).
   * Omitted keeps the original "wait for Go on" behaviour.
   */
  autoDismissMs?: number;
  /** Optional typed entries aligned with `lines` for bespoke marginalia stamps. */
  entries?: readonly JournalEntry[];
}

function renderJournalEntries(
  entries: readonly JournalEntry[],
  options: { marks?: ReadonlySet<number>; size: 48 | 56; loading: "lazy" | "eager" },
): string {
  const { marks, size, loading } = options;
  return entries
    .map((entry, index) => {
      const sep = marks?.has(index) ? '<li class="sep">· · ·</li>' : "";
      const stamp = journalStampUrl(entry.kind);
      const img = stamp
        ? `<img class="j-stamp" src="${escapeHtml(stamp)}" alt="" aria-hidden="true" width="${size}" height="${size}" loading="${loading}" decoding="async" />`
        : "";
      return `${sep}<li class="j-entry">${img}<span>${escapeHtml(entry.text)}</span></li>`;
    })
    .join("");
}

export interface FanPickSettings {
  /** Tutorial gate for pick-mode fans: false keeps the fan open (and nudges). */
  guard?: (cardId: string) => boolean;
  note?: string;
}

export interface OrderDialogSettings {
  /** Defaults to true (the standard order sheet offers "Keep this order"). */
  cancelable?: boolean;
  /** Tutorial gate for order clicks: false keeps the card untoggled (and nudges). */
  guard?: (cardId: string) => boolean;
}

interface PendingDialog {
  abort(): void;
}

/**
 * The single promise-based dialog currently awaiting an answer. Non-promise
 * sheets (pile, preview, journal, ending) are not tracked: aborting simply
 * hides the veil, which removes them as well.
 */
let pendingDialog: PendingDialog | null = null;
let activePileCleanup: (() => void) | null = null;
let activeDismissibleClose: (() => void) | null = null;
let escapeDismissBound = false;
let journalTooltipCleanup: (() => void) | null = null;
let journalTooltipEl: HTMLDivElement | null = null;

function ensureJournalTooltip(): HTMLDivElement {
  if (!journalTooltipEl) {
    journalTooltipEl = document.createElement("div");
    journalTooltipEl.id = "journal-tooltip";
    journalTooltipEl.className = "journal-tooltip";
    journalTooltipEl.setAttribute("role", "tooltip");
    journalTooltipEl.hidden = true;
    journalTooltipEl.innerHTML =
      '<img class="journal-tooltip__img" alt="" width="192" height="192" />' +
      '<div class="journal-tooltip__name"></div>';
  }
  if (!journalTooltipEl.isConnected && typeof document !== "undefined" && document.body) {
    document.body.appendChild(journalTooltipEl);
  }
  return journalTooltipEl;
}

function hideJournalTooltip(): void {
  if (!journalTooltipEl) return;
  journalTooltipEl.hidden = true;
  journalTooltipEl.classList.remove("is-open");
}

function detachJournalTooltip(): void {
  const cleanup = journalTooltipCleanup;
  journalTooltipCleanup = null;
  cleanup?.();
  hideJournalTooltip();
}

function positionJournalTooltip(anchor: HTMLElement, tip: HTMLDivElement): void {
  const rect = anchor.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  const tipW = tipRect.width || 224;
  const tipH = tipRect.height || 260;
  const margin = 12;
  const gap = 10;

  let left = rect.left + rect.width / 2 - tipW / 2;
  left = Math.max(margin, Math.min(vw - tipW - margin, left));

  let top = rect.top - tipH - gap;
  let placement: "above" | "below" = "above";
  if (top < margin) {
    top = rect.bottom + gap;
    placement = "below";
  }
  top = Math.max(margin, Math.min(vh - tipH - margin, top));

  tip.dataset.placement = placement;
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function attachJournalTooltip(dialog: HTMLDivElement): void {
  detachJournalTooltip();
  let activeStamp: HTMLImageElement | null = null;

  const stampFrom = (target: EventTarget | null): HTMLImageElement | null => {
    if (!(target instanceof Element)) return null;
    const stamp = target.closest<HTMLImageElement>("img.j-stamp");
    return stamp && dialog.contains(stamp) ? stamp : null;
  };

  const showFor = (stamp: HTMLImageElement): void => {
    const label = stamp.closest("li.j-entry")?.querySelector("span")?.textContent?.trim() ?? "";
    const src = stamp.getAttribute("src") ?? stamp.src;
    if (!src) return;
    const tip = ensureJournalTooltip();
    const img = tip.querySelector<HTMLImageElement>(".journal-tooltip__img");
    const nameEl = tip.querySelector<HTMLElement>(".journal-tooltip__name");
    if (img) img.setAttribute("src", src);
    if (nameEl) nameEl.textContent = label;
    activeStamp = stamp;
    tip.hidden = false;
    positionJournalTooltip(stamp, tip);
    tip.classList.add("is-open");
  };

  const dismiss = (): void => {
    activeStamp = null;
    hideJournalTooltip();
  };

  const onPointerOver = (event: Event): void => {
    if ((event as PointerEvent).pointerType === "touch") return;
    const stamp = stampFrom(event.target);
    if (!stamp) return;
    showFor(stamp);
  };

  const onPointerOut = (event: Event): void => {
    if (!activeStamp) return;
    const next = (event as PointerEvent).relatedTarget;
    if (next instanceof Node && activeStamp.contains(next)) return;
    if (stampFrom(next) === activeStamp) return;
    dismiss();
  };

  dialog.addEventListener("pointerover", onPointerOver);
  dialog.addEventListener("pointerout", onPointerOut);
  dialog.addEventListener("pointerleave", dismiss);
  dialog.addEventListener("pointerdown", dismiss, { passive: true });
  window.addEventListener("scroll", dismiss, { passive: true, capture: true });
  window.addEventListener("resize", dismiss, { passive: true });
  window.addEventListener("blur", dismiss);

  journalTooltipCleanup = () => {
    activeStamp = null;
    dialog.removeEventListener("pointerover", onPointerOver);
    dialog.removeEventListener("pointerout", onPointerOut);
    dialog.removeEventListener("pointerleave", dismiss);
    dialog.removeEventListener("pointerdown", dismiss);
    window.removeEventListener("scroll", dismiss, { capture: true });
    window.removeEventListener("resize", dismiss);
    window.removeEventListener("blur", dismiss);
  };
}

function onDismissibleKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Escape" || !activeDismissibleClose) return;
  const veil = document.getElementById("veil");
  if (!veil || veil.hidden) {
    clearDismissibleClose();
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const close = activeDismissibleClose;
  clearDismissibleClose();
  close();
}

function setDismissibleClose(close: () => void): void {
  activeDismissibleClose = close;
  if (!escapeDismissBound && typeof document !== "undefined") {
    document.addEventListener("keydown", onDismissibleKeyDown);
    escapeDismissBound = true;
  }
}

function clearDismissibleClose(): void {
  activeDismissibleClose = null;
  if (escapeDismissBound && typeof document !== "undefined") {
    document.removeEventListener("keydown", onDismissibleKeyDown);
    escapeDismissBound = false;
  }
}

/** True while a promise-based choice/fan/order/summary dialog awaits an answer. */
export function hasPendingDialog(): boolean {
  return pendingDialog !== null;
}

function trackDialog(modal: PendingDialog): () => void {
  abortOpenDialog();
  pendingDialog = modal;
  return () => {
    if (pendingDialog === modal) pendingDialog = null;
  };
}

function prepareNewDialog(): HTMLDivElement {
  abortOpenDialog();
  return prepareDialog();
}

/**
 * Abort whichever promise-based dialog is open (`chooseOption`, a fan/order/
 * showCards sheet, or a summary). Resolves its promise with the cancelled
 * value, clears any auto-dismiss timer and hides the veil. Safe when none is
 * open. Used by BrowserHost.dispose() so an exited tutorial unwinds cleanly.
 */
export function abortOpenDialog(): void {
  clearDismissibleClose();
  detachJournalTooltip();
  const modal = pendingDialog;
  pendingDialog = null;
  const pileCleanup = activePileCleanup;
  activePileCleanup = null;
  try {
    modal?.abort();
  } finally {
    try {
      pileCleanup?.();
    } finally {
      hideVeil();
    }
  }
}

function ignoreHeldEnter(event: KeyboardEvent): void {
  if (event.key === "Enter" && event.repeat) event.preventDefault();
}

export function chooseOption(
  title: string,
  options: readonly ChoiceOption[],
  settings: OptionDialogSettings,
): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = prepareNewDialog();
    // Step 13's `.upgrade-modal` spotlight. prepareDialog() resets the class
    // before the next dialog, so tagging both upgrade titles always is safe.
    if (isUpgradePromptTitle(title)) {
      dialog.classList.add("upgrade-modal");
    }
    dialog.innerHTML = `<h2>${escapeHtml(title)}</h2>${settings.note ? `<p class="mute">${escapeHtml(settings.note)}</p>` : ""}`;

    let settled = false;
    let untrack: () => void = () => {};
    const finish = (optionId: string | null): void => {
      if (settled) return;
      settled = true;
      clearDismissibleClose();
      untrack();
      hideVeil();
      resolve(optionId);
    };
    const attempt = (optionId: string | null): void => {
      if (settled) return;
      if (settings.guard && !settings.guard(optionId)) return;
      finish(optionId);
    };
    const shownAt = performance.now();
    const press = (event: MouseEvent, optionId: string | null): void => {
      // The second half of a double click; a click from the keyboard has no detail.
      if (settings.dismissible && event.detail > 0 && isTooSoon(shownAt)) return;
      attempt(optionId);
    };

    for (const option of options) {
      const button = document.createElement("button");
      button.dataset.optionId = option.id;
      if (option.detail) {
        button.innerHTML = `<b>${escapeHtml(option.label)}</b><br><small>${escapeHtml(option.detail)}</small>`;
      } else {
        button.textContent = option.label;
      }
      button.addEventListener("click", (event) => press(event, option.id));
      dialog.appendChild(button);
    }

    if (settings.cancelable) {
      const cancel = document.createElement("button");
      cancel.className = "ghost dlg-cancel";
      cancel.textContent = settings.cancelLabel ?? "Cancel";
      cancel.addEventListener("click", (event) => press(event, null));
      dialog.appendChild(cancel);
    }

    untrack = trackDialog({ abort: () => finish(null) });
    if (settings.dismissible) {
      setDismissibleClose(() => attempt(null));
      dialog.querySelectorAll("button").forEach((button) => {
        button.addEventListener("keydown", ignoreHeldEnter);
      });
    }
    showVeil();
    dialog
      .querySelector<HTMLButtonElement>(settings.focusCancel ? ".dlg-cancel" : "button")
      ?.focus();
  });
}

type FanMode = "pick" | "order" | "acknowledge";
type FanResult = string | string[] | true | null;

function openFan(
  snapshot: DreamSnapshot,
  title: string,
  cardIds: readonly string[],
  mode: FanMode,
  cancelable: boolean,
  buttonLabel = "Done",
  note?: string,
  guard?: (cardId: string) => boolean,
): Promise<FanResult> {
  return new Promise((resolve) => {
    const dialog = prepareNewDialog();
    dialog.innerHTML =
      `<h2>${escapeHtml(title)}</h2>` +
      (note ? `<p class="mute">${escapeHtml(note)}</p>` : "") +
      '<div class="fanrow"></div><div class="row"></div>';
    const row = dialog.querySelector<HTMLDivElement>(".fanrow");
    const bar = dialog.querySelector<HTMLDivElement>(".row");
    if (!row || !bar) throw new Error("Fan dialog markup is incomplete");

    const chosen: string[] = [];
    let done: HTMLButtonElement | null = null;
    let settled = false;
    let untrack: () => void = () => {};
    const finish = (result: FanResult): void => {
      if (settled) return;
      settled = true;
      untrack();
      hideVeil();
      resolve(result);
    };

    for (const cardId of cardIds) {
      const wrapper = document.createElement("div");
      wrapper.className = "fanc";
      wrapper.appendChild(staticFaceElement(snapshot, cardId, 128));
      row.appendChild(wrapper);

      if (mode === "acknowledge") continue;
      wrapper.tabIndex = 0;
      wrapper.setAttribute("role", "button");
      wrapper.setAttribute("aria-label", `${mode === "pick" ? "Choose" : "Order"} ${snapshot.cards[cardId]?.name ?? "card"}`);
      if (mode === "order") wrapper.setAttribute("aria-pressed", "false");
      wrapper.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
          event.preventDefault();
          // A card has focus on open: a key still held from the last prompt must not pick it.
          if (!event.repeat) wrapper.click();
        }
      });
      wrapper.addEventListener("click", () => {
        if (mode === "pick") {
          if (guard && !guard(cardId)) return;
          finish(cardId);
          return;
        }
        // Order mode: a disallowed card click nudges (via guard) and leaves the
        // ordering unchanged; allowed cards toggle exactly as before.
        if (guard && !guard(cardId)) return;

        const existing = chosen.indexOf(cardId);
        if (existing >= 0) chosen.splice(existing, 1);
        else chosen.push(cardId);

        row.querySelectorAll(".badge").forEach((badge) => badge.remove());
        chosen.forEach((chosenId, index) => {
          const badge = document.createElement("span");
          badge.className = "badge";
          badge.textContent = String(index + 1);
          row.children[cardIds.indexOf(chosenId)]?.appendChild(badge);
        });
        row.querySelectorAll<HTMLElement>(".fanc").forEach((fan, index) => {
          fan.setAttribute("aria-pressed", String(chosen.includes(cardIds[index] ?? "")));
        });
        if (done) done.disabled = chosen.length < cardIds.length;
      });
    }

    if (mode === "order") {
      done = document.createElement("button");
      done.className = "go";
      done.textContent = "Done";
      done.disabled = true;
      done.addEventListener("click", () => {
        finish([...chosen]);
      });
      bar.appendChild(done);
    }

    if (mode === "acknowledge") {
      const confirm = document.createElement("button");
      confirm.className = "go";
      confirm.textContent = buttonLabel;
      confirm.addEventListener("click", () => {
        finish(true);
      });
      bar.appendChild(confirm);
    } else if (cancelable) {
      const cancel = document.createElement("button");
      cancel.className = "ghost";
      // Leaving the order sheet keeps the cards as they are; it does not undo the action.
      cancel.textContent = mode === "order" ? "Keep this order" : "Cancel";
      cancel.addEventListener("click", () => {
        finish(null);
      });
      bar.appendChild(cancel);
    }

    untrack = trackDialog({ abort: () => finish(null) });
    showVeil();
    const focusable =
      row.querySelector<HTMLElement>('.fanc[role="button"]') ??
      dialog.querySelector<HTMLElement>("button:not(:disabled)");
    focusable?.focus();
  });
}

export async function pickFromFan(
  snapshot: DreamSnapshot,
  title: string,
  cardIds: readonly string[],
  cancelable: boolean,
  settings: FanPickSettings = {},
): Promise<string | null> {
  const result = await openFan(
    snapshot,
    title,
    cardIds,
    "pick",
    cancelable,
    "Done",
    settings.note,
    settings.guard,
  );
  return typeof result === "string" ? result : null;
}

export async function orderCards(
  snapshot: DreamSnapshot,
  title: string,
  cardIds: readonly string[],
  settings: OrderDialogSettings = {},
): Promise<string[] | null> {
  const result = await openFan(
    snapshot,
    title,
    cardIds,
    "order",
    settings.cancelable ?? true,
    "Done",
    undefined,
    settings.guard,
  );
  return Array.isArray(result) ? result : null;
}

export async function showCards(
  snapshot: DreamSnapshot,
  title: string,
  cardIds: readonly string[],
  buttonLabel: string,
  note?: string,
): Promise<void> {
  await openFan(snapshot, title, cardIds, "acknowledge", false, buttonLabel, note);
}

export function showSummary(
  lines: readonly string[],
  settings: SummaryDialogSettings = {},
): Promise<void> {
  return new Promise((resolve) => {
    const dialog = prepareNewDialog();
    dialog.classList.add("paper", "paper-summary");
    const listHtml =
      settings.entries && settings.entries.length === lines.length
        ? renderJournalEntries(settings.entries, { size: 56, loading: "eager" })
        : lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("");
    dialog.innerHTML =
      `<h2>The dream, as you remember it</h2>` +
      `<ul>${listHtml}</ul>` +
      '<div class="row"><button type="button" class="go" data-action="continue">Go on</button></div>';
    const button = dialog.querySelector<HTMLButtonElement>('[data-action="continue"]');
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let untrack: () => void = () => {};
    const finish = (): void => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      detachJournalTooltip();
      untrack();
      hideVeil();
      resolve();
    };
    button?.addEventListener("click", finish);
    const auto = settings.autoDismissMs;
    if (auto !== undefined && auto <= 0) {
      // Tutorial fast path: settle immediately, no user click and no timer.
      finish();
      return;
    }
    untrack = trackDialog({ abort: finish });
    attachJournalTooltip(dialog);
    showVeil();
    button?.focus();
    if (auto !== undefined) timer = setTimeout(finish, auto);
  });
}

const VOLUME_NAMES: Record<VolumeKind, string> = { music: "Music", ambience: "Ambience", effects: "Effects" };

/** Sound, the rules and who made what. Resolves when it is closed. */
export function showOptions(settings: OptionsDialogSettings): Promise<void> {
  return new Promise((resolve) => {
    const dialog = prepareNewDialog();
    dialog.classList.add("options");
    dialog.innerHTML =
      "<h2>Options</h2>" +
      '<button type="button" data-action="mute"></button>' +
      VOLUME_KINDS.map((kind) => {
        const percent = Math.round(settings.sound.volumes[kind] * 100);
        return (
          `<label class="options__volume"><span>${VOLUME_NAMES[kind]}</span>` +
          `<input type="range" min="0" max="100" step="5" value="${percent}" data-volume="${kind}">` +
          `<output>${percent}%</output></label>`
        );
      }).join("") +
      settings.pages
        .map(({ title, html }) => `<details name="options"><summary>${escapeHtml(title)}</summary>${html}</details>`)
        .join("") +
      '<button type="button" class="ghost dlg-close" data-action="close">Close</button>';

    let open = true;
    const finish = (): void => {
      if (!open) return;
      open = false;
      clearDismissibleClose();
      untrack();
      hideVeil();
      resolve();
    };
    const mute = dialog.querySelector<HTMLButtonElement>('[data-action="mute"]')!;
    const showMuted = (muted: boolean): void => {
      mute.textContent = muted ? "Sound: Muted" : "Sound: On";
      mute.setAttribute("aria-pressed", String(muted));
    };
    showMuted(settings.sound.muted);
    mute.addEventListener("click", () => showMuted(settings.onMute()));
    for (const slider of dialog.querySelectorAll<HTMLInputElement>("[data-volume]")) {
      const kind = slider.dataset.volume as VolumeKind;
      slider.addEventListener("input", () => {
        slider.nextElementSibling!.textContent = `${slider.value}%`;
        settings.onVolume(kind, Number(slider.value) / 100);
      });
      slider.addEventListener("change", () => settings.onVolumeSet(kind));
    }
    dialog.querySelector('[data-action="close"]')!.addEventListener("click", finish);
    const untrack = trackDialog({ abort: finish });
    setDismissibleClose(finish);
    showVeil();
    mute.focus();
  });
}

export function showPile(
  snapshot: DreamSnapshot,
  zone: "banished" | "lockedRoom",
  callbacks?: {
    onClose?: () => void;
    /** What the pile lets the player do, e.g. opening the locked room. */
    action?: { label: string; note: string; disabled: boolean; run: () => void };
  },
): void {
  const dialog = prepareNewDialog();
  dialog.style.maxWidth = "980px";
  dialog.classList.add("pile-modal");
  // Face-down cards say nothing, so phones show them small and in one row.
  const backWidth = document.getElementById("wrap")?.dataset.board === "phone" ? 64 : 150;
  const action = callbacks?.action;
  const title = zone === "banished" ? "Banished cards" : "The locked room";
  const note = zone === "lockedRoom" ? "Face-down cards are still hidden from you." : "";
  dialog.innerHTML =
    `<h2>${escapeHtml(title)}</h2>` +
    (note ? `<p class="mute">${escapeHtml(note)}</p>` : "") +
    '<div class="fanrow"></div>' +
    (action
      ? `<p class="pile-action-note">${escapeHtml(action.note)}</p>` +
        `<button type="button" class="go" data-action="pile"${action.disabled ? " disabled" : ""}>${escapeHtml(action.label)}</button>`
      : "") +
    '<button type="button" class="ghost dlg-close" data-action="close">Close</button>';
  const row = dialog.querySelector<HTMLDivElement>(".fanrow");
  if (!row) throw new Error("Pile dialog is missing its fan row");

  const ids = zone === "banished" ? snapshot.zones.banished : snapshot.zones.lockedRoom;
  for (const cardId of ids) {
    const card = snapshot.cards[cardId];
    if (!card) continue;
    if (zone === "lockedRoom" && !card.seen) {
      row.appendChild(cardBackElement(backWidth, isExpansionCard(card, cardId)));
    } else {
      row.appendChild(staticFaceElement(snapshot, cardId, card.kind === "loc" ? 250 : 150));
    }
  }

  let closed = false;
  const runOnClose = () => {
    if (closed) return;
    closed = true;
    if (activePileCleanup === runOnClose) activePileCleanup = null;
    callbacks?.onClose?.();
  };
  activePileCleanup = runOnClose;

  const dismiss = () => {
    clearDismissibleClose();
    hideVeil();
    runOnClose();
  };
  const close = dialog.querySelector<HTMLButtonElement>('[data-action="close"]');
  close?.addEventListener("click", dismiss);
  if (action) {
    dialog.querySelector('[data-action="pile"]')?.addEventListener("click", () => {
      dismiss();
      action.run();
    });
  }
  setDismissibleClose(dismiss);
  showVeil();
  close?.focus();
}

export function showCardPreview(snapshot: DreamSnapshot, cardId: string): void {
  const card = snapshot.cards[cardId];
  if (!card) return;
  const dialog = prepareNewDialog();
  dialog.innerHTML = '<div class="fanrow"></div><button type="button" class="ghost dlg-close" data-action="close">Close</button>';
  const row = dialog.querySelector<HTMLDivElement>(".fanrow");
  const faceEl = staticFaceElement(snapshot, cardId, card.kind === "loc" ? 480 : 300);
  row?.appendChild(faceEl);
  if (!prefersReducedMotion()) {
    void loadStudioManifest().then((manifest) => {
      if (!faceEl.isConnected || byId("veil").hidden) return;
      const loop = livingLoopForCard(manifest, cardId, {
        faceUp: true,
        onStage: true,
        inspected: true,
      });
      const front = faceEl.querySelector<HTMLElement>(".f");
      if (!loop || !front || front.querySelector("video.living-art")) return;
      const video = document.createElement("video");
      video.className = "living-art";
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.setAttribute("aria-hidden", "true");
      video.src = loop.url;
      const art = front.querySelector("img.art");
      if (art) art.insertAdjacentElement("afterend", video);
      else front.prepend(video);
      void video.play?.()?.catch(() => {});
    });
  }
  const dismiss = () => {
    clearDismissibleClose();
    hideVeil();
  };
  const close = dialog.querySelector<HTMLButtonElement>('[data-action="close"]');
  close?.addEventListener("click", dismiss);
  setDismissibleClose(dismiss);
  showVeil();
  close?.focus();
}

export function showJournal(snapshot: DreamSnapshot, onClose: () => void): void {
  const dialog = prepareNewDialog();
  dialog.classList.add("paper");
  const marked = new Set(snapshot.marks);
  const entries =
    Array.isArray(snapshot.journal) && snapshot.journal.length === snapshot.log.length
      ? snapshot.journal
      : null;
  const listHtml = entries
    ? renderJournalEntries(entries, { marks: marked, size: 48, loading: "lazy" })
    : snapshot.log
        .map(
          (line, index) =>
            (marked.has(index) ? '<li class="sep">· · ·</li>' : "") +
            `<li>${escapeHtml(line)}</li>`,
        )
        .join("");
  dialog.innerHTML =
    `<h2>Dream journal</h2><ul>${listHtml}</ul><div class="row"><button type="button" data-action="close">Close</button></div>`;
  attachJournalTooltip(dialog);
  const dismiss = () => {
    clearDismissibleClose();
    detachJournalTooltip();
    hideVeil();
    onClose();
  };
  const close = dialog.querySelector<HTMLButtonElement>('[data-action="close"]');
  close?.addEventListener("click", dismiss);
  setDismissibleClose(dismiss);
  showVeil();
  close?.focus();
}

export function showEnd(
  snapshot: DreamSnapshot,
  callbacks: EndDialogCallbacks,
  options: EndDialogOptions = {},
): void {
  const tutorial = options.variant === "tutorial";
  const campaign = options.variant === "campaign";
  const dialog = prepareNewDialog();
  if (options.wakingPose) dialog.dataset.wakingPose = options.wakingPose;
  else delete dialog.dataset.wakingPose;
  const score = snapshot.score;
  const memory = snapshot.zones.memory
    .map((cardId) => snapshot.cards[cardId])
    .filter((card): card is NonNullable<typeof card> => Boolean(card));
  const why = snapshot.outcome?.why ?? "";
  const totals = `Bright ${score.bright}, dark ${score.dark}`;
  const contests = `<ul>${score.bonusLines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`;
  const carriedBack = `<ul>${memory.map((card) => `<li>${escapeHtml(card.name)} · ${card.v}</li>`).join("")}</ul>`;
  const { story } = options;
  if (story) {
    // Focus goes to the button under it, so a screen reader hears the story as the dialog's description.
    dialog.classList.add("waking");
    dialog.setAttribute("aria-labelledby", "waking-title");
    dialog.setAttribute("aria-describedby", "waking-story");
  }
  dialog.innerHTML =
    (story
      ? wakingPortrait(story) +
        '<div class="waking__body">' +
        `<h2 id="waking-title">${escapeHtml(score.title)}</h2>` +
        `<div class="waking__story" id="waking-story"><p class="end-note">${escapeHtml(story.note)}</p>` +
        `${wakingLines(story.waking, why).map((line) => `<p>${escapeHtml(line)}</p>`).join("")}</div>` +
        `<details><summary>${totals}</summary>${contests}<h3>What you carried back</h3>${carriedBack}</details>`
      : `<h2>${escapeHtml(score.title)}</h2>` +
        `<p>${escapeHtml(snapshot.outcome?.byFear ? `${why} ${FEAR_DECIDES}` : why)}</p>` +
        `<p>${totals}.</p>` +
        contests +
        `<details><summary>What you carried back</summary>${carriedBack}</details>`) +
    (tutorial
      ? '<div class="row">' +
        '<button type="button" class="go" data-action="start-real">Start Your First Real Dream</button>' +
        '<button type="button" data-action="replay-tutorial">Replay Tutorial</button>' +
        '<button type="button" data-action="main-menu">Main Menu</button>' +
        '<button type="button" data-action="journal">Read the dream journal</button></div>'
      : campaign
        ? '<div class="row">' +
          '<button type="button" class="go" data-action="return-town">Return to town</button>' +
          (callbacks.onRetryDream
            ? '<button type="button" data-action="retry-dream">Try again</button>'
            : "") +
          (callbacks.onPractise
            ? '<button type="button" data-action="practise">Practise first</button>'
            : "") +
          '<button type="button" data-action="journal">Read the dream journal</button></div>' +
          (story ? "</div>" : "")
        : '<div class="row"><button type="button" class="go" data-action="again">Dream again</button>' +
          '<button type="button" data-action="journal">Read the dream journal</button></div>');

  if (tutorial) {
    dialog
      .querySelector<HTMLButtonElement>('[data-action="start-real"]')
      ?.addEventListener("click", () => {
        hideVeil();
        callbacks.onStartReal?.();
      });
    dialog
      .querySelector<HTMLButtonElement>('[data-action="replay-tutorial"]')
      ?.addEventListener("click", () => {
        hideVeil();
        callbacks.onReplayTutorial?.();
      });
    dialog
      .querySelector<HTMLButtonElement>('[data-action="main-menu"]')
      ?.addEventListener("click", () => {
        hideVeil();
        callbacks.onMainMenu?.();
      });
  } else if (campaign) {
    dialog
      .querySelector<HTMLButtonElement>('[data-action="return-town"]')
      ?.addEventListener("click", () => {
        hideVeil();
        callbacks.onReturnToTown?.();
      });
    dialog
      .querySelector<HTMLButtonElement>('[data-action="retry-dream"]')
      ?.addEventListener("click", () => {
        hideVeil();
        callbacks.onRetryDream?.();
      });
    dialog.querySelector('[data-action="practise"]')?.addEventListener("click", () => {
      hideVeil();
      callbacks.onPractise?.();
    });
  } else {
    dialog.querySelector<HTMLButtonElement>('[data-action="again"]')?.addEventListener("click", () => {
      hideVeil();
      callbacks.onDreamAgain?.();
    });
  }
  dialog.querySelector<HTMLButtonElement>('[data-action="journal"]')?.addEventListener("click", () => {
    callbacks.onJournal();
  });
  showVeil();
  dialog
    .querySelector<HTMLButtonElement>(
      tutorial
        ? '[data-action="start-real"]'
        : campaign
          ? '[data-action="return-town"]'
          : '[data-action="again"]',
    )
    ?.focus();
}
