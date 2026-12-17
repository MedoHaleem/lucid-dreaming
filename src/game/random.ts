import type { RandomSource } from "./types";

/** A small injectable random source. Tests pass a seed; the browser can omit it. */
export function createRandom(seed?: number): RandomSource {
  let state = (seed ?? 0) >>> 0;
  const next = () => {
    if (seed === undefined) return Math.random();
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    int(maxExclusive) {
      if (maxExclusive <= 0) throw new Error("int() needs a positive bound");
      return Math.floor(next() * maxExclusive);
    },
    pick(items) {
      if (items.length === 0) throw new Error("pick() needs a non-empty list");
      return items[Math.floor(next() * items.length)] as (typeof items)[number];
    },
    shuffle(items) {
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [items[i], items[j]] = [items[j] as (typeof items)[number], items[i] as (typeof items)[number]];
      }
      return items;
    },
  };
}
