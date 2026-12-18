import * as T from 'three';

// A compact collection of geographic silhouettes.  All dimensions are metres;
// the detailed meshes are intentionally built from shared primitive geometry.
const RAD = Math.PI / 180;
const specs = [
  ['Big Ben', 51.5007, -0.1246, 'clock', 96],
  ['Palace of Westminster', 51.4995, -0.1248, 'parliament', 30],
  ['London Eye', 51.5033, -0.1196, 'wheel', 135],
  ['Tower Bridge', 51.5055, -0.0754, 'bridge', 65],
  ['The Shard', 51.5045, -0.0865, 'shard', 310],
  ['Canary Wharf', 51.5054, -0.0235, 'cluster', 235],
  ['Wembley Stadium', 51.556, -0.2796, 'stadium', 52],
  ['The O2', 51.503, 0.0032, 'dome', 50],
  ['Eiffel Tower', 48.8584, 2.2945, 'eiffel', 330],
  ['Arc de Triomphe', 48.8738, 2.295, 'arch', 50],
  ['Louvre', 48.8606, 2.3376, 'louvre', 34],
  ['Notre-Dame', 48.853, 2.3499, 'church', 69],
  ['Statue of Liberty', 40.6892, -74.0445, 'statue', 93],
  ['Empire State Building', 40.7484, -73.9857, 'spire', 443],
  ['One World Trade Center', 40.7127, -74.0134, 'spire', 541],
  ['Brooklyn Bridge', 40.7061, -73.9969, 'bridge', 84],
  ['Burj Khalifa', 25.1972, 55.2744, 'spire', 828],
  ['Burj Al Arab', 25.1412, 55.1853, 'sail', 321],
  ['Palm Jumeirah', 25.1124, 55.139, 'palm', 35],
  ['Museum of the Future', 25.219, 55.282, 'museum', 77],
  ['Tokyo Tower', 35.6586, 139.7454, 'lattice', 333],
  ['Tokyo Skytree', 35.7101, 139.8107, 'spire', 634],
  ['Tokyo Station', 35.6812, 139.7671, 'station', 30],
  ['Rainbow Bridge', 35.6366, 139.7638, 'bridge', 126],
  ['Sydney Opera House', -33.8568, 151.2153, 'opera', 65],
  ['Sydney Harbour Bridge', -33.8523, 151.2108, 'archbridge', 134],
  ['Sydney Tower', -33.8705, 151.2089, 'spire', 309],
];

export class Landmarks {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.items = [];
    this.tmp = new T.Vector3();
    this.m = {
      stone: new T.MeshLambertMaterial({ color: 0xd8d0bb }),
      pale: new T.MeshLambertMaterial({ color: 0xe6dfd0 }),
      dark: new T.MeshLambertMaterial({ color: 0x39434a }),
      glass: new T.MeshLambertMaterial({ color: 0x4b8294, emissive: 0x10232b }),
      red: new T.MeshLambertMaterial({ color: 0xc84335 }),
      gold: new T.MeshLambertMaterial({ color: 0xc5a256 }),
      green: new T.MeshLambertMaterial({ color: 0x496b55 }),
      water: new T.MeshLambertMaterial({ color: 0x478d9b }),
      copper: new T.MeshLambertMaterial({ color: 0x628e87 }),
    };
    const exclusions = [];
    for (const [name, lat, lon, type, height] of specs) {
      const radius = Math.max(190, height * 0.55);
      exclusions.push({ lat, lon, radius });
      const g = this.make(type, height);
      g.name = name;
      g.userData.landmark = name;
      g.visible = false;
      scene.add(g);
      this.items.push({ g, lat, lon, radius });
    }
    world.setExclusions(exclusions);
  }
  box(g, x, y, z, sx, sy, sz, mat) {
    const o = new T.Mesh(new T.BoxGeometry(sx, sy, sz), mat);
    o.position.set(x, y, z);
    g.add(o);
    return o;
  }
  cyl(g, x, y, z, rt, rb, h, mat, n = 8) {
    const o = new T.Mesh(new T.CylinderGeometry(rt, rb, h, n), mat);
    o.position.set(x, y, z);
    g.add(o);
    return o;
  }
  sphere(g, x, y, z, r, mat) {
    const o = new T.Mesh(new T.SphereGeometry(r, 10, 7), mat);
    o.position.set(x, y, z);
    g.add(o);
    return o;
  }
  beam(g, a, b, r, mat) {
    const d = new T.Vector3().subVectors(b, a),
      o = new T.Mesh(new T.CylinderGeometry(r, r, d.length(), 5), mat);
    o.position.copy(a).add(b).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    g.add(o);
  }
  make(type, h) {
    const g = new T.Group(),
      m = this.m;
    const tower = (w, top, mat = m.glass) => {
      this.box(g, 0, h * 0.28, 0, w, h * 0.56, w, mat);
      this.box(g, 0, h * 0.62, 0, w * 0.78, h * 0.12, w * 0.78, mat);
      this.cyl(g, 0, h * 0.84, 0, w * 0.38, w * 0.72, h * 0.32, mat, 4);
      this.cyl(g, 0, h * 0.98, 0, 0, w * 0.28, h * 0.18, mat, 4);
    };
    if (type === 'spire') {
      tower(Math.max(18, h * 0.09));
      for (let i = 0; i < 5; i++)
        this.box(
          g,
          0,
          h * (0.15 + i * 0.13),
          0,
          h * (0.12 - i * 0.014),
          h * 0.014,
          h * (0.12 - i * 0.014),
          m.dark,
        );
    } else if (type === 'shard') {
      for (let i = 0; i < 7; i++) {
        let y = h * (0.1 + i * 0.112),
          w = h * (0.24 - i * 0.031);
        this.cyl(g, 0, y, 0, w * 0.5, w * 0.64, h * 0.14, m.glass, 4);
      }
      this.cyl(g, 0, h * 0.91, 0, 0, h * 0.07, h * 0.25, m.pale, 4);
    } else if (type === 'clock') {
      this.box(g, 0, h * 0.38, 0, 15, h * 0.72, 15, m.pale);
      this.box(g, 0, h * 0.73, 0, 18, 17, 18, m.gold);
      this.cyl(g, 0, h * 0.84, 0, 7, 10, 24, m.gold, 4);
      for (let y of [0.76, 0.87]) {
        let c = new T.Mesh(new T.CylinderGeometry(5, 5, 1, 16), m.pale);
        c.rotation.x = Math.PI / 2;
        c.position.set(0, h * y, 8);
        g.add(c);
        this.box(g, 0, h * y, 8.6, 0.7, 3, 0.5, m.dark);
      }
      this.cyl(g, 0, h * 0.98, 0, 0, 4, 14, m.gold, 4);
    } else if (type === 'parliament' || type === 'louvre' || type === 'station') {
      const length = type === 'louvre' ? 150 : 220,
        w = type === 'station' ? 55 : 46;
      this.box(g, 0, h * 0.45, 0, length, h * 0.9, w, m.pale);
      for (let x = -length * 0.42; x <= length * 0.42; x += length * 0.14) {
        this.box(g, x, h * 0.53, 0, 9, h * 0.8, w * 1.15, m.stone);
        if (type === 'parliament') this.cyl(g, x, h * 0.98, 0, 2, 6, 14, m.gold, 4);
      }
      if (type === 'louvre') {
        const c = new T.Mesh(new T.ConeGeometry(28, 35, 4), m.glass);
        c.position.set(0, h + 16, 0);
        g.add(c);
      }
      if (type === 'station') this.box(g, 0, h * 0.92, 0, length * 0.88, 8, w * 1.25, m.red);
    } else if (type === 'wheel') {
      let R = h * 0.44,
        y = h * 0.53;
      let ring = new T.Mesh(new T.TorusGeometry(R, 2.2, 6, 48), m.dark);
      ring.position.y = y;
      g.add(ring);
      this.cyl(g, 0, y, 0, 3, 3, 8, m.gold, 8);
      for (let i = 0; i < 24; i++) {
        let a = (i * Math.PI) / 12,
          p = new T.Vector3(Math.cos(a) * R, y + Math.sin(a) * R, 0);
        this.beam(g, new T.Vector3(0, y, 0), p, 0.55, m.pale);
        this.sphere(g, p.x, p.y, 0, 2.7, m.glass);
      }
      this.beam(g, new T.Vector3(-20, 0, 0), new T.Vector3(0, y, 0), 2, m.dark);
      this.beam(g, new T.Vector3(20, 0, 0), new T.Vector3(0, y, 0), 2, m.dark);
    } else if (type === 'bridge' || type === 'archbridge') {
      let span = type === 'bridge' ? 260 : 500,
        towerH = h * 0.78;
      this.box(g, 0, 8, 0, span, 5, 18, m.dark);
      for (let x of [-span * 0.32, span * 0.32]) {
        this.box(g, x, towerH * 0.5, 0, 24, towerH, 25, m.stone);
        this.box(g, x, towerH * 0.52, 0, 31, 7, 32, m.pale);
      }
      if (type === 'archbridge') {
        for (let i = 0; i <= 12; i++) {
          let x = -span * 0.46 + (i * span * 0.92) / 12,
            y = 18 + Math.sin((i * Math.PI) / 12) * h * 0.76;
          this.beam(g, new T.Vector3(x, 5, 0), new T.Vector3(x, y, 0), 3, m.dark);
        }
      } else {
        this.beam(
          g,
          new T.Vector3(-span * 0.32, towerH, 0),
          new T.Vector3(span * 0.32, towerH, 0),
          1.5,
          m.dark,
        );
        for (let i = 0; i < 18; i++) {
          let x = -span * 0.45 + (i * span * 0.9) / 17;
          this.beam(
            g,
            new T.Vector3(x, 10, 0),
            new T.Vector3(x, towerH * (0.75 + Math.abs(x / span) * 0.25), 0),
            0.6,
            m.dark,
          );
        }
      }
    } else if (type === 'eiffel' || type === 'lattice') {
      let r = h * 0.31;
      for (let a = 0; a < 4; a++) {
        let q = (a * Math.PI) / 2;
        this.beam(
          g,
          new T.Vector3(Math.cos(q) * r, 0, Math.sin(q) * r),
          new T.Vector3(Math.cos(q) * r * 0.18, h, Math.sin(q) * r * 0.18),
          Math.max(1, h * 0.009),
          m.dark,
        );
      }
      for (let y of [0.28, 0.52, 0.76]) {
        let rr = r * (1 - y * 0.85);
        this.box(g, 0, h * y, 0, rr * 2, 5, rr * 2, m.red);
        for (let a = 0; a < 4; a++) {
          let q = (a * Math.PI) / 2;
          this.beam(
            g,
            new T.Vector3(Math.cos(q) * r * (1 - y), h * y, Math.sin(q) * r * (1 - y)),
            new T.Vector3(
              Math.cos(q) * r * (1 - (y + 0.12)),
              h * (y + 0.12),
              Math.sin(q) * r * (1 - (y + 0.12)),
            ),
            1,
            m.dark,
          );
        }
      }
      this.cyl(g, 0, h * 0.95, 0, 0, 5, h * 0.12, m.dark, 4);
    } else if (type === 'arch') {
      this.box(g, 0, h * 0.5, 0, 55, h, 45, m.stone);
      this.box(g, 0, h * 0.38, 0, 23, h * 0.68, 50, m.dark);
      this.box(g, 0, h * 0.38, 0, 12, h * 0.68, 53, m.stone);
      this.box(g, 0, h * 0.92, 0, 65, 8, 55, m.pale);
    } else if (type === 'church') {
      this.box(g, 0, h * 0.35, 0, 105, h * 0.7, 42, m.stone);
      this.cyl(g, 0, h * 0.85, 0, 15, 22, 24, m.copper, 8);
      for (let x of [-39, 39]) {
        this.cyl(g, x, h * 0.78, 0, 9, 12, 43, m.stone, 4);
        this.cyl(g, x, h * 1.04, 0, 0, 10, 18, m.pale, 4);
      }
      this.cyl(g, 0, h * 1.04, 0, 0, 4, 24, m.gold, 4);
      this.box(g, 0, h * 0.78, 22, 36, 32, 3, m.dark);
    } else if (type === 'stadium' || type === 'dome') {
      let rx = type === 'stadium' ? 155 : 100,
        rz = type === 'stadium' ? 115 : 100;
      const geo = new T.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      geo.scale(rx, h, rz);
      const o = new T.Mesh(geo, type === 'dome' ? m.pale : m.dark);
      o.position.y = 4;
      g.add(o);
      this.cyl(g, 0, 8, 0, rx, rx, 8, m.red, 24);
      if (type === 'stadium') this.cyl(g, 0, 16, 0, rx * 0.66, rx * 0.72, 5, m.green, 24);
    } else if (type === 'sail') {
      this.cyl(g, 0, h * 0.4, 0, 39, 52, h * 0.8, m.pale, 8);
      this.beam(g, new T.Vector3(-35, 0, 0), new T.Vector3(15, h, 0), 5, m.pale);
      this.beam(g, new T.Vector3(35, 0, 0), new T.Vector3(15, h, 0), 5, m.pale);
      this.box(g, 0, h * 0.43, 0, 60, h * 0.45, 24, m.glass);
    } else if (type === 'palm') {
      this.cyl(g, 0, 5, 0, 235, 235, 8, m.water, 32);
      this.cyl(g, 0, 10, 0, 120, 120, 8, m.stone, 32);
      for (let a = 0; a < 16; a++) {
        let q = (a * Math.PI) / 8;
        let b = this.box(g, Math.cos(q) * 165, 12, Math.sin(q) * 165, 105, 5, 24, m.green);
        b.rotation.y = -q;
      }
    } else if (type === 'museum') {
      const tor = new T.Mesh(new T.TorusGeometry(39, 9, 8, 32), m.copper);
      tor.scale.set(1, 0.78, 1.2);
      tor.rotation.z = 0.1;
      tor.position.y = h * 0.62;
      g.add(tor);
      const inner = new T.Mesh(new T.TorusGeometry(39, 2, 5, 32), m.gold);
      inner.scale.copy(tor.scale);
      inner.rotation.z = 0.1;
      inner.position.y = h * 0.62;
      g.add(inner);
      this.cyl(g, 0, 8, 0, 47, 47, 16, m.pale, 16);
      for (let i = 0; i < 4; i++) {
        let o = this.box(g, 0, 19 + i * 7, 0, 93 - i * 13, 2, 9, m.dark);
        o.rotation.y = i * 0.3;
      }
    } else if (type === 'statue') {
      this.cyl(g, 0, 12, 0, 16, 20, 24, m.stone, 4);
      this.cyl(g, 0, 34, 0, 8, 13, 22, m.gold, 8);
      this.box(g, 0, 58, 0, 12, 29, 10, m.gold);
      this.sphere(g, 0, 77, 0, 7, m.gold);
      this.beam(g, new T.Vector3(0, 62, 0), new T.Vector3(12, 82, 0), 2, m.gold);
      this.cyl(g, 12, 87, 0, 0, 2, 18, m.gold, 5);
    } else if (type === 'opera') {
      this.box(g, 0, 5, 0, 120, 10, 90, m.pale);
      for (let i = 0; i < 3; i++) {
        let o = new T.Mesh(
          new T.SphereGeometry(1, 20, 10, 0, Math.PI, 0, Math.PI / 2),
          i === 1 ? m.pale : m.stone,
        );
        o.scale.set(45 - i * 8, 25 + i * 4, 48);
        o.position.set(-30 + i * 30, 20 + i * 5, 0);
        g.add(o);
      }
    } else if (type === 'cluster') {
      for (let i = 0; i < 7; i++) {
        let x = ((i * 47) % 130) - 65,
          z = ((i * 71) % 110) - 55,
          ht = h * (0.45 + ((i * 31) % 50) / 100),
          w = 17 + (i % 2) * 7;
        this.box(g, x, ht * 0.28, z, w, ht * 0.56, w, m.glass);
        this.box(g, x, ht * 0.62, z, w * 0.78, ht * 0.12, w * 0.78, m.dark);
        this.cyl(g, x, ht * 0.84, z, w * 0.38, w * 0.72, ht * 0.32, m.glass, 4);
        this.cyl(g, x, ht * 0.98, z, 0, w * 0.28, ht * 0.18, m.gold, 4);
      }
    }
    // The tail of each model contains fine structural pieces.  LOD hides those
    // meshes at low settings while preserving each landmark's primary outline.
    let meshIndex = 0;
    g.traverse((o) => {
      if (o.isMesh) o.userData.detailIndex = meshIndex++;
    });
    g.userData.meshCount = meshIndex;
    return g;
  }
  update(frame, dt = 0) {
    const q = frame.quality ?? 1;
    for (const { g, lat, lon, radius } of this.items) {
      const p = frame.project(lat, lon, this.world.ground(lat, lon), this.tmp);
      const d2 = p.x * p.x + p.z * p.z;
      const visible = d2 < Math.pow(Math.max(45000, radius * 5), 2);
      g.visible = visible;
      if (!visible) continue;
      g.position.copy(p);
      g.position.y += 0.3;
      const dist = Math.sqrt(d2),
        quality = dist > 18000 ? 0 : dist > 7000 ? Math.min(1, q) : q,
        cutoff = g.userData.meshCount * (quality === 0 ? 0.42 : quality === 1 ? 0.72 : 1);
      g.traverse((o) => {
        if (o.isMesh) o.visible = o.userData.detailIndex < cutoff;
      });
    }
  }
  dispose() {
    for (const { g } of this.items) {
      this.scene.remove(g);
      g.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
    }
    for (const mat of Object.values(this.m)) mat.dispose();
    this.items.length = 0;
  }
}
