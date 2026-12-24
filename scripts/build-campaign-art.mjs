import path from "node:path";
import { fileURLToPath } from "node:url";
import { findRawFile, loadManifest, parseArtArgs, runArtBuild } from "./lib/art-pipeline.mjs";

/**
 * Campaign patient art: 28 patient cards plus portraits, dream entries and the town.
 *
 * Modes:
 *   --dry-run       Validate the manifest & print commands/status.
 *   --process-only  Skip gflow; convert existing raw files in assets/campaign-raw/ into WebPs.
 *   (default)       Generate missing raw images via gflow image t2i, then encode WebPs.
 *
 * Flags: run with `--help` for the shared pipeline options.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = path.join(root, "assets", "campaign-raw");

const PATIENT_CARD = /^(?:bmem|dmem)_(?:mariam|kamal)_[0-3]$|^(?:fear|ally|enemy|loc)_(?:mariam|kamal)(?:_[a-z]+)?$/;
const STORY_ART = /^(?:portrait|entry)_(?:banisher|mariam|kamal)$|^town_night$/;

function validateCampaignItem(item) {
  const folder = PATIENT_CARD.test(item.stem) ? "cards" : STORY_ART.test(item.stem) ? "campaign" : null;
  if (!folder) throw new Error(`Refusing non-campaign stem: ${item.stem}`);
  const expected = `src/assets/${folder}/${item.stem}.webp`;
  if (item.outFile !== expected) {
    throw new Error(`Unexpected outFile for ${item.stem}: ${item.outFile} (expected ${expected})`);
  }
  const [w, h] = item.aspect === "3:4" ? [3, 4] : item.aspect === "16:9" ? [16, 9] : [0, 0];
  if (!w || item.outWidth * h !== item.outHeight * w) {
    throw new Error(`Size does not match aspect for ${item.stem}: ${item.outWidth}x${item.outHeight}`);
  }
}

const opts = parseArtArgs(process.argv.slice(2), "build-campaign-art.mjs");
const manifest = loadManifest(path.join(rawDir, "batch.json"), validateCampaignItem);

const result = runArtBuild({
  root,
  rawDir,
  outDir: path.join(root, "src", "assets", "campaign"),
  manifest,
  opts,
  label: "Campaign",
  stemNoun: "campaign",
  findRaw: (stem) => findRawFile(rawDir, stem, { altSuffix: true }),
});

if (!result.dryRun && (result.missingRaw > 0 || result.generationFailures.length > 0)) {
  process.exitCode = 1;
}
