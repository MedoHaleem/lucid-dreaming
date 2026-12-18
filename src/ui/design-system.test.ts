/// <reference types="node" />
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const styles = readFileSync(fileURLToPath(new URL("../styles.css", import.meta.url)), "utf8");

function relativeLuminance(hex: string): number {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrast(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe("Starry Night design tokens", () => {
  it("keeps the brightest cadmium gold for interactive states and bright card frames", () => {
    const occurrences = styles.match(/#ffd36a/gi) ?? [];
    expect(occurrences.length).toBeGreaterThanOrEqual(2);
    expect(styles).toContain("--gold: #ffd36a");
    expect(styles).toContain(".f.fb {\n  --card-frame: #ffd36a");
    expect(styles).toContain(
      '.card[data-actor="ability"][data-rest="0"][data-playable="true"] .f.fa',
    );
    expect(styles).toContain("border: 3px solid var(--gold)");
    // Resting and invalid abilities never inherit the bright-gold frame selector.
    const restingRule = styles.slice(
      styles.indexOf(".card[data-actor][data-rest]:not([data-rest=\"0\"])"),
      styles.indexOf(".card[data-actor][data-rest]:not([data-rest=\"0\"])") + 120,
    );
    expect(restingRule).toContain("opacity: 0.62");
    expect(restingRule).not.toContain("--gold");
  });

  it("keeps raw cadmium gold out of the feature sheets, which consume the shared tokens", () => {
    const directory = fileURLToPath(new URL("../styles/", import.meta.url));
    const sheets = readdirSync(directory).filter((name) => /^spec-.*\.css$/.test(name));
    expect(sheets.length).toBeGreaterThan(0);
    for (const sheet of sheets) {
      const css = readFileSync(`${directory}/${sheet}`, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/var\([^)]*\)/g, "");
      expect(css, `${sheet} hard-codes #ffd36a instead of --gold`).not.toMatch(/#ffd36a\b/i);
    }
  });

  it("uses painted blues and violets rather than pure black", () => {
    expect(styles).not.toMatch(/#000(?:000)?\b/i);
    expect(styles).not.toMatch(/rgba?\(\s*0\s*,\s*0\s*,\s*0/);
    expect(styles).not.toMatch(/:\s*black\b/i);
    expect(styles).toContain("--prussian: #102a49");
    expect(styles).toContain("--ultramarine: #1c3674");
    expect(styles).toContain("--violet: #4a3578");
    expect(styles).toContain("--umber: #3b2838");
  });

  it("keeps card reading surfaces above WCAG AA 4.5:1", () => {
    // Parchment wash and twilight plate pairs used by .fb and .fd/.fa.
    expect(contrast("#2d1d0f", "#f9edd5")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#49331e", "#f9edd5")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#f3eeff", "#131633")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#d7cdec", "#131633")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#f5ecd7", "#0c152c")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#ffe8e4", "#27132a")).toBeGreaterThanOrEqual(4.5);
    // Primary turn button: dark umber ink on cadmium gold.
    expect(contrast("#2c1a07", "#ffd36a")).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps Georgia and the handwritten face in their intended jobs", () => {
    expect(styles).toContain("--serif: Georgia");
    expect(styles).toMatch(/\.nm\s*\{[^}]*font:\s*italic 700 [^;]*var\(--serif\)/);
    expect(styles).toMatch(/@font-face\s*\{[^}]*Caveat/);
    expect(styles).toMatch(/#dlg\.paper\s*\{[^}]*font-family:\s*var\(--script\)/);
    expect(styles).toContain(".card.static[data-scale=\"reading\"] .tx {\n  font-size: 15px;");
    // Caveat is scoped to the paper surfaces, never applied globally to the board.
    const scriptUses = styles.match(/font-family:\s*var\(--script\)|font:[^;]*var\(--script\)/g) ?? [];
    expect(scriptUses.length).toBeGreaterThan(0);
    expect(styles).not.toMatch(/#stage[^{]*\{[^}]*var\(--script\)/);
  });

  it("self-hosts the Cinzel display faces and keeps 3D shading on leaf faces", () => {
    const typography = readFileSync(
      fileURLToPath(new URL("../styles/spec-typography.css", import.meta.url)),
      "utf8",
    );
    expect(typography).toContain('font-family: "Cinzel Decorative"');
    expect(typography).toContain("cinzel-latin-600.woff2");
    expect(typography).toContain("cinzel-latin-700.woff2");
    expect(typography).toContain("cinzel-decorative-latin-700.woff2");
    expect(typography).toContain("--serif-reading: Georgia");
    expect(typography).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);

    // preserve-3d: no opacity/filter/font-size transitions on the card shell;
    // filters and dimming live on the faces, overlays stay at full ink.
    expect(styles).toContain("#stage .card > .in > .f,\n#stage .card > .in > .k {");
    expect(styles).toContain("#stage .card.actor--rest-2:not(.dim) > .in > .f");
    expect(styles).toContain("@keyframes cand-pulse-gpu");
    expect(styles).not.toMatch(/\.card\s*\{[^}]*font-size 0\.4s/s);
    expect(styles).not.toMatch(/\.card\s*\{[^}]*filter:\s*drop-shadow/s);
  });
});
