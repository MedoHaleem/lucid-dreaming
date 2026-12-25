// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dreamEnded, dreaming, loadProgress, restart, saveProgress, type CampaignProgress } from "../game/campaign/progress";
import { newRecording } from "../game/campaign/recording";
import { PATIENT_STORIES, type PatientId } from "../game/campaign/story";
import type { Dream } from "../game/dream";
import { createRandom } from "../game/random";
import { wakingOutcome, type DreamEvent, type DreamHost, type DreamSnapshot, type MemoryRanks } from "../game/types";
import { App, type AppOptions } from "./app";
import type { DreamAudio } from "./audio";
import { campaignArtUrl } from "./campaign/campaign-art";
import type { TownStage } from "./campaign/town-stage";
import { resetPacingForTests } from "./pacing";
import { LAST_RANKS_KEY, TUTORIAL_COMPLETED_KEY } from "./setup";

/** The campaign from the title and back, against the real index.html shell and engine. */

const SHELL = /<body[^>]*>([\s\S]*?)<\/body>/
  .exec(readFileSync(resolve(process.cwd(), "index.html"), "utf8"))![1]!
  .replace(/<script[\s\S]*?<\/script>/g, "");

const store = new Map<string, string>();
const storage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, String(value)),
  removeItem: (key: string) => void store.delete(key),
};

interface Internals {
  busy: boolean;
  dream: Dream | null;
  host: DreamHost | null;
  audio: DreamAudio;
  tutorialRun: boolean;
  showSetup(transition?: boolean): void;
  startDream(ranks: MemoryRanks): void;
  showEnd(snapshot: DreamSnapshot): Promise<void>;
  destroy(): void;
}

const query = <T extends HTMLElement = HTMLElement>(selector: string): T | null =>
  document.querySelector<T>(selector);
const get = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const element = query<T>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
};
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

async function until(predicate: () => boolean, label: string, timeoutMs = 4000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await pause(2);
  }
}

const pressEscape = (): void =>
  void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

const isShown = (selector: string): boolean => !get(selector).hidden;
const progress = () => loadProgress(storage);

const healed = (patients: PatientId[]): CampaignProgress =>
  patients.reduce((night, patient) => dreamEnded(night, patient, "bright"), restart());

let app: Internals;

function openTown(options?: AppOptions): void {
  app = new App(options) as unknown as Internals;
  get('#app [data-action="campaign"]').click();
}

/** Clicks through whatever is being said until there is a choice, or nothing left to hear. */
async function readOn(): Promise<void> {
  while (!get(".talk").hidden && !query(".talk__choices button")) {
    get('.talk [data-action="next"]').click();
    await pause(0);
  }
}

async function choose(id: string): Promise<void> {
  get(`.talk [data-option-id="${id}"]`).click();
  await pause(0);
}

/** The memory the player picks from each patient. */
const CARRIED: Record<string, string> = { mariam: "bmem:mariam_2", kamal: "bmem:kamal_3" };

async function talkIntoDream(patient: string): Promise<void> {
  get(`[data-patient="${patient}"] [data-action="talk"]`).click();
  await readOn();
  await choose("dream");
  await readOn();
  await choose("look");
  await readOn();
  await choose(CARRIED[patient]!);
}

async function inDream(): Promise<void> {
  await until(() => app.dream !== null && isShown("#wrap"), "the dream");
  await until(() => {
    if (!app.busy) return true;
    query(
      '#veil:not([hidden]) #dlg button:not(:disabled), #veil:not([hidden]) #dlg .fanc[role="button"], #stage .card.cand',
    )?.click();
    return false;
  }, "the opening scene");
}

/** Ends the running dream with a chosen result, through the App's own ending. */
async function wake(title: string): Promise<void> {
  const { snapshot } = app.dream!;
  await app.showEnd({
    ...snapshot,
    score: { ...snapshot.score, title },
    outcome: { why: "The visions have run out.", title },
  });
}

beforeEach(() => {
  document.body.innerHTML = SHELL;
  store.clear();
  store.set(TUTORIAL_COMPLETED_KEY, "1");
  for (const target of new Set<object>([globalThis, window])) {
    Object.defineProperty(target, "localStorage", { configurable: true, value: storage });
  }
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(
    "http://localhost/?fast",
  );
  vi.spyOn(Math, "random").mockImplementation(createRandom(1).next);
});

afterEach(() => {
  app.showSetup();
  resetPacingForTests();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("campaign on plain pages", () => {
  it("has its own row on the title, beside the untouched modes", () => {
    app = new App() as unknown as Internals;
    const button = get('#app [data-action="campaign"]');
    expect(button.textContent).toContain("The Banisher");
    expect(button.parentElement!.querySelectorAll("button")).toHaveLength(1);
    expect(query("#town"), "nothing is built before it is asked for").toBeNull();
  });

  it("goes title → talk → dream → retry → healed → ending → title", async () => {
    const ranks = JSON.stringify({ bright: [2, 1, 3, 4, 5, 6, 7, 8, 9, 10], dark: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    store.set(LAST_RANKS_KEY, ranks);
    openTown();
    expect(isShown("#town")).toBe(true);
    expect(isShown("#app")).toBe(false);
    expect(isShown("#wrap")).toBe(false);
    get('[data-patient="mariam"] [data-action="dream"]').click();
    expect(app.dream, "no dream before talking").toBeNull();

    await talkIntoDream("mariam");
    await inDream();
    expect(isShown("#town")).toBe(false);
    expect(app.dream!.snapshot.cards["fear:mariam"]?.name).toBe("The Wrong Name");
    const brought = get('#stage [data-card-id="bmem:mariam_2"]');
    expect(brought.getAttribute("aria-label")).toContain("You carried it in.");
    expect(brought.querySelector(".status-badge--carried")?.textContent).toBe("CARRIED");
    expect(document.querySelectorAll("#stage .status-badge--carried")).toHaveLength(1);

    // A bad night: back to town, or straight in again.
    await wake("You wake troubled");
    const actions = (): string[] =>
      [...document.querySelectorAll<HTMLElement>("#dlg [data-action]")].map((b) => b.dataset.action!);
    expect(actions()).toEqual(["return-town", "retry-dream", "journal"]);
    expect(document.activeElement).toBe(get('#dlg [data-action="return-town"]'));
    const first = app.dream;
    get('#dlg [data-action="retry-dream"]').click();
    await until(() => app.dream !== first, "a second dream");
    await inDream();
    expect(app.dream!.snapshot.cards["bmem:mariam_2"]?.carried, "the same memory again").toBe(true);
    await wake("You wake at peace");
    expect(actions()).toEqual(["return-town", "journal"]);
    expect(progress().patients.mariam).toEqual({
      status: "healed",
      tries: 2,
      lastWaking: "bright",
      carry: "bmem:mariam_2",
    });

    const base = vi.spyOn(app.audio, "setSoundtrackMode");
    get('#dlg [data-action="return-town"]').click();
    expect(app.audio.currentCampaignTrack).toBe("peace");
    expect(base, "the base music never starts in between").not.toHaveBeenCalledWith("base");
    expect(isShown("#wrap")).toBe(false);
    await readOn();
    expect(get(".town__progress").textContent).toBe("1/2 at peace");

    await talkIntoDream("kamal");
    await inDream();
    expect(app.dream!.snapshot.cards["fear:kamal"]?.name).toBe("The Empty Chair");
    await wake("You wake at peace");
    get('#dlg [data-action="return-town"]').click();
    await readOn();
    expect(progress().endingSeen).toBe(true);
    await choose("title");
    expect(isShown("#app")).toBe(true);
    expect(query("#town")).toBeNull();
    expect(get("#app h1").textContent).toBe("Lucid Dreaming");
    expect(store.get(LAST_RANKS_KEY)).toBe(ranks);
  }, 20000);

  it("tells the patient's story before the score, and the town knows what ended the dream", async () => {
    openTown();
    await talkIntoDream("kamal");
    await inDream();
    const { zones } = app.dream!;
    const brought = Object.values(app.dream!.snapshot.cards).find((card) => card.carried)!;
    for (const id of ["bmem:kamal_1", "dmem:kamal_0", "fear:kamal"]) zones.moveToMemory(id);
    const why = "The Empty Chair caught up with you. You jolt awake.";
    (app.dream as unknown as { finish(kind: string, why: string): void }).finish("end_fear_caught", why);
    await app.showEnd(app.dream!.snapshot);

    const sheet = get("#dlg");
    const { name } = PATIENT_STORIES.kamal;
    expect(get("#dlg .waking__portrait").getAttribute("src")).toBe(campaignArtUrl("portrait_kamal"));
    expect(document.getElementById(sheet.getAttribute("aria-labelledby")!)!.textContent).toBe("You wake troubled");
    const story = document.getElementById(sheet.getAttribute("aria-describedby")!)!;
    expect([...story.children].map((line) => line.textContent)).toEqual([
      `${name}'s dream is still open.`,
      `${why} Once the fear reaches your memory, the score no longer counts.`,
      `You went in with ${brought.name}, and came back without it.`,
      "Kept: Chalk On your Sleeves.",
    ]);
    expect(get<HTMLDetailsElement>("#dlg details").open).toBe(false);
    expect(get("#dlg details").textContent).toContain("Memories: 1 bright memory, 1 dark memory. Tie, no bonus");
    expect(document.activeElement).toBe(get('#dlg [data-action="return-town"]'));

    // The journal borrows the same dialog and must not keep the story's names.
    get('#dlg [data-action="journal"]').click();
    expect(sheet.hasAttribute("aria-describedby") || sheet.classList.contains("waking")).toBe(false);
    get('#dlg [data-action="close"]').click();
    await until(() => query('#dlg [data-action="return-town"]') !== null, "the results again");
    get('#dlg [data-action="return-town"]').click();
    get('.talk [data-action="next"]').click();
    get('.talk [data-action="next"]').click();
    await pause(0);
    expect(get(".talk__spoken").textContent).toContain(PATIENT_STORIES.kamal.waking.fear[1]!.text);
    expect(progress().patients.kamal).toEqual({ status: "talked", tries: 1, lastWaking: "dark", carry: brought.id });
  }, 15000);

  it("counts a dream played to its end once, however often its ending is reopened", async () => {
    openTown();
    await talkIntoDream("kamal");
    await inDream();
    const ended = () => query('#dlg [data-action="return-town"]') !== null;
    await until(() => {
      if (ended()) return true;
      const prompt = query(
        '#veil:not([hidden]) #dlg button:not(:disabled), #veil:not([hidden]) #dlg .fanc[role="button"], #stage .card.cand',
      );
      if (prompt) prompt.click();
      else if (!app.busy) get("#bEnd").click();
      return false;
    }, "waking", 15000);
    const outcome = wakingOutcome(app.dream!.snapshot.score);
    expect(progress().patients.kamal).toMatchObject({ tries: 1, lastWaking: outcome });

    get('#dlg [data-action="journal"]').click();
    expect(get("#dlg h2").textContent).toBe("Dream journal");
    get('#dlg [data-action="close"]').click();
    await until(ended, "the ending again");
    expect(progress().patients.kamal.tries).toBe(1);
  }, 25000);

  it("leaves a dream part-way without counting it", async () => {
    openTown();
    expect(get("#bLeave").hidden).toBe(true);
    await talkIntoDream("kamal");
    await inDream();
    expect(get("#bLeave").hidden).toBe(false);

    get("#bLeave").click();
    expect(get("#dlg h2").textContent).toBe("Leave this dream?");
    get("#dlg .dlg-cancel").click();
    await pause(0);
    expect(isShown("#wrap")).toBe(true);

    get("#bLeave").click();
    get('#dlg [data-option-id="leave"]').click();
    await pause(0);
    expect(isShown("#wrap")).toBe(false);
    expect(isShown("#town")).toBe(true);
    expect(isShown("#veil")).toBe(false);
    expect(app.dream).toBeNull();
    expect(progress().patients.kamal).toMatchObject({ status: "talked", tries: 0, lastWaking: null });
    expect(document.activeElement).toBe(get('[data-patient="kamal"] [data-action="dream"]'));

    // The town is still whole: straight back in from the list.
    get('[data-patient="kamal"] [data-action="dream"]').click();
    await inDream();
    expect(isShown("#wrap")).toBe(true);
    expect(app.dream!.snapshot.cards["bmem:kamal_3"]?.carried, "the list uses the kept choice").toBe(true);
  }, 15000);

  it("keeps the patient's own room behind the board for as long as the dream lasts", async () => {
    const room = () => query("#stage .bg-place")?.getAttribute("src") ?? null;
    openTown();
    await talkIntoDream("kamal");
    await inDream();
    expect(room()).toContain("room_kamal");
    expect(query(".place-unwinds"), "nothing turns in fast mode").toBeNull();
    await wake("You wake troubled");
    expect(room(), "the ending is still in the dream").toContain("room_kamal");
    const first = app.dream;
    get('#dlg [data-action="retry-dream"]').click();
    await until(() => app.dream !== first, "a second dream");
    await inDream();
    expect(document.querySelectorAll("#stage .bg-place")).toHaveLength(1);
    get("#bLeave").click();
    get('#dlg [data-option-id="leave"]').click();
    await pause(0);
    expect(room()).toBeNull();
    expect(get("#stage").dataset.place).toBeUndefined();

    get('#town [data-action="title"]').click();
    const ranks = Array.from({ length: 10 }, (_, i) => i + 1);
    app.startDream({ bright: ranks, dark: ranks });
    await inDream();
    expect(room(), "a dream of one's own has the painted sky").toBeNull();
    expect(get("#stage").dataset.place).toBeUndefined();
  }, 20000);

  it("holds the dark turn while the player decides whether to leave", async () => {
    openTown();
    await talkIntoDream("kamal");
    await inDream();
    const title = () => query("#veil:not([hidden]) #dlg h2")?.textContent;

    get("#bEnd").click();
    get("#bLeave").click();
    expect(title()).toBe("Leave this dream?");
    expect(document.activeElement).toBe(get("#dlg .dlg-cancel"));
    const { log } = app.dream!.snapshot;
    await pause(150);
    expect(title()).toBe("Leave this dream?");
    expect(app.busy).toBe(true);

    expect(app.dream!.snapshot.log).toEqual(log);

    pressEscape();
    await inDream();
    expect(app.dream!.snapshot.log.length).toBeGreaterThan(log.length);

    get("#bEnd").click();
    get("#bLeave").click();
    get('#dlg [data-option-id="leave"]').click();
    await pause(20);
    expect(isShown("#town")).toBe(true);
    expect(isShown("#veil")).toBe(false);
    expect(progress().patients.kamal.tries).toBe(0);
  }, 15000);

  it("offers the tutorial before the first dream only, and leads back to the patient", async () => {
    store.delete(TUTORIAL_COMPLETED_KEY);
    openTown();
    await talkIntoDream("mariam");
    expect(isShown("#veil")).toBe(true);
    expect(get("#dlg .dlg-cancel").textContent).toBe("Not yet");
    pressEscape();
    await pause(0);
    expect(isShown("#veil")).toBe(false);
    expect(app.dream).toBeNull();
    expect(isShown("#town")).toBe(true);

    get('[data-patient="mariam"] [data-action="dream"]').click();
    get('#dlg [data-option-id="tutorial"]').click();
    await until(() => query(".tutorial-coach-panel") !== null && !app.busy, "the tutorial");
    expect(isShown("#town")).toBe(false);
    expect(get("#bLeave").hidden).toBe(true);
    get('[data-tutorial-action="exit"]').click();
    expect(isShown("#town")).toBe(true);
    expect(query(".tutorial-coach-panel")).toBeNull();

    get('[data-patient="mariam"] [data-action="dream"]').click();
    get('#dlg [data-option-id="tutorial"]').click();
    await until(() => app.tutorialRun && !app.busy, "the tutorial again");
    await wake("You wake at peace");
    expect(progress().patients.mariam.tries, "the tutorial is not her dream").toBe(0);
    get('#dlg [data-action="start-real"]').click();
    await until(() => !app.tutorialRun, "her dream");
    await inDream();
    expect(app.dream!.snapshot.cards["fear:mariam"]).toBeDefined();
  }, 20000);

  it("does not ask again once the player knows the rules", async () => {
    store.delete(TUTORIAL_COMPLETED_KEY);
    openTown();
    await talkIntoDream("mariam");
    get('#dlg [data-option-id="rules"]').click();
    await inDream();
    get("#bLeave").click();
    get('#dlg [data-option-id="leave"]').click();
    await pause(0);
    get('[data-patient="mariam"] [data-action="dream"]').click();
    await inDream();
    expect(isShown("#wrap")).toBe(true);
  }, 15000);

  it("keeps the sound button of the town and of the dream in step", async () => {
    openTown();
    get('#town [data-action="mute"]').click();
    expect(app.audio.isMuted).toBe(true);
    expect(get("#bAudio").textContent).toBe("Sound: Muted");
    await talkIntoDream("mariam");
    await inDream();
    get("#bAudio").click();
    get("#bLeave").click();
    get('#dlg [data-option-id="leave"]').click();
    await pause(0);
    expect(get('#town [data-action="mute"]').textContent).toBe("Sound: On");
  }, 15000);

  it("passes the town from the App options and frees it at the title", async () => {
    const stage: TownStage = {
      resume: vi.fn(),
      suspend: vi.fn(),
      focus: vi.fn(),
      speak: vi.fn(),
      settle: vi.fn(),
      playEnding: vi.fn(),
      playDream: vi.fn(),
      fallAsleep: vi.fn(async () => {}),
      dispose: vi.fn(),
    };
    openTown({ createTown: async () => stage });
    await until(() => get("#town").dataset.view === "street", "the street");
    expect(stage.resume).toHaveBeenCalledTimes(1);
    get('#town [data-action="title"]').click();
    expect(stage.dispose).toHaveBeenCalledTimes(1);
    expect(isShown("#app")).toBe(true);
    expect(query("#town")).toBeNull();
  });

  it("tells the title page how far the night has come", async () => {
    const subtitle = () => get('#app [data-action="campaign"] small').textContent;
    app = new App() as unknown as Internals;
    expect(subtitle()).toBe("A story in a town that cannot sleep");
    saveProgress(storage, healed(["mariam"]));
    app.showSetup();
    expect(subtitle()).toBe("Continue the night: 1 of 2 at peace");
    saveProgress(storage, healed(["mariam", "kamal"]));
    app.showSetup();
    expect(subtitle()).toBe("The town sleeps. Walk it again");
  });

  it("walks a healed dream again without touching the story", async () => {
    saveProgress(storage, healed(["mariam", "kamal"]));
    openTown();
    await readOn();
    await choose("stay");
    get('[data-patient="kamal"] [data-action="dream"]').click();
    await inDream();
    expect(get("#wrap").textContent).toContain("Ustaz Kamal Mansour's dream · Round");
    await wake("You wake troubled");
    expect(get("#dlg .end-note").textContent).toContain("still at peace");
    get('#dlg [data-action="return-town"]').click();
    expect(get(".talk").hidden).toBe(true);
    expect(progress().patients.kamal.status).toBe("healed");
    expect(get(".town__progress").textContent).toBe("2/2 at peace");
  }, 15000);

  it("offers practice after a lost dream, only to somebody who never had it", async () => {
    store.delete(TUTORIAL_COMPLETED_KEY);
    openTown();
    await talkIntoDream("mariam");
    get('#dlg [data-option-id="rules"]').click();
    await inDream();
    await wake("You wake troubled");
    expect(get("#dlg .end-note").textContent).toBe("Mariam Adel's dream is still open.");
    get('#dlg [data-action="practise"]').click();
    await until(() => app.tutorialRun && !app.busy, "the tutorial");
    get('[data-tutorial-action="exit"]').click();
    expect(isShown("#town")).toBe(true);
    expect(progress().patients.mariam).toMatchObject({ status: "talked", tries: 1 });

    store.set(TUTORIAL_COMPLETED_KEY, "1");
    get('[data-patient="mariam"] [data-action="dream"]').click();
    await inDream();
    await wake("You wake troubled");
    expect(query('#dlg [data-action="practise"]')).toBeNull();
  }, 20000);

  it("opens the options in a dream and waits with everything else", async () => {
    openTown();
    await talkIntoDream("kamal");
    await inDream();
    get("#bEnd").click();
    get("#bOptions").click();
    expect(get("#dlg h2").textContent).toBe("Options");
    const { log } = app.dream!.snapshot;
    await pause(150);
    expect(app.dream!.snapshot.log).toEqual(log);
    get('#dlg [data-action="mute"]').click();
    expect(get("#bAudio").textContent).toBe("Sound: Muted");
    pressEscape();
    await inDream();
    expect(app.dream!.snapshot.log.length).toBeGreaterThan(log.length);
  }, 15000);

  it("asks before the page is closed only when a patient's dream could not be kept", async () => {
    const asks = (): boolean => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    openTown();
    expect(asks()).toBe(false);
    await talkIntoDream("kamal");
    await inDream();
    expect(asks()).toBe(false);

    const full = vi.spyOn(storage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    get("#bEnd").click();
    await inDream();
    expect(app.dream!.snapshot.round, "it plays on all the same").toBe(2);
    expect(asks()).toBe(true);
    full.mockRestore();
    get("#bEnd").click();
    await inDream();
    expect(asks()).toBe(false);
    await wake("You wake troubled");
    expect(asks()).toBe(false);
  }, 15000);

  it("takes the browser's Back button for what the player opened last", async () => {
    const back = (): void => {
      const { lucidDreaming = 1 } = (history.state ?? {}) as { lucidDreaming?: number };
      window.dispatchEvent(new PopStateEvent("popstate", { state: { lucidDreaming: lucidDreaming - 1 } }));
      history.replaceState({ lucidDreaming: lucidDreaming - 1 }, "");
    };
    const click = () => window.dispatchEvent(new Event("pointerup"));
    const title = () => query("#veil:not([hidden]) #dlg h2")?.textContent;
    openTown();
    for (let i = 0; i < 3; i++) click();
    await talkIntoDream("kamal");
    await inDream();
    get("#bOptions").click();
    expect(title()).toBe("Options");
    back();
    await pause(0);
    expect(isShown("#veil")).toBe(false);
    back();
    expect(title()).toBe("Leave this dream?");
    back();
    await pause(0);
    expect(isShown("#veil")).toBe(false);
    expect(isShown("#wrap")).toBe(true);
  }, 15000);

  describe("a dream that the page was closed on", () => {
    const heading = () => query("#veil:not([hidden]) #dlg h2")?.textContent;
    /** The page goes, whatever is on it, and is opened again. */
    async function reload(): Promise<void> {
      app.destroy();
      document.body.innerHTML = SHELL;
      openTown();
      await pause(20);
    }
    const board = (): unknown => ({
      cards: [...document.querySelectorAll<HTMLElement>("#stage [data-card-id]")]
        .map(({ dataset, classList, textContent }) => [
          dataset.cardId,
          [...classList].filter((name) => !name.startsWith("is-flipping")).sort().join(" "),
          textContent,
        ])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      piles: [...document.querySelectorAll<HTMLElement>("#stage [data-count]")].map(({ dataset }) => dataset.count),
      acts: get("#acts").textContent,
    });

    it("goes on where it was, as if nothing had happened", async () => {
      openTown();
      await talkIntoDream("kamal");
      await inDream();
      get("#bEnd").click();
      await inDream();
      const { snapshot } = app.dream!;
      const shown = board();
      store.delete(TUTORIAL_COMPLETED_KEY);

      await reload();
      expect(heading()).toBe("A dream is still open");
      expect(progress().patients.kamal.tries).toBe(0);
      get('#dlg [data-option-id="kamal"]').click();
      await until(() => app.dream !== null, "the dream");
      expect(heading(), "whoever is dreaming is not asked for the rules").toBeUndefined();
      expect(app.busy).toBe(false);
      expect(app.dream!.snapshot).toEqual(snapshot);
      expect(board()).toEqual(shown);
      expect(get("#wrap").textContent).toContain("Ustaz Kamal Mansour's dream · Round 2");
      expect(app.audio.currentDreamer).toBe("kamal");

      get("#bEnd").click();
      await inDream();
      expect(app.dream!.snapshot.round).toBe(3);
      await wake("You wake troubled");
      expect(progress().patients.kamal).toMatchObject({ tries: 1, lastWaking: "dark" });
      await reload();
      expect(heading()).toBeUndefined();
      expect(row("kamal").textContent).toBe("Enter dream");
    }, 20000);

    it("takes an interrupted action again from its start, with the same draws", async () => {
      openTown();
      await talkIntoDream("mariam");
      await inDream();
      const before = app.dream!.snapshot;
      get("#bEnd").click();
      await reload();
      get('#dlg [data-option-id="mariam"]').click();
      await until(() => app.dream !== null, "the dream");
      expect(app.dream!.snapshot).toEqual(before);
    }, 15000);

    it("begins with the same cards when it was closed before the first scene was over", async () => {
      openTown();
      await talkIntoDream("mariam");
      await inDream();
      const { snapshot } = app.dream!;
      const { seed, carry, steps } = progress().patients.mariam.dream!;
      expect(steps).toHaveLength(1);
      saveProgress(storage, dreaming(progress(), "mariam", newRecording("mariam", seed, carry)));
      await reload();
      get('#dlg [data-option-id="mariam"]').click();
      await until(() => app.dream !== null, "the dream");
      await inDream();
      expect(app.dream!.snapshot).toEqual(snapshot);
    }, 15000);

    it("waits for as long as the player stays in town, and is gone once they leave it", async () => {
      openTown();
      await talkIntoDream("kamal");
      await inDream();
      await reload();
      get("#dlg .dlg-cancel").click();
      await pause(0);
      expect(isShown("#veil")).toBe(false);
      expect(document.activeElement).toBe(row("kamal"));
      expect(row("kamal").textContent).toBe("Continue the dream");
      row("kamal").click();
      await until(() => app.dream !== null, "the dream");

      get("#bLeave").click();
      get('#dlg [data-option-id="leave"]').click();
      await pause(0);
      expect(progress().patients.kamal).toMatchObject({ status: "talked", tries: 0 });
      expect(progress().patients.kamal.dream).toBeUndefined();
      expect(row("kamal").textContent).toBe("Enter dream");
    }, 15000);

    it("is given up only once a new one has been dealt", async () => {
      openTown();
      await talkIntoDream("kamal");
      await inDream();
      const old = progress().patients.kamal.dream!;
      store.delete(TUTORIAL_COMPLETED_KEY);
      await reload();
      pressEscape();
      await pause(0);
      const anew = async (): Promise<void> => {
        get('[data-patient="kamal"] [data-action="talk"]').click();
        await readOn();
        await choose("new");
        await readOn();
        await choose(CARRIED.kamal!);
        await until(() => heading() === "Do you know how to dream?", "the question");
      };
      await anew();
      pressEscape();
      await pause(0);
      expect(progress().patients.kamal.dream, "not yet costs nothing").toEqual(old);
      expect(row("kamal").textContent).toBe("Continue the dream");
      await anew();
      get('#dlg [data-option-id="rules"]').click();
      await inDream();
      expect(progress().patients.kamal.dream!.seed).not.toBe(old.seed);
    }, 20000);

    it("stays open while the player dreams for somebody else", async () => {
      openTown();
      await talkIntoDream("kamal");
      await inDream();
      await reload();
      pressEscape();
      await pause(0);
      await talkIntoDream("mariam");
      await inDream();
      await reload();
      expect(heading()).toBe("Two dreams are still open");
      get('#dlg [data-option-id="kamal"]').click();
      await until(() => app.dream !== null, "his dream");
      expect(app.dream!.snapshot.cards["fear:kamal"]).toBeDefined();
      expect(progress().patients.mariam.dream).toBeDefined();
    }, 20000);

    it("is dropped quietly when it no longer leads where it did", async () => {
      openTown();
      await talkIntoDream("kamal");
      await inDream();
      const saved = JSON.parse(store.get("ld_campaign")!);
      saved.patients.kamal.dream.print = "older";
      store.set("ld_campaign", JSON.stringify(saved));
      const complain = vi.spyOn(console, "error");
      await reload();
      expect(heading()).toBeUndefined();
      expect(row("kamal").textContent).toBe("Enter dream");
      expect(progress().patients.kamal).toMatchObject({ status: "talked", carry: "bmem:kamal_3" });
      expect(progress().patients.kamal.dream).toBeUndefined();
      row("kamal").click();
      await inDream();
      expect(app.dream!.snapshot.round).toBe(1);
      expect(complain).not.toHaveBeenCalled();
    }, 15000);

    const row = (patient: PatientId): HTMLElement => get(`[data-patient="${patient}"] [data-action="dream"]`);
  });

  it("does not count a dream that ended while the player was leaving it", async () => {
    openTown();
    await talkIntoDream("kamal");
    await inDream();
    get("#bLeave").click();
    const { snapshot } = app.dream!;
    const { host } = app;
    vi.spyOn(app.dream!, "snapshot", "get").mockReturnValue({ ...snapshot, outcome: { why: "", title: "You wake troubled" } });
    const ended = host!.present({ type: "finished" } as DreamEvent);
    get('#dlg [data-option-id="leave"]').click();
    await ended;
    await pause(5);
    expect(isShown("#town")).toBe(true);
    expect(progress().patients.kamal).toMatchObject({ status: "talked", tries: 0, lastWaking: null });
  }, 15000);
});
