// Idris: the old captain of a felucca, tall and lean, in a pale striped robe with a white wound turban,
// an indigo scarf and three turns of rope across his body.
// Fitted to docs/campaign/reference/idris-*.png on the shared skeleton. Named parts: "rig|paint".
import "kit" as kit;
import "body" as body;

const TITLE = "Idris";
const EXPECT = #{ height: [1.75, 1.9] };
const SKIN = 0xa0674c;
const SHADE = 0x5c3426;

// Functions, not constants: `kit` calls back into these, and there `global` would mean its own.
fn blue() { [0xb6cad9, 0xa8c0d3, 0xc1d4e0, 0x9db6cc] }
fn dusk() { 0x7690b0 }
fn table() { [[0.10, 0.246, 0.211, 0.200], [0.30, 0.232, 0.208, 0.188], [0.55, 0.214, 0.200, 0.172], [0.67, 0.205, 0.189, 0.163], [0.80, 0.196, 0.170, 0.154], [0.98, 0.185, 0.145, 0.142], [1.05, 0.181, 0.138, 0.138], [1.15, 0.180, 0.136, 0.138],
    [1.25, 0.187, 0.134, 0.144], [1.34, 0.199, 0.122, 0.148], [1.40, 0.206, 0.102, 0.145], [1.436, 0.200, 0.080, 0.131], [1.470, 0.158, 0.062, 0.112], [1.500, 0.082, 0.048, 0.088]] }
fn robe(y, deg, out) { body::shell(table(), y, deg, out) }
fn front(x, y) { body::shell_front(table(), x, y) }
// The same surface, `out` away from the cloth itself: on the slope of the shoulder that is upward.
fn on_robe(y, deg, out) {
    let side = robe(y, deg + 2.0, 0.0) - robe(y, deg - 2.0, 0.0); let up = robe(y + 0.004, deg, 0.0) - robe(y - 0.004, deg, 0.0);
    robe(y, deg, 0.0) + normalize(cross(side, up)) * out
}
// Cotton washed many times: long upright planes, some fair, some deeper.
fn cotton(m, seed) {
    let list = blue().map(|c| hx(c)); let s = hx(dusk());
    m.paint_by(|c, n| { let fold = floor(degrees(atan2(c.x, c.z + 0.008)) / 18.0 + 0.5); let r = kit::hash3(vec3(fold, floor(c.y / 0.34 + fold * 0.37), 0.5), seed);
        let b = list[min(floor(r * list.len()).to_int(), list.len() - 1)]; let l = clamp(0.86 + 0.30 * n.y + (kit::hash3(c, seed + 3.0) - 0.5) * 0.30, 0.0, 1.0); kit::range(0, 3).map(|k| lerp(s[k], b[k], l)) })
}

fn gown() {
    let parts = []; let turn = kit::range(0, 20).map(|k| k * 18.0);
    // In front the cloth clears the standing knee, and its rows lie closer there, where a step bends it.
    // Each upright fold starts below the hips and deepens toward the hem; at the throat the edge dips under the scarf.
    let ring = |y| turn.map(|d| robe(y, d, 0.030 * smoothstep(1.0, 0.10, y) * (kit::hash3(vec3(d, 1.0, 0.3), 4.0) - 0.5))
        - vec3(0, 0.080 * smoothstep(1.44, 1.50, y) * fmax(0.0, cos(radians(d))) ** 2, 0));
    let low = [0.10, 0.20, 0.30, 0.39, 0.47, 0.55, 0.63, 0.73, 0.86, 0.99, 1.05].map(|y| ring.call(y));
    parts.push(cotton(kit::skin(low, true, false, 0xffffff), 1.0).named("skirt|stripe"));
    let high = [1.05, 1.14, 1.23, 1.32, 1.39, 1.436, 1.470, 1.486].map(|y| ring.call(y));
    parts.push(cotton(kit::skin(high, true, false, 0xffffff), 1.0).named("trunk|stripe"));
    // The same cloth seen from inside, for a robe that a step lifts. It has no thickness, so both sides swing as one.
    parts.push(kit::facets(kit::plait(low.extract(0, 3), true, true, 0xffffff, true), 0x5b7ba3, 0.25, 2.0).named("skirt|cloth"));
    // The neck opens in front: a placket, its dark slit and two buttons.
    let line = |x, out| [1.236, 1.30, 1.38].map(|y| vec3(x, y, front(x, y) + out)); let ahead = [[0, 0, 1], [0, 0, 1], [0, 0, 1]];
    parts.push(kit::facets(kit::strap(line.call(0.012, -0.001), ahead, 0.034, 0.004, false, 0xffffff), 0xb4cbde, 0.12, 3.0).named("trunk|cloth"));
    parts.push(kit::strap(line.call(-0.004, 0.002), ahead, 0.0045, 0.002, false, 0x2c4064).named("trunk|cloth"));
    for y in [1.262, 1.318] { let z = front(0.014, y); parts.push(body::bar([[0.014, y, z], [0.014, y, z + 0.006]], [0.0062, 0.0055], 6, [0, 1, 0], 0x56708f).named("trunk|metal")); }
    parts
}

fn sleeves() {
    let size = |t| [interp(t, [0.0, 0.17, 0.35, 1.0, 1.5, 1.97], [0.018, 0.060, 0.067, 0.068, 0.074, 0.082]), interp(t, [0.0, 0.17, 0.35, 1.0, 1.5, 1.97], [0.045, 0.071, 0.074, 0.072, 0.074, 0.079])];
    let ring = |t, fold| { let s = size.call(t); kit::range(0, 8).map(|k| { let a = k * PI() / 4.0; let j = (kit::hash3(vec3(sin(a), fold * 0.41, cos(a)), 7.0) - 0.5) * fmin(0.014, t * 0.1);
        body::arm(t + j * 2.0, a, s[0] + j, s[1] + j) }) };
    // Fine white stripes run round the sleeve: every pair of rings but the wide ones between them.
    let rings = [ring.call(0.0, 0.0)]; let cloth = []; let lines = [];
    for k in 0..7 { let t = 0.15 + k * 0.245; rings.push(ring.call(t - 0.010, k + 1.0)); rings.push(ring.call(t + 0.010, k + 1.0)); }
    rings.push(ring.call(1.97, 9.0));
    for i in 0..rings.len() - 1 { let m = kit::skin([rings[i], rings[i + 1]], true, true, 0xffffff); if i % 2 == 1 && i < rings.len() - 2 { lines.push(m); } else { cloth.push(m); } }
    let parts = kit::both(kit::patchwork(join(cloth), blue(), dusk(), 0.40, 31.0), "arm*|stripe");
    parts += kit::both(join(lines).paint(0xe6ecf0), "arm*|stripe");
    let lining = kit::skin([rings[rings.len() - 1], body::arm_ring(1.955, 0.074, 0.071, 8), body::arm_ring(1.80, 0.056, 0.056, 8), body::arm_ring(1.68, 0.0005, 0.0005, 8)], true, true, 0xffffff);
    parts += kit::both(kit::facets(lining, 0x4a678f, 0.2, 32.0), "arm*|cloth");
    let fore = kit::braid(4, 7, true, 0xffffff, |k, a| body::arm([1.70, 1.82, 1.93, 2.00][k], a, [0.030, 0.029, 0.026, 0.023][k], [0.036, 0.034, 0.030, 0.026][k]));
    parts + kit::both(kit::formed(fore, global::SKIN, global::SHADE, 0.2, 33.0), "arm*|skin")
}
fn hands() {
    let m = body::hand(0.95, 1.02).rotate("y", -38.0).rotate("z", 24.0).move(body::wrist() + vec3(0.010, -0.016, 0.0));
    kit::both(kit::formed(m, global::SKIN, global::SHADE, 0.22, 41.0), "hand*|skin")
}

// ---------- Scarf and rope ----------

fn indigo(m, seed) { kit::formed(m, 0x5f6c94, 0x2f3a60, 0.34, seed) }

fn scarf() {
    // One loose loop: folds over folds, high behind the neck, a deep bow in front. Rows: height and reach in front, at the side, behind.
    let folds = [[1.400, 0.076, 1.455, 0.068, 1.465, 0.076], [1.458, 0.100, 1.540, 0.080, 1.553, 0.074], [1.450, 0.124, 1.538, 0.094, 1.548, 0.092], [1.424, 0.126, 1.518, 0.100, 1.530, 0.096], [1.418, 0.144, 1.514, 0.116, 1.524, 0.110],
        [1.392, 0.140, 1.496, 0.118, 1.506, 0.112], [1.384, 0.154, 1.490, 0.134, 1.500, 0.124], [1.350, 0.142, 1.464, 0.146, 1.476, 0.126], [1.352, 0.112, 1.452, 0.130, 1.470, 0.100]];
    let loop_ = folds.map(|r| kit::range(0, 16).map(|k| { let a = k * PI() / 8.0; let c = cos(a); let s = sin(a); let t = abs(c) ** 1.3; let j = 0.008 * (kit::hash3(vec3(s, r[0] * 9.0, c), 3.0) - 0.5);
        vec3(kit::sgnpow(s, 0.9) * (r[3] + j), lerp(r[2], if c > 0.0 { r[0] } else { r[4] }, t) + 0.010 * s * fmax(0.0, c) + j, -0.012 + kit::sgnpow(c, 0.9) * ((if c > 0.0 { r[1] } else { r[5] }) + j)) }));
    let parts = [indigo(kit::skin(loop_, true, true, 0xffffff), 21.0).named("scarf|cloth")];
    // Two ends hang down the chest; the longer one lies over the rope.
    for q in [[-0.142, -0.060, 1.194, 0.0], [0.066, 0.146, 1.036, 0.017]] {
        let ys = [0.0, 0.27, 0.54, 0.80, 1.0].map(|t| lerp(q[2], 1.472, t));
        let rows = ys.map(|y| linspace(0, 1, 6).map(|t| { let x = lerp(q[0], q[1], t) * (1.0 - 0.30 * smoothstep(1.37, 1.47, y));
            vec3(x, y, front(x, y) + 0.013 + q[3] * smoothstep(1.18, 1.30, y) + 0.005 * sin(t * 13.0 + q[2])) }));
        let end = kit::sheet(rows, 0.007, false, 0xffffff, 0xffffff);
        parts.push(indigo(end.out, 22.0 + q[2]).named("trunk|cloth"));
        let fringe = []; for k in 0..7 { let x = lerp(q[0], q[1], (k + 0.5) / 7.0); let z = front(x, q[2]) + 0.012;
            fringe.push(body::bar([[x, q[2] + 0.004, z], [x + 0.004 * sin(k * 2.3), q[2] - 0.044, z + 0.002]], [0.0052, 0.0038], 3, [0, 0, 1], 0xffffff)); }
        parts.push(kit::facets(join(fringe), 0x3a4a7c, 0.4, 24.0).named("trunk|cloth"));
    }
    parts
}

// A smooth line through points given as [angle, height].
fn flow(p, n) {
    let last = p.len() - 1;
    kit::range(0, n + 1).map(|i| { let u = i * 1.0 * last / n; let k = min(floor(u).to_int(), last - 1); let t = u - k; let a = p[max(k - 1, 0)]; let b = p[k]; let c = p[k + 1]; let d = p[min(k + 2, last)];
        kit::range(0, 2).map(|q| 0.5 * (2.0 * b[q] + (c[q] - a[q]) * t + (2.0 * a[q] - 5.0 * b[q] + 4.0 * c[q] - d[q]) * t * t + (3.0 * b[q] - a[q] - 3.0 * c[q] + d[q]) * t * t * t)) })
}
// Three turns of rope from the left shoulder to the right hip and up the back: close on the chest, apart at the hip.
fn rope() {
    // Each place of the first turn and of the last: x and height. The shoulder is the same before and behind.
    let shoulder = [[0.133, 1.473, 0.169, 1.452], [0.130, 1.455, 0.163, 1.432]];
    let ahead = shoulder + [[0.117, 1.423, 0.146, 1.385], [0.066, 1.352, 0.066, 1.254], [0.0, 1.238, 0.0, 1.134], [-0.060, 1.145, -0.060, 1.036], [-0.118, 1.078, -0.118, 0.952], [-0.160, 1.040, -0.160, 0.906]];
    let behind = [[-0.150, 1.062, -0.150, 0.930], [-0.080, 1.144, -0.080, 1.034], [0.0, 1.246, 0.0, 1.144], [0.060, 1.346, 0.060, 1.248], [0.117, 1.423, 0.146, 1.385], shoulder[1], shoulder[0]];
    let light = []; let dark = [];
    for s in 0..3 {
        let at = |p| { let t = s / 2.0; let y = lerp(p[1], p[3], t); [body::shell_turn(table(), y, lerp(p[0], p[2], t)), y] }; let top = lerp(1.4795, 1.4627, s / 2.0);
        let line = [[90.0, top]] + ahead.map(|p| at.call(p)) + [[-90.0, lerp(1.022, 0.884, s / 2.0)]] + behind.map(|p| { let q = at.call(p); [-180.0 - q[0], q[1]] }) + [[-270.0, top]];
        let path = flow(line, 120); let run = [0.0];
        for i in 1..path.len() { run.push(run[i - 1] + length(robe(path[i][1], path[i][0], 0.0) - robe(path[i - 1][1], path[i - 1][0], 0.0))); }
        let turns = path.map(|p| p[0]); let heights = path.map(|p| p[1]); let whole = run[120];
        let place = |far, out| { let f = (far + whole) % whole; on_robe(interp(f, run, heights), interp(f, run, turns), out) };
        // Flat on top and laid aslant: broad fair bands with narrow dark ones between them, closest together over the shoulder.
        let n = 52; let v = []; let bands = [[], []];
        for i in 0..=n { let t = (i + 0.24 * (i % 2)) / n; let far = whole * (t - 0.035 * sin(2.0 * PI() * t));
            for q in [[-1.0, 0.0], [-0.55, 0.013], [0.55, 0.013], [1.0, 0.0]] { let f = far + q[0] * 0.012; let p = place.call(f, 0.0); let up = normalize(place.call(f, 0.01) - p);
                v.push(p + up * q[1] + normalize(cross(up, place.call(f + 0.01, 0.0) - place.call(f - 0.01, 0.0))) * (0.012 * q[0])); } }
        for i in 0..n { for k in 0..3 { let q = i * 4 + k; bands[i % 2].push([q + 5, q + 1, q]); bands[i % 2].push([q + 4, q + 5, q]); } }
        light.push(mesh(v, bands[0], 0xffffff)); dark.push(mesh(v, bands[1], 0xffffff));
    }
    [join(light).paint(0xcac3a8).named("trunk|cloth"), join(dark).paint(0xaaa388).named("trunk|cloth")]
}

// ---------- Legs ----------

// A bare foot: rows of place, half width and height; angle 0 is its ridge, 90 the outer side.
fn foot() { [[-0.070, 0.014, 0.046], [-0.060, 0.027, 0.074], [-0.036, 0.032, 0.098], [0.0, 0.033, 0.100], [0.034, 0.035, 0.084], [0.070, 0.041, 0.063], [0.106, 0.045, 0.047], [0.128, 0.043, 0.036]] }
fn over_foot(z, deg, out) {
    let a = radians(deg); let at = foot().map(|r| r[0]);
    vec3(sin(a) * (interp(z, at, foot().map(|r| r[1])) + out) + 0.004, 0.018 + fmax(0.0, cos(a)) ** 0.8 * (interp(z, at, foot().map(|r| r[2])) - 0.018 + out), z)
}

fn legs() {
    let rows = [[0.36, 0.050, 0.056, -0.010], [0.22, 0.038, 0.044, -0.014], [0.125, 0.030, 0.036, -0.014], [0.060, 0.032, 0.040, -0.012]];
    let shin = kit::braid(rows.len(), 8, true, 0xffffff, |k, a| { let r = rows[k]; vec3(0.101 + sin(a) * r[1], r[0], r[3] + cos(a) * r[2]) });
    let parts = kit::both(kit::formed(shin, global::SKIN, global::SHADE, 0.3, 51.0), "leg*|skin");
    let put = |m| m.rotate("y", 7.0).move(0.102, 0, -0.012);
    let rings = foot().map(|r| [90.0, 60.0, 30.0, 0.0, -30.0, -60.0, -90.0].map(|d| over_foot(r[0], d, 0.0)));
    let bare = [kit::skin(rings, false, false, 0xffffff), kit::lid(rings[0], [0, 0, -0.004], true, 0xffffff), kit::lid(rings[7], [0, 0, 0.002], false, 0xffffff)];
    for t in [[-0.027, 0.172, 0.0140], [-0.003, 0.172, 0.0105], [0.0145, 0.163, 0.0098], [0.030, 0.151, 0.0092], [0.0435, 0.136, 0.0086]] {
        let b = t[1] - 0.056; bare.push(body::bar([[t[0], 0.030, b], [t[0], 0.018 + t[2] * 1.15, b + 0.030], [t[0], 0.018 + t[2] * 0.95, t[1]]], [t[2], t[2] * 1.05, t[2] * 0.85], 5, [0, 1, 0], 0xffffff));
    }
    parts += kit::both(kit::formed(put.call(join(bare)), global::SKIN, global::SHADE, 0.3, 52.0), "foot*|skin");
    let line = [[0.0, -0.084], [0.028, -0.076], [0.038, -0.045], [0.040, 0.010], [0.049, 0.070], [0.055, 0.115], [0.050, 0.150], [0.034, 0.172], [0.006, 0.187], [-0.022, 0.189], [-0.042, 0.170], [-0.046, 0.120], [-0.039, 0.060], [-0.036, 0.0], [-0.036, -0.045], [-0.024, -0.076]];
    let low = line.map(|p| vec3(p[0], 0.0, p[1])); let high = line.map(|p| vec3(p[0], 0.019, p[1]));
    let sole = join([kit::skin([low, high], true, true, 0xffffff), kit::lid(low, [0, 0, 0], false, 0xffffff), kit::lid(high, [0, 0, 0], true, 0xffffff)]);
    parts += kit::both(kit::facets(put.call(sole), 0x4e342a, 0.25, 53.0), "foot*|leather");
    // Two broad straps cross on the instep, a third holds the heel.
    let belts = [];
    for q in [[0.096, 0.060, 0.030], [0.030, 0.078, 0.026]] {
        let ds = [92.0, 52.0, 18.0, -18.0, -52.0, -92.0];
        belts.push(kit::strap(ds.map(|d| over_foot(lerp(q[0], q[1], (92.0 - d) / 184.0), d, 0.0015)), ds.map(|d| vec3(sin(radians(d)), 0.05 + cos(radians(d)), 0)), q[2], 0.004, false, 0xffffff));
    }
    let heel = [[0.038, 0.030, 0.034], [0.034, 0.057, -0.026], [0.018, 0.062, -0.064], [-0.010, 0.062, -0.064], [-0.027, 0.057, -0.026], [-0.032, 0.030, 0.034]];
    belts.push(kit::strap(heel, heel.map(|p| vec3(p[0] - 0.004, 0.0, p[2] * 0.6)), 0.016, 0.004, false, 0xffffff));
    parts + kit::both(kit::formed(put.call(join(belts)), 0x64463a, 0x2f1e1b, 0.5, 54.0), "foot*|leather")
}

// ---------- Head ----------

fn head() {
    // Leaner than Kamal: hollow cheeks under high bones, a narrow jaw, a strong straight nose.
    let moves = #{ C2: [0, 1664, 129], C3: [0, 1648, 124], C4: [0, 1624, 139], C5: [0, 1602, 151], C6: [0, 1590, 146], C7: [0, 1586, 129], D1: [12, 1667, 128], D2: [47, 1672, 110], N2: [7, 1624, 136], N3: [11, 1602, 146], N4: [10, 1591, 143], N5: [20, 1610, 116.5], N6: [24, 1598, 116], N7: [20, 1589, 117],
        N8: [9, 1586, 127.5], N9: [18, 1625, 113], K1: [29, 1626, 110], K2: [47, 1622, 102], K3: [65, 1629, 78], K5: [31, 1599, 108], K6: [46, 1596, 87], K7: [42, 1560, 80],
        C8: [0, 1570, 129], C9: [0, 1561, 124], C10: [0, 1553, 124], C11: [0, 1543, 116], C12: [0, 1530, 121], C13: [0, 1508, 114], C14: [0, 1504, 66], M1: [14, 1561.8, 119], M2: [31, 1563, 104], M3: [10, 1572, 128], M4: [11, 1553, 122], M5: [25, 1544, 109],
        J1: [20, 1529, 116], J2: [20, 1510, 109], J3: [40, 1526, 78], J4: [59, 1558, 26], J5: [69, 1590, 14], J7: [61, 1594, 52], U1: [22, 1504, 60], U2: [42, 1520, 38], U3: [55, 1546, -2], C16: [0, 1392, 60], W1: [32, 1395, 50], W2: [54, 1405, 20] };
    let half = body::half_head(moves, |p| p); half = half.excise_faces(half.face_indices_facing([0.0, 0.88, -0.48], 52.0)); // no crown: the turban covers it
    let parts = [kit::sculpted(join([half, half.mirror_x()]), 0xffffff, 0xa08484, 0.14, 80.0).named("head|face")];
    parts += kit::both(kit::formed(ear(), global::SKIN, global::SHADE, 0.2, 81.0), "head|skin");
    parts + beard() + turban()
}

// What the turban leaves free of the left ear: its rim, hollow and lobe.
fn ear() {
    let ring = |x, k| [[20, 1628], [17, 1611], [14, 1596], [5, 1591], [-7, 1600], [-19, 1616], [-23, 1634], [0, 1646]].map(|p| vec3(x + 0.012 * clamp((10.0 - p[0]) / 30.0, 0.0, 1.0), 1.618 + (p[1] * 0.001 - 1.618) * k, p[0] * 0.001 * k));
    let rim = ring.call(0.079, 1.0); join([kit::skin([ring.call(0.063, 0.8), rim], true, false, 0xffffff), kit::lid(rim, [-0.012, -0.002, 0.004], false, 0xffffff)])
}

// Short and white: a thatch along the jaw from ear to ear, closed over the lip, the mouth left free.
fn beard() {
    let at = #{ a0: [0, 1590, 137], a1: [16, 1593, 128], a2: [32, 1583, 112], a3: [44, 1566, 95], b0: [0, 1580, 139.5], b1: [16, 1579, 134], b2: [32, 1569, 118], c0: [0, 1573, 135.5], c1: [15, 1570, 130], c2: [32, 1560, 112], d0: [0, 1567, 118], d1: [15, 1564, 112], d2: [32, 1555, 98],
        e1: [74, 1646, 36], e2: [70, 1607, 50], e3: [57, 1583, 78], e4: [35, 1553, 108], e5: [26, 1543, 118], e6: [13, 1540, 124], e7: [0, 1546, 126],
        f1: [78, 1644, 22], f2: [78, 1592, 36], f3: [70, 1562, 64], f4: [55, 1542, 95], f5: [35, 1527, 120], f6: [16, 1518, 123], f7: [0, 1521, 126],
        g1: [77, 1606, 10], g2: [75, 1566, 20], g3: [66, 1526, 44], g4: [55, 1504, 72], g5: [38, 1503, 102], g6: [19, 1494, 109], g7: [0, 1500, 113],
        h1: [62, 1606, 8], h2: [58, 1564, 18], h3: [45, 1538, 42], h4: [32, 1520, 68], h5: [15, 1508, 90], h7: [0, 1505, 96],
        i1: [68, 1628, 32], i2: [58, 1605, 50], i3: [44, 1580, 76], i4: [28, 1552, 98], i5: [20, 1541, 106], i7: [0, 1543, 112] };
    let lines = ["a0 a1 b1 b0", "a1 a2 b2 b1", "a2 a3 b2", "b0 b1 c1 c0", "b1 b2 c2 c1", "b2 a3 e4 c2", "c0 c1 d1 d0", "c1 c2 d2 d1",
        "e1 e2 f1", "e2 f2 f1", "e2 e3 f3 f2", "e3 a3 f4 f3", "a3 e4 f4", "e4 e5 f5 f4", "e5 e6 f6 f5", "e6 e7 f7 f6",
        "f1 f2 g1", "f2 g2 g1", "f2 f3 g3 g2", "f3 f4 g3", "f4 g4 g3", "f4 f5 g5 g4", "f5 f6 g6 g5", "f6 f7 g7 g6"];
    let half = kit::planes(at, lines, |p| p);
    // The thatch has thickness: its edges run back to the skin above and under the jaw.
    let edge = |a, b, flip| { let get = |n| { let p = at[n]; vec3(p[0], p[1], p[2]) * 0.001 }; kit::skin([a.map(|n| get.call(n)), b.map(|n| get.call(n))], false, flip, 0xffffff) };
    let under = edge.call(["g7", "g6", "g5", "g4", "g3", "g2", "g1"], ["h7", "h7", "h5", "h4", "h3", "h2", "h1"], true);
    let over = join([edge.call(["e7", "e6", "e5", "e4"], ["i7", "i5", "i5", "i4"], false), edge.call(["a3", "e3", "e2", "e1"], ["i3", "i3", "i2", "i1"], false), edge.call(["a0", "a1", "a2", "a3"], ["d0", "d1", "d2", "i3"], false),
        edge.call(["c2", "e4"], ["d2", "d2"], true)]); // the corner of the mouth, seen from the lips
    let all = join([half, under, over]);
    [kit::formed(join([all, all.mirror_x()]), 0xf0edea, 0x7c7e90, 0.55, 83.0).named("head|hair")]
}

// A point of the turban in the direction `d`, `k` of the way out.
fn wrapped(d, k) { vec3(0, 1.700, 0.004) + vec3(d.x * 0.134, d.y * 0.135, d.z * 0.136) * k }
fn toward(deg, lift) { let a = radians(deg); let l = radians(lift); vec3(sin(a) * cos(l), sin(l), cos(a) * cos(l)) }
// Where the two layers begin, by the angle round the head: the upper one rises from the right ear over the brow to the left.
fn rise(deg) { let d = (deg + 360.0) % 360.0; interp(d, [0, 25, 50, 80, 110, 145, 180, 215, 245, 270, 295, 315, 335, 360], [9, 21, 36, 48, 42, 15, -15, -44, -55, -43, -27, -17, -7, 9]) }
fn fall(deg) { interp(deg, [-15, 0, 25, 45, 65, 90, 115, 145, 180, 215, 240], [6, 9, -7, -17, -27, -44, -58, -55, -53, -53, -52]) }

// The turban: one layer of folds wound from right to left over another wound from left to right.
fn turban() {
    let parts = [];
    // Rows of a layer: how far up its folds, how far out, whether it is a crease. Each fold climbs steeply from the crease
    // below it and leans back to the next; the first row turns the lip in to the skin.
    let steps = |folds| { let r = [[0.0, 0.59, false], [0.0, 0.86, false]]; for f in 0..folds { if f > 0 { r.push([f * 1.0 / folds, 0.945, true]); } r.push([(f + 0.27) / folds, 1.003, false]); r.push([(f + 0.70) / folds, 1.010, false]); } r };
    // Where folds lie close together their creases are shallow: a steep one would turn away from the eye and print a dark line.
    let out = |s, deep| lerp(1.010, s[1], if s[2] { fmin(deep, 1.0) } else { 1.0 }); let lip = |s| if s[1] < 0.6 { 2.5 } else { 0.0 };
    // The lower layer dives under the upper one early, so that its outline stays hidden from afar.
    let lower = steps.call(3); lower[lower.len() - 1][1] = 0.95; lower.push([1.0, 0.78, false]);
    let under = lower.map(|s| [0.0, 12.0, 28.0, 48.0, 70.0, 92.0, 115.0, 145.0, 175.0, 205.0, 232.0].map(|d| wrapped(toward(d, lerp(fall(d), rise(d) + 4.0, s[0]) + lip.call(s)), out.call(s, (rise(d) - fall(d)) / 50.0) * lerp(0.87, 0.965, smoothstep(0.0, 28.0, d)))));
    parts.push(kit::skin(under, false, false, 0xffffff));
    // The upper folds close round a knot at the back of the crown.
    let knot = normalize(vec3(0.06, 0.78, -0.62)); let higher = steps.call(5); higher.push([1.0, 0.95, false]);
    let upper = higher.map(|s| kit::range(0, 18).map(|k| { let a = toward(k * 20.0, rise(k * 20.0) + lip.call(s)); let w = acos(dot(a, knot)); let e = s[0] * 0.80; wrapped((a * sin((1.0 - e) * w) + knot * sin(e * w)) * (1.0 / sin(w)), out.call(s, (w * (1.0 - 0.8 * s[0])) ** 2 / 2.6)) }));
    for k in 2..12 { upper[1][k] = wrapped(toward(k * 20.0, rise(k * 20.0)), 0.92); } // on the lower layer the lip lies flat
    parts.push(kit::skin(upper, true, false, 0xffffff)); parts.push(kit::lid(upper[upper.len() - 1], knot * 0.012, false, 0xffffff));
    [kit::formed(join(parts), 0xf4f2ec, 0x868da6, 0.16, 84.0).named("head|cloth")]
}

fn build() { kit::all([gown(), sleeves(), hands(), scarf(), rope(), legs(), head()]) }
