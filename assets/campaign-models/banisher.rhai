// The banisher: fedora with a gold band, belted double-breasted trench coat in one blue, shirt and tie.
// The coat follows docs/campaign/reference/banisher-blue-coat.png, the rest the other banisher-*.png; arms held out as there. Named parts: "rig|paint".
import "kit" as kit;
import "body" as body;

const TITLE = "The banisher";
const EXPECT = #{ height: [1.75, 1.9] };
const BLUE = 0x305595;        // the coat where it meets the light
const DEEP = 0x1c3466;        // and where it turns away
const TRIM = 0x203a6e;        // belt, straps, undersides
const EDGE = 0x12244a;        // seams and cut edges
const LINING = 0x98724e;      // camel: vent, under the collar, lapel turn, hem
const HORN = 0x6e4526;
const BRONZE = 0x6a5038;
const NAVY = 0x323a55;
const SHIRT = 0x565c88;
const BAND = 0xc9a045;
const HAIR = 0x221d22;
const SKIN = 0xdfaf8a;

// Coat sections: y, half width, depth in front, depth behind.
// Functions, not constants: `kit` calls back into these, and there `global` would mean its own.
fn coat_table() { [[0.437, 0.287, 0.196, 0.226], [0.60, 0.255, 0.178, 0.198], [0.80, 0.222, 0.160, 0.166], [0.93, 0.199, 0.150, 0.146], [1.005, 0.181, 0.143, 0.130],
    [1.042, 0.176, 0.140, 0.126], [1.078, 0.181, 0.142, 0.130], [1.15, 0.198, 0.147, 0.146], [1.25, 0.211, 0.146, 0.160], [1.344, 0.219, 0.130, 0.164], [1.40, 0.226, 0.108, 0.155]] }
fn cz() { -0.008 }
// Every plane of the coat is the same blue, a little fairer where it looks up.
fn cloth(m, seed) {
    let b = hx(global::BLUE); let d = hx(global::DEEP);
    m.paint_by(|c, n| { let l = clamp(0.62 + 0.42 * n.y + 0.12 * abs(n.z) + (kit::hash3(c, seed) - 0.5) * 0.26, 0.0, 1.0); [lerp(d[0], b[0], l), lerp(d[1], b[1], l), lerp(d[2], b[2], l)] })
}
fn trim(m, seed) { kit::facets(m, global::TRIM, 0.22, seed) }
fn section(y) { let c = coat_table(); let ys = c.map(|r| r[0]); [interp(y, ys, c.map(|r| r[1])), interp(y, ys, c.map(|r| r[2])), interp(y, ys, c.map(|r| r[3]))] }
// A point of the coat at height y; angle 0 is the front, 90 the left side.
fn coat(y, deg, out) {
    let s = section(y); let a = radians(deg); let c = cos(a);
    vec3(kit::sgnpow(sin(a), 0.82) * (s[0] + out), y, cz() + kit::sgnpow(c, 0.82) * ((if c > 0.0 { s[1] } else { s[2] }) + out))
}
// Depth of the coat's front (or back) at a place in the picture plane.
fn front(x, y) {
    let s = section(y); let t = clamp(abs(x) / s[0], 0.0, 1.0);
    cz() + s[1] * (1.0 - t ** 2.44) ** 0.41 - fmax(0.0, y - 1.40) * 0.62
}
fn back(x, y) { let s = section(y); let t = clamp(abs(x) / s[0], 0.0, 1.0); cz() - s[2] * (1.0 - t ** 2.44) ** 0.41 }

fn torso() {
    let turn = kit::range(0, 24).map(|k| k * 15.0);
    let rows = [1.03, 1.09, 1.15, 1.215, 1.28, 1.344, 1.395].map(|y| turn.map(|d| coat(y, d, 0.0)));
    // Shoulders slope from the seam to the neck.
    let slope = [[1.436, 0.244, 0.074, 0.135, 0.010], [1.468, 0.178, 0.062, 0.115, 0.012], [1.500, 0.112, 0.050, 0.106, 0.006], [1.524, 0.074, 0.040, 0.082, -0.004]];
    for r in slope { rows.push(turn.map(|d| { let a = radians(d); let c = cos(a);
        vec3(kit::sgnpow(sin(a), 0.7) * r[1], r[0] - r[4] * abs(c) - (if c > 0.0 { 0.030 * c } else { 0.0 }), cz() - 0.012 + kit::sgnpow(c, 0.8) * (if c > 0.0 { r[2] } else { r[3] })) })); }
    cloth(kit::skin(rows, true, false, 0xffffff), 1.0).named("trunk|coat")
}

// The skirt: one sheet from the right-hand panel's edge round the back to the left-hand panel's, slit behind.
fn skirt() {
    let ys = [0.437, 0.51, 0.58, 0.655, 0.73, 0.805, 0.87, 0.93, 1.02];
    // Closed in front: the left panel's edge runs straight down over the right one.
    let left = |y| interp(y, [0.437, 1.02], [-0.072, -0.058]);
    let right = |y| interp(y, [0.437, 1.02], [-0.012, -0.004]);
    let vent = |y| 7.0 * clamp((0.862 - y) / 0.425, 0.0, 1.0);
    let degrees_of = |x, y| { let s = section(y); degrees(asin(kit::sgnpow(x / s[0], 1.0 / 0.82))) };
    let n = 19; let parts = [];
    for half in [0, 1] {
        let rows = ys.map(|y| {
            let from = if half == 0 { degrees_of.call(left.call(y), y) } else { 180.0 + vent.call(y) };
            let to = if half == 0 { 180.0 - vent.call(y) } else { 360.0 + degrees_of.call(right.call(y), y) };
            linspace(0, 1, n).map(|t| {
                let d = lerp(from, to, t); let low = smoothstep(0.95, 0.437, y);
                let wave = 0.007 * low * sin(radians(d * 7.0)) * sin(radians(d)) ** 2;
                let lap = if half == 0 && t < 0.20 { 0.014 } else { 0.0 };
                coat(y, d, wave + lap)
            })
        });
        let s = kit::sheet(rows, 0.006, false, 0xffffff, global::LINING);
        parts.push(cloth(s.face, 2.0 + half).named("skirt|coat")); parts.push(kit::facets(s.rim, global::EDGE, 0.1, 3.0).named("skirt|coat"));
        parts.push(kit::facets(s.inside, global::LINING, 0.20, 4.0).named("skirt|cloth"));
    }
    // The vent shows the lining, not daylight. Its corners lie under the panels' own, so all of them move as one.
    let behind = ys.extract(0, 8).map(|y| {
        let slit = vent.call(y); let low = smoothstep(0.95, 0.437, y); let l = 180.0 - slit; let r = 180.0 + slit;
        let l1 = lerp(l, degrees_of.call(left.call(y), y), 1.0 / 18.0); let r1 = lerp(r, 360.0 + degrees_of.call(right.call(y), y), 1.0 / 18.0);
        [l1 - 4.0, l1, l, 180.0, r, r1, r1 + 4.0].map(|d| coat(y, d, 0.007 * low * sin(radians(d * 7.0)) * sin(radians(d)) ** 2 - 0.013))
    });
    let fold = kit::sheet(behind, 0.004, false, 0xffffff, global::LINING);
    parts.push(kit::facets(join([fold.out, fold.inside]), global::LINING, 0.16, 5.0).named("skirt|cloth"));
    parts
}

fn belt() {
    let turn = kit::range(0, 28).map(|k| k * 360.0 / 28.0);
    let ring = [[-0.031, 0.003], [-0.031, 0.011], [-0.024, 0.0115], [0.024, 0.0115], [0.031, 0.011], [0.031, 0.003]].map(|r| turn.map(|d| { let p = coat(1.040, d, r[1]); vec3(p.x, 1.040 + r[0], p.z) }));
    let body = hx(global::TRIM); let edge = hx(global::EDGE);
    let parts = [kit::skin(ring, true, false, 0xffffff).paint_by(|c, n| if abs(c.y - 1.040) > 0.0245 { edge } else { let l = 0.92 + 0.16 * kit::hash3(c, 5.0); body.map(|v| v * l) }).named("trunk|coat")];
    // The strap's pointed end passes the buckle and slips under a loop.
    let tail = [4, 14, 26, 38, 46].map(|d| coat(1.040, d, 0.0125));
    parts.push(kit::facets(kit::strap(tail, [4, 14, 26, 38, 46].map(|d| vec3(sin(radians(d)), 0, cos(radians(d)))), [0.060, 0.060, 0.060, 0.058, 0.012], 0.006, false, 0xffffff), global::TRIM, 0.22, 6.0).named("trunk|coat"));
    for d in [-41, 41, 90, 150, 180, 210, 270] {
        let o = vec3(sin(radians(d)), 0, cos(radians(d))); let p = coat(1.040, d, 0.0);
        let path = [p + vec3(0, -0.043, 0), p + vec3(0, -0.040, 0) + o * 0.015, p + vec3(0, 0.040, 0) + o * 0.015, p + vec3(0, 0.043, 0)];
        parts.push(kit::facets(kit::strap(path, [o, o, o, o], 0.018, 0.005, false, 0xffffff), 0x26467f, 0.15, d + 0.0).named("trunk|coat"));
    }
    // Square buckle with its pin.
    let c = coat(1.040, -1, 0.017); let w = 0.031; let h = 0.034; let b = 0.0085; let ring = [];
    for r in [[w, h, 0.0], [w, h, 0.008], [w - b, h - b, 0.008], [w - b, h - b, 0.0]] {
        ring.push([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(|q| c + vec3(q[0] * r[0], q[1] * r[1], r[2])));
    }
    parts.push(kit::facets(kit::skin(ring, true, false, 0xffffff), global::BRONZE, 0.45, 7.0).named("trunk|metal"));
    parts.push(kit::facets(kit::strap([c + vec3(-0.024, 0, 0.008), c + vec3(0.0, 0, 0.011), c + vec3(0.020, 0, 0.006)], [[0, 0, 1], [0, 0, 1], [0, 0, 1]], 0.006, 0.004, false, 0xffffff), 0x80633f, 0.2, 8.0).named("trunk|metal"));
    parts
}

fn shirt() {
    let parts = [];
    // Shirt front, seen in the open neck.
    let rows = [[1.24, 0.012], [1.30, 0.046], [1.36, 0.066], [1.42, 0.078], [1.455, 0.070]].map(|r| linspace(-1, 1, 7).map(|t| { let x = t * r[1]; vec3(x, r[0], front(x, r[0]) + 0.005) }));
    parts.push(kit::facets(kit::skin(rows, false, false, 0xffffff), global::SHIRT, 0.22, 11.0).named("trunk|cloth"));
    // Collar band and its two leaves.
    let neck = |d, y, r| { let a = radians(d); vec3(sin(a) * (0.066 + r), y, -0.012 + cos(a) * ((if cos(a) > 0.0 { 0.074 } else { 0.066 }) + r)) };
    let ds = linspace(-164, 164, 15).map(|d| d + 180.0);
    let band = kit::sheet([ds.map(|d| neck.call(d, 1.455 - 0.010 * cos(radians(d)), 0.006)), ds.map(|d| neck.call(d, 1.512 - 0.030 * smoothstep(120.0, 180.0, abs(d - 180.0)), 0.004))], 0.004, false, global::SHIRT, 0x343a70);
    parts.push(kit::facets(band.out, global::SHIRT, 0.2, 12.0).named("neck|cloth")); parts.push(band.inside.named("neck|cloth"));
    let leaf = kit::sheet([
        [vec3(0.020, 1.446, 0.103), vec3(0.0446, 1.403, 0.110), vec3(0.066, 1.428, 0.090), vec3(0.079, 1.470, 0.052), vec3(0.083, 1.500, 0.006)],
        [vec3(0.010, 1.453, 0.090), vec3(0.026, 1.470, 0.082), vec3(0.046, 1.496, 0.062), vec3(0.060, 1.515, 0.034), vec3(0.068, 1.524, 0.002)]], 0.004, false, global::SHIRT, 0x343a70);
    parts += kit::both(kit::facets(join([leaf.out, leaf.inside]), 0x5c6390, 0.24, 13.0), "trunk|cloth");
    // Tie: knot and a blade that disappears into the coat.
    let k = [[1.420, 0.0135, 0.114], [1.436, 0.0205, 0.112], [1.452, 0.0215, 0.103], [1.462, 0.016, 0.090]];
    let knot = k.map(|r| [[-1, -0.018], [-0.55, 0.004], [0, 0.009], [0.55, 0.004], [1, -0.018]].map(|q| vec3(q[0] * r[1], r[0], r[2] + q[1])));
    parts.push(kit::facets(kit::skin(knot, false, false, 0xffffff), 0x2b3050, 0.3, 14.0).named("trunk|tie"));
    let blade = [[1.225, 0.034], [1.30, 0.032], [1.36, 0.027], [1.405, 0.019], [1.428, 0.012]].map(|r| [-1.0, -0.5, 0.0, 0.5, 1.0].map(|t| vec3(t * r[1], r[0], front(0.0, r[0]) + 0.009 + 0.007 * (1.0 - abs(t)))));
    parts.push(kit::facets(kit::skin(blade, false, false, 0xffffff), 0x2b3050, 0.3, 15.0).named("trunk|tie"));
    parts
}

fn lapels() {
    let parts = [];
    let lift = |x, y| front(x, y) + 0.010 + 0.010 * smoothstep(0.02, 0.10, abs(x)) * smoothstep(1.20, 1.36, y);
    // Cut thick: the back of each lapel sinks into the chest, so no light shows under it from the side.
    // Right-hand side (picture left), under the other.
    let r = [[-0.070, 1.450], [-0.052, 1.355], [-0.008, 1.275], [-0.026, 1.222], [-0.095, 1.294], [-0.160, 1.366], [-0.120, 1.394], [-0.084, 1.420]];
    // Left-hand side runs on over the chest to the crossing edge.
    let l = [[-0.056, 1.150], [0.020, 1.225], [0.092, 1.300], [0.158, 1.378], [0.120, 1.402], [0.082, 1.420], [0.072, 1.450], [0.042, 1.350], [-0.006, 1.272], [-0.050, 1.190]];
    // The edge toward the neck is where the cloth turns, and shows the lining.
    let one = |line, extra, seed| { let o = line; o.reverse(); let ccw = area(line) > 0.0; let m = kit::patch(if ccw { line } else { o }, 0.036, 0xffffff, |x, y| lift.call(x, y) + extra - 0.014);
        let b = hx(global::BLUE); let d = hx(global::DEEP); let e = hx(global::TRIM); let c = hx(global::LINING);
        m.paint_by(|p, n| if abs(n.z) > 0.45 { let t = clamp(0.74 + 0.4 * n.y + (kit::hash3(p, seed) - 0.5) * 0.3, 0.0, 1.0); [lerp(d[0], b[0], t), lerp(d[1], b[1], t), lerp(d[2], b[2], t)] }
            else if n.x * p.x < 0.0 && p.y > 1.26 { c } else { e }).named("trunk|coat") };
    parts.push(one.call(r, 0.0, 21.0)); parts.push(one.call(l, 0.006, 22.0));
    // The closing edge below the lapel, down to the belt.
    let edge = [1.155, 1.115, 1.070].map(|y| vec3(-0.058, y, front(-0.058, y) - 0.002));
    parts.push(kit::strap(edge, [[0, 0, 1], [0, 0, 1], [0, 0, 1]], 0.010, 0.007, false, global::TRIM).named("trunk|coat"));
    for b in [[-0.108, 1.262], [0.108, 1.262], [-0.040, 1.150], [0.078, 1.150]] {
        parts.push(kit::facets(kit::button(vec3(b[0], b[1], front(b[0], b[1]) + 0.003), [b[0] * 2.4, 0, 1], 0.0135, 0xffffff), global::HORN, 0.5, b[0]).named("trunk|metal"));
    }
    for b in [[-0.040, 0.955], [0.078, 0.955], [0.078, 0.835]] {
        parts.push(kit::facets(kit::button(vec3(b[0], b[1], front(b[0], b[1]) + 0.018), [b[0] * 2.4, 0, 1], 0.0135, 0xffffff), global::HORN, 0.5, b[1]).named("skirt|metal"));
    }
    // A buttonhole in each lapel and the welt of a breast pocket.
    let slot = |a, b, wide, thick, color| kit::strap([a, b].map(|p| vec3(p[0], p[1], p[2])), [[0, 0.1, 1], [0, 0.1, 1]], wide, thick, false, color).named("trunk|coat");
    for s in [-1.0, 1.0] { parts.push(slot.call([s * 0.112, 1.366, lift.call(0.112, 1.366) + 0.010], [s * 0.088, 1.378, lift.call(0.088, 1.378) + 0.010], 0.004, 0.002, global::EDGE)); }
    parts.push(slot.call([0.118, 1.318, front(0.118, 1.318) + 0.001], [0.176, 1.324, front(0.176, 1.324) + 0.001], 0.014, 0.005, global::TRIM));
    parts
}
fn area(line) { let s = 0.0; for k in 0..line.len() { let a = line[k]; let b = line[(k + 1) % line.len()]; s += a[0] * b[1] - b[0] * a[1]; } s }

fn collar() {
    // From the spine to the front: stand inside, crest, fall, edge.
    let inner = [[0, 1.505, -0.078], [0.045, 1.505, -0.062], [0.069, 1.500, -0.018], [0.072, 1.480, 0.030], [0.074, 1.440, 0.082]];
    let crest = [[0, 1.574, -0.094], [0.050, 1.574, -0.076], [0.076, 1.566, -0.026], [0.080, 1.532, 0.034], [0.092, 1.452, 0.098]];
    let fall = [[0, 1.553, -0.120], [0.072, 1.550, -0.100], [0.110, 1.536, -0.040], [0.124, 1.498, 0.030], [0.134, 1.444, 0.082]];
    let edge = [[0, 1.519, -0.141], [0.088, 1.509, -0.126], [0.142, 1.490, -0.058], [0.168, 1.462, 0.008], [0.178, 1.430, 0.050]];
    let whole = |r| { let a = r.extract(1).map(|p| vec3(-p[0], p[1], p[2])); a.reverse(); a + r.map(|p| vec3(p)) };
    // Turned from the front of the left side round the back: angles run the other way, so flip.
    let s = kit::sheet([whole.call(edge), whole.call(fall), whole.call(crest)], 0.006, true, 0xffffff, 0xffffff);
    let stand = kit::skin([whole.call(crest), whole.call(inner)], false, true, 0xffffff);
    [cloth(s.face, 31.0).named("trunk|coat"), kit::facets(s.rim, global::EDGE, 0.1, 34.0).named("trunk|coat"), kit::facets(s.inside, global::LINING, 0.2, 32.0).named("trunk|cloth"), trim(stand, 33.0).named("trunk|coat")]
}

// Epaulettes over the shoulder seams, storm flap across the back, slanted pockets.
fn trims() {
    let parts = [];
    let path = [[0.112, 1.491, -0.022], [0.155, 1.473, -0.022], [0.200, 1.451, -0.022], [0.252, 1.428, -0.022]].map(|p| vec3(p[0], p[1], p[2]));
    let up = [[0.4, 1, 0], [0.42, 1, 0], [0.45, 1, 0], [0.5, 1, 0]];
    parts += kit::both(kit::facets(kit::strap(path, up, [0.034, 0.046, 0.048, 0.050], 0.006, false, 0xffffff), 0x2c4f8c, 0.25, 41.0), "trunk|coat");
    parts += kit::both(kit::facets(kit::button([0.136, 1.4885, -0.022], [0.42, 1, 0], 0.011, 0xffffff), global::HORN, 0.5, 42.0), "trunk|metal");
    let xs = linspace(-1, 1, 11);
    let low = xs.map(|t| { let x = -t * 0.214; let y = 1.318 - 0.024 * fmax(0.0, 1.0 - abs(t) * 2.0); vec3(x, y, back(x, y) - 0.014) });
    let mid = xs.map(|t| { let x = -t * 0.221; vec3(x, 1.385, back(x, 1.385) - 0.010) });
    let top = xs.map(|t| { let x = -t * 0.190; vec3(x, 1.462 + 0.012 * (1.0 - abs(t)), -0.030 - 0.108 * (1.0 - abs(t) ** 2.4) ** 0.5) });
    let flap = kit::sheet([low, mid, top], 0.008, false, 0xffffff, global::TRIM);
    parts.push(cloth(flap.face, 43.0).named("trunk|coat"));
    parts.push(kit::facets(join([flap.rim, flap.inside]), global::EDGE, 0.1, 45.0).named("trunk|coat"));
    let at = |x, y| vec3(x, y, front(x, y) + 0.003);
    let pocket = kit::strap([at.call(0.146, 0.985), at.call(0.168, 0.925), at.call(0.188, 0.865)], [[0.5, 0, 1], [0.6, 0, 1], [0.75, 0, 1]], 0.026, 0.005, false, 0xffffff);
    parts += kit::both(trim(pocket, 44.0), "skirt|coat");
    parts
}

// ---------- Arms ----------

fn wrist() { body::wrist() }
fn arm(t, a, wide, deep) { body::arm(t, a, wide, deep) }
fn sleeve() {
    let rows = [[-0.10, 0.052, 0.062], [0.14, 0.076, 0.082], [0.38, 0.075, 0.079], [0.62, 0.069, 0.072], [0.84, 0.064, 0.068], [1.02, 0.063, 0.066], [1.20, 0.061, 0.064], [1.40, 0.062, 0.064], [1.60, 0.062, 0.063], [1.76, 0.061, 0.062]];
    let m = kit::braid(rows.len(), 10, true, 0xffffff, |k, a| {
        let r = rows[k]; let j = (kit::hash3(vec3(sin(a), k * 0.31, cos(a)), 3.0) - 0.5) * 0.008;
        // The elbow gathers inside the bend.
        arm(r[0] + (if k > 2 && k < 8 { j * 2.0 } else { 0.0 }), a, r[1] + j, r[2] + j)
    });
    let parts = kit::both(cloth(m, 51.0), "arm*|coat");
    // Cuff: a turned-back band, a buttoned strap and the shirt sleeve inside.
    let ring = |t, w, d| kit::range(0, 10).map(|k| arm(t, k * PI() / 5.0, w, d));
    let cuff = kit::skin([ring.call(1.60, 0.060, 0.061), ring.call(1.61, 0.070, 0.071), ring.call(1.80, 0.071, 0.072), ring.call(1.98, 0.068, 0.069), ring.call(1.98, 0.056, 0.057), ring.call(1.90, 0.050, 0.051)], true, true, 0xffffff);
    parts += kit::both(cloth(cuff, 52.0), "arm*|coat");
    let turn = kit::range(0, 12).map(|k| k * PI() / 6.0);
    let band = kit::strap(turn.map(|a| arm(1.72, a, 0.071, 0.072)), turn.map(|a| arm(1.72, a, 1.0, 1.0) - arm(1.72, a, 0.0, 0.0)), 0.026, 0.006, true, 0xffffff);
    parts += kit::both(trim(band, 53.0), "arm*|coat");
    parts += kit::both(kit::facets(kit::button(arm(1.72, 0.9, 0.078, 0.079), arm(1.72, 0.9, 1.0, 1.0) - arm(1.72, 0.9, 0.0, 0.0), 0.0105, 0xffffff), global::HORN, 0.5, 54.0), "arm*|metal");
    let inside = kit::skin([ring.call(1.86, 0.050, 0.051), ring.call(2.06, 0.047, 0.048), ring.call(2.06, 0.036, 0.038), ring.call(2.01, 0.0005, 0.0005)], true, true, 0xffffff);
    parts += kit::both(kit::facets(inside, 0x2a2f5c, 0.2, 55.0), "arm*|cloth");
    parts
}
fn hands() {
    let m = body::hand(0.95, 1.0).rotate("y", -38.0).rotate("z", 24.0).move(wrist() + vec3(0.010, -0.018, 0.0));
    kit::both(kit::formed(m, global::SKIN, 0xbd8566, 0.18, 61.0), "hand*|skin")
}

// ---------- Legs ----------

fn legs() {
    let rows = [[0.90, 0.082, 0.098, -0.006, -0.004], [0.80, 0.083, 0.098, -0.002, -0.004], [0.70, 0.081, 0.092, 0, 0], [0.60, 0.079, 0.087, 0, 0.002], [0.48, 0.077, 0.084, 0, 0.002], [0.36, 0.075, 0.082, 0, -0.003],
        [0.245, 0.071, 0.080, 0, -0.008], [0.170, 0.066, 0.076, 0, -0.012], [0.135, 0.073, 0.083, 0, -0.010], [0.095, 0.066, 0.078, 0, -0.006], [0.066, 0.068, 0.084, 0, -0.002]];
    let parts = kit::both(kit::formed(body::trouser(rows, 8, 5.0), 0x303852, 0x181c30, 0.5, 71.0), "leg*|cloth");
    let ring = |y, w, f, b| kit::range(0, 14).map(|k| { let a = k * PI() / 7.0; let c = cos(a); vec3(sin(a) * w, y, c * (if c > 0.0 { f } else { b })) });
    let seat = join([kit::skin([ring.call(0.80, 0.060, 0.070, 0.080), ring.call(0.835, 0.150, 0.098, 0.105), ring.call(0.93, 0.168, 0.112, 0.112), ring.call(1.04, 0.155, 0.110, 0.105)], true, false, 0xffffff), kit::lid(ring.call(0.80, 0.060, 0.070, 0.080), [0, 0, 0], true, 0xffffff)]);
    parts.push(kit::facets(seat, global::NAVY, 0.25, 72.0).named("seat|cloth"));
    let s = body::shoe(0.285, true); let put = |m| m.rotate("y", 7.0).move(0.102, 0, -0.012);
    parts += kit::both(kit::formed(put.call(s.upper), 0x4d4540, 0x24232c, 0.6, 73.0), "foot*|leather");
    parts += kit::both(kit::facets(put.call(s.sole), 0x25232b, 0.2, 74.0), "foot*|leather");
    parts += kit::both(put.call(join(s.laces)).paint(0x1d1c24), "foot*|leather");
    parts
}

// ---------- Head ----------

fn head() {
    let parts = [];
    let half = body::half_head(#{}, |p| p);
    parts.push(kit::sculpted(join([half, half.mirror_x()]), 0xffffff, 0xd8b6a4, 0.14, 80.0).named("head|face"));
    parts += kit::both(kit::formed(body::ear(1.0), global::SKIN, 0xb57c5e, 0.15, 81.0), "head|skin");
    // Short hair below the hat, with a sideburn before the ear.
    let edge = ["h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8", "h9", "h10", "h11", "h12"];
    let hair = #{ h1: [72, 1702, 60], h2: [73, 1682, 59], h3: [77.5, 1653, 40], h4: [78, 1624, 34], h5: [78.5, 1624, 20], h6: [78.5, 1648, 13], h7: [78.5, 1660, -8], h8: [77, 1636, -31],
        h9: [73, 1608, -27], h10: [60, 1575, -38], h11: [38, 1567, -58], h12: [0, 1566, -67],
        u1: [75, 1702, 20], u2: [75, 1702, -34], u3: [55, 1702, -78], u4: [0, 1702, -93], m3: [56, 1640, -78], m4: [0, 1637, -93] };
    let lines = ["u1 h1 h2 h3", "u1 h3 h6", "h3 h4 h5 h6", "u1 h6 h7 u2", "u2 h7 h8 m3 u3", "h8 h9 h10 m3", "m3 h10 h11", "m3 h11 h12 m4", "u3 m3 m4 u4"];
    let cap = kit::planes(hair, lines, |p| p);
    let lip = edge.map(|n| { let p = hair[n]; [vec3(p[0], p[1], p[2]) * 0.001, vec3(p[0] * 0.86, p[1] + 2, p[2] * 0.90) * 0.001] });
    let rim = kit::skin([lip.map(|p| p[1]), lip.map(|p| p[0])], false, false, 0xffffff);
    parts += kit::both(kit::facets(join([cap, rim]), global::HAIR, 0.55, 82.0), "head|hair");
    parts + hat()
}

fn hat() {
    let parts = []; let n = 14; let z0 = 0.016; let up = 0.011;
    let ring = |y, rx, rf, rb| kit::range(0, n).map(|k| { let a = k * 2.0 * PI() / n; let c = cos(a); vec3(sin(a) * rx, y + up, z0 + c * (if c > 0.0 { rf } else { rb })) });
    // Brim: snapped down a little in front, curled up at the sides.
    let m = 20;
    let brim = |k, lift| kit::range(0, m).map(|j| { let a = j * 2.0 * PI() / m; let c = cos(a); let s = abs(sin(a));
        let rx = lerp(0.092, 0.165, k); let rz = lerp(0.108, 0.177, k);
        vec3(sin(a) * rx, 1.688 + up + lift + k * k * (0.010 * s ** 3 - 0.013 * fmax(0.0, c) ** 2 - 0.004 * fmax(0.0, -c)) - 0.010 * k, z0 + c * rz) });
    let top = [brim.call(0.0, 0.004), brim.call(0.6, 0.003), brim.call(1.0, 0.001), brim.call(1.012, -0.003)];
    let under = [brim.call(1.012, -0.003), brim.call(0.96, -0.007), brim.call(0.0, -0.004)];
    parts.push(kit::formed(join([kit::skin(top, true, true, 0xffffff), kit::skin(under, true, true, 0xffffff)]), 0x465068, 0x232b3f, 0.35, 91.0).named("head|felt"));
    parts.push(kit::lid(brim.call(0.0, -0.004), [0, 0.03, 0], true, 0x141726).named("head|felt"));
    let band = [ring.call(1.688, 0.0965, 0.112, 0.112), ring.call(1.690, 0.0985, 0.114, 0.114), ring.call(1.723, 0.0925, 0.108, 0.108), ring.call(1.723, 0.088, 0.104, 0.104)];
    parts.push(kit::facets(kit::skin(band, true, false, 0xffffff), global::BAND, 0.40, 92.0).named("head|gold"));
    // Crown: big planes, a ridge up the front between two dents, and a crease along the top.
    let at = #{ F0: [0, 1722, 122], F1: [34, 1722, 113], F2: [66, 1722, 86], F3: [86, 1722, 42], F4: [90, 1722, 5], F5: [80, 1722, -34], F6: [51, 1722, -68], F7: [0, 1722, -87],
        M0: [0, 1770, 118], M1: [15, 1774, 114], D: [37, 1778, 92], M2: [65, 1772, 79], M3: [83, 1776, 36], M4: [84, 1770, -8], M5: [72, 1780, -46], M6: [42, 1772, -81], M7: [0, 1778, -90],
        T0: [0, 1804, 99], T1: [19, 1817, 92], T2: [45, 1821, 66], T3: [64, 1816, 30], T4: [65, 1817, -14], T5: [53, 1813, -50], T6: [30, 1813, -70], T7: [0, 1806, -77],
        C0: [0, 1804, 72], C1: [0, 1799, 18], C2: [0, 1802, -40] };
    let lines = ["F0 F1 M1 M0", "M0 M1 T1 T0", "F1 D M1", "F1 F2 D", "F2 M2 D", "M2 T2 D", "M1 D T1", "D T2 T1", "F2 F3 M2", "F3 M3 M2", "M2 M3 T2", "M3 T3 T2", "F3 F4 M4 M3", "M3 M4 T3", "M4 T4 T3",
        "F4 F5 M4", "F5 M5 M4", "M4 M5 T5 T4", "F5 F6 M6 M5", "M5 M6 T5", "M6 T6 T5", "F6 F7 M7", "F6 M7 M6", "M6 M7 T7 T6",
        "^T0 T1 C0", "^T1 T2 C0", "^T2 C1 C0", "^T2 T3 C1", "^T3 T4 C1", "^T4 C2 C1", "^T4 T5 C2", "^T5 T6 C2", "^T6 T7 C2"];
    let half = kit::planes(at, lines, |p| p + vec3(0, 2, 0));
    parts.push(kit::formed(join([half, half.mirror_x()]), 0x505c76, 0x252e45, 0.62, 93.0).named("head|felt"));
    parts
}

// The head sits a little higher than in the pictures, so what lies round the neck rises to meet it.
fn raised(parts) {
    let list = if type_of(parts) == "array" { parts } else { [parts] };
    list.map(|m| m.map_vertices(|p| vec3(p.x, p.y + 0.014 * smoothstep(1.38, 1.50, p.y), p.z)))
}

fn build() {
    kit::all([raised(torso()), skirt(), belt(), raised(shirt()), raised(lapels()), raised(collar()), raised(trims()), sleeve(), hands(), legs(), head()])
}
