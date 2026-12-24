// Umm Karim: the stout neighbour, home from the market in a wide aubergine robe with ochre embroidery and a big flowered scarf.
// Fitted to docs/campaign/reference/umm-karim-*.png and townspeople-props.png on the shared skeleton. Named parts: "rig|paint".
import "kit" as kit;
import "body" as body;

const TITLE = "Umm Karim";
const EXPECT = #{ height: [2.15, 2.25] }; // the bags are modelled round their grip, so they hang below the ground here
const SKIN = 0xd89c68; const GOLD = 0xc6832f; const TWINE = 0xc9ab80;

// Functions, not constants: `kit` calls back into these, and there `global` would mean its own.
fn plum() { [0x713f4f, 0x623346, 0x7a495a, 0x6e4246, 0x5d3c54] } fn dusk() { 0x391d36 }
fn rose() { [0xd27c70, 0xc4665e, 0xe09c88, 0xca7468, 0x9c3e48] } fn wine() { 0x802c3c }
// Half width, depth in front and depth behind of the robe: full at the bust, the hips and the hem.
fn table() { [[0.115, 0.298, 0.256, 0.250], [0.30, 0.286, 0.244, 0.238], [0.50, 0.272, 0.232, 0.226], [0.70, 0.260, 0.222, 0.216], [0.88, 0.247, 0.214, 0.210], [1.02, 0.231, 0.207, 0.190], [1.11, 0.219, 0.206, 0.174],
    [1.19, 0.214, 0.211, 0.168], [1.26, 0.215, 0.208, 0.168], [1.32, 0.217, 0.168, 0.170], [1.38, 0.221, 0.130, 0.164], [1.43, 0.222, 0.098, 0.146], [1.468, 0.160, 0.074, 0.120], [1.50, 0.096, 0.056, 0.092]] }
fn front(x, y) { body::shell_front(table(), x, y) } fn behind(x, y) { -0.016 - body::shell_front(table().map(|r| [r[0], r[1], r[3]]), x, y) }
fn mm(line) { line.map(|p| vec3(p[0], p[1], p[2]) * 0.001) }

// Cloth over rows of points in which every four-sided patch has one colour: `tone(k, i)` picks it, 0..1.
// Patches that look down or lie in a fold lean toward `deep`.
fn patches(rows, closed, flip, palette, deep, tone) {
    let n = rows[0].len(); let list = palette.map(|c| hx(c)); let s = hx(deep); let parts = [];
    for i in 0..rows.len() - 1 { for k in 0..if closed { n } else { n - 1 } {
        let b = list[min(floor(tone.call(k, i) * list.len()).to_int(), list.len() - 1)]; let q = (k + 1) % n;
        parts.push(kit::skin([[rows[i][k], rows[i][q]], [rows[i + 1][k], rows[i + 1][q]]], false, flip, 0xffffff).paint_by(|c, m| {
            let l = clamp(0.80 + 0.48 * m.y + 0.10 * abs(m.z), 0.0, 1.0); kit::range(0, 3).map(|j| lerp(s[j], b[j], l)) }));
    } }
    join(parts)
}
fn between(line, at) { let k = min(floor(at).to_int(), line.len() - 2); lerp(line[k], line[k + 1], at - k) }
fn pick(a, b, seed) { kit::hash3(vec3(a * 0.71, b * 1.37, 0.5), seed) }

// ---------- Robe ----------
// Corner `k` of 24 round the robe. Below the hips every other corner falls into a fold; above them the planes lie loose.
fn robe(y, k, out) {
    let folds = [0.5, -0.6, 0.7, -0.3, 0.9, -0.9, 0.4, -0.7, 0.8, -0.5, 0.3, -0.8, 0.7, -0.2, 0.6, -0.9, 0.5, -0.4, 0.9, -0.7, 0.2, -0.6, 0.8, -0.9];
    let d = k * 15.0; let loose = smoothstep(1.02, 1.09, y) * smoothstep(1.43, 1.38, y) * smoothstep(0.86, 0.70, cos(radians(d)));
    let j = kit::hash3(vec3(k * 0.7, y, 0.3), 5.0) - 0.5; let i = kit::hash3(vec3(k * 0.7, y, 0.3), 9.0) - 0.5;
    body::shell(table(), y + 0.050 * i * loose, d + 9.0 * j * loose, out + 0.018 * folds[k % 24] * smoothstep(0.98, 0.115, y) + 0.012 * j * loose)
}
fn gown() {
    let turn = kit::range(0, 24); let rows = |ys, out| ys.map(|y| turn.map(|k| robe(y, k, out)));
    // Long strokes of one colour run down the folds and change once on the way; over the hips each goes on to a height of its own.
    let skirt = patches(rows.call([0.115, 0.20, 0.30, 0.41, 0.52, 0.63, 0.75, 0.88, 1.02], 0.0), true, false, plum(), dusk(), |k, i| pick(k, if i < 2 + (k * 3) % 5 { 0 } else { 1 }, 1.0));
    let chest = patches(rows.call([1.02, 1.11, 1.19, 1.26, 1.32, 1.38, 1.43, 1.468], 0.0), true, false, plum(), dusk(), |k, i| if i < 1 + (k * 3) % 5 { pick(k, 1, 1.0) } else { pick(k, (i + k % 2) / 2, 4.0) });
    // A deep facing inside the hem. Its corners lie behind the outside's own in the direction in which the legs push
    // (`way` in people-shaders.ts) and it creases with them, so the two never cross; its depth keeps the heels off the cloth.
    let hem = rows.call([0.115, 0.20, 0.30], 0.0); let facing = kit::plait([hem[0]] + hem.map(|r| r.map(|p| p - normalize(vec3(p.x * 0.3, 0, p.z + 0.008)) * 0.021)), true, true, 0xffffff, true);
    [skirt.named("skirt|cloth"), facing.paint(0x42263f).named("skirt|cloth"), chest.named("trunk|cloth")]
}

// ---------- Embroidery ----------
// A cord with a ridge, open toward the cloth it lies on.
fn cord(path, outs, width, high, closed) {
    let n = path.len(); let rows = [[], [], []];
    for k in 0..n {
        let a = path[if closed { (k + n - 1) % n } else { max(k - 1, 0) }]; let b = path[if closed { (k + 1) % n } else { min(k + 1, n - 1) }];
        let o = normalize(vec3(outs[k])); let s = normalize(cross(o, normalize(b - a))) * (width * 0.5);
        rows[0].push(path[k] + s - o * 0.001); rows[1].push(path[k] + o * high); rows[2].push(path[k] - s - o * 0.001);
    }
    kit::skin(rows, closed, true, 0xffffff)
}
// A small four-sided bead: `up` and `side` are its half axes.
fn bead(at, out, up, side) {
    let o = normalize(vec3(out)); let v = [at + up, at - side, at - up, at + side, at + o * 0.006];
    mesh(v, [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]], 0xffffff)
}
fn gilt(m, seed) { kit::facets(m, global::GOLD, 0.30, seed) }

fn placket() {
    let ys = [1.075, 1.11, 1.19, 1.26, 1.32, 1.36]; let on = |x, y, out| vec3(x, y, front(x, y) + out);
    let ground = [[1.030, 0.006]] + ys.map(|y| [y, 0.030 + 0.032 * smoothstep(1.06, 1.13, y)]);
    let plate = kit::skin(ground.map(|r| linspace(-1, 1, 3).map(|t| on.call(t * r[1], r[0], 0.002))), false, false, 0xffffff);
    let line = [[1.36, 0.0205], [1.32, 0.0205], [1.26, 0.0205], [1.19, 0.0205], [1.115, 0.0205], [1.088, 0.0]];
    let bar = line.map(|p| on.call(p[1], p[0], 0.003)); for k in 1..6 { let p = line[5 - k]; bar.push(on.call(-p[1], p[0], 0.003)); }
    let work = [kit::strap(bar, bar.map(|p| vec3(p.x * 2.0, 0, 1)), 0.0140, 0.0045, false, 0xffffff)];
    // A tendril climbs along each side with a leaf in every bend; the two meet in a drop below.
    for s in [-1.0, 1.0] {
        let vine = kit::range(0, 22).map(|k| { let y = 1.348 - k * 0.0117; let x = 0.0460 + 0.0085 * sin(k * PI() / 3.0 + 0.5) - 0.022 * smoothstep(1.140, 1.100, y); on.call(s * x, y, 0.002) });
        work.push(cord(vine, vine.map(|p| vec3(p.x * 2.0, 0, 1)), 0.0090, 0.005, false));
        for k in 0..6 { let y = 1.336 - k * 0.0351; let x = 0.0460 + (if k % 2 == 0 { -0.0065 } else { 0.0075 }); work.push(bead(on.call(s * x, y, 0.002), [s * 0.1, 0, 1], vec3(s * 0.004, 0.0095, 0), vec3(0.0060, s * -0.003, 0))); }
        work.push(bead(on.call(s * 0.017, 1.068, 0.002), [0, 0, 1], vec3(s * 0.007, 0.009, 0), vec3(0.006, s * -0.005, 0)));
    }
    work.push(bead(on.call(0.0, 1.050, 0.002), [0, 0, 1], vec3(0, 0.020, 0), vec3(0.010, 0, 0)));
    [plate.paint(0x5e2c42).named("trunk|cloth"), gilt(join(work), 13.0).named("trunk|gold")]
}

// ---------- Arms ----------
// The wide sleeve hangs flat and falls away from the hip toward its end.
fn sleeve(t, a, wide, deep) { let o = body::arm(t, PI() / 2.0, 1.0, 1.0) - body::arm(t, PI() / 2.0, 0.0, 1.0); body::arm(t, a, wide, deep) + o * (0.014 * smoothstep(0.9, 1.8, t)) }
fn sleeves() {
    let rows = [[-0.02, 0.004, 0.004], [0.00, 0.044, 0.056], [0.17, 0.063, 0.074], [0.42, 0.067, 0.077], [0.72, 0.064, 0.075], [0.98, 0.064, 0.073], [1.20, 0.063, 0.073], [1.42, 0.064, 0.075], [1.66, 0.064, 0.076]];
    let m = kit::braid(rows.len(), 9, true, 0xffffff, |k, a| {
        let r = rows[k]; let j = (kit::hash3(vec3(sin(a), k * 0.41, cos(a)), 7.0) - 0.5) * 0.012; sleeve(r[0] + (if k > 2 && k < 8 { j * 6.0 } else { 0.0 }), a, r[1] + j, r[2] + j) });
    let parts = kit::both(kit::patchwork(m, plum(), dusk(), 0.20, 31.0), "arm*|cloth"); let ring = |t, grow| kit::range(0, 12).map(|k| sleeve(t, k * PI() / 6.0, 0.065 + grow, 0.078 + grow));
    let band = kit::skin([ring.call(1.60, -0.006), ring.call(1.62, 0.002), ring.call(1.90, 0.004)], true, true, 0xffffff); parts += kit::both(kit::facets(band, 0x5e2c42, 0.25, 32.0), "arm*|cloth");
    let hem = kit::skin([ring.call(1.89, 0.004), ring.call(1.892, 0.008), ring.call(1.965, 0.009), ring.call(1.965, 0.002)], true, true, 0xffffff);
    let around = |t, k, n| { let a = k * 2.0 * PI() / n; #{ at: sleeve(t, a, 0.068, 0.081), out: sleeve(t, a, 1.0, 1.0) - sleeve(t, a, 0.0, 0.0) } };
    let vine = kit::range(0, 30).map(|k| around.call(1.755 + 0.056 * sin(k * PI() / 3.0 + 0.5), k, 30)); let work = [hem, cord(vine.map(|v| v.at), vine.map(|v| v.out), 0.0100, 0.006, true)];
    let down = normalize(sleeve(1.8, 0.0, 0.0, 0.0) - sleeve(1.6, 0.0, 0.0, 0.0));
    for k in 0..10 { let v = around.call(1.755 + (if k % 2 == 0 { -0.040 } else { 0.040 }), k * 3 + 1, 30); let side = normalize(cross(v.out, down)); work.push(bead(v.at, v.out, down * -0.0095 + side * 0.003, side * 0.006 + down * 0.002)); }
    parts += kit::both(gilt(join(work), 33.0), "arm*|gold");
    // Inside the cuff it is dark, with the wrist coming out of it.
    let inside = kit::skin([ring.call(1.965, 0.002), ring.call(1.74, -0.004), ring.call(1.74, -0.0645)], true, true, 0xffffff); parts += kit::both(kit::facets(inside, 0x42263f, 0.2, 34.0), "arm*|cloth");
    let wrist = kit::skin([[1.70, 0.030, 0.033], [1.86, 0.026, 0.030], [2.03, 0.021, 0.027]].map(|r| body::arm_ring(r[0], r[1], r[2], 8)), true, true, 0xffffff);
    parts + kit::both(kit::formed(wrist, global::SKIN, 0x9a6448, 0.18, 35.0), "arm*|skin")
}
fn hands() {
    let m = body::hand(0.95, 1.02).scale(0.95, 0.93, 0.95).rotate("y", -38.0).rotate("z", 24.0).move(body::wrist() + vec3(0.009, -0.014, 0.0));
    kit::both(kit::formed(m, global::SKIN, 0x9a6448, 0.18, 41.0), "hand*|skin")
}

// ---------- Feet ----------
fn feet() {
    let shin = [[0.42, 0.054, 0.058, -0.020], [0.24, 0.049, 0.056, -0.020], [0.085, 0.036, 0.045, -0.006]].map(|r| kit::range(0, 8).map(|k| { let a = k * PI() / 4.0; vec3(0.102 + sin(a) * r[1], r[0], r[3] + cos(a) * r[2]) }));
    shin.reverse(); let parts = kit::both(kit::formed(kit::skin(shin, true, false, 0xffffff), global::SKIN, 0x8f5c42, 0.2, 51.0), "leg*|skin");
    // Arches along the foot: [z, half width, height]. The foot rises out of a low slip-on shoe.
    let arches = |rows| rows.map(|r| [[1, 0], [1.02, 0.30], [0.92, 0.66], [0.52, 0.95], [0, 1.0], [-0.52, 0.95], [-0.90, 0.66], [-0.98, 0.30], [-0.97, 0]]
        .map(|q| vec3(q[0] * r[1] + 0.006 * clamp(r[0] / 0.2, 0.0, 1.0), 0.018 + q[1] * (r[2] - 0.018), r[0] * 0.93)));
    let full = |ring| join([kit::skin(ring, false, false, 0xffffff), kit::lid(ring[ring.len() - 1], [0, 0, 0.003], false, 0xffffff), kit::lid(ring[0], [0, 0, -0.004], true, 0xffffff)]);
    let put = |m| m.rotate("y", 7.0).move(0.101, 0, -0.012);
    let shoe = arches.call([[-0.070, 0.022, 0.050], [-0.058, 0.035, 0.062], [-0.035, 0.041, 0.062], [0.030, 0.044, 0.054], [0.078, 0.049, 0.064], [0.120, 0.051, 0.058], [0.172, 0.042, 0.047], [0.203, 0.018, 0.034]]);
    let foot = arches.call([[-0.060, 0.020, 0.100], [-0.035, 0.034, 0.130], [0.010, 0.037, 0.122], [0.056, 0.040, 0.084], [0.098, 0.032, 0.054]]);
    // A thin sole, a little wider than the shoe.
    let edge = shoe.map(|r| r[8]); edge.reverse(); edge = shoe.map(|r| r[0]) + edge; let line = |y, grow| edge.map(|p| vec3(p.x * grow, y, 0.055 + (p.z - 0.055) * (1.0 + (grow - 1.0) * 0.4)));
    let sole = join([kit::skin([line.call(0.0, 1.0), line.call(0.004, 1.07), line.call(0.018, 1.06), line.call(0.020, 0.96)], true, true, 0xffffff), kit::lid(line.call(0.0, 1.0), [0, 0, 0], false, 0xffffff)]);
    parts += kit::both(kit::formed(put.call(full.call(shoe)), 0x42424c, 0x1d1e28, 0.6, 52.0), "foot*|leather"); parts += kit::both(put.call(sole).paint(0x25252d), "foot*|leather");
    parts + kit::both(kit::formed(put.call(full.call(foot)), global::SKIN, 0x8f5c42, 0.2, 54.0), "foot*|skin")
}

// ---------- Head ----------
fn head() {
    // Full cheeks that hang a little beside the mouth, a broad soft jaw, a heavier nose with wide wings.
    let moves = #{ C1: [0, 1692, 120], C2: [0, 1664, 123], C3: [0, 1648, 120], C4: [0, 1624, 136], C5: [0, 1603, 148], C6: [0, 1592, 144.5], C7: [0, 1588, 126], D1: [11.5, 1666.5, 122.5], D2: [45, 1672, 106], D4: [12, 1655, 117.5],
        N1: [6, 1648, 118], N2: [8, 1624, 132], N3: [11, 1604, 144], N4: [11, 1594, 141], N5: [20, 1611, 119], N6: [24, 1599, 117], N7: [20, 1590.5, 117], N8: [8.5, 1588, 125],
        C10: [0, 1558.5, 128.5], C11: [0, 1550, 117], C12: [0, 1537, 123], C13: [0, 1517, 117], C14: [0, 1503, 84], M2: [33, 1571, 102.5], M4: [12, 1558.5, 126], M5: [25, 1552, 112],
        K1: [23, 1627, 108.5], K2: [48, 1618, 105.5], K3: [69, 1627, 77], K4: [83, 1632, 40], K5: [34, 1599, 116], K6: [59, 1593, 99], K7: [56, 1557, 94], T3: [79, 1655, 42],
        J1: [22, 1534, 118.5], J2: [23, 1516, 111], J3: [54, 1530, 85], J4: [74, 1552, 40], J5: [83, 1588, 18], J6: [84, 1626, 22], J7: [80, 1583, 60], U1: [27, 1504, 76], U2: [51, 1518, 46], U3: [64, 1544, 0] };
    let half = body::half_head(moves, |p| p); let parts = [kit::sculpted(join([half, half.mirror_x()]), 0xffffff, 0xa87664, 0.07, 80.0).named("head|face")];
    let band = [[[0, 1715, 118], [32, 1710, 111], [56, 1691, 92], [74, 1662, 63], [84, 1636, 40]], [[0, 1764, 106], [42, 1750, 94], [68, 1716, 72], [83, 1672, 46], [87, 1636, 26]]].map(|r| mm(r));
    parts += kit::both(kit::facets(kit::skin(band, false, false, 0xffffff), 0x56303e, 0.25, 81.0), "head|cloth"); parts + scarf()
}

fn scarf() {
    // Loops from the crown down past the cheek to the chin, stepping back from the face to the nape. The last corners are tucked in below.
    let loops = [
        [[0, 1750, 106], [38, 1736, 93], [61, 1707, 70], [77, 1669, 41], [85, 1627, 20], [83, 1581, 18], [67, 1537, 40], [38, 1510, 69], [0, 1500, 80]], [[0, 1759, 118], [41, 1744, 103], [66, 1712, 79], [83, 1671, 49], [91, 1627, 27], [89, 1578, 24], [73, 1532, 45], [42, 1503, 74], [0, 1492, 87]],
        [[0, 1780, 104], [47, 1765, 90], [77, 1729, 64], [96, 1678, 33], [104, 1624, 9], [106, 1568, 6], [92, 1516, 27], [52, 1490, 54], [0, 1480, 74]], [[0, 1797, 52], [49, 1787, 41], [86, 1750, 21], [108, 1688, -7], [116, 1622, -24], [126, 1556, -26], [118, 1503, -8], [72, 1480, 14], [0, 1476, 40]],
        [[0, 1801, -8], [49, 1791, -15], [87, 1753, -29], [110, 1692, -49], [122, 1622, -63], [141, 1548, -64], [134, 1500, -48], [76, 1478, -30], [30, 1478, -10]], [[0, 1787, -64], [43, 1777, -69], [76, 1738, -85], [97, 1676, -106], [111, 1608, -119], [126, 1541, -124], [116, 1496, -104], [66, 1478, -64], [28, 1478, -36]],
        [[0, 1764, -99], [22, 1754, -103], [42, 1716, -124], [55, 1660, -142], [64, 1598, -156], [73, 1535, -162], [66, 1494, -140], [42, 1478, -88], [20, 1478, -52]], [[0, 1758, -105], [0, 1746, -109], [0, 1708, -132], [0, 1654, -152], [0, 1594, -167], [0, 1530, -174], [0, 1492, -152], [0, 1478, -96], [0, 1478, -58]]].map(|r| mm(r));
    // Between the loops the cloth sinks into soft folds that deepen toward the neck.
    let rows = [];
    for i in 0..loops.len() {
        if i > 3 && i < 7 { let fold = []; for j in 0..9 { let m = lerp(loops[i - 1][j], loops[i][j], 0.60); let out = normalize(vec3(m.x, (m.y - 1.64) * 0.6, m.z)); fold.push(m - out * [0.0, 0.001, 0.003, 0.006, 0.010, 0.012, 0.006, 0.0, 0.0][j]); } rows.push(fold); }
        rows.push(loops[i]);
    }
    let other = |r| r.map(|q| q.map(|p| vec3(-p.x, p.y, p.z))); let long = |s| |k, i| pick(i, (k + i % 2) / 3, s);
    let parts = [join([patches(rows, false, false, rose(), wine(), long.call(6.0)), patches(other.call(rows), false, true, rose(), wine(), long.call(8.0))]).named("head|print")];
    // One end is drawn under the chin from cheek to cheek, in folds that sag in front and vanish under the hood behind.
    // The lowest row stays down on the shoulders all the way, or one looks in under it from behind.
    let sag = [[[0, 1430, 143], [48, 1440, 128], [88, 1462, 94], [118, 1484, 54], [131, 1496, 12], [130, 1494, -28], [118, 1494, -64]], [[0, 1452, 143], [44, 1459, 131], [82, 1478, 101], [109, 1502, 63], [122, 1527, 22], [126, 1550, -16], [112, 1570, -44]],
        [[0, 1465, 127], [40, 1472, 117], [74, 1489, 93], [99, 1512, 60], [114, 1537, 24], [118, 1561, -10], [107, 1581, -36]], [[0, 1484, 124], [36, 1490, 115], [68, 1506, 93], [92, 1528, 62], [108, 1553, 28], [114, 1576, -4], [104, 1596, -30]],
        [[0, 1494, 104], [30, 1499, 98], [59, 1512, 82], [82, 1533, 58], [97, 1558, 30], [105, 1581, 3], [98, 1601, -22]], [[0, 1501, 78], [26, 1504, 74], [50, 1515, 62], [70, 1534, 42], [84, 1558, 18], [92, 1581, -6], [88, 1601, -28]]].map(|r| mm(r));
    // The folds climb toward her left cheek and close up on the way; one deep crease follows them.
    let slant = [0.08, 0.20, 0.26, 0.06, 0.02, 0.0];
    let tones = [[3, 3, 3, 3, 0, 0, 2, 2, 2, 2, 0], [1, 1, 4, 4, 4, 4, 4, 4, 3, 1, 1], [3, 0, 0, 0, 0, 2, 2, 2, 0, 3, 3], [1, 1, 1, 3, 3, 3, 4, 4, 4, 4, 1], [4, 4, 4, 4, 3, 3, 1, 1, 1, 3, 3]];
    let across = kit::range(0, sag.len()).map(|i| linspace(-6, 6, 12).map(|t| { let u = t + 0.35 * (i - 2.5) * (1.0 - t * t / 36.0); let p = between(sag[i], abs(u)); let x = if u < 0.0 { -p.x } else { p.x }; vec3(x, p.y + slant[i] * x * smoothstep(0.12, 0.06, p.x), p.z) }));
    parts.push(patches(across, false, false, rose(), wine(), |k, i| tones[i][k] / 5.0 + 0.1).named("scarf|print")); parts.push(cape().named("scarf|print")); parts
}

// The rest lies over the shoulders: a rolled fold on top, a rounded edge in front, a point behind.
fn cape() {
    let top = mm([[0, 1438, 138], [44, 1444, 128], [86, 1462, 98], [116, 1484, 58], [128, 1499, 12], [133, 1502, -34], [130, 1499, -76], [117, 1492, -114], [88, 1485, -147], [47, 1482, -168], [0, 1481, -176]]);
    let mid = mm([[0, 1382, 172], [56, 1390, 161], [108, 1414, 130], [150, 1442, 84], [174, 1466, 30], [183, 1474, -20], [177, 1469, -68], [154, 1456, -118], [112, 1432, -156], [58, 1412, -186], [0, 1400, -196]]);
    let hem = [[0.0, 1.306], [0.066, 1.317], [0.122, 1.347], [0.172, 1.388]].map(|p| vec3(p[0], p[1], front(p[0], p[1]) + 0.016))
        + mm([[208, 1428, 50], [226, 1456, -14], [214, 1440, -76]]) + [[0.180, 1.404], [0.128, 1.350], [0.068, 1.297], [0.0, 1.252]].map(|p| vec3(p[0], p[1], behind(p[0], p[1]) - 0.016));
    // Corners stand off the middle in front, where the cloth is round, and on it behind, where it runs to a point.
    let place = |k, t, lift| {
        let f = k + 0.25 + 0.25 * cos(radians(k * 18.0)); let j = if f > 10.0 { 20.0 - f } else { f }; let s = if f > 10.0 { -1.0 } else { 1.0 }; let a = radians(f * 18.0);
        let u = clamp(t + 0.44 * t * (1.0 - t) * sin(a), 0.0, 1.0); // the folds climb from one shoulder to the other
        let p = between(top, j) * (2.0 * u * u - 3.0 * u + 1.0) + between(mid, j) * (4.0 * u - 4.0 * u * u) + between(hem, j) * (2.0 * u * u - u);
        let out = normalize(vec3(p.x, 0.10, p.z + 0.02)); let q = p + out * (lift * (0.55 + 0.35 * cos(a) + 0.40 * sin(1.6 * a + t * 9.0)));
        vec3(q.x * s, q.y, q.z)
    }; let folds = [[1.0, -0.012], [1.0, 0.0], [0.88, 0.007], [0.70, -0.005], [0.50, 0.018], [0.29, -0.006], [0.07, 0.009]];
    let turn = kit::range(0, 20); let rows = folds.map(|f| turn.map(|k| place.call(k, f[0], f[1])));
    // The roll turns in, and behind it the cloth goes on up inside the hood, so no gap opens when she nods.
    let inner = |small, y, rise| turn.map(|k| { let p = place.call(k, 0.0, 0.0); vec3(p.x * small, lerp(p.y + y, rise, smoothstep(0.25, -0.2, cos(radians(k * 18.0)))), p.z * small) });
    rows.push(inner.call(0.90, -0.006, 1.478)); rows.push(inner.call(0.76, 0.006, 1.535));
    patches(rows, true, false, rose(), wine(), |k, i| pick(i, ((k + i) % 20) / 4, 7.0))
}

// ---------- Shopping: upright round the grip, wide along the way she walks ----------
fn fruit(at, r, color, seed) {
    let spin = seed * 1.7; let ring = |h| kit::range(0, 6).map(|k| { let a = spin + k * PI() / 3.0; let w = r * (1.0 - h * h) ** 0.5; at + vec3(sin(a) * w, h * r, cos(a) * w) });
    let rows = [ring.call(-0.70), ring.call(-0.05), ring.call(0.66)];
    kit::formed(join([kit::skin(rows, true, false, 0xffffff), kit::lid(rows[0], [0, -r * 0.28, 0], true, 0xffffff), kit::lid(rows[2], [0, r * 0.30, 0], false, 0xffffff)]), color[0], color[1], 0.35, seed)
}
fn oval(table, y, a) { let ys = table.map(|r| r[0]); vec3(sin(a) * interp(y, ys, table.map(|r| r[1])), y, cos(a) * interp(y, ys, table.map(|r| r[2]))) }

fn plastic_bag() {
    let shape = [[-0.400, 0.044, 0.070], [-0.384, 0.064, 0.098], [-0.330, 0.077, 0.117], [-0.270, 0.069, 0.106], [-0.225, 0.066, 0.106], [-0.150, 0.050, 0.094]]; let n = 12;
    // Crumpled: corners stand out and sink in turn. The mouth dips between the handles.
    let ring = |y, k| { let j = kit::hash3(vec3(k * 1.3, y * 9.0, 0.7), 4.0) - 0.5; oval(shape, y + 0.024 * j, (k + 0.3 * j) * 2.0 * PI() / n) * vec3(1.0 + 0.16 * j, 1.0, 1.0 + 0.08 * j) };
    let mouth = |drop, k| { let a = k * 2.0 * PI() / n; let y = -0.216 + 0.062 * abs(cos(a)) ** 3; oval(shape, y, a) * vec3(1.0 - drop * 6.0, 1.0, 1.0 - drop * 4.0) - vec3(0, drop, 0) };
    let turn = kit::range(0, n); let rows = [-0.400, -0.382, -0.332, -0.272].map(|y| turn.map(|k| ring.call(y, k))); rows.push(turn.map(|k| mouth.call(0.0, k)));
    let sack = join([kit::skin(rows, true, false, 0xffffff), kit::lid(rows[0], [0, 0.004, 0], true, 0xffffff)]); let inside = [rows[4], turn.map(|k| mouth.call(0.008, k)), turn.map(|k| mouth.call(0.040, k))];
    let well = join([kit::skin(inside, true, false, 0xffffff), kit::lid(inside[2], [0, 0, 0], false, 0xffffff)]);
    // The handles grow out of the two ends and meet under the fingers.
    let handle = body::bar(mm([[0, -205, 88], [0, -150, 84], [2, -70, 46], [0, -6, 14], [0, -6, -14], [-2, -70, -46], [0, -150, -84], [0, -205, -88]]), [0.034, 0.026, 0.017, 0.011, 0.011, 0.017, 0.026, 0.034], 5, [1, 0, 0], 0xffffff);
    let parts = [kit::patchwork(join([sack, handle]), [0x3f78c8, 0x3569b8, 0x4c88d6, 0x3a70c0], 0x244690, 0.35, 91.0).named("heldL|leather"), kit::facets(well, 0x2a4f9a, 0.3, 92.0).named("heldL|cloth")];
    for t in [[-20, -198, -50], [23, -202, -34], [-18, -196, 12], [24, -204, 30]] { let at = mm([t])[0]; parts.push(fruit(at, 0.033, [0xe2502c, 0xa02820], t[0] + 60.0).named("heldL|leather")); parts.push(bead(at + vec3(0, 0.0325, 0), [0, 1, 0], vec3(0.013, 0, 0.004), vec3(-0.004, 0, 0.013)).paint(0x5a8c3c).named("heldL|cloth")); }
    // Greens stand out beside the handle: [root x, height, root z, lean sideways].
    for l in [[-24, 62, 62, -0.7], [24, 70, 66, 0.7], [2, 60, 84, 0.1], [-28, 48, 44, -0.9]] {
        let root = vec3(l[0], -214, l[2]) * 0.001; let tip = vec3(l[3] * 0.030, l[1] * 0.0021, 0.056);
        let line = [0.0, 0.40, 0.72, 1.0].map(|t| root + vec3(tip.x * t, tip.y * t * (1.35 - 0.35 * t), tip.z * t * t)); let out = vec3(if l[3] < 0.0 { -1.0 } else { 1.0 }, 0.4, -0.5);
        parts.push(kit::formed(kit::strap(line, line.map(|p| out), [0.014, 0.046, 0.040, 0.006], 0.004, false, 0xffffff), 0x6fae48, 0x34683a, 0.5, l[1] * 1.0).named("heldL|cloth"));
    }
    parts
}

fn string_bag() {
    let parts = []; let net = [[-0.398, 0.018, 0.030], [-0.378, 0.056, 0.086], [-0.330, 0.079, 0.116], [-0.275, 0.077, 0.110], [-0.225, 0.058, 0.084], [-0.180, 0.030, 0.052], [-0.145, 0.014, 0.032]];
    for o in [[35, -350, -44], [-35, -352, -40], [36, -350, 42], [-35, -350, 45], [0, -344, 84], [2, -346, -84], [-36, -288, -4], [6, -284, -66], [-4, -282, 68], [0, -232, 2]] {
        parts.push(fruit(mm([o])[0], 0.040, [0xf2962e, 0xb4581e], o[0] * 0.3 + o[2]).named("heldR|leather")); }
    // The net: cords that climb both ways round the oranges.
    let ys = [-0.396, -0.372, -0.320, -0.258, -0.200, -0.150]; let work = [];
    for s in [-1.0, 1.0] { for k in 0..7 {
        let line = kit::range(0, 6).map(|i| oval(net, ys[i], (k + s * i * 0.55) * PI() / 3.5)); work.push(cord(line, line.map(|p| vec3(p.x * 1.6, (p.y + 0.31) * 0.6, p.z)), 0.0064, 0.0035, false)); } }
    let loops = mm([[0, -165, 40], [0, -80, 26], [0, -4, 9], [0, -4, -9], [0, -80, -26], [0, -165, -40]]);
    for x in [-0.010, 0.010] { work.push(body::bar(loops.map(|p| p + vec3(x, 0, 0)), [0.0050, 0.0048, 0.0046, 0.0046, 0.0048, 0.0050], 4, [1, 0, 0], 0xffffff)); }
    parts.push(kit::facets(join(work), global::TWINE, 0.35, 95.0).named("heldR|cloth")); parts
}

fn build() { kit::all([gown(), placket(), sleeves(), hands(), feet(), head(), plastic_bag(), string_bag()]) }
