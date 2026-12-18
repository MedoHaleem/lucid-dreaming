# Changelog

All notable changes to **Lucid Dreaming** are recorded here. Entries put what players will notice first, with the engineering details underneath.

## Unreleased — Guided Tutorial ("The First Dream")

*A 14-step, three-scene, deterministic onboarding dream played on the real board, with the engine guardrails it needed.*

### Highlights

- **Two top-level ways in.** The Title screen now shows **Start Dream** and a permanent **Guided Tutorial** button side by side. Until the tutorial is finished, the Guided Tutorial button carries a small **First Time?** pill. Completing it removes only the pill; the top-level button stays next to Start Dream, including after Main Menu/reload.
- **Learn by playing, not by reading.** Guided Tutorial skips setup and ranking and deals a curated opening with the fixed `1..10` ranks: your Favorite Trip (6), your Room Mate (2), your Insecurities (3), the Pet / Guardian Angel / Dad, your Health Issues, YOUR WORST FEAR, your Boss, your Favorite Song (8) and your Mom. The 14 steps cover Action Points and Rest, Embrace (`+6 Bright`, `Memories Contest: 0 → +5`, `+11 Bright total`), Fight, Challenge's bright refresh, the Dark Turn, Ask for Help → Recruit, the Guardian Angel's banish, the three Contests and the Locked Room rule, YOUR WORST FEAR, Run, permanent upgrades and the final free-play turn. A first run takes roughly 3–4 minutes.
- **A coach that points, dims and stays out of the way.** A dimmer hushes the table while a gold ring lifts the active cards, HUD anchors or upgrade modal above it. A glass coach panel shows `Step X of 14`, the instruction and `Continue →` where needed, repositions horizontally (and flips top/bottom on phones) to keep clear of the active targets, and moves above the modal veil so its copy and **Exit Tutorial** stay readable and clickable. Clicking off-script shakes the panel instead of changing the game.
- **Strict until the finale.** Steps 1–13 accept only the scripted actor, card or option: Escape and empty-space clicks nudge the coach rather than cancel a strict picker or dialog. The Step 6 bright-reveal refresh and all four summary dialogs are answered automatically, Step 8 asks for your Guardian Angel and the Recruit option, Step 9 banishes your Health Issues, and Step 13 rings both `.upgrade-modal` dialogs (`You grow stronger` → `Upgrade which ability?`) while allowing any upgrade, extra ally slot or permanent action. Step 14 drops the dimmer and all rings and leaves the board ungated.
- **A real ending.** Waking opens the standard Waking Score & Contest Breakdown with tutorial CTAs: **Start Your First Real Dream** (normal setup, ranking and ungated board), **Replay Tutorial**, **Main Menu** and **Read the dream journal**. The scripted Make Peace and direct-End-Turn paths both wake at **Bright 51 / Dark 11 — “You wake at peace”**; free-play choices still decide their own score and ending. Any wake sets `ld_tutorial_completed = "1"` in `localStorage`.
- **Exit and replay always work.** `Exit Tutorial` — mid-picker, mid-dialog or mid-summary — aborts the run, strips every tutorial node/class and temporary HUD anchor, hides the veil and returns to the Title with a fully ungated Start Dream. Replays from the Title or the ending CTA start fresh at Step 1 with 3 AP, score 0/0 and the same deal.

### Engine guardrails

- **`Dream.runFlow()` mutex.** A private `_busy` guard drops overlapping `play()`, `endTurn()` and `openLockedRoom()` calls until the active flow settles in `finally`, so a same-tick double click cannot double-spend AP, double-end a turn or open a second prompt. `src/game/flow-guard.test.ts` pins duplicate calls while a play prompt, end turn or locked-room flow is in progress, including calls that would otherwise throw.
- **Embrace preview is now immediate.** `simulateMemoryDelta(snapshot, "embrace", target)` compares current memory with current memory plus the target (the card locks in right now) instead of projecting end of turn. On the tutorial's Bright Memory 6 that yields `+6 Bright`, a `+5` Memories Contest swing and `+11 Bright total`, matching the live score (`0/0 → 11/0`) after the pick. Other preview modes keep their end-of-turn projection.
- **Optional `tutorialPreset`.** `Dream` accepts `{ seed, ranks, locationIds, visionIds }`; when present the constructor uses the given ranks, seeds its PRNG, fills the three location and eleven vision stacks in exact order and skips the initial shuffle, with no RNG consumed before Run. When omitted, standard games are unchanged. The `tutorialPreset` type is exported from `dream.ts`.

### Tutorial UI, state and docs

- **State machine.** `src/ui/tutorial/script.ts` defines the 14 steps (spotlight selectors, coach copy, allowed input, advance trigger); `director.ts` gates clicks and emits `nudge`/`advance`/`finish`; `overlay.ts` owns the backdrop, spotlight rings, coach panel, HUD anchors, score preview badges and teardown; `hud.ts` adds `#score-hud`, `#memory-zone`, `#locked-room-zone`, `#contest-hud` and wraps `#acts` with `#ap-counter` only while a tutorial run is live; `score-preview.ts` renders the candidate badges. `styles/tutorial.css` layers the dimmer inside `#stage` (z 900), focus rings (960) above it and the coach panel (980, or 5100 above the veil).
- **App wiring.** `App` creates a fresh host, director, overlay and seeded `Dream` per run, skips setup for the Title entry and the Replay CTA, auto-answers the Step 6 refresh in `BrowserHost`, tags upgrade dialogs, records completion on any ending, tears down on Exit/finish, and sends `Start Your First Real Dream` through the normal ranking flow. `setup.ts` exposes the permanent top-level entry and reads `ld_tutorial_completed` (the single tutorial storage key) to decide on the badge.
- **Review-fix hardening (ticket 06).** Player copy now uses the glossary's fear/dream language (Step 11/12) and Step 13 promises any upgrade the modal actually offers (ability, ally slot, +1 action) without promising Back. Steps 1–13 also gate the off-script chrome controls (`#bJour`, `#bAudio`, `#bSpeed`, `#bPreview`): a capture-phase App handler nudges the coach and performs no journal/mute/speed/preview action, while Step 14 and standard games keep all four working. At Step 3 only the allowed `bmem:5` shows/gets ringed as `.score-preview-badge`; forbidden candidates no longer carry misleading Dark totals. Tutorial summaries now stay 1200ms at 1× (0ms under `?fast`, halved at 2×, override still wins). Shared prompt-title predicates live in `src/ui/tutorial/prompts.ts` and are pinned against the real engine's emitted titles/options; tutorial teardown is centralised in `clearTutorialArtifacts()` / `clearTutorialHud()`; machine-local paths and test-only director aliases (`stepIndex`, `subscribe`, `TutorialDirectorListener`) are gone.
- **Docs and tests.** README has a Guided Tutorial section and updated commands/architecture; `docs/guided-tutorial-qa.md` records the spec §7 checklist evidence, the ticket-06 mobile pass and known limits. 15 tutorial/guard test files (122 tests) cover script/director/overlay/host/App, the title entry, chrome gating and the engine mutex. No game rules, card values or seeded deals in standard mode changed.
- **New browser smoke.** `npm run test:tutorial` (`scripts/tutorial-smoke.mjs`) builds `dist/index.html` and plays the full tutorial in headless Chrome from a clean temp profile: every step's spotlight targets and geometry, the single allowed Step 3 badge on `bmem:5`, auto-refresh/summaries, both upgrade dialogs, free play, the 51/11 waking sheet, completion/localStorage, Main Menu persistence, deterministic replay, the Replay Tutorial CTA, Escape/outside-click picker resilience, real-mouse Exit Tutorial mid-picker, same-tick double-clicks on Embrace/Challenge/End Turn/Run, and a normal ungated Start Dream. A dedicated 390×844 mobile pass runs Title → Guided Tutorial → Step 1 Continue → Step 2 Embrace → Step 3 picker and proves the coach panel, three candidates and single badge are visible with 0px² panel overlap. It saves 21 screenshots plus `steps.json`/`report.json` under `%TEMP%/lucid-tutorial-smoke-shots` (`TUTORIAL_SHOTS_DIR` overrides).

### Verification (this pass)

- **TypeScript:** clean (`npm run typecheck`).
- **Unit / DOM:** **551 passed** across **54 files** (`npm test`), including 15 tutorial/guard files (122 tests).
- **Browser e2e:** existing `scripts/e2e-smoke.mjs` passes unchanged (title Start Dream → ranking → full autoplay → waking → Dream again; 0 external requests, 0 console errors).
- **Tutorial smoke:** `node scripts/tutorial-smoke.mjs` passes all four runs (Make Peace path with screenshots, replay + mid-prompt Exit + standard Start Dream, reload + direct End Turn + Replay Tutorial CTA, and the 390×844 mobile Title → Step 3 pass). 0 console/page errors, 0 failed requests, 0 external requests; all 14 steps' spotlight selectors resolve visible and above the backdrop, the coach panel never overlaps an active target (0px² measured on desktop and on mobile Steps 1–3), and a real mouse click on Exit Tutorial hits the button at (1365,45) while the picker is open. On mobile the Step 3 picker shows 3 candidates + 1 badge in viewport with panel-overlap 0px² (coach flips to bottom at (12,674), 366×158).
- **Screenshots reviewed:** Step 1, Step 3 preview (gold ring over dimmer + only the `bmem:5` badge), Step 8 option dialog above veil, Step 10 Contests/Locked Room, Step 11 fear, Step 12 Run, Step 13 both upgrade dialogs, Step 14 free play, Waking 51/11 sheet, both Titles, mobile Step 1, mobile Step 2 Embrace and the mobile Step 3 picker (21 PNGs).

## Unreleased — VFX, tactile & audio feel pass

*The living-materials, impact-choreography and waking-tally pass. No game rules, card values, seeded deals or randomness were changed.*

### Highlights

- **Cards now behave like light-catching objects.** Imaginary Friend's prism border turns continuously, collector foil still counter-moves under pointer/gyro light, and card motion uses the damped `linear()` springs (525ms lift, 690ms flip). Scene and memory cards settle at deterministic ±2.6° tabletop angles.
- **Impacts have weight.** A 50 / 65 / 95ms local hit-stop precedes ±2px, ±4px or ±8px + ±1° stage shakes; large hits flash a 120ms crimson vignette. The stage shake is a WAAPI `translate`/`rotate` animation so the card layout transforms stay untouched.
- **Destruction is organic.** Collapse, Guardian Angel banishment and the fourth-appearance fear shatter now warp the *actual* card through a shared on-demand `#dream-dissolve` `feTurbulence → feDisplacementMap` filter, then restore it and reset displacement to zero.
- **The waking tally is sequential and audible.** Each memory card pulses left-to-right with a stardust trail, then the three `+5` contests resolve one by one on the beam with rising triangle chimes and medium impacts; final reels and banner wait until the tally settles.
- **One pooled stardust canvas.** A lazily mounted, DPR-clamped (`≤ 2`) fixed `<canvas id="fx-canvas">` (120-particle ring buffer, one sleeping rAF) draws gold/lavender bursts, magnetic quadratic targeting arcs snapping to `.cand` at 36px, and pulsing violet enemy→ally intent tethers.
- **Audio is fully procedural where it counts.** `DreamSynth` adds rank 1–10 triangle chimes, score triads, the three-note rising bonus triad (330/392/523 Hz), and band-pass noise whooshes on flips and Run draws. The master low-pass now sweeps to 440 Hz for every fan reveal and back to 20 kHz on resync, through a compressor limiter.
- **The table reacts to where you are.** Heaven/Childhood Home warm the upper sky gold-indigo, Hell/Prison/Grave turn it crimson-plum, and the Dormitory borrows the current alignment. The ~6% astrolabe steps +30° each round rather than spinning constantly.

### Materials, motion & rendering

- Transmuted cards use `conic-gradient(from calc(210deg + var(--spin)))`; a typed `@property --spin` (`inherits: false`) drives a 5s linear `prism-spin`, gated off under reduced motion.
- Rest-wake, contest-pill warning and candidate rings now paint their shadows once on `::after` and animate only `opacity`. The stale base `cand-pulse` box-shadow keyframes are gone.
- All 58 board cards receive a unique, stable `view-transition-name` and `view-transition-class: dream-card`; zone-changing syncs run inside native `startViewTransition` with a 460ms `--spring-flip` group. `.rk` ranking edits use named `dream-rk` transitions too. Rejected/interrupted transitions are swallowed and the root is suppressed only for card-level flights.
- Micro-copy floors in material pills, rest pills, contest drawer labels and hints are now 11–12px with tabular numerals; `#bAudio`/`#bSpeed` are persistent ≥44px controls.
- Reduced motion: loops stop, springs collapse to ~150ms ease, hit-stop/shake/vignette/dissolve/trails skip, and the waking ceremony runs a ~50ms-beat causal tally with a 300ms hold. Runtime OS preference changes now pause/resume the flow field and tsParticles layers.
- Dormitory, Heaven/Home and Hell/Prison/Grave sky washes are keyed from `#stage[data-location]` set by the board; astrolabe rotation comes from `--astro-rot = round × 30°`; a `.sky-wash` layer cross-fades `--sky-top/--sky-glow/--sky-edge`.

### Impact, canvas & tally

- Hit-stop tiers: small 50ms, medium 65ms, large 95ms. New coverage includes Favorite Toy pacify/Make Peace as small, a `+5` Contest Pill Bright↔Dark lead flip as medium, and first-appearance fear + fourth-appearance fear shatter as large with the crimson vignette.
- Shockwave/targets: `triggerImpactFx` uses WAAPI on `#stage` with independent `translate`/`rotate` in real browsers; happy-dom/jsdom keep the CSS-variable fallback so layout tests remain deterministic.
- Actual-card dissolve: `playCardDreamDissolve` manages one shared hidden SVG defs node, applies `filter: url(#dream-dissolve)` to `[data-being-destroyed="true"]`, ramps displacement to 460 and fades/lifts via rAF with a bounded timer fallback; cleanup restores filter/opacity/translate and resets the map. A CSS blur fallback still exists for no-SVG engines.
- Waking ceremony: `WAKING_MEMORY_STEP_MS=300`, `WAKING_CONTEST_STEP_MS=420`, `WAKING_HOLD_MS=800`; 2× pace gives 150/210ms; `?fast=1` uses 8ms beats and skips trails/impacts; reduced motion caps the memory budget and uses ~50ms beats. `playWakingCeremony` accepts `getCardElement`, `onTrail`, `onImpact` callbacks and audio hooks `playScoreChime`/`playBonusChime`/`playChime`.
- Contest HUD: `#contest-scale-hit` wraps the bar in a 44px target; `#contest-needle` maps `(bright−dark)/max(1,total)` to 8–92% with a 1410ms `--spring-scale` transition, progressive CSS anchor positioning and `data-needle-motion`. `contestBalanceFor`/`contestBalanceLabel` are exported pure helpers.
- Canvas overlay: `getFeelFx()` + the auto-discovered `feel-canvas` layer; `getStats()` exposes idle/mounted/dpr/particle counts for tests. The loop is fully inert in `?fast=1`, and reduced motion never mounts the canvas. The `#bEnd` fear warning uses an opacity-only halo.

### Audio

- New `src/ui/dream-synth.ts` shares DreamAudio's lazy `AudioContext`/procedural bus and preallocates a reusable 1s white-noise buffer; 45ms per-key cooldown prevents stacked duplicate voices.
- Master chain is now `buses → master low-pass → DynamicsCompressor → master gain → destination` (all optional nodes degrade gracefully). Submerged = 440 Hz/Q1.4, lucid = 20 kHz/Q0.7; `awakenSweep` runs 440→20 kHz over 0.55s.
- `playRankChime`, `playScoreChime`, `playBonusChime`, `playWhoosh`, `playFearDread` and `playChime` are public on `DreamAudio`; setup ranking calls rank chimes, board face-up transitions call whooshes, and `playCue` whooshes Run/cardDeal/location/challenge cues.
- `showCards` now always ducks the master filter while the fan overlay is open and calls `resyncSubconscious()` on close; `pickFromFan` does the same.

### Touch & accessibility

- First touch sets `.is-touch-armed.is-inspected`, lifts 28px / scales 1.12 and shows `#touch-peek` with full text plus a projected contest delta line for target choices.
- A second touch or an upward drag >40px on the inspected card commits (39px leaves it armed); outside tap/Escape cancels; synthetic post-drag clicks are suppressed for 350ms. `.is-touch-armed` remains as an alias for existing tooling.
- Files added: `src/ui/feel-canvas.ts`, `src/ui/dream-synth.ts`, `src/ui/spec/layers/feel-canvas.layer.ts`, `src/styles/spec-balance.css`, `src/styles/spec-feel.css`, `src/styles/spec-feel-canvas.css`, `src/ui/feel-canvas.test.ts`, `src/ui/feel-integration.test.ts`, `src/ui/spec/balance.test.ts`.

### Verification

- **TypeScript:** clean (`npm run typecheck`).
- **Unit / DOM:** **427 passed** across **40 files** (up from 372/37 at the start of this pass).
- **Visual audit:** **61/61 checks passed**, 0 console errors, at 1440×1100 and 390×844. The audit now pins desktop media to a fine pointer, enables touch emulation for the phone pass, and checks the needle, 44px scale wrapper, card View Transition hooks, +30°/round astrolabe, Hell sky wash, balance movement, and the 39px no-commit / 48px flick-up touch drag.
- **Browser e2e:** full autoplay passes in `?fast=1`; a separate 2× normal-motion run also completed through the new waking tally to the ending dialog and "Dream again" with zero external requests.
- **Offline media smoke:** embedded ranking/board artwork and all 3 full music tracks decode; zero external requests or console errors.
- **Captures:** all `docs/visual/*.png` refreshed; `docs/visual/audit-report.json` regenerated.

---

## Unreleased — 18 December 2026

*The celestial polish release, built on v0.5.0. No game rules, card values, seeded deals or randomness were changed.*

### Highlights

- **A more distinctive celestial voice.** The title, memory-ranking screens, value medallions, HUD captions, primary turn button and waking banners now use Cinzel and Cinzel Decorative — bundled locally, so the game still runs completely offline.
- **A real phone layout.** The board no longer hides inside a sideways-scrolling 760px canvas. On phones it becomes a single-column tabletop: locations and piles at the top, a 3-column scene grid, then a 3-column ability grid. Every card stays inside the screen.
- **Cards that feel handled.** A triple-layer collector foil shifts with your pointer, a soft idle sweep keeps it alive, and a phone's gyroscope can tilt the light after you grant permission. The physical card shading no longer flattens the 3D flip or dims status badges.
- **Heavier hits and cleaner tallies.** Big moments land with a brief freeze and a shake scaled to their weight; banished cards warp and dissolve into dream-mist; scores and memory counts roll like slot reels instead of snapping.
- **Safer touch and clearer decisions.** First tap inspects a card and floats its full text above your thumb; second tap commits. The end-turn threat preview can be pinned, named and read without hovering, and YOUR WORST FEAR gets a permanent warning instead of a quiet button rename.

### A more celestial table

- Added self-hosted **Cinzel 600 / 700** and **Cinzel Decorative 700** (latin WOFF2 subsets, 45 kB total, SIL OFL licenses included). No requests to Google Fonts or any third party.
- Cinzel Decorative is reserved for the title and waking banners; Cinzel carries rankings, medallions, zone labels, HUD captions and the End turn button. Card names keep the bookish italic Georgia voice and rule text stays in a high-legibility humanist sans — the change adds character without turning card rules into micro-typography.
- Raised the smallest HUD copy: contest captions, counts, drawer rows, delta notes, rest pills, material pills and phone card tags are all larger and easier to read. Dynamic numbers use tabular figures so scores do not jitter.
- Added a subtle sacred-geometry astrolabe behind the board, a light film-grain veil over the painted sky, and a location-reactive bloom. All three are decorative, sit beneath the cards, and stay still under reduced motion.

### Cards that feel handled

- **Collector foil, rebuilt.** Bright and upgraded cards now carry three layers under their reading plates: a color-dodge spectral ribbon, counter-rotated ridge diffraction and a soft screen-blend specular glare. The light pools around the pointer and falls back to a slow idle sweep.
- **Gyroscope shimmer on phones.** Tapping “Begin a new dream” or “Fall asleep” on a touch device can ask for motion-sensor permission. If granted, the card light tracks gentle tilts; if unavailable or declined, the idle sweep takes over. Desktop never asks for sensor access.
- **3D flips restored.** Shadows and rest dimming moved from the card shell onto its faces. In its normal and resting states the card stays at full opacity with no filter, so the 3D flip keeps its depth and the “Rests 2” / “Wakes Next” pill remains at full contrast even while the card behind it is dimmed. (A few resolver effects still apply a temporary glow to the card while playing.)
- **Candidate glow without repaint churn.** The gold target ring is painted once and pulses by opacity rather than animating box-shadow.
- **Lighter idle state.** Card placement no longer transitions `font-size`, `width`, `height`, `opacity` or `filter`; the shell only animates transform and translate.
- Reduced-motion users get a static grain, astrolabe and foil, no idle loops, no hit-stop or shake, and no displacement dissolve.

### Hits that land

- Small consequences — Business Partner draining value, Work Place fatigue, a dark singe — now give a 60 ms local freeze on the affected card and a ±2px, 200 ms tremor.
- Medium consequences — Collapse, Ex locking cards away, a boss slam — use ±4px over 300 ms.
- Large consequences — YOUR WORST FEAR arriving or escalating, and a nightmare jolt — use ±8px with a ±1° twist over 500 ms plus a 120 ms crimson edge vignette.
- Collapsing cards and a crumbling fourth-appearance fear also leave behind a fading clone marked `data-being-destroyed="true"`. It warps through an SVG turbulence + displacement filter that ramps to 460 over 800 ms while fading, then removes itself.
- All of this is presentation-only: the Dream core does not pause and input/particles keep running. Everything is skipped in `?fast=1` and under `prefers-reduced-motion`.
- Rebuilt the existing procedural audio and pooled particle layers rather than adding new engines; the sound design and stardust already had a home.

### Tallies that count up

- Contest pill counts, drawer score/total readouts, the waking beam counts and the running contest swing now roll digit-by-digit on a 400 ms easing curve with a 50 ms left-to-right stagger.
- The visible text always equals the final value, so screen readers and existing accessibility labels never read a string of rolling digits.
- The waking ceremony now rolls its tally as each contest resolves, then holds on the final waking title.

### On phones

- **A real layout, not a scroller.** Below 760 px the board becomes a phone tabletop:
  - Location stack at left; visions, locked room, banished and memory piles in a compact 2×2 rail.
  - Scene cards in a 3-column grid that wraps to extra rows for crowded scenes instead of piling on top of each other.
  - Active location in a full-width lane; abilities and allies in a 3-column action grid.
  - No horizontal page scroll and no horizontal board scroll. On a 390 px viewport, all 58 cards render inside the 366 px stage.
- Pile stacks stay inside their zones; the Visions bookmark glints tuck onto the pile lip and the VISIONS label no longer collides with LOCKED ROOM.
- Resting abilities stay upright on phones rather than turning sideways into their neighbours. They still dim and carry the same eye glyph and rest pill; desktop keeps the sideways turn.
- **Two-step touch inspection.** First tap on a playable ability or target lifts it, adds a gold rim and floats a dock with the card's full name and rules above your thumb. Tap the card again to commit, or tap elsewhere / press Escape to cancel. A first tap on a resting card keeps the existing explanation caption.
- **Preview scene end** can now be pinned on touch and keyboard. Pinned previews show numbered execution badges, threat arcs, a visible causal legend (“your Ex → 2 allies may be pushed back”), the location round status and the Toy Store pin. Tap the button again, tap outside, press Escape, or end the turn to close it.
- **YOUR WORST FEAR warning.** While fear is in the scene, a persistent status banner explains that ending the scene wakes you now; the End turn button becomes “Jolt Awake” with a crimson rim. Hovering still draws the eyelid vignette on desktop.
- Touch targets are at least 44–52 px for turn controls, preview, sound, speed, ranking cards and other buttons. Safe-area insets are respected on notched phones.

### Setup, pacing and guidance

- **Undo** reverts one ranking action at a time — tap, drag-swap, drag-move or Clear weights — up to 50 steps, restoring the previous state and focus.
- **Drag to swap.** Drag a numbered memory onto another numbered card to swap their weights; drag it onto an unnumbered card to move the weight there. A drag never also fires a tap.
- **Speed: 1× / 2×.** A persistent HUD toggle shortens presentation waits and the waking ceremony to half speed without touching rules, draws, audio or the `?fast=1` test mode. Loading a page restores the last choice.
- **Native View Transitions** gently crossfade setup → ranking → board in modern browsers, with an instant fallback elsewhere and in fast mode. Cue-level card motion stays interruptible.
- The contest drawer opens and pins on click/tap or Enter/Space, exposes `aria-expanded` / `aria-controls`, and closes on outside tap or Escape. Hover and focus behaviour still works on desktop.
- The contest bar uses a progressive CSS Anchor Positioning enhancement where supported; the existing positioning remains the fallback.
- The contest bar is now 460 px wide on desktop (full width on phones) with larger captions and counts.

### Accessibility and reduced motion

- `prefers-reduced-motion: reduce` now shortens the waking ceremony itself to three 120 ms beats plus a 360 ms hold instead of playing 2.9 seconds of theatre. The tally and result are unchanged.
- Hit-stop, tiered shake, impact vignette and the displacement dissolve are skipped entirely under reduced motion. Idle foil, grain jitter and astrolabe rotation stop.
- The first-touch dock is a polite live status region; pinned previews reuse the existing single live summary instead of duplicating announcements. The fear banner is a persistent status, and `#bEnd` points to it with `aria-describedby`.
- Touch interactions ignore fingertip tilt on cards so scrolling does not turn the surface into a pointer follower; gyroscope shimmer is strictly opt-in.
- Fixed the unintended contrast drop on actor status pills by moving rest dimming to the leaf faces.

### Under the hood

- **Typed custom properties.** `--rx` / `--ry` are registered as `<angle>` and `--px` / `--py` as `<percentage>` with `inherits: false`. Tilt values are mirrored only onto the card face and foil layers, so pointer movement no longer recalculates style for every descendant.
- **Physics-derived easing.** Added damped-spring `linear()` curves for card lift and flip transitions, with an inertia/scale curve kept in the same token set for future larger moments. Reel digits use the brief's overshoot curve.
- **Zero-asset atmosphere.** Film grain is an inline `feTurbulence` data URI; no external images were added. The release packager now understands nested fragment URLs inside inline SVG data URIs (`url(%23grain)`) without mistaking them for file requests.
- **Release packaging.** All four WOFF2 fonts are embedded in `dist/index.html`, `release/Lucid-Dreaming/index.html` and the standalone `release/Lucid-Dreaming.html`. The zip and README now list the four fonts and the new controls.
- **No new runtime dependencies.** Cinzel packages were added only as dev-time font sources; their WOFF2 files are copied into `src/assets/fonts`. The game still ships one HTML file with no external requests.
- **New helpers:** `src/ui/reel.ts` (slot-reel text with no timers), `src/ui/pacing.ts` (1×/2× with optional localStorage), mobile layout in `Board.buildMobileLayout`, and four new presentation stylesheets covering typography, atmosphere, mobile and touch.
- **Non-goals:** no PixiJS, GSAP, Anime.js, OGL, second canvas engine or extra audio synth. The existing DOM/CSS cards, pooled canvas particles, SVG arcs and procedural Web Audio already covered those needs without the bundle or memory cost.
- No rule, card, cost, value, location or care was changed. `?fast=1` autoplay/audit behaviour remains synchronous and unchanged.

### Verification

- **TypeScript:** clean.
- **Unit / DOM tests:** **363 passed** in 35 files (up from 296 in 30).
- **Visual audit:** **53/53 checks passed**, 0 console errors, at 1440×1100 and 390×844.
  - Verified self-hosted Cinzel loading, 3D-safe leaf dimming, full-contrast rest pills, pinned preview/legend, first-touch inspection, outside-tap cancel, 1×/2× toggle, no mobile overflow, and all 58 cards within stage bounds.
- **Browser e2e:** complete seeded autoplay through waking, ending, journal return and “Dream again”; zero external network requests.
- **Offline media smoke:** 63 embedded WebP illustrations and 3 full music tracks decode; zero external requests, zero errors.
- **Visual captures:** added `12-mobile-action-grid.png`, `13-mobile-touch-inspect.png` and `14-mobile-pinned-preview.png`; refreshed all existing desktop captures and `audit-report.json`.

### Files worth knowing

- [README.md](README.md) — updated setup, architecture, feature overview and verification counts.
- [docs/STARRY-NIGHT.md](docs/STARRY-NIGHT.md) — updated art direction, game-feel and mobile notes.
- [src/styles/spec-typography.css](src/styles/spec-typography.css) — Cinzel faces and role assignments.
- [src/styles/spec-materiality.css](src/styles/spec-materiality.css) — typed tilt properties, collector foil, 3D-safe rest treatment.
- [src/styles/spec-atmosphere.css](src/styles/spec-atmosphere.css) — grain, astrolabe and location bloom.
- [src/ui/board.ts](src/ui/board.ts) — phone layout, safe pile geometry and touch-aware click callback.
- [src/ui/app.ts](src/ui/app.ts) — first-touch inspection, Speed toggle, View Transitions.
- [src/ui/effects.ts](src/ui/effects.ts) — hit-stop, impact tiers, dream dissolve.
- [src/ui/reel.ts](src/ui/reel.ts) · [src/ui/pacing.ts](src/ui/pacing.ts) — rolling readouts and presentation speed.
- [docs/visual/audit-report.json](docs/visual/audit-report.json) — machine-readable audit results.

---

*Older releases are recorded in git history; the first commit (`f943ba7`) preserves the original prototype.*
