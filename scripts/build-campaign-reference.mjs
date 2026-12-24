/**
 * Paints the campaign's concept art and model sheets with gflow (Nano Banana),
 * from the prompts in docs/campaign/reference/references.json. These guide the
 * modelling. Two are also raw art for the game: copy `portrait-banisher` and
 * `town-night` to assets/campaign-raw/ and run build-campaign-art.mjs --process-only.
 * Every item needs a reference file of its own; gflow turns a reused one down.
 *
 *   node scripts/build-campaign-reference.mjs            paints what is missing
 *   node scripts/build-campaign-reference.mjs name …     paints these again
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const folder = path.join(root, "docs", "campaign", "reference");
const { model, project, items } = JSON.parse(readFileSync(path.join(folder, "references.json"), "utf8"));
const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !items.some((item) => item.name === name));
if (unknown.length) {
  console.error(`Unknown: ${unknown.join(", ")}. Known: ${items.map((item) => item.name).join(", ")}`);
  process.exit(1);
}

let failed = 0;
for (const { name, aspect, ref, prompt } of items) {
  const file = path.join(folder, `${name}.png`);
  if (wanted.length ? !wanted.includes(name) : existsSync(file)) continue;
  const out = mkdtempSync(path.join(tmpdir(), "campaign-reference-"));
  const started = Date.now();
  const { status, stderr, stdout } = spawnSync(
    process.env.GFLOW_BIN ?? "gflow",
    ["image", "i2i", prompt, "--ref", path.join(root, ref), "--model", model, "--aspect", aspect, "--project", project, "--out", out],
    { encoding: "utf8", env: { ...process.env, GFLOW_CLI_UPDATE_CHECK: "0", PYTHONIOENCODING: "utf-8" } },
  );
  const picture = readdirSync(out).find((entry) => /\.(png|jpe?g|webp)$/i.test(entry));
  if (status === 0 && picture) {
    copyFileSync(path.join(out, picture), file);
    console.log(`✓ ${name} (${Math.round((Date.now() - started) / 1000)} s)`);
  } else {
    failed += 1;
    console.error(`✗ ${name}: exit ${status}\n${(stderr || stdout).trim().split("\n").slice(-6).join("\n")}`);
  }
  rmSync(out, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
