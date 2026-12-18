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

  it("adds the sky wash, location bloom, film grain and sacred-geometry astrolabe behind the cards", () => {
    const html = stageOrnamentsMarkup();
    // Atmosphere layers are decorative and hidden from assistive tech.
    expect(html).toMatch(/<div class="sky-wash" aria-hidden="true"><\/div>/);
    expect(html).toMatch(/<div class="atmo-bloom" aria-hidden="true"><\/div>/);
    expect(html).toMatch(/<div class="film-grain" aria-hidden="true"><\/div>/);
    expect(html).toMatch(/<svg class="astrolabe"[^>]*aria-hidden="true"[^>]*focusable="false">/);
    // The wash sits above the painted sky but beneath the bloom/astrolabe
    // instruments, and appears exactly once.
    expect(html.match(/class="sky-wash"/g)).toHaveLength(1);
    expect(html.indexOf('class="sky-wash"')).toBeLessThan(html.indexOf('class="atmo-bloom"'));
    expect(html.indexOf('class="atmo-bloom"')).toBeLessThan(html.indexOf('class="astrolabe"'));

    // Astrolabe: concentric dotted/dashed rings, orbit ticks, armillary bands
    // and a full cycle of eight moon phases on the outer rim.
    expect(html).toContain("astrolabe__rings");
    expect(html).toContain("astrolabe__ticks");
    expect(html).toContain("astrolabe__bands");
    expect(html.match(/class="astrolabe__moon /g)).toHaveLength(8);
    for (let phase = 0; phase < 8; phase += 1) {
      expect(html).toContain(`astrolabe__moon--${phase}`);
    }
    expect(html.match(/class="astrolabe__ring\b/g)!.length).toBeGreaterThanOrEqual(5);
    expect(html).toContain("stroke-dasharray");
    expect(html).toMatch(/<g class="astrolabe__ticks"[^>]*>(?:\s*<line [^>]*\/>){72}<\/g>/);
    expect(html).toContain("<ellipse");

    // The grain and astrolabe are appended once, inside the ornament layer;
    // the existing ornament shapes are untouched.
    expect(html.match(/class="astrolabe"/g)).toHaveLength(1);
    expect(html.match(/class="film-grain"/g)).toHaveLength(1);
    expect(html.match(/class="atmo-bloom"/g)).toHaveLength(1);
  });
});
