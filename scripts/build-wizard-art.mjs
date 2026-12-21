import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  findRawFile,
  findUntrackedOutputs,
  loadManifest,
  parseArtArgs,
  runArtBuild,
} from "./lib/art-pipeline.mjs";

/**
 * Reproducible setup-wizard art generator & WebP packager for
 * Shadows of the Subconscious.
 *
 * Modes:
 *   --dry-run       Validate manifest, check base-backdrop safety, print all 7 commands & status.
 *   --process-only  Skip gflow; convert existing raw JPG/PNG/WebP files in assets/wizard-raw/ into
 *                   1280x720 WebPs under src/assets/backgrounds/ using Python/Pillow.
 *   (default)       Check gflow auth status, generate missing raw images via gflow image t2i,
 *                   then encode 1280x720 WebPs under src/assets/backgrounds/.
 *
 * Flags: run with `--help` for the shared pipeline options
 * (--only, --limit, --force, --profile, --model, --quality, --jitter, --gflow-bin, --project, --python-bin).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = path.join(root, "assets", "wizard-raw");
const manifestPath = path.join(rawDir, "batch.json");
const outDir = path.join(root, "src", "assets", "backgrounds");
const BASE_BACKDROP_STEMS = new Set(["bg_bright", "bg_dark", "bg_neutral"]);
const TARGET_WIDTH = 1280;
const TARGET_HEIGHT = 720;

function validateWizardItem(item) {
  if (!item.stem.startsWith("wizard_")) {
    throw new Error(`Refusing non-wizard stem: ${item.stem}`);
  }
  if (BASE_BACKDROP_STEMS.has(item.stem)) {
    throw new Error(`Refusing base-backdrop collision: ${item.stem}`);
  }
  const expectedOut = `src/assets/backgrounds/${item.stem}.webp`;
  if (item.outFile !== expectedOut) {
    throw new Error(`Unexpected outFile for ${item.stem}: ${item.outFile} (expected ${expectedOut})`);
  }
  if (item.aspect !== "16:9") {
    throw new Error(`Unsupported aspect ratio for ${item.stem}: ${item.aspect}`);
  }
  if (item.outWidth !== TARGET_WIDTH || item.outHeight !== TARGET_HEIGHT) {
    throw new Error(
      `Output dimensions mismatch for ${item.stem}: ${item.outWidth}x${item.outHeight} (expected ${TARGET_WIDTH}x${TARGET_HEIGHT})`,
    );
  }
}

const opts = parseArtArgs(process.argv.slice(2), "build-wizard-art.mjs");
const manifest = loadManifest(manifestPath, validateWizardItem);
const allowedStems = new Set(manifest.items.map((item) => item.stem));
const untouchedBackdrops = findUntrackedOutputs(
  outDir,
  new Set([...BASE_BACKDROP_STEMS, ...allowedStems]),
);

const result = runArtBuild({
  root,
  rawDir,
  outDir,
  manifest,
  opts,
  label: "Wizard art",
  stemNoun: "wizard",
  findRaw: (stem) => findRawFile(rawDir, stem),
  printDryRunDetails: (ctx) => {
    console.log(
      `[dry-run] Base backdrops: ${BASE_BACKDROP_STEMS.size} existing base WebPs preserved, ${untouchedBackdrops.length} other backdrop(s) untouched`,
    );
    console.log(`[dry-run] Encoding: WebP RGB quality=${ctx.quality} method=${ctx.method}`);
    console.log(
      `[dry-run] gflow: bin="${ctx.gflowBin}" model=${ctx.model} profile=${ctx.profile} project=${ctx.project ?? "(scratch)"} jitter=${ctx.jitterSpec}s`,
    );
  },
});

if (!result.dryRun && (result.missingRaw > 0 || result.generationFailures.length > 0)) {
  process.exitCode = 1;
}
