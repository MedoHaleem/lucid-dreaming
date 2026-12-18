# Read-Only Audit: `audit-journal-templates` (`d:\prog_src\Dream`)

Captured from research subagent `ba04d887-d7df-4490-af74-6110aafaed82`. No files were edited by the subagent.

## Summary Counts

All runtime journal/summary lines flow through `Dream.log(text)` (`src/game/dream.ts:275-277`, sole `state.log.push` site) and `Dream.finish(why)` (`src/game/dream.ts:797-813`, which calls `this.log(why)` at line `812`). `src/game/dream.ts:432` is the sole `state.marks.push` site.

| File | Prose `log()` sites | Forwarding/adapter `log` | `finish()` sites | Total matching `.log(` / `.finish(` | Distinct template variants |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `src/game/abilities.ts` | 9 | 0 | 0 | 9 | 9 |
| `src/game/dream.ts` | 15 | 2 (`:514`, `:812`) | 4 | 21 | 19 (16 `log` + 3 `finish`) |
| `src/game/enemies.ts` | 15 | 0 | 0 | 15 | 15 |
| `src/game/expansion.ts` | 2 | 0 | 0 | 2 | 2 |
| `src/game/fear.ts` | 10 | 0 | 0 | 10 | 12 |
| `src/game/locations.ts` | 13 | 0 | 0 | 13 | 17 |
| `src/game/powers.ts` | 11 | 0 | 0 | 11 | 11 |
| **Total (`src/game/`)** | **75** | **2** | **4** | **81** | **85** (82 `log` + 3 `finish`) |

- `"The visions have run out."` is duplicated across `dream.ts:435` and `dream.ts:783`, so 4 `finish()` sites yield 3 distinct templates.
- Ternary sub-branches expand variants in `dream.ts:452` (+1), `fear.ts:139` (+1), `fear.ts:219-221` (+1), `locations.ts:229` (+2), and `locations.ts:505-507` (+2).

## 1. Exhaustive Emission Site Table

### `src/game/abilities.ts` (9 `ctx.log()` sites, 9 variants)
- `:84` — `HELP` recruit, slot full: `` `${ctx.zones.card(oldAllyId).name} retreats to the locked room.` ``
- `:88` — `HELP` recruit: `` `${helper.name} joins you.` ``
- `:93` — `HELP` use power once: `` `You ask ${helper.name} for help.` ``
- `:174` — `EMBRACE` (base & `Make Peace`): `` `You embrace ${card.name}.` ``
- `:207` — `CHALLENGE` (base & `Lucid Sight`): `` `You challenge the dream: ${ctx.zones.card(cardId).name}.` ``
- `:250` — `RUN` (base & `Slip Away`): `"You run."`
- `:261` — `RUN`, Clock in scene & bright left: `` `The Clock banishes ${lost.name} as you flee.` ``
- `:280` — `COLLAPSE` (base & `Reshape`): `"The scene collapses."`
- `:311` — `COLLAPSE`, banished: `` `${ctx.zones.card(chosen).name} is banished.` ``

### `src/game/dream.ts` (15 prose `log()` + 2 forwarding + 4 `finish()`, 19 variants)
- `:435` — `finish()`: `"The visions have run out."` *(duplicate of `:783`)*
- `:441` — `finish()`: `"There are no more places to dream."`
- `:452` (first visit): `` `${location.name}.` ``
- `:452` (return visit): `` `${location.name} returns.` ``
- `:478` — Depth II+ `Dark-Place Fatigue`: `` `Dark-Place Fatigue rests ${this.actorName(drained)}.` ``
- `:493` — final scene once: `"The last visions. This is the final scene."`
- `:514` — adapter forwarding `TERROR_REVEAL_EFFECTS`
- `:534` — `pushAway()`: `` `${this.zones.card(cardId).name} drifts farthest from you.` ``
- `:560` — `refresh()`: `` `${this.actorName(chosen)} is ready again.` ``
- `:617` — `Falling Forever` dark-phase banish: `` `Falling Forever banishes ${victim.name}.` ``
- `:651` — `drainFragileMemories()`: `"Fragile bright memories lose 2 value under enemy pressure."`
- `:697` — `runEnemyShoves()`: `` `${victim.name} drifts away, back into the dream.` ``
- `:715` — `Repressed` dark memory drain: `` `Repressed ${card.name} drains 2 from ${drainTarget.name}.` ``
- `:727` — dark memory banish: `` `${card.name} banishes ${victim.name}.` ``
- `:744` — `Doppelgänger` echo: `` `The Doppelgänger echoes ${copied.name}.` ``
- `:765` — `afterScene()`: `` `${location.name} drifts into memory.` ``
- `:779` — `finish()`, caught: `` `${this.zones.card(this.fear.cardId).name} caught up with you. You jolt awake.` ``
- `:783` — `finish()`, finalScene: `"The visions have run out."`
- `:806` — `finish()`, Depth II+ breach per card: `` `Waking Dark Breach: ${card.name} escapes the locked room into memory.` ``
- `:812` — `this.log(why)` dynamic indirection
- `:817` — `unlock()`: `"You open the locked room."`
- `:865` — `offerUpgrade()`: `"Your lucid state deepens."`

### `src/game/enemies.ts` (15 `ctx.log()` sites, 15 variants)
- `:27` — `boss`: `` `your Boss exhausts ${ready.map((id) => ctx.actorName(id)).join(" and ")}.` ``
- `:48` — `ex`: `` `your Ex locks ${card.name} in the locked room.` ``
- `:80` — `bully`: `` `your Bully drags in ${ctx.zones.card(dragged).name}.` ``
- `:101` — `dentist`: `"your Dentist drags back what was far away."`
- `:121` — `partner` *(unconditional, even if 0 bright drained)*: `"your Business Partner drains 2 from each bright card here."`
- `:140` — `devil`: `` `The Devil calls ${ctx.zones.card(ctx.fear.cardId).name}. It is coming next.` ``
- `:154` — `neighbor`: `` `your Annoying Neighbor ruins ${location.name}. It is banished.` ``
- `:169` — `roommate` *(unconditional, even if `shufflingBlocked`)*: `"your Room Mate shuffles everything around."`
- `:190` — `critic`: `` `your Inner Critic turns ${target.name} into a dark memory.` ``
- `:211` — `landlord` A: `` `your Landlord releases ${darkInRoom.name} from the locked room.` ``
- `:220` — `landlord` B: `` `your Landlord makes ${location.name} uncertain.` ``
- `:240` — `cynic` A (strip): `` `your Cynical Relative strips the light from ${card.name}.` ``
- `:248` — `cynic` B (restore): `` `your Cynical Relative restores ${card.name} to value ${card.v}.` ``
- `:286` — `collector` 1: `` `your Debt Collector places a value-${copyV} copy on top of the visions.` ``
- `:294` — `collector` 2: `` `your Debt Collector rests ${ctx.actorName(target)} for 1 round.` ``

### `src/game/expansion.ts` (2 `actions.log()` sites, 2 variants)
- `:229` — `falling`: `"Falling Forever drags another vision into the scene."`
- `:233` — `awakening`: `"False Awakening pulls another vision and clouds your Lucid Bookmarks."`

### `src/game/fear.ts` (10 `ctx.log()` sites, 12 variants)
- `:26` — `void`: `` `The Void banishes ${bottomName} from the bottom of the visions.` ``
- `:38` — `doppel`: `` `The Doppelgänger mimics ${highest.name}.` ``
- `:53` — `clock` pull: `"The Clock drags the 2 farthest visions forward."`
- `:58` — `clock` final round: `"The Clock forces this place's final round."`
- `:70` — `warden`: `` `The Warden locks ${ally.name} in the locked room.` ``
- `:139` (fourth): `` `${card.name} appears a fourth time and crumbles away.` ``
- `:139` (fifth, Depth V): `` `${card.name} appears a fifth time and crumbles away.` ``
- `:147` — survives: `` `${card.name} appears (value ${card.v}).` ``
- `:163` — named boss exhaust: `` `${card.name} exhausts ${ctx.actorName(target)}.` ``
- `:193` — `escape()`: `` `You escape ${name}. It slips back into the depths of the dream.` ``
- `:219-221` (`isWarden === true`): `"your Mom pushes The Warden 5 cards deep."`
- `:219-221` (`isWarden === false`): `"your Mom keeps the fear far away."`

### `src/game/locations.ts` (13 `ctx.log()` sites, 17 variants)
- `:75` — `home`: `` `Home sends away ${card.name}.` ``
- `:115` — `store`: `` `${held.name} stays in the toy store.` ``
- `:138` — `tree`: `"your Favorite Toy is waiting in the tree house."`
- `:229` — `dorm` (`"b"` / `"d"` / `"?"`): `"The dormitory feels bright."` / `"dark."` / `"uncertain."`
- `:294` — `happy`: `` `The happy place banishes ${banished.name}.` ``
- `:313` — `work`: `` `Work drains ${ctx.actorName(drained)}.` ``
- `:338` — `nursing`: `` `${banished.name} is banished at the nursing home.` ``
- `:379` — `subway`: `` `the Empty Subway turns ${target.name} into a dark memory.` ``
- `:403` — `attic`: `` `${ctx.zones.card(escapedId).name} escapes from the locked room into the attic.` ``
- `:423` — `library`: `"the Infinite Library reveals your nearest and farthest visions. Shuffling is blocked this round."`
- `:451` — `campfire`: `` `the Campfire consumes ${name}.` ``
- `:480` — `rooftop`: `` `the Quiet Rooftop lifts ${card.name} to value ${card.v}.` ``
- `:505-507` — `mirror` (`"b"` / `"d"` / `"?"`): `"the Mirror Hall reflects bright."` / `"dark."` / `"uncertainty."`

### `src/game/powers.ts` (11 `ctx.log()` sites, 11 variants)
- `:73` — `dad`: `"your Dad puts things in order."`
- `:120` — `imag`: `` `${card.name} turns bright.` ``
- `:184` — `mate`: `"your Soul Mate looks ahead with you."`
- `:214` — `toy`: `"your Favorite Toy takes the weight off. The darkness here counts 0."`
- `:252` — `angel`: `` `your Guardian Angel banishes ${ctx.zones.card(chosen).name}.` ``
- `:283` — `pet`: `` `your Pet brings back ${ctx.zones.card(chosen).name}.` ``
- `:332` — `sibling`: `` `your Older Sibling swaps ${sceneName} with ${roomName}.` ``
- `:373` — `therapist` Repressed cure: `` `${dark.name} is no longer Repressed.` ``
- `:375` — `therapist` swap: `` `your Therapist swaps the values of ${bright.name} (${bright.v}) and ${dark.name} (${dark.v}).` ``
- `:396` — `teacher`: `"your Favorite Teacher sheds light on what comes next."`
- `:422` — `blanket`: `` `your Weighted Blanket anchors ${card.name} for this round.` ``

## 2. Outside `src/game/`

**None.** Every `log()` and `Dream.finish()` emission is inside the 7 `src/game/` files above. (`src/ui/effects.ts:711` `entry.finish()` is an SVG dissolve animation; `src/ui/board.ts:275` `marks` is contest markers.)

## 3. Existing Test Assertions (Summary)

- **Game core tests** assert exact strings, prefixes, suffixes, counts, and index-0: `abilities.test.ts` (`:45, :157, :185, :240`), `cues.test.ts` (`:346-347, :412-413`), `dream.test.ts` (`:43, :49, :51, :73, :74, :109, :154-157, :182, :186`), `enemies.test.ts` (`:11, :26, :37-39, :47, :81-83, :94`), `fear.test.ts` (`:40, :57-59`), `flow-guard.test.ts` (`:28-29, :98, :202-204`), `locations.test.ts` (`:30, :52, :66, :83, :92, :99, :109-111, :144, :154-156, :188`), `powers.test.ts` (`:23, :196-198, :229`).
- **UI & tutorial tests**: `dialogs.test.ts` (`:139-146, :174-194, :200-203, :276-305, :399-418`), `expansion-ui.test.ts` (`:47-49`), `audio-circuit.test.ts` (`:479, :1265-1269`), `rituals.test.ts` (`:123, :166, :997, :1071, :1610, :1670`), `tutorial/flow.test.ts` (`:55, :83-87, :159, :179-180, :413, :457-468, :520, :559, :606-618, :775-798, :827-829, :936-947` — pins exact prose arrays for all 4 summaries!), `tutorial/tutorial-host.test.ts` (`:348-359, :365-397, :572-575, :630`), `tutorial-app.test.ts` (`:377-395, :497-512, :602-655, :691-694, :707`), `src/test/tutorial-flow-harness.ts` (`:255`).
- **Gap**: `src/game/expansion.test.ts` has 0 assertions on `log` or `marks`.

## 4. Backward-Compatibility Constraints & Edge Cases

1. **`NIGHTMARE_REASON` regex (`src/ui/spec/waking-ceremony.ts:101, 261`)**: `/your worst fear caught up|jolt(?:ed)? awake/i` — `dream.ts:779` MUST keep `"jolt awake"` so named bosses and Fear keep the forced `"troubled"` waking pose.
2. **`marks` & `sceneLogStart` index into `state.log`** (`dream.ts:116, 254-256, 431-432, 791-795`, `dialogs.ts:496-504`). Filtering/merging/splitting entries shifts separators. `finish(why)` runs after `showSummary()`, so `Waking Dark Breach` (`:806`) and final `why` (`:812`) appear in `showJournal`, never in `"summary"`.
3. **Tutorial `summary` auto-dismiss & ordering** (`browser-host.ts:23, 221-237`, `dialogs.ts:361-399`, `flow.test.ts:775-798`).
4. **Pre- vs post-mutation timing**: `cues.test.ts:346-347` and `:412-413` assert the log line is absent at cue dispatch and present afterwards.
5. **Indirection & adapters**: `Dream.finish(why)` (`dream.ts:797-813`) and `TERROR_REVEAL_EFFECTS` (`expansion.ts:218-237`, `log(text: string): void`).
6. **Public snapshot / JSON equality**: `DreamSnapshot` exposes `log: string[]`, `marks: number[]`, `sceneLogStart: number`, `outcome` (`types.ts:255-264`); `flow-guard.test.ts:28-29` compares full JSON of `dream.state` and `dream.snapshot`.
7. **Prose quirks preserved by tests**: mixed-case card names, unconditional `partner`/`roommate` logs, `dorm` `"uncertain"` vs `mirror` `"uncertainty"`, upgraded abilities reusing base templates.
