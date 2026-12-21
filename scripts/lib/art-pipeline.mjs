import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import path from "node:path";

/**
 * Shared gflow art generation & WebP packaging pipeline used by the expansion,
 * Wave 2 and setup-wizard art scripts.
 */

export const RAW_EXTS = [".jpg", ".jpeg", ".png", ".webp"];

export function parseArtArgs(argv, scriptName) {
  const opts = {
    dryRun: false,
    processOnly: false,
    force: false,
    only: null,
    limit: null,
    profile: null,
    model: null,
    quality: null,
    jitter: null,
    gflowBin: null,
    project: null,
    pythonBin: "python",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--process-only") opts.processOnly = true;
    else if (arg === "--force") opts.force = true;
    else if (arg === "--only") {
      opts.only = new Set(
        (argv[++i] ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      );
    } else if (arg === "--limit") opts.limit = Number(argv[++i]);
    else if (arg === "--profile") opts.profile = argv[++i];
    else if (arg === "--model") opts.model = argv[++i];
    else if (arg === "--quality") opts.quality = Number(argv[++i]);
    else if (arg === "--jitter") opts.jitter = argv[++i];
    else if (arg === "--gflow-bin") opts.gflowBin = argv[++i];
    else if (arg === "--project") opts.project = argv[++i];
    else if (arg === "--python-bin") opts.pythonBin = argv[++i];
    else if (arg === "--help" || arg === "-h") {
      console.log(
        `Usage: node scripts/${scriptName} [--dry-run | --process-only] [--force] [--only s1,s2] [--limit N] [--profile NAME] [--model ALIAS] [--quality Q] [--jitter SECONDS|MIN-MAX] [--gflow-bin PATH] [--project ID] [--python-bin PATH] [--help]`,
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }
  if (opts.limit !== null && (!Number.isInteger(opts.limit) || opts.limit <= 0)) {
    throw new Error(`Invalid --limit value: ${opts.limit}`);
  }
  if (opts.quality !== null && (!Number.isFinite(opts.quality) || opts.quality < 1 || opts.quality > 100)) {
    throw new Error(`Invalid --quality value: ${opts.quality}`);
  }
  return opts;
}

export function loadManifest(manifestPath, validateItem) {
  const data = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (!Array.isArray(data.items) || data.items.length === 0) {
    throw new Error(`Manifest ${manifestPath} has no items.`);
  }
  const seen = new Set();
  for (const item of data.items) {
    if (!item.stem || !/^[a-z0-9_]+$/.test(item.stem)) {
      throw new Error(`Invalid stem in manifest: ${String(item.stem)}`);
    }
    if (seen.has(item.stem)) {
      throw new Error(`Duplicate stem in manifest: ${item.stem}`);
    }
    if (!item.prompt || typeof item.prompt !== "string" || item.prompt.includes("\n")) {
      throw new Error(`Prompt must be a single non-empty line for ${item.stem}.`);
    }
    seen.add(item.stem);
    validateItem(item);
  }
  return data;
}

export function validateCardItem(item, allowlist, refusalMessage) {
  if (!allowlist.has(item.stem)) {
    throw new Error(`${refusalMessage}: ${item.stem}`);
  }
  const expectedOut = `src/assets/cards/${item.stem}.webp`;
  if (item.outFile !== expectedOut) {
    throw new Error(`Unexpected outFile for ${item.stem}: ${item.outFile} (expected ${expectedOut})`);
  }
  if (item.aspect === "3:4") {
    if (item.outWidth !== 384 || item.outHeight !== 512) {
      throw new Error(
        `Portrait dimensions mismatch for ${item.stem}: ${item.outWidth}x${item.outHeight}`,
      );
    }
  } else if (item.aspect === "16:9") {
    if (item.outWidth !== 576 || item.outHeight !== 324) {
      throw new Error(
        `Landscape dimensions mismatch for ${item.stem}: ${item.outWidth}x${item.outHeight}`,
      );
    }
  } else {
    throw new Error(`Unsupported aspect ratio for ${item.stem}: ${item.aspect}`);
  }
}

export function findRawFile(rawDir, stem, { altSuffix = false } = {}) {
  const candidates = altSuffix ? [stem, `${stem}_0`] : [stem];
  for (const candidate of candidates) {
    for (const ext of RAW_EXTS) {
      const p = path.join(rawDir, `${candidate}${ext}`);
      if (existsSync(p) && statSync(p).size > 0) return p;
    }
  }
  return null;
}

/** Lists shipped `.webp` stems in `outDir` that are not part of `knownStems`. */
export function findUntrackedOutputs(outDir, knownStems) {
  if (!existsSync(outDir)) return [];
  const untracked = [];
  for (const name of readdirSync(outDir)) {
    if (!name.endsWith(".webp")) continue;
    const stem = name.slice(0, -5);
    if (!knownStems.has(stem)) untracked.push(stem);
  }
  return untracked;
}

export function checkGflowAuth(gflowBin) {
  if (!existsSync(gflowBin)) {
    throw new Error(`gflow binary not found at: ${gflowBin}`);
  }
  const res = spawnSync(gflowBin, ["auth", "status"], { encoding: "utf8" });
  const combined = `${res.stdout ?? ""}\n${res.stderr ?? ""}`.trim();
  const signedInToFlow =
    res.status === 0 &&
    !/not to the flow app/i.test(combined) &&
    !/not signed in/i.test(combined) &&
    !/auth login/i.test(combined);
  if (!signedInToFlow) {
    return { ok: false, detail: combined || `exit code ${res.status}` };
  }
  return { ok: true, detail: combined };
}

/** Parses a jitter spec in seconds: `0`, a fixed pause (`"3"`), or a range (`"2-5"`). */
export function parseJitterMs(jitterSpec) {
  const s = String(jitterSpec ?? "0").trim();
  if (s === "0") return [0, 0];
  if (s.includes("-")) {
    const [a, b] = s.split("-").map(Number);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < a) {
      throw new Error(`Invalid --jitter range: ${jitterSpec}`);
    }
    return [a * 1000, b * 1000];
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid --jitter value: ${jitterSpec}`);
  return [n * 1000, n * 1000];
}

export function sleepMs(ms) {
  if (ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function convertRawToWebp(pythonBin, rawFile, outFile, targetW, targetH, quality, method) {
  const tmpFile = `${outFile}.tmp.webp`;
  const py = [
    "import sys",
    "from PIL import Image",
    "src, dst, tw, th, q, m = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), int(sys.argv[6])",
    "with Image.open(src) as im:",
    "    im = im.convert('RGB')",
    "    sw, sh = im.size",
    "    target_ratio = tw / th",
    "    src_ratio = sw / sh",
    "    if src_ratio > target_ratio:",
    "        nw = round(sh * target_ratio)",
    "        left = (sw - nw) // 2",
    "        im = im.crop((left, 0, left + nw, sh))",
    "    elif src_ratio < target_ratio:",
    "        nh = round(sw / target_ratio)",
    "        top = (sh - nh) // 2",
    "        im = im.crop((0, top, sw, top + nh))",
    "    im = im.resize((tw, th), Image.Resampling.LANCZOS)",
    "    im.save(dst, format='WEBP', quality=q, method=m)",
    "with Image.open(dst) as out:",
    "    assert out.size == (tw, th), f'bad output size {out.size}'",
    "    print(f'{sw}x{sh} -> {out.size[0]}x{out.size[1]} {out.mode}')",
  ].join("\n");
  try {
    const info = execFileSync(
      pythonBin,
      ["-c", py, rawFile, tmpFile, String(targetW), String(targetH), String(quality), String(method)],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
    if (existsSync(outFile)) rmSync(outFile);
    renameSync(tmpFile, outFile);
    return { info, bytes: statSync(outFile).size };
  } catch (err) {
    if (existsSync(tmpFile)) rmSync(tmpFile);
    throw err;
  }
}

/**
 * Runs selection, optional gflow generation, and WebP conversion for a manifest.
 * Scripts supply their manifest validation, raw-file lookup, and dry-run details.
 */
export function runArtBuild({
  root,
  rawDir,
  outDir,
  manifest,
  opts,
  label,
  stemNoun,
  findRaw,
  requireAuth = true,
  printDryRunDetails,
  postDryRun,
}) {
  const allowedStems = new Set(manifest.items.map((item) => item.stem));
  let selected = manifest.items;
  if (opts.only) {
    for (const req of opts.only) {
      if (!allowedStems.has(req)) {
        throw new Error(`Unknown ${stemNoun} stem in --only: ${req}`);
      }
    }
    selected = selected.filter((item) => opts.only.has(item.stem));
  }
  if (opts.limit !== null) selected = selected.slice(0, opts.limit);

  const gflowBin = opts.gflowBin ?? manifest.defaults.gflowBin;
  const profile = opts.profile ?? manifest.defaults.profile;
  const model = opts.model ?? manifest.defaults.model;
  const project = opts.project ?? manifest.defaults.project ?? null;
  const quality = opts.quality ?? manifest.defaults.webpQuality;
  const method = manifest.defaults.webpMethod;
  const jitterSpec = opts.jitter ?? manifest.defaults.jitter ?? "0";
  const [minJitterMs, maxJitterMs] = parseJitterMs(jitterSpec);
  const context = {
    root,
    rawDir,
    outDir,
    manifest,
    selected,
    opts,
    gflowBin,
    profile,
    model,
    project,
    quality,
    method,
    jitterSpec,
    minJitterMs,
    maxJitterMs,
  };

  if (opts.dryRun) {
    console.log(`[dry-run] ${label}: ${manifest.expansion} v${manifest.version}`);
    console.log(
      `[dry-run] Manifest items: ${manifest.items.length} total (${selected.length} selected)`,
    );
    printDryRunDetails?.(context);
    let rawPresent = 0;
    let shipPresent = 0;
    for (const [idx, item] of selected.entries()) {
      const raw = findRaw(item.stem);
      const outAbs = path.join(root, item.outFile);
      const hasShip = existsSync(outAbs) && statSync(outAbs).size > 0;
      if (raw) rawPresent += 1;
      if (hasShip) shipPresent += 1;
      const outHint = path.join("assets", path.basename(rawDir), `${item.stem}.png`);
      console.log(
        `  ${String(idx + 1).padStart(2, "0")}. ${item.stem.padEnd(24)} ${item.aspect.padEnd(4)} -> ${item.outWidth}x${item.outHeight}  raw=${raw ? "YES" : "NO "}  webp=${hasShip ? "YES" : "NO "}  cmd: gflow image t2i --model ${model} --aspect ${item.aspect} --profile ${profile} --out-file ${outHint} "<${item.prompt.length} chars>"`,
      );
    }
    console.log(
      `[dry-run] Summary: raw=${rawPresent}/${selected.length}, shipped_webp=${shipPresent}/${selected.length}, missing_raw=${selected.length - rawPresent}`,
    );
    context.rawPresent = rawPresent;
    context.shipPresent = shipPresent;
    postDryRun?.(context);
    return {
      dryRun: true,
      converted: 0,
      upToDate: 0,
      missingRaw: selected.length - rawPresent,
      totalBytes: 0,
      generationFailures: [],
    };
  }

  mkdirSync(rawDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });

  const generationFailures = [];
  if (!opts.processOnly) {
    if (requireAuth) {
      const auth = checkGflowAuth(gflowBin);
      if (!auth.ok) {
        console.error("[error] gflow is not signed in to the Flow app.");
        console.error(`[error] Detail: ${auth.detail}`);
        console.error(`[error] Fix:    "${gflowBin}" auth login --profile ${profile}`);
        console.error(
          `[error] Or drop raw JPG/PNG files in assets/${path.basename(rawDir)}/ and run with --process-only.`,
        );
        process.exit(2);
      }
    }
    const toGen = selected.filter((item) => opts.force || !findRaw(item.stem));
    console.log(
      `[generate] ${toGen.length} raw image(s) to generate (${selected.length - toGen.length} already present).`,
    );
    for (const [idx, item] of toGen.entries()) {
      const requestedOut = path.join(rawDir, `${item.stem}.png`);
      console.log(`[generate] (${idx + 1}/${toGen.length}) ${item.stem} (${item.aspect}, ${model})...`);
      const args = [
        "image",
        "t2i",
        "--model",
        model,
        "--aspect",
        item.aspect,
        "--profile",
        profile,
        "--out-file",
        requestedOut,
      ];
      if (project) {
        args.push("--project", project);
      }
      args.push(item.prompt);
      const res = spawnSync(gflowBin, args, { stdio: "inherit" });
      const produced = res.status === 0 ? findRaw(item.stem) : null;
      if (res.status !== 0 || !produced) {
        const msg = res.status !== 0 ? `exit code ${res.status}` : "no raw output file written";
        console.error(`[generate] WARN failed ${item.stem}: ${msg}`);
        generationFailures.push(`${item.stem} (${msg})`);
      }
      if (idx + 1 < toGen.length && maxJitterMs > 0) {
        const waitMs = Math.round(minJitterMs + Math.random() * (maxJitterMs - minJitterMs));
        sleepMs(waitMs);
      }
    }
    if (generationFailures.length > 0) {
      console.error(`[generate] ${generationFailures.length} failure(s): ${generationFailures.join(", ")}`);
    }
  }

  let converted = 0;
  let upToDate = 0;
  let missingRaw = 0;
  let totalBytes = 0;
  for (const item of selected) {
    const rawFile = findRaw(item.stem);
    const outAbs = path.join(root, item.outFile);
    if (!rawFile) {
      missingRaw += 1;
      console.log(`[convert] SKIP missing raw: ${item.stem}`);
      continue;
    }
    const outExists = existsSync(outAbs) && statSync(outAbs).size > 0;
    if (!opts.force && outExists && statSync(outAbs).mtimeMs >= statSync(rawFile).mtimeMs) {
      upToDate += 1;
      totalBytes += statSync(outAbs).size;
      continue;
    }
    const { info, bytes } = convertRawToWebp(
      opts.pythonBin,
      rawFile,
      outAbs,
      item.outWidth,
      item.outHeight,
      quality,
      method,
    );
    converted += 1;
    totalBytes += bytes;
    console.log(`[convert] ${item.stem}.webp  ${info}  ${(bytes / 1024).toFixed(1)} KB`);
  }

  console.log(
    `[done] converted=${converted}, up_to_date=${upToDate}, missing_raw=${missingRaw}, generation_failed=${generationFailures.length}, shipped_total=${(totalBytes / 1024 / 1024).toFixed(2)} MB`,
  );
  return { dryRun: false, converted, upToDate, missingRaw, totalBytes, generationFailures };
}
