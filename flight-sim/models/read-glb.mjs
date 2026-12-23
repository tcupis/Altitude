// Reads an aircraft's triangles with normals and texture coordinates, in the aircraft frame
// (metres, x starboard, y up, nose -z), for the build scripts here.
import fs from 'node:fs';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';

const READ = { 5120: ['getInt8', 1, 127], 5121: ['getUint8', 1, 255], 5122: ['getInt16', 2, 32767], 5123: ['getUint16', 2, 65535], 5125: ['getUint32', 4, 1], 5126: ['getFloat32', 4, 1] };
// The same frames as RIGS in models.js. The Cessna is turned round, hence the signs.
const A380 = { scale: [79.8 / 79.68066, 24.1 / 24.68445, 72.7 / 72.99805], origin: [0, 0.02411 + (9.5 * 24.68445) / 24.1, 7.3] };
export const C172 = { scale: [-0.875, 0.875, -0.875], origin: [0, 1.483, 0.1] };
const multiply = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0));
function local({ matrix, translation: t = [0, 0, 0], rotation: [x, y, z, w] = [0, 0, 0, 1], scale: s = [1, 1, 1] }) {
  return matrix ?? [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + w * z) * s[0], 2 * (x * z - w * y) * s[0], 0,
    2 * (x * y - w * z) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + w * x) * s[1], 0,
    2 * (x * z + w * y) * s[2], 2 * (y * z - w * x) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    ...t, 1,
  ];
}

export async function triangles(file, { scale: SCALE, origin: ORIGIN } = A380) {
  await MeshoptDecoder.ready;
  const raw = fs.readFileSync(file), size = raw.readUInt32LE(12), json = JSON.parse(raw.subarray(20, 20 + size)), bin = raw.subarray(28 + size);
  const read = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], m = v.extensions?.EXT_meshopt_compression,
      n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type], [get, bytes, unit] = READ[a.componentType];
    let data;
    if (m) {
      data = new Uint8Array(m.count * m.byteStride);
      MeshoptDecoder.decodeGltfBuffer(data, m.count, m.byteStride, new Uint8Array(bin.subarray(m.byteOffset || 0, (m.byteOffset || 0) + m.byteLength)), m.mode, m.filter);
    } else data = new Uint8Array(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength));
    const dv = new DataView(data.buffer, data.byteOffset), stride = v.byteStride || m?.byteStride || n * bytes;
    return Array.from({ length: a.count }, (_, k) => Array.from({ length: n }, (_, c) => {
      const x = dv[get]((a.byteOffset || 0) + k * stride + c * bytes, true);
      return a.normalized ? Math.max(-1, x / unit) : x;
    }));
  };
  const out = [];
  const walk = (i, parent) => {
    const node = json.nodes[i], m = multiply(parent, local(node));
    if (node.mesh != null) for (const p of json.meshes[node.mesh].primitives) {
      const P = read(p.attributes.POSITION).map((v) => [0, 1, 2].map((r) => (m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] - ORIGIN[r]) * SCALE[r]));
      // Every node here is only moved, scaled evenly and turned.
      const N = read(p.attributes.NORMAL).map((v) => {
        const q = [0, 1, 2].map((r) => (m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2]) / SCALE[r]), l = Math.hypot(...q) || 1;
        return q.map((x) => x / l);
      });
      const U = p.attributes.TEXCOORD_0 == null ? P.map(() => [0, 0]) : read(p.attributes.TEXCOORD_0), I = read(p.indices).map((v) => v[0]);
      for (let k = 0; k < I.length; k += 3) {
        const ids = [I[k], I[k + 1], I[k + 2]];
        out.push({ node: node.name, material: json.materials[p.material]?.name, p: ids.map((q) => P[q]), n: ids.map((q) => N[q]), uv: ids.map((q) => U[q]) });
      }
    }
    for (const c of node.children || []) walk(c, m);
  };
  for (const r of json.scenes[json.scene || 0].nodes) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return out;
}
