// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const CSS = readFileSync(resolve(process.cwd(), "src/styles/tutorial.css"), "utf8");
const MAIN = readFileSync(resolve(process.cwd(), "src/main.ts"), "utf8");
const HTML = readFileSync(resolve(process.cwd(), "index.html"), "utf8");

/** Treat both pretty and minified-ish declaration spacing alike. */
const compact = (value: string): string => value.replace(/\s+/g, " ");

function block(selector: string): string {
  const start = CSS.indexOf(selector);
  if (start < 0) throw new Error(`Missing CSS selector: ${selector}`);
  return compact(CSS.slice(start, CSS.indexOf("}", start) + 1));
}

describe("tutorial.css — spec §6 values", () => {
  it("is imported from main.ts after the base sheets", () => {
    expect(MAIN).toMatch(/import "\.\/styles\/tutorial\.css";/);
    expect(MAIN.indexOf("./styles/tutorial.css")).toBeGreaterThan(
      MAIN.indexOf("./styles/spec-mobile.css"),
    );
  });

  it("defines the full-viewport dimmer with the exact spec colours and transition", () => {
    const rule = block(".tutorial-backdrop {");
    expect(rule).toContain("position: fixed");
    expect(rule).toContain("inset: 0");
    expect(rule).toContain("z-index: 900");
    expect(rule).toContain("background: rgba(6, 9, 18, 0.52)");
    expect(rule).toContain("pointer-events: none");
    expect(rule).toContain("transition: opacity 220ms ease");
    expect(CSS).toContain(".tutorial-backdrop.is-hidden");
  });

  it("defines .tutorial-focus with exactly the spec ring, z-index and animation", () => {
    const rule = block(".tutorial-focus {");
    expect(rule).toContain("position: relative");
    expect(rule).toContain("z-index: 960 !important");
    expect(rule).toContain(
      "box-shadow: 0 0 0 3px #ffd166, 0 0 24px rgba(255, 209, 102, 0.7) !important",
    );
    expect(rule).toContain("animation: tutorialPulse 1.8s infinite ease-in-out");
    expect(CSS).toMatch(/@keyframes tutorialPulse\s*\{/);
  });

  it("keeps cards, zones and anchors absolutely positioned while focused", () => {
    expect(CSS).toContain(".card.tutorial-focus");
    expect(CSS).toContain(".zone.tutorial-focus");
    expect(CSS).toContain(".tutorial-zone-anchor.tutorial-focus");
    const rule = compact(CSS.slice(CSS.indexOf(".card.tutorial-focus"), CSS.indexOf("}", CSS.indexOf(".card.tutorial-focus")) + 1));
    expect(rule).toContain("position: absolute");
    // Anchored elements lift their stacking-context parents above the dimmer.
    expect(CSS).toMatch(/#zMem:has\(#memory-zone\.tutorial-focus\)/);
    expect(CSS).toMatch(/#zRoom:has\(#locked-room-zone\.tutorial-focus\)/);
    expect(CSS).toMatch(/#acts:has\(#ap-counter\.tutorial-focus\)/);
    // #stage loses perspective while mounted so the fixed backdrop covers the viewport.
    expect(CSS).toMatch(/#stage\.tutorial-active\s*\{\s*perspective: none;/);
    expect(CSS).toMatch(/#wrap\.tutorial-active #ctl\s*\{[^}]*z-index: 950;/);
  });

  it("defines the coach panel with spec geometry and glass treatment", () => {
    const rule = block(".tutorial-coach-panel {");
    expect(rule).toContain("position: fixed");
    expect(rule).toContain("z-index: 980");
    expect(rule).toContain("max-width: 440px");
    expect(rule).toContain("backdrop-filter: blur(");
    expect(CSS).toMatch(/\.tutorial-coach-panel\[data-dock="top"\]\s*\{\s*top: 16px;/);
    expect(CSS).toMatch(/\.tutorial-coach-panel\[data-dock="bottom"\]\s*\{\s*bottom: 20px;/);
    // Modal step: relocated to <body> so it can exceed the z-5000 veil.
    expect(CSS).toMatch(/\.tutorial-coach-panel\.is-over-veil\s*\{\s*z-index: 5100;/);
    expect(CSS).toMatch(/\.tutorial-coach-panel\[data-horizontal="center"\]\s*\{/);
  });

  it("makes the coach panel a full-width compact mobile banner below 768px", () => {
    const mobileStart = CSS.indexOf("@media (max-width: 767px)");
    expect(mobileStart).toBeGreaterThan(-1);
    const mobile = compact(CSS.slice(mobileStart, CSS.indexOf("@keyframes", mobileStart) > -1 ? CSS.length : CSS.length));
    expect(mobile).toContain("width: calc(100vw - 24px)");
    expect(mobile).toContain("padding: 12px 14px");
    expect(mobile).toContain("left: 12px");
    expect(mobile).toContain("right: 12px");
    expect(mobile).toContain("is-flipped");
  });

  it("defines the 280ms nudge animation with horizontal shake + border flash, and reduced-motion fallbacks", () => {
    expect(CSS).toMatch(/\.tutorial-coach-panel\.tutorial-coach-nudge\s*\{\s*animation: tutorialCoachNudge 280ms/);
    const keyframes = compact(CSS.slice(CSS.indexOf("@keyframes tutorialCoachNudge")));
    expect(keyframes).toContain("translateX(");
    expect(keyframes).toContain("border-color:");
    expect(CSS).toContain("@media (prefers-reduced-motion: reduce)");
    expect(CSS).toContain("animation: none");
    expect(CSS).toContain("transition: none");
  });

  it("styles the score preview badge, tutorial HUD and title entry badge", () => {
    const badge = block(".score-preview-badge {");
    expect(badge).toContain("position: absolute");
    expect(badge).toContain("pointer-events: none");
    expect(badge).toContain("z-index: 30");
    expect(CSS).toContain("#score-hud {");
    expect(CSS).toContain(".tut-entry");
    expect(CSS).toContain(".tut-badge");
    expect(CSS).toContain(".tutorial-step-pill");
    expect(CSS).toContain(".tutorial-exit");
    expect(CSS).toContain(".tutorial-continue");
    expect(CSS).toContain(".setup-actions--modes");
  });
});

describe("stable End Turn anchor", () => {
  it("index.html keeps #bEnd and wraps the label in #end-turn-btn", () => {
    expect(HTML).toMatch(/<button class="go" id="bEnd">\s*<span id="end-turn-btn">End turn<\/span>\s*<\/button>/);
  });

  it("the tactical preview layer writes labels into #end-turn-btn so the anchor survives Jolt Awake", () => {
    const layer = readFileSync(
      resolve(process.cwd(), "src/ui/spec/layers/tactical-preview.layer.ts"),
      "utf8",
    );
    expect(layer).toContain('target.querySelector<HTMLElement>("#end-turn-btn")');
    expect(layer).toContain("function writeEndLabel");
    expect(layer).toContain("writeEndLabel(button, FEAR_LABEL)");
    expect(layer).toContain("writeEndLabel(target, END_LABEL)");
  });
});
