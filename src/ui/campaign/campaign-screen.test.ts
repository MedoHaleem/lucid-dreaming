// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dreamEnded,
  dreaming,
  endingSeen,
  loadProgress,
  restart,
  saveProgress,
  talked,
  type CampaignProgress,
  type ProgressStorage,
} from "../../game/campaign/progress";
import { newRecording } from "../../game/campaign/recording";
import { CAMPAIGN_ENDING, PATIENT_STORIES } from "../../game/campaign/story";
import { TOWNSPEOPLE, TOWNSPERSON_IDS, type TownspersonId } from "../../game/campaign/townspeople";
import { CampaignScreen, type CampaignScreenOptions } from "./campaign-screen";
import type { SoundOutput } from "./town-sound";
import type { TownStage, TownStageFactory, TownStageOptions } from "./town-stage";

const { mariam, kamal } = PATIENT_STORIES;

const query = <T extends HTMLElement = HTMLElement>(selector: string): T | null =>
  document.querySelector<T>(selector);
const get = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const element = query<T>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
};
const row = (patient: string, action: string): HTMLButtonElement =>
  get(`[data-patient="${patient}"] [data-action="${action}"]`);
const hud = (action: string): HTMLButtonElement => get(`.town__hud [data-action="${action}"]`);
const talk = (): HTMLElement => get(".talk");
const line = (): string => get(".talk__line").textContent ?? "";
const spoken = (): string => get(".talk__spoken").textContent ?? "";
const choice = (id: string): HTMLButtonElement => get(`.talk [data-option-id="${id}"]`);
/** The memories the patients offer to carry in. */
const CHILD = "bmem:mariam_0";
const VOICE_NOTE = "bmem:mariam_2";
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  document.body.dispatchEvent(event);
  return event;
}

async function click(button: HTMLElement): Promise<void> {
  button.click();
  await settle();
}

/** Reads on until there is something to choose, or the panel closes. */
async function readOn(): Promise<string[]> {
  const heard: string[] = [];
  while (!talk().hidden && !query(".talk__choices button")) {
    heard.push(line());
    await click(get('.talk [data-action="next"]'));
  }
  return heard;
}

let storage: ProgressStorage;
let screen: CampaignScreen;
let calls: ReturnType<typeof freshCalls>;
let sound: { [K in keyof SoundOutput]: ReturnType<typeof vi.fn<SoundOutput[K]>> };

const freshCalls = () => ({
  onDream: vi.fn<CampaignScreenOptions["onDream"]>(),
  onTitle: vi.fn<CampaignScreenOptions["onTitle"]>(),
});

function openScreen(options: Partial<CampaignScreenOptions> = {}, saved?: CampaignProgress): void {
  if (saved) saveProgress(storage, saved);
  let muted = false;
  calls = freshCalls();
  sound = { play: vi.fn(), music: vi.fn(), ambience: vi.fn() };
  screen = new CampaignScreen({
    ...calls,
    onClick: vi.fn(),
    onMute: () => (muted = !muted),
    isMuted: () => muted,
    onOptions: vi.fn(async () => {}),
    sound,
    storage,
    reducedMotion: true,
    ...options,
  });
  screen.open();
}

function fakeTown(): { factory: TownStageFactory; stage: TownStage; options: () => TownStageOptions } {
  let given: TownStageOptions | null = null;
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
  return {
    stage,
    factory: vi.fn(async (options: TownStageOptions) => {
      given = options;
      return stage;
    }),
    options: () => given!,
  };
}

const metMariam = talked(restart(), "mariam");
const healedMariam = dreamEnded(metMariam, "mariam", "bright");
const healedBoth = dreamEnded(healedMariam, "kamal", "bright");

beforeEach(() => {
  document.body.innerHTML =
    '<div id="app-root"></div><div id="veil" hidden><div id="dlg"></div></div>';
  const kept = new Map<string, string>();
  storage = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
  };
});

afterEach(() => {
  screen.close();
  vi.useRealTimers();
});

describe("a dream that is still open", () => {
  const openFor = (patient: "mariam" | "kamal", from = metMariam): CampaignProgress =>
    dreaming(from, patient, newRecording(patient, 5));
  const asked = (): string | null => (get("#veil").hidden ? null : get("#dlg h2").textContent);

  it("is offered beside the patient, and is entered without falling asleep again", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory, reducedMotion: false }, openFor("mariam"));
    await settle();
    expect(asked()).toBe("A dream is still open");
    expect(get("#town").dataset.view).toBe("street");
    expect(town.stage.resume).toHaveBeenLastCalledWith(expect.anything(), { beside: "mariam", hold: false });
    expect(town.stage.focus, "a close-up takes walking away").toHaveBeenLastCalledWith("mariam");
    await click(get('#dlg [data-option-id="mariam"]'));
    expect(town.stage.fallAsleep).not.toHaveBeenCalled();
    expect(calls.onDream).toHaveBeenCalledExactlyOnceWith("mariam", "back");
  });

  it("gives the street back to a player who stays", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory }, openFor("mariam"));
    await settle();
    vi.mocked(town.stage.resume).mockClear();
    press("Escape");
    await settle();
    expect(asked()).toBeNull();
    expect(town.stage.focus).toHaveBeenLastCalledWith(null);
    expect(town.stage.resume).toHaveBeenCalledTimes(1);
    expect(screen.openDream("mariam")).toBeDefined();
  });

  it("does not interrupt a player who is talking by the time the town is there", async () => {
    let arrive!: (stage: TownStage) => void;
    const { stage } = fakeTown();
    openScreen({ createTown: () => new Promise((resolve) => (arrive = resolve)) }, openFor("mariam"));
    await click(hud("patients"));
    await click(row("kamal", "talk"));
    arrive(stage);
    await settle();
    expect(asked()).toBeNull();
    expect(talk().hidden).toBe(false);
  });

  it("can be gone on with or given up for a new one in a talk", async () => {
    openScreen({}, openFor("mariam"));
    await settle();
    await click(get("#dlg .dlg-cancel"));
    expect(get('[data-patient="mariam"] .patient__state').textContent).toContain("It waits for you");
    expect(query('[data-patient="mariam"] .patient__carry'), "the memory is in that dream already").toBeNull();

    const wayBack = async (patient: "mariam" | "kamal"): Promise<(string | null)[]> => {
      await click(row(patient, "talk"));
      await readOn();
      return [...document.querySelectorAll(".talk__choices button span")].map((label) => label.textContent);
    };
    expect(await wayBack("mariam")).toEqual(["Continue the dream", "Begin a new dream", "Not right now"]);
    await click(choice("later"));
    await wayBack("mariam");
    await click(choice("new"));
    await readOn();
    await click(choice("later"));
    expect(screen.openDream("mariam"), "changing one's mind costs nothing").toBeDefined();
    await wayBack("mariam");
    await click(choice("continue"));
    expect(calls.onDream).toHaveBeenLastCalledWith("mariam", "back");
    expect(screen.openDream("mariam")).toBeDefined();
    screen.resume("mariam");
    await wayBack("mariam");
    await click(choice("new"));
    await readOn();
    await click(choice(VOICE_NOTE));
    expect(calls.onDream).toHaveBeenCalledTimes(2);
    expect(calls.onDream).toHaveBeenLastCalledWith("mariam", "new");
    expect(screen.openDream("mariam"), "it waits until the new one is dealt").toBeDefined();
  });

  it("belongs to a patient at peace as well", async () => {
    openScreen({}, openFor("mariam", healedMariam));
    await settle();
    await click(get("#dlg .dlg-cancel"));
    expect(get('[data-patient="mariam"] .patient__state').textContent).toBe("At peace");
    expect(row("mariam", "dream").textContent).toBe("Continue the dream");
    await click(row("mariam", "talk"));
    await readOn();
    expect(choice("later").textContent).toContain("Good night");
    await click(choice("continue"));
    expect(calls.onDream).toHaveBeenCalledExactlyOnceWith("mariam", "back");
  });

  it("is forgotten by beginning again", async () => {
    openScreen({}, openFor("mariam"));
    await settle();
    await click(get("#dlg .dlg-cancel"));
    await click(hud("begin-again"));
    await click(get('#dlg [data-option-id="restart"]'));
    expect(loadProgress(storage)).toEqual(restart());
  });
});

describe("patient list", () => {
  it("is the whole campaign when no town can be drawn", () => {
    openScreen();
    expect(document.querySelectorAll("#app-root > #town")).toHaveLength(1);
    expect(get(".town__list").hidden).toBe(false);
    expect(hud("patients").hidden).toBe(true);
    expect(get(".town__progress").textContent).toBe("0/2 at peace");
    const card = get('[data-patient="kamal"]').textContent;
    for (const text of [kamal.name, kamal.role, kamal.place, kamal.rumour, "Not met yet"]) {
      expect(card).toContain(text);
    }
    expect(row("mariam", "talk").disabled).toBe(false);
    expect(row("mariam", "dream").disabled).toBe(true);
    expect(row("kamal", "dream").disabled).toBe(true);
    expect(document.activeElement?.tagName).toBe("H2");
  });

  it("opens a dream only for the patient who gave permission", async () => {
    openScreen({}, metMariam);
    expect(row("mariam", "dream").disabled).toBe(false);
    expect(row("kamal", "dream").disabled).toBe(true);
    await click(row("mariam", "dream"));
    expect(calls.onDream).toHaveBeenCalledExactlyOnceWith("mariam", "new");
  });

  it("shows how each dream went, and offers a healed one only as a second walk", () => {
    openScreen({}, dreamEnded(healedMariam, "kamal", "dark"));
    expect(get(".town__progress").textContent).toBe("1/2 at peace");
    expect(get('[data-patient="mariam"]').textContent).toContain("At peace");
    expect(row("mariam", "dream").textContent).toBe("Dream again");
    expect(row("mariam", "dream").classList).not.toContain("go");
    expect(get('[data-patient="kamal"]').textContent).toContain("You woke troubled");
    expect(row("kamal", "dream").disabled).toBe(false);
  });

  it("drops the rumour once a patient has been met, and the errand once everyone sleeps", () => {
    openScreen({}, metMariam);
    expect(get('[data-patient="mariam"]').textContent).not.toContain(mariam.rumour);
    expect(get('[data-patient="kamal"]').textContent).toContain(kamal.rumour);
    expect(get(".town__intro").hidden).toBe(false);
    screen.close();

    openScreen({}, endingSeen(healedBoth));
    expect(query(".patient__rumour")).toBeNull();
    expect(get(".town__intro").hidden).toBe(true);
  });

  it("starts over only after a confirmation", async () => {
    openScreen();
    expect(hud("begin-again").hidden).toBe(true);
    screen.close();

    openScreen({}, healedMariam);
    await click(hud("begin-again"));
    expect(get("#veil").hidden).toBe(false);
    expect(document.activeElement, "a second Enter keeps it").toBe(get("#dlg .dlg-cancel"));
    await click(get("#dlg .dlg-cancel"));
    expect(loadProgress(storage)).toEqual(healedMariam);

    await click(hud("begin-again"));
    expect(press("Escape").defaultPrevented).toBe(true);
    await settle();
    expect(get("#veil").hidden).toBe(true);
    expect(loadProgress(storage)).toEqual(healedMariam);

    await click(hud("begin-again"));
    await click(get('#dlg [data-option-id="restart"]'));
    expect(loadProgress(storage)).toEqual(restart());
    expect(row("mariam", "dream").disabled).toBe(true);
    expect(hud("begin-again").hidden).toBe(true);
  });

  it("starts a new campaign from a damaged save", () => {
    storage.setItem("ld_campaign", '{"version":1,"patients":{"mariam":');
    openScreen();
    expect(get(".town__progress").textContent).toBe("0/2 at peace");
  });

  it("mutes from the bar and goes back to the title", async () => {
    openScreen();
    await click(hud("mute"));
    expect(hud("mute").textContent).toBe("Sound: Muted");
    expect(hud("mute").getAttribute("aria-pressed")).toBe("true");
    await click(hud("title"));
    expect(calls.onTitle).toHaveBeenCalledTimes(1);
  });
});

describe("conversation", () => {
  it("runs from the opening through the questions to permission", async () => {
    openScreen();
    await click(row("mariam", "talk"));
    expect(talk().getAttribute("role")).toBe("dialog");
    expect(talk().getAttribute("aria-label")).toBe(mariam.name);
    expect(get(".town__list").hidden).toBe(true);
    expect(await readOn()).toEqual(mariam.opening.map(({ text }) => text));

    expect(choice("look").disabled).toBe(true);
    expect(choice("look").textContent).toContain("May I look?");
    await click(choice("start"));
    expect(line()).toBe(mariam.questions[1]!.answer[0]!.text);
    expect(get(".talk__speaker").textContent).toBe(mariam.name);
    await readOn();
    expect(choice("start").dataset.asked).toBe("true");
    expect(choice("dream").dataset.asked).toBeUndefined();
    // The keyboard waits at something not asked yet.
    expect(document.activeElement).toBe(choice("dream"));

    await click(choice("look"));
    expect(await readOn()).toEqual([...mariam.consent, ...mariam.offer].map(({ text }) => text));
    expect(loadProgress(storage).patients.mariam.status).toBe("talked");
    expect(calls.onDream).not.toHaveBeenCalled();
    await click(choice(CHILD));
    expect(calls.onDream).toHaveBeenCalledExactlyOnceWith("mariam", "new");
    expect(talk().hidden).toBe(true);
  });

  it("can be declined, and then the dream stays open", async () => {
    openScreen({}, metMariam);
    await click(row("mariam", "talk"));
    expect(await readOn()).toEqual([...mariam.again, ...mariam.offer].map(({ text }) => text));
    expect(get('.talk [data-action="leave"]').hidden, "Not right now says it already").toBe(true);
    await click(choice("later"));
    expect(calls.onDream).not.toHaveBeenCalled();
    expect(get(".town__list").hidden).toBe(false);
    expect(document.activeElement).toBe(row("mariam", "dream"));
  });

  it("makes small talk with someone at peace, and may walk their dream again", async () => {
    openScreen({}, healedMariam);
    await click(row("mariam", "talk"));
    expect(await readOn()).toEqual(mariam.healed.map(({ text }) => text));
    await click(choice("later"));
    expect(talk().hidden).toBe(true);
    expect(document.activeElement).toBe(row("mariam", "talk"));

    await click(row("mariam", "talk"));
    await readOn();
    await click(choice("enter"));
    expect(await readOn()).toEqual(mariam.offer.map(({ text }) => text));
    await click(choice(VOICE_NOTE));
    expect(calls.onDream).toHaveBeenCalledExactlyOnceWith("mariam", "new");
    expect(loadProgress(storage).patients.mariam).toMatchObject({ status: "healed", carry: VOICE_NOTE });
  });

  it("offers the same two memories whichever question was asked, and keeps the one chosen", async () => {
    for (const { id: asked } of mariam.questions) {
      openScreen({}, restart());
      await click(row("mariam", "talk"));
      await readOn();
      await click(choice(asked));
      await readOn();
      await click(choice("look"));
      await readOn();
      const offered = [...document.querySelectorAll<HTMLElement>(".talk__choices button")];
      expect(offered.map((button) => button.dataset.optionId)).toEqual([CHILD, VOICE_NOTE, "later"]);
      expect(offered[0]!.textContent).toContain("the Child Who Got Better");
      await click(choice(CHILD));
      expect(screen.carriedInto("mariam")).toBe(CHILD);
      expect(loadProgress(storage).patients.mariam.carry).toBe(CHILD);
      screen.close();
    }
  });

  it("names the memory on the patient list, and lets another talk change it", async () => {
    openScreen({}, metMariam);
    const card = (): string => get('[data-patient="mariam"]').textContent!;
    expect(card()).toContain("You carry no memory in yet");
    await click(row("mariam", "talk"));
    await readOn();
    await click(choice(CHILD));
    screen.suspend();
    screen.resume("mariam");
    expect(card()).toContain("You carry “the Child Who Got Better”");
    await click(row("mariam", "talk"));
    await readOn();
    await click(choice("later"));
    expect(screen.carriedInto("mariam"), "not now changes nothing").toBe(CHILD);
    await click(row("mariam", "talk"));
    await readOn();
    await click(choice(VOICE_NOTE));
    expect(screen.carriedInto("mariam")).toBe(VOICE_NOTE);
  });

  it("does not tell the story of a healed patient a second time", async () => {
    openScreen({}, healedMariam);
    screen.suspend();
    expect(screen.recordWaking("mariam", "dark")).toContain("still at peace");
    screen.resume("mariam", "dark");
    expect(talk().hidden).toBe(true);
    expect(get('[data-patient="mariam"]').textContent).toContain("At peace");
    expect(sound.music).toHaveBeenLastCalledWith("town");
  });

  it("plays by keyboard alone", async () => {
    openScreen();
    await click(row("kamal", "talk"));
    for (const { text } of kamal.opening) {
      expect(line()).toBe(text);
      expect(press("Enter").defaultPrevented).toBe(true);
      await settle();
    }
    press("4");
    await settle();
    expect(query(".talk__choices button"), "4 is not open before a question").not.toBeNull();
    press("1");
    await settle();
    for (const _ of kamal.questions[0]!.answer) {
      press(" ");
      await settle();
    }
    press("4");
    await settle();
    await readOn();
    press("1");
    await settle();
    expect(calls.onDream).toHaveBeenCalledExactlyOnceWith("kamal", "new");
  });

  it("leaves on Escape without giving permission, and stops listening", async () => {
    openScreen();
    await click(row("kamal", "talk"));
    press("Escape");
    await settle();
    expect(talk().hidden).toBe(true);
    expect(loadProgress(storage).patients.kamal.status).toBe("new");
    expect(document.activeElement).toBe(row("kamal", "talk"));
    expect(press("Enter").defaultPrevented).toBe(false);
  });

  it("does not run on while a key is held, or while a dialog is over it", async () => {
    openScreen();
    await click(row("kamal", "talk"));
    press("Enter", { repeat: true });
    await settle();
    expect(line()).toBe(kamal.opening[0]!.text);
    get("#veil").hidden = false;
    press("Enter");
    press("Escape");
    await settle();
    expect(line()).toBe(kamal.opening[0]!.text);
    expect(talk().hidden).toBe(false);
  });

  it("does not let a double click on Next press the answer that takes its place", async () => {
    vi.useFakeTimers();
    openScreen({}, metMariam);
    row("mariam", "talk").click();
    const tap = async (button: HTMLElement): Promise<void> => {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      await vi.advanceTimersByTimeAsync(0);
    };
    for (const _ of [...mariam.again, ...mariam.offer]) await tap(get('.talk [data-action="next"]'));
    await tap(choice("later"));
    expect(talk().hidden).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    await tap(choice("later"));
    expect(talk().hidden).toBe(true);
  });

  it("does not let quick tapping of Enter press the answer after the last line", async () => {
    vi.useFakeTimers();
    openScreen({}, metMariam);
    row("mariam", "talk").click();
    for (const _ of [...mariam.again, ...mariam.offer]) {
      press("Enter");
      await vi.advanceTimersByTimeAsync(0);
    }
    const answer = choice(CHILD);
    const tap = (key: string): boolean => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      answer.dispatchEvent(event);
      return !event.defaultPrevented;
    };
    await vi.advanceTimersByTimeAsync(130);
    expect(tap("Enter")).toBe(false);
    expect(tap(" ")).toBe(false);
    await vi.advanceTimersByTimeAsync(400);
    expect(tap("Enter")).toBe(true);
  });

  it("writes a line out, but tells screen readers once", async () => {
    vi.useFakeTimers();
    openScreen({ reducedMotion: false });
    row("mariam", "talk").click();
    const { text } = mariam.opening[0]!;
    const written = (): string => get(".talk__line > span").textContent ?? "";
    expect(written()).toBe("");
    expect(line()).toBe(text);
    expect(spoken()).toBe(text);
    expect(get(".talk__line").getAttribute("aria-hidden")).toBe("true");
    vi.advanceTimersByTime(240);
    expect(written().length).toBeGreaterThan(5);
    expect(written().length).toBeLessThan(text.length);
    // The first press finishes the line, the second moves on.
    press("Enter");
    expect(written()).toBe(text);
    press("Enter");
    await vi.advanceTimersByTimeAsync(0);
    expect(spoken()).toBe(`${mariam.name}: ${mariam.opening[1]!.text}`);
    vi.advanceTimersByTime(5000);
    expect(written()).toBe(mariam.opening[1]!.text);
  });
});

describe("coming back from a dream", () => {
  it("plays the lines for that waking and offers another try", async () => {
    openScreen({}, metMariam);
    await click(row("mariam", "dream"));
    screen.suspend();
    expect(get("#town").hidden).toBe(true);
    screen.recordWaking("mariam", "tie");
    screen.resume("mariam", "tie");
    expect(get("#town").hidden).toBe(false);
    expect(await readOn()).toEqual([...mariam.waking.tie, ...mariam.offer].map(({ text }) => text));
    await click(choice(CHILD));
    expect(calls.onDream).toHaveBeenCalledTimes(2);
    expect(loadProgress(storage).patients.mariam).toEqual({
      status: "talked",
      tries: 1,
      lastWaking: "tie",
      carry: CHILD,
    });
  });

  it("tells a dream the fear ended from one lost on points, and asks again after both", async () => {
    for (const scene of ["fear", "dark"] as const) {
      openScreen({}, metMariam);
      screen.suspend();
      screen.recordWaking("mariam", "dark");
      screen.resume("mariam", scene);
      expect(await readOn()).toEqual([...mariam.waking[scene], ...mariam.offer].map(({ text }) => text));
      expect(choice(CHILD).disabled).toBe(false);
      screen.close();
    }
  });

  it("says nothing about a dream that was left", () => {
    openScreen({}, metMariam);
    screen.suspend();
    screen.resume("mariam");
    expect(talk().hidden).toBe(true);
    expect(document.activeElement).toBe(row("mariam", "dream"));
    expect(loadProgress(storage)).toEqual(metMariam);
  });

  it("plays the ending once, after the last waking lines", async () => {
    openScreen({}, healedMariam);
    screen.suspend();
    screen.recordWaking("kamal", "bright");
    screen.resume("kamal", "bright");
    const heard: string[] = [];
    while (!query(".talk__choices button")) {
      heard.push(line());
      await click(get('.talk [data-action="next"]'));
    }
    expect(heard).toEqual([...kamal.waking.bright, ...CAMPAIGN_ENDING].map(({ text }) => text));
    expect(loadProgress(storage).endingSeen).toBe(true);
    await click(choice("stay"));
    expect(calls.onTitle).not.toHaveBeenCalled();
    expect(get(".town__progress").textContent).toBe("2/2 at peace");
    expect(get(".town__list h2").textContent).toBe("Both minds are at rest tonight");

    screen.close();
    screen.open();
    expect(talk().hidden).toBe(true);
  });

  it("leaves a whole line above the last choice when the ending is skipped", async () => {
    vi.useFakeTimers();
    openScreen({ reducedMotion: false }, healedBoth);
    vi.advanceTimersByTime(400);
    press("Escape");
    await vi.advanceTimersByTimeAsync(0);
    expect(choice("title")).toBeDefined();
    expect(get(".talk__line > span").textContent).toBe(CAMPAIGN_ENDING[0]!.text);
  });

  it("still owes the ending to a player who closed the page before it", async () => {
    openScreen({}, healedBoth);
    expect(line()).toBe(CAMPAIGN_ENDING[0]!.text);
    press("Escape");
    await settle();
    await click(choice("title"));
    expect(calls.onTitle).toHaveBeenCalledTimes(1);
    expect(loadProgress(storage).endingSeen).toBe(true);
  });
});

describe("with a town", () => {
  it("shows that it is loading, then hands the player the street", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory });
    expect(get(".town__loading").getAttribute("role")).toBe("status");
    expect(get(".town__loading").textContent).not.toBe("");
    expect(get(".town__list").hidden).toBe(true);
    await settle();
    expect(town.factory).toHaveBeenCalledTimes(1);
    expect(town.options().root.closest("#town")).not.toBeNull();
    expect(get(".town__loading").textContent).toBe("");
    expect(get("#town").dataset.view).toBe("street");
    expect(get(".town__list").hidden).toBe(true);
    expect(town.stage.resume).toHaveBeenCalledExactlyOnceWith(
      { patients: { mariam: "new", kamal: "new" } },
      undefined,
    );
  });

  it("holds a talk over the street, with the patient close up and speaking", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory, reducedMotion: false });
    await settle();
    town.options().onTalk("kamal");
    town.options().onTalk("mariam");
    expect(talk().getAttribute("aria-label")).toBe(kamal.name);
    expect(town.stage.focus).toHaveBeenLastCalledWith("kamal");
    // The narrator has no mouth in town.
    expect(town.stage.speak).toHaveBeenLastCalledWith(null);
    press("Enter");
    press("Enter");
    await settle();
    expect(town.stage.speak).toHaveBeenLastCalledWith("kamal");
    press("Enter");
    expect(town.stage.speak).toHaveBeenLastCalledWith(null);
    press("Escape");
    await settle();
    expect(town.stage.focus).toHaveBeenLastCalledWith(null);
    expect(document.activeElement).toBe(get("#town"));
  });

  it("has a different word with a townsperson every time, without choices or anything to save", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory });
    await settle();
    vi.mocked(town.stage.resume).mockClear();
    sound.music.mockClear();
    const heard: string[][] = [];
    for (let i = 0; i <= TOWNSPEOPLE.salma.chats.length; i++) {
      town.options().onTalk("salma");
      town.options().onTalk("kamal");
      expect(talk().getAttribute("aria-label")).toBe(TOWNSPEOPLE.salma.name);
      expect(town.stage.focus).toHaveBeenLastCalledWith("salma");
      heard.push(await readOn());
      expect([talk().hidden, vi.mocked(town.stage.focus).mock.lastCall]).toEqual([true, [null]]);
    }
    const chats = TOWNSPEOPLE.salma.chats.map((chat) => chat.map(({ text }) => text));
    expect(heard).toEqual([...chats, chats[0]]);
    // The street and its music simply go on.
    expect([town.stage.resume, sound.music].map((spy) => vi.mocked(spy).mock.calls.length)).toEqual([0, 0]);
    expect(loadProgress(storage)).toEqual(restart());
    expect(document.activeElement).toBe(get("#town"));
  });

  it("names and greets each townsperson, and forgets the talks with a new night", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory }, metMariam);
    await settle();
    const meet = (who: TownspersonId): string => {
      sound.play.mockClear();
      town.options().onTalk(who);
      expect(get(".talk__speaker").textContent).toBe(TOWNSPEOPLE[who].name);
      // What is in their hands is heard before their voice.
      expect(sound.play.mock.calls[0]![0].key, who).not.toMatch(/^ney_/);
      return line();
    };
    for (const who of TOWNSPERSON_IDS) {
      expect(meet(who)).toBe(TOWNSPEOPLE[who].chats[0]![0]!.text);
      press("Escape");
      await settle();
    }
    await click(hud("begin-again"));
    await click(get('#dlg [data-option-id="restart"]'));
    expect(meet("hamada")).toBe(TOWNSPEOPLE.hamada.chats[0]![0]!.text);
  });

  it("quietens the street when the town is lost during a word with somebody", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory });
    await settle();
    const street = sound.ambience.mock.lastCall![0];
    town.options().onTalk("sayed");
    town.options().onLost?.();
    await readOn();
    expect(get(".town__list").hidden).toBe(false);
    const [key, layer] = Object.entries(street)[0]!;
    expect(sound.ambience.mock.lastCall![0][key as keyof typeof street]!.level).toBeLessThan(layer.level * 0.6);
  });

  it("lets the player walk away from a townsperson, or close the page on them", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory });
    await settle();
    town.options().onTalk("idris");
    press("Escape");
    await settle();
    expect([talk().hidden, vi.mocked(town.stage.focus).mock.lastCall]).toEqual([true, [null]]);
    town.options().onTalk("idris");
    expect(line()).toBe(TOWNSPEOPLE.idris.chats[1]![0]!.text);
    screen.close();
    await settle();
    expect(query("#town")).toBeNull();
  });

  it("stops the town for a dream and brings the hero back beside the patient", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory }, metMariam);
    await settle();
    town.options().onTalk("mariam");
    await readOn();
    vi.mocked(town.stage.resume).mockClear();
    await click(choice(CHILD));
    expect(town.stage.suspend).toHaveBeenCalled();
    expect(town.stage.resume).not.toHaveBeenCalled();
    screen.suspend();
    town.options().onTalk("kamal");
    expect(talk().hidden).toBe(true);

    screen.recordWaking("mariam", "bright");
    screen.resume("mariam", "bright");
    expect(town.stage.resume).toHaveBeenLastCalledWith(
      { patients: { mariam: "healed", kamal: "new" } },
      { beside: "mariam", hold: true },
    );
    expect(town.stage.focus).toHaveBeenLastCalledWith("mariam");
    expect(line()).toBe(mariam.waking.bright[0]!.text);
    expect(town.factory).toHaveBeenCalledTimes(1);
  });

  it("falls asleep on the street before the dream opens", async () => {
    const town = fakeTown();
    let dark = (): void => {};
    vi.mocked(town.stage.fallAsleep).mockImplementation(() => new Promise((resolve) => (dark = resolve)));
    const onFallAsleep = vi.fn();
    openScreen({ createTown: town.factory, reducedMotion: false, onFallAsleep }, metMariam);
    await settle();
    town.options().onTalk("mariam");
    await readOn();
    choice(CHILD).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    await settle();
    expect(onFallAsleep).toHaveBeenCalledTimes(1);
    expect(get(".town__hud").inert).toBe(true);
    expect(calls.onDream).not.toHaveBeenCalled();
    dark();
    await settle();
    expect(calls.onDream).toHaveBeenCalledExactlyOnceWith("mariam", "new");
    expect(get(".town__hud").inert).toBe(false);
  });

  it("goes straight into the dream with reduced motion", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory }, metMariam);
    await settle();
    town.options().onTalk("mariam");
    await readOn();
    await click(choice(CHILD));
    expect(town.stage.fallAsleep).not.toHaveBeenCalled();
    expect(calls.onDream).toHaveBeenCalledTimes(1);
  });

  it("carries on with the list when the graphics card drops the town", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory });
    await settle();
    town.options().onLost?.();
    expect(town.stage.dispose).toHaveBeenCalledTimes(1);
    expect(get("#town").dataset.view).toBe("page");
    expect(get(".town__list").hidden).toBe(false);
    expect(hud("patients").hidden).toBe(true);
    screen.close();

    // Lost while it was still being built.
    const early = fakeTown();
    openScreen({
      createTown: async (options) => {
        options.onLost?.();
        return early.factory(options);
      },
    });
    await settle();
    expect(early.stage.dispose).toHaveBeenCalledTimes(1);
    expect(get(".town__list").hidden).toBe(false);
  });

  it("opens the plain list over the town, which stops until it closes", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory });
    await settle();
    expect(hud("patients").textContent).toBe("Patients");
    await click(hud("patients"));
    expect(get(".town__list").hidden).toBe(false);
    expect(town.stage.suspend).toHaveBeenCalledTimes(1);
    town.options().onTalk("mariam");
    expect(talk().hidden).toBe(true);

    // A talk from the list stays on the page.
    vi.mocked(town.stage.focus).mockClear();
    await click(row("mariam", "talk"));
    expect(talk().hidden).toBe(false);
    expect(town.stage.focus).not.toHaveBeenCalled();
    press("Escape");
    await settle();
    await click(hud("patients"));
    expect(get(".town__list").hidden).toBe(true);
    expect(town.stage.resume).toHaveBeenCalledTimes(2);
  });

  it("leaves a player who is already using the list alone when the town arrives", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory }, metMariam);
    hud("patients").click();
    const dream = row("mariam", "dream");
    dream.focus();
    await settle();
    expect(get(".town__loading").textContent).toBe("");
    expect(hud("patients").textContent).toBe("The street");
    expect(row("mariam", "dream")).toBe(dream);
    expect(document.activeElement).toBe(dream);
  });

  it("falls back to the list when the town cannot be drawn", async () => {
    openScreen({ createTown: async () => null });
    await settle();
    expect(get(".town__list").hidden).toBe(false);
    expect(hud("patients").hidden).toBe(true);
    screen.close();

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    openScreen({ createTown: () => Promise.reject(new Error("no context")) });
    await settle();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(get(".town__list").hidden).toBe(false);
  });

  it("throws a town away with the screen, even one that arrives late", async () => {
    const town = fakeTown();
    openScreen({ createTown: town.factory });
    screen.close();
    await settle();
    expect(town.stage.dispose).toHaveBeenCalledTimes(1);
    expect(town.stage.resume).not.toHaveBeenCalled();
    expect(query("#town")).toBeNull();

    screen.open();
    await settle();
    screen.close();
    expect(town.stage.dispose).toHaveBeenCalledTimes(2);
  });
});

describe("finding the way", () => {
  const withTown = async (saved?: CampaignProgress, options: Partial<CampaignScreenOptions> = {}) => {
    const town = fakeTown();
    openScreen({ createTown: town.factory, ...options }, saved);
    await settle();
    return town;
  };

  it("opens the options with Escape in the street, and leaves the list with it", async () => {
    const onOptions = vi.fn(async () => {});
    const town = await withTown(undefined, { onOptions });
    expect(press("Escape").defaultPrevented).toBe(true);
    expect(town.stage.suspend).toHaveBeenCalled();
    await settle();
    expect(onOptions).toHaveBeenCalledTimes(1);
    expect(town.stage.resume).toHaveBeenCalledTimes(2);

    await click(hud("patients"));
    expect(get(".town__list").hidden).toBe(false);
    press("Escape");
    expect(get(".town__list").hidden).toBe(true);
    expect(onOptions).toHaveBeenCalledTimes(1);
  });

  it("does not open the options with the Escape that ends a talk", async () => {
    const onOptions = vi.fn(async () => {});
    const town = await withTown(undefined, { onOptions });
    town.options().onTalk("kamal");
    press("Escape");
    await settle();
    expect(talk().hidden).toBe(true);
    expect(onOptions).not.toHaveBeenCalled();
  });

  it("starts on the list for somebody who asked their system for less movement", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    try {
      const town = await withTown();
      expect(get(".town__list").hidden).toBe(false);
      expect(hud("patients").textContent).toBe("The street");
      await click(hud("patients"));
      expect(town.stage.resume).toHaveBeenCalled();
      expect(get(".town__list").hidden).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("says why there is no street, and tries again when it was lost", async () => {
    openScreen({ createTown: async () => null });
    await settle();
    expect(get(".town__notice").textContent).toContain("could not draw the town");
    expect(get('[data-action="retry"]').hidden).toBe(true);
    screen.close();

    const town = await withTown();
    expect(get(".town__notice").textContent).toBe("");
    town.options().onLost!();
    expect(get(".town__notice").textContent).toContain("was lost");
    expect(get(".town__list").hidden).toBe(false);
    await click(get('[data-action="retry"]'));
    expect(town.factory).toHaveBeenCalledTimes(2);
    expect(get(".town__notice").textContent).toBe("");
    expect(get(".town__list").hidden).toBe(true);
  });

  it("shows the ending again, but only to somebody who has seen it", async () => {
    openScreen({}, healedMariam);
    expect(get('.town__list [data-action="ending"]').hidden).toBe(true);
    screen.close();
    openScreen({}, endingSeen(healedBoth));
    await click(get('.town__list [data-action="ending"]'));
    expect(await readOn()).toEqual(CAMPAIGN_ENDING.map(({ text }) => text));
    expect(sound.music).toHaveBeenLastCalledWith("ending");
    await click(choice("stay"));
    expect(sound.music).toHaveBeenLastCalledWith("town");
  });

  it("plays the ending by the river, line by line, and gives the street back", async () => {
    const town = await withTown(healedBoth);
    const played = (): number[] => vi.mocked(town.stage.playEnding).mock.calls.map(([line]) => line);
    expect(played().at(-1)).toBe(0);
    expect([get("#town").dataset.view, get("#town").dataset.scene]).toEqual(["street", "ending"]);
    expect(town.stage.resume).not.toHaveBeenCalled();
    town.options().onTalk("kamal");
    vi.mocked(town.stage.playEnding).mockClear();
    expect(await readOn()).toEqual(CAMPAIGN_ENDING.map(({ text }) => text));
    // The shot after the last line is there for the choice.
    expect(played()).toEqual([...CAMPAIGN_ENDING.keys()].slice(1).concat(CAMPAIGN_ENDING.length));
    await click(choice("stay"));
    expect(get("#town").dataset.scene).toBeUndefined();
    expect(town.stage.resume).toHaveBeenCalledTimes(1);
  });

  it("shows what a patient dreams while they tell it, and nothing during the other answers", async () => {
    const town = await withTown();
    const shots = (): unknown[] => vi.mocked(town.stage.playDream).mock.calls.map(([, index]) => index);
    for (const patient of ["mariam", "kamal"] as const) {
      vi.mocked(town.stage.playDream).mockClear();
      const { questions } = PATIENT_STORIES[patient];
      const { answer } = questions.find(({ id }) => id === "dream")!;
      town.options().onTalk(patient);
      await readOn();
      await click(choice(questions.find(({ id }) => id !== "dream")!.id));
      await readOn();
      expect(shots()).toEqual([]);
      await click(choice("dream"));
      expect([get("#town").dataset.view, get("#town").dataset.scene]).toEqual(["street", "dream"]);
      expect(await readOn()).toEqual(answer.map(({ text }) => text));
      expect(shots()).toEqual([...answer.keys(), null]);
      expect(town.stage.playDream).toHaveBeenLastCalledWith(patient, null);
      expect(get("#town").dataset.scene).toBeUndefined();
      press("Escape");
      await settle();
    }
  });

  it("gives the street back when the player leaves in the middle of a dream", async () => {
    const town = await withTown();
    town.options().onTalk("mariam");
    await readOn();
    await click(choice("dream"));
    await click(get('.talk [data-action="next"]'));
    press("Escape");
    await settle();
    expect(town.stage.playDream).toHaveBeenLastCalledWith("mariam", null);
    expect(get("#town").dataset.scene).toBeUndefined();
    expect(talk().hidden).toBe(true);
  });

  it("goes on telling the dream when the town is lost", async () => {
    const town = await withTown();
    town.options().onTalk("kamal");
    await readOn();
    await click(choice("dream"));
    town.options().onLost!();
    expect([get("#town").dataset.view, get("#town").dataset.scene]).toEqual(["page", undefined]);
    vi.mocked(town.stage.playDream).mockClear();
    await readOn();
    expect(town.stage.playDream).not.toHaveBeenCalled();
    expect(choice("dream").dataset.asked).toBe("true");
  });

  it("goes straight to the closing picture when the ending is skipped", async () => {
    const town = await withTown(healedBoth);
    press("Escape");
    await settle();
    expect(town.stage.playEnding).toHaveBeenLastCalledWith(CAMPAIGN_ENDING.length);
    expect(choice("title")).toBeDefined();
  });

  it("waits for the town before the ending, but not for ever", async () => {
    vi.useFakeTimers();
    openScreen({ createTown: () => new Promise(() => {}) }, healedBoth);
    expect(talk().hidden).toBe(true);
    expect(get(".town__loading").textContent).toContain("river");
    expect([get(".town__list").hidden, hud("patients").hidden, hud("begin-again").hidden]).toEqual([true, true, true]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(line()).toBe(CAMPAIGN_ENDING[0]!.text);
    expect(get("#town").dataset.view).toBe("page");
  });

  it("finishes the ending over the painting when the town is lost", async () => {
    const town = await withTown(healedBoth);
    await click(get('.talk [data-action="next"]'));
    town.options().onLost!();
    expect([get("#town").dataset.view, get("#town").dataset.scene]).toEqual(["page", undefined]);
    expect(await readOn()).toEqual(CAMPAIGN_ENDING.slice(1).map(({ text }) => text));
    await click(choice("stay"));
    expect(get(".town__list").hidden).toBe(false);
  });

  it("keeps the talk's close-up while the options are open", async () => {
    let done = (): void => {};
    const onOptions = vi.fn(() => new Promise<void>((resolve) => (done = resolve)));
    const town = await withTown(undefined, { onOptions });
    town.options().onTalk("kamal");
    vi.mocked(town.stage.focus).mockClear();
    vi.mocked(town.stage.resume).mockClear();
    vi.mocked(town.stage.suspend).mockClear();
    await click(hud("options"));
    expect(onOptions).toHaveBeenCalledTimes(1);
    done();
    await settle();
    expect(talk().hidden).toBe(false);
    for (const change of ["focus", "resume", "suspend"] as const) expect(town.stage[change]).not.toHaveBeenCalled();
  });

  it("goes back from the list to the street before it goes back to the title", async () => {
    await withTown();
    await click(hud("patients"));
    expect(screen.back()).toBe(true);
    expect(get(".town__list").hidden).toBe(true);
    expect(screen.back()).toBe(false);
  });

  it("goes back out of a talk before it goes back to the title", async () => {
    openScreen();
    expect(screen.back()).toBe(false);
    await click(row("mariam", "talk"));
    expect(screen.back()).toBe(true);
    await settle();
    expect(talk().hidden).toBe(true);
    expect(screen.back()).toBe(false);
  });

  it("changes a healed patient's place in the town at the line that tells of it", async () => {
    for (const [patient, story] of [["mariam", mariam], ["kamal", kamal]] as const) {
      const town = await withTown(talked(restart(), patient));
      screen.suspend();
      screen.recordWaking(patient, "bright");
      screen.resume(patient, "bright");
      expect(town.stage.resume).toHaveBeenLastCalledWith(expect.anything(), { beside: patient, hold: true });
      while (!talk().hidden) {
        const told = story.waking.bright.findIndex(({ text }) => text === line());
        const changes = story.waking.bright.findIndex((said) => said.sound);
        expect(vi.mocked(town.stage.settle).mock.calls).toEqual(told >= changes ? [[patient]] : []);
        await click(get('.talk [data-action="next"]'));
      }
      screen.close();
    }
  });

  it("is heard: arriving, a talk, falling asleep and waking", async () => {
    openScreen({}, metMariam);
    const music = () => sound.music.mock.calls.flat();
    await click(row("mariam", "talk"));
    await readOn();
    await click(choice(CHILD));
    expect(sound.play).toHaveBeenCalledWith(expect.objectContaining({ key: "asleep", close: true }));
    expect(sound.ambience).toHaveBeenLastCalledWith({}, expect.any(Number));
    screen.suspend();
    screen.recordWaking("mariam", "bright");
    screen.resume("mariam", "bright");
    await readOn();
    expect(music()).toEqual(["town", "talk_mariam", "peace", "town"]);
  });
});
