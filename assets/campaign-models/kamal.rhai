// Kamal: an old café regular in a rust cardigan with the lines of a map on it, a cream shirt, round glasses and a grey moustache.
// Fitted to docs/campaign/reference/kamal-*.png on the shared skeleton. Named parts: "rig|paint".
import "kit" as kit;
import "body" as body;

const TITLE = "Kamal";
const EXPECT = #{ height: [1.70, 1.85] };
const SHIRT = 0xe2d6b8;
const SKIN = 0xe0b291;

// Functions, not constants: `kit` calls back into these, and there `global` would mean its own.
fn wool() { [0x9e6536, 0x8a4c2a, 0xaa733c, 0x93582d, 0x7a4226] }
fn table() { [[0.862, 0.186, 0.144, 0.142], [0.90, 0.189, 0.150, 0.144], [0.925, 0.194, 0.156, 0.146], [0.955, 0.211, 0.174, 0.156], [1.04, 0.213, 0.180, 0.155], [1.14, 0.204, 0.174, 0.152], [1.25, 0.204, 0.162, 0.157], [1.34, 0.214, 0.140, 0.159],
    [1.40, 0.221, 0.112, 0.153], [1.436, 0.222, 0.082, 0.137], [1.470, 0.163, 0.064, 0.116], [1.500, 0.104, 0.050, 0.098]] }
fn coat(y, deg, out) { body::shell(table(), y, deg, out) }
fn front(x, y) { body::shell_front(table(), x, y) }
fn opening(y) { interp(y, [0.862, 1.225, 1.31, 1.40, 1.500], [0.004, 0.004, 0.036, 0.066, 0.086]) }

fn cardigan() {
    let parts = []; let n = 15;
    let wrap = |ys, pull| ys.map(|y| { let from = body::shell_turn(table(), y, opening(y)); let to = 360.0 - from;
        linspace(0, 1, n).map(|t| { let free = smoothstep(0.93, 1.0, y) * smoothstep(1.46, 1.40, y) * (if t < 0.01 || t > 0.99 { 0.0 } else { 1.0 }); let j = kit::hash3(vec3(t * 5.3, y * 3.0, 0.2), 5.0) - 0.5; let i = kit::hash3(vec3(t * 5.3, y * 3.0, 0.2), 9.0) - 0.5;
            coat(y + 0.040 * i * free, lerp(from, to, t + 0.030 * j * free), pull + 0.012 * i * free) }) });
    let body_ = kit::sheet(wrap.call([0.915, 0.955, 1.03, 1.12, 1.21, 1.29, 1.36, 1.40, 1.436, 1.470, 1.500], 0.0), 0.006, false, 0xffffff, 0x3c2218);
    parts.push(kit::patchwork(body_.out, wool(), 0x4a2616, 0.35, 1.0).named("trunk|knit")); parts.push(body_.inside.named("trunk|cloth"));
    let hem = kit::sheet(wrap.call([0.862, 0.866, 0.918, 0.926], 0.002), 0.008, false, 0xffffff, 0x2e1a14);
    parts.push(kit::formed(hem.out, 0x85522f, 0x47281a, 0.4, 2.0).named("trunk|band")); parts.push(hem.inside.named("trunk|cloth"));
    // One ribbed border runs up the front, round the neck and down again.
    let up = [[0, 0.862], [0, 0.95], [0, 1.04], [0, 1.13], [0.004, 1.222], [0.036, 1.31], [0.066, 1.40], [0.079, 1.452]];
    let side = |s| up.map(|p| vec3(p[0] * s, p[1], front(p[0], p[1]) + 0.007));
    let l = side.call(1.0); let r = side.call(-1.0); r.reverse();
    let neck = [[0.092, 1.482, 0.026], [0.094, 1.494, -0.040], [0.060, 1.500, -0.090], [0, 1.502, -0.106], [-0.060, 1.500, -0.090], [-0.094, 1.494, -0.040], [-0.092, 1.482, 0.026]].map(|p| vec3(p[0], p[1], p[2]));
    let outs = l.map(|p| vec3(p.x * 3.0, 0.1, 1)) + [[0.9, 0.7, 0.5], [1, 0.6, -0.2], [0.6, 0.6, -0.9], [0, 0.6, -1], [-0.6, 0.6, -0.9], [-1, 0.6, -0.2], [-0.9, 0.7, 0.5]].map(|p| vec3(p[0], p[1], p[2])) + r.map(|p| vec3(p.x * 3.0, 0.1, 1));
    parts.push(kit::formed(kit::strap(l + neck, outs.extract(0, l.len() + neck.len()), 0.034, 0.006, false, 0xffffff), 0x8d5832, 0x4c2a1a, 0.4, 3.0).named("trunk|knit"));
    let back = r.extract(0, 4); parts.push(kit::formed(kit::strap([neck[6]] + back, [vec3(-0.9, 0.7, 0.5)] + back.map(|p| vec3(p.x * 3.0, 0.1, 1)), 0.034, 0.006, false, 0xffffff), 0x8d5832, 0x4c2a1a, 0.4, 4.0).named("trunk|knit"));
    for y in [0.895, 0.975, 1.055, 1.135, 1.208] { parts.push(kit::facets(kit::button([0, y, front(0, y) + 0.013], [0, 0, 1], 0.0095, 0xffffff), 0x4a2a1c, 0.3, y).named("trunk|cloth")); }
    // Slanted pockets.
    for s in [1, -1] {
        let path = [[24.0, 1.075], [31.0, 1.03], [38.0, 0.985]].map(|p| coat(p[1], p[0] * s, 0.006));
        parts.push(kit::formed(kit::strap(path, [24.0, 31.0, 38.0].map(|d| vec3(sin(radians(d * s)), 0, cos(radians(d)))), 0.018, 0.005, false, 0xffffff), 0x8a5530, 0x4a2a1a, 0.3, 5.0 + s).named("trunk|knit"));
    }
    parts
}

fn shirt() {
    let parts = [];
    let rows = [[1.19, 0.020], [1.26, 0.034], [1.33, 0.056], [1.39, 0.074], [1.425, 0.078]].map(|r| linspace(-1, 1, 7).map(|t| { let x = t * r[1]; vec3(x, r[0] - 0.020 * (1.0 - abs(t)) * smoothstep(1.38, 1.425, r[0]), front(x, r[0]) - 0.004 - 0.010 * smoothstep(1.36, 1.43, r[0])) }));
    parts.push(kit::formed(kit::skin(rows, false, false, 0xffffff), 0xe9dfc6, 0xa89a80, 0.35, 11.0).named("trunk|cloth"));
    let placket = [1.20, 1.28, 1.36, 1.408].map(|y| vec3(0.004, y, front(0.004, y) - 0.003 - 0.010 * smoothstep(1.36, 1.43, y)));
    parts.push(kit::facets(kit::strap(placket, [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]], 0.022, 0.003, false, 0xffffff), 0xe6dabc, 0.15, 12.0).named("trunk|cloth"));
    for y in [1.265, 1.335] { parts.push(kit::button([0.004, y, front(0.004, y) + 0.001], [0, 0, 1], 0.0048, 0xb9a884).named("trunk|cloth")); }
    // The throat, where the shirt stands open.
    let throat = [[1.372, 0.040, 0.016], [1.415, 0.058, 0.026], [1.450, 0.064, 0.040], [1.480, 0.060, 0.052]].map(|r| linspace(-1, 1, 5).map(|t| vec3(t * r[1], r[0] - 0.012 * (1.0 - abs(t)), front(0.0, 1.39) - r[2] - 0.040 * t * t)));
    parts.push(kit::formed(kit::skin(throat, false, false, 0xffffff), 0xd0a080, 0x8d5f50, 0.2, 15.0).named("trunk|skin"));
    // A soft collar, open at the throat.
    let neck = |d, y, r| { let a = radians(d); vec3(sin(a) * (0.067 + r), y, -0.012 + cos(a) * ((if cos(a) > 0.0 { 0.076 } else { 0.068 }) + r)) };
    let ds = linspace(-148, 148, 13).map(|d| d + 180.0);
    let band = kit::sheet([ds.map(|d| neck.call(d, 1.462 - 0.012 * cos(radians(d)), 0.007)), ds.map(|d| neck.call(d, 1.532 - 0.036 * smoothstep(80.0, 150.0, abs(d - 180.0)), 0.006))], 0.004, false, global::SHIRT, 0xb3a488);
    parts.push(kit::formed(band.out, 0xe9dfc6, 0xa89a80, 0.3, 13.0).named("neck|cloth")); parts.push(band.inside.named("neck|cloth"));
    let leaf = kit::sheet([
        [vec3(0.050, 1.402, 0.118), vec3(0.082, 1.440, 0.092), vec3(0.090, 1.480, 0.040), vec3(0.088, 1.508, -0.016)],
        [vec3(0.034, 1.468, 0.088), vec3(0.052, 1.498, 0.066), vec3(0.068, 1.520, 0.030), vec3(0.073, 1.532, -0.014)]], 0.004, false, global::SHIRT, 0xb3a488);
    parts + kit::both(kit::formed(join([leaf.out, leaf.inside]), 0xf0e7d0, 0xb3a488, 0.3, 14.0), "trunk|cloth")
}

fn sleeves() {
    let rows = [[-0.02, 0.004, 0.004], [0.00, 0.048, 0.056], [0.17, 0.071, 0.078], [0.38, 0.072, 0.077], [0.62, 0.066, 0.070], [0.84, 0.064, 0.068], [1.00, 0.061, 0.068], [1.16, 0.063, 0.066], [1.34, 0.060, 0.063], [1.50, 0.063, 0.065], [1.66, 0.058, 0.060], [1.74, 0.052, 0.054]];
    let m = kit::braid(rows.len(), 9, true, 0xffffff, |k, a| {
        let r = rows[k]; let j = (kit::hash3(vec3(sin(a), k * 0.41, cos(a)), 7.0) - 0.5) * 0.010; body::arm(r[0] + (if k > 3 && k < 10 { j * 4.0 } else { 0.0 }), a, r[1] + j, r[2] + j) });
    let parts = kit::both(kit::patchwork(m, wool(), 0x4a2616, 0.35, 31.0), "arm*|knit");
    let ring = |t, r| body::arm_ring(t, r, r + 0.001, 12);
    let cuff = kit::skin([ring.call(1.70, 0.046), ring.call(1.71, 0.054), ring.call(1.82, 0.055), ring.call(1.955, 0.050), ring.call(1.955, 0.042), ring.call(1.90, 0.0005)], true, true, 0xffffff);
    parts + kit::both(kit::formed(cuff, 0x85522f, 0x47281a, 0.4, 32.0), "arm*|band")
}
fn hands() {
    let m = body::hand(0.95, 1.02).rotate("y", -38.0).rotate("z", 24.0).move(body::wrist() + vec3(0.010, -0.016, 0.0));
    kit::both(kit::formed(m, global::SKIN, 0x9c6b58, 0.22, 41.0), "hand*|skin")
}

fn legs() {
    let rows = [[0.90, 0.084, 0.108, -0.004, -0.004], [0.77, 0.099, 0.106, -0.003, -0.004], [0.62, 0.088, 0.095, 0, 0], [0.47, 0.079, 0.089, 0, 0.002], [0.34, 0.077, 0.085, 0, -0.004],
        [0.235, 0.073, 0.082, 0, -0.008], [0.165, 0.068, 0.078, 0, -0.012], [0.130, 0.075, 0.085, 0, -0.010], [0.092, 0.068, 0.080, 0, -0.006], [0.064, 0.070, 0.085, 0, -0.002]];
    let parts = kit::both(kit::formed(body::trouser(rows, 8, 9.0), 0x7a6d61, 0x463d3c, 0.42, 51.0), "leg*|cloth");
    let ring = |y, w, f, b| kit::range(0, 14).map(|k| { let a = k * PI() / 7.0; let c = cos(a); vec3(kit::sgnpow(sin(a), 0.85) * w, y, kit::sgnpow(c, 0.85) * (if c > 0.0 { f } else { b })) });
    let low = ring.call(0.785, 0.060, 0.072, 0.084);
    parts.push(kit::formed(join([kit::skin([low, ring.call(0.825, 0.155, 0.106, 0.114), ring.call(0.90, 0.178, 0.126, 0.128), ring.call(0.99, 0.176, 0.126, 0.124)], true, false, 0xffffff), kit::lid(low, [0, 0, 0], true, 0xffffff)]), 0x7a6d61, 0x463d3c, 0.42, 52.0).named("seat|cloth"));
    let s = body::shoe(0.285, true); let put = |m| m.rotate("y", 7.0).move(0.102, 0, -0.012);
    parts += kit::both(kit::formed(put.call(s.upper), 0x4b4846, 0x22242c, 0.7, 53.0), "foot*|leather");
    parts += kit::both(kit::facets(put.call(s.sole), 0x22222a, 0.2, 54.0), "foot*|leather");
    parts + kit::both(put.call(join(s.laces)).paint(0x1d1c24), "foot*|leather")
}

// ---------- Head ----------

fn head() {
    // An old man's head: a longer, heavier nose, hollow cheeks and a full jaw.
    let moves = #{ C4: [0, 1624, 137], C5: [0, 1602, 151], C6: [0, 1590, 147], C7: [0, 1586, 129], N3: [10, 1602, 147], N4: [10, 1591, 144], N5: [19, 1610, 119], N6: [23, 1598, 117], N7: [20, 1589, 117], N8: [9, 1586, 127.5],
        C8: [0, 1570, 129], C9: [0, 1561, 124], C10: [0, 1553, 124], C11: [0, 1543, 116], C12: [0, 1530, 121], C13: [0, 1510, 113], C14: [0, 1506, 66], M1: [14, 1561.8, 119], M2: [31, 1563, 104], M3: [10, 1572, 128], M4: [11, 1553, 122], M5: [25, 1544, 109],
        J1: [21, 1529, 116], J2: [23, 1511, 108], J3: [45, 1525, 77], J4: [65, 1556, 26], J7: [66, 1594, 52], K6: [50, 1600, 90], K7: [45, 1560, 82], U1: [23, 1505, 60], U2: [46, 1518, 38], U3: [59, 1544, -2], C16: [0, 1392, 62], W1: [33, 1395, 52], W2: [56, 1405, 20] };
    let half = body::half_head(moves, |p| p);
    let parts = [kit::sculpted(join([half, half.mirror_x()]), 0xffffff, 0xad9296, 0.12, 80.0).named("head|face")];
    parts += kit::both(kit::formed(body::ear(1.14), global::SKIN, 0x9a6455, 0.2, 81.0), "head|skin");
    parts += hair(); parts += glasses();
    // The moustache: a thatch of planes over the lip, ends combed down.
    let tash = #{ a0: [0, 1590, 137], a1: [16, 1593, 129], a2: [33, 1583, 112], a3: [47, 1560, 92], b0: [0, 1580, 142], b1: [16, 1579, 136], b2: [32, 1569, 118], c0: [0, 1573, 137], c1: [15, 1570, 131], c2: [33, 1559, 110], d0: [0, 1567, 118], d1: [15, 1564, 112], d2: [33, 1554, 96] };
    let m = kit::planes(tash, ["a0 a1 b1 b0", "a1 a2 b2 b1", "a2 a3 b2", "b0 b1 c1 c0", "b1 b2 c2 c1", "b2 a3 c2", "c0 c1 d1 d0", "c1 c2 d2 d1", "c2 a3 d2"], |p| p);
    parts.push(kit::formed(join([m, m.mirror_x()]), 0xcfd0ce, 0x737782, 0.6, 83.0).named("head|hair"));
    parts
}

// Grey hair combed back from a high brow.
fn hair() {
    let at = #{ h1: [0, 1736, 114], h2: [18, 1745, 108], h3: [46, 1744, 92], h4: [70, 1724, 62], h5: [77, 1692, 46], h6: [79, 1656, 32], h7: [79, 1628, 24], h8: [80, 1630, 11], h9: [80, 1662, 0], h10: [81, 1640, -30], h11: [72, 1604, -36], h12: [54, 1574, -52], h13: [0, 1568, -70],
        u1: [0, 1779, 80], u2: [30, 1777, 72], u3: [62, 1762, 46], u4: [91, 1728, 22], t1: [0, 1790, 20], t2: [40, 1784, 16], t3: [76, 1760, -2], s1: [99, 1712, -14], b1: [0, 1779, -48], b2: [42, 1770, -48], b3: [76, 1740, -48], b4: [94, 1694, -44],
        c1: [0, 1736, -92], c2: [46, 1730, -86], c3: [74, 1690, -74], m1: [0, 1660, -103], m2: [48, 1656, -93], m3: [74, 1640, -64] };
    let lines = ["h1 h2 u2 u1", "h2 h3 u2", "h3 u3 u2", "h3 h4 u3", "h4 u4 u3", "h4 h5 u4", "h5 s1 u4", "h5 h6 s1", "h6 h9 s1", "h6 h7 h8 h9", "^u1 u2 t2 t1", "^u2 u3 t2", "^u3 t3 t2", "^u3 u4 t3", "u4 s1 t3", "^t1 t2 b2 b1", "^t2 t3 b3 b2", "t3 s1 b3", "s1 b4 b3",
        "s1 h9 h10 b4", "b1 b2 c2 c1", "b2 b3 c2", "b3 c3 c2", "b3 b4 c3", "b4 h10 m3", "b4 m3 c3", "c1 c2 m2 m1", "c2 c3 m2", "c3 m3 m2", "h10 h11 m3", "h11 h12 m3", "m3 h12 m2", "m2 h12 h13 m1"];
    let cap = kit::planes(at, lines, |p| p);
    let edge = ["h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8", "h9", "h10", "h11", "h12", "h13"];
    let lip = edge.map(|n| { let p = at[n]; [vec3(p[0], p[1], p[2]) * 0.001, vec3(p[0] * 0.86, p[1] - 6, p[2] * 0.88) * 0.001] });
    let rim = kit::skin([lip.map(|p| p[1]), lip.map(|p| p[0])], false, false, 0xffffff);
    let half = join([cap, rim]);
    [kit::formed(join([half, half.mirror_x()]), 0xc6c9cd, 0x515c70, 0.8, 82.0).named("head|hair")]
}

fn glasses() {
    let depth = |x| 0.1255 - 0.30 * fmax(0.0, abs(x) - 0.012) - 2.0 * fmax(0.0, abs(x) - 0.030) ** 2;
    let ring = kit::range(0, 16).map(|k| { let a = k * PI() / 8.0; let x = 0.0375 + 0.0265 * sin(a); vec3(x, 1.6405 + 0.0265 * cos(a), depth.call(x)) });
    let outs = kit::range(0, 16).map(|k| { let a = k * PI() / 8.0; vec3(sin(a), cos(a), 0) });
    let frame = kit::strap(ring, outs, 0.0055, 0.0036, true, 0x2a2830);
    let arm_ = kit::strap([vec3(0.0655, 1.648, 0.106), vec3(0.084, 1.650, 0.078), vec3(0.0875, 1.651, 0.010), vec3(0.086, 1.640, -0.022)], [[0.5, 0, 0.8], [1, 0, 0.3], [1, 0, 0], [1, 0, 0]], 0.0055, 0.0034, false, 0x2a2830);
    let bridge = kit::strap([vec3(-0.0125, 1.645, 0.1262), vec3(0, 1.6485, 0.1285), vec3(0.0125, 1.645, 0.1262)], [[0, 1, 0], [0, 1, 0], [0, 1, 0]], 0.0050, 0.0034, false, 0x2a2830);
    [bridge.named("head|metal")] + kit::both(join([frame, arm_]), "head|metal")
}

fn build() { kit::all([cardigan(), shirt(), sleeves(), hands(), legs(), head()]) }
