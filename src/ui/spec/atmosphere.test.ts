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

  it("spins the astrolabe slowly, masks the central scene lane clear, and is static under reduced motion", () => {
    expect(css).toMatch(/\.astrolabe\s*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.astrolabe\s*\{[^}]*z-index:\s*0/);
    expect(css).toMatch(/\.astrolabe\s*\{[^}]*opacity:\s*0\.(?:2|3)\d/);
    expect(css).toContain("mask-image: radial-gradient(");
    expect(css).toContain("transparent 0 28%"); // soft hole over the central lane
    expect(css).toContain("-webkit-mask-image: radial-gradient(");

    const motion = css.indexOf("@media (prefers-reduced-motion: no-preference)");
    expect(motion).toBeGreaterThan(-1);
    expect(css.indexOf("animation: astrolabe-spin 360s linear infinite;")).toBeGreaterThan(motion);
    expect(css.indexOf("animation: astrolabe-counter-spin 240s linear infinite;")).toBeGreaterThan(
      motion,
    );
    expect(css.indexOf("animation: astrolabe-moon-drift 420s linear infinite;")).toBeGreaterThan(
      motion,
    );
    expect(css).toContain("@keyframes astrolabe-spin");
    expect(css).toContain("@keyframes astrolabe-counter-spin");
    expect(css.slice(0, motion)).not.toContain("animation: astrolabe-spin");

    // Reduced motion explicitly resets every atmosphere animation and keeps
    // the instrument at its painted angle.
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
  });

  it("reuses #stage data-atmo variables for location-reactive lighting without board changes", () => {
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
