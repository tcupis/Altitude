// Builds a380-shade.webp or c172-shade.webp: how much of the sky each point of the skin sees
// past the rest of the aircraft (white: all of it), laid out like the paint in the model.
// Run again after changing the model, with sharp installed anywhere Node can find it:
//   node --experimental-detect-module build-shade.mjs a380
//   node --experimental-detect-module build-shade.mjs c172
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { C172, triangles } from './read-glb.mjs';

const type = workerData?.type ?? process.argv[2] ?? 'a380', jet = type === 'a380';
// How far a ray looks for something in its way, and how far off the skin it starts.
const SIZE = 1024, RAYS = 40, REACH = jet ? 13 : 1.9, CLEAR = jet ? 0.035 : 0.006, SHARES = Math.max(1, Math.min(4, os.cpus().length - 1));

// Of the Cessna only the shell counts: not the windows, the fittings of the cabin or the
// propeller, which is not always in the same place.
const tris = (await triangles(new URL(`./${type}.glb`, import.meta.url), jet ? undefined : C172)).filter((t) => jet || (/^(Interior_)?Body_MAT$/.test(t.material) && !t.node.includes('_0.001_')));
const count = tris.length;
const corner = new Float32Array(count * 9), wheel = new Uint8Array(count);
tris.forEach((t, i) => {
  corner.set([...t.p[0], ...t.p[1], ...t.p[2]], i * 9);
  wheel[i] = t.node === 'Object_7' ? 1 : 0;
});

// A bounding volume tree, split at the middle of the longest side.
const order = Uint32Array.from({ length: count }, (_, i) => i), nodes = [];
const middle = (i, a) => (corner[i * 9 + a] + corner[i * 9 + 3 + a] + corner[i * 9 + 6 + a]) / 3;
function build(from, to) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], node = { lo, hi, from, to };
  nodes.push(node);
  for (let k = from; k < to; k++) for (let c = 0; c < 9; c++) {
    const v = corner[order[k] * 9 + c];
    lo[c % 3] = Math.min(lo[c % 3], v);
    hi[c % 3] = Math.max(hi[c % 3], v);
  }
  if (to - from <= 6) return node;
  const size = hi.map((v, a) => v - lo[a]), axis = size.indexOf(Math.max(...size));
  const part = [...order.subarray(from, to)].sort((a, b) => middle(a, axis) - middle(b, axis));
  order.set(part, from);
  const half = (from + to) >> 1;
  node.a = build(from, half);
  node.b = build(half, to);
  return node;
}
const root = build(0, count);

// Distance to the nearest surface along a ray, up to `far`. Skin is not shaded by the wheels,
// which are gone in flight.
const stack = [];
function cast(o, d, far, gear) {
  const inv = d.map((v) => 1 / (v || 1e-12));
  stack.length = 0;
  stack.push(root);
  while (stack.length) {
    const n = stack.pop();
    let near = 0, end = far;
    for (let a = 0; a < 3; a++) {
      const p = (n.lo[a] - o[a]) * inv[a], q = (n.hi[a] - o[a]) * inv[a];
      near = Math.max(near, Math.min(p, q));
      end = Math.min(end, Math.max(p, q));
    }
    if (near > end) continue;
    if (n.a) {
      stack.push(n.a, n.b);
      continue;
    }
    for (let k = n.from; k < n.to; k++) {
      const i = order[k], c = i * 9;
      if (wheel[i] && !gear) continue;
      const ux = corner[c + 3] - corner[c], uy = corner[c + 4] - corner[c + 1], uz = corner[c + 5] - corner[c + 2],
        wx = corner[c + 6] - corner[c], wy = corner[c + 7] - corner[c + 1], wz = corner[c + 8] - corner[c + 2];
      const px = d[1] * wz - d[2] * wy, py = d[2] * wx - d[0] * wz, pz = d[0] * wy - d[1] * wx, det = ux * px + uy * py + uz * pz;
      if (Math.abs(det) < 1e-12) continue;
      const tx = o[0] - corner[c], ty = o[1] - corner[c + 1], tz = o[2] - corner[c + 2], u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * uz - tz * uy, qy = tz * ux - tx * uz, qz = tx * uy - ty * ux, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (wx * qx + wy * qy + wz * qz) / det;
      if (t > CLEAR * 0.57 && t < far) far = t;
    }
  }
  return far;
}

// Directions spread evenly over a hemisphere, denser towards the normal.
const fan = Array.from({ length: RAYS }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / RAYS), a = i * 2.39996323;
  return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)];
});
function open(p, n, gear, turn) {
  const s = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let x = [s[1] * n[2] - s[2] * n[1], s[2] * n[0] - s[0] * n[2], s[0] * n[1] - s[1] * n[0]];
  const l = Math.hypot(...x);
  x = x.map((v) => v / l);
  const y = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
  const o = p.map((v, a) => v + n[a] * CLEAR), c = Math.cos(turn), e = Math.sin(turn);
  let sum = 0;
  for (const f of fan) {
    const u = f[0] * c - f[1] * e, v = f[0] * e + f[1] * c;
    const t = cast(o, [0, 1, 2].map((a) => x[a] * u + y[a] * v + n[a] * f[2]), REACH, gear);
    sum += (t / REACH) ** 0.6;
  }
  return sum / RAYS;
}

// Parts that share a piece of the picture share its shade too: the average of them all.
const total = new Float32Array(SIZE * SIZE), hits = new Float32Array(SIZE * SIZE);
for (const [i, t] of tris.entries()) {
  if (i % SHARES !== workerData?.share || !(jet || t.material === 'Body_MAT')) continue;
  const [a, b, c] = t.uv.map(([u, v]) => [u * SIZE - 0.5, v * SIZE - 0.5]);
  // A few hidden triangles of the Cessna's flaps are laid right across the rest of the picture.
  if (!jet && [0, 1, 2].some((k) => {
    const j = (k + 1) % 3, on = Math.hypot(t.uv[k][0] - t.uv[j][0], t.uv[k][1] - t.uv[j][1]);
    return on > 0.12 && on > 0.6 * Math.hypot(...t.p[k].map((v, i) => v - t.p[j][i]));
  })) continue;
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(area) < 1e-7) continue;
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(SIZE - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(SIZE - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    let v = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area, w = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area, u = 1 - v - w;
    if (Math.min(u, v, w) < -0.02) continue;
    const k = y * SIZE + x;
    if (hits[k] >= 1) continue;
    const mix = (q) => [0, 1, 2].map((i) => q[0][i] * u + q[1][i] * v + q[2][i] * w);
    const n = mix(t.n), l = Math.hypot(...n) || 1;
    total[k] += open(mix(t.p), n.map((i) => i / l), t.node === 'Object_7', (((x * 73) ^ (y * 151)) % 97) * 0.0648);
    hits[k]++;
  }
}
if (!isMainThread) {
  parentPort.postMessage([total, hits]);
  process.exit();
}
await Promise.all(Array.from({ length: SHARES }, (_, share) => new Promise((done, fail) => {
  const w = new Worker(new URL(import.meta.url), { workerData: { share, type } });
  w.on('error', fail).on('message', ([t, h]) => {
    t.forEach((v, i) => (total[i] += v, hits[i] += h[i]));
    done();
  });
})));
// Average a little to calm the noise, and spread past the edges of each piece.
let shade = total.map((v, i) => (hits[i] ? v / hits[i] : -1));
for (let pass = 0; pass < 10; pass++) {
  const next = shade.slice();
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const k = y * SIZE + x;
    if (shade[k] >= 0 && pass > 1) continue;
    let sum = 0, weight = 0;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
      const v = shade[Math.min(SIZE - 1, Math.max(0, y + j)) * SIZE + Math.min(SIZE - 1, Math.max(0, x + i))], w = i || j ? 1 : 3;
      if (v >= 0) sum += v * w, weight += w;
    }
    if (weight) next[k] = sum / weight;
  }
  shade = next;
}
const sharp = createRequire(process.env.SHARP_FROM ?? import.meta.url)('sharp');
const picture = Buffer.from(shade.map((v) => (v < 0 ? 255 : Math.round(255 * Math.min(1, v)))));
await sharp(picture, { raw: { width: SIZE, height: SIZE, channels: 1 } }).webp({ quality: 82 }).toFile(new URL(`./${type}-shade.webp`, import.meta.url).pathname);
console.log(`${type}-shade.webp`, fs.statSync(new URL(`./${type}-shade.webp`, import.meta.url)).size, 'bytes');
