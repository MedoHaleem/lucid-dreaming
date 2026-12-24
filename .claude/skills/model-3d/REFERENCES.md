# Reference pictures with gflow

Two kinds, for two questions. **Flat views** say what shape a thing is. A **paint-over** says how light, colour and surface should feel in the finished town. Read sizes only from flat views: a paint-over follows the picture under it, keeps the old shapes even when the words ask for new ones, and invents patterns.

Both spend the daily quota of the user's own Google account: paint what the model needs, one run at a time.

## Flat views from several angles

```
node scripts/reference-views.mjs <name> "<what it is>" --height <m> [--from <picture>] [--person] [--page "light green"]
```

The front is painted first, and every other view is made from it. About half a minute a view, so run it in the background.

- **Describe the parts by count and shape**: "four straight legs, a flat square seat, two posts, one wide top rail". Whatever the words leave open, each view fills in differently.
- **`--from` takes a picture of the thing alone.** Crop it out of a sheet first. The `*-turnaround.png` sheets hold four views each and their "side" is a second three-quarter view, so take the front from them, and costume and colour, and paint a true side.
- **`--page` for anything partly white**: white on the usual white page is measured as background.
- **`--height` is the real height in metres.** Ask the user when neither the game nor common knowledge gives it.

Then open every picture. The check that runs at the end compares outlines, so look for what it cannot see:

- a part that one view has and another lacks
- a side view that repeats the front's legs or arches, or shows some of the front
- far legs that end higher than near ones, which is perspective: they reach the ground
- a top view whose parts have other sizes than in the front and side

Repaint an odd view with `node scripts/reference-views.mjs <name> --views <view>`, twice at most. When the front is the odd one, run the whole command again, with the same `--from`. If a view still disagrees, believe the front for width and height and the side for depth.

Done when you have opened every view and written down each fault you saw and each disagreement `compare-views.py set` prints, with the view you believe for it.

## Paint-over of the town as it is

1. Photograph the view: `node scripts/town-capture.mjs <folder> <name> '{"shot":{"eye":[x,y,z],"at":[x,y,z],"fov":46}}'`. `scripts/town-lab.ts` lists what a pose can hold.
2. Save the photograph as `docs/campaign/reference/inputs/<name>.jpg`. In `docs/campaign/reference/references.json`, copy the `city-ahwa` item and change what is in the picture; keep its opening (place, style, light) and the words "paint-over of this exact view, same camera and layout".
3. `node scripts/build-campaign-reference.mjs <name>`.

Done when the paint-over lines up with the photograph: same camera, everything in its place. After two repaints that still drift, show the user both pictures.

## When gflow stops

Both scripts exit 1 themselves; gflow's own code is in what they print, and `reference-views.mjs` adds the command that finishes the job later.

| gflow exit | Meaning | Do |
| --- | --- | --- |
| 4 or 47 | Rate limit, or the day's image quota is used up | Stop. Tell the user what is still unpainted, and the reset time if the message names one. |
| 10 | Google took the profile for a bot | Stop for at least an hour; every retry makes it worse. Tell the user. |
| other | `gflow docs errors` | Follow the entry for that code. |
