// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SetupScreen } from "./setup";

interface MountedSetup {
  screen: SetupScreen;
  onStart: ReturnType<typeof vi.fn>;
  sound: ReturnType<typeof vi.fn>;
  root: HTMLElement;
}

function mountSetup(): MountedSetup {
  document.body.innerHTML = '<main id="app"></main>';
  const root = document.getElementById("app") as HTMLElement;
  const onStart = vi.fn();
  const sound = vi.fn();
  const screen = new SetupScreen(root, onStart as unknown as (ranks: unknown) => void, sound);
  screen.showIntro();
  document.querySelector<HTMLButtonElement>('[data-action="begin"]')?.click();
  return { screen, onStart, sound, root };
}

function card(index: number): HTMLButtonElement {
  const element = document.querySelector<HTMLButtonElement>(`[data-rank-index="${index}"]`);
  if (!element) throw new Error(`No ranking card ${index}`);
  return element;
}

function weight(index: number): string | null {
  return card(index).querySelector<HTMLElement>(".v")?.textContent ?? null;
}

function label(index: number): string {
  return card(index).getAttribute("aria-label") ?? "";
}

function tap(index: number): void {
  card(index).click();
}

function undoButton(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>('[data-action="undo"]');
  if (!button) throw new Error("No Undo button");
  return button;
}

function action(name: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(`[data-action="${name}"]`);
  if (!button) throw new Error(`No ${name} action`);
  return button;
}

interface PointerInit extends PointerEventInit {
  pointerId: number;
}

function pointerEvent(type: string, init: Partial<PointerInit> = {}): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 7,
    pointerType: "mouse",
    button: 0,
    clientX: 0,
    clientY: 0,
    ...init,
  });
}

/** Press on a card, travel past the drag threshold, then release over `toIndex`. */
function drag(fromIndex: number, toIndex: number, pointerId = 7): void {
  const from = card(fromIndex);
  from.dispatchEvent(pointerEvent("pointerdown", { clientX: 12, clientY: 12, pointerId }));
  from.dispatchEvent(pointerEvent("pointermove", { clientX: 48, clientY: 12, pointerId }));
  card(toIndex).dispatchEvent(
    pointerEvent("pointerup", { clientX: 96, clientY: 24, pointerId }),
  );
}

function flushTask(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("setup ranking — Undo", () => {
  it("adds an initially disabled Undo button and reverts taps one step at a time in reverse order", () => {
    const { sound } = mountSetup();

    expect(undoButton().textContent).toBe("Undo");
    expect(undoButton().getAttribute("aria-label")).toBe("Undo last ranking action");
    expect(undoButton().disabled).toBe(true);
    expect(document.querySelectorAll(".rk")).toHaveLength(10);

    tap(0);
    expect(weight(0)).toBe("1");
    expect(label(0)).toContain("your romantic date. Weight 1 of 10.");
    expect(card(0).dataset.weight).toBe("1");
    expect(undoButton().disabled).toBe(false);
    tap(1);
    tap(2);
    expect([weight(0), weight(1), weight(2)]).toEqual(["1", "2", "3"]);
    expect(undoButton().disabled).toBe(false);

    // Undo the last tap: only card 2 goes back to unranked.
    undoButton().click();
    expect([weight(0), weight(1), weight(2)]).toEqual(["1", "2", "·"]);
    expect(label(2)).toBe("Building A Fort. Tap to rank.");
    expect(card(2).hasAttribute("data-weight")).toBe(false);
    expect(card(2).dataset.weightTier).toBeUndefined();
    expect(undoButton().disabled).toBe(false);
    expect(sound).toHaveBeenCalled();

    undoButton().click();
    expect([weight(0), weight(1)]).toEqual(["1", "·"]);
    expect(label(1)).toBe("Helping A Stranger. Tap to rank.");

    undoButton().click();
    expect(weight(0)).toBe("·");
    expect(label(0)).toBe("your romantic date. Tap to rank.");
    expect(document.querySelectorAll(".rk[data-weight]")).toHaveLength(0);
    expect(document.querySelectorAll(".rk[data-weight-tier]")).toHaveLength(0);

    // The stack is exhausted: the button is disabled, and an extra activation is a no-op.
    expect(undoButton().disabled).toBe(true);
    undoButton().dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(document.querySelectorAll(".rk[data-weight]")).toHaveLength(0);
  });

  it("undoes Clear weights and restores every previous weight, label and tier", () => {
    mountSetup();

    // Clear on an empty board does not create a history entry.
    action("clear").click();
    expect(undoButton().disabled).toBe(true);
    expect(document.querySelectorAll(".rk[data-weight]")).toHaveLength(0);
    // Focus stays useful: the clear button is re-focused after the redraw.
    expect(document.activeElement).toBe(action("clear"));

    for (let index = 0; index < 10; index += 1) tap(index);
    expect(action("done").disabled).toBe(false);
    expect([weight(7), weight(8), weight(9)]).toEqual(["8", "9", "10"]);
    expect(card(7).dataset.weightTier).toBe("heavy");
    expect(card(8).dataset.weightTier).toBe("heavy");
    expect(card(9).dataset.weightTier).toBe("apex");

    action("clear").click();
    expect(document.querySelectorAll(".rk[data-weight]")).toHaveLength(0);
    expect(document.querySelectorAll(".rk[data-weight-tier]")).toHaveLength(0);
    expect(action("done").disabled).toBe(true);
    expect(undoButton().disabled).toBe(false);

    undoButton().click();
    expect(Array.from({ length: 10 }, (_, index) => weight(index))).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
    ]);
    expect(label(0)).toContain("Weight 1 of 10");
    expect(label(9)).toContain("Weight 10 of 10");
    expect(card(7).dataset.weightTier).toBe("heavy");
    expect(card(8).dataset.weightTier).toBe("heavy");
    expect(card(9).dataset.weightTier).toBe("apex");
    expect(card(9).querySelector(".v")?.getAttribute("data-weight-tier")).toBe("apex");
    expect(action("done").disabled).toBe(false);
    // The earlier taps are still undoable, and focus stays on Undo.
    expect(undoButton().disabled).toBe(false);
    expect(document.activeElement).toBe(undoButton());

    // Unwinding the rest of the stack empties it and falls back to Clear.
    for (let remaining = 0; remaining < 10; remaining += 1) undoButton().click();
    expect(document.querySelectorAll(".rk[data-weight]")).toHaveLength(0);
    expect(undoButton().disabled).toBe(true);
    expect(document.activeElement).toBe(action("clear"));
  });

  it("keeps Done disabled after an undo removes the tenth weight", () => {
    mountSetup();
    for (let index = 0; index < 10; index += 1) tap(index);
    expect(action("done").disabled).toBe(false);
    undoButton().click();
    expect(action("done").disabled).toBe(true);
    expect(weight(9)).toBe("·");
    expect(undoButton().disabled).toBe(false);
    // Re-ranking the freed card with the lowest unused weight (10) enables Done again.
    tap(9);
    expect(weight(9)).toBe("10");
    expect(action("done").disabled).toBe(false);
  });

  it("resets the undo stack when moving to the dark side, and still submits the exact ranks", () => {
    const { onStart } = mountSetup();
    for (let index = 0; index < 10; index += 1) tap(index);
    action("done").click();
    expect(document.querySelector("#app h2")?.textContent).toBe("Your dark memories");
    expect(undoButton().disabled).toBe(true);
    expect(document.querySelectorAll(".rk[data-weight]")).toHaveLength(0);

    for (let index = 0; index < 10; index += 1) tap(index);
    // Drag the apex dark memory onto the least heavy one: a full swap.
    drag(9, 0);
    expect([weight(0), weight(9)]).toEqual(["10", "1"]);
    expect(card(0).dataset.weightTier).toBe("apex");
    expect(card(9).dataset.weightTier).toBeUndefined();
    action("done").click();

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith({
      bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      dark: [10, 2, 3, 4, 5, 6, 7, 8, 9, 1],
    });
  });
});

describe("setup ranking — drag-to-swap", () => {
  it("swaps the weights of two numbered cards, marks the drag visually and supports Undo", () => {
    const { root } = mountSetup();
    for (let index = 0; index < 10; index += 1) tap(index);
    expect([weight(7), weight(8), weight(9)]).toEqual(["8", "9", "10"]);

    const from = card(7);
    const target = card(9);
    from.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 11 }));
    from.dispatchEvent(pointerEvent("pointermove", { clientX: 46, clientY: 10, pointerId: 11 }));
    expect(card(7).classList.contains("rk--dragging")).toBe(true);
    expect(card(7).getAttribute("data-dragging")).toBe("true");
    expect(root.classList.contains("setup-rank--dragging")).toBe(true);

    target.dispatchEvent(pointerEvent("pointermove", { clientX: 120, clientY: 30, pointerId: 11 }));
    expect(card(9).classList.contains("rk--drop-target")).toBe(true);
    target.dispatchEvent(pointerEvent("pointerup", { clientX: 120, clientY: 30, pointerId: 11 }));

    expect([weight(7), weight(8), weight(9)]).toEqual(["10", "9", "8"]);
    expect(label(7)).toContain("Weight 10 of 10");
    expect(label(9)).toContain("Weight 8 of 10");
    expect(card(8).getAttribute("aria-label")).toContain("Weight 9 of 10");
    // Apex moved with the weight; the old holder loses it.
    expect(card(7).dataset.weightTier).toBe("apex");
    expect(card(9).dataset.weightTier).toBe("heavy");
    expect(card(9).getAttribute("data-weight")).toBe("8");
    // Drag visuals are cleaned up after the drop.
    expect(document.querySelectorAll(".rk--dragging, .rk--drop-target")).toHaveLength(0);
    expect(root.classList.contains("setup-rank--dragging")).toBe(false);
    expect(document.activeElement).toBe(card(9));

    undoButton().click();
    expect([weight(7), weight(8), weight(9)]).toEqual(["8", "9", "10"]);
    expect(label(7)).toContain("Weight 8 of 10");
    expect(card(7).dataset.weightTier).toBe("heavy");
    expect(card(9).dataset.weightTier).toBe("apex");
    expect(card(9).querySelector(".v")?.textContent).toBe("10");
  });

  it("moves a weight onto an unnumbered card, leaving the source unnumbered, and Undo restores both", async () => {
    mountSetup();
    tap(0);
    tap(1);
    expect([weight(0), weight(1)]).toEqual(["1", "2"]);

    drag(0, 5);
    expect(weight(5)).toBe("1");
    expect(weight(0)).toBe("·");
    expect(weight(1)).toBe("2");
    expect(label(5)).toContain("Weight 1 of 10");
    expect(label(0)).toBe("your romantic date. Tap to rank.");
    expect(card(5).dataset.weight).toBe("1");
    expect(card(0).hasAttribute("data-weight")).toBe(false);
    // The assigned weights are still a valid 1..10 prefix: tap 2 gets weight 3.
    // (Wait for the drag's synthetic click window to close first.)
    await flushTask();
    tap(2);
    expect(weight(2)).toBe("3");

    undoButton().click(); // undo tap 2
    undoButton().click(); // undo the move
    expect(weight(0)).toBe("1");
    expect(weight(5)).toBe("·");
    expect(weight(1)).toBe("2");
    expect(label(0)).toContain("Weight 1 of 10");
    expect(label(5)).toContain("Tap to rank");
  });

  it("suppresses the trailing click after a drag, but a later deliberate tap still ranks", async () => {
    mountSetup();
    tap(0);
    tap(1);

    drag(0, 1);
    expect([weight(0), weight(1)]).toEqual(["2", "1"]);

    // The browser's synthesised click (even when it targets a card) is ignored...
    card(1).dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect([weight(0), weight(1)]).toEqual(["2", "1"]);
    expect(undoButton().disabled).toBe(false);

    // ...but after the task boundary a deliberate tap ranks again.
    await flushTask();
    tap(1);
    expect(weight(1)).toBe("·");
    expect(weight(0)).toBe("2");
    expect(label(1)).toBe("Helping A Stranger. Tap to rank.");
  });

  it("ignores unnumbered sources, self drops, outside drops and cancelled pointers without touching history", () => {
    const { root } = mountSetup();
    tap(0);
    tap(1);

    // Unnumbered source: no drag is offered.
    drag(2, 0);
    expect([weight(0), weight(1), weight(2)]).toEqual(["1", "2", "·"]);

    // Dropping on the source itself is a no-op...
    drag(0, 0);
    expect([weight(0), weight(1)]).toEqual(["1", "2"]);

    // ...as is releasing outside any card...
    const from = card(0);
    from.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 21 }));
    from.dispatchEvent(pointerEvent("pointermove", { clientX: 60, clientY: 20, pointerId: 21 }));
    expect(document.querySelectorAll(".rk--dragging")).toHaveLength(1);
    document.body.dispatchEvent(pointerEvent("pointerup", { clientX: 300, clientY: 700, pointerId: 21 }));
    expect([weight(0), weight(1)]).toEqual(["1", "2"]);
    expect(document.querySelectorAll(".rk--dragging, .rk--drop-target")).toHaveLength(0);
    expect(root.classList.contains("setup-rank--dragging")).toBe(false);

    // ...and a pointercancel aborts even when the finger is over another card.
    const second = card(0);
    second.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 22 }));
    second.dispatchEvent(pointerEvent("pointermove", { clientX: 60, clientY: 20, pointerId: 22 }));
    card(1).dispatchEvent(pointerEvent("pointermove", { clientX: 140, clientY: 20, pointerId: 22 }));
    expect(card(1).classList.contains("rk--drop-target")).toBe(true);
    card(1).dispatchEvent(pointerEvent("pointercancel", { clientX: 140, clientY: 20, pointerId: 22 }));
    expect([weight(0), weight(1)]).toEqual(["1", "2"]);
    expect(document.querySelectorAll(".rk--dragging, .rk--drop-target")).toHaveLength(0);

    // Only the two taps are on the undo stack.
    undoButton().click();
    expect([weight(0), weight(1)]).toEqual(["1", "·"]);
    undoButton().click();
    expect([weight(0), weight(1)]).toEqual(["·", "·"]);
    expect(undoButton().disabled).toBe(true);
  });

  it("needs more than a small wobble (8px) before a press becomes a drag, so taps still rank", () => {
    mountSetup();
    tap(0);
    // A tiny movement followed by release over the same card is still a click,
    // not a drag: the source never enters the dragging state.
    const from = card(0);
    from.dispatchEvent(pointerEvent("pointerdown", { clientX: 20, clientY: 20, pointerId: 31 }));
    from.dispatchEvent(pointerEvent("pointermove", { clientX: 24, clientY: 22, pointerId: 31 }));
    expect(document.querySelectorAll(".rk--dragging")).toHaveLength(0);
    from.dispatchEvent(pointerEvent("pointerup", { clientX: 24, clientY: 22, pointerId: 31 }));
    expect(weight(0)).toBe("1");
    expect(document.querySelectorAll(".rk--dragging, .rk--drop-target")).toHaveLength(0);
    // The genuine click that follows is not suppressed.
    from.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(weight(0)).toBe("·");
  });

  it("keeps keyboard ranking usable: focus follows the re-rendered card after tap, undo and drag", () => {
    mountSetup();
    tap(0);
    expect(document.activeElement).toBe(card(0));
    tap(1);
    expect(document.activeElement).toBe(card(1));
    undoButton().click();
    // Undo focuses the next Undo if the stack still has an entry.
    expect(document.activeElement).toBe(undoButton());
    drag(0, 2); // card 0 is the only ranked card and becomes unranked → its weight moves to 2
    expect(weight(2)).toBe("1");
    expect(weight(0)).toBe("·");
    expect(document.activeElement).toBe(card(2));
    undoButton().click();
    expect(weight(0)).toBe("1");
    expect(weight(2)).toBe("·");
    // The original tap is still on the stack, so Undo keeps focus.
    expect(document.activeElement).toBe(undoButton());
    undoButton().click();
    expect(weight(0)).toBe("·");
    expect(undoButton().disabled).toBe(true);
    expect(document.activeElement).toBe(action("clear"));
  });
});
