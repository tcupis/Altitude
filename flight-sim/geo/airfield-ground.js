// Runway positions and levelled ground, worked out the same way wherever they are
// needed: terrain tiles, taxiways and the runway strips all agree on the result.
// A runway row is { lat, lon, la, lo, width, size, paved, approx }.
import { RADIUS, RAD, clamp, tileXY, tileSpace, sampleGrid, longitudeDelta } from './geodesy.js';

// Flat metres [right, along] around a point, with `along` pointing down `heading`.
export function localFrame(lat0, lon0, heading = 0) {
  const s0 = Math.sin(lat0 * RAD),
    c0 = Math.cos(lat0 * RAD),
    sh = Math.sin(heading * RAD),
    ch = Math.cos(heading * RAD);
  return {
    to(lat, lon) {
      const a = lat * RAD,
        d = longitudeDelta(lon, lon0) * RAD,
        e = RADIUS * Math.cos(a) * Math.sin(d),
        n = RADIUS * (Math.sin(a) * c0 - Math.cos(a) * s0 * Math.cos(d));
      return [e * ch - n * sh, e * sh + n * ch];
    },
    from(x, along) {
      const e = x * ch + along * sh,
        n = along * ch - x * sh,
        up = Math.sqrt(RADIUS * RADIUS - e * e - n * n);
      return [
        Math.asin((s0 * up + c0 * n) / RADIUS) / RAD,
        lon0 + Math.atan2(e, c0 * up - s0 * n) / RAD,
      ];
    },
  };
}

export function bearing(lat, lon, la, lo) {
  const d = longitudeDelta(lo, lon) * RAD,
    a = lat * RAD,
    b = la * RAD;
  return (Math.atan2(Math.sin(d) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)) / RAD + 360) % 360;
}

// An outline as its long axis, through the middle of each short end.
function axis(p) {
  let best = 0,
    dir;
  for (let i = 1; i < p.length; i++) {
    const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (l > best) {
      best = l;
      dir = [(p[i][0] - p[i - 1][0]) / l, (p[i][1] - p[i - 1][1]) / l];
    }
  }
  if (!dir) return null;
  if (dir[1] < 0) dir = [-dir[0], -dir[1]];
  const s = p.map(([x, y]) => x * dir[0] + y * dir[1]),
    t = p.map(([x, y]) => x * dir[1] - y * dir[0]),
    t0 = Math.min(...t),
    t1 = Math.max(...t);
  if (t1 - t0 > 120) return null;
  const at = (v) => [dir[0] * v + (dir[1] * (t0 + t1)) / 2, dir[1] * v - (dir[0] * (t0 + t1)) / 2];
  return [at(Math.min(...s)), at(Math.max(...s))];
}

// Find the mapped runway that an unsurveyed one refers to. `features` are aeroway
// shapes as { type, paths } in [lat, lon]. Returns new ends, or null.
export function matchRunway(r, features) {
  const heading = bearing(r.lat, r.lon, r.la, r.lo),
    frame = localFrame((r.lat + r.la) / 2, r.lon + longitudeDelta(r.lo, r.lon) / 2, heading),
    length = frame.to(r.la, r.lo)[1] * 2;
  const pieces = [];
  for (const { type, paths } of features)
    for (const path of paths) {
      const p = path.map(([lat, lon]) => frame.to(lat, lon));
      if (p.length < 2) continue;
      const line = type === 2 ? [p[0], p.at(-1)] : axis(p);
      if (line) pieces.push(line[0][1] <= line[1][1] ? line : [line[1], line[0]]);
    }
  const angle = ([a, b]) => Math.atan2(b[0] - a[0], b[1] - a[1]) / RAD,
    size = ([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  // Tiles and crossings cut a runway into pieces: join the ones in line.
  const list = pieces.filter((p) => size(p) > 5 && Math.abs(angle(p)) < 25).sort((a, b) => size(b) - size(a));
  const merged = [];
  for (let k = 0; k < list.length; k++) {
    if (!list[k]) continue;
    let [a, b] = list[k];
    for (let again = true; again; ) {
      again = false;
      for (let j = k + 1; j < list.length; j++) {
        if (!list[j]) continue;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]),
          dx = (b[0] - a[0]) / l,
          dy = (b[1] - a[1]) / l,
          pos = (p) => [(p[0] - a[0]) * dx + (p[1] - a[1]) * dy, Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx)],
          [s0, t0] = pos(list[j][0]),
          [s1, t1] = pos(list[j][1]);
        if (Math.max(t0, t1) > 12 || s0 > l + 60 || s1 < -60) continue;
        if (s0 < 0) a = list[j][0];
        if (s1 > l) b = list[j][1];
        list[j] = null;
        again = true;
      }
    }
    merged.push([a, b]);
  }
  let best = null,
    least = 1.5;
  for (const m of merged) {
    const ratio = size(m) / length,
      away = Math.hypot((m[0][0] + m[1][0]) / 2, (m[0][1] + m[1][1]) / 2);
    if (ratio < 0.55 || ratio > 1.7 || away > 2500) continue;
    const score = Math.abs(Math.log(ratio)) * 1.2 + away / 2000 + Math.abs(angle(m)) / 30;
    if (score < least) {
      least = score;
      best = m;
    }
  }
  if (!best) return null;
  const [lat, lon] = frame.from(...best[0]),
    [la, lo] = frame.from(...best[1]);
  return { lat, lon, la, lo };
}

const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Places and levels runways, remembering the ones already done.
export function airfieldGround({ getDEM, vectorTile }) {
  const known = new Map(),
    Z = 12;
  const remember = (key, make) => {
    let entry = known.get(key);
    if (entry) return entry;
    entry = make();
    known.set(key, entry);
    entry.catch(() => known.delete(key));
    if (known.size > 400) known.delete(known.keys().next().value);
    return entry;
  };
  const features = (x, y) =>
    remember('v' + x + '/' + y, async () => {
      const layers = await vectorTile(13, x, y),
        space = tileSpace(13, x, y);
      return (layers.aeroway || [])
        .filter((f) => f.properties.class === 'runway')
        .map((f) => ({ type: f.type, paths: f.paths.map((p) => p.map(([u, v]) => space.geo(u, v))) }));
    });
  // Surveyed runways are used as published.
  const locate = (r) => {
    if (!r.approx) return Promise.resolve(r);
    return remember('p' + r.lat + ',' + r.lon, async () => {
      const [x, y] = tileXY((r.lat + r.la) / 2, (r.lon + r.lo) / 2, 13),
        n = 2 ** 13,
        jobs = [];
      for (const i of new Set([Math.floor(x - 0.45), Math.floor(x + 0.45)]))
        for (const j of new Set([Math.floor(y - 0.45), Math.floor(y + 0.45)]))
          if (j >= 0 && j < n) jobs.push(features((i + n) % n, j));
      const found = matchRunway(r, (await Promise.all(jobs)).flat());
      return found ? { ...r, ...found, approx: 0, moved: true } : r;
    });
  };
  // Elevation lookups over every level 12 tile that covers the points.
  const sampler = async (points) => {
    const grids = new Map();
    for (const [lat, lon] of points) {
      const [x, y] = tileXY(lat, lon, Z);
      grids.set(Math.floor(x) + '/' + Math.floor(y), null);
    }
    await Promise.all([...grids.keys()].map(async (key) => grids.set(key, await getDEM(Z, ...key.split('/').map(Number)))));
    return (lat, lon) => {
      const [x, y] = tileXY(lat, lon, Z),
        g = grids.get(Math.floor(x) + '/' + Math.floor(y));
      return g ? Math.max(0, sampleGrid(g.heights, g.size, x - Math.floor(x), y - Math.floor(y))) : null;
    };
  };
  // Position, then an even gradient along the centreline.
  const prepare = (row) =>
    remember('h' + row.lat + ',' + row.lon, async () => {
      const r = await locate(row),
        heading = bearing(r.lat, r.lon, r.la, r.lo),
        frame = localFrame(r.lat, r.lon, heading),
        length = frame.to(r.la, r.lo)[1],
        n = Math.max(4, Math.ceil(length / 60)) + 1,
        step = length / (n - 1);
      const points = [];
      for (let i = 0; i < n; i++) for (const x of [-25, 0, 25]) points.push(frame.from(x, i * step));
      const at = await sampler(points);
      let h = [];
      for (let i = 0; i < n; i++) h.push([0, 1, 2].reduce((sum, k) => sum + at(...points[i * 3 + k]), 0) / 3);
      const w = clamp(Math.round(Math.min(360, length * 0.22) / step), 1, 8);
      for (let pass = 0; pass < 3; pass++) {
        // Continue the slope past each end, so a steep runway keeps its gradient.
        const get = (i) =>
          i < 0 ? 2 * h[0] - h[Math.min(n - 1, -i)] : i >= n ? 2 * h[n - 1] - h[Math.max(0, 2 * (n - 1) - i)] : h[i];
        h = h.map((_, i) => {
          let sum = 0;
          for (let k = -w; k <= w; k++) sum += get(i + k);
          return sum / (2 * w + 1);
        });
      }
      return { ...r, heading, frame, length, heights: h };
    });
  const along = (r, s) => {
    const x = clamp(s / r.length, 0, 1) * (r.heights.length - 1),
      i = Math.min(r.heights.length - 2, Math.floor(x));
    return r.heights[i] + (r.heights[i + 1] - r.heights[i]) * (x - i);
  };
  // Returns level(lat, lon, height): the ground with runways laid into it. `cell` is
  // the spacing of the terrain mesh that will carry the result.
  const shaper = async (rows, cell, corners) => {
    const list = (await Promise.all(rows.map((r) => prepare(r).catch(() => null)))).filter(Boolean);
    if (!list.length) return null;
    const pad = 260 / 111195,
      around = [];
    for (const [lat, lon] of corners)
      for (const i of [-1, 1]) for (const j of [-1, 1]) around.push([lat + i * pad, lon + (j * pad) / Math.max(0.05, Math.cos(lat * RAD))]);
    const raw = await sampler(around).catch(() => null),
      inner = Math.max(45, cell * 1.45);
    return (lat, lon, height) => {
      let sum = 0,
        total = 0,
        strongest = 0,
        near = Infinity;
      for (const r of list) {
        const [x, s] = r.frame.to(lat, lon),
          gap = Math.hypot(Math.max(0, Math.abs(x) - r.width / 2), Math.max(0, -s, s - r.length));
        if (gap > 1000) continue;
        if (r.size) near = Math.min(near, gap);
        // At the shore the bank is short, so the sea stays level.
        const w = 1 - smooth(inner, inner + (height < 1.5 ? 45 : r.length < 900 ? 110 : 210), gap);
        if (w <= 0) continue;
        const k = w / (1 + gap * 0.2);
        sum += along(r, s) * k;
        total += k;
        strongest = Math.max(strongest, w);
      }
      // The rest of a larger airfield is graded: elevation noise goes, real slopes stay.
      if (near < 1000 && strongest < 1 && raw && height >= 1.5) {
        let mean = 0,
          count = 0;
        for (let k = 0; k < 12; k++) {
          const d = (k % 2 ? 200 : 95) / 111195,
            v = raw(lat + d * Math.cos(k * 0.5236), lon + (d * Math.sin(k * 0.5236)) / Math.max(0.05, Math.cos(lat * RAD)));
          if (v == null) continue;
          mean += v;
          count++;
        }
        if (count) {
          mean /= count;
          height += (mean - height) * (1 - smooth(500, 1000, near)) * (1 - smooth(4, 10, Math.abs(mean - height)));
        }
      }
      return total ? height + (sum / total - height) * strongest : height;
    };
  };
  return { locate, prepare, shaper };
}
