// Gathers what the aircraft could hit in the next moment: buildings from the
// streamed tiles, airport buildings, landmarks and the ground. Only a short
// distance is searched, and nothing at all when flying above every roof.
import { RAD, RADIUS, tileXY, tileKey } from './geo/geodesy.js';
import { STRIDE, SolidList, Soup, carry, nearPrisms } from './geo/solids.js';

const LOOK_AHEAD = 0.25; // seconds of flight, longer than the longest frame
const HALF = 4; // ground samples to each side

export class Surroundings {
  constructor() {
    this.near = { lat: 0, lon: 0, items: [], stamp: 0, height: null };
    this.heights = new Float64Array((2 * HALF + 1) ** 2);
  }

  // Returns { lat, lon, items, stamp, height(x, z) } around the aircraft.
  gather(flight, { world, nav, airport, landmarks }) {
    const { s, hull, spec } = flight,
      near = this.near;
    near.lat = s.lat;
    near.lon = s.lon;
    near.items.length = 0;
    near.height = null;
    near.stamp++;
    if (!world || s.crashed) return near;
    const speed = Math.hypot(...flight.velocity),
      reach = hull.reach + LOOK_AHEAD * speed,
      floor = s.alt - reach;
    this.tiles(near, world, reach, floor);
    if (airport?.root.visible) this.pack(near, airport.solids, airport.origin.lat, airport.origin.lon, reach, floor);
    for (const f of nav.fields?.fields.values() || []) {
      const tower = f.data?.tower;
      if (!tower) continue;
      f.towerAt ??= f.frame.from(tower.p[0], tower.p[1]);
      const [lat, lon] = f.towerAt;
      if (Math.abs(lat - s.lat) * RAD * RADIUS > reach + 10) continue;
      f.solids ??= control(tower.y + (tower.p[0] ** 2 + tower.p[1] ** 2) / (2 * RADIUS), tower.h);
      this.pack(near, f.solids, lat, lon, reach, floor);
    }
    for (const item of landmarks?.items || []) {
      if (!item.mesh || Math.abs(item.lat - s.lat) > 0.03) continue;
      const r = item.mesh.geometry.boundingSphere.radius + item.mesh.geometry.boundingSphere.center.length(),
        dz = (s.lat - item.lat) * RAD * RADIUS,
        dx = (s.lon - item.lon) * RAD * RADIUS * Math.cos(s.lat * RAD);
      // Prepared a little early, since a large bridge takes a few milliseconds.
      if (Math.hypot(dx, dz) > r + reach + 1500) continue;
      item.soup ??= new Soup(item.mesh.geometry.attributes.position.array);
      const [x, y, z] = carry(item.lat, item.lon, s.lat, s.lon)(0, item.span ? item.span.base : world.ground(item.lat, item.lon), 0);
      if (Math.hypot(x, z) > r + reach || y + item.soup.hi[1] < floor) continue;
      near.items.push({ soup: item.soup, x, y, z, c: Math.cos(item.heading * RAD), s: Math.sin(item.heading * RAD), state: { active: true } });
    }
    const ground = nav.ground(s, world);
    if ((!s.grounded || s.wreck) && s.alt - ground < reach + hull.reach + 30) this.ground(near, reach, (p) => nav.ground(p, world));
    return near;
  }

  tiles(near, world, reach, floor) {
    for (const z of [14, 13]) {
      const n = 2 ** z,
        [u, v] = tileXY(near.lat, near.lon, z),
        d = reach / ((2 * Math.PI * RADIUS * Math.cos(near.lat * RAD)) / n);
      for (let j = Math.floor(v - d); j <= Math.floor(v + d); j++)
        for (let i = Math.floor(u - d); i <= Math.floor(u + d); i++) {
          const tile = world.tiles.get(tileKey(z, ((i % n) + n) % n, j));
          if (tile?.solids && world.visible.has(tile.key)) this.pack(near, tile.solids, tile.space.lat, tile.space.lon, reach, floor);
        }
    }
  }

  pack(near, pack, lat, lon, reach, floor) {
    if (!pack || pack.grid[4] < floor - 200) return;
    const [px, , pz] = carry(near.lat, near.lon, lat, lon)(0, 0, 0),
      place = carry(lat, lon, near.lat, near.lon),
      I = pack.items;
    pack.states ??= new Map();
    nearPrisms(pack, px, pz, reach, (index) => {
      const k = index * STRIDE,
        cx = (I[k + 4] + I[k + 6]) / 2,
        cz = (I[k + 5] + I[k + 7]) / 2,
        top = I[k + 3] + I[k + 13];
      // Over these distances the frames differ by a shift only.
      const [x, y, z] = place(cx, top, cz);
      if (y < floor) return;
      let state = pack.states.get(index);
      if (!state) pack.states.set(index, (state = { active: false, stamp: 0 }));
      // Out of reach since last time: judge it afresh.
      if (state.stamp !== near.stamp - 1) state.active = false;
      state.stamp = near.stamp;
      near.items.push({ pack, index, x: x - cx, y: y - top, z: z - cz, state });
    });
    if (pack.states.size > 4000) pack.states.clear();
  }

  // A small grid of ground heights, read between samples.
  ground(near, reach, at) {
    const n = 2 * HALF + 1,
      step = reach / HALF,
      H = this.heights,
      perLat = 1 / (RAD * RADIUS),
      perLon = perLat / Math.max(1e-6, Math.cos(near.lat * RAD));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = at({ lat: near.lat - (j - HALF) * step * perLat, lon: near.lon + (i - HALF) * step * perLon });
    near.height = (x, z) => {
      const u = Math.min(n - 1.0001, Math.max(0, x / step + HALF)),
        v = Math.min(n - 1.0001, Math.max(0, z / step + HALF)),
        i = Math.floor(u),
        j = Math.floor(v),
        a = u - i,
        b = v - j,
        k = j * n + i;
      return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + n] * (1 - a) + H[k + n + 1] * a) * b;
    };
  }
}

const circle = (r, x = 0, z = 0) => Array.from({ length: 12 }, (_, i) => [x + Math.cos((i * Math.PI) / 6) * r, z + Math.sin((i * Math.PI) / 6) * r]);
// The control tower drawn by airfield-props.js.
function control(ground, height) {
  const list = new SolidList();
  list.prism([circle(3)], ground, ground + height, { standing: true });
  list.prism([circle(5.6)], ground + height, ground + height + 7.5);
  return list.pack();
}
