import { describe, expect, it } from "vitest";
import {
  PHONE_BAR_HEIGHT,
  PHONE_FEAR_HEIGHT,
  PHONE_MIN_STAGE_HEIGHT,
  phoneGeometry,
  phoneSceneGrid,
  phoneSceneSlot,
  type PhoneRect,
} from "./phone-layout";

/** Stage sizes left by real phones once the browser bars and the top HUD are gone. */
const STAGES: ReadonlyArray<readonly [name: string, width: number, height: number]> = [
  ["iPhone SE 1 in Safari", 308, 428],
  ["small Android in Chrome", 348, 508],
  ["iPhone SE 3 in Safari", 363, 500],
  ["iPhone 14 in Safari", 378, 612],
  ["Pixel 8 in Chrome", 400, 680],
  ["iPhone 15 Pro Max", 418, 760],
  ["small tablet", 740, 900],
];

const bottom = (rect: PhoneRect): number => rect.y + rect.h;
const right = (rect: PhoneRect): number => rect.x + rect.w;

describe("one-screen phone geometry", () => {
  for (const [name, width, height] of STAGES) {
    it(`stacks every row without overlap on ${name} (${width}×${height})`, () => {
      for (let sceneCount = 0; sceneCount <= 10; sceneCount += 1) {
        for (const fearWarning of [false, true]) {
          const g = phoneGeometry({ width, height, sceneCount, fearWarning });
          expect(g.H).toBe(height);
          const piles = Object.values(g.piles);
          for (let i = 1; i < piles.length; i += 1) {
            expect(piles[i]!.x).toBeGreaterThanOrEqual(right(piles[i - 1]!));
          }
          expect(right(piles.at(-1)!)).toBeLessThanOrEqual(g.W - g.pad);
          expect(g.location.y).toBeGreaterThanOrEqual(bottom(piles[0]!));
          expect(g.scene.y).toBeGreaterThanOrEqual(bottom(g.location));
          expect(g.actors.y).toBeGreaterThanOrEqual(bottom(g.scene));

          // Two rows of ability and ally tiles end above the turn bar, and the
          // fear warning gets a line of its own between them.
          const actorsBottom = g.actors.y + g.actors.h * 2 + g.actors.gap;
          expect(actorsBottom + (fearWarning ? PHONE_FEAR_HEIGHT : 0)).toBeLessThanOrEqual(g.bar.y);
          expect(g.bar.y + PHONE_BAR_HEIGHT).toBe(g.H);
          expect(g.actors.cols * g.actors.w + (g.actors.cols - 1) * g.actors.gap).toBeLessThanOrEqual(
            g.W - g.pad * 2,
          );
          // Thumb-sized targets.
          expect(g.actors.h).toBeGreaterThanOrEqual(44);
          expect(g.actors.w).toBeGreaterThanOrEqual(44);
        }
      }
    });

    it(`keeps every scene card inside the scene lane on ${name}`, () => {
      for (let count = 1; count <= 10; count += 1) {
        const g = phoneGeometry({ width, height, sceneCount: count });
        const slots = Array.from({ length: count }, (_, i) => phoneSceneSlot(g, i, count));
        for (const [i, slot] of slots.entries()) {
          expect(slot.x).toBeGreaterThanOrEqual(g.scene.x - 1);
          expect(right(slot)).toBeLessThanOrEqual(right(g.scene) + 1);
          expect(slot.y).toBeGreaterThanOrEqual(g.scene.y - 1);
          expect(bottom(slot)).toBeLessThanOrEqual(bottom(g.scene) + 1);
          for (const other of slots.slice(0, i)) {
            const apart =
              slot.x >= right(other) || other.x >= right(slot) || slot.y >= bottom(other) || other.y >= bottom(slot);
            expect(apart).toBe(true);
          }
        }
      }
    });
  }

  it("never shrinks below the smallest playable stage", () => {
    const g = phoneGeometry({ width: 200, height: 200, sceneCount: 3 });
    expect(g.H).toBe(PHONE_MIN_STAGE_HEIGHT);
    expect(g.W).toBe(280);
  });

  it("keeps an ordinary scene in one row tall enough for rules text", () => {
    const g = phoneGeometry({ width: 378, height: 612, sceneCount: 3 });
    expect(g.sceneGrid).toMatchObject({ cols: 3, rows: 1 });
    expect(g.sceneGrid.cardH).toBeGreaterThanOrEqual(168);
  });

  it("adds columns instead of a third row when a crowded scene is short", () => {
    const grid = phoneSceneGrid(8, 336, 190);
    expect(grid.rows).toBe(2);
    expect(grid.cols).toBe(4);
  });
});
