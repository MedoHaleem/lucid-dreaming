// @vitest-environment happy-dom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { stageOrnamentsMarkup } from "../ornaments";

const CSS_PATH = resolve(process.cwd(), "src/styles/spec-atmosphere.css");
const MAIN_PATH = resolve(process.cwd(), "src/main.ts");

describe("celestial atmosphere: film grain, astrolabe and location lighting", () => {
  const css = readFileSync(CSS_PATH, "utf8");
  const main = readFileSync(MAIN_PATH, "utf8");
  const markup = stageOrnamentsMarkup();

  it("is loaded once from the app entry, after the materiality sheet", () => {
    const imports = main.match(/^import "\.\/styles\/[^"]+";$/gm) ?? [];
    expect(imports.filter((line) => line === 'import "./styles/spec-atmosphere.css";')).toHaveLength(1);
    expect(main.indexOf('import "./styles/spec-atmosphere.css";')).toBeGreaterThan(
      main.indexOf('import "./styles/spec-materiality.css";'),
    );
    expect(main.indexOf('import "./styles/spec-atmosphere.css";')).toBeLessThan(
      main.indexOf('from "./ui/app"'),
    );
  });

  it("mounts a low-opacity inline feTurbulence film-grain veil below the cards, with no external request", () => {
    expect(markup).toMatch(/<div class="film-grain" aria-hidden="true"><\/div>/);
    expect(css).toContain(".film-grain {");
    // Inline SVG data URI: feTurbulence fractal noise + desaturation + alpha.
    expect(css).toMatch(/background-image:\s*url\("data:image\/svg\+xml,/);
    expect(css).toContain("feTurbulence");
    expect(css).toContain("fractalNoise");
    expect(css).toContain("baseFrequency");
    expect(css).toContain("numOctaves");
    expect(css).toContain("stitchTiles");
    expect(css).toContain("feColorMatrix");
    expect(css).toContain("feComponentTransfer");
    // '#' is percent-escaped (%23) rather than left raw inside the data URI.
    expect(css).toContain("filter%3D'url(%23grain)'");
    expect(css).not.toContain("url(#grain)");
    expect(css).not.toMatch(/url\(\s*["']?https?:/i);
    expect(css).not.toMatch(/@import\s+url/i);

    const grainRule = css.match(/\.film-grain\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(grainRule).toContain("pointer-events: none");
    expect(grainRule).toContain("mix-blend-mode: overlay");
    expect(grainRule).toMatch(/opacity:\s*0\.0\d\s*;/); // very low opacity
    expect(grainRule).toContain("z-index: 2"); // inside #stage-ornaments (z-index 1)
    expect(grainRule).toContain("background-repeat: repeat");
  });

  it("keeps the stepped film motion opt-in only under reduced-motion:no-preference", () => {
    const motion = css.indexOf("@media (prefers-reduced-motion: no-preference)");
    expect(motion).toBeGreaterThan(-1);
    expect(css.indexOf("animation: film-grain-jitter 0.96s steps(1, end) infinite;")).toBeGreaterThan(
      motion,
    );
    expect(css).toContain("@keyframes film-grain-jitter");
    expect(css).toContain("steps(1, end)");
    // Nothing grain-animated outside the motion block.
    expect(css.slice(0, motion)).not.toContain("film-grain-jitter");
  });

  it("draws an inline sacred-geometry astrolabe with concentric rings, orbit ticks, armillary bands and moon phases", () => {
    expect(markup).toMatch(/<svg class="astrolabe"[^>]*aria-hidden="true"[^>]*focusable="false">/);
    expect(markup).toContain("astrolabe__rings");
    expect(markup).toContain("astrolabe__ring--outer");
    expect(markup).toContain("astrolabe__ring--ecliptic");
    expect(markup.match(/class="astrolabe__ring\b/g)!.length).toBeGreaterThanOrEqual(5);
    expect(markup.match(/class="astrolabe__moon /g)).toHaveLength(8);
    expect(markup).toContain("astrolabe__ticks");
    expect(markup).toMatch(/<g class="astrolabe__ticks"[^>]*>(?:\s*<line [^>]*\/>){72}<\/g>/);
    expect(markup).toContain("astrolabe__bands");
    expect(markup).toContain("<ellipse");
    expect(markup).not.toContain("<polygon");
  });

  it("advances the astrolabe by a typed round angle, masks the centre, and keeps it static under reduced motion", () => {
    expect(css).toMatch(/\.astrolabe\s*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.astrolabe\s*\{[^}]*z-index:\s*0/);
    expect(css).toMatch(/\.astrolabe\s*\{[^}]*opacity:\s*0\.06\s*;/);
    expect(css).toContain("mask-image: radial-gradient(");
    expect(css).toContain("transparent 0 28%"); // soft hole over the central lane
    expect(css).toContain("-webkit-mask-image: radial-gradient(");

    const astrolabeRule = css.match(/\.astrolabe\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(astrolabeRule).toContain("rotate: var(--astro-rot, 0deg)");
    expect(astrolabeRule).toContain(
      "transition: color 900ms ease, opacity 900ms ease, rotate 1100ms var(--spring-flip)",
    );
    // The instrument no longer drifts continuously; the board advances the
    // registered angle once per round (+30deg) on #stage.
    expect(css).toContain("@property --astro-rot");
    expect(css).toMatch(/@property\s+--astro-rot\s*\{[^}]*syntax:\s*"<angle>"[^}]*inherits:\s*true/);
    expect(css).not.toContain("astrolabe-spin");
    expect(css).not.toContain("astrolabe-counter-spin");
    expect(css).not.toContain("astrolabe-moon-drift");

    // Location tints stay in a faint 5.5%–8.5% band around the ~6% base.
    const variantOpacities = Array.from(
      css.matchAll(
        /#stage\[data-atmo="(?:bright|dark|uncertain|hell|heaven|none)"\] \.astrolabe\s*\{[^}]*opacity:\s*([0-9.]+)/g,
      ),
      (match) => Number(match[1]),
    );
    expect(variantOpacities).toHaveLength(6);
    for (const opacity of variantOpacities) {
      expect(opacity).toBeGreaterThanOrEqual(0.055);
      expect(opacity).toBeLessThanOrEqual(0.085);
    }

    expect(css).toMatch(
      /\.astrolabe__ring,\s*\.astrolabe__ticks line,\s*\.astrolabe__bands ellipse\s*\{[^}]*vector-effect:\s*non-scaling-stroke/,
    );

    // Reduced motion explicitly resets every atmosphere animation and keeps
    // the instrument at its round angle with a short, non-spring ease.
    const reduced = css.match(
      /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/,
    )?.[1];
    expect(reduced).toBeDefined();
    expect(reduced).toContain(".astrolabe,");
    expect(reduced).toContain(".astrolabe__rings,");
    expect(reduced).toContain(".astrolabe__moons,");
    expect(reduced).toContain(".atmo-bloom,");
    expect(reduced).toContain(".film-grain");
    expect(reduced).toMatch(/animation:\s*none/);
    expect(reduced).toContain("rotate 150ms ease");
    expect(reduced).toContain("--sky-top 150ms ease");
  });

  it("paints a registered sky-wash from activeLocation contentId and Dormitory alignment", () => {
    expect(markup).toMatch(/<div class="sky-wash" aria-hidden="true"><\/div>/);
    expect(markup.indexOf('class="sky-wash"')).toBeGreaterThan(-1);
    expect(markup.indexOf('class="sky-wash"')).toBeLessThan(markup.indexOf('class="atmo-bloom"'));

    // Non-inheriting @property rules scoped onto .sky-wash prevent a 900ms
    // location transition from recalculating styles across #stage's descendants.
    for (const [name, initial] of [
      ["--sky-top", "#1b1e46"],
      ["--sky-glow", "#d9b56a"],
      ["--sky-edge", "#0d1230"],
    ] as const) {
      expect(css).toMatch(
        new RegExp(
          `@property\\s+${name}\\s*\\{[^}]*syntax:\\s*"<color>"[^}]*inherits:\\s*false[^}]*initial-value:\\s*${initial}`,
        ),
      );
    }

    const washRule = css.match(/\.sky-wash\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(washRule).toContain("var(--sky-top");
    expect(washRule).toContain("var(--sky-glow");
    expect(washRule).toContain("var(--sky-edge");
    expect(washRule).toContain("pointer-events: none");
    expect(washRule).toContain("z-index: 0");
    expect(washRule).toContain("--sky-top 900ms ease");
    expect(washRule).toContain("--sky-glow 900ms ease");
    expect(washRule).toContain("--sky-edge 900ms ease");
    expect(washRule).toContain("opacity 900ms ease");

    // Heaven / Childhood Home: warm gold-indigo (#2b2254 with the cadmium-gold token).
    const warmRule =
      css.match(
        /#stage\[data-location="heaven"\] \.sky-wash,\s*#stage\[data-location="home"\] \.sky-wash\s*\{([^}]*)\}/,
      )?.[1] ?? "";
    expect(warmRule).toContain("--sky-top: #2b2254;");
    expect(warmRule).toContain("--sky-glow: var(--gold);");
    expect(warmRule).toContain("--sky-edge: #141633;");

    // Hell / Prison / Grave: crimson-plum (#2a1026 with #f43f5e).
    const crimsonRule =
      css.match(
        /#stage\[data-location="hell"\] \.sky-wash,\s*#stage\[data-location="prison"\] \.sky-wash,\s*#stage\[data-location="grave"\] \.sky-wash\s*\{([^}]*)\}/,
      )?.[1] ?? "";
    expect(crimsonRule).toContain("--sky-top: #2a1026;");
    expect(crimsonRule).toContain("--sky-glow: #f43f5e;");
    expect(crimsonRule).toContain("--sky-edge: #180a16;");

    // Dormitory follows the active alignment lean; generic tone buckets cover
    // every other contentId, scoped directly to .sky-wash.
    for (const lean of ["bright", "dark", "neutral"]) {
      expect(css).toContain(`#stage[data-location="dorm"][data-lean="${lean}"] .sky-wash {`);
    }
    expect(css).toContain('#stage[data-location="dorm"] .sky-wash {');
    for (const atmo of ["bright", "dark", "uncertain", "hell", "heaven", "none"]) {
      expect(css).toMatch(
        new RegExp(`#stage\\[data-atmo="${atmo}"\\] \\.sky-wash\\s*\\{[^}]*--sky-top:`),
      );
    }
    // Feature sheets must consume the shared cadmium-gold token, never a raw
    // #ffd36a literal (the design-system purity test enforces this).
    expect(css).not.toMatch(/#ffd36a\b/i);
  });

  it("reuses #stage data-atmo variables for location-reactive lighting", () => {
    expect(markup).toMatch(/<div class="atmo-bloom" aria-hidden="true"><\/div>/);
    expect(css).toContain(".atmo-bloom {");
    expect(css).toContain("var(--atmo-c");
    expect(css).toContain("var(--atmo-e");
    expect(css).toContain("mix-blend-mode: soft-light");
    for (const atmo of ["bright", "dark", "uncertain", "hell", "heaven", "none"]) {
      expect(css).toContain(`#stage[data-atmo="${atmo}"] .atmo-bloom`);
      expect(css).toContain(`#stage[data-atmo="${atmo}"] .astrolabe`);
    }
    const bloomRule = css.match(/\.atmo-bloom\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(bloomRule).toContain("pointer-events: none");
    expect(bloomRule).toContain("z-index: 0");
    expect(bloomRule).toContain("transition: background 0.9s ease, opacity 0.9s ease");
  });
});
