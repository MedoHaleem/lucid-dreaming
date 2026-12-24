"""
Measures pictures of a model, so shape is judged in centimetres instead of by eye.

  python scripts/compare-views.py read <picture> --height <metres> [--up 8,45] [--across=-20,0]
      Sizes off one picture: where the shape starts and stops at these heights, and at these distances from
      its middle. Every tenth of the height when neither is given.
  python scripts/compare-views.py pair <reference> <render> --height <metres> [--tolerance <cm>] [--between 60,95] [--mirror] [--sheet out.png]
      One view of the model against the same view of its reference: every place where something is missing or
      extra by more than the tolerance (3% of the height), inside the shape as well as at its edge. `--between`
      lines up and judges only what lies between two heights in cm, at the scale of the whole.
  python scripts/compare-views.py set --front a.png --side b.png [--back c.png] [--top d.png] --height <metres>
      Reference views against each other: do they show one object?

Across, 0 is the middle of the reference and minus is left in the picture. `pair` and `set` exit 1 when something
is out of tolerance. `--mirror` turns the render round, for a side view that faces the other way.

What it cannot see: a wrong total height, because both pictures are scaled to the one you give; and anything
inside a filled shape, such as a belt or a button. For a top view, give the depth as `--height`.

Pictures need one plain background, clearly apart from every colour of the subject, with nothing cropped; each
is judged by its own background, so the two may differ. A soft shadow on the ground is left out of references.
`--solid` fills enclosed gaps: for a drawing with closed outlines round white areas on a white page.
"""
import argparse
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

TALL = 600  # Pixels every subject is scaled to, from its lowest to its highest point.
APART = 26  # How far a colour is from the background before it counts as subject.
SHADE = 0.6  # A shadow is the background's own colour, darkened no further than this,
SOFT = 6  # changing by no more than this from one pixel to the next,
FOOT = 0.15  # and lies within this share of the height above the lowest point.
TOLERANCE = 0.03  # Shares of the height.
VIEWS_AGREE = 0.05


def spread(on, step):
    """One step of growing a mask to its four neighbours, where `step(axis, way)` allows it."""
    out = on.copy()
    for axis in (0, 1):
        for way in (1, -1):
            moved = np.roll(on, way, axis)
            edge = [slice(None)] * 2
            edge[axis] = 0 if way == 1 else -1
            moved[tuple(edge)] = False
            out |= moved & step(axis, way)
    return out


def ground_shadow(picture, pixels, back, on):
    """What fades softly from the background into its darker self at the foot of the subject."""
    rows = np.where(on.any(axis=1))[0]
    if not len(rows):
        return np.zeros_like(on)
    start = int(rows[-1] - FOOT * (rows[-1] - rows[0]))
    light = pixels.sum(axis=2, keepdims=True) / np.maximum(1, back.sum(axis=2, keepdims=True))
    shade = ((np.abs(pixels - back * light).max(axis=2) < 12) & (light[..., 0] > SHADE))[start:]
    tone = np.asarray(picture.convert("L").filter(ImageFilter.MedianFilter(3))).astype(int)[start:]
    steps = {(axis, way): shade & (np.abs(tone - np.roll(tone, way, axis)) <= SOFT) for axis in (0, 1) for way in (1, -1)}
    reached, size = ~on[start:], -1
    while size != reached.sum():
        size = reached.sum()
        reached = spread(reached, lambda axis, way: steps[axis, way])
    out = np.zeros_like(on)
    out[start:] = reached & on[start:]
    return out


def subject(path, solid, painted):
    """The subject's mask, cut to its edges and scaled to TALL, with the picture cut the same way."""
    picture = Image.open(path).convert("RGB")
    picture.thumbnail((1200, 1200))
    pixels = np.asarray(picture).astype(int)
    # The background may shade from top to bottom, so each row is judged by its own two ends.
    rim = max(2, picture.width // 60)
    ends = np.concatenate([pixels[:, :rim], pixels[:, -rim:]], axis=1)
    back = np.median(ends, axis=1)[:, None, :]
    on = np.abs(pixels - back).max(axis=2) > APART
    if painted:
        on &= ~ground_shadow(picture, pixels, back, on)
    mask = Image.fromarray(on.astype("uint8") * 255).filter(ImageFilter.MedianFilter(5))
    if solid:
        framed = Image.new("L", (mask.width + 2, mask.height + 2), 0)
        framed.paste(mask, (1, 1))
        ImageDraw.floodfill(framed, (0, 0), 128)
        mask = framed.point(lambda v: 0 if v == 128 else 255).crop((1, 1, mask.width + 1, mask.height + 1))
    on = np.asarray(mask) > 127
    rows, columns = np.where(on.sum(axis=1) > 2)[0], np.where(on.sum(axis=0) > 2)[0]
    if not len(rows) or not len(columns):
        sys.exit(f"{path}: no subject found. Is the background plain?")
    # Where the subject fills a row from end to end, that row's background jumps to the subject's colour.
    filled = np.abs(back[5:] - back[:-5]).max() > APART
    if filled or rows[0] < 2 or columns[0] < 2 or rows[-1] > mask.height - 3 or columns[-1] > mask.width - 3:
        sys.exit(f"{path}: the subject touches the edge of the picture, so it cannot be measured.")
    box = (int(columns[0]), int(rows[0]), int(columns[-1]) + 1, int(rows[-1]) + 1)
    size = (max(1, round((box[2] - box[0]) * TALL / (box[3] - box[1]))), TALL)
    return np.asarray(mask.crop(box).resize(size)) > 127, picture.crop(box).resize(size)


def placed(mask, width, shift):
    out = np.zeros((mask.shape[0], width), bool)
    left = (width - mask.shape[1]) // 2 + shift
    out[:, left:left + mask.shape[1]] = mask
    return out


def overlap(a, b):
    return (a & b).sum() / max(1, (a | b).sum())


def lined_up(a, b, rows=slice(None)):
    """Both masks on one canvas, slid sideways to where they cover each other best in these rows."""
    reach = TALL // 12 + abs(a.shape[1] - b.shape[1]) // 2
    width = max(a.shape[1], b.shape[1]) + 2 * reach + 2
    still = placed(a, width, 0)
    best = max(range(-reach, reach + 1), key=lambda s: overlap(still[rows], placed(b, width, s)[rows]))
    return still, placed(b, width, best), best


def near(mask, reach):
    """Everything within `reach` pixels of the mask."""
    high, wide = mask.shape
    total = np.pad(np.cumsum(np.pad(mask, ((0, 0), (reach, reach))), axis=1), ((0, 0), (1, 0)))
    out = np.zeros_like(mask)
    for down in range(-reach, reach + 1):
        half = int((reach * reach - down * down) ** 0.5)
        row = total[:, reach + half + 1:reach + half + 1 + wide] - total[:, reach - half:reach - half + wide] > 0
        out[max(0, down):high + min(0, down)] |= row[max(0, -down):high + min(0, -down)]
    return out


def runs(line):
    ends = np.flatnonzero(np.diff(np.concatenate([[0], line.astype(int), [0]])))
    return list(zip(ends[::2].tolist(), ends[1::2].tolist()))


def patches(mask, least):
    """Connected areas of at least `least` pixels as (area, top, bottom, left, right), largest first."""
    boxes, parent, above = [], [], []

    def head(i):
        while parent[i] != i:
            parent[i] = i = parent[parent[i]]
        return i

    for y in range(mask.shape[0]):
        here = []
        for left, right in runs(mask[y]):
            mine = len(boxes)
            boxes.append([right - left, y, y + 1, left, right])
            parent.append(mine)
            for l, r, other in above:
                if l <= right and r >= left and head(other) != head(mine):
                    a, b = head(other), head(mine)
                    parent[b] = a
                    boxes[a] = [boxes[a][0] + boxes[b][0], *(f(p, q) for f, p, q in zip((min, max, min, max), boxes[a][1:], boxes[b][1:]))]
            here.append((left, right, mine))
        above = here
    return sorted((tuple(boxes[i]) for i in range(len(boxes)) if parent[i] == i and boxes[i][0] >= least), reverse=True)


def differences(a, b, reach, rows=slice(None)):
    """What `b` lacks and what it has too much, wherever its edge is more than `reach` from the edge in `a`."""
    out = []
    # The masks end at the subject's first and last row, and the empty space beyond them counts too.
    sky = ((reach + 1, reach + 1), (0, 0))
    for name, mine, other in (("missing", a, b), ("extra", b, a)):
        only = mine & ~other
        far = np.zeros_like(only)
        far[rows] = (only & (~near(other, reach) | ~near(np.pad(~mine, sky, constant_values=True), reach)[reach + 1:-reach - 1]))[rows]
        found = patches(near(far, reach) & only, 12) if far.any() else []
        out += [(name, *p) for p in found if far[p[1]:p[2], p[3]:p[4]].sum() >= max(12, reach * reach // 4)]
    return sorted(out, key=lambda d: -d[1])


def across(mask, up, cm, middle):
    """The shape at one height, as "from..to" in cm from the middle."""
    row = min(TALL - 1, max(0, round(TALL - up / cm - 0.5)))
    return "  ".join(f"{(l - middle) * cm:.1f}..{(r - middle) * cm:.1f}" for l, r in runs(mask[row])) or "nothing"


def tell(found, a, b, cm, names):
    middle = a.shape[1] / 2
    for name, _, top, bottom, left, right in found[:20]:
        up = (TALL - (top + bottom) / 2) * cm
        print(f"  {name:8} {(TALL - bottom) * cm:.0f}-{(TALL - top) * cm:.0f} cm up, {(left - middle) * cm:.1f}..{(right - middle) * cm:.1f} across")
        print(f"           at {up:.0f} cm up: {names[0]} {across(a, up, cm, middle)} | {names[1]} {across(b, up, cm, middle)}")
    if len(found) > 20:
        print(f"  and {len(found) - 20} smaller places")


def pair(args):
    want, want_picture = subject(args.reference, args.solid, True)
    got, got_picture = subject(args.render, args.solid, False)
    if args.mirror:
        got, got_picture = got[:, ::-1], ImageOps.mirror(got_picture)
    cm = args.height * 100 / TALL
    reach = max(1, round((args.tolerance or TOLERANCE * args.height * 100) / cm))
    low, high = args.between or (0, args.height * 100)
    rows = slice(max(0, round(TALL - high / cm)), min(TALL, round(TALL - low / cm)))
    if rows.stop - rows.start < 5 or not want[rows].any():
        sys.exit("--between leaves nothing to compare. Give two heights in cm, the lower one first.")
    a, b, shift = lined_up(want, got, rows)
    c, d, _ = lined_up(want, got[:, ::-1], rows)
    swapped = overlap(c[rows], d[rows]) > overlap(a[rows], b[rows]) + 0.03
    found = differences(a, b, reach, rows)
    torn = [1, 1] if args.between else [len(patches(m, 0.003 * a.sum())) for m in (a, b)]
    print(f"width   reference {want.shape[1] * cm:.1f} cm, model {got.shape[1] * cm:.1f} cm ({(got.shape[1] - want.shape[1]) * cm:+.1f})")
    print(f"overlap {overlap(a[rows], b[rows]):.2f}")
    print(f"places  {len(found)} more than {reach * cm:.1f} cm out{f', {low:.0f}-{high:.0f} cm up' if args.between else ''}")
    tell(found, a, b, cm, ("reference", "model"))
    if swapped:
        print("  mirrored fits better: left and right are swapped, or this side view faces the other way (--mirror)")
    if torn[1] > torn[0]:
        print(f"  torn     the model shows {torn[1]} separate parts, the reference {torn[0]}: something hangs free")
    if args.sheet:
        sheet(args.sheet, a, b, shift, want_picture, got_picture, found)
        print(f"sheet   {args.sheet}: reference, model, and both (red only in reference, blue only in model, pale within tolerance)")
    return not (found or swapped or torn[1] > torn[0])


def sheet(path, a, b, shift, want_picture, got_picture, found):
    width = a.shape[1]
    out = Image.new("RGB", (width * 3 + 40, TALL + 20), "white")
    for i, (picture, move) in enumerate(((want_picture, 0), (got_picture, shift))):
        out.paste(picture, (10 + i * (width + 10) + (width - picture.width) // 2 + move, 10))
    both = np.full((TALL, width, 3), 255, "uint8")
    both[a & b], both[a & ~b], both[b & ~a] = (200, 200, 200), (240, 190, 184), (182, 204, 244)
    for name, _, top, bottom, left, right in found:
        part = (a & ~b if name == "missing" else b & ~a)[top:bottom, left:right]
        both[top:bottom, left:right][part] = (214, 60, 50) if name == "missing" else (40, 100, 220)
    out.paste(Image.fromarray(both), (30 + width * 2, 10))
    out.save(path)


def agree(args):
    masks = {name: subject(path, args.solid, True)[0] for name, path in
             (("front", args.front), ("side", args.side), ("back", args.back), ("top", args.top)) if path}
    cm = args.height * 100 / TALL
    wide, deep = masks["front"].shape[1] * cm, masks["side"].shape[1] * cm
    print(f"front   {wide:.1f} cm wide\nside    {deep:.1f} cm deep")
    good = True
    if "back" in masks:
        a, b, _ = lined_up(masks["front"], masks["back"][:, ::-1])
        found = differences(a, b, round(VIEWS_AGREE * TALL))
        good &= not found
        print(f"back    {masks['back'].shape[1] * cm:.1f} cm wide; {len(found)} places more than {VIEWS_AGREE * args.height * 100:.1f} cm off the front, mirrored")
        tell(found, a, b, cm, ("front", "back"))
    if "top" in masks:
        ratio = masks["top"].shape[1] / TALL
        out = abs(ratio * deep / wide - 1)
        good &= out <= VIEWS_AGREE
        print(f"top     {ratio:.2f} wide for 1 deep against {wide / deep:.2f} from front and side: {out * 100:.0f}% apart{'' if out <= VIEWS_AGREE else '  <- does not agree'}")
        print("        only its overall proportion is checked: compare the parts inside it by eye")
    else:
        print("side    not checked: only a top view can tell whether the depth is right")
    return good


def read(args):
    mask, _ = subject(args.picture, args.solid, True)
    cm, middle = args.height * 100 / TALL, mask.shape[1] / 2
    print(f"{mask.shape[1] * cm:.1f} cm wide; 0 is the middle, minus is left in the picture")
    ups = args.up if args.up or args.across else [args.height * 100 * (i + 0.5) / 10 for i in range(10)]
    for up in ups or []:
        print(f"{up:6.1f} up      {across(mask, up, cm, middle)}")
    for at in args.across or []:
        column = round(at / cm + middle)
        line = runs(mask[:, column]) if 0 <= column < mask.shape[1] else []
        print(f"{at:6.1f} across  " + ("  ".join(f"{(TALL - r) * cm:.1f}..{(TALL - l) * cm:.1f}" for l, r in reversed(line)) or "nothing") + "  up")
    return True


def numbers(text):
    return [float(v) for v in text.split(",")]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    modes = parser.add_subparsers(dest="mode", required=True)
    one = modes.add_parser("read")
    one.add_argument("picture")
    one.add_argument("--up", type=numbers, help="heights in cm, such as 8,45")
    one.add_argument("--across", type=numbers, help="cm from the middle, such as --across=-20,0")
    two = modes.add_parser("pair")
    two.add_argument("reference")
    two.add_argument("render")
    two.add_argument("--tolerance", type=float, help="cm; 3%% of the height when left out")
    two.add_argument("--between", type=numbers, help="two heights in cm, such as 60,95")
    two.add_argument("--mirror", action="store_true")
    two.add_argument("--sheet")
    many = modes.add_parser("set")
    for name in ("front", "side"):
        many.add_argument(f"--{name}", required=True)
    for name in ("back", "top"):
        many.add_argument(f"--{name}")
    for mode in (one, two, many):
        mode.add_argument("--height", type=float, required=True, help="real height of the subject in metres")
        mode.add_argument("--solid", action="store_true")
    args = parser.parse_args()
    if args.mode == "pair" and args.between and len(args.between) != 2:
        parser.error("--between needs two heights in cm, such as 60,95")
    if args.mode == "read":
        read(args)
        return 0
    if args.mode == "set" and not (args.back or args.top):
        print("NOT CHECKED: a front and a side alone share nothing to compare. Add --back or --top.")
        return 1
    good = pair(args) if args.mode == "pair" else agree(args)
    print("within tolerance" if good else "OUT OF TOLERANCE")
    return 0 if good else 1


if __name__ == "__main__":
    sys.exit(main())
