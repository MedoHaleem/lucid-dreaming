import { C, type TownScene } from "./kit";
import { KERB, PROPS } from "./layout";
import { FINE_STROKES, hex, scale, type Look, type PaintMesh, type Vec3 } from "./mesh";

/** Cars, a microbus and a tuk-tuk, drawn from their side view. */

/** Side view [along, height] pulled across the vehicle's width. */
function pulled(
  mesh: PaintMesh, x: number, y: number, z: number, heading: number, profile: readonly (readonly [number, number])[], width: number, look: Look, taper = 0.9,
): void {
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  const at = (side: number, h: number, along: number): Vec3 => [x + side * c + along * s, y + h, z - side * s + along * c];
  const named: Look = { ...look, id: look.id ?? mesh.freshId() };
  const low = Math.min(...profile.map((p) => p[1]));
  const high = Math.max(...profile.map((p) => p[1]));
  const half = (h: number): number => (width / 2) * (1 - (1 - taper) * ((h - low) / (high - low || 1)));
  const mid = profile.reduce(([a, b], [p, q]) => [a + p / profile.length, b + q / profile.length], [0, 0]);
  profile.forEach((p, i) => {
    const q = profile[(i + 1) % profile.length]!;
    mesh.quad(at(half(p[1]), p[1], p[0]), at(half(q[1]), q[1], q[0]), at(-half(q[1]), q[1], q[0]), at(-half(p[1]), p[1], p[0]), named);
    mesh.quad(at(half(mid[1]!), mid[1]!, mid[0]!), at(half(q[1]), q[1], q[0]), at(half(p[1]), p[1], p[0]), at(half(mid[1]!), mid[1]!, mid[0]!), named);
    mesh.quad(at(-half(mid[1]!), mid[1]!, mid[0]!), at(-half(p[1]), p[1], p[0]), at(-half(q[1]), q[1], q[0]), at(-half(mid[1]!), mid[1]!, mid[0]!), named);
  });
}

export function wheel(mesh: PaintMesh, x: number, y: number, z: number, heading: number, r: number, side: number, along: number): void {
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  const at = (a: number): Vec3 => [x + (side + a) * c + along * s, y + r, z - (side + a) * s + along * c];
  mesh.standsAt(at(0)[0], at(0)[2], 0.08, r * 0.4, 0.2, 0.4, heading);
  mesh.bar(at(-0.09), at(0.09), r, { color: hex("#1d2140") }, 14);
  for (const f of [-0.092, 0.092]) {
    const o = at(f);
    const spin = (t: number, k: number): Vec3 => [o[0] + s * Math.cos(t) * r * k, o[1] + Math.sin(t) * r * k, o[2] + c * Math.cos(t) * r * k];
    const n: Vec3 = [c * Math.sign(f), 0, -s * Math.sign(f)];
    for (let i = 0; i < 12; i++) {
      const [a, b] = [(i / 12) * Math.PI * 2, ((i + 1) / 12) * Math.PI * 2];
      for (const [k, color] of [[1, "#1d2140"], [0.55, "#9aa6c4"]] as const) {
        const lift = k < 1 ? 0.006 * Math.sign(f) : 0;
        const off = (p: Vec3): Vec3 => [p[0] + c * lift, p[1], p[2] - s * lift];
        mesh.tri(off(o), off(spin(a, k)), off(spin(b, k)), n, n, n, { color: hex(color), id: k < 1 ? 91 : 92, map: FINE_STROKES });
        mesh.tri(off(o), off(spin(b, k)), off(spin(a, k)), n, n, n, { color: hex(color), id: k < 1 ? 91 : 92, map: FINE_STROKES });
      }
    }
  }
}

/** A boxy saloon of the kind that has been on these streets for forty years. */
export function car(scene: TownScene, at: { x: number; z: number; heading: number }, paint: string, taxi: boolean): void {
  const { mesh } = scene;
  const { x, z, heading } = at;
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  const point = (side: number, y: number, along: number): Vec3 => [x + side * c + along * s, y, z - side * s + along * c];
  const put = (side: number, y: number, along: number, w: number, h: number, d: number, look: Look): void =>
    mesh.turnedBox(x + side * c + along * s, y, z - side * s + along * c, w, h, d, heading, look);
  const coat: Look = { color: hex(paint) };
  const dark: Look = { color: hex("#1a1f3c"), map: FINE_STROKES };
  const chrome: Look = { color: hex("#b4bdd2"), map: FINE_STROKES };
  const glass: Look = { color: scale(C.glass, 1.25), map: FINE_STROKES };
  mesh.standsAt(x, z, 0.72, 1.98, 0.6, 0.75, heading);
  // Sills, body and the slightly raised lids of engine and boot.
  pulled(mesh, x, 0, z, heading, [[-1.95, 0.24], [1.95, 0.24], [1.98, 0.38], [-2, 0.38]], 1.56, dark, 1);
  pulled(mesh, x, 0, z, heading, [[-2.06, 0.36], [2.04, 0.36], [2.1, 0.62], [2.02, 0.79], [0.98, 0.88], [-1.4, 0.92], [-2.06, 0.88], [-2.13, 0.6]], 1.66, coat, 0.95);
  pulled(mesh, x, 0, z, heading, [[1.03, 0.86], [1.98, 0.78], [1.96, 0.81], [1.03, 0.9]], 1.36, { color: scale(coat.color, 1.12) }, 0.98);
  pulled(mesh, x, 0, z, heading, [[-2.02, 0.86], [-1.42, 0.91], [-1.42, 0.945], [-2.02, 0.9]], 1.36, { color: scale(coat.color, 1.12) }, 0.98);
  // Glass all round, held by thin pillars under a flat roof.
  pulled(mesh, x, 0, z, heading, [[-1.4, 0.9], [0.98, 0.87], [0.42, 1.36], [-0.98, 1.38]], 1.5, glass, 0.8);
  pulled(mesh, x, 0, z, heading, [[-1.02, 1.36], [0.46, 1.34], [0.34, 1.42], [-0.92, 1.44]], 1.24, coat, 0.94);
  const pillar: Look = { ...coat, map: FINE_STROKES, id: mesh.freshId() };
  for (const side of [-1, 1]) {
    for (const [low, high] of [[0.98, 0.42], [-0.18, -0.2], [-1.4, -0.98]] as const) mesh.bar(point(side * 0.745, 0.88, low), point(side * 0.61, 1.37, high), 0.034, pillar, 5);
    mesh.bar(point(side * 0.75, 0.9, 1), point(side * 0.75, 0.92, -1.42), 0.022, chrome, 4);
    // Door edges, handles, a rubbing strip and mirrors.
    for (const along of [0.87, -0.2, -1.15]) put(side * 0.812, 0.42, along, 0.02, 0.44, 0.022, dark);
    for (const along of [0, -1]) put(side * 0.82, 0.76, along, 0.03, 0.035, 0.16, chrome);
    put(side * 0.83, 0.56, -0.1, 0.02, 0.05, 2.6, dark);
    put(side * 0.86, 0.92, 0.72, 0.15, 0.11, 0.06, dark);
    for (const along of [1.28, -1.3]) {
      arch(mesh, point, side, along);
      wheel(mesh, x, 0, z, heading, 0.31, side * 0.76, along);
    }
    // Lamps at both ends.
    put(side * 0.56, 0.55, 2.07, 0.34, 0.18, 0.05, { color: hex("#dfe6f0"), glow: 0.22 });
    put(side * 0.78, 0.55, 2.05, 0.08, 0.16, 0.06, { color: hex("#d9772c"), glow: 0.2 });
    put(side * 0.62, 0.6, -2.12, 0.32, 0.17, 0.05, { color: hex("#a42c28"), glow: 0.3 });
    put(side * 0.42, 0.6, -2.12, 0.08, 0.17, 0.05, { color: hex("#d9772c"), glow: 0.2 });
  }
  put(0, 0.36, 2.1, 1.68, 0.13, 0.13, chrome);
  put(0, 0.36, -2.15, 1.68, 0.13, 0.13, chrome);
  put(0, 0.53, 2.08, 0.74, 0.2, 0.03, dark);
  for (let i = 0; i < 4; i++) put(0, 0.55 + i * 0.045, 2.1, 0.7, 0.014, 0.015, chrome);
  for (const [along, turn] of [[2.17, 1], [-2.23, -1]] as const) {
    put(0, along > 0 ? 0.36 : 0.62, along > 0 ? along : -2.14, 0.44, 0.125, 0.025, { color: hex("#e4e9f2") });
    for (let i = 0; i < 5; i++) put(-0.15 + i * 0.075, along > 0 ? 0.385 : 0.645, along > 0 ? along + 0.014 : -2.155 - 0.002 * turn, 0.035, 0.08, 0.012, dark);
  }
  if (!taxi) return;
  // Cairo's white taxis carry a chequered band, a roof box and a rack for whatever the fare brings.
  for (let i = 0; i < 18; i++) for (const side of [-1, 1]) {
    put(side * 0.822, 0.62 + (i % 2) * 0.07, -1.9 + i * 0.22, 0.02, 0.07, 0.22, { color: hex("#1d2140"), id: 120 + (i % 7), map: FINE_STROKES });
  }
  put(0, 1.46, 0.2, 0.52, 0.17, 0.2, { color: hex("#ffd76a"), glow: 1 });
  put(0, 1.44, 0.2, 0.6, 0.03, 0.26, dark);
  const rack: Look = { ...chrome, id: mesh.freshId() };
  for (const side of [-0.5, 0.5]) mesh.bar(point(side, 1.54, 0), point(side, 1.54, -0.9), 0.016, rack, 4);
  for (let i = 0; i < 5; i++) mesh.bar(point(-0.5, 1.54, -i * 0.225), point(0.5, 1.54, -i * 0.225), 0.014, rack, 4);
  for (const side of [-0.5, 0.5]) for (const along of [-0.1, -0.8]) mesh.bar(point(side, 1.42, along), point(side, 1.54, along), 0.014, rack, 4);
}

/** Dark hollow of a wheel arch. */
function arch(mesh: PaintMesh, point: (side: number, y: number, along: number) => Vec3, side: number, along: number): void {
  const look: Look = { color: hex("#12162e"), map: FINE_STROKES, id: mesh.freshId() };
  for (let i = 0; i < 7; i++) {
    const [a, b] = [(i / 7) * Math.PI, ((i + 1) / 7) * Math.PI];
    const at = (t: number, r: number): Vec3 => point(side * 0.834, 0.33 + Math.sin(t) * r, along + Math.cos(t) * r);
    mesh.twoSided(at(a, 0), at(a, 0.38), at(b, 0.38), at(b, 0), look);
  }
}

export function microbus(scene: TownScene): void {
  const { mesh } = scene;
  const { x, z, heading } = PROPS.microbus;
  const body: [number, number][] = [[-2.35, 0.36], [2.3, 0.36], [2.4, 0.9], [2.28, 1.12], [1.78, 1.92], [-2.3, 1.98], [-2.4, 1.8]];
  mesh.standsAt(x, z, 0.76, 2.25, 0.65, 0.7, heading);
  pulled(mesh, x, KERB, z, heading, body, 1.72, { color: hex("#dfe3ea") }, 0.92);
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  const put = (side: number, y: number, along: number, w: number, h: number, d: number, look: Look): void =>
    mesh.turnedBox(x + side * c + along * s, KERB + y, z - side * s + along * c, w, h, d, heading, look);
  for (const side of [-1, 1]) {
    put(side * 0.85, 0.72, -0.1, 0.03, 0.16, 4.5, { color: C.shutterBlue });
    for (const along of [-1.75, -0.75, 0.25]) put(side * 0.815, 1.16, along, 0.05, 0.56, 0.86, { color: scale(C.glass, 1.5) });
    put(side * 0.82, 1.14, 1.2, 0.05, 0.52, 0.7, { color: scale(C.glass, 1.5) });
    wheel(mesh, x, KERB, z, heading, 0.33, side * 0.78, 1.5);
    wheel(mesh, x, KERB, z, heading, 0.33, side * 0.78, -1.5);
    put(side * 0.62, 0.62, 2.36, 0.3, 0.2, 0.08, { color: hex("#cfd8e8") });
  }
  put(0, 1.2, -2.36, 1.3, 0.55, 0.05, { color: scale(C.glass, 1.5) });
  // Windscreen follows the slope of the nose.
  const glass = (side: number, y: number, along: number): Vec3 => [x + side * c + along * s, KERB + y, z - side * s + along * c];
  mesh.quad(glass(0.7, 1.18, 2.27), glass(-0.7, 1.18, 2.27), glass(-0.66, 1.8, 1.9), glass(0.66, 1.8, 1.9), { color: scale(C.glass, 1.7), id: mesh.freshId() });
  mesh.quad(glass(-0.7, 1.18, 2.27), glass(0.7, 1.18, 2.27), glass(0.66, 1.8, 1.9), glass(-0.66, 1.8, 1.9), { color: scale(C.glass, 1.7), id: mesh.freshId() });
}

export function tuktuk(scene: TownScene): void {
  const { mesh } = scene;
  const { x, z, heading } = PROPS.tuktuk;
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  const put = (side: number, y: number, along: number, w: number, h: number, d: number, look: Look): void =>
    mesh.turnedBox(x + side * c + along * s, y, z - side * s + along * c, w, h, d, heading, look);
  mesh.standsAt(x, z, 0.5, 1.1, 0.55, 0.65, heading);
  const yellow: Look = { color: hex("#d9a326") };
  const navy: Look = { color: hex("#1d2140") };
  pulled(mesh, x, 0, z, heading, [[-1.25, 0.3], [0.5, 0.3], [0.62, 0.55], [-0.1, 0.62], [-1.28, 0.72]], 1.26, yellow, 0.96);
  pulled(mesh, x, 0, z, heading, [[0.5, 0.32], [1.15, 0.45], [1.05, 1.02], [0.8, 1.06]], 0.86, yellow, 0.8);
  pulled(mesh, x, 0, z, heading, [[-1.3, 1.52], [0.72, 1.5], [0.55, 1.68], [-1.2, 1.72]], 1.3, navy, 0.86);
  put(0, 0.66, -1.22, 1.2, 0.9, 0.06, navy);
  put(0, 0.62, -0.72, 1.1, 0.5, 0.22, { color: hex("#7a2f3a") });
  put(0, 0.58, -0.45, 1.1, 0.12, 0.5, { color: hex("#7a2f3a") });
  put(0, 1.06, 0.82, 0.8, 0.46, 0.03, { color: scale(C.glass, 1.8) });
  for (const side of [-0.6, 0.6]) {
    put(side, 0.6, 0.55, 0.05, 0.95, 0.05, navy);
    put(side, 0.6, -1.2, 0.06, 0.95, 0.06, navy);
    wheel(mesh, x, 0, z, heading, 0.24, side * 0.95, -0.95);
  }
  wheel(mesh, x, 0, z, heading, 0.24, 0, 0.98);
  put(0, 0.74, 1.12, 0.18, 0.18, 0.08, { color: hex("#ffe6b0"), glow: 0.5 });
}
