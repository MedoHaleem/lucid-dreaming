# Shadows of the Subconscious — Expansion Card Art Prompts (`gflow`)

This manifest defines **36 museum-grade prompts** for the *Shadows of the Subconscious* expansion:
- **28 portrait assets** (`3:4` aspect → raw `896×1200` JPG → shipping **`384×512` RGB WebP**)
- **8 landscape assets** (`16:9` aspect → raw `1376×768` JPG → shipping **`576×324` RGB WebP**)
- **Zero overlap** with existing base files in `src/assets/cards/`.

The machine-readable source of truth is [`batch.json`](batch.json), executed by [`scripts/build-expansion-art.mjs`](../../scripts/build-expansion-art.mjs).

---

## Generation Status (Completed)

All **36/36** raw JPGs (`assets/expansion-raw/`) and shipping RGB WebPs (`src/assets/cards/`, `1,688,066 B` / `1.61 MB` total, 60 base WebPs untouched) were generated via `gflow` (`model=nano2`, reusing project `b6ff895f-4044-48a5-b6dd-953a66767000`).

To inspect status or regenerate/re-encode reproducibly:

```powershell
# Preview manifest & base-card collision safety
node scripts/build-expansion-art.mjs --dry-run

# Regenerate specific stems (requires active gflow Flow session)
node scripts/build-expansion-art.mjs --profile medo-a-haleem --model nano2 --project b6ff895f-4044-48a5-b6dd-953a66767000 --only back_exp_vision,back_exp_location --force

# Re-encode existing raw JPG/PNG files in assets/expansion-raw/ into WebPs
node scripts/build-expansion-art.mjs --process-only --force
```

---

## Art Direction & Exact Spec Parity

| Aspect | Base Game (*Starry Night*) | Expansion (*Shadows of the Subconscious*) |
| --- | --- | --- |
| Primary palette | Prussian blue, ultramarine, cobalt, cadmium yellow | Obsidian-violet, deep plum-indigo, moonlit tarnished silver, antique brass/rose-gold, selective crimson-ember |
| Dark depth | Indigo/umber shadows, no flat black | Plum-violet/obsidian-slate shadows, no flat black |
| Hearth cards | `ally_toy`, `ally_mom`, `ally_dad`, `bmem_2` | `ally_blanket` (*your Weighted Blanket*), `bmem_10` (*Stargazing On A Clear Night*) — warm ember-lantern glow inside the silver-violet night |
| Brushwork | Thick impasto Van Gogh-inspired swirls | Identical thick impasto Van Gogh-inspired swirls & luminous edges |
| Framing | Subject in upper-middle ~65%; calm bottom for `.bd` plate | Same safe framing; full-bleed edge-to-edge; zero text/letters/numbers/UI/frames |
| Portrait raw → ship | `896×1200` JPG → `384×512` RGB WebP | `896×1200` JPG → `384×512` RGB WebP (`q=80, method=6`) |
| Landscape raw → ship | `1376×768` JPG → `576×324` RGB WebP | `1376×768` JPG → `576×324` RGB WebP (`q=80, method=6`) |
| Vision Card Back | `back_vision.webp`: crescent moon in teal/purple vortex | `back_exp_vision.webp`: symmetrical tarot eclipse eye + luna moth wings + antique skeleton-key filigree in obsidian-indigo, plum-crimson & silver/rose-gold |
| Location Card Back | `back_location.webp`: Starry Night village + cypress tree | `back_exp_location.webp`: symmetrical gilded brass astrolabe/compass doorway framed by mirrored obsidian arches & violet-amber moonlight mist (no village, no cypress) |

---

## Exact 36-Asset Inventory

| # | Stem | Card ID | Display Name | Group | Tone | Val | Aspect | Ship Size |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `enemy_critic` | `enemy:critic` | your Inner Critic | enemy | dark | 5 | 3:4 | `384×512` |
| 2 | `enemy_landlord` | `enemy:landlord` | your Landlord | enemy | dark | 4 | 3:4 | `384×512` |
| 3 | `enemy_cynic` | `enemy:cynic` | your Cynical Relative | enemy | dark | 3 | 3:4 | `384×512` |
| 4 | `enemy_collector` | `enemy:collector` | your Debt Collector | enemy | dark | 2 | 3:4 | `384×512` |
| 5 | `ally_sibling` | `ally:sibling` | your Older Sibling | ally | bright | 5 | 3:4 | `384×512` |
| 6 | `ally_therapist` | `ally:therapist` | your Therapist | ally | bright | 4 | 3:4 | `384×512` |
| 7 | `ally_teacher` | `ally:teacher` | your Favorite Teacher | ally | bright | 3 | 3:4 | `384×512` |
| 8 | `ally_blanket` | `ally:blanket` | your Weighted Blanket *(Hearth)* | ally | bright | 2 | 3:4 | `384×512` |
| 9 | `loc_court` | `loc:court` | the Courtroom | location | dark | — | 16:9 | `576×324` |
| 10 | `loc_subway` | `loc:subway` | your Crowded Subway | location | dark | — | 16:9 | `576×324` |
| 11 | `loc_attic` | `loc:attic` | your Dusty Attic | location | dark | — | 16:9 | `576×324` |
| 12 | `loc_library` | `loc:library` | your Quiet Library | location | bright | — | 16:9 | `576×324` |
| 13 | `loc_campfire` | `loc:campfire` | the Campfire | location | bright | — | 16:9 | `576×324` |
| 14 | `loc_rooftop` | `loc:rooftop` | your Starlit Rooftop | location | bright | — | 16:9 | `576×324` |
| 15 | `loc_mirror` | `loc:mirror` | the Mirror Hall | location | uncertain | — | 16:9 | `576×324` |
| 16 | `bmem_10` | `bmem:10` | Stargazing On A Clear Night *(Hearth)* | bmem | bright | — | 3:4 | `384×512` |
| 17 | `bmem_11` | `bmem:11` | Overcoming A Hard Exam | bmem | bright | — | 3:4 | `384×512` |
| 18 | `bmem_12` | `bmem:12` | your First Paycheck | bmem | bright | — | 3:4 | `384×512` |
| 19 | `bmem_13` | `bmem:13` | A Long Talk Until Dawn | bmem | bright | — | 3:4 | `384×512` |
| 20 | `bmem_14` | `bmem:14` | Forgiving Yourself | bmem | bright | — | 3:4 | `384×512` |
| 21 | `dmem_10` | `dmem:10` | your Imposter Syndrome | dmem | dark | — | 3:4 | `384×512` |
| 22 | `dmem_11` | `dmem:11` | your Unspoken Regret | dmem | dark | — | 3:4 | `384×512` |
| 23 | `dmem_12` | `dmem:12` | your Betrayed Trust | dmem | dark | — | 3:4 | `384×512` |
| 24 | `dmem_13` | `dmem:13` | your Missed Goodbye | dmem | dark | — | 3:4 | `384×512` |
| 25 | `dmem_14` | `dmem:14` | your Burnout | dmem | dark | — | 3:4 | `384×512` |
| 26 | `terror_paralysis` | `terror:paralysis` | Sleep Paralysis | terror | terror | 5 | 3:4 | `384×512` |
| 27 | `terror_falling` | `terror:falling` | Falling Forever | terror | terror | 5 | 3:4 | `384×512` |
| 28 | `terror_awakening` | `terror:awakening` | False Awakening | terror | terror | 5 | 3:4 | `384×512` |
| 29 | `terror_teeth` | `terror:teeth` | Crumbling Teeth | terror | terror | 5 | 3:4 | `384×512` |
| 30 | `fear_void` | `fear:void` | The Void | boss | fear | — | 3:4 | `384×512` |
| 31 | `fear_doppel` | `fear:doppel` | The Doppelgänger | boss | fear | — | 3:4 | `384×512` |
| 32 | `fear_clock` | `fear:clock` | The Clock | boss | fear | — | 3:4 | `384×512` |
| 33 | `fear_warden` | `fear:warden` | The Warden | boss | fear | — | 3:4 | `384×512` |
| 34 | `dial_lucidity` | `dial:lucidity` | the Lucidity Dial | reference | neutral | 0 | 3:4 | `384×512` |
| 35 | `back_exp_vision` | — | Expansion Vision Card Back | back | neutral | — | 3:4 | `384×512` |
| 36 | `back_exp_location` | — | Expansion Location Card Back | back | neutral | — | 16:9 | `576×324` |

---

## Full Verbatim Prompts

### Enemies (4 — Portrait `3:4` → `384×512`)

#### `enemy_critic` — your Inner Critic (`enemy:critic`, value 5)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, tarnished silver, antique brass, and crimson-ember accents with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and calmer darker swirls near the bottom edge. Subject: a stern, gaunt shadowy critic draped in a high-collared plum-charcoal cloak, face half-veiled in silver spectacles gleaming beneath a crimson eclipse sky, holding an ornate brass quill dripping ink-dark embers over a fading golden-silver star-mirror orb hovering before them. Swirling tarnished-silver clouds and piercing diagonal spotlight from upper left. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `enemy_landlord` — your Landlord (`enemy:landlord`, value 4)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, tarnished silver, antique brass, and crimson-ember accents with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and quieter dark floor strokes at the bottom. Subject: a towering hunched silhouette in a weathered slate-violet overcoat and brimmed hat standing before a tall crooked archway of rusted iron doors, dangling a heavy antique-brass ring of skeleton keys that emit wisps of plum-crimson smoke; behind the cracked door glowing amber-red shadows spill outward. Moonlit silver halo slicing from upper left. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `enemy_cynic` — your Cynical Relative (`enemy:cynic`, value 3)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, tarnished silver, antique brass, and crimson-ember accents with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and calm deep violet-slate strokes below. Subject: a wry, sharp-featured spectral figure in a tattered charcoal-indigo scarf leaning against a crooked lamppost under swirling pewter clouds, gently snuffing out a glowing rose-gold paper lantern between gloved fingers so its light turns to ash-violet smoke drifting away. Subtle ember reflection on wet cobblestones below, eerie half-smile, cool silver moonlight from upper left. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `enemy_collector` — your Debt Collector (`enemy:collector`, value 2)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, tarnished silver, antique brass, and crimson-ember accents with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and darker shadowed drapery along the bottom. Subject: a hunched hooded figure carrying an impossible leaning tower of glass bell-jars and antique tarnished-silver mirror boxes strapped to their back, each jar trapping flickering echoing silhouettes of the same figure glowing in pale amethyst and ember light. Swirling plum-silver night mist behind, soft eerie candle rim from upper left. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

---

### Allies (4 — Portrait `3:4` → `384×512`)

#### `ally_sibling` — your Older Sibling (`ally:sibling`, value 5)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, moonlit tarnished silver, warm antique brass, and rose-gold accents with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and calm deep indigo brushwork below. Subject: a loyal young companion holding up a glowing antique-brass flashlight and an outstretched hand beside a half-open attic doorway, parting swirling violet mist to reveal warm starlit amber light within; courageous posture, messy wind-tossed hair rimmed in pearl moonlight and golden-rose glow. Swirling silver-lavender eddies overhead. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `ally_therapist` — your Therapist (`ally:therapist`, value 4)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, moonlit tarnished silver, warm antique brass, and rose-gold accents with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and soft shadowed wooden floorstrokes near the bottom. Subject: a serene, compassionate seated silhouette beside a plush velvet armchair in a hushed moonlit study, holding delicate antique-brass balancing scales suspended between two luminous glass orbs—one warm amber-rose starlight, one deep violet dusk—gently harmonizing their swirl. Tall arched window showing silver-lavender night clouds behind. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `ally_teacher` — your Favorite Teacher (`ally:teacher`, value 3)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, moonlit tarnished silver, warm antique brass, and rose-gold accents with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and calm deep slate-violet shadow near the bottom. Subject: a warm wise mentor silhouette holding an open luminous star-chart folio above a tarnished-brass desk lamp, golden-silver constellation threads spiraling upward from the pages like guiding fireflies into swirling lavender-indigo night arches; small ceramic mug and spectacles catching soft rose-gold rim light. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `ally_blanket` — your Weighted Blanket (`ally:blanket`, value 2, Hearth)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of deep obsidian-violet, moonlit tarnished silver, and enveloping warm hearth amber, rose-gold, and honey-brass glow with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and soft shadowed quilt folds near the bottom. Subject: a plush hand-stitched patchwork quilt and woven blanket draped like a protective sanctuary tent over a bedroom windowsill, glowing warmly from within with soft amber-rose hearth light while fierce swirling plum-violet storm clouds and silver starlight beat harmlessly outside the glass. Intimate, deeply comforting, luminous sanctuary. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

---

### Locations (7 — Landscape `16:9` → `576×324`)

#### `loc_court` — the Courtroom (`loc:court`, dark, draw 4)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, tarnished silver, antique brass, and crimson-ember accents with rich shadows and no flat black. Wide 16:9 cinematic landscape composition with architectural focal mass in the upper-middle band and calmer shadowed stone steps across the bottom border. Subject: a towering monumental neo-classical marble courthouse interior-exterior facade at midnight, enormous fluted slate-violet pillars stretching up into swirling storm clouds, cold silver moonbeams slanting across a solitary antique-brass justice scale silhouette perched high beneath the shadowed pediment, distant amber-crimson lantern glow flickering down narrow hall arches. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `loc_subway` — your Crowded Subway (`loc:subway`, dark, draw 5)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, tarnished silver, antique brass, and crimson-ember accents with rich shadows and no flat black. Wide 16:9 cinematic landscape composition with vanishing-point tunnel and empty tiled platform across the upper-middle band and dark reflective floor strokes below. Subject: a surreal abandoned underground midnight subway station curving into an endless swirling plum-indigo tunnel, sickly tarnished-silver fluorescent halos humming above glazed slate tiles, twin crimson-ember tail lights fading into deep mist down empty iron rails, quiet melancholy echo. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `loc_attic` — your Dusty Attic (`loc:attic`, dark, draw 3)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, tarnished silver, antique brass, and crimson-ember accents with rich shadows and no flat black. Wide 16:9 cinematic landscape composition with main rafters and rose window in the upper-middle band and dark floorboards below. Subject: a cavernous timber-raftered dusty attic beneath a peaked roof, thick shafts of cool silver moonlight pouring through a round arched dormer window across draped sheet-covered silhouettes, stacked weathered trunks, a half-unlatched brass chest spilling faint violet-amber mist, and swirling luminous dust motes. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `loc_library` — your Quiet Library (`loc:library`, bright, draw 5)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of deep obsidian-violet, moonlit tarnished silver, warm antique brass, and soft rose-gold lamplight with rich shadows and no flat black. Wide 16:9 cinematic landscape composition with towering curved shelves and skylight in the upper-middle band and calm dark reading rugs below. Subject: a soaring hushed circular nocturnal library with sweeping oak bookshelves rising toward a vaulted glass dome swirling with silver stars and lavender clouds; warm brass banker lamps glow gently along distant reading tables, floating translucent star-ribbons drifting peacefully between quiet balconies. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `loc_campfire` — the Campfire (`loc:campfire`, bright, draw 4)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of deep obsidian-violet, plum-indigo pines, moonlit tarnished silver, and glowing amber-rose hearth embers with rich shadows and no flat black. Wide 16:9 cinematic landscape composition with roaring embers and pine valley in the upper-middle band and darker mossy earth across the bottom edge. Subject: a solitary crackling sanctuary campfire glowing in a serene mountain clearing ringed by weathered stones and empty timber logs; warm rose-gold and copper sparks spiral upward into vast swirling silver-violet night skies dotted with soft concentric moonlit stars, ringed by dark silhouette evergreens. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `loc_rooftop` — your Starlit Rooftop (`loc:rooftop`, bright, draw 3)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of deep obsidian-violet, plum-indigo dusk, moonlit tarnished silver, antique brass, and warm rose-gold city pinpoints with rich shadows and no flat black. Wide 16:9 cinematic landscape composition with expansive swirling sky in the upper two-thirds and quiet dark parapet along the lower edge. Subject: a serene elevated apartment rooftop overlooking a distant misty cityscape bathed in tiny amber-rose window embers, water tower and string of soft glowing brass bulbs swaying gently along a metal railing beneath an enormous breathtaking dome of swirling silver-lavender nebula clouds and luminous concentric star halos. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `loc_mirror` — the Mirror Hall (`loc:mirror`, uncertain `?`, draw 4)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct dual-tone palette balancing obsidian-violet and moonlit tarnished silver on the left half with warm antique brass, rose-gold, and crimson-amber reflections on the right half, no flat black. Wide 16:9 cinematic landscape composition with infinite symmetrical mirrored arches across the center and calm reflective floor near the bottom. Subject: an enchanting yet eerie grand corridor of tall antique tarnished-silver framed mirrors curving endlessly into swirling violet-pearl mist, one side illuminated by cool lunar starlight, the opposite side glowing with phantom candlelight amber, creating perfect luminous ambiguity. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

---

### Bright Memories (5 — Portrait `3:4` → `384×512`)

#### `bmem_10` — Stargazing On A Clear Night (`bmem:10`, Hearth)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of deep obsidian-violet, moonlit tarnished silver, shimmering rose-gold, and comforting warm hearth-amber glow with rich shadows and no flat black. Vertical 3:4 portrait composition with luminous sky vault and figures in the upper-to-middle band and darker meadow edge below. Subject: two small peaceful silhouettes lying side by side atop a hillside picnic blanket lit softly by a tiny glowing antique-brass lantern, gazing straight up into an awe-inspiring ribbon of swirling silver-lavender galaxies, pale rose-gold meteors, and concentric shimmering starlight halos. Tender, protective, luminous sanctuary. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `bmem_11` — Overcoming A Hard Exam (`bmem:11`)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of deep obsidian-violet, moonlit tarnished silver, warm antique brass, and hopeful rose-gold dawn light with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and darker wooden desk corner below. Subject: a joyful relieved silhouette leaning back at a cluttered study desk at first violet-silver dawn beside stacked closed notebooks, an empty teacup, and a brass desk lamp radiating warm amber light; through a tall window swirling lavender-peach sunrise clouds burst open over quiet rooftops, symbolizing quiet triumph after a sleepless night. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `bmem_12` — your First Paycheck (`bmem:12`)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of deep obsidian-violet, moonlit tarnished silver, warm antique brass, and joyful rose-gold glow with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and calm darker cafe table grain below. Subject: two cupped silhouetted hands holding a blank cream envelope sealed with gleaming antique-gold wax and a small tied bouquet of lavender and silver-tipped wildflowers beside a steaming ceramic mug beneath warm glowing cafe pendant bulbs; swirling twilight street reflections shimmering outside a rain-beaded window. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `bmem_13` — A Long Talk Until Dawn (`bmem:13`)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of deep obsidian-violet, moonlit tarnished silver, warm antique brass, and soft rose-gold twilight transitioning toward pale amber dawn with rich shadows and no flat black. Vertical 3:4 portrait composition with main subjects in the upper two-thirds and quieter balcony tiles below. Subject: two close silhouettes sitting on wrought-iron chairs facing each other across a tiny glowing tea-table on a high stone balcony, curled trails of steam rising between them as deep plum-indigo night softens into luminous rose-pearl horizon swirls. Warm, intimate, unhurried connection. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `bmem_14` — Forgiving Yourself (`bmem:14`)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of deep obsidian-violet, moonlit tarnished silver, warm antique brass, and healing rose-gold pearlescent light with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and calm rippled water reflections below. Subject: a serene luminous figure standing barefoot at the edge of a quiet moonlit pond, gently placing both hands over their chest as cracked obsidian-violet shards dissolve off their shoulders into fluttering glowing silver-and-rose-gold moths ascending toward a radiant soft halo moon. Exquisite quiet catharsis and peace. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

---

### Dark Memories (5 — Portrait `3:4` → `384×512`)

#### `dmem_10` — your Imposter Syndrome (`dmem:10`)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, tarnished pewter-silver, antique brass, and subtle crimson-ember accents with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and calm dark stage boards below. Subject: a lone small figure standing on a dimly lit velvet stage wearing an oversized gleaming gilded-brass mask held trembling before their face, gigantic towering whispering shadow silhouettes curving overhead like swirling theatre curtains while a single harsh tarnished-silver spotlight cuts from upper left. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `dmem_11` — your Unspoken Regret (`dmem:11`)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, tarnished silver, antique brass, and faint crimson-ember accents with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and dark calm wet pavement strokes below. Subject: a solitary figure in profile standing beside an antique wrought-iron postbox under swirling rainy indigo-violet clouds, clutching a crumpled unmailed letter sealed in cracked muted-rose wax against their coat while a distant glowing lantern blurs out of reach down the receding foggy lane. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `dmem_12` — your Betrayed Trust (`dmem:12`)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, tarnished silver, cold pewter, and jagged crimson-ember fracture glow with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and dark shadowed velvet below. Subject: a beautifully wrought antique-silver locket and ornate broken hand-mirror suspended in swirling plum mist, sharp crimson-edged hairline cracks splitting a warm faded-rose silhouette reflection apart as a ghostly departing hand drops the silver key into swirling darkness. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `dmem_13` — your Missed Goodbye (`dmem:13`)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, tarnished silver, antique brass, and dying crimson-amber ember light with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and calm dark platform tiles below. Subject: an empty rain-slicked railway platform at twilight as the glowing amber-crimson rear carriage of a departing dream-train vanishes into billowing swirling plum-violet steam; a single forgotten folded scarf lies on a cold wrought-iron bench under one solitary pale moonlit lamp halo. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `dmem_14` — your Burnout (`dmem:14`)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, distinct palette of obsidian-violet, deep plum-indigo, ash-silver, tarnished brass, and fading dying crimson-ember glow with rich shadows and no flat black. Vertical 3:4 portrait composition with main subject in the upper two-thirds and shadowed ash tabletop strokes below. Subject: an exhausted tall wax candle melted almost completely flat into a pool of cooling slate-silver wax atop a leaning stack of blank brass-clasped ledgers, its final tiny amber-crimson ember flickering feebly as thick ribbons of grey-violet smoke spiral upward through cold swirling midnight air. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

---

### Night Terrors (4 — Portrait `3:4` → `384×512`)

#### `terror_paralysis` — Sleep Paralysis (`terror:paralysis`, value 5)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, terrifying hypnagogic palette of deep obsidian-violet, bruised plum-indigo, stark moonlit silver, and jagged crimson-ember pulses with rich shadows and no flat black. Vertical 3:4 portrait composition with focal menace in the upper two-thirds and tangled dark bedsheet swirls near the bottom. Subject: viewed from frozen sleeper's perspective looking toward the bedroom doorway, an impossibly tall elongated shadowy phantom with faint glowing silver-white eye slits looming motionless beside twisted iron bedposts while thick vortex currents of plum-crimson mist pin the air heavy like liquid glass. Unbearable stillness and dread. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `terror_falling` — Falling Forever (`terror:falling`, value 5)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, vertiginous nightmare palette of deep obsidian-violet, bruised plum-indigo, stark tarnished silver, and streaking crimson-ember accents with rich shadows and no flat black. Vertical 3:4 portrait composition with plunging silhouette centered in the upper two-thirds and spiraling abyss depth below. Subject: a lone tumbling dreamer silhouette falling backward through a bottomless corkscrew shaft of shattered arched windows, drifting floating brass clock-rings, and streaking concentric rings of silver-violet clouds pulling infinitely downward toward a pulsing distant wine-crimson vortex below. Breathless vertigo. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `terror_awakening` — False Awakening (`terror:awakening`, value 5)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, uncanny nightmare palette of deep obsidian-violet, plum-indigo, pale silver moonlight, antique brass, and eerie crimson-ember distortion with rich shadows and no flat black. Vertical 3:4 portrait composition with nested doorway illusion in the upper two-thirds and skewed dark floorboards below. Subject: a surreal nested sequence of slightly crooked glowing bedroom doorways repeating inside one another into infinity—a pale hand reaching out to turn a brass knob as the entire room ripples and peels like melting painted mist revealing another swirling silver-violet eclipsed sky behind the wall. Uncanny déjà vu dread. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `terror_teeth` — Crumbling Teeth (`terror:teeth`, value 5)
> Museum-quality thick impasto oil painting on canvas for a dark dreamlike tabletop card game expansion titled Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous painterly edges, eerie surrealist nightmare palette of deep obsidian-violet, bruised plum-indigo, cracked bone-ivory silver, antique brass, and wine-crimson undertones with rich shadows and no flat black. Vertical 3:4 portrait composition with main symbolic subject in the upper two-thirds and calm deep violet shadow below. Subject: tasteful gothic-surreal dream symbolism—two cupped pale trembling hands beneath a cracked antique-silver vanity mirror spilling cascading pearl-white porcelain pebbles and fractured ivory chess-like fragments dissolving into swirling silver dust and crimson-ember wisps; haunting fogged reflection faintly visible above. Zero gore, pure poetic psychological unease. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

---

### Boss Fear Archetypes (4 — Portrait `3:4` → `384×512`)

#### `fear_void` — The Void (`fear:void`)
> Museum-quality thick impasto oil painting on canvas for an apex nightmare boss card in Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and ferocious thick impasto swirls, apocalyptic palette of deep obsidian-violet, abyssal plum, stark tarnished-silver event-horizon light, and volcanic crimson-ember ribbons with rich shadows and no flat black. Vertical 3:4 portrait composition with colossal vortex core in the upper two-thirds and crumbled dark horizon ridges along the bottom. Subject: a titanic silent eclipse singularity—an ancient roaring maelstrom of torn starlight, tattered silver ribbons, and splintered crimson galaxies spiraling inexorably inward toward a vast hollow velvet-plum abyss crowned by twin faint grieving white eye-sparks at its rim. Monumental existential dread. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `fear_doppel` — The Doppelgänger (`fear:doppel`)
> Museum-quality thick impasto oil painting on canvas for an apex nightmare boss card in Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and fiery impasto edges, apocalyptic palette of deep obsidian-violet, bruised plum, cracked tarnished silver, antique rose-gold, and crimson-ember flare with rich shadows and no flat black. Vertical 3:4 portrait composition with mirrored figure dominant in the upper two-thirds and shattered dark glass shards below. Subject: a towering uncanny mirror-twin silhouette emerging halfway out of a fractured gilded-silver tall mirror, wearing the dreamer's exact cloak inverted in deep plum and crimson-ember flame, one grinning featureless silver-masked face leaning outward while swirling spectral threads mimic every gesture across the split sky behind. Chilling psychological terror. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `fear_clock` — The Clock (`fear:clock`)
> Museum-quality thick impasto oil painting on canvas for an apex nightmare boss card in Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and dramatic thick impasto, apocalyptic palette of deep obsidian-violet, bruised wine-plum, tarnished antique brass, cold moonlit silver, and furious crimson-ember storm halos with rich shadows and no flat black. Vertical 3:4 portrait composition with colossal abstract clock-engine in the upper two-thirds and shadowed jagged spire silhouettes below. Subject: a gargantuan celestial pendulum-clock entity looming across a blood-crimson eclipsed sky, its blank numeral-free face made of jagged spinning concentric brass gear-rings and scythe-like silver hands tearing swirling ribbons of violet dust and falling amber hourglass sand apart. No digits, no Roman numerals, pure unstoppable dread of time running out. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

#### `fear_warden` — The Warden (`fear:warden`)
> Museum-quality thick impasto oil painting on canvas for an apex nightmare boss card in Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and turbulent impasto texture, apocalyptic palette of deep obsidian-violet, iron slate-plum, tarnished silver, antique brass, and searing crimson-ember lantern light with rich shadows and no flat black. Vertical 3:4 portrait composition with armored silhouette looming in the upper two-thirds and shadowed stone battlements below. Subject: a monumental towering spectral jailer-warden standing before colossal curved obsidian prison bars swirling with violet-crimson mist, hooded iron cowl hiding two piercing glowing ember eyes, lifting a massive burning antique-brass lantern and sweeping chains etched with padlock silhouettes drifting through storm clouds. Relentless imprisonment dread. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

---

### Reference Card (1 — Portrait `3:4` → `384×512`)

#### `dial_lucidity` — the Lucidity Dial (`dial:lucidity`, value 0)
> Museum-quality thick impasto oil painting on canvas for an ornate reference dial plate in Shadows of the Subconscious, sharing expressive Van Gogh-inspired swirling directional brushwork and luminous metallic impasto highlights, rich palette of deep obsidian-violet, bruised plum-indigo, antique tarnished brass, rose-gold, and moonlit silver with faint crimson-ember edge glints and no flat black. Vertical 3:4 portrait composition centered around a grand mystical blank astrolabe-dial medallion floating inside the upper-to-center frame over calm swirling velvet-indigo clouds. Six concentric interlocking brass and silver celestial rings radiate fine abstract notch marks around a central luminous pearl-and-eclipse eye core, with a sleek gilded compass needle pointing gracefully upward. Zero numerals, zero Roman numerals, zero letters. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no card frames, no borders, no watermarks.

---

### Distinct Expansion Card Backs (2)

#### `back_exp_vision` — Expansion Vision Card Back (Portrait `3:4` → `384×512`)
> Museum-quality thick impasto oil painting on canvas for a distinct tarot-like vertical card back for the Shadows of the Subconscious expansion, completely separate motif from a simple crescent moon spiral. Vertical 3:4 symmetrical centered composition, full-bleed edge to edge, painterly oil texture with visible thick expressive brushwork in obsidian-indigo, deep plum-crimson nebula swirls, antique tarnished silver, and delicate rose-gold filigree accents, no flat black. Centerpiece: an ornate symmetrical celestial eclipse eye framed by outspread velvet-silver and rose-gold luna moth wings, flanked vertically by delicate intertwined antique skeleton-key filigree and concentric thin dashed silver orbit rings; turbulent plum-crimson and obsidian-violet nebula eddies spiral harmoniously outward around the corners. Mysterious, heirloom, unmistakably distinct card-back emblem. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no borders, no watermarks.

#### `back_exp_location` — Expansion Location Card Back (Landscape `16:9` → `576×324`)
> Museum-quality thick impasto oil painting on canvas for a distinct horizontal landscape card back for the Shadows of the Subconscious expansion, completely separate motif from any village or cypress tree landscape. Wide 16:9 symmetrical centered composition, full-bleed edge to edge, rich thick expressive brushwork in deep obsidian-violet, bruised plum, tarnished antique gold-brass, pale silver, and warm amber-rose moonlight mist, no flat black. Centerpiece: a grand symmetrical gilded antique-brass astrolabe and celestial compass doorway standing squarely in the middle, framed symmetrically on left and right by receding mirrored obsidian stone arches glowing softly with swirling violet-amber moonlight mist and delicate concentric silver dust rings curling outward to the frame corners. Pure iconic threshold emblem, NO village, NO houses, NO trees, NO people. Full-bleed edge to edge, no text, no letters, no numbers, no logos, no UI, no borders, no watermarks.
