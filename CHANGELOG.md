# Changelog

All notable changes to **Lucid Dreaming** are recorded here. Entries put what players will notice first, with the engineering details underneath.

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
