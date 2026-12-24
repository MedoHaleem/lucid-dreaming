import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RATE, dropOthers, fft, option, peak, readAudio, samples, wantedKeys, withEnds, writeMp3 } from "./lib/sound.mjs";

/**
 * Turns the raw takes in assets/music-raw/campaign into the campaign's music:
 * loops are cut where the piece best repeats itself, waking pieces are trimmed.
 * Writes src/assets/music/campaign/*.mp3 and the loop lengths next to them.
 *
 *   node scripts/build-campaign-music.mjs [--only town,mariam_core] [--out folder]
 *
 * With several takes of one track, `"take": "<part of the file name>"` in
 * tracks.json says which one the game gets.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = path.join(root, "assets", "music-raw", "campaign");
const out = option("--out") ? path.resolve(option("--out")) : path.join(root, "src", "assets", "music", "campaign");

/** `loop` is the wanted length in seconds and `within` the part of the take to look in; `cut` is a piece that plays once. */
const PLAN = {
  town: { loop: [62, 76], within: [8, 165], lufs: -22 },
  talk_mariam: { loop: [33, 43], within: [6, 125], lufs: -23 },
  talk_kamal: { loop: [44, 54], within: [2, 216], lufs: -23 },
  ending: { loop: [58, 72], within: [2, 170], lufs: -20 },
  ...Object.fromEntries(
    ["mariam", "kamal"].flatMap((who) => ["core", "bright", "dark", "fear"].map((mood) => [`${who}_${mood}`, { loop: [40, 50], within: [6, who === "mariam" ? (mood === "fear" ? 92 : 122) : 214], lufs: -21 }])),
  ),
  peace: { cut: [0, 19], fade: 3, lufs: -21 },
  wake_bright: { cut: [0.35, 11.5], fade: 2.5, lufs: -18 },
  wake_dark: { cut: [0, 11.5], fade: 2.5, lufs: -18 },
  wake_tie: { cut: [17.04, 28], fade: 2.5, lufs: -18 },
};
const LEAD = 0.25;
const KBPS = 80;

const FRAME = 4096;
const HOP = 1024;
const BANDS = 48;

/** What the music sounds like every 23 ms: 48 bands of tone colour, and what just changed in them. */
function features(mono) {
  const window = Float64Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
  const edges = Array.from({ length: BANDS + 1 }, (_, i) => Math.round(((60 * (9000 / 60) ** (i / BANDS)) * FRAME) / RATE));
  const count = Math.floor((mono.length - FRAME) / HOP);
  const bands = new Float32Array(count * BANDS);
  for (let f = 0; f < count; f++) {
    const re = new Float64Array(FRAME);
    const im = new Float64Array(FRAME);
    for (let i = 0; i < FRAME; i++) re[i] = mono[f * HOP + i] * window[i];
    fft(re, im);
    for (let b = 0; b < BANDS; b++) {
      let sum = 0;
      const to = Math.max(edges[b] + 1, edges[b + 1]);
      for (let k = edges[b]; k < to; k++) sum += re[k] ** 2 + im[k] ** 2;
      bands[f * BANDS + b] = Math.log(sum / (to - edges[b]) + 1e-4);
    }
  }
  const mean = new Float64Array(BANDS);
  for (let i = 0; i < bands.length; i++) mean[i % BANDS] += bands[i] / count;
  const size = BANDS * 2;
  const all = new Float32Array(count * size);
  for (let f = 1; f < count; f++) {
    let power = 1e-6;
    for (let b = 0; b < BANDS; b++) {
      const now = bands[f * BANDS + b];
      all[f * size + b] = now - mean[b];
      all[f * size + BANDS + b] = 1.5 * Math.max(0, now - bands[(f - 1) * BANDS + b]);
    }
    for (let i = 0; i < size; i++) power += all[f * size + i] ** 2;
    for (let i = 0; i < size; i++) all[f * size + i] /= Math.sqrt(power);
  }
  return { all, size, count };
}

/** The start and length at which five seconds around the join are most alike. */
function findLoop(mono, [shortest, longest], [from, to]) {
  const { all, size, count } = features(mono);
  const frame = (seconds) => Math.round((seconds * RATE) / HOP);
  const half = frame(2.5);
  let best = { score: -1, start: 0, length: 0 };
  for (let lag = frame(shortest); lag <= frame(longest); lag++) {
    const last = Math.min(count, frame(to)) - lag;
    const alike = new Float64Array(Math.max(1, last + 1));
    for (let f = 0; f < last; f++) {
      let sum = 0;
      for (let i = 0; i < size; i++) sum += all[f * size + i] * all[(f + lag) * size + i];
      alike[f + 1] = alike[f] + sum;
    }
    for (let f = Math.max(half, frame(from)); f + half < last; f++) {
      const score = (alike[f + half] - alike[f - half]) / (2 * half);
      if (score > best.score) best = { score, start: f, length: lag };
    }
  }
  // Then to the sample: slide the two ends against each other until the waves agree.
  const start = best.start * HOP;
  const rough = best.length * HOP;
  const span = samples(0.6);
  let [length, agree] = [rough, -1];
  for (let shift = -1100; shift <= 1100; shift += 1) {
    let [both, a, b] = [0, 1e-9, 1e-9];
    for (let i = -span; i < span; i += 7) {
      const x = mono[start + i] ?? 0;
      const y = mono[start + rough + shift + i] ?? 0;
      both += x * y;
      a += x * x;
      b += y * y;
    }
    const match = both / Math.sqrt(a * b);
    if (match > agree) [length, agree] = [rough + shift, match];
  }
  return { start, length, score: best.score, agree };
}

function closeLoop(channels, { start, length, agree }) {
  const fade = Math.min(start, samples(agree > 0.5 ? 0.12 : 0.6));
  return channels.map((channel) => {
    const loop = channel.slice(start, start + length);
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      // Alike waves need a straight blend to stay level, different ones an equal-power one.
      const [down, up] = agree > 0.5 ? [1 - k, k] : [Math.cos((k * Math.PI) / 2), Math.sin((k * Math.PI) / 2)];
      loop[length - fade + i] = loop[length - fade + i] * down + channel[start - fade + i] * up;
    }
    return loop;
  });
}

function measure(channels) {
  const frames = channels[0].length;
  const all = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i++) [all[i * 2], all[i * 2 + 1]] = [channels[0][i], channels[1][i]];
  const { stderr } = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-f", "f32le", "-ar", String(RATE), "-ac", "2", "-i", "-", "-af", "ebur128", "-f", "null", "-"], { input: Buffer.from(all.buffer), maxBuffer: 2 ** 28 });
  return Number(/I:\s+(-?[\d.]+) LUFS\s+Threshold[\s\S]*$/.exec(String(stderr))?.[1]);
}

/** The recording that a track is made from. */
function takeOf(key) {
  const dir = path.join(rawDir, key);
  const { take } = items.find((item) => item.key === key) ?? {};
  const names = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".wav")) : [];
  const fit = take ? names.filter((name) => name.includes(take)) : names;
  if (fit.length === 1) return path.join(dir, fit[0]);
  throw new Error(
    names.length === 0
      ? `${key}: no WAV in ${dir}. scripts/generate-campaign-audio.mjs makes one, or says where to fetch it.`
      : `${key}: ${fit.length} of ${names.length} takes fit "take": "${take ?? ""}" in tracks.json; it has to be one of ${names.join(", ")}`,
  );
}

function build(key, plan, source) {
  const raw = readAudio(source);
  let [channels, seconds, note] = [raw, null, ""];
  if (plan.loop) {
    const mono = raw[0].map((value, i) => (value + raw[1][i]) / 2);
    const found = findLoop(mono, plan.loop, plan.within);
    channels = closeLoop(raw, found);
    seconds = found.length / RATE;
    note = `from ${(found.start / RATE).toFixed(2)} s, alike ${found.score.toFixed(2)}, waves ${found.agree.toFixed(2)}`;
  } else {
    const [from, to] = plan.cut;
    channels = raw.map((channel) => {
      const part = channel.slice(samples(from), samples(to));
      const [rise, fall] = [samples(0.01), samples(plan.fade)];
      return part.map((value, i) => value * Math.min(1, i / rise, ((part.length - i) / fall) ** 1.5));
    });
  }
  const gain = Math.min(10 ** ((plan.lufs - measure(channels)) / 20), 0.89 / peak(channels));
  channels = channels.map((channel) => channel.map((value) => value * gain));
  mkdirSync(out, { recursive: true });
  const file = path.join(out, `${key}.mp3`);
  writeMp3(file, seconds ? withEnds(channels, LEAD, 0.3) : channels, KBPS);
  console.log(`${key.padEnd(14)} ${(channels[0].length / RATE).toFixed(2).padStart(6)} s ${(statSync(file).size / 1024).toFixed(0).padStart(5)} KB  ${path.basename(source)}  ${note}`);
  return seconds;
}

const { items } = JSON.parse(readFileSync(path.join(rawDir, "tracks.json"), "utf8"));
const wanted = wantedKeys(Object.keys(PLAN));
// Every recording is looked up before anything is written.
const sources = new Map(wanted.map((key) => [key, takeOf(key)]));
const lengthsFile = path.join(out, "loops.json");
const lengths = existsSync(lengthsFile) ? JSON.parse(readFileSync(lengthsFile, "utf8")) : {};
const saveLengths = () => {
  const known = Object.keys(PLAN).filter((key) => lengths[key]);
  writeFileSync(lengthsFile, `${JSON.stringify(Object.fromEntries(known.map((key) => [key, lengths[key]])), null, 2)}\n`);
};
for (const [key, source] of sources) {
  const seconds = build(key, PLAN[key], source);
  if (seconds) lengths[key] = Number(seconds.toFixed(5));
  else delete lengths[key];
  // A length has to belong to the MP3 beside it, also when a later track fails.
  saveLengths();
}
if (!option("--only") && !option("--out")) dropOthers(out, Object.keys(PLAN));
