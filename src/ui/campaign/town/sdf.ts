/** Soft clay modelling: shapes as distance functions, blended together and turned into triangles. */

export type P3 = readonly [number, number, number];
export type Shape = (x: number, y: number, z: number) => number;

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Union of two distances with a rounded seam about `k` wide. */
export const join = (a: number, b: number, k: number): number => {
  const q = 4 * k;
  const h = Math.max(q - Math.abs(a - b), 0) / q;
  return Math.min(a, b) - h * h * q * 0.25;
};
export const blob = (c: P3, r: P3): Shape => (px, py, pz) => {
  const [x, y, z] = [px - c[0], py - c[1], pz - c[2]];
  const k0 = Math.hypot(x / r[0], y / r[1], z / r[2]);
  const k1 = Math.hypot(x / (r[0] * r[0]), y / (r[1] * r[1]), z / (r[2] * r[2]));
  return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
};

/** Cone with round ends between two points. */
export const limb = (a: P3, b: P3, r1: number, r2: number): Shape => {
  const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = bx * bx + by * by + bz * bz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  return (x, y, z) => {
    const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
    const Y = px * bx + py * by + pz * bz;
    const Z = Y - l2;
    const [qx, qy, qz] = [px * l2 - bx * Y, py * l2 - by * Y, pz * l2 - bz * Y];
    const x2 = qx * qx + qy * qy + qz * qz;
    const y2 = Y * Y * l2;
    const z2 = Z * Z * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(Z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(Y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
    return (Math.sqrt(x2 * a2 * il2) + Y * rr) * il2 - r1;
  };
};

/** Copies the +x side of a shape to the other side. */
export const both = (shape: Shape): Shape => (x, y, z) => shape(Math.abs(x), y, z);

export const merge = (k: number, ...shapes: Shape[]): Shape => (x, y, z) => {
  let d = shapes[0]!(x, y, z);
  for (let i = 1; i < shapes.length; i++) d = join(d, shapes[i]!(x, y, z), k);
  return d;
};

export interface Surface {
  position: Float32Array;
  normal: Float32Array;
  index: Uint32Array;
}

/** Surface nets: one vertex per cell the surface crosses, normals from the shape itself. */
export function mould(shape: Shape, low: P3, high: P3, cell: number): Surface {
  const [nx, ny, nz] = [0, 1, 2].map((k) => Math.ceil((high[k]! - low[k]!) / cell) + 1) as [number, number, number];
  const field = new Float32Array(nx * ny * nz);
  let at = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    field[at++] = shape(low[0] + x * cell, low[1] + y * cell, low[2] + z * cell);
  }
  const id = (x: number, y: number, z: number): number => x + nx * (y + ny * z);
  const slot = new Int32Array(field.length).fill(-1);
  const position: number[] = [];
  const index: number[] = [];
  const v = new Float64Array(8);
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      v[c] = field[id(x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2))]!;
      if (v[c]! < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let [sx, sy, sz, n] = [0, 0, 0, 0];
    for (let a = 0; a < 8; a++) for (let b = 0; b < 3; b++) {
      const e = a ^ (1 << b);
      if (e < a || v[a]! < 0 === v[e]! < 0) continue;
      const t = v[a]! / (v[a]! - v[e]!);
      sx += (a & 1) + (b === 0 ? t : 0);
      sy += ((a >> 1) & 1) + (b === 1 ? t : 0);
      sz += (a >> 2) + (b === 2 ? t : 0);
      n++;
    }
    slot[id(x, y, z)] = position.length / 3;
    position.push(low[0] + (x + sx / n) * cell, low[1] + (y + sy / n) * cell, low[2] + (z + sz / n) * cell);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, b, c, a, c, d);
    else index.push(a, c, b, a, d, c);
  };
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const inside = field[id(x, y, z)]! < 0;
    if (inside !== field[id(x + 1, y, z)]! < 0) quad(slot[id(x, y - 1, z - 1)]!, slot[id(x, y, z - 1)]!, slot[id(x, y, z)]!, slot[id(x, y - 1, z)]!, inside);
    if (inside !== field[id(x, y + 1, z)]! < 0) quad(slot[id(x - 1, y, z - 1)]!, slot[id(x - 1, y, z)]!, slot[id(x, y, z)]!, slot[id(x, y, z - 1)]!, inside);
    if (inside !== field[id(x, y, z + 1)]! < 0) quad(slot[id(x - 1, y - 1, z)]!, slot[id(x, y - 1, z)]!, slot[id(x, y, z)]!, slot[id(x - 1, y, z)]!, inside);
  }
  const normal = new Float32Array(position.length);
  const e = cell * 0.7;
  for (let k = 0; k < position.length; k += 3) {
    const [x, y, z] = [position[k]!, position[k + 1]!, position[k + 2]!];
    const g = [shape(x + e, y, z) - shape(x - e, y, z), shape(x, y + e, z) - shape(x, y - e, z), shape(x, y, z + e) - shape(x, y, z - e)] as const;
    const l = Math.hypot(...g) || 1;
    for (let i = 0; i < 3; i++) normal[k + i] = g[i]! / l;
  }
  return { position: new Float32Array(position), normal, index: new Uint32Array(index) };
}

export const crossed = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: P3): P3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
