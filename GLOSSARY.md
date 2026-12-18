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

## Expansion (Shadows of the Subconscious)

**Night terror**:
An expansion dark vision (`terror:*`, value 5) immune to Embrace and Transmute. Each Night terror counts toward either the Allies/Enemies contest (`Sleep Paralysis`, `Falling Forever`) or the Memories contest (`False Awakening`, `Crumbling Teeth`).

**Worst Fear archetype (boss)**:
One of four named expansion replacements for YOUR WORST FEAR (`The Void`, `The Doppelgänger`, `The Clock`, `The Warden`). Expansion UI and rules may refer to these as boss or nightmare cards.

**Lucidity depth**:
Cumulative expansion difficulty tier from Depth 0 through Depth V, layering penalties such as Repressed/Fragile memories, Waking Dark Breach, Dark-Place Fatigue, Post-Dark Collapse, Heavy Recovery, Exhausted Resolve, and Enduring Nightmare.

**Repressed**:
A Depth I+ alteration on high-value dark memories (`orig.v >= 8`) that resists un-upgraded Embrace and Favorite Toy, and drains −2 from the highest un-anchored bright card during the dark phase.

**Fragile**:
A Depth I+ alteration on high-value bright memories (`orig.v >= 8`) that loses −2 value (`drained = true`) whenever any enemy survives to act in the dark phase.

**Anchored**:
A single-round protection granted by `your Weighted Blanket` (`altered.anchored = true`) that shields a bright card from corruption, dark-phase banishment, Run drift, Collapse banishment, and locked-room swaps.

**Lucidity dial**:
The double-sided expansion reference card (`dial:lucidity`, value 0, outside playable decks) displayed beside the board to track active Lucidity depth, boss archetype, Waking Dark Breach status, Run cooldown, and active Night terrors.

## Journal

**Dream journal**:
The handwritten record of a dream's events, grouped by scene separators and readable during play or after waking.

**Journal entry**:
A single recorded event inside the dream journal or a round summary, representing one distinct kind of dream event paired with its own marginalia stamp.
