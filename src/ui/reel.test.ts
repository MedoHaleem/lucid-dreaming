// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { REEL_ROLL_MS, REEL_STAGGER_MS, setReelText } from "./reel";

function readout(text = ""): HTMLSpanElement {
  const el = document.createElement("span");
  el.textContent = text;
  document.body.appendChild(el);
  return el;
}

function digits(el: Element): HTMLElement[] {
  return [...el.querySelectorAll<HTMLElement>(".reel-digit")];
}

function rolling(el: Element): HTMLElement[] {
  return [...el.querySelectorAll<HTMLElement>(".reel-digit--roll")];
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("setReelText — slot-reel numeric readout helper", () => {
  it("keeps textContent exactly equal to next and preserves signs, words and separators", () => {
    const samples: Array<[string, string]> = [
      ["+10", "+10"],
      ["-5", "-5"],
      ["0", "0"],
      ["2 : 3", "2 : 3"],
      ["Bright 14 · Dark 17", "Bright 14 · Dark 17"],
      ["base 10 + contests +5 = 16", "base 10 + contests +5 = 16"],
      ["−7 (if recruited)", "−7 (if recruited)"],
    ];
    for (const [next] of samples) {
      const el = readout("");
      setReelText(el, next);
      expect(el.textContent).toBe(next);
    }

    // Updating from a previous value still preserves every non-digit glyph.
    const el = readout("Bright 14 · Dark 17");
    setReelText(el, "Bright 22 · Dark 07", "Bright 14 · Dark 17");
    expect(el.textContent).toBe("Bright 22 · Dark 07");
    // Whitespace text nodes are real nodes, not collapsed away.
    const text = el.textContent ?? "";
    expect(text).toContain("Bright ");
    expect(text).toContain(" · Dark ");
    expect(el.querySelectorAll(".reel-digit")).toHaveLength(4);
  });

  it("splits every digit into a span carrying data-from and data-to", () => {
    const el = readout("+0");
    setReelText(el, "+10", "+9");
    expect(el.textContent).toBe("+10");

    const spans = digits(el);
    expect(spans).toHaveLength(2);
    expect(spans.map((span) => span.dataset.from)).toEqual(["", "9"]);
    expect(spans.map((span) => span.dataset.to)).toEqual(["1", "0"]);
    // The plus sign is plain text before the digit spans.
    expect(el.firstChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(el.firstChild?.textContent).toBe("+");
    // Both digits changed → both roll, with a left-to-right 50ms stagger.
    expect(rolling(el)).toHaveLength(2);
    expect(rolling(el).map((span) => span.style.getPropertyValue("--reel-index"))).toEqual([
      "0",
      "1",
    ]);
    // The roll is documented by the exported constants used by the stylesheet.
    expect(REEL_ROLL_MS).toBe(400);
    expect(REEL_STAGGER_MS).toBe(50);
  });

  it("first render is static: spans exist, data-from mirrors data-to and nothing rolls", () => {
    const el = readout("");
    setReelText(el, "42");
    expect(el.textContent).toBe("42");
    const spans = digits(el);
    expect(spans).toHaveLength(2);
    expect(spans.map((span) => [span.dataset.from, span.dataset.to])).toEqual([
      ["4", "4"],
      ["2", "2"],
    ]);
    expect(rolling(el)).toHaveLength(0);
    expect(el.querySelector(".reel-digit--roll")).toBeNull();
  });

  it("only changed digits roll; unchanged digits stay put", () => {
    const el = readout("1:23");
    setReelText(el, "1:24", "1:23");
    expect(el.textContent).toBe("1:24");
    const spans = digits(el);
    expect(spans.map((span) => [span.dataset.from, span.dataset.to])).toEqual([
      ["1", "1"],
      ["2", "2"],
      ["3", "4"],
    ]);
    const moving = rolling(el);
    expect(moving).toHaveLength(1);
    expect(moving[0]!.dataset.from).toBe("3");
    expect(moving[0]!.dataset.to).toBe("4");
    // Stagger counts rolling digits left → right, so the lone roll starts at 0.
    expect(moving[0]!.style.getPropertyValue("--reel-index")).toBe("0");

    // Two rolling digits get 0ms / 50ms style indices.
    const pair = readout("9");
    setReelText(pair, "10", "9");
    expect(pair.textContent).toBe("10");
    expect(rolling(pair).map((span) => span.style.getPropertyValue("--reel-index"))).toEqual([
      "0",
      "1",
    ]);
    expect(digits(pair).map((span) => [span.dataset.from, span.dataset.to])).toEqual([
      ["", "1"],
      ["9", "0"],
    ]);
  });

  it("is a no-op when the text is unchanged (same nodes, no re-roll)", () => {
    const el = readout("");
    setReelText(el, "12");
    const firstChild = el.firstChild;
    const before = digits(el);
    setReelText(el, "12", "12");
    expect(el.textContent).toBe("12");
    expect(el.firstChild).toBe(firstChild);
    expect(digits(el)).toEqual(before);
    expect(before).toEqual(digits(el));

    // Plain text already matching next is left untouched (no spans injected).
    const plain = readout("7");
    setReelText(plain, "7");
    expect(plain.textContent).toBe("7");
    expect(plain.children).toHaveLength(0);

    // A roll re-rendered with the same target text does not restart/duplicate.
    const rollingEl = readout("0");
    setReelText(rollingEl, "8");
    expect(rolling(rollingEl)).toHaveLength(1);
    const rolledChild = rollingEl.firstChild;
    setReelText(rollingEl, "8");
    expect(rollingEl.firstChild).toBe(rolledChild);
    expect(rolling(rollingEl)).toHaveLength(1);
  });

  it("handles sign flips, negative numbers and shrinking/growing digit counts", () => {
    const el = readout("+5");
    setReelText(el, "-5", "+5");
    expect(el.textContent).toBe("-5");
    // The digit is unchanged so it does not roll; the sign is plain text.
    expect(rolling(el)).toHaveLength(0);
    expect(el.firstChild?.textContent).toBe("-");

    setReelText(el, "-10", "-5");
    expect(el.textContent).toBe("-10");
    expect(digits(el).map((span) => [span.dataset.from, span.dataset.to])).toEqual([
      ["", "1"],
      ["5", "0"],
    ]);

    setReelText(el, "0", "-10");
    expect(el.textContent).toBe("0");
    expect(digits(el)).toHaveLength(1);
    expect(digits(el)[0]!.dataset.from).toBe("0");
    expect(digits(el)[0]!.dataset.to).toBe("0");
  });

  it("accepts numeric next/previous values and uses the current text as the implicit previous", () => {
    const el = readout("3");
    setReelText(el, 4);
    expect(el.textContent).toBe("4");
    expect(digits(el)[0]!.dataset.from).toBe("3");
    expect(digits(el)[0]!.dataset.to).toBe("4");
    expect(rolling(el)).toHaveLength(1);

    setReelText(el, 14, 4);
    expect(el.textContent).toBe("14");
    expect(digits(el).map((span) => span.dataset.from)).toEqual(["", "4"]);
  });

  it("degrades gracefully for missing DOM and schedules no JS timers", () => {
    vi.useFakeTimers();
    expect(() => setReelText(null, "5")).not.toThrow();
    expect(() => setReelText(undefined, "5", "4")).not.toThrow();

    const detached = document.createElement("span");
    setReelText(detached, "+5", "+4");
    expect(detached.textContent).toBe("+5");
    expect(digits(detached)).toHaveLength(1);

    const el = readout("0");
    setReelText(el, "1");
    setReelText(el, "2");
    // No JS timers: the CSS animation owns the roll and fill-mode holds the end.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aligns digits per number group so unchanged numbers do not roll from another group", () => {
    const el = readout("Bright 22 · Dark 17");
    setReelText(el, "Bright 22 · Dark 7");
    expect(el.textContent).toBe("Bright 22 · Dark 7");
    expect(digits(el).map((span) => [span.dataset.from, span.dataset.to])).toEqual([
      ["2", "2"],
      ["2", "2"],
      ["7", "7"],
    ]);
    expect(rolling(el)).toHaveLength(0);
  });
});
