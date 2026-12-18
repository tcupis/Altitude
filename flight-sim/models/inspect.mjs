// Prints a glTF/GLB node tree with world-space bounds, triangle counts and
// materials, to identify control surfaces, gear, propellers and instruments.
// Usage: node flight-sim/models/inspect.mjs <file.gltf|file.glb> [--flat]
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const flat = process.argv.includes('--flat');
if (!file) {
  console.error('Usage: node inspect.mjs <file.gltf|file.glb> [--flat]');
  process.exit(1);
}
let json;
const bytes = readFileSync(file);
if (bytes.readUInt32LE(0) === 0x46546c67) {
  const length = bytes.readUInt32LE(12);
  json = JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
} else json = JSON.parse(bytes.toString('utf8'));

const multiply = (a, b) => {
  const r = new Array(16).fill(0);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
  return r;
};
const compose = (t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) => {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
};
const apply = (m, [x, y, z]) => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];
const identity = compose();
const total = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], tris: 0 };
const fmt = (v) => v.map((n) => n.toFixed(2)).join(', ');

function meshInfo(meshIndex, world) {
  const mesh = json.meshes[meshIndex];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let tris = 0;
  const materials = new Set();
  for (const p of mesh.primitives) {
    const pos = json.accessors[p.attributes.POSITION];
    const count = p.indices !== undefined ? json.accessors[p.indices].count : pos.count;
    tris += Math.floor(count / 3);
    if (p.material !== undefined) materials.add(json.materials[p.material].name || `#${p.material}`);
    if (!pos.min) continue;
    for (let c = 0; c < 8; c++) {
      const corner = [0, 1, 2].map((a) => ((c >> a) & 1 ? pos.max[a] : pos.min[a]));
      const w = apply(world, corner);
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a], w[a]);
        max[a] = Math.max(max[a], w[a]);
      }
    }
  }
  return { min, max, tris, materials: [...materials] };
}

function walk(index, parent, depth) {
  const node = json.nodes[index];
  const local = node.matrix || compose(node.translation, node.rotation, node.scale);
  const world = multiply(parent, local);
  let line = `${'  '.repeat(flat ? 0 : depth)}[${index}] ${node.name || '(unnamed)'}`;
  if (node.mesh !== undefined) {
    const info = meshInfo(node.mesh, world);
    total.tris += info.tris;
    for (let a = 0; a < 3; a++) {
      total.min[a] = Math.min(total.min[a], info.min[a]);
      total.max[a] = Math.max(total.max[a], info.max[a]);
    }
    const size = info.max.map((v, a) => v - info.min[a]),
      centre = info.max.map((v, a) => (v + info.min[a]) / 2);
    line += ` · ${info.tris} tris · size ${fmt(size)} · centre ${fmt(centre)} · ${info.materials.join(' | ')}`;
  }
  if (node.translation && !flat) line += ` · t(${fmt(node.translation)})`;
  console.log(line);
  for (const child of node.children || []) walk(child, world, depth + 1);
}

const scene = json.scenes[json.scene ?? 0];
for (const root of scene.nodes) walk(root, identity, 0);
console.log(`\nTotal ${total.tris} triangles; bounds min (${fmt(total.min)}) max (${fmt(total.max)}) size (${fmt(total.max.map((v, a) => v - total.min[a]))})`);
console.log(`Materials ${json.materials?.length ?? 0}, textures ${json.textures?.length ?? 0}, images ${json.images?.length ?? 0}, animations ${json.animations?.length ?? 0}`);
for (const [i, image] of (json.images || []).entries()) console.log(`  image ${i}: ${image.uri || image.name || image.mimeType}`);
