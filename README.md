# Lucid Dreaming

A solo card game about weighting your memories, facing dream scenes with six abilities, and trying to wake with more bright than dark in your memory.

This is the modular refactor of the `prototype 0.4` single-file game. The playable artifact is still one file, but it is now built from a typed, tested source tree:

```bash
npm install
npm run dev       # Vite development server
npm run build     # type-check, bundle and inline everything -> dist/index.html
npm test          # 65 unit / DOM tests (Vitest)
npm run test:e2e  # build + headless Chrome smoke and autoplay test
```

`dist/index.html` is self-contained: CSS and JavaScript are inlined and the page makes no external asset requests. The original prototype is preserved in the first git commit (`f943ba7`) for comparison.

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
    headless-host.ts         DreamHost adapter for tests and tools
    types.ts, random.ts, memories.ts
  ui/                        browser adapter only
    app.ts                   setup/game screen coordination and input gating
    browser-host.ts          implements DreamHost: highlights, dialogs, animations
    board.ts                 stage geometry and DOM card elements
    dialogs.ts               option, fan, order, summary, journal, pile and ending overlays
    setup.ts                 intro and memory-ranking screens
    card-face.ts, dom.ts, styles.css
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

## Adding rules

- **Ability**: add its key in `src/game/types.ts`, then one self-contained entry in `ABILITY_RULES` (or `POWER_RULES` for an ally power).
- **Location**: add its id in `src/game/types.ts`, list it in `LOCATION_IDS`, and add one entry in `LOCATION_RULES`.
- **Card data**: memories are authored in `src/game/memories.ts`; allies, enemies and locations keep their text next to their rule so card copy and behaviour change together.

## Tests

`npm test` runs 65 tests across nine files. Coverage is by module seam rather than mock-heavy unit tests:

- `zones.test.ts` — ownership, reset, finality, held cards, recruitment and alignment.
- `fear.test.ts` — growth, crumble, escape credit, banishment routing, Mom's once-per-appearance lock.
- `abilities.test.ts` — costs, rest, upgrades, cancellation, action budget and School/Prison/Hospital/Grave restrictions.
- `powers.test.ts` — all eight ally powers, including Best Friend's borrowed ability list and Pet's bright-card set.
- `locations.test.ts` — arrivals, Store hold/return, dynamic Dormitory tone, and other location effects.
- `enemies.test.ts` — all enemy dark rules that change zones, values or actors.
- `dream.test.ts` — full round transitions, locked room, upgrade offers, final scene and waking.
- `scoring.test.ts` — card values, contests, ties and uncertain places.
- `dialogs.test.ts` — browser overlay markup and interactions in happy-dom.

`npm run test:e2e` builds `dist/index.html`, launches the installed Chrome/Edge (set `CHROME_PATH` to choose a binary), ranks both memory lists, plays a real ability, ends a turn, autoplays a complete dream through the browser UI, reads the journal, wakes, and starts over. `?fast=1` skips presentation waits for that run; the smoke test seeds `Math.random` and accepts `E2E_SEED` for reproducible runs.

## Deliberate prototype details preserved

The refactor keeps the prototype's wording, costs, values, seeded identities, and oddities, including:

- the original memory names and all card text;
- Upgraded Ask for Help (Open Heart) costing no action but still counting as the one use in the Hospital Room;
- Best Friend borrowing an ability at its current upgraded mode without resting the borrowed ability;
- Pet returning only bright vision cards from the banished pile, not bright locations;
- the Google-hosted Caveat font being removed so the build has no external requests; paper overlays use the existing system script/cursive fallback stack.

No game rules were intentionally changed. If you spot a difference from the prototype, add a failing scenario test and compare against the original commit.
