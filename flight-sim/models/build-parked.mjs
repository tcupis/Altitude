// Builds a380-parked.glb: light copies of the A380 for aircraft parked at airports.
// Needs @gltf-transform/core, /extensions, /functions, meshoptimizer and sharp.
// See CREDITS.md. Usage: node build-parked.mjs a380.glb a380-parked.glb
//
// Meshes: `jumbo` (four engines) and `twin` (outer engines and upper deck windows
// removed, for smaller airliners), each with a `_far` version. Units are metres in
// the proportions of the A380: nose -Z, wheels at y = 0, z = 0 half way along.
// Texture alpha is low where the airline's colour goes.
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [, , source, target] = process.argv;
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(source);

// Published size over modelled size, as in RIGS.a380.frame.
const SCALE = [79.8 / 79.68066, 24.1 / 24.68445, 72.7 / 72.99805],
  MIDDLE = 7.35;
const parts = []; // connected pieces: { v: [[x,y,z,nx,ny,nz,u,v]], i: [], lo, hi, wheel }
for (const node of doc.getRoot().listNodes()) {
  if (!node.getMesh()) continue;
  const m = node.getWorldMatrix(),
    e = [];
  for (const prim of node.getMesh().listPrimitives()) {
    const [P, N, U] = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map((s) => prim.getAttribute(s)),
      I = prim.getIndices().getArray(),
      v = [],
      same = new Map(),
      root = [];
    for (let i = 0; i < P.getCount(); i++) {
      P.getElement(i, e);
      const p = [0, 1, 2].map((r) => m[r] * e[0] + m[4 + r] * e[1] + m[8 + r] * e[2] + m[12 + r]);
      N.getElement(i, e);
      const n = [0, 1, 2].map((r) => (m[r] * e[0] + m[4 + r] * e[1] + m[8 + r] * e[2]) / SCALE[r]),
        l = Math.hypot(...n) || 1;
      U.getElement(i, e);
      v.push([...p, ...n.map((x) => x / l), e[0], e[1]]);
      const k = p.map((x) => Math.round(x * 200)).join();
      if (!same.has(k)) same.set(k, i);
      root.push(same.get(k));
    }
    const find = (i) => {
      while (root[i] !== i) i = root[i] = root[root[i]];
      return i;
    };
    for (let i = 0; i < I.length; i += 3) for (const k of [1, 2]) root[find(I[i + k])] = find(I[i]);
    const groups = new Map();
    for (const i of I) {
      const k = find(i);
      if (!groups.has(k)) groups.set(k, { v: [], i: [], at: new Map(), lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], gear: node.getName() === 'Object_7' });
      const g = groups.get(k);
      if (!g.at.has(i)) {
        g.at.set(i, g.v.length);
        g.v.push(v[i]);
        for (let a = 0; a < 3; a++) {
          g.lo[a] = Math.min(g.lo[a], v[i][a]);
          g.hi[a] = Math.max(g.hi[a], v[i][a]);
        }
      }
      g.i.push(g.at.get(i));
    }
    parts.push(...groups.values());
  }
}

const mid = (p, a) => (p.lo[a] + p.hi[a]) / 2,
  size = (p) => Math.hypot(...p.hi.map((h, a) => h - p.lo[a]));
// Outer engines with their pylons, but not the flap fairing beside them.
const outer = (p) => Math.abs(mid(p, 0)) > 23.5 && Math.abs(mid(p, 0)) < 27.8 && p.lo[2] < 9 && p.hi[2] < 14 && p.lo[1] < 4.9;
// Fan blades and spinners, replaced by a dark disc.
const fan = (p) => !p.gear && p.hi[2] - p.lo[2] < 0.6 && size(p) < 2.2 && Math.abs(mid(p, 0)) > 12 && p.lo[1] < 4.5;
const wheel = (p) => p.gear && p.lo[1] < 0.3 && p.i.length / 3 >= 380;

function simplify(p, ratio, error, detail = 1) {
  const n = p.v.length,
    position = new Float32Array(n * 3),
    other = new Float32Array(n * 5);
  p.v.forEach((v, i) => {
    position.set(v.slice(0, 3), i * 3);
    other.set(v.slice(3), i * 5);
  });
  const want = Math.min(p.i.length, Math.max(12, Math.round((p.i.length * ratio) / 3)) * 3),
    [out] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(p.i), position, 3, other, 5, [0.25, 0.25, 0.25, 4, 4].map((w) => w * detail), null, want, error, detail < 1 ? ['ErrorAbsolute', 'Permissive'] : ['ErrorAbsolute']);
  return { v: p.v, i: [...out] };
}

function disc(x, y, z, r, sides) {
  const v = [[x, y, z, 0, 0, -1, 0.822, 0.957]],
    i = [];
  for (let k = 0; k < sides; k++) {
    const a = (k / sides) * 2 * Math.PI;
    v.push([x + Math.cos(a) * r, y + Math.sin(a) * r, z, 0, 0, -1, 0.822, 0.957]);
    i.push(0, 1 + ((k + 1) % sides), 1 + k);
  }
  return { v, i };
}

function build(twin, far) {
  const v = [],
    out = [];
  const put = (g, place = (q) => q) => {
    const at = new Map();
    for (const k of g.i) {
      if (!at.has(k)) {
        at.set(k, v.length);
        let q = place([...g.v[k]]);
        if (twin) {
          // A smaller airliner has a wider body for its span.
          const x = Math.abs(q[0]);
          q[0] = Math.sign(q[0]) * (x < 3.6 ? x * 1.15 : x + 0.54);
        }
        v.push([q[0] * SCALE[0], q[1] * SCALE[1], (q[2] - MIDDLE) * SCALE[2], ...q.slice(3)]);
      }
      out.push(at.get(k));
    }
  };
  for (const p of parts) {
    if (fan(p) || (twin && outer(p))) continue;
    const tris = p.i.length / 3,
      big = size(p);
    if (wheel(p)) {
      // Far off, only the tyres nearest the outside are seen.
      if (!far) put(simplify(p, 0.06, 1));
      else if (p.i.length / 3 > 700 && (mid(p, 0) > 0 ? p.hi[0] > 6.5 || (p.hi[0] < 4 && p.hi[0] > 3.5) : p.lo[0] < -6.5 || (p.lo[0] > -4 && p.lo[0] < -3.5))) put(simplify(p, 0.02, 1, 0.1));
    }
    else if (far ? big < 3.4 || (p.gear && big < 2.4) || (big < 9 && mid(p, 2) > 5 && Math.abs(mid(p, 0)) < 27) : big < 1.2) continue;
    else if (tris > 5000) put(simplify(p, far ? 0.045 : 0.2, far ? 0.3 : 0.05, far ? 0.15 : 1));
    else {
      const ratio = far ? (big > 12 ? 0.1 : 0.06) : p.gear ? 0.12 : big > 12 ? 0.4 : 0.2;
      put(simplify(p, ratio, far ? 0.4 : 0.08, far ? 0.1 : 1));
    }
  }
  for (const x of twin ? [14.85] : [14.85, 25.65]) {
    const y = x < 20 ? 2.75 : 3.85,
      z = x < 20 ? -4.55 : 3.25;
    for (const k of [-1, 1]) put(disc(k * x, y, z, 1.62, far ? 6 : 14));
  }
  return { v, i: out };
}

const result = new Document(),
  buffer = result.createBuffer(),
  scene = result.createScene();
result.createExtension(EXTTextureWebP).setRequired(true);

// The livery: navy areas take the airline's colour, gold and orange become neutral.
const SIZE = 1024,
  raw = await sharp(doc.getRoot().listTextures()[0].getImage()).removeAlpha().resize(SIZE, SIZE, { kernel: 'lanczos3' }).raw().toBuffer();
async function texture(twin) {
  const px = Buffer.alloc(SIZE * SIZE * 4),
    u = 1400 / SIZE;
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const k = y * SIZE + x;
      let [r, g, b] = raw.subarray(k * 3, k * 3 + 3);
      const X = x * u,
        Y = y * u;
      for (const top of [0, 583.5]) {
        // The upper deck's windows and doors, and the name on the nose.
        if (twin && X > 180 && X < 1003 && Y - top > 262 && Y - top < 348) r = g = b = 246;
        if (X > 155 && X < 205 && Y - top > 183 && Y - top < 198) r = g = b = 246;
      }
      // Green marks inside the engine ducts.
      if (X > 1190 && Y > 1290 && g > r + 25) r = g = b = 75;
      const navy = Math.max(0, Math.min(1, (b - Math.max(r, g) - 12) / 45)),
        warm = r - b > 60 && g > 60 && Y < 1380 && !(X > 250 && X < 600 && Y > 440 && Y < 560) && !(X > 160 && X < 230 && Y > 980 && Y < 1070);
      if (warm) r = g = b = r > 210 ? 238 : 205;
      [r, g, b] = [r, g, b].map((c) => Math.round(c + (255 - c) * navy));
      px.set([r, g, b, Math.round(255 * (1 - 0.75 * navy))], k * 4);
    }
  return sharp(px, { raw: { width: SIZE, height: SIZE, channels: 4 } }).webp({ quality: 84, alphaQuality: 100 }).toBuffer();
}
for (const twin of [false, true]) {
  const name = twin ? 'twin' : 'jumbo',
    map = result.createTexture(name).setMimeType('image/webp').setImage(await texture(twin)),
    material = result.createMaterial(name).setBaseColorTexture(map).setRoughnessFactor(0.35).setMetallicFactor(0);
  for (const far of [false, true]) {
    const { v, i } = build(twin, far),
      get = (type, a, b) => result.createAccessor().setType(type).setArray(new Float32Array(v.flatMap((q) => q.slice(a, b)))).setBuffer(buffer);
    const prim = result.createPrimitive().setMaterial(material).setIndices(result.createAccessor().setType('SCALAR').setArray(new Uint16Array(i)).setBuffer(buffer));
    prim.setAttribute('POSITION', get('VEC3', 0, 3)).setAttribute('NORMAL', get('VEC3', 3, 6)).setAttribute('TEXCOORD_0', get('VEC2', 6, 8));
    const label = name + (far ? '_far' : '');
    scene.addChild(result.createNode(label).setMesh(result.createMesh(label).addPrimitive(prim)));
    console.log(label, i.length / 3, 'triangles', v.length, 'vertices');
  }
}
await result.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(target, result);
