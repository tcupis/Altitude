import * as T from 'three';
import { runways } from './airport.js';
export const DEG = Math.PI / 180,
  R = 6371000,
  NM = 1852;
export const clamp = (a, min, max) => Math.max(min, Math.min(max, a));
export const wrap = (a) => ((a % 360) + 360) % 360;
export const angle = (a) => wrap(a + 180) - 180;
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
export function leg(s, t) {
  const d = (t.lon - s.lon) * DEG,
    a = s.lat * DEG,
    b = t.lat * DEG;
  const x = Math.cos(b) * Math.sin(d),
    y = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d);
  return {
    heading: wrap(Math.atan2(x, y) / DEG),
    distance:
      R * Math.atan2(Math.hypot(x, y), Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(d)),
  };
}
export function offset(p, heading, m) {
  const d = m / R,
    h = heading * DEG,
    l = p.lat * DEG;
  const a = Math.asin(Math.sin(l) * Math.cos(d) + Math.cos(l) * Math.sin(d) * Math.cos(h));
  return {
    lat: a / DEG,
    lon: angle(
      p.lon +
        Math.atan2(Math.sin(h) * Math.sin(d) * Math.cos(l), Math.cos(d) - Math.sin(l) * Math.sin(a)) / DEG,
    ),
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
export class Navigation {
  constructor(scene) {
    this.route = [];
    this.dest = runways.find((r) => r.id === '27L');
    this.strips = new T.Group();
    scene.add(this.strips);
    this.bins = new Map();
    this.airports = new Map();
    this.last = null;
    this.visible = [];
    this.mat = new T.MeshBasicMaterial({ color: 0x33383d });
    this.white = new T.MeshBasicMaterial({ color: 0xdce7eb });
    this.shape = new T.BoxGeometry(1, 1, 1);
    fetch(new URL('runways.json', import.meta.url))
      .then((r) => r.json())
      .then((data) => {
        for (const [airport, name, end, lat, lon, la, lo, width, lit, alt] of data) {
          const point = { lat, lon },
            other = { lat: la, lon: lo },
            to = leg(point, other);
          if (to.distance < 300 || to.distance > 6500) continue;
          const runway = {
            ...point,
            id: airport + ' ' + name,
            airport,
            end,
            alt,
            width: clamp(width, 9, 85),
            lit,
            length: to.distance,
            heading: to.heading,
          };
          const k = code(Math.floor(lat), Math.floor(lon));
          if (!this.bins.has(k)) this.bins.set(k, []);
          this.bins.get(k).push(runway);
          if (!this.airports.has(airport) || this.airports.get(airport).length < runway.length)
            this.airports.set(airport, runway);
        }
        this.last = null;
      })
      .catch(() => {
        this.offline = true;
      });
  }
  setApproach(id) {
    this.dest = runways.find((r) => r.id === id) || this.airports.get(id) || this.dest;
  }
  solve(s) {
    const t = s.approach ? this.dest : this.route[0] || this.dest;
    if (s.ap && s.nav && !s.approach && t !== this.activeLeg) {
      this.activeLeg = t;
      if (t.level) {
        s.targetAlt = t.level;
        s.altHold = true;
      }
      if (t.speed) {
        s.targetSpeed = t.speed;
        s.autothrottle = true;
      }
    }
    if (!s.ap || !s.nav) this.activeLeg = null;
    const nav = leg(s, t),
      d = leg(s, this.dest);
    if (nav.distance < Math.max(320, s.groundSpeed * 3) && this.route.length && !s.approach) this.route.shift();
    const reciprocal = runways.find(
      (r) =>
        !this.dest.airport &&
        r.id.slice(0, 2) !== this.dest.id.slice(0, 2) &&
        r.id.at(-1) !== this.dest.id.at(-1),
    );
    const course = reciprocal ? leg(this.dest, reciprocal).heading : this.dest.heading;
    const err = angle(d.heading - course) * DEG;
    const along = d.distance * Math.cos(err),
      cross = d.distance * Math.sin(err);
    this.info = {
      ...nav,
      name: t.id,
      along,
      cross,
      target: this.dest.id,
      glide: (this.dest.height ?? this.dest.alt ?? 25) + Math.max(0, 15 + along * 0.05241),
    };
    const heading =
      along < 0 ? course : wrap(course + clamp(Math.atan2(cross, Math.max(350, along * 0.32)) / DEG, -32, 32));
    return { navHeading: s.approach ? heading : nav.heading, approachAlt: this.info.glide / 0.3048 };
  }
  update(frame, world) {
    if (!this.last || leg(this.last, frame).distance > 3500) {
      this.last = { lat: frame.lat, lon: frame.lon };
      this.strips.clear();
      this.visible = [];
      const n = Math.ceil(1 / Math.max(0.04, Math.cos(frame.lat * DEG)));
      for (let j = -1; j <= 1; j++)
        for (let k = -n; k <= n; k++) {
          const list = this.bins.get(code(Math.floor(frame.lat) + j, Math.floor(angle(frame.lon + k)))) || [];
          for (const r of list) {
            if (leg(r, frame).distance > 36000) continue;
            const g = new T.Group();
            g.rotation.y = -r.heading * DEG;
            const part = (x, y, z, w, h, l, mat) => {
              const m = new T.Mesh(this.shape, mat);
              m.scale.set(w, h, l);
              m.position.set(x, y, z);
              g.add(m);
            };
            part(0, -0.65, -r.length / 2, r.width, 1.3, r.length, this.mat);
            for (let i = 25; i < r.length; i += 85) part(0, 0.04, -i, 1.4, 0.08, 30, this.white);
            for (let i = -1; i <= 1; i += 2)
              part(i * r.width * 0.46, 0.03, -r.length / 2, 0.6, 0.05, r.length, this.white);
            this.strips.add(g);
            this.visible.push({ g, r });
          }
        }
    }
    for (const { r, g } of this.visible) {
      const mid = offset(r, r.heading, r.length / 2);
      r.height = world.ground(mid.lat, mid.lon) + 0.45;
      frame.project(r.lat, r.lon, r.height, g.position);
    }
  }
  ground(s, world) {
    for (const { r } of this.visible) {
      const p = leg(r, s),
        theta = (p.heading - r.heading) * DEG,
        z = p.distance * Math.cos(theta);
      if (z > 0 && z < r.length && Math.abs(p.distance * Math.sin(theta)) < r.width / 2) return r.height;
    }
    return world.ground(s.lat, s.lon);
  }
}
