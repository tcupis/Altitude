// Building meshes from OpenMapTiles footprints: heights from OSM, LiDAR or
// a guess by land use and size, pitched or hipped roofs on small houses,
// parapets and plant on large flat roofs. Each vertex carries a facade
// coordinate (window bays across, floors up) and a style for the shader.
import earcut from './earcut.js';
import { RADIUS, clamp } from './geodesy.js';
import { SolidList } from './solids.js';

// Facade styles, read by the building shader (streaming.js).
export const STYLE = { roof: 0, house: 1, office: 2, glass: 3, works: 4, blank: 5, slope: 6, flood: 7, deck: 8 };
// [floor height, bay width] in metres for the styles with windows.
const GRID = { 1: [3.0, 3.2], 2: [3.7, 3.3], 3: [3.9, 1.8], 4: [6.5, 6] };
// Land-use classes from the worker's raster.
export const CLASS = { none: 0, residential: 1, commercial: 2, industrial: 3, civic: 4 };

const hex = (n) => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const palette = (...list) => list.map(hex);
const WALL = {
  // London stock brick, red brick, stucco, brown brick, render.
  1: palette(0xa48f68, 0xa18a62, 0x8e5440, 0x985c45, 0xd6cfbf, 0xe0dbcf, 0x8a7864, 0xc4b79e),
  // Portland stone, concrete, brick, pale render.
  2: palette(0xcdc3ab, 0xbab3a6, 0xa9a193, 0x9e6a52, 0xd8d3c9, 0xb8ab92, 0x8f8a84),
  // Curtain-wall frames and spandrels.
  3: palette(0x6f8592, 0x5e7a7d, 0x4a5761, 0x8c9ba3, 0xb3babb, 0x54646f),
  4: palette(0xa7aaa5, 0xbcb29c, 0x8c9599, 0x9b9081, 0xc2c4bf),
  5: palette(0x9a9286, 0xb0a794, 0x8a7d6c),
};
// Pale metal and white panels.
const AIRSIDE = palette(0xc9cccb, 0xb9c0c3, 0xd8d8d2, 0xa8b2b8);
const ROOF = {
  slope: palette(0x5d5f60, 0x525355, 0x66625e, 0x7f5a4a, 0x73503f, 0x6c625a, 0x86604e, 0x5a5550),
  flat: palette(0x77766f, 0x8b8880, 0x62635f, 0x9d978c, 0x6e6a64),
  works: palette(0xa1a5a4, 0x8b9497, 0xb7b5ac, 0x7f8584),
};
const NAMED = {
  white: 0xe6e3dc, grey: 0x8f8f8c, gray: 0x8f8f8c, lightgrey: 0xc0bfba, lightgray: 0xc0bfba,
  darkgrey: 0x5c5c5a, darkgray: 0x5c5c5a, silver: 0xb6b6b2, black: 0x3c3c3c, brown: 0x8a5a40,
  lightbrown: 0xb08a68, darkbrown: 0x5e4030, beige: 0xd6c9ad, cream: 0xe4dac0, yellow: 0xd2bd78,
  tan: 0xc4ad8c, red: 0x94493a, darkred: 0x6e3a30, maroon: 0x6e3a30, orange: 0xc47a4c,
  pink: 0xd2a69e, blue: 0x5c7290, lightblue: 0x8ca6be, green: 0x627a5c, sandstone: 0xc6b28a,
};

function osmColour(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase().replace(/[\s_-]/g, '');
  let n = NAMED[text];
  if (n === undefined) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text);
    if (!m) return null;
    const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    n = parseInt(h, 16);
  }
  // Mapped colours are often pure swatches; soften them towards weathered stone.
  const c = hex(n),
    lum = (c[0] + c[1] + c[2]) / 3;
  const target = clamp(lum, 70, 215);
  return c.map((v) => clamp(Math.round((v + target - lum) * 0.78 + 172 * 0.22), 30, 235));
}

const pick = (list, random) => list[Math.floor(random() * list.length) % list.length];
const shade = (c, k) => c.map((v) => clamp(Math.round(v * k), 0, 255));

function ringArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return sum * 0.5;
}

export function ringsToPolygons(paths) {
  const polygons = [];
  let orientation;
  for (const ring of paths) {
    const area = ringArea(ring);
    if (ring.length < 3 || Math.abs(area) < 1e-12) continue;
    orientation ??= Math.sign(area);
    if (Math.sign(area) === orientation || !polygons.length) polygons.push([ring]);
    else polygons.at(-1).push(ring);
  }
  return polygons;
}

export function inRing(u, v, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i],
      [bx, by] = ring[j];
    if (ay > v !== by > v && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

// Drop footprint corners that move the outline by less than `slack`.
function simplifyRing(ring, slack) {
  if (ring.length <= 4) return ring;
  const keep = [];
  for (let i = 0; i < ring.length; i++) {
    const a = keep.at(-1) || ring.at(-1),
      p = ring[i],
      b = ring[(i + 1) % ring.length];
    const du = b[0] - a[0],
      dv = b[1] - a[1],
      len = Math.hypot(du, dv);
    const off = len ? Math.abs((p[0] - a[0]) * dv - (p[1] - a[1]) * du) / len : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (off > slack) keep.push(p);
  }
  return keep.length >= 4 ? keep : ring;
}

const inPolygon = (u, v, rings) => rings.reduce((inside, ring) => inside !== inRing(u, v, ring), false);

// Minimum-area bounding rectangle of a ring (in metres) over its hull edges.
function orientedBox(ring, span) {
  const pts = ring.map((p) => [p[0] * span, p[1] * span]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [],
    upper = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i],
      b = hull[(i + 1) % hull.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const ax = (b[0] - a[0]) / len,
      ay = (b[1] - a[1]) / len;
    let s0 = Infinity,
      s1 = -Infinity,
      t0 = Infinity,
      t1 = -Infinity;
    for (const p of hull) {
      const s = p[0] * ax + p[1] * ay,
        t = -p[0] * ay + p[1] * ax;
      s0 = Math.min(s0, s);
      s1 = Math.max(s1, s);
      t0 = Math.min(t0, t);
      t1 = Math.max(t1, t);
    }
    const area = (s1 - s0) * (t1 - t0);
    if (!best || area < best.area) {
      const s = (s0 + s1) / 2,
        t = (t0 + t1) / 2;
      best = { area, ax, ay, cx: s * ax - t * ay, cy: s * ay + t * ax, l: (s1 - s0) / 2, w: (t1 - t0) / 2 };
    }
  }
  if (!best) return null;
  // Keep the long axis in a.
  if (best.w > best.l) Object.assign(best, { ax: -best.ay, ay: best.ax, l: best.w, w: best.l });
  return best;
}

// Growable typed vertex arrays; the main thread uploads them unchanged. Faces
// are grouped by building, so the index can run from the largest to the
// smallest and distant tiles draw only the part that is big enough to see.
export class Builder {
  constructor() {
    this.n = 0;
    this.ni = 0;
    this.cap = 0;
    this.delay = 0;
    this.index = new Uint32Array(1 << 16);
    this.fine = []; // triangles only drawn close up
    this.groups = [];
    this.detail = false;
    this.solids = null; // collision shapes, when they are wanted
    this.grow(1 << 14);
  }
  grow(cap) {
    const resize = (old, size, Type) => {
      const next = new Type(cap * size);
      if (old) next.set(old.subarray(0, this.n * size));
      return next;
    };
    this.position = resize(this.position, 3, Float32Array);
    this.normal = resize(this.normal, 4, Int8Array);
    this.tint = resize(this.tint, 4, Uint8Array);
    this.facade = resize(this.facade, 2, Int16Array);
    this.delays = resize(this.delays, 1, Uint8Array);
    this.cap = cap;
  }
  vertex(p, n, tint, style, fu, fv) {
    if (this.n === this.cap) this.grow(this.cap * 2);
    const i = this.n++;
    this.position[i * 3] = p[0];
    this.position[i * 3 + 1] = p[1];
    this.position[i * 3 + 2] = p[2];
    this.normal[i * 4] = Math.round(n[0] * 127);
    this.normal[i * 4 + 1] = Math.round(n[1] * 127);
    this.normal[i * 4 + 2] = Math.round(n[2] * 127);
    this.tint.set(tint, i * 4);
    this.tint[i * 4 + 3] = style;
    // Facade coordinates in sixteenths.
    this.facade[i * 2] = clamp(Math.round(fu * 16), -32768, 32767);
    this.facade[i * 2 + 1] = clamp(Math.round(fv * 16), -32768, 32767);
    this.delays[i] = this.delay;
    return i;
  }
  // Starts a building; `size` in metres is how large it looks from afar.
  begin(size) {
    this.groups.push({ size, from: this.ni, fine: this.fine.length, vertex: this.n });
  }
  // A plain box in place of a small building with many faces: as long and wide as the
  // building, less what its corners leave empty. Far away nobody can tell.
  // g: the building's group; returns the first index and the count in this.box.
  simplify(g) {
    if (g.to - g.from <= 36 || g.size > 60) return;
    const at = (i) => [this.position[i * 3], this.position[i * 3 + 1], this.position[i * 3 + 2]];
    let low = Infinity, high = -Infinity, floor = Infinity, floors = -Infinity, wall = -1, roof = -1, plan = 0, longest = 0;
    let ax = 1, az = 0;
    const points = [];
    for (let k = g.from; k < g.to; k += 3) {
      const [a, b, c] = [this.index[k], this.index[k + 1], this.index[k + 2]];
      if (a === b) continue;
      const p = at(a), q = at(b), r = at(c);
      const up = this.normal[a * 4 + 1];
      if (up > 30) {
        plan += Math.abs((q[0] - p[0]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[0] - p[0])) / 2;
        roof = a;
      } else if (Math.abs(up) < 30) {
        const dx = q[0] - p[0], dz = q[2] - p[2], l = Math.hypot(dx, dz);
        if (wall < 0) wall = a;
        if (l > longest) {
          longest = l;
          ax = dx / l;
          az = dz / l;
          wall = a;
        }
        for (const v of [a, b, c]) {
          floor = Math.min(floor, this.facade[v * 2 + 1]);
          floors = Math.max(floors, this.facade[v * 2 + 1]);
        }
      }
      for (const v of [p, q, r]) {
        points.push(v);
        low = Math.min(low, v[1]);
        high = Math.max(high, v[1]);
      }
    }
    if (wall < 0 || roof < 0 || plan <= 0) return;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const [x, , z] of points) {
      const s = x * ax + z * az, t = z * ax - x * az;
      s0 = Math.min(s0, s);
      s1 = Math.max(s1, s);
      t0 = Math.min(t0, t);
      t1 = Math.max(t1, t);
    }
    const area = (s1 - s0) * (t1 - t0), share = plan / Math.max(area, 0.01);
    // Courtyards and long bent terraces keep their real shape.
    if (share < 0.55) return;
    const k = Math.min(1, Math.sqrt(share)), ms = (s0 + s1) / 2, mt = (t0 + t1) / 2,
      hs = ((s1 - s0) / 2) * k, ht = ((t1 - t0) / 2) * k;
    // Pitched roofs: a flat top a little below the ridge fills the same outline.
    const pitched = Math.abs(this.normal[roof * 4 + 1]) < 120, top = pitched ? high - Math.min(2, (high - low) * 0.15) : high;
    const corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
      const s = ms + i * hs, t = mt + j * ht;
      return [s * ax - t * az, s * az + t * ax];
    });
    const colour = (i) => [...this.tint.subarray(i * 4, i * 4 + 3)],
      wallTint = colour(wall), wallStyle = this.tint[wall * 4 + 3], roofTint = colour(roof), roofStyle = this.tint[roof * 4 + 3];
    const bay = GRID[wallStyle]?.[1] ?? 3.3, from = this.ni;
    this.delay = this.delays[g.vertex];
    for (let i = 0; i < 4; i++) {
      const p = corner[i], q = corner[(i + 1) % 4], w = Math.max(1, Math.round((i % 2 ? ht : hs) * 2 / bay));
      this.face([[p[0], low, p[1]], [q[0], low, q[1]], [q[0], top, q[1]], [p[0], top, p[1]]],
        [[0, floor / 16], [w, floor / 16], [w, floors / 16], [0, floors / 16]],
        [p[0] + q[0] - 2 * (ms * ax - mt * az), 0, p[1] + q[1] - 2 * (ms * az + mt * ax)], wallTint, wallStyle);
    }
    this.face(corner.map(([x, z]) => [x, top, z]), corner.map(([x, z]) => [(x % 512) / 2, (z % 512) / 2]), [0, 1, 0], roofTint, roofStyle);
    g.box = [from, this.ni];
  }
  // Takes back triangles that a later building turned out to hide.
  erase(from, to) {
    for (let i = from; i < to; i++) this.index[i] = this.index[from];
  }
  tri(a, b, c) {
    if (this.detail) {
      this.fine.push(a, b, c);
      return;
    }
    if (this.ni + 3 > this.index.length) {
      const next = new Uint32Array(this.index.length * 2);
      next.set(this.index);
      this.index = next;
    }
    this.index[this.ni++] = a;
    this.index[this.ni++] = b;
    this.index[this.ni++] = c;
  }
  // A flat convex face (3 or 4 points) turned to face along hint.
  face(points, facade, hint, tint, style) {
    const [p0, p1, p2] = points;
    const a = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]],
      b = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const l = Math.hypot(...n);
    if (l < 1e-9) return;
    n = n.map((v) => v / l);
    const flip = n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] < 0;
    if (flip) n = n.map((v) => -v);
    const ids = points.map((p, i) => this.vertex(p, n, tint, style, facade[i][0], facade[i][1]));
    if (flip) ids.reverse();
    for (let i = 1; i + 1 < ids.length; i++) this.tri(ids[0], ids[i], ids[i + 1]);
  }
  arrays() {
    let index;
    const groups = this.groups,
      levels = [];
    groups.forEach((g, i) => {
      g.to = groups[i + 1]?.from ?? this.ni;
      g.fineTo = groups[i + 1]?.fine ?? this.fine.length;
      g.vertexTo = groups[i + 1]?.vertex ?? this.n;
    });
    // The boxes' own vertices follow all others.
    const real = this.n, ends = this.ni;
    this.detail = false;
    for (const g of groups) this.simplify(g);
    groups.sort((a, b) => b.size - a.size);
    // Vertices go in the same order, so the GPU reads memory straight through.
    index = new Uint32Array(ends + this.fine.length);
    const order = new Uint32Array(this.n);
    let next = 0;
    for (const g of groups) {
      g.shift = next - g.vertex;
      for (let i = g.vertex; i < g.vertexTo; i++) order[next++] = i;
    }
    for (let i = real; i < this.n; i++) order[next++] = i;
    // Index lengths for about 128 sizes: [size, length, far length, size...]. The far
    // index has the boxes in place of the buildings that have one.
    let at = 0,
      noted = 0;
    const every = ends / 128,
      far = new Uint32Array(this.ni);
    let farAt = 0;
    groups.forEach((g, i) => {
      for (let k = g.from; k < g.to; k += 3) {
        if (this.index[k] === this.index[k + 1]) continue;
        for (let j = 0; j < 3; j++) index[at++] = this.index[k + j] + g.shift;
      }
      const [boxFrom, boxTo] = g.box ?? [g.from, g.to];
      for (let k = boxFrom; k < boxTo; k += 3) {
        if (this.index[k] === this.index[k + 1]) continue;
        for (let j = 0; j < 3; j++) far[farAt++] = this.index[k + j] + (g.box ? 0 : g.shift);
      }
      if (at - noted >= every || i === groups.length - 1) {
        levels.push(g.size, at, farAt);
        noted = at;
      }
    });
    const coarse = at;
    for (const g of groups) for (let i = g.fine; i < g.fineTo; i++) index[at++] = this.fine[i] + g.shift;
    const sorted = (from, size) => {
      const to = new from.constructor(this.n * size);
      for (let i = 0; i < this.n; i++) for (let k = 0; k < size; k++) to[i * size + k] = from[order[i] * size + k];
      return to;
    };
    // Positions as 16-bit fractions of the tile's extent, with the arrival
    // order in the fourth place: 20 bytes a vertex in all.
    const p = sorted(this.position, 3),
      delays = sorted(this.delays, 1),
      low = [Infinity, Infinity, Infinity],
      high = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.n * 3; i++) {
      const k = i % 3;
      if (p[i] < low[k]) low[k] = p[i];
      if (p[i] > high[k]) high[k] = p[i];
    }
    const centre = low.map((v, k) => (this.n ? (v + high[k]) / 2 : 0)),
      extent = this.n ? Math.max(1, ...high.map((v, k) => v - centre[k])) : 1;
    const packed = new Int16Array(this.n * 4);
    let reach = 0;
    for (let i = 0; i < this.n; i++) {
      let d = 0;
      for (let k = 0; k < 3; k++) {
        const v = (p[i * 3 + k] - centre[k]) / extent;
        packed[i * 4 + k] = Math.round(v * 32767);
        d += v * v;
      }
      if (d > reach) reach = d;
      packed[i * 4 + 3] = Math.round((delays[i] / 255) * 32767);
    }
    return {
      levels: new Float32Array(levels),
      frame: [...centre, extent, Math.sqrt(reach)],
      positions: packed,
      normals: sorted(this.normal, 4),
      tint: sorted(this.tint, 4),
      facade: sorted(this.facade, 2),
      coarse,
      farIndex: this.n < 65536 ? new Uint16Array(far.subarray(0, farAt)) : far.slice(0, farAt),
      index: this.n < 65536 ? new Uint16Array(index.subarray(0, at)) : index.slice(0, at),
    };
  }
}

function guessHeight(cls, area, thin, random) {
  if (area < 45) return 2.8 + random() * 1.6; // sheds and garages
  if (cls === CLASS.industrial) return 6 + random() * 5 + Math.min(6, area / 3000);
  if (cls === CLASS.commercial) return 9 + random() * 13 + Math.min(12, area / 500);
  if (cls === CLASS.civic) return 8 + random() * 8;
  if (thin || area < 170) return 6.5 + random() * 3;
  if (area < 450) return 8 + random() * 5;
  return 10 + random() * 11 + Math.min(10, area / 700);
}

// Builds every footprint polygon in the building layer.
// height(u, v): terrain surface; blocked(u, v): excluded areas;
// classAt(u, v): CLASS code; lidar(lat, lon): measured height or null.
// solid: also return the shapes that aircraft collide with.
export function buildBuildings({ z, space, layers, height, blocked, classAt, airside, lidar, random, extra, solid }) {
  const out = new Builder();
  if (solid) out.solids = new SolidList();
  extra?.(out);
  const span = space.span,
    near = z >= 14;
  const limit = near ? 14000 : 9000,
    vertexLimit = 1600000;
  // Unit directions from the earth's centre, so p(h) is one multiply.
  const dirOf = (u, v) => {
    const p = space.point(u, v, 0);
    return [p[0] / RADIUS, (p[1] + RADIUS) / RADIUS, p[2] / RADIUS];
  };
  const at = (d, h) => [d[0] * (RADIUS + h), d[1] * (RADIUS + h) - RADIUS, d[2] * (RADIUS + h)];
  const up = [0, 1, 0];
  // Walls by footprint edge, to find the ones that neighbours share.
  const walls = new Map();
  let count = 0;
  const simplify = (ring) => simplifyRing(ring, (near ? 0.35 : 3.8) / span);
  for (const feature of layers.building || []) {
    if (feature.type !== 3 || feature.properties.hide_3d) continue;
    const props = feature.properties;
    for (let rings of ringsToPolygons(feature.paths.map(simplify))) {
      if (count >= limit || out.n > vertexLimit) break;
      let shell = rings[0];
      let u = 0,
        v = 0;
      for (const p of shell) {
        u += p[0];
        v += p[1];
      }
      u /= shell.length;
      v /= shell.length;
      if (u < 0 || u >= 1 || v < 0 || v >= 1 || blocked(u, v)) continue;
      let area = Math.abs(ringArea(shell));
      for (let i = 1; i < rings.length; i++) area -= Math.abs(ringArea(rings[i]));
      area *= span * span;
      if (area < 10) continue;
      const mapped = Number(props.render_height) || 0;
      const minHeight = Math.max(0, Number(props.render_min_height) || 0);
      if (!near && area < 90 && mapped < 15) continue;
      count++;
      const box = orientedBox(shell, span);
      const cls = classAt(u, v);
      const thin = box && box.w < 6.5;
      // OpenMapTiles writes 5 m for untagged buildings: prefer LiDAR there.
      const measured = !mapped || mapped === 5 ? lidar(...space.geo(u, v)) : 0;
      const role = airside?.(u, v, area, shell);
      // Untagged airport buildings get a height that suits the job.
      const usual = role && (!mapped || mapped === 5) ? (role === 'terminal' ? 14 + Math.min(10, area / 4000) : 7 + Math.min(11, area / 420)) : 0;
      const total = clamp(measured || usual || mapped || guessHeight(cls, area, thin, random), 2.5, 600);
      const base = clamp(minHeight, 0, Math.max(0, total - 1.5));
      out.delay = Math.round((1 - clamp(total / 60, 0, 1)) * (0.2 + 0.8 * random()) * 255);
      // Style, wall and roof colours.
      const colour = osmColour(props.colour);
      const glassy = props.colour === '#5a81a0';
      let style;
      if (total - base < 3.4 || area < 22) style = STYLE.blank;
      else if (glassy || (total >= 48 && random() < 0.75)) style = STYLE.glass;
      else if (cls === CLASS.industrial || (area > 2500 && total < 16 && cls !== CLASS.residential)) style = STYLE.works;
      else if (cls === CLASS.residential ? total < 30 : area < 260 && total < 14) style = STYLE.house;
      else style = STYLE.office;
      if (role && style !== STYLE.blank) style = role === 'terminal' ? STYLE.glass : STYLE.works;
      const wall = colour || pick(role ? AIRSIDE : WALL[style === STYLE.blank ? 5 : style], random);
      const rect = box ? area / (4 * box.l * box.w) : 0;
      const pitched =
        box &&
        base === 0 &&
        rings.length === 1 &&
        rect > 0.82 &&
        style !== STYLE.glass &&
        style !== STYLE.works &&
        total < 18 &&
        box.w < 7.5 &&
        box.w > 1.6 &&
        (style === STYLE.house || area < 320) &&
        random() < 0.92;
      // Tiles this far away show small buildings only a few pixels wide: a box
      // of the same area, height and roof colour looks the same from there and
      // takes a third of the triangles.
      const boxed = !near && box && rect > (area < 900 ? 0.45 : 0.72) && area < 2500;
      if (!near) rings = rings.filter((ring, i) => !i || Math.abs(ringArea(ring)) * span * span > 160);
      if (boxed) {
        const k = Math.sqrt(Math.min(1, rect)),
          l = box.l * k,
          w = box.w * k;
        shell = [[-l, -w], [l, -w], [l, w], [-l, w]].map(([s, t]) => [(box.cx + box.ax * s - box.ay * t) / span, (box.cy + box.ay * s + box.ax * t) / span]);
        rings = [shell];
      }
      const rise = pitched ? Math.min(5.5, box.w * (0.6 + random() * 0.35)) : 0;
      const ground = height(u, v);
      let high = ground;
      for (const p of shell) high = Math.max(high, height(p[0], p[1]));
      // Walls finish at the eaves; pitched roofs add their rise above that.
      const eave = Math.max(ground + total - rise * 0.55, high + 2.2);
      const floorBase = ground + base;
      out.begin(Math.hypot(Math.sqrt(area), total) / 1.3);
      const parapet = near && !pitched && style !== STYLE.blank && area > 320 ? 0.7 + random() * 0.6 : 0;
      const grid = GRID[style];
      const floors = grid ? Math.max(1, Math.round((eave - floorBase) / grid[0])) : 1;
      const floorH = (eave - floorBase) / floors;
      const wallStyle = style === STYLE.house && floorH > 4.6 ? STYLE.blank : style;
      const roofTint = pitched ? pick(ROOF.slope, random) : style === STYLE.works ? pick(ROOF.works, random) : pick(ROOF.flat, random);
      const lip = shade(wall, 0.86);
      // Integer bay offsets give every building its own lit-window pattern.
      let bay = Math.floor(random() * 997);
      const dirs = rings.map((ring) => ring.map((p) => dirOf(p[0], p[1]))),
        [u0, v0] = shell[0];
      if (solid) {
        // The earth falls away towards the tile's edge.
        const low = at(dirOf(u, v), 0)[1];
        let roof = null;
        if (pitched && !boxed) {
          const ridge = at(dirOf(box.cx / span, box.cy / span), 0);
          roof = { x: ridge[0], z: ridge[2], ax: -box.ay, az: box.ax, half: box.w + 0.3, rise };
        }
        const plan = dirs.map((ring) => ring.map((d) => [d[0] * (RADIUS + eave), d[2] * (RADIUS + eave)]));
        out.solids.prism(plan, floorBase + low, eave + low, { roof, standing: base === 0 });
      }
      for (let r = 0; r < rings.length; r++) {
        const ring = rings[r],
          dir = dirs[r];
        // Find which side of this ring is outside, from its longest edge.
        let longest = 0,
          best = -1;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i],
            b = ring[(i + 1) % ring.length];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len > longest) [longest, best] = [len, i];
        }
        if (best < 0) continue;
        const a0 = ring[best],
          b0 = ring[(best + 1) % ring.length];
        const nx = (b0[1] - a0[1]) / longest,
          ny = -(b0[0] - a0[0]) / longest;
        const eps = 2e-7 + longest * 1e-3;
        const side = inPolygon((a0[0] + b0[0]) / 2 + nx * eps, (a0[1] + b0[1]) / 2 + ny * eps, rings) ? -1 : 1;
        for (let i = 0; i < ring.length; i++) {
          const j = (i + 1) % ring.length,
            a = ring[i],
            b = ring[j];
          const du = b[0] - a[0],
            dv = b[1] - a[1],
            len = Math.hypot(du, dv) * span;
          if (len < 0.05) continue;
          const hint = [(side * dv * span) / len, 0, (-side * du * span) / len];
          const ga = base > 0 ? floorBase : height(a[0], a[1]) - 0.6,
            gb = base > 0 ? floorBase : height(b[0], b[1]) - 0.6;
          const bays = grid ? Math.max(1, Math.round(len / grid[1])) : 1;
          // Where two buildings touch, only the part of the taller wall that
          // rises above its neighbour can be seen.
          let foot = null,
            hidden = false,
            edge = null;
          if (near && base === 0) {
            const a1 = Math.round(a[0] * 8192) * 65536 + Math.round(a[1] * 8192),
              b1 = Math.round(b[0] * 8192) * 65536 + Math.round(b[1] * 8192);
            edge = a1 < b1 ? a1 + ',' + b1 : b1 + ',' + a1;
            const other = walls.get(edge);
            if (other && other.id !== count) {
              const facing = other.hint[0] * hint[0] + other.hint[2] * hint[2] < 0;
              if (eave <= other.eave + 0.05) hidden = true;
              else {
                foot = other.eave - 0.3;
                if (facing) out.erase(other.from, other.to);
              }
            }
          }
          const ya = foot ?? ga,
            yb = foot ?? gb;
          const fa = (ya - floorBase) / floorH,
            fb = (yb - floorBase) / floorH;
          const from = out.ni;
          if (!hidden)
            out.face(
              [at(dir[i], ya), at(dir[j], yb), at(dir[j], eave), at(dir[i], eave)],
              [[bay, fa], [bay + bays, fb], [bay + bays, floors], [bay, floors]],
              hint,
              wall,
              wallStyle,
            );
          if (edge && !hidden) walls.set(edge, { id: count, hint, eave, from, to: out.ni });
          if (parapet) {
            const top = eave + parapet,
              quad = [at(dir[i], eave), at(dir[j], eave), at(dir[j], top), at(dir[i], top)],
              f = [[0, 0], [1, 0], [1, 1], [0, 1]];
            out.detail = true;
            out.face(quad, f, hint, lip, STYLE.blank);
            out.face(quad, f, hint.map((h) => -h), shade(wall, 0.62), STYLE.blank);
            out.detail = false;
          }
          bay = (bay + bays + 1) % 1900;
        }
      }
      if (pitched && !boxed) {
        pitchedRoof(out, box, space, dirOf, at, eave, rise, roofTint, wall, random() < (box.l > box.w * 2.2 ? 0.15 : 0.55));
      } else {
        // Flat roof cap.
        const flat = [],
          holes = [],
          ids = [];
        for (let r = 0; r < rings.length; r++) {
          if (r) holes.push(flat.length / 2);
          for (let i = 0; i < rings[r].length; i++) {
            const p = rings[r][i];
            flat.push(p[0], p[1]);
            ids.push(out.vertex(at(dirs[r][i], eave), up, roofTint, STYLE.roof, (p[0] - u0) * span, (p[1] - v0) * span));
          }
        }
        const tris = earcut(flat, holes, 2);
        // Earcut keeps the ring's winding; turn the cap to face up.
        let flip = false;
        if (tris.length) {
          const [i0, i1, i2] = tris;
          const ax = flat[i1 * 2] - flat[i0 * 2],
            ay = flat[i1 * 2 + 1] - flat[i0 * 2 + 1];
          const bx = flat[i2 * 2] - flat[i0 * 2],
            by = flat[i2 * 2 + 1] - flat[i0 * 2 + 1];
          // Tile v points south, so a positive (u, v) cross product faces down.
          flip = ax * by - ay * bx > 0;
        }
        for (let i = 0; i < tris.length; i += 3) {
          if (flip) out.tri(ids[tris[i]], ids[tris[i + 2]], ids[tris[i + 1]]);
          else out.tri(ids[tris[i]], ids[tris[i + 1]], ids[tris[i + 2]]);
        }
        if (near && box && area > 380 && style !== STYLE.blank) {
          out.detail = total < 40;
          rooftop(out, box, rings, space, dirOf, at, eave, total, area, random);
          out.detail = false;
        }
      }
    }
    if (count >= limit || out.n > vertexLimit) break;
  }
  return { ...out.arrays(), count, solids: out.solids?.pack() };
}

// Gabled or hipped roof over the oriented box of a near-rectangular house.
function pitchedRoof(out, box, space, dirOf, at, eave, rise, roofTint, wall, hipped) {
  const span = space.span,
    over = 0.3;
  const { ax, ay, cx, cy } = box;
  const bx = -ay,
    by = ax;
  const l = box.l + (hipped ? over : 0),
    w = box.w + over;
  const pt = (s, t, h) => at(dirOf((cx + ax * s + bx * t) / span, (cy + ay * s + by * t) / span), h);
  const ridge = hipped ? Math.max(0, l - w) : l;
  const top = eave + rise;
  const sideHint = (t) => [bx * t, 0.5, by * t];
  const slope = (s, h) => [s, (h - eave) * 1.7];
  for (const t of [-1, 1]) {
    out.face(
      [pt(-l, t * w, eave), pt(l, t * w, eave), pt(ridge, 0, top), pt(-ridge, 0, top)],
      [slope(-l, eave), slope(l, eave), slope(ridge, top), slope(-ridge, top)],
      sideHint(t),
      roofTint,
      STYLE.slope,
    );
  }
  for (const s of [-1, 1]) {
    const hint = [ax * s, hipped ? 0.5 : 0, ay * s];
    if (hipped) {
      out.face(
        [pt(s * l, -w, eave), pt(s * l, w, eave), pt(s * ridge, 0, top)],
        [slope(-w, eave), slope(w, eave), slope(0, top)],
        hint,
        roofTint,
        STYLE.slope,
      );
    } else {
      // Gable end: a wall triangle flush with the end wall.
      out.face(
        [pt(s * box.l, -box.w, eave), pt(s * box.l, box.w, eave), pt(s * box.l, 0, top)],
        [[0, 0], [1, 0], [0.5, 1]],
        hint,
        wall,
        STYLE.blank,
      );
    }
  }
}

// Plant rooms, lift housings and air-handling units on large flat roofs.
function rooftop(out, box, rings, space, dirOf, at, eave, total, area, random) {
  const span = space.span;
  const { ax, ay, cx, cy } = box;
  const bx = -ay,
    by = ax;
  const units = Math.min(6, 1 + Math.floor(area / 900 + random() * 2));
  const grey = [
    [168, 168, 162],
    [140, 142, 140],
    [186, 182, 172],
  ];
  for (let k = 0; k < units; k++) {
    // A tall building often has one large plant room in the middle.
    const big = k === 0 && total > 25;
    const hl = big ? box.l * (0.25 + random() * 0.15) : 1 + random() * 3,
      hw = big ? box.w * (0.25 + random() * 0.15) : 1 + random() * 2.2;
    const h = big ? 3 + random() * 3 : 1.2 + random() * 2.2;
    const s = big ? 0 : (random() * 2 - 1) * Math.max(0, box.l - hl - 1),
      t = big ? 0 : (random() * 2 - 1) * Math.max(0, box.w - hw - 1);
    const corner = (i, j) => [(cx + ax * (s + i * hl) + bx * (t + j * hw)) / span, (cy + ay * (s + i * hl) + by * (t + j * hw)) / span];
    const corners = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    if (!corners.every((c) => inPolygon(c[0], c[1], rings))) continue;
    const d = corners.map((c) => dirOf(c[0], c[1]));
    const c = pick(grey, random),
      top = eave + h;
    const f = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const mx = (corners[i][0] + corners[j][0]) / 2 - (cx + ax * s + bx * t) / span,
        my = (corners[i][1] + corners[j][1]) / 2 - (cy + ay * s + by * t) / span;
      out.face([at(d[i], eave - 0.2), at(d[j], eave - 0.2), at(d[j], top), at(d[i], top)], f, [mx, 0, my], shade(c, 0.9), STYLE.blank);
    }
    out.face(d.map((x) => at(x, top)), f, [0, 1, 0], c, STYLE.roof);
  }
}
