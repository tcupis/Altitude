// The landmarks seen most closely, in finer detail than landmarks.js needs for
// the rest. Same conventions: metres, facing north (-z), x to the east.
import { STYLE } from './geo/buildings.js';
import { C, FLOOD, rect, ring, steps } from './landmark-shape.js';

const { PI, sin, cos, sqrt, max, min, abs, hypot } = Math;
const TAU = PI * 2;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const PANE = 0x2a3036; // unlit glass behind stonework

// A wall plane `off` metres from (x, z), facing d: maps (across, up, out).
const wall = (d, off, x = 0, z = 0) => (a, y, o = 0) => [x + d[0] * (off + o) - d[1] * a, y, z + d[1] * (off + o) + d[0] * a];

// An arched panel on a wall: round or pointed head, `h` to the crown.
function opening(s, at, d, a, y, w, h, { pointed = false, colour = PANE, style = STYLE.blank, out = 0.12, frame, n = 8 } = {}) {
  const r = w / 2,
    head = pointed ? w * 0.95 : r,
    spring = y + h - head;
  const curve = steps(n, (t) => {
    if (!pointed) return [cos(t * PI) * r, spring + sin(t * PI) * r];
    const u = t < 0.5 ? t * 2 : (1 - t) * 2;
    return [(t < 0.5 ? 1 : -1) * r * (1 - u ** 1.7), spring + head * sin((u * PI) / 2)];
  });
  const pts = [[-r, y], [r, y], ...curve];
  s.face(pts.map((p) => at(a + p[0], p[1], out)), [d[0], 0, d[1]], colour, style, pts.map(() => [1, 5]));
  if (frame) {
    const rim = [[r, y], ...curve, [-r, y]];
    for (let i = 1; i < rim.length; i++) s.beam(at(a + rim[i - 1][0], rim[i - 1][1], out), at(a + rim[i][0], rim[i][1], out), frame === true ? 0.22 : frame, C.pale);
  }
}
// A row of openings spread over a width.
const row = (s, at, d, count, span, y, w, h, o) => {
  for (let i = 0; i < count; i++) opening(s, at, d, count > 1 ? (i / (count - 1) - 0.5) * span : 0, y, w, h, o);
};
const pinnacle = (s, x, z, r, y0, y1, y2, colour, top = colour, n = 6) => {
  s.loft(ring(n, r, 0, x, z), ring(n, r, 0, x, z), y0, y1, colour);
  s.loft(ring(n, r * 1.25, 0, x, z), ring(n, 0.06, 0, x, z), y1, y2, top);
};

// Surface of a grid of points with smooth shading.
function skin(s, at, nu, nv, colour, style = FLOOD, { hint, uv, closed = false } = {}) {
  const P = [];
  for (let j = 0; j <= nv; j++) P.push(Array.from({ length: nu + 1 }, (_, i) => at(i / nu, j / nv)));
  const normal = (i, j) => {
    const a = P[j][i > 0 ? i - 1 : closed ? nu - 1 : 0],
      b = P[j][i < nu ? i + 1 : closed ? 1 : nu],
      c = P[max(0, j - 1)][i],
      d = P[min(nv, j + 1)][i];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
      l = hypot(...n) || 1;
    return n.map((k) => k / l);
  };
  const N = P.map((r, j) => r.map((_, i) => normal(i, j)));
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const ids = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]],
        pts = ids.map(([a, b]) => P[b][a]);
      const out = hint((i + 0.5) / nu, (j + 0.5) / nv);
      const nor = ids.map(([a, b]) => {
        const n = N[b][a];
        return n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? n.map((k) => -k) : n;
      });
      s.face(pts, out, typeof colour === 'function' ? colour(i, j) : colour, style, uv && ids.map(([a, b]) => uv(a / nu, b / nv)), nor);
    }
}

// Rose window: dark glass, ring and radiating tracery.
function rose(s, at, d, a, y, r) {
  s.face(steps(23, (t) => at(a + cos((t * TAU * 23) / 24) * r, y + sin((t * TAU * 23) / 24) * r, 0.12)), [d[0], 0, d[1]], 0x2c3344, STYLE.blank, steps(23, () => [1, 5]));
  for (const k of [1, 0.62, 0.24]) s.line(steps(24, (t) => at(a + cos(t * TAU) * r * k, y + sin(t * TAU) * r * k, 0.2)), k === 1 ? 0.4 : 0.16, C.pale);
  for (let i = 0; i < 24; i++) {
    const c = cos((i / 24) * TAU),
      q = sin((i / 24) * TAU),
      from = i % 2 ? 0.62 : 0.24;
    s.beam(at(a + c * r * from, y + q * r * from, 0.2), at(a + c * r, y + q * r, 0.2), 0.12, C.pale);
  }
}

// Tapered tube through [x, y, z, radius] points.
function limb(s, pts, colour, n = 8) {
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]],
      dir = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      l = hypot(...dir) || 1,
      w = dir.map((q) => q / l);
    const u = hypot(w[0], w[1]) > 0.1 ? [w[1], -w[0], 0] : [1, 0, 0],
      lu = hypot(...u),
      U = u.map((q) => q / lu),
      V = [w[1] * U[2] - w[2] * U[1], w[2] * U[0] - w[0] * U[2], w[0] * U[1] - w[1] * U[0]];
    const at = (p, j) => [0, 1, 2].map((k) => p[k] + (U[k] * cos((j / n) * TAU) + V[k] * sin((j / n) * TAU)) * p[3]);
    for (let j = 0; j < n; j++) {
      const k = ((j + 0.5) / n) * TAU;
      s.face([at(a, j), at(a, j + 1), at(b, j + 1), at(b, j)], U.map((q, m) => q * cos(k) + V[m] * sin(k)), colour);
    }
  }
}

export const detailed = {
  elizabeth(s) {
    const gilt = 0xc2a14f,
      iron = 0x3d474c;
    s.box(0, 0, 13.6, 13.6, 0, 5, C.stone);
    s.box(0, 0, 11.6, 11.6, 0, 50, C.stone);
    for (const x of [-5.8, 5.8]) for (const z of [-5.8, 5.8]) s.box(x, z, 1.9, 1.9, 0, 51, C.pale);
    for (const d of DIRS) {
      const at = wall(d, 5.8);
      // Long blind panels between thin ribs, crossed by string courses.
      for (let i = -2; i <= 2; i++) {
        for (const y of [8, 16.5, 25, 33.5, 42]) opening(s, at, d, i * 1.78, y, 1, 7.2, { pointed: true, colour: i % 2 ? 0x8f8570 : 0x55524a, out: 0.06, n: 4 });
        s.beam(at(i * 1.78 + 0.89, 6, 0.12), at(i * 1.78 + 0.89, 50, 0.12), 0.13, C.pale);
      }
      for (const y of [7.2, 15.8, 24.3, 32.8, 41.3, 49.6]) s.beam(at(-5.8, y, 0.2), at(5.8, y, 0.2), 0.2, C.pale);
    }
    // Corbelled clock stage.
    s.loft(rect(11.6, 11.6), rect(14.4, 14.4), 49, 51.5, C.stone, FLOOD, { caps: false });
    s.box(0, 0, 14.4, 14.4, 51.5, 62.5, C.stone);
    for (const x of [-7, 7]) for (const z of [-7, 7]) pinnacle(s, x, z, 1, 50, 65.5, 70, C.pale, gilt);
    for (const d of DIRS) {
      const at = wall(d, 7.2);
      const disc = (r, o, c) => s.face(steps(31, (t) => at(cos((t * TAU * 31) / 32) * r, 57 + sin((t * TAU * 31) / 32) * r, o)), [d[0], 0, d[1]], c);
      s.face([at(-5, 52, 0.05), at(5, 52, 0.05), at(5, 62, 0.05), at(-5, 62, 0.05)], [d[0], 0, d[1]], gilt);
      disc(4.3, 0.12, iron);
      disc(3.95, 0.18, 0xf7f1de);
      disc(2.75, 0.22, 0xebe2c6);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        s.beam(at(sin(a) * 2.9, 57 + cos(a) * 2.9, 0.28), at(sin(a) * 3.75, 57 + cos(a) * 3.75, 0.28), 0.11, iron);
      }
      const hand = (a, l, w) => s.beam(at(-sin(a) * 0.7, 57 - cos(a) * 0.7, 0.4), at(sin(a) * l, 57 + cos(a) * l, 0.4), w, 0x23405c);
      hand(0.9, 3.7, 0.15);
      hand(5.2, 2.4, 0.24);
      // Belfry arcade with the bells behind.
      const up = wall(d, 6.3);
      s.beam(at(-7.2, 62.8, 0.1), at(7.2, 62.8, 0.1), 0.45, gilt);
      row(s, up, d, 7, 10, 63.4, 1.1, 4.9, { pointed: true, n: 4 });
      for (let i = 0; i < 8; i++) s.beam(up((i - 3.5) * 1.67, 63, 0.2), up((i - 3.5) * 1.67, 68.6, 0.2), 0.2, C.pale);
    }
    s.box(0, 0, 12.6, 12.6, 62.5, 69, C.stone);
    s.box(0, 0, 13.6, 13.6, 69, 69.9, gilt);
    const roof = (w0, w1, y0, y1) => s.loft(rect(w0, w0), rect(w1, w1), y0, y1, iron, STYLE.slope);
    roof(13.2, 6.4, 69.9, 79);
    // Gilded dormers in two rows.
    for (const d of DIRS)
      for (const [y, n, off] of [[71.5, 5, 6], [74.5, 3, 4.9]])
        for (let i = 0; i < n; i++) {
          const at = wall(d, off),
            a = (i - (n - 1) / 2) * 2;
          s.face([at(a - 0.55, y), at(a + 0.55, y), at(a, y + 2)], [d[0], 0, d[1]], gilt);
          for (const t of [-1, 1]) s.face([at(a + t * 0.55, y), at(a, y + 2), at(a, y + 2, -1.6), at(a + t * 0.55, y, -1.6)], [-d[1] * t, 0.6, d[0] * t], iron);
        }
    s.box(0, 0, 6.2, 6.2, 79, 83, gilt);
    for (const d of DIRS) row(s, wall(d, 3.1), d, 5, 5, 79.4, 0.75, 3.1, { pointed: true, colour: 0xd8c27a, style: FLOOD, n: 4 });
    roof(7.4, 2, 83, 90.5);
    roof(2, 0.25, 90.5, 94);
    s.lathe([[0.1, 93.6], [0.7, 94.4], [0.1, 95.2]], 8, gilt);
    s.beam([0, 94, 0], [0, 98, 0], 0.12, gilt);
    s.beam([-0.8, 96.6, 0], [0.8, 96.6, 0], 0.1, gilt);
  },

  victoria(s) {
    s.box(0, 0, 20.4, 20.4, 0, 82, C.stone);
    for (const d of DIRS) {
      const at = wall(d, 10.2);
      opening(s, at, d, 0, 0, 10, 19, { pointed: true, frame: 0.5, colour: 0x3a342c });
      for (const [y, h] of [[23, 15], [42, 15], [61, 17]]) {
        row(s, at, d, 3, 10.4, y, 3.4, h, { pointed: true, frame: 0.25 });
        for (const a of [-5.2, 0, 5.2]) s.beam(at(a, y, 0.2), at(a, y + h - 2, 0.2), 0.14, C.pale);
        s.beam(at(-9, y - 1.6, 0.25), at(9, y - 1.6, 0.25), 0.45, C.pale);
      }
      for (let i = -3; i <= 3; i++) {
        const p = at(i * 2.4, 0, -0.4);
        pinnacle(s, p[0], p[2], 0.35, 82, 84.5, 87, C.pale);
      }
      s.beam(at(-9, 83), at(9, 83), 0.5, C.pale);
    }
    for (const x of [-10.4, 10.4])
      for (const z of [-10.4, 10.4]) {
        s.loft(ring(8, 2.9, 0.39, x, z), ring(8, 2.7, 0.39, x, z), 0, 90, C.pale);
        for (const y of [21, 40, 59, 80, 89]) s.loft(ring(8, 3.2, 0.39, x, z), ring(8, 3.2, 0.39, x, z), y, y + 1, C.stone);
        s.loft(ring(8, 2.9, 0.39, x, z), ring(8, 0.4, 0.39, x, z), 90, 97, C.slate);
        s.lathe([[0.3, 96.5], [0.8, 97.5], [0.1, 99.5]], 6, C.gold, FLOOD, { x, z });
      }
    s.loft(rect(17, 17), rect(5, 5), 82, 88, C.lead, STYLE.slope);
    s.lathe([[0.4, 88], [0.15, 120]], 6, C.white);
  },

  towerBridge(s) {
    const blue = 0x5f93ac,
      trim = C.white,
      stone = 0xbfb398,
      road = 10;
    // Bascules and side spans: blue girders with a white lattice.
    const girder = (x, z0, z1, y0, y1) => {
      const n = max(1, Math.round((z1 - z0) / 4));
      for (const y of [y0, y1]) s.beam([x, y, z0], [x, y, z1], 0.28, blue);
      for (let i = 0; i < n; i++) {
        const a = z0 + ((z1 - z0) * i) / n,
          b = z0 + ((z1 - z0) * (i + 1)) / n;
        s.beam([x, y0, a], [x, y1, b], 0.13, trim);
        s.beam([x, y1, a], [x, y0, b], 0.13, trim);
        s.beam([x, y0, a], [x, y1, a], 0.16, blue);
      }
    };
    s.box(0, 0, 15, 62, road - 1, road, blue);
    s.box(0, 0, 13, 282, road, road + 0.2, C.road, STYLE.blank);
    for (const x of [-7.6, 7.6]) {
      girder(x, -31, 31, road - 0.6, road + 1.5);
      for (const t of [-1, 1]) s.sheet([[x, road - 0.6, t * 31], [x, road - 7, t * 31], [x, road - 2.2, t * 12], [x, road - 0.6, 0]], blue, FLOOD);
    }
    for (const t of [-1, 1]) {
      const z = t * 41;
      s.box(0, t * 95.5, 16, 91, road - 1.6, road, blue);
      for (const x of [-8, 8]) girder(x, min(t * 51, t * 139), max(t * 51, t * 139), road - 1, road + 1.4);
      // Granite pier with pointed cutwaters.
      const hull = (k) => [[-30, 0], [-19, -10.5], [19, -10.5], [30, 0], [19, 10.5], [-19, 10.5]].map(([a, b]) => [a * k, b * k + z]);
      s.loft(hull(1), hull(1), -6, 6.4, C.granite);
      s.loft(hull(1.04), hull(1.04), 6.4, 8, C.stone);
      // Tower: legs either side of the roadway, then three storeys above.
      for (const x of [-7.9, 7.9]) s.box(x, z, 4.6, 17, 8, 21, stone);
      for (const f of [-1, 1]) {
        const at = wall([0, f], 8.5, 0, z),
          arch = steps(10, (k) => [cos(k * PI) * 5.6, 15 + sin(k * PI) * 5]);
        for (let i = 0; i < 10; i++) s.face([at(arch[i][0], 21), at(arch[i + 1][0], 21), at(...arch[i + 1]), at(...arch[i])], [0, 0, f], stone);
      }
      s.face([[-5.6, 20, z - 8.5], [5.6, 20, z - 8.5], [5.6, 20, z + 8.5], [-5.6, 20, z + 8.5]], [0, -1, 0], C.granite);
      s.box(0, z, 20.4, 17, 21, 47, stone);
      for (const d of DIRS) {
        const side = d[0] !== 0,
          at = wall(d, side ? 10.2 : 8.5, 0, z),
          wide = side ? 9.5 : 12;
        for (const y of [21, 30.2, 39.4, 46.6]) s.beam(at(-wide / 2 - 2, y, 0.2), at(wide / 2 + 2, y, 0.2), 0.35, C.pale);
        row(s, at, d, side ? 2 : 3, side ? 5 : 8, 22.6, 2, 6, { pointed: true, frame: 0.18, n: 6 });
        row(s, at, d, side ? 2 : 3, side ? 5 : 8, 31.6, 2, 6.2, { pointed: true, frame: 0.18, n: 6 });
        row(s, at, d, side ? 3 : 5, side ? 6 : 9, 40.6, 1.2, 4.8, { pointed: true, frame: 0.14, n: 6 });
        // Gable with its own window, on each side of the roof.
        const g = side ? 3 : 4;
        s.face([at(-g, 47), at(g, 47), at(g, 50), at(0, 56), at(-g, 50)], [d[0], 0, d[1]], stone);
        for (const q of [-1, 1]) {
          s.face([at(q * g, 50), at(0, 56), at(0, 56, -6), at(q * g, 50, -6)], [-d[1] * q, 0.8, d[0] * q], C.slate, STYLE.slope);
          s.face([at(q * g, 47), at(q * g, 50), at(q * g, 50, -4), at(q * g, 47, -4)], [-d[1] * q, 0, d[0] * q], stone);
        }
        opening(s, at, d, 0, 48, 1.8, 4.6, { pointed: true, frame: 0.14, n: 6 });
      }
      for (const x of [-10.2, 10.2])
        for (const k of [-8.5, 8.5]) {
          const tube = (r0, r1, y0, y1, c, style) => s.loft(ring(8, r0, 0.39, x, z + k), ring(8, r1, 0.39, x, z + k), y0, y1, c, style);
          tube(2.1, 2.1, 8, 49, C.pale);
          for (const y of [20.6, 30, 39, 46.4, 48.6]) tube(2.4, 2.4, y, y + 0.7, stone);
          tube(2.4, 0.1, 49.3, 57.5, C.slate, STYLE.slope);
          s.lathe([[0.1, 57.2], [0.4, 57.9], [0.05, 59.6]], 5, C.gold, FLOOD, { x, z: z + k });
        }
      s.loft(rect(16.5, 13.5, 0, z), rect(4.2, 2.6, 0, z), 47, 59, C.slate, STYLE.slope);
      s.box(0, z, 3.6, 2.4, 59, 61, C.pale);
      s.loft(rect(3.6, 2.4, 0, z), rect(0.1, 0.1, 0, z), 61, 65, C.gold);
      // Suspension chains: deep crescent trusses from tower to abutment.
      for (const x of [-8.6, 8.6]) {
        const link = (z0, y0, z1, y1, belly) => {
          const n = 12,
            along = (k, sag) => [x, y0 + (y1 - y0) * k - sin(k * PI) * sag, t * (z0 + (z1 - z0) * k)],
            top = steps(n, (k) => along(k, belly * 0.35)),
            low = steps(n, (k) => along(k, belly));
          s.line(top, 0.34, blue);
          s.line(low, 0.34, blue);
          for (let i = 0; i < n; i++) {
            s.beam(top[i], low[i + 1], 0.14, trim);
            if (low[i][1] > road + 1.5) s.beam(low[i], [x, road + 1, low[i][2]], 0.1, trim);
          }
        };
        link(50, 45, 112, 13, 9);
        link(112, 13, 136, 25, 3);
      }
      // Abutment tower.
      for (const x of [-8, 8]) s.box(x, t * 140, 4, 10, -2, 22, stone);
      s.box(0, t * 140, 20, 10, 17, 24, stone);
      s.loft(rect(19, 9, 0, t * 140), rect(9, 1, 0, t * 140), 24, 31, C.slate, STYLE.slope);
      for (const x of [-10, 10]) for (const k of [-5, 5]) pinnacle(s, x, t * 140 + k, 1.1, 0, 26, 31, C.pale, C.slate, 8);
      for (const d of [DIRS[0], DIRS[2]]) row(s, wall(d, 5, 0, t * 140), d, 3, 9, 18.5, 1.4, 4, { pointed: true, n: 6 });
    }
    // High-level walkways.
    for (const x of [-6, 6]) {
      s.box(x, 0, 3.2, 65, 42.2, 45.6, 0xdfe6e8, STYLE.office, { floor: 3.4, bay: 2.4 });
      s.loft(rect(3.6, 65, x, 0), rect(0.6, 65, x, 0), 45.6, 46.9, C.lead);
      for (const q of [-1.7, 1.7]) {
        girder(x + q, -32.5, 32.5, 41.4, 46);
        for (const t of [-1, 1]) s.line(steps(6, (k) => [x + q, 41.4 - 6 * (1 - k) ** 2, t * (32.5 - k * 14)]), 0.22, blue);
      }
    }
  },

  paul(s) {
    const stone = C.portland,
      lead = 0x76838a;
    // Two storeys of pilasters and round-headed windows all the way round.
    const block = (x, z, w, d) => {
      s.box(x, z, w, d, 0, 33, stone);
      s.box(x, z, w + 1.4, d + 1.4, 16.2, 17.4, C.pale);
      s.box(x, z, w + 1.8, d + 1.8, 31.8, 33.4, C.pale);
      for (const q of DIRS) {
        const along = q[0] ? d : w,
          at = wall(q, (q[0] ? w : d) / 2, x, z),
          n = max(1, Math.floor(along / 7.4));
        for (let i = 0; i < n; i++) {
          const a = ((i + 0.5) / n - 0.5) * along;
          opening(s, at, q, a, 5.5, 2.6, 7.6, { frame: 0.2 });
          opening(s, at, q, a, 21, 2.4, 7, { frame: 0.2, colour: 0x8d8778 });
        }
        for (let i = 0; i <= n; i++)
          for (const k of [-0.8, 0.8]) {
            const a = max(-along / 2 + 0.5, min(along / 2 - 0.5, (i / n - 0.5) * along + k));
            s.beam(at(a, 1, 0.15), at(a, 31.8, 0.15), 0.5, C.pale);
          }
      }
    };
    block(0, 10, 37, 118);
    block(0, -6, 74, 30);
    s.box(0, -58, 30, 18, 0, 33, stone);
    s.lathe([[10, 0], [10, 33], [8, 36], [1, 39]], 14, stone, FLOOD, { z: -68 });
    for (const x of [-37, 37]) s.lathe([[8.5, 0], [8.5, 17], [7, 19], [1, 20]], 14, C.pale, FLOOD, { x, z: -6 });
    s.loft(rect(14, 130, 0, 2), rect(0.5, 130, 0, 2), 33, 39, lead, STYLE.slope);
    s.loft(rect(72, 13, 0, -6), rect(72, 0.5, 0, -6), 33, 39, lead, STYLE.slope);
    // Drum, peristyle and dome.
    const dome = (list, n, c) => s.lathe(list, n, c, FLOOD, { z: -6 });
    dome([[22, 30], [22, 41], [20, 41.4], [16.8, 41.5], [16.8, 56]], 32, stone);
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * TAU,
        d = [cos(a + PI / 32), sin(a + PI / 32)];
      s.lathe([[0.85, 41.4], [0.7, 53]], 6, C.pale, FLOOD, { x: cos(a) * 20.2, z: sin(a) * 20.2 - 6 });
      opening(s, wall(d, 16.75, 0, -6), d, 0, 43.5, 1.5, 7, { colour: i % 4 ? PANE : 0x9a9382, n: 6 });
      opening(s, wall(d, 17.05, 0, -6), d, 0, 57.5, 1.3, 3, { n: 4 });
    }
    dome([[21.4, 53], [21.6, 55.4], [19.6, 56], [17.2, 56.1], [17.1, 62.5], [17.6, 63.4], [16.9, 63.6]], 32, stone);
    const shell = (v) => [16.8 * cos(v * 1.32) ** 0.94, 63.5 + sin(v * 1.32) * 22.6];
    skin(s, (u, v) => [cos(u * TAU) * shell(v)[0], shell(v)[1], sin(u * TAU) * shell(v)[0] - 6], 32, 12, lead, FLOOD, { hint: (u) => [cos(u * TAU), 0.4, sin(u * TAU)], closed: true });
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * TAU;
      s.line(steps(6, (v) => [cos(a) * (shell(v)[0] + 0.1), shell(v)[1], sin(a) * (shell(v)[0] + 0.1) - 6]), 0.2, 0x8a969b);
    }
    dome([[4.6, 85], [4.8, 87], [3.2, 87.2], [3.1, 95], [4, 95.6], [2.6, 97], [2.2, 101], [0.9, 104]], 12, stone);
    for (const d of DIRS) opening(s, wall(d, 3.15, 0, -6), d, 0, 88, 1.6, 6);
    dome([[0.2, 103.8], [1.1, 104.8], [1.1, 105.6], [0.1, 106.6]], 10, C.gold);
    s.beam([0, 106, -6], [0, 111, -6], 0.2, C.gold);
    s.beam([-1.3, 109.3, -6], [1.3, 109.3, -6], 0.2, C.gold);
    // West front: two tiers of paired columns, a pediment and the towers.
    const west = DIRS[2],
      at = wall(west, 78);
    s.box(0, 72, 54, 12, 0, 33, stone);
    s.box(0, 76, 40, 12, 0, 3, C.granite);
    for (const [y0, y1, n, span] of [[3, 16, 6, 27], [18, 30, 4, 18]]) {
      for (let i = 0; i < n; i++) for (const k of [-1, 1]) s.lathe([[0.95, y0], [0.8, y1]], 8, C.pale, FLOOD, { x: (i / (n - 1) - 0.5) * span + k * 1.1, z: 80.4 });
      s.box(0, 79.6, span + 5, 4, y1, y1 + 2.2, C.pale);
      s.face([at(-span / 2 - 1.5, y0, 0.1), at(span / 2 + 1.5, y0, 0.1), at(span / 2 + 1.5, y1, 0.1), at(-span / 2 - 1.5, y1, 0.1)], [0, 0, 1], 0x6a6459, STYLE.blank);
    }
    s.face([[-12, 32.2, 81.8], [12, 32.2, 81.8], [0, 39.5, 81.8]], [0, 0, 1], C.pale);
    for (const t of [-1, 1]) s.face([[t * 12, 32.2, 81.8], [0, 39.5, 81.8], [0, 39.5, 66], [t * 12, 32.2, 66]], [t, 1, 0], lead, STYLE.slope);
    for (const x of [-21, 21]) {
      s.box(x, 74, 12, 12, 0, 39, stone);
      s.box(x, 74, 13, 13, 38, 39.4, C.pale);
      for (const d of DIRS) opening(s, wall(d, 6, x, 74), d, 0, 20, 3, 9, { frame: 0.25 });
      opening(s, wall(west, 6, x, 74), west, 0, 33, 3.4, 3.4, { colour: 0xd9d2bd, style: FLOOD });
      s.lathe([[4.2, 39], [4.2, 52], [5, 52.6], [3.8, 53.2], [3.6, 57], [2.8, 60], [1.2, 62], [1, 64], [0.1, 65]], 12, stone, FLOOD, { x, z: 74 });
      for (let i = 0; i < 12; i++) s.lathe([[0.5, 39.4], [0.45, 51.8]], 5, C.pale, FLOOD, { x: x + cos((i / 12) * TAU) * 5, z: 74 + sin((i / 12) * TAU) * 5 });
      s.lathe([[0.1, 64.6], [0.6, 65.6], [0.1, 67]], 6, C.gold, FLOOD, { x, z: 74 });
    }
  },

  arc(s) {
    const stone = 0xd0c3a2,
      relief = 0xa08f6a,
      X = 22.4,
      Z = 11.1,
      a = 7.3,
      b = 4.2,
      top = 36.5;
    // The great arch along z, crossed by a lower one along x.
    const great = steps(16, (t) => [cos(t * PI) * a, 21.9 + sin(t * PI) * a]),
      cross = steps(12, (t) => [cos(t * PI) * b, 14.5 + sin(t * PI) * b]);
    for (const f of [-1, 1]) {
      for (const e of [-1, 1]) {
        s.face([[e * a, 0, f * Z], [e * X, 0, f * Z], [e * X, top, f * Z], [e * a, top, f * Z]], [0, 0, f], stone);
        s.face([[e * X, 0, f * b], [e * X, 0, f * Z], [e * X, top, f * Z], [e * X, top, f * b]], [e, 0, 0], stone);
        s.face([[e * a, 0, f * b], [e * a, 0, f * Z], [e * a, 21.9, f * Z], [e * a, 21.9, f * b]], [-e, 0, 0], stone);
        s.face([[e * a, 0, f * b], [e * X, 0, f * b], [e * X, 14.5, f * b], [e * a, 14.5, f * b]], [0, 0, -f], stone);
        // Sculptured groups on each pier, on their own pedestals.
        const x = e * 14.8,
          z = f * (Z + 0.9);
        s.box(x, z, 7.4, 2.2, 0, 6.4, stone);
        s.box(x, z, 8, 2.6, 6.2, 7, C.pale);
        for (const [dx, foot, h, r, k] of [[-2, 7, 7, 0.9, 0], [-0.7, 7, 9, 1, 0.5], [0.9, 7, 8.2, 1, 0.4], [2.2, 7, 6.2, 0.9, 0], [0, 12.5, 6.1, 0.9, -0.4]])
          s.lathe([[r, 0], [r * 1.15, 0.3], [r * 0.7, 0.62], [r * 0.95, 0.8], [r * 0.45, 0.9], [r * 0.2, 1]].map(([q, y]) => [q, foot + y * h]), 7, relief, FLOOD, { x: x + dx, z: z + f * k });
        for (const t of [-1, 1]) s.beam([x, 17.5, z], [x + t * 3.2, 16, z], 0.5, relief);
        s.box(x, f * (Z + 0.1), 9, 0.5, 22.6, 28.6, relief);
        s.box(x, f * (Z + 0.2), 9.8, 0.5, 21.6, 22.5, C.pale);
      }
      for (let i = 0; i < 16; i++) {
        const [p, q] = [great[i], great[i + 1]];
        s.face([[p[0], top, f * Z], [q[0], top, f * Z], [q[0], q[1], f * Z], [p[0], p[1], f * Z]], [0, 0, f], stone);
        s.beam([p[0] * 1.06, p[1] + 0.3, f * (Z + 0.15)], [q[0] * 1.06, q[1] + 0.3, f * (Z + 0.15)], 0.45, C.pale);
      }
      for (let i = 0; i < 12; i++) {
        const [p, q] = [cross[i], cross[i + 1]];
        s.face([[f * X, top, p[0]], [f * X, top, q[0]], [f * X, q[1], q[0]], [f * X, p[1], p[0]]], [f, 0, 0], stone);
        s.face([[f * a, 21.9, p[0]], [f * a, 21.9, q[0]], [f * a, q[1], q[0]], [f * a, p[1], p[0]]], [-f, 0, 0], stone);
        s.face([[f * a, p[1], p[0]], [f * a, q[1], q[0]], [f * X, q[1], q[0]], [f * X, p[1], p[0]]], [0, -1, -p[0] * 0.2], relief);
        s.beam([f * (X + 0.15), p[1] + 0.2, p[0] * 1.08], [f * (X + 0.15), q[1] + 0.2, q[0] * 1.08], 0.35, C.pale);
      }
    }
    for (let i = 0; i < 16; i++) s.face([[...great[i], -Z], [...great[i + 1], -Z], [...great[i + 1], Z], [...great[i], Z]], [-great[i][0] * 0.2, -1, 0], relief);
    // Frieze, cornice and attic.
    s.box(0, 0, 2 * X + 0.8, 2 * Z + 0.8, 33, 36.5, relief);
    for (const f of [-1, 1]) for (let i = 0; i < 40; i++) s.box((i - 19.5) * 1.12, f * (Z + 0.5), 0.55, 0.4, 33.4, 34.6 + 0.9 * abs(sin(i * 2.3)), stone);
    s.box(0, 0, 48.4, 25.8, 36.5, 38.6, C.pale);
    s.box(0, 0, 47.2, 24.6, 35.8, 36.5, stone);
    s.box(0, 0, 44.6, 22, 38.6, 47.2, stone);
    for (const d of DIRS) {
      const along = d[0] ? 20 : 42.6,
        at = wall(d, d[0] ? 22.3 : 11),
        n = d[0] ? 5 : 11;
      for (let i = 0; i < n; i++) {
        const u = ((i + 0.5) / n - 0.5) * along;
        s.face(steps(11, (t) => at(u + cos((t * TAU * 11) / 12) * 1.25, 42.8 + sin((t * TAU * 11) / 12) * 1.25, 0.25)), [d[0], 0, d[1]], relief);
        s.beam(at(u + along / n / 2, 39, 0.15), at(u + along / n / 2, 46.8, 0.15), 0.3, C.pale);
      }
    }
    s.box(0, 0, 46, 23.4, 47.2, 48.4, C.pale);
    s.box(0, 0, 44, 21.4, 48.4, 49.5, stone);
  },

  notreDame(s) {
    const stone = 0xcfc2a4,
      lead = 0x7d878b;
    s.box(0, 4, 13, 100, 0, 33, stone);
    s.box(0, 6, 39, 96, 0, 10.5, stone);
    s.box(0, 6, 26, 96, 10.5, 19, stone);
    s.box(0, -6, 48, 14, 0, 33, stone);
    // Rounded east end.
    s.lathe([[19.5, 0], [19.5, 10.5], [13, 11], [13, 19], [6.6, 19.4], [6.6, 33], [0.5, 42.5]], 16, stone, FLOOD, { z: -46 });
    s.loft(rect(14.4, 102, 0, 5), rect(0.4, 102, 0, 5), 33, 43, lead, STYLE.slope);
    s.loft(rect(49, 13, 0, -6), rect(49, 0.4, 0, -6), 33, 42.5, lead, STYLE.slope);
    for (const t of [-1, 1]) {
      const d = [t, 0];
      for (let i = 0; i < 12; i++) {
        const z = 48 - i * 8.2;
        if (abs(z + 6) < 9) continue;
        opening(s, wall(d, 6.5, 0, z), d, 0, 21, 3.6, 10, { pointed: true, frame: 0.2, n: 6 });
        opening(s, wall(d, 19.5, 0, z), d, 0, 2.5, 3.6, 7, { pointed: true, frame: 0.18, n: 6 });
        opening(s, wall(d, 13, 0, z), d, 0, 12, 2.8, 5.6, { pointed: true, n: 6 });
        // Flying buttresses rise from tall piers.
        const q = z - 4.1;
        s.box(t * 20, q, 3, 1.5, 0, 22, stone);
        pinnacle(s, t * 20, q, 0.8, 22, 24.5, 29, C.pale);
        s.line(steps(5, (k) => [t * (19 - 12.4 * k), 20 + 8.5 * sin((k * PI) / 2), q]), 0.5, stone);
      }
      // Transept fronts with their rose windows.
      const at = wall(d, 24, 0, -6);
      s.face([at(-7, 33), at(7, 33), at(0, 43)], [t, 0, 0], stone);
      rose(s, at, d, 0, 24, 5.6);
      opening(s, at, d, 0, 0, 5, 10, { pointed: true, frame: 0.3, colour: 0x4a3f34 });
      row(s, at, d, 5, 9, 12, 1.5, 5, { pointed: true, n: 5 });
      for (const z of [-13, 1]) pinnacle(s, t * 24, z, 1.1, 0, 36, 43, C.pale);
    }
    for (let i = 0; i < 9; i++) {
      const a = PI + ((i + 0.5) / 9) * PI,
        c = cos(a),
        q = sin(a),
        px = c * 22,
        pz = q * 22 - 46;
      s.box(px, pz, 1.8, 1.8, 0, 20, stone);
      pinnacle(s, px, pz, 0.7, 20, 22, 26, C.pale);
      s.line(steps(5, (k) => [c * (22 - 15 * k), 18 + 10 * sin((k * PI) / 2), q * (22 - 15 * k) - 46]), 0.45, stone);
      opening(s, wall([c, q], 6.4, 0, -46), [c, q], 0, 21, 2, 10, { pointed: true, n: 6 });
      opening(s, wall([c, q], 19.2, 0, -46), [c, q], 0, 3, 3.4, 6.5, { pointed: true, n: 6 });
    }
    // West front.
    const d = DIRS[2],
      at = wall(d, 67);
    s.box(0, 60.5, 41, 13, 0, 45, stone);
    for (const x of [-13.7, 13.7]) {
      s.box(x, 60.5, 13.4, 13, 45, 68, stone);
      for (const q of DIRS) {
        const face = wall(q, q[0] ? 6.7 : 6.5, x, 60.5);
        row(s, face, q, 2, 4.8, 48, 2.7, 16, { pointed: true, frame: 0.3 });
        s.beam(face(-6.8, 67.6, 0.4), face(6.8, 67.6, 0.4), 0.7, C.pale);
      }
      s.box(x, 60.5, 13.8, 13.4, 68, 69.2, C.pale);
      for (const a of [-6.6, 6.6]) for (const b of [-6.4, 6.4]) s.box(x + a, 60.5 + b, 1.7, 1.7, 0, 69, C.pale);
    }
    for (const [x, w] of [[-13.7, 6], [0, 7], [13.7, 6]]) {
      for (const [k, c] of [[0, C.pale], [0.8, 0xa89a7c], [1.6, 0x4a3a2c]]) opening(s, at, d, x, 0, w - k * 1.4, 11 - k, { pointed: true, colour: c, out: 0.1 + k * 0.12, style: k < 1 ? FLOOD : STYLE.blank });
      if (x) opening(s, at, d, x, 22, 5.6, 11, { pointed: true, frame: 0.35 });
    }
    // Gallery of kings, rose and the open arcade between the towers.
    for (const y of [14, 18.6, 33.8, 44.6]) s.beam(at(-20.5, y, 0.35), at(20.5, y, 0.35), 0.5, C.pale);
    for (let i = 0; i < 28; i++) {
      const a = (i - 13.5) * 1.46;
      opening(s, at, d, a, 14.6, 1, 3.6, { n: 4 });
      s.beam(at(a, 14.6, 0.35), at(a, 17.4, 0.35), 0.3, C.pale);
    }
    rose(s, at, d, 0, 26.4, 5.4);
    row(s, at, d, 20, 38, 35.4, 1.5, 8.2, { pointed: true, n: 5 });
    for (let i = 0; i < 21; i++) s.beam(at((i - 10) * 2, 35, 0.3), at((i - 10) * 2, 44, 0.3), 0.2, C.pale);
    // The spire, with its saints below.
    s.lathe([[3, 38], [2.6, 50], [3, 50.5], [2, 56], [2.2, 56.5], [0.15, 93]], 8, lead, FLOOD, { z: -6 });
    for (let i = 0; i < 8; i++) pinnacle(s, cos(i * 0.785) * 2.9, sin(i * 0.785) * 2.9 - 6, 0.3, 48, 52, 57, lead, lead, 4);
    s.beam([0, 93, -6], [0, 96, -6], 0.12, C.gold);
    s.beam([-0.8, 94.7, -6], [0.8, 94.7, -6], 0.1, C.gold);
  },

  liberty(s) {
    const green = 0x83b09c,
      shade = 0x6f9c8a,
      stone = 0xc2b79b;
    // Eleven-pointed fort, then the stepped plinth and the pedestal.
    const star = (k) => Array.from({ length: 22 }, (_, i) => [cos((i / 22) * TAU) * (i % 2 ? 47 : 34) * k, sin((i / 22) * TAU) * (i % 2 ? 47 : 34) * k]);
    s.loft(star(1), star(1), -4, 8, C.granite);
    s.loft(star(0.97), star(0.97), 8, 8.6, C.grass, STYLE.blank);
    s.loft(rect(30, 30), rect(27, 27), 8, 14, stone);
    s.loft(rect(23, 23), rect(19.8, 19.8), 14, 20, stone);
    s.loft(rect(18.8, 18.8), rect(15.6, 15.6), 20, 42, stone);
    for (const y of [20, 25, 38.5]) s.box(0, 0, 20 - (y - 20) * 0.14, 20 - (y - 20) * 0.14, y, y + 1, C.pale);
    for (const d of DIRS) {
      const at = wall(d, 8.4);
      for (let i = 0; i < 4; i++) s.beam(at((i - 1.5) * 2.5, 28, 0.5), at((i - 1.5) * 2.5, 37.4, 0.1), 0.45, C.pale);
      for (let i = -1; i <= 1; i++) s.face([at(i * 2.5 - 0.8, 28, 0.45), at(i * 2.5 + 0.8, 28, 0.45), at(i * 2.5 + 0.8, 37, 0), at(i * 2.5 - 0.8, 37, 0)], [d[0], 0, d[1]], PANE, STYLE.blank);
      opening(s, wall(d, 9.9), d, 0, 14.5, 2.4, 4.4, { out: 1.6 });
    }
    s.box(0, 0, 17.4, 17.4, 42, 44, C.pale);
    s.box(0, 0, 14.6, 14.6, 44, 47, stone);
    // Robes: rings whose folds deepen towards the hem.
    const body = [[47, 5.3, 4.9, 0, 0, 1], [49, 5.2, 4.7, 0, 0, 1], [53, 4.9, 4.4, 0, 0, 0.95], [58, 4.6, 4, 0.1, 0, 0.85], [62, 4.4, 3.7, 0.15, -0.1, 0.7], [65.5, 4.1, 3.4, 0.15, -0.15, 0.6], [68.5, 4.2, 3.5, 0.1, -0.2, 0.55], [71.5, 4.3, 3.4, 0, -0.2, 0.5], [74, 4.5, 3, 0, -0.1, 0.35], [76, 4.1, 2.5, 0, 0, 0.2], [77.4, 2.5, 1.9, 0, 0, 0.1], [78.4, 1.35, 1.35, 0, -0.1, 0], [80.6, 1.2, 1.25, 0, -0.2, 0]];
    skin(s, (u, v) => {
      const f = v * (body.length - 1),
        i = min(body.length - 2, Math.floor(f)),
        t = f - i,
        m = (k) => body[i][k] + (body[i + 1][k] - body[i][k]) * t;
      const a = u * TAU,
        twist = a + (78 - m(0)) * 0.012,
        fold = 1 + m(5) * (0.085 * sin(twist * 13) + 0.05 * sin(twist * 7 + 1.3));
      return [m(3) + cos(a) * m(1) * fold, m(0), m(4) + sin(a) * m(2) * fold];
    }, 72, 30, (i) => (i % 5 < 2 ? shade : green), FLOOD, { hint: (u) => [cos(u * TAU), 0, sin(u * TAU)], closed: true });
    // The stola falls across from the left shoulder.
    for (let k = 0; k < 5; k++) s.line(steps(8, (t) => [-3.9 + 7.4 * t, 74.5 - k * 1.5 - 8.5 * t ** 1.5, -2.9 - 0.9 * sin(t * PI)]), 0.28, k % 2 ? shade : green);
    // Raised right arm with its sleeve, and the left arm holding the tablet.
    limb(s, [[3.3, 74.2, 0, 1.9], [4.7, 77, -0.3, 1.75], [5.6, 79.6, -0.5, 1.15], [5.9, 80, -0.5, 0.75], [6.3, 84.5, -0.7, 0.62], [6.4, 87, -0.8, 0.5], [6.4, 88, -0.8, 0.6]], green);
    limb(s, [[-3.6, 74, -0.2, 1.7], [-4.9, 70.6, -0.9, 1.5], [-5, 68.2, -2.2, 1.1], [-4, 68.4, -3.8, 0.7]], green);
    const T = (a, y, o) => [-4.9 + a * 0.75 + (y - 71) * 0.1, y, -3.2 - a * 0.66 - o];
    for (const o of [-0.35, 0.35]) s.face([T(-2, 67.6, o), T(2, 67.6, o), T(2, 74.7, o), T(-2, 74.7, o)], [-0.66 * Math.sign(o), 0, -Math.sign(o)], green);
    for (const a of [-2, 2]) s.face([T(a, 67.6, -0.35), T(a, 67.6, 0.35), T(a, 74.7, 0.35), T(a, 74.7, -0.35)], [a, 0, -a], shade);
    for (const y of [67.6, 74.7]) s.face([T(-2, y, -0.35), T(-2, y, 0.35), T(2, y, 0.35), T(2, y, -0.35)], [0, y - 71, 0], green);
    // Head, hair, crown and rays.
    skin(s, (u, v) => {
      const a = u * TAU,
        p = (v - 0.5) * PI,
        face = max(0, -sin(a)) * 0.18;
      return [cos(a) * cos(p) * 1.5, 82.4 + sin(p) * 2.3, -0.25 + sin(a) * cos(p) * (1.65 + face)];
    }, 16, 10, green, FLOOD, { hint: (u, v) => [cos(u * TAU), (v - 0.5) * 2, sin(u * TAU)], closed: true });
    for (const t of [-1, 1]) s.face([[0, 83.2, -2.05], [t * 0.28, 82, -2.05], [0, 82, -2.45]], [t, 0, -1], shade);
    for (const x of [-0.6, 0.6]) s.face([[x - 0.28, 82.85, -2], [x + 0.28, 82.85, -2], [x + 0.28, 83.12, -2], [x - 0.28, 83.12, -2]], [0, 0, -1], 0x40584e, STYLE.blank);
    s.face([[-0.45, 81.2, -1.95], [0.45, 81.2, -1.95], [0.45, 81.38, -1.97], [-0.45, 81.38, -1.97]], [0, 0, -1], 0x40584e, STYLE.blank);
    s.lathe([[1.2, 80.2], [1.5, 81.2], [1.2, 82.4]], 8, shade, FLOOD, { z: 0.9 });
    s.lathe([[1.75, 83.5], [2.05, 84], [1.95, 84.9], [1.3, 85.1]], 16, green, FLOOD, { z: -0.2 });
    for (let i = 0; i < 7; i++) {
      const a = PI * (i / 6),
        root = [cos(a) * 1.8, 84.8 + sin(a) * 0.5, -0.4],
        tip = [cos(a) * 5.4, 84.8 + sin(a) * 4.6, -0.5];
      for (const w of [0.3, -0.3]) s.sheet([[root[0] - sin(a) * w, root[1] + cos(a) * w, -0.4], [root[0], root[1], -0.7], tip], green, FLOOD);
      s.beam(root, tip, 0.1, green);
    }
    // Torch: handle, gallery and gilded flame.
    const torch = { x: 6.4, z: -0.8 };
    s.lathe([[0.3, 86.4], [0.42, 88.6], [0.9, 89.4], [1.75, 89.8], [1.75, 90.1], [0.9, 90.2], [0.85, 90.8], [1.05, 91]], 12, green, FLOOD, torch);
    for (let i = 0; i < 12; i++) {
      const x = 6.4 + cos(i * 0.5236) * 1.65,
        z = -0.8 + sin(i * 0.5236) * 1.65;
      s.beam([x, 90, z], [x, 90.8, z], 0.05, green);
    }
    s.lathe([[0.8, 91], [1.1, 91.7], [0.95, 92.4], [0.5, 93.1], [0.05, 93.9]], 9, 0xe8b64a, FLOOD, torch);
  },

  burjAlArab(s) {
    // A mast on the seaward side carries two wings in a V; a fabric sail closes
    // the gap on the landward side (-z).
    const h = 286,
      y0 = 9,
      n = 26,
      white = 0xf1f1ec,
      M = 38;
    const reach = (y) => 78 * sqrt(max(0, 1 - (y / 318) ** 2.1));
    const tip = (t, y) => [t * reach(y) * 0.62, y, M - reach(y) * 0.86];
    const sail = (u, y) => {
      const a = tip(-1, y),
        b = tip(1, y);
      return [a[0] + (b[0] - a[0]) * u, y, a[2] - sin(u * PI) * reach(y) * 0.2];
    };
    for (let k = 0; k < n; k++)
      for (const t of [-1, 1]) {
        const a = y0 + (k / n) * h,
          b = y0 + ((k + 1) / n) * h,
          A = tip(t, a),
          B = tip(t, b);
        s.face([[0, a, M], A, B, [0, b, M]], [t, 0, 0.75], k % 2 ? 0x8fb0bd : 0xa3c0ca, STYLE.glass, [[0, a / 3.9], [reach(a) / 2.4, a / 3.9], [reach(b) / 2.4, b / 3.9], [0, b / 3.9]]);
        s.beam([t * 0.4, a, M], [A[0] + t * 0.4, a, A[2]], 0.45, white);
      }
    skin(s, (u, v) => sail(u, y0 + v * h), 14, 40, (i, j) => (j % 4 === 3 ? 0xd4d8d8 : white), FLOOD, { hint: () => [0, 0.1, -1] });
    for (const u of [1 / 3, 2 / 3])
      s.line(steps(20, (t) => {
        const p = sail(u, y0 + t * h);
        return [p[0], p[1], p[2] - 0.3];
      }), 0.7, white);
    for (const t of [-1, 1]) {
      // Curved leading edge and the great diagonal braces on each wing.
      s.line(steps(26, (k) => {
        const p = tip(t, y0 + k * h);
        return [p[0] + t * 1.2, p[1], p[2]];
      }), 2, white);
      const on = (f, y) => {
        const p = tip(t, y);
        return [p[0] * f + t * 1.6, y, M + (p[2] - M) * f];
      };
      for (const [a, b] of [[20, 105], [105, 190], [190, 265]]) {
        s.beam(on(0.02, b), on(0.98, a), 1.3, white);
        s.beam(on(0.02, a), on(0.98, b), 0.8, white);
      }
    }
    s.lathe([[4, 0], [3.4, 200], [2.4, 296], [1.2, 305], [0.3, 321]], 10, white, FLOOD, { z: M + 2 });
    s.line(steps(10, (k) => [0, 285 + k * 20, M - 18 * (1 - k) ** 2]), 1, white);
    // Skyview bar, and the helipad on its bracket.
    s.box(0, M - 44, 62, 10, 198, 205, white, STYLE.office, { floor: 3.5, bay: 2 });
    s.lathe([[3, 203], [9, 209], [12, 210.4], [12.4, 211.4]], 24, white, FLOOD, { z: M + 18 });
    s.lathe([[12, 211.4], [11.9, 211.6]], 24, 0x4d7a58, STYLE.blank, { z: M + 18 });
    for (const x of [-5, 5]) s.beam([x, 196, M], [x, 209, M + 14], 0.9, white);
    // Island; the mapped causeway reaches it.
    s.lathe([[74, -4], [70, 4], [69, 5]], 28, 0xb7ad99, STYLE.blank);
    s.lathe([[60, 5], [58, 9]], 28, C.pale, FLOOD);
    s.lathe([[14, 5], [13, 10], [2, 13]], 20, C.glass, STYLE.glass, { z: -50 });
  },

  museum(s) {
    // A silver ring, thicker at the foot, with the void set high.
    const at = (u, v, lift = 0) => {
      const a = u * TAU,
        b = v * TAU,
        low = max(0, -sin(a)),
        r = 27 + cos(b) * (10.5 + 4.5 * low + lift);
      return [cos(a) * r * 1.85, 46 + sin(a) * r * 0.98 - low * 1.5, sin(b) * (14 + 5 * low + lift)];
    };
    const hint = (u, v) => [cos(u * TAU) * cos(v * TAU), sin(u * TAU) * cos(v * TAU), sin(v * TAU)];
    skin(s, at, 72, 28, 0xc3c8ca, FLOOD, { hint, closed: true });
    // Calligraphy windows: flowing strokes of glass around the ring.
    for (let r = 0; r < 11; r++) {
      const v0 = 0.09 + r * 0.083;
      for (let k = 0; k < 15; k++) {
        const u0 = (k + (r % 2) * 0.5 + 0.2 * sin(r * 5 + k * 3)) / 15,
          len = 0.05 + 0.014 * sin(k * 7 + r * 11),
          path = (t) => [u0 + (t - 0.5) * len + 0.006 * sin(t * 9 + k), v0 + 0.017 * sin(t * PI * (1.4 + ((k + r) % 3) * 0.5) + k)];
        for (let i = 0; i < 16; i++) {
          const [a, b] = [path(i / 16), path((i + 1) / 16)],
            w = 0.002 + 0.006 * abs(sin(((i + 0.5) / 16) * PI * 1.5 + k));
          s.face([at(a[0], a[1] - w, 0.12), at(b[0], b[1] - w, 0.12), at(b[0], b[1] + w, 0.12), at(a[0], a[1] + w, 0.12)], hint(...a), 0x222a2f, STYLE.blank);
        }
      }
    }
    // Green mound.
    s.lathe([[66, 0], [60, 5], [50, 11], [38, 15.5], [26, 17]], 32, 0x68874f, STYLE.blank, { sz: 0.72 });
    for (let i = 0; i < 4; i++) s.line(steps(30, (t) => [cos(t * TAU) * (62 - i * 9), 3.6 + i * 3.7, sin(t * TAU) * (62 - i * 9) * 0.72]), 0.4, 0xc9c4b4);
  },

  opera(s) {
    const tile = 0xf1ede2,
      rib = 0xd8cdb8,
      base = 0xb9a08a;
    // Stepped granite podium with the broad southern stairs.
    const plan = (k) => [[-54, 86], [54, 86], [58, 20], [50, -60], [26, -88], [-26, -88], [-50, -60], [-58, 20]].map(([x, z]) => [x * k, z * k]);
    s.loft(plan(1.04), plan(1.04), -4, 4, 0xa28c78);
    s.loft(plan(1), plan(0.985), 4, 12, base);
    for (let i = 0; i < 10; i++) s.box(0, 88 + i * 1.8, 88, 1.8, 0, 11 - i * 1.1, i % 2 ? base : 0xc7b09b);
    // Each shell is two mirrored spherical triangles that meet at a ridge and
    // stand on one foot either side. `open` is the direction of the mouth.
    const shell = (x, z, len, w, h, open, turn) => {
      const c = cos(turn),
        q = sin(turn),
        N = 12;
      const place = (a, y, along) => [x + a * c - along * q, y, z + a * q + along * c];
      // u runs from foot to ridge, v from the mouth back along the ridge.
      const at = (u, v, t, lift = 0) => {
        const up = sin((u * PI) / 2),
          side = cos((u * PI) / 2);
        return place(t * (w + lift) * side ** 0.85 * (1 - 0.72 * v ** 1.3), 11.5 + (h + lift) * up * (1 - 0.9 * v ** 1.8),
          open * (len * (0.12 + 0.62 * up ** 1.6) - v * len * (0.35 + 0.62 * up ** 1.2)));
      };
      for (const t of [-1, 1]) {
        skin(s, (u, v) => at(u, v, t, 0.5), N, N, (i, j) => ((i + j) % 4 ? tile : 0xe6e0d2), FLOOD, { hint: () => [t * c, 0.8, t * q] });
        skin(s, (u, v) => at(u, v, t, -0.4), N, N, rib, FLOOD, { hint: () => [-t * c, -0.8, -t * q] });
        // Thick concrete rim, and the ribs that fan out beneath it.
        for (let i = 0; i < N; i++) s.face([at(i / N, 0, t, 0.5), at((i + 1) / N, 0, t, 0.5), at((i + 1) / N, 0, t, -0.6), at(i / N, 0, t, -0.6)], [-open * q, 0.1, open * c], rib);
        for (const u of [0.35, 0.6, 0.82]) s.line(steps(6, (v) => at(u, v * 0.5, t, -0.8)), 0.35, rib);
      }
      s.line(steps(10, (v) => at(1, v, 1, 0.7)), 0.5, rib);
      // Amber glass in steel mullions fills the mouth, leaning out at the foot.
      const G = 10;
      const pane = (k, r) => {
        const side = k <= 0.5 ? -1 : 1,
          e = at(k <= 0.5 ? k * 2 : (1 - k) * 2, 0.14, side, -0.6),
          f = k * 2 - 1,
          b = place(w * 0.96 * f, 11.5, open * len * (0.1 + 0.34 * (1 - f * f)));
        return b.map((p, i) => p + (e[i] - p) * r);
      };
      for (let i = 0; i < G; i++)
        for (let r = 0; r < 3; r++) s.face([pane(i / G, r / 3), pane((i + 1) / G, r / 3), pane((i + 1) / G, (r + 1) / 3), pane(i / G, (r + 1) / 3)], [-open * q, 0.25, open * c], r % 2 ? 0x9a7c52 : 0xa98a5e, FLOOD);
      for (let i = 1; i < G; i++) s.beam(pane(i / G, 0), pane(i / G, 1), 0.14, 0x4b4238);
    };
    for (const [x, k, turn] of [[-25, 1, 0.12], [24, 0.84, -0.12]]) {
      shell(x - turn * 32, -46, 40 * k, 21 * k, 33 * k, -1, turn);
      shell(x, -20, 46 * k, 24 * k, 45 * k, -1, turn);
      shell(x + turn * 16, 12, 52 * k, 26 * k, 55 * k, -1, turn);
      shell(x + turn * 32, 32, 44 * k, 21 * k, 31 * k, 1, turn);
    }
    shell(-41, 72, 20, 10, 13, -1, 0.35);
    shell(-44, 80, 18, 9, 10, 1, 0.35);
  },
};
