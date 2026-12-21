# Guided Tutorial — QA evidence (tickets 05–06)

*Independent end-to-end verification of "The First Dream" on integration tip `d3258eb`
(merged with the concurrent VFX pass), plus the T5 browser smoke, docs and the
T6 review-fix pass. Spec: Guided Tutorial PRD & Technical Specification §6–§7;
tickets 05 (verify/docs) and 06 (review fixes).*

## Reproduce

From the repository root (or the T5 worktree, which has node_modules junctioned):

```bash
npm test
npm run typecheck
npm run build
node scripts/e2e-smoke.mjs           # existing standard-game browser smoke
node scripts/tutorial-smoke.mjs      # new 14-step tutorial browser smoke
# or: npm run test:tutorial           # build + tutorial smoke
```

The browser smoke launches the installed Chrome/Edge in new-headless mode
(`CHROME_PATH` overrides), with `--remote-debugging-port=0`, a fresh temp
`--user-data-dir` (clean `localStorage`), `1440×1100`, and
`dist/index.html?fast=1`. It seeds `Math.random` only for the standard-game
check; the tutorial engine runs on its own fixed seed and never depends on it.
`TUTORIAL_HTML` points at another built/extracted `index.html`,
`TUTORIAL_SHOTS_DIR` overrides the screenshot folder.

Output: 21 PNG screenshots plus `steps.json` (full per-step DOM/layout audits)
and `report.json` in `%TEMP%/lucid-tutorial-smoke-shots` by default.

## Results (final integration tip)

| Check | Command | Result |
| --- | --- | --- |
| Unit / DOM | `npm test` | **551 passed / 54 files** (incl. 15 tutorial/guard files, 122 tests) |
| Types | `npm run typecheck` | clean |
| Build | `npm run build` | clean; `dist/index.html` single file, 63 images / 38 tracks / 4 fonts, 0 external references |
| Existing e2e | `node scripts/e2e-smoke.mjs` | **passed** unchanged (title `Start Dream`, now `New Dreamer` → ranking → board → journal → ability → End Turn → full autoplay → waking → Dream again; 0 external requests, 0 console errors) |
| Tutorial e2e | `node scripts/tutorial-smoke.mjs` | **passed** all four runs (incl. the 390×844 mobile Title → Step 3 pass); 0 console/page errors, 0 failed requests, 0 external requests (98 local file/data requests); 21 screenshots |
| Package script | `npm run test:tutorial` | build + the same tutorial smoke, passed |

`tutorial-smoke.mjs` runs:

1. **Run A — clean Title → full 14 steps → Make Peace path.** Title `New Dreamer`
   + top-level `Guided Tutorial` + `.tut-badge` `First Time?`; no setup screen;
   every step's spotlight selectors (see table below); Step 3's single allowed
   badge on `bmem:5` reads `+6 Bright`, `Memories Contest: 0 → +5`,
   `+11 Bright total` (forbidden candidates carry no badge); off-script Fight
   click at Step 2 is absorbed and nudges the coach; same-tick double-clicks on
   Embrace (Step 2), Challenge (Step 6), End Turn (Steps 7 and 10) and Run
   (Step 12); help → Guardian Angel → Recruit; Guardian Angel banishes Health
   Issues; Round 2 → Hell with `fear:worst` face up; Upgrade → Embrace →
   Make Peace; free play; Make Peace on `bmem:7`; End Turn → waking at
   **Bright 53 / Dark 11, "You wake at peace"**; `ld_tutorial_completed === "1"`;
   Main Menu → Title without badge, with Guided Tutorial still top-level.
2. **Run B — replay from Title.** Fresh deterministic Step 1 (3 AP, 0/0, same
   face-up `bmem:5` / `enemy:roommate` / `dmem:2`, same face-down visions, all
   actors ready). A 390×844 mobile Step 1 geometry/screenshot pass. Then
   Embrace → picker open → real `Escape` and real empty-space mouse click both
   leave the picker (3 candidates), the single allowed preview badge and its
   focus rings intact and
   only nudge the coach. A real mouse click at (1365,45) lands on
   `BUTTON.tutorial-exit` (not covered by the backdrop/picker/coach) and returns
   to a clean Title. `New Dreamer` → ranking → standard board (58 cards) →
   `ability:fight` played through a normal picker → AP 3→2, no tutorial
   artifacts, coach, nudge or anchors (fully ungated).
3. **Run C — reload → direct End Turn path → Replay Tutorial CTA.** Completion
   persists across reload. Step 14 → End Turn directly (no upgraded ability
   used) wakes at the same 53/11 "You wake at peace". The ending's
   `Replay Tutorial` CTA opens fresh deterministic Step 1; Exit returns to a
   clean Title.
4. **Run M — mobile 390×844, Title → Guided Tutorial → Step 1 → Step 2
   Embrace → Step 3 picker.** At each step the spotlight selectors pass the
   same visibility/in-viewport/z-index/ring/center-hit checks as desktop. The
   ability bar sits below the fold at this phone height, so the smoke scrolls
   the Step 2 target into view before auditing (as a player would), then
   returns to the top for the Step 3 picker. At the picker all 3 candidate
   cards and the single `bmem:5` badge are visible in the viewport; the coach
   panel flips to the bottom (366×158 at 12,674) and intersects the candidates
   and badge by **0 px²**; no horizontal page overflow.

## Spec §7 checklist

### 1. No Soft-Locks under Strict Gating — PASS

For every step, at the moment it activates (and after the board is idle for
post-resolution steps), `tutorial-smoke.mjs` asserts for **each** expected
spotlight selector:

- at least one match, all matches carry `.tutorial-focus` and all are visible
  (computed `display != none`, `visibility != hidden`, `opacity > 0.01`,
  non-zero box, intersecting the viewport);
- the target/ancestor stack reaches z-index ≥ 900, so the ring paints above the
  z=900 backdrop (measured: 950–960 for board/HUD targets, 5000 for the
  `.upgrade-modal` dialog);
- a ring box-shadow is present on the target (or on `#bEnd` for
  `#end-turn-btn`);
- the target's center is not inside the coach panel, and for interactive
  targets (`card`, `#dlg`, `button`) `elementFromPoint` at the center returns
  the target or a descendant;
- the coach panel never overlaps any active target: **panel ∩ targets = 0 px²
  on all 14 steps** (desktop 1440×1100);
- the backdrop covers the viewport and has `pointer-events: none` on Steps
  1–13; it is `.is-hidden` with opacity 0 and zero focus rings on Step 14.

| Step | Coach title | Spotlight selectors (all focused/visible) | Measured panel |
| --- | --- | --- | --- |
| 1 | Welcome to Lucid Dreaming | `#score-hud`, `#memory-zone` | bottom / center, 440×195, 0 px² overlap |
| 2 | Action Points & Embrace | `#ap-counter`, `[data-actor-id="ability:embrace"]` | top / right, 440×143 |
| 3 | Claim the Memory | `[data-card-id="bmem:5"]`, `.score-preview-badge` (1/1, only `bmem:5`) | top / right, 440×185 |
| 4 | Push Back Threats | `[data-actor-id="ability:fight"]` | top / right, 440×143 |
| 5 | Target the Enemy | `[data-card-id="enemy:roommate"]` | top / right, 440×143 |
| 6 | Challenge the Unknown | `[data-actor-id="ability:challenge"]` | top / right, 440×164 |
| 7 | The Dark Turn | `#end-turn-btn` (ring on `#bEnd`) | top / right, 440×164 |
| 8 | Companions in the Dream | `[data-actor-id="ability:help"]` | top / right, 440×143 |
| 9 | Use Your Ally's Power | `[data-actor-id="ally:angel"]` | top / right, 440×164 |
| 10 | Contests & The Locked Room | `#locked-room-zone`, `#contest-hud` | bottom / center, 440×206 |
| 11 | YOUR WORST FEAR! | `[data-card-id="fear:worst"]` | top / right, 440×216 |
| 12 | Escape to Grow Stronger | `[data-actor-id="ability:run"]` | top / right, 440×143 |
| 13 | Permanent Upgrade! | `.upgrade-modal` (`#dlg`, both dialogs) | top / right, 440×164, over veil z=5100 |
| 14 | Final Scene — Free Play! | none (0 `.tutorial-focus`, backdrop hidden) | top / right, 440×143 |

The strict picker also survives `Escape` and an empty-stage click (nudge only;
candidates, disabled End Turn, preview badges and focus rings all remain). The
Step 6 refresh picker auto-resolves before Step 7 (Embrace rest `0`, Challenge
rest `1`, 0 AP, no candidates/dialog); the four summary dialogs auto-dismiss
(Step 7→8, Step 10→11, inside Run, Step 14→waking) so no modal blocks the next
step. Step 8's option dialog has only `[use, recruit]` (no Cancel); the coach
panel is relocated to `<body>` with `.is-over-veil` (z 5100) and its Exit button
hit-tests correctly over the veil.

### 2. Fixed `1..10` Rank Verification — PASS

- The opening `[data-card-id="bmem:5"]` renders value **6** ("your Favorite Trip")
  in the Step 3 screenshot and the preview badge is bound to that card.
- At the Step 3 picker, the badge reads **`+6 Bright`**,
  **`Memories Contest: 0 → +5`**, **`+11 Bright total`**; `data-bright-delta="+6"`
  and `data-bright-total="+11"`; only one preview badge exists, on `bmem:5`.
  The forbidden `enemy:roommate` / `dmem:2` candidates carry no badge (so no
  misleading `+7`/`+6 Dark total`), and the focused `.score-preview-badge`
  count is 1/1. Free play and general previews still badge all candidates
  (`score-preview.test.ts`).
- After picking `bmem:5` the live `#score-hud` reads **`Bright 11 · Dark 0`**
  (6 card value + 5 Memories Contest), AP drops 3→2, and the coach advances to
  Step 4. A raw +6 plus the +5 contest equals the +11 total shown.
- Final scripted score **53 / 11** ("You wake at peace") on both the Make Peace
  path (Run A) and direct End Turn path (Run C), matching the validated flow
  test score breakdown. Free play can legitimately change the ending; the UI reads
  the snapshot dynamically and never hard-codes 53/11.

### 3. Rapid Click Resilience — PASS (with one stated coverage limit)

Real browser, same-tick double `.click()` calls:

- **Embrace (Step 2):** one picker, AP still 3 before the pick; after the pick
  AP 2, score 11/0, Step 4 reached once.
- **Challenge (Step 6):** one reveal, one auto-refresh; Step 7 has 0 AP, scene
  `[dmem:2, ally:pet]`, Challenge rest 1 (Light Rest); no duplicate prompt/dialog.
- **End Turn (Step 7):** Round 2 starts exactly once (AP 3, score 15/3, no
  extra summary), Step 8 stays put after a further 400 ms wait.
- **End Turn (Step 10):** Hell dealt once (AP 3, score 29/3, `fear:worst` face
  up, one summary); Step 11 stays put after 350 ms.
- **Run (Step 12):** AP 2 (one cost), Run rest 2, score 24/7, exactly one
  upgrade modal, Step 13; no duplicate dialog.

Engine level: `src/game/flow-guard.test.ts` (4 tests) drives duplicate
`play()`, `endTurn()` and `openLockedRoom()` calls while a play prompt, an end
turn or a locked-room flow is in flight and asserts state, events, choice count
and snapshot are unchanged, including calls that would normally throw.

**Coverage limit:** the tutorial preset has no Locked Room card or ally swap
(`#bRoom.hidden === true` at Step 10; `lockedRoomIds = []`), so there is no
interactive "Open Locked Room" control to double-click inside the scripted
tutorial. Its `_busy` absorption is proven by `flow-guard.test.ts` and is the
same guard used by standard runs; this is the known H5 product gap (Step 10
teaches the rule and the three Contests but cannot demonstrate an unlock).

### 4. Clean State Teardown — PASS

- While the Step 3 board picker is open (3 candidates, disabled End Turn,
  1 allowed preview badge, 2 focus rings), `document.elementFromPoint` at the center of
  the coach's Exit button returns `BUTTON.tutorial-exit` and a **real CDP mouse
  click** at (1365,45) activates it. No backdrop/picker/coach coverage.
- Result: Title screen with `#app` visible, `#wrap` and `#veil` hidden, `#dlg`
  empty, **0** `.tutorial-focus`, `.tutorial-coach-panel`, `.tutorial-coach-nudge`,
  `.tutorial-backdrop`, `.tutorial-active`, `.tutorial-score-hud`,
  `.tutorial-zone-anchor`, `.tutorial-contest-anchor`, `.is-over-veil`,
  `.upgrade-modal`, `#score-hud`, `#memory-zone`, `#locked-room-zone`,
  `#contest-hud`, `#ap-counter`; no `.cand`/`.dim`; `#stage` / `#wrap` not
  `.tutorial-active`.
- Then `New Dreamer` shows normal bright/dark ranking with no tutorial
  leftovers; the standard board has 58 cards, no tutorial artifacts, and a
  normal `Fight` picker → AP 3→2 path works with no coach/nudge/anchors.
- `localStorage.ld_tutorial_completed` is untouched by an Exit (`"1"` after a
  completed run; absent after a first-run Exit, and `.tut-badge` remains until a
  wake actually happens).
- Additional unit coverage: Exit mid-option dialog, mid-upgrade dialog
  (non-cancelable ask) and mid-summary, in `src/ui/tutorial-app.test.ts`.

### 5. Top-Level Menu Persistence — PASS

After the waking sheet → `Main Menu`: Title shows `New Dreamer` + top-level
`Guided Tutorial` (exactly one `[data-action="tutorial"]`), **no** `.tut-badge`,
`ld_tutorial_completed === "1"`, no tutorial artifacts. The same holds after a
page reload and after replaying and exiting again. The `Replay Tutorial` CTA on
the ending starts a fresh deterministic Step 1; completion stays `"1"`.

**Storage fallback:** `try/catch` guards every access. If `localStorage` is
blocked, the run still completes normally but the badge may reappear on the
next Title (the code cannot know the tutorial was completed). This is graceful
degradation, not a QA failure on normal profiles.

## Layering & visual observations (screenshots reviewed)

Reviewed with the image viewer from the temp screenshot folder generated by
`scripts/tutorial-smoke.mjs` (default `%TEMP%/lucid-tutorial-smoke-shots`, 21 PNGs):

| File | What it shows |
| --- | --- |
| `00-title-clean.png`, `12-title-after-completion.png`, `17-title-reloaded-completed.png` | New Dreamer + Guided Tutorial side by side; `First Time?` pill present only before completion. |
| `01-step1-welcome.png` | Backdrop over the board; gold rings on the score HUD and Memory zone; titled coach at bottom center. |
| `02-step3-score-preview.png` | `bmem:5` + its single allowed preview badge lifted above the dimmer; the two forbidden candidates carry no badge; coach top-right clear of the three scene cards and the badge. |
| `03-step8-option-dialog-over-veil.png` | "your Guardian Angel" modal over the veil; coach panel readable above it at top-right with clickable Exit. |
| `04-step10-contests-and-locked-room.png` | Bright gold ring around the whole contest bar and around the empty Locked Room slot; coach bottom-center, not touching either target. |
| `05-step11-fear.png`, `06-step12-fear-run.png` | `fear:worst` ring above the backdrop; Run card ring; coach top-right clear of the ability bar. |
| `07-step13-upgrade-offer.png`, `08-step13-upgrade-abilities.png` | `.upgrade-modal` ring around `#dlg` on both "You grow stronger" and "Upgrade which ability?"; coach above the veil at top-right with Exit; no overlap with the centered modal. |
| `09-step14-free-play.png`, `10-step14-after-make-peace.png` | No backdrop, no rings, board at full brightness; Make Peace actor upgraded and ready; coach still present with free-play copy. |
| `11-waking-score-sheet.png` | Standard waking sheet: "You wake at peace", "The visions have run out.", "Bright 53, dark 11.", the three contest lines, "What you carried back", and the four tutorial CTAs. |
| `13-replay-step1-fresh.png` | Replay at Step 1 with 3 AP / 0/0 and the same deal. |
| `14-mobile-step1.png` | 390×844: no horizontal overflow; score HUD and Memory zone rings visible; coach docked bottom (366×167), clears both targets and the board is readable. |
| `18-mobile-step2-embrace.png` | 390×844: scrolled to the ability bar; `#ap-counter` and the Embrace actor ringed; coach docked top (366×121 at 12,12); no target overlap. |
| `19-mobile-step3-picker.png` | 390×844: Step 3 picker with all three candidates in viewport, only `bmem:5` badged; coach auto-flipped to the bottom (366×158 at 12,674), 0 px² overlap with candidates/badge. |
| `15-picker-open-before-exit.png`, `16-title-after-mid-prompt-exit.png` | Picker open with Exit fully visible/clickable top-right; clean Title after the real mouse click. |
| `C-waking-score-sheet.png` | Direct-End-Turn run's identical 53/11 waking sheet. |

**No layering/visibility defect was found in real Chrome, so no CSS/overlay
changes were needed in T5 or in the ticket-06 mobile pass.** Notes: on Step 10 the coach sits bottom-center,
because the contest bar spans the full width at the top; it does not cover
either target. Anchor targets (`#memory-zone`,
`#locked-room-zone`, `#contest-hud`) are transparent, `pointer-events: none`
overlays whose parent zones/bar carry the lift; visual confirmation comes from
the screenshots. Step 13's ring is on `#dlg` inside the z-5000 veil and the
panel moves to `<body>` at z 5100.

**Mobile finding (ticket 06):** at 390×844 the ability bar and `#ap-counter`
are below the fold, so the mobile Run M smoke scrolls the Step 2 target into
view before the audit (the page scrolls vertically with no horizontal
overflow; this is the normal phone layout, not a tutorial defect). At Step 3
the overlay's existing collision logic flipped the panel to the bottom edge,
so all three candidates and the single badge stayed in the viewport with
0 px² panel overlap; no `src/` CSS/overlay change was required.

## Gaps / limitations (honest notes)

- **Locked Room is informational only** in this scripted preset (H5 from the
  flow validation): `#zRoom`/`#locked-room-zone` are spotlighted, `#bRoom` stays
  hidden and there is no unlock/ally-swap interaction to test. The coach copy
  says three Contests and explicitly notes there is no swap in this run. QA's
  "Open Locked Room" double-click is covered by the engine mutex tests, not by
  a tutorial UI click.
- **Engine:** headless Chrome (new headless) only, at 1440×1100 and an emulated
  390×844 mobile viewport. No Firefox/Safari; the mobile pass is visual/geometry
  from Title through the Step 3 picker (Steps 1–3, scrolling the below-fold
  ability bar at Step 2), not a full touch-driven run (touch two-tap bypass on
  strict steps is covered in `tutorial-app.test.ts`).
- **Timing:** the smoke uses `?fast=1` (like the existing e2e). Normal-speed
  VFX/waking durations and the standard-game visuals are covered by
  `test:e2e` / `test:visual`; the tutorial-specific screenshots are fast-mode
  frames (the tutorial's own transition/backdrop/hidden states are real CSS and
  were measured through computed styles).
- **Ending paths:** Run A (Make Peace) and Run C (direct End Turn) both finish
  53/11 "You wake at peace". Other free-play outcomes (e.g. Stand Tall 38/11,
  a defeat by YOUR WORST FEAR) and the `Start Your First Real Dream` CTA are covered by
  `tutorial-app.test.ts`; the browser smoke does not click "Start Your First
  Real Dream" (it uses `Main Menu` then `New Dreamer` to prove the same
  standard flow).
- **Screenshots** are generated artifacts under the temp dir and are not
  committed; the script and this document are.

## Implementation fixes in T5

No `src/` changes were required: all real-browser runs and all 14 step
audits passed against the integrated implementation. T5 adds
`scripts/tutorial-smoke.mjs`, `"test:tutorial"`, README/CHANGELOG updates and
this QA record. (The only fixes during T5 were to the new smoke script's own
assumptions about engine labels/timings, not to game code.)

## Review-fix pass (ticket 06)

A focused hardening pass on the merged tutorial work; the 14-step flow, preset
and score outcomes are unchanged.

- **Copy / glossary.** Steps 11–12 use the glossary's "the dream" / "YOUR WORST
  FEAR" / "every threat" wording; Step 13 now says any upgrade is welcome and
  names all three real offers (evolve a core ability, add an ally slot, +1
  action) without promising Back on the non-cancelable first dialog. Transcripts
  and comments in the tutorial docs/app/host/tests use "defeat"/"YOUR WORST
  FEAR"; legacy engine cue names (`nightmareJolt`, `fx-nightmare-jolt`,
  `nightmare_jolt`) and the older VFX prose are untouched.
- **No machine-local paths.** Tutorial sources, the flow-harness header and this
  document refer to tracked files/tests (`preset.ts`, `flow.test.ts`, this QA
  record) instead of machine-local absolute paths or untracked issue tickets.
- **Strict chrome gating.** `App` registers a document capture-phase click
  listener: while a strict tutorial step is active, `#bJour`, `#bAudio`,
  `#bSpeed` and the spec layer's `#bPreview` are absorbed with
  `preventDefault`/`stopPropagation` and `director.nudge("control:<id>")`, so
  no journal, mute, pace change or tactical preview happens. Step 14 free play,
  standard games and Exit/Continue/board/dialog controls are unchanged.
  `tutorial-app.test.ts` covers Step 1 for all four controls, Step 14 for all
  four actions and a standard game's journal/mute/speed/preview.
- **Step 3 single badge.** `renderScorePreviewBadges()` accepts
  `options.allowedCardIds`; the overlay passes the active strict step's
  `pickCardIds` (Step 3 → `bmem:5`). Only that candidate is badged and ringed;
  forbidden candidates carry no Dark-total badges. General previews (no
  allow-list) and free play keep all candidate badges. Unit and overlay tests
  were updated from 3 badges to 1, and the Chrome smoke asserts exactly one
  badge bound to `bmem:5` on desktop and mobile.
- **Readable summaries.** `BrowserHost` tutorial summaries now auto-dismiss
  after `TUTORIAL_SUMMARY_BEAT_MS = 1200` at 1× (`scaledDuration` → 600ms at
  2×), stay 0ms under `?fast`, and an explicit `summaryAutoDismissMs` override
  still wins. `tutorial-host.test.ts` uses fake timers to prove still-open at
  1199ms and closed at ~1200ms.
- **Shared prompt predicates.** `src/ui/tutorial/prompts.ts` owns
  `UPGRADE_PROMPT_TITLES` / `isUpgradePromptTitle()` and
  `BRIGHT_REFRESH_PROMPT_TITLE` / `isBrightRefreshPromptTitle()`, used by
  `browser-host.ts` and `dialogs.ts`. `prompts.test.ts` drives the real engine
  through the tutorial to Step 14 and pins both emitted upgrade titles/options
  and the Step 6 bright refresh against the predicates.
- **One teardown sweep.** `clearTutorialArtifacts(doc)` (overlay.ts) and
  `clearTutorialHud(doc)` (hud.ts) own removal of every tutorial node/class,
  score badges, `#ap-counter` unwrap and `tutorial-active`; `App.clearTutorialDom`
  delegates to the shared helper and only resets the shared `#dlg` shell.
- **Removed dead aliases.** `TutorialDirector.stepIndex`, `.subscribe()` and
  `TutorialDirectorListener` were removed from the class, barrel and tests;
  the spec-facing API (`canUseManualNext`, `nudgeCoachPanel`, `allowUnlockRoom`,
  `ROOM_OPENED`, `allowAnyUpgrade`, `onChange`, `index.ts` barrel) stays.

**Verification after the review fixes:** `npm test` = 551 passed / 54 files;
`npm run typecheck` and `npm run build` clean; `node scripts/tutorial-smoke.mjs`
passed all four runs with 21 screenshots, 0 console/page errors, 0 failed and 0
external requests; `node scripts/e2e-smoke.mjs` passed unchanged.
