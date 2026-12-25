import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_KEY,
  carrying,
  dreamEnded,
  dreaming,
  dreamLeft,
  endingIsDue,
  endingSeen,
  hasStarted,
  healedCount,
  loadProgress,
  restart,
  saveProgress,
  talked,
  type ProgressStorage,
} from "./progress";
import { newRecording } from "./recording";

function memoryStorage(initial?: string): ProgressStorage & { text: () => string | null } {
  let text = initial ?? null;
  return {
    getItem: (key) => (key === CAMPAIGN_KEY ? text : null),
    setItem: (_key, value) => void (text = value),
    text: () => text,
  };
}

describe("campaign progress", () => {
  it("starts with nobody met", () => {
    const progress = restart();
    expect(progress.patients.mariam).toEqual({ status: "new", tries: 0, lastWaking: null });
    expect(hasStarted(progress)).toBe(false);
    expect(endingIsDue(progress)).toBe(false);
  });

  it("opens a dream by talking, and only for the one who talked", () => {
    const before = restart();
    const after = talked(before, "kamal");
    expect(after.patients.kamal.status).toBe("talked");
    expect(after.patients.mariam.status).toBe("new");
    expect(before.patients.kamal.status).toBe("new");
    expect(hasStarted(after)).toBe(true);
  });

  it("heals on a peaceful waking and leaves any other open to a retry", () => {
    const met = talked(restart(), "mariam");
    const dark = dreamEnded(met, "mariam", "dark");
    expect(dark.patients.mariam).toEqual({ status: "talked", tries: 1, lastWaking: "dark" });
    const tie = dreamEnded(dark, "mariam", "tie");
    expect(tie.patients.mariam).toEqual({ status: "talked", tries: 2, lastWaking: "tie" });
    const bright = dreamEnded(tie, "mariam", "bright");
    expect(bright.patients.mariam).toEqual({ status: "healed", tries: 3, lastWaking: "bright" });
    expect(healedCount(bright)).toBe(1);
  });

  it("never takes healing back", () => {
    const healed = dreamEnded(talked(restart(), "mariam"), "mariam", "bright");
    expect(talked(healed, "mariam").patients.mariam.status).toBe("healed");
    expect(dreamEnded(healed, "mariam", "dark").patients.mariam.status).toBe("healed");
  });

  it("is due an ending once both are healed, and only until it has been seen", () => {
    const one = dreamEnded(restart(), "mariam", "bright");
    expect(endingIsDue(one)).toBe(false);
    const both = dreamEnded(one, "kamal", "bright");
    expect(endingIsDue(both)).toBe(true);
    expect(endingIsDue(endingSeen(both))).toBe(false);
  });
});

describe("an open dream", () => {
  const dream = newRecording("mariam", 7, "bmem:mariam_0");
  const open = dreaming(carrying(talked(restart(), "mariam"), "mariam", "bmem:mariam_0"), "mariam", dream);

  it("is no try until it ends, and then one", () => {
    expect(open.patients.mariam).toMatchObject({ status: "talked", tries: 0, dream });
    const ended = dreamEnded(open, "mariam", "dark").patients.mariam;
    expect(ended).toEqual({ status: "talked", tries: 1, lastWaking: "dark", carry: "bmem:mariam_0" });
  });

  it("is given up by leaving it and by beginning again, not yet by choosing a memory for a new one", () => {
    expect(dreamLeft(open, "mariam").patients.mariam).toEqual({
      status: "talked",
      tries: 0,
      lastWaking: null,
      carry: "bmem:mariam_0",
    });
    expect(carrying(open, "mariam", "bmem:mariam_2").patients.mariam).toMatchObject({ carry: "bmem:mariam_2", dream });
    expect(restart().patients.mariam.dream).toBeUndefined();
  });

  it("stays while something happens to somebody else", () => {
    expect(dreamEnded(open, "kamal", "bright").patients.mariam.dream).toBe(dream);
  });

  it("comes back with the save, and only itself is lost when it is damaged", () => {
    const storage = memoryStorage();
    expect(saveProgress(storage, open)).toBe(true);
    expect(loadProgress(storage)).toEqual(open);
    for (const damaged of [null, 7, {}, { ...dream, patient: "kamal" }, { ...dream, steps: [{ do: "wake" }] }]) {
      const save = JSON.parse(storage.text()!);
      save.patients.mariam.dream = damaged;
      const loaded = loadProgress(memoryStorage(JSON.stringify(save)));
      expect(loaded, JSON.stringify(damaged)).toEqual(dreamLeft(open, "mariam"));
    }
  });
});

describe("campaign save", () => {
  it("comes back the way it was saved", () => {
    const storage = memoryStorage();
    const progress = endingSeen(dreamEnded(talked(restart(), "kamal"), "kamal", "tie"));
    saveProgress(storage, progress);
    expect(loadProgress(storage)).toEqual(progress);
  });

  it("keeps the memory chosen for each patient, through every waking", () => {
    const storage = memoryStorage();
    const chosen = carrying(talked(restart(), "kamal"), "kamal", "bmem:kamal_3");
    saveProgress(storage, dreamEnded(dreamEnded(chosen, "kamal", "dark"), "kamal", "bright"));
    expect(loadProgress(storage).patients.kamal).toMatchObject({ status: "healed", carry: "bmem:kamal_3" });
    expect(loadProgress(storage).patients.mariam.carry).toBeUndefined();
  });

  it("loads a save from before memories were carried, and forgets one nobody offers", () => {
    const old = '{"status":"talked","tries":2,"lastWaking":"dark"}';
    const save = (kamal: string): string =>
      `{"version":1,"patients":{"mariam":${old},"kamal":${kamal}},"endingSeen":false}`;
    const loaded = loadProgress(memoryStorage(save(old)));
    expect(loaded.patients.kamal).toEqual({ status: "talked", tries: 2, lastWaking: "dark" });
    for (const carry of ['"bmem:mariam_0"', '"bmem:5"', "7", "null"]) {
      expect(loadProgress(memoryStorage(save(old.replace("}", `,"carry":${carry}}`)))), carry).toEqual(loaded);
    }
  });

  const good = JSON.stringify(talked(restart(), "mariam"));
  it.each([
    ["nothing saved", undefined],
    ["broken text", good.slice(0, 40)],
    ["not an object", "7"],
    ["another version", good.replace('"version":1', '"version":2')],
    ["an unknown status", good.replace('"talked"', '"cured"')],
    ["a negative count", good.replace('"tries":0', '"tries":-1')],
    ["an unknown waking", good.replace('"lastWaking":null', '"lastWaking":"loud"')],
    ["a missing patient", good.replace('"kamal"', '"nobody"')],
    ["no patients", '{"version":1,"endingSeen":false}'],
    ["a missing flag", good.replace(',"endingSeen":false', "")],
  ])("starts a new campaign from %s", (_label, text) => {
    expect(loadProgress(memoryStorage(text))).toEqual(restart());
  });

  it("still plays when storage is missing or refuses", () => {
    const refusing: ProgressStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadProgress(refusing)).toEqual(restart());
    expect(saveProgress(refusing, restart())).toBe(false);
    expect(loadProgress(null)).toEqual(restart());
    expect(saveProgress(null, restart())).toBe(false);
  });
});
