/** A gamepad on the campaign's pages: talks, the patient list and the dialogs above them. */

const BUTTON = { press: 0, back: 1, start: 9, up: 12, down: 13, left: 14, right: 15 } as const;
const STICK = 0.55;
/** A held direction repeats after a pause, like a held key. */
const FIRST_REPEAT_MS = 420;
const NEXT_REPEAT_MS = 130;

export interface PadMenuOptions {
  /** The page or panel in front, or null while the player walks the street. */
  page(): HTMLElement | null;
  /** Start was pressed. Answers false when it should close what is in front, like B. */
  onStart(): boolean;
}

type Step = "up" | "down" | "left" | "right";

const firstPad = (): Gamepad | null => navigator.getGamepads?.().find((pad) => pad?.connected) ?? null;

const visible = (element: HTMLElement): boolean => !element.closest("[hidden], [inert]");

/** The answer above or below this one, where the answers of a talk stand side by side. */
function otherRow(active: Element | null, way: "up" | "down"): HTMLElement | null {
  const answers = active?.closest(".talk__choices");
  if (!answers) return null;
  const from = active!.getBoundingClientRect();
  const sign = way === "down" ? 1 : -1;
  const far = (to: DOMRect): number => (to.top - from.top) * sign * 10 + Math.abs(to.left - from.left);
  const rows = [...answers.querySelectorAll<HTMLElement>("button:not(:disabled)")].map((stop) => ({ stop, to: stop.getBoundingClientRect() }))
    .filter(({ to }) => (to.top - from.top) * sign > from.height / 2);
  return rows.sort((a, b) => far(a.to) - far(b.to))[0]?.stop ?? null;
}

/** Moves the focus and presses what has it, so everything the keyboard reaches works. */
export class PadMenu {
  private frame: number | null = null;
  /** The buttons that were down when this page came up count only once they are let go. */
  private held = new Set<string>(["press", "back", "start"]);
  private lastPage: HTMLElement | null = null;
  private step: { way: Step; again: number } | null = null;

  constructor(private readonly options: PadMenuOptions) {
    window.addEventListener("gamepadconnected", this.start);
    if (firstPad()) this.start();
  }

  dispose(): void {
    window.removeEventListener("gamepadconnected", this.start);
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  private readonly start = (): void => {
    this.frame ??= requestAnimationFrame(this.tick);
  };

  private readonly tick = (now: number): void => {
    const pad = firstPad();
    // The browser announces the next one.
    this.frame = pad ? requestAnimationFrame(this.tick) : null;
    if (pad) this.read(pad, now);
  };

  private read(pad: Gamepad, now: number): void {
    const down = (index: number): boolean => Boolean(pad.buttons[index]?.pressed);
    const page = this.options.page();
    if (page !== this.lastPage) {
      this.lastPage = page;
      for (const name of ["press", "back", "start"] as const) if (down(BUTTON[name])) this.held.add(name);
    }
    const pressed = (name: "press" | "back" | "start"): boolean => {
      if (!down(BUTTON[name])) {
        this.held.delete(name);
        return false;
      }
      if (this.held.has(name)) return false;
      this.held.add(name);
      return true;
    };
    const [press, back, start] = [pressed("press"), pressed("back"), pressed("start")];
    if ((back && page) || (start && !this.options.onStart())) this.escape();
    if (!page) return;
    if (press) this.press(page);

    const [x, y] = [pad.axes[0] ?? 0, pad.axes[1] ?? 0];
    const way: Step | null =
      down(BUTTON.up) || y < -STICK ? "up" : down(BUTTON.down) || y > STICK ? "down" : down(BUTTON.left) || x < -STICK ? "left" : down(BUTTON.right) || x > STICK ? "right" : null;
    if (!way) this.step = null;
    else if (this.step?.way !== way) {
      this.step = { way, again: now + FIRST_REPEAT_MS };
      this.move(page, way);
    } else if (now >= this.step.again) {
      this.step.again = now + NEXT_REPEAT_MS;
      this.move(page, way);
    }
  }

  private escape(): void {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  }

  private press(page: HTMLElement): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && page.contains(active) && active.matches("button, summary, a")) {
      // With a detail, as from a mouse: guards against a second quick press then apply.
      active.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    } else {
      this.move(page, "down");
    }
  }

  private move(page: HTMLElement, way: Step): void {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && active.type === "range" && (way === "left" || way === "right")) {
      active.value = String(Number(active.value) + (way === "left" ? -1 : 1) * Number(active.step || 1));
      for (const type of ["input", "change"]) active.dispatchEvent(new Event(type, { bubbles: true }));
      return;
    }
    const stops = [...page.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), summary, a[href]")].filter(visible);
    if (stops.length === 0) return;
    const over = way === "up" || way === "down" ? otherRow(active, way) : null;
    if (over) return over.focus();
    const at = stops.indexOf(active as HTMLElement);
    const next = at < 0 ? 0 : (at + (way === "up" || way === "left" ? -1 : 1) + stops.length) % stops.length;
    stops[next]!.focus();
  }
}
