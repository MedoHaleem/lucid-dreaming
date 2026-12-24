import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOWNSPERSON_IDS } from "../../game/campaign/townspeople";
import type { AmbienceMix } from "../ambience";
import type { Foley } from "../foley";
import { TownSound } from "./town-sound";

const levels = (mix: AmbienceMix): Record<string, number> =>
  Object.fromEntries(Object.entries(mix).map(([key, { level }]) => [key, Number(level.toFixed(3))]));

describe("the sound of the town", () => {
  let played: Foley[];
  let music: string[];
  let around: AmbienceMix;
  let town: TownSound;
  const keys = () => played.map(({ key }) => key);

  beforeEach(() => {
    played = [];
    music = [];
    around = {};
    town = new TownSound({
      play: (sound) => void played.push(sound),
      music: (track) => void music.push(track),
      ambience: (mix) => void (around = mix),
    });
  });

  it("never lets the same foot fall twice in a row, and keeps left and right apart", () => {
    for (let i = 0; i < 200; i++) town.step({ ground: "stone", effort: 0.5, weight: 1, side: i % 2 ? "left" : "right" });
    for (let i = 1; i < played.length; i++) expect(played[i]!.key).not.toBe(played[i - 1]!.key);
    expect(new Set(keys())).toEqual(new Set([1, 2, 3, 4, 5].map((n) => `step_stone_${n}`)));
    for (const [i, { pan, gain, rate }] of played.entries()) {
      expect(Math.sign(pan!)).toBe(i % 2 ? -1 : 1);
      expect(gain).toBeGreaterThan(0.45);
      expect(gain).toBeLessThan(0.9);
      expect(rate).toBeGreaterThan(0.95);
    }
  });

  it("hears the street from the list, only further away", () => {
    town.arrive(false);
    town.hear({ amb_ahwa: { level: 0.8, pan: 0.3 } });
    town.turnPage(true);
    expect(levels(around)).toEqual({ amb_ahwa: 0.36 });
    town.turnPage(false);
    expect(levels(around)).toEqual({ amb_ahwa: 0.8 });
    expect(keys()).toEqual(["page", "page"]);
  });

  it("stays silent around a sleeper until the street is back", () => {
    town.arrive(false);
    town.asleep("mariam");
    expect(around).toEqual({});
    town.hear({ amb_street: { level: 1 } });
    expect(around).toEqual({});
    const before = played.length;
    town.step({ ground: "stone", effort: 0, weight: 1, side: "left", away: { level: 0.5, pan: 0 } });
    expect(played).toHaveLength(before);
    town.wake("mariam", "tie");
    expect(levels(around)).toEqual({ amb_street: 1 });
    expect(music).toEqual(["town", "talk_mariam"]);
  });

  it("gives each speaker their own instrument, and the narrator none", () => {
    for (const who of ["kamal", "mariam", "banisher", "narrator"] as const) town.voice(who);
    expect(keys().map((key) => key.split("_")[0])).toEqual(["oud", "qanun", "felt"]);
  });

  it("gives the street one flute, tuned apart for each of its people and always in key", () => {
    for (const who of TOWNSPERSON_IDS) town.voice(who);
    expect(new Set(keys().map((key) => key.split("_")[0]))).toEqual(new Set(["ney"]));
    const semitones = played.map(({ rate = 1 }) => 12 * Math.log2(rate));
    expect(new Set(semitones).size).toBe(TOWNSPERSON_IDS.length);
    // Wherever they are moved to, the flute's D, F, A and C stay in D minor; semitones counted from D.
    const scale = [0, 2, 3, 5, 7, 8, 10];
    for (const shift of semitones) for (const note of [0, 3, 7, 10]) expect(scale, `${note} moved by ${shift}`).toContain((note + Math.round(shift) + 24) % 12);
  });

  it("greets everybody in the street their own way and leaves the music alone", () => {
    for (const who of TOWNSPERSON_IDS) town.greet(who);
    expect(new Set(keys()).size).toBe(TOWNSPERSON_IDS.length);
    expect(music).toEqual([]);
  });

  it("lets the steps of others come from where they are", () => {
    town.step({ ground: "dust", effort: 0, weight: 1, side: "left" });
    town.step({ ground: "dust", effort: 0, weight: 1, side: "left", away: { level: 0.2, pan: 0.7 } });
    expect(played[1]!.gain!).toBeLessThan(played[0]!.gain! * 0.3);
    expect(played[1]!.pan).toBe(0.7);
  });

  it("swaps the street for the room that somebody dreams of, until they have told it", () => {
    town.arrive(false);
    town.hear({ amb_street: { level: 1 } });
    town.dream("mariam", 0);
    expect(Object.keys(around)).toEqual(["amb_pharmacy"]);
    town.hear({ amb_street: { level: 1 } });
    expect(Object.keys(around)).toEqual(["amb_pharmacy"]);
    town.dream("mariam", null);
    expect(levels(around)).toEqual({ amb_street: 1 });
    town.dream("kamal", 0);
    town.dream("kamal", 1);
    expect(Object.keys(around)).toEqual(["amb_river"]);
    expect(keys().at(-1)).toBe("page");
  });

  it("walks two people out of hearing at the end", () => {
    town.line("farewell");
    const steps = [...played].sort((a, b) => a.delay! - b.delay!);
    expect(steps.length).toBeGreaterThan(15);
    expect(steps.at(-1)!.gain).toBeLessThan(steps[0]!.gain! / 5);
    expect(new Set(steps.map(({ rate }) => rate)).size).toBe(2);
  });

  it("sounds different around somebody at peace", () => {
    const at = (healed: boolean) => {
      const spy = vi.spyOn(played, "push");
      town.approach("mariam", 0.5, healed);
      town.approach("kamal", -0.5, healed);
      const heard = spy.mock.calls.map(([sound]) => sound!.key);
      spy.mockRestore();
      return heard;
    };
    expect(at(true)).not.toEqual(at(false));
  });
});
