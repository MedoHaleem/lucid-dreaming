// Heads, necks, hands and shoes the three people share. Millimetres in the tables, metres out.
import "kit" as kit;

// The left half of a head, corner by corner, measured from the head sheets. Millimetres.
// C runs down the middle; the other letters name the feature a corner belongs to.
const CORNERS = #{
    // Forehead, brow, bridge, nose tip, lips, chin, throat.
    C0: [0, 1724, 108], C1: [0, 1692, 121], C2: [0, 1664, 127.5], C3: [0, 1648, 123], C4: [0, 1624, 136.5], C5: [0, 1605, 147.5], C6: [0, 1593.5, 144],
    C7: [0, 1588.5, 128], C8: [0, 1574.5, 131], C9: [0, 1568, 126], C10: [0, 1560.5, 127], C11: [0, 1550, 119], C12: [0, 1536, 124], C13: [0, 1519, 117],
    C14: [0, 1514, 68], C15: [0, 1478, 57], C16: [0, 1430, 46],
    A1: [26, 1723, 103], A2: [44, 1726, 92], B1: [26, 1694, 117],
    D1: [12, 1667, 126.5], D2: [46, 1672.5, 108], D3: [64, 1657, 82], D4: [12.5, 1655, 120], D5: [40, 1659, 108],
    T1: [66, 1712, 62], T2: [69, 1682, 60], T3: [73.5, 1653, 40],
    E0: [37, 1644.5, 106], E1: [16, 1642, 108], E2: [24, 1650.5, 106], E3: [38, 1652.5, 105], E4: [57, 1644.5, 84], E5: [38, 1635.5, 105], E6: [25, 1636.5, 106.5],
    N1: [6, 1648, 121], N2: [6.5, 1624, 134], N3: [8, 1605, 144.5], N4: [8, 1594.5, 141], N5: [16.5, 1611.5, 119], N6: [20, 1600, 116.5], N7: [18, 1592, 116.5], N8: [7.5, 1588.5, 126.5], N9: [15, 1625, 113.5],
    K1: [23, 1627, 109.5], K2: [45, 1620, 101], K3: [63, 1627, 77], K4: [74, 1630, 40], K5: [31, 1600, 109.5], K6: [49, 1598, 92], K7: [45, 1566, 86],
    M1: [14, 1568.8, 121], M2: [30, 1570, 106.5], M3: [9, 1576, 130.5], M4: [11, 1560.5, 125], M5: [24, 1552, 112],
    J1: [20, 1535, 119], J2: [20, 1520, 111], J3: [42, 1537, 78], J4: [62, 1562, 24], J5: [72, 1590, 14], J6: [75, 1624, 18], J7: [66, 1592, 52],
    U1: [22, 1514, 62], U2: [44, 1528, 38], U3: [57, 1550, -4],
    V1: [27, 1478, 46], V2: [47, 1480, 22], V3: [56, 1484, -8], V4: [55, 1490, -38], V5: [30, 1495, -58], V6: [0, 1497, -64],
    W1: [30, 1430, 38], W2: [52, 1430, 14], W3: [64, 1430, -18], W4: [58, 1430, -48], W5: [32, 1430, -70], W6: [0, 1430, -78],
    H1: [71, 1626, -28], H2: [67, 1590, -24], H3: [47, 1575, -50], H4: [0, 1572, -60],
    P1: [74, 1655, 14], P2: [73, 1660, -30], P3: [71.5, 1690, 14], P4: [63, 1732, 14], P5: [72, 1695, -34], P6: [60, 1738, -34],
    R1: [52, 1640, -70], R2: [50, 1700, -76], R3: [38, 1746, -58], Z1: [0, 1640, -82], Z2: [0, 1700, -88], Z3: [0, 1752, -60],
    X0: [0, 1774, 20], X1: [0, 1756, 84], X2: [30, 1756, 72], X3: [50, 1748, 30],
};
// Planes, each a fan from its first corner.
const PLANES = [
    "C0 C1 B1 A1", "B1 D2 T2 T1 A2 A1", "C1 C2 D1 B1", "B1 D1 D2", "D2 D3 T3 T2",
    "D1 C2 C3 N1 D4", "D1 D4 D5 D2", "D2 D5 D3", "D5 E4 D3", "D4 E1 E2 D5", "E2 E3 D5", "E3 E4 D5",
    "E0 E1 E6 E5 E4 E3 E2 E1", "N1 N2 N9 E1 D4", "C3 C4 N2 N1", "C4 C5 N3 N2", "C5 C6 N4 N3", "C6 C7 N8 N4", "N4 N8 N7", "N3 N4 N7 N6", "N3 N6 N5", "N2 N3 N5 N9",
    "E1 N9 K1 E6", "K1 K2 E5 E6", "E5 K2 K3 E4", "E4 K3 T3 D3", "K3 K4 T3", "N9 N5 K5 K1", "N5 N6 K5", "K1 K5 K6 K2", "K2 K6 K3", "K3 K6 J7", "K3 J7 K4", "K4 J7 J5 J6",
    "C7 C8 M3 N8", "N8 M3 M2 N7", "N7 M2 K5 N6", "C8 C9 M1 M3", "M3 M1 M2", "C9 C10 M4 M1", "M1 M4 M2", "C10 C11 M5 M4", "M4 M5 M2",
    "C11 C12 J1 M5", "C12 C13 J2 J1", "K5 M2 K7 K6", "M2 M5 K7", "M5 J1 J3 K7", "J1 J2 J3", "K6 K7 J7", "K7 J3 J7", "J3 J4 J7", "J7 J4 J5",
    "C13 C14 U1 J2", "J2 U1 U2 J3", "J3 U2 J4", "U2 U3 J4", "C14 C15 V1 U1", "U1 V1 V2 U2", "U2 V2 V3 U3", "U3 V3 V4 H2", "J4 U3 H2 J5",
    "V4 V5 H3 H2", "V5 V6 H4 H3", "C15 C16 W1 V1", "V1 W1 W2 V2", "V2 W2 W3 V3", "V3 W3 W4 V4", "V4 W4 W5 V5", "V5 W5 W6 V6",
    "J5 H2 H1 J6", "K4 J6 P1 T3", "J6 H1 P2 P1", "T3 P1 P3 T2", "T2 P3 P4 T1", "P1 P2 P5 P3", "P3 P5 P6 P4",
    "H2 H3 R1 H1", "H1 R1 P2", "P2 R1 R2 P5", "P5 R2 R3 P6", "H3 H4 Z1 R1", "R1 Z1 Z2 R2", "R2 Z2 Z3 R3",
    "C0 A1 X2 X1", "A1 A2 X2", "A2 T1 X3 X2", "T1 P4 X3", "P4 P6 X3", "X3 P6 R3 X0", "X2 X3 X0", "X1 X2 X0", "R3 Z3 X0",
];
// One person's half head: `moves` replaces corners by name, `shape(p)` then bends the whole.
fn half_head(moves, shape) {
    let at = global::CORNERS;
    for name in moves.keys() { at[name] = moves[name]; }
    kit::planes(at, global::PLANES, shape)
}
// The left ear: rim, hollow and lobe, set against the side of the head.
fn ear(size) {
    let rim = [[20, 1628], [19, 1645], [9, 1656], [-7, 1658], [-20, 1650], [-24, 1634], [-19, 1616], [-7, 1600], [5, 1591], [14, 1596], [17, 1611]];
    let mid = vec3(0.073, 1.627, -0.002); let n = rim.len();
    let ring = |k, x, back| rim.map(|p| { let q = vec3(0, p[1] * 0.001, p[0] * 0.001) - vec3(0, mid.y, mid.z);
        vec3(mid.x + x + back * clamp((0.010 - q.z) / 0.030, 0.0, 1.0), mid.y + q.y * k, mid.z + q.z * k) });
    let rows = [ring.call(0.80, -0.010, 0.0), ring.call(1.0, 0.004, 0.012), ring.call(0.97, 0.008, 0.013), ring.call(0.70, 0.004, 0.010)];
    let m = join([kit::skin(rows, true, true, 0xffffff), kit::lid(rows[3], [-0.009, -0.004, 0.005], true, 0xffffff)]);
    m.map_vertices(|p| mid + (p - mid) * size)
}

// ---------- Hands ----------

// A round, tapering bar of planes; `out` fixes where the first corner points.
fn bar(path, radii, n, out, color) {
    let rows = []; let last = path.len() - 1;
    for k in 0..=last {
        let d = normalize(vec3(path[min(k + 1, last)]) - vec3(path[max(k - 1, 0)]));
        let s = normalize(cross(vec3(out), d)); let u = cross(d, s); let r = radii[k];
        rows.push(kit::range(0, n).map(|j| { let a = 2.0 * PI() * j / n; vec3(path[k]) + u * (cos(a) * r) + s * (sin(a) * r) }));
    }
    join([kit::skin(rows, true, true, color), kit::lid(rows[last], normalize(vec3(path[last]) - vec3(path[last - 1])) * (radii[last] * 0.55), true, color)])
}
// The left hand hanging from the wrist: fingers down, thumb forward, palm toward the body.
fn hand(curl, width) {
    let ring = |y, z, w, t, x| [[0, 1], [0.62, 0.80], [1, 0.25], [0.95, -0.45], [0.35, -1], [-0.45, -0.95], [-1, -0.35], [-0.92, 0.45], [-0.5, 0.88]]
        .map(|q| vec3(x + q[0] * t, y, z + q[1] * w * width));
    let palm = [ring.call(0.030, 0.000, 0.024, 0.018, 0.0), ring.call(0.0, 0.001, 0.026, 0.0175, 0.0), ring.call(-0.026, 0.003, 0.033, 0.0175, 0.0),
        ring.call(-0.056, 0.001, 0.041, 0.0165, -0.002), ring.call(-0.086, -0.001, 0.042, 0.0135, -0.004), ring.call(-0.096, -0.001, 0.037, 0.0085, -0.005)];
    let parts = [kit::skin(palm, true, true, 0xffffff), kit::lid(palm[5], [0, -0.004, 0], true, 0xffffff)];
    // Each finger: root, three lengths, spread and how far it curls toward the palm.
    for f in [[0.029, -0.086, [0.034, 0.024, 0.019], 0.10, 0.75, 0.0100], [0.0095, -0.090, [0.037, 0.027, 0.020], 0.02, 0.85, 0.0103],
              [-0.0105, -0.088, [0.034, 0.025, 0.020], -0.05, 1.0, 0.0098], [-0.0295, -0.082, [0.027, 0.019, 0.017], -0.14, 1.15, 0.0086]] {
        let p = vec3(-0.004, f[1], f[0] * width); let path = [p + vec3(0, 0.012, 0), p]; let bend = 0.10; let r = [f[5], f[5] * 1.02];
        for k in 0..3 {
            bend += curl * f[4] * [0.35, 0.50, 0.42][k];
            p += vec3(-sin(bend), -cos(bend), f[3] * cos(bend)) * f[2][k]; path.push(p); r.push(f[5] * [0.98, 0.90, 0.70][k]);
        }
        parts.push(bar(path, r, 6, [1, 0, 0], 0xffffff));
    }
    let thumb = [[0.000, -0.012, 0.016], [-0.006, -0.032, 0.036], [-0.013, -0.058, 0.052], [-0.020, -0.083, 0.057], [-0.025, -0.102, 0.056]];
    parts.push(bar(thumb.map(|p| vec3(p[0], p[1], p[2] * width)), [0.0125, 0.0155, 0.0125, 0.0112, 0.0080], 6, [1, 0, 0.6], 0xffffff));
    join(parts)
}

// ---------- Shoes ----------

// The left shoe standing at the origin, toe forward, ankle above it. Returns upper, sole and laces.
fn shoe(length_, laced) {
    let rows = [[-0.080, 0.018, 0.062], [-0.072, 0.030, 0.088], [-0.050, 0.036, 0.104], [-0.015, 0.0375, 0.110], [0.022, 0.039, 0.106],
        [0.055, 0.042, 0.090], [0.090, 0.0465, 0.071], [0.125, 0.0485, 0.059], [0.158, 0.045, 0.052], [0.186, 0.034, 0.046], [0.202, 0.016, 0.038]];
    let base = 0.022; let k = length_ / 0.282;
    let arch = |r| [[1, 0], [1.02, 0.30], [0.92, 0.66], [0.52, 0.95], [0, 1.0], [-0.52, 0.95], [-0.90, 0.66], [-0.98, 0.30], [-0.97, 0]]
        .map(|q| vec3(q[0] * r[1] + 0.006 * clamp(r[0] / 0.2, 0.0, 1.0), base + q[1] * (r[2] - base), r[0] * k));
    let ring = rows.map(|r| arch.call(r));
    let upper = join([kit::skin(ring, false, false, 0xffffff), kit::lid(ring[10], [0, 0, 0.003], false, 0xffffff), kit::lid(ring[0], [0, 0, -0.004], true, 0xffffff)]);
    let line = [[0.000, -0.088], [0.026, -0.080], [0.039, -0.052], [0.0405, 0.0], [0.045, 0.055], [0.053, 0.110], [0.051, 0.155], [0.039, 0.190], [0.020, 0.209], [0.004, 0.211],
        [-0.010, 0.208], [-0.030, 0.190], [-0.042, 0.155], [-0.046, 0.110], [-0.042, 0.055], [-0.040, 0.0], [-0.038, -0.052], [-0.024, -0.080]];
    let plate = |from, to, y0, y1| {
        let cutline = line.filter(|p| p[1] >= from && p[1] <= to); let n = cutline.len();
        let low = cutline.map(|p| vec3(p[0], y0, p[1] * k)); let high = cutline.map(|p| vec3(p[0], y1, p[1] * k));
        join([kit::skin([low, high], true, true, 0xffffff), kit::lid(low, [0, 0, 0], false, 0xffffff), kit::lid(high, [0, 0, 0], true, 0xffffff)])
    };
    let sole = join([plate.call(-0.09, 0.22, 0.011, 0.024), plate.call(-0.09, 0.01, 0.0, 0.012), plate.call(0.05, 0.22, 0.0, 0.012)]);
    let laces = [];
    if laced { for q in [[0.030, 0.1035], [0.045, 0.0965], [0.060, 0.0885], [0.075, 0.0805]] {
        let path = [[-0.021, -0.012], [-0.011, 0.001], [0.0, 0.0035], [0.011, 0.001], [0.021, -0.012]].map(|a| vec3(a[0] + 0.002, q[1] + a[1], q[0] * k));
        laces.push(kit::strap(path, [[-0.8, 1, 0], [-0.3, 1, 0], [0, 1, 0], [0.3, 1, 0], [0.8, 1, 0]], 0.0065, 0.0035, false, 0xffffff));
    } }
    #{ upper: upper, sole: sole, laces: laces }
}

// ---------- Trousers ----------

// One loose leg. `rows`: [y, half width, half depth, shift outward, shift forward]; folds gather over the shoe.
fn trouser(rows, n, seed) {
    // The hem turns in and closes, so a raised heel shows cloth and not the inside of the leg.
    let hem = rows[rows.len() - 1]; rows += [[hem[0] + 0.004, hem[1] - 0.010, hem[2] - 0.012, 0, hem[4]], [hem[0] + 0.058, 0.010, 0.010, 0, hem[4]]];
    kit::braid(rows.len(), n, true, 0xffffff, |k, a| {
        let r = rows[k]; let j = (kit::hash3(vec3(sin(a), k * 0.37, cos(a)), seed) - 0.5) * 0.010;
        let crease = 1.0 + 0.09 * fmax(0.0, cos(a)) ** 8;
        vec3(0.101 + r[3] + kit::sgnpow(sin(a), 0.9) * (r[1] + j), r[0] + (if k > 1 { j * 1.2 } else { 0.0 }), r[4] + kit::sgnpow(cos(a), 0.9) * (r[2] + j) * crease)
    })
}

// ---------- Arms and torso ----------

// The arms are modelled held out; JOINT in skeleton.ts has the same three places.
fn shoulder() { vec3(0.185, 1.425, -0.012) }
fn elbow() { vec3(0.359, 1.193, -0.022) }
fn wrist() { vec3(0.492, 0.965, 0.010) }
// A point of the sleeve: `t` 0 at the shoulder, 1 at the elbow, 2 at the wrist; angle 0 front, 90 outward.
fn arm(t, a, wide, deep) {
    let s = shoulder(); let e = elbow(); let w = wrist();
    let p = if t < 1.0 { s + (e - s) * t } else { e + (w - e) * (t - 1.0) };
    let d = normalize(lerp(normalize(e - s), normalize(w - e), smoothstep(0.7, 1.3, t)));
    let o = normalize(cross(vec3(0, 0, 1), d)); let f = cross(d, o);
    p + f * (kit::sgnpow(cos(a), 0.9) * deep) + o * (kit::sgnpow(sin(a), 0.9) * wide)
}
fn arm_ring(t, w, d, n) { let r = []; for k in 0..n { r.push(arm(t, k * 2.0 * PI() / n, w, d)); } r }
// A round of cloth: `table` rows are y, half width, depth in front, depth behind; angle 0 is the front, 90 the left side.
fn shell(table, y, deg, out) {
    let ys = table.map(|r| r[0]); let w = interp(y, ys, table.map(|r| r[1])); let f = interp(y, ys, table.map(|r| r[2])); let b = interp(y, ys, table.map(|r| r[3]));
    let a = radians(deg); let c = cos(a);
    vec3(kit::sgnpow(sin(a), 0.82) * (w + out), y, -0.008 + kit::sgnpow(c, 0.82) * ((if c > 0.0 { f } else { b }) + out))
}
// The angle at which that cloth reaches x, and its depth in front there.
fn shell_turn(table, y, x) { let w = interp(y, table.map(|r| r[0]), table.map(|r| r[1])); degrees(asin(kit::sgnpow(clamp(x / w, -1.0, 1.0), 1.0 / 0.82))) }
fn shell_front(table, x, y) {
    let ys = table.map(|r| r[0]); let w = interp(y, ys, table.map(|r| r[1])); let f = interp(y, ys, table.map(|r| r[2]));
    -0.008 + f * (1.0 - clamp(abs(x) / w, 0.0, 1.0) ** 2.44) ** 0.41
}
