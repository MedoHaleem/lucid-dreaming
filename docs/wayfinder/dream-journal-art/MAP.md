---
labels:
  - wayfinder:map
tracker: local-markdown
created: 2026-12-18
---

# Illustrated Dream Journal & Round Summary (Option B)

## Destination

A decision-complete spec and asset manifest for illustrating **every distinct event template** (~80–85 bespoke `gflow nano2` ink-and-watercolor marginalia stamps) inside both the **Dream journal** (`showJournal`) and the **round summary** (`showSummary`), ready for implementation without further design guesswork.

## Notes

- **Tracker**: Local markdown under `docs/wayfinder/dream-journal-art/` (no issue tracker configured in this repo). Ticket files live in `tickets/`; research notes live in `research/` (note: no `research/*` git branches or pushes are made because the working tree has 73 pre-existing uncommitted changes and pushing requires explicit user approval).
- **Skills every session should consult**: `grilling` and `domain-modeling` for `grilling` tickets; `research` for `research` tickets; `prototype` if a layout question needs a live visual check.
- **Locked baseline decisions from charting** (2026-12-18):
  - **Template-level bespoke art (Option B)**: Every distinct journal event template gets its own `1:1` `gflow nano2` parchment ink-and-watercolor stamp (`192×192` WebP `q=78`, measured **3.7–6.1 KB**, avg **4.8 KB** raw / **~6.4 KB** base64; ~82 stamps ≈ **+0.52 MB** in `dist/index.html`).
  - **Parchment marginalia style**: Sepia fountain-pen ink + soft watercolor wash on `#efe2c1` warm cream paper, blended onto `#dlg.paper` via `mix-blend-mode: multiply` — no hard borders, frames, or text.
  - **Shared surface scope**: Both `showJournal` and `showSummary` render entries through one shared renderer.
  - **Model & cost baseline**: `gflow` `nano2` (`NARWHAL`, Nano Banana 2.1, default) spent **0 credits** (10,005 → 10,005 across 13 sample runs on `medo-a-haleem`) and averaged **~25.5 s/image** for `1:1` stamps. Avoid `GEM_PIX_2` (`nano-pro`), which retires `2026-12-22`.
  - **Flow quota baseline**: Local 24h counter hit **49 images** on `2026-12-18` (36 expansion cards + 13 journal samples; `Nano Banana 2.1 & 2 Lite` window resets ~`2026-12-19T20:00:40Z`). Actual daily cap is not reported by Flow.
  - **Primary prototype artifact**: `C:\Users\Medo\.gemini\antigravity\brain\154da348-75f9-4afe-825e-53149df86759\journal-q1-samples.html` (Flow project `81506f50-117b-402c-8c74-109a6716f211`, 13 raw `.jpg` samples in that conversation's `scratch/journal-samples/images/`).
  - **Architecture guard**: Respect [ADR 0001 — DOM-free Dream core with a host seam](../../adr/0001-dom-free-dream-core-with-host-seam.md); `src/game/` must stay DOM-free and never import from `src/ui/`.
  - **Domain vocabulary**: `GLOSSARY.md` updated with **Dream journal** and **Journal entry**.

## Decisions so far

<!-- one line per closed ticket; detail lives in the ticket -->

- [Audit every journal log emission site and existing assertions](./tickets/audit-journal-templates.md): Cataloged 85 distinct template variants across 7 `src/game/` files (82 `log` + 3 `finish`, zero outside `src/game/`), exact test pins, and `NIGHTMARE_REASON` / cue-timing / JSON-equality constraints.
- [Audit asset bundling, release guards, and expansion art pipeline conventions](./tickets/audit-bundle-and-release-guards.md): Confirmed `vite.config.ts` needs no changes, mapped `src/ui/journal-art.ts` to the `card-art.ts` glob pattern, flagged `package-release.mjs:175` `assetTypes`, and documented `build-expansion-art.mjs` and `design-system.test.ts` no-pure-black / `#dlg.paper` / `<li>`-count rules.
- [Confirm template split and merge rules across all journal events](./tickets/confirm-template-granularity.md): Locked **84 bespoke `1:1` stamps** (merging only `fourth`/`fifth` crumble and duplicate `"visions have run out"`, splitting Dorm/Mirror tones, all 3 drains, all 8 banishes, all 3 endings, and dual branches) with strict test-enforced 100% coverage.
- [Define structured JournalEntry contract across Dream core and hosts](./tickets/define-journal-entry-contract.md): Added pure-JSON `JOURNAL_ENTRY_KINDS` (84 keys) + `JournalEntry { kind, text }`, additive `journal` / optional `summary.entries` alongside `log` / `lines`, compile-time `log(kind, text)` & `finish(kind, why)`, shared `renderJournalEntries()`, and no new ADR.
- [Design stamp layout, ruled-line cadence, and accessibility on paper dialogs](./tickets/design-journal-stamp-layout.md): Locked `48px` journal / `56px` summary / `40px` mobile left-rail stamps inside existing `<li>` nodes, `mix-blend-mode: multiply` over `#efe2c1` (`48px` rule pitch, zero pure black), `aria-hidden` + eager summary decode, populated `visual-audit.mjs` captures, and `package-release.mjs` `"journal"` asset copy.
- [Lock prompt bible, sample reuse, WebP specs, and quota batching plan](./tickets/lock-style-bible-and-reuse.md): Promoted 9 approved `1:1` masters (75 remaining ≈ 32 min, 0 credits), locked `STYLE_STAMP` + category palette cues in Flow project `81506f50-117b-402c-8c74-109a6716f211`, `192×192` RGB WebP `q=78` `method=6`, and `build-journal-art.mjs` with `--jitter 2-5`, HTTP-429 clean stop, `--project` help text, and contact-sheet QA.
- [Author the 84-entry journal art manifest and prompt bible](./tickets/author-journal-manifest.md): Wrote `assets/journal-raw/batch.json` + `PROMPTS.md` (84 stems) and copied the 9 approved raw masters — **destination reached**.

## Not yet specified

*(All design decisions are settled! Remaining execution after [Author the 84-entry journal art manifest and prompt bible](./tickets/author-journal-manifest.md) closes is straight build work ready for implementation handoff: running `scripts/build-journal-art.mjs` for the 75 remaining stamps across Flow's 24h quota + QA contact sheet, emitting `JournalEntry` from `src/game/`, adding `src/ui/journal-art.ts` + `renderJournalEntries()` + `#dlg.paper` CSS + 100%-coverage test, updating `package-release.mjs`, and refreshing `scripts/visual-audit.mjs` + `docs/visual/08-dream-journal.png`.)*

## Out of scope

- **Reusing/cropping the 96 existing card WebPs in the journal** (ruled out at charting: Option B bespoke template vignettes selected over Option A / A+C).
- **Scene-level `16:9` panoramic location banners** (ruled out at charting: Option B selected over Option C / A+C).
- **Combinatorial `(actor × target)` bespoke paintings** (ruled out at charting: Option D needs ~660–1,200+ paintings, ~7.5–14 hrs, and ~49–89 MB in `dist/index.html`, breaking offline single-file sharing).
- **Illustrations on `showEnd` outside the journal log lines** (only the 3 `finish()` journal entry lines are in scope; separate waking-ending hero art requires a new effort).
