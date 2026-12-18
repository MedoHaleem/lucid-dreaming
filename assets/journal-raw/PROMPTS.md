# Dream Journal Marginalia Stamps — Prompt Bible (84 entries)

- **Model**: `nano2` (`NARWHAL`, Nano Banana 2.1 — **0 credits** verified)
- **Flow Project**: `81506f50-117b-402c-8c74-109a6716f211` (`Dream Journal Q1 Samples`)
- **Output**: `src/assets/journal/<stem>.webp` (`192×192`, opaque RGB WebP `q=78` `method=6`, avg ~4.8 KB)
- **Promoted masters**: 9 (75 remaining to generate via `node scripts/build-journal-art.mjs`)

## Style Base

> Hand-drawn vintage fountain-pen sepia ink and soft watercolor wash vignette illustration isolated on solid warm cream aged parchment paper #efe2c1 with generous blank cream margins fading softly at edges, inspired by poetic Van Gogh Starry Night swirling brushwork. Delicate ink crosshatching, airy journal marginalia sketch style, soft feathered watercolor bleed into cream paper. No text, no letters, no numbers, no borders, no frames, no UI, no watermarks.

## Entries

| # | Stem | Source | Group | Promoted | Template |
| ---: | :--- | :--- | :--- | :--- | :--- |
| 1 | `ally_retreat_room` | `abilities.ts:84` | ability | No | ${oldAlly} retreats to the locked room. |
| 2 | `ally_join` | `abilities.ts:88` | ability | No | ${helper} joins you. |
| 3 | `ability_ask_help` | `abilities.ts:93` | ability | No | You ask ${helper} for help. |
| 4 | `ability_embrace` | `abilities.ts:174` | ability | Yes (`tpl_embrace.jpg`) | You embrace ${card}. |
| 5 | `ability_challenge` | `abilities.ts:207` | ability | No | You challenge the dream: ${card}. |
| 6 | `ability_run` | `abilities.ts:250` | ability | Yes (`stamp_run.jpg`) | You run. |
| 7 | `clock_banish_flee` | `abilities.ts:261` | ability | No | The Clock banishes ${lost} as you flee. |
| 8 | `ability_collapse` | `abilities.ts:280` | ability | No | The scene collapses. |
| 9 | `collapse_banish` | `abilities.ts:311` | ability | No | ${chosen} is banished. |
| 10 | `loc_enter` | `dream.ts:452 (first)` | location | No | ${location}. |
| 11 | `loc_return` | `dream.ts:452 (return)` | location | No | ${location} returns. |
| 12 | `dark_place_fatigue` | `dream.ts:478` | abstract | Yes (`stamp_fatigue.jpg`) | Dark-Place Fatigue rests ${actor}. |
| 13 | `final_scene` | `dream.ts:493` | abstract | No | The last visions. This is the final scene. |
| 14 | `vision_drifts_farthest` | `dream.ts:534` | abstract | Yes (`tpl_drifts_farthest.jpg`) | ${card} drifts farthest from you. |
| 15 | `actor_ready` | `dream.ts:560` | abstract | No | ${actor} is ready again. |
| 16 | `falling_banish` | `dream.ts:617` | terror | No | Falling Forever banishes ${victim}. |
| 17 | `fragile_drain` | `dream.ts:651` | abstract | No | Fragile bright memories lose 2 value under enemy pressure. |
| 18 | `ally_drifts_away` | `dream.ts:697` | abstract | No | ${victim} drifts away, back into the dream. |
| 19 | `repressed_drain` | `dream.ts:715` | abstract | No | Repressed ${card} drains 2 from ${target}. |
| 20 | `dark_mem_banish` | `dream.ts:727` | abstract | Yes (`tpl_banishes.jpg`) | ${card} banishes ${victim}. |
| 21 | `doppel_echo` | `dream.ts:744` | fear | No | The Doppelgänger echoes ${copied}. |
| 22 | `loc_to_memory` | `dream.ts:765` | location | No | ${location} drifts into memory. |
| 23 | `waking_dark_breach` | `dream.ts:806` | abstract | Yes (`stamp_breach.jpg`) | Waking Dark Breach: ${card} escapes the locked room into memory. |
| 24 | `unlock_room` | `dream.ts:817` | abstract | No | You open the locked room. |
| 25 | `lucid_deepens` | `dream.ts:865` | abstract | Yes (`stamp_lucid.jpg`) | Your lucid state deepens. |
| 26 | `end_visions_out` | `dream.ts:435,783` | ending | Yes (`stamp_visions_end.jpg`) | The visions have run out. |
| 27 | `end_no_places` | `dream.ts:441` | ending | No | There are no more places to dream. |
| 28 | `end_fear_caught` | `dream.ts:779` | ending | No | ${fear} caught up with you. You jolt awake. |
| 29 | `enemy_boss_exhaust` | `enemies.ts:27` | enemy | No | your Boss exhausts ${ready}. |
| 30 | `enemy_ex_lock` | `enemies.ts:48` | enemy | No | your Ex locks ${card} in the locked room. |
| 31 | `enemy_bully_drag` | `enemies.ts:80` | enemy | No | your Bully drags in ${dragged}. |
| 32 | `enemy_dentist_drag` | `enemies.ts:101` | enemy | No | your Dentist drags back what was far away. |
| 33 | `enemy_partner_drain` | `enemies.ts:121` | enemy | No | your Business Partner drains 2 from each bright card here. |
| 34 | `enemy_devil_call` | `enemies.ts:140` | enemy | No | The Devil calls ${fear}. It is coming next. |
| 35 | `enemy_neighbor_ruin` | `enemies.ts:154` | enemy | No | your Annoying Neighbor ruins ${location}. It is banished. |
| 36 | `enemy_roommate_shuffle` | `enemies.ts:169` | enemy | No | your Room Mate shuffles everything around. |
| 37 | `enemy_critic_corrupt` | `enemies.ts:190` | enemy | No | your Inner Critic turns ${target} into a dark memory. |
| 38 | `enemy_landlord_release` | `enemies.ts:211` | enemy | No | your Landlord releases ${darkInRoom} from the locked room. |
| 39 | `enemy_landlord_obscure` | `enemies.ts:220` | enemy | No | your Landlord makes ${location} uncertain. |
| 40 | `enemy_cynic_strip` | `enemies.ts:240` | enemy | No | your Cynical Relative strips the light from ${card}. |
| 41 | `enemy_cynic_restore` | `enemies.ts:248` | enemy | No | your Cynical Relative restores ${card} to value ${v}. |
| 42 | `enemy_collector_copy` | `enemies.ts:286` | enemy | No | your Debt Collector places a value-${v} copy on top of the visions. |
| 43 | `enemy_collector_rest` | `enemies.ts:294` | enemy | No | your Debt Collector rests ${target} for 1 round. |
| 44 | `terror_falling_draw` | `expansion.ts:229` | terror | No | Falling Forever drags another vision into the scene. |
| 45 | `terror_awakening_draw` | `expansion.ts:233` | terror | No | False Awakening pulls another vision and clouds your Lucid Bookmarks. |
| 46 | `boss_void_banish` | `fear.ts:26` | fear | No | The Void banishes ${bottom} from the bottom of the visions. |
| 47 | `boss_doppel_mimic` | `fear.ts:38` | fear | No | The Doppelgänger mimics ${highest}. |
| 48 | `boss_clock_pull` | `fear.ts:53` | fear | No | The Clock drags the 2 farthest visions forward. |
| 49 | `boss_clock_final_round` | `fear.ts:58` | fear | No | The Clock forces this place's final round. |
| 50 | `boss_warden_lock` | `fear.ts:70` | fear | No | The Warden locks ${ally} in the locked room. |
| 51 | `fear_crumble` | `fear.ts:139` | fear | No | ${fear} appears a fourth/fifth time and crumbles away. |
| 52 | `fear_appear` | `fear.ts:147` | fear | No | ${fear} appears (value ${v}). |
| 53 | `fear_boss_exhaust` | `fear.ts:163` | fear | No | ${boss} exhausts ${target}. |
| 54 | `fear_escape` | `fear.ts:193` | fear | No | You escape ${fear}. It slips back into the depths of the dream. |
| 55 | `mom_push_warden` | `fear.ts:219 (Warden)` | ally | No | your Mom pushes The Warden 5 cards deep. |
| 56 | `mom_hide_fear` | `fear.ts:220 (base)` | ally | No | your Mom keeps the fear far away. |
| 57 | `loc_home_sweep` | `locations.ts:75` | location | No | Home sends away ${card}. |
| 58 | `loc_store_hold` | `locations.ts:115` | location | No | ${held} stays in the toy store. |
| 59 | `loc_tree_toy` | `locations.ts:138` | location | No | your Favorite Toy is waiting in the tree house. |
| 60 | `loc_dorm_bright` | `locations.ts:229 (b)` | location | No | The dormitory feels bright. |
| 61 | `loc_dorm_dark` | `locations.ts:229 (d)` | location | No | The dormitory feels dark. |
| 62 | `loc_dorm_uncertain` | `locations.ts:229 (?)` | location | No | The dormitory feels uncertain. |
| 63 | `loc_happy_banish` | `locations.ts:294` | location | No | The happy place banishes ${banished}. |
| 64 | `loc_work_drain` | `locations.ts:313` | location | No | Work drains ${drained}. |
| 65 | `loc_nursing_banish` | `locations.ts:338` | location | No | ${banished} is banished at the nursing home. |
| 66 | `loc_subway_corrupt` | `locations.ts:379` | location | No | the Empty Subway turns ${target} into a dark memory. |
| 67 | `loc_attic_escape` | `locations.ts:403` | location | Yes (`tpl_escape_room.jpg`) | ${escaped} escapes from the locked room into the attic. |
| 68 | `loc_library_reveal` | `locations.ts:423` | location | No | the Infinite Library reveals your nearest and farthest visions. Shuffling is blocked this round. |
| 69 | `loc_campfire_consume` | `locations.ts:451` | location | No | the Campfire consumes ${name}. |
| 70 | `loc_rooftop_lift` | `locations.ts:480` | location | No | the Quiet Rooftop lifts ${card} to value ${v}. |
| 71 | `loc_mirror_bright` | `locations.ts:505 (b)` | location | No | the Mirror Hall reflects bright. |
| 72 | `loc_mirror_dark` | `locations.ts:505 (d)` | location | No | the Mirror Hall reflects dark. |
| 73 | `loc_mirror_uncertain` | `locations.ts:505 (?)` | location | No | the Mirror Hall reflects uncertainty. |
| 74 | `ally_dad_order` | `powers.ts:73` | ally | No | your Dad puts things in order. |
| 75 | `ally_imag_transmute` | `powers.ts:120` | ally | No | ${card} turns bright. |
| 76 | `ally_mate_look` | `powers.ts:184` | ally | No | your Soul Mate looks ahead with you. |
| 77 | `ally_toy_light` | `powers.ts:214` | ally | No | your Favorite Toy takes the weight off. The darkness here counts 0. |
| 78 | `ally_angel_banish` | `powers.ts:252` | ally | No | your Guardian Angel banishes ${chosen}. |
| 79 | `ally_pet_return` | `powers.ts:283` | ally | No | your Pet brings back ${chosen}. |
| 80 | `ally_sibling_swap` | `powers.ts:332` | ally | No | your Older Sibling swaps ${sceneName} with ${roomName}. |
| 81 | `ally_therapist_cure` | `powers.ts:373` | ally | No | ${dark} is no longer Repressed. |
| 82 | `ally_therapist_swap` | `powers.ts:375` | ally | No | your Therapist swaps the values of ${bright} and ${dark}. |
| 83 | `ally_teacher_light` | `powers.ts:396` | ally | No | your Favorite Teacher sheds light on what comes next. |
| 84 | `ally_blanket_anchor` | `powers.ts:422` | ally | No | your Weighted Blanket anchors ${card} for this round. |
