/**
 * Paints flat, measurable reference views of one thing with gflow (Nano Banana): one view per file, each made
 * from the front view, so they show the same object. Images use the daily quota, not credits.
 *
 *   node scripts/reference-views.mjs <name> "<what it is, in words>" --height <metres> [--from <picture>]
 *        [--views front,side,back,top,three-quarter] [--person] [--page "<colour>"] [--solid]
 *   node scripts/reference-views.mjs <name> --views <view>[,<view>]
 *        Paints these again from the saved front, with the words and options of the first run.
 *
 * Writes docs/campaign/reference/views/<name>/: the pictures, and views.json with every prompt. `--from` starts
 * from a picture that shows only the thing, and keeps a copy; without it the front is painted from the words
 * alone. `--person` asks for an A-pose with empty hands. `--page` names another background than white: for
 * something white, name a colour it does not have, such as "light green", or it cannot be measured.
 *
 * Only what gflow reports as painted is saved, and nothing when the front fails, because the others are made
 * from it. A picture that is replaced moves to the folder this names, which also holds gflow's own words.
 * Ends with compare-views.py, which says whether the views agree; `--solid` is passed on to it.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { positionals: [name, words], values } = parseArgs({
  allowPositionals: true,
  options: {
    height: { type: "string" }, from: { type: "string" }, views: { type: "string", default: "front,side,back,top,three-quarter" },
    person: { type: "boolean" }, page: { type: "string" }, solid: { type: "boolean" },
  },
});
const stop = (message) => {
  console.error(message);
  process.exit(1);
};

/** What tells a view apart, in terms of the picture; "side" alone gives a three-quarter view. */
const FACING = {
  front: "Seen square-on from the front.",
  side: "Seen square-on from the side, turned exactly 90 degrees: its front points to the left edge of the picture and nothing of its front face is visible.",
  back: "Seen square-on from behind, turned exactly 180 degrees.",
  top: "Seen straight down from above: its front points to the bottom edge of the picture, and nothing of its upright faces is visible.",
  "three-quarter": "Seen from its front left corner and slightly above.",
};
if (!/^[a-z0-9-]+$/.test(name ?? "")) stop('Usage: node scripts/reference-views.mjs <name> "<what it is>" --height <metres> [--from <picture>] [--views ...] [--person] [--page "<colour>"] [--solid]');
const strange = values.views.split(",").filter((view) => !FACING[view]);
if (strange.length) stop(`Unknown view: ${strange}. Known: ${Object.keys(FACING)}`);
/** The front comes first, because the others are made from it. */
const views = Object.keys(FACING).filter((view) => values.views.split(",").includes(view));
const fresh = views[0] === "front";

const folder = path.join(root, "docs/campaign/reference/views", name);
const file = (view) => path.join(folder, `${view}.jpg`);
const record = path.join(folder, "views.json");
const known = existsSync(record) ? JSON.parse(readFileSync(record, "utf8")) : undefined;
if (fresh && (!words || !(Number(values.height) > 0))) stop("A new front needs the words and --height.");
if (values.from && !existsSync(values.from)) stop(`No picture at ${values.from}.`);
if (!fresh) {
  if (!known || !existsSync(file("front"))) stop(`${name} has no front yet, and the other views are made from it. Add front to --views.`);
  const changed = [words && "the words", ...["height", "from", "person", "page", "solid"].filter((key) => values[key] !== undefined).map((key) => `--${key}`)].filter(Boolean);
  if (changed.length) stop(`A repaint keeps what the front was painted with, so leave out ${changed.join(", ")}. To change it, paint the whole set again.`);
}
const { thing, height, person, page, solid } = fresh
  ? { thing: words, height: Number(values.height), person: values.person ?? false, page: values.page ?? "white", solid: values.solid ?? false }
  : { person: false, page: "white", solid: false, ...known };

const flat = "Perfectly flat technical elevation: orthographic, no perspective, no foreshortening, parallel lines stay parallel.";
const text = (view) => [
  `${view === "three-quarter" ? "Three-quarter" : `Orthographic ${view}`} view of ${thing}.`, FACING[view], ...(view === "three-quarter" ? [] : [flat]),
  ...(view === "front" ? [] : ["The same object as in the reference image, with the same parts, sizes and colours; add no part that the reference does not have."]),
  ...(person ? ["Standing in a wide A-pose: both arms straight and lifted 35 degrees out to the sides, hands open and empty, far from the hips and level with them; legs straight, feet right under the hips and pointing forward."] : []),
  `Plain ${page} background, one even colour to every edge, flat colours, no shadows. One single subject, centred, nothing cropped. No text, no letters, no numbers, no arrows, no logos, no watermark.`,
].join(" ");

// ---------- Painting ----------

const source = values.from && `source${path.extname(values.from).toLowerCase()}`;
const { project } = JSON.parse(readFileSync(path.join(root, "docs/campaign/reference/references.json"), "utf8"));
const out = mkdtempSync(path.join(tmpdir(), "reference-views-"));
const prompts = views.map((view) => ({
  text: text(view), aspect_ratio: person && view !== "top" ? "3:4" : "1:1", model: "nano2", output_filename: view,
  ...(view === "front" ? values.from && { ref: path.resolve(values.from) } : { ref: fresh ? "batch:0" : file("front") }),
}));
const config = path.join(out, "views.json");
writeFileSync(config, JSON.stringify({ project, prompts }, null, 2));
console.log(`Painting ${views.join(", ")}: about half a minute each.`);
// A wide terminal keeps each row of gflow's table on one line.
const run = spawnSync(process.env.GFLOW_BIN ?? "gflow", ["run", "--config", config, "--output-dir", out],
  { encoding: "utf8", env: { ...process.env, GFLOW_CLI_UPDATE_CHECK: "0", PYTHONIOENCODING: "utf-8", COLUMNS: "600" } });
if (run.error) throw run.error;
const said = `${run.stdout}\n${run.stderr}`.trim();
writeFileSync(path.join(out, "gflow.log"), `${said}\n`);
const rows = new Map(said.split("\n").map((line) => line.split(/[│|]/).map((cell) => cell.trim()))
  .filter((cells) => /^\d+$/.test(cells[1] ?? "") && cells.length > 5).map((cells) => [views[Number(cells[1])], { status: cells.at(-3), detail: cells.at(-2) }]));

const picture = (view) => {
  const found = readdirSync(out).find((entry) => entry.startsWith(`${view}_0.`));
  return found && path.join(out, found);
};
/** Why a view cannot be used, or nothing when it can. */
const trouble = (view) => {
  const { status = run.status === 0 ? "OK" : "FAIL", detail = "gflow stopped before it got here" } = rows.get(view) ?? {};
  if (status !== "OK" || !picture(view)) return detail;
  const from = view === "front" ? values.from : fresh ? picture("front") : file("front");
  if (from && readFileSync(from).equals(readFileSync(picture(view)))) return "it is the reference picture itself, not a new view";
  if (detail.includes("Warning:")) console.log(`${view}: ${detail.slice(detail.indexOf("Warning:"))}`);
  return undefined;
};
const failed = views.map((view) => [view, trouble(view)]).filter(([, why]) => why);
const lost = failed.some(([view]) => view === "front");
const painted = lost ? [] : views.filter((view) => !failed.some(([other]) => other === view));

// ---------- Saving ----------

const again = (list) => `node scripts/reference-views.mjs ${name} --views ${list.join(",")}`;
if (painted.length) {
  mkdirSync(path.join(out, "replaced"));
  mkdirSync(folder, { recursive: true });
  const replaced = painted.filter((view) => existsSync(file(view)));
  for (const view of replaced) copyFileSync(file(view), path.join(out, "replaced", `${view}.jpg`));
  const newFront = painted.includes("front");
  // Before the views, because the source may be one of them.
  if (newFront && source && path.resolve(values.from) !== path.join(folder, source)) {
    if (existsSync(path.join(folder, source))) {
      copyFileSync(path.join(folder, source), path.join(out, "replaced", source));
      replaced.push("source");
    }
    copyFileSync(values.from, path.join(folder, source));
  }
  for (const view of painted) copyFileSync(picture(view), file(view));
  const kept = Object.entries(known?.views ?? {}).filter(([view]) => !painted.includes(view))
    .map(([view, entry]) => [view, newFront ? { ...entry, from: "an older front.jpg" } : entry]);
  const added = painted.map((view) => [view, { from: view === "front" ? source ?? "words" : "front.jpg", prompt: text(view) }]);
  const all = Object.fromEntries([...kept, ...added]);
  writeFileSync(record, `${JSON.stringify({ thing, height, person, page, solid, project, model: "nano2", views: all }, null, 2)}\n`);
  console.log(`Saved ${painted.join(", ")} in ${path.relative(root, folder)}`);
  if (replaced.length) console.log(`The older ${replaced.join(", ")} moved to ${path.join(out, "replaced")}`);
  const old = Object.keys(all).filter((view) => all[view].from === "an older front.jpg");
  if (old.length) console.log(`Still made from the older front: ${old.join(", ")}. Paint them again: ${again(old)}`);
}
if (failed.length) {
  const rest = failed.map(([view]) => view);
  const whole = process.argv.slice(2).map((word) => (/^[\w./:\\,-]+$/.test(word) ? word : JSON.stringify(word))).join(" ");
  stop([`Not painted (gflow exit ${run.status}):`, ...failed.map(([view, why]) => `  ${view}: ${why}`),
    ...(rows.size ? [] : ["gflow said:", ...said.split("\n").slice(-8).map((line) => `  ${line}`)]),
    ...(lost ? ["Nothing is saved, because the other views are made from the front."] : []),
    `To finish: ${lost ? `node scripts/reference-views.mjs ${whole}` : again(rest)}`, `gflow's files: ${out}`].join("\n"));
}

const have = ["front", "side", "back", "top"].filter((view) => existsSync(file(view)));
if (have.includes("side") && have.length > 2) {
  const check = spawnSync("python", [path.join(root, "scripts/compare-views.py"), "set", ...have.flatMap((view) => [`--${view}`, file(view)]), "--height", String(height), ...(solid ? ["--solid"] : [])], { stdio: "inherit" });
  process.exitCode = check.status ?? 1;
}
