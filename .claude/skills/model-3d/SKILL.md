---
name: model-3d
description: Model or reshape anything in the 3D town - people, furniture, vehicles, buildings. Also use when painting reference pictures with gflow - flat views, or paint-overs of the town.
---

# Modelling from a measured reference

Shape is settled by **numbers**: centimetres read off a flat picture. An eye, yours included, passes a model that is 10% off.

- **Only pictures wanted?** Follow [REFERENCES.md](REFERENCES.md) to its "Done when" and stop there.
- **A person, or something worn or carried?** Read [PEOPLE.md](PEOPLE.md) as well: people are rendered, posed and checked differently.
- **Anything else** is `PaintMesh` calls in `src/ui/campaign/town/*.ts`, placed by `layout.ts`. This draws it alone, flat, from every side, and checks how it is put together:

```
node scripts/prop-views.mjs <folder> --at=<x>,<z> --radius=<m> --heading=<rad> --high=<m>
```

Read a script's opening comment before its first run. Renders, sheets and check photographs go to your scratch folder.

## Steps

**When the thing already exists, keep it.** Render it first and note its size, triangles, paint id and warnings. Step 2 then lists only the parts you will change and the ones they touch, step 3 moves those to their numbers and blocks out what is missing, and the size changes only where you meant it. Report the other differences you find and leave them as they are.

Before you change a file, check it with `git status`. Uncommitted work in it may be another session's: agree with the user who goes first, and copy the file to your scratch folder. Commit only when the user asks.

### 1. Reference

Use the flat views that exist: `docs/campaign/reference/views/<name>/`, or for the banisher `docs/campaign/reference/banisher-front.png`, `-side` and `-back`. Otherwise paint them with [REFERENCES.md](REFERENCES.md).

Done when the flat views meet the "Done when" there. When they cannot be painted, ask the user: wait, or go on from sizes they agree to? If you go on, say so under `settled`; `pair` then has nothing to compare with, and steps 1 and 4 are reported as not done.

### 2. Numbers

Read sizes off the views:

```
python scripts/compare-views.py read <view> --height <m> --up 8,45 --across=-20,0
```

Write them to `parts.json` beside the views, in centimetres on the thing's own axes:

```json
{
  "size": { "wide": 50.6, "high": 92, "deep": 50.9 },
  "parts": {
    "seat": { "side": [-25, 25], "up": [38.8, 45], "front": [-25, 25], "colour": "C.cane", "on": "legs" },
    "rear legs": {
      "pair": true, "colour": "C.wood", "on": "ground",
      "rows [up, side, side, front, front]": [[0, 16.1, 21.6, -25, -19], [45, 15.6, 20.5, -23.2, -17.5], [92, 19.2, 23.6, -25.4, -22]]
    }
  },
  "settled": ["The side view repeats the front's inner legs, 15.6-18.9 across: left out."]
}
```

- `side` runs to the thing's own left, which is right in the front view. `front` runs forward: when the side view faces **left**, as those under `views/` do, flip the sign you read there; when it faces right, as `banisher-side.png` does, keep it and give `pair` `--mirror`.
- Zero is the point on the ground that the thing is placed by: `--at`, or x = z = 0 in a person's `.rhai`. `read` counts from the middle of the outline instead, which is another point where one side sticks out. To find the difference, `read` your own render at a part whose place you know from the code.
- Take side and up from the front view, front from the side view. A part that leans, tapers or bends gets `rows`, and a round one `rows [up, radius]`. A mirrored pair is written once.
- Colours stay the town's own (`C` in `kit.ts`; for a person, the top of the `.rhai`). Report one that differs from the views, and change it when the user asks.
- A size that no picture shows comes from the user.

Done when every part visible in any view is listed (for an existing thing, those you change and those they touch), every fault noted in step 1 is a line under `settled`, and the user has said yes to the list. A wrong number costs one line here and a rebuild later.

### 3. Blockout

First look up what leans on the thing: hips and hands that rest on it (`SEAT` and `handGoal` in `pose.ts`), what stands on it, its solid in `layout.ts`, the limits in `town.test.ts`.

Keep the `paint id` that `prop-views.mjs` prints as it was, because another one changes the brush strokes of everything built after the thing. Every `box`, `turnedBox`, `lathe`, `bar` or `wire` whose look has no `id` takes one: give added parts a look that has one, and call `mesh.freshId()` for each one you remove.

Then build every part at once as its plainest shape, at its numbers. The measuring tool scales by total height, so a half-built thing measures wrong.

Done when the bounding size matches `parts.json` to 1 cm.

### 4. One part at a time

Refine one part, render, and measure front, side and back against the reference:

```
python scripts/compare-views.py pair <reference> <render> --height <m> --tolerance <cm> --sheet <sheet>.png
```

Each place it prints is missing or extra, with both shapes in centimetres at that height. Fix those numbers and measure again. Without `--tolerance` it allows 3% of the height, which suits a whole figure and is loose for one part: 1 to 2 cm finds more. `--between 60,95` judges only that band of heights, so that the rest does not bury the part you are on.

It sees filled outlines only. For a belt or a button, compare the first two pictures on the sheet. The top and three-quarter views are for looking.

Done when no place is left on that part and the first two pictures of the sheet show the same shape there, or after three rounds. After the third, show the user the sheet and what is still off.

### 5. Assembly

Render every view once more. Done when all of these hold:

- The size still matches `parts.json` to 1 cm. `pair` cannot see this. Note the triangle count before and after for the user.
- `prop-views.mjs` prints no `CUT OFF?`, `LOOSE`, `FLOATS` or `SUNK` line, or you looked and can say why it is meant or that it was there before.
- `pair` is within tolerance in front, side and back, or each place left is explained by a line under `settled` or a choice the user made.
- Photographed in place, from close by and with the player's own camera (`hero`: x, z, heading), it faces the right way, meets the ground and cuts into nothing beside it. This opens a hidden Chrome or Edge:
  `node scripts/town-capture.mjs <folder> close '{"shot":{"eye":[-16.4,1.5,4.2],"at":[-14.55,0.5,2.05],"fov":40}}' player '{"hero":[-15.2,0.4,0.45]}'`
- `node node_modules/vitest/vitest.mjs run src/ui/campaign/town` passes.

A check that could not run is reported as not done.

### 6. Critic

Give a fresh subagent the reference views, your renders and the sheets, and nothing about how you built it. Ask for at most five problems, worst first, each naming the view and the fix as a number.

Done when each problem is fixed, or shown to the user with the reason it stays.

## Corrections

When the user corrects a model, change its `parts.json`: the number, or a line under `settled`. Add a line here only when the correction holds for other models too, and merge it into one that already says something close.
