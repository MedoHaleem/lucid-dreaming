import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Reproducible offline expansion audio transcode & verification builder.
 *
 * Encodes raw Flow Music (Lyria 4) WAVs from `assets/music-raw/expansion/<key>/`
 * into compact, seamless-looping, loudness-normalized MP3s under
 * `src/assets/music/expansion/` for the Shadows of the Subconscious expansion.
 *
 * Target budget: ~1.5-2.8 MB total (4 x 48s loops @ 80 kbps + 2 x 9s stingers @ 96 kbps).
 * Tempo reference: 80 BPM (1 bar of 4/4 = 3.0s; 16 bars = 48.0s loop).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = path.join(root, "assets", "music-raw", "expansion");
const outDir = path.join(root, "src", "assets", "music", "expansion");

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

const FORCE = process.argv.includes("--force");
const TOTAL_MAX_BYTES = 2.8 * 1024 * 1024;
const LOOP_DURATION_S = 48.0; // 16 bars at 80 BPM
const LOOP_XFADE_S = 3.0; // 1 full bar at 80 BPM
const LOOP_BITRATE = "80k";
const STINGER_DURATION_S = 9.0;
const STINGER_BITRATE = "96k";

const LOOPS = [
  { key: "exp_core", startS: 6.0, durationS: LOOP_DURATION_S, xfadeS: LOOP_XFADE_S, eq: null },
  { key: "exp_bright", startS: 6.0, durationS: LOOP_DURATION_S, xfadeS: LOOP_XFADE_S, eq: "highpass=f=120" },
  { key: "exp_dark", startS: 6.0, durationS: LOOP_DURATION_S, xfadeS: LOOP_XFADE_S, eq: "lowpass=f=4500" },
  { key: "exp_terror", startS: 6.0, durationS: LOOP_DURATION_S, xfadeS: LOOP_XFADE_S, eq: null },
];

const STINGERS = [
  { key: "exp_wake_bright", startS: null, durationS: STINGER_DURATION_S, fadeInS: 0.08, fadeOutS: 2.4 },
  // Skip the 0.8s quiet pre-swell and resolve cleanly before the second strike at 9.0s.
  { key: "exp_wake_dark", startS: 0.8, durationS: 8.0, fadeInS: 0.06, fadeOutS: 2.2 },
];

function runBin(bin, args) {
  return execFileSync(bin, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024,
  });
}

function probeAudio(file) {
  const out = runBin(FFPROBE, [
    "-v",
    "error",
    "-show_entries",
    "format=format_name,duration,size,bit_rate:stream=codec_name,sample_rate,channels",
    "-of",
    "json",
    file,
  ]);
  const parsed = JSON.parse(out);
  const audio = (parsed.streams ?? []).find((s) => s.codec_name) ?? {};
  return {
    format: String(parsed.format?.format_name ?? ""),
    codec: String(audio.codec_name ?? ""),
    durationS: Number(parsed.format?.duration ?? 0),
    sampleRate: Number(audio.sample_rate ?? 0),
    channels: Number(audio.channels ?? 0),
    bitRate: Number(parsed.format?.bit_rate ?? 0),
    bytes: Number(parsed.format?.size ?? statSync(file).size),
  };
}

function getAstats(file) {
  const r = spawnSync(
    FFMPEG,
    ["-hide_banner", "-nostats", "-i", file, "-af", "astats=metadata=0:reset=0", "-f", "null", "-"],
    { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
  );
  if (r.status !== 0) {
    throw new Error(`ffmpeg astats failed for ${path.basename(file)}: ${r.stderr}`);
  }
  const stderr = r.stderr || "";
  const overallIdx = stderr.lastIndexOf("Overall");
  const tail = overallIdx >= 0 ? stderr.slice(overallIdx) : stderr;
  const rmsMatch = tail.match(/RMS level dB:\s*([-\d.inf]+)/i);
  const peakMatch = tail.match(/Peak level dB:\s*([-\d.inf]+)/i);
  return {
    rmsDb: rmsMatch ? Number(rmsMatch[1]) : Number.NaN,
    peakDb: peakMatch ? Number(peakMatch[1]) : Number.NaN,
  };
}

function findLeadingOnsetS(inputWav, maxScanS = 8.0) {
  // Find first moment exceeding -38 dB so stingers start crisply without dead air.
  const r = spawnSync(
    FFMPEG,
    ["-hide_banner", "-nostats", "-t", String(maxScanS), "-i", inputWav, "-af", "silencedetect=noise=-38dB:d=0.15", "-f", "null", "-"],
    { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
  );
  if (r.status !== 0) return 0;
  const out = r.stderr || "";
  const startMatch = out.match(/silence_start:\s*([0-9.]+)/);
  const endMatch = out.match(/silence_end:\s*([0-9.]+)/);
  if (startMatch && Number(startMatch[1]) < 0.2 && endMatch) {
    return Math.max(0, Number(endMatch[1]) - 0.08);
  }
  return 0;
}

function findRawWav(key) {
  const dir = path.join(rawDir, key);
  if (!existsSync(dir)) throw new Error(`Missing raw directory: ${dir}`);
  const wavs = readdirSync(dir)
    .filter((name) => name.toLowerCase().endsWith(".wav"))
    .sort();
  if (wavs.length === 0) throw new Error(`No .wav file found in ${dir}`);
  return path.join(dir, wavs[0]);
}

function encodeSeamlessLoop(inputWav, outputMp3, { startS, durationS, xfadeS, eq }) {
  const infoIn = probeAudio(inputWav);
  const needed = durationS + xfadeS;
  const maxStart = Math.max(0, infoIn.durationS - needed - 1.0);
  const safeStart = Math.min(startS, maxStart);
  if (infoIn.durationS < durationS + 1.0) {
    throw new Error(`Input ${path.basename(inputWav)} too short (${infoIn.durationS.toFixed(1)}s) for ${durationS}s loop`);
  }
  const actualXfade = Math.min(xfadeS, Math.max(1.0, (infoIn.durationS - safeStart - durationS) * 0.9));
  const bodyStart = Number((safeStart + actualXfade).toFixed(3));
  const headStart = Number(safeStart.toFixed(3));
  const fadeOutStart = Number((durationS - actualXfade).toFixed(3));
  const delayMs = Math.round(fadeOutStart * 1000);

  const chain = [
    "aformat=sample_rates=44100:channel_layouts=stereo",
    ...(eq ? [eq] : []),
  ].join(",");

  // Tail-to-head seamless equal-power wrap:
  // body = [headStart + xfade .. headStart + xfade + durationS]
  // head = [headStart .. headStart + xfade]
  // Last `xfade` seconds of body fade out while `head` fades in at `durationS - xfade`.
  // Thus t=durationS seamlessly arrives at sample(headStart + xfade) == t=0!
  const filter =
    `[0:a]${chain},asetpts=PTS-STARTPTS,afade=t=out:st=${fadeOutStart}:d=${actualXfade}:curve=qsin[body];` +
    `[1:a]${chain},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${actualXfade}:curve=qsin,adelay=${delayMs}|${delayMs}[head];` +
    `[body][head]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-18:TP=-1.5:LRA=11,alimiter=limit=0.92[out]`;

  const tmpOut = outputMp3.replace(/\.mp3$/, ".tmp.mp3");
  runBin(FFMPEG, [
    "-y",
    "-ss",
    String(bodyStart),
    "-t",
    String(durationS),
    "-i",
    inputWav,
    "-ss",
    String(headStart),
    "-t",
    String(actualXfade),
    "-i",
    inputWav,
    "-filter_complex",
    filter,
    "-map",
    "[out]",
    "-c:a",
    "libmp3lame",
    "-b:a",
    LOOP_BITRATE,
    "-ar",
    "44100",
    "-ac",
    "2",
    "-write_xing",
    "1",
    "-id3v2_version",
    "3",
    "-map_metadata",
    "-1",
    tmpOut,
  ]);
  if (existsSync(outputMp3)) rmSync(outputMp3);
  renameSync(tmpOut, outputMp3);
  return { sourceStartS: safeStart, actualXfadeS: Number(actualXfade.toFixed(2)) };
}

function encodeStinger(inputWav, outputMp3, { startS, durationS, fadeInS, fadeOutS }) {
  const infoIn = probeAudio(inputWav);
  const onset = startS ?? findLeadingOnsetS(inputWav, Math.min(8.0, infoIn.durationS * 0.25));
  const safeStart = Math.min(onset, Math.max(0, infoIn.durationS - durationS));
  const safeDur = Math.min(durationS, Math.max(4.0, infoIn.durationS - safeStart));
  const fadeOutStart = Number((safeDur - fadeOutS).toFixed(3));
  const filter =
    `aformat=sample_rates=44100:channel_layouts=stereo,` +
    `afade=t=in:st=0:d=${fadeInS}:curve=tri,` +
    `afade=t=out:st=${fadeOutStart}:d=${fadeOutS}:curve=qsin,` +
    `loudnorm=I=-18:TP=-1.5:LRA=11,alimiter=limit=0.92`;

  const tmpOut = outputMp3.replace(/\.mp3$/, ".tmp.mp3");
  runBin(FFMPEG, [
    "-y",
    "-ss",
    String(safeStart.toFixed(3)),
    "-t",
    String(safeDur.toFixed(3)),
    "-i",
    inputWav,
    "-af",
    filter,
    "-c:a",
    "libmp3lame",
    "-b:a",
    STINGER_BITRATE,
    "-ar",
    "44100",
    "-ac",
    "2",
    "-write_xing",
    "1",
    "-id3v2_version",
    "3",
    "-map_metadata",
    "-1",
    tmpOut,
  ]);
  if (existsSync(outputMp3)) rmSync(outputMp3);
  renameSync(tmpOut, outputMp3);
  return { sourceStartS: Number(safeStart.toFixed(2)) };
}

function main() {
  mkdirSync(outDir, { recursive: true });

  const report = [];
  let totalBytes = 0;

  for (const spec of LOOPS) {
    const rawWav = findRawWav(spec.key);
    const outFile = path.join(outDir, `${spec.key}.mp3`);
    if (FORCE || !existsSync(outFile)) {
      encodeSeamlessLoop(rawWav, outFile, spec);
    }
    const info = probeAudio(outFile);
    const stats = getAstats(outFile);
    if (!Number.isFinite(stats.rmsDb) || stats.rmsDb < -45) {
      throw new Error(`Encoded loop ${spec.key}.mp3 looks silent (RMS ${stats.rmsDb} dB)`);
    }
    totalBytes += info.bytes;
    report.push({
      file: `${spec.key}.mp3`,
      kind: "loop",
      raw: path.basename(rawWav),
      durationS: Number(info.durationS.toFixed(3)),
      sampleRate: info.sampleRate,
      channels: info.channels,
      kbps: Math.round(info.bitRate / 1000),
      bytes: info.bytes,
      rmsDb: Number(stats.rmsDb.toFixed(1)),
      peakDb: Number(stats.peakDb.toFixed(1)),
    });
  }

  for (const spec of STINGERS) {
    const rawWav = findRawWav(spec.key);
    const outFile = path.join(outDir, `${spec.key}.mp3`);
    if (FORCE || !existsSync(outFile)) {
      encodeStinger(rawWav, outFile, spec);
    }
    const info = probeAudio(outFile);
    const stats = getAstats(outFile);
    if (!Number.isFinite(stats.rmsDb) || stats.rmsDb < -45) {
      throw new Error(`Encoded stinger ${spec.key}.mp3 looks silent (RMS ${stats.rmsDb} dB)`);
    }
    totalBytes += info.bytes;
    report.push({
      file: `${spec.key}.mp3`,
      kind: "stinger",
      raw: path.basename(rawWav),
      durationS: Number(info.durationS.toFixed(3)),
      sampleRate: info.sampleRate,
      channels: info.channels,
      kbps: Math.round(info.bitRate / 1000),
      bytes: info.bytes,
      rmsDb: Number(stats.rmsDb.toFixed(1)),
      peakDb: Number(stats.peakDb.toFixed(1)),
    });
  }

  if (totalBytes > TOTAL_MAX_BYTES) {
    throw new Error(
      `Total expansion audio ${(totalBytes / 1024 / 1024).toFixed(2)} MB exceeds budget ${(TOTAL_MAX_BYTES / 1024 / 1024).toFixed(2)} MB`,
    );
  }

  console.table(report);
  console.log(
    `Total expansion audio: ${totalBytes} bytes (${(totalBytes / 1024 / 1024).toFixed(2)} MB) / budget ${(TOTAL_MAX_BYTES / 1024 / 1024).toFixed(2)} MB`,
  );
}

main();
