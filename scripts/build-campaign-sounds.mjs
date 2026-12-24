import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Take, dice, dropOthers, echo, filter, glide, level, mix, noise, option, shape, struck, tone, wantedKeys, withEnds, writeMp3 } from "./lib/sound.mjs";

/**
 * Builds the campaign's ambience and effects from nothing but arithmetic: Flow
 * Music turns every request into a song, so it makes the music only. The same
 * run always gives the same files.
 *
 *   node scripts/build-campaign-sounds.mjs [--only amb_river,keys] [--out folder]
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = option("--out") ? path.resolve(option("--out")) : path.join(root, "src", "assets");

const TAU = Math.PI * 2;
const LOOP = 24;
/** A slow swell that closes on itself: `rounds` whole waves in one loop. */
const swell = (rounds, low, high, turn = 0) => (t) => low + (high - low) * (0.5 - 0.5 * Math.cos((TAU * rounds * t) / LOOP + turn));

// ── Things that make a sound ─────────────────────────────────────────────────

const clink = (r, size = 1) =>
  struck([[2150, 0.5, 0.35], [3420, 0.7, 0.28], [5230, 0.6, 0.2], [7900, 0.3, 0.1]].map(([f, a, d]) => [(f / size) * r.between(0.97, 1.03), a * r.between(0.6, 1), d]));
const wood = (r, size = 1) =>
  struck([[620, 0.8, 0.05], [1180, 0.9, 0.035], [2150, 0.5, 0.02], [3300, 0.25, 0.012]].map(([f, a, d]) => [(f / size) * r.between(0.94, 1.06), a * r.between(0.6, 1), d]));
const drop = (r) => glide(r.between(0.045, 0.08), r.between(620, 900), r.between(1300, 1900), (t) => Math.exp(-4 * t) * Math.min(1, t * 25));
const thump = (from, to, seconds) => glide(seconds, from, to, (t) => Math.exp(-5 * t) * Math.min(1, t * 40));
const hiss = (r, seconds, low, high, curve) => shape(filter(filter(noise(seconds, r, "pink"), "high", low), "low", high), curve);
const pulse = (length, attack = 0.004) => (t) => Math.min(1, t / attack) * Math.exp((-5 * t) / length);
const cricket = (r, pitch) => {
  const chirps = new Take(0.16);
  for (let i = 0; i < 4; i++) chirps.add(i * 0.034, glide(0.022, pitch * r.between(0.995, 1.005), pitch * 1.01));
  return chirps.data;
};
const dieRoll = (r) => {
  const roll = new Take(0.6);
  for (let at = 0, gap = 0.028; at < 0.42; at += gap, gap *= r.between(1.05, 1.35)) roll.add(at, wood(r, r.between(0.55, 0.75)), r.between(0.35, 0.8));
  return roll.data;
};
const bubble = (r) => glide(r.between(0.03, 0.07), r.between(260, 420), r.between(500, 900), (t) => Math.sin(Math.PI * t) * (1 - t));
/** Wood or metal that sticks and slips: a chair leg, a hinge, a swing. */
const scrape = (r, seconds, rate, body, curve) => {
  let next = 0;
  let grip = 1;
  const rub = noise(seconds, r, "pink");
  const jerks = tone(seconds, (t, i) => {
    if (t < next) return rub[i] * 0.16 * grip;
    // Never regular, or it turns into a buzzer.
    next = t + r.between(0.35, 1.9) / rate(t / seconds);
    grip = r.between(0.2, 1);
    return grip;
  });
  return shape(mix(...body.map(([frequency, strength, q]) => [filter(jerks, "band", frequency, q), strength])), (t) => curve(t / seconds));
};
const birds = (r, take, songs, from, to) => {
  for (let i = 0; i < songs; i++) {
    const [start, pitch, notes] = [r.between(from, to), r.between(2900, 4600), 2 + Math.floor(r() * 4)];
    for (let n = 0; n < notes; n++) take.add(start + n * r.between(0.1, 0.16), glide(r.between(0.05, 0.1), pitch * r.between(0.9, 1.1), pitch * r.between(0.95, 1.3)), r.between(0.3, 1));
  }
};
/** People too far away to understand: a voice's pitch and vowels, and nothing else. */
const murmur = (r, seconds, pitch, vowels) => {
  let phase = 0;
  let [speaking, until, height] = [false, 0, pitch];
  let loud = 0;
  const voice = tone(seconds, (t) => {
    if (t >= until) {
      speaking = !speaking && t < seconds - 0.5;
      until = t + (speaking ? r.between(0.09, 0.26) : r() < 0.2 ? r.between(0.5, 1.6) : r.between(0.03, 0.08));
      height = pitch * r.between(0.86, 1.2);
    }
    loud += ((speaking ? 1 : 0) - loud) * 0.0012;
    phase += height / 44100;
    return (2 * (phase % 1) - 1) * loud;
  });
  const vowel = (t) => vowels[0] + (vowels[1] - vowels[0]) * (0.5 + 0.5 * Math.sin(t * 5.3) * Math.sin(t * 1.7 + 1));
  return filter(filter(voice, "band", vowel, 2.2), "low", vowels[1] * 1.4);
};

// ── Ambience: every bed is one closed loop of 24 seconds, left and right ─────

const both = (draw) => [draw(0), draw(1)];
const bed = (r, colour, low, high, curve) => shape(filter(filter(noise(LOOP, r, colour), "low", high, 0.7, { loop: true }), "high", low, 0.7, { loop: true }), curve);
const close = (part) => {
  // Noise has no natural end, so its last second dissolves into its first.
  const [fade, n] = [44100, part.length];
  const loop = Float32Array.from(part);
  for (let i = 0; i < fade; i++) loop[n - fade + i] = part[n - fade + i] * Math.cos((Math.PI * i) / fade / 2) + part[fade - 1 - i] * Math.sin((Math.PI * i) / fade / 2);
  return loop;
};
const air = (...parameters) => close(bed(...parameters));
const loop = () => new Take(LOOP, { loop: true });
const place = (take, r, count, draw, gain, from = 0, to = LOOP) => {
  for (let i = 0; i < count; i++) take.add(r.between(from, to), draw(r), gain * r.between(0.4, 1));
  return take;
};
const far = (take, seconds, bright, seed, dry = 0.15) => echo(take, { seconds, bright, seed, wet: 1, dry });

const AMBIENCE = {
  amb_street: () => both((side) => {
    const r = dice(110 + side);
    const take = loop().add(0, air(r, "brown", 60, 240, swell(2, 0.5, 0.9, side)), 0.2).add(0, air(r, "pink", 240, 820, swell(3, 0.08, 0.3, 1 + side)));
    take.add(0, tone(LOOP, (t) => Math.sin(TAU * 100 * t) * 0.6 + Math.sin(TAU * 200 * t) * 0.4 + Math.sin(TAU * 300 * t) * 0.5), 0.004);
    // One car, some streets away.
    take.add(7, shape(filter(noise(7, dice(7)), "band", (t) => 230 + 180 * Math.exp(-((t - 3.4) ** 2) / 2), 0.8), (t) => Math.sin((Math.PI * t) / 7) ** 3), side ? 0.2 : 0.13);
    for (let i = 0; i < 26; i++) take.add(i * (LOOP / 26) + r.between(0, 0.1), cricket(r, 4150), 0.01);
    const sign = loop().add(4.3, scrape(r, 0.5, () => 46, [[930, 1, 14], [1880, 0.5, 14]], (t) => Math.sin(Math.PI * t))).add(17.6, scrape(r, 0.4, () => 52, [[990, 1, 14], [2010, 0.4, 14]], (t) => Math.sin(Math.PI * t)));
    return take.add(0, far(sign, 1.2, 1800, 3 + side).data, 0.03).data;
  }),
  amb_river: () => both((side) => {
    const r = dice(210 + side);
    const take = loop().add(0, air(r, "brown", 90, 520, swell(4, 0.25, 0.6, side * 2)), 0.17).add(0, air(r, "pink", 300, 1300, swell(5, 0.03, 0.09, side)));
    // Water lifting against the stone, then running back out of the cracks.
    for (let i = 0; i < 10; i++) {
      const [start, size] = [i * (LOOP / 10) + r.between(-0.5, 0.5), r.between(0.4, 1)];
      const run = r.between(2, 3.2);
      take.add(start, shape(filter(filter(noise(run, r, "pink"), "low", (t) => 500 + 1100 * Math.exp(-(((t - 0.7) / 0.6) ** 2))), "high", 240), (t) => Math.sin(Math.PI * Math.min(1, (t / run) ** 0.6)) ** 2), 0.2 * size);
      for (let b = 0; b < 14; b++) take.add(start + 0.6 + r.between(0, run * 0.7), bubble(r), 0.07 * size * r());
    }
    for (const [pitch, every, gain] of side ? [[4520, 34, 0.02], [4890, 27, 0.008]] : [[4520, 34, 0.009], [4240, 30, 0.018]]) {
      for (let i = 0; i < every; i++) if (r() > 0.12) take.add(i * (LOOP / every), cricket(r, pitch), gain);
    }
    return take.data;
  }),
  amb_ahwa: () => both((side) => {
    const r = dice(310 + side);
    const take = loop();
    place(take, r, 9, (d) => clink(d, d.between(0.8, 1.2)), 0.09);
    for (const start of side ? [3.1, 14.4] : [8.2, 19.7]) for (let i = 0; i < 6; i++) take.add(start + i * 0.17 + r.between(0, 0.03), clink(r, 0.8), 0.05);
    for (const start of side ? [5.6, 16.9] : [0.8, 11.5, 21.6]) {
      take.add(start, dieRoll(r), 0.3);
      take.add(start + r.between(1, 1.6), wood(r), 0.5).add(start + r.between(1.8, 2.4), wood(r, 1.1), 0.4);
    }
    // A water pipe, drawn slowly.
    for (const start of side ? [10.2] : [2.4, 17.1]) for (let i = 0; i < 46; i++) take.add(start + i * 0.043 + r.between(0, 0.02), bubble(r), 0.09 * Math.sin((Math.PI * i) / 46));
    take.add(12.3 + side * 5, scrape(r, 0.45, () => 90, [[420, 1, 5], [1100, 0.6, 6]], (t) => Math.sin(Math.PI * t) ** 0.5), 0.12);
    const talk = loop();
    for (const [pitch, start] of side ? [[118, 2], [96, 13]] : [[108, 8], [132, 19]]) talk.add(start, murmur(r, 9, pitch, [360, 620]));
    take.add(0, far(talk, 0.9, 900, 31 + side, 0.1).data, 0.035);
    return far(take, 0.5, 2600, 33 + side, 0.85).add(0, air(r, "brown", 90, 400, swell(3, 0.3, 0.5)), 0.05).data;
  }),
  amb_pharmacy: () => both((side) => {
    const r = dice(410 + side);
    const take = loop().add(0, tone(LOOP, (t) => [[50, 0.3], [100, 1], [150, 0.25], [200, 0.6], [300, 0.4], [400, 0.3], [600, 0.12]].reduce((sum, [f, a]) => sum + a * Math.sin(TAU * f * t + f * (side ? 0.3 : 0)), 0)), 0.05);
    // A drinks fridge behind the counter, on for half of the time.
    const motor = (t) => 0.5 - 0.5 * Math.tanh(6 * Math.cos((TAU * t) / LOOP));
    take.add(0, tone(LOOP, (t) => motor(t) * (Math.sin(TAU * 147 * t) + 0.5 * Math.sin(TAU * 294 * t + Math.sin(TAU * 3 * t)) + 0.2 * Math.sin(TAU * 441 * t))), 0.02);
    take.add(0, air(r, "pink", 200, 900, (t) => 0.3 + 0.7 * motor(t)), 0.05).add(0, air(r, "brown", 90, 420, swell(2, 0.4, 0.6)), 0.08);
    for (let i = 0; i < LOOP; i++) take.add(i + 0.4, struck([[i % 2 ? 2400 : 1950, 1, 0.02], [4300, 0.5, 0.01], [820, 0.4, 0.03]]), side ? 0.05 : 0.09);
    return take.data;
  }),
  amb_home: () => both((side) => {
    const r = dice(510 + side);
    const take = loop().add(0, air(r, "brown", 100, 600, swell(3, 0.2, 0.7, side)), 0.1);
    for (let i = 0; i < LOOP; i++) take.add(i, struck([[i % 2 ? 610 : 520, 1, 0.09], [1380, 0.5, 0.05], [2700, 0.2, 0.02]]), side ? 0.09 : 0.14);
    const outside = loop();
    birds(r, outside, 7, 0, LOOP);
    take.add(0, far(outside, 1.1, 5000, 51 + side).data, 0.055);
    if (side) take.add(15.2, scrape(r, 0.7, () => 34, [[310, 1, 6], [720, 0.6, 7]], (t) => Math.sin(Math.PI * t)), 0.12);
    return take.data;
  }),
  amb_garden: () => both((side) => {
    const r = dice(610 + side);
    const take = loop().add(0, air(r, "brown", 90, 400, () => 0.5), 0.05);
    // Leaves: gusts, each made of many small rustles.
    for (let i = 0; i < 9; i++) {
      const [start, length, gust] = [i * (LOOP / 9) + r.between(-0.8, 0.8), r.between(1.8, 3.6), r.between(0.3, 1)];
      take.add(start, shape(filter(filter(noise(length, r, "pink"), "low", (t) => 700 + 1100 * Math.sin((Math.PI * t) / length)), "high", 300), (t) => Math.sin((Math.PI * t) / length) ** 2 * (0.85 + 0.15 * Math.sin(t * 5 + i) * Math.sin(t * 3.3))), 0.035 * gust);
    }
    for (const [pitch, every, gain] of side ? [[3950, 31, 0.03], [4600, 26, 0.014]] : [[4280, 28, 0.028], [3720, 35, 0.012]]) for (let i = 0; i < every; i++) if (r() > 0.15) take.add(i * (LOOP / every), cricket(r, pitch), gain);
    // A small fire: dry snaps over a low flutter.
    for (let i = 0; i < 9; i++) take.add(r.between(0, LOOP), mix([hiss(r, 0.03, 400, 1800, pulse(0.012, 0.002)), 0.6], [wood(r, r.between(1.3, 2)), 0.5]), 0.07 * r());
    return take.add(0, air(r, "brown", 90, 330, (t) => 0.5 + 0.3 * Math.sin((TAU * 96 * t) / LOOP) * Math.sin((TAU * 41 * t) / LOOP)), 0.12).data;
  }),
  amb_sky: () => both((side) => {
    const r = dice(710 + side);
    const wind = close(filter(noise(LOOP, r), "band", swell(3, 260, 720, side), 1.1, { loop: true }));
    const take = loop().add(0, shape(wind, swell(3, 0.25, 1, side)), 0.35).add(0, air(r, "pink", 500, 1500, swell(3, 0, 0.2, side)), 0.07);
    // Glass chimes tuned to the campaign's own notes.
    const chimes = place(loop(), r, 9, (d) => { const f = d.pick([587.3, 698.5, 880, 1046.5, 1174.7]); return struck([[f, 1, 2.6], [f * 2.76, 0.16, 0.9]], { attack: 0.006 }); }, 1);
    return take.add(0, far(chimes, 3.5, 5000, 71 + side, 0.3).data, 0.045).data;
  }),
  amb_deep: () => both((side) => {
    const r = dice(810 + side);
    const take = loop().add(0, air(r, "brown", 40, 140, swell(2, 0.6, 1, side)), 0.45).add(0, air(r, "pink", 180, 520, swell(3, 0.05, 0.25, 2 * side)), 0.6);
    const drips = place(loop(), r, 8, drop, 1);
    return take.add(0, far(drips, 4, 3200, 81 + side, 0.25).data, 0.2).data;
  }),
  amb_hall: () => both((side) => {
    const r = dice(910 + side);
    const take = loop().add(0, air(r, "brown", 100, 520, swell(2, 0.5, 0.8, side)), 0.14).add(0, air(r, "pink", 300, 1100, swell(3, 0.08, 0.16, side)));
    // Somebody walks through, a long way off, and a door falls shut behind them.
    const event = loop();
    const w = dice(77);
    for (let i = 0; i < 11; i++) event.add(3 + i * 0.62 + w.between(0, 0.03), mix([thump(120, 60, 0.1), 1], [wood(w, 1.3), 0.5]), Math.sin((Math.PI * (i + 1)) / 12) * (side ? i / 11 : 1 - i / 14));
    event.add(12.6, mix([thump(110, 60, 0.4), 0.8], [hiss(w, 0.25, 90, 700, pulse(0.12)), 0.8], [struck([[1450, 0.4, 0.05], [2600, 0.3, 0.04]]), 0.4]));
    return take.add(0, far(event, 3.6, 1500, 91 + side, 0.05).data, 0.4).data;
  }),
  amb_ward: () => both((side) => {
    const r = dice(1010 + side);
    const take = loop().add(0, air(r, "brown", 100, 620, () => 1), 0.12).add(0, air(r, "pink", 400, 1600, () => 0.06)).add(0, tone(LOOP, (t) => Math.sin(TAU * 120 * t) + 0.4 * Math.sin(TAU * 240 * t)), 0.018);
    const event = loop();
    for (let i = 0; i < 12; i++) event.add(i * 2 + 0.5, tone(0.13, (t) => Math.sin(TAU * 880 * t) * Math.min(1, t / 0.01, (0.13 - t) / 0.02)), 0.5);
    const wheels = dice(5);
    event.add(9, shape(filter(noise(6, wheels), "band", 640, 1.5), (t) => Math.sin((Math.PI * t) / 6) ** 2 * (0.5 + 0.5 * Math.abs(Math.sin(TAU * 4.6 * t)) ** 5)), side ? 0.5 : 0.3);
    return take.add(0, far(event, 2.2, 1400, 101 + side, 0.05).data, 0.16).data;
  }),
  amb_water: () => both((side) => {
    const r = dice(1110 + side);
    const take = loop().add(0, air(r, "brown", 60, 340, swell(3, 0.5, 1, side)), 0.24).add(0, close(filter(noise(LOOP, r), "band", swell(4, 160, 380, side), 1.6, { loop: true })), 0.2);
    for (let i = 0; i < 9; i++) {
      const start = r.between(0, LOOP);
      for (let b = 0; b < 9; b++) take.add(start + b * r.between(0.05, 0.13), glide(r.between(0.05, 0.12), r.between(150, 300) * (1 + b * 0.05), r.between(380, 700), (t) => Math.sin(Math.PI * t)), 0.12 * r.between(0.3, 1));
    }
    const knocks = place(loop(), r, 4, () => mix([thump(140, 80, 0.3), 1], [struck([[240, 0.5, 0.2], [410, 0.3, 0.12]]), 0.7]), 1);
    return far(take, 1.6, 700, 111 + side, 0.7).add(0, far(knocks, 3, 500, 113 + side, 0.1).data, 0.3).data;
  }),
  amb_yard: () => both((side) => {
    const r = dice(1210 + side);
    const take = loop().add(0, shape(close(filter(noise(LOOP, r), "band", swell(3, 240, 560, side), 0.9, { loop: true })), swell(3, 0.3, 1, side)), 0.22);
    // An empty swing, there and back.
    const swing = loop();
    for (let i = 0; i < 8; i++) for (const [gap, f] of [[0, 760], [1.35, 620]]) swing.add(i * 3 + gap, scrape(r, 0.55, (t) => 60 + 40 * Math.sin(Math.PI * t), [[f, 1, 16], [f * 2.02, 0.6, 16], [f * 3.1, 0.25, 14]], (t) => Math.sin(Math.PI * t)), i % 2 ? 0.8 : 1);
    const children = loop();
    for (const [pitch, start] of side ? [[310, 1], [360, 12]] : [[285, 6], [335, 16]]) children.add(start, murmur(r, 8, pitch, [520, 1250]));
    return take.add(0, far(swing, 1.8, 2600, 121 + side, 0.4).data, side ? 0.05 : 0.09).add(0, far(children, 4, 1300, 123 + side, 0).data, 0.05).data;
  }),
};

// ── Effects: short single sounds ─────────────────────────────────────────────

const effect = (seconds, build) => {
  const take = new Take(seconds);
  build(take);
  return take;
};
const step = (seed, dusty) => effect(0.34, (take) => {
  const r = dice(seed);
  const [heel, sole] = [r.between(0.9, 1.1), r.between(0.8, 1.2)];
  const roll = r.between(0.052, 0.07);
  take.add(0, thump(dusty ? 105 : 125, 58, 0.09), 0.75 * heel).add(0, hiss(r, 0.05, dusty ? 180 : 300, dusty ? 800 : 1500, pulse(dusty ? 0.03 : 0.018, 0.001)), 0.8 * heel);
  // The knock of a leather heel, then the sole coming down.
  take.add(0, wood(r, dusty ? 2.6 : 1.7), dusty ? 0.2 : 0.4).add(roll, thump(dusty ? 130 : 160, 90, 0.05), 0.3 * sole);
  take.add(roll, hiss(r, 0.14, dusty ? 600 : 500, dusty ? 3200 : 1900, (t) => Math.min(1, t / 0.014) * Math.exp(-t / (dusty ? 0.04 : 0.022))), (dusty ? 0.45 : 0.28) * sole);
  if (dusty) for (let i = 0; i < 9; i++) take.add(roll + r.between(0, 0.13), hiss(r, 0.01, 1200, 5000, pulse(0.005, 0.0006)), 0.35 * r());
});
const jingle = (r, take, hits, over, gain = 1) => {
  for (let i = 0; i < hits; i++) {
    const f = r.between(2600, 4400);
    take.add(over * r() ** 1.4, struck([[f, 1, 0.16], [f * 1.51, 0.8, 0.13], [f * 2.24, 0.5, 0.08], [f * 2.93, 0.3, 0.05]]), gain * r.between(0.25, 0.8));
  }
};
const ring = (seconds) => {
  // Two brass gongs and a hammer that goes between them twenty-two times a second.
  const take = new Take(seconds + 0.9);
  const gongs = [struck([[1040, 1, 0.8], [2610, 0.7, 0.5], [4760, 0.4, 0.25]]), struck([[1290, 1, 0.8], [3240, 0.7, 0.5], [5890, 0.35, 0.25]])];
  for (let i = 0; i < seconds * 22; i++) take.add(i / 22, gongs[i % 2], 0.22);
  return take.data;
};
const crackle = (r, take, count, from, to, gain) => {
  for (let i = 0; i < count; i++) take.add(r.between(from, to), hiss(r, 0.012, r.between(700, 2000), 5500, pulse(r.between(0.002, 0.008), 0.0004)), gain * r() ** 2);
};
const breath = (seed, seconds, from, to, curve) => {
  const r = dice(seed);
  return effect(seconds, (take) => take.add(0, mix([shape(filter(noise(seconds, r, "pink"), "band", (t) => from + ((to - from) * t) / seconds, 2.2), (t) => curve(t / seconds)), 1], [shape(filter(noise(seconds, r, "pink"), "band", 2500, 2), (t) => curve(t / seconds)), 0.3])));
};
/** A plucked string: a burst of noise going round and round a delay as long as one wave. */
const string = (r, frequency, seconds, softness) => {
  const wave = 44100 / frequency - 0.5;
  const whole = Math.floor(wave);
  const tune = (1 - (wave - whole)) / (1 + (wave - whole));
  let line = filter(noise(whole / 44100, r), "low", softness * frequency, 0.6);
  const middle = line.reduce((sum, value) => sum + value, 0) / line.length;
  line = line.map((value) => value - middle);
  const loss = 0.001 ** (1 / (frequency * seconds));
  let [at, last, held, passed] = [0, 0, 0, 0];
  return tone(seconds, () => {
    const now = line[at];
    const soft = (now + last) * 0.5 * loss;
    last = now;
    // An all-pass keeps the pitch exact between two samples.
    passed = tune * soft + held - tune * passed;
    held = soft;
    line[at] = passed;
    at = (at + 1) % line.length;
    return now;
  });
};
const oud = (seed, frequency) => effect(1.5, (take) => {
  const r = dice(seed);
  const pluck = mix([string(r, frequency, 2.2, 7), 1], [string(r, frequency * 1.002, 2, 7), 0.8]);
  take.add(0, pluck, 1).add(0, filter(pluck, "band", 190, 1.1), 0.9).add(0, hiss(r, 0.015, 300, 2600, pulse(0.006, 0.0005)), 0.25);
  take.data = shape(take.data, (t) => Math.min(1, (1.5 - t) / 0.7));
});
const qanun = (seed, frequency) => effect(1.5, (take) => {
  const r = dice(seed);
  for (const [cents, late] of [[-4, 0], [0, 0.004], [5, 0.007]]) take.add(late, string(r, frequency * 2 ** (cents / 1200), 2, 9), 0.7);
  take.data = shape(take.data, (t) => Math.min(1, (1.5 - t) / 0.7));
});
const felt = (seed, frequency) => effect(1.6, (take) => {
  const r = dice(seed);
  take.add(0, struck([[1, 1, 2], [2.002, 0.35, 1.3], [3.006, 0.16, 0.8], [4.013, 0.05, 0.5]].map(([n, a, d]) => [frequency * n, a, d]), { attack: 0.011 }), 1).add(0, hiss(r, 0.05, 80, 500, pulse(0.02)), 0.25);
  take.data = shape(take.data, (t) => Math.min(1, (1.6 - t) / 0.7));
});
/** A reed flute blown from the side: a pure tone that slides up into place, with the breath around it. */
const ney = (seed, frequency) => effect(1.3, (take) => {
  const r = dice(seed);
  let phase = 0;
  const blown = tone(1.3, (t) => {
    const slide = 1 - 0.035 * Math.exp(-t * 16);
    const shake = 1 + 0.006 * Math.sin(TAU * 5.2 * t) * Math.min(1, t * 1.6);
    phase += (TAU * frequency * slide * shake) / 44100;
    return Math.sin(phase) + 0.34 * Math.sin(2 * phase + 0.4) + 0.12 * Math.sin(3 * phase) + 0.05 * Math.sin(4 * phase);
  });
  const swellUp = (t) => Math.min(1, t / 0.09) * Math.min(1, (1.3 - t) / 0.75) ** 1.4;
  take.add(0, shape(blown, swellUp), 0.8);
  take.add(0, shape(filter(noise(1.3, r), "band", frequency * 2.6, 1.6), (t) => swellUp(t) * (0.35 + 0.9 * Math.exp(-t * 14))), 0.55);
});
const NOTES = { D: 146.83, F: 174.61, A: 220, C: 130.81 };
const inRoom = (take, seconds, bright, seed, dry = 0.6) => {
  const longer = new Take(take.data.length / 44100 + seconds * 0.8).add(0, take.data);
  return echo(longer, { seconds, bright, seed, wet: 0.5, dry });
};

const EFFECTS = {
  ...Object.fromEntries([1, 2, 3, 4, 5].flatMap((n) => [[`step_stone_${n}`, () => step(2000 + n, false)], [`step_dust_${n}`, () => step(2100 + n, true)]])),
  keys: () => effect(0.85, (take) => { const r = dice(1); jingle(r, take, 13, 0.4); take.add(0.52, wood(r, 1.4), 0.5); for (let i = 0; i < 4; i++) take.add(0.52 + r.between(0, 0.05), struck([[r.between(2500, 4000), 1, 0.1], [r.between(5000, 7000), 0.5, 0.06]]), 0.4); }),
  tea: () => effect(1.5, (take) => { const r = dice(2); take.add(0, clink(r, 1.25), 0.7).add(0, struck([[510, 0.8, 0.3], [1330, 0.6, 0.4], [2180, 0.3, 0.3]]), 0.4); for (const at of [0.42, 0.6, 0.79]) take.add(at, clink(r, 0.85), 0.3); take.add(1.02, clink(r, 0.8), 0.45); }),
  dice: () => effect(1.15, (take) => { const r = dice(3); take.add(0, dieRoll(r), 0.8).add(0.84, wood(r), 1).add(0.85, thump(180, 110, 0.06), 0.4); }),
  clack: () => effect(0.22, (take) => { const r = dice(4); take.add(0, wood(r), 1).add(0.002, thump(190, 120, 0.05), 0.4).add(0.055, wood(r, 0.9), 0.25); }),
  chair: () => effect(0.75, (take) => { const r = dice(5); take.add(0, scrape(r, 0.52, (t) => 95 - 30 * t, [[380, 1, 4], [910, 0.8, 5], [1900, 0.4, 6]], (t) => Math.sin(Math.PI * t) ** 0.4), 1).add(0.56, wood(r, 1.6), 0.7).add(0.56, thump(150, 80, 0.12), 0.7); }),
  chair_far: () => inRoom(effect(1.9, (take) => { const r = dice(6); take.add(0, scrape(r, 1.75, (t) => 58 + 26 * t, [[300, 1, 5], [760, 0.9, 6], [1500, 0.5, 7]], (t) => Math.min(1, t * 6) * (t > 0.97 ? 0 : 1)), 1).add(1.75, thump(120, 60, 0.18), 1); }), 3.2, 2200, 61, 0.35),
  shop_bell: () => effect(1.4, (take) => { for (const [at, gain] of [[0, 1], [0.13, 0.55], [0.24, 0.3]]) take.add(at, struck([[1864.7, 1, 1.1], [4180, 0.5, 0.5], [6930, 0.25, 0.2]]), gain); }),
  counter_bell: () => effect(1.2, (take) => { for (const at of [0, 0.21]) take.add(at, struck([[2349.3, 1, 0.8], [5480, 0.5, 0.3], [330, 0.2, 0.04]]), 1); }),
  // A sheet picked up and shaken straight: each flap is a dull pop with a little air around it.
  paper: () => effect(0.7, (take) => { const r = dice(9); for (const [at, gain] of [[0, 0.5], [0.09, 0.9], [0.17, 0.7], [0.27, 1], [0.35, 0.6], [0.46, 0.4]]) take.add(at, mix([thump(r.between(260, 340), 150, 0.05), 0.5], [struck([[r.between(700, 950), 1, 0.03], [r.between(1500, 2100), 0.6, 0.02]], { attack: 0.002 }), 0.5], [hiss(r, 0.08, 500, 2200, (t) => Math.sin((Math.PI * t) / 0.08) ** 2), 0.35]), gain); }),
  page: () => effect(0.45, (take) => { const r = dice(10); take.add(0, hiss(r, 0.3, 300, 1300, (t) => Math.sin((Math.PI * t) / 0.3) ** 2), 0.5); for (const [at, gain] of [[0.05, 0.4], [0.13, 0.6], [0.27, 1]]) take.add(at, mix([thump(r.between(240, 310), 140, 0.05), 0.5], [struck([[r.between(600, 850), 1, 0.03], [r.between(1300, 1800), 0.5, 0.02]], { attack: 0.002 }), 0.4]), gain); }),
  boxes: () => effect(1.15, (take) => { const r = dice(11); for (const at of [0, 0.13, 0.21, 0.36, 0.45, 0.66, 0.93]) { take.add(at, hiss(r, 0.09, 160, 1100, pulse(0.05, 0.001)), r.between(0.6, 1)).add(at, thump(210, 130, 0.06), 0.5); for (let i = 0; i < 5; i++) take.add(at + r.between(0.01, 0.09), hiss(r, 0.01, 2600, 8000, pulse(0.004, 0.0004)), 0.4); } }),
  pills: () => effect(0.8, (take) => { const r = dice(12); for (let i = 0; i < 34; i++) take.add(r() ** 0.8 * 0.45, struck([[r.between(1700, 3400), 1, 0.018], [r.between(3800, 6000), 0.6, 0.01]]), r.between(0.2, 0.8)); }),
  stamp: () => effect(0.5, (take) => { const r = dice(13); take.add(0, thump(150, 55, 0.2), 1.4).add(0, hiss(r, 0.07, 200, 2600, pulse(0.03, 0.0006)), 1).add(0.004, wood(r, 1.5), 0.6).add(0.21, hiss(r, 0.05, 900, 5000, pulse(0.02)), 0.25); }),
  labels: () => effect(1.5, (take) => { const r = dice(14); for (let i = 0; i < 26; i++) take.add(i * 0.036, struck([[1250 + (i % 3) * 130, 1, 0.016], [3100, 0.6, 0.01]]), 0.5); take.add(0, hiss(r, 0.95, 700, 3000, (t) => (t < 0.93 ? 0.09 : 0)), 1); take.add(1.05, thump(150, 55, 0.22), 1.5).add(1.05, hiss(r, 0.07, 200, 2600, pulse(0.03, 0.0006)), 1.1); }),
  phone: () => effect(2.3, (take) => take.add(0, ring(0.42), 1).add(0.62, ring(0.62), 1)),
  phone_ting: () => effect(0.95, (take) => take.add(0, struck([[1040, 1, 0.8], [2610, 0.7, 0.5], [4760, 0.4, 0.25]]), 1)),
  receiver: () => effect(0.5, (take) => { const r = dice(17); take.add(0, wood(r, 1.2), 1).add(0.012, thump(230, 140, 0.05), 0.6).add(0.11, wood(r, 1.05), 0.7).add(0.115, struck([[1040, 0.12, 0.35]]), 1); }),
  eraser: () => effect(0.85, (take) => { const r = dice(18); for (const [at, seconds] of [[0, 0.32], [0.41, 0.38]]) take.add(at, mix([hiss(r, seconds, 200, 700, (t) => Math.sin((Math.PI * t) / seconds) ** 2), 1], [scrape(r, seconds, () => 60, [[330, 1, 2], [700, 0.5, 3]], (t) => Math.sin(Math.PI * t) ** 1.5), 0.35]), 1); }),
  drip: () => inRoom(effect(0.8, (take) => { const r = dice(19); take.add(0, drop(r), 1).add(0.27, drop(r), 0.6).add(0.33, drop(r), 0.35); }), 1.1, 4000, 191),
  pen: () => effect(0.2, (take) => { const r = dice(20); take.add(0, struck([[2900, 1, 0.012], [5200, 0.6, 0.008]]), 1).add(0.085, struck([[2300, 1, 0.014], [4400, 0.6, 0.008]]), 0.8).add(0.085, wood(r, 0.8), 0.2); }),
  tray: () => effect(1.3, (take) => { const r = dice(21); take.add(0, struck([[430, 1, 0.7], [1120, 0.9, 0.9], [1980, 0.6, 0.7], [3350, 0.4, 0.4]]), 0.8).add(0.09, clink(r, 1.2), 0.5).add(0.2, clink(r), 0.35); }),
  school_bell: () => inRoom(effect(1.9, (take) => { for (let i = 0; i < 9; i++) take.add(i * 0.17, struck([[784, 1, 1], [1577, 0.6, 0.7], [2360, 0.5, 0.5], [3720, 0.35, 0.25]]), i % 2 ? 0.7 : 1); }), 2.6, 3000, 221, 0.4),
  desk_lock: () => effect(0.75, (take) => { const r = dice(23); take.add(0, wood(r, 1.7), 1).add(0, thump(170, 70, 0.16), 1.1).add(0.36, struck([[1700, 1, 0.03], [3300, 0.7, 0.02]]), 0.6).add(0.47, struck([[1250, 1, 0.05], [2700, 0.7, 0.03]]), 0.8).add(0.47, wood(r, 1.3), 0.5); }),
  shutter: () => effect(1.35, (take) => { const r = dice(24); for (let i = 0, at = 0; i < 26; i++) { take.add(at, struck([[r.between(380, 520), 1, 0.05], [r.between(1000, 1500), 0.7, 0.04], [r.between(2200, 3000), 0.4, 0.02]]), r.between(0.4, 0.8)); at += 0.055 - i * 0.0007; } take.add(1.08, thump(140, 70, 0.2), 0.9); }),
  tremble: () => effect(0.85, (take) => { const r = dice(25); for (let i = 0; i < 19; i++) take.add(i * 0.036 + r.between(0, 0.008), clink(r, 1.1), 0.28 * Math.sin((Math.PI * (i + 1)) / 20)); }),
  clock: () => effect(1.3, (take) => { for (const [at, f] of [[0, 900], [0.5, 760], [1, 900]]) take.add(at, struck([[f, 1, 0.05], [f * 2.3, 0.6, 0.03], [f * 4.1, 0.3, 0.015]]), 1); }),
  knock: () => effect(0.2, (take) => { const r = dice(27); take.add(0, wood(r, 1.9), 0.7).add(0, thump(160, 95, 0.08), 0.9); }),
  boat: () => inRoom(effect(0.9, (take) => { const r = dice(28); take.add(0, wood(r, 2.4), 1).add(0, thump(120, 80, 0.14), 0.8).add(0.3, scrape(r, 0.45, () => 30, [[260, 1, 8], [540, 0.5, 8]], (t) => Math.sin(Math.PI * t)), 0.5); }), 0.5, 1500, 281),
  // Shopping set down on the pavement: thin plastic, then the oranges find their places.
  bags: () => effect(0.8, (take) => { const r = dice(29); for (let i = 0; i < 22; i++) take.add(0.42 * r() ** 0.9, hiss(r, r.between(0.012, 0.04), 1400, 6500, pulse(0.016, 0.002)), r.between(0.25, 0.7)); for (const at of [0.3, 0.38, 0.47]) take.add(at, thump(r.between(170, 220), 100, 0.07), r.between(0.35, 0.7)); }),
  // A warm loaf pressed by a thumb, and the palm slats under it.
  crust: () => effect(0.7, (take) => { const r = dice(30); for (let i = 0; i < 30; i++) take.add(0.34 * r(), struck([[r.between(1500, 3400), 1, 0.008], [r.between(3800, 6200), 0.5, 0.005]]), r.between(0.1, 0.5)); take.add(0.02, hiss(r, 0.3, 300, 1500, (t) => Math.sin((Math.PI * t) / 0.3) ** 2), 0.4); for (const at of [0.36, 0.45]) take.add(at, wood(r, 1.5), 0.35); }),
  // One soft note as each person begins to speak, from the key all the campaign's music shares.
  ...Object.fromEntries(Object.entries(NOTES).flatMap(([name, frequency], i) => [
    [`oud_${name}`, () => oud(40 + i, frequency)],
    [`qanun_${name}`, () => qanun(50 + i, frequency * 4)],
    [`felt_${name}`, () => felt(60 + i, name === "D" ? frequency : frequency / 2)],
    [`ney_${name}`, () => ney(70 + i, frequency * 2)],
  ])),
  /** A music box that winds down while the ground sinks away. */
  asleep: () => inRoom(effect(3.1, (take) => {
    const r = dice(70);
    for (const [at, f, sink] of [[0, 1174.7, 0.995], [0.34, 880, 0.985], [0.76, 698.5, 0.97], [1.3, 587.3, 0.94]]) {
      let phase = 0;
      take.add(at, tone(1.4, (t) => {
        phase += (TAU * f * sink ** (t * 3)) / 44100;
        return (Math.sin(phase) + 0.35 * Math.sin(phase * 2.76) * Math.exp(-9 * t)) * Math.exp(-3.4 * t) * Math.min(1, t / 0.004);
      }), 0.4);
    }
    take.add(0, glide(3, 150, 46, (t) => Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.8), 0.7);
    take.add(0, shape(filter(noise(2.6, r), "band", (t) => 1400 * Math.exp(-1.4 * t) + 120, 0.8), (t) => 0.35 * Math.sin((Math.PI * t) / 2.6) ** 2));
  }), 2.2, 2600, 701, 0.8),
  breath_in: () => breath(29, 0.75, 700, 1700, (t) => t ** 1.6 * (t > 0.92 ? (1 - t) / 0.08 : 1)),
  breath_out: () => breath(30, 1.3, 1100, 480, (t) => Math.min(1, t / 0.12) * (1 - t) ** 1.7),
};

// ── Write ────────────────────────────────────────────────────────────────────

const report = [];
const save = (folder, key, channels, kbps, treble) => {
  const dir = path.join(out, folder);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${key}.mp3`);
  writeMp3(file, channels, kbps, treble);
  report.push([key, channels[0].length / 44100, statSync(file).size]);
};
const wanted = wantedKeys([...Object.keys(AMBIENCE), ...Object.keys(EFFECTS)]);
for (const [key, build] of Object.entries(AMBIENCE)) {
  if (!wanted.includes(key)) continue;
  save("ambience", key, withEnds(level(build(), -27, 0.6), 0.25, 0.3), 56, 9000);
}
for (const [key, build] of Object.entries(EFFECTS)) {
  if (!wanted.includes(key)) continue;
  // Loudness is judged on the loudest quarter second, so a short tick and a long scrape sit level.
  const { data } = build();
  let loudest = 0;
  for (let at = 0; at + 1 < data.length; at += 2205) {
    let sum = 0;
    for (let i = at; i < Math.min(data.length, at + 11025); i++) sum += data[i] ** 2;
    loudest = Math.max(loudest, sum / 11025);
  }
  const top = data.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const gain = Math.min(10 ** (-17 / 20) / Math.sqrt(loudest), 0.85 / top);
  const end = data.length - Math.min(data.length, 441);
  save("sfx/campaign", key, [data.map((value, i) => value * gain * (i < end ? 1 : (data.length - i) / 441))], 64);
}
if (!option("--only") && !option("--out")) {
  dropOthers(path.join(out, "ambience"), Object.keys(AMBIENCE));
  dropOthers(path.join(out, "sfx", "campaign"), Object.keys(EFFECTS));
}
for (const [key, seconds, bytes] of report) console.log(`${key.padEnd(16)} ${seconds.toFixed(2).padStart(6)} s ${(bytes / 1024).toFixed(0).padStart(5)} KB`);
console.log(`${report.length} files, ${(report.reduce((sum, [, , bytes]) => sum + bytes, 0) / 1048576).toFixed(2)} MB`);
