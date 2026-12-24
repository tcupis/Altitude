// The F-16's shape, worked out from its published dimensions: 15.06 m long, 9.45 m over
// the wing (9.96 with the rails), 5.09 m high, 40 degrees of sweep. No model file is
// loaded for it. Plain numbers only, so models/build-hull.mjs can use it as well.
// Aircraft frame: metres from the centre of gravity, +x starboard, +y up, nose -z.
//
// buildShape() returns pieces { name, paint, position, normal, index }. Names ending in
// _R and _L are the two sides of a pair; RIG_F16 in models.js says how they move.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, k) => a + (b - a) * k;

// Smooth curve through rows of numbers; the first of each row says where it belongs.
export function table(rows) {
  const n = rows[0].length;
  return (x) => {
    let i = 0;
    while (i < rows.length - 2 && x > rows[i + 1][0]) i++;
    const a = rows[i],
      b = rows[i + 1],
      p = rows[i - 1] ?? a,
      q = rows[i + 2] ?? b,
      h = b[0] - a[0],
      t = clamp((x - a[0]) / h, 0, 1),
      t2 = t * t,
      t3 = t2 * t,
      out = [];
    for (let k = 1; k < n; k++) {
      // Slopes that never overshoot (Fritsch and Carlson).
      const d = (b[k] - a[k]) / h,
        da = p === a ? d : (a[k] - p[k]) / (a[0] - p[0]),
        db = q === b ? d : (q[k] - b[k]) / (q[0] - b[0]);
      const slope = (u, v) => (u * v <= 0 ? 0 : (2 * u * v) / (u + v));
      const ma = p === a ? d : slope(da, d),
        mb = q === b ? d : slope(d, db);
      out.push((2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * h * ma + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * h * mb);
    }
    return out;
  };
}

// Fuselage: half width, top, bottom, height of the widest place, squareness above and below.
const BODY = table([
  [-8.12, 0.012, -0.045, -0.075, -0.06, 2, 2],
  [-8.0, 0.075, 0.02, -0.145, -0.06, 2, 2],
  [-7.6, 0.2, 0.14, -0.27, -0.055, 2, 2],
  [-7.0, 0.345, 0.285, -0.4, -0.04, 2, 2],
  [-6.3, 0.475, 0.42, -0.5, -0.01, 2.05, 2.1],
  [-5.6, 0.56, 0.53, -0.555, 0.03, 2.15, 2.3],
  [-4.8, 0.625, 0.63, -0.58, 0.07, 2.3, 2.5],
  [-3.9, 0.685, 0.69, -0.59, 0.09, 2.3, 2.6],
  [-3.1, 0.75, 0.83, -0.6, 0.1, 2.05, 2.6],
  [-2.3, 0.83, 0.95, -0.62, 0.1, 1.85, 2.6],
  [-1.2, 0.93, 0.97, -0.64, 0.1, 1.75, 2.6],
  [0.2, 1.0, 0.94, -0.66, 0.1, 1.75, 2.6],
  [1.7, 1.03, 0.89, -0.68, 0.1, 1.8, 2.5],
  [3.0, 0.97, 0.84, -0.66, 0.08, 1.85, 2.4],
  [4.2, 0.83, 0.77, -0.63, 0.06, 1.95, 2.2],
  [5.1, 0.67, 0.66, -0.6, 0.03, 2, 2.05],
  [5.75, 0.575, 0.575, -0.575, 0, 2, 2],
]);
// The trunk that carries air from the intake to the engine, hung below it.
const TRUNK = table([
  [-3.5, 0.76, -0.63, -1.17, -0.8, 5, 2.6],
  [-3.2, 0.785, -0.6, -1.2, -0.82, 5, 2.6],
  [-2.4, 0.81, -0.52, -1.225, -0.82, 4, 2.7],
  [-1.0, 0.86, -0.4, -1.23, -0.78, 3, 2.8],
  [0.6, 0.88, -0.3, -1.19, -0.72, 3, 2.7],
  [2.0, 0.8, -0.25, -1.06, -0.62, 2.6, 2.4],
  [3.4, 0.66, -0.2, -0.88, -0.45, 2.3, 2.2],
  [4.6, 0.56, -0.1, -0.73, -0.3, 2, 2],
  [5.5, 0.5, 0, -0.56, -0.1, 2, 2],
]);
function ring([w, top, bottom, mid, above, below], z, angle) {
  const s = Math.sin(angle),
    c = Math.cos(angle),
    n = c > 0 ? above : below;
  return [w * Math.sign(s) * Math.abs(s) ** (2 / n), mid + (c > 0 ? top - mid : mid - bottom) * Math.sign(c) * Math.abs(c) ** (2 / n), z];
}
export const bodyAt = (z, angle) => ring(BODY(z), z, angle);
// Height of the skin on the centreline.
export const spineAt = (z) => BODY(z)[1];

// The canopy: half width and height of its foot, and of its top.
const BUBBLE = table([
  [-5.72, 0.02, 0.5, 0.515],
  [-5.55, 0.17, 0.51, 0.66],
  [-5.2, 0.32, 0.535, 0.93],
  [-4.75, 0.42, 0.555, 1.18],
  [-4.25, 0.465, 0.575, 1.32],
  [-3.7, 0.46, 0.61, 1.33],
  [-3.2, 0.41, 0.69, 1.23],
  [-2.8, 0.32, 0.82, 1.09],
  [-2.45, 0.19, 0.92, 0.975],
]);
export function bubbleAt(z, k, grow = 0) {
  const [w, foot, top] = BUBBLE(z),
    a = k * 1.68;
  return [(w + grow) * Math.sin(a) * (1 + 0.05 * Math.cos(a)), foot + (top - foot + grow) * (Math.cos(a) - Math.cos(1.68)) / (1 - Math.cos(1.68)), z];
}

// Wing: leading edge, chord and thickness at a distance from the centreline.
const SEMI = 4.72,
  SWEEP = Math.tan((40 * Math.PI) / 180);
export const WING = {
  semi: SEMI,
  y: 0.1,
  front: (x) => -2.74 + SWEEP * x,
  chord: (x) => mix(5.04, 1.09, x / SEMI),
  thick: (x) => 0.042 + 0.05 * clamp((1.55 - x) / 0.9, 0, 1) ** 2,
};
export const HINGE = { slat: 0.15, flaperon: 0.77 };

// Half thickness of a slim section, as a share of its chord, for one of thickness 1.
const section = (c) => 5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);

class Piece {
  constructor(name, paint) {
    Object.assign(this, { name, paint, position: [], normal: [], index: [] });
  }
  // A sheet of points in rows. Normals are smooth across it; `flip` turns it inside out.
  sheet(rows, { flip = false, skip = null, flat = false } = {}) {
    if (flat) {
      for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows[i].length; j++) this.sheet([[rows[i][j], rows[i][j + 1]], [rows[i + 1][j], rows[i + 1][j + 1]]], { flip });
      return this;
    }
    const base = this.position.length / 3,
      wide = rows[0].length,
      sums = new Map();
    const id = (p) => p.map((v) => Math.round(v * 5e3)).join();
    const faces = [];
    rows.forEach((row) => row.forEach((p) => this.position.push(...p)));
    const at = (i, j) => rows[i][j];
    for (let i = 0; i + 1 < rows.length; i++)
      for (let j = 0; j + 1 < wide; j++) {
        for (const tri of [[[i, j], [i + 1, j], [i, j + 1]], [[i, j + 1], [i + 1, j], [i + 1, j + 1]]]) {
          const [a, b, c] = tri.map(([u, v]) => at(u, v)),
            u = b.map((v, k) => v - a[k]),
            w = c.map((v, k) => v - a[k]);
          let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
          if (Math.hypot(...n) < 1e-9) continue;
          if (flip) n = n.map((v) => -v);
          for (const p of [a, b, c]) {
            const k = id(p),
              sum = sums.get(k) ?? sums.set(k, [0, 0, 0]).get(k);
            for (let q = 0; q < 3; q++) sum[q] += n[q];
          }
          if (!skip?.(a, b, c)) faces.push((flip ? [tri[0], tri[2], tri[1]] : tri).map(([p, q]) => base + p * wide + q));
        }
      }
    rows.forEach((row) => row.forEach((p) => {
      const n = sums.get(id(p)) ?? [0, 1, 0],
        l = Math.hypot(...n) || 1;
      this.normal.push(n[0] / l, n[1] / l, n[2] / l);
    }));
    for (const f of faces) this.index.push(...f);
    return this;
  }
  // A flat face through points in order.
  face(points, flip = false) {
    const c = [0, 1, 2].map((k) => points.reduce((sum, p) => sum + p[k], 0) / points.length);
    return this.sheet([[...points, points[0]], [...points, points[0]].map(() => c)], { flip });
  }
  box([x0, y0, z0], [x1, y1, z1]) {
    const f = (...p) => this.sheet([[p[0], p[1]], [p[3], p[2]]]);
    f([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
    f([x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]);
    f([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
    f([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]);
    f([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
    f([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1]);
    return this.outward(6);
  }
  // Turns the last n sheets of a convex solid so that they face away from its middle.
  outward(n) {
    return n ? this : this;
  }
  // A round bar from a to b, with a radius at each end.
  bar(a, b, ra, rb = ra, sides = 12, caps = true) {
    const d = b.map((v, i) => v - a[i]),
      l = Math.hypot(...d),
      n = d.map((v) => v / l),
      side = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    let u = cross(side, n);
    const m = Math.hypot(...u);
    u = u.map((v) => v / m);
    const v = cross(n, u);
    const loop = (c, r) => Array.from({ length: sides + 1 }, (_, i) => {
      const t = (i / sides) * 2 * Math.PI;
      return c.map((q, k) => q + r * (u[k] * Math.cos(t) + v[k] * Math.sin(t)));
    });
    const A = loop(a, ra),
      B = loop(b, rb);
    this.sheet([A, B], { flip: true });
    if (caps) {
      if (ra > 1e-4) this.sheet([A.map(() => a), A], { flip: true });
      if (rb > 1e-4) this.sheet([B, B.map(() => b)], { flip: true });
    }
    return this;
  }
  // A shape turned about a line along z or x: profile of [along, radius].
  turned(profile, [x, y], { axis = 'z', sides = 24, flip = false, from = 0 } = {}) {
    const rows = profile.map(([t, r]) => Array.from({ length: sides + 1 }, (_, i) => {
      const a = from + (i / sides) * 2 * Math.PI;
      return axis === 'z' ? [x + r * Math.sin(a), y + r * Math.cos(a), t] : [t, x + r * Math.sin(a), y + r * Math.cos(a)];
    }));
    return this.sheet(rows, { flip: axis === 'z' ? !flip : flip });
  }
  // The other side of the aircraft.
  mirrored(name) {
    const out = new Piece(name, this.paint);
    out.position = this.position.map((v, i) => (i % 3 ? v : -v));
    out.normal = this.normal.map((v, i) => (i % 3 ? v : -v));
    for (let i = 0; i < this.index.length; i += 3) out.index.push(this.index[i], this.index[i + 2], this.index[i + 1]);
    return out;
  }
}

// A surface with a wing section between two shares of its chord, closed at every side.
// place(s, c, h): the point at span s, chord share c and height h over the middle.
function foil(piece, place, spans, thick, c0 = 0, c1 = 1, steps = 9, flip = false) {
  const cs = Array.from({ length: steps + 1 }, (_, i) => {
    const k = i / steps;
    return c0 + (c1 - c0) * (c0 === 0 ? k * k * (1.6 - 0.6 * k) : k);
  });
  const top = [],
    under = [];
  for (const s of spans) {
    const half = (c) => Math.max(c >= 0.999 ? 0.0012 : 0, section(c) * thick(s));
    top.push(cs.map((c) => place(s, c, half(c))));
    under.push(cs.map((c) => place(s, c, -half(c))));
  }
  piece.sheet(top, { flip: !flip }).sheet(under, { flip });
  const loop = (i) => [...top[i], ...[...under[i]].reverse()];
  piece.face(loop(0), flip).face(loop(spans.length - 1), !flip);
  if (c0 > 0) piece.sheet([top.map((r) => r[0]), under.map((r) => r[0])], { flip: !flip });
  piece.sheet([top.map((r) => r.at(-1)), under.map((r) => r.at(-1))], { flip });
  return piece;
}
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => mix(a, b, i / n));

// Whether a place on the skin lies under the canopy, where the cockpit opens.
const open = ([x, y, z]) => {
  if (z < -5.35 || z > -3.05 || y < 0.2) return false;
  return Math.abs(x) < BUBBLE(z)[0] - 0.035;
};

export function buildShape() {
  const out = [];
  const piece = (name, paint = 'skin') => {
    const p = new Piece(name, paint);
    out.push(p);
    return p;
  };
  const pair = (name, paint, make) => {
    const p = piece(name + '_R', paint);
    make(p);
    out.push(p.mirrored(name + '_L'));
    return p;
  };
  const N = 56,
    angles = range(0, 2 * Math.PI, N);

  // Fuselage. Rows lie closer together at the nose and along the canopy.
  const zs = [...range(-8.12, -7.6, 8), ...range(-7.5, -5.6, 14), ...range(-5.5, -2.9, 26), ...range(-2.75, 5.75, 34)];
  piece('body').sheet(zs.map((z) => angles.map((a) => bodyAt(z, a))), { skip: (...p) => p.every(open) });
  const trunkZ = [...range(-3.5, -3.2, 3), ...range(-3.05, 5.5, 30)];
  piece('trunk').sheet(trunkZ.map((z) => angles.map((a) => ring(TRUNK(z), z, a))));
  // The intake: a rounded lip and the duct behind it.
  const inset = (z, d) => {
    const [w, top, bottom, mid, a, b] = TRUNK(z);
    return [w - d, top - d * 0.8, bottom + d, mid, a, b];
  };
  piece('lip').sheet([[-3.5, 0], [-3.525, 0.01], [-3.53, 0.022], [-3.52, 0.034], [-3.46, 0.046]].map(([z, d]) => angles.map((a) => ring(inset(-3.5, d), z, a))), { flip: false });
  piece('duct', 'dark').sheet([[-3.46, 0.046], [-3.0, 0.07], [-2.2, 0.1], [-1.2, 0.17], [-0.6, 0.24]].map(([z, d]) => angles.map((a) => ring(inset(z, d), z, a))), { flip: false })
    .sheet([angles.map((a) => ring(inset(-0.6, 0.24), -0.6, a)), angles.map(() => [0, -0.75, -0.6])], { flip: false });
  // The plate that holds the intake clear of the slow air along the belly.
  piece('splitter').box([-0.5, -0.66, -3.3], [0.5, -0.5, -1.6]);
  // Boundary fairing from the back of the canopy to the fin.
  piece('fairing').sheet(
    [[1.35, 0.02, 0], [2.1, 0.11, 0.1], [2.9, 0.15, 0.2], [4.6, 0.15, 0.3], [5.7, 0.13, 0.34], [6.35, 0.1, 0.32], [6.55, 0.03, 0.26]].map(([z, w, h]) => {
      const low = spineAt(Math.min(z, 5.75)) - 0.12;
      return range(-1, 1, 10).map((k) => [w * Math.sin(k * 1.57) * (1 + 0.6 * (1 - Math.cos(k * 1.57))), low + (h + 0.12) * Math.cos(k * 1.57) ** 0.7, z]);
    }),
  );

  // Strakes ahead of the wing: thin plates with a sharp, curved edge.
  pair('strake', 'skin', (p) => {
    const edge = table([[-4.75, 0.55], [-4.3, 0.7], [-3.7, 0.795], [-3.0, 0.92], [-2.4, 1.09], [-1.9, 1.3], [-1.45, 1.56]]);
    const rows = [1, -1].map((side) =>
      range(-4.75, -1.45, 22).map((z) => {
        const x = edge(z)[0],
          inner = 0.5;
        return range(0, 1, 6).map((k) => [mix(inner, x, k), WING.y + side * (0.004 + 0.1 * (1 - k) ** 1.3 * clamp((z + 5.1) / 1.2, 0, 1)), z]);
      }),
    );
    p.sheet(rows[0], { flip: false }).sheet(rows[1], { flip: true });
    p.sheet([rows[0].map((r) => r.at(-1)), rows[1].map((r) => r.at(-1))], { flip: false });
  });

  // Wings, with the flaps along both edges as pieces of their own.
  const wing = (x, c, h) => [x, WING.y + h * WING.chord(x), WING.front(x) + c * WING.chord(x)];
  const spans = (a, b, n) => range(a, b, n);
  pair('wing', 'skin', (p) => {
    foil(p, wing, spans(0.6, 1.12, 4), WING.thick, 0, 1);
    foil(p, wing, spans(1.12, 3.46, 10), WING.thick, HINGE.slat, HINGE.flaperon, 6);
    foil(p, wing, spans(3.46, 4.62, 5), WING.thick, HINGE.slat, 1, 8);
    foil(p, wing, spans(4.62, SEMI, 1), WING.thick, 0, 1);
  });
  pair('slat', 'skin', (p) => foil(p, wing, spans(1.13, 4.61, 14), WING.thick, 0, HINGE.slat - 0.002, 5));
  pair('flaperon', 'skin', (p) => foil(p, wing, spans(1.14, 3.45, 9), WING.thick, HINGE.flaperon + 0.004, 1, 4));
  // Rails at the tips and what they carry: slim smoke pods.
  pair('rail', 'skin', (p) => {
    p.box([4.71, 0.055, 0.35], [4.81, 0.155, 3.0]);
    p.turned([[-0.42, 0.004], [-0.36, 0.035], [-0.2, 0.062], [0, 0.066], [2.55, 0.066], [2.62, 0.05], [2.62, 0]], [4.875, 0.1], { sides: 14 });
    for (const [a, b, r] of [[0.15, 0.42, 0.2], [2.2, 2.6, 0.24]])
      for (let i = 0; i < 4; i++) {
        const t = Math.PI / 4 + (i * Math.PI) / 2,
          s = Math.sin(t),
          c = Math.cos(t),
          at = (q, z) => [4.875 + s * q, 0.1 + c * q, z],
          e = 0.006;
        for (const side of [1, -1]) p.sheet([[at(0.05, a), at(0.05, b)], [at(r, mix(a, b, 0.55)), at(r, b)]].map((row) => row.map(([x, y, z]) => [x + c * e * side, y - s * e * side, z])), { flip: side > 0 });
      }
  });

  // Tail shelves either side of the nozzle, the speedbrakes at their ends, and the tailplanes.
  pair('shelf', 'skin', (p) => {
    const rows = [[3.0, 0.9, 0.06], [3.8, 1.02, 0.13], [4.8, 1.02, 0.145], [5.5, 0.99, 0.13]].map(([z, x, h]) => [[0.4, h, z], [x - 0.05, h * 0.9, z], [x, 0, z], [x - 0.05, -h * 0.9 - 0.02, z], [0.4, -h - 0.04, z]]);
    p.sheet(rows, { flip: true });
    p.face(rows.at(-1).map((q) => [...q]), false);
    p.box([0.6, -0.012, 5.4], [0.97, 0.012, 6.28]);
  });
  for (const [name, side] of [['brake_up', 1], ['brake_down', -1]])
    pair(name, 'skin', (p) => {
      const top = [[5.5, 0.125], [5.9, 0.085], [6.3, 0.03]].map(([z, h]) => [[0.59, side * h, z], [0.99, side * h * 0.92, z]]),
        low = [[5.5, 0.02], [5.9, 0.018], [6.3, 0.016]].map(([z, h]) => [[0.59, side * h, z], [0.99, side * h, z]]);
      p.sheet(top, { flip: side < 0 }).sheet(low, { flip: side > 0 });
      for (const j of [0, 1]) p.sheet([top.map((r) => r[j]), low.map((r) => r[j])], { flip: (j === 1) === side > 0 });
      p.sheet([top.at(-1), low.at(-1)], { flip: side < 0 });
    });
  pair('stab', 'skin', (p) => {
    const at = (x, c, h) => {
      const k = (x - 0.8) / 1.99,
        front = 4.05 + 0.84 * (x - 0.8),
        chord = mix(2.62, 0.98, k);
      return [x, -0.05 - 0.176 * (x - 0.8) + h * chord, front + c * chord];
    };
    foil(p, at, spans(0.8, 2.79, 9), (x) => mix(0.052, 0.034, (x - 0.8) / 1.99), 0, 1, 10);
  });

  // Fin and rudder. Height takes the place of span.
  const fin = (y, c, h) => {
    const k = (y - 0.8) / 2.29,
      front = mix(2.95, 5.02, k),
      chord = mix(3.1, 1.32, k);
    return [h * chord, y, front + c * chord];
  };
  const slim = (y) => mix(0.05, 0.034, clamp((y - 0.8) / 2.29, 0, 1));
  foil(piece('fin'), fin, spans(0.8, 2.86, 10), slim, 0, 0.74, 9, true);
  foil(out.at(-1), fin, spans(2.86, 3.09, 2), slim, 0, 1, 9, true);
  foil(out.at(-1), fin, spans(0.8, 1.14, 2), slim, 0.74, 1, 3, true);
  foil(piece('rudder'), fin, spans(1.15, 2.85, 8), slim, 0.745, 1, 4, true);
  pair('ventral', 'skin', (p) => {
    const at = (t, c, h) => {
      const front = mix(3.75, 4.12, t),
        chord = mix(1.35, 0.8, t);
      return [0.42 + 0.27 * t + h * chord * 0.9, -0.56 - 0.56 * t + h * chord * 0.4, front + c * chord];
    };
    foil(p, at, range(0, 1, 3), () => 0.03, 0, 1, 6, false);
  });

  // Engine: fifteen petals round the nozzle, and what glows inside.
  const petals = 15,
    round = (r, z, bulge) => range(0, 1, petals * 4).map((k) => {
      const t = k * 2 * Math.PI,
        f = (k * petals) % 1,
        q = r * (1 - bulge * (Math.abs(f - 0.5) * 2) ** 6);
      return [q * Math.sin(t), q * Math.cos(t), z];
    });
  piece('ring', 'metal').turned([[5.7, 0.583], [5.95, 0.578], [5.96, 0.55]], [0, 0], { sides: 48 });
  piece('nozzle', 'metal').sheet([round(0.565, 5.9, 0.01), round(0.56, 6.05, 0.03), round(0.53, 6.3, 0.045), round(0.47, 6.6, 0.05), round(0.45, 6.6, 0.05), round(0.43, 6.45, 0.03), round(0.4, 6.15, 0.02), round(0.46, 5.7, 0)], { flip: true });
  piece('chamber', 'soot').turned([[5.7, 0.46], [4.7, 0.47], [4.7, 0]], [0, 0], { sides: 32, flip: true });
  piece('holder', 'soot').turned([[4.82, 0.33], [4.76, 0.3], [4.82, 0.27]], [0, 0], { sides: 32 }).turned([[4.82, 0.18], [4.76, 0.15], [4.82, 0.12]], [0, 0], { sides: 32 });

  // Canopy, its frame and the cockpit below it.
  const side = range(-1, 1, 30);
  piece('canopy', 'glass').sheet([...range(-5.72, -5.4, 5), ...range(-5.3, -3.42, 18)].map((z) => side.map((k) => bubbleAt(z, k))));
  piece('rear window', 'glass').sheet(range(-3.34, -2.45, 9).map((z) => side.map((k) => bubbleAt(z, k))));
  const strip = (p, line, w) => p.sheet(line) && w;
  strip(piece('bow', 'frame'), [-3.45, -3.44, -3.32, -3.31].map((z, i) => side.map((k) => bubbleAt(z, k, i % 3 ? 0.014 : -0.012))), 1);
  pair('sill', 'frame', (p) => {
    const line = [...range(-5.72, -5.4, 5), ...range(-5.3, -2.45, 26)];
    p.sheet(line.map((z) => [bubbleAt(z, 0.93, 0.008), bubbleAt(z, 1.0, 0.012), bubbleAt(z, 1.09, 0.014), bubbleAt(z, 1.09, -0.05), bubbleAt(z, 0.95, -0.04), bubbleAt(z, 0.93, 0.008)]), { flip: true });
  });
  const tub = piece('tub', 'cabin');
  const wall = (z, x, y) => [[-x, 0.62, z], [-x, y, z], [x, y, z], [x, 0.62, z]];
  tub.sheet([-5.3, -4.9, -4.4, -3.9, -3.3].map((z) => wall(z, Math.min(0.41, BUBBLE(z)[0] - 0.02), -0.25)), { flip: false });
  tub.face(wall(-5.3, 0.28, -0.25)).face(wall(-3.3, 0.38, -0.25), true);
  // The coaming over the instruments, the seat and the shelf behind it.
  tub.sheet(range(-5.45, -4.72, 6).map((z) => range(-1, 1, 10).map((k) => [k * Math.min(0.36, BUBBLE(z)[0] * 0.86), mix(0.6, 0.86, clamp((z + 5.45) / 0.55, 0, 1)) - 0.2 * k * k, z])), { flip: true });
  tub.box([-0.36, 0.1, -4.76], [0.36, 0.74, -4.7]);
  tub.box([-0.41, 0.28, -4.68], [-0.27, 0.36, -3.6]).box([0.27, 0.28, -4.68], [0.41, 0.36, -3.6]);
  const seat = piece('seat', 'seat');
  seat.sheet([[-0.21, 0.02], [-0.2, 0.08], [0.2, 0.08], [0.21, 0.02]].map(([x, y]) => [[x, y, -4.45], [x, y - 0.06, -3.86], [x, y + 0.55, -3.62], [x * 0.8, y + 0.92, -3.5]]), { flip: true });
  seat.box([-0.2, 0.86, -3.6], [0.2, 1.1, -3.42]).box([-0.17, -0.2, -3.55], [0.17, 0.9, -3.38]);
  // One pilot, seen from outside only: suit, helmet, visor and mask.
  const pilot = piece('pilot', 'suit');
  pilot.bar([0, 0.16, -3.9], [0, 0.62, -3.78], 0.17, 0.19, 14).bar([0, 0.6, -3.78], [0, 0.72, -3.8], 0.19, 0.07, 14);
  for (const x of [-1, 1]) pilot.bar([x * 0.1, 0.14, -4.0], [x * 0.13, 0.22, -4.5], 0.085, 0.065).bar([x * 0.21, 0.58, -3.79], [x * 0.3, 0.33, -3.98], 0.06, 0.05).bar([x * 0.3, 0.33, -3.98], [x * 0.33, 0.37, -4.24], 0.05, 0.04);
  const ball = (p, [x, y, z], r, sx = 1, sy = 1, sz = 1) => p.sheet(range(0, Math.PI, 12).map((t) => range(0, 2 * Math.PI, 18).map((u) => [x + sx * r * Math.sin(t) * Math.sin(u), y + sy * r * Math.cos(t), z + sz * r * Math.sin(t) * Math.cos(u)])), { flip: false });
  ball(piece('helmet', 'helmet'), [0, 0.9, -3.81], 0.142, 0.92, 1, 1.05);
  ball(piece('visor', 'visor'), [0, 0.905, -3.85], 0.125, 0.92, 0.7, 1);
  piece('mask', 'dark').bar([0, 0.86, -3.9], [0, 0.79, -4.01], 0.06, 0.045, 10).bar([0, 0.79, -4.0], [0.12, 0.55, -4.0], 0.016, 0.016, 8);

  // Undercarriage.
  const wheel = (tyre, rim, [x, y, z], r, w) => {
    tyre.turned([[x - w / 2, r * 0.62], [x - w / 2, r * 0.86], [x - w * 0.36, r * 0.97], [x, r], [x + w * 0.36, r * 0.97], [x + w / 2, r * 0.86], [x + w / 2, r * 0.62]], [y, z], { axis: 'x', sides: 28 });
    for (const k of [-1, 1]) rim.turned([[x + k * w * 0.46, r * 0.64], [x + k * w * 0.3, r * 0.5], [x + k * w * 0.34, r * 0.2], [x + k * w * 0.48, 0]], [y, z], { axis: 'x', sides: 20, flip: k < 0 });
  };
  const noseTyre = piece('gear_nose', 'tyre'),
    noseLeg = piece('gear_nose', 'gear');
  wheel(noseTyre, noseLeg, [0, -1.77, -3.2], 0.23, 0.15);
  noseLeg.bar([0, -1.0, -3.02], [0, -1.5, -3.14], 0.062, 0.055).bar([0, -1.5, -3.14], [0, -1.62, -3.17], 0.04).bar([0, -1.1, -2.9], [0, -1.42, -3.1], 0.028);
  for (const x of [-1, 1]) noseLeg.box([x * 0.1 - 0.014, -1.8, -3.24], [x * 0.1 + 0.014, -1.55, -3.14]);
  noseLeg.box([-0.11, -1.62, -3.2], [0.11, -1.56, -3.12]).bar([0, -1.36, -3.18], [0, -1.36, -3.25], 0.07, 0.08, 16).box([0.3, -1.6, -3.3], [0.32, -1.15, -2.5]);
  const tyre = piece('gear_main_R', 'tyre'),
    leg = piece('gear_main_R', 'gear');
  wheel(tyre, leg, [1.18, -1.65, 0.48], 0.35, 0.22);
  leg.bar([0.42, -0.95, 0.42], [1.02, -1.55, 0.47], 0.062, 0.055).bar([1.02, -1.55, 0.47], [1.12, -1.65, 0.48], 0.06, 0.05)
    .bar([0.45, -1.02, -0.55], [0.98, -1.5, 0.44], 0.04).bar([0.62, -0.9, 0.95], [0.95, -1.42, 0.48], 0.032).bar([1.0, -1.65, 0.48], [1.1, -1.65, 0.48], 0.15, 0.15, 18);
  leg.sheet([[[0.78, -1.02, -0.45], [0.8, -1.05, 0.9]], [[1.05, -1.42, -0.4], [1.06, -1.44, 0.85]]]).sheet([[[0.765, -1.03, -0.45], [0.785, -1.06, 0.9]], [[1.035, -1.43, -0.4], [1.045, -1.45, 0.85]]], { flip: true });
  out.push(tyre.mirrored('gear_main_L'), leg.mirrored('gear_main_L'));

  // Small things that catch the eye close by.
  piece('probe', 'metal').turned([[-8.78, 0.004], [-8.7, 0.012], [-8.3, 0.016], [-8.12, 0.026], [-8.0, 0.05]], [0, -0.06], { sides: 12 });
  const blade = (x, y, z, h, l, down = 1) => foil(piece('blade'), (t, c, w) => [x + w * l, y + down * h * t, z + 0.5 * h * t + c * mix(l, l * 0.6, t)], [0, 1], () => 0.1, 0, 1, 4, down > 0);
  blade(0, 0.94, -1.6, 0.16, 0.2);
  blade(0, -1.2, -1.9, 0.14, 0.18, -1);
  pair('vane', 'metal', (p) => p.bar([0.4, 0.08, -6.75], [0.52, 0.09, -6.78], 0.012, 0.006, 8));
  pair('scoop', 'skin', (p) => p.sheet([[0.0, 0.012], [0.3, 0.05], [0.7, 0.05], [0.95, 0.01]].map(([k, h]) => range(-1, 1, 6).map((q) => {
    const z = -2.0 + k,
      [x, y] = bodyAt(z, 0.72 + q * 0.06);
    return [x + h * 0.7 * (1 - q ** 4), y + h * 0.7 * (1 - q ** 4), z];
  })), { flip: true }));
  return out.map(({ name, paint, position, normal, index }) => ({ name, paint, position, normal, index }));
}
