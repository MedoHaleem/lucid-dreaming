// Shared low-poly helpers for the campaign people. Metres, Y up, the figure faces +Z.
// Every part is named "rig|paint": scripts/build-campaign-models.mjs binds and colours by it.

// ---------- Faces between points ----------

// Faces over rows of points. Rows run bottom to top, points turn from the front (+Z) toward +X.
// `closed` joins the last point to the first; `flip` turns the faces for rows that run the other way.
// Each four-sided patch is split along its ridge, so planes meet in clean, raised edges.
fn skin(rows, closed, flip, color) { plait(rows, closed, flip, color, false) }
// The same; `hollow` splits along the valley instead, so a lining creases where its outside does.
fn plait(rows, closed, flip, color, hollow) {
    let v = []; let f = []; let n = rows[0].len();
    for r in rows { for p in r { v.push(vec3(p)); } }
    let m = if closed { n } else { n - 1 };
    for i in 0..rows.len() - 1 { for j in 0..m {
        let k = (j + 1) % n;
        let q = [i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j]; if flip { q = [q[3], q[2], q[1], q[0]]; }
        let a = v[q[0]]; let b = v[q[1]]; let c = v[q[2]]; let d = v[q[3]];
        let ridge = dot((a + c) - (b + d), cross(c - a, d - b)) >= 0.0; if hollow { ridge = !ridge; }
        for t in if ridge { [[0, 1, 2], [0, 2, 3]] } else { [[1, 2, 3], [1, 3, 0]] } {
            let w = [v[q[t[0]]], v[q[t[1]]], v[q[t[2]]]];
            if length(cross(w[1] - w[0], w[2] - w[0])) > 1e-9 { f.push([q[t[0]], q[t[1]], q[t[2]]]); }
        }
    } }
    mesh(v, f, color)
}

// Rings of points around a limb, every other ring turned half a step: triangles instead of squares.
// `ring(k, a)` gives a point for ring k at angle a (0 front, 90 degrees outward).
fn braid(count, n, flip, color, ring) {
    let v = []; let f = [];
    for k in 0..count { for j in 0..n { v.push(ring.call(k, 2.0 * PI() * (j + if k % 2 == 1 { 0.5 } else { 0.0 }) / n)); } }
    for k in 0..count - 1 { for j in 0..n {
        let i = (j + 1) % n; let a = k * n; let b = a + n;
        let t = if k % 2 == 0 { [[a + j, a + i, b + j], [a + i, b + i, b + j]] } else { [[a + j, b + i, b + j], [a + j, a + i, b + i]] };
        for q in t { f.push(if flip { [q[2], q[1], q[0]] } else { q }); }
    } }
    mesh(v, f, color)
}
// Closes a loop of points with a fan around its middle.
fn lid(loop_, lift, flip, color) {
    let mid = vec3(0, 0, 0); for p in loop_ { mid += vec3(p); } mid = mid * (1.0 / loop_.len()) + vec3(lift);
    let v = loop_.map(|p| vec3(p)) + [mid]; let f = []; let n = loop_.len();
    for j in 0..n { let k = (j + 1) % n; f.push(if flip { [k, j, n] } else { [j, k, n] }); }
    mesh(v, f, color)
}

// Flat planes between named corners (millimetres). "A B C D" is a fan from A; which way round does not
// matter: faces turn outward from the upright line x = 0, z = 20. A line that starts with "^" faces up.
fn planes(corners, list, shape) {
    let v = []; let f = [];
    for entry in list {
        let first = v.len(); let up = entry.starts_with("^"); let line = if up { entry.sub_string(1) } else { entry };
        for name in line.split(" ") { let p = corners[name]; v.push(shape.call(vec3(p[0], p[1], p[2])) * 0.001); }
        for k in first + 1..v.len() - 1 {
            let t = [first, k, k + 1];
            let turn = t.map(|i| atan2(v[i].x, v[i].z - 0.020));
            let y = t.map(|i| v[i].y);
            let spin = (turn[1] - turn[0]) * (y[2] - y[0]) - (turn[2] - turn[0]) * (y[1] - y[0]);
            let across = cross(v[t[1]] - v[t[0]], v[t[2]] - v[t[0]]); if up { spin = across.y; }
            if length(across) > 1e-9 { f.push(if spin > 0.0 { t } else { [t[0], t[2], t[1]] }); }
        }
    }
    mesh(v, f, 0xffffff)
}

// ---------- Cloth ----------

// Cloth with thickness: `rows` is the outside. Returns the outside with its rim (and both apart), and the lining.
fn sheet(rows, thick, flip, color, lining) {
    let nu = rows.len(); let nv = rows[0].len(); let back = [];
    for i in 0..nu { let row = []; for j in 0..nv {
        let du = rows[min(i + 1, nu - 1)][j] - rows[max(i - 1, 0)][j];
        let dv = rows[i][min(j + 1, nv - 1)] - rows[i][max(j - 1, 0)];
        let q = cross(dv, du); let l = length(q); q = if l > 1e-9 { q * (1.0 / l) } else { vec3(0, 0, 0) };
        row.push(rows[i][j] - q * (if flip { -thick } else { thick }));
    } back.push(row); }
    let edge = |a, b, turn| skin([a, b], false, turn, color);
    let col = |r, j| r.map(|x| x[j]);
    let face = skin(rows, false, flip, color);
    let rim = join([
        edge.call(back[0], rows[0], flip), edge.call(rows[nu - 1], back[nu - 1], flip),
        edge.call(col.call(rows, 0), col.call(back, 0), flip), edge.call(col.call(back, nv - 1), col.call(rows, nv - 1), flip),
    ]);
    #{
        out: join([face, rim]), face: face, rim: rim,
        inside: plait(back, false, !flip, lining, true),
    }
}
// A flat strap laid along `path`; `outs` points away from the body. Closed straps join their ends.
fn strap(path, outs, width, thick, closed, color) {
    let n = path.len(); let rows = [[], [], [], []];
    for k in 0..n {
        let a = path[if closed { (k + n - 1) % n } else { max(k - 1, 0) }]; let b = path[if closed { (k + 1) % n } else { min(k + 1, n - 1) }];
        let d = normalize(vec3(b) - vec3(a)); let o = normalize(vec3(outs[k])); let s = normalize(cross(o, d));
        let w = if type_of(width) == "array" { width[k] } else { width };
        let p = vec3(path[k]);
        rows[0].push(p + s * (w * 0.5)); rows[1].push(p + s * (w * 0.5) + o * thick); rows[2].push(p - s * (w * 0.5) + o * thick); rows[3].push(p - s * (w * 0.5));
    }
    let m = [];
    for q in [[0, 1], [1, 2], [2, 3], [3, 0]] { m.push(skin([rows[q[0]], rows[q[1]]], closed, true, color)); }
    if !closed { for k in [0, n - 1] { m.push(skin([[rows[0][k], rows[1][k]], [rows[3][k], rows[2][k]]], false, k == 0, color)); } }
    join(m)
}
// A cut-out shape in the picture plane, bent onto a surface: `bend(x, y)` gives its depth.
fn patch(outline, thick, color, bend) {
    extrude(outline, thick, color).map_vertices(|p| vec3(p.x, p.y, p.z + bend.call(p.x, p.y)))
}
fn button(at, out, r, color) {
    let o = normalize(vec3(out)); let x = normalize(cross(vec3(0, 1, 0), o)); let y = cross(o, x);
    let ring = |rad, h| range(0, 8).map(|k| vec3(at) + x * (sin(k * PI() / 4.0) * rad) + y * (cos(k * PI() / 4.0) * rad) + o * h);
    let rows = [ring.call(r, -0.002), ring.call(r, 0.004), ring.call(r * 0.72, 0.0055), ring.call(r * 0.60, 0.0035)];
    join([skin(rows, true, true, color), lid(rows[3], [0, 0, 0], true, color)])
}
fn range(a, b) { let r = []; for i in a..b { r.push(i); } r }

// ---------- Colour ----------

// Each plane leans a little lighter, darker, warmer or colder, as in the reference sheets.
fn facets(m, base, amount, seed) {
    let b = if type_of(base) == "array" { base } else { hx(base) };
    m.paint_by(|c, n| { let r = hash3(c, seed); let w = hash3(c, seed + 7.0) - 0.5; let k = 1.0 + (r - 0.5) * amount;
        [clamp(b[0] * k * (1.0 + w * amount * 0.35), 0.0, 1.0), clamp(b[1] * k, 0.0, 1.0), clamp(b[2] * k * (1.0 - w * amount * 0.35), 0.0, 1.0)] })
}
// The same, with the painter's light laid in: planes that look up and forward are fair, those that turn
// away or down lean toward `shade_`.
fn formed(m, base, shade_, amount, seed) {
    let b = hx(base); let s = hx(shade_);
    m.paint_by(|c, n| { let r = hash3(c, seed) - 0.5; let l = clamp(0.52 + 0.30 * n.y + 0.42 * n.z - 0.18 * abs(n.x) + r * amount, 0.0, 1.0);
        range(0, 3).map(|k| clamp(lerp(s[k], b[k], l) * (1.0 + r * amount * 0.4), 0.0, 1.0)) })
}
// Planes take their colours from a small palette; those that face down or lie in a fold lean toward `shade_`.
fn patchwork(m, palette, shade_, amount, seed) {
    let list = palette.map(|c| hx(c)); let s = hx(shade_);
    m.paint_by(|c, n| { let b = list[min(floor(hash3(c, seed) * list.len()).to_int(), list.len() - 1)];
        let l = clamp(0.74 + 0.42 * n.y + 0.16 * abs(n.z) + (hash3(c, seed + 3.0) - 0.5) * amount, 0.0, 1.0); range(0, 3).map(|k| lerp(s[k], b[k], l)) })
}
// A face: broad light on the planes that look ahead, shade on those that turn aside.
fn sculpted(m, base, shade_, amount, seed) {
    let b = hx(base); let s = hx(shade_);
    m.paint_by(|c, n| { let l = clamp(0.50 + 0.34 * n.y + 0.52 * n.z - 0.30 * abs(n.x) + (hash3(c, seed) - 0.5) * amount, 0.0, 1.0); range(0, 3).map(|k| lerp(s[k], b[k], l)) })
}
fn hash3(p, seed) { let s = sin(p.x * 127.1 + p.y * 311.7 + p.z * 74.7 + seed * 19.19) * 4375.5453; s - floor(s) }

// ---------- Curves ----------

fn sgnpow(x, e) { let r = abs(x) ** e; if x < 0.0 { -r } else { r } }
fn both(m, name) { [m.named(swap(name, "*", "L")), m.mirror_x().named(swap(name, "*", "R"))] }
fn swap(s, a, b) { let r = s; r.replace(a, b); r }
fn all(parts) { let flat = []; for p in parts { if type_of(p) == "array" { for q in p { flat.push(q); } } else { flat.push(p); } } join(flat) }
