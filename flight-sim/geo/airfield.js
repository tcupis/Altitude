// One airfield from map data: taxiways and aprons laid on the terrain, paint, lights,
// stands, fences and the network of taxi routes. Runs in a worker and has no drawing
// code. Positions are metres [right, along] in a frame that points down the longest
// runway; meshes use x = right, y = up, z = -along.
import earcut from './earcut.js';
import { RADIUS, clamp, tileXY, tileLat, tileLon, sampleSurface, seededRandom } from './geodesy.js';
import { ringsToPolygons, inRing } from './buildings.js';
import { localFrame } from './airfield-ground.js';

// Surface kinds read by surfaceMaterial in pavement.js.
export const KIND = { asphalt: 0, concrete: 1, turf: 2, dirt: 3, white: 4, yellow: 5, shoulder: 6, red: 7 };
// Parked aircraft: length, span and how far the nose stops from the gate.
export const PARKED = {
  jumbo: { length: 72.7, span: 79.8, gap: 9 },
  wide: { length: 64, span: 61, gap: 9 },
  narrow: { length: 38, span: 36, gap: 7 },
  regional: { length: 29, span: 27, gap: 7 },
  light: { length: 8.5, span: 11, gap: 0 },
};
const CELL = 60;
const hypot = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Line segments in a grid of bins, for nearest and crossing tests.
class Segments {
  constructor() {
    this.list = [];
    this.bins = new Map();
  }
  *cells(s) {
    const x0 = Math.floor(Math.min(s.a[0], s.b[0]) / CELL),
      x1 = Math.floor(Math.max(s.a[0], s.b[0]) / CELL),
      y0 = Math.floor(Math.min(s.a[1], s.b[1]) / CELL),
      y1 = Math.floor(Math.max(s.a[1], s.b[1]) / CELL);
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) yield i + ',' + j;
  }
  add(s) {
    s.dx = s.b[0] - s.a[0];
    s.dy = s.b[1] - s.a[1];
    s.l = Math.hypot(s.dx, s.dy);
    if (s.l < 0.05) return;
    this.list.push(s);
    for (const k of this.cells(s)) {
      if (!this.bins.has(k)) this.bins.set(k, []);
      this.bins.get(k).push(s);
    }
  }
  // Nearest segment within `reach`: { s, d, p }.
  nearest(p, reach, skip) {
    let best = null;
    const r = Math.ceil(reach / CELL),
      ix = Math.floor(p[0] / CELL),
      iy = Math.floor(p[1] / CELL);
    for (let i = ix - r; i <= ix + r; i++)
      for (let j = iy - r; j <= iy + r; j++)
        for (const s of this.bins.get(i + ',' + j) || []) {
          if (skip?.(s)) continue;
          const t = clamp(((p[0] - s.a[0]) * s.dx + (p[1] - s.a[1]) * s.dy) / (s.l * s.l), 0, 1),
            q = [s.a[0] + s.dx * t, s.a[1] + s.dy * t],
            d = hypot(p, q);
          if (d < (best?.d ?? reach)) best = { s, d, p: q };
        }
    return best;
  }
}

class Surface {
  constructor() {
    this.p = [];
    this.kind = [];
    this.glow = [];
  }
  arrays() {
    return { position: new Float32Array(this.p), kind: new Float32Array(this.kind), glow: new Float32Array(this.glow) };
  }
}

// Keep the part of a convex polygon where the linear function f is not negative.
function clip(poly, f) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length],
      fa = f(a),
      fb = f(b);
    if (fa >= 0) out.push(a);
    if (fa >= 0 !== fb >= 0) {
      const t = fa / (fa - fb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

// Pieces of a polyline inside the unit square, so neighbouring tiles do not overlap.
function clipLine(path) {
  const out = [];
  let run = null;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      d = [b[0] - a[0], b[1] - a[1]];
    let t0 = 0,
      t1 = 1;
    for (const k of [0, 1]) {
      if (Math.abs(d[k]) < 1e-12) {
        if (a[k] < 0 || a[k] > 1) t1 = -1;
        continue;
      }
      const u = -a[k] / d[k],
        v = (1 - a[k]) / d[k];
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    if (t1 <= t0) {
      run = null;
      continue;
    }
    const at = (t) => [a[0] + d[0] * t, a[1] + d[1] * t];
    if (!run || t0 > 0) out.push((run = [at(t0)]));
    run.push(at(t1));
    if (t1 < 1) run = null;
  }
  return out;
}

// Map shapes from every tile, in local metres.
function gather(tiles, frame) {
  const g = { paths: [], aprons: [], gates: [], bounds: [], pads: [], buildings: [], roads: new Segments(), talls: [] };
  const boxOf = (ring) => {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of ring) {
      b[0] = Math.min(b[0], x);
      b[1] = Math.min(b[1], y);
      b[2] = Math.max(b[2], x);
      b[3] = Math.max(b[3], y);
    }
    return b;
  };
  for (const tile of tiles) {
    const { layers, space } = tile,
      local = ([u, v]) => frame.to(...space.geo(u, v));
    for (const f of layers.aeroway || []) {
      const c = f.properties.class,
        ref = String(f.properties.ref || '');
      if (c === 'taxiway' && f.type === 2) {
        for (const p of f.paths) for (const q of clipLine(p)) g.paths.push({ ref, p: q.map(local) });
      } else if ((c === 'apron' || c === 'taxiway' || c === 'helipad') && f.type === 3) {
        for (const rings of ringsToPolygons(f.paths)) {
          const ring = rings[0].map(local);
          let area = 0;
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
          (c === 'helipad' ? g.pads : g.aprons).push({
            tile, rings, ring, holes: rings.slice(1).map((h) => h.map(local)), taxi: c === 'taxiway', area: Math.abs(area) / 2, box: boxOf(ring),
          });
        }
      } else if (c === 'gate' && f.type === 1) {
        for (const [p] of f.paths) {
          if (p[0] < 0 || p[0] >= 1 || p[1] < 0 || p[1] >= 1) continue;
          const q = local(p);
          if (!g.gates.some((o) => hypot(o.p, q) < 14)) g.gates.push({ p: q, ref });
        }
      } else if (c === 'aerodrome' && f.type === 3) {
        for (const rings of ringsToPolygons(f.paths))
          g.bounds.push({ ring: rings[0].map(local), lines: clipLine([...rings[0], rings[0][0]]).map((q) => q.map(local)) });
      }
    }
    for (const f of layers.building || []) {
      if (f.type !== 3) continue;
      for (const path of f.paths) {
        if (path.length < 3) continue;
        const ring = path.map(local),
          box = boxOf(ring),
          h = Number(f.properties.render_height) || 0;
        g.buildings.push({ ring, box });
        if (h >= 24 && h < 140 && (box[2] - box[0]) * (box[3] - box[1]) < 1600) g.talls.push({ p: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], h });
      }
    }
    for (const f of layers.transportation || []) {
      if (f.type !== 2 || f.properties.brunnel === 'tunnel') continue;
      for (const path of f.paths) {
        const p = path.map(local);
        for (let i = 1; i < p.length; i++) g.roads.add({ a: p[i - 1], b: p[i] });
      }
    }
  }
  return g;
}

// tiles: [{ z, x, y, space, layers, heights, size }]; runways: prepared rows.
export function buildAirfield({ lat, lon, heading, size, runways, tiles, seed = 1 }) {
  const frame = localFrame(lat, lon, heading),
    random = seededRandom(seed),
    Z = tiles[0].z,
    byKey = new Map(tiles.map((t) => [t.x + '/' + t.y, t]));
  const { paths, aprons, gates, bounds, pads, buildings, roads, talls } = gather(tiles, frame);
  const uv = (p) => tileXY(...frame.from(p[0], p[1]), Z);
  const height = (p) => {
    const [x, y] = uv(p),
      t = byKey.get(Math.floor(x) + '/' + Math.floor(y));
    return t ? sampleSurface(t.heights, t.size, x - t.x, y - t.y) : 0;
  };
  // The earth curves away from the flat frame.
  const drop = (p) => (p[0] * p[0] + p[1] * p[1]) / (2 * RADIUS),
    level = (p) => height(p) - drop(p);
  const strips = runways.map((r) => {
    const a = frame.to(r.lat, r.lon),
      b = frame.to(r.la, r.lo),
      l = hypot(a, b);
    return { ...r, a, b, l, d: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] };
  });
  // Distance outside the nearest runway's edge. Negative on the runway.
  const offRunway = (p) => {
    let best = Infinity;
    for (const r of strips) {
      const x = p[0] - r.a[0],
        y = p[1] - r.a[1],
        s = x * r.d[0] + y * r.d[1],
        t = Math.abs(x * r.d[1] - y * r.d[0]) - r.width / 2,
        o = Math.max(-s, s - r.l);
      best = Math.min(best, t > 0 && o > 0 ? Math.hypot(t, o) : Math.max(t, o));
    }
    return best;
  };
  const widest = Math.max(0, ...runways.map((r) => (r.paved ? r.width : 0))),
    paved = widest > 0,
    WIDTH = size === 2 ? (widest >= 55 ? 25 : 23) : size === 1 ? clamp(widest * 0.5, 12, 18) : clamp(widest * 0.45, 7, 11);
  const within = (list, p) =>
    list.find((o) => p[0] >= o.box[0] && p[0] <= o.box[2] && p[1] >= o.box[1] && p[1] <= o.box[3] && inRing(p[0], p[1], o.ring) && !o.holes?.some((h) => inRing(p[0], p[1], h)));
  const inApron = (p) => within(aprons, p),
    inBuilding = (p) => within(buildings, p);
  const nearBuilding = (p, d) => {
    if (inBuilding(p)) return true;
    for (let k = 0; k < 8; k++) if (inBuilding([p[0] + d * Math.cos(k * 0.785), p[1] + d * Math.sin(k * 0.785)])) return true;
    return false;
  };
  const taxi = new Segments();
  for (const path of paths) for (let i = 1; i < path.p.length; i++) taxi.add({ a: path.p[i - 1], b: path.p[i], path });

  // --- Stands ---
  const stands = [];
  const footprint = (c, d, k) => {
    const n = [d[1], -d[0]],
      at = (f, r) => [c[0] + d[0] * f + n[0] * r, c[1] + d[1] * f + n[1] * r];
    return [c, at(k.length / 2, 0), at(-k.length / 2, 0), at(0, k.span / 2), at(0, -k.span / 2)];
  };
  const fits = (c, d, k) =>
    !footprint(c, d, k).some((p) => inBuilding(p) || offRunway(p) < 30) && !stands.some((s) => hypot(s.p, c) < (PARKED[s.type].span + k.span) / 2 + 3);
  for (const g of size && paved ? gates : []) {
    const end = taxi.nearest(g.p, 260);
    if (!end) continue;
    const spacing = Math.min(...gates.map((o) => (o === g ? Infinity : hypot(o.p, g.p)))),
      lead = end.d < 32; // a lead-in line is mapped up to the gate
    let d, nose;
    if (lead) {
      const k = (hypot(end.s.a, g.p) > hypot(end.s.b, g.p) ? 1 : -1) / end.s.l;
      d = [end.s.dx * k, end.s.dy * k];
      nose = end.p;
    } else {
      d = [(g.p[0] - end.p[0]) / end.d, (g.p[1] - end.p[1]) / end.d];
      nose = g.p;
    }
    const order = spacing > 84 && size === 2 ? ['jumbo', 'wide', 'narrow', 'regional'] : spacing > 58 && size === 2 ? ['wide', 'narrow', 'regional'] : spacing > 30 ? ['narrow', 'regional'] : ['regional', 'narrow'];
    for (const type of order) {
      const k = PARKED[type],
        back = k.gap + k.length / 2,
        c = [nose[0] - d[0] * back, nose[1] - d[1] * back];
      // Gates are mapped before some aprons are: never park on the grass.
      if ((!lead && end.d < k.length * 0.9 + k.gap) || (aprons.length && !inApron(c)) || !fits(c, d, k)) continue;
      stands.push({ type, p: c, d, ref: g.ref, gate: nearBuilding(g.p, 12) ? g.p : null, used: random() < 0.76 });
      break;
    }
  }
  // Aprons without gates: freighters at large airports, light aircraft elsewhere.
  const placed = { light: 0, narrow: 0, jumbo: 0 };
  const fill = (apron, type, chance, cap) => {
    const k = PARKED[type],
      small = type === 'light',
      dx = k.span + (small ? 4 : 10),
      dy = k.length + (small ? 7 : 34);
    for (let y = apron.box[1] + dy / 2; y < apron.box[3]; y += dy)
      for (let x = apron.box[0] + dx / 2; x < apron.box[2]; x += dx) {
        if (placed[type] >= cap) return;
        const c = [x, y],
          d = [0, random() < 0.5 ? 1 : -1];
        if (random() > chance) continue;
        if (!footprint(c, d, { length: k.length * 1.15, span: k.span * 1.1 }).every((p) => within([apron], p))) continue;
        if (taxi.nearest(c, WIDTH / 2 + (small ? 7 : k.length / 2 + 6)) || !fits(c, d, k)) continue;
        stands.push({ type, p: c, d, ref: '', gate: null, used: random() < 0.8 });
        placed[type]++;
      }
  };
  for (const a of [...aprons].sort((p, q) => q.area - p.area)) {
    if (a.taxi || !paved) continue;
    const served = gates.some(({ p }) => p[0] > a.box[0] - 60 && p[0] < a.box[2] + 60 && p[1] > a.box[1] - 60 && p[1] < a.box[3] + 60);
    if (size === 2 && a.area > 16000) {
      if (!served) {
        if (a.area > 60000) fill(a, 'jumbo', 0.35, 4);
        fill(a, 'narrow', 0.3, 16);
      }
    } else if (!served || size < 2) fill(a, 'light', size === 2 ? 0.3 : 0.4, 36);
  }
  // A field without an apron: a few aircraft beside the runway, near the buildings.
  if (!stands.length && size < 2) {
    const r = strips.reduce((p, q) => (q.l > p.l ? q : p)),
      n = [r.d[1], -r.d[0]];
    search: for (const reach of [1, 1.8, 2.6])
      for (let s = r.l * 0.12; s < r.l * 0.9; s += 60)
        for (const side of [-1, 1]) {
          const out = side * (r.width / 2 + 32 * reach),
            at = (i) => [r.a[0] + r.d[0] * (s + i * 15) + n[0] * out, r.a[1] + r.d[1] * (s + i * 15) + n[1] * out],
            d = [-n[0] * side, -n[1] * side];
          if (!nearBuilding(at(1), 38)) continue;
          for (let i = 0; i < 5; i++) {
            const c = at(i);
            if (nearBuilding(c, 8) || roads.nearest(c, 9) || offRunway(c) < 20 || !fits(c, d, { length: 1, span: 1 })) continue;
            stands.push({ type: 'light', p: c, d, ref: '', gate: null, used: stands.length > 0 });
          }
          if (stands.length) break search;
        }
  }

  // --- Draped surfaces ---
  const masts = [];
  for (const s of stands) {
    if (s.type === 'light' || masts.length > 46) continue;
    const k = PARKED[s.type],
      f = k.length / 2 + 3,
      r = k.span / 2 + 3,
      p = [s.p[0] + s.d[0] * f + s.d[1] * r, s.p[1] + s.d[1] * f - s.d[0] * r];
    if (!inBuilding(p) && offRunway(p) > 90 && !masts.some((m) => hypot(m, p) < 55)) masts.push(p);
  }
  const shine = (p) => {
    let sum = 0;
    for (const m of masts) {
      const d = (p[0] - m[0]) ** 2 + (p[1] - m[1]) ** 2;
      if (d < 22500) sum += 1 / (1 + d / 900);
    }
    return Math.min(1.4, sum);
  };
  const pavement = new Surface(),
    paint = new Surface();
  // Cut a convex polygon along the triangles of the terrain mesh, so it lies flat on them.
  const drape = (out, t, poly, kind, lift) => {
    const n = t.size - 1,
      range = (list, k) => [clamp(Math.floor(Math.min(...list.map((p) => p[k]))), 0, n - 1), clamp(Math.floor(Math.max(...list.map((p) => p[k]))), 0, n - 1)];
    poly = poly.map(([u, v]) => [u * n, v * n]);
    const [v0, v1] = range(poly, 1);
    for (let j = v0; j <= v1; j++) {
      const row = clip(clip(poly, (p) => p[1] - j), (p) => j + 1 - p[1]);
      if (row.length < 3) continue;
      const [u0, u1] = range(row, 0);
      for (let i = u0; i <= u1; i++) {
        const cell = clip(clip(row, (p) => p[0] - i), (p) => i + 1 - p[0]);
        if (cell.length < 3) continue;
        for (const sign of [1, -1]) {
          const half = clip(cell, (p) => sign * (i + j + 1 - p[0] - p[1]));
          if (half.length < 3) continue;
          const v = half.map(([a, b]) => {
            const p = frame.to(tileLat(t.y + b / n, t.z), tileLon(t.x + a / n, t.z));
            return [p[0], sampleSurface(t.heights, t.size, a / n, b / n) - drop(p) + lift, -p[1], out === pavement ? shine(p) : 0];
          });
          for (let k = 2; k < v.length; k++) {
            const [a, b, c] = [v[0], v[k - 1], v[k]],
              up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
            if (Math.abs(up) < 1e-5) continue;
            for (const q of up > 0 ? [a, b, c] : [a, c, b]) {
              out.p.push(q[0], q[1], q[2]);
              out.kind.push(kind);
              out.glow.push(q[3]);
            }
          }
        }
      }
    }
  };
  const lay = (out, poly, kind, lift) => {
    const g = poly.map(uv),
      span = (k) => [Math.floor(Math.min(...g.map((p) => p[k]))), Math.floor(Math.max(...g.map((p) => p[k])))],
      [x0, x1] = span(0),
      [y0, y1] = span(1);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const t = byKey.get(x + '/' + y);
        if (t) drape(out, t, g.map((p) => [p[0] - x, p[1] - y]), kind, lift);
      }
  };
  const stroke = (out, a, b, w, kind, lift) => {
    const l = hypot(a, b);
    if (l < 0.02) return;
    const x = ((b[1] - a[1]) / l) * (w / 2),
      y = ((a[0] - b[0]) / l) * (w / 2);
    lay(out, [[a[0] + x, a[1] + y], [b[0] + x, b[1] + y], [b[0] - x, b[1] - y], [a[0] - x, a[1] - y]], kind, lift);
  };
  const lights = []; // x, y, z, kind: 0 blue edge, 1 green centre, 2 floodlight
  const lamp = (p, up, kind) => lights.push(p[0], level(p) + up, -p[1], kind);

  if (paved) {
    for (const a of [...aprons, ...pads]) {
      const flat = a.rings.flat(),
        holes = [];
      let n = 0;
      for (const r of a.rings) {
        if (n) holes.push(n);
        n += r.length;
      }
      const index = earcut(flat.flat(), holes),
        kind = a.taxi || (size === 0 && !pads.includes(a)) ? KIND.asphalt : KIND.concrete;
      for (let i = 0; i < index.length; i += 3) {
        // Tiles overlap slightly at their edges.
        let tri = [flat[index[i]], flat[index[i + 1]], flat[index[i + 2]]];
        for (const k of [0, 1]) tri = clip(clip(tri, (p) => p[k]), (p) => 1 - p[k]);
        if (tri.length > 2) drape(pavement, a.tile, tri, kind, 0.04);
      }
    }
    for (const { box } of pads) {
      const c = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2],
        s = Math.min(box[2] - box[0], box[3] - box[1]) * 0.16;
      if (s < 1 || s > 8) continue;
      for (const k of [-0.6, 0.6]) stroke(paint, [c[0] + k * s, c[1] - s], [c[0] + k * s, c[1] + s], s * 0.28, KIND.white, 0.09);
      stroke(paint, [c[0] - s * 0.6, c[1]], [c[0] + s * 0.6, c[1]], s * 0.28, KIND.white, 0.09);
    }
    for (const s of taxi.list) {
      stroke(pavement, s.a, s.b, WIDTH, KIND.asphalt, 0.05);
      for (const end of [s.a, s.b]) {
        const disc = [];
        for (let k = 0; k < 10; k++) disc.push([end[0] + Math.cos(k * 0.6283) * WIDTH * 0.5, end[1] + Math.sin(k * 0.6283) * WIDTH * 0.5]);
        lay(pavement, disc, KIND.asphalt, 0.05);
      }
    }
    // Centrelines, then edge lines and lights wherever the edge is a real one.
    const lit = size > 0 || runways.some((r) => r.lit),
      edge = (p, reach) => !taxi.nearest(p, reach) && !inApron(p) && offRunway(p) > 3;
    let since = 0,
      green = 0;
    for (const s of taxi.list) {
      const n = Math.max(1, Math.ceil(s.l / 12)),
        at = (t, o = 0) => [s.a[0] + s.dx * t + (s.dy / s.l) * o, s.a[1] + s.dy * t - (s.dx / s.l) * o];
      for (let i = 0; i < n; i++) {
        if (offRunway(at((i + 0.5) / n)) < 1) continue;
        stroke(paint, at(i / n), at((i + 1) / n), size ? 0.3 : 0.2, KIND.yellow, 0.08);
        if (size)
          for (const side of [-1, 1]) {
            const o = side * (WIDTH / 2 - 0.5);
            if (!edge(at((i + 0.5) / n, o), WIDTH / 2 - 0.9)) continue;
            for (const inset of [0, 0.3]) stroke(paint, at(i / n, o - side * inset), at((i + 1) / n, o - side * inset), 0.15, KIND.yellow, 0.08);
          }
      }
      if (lit)
        for (since += s.l; since > 36; since -= 36)
          for (const side of [-1, 1]) {
            const p = at(clamp(1 - (since - 36) / s.l, 0, 1), side * (WIDTH / 2 + 1.2));
            if (edge(p, WIDTH / 2 + 0.8)) lamp(p, 0.35, 0);
          }
      if (size === 2)
        for (green += s.l; green > 24; green -= 24) {
          const p = at(clamp(1 - (green - 24) / s.l, 0, 1));
          if (offRunway(p) > 1) lamp(p, 0.1, 1);
        }
    }
  }
  for (const m of masts) lamp(m, 18, 2);

  // --- Taxi network ---
  const nodes = [],
    edges = [],
    grid = new Map();
  const node = (p) => {
    const ix = Math.floor(p[0] / 4),
      iy = Math.floor(p[1] / 4);
    for (let i = ix - 1; i <= ix + 1; i++)
      for (let j = iy - 1; j <= iy + 1; j++) for (const k of grid.get(i + ',' + j) || []) if (hypot(nodes[k], p) < 1.6) return k;
    const key = ix + ',' + iy;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(nodes.length);
    nodes.push([p[0], p[1]]);
    return nodes.length - 1;
  };
  const splits = new Map();
  const split = (s, p) => {
    if (!splits.has(s)) splits.set(s, []);
    splits.get(s).push(((p[0] - s.a[0]) * s.dx + (p[1] - s.a[1]) * s.dy) / (s.l * s.l));
    return p;
  };
  const cross = (s, o) => {
    const det = s.dx * o.dy - s.dy * o.dx;
    if (Math.abs(det) < 1e-6 * s.l * o.l) return;
    const ex = o.a[0] - s.a[0],
      ey = o.a[1] - s.a[1],
      t = (ex * o.dy - ey * o.dx) / det,
      u = (ex * s.dy - ey * s.dx) / det;
    if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return;
    const p = [s.a[0] + s.dx * t, s.a[1] + s.dy * t];
    split(s, p);
    split(o, p);
  };
  const links = [],
    centres = new Segments();
  for (const r of strips) {
    r.seg = { a: r.a, b: r.b, runway: true };
    centres.add(r.seg);
    r.entry = [30, r.l - 30].map((s) => split(r.seg, [r.a[0] + r.d[0] * s, r.a[1] + r.d[1] * s]));
  }
  strips.forEach((r, i) => strips.slice(i + 1).forEach((o) => cross(r.seg, o.seg)));
  for (const path of paths)
    for (const end of [path.p[0], path.p.at(-1)]) {
      const hit = taxi.nearest(end, 4.5, (s) => s.a === end || s.b === end);
      if (hit) links.push([end, split(hit.s, hit.p)]);
      const onto = centres.nearest(end, Math.max(30, widest * 0.7));
      if (onto) links.push([end, split(onto.s, onto.p)]);
    }
  for (const s of taxi.list) {
    const seen = new Set([s]);
    for (const k of taxi.cells(s))
      for (const o of taxi.bins.get(k) || []) {
        if (seen.has(o)) continue;
        seen.add(o);
        if (o.path !== s.path) cross(s, o);
      }
    for (const r of strips) cross(s, r.seg);
  }
  // Stands join the network along their lead-in line.
  const leads = stands.map((s) => {
    const tail = PARKED[s.type].length * 0.5,
      from = s.type === 'light' ? s.p : [s.p[0] - s.d[0] * tail, s.p[1] - s.d[1] * tail];
    const hit = taxi.nearest(from, 160) || (s.type === 'light' && centres.nearest(s.p, 400));
    return hit ? split(hit.s, hit.p) : null;
  });
  for (const s of [...taxi.list, ...strips.map((r) => r.seg)]) {
    const cuts = [0, ...(splits.get(s) || []).map((t) => clamp(t, 0, 1)), 1].sort((a, b) => a - b);
    let last = node(s.a);
    for (const t of cuts) {
      const k = node([s.a[0] + s.dx * t, s.a[1] + s.dy * t]);
      if (k !== last) edges.push([last, k, s.runway ? 1 : 0]);
      last = k;
    }
  }
  // Widen the inside of each junction.
  if (paved) {
    const around = nodes.map(() => new Set());
    for (const [a, b, runway] of edges)
      if (!runway) {
        around[a].add(b);
        around[b].add(a);
      }
    around.forEach((set, k) => {
      if (set.size < 2) return;
      const arms = [...set].map((j) => ({ l: hypot(nodes[j], nodes[k]), h: Math.atan2(nodes[j][0] - nodes[k][0], nodes[j][1] - nodes[k][1]) })).sort((a, b) => a.h - b.h);
      arms.forEach((m, i) => {
        const n = arms[(i + 1) % arms.length],
          turn = (n.h - m.h + 2 * Math.PI) % (2 * Math.PI);
        if (turn < 0.5 || turn > 2.6 || Math.min(m.l, n.l) < 6) return;
        const inner = WIDTH / 2 / Math.tan(turn / 2),
          reach = inner + WIDTH * 0.55,
          at = (h, s, side) => [nodes[k][0] + Math.sin(h) * s + Math.cos(h) * side, nodes[k][1] + Math.cos(h) * s - Math.sin(h) * side];
        const corner = at(m.h, inner, WIDTH / 2),
          a = at(m.h, reach, WIDTH / 2),
          b = at(n.h, reach, -WIDTH / 2);
        let last = a;
        for (let j = 1; j <= 4; j++) {
          const t = j / 4,
            q = [0, 1].map((c) => (1 - t) ** 2 * a[c] + 2 * t * (1 - t) * corner[c] + t * t * b[c]);
          lay(pavement, [corner, last, q], KIND.asphalt, 0.05);
          last = q;
        }
      });
    });
  }
  for (const [a, b] of links) {
    const i = node(a),
      j = node(b);
    if (i !== j) edges.push([i, j, 0]);
  }
  stands.forEach((s, i) => {
    const p = leads[i];
    if (!p) return;
    s.node = node(p);
    if (!paved || s.type === 'light') return;
    const k = PARKED[s.type],
      at = (f, r) => [s.p[0] + s.d[0] * f + s.d[1] * r, s.p[1] + s.d[1] * f - s.d[0] * r],
      nose = k.length * 0.36,
      back = at(-k.length * 0.5, 0);
    stroke(paint, back, at(nose, 0), 0.2, KIND.yellow, 0.085);
    if (hypot(p, back) < 120) stroke(paint, p, back, 0.2, KIND.yellow, 0.085);
    stroke(paint, at(nose, -1.5), at(nose, 1.5), 0.25, KIND.yellow, 0.085);
  });

  // --- Runway holding positions ---
  const holds = [],
    HOLD = [38, 60, 90][size];
  const holdOn = (p, r, ref) => {
    const off = (q) => Math.abs((q[0] - r.a[0]) * r.d[1] - (q[1] - r.a[1]) * r.d[0]),
      run = (q) => (q[0] - r.a[0]) * r.d[0] + (q[1] - r.a[1]) * r.d[1];
    // Walk outwards from where the path meets the runway.
    if (off(p[0]) > r.width / 2 + 12 || run(p[0]) < -20 || run(p[0]) > r.l + 20) return;
    for (let i = 1; i < p.length; i++) {
      const a = off(p[i - 1]),
        b = off(p[i]);
      if (b < a - 1) return;
      const want = b >= HOLD ? HOLD : i === p.length - 1 && b > r.width / 2 + WIDTH * 0.5 + 14 ? b - WIDTH * 0.5 - 4 : 0;
      if (!want || want < a) continue;
      const t = (want - a) / Math.max(0.01, b - a),
        c = [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t],
        l = hypot(p[i], p[i - 1]),
        d = [(p[i - 1][0] - p[i][0]) / l, (p[i - 1][1] - p[i][1]) / l]; // towards the runway
      if (Math.abs(d[0] * r.d[1] - d[1] * r.d[0]) < 0.3 || holds.some((h) => hypot(h.p, c) < WIDTH)) return;
      const w = WIDTH / 2 - 0.6,
        at = (f, s) => [c[0] + d[0] * f + d[1] * s, c[1] + d[1] * f - d[0] * s];
      // Two solid lines on the holding side, two dashed towards the runway.
      for (const f of [0, 0.6]) stroke(paint, at(f, -w), at(f, w), 0.3, KIND.yellow, 0.09);
      for (const f of [1.2, 1.8]) for (let x = -w; x < w; x += 1.8) stroke(paint, at(f, x), at(f, Math.min(w, x + 0.9)), 0.3, KIND.yellow, 0.09);
      const post = (s) => {
        const q = at(0, s);
        return [q[0], level(q), -q[1]];
      };
      // The threshold on the pilot's left is named first.
      const right = d[1] * r.d[0] - d[0] * r.d[1] > 0;
      holds.push({
        p: c, d, ref: ref.length < 5 ? ref : '',
        left: post(-WIDTH / 2 - 7),
        right: post(WIDTH / 2 + 7),
        runway: r.name && r.other ? (right ? r.name + '-' + r.other : r.other + '-' + r.name) : '',
      });
      return;
    }
  };
  if (paved) for (const path of paths) for (const p of [path.p, [...path.p].reverse()]) for (const r of strips) holdOn(p, r, path.ref);

  // --- Tower ---
  let tower = null;
  const sum = aprons.reduce((m, a) => [m[0] + ((a.box[0] + a.box[2]) / 2) * a.area, m[1] + ((a.box[1] + a.box[3]) / 2) * a.area, m[2] + a.area], [0, 0, 0]);
  if (size && paved && sum[2]) {
    const c = [sum[0] / sum[2], sum[1] / sum[2]],
      owned = (p) => !bounds.length || bounds.some((b) => inRing(p[0], p[1], b.ring)),
      mapped = talls.filter((t) => bounds.length && owned(t.p) && offRunway(t.p) > 90);
    if (mapped.length) {
      const t = mapped.reduce((a, b) => (b.h > a.h ? b : a));
      tower = { p: t.p, h: t.h, mapped: true };
    } else
      search: for (let d = 50; d < 1100; d += 45)
        for (let k = 0; k < 16; k++) {
          const p = [c[0] + d * Math.cos(k * 0.3927), c[1] + d * Math.sin(k * 0.3927)];
          if (inApron(p) || offRunway(p) < 130 || nearBuilding(p, 13) || roads.nearest(p, 13) || taxi.nearest(p, WIDTH / 2 + 30)) continue;
          if (!owned(p) || height(p) < 1 || stands.some((s) => hypot(s.p, p) < 55)) continue;
          tower = { p, h: size === 2 ? 48 + random() * 18 : 21 + random() * 8, mapped: false };
          break search;
        }
    if (tower) tower.y = level(tower.p);
  }

  // --- Fence ---
  const fence = { p: [], uv: [] };
  if (size)
    for (const b of bounds)
      for (const line of b.lines)
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1],
            c = line[i],
            l = hypot(a, c),
            n = Math.ceil(l / 15);
          for (let k = 0; k < n; k++) {
            const q = [k, k + 1].map((t) => [a[0] + ((c[0] - a[0]) * t) / n, a[1] + ((c[1] - a[1]) * t) / n]),
              mid = [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2];
            if (offRunway(mid) < 25 || roads.nearest(mid, 9) || taxi.nearest(mid, WIDTH) || inApron(mid) || inBuilding(mid)) continue;
            if (height(q[0]) < 0.6 || height(q[1]) < 0.6) continue;
            const v = q.flatMap((p, j) => [0, 2.6].map((up) => [p[0], level(p) - 0.2 + up, -p[1], (j * l) / n, up]));
            for (const j of [0, 2, 1, 1, 2, 3]) {
              fence.p.push(v[j][0], v[j][1], v[j][2]);
              fence.uv.push(v[j][3], v[j][4]);
            }
          }
        }

  // --- Stand equipment ---
  const vehicles = [];
  for (const s of stands) {
    s.y = level(s.p) + (paved ? 0.04 : 0);
    if (s.gate) s.gateY = level(s.gate);
    if (!s.used || s.type === 'light') continue;
    const k = PARKED[s.type];
    const put = (type, f, r, turn) => {
      const p = [s.p[0] + s.d[0] * f + s.d[1] * r, s.p[1] + s.d[1] * f - s.d[0] * r];
      if (!inBuilding(p) && offRunway(p) > 40) vehicles.push({ type, p: [p[0], level(p) + 0.04, -p[1]], turn: Math.atan2(s.d[0], s.d[1]) + turn });
    };
    put('tug', k.length / 2 + 4, 0, Math.PI);
    if (random() < 0.8) put('loader', k.length * 0.2, k.span * 0.12 + 3, -Math.PI / 2);
    if (random() < 0.7) put('bags', -k.length * 0.2, k.span * 0.14 + 4, 0.2);
    if (random() < 0.45) put('fuel', -k.length * 0.06, k.span * 0.36, Math.PI / 2);
    if (random() < 0.4) put('truck', k.length * 0.28, -k.span * 0.2, Math.PI / 2);
  }
  return {
    pavement: pavement.arrays(),
    paint: paint.arrays(),
    lights: new Float32Array(lights),
    fence: { position: new Float32Array(fence.p), uv: new Float32Array(fence.uv) },
    masts: masts.map((p) => [p[0], level(p), -p[1]]),
    stands,
    holds,
    tower,
    vehicles,
    nodes,
    edges,
    nodeHeights: nodes.map(height),
    runways: strips.map((r) => ({ name: r.name, other: r.other, entry: r.entry.map(node) })),
    width: WIDTH,
    counts: { taxiways: paths.length, aprons: aprons.length, gates: gates.length, stands: stands.length },
  };
}
