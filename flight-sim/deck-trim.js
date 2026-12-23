import * as THREE from 'three';
import * as kit from './aircraft.js';
import { finished } from './pictures.js';
import { pad, post } from './deck-parts.js';

// What makes the A380 flight deck look lived in and bolted together: seams, screws and
// stitching, sheepskin on the seats, and the things a crew leaves about. All of it is
// merged with the fixed structure, so it costs next to nothing to draw.
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

/** A printed card or placard, lit like everything else in the room. */
export function card(w, h, ppm, draw, paper = '#e9e6dc') {
  const t = kit.canvas(4 * Math.round((w * ppm) / 4), 4 * Math.round((h * ppm) / 4));
  t.ctx.fillStyle = paper;
  t.ctx.fillRect(0, 0, t.ctx.canvas.width, t.ctx.canvas.height);
  draw(t.ctx, t.ctx.canvas.width, t.ctx.canvas.height);
  t.texture.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: finished(t.texture), roughness: 0.82, side: THREE.DoubleSide });
}
const cord = (parent, points, r, material, steps = 40) => {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), steps, r, 7), material);
  parent.add(m);
  return m;
};
/** A coiled lead hanging between two points. */
function coil(parent, a, b, sag, material) {
  const points = [];
  for (let i = 0; i <= 150; i++) {
    const t = i / 150,
      p = a.clone().lerp(b, t),
      r = 0.0065 * Math.min(1, t * 12, (1 - t) * 12);
    p.y -= Math.sin(t * Math.PI) * sag;
    p.x += Math.cos(t * TAU * 25) * r;
    p.y += Math.sin(t * TAU * 25) * r;
    points.push(p);
  }
  cord(parent, points, 0.0016, material, 420);
}
function placed(parent, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.set(rx, ry, rz, 'YXZ');
  parent.add(g);
  return g;
}

/** Navy cloth with a fine pale pinstripe, 24 mm apart. */
export function cloth() {
  const t = kit.canvas(128, 128),
    { ctx, texture } = t;
  ctx.fillStyle = '#1e2638';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 128; i += 4) {
    ctx.fillStyle = i % 8 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.09)';
    ctx.fillRect(0, i, 128, 2);
  }
  ctx.fillStyle = '#6f7f95';
  for (let y = 0; y < 128; y += 8) ctx.fillRect(62, y, 4, 6);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / 0.024, 1 / 0.024);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: finished(texture), roughness: 0.94 });
}

/** Seams, harness and the handles under the seat. */
export function dressSeat(S, back, M, x, inboard) {
  for (const s of [-1, 1]) {
    // Double stitching where the wings meet the backrest, and round the headrest.
    for (const o of [0, 0.006]) cord(back, [v3(s * (0.15 + o), 0.06, -0.042), v3(s * (0.153 + o), 0.35, -0.052), v3(s * (0.148 + o), 0.63, -0.044)], 0.0009, M.stitch, 14);
    cord(back, [v3(s * 0.112, 0.765, -0.042), v3(s * 0.116, 0.845, -0.046), v3(s * 0.112, 0.925, -0.042)], 0.0009, M.stitch, 10);
    // Shoulder straps lie down the backrest to the buckle.
    const belt = [v3(s * 0.095, 0.735, 0.0), v3(s * 0.088, 0.69, -0.046), v3(s * 0.07, 0.45, -0.052), v3(s * 0.036, 0.11, -0.054)];
    for (let i = 0; i < 3; i++) {
      const a = belt[i], b = belt[i + 1], m = kit.box(back, 0.042, a.distanceTo(b) + 0.004, 0.003, 0, 0, 0, M.strap);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(v3(0, -1, 0), b.clone().sub(a).normalize());
    }
    pad(back, 0.05, 0.03, 0.009, s * 0.078, 0.55, -0.054, M.metal, 0.003);
    // Lap belt over the cushion.
    pad(S, 0.13, 0.004, 0.044, x + s * 0.11, -0.7175, 0.2, M.strap, 0.0015).rotation.y = s * 0.2;
  }
  // The crotch strap comes up through a slot at the front of the cushion.
  pad(S, 0.046, 0.005, 0.2, x, -0.717, 0.08, M.strap, 0.002);
  pad(S, 0.06, 0.006, 0.022, x, -0.7185, -0.02, M.navy, 0.002);
  const buckle = kit.cylinder(S, 0.032, 0.034, 0.016, x, -0.709, 0.185, M.cap, 28);
  buckle.name = 'buckle';
  kit.cylinder(S, 0.0225, 0.0225, 0.006, x, -0.6985, 0.185, M.metal, 26);
  // Handles that move the seat, on the side away from the pedestal.
  for (const [z, h] of [[-0.02, 0.05], [0.05, 0.04]]) pad(S, 0.016, h, 0.05, x - inboard * 0.268, -0.83, z, M.knob, 0.007);
}

export function dress(S, M, { C, FLOOR, REAR, CEIL, wall, sill, head, faces }) {
  const { rod, box, cylinder, sphere, quad } = kit;
  const screw = (p, n, r = 0.0042) => {
    const m = cylinder(S, r, r * 1.1, 0.0022, p.x, p.y, p.z, M.metal, 10);
    m.quaternion.setFromUnitVectors(v3(0, 1, 0), n);
    const slot = box(m, r * 1.5, 0.0006, r * 0.32, 0, 0.0012, 0, M.bezel);
    slot.rotation.y = (p.x * 997 + p.z * 613) % TAU;
  };
  for (const side of [-1, 1]) {
    // ---- Side wall: padded rail under the sill, a joint below it, panels between.
    const w = (t, dy, off = 0) => wall(side, t, dy, off),
      inward = (t) => w(t, 0.1, 0.1).sub(w(t, 0.1, 0)).normalize();
    for (let i = 0; i < 2; i++) {
      const rail = [0.02, 0.35, 0.65, 0.98].map((k) => w(i + k, 0.032, 0.008));
      cord(S, rail, 0.02, M.padded, 16);
      cord(S, rail.map((p) => p.clone().add(v3(0, 0.0135, 0)).addScaledVector(inward(i + 0.5), 0.0155)), 0.0011, M.stitch, 16);
      post(S, w(i + 0.01, 0.064, 0.001), w(i + 0.99, 0.064, 0.001), 0.004, 0.003, M.bezel);
      post(S, w(i + 0.01, 0.155, 0.001), w(i + 0.99, 0.155, 0.001), 0.003, 0.003, M.bezel);
      for (const k of [0.33, 0.66, 1]) if (i + k < 2) post(S, w(i + k, 0.064, 0.001), w(i + k, 0.32, 0.001), 0.003, 0.003, M.bezel);
      for (const k of [0.06, 0.27, 0.39, 0.6, 0.72, 0.94]) for (const dy of [0.076, 0.143]) screw(w(i + k, dy, 0.002), inward(i + k));
    }
    // Eyeball air vent, with its ring.
    const air = w(0.84, 0.108, 0.004), n = inward(0.84);
    const ring = cylinder(S, 0.027, 0.03, 0.01, air.x, air.y, air.z, M.trim, 28);
    ring.quaternion.setFromUnitVectors(v3(0, 1, 0), n);
    sphere(S, 0.019, 0.019, 0.019, air.x + n.x * 0.003, air.y, air.z + n.z * 0.003, M.seatPad, 20);
    const jet = air.clone().addScaledVector(n, 0.0215).add(v3(0, 0.004, 0));
    cylinder(S, 0.009, 0.009, 0.002, jet.x, jet.y, jet.z, M.bezel, 18).quaternion.setFromUnitVectors(v3(0, 1, 0), n);

    // Headset on its hook, the lead looping down to the jack.
    const hook = w(1.18, 0.075, 0.012), hn = inward(1.18), set = placed(S, hook.x + hn.x * 0.03, hook.y - 0.075, hook.z + hn.z * 0.03, 0, Math.atan2(hn.x, hn.z), 0.08 * side);
    pad(S, 0.018, 0.02, 0.06, hook.x + hn.x * 0.02, hook.y + 0.004, hook.z, M.metal, 0.005);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.0055, 8, 30, Math.PI), M.bezel);
    set.add(band);
    const cushion = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.0095, 8, 24, Math.PI * 0.5), M.padded);
    cushion.rotation.z = Math.PI / 4;
    set.add(cushion);
    for (const s of [-1, 1]) {
      const cup = cylinder(set, 0.03, 0.033, 0.022, s * 0.071, -0.012, 0, M.seatFrame, 26);
      cup.rotation.z = Math.PI / 2;
      const pillow = new THREE.Mesh(new THREE.TorusGeometry(0.023, 0.01, 10, 24), M.padded);
      pillow.position.set(s * 0.056, -0.012, 0);
      pillow.rotation.y = Math.PI / 2;
      set.add(pillow);
    }
    cord(set, [v3(0.075, -0.025, 0.02), v3(0.07, -0.05, 0.05), v3(0.03, -0.066, 0.07)], 0.0022, M.metal, 12);
    sphere(set, 0.011, 0.008, 0.008, 0.026, -0.067, 0.071, M.bezel, 12);
    const plug = w(1.45, 0.112, 0.01);
    const at = v3(hook.x + hn.x * 0.04, hook.y - 0.12, hook.z + 0.06);
    cord(S, [at, at.clone().add(v3(0, -0.055, 0.03)), plug.clone().add(v3(0, -0.07, -0.05)), plug.clone().addScaledVector(inward(1.45), 0.025), plug], 0.0024, M.bezel, 36);
    cylinder(S, 0.009, 0.009, 0.012, plug.x, plug.y, plug.z, M.metal, 14).quaternion.setFromUnitVectors(v3(0, 1, 0), inward(1.45));

    // Hand microphone in its clip, on a coiled lead.
    const clip = w(0.6, 0.1, 0.018), cn = inward(0.6);
    const mic = placed(S, clip.x, clip.y - 0.006, clip.z, 0, Math.atan2(cn.x, cn.z));
    pad(mic, 0.05, 0.072, 0.026, 0, 0, 0, M.cap, 0.01);
    for (let i = -2; i <= 2; i++) box(mic, 0.03, 0.0022, 0.001, 0, 0.012 + i * 0.0062, 0.0133, M.seatFrame);
    pad(mic, 0.01, 0.034, 0.014, -side * 0.027, 0.002, 0, M.grey, 0.004);
    coil(S, clip.clone().add(v3(0, -0.044, 0)), w(0.93, 0.15, 0.02), 0.035, M.bezel);

    // ---- Pillars: joints, a grab handle, a small placard.
    for (const i of [1, 2]) {
      const [a, b] = faces(side, i), up = b.clone().sub(a).normalize(), out = v3(C, 0, 0.2).sub(a.clone().lerp(b, 0.5)).projectOnPlane(up).normalize(),
        across = v3(0, 0, 0).crossVectors(up, out), p = (t, u, o = 0.0305) => a.clone().lerp(b, t).addScaledVector(across, u).addScaledVector(out, o);
      const half = i === 1 ? 0.049 : 0.031;
      for (const u of [-half, half]) post(S, p(0.02, u, 0.0265 - (i - 1) * 0.005), p(0.98, u, 0.0265 - (i - 1) * 0.005), 0.0022, 0.0024, M.bezel);
      for (const t of [0.06, 0.94]) for (const u of [-half * 0.72, half * 0.72]) screw(p(t, u, 0.031 - (i - 1) * 0.005), out);
      // A small catch on the light pillar.
      if (i === 1) {
        const c = p(0.3, 0.012, 0.034);
        pad(S, 0.016, 0.036, 0.014, c.x, c.y, c.z, M.trim, 0.004);
      }
    }
    // The opening window: a black D-shaped handle on a pale bracket, pulled aft to slide it.
    const s1 = sill(side, 1), s2 = sill(side, 2), base = s1.clone().lerp(s2, 0.86).add(v3(-side * 0.055, 0.0, 0)),
      run = s2.clone().sub(s1).normalize(), D = (a, h) => base.clone().addScaledVector(run, a).add(v3(-side * 0.012, h, 0));
    pad(S, 0.045, 0.03, 0.17, base.x + side * 0.016, base.y + 0.002, base.z, M.gaiter, 0.012).rotation.y = Math.atan2(run.x, run.z);
    cord(S, [D(0.055, 0.01), D(0.062, 0.06), D(0.05, 0.088), D(0, 0.094), D(-0.05, 0.08), D(-0.07, 0.045), D(-0.066, 0.01)], 0.0105, M.cap, 44);
    const catcher = D(0.052, 0.1);
    cylinder(S, 0.008, 0.009, 0.014, catcher.x, catcher.y, catcher.z, M.metal, 16);
    // Sunblind rolled up above the side windows, with its pull tab.
    for (const i of [1, 2]) {
      const a = head(side, i), b = head(side, i + 1), d = b.clone().sub(a).multiplyScalar(0.07), o = v3(-side * 0.035, -0.004, 0.0);
      rod(S, a.clone().add(d).add(o), b.clone().sub(d).add(o), 0.0135, M.seatFrame);
      const mid = a.clone().lerp(b, 0.5).add(o);
      pad(S, 0.006, 0.026, 0.03, mid.x, mid.y - 0.021, mid.z, M.grey, 0.002);
    }

    // ---- Side console: rubber mat, stowage lid, paper and a drink.
    const x0 = C + side * C, top = -0.5565, cx = x0 + side * 0.5;
    const mat = pad(S, 0.2, 0.004, 0.16, cx, top + 0.001, -0.44, M.bezel, 0.0018);
    mat.name = 'mat';
    for (let i = 0; i < 9; i++) box(S, 0.18, 0.0012, 0.003, cx, top + 0.0035, -0.505 + i * 0.0165, M.seatFrame);
    for (const [z, d] of [[0.265, 0.13]]) {
      pad(S, 0.2, 0.004, d, cx - side * 0.02, top + 0.001, z, M.panel, 0.0018);
      pad(S, 0.05, 0.005, 0.014, cx - side * 0.02, top + 0.004, z - d / 2 + 0.018, M.bezel, 0.002);
    }
    if (side < 0) {
      const cup = placed(S, x0 + side * 0.57, top + 0.004, 0.02);
      cylinder(cup, 0.0355, 0.027, 0.092, 0, 0.046, 0, M.paper, 30);
      cylinder(cup, 0.0375, 0.0375, 0.008, 0, 0.094, 0, M.bezel, 30);
      cylinder(cup, 0.0338, 0.0295, 0.042, 0, 0.048, 0, M.sleeve, 30).scale.set(1.07, 1, 1.07);
    } else {
      const bottle = placed(S, x0 + side * 0.57, top + 0.004, 0.115);
      cylinder(bottle, 0.029, 0.031, 0.13, 0, 0.065, 0, M.steel, 28);
      cylinder(bottle, 0.017, 0.029, 0.025, 0, 0.142, 0, M.steel, 28);
      cylinder(bottle, 0.019, 0.019, 0.024, 0, 0.164, 0, M.bezel, 24);
    }
    // Clipboard with the flight's paperwork.
    const board = placed(S, x0 + side * 0.505, top + 0.0075, 0.268, -Math.PI / 2, 0, side * 0.12);
    box(board, 0.15, 0.215, 0.004, 0, 0, 0, M.seatFrame).scale.set(1, 0.86, 1);
    kit.flatPlane(board, 0.138, 0.172, 0, -0.004, 0.0027, M.flightPlan);
    pad(board, 0.06, 0.018, 0.009, 0, 0.082, 0.004, M.metal, 0.003);
    const pen = placed(S, x0 + side * 0.41, top + 0.011, -0.42, 0, 0.5 * side);
    rod(pen, v3(0, 0, -0.065), v3(0, 0, 0.055), 0.0042, M.buckle);
    rod(pen, v3(0, 0, 0.055), v3(0, 0, 0.07), 0.0042, M.metal, 0.001);
  }

  // ---- Glareshield: a stitched seam near the lip, demisting slots by the glass.
  for (let x = -0.88; x <= 0.88; x += 0.0135) {
    const k = Math.abs(x), y = k < 0.36 ? -0.25 + 0.005 * (1 - k / 0.36) : k < 0.46 ? -0.25 - ((k - 0.36) / 0.1) * 0.05 : -0.3 - ((k - 0.46) / 0.44) * 0.035,
      z = k < 0.36 ? -0.665 : k < 0.46 ? -0.665 - (k - 0.36) * 0.2 : -0.685 - (k - 0.46) * 0.011;
    box(S, 0.0085, 0.0013, 0.0015, C + x, y + 0.0095, z - 0.006, M.stitch);
  }
  for (const side of [-1, 1])
    for (let i = 0; i < 15; i++) {
      const x = 0.12 + i * 0.056, z = -1.225 + 0.28 * x;
      const slot = box(S, 0.042, 0.004, 0.011, C + side * x, -0.4115, z, M.bezel);
      slot.rotation.y = side * -0.27;
    }

  // ---- Ceiling: joints and flood lamps. ----
  for (const z of [0.72, 1.02]) {
    cylinder(S, 0.062, 0.062, 0.006, C, CEIL - 0.003, z, M.trim, 36);
    cylinder(S, 0.05, 0.05, 0.004, C, CEIL - 0.0065, z, M.lamp, 36);
  }
  // ---- Rear wall: extinguisher, axe, smoke hood, door keypad and coat hook. ----
  const ex = placed(S, C - 0.62, -0.62, REAR - 0.1);
  cylinder(ex, 0.055, 0.055, 0.3, 0, 0, 0, M.fire, 30);
  sphere(ex, 0.055, 0.03, 0.055, 0, 0.15, 0, M.fire, 26);
  cylinder(ex, 0.016, 0.02, 0.04, 0, 0.19, 0, M.metal, 16);
  pad(ex, 0.022, 0.018, 0.1, 0, 0.215, -0.03, M.bezel, 0.005);
  for (const y of [-0.08, 0.08]) cylinder(ex, 0.0575, 0.0575, 0.016, 0, y, 0, M.metal, 30);
  kit.flatPlane(ex, 0.07, 0.1, 0, 0, -0.0562, M.exLabel).rotation.y = Math.PI;
  const hood = placed(S, C - 0.86, -0.15, REAR - 0.05);
  pad(hood, 0.24, 0.17, 0.09, 0, 0, 0, M.grey, 0.012);
  kit.flatPlane(hood, 0.15, 0.05, 0, 0.01, -0.0462, M.hoodLabel).rotation.y = Math.PI;
  const keys = placed(S, C + 0.43, -0.2, REAR - 0.012);
  pad(keys, 0.075, 0.12, 0.022, 0, 0, 0, M.trim, 0.006);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) pad(keys, 0.014, 0.014, 0.007, (c - 1) * 0.02, 0.03 - r * 0.021, -0.0125, M.grey, 0.002);
  // A uniform jacket on its hook.
  const coat = placed(S, C - 0.86, 0.2, REAR - 0.06);
  pad(coat, 0.03, 0.03, 0.05, 0, 0.13, 0.02, M.metal, 0.008);
  // Floor: seat tracks and a kick plate under the door.
  for (const x of [0, 2 * C]) for (const s of [-0.13, 0.13]) {
    box(S, 0.035, 0.008, 1.25, x + s, FLOOR + 0.004, 0.36, M.metal);
    box(S, 0.012, 0.009, 1.25, x + s, FLOOR + 0.0045, 0.36, M.bezel);
  }
  box(S, 0.62, 0.2, 0.004, C, FLOOR + 0.12, REAR - 0.018, M.metal);
}

/** Woven sheepskin: tufts rather than grain. */
export const trimMaterials = (kit2 = kit) => {
  const { satin } = kit2;
  const lines = (ctx, w, h, seed) => {
    ctx.fillStyle = '#23262a';
    ctx.font = `bold ${h * 0.036}px sans-serif`;
    ctx.fillText('OPERATIONAL FLIGHT PLAN', w * 0.07, h * 0.07);
    ctx.font = `${h * 0.024}px monospace`;
    for (let i = 0; i < 27; i++) {
      const y = h * (0.12 + i * 0.031);
      if (i % 7 === 6) {
        ctx.fillRect(w * 0.07, y, w * 0.86, 1);
        continue;
      }
      let text = '';
      for (let k = 0; k < 5; k++) text += String((Math.sin(seed + i * 13.7 + k * 5.1) * 43758) & 0xffff).slice(-4).padStart(4, '0') + '  ';
      ctx.fillText(text, w * 0.07, y);
    }
    ctx.strokeStyle = '#2b4fa8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w * 0.55, h * 0.5);
    for (let i = 0; i < 24; i++) ctx.lineTo(w * (0.55 + i * 0.014), h * (0.5 + 0.012 * Math.sin(i * 2.1)));
    ctx.stroke();
  };
  const label = (bg, ink, text) => (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    text.forEach((line, i) => {
      ctx.font = `bold ${h / (text.length * 1.5)}px sans-serif`;
      ctx.fillText(line, w / 2, (h * (i + 0.5)) / text.length, w * 0.9);
    });
  };
  return {
    padded: satin(0x17181a, 0.72, 0),
    stitch: satin(0x6c7278, 0.8, 0),
    piping: satin(0x11151c, 0.7, 0),
    buckle: satin(0x9c1a16, 0.4, 0),
    paper: satin(0xe8e4da, 0.75, 0),
    sleeve: satin(0x7b5232, 0.9, 0),
    steel: satin(0x3b5668, 0.32, 0.7),
    fire: satin(0xa81812, 0.3, 0.05),
    navy: satin(0x2a3546, 0.66, 0.04),
    metalDark: satin(0x596068, 0.5, 0.55),
    cowl: satin(0x7f93a8, 0.5, 0.04),
    surround: satin(0x4a5763, 0.7, 0.12),
    lamp: new THREE.MeshStandardMaterial({ color: 0xd8d6cc, roughness: 0.5, emissive: 0xffe2b8, emissiveIntensity: 0 }),
    flightPlan: card(0.138, 0.172, 3400, (c, w, h) => lines(c, w, h, 3)),
    compassCard: card(0.052, 0.062, 3600, (c, w, h) => {
      c.fillStyle = '#1b1d20';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = `bold ${h * 0.085}px sans-serif`;
      c.fillText('STBY COMPASS', w / 2, h * 0.09);
      c.font = `${h * 0.072}px monospace`;
      ['FOR   STEER', 'N    001', '030  031', '060  059', 'E    089', '120  121', '150  150', 'S    181', '210  209', '240  240', 'W    271', '300  301', '330  329'].forEach((l, i) => c.fillText(l, w / 2, h * (0.18 + i * 0.064)));
    }),
    exLabel: card(0.07, 0.1, 2400, label('#f0efe9', '#a81812', ['FIRE', 'HALON 1211', 'PULL PIN', 'AIM LOW'])),
    hoodLabel: card(0.15, 0.05, 2000, label('#1f7a45', '#ffffff', ['SMOKE HOOD'])),
  };
};
