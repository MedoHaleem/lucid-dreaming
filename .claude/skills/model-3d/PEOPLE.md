# People

A person's shape is `assets/campaign-models/<who>.rhai`, built from `kit.rhai` and `body.rhai` with GeoMeshy. The town shows the packed `.bin`, in poses that come from `pose.ts`.

`GEOMESHY_BIN` is a path on the user's machine: when it is unset, ask for it.

## Render and size

```
"$GEOMESHY_BIN" render <file>.rhai -o <view>.png --view front --size 900x1200 --bg 0.1,0.45,0.1
"$GEOMESHY_BIN" build <file>.rhai --out <scratch folder>
```

- The views are `front`, `side` and `back`. The page is green because white clothes on white are measured as background; `--bg` runs from 0 to 1.
- `build` prints the height, for `--height`, and the triangle count: 4,900 to 7,900 for the people so far.
- These renders draw both sides of a face and the town draws one, so a part built inside out looks right here and vanishes there.
- `look <file>.rhai -o <png> --focus <part>` is a close-up; `api <text>` finds a function of the script language.

**What a hand carries** is modelled at the origin, so it shows at the feet and spoils the scale (hamada, salma, sayed, umm_karim). To measure the body, copy the file with `kit.rhai` and `body.rhai` to your scratch folder and take the held part (`tray()`, `phone()`, `rack()`, `plastic_bag(), string_bag()`) out of `fn build()`. Measure the held thing the same way, alone. `build` may then say `FAIL height`; it still prints the size.

**Arms and feet lie where the bones hold them**, about 34 degrees out and 20 cm apart. `reference-views.mjs --person` asks for that pose, but the pictures only come near it, and older ones do not have it. A place that `pair` prints along a whole arm or leg, or at a shoe set sideways, is pose and not shape: write it under `settled`, and compare the widths it prints instead. For one garment, always give `--between`.

## The pose is not in the model

The player never sees the modelled pose. `pose.ts` places hands and feet from `JOINT` in `skeleton.ts`, which everybody shares.

- **How someone stands or moves** is set in `pose.ts`, which does not know who it moves: feet and stride are the same for all eight people, and the arms for everybody with the same `rest`. Tell the user before you change it, and photograph the others it reaches.
- **A limb in the model stays on its joints.** Moving one person's feet 5 cm out in the `.rhai` alone makes them waddle, and a leg comes through the coat, while every measurement and test passes. Someone who needs other proportions needs joints of their own, in code everybody uses: tell the user before you go there.
- **A leg under a coat, skirt or apron** stays within about 10 cm of its bone, whatever the picture shows. The town pushes cloth off the legs by fixed amounts (`push` in `people-shaders.ts`), and a thicker leg comes through in mid-stride.

## Assembly for people

In place of the `prop-views.mjs` check and the photograph in step 5:

1. Run `node scripts/build-campaign-models.mjs <who>`, and keep the `.bin` with the `.rhai`. No test looks at a person's shape, so an old `.bin` passes them all.
2. Photograph them standing, walking and hurrying, each from the front (`heading` 0), the side (1.57) and behind (3.14). One call takes as many name and pose pairs as you like, a second or so each:

```
node scripts/town-capture.mjs <folder> walk '{"width":500,"height":700,"time":5,"cast":[{"who":"hamada","x":0,"z":0,"heading":1.57,"speed":1.9,"stride":0.25,"rest":"tray"}],"shot":{"eye":[0,1.1,4.5],"at":[0,0.95,0],"fov":27}}'
```

`speed` is 0, 1.9 or 3.3. `stride` runs from 0 to 1: take 0, 0.25, 0.5 and 0.75, so that each leg comes forward once. `rest` says what the arms do. Take this person's own: `way` in `strolls.ts`, and any `rest` at a stop there; `hang` for the banisher; `restOf` in `stage.ts` for mariam and kamal, who never walk, so photograph those two at `speed` 0.

Done when, in every photograph, the soles meet the ground, no limb comes through the clothes, no part is missing or dark that the render shows, no gap opens at a joint, and the feet pass each other as closely as they did before the change.
