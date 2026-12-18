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
npm test          # 363 unit / DOM tests (Vitest)
npm run test:e2e  # build + headless Chrome smoke and autoplay test
npm run test:media # build + verify embedded art and music decode/start offline
npm run test:visual # build + screenshots, contrast, focus, hover and hierarchy audit
```

`dist/index.html` is self-contained: CSS, JavaScript, all 63 WebP images, all 38 audio tracks and four bundled fonts (Caveat, Cinzel 600/700 and Cinzel Decorative 700) are inlined, and the page makes no external asset requests. The original prototype is preserved in the first git commit (`f943ba7`) for comparison.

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

The art and music are **inside `index.html`** as embedded `data:image/webp` and `data:audio/mpeg` payloads (63 illustrations, 38 audio tracks and four bundled fonts), which is why the single file is ~10 MB. The `media/` folder is an optional duplicate of those assets for inspection or reuse — the game still runs if you delete `media/` and share only `index.html`.

Send `release/Lucid-Dreaming.zip` (or zip the `release/Lucid-Dreaming/` folder yourself). The recipient only has to **extract the archive and double-click `index.html`** — no install, internet connection, local server or sibling files are needed. A modern Chrome, Edge, Firefox or Safari browser works from `file://`; the first click unlocks sound, and the built-in Sound button can mute it. The archive uses a dependency-free Node zip writer, so `npm run build` produces it on Windows, macOS and Linux. `dist/` and `release/` are build outputs and are git-ignored.

### Just one HTML file

If you want to send a single file instead of a zip, run either:

```bash
npm run build:single        # or: npm run build -- --single
```

This keeps all the standard release outputs and also writes **`release/Lucid-Dreaming.html`** — the exact self-contained build with all 63 illustrations, 38 audio tracks and all four fonts embedded inside. Recipients only need that one file: double-click it, no unzip or media folder required. To produce *only* the single file (and skip `media/`, `README.txt` and the zip), use:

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
    powers.ts                the eight ally powers
    locations.ts             the fifteen location rules and their restrictions
    enemies.ts               the eight enemy dark-phase rules
    fear.ts                  YOUR WORST FEAR's whole lifecycle
    scoring.ts               values and the three +5 contests
    preview.ts               pure end-turn consequence + target-delta selectors
    headless-host.ts         DreamHost adapter for tests and tools
    types.ts, random.ts, memories.ts
  ui/                        browser adapter only
    app.ts                   setup/game screen coordination and input gating
    browser-host.ts          implements DreamHost: highlights, dialogs, animations
    board.ts                 stage geometry, card states and DOM card elements
    card-art.ts              generated Starry Night card / backdrop registry
    ornaments.ts             sun, crescent, cypress and impasto vector ornaments
    flow-field.ts            DOM-free ambient current + canvas pointer reaction
    particles-config.ts      tsParticles sky profiles and event-burst blueprints
    particles-stage.ts       dual-layer tsParticles sky / overlay lifecycle
    effects.ts               resolver cues, tiered impacts/hit-stop, per-clone SVG dissolve
    reel.ts                  zero-timer slot-reel numeric updates (textContent stays exact)
    pacing.ts                1× / 2× player-controlled presentation pacing
    audio.ts, sound-assets.ts adaptive trio, sound effects and mute control
    dream-audio-engine.ts    low-pass filter graph, subconscious modes, procedural micro-synths
    dialogs.ts               option, fan, order, summary, journal, pile and ending overlays
    setup.ts                 intro and memory-ranking screens
    spec/
      registry.ts            auto-discovers the presentation layers in ./layers
      waking-ceremony.ts     skippable 2.9s waking ritual and outcome backdrops
      layers/*.layer.ts      tactical preview, restrictions, bookmarks, contest HUD,
                             materiality, fear-imminent pile, weight tiers
    card-face.ts, dom.ts     card markup + view transitions / DOM helpers
    styles.css               base Starry Night sheet with the 3D-safe leaf compositing pass
    setup.test.ts            tap/drag ranking, undo history, focus restoration
  styles/spec-*.css          layer stylesheets, loaded after the base Starry Night sheet
    spec-typography.css      self-hosted Cinzel / Cinzel Decorative typography
    spec-materiality.css     typed @property tilt math + triple-layer collector foil
    spec-atmosphere.css      film grain, astrolabe, location-reactive bloom
    spec-mobile.css          single-column phone board, touch dock, View Transitions, pace HUD
    spec-touch.css           coarse-pointer targets, safe areas, drag feedback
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

- **Resolver cues and VFX.** The 12 resolver moments (Dentist, Devil, Mom, Soul Mate, Bully, Childhood Home, Happy Place, Nursing Home, Dormitory, Work Place, Best Friend, Hell) emit typed cues with source/target ids; `effects.ts` plays the WAAPI/CSS recipes (ghost cards, tethers, auras, sweeps, embers) and always cleans up its temporary nodes. Legacy cue names are unchanged. `fear-imminent.layer.ts` keeps the crimson `.visions-fear-imminent` throb on the visions pile whenever the known top card is YOUR WORST FEAR.
- **Tactical preview.** `src/game/preview.ts` computes the end-turn consequence purely from a snapshot: dark-card execution badges, probabilistic threat arcs, location round status (including a Neighbor banish), Toy Store pin (flagged when projected), and the worst-fear `Jolt Awake` treatment. `tactical-preview.layer.ts` also mounts a `Preview scene end` toggle so touch/keyboard players can pin the arcs and numbered causal legend (“your Ex → 2 allies may be pushed back”), and keeps a persistent `role="status"` fear banner explaining that ending the scene wakes you. The same module simulates a hovered target's memory-delta for Embrace, Make Peace, Reshape/Collapse and Ask for Help recruit (marked “if recruited”).
- **Diegetic restrictions.** `restrictions.layer.ts` draws Hospital flatlined AP pips, Grave “Tomb-bound” roots, Prison iron bars, and the School Playground Challenge spotlight. Only the Hospital replaces the held AP HUD; other locations keep the board's own counter.
- **Lucid Bookmarks and contest scale.** Known top/bottom visions (from Fight/Home/Run returns, Mom, Devil, Dad, Lucid Sight and cancelled fans) get coloured 2px stack slices and a popover that never names unknown cards; shuffles clear the knowledge and scatter the glints. The top `#contest-scale-bar` shows the three live `+5` contests with a click/tap-or-hover breakdown; counts and totals roll like slot reels while their accessible text stays exact. On phones the slice rail tucks onto the pile lip so it cannot push the VISIONS label into the next column.
- **Card materiality.** `materiality.layer.ts` adds typed-`@property` pointer tilt (no per-frame descendant cascade) and a triple-layer collector foil — color-dodge spectral ribbon, counter-rotated ridge diffraction and screen specular — under the reading plates. Bright/upgraded cards get an idle sweep; coarse pointers opt into DeviceOrientation shimmer on the first setup gesture and never touch the sensor on desktop. Dark cards keep their matte ink vignette, fear has three void/fracture stages, rest tiers use “Rests 2” / “Wakes Next”, and value-delta ghosts show the struck original numeral and Pacified / -2 / New Light pills. `.card` itself stays free of opacity/filter so `preserve-3d` and the status pills survive; dimming and shadows live on the leaf faces.
- **Audio.** `dream-audio-engine.ts` adds a low-pass `BiquadFilterNode` + `StereoPannerNode` to the BGM bus (`lucid` 18 kHz, `submerged` 460 Hz for dark turns, locked-room peeks, Grave and Hospital, plus a 0.55s `awakenSweep`) and zero-asset procedural synths (glass chime, paper riffle, fear heartbeat, warm pads, waking chime) that respect mute and never break `file://` playback.
- **Rituals.** Memory ranks 8–9 get `data-weight-tier="heavy"` and 10 `"apex"` in the setup grid and persist onto the board cards; the numeral circle lights up in place, with the badge staying absolutely anchored so every card keeps the same size and position. A skippable 2.9s waking ceremony (three 700ms weighings + an 800ms held reveal) weighs Companions → Memories → Places on a balance beam, rolling the tally and beam counts before the end dialog, with peaceful-dawn, troubled-glitch and unsure-fog backdrops. Under `prefers-reduced-motion` the same tally runs as three 120ms beats plus a short hold; `1×` / `2×` Speed scales the normal presentation only.
- **Juice stack.** Small hits give a 60ms local card hit-stop and ±2px/200ms shake; collapse, Ex and boss slams use ±4px/300ms; fear appearances and a nightmare jolt use ±8px + ±1° with a 120ms crimson vignette. Collapse and fear crumble also spawn a clone marked `data-being-destroyed="true"` with its own `feTurbulence → feDisplacementMap` filter, ramping displacement to 460 over 800ms while fading. All of this is skipped in `?fast=1` and reduced motion.
- **Celestial atmosphere.** Self-hosted Cinzel / Cinzel Decorative carry the title, rankings, medallions and ritual banners; the Starry Night reading voice (italic Georgia for card names, humanist sans for rules) stays. A low-opacity inline `feTurbulence` film-grain veil, a slow rotating sacred-geometry astrolabe and an `--atmo`-reactive bloom sit behind the cards; no extra image requests are made.
- **Touch, pacing and setup ergonomics.** On phones the whole board is a single-column layout: locations at left, a 2×2 pile rail, a 3-column scene grid and a 3-column ability/ally action grid, with no horizontal page or board scroll. First touch lifts a playable card and floats its full text above the thumb (second touch commits; outside tap or Escape cancels). Preview scene end pins the tactical overlay. Setup adds drag-to-swap/move and one-step Undo. A `Speed: 1×/2×` HUD toggle shortens waits, and guarded same-document View Transitions crossfade setup → rankings → board in modern browsers. 44–52px coarse-pointer targets and safe-area padding cover the controls.

Each layer lives in `src/ui/spec/layers/*.layer.ts`, is auto-discovered by `mountSpecLayers` (`src/ui/spec/registry.ts`) and receives `init/onReset/onSync/onCue/destroy` hooks from the board. Adding a layer is additive: it owns its DOM overlays and its `src/styles/spec-*.css` file. Layers never edit `Dream` or its zones; every piece of UI state is derived from the snapshot or plain DOM. Two deliberate interpretations are worth knowing: Dad's `deckShuffle` riffle keeps bookmarks because reordering the top five is public information, and `simulateMemoryDelta` projects memory from the current board without guessing random dark-phase removals (Neighbor's location banish is the one deterministic exception the preview models).

### Starry Night visual system

The interface treats Vincent van Gogh's *The Starry Night* as a hierarchy rule rather than a filter:

- **Ultramarine recedes, cadmium gold points.** Deep Prussian blue, ultramarine, violet and umber form the backdrop, cards, plates and shadows (there is no pure `#000` in the stylesheet). `#ffd36a` is reserved for the bright `.fb` card frame, ready abilities, active `.cand` target rings and primary `.go` turn buttons.
- **Two silhouettes, one language.** Bright cards carry a concentric sun/star sigil, bright parchment plate and ochre-edged frame. Dark enemies and memories carry a crescent + cypress-flame sigil and a twilight reading plate; fear uses a crimson eclipse. Abilities stay quiet indigo until their `data-playable="true"` + `data-rest="0"` state lets them wear gold.
- **Painted around a hole.** Three gflow-generated night-sky backdrops are layered behind a radial mask and a calm central wash. The Dream Scene lane stays low-contrast while the outer perimeter keeps swirling cloud eddies and warm star clusters; four concentric impasto halo rings sit behind the Memory pile, and a matching halo fires when an ability refreshes. Dark cypress silhouettes frame the bottom-left ability bar and top-right Locked Room.
- **Card anatomy.** `.val` and `.tg` are anchored at the top, names use italic Georgia and dominate the plate, and rules sit on normal-weight sans-serif at 15px in enlarged reading cards. `.bd` parchment/twilight washes carry >9:1 measured contrast, while the inner frame radius is half the outer card radius. On phones the ability grid scales the base type up so a 108px ability card lands at ~12.3px base rather than micro-type.
- **Restrained motion.** A 2D flow field drifts 66 faint brushstroke dashes along four perimeter eddies (74% gold, 26% sparse indigo drift) and keeps the centre nearly still. A tsParticles sky layer grades the night with location-specific night/halo/ember/mist profiles and adds event bursts (memory ribbons, fear aura, location flakes, ability wakes, unlocks) on a pass-through overlay. Pointer proximity raises alpha and size only slightly and eases back out; `prefers-reduced-motion` paints a single static frame. Hover lifts actionable cards with a tinted shadow, keyboard focus has a double high-contrast ring, and resting/sideways or invalid abilities are dimmed on their leaf faces while the rest pill stays at full ink.

See [docs/STARRY-NIGHT.md](docs/STARRY-NIGHT.md) for the palette, prompts, interaction states and audit results. `npm run test:visual` regenerates the screenshots in [docs/visual](docs/visual) and checks contrast, overflow, accessible names, hover/focus states, ambient canvas output and the grayscale + blur pass.

## Adding rules

- **Ability**: add its key in `src/game/types.ts`, then one self-contained entry in `ABILITY_RULES` (or `POWER_RULES` for an ally power).
- **Location**: add its id in `src/game/types.ts`, list it in `LOCATION_IDS`, and add one entry in `LOCATION_RULES`.
- **Card data**: memories are authored in `src/game/memories.ts`; allies, enemies and locations keep their text next to their rule so card copy and behaviour change together.

## Tests

`npm test` runs 363 tests across 35 files. Coverage is by module seam rather than mock-heavy unit tests:

- `zones.test.ts` — ownership, reset, finality, held cards, recruitment and alignment.
- `fear.test.ts` — growth, crumble, escape credit, banishment routing, Mom's once-per-appearance lock.
- `abilities.test.ts` — costs, rest, upgrades, cancellation, action budget and School/Prison/Hospital/Grave restrictions.
- `powers.test.ts` — all eight ally powers, including Best Friend's borrowed ability list and Pet's bright-card set.
- `locations.test.ts` — arrivals, Store hold/return, dynamic Dormitory tone, and other location effects.
- `enemies.test.ts` — all enemy dark rules that change zones, values or actors.
- `dream.test.ts` — full round transitions, locked room, upgrade offers, final scene and waking.
- `scoring.test.ts` — card values, contests, ties and uncertain places.
- `cues.test.ts`, `card-enrichment.test.ts`, `vision-knowledge.test.ts`, `preview.test.ts` — resolver cue timing/payloads, `origV`/`altered` flags, bookmark knowledge rules, and the pure end-turn/target-delta selectors.
- `dialogs.test.ts` — browser overlay markup and interactions in happy-dom.
- `setup.test.ts` — tap-to-rank, drag-to-swap/move, undo history, focus restoration and weight tiers.
- `audio.test.ts`, `effects.test.ts` — adaptive music selection, sound cue mapping, every visual cue and stage atmosphere.
- `reel.test.ts`, `pacing.test.ts` — slot-reel numeric updates that keep `textContent` exact, and 1×/2× pacing with persistence.
- `board-mobile.test.ts` — 390px single-column geometry, card bounds, action-grid rows and touch-pointer callback semantics.
- `spec/audio-circuit.test.ts` — low-pass graph topology and automation, procedural synth parameters, subconscious triggers and mute/silent fallbacks.
- `spec/tactical-preview.test.ts`, `spec/restrictions.test.ts`, `spec/readability.test.ts`, `spec/materiality.test.ts`, `spec/atmosphere.test.ts`, `spec/vfx.test.ts`, `spec/rituals.test.ts` — every layer's DOM state, cleanup, reduced-motion and purity guarantees, including pinned preview/legend/fear banner, typed tilt props, foil layers, gyro consent/teardown, grain/astrolabe, hit-stop tiers, displacement dissolve, reels and touch toggles.
- `particles-config.test.ts`, `particles-stage.test.ts` — sky profiles, memory-ribbon traces, event burst schedules, dual-container lifecycle and timer cleanup.
- `flow-field.test.ts`, `ornaments.test.ts`, `design-system.test.ts`, `card-face.test.ts`, `board-states.test.ts` — the perimeter flow field, motif/halo markup, palette and contrast tokens, card scale thresholds, accessible card roles, lift/focus states and target dimming.

`npm run test:e2e` builds `dist/index.html`, launches the installed Chrome/Edge (set `CHROME_PATH` to choose a binary), ranks both memory lists, plays a real ability, ends a turn, autoplays a complete dream through the browser UI, reads the journal, wakes, and starts over. `?fast=1` skips presentation waits for that run; the smoke test seeds `Math.random` and accepts `E2E_SEED` for reproducible runs.

`npm run test:media` opens the game in normal (non-silent) mode with external HTTP/HTTPS blocked, checks that ranking art and board illustrations decode from embedded WebP URLs, unlocks audio with a real click, waits for all three full music tracks to decode and a track to start, and reports any audio/decode errors. Point `MEDIA_HTML` at an extracted `index.html` to run the same check against a release zip. Set `E2E_OFFLINE=1 E2E_HTML=<extracted>/index.html` for the full offline e2e journey against an extracted zip.

`npm run test:visual` launches the same built single file at 1440×1100 (plus a 390×844 mobile pass), drives the real UI through ranking, a turn, target selection, a zoomed card preview, the Dream Journal and a crowded second-round board, and writes `docs/visual/audit-report.json` with the measured checks. The mobile pass also verifies the single-column board, 3D-safe leaf dimming, pinned preview, first-touch inspection dock and 1×/2× speed HUD. It saves backdrop-only frames for each score mood plus phone screenshots. Set `E2E_SEED` to audit a different full game.

## Deliberate prototype details preserved

The refactor keeps the prototype's wording, costs, values, seeded identities, and oddities, including:

- the original memory names and card rules (only the Home card's rule was tightened from 108 to 68 characters, with the same meaning, so it fits a card reading plate);
- Upgraded Ask for Help (Open Heart) costing no action but still counting as the one use in the Hospital Room;
- Best Friend borrowing an ability at its current upgraded mode without resting the borrowed ability;
- Pet returning only bright vision cards from the banished pile, not bright locations;
- the previously Google-hosted Caveat face is bundled locally as a latin WOFF2 subset, alongside Cinzel 600/700 and Cinzel Decorative 700 (`src/assets/fonts`, SIL Open Font License with license files), so the build still makes no external requests while the Dream Journal, title and ritual banners keep their intended voices.

No game rules were intentionally changed. If you spot a difference from the prototype, add a failing scenario test and compare against the original commit.
