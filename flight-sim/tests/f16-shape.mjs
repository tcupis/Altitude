// The F-16's shape against the published size of the real one, its wheels against the flight
// model, and its folded undercarriage against its belly.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildShape } from '../f16-shape.js';
import { AIRFRAME } from '../structure.js';
import { Flight } from '../physics.js';

const pieces = new Map();
for (const p of buildShape()) pieces.set(p.name, [...(pieces.get(p.name) ?? []), p]);
const points = function* (test, paint) {
  for (const [name, list] of pieces) {
    if (!test.test(name)) continue;
    for (const p of list) if (!paint || p.paint === paint) for (let i = 0; i < p.position.length; i += 3) yield [p.position[i], p.position[i + 1], p.position[i + 2]];
  }
};
const reach = (axis, test, paint) => {
  let lo = Infinity, hi = -Infinity;
  for (const p of points(test, paint)) (lo = Math.min(lo, p[axis])), (hi = Math.max(hi, p[axis]));
  return [lo, hi];
};
const size = (axis, test, paint) => reach(axis, test, paint).reduce((a, b) => b - a);
const near = (what, value, published, slack) => assert.ok(Math.abs(value - published) <= slack, `${what}: ${value.toFixed(3)} m, published ${published} m`);

// Sizes of the F-16C as published, in metres.
near('length', size(2, /./), 15.03, 0.12);
near('span over the missiles', size(0, /./), 10, 0.06);
near('height', size(1, /./), 5.09, 0.12);
near('span of the tailplanes', size(0, /^stab/), 5.58, 0.03);
const middle = ([lo, hi]) => (lo + hi) / 2,
  wheel = (name, axis) => middle(reach(axis, new RegExp(`^${name}$`), 'tyre'));
near('wheel track', wheel('gear_main_R', 0) - wheel('gear_main_L', 0), 2.36, 0.03);
near('wheelbase', wheel('gear_main_R', 2) - wheel('gear_nose', 2), 4, 0.03);

// Both sides are alike, and nothing is broken or too much to draw.
let triangles = 0;
for (const [name, list] of pieces) for (const p of list) {
  triangles += p.index.length / 3;
  assert.ok(p.position.every(Number.isFinite) && p.normal.every(Number.isFinite), name);
  assert.ok(p.index.every((i) => i < p.position.length / 3), name);
  if (name.endsWith('_R')) assert.ok(pieces.has(name.replace(/_R$/, '_L')), name);
}
assert.ok(triangles < 30000, triangles + ' triangles');

// The wheels stand where the flight model puts them.
const { spec } = new Flight('f16');
near('wheels below the centre', -reach(1, /^gear/, 'tyre')[0], spec.cgHeight, 0.02);

// models.js needs a browser, so its table of moving parts is read as text.
const source = readFileSync(new URL('../models.js', import.meta.url), 'utf8'),
  table = source.slice(source.indexOf('build: buildFighter'));
const rig = (node) => new Function('return ' + table.match(new RegExp(`\\{ nodes: \\['${node}'\\].*\\}`))[0])();
for (const [, node] of table.slice(0, table.indexOf('lights:')).matchAll(/nodes: \['(\w+)'\]/g)) assert.ok(pieces.has(node) || pieces.has(node + '_R'), 'moving part ' + node);
for (const [name, part] of Object.entries(AIRFRAME.f16.parts)) for (const node of part.nodes ?? []) assert.ok(pieces.has(node), `${name}: ${node}`);

// Lowest skin over every spot of ground, 2 cm apart.
const CELL = 0.02,
  belly = new Map(),
  spot = (x, z) => Math.round(x / CELL) + ',' + Math.round(z / CELL);
for (const name of ['trunk', 'body', 'flank_R', 'flank_L']) for (const p of pieces.get(name) ?? []) for (let k = 0; k < p.index.length; k += 3) {
  const [a, b, c] = [0, 1, 2].map((i) => [0, 1, 2].map((m) => p.position[p.index[k + i] * 3 + m])),
    apart = (u, v) => Math.hypot(u[0] - v[0], u[2] - v[2]),
    n = Math.min(60, Math.ceil(Math.max(apart(a, b), apart(a, c), apart(b, c)) / CELL) + 1);
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
    const q = a.map((v, m) => v + ((b[m] - v) * i + (c[m] - v) * j) / n),
      s = spot(q[0], q[2]);
    belly.set(s, Math.min(belly.get(s) ?? Infinity, q[1]));
  }
}
const turned = (p, [a, b], angle) => {
  const axis = b.map((v, i) => v - a[i]), long = Math.hypot(...axis),
    [x, y, z] = axis.map((v) => v / long), q = p.map((v, i) => v - a[i]),
    c = Math.cos(angle), s = Math.sin(angle), d = (x * q[0] + y * q[1] + z * q[2]) * (1 - c),
    across = [y * q[2] - z * q[1], z * q[0] - x * q[2], x * q[1] - y * q[0]];
  return [x, y, z].map((n, i) => a[i] + q[i] * c + across[i] * s + n * d);
};
for (const [node, name] of [['gear_nose', 'gear_nose'], ['gear_main', 'gear_main_R']]) {
  const { hinge, gain } = rig(node);
  let out = 0, found = 0;
  for (const p of points(new RegExp(`^${name}$`))) {
    const q = turned(p, hinge, gain),
      skin = belly.get(spot(q[0], q[2]));
    if (skin === undefined) continue;
    found++;
    out = Math.max(out, skin - q[1]);
  }
  assert.ok(found > 500, `${name} folds under the skin`);
  // The main legs turn about a line in the skin itself, so a little shows there until the doors are shut.
  assert.ok(out < 0.07, `${name}, folded, hangs ${(out * 100).toFixed(1)} cm out of the belly`);
}
console.log(`F-16: ${size(2, /./).toFixed(2)} m long, ${size(0, /./).toFixed(2)} m wide, ${size(1, /./).toFixed(2)} m high, ${triangles} triangles.`);
