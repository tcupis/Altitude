import { by } from './kinds.js';
import * as T from 'three';
import { runways } from './airport.js';
import { tileXY, tileKey } from './geo/geodesy.js';
import { DEG, R, NM, clamp, wrap, angle, leg, offset, bestEnd, clearApproach, Navigator } from './guidance.js';
import { buildStrip } from './airfield-surfaces.js';
import { runwayLamps } from './airfield-lights.js';
import { windsock, blow, instances } from './airfield-props.js';
import { Airfields, rowOf } from './airfields.js';
import { AIRPORT_FILES, unpackAirports } from './airport-data.js';
export { DEG, R, NM, clamp, wrap, angle, leg, offset, bestEnd };
export function projector(lat, lon) {
  const cos = Math.cos(lat * DEG),
    sin = Math.sin(lat * DEG);
  return (la, lo, h = 0, out = new T.Vector3()) => {
    const d = (lo - lon) * DEG,
      a = la * DEG,
      r = R + h,
      x = Math.cos(a) * Math.cos(d),
      z = Math.sin(a);
    return out.set(r * Math.cos(a) * Math.sin(d), r * (sin * z + cos * x) - R, r * (sin * x - cos * z));
  };
}
export const cities = [
  ['London', 51.5074, -0.1278],
  ['Paris', 48.8584, 2.2945],
  ['New York', 40.7128, -74.006],
  ['Dubai', 25.1972, 55.2744],
  ['Tokyo', 35.68, 139.76],
  ['Sydney', -33.8568, 151.2153],
].map(([id, lat, lon]) => ({ id, lat, lon }));
const code = (a, b) => a + ':' + b;
const SPACING = 60;

// Heathrow is modelled in airport.js. These are its landing ends in the common format.
const heathrow = runways.map((r) => {
  const other = runways.find((o) => o.id.slice(0, 2) !== r.id.slice(0, 2) && o.id.at(-1) !== r.id.at(-1));
  return {
    id: 'EGLL ' + r.id,
    airport: 'EGLL',
    end: r.id,
    lat: r.lat,
    lon: r.lon,
    course: leg(r, other).heading,
    length: r.length,
    width: 50,
    elev: 25,
    grade: 0,
    lit: 1,
    paved: 1,
  };
});

// One runway: both landing ends and, when close enough to draw, its surface profile.
function makeRunway([airport, name, other, lat, lon, la, lo, width, lit, alt, altOther, paved, approx, moved = 0, movedOther = 0]) {
  const a = { lat, lon },
    b = { lat: la, lon: lo },
    there = leg(a, b),
    length = there.distance;
  const common = { airport, width, lit, paved, approx, length };
  const strip = { airport, width, lit, paved, approx, length, heading: there.heading, lat, lon };
  const grade = (altOther - alt) / length;
  strip.ends = [
    { ...common, ...a, id: airport + ' ' + name, end: name, course: there.heading, elev: alt, published: alt, grade, displaced: moved, strip },
    { ...common, ...b, id: airport + ' ' + other, end: other, course: leg(b, a).heading, elev: altOther, published: altOther, grade: -grade, displaced: movedOther, strip },
  ];
  return strip;
}

export class Navigation extends Navigator {
  constructor(scene) {
    super();
    this.dest = heathrow.find((r) => r.end === '27L');
    this.strips = new T.Group();
    scene.add(this.strips);
    this.fields = new Airfields(scene);
    // Heathrow's runways are modelled already: these add its lamps and windsocks.
    this.modelled = heathrow
      .filter((e) => e.course < 180)
      .map((a) => {
        const b = heathrow.find((o) => o.course > 180 && leg(a, o).distance < a.length + 200 && Math.abs(angle(leg(a, o).heading - a.course)) < 1);
        return { airport: 'EGLL', width: 50, lit: 1, paved: 1, size: 2, length: leg(a, b).distance, heading: a.course, lat: a.lat, lon: a.lon, heights: [25.4, 25.4], ends: [a, b], modelled: true };
      });
    this.bins = new Map();
    this.airports = new Map();
    this.airports.set('EGLL', {
      code: 'EGLL',
      name: 'London Heathrow Airport',
      city: 'London',
      country: 'GB',
      iata: 'LHR',
      size: 2,
      ends: heathrow,
    });
    this.last = null;
    this.visible = [];
    this.checked = 0;
    this.terrainAt = 0;
    // Settles once every airport is in, or loading has been given up.
    this.ready = new Promise((resolve) => (this.settle = resolve));
  }
  // Fetch the airport files that have not arrived yet. progress is called after each.
  // Sets `offline` if one is still missing after a few tries.
  async load(progress, pause = 1500) {
    this.offline = false;
    const missing = (this.missing ??= [...AIRPORT_FILES]);
    for (let tries = 0; missing.length && tries < 3; ) {
      try {
        const response = await fetch(new URL(missing[0], import.meta.url));
        if (!response.ok) throw new Error('HTTP ' + response.status);
        this.add(unpackAirports(await response.json()));
        missing.shift();
        tries = 0;
        progress?.();
      } catch (error) {
        console.warn('Airport file not loaded', missing[0], error.message);
        if (++tries < 3) await new Promise((r) => setTimeout(r, pause * tries));
      }
    }
    this.offline = missing.length > 0;
    this.settle();
  }
  add(airports) {
    for (const { runways, ...airport } of airports) {
      const a = { ...airport, ends: [] };
      this.airports.set(a.code, a);
      for (const row of runways) {
        const runway = makeRunway(row),
          k = code(Math.floor(row[3]), Math.floor(row[4]));
        if (!this.bins.has(k)) this.bins.set(k, []);
        this.bins.get(k).push(runway);
        runway.size = a.size;
        a.ends.push(...runway.ends);
      }
    }
    this.last = null; // look again for runways nearby
  }
  find(id) {
    return this.airports.get(id.split(' ')[0])?.ends.find((e) => e.id === id) || null;
  }
  // Accepts a runway ("KJFK 04L") or an airport, which picks the best runway for the wind.
  setApproach(id, type, wind, windSpeed) {
    const airport = this.airports.get(id),
      end = this.find(id) || (airport && bestEnd(airport.ends, type, wind, windSpeed));
    if (end) {
      this.setDestination(end);
      this.handPicked = Boolean(this.find(id));
    }
    return end || null;
  }
  search(text, limit = 8, filter) {
    // Accents are ignored, so "chavez" finds Chávez.
    const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    let q = plain(text.trim()),
      found = [];
    if (!q) return found;
    if (q === 'spjc') q = 'spim'; // Lima is listed under its earlier code
    for (const a of this.airports.values()) {
      const c = a.code.toLowerCase(),
        i = a.iata.toLowerCase(),
        n = (a.plainName ??= plain(a.name)),
        m = (a.plainCity ??= plain(a.city));
      let score = 0;
      if (c === q || i === q) score = 100;
      else if (m === q) score = 60;
      else if (c.startsWith(q)) score = 40;
      else if (m.startsWith(q) || n.startsWith(q)) score = 30;
      else if (n.includes(q) || m.includes(q)) score = 10;
      if (score && (!filter || score === 100 || filter(a))) found.push([score + a.size * 12, a]);
    }
    found.sort((x, y) => y[0] - x[0] || x[1].code.localeCompare(y[1].code));
    return found.slice(0, limit).map((x) => x[1]);
  }
  near(p, radius, visit) {
    const rows = Math.ceil(radius / 111000),
      n = Math.ceil(rows / Math.max(0.04, Math.cos(p.lat * DEG)));
    for (let j = -rows; j <= rows; j++)
      for (let k = -n; k <= n; k++) {
        const bin = this.bins.get(code(Math.floor(p.lat) + j, Math.floor(angle(p.lon + k))));
        if (bin) bin.forEach(visit);
      }
  }
  nearest(p, type, limit = 5) {
    const best = new Map([['EGLL', leg(p, heathrow[0]).distance]]),
      minimum = by(type, 1800, 0, 1500);
    this.near(p, 250000, (r) => {
      if (r.length < minimum) return;
      const d = leg(p, r).distance;
      if (d < (best.get(r.airport) ?? Infinity)) best.set(r.airport, d);
    });
    return [...best]
      .sort((a, b) => a[1] - b[1])
      .slice(0, limit)
      .map(([c, distance]) => ({ airport: this.airports.get(c), distance }));
  }
  // Circles that keep trees and buildings off the runways inside a map tile.
  clearings({ space }) {
    const out = [],
      radius = space.span * 0.75;
    this.near(space, radius, (r) => {
      if (leg(r, space).distance > radius + r.length + 200) return;
      for (let d = -60; d < r.length + 60; d += r.width + 20) {
        const p = offset(r, r.heading, d);
        out.push({ lat: p.lat, lon: p.lon, radius: r.width * 0.5 + 32 });
      }
    });
    return out;
  }
  // True once real elevation data is on screen at a point, rather than the placeholder landscape.
  mapped(p, world, coarsest = 3) {
    for (let z = 14; z >= coarsest; z--) {
      const [x, y] = tileXY(p.lat, p.lon, z),
        key = tileKey(z, Math.floor(x), Math.floor(y));
      if (world.visible.has(key)) return world.tiles.get(key).dem;
    }
    return false;
  }
  // Surface heights along a runway, smoothed but never below the scenery.
  survey(r, world) {
    if (!r.ends.every((end) => this.mapped(end, world)))
      // Published threshold elevations stand in until the terrain arrives.
      return r.heights || [0, 0.5, 1].map((k) => r.ends[0].published * (1 - k) + r.ends[1].published * k);
    const n = Math.max(3, Math.ceil(r.length / SPACING)) + 1,
      raw = [];
    // Highest ground across the runway, t of the way along.
    const top = (t) => {
      const c = offset(r, r.heading, r.length * t);
      let h = world.ground(c.lat, c.lon);
      for (const side of [-90, 90]) {
        const p = offset(c, r.heading + side, r.width / 2);
        h = Math.max(h, world.ground(p.lat, p.lon));
      }
      return h;
    };
    for (let i = 0; i < n; i++) raw.push(top(i / (n - 1)));
    const smooth = (a, w) => {
      // Carry the slope on past each end, or a steep runway would level out there.
      const get = (i) => (i < 0 ? 2 * a[0] - a[Math.min(n - 1, -i)] : i >= n ? 2 * a[n - 1] - a[Math.max(0, 2 * (n - 1) - i)] : a[i]);
      return a.map((_, i) => {
        let sum = 0;
        for (let k = i - w; k <= i + w; k++) sum += get(k);
        return sum / (2 * w + 1);
      });
    };
    let h = raw;
    const reach = clamp(Math.round(n * 0.1), 1, 4);
    for (let k = 0; k < 4; k++) h = smooth(h, reach).map((v, i) => Math.max(v, raw[i]));
    // Lift it over any ground that stands higher between the points.
    const rise = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i++)
      for (const t of [0.25, 0.5, 0.75]) {
        const over = top((i + t) / (n - 1)) - (h[i] + (h[i + 1] - h[i]) * t);
        for (const k of [i, i + 1]) rise[k] = Math.max(rise[k], over);
      }
    return h.map((v, i) => v + rise[i] + 0.13);
  }
  height(r, z) {
    const h = r.heights,
      x = clamp(z / r.length, 0, 1) * (h.length - 1),
      i = Math.min(h.length - 2, Math.floor(x));
    return h[i] + (h[i + 1] - h[i]) * (x - i);
  }
  dispose(r) {
    if (!r.group) return;
    for (const m of r.group.children) if (m.isMesh) m.geometry.dispose();
    this.strips.remove(r.group);
    r.group = r.sock = null;
    this.darken(r);
  }
  darken(r) {
    if (!r.lamps) return;
    r.lamps.geometry.dispose();
    r.lamps.removeFromParent();
    r.lamps = null;
  }
  // Local frame: -z along the runway, y up, allowing for the curve of the earth.
  surface(r) {
    return (z, lift) => this.height(r, z) - r.heights[0] - (z * z) / (2 * R) + lift;
  }
  build(r, world) {
    this.dispose(r);
    r.group = new T.Group();
    const y = this.surface(r),
      aim = (end) => this.guidance.aim(end),
      land = (z, x) => {
        const p = offset(offset(r, r.heading, z), r.heading + 90, x);
        return world.ground(p.lat, p.lon) - r.heights[0] - (z * z) / (2 * R);
      };
    if (!r.modelled) buildStrip(r.group, r, y, aim);
    // Windsock on the side away from the approach slope lights, level with the touchdown point.
    const z = aim(r.ends[0]),
      x = r.width / 2 + (r.size === 2 ? 75 : 32),
      foot = Math.max(land(z, x), -20);
    r.sock = windsock();
    r.sock.position.set(x, foot + 6, -z);
    const [pole] = instances('post', [{ matrix: new T.Matrix4().makeScale(0.28, 6.1, 0.28).setPosition(x, foot, -z) }]);
    r.group.add(r.sock, pole);
    this.strips.add(r.group);
    this.illuminate(r, world, y, land);
  }
  illuminate(r, world, y = this.surface(r), land) {
    this.darken(r);
    land ||= (z, x) => {
      const p = offset(offset(r, r.heading, z), r.heading + 90, x);
      return world.ground(p.lat, p.lon) - r.heights[0] - (z * z) / (2 * R);
    };
    r.lamps = runwayLamps(r, y, (z, x, lift) => land(z, x) + lift, (end) => this.guidance.aim(end));
    r.slopes = r.ends.map((e) => e.slope);
    r.aims = this.guidance.p;
    if (r.lamps) this.lampScene?.add(r.lamps);
  }
  // Lamps are drawn in the pass that follows the sky.
  attach(scene) {
    if (this.lampScene) return;
    this.lampScene = this.fields.lampScene = scene;
  }
  stripsOf(airport) {
    return [...new Set(this.airports.get(airport).ends.map((e) => e.strip))];
  }
  // Put a runway without surveyed ends where the map shows it.
  locate(r) {
    if (!r.approx || r.located) return;
    r.locating ??= this.fields
      .ask({ type: 'locate', row: rowOf(r) })
      .then(({ found }) => {
        if (!found) return;
        const [a, b] = r.ends,
          there = leg({ lat: found.lat, lon: found.lon }, { lat: found.la, lon: found.lo });
        Object.assign(r, { lat: found.lat, lon: found.lon, heading: there.heading, length: there.distance, approx: 0 });
        Object.assign(a, { lat: found.lat, lon: found.lon, course: there.heading, length: there.distance, approx: 0 });
        Object.assign(b, { lat: found.la, lon: found.lo, length: there.distance, approx: 0 });
        b.course = leg(b, a).heading;
        this.dispose(r);
        r.heights = null;
      })
      .catch((error) => console.warn('Runway position not checked', r.airport, error.message))
      .finally(() => (r.located = true));
  }
  // Runways that shape the ground of a map tile.
  runwaysNear({ space }) {
    const out = [],
      radius = space.span * 0.75 + 1100;
    this.near(space, radius + 6500, (r) => {
      if (leg(r, space).distance < radius + r.length) out.push(rowOf(r));
    });
    return out;
  }
  update(frame, world) {
    const now = performance.now();
    if (!this.last || leg(this.last, frame).distance > 3500) {
      this.last = { lat: frame.lat, lon: frame.lon };
      const keep = new Set();
      this.near(frame, 36000, (r) => {
        if (leg(r, frame).distance < 36000) keep.add(r);
      });
      for (const r of this.visible)
        if (!keep.has(r)) {
          this.dispose(r);
          r.heights = null;
        }
      this.visible = [...keep];
    }
    // Survey two runways per frame. Scenery detail arrives in stages, so keep checking.
    for (let i = 0, n = this.visible.length; i < Math.min(2, n); i++) {
      const r = this.visible[this.checked++ % n];
      if (r.approx && !r.located) {
        // Distant ones wait: each check reads map tiles.
        if (leg(r, frame).distance < 14000 || r.ends.includes(this.dest)) this.locate(r);
        continue;
      }
      if (r.heights && now - r.surveyed < 1500) continue;
      const fresh = this.survey(r, world),
        away = leg(r, frame).distance > r.length + 2500;
      // Ease corrections in while the aircraft is close, so the ground does not jump.
      const next =
        r.heights?.length === fresh.length && !away && !r.settle ? fresh.map((h, k) => {
              const d = h - r.heights[k],
                most = Math.max(0.5, Math.abs(d) / 4);
              return r.heights[k] + clamp(d, -most, most);
            }) : fresh;
      const changed = r.heights?.length !== next.length || next.some((h, k) => Math.abs(h - r.heights[k]) > 0.1);
      r.surveyed = now;
      r.settle = false;
      if (!changed) continue;
      r.heights = next;
      r.ends.forEach((end, k) => {
        const z = this.guidance.aim(end),
          at = (d) => this.height(r, k ? r.length - d : d),
          span = Math.min(700, r.length - z);
        end.elev = at(z);
        end.grade = (at(z + span) - at(z)) / span;
      });
      this.build(r, world);
    }
    this.fields.update(frame, this.visible);
    const home = leg(frame, heathrow[0]).distance < 36000;
    for (const r of this.modelled) {
      if (!home) this.dispose(r);
      else if (!r.group) this.build(r, world);
    }
    const wx = frame.wx,
      stream = -((wx?.surfaceWind ?? frame.wind ?? 0) + 90) * DEG,
      knots = wx?.surfaceSpeed ?? frame.windSpeed ?? 0;
    for (const r of [...this.visible, ...this.modelled]) {
      if (!r.group) continue;
      this.place(r, frame);
      // The set angle of the slope lights follows the approach in use.
      if (r.aims !== this.guidance.p || r.ends.some((e, i) => Math.abs((e.slope || 0.0524) - (r.slopes[i] || 0.0524)) > 0.0008)) this.illuminate(r, world);
      const close = leg(r, frame).distance < r.length + 3500;
      r.sock.visible = close;
      // The sock streams downwind. Local +x lies 90 degrees right of the runway heading.
      if (close) blow(r.sock, stream + r.heading * DEG, knots, frame.time);
    }
    if (now - this.terrainAt > 900) {
      this.terrainAt = now;
      this.scan(frame, world);
    }
  }
  // Stand the strip on the local vertical and point it at its far end.
  place(r, frame) {
    this.basis ??= [0, 1, 2, 3].map(() => new T.Vector3());
    this.matrix ??= new T.Matrix4();
    const [a, b, up, right] = this.basis;
    frame.project(r.lat, r.lon, r.heights[0], a);
    frame.project(r.ends[1].lat, r.ends[1].lon, r.heights[0], b);
    up.copy(a);
    up.y += R;
    up.normalize();
    b.sub(a);
    b.addScaledVector(up, -b.dot(up)).normalize().negate();
    right.crossVectors(up, b);
    r.group.quaternion.setFromRotationMatrix(this.matrix.makeBasis(right, up, b));
    const k = 1 + r.heights[0] / R;
    r.group.position.copy(a);
    r.group.scale.set(k, 1, k);
    if (r.lamps) {
      r.lamps.quaternion.copy(r.group.quaternion);
      r.lamps.position.copy(a);
      r.lamps.scale.copy(r.group.scale);
    }
  }
  // Highest terrain ahead, and an approach slope that clears the ground before the runway.
  scan(frame, world) {
    const { p: profile, phase } = this.guidance,
      jet = profile.big,
      reach = jet ? 18000 : 6000;
    let top = -Infinity;
    for (const side of [-12, 0, 12])
      for (let d = 0; d <= reach; d += reach / 12) {
        const p = offset(frame, frame.heading + side, d);
        top = Math.max(top, world.ground(p.lat, p.lon));
      }
    this.terrain = this.mapped(frame, world) ? top + (jet ? 300 : 150) : null;
    const end = this.dest;
    if (!this.mapped(end, world)) return;
    if (end.airport === 'EGLL' || phase === 'LOC' || phase === 'ROLL' || leg(frame, end).distance > 45000) return;
    this.clearance(end, world);
    // If hills block this end and nobody asked for it by name, use the other one.
    if (end.steep && !this.handPicked) {
      const other = this.opposite(end);
      if (this.clearance(other, world).required < end.required - 0.01) this.setDestination(other);
    }
  }
  opposite(end) {
    const list = this.airports.get(end.airport).ends,
      i = list.indexOf(end);
    return list[i ^ 1];
  }
  clearance(end, world) {
    return clearApproach(end, this.guidance, (d) => {
      const p = offset(end, end.course + 180, d);
      return world.ground(p.lat, p.lon);
    });
  }
  // True when the terrain around a start position has loaded.
  settled(world, at = this.dest) {
    if (Math.abs(at.lat) > 84) return true; // beyond the mapped tiles
    let waiting = 0;
    for (const key of world.visible) if (!world.tiles.get(key).dem) waiting++;
    return world.visible.size > 4 && waiting <= world.visible.size * 0.04 && this.mapped(at, world);
  }
  ground(s, world) {
    for (const r of this.visible) {
      if (!r.heights) continue;
      const p = leg(r, s);
      if (p.distance > r.length + 100) continue;
      const theta = (p.heading - r.heading) * DEG,
        z = p.distance * Math.cos(theta);
      if (z > -5 && z < r.length + 5 && Math.abs(p.distance * Math.sin(theta)) < r.width / 2 + 2)
        return this.height(r, z);
    }
    return world.ground(s.lat, s.lon);
  }
}
