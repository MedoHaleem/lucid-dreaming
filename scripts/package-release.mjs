import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

/**
 * Turns dist/index.html into a double-click playable release:
 *
 *   release/Lucid-Dreaming/index.html   (self-contained, no server needed)
 *   release/Lucid-Dreaming/media/       (optional copies of embedded art/music/font)
 *   release/Lucid-Dreaming/README.txt
 *   release/Lucid-Dreaming.zip          (index.html + README.txt + media/)
 *
 * Flags:
 *   --single        also emit release/Lucid-Dreaming.html (one standalone HTML
 *                   with all art and music embedded)
 *   --single-only   emit only that standalone HTML file (skip media/, README and zip)
 *   --single-html   alias for --single
 *
 * Runs automatically at the end of `npm run build`, `npm run build:single` and
 * `npm run build:single-only`. Uses only Node built-ins and no external zip
 * tool, so the build works on Windows, macOS and Linux.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distFile = path.join(root, "dist", "index.html");
const releaseDir = path.join(root, "release");
const releaseName = "Lucid-Dreaming";
const stageDir = path.join(releaseDir, releaseName);
const zipFile = path.join(releaseDir, `${releaseName}.zip`);
const packageJson = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const cliArgs = process.argv.slice(2);
const allowedFlags = new Set(["--single", "--single-html", "--single-only", "--help", "-h"]);
const unknownFlags = cliArgs.filter((arg) => !allowedFlags.has(arg));
if (unknownFlags.length > 0) {
  console.error(`Unknown flag(s): ${unknownFlags.join(" ")}`);
  console.error("Usage: node scripts/package-release.mjs [--single | --single-only]");
  process.exit(1);
}
if (cliArgs.includes("--help") || cliArgs.includes("-h")) {
  console.log("Usage: node scripts/package-release.mjs [--single | --single-only]");
  console.log("  --single       standard release + release/Lucid-Dreaming.html (one embedded HTML file)");
  console.log("  --single-only  only release/Lucid-Dreaming.html (no media/, README.txt or zip)");
  process.exit(0);
}
const singleOnly = cliArgs.includes("--single-only");
const wantSingle = singleOnly || cliArgs.includes("--single") || cliArgs.includes("--single-html");

function fail(message) {
  console.error(`\nBuild packaging failed: ${message}`);
  process.exit(1);
}

function listFiles(directory, prefix = "") {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...listFiles(path.join(directory, entry.name), relative));
    else files.push(relative);
  }
  return files;
}

if (!existsSync(distFile)) fail("dist/index.html is missing; run `vite build` first.");

const html = readFileSync(distFile);
const version = String(packageJson.version ?? "0.0.0");

// ── Guard: the built page must not depend on any sibling file or remote URL. ──
const htmlText = html.toString("utf8");
const inlineCss = [...htmlText.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
  .map((match) => match[1])
  .join("\n");
const markupOnly = htmlText
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "<script></script>")
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "<style></style>");
const externalRefs = [...markupOnly.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)]
  .map((match) => match[1])
  .filter((value) => !value.startsWith("data:") && !value.startsWith("#") && !value.startsWith("blob:"));
if (externalRefs.length > 0) {
  fail(`the page still has external src/href references: ${externalRefs.slice(0, 5).join(", ")}`);
}
// Inline SVG data URIs legitimately contain nested fragment references such
// as `filter="url(%23grain)"`. Strip complete data: URLs first so only real
// external file requests are reported.
const cssWithoutDataUris = inlineCss.replace(
  /url\(\s*["']?data:[^)]*\)/gi,
  "url(data:embedded)",
);
const externalCssUrls = [...cssWithoutDataUris.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)]
  .map((match) => match[1].trim())
  .filter((value) => !value.startsWith("data:") && !value.startsWith("#"));
if (externalCssUrls.length > 0) {
  fail(`the inlined CSS still requests external files: ${externalCssUrls.slice(0, 5).join(", ")}`);
}
if (/https?:\/\//i.test(htmlText)) fail("the page still contains an http(s) URL");
if (!/<script[^>]*type=["']module["'][^>]*>/i.test(htmlText)) fail("the inlined game module is missing");
if (!/<style[^>]*>/i.test(htmlText)) fail("the inlined stylesheet is missing");
// One character outside Latin-1 makes the browser keep the whole script, media included, at two bytes a character.
const wide = [...htmlText.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1].match(/[^\x00-\xff]/)?.[0]).find(Boolean);
if (wide) fail(`the game module contains "${wide}", which doubles its size in memory; see narrowScript in vite.config.ts`);

const embeddedImages = (htmlText.match(/data:image\/webp/g) ?? []).length;
const embeddedAudio = (htmlText.match(/data:audio\/[a-z0-9.+-]+/gi) ?? []).length;
const embeddedVideos = (htmlText.match(/data:video\/webm/gi) ?? []).length;
const embeddedFonts = (htmlText.match(/data:font\/woff2/gi) ?? []).length;

// ── Guard: every media file in src/assets is embedded, byte for byte. ────────
const assetsDir = path.join(root, "src", "assets");
const embeddedMedia = new Set(
  [...htmlText.matchAll(/data:(?:image\/webp|audio\/[a-z0-9.+-]+|video\/webm|font\/woff2);base64,([a-z0-9+/=]+)/gi)].map(
    (match) => match[1],
  ),
);
const sourceMedia = listFiles(assetsDir).filter((file) => /\.(?:webp|mp3|ogg|webm|woff2)$/i.test(file));
if (sourceMedia.length === 0) fail("src/assets holds no media files");
const notEmbedded = sourceMedia.filter(
  (file) => !embeddedMedia.has(readFileSync(path.join(assetsDir, file)).toString("base64")),
);
if (notEmbedded.length > 0) {
  fail(
    `${notEmbedded.length} of ${sourceMedia.length} media files in src/assets are not embedded in dist/index.html: ${notEmbedded.slice(0, 5).join(", ")}${notEmbedded.length > 5 ? ", …" : ""}`,
  );
}

// ── Guard: validate embedded studio asset manifest & budgets in src/assets/studio/. ──
const studioSourceDir = path.join(root, "src", "assets", "studio");
const manifestFile = path.join(studioSourceDir, "manifest.json");
if (!existsSync(manifestFile)) {
  fail("src/assets/studio/manifest.json is missing; run `npm run build:studio-assets` first.");
} else {
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  if (manifest.version !== 1) fail(`unexpected manifest version: ${manifest.version}`);
  const checkBudget = (relUrl, maxBytes, label) => {
    const rel = relUrl.replace(/^\.\/assets\//, "").replace(/^\.\//, "");
    const abs = path.join(studioSourceDir, rel);
    if (!existsSync(abs)) fail(`missing studio asset for ${label}: ${relUrl}`);
    const sz = statSync(abs).size;
    if (sz > maxBytes) fail(`${label} exceeds budget (${sz} > ${maxBytes} bytes): ${relUrl}`);
  };
  const loopEntries = Object.entries(manifest.loops ?? {});
  const morphEntries = Object.entries(manifest.morphs ?? {});
  const parallaxEntries = Object.entries(manifest.parallax ?? {});
  const stemEntries = Object.entries(manifest.stems?.tracks ?? {});
  const stingerEntries = Object.entries(manifest.stingers ?? {});
  if (loopEntries.length < 7) fail(`expected >=7 living card loops in manifest, found ${loopEntries.length}`);
  if (morphEntries.length < 3) fail(`expected >=3 morph assets in manifest, found ${morphEntries.length}`);
  if (parallaxEntries.length < 5) fail(`expected >=5 parallax sanctuaries in manifest, found ${parallaxEntries.length}`);
  if (stemEntries.length !== 4) fail(`expected 4 Lyria 4 stems in manifest, found ${stemEntries.length}`);
  if (stingerEntries.length !== 3) fail(`expected 3 waking stingers in manifest, found ${stingerEntries.length}`);

  for (const [k, v] of loopEntries) checkBudget(v.url, 380 * 1024, `loop:${k}`);
  for (const [k, v] of morphEntries) {
    checkBudget(v.url, 320 * 1024, `morph:${k}`);
    if (v.posterUrl) checkBudget(v.posterUrl, 160 * 1024, `morph-poster:${k}`);
  }
  for (const [loc, stack] of parallaxEntries) {
    for (let i = 0; i < (stack.planes ?? []).length; i++) {
      checkBudget(stack.planes[i].url, 160 * 1024, `parallax:${loc}[${i}]`);
    }
  }
  for (const [k, v] of stemEntries) checkBudget(v.url, 2.1 * 1024 * 1024, `stem:${k}`);
  for (const [k, v] of stingerEntries) checkBudget(v.url, 512 * 1024, `stinger:${k}`);
}

// ── Stage the clean release directory. ───────────────────────────────────────
rmSync(releaseDir, { recursive: true, force: true });
mkdirSync(releaseDir, { recursive: true });
const singleFile = path.join(releaseDir, `${releaseName}.html`);

if (wantSingle) {
  copyFileSync(distFile, singleFile);
  if (singleOnly) {
    const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;
    console.log("\nStandalone single HTML ready:");
    console.log(`  release/${releaseName}.html  (${mb(html.length)}, art + music + font embedded — double-click to play)`);
    console.log(
      `  embedded: ${embeddedImages} images, ${embeddedVideos} videos, ${embeddedAudio} audio tracks, ${embeddedFonts} fonts — 0 external asset references`,
    );
    console.log("  share just this one file; no folder, zip or sibling assets are needed.");
    process.exit(0);
  }
}

mkdirSync(stageDir, { recursive: true });
copyFileSync(distFile, path.join(stageDir, "index.html"));

// Optional copies of the same art / music that is embedded in index.html.
// Shipping them in the folder makes the media easy to inspect, while the game
// itself still works if someone deletes media/ and shares only index.html.
const assetTypes = ["cards", "backgrounds", "campaign", "journal", "music", "sfx", "ambience", "fonts"];
for (const type of assetTypes) {
  const source = path.join(assetsDir, type);
  if (!existsSync(source)) continue;
  cpSync(source, path.join(stageDir, "media", type), { recursive: true });
}
if (existsSync(studioSourceDir)) {
  const studioStageDir = path.join(stageDir, "media", "studio");
  cpSync(studioSourceDir, studioStageDir, { recursive: true });
  const releaseManifestPath = path.join(studioStageDir, "manifest.json");
  if (existsSync(releaseManifestPath)) {
    const rewriteUrls = (value) => {
      if (typeof value === "string") return value.replace(/^\.\/assets\//, "./");
      if (Array.isArray(value)) return value.map(rewriteUrls);
      if (value && typeof value === "object") {
        const out = {};
        for (const [k, v] of Object.entries(value)) out[k] = rewriteUrls(v);
        return out;
      }
      return value;
    };
    const manifestJson = JSON.parse(readFileSync(releaseManifestPath, "utf8"));
    writeFileSync(releaseManifestPath, JSON.stringify(rewriteUrls(manifestJson), null, 2) + "\n", "utf8");
  }
}
const mediaFiles = listFiles(path.join(stageDir, "media")).length;

const readme = [
  "LUCID DREAMING",
  "A solo card game about waking with more bright than dark in your memory.",
  "",
  "WHAT'S INSIDE",
  `- index.html: the complete playable game. CSS, JavaScript, ${embeddedImages} images (cards, backdrops, journal stamps, morph posters, parallax layers), ${embeddedVideos} living card/morph WebM videos, ${embeddedAudio} audio tracks (music, ambience, effects) and ${embeddedFonts} fonts (Caveat + Cinzel) are embedded inside this one file.`,
  "- media/: optional copies of the embedded art, studio loops/morphs/parallax/stems and audio, included for inspection or reuse.",
  "- README.txt: this file.",
  "",
  "HOW TO PLAY",
  "1. Unzip this folder (or the Lucid-Dreaming.zip archive).",
  "2. Double-click index.html to open the game in your web browser.",
  "3. No internet connection, install, or web server is needed. Everything needed to play is already inside index.html.",
  "",
  "CONTROLS",
  "- Click or tap cards and buttons. Keyboard: Tab / Shift+Tab moves focus, Enter or Space activates a focused card.",
  "- Before sleeping, rank each bright and dark memory from lightest (1) to heaviest (10). Tap a numbered card to take its number back; drag a numbered card onto another to swap weights, or use Undo.",
  "- Each turn you can use up to three ready abilities, then press End turn.",
  "- Sound starts after your first click (browsers require a gesture before playing audio). Use the Sound button to mute or unmute, and Options to set music, ambience and effects apart; Speed: 1× / 2× shortens presentation beats.",
  "- On a phone, first tap lifts a playable card and floats its full text above your thumb; tap it again to commit. Tap Preview scene end to pin threat arcs and the intent legend.",
  "- Dream journal opens the story so far; press Escape on the board to cancel a target choice when allowed.",
  "",
  "TIPS",
  "- Bright abilities waiting for a move wear a warm gold frame. Used abilities turn sideways and rest.",
  "- Click any face-up card to inspect it at reading size.",
  "- When a target is requested, valid cards glow with a gold ring and everything else dims.",
  "",
  "TROUBLESHOOTING",
  "- If double-clicking opens a text editor, right-click index.html and choose Open with > Chrome, Edge, Firefox, or Safari.",
  "- If you see a ZIP folder instead of the game, extract the archive first and open the extracted folder's index.html.",
  "- If sound is silent, click once on the page, then toggle the Sound button. Headless/remote desktops may not provide audio.",
  "- This is a single-file build. index.html does not need the media folder, the zip, a local server, or any other file beside it.",
  "",
  `Version ${version} — built for offline play.`,
  "",
  "CREDITS",
  "Lucid Dreaming rules and writing: from the original Lucid Dreaming prototype. Art, music and sound effects were generated for this project.",
  "Caveat handwriting font: The Caveat Project Authors, SIL Open Font License 1.1.",
  "Cinzel and Cinzel Decorative fonts: The Cinzel Project Authors, SIL Open Font License 1.1.",
  "The people of the campaign's town were modelled with GeoMeshy. The town is drawn with three.js, whose licence follows.",
  "",
  ...readFileSync(path.join(root, "node_modules", "three", "LICENSE"), "utf8").trim().split(/\r?\n/),
  "",
].join("\r\n");
writeFileSync(path.join(stageDir, "README.txt"), readme, "utf8");

// ── Minimal standards-compliant ZIP writer (deflate, UTF-8 names). ───────────
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) crc = crcTable[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const builtAt = new Date();
const dosTime = (builtAt.getHours() << 11) | (builtAt.getMinutes() << 5) | (builtAt.getSeconds() >> 1);
const dosDate =
  ((Math.max(1980, builtAt.getFullYear()) - 1980) << 9) | ((builtAt.getMonth() + 1) << 5) | builtAt.getDate();

function zipEntry(fileName, data) {
  const name = Buffer.from(fileName, "utf8");
  const compressed = deflateRawSync(data, { level: 9 });
  const checksum = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); // local file header
  local.writeUInt16LE(20, 4); // version needed: 2.0
  local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
  local.writeUInt16LE(8, 8); // deflate
  local.writeUInt16LE(dosTime, 10);
  local.writeUInt16LE(dosDate, 12);
  local.writeUInt32LE(checksum, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28); // extra field length
  return { name, data, compressed, checksum, local: Buffer.concat([local, name]) };
}

const stagedFiles = listFiles(stageDir);
stagedFiles.sort((a, b) => {
  if (a === "index.html") return -1;
  if (b === "index.html") return 1;
  if (a === "README.txt") return -1;
  if (b === "README.txt") return 1;
  return a.localeCompare(b);
});
const entries = stagedFiles.map((fileName) => zipEntry(fileName, readFileSync(path.join(stageDir, fileName))));

const localParts = [];
let localOffset = 0;
for (const entry of entries) {
  entry.offset = localOffset;
  localParts.push(entry.local, entry.compressed);
  localOffset += entry.local.length + entry.compressed.length;
}

const centralParts = [];
for (const entry of entries) {
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); // central directory header signature
  central.writeUInt16LE(20, 4); // version made by
  central.writeUInt16LE(20, 6); // version needed
  central.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
  central.writeUInt16LE(8, 10); // deflate
  central.writeUInt16LE(dosTime, 12);
  central.writeUInt16LE(dosDate, 14);
  central.writeUInt32LE(entry.checksum, 16);
  central.writeUInt32LE(entry.compressed.length, 20);
  central.writeUInt32LE(entry.data.length, 24);
  central.writeUInt16LE(entry.name.length, 28);
  central.writeUInt16LE(0, 30); // extra length
  central.writeUInt16LE(0, 32); // comment length
  central.writeUInt16LE(0, 34); // disk number start
  central.writeUInt16LE(0, 36); // internal attributes
  central.writeUInt32LE(0x81a40000, 38); // external attrs: unix file mode 0644
  central.writeUInt32LE(entry.offset, 42);
  centralParts.push(central, entry.name);
}
const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);

const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0); // end of central directory
eocd.writeUInt16LE(0, 4); // this disk
eocd.writeUInt16LE(0, 6); // central directory disk
eocd.writeUInt16LE(entries.length, 8);
eocd.writeUInt16LE(entries.length, 10);
eocd.writeUInt32LE(centralSize, 12);
eocd.writeUInt32LE(localOffset, 16);
eocd.writeUInt16LE(0, 20); // comment length

const zip = Buffer.concat([...localParts, ...centralParts, eocd]);
writeFileSync(zipFile, zip);

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;
console.log("\nOffline release ready:");
console.log(`  release/${releaseName}/index.html  (${mb(statSync(path.join(stageDir, "index.html")).size)}, single file — all art, video, stems & fonts embedded)`);
console.log(`  release/${releaseName}/media/       (${mediaFiles} optional art/studio/music/font files)`);
console.log(`  release/${releaseName}/README.txt  (unzip + double-click instructions)`);
console.log(`  release/${releaseName}.zip          (${mb(zip.length)}, ${entries.length} files)`);
if (wantSingle) {
  console.log(`  release/${releaseName}.html        (${mb(html.length)}, standalone single HTML — everything embedded)`);
}
console.log(
  `  embedded: ${embeddedImages} images, ${embeddedVideos} videos, ${embeddedAudio} audio tracks, ${embeddedFonts} fonts — 0 external asset references`,
);
console.log(
  wantSingle
    ? "  share the zip (extract + click index.html) or just the standalone .html file (double-click)."
    : "  share the zip; recipients extract it and double-click index.html.",
);
