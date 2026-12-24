// Salma: a student of nineteen with loose curls, an open denim jacket over a mustard hood, a small grey backpack and headphones round her neck.
// Fitted to docs/campaign/reference/salma-*.png on the shared skeleton; her phone follows townspeople-props.png. Named parts: "rig|paint".
import "kit" as kit;
import "body" as body;

const TITLE = "Salma";
const EXPECT = #{ height: [1.80, 1.95] };    // the phone hangs 0.08 below the ground until a hand takes it

// Functions, not constants: `kit` calls back into these, and there `global` would mean its own.
fn denim() { [0x647e9a, 0x597493, 0x6f88a1, 0x788a92] }
fn faded() { [0x8098ae, 0x748ea6, 0x8a9da9] }
fn ink() { 0x2b4166 }  fn umber() { 0x8f5a1c }
fn table() { [[0.880, 0.190, 0.146, 0.138], [0.932, 0.194, 0.148, 0.140], [0.985, 0.188, 0.144, 0.135], [1.05, 0.182, 0.140, 0.129], [1.15, 0.184, 0.142, 0.131], [1.25, 0.192, 0.142, 0.138],
    [1.33, 0.202, 0.132, 0.142], [1.39, 0.208, 0.114, 0.140], [1.43, 0.211, 0.090, 0.132], [1.452, 0.188, 0.078, 0.128], [1.474, 0.150, 0.066, 0.126]] }
fn coat(y, deg, out) { body::shell(table(), y, deg, out) }
fn on(x, y, out) { vec3(x, y, body::shell_front(table(), x, y) + out) }
fn left(y) { interp(y, [0.932, 1.25, 1.36, 1.43, 1.474], [0.078, 0.058, 0.056, 0.074, 0.078]) }
fn right(y) { interp(y, [0.932, 1.25, 1.36, 1.43, 1.474], [-0.066, -0.058, -0.056, -0.074, -0.078]) }
fn mm(list) { list.map(|p| vec3(p[0], p[1], p[2]) * 0.001) }
fn mirrored(points) { let r = points.map(|p| vec3(-p.x, p.y, p.z)); r.reverse(); r }
// Millimetres on her left side, completed on the other: a path that ends in the middle, or half a ring from front to back.
fn arc(half) { let l = mm(half); l + mirrored(l.extract(0, l.len() - 1)) }
fn hoop(half) { let l = mm(half); l + mirrored(l.extract(1, l.len() - 2)) }

// Planes in a few set tones between a light and its shade, as if mixed on a palette; those that look up are fairest.
fn tones(m, lights, dark, amount, seed) {
    let list = lights.map(|c| hx(c)); let s = hx(dark);
    m.paint_by(|c, n| { let b = list[min(floor(kit::hash3(c, seed) * list.len()).to_int(), list.len() - 1)];
        let l = floor(clamp(0.72 + 0.34 * n.y + 0.16 * abs(n.z) + (kit::hash3(c, seed + 3.0) - 0.5) * amount, 0.0, 1.0) * 6.0 + 0.5) / 6.0; kit::range(0, 3).map(|k| lerp(s[k], b[k], l)) })
}
// A flat metal button of a few planes.
fn stud(at, out, r) {
    let o = normalize(vec3(out)); let x = normalize(cross(vec3(0, 1, 0), o)); let y = cross(o, x);
    let ring = |rad, h| kit::range(0, 6).map(|k| at + x * (sin(k * PI() / 3.0) * rad) + y * (cos(k * PI() / 3.0) * rad) + o * h);
    let top = ring.call(r * 0.85, 0.005); join([kit::skin([ring.call(r, -0.002), top], true, true, 0xb4b2ae), kit::lid(top, [0, 0, 0], true, 0xb4b2ae)])
}

// The jacket: one open sheet from edge to edge round the back, with a band at its hem. It ends at the hips, so it moves with them.
fn jacket() {
    let parts = [];
    let wrap = |ys, out| ys.map(|y| { let from = body::shell_turn(table(), y, left(y)); let to = 360.0 + body::shell_turn(table(), y, right(y));
        linspace(0, 1, 15).map(|t| coat(y, lerp(from, to, t), out + (if t < 0.01 || t > 0.99 { -0.004 } else { 0.005 * (kit::hash3(vec3(t * 3.1, y, 0.4), 5.0) - 0.5) }))) });
    let sheets = [kit::sheet(wrap.call([0.930, 0.972], 0.007), 0.010, false, 0xffffff, 0xffffff).out, kit::sheet(wrap.call([0.962, 1.05, 1.14, 1.23, 1.31, 1.38, 1.43, 1.452, 1.474], 0.0), 0.006, false, 0xffffff, 0xffffff).out];
    parts.push(tones(join(sheets), denim(), ink(), 0.14, 1.0).named("trunk|cloth"));
    let seam = |path, out, wide, seed| tones(kit::strap(path, path.map(|p| vec3(out)), wide, 0.004, false, 0xffffff), faded(), ink(), 0.1, seed).named("trunk|cloth");
    for s in [1.0, -1.0] {
        // The band down the front with its buttons, or their holes.
        let edge = |y| (if s > 0.0 { left(y) } else { right(y) }) + s * 0.012;
        parts.push(seam.call([0.935, 0.975, 1.07, 1.17, 1.27, 1.34, 1.392].map(|y| on(edge.call(y), y, if y < 0.98 { 0.008 } else { 0.001 })), [0, 0, 1], 0.026, 5.0));
        for y in [0.952, 1.035, 1.125, 1.215, 1.305] { let x = edge.call(y); let out = if y > 1.0 { 0.005 } else { 0.012 };
            if s > 0.0 { parts.push(stud(on(x, y, out), [0.3, 0, 1], 0.0100).named("trunk|metal")); }
            else if y > 1.0 && y < 1.3 { parts.push(kit::strap([on(x - 0.008, y, out), on(x + 0.008, y, out)], [[0, 0, 1], [0, 0, 1]], 0.006, 0.002, false, ink()).named("trunk|cloth")); } }
        // A chest pocket under the seam of the yoke: a pointed flap over a pointed bag. Below it a slanted pocket.
        let shape = |line, thick, out, seed| { let l = line.map(|p| [p[0] * s, p[1]]); if s < 0.0 { l.reverse(); }
            tones(kit::patch(l, thick, 0xffffff, |x, y| on(x, y, out).z), denim(), ink(), 0.08, seed + s).named("trunk|cloth") };
        parts.push(shape.call([[0.092, 1.245], [0.121, 1.226], [0.150, 1.243], [0.152, 1.318], [0.090, 1.318]], 0.006, 0.000, 7.0));
        parts.push(shape.call([[0.086, 1.290], [0.121, 1.270], [0.156, 1.288], [0.155, 1.322], [0.087, 1.322]], 0.007, 0.007, 9.0));
        parts.push(stud(on(0.121 * s, 1.288, 0.013), [0.8 * s, 0, 1], 0.0090).named("trunk|metal"));
        parts.push(seam.call([0.066, 0.110, 0.150, 0.180].map(|x| on(x * s, 1.338, 0.000)), [0.7 * s, 0, 1], 0.008, 11.0));
        parts.push(seam.call([on(0.128 * s, 1.010, 0.002), on(0.146 * s, 1.110, 0.002)], [0.8 * s, 0, 1], 0.016, 12.0));
    }
    // The collar lies open over the shoulders.
    let leaf = kit::sheet([mm([[62, 1378, 126], [100, 1404, 116], [134, 1410, 94], [150, 1444, 46], [142, 1470, 0]]),
        mm([[66, 1424, 112], [92, 1448, 92], [108, 1468, 62], [112, 1482, 26], [118, 1486, -4]])], 0.007, false, 0xffffff, 0xffffff);
    parts + kit::both(tones(join([leaf.out, leaf.inside]), faded(), ink(), 0.10, 13.0), "trunk|cloth")
}

// The sweatshirt: its hem, off the hips so that a thigh can swing under it, the front that shows in the open jacket, and the hood behind the neck.
fn hoodie() {
    let parts = []; let mustard = |m, light, seed| tones(m, [light], umber(), 0.35, seed).named("trunk|cloth");
    let hem = [[0.886, -0.028], [0.880, 0.008], [0.925, 0.004], [0.950, -0.014]].map(|r| kit::range(0, 18).map(|k| coat(r[0], k * 20.0, r[1])));
    parts.push(mustard.call(kit::skin(hem, true, false, 0xffffff), 0xd8983a, 21.0));
    let chest = [0.945, 1.05, 1.15, 1.25, 1.33, 1.39, 1.43].map(|y| linspace(-60, 60, 7).map(|d| coat(y, d, -0.014 + 0.005 * (kit::hash3(vec3(d, y, 0.1), 3.0) - 0.5))));
    parts.push(mustard.call(kit::skin(chest, false, false, 0xffffff), 0xd99a3e, 22.0));
    let pocket = [[0.945, 0.115], [1.02, 0.105], [1.088, 0.070]].map(|r| linspace(-1, 1, 6).map(|t| on(t * r[1], r[0], -0.007)));
    parts.push(mustard.call(kit::sheet(pocket, 0.004, false, 0xffffff, 0xffffff).out, 0xd4943a, 23.0));
    // The hood runs from its lower edge up over the fold and down into the hollow round the neck.
    let hood = [[[0, 1386, 116], [40, 1418, 108], [90, 1442, 74], [122, 1462, 8], [112, 1440, -98], [64, 1392, -152], [0, 1354, -158]],
        [[0, 1396, 123], [42, 1432, 115], [92, 1465, 72], [127, 1482, 0], [129, 1478, -94], [84, 1454, -166], [0, 1446, -186]],
        [[0, 1414, 114], [46, 1452, 100], [84, 1484, 56], [111, 1501, -2], [113, 1510, -84], [70, 1515, -146], [0, 1518, -164]],
        [[0, 1398, 88], [42, 1440, 72], [68, 1460, 34], [84, 1468, -16], [84, 1468, -70], [50, 1460, -102], [0, 1458, -112]]].map(|r| hoop(r));
    parts.push(mustard.call(kit::skin(hood.extract(0, 3), true, false, 0xffffff), 0xdc9c40, 24.0));
    let hollow = join([kit::skin(hood.extract(2, 2), true, false, 0xffffff), kit::lid(hood[3], [0, -0.006, 0], false, 0xffffff)]);
    parts.push(tones(hollow, [0x9d6d24], 0x5f3f18, 0.3, 25.0).named("trunk|cloth"));
    parts.push(kit::strap(mm([[0, 1520, -166], [0, 1448, -186], [0, 1362, -159]]), [[0, 1, -1], [0, 0.2, -1], [0, -0.4, -1]], 0.007, 0.003, false, 0xb98230).named("trunk|cloth"));
    // Two cords with metal ends.
    for q in [[0.030, 1.292], [-0.027, 1.280]] {
        let path = [1.424, 1.385, 1.330, q[1]].map(|y| on(q[0] * (0.86 + 0.14 * smoothstep(1.29, 1.42, y)), y, if y > 1.41 { 0.014 } else { -0.010 }));
        parts.push(kit::facets(kit::strap(path, path.map(|p| vec3(0, 0, 1)), 0.0085, 0.006, false, 0xffffff), 0xf0e2bd, 0.2, q[0]).named("trunk|cloth"));
        parts.push(kit::strap([on(q[0] * 0.86, q[1] + 0.002, -0.010), on(q[0] * 0.86, q[1] - 0.016, -0.010)], [[0, 0, 1], [0, 0, 1]], 0.0075, 0.007, false, 0x7d766c).named("trunk|metal"));
    }
    parts
}

fn arms() {
    let rows = [[-0.02, 0.004, 0.004], [0.00, 0.033, 0.046], [0.17, 0.059, 0.068], [0.42, 0.064, 0.069], [0.72, 0.058, 0.063], [0.94, 0.057, 0.062], [1.06, 0.052, 0.061], [1.22, 0.058, 0.061], [1.44, 0.054, 0.057], [1.66, 0.050, 0.053], [1.78, 0.046, 0.048]];
    let m = kit::braid(rows.len(), 8, true, 0xffffff, |k, a| {
        let r = rows[k]; let j = (kit::hash3(vec3(sin(a), k * 0.41, cos(a)), 7.0) - 0.5) * 0.011; body::arm(r[0] + (if k > 3 && k < 9 { j * 5.0 } else { 0.0 }), a, r[1] + j, r[2] + j) });
    let ring = |t, r| body::arm_ring(t, r, r + 0.002, 8);
    let cuff = kit::skin([[1.70, 0.046], [1.71, 0.055], [1.90, 0.055], [1.90, 0.044]].map(|q| ring.call(q[0], q[1])), true, true, 0xffffff);
    let parts = kit::both(tones(m, denim(), ink(), 0.14, 31.0), "arm*|cloth") + kit::both(tones(cuff, faded(), ink(), 0.10, 32.0), "arm*|cloth");
    let end = ring.call(1.975, 0.034); let rib = join([kit::skin([ring.call(1.86, 0.045), ring.call(1.965, 0.043), end], true, true, 0xffffff), kit::lid(end, [0, 0, 0], true, 0xffffff)]);
    parts += kit::both(tones(rib, [0xd4943a], umber(), 0.3, 33.0), "arm*|band");
    parts += kit::both(stud(body::arm(1.80, 2.4, 0.056, 0.058), body::arm(1.80, 2.4, 1.0, 1.0) - body::arm(1.80, 2.4, 0.0, 0.0), 0.0090), "arm*|metal");
    // The left hand is loose; the right lies almost flat under the phone, its thumb along the edge.
    let hand = |curl, lift| kit::formed(body::hand(curl, 0.92).scale(0.93, 0.93, 0.93).rotate("y", -38.0).rotate("z", 24.0).move(body::wrist() + vec3(0.009, -0.014, 0.0) + vec3(-0.72, -0.32, -0.62) * lift), 0xcb9468, 0x95583d, 0.18, 41.0);
    parts + [hand.call(0.95, 0.0).named("handL|skin"), hand.call(0.12, 0.005).mirror_x().named("handR|skin")]
}

fn legs() {
    let rows = [[0.90, 0.076, 0.086, -0.004, -0.004], [0.76, 0.090, 0.098, 0.000, -0.004], [0.62, 0.084, 0.090, 0.003, 0], [0.50, 0.078, 0.085, 0.006, 0.002], [0.38, 0.080, 0.086, 0.008, -0.004],
        [0.26, 0.074, 0.083, 0.007, -0.010], [0.185, 0.069, 0.079, 0.006, -0.012], [0.140, 0.077, 0.088, 0.006, -0.010], [0.098, 0.068, 0.082, 0.005, -0.006], [0.070, 0.069, 0.083, 0.004, -0.004]];
    let parts = kit::both(tones(body::trouser(rows, 9, 9.0), [0x666e4b], 0x3a402e, 0.6, 51.0), "leg*|cloth");
    let ring = |y, w, f, b| kit::range(0, 14).map(|k| { let a = k * PI() / 7.0; let c = cos(a); vec3(kit::sgnpow(sin(a), 0.85) * w, y, kit::sgnpow(c, 0.85) * (if c > 0.0 { f } else { b })) });
    let hips = [ring.call(0.785, 0.060, 0.070, 0.082), ring.call(0.825, 0.150, 0.102, 0.112), ring.call(0.93, 0.166, 0.114, 0.116)]; let seat = join([kit::skin(hips, true, false, 0xffffff), kit::lid(hips[0], [0, 0, 0], true, 0xffffff)]);
    parts.push(tones(seat, [0x626a48], 0x3d4331, 0.4, 52.0).named("seat|cloth"));
    // White trainers on dark soles, grey along the sides and at the toe.
    let s = body::shoe(0.262, false); let put = |m| m.scale(0.95, 0.95, 1.0).rotate("y", 7.0).move(0.103, 0, -0.012);
    parts += kit::both(put.call(s.upper.paint_by(|c, n| hx(if c.y < 0.043 || c.z > 0.150 || c.z < -0.066 { 0xa9afba } else { 0xf0f0ea }))), "foot*|leather");
    parts += kit::both(kit::facets(put.call(s.sole), 0x34374a, 0.2, 54.0), "foot*|leather");
    let laces = [[0.074, 0.076], [0.090, 0.069], [0.106, 0.064]].map(|q| kit::strap([vec3(-0.026, q[1] - 0.013, q[0]), vec3(0.002, q[1] + 0.001, q[0]), vec3(0.030, q[1] - 0.013, q[0])], [[-0.6, 1, 0.3], [0, 1, 0.3], [0.6, 1, 0.3]], 0.008, 0.005, false, 0x8f96a6));
    parts + kit::both(put.call(join(laces)), "foot*|leather")
}

// The backpack: a rounded bag with a pouch behind, and the straps that hold it.
fn backpack() {
    let parts = []; let greys = [0x8b8b8a, 0x7d7d7d, 0x989795]; let back = [[0, 0, -1], [0, 0, -1]];
    let line = [[0, 1388], [62, 1380], [102, 1348], [126, 1292], [136, 1200], [139, 1070], [126, 1008], [62, 994], [0, 992]];
    let scaled = |k, z| line.map(|p| [p[0] * k, 1190 + (p[1] - 1190) * k, z]);
    let bag = [scaled.call(0.94, -130), scaled.call(1.0, -150), scaled.call(1.0, -208), scaled.call(0.86, -236), scaled.call(0.46, -246)].map(|r| hoop(r));
    parts.push(tones(join([kit::skin(bag, true, false, 0xffffff), kit::lid(bag[4], [0.022, 0.040, 0.004], false, 0xffffff)]), greys, 0x4c4c50, 0.2, 61.0).named("trunk|cloth"));
    let zip = scaled.call(0.965, -218).extract(0, 6); zip.reverse(); zip = arc(zip);
    parts.push(kit::strap(zip, zip.map(|p| vec3(p.x * 4.0, (p.y - 1.20) * 3.0, -0.8)), 0.009, 0.004, false, 0x3c3d46).named("trunk|cloth"));
    // A pouch behind with a flap over its zip.
    let pouch = |y0, y1, w, z1, seed| {
        let r = [[1.0, -226], [1.0, z1 + 8], [0.93, z1]].map(|q| mm([[w, y0 + 12], [w, y1 - 10], [w - 10, y1], [10 - w, y1], [-w, y1 - 10], [-w, y0 + 12], [14 - w, y0], [w - 14, y0]].map(|p| [p[0] * q[0], p[1], q[1]])));
        tones(join([kit::skin(r, true, true, 0xffffff), kit::lid(r[2], [0.012, 0.006, -0.004], true, 0xffffff)]), greys, 0x4c4c50, 0.2, seed).named("trunk|cloth") };
    parts.push(pouch.call(1028, 1140, 96, -268, 62.0)); parts.push(pouch.call(1140, 1194, 99, -272, 63.0));
    parts.push(kit::strap(mm([[-97, 1139, -271], [97, 1139, -271]]), back, 0.007, 0.003, false, 0x3c3d46).named("trunk|cloth"));
    parts.push(kit::strap(mm([[84, 1138, -273], [84, 1106, -272]]), back, 0.009, 0.005, false, 0x3c3d46).named("trunk|metal"));
    let grip = mm([[42, 1372, -182], [40, 1404, -186], [22, 1424, -188]]); parts.push(kit::strap(grip + mirrored(grip), [[1, 0, 0], [1, 0.3, 0], [0.3, 1, 0], [-0.3, 1, 0], [-1, 0.3, 0], [-1, 0, 0]], 0.022, 0.007, false, 0x4c4d55).named("trunk|cloth"));
    // The straps come over the shoulders, down the chest and back under the arms.
    let path = mm([[64, 1366, -156], [96, 1420, -148], [124, 1466, -106], [139, 1490, -62], [141, 1500, -22]]) + [on(0.144, 1.450, 0.030), on(0.147, 1.398, 0.014), on(0.152, 1.330, 0.010), on(0.160, 1.260, 0.012), on(0.170, 1.180, 0.012)] + mm([[190, 1115, 10], [184, 1070, -76], [134, 1040, -146]]);
    let outs = [[0, 0.5, -1], [0.3, 0.5, -1], [0.5, 1, -0.9], [0.4, 1, -0.4], [0.35, 1, 0.2], [0.3, 0.8, 0.9], [0.35, 0.3, 1], [0.5, 0, 1], [0.7, 0, 1], [1, 0, 1], [1, 0, 0.1], [1, 0, -0.5], [0.8, 0, -1]];
    let wide = kit::range(0, 13).map(|k| interp(k, [5, 8, 9, 10], [0.042, 0.034, 0.022, 0.018]));
    parts += kit::both(kit::facets(kit::strap(path, outs, wide, 0.009, false, 0xffffff), 0x5a5b62, 0.35, 65.0), "trunk|cloth");
    parts + kit::both(kit::strap([on(0.163, 1.246, 0.022), on(0.166, 1.218, 0.022)], [[0.8, 0, 1], [0.8, 0, 1]], 0.044, 0.006, false, 0x7d7e86), "trunk|metal")
}

// Headphones round the neck: a cup on either side of the throat and the bow behind, under her hair.
fn headphones() {
    let ring = |x, r| kit::range(0, 9).map(|k| { let a = k * PI() / 4.5; vec3(x, sin(a) * r, cos(a) * r) });
    let ear = ring.call(-0.020, 0.020); let boss = ring.call(0.030, 0.026);
    let pad = join([kit::skin([ear, ring.call(-0.022, 0.040), ring.call(-0.004, 0.047)], true, true, 0xffffff), kit::lid(ear, [0.010, 0, 0], false, 0xffffff)]);
    let cup = join([kit::skin([ring.call(-0.004, 0.048), ring.call(0.012, 0.048), ring.call(0.020, 0.040), ring.call(0.020, 0.029), boss], true, true, 0xffffff), kit::lid(boss, [0.001, 0, 0], true, 0xffffff)]);
    let put = |m| m.rotate("y", -28.0).rotate("z", 8.0).move(0.078, 1.451, 0.086);
    let parts = kit::both(kit::facets(put.call(pad), 0x4b4845, 0.15, 71.0), "trunk|leather") + kit::both(kit::formed(put.call(cup), 0xe8d6aa, 0x94815c, 0.10, 72.0), "trunk|metal");
    let bow = arc([[102, 1466, 72], [108, 1493, 44], [107, 1509, 4], [94, 1519, -50], [54, 1522, -90], [0, 1522, -100]]);
    parts.push(kit::formed(kit::strap(bow, bow.map(|p| vec3(p.x * 8.0, 0.55, p.z * 5.0 - 0.1)), 0.030, 0.009, false, 0xffffff), 0xe8d6aa, 0x94815c, 0.15, 73.0).named("trunk|metal"));
    parts
}

// The phone, upright round the grip, its screen toward the reader.
fn phone() {
    let plate = |w, h, z| [[1, -0.94], [1, 0.94], [0.90, 1], [-0.90, 1], [-1, 0.94], [-1, -0.94], [-0.90, -1], [0.90, -1]].map(|p| vec3(p[0] * w, p[1] * h, z));
    let shell = [plate.call(0.034, 0.073, -0.0045), plate.call(0.037, 0.076, -0.002), plate.call(0.037, 0.076, 0.003), plate.call(0.0345, 0.0735, 0.0045)];
    let case_ = join([kit::skin(shell, true, false, 0xffffff), kit::lid(shell[0], [0, 0, 0], true, 0xffffff), kit::lid(shell[3], [0, 0, 0], false, 0xffffff)]);
    [kit::facets(case_, 0x2f3350, 0.2, 74.0).named("heldR|metal"), kit::facets(kit::lid(plate.call(0.0325, 0.0715, 0.0050), [0.004, 0.012, 0], false, 0xffffff), 0xc4e6ff, 0.12, 75.0).named("heldR|metal")]
}

fn head() {
    // Mariam's features on a younger head: a slimmer face, a small round chin and a shorter nose, broader at its tip.
    let moves = #{ J1: [21, 1536, 113], J2: [18, 1524, 104], J3: [41, 1542, 81], J4: [59, 1567, 30], J5: [66, 1597, 18], J7: [64, 1595, 56], K7: [47, 1569, 87], C12: [0, 1538, 120.5], C13: [0, 1523, 112], C14: [0, 1518, 70],
        C1: [0, 1692, 118], C2: [0, 1664, 121], C3: [0, 1648, 117], C4: [0, 1624, 128], C5: [0, 1606, 138], C6: [0, 1597, 134.5], C7: [0, 1591, 124.5], N1: [5, 1648, 115], N2: [5.5, 1624, 126.5], N3: [8, 1606, 135.5], N4: [7.5, 1597.5, 132.5],
        N5: [14.5, 1611, 117], N6: [17.5, 1601.5, 115], N7: [15.5, 1594, 115], N8: [6.5, 1591.5, 123], N9: [13, 1625, 111.5], D1: [11, 1666, 119.5], D2: [44, 1672, 105.5], D4: [11.5, 1655, 115.5], M4: [12, 1558.5, 126], C10: [0, 1558.5, 128.5],
        K1: [23, 1627, 107.6], K2: [45, 1621, 102.5], K5: [29, 1601, 109.5], K6: [48, 1600, 96], K3: [64, 1628, 79], U1: [20, 1518, 62], U2: [40, 1531, 36], U3: [50, 1556, 0], M5: [23, 1555, 112.5], C11: [0, 1553, 117],
        C15: [0, 1470, 57], C16: [0, 1385, 62], W1: [33, 1390, 52], W2: [54, 1400, 20], V1: [25, 1478, 46], V2: [44, 1480, 22], V3: [52, 1484, -8] };
    let half = body::half_head(moves, |p| p);
    // What the hair covers is left out. The jaw throws its shade on the throat, so that the chin stands clear of it.
    let face = kit::sculpted(join([half, half.mirror_x()]).drop_where(|c| c.y > 1.735 || c.z < 0.003 && c.y > 1.55), 0xffffff, 0xcfa090, 0.05, 80.0);
    [face.paint_where(|c| c.y > 1.478 && c.y < 1.577 - 0.5 * c.z, 0xc2a296).named("head|face")] + hair()
}

// Her hair is a bell round the head: `u` runs from the parting (0) to the tips (1), angle 0 is the front, 90 her left.
fn bell(u, deg, out) {
    let us = [0.0, 0.12, 0.25, 0.34, 0.42, 0.55, 0.70, 0.85, 1.0];
    let y = interp(u, us, [1.797, 1.788, 1.757, 1.731, 1.704, 1.658, 1.604, 1.553, 1.510]);
    let w = interp(u, us, [0.016, 0.048, 0.086, 0.103, 0.114, 0.127, 0.135, 0.135, 0.124]);
    let f = interp(u, us, [0.034, 0.074, 0.110, 0.125, 0.112, 0.092, 0.082, 0.074, 0.064]);
    let b = interp(u, us, [0.026, 0.050, 0.087, 0.105, 0.117, 0.136, 0.147, 0.146, 0.134]);
    let a = radians(deg); let c = cos(a);
    vec3(0.022 * (1.0 - u) ** 2 + sin(a) * (w + out), y + out * smoothstep(0.40, 0.0, u), 0.004 + c * ((if c > 0.0 { f } else { b }) + out))
}
// One lock: a bar of planes with a ridge outside, that zigzags on its way down and ends in a point.
fn lock(path, outs, wide, thick, seed) {
    let n = path.len(); let rows = [];
    for k in 0..n {
        let d = normalize(path[min(k + 1, n - 1)] - path[max(k - 1, 0)]); let o = normalize(vec3(outs[k])); let s = normalize(cross(o, d)); let t = k / (n - 1.0);
        let w = wide * interp(t, [0.0, 0.14, 0.40, 0.75, 1.0], [0.40, 0.75, 1.0, 0.90, 0.03]) * 0.5; let h = thick * interp(t, [0.0, 0.2, 0.8, 1.0], [0.4, 1.0, 0.9, 0.05]);
        let turn = if k % 2 == 0 { 0.35 } else { -0.35 };
        rows.push([path[k] + s * w - o * (h * 0.4), path[k] + s * (w * turn) + o * h, path[k] - s * w - o * (h * 0.4)]);
    }
    curl(join([kit::skin(rows, true, false, 0xffffff), kit::lid(rows[0], [0, 0, 0], true, 0xffffff)]), seed)
}
// One side of every ridge is fair and the other dark all the way round, so the waves read from any side.
fn curl(m, seed) {
    let b = hx(0x8a6049); let s = hx(0x2c180f); let own = kit::hash3(vec3(seed, 0.3, 0.7), 1.0) - 0.5;
    m.paint_by(|c, n| { let a = atan2(c.x, c.z - 0.004); let l = 0.44 + 0.36 * n.y + 0.24 * (n.x * cos(a) - n.z * sin(a)) + 0.26 * own + (kit::hash3(c, seed) - 0.5) * 0.08;
        let q = floor(clamp(l, 0.0, 1.0) * 7.0 + 0.5) / 7.0; kit::range(0, 3).map(|k| lerp(s[k], b[k], q)) })
}
fn hair() {
    let parts = [];
    // The dark mass under the locks, open at the face: its first points lie on the temples. At the crown it comes up between them.
    let edge = [[0.0, 0], [0.12, 0], [0.25, 0], [0.34, 0], [0.42, 44], [0.55, 74], [0.70, 86], [0.85, 90], [0.97, 92]];
    let skull = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 1730, 106], [64, 1712, 62], [70, 1662, 36], [66, 1606, 18], [52, 1556, 0], [46, 1530, -10]];
    let rows = kit::range(0, 9).map(|k| { let u = edge[k][0]; let ring = linspace(edge[k][1], 360 - edge[k][1], 13).map(|d| bell(u, d, if k < 4 { 0.001 } else { -0.016 }));
        let s = vec3(skull[k]) * 0.001; let a = if k < 3 { ring[0] } else { s }; let b = if k < 3 { ring[12] } else { vec3(-s.x, s.y, s.z) }; [a] + ring + [b] });
    rows.reverse();
    let under = rows[0].map(|p| vec3(p.x * 0.42, 1.560, -0.030 + p.z * 0.40));
    parts.push(tones(join([kit::skin([under] + rows, false, false, 0xffffff), kit::lid(rows[8], [0, 0.002, 0], false, 0xffffff)]), [0x50332a], 0x28150f, 0.2, 81.0).named("head|hair"));
    // Long locks fall from the parting all round, their waves in step; a few short ones hang over their ends, out of step.
    let fall = |deg, u0, u1, n, phase, out, wide, seed| {
        let path = []; let outs = [];
        for k in 0..=n {
            let side = if (k + phase) % 2 == 0 { 1.0 } else { -1.0 }; let j = kit::hash3(vec3(seed, k * 0.7, 0.2), 4.0) - 0.5;
            let u = lerp(u0, u1, k / (n + 0.0)) + (if k > 0 && k < n { 0.045 * (kit::hash3(vec3(seed, 1.0, 2.0), 9.0) - 0.5) } else { 0.0 });
            let d = deg + side * lerp(3.0, 4.8, smoothstep(0.1, 0.5, u)) + 3.0 * j;
            path.push(bell(u, d, out + 0.0055 * side + 0.005 * j - (if k == 0 { 0.010 } else { 0.0 })));
            outs.push(vec3(sin(radians(d)), lerp(2.2, 0.0, smoothstep(0.0, 0.45, u)), cos(radians(d)))); }
        lock(path, outs, wide, 0.018, seed).named("head|hair")
    };
    // Behind they end at the rim of the hood, so that she can look up and round.
    let tip = |d| 1.0 - 0.08 * smoothstep(-0.2, -1.0, cos(radians(d)));
    for k in 0..14 { let d = 64.0 + k * 232.0 / 13.0; parts.push(fall.call(d, 0.02, tip.call(d) + 0.03 * (k % 2), 7, 0, 0.007 * (k % 2), 0.056, 100.0 + k)); }
    for d in [92, 127, 158, 197, 236, 266] { parts.push(fall.call(d * 1.0, 0.58, tip.call(d * 1.0) + 0.06, 5, 1, 0.014, 0.038, d * 1.0)); }
    // The front sweeps from the parting over the brow and curls down beside the cheeks.
    let sweeps = [
        [[30, 1788, 60], [6, 1769, 110], [-26, 1748, 122], [-50, 1724, 110], [-72, 1704, 93], [-77, 1678, 72], [-89, 1652, 64], [-78, 1622, 52], [-92, 1594, 46], [-81, 1564, 38], [-94, 1534, 32]],
        [[20, 1797, 10], [-12, 1791, 66], [-52, 1768, 88], [-82, 1738, 80], [-92, 1708, 62], [-107, 1676, 54], [-97, 1644, 42], [-111, 1612, 36], [-100, 1578, 28], [-113, 1546, 22]],
        [[20, 1788, 64], [32, 1760, 114], [54, 1734, 109], [69, 1708, 91], [79, 1682, 70], [72, 1652, 60], [86, 1622, 50], [75, 1592, 44], [89, 1562, 38], [80, 1530, 30]],
        [[28, 1797, 12], [60, 1782, 60], [88, 1748, 68], [94, 1714, 58], [107, 1682, 48], [97, 1648, 40], [111, 1614, 32], [99, 1580, 26], [113, 1548, 18]]].map(|l| mm(l));
    for k in 0..4 { let path = sweeps[k]; parts.push(lock(path, path.map(|p| vec3(p.x * 6.0, (p.y - 1.69) * 5.0, 0.5 + p.z * 3.0)), 0.050, 0.018, 141.0 + k).named("head|hair")); }
    parts
}

fn build() { kit::all([jacket(), hoodie(), arms(), legs(), backpack(), headphones(), phone(), head()]) }
