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

  it("chooseOption can start on Cancel, take Escape for it, and ignore a key held from before", async () => {
    const key = (name: string, repeat = false): KeyboardEvent => {
      const event = new KeyboardEvent("keydown", { key: name, repeat, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(event);
      return event;
    };
    const options = [{ id: "one", label: "One" }];
    const careful = dialogs.chooseOption("Sure?", options, {
      cancelable: true,
      dismissible: true,
      focusCancel: true,
    });
    expect(document.activeElement).toBe(button("Cancel"));
    expect(key("Enter", true).defaultPrevented).toBe(true);
    expect(key("Enter").defaultPrevented, "a fresh press is the browser's to handle").toBe(false);
    key("Escape");
    expect(await careful).toBeNull();
    expect(document.getElementById("veil")?.hidden).toBe(true);

    // Prompts of the game itself keep their old behaviour.
    const plain = dialogs.chooseOption("Choose", options, { cancelable: true });
    expect(document.activeElement).toBe(button("One"));
    expect(key("Enter", true).defaultPrevented).toBe(false);
    key("Escape");
    expect(document.getElementById("veil")?.hidden).toBe(false);
    button("One").click();
    expect(await plain).toBe("one");
  });

  it("pickFromFan returns the clicked card and orderCards returns the tap order", async () => {
    const { dream } = createHarness();
    const snapshot = dream.snapshot;
    const [first, second] = snapshot.zones.visions;
    if (!first || !second) throw new Error("Need two visions");

    const pick = dialogs.pickFromFan(snapshot, "Pick one", [first, second], true);
    expect(document.querySelectorAll("#dlg .fanc")).toHaveLength(2);
    expect([...document.querySelectorAll("#dlg button")].map((item) => item.textContent)).toEqual([
      "Cancel",
    ]);
    document.querySelector<HTMLElement>("#dlg .fanc")?.click();
    expect(await pick).toBe(first);

    const requiredPick = dialogs.pickFromFan(
      snapshot,
      "Lucid Sight: which vision do you reveal?",
      [first, second],
      false,
    );
    expect(document.querySelectorAll("#dlg .fanc")).toHaveLength(2);
    expect(document.querySelectorAll("#dlg button")).toHaveLength(0);
    document.querySelectorAll<HTMLElement>("#dlg .fanc")[1]?.click();
    expect(await requiredPick).toBe(second);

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

  it("pickFromFan/orderCards accept a tutorial guard and non-cancelable ordering", async () => {
    const { dream } = createHarness();
    const snapshot = dream.snapshot;
    const [first, second] = snapshot.zones.visions;
    if (!first || !second) throw new Error("Need two visions");

    // Fan pick: disallowed card clicks keep the sheet open, allowed resolves.
    const picked = dialogs.pickFromFan(snapshot, "Pick one", [first, second], false, {
      guard: (cardId) => cardId === first,
    });
    let fans = [...document.querySelectorAll<HTMLElement>("#dlg .fanc")];
    fans[1]?.click();
    expect(document.getElementById("veil")?.hidden).toBe(false);
    expect(document.querySelector("#dlg h2")?.textContent).toBe("Pick one");
    fans[0]?.click();
    expect(await picked).toBe(first);
    expect(document.getElementById("veil")?.hidden).toBe(true);

    // Order sheet: no "Keep this order" in strict mode; a guarded card click is ignored,
    // then the same card toggles once the gate allows it.
    let allowSecond = false;
    const ordered = dialogs.orderCards(snapshot, "Order these", [first, second], {
      cancelable: false,
      guard: (cardId) => cardId !== second || allowSecond,
    });
    expect([...document.querySelectorAll("#dlg button")].map((item) => item.textContent)).toEqual([
      "Done",
    ]);
    fans = [...document.querySelectorAll<HTMLElement>("#dlg .fanc")];
    fans[1]?.click();
    expect(fans[1]?.getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelectorAll("#dlg .badge")).toHaveLength(0);
    allowSecond = true;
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
    // Keyboard focus must land inside the sheet even without a button in it.
    expect(document.activeElement).toBe(document.querySelector("#dlg .fanc"));
    document.querySelector<HTMLElement>("#dlg .fanc")?.click();
    expect(await picked).toBe(first);

    const shown = dialogs.showCards(snapshot, "A glimpse", [first], "Continue");
    expect(button("Continue").className).toContain("go");
    button("Continue").click();
    await shown;
    expect(document.getElementById("veil")?.hidden).toBe(true);
  });

  it("opens optional fans on the first card, and a held Enter never picks it", async () => {
    const { dream } = createHarness();
    const snapshot = dream.snapshot;
    const [first, second] = snapshot.zones.visions;
    if (!first || !second) throw new Error("Need two visions");
    const enter = (repeat: boolean) =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, repeat }),
      );

    const picked = dialogs.pickFromFan(snapshot, "Pick one", [first, second], true);
    expect(document.activeElement).toBe(document.querySelector("#dlg .fanc"));
    enter(true);
    expect(document.getElementById("veil")?.hidden).toBe(false);
    enter(false);
    expect(await picked).toBe(first);

    const ordered = dialogs.orderCards(snapshot, "Order these", [first, second]);
    expect(document.activeElement).toBe(document.querySelector("#dlg .fanc"));
    // Declining an order is not an undo: the button says what happens.
    expect([...document.querySelectorAll("#dlg button")].map((item) => item.textContent)).toEqual([
      "Done",
      "Keep this order",
    ]);
    button("Keep this order").click();
    expect(await ordered).toBeNull();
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

  it("showJournal and showSummary render single-li marginalia stamps with aria-hidden and proper loading", async () => {
    const { dream } = createHarness();
    const entries = [
      { kind: "loc_enter" as const, text: "Heaven." },
      { kind: "ability_run" as const, text: "You run." },
      { kind: "lucid_deepens" as const, text: "Your lucid state deepens." },
    ];
    const snapshot = {
      ...dream.snapshot,
      log: entries.map((e) => e.text),
      journal: entries,
      marks: [2],
    };
    dialogs.showJournal(snapshot, () => {});
    const jImgs = document.querySelectorAll<HTMLImageElement>("#dlg li.j-entry img.j-stamp");
    expect(document.querySelectorAll("#dlg li:not(.sep)")).toHaveLength(3);
    expect(document.querySelectorAll("#dlg li.sep")).toHaveLength(1);
    expect(jImgs).toHaveLength(3);
    for (const img of jImgs) {
      expect(img.getAttribute("alt")).toBe("");
      expect(img.getAttribute("aria-hidden")).toBe("true");
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("decoding")).toBe("async");
      expect(img.getAttribute("width")).toBe("48");
      expect(img.getAttribute("height")).toBe("48");
    }
    button("Close").click();

    const pending = dialogs.showSummary(
      entries.map((e) => e.text),
      { entries },
    );
    const sImgs = document.querySelectorAll<HTMLImageElement>("#dlg li.j-entry img.j-stamp");
    expect(document.querySelector("#dlg")?.classList.contains("paper-summary")).toBe(true);
    expect(document.querySelectorAll("#dlg li")).toHaveLength(3);
    expect(sImgs).toHaveLength(3);
    for (const img of sImgs) {
      expect(img.getAttribute("loading")).toBe("eager");
      expect(img.getAttribute("width")).toBe("56");
      expect(img.getAttribute("height")).toBe("56");
    }
    button("Go on").click();
    await pending;
  });

  it("shows full stamp image and entry name in a floating tooltip on hover in journal and summary", async () => {
    const { dream } = createHarness();
    const entries = [
      { kind: "loc_enter" as const, text: "your Dream House." },
      { kind: "enemy_devil_call" as const, text: "The Devil calls YOUR WORST FEAR." },
    ];
    const snapshot = {
      ...dream.snapshot,
      log: entries.map((e) => e.text),
      journal: entries,
      marks: [],
    };
    dialogs.showJournal(snapshot, () => {});
    const jStamp = document.querySelector<HTMLImageElement>("#dlg li.j-entry img.j-stamp")!;

    // Touch hover is ignored.
    const touchOver = new Event("pointerover", { bubbles: true });
    Object.defineProperty(touchOver, "pointerType", { value: "touch" });
    jStamp.dispatchEvent(touchOver);
    expect(document.getElementById("journal-tooltip")?.hidden ?? true).toBe(true);

    // Mouse hover reveals full image and entry name underneath.
    const mouseOver = new Event("pointerover", { bubbles: true });
    Object.defineProperty(mouseOver, "pointerType", { value: "mouse" });
    jStamp.dispatchEvent(mouseOver);
    const tip = document.getElementById("journal-tooltip")!;
    expect(tip).not.toBeNull();
    expect(tip.hidden).toBe(false);
    expect(tip.classList.contains("is-open")).toBe(true);
    expect(tip.querySelector<HTMLImageElement>(".journal-tooltip__img")?.getAttribute("src")).toBe(
      jStamp.getAttribute("src"),
    );
    expect(tip.querySelector(".journal-tooltip__name")?.textContent).toBe("your Dream House.");

    // Leaving the stamp hides the tooltip.
    jStamp.dispatchEvent(new Event("pointerout", { bubbles: true }));
    expect(tip.hidden).toBe(true);

    // Re-hovering then closing hides and cleans up.
    jStamp.dispatchEvent(mouseOver);
    expect(tip.hidden).toBe(false);
    button("Close").click();
    expect(tip.hidden).toBe(true);

    // Round summary supports the same hover preview.
    const pending = dialogs.showSummary(
      entries.map((e) => e.text),
      { entries },
    );
    const sStamp = document.querySelectorAll<HTMLImageElement>("#dlg li.j-entry img.j-stamp")[1]!;
    sStamp.dispatchEvent(mouseOver);
    expect(tip.hidden).toBe(false);
    expect(tip.querySelector(".journal-tooltip__name")?.textContent).toBe(
      "The Devil calls YOUR WORST FEAR.",
    );
    button("Go on").click();
    await pending;
    expect(tip.hidden).toBe(true);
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

  it("ignores the second half of a double click that opened a dismissible choice", async () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const answer = dialogs.chooseOption("Leave?", [{ id: "leave", label: "Leave" }], { cancelable: true, dismissible: true });
    const button = document.querySelector<HTMLButtonElement>('#dlg [data-option-id="leave"]')!;
    const click = (): boolean => button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    now.mockReturnValue(1130);
    click();
    expect(document.getElementById("veil")?.hidden).toBe(false);
    now.mockReturnValue(1500);
    click();
    expect(await answer).toBe("leave");
    now.mockRestore();
  });

  it("tags option buttons with data-option-id and lets a guard keep the dialog open", async () => {
    const guard = vi.fn((optionId: string | null) => optionId === "recruit");
    const pending = dialogs.chooseOption(
      "your Guardian Angel",
      [
        { id: "use", label: "Use" },
        { id: "recruit", label: "Recruit" },
      ],
      { cancelable: false, guard },
    );
    const buttons = [...document.querySelectorAll<HTMLButtonElement>("#dlg [data-option-id]")];
    expect(buttons.map((button) => button.dataset.optionId)).toEqual(["use", "recruit"]);
    expect(buttons.map((button) => button.textContent)).toEqual(["Use", "Recruit"]);
    expect(document.querySelector("#dlg button")?.textContent).not.toBe("Cancel");

    // Disallowed option: guard rejects, the dialog and veil stay open.
    buttons[0]?.click();
    expect(guard).toHaveBeenCalledWith("use");
    expect(document.getElementById("veil")?.hidden).toBe(false);
    expect(document.querySelector("#dlg h2")?.textContent).toBe("your Guardian Angel");

    buttons[1]?.click();
    expect(guard).toHaveBeenLastCalledWith("recruit");
    expect(await pending).toBe("recruit");
    expect(document.getElementById("veil")?.hidden).toBe(true);
  });

  it("marks both upgrade dialogs with .upgrade-modal and resets the class on the next dialog", async () => {
    const offer = dialogs.chooseOption(
      "You grow stronger",
      [{ id: "upgrade", label: "Upgrade an ability" }],
      { cancelable: false },
    );
    expect(document.getElementById("dlg")?.classList.contains("upgrade-modal")).toBe(true);
    button("Upgrade an ability").click();
    expect(await offer).toBe("upgrade");

    const list = dialogs.chooseOption(
      "Upgrade which ability?",
      [{ id: "fight", label: "Fight becomes Stand Tall" }],
      { cancelable: true, cancelLabel: "Back" },
    );
    expect(document.getElementById("dlg")?.classList.contains("upgrade-modal")).toBe(true);
    button("Back").click();
    expect(await list).toBeNull();

    const plain = dialogs.chooseOption("Choose", [{ id: "one", label: "One" }], { cancelable: false });
    expect(document.getElementById("dlg")?.classList.contains("upgrade-modal")).toBe(false);
    button("One").click();
    expect(await plain).toBe("one");
  });

  it("showSummary can auto-dismiss after a beat or immediately, and abortOpenDialog unwinds a pending summary", async () => {
    vi.useFakeTimers();
    try {
      const immediate = dialogs.showSummary(["One."], { autoDismissMs: 0 });
      expect(document.getElementById("veil")?.hidden).toBe(true);
      await immediate;

      const timed = dialogs.showSummary(["Two."], { autoDismissMs: 200 });
      expect(document.getElementById("veil")?.hidden).toBe(false);
      await vi.advanceTimersByTimeAsync(199);
      expect(document.getElementById("veil")?.hidden).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await timed;
      expect(document.getElementById("veil")?.hidden).toBe(true);

      const aborted = dialogs.showSummary(["Three."], { autoDismissMs: 5000 });
      expect(document.getElementById("veil")?.hidden).toBe(false);
      dialogs.abortOpenDialog();
      await aborted;
      expect(document.getElementById("veil")?.hidden).toBe(true);
      // The cleared auto-dismiss timer must not touch a later dialog.
      const next = dialogs.showSummary(["Four."]);
      await vi.advanceTimersByTimeAsync(6000);
      expect(document.getElementById("veil")?.hidden).toBe(false);
      button("Go on").click();
      await next;
    } finally {
      vi.useRealTimers();
    }
  });

  it("abortOpenDialog resolves a pending option/fan with null and hides the veil", async () => {
    const option = dialogs.chooseOption("Pick", [{ id: "a", label: "A" }], { cancelable: false });
    expect(document.getElementById("veil")?.hidden).toBe(false);
    dialogs.abortOpenDialog();
    expect(await option).toBeNull();
    expect(document.getElementById("veil")?.hidden).toBe(true);

    const { dream } = createHarness();
    const first = dream.snapshot.zones.visions[0]!;
    const fan = dialogs.pickFromFan(dream.snapshot, "Fan", [first], false);
    dialogs.abortOpenDialog();
    expect(await fan).toBeNull();
    expect(document.getElementById("veil")?.hidden).toBe(true);
    // Safe when nothing is open.
    expect(() => dialogs.abortOpenDialog()).not.toThrow();
  });

  it("showEnd says why the worst fear beats a higher bright total, and only then", () => {
    const { dream } = createHarness();
    for (const id of ["bmem:0", "bmem:1", "bmem:2", "bmem:3", "ally:dad", "fear:worst"]) dream.zones.moveToMemory(id);
    const { score } = dream.snapshot;
    expect(score.bright).toBeGreaterThan(score.dark);
    const show = (byFear?: true) => {
      dialogs.showEnd(
        { ...dream.snapshot, outcome: { why: "It ended.", title: score.title, ...(byFear && { byFear }) } },
        { onDreamAgain: vi.fn(), onJournal: vi.fn() },
      );
      return document.querySelector("#dlg")!.textContent;
    };
    expect(show(true)).toContain("It ended. Once the fear reaches your memory, the score no longer counts.");
    expect(show()).not.toContain("no longer counts");
  });

  it("showEnd tutorial variant swaps in the tailored CTAs while journal stays shared", () => {
    const { dream } = createHarness();
    dream.zones.moveToMemory("bmem:0");
    const snapshot = dream.snapshot;
    const onJournal = vi.fn();
    const onStartReal = vi.fn();
    const onReplayTutorial = vi.fn();
    const onMainMenu = vi.fn();
    dialogs.showEnd(
      snapshot,
      { onJournal, onStartReal, onReplayTutorial, onMainMenu },
      { variant: "tutorial" },
    );
    const actions = [...document.querySelectorAll<HTMLButtonElement>("#dlg [data-action]")];
    expect(actions.map((action) => action.dataset.action)).toEqual([
      "start-real",
      "replay-tutorial",
      "main-menu",
      "journal",
    ]);
    expect(actions.map((action) => action.textContent)).toEqual([
      "Start Your First Real Dream",
      "Replay Tutorial",
      "Main Menu",
      "Read the dream journal",
    ]);
    expect(actions[0]?.classList.contains("go")).toBe(true);
    expect(document.querySelector("#dlg [data-action='again']")).toBeNull();
    expect(document.activeElement).toBe(actions[0]);

    actions[1]?.click();
    expect(onReplayTutorial).toHaveBeenCalledOnce();
    expect(document.getElementById("veil")?.hidden).toBe(true);

    dialogs.showEnd(
      snapshot,
      { onJournal, onStartReal, onReplayTutorial, onMainMenu },
      { variant: "tutorial" },
    );
    document.querySelector<HTMLButtonElement>('#dlg [data-action="start-real"]')?.click();
    expect(onStartReal).toHaveBeenCalledOnce();

    dialogs.showEnd(
      snapshot,
      { onJournal, onStartReal, onReplayTutorial, onMainMenu },
      { variant: "tutorial" },
    );
    document.querySelector<HTMLButtonElement>('#dlg [data-action="journal"]')?.click();
    expect(onJournal).toHaveBeenCalledOnce();

    dialogs.showEnd(
      snapshot,
      { onJournal, onStartReal, onReplayTutorial, onMainMenu },
      { variant: "tutorial" },
    );
    document.querySelector<HTMLButtonElement>('#dlg [data-action="main-menu"]')?.click();
    expect(onMainMenu).toHaveBeenCalledOnce();
  });

  it("clears wakingPose on subsequent dialogs, traps Tab, restores focus, and closes info sheets on Escape", () => {
    const { dream } = createHarness();
    const snapshot = dream.snapshot;
    const trigger = document.getElementById("bJour") as HTMLButtonElement;
    trigger.focus();

    dialogs.showEnd(
      snapshot,
      { onDreamAgain: () => {}, onJournal: () => {} },
      { wakingPose: "peace" },
    );
    const dlg = document.getElementById("dlg") as HTMLDivElement;
    expect(dlg.dataset.wakingPose).toBe("peace");
    expect(document.getElementById("wrap")?.getAttribute("aria-hidden")).toBe("true");

    // Opening the journal clears the ending's wakingPose styling.
    const onClose = vi.fn();
    dialogs.showJournal(snapshot, onClose);
    expect(dlg.dataset.wakingPose).toBeUndefined();

    // Tab stays trapped inside the modal instead of reaching background controls.
    const closeBtn = dlg.querySelector<HTMLButtonElement>('[data-action="close"]')!;
    expect(document.activeElement).toBe(closeBtn);
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    closeBtn.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(closeBtn);

    // Escape closes dismissible info sheets cleanly and restores focus to trigger.
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.dispatchEvent(esc);
    expect(onClose).toHaveBeenCalledOnce();
    expect(document.getElementById("veil")?.hidden).toBe(true);
    expect(document.getElementById("wrap")?.hasAttribute("aria-hidden")).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });
});

describe("options", () => {
  const open = () => {
    const settings = {
      sound: { volumes: { music: 1, ambience: 0.4, effects: 0 }, muted: false },
      onVolume: vi.fn(),
      onVolumeSet: vi.fn(),
      onMute: vi.fn(() => true),
      pages: [{ title: "Rules", html: "<ul><li>Sleep.</li></ul>" }],
    };
    return { settings, closed: dialogs.showOptions(settings) };
  };
  const slider = (kind: string) => document.querySelector<HTMLInputElement>(`#dlg [data-volume="${kind}"]`)!;

  it("shows how loud everything is, and passes on every change", () => {
    const { settings } = open();
    expect(["music", "ambience", "effects"].map((kind) => slider(kind).value)).toEqual(["100", "40", "0"]);
    slider("ambience").value = "65";
    slider("ambience").dispatchEvent(new Event("input"));
    slider("ambience").dispatchEvent(new Event("change"));
    expect(settings.onVolume).toHaveBeenCalledExactlyOnceWith("ambience", 0.65);
    expect(settings.onVolumeSet).toHaveBeenCalledExactlyOnceWith("ambience");
    expect(slider("ambience").nextElementSibling!.textContent).toBe("65%");
    button("Sound: On").click();
    expect(button("Sound: Muted").getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector("#dlg summary")!.textContent).toBe("Rules");
    dialogs.abortOpenDialog();
  });

  it.each([
    ["its button", () => button("Close").click()],
    ["Escape", () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }))],
    ["the end of the run", () => dialogs.abortOpenDialog()],
  ])("closes with %s, and then the dream goes on", async (_way, close) => {
    const { closed } = open();
    expect(dialogs.hasPendingDialog()).toBe(true);
    close();
    await closed;
    expect(dialogs.hasPendingDialog()).toBe(false);
    expect(document.getElementById("veil")!.hidden).toBe(true);
  });
});
