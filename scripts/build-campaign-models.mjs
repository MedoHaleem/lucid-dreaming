/**
 * Builds the campaign's people from their GeoMeshy scripts:
 *
 *   GEOMESHY_BIN=<path to geomeshy> node scripts/build-campaign-models.mjs [who ...]
 *
 * assets/campaign-models/<who>.rhai -> src/assets/campaign/people/<who>.bin
 *
 * GeoMeshy (MIT) was built from github.com/LucasLuchetta/GeoMeshy at commit
 * 860dfed9517946c7d7080fddbef5c928d38d93b9. Its parts are named "rig|paint":
 * the rig says which bones carry the part, the paint which rule in
 * people-shaders.ts colours it. `people.ts` reads the files; both describe
 * the same layout, so change them together and raise VERSION.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { BONES, JOINT, PAINTS } from "../src/ui/campaign/town/skeleton.ts";

const VERSION = 2;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const people = process.argv.slice(2);
const binary = process.env.GEOMESHY_BIN;
if (!binary) {
  console.error("Set GEOMESHY_BIN to the geomeshy program (see the note at the top of this file).");
  process.exit(1);
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const times = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => times(a, 1 / (Math.hypot(...a) || 1));
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------- Binding ----------

const upperArm = unit(sub(JOINT.elbow, JOINT.shoulder));
const foreArm = unit(sub(JOINT.wrist, JOINT.elbow));
const bend = unit(add(upperArm, foreArm));
/** Bone weights by rig. Points come mirrored to the left side; "S" stands for the side's letter. */
const RIGS = {
  head: () => ({ head: 1 }),
  neck: (p) => blend({ chest: 1 }, { head: 1 }, smooth(1.46, 1.525, p[1])),
  scarf: (p) => blend(trunk(p), { head: 1 }, smooth(1.475, 1.545, p[1] + Math.max(0, p[2]) * 0.18)),
  trunk: (p) => trunk(p),
  skirt: (p) => trunk([0, p[1], 0]),
  arm: (p) => {
    const raise = smooth(-0.05, 0.06, dot(sub(p, JOINT.shoulder), upperArm));
    const fore = smooth(-0.055, 0.055, dot(sub(p, JOINT.elbow), bend));
    return blend(blend({ chest: 1 }, { armS: 1 }, raise), { foreS: 1 }, fore);
  },
  hand: (p) => blend({ foreS: 1 }, { handS: 1 }, smooth(-0.025, 0.02, dot(sub(p, JOINT.wrist), foreArm))),
  leg: (p) => blend(blend({ hips: 1 }, { thighS: 1 }, smooth(0.98, 0.84, p[1])), blend({ shinS: 1 }, { footS: 1 }, 0.35 * smooth(0.13, 0.06, p[1])), smooth(0.57, 0.43, p[1])),
  seat: (p) => blend({ hips: 1 }, { thighS: 1 }, 0.6 * smooth(0.95, 0.82, p[1]) * smooth(0.0, 0.05, p[0])),
  foot: () => ({ footS: 1 }),
  held: () => ({ heldS: 1 }),
};
function trunk(p) {
  const raise = smooth(-0.05, 0.06, dot(sub(p, JOINT.shoulder), upperArm)) * smooth(1.35, 1.44, p[1]);
  return blend(blend({ hips: 1 }, { chest: 1 }, smooth(1.0, 1.18, p[1])), { armS: 1 }, raise);
}
function blend(a, b, t) {
  const out = {};
  for (const [bones, k] of [[a, 1 - t], [b, t]]) for (const [bone, w] of Object.entries(bones)) out[bone] = (out[bone] ?? 0) + w * k;
  return out;
}
function bind(rig, p) {
  const name = rig.replace(/[LR]$/, "");
  // What a hand carries is modelled around its grip, so its name says which hand.
  const side = name === "held" ? rig.at(-1) : p[0] < 0 ? "R" : "L";
  const weights = Object.entries(RIGS[name]([Math.abs(p[0]), p[1], p[2]]))
    .map(([bone, w]) => [BONES.indexOf(bone.replace(/S$/, side)), Math.round(w * 255)])
    .filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
  weights[0][1] += 255 - weights.reduce((sum, [, w]) => sum + w, 0);
  while (weights.length < 4) weights.push([0, 0]);
  return weights;
}

// ---------- Light that reaches each corner ----------

function shadeMap(triangles) {
  const CELL = 0.06;
  const grid = new Map();
  const key = (x, y, z) => (x + 64) * 16384 + (y + 64) * 128 + z + 64;
  triangles.forEach((t, i) => {
    const lo = [0, 1, 2].map((k) => Math.floor(Math.min(t[0][k], t[1][k], t[2][k]) / CELL));
    const hi = [0, 1, 2].map((k) => Math.floor(Math.max(t[0][k], t[1][k], t[2][k]) / CELL));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const k = key(x, y, z);
      grid.has(k) ? grid.get(k).push(i) : grid.set(k, [i]);
    }
  });
  const REACH = 0.3;
  const RAYS = Array.from({ length: 56 }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / 56;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r];
  });
  const hit = (o, d) => {
    let best = REACH;
    const seen = new Set();
    for (let s = 0; s < REACH; s += CELL * 0.45) {
      if (s > best + CELL) break;
      const list = grid.get(key(...[0, 1, 2].map((k) => Math.floor((o[k] + d[k] * s) / CELL))));
      if (!list || seen.has(list)) continue;
      seen.add(list);
      for (const i of list) {
        const [a, b, c] = triangles[i];
        const [e1, e2] = [sub(b, a), sub(c, a)];
        const q = cross(d, e2);
        const det = dot(e1, q);
        if (Math.abs(det) < 1e-12) continue;
        const s0 = sub(o, a);
        const u = dot(s0, q) / det;
        if (u < 0 || u > 1) continue;
        const r = cross(s0, e1);
        const v = dot(d, r) / det;
        if (v < 0 || u + v > 1) continue;
        const t = dot(e2, r) / det;
        if (t > 0.002 && t < best) best = t;
      }
    }
    return best;
  };
  return (p, n) => {
    let open = 0;
    let all = 0;
    const from = add(p, times(n, 0.004));
    for (const d of RAYS) {
      const w = dot(d, n);
      if (w <= 0.05) continue;
      all += w;
      open += w * (hit(from, d) / REACH) ** 0.8;
    }
    return all ? open / all : 1;
  };
}

// ---------- Layers of loose cloth ----------

/**
 * How far a point of the skirt lies outside the innermost layer there, in steps of LAYER.
 * The shader moves all layers by what the innermost needs, so none cuts through another.
 */
const LAYER = 0.0006;
function layers(parts) {
  const sheets = parts.flatMap((part) => Array.from({ length: part.points.length / 3 }, (_, i) => part.points.slice(i * 3, i * 3 + 3)));
  const top = Math.max(0, ...sheets.flat().map((p) => p[1]));
  return ([x, y, z]) => {
    const radius = Math.hypot(x, z + 0.008);
    const way = [x / radius, 0, (z + 0.008) / radius];
    const from = [0, Math.min(y + 0.004, top - 0.004), -0.008];
    let first = radius;
    for (const [a, b, c] of sheets) {
      if (Math.min(a[1], b[1], c[1]) > from[1] || Math.max(a[1], b[1], c[1]) < from[1]) continue;
      const [e1, e2] = [sub(b, a), sub(c, a)];
      const q = cross(way, e2);
      const det = dot(e1, q);
      if (Math.abs(det) < 1e-12) continue;
      const s = sub(from, a);
      const u = dot(s, q) / det;
      const r = cross(s, e1);
      const v = dot(way, r) / det;
      const t = dot(e2, r) / det;
      if (u >= 0 && v >= 0 && u + v <= 1 && t > 0.02 && t < first) first = t;
    }
    return Math.min(63, Math.round((radius - first) / LAYER));
  };
}

// ---------- Files ----------

function readParts(file) {
  const bytes = readFileSync(file);
  const length = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20, 20 + length).toString());
  const data = bytes.subarray(28 + length);
  const floats = (i) => {
    const accessor = doc.accessors[i];
    const view = doc.bufferViews[accessor.bufferView];
    const wide = { VEC3: 3, VEC4: 4 }[accessor.type];
    const [size, scale] = { 5126: [4, 1], 5121: [1, 255], 5123: [2, 65535] }[accessor.componentType];
    const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const stride = view.byteStride ?? size * wide;
    return Array.from({ length: accessor.count }, (_, v) => Array.from({ length: wide }, (_, k) => {
      const at = start + v * stride + k * size;
      return (size === 4 ? data.readFloatLE(at) : size === 2 ? data.readUInt16LE(at) : data[at]) / scale;
    }));
  };
  return doc.nodes.map((node) => {
    const [rig, paint] = node.name.split("|");
    if (!RIGS[rig.replace(/[LR]$/, "")]) throw new Error(`Unknown rig in "${node.name}"`);
    if (!PAINTS.includes(paint)) throw new Error(`Unknown paint in "${node.name}"`);
    const [mesh] = doc.meshes[node.mesh].primitives;
    return { rig, paint: PAINTS.indexOf(paint), points: floats(mesh.attributes.POSITION), colors: floats(mesh.attributes.COLOR_0) };
  });
}

function build(who) {
  const scratch = mkdtempSync(path.join(tmpdir(), "lucid-people-"));
  try {
    const run = spawnSync(binary, ["build", path.join(root, "assets/campaign-models", `${who}.rhai`), "--out", scratch], { encoding: "utf8" });
    if (run.error) throw run.error;
    if (run.status !== 0) throw new Error(run.stderr || run.stdout || `geomeshy stopped with ${run.signal ?? run.status}`);
    const parts = readParts(path.join(scratch, `${who}.glb`)).sort((a, b) => a.paint - b.paint);
    // Things in the hands are modelled apart from the body, so neither shades the other.
    const group = ({ rig }) => (rig.startsWith("held") ? rig : "body");
    const open = Object.fromEntries([...new Set(parts.map(group))].map((name) => [name, shadeMap(parts.filter((part) => group(part) === name)
      .flatMap((part) => Array.from({ length: part.points.length / 3 }, (_, i) => part.points.slice(i * 3, i * 3 + 3))))]));
    const under = layers(parts.filter((part) => part.rig === "skirt"));
    const vertices = [];
    const triangles = [];
    for (const part of parts) {
      const known = new Map();
      const sums = new Map();
      const at = (p) => p.map((x) => Math.round(x * 5000)).join();
      for (let i = 0; i < part.points.length; i += 3) {
        const corners = part.points.slice(i, i + 3);
        const flat = cross(sub(corners[1], corners[0]), sub(corners[2], corners[0]));
        if (Math.hypot(...flat) < 1e-10) continue;
        for (const p of corners) sums.set(at(p), add(sums.get(at(p)) ?? [0, 0, 0], flat));
        const index = corners.map((p) => {
          const key = at(p);
          if (!known.has(key)) {
            known.set(key, vertices.length);
            vertices.push({ p, key, sums, open: open[group(part)], bones: bind(part.rig, p), hangs: part.rig === "skirt" ? 64 + under(p) : 0 });
          }
          return known.get(key);
        });
        triangles.push({ index, paint: part.paint, color: part.colors[i] });
      }
    }
    for (const v of vertices) {
      v.normal = unit(v.sums.get(v.key));
      v.open = v.open(v.p, v.normal);
    }
    if (vertices.length > 65535) throw new Error(`${who} has too many vertices`);
    write(who, vertices, triangles);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function write(who, vertices, triangles) {
  const low = [0, 1, 2].map((k) => Math.min(...vertices.map((v) => v.p[k])));
  const span = [0, 1, 2].map((k) => Math.max(...vertices.map((v) => v.p[k])) - low[k]);
  const face = triangles.filter((t) => t.paint === 0).length;
  const channels = [
    new Uint32Array([VERSION, vertices.length, triangles.length, face]),
    new Float32Array([...low, ...span]),
    ...[0, 1, 2].map((k) => Uint16Array.from(vertices, (v) => Math.round(((v.p[k] - low[k]) / span[k]) * 65535))),
    ...[0, 1, 2].map((k) => Uint16Array.from(triangles, (t) => t.index[k])),
    ...[0, 1, 2].map((k) => Int8Array.from(vertices, (v) => Math.round(v.normal[k] * 127))),
    Uint8Array.from(vertices, (v) => Math.round(v.open * 127)),
    Uint8Array.from(vertices, (v) => v.hangs),
    ...[0, 1, 2, 3].map((k) => Uint8Array.from(vertices, (v) => v.bones[k][0])),
    ...[0, 1, 2, 3].map((k) => Uint8Array.from(vertices, (v) => v.bones[k][1])),
    ...[0, 1, 2].map((k) => Uint8Array.from(triangles, (t) => Math.round(Math.min(1, t.color[k]) ** (1 / 2) * 255))),
    Uint8Array.from(triangles, (t) => t.paint),
  ];
  const raw = Buffer.concat(channels.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  const packed = deflateRawSync(raw, { level: 9 });
  const folder = path.join(root, "src/assets/campaign/people");
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, `${who}.bin`), packed);
  console.log(`${who}: ${triangles.length} triangles, ${vertices.length} corners, ${(packed.length / 1024).toFixed(0)} KB (${(raw.length / 1024).toFixed(0)} KB open)`);
}

for (const who of people.length ? people : ["banisher", "mariam", "kamal", "hamada", "umm_karim", "sayed", "salma", "idris"]) build(who);
