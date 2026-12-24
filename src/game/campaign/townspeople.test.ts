import { describe, expect, it } from "vitest";
import { PATIENT_STORIES } from "./story";
import { chatWith, TOWNSPEOPLE, TOWNSPERSON_IDS } from "./townspeople";

describe("the townspeople", () => {
  const lines = TOWNSPERSON_IDS.flatMap((id) => TOWNSPEOPLE[id].chats.flatMap((chat) => chat.map((line) => ({ id, ...line }))));

  it("have a few short things to say, in the house style", () => {
    for (const id of TOWNSPERSON_IDS) expect(TOWNSPEOPLE[id].chats.length, id).toBeGreaterThanOrEqual(3);
    for (const { text } of lines) {
      expect(text.length, text).toBeLessThanOrEqual(130);
      expect(text, text).toMatch(/[.!?]$/);
      expect(text, text).not.toMatch(/[*_<>`]|https?:|[’“”]/);
    }
    expect(new Set(lines.map(({ text }) => text)).size).toBe(lines.length);
  });

  it("speak first and keep the last word", () => {
    for (const id of TOWNSPERSON_IDS) for (const chat of TOWNSPEOPLE[id].chats) {
      expect([chat[0]!.who, chat.at(-1)!.who]).toEqual([id, id]);
      for (const { who } of chat) expect([id, "banisher"]).toContain(who);
    }
  });

  it("say everything once before they start again", () => {
    for (const id of TOWNSPERSON_IDS) {
      const { chats } = TOWNSPEOPLE[id];
      expect(chats.map((_, turn) => chatWith(id, turn))).toEqual(chats);
      expect(chatWith(id, chats.length)).toBe(chats[0]);
    }
  });

  it("never talk about the patients, whose stories may be at any point", () => {
    const names = Object.values(PATIENT_STORIES).flatMap(({ name }) => name.split(" ")).concat("Doctora", "pharmac", "teacher", "nightmare", "backgammon");
    for (const { text } of lines) for (const name of names) expect(text.toLowerCase(), text).not.toContain(name.toLowerCase());
  });
});
