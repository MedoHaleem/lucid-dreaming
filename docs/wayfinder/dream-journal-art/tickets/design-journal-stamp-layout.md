---
id: design-journal-stamp-layout
title: Design stamp layout, ruled-line cadence, and accessibility on paper dialogs
type: grilling
status: closed
assignee: current-session
labels:
  - wayfinder:grilling
blocked_by: []
blocks: []
---

## Question

How should bespoke `1:1` ink-and-watercolor stamps sit inside `#dlg.paper` for both `showJournal` (up to ~70+ lines) and `showSummary` (typically 2–8 lines, plus tutorial auto-dismiss beats)?

Decide specifically:
1. Stamp dimensions in `showJournal` (e.g. `56px` vs `44px` vs `40px` matching the `40px` ruled-line grid in `src/styles.css:1824`) and in `showSummary` (same size or more prominent?).
2. Alternating/left-rail marginalia vs fixed left column vs subtle rotation/jitter (pure storybook vs neat notebook index), and mobile viewport (`375–430px`) wrapping rules.
3. Accessibility & visual hygiene: `aria-hidden="true" alt=""` (since the prose line already conveys the full event!), `loading="lazy"` / `decoding="async"`, `10-grayscale-blur.png` contrast check, and no dark-box artifact on `mix-blend-mode: multiply`.
4. Should `scripts/visual-audit.mjs` capture a populated multi-scene journal fixture (replacing the current 2-line `08-dream-journal.png`) and a `showSummary` screenshot?

## Resolution

Locked on 2026-12-18 (**yes to all**):

1. **Stamp dimensions**: `48×48 px` in `showJournal`, `56×56 px` in `showSummary`, `40×40 px` on mobile (`styles.css:2866` breakpoint) — all crisp up to 2× Retina from `192×192` WebPs.
2. **Layout & DOM/CSS invariants**: Fixed left-rail flex layout inside each existing `<li>` (`align-items: center; gap: 12px`, `flex-shrink: 0`, no random rotation/alternation, no extra wrapper `<li>`s); `<li class="sep">· · ·</li>` unchanged; gentler `48px` rule pitch with `mix-blend-mode: multiply` over `#efe2c1`; zero pure-black CSS values (`design-system.test.ts:54-57`); keep `font-family: var(--script)` inside the base `#dlg.paper` block (`design-system.test.ts:80`).
3. **Accessibility, decoding & tutorial beats**: `<img class="j-stamp" alt="" aria-hidden="true" width="…" height="…" decoding="async">` with `loading="lazy"` in `showJournal` and `loading="eager"` in `showSummary` (instant render inside the `1200ms` tutorial auto-dismiss beat); zero hover/entrance animations.
4. **Audit & release packaging**: Extend `scripts/visual-audit.mjs` with a populated multi-scene `08-dream-journal.png` and a `showSummary` capture (plus grayscale/mobile spot check); add `"journal"` to `assetTypes` in `scripts/package-release.mjs:175` and `, journal stamps` in `README.txt` copy (`:213`).
