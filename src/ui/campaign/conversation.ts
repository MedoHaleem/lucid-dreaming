import { PATIENT_STORIES, type Speaker, type StoryLine } from "../../game/campaign/story";
import { TOWNSPEOPLE, TOWNSPERSON_IDS, type TownspersonId } from "../../game/campaign/townspeople";
import { isTooSoon } from "../dom";
import { campaignArtUrl } from "./campaign-art";

const LETTERS_PER_TICK = 2;
const TICK_MS = 24;

const SPEAKER_NAMES: Record<Speaker, string> = {
  mariam: PATIENT_STORIES.mariam.name,
  kamal: PATIENT_STORIES.kamal.name,
  banisher: "The Banisher",
  narrator: "",
  ...(Object.fromEntries(TOWNSPERSON_IDS.map((id) => [id, TOWNSPEOPLE[id].name])) as Record<TownspersonId, string>),
};

export interface TalkOption {
  id: string;
  label: string;
  /** Chosen before; it can be chosen again. */
  asked?: boolean;
  disabled?: boolean;
  primary?: boolean;
}

export interface ConversationOptions {
  /** Lines appear at once instead of being written out. */
  instant: boolean;
  /** Who is talking while a line is written out; null once it stands there. */
  onSpeak(who: Speaker | null): void;
  /** A line begins. */
  onLine(line: StoryLine): void;
  onClick(): void;
}

/**
 * The panel people talk in. It knows nothing about the story: the campaign
 * screen awaits `say` and `choose` one after the other, and either of them
 * answers false or null when the player leaves.
 */
export class Conversation {
  readonly element: HTMLElement;
  private readonly picture: HTMLImageElement;
  private readonly speaker: HTMLElement;
  private readonly written: HTMLElement;
  private readonly unwritten: HTMLElement;
  private readonly spoken: HTMLElement;
  private readonly choices: HTMLElement;
  private readonly next: HTMLButtonElement;
  private readonly leaveButton: HTMLButtonElement;
  private advance: (() => void) | null = null;
  private leave: (() => void) | null = null;
  /** When the answers appeared, by `performance.now()`. */
  private shownAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly options: ConversationOptions) {
    const element = document.createElement("div");
    element.className = "talk";
    element.hidden = true;
    element.setAttribute("role", "dialog");
    // The written line fills up letter by letter, so screen readers get it whole from the status line.
    element.innerHTML =
      '<img class="talk__picture" alt="" hidden>' +
      '<div class="talk__body">' +
      '<div class="talk__head"><strong class="talk__speaker"></strong>' +
      '<button type="button" class="ghost" data-action="leave"></button></div>' +
      '<p class="talk__line" aria-hidden="true"><span></span><span class="talk__unwritten"></span></p>' +
      '<p class="talk__spoken" role="status"></p>' +
      '<div class="talk__choices" role="group" aria-label="What to say"></div>' +
      '<button type="button" class="talk__next" data-action="next">Next</button>' +
      "</div>";
    const part = <T extends HTMLElement>(selector: string): T => element.querySelector<T>(selector)!;
    this.element = element;
    this.picture = part("img");
    this.speaker = part(".talk__speaker");
    this.written = part(".talk__line > span");
    this.unwritten = part(".talk__unwritten");
    this.spoken = part(".talk__spoken");
    this.choices = part(".talk__choices");
    this.next = part('[data-action="next"]');
    this.leaveButton = part('[data-action="leave"]');
    element.addEventListener("click", this.onPanelClick);
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  /** `picture` is shown until somebody with a portrait speaks. */
  open(label: string, picture: string, leaveLabel = "Leave"): void {
    this.element.setAttribute("aria-label", label);
    this.leaveButton.textContent = leaveLabel;
    this.showPicture(picture);
    this.element.hidden = false;
    document.addEventListener("keydown", this.onKeyDown);
  }

  /** The player walks away; whatever waits for them is told. */
  walkAway(): void {
    this.leave?.();
  }

  close(): void {
    document.removeEventListener("keydown", this.onKeyDown);
    this.element.hidden = true;
    this.leave?.();
  }

  showPicture(stem: string): void {
    const url = campaignArtUrl(stem);
    this.picture.hidden = !url;
    if (url) this.picture.src = url;
    this.picture.dataset.kind = stem.split("_")[0];
  }

  /** Resolves true when every line was read. */
  async say(lines: readonly StoryLine[]): Promise<boolean> {
    for (const line of lines) {
      if (!(await this.sayLine(line))) return false;
    }
    return true;
  }

  private sayLine(line: StoryLine): Promise<boolean> {
    if (!this.isOpen) return Promise.resolve(false);
    const { who, text } = line;
    this.options.onLine(line);
    const name = SPEAKER_NAMES[who];
    this.element.dataset.speaker = who;
    this.speaker.textContent = name;
    if (who !== "narrator") this.showPicture(`portrait_${who}`);
    this.spoken.textContent = name ? `${name}: ${text}` : text;
    this.choices.replaceChildren();
    this.leaveButton.hidden = false;
    this.next.hidden = false;
    this.next.focus();

    return new Promise((resolve) => {
      let length = 0;
      const write = (upTo: number): void => {
        length = Math.min(upTo, text.length);
        this.written.textContent = text.slice(0, length);
        this.unwritten.textContent = text.slice(length);
        if (length === text.length) this.stopWriting();
      };
      const finish = (read: boolean): void => {
        // The ending skips to a choice under this line, so it must not stop mid-word.
        write(text.length);
        this.advance = null;
        this.leave = null;
        resolve(read);
      };
      this.advance = () => (length < text.length ? write(text.length) : finish(true));
      this.leave = () => finish(false);
      if (this.options.instant) {
        write(text.length);
        return;
      }
      this.options.onSpeak(who);
      this.timer = setInterval(() => write(length + LETTERS_PER_TICK), TICK_MS);
      write(0);
    });
  }

  private stopWriting(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
    this.options.onSpeak(null);
  }

  /**
   * Numbered answers under the last line. Resolves with the chosen id. The leave
   * button goes when one of the answers already says it; Escape always works.
   */
  choose(options: readonly TalkOption[], showLeave = false): Promise<string | null> {
    if (!this.isOpen) return Promise.resolve(null);
    this.next.hidden = true;
    this.leaveButton.hidden = !showLeave;
    return new Promise((resolve) => {
      const finish = (id: string | null): void => {
        this.leave = null;
        resolve(id);
      };
      this.leave = () => finish(null);
      this.shownAt = performance.now();
      const buttons = options.map((option, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.optionId = option.id;
        button.disabled = option.disabled ?? false;
        button.classList.toggle("go", option.primary ?? false);
        button.innerHTML = `<kbd aria-hidden="true">${index + 1}</kbd><span></span>`;
        button.querySelector("span")!.textContent = option.label;
        if (option.asked) {
          button.dataset.asked = "true";
          button.insertAdjacentHTML("beforeend", "<small>asked</small>");
        }
        button.addEventListener("click", (event) => {
          // Meant for the Next button that was here. A click from the keyboard has no detail; `onKeyDown` stops those.
          if (event.detail > 0 && isTooSoon(this.shownAt)) return;
          this.options.onClick();
          finish(option.id);
        });
        return button;
      });
      this.choices.replaceChildren(...buttons);
      const first = options.findIndex((option) => !option.asked && !option.disabled);
      buttons[Math.max(0, first)]?.focus();
    });
  }

  private readonly onPanelClick = (event: MouseEvent): void => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    if (button === this.leaveButton) {
      this.options.onClick();
      this.leave?.();
    } else if (this.advance && (!button || button === this.next)) {
      this.options.onClick();
      this.advance();
    }
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const veil = document.getElementById("veil");
    if (veil && !veil.hidden) return;
    const onButton = event.target instanceof Element && event.target.closest("button") !== null;
    if (event.key === "Escape") {
      event.preventDefault();
      this.leave?.();
    } else if (event.key === "Enter" || event.key === " ") {
      // Neither a held key nor quick tapping may press the answer that follows the last line.
      const hasty = event.target instanceof Element && this.choices.contains(event.target) && isTooSoon(this.shownAt);
      if (event.repeat || hasty) event.preventDefault();
      // A focused button is pressed by the browser itself.
      else if (!onButton && this.advance) {
        event.preventDefault();
        this.advance();
      }
    } else if (/^[1-9]$/.test(event.key)) {
      const choice = this.choices.children[Number(event.key) - 1];
      if (choice instanceof HTMLButtonElement) choice.click();
    }
  };
}
