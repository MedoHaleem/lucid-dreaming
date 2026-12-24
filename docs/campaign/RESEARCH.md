# Campaign prototype: research record

Research date: 24 December 2026. Seven research passes were run: 3D models built by Claude, painterly rendering, characters, a modern Egyptian town, integration with this repo, patient cards, and a critic that re-ran the key claims. This page keeps what the build depends on. Claims marked _to verify_ were not confirmed.

## 1. How to build the 3D

| Question | Finding | Decision |
| --- | --- | --- |
| Library | `three` 0.188.0 was current on 24 December 2026. The user named Three.js. | Exact versions of `three` and `@types/three`, dev dependencies only (everything ships inside one HTML file). |
| Renderer | The WebGPU/TSL path adds size and risk with no gain for this look. | `WebGLRenderer` with GLSL3 shaders. |
| How Claude-built models succeed | Published results depend on a visual loop: measured proportions, several camera angles, a clay render before paint, then small fixes. One front view hides flat or floating parts. | A development-only turntable and a capture script, used on every model. |
| Characters | Lathe and box figures read as toys. Distance fields meshed once at load give smooth faces, hands and cloth. Prototype hero: 220-250 ms to build. | Distance-field parts, one skinned mesh per person, walk driven by distance travelled with two-bone leg IK. |
| Town | Flat-sided buildings suit boxes; detail comes from repeated kit parts. | A small kit of merged boxes, lathes and instances. No downloaded models. |

## 2. How to make it look painted

Screen-space filters were tested against strokes fixed to surfaces.

| Method | Result at 1280x720 |
| --- | --- |
| Wide Kuwahara filter | 168 ms per frame without a GPU; strokes swim as the camera moves. |
| Line integral convolution | Reads as fur, not paint. |
| **Baked strokes anchored to surfaces** | 0.06 ms on an RTX 4090, 11.5 ms with no GPU at all. Strokes stay on the wall when the camera moves. |

The chosen pipeline has four steps: bake three stroke tiles once; draw the scene to colour, normal/id and depth; repaint every surface from the tiles, taking one colour per stroke; then light the paint ridges and grade. The sky is painted live, with strokes that travel along a field of seven vortices.

Findings that shaped it:

- Small features (faces, signs, awnings, windows) tear if the stroke pass crosses their edges. They need their own reject id, or must paint themselves.
- Characters paint their strokes in their own material from bind-pose positions, so strokes move with the body.
- Without multisampling, silhouettes alias. An edge filter is required; the user asked for crisp graphics.

## 3. A modern Egyptian town

- What reads as modern Cairo in reference photographs: grey-brown brick with concrete floor bands, a newer red-brick top storey, green and white shutters, laundry, roll-down shop shutters, and cream dishes that all face one way (Nilesat: azimuth 238, elevation 36). No pyramids, camels, sand or pharaonic props.
- The sky is the theme, and tall facades hide it. A 9 m street with 9 m facades leaves about 3% sky in a 16:9 frame. A 12 m street with 7 m facades and a flat camera leaves 12-19%.
- Van Gogh's other night paintings bridge the two: the ahwa (street coffeehouse) plays _Café Terrace at Night_, the corniche plays _Starry Night Over the Rhône_, and the minaret and palms take the places of the steeple and the cypress.
- Arabic must be drawn by the browser's text engine as whole strings. Image models garble it.
- Two published games withdrew content over Quranic text and audio. The mosque is exterior only and unsigned; there is no recitation, call to prayer or scripture anywhere.
- In a small Cairo study, 48% of 89 people linked sleep paralysis to the jinn. The banisher is therefore written as a calm, secular dream specialist. The words jinn, possession, exorcism, magic and curse are not used.

**To verify by an Egyptian Arabic speaker before release:** every sign, the forms of address (`Ustaz`, `Doctora`), both patients' portrayal, and Mariam's headscarf, which is our design choice.

## 4. Patient cards in the existing engine

- A renaming layer over old cards breaks in four places: rule text logs literal names, two rules match by name, base videos are tied to old ids, and it cannot add rules. New ids in the existing rule tables avoid all four.
- `buildCards` can take one deck list for base, expansion and patient dreams. A scratch version gave identical result hashes in 3,100 seeded base and expansion games.
- Under good play each new enemy's effect fires in only 5-10% of games. A patient's identity must come from the fear, the memories and the places.
- "Goes farthest from you" is not a penalty: a fear that pushed a bright memory away raised the win rate by about 3 points. Fears here rest an ability or fade a memory instead.
- Replacing the Guardian Angel costs 4-6 points of win rate. It stays. Heaven and Hell can be replaced at no measurable cost, which also suits the setting.

## 5. Fitting into the app

- The release check fails on any `http(s)://` text. Three.js contains exactly one in running code; a build plugin rewrites that call. The check itself is unchanged.
- Loading Three.js calls `Math.random`, which would shift the seeded browser tests, so it is loaded only when the town opens.
- One file imports Three.js. Movement, collision, camera and story are plain functions that run in tests without a GPU.

## Sources

- Three.js releases and source: npm registry, `three@0.188.0/build/three.core.js` line 1927.
- Stylised 3D with Claude: https://www.meshy.ai/tutorials/make-a-stylized-3d-game-with-claude-opus-5-6-and-meshy
- Cairo street references: Wikimedia Commons, _Cityscape in Cairo_ (Daveness_98) and _Slum in Cairo_; viewed for reference only, not used as textures.
- Dish angles: https://tech.africa/nilesat-201/
- Van Gogh references: https://en.wikipedia.org/wiki/Starry_Night_Over_the_Rh%C3%B4ne, https://en.wikipedia.org/wiki/Caf%C3%A9_Terrace_at_Night
- Withdrawn game content: https://www.pcworld.com/article/531667/littlebigplanet_recall.html, https://www.pcgamer.com/uk/activision-apologises-as-call-of-duty-vanguard-removes-bloodstained-quran-pages/
- Sleep paralysis study: https://pubmed.ncbi.nlm.nih.gov/24084761/
- Pharmacist workload study: https://pmc.ncbi.nlm.nih.gov/articles/PMC10185373
