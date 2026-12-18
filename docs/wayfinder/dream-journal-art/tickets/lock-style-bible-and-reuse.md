---
id: lock-style-bible-and-reuse
title: Lock prompt bible, sample reuse, WebP specs, and quota batching plan
type: grilling
status: closed
assignee: current-session
labels:
  - wayfinder:grilling
blocked_by:
  - audit-bundle-and-release-guards
blocks: []
---

## Question

How do we lock visual consistency across all ~80–85 `gflow nano2` ink-and-watercolor stamps and build a repeatable generation pipeline modeled on `scripts/build-expansion-art.mjs`?

Decide specifically:
1. Promote the 9 already-generated `1:1` stamps from the prototype (`stamp_run`, `stamp_fatigue`, `stamp_lucid`, `stamp_visions_end`, `stamp_breach`, `tpl_escape_room`, `tpl_drifts_farthest`, `tpl_embrace`, `tpl_banishes`) straight into `assets/journal-raw/` as canonical masters (saving ~4 min and preserving the approved look), or regenerate them inside the final Flow project?
2. Canonical `styleBase` prompt prefix, palette accents (distinguishing bright memories / allies / dark memories / enemies / Night Terrors / Fear / abstract mechanics without text/borders), and whether to reuse Flow project `81506f50-117b-402c-8c74-109a6716f211`.
3. Final WebP spec: `192×192` `q=78` `method=6` (measured 3.7–6.1 KB, avg 4.8 KB — crisp up to `96px` @2x Retina!) vs `256×256` (if larger stamps are wanted in `showSummary` or zoomed views).
4. Quota/resumability policy for `scripts/build-journal-art.mjs`: jitter range, `--resume` / skip-existing, stopping cleanly on HTTP 429/daily quota error (current local 24h count is **49**), and checking every generated stamp for accidental text/letters/borders before encoding.

## Resolution

Locked on 2026-12-18 (**yes to all**):

1. **Reuse 9 existing `1:1` masters** in `assets/journal-raw/` (leaving **75** new `gflow nano2` stamps ≈ **~32 min**, **0 credits**): `stamp_run.jpg` → `ability_run`, `stamp_fatigue.jpg` → `dark_place_fatigue`, `stamp_lucid.jpg` → `lucid_deepens`, `stamp_visions_end.jpg` → `end_visions_out`, `stamp_breach.jpg` → `waking_dark_breach`, `tpl_escape_room.jpg` → `loc_attic_escape`, `tpl_drifts_farthest.jpg` → `vision_drifts_farthest`, `tpl_embrace.jpg` → `ability_embrace`, `tpl_banishes.jpg` → `dark_mem_banish`.
2. **Canonical `styleBase` & palette cues**: Sepia fountain-pen ink + soft watercolor wash on `#efe2c1` warm cream parchment, feathered blank margins, Starry Night swirling brushwork, zero text/letters/numbers/borders/frames/UI/watermarks. Category accents: Prussian-blue/cobalt/cadmium-gold/amber (bright & allies); deep plum-indigo/tarnished silver/violet-umber/crimson-ember (dark, enemies, terrors, fear); tone-adaptive wash (locations, abstract, endings). Reuse Flow project `81506f50-117b-402c-8c74-109a6716f211`.
3. **WebP spec**: `192×192`, opaque RGB, WebP `quality=78`, `method=6`, Pillow center-crop + `LANCZOS` (avg **4.8 KB** raw, **~0.54 MB** base64 total for all 84 stamps; `mix-blend-mode: multiply` over `#efe2c1`).
4. **Pipeline (`scripts/build-journal-art.mjs`)**: Mirror `scripts/build-expansion-art.mjs` (`--dry-run`, `--process-only`, `--force`, `--only`, `--limit`, `--profile`, `--model nano2`, `--quality 78`, `--project`, `--python-bin`, atomic `.tmp.webp` replace, exact 84-stem allowlist synced to `JOURNAL_ENTRY_KINDS`), plus default `--jitter 2-5`, clean stop on HTTP 429 / daily quota refusal (resumes by skipping completed raw files), `--project` documented in `--help`, `estTotalMB` updated to `~4.8 KB/stamp`, and a post-batch contact-sheet HTML QA pass to catch stray text/borders and retry flagged stems with `--only … --force`.
