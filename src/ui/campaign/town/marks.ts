import { PATIENT_IDS, type PatientId } from "../../../game/campaign/story";
import { ease } from "./motion";
import { smoothstep } from "./sdf";

/**
 * Where the patients' names stand on the screen, in CSS pixels. A name stays over its patient
 * and only climbs, or steps aside where there is no room to climb, to keep the banisher's hat
 * and the other name clear. Every place follows smoothly from where things are, so nothing
 * flickers at a boundary; whatever has to be decided is decided with a margin and then eased.
 */

/** A point of the town in the picture; whatever is behind the camera is not `ahead`. */
export interface Seen {
  x: number;
  y: number;
  ahead: boolean;
}
/** The banisher's head, hat included: its middle, half its width and its top. */
export interface Head {
  x: number;
  half: number;
  top: number;
}
export interface Mark {
  /** Middle and top of the name. */
  x: number;
  y: number;
  /** At which edge of the screen an arrow points to somebody out of view. */
  edge: "" | "left" | "right";
}

/** Half the width of a name with its paint, its height with the star, and what it leaves to the bar above. */
export interface MarkSize {
  half: number;
  high: number;
  top: number;
}
/** On a low screen `street.css` puts the distance beside the name, so that two names fit over the hat. */
export const markSize = ({ h }: { h: number }): MarkSize => (h <= 480 ? { half: 62, high: 44, top: 58 } : { half: 52, high: 70, top: 66 });
/** Pixels between a name and what it keeps clear of, and those over which it climbs. */
const AIR = 8;
const CLIMB = 48;
/** What a name keeps from the sides of the screen and from the hint below. */
export const EDGE = { side: 56, bottom: 90 } as const;
/** Seconds in which half of a decision is carried out. */
const HALF_TIME = 0.08;

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const within = (low: number, high: number, v: number): number => Math.max(low, Math.min(high, v));
/** How far something reaches to the side of its middle for a name of this size, and where a name over it begins. */
const needed = (thing: Head, size: MarkSize): number => thing.half + size.half + AIR;
const above = (thing: Head, size: MarkSize): number => thing.top - AIR - size.high;
/** How far a name has to climb over something, 0..1: all the way before the two could touch. */
const climb = (x: number, thing: Head, size: MarkSize): number =>
  1 - smoothstep(needed(thing, size), needed(thing, size) + CLIMB, Math.abs(x - thing.x));

/** One name and the hat it keeps clear of. */
interface Way {
  /** There is no room above, so the name goes round; `round` is how far it has. */
  blocked: boolean;
  round: number;
  /** To which side, -1 or 1, and how far it has changed to that. */
  side: number;
  shift: number;
}

/** `spare` is the height that something else wants between the name and the bar above. */
function clearOf(hat: Head, at: Mark, size: MarkSize, weight: number, spare: number, way: Way, dt: number): Mark {
  const room = above(hat, size);
  const aside = at.x - hat.x;
  way.blocked = room - spare < size.top + (way.blocked ? 12 : 0);
  if (Math.abs(aside) > 30 || way.side === 0) way.side = aside < 0 ? -1 : 1;
  way.round = ease(way.round, way.blocked ? 1 : 0, HALF_TIME, dt);
  way.shift = ease(way.shift, way.side, HALF_TIME, dt);
  const push = mix(-Math.max(0, needed(hat, size) + aside), Math.max(0, needed(hat, size) - aside), (way.shift + 1) / 2);
  return {
    ...at, x: at.x + push * way.round * weight,
    y: mix(at.y, Math.min(at.y, Math.max(size.top, room)), climb(at.x, hat, size) * weight * (1 - way.round)),
  };
}

export type PlaceMarks = (
  dt: number, screen: { w: number; h: number }, head: Head | null, seen: Record<PatientId, Seen | null>,
) => Record<PatientId, Mark | null>;

/** Call it once a frame; whoever is null in `seen` has no name now, and `head` is null while the banisher is not in the picture. */
export function createMarks(): PlaceMarks {
  const way = (): Way => ({ blocked: false, round: 0, side: 0, shift: 0 });
  const ways = { mariam: way(), kamal: way() };
  const edges: Record<PatientId, Mark["edge"]> = { mariam: "", kamal: "" };
  /** What was there last, and how much of it still counts. */
  let hat: Head | null = null;
  let hatThere = 0;
  let kamalThere = 0;
  let fresh = true;

  /** Over the patient, or at the edge of the screen on their side. */
  const natural = (id: PatientId, { x, y, ahead }: Seen, { w, h }: { w: number; h: number }, { top }: MarkSize): Mark => {
    const [left, right] = [EDGE.side, w - EDGE.side];
    const height = within(top, h - EDGE.bottom, y);
    if (!ahead) {
      // Straight behind him either side is as good, so the arrow stays where it is.
      if (!edges[id] || Math.abs(x - w / 2) > w * 0.12) edges[id] = x < w / 2 ? "left" : "right";
      return { x: edges[id] === "left" ? left : right, y: h / 2, edge: edges[id] };
    }
    const over = Math.max(left - x, x - right);
    if (over > 0) edges[id] = x < w / 2 ? "left" : "right";
    else if (over < -12) edges[id] = "";
    // Far outside, the height in the picture says nothing any more.
    return { x: within(left, right, x), y: mix(height, h / 2, smoothstep(0, w / 2, over)), edge: edges[id] };
  };

  return (dt, screen, head, seen) => {
    const none = { mariam: null, kamal: null };
    if (PATIENT_IDS.every((id) => !seen[id])) {
      fresh = true;
      return none;
    }
    // The first picture has nothing to ease from.
    const step = fresh ? 9 : dt;
    fresh = false;
    if (head) hat = head;
    hatThere = ease(hatThere, head ? 1 : 0, HALF_TIME, step);
    kamalThere = ease(kamalThere, seen.kamal ? 1 : 0, HALF_TIME, step);
    const size = markSize(screen);
    const inside = (mark: Mark): Mark => ({ ...mark, x: within(EDGE.side, screen.w - EDGE.side, mark.x) });
    const [mariam, kamal] = [seen.mariam && natural("mariam", seen.mariam, screen, size), seen.kamal && natural("kamal", seen.kamal, screen, size)];
    const place = (id: PatientId, mark: Mark, spare: number): Mark => (hat ? inside(clearOf(hat, mark, size, hatThere, spare, ways[id], step)) : mark);
    const hers = mariam && place("mariam", mariam, 0);
    if (!kamal) return { mariam: hers, kamal: null };
    const over = (x: number, his: Mark): number => climb(x, { x: his.x, half: size.half, top: his.y }, size) * kamalThere;
    const his = place("kamal", kamal, hers ? (size.high + AIR) * over(hers.x, kamal) : 0);
    if (!hers) return { mariam: null, kamal: his };
    // Always hers over his: she is the taller one, and a fixed order never changes back and forth.
    const together = over(hers.x, his);
    hers.y = mix(hers.y, Math.min(hers.y, Math.max(size.top, his.y - AIR - size.high)), together);
    // Under the bar at the top there is no room for hers, so his goes down instead.
    his.y += together * Math.max(0, size.top - (his.y - AIR - size.high));
    // His name comes back once hers has made room.
    return { mariam: hers, kamal: kamalThere < 0.97 ? null : his };
  };
}
