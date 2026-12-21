// Shapes that stand on an airfield: light aircraft, vehicles, jet bridges, towers,
// light masts, signs and windsocks. One geometry per shape, drawn as instances.
import * as T from 'three';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

const V = (x, y, z) => new T.Vector3(x, y, z);

// Collects coloured parts into one geometry.
class Parts {
  constructor() {
    this.list = [];
  }
  add(g, colour, matrix) {
    g = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    if (matrix) g.applyMatrix4(matrix);
    const c = new T.Color(colour),
      n = g.attributes.position.count,
      a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new T.BufferAttribute(a, 3));
    this.list.push(g);
    return this;
  }
  box(w, h, d, x, y, z, colour, turn = 0) {
    return this.add(new T.BoxGeometry(w, h, d), colour, new T.Matrix4().makeRotationY(turn).setPosition(x, y, z));
  }
  tube(r0, r1, h, x, y, z, colour, sides = 10, along = false) {
    const g = new T.CylinderGeometry(r1, r0, h, sides);
    if (along) g.rotateX(Math.PI / 2);
    return this.add(g, colour, new T.Matrix4().setPosition(x, y, z));
  }
  // A tapered slab between two ribs: each rib is [x, y, z front, z back, thickness].
  blade(a, b, colour) {
    const p = [];
    for (const [x, y, f, k, t] of [a, b]) p.push([x, y, f], [x, y + t / 2, f + (k - f) * 0.35], [x, y, k], [x, y - t / 2, f + (k - f) * 0.35]);
    const upright = Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]);
    if (upright) for (const i of [0, 4]) for (const [j, s] of [[1, 1], [3, -1]]) {
      const [, y, , , t] = i ? b : a;
      p[i + j] = [(i ? b : a)[0] + (s * t) / 2, y, p[i + j][2]];
    }
    const v = [];
    const face = (...k) => {
      for (let i = 2; i < k.length; i++) v.push(...p[k[0]], ...p[k[i - 1]], ...p[k[i]]);
    };
    for (let i = 0; i < 4; i++) face(i, (i + 1) % 4, 4 + ((i + 1) % 4), 4 + i);
    face(4, 5, 6, 7);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    // Draw both windings so mirrored blades are never inside out.
    const back = [];
    for (let i = 0; i < v.length; i += 9) back.push(...v.slice(i, i + 3), ...v.slice(i + 6, i + 9), ...v.slice(i + 3, i + 6));
    g.setAttribute('position', new T.Float32BufferAttribute([...v, ...back], 3));
    g.computeVertexNormals();
    return this.add(g, colour);
  }
  // A body of circles along z: [z, radius, y].
  hull(rings, colour, sides = 16) {
    const p = [],
      at = ([z, r, y], k) => [Math.sin((k / sides) * 2 * Math.PI) * r, y + Math.cos((k / sides) * 2 * Math.PI) * r, z];
    for (let i = 1; i < rings.length; i++)
      for (let k = 0; k < sides; k++) {
        const [a, b, c, d] = [at(rings[i - 1], k), at(rings[i - 1], k + 1), at(rings[i], k + 1), at(rings[i], k)];
        p.push(...a, ...c, ...b, ...a, ...d, ...c);
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
    // Smooth round the body.
    const n = new Float32Array(p.length);
    let j = 0;
    for (let i = 1; i < rings.length; i++)
      for (let k = 0; k < sides; k++)
        for (const [ring, s] of [[i - 1, k], [i, k + 1], [i - 1, k + 1], [i - 1, k], [i, k], [i, k + 1]]) {
          const slope = (rings[i - 1][1] - rings[i][1]) / Math.max(0.01, Math.abs(rings[i][0] - rings[i - 1][0])),
            v = V(Math.sin((s / sides) * 2 * Math.PI), Math.cos((s / sides) * 2 * Math.PI), slope * Math.sign(rings[i][0] - rings[i - 1][0])).normalize();
          v.toArray(n, j);
          void ring;
          j += 3;
        }
    g.setAttribute('normal', new T.BufferAttribute(n, 3));
    return this.add(g, colour);
  }
  done() {
    const g = mergeGeometries(this.list);
    g.computeBoundingSphere();
    return g;
  }
}

// High-wing single, nose along -z.
function lightAircraft() {
  const body = new Parts(),
    livery = new Parts(),
    white = 0xeceeed,
    glass = 0x27343c;
  body.hull([[-3.5, 0.18, 1.28], [-3.3, 0.42, 1.25], [-2.2, 0.56, 1.22], [-0.9, 0.62, 1.25], [0.7, 0.58, 1.3], [2.6, 0.27, 1.42], [4.4, 0.1, 1.52]], white, 10);
  body.box(1.04, 0.62, 1.9, 0, 1.78, -0.45, glass);
  for (const k of [-1, 1]) {
    body.blade([0, 2.14, -1.15, 0.4, 0.22], [k * 5.5, 2.26, -1.02, 0.12, 0.12], white);
    body.blade([k * 0.5, 0.95, -0.55, -0.35, 0.07], [k * 2.5, 2.08, -0.55, -0.35, 0.06], white);
    body.blade([0, 1.5, 3.4, 4.35, 0.08], [k * 1.72, 1.5, 3.65, 4.3, 0.05], white);
    body.add(new T.CylinderGeometry(0.23, 0.23, 0.16, 10).rotateZ(Math.PI / 2), 0x191b1d, new T.Matrix4().setPosition(k * 1.25, 0.23, 0.2));
    body.blade([k * 0.4, 0.85, 0.1, 0.3, 0.08], [k * 1.2, 0.28, 0.12, 0.28, 0.06], white);
    livery.box(0.02, 0.16, 5, k * 0.585, 1.25, -0.2, 0xffffff);
  }
  body.add(new T.CylinderGeometry(0.2, 0.2, 0.14, 10).rotateZ(Math.PI / 2), 0x191b1d, new T.Matrix4().setPosition(0, 0.2, -2.6));
  body.box(0.07, 0.8, 0.07, 0, 0.6, -2.6, 0x777d80);
  body.box(0.13, 1.9, 0.05, 0, 1.28, -3.55, 0x2a2d2f);
  livery.blade([0, 1.5, 2.9, 4.4, 0.09], [0, 2.75, 3.95, 4.75, 0.06], 0xffffff);
  return [body.done(), livery.done()];
}

const wheels = (p, w, z0, z1, r = 0.42) => {
  for (const x of [-w / 2, w / 2]) for (const z of [z0, z1]) p.add(new T.CylinderGeometry(r, r, 0.3, 8).rotateZ(Math.PI / 2), 0x17191b, new T.Matrix4().setPosition(x, r, z));
  return p;
};
// Ground vehicles face -z.
const VEHICLES = {
  tug: () => wheels(new Parts().box(2.6, 0.9, 5.2, 0, 0.95, 0, 0xd9b23c).box(2, 0.8, 1.4, 0, 1.7, -1.2, 0x2a353c), 2.5, -1.7, 1.7, 0.55),
  loader: () => {
    const p = wheels(new Parts().box(1.9, 0.6, 6, 0, 0.75, 0, 0xd7d9d7), 1.8, -2, 2, 0.35);
    return p.add(new T.BoxGeometry(1, 0.22, 8), 0x30363a, new T.Matrix4().makeRotationX(0.22).setPosition(0, 1.9, 0)).box(0.8, 1.1, 0.8, -0.75, 1.6, 2.2, 0x3b4b58);
  },
  bags: () => {
    const p = wheels(new Parts().box(1.5, 0.9, 2.6, 0, 0.85, -6, 0xe0e2df).box(1.3, 0.7, 1, 0, 1.6, -5.6, 0x2a353c), 1.4, -6.9, -5.1, 0.35);
    for (const z of [-2.8, 0.4, 3.6]) {
      wheels(p.box(1.6, 0.16, 2.8, 0, 0.5, z, 0x596268).box(1.7, 0.08, 2.9, 0, 2, z, 0xc9ced0), 1.5, z - 0.9, z + 0.9, 0.24);
      p.box(1.25, 0.7, 2.2, 0, 0.95, z, [0x3e4c63, 0x6a3f38, 0x4d4a44][Math.round(z + 3) % 3]);
    }
    return p;
  },
  fuel: () => wheels(new Parts().box(2.5, 1.9, 2, 0, 1.7, -4.2, 0xe6e8e6).box(2.3, 0.7, 0.1, 0, 2.1, -5.22, 0x27343c).tube(1.2, 1.2, 7.2, 0, 2.05, 0.8, 0xb9c1c4, 14, true).box(2.2, 0.5, 9.4, 0, 0.8, 0, 0x3a4044), 2.3, -3.9, 2.8, 0.5),
  truck: () => wheels(new Parts().box(2.4, 1.8, 1.9, 0, 1.6, -3.2, 0xe6e8e6).box(2.2, 0.7, 0.1, 0, 2, -4.17, 0x27343c).box(2.5, 2.5, 5.2, 0, 2.2, 0.6, 0xdfe2e1).box(2.2, 0.4, 7.6, 0, 0.75, 0, 0x3a4044), 2.2, -2.9, 2.2, 0.45),
};

function tower(scale) {
  const p = new Parts(),
    concrete = 0xbfc0ba,
    s = scale;
  // Unit shaft from 0 to 1, drawn separately so that height can vary.
  const cab = new Parts();
  cab.tube(3.1 * s, 4.9 * s, 3 * s, 0, 1.5 * s, 0, 0xc9cac5, 8);
  cab.tube(4.6 * s, 5.5 * s, 3.2 * s, 0, 4.6 * s, 0, 0x24343d, 8);
  cab.tube(5.8 * s, 5.8 * s, 0.5 * s, 0, 6.45 * s, 0, 0xdcdcd6, 8);
  cab.tube(2 * s, 2 * s, 0.9 * s, 0, 7.1 * s, 0, 0x8f9694, 8);
  cab.tube(0.12, 0.06, 6 * s, 1, 9.5 * s, 0.6, 0xd0d3d1, 5);
  p.tube(3.2 * s, 2.5 * s, 1, 0, 0.5, 0, concrete, 12);
  return [p.done(), cab.done()];
}

const made = new Map();
export const shape = (name) => {
  if (!made.has(name))
    made.set(
      name,
      {
        light: lightAircraft,
        tower: () => tower(1),
        mast: () => [new Parts().tube(0.28, 0.14, 18, 0, 9, 0, 0x9aa0a2, 6).box(2.6, 0.35, 0.7, 0, 18, 0, 0x6f7578).done()],
        bridge: () => [new Parts().box(1, 1, 1, 0, 0, 0, 0xb9bfc1).done()],
        post: () => [new Parts().tube(0.24, 0.24, 1, 0, 0.5, 0, 0x8b9194, 8).done()],
      }[name]?.() || [VEHICLES[name]().done()],
    );
  return made.get(name);
};

export const propMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.08 });

// Instances of one shape. items: [{ matrix, colour }]. Colour tints the last part only.
export function instances(name, items) {
  return shape(name).map((geometry, part, all) => {
    const m = new T.InstancedMesh(geometry, propMaterial, items.length);
    items.forEach((it, i) => {
      m.setMatrixAt(i, it.matrix);
      if (all.length > 1 && part === 1 && it.colour) m.setColorAt(i, new T.Color(it.colour));
    });
    m.castShadow = m.receiveShadow = true;
    m.computeBoundingSphere();
    m.name = 'Airfield ' + name;
    return m;
  });
}

// Signs beside the holding points: red runway boards with the taxiway letter alongside.
export function signs(holds) {
  const boards = new Map(),
    COLUMNS = 4,
    ROWS = 16;
  const cell = (text, style) => {
    const key = style + text;
    if (!boards.has(key) && boards.size < COLUMNS * ROWS) boards.set(key, { text, style, i: boards.size });
    return boards.get(key);
  };
  const p = [],
    uv = [],
    n = [];
  const board = (c, right, face, w, h, b) => {
    const at = (x, y, z) => [c[0] + right[0] * x + face[0] * z, c[1] + y, c[2] + right[1] * x + face[1] * z];
    const quad = (a, b2, c2, d, tex, normal) => {
      for (const [v, t] of [[a, 0], [b2, 1], [c2, 2], [a, 0], [c2, 2], [d, 3]]) {
        p.push(...v);
        uv.push(...tex[t]);
        n.push(...normal);
      }
    };
    const u = (b.i % COLUMNS) / COLUMNS,
      v = 1 - (Math.floor(b.i / COLUMNS) + 1) / ROWS,
      tex = [[u, v], [u + 1 / COLUMNS, v], [u + 1 / COLUMNS, v + 1 / ROWS], [u, v + 1 / ROWS]],
      blank = tex.map(() => [u + 0.002, v + 0.002]),
      f = [face[0], 0, face[1]];
    quad(at(-w / 2, 0.25, 0.15), at(w / 2, 0.25, 0.15), at(w / 2, 0.25 + h, 0.15), at(-w / 2, 0.25 + h, 0.15), tex, f);
    quad(at(w / 2, 0.25, -0.15), at(-w / 2, 0.25, -0.15), at(-w / 2, 0.25 + h, -0.15), at(w / 2, 0.25 + h, -0.15), blank, [-f[0], 0, -f[2]]);
    quad(at(-w / 2, 0.25 + h, 0.15), at(w / 2, 0.25 + h, 0.15), at(w / 2, 0.25 + h, -0.15), at(-w / 2, 0.25 + h, -0.15), blank, [0, 1, 0]);
  };
  for (const h of holds) {
    if (!h.runway) continue;
    // d points at the runway; the board faces the waiting pilot.
    const face = [-h.d[0], h.d[1]],
      right = [h.d[1], h.d[0]],
      wide = h.runway.length > 5 ? 4 : 3;
    const red = cell(h.runway, 'R'),
      own = h.ref && cell(h.ref, 'L');
    if (!red) continue;
    for (const [q, out] of [[h.left, -1], [h.right, 1]]) {
      board(q, right, face, wide, 1.05, red);
      if (own) board([q[0] + right[0] * out * (wide / 2 + 0.9), q[1], q[2] + right[1] * out * (wide / 2 + 0.9)], right, face, 1.7, 1.05, own);
    }
  }
  if (!p.length) return null;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { text, style, i } of boards.values()) {
    const x = (i % COLUMNS) * 256,
      y = Math.floor(i / COLUMNS) * 64;
    ctx.fillStyle = style === 'R' ? '#b5121b' : '#16181a';
    ctx.fillRect(x, y, 256, 64);
    ctx.fillStyle = style === 'R' ? '#fff' : '#f7c928';
    ctx.save();
    ctx.translate(x + 128, y + 35);
    // Boards have different shapes; keep the letters in proportion.
    ctx.scale(style === 'R' ? (text.length > 5 ? 1.02 : 1.35) : 2.4, 1);
    ctx.font = 'bold 50px Arial, Helvetica, sans-serif';
    ctx.fillText(text, 0, 0, style === 'R' ? 235 : 100);
    ctx.restore();
  }
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  const m = new T.Mesh(g, new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.6, side: T.DoubleSide }));
  m.name = 'Airfield signs';
  m.castShadow = true;
  return m;
}

// Striped sock, 3.6 m long, hanging from the origin along +x. Wind bends it up from limp.
const sockMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: T.DoubleSide });
export function windsock() {
  const g = new T.Group(),
    joints = [];
  let parent = g;
  for (let i = 0; i < 5; i++) {
    const part = new T.CylinderGeometry(0.42 - i * 0.05, 0.42 - (i + 1) * 0.05, 0.74, 10, 1, true).rotateZ(Math.PI / 2).translate(0.36, 0, 0),
      c = new T.Color(i % 2 ? 0xf1f0ea : 0xe2561b),
      a = new Float32Array(part.attributes.position.count * 3);
    for (let k = 0; k < a.length; k += 3) c.toArray(a, k);
    part.setAttribute('color', new T.BufferAttribute(a, 3));
    const m = new T.Mesh(part, sockMaterial);
    m.castShadow = true;
    m.position.x = i ? 0.72 : 0;
    parent.add(m);
    joints.push(m);
    parent = m;
  }
  g.rotation.order = 'YXZ';
  g.userData.joints = joints;
  return g;
}
// turn: direction the sock streams, as a rotation about y. knots: wind speed.
export function blow(sock, turn, knots, time) {
  const lift = Math.min(1, knots / 15),
    stir = Math.min(1, knots / 8),
    [first, ...rest] = sock.userData.joints;
  sock.rotation.y = turn + Math.sin(time * 1.3) * 0.12 * stir + Math.sin(time * 3.7) * 0.04 * stir;
  first.rotation.z = -(1 - lift) * 1.25 + Math.sin(time * 2.1) * 0.06 * stir;
  rest.forEach((j, i) => {
    j.rotation.z = -(1 - lift) * 0.08 + Math.sin(time * (5 + lift * 5) - i * 1.1) * 0.09 * stir;
    j.rotation.y = Math.sin(time * (4 + lift * 5) - i * 1.3) * 0.08 * stir;
  });
}
