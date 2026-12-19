// Roads in three dimensions: bridge decks, street lamps and the routes that
// traffic follows. Runs in the tile worker. Positions are in tile units
// (column + u, row + v) until they reach the tile's own space.
import { STYLE } from './buildings.js';
import { CIRCUMFERENCE, RAD, clamp, tileLat, tileLon } from './geodesy.js';

// Deck width in metres: [one-way carriageway, both directions].
const DECK = {
  motorway: [14, 24], trunk: [11, 16], primary: [10, 14], secondary: [9, 12], tertiary: [8, 10],
  minor: [7, 8], residential: [7, 8], service: [5, 5], rail: [5, 5], transit: [5, 5], path: [3.6, 3.6],
};
// Lamp spacing, setback from the centre line, and whether the road is lit out of town.
const LAMP = {
  motorway: [46, 11, true], trunk: [42, 8, true], primary: [38, 6.5], secondary: [38, 5.6],
  tertiary: [40, 4.8], minor: [44, 4], residential: [44, 4],
};
// Traffic: lanes each way, metres between cars in a lane, speed in m/s.
const TRAFFIC = {
  motorway: [3, 115, 29], trunk: [2, 105, 21], primary: [1, 90, 13], secondary: [1, 120, 13],
  tertiary: [1, 190, 11], minor: [1, 420, 8.5], residential: [1, 420, 8.5],
};
const RAIL = new Set(['rail', 'transit']);
const STEP = 8; // metres between points of a traffic route

export const bridged = (f) => f.type === 2 && f.properties.brunnel === 'bridge' && f.properties.class in DECK;

// Countries that drive on the left, as rough [south, north, west, east] boxes.
const LEFT = [
  [49.8, 61, -11, 1.85], [24, 46, 129.3, 146], [30, 46, 136, 146], [5, 35.5, 68, 89], [20, 27, 88, 92.6],
  [-48, -9, 112, 180], [-11, 6, 95, 141], [1, 20.4, 97.4, 105.7], [22.1, 22.6, 113.8, 114.5],
  [-35, -8, 11.7, 41], [-12, 5, 29, 42], [34.5, 35.7, 32.2, 34.6], [35.7, 36.1, 14.1, 14.6], [17.6, 18.6, -78.5, -76],
];
export const drivesLeft = (lat, lon) => LEFT.some(([s, n, w, e]) => lat > s && lat < n && lon > w && lon < e);

const metresPerUnit = (z, y) => (CIRCUMFERENCE * Math.cos(tileLat(y, z) * RAD)) / 2 ** z;
const hash = (a, b) => {
  const s = Math.sin(Math.round(a * 4096) * 12.9898 + Math.round(b * 4096) * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

// Lines of a tile cut at its own edge: neighbouring tiles overlap slightly, and
// a clean cut lets the pieces of one road meet end to end.
function pieces(features, tx, ty, accept) {
  const out = [];
  for (const f of features || []) {
    if (f.type !== 2 || !accept(f)) continue;
    const back = Number(f.properties.oneway) === -1;
    const common = { cls: f.properties.class, oneway: Number(f.properties.oneway) !== 0 && f.properties.oneway !== undefined && f.properties.oneway !== false, deck: f.properties.brunnel === 'bridge' };
    for (const line of f.paths) {
      const src = back ? [...line].reverse() : line;
      let run = null;
      for (let i = 1; i < src.length; i++) {
        const a = src[i - 1],
          b = src[i],
          d = [b[0] - a[0], b[1] - a[1]];
        let t0 = 0,
          t1 = 1;
        for (const k of [0, 1]) {
          if (Math.abs(d[k]) < 1e-12) {
            if (a[k] < 0 || a[k] > 1) t0 = 2;
            continue;
          }
          const p = -a[k] / d[k],
            q = (1 - a[k]) / d[k];
          t0 = Math.max(t0, Math.min(p, q));
          t1 = Math.min(t1, Math.max(p, q));
        }
        if (t0 >= t1) {
          run = null;
          continue;
        }
        const at = (t) => [tx + a[0] + d[0] * t, ty + a[1] + d[1] * t];
        if (!run || t0 > 0) out.push((run = { ...common, pts: [at(t0)] }));
        run.pts.push(at(t1));
        if (t1 < 1) run = null;
      }
    }
  }
  return out.filter((p) => p.pts.length > 1);
}

// Joins pieces end to end, taking the straightest continuation at each node.
function stitch(list, unit, directed) {
  const ends = [],
    cells = new Map(),
    size = 2.4 / unit;
  list.forEach((p, i) => {
    for (const tail of [0, 1]) {
      const a = p.pts.at(tail ? -1 : 0),
        b = p.pts.at(tail ? -2 : 1),
        l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      const e = { i, tail, x: a[0], y: a[1], dx: (a[0] - b[0]) / l, dy: (a[1] - b[1]) / l, mate: null };
      ends.push(e);
      const key = Math.round(e.x / size) + ',' + Math.round(e.y / size);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(e);
    }
  });
  const pairs = [];
  for (const e of ends) {
    const cx = Math.round(e.x / size),
      cy = Math.round(e.y / size);
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++)
        for (const o of cells.get(cx + i + ',' + (cy + j)) || []) {
          if (o.i <= e.i || Math.hypot(o.x - e.x, o.y - e.y) > size) continue;
          const a = list[e.i],
            b = list[o.i];
          if (RAIL.has(a.cls) !== RAIL.has(b.cls) || (a.cls === 'path') !== (b.cls === 'path')) continue;
          if (directed && (a.oneway !== b.oneway || (a.oneway && e.tail === o.tail))) continue;
          const straight = -(e.dx * o.dx + e.dy * o.dy);
          if (straight > 0.72) pairs.push([straight - (a.cls === b.cls ? 0 : 0.25) - (a.oneway === b.oneway ? 0 : 0.1), e, o]);
        }
  }
  pairs.sort((a, b) => b[0] - a[0]);
  for (const [, a, b] of pairs)
    if (!a.mate && !b.mate) {
      a.mate = b;
      b.mate = a;
    }
  const used = new Set(),
    out = [];
  const other = (e) => ends[e.i * 2 + (e.tail ? 0 : 1)];
  for (let i = 0; i < list.length; i++) {
    if (used.has(i)) continue;
    // Walk back to one end, then collect forwards.
    let e = ends[i * 2];
    for (let guard = 0; e.mate && guard < 4000; guard++) {
      e = other(e.mate);
      if (e.i === i) break;
    }
    const pts = [],
      flags = [],
      classes = [];
    let reversed = false;
    for (let guard = 0; guard < 4000 && !used.has(e.i); guard++) {
      used.add(e.i);
      const p = list[e.i],
        run = e.tail ? [...p.pts].reverse() : p.pts;
      if (!pts.length) reversed = Boolean(e.tail);
      for (let k = pts.length ? 1 : 0; k < run.length; k++) {
        pts.push(run[k]);
        flags.push(p.deck);
      }
      classes.push(p);
      const far = other(e);
      if (!far.mate) break;
      e = far.mate;
    }
    const rank = Object.keys(DECK);
    const main = classes.reduce((a, b) => (rank.indexOf(b.cls) < rank.indexOf(a.cls) ? b : a));
    // Keep a one-way road pointing the way its traffic runs.
    if (directed && main.oneway && reversed) {
      pts.reverse();
      flags.push(flags.shift()); // each flag belongs to the piece before its point
      flags.reverse();
    }
    out.push({ cls: main.cls, oneway: classes.every((c) => c.oneway), pts, flags });
  }
  return out;
}

// Evenly spaced points along a line. flags[k] is for the piece from k - 1 to k.
function resample(pts, unit, step, flags) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) * unit);
  const length = cum.at(-1),
    n = Math.max(1, Math.round(length / step)),
    out = [];
  let k = 1;
  for (let i = 0; i <= n; i++) {
    const s = (length * i) / n;
    while (k < pts.length - 1 && cum[k] < s) k++;
    const t = clamp((s - cum[k - 1]) / Math.max(1e-9, cum[k] - cum[k - 1]), 0, 1);
    out.push({ s, x: pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, y: pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t, deck: flags ? flags[k] : true });
  }
  return { pts: out, length, step: length / n };
}

const insideRings = (u, v, paths) => {
  let inside = false;
  for (const ring of paths)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i],
        b = ring[j];
      if (a[1] > v !== b[1] > v && u < ((b[0] - a[0]) * (v - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
  return inside;
};

// Heights along a bridge: level with the ground at both ends, clear of the
// water or land in between. Every tile that a bridge crosses works from the
// whole bridge, so the parts meet exactly.
function profile(chain, unit, z, wet, ground, spans, known) {
  const flip = chain.pts[0][0] + chain.pts[0][1] * 1.7 > chain.pts.at(-1)[0] + chain.pts.at(-1)[1] * 1.7;
  if (flip) chain.pts.reverse();
  const seed = hash(...chain.pts[0]),
    rail = RAIL.has(chain.cls),
    foot = chain.cls === 'path';
  let { pts, length, step } = resample(chain.pts, unit, 12);
  let runStart = -1,
    last = -1,
    water = [0, 0];
  for (const p of pts) {
    p.g = ground(p.x, p.y);
    p.wet = wet(p.x, p.y);
    if (p.wet) {
      if (runStart < 0 || p.s - last > 45) runStart = p.s;
      last = p.s;
      if (last - runStart > water[1] - water[0]) water = [runStart, last];
    }
  }
  const wide = water[1] - water[0] + (water[1] ? step : 0),
    level = Math.min(...pts.map((p) => p.g));
  // The bank: a little past the end, where the road is back on firm ground.
  const bank = (a, b) => {
    const joined = known(a.x, a.y, rail);
    if (joined !== null) return joined;
    const l = Math.hypot(a.x - b.x, a.y - b.y) || 1,
      k = 14 / unit / l;
    return Math.max(a.g, ground(a.x + (a.x - b.x) * k, a.y + (a.y - b.y) * k)) + 0.25;
  };
  const h0 = bank(pts[0], pts[1]),
    h1 = bank(pts.at(-1), pts.at(-2));
  let clear;
  if (wide > 300) clear = wide > 7000 ? 9 : Math.min(foot ? 9 : 45, 7 + 0.02 * (wide - 300));
  else if (wide > 25) clear = (foot ? 3 : 4) + 0.012 * wide;
  else clear = 0;
  let rise = clear ? Math.max(Math.min(1.4, 0.2 + length * 0.01), level + clear - Math.min(h0, h1)) : Math.min(6.5, 0.7 + length * 0.02);
  const ramp = Math.min(length / 2, Math.max(length * 0.22, rise / 0.045));
  rise = Math.min(rise, (length / 2) * 0.09);
  // Landmark bridges bring their own deck: meet it.
  const knots = [[0, h0]];
  for (const p of pts) {
    p.span = null;
    for (const q of spans) {
      const h = q.deck(p.x, p.y);
      if (h !== null) {
        p.span = q;
        knots.push([p.s, h]);
        break;
      }
    }
  }
  knots.push([length, h1]);
  const pinned = knots.length > 2;
  let k = 1;
  for (const p of pts) {
    while (k < knots.length - 1 && knots[k][0] < p.s) k++;
    const [a, b] = [knots[k - 1], knots[k]],
      t = clamp((p.s - a[0]) / Math.max(1e-6, b[0] - a[0]), 0, 1);
    p.h = a[1] + (b[1] - a[1]) * t;
    if (!pinned) {
      const q = clamp(Math.min(p.s, length - p.s) / ramp, 0, 1);
      p.h += rise * (1 - (1 - q) ** 2);
    }
    if (!p.span && !p.wet) p.h = Math.max(p.h, p.g + 0.25);
  }
  for (let round = 0; round < 3; round++)
    for (let i = 1; i < pts.length - 1; i++) if (!pts[i].span) pts[i].h = Math.max(pts[i].h, (pts[i - 1].h + pts[i + 1].h) / 2 - 0.15);
  return { ...chain, pts, length, step, water, wide, level, seed, rail, foot, pinned, width: DECK[chain.cls][chain.oneway || rail ? 0 : 1] };
}

// tile(x, y): decoded layers of a neighbour or null; elevation(points): loads
// heights and returns ground(x, y); spans: landmark bridges with deck(x, y).
export async function planRoads({ z, x, y, space, layers, tile, elevation, height, land, spans, random }) {
  const unit = metresPerUnit(z, y + 0.5);
  const loaded = new Map([[x + '/' + y, layers]]);
  let pool = pieces(layers.transportation, x, y, bridged),
    chains = [];
  const mine = (p) => p[0] >= x - 1e-9 && p[0] <= x + 1 + 1e-9 && p[1] >= y - 1e-9 && p[1] <= y + 1 + 1e-9;
  for (let round = 0; pool.length && round < 5; round++) {
    chains = stitch(pool, unit).filter((c) => c.pts.some(mine));
    // Follow bridges that leave the tile into its neighbours.
    const need = new Set();
    for (const c of chains)
      for (const [a, b] of [[c.pts[0], c.pts[1]], [c.pts.at(-1), c.pts.at(-2)]]) {
        const tx = Math.floor(a[0] + Math.sign(a[0] - b[0]) * 1e-7),
          ty = Math.floor(a[1] + Math.sign(a[1] - b[1]) * 1e-7),
          key = tx + '/' + ty;
        if (!loaded.has(key) && Math.abs(tx - x) < 5 && Math.abs(ty - y) < 5) need.add(key);
      }
    if (!need.size || loaded.size > 12) break;
    await Promise.all([...need].map(async (key) => {
      const [tx, ty] = key.split('/').map(Number),
        found = await tile(tx, ty).catch(() => null);
      loaded.set(key, found || {});
    }));
    for (const key of need) {
      const [tx, ty] = key.split('/').map(Number);
      pool = pool.concat(pieces(loaded.get(key).transportation, tx, ty, bridged));
    }
  }
  const wet = (px, py) => {
    const found = loaded.get(Math.floor(px) + '/' + Math.floor(py));
    if (!found) return false;
    const u = px - Math.floor(px),
      v = py - Math.floor(py);
    return (found.water || []).some((f) => f.type === 3 && f.properties.brunnel !== 'bridge' && insideRings(u, v, f.paths));
  };
  const ground = await elevation(chains.flatMap((c) => c.pts));
  // Deck lookup for traffic and for slip roads that join a longer bridge.
  const cell = 36 / unit,
    decks = new Map();
  const deckAt = (px, py, rail = false, reach = 7) => {
    for (const q of rail ? [] : spans) {
      const h = q.deck(px, py);
      if (h !== null) return h;
    }
    let best = reach / unit,
      found = null;
    const cx = Math.floor(px / cell),
      cy = Math.floor(py / cell);
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++)
        for (const [a, b, r] of decks.get(cx + i + ',' + (cy + j)) || []) {
          if (r !== rail) continue;
          const dx = b.x - a.x,
            dy = b.y - a.y,
            t = clamp(((px - a.x) * dx + (py - a.y) * dy) / Math.max(1e-18, dx * dx + dy * dy), 0, 1),
            d = Math.hypot(a.x + dx * t - px, a.y + dy * t - py);
          if (d < best) [best, found] = [d, a.h + (b.h - a.h) * t];
        }
    return found;
  };
  const size = (c) => c.pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - c.pts[i - 1][0], p[1] - c.pts[i - 1][1]) : 0), 0);
  const bridges = [];
  for (const [, c] of chains.map((c) => [size(c), c]).filter(([l, c]) => l * unit > (c.cls === 'path' || c.cls === 'service' ? 25 : 6)).sort((a, b) => b[0] - a[0])) {
    const b = profile(c, unit, z, wet, ground, spans, (px, py, rail) => deckAt(px, py, rail, 5));
    bridges.push(b);
    for (let i = 1; i < b.pts.length; i++) {
      const p = b.pts[i - 1],
        q = b.pts[i],
        key = Math.floor((p.x + q.x) / 2 / cell) + ',' + Math.floor((p.y + q.y) / 2 / cell);
      if (!decks.has(key)) decks.set(key, []);
      decks.get(key).push([p, q, b.rail]);
    }
  }

  // Street lamps.
  const lamps = [],
    limit = z >= 14 ? 1500 : 2600;
  const lamp = (u, v, h, du, dv) => {
    if (u < 0 || v < 0 || u >= 1 || v >= 1 || lamps.length >= limit) return;
    lamps.push({ u, v, h, turn: Math.atan2(dv, du), road: [u + (du * 2.5) / unit, v + (dv * 2.5) / unit] });
  };
  for (const b of bridges) {
    const every = LAMP[b.cls]?.[0];
    if (!every || b.length < 60) continue;
    for (let i = 1, next = every / 2, side = 1; i < b.pts.length; i++) {
      const p = b.pts[i - 1],
        q = b.pts[i];
      while (next <= q.s) {
        const t = (next - p.s) / (q.s - p.s),
          l = Math.hypot(q.x - p.x, q.y - p.y) || 1,
          ox = (-(q.y - p.y) / l) * side,
          oy = ((q.x - p.x) / l) * side,
          w = (b.width / 2 - 0.3) / unit;
        if (!p.span) lamp(p.x + (q.x - p.x) * t + ox * w - x, p.y + (q.y - p.y) * t + oy * w - y, p.h + (q.h - p.h) * t, -ox, -oy);
        side = -side;
        next += every;
      }
    }
  }
  const order = Object.keys(LAMP);
  const lit = (layers.transportation || [])
    .filter((f) => f.type === 2 && f.properties.class in LAMP && !f.properties.brunnel)
    .sort((a, b) => order.indexOf(a.properties.class) - order.indexOf(b.properties.class));
  for (const f of lit) {
    const [every, back, always] = LAMP[f.properties.class];
    for (const line of f.paths) {
      let next = every * (0.2 + 0.6 * hash(...line[0])),
        run = 0,
        side = 1;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1],
          b = line[i],
          l = Math.hypot(b[0] - a[0], b[1] - a[1]),
          m = l * unit;
        if (m < 1e-3) continue;
        while (next <= run + m) {
          const t = (next - run) / m,
            ox = (-(b[1] - a[1]) / l) * side,
            oy = ((b[0] - a[0]) / l) * side;
          const u = a[0] + (b[0] - a[0]) * t + (ox * back) / unit,
            v = a[1] + (b[1] - a[1]) * t + (oy * back) / unit;
          if (u >= 0 && v >= 0 && u < 1 && v < 1 && (always || land.town(u, v)) && !land.built(u, v)) lamp(u, v, height(u, v), -ox, -oy);
          side = -side;
          next += every;
        }
        run += m;
      }
    }
  }

  // Traffic routes: every through road in the tile, joined and resampled.
  const left = drivesLeft(tileLat(y + 0.5, z), tileLon(x + 0.5, z)) ? -1 : 1;
  const ways = stitch(pieces(layers.transportation, x, y, (f) => f.properties.class in TRAFFIC && f.properties.brunnel !== 'tunnel'), unit, true);
  const routes = [],
    cars = [];
  let texels = 0,
    expected = 0;
  for (const w of ways) {
    const r = resample(w.pts, unit, STEP, w.flags);
    if (r.length < 70 || texels > 60000) continue;
    const [lanes, gap] = TRAFFIC[w.cls];
    routes.push({ ...w, ...r, start: texels });
    texels += r.pts.length;
    expected += (r.length / gap) * lanes * (w.oneway ? 1 : 2);
  }
  const route = new Float32Array(texels * 3);
  const room = z >= 14 ? 520 : 900,
    thin = Math.min(1, room / Math.max(1, expected));
  for (const r of routes) {
    r.pts.forEach((p, i) => {
      const u = p.x - x,
        v = p.y - y;
      const h = (p.deck ? deckAt(p.x, p.y) : null) ?? height(u, v) + 0.05;
      route.set(space.point(u, v, h + (p.deck ? 0.1 : 0)), (r.start + i) * 3);
    });
    const [lanes, gap, speed] = TRAFFIC[r.cls];
    for (const way of r.oneway ? [1] : [1, -1])
      for (let lane = 0; lane < lanes; lane++) {
        const count = (r.length / gap) * thin,
          n = Math.floor(count) + (random() < count % 1 ? 1 : 0),
          offset = r.oneway ? (lane - (lanes - 1) / 2) * 3.5 : left * (1.75 + lane * 3.5);
        // The overtaking lane is the one furthest from the kerb.
        const inner = r.oneway ? (left > 0 ? lanes - 1 - lane : lane) : 0,
          pace = (speed * (1 + (lanes > 1 ? (inner - (lanes - 1) / 2) * 0.14 : 0)) * (0.94 + 0.12 * random())) / r.step;
        for (let k = 0; k < n; k++) {
          const heavy = random() < (r.cls === 'motorway' || r.cls === 'trunk' ? (inner === 0 ? 0.3 : 0.04) : 0.07);
          cars.push(r.start, r.pts.length - 1, ((k + 0.15 + 0.7 * random()) / n) * (r.pts.length - 1), pace * way, offset, heavy ? 2 : random() < 0.14 ? 1 : 0, random());
        }
      }
  }
  return { z, x, y, unit, bridges, lamps, route, cars: new Float32Array(cars) };
}

const CONCRETE = [[176, 172, 162], [158, 155, 148], [190, 184, 170]];
const STONE = [[188, 176, 150], [168, 158, 140], [150, 132, 110]];
const STEEL = [[92, 108, 104], [112, 116, 118], [96, 84, 74]];

// Adds every bridge of the plan to the building mesh.
export function buildBridges(out, plan, space) {
  const { x, y, unit, z, bridges } = plan,
    near = z >= 14;
  const at = (px, py, h) => space.point(px - x, py - y, h);
  const inTile = (px, py) => px >= x && px < x + 1 && py >= y && py < y + 1;
  const quad = [[0, 0], [1, 0], [1, 1], [0, 1]];
  let made = 0;
  for (const b of bridges) {
    const mark = out.n;
    out.delay = 0;
    out.begin(Math.max(b.width, 18 + Math.min(120, b.length * 0.12)));
    const pick = (list) => list[Math.floor(b.seed * 97) % list.length];
    const half = b.width / 2 / unit,
      deep = b.foot ? 0.5 : b.rail ? 2.1 : 1.3,
      wall = b.foot ? 1.1 : b.rail ? 0.5 : 1;
    const major = b.cls === 'motorway' || b.cls === 'trunk' || b.cls === 'primary';
    const cabled = major && !b.pinned && b.wide > 430 && b.wide < 7000;
    const arched = !cabled && !b.pinned && !b.foot && b.cls !== 'motorway' && b.wide > 30 && b.wide < 340 && b.length < 520 && b.seed < (b.rail ? 0.35 : 0.6);
    const colour = arched ? pick(STONE) : b.rail || b.foot ? pick(STEEL) : pick(CONCRETE);
    const road = b.foot ? [150, 146, 138] : b.rail ? [104, 98, 90] : [98, 97, 95];
    // Frames: centre, sideways unit vector and heights, shared by both tiles at a seam.
    const n = b.pts.length;
    const frames = b.pts.map((p, i) => {
      const a = b.pts[Math.max(0, i - 1)],
        c = b.pts[Math.min(n - 1, i + 1)],
        l = Math.hypot(c.x - a.x, c.y - a.y) || 1;
      return { ...p, ox: -(c.y - a.y) / l, oy: (c.x - a.x) / l };
    });
    const between = (s) => {
      const f = clamp(s / b.step, 0, n - 1.0001),
        i = Math.floor(f),
        t = f - i,
        p = frames[i],
        q = frames[i + 1],
        m = (k) => p[k] + (q[k] - p[k]) * t;
      return { s, x: m('x'), y: m('y'), h: m('h'), g: m('g'), ox: m('ox'), oy: m('oy'), span: p.span && q.span, wet: p.wet };
    };
    const spanCount = Math.max(1, Math.round(b.length / 27)),
      bay = b.length / spanCount;
    const soffit = (p) => {
      if (!arched) return p.h - deep;
      const f = (p.s / bay) % 1,
        drop = Math.min(bay * 0.36, Math.max(0.4, p.h - b.level - 1.8));
      return p.h - deep - drop * (1 - Math.sqrt(Math.max(0, 1 - (2 * f - 1) ** 2)));
    };
    // Collision shape of a straight piece of bridge.
    const slab = (corners, bottom, top) => out.solids?.prism([corners.map((p) => [p[0], p[2]])], bottom, top);
    const fine = arched && near ? 3 : 1;
    for (let i = 1; i < n; i++)
      for (let k = 0; k < fine; k++) {
        const p = between((i - 1 + k / fine) * b.step),
          q = between((i - 1 + (k + 1) / fine) * b.step - 1e-4);
        if ((p.span && q.span) || !inTile((p.x + q.x) / 2, (p.y + q.y) / 2)) continue;
        const edge = (e, side, h, w = half) => at(e.x + e.ox * w * side, e.y + e.oy * w * side, h);
        const s0 = p.s / 38,
          s1 = q.s / 38;
        out.face([edge(p, -1, p.h), edge(q, -1, q.h), edge(q, 1, q.h), edge(p, 1, p.h)], [[s0, 0], [s1, 0], [s1, 1], [s0, 1]], [0, 1, 0], road, b.rail || b.foot ? STYLE.roof : STYLE.deck);
        slab([edge(p, -1, p.h), edge(q, -1, q.h), edge(q, 1, q.h), edge(p, 1, p.h)], Math.min(edge(p, 1, soffit(p))[1], edge(q, 1, soffit(q))[1]), Math.max(edge(p, 1, p.h)[1], edge(q, 1, q.h)[1]));
        for (const side of [-1, 1]) {
          const hint = [p.ox * side, 0, p.oy * side],
            inner = half - 0.35 / unit;
          out.face([edge(p, side, soffit(p)), edge(q, side, soffit(q)), edge(q, side, q.h + wall), edge(p, side, p.h + wall)], quad.map(([a, c]) => [a, 3 + c]), hint, colour, STYLE.blank);
          if (near) {
            out.face([edge(p, side, p.h + wall), edge(q, side, q.h + wall), edge(q, side, q.h + wall, inner), edge(p, side, p.h + wall, inner)], quad, [0, 1, 0], colour, STYLE.blank);
            out.face([edge(p, side, p.h, inner), edge(q, side, q.h, inner), edge(q, side, q.h + wall, inner), edge(p, side, p.h + wall, inner)], quad.map(([a, c]) => [a, 3 + c]), hint.map((v) => -v), colour, STYLE.blank);
          }
        }
        out.face([edge(p, -1, soffit(p)), edge(q, -1, soffit(q)), edge(q, 1, soffit(q)), edge(p, 1, soffit(p))], quad, [0, -1, 0], colour.map((v) => v * 0.7), STYLE.blank);
      }
    // A box standing on the ground at distance s, `long` along and `wide` across.
    const block = (p, long, wide, y0, y1, shift = 0, taper = 1) => {
      const cx = p.x + p.ox * shift, cy = p.y + p.oy * shift, fx = p.oy, fy = -p.ox;
      const c = (a, e, h, k) => at(cx + (fx * a * long * k) / 2 / unit + (p.ox * e * wide * k) / 2 / unit, cy + (fy * a * long * k) / 2 / unit + (p.oy * e * wide * k) / 2 / unit, h);
      const loop = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      slab(loop.map((l) => c(...l, y0, 1)), c(0, 0, y0, 1)[1], c(0, 0, y1, 1)[1]);
      for (let i = 0; i < 4; i++) {
        const [a, d] = [loop[i], loop[(i + 1) % 4]],
          ha = (a[0] + d[0]) / 2,
          he = (a[1] + d[1]) / 2;
        out.face([c(...a, y0, 1), c(...d, y0, 1), c(...d, y1, taper), c(...a, y1, taper)], [[0, 3], [1, 3], [1, 4], [0, 4]], [fx * ha + p.ox * he, 0, fy * ha + p.oy * he], colour, STYLE.blank);
      }
      out.face(loop.map((q) => c(...q, y1, taper)), quad, [0, 1, 0], colour, STYLE.blank);
    };
    const pylons = [];
    if (cabled) {
      const count = Math.max(2, Math.round(b.wide / 460)),
        gap = b.wide / count;
      for (let k = 0; k < count; k++) pylons.push([b.water[0] + gap * (k + 0.5), gap]);
    }
    if (!b.pinned || b.length > 60) {
      if (arched) {
        for (let k = 1; k < spanCount; k++) {
          const p = between(k * bay);
          if (inTile(p.x, p.y)) block(p, 3.4, b.width + 2.4, p.g - 5, p.h - deep - Math.min(bay * 0.36, Math.max(0.4, p.h - b.level - 1.8)) * 0.72);
        }
      } else if (b.length > 46) {
        const pitch = b.length / Math.max(2, Math.round(b.length / (b.foot ? 40 : b.rail && b.wide > 400 ? 90 : cabled ? 64 : 34 + b.seed * 16)));
        for (let s = pitch; s < b.length - 4; s += pitch) {
          const p = between(s);
          if (p.span || p.h - p.g < 3 || !inTile(p.x, p.y) || pylons.some(([c, gap]) => Math.abs(c - s) < gap * 0.46)) continue;
          if (b.width > 11) for (const t of [-0.3, 0.3]) block(p, 1.8, b.width * 0.16, p.g - 5, p.h - deep, (b.width * t) / unit);
          else block(p, 1.8, b.width * 0.55, p.g - 5, p.h - deep);
        }
      }
    }
    for (const [s, gap] of pylons) {
      const p = between(s);
      if (!inTile(p.x, p.y)) continue;
      const tall = Math.min(130, gap * 0.24),
        top = p.h + tall,
        thick = Math.max(3, tall * 0.05);
      for (const t of [-1, 1]) block(p, thick * 1.5, thick, p.g - 8, top, t * (half + (thick * 0.5) / unit), 0.75);
      for (const h of [p.h - deep - 2, p.h + tall * 0.62, top - 3]) block(p, thick * 1.1, b.width + thick, h, h + 3);
      const cable = (a, e, r) => {
        for (const [dx, dy, dz] of [[0, r, 0], [p.ox * r, 0, p.oy * r]]) {
          const pts = [[a[0] - dx, a[1] - dy, a[2] - dz], [e[0] - dx, e[1] - dy, e[2] - dz], [e[0] + dx, e[1] + dy, e[2] + dz], [a[0] + dx, a[1] + dy, a[2] + dz]];
          for (const t of [1, -1]) out.face(pts, quad.map(([u, v]) => [u, 3 + v]), [p.ox * t + 0.01, t, p.oy * t], near ? [214, 216, 214] : [172, 176, 178], STYLE.blank);
        }
      };
      const stays = near ? 10 : 6;
      for (const side of [-1, 1])
        for (const way of [-1, 1])
          for (let j = 1; j <= stays; j++) {
            const q = between(clamp(s + (way * gap * 0.46 * j) / stays, 0, b.length));
            cable(at(p.x + p.ox * half * side, p.y + p.oy * half * side, top - 4 - (stays - j) * tall * 0.035),
              at(q.x + q.ox * half * side, q.y + q.oy * half * side, q.h + 0.6), 0.16);
          }
    }
    if (out.n > mark) made++;
  }
  return made;
}

// Lamps as x, y, z and the direction of the road they face.
export function lampArray(lamps, space) {
  const a = new Float32Array(lamps.length * 4);
  lamps.forEach((l, i) => a.set([...space.point(l.u, l.v, l.h), l.turn], i * 4));
  return a;
}
