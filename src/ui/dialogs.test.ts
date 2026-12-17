// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHarness, order, pickFan, pickOption } from "../test/helpers";
import { locationCardId } from "../game/types";
import * as dialogs from "./dialogs";

function mountShell(): void {
  document.body.innerHTML =
    '<main id="app"></main><div id="wrap"><div id="stage"></div><button id="bEnd"></button><button id="bJour"></button></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

function button(text: string): HTMLButtonElement {
  const match = [...document.querySelectorAll<HTMLButtonElement>("#dlg button")].find(
    (item) => item.textContent?.trim() === text,
  );
  if (!match) throw new Error(`No button ${text}`);
  return match;
}

beforeEach(mountShell);

describe("browser dialogs", () => {
  it("chooseOption renders labels and details, focuses the first option, and returns its id", async () => {
    const pending = dialogs.chooseOption(
      "Upgrade which ability?",
      [
        { id: "fight", label: "Fight becomes Stand Tall", detail: "Push up to 2 cards." },
        { id: "run", label: "Run becomes Slip Away" },
      ],
      { cancelable: true, cancelLabel: "Back" },
    );
    expect(document.getElementById("veil")?.hidden).toBe(false);
    expect(document.querySelector("#dlg h2")?.textContent).toBe("Upgrade which ability?");
    const fightOption = [...document.querySelectorAll<HTMLButtonElement>("#dlg button")].find(
      (item) => item.querySelector("b")?.textContent === "Fight becomes Stand Tall",
    );
    if (!fightOption) throw new Error("No detailed option button");
    expect(fightOption.innerHTML).toContain("<small>Push up to 2 cards.</small>");
    expect(document.activeElement).toBe(fightOption);
    fightOption.click();
    expect(await pending).toBe("fight");
    expect(document.getElementById("veil")?.hidden).toBe(true);

    const cancelled = dialogs.chooseOption("Choose", [{ id: "one", label: "One" }], {
      cancelable: true,
      cancelLabel: "Back",
      note: "Some note",
    });
    expect(document.querySelector("#dlg .mute")?.textContent).toBe("Some note");
    button("Back").click();
    expect(await cancelled).toBeNull();
  });

  it("pickFromFan returns the clicked card and orderCards returns the tap order", async () => {
    const { dream } = createHarness();
    const snapshot = dream.snapshot;
    const [first, second] = snapshot.zones.visions;
    if (!first || !second) throw new Error("Need two visions");

    const pick = dialogs.pickFromFan(snapshot, "Pick one", [first, second], true);
    expect(document.querySelectorAll("#dlg .fanc")).toHaveLength(2);
    document.querySelector<HTMLElement>("#dlg .fanc")?.click();
    expect(await pick).toBe(first);

    const ordered = dialogs.orderCards(snapshot, "Order these", [first, second]);
    const fans = [...document.querySelectorAll<HTMLElement>("#dlg .fanc")];
    fans[1]?.click();
    expect(button("Done").disabled).toBe(true);
    fans[0]?.click();
    expect(button("Done").disabled).toBe(false);
    expect(document.querySelectorAll("#dlg .badge")).toHaveLength(2);
    button("Done").click();
    expect(await ordered).toEqual([second, first]);
    expect(document.getElementById("veil")?.hidden).toBe(true);
  });

  it("pickFromFan can be non-cancellable, and showCards waits for Continue", async () => {
    const { dream } = createHarness();
    const snapshot = dream.snapshot;
    const [first] = snapshot.zones.visions;
    if (!first) throw new Error("Need a vision");

    const picked = dialogs.pickFromFan(snapshot, "Forced", [first], false);
    expect([...document.querySelectorAll("#dlg button")].map((item) => item.textContent)).toEqual([]);
    document.querySelector<HTMLElement>("#dlg .fanc")?.click();
    expect(await picked).toBe(first);

    const shown = dialogs.showCards(snapshot, "A glimpse", [first], "Continue");
    expect(button("Continue").className).toContain("go");
    button("Continue").click();
    await shown;
    expect(document.getElementById("veil")?.hidden).toBe(true);
  });

  it("showSummary renders paper lines and resolves on Go on", async () => {
    const pending = dialogs.showSummary(["The first line.", "The second line."]);
    expect(document.querySelector("#dlg")?.classList.contains("paper")).toBe(true);
    expect(document.querySelector("#dlg h2")?.textContent).toBe("The dream, as you remember it");
    expect(document.querySelectorAll("#dlg li")).toHaveLength(2);
    button("Go on").click();
    await pending;
  });

  it("showPile hides unseen locked-room cards and shows banished cards face up", () => {
    const { dream } = createHarness();
    dream.zones.moveToBanished("enemy:boss");
    dream.zones.lockInRoom("enemy:ex", false);
    const snapshot = dream.snapshot;

    const onClose = vi.fn();
    dialogs.showPile(snapshot, "lockedRoom", { onClose });
    expect(document.querySelector("#dlg h2")?.textContent).toBe("The locked room");
    expect(document.querySelectorAll("#dlg .fanrow .card")).toHaveLength(snapshot.zones.lockedRoom.length);
    const unseen = snapshot.zones.lockedRoom.filter((id) => !snapshot.cards[id]!.seen).length;
    expect(document.querySelectorAll("#dlg .fanrow .card .k")).toHaveLength(unseen);
    expect(button("Close")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    button("Close").click();
    expect(document.getElementById("veil")?.hidden).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();

    // The two-argument form stays valid for the banished pile.
    dialogs.showPile(snapshot, "banished");
    expect(document.querySelector("#dlg h2")?.textContent).toBe("Banished cards");
    expect(document.querySelector("#dlg .fanrow .card .f")).not.toBeNull();
    button("Close").click();
    expect(document.getElementById("veil")?.hidden).toBe(true);
  });

  it("showCardPreview and showJournal close cleanly; journal keeps separators and calls back", () => {
    const { dream } = createHarness();
    dream.zones.moveToMemory("bmem:0");
    const snapshot = dream.snapshot;
    dialogs.showCardPreview(snapshot, "bmem:0");
    expect(document.querySelectorAll("#dlg .fanrow .card")).toHaveLength(1);
    button("Close").click();
    expect(document.getElementById("veil")?.hidden).toBe(true);

    const snapshotWithJournal = {
      ...snapshot,
      log: ["First.", "Second.", "Third."],
      marks: [2],
    };
    const onClose = vi.fn();
    dialogs.showJournal(snapshotWithJournal, onClose);
    expect(document.querySelector("#dlg")?.classList.contains("paper")).toBe(true);
    expect(document.querySelectorAll("#dlg li.sep")).toHaveLength(1);
    button("Close").click();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("showEnd renders score, memory and callbacks, and works with pick helpers on the same DOM", async () => {
    const { dream } = createHarness();
    dream.zones.moveToMemory("bmem:0");
    const snapshot = dream.snapshot;
    const ending = {
      ...snapshot,
      outcome: { why: "The visions have run out.", title: snapshot.score.title },
    };
    const onDreamAgain = vi.fn();
    const onJournal = vi.fn();
    dialogs.showEnd(ending, { onDreamAgain, onJournal });
    expect(document.querySelector("#dlg h2")?.textContent).toBe(snapshot.score.title);
    expect(document.querySelector("#dlg")?.textContent).toContain("Bright");
    expect(document.querySelector("#dlg details")?.textContent).toContain("What you carried back");
    expect(document.querySelector("#dlg")?.textContent).toContain("your romantic date");
    button("Read the dream journal").click();
    expect(onJournal).toHaveBeenCalledOnce();
    button("Dream again").click();
    expect(onDreamAgain).toHaveBeenCalledOnce();
    expect(document.getElementById("veil")?.hidden).toBe(true);

    // Pure response helpers keep the rest of the dialog tests honest.
    expect(pickOption("x")).toEqual({ kind: "chooseOption", optionId: "x" });
    expect(pickFan("x")).toEqual({ kind: "pickFromFan", cardId: "x" });
    expect(order(["a"])).toEqual({ kind: "orderCards", cardIds: ["a"] });
    expect(locationCardId("store")).toBe("loc:store");
  });
});
