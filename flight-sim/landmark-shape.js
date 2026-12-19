// Drawing tools for the landmark models: every shape becomes one merged mesh in
// the vertex format of the city facade shader. Dimensions are in metres.
import * as T from 'three';
import { STYLE } from './geo/buildings.js';

const { PI, sin, cos, sqrt, max, min, abs, hypot } = Math;
export const FLOOD = 7; // plain surface, floodlit after dark
export const C = {
  stone: 0xc9bd9f, pale: 0xcfc7b3, portland: 0xd3cdbd, granite: 0x9a948a, brick: 0x8d6a52,
  dark: 0x43494d, steel: 0xa9b1b4, white: 0xe9e9e4, glass: 0x9fb6bf, deepGlass: 0x5f7680,
  gold: 0xb99a4e, lead: 0x6f7a7e, slate: 0x4c555b, copper: 0x7fa899, iron: 0x73604e,
  orange: 0xc4512e, golden: 0xb5432c, red: 0x9d3f34, grass: 0x4f7a3c, yellow: 0xd9ab2f, road: 0x5c5c5a,
};

export class Shape {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.f = [];
  }
  // Convex polygon; `out` points roughly away from the solid.
  // `smooth` gives a normal per corner for curved surfaces.
  face(pts, out, colour, style = FLOOD, uv, smooth) {
    const [a, b, c] = pts;
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
      ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
      nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const l = hypot(nx, ny, nz);
    if (l < 1e-9) {
      if (pts.length > 3) this.face([pts[0], ...pts.slice(2)], out, colour, style, uv && [uv[0], ...uv.slice(2)], smooth && [smooth[0], ...smooth.slice(2)]);
      return;
    }
    const flip = nx * out[0] + ny * out[1] + nz * out[2] < 0 ? -1 : 1;
    nx *= flip / l;
    ny *= flip / l;
    nz *= flip / l;
    const put = (i) => {
      this.p.push(...pts[i]);
      this.n.push(...(smooth ? smooth[i] : [nx, ny, nz]));
      this.c.push((colour >> 16) / 255, ((colour >> 8) & 255) / 255, (colour & 255) / 255, style / 255);
      this.f.push(...(uv ? uv[i] : [pts[i][0] + pts[i][2], max(0.01, pts[i][1])]));
    };
    for (let i = 1; i < pts.length - 1; i++) (flip > 0 ? [0, i, i + 1] : [0, i + 1, i]).forEach(put);
  }
  sheet(pts, colour, style) {
    this.face(pts, [0, 1, 0.01], colour, style);
    this.face(pts, [0, -1, -0.01], colour, style);
  }
  // Walls between two plan outlines of equal length, split into short bands so
  // facade coordinates and depth stay accurate on tall towers.
  loft(lower, upper, y0, y1, colour, style = FLOOD, { floor = 3.9, bay = 1.8, caps = true, band = 24 } = {}) {
    const bands = max(1, Math.ceil((y1 - y0) / band)),
      n = lower.length,
      mid = [0, 0];
    for (const q of lower) {
      mid[0] += q[0] / n;
      mid[1] += q[1] / n;
    }
    const at = (i, k) => {
      const t = k / bands,
        a = lower[i % n],
        b = upper[i % n];
      return [a[0] + (b[0] - a[0]) * t, y0 + (y1 - y0) * t, a[1] + (b[1] - a[1]) * t];
    };
    let run = 0;
    for (let i = 0; i < n; i++) {
      const a = lower[i],
        b = lower[(i + 1) % n],
        c = upper[i],
        d = upper[(i + 1) % n];
      const width = max(hypot(b[0] - a[0], b[1] - a[1]), hypot(d[0] - c[0], d[1] - c[1])),
        bays = max(1, Math.round(width / bay));
      const out = [(a[0] + b[0] + c[0] + d[0]) / 4 - mid[0], 0, (a[1] + b[1] + c[1] + d[1]) / 4 - mid[1]];
      for (let k = 0; k < bands; k++) {
        const v0 = (y0 + ((y1 - y0) * k) / bands) / floor,
          v1 = (y0 + ((y1 - y0) * (k + 1)) / bands) / floor;
        this.face([at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)], out, colour, style,
          [[run, v0], [run + bays, v0], [run + bays, v1], [run, v1]]);
      }
      run += bays;
    }
    if (caps) this.face(upper.map((q) => [q[0], y1, q[1]]), [0, 1, 0], colour, style === FLOOD ? FLOOD : STYLE.roof);
  }
  box(x, z, w, d, y0, y1, colour, style, options) {
    // Depth is set per vertex, so long decks are laid in short sections.
    const n = max(1, Math.ceil(d / 45));
    for (let i = 0; i < n; i++) {
      const r = rect(w, d / n, x, z - d / 2 + (d / n) * (i + 0.5));
      this.loft(r, r, y0, y1, colour, style, options);
      this.face(r.map((q) => [q[0], y0, q[1]]), [0, -1, 0], colour, STYLE.blank);
    }
  }
  // Turned solid: [radius, height] pairs from the bottom up.
  lathe(profile, sides, colour, style, options = {}) {
    const { x = 0, z = 0, sx = 1, sz = 1, turn = 0 } = options;
    for (let i = 1; i < profile.length; i++)
      this.loft(ring(sides, profile[i - 1][0], turn, x, z, sx, sz), ring(sides, profile[i][0], turn, x, z, sx, sz),
        profile[i - 1][1], profile[i][1], colour, style, { caps: i === profile.length - 1, band: 40, ...options });
  }
  beam(a, b, r, colour, style = FLOOD) {
    const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (d.lengthSq() < 1e-6) return;
    d.normalize();
    const u = new T.Vector3(abs(d.y) > 0.9 ? 1 : 0, abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(),
      v = d.clone().cross(u);
    const at = (q, i) => {
      const k = (i * PI) / 2 + PI / 4,
        s = sin(k) * r * 1.4142,
        c = cos(k) * r * 1.4142;
      return [q[0] + u.x * c + v.x * s, q[1] + u.y * c + v.y * s, q[2] + u.z * c + v.z * s];
    };
    for (let i = 0; i < 4; i++) {
      const k = (i * PI) / 2 + PI / 2;
      this.face([at(a, i), at(a, i + 1), at(b, i + 1), at(b, i)],
        [u.x * cos(k) + v.x * sin(k), u.y * cos(k) + v.y * sin(k), u.z * cos(k) + v.z * sin(k)], colour, style);
    }
  }
  line(points, r, colour) {
    for (let i = 1; i < points.length; i++) this.beam(points[i - 1], points[i], r, colour);
  }
  mesh(material) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('tint', new T.Float32BufferAttribute(this.c, 4));
    g.setAttribute('facade', new T.Float32BufferAttribute(this.f.map((v) => v * 16), 2));
    g.setAttribute('arrival', new T.Float32BufferAttribute(new Float32Array(this.p.length / 3), 1));
    g.computeBoundingSphere();
    const m = new T.Mesh(g, material);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}
export const rect = (w, d, x = 0, z = 0) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
export const ring = (n, r, turn = 0, x = 0, z = 0, sx = 1, sz = 1) =>
  Array.from({ length: n }, (_, i) => [x + cos((i / n) * 2 * PI + turn) * r * sx, z + sin((i / n) * 2 * PI + turn) * r * sz]);
export const steps = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));

// Four-legged lattice tower: `half` gives the half-width at each height.
export function lattice(s, half, leg, levels, colour) {
  const tint = typeof colour === 'function' ? colour : () => colour;
  for (let k = 1; k < levels.length; k++) {
    const y0 = levels[k - 1],
      y1 = levels[k],
      a = half(y0),
      b = half(y1),
      la = leg(y0),
      lb = leg(y1),
      c = tint((y0 + y1) / 2),
      thick = max(0.45, la * 0.07);
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        const foot = (h, l, y) => [[x * h, y, z * h], [x * (h - l), y, z * h], [x * (h - l), y, z * (h - l)], [x * h, y, z * (h - l)]];
        const p = foot(a, min(la, a), y0),
          q = foot(b, min(lb, b), y1);
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          s.beam(p[i], q[i], thick, c);
          s.beam(p[i], q[j], thick * 0.55, c);
          s.beam(p[j], q[i], thick * 0.55, c);
          s.beam(q[i], q[j], thick * 0.6, c);
        }
      }
  }
}

export function suspension(s, { tower, span, side, deck, width, colour, cable = 0.5, masonry, road = C.road }) {
  const x = width / 2,
    sag = deck + 5,
    total = span / 2 + side;
  s.box(0, 0, width, total * 2, deck - 4, deck, colour, FLOOD, { band: 60 });
  s.box(0, 0, width - 2, total * 2 - 1, deck, deck + 0.3, road, STYLE.blank);
  for (const z of [-span / 2, span / 2]) {
    if (masonry) {
      // Two pointed arches through a stone tower.
      for (const px of [-x, 0, x]) s.box(px, z, px ? 7 : 5.5, 15, 0, tower - 12, masonry, FLOOD);
      s.box(0, z, width + 9, 16, tower - 14, tower, masonry, FLOOD);
      s.box(0, z, width + 11, 18, tower, tower + 2, masonry, FLOOD);
      for (const px of [-x / 2, x / 2])
        for (const t of [-1, 1])
          s.face([[px + t * (x / 2), tower - 14, z - 7], [px + t * (x / 2), tower - 26, z - 7], [px, tower - 14, z - 7]], [0, 0, -1], masonry),
          s.face([[px + t * (x / 2), tower - 14, z + 7], [px + t * (x / 2), tower - 26, z + 7], [px, tower - 14, z + 7]], [0, 0, 1], masonry);
    } else {
      const w = max(3, tower * 0.035);
      for (const px of [-x - w / 2, x + w / 2]) s.loft(rect(w * 1.3, w * 1.7, px, z), rect(w * 0.9, w * 1.1, px, z), 0, tower, colour);
      const rungs = [0.45, 0.63, 0.81, 0.98];
      for (const k of rungs) {
        const y = deck + (tower - deck) * (k - 0.2) * 1.25;
        s.box(0, z, width + w, w * 0.8, y - w * 0.7, y + w * 0.7, colour);
      }
    }
  }
  for (const px of [-x, x]) {
    const height = (z) => {
      const q = abs(z);
      if (q <= span / 2) return sag + (tower - sag) * (z / (span / 2)) ** 2;
      const t = (q - span / 2) / side;
      return tower + (deck - tower) * t - sin(t * PI) * (tower - deck) * 0.12;
    };
    s.line(steps(72, (t) => [px, height((t * 2 - 1) * total), (t * 2 - 1) * total]), cable, colour);
    const gap = max(9, span / 60);
    for (let z = -total + gap; z < total; z += gap) if (height(z) > deck + 2) s.beam([px, deck, z], [px, height(z), z], cable * 0.28, colour);
  }
}
