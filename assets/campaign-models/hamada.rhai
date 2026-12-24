// Hamada: the young waiter of the café, in a white shirt with rolled sleeves, a burgundy waistcoat and a short apron,
// a striped towel over his left shoulder and a brass tray of tea on his left hand.
// Fitted to docs/campaign/reference/hamada-*.png and townspeople-props.png on the shared skeleton, apron and trousers to
// the flat pictures in reference/views/hamada (numbers in its parts.json). Named parts: "rig|paint".
import "kit" as kit;
import "body" as body;

const TITLE = "Hamada";
const EXPECT = #{ height: [1.74, 1.86] };
const SKIN = 0xd08e5a;
const SKIN_SHADE = 0x8c5032;
const WINE = 0x552829;         // the waistcoat where it meets the light
const WINE_SHADE = 0x2b1517;
const APRON = 0x8e3335;
const APRON_SHADE = 0x501b21;
const LINEN = 0xf0eff0;        // the shirt
const LINEN_SHADE = 0x9aa3c4;
const BLACK = 0x4b4139;        // trousers: black cloth that leans to brown
const BLACK_SHADE = 0x251f1c;

// Waistcoat sections: y, half width, depth in front, depth behind. Above 1.46 the rounds climb the shoulders to the neck.
// Functions, not constants: `kit` calls back into these, and there `global` would mean its own.
fn table() { [[0.62, 0.229, 0.188, 0.146], [0.70, 0.2225, 0.184, 0.1435], [0.77, 0.2145, 0.179, 0.142], [0.84, 0.206, 0.175, 0.141], [0.90, 0.195, 0.165, 0.1395], [0.93, 0.182, 0.150, 0.138], [0.98, 0.178, 0.146, 0.137], [1.05, 0.171, 0.141, 0.130], [1.12, 0.170, 0.140, 0.130], [1.20, 0.179, 0.143, 0.140], [1.29, 0.188, 0.139, 0.150],
    [1.36, 0.192, 0.122, 0.153], [1.41, 0.192, 0.102, 0.148], [1.44, 0.188, 0.086, 0.138], [1.463, 0.174, 0.072, 0.124], [1.482, 0.134, 0.060, 0.110], [1.500, 0.092, 0.050, 0.096]] }
fn cloth(y, deg, out) { body::shell(table(), y, deg, out) }
fn front(x, y) { body::shell_front(table(), x, y) }
// Half the opening of the neck at each height.
fn opening(y) { interp(y, [1.285, 1.330, 1.413, 1.490, 1.500], [0.0, 0.028, 0.064, 0.088, 0.092]) }

fn waistcoat() {
    let parts = [];
    let ys = [0.98, 1.04, 1.11, 1.18, 1.23, 1.285, 1.33, 1.38, 1.42, 1.448, 1.463, 1.482, 1.500];
    // The armholes: how far each panel reaches toward the side, by height.
    let before = |y| interp(y, [1.23, 1.285, 1.33, 1.38, 1.42, 1.448, 1.463], [90.0, 66.0, 61.0, 62.0, 66.0, 77.0, 90.0]);
    let behind = |y| interp(y, [1.23, 1.285, 1.33, 1.38, 1.42, 1.448, 1.463], [90.0, 108.0, 114.0, 113.0, 109.0, 101.0, 90.0]);
    let back = kit::sheet(ys.map(|y| linspace(behind.call(y), 360.0 - behind.call(y), 9).map(|d| cloth(y, d, 0.0))), 0.007, false, 0xffffff, 0xffffff);
    // Each front ends below in a point; the left one laps over the right.
    let side = |s, edge, lap| ys.map(|y| { let from = body::shell_turn(table(), y, if y > 1.285 { opening(y) } else { edge }); let to = before.call(y);
        let row = linspace(0, 1, 6).map(|t| { let p = cloth(y, lerp(from, to, t), lap * (1.0 - t));
            if y < 1.0 { p.y = interp(p.x, [edge, 0.050, 0.178], [0.990, 0.930, 0.980]); } vec3(p.x * s, p.y, p.z) }); if s < 0.0 { row.reverse(); } row });
    let left = kit::sheet(side.call(1.0, -0.012, 0.005), 0.007, false, 0xffffff, 0xffffff);
    let right = kit::sheet(side.call(-1.0, -0.004, 0.0), 0.007, false, 0xffffff, 0xffffff);
    parts.push(kit::formed(join([back.face, left.face, right.face]), global::WINE, global::WINE_SHADE, 0.36, 1.0).named("trunk|cloth"));
    parts.push(kit::facets(join([back.rim, left.rim, right.rim]), 0x401e1e, 0.0, 2.0).named("trunk|cloth"));
    for y in [1.257, 1.178, 1.100, 1.022] { parts.push(cylinder(0.0095, 0.008, 8, 0x2e1a1a).rotate("x", 90.0).move(0.006, y, front(0.006, y) + 0.006).named("trunk|metal")); }
    for s in [1.0, -1.0] {
        let path = [[0.074, 1.047], [0.112, 1.062], [0.150, 1.078]].map(|p| vec3(p[0] * s, p[1], front(p[0], p[1]) - 0.001));
        parts.push(kit::formed(kit::strap(path, [[0.3 * s, 0, 1], [0.5 * s, 0, 1], [0.8 * s, 0, 1]], 0.019, 0.005, false, 0xffffff), 0x743c3a, 0x3e1c1f, 0.1, 5.0 + s).named("trunk|cloth"));
    }
    parts
}

fn shirt() {
    let parts = [];
    // The fronts close at 1.394 and stand open above, the left over the right; the waistcoat covers their outer edges.
    let half = |s, over| [1.262, 1.31, 1.355, 1.394, 1.428, 1.457, 1.485].map(|y| { let from = interp(y, [1.394, 1.457, 1.485], [0.0, 0.047, 0.062]) - over;
        let row = linspace(0, 1, 5).map(|t| { let x = lerp(from, fmax(opening(y), from) + 0.014, t); vec3(x * s, y, front(x, y) - 0.007 + 0.6 * over * (1.0 - t)) }); if s < 0.0 { row.reverse(); } row });
    let over = half.call(1.0, 0.007); let edge = over.map(|r| r[0]);
    let hem = kit::skin([edge.map(|p| p - vec3(0, 0, 0.012)), edge], false, true, 0xffffff);
    // Its shoulders fill the armholes, where the sleeves are set in.
    let yoke = kit::skin([1.215, 1.29, 1.36, 1.42, 1.468].map(|y| linspace(48.0, 132.0, 5).map(|d| cloth(y, d, -0.005))), false, false, 0xffffff);
    let all = join([kit::skin(over, false, false, 0xffffff), kit::skin(half.call(-1.0, 0.0), false, false, 0xffffff), hem, yoke, yoke.mirror_x()]);
    parts.push(kit::formed(all, global::LINEN, global::LINEN_SHADE, 0.24, 11.0).named("trunk|cloth"));
    // The throat, where the shirt stands open.
    let throat = [[1.372, 0.040, 0.014], [1.415, 0.056, 0.022], [1.450, 0.062, 0.034], [1.480, 0.060, 0.046]].map(|r| linspace(-1, 1, 5).map(|t| vec3(t * r[1], r[0] - 0.012 * (1.0 - abs(t)), front(0.0, 1.39) - r[2] - 0.040 * t * t)));
    parts.push(kit::formed(kit::skin(throat, false, false, 0xffffff), global::SKIN, global::SKIN_SHADE, 0.2, 13.0).named("trunk|skin"));
    // The collar: crest round the neck, leaves falling to two points.
    let crest = [[0, 1.546, -0.088], [0.044, 1.544, -0.076], [0.072, 1.538, -0.030], [0.071, 1.518, 0.020], [0.060, 1.488, 0.060], [0.046, 1.456, 0.086]];
    let fall = [[0, 1.503, -0.114], [0.061, 1.502, -0.102], [0.104, 1.508, -0.041], [0.109, 1.494, 0.040], [0.099, 1.452, 0.084], [0.078, 1.408, 0.108]];
    let whole = |r| { let a = r.extract(1).map(|p| vec3(-p[0], p[1], p[2])); a.reverse(); a + r.map(|p| vec3(p)) };
    let c = kit::sheet([whole.call(fall), whole.call(crest)], 0.005, true, 0xffffff, 0xffffff);
    parts.push(kit::formed(c.out, 0xf6f5f4, 0xa4adcb, 0.22, 14.0).named("trunk|cloth"));
    // Inside it the band closes against the neck, so a turned head shows no gap.
    let foot = [[0, 1.484, -0.066], [0.040, 1.484, -0.056], [0.058, 1.480, -0.022], [0.058, 1.470, 0.018], [0.048, 1.450, 0.044], [0.036, 1.430, 0.062]];
    parts.push(kit::facets(kit::skin([whole.call(crest), whole.call(foot)], false, true, 0xffffff), 0xb4bad2, 0.0, 15.0).named("trunk|cloth"));
    parts
}

fn arms() {
    let rows = [[-0.10, 0.004, 0.004], [0.03, 0.034, 0.053], [0.10, 0.049, 0.065], [0.29, 0.060, 0.072], [0.50, 0.061, 0.071], [0.73, 0.060, 0.067], [0.92, 0.059, 0.063], [1.06, 0.055, 0.058]];
    let m = kit::braid(rows.len(), 9, true, 0xffffff, |k, a| {
        let r = rows[k]; let j = (kit::hash3(vec3(sin(a), k * 0.41, cos(a)), 7.0) - 0.5) * 0.010; body::arm(r[0] + (if k > 3 { j * 4.0 } else { 0.0 }), a, r[1] + j, r[2] + j) });
    // The sleeve is rolled up below the elbow: a thick cuff that turns in.
    let cuff = kit::skin([[1.05, 0.050], [1.09, 0.061], [1.15, 0.064], [1.26, 0.062], [1.265, 0.051], [1.18, 0.034]].map(|r| body::arm_ring(r[0], r[1], r[1] + 0.002, 10)), true, true, 0xffffff);
    let parts = kit::both(kit::formed(join([m, cuff]), global::LINEN, global::LINEN_SHADE, 0.24, 31.0), "arm*|cloth");
    // The bare forearm: full below the elbow, narrow at the wrist, its end sunk into the hand.
    let bare = kit::braid(7, 9, true, 0xffffff, |k, a| { let r = [[1.16, 0.040, 0.042], [1.29, 0.046, 0.047], [1.48, 0.045, 0.044], [1.68, 0.035, 0.036], [1.86, 0.027, 0.028], [1.98, 0.0240, 0.0250], [2.07, 0.012, 0.014]][k];
        body::arm(r[0], a, r[1], r[2]) + vec3(0.004, 0.002, 0.0) * smoothstep(1.2, 1.4, r[0]) * smoothstep(1.8, 1.5, r[0]) });
    parts += kit::both(kit::formed(bare, global::SKIN, global::SKIN_SHADE, 0.22, 32.0), "arm*|skin");
    // The left hand lies flat under the tray, the right one hangs relaxed.
    let hand = |curl| kit::formed(body::hand(curl, 1.0).rotate("y", -38.0).rotate("z", 24.0).move(body::wrist() + vec3(0.010, -0.016, 0.0)), global::SKIN, global::SKIN_SHADE, 0.18, 41.0);
    parts + [hand.call(0.2).named("handL|skin"), hand.call(0.95).mirror_x().named("handR|skin")]
}

// The towel hangs folded over the left shoulder, a little askew: `f` runs across it, `q` from the ridge down to either end.
fn towel_at(f, q, s, lift) {
    let x = lerp(lerp(0.104, 0.184, f), if s > 0.0 { lerp(0.070, 0.168, f) } else { lerp(0.040, 0.142, f) }, q);
    let ridge = interp(x, [0.092, 0.134, 0.174, 0.188], [1.500, 1.482, 1.463, 1.440]);
    let y = lerp(ridge, if s > 0.0 { lerp(1.236, 1.212, f) } else { lerp(1.238, 1.262, f) }, q); let down = smoothstep(0.0, 0.14, q);
    let z = if s > 0.0 { front(x, y) } else { let b = table().map(|r| [r[0], r[1], r[3]]); -0.016 - body::shell_front(b, x, y) };
    vec3(x, y + lift * (1.0 - down), (if q == 0.0 { -0.008 } else { z }) + s * lift * down)
}
fn towel() {
    let qs = [[1.0, 1], [0.93, 1], [0.87, 1], [0.48, 1], [0.17, 1], [0.06, 1], [0.0, 1], [0.06, -1], [0.17, -1], [0.48, -1], [0.87, -1], [0.93, -1], [1.0, -1]];
    // Thin at the neck, where it slips under the collar.
    let fold = |f| 0.004 + 0.009 * smoothstep(0.0, 0.3, f);
    let row = |q, fs| fs.map(|f| towel_at(f, q[0], q[1] * 1.0, fold.call(f)));
    let parts = []; let cols = [0.0, 0.34, 0.65, 0.88, 1.0];
    for k in 0..4 { for i in 0..qs.len() - 1 {
        let bar = i == 1 || i == qs.len() - 3; let red = k % 2 == 0 || bar;
        parts.push(kit::formed(kit::skin([row.call(qs[i], [cols[k], cols[k + 1]]), row.call(qs[i + 1], [cols[k], cols[k + 1]])], false, false, 0xffffff), if red { 0xc24e46 } else { 0xeed9ae }, if red { 0x7e2a2e } else { 0xa48a72 }, 0.18, 50.0 + k));
    } }
    let edge = |f, out| qs.map(|q| towel_at(f, q[0], q[1] * 1.0, out));
    let rim = [kit::skin([edge.call(0.0, 0.001), edge.call(0.0, fold.call(0.0))], false, true, 0xffffff), kit::skin([edge.call(1.0, 0.001), edge.call(1.0, fold.call(1.0))], false, false, 0xffffff)];
    for q in [qs[0], qs[qs.len() - 1]] { rim.push(kit::skin([cols.map(|f| towel_at(f, q[0], q[1] * 1.0, 0.001)), row.call(q, cols)], false, q[1] < 0, 0xffffff)); }
    parts.push(kit::facets(join(rim), 0xc9ab86, 0.2, 55.0));
    [join(parts).named("trunk|cloth")]
}

fn apron() {
    // One sheet in front, from hip to hip, under a band tied round the waist.
    let rows = [0.637, 0.70, 0.77, 0.84, 0.90, 0.948].map(|y| linspace(-1.0, 1.0, 13).map(|t| t * interp(y, [0.64, 0.95], [90.5, 92.0])).map(|d| { let low = smoothstep(0.92, 0.64, y);
        cloth(y + 0.018 * (1.0 - cos(radians(d))) * low, d, 0.005 * low * sin(radians(d * 6.0 + 20.0)) + 0.005 * low * (kit::hash3(vec3(d * 0.1, y * 3.0, 0.4), 3.0) - 0.5) - 0.010) }));
    let s = kit::sheet(rows, 0.005, false, 0xffffff, 0xffffff);
    let parts = [kit::formed(s.out, global::APRON, global::APRON_SHADE, 0.34, 21.0).named("skirt|cloth"), kit::facets(s.inside, 0x5c1e22, 0.0, 22.0).named("skirt|cloth")];
    let turn = kit::range(0, 18).map(|k| k * 20.0);
    let band = kit::skin([[0.944, -0.012], [0.944, -0.003], [0.992, -0.004]].map(|r| turn.map(|d| cloth(r[0], d, r[1] - 0.003 * fmax(0.0, cos(radians(d)))))), true, false, 0xffffff);
    parts.push(kit::formed(band, 0x9a3636, global::APRON_SHADE, 0.2, 23.0).named("trunk|cloth"));
    parts + bow()
}
// Tied behind: a knot on the band, two loops and two tails that hang over the seat.
fn bow() {
    let back = |x, y, out| vec3(x, y, -interp(y, [0.768, 0.82, 0.86, 0.90, 0.944], [0.109, 0.120, 0.128, 0.135, 0.142]) - out);
    let knot = [[0.0195, 0.016, 0.0], [0.0195, 0.016, 0.010], [0.012, 0.010, 0.017]].map(|r| kit::range(0, 6).map(|k| { let a = (k + 0.5) * PI() / 3.0; vec3(0.001 + sin(a) * r[0], 0.955 + cos(a) * r[1], -0.141 - r[2]) }));
    let parts = [kit::formed(join([kit::skin(knot, true, false, 0xffffff), kit::lid(knot[2], [0, 0, 0], false, 0xffffff)]), 0xa84040, global::APRON_SHADE, 0.3, 24.0).named("trunk|cloth")];
    // Each ribbon by its middle line: across, up and how far off the back.
    let loops = [[[0.010, 0.956, 0.001], [0.034, 0.923, 0.012], [0.052, 0.886, 0.012], [0.045, 0.866, 0.008], [0.031, 0.867, 0.005], [0.020, 0.900, 0.004], [0.007, 0.944, 0.001]],
        [[-0.010, 0.956, 0.001], [-0.036, 0.920, 0.012], [-0.055, 0.880, 0.012], [-0.049, 0.859, 0.008], [-0.034, 0.861, 0.005], [-0.022, 0.900, 0.004], [-0.007, 0.944, 0.001]]];
    let cloth_ = [];
    for l in loops {
        let mid = vec3(0, 0, 0); for p in l { mid += vec3(p[0], p[1], 0) * (1.0 / l.len()); }
        cloth_.push(kit::strap(l.map(|p| back.call(p[0], p[1], p[2])), l.map(|p| normalize(vec3(p[0], p[1], 0) - mid) * 0.55 + vec3(0, 0, -0.85)), 0.016, 0.003, true, 0xffffff));
    }
    // The tails follow the seat closer than the loops do.
    let lay = |x, y, out| vec3(x, y, -interp(y, [0.768, 0.797, 0.835, 0.845, 0.895, 0.925, 0.944], [0.0835, 0.096, 0.1135, 0.1165, 0.1305, 0.1325, 0.142]) - out);
    for l in [[[0.006, 0.948, 0.002], [0.008, 0.925, 0.003], [0.011, 0.895, 0.004], [0.016, 0.835, 0.002], [0.0205, 0.768, 0.0]], [[-0.006, 0.948, 0.002], [-0.010, 0.925, 0.003], [-0.015, 0.895, 0.004], [-0.022, 0.845, 0.002], [-0.029, 0.797, 0.0]]] {
        cloth_.push(kit::strap(l.map(|p| lay.call(p[0], p[1], p[2])), l.map(|p| [0.1, 0.1, -1]), 0.022, 0.003, false, 0xffffff));
    }
    parts + [kit::formed(join(cloth_), 0xa84040, global::APRON_SHADE, 0.3, 25.0).named("skirt|cloth")]
}

fn legs() {
    // Read off the front and side views; every second ring is turned half a step, so its numbers are 7% larger.
    let rows = [[0.930, 0.060, 0.088, -0.020, -0.006], [0.835, 0.0881, 0.1091, -0.018, -0.0084], [0.740, 0.0910, 0.0895, -0.010, 0.0015], [0.680, 0.0927, 0.0923, -0.003, 0.0069], [0.500, 0.0755, 0.0794, -0.0005, 0.0044], [0.430, 0.0741, 0.0829, 0, -0.0078],
        [0.220, 0.063, 0.0694, 0, -0.0206], [0.180, 0.0698, 0.0682, 0, -0.0235], [0.145, 0.0615, 0.0718, -0.0005, -0.0212], [0.118, 0.0628, 0.0808, -0.0005, -0.0148], [0.097, 0.058, 0.0727, 0, -0.0173]];
    // The thigh is slimmer in front than in the side view: the shader holds the apron only 10 to 11 cm off the bone.
    // The hem hangs lower behind than over the instep.
    let hung = body::trouser(rows, 8, 5.0).map_vertices(|p| vec3(p.x, p.y + 0.10 * (p.z + 0.015) * smoothstep(0.17, 0.11, p.y), p.z));
    let parts = kit::both(kit::formed(hung, global::BLACK, global::BLACK_SHADE, 0.6, 61.0), "leg*|cloth");
    let ring = |y, w, f, b| kit::range(0, 14).map(|k| { let a = k * PI() / 7.0; let c = cos(a); vec3(kit::sgnpow(sin(a), 0.85) * w, y, kit::sgnpow(c, 0.85) * (if c > 0.0 { f } else { b })) });
    let low = ring.call(0.735, 0.050, 0.060, 0.066);
    parts.push(kit::formed(join([kit::skin([low, ring.call(0.825, 0.146, 0.100, 0.112), ring.call(0.90, 0.146, 0.116, 0.132), ring.call(0.955, 0.152, 0.114, 0.132)], true, false, 0xffffff), kit::lid(low, [0, 0, 0], true, 0xffffff)]), global::BLACK, global::BLACK_SHADE, 0.5, 62.0).named("seat|cloth"));
    // Trainers: the shared shoe on a thick pale sole.
    let s = body::shoe(0.285, false); let put = |m| m.rotate("y", 7.0).move(0.102, 0, -0.012);
    let line = [[0.000, -0.091], [0.028, -0.082], [0.040, -0.050], [0.042, 0.005], [0.048, 0.065], [0.054, 0.120], [0.050, 0.165], [0.036, 0.198], [0.006, 0.215], [-0.026, 0.198], [-0.044, 0.158], [-0.047, 0.105], [-0.042, 0.050], [-0.040, -0.040], [-0.026, -0.082]];
    let sole = [[0.0, 0.96], [0.012, 1.02], [0.031, 1.0]].map(|r| line.map(|p| vec3(p[0] * r[1], r[0] + 0.006 * smoothstep(0.12, 0.21, p[1]), p[1] * r[1])));
    let base = join([kit::skin(sole, true, true, 0xffffff), kit::lid(sole[0], [0, 0, 0], false, 0xffffff), kit::lid(sole[2], [0, 0, 0], true, 0xffffff)]);
    parts += kit::both(kit::formed(put.call(s.upper), 0x45454e, 0x201f28, 0.4, 63.0), "foot*|leather");
    parts += kit::both(kit::formed(put.call(base), 0xd6cfc4, 0x8e8a90, 0.2, 64.0), "foot*|cloth");
    let laces = [[0.080, 0.0765], [0.097, 0.0690], [0.114, 0.0630]].map(|q| kit::strap([vec3(-0.021, q[1] - 0.010, q[0]), vec3(0.002, q[1] + 0.004, q[0]), vec3(0.025, q[1] - 0.010, q[0])], [[-0.6, 1, 0], [0, 1, 0], [0.6, 1, 0]], 0.008, 0.0035, false, 0xffffff));
    parts + kit::both(put.call(join(laces)).paint(0x74747e), "foot*|cloth")
}

// ---------- Head ----------

fn head() {
    // A young, open face: fuller cheeks, a soft jaw, a broad nose and full lips.
    let moves = #{ C2: [0, 1664, 125], C4: [0, 1624, 134.5], C5: [0, 1604, 146], C6: [0, 1593.5, 142.5], N3: [10, 1604, 142], N4: [9.5, 1594.5, 139], N5: [18.5, 1611.5, 118.5], N6: [22.5, 1600.5, 116.5], N7: [19.5, 1592, 116.5],
        D1: [12, 1667, 124.5], D2: [46, 1672.5, 107], K5: [31, 1601, 111], K6: [51, 1599, 93.5], K7: [48, 1567, 87], C8: [0, 1574.5, 132.5], M3: [10, 1576, 131.5], C10: [0, 1560, 128.5], M4: [12, 1560, 126.5],
        C12: [0, 1536, 122.5], C13: [0, 1517, 115], J1: [17, 1535, 118], J2: [17, 1519, 108], J3: [42, 1538, 76], J4: [62, 1563, 25], J7: [68, 1592, 53] };
    let half = body::half_head(moves, |p| p);
    let parts = [kit::sculpted(join([half, half.mirror_x()]), 0xffffff, 0xdcc0b0, 0.10, 80.0).named("head|face")];
    // His ears stand a little away from the head.
    let ear = body::ear(1.04).map_vertices(|p| vec3(p.x + 0.25 * fmax(0.0, 0.012 - p.z), p.y - 0.004, p.z));
    parts += kit::both(ear.paint_by(|c, n| lerp3(hx(global::SKIN_SHADE), hx(global::SKIN), smoothstep(0.012, 0.024, length(vec3(0, c.y - 1.624, c.z + 0.002))) * clamp(0.75 + 0.3 * n.y, 0.4, 1.0))), "head|skin");
    // A thin moustache that follows the lip and leaves the groove under the nose free.
    let tash = #{ a0: [3, 1586.5, 129.5], a1: [16, 1590.5, 119], a2: [32, 1586, 109], a3: [44, 1580.5, 93.5], m1: [16, 1583.5, 126.5], m2: [32, 1580, 114], c0: [4.5, 1578, 132], c1: [20, 1575.5, 119], c2: [35, 1575.5, 102.5] };
    let m = kit::planes(tash, ["a0 a1 m1", "a1 a2 m2 m1", "a2 a3 m2", "a0 m1 c0", "m1 c1 c0", "m1 m2 c2 c1", "m2 a3 c2"], |p| p);
    parts.push(kit::facets(join([m, m.mirror_x()]), 0x4c3126, 0.3, 83.0).named("head|hair"));
    parts + hair()
}

// A place on the crown: `az` from the front toward the left, `el` up from the hairline, in degrees.
fn crown(az, el, out) {
    let a = radians(az); let e = radians(el); let c = cos(a); let wide = kit::sgnpow(cos(e), 0.78);
    vec3(kit::sgnpow(sin(a), 0.9) * wide * (0.082 + out), 1.692 + sin(e) * (0.094 + out), 0.018 + kit::sgnpow(c, 0.9) * wide * ((if c > 0.0 { 0.098 } else { 0.112 }) + out))
}
fn hair() {
    // The sides, clipped short: black under the curls, thinning to bare skin at the ear and the nape.
    let at = #{ a0: [67.5, 1726, 55], a1: [69.7, 1684, 53], a2: [73.3, 1662, 33], a3: [74.3, 1646, 22], b0: [74.5, 1724, 14], b1: [75.5, 1690, 14], b2: [76, 1667, 12], b3: [74, 1640, 8], c0: [78, 1714, -34], c1: [76.5, 1692, -36], c2: [75.5, 1667, -35], c3: [73.5, 1640, -32], c4: [69, 1610, -26],
        d0: [56, 1714, -79], d1: [55, 1692, -79.5], d2: [54.5, 1665, -77], d3: [52.5, 1637, -71.5], d4: [49.5, 1607, -61.5], d5: [46, 1581, -51.5], e0: [0, 1714, -93], e1: [0, 1692, -92], e2: [0, 1664, -89], e3: [0, 1636, -83], e4: [0, 1604, -72.5], e5: [0, 1579, -62] };
    let clipped = kit::planes(at, ["a0 a1 b1 b0", "a1 a2 b2 b1", "a2 a3 b2", "a3 b3 b2", "b0 b1 c1 c0", "b1 b2 c2 c1", "b2 b3 c3 c2", "b3 c4 c3", "c0 c1 d1 d0", "c1 c2 d2 d1", "c2 c3 d3 d2", "c3 c4 d4 d3", "c4 d5 d4", "d0 d1 e1 e0", "d1 d2 e2 e1", "d2 d3 e3 e2", "d3 d4 e4 e3", "d4 d5 e5 e4"], |p| p);
    let tones = [0xb06c42, 0x86543a, 0x573b30, 0x33282a, 0x242024].map(|c| hx(c));
    let parts = kit::both(clipped.paint_by(|c, n| { let t = clamp((c.y - 1.600) / 0.100 * 4.0, 0.0, 3.999); let i = floor(t).to_int(); lerp3(tones[i], tones[i + 1], t - i) }), "head|skin");
    // The curls: chunky knots of flat planes in rounds over a dark cap, the front ones hanging over the forehead.
    let n = 10; let cap = kit::skin([6.0, 30.0, 54.0, 76.0].map(|e| kit::range(0, n).map(|k| { let az = k * 360.0 / n; crown(az, e + 22.0 * fmax(0.0, cos(radians(az))) * (1.0 - e / 80.0), 0.001) })), true, false, 0xffffff);
    let knots = [];
    for r in [[13.0, 15, 0.0], [36.0, 13, 14.0], [60.0, 9, 5.0], [82.0, 3, 40.0]] { for k in 0..r[1] {
        let h = |s| kit::hash3(vec3(r[0], k * 1.7, s), 4.0) - 0.5;
        let az = r[2] + (k + 0.35 * h.call(1.0)) * 360.0 / r[1]; let el = r[0] + 21.0 * fmax(0.0, cos(radians(az))) * (1.0 - r[0] / 82.0) + 7.0 * h.call(2.0);
        let p = crown(az, el, 0.0); let o = normalize(p - vec3(0, 1.690, 0.018)); let x = normalize(cross(vec3(0.2, 1, 0.1), o)); let y = cross(o, x);
        let size = 0.0235 + 0.006 * h.call(3.0); let tall = 0.0145 + 0.007 * h.call(4.0);
        let ring = |rad, up| kit::range(0, 5).map(|j| { let a = j * PI() * 0.4 + h.call(5.0) * 3.0; p + x * (cos(a) * rad) + y * (sin(a) * rad * 0.88) + o * up });
        let top = ring.call(size * 0.58, tall);
        knots.push(kit::skin([ring.call(size * 1.08, -0.006), top], true, false, 0xffffff)); knots.push(kit::lid(top, o * 0.003, false, 0xffffff));
    } }
    parts.push(kit::facets(cap, 0x1a171a, 0.0, 84.0).named("head|hair"));
    parts.push(kit::formed(join(knots), 0x46403f, 0x181517, 0.5, 85.0).named("head|hair"));
    parts
}
fn lerp3(a, b, t) { [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)] }

// ---------- The tray ----------

// A vessel turned on a wheel: `rows` are radius, height and the colour from there on, bottom to top and on into the opening.
fn vessel(rows, n, x, z, seed) {
    let ring = |r| kit::range(0, n).map(|k| { let a = 2.0 * PI() * k / n; vec3(x + sin(a) * r[0], r[1], z + cos(a) * r[0]) });
    let last = rows.len() - 1; let parts = [];
    for k in 0..last { parts.push(kit::facets(kit::skin([ring.call(rows[k]), ring.call(rows[k + 1])], true, false, 0xffffff), rows[k][2], 0.30, seed + k)); }
    parts.push(kit::facets(kit::lid(ring.call(rows[last]), [0, 0, 0], false, 0xffffff), rows[last][2], 0.12, seed));
    join(parts)
}

fn tray() {
    let parts = []; let brass = 0xbd8a3e; let worn = 0x9c6e30;
    let plate = vessel([[0.040, 0.0, worn], [0.150, 0.0, worn], [0.170, 0.017, brass], [0.167, 0.020, brass], [0.153, 0.018, worn], [0.146, 0.006, 0xad7d38]], 20, 0.0, 0.0, 91.0);
    parts.push(plate.named("heldL|gold"));
    for s in [1.0, -1.0] {
        let path = [[0.160, -0.040], [0.190, -0.032], [0.197, 0.0], [0.190, 0.032], [0.160, 0.040]].map(|p| vec3(p[0] * s, 0.012, p[1]));
        parts.push(kit::facets(kit::strap(path, path.map(|p| vec3(0, 1, 0)), 0.013, 0.007, false, 0xffffff), brass, 0.3, 92.0 + s).named("heldL|gold"));
    }
    // Tea glasses with a waist: dark tea below, a clear rim above. A tumbler of water and the sugar bowl with its spoon.
    let tea = 0x7c2415; let clear = 0xa3b2c6; let silver = 0x9d95ae;
    let glasses = [];
    for p in [[-0.092, 0.012], [-0.030, 0.094], [0.080, 0.062], [-0.018, -0.098]] {
        glasses.push(vessel([[0.0180, 0.004, tea], [0.0245, 0.017, tea], [0.0195, 0.044, tea], [0.0228, 0.062, clear], [0.0252, 0.076, clear], [0.0212, 0.063, 0xa14a22]], 7, p[0], p[1], p[0]));
    }
    glasses.push(vessel([[0.0200, 0.004, 0x86aec6], [0.0240, 0.060, clear], [0.0262, 0.084, clear], [0.0222, 0.062, 0xa8cfe0]], 8, 0.060, -0.078, 5.0));
    glasses.push(vessel([[0.022, 0.004, 0x877f9c], [0.039, 0.022, silver], [0.038, 0.038, silver], [0.030, 0.050, 0xbbb5ca], [0.022, 0.066, 0xbbb5ca], [0.006, 0.070, silver], [0.0065, 0.079, 0xc9c4d6]], 9, 0.0, 0.0, 6.0));
    glasses.push(kit::strap([vec3(-0.020, 0.054, -0.012), vec3(-0.044, 0.082, -0.026)], [[-0.5, 0.6, 0], [-0.5, 0.6, 0]], [0.005, 0.009], 0.003, false, 0xc9c4d6));
    parts.push(join(glasses).named("heldL|metal"));
    parts
}

fn build() { kit::all([waistcoat(), shirt(), arms(), towel(), apron(), legs(), head(), tray()]) }
