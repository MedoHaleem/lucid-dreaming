import { spawnSync } from "node:child_process";
import { readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

/** Small sound toolbox for the campaign's build scripts: noise, filters, struck things, echo, MP3. */

export const RATE = 44100;
export const samples = (seconds) => Math.round(seconds * RATE);
const TAU = Math.PI * 2;

/** The same seed always gives the same sound, so a rebuild changes nothing. */
export function dice(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Object.assign(next, { between: (lo, hi) => lo + (hi - lo) * next(), pick: (list) => list[Math.floor(next() * list.length)] });
}

/** A sound under construction. In a loop everything that runs past the end comes back in at the start. */
export class Take {
  constructor(seconds, { loop = false } = {}) {
    this.data = new Float32Array(samples(seconds));
    this.loop = loop;
  }

  add(at, part, gain = 1) {
    const { data, loop } = this;
    const from = samples(at);
    for (let i = 0; i < part.length; i++) {
      const j = from + i;
      if (loop) data[((j % data.length) + data.length) % data.length] += part[i] * gain;
      else if (j >= 0 && j < data.length) data[j] += part[i] * gain;
    }
    return this;
  }
}

export const tone = (seconds, draw) => {
  const out = new Float32Array(samples(seconds));
  for (let i = 0; i < out.length; i++) out[i] = draw(i / RATE, i);
  return out;
};

export const mix = (...parts) => {
  const out = new Float32Array(Math.max(...parts.map(([part]) => part.length)));
  for (const [part, gain = 1] of parts) for (let i = 0; i < part.length; i++) out[i] += part[i] * gain;
  return out;
};

/** Multiplies a sound by a curve over its own time in seconds. */
export const shape = (part, curve) => part.map((value, i) => value * curve(i / RATE));

/** White is static on a radio. Pink is wind, water, cloth and paper. Brown is far away. */
export const noise = (seconds, random, colour = "white") => {
  let low = 0;
  const slow = [0, 0, 0];
  return tone(seconds, () => {
    const white = random() * 2 - 1;
    if (colour === "white") return white;
    if (colour === "pink") {
      slow[0] = 0.99765 * slow[0] + white * 0.099046;
      slow[1] = 0.963 * slow[1] + white * 0.2965164;
      slow[2] = 0.57 * slow[2] + white * 1.0526913;
      return (slow[0] + slow[1] + slow[2] + white * 0.1848) * 0.4;
    }
    low = low * 0.985 + white * 0.17;
    return low * 0.6;
  });
};

/**
 * Two-pole filter whose frequency may move over time. In a loop it runs once
 * round first, so its end already belongs to its beginning.
 */
export function filter(part, type, frequency, q = 0.7, { loop = false } = {}) {
  const out = new Float32Array(part.length);
  const at = typeof frequency === "function" ? frequency : () => frequency;
  const steady = typeof frequency !== "function";
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  let c = null;
  for (let pass = loop ? 0 : 1; pass < 2; pass++) {
    for (let i = 0; i < part.length; i++) {
      if (!c || (!steady && i % 32 === 0)) {
        const w = (TAU * Math.min(RATE * 0.45, Math.max(10, at(i / RATE)))) / RATE;
        const alpha = Math.sin(w) / (2 * q);
        const cos = Math.cos(w);
        const a0 = 1 + alpha;
        const [b0, b1, b2] = type === "low" ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2] : type === "high" ? [(1 + cos) / 2, -1 - cos, (1 + cos) / 2] : [alpha, 0, -alpha];
        c = [b0 / a0, b1 / a0, b2 / a0, (-2 * cos) / a0, (1 - alpha) / a0];
      }
      const x = part[i];
      const y = c[0] * x + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
      [x2, x1, y2, y1] = [x1, x, y1, y];
      out[i] = y;
    }
  }
  return out;
}

/** Something struck: every partial is [frequency, strength, seconds until it has faded]. */
export const struck = (partials, { attack = 0.0008 } = {}) => {
  const longest = Math.max(...partials.map(([, , fade]) => fade));
  return tone(longest * 1.15, (t) => {
    let sum = 0;
    for (const [frequency, strength, fade] of partials) sum += strength * Math.sin(TAU * frequency * t) * Math.exp((-6.9 * t) / fade);
    return sum * Math.min(1, t / attack);
  });
};

/** A gliding whistle: a water drop, a bubble or a bird, by its numbers. */
export const glide = (seconds, from, to, curve = (t) => Math.sin(Math.PI * t) ** 0.6) => {
  let phase = 0;
  return tone(seconds, (t) => {
    const at = t / seconds;
    phase += (TAU * (from * (to / from) ** at)) / RATE;
    return Math.sin(phase) * curve(at);
  });
};

/** Echo of a room: `seconds` until it has died away, `bright` is how much of the treble it keeps. */
export function echo(take, { seconds, bright = 3000, seed = 1, wet = 1, dry = 0 }) {
  const random = dice(seed);
  const room = shape(filter(noise(seconds, random), "low", (t) => bright * Math.exp((-1.6 * t) / seconds) + 200), (t) => Math.exp((-6.9 * t) / seconds) * Math.min(1, t / 0.012));
  let power = 0;
  for (const value of room) power += value * value;
  const size = 2 ** Math.ceil(Math.log2(take.data.length + room.length));
  const [ar, ai, br, bi] = [take.data, null, room, null].map((from) => {
    const out = new Float64Array(size);
    if (from) out.set(from);
    return out;
  });
  fft(ar, ai);
  fft(br, bi);
  for (let i = 0; i < size; i++) [ar[i], ai[i]] = [ar[i] * br[i] - ai[i] * bi[i], -(ar[i] * bi[i] + ai[i] * br[i])];
  fft(ar, ai);
  const out = new Take(take.data.length / RATE, { loop: take.loop });
  out.add(0, take.data, dry);
  out.add(0, ar, wet / size / Math.sqrt(power));
  return out;
}

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const step = -TAU / size;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    for (let k = 0; k < half; k++) {
      cos[k] = Math.cos(step * k);
      sin[k] = Math.sin(step * k);
    }
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const a = start + k;
        const b = a + half;
        const tr = re[b] * cos[k] - im[b] * sin[k];
        const ti = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

/** Average level in dB as an ear or a small speaker would judge it: deep rumble hardly counts. */
export const loudness = (channels) => {
  let sum = 0;
  for (const channel of channels) for (const value of filter(channel, "high", 220, 0.6)) sum += value * value;
  return 10 * Math.log10(sum / channels.length / channels[0].length + 1e-12);
};

export const peak = (channels) => channels.reduce((top, channel) => channel.reduce((most, value) => Math.max(most, Math.abs(value)), top), 0);

/** Scales to an average level in dB without letting any peak pass `ceiling`. */
export function level(channels, wanted, ceiling = 0.9) {
  const gain = Math.min(10 ** ((wanted - loudness(channels)) / 20), ceiling / peak(channels));
  return channels.map((channel) => channel.map((value) => value * gain));
}

/** Repeats a closed loop a little past both ends, because MP3 adds silence there. */
export const withEnds = (channels, lead, tail) =>
  channels.map((loop) => {
    const [a, b] = [samples(lead), samples(tail)];
    const out = new Float32Array(a + loop.length + b);
    for (let i = 0; i < out.length; i++) out[i] = loop[(((i - a) % loop.length) + loop.length) % loop.length];
    return out;
  });

export function readAudio(file, channels = 2) {
  const { status, stdout, stderr } = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-ac", String(channels), "-ar", String(RATE), "-f", "f32le", "-"], { maxBuffer: 2 ** 30 });
  if (status !== 0) throw new Error(`${file}: ${stderr}`);
  const all = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length));
  return Array.from({ length: channels }, (_, c) => Float32Array.from({ length: all.length / channels }, (_, i) => all[i * channels + c]));
}

/** The value after `name` in the command line, or null without it. */
export function option(name) {
  const at = process.argv.indexOf(name);
  if (at < 0) return null;
  const value = process.argv[at + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} needs a value`);
  return value;
}

/** The keys that `--only` asks for, or all of them. */
export function wantedKeys(all) {
  const only = option("--only")?.split(",");
  const unknown = only?.filter((key) => !all.includes(key)) ?? [];
  if (unknown.length > 0) throw new Error(`--only does not know ${unknown.join(", ")}. It knows ${all.join(", ")}.`);
  return only ?? all;
}

/** Deletes the MP3s that nothing builds any more. To be called once the new ones are there. */
export function dropOthers(dir, keys) {
  for (const name of readdirSync(dir)) {
    if (name.endsWith(".mp3") && !keys.includes(name.slice(0, -4))) rmSync(path.join(dir, name));
  }
}

/** `treble` drops everything above it, which leaves the encoder more room for the rest. */
export function writeMp3(file, channels, kbps, treble = 0) {
  const frames = channels[0].length;
  const all = new Float32Array(frames * channels.length);
  channels.forEach((channel, c) => channel.forEach((value, i) => (all[i * channels.length + c] = value)));
  const { status, stderr } = spawnSync(
    "ffmpeg",
    ["-v", "error", "-y", "-f", "f32le", "-ar", String(RATE), "-ac", String(channels.length), "-i", "-", "-map_metadata", "-1", "-c:a", "libmp3lame", ...(treble ? ["-cutoff", String(treble)] : []), "-b:a", `${kbps}k`, "-f", "mp3", `${file}.part`],
    { input: Buffer.from(all.buffer), maxBuffer: 2 ** 26 },
  );
  if (status !== 0) {
    rmSync(`${file}.part`, { force: true });
    throw new Error(`${file}: ${stderr}`);
  }
  // The old file stays until the new one is whole.
  renameSync(`${file}.part`, file);
}
