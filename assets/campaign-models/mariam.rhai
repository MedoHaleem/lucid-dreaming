// Mariam: a pharmacist in an open white coat with a band of stars at its hem, a teal tunic and a teal hijab.
// Fitted to docs/campaign/reference/mariam-*.png on the shared skeleton. Named parts: "rig|paint".
import "kit" as kit;
import "body" as body;

const TITLE = "Mariam";
const EXPECT = #{ height: [1.70, 1.85] };
const TUNIC = 0x2f7f86;
const SKIN = 0xdba67c;

// Functions, not constants: `kit` calls back into these, and there `global` would mean its own.
fn white() { [0xd3d9e8, 0xc3d3e6, 0xc4c2e2, 0xd8dbd4, 0xb8c8e4] }
fn dusk() { 0x7482bd }
fn table() { [[0.449, 0.246, 0.166, 0.186], [0.60, 0.225, 0.154, 0.166], [0.75, 0.207, 0.146, 0.149], [0.90, 0.189, 0.139, 0.137], [1.03, 0.167, 0.130, 0.122], [1.10, 0.163, 0.129, 0.118],
    [1.20, 0.171, 0.134, 0.127], [1.30, 0.186, 0.128, 0.137], [1.38, 0.200, 0.108, 0.137], [1.43, 0.206, 0.086, 0.127], [1.468, 0.152, 0.068, 0.108], [1.498, 0.092, 0.052, 0.090]] }
fn coat(y, deg, out) { body::shell(table(), y, deg, out) }
fn front(x, y) { body::shell_front(table(), x, y) }
fn left(y) { interp(y, [0.449, 0.90, 1.236, 1.38, 1.498], [0.112, 0.102, 0.098, 0.088, 0.078]) }
fn right(y) { interp(y, [0.449, 0.90, 1.236, 1.38, 1.498], [-0.114, -0.080, -0.062, -0.066, -0.074]) }

// The coat: one open sheet from edge to edge round the back. The part below the waist swings.
fn gown() {
    let parts = [];
    let wrap = |ys| ys.map(|y| { let from = body::shell_turn(table(), y, left(y)); let to = 360.0 + body::shell_turn(table(), y, right(y));
        linspace(0, 1, 14).map(|t| { let d = lerp(from, to, t); let low = smoothstep(0.90, 0.449, y);
            coat(y, d, 0.008 * low * sin(radians(d * 6.0)) + 0.006 * (kit::hash3(vec3(t * 3.1, y, 0.4), 5.0) - 0.5)) }) });
    let low = kit::sheet(wrap.call([0.449, 0.60, 0.78, 0.94, 1.05]), 0.006, false, 0xffffff, 0x4a7a9c);
    let high = kit::sheet(wrap.call([1.05, 1.17, 1.29, 1.38, 1.43, 1.468, 1.498]), 0.006, false, 0xffffff, 0x4a7a9c);
    parts.push(kit::patchwork(low.out, white(), dusk(), 0.10, 1.0).named("skirt|white")); parts.push(kit::facets(low.inside, 0x46749a, 0.3, 2.0).named("skirt|cloth"));
    parts.push(kit::patchwork(high.out, white(), dusk(), 0.10, 3.0).named("trunk|white")); parts.push(high.inside.named("trunk|cloth"));
    parts
}

fn lapels() {
    let parts = [];
    let r = [[-0.060, 1.232], [-0.060, 1.380], [-0.068, 1.470], [-0.090, 1.482], [-0.126, 1.450], [-0.112, 1.426], [-0.146, 1.420], [-0.104, 1.325]];
    let l = [[0.098, 1.232], [0.126, 1.325], [0.156, 1.420], [0.122, 1.426], [0.134, 1.450], [0.096, 1.482], [0.074, 1.470], [0.086, 1.380]];
    let lift = |x, y| front(x, y) + 0.007 + 0.008 * smoothstep(1.24, 1.36, y);
    let seed = 11.0;
    for line in [r, l] {
        let o = []; for p in line { o.insert(0, p); }
        parts.push(kit::patchwork(kit::patch(o, 0.007, 0xffffff, |x, y| lift.call(x, y)), [0xdde1ea, 0xced8ea, 0xd3d0e8], dusk(), 0.06, seed).named("trunk|white")); seed += 1.0;
    }
    // The fold of the collar round the back of the neck.
    let crest = [[0, 1.522, -0.092], [0.055, 1.519, -0.078], [0.086, 1.506, -0.028], [0.092, 1.484, 0.034]];
    let edge = [[0, 1.474, -0.124], [0.078, 1.470, -0.108], [0.128, 1.460, -0.040], [0.126, 1.450, 0.036]];
    let whole = |r| { let a = r.extract(1).map(|p| vec3(-p[0], p[1], p[2])); a.reverse(); a + r.map(|p| vec3(p)) };
    let c = kit::sheet([whole.call(edge), whole.call(crest)], 0.005, true, 0xffffff, 0xaab4da);
    parts.push(kit::patchwork(c.out, white(), dusk(), 0.08, 13.0).named("trunk|white")); parts.push(c.inside.named("trunk|cloth"));
    // Pockets with a folded top; a pen in the one on the chest.
    let plate = |d0, d1, y0, y1, out| { let rows = [y0, y0 + 0.5 * (y1 - y0), y1].map(|y| linspace(d0, d1, 4).map(|d| coat(y, d, out)));
        let e = kit::sheet(rows, 0.006, false, 0xffffff, 0xc2cbe8); join([e.out, e.inside]) };
    for q in [[44.0, 78.0], [-78.0, -44.0]] {
        parts.push(kit::patchwork(plate.call(q[0], q[1], 0.775, 0.935, 0.010), [0xccd4e8, 0xbfcde6, 0xc6c4e2], dusk(), 0.10, q[0]).named("skirt|white"));
        parts.push(kit::patchwork(plate.call(q[0] - 1.0, q[1] + 1.0, 0.915, 0.938, 0.016), [0xdce1ec, 0xd2daea], dusk(), 0.06, q[1]).named("skirt|white"));
    }
    parts.push(kit::patchwork(plate.call(27.0, 50.0, 1.215, 1.300, 0.008), [0xccd4e8, 0xbfcde6, 0xc6c4e2], dusk(), 0.10, 3.0).named("trunk|white"));
    parts.push(kit::patchwork(plate.call(26.0, 51.0, 1.285, 1.303, 0.013), [0xdce1ec, 0xd2daea], dusk(), 0.06, 4.0).named("trunk|white"));
    let pen = kit::strap([vec3(0.116, 1.270, front(0.116, 1.270) + 0.018), vec3(0.113, 1.326, front(0.113, 1.326) + 0.016)], [[0.3, 0, 1], [0.3, 0, 1]], 0.009, 0.006, false, 0x24508a);
    parts.push(pen.named("trunk|metal"));
    for y in [1.175, 1.02, 0.90, 0.77] { let x = right(y) - 0.020; let rig = if y > 1.05 { "trunk" } else { "skirt" };
        let at = |x| vec3(x, y, front(x, y) + 0.001);
        parts.push(kit::strap([at.call(x - 0.013), at.call(x + 0.013)], [[-0.3, 0, 1], [-0.3, 0, 1]], 0.007, 0.004, false, 0x8b8fc4).named(rig + "|cloth")); }
    parts
}

fn tunic() {
    let parts = []; let turn = kit::range(0, 18).map(|k| k * 20.0);
    let rows = |ys| ys.map(|y| turn.map(|d| coat(y, d, -0.020 - 0.012 * smoothstep(0.95, 0.69, y) + 0.005 * sin(radians(d * 9.0)) * smoothstep(1.0, 0.69, y))));
    let low = rows.call([0.688, 0.80, 0.93, 1.05]);
    let lip = turn.map(|d| coat(0.694, d, -0.040));
    parts.push(kit::formed(join([kit::skin([lip, low[0]], true, false, 0xffffff), kit::skin(low, true, false, 0xffffff)]), 0x4a8c98, 0x2b6474, 0.35, 21.0).named("skirt|cloth"));
    parts.push(kit::formed(kit::skin(rows.call([1.05, 1.16, 1.27, 1.36, 1.42, 1.468]), true, false, 0xffffff), 0x4a8c98, 0x2b6474, 0.35, 22.0).named("trunk|cloth"));
    let line = [1.262, 1.34, 1.40, 1.45].map(|y| vec3(0.012, y, front(0.012, y) - 0.019));
    parts.push(kit::facets(kit::strap(line, [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]], 0.028, 0.004, false, 0xffffff), 0x3f959a, 0.2, 23.0).named("trunk|cloth"));
    for y in [1.30, 1.36] { parts.push(kit::button([0.012, y, front(0.012, y) - 0.014], [0, 0, 1], 0.006, 0x1d4f5c).named("trunk|cloth")); }
    parts
}

fn sleeves() {
    let rows = [[-0.02, 0.004, 0.004], [0.00, 0.040, 0.050], [0.17, 0.058, 0.066], [0.42, 0.061, 0.066], [0.76, 0.055, 0.060], [0.96, 0.054, 0.058], [1.10, 0.050, 0.057], [1.40, 0.052, 0.055], [1.90, 0.050, 0.051]];
    let m = kit::braid(rows.len(), 7, true, 0xffffff, |k, a| {
        let r = rows[k]; let j = (kit::hash3(vec3(sin(a), k * 0.41, cos(a)), 7.0) - 0.5) * 0.010; body::arm(r[0] + (if k > 3 && k < 7 { j * 5.0 } else { 0.0 }), a, r[1] + j, r[2] + j) });
    let end = kit::skin([body::arm_ring(1.895, 0.050, 0.051, 8), body::arm_ring(1.93, 0.050, 0.051, 8), body::arm_ring(1.92, 0.041, 0.042, 8), body::arm_ring(1.88, 0.030, 0.030, 8)], true, true, 0xffffff);
    let parts = kit::both(kit::patchwork(join([m, end]), white(), dusk(), 0.10, 31.0), "arm*|white");
    let inside = kit::skin([body::arm_ring(1.86, 0.039, 0.040, 8), body::arm_ring(1.985, 0.038, 0.039, 8), body::arm_ring(1.985, 0.030, 0.031, 8), body::arm_ring(1.95, 0.0005, 0.0005, 8)], true, true, 0xffffff);
    parts + kit::both(kit::facets(inside, global::TUNIC, 0.3, 32.0), "arm*|cloth")
}
fn hands() {
    let m = body::hand(0.95, 0.92).scale(0.93, 0.93, 0.93);
    kit::both(kit::formed(m.rotate("y", -38.0).rotate("z", 24.0).move(body::wrist() + vec3(0.009, -0.014, 0.0)), global::SKIN, 0xa86c4e, 0.18, 41.0), "hand*|skin")
}

fn legs() {
    let rows = [[0.90, 0.080, 0.092, -0.006, -0.004], [0.76, 0.080, 0.090, -0.002, -0.004], [0.62, 0.076, 0.084, 0, 0], [0.48, 0.072, 0.079, 0, 0.002], [0.34, 0.070, 0.077, 0, -0.004],
        [0.22, 0.065, 0.074, 0, -0.010], [0.155, 0.062, 0.071, 0, -0.012], [0.120, 0.069, 0.078, 0, -0.010], [0.085, 0.062, 0.074, 0, -0.006], [0.060, 0.064, 0.079, 0, -0.002]];
    let parts = kit::both(kit::formed(body::trouser(rows, 8, 9.0), 0x2f3654, 0x191c33, 0.9, 51.0), "leg*|cloth");
    let ring = |y, w, f, b| kit::range(0, 12).map(|k| { let a = k * PI() / 6.0; let c = cos(a); vec3(sin(a) * w, y, c * (if c > 0.0 { f } else { b })) });
    let low = ring.call(0.80, 0.058, 0.066, 0.076);
    parts.push(kit::facets(join([kit::skin([low, ring.call(0.835, 0.140, 0.092, 0.100), ring.call(0.93, 0.150, 0.098, 0.100)], true, false, 0xffffff), kit::lid(low, [0, 0, 0], true, 0xffffff)]), 0x242a46, 0.25, 52.0).named("seat|cloth"));
    let s = body::shoe(0.262, true); let put = |m| m.scale(0.93, 0.95, 1.0).rotate("y", 7.0).move(0.101, 0, -0.012);
    parts += kit::both(kit::formed(put.call(s.upper), 0x4a4640, 0x24242c, 0.7, 53.0), "foot*|leather");
    parts += kit::both(kit::facets(put.call(s.sole), 0x23222a, 0.2, 54.0), "foot*|leather");
    parts + kit::both(put.call(join(s.laces)).paint(0x1d1c24), "foot*|leather")
}

// ---------- Head ----------

fn head() {
    // A softer jaw, a narrower nose and fuller lips than the shared head.
    let moves = #{ J1: [17, 1545, 114], J2: [15, 1533, 107], J3: [38, 1548, 84], J4: [57, 1572, 32], J5: [67, 1598, 18], J7: [63, 1596, 57], K7: [46, 1571, 88], C12: [0, 1546, 119], C13: [0, 1533, 112], C14: [0, 1527, 70],
        C1: [0, 1692, 119], C2: [0, 1664, 122], C3: [0, 1648, 118], C4: [0, 1624, 131], C5: [0, 1607, 142], C6: [0, 1597, 138.5], C7: [0, 1591, 125], N1: [4.5, 1648, 116], N2: [5, 1624, 129], N3: [6.5, 1607, 139], N4: [6.5, 1598, 136],
        N5: [13.5, 1612, 117], N6: [16.5, 1602, 115], N7: [15, 1594, 115], N8: [6, 1591.5, 123.5], N9: [13, 1625, 112], D1: [11, 1666, 120.5], D2: [44, 1672, 106], D4: [11.5, 1655, 116], M4: [12, 1558.5, 126], C10: [0, 1558.5, 128.5], 
        K1: [23, 1627, 107.6], K2: [45, 1621, 101.5], K5: [29, 1601, 109], K6: [49, 1600, 95], K3: [64, 1628, 78], U1: [18, 1527, 64], U2: [38, 1539, 40], U3: [50, 1558, 0], M5: [24, 1555, 112], C11: [0, 1553, 117] };
    let half = body::half_head(moves, |p| p);
    let parts = [kit::sculpted(join([half, half.mirror_x()]), 0xffffff, 0xc4968a, 0.05, 80.0).named("head|face")];
    // A dark band under the hijab.
    let band = [[[0, 1716, 116], [28, 1714, 112], [56, 1700, 90], [75, 1664, 58]], [[0, 1738, 110], [38, 1734, 104], [66, 1710, 82], [77, 1662, 56]]].map(|r| r.map(|p| vec3(p[0], p[1], p[2]) * 0.001));
    parts += kit::both(kit::facets(kit::skin(band, false, false, 0xffffff), 0x26294a, 0.25, 81.0), "head|scarf");
    parts + hijab()
}

fn hijab() {
    // Loops from the crown down past the cheek to the chin, stepping back from the face to the nape.
    let loops = [
        [[0, 1730, 104], [33, 1726, 99], [58, 1702, 78], [71, 1664, 52], [72, 1622, 42], [60, 1574, 50], [38, 1536, 72], [0, 1522, 86]],
        [[0, 1733, 113], [35, 1729, 108], [62, 1705, 86], [76, 1666, 58], [77, 1622, 47], [64, 1570, 56], [40, 1530, 79], [0, 1515, 93]],
        [[0, 1752, 111], [41, 1747, 104], [71, 1718, 80], [85, 1670, 50], [88, 1618, 40], [79, 1562, 48], [52, 1518, 80], [0, 1502, 97]],
        [[0, 1780, 66], [46, 1773, 58], [81, 1738, 40], [97, 1680, 16], [101, 1614, 6], [103, 1555, 14], [82, 1532, 44], [40, 1540, 40]],
        [[0, 1790, 10], [47, 1781, 4], [84, 1744, -10], [101, 1682, -28], [106, 1612, -34], [111, 1547, -34], [93, 1535, -24], [60, 1545, -16]],
        [[0, 1776, -46], [40, 1766, -54], [70, 1726, -72], [82, 1670, -86], [89, 1608, -93], [94, 1542, -99], [78, 1532, -80], [54, 1545, -56]],
        [[0, 1762, -72], [14, 1750, -80], [22, 1716, -102], [26, 1666, -114], [28, 1604, -119], [33, 1536, -126], [27, 1528, -104], [18, 1545, -74]],
        [[0, 1757, -78], [0, 1746, -86], [0, 1712, -108], [0, 1662, -121], [0, 1600, -124], [0, 1533, -131], [0, 1526, -108], [0, 1545, -78]]];
    // Between the loops the cloth sinks into soft folds that deepen toward the neck.
    let rows = [];
    for i in 0..loops.len() {
        let here = loops[i].map(|p| vec3(p[0], p[1], p[2]) * 0.001);
        if i > 2 && i < 6 { let last = loops[i - 1].map(|p| vec3(p[0], p[1], p[2]) * 0.001); let fold = [];
            for j in 0..here.len() { let m = lerp(last[j], here[j], 0.62); let sink = [0.0, 0.0, 0.002, 0.005, 0.009, 0.010, 0.004, 0.0][j]; let out = normalize(vec3(m.x, (m.y - 1.64) * 0.6, m.z)); fold.push(m - out * sink); }
            rows.push(fold); }
        rows.push(here);
    }
    let half = kit::skin(rows, false, false, 0xffffff);
    let parts = [kit::formed(join([half, half.mirror_x()]), 0x35868a, 0x143f52, 0.42, 82.0).named("head|scarf")];
    // The cloth wound round the neck: folds over folds, lower in front.
    let folds = [[1.474, 0.080, 0.078, 0.086, -0.048, 0.0], [1.460, 0.106, 0.117, 0.110, -0.054, 0.006], [1.490, 0.115, 0.123, 0.115, -0.048, 0.016], [1.503, 0.103, 0.105, 0.106, -0.040, -0.004], [1.508, 0.113, 0.118, 0.116, -0.041, -0.016],
        [1.535, 0.111, 0.115, 0.118, -0.036, -0.016], [1.545, 0.099, 0.100, 0.109, -0.034, 0.006], [1.550, 0.102, 0.108, 0.110, -0.035, 0.014], [1.572, 0.094, 0.098, 0.106, -0.034, 0.010], [1.580, 0.080, 0.080, 0.096, -0.036, 0.0]];
    let wrap = folds.map(|r| kit::range(0, 12).map(|k| { let a = k * PI() / 6.0; let c = cos(a); let s = sin(a); let j = 0.006 * (kit::hash3(vec3(s, r[0] * 9.0, c), 3.0) - 0.5);
        vec3(kit::sgnpow(s, 0.9) * (r[1] + j), r[0] + r[4] * (0.5 + 0.5 * c) ** 1.4 + r[5] * s + j, -0.006 + kit::sgnpow(c, 0.9) * ((if c > 0.0 { r[2] } else { r[3] }) + j)) }));
    parts.push(kit::formed(kit::skin(wrap, true, false, 0xffffff), 0x307f84, 0x123a4e, 0.45, 83.0).named("scarf|scarf"));
    parts
}

fn build() { kit::all([gown(), lapels(), tunic(), sleeves(), hands(), legs(), head()]) }
