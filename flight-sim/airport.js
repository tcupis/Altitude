import * as THREE from 'three';
import { estate, aprons, taxiways, gates as osmGates, buildings } from './airport-layout.js';
import { RADIUS, RAD, seededRandom } from './geo/geodesy.js';

// Local tangent plane, +x east and -z north. Every surface and instance compensates
// for the curvature of the 25 m AMSL airport surface.
const AIRPORT = { lat: 51.4706, lon: -0.458 };
const SCALE_LAT = RADIUS * RAD;
const SCALE_LON = SCALE_LAT * Math.cos(AIRPORT.lat * RAD);
const ll = (east, north) => ({ lat: AIRPORT.lat + north / SCALE_LAT, lon: AIRPORT.lon + east / SCALE_LON });
const en = (p) => [(p.lon - AIRPORT.lon) * SCALE_LON, (p.lat - AIRPORT.lat) * SCALE_LAT];
const altitude = (e, n) => -(e * e + n * n) / (2 * RADIUS);

export const runways = [
  { id: '09L', lat: 51.4774972, lon: -0.4893833, heading: 90, length: 3901 },
  { id: '27R', lat: 51.477681, lon: -0.433227, heading: 270, length: 3901 },
  { id: '09R', lat: 51.4647667, lon: -0.4868111, heading: 90, length: 3658 },
  { id: '27L', lat: 51.464957, lon: -0.434048, heading: 270, length: 3658 },
];
export const gates = {
  a380: { ...ll(-1713, 15.3), heading: 270 },
  c172: { ...ll(-795, -915), heading: 90 },
};

const runwayDefs = [0, 2].map((i) => {
  const start = en(runways[i]),
    end = en(runways[i + 1]);
  const de = end[0] - start[0],
    dn = end[1] - start[1],
    length = Math.hypot(de, dn);
  return { start, end, length, angle: Math.atan2(dn, de), ids: [runways[i].id, runways[i + 1].id] };
});
const runwayPoint = (r, x, y = 0) => [
  r.start[0] + x * Math.cos(r.angle) - y * Math.sin(r.angle),
  r.start[1] + x * Math.sin(r.angle) + y * Math.cos(r.angle),
];
const runwayDistance = (r, e, n) => {
  const x = e - r.start[0],
    y = n - r.start[1];
  return [x * Math.cos(r.angle) + y * Math.sin(r.angle), -x * Math.sin(r.angle) + y * Math.cos(r.angle)];
};
const isRunway = (e, n) =>
  runwayDefs.some((r) => {
    const [x, y] = runwayDistance(r, e, n);
    return x > -8 && x < r.length + 8 && Math.abs(y) < 26;
  });

const material = (color, roughness = 0.85, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, ...extra });
const bounds = { west: -2700, east: 2650, south: -1730, north: 1250 };
const tint = new THREE.Color();
const position = (e, n, h) => new THREE.Vector3(e, altitude(e, n) + h, -n);
const qc = new THREE.Quaternion();
const axisY = new THREE.Vector3(0, 1, 0);
const axisX = new THREE.Vector3(1, 0, 0);
const axisZ = new THREE.Vector3(0, 0, 1);

function planeGeometry(width, depth, centerE, centerN, height, angle = 0) {
  const geometry = new THREE.PlaneGeometry(width, depth, Math.ceil(width / 100), Math.ceil(depth / 100));
  geometry.rotateX(-Math.PI / 2);
  geometry.rotateY(angle);
  geometry.translate(centerE, 0, -centerN);
  const vertices = geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++)
    vertices.setY(i, height + altitude(vertices.getX(i), -vertices.getZ(i)));
  geometry.computeVertexNormals();
  return geometry;
}
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}
function texture(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function drawPaths(ctx, paths, closed = false) {
  ctx.beginPath();
  for (const path of paths) {
    if (!path.length) continue;
    ctx.moveTo(path[0][0], path[0][1]);
    for (let i = 1; i < path.length; i++) ctx.lineTo(path[i][0], path[i][1]);
    if (closed) ctx.closePath();
  }
}
function taxiWidth(ref) {
  if (!ref) return 17;
  if (ref.startsWith('Link')) return 24;
  if (/^[A-Z]$/.test(ref)) return 30;
  return 26;
}
function noise(ctx, w, h, amplitude, seed) {
  const p = ctx.getImageData(0, 0, w, h),
    d = p.data,
    random = seededRandom(seed);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const k = (random() - 0.5) * amplitude;
    d[i] += k;
    d[i + 1] += k;
    d[i + 2] += k;
  }
  ctx.putImageData(p, 0, 0);
}
function aerodromeTexture() {
  const [c, ctx] = canvas(4096, 2048);
  const sx = c.width / (bounds.east - bounds.west),
    sy = c.height / (bounds.north - bounds.south);
  ctx.setTransform(sx, 0, 0, -sy, -bounds.west * sx, bounds.north * sy);
  // Paint the actual aerodrome boundary and turf infields, keeping the adjacent terrain visible.
  for (const p of estate) {
    drawPaths(ctx, [p], true);
    ctx.fillStyle = '#667c46';
    ctx.fill();
  }
  for (const p of aprons) {
    drawPaths(ctx, [p], true);
    ctx.fillStyle = '#a5a5a0';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = '#91938f';
    ctx.lineWidth = 0.25;
    ctx.beginPath();
    for (let x = -2700; x < 2700; x += 8) {
      ctx.moveTo(x, -1800);
      ctx.lineTo(x, 1300);
    }
    for (let y = -1800; y < 1300; y += 8) {
      ctx.moveTo(-2700, y);
      ctx.lineTo(2700, y);
    }
    ctx.stroke();
    ctx.restore();
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // The reserved B36 stand has a paved lead-in to its adjacent parallel taxi track.
  drawPaths(ctx, [
    [
      [-1680, 15.3],
      [-1778, 15.3],
    ],
  ]);
  ctx.lineWidth = 32;
  ctx.strokeStyle = '#a5a5a0';
  ctx.stroke();
  // Wide shoulders follow the mapped centerline, with rounded junctions.
  for (const [ref, p] of taxiways) {
    drawPaths(ctx, [p]);
    ctx.lineWidth = taxiWidth(ref) + 8;
    ctx.strokeStyle = '#858783';
    ctx.stroke();
  }
  for (const [ref, p] of taxiways) {
    drawPaths(ctx, [p]);
    ctx.lineWidth = taxiWidth(ref);
    ctx.strokeStyle = '#54585a';
    ctx.stroke();
  }
  noise(ctx, c.width, c.height, 21, 374);
  return texture(c);
}
function runwayTexture(r) {
  const [c, ctx] = canvas(4096, 128),
    w = 50,
    l = r.length;
  ctx.setTransform(c.width / l, 0, 0, c.height / w, 0, 0);
  ctx.fillStyle = '#3e4246';
  ctx.fillRect(0, 0, l, w);
  const random = seededRandom(75);
  for (let x = 0; x < l; x += 70) {
    ctx.fillStyle = x % 140 === 0 ? '#3a3e41' : '#424649';
    ctx.fillRect(x, 0, 1.1, w);
  }
  // Rubber deposits in the touchdown zones and along the main gear tracks.
  for (const s of [1, -1])
    for (let i = 0; i < 1300; i++) {
      const x = (s === 1 ? 0 : l) + s * (120 + Math.pow(random(), 1.5) * 1050);
      const y = w / 2 + (random() < 0.5 ? -1 : 1) * (3 + random() * 7);
      ctx.fillStyle = 'rgba(16,17,20,' + random() * 0.13 + ')';
      ctx.fillRect(Math.min(x, x + s * random() * 115), y, 8 + random() * 75, 0.2 + random() * 0.25);
    }
  noise(ctx, c.width, c.height, 18, 179);
  ctx.fillStyle = '#e5e3da';
  ctx.fillRect(0, 1.2, l, 0.7);
  ctx.fillRect(0, w - 1.9, l, 0.7);
  for (let x = 175; x < l - 175; x += 60) ctx.fillRect(x, w / 2 - 0.45, 30, 0.9);
  // Draw each threshold in the pilot's direction. The reciprocal's markings are rotated.
  for (let i = 0; i < 2; i++) {
    ctx.save();
    if (i) {
      ctx.translate(l, w);
      ctx.rotate(Math.PI);
    }
    const designation = r.ids[i];
    ctx.fillRect(1, 1.1, 1.1, w - 2.2);
    for (let j = 0; j < 12; j++) ctx.fillRect(7, 3.0 + (j % 6) * 3.05 + (j >= 6 ? 25 : 0), 28, 1.45);
    ctx.save();
    ctx.translate(90, w / 2);
    ctx.rotate(Math.PI / 2);
    ctx.font = 'bold 15px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(designation.slice(0, 2), 0, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(125, w / 2);
    ctx.rotate(Math.PI / 2);
    ctx.font = 'bold 14px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(designation[2], 0, 0);
    ctx.restore();
    for (const z of [8.2, w - 12.7]) ctx.fillRect(300, z, 45, 4.5);
    for (const x of [150, 450, 600, 750, 900])
      for (let j = 0; j < (x === 150 ? 3 : x === 450 ? 2 : 1); j++) {
        ctx.fillRect(x, 6.5 + j * 2.6, 23, 1.4);
        ctx.fillRect(x, w - 7.9 - j * 2.6, 23, 1.4);
      }
    ctx.restore();
  }
  return texture(c);
}

class SurfaceBatch {
  constructor(material) {
    this.material = material;
    this.p = [];
    this.c = [];
  }
  tri(a, b, c, color) {
    tint.set(color);
    for (const v of [a, b, c]) {
      this.p.push(...v);
      this.c.push(tint.r, tint.g, tint.b);
    }
  }
  quad(a, b, c, d, color) {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }
  surface(e, n, h) {
    return [e, altitude(e, n) + h, -n];
  }
  line(a, b, width, height, color) {
    const de = b[0] - a[0],
      dn = b[1] - a[1],
      len = Math.hypot(de, dn);
    if (len < 0.02) return;
    const x = ((-dn / len) * width) / 2,
      y = ((de / len) * width) / 2;
    this.quad(
      this.surface(a[0] + x, a[1] + y, height),
      this.surface(a[0] - x, a[1] - y, height),
      this.surface(b[0] - x, b[1] - y, height),
      this.surface(b[0] + x, b[1] + y, height),
      color,
    );
  }
  finish(root, name) {
    if (!this.p.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.name = name;
    root.add(mesh);
  }
}
class Instances {
  constructor(root) {
    this.root = root;
    this.groups = new Map();
    this.matrix = new THREE.Matrix4();
  }
  add(geo, mat, e, n, h, sx, sy, sz, angle = 0, rotX = 0, rotZ = 0) {
    let group = this.groups.get(mat);
    if (!group) this.groups.set(mat, (group = new Map()));
    let list = group.get(geo);
    if (!list) group.set(geo, (list = []));
    qc.setFromAxisAngle(axisY, angle);
    if (rotX) qc.multiply(new THREE.Quaternion().setFromAxisAngle(axisX, rotX));
    if (rotZ) qc.multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, rotZ));
    this.matrix.compose(position(e, n, h), qc, new THREE.Vector3(sx, sy, sz));
    list.push(this.matrix.clone());
  }
  finish() {
    for (const [mat, group] of this.groups)
      for (const [geo, list] of group) {
        const mesh = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.computeBoundingSphere();
        this.root.add(mesh);
      }
  }
}
const polyInfo = (p) => {
  let area = 0,
    e = 0,
    n = 0,
    minE = Infinity,
    maxE = -Infinity,
    minN = Infinity,
    maxN = -Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length],
      k = a[0] * b[1] - b[0] * a[1];
    area += k;
    e += (a[0] + b[0]) * k;
    n += (a[1] + b[1]) * k;
    minE = Math.min(minE, a[0]);
    maxE = Math.max(maxE, a[0]);
    minN = Math.min(minN, a[1]);
    maxN = Math.max(maxN, a[1]);
  }
  return { area: Math.abs(area) / 2, e: e / (3 * area), n: n / (3 * area), minE, maxE, minN, maxN };
};
function nearestWall(p, polys) {
  let best = null;
  for (const q of polys)
    for (let i = 0; i < q.path.length; i++) {
      const a = q.path[i],
        b = q.path[(i + 1) % q.path.length],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        l = Math.hypot(dx, dy);
      if (l < 1) continue;
      const f = THREE.MathUtils.clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (l * l), 0, 1);
      const e = a[0] + f * dx,
        n = a[1] + f * dy,
        d = Math.hypot(e - p[0], n - p[1]);
      if (!best || d < best.d) best = { e, n, x: -dy / l, y: dx / l, d };
    }
  return best;
}

export class Heathrow {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'Heathrow EGLL';
    this.root.visible = false;
    scene.add(this.root);
    this.tmp = new THREE.Vector3();
    this.east = new THREE.Vector3();
    this.north = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.basis = new THREE.Matrix4();
    this.lights = [];
    this.papis = [];
    this._build();
  }
  _build() {
    const root = this.root,
      instances = new Instances(root);
    const boxGeo = new THREE.BoxGeometry(1, 1, 1),
      cylinder = new THREE.CylinderGeometry(1, 1, 1, 12),
      sphere = new THREE.SphereGeometry(1, 12, 8);
    const dark = material(0x354047),
      white = material(0xf0efea),
      steel = material(0x838b8d),
      glass = material(0x496b7c, 0.26, { metalness: 0.25 }),
      yellow = material(0xf8c848),
      rubber = material(0x24282c),
      red = material(0xc23a42),
      blue = material(0x224779),
      lightRoof = material(0xc2c4be);
    const box = (e, n, h, w, height, d, mat, angle = 0) =>
      instances.add(boxGeo, mat, e, n, h + height / 2, w, height, d, angle);
    const cyl = (e, n, h, r, height, mat, angle = 0, rx = 0, rz = 0) =>
      instances.add(cylinder, mat, e, n, h, r, height, r, angle, rx, rz);
    const orb = (e, n, h, sx, sy, sz, mat, angle = 0) => instances.add(sphere, mat, e, n, h, sx, sy, sz, angle);
    const random = seededRandom(3459);
    const ground = new THREE.Mesh(
      planeGeometry(
        bounds.east - bounds.west,
        bounds.north - bounds.south,
        (bounds.west + bounds.east) / 2,
        (bounds.north + bounds.south) / 2,
        0.14,
      ),
      material(0xffffff, 0.99, { map: aerodromeTexture(), alphaTest: 0.3 }),
    );
    ground.name = 'Airport pavements and turf';
    root.add(ground);

    const marking = new SurfaceBatch(material(0xffffff, 0.97, { vertexColors: true, side: THREE.DoubleSide }));
    const marks = (a, b, w, col = 0xe1bb32) => marking.line(a, b, w, 0.37, col);
    marks([-1680, 15.3], [-1778, 15.3], 0.55);
    for (const [ref, path] of taxiways)
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i],
          d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        // Small subdivisions stop centerlines at runway edges.
        const k = Math.max(1, Math.ceil(d / 8));
        for (let j = 0; j < k; j++) {
          const from = a.map((v, vj) => v + ((b[vj] - v) * j) / k),
            to = a.map((v, vj) => v + ((b[vj] - v) * (j + 1)) / k);
          if (!isRunway((from[0] + to[0]) / 2, (from[1] + to[1]) / 2)) marks(from, to, 0.42);
        }
      }
    // Runway pavement is placed independently of the texture so the published thresholds,
    // aircraft spawn and runway markings coincide at metre precision.
    const shoulder = material(0x555b5e);
    const lightWhite = material(0xfff6dd, 0.25, { emissive: 0xffedca, emissiveIntensity: 0.7 });
    const lightRed = material(0xf22725, 0.25, { emissive: 0xff3025, emissiveIntensity: 0.7 });
    const lightGreen = material(0x54df9b, 0.25, { emissive: 0x23ff99, emissiveIntensity: 0.6 });
    const lightBlue = material(0x378dff, 0.25, { emissive: 0x216cff, emissiveIntensity: 0.9 });
    this.lights = [lightWhite, lightRed, lightGreen, lightBlue];
    for (const r of runwayDefs) {
      const [e, n] = runwayPoint(r, r.length / 2);
      root.add(new THREE.Mesh(planeGeometry(r.length + 100, 68, e, n, 0.22, r.angle), shoulder));
      const surface = new THREE.Mesh(
        planeGeometry(r.length, 50, e, n, 0.32, r.angle),
        material(0xffffff, 0.96, { map: runwayTexture(r) }),
      );
      surface.name = r.ids.join('/');
      root.add(surface);
      for (let x = 20; x < r.length; x += 60)
        for (const y of [-26, 26]) {
          const p = runwayPoint(r, x, y);
          cyl(...p, 0.56, 0.38, 0.44, lightWhite);
        }
      for (let x = 20; x < r.length; x += 30) {
        const p = runwayPoint(r, x);
        cyl(...p, 0.39, 0.18, 0.1, x > r.length - 600 ? lightRed : lightWhite);
      }
      for (let end = 0; end < 2; end++) {
        const dir = end ? -1 : 1,
          threshold = end ? r.length : 0;
        for (let y = -23; y <= 23; y += 3.3) {
          const p = runwayPoint(r, threshold, y);
          cyl(...p, 0.52, 0.4, 0.32, lightGreen);
          cyl(...runwayPoint(r, threshold - dir * 4, y), 0.52, 0.38, 0.31, lightRed);
        }
        for (let x = 30; x <= 900; x += 30) {
          const base = runwayPoint(r, threshold - dir * x);
          cyl(...base, 0.7, 0.48, 0.65, lightWhite);
          if (x === 300 || x === 150 || x === 450 || x === 600) {
            for (let y = -15; y <= 15; y += 3)
              cyl(...runwayPoint(r, threshold - dir * x, y), 0.7, 0.36, 0.45, lightWhite);
          }
        }
        const papi = { r, threshold, dir, materials: [] };
        this.papis.push(papi);
        for (let j = 0; j < 4; j++) {
          const p = runwayPoint(r, threshold + dir * 300, dir * (38 + j * 7));
          const lamp = material(j < 2 ? 0xf22725 : 0xfff6dd, 0.3, {
            emissive: j < 2 ? 0xff3025 : 0xffedca,
            emissiveIntensity: 0.7,
          });
          papi.materials.push(lamp);
          box(...p, 0.1, 2.1, 0.65, 1.1, dark, r.angle);
          box(...p, 0.76, 1.55, 0.52, 0.8, lamp, r.angle);
        }
      }
    }
    // Taxiway blue edge lights along the main parallel tracks, with emissive materials
    // shared across hundreds of instances.
    for (const [ref, p] of taxiways) {
      if (!/^[A-Z]$/.test(ref)) continue;
      for (let i = 1; i < p.length; i++) {
        const a = p[i - 1],
          b = p[i],
          dx = b[0] - a[0],
          dy = b[1] - a[1],
          length = Math.hypot(dx, dy);
        for (let j = 15; j < length - 8; j += 55)
          for (const side of [-1, 1]) {
            const h = side * (taxiWidth(ref) / 2 + 2),
              e = a[0] + (dx * j) / length - (dy * h) / length,
              n = a[1] + (dy * j) / length + (dx * h) / length;
            if (!isRunway(e, n)) cyl(e, n, 0.45, 0.3, 0.45, lightBlue);
          }
      }
    }

    // Terminal volumes use the actual building footprints, with glazed lower bands,
    // vertical mullions, metallic roof decks and mechanical plant.
    const solid = new SurfaceBatch(material(0xffffff, 0.84, { vertexColors: true, side: THREE.DoubleSide }));
    const glazing = new SurfaceBatch(
      material(0xffffff, 0.29, { vertexColors: true, metalness: 0.24, side: THREE.DoubleSide }),
    );
    const polys = [];
    for (const [osmHeight, minHeight, path] of buildings) {
      const { area, e, n } = polyInfo(path);
      if (!Number.isFinite(e) || isRunway(e, n)) continue;
      const terminalArea =
        (n > -300 && n < 470 && e > -2370 && e < 1200) || (n < -870 && n > -1490 && e > 440 && e < 1200);
      const terminal = terminalArea && area > 1700;
      const height = Math.max(
        osmHeight,
        terminal ? (e < -1900 ? 35 : area > 35000 ? 23 : 18) : area > 6000 ? 13 : 5,
      );
      const base = Math.min(minHeight, height - 1);
      polys.push({ path, terminal, height, e, n, area });
      const roofColor = terminal ? 0xa9b0b3 : 0xb5b2a9,
        baseColor = terminal ? 0x9a9e9e : 0x9b9c96;
      const pv = path.map((p) => new THREE.Vector2(p[0], -p[1]));
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(pv, [])) {
        solid.tri(
          solid.surface(...path[a], height),
          solid.surface(...path[b], height),
          solid.surface(...path[c], height),
          roofColor,
        );
      }
      for (let i = 0; i < path.length; i++) {
        const a = path[i],
          b = path[(i + 1) % path.length],
          de = b[0] - a[0],
          dn = b[1] - a[1],
          len = Math.hypot(de, dn);
        if (len < 0.2) continue;
        const wall = (target, bottom, top, color) =>
          target.quad(
            target.surface(...a, bottom),
            target.surface(...b, bottom),
            target.surface(...b, top),
            target.surface(...a, top),
            color,
          );
        if (terminal && height > 8) {
          wall(solid, base, base + 2.5, baseColor);
          wall(glazing, base + 2.5, height - 3.4, 0x587784);
          wall(solid, height - 3.4, height, 0xaeb4b4);
          for (let j = 3; j < len; j += 6.5) {
            const x = a[0] + (de * j) / len,
              y = a[1] + (dn * j) / len;
            box(x, y, base + 2.5, 0.28, height - base - 5.9, 0.35, steel, Math.atan2(dn, de));
          }
          const middle = base + (height - base) * 0.48;
          wall(solid, middle, middle + 0.45, 0x8c989b);
        } else wall(solid, base, height, baseColor);
      }
      if (area > 1800 && !isRunway(e, n)) {
        // Equipment clustered near the central roof zone.
        box(e, n, height, Math.min(8, Math.sqrt(area) * 0.2), 1.6, 5.2, steel);
        box(e + 4, n + 3, height, 3.3, 1.0, 3.1, dark);
      }
    }
    // The 87 m Heathrow control tower: tapering shaft, circular observation deck and antenna.
    const [te, tn] = [-520, 129];
    cyl(te, tn, 13, 7.4, 26, lightRoof);
    const taper = new THREE.CylinderGeometry(2.3, 5.2, 1, 12);
    instances.add(taper, lightRoof, te, tn, 53, 1, 56, 1);
    cyl(te, tn, 80, 7.3, 4.5, dark);
    cyl(te, tn, 86, 10, 8.5, glass);
    cyl(te, tn, 92, 11.5, 2.6, lightRoof);
    cyl(te, tn, 95, 1.1, 4.5, dark);
    cyl(te, tn, 99, 0.25, 7, red);
    orb(te, tn, 103, 1.1, 0.65, 1.1, lightRed);

    // Stand geometry follows the OSM gate points and nearest actual terminal wall.
    const candidates = polys.filter((b) => b.terminal || b.area > 1000);
    const accepted = [],
      occupied = [];
    let jetCount = 0;
    const jetWing = new THREE.Shape();
    jetWing.moveTo(0, 0.2);
    jetWing.lineTo(0.48, -0.16);
    jetWing.lineTo(0.49, -0.23);
    jetWing.lineTo(0, -0.1);
    jetWing.lineTo(-0.49, -0.23);
    jetWing.lineTo(-0.48, -0.16);
    jetWing.closePath();
    const wingGeo = new THREE.ShapeGeometry(jetWing);
    wingGeo.rotateX(-Math.PI / 2);
    const tailShape = new THREE.Shape();
    tailShape.moveTo(0, 0);
    tailShape.lineTo(-0.19, 0.2);
    tailShape.lineTo(-0.25, 0.2);
    tailShape.lineTo(-0.29, 0);
    tailShape.closePath();
    const finGeo = new THREE.ShapeGeometry(tailShape);
    finGeo.rotateY(Math.PI / 2);
    const jetBody = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0, -0.5),
        new THREE.Vector2(0.02, -0.47),
        new THREE.Vector2(0.041, -0.38),
        new THREE.Vector2(0.049, -0.25),
        new THREE.Vector2(0.049, 0.35),
        new THREE.Vector2(0.04, 0.43),
        new THREE.Vector2(0.02, 0.48),
        new THREE.Vector2(0, 0.5),
      ],
      16,
    );
    jetBody.rotateX(Math.PI / 2);
    const aircraftPaint = material(0xe2e4e2, 0.46, { side: THREE.DoubleSide });
    const aircraftAccent = [red, blue, material(0x487a62), material(0x876c44)];
    aircraftAccent.forEach((m) => (m.side = THREE.DoubleSide));
    // Nose is oriented along the outward apron direction, matching taxi-out gate starts.
    const jet = (e, n, dir, L, accent) => {
      const angle = dir - Math.PI / 2; // default model forward +z, east/north rotation
      const loc = (forward, right) => [
        e + Math.cos(dir) * forward - Math.sin(dir) * right,
        n + Math.sin(dir) * forward + Math.cos(dir) * right,
      ];
      instances.add(jetBody, aircraftPaint, e, n, L * 0.075, L, L, L, angle + Math.PI);
      instances.add(wingGeo, aircraftPaint, e, n, L * 0.062, L * 0.99, L, L, angle);
      instances.add(wingGeo, aircraftPaint, ...loc(-L * 0.39, 0), L * 0.089, L * 0.36, L, L * 0.36, angle);
      instances.add(finGeo, accent, ...loc(-L * 0.29, 0), L * 0.1, L, L, L, angle);
      for (const side of [-1, 1]) {
        const p = loc(-L * 0.035, L * 0.23 * side);
        cyl(...p, L * 0.043, L * 0.044, L * 0.17, aircraftPaint, angle, Math.PI / 2);
        cyl(...loc(L * 0.048, L * 0.23 * side), L * 0.043, L * 0.033, 0.65, dark, angle, Math.PI / 2);
        for (let j = 0; j < 15; j++) {
          const q = loc(L * (-0.22 + j * 0.037), L * 0.049 * side);
          box(...q, L * 0.085, 0.6, 0.54, 0.22, dark, dir);
        }
        cyl(...loc(-L * 0.12, L * 0.07 * side), 1.15, 0.93, 1.6, rubber, dir, 0, Math.PI / 2);
      }
      cyl(...loc(L * 0.35, 0), 0.8, 0.59, 0.85, rubber, dir, 0, Math.PI / 2);
    };
    for (const [ref, p] of osmGates) {
      if (accepted.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 23)) continue;
      const wall = nearestWall(p, candidates);
      if (!wall || wall.d > 28) continue;
      accepted.push(p);
      // The exterior edge normal points toward the apron for MVT clockwise rings.
      let x = wall.x,
        y = wall.y;
      // The B/C satellite concourses are aligned north/south. Their small bridge
      // outlines can produce sidewall normals unrelated to the actual gate direction.
      if (/^[BC]/.test(ref)) {
        const spine = p[0] < -1400 ? -1612 : p[0] < -1100 ? -1255 : 1034;
        x = Math.sign(p[0] - spine);
        y = 0;
      }
      const dir = Math.atan2(y, x);
      const big = /^[ABC]/.test(ref),
        len = big ? 64 : 47;
      const reserved = Math.hypot(p[0] + 1660.4, p[1] - 15.3) < 5;
      const stand = [p[0] + x * (big ? 46 : 34), p[1] + y * (big ? 46 : 34)];
      if (isRunway(...stand)) continue;
      const offset = (a, b) => [p[0] + x * a - y * b, p[1] + y * a + x * b];
      marks(offset(12, 0), offset(big ? 95 : 70, 0), 0.52, 0xe8c038);
      for (const side of [-1, 1]) {
        const w = (big ? 31 : 22) * side;
        marks(offset(22, w), offset(big ? 79 : 60, w), 0.35, 0xddd7c1);
        marks(offset(22, w), offset(22, w * 0.66), 0.35);
      }
      // Extend the passenger bridge over the stand side, leaving the centerline unobstructed.
      const bridgeFrom = offset(2, 6),
        bridgeTo = offset(big ? 28 : 21, 14);
      const be = (bridgeFrom[0] + bridgeTo[0]) / 2,
        bn = (bridgeFrom[1] + bridgeTo[1]) / 2;
      box(
        be,
        bn,
        5.0,
        Math.hypot(bridgeTo[0] - bridgeFrom[0], bridgeTo[1] - bridgeFrom[1]),
        3.2,
        3.8,
        steel,
        dir,
      );
      box(...bridgeTo, 4.5, 5.8, 4.3, 4.6, glass, dir);
      cyl(be, bn, 2.5, 0.57, 5, steel);
      // A gate and its adjacent service space stay clear at player departure.
      const clear = Math.hypot(stand[0] + 1713, stand[1] - 15.3) > 100;
      if (
        !reserved &&
        clear &&
        jetCount < 37 &&
        random() < 0.64 &&
        !occupied.some((q) => Math.hypot(q[0] - stand[0], q[1] - stand[1]) < 58)
      ) {
        jet(...stand, dir + Math.PI, len, aircraftAccent[jetCount % aircraftAccent.length]);
        occupied.push(stand);
        jetCount++;
      }
      if (clear && random() < 0.4) {
        const q = offset(17, -15),
          ang = dir + Math.PI / 2;
        box(...q, 0.7, 7, 2.2, 2.8, white, ang);
        box(...offset(17, -18), 1.0, 2.8, 2.4, 2.8, glass, ang);
        for (const z of [-2.1, 2.1])
          for (const off of [-1.4, 1.4])
            cyl(...offset(17 + off, -15 + z), 0.55, 0.57, 0.45, rubber, dir, 0, Math.PI / 2);
      }
      if (random() < 0.32) {
        const q = offset(12, 24);
        cyl(...q, 10, 0.32, 20, steel);
        box(...q, 20, 6, 0.9, 1.5, white, dir);
      }
    }
    // Cargo and stand service equipment, buses, tug trains and apron signs.
    for (const [e, n, angle] of [
      [-1075, -1030, 0],
      [-700, -943, 0],
      [-850, 83, Math.PI / 2],
      [1150, -254, 0],
      [-2100, 427, 0],
    ]) {
      box(e, n, 0.7, 12, 3, 3.1, white, angle);
      box(e, n, 2.5, 11, 1.0, 3.2, glass, angle);
      for (const x of [-4, 4])
        for (const y of [-1.5, 1.5]) cyl(e + x, n + y, 0.7, 0.62, 0.48, rubber, 0, Math.PI / 2);
    }
    // Lane direction and holding signs are printed onto upright faces on the apron.
    const [signCanvas, signCtx] = canvas(1024, 128);
    signCtx.fillStyle = '#151916';
    signCtx.fillRect(0, 0, 1024, 128);
    signCtx.strokeStyle = '#f3d145';
    signCtx.lineWidth = 6;
    signCtx.strokeRect(5, 5, 1014, 118);
    signCtx.font = 'bold 76px Arial';
    signCtx.textAlign = 'center';
    signCtx.textBaseline = 'middle';
    signCtx.fillStyle = '#f4d044';
    signCtx.fillText('←  A     B   →', 512, 64);
    const signMat = material(0xffffff, 0.8, { map: texture(signCanvas) });
    for (const [e, n] of [
      [-2110, -365],
      [-1750, 506],
      [-1300, -364],
      [-725, 505],
      [-380, -380],
      [420, 505],
      [1200, 505],
      [1300, -370],
    ]) {
      box(e, n, 0.4, 7.3, 1.3, 0.5, dark);
      box(e, n + 0.28, 0.42, 7.1, 1.26, 0.04, signMat);
    }
    marking.finish(root, 'Taxiway centerlines and stands');
    solid.finish(root, 'Terminal roofs and facade bands');
    glazing.finish(root, 'Terminal glazing');
    instances.finish();
  }
  update(frame, dt) {
    if (!frame?.project) return;
    const origin = frame.project(AIRPORT.lat, AIRPORT.lon, 25, this.tmp);
    if (!origin) return;
    this.root.position.copy(origin);
    frame
      .project(AIRPORT.lat, AIRPORT.lon + 0.001, 25, this.east)
      .sub(origin)
      .normalize();
    frame
      .project(AIRPORT.lat + 0.001, AIRPORT.lon, 25, this.north)
      .sub(origin)
      .normalize();
    this.up.crossVectors(this.east, this.north).normalize();
    this.north.crossVectors(this.up, this.east).normalize().negate();
    this.basis.makeBasis(this.east, this.up, this.north);
    this.root.quaternion.setFromRotationMatrix(this.basis);
    const sun = THREE.MathUtils.clamp(frame.sun ?? 0.7, 0, 1);
    for (const m of this.lights) m.emissiveIntensity = 0.25 + (1 - sun) * 1.8;
    const [e, n] = en(frame);
    for (const { r, threshold, dir, materials } of this.papis) {
      const [along, cross] = runwayDistance(r, e, n);
      const distance = (threshold - along) * dir + 300;
      // PAPI red/white indications vary with angular elevation to the lights.
      const approach = distance > 300 && distance < 18000 && Math.abs(cross) < distance * 0.26;
      const elevation = approach ? Math.atan2(frame.alt - 25, distance) / RAD : 3;
      materials.forEach((lamp, i) => {
        const white = elevation > [3.5, 3.15, 2.85, 2.5][i];
        lamp.color.setHex(white ? 0xfff6dd : 0xf22725);
        lamp.emissive.setHex(white ? 0xffedca : 0xff3025);
        lamp.emissiveIntensity = 0.65 + (1 - sun) * 2.4;
      });
    }
  }
}
