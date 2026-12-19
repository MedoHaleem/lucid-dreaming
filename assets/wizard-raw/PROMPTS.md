# Shadows of the Subconscious — Setup Wizard Art Prompts (`gflow`)

This manifest defines the **7 landscape art assets** used by the full-screen expansion start wizard:

- **5 step backdrops** (`wizard_edition`, `wizard_pool`, `wizard_depth`, `wizard_boss`, `wizard_summary`) — one per wizard step, composed with the focal subject on the left half and calm dark plum-indigo mist across the right half so the options panel stays legible.
- **2 edition choice illustrations** (`wizard_edition_full`, `wizard_edition_wave2`) — shown on the Edition step's two choice cards.

All are **16:9** (`1376×768` raw JPG → centre-cropped and shipped as **`1280×720` RGB WebP** `q=80, method=6`) under `src/assets/backgrounds/`.

The machine-readable source of truth is [`batch.json`](batch.json), executed by [`scripts/build-wizard-art.mjs`](../../scripts/build-wizard-art.mjs).

---

## Generation

```powershell
# Validate manifest and inspect status
node scripts/build-wizard-art.mjs --dry-run

# Generate missing raw images and encode WebPs (requires active gflow Flow session)
node scripts/build-wizard-art.mjs --profile medo-a-haleem --model nano2 --project b6ff895f-4044-48a5-b6dd-953a66767000

# Regenerate specific stems
node scripts/build-wizard-art.mjs --only wizard_boss,wizard_summary --force

# Re-encode existing raw JPG/PNG files in assets/wizard-raw/ into WebPs
node scripts/build-wizard-art.mjs --process-only --force
```

Raw files are kept here for provenance; the shipping WebPs live in `src/assets/backgrounds/` and are inlined into the single-file build.

---

## Shared style base

> Museum-quality thick impasto oil painting on canvas for the Shadows of the Subconscious expansion of a dark dreamlike tabletop card game, expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, rich palette of obsidian-violet, deep plum-indigo, tarnished antique brass, rose-gold, moonlit tarnished silver, and selective crimson-ember glints with rich violet-umber shadows and no flat black. Wide 16:9 cinematic landscape composition, full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

## Backdrop composition suffix (5 step backdrops)

> Composition: the main focal subject fills the left half of the canvas; the right half dissolves into calmer, darker, softly swirling plum-indigo and obsidian mist with only faint distant stars so foreground interface panels stay legible.

---

## Inventory

| # | Stem | Role | Step | Out |
| --- | --- | --- | --- | --- |
| 1 | `wizard_edition` | step-backdrop | Edition | `1280×720` |
| 2 | `wizard_pool` | step-backdrop | Pool Mode | `1280×720` |
| 3 | `wizard_depth` | step-backdrop | Lucidity Depth | `1280×720` |
| 4 | `wizard_boss` | step-backdrop | Boss Archetype | `1280×720` |
| 5 | `wizard_summary` | step-backdrop | Summary & Begin | `1280×720` |
| 6 | `wizard_edition_full` | edition-choice | Edition — Full Collection | `1280×720` |
| 7 | `wizard_edition_wave2` | edition-choice | Edition — Wave 2 Standalone | `1280×720` |

---

## Subjects

- **`wizard_edition`** — moonlit grand dream archive atrium: obsidian-plum bookshelves, antique-brass doorway spilling rose-gold light, twin rivers of silver and amber starlight spiraling like waves of glowing blank cards; tiny crimson-ember lanterns.
- **`wizard_pool`** — colossal antique-brass and tarnished-silver celestial loom weaving silver-violet and rose-gold dream-threads into star-tapestries and an endless river of cloud and cosmos; crimson-ember spindles, drifting constellation threads.
- **`wizard_depth`** — vast spiraling stone stairwell coiling through six colossal concentric astrolabe-dial rings of antique brass and tarnished silver, pierced by silver moonbeams, descending into a plum-violet abyss with crimson-ember glints on the lowest ring.
- **`wizard_boss`** — eclipse-lit obsidian throne hall: broken eclipsed moon ringed by an antique-brass astrolabe archway, eight towering shadowy cloaked fear silhouettes on tall dark thrones receding into plum-crimson mist, ember-gold and crimson eyes, faces obscured, drifting embers.
- **`wizard_summary`** — ornate gilded antique-brass and obsidian arched threshold doorway standing open, spilling rose-gold and silver starlight across a dark stone threshold; beyond it a winding stairway of floating clouds into a starry violet dream-voyage sky.
- **`wizard_edition_full`** — two intertwined luminous waves (warm antique-brass/rose-gold and cool tarnished-silver/sea-glass teal) arcing around a shared eclipsed moon above an obsidian dreamscape, braided with tiny glowing blank card silhouettes and constellation sparks.
- **`wizard_edition_wave2`** — impossible liminal architecture over a misty sea-glass teal and plum-violet ocean: winding moonlit stone stairways, floating ornate doorways, receding mirrored obsidian arches, antique-brass lanterns and crimson-ember glints.

Exact single-line prompts live in [`batch.json`](batch.json).
