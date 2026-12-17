import type { ChoiceOption, DreamSnapshot } from "../game/types";
import { cardBackElement, staticFaceElement } from "./card-face";
import { byId, escapeHtml, hideVeil, prepareDialog, showVeil } from "./dom";
import type { WakingPose } from "./spec/waking-ceremony";

export interface OptionDialogSettings {
  cancelable: boolean;
  cancelLabel?: string;
  note?: string;
}

export interface EndDialogCallbacks {
  onDreamAgain(): void;
  onJournal(): void;
}

/** Optional presentation context for the ending sheet (T7 waking pose). */
export interface EndDialogOptions {
  wakingPose?: WakingPose;
}

export function chooseOption(
  title: string,
  options: readonly ChoiceOption[],
  settings: OptionDialogSettings,
): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = prepareDialog();
    dialog.innerHTML = `<h2>${escapeHtml(title)}</h2>${settings.note ? `<p class="mute">${escapeHtml(settings.note)}</p>` : ""}`;

    for (const option of options) {
      const button = document.createElement("button");
      if (option.detail) {
        button.innerHTML = `<b>${escapeHtml(option.label)}</b><br><small>${escapeHtml(option.detail)}</small>`;
      } else {
        button.textContent = option.label;
      }
      button.addEventListener("click", () => {
        hideVeil();
        resolve(option.id);
      });
      dialog.appendChild(button);
    }

    if (settings.cancelable) {
      const cancel = document.createElement("button");
      cancel.textContent = settings.cancelLabel ?? "Cancel";
      cancel.addEventListener("click", () => {
        hideVeil();
        resolve(null);
      });
      dialog.appendChild(cancel);
    }

    showVeil();
    dialog.querySelector<HTMLButtonElement>("button")?.focus();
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
): Promise<FanResult> {
  return new Promise((resolve) => {
    const dialog = prepareDialog();
    dialog.innerHTML =
      `<h2>${escapeHtml(title)}</h2>` +
      (note ? `<p class="mute">${escapeHtml(note)}</p>` : "") +
      '<div class="fanrow"></div><div class="row"></div>';
    const row = dialog.querySelector<HTMLDivElement>(".fanrow");
    const bar = dialog.querySelector<HTMLDivElement>(".row");
    if (!row || !bar) throw new Error("Fan dialog markup is incomplete");

    const chosen: string[] = [];
    let done: HTMLButtonElement | null = null;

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
          wrapper.click();
        }
      });
      wrapper.addEventListener("click", () => {
        if (mode === "pick") {
          hideVeil();
          resolve(cardId);
          return;
        }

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
        hideVeil();
        resolve([...chosen]);
      });
      bar.appendChild(done);
    }

    if (mode === "acknowledge") {
      const confirm = document.createElement("button");
      confirm.className = "go";
      confirm.textContent = buttonLabel;
      confirm.addEventListener("click", () => {
        hideVeil();
        resolve(true);
      });
      bar.appendChild(confirm);
    } else if (cancelable) {
      const cancel = document.createElement("button");
      cancel.textContent = "Cancel";
      cancel.addEventListener("click", () => {
        hideVeil();
        resolve(null);
      });
      bar.appendChild(cancel);
    }

    showVeil();
    const focusable = dialog.querySelector<HTMLButtonElement>("button:not(:disabled)");
    focusable?.focus();
  });
}

export async function pickFromFan(
  snapshot: DreamSnapshot,
  title: string,
  cardIds: readonly string[],
  cancelable: boolean,
): Promise<string | null> {
  const result = await openFan(snapshot, title, cardIds, "pick", cancelable);
  return typeof result === "string" ? result : null;
}

export async function orderCards(
  snapshot: DreamSnapshot,
  title: string,
  cardIds: readonly string[],
): Promise<string[] | null> {
  const result = await openFan(snapshot, title, cardIds, "order", true);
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

export function showSummary(lines: readonly string[]): Promise<void> {
  return new Promise((resolve) => {
    const dialog = prepareDialog();
    dialog.classList.add("paper");
    dialog.innerHTML =
      `<h2>The dream, as you remember it</h2>` +
      `<ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>` +
      '<div class="row"><button type="button" class="go" data-action="continue">Go on</button></div>';
    const button = dialog.querySelector<HTMLButtonElement>('[data-action="continue"]');
    button?.addEventListener("click", () => {
      hideVeil();
      resolve();
    });
    showVeil();
    button?.focus();
  });
}

export function showPile(
  snapshot: DreamSnapshot,
  zone: "banished" | "lockedRoom",
  callbacks?: { onClose?: () => void },
): void {
  const dialog = prepareDialog();
  dialog.style.maxWidth = "980px";
  const title = zone === "banished" ? "Banished cards" : "The locked room";
  const note = zone === "lockedRoom" ? "Face-down cards are still hidden from you." : "";
  dialog.innerHTML =
    `<h2>${escapeHtml(title)}</h2>` +
    (note ? `<p class="mute">${escapeHtml(note)}</p>` : "") +
    '<div class="fanrow"></div><button type="button" data-action="close">Close</button>';
  const row = dialog.querySelector<HTMLDivElement>(".fanrow");
  if (!row) throw new Error("Pile dialog is missing its fan row");

  const ids = zone === "banished" ? snapshot.zones.banished : snapshot.zones.lockedRoom;
  for (const cardId of ids) {
    const card = snapshot.cards[cardId];
    if (!card) continue;
    if (zone === "lockedRoom" && !card.seen) {
      row.appendChild(cardBackElement(150));
    } else {
      row.appendChild(staticFaceElement(snapshot, cardId, card.kind === "loc" ? 250 : 150));
    }
  }

  const close = dialog.querySelector<HTMLButtonElement>('[data-action="close"]');
  close?.addEventListener("click", () => {
    hideVeil();
    callbacks?.onClose?.();
  });
  showVeil();
  close?.focus();
}

export function showCardPreview(snapshot: DreamSnapshot, cardId: string): void {
  const card = snapshot.cards[cardId];
  if (!card) return;
  const dialog = prepareDialog();
  dialog.innerHTML = '<div class="fanrow"></div><button type="button" data-action="close">Close</button>';
  const row = dialog.querySelector<HTMLDivElement>(".fanrow");
  row?.appendChild(staticFaceElement(snapshot, cardId, card.kind === "loc" ? 480 : 300));
  const close = dialog.querySelector<HTMLButtonElement>('[data-action="close"]');
  close?.addEventListener("click", hideVeil);
  showVeil();
  close?.focus();
}

export function showJournal(snapshot: DreamSnapshot, onClose: () => void): void {
  const dialog = prepareDialog();
  dialog.classList.add("paper");
  const marked = new Set(snapshot.marks);
  dialog.innerHTML =
    `<h2>Dream journal</h2><ul>${snapshot.log
      .map(
        (line, index) =>
          (marked.has(index) ? '<li class="sep">· · ·</li>' : "") +
          `<li>${escapeHtml(line)}</li>`,
      )
      .join("")}</ul><div class="row"><button type="button" data-action="close">Close</button></div>`;
  const close = dialog.querySelector<HTMLButtonElement>('[data-action="close"]');
  close?.addEventListener("click", () => {
    hideVeil();
    onClose();
  });
  showVeil();
  close?.focus();
}

export function showEnd(
  snapshot: DreamSnapshot,
  callbacks: EndDialogCallbacks,
  options: EndDialogOptions = {},
): void {
  const dialog = prepareDialog();
  if (options.wakingPose) dialog.dataset.wakingPose = options.wakingPose;
  else delete dialog.dataset.wakingPose;
  const score = snapshot.score;
  const memory = snapshot.zones.memory
    .map((cardId) => snapshot.cards[cardId])
    .filter((card): card is NonNullable<typeof card> => Boolean(card));
  dialog.innerHTML =
    `<h2>${escapeHtml(score.title)}</h2>` +
    `<p>${escapeHtml(snapshot.outcome?.why ?? "")}</p>` +
    `<p>Bright ${score.bright}, dark ${score.dark}.</p>` +
    `<ul>${score.bonusLines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>` +
    `<details><summary>What you carried back</summary><ul>${memory
      .map((card) => `<li>${escapeHtml(card.name)} · ${card.v}</li>`)
      .join("")}</ul></details>` +
    '<div class="row"><button type="button" class="go" data-action="again">Dream again</button>' +
    '<button type="button" data-action="journal">Read the dream journal</button></div>';

  dialog.querySelector<HTMLButtonElement>('[data-action="again"]')?.addEventListener("click", () => {
    hideVeil();
    callbacks.onDreamAgain();
  });
  dialog.querySelector<HTMLButtonElement>('[data-action="journal"]')?.addEventListener("click", () => {
    callbacks.onJournal();
  });
  showVeil();
  dialog.querySelector<HTMLButtonElement>('[data-action="again"]')?.focus();
}

export function isDialogOpen(): boolean {
  return !byId("veil").hidden;
}
