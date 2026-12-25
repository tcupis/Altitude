import * as T from 'three';
import { angle, clamp, DEG, R } from './navigation.js';
// Stand exits, taxiway B, Link 53, N10 and southern S/S11 to runway 09R.
// Centreline points in the same metre grid as airport-layout.js.
const routes = {
  a380: [
    [-1713, 15.3],
    [-1737, 15.3],
    [-1754, 11],
    [-1766, 0],
    [-1771, -19],
    [-1769, -310],
    [-1773, -331],
    [-1784, -345],
    [-1804, -355],
    [-1813, -355],
    [-1830, -361],
    [-1842, -374],
    [-1849, -394],
    [-1847, -606],
    [-1841, -629],
    [-1829, -641],
    [-1808, -647],
    [-1700, -646],
  ],
  c172: [
    [-795, -915],
    [-789, -915],
    [-779, -910],
    [-774, -900],
    [-774, -846],
    [-779, -830],
    [-792, -821],
    [-1052, -822],
    [-1130, -802],
    [-1255, -803],
    [-1275, -807],
    [-1424, -893],
    [-1440, -899],
    [-1895, -902],
    [-1942, -894],
    [-1980, -875],
    [-2006, -850],
    [-2025, -822],
    [-2041, -775],
    [-2044, -708],
    [-2038, -672],
    [-2023, -656],
    [-1990, -648],
    [-1890, -647],
  ],
};
routes.f16 = routes.c172; // from the maintenance base on the south side
const lat0 = 51.4706,
  lon0 = -0.458,
  k = DEG * R,
  kx = k * Math.cos(lat0 * DEG);
export class TaxiGuide {
  constructor(root) {
    this.root = root;
    this.auto = false;
    this.index = 0;
    const geo = new T.ShapeGeometry(
      new T.Shape(
        [
          [-2, -1.4],
          [0, 0],
          [2, -1.4],
          [2, -0.4],
          [0, 1],
          [-2, -0.4],
        ].map((p) => new T.Vector2(...p)),
      ),
    );
    geo.rotateX(-Math.PI / 2);
    this.line = new T.InstancedMesh(
      geo,
      new T.MeshBasicMaterial({ color: 0x49e5ff, side: T.DoubleSide, transparent: true, opacity: 0.85 }),
      240,
    );
    this.line.frustumCulled = false;
    this.line.visible = false;
    root.add(this.line);
  }
  // `way` is a route at another airport: { path, frame, heading, course, root, height }.
  begin(type, way) {
    this.way = way || null;
    (way?.root || this.root).add(this.line);
    this.turn = way?.heading || 0;
    this.course = way?.course ?? 90;
    this.index = 1;
    this.auto = false;
    this.ahead = type === 'a380' ? 2 : 1;
    this.path = [];
    const pts = way?.path || routes[type];
    for (let i = 1; i < pts.length; i++) {
      const [x, z] = pts[i - 1],
        dx = pts[i][0] - x,
        dz = pts[i][1] - z,
        n = Math.ceil(Math.hypot(dx, dz) / 10);
      for (let j = 0; j < n; j++) this.path.push([x + (dx * j) / n, z + (dz * j) / n, Math.atan2(dx, dz)]);
    }
    this.path.push([...pts.at(-1), (this.course - this.turn) * DEG]);
    this.remaining = this.path.length * 10;
  }
  steer(s, c, guide) {
    const [x, z] = this.way ? this.way.frame.to(s.lat, s.lon) : [(s.lon - lon0) * kx, (s.lat - lat0) * k],
      p = this.path;
    const distance = (i) => Math.hypot(p[i][0] - x, p[i][1] - z);
    while (
      this.index < p.length - 1 &&
      (distance(this.index) < 7 || distance(this.index + 1) < distance(this.index))
    )
      this.index++;
    const pos = p[this.index];
    this.remaining = Math.round((p.length - this.index - 1) * 10 + distance(this.index));
    if (!guide || Math.abs(c.yaw) + Math.abs(c.roll) > 0.25 || c.brake || s.brake) this.auto = false;
    if (this.auto) {
      const i = Math.min(p.length - 1, this.index + this.ahead),
        to = p[i];
      const turn = angle(Math.atan2(to[0] - x, to[1] - z) / DEG + this.turn - s.heading);
      const target = this.remaining < 20 ? 0 : Math.abs(turn) > 12 ? 6 : this.way && this.remaining > 150 && Math.abs(turn) < 4 ? 18 : 11;
      c.yaw = clamp(turn * 0.055, -1, 1);
      c.throttle = clamp((target - s.groundSpeed) * 0.11 + 0.04, 0, 0.38);
      c.brake = clamp((s.groundSpeed - target) * 0.42, 0, 1);
      if (!target && s.groundSpeed < 0.8) {
        this.auto = false;
        return true;
      }
    }
    return distance(p.length - 1) < 24 && Math.abs(angle(s.heading - this.course)) < 17 && !this.auto;
  }
  draw(visible) {
    this.line.visible = visible;
    if (!visible || (this.drawn === this.index && this.lastPath === this.path)) return;
    this.drawn = this.index;
    this.lastPath = this.path;
    const m = new T.Matrix4();
    let count = 0;
    for (let i = this.index; i < this.path.length && count < 240; i++) {
      const [x, n, h] = this.path[i];
      m.makeRotationY(-h);
      m.setPosition(x, (this.way ? this.way.height(x, n) + 0.45 : 0.68) - (x * x + n * n) / (2 * R), -n);
      this.line.setMatrixAt(count++, m);
    }
    this.line.count = count;
    this.line.instanceMatrix.needsUpdate = true;
  }
}
