import { isTooSoon } from "../../dom";
import type { Controls } from "./motion";

/** Keyboard, mouse, touch and gamepad for walking the town. */

export interface TownInput {
  readonly element: HTMLElement;
  /** What the player asks for right now; clears the look change. `dt` is the frame's length in seconds. */
  read(dt: number): Controls;
  setActive(active: boolean): void;
  dispose(): void;
}

const LOOK_PER_PIXEL = 0.0042;
/** Pixels of dragging that a second of the gamepad's stick, held right over, is worth. */
const PAD_LOOK = { x: 660, y: 420 } as const;
const STICK_REACH = 52;
const STICK_DEAD = 0.14;

const WALK: Record<string, readonly [ahead: number, right: number]> = {
  KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0], KeyA: [0, -1], ArrowLeft: [0, -1], KeyD: [0, 1], ArrowRight: [0, 1],
};

export function createInput(root: HTMLElement, canvas: HTMLElement, onTalk: () => void): TownInput {
  const stick = document.createElement("div");
  stick.className = "street__stick";
  stick.hidden = true;
  stick.innerHTML = "<i></i>";
  const knob = stick.firstElementChild as HTMLElement;

  const held = new Set<string>();
  let active = false;
  let look = { x: 0, y: 0 };
  let lookPointer: { id: number; x: number; y: number } | null = null;
  let stickPointer: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  /** A button that is already down when the hero can walk again was meant for the page before. */
  let padTalk = true;
  /** When the hero could walk again. Whoever is still tapping through the last talk does not want another. */
  let freeAt = 0;

  const tapToTalk = (): void => {
    if (isTooSoon(freeAt)) freeAt = performance.now();
    else onTalk();
  };
  const drop = (): void => {
    held.clear();
    lookPointer = null;
    stickPointer = null;
    stick.hidden = true;
    look = { x: 0, y: 0 };
  };
  const covered = (): boolean => {
    const veil = document.getElementById("veil");
    return Boolean(veil && !veil.hidden);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!active || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || covered()) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest("input, textarea, select")) return;
    if (event.code === "KeyE") {
      if (!event.repeat) onTalk();
      event.preventDefault();
    } else if (event.key === "Enter") {
      // Enter on a focused button presses that button.
      if (event.repeat || target?.closest("button, a")) return;
      tapToTalk();
      event.preventDefault();
    } else if (event.code in WALK || event.key === "Shift") {
      held.add(event.key === "Shift" ? "Shift" : event.code);
      if (event.key !== "Shift") event.preventDefault();
    }
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    held.delete(event.key === "Shift" ? "Shift" : event.code);
  };
  const onPointerDown = (event: PointerEvent): void => {
    if (!active) return;
    const box = canvas.getBoundingClientRect();
    if (event.pointerType === "touch" && event.clientX - box.left < box.width * 0.45 && !stickPointer) {
      stickPointer = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
      stick.style.left = `${event.clientX - box.left}px`;
      stick.style.top = `${event.clientY - box.top}px`;
      knob.style.transform = "";
      stick.hidden = false;
    } else if (!lookPointer) {
      lookPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    } else {
      return;
    }
    canvas.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (stickPointer?.id === event.pointerId) {
      const [dx, dy] = [event.clientX - stickPointer.x, event.clientY - stickPointer.y];
      const far = Math.max(1, Math.hypot(dx, dy) / STICK_REACH);
      stickPointer.dx = dx / far / STICK_REACH;
      stickPointer.dy = dy / far / STICK_REACH;
      knob.style.transform = `translate(${dx / far}px, ${dy / far}px)`;
    } else if (lookPointer?.id === event.pointerId) {
      const speed = event.pointerType === "touch" ? 1.5 : 1;
      look.x += (event.clientX - lookPointer.x) * speed;
      look.y += (event.clientY - lookPointer.y) * speed;
      lookPointer.x = event.clientX;
      lookPointer.y = event.clientY;
    }
  };
  const onPointerEnd = (event: PointerEvent): void => {
    if (stickPointer?.id === event.pointerId) {
      stickPointer = null;
      stick.hidden = true;
    } else if (lookPointer?.id === event.pointerId) {
      lookPointer = null;
    }
  };

  // The right button may look around too, so it must not open the browser's menu.
  const onMenu = (event: Event): void => event.preventDefault();

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", drop);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerEnd);
  canvas.addEventListener("pointercancel", onPointerEnd);
  canvas.addEventListener("contextmenu", onMenu);
  root.append(stick);

  return {
    element: stick,
    setActive(on) {
      active = on;
      padTalk = true;
      if (on) freeAt = performance.now();
      if (!on) drop();
    },
    read(dt) {
      const out: Controls = { ahead: 0, right: 0, hurry: held.has("Shift"), lookYaw: 0, lookPitch: 0 };
      if (!active || covered()) {
        look = { x: 0, y: 0 };
        padTalk = true;
        return out;
      }
      for (const key of held) {
        const [ahead, right] = WALK[key] ?? [0, 0];
        out.ahead += ahead;
        out.right += right;
      }
      if (stickPointer) {
        const push = Math.hypot(stickPointer.dx, stickPointer.dy);
        if (push > STICK_DEAD) {
          out.ahead -= stickPointer.dy;
          out.right += stickPointer.dx;
          out.hurry ||= push > 0.96;
        }
      }
      const pad = navigator.getGamepads?.().find((p) => p?.connected);
      if (pad) {
        const axis = (i: number): number => (Math.abs(pad.axes[i] ?? 0) > STICK_DEAD ? pad.axes[i]! : 0);
        out.right += axis(0);
        out.ahead -= axis(1);
        look.x += axis(2) * PAD_LOOK.x * dt;
        look.y += axis(3) * PAD_LOOK.y * dt;
        out.hurry ||= Boolean(pad.buttons[7]?.pressed || pad.buttons[10]?.pressed);
        const talk = Boolean(pad.buttons[0]?.pressed);
        if (talk && !padTalk) tapToTalk();
        padTalk = talk;
      }
      out.lookYaw = -look.x * LOOK_PER_PIXEL;
      out.lookPitch = look.y * LOOK_PER_PIXEL;
      look = { x: 0, y: 0 };
      return out;
    },
    dispose() {
      drop();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", drop);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerEnd);
      canvas.removeEventListener("pointercancel", onPointerEnd);
      canvas.removeEventListener("contextmenu", onMenu);
      stick.remove();
    },
  };
}
