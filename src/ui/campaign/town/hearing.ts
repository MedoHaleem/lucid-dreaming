import { PATIENT_IDS, type PatientId } from "../../../game/campaign/story";
import type { AmbienceMix } from "../../ambience";
import { groundY, PATIENT_SPOTS, RIVER_X, ROADS } from "./layout";
import { HURRY_SPEED, WALK_SPEED } from "./motion";

/** What the walking player hears, as plain arithmetic: footsteps, places and who is near. */

export type Ground = "dust" | "stone";

/** Asphalt under a little sand on the roads, paving everywhere else. */
export const groundAt = (x: number, z: number): Ground =>
  ROADS.some(([x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1) ? "dust" : "stone";

export interface Ear {
  x: number;
  z: number;
  /** Where the camera looks, in radians from south (+z) towards east (+x). */
  yaw: number;
}

const distance = (ear: Ear, x: number, z: number): number => Math.hypot(x - ear.x, z - ear.z);

/** Which side something is on, -1 left to 1 right. Things within arm's reach are in the middle. */
export function sideOf(ear: Ear, x: number, z: number): number {
  const [dx, dz] = [x - ear.x, z - ear.z];
  const away = Math.hypot(dx, dz);
  return ((-dx * Math.cos(ear.yaw) + dz * Math.sin(ear.yaw)) / (away || 1)) * Math.min(1, away / 3);
}

/** Loudness by distance: half at `half` metres, nothing from `end` on. */
const near = (away: number, half: number, end: number): number =>
  away >= end ? 0 : (1 / (1 + (away / half) ** 2)) * Math.min(1, (end - away) / (end * 0.3));

const AHWA = { x: -15.6, z: 4.4 };
const PHARMACY = { x: 16.4, z: -5.8 };

/** Everything that sounds around this spot. */
export function townMix(ear: Ear): AmbienceMix {
  const river = near(ear.x - RIVER_X, 9, 34);
  const mix: AmbienceMix = { amb_street: { level: 0.75 - 0.35 * river } };
  if (river > 0) mix.amb_river = { level: river, pan: 0.6 * sideOf(ear, RIVER_X, ear.z) };
  const ahwa = near(distance(ear, AHWA.x, AHWA.z), 5, 24);
  if (ahwa > 0) mix.amb_ahwa = { level: ahwa, pan: 0.7 * sideOf(ear, AHWA.x, AHWA.z) };
  const pharmacy = near(distance(ear, PHARMACY.x, PHARMACY.z), 3.6, 15);
  if (pharmacy > 0) mix.amb_pharmacy = { level: pharmacy, pan: 0.7 * sideOf(ear, PHARMACY.x, PHARMACY.z) };
  return mix;
}

export interface Footstep {
  ground: Ground;
  /** 0 is a quiet walk, 1 a full hurry. */
  effort: number;
  /** How hard this foot comes down, 1 is a normal step. */
  weight: number;
  side: "left" | "right";
  /** Somebody else's: how much of it reaches the player, and from which side. */
  away?: { level: number; pan: number };
}

/** How the steps of somebody walking by reach the player; null when they are too far off. */
export function overheard(ear: Ear, x: number, z: number): Footstep["away"] | null {
  const level = 0.6 * near(distance(ear, x, z), 3, 9);
  return level > 0 ? { level, pan: 0.8 * sideOf(ear, x, z) } : null;
}

/** Turns the walk into footsteps: the left heel lands at stride 0, the right one at 0.5. */
export function createFootsteps(): (from: number, to: number, speed: number, at: { x: number; z: number }) => Footstep | null {
  let quickest = 0;
  let height: number | null = null;
  return (from, to, speed, at) => {
    const strike = Math.floor(from * 2) !== Math.floor(to * 2);
    // Whoever stops with a foot in the air still has to put it down.
    const stopping = quickest > 0.9 && speed < 0.5 && !strike && to % 0.5 > 0.19;
    quickest = stopping || speed === 0 ? 0 : speed < 0.5 ? quickest : Math.max(quickest, speed);
    if (!strike && !stopping) return null;
    const ground = groundY(at.x, at.z);
    const kerb = height !== null && ground !== height;
    height = ground;
    return {
      ground: groundAt(at.x, at.z),
      effort: Math.max(0, Math.min(1, (speed - WALK_SPEED) / (HURRY_SPEED - WALK_SPEED))),
      weight: (stopping ? 0.4 : Math.min(1, 0.45 + speed / WALK_SPEED / 1.8)) * (kerb ? 1.2 : 1),
      side: (stopping ? to > 0.5 : to < 0.5) ? "left" : "right",
    };
  };
}

const HEARD = 5;
const FORGOTTEN = 8;

/** Says once when the player comes near somebody, and not again until they have walked away. */
export function createApproach(): (ear: Ear) => PatientId | null {
  const known = new Set<PatientId>();
  return (ear) => {
    let met: PatientId | null = null;
    for (const id of PATIENT_IDS) {
      const away = distance(ear, PATIENT_SPOTS[id].x, PATIENT_SPOTS[id].z);
      if (away > FORGOTTEN) known.delete(id);
      else if (away < HEARD && !known.has(id)) {
        known.add(id);
        met = id;
      }
    }
    return met;
  };
}
