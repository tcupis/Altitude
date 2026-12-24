// Builds hull.js: points on the outside of each aircraft, used for collisions.
// Run again after changing a model: node --experimental-detect-module build-hull.mjs
//
// Each point is [forward, right, down, part, spacing] in metres from the aircraft
// origin. Points sit close together where the aircraft meets an obstacle head on
// (nose, leading edges, intakes, tips) and further apart elsewhere.
import fs from 'node:fs';
import { buildShape } from '../f16-shape.js';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';

// The same frames as RIGS in models.js.
const AIRCRAFT = {
  a380: { scale: [79.8 / 79.68066, 24.1 / 24.68445, 72.7 / 72.99805], turn: 1, origin: [0, 0.02411 + (9.5 * 24.68445) / 24.1, 7.3], close: 1.5, loose: 4.2, use: () => true, gear: (name) => name === 'Object_7' },
  // The propeller (0.001) turns, so it is left out.
  c172: { scale: [0.875, 0.875, 0.875], turn: -1, origin: [0, 1.483, 0.1], close: 0.34, loose: 0.95, use: (name) => /^Cessna_Exterior/.test(name) && !/MAT_0\.001/.test(name), gear: (name, p) => p[1] < -0.72 },
  f16: { scale: [1, 1, 1], turn: 1, origin: [0, 0, 0], close: 0.36, loose: 1.05, use: (name) => !/^(tub|seat|pilot|helmet|visor|mask|hud|sill|bow|chamber|holder|duct|strut|slot|probe|vane|stalk|blade|blister|lamp|aerials|gear_b|nose_brace|door)/.test(name), gear: (name) => name.startsWith('gear') },
};
export const PARTS = ['fuselage', 'wingLeft', 'wingRight', 'tail', 'fin', 'engine1', 'engine2', 'engine3', 'engine4', 'gear'];
const FANS = [[-25.69, -5.87, -4.29], [-14.83, -6.96, -12.02], [14.83, -6.96, -12.02], [25.69, -5.87, -4.29]];

function partOf(type, [x, y, z]) {
  if (type === 'a380') {
    const k = FANS.findIndex(([a, b, c]) => Math.hypot(x - a, y - b) < 2.7 && z > c - 2.5 && z < c + 5);
    if (k >= 0) return `engine${k + 1}`;
    if (z > 22 && y > 3.2 && Math.abs(x) < 1.2) return 'fin';
    if (z > 24 && Math.abs(x) > 1.6) return 'tail';
    if (Math.abs(x) > 4.1 && z < 22) return x < 0 ? 'wingLeft' : 'wingRight';
    return 'fuselage';
  }
  if (type === 'f16') {
    if (y > 1 && z > 2.3) return 'fin';
    if (z > 3.3 && Math.abs(x) > 1.1) return 'tail';
    if (Math.abs(x) > 1.39 && z > -1.75) return x < 0 ? 'wingLeft' : 'wingRight';
    return 'fuselage';
  }
  if (z > 3.6 && y > 0.25) return 'fin';
  if (z > 3.6 && Math.abs(x) > 0.25) return 'tail';
  if (Math.abs(x) > 0.75 && y > 0.1) return x < 0 ? 'wingLeft' : 'wingRight';
  if (z < -1.35) return 'engine1';
  return 'fuselage';
}

const multiply = (a, b) => {
  const out = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return out;
};
function local({ matrix, translation: t = [0, 0, 0], rotation: [x, y, z, w] = [0, 0, 0, 1], scale: s = [1, 1, 1] }) {
  if (matrix) return matrix;
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + w * z) * s[0], 2 * (x * z - w * y) * s[0], 0,
    2 * (x * y - w * z) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + w * x) * s[1], 0,
    2 * (x * z + w * y) * s[2], 2 * (y * z - w * x) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    ...t, 1,
  ];
}

// Reads the triangles of a GLB as [name, corners...] in model space.
async function triangles(file) {
  await MeshoptDecoder.ready;
  const raw = fs.readFileSync(file),
    size = raw.readUInt32LE(12),
    json = JSON.parse(raw.subarray(20, 20 + size)),
    bin = raw.subarray(28 + size);
  const views = new Map();
  const view = (i) => {
    if (views.has(i)) return views.get(i);
    const v = json.bufferViews[i],
      m = v.extensions?.EXT_meshopt_compression;
    let out;
    if (m) {
      out = new Uint8Array(m.count * m.byteStride);
      const from = m.byteOffset || 0;
      MeshoptDecoder.decodeGltfBuffer(out, m.count, m.byteStride, new Uint8Array(bin.subarray(from, from + m.byteLength)), m.mode, m.filter);
    } else out = new Uint8Array(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength));
    views.set(i, out);
    return out;
  };
  const READ = { 5120: ['getInt8', 1, 127], 5121: ['getUint8', 1, 255], 5122: ['getInt16', 2, 32767], 5123: ['getUint16', 2, 65535], 5125: ['getUint32', 4, 1], 5126: ['getFloat32', 4, 1] };
  const read = (i) => {
    const a = json.accessors[i],
      n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type],
      [get, bytes, unit] = READ[a.componentType],
      data = view(a.bufferView),
      dv = new DataView(data.buffer, data.byteOffset),
      stride = json.bufferViews[a.bufferView].byteStride || n * bytes,
      out = [];
    for (let k = 0; k < a.count; k++) {
      const v = [];
      for (let c = 0; c < n; c++) {
        const x = dv[get]((a.byteOffset || 0) + k * stride + c * bytes, true);
        v.push(a.normalized ? Math.max(-1, x / unit) : x);
      }
      out.push(n === 1 ? v[0] : v);
    }
    return out;
  };
  const out = [];
  const walk = (i, parent, name) => {
    const node = json.nodes[i],
      m = multiply(parent, local(node));
    if (node.mesh != null)
      for (const p of json.meshes[node.mesh].primitives) {
        const P = read(p.attributes.POSITION).map(([x, y, z]) => [0, 1, 2].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r])),
          I = p.indices != null ? read(p.indices) : P.map((_, k) => k);
        for (let k = 0; k < I.length; k += 3) out.push([json.meshes[node.mesh].name, node.name || name, P[I[k]], P[I[k + 1]], P[I[k + 2]]]);
      }
    for (const c of node.children || []) walk(c, m, node.name || name);
  };
  for (const r of json.scenes[json.scene || 0].nodes) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], '');
  return out;
}

// The fighter is made of numbers, not read from a file.
function drawn() {
  const out = [];
  for (const { name, position: p, index } of buildShape())
    for (let k = 0; k < index.length; k += 3) out.push([name, name, ...[0, 1, 2].map((c) => [0, 1, 2].map((r) => p[index[k + c] * 3 + r]))]);
  return out;
}

const hull = {};
for (const [type, a] of Object.entries(AIRCRAFT)) {
  // Aircraft frame: x starboard, y up, nose -z.
  const place = (p) => p.map((v, i) => (v - a.origin[i]) * a.scale[i] * (i === 1 ? 1 : a.turn));
  const samples = [];
  for (const [mesh, node, ...corners] of type === 'f16' ? drawn() : await triangles(new URL(`./${type}.glb`, import.meta.url))) {
    if (!a.use(mesh)) continue;
    const [p, q, r] = corners.map(place);
    const u = q.map((v, i) => v - p[i]),
      w = r.map((v, i) => v - p[i]),
      n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]],
      l = Math.hypot(...n);
    if (l < 1e-9) continue;
    const facing = Math.abs(n[2]) / l,
      steps = Math.min(40, Math.max(1, Math.ceil(Math.max(Math.hypot(...u), Math.hypot(...w), Math.hypot(...u.map((v, i) => v - w[i]))) / (a.close * 0.5))));
    for (let i = 0; i <= steps; i++)
      for (let j = 0; j <= steps - i; j++) {
        const at = p.map((v, k) => v + (u[k] * i + w[k] * j) / steps);
        samples.push({ at, facing, part: a.gear(node, at) ? 'gear' : partOf(type, at) });
      }
  }
  // Keep what an obstacle ahead would reach first: the foremost sample in each
  // column of a grid seen from the front, and the outermost in every direction.
  const front = new Map();
  for (const s of samples) {
    const key = s.part.startsWith('engine') + ':' + Math.round(s.at[0] / (a.close * 0.5)) + ':' + Math.round(s.at[1] / (a.close * 0.5));
    if (!front.has(key) || front.get(key).at[2] > s.at[2]) front.set(key, s);
  }
  const ends = [0, 1, 2].flatMap((k) => [1, -1].map((d) => samples.reduce((m, s) => (s.at[k] * d > m.at[k] * d ? s : m))));
  const kept = [],
    cells = new Map(),
    cell = a.loose;
  const add = (s, gap) => {
    const c = s.at.map((v) => Math.floor(v / cell));
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (let k = -1; k <= 1; k++)
          for (const o of cells.get([c[0] + i, c[1] + j, c[2] + k].join()) || [])
            if ((o.part === s.part || gap === a.close) && Math.hypot(...o.at.map((v, q) => v - s.at[q])) < gap) return;
    const key = c.join();
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(s);
    kept.push({ ...s, gap });
  };
  for (const s of ends) add(s, 0.01);
  const first = [...front.values()].filter((s) => s.part !== 'gear' && s.facing > 0.25);
  for (const s of first.sort((p, q) => p.at[2] - q.at[2])) add(s, a.close);
  // Everything else, in a scattered but repeatable order.
  samples.map((s, i) => [(i * 7919) % 104729, s]).sort((p, q) => p[0] - q[0]).forEach(([, s]) => add(s, a.loose));
  hull[type] = kept.map((s) => [-s.at[2], s.at[0], -s.at[1], PARTS.indexOf(s.part)].map((v) => Math.round(v * 100) / 100));
  const count = {};
  for (const s of kept) count[s.part] = (count[s.part] || 0) + 1;
  console.log(type, samples.length, 'samples', kept.length, 'points', count, 'bounds', ends.map((s) => s.at.map((v) => v.toFixed(1)).join(' ')).join(' | '));
}
const lines = Object.entries(hull).map(([type, points]) => `  ${type}: [\n${points.reduce((rows, p, i) => ((i % 8 ? (rows[rows.length - 1] += p.join() + ',') : rows.push('    ' + p.join() + ',')), rows), []).join('\n')}\n  ],`);
fs.writeFileSync(new URL('../hull.js', import.meta.url), `// Made by models/build-hull.mjs; do not edit by hand.
// Points on the aircraft skin: forward, right, down (metres) and part number.
export const PARTS = ${JSON.stringify(PARTS)};
export const HULL = {
${lines.join('\n')}
};
`);
