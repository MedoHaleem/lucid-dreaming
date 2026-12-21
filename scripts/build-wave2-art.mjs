import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  findRawFile,
  loadManifest,
  parseArtArgs,
  runArtBuild,
  validateCardItem,
} from "./lib/art-pipeline.mjs";

/**
 * Reproducible Wave 2 ("Architects of the Liminal") card art generator & WebP packager.
 *
 * Modes:
 *   --dry-run       Validate the 40-card manifest & print commands/status.
 *   --process-only  Skip gflow; convert existing raw files in assets/wave2-raw/ into exact WebPs.
 *   (default)       Generate missing raw images via gflow image t2i, then encode WebPs.
 *
 * Flags: run with `--help` for the shared pipeline options
 * (--only, --limit, --force, --profile, --model, --quality, --jitter, --gflow-bin, --project, --python-bin).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = path.join(root, "assets", "wave2-raw");
const manifestPath = path.join(rawDir, "batch.json");
const outDir = path.join(root, "src", "assets", "cards");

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

const opts = parseArtArgs(process.argv.slice(2), "build-wave2-art.mjs");
const manifest = loadManifest(manifestPath, (item) =>
  validateCardItem(item, WAVE2_STEM_ALLOWLIST, "Refusing non-Wave-2 stem"),
);

const result = runArtBuild({
  root,
  rawDir,
  outDir,
  manifest,
  opts,
  label: "Wave 2",
  stemNoun: "Wave 2",
  findRaw: (stem) => findRawFile(rawDir, stem, { altSuffix: true }),
  requireAuth: false,
  printDryRunDetails: (ctx) => {
    console.log(`[dry-run] Encoding: WebP RGB quality=${ctx.quality} method=${ctx.method}`);
    console.log(
      `[dry-run] gflow: bin="${ctx.gflowBin}" model=${ctx.model} profile=${ctx.profile} project=${ctx.project ?? "(scratch)"} jitter=${ctx.jitterSpec}s`,
    );
  },
});

if (!result.dryRun && (result.missingRaw > 0 || result.generationFailures.length > 0)) {
  process.exitCode = 1;
}
