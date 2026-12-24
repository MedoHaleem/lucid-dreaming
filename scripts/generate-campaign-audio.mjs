import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Makes the campaign's raw music with Google Flow Music (`fmusic`).
 * Prompts live in assets/music-raw/campaign/tracks.json; every take lands in
 * assets/music-raw/campaign/<key>/ as WAV plus its JSON. Keys that already have
 * a take are skipped; the WAVs are not in git, so for those that are missing
 * here it prints where Flow Music keeps them. With several takes of one track,
 * `"take": "<part of the file name>"` in tracks.json picks one.
 * `node scripts/build-campaign-music.mjs` then cuts and encodes them.
 *
 *   --only a,b     just these keys
 *   --again        make another take even if one exists
 *   --dry-run      list what would be made
 */

const rawDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "music-raw", "campaign");
const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const again = args.includes("--again");
const fmusic = process.env.FMUSIC_PATH || "fmusic";
const AT_ONCE = 3;

const { items } = JSON.parse(readFileSync(path.join(rawDir, "tracks.json"), "utf8"));
const byKey = new Map(items.map((item) => [item.key, item]));

const takes = (key) => {
  const dir = path.join(rawDir, key);
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".json")).sort() : [];
};
const clipId = (key) => {
  const { take } = byKey.get(key);
  const names = takes(key);
  const name = names.find((file) => take && file.includes(take)) ?? names[0];
  return JSON.parse(readFileSync(path.join(rawDir, key, name), "utf8")).id;
};

function run(argv) {
  return new Promise((resolve) => {
    const child = spawn(fmusic, argv, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (part) => (out += part));
    child.stderr.on("data", (part) => (err += part));
    child.on("error", (error) => resolve({ ok: false, why: String(error) }));
    child.on("close", () => {
      try {
        const answer = JSON.parse(out);
        const clips = answer.data?.clips ?? [];
        resolve({ ok: answer.status === "ok" && clips.length > 0, clips, why: answer.data?.message ?? answer.error ?? err });
      } catch {
        resolve({ ok: false, why: (err || out).slice(-400) });
      }
    });
  });
}

async function make(item) {
  const dir = path.join(rawDir, item.key);
  mkdirSync(dir, { recursive: true });
  const common = ["--format", "wav", "--timeout", "420", "-o", dir];
  const argv = item.from
    ? ["--json", "edit", "cover", clipId(item.from), "-i", item.prompt, "--strength", String(item.strength), ...common]
    : ["--json", "generate", item.prompt, "--instrumental", ...common];
  const { ok, clips, why } = await run(argv);
  console.log(ok ? `made    ${item.key}: ${clips.map((clip) => `${clip.title} (${Math.round(clip.duration_s)} s)`).join(", ")}` : `FAILED  ${item.key}: ${why}`);
  // `fmusic` stores a JSON per clip itself; keep one here if it did not.
  for (const clip of clips ?? []) {
    if (!takes(item.key).some((name) => name.includes(clip.id.slice(0, 8)))) {
      writeFileSync(path.join(dir, `${clip.id.slice(0, 8)}.json`), JSON.stringify(clip, null, 2));
    }
  }
  return ok;
}

/** Takes that were made before, on a computer that kept the recording. */
const missing = items
  .filter((item) => !only || only.includes(item.key))
  .flatMap(({ key }) => takes(key).map((name) => [key, name]))
  .filter(([key, name]) => !existsSync(path.join(rawDir, key, name.replace(/json$/, "wav"))));
if (missing.length > 0) {
  console.log("These recordings are not on this computer. Save each one under the name given:");
  for (const [key, name] of missing) {
    const { wav_url: from } = JSON.parse(readFileSync(path.join(rawDir, key, name), "utf8"));
    console.log(`  ${path.join(rawDir, key, name.replace(/json$/, "wav"))}\n    from ${from ?? "Flow Music, which left no address"}`);
  }
  process.exitCode = 1;
}

const wanted = items.filter((item) => (!only || only.includes(item.key)) && (again || takes(item.key).length === 0));
if (args.includes("--dry-run")) {
  for (const { key, from } of wanted) console.log(`${key}${from ? ` (cover of ${from})` : ""}`);
} else {
  // Covers need the track they are made from, so they wait for the first round.
  let failed = 0;
  for (const round of [wanted.filter((item) => !item.from), wanted.filter((item) => item.from)]) {
    const queue = [...round];
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let item = queue.shift(); item; item = queue.shift()) if (!(await make(item))) failed++;
      }),
    );
  }
  if (failed) process.exitCode = 1;
}
