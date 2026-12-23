import * as THREE from 'three';
import * as kit from './aircraft.js';
import { finished } from './pictures.js';

// Shapes and panel printing shared by the parts of the A380 flight deck.
export const INK = '#eef2f3',
  FACE = '#6a7f94';
const DARK = '#15181b',
  CENTRE = new THREE.Vector3(0.55, 0, 0.2);

/**
 * Prints a panel twice: as it looks by day, and its lettering alone, which the
 * integral lighting shines through at night. Coordinates are metres from its centre.
 */
export class Pen {
  constructor(w, h, ppm) {
    this.w = w;
    this.h = h;
    this.k = ppm;
    // Whole blocks of four pixels, so that the print can be compressed.
    const size = [w, h].map((v) => Math.max(4, 4 * Math.round((v * ppm) / 4)));
    this.kx = size[0] / w;
    this.ky = size[1] / h;
    this.face = kit.canvas(...size);
    this.ink = kit.canvas(...size);
  }
  paint(draw) {
    for (const t of [this.face, this.ink]) {
      this.ctx = t.ctx;
      this.lit = t === this.ink;
      this.ctx.fillStyle = this.lit ? '#000' : FACE;
      this.ctx.fillRect(0, 0, t.ctx.canvas.width, t.ctx.canvas.height);
      draw(this);
      t.texture.anisotropy = 8;
      finished(t.texture);
    }
    return this;
  }
  x(v) {
    return (v + this.w / 2) * this.kx;
  }
  y(v) {
    return (this.h / 2 - v) * this.ky;
  }
  /** Capitals `mm` high or so, one line per newline. */
  text(value, x, y, mm = 4, align = 'center') {
    String(value)
      .split('\n')
      .forEach((line, i, all) => kit.text(this.ctx, line, this.x(x), this.y(y - (i - (all.length - 1) / 2) * mm * 0.0011), mm * 0.001 * this.k, this.lit ? '#fff' : INK, align, 'bold'));
  }
  line(points, mm = 0.5, colour = INK) {
    kit.path(this.ctx, points.map(([x, y]) => [this.x(x), this.y(y)]), this.lit && colour === INK ? '#fff' : colour, mm * 0.001 * this.k);
  }
  /** A filled shape. Unlit, so at night it only masks what is under it. */
  box(x, y, w, h, fill, edge = null, r = 0.002) {
    kit.rounded(this.ctx, this.x(x - w / 2), this.y(y + h / 2), w * this.k, h * this.k, r * this.k, this.lit ? '#000' : fill, this.lit ? null : edge, 0.0006 * this.k);
  }
  /** An outlined group, named at the top or down both sides. y0 is the lower edge. */
  group(x0, y0, x1, y1, name, sides = false) {
    kit.rounded(this.ctx, this.x(x0), this.y(y1), (x1 - x0) * this.k, (y1 - y0) * this.k, 0.007 * this.k, null, this.lit ? '#fff' : INK, 0.0007 * this.k);
    if (!name) return;
    if (!sides) return this.text(name, (x0 + x1) / 2, y1 - 0.005, 4.4);
    const step = 0.0095;
    for (const x of [x0, x1])
      [...name].forEach((c, i) => {
        const y = (y0 + y1) / 2 + ((name.length - 1) / 2 - i) * step;
        this.box(x, y, 0.009, step * 1.15, FACE, null, 0);
        this.text(c, x, y, 7.5);
      });
  }
  /** The seam between two bolted panels, with its fasteners. */
  seam(x0, y0, x1, y1) {
    if (this.lit) return;
    this.line([[x0, y0], [x1, y1]], 1.2, '#26303a');
    const level = Math.abs(x1 - x0) > Math.abs(y1 - y0);
    for (const t of [0.04, 0.96])
      for (const o of [-0.007, 0.007]) {
        const x = x0 + (x1 - x0) * t + (level ? 0 : o),
          y = y0 + (y1 - y0) * t + (level ? o : 0);
        kit.circle(this.ctx, this.x(x), this.y(y), 0.0022 * this.k, '#2a333b', 0.0005 * this.k, '#77848e');
      }
  }
  key(x, y, w, h, label, mm = 3) {
    this.box(x, y, w, h, DARK, '#0a0c0d', 0.0012);
    if (label) this.text(label, x, y, mm);
  }
  /** An arc around a knob, in degrees clockwise from the top, with its settings. */
  scale(x, y, r, from, to, labels = []) {
    const a = (t) => ((from + (to - from) * t) * Math.PI) / 180;
    this.line(Array.from({ length: 33 }, (_, i) => [x + Math.sin(a(i / 32)) * r, y + Math.cos(a(i / 32)) * r]), 0.6);
    for (const [t, label, mm = 3] of labels) this.text(label, x + Math.sin(a(t)) * (r + 0.0065), y + Math.cos(a(t)) * (r + 0.005), mm);
  }
}

/** A box with generously rounded edges: cushions, grips and covers. */
export function pad(parent, w, h, d, x, y, z, material, r = 0.03) {
  r = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  const a = w / 2 - r,
    b = h / 2 - r,
    shape = new THREE.Shape();
  shape.moveTo(-a, -b);
  shape.lineTo(a, -b);
  shape.lineTo(a, b);
  shape.lineTo(-a, b);
  const g = new THREE.ExtrudeGeometry(shape, { depth: d - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 4, curveSegments: 4 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  const m = new THREE.Mesh(g, material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** A flat slab with rounded corners seen from above, resting on y. Its cloth pattern runs fore and aft. */
export function tier(parent, w, d, h, x, y, z, material, corner = 0.02, edge = 0.004) {
  const a = w / 2 - edge,
    b = d / 2 - edge,
    c = Math.min(corner, a - 0.001, b - 0.001),
    shape = new THREE.Shape();
  shape.moveTo(-a + c, -b);
  shape.lineTo(a - c, -b);
  shape.quadraticCurveTo(a, -b, a, -b + c);
  shape.lineTo(a, b - c);
  shape.quadraticCurveTo(a, b, a - c, b);
  shape.lineTo(-a + c, b);
  shape.quadraticCurveTo(-a, b, -a, b - c);
  shape.lineTo(-a, -b + c);
  shape.quadraticCurveTo(-a, -b, -a + c, -b);
  const g = new THREE.ExtrudeGeometry(shape, { depth: h - 2 * edge, bevelEnabled: true, bevelThickness: edge, bevelSize: edge, bevelSegments: 4, curveSegments: 6 });
  g.translate(0, 0, edge).rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** A flat beam between two points with its broad side towards the cabin. */
export function post(parent, a, b, w, d, material) {
  const m = kit.box(parent, w, a.distanceTo(b), d, 0, 0, 0, material),
    up = b.clone().sub(a).normalize(),
    mid = a.clone().add(b).multiplyScalar(0.5),
    out = CENTRE.clone().sub(mid).projectOnPlane(up).normalize();
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, out), up, out));
  m.position.copy(mid);
  return m;
}
