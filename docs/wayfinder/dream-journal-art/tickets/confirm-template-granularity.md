---
id: confirm-template-granularity
title: Confirm template split and merge rules across all journal events
type: grilling
status: closed
assignee: current-session
labels:
  - wayfinder:grilling
blocked_by:
  - audit-journal-templates
blocks: []
---

## Question

Given the exhaustive catalog from [Audit every journal log emission site and existing assertions](./audit-journal-templates.md), which conditional sub-branches and recurring events get **separate** stamps vs **shared** templates?

Decide specifically:
1. Location entry (`enters` vs `returns` vs `drifts into memory`) — 3 shared stamps, or per-tone/per-location variants?
2. Multi-tone locations (`Dormitory`, `Mirror Hall`): 1 shared tone-shift stamp, or 3 separate stamps (`bright`, `dark`, `uncertain`)?
3. Conditional dual branches (`Mom` vs `The Warden`, `Cynical Relative` strip vs restore, `Therapist` Repressed cure line + swap line, `Waking Dark Breach`, `Repressed` drain vs `Fragile` drain vs `Business Partner` drain).
4. `finish()` endings (3 distinct strings: visions ran out, no more places, Fear caught up) — 3 separate ending stamps or merged?
5. Fallback policy: should tests enforce 100% template-to-stamp coverage (no missing-art runtime fallback), and what happens if a future game rule adds a new `log()` event without a stamp yet?

## Resolution

Locked on 2026-12-18 (**yes to all**) — total target is **84 bespoke `1:1` stamps** (`abilities`: 9, `dream`: 19 [16 `log` + 3 `finish`], `enemies`: 15, `expansion`: 2, `fear`: 11, `locations`: 17, `powers`: 11; ≈ **+0.54 MB** base64 in `dist/index.html` at measured 4.8 KB avg raw WebP, **0 credits** on `nano2`):

1. **Location lifecycle**: 3 separate stamps (`enters`, `returns`, `drifts into memory`).
2. **Multi-tone locations**: 6 separate stamps (3 for `Dormitory` + 3 for `Mirror Hall`).
3. **Dual branches & repeated verbs**: Merge only true duplicates — `fourth`/`fifth` crumble (`fear.ts:139`) → **1** `fear_crumble` stamp, and repeated `"The visions have run out."` (`dream.ts:435` & `:783`) → **1** `end_visions_out` stamp. Keep split: `Mom` vs `The Warden` (2), `Landlord` release vs tone (2), `Cynical Relative` strip vs restore (2), `Therapist` cure vs swap (2), all 3 drain sources (`Fragile`, `Repressed`, `Business Partner`), and all 8 banish sources (`dark memory`, `Collapse`, `Clock`, `Falling Forever`, `Void`, `Happy Place`, `Nursing Home`, `Guardian Angel`).
4. **Endings (`finish()`)**: 3 separate stamps (visions ran out, no more places to dream, Fear/boss caught up — jolt awake).
5. **Upgraded abilities**: Keep shared with the 4 base stamps (`Make Peace`, `Lucid Sight`, `Slip Away`, `Reshape` reuse base prose).
6. **Coverage invariant**: Tests enforce 100% `JournalEntryKind` → `.webp` coverage (fail CI/tests if a new event lacks a stamp). Defensive runtime behavior omits `<img>` if a file were ever missing.
