/**
 * Player-controlled presentation pacing (1× / 2×).
 *
 * This only shortens the browser adapter's dramatic waits. Rules, random
 * draws, timers inside the Dream core, audio scheduling and the e2e `?fast=1`
 * skip mode are untouched. LocalStorage is optional and best-effort so the
 * game still runs from `file://` private windows and in tests.
 */

export type PacingRate = 1 | 2;

const STORAGE_KEY = "lucid-dreaming.pace";
const RATES: readonly PacingRate[] = [1, 2];

let rate: PacingRate = 1;

function readStoredRate(): PacingRate {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    const parsed = Number(raw);
    return RATES.includes(parsed as PacingRate) ? (parsed as PacingRate) : 1;
  } catch {
    return 1;
  }
}

function writeStoredRate(next: PacingRate): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, String(next));
  } catch {
    // Storage is a convenience, never a requirement.
  }
}

function reflectRate(next: PacingRate): void {
  try {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.pace = String(next);
    }
  } catch {
    // DOM-less hosts still get the in-memory rate.
  }
}

/** Restores the persisted pace once at module load. */
export function initPacing(): PacingRate {
  rate = readStoredRate();
  reflectRate(rate);
  return rate;
}

export function getPacingRate(): PacingRate {
  return rate;
}

export function setPacingRate(next: PacingRate): PacingRate {
  rate = next === 2 ? 2 : 1;
  reflectRate(rate);
  writeStoredRate(rate);
  return rate;
}

/** The next presentation beat, shortened for 2× mode but never to zero. */
export function scaledDuration(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.max(1, Math.round(ms / rate));
}

/** Test-only reset; production code never needs this. */
export function resetPacingForTests(): void {
  rate = 1;
  reflectRate(rate);
}

// Reflect a persisted choice as soon as the browser module is imported.
if (typeof window !== "undefined" && typeof document !== "undefined") {
  rate = readStoredRate();
  reflectRate(rate);
}
