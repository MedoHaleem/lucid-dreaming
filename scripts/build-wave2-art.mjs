import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Reproducible Wave 2 ("Architects of the Liminal") card art generator & WebP packager.
 *
 * Modes:
 *   --dry-run       Validate 40-card manifest & print commands/status.
 *   --process-only  Skip gflow; convert existing raw files in assets/wave2-raw/ into exact WebPs.
 *   (default)       Generate missing raw images via gflow image t2i, then encode WebPs.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = path.join(root, "assets", "wave2-raw");
const manifestPath = path.join(rawDir, "batch.json");
const outDir = path.join(root, "src", "assets", "cards");
const RAW_EXTS = [".jpg", ".jpeg", ".png", ".webp"];

const WAVE2_STEM_ALLOWLIST = new Set([
  "bmem_15", "bmem_16", "bmem_17", "bmem_18", "bmem_19",
  "dmem_15", "dmem_16", "dmem_17", "dmem_18", "dmem_19",
  "ally_future", "ally_companion", "ally_innerchild", "ally_nightlight",
  "enemy_pursuer", "enemy_rival", "enemy_saboteur", "enemy_backseat",
  "loc_observatory", "loc_greenhouse", "loc_aquarium", "loc_secretroom",
  "loc_cloudscape", "loc_studio", "loc_terminal", "loc_basement",
  "loc_labyrinth", "loc_stage", "loc_waxmuseum", "loc_stairwell",
  "loc_crossroads", "loc_poolrooms",
  "terror_undertow", "terror_intruder", "terror_scream", "terror_timeloop",
  "fear_labyrinth", "fear_mask", "fear_leviathan", "fear_marionette",
]);

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    processOnly: false,
    force: false,
    only: null,
    limit: null,
    profile: null,
    model: null,
    project: null,
    pythonBin: "python",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--process-only" || arg === "--convert") opts.processOnly = true;
    else if (arg === "--force") opts.force = true;
    else if (arg === "--only") opts.only = new Set((argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean));
    else if (arg === "--limit") opts.limit = Number(argv[++i]);
    else if (arg === "--profile") opts.profile = argv[++i];
    else if (arg === "--model") opts.model = argv[++i];
    else if (arg === "--project") opts.project = argv[++i];
    else if (arg === "--python-bin") opts.pythonBin = argv[++i];
    else throw new Error(`Unknown flag: ${arg}`);
  }
  return opts;
}

function findRawFile(stem) {
  for (const candidate of [stem, `${stem}_0`]) {
    for (const ext of RAW_EXTS) {
      const p = path.join(rawDir, `${candidate}${ext}`);
      if (existsSync(p) && statSync(p).size > 0) return p;
    }
  }
  return null;
}

function convertRawToWebp(pythonBin, rawFile, outFile, targetW, targetH, quality, method) {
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

function sleepMs(ms) {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  for (const item of manifest.items) {
    if (!WAVE2_STEM_ALLOWLIST.has(item.stem)) {
      throw new Error(`Refusing non-Wave-2 stem: ${item.stem}`);
    }
  }

  let selected = manifest.items;
  if (opts.only) selected = selected.filter((item) => opts.only.has(item.stem));
  if (opts.limit !== null) selected = selected.slice(0, opts.limit);

  const gflowBin = manifest.defaults.gflowBin;
  const profile = opts.profile ?? manifest.defaults.profile;
  const model = opts.model ?? manifest.defaults.model;
  const project = opts.project ?? manifest.defaults.project;
  const quality = manifest.defaults.webpQuality;
  const method = manifest.defaults.webpMethod;

  if (opts.dryRun) {
    let rawPresent = 0;
    let shipPresent = 0;
    for (const item of selected) {
      if (findRawFile(item.stem)) rawPresent += 1;
      if (existsSync(path.join(root, item.outFile))) shipPresent += 1;
    }
    console.log(`[dry-run] Wave 2: ${selected.length} items, raw=${rawPresent}, webp=${shipPresent}, model=${model}, project=${project}`);
    return;
  }

  mkdirSync(rawDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });

  if (!opts.processOnly) {
    const toGen = selected.filter((item) => opts.force || !findRawFile(item.stem));
    console.log(`[generate] ${toGen.length} Wave 2 raw image(s) to generate (${selected.length - toGen.length} already present).`);
    const failures = [];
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
        "--project",
        project,
        "--out-file",
        requestedOut,
        item.prompt,
      ];
      const res = spawnSync(gflowBin, args, { stdio: "inherit" });
      if (res.status !== 0 || !findRawFile(item.stem)) {
        failures.push(`${item.stem} (exit=${res.status})`);
        console.error(`[generate] WARN failed ${item.stem}`);
      }
      if (idx + 1 < toGen.length) sleepMs(1000 + Math.floor(Math.random() * 1500));
    }
    if (failures.length > 0) {
      console.error(`[generate] ${failures.length} failure(s): ${failures.join(", ")}`);
    }
  }

  let converted = 0;
  let skipped = 0;
  let missingRaw = 0;
  let totalBytes = 0;
  for (const item of selected) {
    const rawFile = findRawFile(item.stem);
    const outAbs = path.join(root, item.outFile);
    if (!rawFile) {
      missingRaw += 1;
      console.log(`[convert] SKIP missing raw: ${item.stem}`);
      continue;
    }
    if (!opts.force && existsSync(outAbs) && statSync(outAbs).size > 0 && statSync(outAbs).mtimeMs >= statSync(rawFile).mtimeMs) {
      skipped += 1;
      totalBytes += statSync(outAbs).size;
      continue;
    }
    const { info, bytes } = convertRawToWebp(opts.pythonBin, rawFile, outAbs, item.outWidth, item.outHeight, quality, method);
    converted += 1;
    totalBytes += bytes;
    console.log(`[convert] ${item.stem}.webp  ${info}  ${(bytes / 1024).toFixed(1)} KB`);
  }
  console.log(`[done] converted=${converted}, up_to_date=${skipped}, missing_raw=${missingRaw}, wave2_total=${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
  if (missingRaw > 0 && !opts.processOnly) process.exitCode = 1;
}

main();
