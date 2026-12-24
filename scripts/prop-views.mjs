/**
 * Draws one prop of the town alone on white, straight on from every side, and checks how it is put together.
 *
 *   node scripts/prop-views.mjs <folder> --at=<x>,<z> --radius=<metres> [--heading=<radians>]
 *        [--high=<metres>] [--views=front,side,back,top,three-quarter] [--settled=mariam|kamal]
 *   node scripts/prop-views.mjs <folder> --model=<name> [--views=...]
 *        A model of src/ui/campaign/town/dream-models.ts by the name of its function, which is built around the
 *        origin and stands in no street: no other option is needed.
 *
 * Write the numbers with "=", since a minus after a space reads as another option. The prop is every triangle
 * wholly within `radius` of (x, z), measured in a square turned by `heading`: layout.ts has places and headings,
 * and a radius a little over half the prop's longest side takes all of it. `--high` leaves out what hangs above,
 * such as lanterns, but only from its lowest point up: a glass that reaches below stays. `--settled` shows the
 * town after that patient is healed.
 *
 * `paint id` and `rounds` are the town's own counters after everything is built. Every box, bar or lathe without
 * an `id` takes a paint id, and another count gives new brush strokes to all that is built after the prop.
 *
 * The views have no perspective and share one scale, so compare-views.py can measure them. In the side view the
 * front points left; in the top view it points down. As in the game, a face turned away is not drawn, so a hole
 * means a face built inside out. Exits 1 when a piece hangs loose, or the prop floats or sinks. Every warning is
 * in <folder>/warnings.txt.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { crc32, deflateSync } from "node:zlib";
import { createServer } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    at: { type: "string" }, radius: { type: "string" }, high: { type: "string", default: "99" }, heading: { type: "string", default: "0" },
    views: { type: "string", default: "front,side,back,top,three-quarter" }, settled: { type: "string" }, model: { type: "string" },
  },
});
const [folder] = positionals;
const { model } = values;
const [x, z] = (values.at ?? (model ? "0,0" : "")).split(",").map(Number);
const [radius, high, heading] = [Number(values.radius ?? (model ? 99 : undefined)), Number(values.high), Number(values.heading)];
const views = values.views.split(",");
/** Each view: the prop's own (side, up, front) seen as (right, up, towards the viewer). */
const turned = (side, up, front) => {
  const [yaw, pitch] = [-0.6, 0.35];
  const [right, away] = [side * Math.cos(yaw) - front * Math.sin(yaw), side * Math.sin(yaw) + front * Math.cos(yaw)];
  return [right, up * Math.cos(pitch) - away * Math.sin(pitch), up * Math.sin(pitch) + away * Math.cos(pitch)];
};
const VIEWS = {
  front: (s, u, f) => [s, u, f], side: (s, u, f) => [-f, u, s], back: (s, u, f) => [-s, u, -f], top: (s, u, f) => [s, -f, u], "three-quarter": turned,
};
const strange = views.filter((view) => !VIEWS[view]);
if (!folder || ![x, z, radius, high, heading].every(Number.isFinite) || strange.length) {
  console.error(strange.length ? `Unknown view: ${strange}. Known: ${Object.keys(VIEWS)}` : "Usage: node scripts/prop-views.mjs <folder> --at=<x>,<z> --radius=<metres> [--heading=<radians>] [--high=<metres>] [--views=...] [--settled=...]");
  process.exit(1);
}

const cacheDir = mkdtempSync(path.join(tmpdir(), "prop-views-"));
const server = await createServer({ root, cacheDir, logLevel: "error", server: { middlewareMode: true, ws: false, hmr: false, watch: null }, appType: "custom" });
const { groundY } = model ? { groundY: () => 0 } : await server.ssrLoadModule("/src/ui/campaign/town/layout.ts");
const { STRIDE } = await server.ssrLoadModule("/src/ui/campaign/town/mesh.ts");
const alone = async () => {
  const models = await server.ssrLoadModule("/src/ui/campaign/town/dream-models.ts");
  if (typeof models[model] !== "function") throw new Error(`No model ${model}. Known: ${Object.keys(models).filter((name) => typeof models[name] === "function")}`);
  return { mesh: models[model](), loose: [] };
};
const town = model ? await alone() : (await server.ssrLoadModule("/src/ui/campaign/town/town.ts")).buildTown();
const counters = `paint id  ${town.mesh.freshId()}, rounds ${town.mesh.rounds.length}`;
await server.close();
rmSync(cacheDir, { recursive: true, force: true });

// ---------- The prop, in its own axes ----------

const ground = groundY(x, z);
const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
const own = (px, py, pz) => [(px - x) * cos - (pz - z) * sin, py - ground, (px - x) * sin + (pz - z) * cos];
const meshes = [town.mesh, ...town.loose.filter((l) => l.settled === (l.patient === values.settled)).map((l) => l.mesh)];
const inside = ([s, u, f]) => Math.abs(s) <= radius && Math.abs(f) <= radius && u <= high;
const triangles = [];
/** Triangles just outside, to tell when the square cuts something off. */
const outside = [];
for (const { data } of meshes) for (let i = 0; i < data.length; i += STRIDE * 3) {
  const world = [0, 1, 2].map((k) => [data[i + k * STRIDE], data[i + k * STRIDE + 1], data[i + k * STRIDE + 2]]);
  // Paving, tiles and road lie flat at ground level; they are not part of what stands on them.
  if (!model && world.every(([px, py, pz]) => Math.abs(py - groundY(px, pz)) < 0.03 && Math.abs(py - world[0][1]) < 0.001)) continue;
  const corners = world.map((p) => own(...p));
  if (corners.every(inside)) triangles.push({ corners, world, color: [data[i + 6], data[i + 7], data[i + 8]] });
  else if (corners.some(([s, , f]) => Math.hypot(s, f) < radius * 4)) outside.push({ corners, world });
}
if (!triangles.length) {
  console.error("Nothing stands wholly inside that square. Check --at, or widen --radius.");
  process.exit(1);
}

// ---------- How it is put together ----------

const less = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const along = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const share = (v) => Math.min(1, Math.max(0, v));
const edges = ([a, b, c]) => [[a, b], [b, c], [c, a]];
const over = (p, triangle, n) => edges(triangle).every(([a, b]) => dot(cross(less(b, a), less(p, a)), n) >= 0);

function betweenEdges([a, b], [c, d]) {
  const [p, q, r] = [less(b, a), less(d, c), less(a, c)];
  const [pp, qq, pq, pr, qr] = [dot(p, p), dot(q, q), dot(p, q), dot(p, r), dot(q, r)];
  if (pp < 1e-12 || qq < 1e-12) return Infinity; // The other edges of a sliver cover it.
  const flat = pp * qq - pq * pq;
  let s = flat > 1e-14 ? share((pq * qr - pr * qq) / flat) : 0;
  const t = share((pq * s + qr) / qq);
  s = share((pq * t - pr) / pp);
  return Math.hypot(...less(along(a, b, s), along(c, d, t)));
}

/** Distance between two triangles; 0 when they cut through each other. */
function between(one, two) {
  let least = Infinity;
  for (const [a, b] of [[one, two], [two, one]]) {
    const n = cross(less(b[1], b[0]), less(b[2], b[0]));
    const size = Math.hypot(...n);
    if (size < 1e-12) continue;
    const high = a.map((p) => dot(less(p, b[0]), n) / size);
    for (const k of [0, 1, 2]) {
      const [h, g] = [high[k], high[(k + 1) % 3]];
      if (h * g < 0 && over(along(a[k], a[(k + 1) % 3], h / (h - g)), b, n)) return 0;
      if (Math.abs(h) < least && over(less(a[k], n.map((v) => (v * h) / size)), b, n)) least = Math.abs(h);
    }
  }
  for (const a of edges(one)) for (const b of edges(two)) least = Math.min(least, betweenEdges(a, b));
  return least;
}

const box = (points) => [0, 1, 2].map((k) => [Math.min(...points.map((p) => p[k])), Math.max(...points.map((p) => p[k]))]);
const apart = (a, b) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a[k][0] - b[k][1], b[k][0] - a[k][1])));

/** Joins triangles that share a corner into pieces. */
function weld(list) {
  const parent = list.map((_, i) => i);
  const top = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const corner = new Map();
  for (const [i, { corners }] of list.entries()) for (const p of corners) {
    const key = p.map((v) => Math.round(v * 2000)).join();
    if (corner.has(key)) parent[top(i)] = top(corner.get(key));
    else corner.set(key, i);
  }
  return [...Map.groupBy(list.keys(), top).values()].map((ids) => {
    const parts = ids.map((i) => ({ corners: list[i].corners, box: box(list[i].corners) }));
    /** Height of the lowest corner over the ground right under it: a kerb may run through the prop. */
    const over = Math.min(...ids.flatMap((i) => list[i].world.map(([px, py, pz]) => py - groundY(px, pz))));
    return { parts, over, box: box(parts.flatMap((t) => t.corners)) };
  });
}
/** Distance between the surfaces of two pieces; anything beyond `limit` comes back as Infinity. */
function gap(one, two, limit) {
  let least = Infinity;
  if (apart(one.box, two.box) > limit) return least;
  for (const a of one.parts) if (apart(a.box, two.box) <= limit) for (const b of two.parts) {
    if (apart(a.box, b.box) < Math.min(least, limit + 1e-9)) least = Math.min(least, between(a.corners, b.corners));
    if (least === 0) return 0;
  }
  return least <= limit ? least : Infinity;
}

const pieces = weld(triangles);
/** A flat piece, such as a hubcap or a label, may sit up to 1 cm in front of what it is on, so that the two do not flicker. */
const slack = (piece) => (piece.box.some(([low, high]) => high - low < 0.001) ? 0.01 : 0.005);
const cm = (v) => (v * 100).toFixed(1);
const place = ([s, u, f]) => `${cm(u[0])}-${cm(u[1])} cm up, side ${cm(s[0])}..${cm(s[1])}, front ${cm(f[0])}..${cm(f[1])}`;
const stands = Math.min(...pieces.map((piece) => piece.over));
/** Pieces reached step by step from one that stands on the ground. */
const held = new Set(pieces.filter((piece) => piece.over < 0.01));
for (let queue = [...held]; queue.length;) {
  const next = pieces.filter((piece) => !held.has(piece) && queue.some((other) => gap(piece, other, slack(piece)) < Infinity));
  for (const piece of next) held.add(piece);
  queue = next;
}
/** Joins pieces that touch each other into clusters. */
function clusters(list) {
  const found = [];
  for (const rest = new Set(list); rest.size;) {
    const cluster = [rest.values().next().value];
    rest.delete(cluster[0]);
    for (const piece of cluster) for (const other of rest) if (gap(piece, other, slack(piece)) < Infinity) {
      rest.delete(other);
      cluster.push(other);
    }
    found.push({ count: cluster.length, pieces: cluster, box: box(cluster.flatMap((piece) => piece.parts.flatMap((t) => t.corners))) });
  }
  return found;
}
const loose = clusters(pieces.filter((piece) => !held.has(piece)))
  .map((cluster) => ({ ...cluster, away: Math.min(...cluster.pieces.flatMap((piece) => [...held].map((other) => gap(piece, other, 0.5)))) }));
const sunk = clusters(pieces.filter((piece) => piece.over < -0.02));
const cut = weld(outside).filter((piece) => pieces.some((kept) => gap(piece, kept, 0.003) < Infinity));

const what = ({ count, box: b }) => `${count > 1 ? `${count} pieces` : "piece"} ${place(b)}`;
const away = (gone) => (!held.size ? "nothing stands on the ground" : gone < Infinity ? `${cm(gone)} cm from the rest` : "more than 50 cm from the rest");
const size = ({ box: b }) => Math.hypot(...b.map(([low, top]) => top - low));
/** Prints the largest and the farthest ones, so that a heap of loose fruit does not hide the rest. */
const list = (found, line, far = () => 0) => {
  const shown = new Set([...[...found].sort((a, b) => size(b) - size(a)).slice(0, 5), ...[...found].sort((a, b) => far(b) - far(a)).slice(0, 5)]);
  for (const one of shown) console.log(line(one));
  if (found.length > shown.size) console.log(`          and ${found.length - shown.size} more in ${path.join(folder, "warnings.txt")}`);
  return found.map(line);
};
const whole = box(triangles.flatMap((t) => t.corners));
const [low, tall] = [Math.min(0, stands), whole[1][1] - Math.max(0, whole[1][0])];
console.log(`size      ${cm(whole[0][1] - whole[0][0])} cm wide, ${cm(tall)} high${low < -0.001 ? ` and ${cm(-low)} below the ground` : ""}, ${cm(whole[2][1] - whole[2][0])} deep`);
console.log(`triangles ${triangles.length} in ${pieces.length} pieces`);
console.log(counters);
const warnings = [
  ...list(cut, (piece) => `CUT OFF?  left out, but it touches the prop: ${place(piece.box)}. Part of it? Widen --radius or --high.`),
  ...list(loose, (cluster) => `LOOSE     ${what(cluster)}: ${away(cluster.away)}`, (cluster) => cluster.away),
  ...list(sunk, (cluster) => `SUNK      ${what(cluster)}: ${cm(-Math.min(...cluster.pieces.map((piece) => piece.over)))} cm into the ground`),
];
if (stands > 0.01) console.log(`FLOATS    ${cm(stands)} cm above the ground`);

// ---------- Pictures ----------

const SIZE = 900;
const reach = Math.max(...views.flatMap((view) => {
  const [right, up] = box(triangles.flatMap((t) => t.corners.map((p) => VIEWS[view](...p))));
  return [right[1] - right[0], up[1] - up[0]];
}));
const zoom = (SIZE * 0.86) / reach;

function draw(view) {
  const seen = triangles.map(({ corners, color }) => ({ color, at: corners.map((p) => VIEWS[view](...p)) }));
  const [right, up] = box(seen.flatMap((t) => t.at));
  const middle = [(right[0] + right[1]) / 2, (up[0] + up[1]) / 2];
  const pixels = Buffer.alloc(SIZE * SIZE * 3, 255);
  const near = new Float32Array(SIZE * SIZE).fill(-Infinity);
  for (const { color, at } of seen) {
    const [a, b, c] = at.map(([r, u, t]) => [SIZE / 2 + (r - middle[0]) * zoom, SIZE / 2 - (u - middle[1]) * zoom, t]);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (area > -1e-9) continue; // Turned away, and the game does not draw it either.
    const [p, q] = [at[1].map((v, k) => v - at[0][k]), at[2].map((v, k) => v - at[0][k])];
    const n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const light = 0.62 + (0.38 * Math.abs(n[0] * 0.35 + n[1] * 0.55 + n[2] * 0.76)) / (Math.hypot(...n) || 1);
    // White stays clearly darker than the page, so that compare-views.py can tell them apart.
    const ink = color.map((v) => Math.min(222, Math.round((v * light) ** (1 / 2.2) * 255)));
    const span = (k) => [Math.max(0, Math.floor(Math.min(a[k], b[k], c[k]))), Math.min(SIZE - 1, Math.ceil(Math.max(a[k], b[k], c[k])))];
    const [[x0, x1], [y0, y1]] = [span(0), span(1)];
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const [cx, cy] = [px + 0.5, py + 0.5];
      const v = ((cx - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (cy - a[1])) / area;
      const w = ((b[0] - a[0]) * (cy - a[1]) - (cx - a[0]) * (b[1] - a[1])) / area;
      if (v < 0 || w < 0 || v + w > 1) continue;
      const depth = a[2] + v * (b[2] - a[2]) + w * (c[2] - a[2]);
      const i = py * SIZE + px;
      if (depth <= near[i]) continue;
      near[i] = depth;
      pixels.set(ink, i * 3);
    }
  }
  return pixels;
}

function png(pixels) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: SIZE }, (_, y) => Buffer.concat([Buffer.from([0]), pixels.subarray(y * SIZE * 3, (y + 1) * SIZE * 3)])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

mkdirSync(folder, { recursive: true });
writeFileSync(path.join(folder, "warnings.txt"), warnings.map((line) => `${line}\n`).join(""));
for (const view of views) writeFileSync(path.join(folder, `${view}.png`), png(draw(view)));
console.log(`views     ${views.map((view) => `${view}.png`).join(", ")}`);
process.exitCode = loose.length || sunk.length || stands > 0.01 ? 1 : 0;
