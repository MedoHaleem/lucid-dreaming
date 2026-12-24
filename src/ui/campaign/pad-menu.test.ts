// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PadMenu } from "./pad-menu";

describe("gamepad on the campaign's pages", () => {
  let down: Set<number>;
  let stick: number[];
  let connected: boolean;
  let page: HTMLElement | null;
  let frame: ((now: number) => void) | null;
  let now: number;
  let menu: PadMenu;
  const onStart = vi.fn<() => boolean>();

  const tick = (ms = 16): void => {
    now += ms;
    const run = frame;
    frame = null;
    run?.(now);
  };
  const tap = (button: number): void => {
    down.add(button);
    tick();
    down.delete(button);
    tick();
  };

  beforeEach(() => {
    document.body.innerHTML =
      '<div id="page"><button id="a"></button><button id="off" disabled></button><div hidden><button></button></div><button id="b"></button><input id="v" type="range" min="0" max="100" step="5" value="50"></div>';
    [down, stick, connected, frame, now] = [new Set(), [0, 0], true, null, 0];
    page = document.getElementById("page");
    vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => ((frame = run), 1));
    vi.stubGlobal("cancelAnimationFrame", () => (frame = null));
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => (connected ? [{ connected, axes: stick, buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: down.has(i) })) }] : []),
    });
    onStart.mockReset().mockReturnValue(true);
    menu = new PadMenu({ page: () => page, onStart });
    tick();
  });

  afterEach(() => {
    menu.dispose();
    vi.unstubAllGlobals();
  });

  it("walks over what can be pressed and presses it like a mouse", () => {
    const pressed = vi.fn();
    document.getElementById("b")!.addEventListener("click", (event) => pressed(event.detail));
    tap(13);
    expect(document.activeElement?.id).toBe("a");
    tap(13);
    expect(document.activeElement?.id).toBe("b");
    tap(0);
    expect(pressed).toHaveBeenCalledExactlyOnceWith(1);
    tap(12);
    tap(12);
    expect(document.activeElement?.id, "round to the end").toBe("v");
  });

  it("goes up and down between answers that stand side by side, and still reaches each of them", () => {
    page!.innerHTML = '<button id="leave"></button><div class="talk__choices"><button id="1"></button><button id="2"></button><button id="3"></button><button id="4"></button></div>';
    for (const [i, answer] of [...page!.querySelectorAll(".talk__choices button")].entries()) {
      vi.spyOn(answer, "getBoundingClientRect").mockReturnValue(new DOMRect((i % 2) * 300, Math.floor(i / 2) * 54, 290, 46));
    }
    const go = (button: number): string | undefined => {
      tap(button);
      return document.activeElement?.id;
    };
    document.getElementById("2")!.focus();
    expect([go(13), go(12), go(14), go(13), go(15)]).toEqual(["4", "2", "1", "3", "4"]);
    expect(go(13), "round to the first button").toBe("leave");
  });

  it("moves a slider sideways", () => {
    const slider = document.getElementById("v") as HTMLInputElement;
    const heard = vi.fn();
    slider.addEventListener("input", () => heard(slider.value));
    const set = vi.fn();
    slider.addEventListener("change", set);
    slider.focus();
    tap(15);
    tap(14);
    tap(14);
    expect(heard.mock.calls.flat()).toEqual(["55", "50", "45"]);
    expect(set).toHaveBeenCalledTimes(3);
  });

  it("repeats a held stick only after a pause", () => {
    stick = [0, 1];
    tick();
    expect(document.activeElement?.id).toBe("a");
    for (let i = 0; i < 20; i++) tick();
    expect(document.activeElement?.id).toBe("a");
    tick(200);
    expect(document.activeElement?.id).toBe("b");
  });

  it("does not press anything with a button that was held down when the page came up", () => {
    const pressed = vi.fn();
    document.getElementById("a")!.addEventListener("click", pressed);
    page = null;
    tick();
    down.add(0);
    tick();
    page = document.getElementById("page");
    document.getElementById("a")!.focus();
    tick();
    expect(pressed).not.toHaveBeenCalled();
    down.delete(0);
    tick();
    tap(0);
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it("is Escape on B, though not in the street, and asks what Start means", () => {
    const keys: string[] = [];
    const listen = (event: KeyboardEvent): void => void keys.push(event.key);
    document.addEventListener("keydown", listen);
    tap(1);
    expect(keys).toEqual(["Escape"]);
    tap(9);
    expect(onStart).toHaveBeenCalledTimes(1);
    onStart.mockReturnValue(false);
    tap(9);
    expect(keys, "a dialog is closed like with B").toEqual(["Escape", "Escape"]);
    page = null;
    tap(1);
    document.removeEventListener("keydown", listen);
    expect(keys).toHaveLength(2);
  });

  it("rests while no gamepad is there", () => {
    connected = false;
    tick();
    expect(frame).toBeNull();
    connected = true;
    window.dispatchEvent(new Event("gamepadconnected"));
    expect(frame).not.toBeNull();
  });
});
