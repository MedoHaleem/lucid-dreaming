# Lucid Dreaming

A solo card game about weighting your memories, facing dream scenes with six abilities, and trying to wake with more bright than dark in your memory.

See [CHANGELOG.md](CHANGELOG.md) for the player-facing and technical story behind the latest release.

This is the modular refactor of the `prototype 0.4` single-file game. The playable artifact is still one file, but it is now built from a typed, tested source tree:

```bash
npm install
npm run dev       # Vite development server
npm run build     # type-check, inline everything -> dist/index.html + zip-ready release/
npm run build:single # standard release + standalone release/Lucid-Dreaming.html
npm run build:single-only # only the standalone release/Lucid-Dreaming.html file
npm test          # full Vitest suite (game rules + DOM UI modules)
npm run test:e2e  # build + headless Chrome smoke and autoplay test
npm run test:tutorial # build + headless Chrome 14-step Guided Tutorial playthrough and screenshots
npm run test:media # build + verify embedded art and music decode/start offline
npm run test:visual # build + screenshots, contrast, focus, hover and hierarchy audit
npm run test:campaign # build + walk the campaign town, talk to a patient, play their dream, come back
```

`dist/index.html` is self-contained: CSS, JavaScript, all 335 embedded images, 135 audio tracks, 10 videos and four bundled fonts (Caveat, Cinzel 600/700 and Cinzel Decorative 700) are inlined, and the page makes no external asset requests. The original prototype is preserved in the first git commit (`f943ba7`) for comparison.

### Share it as a zip (offline, no server)

`npm run build` finishes by running `scripts/package-release.mjs`, which verifies the single-file build has no external references and creates:

```text
dist/index.html                          the whole game, one file
release/Lucid-Dreaming/index.html        same file in a clean folder
release/Lucid-Dreaming/media/            optional copies of the embedded art/audio/fonts
release/Lucid-Dreaming/README.txt        short how-to-play / troubleshooting note
release/Lucid-Dreaming.zip               zip with index.html, README.txt and media/
release/Lucid-Dreaming.html              standalone single HTML file (with --single / build:single)
```

The art and music are **inside `index.html`** as embedded `data:image/webp` and `data:audio/mpeg` payloads (335 images, 135 audio tracks, 10 videos and four bundled fonts), which is why the single file is ~49 MB. The `media/` folder is an optional duplicate of those assets for inspection or reuse — the game still runs if you delete `media/` and share only `index.html`.

Send `release/Lucid-Dreaming.zip` (or zip the `release/Lucid-Dreaming/` folder yourself). The recipient only has to **extract the archive and double-click `index.html`** — no install, internet connection, local server or sibling files are needed. A modern Chrome, Edge, Firefox or Safari browser works from `file://`; the first click unlocks sound, and the built-in Sound button can mute it. The archive uses a dependency-free Node zip writer, so `npm run build` produces it on Windows, macOS and Linux. `dist/` and `release/` are build outputs and are git-ignored.

### Just one HTML file

If you want to send a single file instead of a zip, run either:

```bash
npm run build:single        # or: npm run build -- --single
```

This keeps all the standard release outputs and also writes **`release/Lucid-Dreaming.html`** — the exact self-contained build with all 335 images, 135 audio tracks, 10 videos and all four fonts embedded inside. Recipients only need that one file: double-click it, no unzip or media folder required. To produce *only* the single file (and skip `media/`, `README.txt` and the zip), use:

```bash
npm run build:single-only   # or: npm run build -- --single-only
```

## Architecture

```
src/
  main.ts                    bootstraps the browser app
  game/                      DOM-free rules
    dream.ts                 the deep Dream module and its public interface
    contracts.ts             internal DreamContext shared by rule modules
    zones.ts                 card zones, moves, freshness, face-up, finality, alignment
    abilities.ts             Ask for Help, Fight, Embrace, Challenge, Run, Collapse
    powers.ts                ally powers (8 base + 4 expansion)
    locations.ts             location rules and their restrictions (15 base + 7 expansion)
    enemies.ts               enemy dark-phase rules (8 base + 4 expansion)
    fear.ts                  YOUR WORST FEAR and Boss Fear lifecycle
    expansion.ts             dual-mode pools, Lucidity Depths 0–V, expansion metadata/runtime
    scoring.ts               values and the three +5 contests
    preview.ts               pure end-turn consequence + target-delta selectors
    headless-host.ts         DreamHost adapter for tests and tools
    sim.ts                   real-engine Monte Carlo policy/simulator for balance tuning
    types.ts, random.ts, memories.ts
    campaign/                The Banisher: each patient's cards and deck, their story, saved progress
  ui/                        browser adapter only
    app.ts                   setup/game screen coordination and input gating
    browser-host.ts          implements DreamHost: highlights, dialogs, animations
    board.ts                 stage geometry, card states and DOM card elements
    card-art.ts              Starry Night card / backdrop registry (base + expansion faces/backs)
    card-tooltip.ts          floating reading-text tooltip for board cards
    ornaments.ts             sun, crescent, cypress and impasto vector ornaments
    flow-field.ts            DOM-free ambient current + canvas pointer reaction
    particles-config.ts      sky profiles and event-burst blueprints
    particles-stage.ts       Canvas 2D fear aura and event bursts, mounted only while active
    effects.ts               resolver cues, tiered impacts/hit-stop, actual-card SVG dissolve
    reel.ts                  zero-timer slot-reel numeric updates (textContent stays exact)
    pacing.ts                1× / 2× player-controlled presentation pacing
    feel-canvas.ts           one clamped-DPR pooled canvas: stardust, targeting arcs, intent tethers
    audio.ts, sound-assets.ts adaptive trio, sound effects and mute control
    dream-audio-engine.ts    low-pass filter graph, subconscious modes, procedural micro-synths
    dream-synth.ts           zero-asset DreamSynth chimes, bonus triad and noise whooshes
    expansion-audio.ts       six expansion tracks, scene-threat selection and waking stingers
    lucidity-dial.ts         double-sided Lucidity Dial reference/status card
    dialogs.ts               option, fan, order, summary, journal, pile and ending overlays
    setup.ts                 intro, memory-ranking and expansion setup screens
    expansion-config.ts      five-step expansion start wizard: Edition, Pool Mode, Depth 0–V, Boss, Summary
    tutorial/                Guided Tutorial: script, director, overlay, HUD, preview, prompts, preset
      script.ts              the 14 steps: spotlight selectors, coach copy, allowed input, triggers
      director.ts            strict gating state machine, nudge events and completion
      overlay.ts             coach panel, dimmer, spotlight rings, score preview and waking cleanup
      preset.ts              fixed 1..10 ranks, seed 20260401, 3 locations, 11-card vision order
      hud.ts, score-preview.ts  tutorial-only HUD anchors, shared teardown sweep and allowed-target preview badges
      prompts.ts             shared upgrade-dialog and bright-refresh prompt-title predicates
    spec/
      registry.ts            auto-discovers the presentation layers in ./layers
      waking-ceremony.ts     skippable sequential memory→contest waking tally and outcome backdrops
      layers/*.layer.ts      tactical preview, restrictions, bookmarks, contest HUD,
                             materiality, fear-imminent pile, weight tiers
    campaign/                The Banisher on screen
      campaign-screen.ts     town or patient list, talks, ending; knows nothing about 3D
      conversation.ts        the talk panel
      town-sound.ts          what is heard in the town and in talks
      pad-menu.ts            gamepad for everything that is not the street
      town-stage.ts          the interface between the campaign and the 3D town
      town/                  the walkable town: the only folder that imports Three.js
        layout.ts, motion.ts where things stand; walking, collisions and the camera
        town.ts              builds the place from buildings.ts, vehicles.ts and kit.ts
        view.ts, shaders.ts  draws it and paints it over in brush strokes
        people*.ts, pose.ts  the banisher, the patients and the townspeople, and how they move
        strolls.ts           the strolls of the townspeople, and how they make way for the player
        ending.ts            the shots of the ending: who stands where, the camera and the light
        dreams.ts            the same for the dreams the patients tell, in dream-rooms.ts with dream-models.ts
        pace.ts              finds the sharpest picture the device keeps up with
        stage.ts             ties it together behind town-stage.ts
    card-face.ts, dom.ts     card markup + view transitions / DOM helpers
    styles.css               base Starry Night sheet with the 3D-safe leaf compositing pass
    setup.test.ts            tap/drag ranking, undo history, focus restoration
  styles/tutorial.css        tutorial backdrop, spotlight rings, coach panel and HUD anchors
  styles/expansion.css       expansion cards, start wizard, Lucidity Dial and expansion overlays
  styles/spec-*.css          layer stylesheets, loaded after the base Starry Night sheet
    spec-typography.css      self-hosted Cinzel / Cinzel Decorative typography
    spec-materiality.css     typed @property tilt math + triple-layer collector foil
    spec-atmosphere.css      film grain, astrolabe, location-reactive bloom
    spec-balance.css         contest fulcrum needle, 44px scale target and lead-flip highlight
    spec-mobile.css          touch dock, View Transitions, pace HUD
    phone-board.css          one-screen phone board (loaded last), keyed off #wrap[data-board="phone"]
    spec-touch.css           coarse-pointer targets, safe areas, drag feedback
    spec-feel.css            named-card View Transitions, two-step touch lift, stardust-over-sheet layer
    spec-feel-canvas.css     pooled canvas overlay and the crimson end-turn fear warning
  test/helpers.ts            deterministic setup helpers for rule tests
```

### The seam

The browser and tests drive the same small interface:

```ts
const dream = new Dream({ ranks, host });
await dream.start();
await dream.play(actorId);
await dream.endTurn();
await dream.openLockedRoom();
const snapshot = dream.snapshot;
```

Everything the browser needs to draw comes from the immutable, plain-data `snapshot`: card faces, zone membership, actor availability and reasons, score, log, and outcome. The browser returns choices and renders events through `DreamHost`; it never changes game state.

`HeadlessHost` records every event and choice request, so rule tests run complete turns without a DOM or timers. `BrowserHost` turns the same requests into board highlights and dialogs. See [ADR 0001](docs/adr/0001-dom-free-dream-core-with-host-seam.md).

### The five deepenings

| Review candidate | Where it lives now |
| --- | --- |
| Give the dream a headless seam | `Dream` + `DreamHost`; adapters in `src/ui/browser-host.ts` and `src/game/headless-host.ts` |
| Make each ability whole | `src/game/abilities.ts`: each ability owns text, availability, refusal, cost, and base/upgraded resolution; `powers.ts` does the same for ally powers |
| Let each location own its rules | `src/game/locations.ts`: arrival, restrictions, dynamic tone, after-dark steps, draw count and card text sit in one rule entry |
| Give card movement one owner | `src/game/zones.ts`: every zone move and invariant goes through `DreamZones`; DOM fields live only on stage elements in `board.ts` |
| Give YOUR WORST FEAR a lifecycle owner | `src/game/fear.ts`: appearance growth, Mom reset, escape credit, banishment exception, crumbling and waking conditions |

The UI no longer decides legality. `snapshot.actors` carries `playable` and `whyNot`; the board only renders those answers and forwards clicks.

### Game-feel layers

The game-feel pass adds presentation and readability without moving a single rule out of the DOM-free core. The snapshot stays plain JSON: `cards[id].origV`, `origTone` and `altered {pacified, drained, transmuted}`, plus `visionKnowledge {known, topThreat}` for the Lucid Bookmarks, are serialisable metadata that the layers read but never mutate.

- **Resolver cues and VFX.** The 12 resolver moments (Dentist, Devil, Mom, Soul Mate, Bully, Childhood Home, Happy Place, Nursing Home, Dormitory, Work Place, Best Friend, Hell) emit typed cues with source/target ids; `effects.ts` plays the WAAPI/CSS recipes (ghost cards, tethers, auras, sweeps, embers) and always cleans up its temporary nodes. Legacy cue names are unchanged. `fear-imminent.layer.ts` keeps the crimson `.visions-fear-imminent` throb on the visions pile whenever the known top card is the fear, base or boss.
- **Tactical preview.** `src/game/preview.ts` computes the end-turn consequence purely from a snapshot: execution badges for dark cards and Night Terrors, probabilistic threat arcs, location round status (Backseat Driver, Landlord and Neighbor in acting order, marked “?” when hidden cards or chance can still change it), after-dark places, Toy Store pin (flagged when projected), and the `Jolt Awake` treatment that names the fear in the scene. `tactical-preview.layer.ts` also mounts a `Preview scene end` toggle so touch/keyboard players can pin the arcs and numbered causal legend (“your Ex → 2 allies may be pushed back”), and keeps a persistent `role="status"` fear banner explaining that ending the scene wakes you. The same module simulates a hovered target's memory-delta for Embrace, Make Peace, Reshape/Collapse and Ask for Help recruit (marked “if recruited”).
- **Diegetic restrictions.** `restrictions.layer.ts` draws Hospital flatlined AP pips, Grave “Tomb-bound” roots, Prison iron bars, and the School Playground Challenge spotlight. Only the Hospital replaces the held AP HUD; other locations keep the board's own counter.
- **Lucid Bookmarks and contest scale.** Known top/bottom visions (from Fight/Home/Run returns, Mom, Devil, Dad, Lucid Sight and cancelled fans) get coloured 2px stack slices and a popover that never names unknown cards; shuffles clear the knowledge and scatter the glints. The top `#contest-scale-bar` shows the three live `+5` contests with a click/tap-or-hover breakdown; counts and totals roll like slot reels while their accessible text stays exact. A central sun-vs-crescent `#contest-needle` rides a balance track and settles with the heavy 1410ms `--spring-scale` when the waking balance shifts; a `+5` lead flip gets a medium impact plus `.is-lead-flip`. A 44px `#contest-scale-hit` wrapper, progressive anchor positioning for the drawer and a responsive compact rail keep the HUD reachable without changing its layout footprint. On phones the slice rail tucks onto the pile lip so it cannot push the VISIONS label into the next column.
- **Card materiality.** `materiality.layer.ts` adds typed-`@property` pointer tilt (no per-frame descendant cascade) and a triple-layer collector foil — color-dodge spectral ribbon, counter-rotated ridge diffraction and screen specular — under the reading plates. Bright/upgraded cards get an idle specular drift that holds still while a turn plays (the two blended passes move only on the card you tilt); coarse pointers opt into DeviceOrientation shimmer on the first setup gesture and never touch the sensor on desktop. Imaginary Friend's transmuted cards turn their conic prism border continuously with a typed `--spin` (5s linear, static under reduced motion). Rest-wake, candidate and contest-warning pulses are pre-painted shadows whose `opacity` alone animates; cards settle with the 525ms lift and 690ms flip `linear()` springs. Dark cards keep their matte ink vignette, fear has three void/fracture stages, rest tiers use “Rests 3” / “Rests 2” / “Wakes Next”, and value-delta ghosts show the struck original numeral and Pacified / -2 / New Light pills. `.card` itself stays free of resting opacity/filter so `preserve-3d` and the status pills survive; dimming and shadows live on the leaf faces.
- **Audio.** `dream-audio-engine.ts` builds the adaptive trio module and a master chain with a low-pass `BiquadFilterNode`, `StereoPannerNode` and `DynamicsCompressorNode` limiter (`lucid` 20 kHz, `submerged` 440 Hz for dark turns, Grave/Hospital and open `showCards` fans, plus a 0.55s 440→20 kHz `awakenSweep`). `dream-synth.ts` adds the zero-asset DreamSynth: triangle rank chimes 1–10 (dark sawtooth variant), score triads, three rising `+5` bonus chimes (330/392/523 Hz), band-pass white-noise whooshes on flips and Run draws, and a 45ms per-key cooldown over a shared 1s noise buffer. All voices respect mute/fast/silent and never break `file://` playback; the existing glass chime, paper riffle, heartbeat, warm pads and waking chime remain.
- **Rituals.** Memory ranks 8–9 get `data-weight-tier="heavy"` and 10 `"apex"` in the setup grid and persist onto face-up board cards (a face-down card never shows its tier); the numeral circle lights up in place, with the badge staying absolutely anchored so every card keeps the same size and position. The skippable waking ceremony is now a sequential tally: accumulated `memory` cards pulse left-to-right every 300ms with stardust trails to the Bright/Dark counters, each contest then resolves at 420ms intervals on the balance beam (Companions → Memories → Places) with a rising bonus chime and medium impact, and only after all three settle are the reels snapped to the authoritative totals, the contest needle marked `.is-settled` and the dawn, troubled-glitch or unsure-fog banner revealed. A `2×` pace halves memory/contest beats to 150/210ms; `?fast=1` stays near-instant and reduced motion uses ~50ms beats with a 300ms hold. Every step, timer and pulse class is cleaned up on skip/reset.
- **Juice stack.** Impacts are tiered: small hits (Business Partner drain, Favorite Toy pacify, Work Place fatigue, a dark singe) freeze their cards for 50ms then shake ±2px/200ms; medium hits (Collapse, Ex lock, boss slam, a `+5` lead flip) use 65ms and ±4px/300ms; large hits (YOUR WORST FEAR entering or escalating, its 4th-appearance shatter — 5th in Mode B — or a nightmare jolt) use 95ms, ±8px + ±1° over 500ms and a 120ms crimson edge vignette. The stage shake runs as a WAAPI `translate`/`rotate` animation on `#stage` (CSS-variable fallback where WAAPI is stubbed) so card layout transforms are untouched. Collapse, guardian-angel banishment and fear crumble warp the actual card through one shared on-demand `#dream-dissolve` `feTurbulence → feDisplacementMap` filter (ramping to 460 while fading and lifting), then restore its filter/opacity/translate and reset the displacement to 0. Fast mode and reduced motion skip the stop, shake, vignette and dissolve.
- **Pooled canvas, targeting & intent.** A single fixed, pointer-transparent `<canvas id="fx-canvas">` is lazily mounted at body level with DPR clamped to 2 and a 120-slot ring buffer. One rAF pass emits gold/lavender stardust bursts on transmutation and banishment, memory trails into the score readouts, a glowing quadratic targeting arc from the acting ability to the pointer (magnetically snapping to a `.cand` centre within 36px with a pulsing reticle), and pulsing violet tethers from each in-scene enemy to every ally it may push back into the visions, shown while hovering an enemy or End turn. The loop sleeps when idle and is inert in `?fast=1`/reduced motion. A persistent crimson `#bEnd` warning appears while fear is in the scene.
- **Flight and tabletop.** Board cards glide between zones (`scene → memory`, `lockedRoom`, etc.) on their own 690ms `--spring-flip` `transform` transition. They do not use View Transitions, because starting and ending one repaints the whole page. Setup `.rk` ranking edits do use named View Transitions. Scene and memory cards settle at deterministic ±2.6° resting angles (function `restingAngle`); resting abilities keep their functional 90° orientation and fans stay upright. Interrupted transitions never leak rejections.
- **Frame budget.** Three rules keep the board cheap to draw. Endless pulses step 10–20 times a second on one shared 100ms grid (`ambient-pacer.layer.ts`), so the browser can sleep between them. Anything that moves uses `transform`, `translate` or `opacity`; animating `box-shadow`, `border-color` or `left` repaints a whole surface every frame. The scenery has its own layer, and visible cards keep theirs while `#stage.is-acting` is set, so a landing card does not repaint its neighbours.
- **Celestial atmosphere.** Self-hosted Cinzel / Cinzel Decorative carry the title, rankings, medallions and ritual banners; the Starry Night reading voice (italic Georgia for card names, humanist sans for rules) stays. A low-opacity inline `feTurbulence` film-grain veil breaks up dark-gradient banding. Behind the cards sit an `--atmo`-reactive bloom and a faint (~6%) sacred-geometry astrolabe with dotted rings and moon phases that advances `+30°` each round with a spring transition (`--astro-rot`), safe under reduced motion. The upper-sky wash is keyed to `activeLocation` (`data-location`): warm astral gold-indigo for Heaven and Childhood Home, crimson-plum for Hell/Prison/Grave, and bright/dark/neutral alignment hues in the Dormitory. No extra image requests are made.
- **Touch, pacing and setup ergonomics.** Under 760px the whole turn fits one screen and the page never scrolls. `src/ui/phone-layout.ts` sizes it to the browser's smallest visible height (`100svh`): five pile tiles, the location as a banner, the scene, a 4×2 grid of ability and ally tiles, and the turn bar. The scene is the elastic row: it prints rules when its cards are at least 168px tall and names only when it is crowded. Nothing on the board prints under 12px, and any face-up card opens its full text in the `#touch-peek` sheet. The sheet has `Close` and `Play`/`Choose` buttons and shows a projected contest delta for chosen targets; a second tap or an upward touch drag >40px also commits, and a tap outside or Escape closes it. While a target is being picked the turn bar names the pick and offers `Cancel`. The journal, sound, speed and Lucidity Dial sit behind the menu button, and the locked room opens from its own pile. Preview scene end pins the tactical overlay. Setup adds drag-to-swap/move, named-card View Transitions and one-step Undo. A `Speed: 1×/2×` HUD toggle shortens waits (persisted), and guarded same-document View Transitions crossfade setup → rankings → board in modern browsers. `#bAudio`/`#bSpeed` are persistent 44px controls; coarse-pointer targets and safe-area padding cover the rest. Reduced motion swaps springs for a ~150ms ease, stops loops and skips flight/shake/dissolve.

Each layer lives in `src/ui/spec/layers/*.layer.ts`, is auto-discovered by `mountSpecLayers` (`src/ui/spec/registry.ts`) and receives `init/onReset/onSync/onCue/destroy` hooks from the board. Adding a layer is additive: it owns its DOM overlays and its `src/styles/spec-*.css` file. Layers never edit `Dream` or its zones; every piece of UI state is derived from the snapshot or plain DOM. Two deliberate interpretations are worth knowing: Dad's `deckShuffle` riffle keeps bookmarks because reordering the top five is public information, and `simulateMemoryDelta` projects memory from the current board without guessing random dark-phase removals (Neighbor's location banish is the one deterministic exception the preview models).

### Guided Tutorial ("The First Dream")

The Title screen carries two top-level modes side by side: **New Dreamer** and the permanently available **Guided Tutorial** button. Until the tutorial is completed, the latter shows a small `First Time?` (`.tut-badge`) pill; after completion only the pill is removed. Launching the tutorial skips setup and ranking and deals the fixed `1..10` ranks immediately, with a `?fast` build unaffected in rules.

- **14 steps, 3 scenes, ~3–4 minutes.** The curated preset (`src/ui/tutorial/preset.ts`, seed `20260401`) plays Tree house (rounds 1–2) → Hell → Childhood Home. It keeps the validated opening `bmem:5` (value 6), `enemy:roommate` (2), `dmem:2` (3) and the rest of the exact 11-card order, so the printed numbers are real: Embrace on `bmem:5` previews `+6 Bright`, `Memories Contest: 0 → +5` and `+11 Bright total`, and the scripted Make Peace / direct-End-Turn paths finish at **Bright 53 / Dark 11, “You wake at peace”**.
- **Guidance on the real board.** The overlay dims the table (`.tutorial-backdrop`), rings every active target (`.tutorial-focus`, lifted to z-index 960 above the dimmer) and adds tutorial-only HUD anchors (`#score-hud`, `#memory-zone`, `#locked-room-zone`, `#contest-hud`, `#ap-counter`). A glass coach panel reports `Step X of 14`, optional `Continue →` and an always-available `Exit Tutorial`; it repositions horizontally and, on phones, flips between the top and bottom edges. While a dialog is open the panel moves to `<body>` above the veil (z-index 5100) so its copy and Exit stay readable and clickable. Off-target clicks shake the panel (`.tutorial-coach-nudge`) and never mutate state. At the Step 3 picker only the allowed `bmem:5` candidate carries the `.score-preview-badge` (`+6 Bright`, `Memories Contest: 0 → +5`, `+11 Bright total`); forbidden candidates no longer show misleading score totals, while free play and general previews keep badging every candidate.
- **Strict gating, then free play.** Steps 1–13 accept only the scripted actor, card, option or chrome control: Escape and empty-space clicks cannot cancel a strict picker or option dialog, and the off-script `Dream journal`, `Sound`, `Speed` and `Preview scene end` controls nudge the coach without opening the journal, muting, changing pace or opening the preview. The Step 6 bright-reveal refresh and every summary dialog are answered automatically (summaries stay open for a readable 1200ms beat at 1×, halve at 2×, and are immediate under `?fast`), Step 8 asks for `your Guardian Angel` then the `recruit` option, Step 9 banishes `dmem:3`, and Step 13 spotlights `.upgrade-modal` on both dialogs (`You grow stronger` → `Upgrade which ability?`) and allows any upgrade the offer lists — evolve an ability, add an ally slot or gain +1 action. Step 14 removes the dimmer and all focus rings and restores the chrome controls and leaves the board ungated for the final turn. The player can still choose a different ending in free play, so the score is read dynamically rather than hard-coded.
- **Waking, completion and replay.** The standard Waking Score & Contest Breakdown opens with tutorial CTAs: `Start Your First Real Dream` (normal setup, ranking and an ungated board), `Replay Tutorial` (a fresh deterministic run), `Main Menu` (Title) and `Read the dream journal`. Completion stores `ld_tutorial_completed = "1"`; it is the only key the tutorial touches and is also set on a defeat by YOUR WORST FEAR, so the `First Time?` badge stays gone after any wake. `Exit Tutorial` — mid-pick, mid-dialog or mid-summary — aborts the run cleanly, strips every `.tutorial-*` node/class and temporary HUD anchor, hides the veil and returns to Title with `New Dreamer` fully ungated. Replays from Title or the ending CTA restart at Step 1 with 3 AP, 0/0 and the same opening deal.
- **Known product limits.** The preset deals no Locked Room card, so Step 10 rings the empty `#locked-room-zone` and `#contest-hud` while the coach, docked at the bottom to keep both clear, explains the rule and the three Contests; there is no interactive unlock to perform. `dmem:3` is banished and does not score; the recruited Guardian Angel wakes into memory at half printed value (rounded up: 2, adding 2 Bright value) while still counting as an ally body in the Allies/Enemies contest (4 allies, 1 enemy), and the final memory order depends on the path. If storage is blocked the badge may reappear after completion (the run itself still completes normally).

`npm run test:tutorial` builds `dist/index.html` and plays the whole 14-step tutorial in headless Chrome from a clean profile: top-level entry and badge, every step's spotlight selectors (present, non-zero box, in viewport, lifted above the backdrop, not covered by the coach panel), the single allowed Step 3 preview badge on `bmem:5`, auto-refresh/auto-dismissed summaries, both upgrade dialogs, free play, the 53/11 waking sheet, `ld_tutorial_completed`, Main Menu persistence, deterministic replay, the Replay Tutorial CTA, Escape/outside-click picker resilience, a real-mouse Exit Tutorial click while a picker is open, same-tick double-clicks on Embrace/Challenge/End Turn/Run, and a normal ungated New Dreamer afterwards. A dedicated 390×844 mobile pass goes Title → Guided Tutorial → Step 1 Continue → Step 2 Embrace → Step 3 picker and asserts the coach panel, all three candidate cards and the single badge are visible in the viewport with 0px² panel overlap. It writes screenshots plus `steps.json`/`report.json` evidence to `%TEMP%/lucid-tutorial-smoke-shots` (`TUTORIAL_SHOTS_DIR` overrides the folder; `TUTORIAL_HTML` points at a built or extracted `index.html`).

### Expansion — Shadows of the Subconscious

**Shadows of the Subconscious** is the modular expansion, launched from the setup screen's **Expansion** entry. The full-screen start wizard (`src/ui/expansion-config.ts`), revealed behind the title sun, walks through **Edition** (Full Collection or Wave 2 Standalone), **Pool Mode** (Dream-Weave Draft or Deep REM Marathon with 10+10/15+15/20+20 memories), a cumulative **Lucidity Depth** 0–V, an optional **Boss Archetype** and a **Summary** before handing off to memory ranking; every choice, default and rule is unchanged, and base-mode setup is untouched. Gflow-generated step backdrops and edition illustrations ship as `src/assets/backgrounds/wizard_*.webp` (raw prompts and `batch.json` in `assets/wizard-raw/`, rebuilt with `scripts/build-wizard-art.mjs`). It prints as **74 cards with zero token cards** (`src/game/expansion.ts`). Wave 1 has 34: 5 bright and 5 dark memories, 4 allies, 4 enemies, 7 locations, 4 Night Terrors, 4 Boss Fear archetypes and the double-sided **Lucidity Dial** / Uncut Multiset reference card. Wave 2 has 40: 5 bright and 5 dark memories, 4 allies, 4 enemies, 14 locations, 4 Night Terrors and 4 Boss Fear archetypes. **Wave 2 Standalone** plays the base game plus Wave 2 only: 12 allies, 12 enemies, 29 locations, 4 Night Terrors, 4 Boss Fears and up to 15+15 memories. Card copy sits beside its rule in `powers.ts`, `enemies.ts`, `locations.ts` and `expansion.ts`; the board uses distinct expansion card faces and backs, a floating reading-text tooltip (`card-tooltip.ts`), an adaptive six-track expansion soundtrack (`expansion-audio.ts`) and a dedicated stylesheet (`src/styles/expansion.css`). Flipping the Lucidity Dial shows the active Depth rules on Side A and live breach, Run cooldown, Night Terror and Post-Dark Collapse status on Side B (`lucidity-dial.ts`).

- **Mode A — Dream-Weave Draft.** Each ally and enemy value bracket keeps 2 of its 4 cards (3 in Wave 2 Standalone), for 8 allies and 8 enemies; locations draft 7 bright + 7 dark + 1 uncertain (15 places); 10 of the 20 bright and 10 of the 20 dark memories (15 each in Wave 2 Standalone) are sampled and ranked 1–10; the Locked Room starts with 3 cards (4 at Depth II+, first card face-up); Night Terrors scale `0 / 1 / 2 / 3 / 4 / 4` across Depths 0–V; and Classic Fear crumbles on its 4th appearance.
- **Mode B — Deep REM Marathon.** All 16 allies, 16 enemies and 36 locations are in play (12 / 12 / 29 in Wave 2 Standalone). Rank 10+10 sampled memories (`1–10`, 4 Locked Room cards; 6 at Depth II+) or enable **15+15 Extended Memories**: rank 15 memories per side with the printed 15-slot Rank Multiset `1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10` (83 points per side; Quick-Start defaults fill `1–10` and `2, 4, 5, 8, 9` on #11–15) and start with 5 Locked Room cards (7 at Depth II+). **20+20 Uncut Memories** (Full Collection only) rank all 20 memories per side with two sets of `1–10` (110 points per side) and start with 6 Locked Room cards (8 at Depth II+). Night Terrors scale `0 / 2 / 4 / 5 / 6 / 8` (at most 4 in Wave 2 Standalone), and Fear — Classic or Boss — crumbles on its 5th appearance (6th with 20+20).
- **Lucidity Depths 0–V (cumulative).** **Early Lucid Spark** starts Depths 0–III with 1 chosen ability upgrade that counts toward the total upgrade cap of 3 per run; Depth IV+ keeps the total cap at 2 without Lucid Spark. **Light Rest** readies Ask for Help and Challenge next round (rest 1) while Fight, Embrace, Run, Collapse and ally powers still rest 2. The rules stack from Depth 0 through the chosen Depth; the full text lives in `LUCIDITY_DEPTHS` (`src/game/expansion.ts`).
  - **Depth 0 — Lucid Threshold.** Expansion pools only; 0 Night Terrors; Classic Fear (`15 → 17 → 19`, or `→ 21` in Mode B and `→ 23` with 20+20); no penalties.
  - **Depth I — Subconscious Drift.** Memories originally ranked 8–10 gain **Repressed** (dark) or **Fragile** (bright), including memories ranked 8–10 on the Uncut multiset; 1 Night Terror in Mode A, 2 in Mode B.
  - **Depth II — Deep Vault.** Extra Locked Room cards at setup (+1 in Mode A, +2 in Mode B); **Waking Dark Breach** moves the highest-value dark cards still locked into memory at waking — up to 2 in Mode A, 3 in Mode B, 4 with 20+20; **Dark-Place Fatigue** rests a chosen ready core ability 1 on the first dark location of the run (the first two in Mode B); 2 / 4 Night Terrors.
  - **Depth III — Lucid Fracture.** Classic Fear is replaced by a Boss Fear: on appearance, choose 1 ready core ability to rest 1 (rest 2 at Depth V). Run is blocked in two consecutive scenes. **Post-Dark Collapse** makes the single highest-value surviving enemy resolve its dark effect before unupgraded Collapse (Reshape bypasses it); 3 / 5 Night Terrors.
  - **Depth IV — Remnant Exhaustion.** 4 / 6 Night Terrors. **Heavy Recovery** makes unupgraded Embrace and Collapse enter rest 3 (Make Peace and Reshape still rest 2) and disables Light Rest (Ask for Help and Challenge enter rest 3). **Exhausted Resolve** caps Fear upgrades at 2 per run, awarded on the first two successful Fear escapes (even after an earlier appearance drifted via Run).
  - **Depth V — Eclipse of the Mind.** **Enduring Nightmare** starts the Boss Fear at 17 (`17 → 19 → 21`, or `→ 23` in Mode B and `→ 25` with 20+20) and rests the chosen ability 2 on appearance. **Total Breach & Fatigue** breaches every dark card left locked at waking, triggers Dark-Place Fatigue on every dark location's first arrival and rests the chosen ability 2, and makes Dark win all tied contests; 4 / 8 Night Terrors.
- **Revised cards.** **Allies:** Older Sibling reveals the whole Locked Room before an optional swap of one unanchored non-Fear scene card, pacifying any dark card it locks at value 0; Therapist is modal (swap bright/non-Fear dark values, clearing Fragile and, below 8, Repressed — or give a bright card +3 and clear Fragile); Favorite Teacher refreshes up to two other resting actors and grants +1 action this round while Fear or a Night Terror is in the scene; Weighted Blanket anchors up to two bright scene cards for the scene (+1 value each). **Enemies:** Inner Critic turns only a bright memory worth 6 or less, falling back to −3 on the highest unanchored bright scene card; Landlord flips one random face-down locked card face-up before releasing the highest face-up dark card; Cynical Relative reverts only unanchored *transmuted* scene cards to dark and restores unanchored pacified scene cards plus at most one pacified memory worth 6 or less; Debt Collector self-escalates (+2, max 6) and tucks itself two cards beneath the top of the visions instead of creating token copies, then rests one random ready core ability or ally for the whole next round at value 6. **Locations:** Courtroom blocks Embrace and Ask for Help (including borrowed ones) while recruited allies keep their powers; Empty Subway checks after dark cards act and turns the lowest unanchored bright memory worth 5 or less; Locked Attic, Infinite Library, Campfire, Quiet Rooftop and Mirror Hall keep their roles. **Night Terrors and Boss Fears:** Make Peace can target Night Terrors (value 0, pacified, still counting toward its printed contest); unupgraded Embrace cannot; Sleep Paralysis blocks Run and taxes each core ability after the first by +1 action while Crumbling Teeth taxes only the first core ability each round to rest 3; Void banishes the top non-Fear vision (and drains 2 from the highest unanchored bright scene card if dark) and resists unupgraded Collapse; Doppelgänger gains +2 value per unpacified enemy in memory and copies the highest-value enemy's dark effect in the dark phase; Clock and Warden are unchanged apart from the shared chosen-rest appearance trigger. **Cross-compatibility:** Tree house falls back from Favorite Toy to any value-2 ally in the visions; Childhood Home counts Weighted Blanket and Stargazing On A Clear Night as hearth cards; Favorite Toy cannot target Repressed cards; Make Peace can also save Repressed dark memories at value 0 (pacified).
- **Errata carried with the expansion.** The draw phase resolves vision reveals one at a time (immediate On Reveal / On Appearance triggers), then passive extra reveals, then first-visit Dark-Place Fatigue followed by On Arrival. The dark phase snapshots its acting queue once — dark memories, enemies and a Doppelgänger Fear, highest current value first, with dark memories before enemies on ties — so cards converted or dragged into the scene mid-phase do not act until the next turn, though enemies still present at Step 4 shove one random unanchored ally. Only the highest-value Dark Memory banishes a bright memory; each additional Dark Memory instead drains 2 from the highest unanchored bright scene card. While shuffling is blocked at the Infinite Library, shuffles are skipped with bookmarks intact and any card shuffled into the visions is inserted face-down in the middle. At waking, recruited allies move into memory at half printed value (rounded up) and still count in the Allies/Enemies contest; pacified Night Terrors remain in their printed contest; a Doppelgänger copying Debt Collector stays in the scene and rests one random ready actor before the scene-end waking check.
- **Rests and refreshes.** A rest caused by an effect always costs a usable round: the dark phase's rests (Debt Collector, Saboteur) keep the actor out for the whole next round, and an effect that rests a *ready* ability while you are using one never picks the ability in use. Prompts and plays are offered only when they can do something: the Campfire asks for a memory only when an actor can be refreshed, Travel Companion is not offered while Time Loop blocks its only effect, refresh picks at the Endless Stairwell skip actors already at rest 1, and Shadow Intruder limits Ask for Help to allies whose power can be used.
- **Locked Room.** You can open it once per run. Cards locked after that stay there until waking, where Waking Dark Breach can still move them. Time Loop keeps it closed while it is in the scene.
- **Global balance rules.** Waking with YOUR WORST FEAR in memory always ends in **“You wake troubled”** even when Bright exceeds Dark (Hard Nightmare Clause). Unupgraded Embrace halves a non-Repressed Dark Memory's value (rounded down) when moving it to memory; upgraded Make Peace still zeroes and pacifies any targetable dark card. Light Rest readies Ask for Help and Challenge next round unless Depth IV+ Heavy Recovery sets them to rest 3. Target previews mirror half-value Embrace and half-printed-value waking allies.
- **Physical tabletop orientation conventions (zero-token play).** Rotate resting cards 90° right for **Rest 1**, 180° upside-down for **Rest 2**, or 180° with 1 small marker for **Rest 3** (advancing one step toward upright each round); store **pacified** dark cards (value 0) 180° upside-down so the original value stays readable for Cynical Relative; place **transmuted** memories (Imaginary Friend) face-up in the Bright Memory column rotated 180° (or offset horizontally by half an inch); and print a subtle Quick-Start default rank numeral (`1–10`, plus `2, 4, 5, 8, 9` on #11–15) in the lower corner (or use numbered inner sleeves / a 1–10 mat) for custom runs.

### Campaign — The Banisher (prototype)

You are the banisher, who enters other people's dreams when they ask. Walk a small Egyptian riverside town at night, hear what keeps Mariam or Ustaz Kamal awake, and enter their dream: a normal game with 14 cards found nowhere else. One of those cards is always among the first, and you choose one of the patient's good memories to carry in. Wake them at peace and they sleep. Anything else can be tried again. Five townspeople work, walk and rest in the street around them; stop any of them for a word.

| | Walk | Look | Talk |
| --- | --- | --- | --- |
| Keyboard and mouse | `W A S D` or arrows, `Shift` hurries | Drag | `E` or `Enter` |
| Touch | Drag on the left side | Drag on the right side | Talk button, once close |
| Gamepad | Left stick, right trigger hurries | Right stick | `A` |

`Escape`, or `Start` on a gamepad, opens the options: volumes, controls, rules and credits. A gamepad works in town, talks and menus; dreams need a mouse, a keyboard or touch.

- **Patient decks** (`src/game/campaign/`) swap 14 of the 58 base cards for the patient's own, value for value. Base and expansion dreams never deal them.
- **The town** (`src/ui/campaign/town/`) is built in code, without textures. Each frame is drawn once for colour, stroke direction and depth, then repainted as brush strokes that stick to the surfaces, lit like thick paint and sharpened. Resolution adapts to keep the frame rate up.
- **The people** are modelled as code with [GeoMeshy](https://github.com/LucasLuchetta/GeoMeshy) in `assets/campaign-models/`; `scripts/build-campaign-models.mjs` turns those scripts into the shipped `.bin` files. Only changing a model needs GeoMeshy. Their references, and the town's, are in `docs/campaign/reference/`.
- **Without WebGL 2** the campaign shows a plain list of patients instead, and every dream can still be played.
- **Progress** is saved in this browser under `ld_campaign`. This includes a dream you are in the middle of, unless you leave it or begin again. A dream saved under different rules is dropped, and you can start that dream anew.
- **Music** was made with Flow Music from the prompts in `assets/music-raw/campaign/tracks.json` (`scripts/generate-campaign-audio.mjs`). `scripts/build-campaign-music.mjs` finds where each take repeats, cuts a seamless loop and writes `loops.json` beside the MP3s.
- **Ambience and effects** are arithmetic: `scripts/build-campaign-sounds.mjs` synthesises them, always the same way. `src/ui/ambience.ts` says what each place sounds like, `src/ui/foley.ts` what each card does, and `src/ui/campaign/town-sound.ts` directs the town.
- **The rooms behind the dreams** are photographs of the told dreams, made by the town's own renderer. `node scripts/build-dream-rooms.mjs` makes them again (it needs Python with Pillow); run it after changing `town/dream-rooms.ts`.
- **Every ending of a dream** can be photographed with `node scripts/waking-look.mjs <folder>`.
- **Card art** comes from the prompts in `assets/campaign-raw/batch.json`; `node scripts/build-campaign-art.mjs` turns the paintings into the shipped WebP files. It checks the gflow sign-in first.

To add a patient, add:

- in `src/game/campaign/`: their story in `story.ts` and a deck beside `mariam.ts` and `kamal.ts`;
- in `src/ui/campaign/`: a speaker name in `conversation.ts`, a voice and a keepsake sound in `town-sound.ts`, a place to stand in `town/layout.ts`, and a model in `town/people.ts`, with their pose and camera beside it;
- five pieces of music (`talk_<id>` and `<id>_core`, `_bright`, `_dark`, `_fear`) and card sounds in `src/ui/foley.ts`;
- pictures: `portrait_<id>.webp`, `entry_<id>.webp` and the card art.

The type check and the tests report most of what is missing, but not a missing picture.

To add a townsperson, add:

- in `src/game/campaign/townspeople.ts`: their id, name and a few short talks;
- in `src/ui/campaign/`: a pitch and a greeting sound in `town-sound.ts`, and their stroll in `town/strolls.ts`; `strolls.test.ts` walks it for minutes and reports every bump;
- a model: reference sheets in `docs/campaign/reference/references.json`, a script in `assets/campaign-models/`, and the face and file in `town/people.ts`.

 Design notes are in [docs/campaign/PRD.md](docs/campaign/PRD.md) and [docs/campaign/RESEARCH.md](docs/campaign/RESEARCH.md). [docs/campaign/SCRIPT.md](docs/campaign/SCRIPT.md) is the whole script with a brief for a writer.

### Starry Night visual system

The interface treats Vincent van Gogh's *The Starry Night* as a hierarchy rule rather than a filter:

- **Ultramarine recedes, cadmium gold points.** Deep Prussian blue, ultramarine, violet and umber form the backdrop, cards, plates and shadows (there is no pure `#000` in the stylesheet). `#ffd36a` is reserved for the bright `.fb` card frame, ready abilities, active `.cand` target rings and primary `.go` turn buttons.
- **Two silhouettes, one language.** Bright cards carry a concentric sun/star sigil, bright parchment plate and ochre-edged frame. Dark enemies and memories carry a crescent + cypress-flame sigil and a twilight reading plate; fear uses a crimson eclipse. Abilities stay quiet indigo until their `data-playable="true"` + `data-rest="0"` state lets them wear gold.
- **Painted around a hole.** Three gflow-generated night-sky backdrops are layered behind a radial mask and a calm central wash. The Dream Scene lane stays low-contrast while the outer perimeter keeps swirling cloud eddies and warm star clusters; four concentric impasto halo rings sit behind the Memory pile, and a matching halo fires when an ability refreshes. Dark cypress silhouettes frame the bottom-left ability bar and top-right Locked Room.
- **Card anatomy.** `.val` and `.tg` are anchored at the top, names use italic Georgia and dominate the plate, and rules sit on normal-weight sans-serif at 15px in enlarged reading cards. `.bd` parchment/twilight washes carry >9:1 measured contrast, while the inner frame radius is half the outer card radius. On phones the ability grid scales the base type up so a 108px ability card lands at ~12.3px base rather than micro-type.
- **Restrained motion.** A 2D flow field drifts 66 faint brushstroke dashes along four perimeter eddies (74% gold, 26% sparse indigo drift) and keeps the centre nearly still. It takes on a night, halo, ember or mist profile with the location. Event bursts (memory ribbons, fear aura, location flakes, ability wakes, unlocks) are drawn on a Canvas 2D overlay that exists only while one is running. Pointer proximity raises alpha and size only slightly and eases back out; `prefers-reduced-motion` paints a single static frame. Hover lifts actionable cards with a tinted shadow, keyboard focus has a double high-contrast ring, and resting/sideways or invalid abilities are dimmed on their leaf faces while the rest pill stays at full ink.

See [docs/STARRY-NIGHT.md](docs/STARRY-NIGHT.md) for the palette, prompts, interaction states and audit results. `npm run test:visual` regenerates the screenshots in [docs/visual](docs/visual) and checks contrast, overflow, accessible names, hover/focus states, ambient canvas output and the grayscale + blur pass.

## Adding rules

- **Ability**: add its key in `src/game/types.ts`, then one self-contained entry in `ABILITY_RULES` (or `POWER_RULES` for an ally power).
- **Location**: add its id in `src/game/types.ts`, list it in `LOCATION_IDS`, and add one entry in `LOCATION_RULES`.
- **Card data**: memories are authored in `src/game/memories.ts`; allies, enemies and locations keep their text next to their rule so card copy and behaviour change together.

## Tests

`npm test` runs the full Vitest suite across the game and UI modules. Coverage is by module seam rather than mock-heavy unit tests:

- `zones.test.ts` — ownership, reset, finality, held cards, recruitment and alignment.
- `fear.test.ts` — growth, crumble, escape credit, banishment routing, Mom's once-per-appearance lock.
- `abilities.test.ts` — costs, rest, upgrades, cancellation, action budget and School/Prison/Hospital/Grave restrictions.
- `powers.test.ts` — all eight ally powers, including Best Friend's borrowed ability list and Pet's bright-card set.
- `locations.test.ts` — arrivals, Store hold/return, dynamic Dormitory tone, and other location effects.
- `enemies.test.ts` — all enemy dark rules that change zones, values or actors.
- `expansion.test.ts` — dual-mode pool setup and Night Terror scaling, the 15-slot Uncut rank multiset, Lucidity Depths 0–V, the revised expansion allies/enemies/locations/Night Terrors/Boss Fears and errata (timing, breach, waking disposition and Make Peace interactions).
- `dream.test.ts` — full round transitions, locked room, upgrade offers, final scene and waking.
- `scoring.test.ts` — card values, contests, ties and uncertain places.
- `rule-regressions.test.ts` — one scenario per fixed rule bug: rests that cost a full round, the ability in use, cancelled plays, blocked allies, places, and the end-turn preview checked against the engine.
- `sim.test.ts` — the simulator bot's picks, cancelled plays, forks that hide face-down cards, attrition counting and repeatable card audits.
- `cues.test.ts`, `card-enrichment.test.ts`, `vision-knowledge.test.ts`, `preview.test.ts` — resolver cue timing/payloads, `origV`/`altered` flags, bookmark knowledge rules, and the pure end-turn/target-delta selectors.
- `dialogs.test.ts` — browser overlay markup and interactions in happy-dom.
- `setup.test.ts` — tap-to-rank, drag-to-swap/move, undo history, focus restoration and weight tiers.
- `expansion-ui.test.ts` — the five-step expansion start wizard (visited-only rail, detail panels, Summary jump-back, Esc/reopen, Wave 2 parity), 15+15 Uncut ranking with the 15-slot multiset and Quick-Start defaults, Repressed/Fragile badges, distinct expansion card backs/faces, board tooltips, the Lucidity Dial and expansion audio switching.
- `audio.test.ts`, `effects.test.ts` — adaptive music selection, sound cue mapping, procedural chimes/whooshes/limiter, tiered hit-stops, every visual cue, actual-card SVG displacement dissolve and stage atmosphere.
- `feel-canvas.test.ts`, `feel-integration.test.ts` — clamped-DPR pooled canvas, ring-buffer/idle-sleep/cooldown behavior, 36px magnetic snapping, enemy-to-ally tether pairs, named-card View Transitions with rejection handling, organic rest angles and flip-hook semantics.
- `reel.test.ts`, `pacing.test.ts` — slot-reel numeric updates that keep `textContent` exact, and 1×/2× pacing with persistence.
- `phone-layout.test.ts` and `board-mobile.test.ts` — one-screen phone geometry at seven stage sizes and up to ten scene cards, card bounds, action-grid rows and touch-pointer callback semantics.
- `phone-app.test.ts` — the phone controls against the real `index.html` shell: card sheet, pick bar and Cancel, menu, Lucidity Dial and the locked room.
- `spec/audio-circuit.test.ts` — master-filter + compressor graph topology, 440/20000 Hz subconscious targets, 1s noise buffer, rank/score/bonus/whoosh synth specs, 45ms cooldown, showCards/fan muffle and mute/silent fallbacks.
- `spec/tactical-preview.test.ts`, `spec/restrictions.test.ts`, `spec/readability.test.ts`, `spec/materiality.test.ts`, `spec/atmosphere.test.ts`, `spec/vfx.test.ts`, `spec/rituals.test.ts`, `spec/balance.test.ts`, `spec/expansion-layers.test.ts`, `spec/weight-tiers.test.ts` — every layer's DOM state, cleanup, reduced-motion and purity guarantees, including pinned preview/legend/fear banner, typed tilt props, foil layers, prism spin, opacity-only halos, gyro consent/teardown, grain/astrolabe/sky wash, hit-stop tiers, actual-card dissolve, contest needle/lead flips, sequential memory→contest waking tally, reels and touch toggles.
- `particles-config.test.ts`, `particles-stage.test.ts` — sky profiles, memory-ribbon traces, event burst schedules, dual-container lifecycle and timer cleanup.
- `flow-field.test.ts`, `ornaments.test.ts`, `design-system.test.ts`, `card-face.test.ts`, `board-states.test.ts` — the perimeter flow field, motif/halo markup, palette and contrast tokens, card scale thresholds, accessible card roles, lift/focus states and target dimming.
- `tutorial/` (12 files) plus `tutorial-app.test.ts` and `setup-tutorial.test.ts` — the 14-step script/director/host seam, strict gating and nudges (including the four chrome controls at Steps 1 and 14 and in standard games), auto-answered refresh with shared prompt-title predicates pinned against the real engine, auto-dismissed summaries (readable 1200ms default, `?fast` 0, override wins), upgrade-modal tagging, overlay/HUD anchors and layout, allowed-only Step 3 score preview, shared teardown sweep, title badge/entry, full App run and ending CTAs, mid-prompt/mid-dialog/mid-summary teardown, deterministic replay and touch bypass on strict steps.
- `flow-guard.test.ts` — the engine `_busy` mutex absorbs duplicate `play`, `endTurn` and `openLockedRoom` calls while a prompt/turn is in flight, without touching state, events or the pending choice.

`npm run test:e2e` builds `dist/index.html`, launches the installed Chrome/Edge (set `CHROME_PATH` to choose a binary), ranks both memory lists, plays a real ability, ends a turn, autoplays a complete dream through the browser UI, reads the journal, wakes, and starts over. `?fast=1` skips presentation waits for that run; the smoke test seeds `Math.random` and accepts `E2E_SEED` for reproducible runs.

`npm run test:tutorial` builds the single file and runs `scripts/tutorial-smoke.mjs` in headless Chrome from a fresh temp profile (clean `localStorage`), using `?fast=1`. It drives all 14 steps with DOM clicks, checks spotlight/layering/coach-panel geometry at every step (including the over-veil upgrade dialogs), captures screenshots at Steps 1, 3, 8, 10, 11, 12, 13, 14, the waking sheet, both Titles and the 390×844 phone pass (Step 1, Step 2 Embrace and the Step 3 picker with its single badge), then checks replay, the ending's `Replay Tutorial` CTA, mid-picker Exit teardown and standard New Dreamer. Evidence (21 screenshots, `steps.json`, `report.json`) lands in `%TEMP%/lucid-tutorial-smoke-shots` unless `TUTORIAL_SHOTS_DIR` is set. No external network requests, console errors or failed requests are allowed.

`npm run test:media` opens the game in normal (non-silent) mode with external HTTP/HTTPS blocked, checks that ranking art and board illustrations decode from embedded WebP URLs, unlocks audio with a real click, waits for all four full music tracks to decode and a track to start, and reports any audio/decode errors. Point `MEDIA_HTML` at an extracted `index.html` to run the same check against a release zip. Set `E2E_OFFLINE=1 E2E_HTML=<extracted>/index.html` for the full offline e2e journey against an extracted zip.

`npm run test:visual` launches the same built single file in a deterministic fine-pointer desktop environment at 1440×1100 and switches on touch emulation for a 390×844 mobile pass. It drives the real UI through ranking, a turn, target selection, a zoomed card preview, the Dream Journal and a crowded second-round board, and writes `docs/visual/audit-report.json` with **66 measured checks** on the default seed. These include the balance needle and 44px contest target, named-card View Transition hooks, astrolabe +30°/round, Hell's crimson-plum sky, 3D-safe leaf dimming, pinned preview, first-touch inspection, a 39px no-commit / 48px flick-up commit touch drag, and the 1×/2× speed HUD. It saves backdrop-only frames for each score mood plus phone screenshots. Set `E2E_SEED` to audit a different full game, `VISUAL_HTML` to audit an already built or extracted `index.html`, and `VISUAL_OUT_DIR` to write the screenshots and report somewhere else.

`npm run test:campaign` builds the single file and runs `scripts/campaign-smoke.mjs`: title, town, a word with a townsperson, a walk to Kamal, the talk with the dream he tells, his dream, waking, the town again, the patient list and the title, then a phone with the thumb stick. It fails on any console error or external request. Set `CAMPAIGN_GPU=1` to use the graphics card and `CAMPAIGN_SHOTS=<folder>` to keep screenshots.

`node scripts/sound-smoke.mjs` records what the built page really plays, from the title to a dream. It reports how loud each scene is and which sounds started, and fails on silence, clipping or a sound that cannot be decoded. `SOUND_LEVELS=0,1,0` keeps only the ambience.

`npm run sim` runs the real-engine Monte Carlo balance simulator (`scripts/sim-balance.mjs` + `src/game/sim.ts`). Use `--mode compare --runs 1000` for the 1-turn lookahead vs greedy staircase, `--mode cards --runs 2000` for value-bracket card outlier flags (Depth II unless `--depths` says otherwise), `--mode bosses --runs 1000` for the eight Boss Fears, and `--mode full-b15` / `full-b20` for Mode B. The CLI defaults to `--policy lookahead` (pass `--policy greedy` to override). Every table prints the six diagnostics `unspentAP_cooldownLocked`, `avgUpgradesEarned`, `avgAlliesRecruited`, `brightPtsBanishedByDarkMem`, `brightPtsDrainedOrFlipped`, and `lockedRoomNetBreachPts` (also available in `--json`). The lookahead forks the real `Dream` through the supported host seam without peeking at hidden vision order or face-down locked-room cards and scores non-terminal scenes with continuation equity (remaining deck stub, upgrades, recruited allies, and cooldown readiness).

## Deliberate prototype details preserved

The refactor keeps the prototype's wording, costs, values, seeded identities, and oddities, including:

- the original memory names and base card rules (the Home card's rule was tightened for its reading plate and now also names the expansion hearth cards Weighted Blanket, Stargazing On A Clear Night, Nightlight and Sunday Morning Pancakes, which leaves base play unchanged: dark cards still go farthest from you and only YOUR WORST FEAR is shuffled back in);
- Upgraded Ask for Help (Open Heart) costing no action but still counting as the one use in the Hospital Room;
- Best Friend borrowing an ability at its current upgraded mode without resting the borrowed ability;
- Pet returning only bright vision cards from the banished pile, not bright locations;
- the previously Google-hosted Caveat face is bundled locally as a latin WOFF2 subset, alongside Cinzel 600/700 and Cinzel Decorative 700 (`src/assets/fonts`, SIL Open Font License with license files), so the build still makes no external requests while the Dream Journal, title and ritual banners keep their intended voices.

The base game and the Shadows of the Subconscious expansion share the real-engine balance rules above: Hard Nightmare Clause (Fear in memory always wakes troubled), half-value base Embrace on non-Repressed Dark Memories, one Dark Memory banish per dark phase (extras drain 2 from the highest unanchored bright card), half-printed-value waking allies, and the draw/dark-phase timing clarifications. Two more base rules differ from the prototype on purpose: the Locked Room can be opened only once per run, and Dad's power is spent as soon as you have seen the five visions, even if you keep their order (the prototype let you look for free by cancelling). The expansion additionally applies Depths 0–V and Early Lucid Spark at Depths 0–III; Make Peace targeting Night Terrors is expansion-only.

No other game rules were intentionally changed. If you spot a difference from the prototype, add a failing scenario test and compare against the original commit.
