// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInput, type TownInput } from "./controls";

let input: TownInput;
let canvas: HTMLElement;
const onTalk = vi.fn();
const key = (type: "keydown" | "keyup", code: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent(type, { code, key: code.replace("Key", "").toLowerCase(), bubbles: true, cancelable: true, ...init });
  document.body.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  document.body.innerHTML = '<div id="veil" hidden></div><div id="street"><canvas></canvas></div>';
  canvas = document.querySelector("canvas")!;
  onTalk.mockClear();
  input = createInput(document.getElementById("street")!, canvas, onTalk);
  input.setActive(true);
});
afterEach(() => {
  input.dispose();
  vi.unstubAllGlobals();
});

describe("walking controls", () => {
  it("walks while a key is held and stops when the town pauses", () => {
    key("keydown", "KeyW");
    expect(input.read(0.016)).toMatchObject({ ahead: 1, right: 0, hurry: false });
    key("keyup", "KeyW");
    expect(input.read(0.016).ahead).toBe(0);
    key("keydown", "KeyD");
    input.setActive(false);
    input.setActive(true);
    expect(input.read(0.016).right).toBe(0);
  });

  it("talks on E, once per press", () => {
    expect(key("keydown", "KeyE").defaultPrevented).toBe(true);
    key("keydown", "KeyE", { repeat: true });
    expect(onTalk).toHaveBeenCalledTimes(1);
    document.getElementById("veil")!.hidden = false;
    key("keydown", "KeyE");
    expect(onTalk).toHaveBeenCalledTimes(1);
  });

  it("turns with the gamepad equally fast at any frame rate", () => {
    const pad = { connected: true, axes: [0, 0, 1, 0], buttons: [] };
    vi.stubGlobal("navigator", { getGamepads: () => [pad] });
    const turned = (rate: number): number => {
      let sum = 0;
      for (let i = 0; i < rate; i++) sum += input.read(1 / rate).lookYaw;
      return sum;
    };
    expect(turned(160)).toBeCloseTo(turned(30), 5);
    expect(Math.abs(turned(60))).toBeGreaterThan(2);
  });

  it("does not talk with a gamepad button that was pressed for something else", () => {
    const a = { pressed: true };
    vi.stubGlobal("navigator", { getGamepads: () => [{ connected: true, axes: [0, 0, 0, 0], buttons: [a] }] });
    input.read(0.016);
    expect(onTalk).not.toHaveBeenCalled();
    a.pressed = false;
    input.read(0.016);
    a.pressed = true;
    input.read(0.016);
    input.read(0.016);
    expect(onTalk).toHaveBeenCalledTimes(1);
    document.getElementById("veil")!.hidden = false;
    a.pressed = false;
    input.read(0.016);
    a.pressed = true;
    input.read(0.016);
    document.getElementById("veil")!.hidden = true;
    input.read(0.016);
    expect(onTalk).toHaveBeenCalledTimes(1);
  });

  it("keeps the browser's menu away from a right-button drag", () => {
    const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    canvas.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
  });
});
