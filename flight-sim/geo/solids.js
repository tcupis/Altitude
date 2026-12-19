// Solid shapes for collisions. Buildings are prisms: a footprint of edges
// between two heights, with a pitched roof where the model has one. Landmarks
// are triangle meshes. Positions are metres east (x), up (y) and south (z).
// Nothing here needs three.js, so the tile workers and the tests can use it.
import { RADIUS, RAD, clamp } from './geodesy.js';

const CELL = 32;
// First edge, last edge, bottom, top, bounds (x0, z0, x1, z1), then the pitched
// roof: a point on the ridge, the direction across it, half width and rise.
export const STRIDE = 14;
const DEEP = 30; // walls that start at the ground reach this far below it

export class SolidList {
  constructor() {
    this.edges = [];
    this.items = [];
  }
  // rings: outlines as [x, z] points; holes are further rings. `roof` is
  // { x, z, ax, az, half, rise } with the rise above `top` at the ridge.
  prism(rings, bottom, top, { roof = null, standing = false } = {}) {
    const from = this.edges.length / 4;
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    for (const ring of rings)
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i],
          b = ring[(i + 1) % ring.length];
        this.edges.push(a[0], a[1], b[0], b[1]);
        x0 = Math.min(x0, a[0]);
        x1 = Math.max(x1, a[0]);
        z0 = Math.min(z0, a[1]);
        z1 = Math.max(z1, a[1]);
      }
    this.items.push(from, this.edges.length / 4, standing ? bottom - DEEP : bottom, top, x0, z0, x1, z1,
      ...(roof ? [roof.x, roof.z, roof.ax, roof.az, roof.half, roof.rise] : [0, 0, 0, 0, 1, 0]));
  }
  // Typed arrays with a grid over the plan, so only nearby prisms are read.
  pack() {
    const items = new Float32Array(this.items),
      edges = new Float32Array(this.edges),
      n = items.length / STRIDE;
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity,
      top = -Infinity;
    for (let i = 0; i < items.length; i += STRIDE) {
      x0 = Math.min(x0, items[i + 4]);
      z0 = Math.min(z0, items[i + 5]);
      x1 = Math.max(x1, items[i + 6]);
      z1 = Math.max(z1, items[i + 7]);
      top = Math.max(top, items[i + 3] + items[i + 13]);
    }
    if (!n) return { items, edges, grid: new Float32Array([0, 0, 0, 0, -Infinity]), starts: new Uint32Array(1), members: new Uint32Array(0) };
    const w = Math.floor((x1 - x0) / CELL) + 1,
      h = Math.floor((z1 - z0) / CELL) + 1,
      starts = new Uint32Array(w * h + 1);
    const each = (i, f) => {
      const k = i * STRIDE,
        a = Math.floor((items[k + 4] - x0) / CELL),
        b = Math.min(w - 1, Math.floor((items[k + 6] - x0) / CELL)),
        c = Math.floor((items[k + 5] - z0) / CELL),
        d = Math.min(h - 1, Math.floor((items[k + 7] - z0) / CELL));
      for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) f(z * w + x);
    };
    for (let i = 0; i < n; i++) each(i, (c) => starts[c + 1]++);
    for (let c = 0; c < w * h; c++) starts[c + 1] += starts[c];
    const members = new Uint32Array(starts[w * h]),
      fill = starts.slice();
    for (let i = 0; i < n; i++) each(i, (c) => (members[fill[c]++] = i));
    return { items, edges, grid: new Float32Array([x0, z0, w, h, top]), starts, members };
  }
}
export const solidBuffers = (s) => [s.items.buffer, s.edges.buffer, s.grid.buffer, s.starts.buffer, s.members.buffer];

// Calls f(index) once for every prism whose bounds reach the box x ± r, z ± r.
export function nearPrisms(pack, x, z, r, f) {
  const [x0, z0, w, h] = pack.grid;
  if (!w) return;
  const a = Math.max(0, Math.floor((x - r - x0) / CELL)),
    b = Math.min(w - 1, Math.floor((x + r - x0) / CELL)),
    c = Math.max(0, Math.floor((z - r - z0) / CELL)),
    d = Math.min(h - 1, Math.floor((z + r - z0) / CELL)),
    I = pack.items;
  for (let j = c; j <= d; j++)
    for (let i = a; i <= b; i++)
      for (let m = pack.starts[j * w + i]; m < pack.starts[j * w + i + 1]; m++) {
        const k = pack.members[m] * STRIDE;
        if (I[k + 4] > x + r || I[k + 6] < x - r || I[k + 5] > z + r || I[k + 7] < z - r) continue;
        // A prism in several cells belongs to the first one searched.
        if (Math.max(a, Math.floor((I[k + 4] - x0) / CELL)) !== i || Math.max(c, Math.floor((I[k + 5] - z0) / CELL)) !== j) continue;
        f(pack.members[m]);
      }
}

// Moves points from the frame of one place to another: each frame is level at
// its own latitude and longitude with y measured from sea level.
export function carry(fromLat, fromLon, toLat, toLon) {
  const a = fromLat * RAD,
    b = toLat * RAD,
    d = (fromLon - toLon) * RAD,
    ca = Math.cos(a),
    sa = Math.sin(a),
    cb = Math.cos(b),
    sb = Math.sin(b),
    cd = Math.cos(d),
    sd = Math.sin(d);
  return (x, y, z) => {
    const r = RADIUS + y;
    return [
      cd * x + ca * sd * r + sa * sd * z,
      -cb * sd * x + (sb * sa + cb * ca * cd) * r + (-sb * ca + cb * sa * cd) * z - RADIUS,
      -(sb * sd * x + (cb * sa - sb * ca * cd) * r + (-cb * ca - sb * sa * cd) * z),
    ];
  };
}

const roofAt = (I, k, x, z) => (I[k + 13] ? I[k + 3] + I[k + 13] * clamp(1 - Math.abs((x - I[k + 8]) * I[k + 10] + (z - I[k + 9]) * I[k + 11]) / I[k + 12], 0, 1) : I[k + 3]);

function within(E, from, to, x, z) {
  let inside = false;
  for (let i = from * 4; i < to * 4; i += 4) {
    const az = E[i + 1],
      bz = E[i + 3];
    if (az > z !== bz > z && x < ((E[i + 2] - E[i]) * (z - az)) / (bz - az) + E[i]) inside = !inside;
  }
  return inside;
}

export function insidePrism(pack, index, x, y, z) {
  const I = pack.items,
    k = index * STRIDE;
  if (y <= I[k + 2] || x < I[k + 4] || x > I[k + 6] || z < I[k + 5] || z > I[k + 7]) return false;
  return y < roofAt(I, k, x, z) && within(pack.edges, I[k], I[k + 1], x, z);
}

// How a point that moved from `p` to `q` entered a prism. Writes the outward
// normal and the depth to `out` and returns true when q is inside.
export function hitPrism(pack, index, px, py, pz, x, y, z, out) {
  if (!insidePrism(pack, index, x, y, z)) return false;
  const I = pack.items,
    E = pack.edges,
    k = index * STRIDE,
    from = I[k] * 4,
    to = I[k + 1] * 4;
  const roof = roofAt(I, k, x, z);
  const overhead = () => {
    const slope = I[k + 13] / I[k + 12],
      side = Math.sign((x - I[k + 8]) * I[k + 10] + (z - I[k + 9]) * I[k + 11]) || 1,
      l = Math.hypot(1, slope);
    out.nx = (I[k + 10] * side * slope) / l;
    out.ny = 1 / l;
    out.nz = (I[k + 11] * side * slope) / l;
    out.depth = (roof - y) / l;
  };
  // The face it crossed first decides, which keeps corners well behaved.
  let best = Infinity,
    edge = -1,
    nearest = Infinity,
    closest = -1;
  const dx = x - px,
    dz = z - pz;
  for (let i = from; i < to; i += 4) {
    const ex = E[i + 2] - E[i],
      ez = E[i + 3] - E[i + 1],
      l2 = ex * ex + ez * ez;
    if (l2 < 1e-8) continue;
    const det = dx * ez - dz * ex;
    if (Math.abs(det) > 1e-12) {
      const t = ((E[i] - px) * ez - (E[i + 1] - pz) * ex) / det,
        u = ((E[i] - px) * dz - (E[i + 1] - pz) * dx) / det;
      if (t >= -1e-6 && t <= 1 && u >= -1e-6 && u <= 1 + 1e-6 && t < best) {
        best = t;
        edge = i;
      }
    }
    const f = clamp(((x - E[i]) * ex + (z - E[i + 1]) * ez) / l2, 0, 1),
      d = Math.hypot(E[i] + ex * f - x, E[i + 1] + ez * f - z);
    if (d < nearest) {
      nearest = d;
      closest = i;
    }
  }
  const above = py >= roofAt(I, k, px, pz) - 1e-3,
    below = py <= I[k + 2];
  if (below && (edge < 0 || best < 1e-6)) {
    out.nx = out.nz = 0;
    out.ny = -1;
    out.depth = y - I[k + 2];
    return true;
  }
  if (above) {
    // Over the wall, or over the roof already: still above where it crossed?
    const atWall = edge < 0 ? Infinity : py + (y - py) * best;
    if (edge < 0 || atWall >= roofAt(I, k, px + dx * best, pz + dz * best)) {
      overhead();
      return true;
    }
  }
  if (edge < 0) {
    // Started inside; leave by the shortest way.
    if (roof - y < nearest) {
      overhead();
      return true;
    }
    edge = closest;
  }
  const ex = E[edge + 2] - E[edge],
    ez = E[edge + 3] - E[edge + 1],
    l = Math.hypot(ex, ez);
  let nx = ez / l,
    nz = -ex / l,
    s = (x - E[edge]) * nx + (z - E[edge + 1]) * nz;
  if (s > 0) {
    nx = -nx;
    nz = -nz;
    s = -s;
  }
  out.nx = nx;
  out.ny = 0;
  out.nz = nz;
  out.depth = -s;
  return true;
}

// A landmark's triangles, found through a grid of cubes.
export class Soup {
  constructor(positions, cell = 10) {
    this.p = positions;
    this.cell = cell;
    this.cells = new Map();
    this.lo = [Infinity, Infinity, Infinity];
    this.hi = [-Infinity, -Infinity, -Infinity];
    const p = positions;
    for (let i = 0; i + 8 < p.length; i += 9) {
      const lo = [0, 1, 2].map((k) => Math.min(p[i + k], p[i + 3 + k], p[i + 6 + k])),
        hi = [0, 1, 2].map((k) => Math.max(p[i + k], p[i + 3 + k], p[i + 6 + k]));
      for (let k = 0; k < 3; k++) {
        this.lo[k] = Math.min(this.lo[k], lo[k]);
        this.hi[k] = Math.max(this.hi[k], hi[k]);
      }
      const n = this.normal(i);
      if (!n) continue;
      const [a, b, c] = lo.map((v) => Math.floor(v / cell)),
        [d, e, f] = hi.map((v) => Math.floor(v / cell)),
        reach = (cell / 2) * (Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2])) + 1e-6;
      for (let x = a; x <= d; x++)
        for (let y = b; y <= e; y++)
          for (let z = c; z <= f; z++) {
            // Skip cubes that the triangle's plane misses.
            const away = ((x + 0.5) * cell - p[i]) * n[0] + ((y + 0.5) * cell - p[i + 1]) * n[1] + ((z + 0.5) * cell - p[i + 2]) * n[2];
            if (Math.abs(away) > reach) continue;
            const key = this.key(x, y, z),
              list = this.cells.get(key);
            if (list) list.push(i);
            else this.cells.set(key, [i]);
          }
    }
  }
  key(x, y, z) {
    return (x + 1024) * 4194304 + (y + 1024) * 2048 + (z + 1024);
  }
  normal(i) {
    const p = this.p,
      a = p[i + 3] - p[i],
      b = p[i + 4] - p[i + 1],
      c = p[i + 5] - p[i + 2],
      d = p[i + 6] - p[i],
      e = p[i + 7] - p[i + 1],
      f = p[i + 8] - p[i + 2],
      x = b * f - c * e,
      y = c * d - a * f,
      z = a * e - b * d,
      l = Math.hypot(x, y, z);
    return l > 1e-9 ? [x / l, y / l, z / l] : null;
  }
  // First triangle between p and q, from either side.
  hit(px, py, pz, x, y, z, out) {
    const c = this.cell,
      dx = x - px,
      dy = y - py,
      dz = z - pz;
    let best = 1 + 1e-9,
      found = -1;
    const ax = Math.floor(Math.min(px, x) / c),
      bx = Math.floor(Math.max(px, x) / c),
      ay = Math.floor(Math.min(py, y) / c),
      by = Math.floor(Math.max(py, y) / c),
      az = Math.floor(Math.min(pz, z) / c),
      bz = Math.floor(Math.max(pz, z) / c),
      p = this.p;
    for (let i = ax; i <= bx; i++)
      for (let j = ay; j <= by; j++)
        for (let k = az; k <= bz; k++)
          for (const t of this.cells.get(this.key(i, j, k)) || []) {
            const e0 = p[t + 3] - p[t],
              e1 = p[t + 4] - p[t + 1],
              e2 = p[t + 5] - p[t + 2],
              f0 = p[t + 6] - p[t],
              f1 = p[t + 7] - p[t + 1],
              f2 = p[t + 8] - p[t + 2];
            const h0 = dy * f2 - dz * f1,
              h1 = dz * f0 - dx * f2,
              h2 = dx * f1 - dy * f0,
              det = e0 * h0 + e1 * h1 + e2 * h2;
            if (Math.abs(det) < 1e-12) continue;
            const s0 = px - p[t],
              s1 = py - p[t + 1],
              s2 = pz - p[t + 2],
              u = (s0 * h0 + s1 * h1 + s2 * h2) / det;
            if (u < -1e-6 || u > 1 + 1e-6) continue;
            const q0 = s1 * e2 - s2 * e1,
              q1 = s2 * e0 - s0 * e2,
              q2 = s0 * e1 - s1 * e0,
              v = (dx * q0 + dy * q1 + dz * q2) / det;
            if (v < -1e-6 || u + v > 1 + 1e-6) continue;
            const w = (f0 * q0 + f1 * q1 + f2 * q2) / det;
            if (w >= -1e-6 && w < best) {
              best = w;
              found = t;
            }
          }
    if (found < 0) return false;
    let [nx, ny, nz] = this.normal(found);
    if (nx * dx + ny * dy + nz * dz > 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    out.nx = nx;
    out.ny = ny;
    out.nz = nz;
    out.depth = -(1 - best) * (nx * dx + ny * dy + nz * dz);
    return true;
  }
}
