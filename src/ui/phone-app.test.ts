// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dream } from "../game/dream";
import { createRandom } from "../game/random";
import { App } from "./app";
import type { BrowserHost } from "./browser-host";
import { resetPacingForTests } from "./pacing";
import { LAST_RANKS_KEY } from "./setup";

/** Phone-only controls against the real index.html shell: sheet, bar, menu, locked room. */

const SHELL = /<body[^>]*>([\s\S]*?)<\/body>/
  .exec(readFileSync(resolve(process.cwd(), "index.html"), "utf8"))![1]!
  .replace(/<script[\s\S]*?<\/script>/g, "");
/** Longer than the guard that stops the opening tap from pressing a sheet button. */
const GUARD_MS = 280;

const store = new Map<string, string>();
const storage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, String(value)),
  removeItem: (key: string) => void store.delete(key),
};

interface Internals {
  busy: boolean;
  dream: Dream | null;
  host: BrowserHost | null;
  showSetup(transition?: boolean): void;
}

const byId = (id: string): HTMLElement => document.getElementById(id)!;
const sheet = (): HTMLElement | null => document.getElementById("touch-peek");
const sheetButton = (name: string): HTMLButtonElement | null =>
  document.querySelector<HTMLButtonElement>(`#touch-peek [data-sheet="${name}"]`);
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

async function until(predicate: () => boolean, label: string): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > 4000) throw new Error(`Timed out waiting for ${label}`);
    await pause(2);
  }
}

function tap(element: Element): void {
  const down = new Event("pointerdown", { bubbles: true });
  Object.defineProperty(down, "pointerType", { value: "touch" });
  element.dispatchEvent(down);
  (element as HTMLElement).click();
}

let app: Internals;

async function openPhoneBoard(): Promise<void> {
  vi.spyOn(Math, "random").mockImplementation(createRandom(1).next);
  Object.defineProperty(byId("wrap"), "clientWidth", { value: 390, configurable: true });
  app = new App() as unknown as Internals;
  document.querySelector<HTMLButtonElement>('[data-action="same-dreamer"]')!.click();
  await until(() => app.dream !== null, "the dream");
  await until(() => {
    if (!app.busy) return true;
    document
      .querySelector<HTMLElement>(
        '#veil:not([hidden]) #dlg button:not(:disabled), #veil:not([hidden]) #dlg .fanc[role="button"], #stage .card.cand',
      )
      ?.click();
    return false;
  }, "the opening scene");
  expect(byId("wrap").dataset.board).toBe("phone");
}

const readyAbility = (): HTMLElement => {
  const actor = app.dream!.snapshot.actors.find(
    (item) => item.kind === "ability" && item.rest === 0 && item.playable,
  )!;
  return document.querySelector<HTMLElement>(`#stage .card[data-actor-id="${actor.id}"]`)!;
};

beforeEach(async () => {
  document.body.innerHTML = SHELL;
  store.clear();
  const ranks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  store.set(LAST_RANKS_KEY, JSON.stringify({ bright: ranks, dark: ranks }));
  for (const target of new Set<object>([globalThis, window])) {
    Object.defineProperty(target, "localStorage", { configurable: true, value: storage });
  }
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL("http://localhost/?fast");
  await openPhoneBoard();
});

afterEach(() => {
  app.showSetup();
  resetPacingForTests();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("phone card sheet", () => {
  it("opens on the first tap, and only its Play button plays the ability", async () => {
    const play = vi.spyOn(app.dream!, "play");
    tap(readyAbility());
    expect(sheet()?.textContent).toContain("Tap again to play");
    // The finger that opened the sheet cannot also land on Play.
    sheetButton("commit")!.click();
    expect(play).not.toHaveBeenCalled();
    await pause(GUARD_MS);
    sheetButton("commit")!.click();
    expect(play).toHaveBeenCalledTimes(1);
    expect(sheet()).toBeNull();
  });

  it("closes from its Close button without playing", async () => {
    const play = vi.spyOn(app.dream!, "play");
    tap(readyAbility());
    await pause(GUARD_MS);
    sheetButton("close")!.click();
    expect(sheet()).toBeNull();
    expect(document.querySelector(".is-touch-armed")).toBeNull();
    expect(play).not.toHaveBeenCalled();
  });

  it("shows the full rule of the location and of scene cards, with nothing to commit", () => {
    const { snapshot } = app.dream!;
    const place = snapshot.cards[snapshot.zones.activeLocation!]!;
    tap(document.querySelector(`#stage .card[data-card-id="${snapshot.zones.activeLocation}"]`)!);
    expect(sheet()?.textContent).toContain(place.text);
    expect(sheetButton("commit")).toBeNull();

    const cardId = snapshot.zones.scene[0]!;
    const card = document.querySelector(`#stage .card[data-card-id="${cardId}"]`)!;
    tap(card);
    expect(sheet()?.textContent).toContain(snapshot.cards[cardId]!.name);
    expect(sheetButton("commit")).toBeNull();
    // A second tap puts a card that is only being read back down.
    tap(card);
    expect(sheet()).toBeNull();
  });
});

describe("phone pick bar", () => {
  it("names the pick, keeps it open while a sheet closes, and cancels on Cancel", async () => {
    const cardId = app.dream!.snapshot.zones.scene[0]!;
    const answer = app.host!.choose({
      kind: "pickOnBoard",
      title: "Embrace which card?",
      candidateIds: [cardId],
      cancelable: true,
    });
    await until(() => document.querySelector("#stage .card.cand") !== null, "the picker");
    expect(byId("pick-bar").hidden).toBe(false);
    expect(byId("pick-bar-title").textContent).toBe("Embrace which card?");
    expect(byId("bCancelPick").hidden).toBe(false);

    // The first tap outside closes the sheet only.
    tap(document.querySelector("#stage .card.cand")!);
    expect(sheetButton("commit")?.textContent).toBe("Choose");
    tap(byId("stage"));
    expect(sheet()).toBeNull();
    expect(document.querySelector("#stage .card.cand")).not.toBeNull();

    tap(byId("bCancelPick"));
    expect(await answer).toEqual({ kind: "pickOnBoard", cardId: null });
    expect(byId("pick-bar").hidden).toBe(true);
  });

  it("offers no Cancel when the pick is required", async () => {
    const cardId = app.dream!.snapshot.zones.scene[0]!;
    const answer = app.host!.choose({
      kind: "pickOnBoard",
      title: "Which card?",
      candidateIds: [cardId],
      cancelable: false,
    });
    await until(() => document.querySelector("#stage .card.cand") !== null, "the picker");
    expect(byId("bCancelPick").hidden).toBe(true);
    const card = document.querySelector("#stage .card.cand")!;
    tap(card);
    tap(card);
    expect(await answer).toEqual({ kind: "pickOnBoard", cardId });
  });
});

describe("phone menu and locked room", () => {
  it("opens and closes the menu, and closes it on a tap elsewhere", () => {
    tap(byId("bMenu"));
    expect(byId("wrap").dataset.menu).toBe("open");
    expect(byId("bMenu").getAttribute("aria-expanded")).toBe("true");
    tap(byId("stage"));
    expect(byId("wrap").dataset.menu).toBeUndefined();
    expect(byId("bMenu").getAttribute("aria-expanded")).toBe("false");
  });

  it("opens the Lucidity Dial from the menu, and its Close button works without a pointer", () => {
    tap(byId("bMenu"));
    byId("bDial").click();
    expect(byId("wrap").dataset.menu).toBeUndefined();
    expect(byId("wrap").dataset.dial).toBe("open");
    document.querySelector<HTMLButtonElement>(".lucidity-dial-dock__close")!.click();
    expect(byId("wrap").dataset.dial).toBeUndefined();
  });

  it("offers to open the locked room from its pile, once", async () => {
    const { zones } = app.dream!.snapshot;
    expect(zones.lockedRoom.length).toBeGreaterThan(0);
    const top = document.querySelector<HTMLElement>(
      `#stage .card[data-card-id="${zones.lockedRoom.at(-1)}"]`,
    )!;
    top.click();
    const action = document.querySelector<HTMLButtonElement>('#dlg [data-action="pile"]')!;
    expect(action.textContent).toBe("Open the locked room");
    expect(action.disabled).toBe(false);
    action.click();
    await until(() => app.dream!.snapshot.zones.lockedRoom.length === 0, "the locked room to empty");
    expect(app.dream!.snapshot.lockedRoomOpened).toBe(true);
    expect(byId("stage").dataset.room).toBe("spent");
  });
});
