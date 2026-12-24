import { describe, expect, it } from "vitest";
import { PATIENT_IDS } from "../../../game/campaign/story";
import { TOWNSPERSON_IDS, type TownspersonId } from "../../../game/campaign/townspeople";
import { groundY, KERB, PATIENT_SPOTS, PROPS, SOLIDS, solidsWith, SPAWN } from "./layout";
import { answerShot, clearance, HERO_RADIUS, isBehindPost, meetInStreet, nearestPerson, pushOut, talkShot } from "./motion";
import { createStrolls, inView, isSeated, STROLLS, settlesAt, type Street, type Strolls, WALKER_RADIUS, type Walker } from "./strolls";

const FRAME = 1 / 60;
const AWAY = { x: 90, z: 90, speed: 0 };
const gap = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const dice = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

const street = (changes: Partial<Street> = {}): Street => ({ hero: { ...AWAY }, solids: SOLIDS, called: null, talk: null, still: false, ...changes });
const walkerIn = (strolls: Strolls, id: TownspersonId): Walker => strolls.walkers.find((walker) => walker.id === id)!;

/** Lives through `seconds` of the night and looks at every frame. */
function live(strolls: Strolls, on: Street, seconds: number, look?: (t: number) => void): void {
  for (let t = 0; t < seconds; t += FRAME) {
    strolls.advance(on, FRAME);
    look?.(t);
  }
}
const until = (strolls: Strolls, on: Street, done: () => boolean, most = 200): void => {
  for (let t = 0; t < most; t += FRAME) {
    if (done()) return;
    strolls.advance(on, FRAME);
  }
  throw new Error("It never happened");
};
const inTheWay = (walker: Walker, solids = SOLIDS): boolean => {
  // The bench is a solid too, and somebody may sit on it.
  if (walker.rest === "bench" || (walker.leaving === "bench" && walker.done < 1)) return false;
  return gap(pushOut(walker.x, walker.z, WALKER_RADIUS - 0.02, solids), walker) > 1e-3;
};

describe("the strolls of the townspeople", () => {
  it("go on all night without a bump, before and after the patients are healed", () => {
    for (const solids of [SOLIDS, solidsWith(new Set(PATIENT_IDS))]) {
      const strolls = createStrolls();
      const laps = Object.fromEntries(TOWNSPERSON_IDS.map((id) => [id, 0]));
      const last = strolls.walkers.map(({ x, z, next }) => ({ x, z, next }));
      live(strolls, street({ solids }), 330, () => {
        for (const [i, walker] of strolls.walkers.entries()) {
          if (inTheWay(walker, solids)) throw new Error(`${walker.id} is inside something at ${walker.x.toFixed(2)}, ${walker.z.toFixed(2)}`);
          for (const other of strolls.walkers.slice(i + 1)) if (gap(other, walker) < 0.6) throw new Error(`${walker.id} walks into ${other.id}`);
          if (gap(last[i]!, walker) > 0.05) throw new Error(`${walker.id} jumps`);
          if (walker.next < last[i]!.next) laps[walker.id]! += 1;
          last[i] = { x: walker.x, z: walker.z, next: walker.next };
        }
      });
      for (const id of TOWNSPERSON_IDS) expect(laps[id], id).toBeGreaterThanOrEqual(2);
    }
  });

  it("go on with a player who runs about among them", () => {
    const strolls = createStrolls();
    const random = dice(41);
    const hero = { ...SPAWN, speed: 0 };
    const goal = { x: 0, z: 0, until: 0 };
    const last = strolls.walkers.map(({ next }) => next);
    let stops = 0;
    live(strolls, street({ hero }), 400, (t) => {
      if (t > goal.until || gap(goal, hero) < 0.3) Object.assign(goal, { x: -39 + random() * 62, z: -5.5 + random() * 11, until: t + 4 + random() * 14 });
      const [dx, dz] = [goal.x - hero.x, goal.z - hero.z];
      const stride = 3 * FRAME / Math.max(0.1, Math.hypot(dx, dz));
      const to = pushOut(hero.x + dx * stride, hero.z + dz * stride, HERO_RADIUS, [...SOLIDS, ...strolls.bodies]);
      hero.speed = gap(to, hero) / FRAME;
      Object.assign(hero, to);
      for (const [i, walker] of strolls.walkers.entries()) {
        if (inTheWay(walker)) throw new Error(`${walker.id} was pushed into something`);
        if (gap(hero, walker) < 0.5) throw new Error(`${walker.id} and the hero stand in each other`);
        if (walker.next !== last[i]) stops += 1;
        last[i] = walker.next;
      }
    });
    expect(stops).toBeGreaterThan(100);
  });

  it("lead past benches, posts and walls, not along them", () => {
    const strolls = createStrolls();
    const rubbing = strolls.walkers.map(() => 0);
    live(strolls, street(), 240, () => {
      for (const [i, walker] of strolls.walkers.entries()) {
        const touches = walker.stays === null && gap(pushOut(walker.x, walker.z, WALKER_RADIUS + 0.01, SOLIDS), walker) > 1e-3;
        rubbing[i] = touches ? rubbing[i]! + FRAME : 0;
        if (rubbing[i]! > 0.1) throw new Error(`${walker.id} rubs along something at ${walker.x.toFixed(2)}, ${walker.z.toFixed(2)}`);
      }
    });
  });

  it("take kerbs and corners in their own time", () => {
    const strolls = createStrolls();
    const last = strolls.walkers.map(({ y, heading }) => ({ y, heading }));
    const heights = new Set<number>();
    live(strolls, street(), 120, () => {
      for (const [i, walker] of strolls.walkers.entries()) {
        if (Math.abs(walker.y - last[i]!.y) > 0.03) throw new Error(`${walker.id} jumps at a kerb`);
        if (Math.abs(walker.heading - last[i]!.heading) > STROLLS[walker.id].turns * FRAME + 1e-6) throw new Error(`${walker.id} spins round`);
        if (Math.abs(walker.y - groundY(walker.x, walker.z)) < 1e-3) heights.add(groundY(walker.x, walker.z));
        last[i] = { y: walker.y, heading: walker.heading };
      }
    });
    expect([...heights].sort()).toEqual([0, KERB]);
  });

  it("make every stop with their feet flat on the road or on the pavement", () => {
    for (const id of TOWNSPERSON_IDS) for (const at of STROLLS[id].path) {
      if (!("seconds" in at)) continue;
      const [dx, dz] = [Math.sin(at.heading), Math.cos(at.heading)];
      for (const toe of [-0.12, 0.24]) expect(groundY(at.x + dx * toe, at.z + dz * toe), `${id} at ${at.x}, ${at.z}`).toBe(groundY(at.x, at.z));
    }
  });

  it("keep Sayed's bread out of the awnings", () => {
    // They hang 1.45 m out from the shops and lower than the loaves on his head; the rack reaches 0.55 m from its middle.
    const strolls = createStrolls(["sayed"]);
    const [sayed] = strolls.walkers;
    let far = 0;
    live(strolls, street(), 120, () => (far = Math.max(far, Math.abs(sayed!.z))));
    expect(far).toBeLessThan(4.55 - 0.55);
  });

  it("go on past a player who will not move", () => {
    // On Idris's place at the railing, in front of Salma's bench, and where a talk with Sayed leaves the player.
    for (const spot of [{ x: -39.08, z: 4.05 }, { x: -38.7, z: 4.05 }, { x: -35.95, z: 6.3 }, { x: -35.5, z: 6.3 }, { x: -25.3, z: 4 }, { x: -11.2, z: 3.6 }]) {
      const strolls = createStrolls();
      const since = strolls.walkers.map(({ next }) => ({ next, t: 0 }));
      live(strolls, street({ hero: { ...spot, speed: 0 } }), 260, (t) => {
        for (const [i, walker] of strolls.walkers.entries()) {
          if (walker.next !== since[i]!.next || walker.stays !== null) since[i] = { next: walker.next, t };
          if (t - since[i]!.t > 25) throw new Error(`${walker.id} is held up by a player at ${spot.x}, ${spot.z}`);
        }
      });
    }
  });

  it("leave the patients and their visitors alone", () => {
    const strolls = createStrolls();
    live(strolls, street(), 400, () => {
      for (const walker of strolls.walkers) for (const id of PATIENT_IDS) {
        const spot = PATIENT_SPOTS[id];
        if (gap(walker, spot.stand) < 0.8 || gap(walker, spot) < 0.9) throw new Error(`${walker.id} disturbs ${id}`);
      }
      // Whoever passes behind the player, the talk they came for is the one on offer.
      for (const id of PATIENT_IDS) {
        const { stand, x, z } = PATIENT_SPOTS[id];
        const near = nearestPerson({ ...stand, heading: Math.atan2(x - stand.x, z - stand.z) }, strolls.walkers);
        if (near !== id) throw new Error(`${near} takes the prompt from ${id}`);
      }
    });
  });

  it("are walked with their feet, and at a walking pace", () => {
    const strolls = createStrolls();
    const quickest = Object.fromEntries(TOWNSPERSON_IDS.map((id) => [id, 0]));
    const lifted = new Set<TownspersonId>();
    live(strolls, street(), 60, () => {
      for (const walker of strolls.walkers) {
        quickest[walker.id] = Math.max(quickest[walker.id]!, walker.speed);
        if (walker.stride > 0.4) lifted.add(walker.id);
      }
    });
    for (const id of TOWNSPERSON_IDS) expect(quickest[id], id).toBeLessThanOrEqual(STROLLS[id].pace + 1e-6);
    expect(lifted.size).toBe(TOWNSPERSON_IDS.length);
  });
});

describe("somebody on their stroll", () => {
  it("waits a moment for a player who stops in front of them, then goes around", () => {
    const strolls = createStrolls();
    const on = street();
    const sayed = walkerIn(strolls, "sayed");
    until(strolls, on, () => sayed.stays === null && sayed.speed > 1);
    Object.assign(on.hero, { x: sayed.x + Math.sin(sayed.heading) * 1.3, z: sayed.z + Math.cos(sayed.heading) * 1.3 });
    live(strolls, on, 2);
    expect(sayed.speed).toBe(0);
    expect(sayed.heed).toBeGreaterThan(0.95);
    const { x, z, next } = sayed;
    live(strolls, on, 9);
    expect(gap(sayed, { x, z })).toBeGreaterThan(2);
    expect(sayed.heed).toBeLessThan(0.05);
    expect(sayed.next).toBeGreaterThanOrEqual(next);
  });

  it("stops beside whoever stands on their spot", () => {
    const strolls = createStrolls();
    const on = street();
    const hamada = walkerIn(strolls, "hamada");
    until(strolls, on, () => hamada.next === 3);
    Object.assign(on.hero, { x: -11.2, z: 3.6 });
    until(strolls, on, () => hamada.next === 4, 40);
  });

  it("turns to the player for a talk, keeps still and then goes on", () => {
    for (const id of TOWNSPERSON_IDS) {
      const strolls = createStrolls();
      const on = street();
      const walker = walkerIn(strolls, id);
      until(strolls, on, () => walker.stays === null && walker.speed > 0.5);
      Object.assign(on.hero, { x: walker.x + 1.4, z: walker.z });
      on.called = id;
      on.talk = { x: walker.x + 0.7, z: walker.z };
      const { x, z, next } = walker;
      live(strolls, on, 6);
      expect(gap(walker, { x, z }), id).toBeLessThan(0.01);
      expect(Math.sin(walker.heading), id).toBeCloseTo(1);
      expect([walker.rest, walker.done, walker.speed], id).toEqual([STROLLS[id].talk, 1, 0]);
      Object.assign(on, { called: null, talk: null, hero: { ...AWAY } });
      live(strolls, on, 6);
      expect(walker.rest === STROLLS[id].way && (walker.next !== next || gap(walker, { x, z }) > 1), id).toBe(true);
    }
  });

  it("stays on the bench for a talk and gets up only afterwards", () => {
    const strolls = createStrolls();
    const on = street({ called: "salma" });
    const salma = walkerIn(strolls, "salma");
    expect(salma.x).toBeGreaterThan(PROPS.benches[1].x - 0.3);
    expect(salma.x).toBeLessThan(PROPS.benches[1].x + 0.3);
    Object.assign(on.hero, { x: salma.x + 1.4, z: salma.z });
    live(strolls, on, 60);
    expect([isSeated(salma), salma.heed > 0.99]).toEqual([true, true]);
    Object.assign(on, { called: null, hero: { ...AWAY } });
    until(strolls, on, () => !isSeated(salma) && salma.done === 1);
    expect(salma.x).toBeGreaterThan(-36.1);
  });

  it("does not get up into somebody who stands right in front of the bench", () => {
    const strolls = createStrolls();
    const salma = walkerIn(strolls, "salma");
    const on = street({ hero: { x: -35.86, z: 6.3, speed: 0 } });
    live(strolls, on, 70, () => {
      if (gap(salma, on.hero) < 0.6) throw new Error("Salma stands up into the player");
    });
    expect(isSeated(salma)).toBe(true);
    on.hero.x = -34;
    until(strolls, on, () => !isSeated(salma) && salma.done === 1, 5);
  });

  it("brings hands from behind the back by way of the sides", () => {
    const strolls = createStrolls();
    const idris = walkerIn(strolls, "idris");
    const changes = new Set<string>();
    live(strolls, street(), 220, () => changes.add(`${idris.leaving} to ${idris.rest}`));
    expect([...changes].sort()).toEqual(["behind to behind", "behind to hang", "hang to behind", "hang to lean", "lean to hang"]);
  });

  it("does not see a player who comes from behind the bench", () => {
    const salma = walkerIn(createStrolls(), "salma");
    expect(inView(salma, { x: salma.x - 1.2, z: salma.z })).toBe(false);
    expect(inView(salma, { x: salma.x + 1.2, z: salma.z + 0.6 })).toBe(true);
  });

  it("stays where they are when movement is unwelcome", () => {
    const strolls = createStrolls();
    const before = strolls.walkers.map(({ x, z }) => ({ x, z }));
    live(strolls, street({ still: true }), 90);
    expect(strolls.walkers.map(({ x, z }) => ({ x, z }))).toEqual(before);
  });
});

describe("a talk in the street", () => {
  it("finds room and a clear view wherever it happens", () => {
    const strolls = createStrolls();
    const random = dice(5);
    const on = street();
    let [looks, posts] = [0, 0];
    const buried = ([x, y, z]: readonly number[]): boolean => SOLIDS.some((s) => !s.see && y! < s.h
      && (s.kind === "post" ? Math.hypot(x! - s.x, z! - s.z) < s.r : Math.abs(x! - s.x) < s.hw && Math.abs(z! - s.z) < s.hd));
    live(strolls, on, 150, (t) => {
      if (Math.floor(t * 2) === Math.floor((t - FRAME) * 2)) return;
      for (const walker of strolls.walkers) {
        const angle = random() * Math.PI * 2;
        const hero = pushOut(walker.x + Math.sin(angle) * 1.7, walker.z + Math.cos(angle) * 1.7, HERO_RADIUS, SOLIDS);
        if (!inView(walker, hero)) continue;
        const seated = isSeated(walker);
        const { eyes, seatedEyes, busy } = STROLLS[walker.id];
        const meeting = meetInStreet({ ...settlesAt(walker), headY: (seated && seatedEyes) || eyes, busy, ...(seated && { faces: walker.heading }) }, hero);
        const at = `${walker.id} at ${walker.x.toFixed(1)}, ${walker.z.toFixed(1)}`;
        expect(gap(pushOut(meeting.stand.x, meeting.stand.z, HERO_RADIUS, SOLIDS), meeting.stand), at).toBeLessThan(0.05);
        expect(gap(meeting, meeting.stand), at).toBeCloseTo(1.4);
        looks += 1;
        if (isBehindPost(talkShot(meeting).eye, meeting) || isBehindPost(answerShot(meeting).eye, meeting.stand)) posts += 1;
        for (const shot of [talkShot(meeting), answerShot(meeting)]) {
          expect(buried(shot.eye), at).toBe(false);
          expect(clearance(shot.eye, [shot.at[0], shot.at[1] + 0.2, shot.at[2]]), at).toBe(1);
        }
      }
    });
    // Among the ahwa's tables there is not always a way past every post.
    expect(posts / looks).toBeLessThan(0.02);
  });
});
