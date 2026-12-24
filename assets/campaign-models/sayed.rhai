// Sayed: a stocky bread carrier in a floury brick-red jersey and a cream apron, with a ring of twisted cloth on his head and a rack of bread on it.
// Fitted to docs/campaign/reference/sayed-*.png and townspeople-props.png on the shared skeleton. Named parts: "rig|paint".
import "kit" as kit;
import "body" as body;

const TITLE = "Sayed";
const EXPECT = #{ height: [1.78, 1.84] };
// Each colour in the light, then where it turns away.
const SKIN = 0xc0875c; const TAN = 0x7a4a31;
const RED = 0xb85c45; const WINE = 0x74332a;
const CREAM = 0xdcc598; const SAND = 0x92754d;
const DENIM = 0x8a9195; const SLATE = 0x474d57;
const BLACK = 0x42392f; const SOOT = 0x1a130c;

// Functions, not constants: `kit` calls back into these, and there `global` would mean its own.
// The jersey: y, half width, depth in front, depth behind.
fn table() { [[0.930, 0.198, 0.162, 0.145], [0.965, 0.202, 0.167, 0.149], [1.010, 0.197, 0.167, 0.142], [1.040, 0.206, 0.180, 0.147], [1.12, 0.211, 0.184, 0.151], [1.20, 0.212, 0.178, 0.157],
    [1.265, 0.216, 0.164, 0.163], [1.325, 0.226, 0.160, 0.168], [1.385, 0.232, 0.133, 0.166]] }
fn shirt(y, deg, out) { body::shell(table(), y, deg, out) }
// The angles of a ring of n points.
fn turn(n) { kit::range(0, n).map(|k| k * 360.0 / n) }
// Flour: planes near one of these places [x, y, z, reach] go pale, the nearest most. The first four lie on the front of the jersey.
fn flour() { [[-0.115, 1.375, 0.105, 0.110], [-0.080, 1.110, 0.155, 0.110], [0.095, 1.245, 0.145, 0.095], [0.060, 1.075, 0.160, 0.070], [0.150, 1.462, 0.010, 0.085], [-0.215, 1.462, -0.010, 0.080], [-0.100, 0.950, -0.130, 0.070],
    [-0.330, 1.170, 0.060, 0.080], [0.380, 1.150, 0.050, 0.070], [-0.130, 0.660, 0.150, 0.130], [0.165, 0.620, 0.120, 0.120], [-0.105, 0.500, 0.080, 0.090], [0.095, 0.470, 0.080, 0.080]] }
fn dust(c) { let k = 0.0; for f in flour() { k = fmax(k, 1.0 - length(c - vec3(f[0], f[1], f[2])) / f[3]); } k }
// Colour laid in with a loaded brush: a few even steps from shade to light, not a smooth run. `fold` adds the light of a ridge or takes that of a crease.
fn steps(x, n) { round(clamp(x, 0.0, 1.0) * n) / n }
fn laid(m, base, shade_, amount, seed) { creased(m, base, shade_, amount, seed, |c| 0.0) }
fn creased(m, base, shade_, amount, seed, fold) {
    let b = hx(base); let s = hx(shade_); let w = hx(0xefe4d6);
    m.paint_by(|c, n| { let l = steps(0.56 + 0.32 * n.y + 0.36 * n.z - 0.14 * abs(n.x) + (kit::hash3(c, seed) - 0.5) * amount + fold.call(c), 10.0);
        let k = 0.20 * steps(1.6 * dust(c) * (0.7 + 0.6 * kit::hash3(c, seed + 5.0)), 4.0);
        kit::range(0, 3).map(|i| lerp(lerp(s[i], b[i], l), w[i], k)) })
}
// Broad creases run from the armpits down to the belly.
fn pull(c) { sin(abs(atan2(c.x, c.z + 0.008)) * 3.0 + (1.33 - c.y) * 20.0) }
// Loose flecks round one of the floury places on the jersey: large and close in the middle, small and few at the edge, brushed a little aslant.
fn flecks(place, start) {
    join(kit::range(0, 9).map(|k| { let a = 2.4 * k + start; let far = 0.0095 * k; let size = 0.0080 - 0.0005 * k;
        let corners = [4.5, 2.2, 0.3].map(|b| { let u = sin(a + b) * size; let v = cos(a + b) * size; let x = place[0] + cos(a) * far + u + 0.5 * v; let y = place[1] + sin(a) * far + 1.3 * v;
            let d = body::shell_turn(table(), y, x); shirt(y, d, 0.004 + 0.006 * fmax(0.0, pull(shirt(y, d, 0.0)))) });
        mesh(corners, [[0, 1, 2]], if k < 5 { 0xcf9c8b } else { 0xc68878 }) }))
}

fn jersey() {
    let parts = []; let ds = turn(20);
    let rows = [[0.934, -0.012], [0.930, 0.0], [0.965, 0.0], [1.040, 0.0], [1.12, 0.0], [1.20, 0.0], [1.265, 0.0], [1.325, 0.0], [1.385, 0.0]].map(|r| ds.map(|d| {
        let free = smoothstep(1.03, 1.10, r[0]) * smoothstep(1.39, 1.33, r[0]); let j = kit::hash3(vec3(d * 0.013, r[0] * 3.0, 0.2), 5.0) - 0.5; let i = kit::hash3(vec3(d * 0.013, r[0] * 3.0, 0.2), 9.0) - 0.5;
        let p = shirt(r[0] + 0.040 * i * free, d + 7.0 * j * free, 0.0); shirt(p.y, d + 7.0 * j * free, r[1] + 0.006 * free * pull(p)) }));
    // Shoulders slope up to a wide round neck, lowest in front: y, half width, depth in front and behind, drop in front, rise behind.
    let slope = |r| ds.map(|d| { let a = radians(d); let c = cos(a); let f = fmax(0.0, c);
        vec3(kit::sgnpow(sin(a), 0.74) * r[1], r[0] - r[4] * f ** 1.2 + r[5] * fmax(0.0, -c), -0.012 + kit::sgnpow(c, 0.82) * (if c > 0.0 { r[2] } else { r[3] })) });
    for r in [[1.436, 0.230, 0.116, 0.148, 0.028, 0.0], [1.472, 0.186, 0.105, 0.136, 0.050, 0.0], [1.494, 0.136, 0.098, 0.116, 0.064, 0.004], [1.506, 0.106, 0.092, 0.092, 0.072, 0.008]] { rows.push(slope.call(r)); }
    parts.push(creased(kit::skin(rows, true, false, 0xffffff), global::RED, global::WINE, 0.24, 1.0, |c| 0.17 * pull(c)).named("trunk|cloth"));
    let collar = [[1.494, 0.120, 0.106, 0.104, 0.072, 0.006], [1.512, 0.113, 0.100, 0.099, 0.072, 0.008], [1.504, 0.101, 0.087, 0.087, 0.072, 0.008]].map(|r| slope.call(r));
    parts.push(laid(kit::skin(collar, true, false, 0xffffff), 0xa9503c, global::WINE, 0.35, 2.0).named("trunk|cloth"));
    for i in 0..4 { parts.push(flecks(flour()[i], i).named("trunk|cloth")); }
    parts
}

// A thick neck that runs out into the shoulders inside the wide opening.
fn throat() {
    let rows = [[1.390, 0.185, 0.112, 0.118, 0.0], [1.458, 0.160, 0.090, 0.116, 0.026], [1.492, 0.124, 0.078, 0.106, 0.026], [1.516, 0.095, 0.068, 0.088, 0.008], [1.546, 0.068, 0.062, 0.070, 0.0], [1.575, 0.058, 0.030, 0.056, 0.0]];
    let m = kit::skin(rows.map(|r| turn(14).map(|d| { let a = radians(d); let c = cos(a); vec3(sin(a) * r[1], r[0] - r[4] * fmax(0.0, c), -0.014 + c * (if c > 0.0 { r[2] } else { r[3] })) })), true, false, 0xffffff);
    // Tendons catch the light from the ears to the breastbone, with a hollow between them and one above each collarbone.
    creased(m, global::SKIN, global::TAN, 0.16, 5.0, |c| { let a = degrees(abs(atan2(c.x, c.z + 0.014))); if a > 100.0 || c.y < 1.468 { 0.05 } else if a < 28.0 { -0.34 } else if a < 62.0 { 0.12 } else { -0.22 } }).named("neck|skin")
}

// ---------- Apron ----------

fn apron_table() { [[0.500, 0.247, 0.204, 0.190], [0.62, 0.239, 0.198, 0.182], [0.74, 0.229, 0.192, 0.174], [0.86, 0.217, 0.186, 0.164], [0.95, 0.208, 0.180, 0.156], [1.012, 0.200, 0.170, 0.146]] }
// Folds start at the hips and slant toward the middle on their way down.
fn crease(d, y) { sin(radians(abs(d + 8.0) * 8.0) + (1.0 - y) * 7.0) }
fn apron() {
    let parts = []; let n = 15;
    let rows = [0.500, 0.595, 0.690, 0.785, 0.870, 0.945, 1.012].map(|y| linspace(-98, 98, n).map(|d| {
        let p = body::shell(apron_table(), y, d, 0.016 * smoothstep(1.0, 0.86, y) * crease(d, y)); vec3(p.x, p.y - 0.022 * cos(radians(d)) * smoothstep(0.80, 0.50, y), p.z) }));
    let s = kit::sheet(rows, 0.006, false, 0xffffff, 0xffffff);
    parts.push(creased(s.out, global::CREAM, global::SAND, 0.16, 11.0, |c| 0.06 + 0.32 * crease(degrees(atan2(c.x, c.z + 0.008)), c.y)).named("skirt|cloth"));
    parts.push(kit::facets(s.inside, 0x8f7c60, 0.0, 12.0).named("skirt|cloth"));
    // The band goes once round and is knotted behind.
    let ring = |y, out| turn(20).map(|d| { let p = body::shell([[0.96, 0.205, 0.174, 0.151], [1.03, 0.202, 0.173, 0.147]], y, d, out); vec3(p.x, y, p.z) });
    parts.push(laid(kit::skin([ring.call(0.982, -0.004), ring.call(0.982, 0.006), ring.call(1.018, 0.006), ring.call(1.020, -0.006)], true, false, 0xffffff), 0xdccdb0, global::SAND, 0.4, 13.0).named("trunk|cloth"));
    for t in [[0.030, 0.90, 0.030], [-0.026, 0.875, 0.028]] {
        let path = [[0.0, 1.000, -0.161], [t[0] * 0.6, 0.955, -0.164], [t[0], t[1], -0.147]].map(|p| vec3(p[0], p[1], p[2]));
        parts.push(laid(kit::strap(path, [[0, 0, -1], [0, 0, -1], [0, 0, -1]], t[2], 0.004, false, 0xffffff), 0xdccdb0, global::SAND, 0.3, 14.0 + t[0]).named("skirt|cloth"));
    }
    let knot = [[-0.026, 0.012], [-0.012, 0.020], [0.012, 0.020], [0.026, 0.012]].map(|r| kit::range(0, 6).map(|k| { let a = k * PI() / 3.0; vec3(r[0], 1.000 + r[1] * cos(a), -0.161 + r[1] * 0.8 * sin(a)) }));
    parts.push(laid(join([kit::skin(knot, true, false, 0xffffff), kit::lid(knot[0], [0, 0, 0], true, 0xffffff), kit::lid(knot[3], [0, 0, 0], false, 0xffffff)]), 0xdccdb0, global::SAND, 0.3, 15.0).named("trunk|cloth"));
    parts
}

// ---------- Arms ----------

fn sleeves() {
    let rows = [[-0.04, 0.022, 0.030], [0.08, 0.056, 0.062], [0.24, 0.083, 0.088], [0.37, 0.089, 0.093], [0.54, 0.080, 0.085], [0.70, 0.077, 0.081], [0.84, 0.071, 0.076], [0.95, 0.077, 0.081], [1.07, 0.068, 0.072]];
    let m = kit::braid(rows.len(), 9, true, 0xffffff, |k, a| {
        let r = rows[k]; let j = if k < 3 { 0.0 } else { (kit::hash3(vec3(sin(a), k * 0.41, cos(a)), 7.0) - 0.5) * 0.012 }; body::arm(r[0] + j * 4.0, a, r[1] + j, r[2] + j) });
    // Two fat rolls below the elbow, shut round the forearm.
    let ring = |t, r| body::arm_ring(t, r, r + 0.003, 10);
    let cuff = kit::skin([ring.call(0.99, 0.064), ring.call(1.03, 0.079), ring.call(1.11, 0.079), ring.call(1.135, 0.068), ring.call(1.16, 0.077), ring.call(1.26, 0.072), ring.call(1.25, 0.044)], true, true, 0xffffff);
    kit::both(laid(m, global::RED, global::WINE, 0.35, 21.0), "arm*|cloth") + kit::both(laid(cuff, global::RED, global::WINE, 0.3, 22.0), "arm*|cloth")
}
// Forearm and hand are one rig, so the wrist bends without a seam. Toward the wrist the arm flattens the way the hand lies.
fn forearms() {
    let rows = [[1.20, 0.058, 0.065, 0.0], [1.38, 0.058, 0.064, 0.0], [1.54, 0.050, 0.055, 0.2], [1.70, 0.040, 0.045, 0.5], [1.88, 0.026, 0.035, 1.0], [2.05, 0.021, 0.031, 1.0]];
    let m = kit::skin(rows.map(|r| kit::range(0, 9).map(|k| { let a = k * PI() / 4.5; let b = a + radians(38.0) * r[3];
        let far = 1.0 / sqrt((cos(b) / r[2]) ** 2 + (sin(b) / r[1]) ** 2); body::arm(r[0], a, 0.0, 0.0) + (body::arm(r[0], a, 1.0, 1.0) - body::arm(r[0], a, 0.0, 0.0)) * far })), true, true, 0xffffff);
    // The left hand lies flat against the edge of the rack, the right hangs half closed.
    let whole = |curl| laid(join([m, body::hand(curl, 1.08).rotate("y", -38.0).rotate("z", 24.0).move(body::wrist() + vec3(0.010, -0.016, 0.0))]), global::SKIN, global::TAN, 0.24, 41.0);
    [whole.call(0.3).named("handL|skin"), whole.call(0.95).mirror_x().named("handR|skin")]
}

// ---------- Legs ----------

// Shifts the corners of a trouser leg about, so that its planes are not all alike.
fn crumpled(m) { m.map_vertices(|p| { let k = 0.040 * smoothstep(0.20, 0.30, p.y) * smoothstep(0.78, 0.70, p.y); vec3(p.x, p.y + k * (kit::hash3(p, 6.0) - 0.5) * 2.0, p.z + 0.4 * k * (kit::hash3(p, 7.0) - 0.5)) }) }
fn legs() {
    let rows = [[0.90, 0.088, 0.108, -0.004, -0.004], [0.77, 0.100, 0.108, -0.003, -0.004], [0.64, 0.091, 0.098, 0, 0], [0.52, 0.082, 0.092, 0, 0.002], [0.44, 0.080, 0.091, 0, 0.002], [0.33, 0.077, 0.085, 0, -0.005], [0.235, 0.073, 0.080, 0, -0.008], [0.170, 0.070, 0.077, 0, -0.008]];
    let parts = kit::both(laid(crumpled(body::trouser(rows, 8, 9.0)), global::DENIM, global::SLATE, 0.34, 51.0), "leg*|cloth");
    // The turned-up hem shows the pale wrong side of the denim.
    let ring = |y, r| kit::range(0, 10).map(|k| { let a = k * PI() / 5.0; vec3(0.101 + sin(a) * r, y, -0.008 + cos(a) * (r + 0.007)) });
    let hem = kit::skin([ring.call(0.140, 0.046), ring.call(0.124, 0.074), ring.call(0.190, 0.080), ring.call(0.196, 0.064)], true, false, 0xffffff); parts += kit::both(laid(hem, 0xadb5b6, 0x666f78, 0.5, 52.0), "leg*|cloth");
    let round = |y, w, f, b| turn(12).map(|d| { let a = radians(d); let c = cos(a); vec3(kit::sgnpow(sin(a), 0.85) * w, y, kit::sgnpow(c, 0.85) * (if c > 0.0 { f } else { b })) });
    let low = round.call(0.785, 0.060, 0.072, 0.084);
    parts.push(laid(join([kit::skin([low, round.call(0.825, 0.155, 0.106, 0.116), round.call(0.90, 0.182, 0.126, 0.130), round.call(0.99, 0.176, 0.126, 0.124)], true, false, 0xffffff), kit::lid(low, [0, 0, 0], true, 0xffffff)]), global::DENIM, global::SLATE, 0.5, 53.0).named("seat|cloth"));
    let pocket = kit::patch([[0.044, 0.918], [0.052, 0.838], [0.090, 0.816], [0.128, 0.842], [0.130, 0.918]], 0.010, 0xffffff, |x, y| -0.129 + 1.1 * (x - 0.03) ** 2);
    parts += kit::both(laid(pocket, 0x9aa1a4, global::SLATE, 0.2, 54.0), "seat|cloth");
    parts + feet()
}

// Bare feet in sandals: a foot in slices from heel to toe, five toes, two wide straps and a flat sole.
fn foot_top(z, q, out) {
    let zs = [-0.068, -0.056, -0.030, 0.005, 0.040, 0.075, 0.105, 0.138];
    let w = interp(z, zs, [0.018, 0.030, 0.036, 0.037, 0.039, 0.043, 0.046, 0.045]); let h = interp(z, zs, [0.020, 0.052, 0.074, 0.076, 0.062, 0.044, 0.033, 0.026]);
    // The instep is highest toward the big toe.
    let a = radians(q); vec3(kit::sgnpow(sin(a), 0.8) * (w + out) - 0.008 * cos(a) * smoothstep(0.0, 0.1, z), 0.022 + cos(a) ** 0.7 * (h + out), z)
}
fn feet() {
    let parts = []; let put = |m| m.rotate("y", 7.0).move(0.102, 0, -0.012);
    let qs = linspace(90, -90, 7); let slices = [-0.068, -0.054, -0.025, 0.015, 0.060, 0.100, 0.138].map(|z| qs.map(|q| foot_top(z, q, 0.0)));
    let shin = [[0.070, 0.037, 0.047], [0.150, 0.035, 0.043]].map(|r| turn(7).map(|d| vec3(sin(radians(d)) * r[1], r[0], -0.012 + cos(radians(d)) * r[2])));
    let skin = [kit::skin(slices, false, false, 0xffffff), kit::lid(slices[0], [0, 0, -0.004], true, 0xffffff), kit::lid(slices[6], [0, 0, 0.004], false, 0xffffff), kit::skin(shin, true, false, 0xffffff)];
    for t in [[-0.029, 0.186, 0.0140], [-0.006, 0.184, 0.0098], [0.012, 0.177, 0.0094], [0.028, 0.167, 0.0090], [0.041, 0.154, 0.0082]] { skin.push(body::bar([vec3(t[0] * 0.92, 0.038, 0.122), vec3(t[0], 0.022 + t[2] * 0.9, t[1])], [t[2] * 1.05, t[2]], 5, [0, 1, 0], 0xffffff)); }
    parts += kit::both(laid(put.call(join(skin)), 0xb07a56, 0x6a4030, 0.3, 61.0), "foot*|skin");
    // Each strap leans back toward the outside of the foot.
    let strap = |z, wide| kit::skin([[0.0, -0.002], [0.0, 0.0055], [wide, 0.0055], [wide, -0.002]].map(|e| qs.map(|q| foot_top(z - 0.012 * q / 90.0 + e[0] - 0.014 * (1.0 - cos(radians(q))), q, e[1]))), false, false, 0xffffff);
    parts += kit::both(laid(put.call(join([strap.call(0.034, 0.036), strap.call(0.092, 0.032)])), 0x8c6348, 0x4a3128, 0.4, 62.0), "foot*|leather");
    let line = [[0.000, -0.086], [0.031, -0.074], [0.043, -0.030], [0.050, 0.075], [0.056, 0.135], [0.041, 0.182], [0.016, 0.201], [-0.014, 0.208], [-0.040, 0.198], [-0.050, 0.150], [-0.041, 0.030], [-0.041, -0.045], [-0.029, -0.075]];
    let at = |y| line.map(|p| vec3(p[0], y, p[1])); let low = at.call(0.0); let high = at.call(0.024);
    parts + kit::both(laid(put.call(join([kit::skin([low, high], true, true, 0xffffff), kit::lid(low, [0, 0, 0], false, 0xffffff), kit::lid(high, [0, 0, 0], true, 0xffffff)])), 0x7a5a45, 0x3a2720, 0.3, 63.0), "foot*|leather")
}

// ---------- Head ----------

fn head() {
    // A broad nose with a hump, wide cheekbones and a square jaw.
    let moves = #{ C2: [0, 1664, 129.5], C3: [0, 1647, 126], C4: [0, 1624, 140], C5: [0, 1604, 149], N2: [7.5, 1624, 136.5], N3: [10, 1604, 146], N4: [10, 1593, 142], N5: [19.5, 1611, 119], N6: [23.5, 1599, 116.5], N7: [20.5, 1590.5, 116.5], N9: [16, 1625, 113.5],
        D1: [12, 1668, 128.5], D2: [47, 1673, 110], K2: [47, 1620, 103], K3: [66, 1627, 79], K6: [51, 1598, 92], J3: [46, 1536, 78], J4: [65, 1560, 26], J7: [69, 1592, 53],
        C14: [0, 1513, 58], U1: [21, 1513, 52] };
    // Nobody sees the neck inside `throat` or the crown under the hair: the corners of each meet in one point, which leaves out the planes between them.
    for c in "C15 C16 V1 V2 V3 V4 V5 V6 W1 W2 W3 W4 W5 W6".split(" ") { moves[c] = [0, 1495, 0]; }
    for c in "R1 R2 R3 Z1 Z2 Z3 X0 X1 X2 X3".split(" ") { moves[c] = [0, 1735, -10]; }
    let half = body::half_head(moves, |p| p); let parts = [kit::sculpted(join([half, half.mirror_x()]), 0xffffff, 0xc4a08c, 0.14, 80.0).named("head|face")];
    parts += kit::both(laid(body::ear(1.06), global::SKIN, 0x7d4b36, 0.2, 81.0), "head|skin");
    parts + hair() + beard() + ring()
}
// Short hair: down to a sideburn before the ear, round it, and cut straight across the nape.
fn hair() {
    let at = #{ f0: [0, 1742, 100], f1: [28, 1741, 96], f2: [50, 1734, 82], f3: [67, 1716, 66], f4: [73, 1694, 60], f5: [76, 1670, 51], f6: [79, 1640, 48], f7: [80, 1626, 26], f8: [80, 1656, 18], f9: [79, 1666, -4], f10: [80, 1650, -28], f11: [76, 1612, -34], f12: [66, 1580, -46], f13: [40, 1569, -66], f14: [0, 1568, -76],
        u0: [0, 1780, 74], u1: [36, 1774, 64], u2: [64, 1754, 36], u3: [80, 1704, 14], k0: [0, 1790, 12], k1: [42, 1782, 6], k2: [71, 1748, -14], b0: [0, 1776, -50], b1: [42, 1766, -50], b2: [69, 1738, -48], b3: [81, 1696, -40],
        c0: [0, 1730, -92], c1: [44, 1722, -86], c2: [70, 1690, -72], m0: [0, 1650, -101], m1: [46, 1644, -92], m2: [71, 1632, -66] };
    let lines = ["f0 f1 u1 u0", "f1 f2 u1", "f2 u2 u1", "f2 f3 u2", "f3 f4 u3 u2", "f4 f5 u3", "f5 f8 u3", "f5 f6 f7 f8", "f8 f9 u3", "^u0 u1 k1 k0", "^u1 u2 k1", "u2 k2 k1", "u2 u3 k2", "u3 b3 k2", "u3 f9 b3", "f9 f10 b3", "^k0 k1 b1 b0", "^k1 k2 b1", "k2 b2 b1", "k2 b3 b2",
        "b0 b1 c1 c0", "b1 b2 c1", "b2 c2 c1", "b2 b3 c2", "b3 f10 m2 c2", "c0 c1 m1 m0", "c1 c2 m1", "c2 m2 m1", "f10 f11 m2", "f11 f12 m2", "m2 f12 f13 m1", "m1 f13 f14 m0"];
    let cap = kit::planes(at, lines, |p| p); let lip = kit::range(0, 15).map(|k| { let p = at[`f${k}`]; [vec3(p[0], p[1], p[2]) * 0.001, vec3(p[0] * 0.86, p[1] + 1, p[2] * 0.88) * 0.001] });
    let half = join([cap, kit::skin([lip.map(|p| p[1]), lip.map(|p| p[0])], false, false, 0xffffff)]);
    [laid(join([half, half.mirror_x()]), global::BLACK, global::SOOT, 0.7, 82.0).named("head|hair")]
}
// The beard in columns from the chin to the ear: edge on the cheek, bulge, lower curve, bottom and the turn to the throat.
// It leaves the lips and a notch of skin on either side of the chin free.
fn beard() {
    let columns = [
        [[0, 1553, 125], [0, 1541, 134], [0, 1516, 136], [0, 1489, 118], [0, 1500, 70]], [[12, 1549, 124], [13, 1538, 132], [13, 1512, 132], [10, 1486, 114], [6, 1500, 70]],
        [[21, 1540, 118], [23, 1530, 127], [24, 1512, 125], [19, 1492, 112], [12, 1502, 68]], [[34, 1553, 110], [36, 1543, 117], [35, 1518, 115], [30, 1494, 102], [20, 1505, 66]],
        [[43, 1572, 100], [48, 1560, 106], [47, 1528, 104], [40, 1500, 90], [28, 1510, 62]], [[54, 1581, 88], [61, 1568, 92], [60, 1536, 88], [50, 1508, 78], [38, 1518, 54]],
        [[66, 1594, 72], [73, 1580, 74], [72, 1548, 68], [60, 1520, 62], [46, 1528, 44]], [[75, 1612, 56], [80, 1598, 54], [78, 1562, 48], [67, 1534, 44], [52, 1540, 32]],
        [[79, 1642, 48], [83, 1618, 36], [81, 1576, 30], [71, 1550, 28], [56, 1552, 20]], [[73, 1642, 26], [74, 1616, 20], [71, 1582, 18], [64, 1562, 16], [54, 1560, 12]]];
    let rows = kit::range(0, 5).map(|k| columns.map(|c| vec3(c[4 - k]) * 0.001));
    rows.push(columns.map(|c| vec3(c[0][0] * 0.88, c[0][1] - 2, c[0][2] * 0.90) * 0.001));
    let jaw = kit::skin(rows, false, false, 0xffffff);
    // The moustache hangs over the corners of the mouth into the beard.
    let tash = #{ a0: [0, 1590, 131], a1: [15, 1593, 124], a2: [31, 1587, 111], a3: [45, 1574, 98], b0: [0, 1583, 137], b1: [16, 1584, 131.5], b2: [33, 1573, 117], b3: [45, 1558, 107], c0: [0, 1577, 134.5], c1: [15, 1576, 130.5], c2: [31, 1563, 114], c3: [38, 1550, 112], d0: [0, 1576, 122], d1: [14, 1575, 116], d2: [28, 1562, 98], d3: [34, 1549, 98] };
    let lip = kit::planes(tash, ["a0 a1 b1 b0", "a1 a2 b2 b1", "a2 a3 b3 b2", "b0 b1 c1 c0", "b1 b2 c2 c1", "b2 b3 c3 c2", "c0 c1 d1 d0", "c1 c2 d2 d1", "c2 c3 d3 d2"], |p| p);
    let half = join([jaw, lip]); [laid(join([half, half.mirror_x()]), 0x4c4136, global::SOOT, 0.8, 83.0).named("head|hair")]
}
// The ring of twisted cloth the rack rests on. Strands climb round it as they go round the head; the crease between
// two of them is narrow, with a dark flank above it. Its top is y = 1.800; in front it is thicker and sits low on the brow.
fn ring() {
    let n = 33; let m = 8; let points = []; let bands = [[], [], []];
    for i in 0..n { for j in 0..m {
        let q = (j + 2 * i) % 3; let a = (i + 0.5 * j + [0.0, 0.60, -0.15][q]) * 2.0 * PI() / n; let b = radians(-100.0 + 30.0 * j);
        let tall = 0.0400 + 0.0030 * cos(a); let r = [0.62, 1.0, 0.94][q]; let far = 1.0 + cos(b) * 0.032 * r / 0.098;
        points.push(vec3(sin(a) * 0.092 * far, 1.800 - tall + sin(b) * tall * r, 0.004 + cos(a) * 0.104 * far));
        if j < m - 1 { let k = (i + 1) % n; bands[q].push([i * m + j, k * m + j + 1, i * m + j + 1]); bands[(q + 2) % 3].push([i * m + j, k * m + j, k * m + j + 1]); }
    } }
    let tone = [0xc2b49f, 0xf4e8d6, 0xe6dac6]; [join(kit::range(0, 3).map(|k| laid(mesh(points, bands[k], 0xffffff), tone[k], 0xa39581, 0.0, 84.0))).named("head|cloth")]
}

// ---------- The bread ----------

// A rack of palm ribs with two layers of loaves; its underside is y = 0, where it rests on the ring.
fn rack() {
    let box = |x0, x1, y0, y1, z0, z1| { let r = |y| [[x0, z1], [x1, z1], [x1, z0], [x0, z0]].map(|p| vec3(p[0], y, p[1])); let flat = |q| kit::skin([[q[0], q[1]], [q[3], q[2]]], false, false, 0xffffff); let low = r.call(y0); let high = r.call(y1);
        join([kit::skin([low, high], true, false, 0xffffff), flat.call([low[3], low[2], low[1], low[0]]), flat.call(high)]) };
    let wood = []; for x in [-0.225, -0.068, 0.068, 0.225] { wood.push(box.call(x - 0.013, x + 0.013, 0.0, 0.020, -0.45, 0.45)); }
    // Two slats end early, where the hand lies against them.
    for k in 0..11 { let z = -0.430 + k * 0.086; let j = kit::hash3(vec3(k * 0.3, 0, 0), 2.0) * 0.016; wood.push(box.call(-0.31 + j, if k == 5 || k == 6 { 0.278 } else { 0.294 + j }, 0.020, 0.044, z - 0.030, z + 0.030)); }
    let parts = [laid(join(wood), 0xe3c795, 0x8a6a48, 0.0, 91.0).named("heldL|cloth")];
    // A dark cloth under the lowest loaves shuts them off from below.
    parts.push(kit::skin([[vec3(-0.27, 0.046, -0.41), vec3(0.27, 0.046, -0.41)], [vec3(-0.27, 0.046, 0.41), vec3(0.27, 0.046, 0.41)]], false, false, 0x6f5436).named("heldL|cloth"));
    // Each loaf: x, z, height it lies at, lean to the side and forward.
    let loaves = [[-0.195, -0.335, 0.044, 4, -5], [0.010, -0.345, 0.047, -3, -6], [0.180, -0.325, 0.044, -5, -4], [-0.190, -0.115, 0.046, 6, 3], [0.165, -0.105, 0.047, -6, 2], [-0.200, 0.110, 0.044, 5, -3],
        [0.165, 0.120, 0.044, -5, 0], [-0.190, 0.330, 0.046, 4, 6], [0.020, 0.340, 0.044, 0, 6], [0.180, 0.325, 0.046, -4, 5],
        [-0.090, -0.235, 0.100, 9, -7], [0.120, -0.215, 0.106, -10, -3], [-0.110, 0.000, 0.108, 8, 3], [0.105, 0.015, 0.100, -7, -3], [-0.080, 0.225, 0.106, 9, 7], [0.125, 0.220, 0.100, -8, 9]];
    let pale = hx(0xf0d8aa); let crust = hx(0xc89464); let seed = 0.0;
    for l in loaves { seed += 1.0; let upper = l[2] > 0.09; let n = if upper { 9 } else { 8 };
        let r = 0.108 + 0.010 * kit::hash3(vec3(l[0], 0, l[1]), 3.0); let h = 0.060; let hoop = |k, y| kit::range(0, n).map(|i| { let a = i * 2.0 * PI() / n; let w = r * k * (1.0 + 0.07 * (kit::hash3(vec3(i * 0.37, seed, 0), 4.0) - 0.5)); vec3(sin(a) * w, y, cos(a) * w) });
        let rows = [hoop.call(0.80, 0.0), hoop.call(1.0, h * 0.42), hoop.call(0.72, h * 0.90)];
        let m = join([kit::skin(rows, true, false, 0xffffff), kit::lid(rows[2], [0, h * 0.10, 0], false, 0xffffff)] + if upper { [kit::lid(rows[0], [0, 0, 0], true, 0xffffff)] } else { [] });
        m = m.paint_by(|c, n| { let t = steps(0.35 + 0.75 * n.y + (kit::hash3(c, seed) - 0.5) * 0.3, 8.0); kit::range(0, 3).map(|i| lerp(crust[i], pale[i], t)) });
        // Scorched spots on the loaves that lie open; the top of a loaf is a very flat cone.
        if upper { for k in 0..2 { let a = seed * 1.7 + k * 2.6; let far = 0.028 + 0.014 * k; let size = 0.017 - 0.005 * k;
            let spot = kit::range(0, 5).map(|i| { let b = i * PI() * 0.4 + seed; let x = sin(a) * far + sin(b) * size; let z = cos(a) * far + cos(b) * size * 0.75; vec3(x, h * (1.0 - 0.1 * sqrt(x * x + z * z) / (0.72 * r)) + 0.0015, z) });
            m = join([m, mesh(spot, [[0, 1, 2], [0, 2, 3], [0, 3, 4]], 0xa9683f)]); } }
        parts.push(m.rotate("z", l[3]).rotate("x", l[4]).move(l[0], l[2], l[1]).named("heldL|cloth"));
    }
    parts
}
fn build() { kit::all([jersey(), throat(), apron(), sleeves(), forearms(), legs(), head(), rack()]) }
