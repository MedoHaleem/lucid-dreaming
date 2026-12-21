import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  findRawFile,
  findUntrackedOutputs,
  loadManifest,
  parseArtArgs,
  runArtBuild,
  validateCardItem,
} from "./lib/art-pipeline.mjs";

/**
 * Reproducible expansion card art generator & WebP packager for
 * "Shadows of the Subconscious".
 *
 * Modes:
 *   --dry-run       Validate manifest, check base-card collision safety, print all 36 commands & status.
 *   --process-only  Skip gflow; convert existing raw JPG/PNG/WebP files in assets/expansion-raw/ into
 *                   exact-size WebPs under src/assets/cards/ using Python/Pillow.
 *   (default)       Check gflow auth status, generate missing raw images via gflow image t2i,
 *                   then encode exact-size WebPs under src/assets/cards/.
 *
 * Flags: run with `--help` for the shared pipeline options
 * (--only, --limit, --force, --profile, --model, --quality, --jitter, --gflow-bin, --project, --python-bin).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = path.join(root, "assets", "expansion-raw");
const manifestPath = path.join(rawDir, "batch.json");
const outDir = path.join(root, "src", "assets", "cards");

const EXPANSION_STEM_ALLOWLIST = new Set([
  "enemy_critic", "enemy_landlord", "enemy_cynic", "enemy_collector",
  "ally_sibling", "ally_therapist", "ally_teacher", "ally_blanket",
  "loc_court", "loc_subway", "loc_attic", "loc_library", "loc_campfire", "loc_rooftop", "loc_mirror",
  "bmem_10", "bmem_11", "bmem_12", "bmem_13", "bmem_14",
  "dmem_10", "dmem_11", "dmem_12", "dmem_13", "dmem_14",
  "terror_paralysis", "terror_falling", "terror_awakening", "terror_teeth",
  "fear_void", "fear_doppel", "fear_clock", "fear_warden",
  "dial_lucidity", "back_exp_vision", "back_exp_location",
]);

const opts = parseArtArgs(process.argv.slice(2), "build-expansion-art.mjs");
const manifest = loadManifest(manifestPath, (item) =>
  validateCardItem(
    item,
    EXPANSION_STEM_ALLOWLIST,
    "Refusing non-expansion stem (possible base card collision)",
  ),
);
const allowedStems = new Set(manifest.items.map((item) => item.stem));
const baseCardsUntouched = findUntrackedOutputs(outDir, allowedStems);

const result = runArtBuild({
  root,
  rawDir,
  outDir,
  manifest,
  opts,
  label: "Expansion",
  stemNoun: "expansion",
  findRaw: (stem) => findRawFile(rawDir, stem, { altSuffix: true }),
  printDryRunDetails: (ctx) => {
    const portraitCount = ctx.selected.filter((item) => item.aspect === "3:4").length;
    const landscapeCount = ctx.selected.filter((item) => item.aspect === "16:9").length;
    const estTotalMB = ((portraitCount * 66 + landscapeCount * 70) / 1024).toFixed(2);
    console.log(
      `[dry-run] Manifest layout: ${portraitCount} portrait 3:4 -> 384x512, ${landscapeCount} landscape 16:9 -> 576x324`,
    );
    console.log(
      `[dry-run] Base card safety: ${baseCardsUntouched.length} existing base WebPs untouched, 0 collisions`,
    );
    console.log(
      `[dry-run] Encoding: WebP RGB quality=${ctx.quality} method=${ctx.method} (est. ~${estTotalMB} MB total for selected assets)`,
    );
    console.log(
      `[dry-run] gflow: bin="${ctx.gflowBin}" model=${ctx.model} profile=${ctx.profile} project=${ctx.project ?? "(scratch)"} jitter=${ctx.jitterSpec}s`,
    );
  },
  postDryRun: (ctx) => {
    if (
      ctx.selected.length - ctx.rawPresent > 0 &&
      ctx.manifest.authBlocker?.status === "blocked_needs_user_login"
    ) {
      console.log(
        `[dry-run] Note: live gflow generation requires user login -> gflow auth login --profile ${ctx.profile}`,
      );
    }
  },
});

if (!result.dryRun && (result.missingRaw > 0 || result.generationFailures.length > 0)) {
  process.exitCode = 1;
}
