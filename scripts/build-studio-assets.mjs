import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Reproducible offline studio asset transcode & manifest builder.
 *
 * Converts raw Google Flow video/layer exports and Lyria 4 / Lyria 3.5 WAVs
 * into web-budgeted assets under `src/assets/studio/` and emits
 * `src/assets/studio/manifest.json`.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawFlow = path.join(root, "assets", "flow-raw");
const rawMusic = path.join(root, "assets", "music-raw");
const publicAssets = path.join(root, "src", "assets", "studio");

const FORCE = process.argv.includes("--force");

const LOOP_MAX_BYTES = 350 * 1024;
const MORPH_MAX_BYTES = 280 * 1024;
const PARALLAX_MAX_BYTES = 140 * 1024;

const LIVING_CARD_STEMS = [
  "fear_worst",
  "ally_angel",
  "ally_imag",
  "bmem_9",
  "bmem_0",
  "dmem_1",
  "dmem_0",
];

const PARALLAX_LOCATIONS = ["home", "heaven", "grave", "prison", "hell"];
const PARALLAX_DEPTHS = [0.35, 0.7, 1.15];

function runBin(bin, args) {
  return execFileSync(bin, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function probe(file) {
  const out = runBin("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration:stream=codec_type,width,height",
    "-of",
    "json",
    file,
  ]);
  const parsed = JSON.parse(out);
  const video = (parsed.streams ?? []).find((s) => s.codec_type === "video");
  return {
    duration: Number(parsed.format?.duration ?? 0),
    width: Number(video?.width ?? 0),
    height: Number(video?.height ?? 0),
  };
}

function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
}

function encodeSeamlessLoop(inputMp4, outputWebm) {
  if (!FORCE && existsSync(outputWebm)) {
    const existingBytes = statSync(outputWebm).size;
    if (existingBytes > 0 && existingBytes <= LOOP_MAX_BYTES) {
      const info = probe(outputWebm);
      return { bytes: existingBytes, durationS: Number(info.duration.toFixed(2)), width: info.width, height: info.height };
    }
  }
  const tmpOut = outputWebm.replace(/\.webm$/, ".tmp.webm");
  // Build a 4.0 s seamless loop from [0..5.0s] using a 1.0 s tail-to-head xfade wrap:
  // tail [4.0..5.0s] crossfades into head [0.0..1.0s], followed by body [1.0..4.0s]
  // wait: simpler seamless crossfade wrap -> [0..4.0] xfades into [4.0..5.0] or
  // concat([4.0..5.0] -> [0.0..4.0])? Even cleaner:
  // main = [0..4.0], wrap = [4.0..5.0] xfaded over [0..1.0] at start? No:
  // If we take A = [0.0..4.0] (4.0s) and B = [4.0..5.0] (1.0s) and xfade A->B at offset 3.0?
  // Wait: at t=0 of the loop, the frame is frame(0.0). At t=4.0, if B=[4.0..5.0] fades into [0.0..1.0]:
  // Specifically: start with [4.0..5.0] crossfaded into [0.0..1.0], followed by [1.0..4.0]:
  // Wait — then t=0 of output is frame(4.0)*1 + frame(0.0)*0? No, if output starts at t=0 with
  // frame(0.5) and ends at t=4.0 with frame(4.5) blended back to frame(0.5):
  // Let head = [0.5..4.5] (4.0s). Wait: let clip = [0.0..5.0].
  // Split into body [1.0..5.0] (4.0s) and head [0.0..1.0] (1.0s).
  // xfade body (4.0s) -> head (1.0s) with duration=1.0, offset=3.0 => total duration 4.0s!
  // Check endpoints: t=0 is frame(1.0); t=3.0..4.0 crossfades frame(4.0..5.0) into frame(0.0..1.0),
  // so t=4.0 equals frame(1.0) — IDENTICAL to t=0!
  const filter =
    "[0:v]scale=330:480:force_original_aspect_ratio=increase,crop=330:480,setsar=1,split=2[vbody][vhead];" +
    "[vbody]trim=start=1.0:end=5.0,setpts=PTS-STARTPTS,fps=24,settb=1/24[b];" +
    "[vhead]trim=start=0.0:end=1.0,setpts=PTS-STARTPTS,fps=24,settb=1/24[h];" +
    "[b][h]xfade=transition=fade:duration=1.0:offset=3.0,format=yuv420p[v]";

  const encodeWithCrf = (crf) => {
    runBin("ffmpeg", [
      "-y",
      "-i",
      inputMp4,
      "-filter_complex",
      filter,
      "-map",
      "[v]",
      "-an",
      "-c:v",
      "libvpx-vp9",
      "-b:v",
      "0",
      "-crf",
      String(crf),
      "-colorspace",
      "bt709",
      "-color_trc",
      "bt709",
      "-color_primaries",
      "bt709",
      "-color_range",
      "tv",
      "-row-mt",
      "1",
      "-deadline",
      "good",
      tmpOut,
    ]);
    return statSync(tmpOut).size;
  };

  let size = encodeWithCrf(36);
  if (size > LOOP_MAX_BYTES) {
    size = encodeWithCrf(42);
  }
  if (size > LOOP_MAX_BYTES) {
    size = encodeWithCrf(46);
  }
  if (size > LOOP_MAX_BYTES) {
    if (existsSync(tmpOut)) rmSync(tmpOut);
    throw new Error(
      `Loop ${path.basename(outputWebm)} exceeded budget: ${size} bytes > ${LOOP_MAX_BYTES} bytes`,
    );
  }
  if (existsSync(outputWebm)) rmSync(outputWebm);
  renameSync(tmpOut, outputWebm);
  const info = probe(outputWebm);
  return { bytes: size, durationS: Number(info.duration.toFixed(2)), width: info.width, height: info.height };
}

function encodeMorphSlice(inputMp4, outputWebm, { startS, endS, speed = 1, posterWebp }) {
  if (!FORCE && existsSync(outputWebm) && existsSync(posterWebp)) {
    const existingBytes = statSync(outputWebm).size;
    if (existingBytes > 0 && existingBytes <= MORPH_MAX_BYTES) {
      const info = probe(outputWebm);
      return {
        bytes: existingBytes,
        durationS: Number(info.duration.toFixed(2)),
        posterBytes: statSync(posterWebp).size,
      };
    }
  }
  const tmpOut = outputWebm.replace(/\.webm$/, ".tmp.webm");
  const ptsFactor = (1 / speed).toFixed(4);
  const filter =
    `[0:v]trim=start=${startS}:end=${endS},setpts=${ptsFactor}*(PTS-STARTPTS),` +
    `scale=330:480:force_original_aspect_ratio=increase,crop=330:480,fps=24,setsar=1,format=yuv420p[v]`;

  const encodeWithCrf = (crf) => {
    runBin("ffmpeg", [
      "-y",
      "-i",
      inputMp4,
      "-filter_complex",
      filter,
      "-map",
      "[v]",
      "-an",
      "-c:v",
      "libvpx-vp9",
      "-b:v",
      "0",
      "-crf",
      String(crf),
      "-colorspace",
      "bt709",
      "-color_trc",
      "bt709",
      "-color_primaries",
      "bt709",
      "-color_range",
      "tv",
      "-row-mt",
      "1",
      "-deadline",
      "good",
      tmpOut,
    ]);
    return statSync(tmpOut).size;
  };

  let size = encodeWithCrf(36);
  if (size > MORPH_MAX_BYTES) size = encodeWithCrf(42);
  if (size > MORPH_MAX_BYTES) size = encodeWithCrf(48);
  if (size > MORPH_MAX_BYTES) size = encodeWithCrf(52);
  if (size > MORPH_MAX_BYTES) {
    if (existsSync(tmpOut)) rmSync(tmpOut);
    throw new Error(
      `Morph ${path.basename(outputWebm)} exceeded budget: ${size} bytes > ${MORPH_MAX_BYTES} bytes`,
    );
  }
  if (existsSync(outputWebm)) rmSync(outputWebm);
  renameSync(tmpOut, outputWebm);

  // Extract exact end-frame poster WebP at endS - 0.04s
  const posterAt = Math.max(0, endS - 0.04).toFixed(2);
  runBin("ffmpeg", [
    "-y",
    "-ss",
    posterAt,
    "-i",
    inputMp4,
    "-frames:v",
    "1",
    "-vf",
    "scale=330:480:force_original_aspect_ratio=increase,crop=330:480,setsar=1",
    "-c:v",
    "libwebp",
    "-quality",
    "82",
    posterWebp,
  ]);

  const info = probe(outputWebm);
  return {
    bytes: size,
    durationS: Number(info.duration.toFixed(2)),
    posterBytes: statSync(posterWebp).size,
  };
}

function encodeParallaxPlane(inputImg, outputWebp) {
  const encodeWith = (width, q) => {
    runBin("ffmpeg", [
      "-y",
      "-i",
      inputImg,
      "-vf",
      `scale=${width}:-1:flags=lanczos`,
      "-c:v",
      "libwebp",
      "-quality",
      String(q),
      "-compression_level",
      "6",
      outputWebp,
    ]);
    return statSync(outputWebp).size;
  };
  let size = encodeWith(1440, 82);
  if (size > PARALLAX_MAX_BYTES) size = encodeWith(1440, 74);
  if (size > PARALLAX_MAX_BYTES) size = encodeWith(1440, 62);
  if (size > PARALLAX_MAX_BYTES) size = encodeWith(1440, 50);
  if (size > PARALLAX_MAX_BYTES) size = encodeWith(1440, 42);
  if (size > PARALLAX_MAX_BYTES) size = encodeWith(1280, 65);
  if (size > PARALLAX_MAX_BYTES) size = encodeWith(1280, 50);
  if (size > PARALLAX_MAX_BYTES) size = encodeWith(1280, 35);
  if (size > PARALLAX_MAX_BYTES) {
    throw new Error(
      `Parallax plane ${path.basename(outputWebp)} exceeded budget: ${size} bytes > ${PARALLAX_MAX_BYTES} bytes`,
    );
  }
  return size;
}

function encodeSyncedStem(inputAudio, outputOgg, targetDurationS, eqFilter) {
  const tmpOut = outputOgg.replace(/\.ogg$/, ".tmp.ogg");
  const fadeDur = 1.2;
  const fadeOutStart = Number((targetDurationS - fadeDur).toFixed(3));
  const delayMs = Math.round(fadeOutStart * 1000);
  const chain = [
    `aformat=sample_rates=48000:channel_layouts=stereo`,
    ...(eqFilter ? [eqFilter] : []),
  ].join(",");

  const filter =
    `[0:a]${chain},asetpts=PTS-STARTPTS,afade=t=out:st=${fadeOutStart}:d=${fadeDur}:curve=tri[body];` +
    `[1:a]${chain},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${fadeDur}:curve=tri,adelay=${delayMs}|${delayMs}[head];` +
    `[body][head]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-18:TP=-1.5:LRA=11[out]`;

  runBin("ffmpeg", [
    "-y",
    "-ss",
    String(fadeDur),
    "-t",
    String(targetDurationS),
    "-i",
    inputAudio,
    "-ss",
    "0",
    "-t",
    String(fadeDur),
    "-i",
    inputAudio,
    "-filter_complex",
    filter,
    "-map",
    "[out]",
    "-c:a",
    "libopus",
    "-b:a",
    "104k",
    "-vbr",
    "on",
    "-ar",
    "48000",
    "-ac",
    "2",
    "-f",
    "ogg",
    tmpOut,
  ]);
  if (existsSync(outputOgg)) rmSync(outputOgg);
  renameSync(tmpOut, outputOgg);
  const info = probe(outputOgg);
  return { bytes: statSync(outputOgg).size, durationS: Number(info.duration.toFixed(3)) };
}

function encodeStinger(inputWav, outputOgg) {
  const duration = 16.0;
  const fadeOutStart = 13.5;
  const filter =
    `aformat=sample_rates=48000:channel_layouts=stereo,` +
    `atrim=start=0:end=${duration},asetpts=PTS-STARTPTS,` +
    `afade=t=in:st=0:d=0.05,afade=t=out:st=${fadeOutStart}:d=${duration - fadeOutStart},` +
    `loudnorm=I=-18:TP=-1.5:LRA=11`;
  runBin("ffmpeg", [
    "-y",
    "-i",
    inputWav,
    "-af",
    filter,
    "-c:a",
    "libopus",
    "-b:a",
    "112k",
    "-vbr",
    "on",
    "-ar",
    "48000",
    "-ac",
    "2",
    outputOgg,
  ]);
  const info = probe(outputOgg);
  return { bytes: statSync(outputOgg).size, durationS: Number(info.duration.toFixed(2)) };
}

function findSingleAudioFile(dir, ext) {
  const files = readdirSync(dir).filter((name) => name.toLowerCase().endsWith(ext));
  if (files.length === 0) throw new Error(`Missing ${ext} file in ${dir}`);
  files.sort();
  return path.join(dir, files[0]);
}

function main() {
  ensureDir(path.join(publicAssets, "cards", "loops"));
  ensureDir(path.join(publicAssets, "cards", "morphs"));
  ensureDir(path.join(publicAssets, "music", "stems"));
  ensureDir(path.join(publicAssets, "music", "stingers"));

  const loops = {};
  for (const stem of LIVING_CARD_STEMS) {
    const rawMp4 = path.join(rawFlow, "loops", `${stem}.mp4`);
    if (!existsSync(rawMp4)) throw new Error(`Missing raw loop video: ${rawMp4}`);
    const outWebm = path.join(publicAssets, "cards", "loops", `${stem}.webm`);
    const meta = encodeSeamlessLoop(rawMp4, outWebm);
    loops[stem] = {
      url: `./assets/cards/loops/${stem}.webm`,
      ...meta,
    };
    console.log(`loop ${stem}: ${(meta.bytes / 1024).toFixed(1)} kB (${meta.durationS}s)`);
  }

  const fearMorphRaw = path.join(rawFlow, "morphs", "fear_morph.mp4");
  const transmuteRaw = path.join(rawFlow, "morphs", "transmute_starlight.mp4");
  if (!existsSync(fearMorphRaw)) throw new Error(`Missing raw morph video: ${fearMorphRaw}`);
  if (!existsSync(transmuteRaw)) throw new Error(`Missing raw morph video: ${transmuteRaw}`);

  const morphs = {
    fear_1_to_2: (() => {
      const webm = path.join(publicAssets, "cards", "morphs", "fear_1_to_2.webm");
      const poster = path.join(publicAssets, "cards", "morphs", "fear_stage_2.webp");
      const meta = encodeMorphSlice(fearMorphRaw, webm, { startS: 0, endS: 3.6, posterWebp: poster });
      console.log(`morph fear_1_to_2: ${(meta.bytes / 1024).toFixed(1)} kB (${meta.durationS}s)`);
      return {
        url: "./assets/cards/morphs/fear_1_to_2.webm",
        posterUrl: "./assets/cards/morphs/fear_stage_2.webp",
        bytes: meta.bytes,
        posterBytes: meta.posterBytes,
        durationS: meta.durationS,
      };
    })(),
    fear_2_to_3: (() => {
      const webm = path.join(publicAssets, "cards", "morphs", "fear_2_to_3.webm");
      const poster = path.join(publicAssets, "cards", "morphs", "fear_stage_3.webp");
      const meta = encodeMorphSlice(fearMorphRaw, webm, { startS: 3.6, endS: 7.4, posterWebp: poster });
      console.log(`morph fear_2_to_3: ${(meta.bytes / 1024).toFixed(1)} kB (${meta.durationS}s)`);
      return {
        url: "./assets/cards/morphs/fear_2_to_3.webm",
        posterUrl: "./assets/cards/morphs/fear_stage_3.webp",
        bytes: meta.bytes,
        posterBytes: meta.posterBytes,
        durationS: meta.durationS,
      };
    })(),
    transmute_starlight: (() => {
      const webm = path.join(publicAssets, "cards", "morphs", "transmute_starlight.webm");
      const poster = path.join(publicAssets, "cards", "morphs", "dmem_transmuted.webp");
      const meta = encodeMorphSlice(transmuteRaw, webm, {
        startS: 0,
        endS: 7.2,
        speed: 2,
        posterWebp: poster,
      });
      console.log(`morph transmute_starlight: ${(meta.bytes / 1024).toFixed(1)} kB (${meta.durationS}s)`);
      return {
        url: "./assets/cards/morphs/transmute_starlight.webm",
        posterUrl: "./assets/cards/morphs/dmem_transmuted.webp",
        bytes: meta.bytes,
        posterBytes: meta.posterBytes,
        durationS: meta.durationS,
      };
    })(),
  };

  const parallax = {};
  for (const loc of PARALLAX_LOCATIONS) {
    const srcDir = path.join(rawFlow, "parallax", loc);
    const outDir = path.join(publicAssets, "parallax", loc);
    ensureDir(outDir);
    const layerFiles = readdirSync(srcDir)
      .filter((name) => /\.(png|jpe?g|webp)$/i.test(name))
      .sort();
    if (layerFiles.length < 2) throw new Error(`Expected >=2 layer images in ${srcDir}`);
    const planes = layerFiles.map((file, index) => {
      const outFile = path.join(outDir, `plane_${index}.webp`);
      const bytes = encodeParallaxPlane(path.join(srcDir, file), outFile);
      const depth = PARALLAX_DEPTHS[index] ?? Number((0.35 + index * 0.4).toFixed(2));
      console.log(`parallax ${loc}/plane_${index}: ${(bytes / 1024).toFixed(1)} kB (depth ${depth})`);
      return {
        url: `./assets/parallax/${loc}/plane_${index}.webp`,
        depth,
        bytes,
      };
    });
    parallax[loc] = { planes };
  }

  const stemSources = {
    core: {
      file: findSingleAudioFile(path.join(rawMusic, "lyria4-stems", "core"), ".wav"),
      eq: null,
    },
    bright: {
      file: findSingleAudioFile(path.join(rawMusic, "lyria4-stems", "bright"), ".wav"),
      eq: "highpass=f=220",
    },
    dark: {
      file: findSingleAudioFile(path.join(rawMusic, "lyria4-stems", "dark"), ".wav"),
      eq: "lowpass=f=1100",
    },
    tension: {
      file: path.join(
        rawMusic,
        "lyria4-stems",
        "tension-split",
        "nocturnal-reverie_c811bf45_drums.m4a",
      ),
      eq: "lowpass=f=320",
    },
  };

  const durations = Object.values(stemSources).map((entry) => {
    if (!existsSync(entry.file)) throw new Error(`Missing stem source: ${entry.file}`);
    return probe(entry.file).duration;
  });
  const targetStemDuration = Math.min(115, Math.floor(Math.min(...durations) - 3));
  const stemTracks = {};
  for (const [name, entry] of Object.entries(stemSources)) {
    const outOgg = path.join(publicAssets, "music", "stems", `${name}.ogg`);
    const meta = encodeSyncedStem(entry.file, outOgg, targetStemDuration, entry.eq);
    stemTracks[name] = {
      url: `./assets/music/stems/${name}.ogg`,
      ...meta,
    };
    console.log(`stem ${name}: ${(meta.bytes / 1024 / 1024).toFixed(2)} MB (${meta.durationS}s)`);
  }

  const stingers = {};
  for (const key of ["wake_bright", "wake_dark", "wake_tie"]) {
    const srcWav = findSingleAudioFile(path.join(rawMusic, "lyria4-stingers", key), ".wav");
    const outOgg = path.join(publicAssets, "music", "stingers", `${key}.ogg`);
    const meta = encodeStinger(srcWav, outOgg);
    stingers[key] = {
      url: `./assets/music/stingers/${key}.ogg`,
      ...meta,
    };
    console.log(`stinger ${key}: ${(meta.bytes / 1024).toFixed(1)} kB (${meta.durationS}s)`);
  }

  const manifest = {
    version: 1,
    loops,
    morphs,
    parallax,
    stems: {
      durationS: targetStemDuration,
      loopStart: 0,
      loopEnd: targetStemDuration,
      tracks: stemTracks,
    },
    stingers,
  };
  const manifestPath = path.join(publicAssets, "manifest.json");
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(`\nWrote ${path.relative(root, manifestPath)}`);
}

main();
