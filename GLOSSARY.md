# Lucid Dreaming

The shared language of the solo card game about weighting memories, facing dream scenes, and waking.

## Memories and cards

**Memory**:
A personal recollection ranked by the player before sleep; a bright memory or a dark memory becomes a vision.
_Avoid_: Prompt card, memory prompt

**Bright memory**:
A memory on the bright side of the player's ranking. It scores as bright and can count toward the memories contest.

**Dark memory**:
A memory on the dark side of the player's ranking. On its dark turn it banishes a bright memory from the scene.

**Ally**:
A vision that can help the dreamer when it is in the scene. A recruited ally becomes a lasting actor; other allies can be asked for help or borrowed.

**Enemy**:
A vision that acts during the dream's dark phase and pushes one ally away after the dark cards act.

**YOUR WORST FEAR**:
The recurring fear vision that grows in value on appearance, escapes instead of being banished, and wakes the dreamer if it reaches memory.
_Avoid_: In base-game copy, avoid boss, monster, or nightmare; expansion archetypes may use boss/nightmare terminology.

**Location**:
A place card that fills the scene with visions and sets the rules for its scene until it drifts into memory or is banished.
_Avoid_: Environment, level

**Vision**:
A face-down dream card in the visions draw pile; a revealed vision enters the scene. Memories, allies, enemies, and YOUR WORST FEAR are visions.

## The table

**Scene**:
The visions currently before the dreamer at the active location.

**Your memory**:
The pile of cards the dreamer carries back on waking; its values and contests decide the ending.
_Avoid_: Score pile, discard

**Locked room**:
The face-down holding area for visions set aside by the dream. Some effects lock cards there; opening the room reveals everything in it.

**Banished**:
The face-up pile for cards removed from play by effects. YOUR WORST FEAR cannot be banished; it escapes instead.

**Held card**:
A bright scene card kept by the Favorite Toy store for the next round of the same scene.

## Play

**Round**:
One player turn followed by the dream's dark phase within the current location. A location lasts at most two rounds.

**Ability**:
One of the six action cards: Ask for Help, Fight, Embrace, Challenge, Run, or Collapse. Using it spends an action and turns it sideways to rest.

**Ally power**:
The effect printed on an ally card. It can be used once while the ally is in the scene or as a lasting, resting action after recruitment.

**Upgrade**:
A permanent improvement chosen after escaping YOUR WORST FEAR: improve an ability, add an ally slot, or gain one more action each turn.

**Rest**:
The sideways state that keeps a used ability or recruited ally unavailable for the next round.

**Dark phase**:
The dream's turn after the player ends the round: dark cards act from highest value to lowest, then enemies push allies away.

**Final scene**:
The scene in which the visions draw pile is emptied for the first time; once it ends, the dreamer wakes.

**Waking**:
The end of a dream, triggered by reaching memory, exhausting the visions, or running out of locations. The bright and dark totals decide whether the dreamer wakes at peace, troubled, or unsure.

## Expansion (Shadows of the Subconscious & Architects of the Liminal)

**Night terror**:
An expansion dark vision (`terror:*`, value 5). Wave 1 adds four Night terrors (`Sleep Paralysis`, `Falling Forever`, `False Awakening`, `Crumbling Teeth`); Wave 2 (`Architects of the Liminal`) adds four more (`Drowning Undertow`, `Shadow Intruder`, `Silent Scream`, `Time Loop`), for eight total. Unupgraded **Embrace** cannot target a Night terror; upgraded **Embrace** (**Make Peace**) can, moving it to `your memory` pacified at value 0. A pacified Night terror still counts as 1 dark card toward its printed contest—Allies/Enemies or Memories—unless banished. `Sleep Paralysis` blocks Run and taxes each core ability after the first each round by +1 action; `Crumbling Teeth` taxes only the first core ability each round to rest 3; `Time Loop` blocks refreshing resting abilities and allies while in the scene.

**Worst Fear archetype (boss)**:
One of eight named expansion replacements for YOUR WORST FEAR active at Depth III+—four from Wave 1 (`The Void`, `The Doppelgänger`, `The Clock`, `The Warden`) and four from Wave 2 (`The Labyrinth`, `The Mask`, `The Leviathan`, `The Marionette`). On appearance the player chooses 1 ready core ability to rest 1 (rest 2 at Depth V). Expansion UI and rules may refer to these as boss or nightmare cards.

**Dream-Weave Draft (Mode A)**:
The drafting expansion pool: 2 of 4 allies and enemies per value bracket (8+8 in Full Collection, or 2 of 2 in Wave 2 Standalone), 7 bright + 7 dark + 1 uncertain locations (15 places), 10+10 sampled memories ranked 1–10, 3 locked-room cards (4 at Depth II+), Night Terrors `0/1/2/3/4/4` across Depths 0–V (stratified 1:1 at even counts), and Fear crumbling on its 4th appearance.

**Deep REM Marathon (Mode B)**:
The marathon expansion pool: in Full Collection (126 components), all 16 allies, 16 enemies, and 36 locations, with 10+10 sampled memories, 15+15 Extended memories (15-slot rank multiset, sum 83), or 20+20 Uncut Memories (two 1–10 sets, sum 110; Fear crumbles on its 6th appearance); in Wave 2 Standalone, base + Wave 2 cards only (up to 15+15 memories). Night Terrors scale `0/2/4/5/6/8` across Depths 0–V in Full Collection (capped at 4 in Wave 2 Standalone), and Fear crumbles on its 5th appearance (6th at 20+20).

**Lucidity depth**:
Cumulative expansion difficulty tier from Depth 0 (Lucid Threshold) through Depth V (Eclipse of the Mind). Depth I marks memories originally ranked 8–10 **Repressed** (dark) or **Fragile** (bright); Depth II adds a locked-room card, **Waking Dark Breach** and **Dark-Place Fatigue**; Depth III replaces Classic Fear with a **Boss Fear**, blocks Run in consecutive scenes and adds **Post-Dark Collapse**; Depth IV activates expanded Night Terrors, **Heavy Recovery** (unupgraded Embrace and Collapse enter rest 3) and **Exhausted Resolve** (2 Fear upgrades per run); Depth V adds **Enduring Nightmare** (Boss Fear starts at 17 and rests the chosen ability 2 on appearance), total breach and fatigue, and Dark winning tied contests. Night Terrors scale `0/1/2/3/4/4` in Mode A and `0/2/4/5/6/8` in Mode B (capped at 4 in Wave 2 Standalone); Classic Fear crumbles on its 4th appearance (Mode A), 5th (Mode B 10+10 / 15+15), or 6th (Mode B 20+20). Fear upgrades are capped at 3 per run (2 at Depth IV+).

**Repressed**:
A Depth I+ alteration on dark memories originally ranked 8–10 (`orig.v >= 8`, including the 15-slot Rank Multiset in Uncut Mode B). It is immune to unupgraded Embrace and Favorite Toy, and in the dark phase drains −2 from the highest unanchored bright scene card before banishing a bright memory.

**Fragile**:
A Depth I+ alteration on bright memories originally ranked 8–10 (`orig.v >= 8`, including the 15-slot Rank Multiset in Uncut Mode B). Unless anchored, it loses −2 value (`drained = true`) whenever at least one enemy survives to act in the dark phase.

**Anchored**:
Protection granted by `your Weighted Blanket` to up to two bright scene cards for the scene (`altered.anchored = true`); each anchored card also gains +1 value. Anchored cards cannot be drained, flipped, locked, banished, or pushed away (including by Fight), and cannot be selected for Run, Collapse, Campfire banishment, or Older Sibling's swap.

**Waking Dark Breach**:
The Depth II+ rule: at waking, up to the two highest-value dark cards (enemies, dark memories, Night Terrors) still in the locked room move into memory. At Depth V every dark card left in the locked room breaches.

**Dark-Place Fatigue**:
The Depth II+ rule: the first time the dreamer arrives at a dark location this run, the player chooses 1 ready core ability to rest 1. At Depth V it triggers on the first arrival at every dark location.

**Post-Dark Collapse**:
The Depth III+ rule: before unupgraded Collapse resolves, the single highest-value surviving enemy resolves its dark effect. Upgraded Collapse (**Reshape**) bypasses it.

**Uncut rank multiset**:
The 15-slot rank set `1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10` used for Mode B's **15+15 Extended** memories (83 points per side; Quick-Start default ranks `1–10`, plus `2, 4, 5, 8, 9` on memories #11–15). **20+20 Uncut Memories** use two 1–10 rank sets (`1, 1, 2, 2, ..., 10, 10`; 110 points per side).

**Tabletop orientation conventions**:
Zero-token print-play state cues: **Rest 1** rotates 90° right, **Rest 2** rotates 180° upside-down, **Rest 3** rotates 180° with 1 small marker (stepping toward upright each round); **pacified** dark cards sit 180° upside-down (value 0, original value readable); **transmuted** memories sit face-up in the Bright Memory column rotated 180° (or offset half an inch); and Quick-Start default ranks (`1–10`, plus `2, 4, 5, 8, 9` on #11–15) sit in the lower corner.

**Lucidity dial**:
The double-sided expansion reference card (`dial:lucidity`, value 0, outside playable decks) displayed beside the board. Side A prints the active Pool Mode, Boss Fear archetype, cumulative Lucidity Depth 0–V rules, the 15-slot Uncut rank multiset, Fear crumble timing and the upgrade cap; Side B tracks Waking Dark Breach status, Run cooldown, active Night terrors and Post-Dark Collapse.

## Journal

**Dream journal**:
The handwritten record of a dream's events, grouped by scene separators and readable during play or after waking.

**Journal entry**:
A single recorded event inside the dream journal or a round summary, representing one distinct kind of dream event paired with its own marginalia stamp.
