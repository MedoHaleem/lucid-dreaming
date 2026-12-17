import { describe, expect, it } from "vitest";
import { cardSigilMarkup, stageOrnamentsMarkup } from "./ornaments";

describe("Starry Night ornaments", () => {
  it("gives every card family a distinct concentric or crescent-frame sigil", () => {
    const motifs = ["sun", "crescent", "eclipse", "lucid", "mist"] as const;
    const markup = motifs.map((motif) => cardSigilMarkup(motif));
    expect(new Set(markup).size).toBe(motifs.length);
    for (const [index, html] of markup.entries()) {
      expect(html).toContain(`sigil-${motifs[index]}`);
      expect(html).toContain("<svg");
      expect(html).toContain('aria-hidden="true"');
    }
    // Sun rings are concentric circles; the dark identity pairs a crescent with a cypress flame.
    expect(markup[0]).toContain("stroke-dasharray");
    expect(markup[1]).toContain("<path");
    expect(markup[2]).toContain("<circle");
  });

  it("draws concentric starlight halos, impasto swirls and cypress foreground frames", () => {
    const html = stageOrnamentsMarkup();
    expect(html).toContain("frame-swirls");
    expect(html).toContain("halo-memory");
    expect(html.match(/<i><\/i>/g)).toHaveLength(4);
    expect(html).toContain("cypress-right");
    expect(html).toContain("cypress-left");
    expect(html).toContain("swirl-gold");
    expect(html).toContain("cypress-rim");
    expect(html).not.toContain("<polygon");
  });
});
