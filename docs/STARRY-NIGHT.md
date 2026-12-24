# The Starry Night visual system

`Lucid Dreaming` uses Vincent van Gogh's *The Starry Night* as an information-hierarchy rule: night recedes, starlight points at what the player can act on, and paint texture never competes with the rules on a card.

This is the design and verification record for the visual-polish pass built on top of the generated-art / adaptive-music baseline.

## 1. Color as hierarchy

| Role | Tokens | Used for |
| --- | --- | --- |
| Receding night | `--night-1000 #080b20`, `--prussian #102a49`, `--ultramarine #1c3674`, `--violet #4a3578`, `--umber #3b2838` | page paint, stage falloff, dark card bases, drop shadows |
| Bright card / interactive | `--gold #ffd36a` | `.fb` frames, ready ability frames, `.cand` target rings, `.go` primary buttons |
| Quiet ornament | `--ochre #c7984f`, `--ochre-bright #d9b56a`, `--violet-soft #9d8ad9` | zone labels, cypress rims, sigils, focus halo, ordinary secondary buttons |
| Parchment (bright) | `#f9edd5` wash + `#2d1d0f` ink | titles and rules on bright cards, ranking cards |
| Twilight (dark) | `#131633` plate + `#f3eeff` ink | dark cards, enemies, abilities |
| Fear | `#27132a` plate + `#ffe8e4` ink, `#de7288` rim | YOUR WORST FEAR and nightmare feedback |

The stylesheet contains no `#000`, `black`, or `rgba(0,0,0,…)`; dark depth comes from indigo, Prussian blue and umber-violet shadows. `#ffd36a` exists only as the `--gold` token (the feature sheets reference `var(--gold)`); it marks bright card frames, ready abilities, active `.cand` rings, primary `.go` buttons and the spec-mandated gold accents (the contest `+5` winner mark and the School Playground “Must Act First” tag). Ceremonial or secondary chrome — the waking balance beam, the Skip hover — uses the quieter ochre. Resting, invalid or sideways abilities lose the gold frame and are dimmed/flattened.

### Frame motifs instead of hue alone

- **Bright (`sun`)**: concentric sun rings, dotted orbit and radial dashes on a cream chip; gold outer frame and warm parchment plate.
- **Dark enemy / dark memory (`crescent`)**: a crescent paired with a cypress-flame blade, lavender on a deep indigo chip; violet or blue-violet frame and twilight plate.
- **Fear (`eclipse`)**: a crescent crossing a dashed eclipse ring with a small flame; wine-violet frame and plate.
- **Ready ability (`lucid`)**: a four-point lucid star inside concentric rings; indigo until ready, then a cadmium-gold frame and value badge.
- **Uncertain location (`mist`)**: three mist strokes and a small star on pale lavender parchment.

Every face carries a `.sigil` ornament (`src/ui/ornaments.ts`) and a matching `.tg` label. The sun rings are circles and radial strokes, never star polygons.

## 2. Painting the stage around a hole

Three new 16:9 backdrops were generated with `gflow image t2i --model nano2 --aspect 16:9` (prompts in [`assets/backgrounds-raw/PROMPTS.md`](../assets/backgrounds-raw/PROMPTS.md)). They were centre-cropped to 16:9 and exported as 1280×720 WebP files in `src/assets/backgrounds/`:

- `bg_neutral.webp` — hushed midnight blue.
- `bg_bright.webp` — warmer turquoise/ochre cloud eddies.
- `bg_dark.webp` — heavier umber-violet nocturne.

The brief for all three put every swirl, star halo and cypress shape on the outer perimeter and reserved a smooth, low-contrast centre for the active lane.

Three layers enforce that in the browser:

1. A radial `mask-image` on `.bg-layer` keeps only a whisper of the image in the centre and full texture at the edges.
2. `.stage-calm` adds a deep indigo radial wash over the Dream Scene lane, plus a gentle top/bottom falloff.
3. `.stage-atmo` grades the perimeter for bright, dark, uncertain, hell and heaven locations without brightening the centre.

Measured from the backdrop-only captures (`docs/visual/backdrop-*.png`), the perimeter's luminance standard deviation is **10.7× (neutral), 11.3× (bright) and 12.6× (dark)** the central clearing's. The centre averages 19.8 / 19.3 / 18.6 luminance; the painted edges average 36.7 / 48.5 / 30.0.

### Starlight instead of star glyphs

- `.halo-memory` sits behind the Memory pile: four concentric, slightly irregular rings (solid, dashed, dotted, solid) at staggered opacities plus a soft radial core, breathing slowly.
- `.title-halo` repeats the same motif behind the title screen.
- `.fx-sheen::before` blooms a dashed concentric halo when an ability refreshes, beside the existing diagonal metallic sheen.
- The stage's SVG `frame-swirls` are thick gold/blue brush arcs that follow the outer corners and bottom edge, reinforcing the painted light direction (from the upper left).
- `.cypress-right` and `.cypress-left` are dark umber-violet/indigo cypress-flame silhouettes with thin warm rim strokes. They sit on ornament layer `z-index: 1`, below zones and cards, framing the Locked Room at top-right and the ability bar at bottom-left.

### Texture restraint by scale

`.impasto` is a soft diagonal brush-grain overlay. It is **hidden on board front faces** (`.card:not(.static) .f > .impasto { display: none; }`), shown on card backs (`.bv`, `.bl`) and shown again on enlarged `static` reading cards. Miniature board cards therefore read as crisp silhouettes, values and plates; backs and modals keep painterly grain.

## 3. Card anatomy, reading surfaces and type

Every face is built in three layers:

```
[value badge + tag + sigil]         ← .hd, pinned to the top; ability spacer keeps alignment
       painted illustration         ← .art + .scrim + optional .impasto
[italic Georgia name]               ← .nm, dominant type
[one or two concise rule lines]     ← .tx, normal 400 sans-serif
```

- **Calm reading plate**: `.bd` is an opaque parchment wash for bright cards and a muted twilight plate for dark cards; fear gets a wine-plate; uncertain places get pale lavender. Measured contrast across every board card family bottoms out at **9.34:1** (`.tg` on bright) and 9.60:1 for bright rules; dark/ability rules are 11.6–13.6:1.
- **Standard reading scale**: `.card.static[data-scale="reading"]` (a 300px portrait preview, pile cards ≥240px wide, or a landscape location ≥360px) overrides rules to **15px / 400 / 1.45**, names to **22px italic Georgia**, and value badges to a 35px circle. The golden preview modal is the reference reading surface; a 250px landscape location in a pile stays on the grid/miniature scale so its rules are never clipped.
- **Miniature scale**: board cards are scaled-down versions (about 12.5–14px base, ~10.2–11.5px rules, 15.9px names). They keep the same plate hierarchy and bold value discs so they separate by value even with texture stripped away.
- **Four/eight-pixel rhythm**: card padding and gaps are set on an `s1 = 4px`/`s2 = 8px` scale; `.hd` has a fixed minimum height, `.bd` uses generous 0.46–0.52em inner padding (12–14px at reading scale).
- **Nested radii**: `--card-radius: 1em` sets the outer corner; `.f::before` (inner painted border) is exactly `calc(var(--card-radius) / 2)`, and `.bd` is `0.56 ×` the outer radius.
- **Typography roles**: the title, ranking headings, value medallions, zone labels, primary End turn and waking banners use self-hosted **Cinzel 600/700** and **Cinzel Decorative 700** (`--serif-display` / `--display`, four bundled WOFF2 files with SIL OFL licenses); card names and the lede keep the bookish italic Georgia voice (`--serif-reading`); HUD, tags and rules are the system sans stack (`--sans`); Caveat (`--script`) is scoped to `#dlg.paper` — the Dream Journal and round summary. No font is fetched from a third party.
- **Concise rules**: every card rule is now under 100 characters. The only rule copy edit is Home, tightened from 108 to 68 characters with the same meaning: “With Mom, Dad, Favorite Toy or Fort here, all dark cards drift away.”

## 4. Flow-field motion and tactile states

`src/ui/flow-field.ts` holds a DOM-free `FlowFieldModel` and a canvas controller:

- **Curved flow paths**: four golden perimeter eddies plus a broad, slow central valley and two small counter-eddies form a curl-like vector field. The location tints it and changes its drift (`night`, `halo`, `ember`, `mist`), while a pass-through Canvas 2D overlay (`src/ui/particles-stage.ts`) paints memory ribbons, Fear aura, location flakes, ability wakes, unlocks and fear/ember bursts.
- **Density as hierarchy**: 66 faint brushstroke dashes, 74% gold clustered around the four warm eddies and 26% smaller indigo strokes in the valley. The darker the score lean, the lower the share and alpha of gold strokes; the centre's movement is damped to 24% of the perimeter's.
- **Pointer response**: `pointermove` sets a target strength (0.42 over the stage, 0.95 over a liftable card). Particles near the pointer gain at most ~1.95× alpha and ~1.35× width; the canvas interpolates toward the target at ~6/s and eases to zero on `pointerleave`. A separate radial `.pointer-aura` at 15% peak opacity fades over 0.7s. Baseline stroke alpha is roughly 0.15–0.32 (gold) and 0.08–0.12 (indigo).
- **Reduced motion**: `prefers-reduced-motion: reduce` paints a single static frame and disables pointer motion; CSS animation/transition durations collapse. The canvas is a no-op when 2D context is unavailable (happy-dom).
- **Actionable lift**: `.card[data-lift="true"]:hover` applies `translate: 0 -5px` plus a 16px tinted indigo drop shadow and 14px warm glow on a pre-painted `::after` layer. Candidate cards always lift `-4px`. Three rest tiers now speak through the leaf faces: a heavily resting ability (`rest: 3`, `.actor--rest-3`) sits at face `opacity: .36`, `saturate(.22)` with a closed-eye glyph and a “Rests 3” pill; a just-used ability (`rest: 2`, `.actor--rest-2`) sits at face `opacity: .48`, `saturate(.35)` with a closed-eye glyph and a “Rests 2” pill; an ability waking next round (`rest: 1`, `.actor--rest-1`) sits at face `opacity: .74`, `saturate(.75)` with a half-open eye, a “Wakes Next” pill and a slow warm border; a ready, usable ability gets an awake star pip. The `.card` shell itself stays at `opacity: 1` / `filter: none`, so `.in` keeps its preserve-3d context and the status pills stay at full ink. Invalid ready abilities dim to `.64`; non-candidates during selection drop to face `opacity: .34` and `translate: 0`.
- **Keyboard and screen-reader parity**: face-up cards, ready/resting actors, lock/banish pile cards and candidate cards receive `role="button"`, `aria-label`, `tabindex="0"` and Enter/Space activation. Non-candidates drop out of the tab order during selection. Focus-visible draws a 3px `#fff3c8` outer ring plus a double indigo/gold inner ring. Buttons, ranking cards and fan wrappers all have visible focus states; the live caption uses `role="status"`.
- **Grayscale + blur check**: `npm run test:visual` advances to a crowded second-round board and injects `filter: grayscale(1) blur(0.85px)` over `#stage` and `#ctl`. It saves `10-grayscale-blur.png` and checks that ready abilities still hold `rgb(255,211,106)` frames and that the primary End turn gradient is still the brightest plane.

## 5. Game-feel layer visuals

The layers in `src/ui/spec/layers/` load their own `src/styles/spec-*.css` sheet after the base Starry Night CSS; they draw only from the snapshot and never touch the Dream core.

- **Contest scale HUD**: `#contest-scale-hit` wraps `#contest-scale-bar` in a ≥44px touch target; the bar sits above the stage as three compact dual-tone pills (Companions, Memories, Places) with tallies and a `+5` gold mark on the winning side. A central sun-vs-crescent rail carries the 14px `#contest-needle`: normalized `(bright − dark) / max(1, total)` slides it toward the leading side (8% at the sun, 92% at the crescent) and leans it ±8° the same way, springing over 1410ms with `--spring-scale` on later snapshots. A Bright↔Dark `+5` lead flip fires a medium impact and a transient `.is-lead-flip` highlight. Hover/focus, click/tap or Enter/Space opens a drawer (progressive CSS anchor positioning, existing absolute fallback) with exact counts, base value sums and totals; clicking pins it, outside tap/Escape closes, and `aria-expanded`/`aria-controls` describe it. A hovered target adds `.contest-pill--warning` / `--gain` (its pulsing glow is an opacity-only `::after`, not animated `box-shadow`) and a delta note; recruit previews are labelled “if recruited”. Counts and drawer totals use CSS slot-reels (400ms + 50ms stagger) while `textContent` stays the exact final number.
- **Lucid Bookmarks**: up to eight 2px stack slices under the visions pile tint the top/bottom known cards (`#fbbf24` bright, `#a855f7` dark, pulsing `#e11d48` fear). Hovering the pile opens a glass popover that lists only known slots — unknown cards stay “Unknown Vision”. A real shuffle scatters the glints; Dad's reorder keeps them.
- **Tactical preview**: hovering or focusing End turn adds numbered crimson `.preview-exec-badge` pills, dashed quadratic threat arcs in `#tactical-overlay-svg`, a location status pill, the Toy Store pin (dashed rim when projected), and a visually hidden live summary for screen readers. The layer-owned `Preview scene end` button pins the same overlay for touch and keyboard, and a visible numbered intent legend names each source's possible victims (e.g. “your Ex → 2 allies may be pushed back”). With YOUR WORST FEAR in the scene the button reads “Jolt Awake”, gains a crimson rim, a persistent `role="status"` banner explains the waking consequence, and hover adds the `.eyelid-vignette`.
- **Materiality**: typed `@property` registers `--rx/--ry` (`<angle>`), `--px/--py` (`<percentage>`) and `--spin` (`<angle>`) with `inherits: false`, so tilt and sweep updates stop at the card/surface rather than cascading through every descendant; the layer mirrors values to `.in` and foil layers. Cards tilt ±7° under the pointer and wear a triple-layer collector foil on bright/upgraded cards — color-dodge spectral ribbon, counter-rotated overlay ridge diffraction and screen specular glare under the reading plates — with a reduced-motion-safe idle sweep. Imaginary Friend's transmuted cards animate the prism conic border continuously via `--spin` (5s linear; static under reduced motion). Coarse pointers opt into clamped DeviceOrientation shimmer on the first setup gesture; desktop never asks for permission. Dark cards keep their matte ink-bleed vignette. YOUR WORST FEAR grows a breathing void core (stage 1), faint hairline fractures (stage 2) and amber-red fracture lines (stage 3). When a value is altered in the scene, a struck `.val-orig-ghost` shows the original weight beside the live value and a pill names the cause (Pacified, -2, New Light). Rest-wake, candidate and contest-warning halos paint their static `box-shadow` once on a pseudo-element and animate only `opacity`; lift/flip settle over the physics-derived 525ms/690ms `linear()` springs, and rest/dim filters remain on the leaf faces.
- **Weight tiers and waking**: setup cards assigned 8–9 carry `data-weight-tier="heavy"` and 10 `"apex"` (starlight dust/gold numeral for bright, abyssal shadow/serif glow for dark), persisted onto board cards from `origV`. The skippable waking ceremony is sequential: accumulated `memory` cards pulse left-to-right every 300ms, each emitting a gold/lavender stardust trail to the overlay's Bright/Dark reels; the three contests then resolve at 420ms intervals (Companions → Memories → Places) on the beam with rising triangle bonus chimes (330/392/523 Hz) and medium impacts. Only after all three settle are the tally reels snapped to the authoritative totals, the contest needle marked `.is-settled` and the final waking banner revealed for an 800ms hold. `1×/2×` pacing scales beats to 150/210ms; `?fast=1` runs at 8ms and stays inert for trails/impacts. Under `prefers-reduced-motion: reduce` the same causal tally runs in ~50ms beats with a 300ms hold and no flight theatre. Motion is gated behind `prefers-reduced-motion: no-preference`; every timer, node and pulse class is cleaned up on skip/reset.
- **Juice stack and atmosphere**: consequential cues pass through a tiered local card hit-stop — 50ms small (drain, Favorite Toy pacify, Work Place fatigue, dark singe), 65ms medium (Collapse, Ex lock, boss slam, `+5` lead flip), 95ms large (fear enter/escalation, 4th-appearance shatter — 5th in Mode B — or nightmare jolt) — followed by a stage shake (tier 1 ±2px/200ms, tier 2 ±4px/300ms, tier 3 ±8px + ±1°/500ms and a 120ms crimson vignette). The stage shake is a WAAPI `translate`/`rotate` animation (independent of card layout transforms) with a CSS-variable fallback. Collapse, guardian-angel banishment and fear crumble put `data-being-destroyed="true"` on the actual card and warp it through one shared on-demand `#dream-dissolve` `feTurbulence → feDisplacementMap` filter (displacement to 460 while fading/lifting), restoring filter/opacity/translate and resetting displacement to 0 on cleanup. A pooled fixed `<canvas id="fx-canvas">` (DPR ≤ 2, 120-slot ring buffer, single sleeping rAF) emits gold/lavender stardust, supports the snapping gold targeting arc and violet enemy→ally intent tethers, and sits above the waking sheet during tallies. Named-card View Transitions carry zone moves and `.rk` edits; scene/memory cards rest at deterministic ±3° tabletop angles. Behind the cards sit an inline `feTurbulence` film-grain veil, a ~6% sacred-geometry astrolabe that steps +30° each round, an `--atmo`-reactive bloom and a location-reactive upper-sky wash (Heaven/Home gold-indigo, Hell/Prison/Grave crimson-plum, Dormitory alignment hues).
- **Phone layout and touch contract**: under 760px the whole turn fits one screen, and the page never scrolls in either direction. From top to bottom: five pile tiles (visions, places, locked room, banished, memory), the location as a banner with its rule, the scene, a 4×2 grid of ability and ally tiles, and the turn bar. A first touch lifts a card in place (`.is-touch-armed.is-inspected`, –14px, its face at 1.05×, z-index 1400) and opens the `#touch-peek` sheet with its full text, a projected contest delta for chosen targets, and `Close` and `Play`/`Choose` buttons; a second tap OR an upward touch drag >40px also commits (a 39px lift leaves it armed), while tapping elsewhere or Escape closes it. At coarse pointers, controls meet 44–52px targets, and ranking cards support drag-to-swap and one-step Undo. `Preview` stays on the turn bar; the journal, sound, speed and Lucidity Dial move behind the menu button.

## Verification

Run all three gates from the repository root:

```bash
npm test             # 427 unit/DOM tests across 40 files
npm run test:e2e     # build + real-browser smoke and full autoplay
npm run test:media   # embedded art + full music decode/start (offline)
npm run test:visual  # build + 63 checks + screenshots/audit-report.json
```

The visual audit (`scripts/visual-audit.mjs`) drives the built single-file game with the seeded deterministic deck. It pins desktop media to a fine hover pointer (headless Chrome otherwise defaults to `hover: none`) and enables touch emulation for the 390px pass. Latest run: **66/66 checks passed**, including:

- 58 rendered cards, 0 clipped face-up cards, 11 keyboard-focusable cards all with accessible names;
- all three backdrop layers loaded; flow-field canvas active (≈3.3k lit pixels in the capture);
- lowest measured reading-surface contrast **9.34:1** (board), **9.34:1** (zoom preview);
- reading rules 15px/400, names 22px italic Georgia;
- ready hover lift `0px -5px` and pointer aura eases to 0 on exit;
- contest balance needle present and centred on the tie, 44px touch wrapper, all 58 cards carrying stable View Transition names/class, astrolabe at `30deg` and organic scene-card resting angles;
- candidate ring `rgb(255,211,106)` / 3px, non-candidate opacity .34 and no lift;
- resting ability after round two: leaf face opacity .48 / saturate(.35) at rest 2 (or .74 / .75 when it wakes next round), lift false, rotate 90° with its resting pill; the `.card` shell stays `opacity: 1; filter: none` and the pill stays at full opacity;
- round two advances the astrolabe to `60deg`, keys the sky wash to `data-location="hell"` (crimson-plum `#2a1026`), and springs the needle to the dark side with its accessible legend;
- weight-tier ranking cards on both the bright and the dark memory screens: all ten cards, 36px badges and name plates keep identical geometry while the 8–10 badges glow and stay `position: absolute`;
- grayscale+blur ready frames and primary button still separate;
- self-hosted Cinzel / Cinzel Decorative loaded and applied to the title; no Georgia fallback;
- no console errors; mobile page and board have no horizontal overflow; the whole turn fits one screen at 390×664, 360×560 and 390×844 with no card outside the stage, no overlaps and no card text under 12px; first-touch inspection sheet, a 39px no-commit / 48px flick-up commit touch drag, pinned preview legend and 1×/2× speed toggle.

### Captures

| File | What it shows |
| --- | --- |
| [`01-intro.png`](visual/01-intro.png) | title halo, painted backdrop, self-hosted Cinzel Decorative title, How to play panel |
| [`02-memory-ranking.png`](visual/02-memory-ranking.png) | 10 ranked memory cards with sun/crescent sigils and parchment/twilight plates |
| [`03-board-opening.png`](visual/03-board-opening.png) | opening board at 1440×1100 with ambient motion captured mid-frame |
| [`backdrop-neutral.png`](visual/backdrop-neutral.png), [`backdrop-bright.png`](visual/backdrop-bright.png), [`backdrop-dark.png`](visual/backdrop-dark.png) | backdrop-only frames for the three score moods |
| [`04-ability-hover.png`](visual/04-ability-hover.png) | hovered ready ability with elevation and glow |
| [`05-keyboard-focus.png`](visual/05-keyboard-focus.png) | high-contrast keyboard focus outline on a ready card |
| [`06-target-selection.png`](visual/06-target-selection.png) | gold target rings with dimmed non-candidates |
| [`07-card-preview.png`](visual/07-card-preview.png) | enlarged reading card (15px rules, 22px Georgia name) |
| [`08-dream-journal.png`](visual/08-dream-journal.png) | handwritten Dream Journal on parchment |
| [`09-board-round-two.png`](visual/09-board-round-two.png) | crowded mid-game board after end turn |
| [`10-grayscale-blur.png`](visual/10-grayscale-blur.png) | grayscale + 0.85px blur hierarchy pass |
| [`11-mobile-board.png`](visual/11-mobile-board.png) | the whole turn on one 390×844 screen |
| [`12-mobile-short-screen.png`](visual/12-mobile-short-screen.png) | the same turn at 390×664, the height left while the browser bars are showing |
| [`13-mobile-touch-inspect.png`](visual/13-mobile-touch-inspect.png) | first-touch card lift with the sheet and its Play button |
| [`14-mobile-pinned-preview.png`](visual/14-mobile-pinned-preview.png) | pinned threat arcs, numbered badges and causal intent legend on mobile |

Numeric details are in [`docs/visual/audit-report.json`](visual/audit-report.json).
