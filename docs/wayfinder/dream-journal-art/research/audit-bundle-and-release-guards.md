# Audit: `audit-bundle-and-release-guards`

Read-only audit complete. No files were edited. (Captured from research subagent `c92cde3c-c64d-4231-931b-c439c1fc431d`.)

---

## 1. Asset Bundling Contract

### `vite.config.ts` (no changes needed)
- `vite.config.ts:19-28`: `base: "./"`, `plugins: [stripTsParticlesDocUrl(), viteSingleFile()]`, `build.cssCodeSplit: false`, `build.assetsInlineLimit: 100_000_000` (100 MB), `build.chunkSizeWarningLimit: 2_000`, `build.sourcemap: false`, `build.outDir: "dist"`.
- Adding `src/assets/journal/*.webp` (~80–85 `192×192` WebPs at ~4.8 KB avg ≈ **0.4 MB raw / ~0.53 MB base64**, plus ~10% gzip/deflate delta) requires **zero changes to `vite.config.ts`**: every file is orders of magnitude under the 100 MB `assetsInlineLimit`, and `viteSingleFile()` inlines all matched assets directly into `dist/index.html` as `data:image/webp;base64,...` URIs.
- `vite.config.ts:8-16`: `stripTsParticlesDocUrl()` only rewrites `https://particles.js.org/` in `@tsparticles` modules to keep `package-release.mjs`'s no-`http(s)://` guard passing.

### Existing `import.meta.glob` loaders
| Loader | Lines | Glob pattern | Key extraction & runtime behavior |
| --- | --- | --- | --- |
| `src/ui/card-art.ts` | `3-23` | `../assets/cards/*.webp`, `../assets/backgrounds/*.webp` (`eager: true, import: "default"`) | Extracts filename stem via `/\/([^/]+)\.webp$/` into `ART_BY_STEM` / `BG_BY_STEM` `Map<string, string>`. Resolves synchronously in both Vite and Vitest. |
| `src/ui/studio-assets.ts` | `51-70`, `167-173` | `../assets/studio/manifest.json` + `../assets/studio/**/*.{webm,webp,ogg}` (`eager: true, import: "default"`) | Extracts relative path after `/assets/studio/` into `MEDIA_BY_REL` and rewrites manifest URLs (`./assets/...` or `./...`). Note: `loadStudioManifest()` returns `null` under Vitest (`process.env?.VITEST`) unless overridden via `setStudioManifestForTest`. |
| `src/ui/expansion-audio.ts` | `20-29` | `../assets/music/expansion/*.{mp3,ogg,webm}` | Extracts key via `/\/([^/]+)\.(?:mp3|ogg|webm)$/i` into `EXP_MUSIC_BY_KEY`. Resolves under Vitest. |
| `src/ui/sound-assets.ts` | `80-89` | `../assets/sfx/*.mp3` | Extracts key via `/\/([^/]+)\.mp3$/` into `SFX_BY_KEY`. Resolves under Vitest. |
| `src/ui/spec/registry.ts` | `22` | `./layers/*.layer.ts` | Code layer registry (non-asset). |

**Pattern for `src/assets/journal/*.webp`**: Match `src/ui/card-art.ts:3-17` with a dedicated `import.meta.glob<string>("../assets/journal/*.webp", { eager: true, import: "default" })` in a new module (`src/ui/journal-art.ts`) so journal stamps stay separate from `ART_BY_STEM`. No manifest JSON is required by Vite.

### Current asset & bundle baseline (measured)
- `src/assets/backgrounds/`: 3 files, `480,214` B
- `src/assets/cards/`: 96 files, `5,504,484` B
- `src/assets/fonts/`: 7 files, `134,193` B
- `src/assets/music/`: 6 files, `2,128,511` B
- `src/assets/sfx/`: 35 files, `671,727` B
- `src/assets/studio/`: 36 files, `11,500,601` B
- `dist/index.html`: `27,991,165` B (~26.69 MB) containing:
  - `data:image/webp`: **117** (96 cards + 3 backgrounds + 3 morph posters + 15 parallax planes)
  - `data:audio/*`: **48** (35 sfx + 6 expansion music + 4 stems + 3 stingers)
  - `data:video/webm`: **10** (7 living loops + 3 morphs)
  - `data:font/woff2`: **4**
- `release/Lucid-Dreaming.zip`: `38,875,054` B (~37.07 MB)
- Expected after adding ~80–85 `192×192` WebPs (~4.8 KB avg): `data:image/webp` rises to **~197–202**; `dist/index.html` grows by **~0.52–0.56 MB** (base64 overhead); total stays well inside `assetsInlineLimit`.

---

## 2. Release & Smoke Guard Audit

### `scripts/package-release.mjs`
- `70-95`: Strips `<script>` / `<style>` and rejects external `src`/`href` and external CSS `url(...)`. Inlined `data:image/webp` passes cleanly.
- `96`: Rejects any `/https?:\/\//i` anywhere in `dist/index.html`.
- `97-99`: Requires `data:font/woff2`, `<script type="module">`, and `<style>`.
- `101-106`: Minimum embedded counts (no upper bounds, no byte budget on total HTML):
  - `embeddedImages >= 80` (`104`) — 117 → ~197–202 (**passes**).
  - `embeddedAudio >= 42` (`105`).
  - `embeddedVideos >= 10` (`106`).
- `108-148`: Validates `src/assets/studio/manifest.json` only; does **not** inspect `src/assets/journal/`.
- `175-186`: `const assetTypes = ["cards", "backgrounds", "sfx", "fonts"];` — `src/assets/journal/` will **NOT** be copied into `release/Lucid-Dreaming/media/journal/` unless `"journal"` is explicitly added to `assetTypes` at line `175`.
- `213`: `README.txt` copy reads `${embeddedImages} images (cards, backdrops, morph posters, parallax layers)` — worth appending `, journal stamps` (cosmetic). Top-level `README.md:37` is already stale (`63 illustrations, 38 audio tracks ... ~10 MB`).
- `251-351`: Pure-Node deflate ZIP writer with no size limit or file-count guard.

### Other `scripts/*.mjs`
| Script | Relevant checks | Impact |
| --- | --- | --- |
| `scripts/e2e-smoke.mjs` | `243-248`, `386-389`: `showSummary` title `"The dream, as you remember it"` + `[data-action="continue"]`. `291-303`: `#bJour`, `#dlg li` > 0, `[data-action="close"]`. `330-340`: `innerText.includes("returns.")`. `473-485`: `#bJour` from ending. `494-500`: zero `http(s)` requests, zero console errors. | **No breakage** if each entry stays an `<li>` inside `#dlg` with exact headings/buttons and `data:image/webp` URIs. |
| `scripts/media-smoke.mjs` | Scoped to `.rk-art` (`10`), `#stage .card:not(.down) img.art`, `#stage-bg img.bg-layer` (`3`), `video.living-art` (`>=10`), `#parallax-sanctuary`. | **No impact**. |
| `scripts/visual-audit.mjs` | `809-830`: clicks `#bJour` on Round 1 (before `#bEnd` on line `833`), waits for `#dlg h2 === "Dream journal"`, counts `#dlg li`, asserts `Caveat` only in `#dlg.paper`, saves `08-dream-journal.png`. | **No breakage**; `08-dream-journal.png` is sparse Round 1 and there is **no `showSummary` screenshot** yet. |
| `scripts/tutorial-smoke.mjs` | `963-964`, `1055`: auto-dismissed summaries close `#veil`/`#dlg`. `1216`: checks `"Read the dream journal"` CTA. | **No impact**. |

---

## 3. Art Generator Script Conventions (`scripts/build-expansion-art.mjs`, lines 1–372)

- **Paths & raw extensions (`29-34`, `119-127`)**: `rawDir` = `assets/journal-raw`, `manifestPath` = `assets/journal-raw/batch.json`, `outDir` = `src/assets/journal`; `RAW_EXTS = [".jpg", ".jpeg", ".png", ".webp"]`; checks `[stem, "${stem}_0"]`.
- **CLI flags (`36-81`)**: `--dry-run`, `--process-only` / `--convert`, `--force`, `--only s1,s2`, `--limit N`, `--profile NAME`, `--model ALIAS`, `--quality Q`, `--jitter MIN-MAX`, `--gflow-bin PATH`, `--project ID` (implemented at `48, 63, 319-321`, omitted from `--help` text), `--python-bin PATH`, `--help` / `-h`. Unknown flags throw.
- **Manifest validation (`83-117`) & allowlist (`129-154`)**: non-empty `items[]`, unique `/^[a-z0-9_]+$/` stems, exact `outFile`, aspect-to-dimension lock (mirror: `"1:1"` → `192×192`), single-line non-empty `prompt`, allowlist collision guard. Update `estTotalMB` constant at `261` (~4.8 KB/stamp).
- **Auth & generation loop (`156-171`, `292-338`)**: checks `gflow auth status` (exit `2` on failure); invokes `gflow image t2i --model <model> --aspect <aspect> --profile <profile> --out-file <rawDir>/<stem>.png [--project <id>] <prompt>`; collects per-stem warnings and continues; `Atomics.wait` jitter sleep between items.
- **Atomic WebP encode (`193-230`, `340-369`)**: Pillow `.convert('RGB')` (**opaque** — note if alpha ever needed), center-crop, `LANCZOS` resize, WebP `quality=q, method=m` to `${outFile}.tmp.webp`, assert dimensions, Windows-safe `rmSync` + `renameSync`. Skips when `out.mtimeMs >= raw.mtimeMs` unless `--force`.
- **`assets/expansion-raw/batch.json` schema**: `{ expansion, version, palette, defaults, styleBase (reference only, not auto-concatenated), items[], generationStatus, authBlocker? }`; item shape `{ stem, cardId, name, group, tone, value, hearth, aspect, rawWidth, rawHeight, outWidth, outHeight, outFile, notes, prompt }`.

---

## 4. Test Constraints in `src/`

- `src/ui/card-art.test.ts:1-26`: asserts `allIds` (`58`), `cardArtUrl(id)`, card backs, and 3 backgrounds. Does not glob `src/assets/`.
- `src/ui/expansion-ui.test.ts:251-297`, `958-963`: checks 34 explicit expansion card IDs + `#copy1` + 6 expansion track keys.
- `src/ui/dialogs.test.ts:139-146`, `174-194`, `276-305`, `383-418`: checks `.paper`, exact `#dlg h2` titles, `#dlg li` count (`2` for 2 summary lines), `#dlg li.sep` count (`1` for 1 mark), `autoDismissMs`, `abortOpenDialog()`, `Tab` trap on `[data-action="close"]`, `Escape` restore focus, and clearing `dataset.wakingPose`.
- `src/ui/tutorial-app.test.ts:378-386`, `500-511`, `636-652`, `842-847`, `927-932`, `998-1002` & `src/ui/spec/rituals.test.ts:1680-1690`: exact `#dlg h2` titles and buttons.
- `src/ui/design-system.test.ts`:
  - `54-57`: **forbids pure black** anywhere in `src/styles.css` (`#000`, `rgba(0,0,0,...)`, `: black`) — use warm sepia/umber inks!
  - `80`: exact regex `/#dlg\.paper\s*\{[^}]*font-family:\s*var\(--script\)/` — keep `font-family: var(--script)` inside the base `#dlg.paper` block.
  - `83-85`: `var(--script)` forbidden inside `#stage` selectors.
  - `42-52`: `src/styles/spec-*.css` must not hard-code `#ffd36a`.

**Key compatibility rules**: keep exact `#dlg h2` strings, one `<li>` per entry (stamps inside `<li>`, never extra sibling `<li>`s), `<li class="sep">` for scene marks, `[data-action="continue"]` / `[data-action="close"]`, and zero pure-black CSS values.
