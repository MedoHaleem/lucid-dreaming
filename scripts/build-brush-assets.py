#!/usr/bin/env python3
"""Generate Starry Night oil-paint bristle brush stroke textures (RGBA WebP).

Each WebP encodes two perfectly aligned channels:
  - Alpha (A): crisp, expressive hog-bristle filbert/flat oil brush stroke
    with an oblique painted landing edge, graceful bowed/S-curved ribbon body,
    solid opaque belly for WCAG AA text legibility, organic edge notches, and
    sharply separated tapering dry-brush tail flicks.
  - RGB: neutral-centered (128) 3D impasto relief shading computed directly
    from the deposited oil heightfield H(x, y) under upper-left Starry Night
    raking light — sculpted bristle ridges, heaped paint lips, wet-oil crown
    sheen, and faint warm/cool artist temperature modulation.

Reusing each RGBA WebP for both CSS mask-image and a soft-light/overlay
background-image layer lets every button color variant share real physical
oil-paint texture across all aspect ratios with zero stretching or clipping.

The grounds under the campaign's panels and labels are painted here too. They
come in their own night colours and are cut in nine by CSS `border-image`: the
corners keep their size, and the edges and the middle repeat without a seam.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path
import numpy as np
from PIL import Image


OUT_DIR = Path(__file__).resolve().parent.parent / "src" / "assets" / "ui"


def smoothstep(edge0: float | np.ndarray, edge1: float | np.ndarray, x: np.ndarray) -> np.ndarray:
    denom = np.maximum(edge1 - edge0, 1e-6)
    t = np.clip((x - edge0) / denom, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def value_noise_1d(n: int, freq: float, rng: np.random.Generator) -> np.ndarray:
    knots = max(2, int(round(freq)) + 2)
    vals = rng.standard_normal(knots).astype(np.float32)
    x = np.linspace(0.0, knots - 1.0001, n, dtype=np.float32)
    i = np.floor(x).astype(np.int32)
    f = x - i
    f = f * f * (3.0 - 2.0 * f)
    out = vals[i] * (1.0 - f) + vals[np.minimum(i + 1, knots - 1)] * f
    std = float(np.std(out))
    return out / std if std > 1e-6 else np.zeros(n, dtype=np.float32)


def fbm_1d(n: int, base_freq: float, octaves: int, rng: np.random.Generator, falloff: float = 0.5) -> np.ndarray:
    acc = np.zeros(n, dtype=np.float32)
    amp = 1.0
    norm = 0.0
    freq = base_freq
    for _ in range(octaves):
        acc += amp * value_noise_1d(n, freq, rng)
        norm += amp
        amp *= falloff
        freq *= 2.05
    return acc / max(norm, 1e-6)


def value_noise_2d(h: int, w: int, fy: int, fx: int, rng: np.random.Generator) -> np.ndarray:
    grid = rng.standard_normal((fy + 2, fx + 2)).astype(np.float32)
    yy = np.linspace(0.0, fy - 1e-4, h, dtype=np.float32)
    xx = np.linspace(0.0, fx - 1e-4, w, dtype=np.float32)
    yi = np.floor(yy).astype(np.int32)
    xi = np.floor(xx).astype(np.int32)
    yf = yy - yi
    xf = xx - xi
    yf = (yf * yf * (3.0 - 2.0 * yf))[:, None]
    xf = (xf * xf * (3.0 - 2.0 * xf))[None, :]
    g00 = grid[yi[:, None], xi[None, :]]
    g10 = grid[yi[:, None], xi[None, :] + 1]
    g01 = grid[yi[:, None] + 1, xi[None, :]]
    g11 = grid[yi[:, None] + 1, xi[None, :] + 1]
    return (g00 * (1.0 - xf) + g10 * xf) * (1.0 - yf) + (g01 * (1.0 - xf) + g11 * xf) * yf


def gaussian_blur_1d_axis(arr: np.ndarray, sigma: float, axis: int) -> np.ndarray:
    if sigma <= 0.15:
        return arr
    radius = max(1, int(math.ceil(sigma * 3.0)))
    xs = np.arange(-radius, radius + 1, dtype=np.float32)
    k = np.exp(-0.5 * (xs / sigma) ** 2)
    k /= k.sum()
    if axis == 1:
        padded = np.pad(arr, ((0, 0), (radius, radius)), mode="edge")
        out = np.zeros_like(arr, dtype=np.float32)
        for idx, weight in enumerate(k):
            out += weight * padded[:, idx : idx + arr.shape[1]]
        return out
    padded = np.pad(arr, ((radius, radius), (0, 0)), mode="edge")
    out = np.zeros_like(arr, dtype=np.float32)
    for idx, weight in enumerate(k):
        out += weight * padded[idx : idx + arr.shape[0], :]
    return out


def gaussian_blur_2d(arr: np.ndarray, sy: float, sx: float) -> np.ndarray:
    return gaussian_blur_1d_axis(gaussian_blur_1d_axis(arr, sx, axis=1), sy, axis=0)


@dataclass(frozen=True)
class BrushSpec:
    name: str
    width: int
    height: int
    seed: int
    pad_left: float         # left margin before main landing
    pad_right: float        # right margin after longest bristle flick
    arch: float             # primary upward/downward spine bend (in [-1,1] y units)
    s_curve: float          # graceful second-harmonic S-bend
    tilt: float             # subtle diagonal left->right sweep
    entry_slant: float      # chisel angle at touch-down (positive = bottom leads)
    entry_bow: float        # rounded filbert landing curvature
    entry_tuft_len: float   # length of crisp left heel bristle lead-ins
    tail_len: float         # length of expressive dry-brush exit zone
    tail_taper: float       # narrowing of brush body toward lift-off
    tail_spread: float      # subtle bristle fanout / curl at exit
    tail_curve: float       # upward/downward flick of the bristle tail
    belly_half_h: float     # base vertical half-height of solid stroke
    clump_count: int        # distinct bristle ribbons
    hair_count: int         # fine sub-bristles
    ridge_amp: float        # impasto ridge depth
    edge_lip: float         # heaped oil bead along top/bottom rim
    dry_gap: float          # strength of crisp separation between tail wisps
    edge_wobble: float      # organic pressure wave along upper/lower borders
    flick_count: int        # number of crisp trailing paint flecks
    is_hero: bool = False
    is_ghost: bool = False


def sample_1d(arr: np.ndarray, tc: np.ndarray) -> np.ndarray:
    n = arr.shape[0]
    idx = np.clip(tc * (n - 1), 0.0, n - 1.0001)
    i0 = np.floor(idx).astype(np.int32)
    f = idx - i0
    return arr[i0] * (1.0 - f) + arr[np.minimum(i0 + 1, n - 1)] * f


def render_brush(spec: BrushSpec) -> Image.Image:
    ss = 2
    w = spec.width * ss
    h = spec.height * ss
    rng = np.random.default_rng(spec.seed)

    u = np.linspace(0.0, 1.0, w, dtype=np.float32)
    v = np.linspace(-1.0, 1.0, h, dtype=np.float32)
    xx = u[None, :]
    yy = v[:, None]

    # ── Energetic calligraphic spine (gentle arch + subtle S-curve + flick) ──
    hand_tremor = fbm_1d(w, 2.2, 2, rng, 0.45) * 0.016
    tail_start = 1.0 - spec.pad_right - spec.tail_len
    exit_u = np.clip((u - tail_start) / max(spec.tail_len, 1e-4), 0.0, 1.0)
    spine = (
        spec.arch * np.sin(math.pi * np.clip((u - 0.04) / 0.90, 0.0, 1.0))
        + spec.s_curve * np.sin(2.0 * math.pi * np.clip((u - 0.05) / 0.90, 0.0, 1.0))
        + spec.tilt * (u - 0.5)
        + spec.tail_curve * (exit_u ** 1.85)
        + hand_tremor
    )

    # ── Painter's pressure envelope (tapered landing, rich belly, swift lift) ─
    pressure_wave = fbm_1d(w, 2.8, 2, rng, 0.5) * 0.032
    left_ramp = smoothstep(spec.pad_left - 0.02, spec.pad_left + (0.065 if spec.width > 900 else 0.11), u)
    # Full confident body with gentle narrowing before exit
    belly_env = (
        (0.76 + 0.24 * (left_ramp ** 0.55))
        * (1.0 + 0.055 * np.sin(math.pi * np.clip((u - 0.06) / 0.72, 0.0, 1.0)))
        * (1.0 - spec.tail_taper * (smoothstep(tail_start - 0.12, 0.96, u) ** 1.25))
        + pressure_wave
    )
    half_h = spec.belly_half_h * np.clip(belly_env, 0.48, 1.16)

    # Subtle flare on the very ends of trailing wisps only
    dy = yy - spine[None, :]
    s = dy / np.maximum(half_h[None, :], 1e-4)

    # Organic hand-brushed top and bottom borders (broad calm waves + micro notches)
    top_wave = fbm_1d(w, 5.2, 3, rng, 0.52) * spec.edge_wobble
    bot_wave = fbm_1d(w, 4.9, 3, rng, 0.52) * spec.edge_wobble
    # Slight tapered pinching at far corners so stroke feels sculpted, never boxy
    corner_pinch = 0.08 * (1.0 - smoothstep(spec.pad_left, spec.pad_left + 0.10, u))
    top_edge = -1.0 + top_wave[None, :] + corner_pinch[None, :] * 0.9
    bot_edge = 1.0 + bot_wave[None, :] - corner_pinch[None, :] * 0.7
    t = (s - top_edge) / np.maximum(bot_edge - top_edge, 1e-4)

    # Slight organic bristle curving/fanning along sweep
    drift = value_noise_2d(h, w, 6, 3, rng) * 0.014
    fan_shift = (t - 0.5) * spec.tail_spread * (exit_u[None, :] ** 1.5)
    t_bristle = t + drift - fan_shift

    # ── Expressive clustered bristle ribbons (sharp, distinct, hand-painted) ─
    gn = 1024
    g = np.linspace(0.0, 1.0, gn, dtype=np.float32)

    clump_c = np.linspace(0.035, 0.965, spec.clump_count, dtype=np.float32)
    clump_c += rng.uniform(-0.018, 0.018, spec.clump_count).astype(np.float32)
    clump_c = np.clip(clump_c, 0.015, 0.985)
    clump_w = (0.95 / spec.clump_count) * rng.uniform(0.62, 1.15, spec.clump_count).astype(np.float32)

    # Filbert taper: upper-middle clumps sweep longest into expressive painterly flicks;
    # extreme top/bottom edge clumps pull back earlier!
    filbert_curve = 1.0 - 0.72 * ((clump_c - 0.44) * 2.0) ** 2
    clump_reach = np.clip(filbert_curve + rng.uniform(-0.34, 0.30, spec.clump_count), 0.14, 1.0)
    # Pick 3-4 distinct hero tail streaks so the brush lift-off reads unmistakably artistic!
    hero_idx = np.argsort(rng.random(spec.clump_count))[:4]
    for rank, idx in enumerate(hero_idx):
        clump_reach[idx] = 0.88 + 0.12 * (rank % 2) + rng.uniform(-0.04, 0.14)
    # A couple short inner pull-backs create poetic negative-space valleys in the exit!
    valley_idx = rng.choice(np.arange(1, spec.clump_count - 1), size=max(2, spec.clump_count // 5), replace=False)
    for idx in valley_idx:
        if idx not in hero_idx:
            clump_reach[idx] = np.minimum(clump_reach[idx], rng.uniform(0.18, 0.42))

    # Left entry bristle stagger (crisp painted heel, subtle dry-brush lead streaks)
    clump_left = rng.uniform(-0.55, 0.45, spec.clump_count).astype(np.float32)
    lead_idx = rng.choice(np.arange(1, spec.clump_count - 1), size=2, replace=False)
    clump_left[lead_idx] = rng.uniform(-0.98, -0.68, size=2).astype(np.float32)

    clump_load = rng.uniform(0.74, 1.08, spec.clump_count).astype(np.float32)

    reach_1d = np.zeros(gn, dtype=np.float32)
    left_1d = np.zeros(gn, dtype=np.float32)
    load_1d = np.zeros(gn, dtype=np.float32)
    ridge_1d = np.zeros(gn, dtype=np.float32)
    tail_ribbon_1d = np.zeros(gn, dtype=np.float32)
    w_sum = np.zeros(gn, dtype=np.float32)

    for i in range(spec.clump_count):
        d = (g - clump_c[i]) / max(clump_w[i] * 0.62, 1e-4)
        kern = np.exp(-0.5 * d * d).astype(np.float32)
        reach_1d += kern * clump_reach[i]
        left_1d += kern * clump_left[i]
        load_1d += kern * clump_load[i]
        ridge_1d += np.exp(-1.15 * d * d).astype(np.float32) * (0.72 + 0.28 * clump_load[i])
        # Sharper ribbon mask so dry-brush tails stay crisp and distinct (never smoggy!)
        tail_ribbon_1d = np.maximum(tail_ribbon_1d, np.exp(-1.75 * d * d).astype(np.float32))
        w_sum += kern

    reach_1d /= np.maximum(w_sum, 1e-5)
    left_1d /= np.maximum(w_sum, 1e-5)
    load_1d /= np.maximum(w_sum, 1e-5)
    ridge_1d /= np.maximum(ridge_1d.max(), 1e-5)

    # Fine bristles for crisp texture + wispy hair ends
    hair_c = np.linspace(0.0, 1.0, spec.hair_count, dtype=np.float32)
    hair_c += rng.uniform(-0.0022, 0.0022, spec.hair_count).astype(np.float32)
    hair_amp = rng.uniform(0.32, 1.0, spec.hair_count).astype(np.float32)
    hair_reach = rng.uniform(-0.14, 0.16, spec.hair_count).astype(np.float32)
    hair_w = 0.48 / spec.hair_count
    hair_prof = np.zeros(gn, dtype=np.float32)
    hair_r1d = np.zeros(gn, dtype=np.float32)
    hw_sum = np.zeros(gn, dtype=np.float32)
    for i in range(spec.hair_count):
        d = (g - hair_c[i]) / hair_w
        k = np.exp(-0.5 * d * d).astype(np.float32)
        hair_prof += k * hair_amp[i]
        hair_r1d += k * hair_reach[i]
        hw_sum += k
    hair_prof = np.clip(hair_prof / np.maximum(hair_prof.max(), 1e-5), 0.0, 1.0)
    hair_r1d /= np.maximum(hw_sum, 1e-5)

    # Sample 2D fields along brush flow
    tc = np.clip(t_bristle, 0.0, 1.0)
    reach_2d = sample_1d(np.clip(reach_1d * 0.86 + (0.5 + hair_r1d * 0.9) * 0.20, 0.10, 1.12), tc)
    left_2d = sample_1d(left_1d, tc)
    ridge_2d = sample_1d(ridge_1d, tc)
    ribbon_2d = sample_1d(tail_ribbon_1d, tc)
    hair_2d = sample_1d(hair_prof, tc)
    load_2d = sample_1d(load_1d, tc)

    # Combined crisp bristle fiber signal for splitting dry ends
    fiber = np.clip(ribbon_2d * 0.68 + hair_2d * 0.36, 0.0, 1.0)

    # ── Left entry: crisp oblique filbert landing with tiny staggered tufts ──
    ec = 2.0 * tc - 1.0
    x_entry = (
        spec.pad_left
        + spec.entry_slant * ec
        + spec.entry_bow * (ec * ec)
        + left_2d * spec.entry_tuft_len
    )
    # Tight crisp alpha transition (~2px at 1x) so paint looks thick & tactile, never blurry!
    entry_sharp = 0.0055 if spec.width > 900 else 0.0095
    left_alpha = smoothstep(-entry_sharp, entry_sharp * 0.9, xx - x_entry)
    # Open narrow dry-brush gaps only in the outermost staggered heel wisps
    entry_tip_zone = 1.0 - smoothstep(spec.pad_left - 0.005, spec.pad_left + spec.entry_tuft_len * 1.4 + 0.015, xx)
    entry_split = smoothstep(0.32, 0.56, fiber)
    left_alpha *= 1.0 - entry_tip_zone * (1.0 - entry_split) * 0.85

    # ── Right exit: crisp, dramatic tapering bristle tails ───────────────────
    x_exit_end = tail_start + spec.tail_len * reach_2d
    exit_prog = np.clip((xx - tail_start) / max(spec.tail_len, 1e-4), 0.0, 1.25)

    # Taper each bristle ribbon sharp as it nears its individual tip
    tip_sharp = 0.010 if spec.width > 900 else 0.016
    right_len_mask = 1.0 - smoothstep(-tip_sharp, tip_sharp * 0.65, xx - x_exit_end)

    # Progressive crisp separation: starts gentle, opens clean dark canvas splits
    # between distinct curved ribbons, thinning each ribbon to a pointed hair!
    split_ramp = smoothstep(0.02, 0.80, exit_prog)
    # High-contrast threshold so ribbons stay SOLID & CRISP right up to their tip!
    ribbon_thresh = 0.16 + spec.dry_gap * (split_ramp ** 0.88) * 0.70
    ribbon_pass = smoothstep(ribbon_thresh - 0.08, ribbon_thresh + 0.07, fiber)
    right_alpha = right_len_mask * ((1.0 - split_ramp * 0.98) + split_ramp * 0.98 * ribbon_pass)

    # Taper final opacity softly only at the absolute last 25% of each flick
    final_dist = (x_exit_end - xx) / max(tip_sharp * 2.8, 1e-4)
    right_alpha *= np.clip(0.28 + 0.72 * smoothstep(0.0, 1.0, final_dist), 0.0, 1.0)
    right_alpha *= 1.0 - smoothstep(0.962, 0.994, xx)

    # ── Upper & lower painterly edges: crisp organic bristle skirt ───────────
    # Keep top/bottom razor-clean yet unmistakably hairy and organic
    edge_dist = np.minimum(t, 1.0 - t)
    skirt_noise = value_noise_2d(h, w, 12, 22 if spec.width > 900 else 12, rng) * 0.12
    # Crisp edge contour modulated by bristle ridges along the skirt
    edge_warp = (ridge_2d - 0.5) * 0.065 + (hair_2d - 0.5) * 0.032 + skirt_noise * 0.08
    # Very thin crisp feather (~0.015-0.025 in normalized ribbon height)
    side_alpha = smoothstep(-0.018, 0.022, edge_dist + edge_warp)

    # Occasional tiny crisp horizontal dry-skip slit right on upper/lower shoulder near right end
    shoulder_mask = np.clip(1.0 - smoothstep(0.04, 0.14, edge_dist), 0.0, 1.0) * smoothstep(0.55, 0.85, xx)
    skit_noise = value_noise_2d(h, w, 26, 10 if spec.width > 900 else 6, rng)
    side_skips = 1.0 - shoulder_mask * smoothstep(0.35, 0.65, -skit_noise) * 0.72

    # Solid opaque text safe-zone so letters NEVER lose contrast!
    safe_x = smoothstep(spec.pad_left + 0.045, spec.pad_left + 0.095, xx) * (1.0 - smoothstep(tail_start - 0.03, tail_start + 0.02, xx))
    safe_y = smoothstep(0.08, 0.16, edge_dist)
    safe_zone = safe_x * safe_y

    alpha = left_alpha * right_alpha * side_alpha * side_skips
    alpha = np.maximum(alpha, safe_zone * 0.996)

    # Subtle crisp stray oil wisps (delicate horizontal hair flicks trailing off the brush exit)
    yy_px = (yy + 1.0) * 0.5 * h
    xx_px = xx * w
    for _ in range(spec.flick_count):
        fx0 = (tail_start + spec.tail_len * rng.uniform(0.42, 0.86)) * w
        fy0 = (0.5 + rng.uniform(-0.26, 0.26)) * h
        flen = rng.uniform(0.014, 0.032) * w
        frad = rng.uniform(0.9, 1.7) * ss
        fcurve = rng.uniform(-0.045, 0.045) * h
        fp = (xx_px - fx0) / max(flen, 1e-4)
        fp_pos = np.maximum(fp, 0.0)
        fy_line = fy0 + fcurve * (fp_pos ** 1.55)
        dist = np.abs(yy_px - fy_line)
        taper_r = frad * np.clip(1.0 - np.abs(fp - 0.30) * 1.45, 0.0, 1.0)
        in_span = (fp >= 0.0) & (fp <= 1.0) & (taper_r > 0.05)
        fleck = (1.0 - smoothstep(np.maximum(taper_r - 0.65, 0.0), taper_r + 0.65, dist)) * in_span
        alpha = np.maximum(alpha, fleck * rng.uniform(0.62, 0.92))

    # Ghost strokes are slightly more delicate / airier wash
    if spec.is_ghost:
        alpha *= 0.86

    # Guarantee zero alpha at canvas perimeter (no box clipping ever!)
    guard_x = np.minimum(smoothstep(0.002, 0.012, xx), 1.0 - smoothstep(0.988, 0.998, xx))
    guard_y = np.minimum(smoothstep(0.012, 0.042, (yy + 1.0) * 0.5), smoothstep(0.012, 0.042, (1.0 - yy) * 0.5))
    alpha = np.clip(alpha * guard_x * guard_y, 0.0, 1.0)

    # Very light anti-aliasing smooth only (keeps edges razor-crisp and painterly!)
    alpha = gaussian_blur_2d(alpha, 0.35, 0.35)
    alpha = np.clip(alpha, 0.0, 1.0)

    # ── 3D Impasto oil heightfield H(x, y) ───────────────────────────────────
    # Thick buttery oil dome with distinct piled-up brush edges & bold smooth ridges
    tc_clamped = np.clip(t_bristle, 0.0, 1.0)
    body_dome = np.clip(1.0 - (2.0 * tc_clamped - 1.0) ** 4, 0.0, 1.0) ** 0.42
    edge_bead = (
        np.exp(-((tc_clamped - 0.085) / 0.048) ** 2)
        + np.exp(-((tc_clamped - 0.915) / 0.048) ** 2)
    ) * spec.edge_lip
    entry_bead = np.exp(-((xx - (x_entry + 0.016)) / 0.017) ** 2) * (0.34 if spec.is_hero else 0.24)
    # Coherent sculptural bristle ridges (smooth painterly ribbons, low grain!)
    ridge_mod = 0.55 + 0.45 * smoothstep(spec.pad_left, 0.78, xx)
    impasto_ridges = (ridge_2d * 0.74 + hair_2d * 0.26 - 0.5) * spec.ridge_amp * ridge_mod
    # Subtle painterly thick-thin pressure modulation along the drag
    press_swell = value_noise_2d(h, w, 4, 10 if spec.width > 900 else 6, rng) * 0.045

    thickness = (1.0 - 0.34 * smoothstep(tail_start - 0.06, 0.96, xx)) * load_2d
    height = (
        (body_dome * 0.60 + edge_bead + entry_bead + impasto_ridges + press_swell) * thickness
    ) * smoothstep(0.04, 0.28, alpha)

    # Smooth heightfield into luscious oil ridges (eliminates noisy grain & shrinks WebP size!)
    height = gaussian_blur_2d(height, 1.0, 1.65)

    gy, gx = np.gradient(height)
    n_strength = 4.9 if spec.width > 900 else 5.6
    nx = -gx * n_strength
    ny = -gy * n_strength
    nz = np.ones_like(height)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx /= nlen
    ny /= nlen
    nz /= nlen

    # Upper-left Starry Night raking light
    lx, ly, lz = -0.46, -0.76, 0.45
    ln = math.sqrt(lx * lx + ly * ly + lz * lz)
    lx, ly, lz = lx / ln, ly / ln, lz / ln
    ndotl = np.clip(nx * lx + ny * ly + nz * lz, 0.0, 1.0)
    base_ndotl = lz

    hx, hy, hz = lx, ly, lz + 1.0
    hn = math.sqrt(hx * hx + hy * hy + hz * hz)
    ndoth = np.clip((nx * hx + ny * hy + nz * hz) / hn, 0.0, 1.0)
    spec_wet = (ndoth ** 12.0) * (0.34 if spec.is_hero else 0.26)

    # Luminous wet-paint upper shoulder glow + crisp lower thickness drop shadow
    upper_sheen = np.exp(-((tc_clamped - 0.20) / 0.16) ** 2) * (1.0 - smoothstep(tail_start + 0.03, 0.96, xx)) * 0.12
    lower_shade = np.exp(-((tc_clamped - 0.92) / 0.10) ** 2) * 0.18
    valley_ao = np.clip(impasto_ridges * 0.36, -0.10, 0.08)

    shade = 0.50 + (ndotl - base_ndotl) * (1.02 if spec.is_hero else 0.92) + spec_wet + upper_sheen - lower_shade + valley_ao
    shade = np.clip(shade, 0.18, 0.94)

    # Subtle warm-crest / cool-trough oil glaze temperature modulation
    temp = np.clip((shade - 0.50) * 0.18, -0.05, 0.06)
    r = np.clip(shade + temp * 0.70, 0.0, 1.0)
    g_ch = np.clip(shade + temp * 0.22, 0.0, 1.0)
    b = np.clip(shade - temp * 0.55, 0.0, 1.0)

    # Un-premultiplied neutral bleed outside the silhouette so alpha feathering never halos dark
    pm = smoothstep(0.01, 0.16, alpha)
    r = 0.50 * (1.0 - pm) + r * pm
    g_ch = 0.50 * (1.0 - pm) + g_ch * pm
    b = 0.50 * (1.0 - pm) + b * pm

    rgba = np.stack([r, g_ch, b, alpha], axis=-1)
    rgba_u8 = np.clip(np.round(rgba * 255.0), 0, 255).astype(np.uint8)
    img = Image.fromarray(rgba_u8, mode="RGBA")
    return img.resize((spec.width, spec.height), Image.Resampling.LANCZOS)


@dataclass(frozen=True)
class GroundSpec:
    """Broad strokes side by side. Lengths are CSS pixels; four of them go top, right, bottom, left."""

    name: str
    seed: int
    density: int                          # image pixels per CSS pixel
    slices: tuple[int, int, int, int]     # the parts that never repeat
    tile: tuple[int, int]                 # width and height of the part that does
    outside: tuple[int, int, int, int]    # how far the paint reaches past the panel
    strokes: int                          # strokes in one tile
    wave: float                           # how far the side of a stroke wavers
    tuft: float                           # unevenness where the brush lands
    tail: float                           # length of the dry end
    rib: float                            # width of one ridge of bristles


NIGHTS = np.array([[15, 18, 47], [14, 19, 49], [16, 19, 48], [14, 17, 44], [15, 18, 46]], dtype=np.float32)
RIM_BLUE = np.array([27, 48, 100], dtype=np.float32)
MOONLIGHT = np.array([112, 156, 214], dtype=np.float32)


def ring_noise(phase: np.ndarray, knots: int, rng: np.random.Generator) -> np.ndarray:
    """Noise from -1 to 1 that ends where it began as the phase goes from 0 to 1."""
    vals = rng.uniform(-1.0, 1.0, knots).astype(np.float32)
    at = (phase % 1.0) * knots
    i = np.floor(at).astype(np.int32)
    f = smoothstep(0.0, 1.0, at - i)
    return vals[i % knots] * (1.0 - f) + vals[(i + 1) % knots] * f


def torus_noise(v: np.ndarray, u: np.ndarray, rows: int, cols: int, rng: np.random.Generator) -> np.ndarray:
    """The same in two directions."""
    grid = rng.uniform(-1.0, 1.0, (rows, cols)).astype(np.float32)
    y, x = (v % 1.0) * rows, (u % 1.0) * cols
    i, j = np.floor(y).astype(np.int32), np.floor(x).astype(np.int32)
    fy, fx = smoothstep(0.0, 1.0, y - i), smoothstep(0.0, 1.0, x - j)
    i0, i1, j0, j1 = i % rows, (i + 1) % rows, j % cols, (j + 1) % cols
    return (grid[i0, j0] * (1.0 - fx) + grid[i0, j1] * fx) * (1.0 - fy) + (grid[i1, j0] * (1.0 - fx) + grid[i1, j1] * fx) * fy


def render_ground(spec: GroundSpec) -> Image.Image:
    ss = 2
    rng = np.random.default_rng(spec.seed)
    top, right, bottom, left = spec.slices
    out_top, out_right, out_bottom, out_left = spec.outside
    tile_w, tile_h = spec.tile
    w, h = left + tile_w + right, top + tile_h + bottom
    scale = spec.density * ss
    xx, yy = np.meshgrid(
        (np.arange(w * scale, dtype=np.float32) + 0.5) / scale,
        (np.arange(h * scale, dtype=np.float32) + 0.5) / scale,
    )
    u = ((xx - left) / tile_w) % 1.0
    n = spec.strokes
    rib = spec.rib

    def wave() -> np.ndarray:
        broad = ring_noise(u, max(2, round(tile_w / 95)), rng)
        return spec.wave * (0.78 * broad + 0.22 * ring_noise(u, max(3, round(tile_w / 32)), rng))

    # ── Strokes one below the other, each with its own wavering side ─────────
    cuts = np.append((np.arange(n) + np.append(0.0, rng.uniform(-0.24, 0.24, n - 1))) / n, 1.0) * tile_h
    sides = [wave() for _ in range(n)]
    sides.append(sides[0])
    first_side = out_top * 0.52
    y = (yy - first_side) % tile_h
    y = np.where(y < sides[0], y + tile_h, y)
    stroke = np.zeros(y.shape, dtype=np.int32)
    start, end = cuts[0] + sides[0], cuts[1] + sides[1]
    for i in range(1, n):
        below = y >= cuts[i] + sides[i]
        stroke = np.where(below, i, stroke)
        start = np.where(below, cuts[i] + sides[i], start)
        end = np.where(below, cuts[i + 1] + sides[i + 1], end)
    t = (y - start) / (end - start)
    # Bristles follow the bends of their own stroke.
    line = (cuts[stroke] + t * (cuts[stroke + 1] - cuts[stroke])) / tile_h

    def bristles(width: float) -> np.ndarray:
        return ring_noise(line, round(tile_h / (rib * width)), rng)

    hairs = torus_noise(line, u, round(tile_h / (rib * 0.36)), max(2, round(tile_w / 90)), rng)
    ribs = torus_noise(line, u, round(tile_h / rib), max(2, round(tile_w / 140)), rng)
    rib_end, hair_end = bristles(1.1), bristles(0.4)
    round_off = np.abs(2.0 * t - 1.0) ** 3

    # ── Left: the brush lands, every stroke in a place of its own ────────────
    early = np.clip(bristles(0.8) - 0.45, 0.0, 1.0) * 1.3
    lands = (np.arange(n) * 0.618 % 1.0)[stroke] * out_left * 0.55
    slant = np.where(np.arange(n) % 2, -0.5, 0.5)[stroke] * (t - 0.5)
    x_in = lands + spec.tuft * (slant + 0.5 * round_off + 0.26 * rib_end + 0.10 * hair_end - early)
    x_in = 0.8 + out_left * (x_in - x_in.min()) / np.ptp(x_in)
    from_left = xx - x_in

    # ── Right: it runs dry, and the bristles part ────────────────────────────
    lifts = ((np.arange(n) * 0.382 + 0.15) % 1.0)[stroke] * out_right * 0.42
    reach = np.clip(0.5 + 0.62 * bristles(0.9) + 0.3 * bristles(0.35), 0.0, 1.0)
    x_out = w - 1.0 - lifts - spec.tail * (0.25 * round_off + 1.0 - reach)
    dry = np.clip((xx - (w - right + 4)) / (right - 6), 0.0, 1.0) ** 1.5
    fibre = 0.5 + 0.25 * (ribs + bristles(0.42))
    parted = smoothstep(0.0, 0.1, fibre + 0.1 - dry * 0.67)

    # ── Top and bottom: the sides of the outer strokes, pinched at both ends ─
    pinch = out_top * (
        0.55 * (1.0 - smoothstep(0.0, left * 0.8, xx)) ** 2 + 0.9 * smoothstep(w - right * 0.9, w, xx) ** 1.6
    )
    from_side = np.minimum(
        yy - (first_side + sides[0] + pinch),
        (h - out_bottom * 0.52 + wave() - pinch) - yy,
    )
    skips = torus_noise(line, u, round(tile_h / (rib * 0.3)), max(3, round(tile_w / 45)), rng)
    slits = 1.0 - (1.0 - smoothstep(rib * 0.25, rib * 0.9, from_side)) * smoothstep(0.25, 0.5, skips) * 0.8

    soft = 0.45
    alpha = slits * parted
    for distance in (from_left, x_out - xx, from_side):
        alpha = alpha * smoothstep(-soft, soft, distance)

    # ── Relief: thick at the rim, calm where the words stand ─────────────────
    inward = np.minimum(
        np.minimum(from_left / (left - out_left * 0.6), from_side / (top - first_side - spec.wave)),
        (w - out_right * 0.35 - xx) / (right - out_right * 0.35),
    )
    # Every bristle drags the blue of the rim a little further in, or less far.
    rim = 1.0 - smoothstep(0.12, 0.96, inward * (1.45 + 0.45 * rib_end))
    bead = np.exp(-(((np.minimum(from_left, from_side) - 0.42 * rib) / (0.3 * rib)) ** 2))
    overlap = np.exp(-(((end - y) / (0.4 * rib)) ** 2))
    height = rib * (
        (0.6 * ribs + 0.4 * hairs) * (0.08 + 0.24 * rim) + 0.22 * bead + overlap * (0.05 + 0.08 * rim)
    )
    height = gaussian_blur_2d(height * smoothstep(0.0, 0.5, alpha), 0.09 * rib * scale, 0.2 * rib * scale)
    gy, gx = np.gradient(height, 1.0 / scale)
    light = np.clip(gx * 0.46 + gy * 0.76, -1.0, 1.0)[..., None]

    rim = rim[..., None]
    paint = NIGHTS[np.arange(n) % len(NIGHTS)][stroke]
    paint = paint + (RIM_BLUE - paint) * 0.62 * rim**1.3
    paint = paint * (1.0 + 0.12 * ribs[..., None] * (0.3 + 0.7 * rim))
    lit, shaded = np.clip(light, 0.0, 1.0), np.clip(-light, 0.0, 1.0)
    paint = paint * (1.0 - 0.85 * shaded) + (MOONLIGHT - paint) * lit * (0.16 + 0.59 * rim)

    # Averaged with their alpha, so the soft edge keeps the colour of the paint.
    alpha = alpha[..., None]
    pixels = np.concatenate([paint * alpha, alpha], axis=-1)
    pixels = pixels.reshape(h * spec.density, ss, w * spec.density, ss, 4).mean(axis=(1, 3))
    alpha = pixels[..., 3:]
    rgb = np.where(alpha > 0.01, pixels[..., :3] / np.maximum(alpha, 0.01), RIM_BLUE * 0.7)
    rgba = np.concatenate([rgb, alpha * 255.0], axis=-1)
    return Image.fromarray(np.clip(np.round(rgba), 0, 255).astype(np.uint8), mode="RGBA")


SPECS: tuple[BrushSpec, ...] = (
    # Hero loaded filbert swipe (End turn, New Dreamer, Continue, Dream again)
    BrushSpec(
        name="brush-hero",
        width=560, height=136, seed=109,
        pad_left=0.042, pad_right=0.022,
        arch=-0.048, s_curve=0.018, tilt=-0.018,
        entry_slant=0.026, entry_bow=0.018, entry_tuft_len=0.026,
        tail_len=0.145, tail_taper=0.16, tail_spread=0.09, tail_curve=-0.032,
        belly_half_h=0.72, clump_count=16, hair_count=96,
        ridge_amp=0.38, edge_lip=0.34, dry_gap=0.78, edge_wobble=0.048,
        flick_count=4, is_hero=True,
    ),
    # Compact pill stroke A — buoyant upward arc
    BrushSpec(
        name="brush-pill-a",
        width=520, height=128, seed=211,
        pad_left=0.044, pad_right=0.024,
        arch=-0.042, s_curve=-0.014, tilt=0.014,
        entry_slant=-0.022, entry_bow=0.020, entry_tuft_len=0.024,
        tail_len=0.138, tail_taper=0.14, tail_spread=0.08, tail_curve=-0.024,
        belly_half_h=0.70, clump_count=15, hair_count=88,
        ridge_amp=0.34, edge_lip=0.28, dry_gap=0.76, edge_wobble=0.044,
        flick_count=3,
    ),
    # Compact pill stroke B — confident downward sweep with longer wispy tail
    BrushSpec(
        name="brush-pill-b",
        width=520, height=128, seed=331,
        pad_left=0.040, pad_right=0.022,
        arch=0.034, s_curve=0.016, tilt=-0.022,
        entry_slant=0.024, entry_bow=0.016, entry_tuft_len=0.028,
        tail_len=0.148, tail_taper=0.16, tail_spread=0.10, tail_curve=0.022,
        belly_half_h=0.70, clump_count=16, hair_count=92,
        ridge_amp=0.36, edge_lip=0.28, dry_gap=0.80, edge_wobble=0.050,
        flick_count=4,
    ),
    # Compact pill stroke C — calm poised horizontal swipe
    BrushSpec(
        name="brush-pill-c",
        width=520, height=128, seed=443,
        pad_left=0.046, pad_right=0.024,
        arch=-0.026, s_curve=0.012, tilt=-0.010,
        entry_slant=-0.016, entry_bow=0.022, entry_tuft_len=0.022,
        tail_len=0.132, tail_taper=0.13, tail_spread=0.075, tail_curve=-0.016,
        belly_half_h=0.71, clump_count=14, hair_count=84,
        ridge_amp=0.32, edge_lip=0.30, dry_gap=0.74, edge_wobble=0.042,
        flick_count=3,
    ),
    # Delicate dry-wash stroke for quiet ghost / Cancel actions
    BrushSpec(
        name="brush-ghost",
        width=480, height=116, seed=887,
        pad_left=0.048, pad_right=0.028,
        arch=-0.028, s_curve=0.012, tilt=-0.012,
        entry_slant=0.018, entry_bow=0.020, entry_tuft_len=0.028,
        tail_len=0.155, tail_taper=0.20, tail_spread=0.11, tail_curve=-0.026,
        belly_half_h=0.66, clump_count=14, hair_count=80,
        ridge_amp=0.26, edge_lip=0.18, dry_gap=0.84, edge_wobble=0.052,
        flick_count=3, is_ghost=True,
    ),
    # Wide ribbon A — Fight / modal option 1
    BrushSpec(
        name="brush-wide-a",
        width=1080, height=120, seed=557,
        pad_left=0.022, pad_right=0.012,
        arch=-0.036, s_curve=0.016, tilt=-0.012,
        entry_slant=0.014, entry_bow=0.010, entry_tuft_len=0.016,
        tail_len=0.088, tail_taper=0.15, tail_spread=0.085, tail_curve=-0.028,
        belly_half_h=0.72, clump_count=19, hair_count=124,
        ridge_amp=0.32, edge_lip=0.28, dry_gap=0.80, edge_wobble=0.044,
        flick_count=5,
    ),
    # Wide ribbon B — Embrace / modal option 2
    BrushSpec(
        name="brush-wide-b",
        width=1080, height=120, seed=677,
        pad_left=0.025, pad_right=0.012,
        arch=0.028, s_curve=-0.014, tilt=-0.014,
        entry_slant=-0.012, entry_bow=0.012, entry_tuft_len=0.018,
        tail_len=0.095, tail_taper=0.17, tail_spread=0.095, tail_curve=0.022,
        belly_half_h=0.71, clump_count=18, hair_count=118,
        ridge_amp=0.34, edge_lip=0.26, dry_gap=0.82, edge_wobble=0.048,
        flick_count=5,
    ),
    # Wide ribbon C — Run / modal option 3
    BrushSpec(
        name="brush-wide-c",
        width=1080, height=120, seed=797,
        pad_left=0.020, pad_right=0.012,
        arch=-0.024, s_curve=0.012, tilt=0.014,
        entry_slant=0.010, entry_bow=0.011, entry_tuft_len=0.015,
        tail_len=0.084, tail_taper=0.14, tail_spread=0.080, tail_curve=-0.018,
        belly_half_h=0.72, clump_count=20, hair_count=128,
        ridge_amp=0.30, edge_lip=0.26, dry_gap=0.78, edge_wobble=0.042,
        flick_count=4,
    ),
)


# `border-image` in campaign.css repeats the slices, in image pixels, and the reach past the panel.
GROUNDS: tuple[GroundSpec, ...] = (
    # Conversation and patient cards
    GroundSpec(
        name="brush-ground", seed=11, density=2,
        slices=(24, 48, 24, 32), tile=(300, 204), outside=(12, 24, 12, 16),
        strokes=5, wave=4.2, tuft=10, tail=22, rib=4.6,
    ),
    # A single dab: name labels and the walking hint
    GroundSpec(
        name="brush-dab", seed=8, density=3,
        slices=(10, 22, 10, 15), tile=(120, 18), outside=(4, 12, 4, 7),
        strokes=1, wave=2.0, tuft=8, tail=13, rib=2.6,
    ),
)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    total = 0
    images = [(spec.name, render_brush(spec), 86, 92) for spec in SPECS]
    images += [(spec.name, render_ground(spec), 70, 80) for spec in GROUNDS]
    for name, img, quality, alpha_quality in images:
        out_path = OUT_DIR / f"{name}.webp"
        img.save(out_path, format="WEBP", quality=quality, alpha_quality=alpha_quality, method=6)
        sz = out_path.stat().st_size
        total += sz
        print(f"wrote {out_path.relative_to(OUT_DIR.parent.parent.parent)} ({img.width}x{img.height}, {sz / 1024:.1f} KB)")
    print(f"total: {total / 1024:.1f} KB across {len(images)} textures")


if __name__ == "__main__":
    main()
