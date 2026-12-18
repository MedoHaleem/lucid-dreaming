import { describe, expect, it } from "vitest";
import { JOURNAL_ENTRY_KINDS } from "../game/types";
import { journalStampStems, journalStampUrl } from "./journal-art";

describe("journal-art", () => {
  it("bundles an exact 1:1 WebP stamp for every JournalEntryKind (no missing, no stray)", () => {
    const expected = [...JOURNAL_ENTRY_KINDS].sort();
    const actual = journalStampStems();
    expect(actual).toEqual(expected);
    for (const kind of JOURNAL_ENTRY_KINDS) {
      const url = journalStampUrl(kind);
      expect(url, `missing stamp for ${kind}`).toBeTruthy();
      expect(url).toMatch(/(?:^data:image\/webp|\.webp$)/);
    }
  });
});
