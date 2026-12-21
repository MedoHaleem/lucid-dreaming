import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Reproducible Dream Journal marginalia stamp generator, QA contact-sheet builder,
 * and WebP packager (Option B — 84 bespoke 1:1 ink-and-watercolor stamps).
 *
 * Modes:
 *   --dry-run       Validate manifest & stem allowlist, print all 84 commands & status.
 *   --process-only  Skip gflow; convert existing raw JPG/PNG/WebP files in assets/journal-raw/
 *                   into exact 192x192 WebPs under src/assets/journal/ using Python/Pillow.
 *   --qa-sheet      Emit assets/journal-raw/qa-contact-sheet.html overlaying every available
 *                   stamp onto #efe2c1 parchment for text/border/tint review.
 *   (default)       Check gflow auth status, generate missing raw images via gflow image t2i
 *                   (cleanly stopping on HTTP 429 / daily quota refusal so reruns resume),
 *                   then encode exact 192x192 WebPs under src/assets/journal/.
 *
 * Flags:
 *   --only stem1,stem2   Restrict to a comma-separated subset of stems.
 *   --limit N            Process at most N items.
 *   --force              Regenerate raw files and/or re-encode existing WebPs.
 *   --profile NAME       gflow auth profile (default from batch.json: medo-a-haleem).
 *   --model ALIAS        gflow model alias (default from batch.json: nano2).
 *   --project ID         Flow project id (default from batch.json).
 *   --quality Q          WebP quality 1-100 (default from batch.json: 78).
 *   --jitter MIN-MAX     Pause between gflow submissions in seconds (default from batch.json: 2-5).
 *   --gflow-bin PATH     Path to gflow executable.
 *   --python-bin PATH    Python executable with Pillow installed (default: python).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = path.join(root, "assets", "journal-raw");
const manifestPath = path.join(rawDir, "batch.json");
const outDir = path.join(root, "src", "assets", "journal");
const qaSheetPath = path.join(rawDir, "qa-contact-sheet.html");

const RAW_EXTS = [".jpg", ".jpeg", ".png", ".webp"];
const EST_STAMP_KB = 4.8;

const JOURNAL_STEM_ALLOWLIST = new Set([
  // abilities.ts (9)
  "ally_retreat_room", "ally_join", "ability_ask_help", "ability_embrace", "ability_challenge",
  "ability_run", "clock_banish_flee", "ability_collapse", "collapse_banish",
  // dream.ts (19)
  "loc_enter", "loc_return", "dark_place_fatigue", "final_scene", "vision_drifts_farthest",
  "actor_ready", "falling_banish", "fragile_drain", "ally_drifts_away", "repressed_drain",
  "dark_mem_banish", "doppel_echo", "loc_to_memory", "waking_dark_breach", "unlock_room",
  "lucid_deepens", "end_visions_out", "end_no_places", "end_fear_caught",
  // enemies.ts (15)
  "enemy_boss_exhaust", "enemy_ex_lock", "enemy_bully_drag", "enemy_dentist_drag",
  "enemy_partner_drain", "enemy_devil_call", "enemy_neighbor_ruin", "enemy_roommate_shuffle",
  "enemy_critic_corrupt", "enemy_landlord_release", "enemy_landlord_obscure",
  "enemy_cynic_strip", "enemy_cynic_restore", "enemy_collector_copy", "enemy_collector_rest",
  // expansion.ts (2)
  "terror_falling_draw", "terror_awakening_draw",
  // fear.ts (11)
  "boss_void_banish", "boss_doppel_mimic", "boss_clock_pull", "boss_clock_final_round",
  "boss_warden_lock", "fear_crumble", "fear_appear", "fear_boss_exhaust", "fear_escape",
  "mom_push_warden", "mom_hide_fear",
  // locations.ts (17)
  "loc_home_sweep", "loc_store_hold", "loc_tree_toy", "loc_dorm_bright", "loc_dorm_dark",
  "loc_dorm_uncertain", "loc_happy_banish", "loc_work_drain", "loc_nursing_banish",
  "loc_subway_corrupt", "loc_attic_escape", "loc_library_reveal", "loc_campfire_consume",
  "loc_rooftop_lift", "loc_mirror_bright", "loc_mirror_dark", "loc_mirror_uncertain",
  // powers.ts (11)
  "ally_dad_order", "ally_imag_transmute", "ally_mate_look", "ally_toy_light",
  "ally_angel_banish", "ally_pet_return", "ally_sibling_swap", "ally_therapist_cure",
  "ally_therapist_swap", "ally_teacher_light", "ally_blanket_anchor",
  // Wave 2: Architects of the Liminal (44)
  "timeloop_block", "undertow_drain", "undertow_push", "intruder_lock",
  "loc_labyrinth_shuffle", "loc_stairwell_rest",
  "enemy_pursuer_drag", "enemy_pursuer_drain", "enemy_rival_banish", "enemy_rival_drain",
  "enemy_saboteur_lock", "enemy_saboteur_pull", "enemy_saboteur_rest",
  "enemy_backseat_obscure", "enemy_backseat_drain",
  "terror_undertow_draw", "terror_timeloop_draw",
  "boss_labyrinth_scramble", "boss_mask_corrupt", "boss_leviathan_release",
  "loc_observatory_push", "loc_observatory_chart", "loc_greenhouse_bloom",
  "loc_secretroom_reveal", "loc_secretroom_swap", "loc_studio_restore",
  "loc_terminal_final", "loc_basement_drain", "loc_stage_fatigue",
  "loc_waxmuseum_lock", "loc_stairwell_pull",
  "loc_crossroads_bright", "loc_crossroads_dark", "loc_crossroads_uncertain",
  "loc_poolrooms_bright", "loc_poolrooms_dark", "loc_poolrooms_uncertain",
  "ally_future_save", "ally_companion_shift", "ally_companion_lift",
  "ally_innerchild_pacify", "ally_innerchild_brighten",
  "ally_nightlight_banish", "ally_nightlight_steady",
]);

const QUOTA_OR_THROTTLE_RE = /\b429\b|rate[- ]?limit|too many requests|quota|daily limit|throttl/i;

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    processOnly: false,
    qaSheet: false,
    force: false,
    only: null,
    limit: null,
    profile: null,
    model: null,
    project: null,
    quality: null,
    jitter: null,
    gflowBin: null,
    pythonBin: "python",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--process-only" || arg === "--convert") opts.processOnly = true;
    else if (arg === "--qa-sheet") opts.qaSheet = true;
    else if (arg === "--force") opts.force = true;
    else if (arg === "--only") opts.only = new Set((argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean));
    else if (arg === "--limit") opts.limit = Number(argv[++i]);
    else if (arg === "--profile") opts.profile = argv[++i];
    else if (arg === "--model") opts.model = argv[++i];
    else if (arg === "--project") opts.project = argv[++i];
    else if (arg === "--quality") opts.quality = Number(argv[++i]);
    else if (arg === "--jitter") opts.jitter = argv[++i];
    else if (arg === "--gflow-bin") opts.gflowBin = argv[++i];
    else if (arg === "--python-bin") opts.pythonBin = argv[++i];
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/build-journal-art.mjs [--dry-run | --process-only] [--qa-sheet] [--force] [--only s1,s2] [--limit N] [--profile NAME] [--model ALIAS] [--project ID] [--quality Q] [--jitter MIN-MAX] [--gflow-bin PATH] [--python-bin PATH]",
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

function loadManifest() {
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
    seen.add(item.stem);
    const expectedOut = `src/assets/journal/${item.stem}.webp`;
    if (item.outFile !== expectedOut) {
      throw new Error(`Unexpected outFile for ${item.stem}: ${item.outFile} (expected ${expectedOut})`);
    }
    if (item.aspect !== "1:1" || item.outWidth !== 192 || item.outHeight !== 192) {
      throw new Error(`Stamp spec mismatch for ${item.stem}: ${item.aspect} ${item.outWidth}x${item.outHeight}`);
    }
    if (!item.prompt || typeof item.prompt !== "string" || item.prompt.includes("\n")) {
      throw new Error(`Prompt must be a single non-empty line for ${item.stem}.`);
    }
  }
  return data;
}

function checkStemAllowlist(manifestStems) {
  for (const s of manifestStems) {
    if (!JOURNAL_STEM_ALLOWLIST.has(s)) {
      throw new Error(`Refusing unlisted journal stem: ${s}`);
    }
  }
  for (const s of JOURNAL_STEM_ALLOWLIST) {
    if (!manifestStems.has(s)) {
      throw new Error(`Allowlisted journal stem missing from manifest: ${s}`);
    }
  }
  if (!existsSync(outDir)) return [];
  const stray = [];
  for (const name of readdirSync(outDir)) {
    if (!name.endsWith(".webp")) continue;
    const stem = name.slice(0, -5);
    if (!JOURNAL_STEM_ALLOWLIST.has(stem)) stray.push(stem);
  }
  return stray;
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

function checkGflowAuth(gflowBin) {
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

function parseJitterMs(jitterSpec) {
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
  return [0, n * 1000];
}

function sleepMs(ms) {
  if (ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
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
    "    px = im.load()",
    "    rs, gs, bs = [], [], []",
    "    for x in list(range(8)) + list(range(tw - 8, tw)):",
    "        for y in list(range(8)) + list(range(th - 8, th)):",
    "            r, g, b = px[x, y]",
    "            rs.append(r); gs.append(g); bs.append(b)",
    "    rs.sort(); gs.sort(); bs.sort()",
    "    mid = len(rs) // 2",
    "    cr, cg, cb = max(180, rs[mid]), max(180, gs[mid]), max(180, bs[mid])",
    "    lut = [min(255, int(round(i * 255.0 / cr))) for i in range(256)] + [min(255, int(round(i * 255.0 / cg))) for i in range(256)] + [min(255, int(round(i * 255.0 / cb))) for i in range(256)]",
    "    im = im.point(lut)",
    "    im.save(dst, format='WEBP', quality=q, method=m)",
    "with Image.open(dst) as out:",
    "    assert out.size == (tw, th), f'bad output size {out.size}'",
    "    print(f'{sw}x{sh} -> {out.size[0]}x{out.size[1]} {out.mode}')",
  ].join("\n");
  try {
    const info = execFileSync(pythonBin, ["-c", py, rawFile, tmpFile, String(targetW), String(targetH), String(quality), String(method)], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    if (existsSync(outFile)) rmSync(outFile);
    renameSync(tmpFile, outFile);
    return { info, bytes: statSync(outFile).size };
  } catch (err) {
    if (existsSync(tmpFile)) rmSync(tmpFile);
    throw err;
  }
}

function writeQaSheet(items) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cards = items
    .map((item, idx) => {
      const outAbs = path.join(root, item.outFile);
      const raw = findRawFile(item.stem);
      const imgSrc = existsSync(outAbs)
        ? `../../src/assets/journal/${item.stem}.webp`
        : raw
          ? path.basename(raw)
          : "";
      const kb = existsSync(outAbs) ? `${(statSync(outAbs).size / 1024).toFixed(1)} KB` : raw ? "raw only" : "MISSING";
      const cls = imgSrc ? "ok" : "missing";
      return `<figure class="cell ${cls}">
        <div class="swatch">${imgSrc ? `<img src="${esc(imgSrc)}" width="96" height="96" alt="${esc(item.stem)}" loading="lazy" />` : "<span>MISSING</span>"}</div>
        <figcaption><b>${idx + 1}. ${esc(item.stem)}</b><br/><span>${esc(item.group)} · ${esc(kb)}</span><br/><small>${esc(item.template)}</small></figcaption>
      </figure>`;
    })
    .join("\n");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>Journal Stamps QA Sheet (${items.length})</title>
<style>
  body { margin: 0; padding: 24px; background: #18203b; color: #efe2c1; font: 13px/1.35 system-ui, sans-serif; }
  h1 { margin: 0 0 14px; font-size: 18px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
  .cell { margin: 0; padding: 10px; border-radius: 10px; background: #efe2c1; color: #3b2a18; border: 1.5px solid #b89b62; }
  .cell.missing { background: #4b232a; color: #f6dde0; border-color: #c26470; }
  .swatch { width: 104px; height: 104px; margin: 0 auto 8px; display: flex; align-items: center; justify-content: center;
    background-image: repeating-linear-gradient(transparent 0 47px, rgba(120,90,40,0.14) 47px 48px); }
  .swatch img { width: 96px; height: 96px; object-fit: cover; mix-blend-mode: multiply; }
  figcaption { text-align: center; word-break: break-word; }
  figcaption span { color: #6c5335; font-size: 11px; }
  figcaption small { color: #543e26; font-size: 10.5px; }
</style></head><body><h1>Dream Journal Stamp QA Sheet (${items.length} stems) — check for stray text, frames, or paper mismatch</h1><div class="grid">${cards}</div></body></html>\n`;
  writeFileSync(qaSheetPath, html, "utf8");
  console.log(`[qa-sheet] Wrote ${qaSheetPath}`);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const manifest = loadManifest();
  const manifestStems = new Set(manifest.items.map((item) => item.stem));
  const stray = checkStemAllowlist(manifestStems);
  if (stray.length > 0) {
    console.warn(`[warn] Unlisted WebP files in src/assets/journal/: ${stray.join(", ")}`);
  }

  const gflowBin = opts.gflowBin ?? manifest.defaults.gflowBin;
  const profile = opts.profile ?? manifest.defaults.profile;
  const model = opts.model ?? manifest.defaults.model;
  const project = opts.project ?? manifest.defaults.project ?? null;
  const quality = opts.quality ?? manifest.defaults.webpQuality;
  const method = manifest.defaults.webpMethod;
  const jitterSpec = opts.jitter ?? manifest.defaults.jitter;
  const [minJitterMs, maxJitterMs] = parseJitterMs(jitterSpec);

  let selected = manifest.items;
  if (opts.only) {
    for (const req of opts.only) {
      if (!manifestStems.has(req)) {
        throw new Error(`Unknown journal stem in --only: ${req}`);
      }
    }
    selected = selected.filter((item) => opts.only.has(item.stem));
  }
  if (opts.limit !== null) {
    selected = selected.slice(0, opts.limit);
  }

  const estTotalMB = ((selected.length * EST_STAMP_KB) / 1024).toFixed(2);

  if (opts.dryRun) {
    console.log(`[dry-run] Feature: ${manifest.feature} v${manifest.version}`);
    console.log(`[dry-run] Manifest items: ${manifest.items.length} total (${selected.length} selected: 1:1 -> 192x192)`);
    console.log(`[dry-run] Encoding: WebP RGB quality=${quality} method=${method} (est. ~${estTotalMB} MB raw total)`);
    console.log(`[dry-run] gflow: bin="${gflowBin}" model=${model} profile=${profile} project=${project ?? "(new)"} jitter=${jitterSpec}s`);
    let rawPresent = 0;
    let shipPresent = 0;
    for (const [idx, item] of selected.entries()) {
      const raw = findRawFile(item.stem);
      const outAbs = path.join(root, item.outFile);
      const hasShip = existsSync(outAbs) && statSync(outAbs).size > 0;
      if (raw) rawPresent += 1;
      if (hasShip) shipPresent += 1;
      const outHint = path.join("assets", "journal-raw", `${item.stem}.png`);
      console.log(
        `  ${String(idx + 1).padStart(2, "0")}. ${item.stem.padEnd(24)} raw=${raw ? "YES" : "NO "}  webp=${hasShip ? "YES" : "NO "}  cmd: gflow image t2i --model ${model} --aspect 1:1 --profile ${profile}${project ? ` --project ${project}` : ""} --out-file ${outHint} "<${item.prompt.length} chars>"`,
      );
    }
    console.log(`[dry-run] Summary: raw=${rawPresent}/${selected.length}, shipped_webp=${shipPresent}/${selected.length}, missing_raw=${selected.length - rawPresent}`);
    if (opts.qaSheet) writeQaSheet(manifest.items);
    return;
  }

  mkdirSync(rawDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });

  let quotaStopped = false;
  const failures = [];
  if (!opts.processOnly) {
    const auth = checkGflowAuth(gflowBin);
    if (!auth.ok) {
      console.error("[error] gflow is not signed in to the Flow app.");
      console.error(`[error] Detail: ${auth.detail}`);
      console.error(`[error] Fix:    "${gflowBin}" auth login --profile ${profile}`);
      console.error("[error] Or run with --process-only after populating assets/journal-raw/.");
      process.exit(2);
    }
    const toGen = selected.filter((item) => opts.force || !findRawFile(item.stem));
    console.log(`[generate] ${toGen.length} raw image(s) to generate (${selected.length - toGen.length} already present).`);
    for (const [idx, item] of toGen.entries()) {
      const requestedOut = path.join(rawDir, `${item.stem}.png`);
      console.log(`[generate] (${idx + 1}/${toGen.length}) ${item.stem}...`);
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
        "--json",
      ];
      if (project) args.push("--project", project);
      args.push(item.prompt);
      const res = spawnSync(gflowBin, args, { encoding: "utf8" });
      const combined = `${res.stdout ?? ""}\n${res.stderr ?? ""}`.trim();
      const produced = res.status === 0 ? findRawFile(item.stem) : null;
      if (res.status !== 0 || !produced) {
        if (QUOTA_OR_THROTTLE_RE.test(combined)) {
          console.error(`[generate] STOP quota/rate-limit hit on ${item.stem} (exit ${res.status}): ${combined.slice(0, 400)}`);
          console.error("[generate] Saved progress is intact; rerun the same command after the 24h quota reset to resume.");
          quotaStopped = true;
          failures.push(`${item.stem} (quota/429 stop)`);
          break;
        }
        const msg = res.status !== 0 ? `exit code ${res.status}` : "no raw output file written";
        console.error(`[generate] WARN failed ${item.stem}: ${msg} — ${combined.slice(0, 260)}`);
        failures.push(`${item.stem} (${msg})`);
      }
      if (idx + 1 < toGen.length && maxJitterMs > 0) {
        const waitMs = Math.round(minJitterMs + Math.random() * (maxJitterMs - minJitterMs));
        sleepMs(waitMs);
      }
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

  if (opts.qaSheet) {
    writeQaSheet(manifest.items);
  }

  console.log(
    `[done] converted=${converted}, up_to_date=${skipped}, missing_raw=${missingRaw}, generation_failed=${failures.length}, shipped_total=${(totalBytes / 1024 / 1024).toFixed(2)} MB${quotaStopped ? " (stopped early on quota/429)" : ""}`,
  );
  if (quotaStopped) {
    process.exitCode = 42;
  } else if (failures.length > 0 || (missingRaw > 0 && !opts.processOnly)) {
    process.exitCode = 1;
  }
}

main();
