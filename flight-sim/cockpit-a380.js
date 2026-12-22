import * as THREE from 'three';
import * as kit from './aircraft.js';
import { Pen, pad, post, FACE, INK } from './deck-parts.js';
import { overhead } from './cockpit-a380-overhead.js';
import { dress, dressSeat, trimMaterials } from './deck-trim.js';

// A380 flight deck, laid out after the real one: two windscreen panes with a centre
// post and two side windows each side, eight identical displays, stacked standby
// instruments, landing gear and autobrake to the right of the engine display, engine
// masters behind the thrust levers, and a three-column overhead with the engine
// start selector, wipers and light switches at its front edge.
//
// Metres, with the captain's eye at the origin (+X starboard, +Y up, -Z nose).
const C = 0.55, // aircraft centreline
  FLOOR = -1.27,
  CEIL = 0.76,
  REAR = 1.35;
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Corners of the glass on the starboard side, from the centreline; port mirrors it.
const SILL = [v3(0, -0.42, -1.3), v3(1.0, -0.42, -1.02), v3(1.27, -0.33, -0.28), v3(1.32, -0.24, 0.34)];
const HEAD = [v3(0, 0.34, -0.66), v3(0.9, 0.34, -0.408), v3(1.09, 0.33, 0.02), v3(1.13, 0.3, 0.4)];
const at = (p, side) => v3(C + p.x * side, p.y, p.z);

/** What the weather on the glass needs to know about this windscreen. */
export const A380_SCREEN = {
  centre: C,
  sill: [-0.42, -1.3],
  across: [1, 0.28],
  up: [0.76, 0.64],
  pivots: [-0.62, 0.38],
  reach: 1.35,
};

const inward = (p, d) => p.clone().add(v3(C, 0, 0.1).sub(p).setY(0).normalize().multiplyScalar(d));

function shell(S, M) {
  const { quad, slab, rod, box } = kit;
  for (const side of [-1, 1]) {
    const B = SILL.map((p) => at(p, side)),
      T = HEAD.map((p) => at(p, side));
    for (let i = 0; i < 3; i++) {
      quad(S, B[i], B[i + 1], T[i + 1], T[i], M.glass);
      rod(S, B[i], B[i + 1], 0.013, M.trim);
      rod(S, T[i], T[i + 1], 0.016, M.trim);
    }
    // Pillars are light, like the rest of the lining, with a dark seal at the glass.
    post(S, B[1], T[1], 0.15, 0.02, M.trim);
    post(S, inward(B[1], 0.035), inward(T[1], 0.035), 0.125, 0.06, M.wall);
    post(S, B[2], T[2], 0.1, 0.02, M.trim);
    post(S, inward(B[2], 0.03), inward(T[2], 0.03), 0.08, 0.05, M.wall);
    post(S, B[3], T[3], 0.07, 0.03, M.trim);
    // Handle of the sliding window.
    const grip = inward(B[1].clone().lerp(B[2], 1), 0.065).setY(-0.16);
    pad(S, 0.022, 0.12, 0.03, grip.x, grip.y, grip.z, M.knob, 0.009);

    // Below the windows: a padded sill, then lining down to the floor.
    for (let i = 1; i < 3; i++) {
      const a = B[i],
        b = B[i + 1],
        ia = inward(a, 0.1).setY(a.y - 0.03),
        ib = inward(b, 0.1).setY(b.y - 0.03);
      quad(S, a, b, ib, ia, M.wall);
      quad(S, ia, ib, ib.clone().setY(FLOOR), ia.clone().setY(FLOOR), M.lower);
    }
    // Behind the last window.
    const e0 = v3(C + side * 1.34, -0.24, REAR),
      e1 = v3(C + side * 1.14, 0.34, REAR),
      i3 = inward(B[3], 0.1).setY(-0.27),
      ie = v3(C + side * 1.24, -0.27, REAR);
    quad(S, B[3], e0, e1, T[3], M.wall);
    quad(S, B[3], i3, ie, e0, M.wall);
    quad(S, i3, ie, ie.clone().setY(FLOOR), i3.clone().setY(FLOOR), M.lower);

    // Dark brow above the glass, then light lining rising to the overhead panel.
    const brow = T.map((p) => inward(p, 0.1).setY(p.y + 0.055));
    brow[0] = v3(C, 0.41, -0.585);
    for (let i = 0; i < 3; i++) quad(S, T[i], T[i + 1], brow[i + 1], brow[i], M.trim);
    const f0 = v3(C + side * 0.37, 0.45, -0.54),
      f1 = v3(C + side * 0.37, CEIL, 0.68),
      fm = f1.clone().lerp(f0, 0.45);
    quad(S, brow[0], brow[1], f0, v3(C, 0.45, -0.57), M.trim);
    quad(S, brow[1], brow[2], fm, f0, M.wall);
    quad(S, brow[2], brow[3], f1, fm, M.wall);
    quad(S, brow[3], e1, v3(C + side * 0.37, CEIL, REAR), f1, M.wall);
    quad(S, T[3], e1, e1.clone().setY(0.36), brow[3], M.trim);
    // Reading light and assist handle.
    const lamp = kit.cylinder(S, 0.02, 0.026, 0.045, C + side * 0.46, 0.5, -0.2, M.metal, 18);
    lamp.rotation.z = side * 0.5;
    pad(S, 0.03, 0.03, 0.22, C + side * 0.86, 0.45, 0.02, M.trim, 0.013);
  }
  // Centre post with the standby compass and the eye reference balls below it.
  post(S, v3(C, -0.42, -1.315), v3(C, 0.34, -0.675), 0.115, 0.01, M.trim);
  post(S, v3(C, -0.42, -1.28), v3(C, 0.34, -0.64), 0.085, 0.03, M.wall);
  const along = (t, off) => v3(C, -0.42 + 0.76 * t - 0.64 * off, -1.28 + 0.64 * t + 0.76 * off);
  const cp = along(0.87, 0.05);
  pad(S, 0.075, 0.065, 0.06, cp.x, cp.y, cp.z, M.knob, 0.015);
  const ball = along(0.66, 0.03);
  box(S, 0.06, 0.018, 0.014, ball.x, ball.y, ball.z, M.knob);
  const red = kit.satin(0xb3261e, 0.35),
    white = kit.satin(0xf2f2ee, 0.35);
  for (const i of [-1, 0, 1]) kit.sphere(S, 0.0062, 0.0062, 0.0062, ball.x + i * 0.018, ball.y, ball.z + 0.008, i ? red : white, 12);

  slab(S, C - 1.36, C + 1.36, FLOOR - 0.02, FLOOR, -1.0, REAR, M.floor);
  slab(S, C - 0.42, C + 0.42, CEIL, CEIL + 0.02, 0.6, REAR, M.wall);
  slab(S, C - 1.36, C + 1.36, FLOOR, CEIL, REAR, REAR + 0.03, M.wall);
  slab(S, C - 1.4, C + 1.4, FLOOR, -0.5, -1.0, -0.96, M.trim);
  // Cabin door with its spy hole, and the stowed observer's seat beside it.
  slab(S, C - 0.34, C + 0.34, FLOOR, 0.56, REAR - 0.015, REAR, M.door);
  for (const side of [-1, 1]) slab(S, C + side * 0.35 - 0.01, C + side * 0.35 + 0.01, FLOOR, 0.58, REAR - 0.025, REAR, M.trim);
  slab(S, C - 0.36, C + 0.36, 0.56, 0.58, REAR - 0.025, REAR, M.trim);
  pad(S, 0.1, 0.02, 0.035, C + 0.25, -0.24, REAR - 0.04, M.metal, 0.008);
  kit.cylinder(S, 0.012, 0.012, 0.02, C, 0.3, REAR - 0.02, M.metal, 16).rotation.x = Math.PI / 2;
  pad(S, 0.42, 0.6, 0.12, C + 0.78, -0.35, REAR - 0.1, M.seat, 0.04);
  pad(S, 0.4, 0.1, 0.42, C + 0.78, -0.78, REAR - 0.26, M.seat, 0.035);
}

function seat(S, M, x) {
  const { slab } = kit;
  slab(S, x - 0.2, x + 0.2, FLOOR, FLOOR + 0.03, -0.2, 0.62, M.metal);
  pad(S, 0.2, 0.34, 0.3, x, -1.07, 0.2, M.seatFrame, 0.03);
  pad(S, 0.5, 0.1, 0.5, x, -0.85, 0.13, M.seatFrame, 0.03);
  for (const s of [-1, 1]) pad(S, 0.1, 0.11, 0.46, x + s * 0.2, -0.765, 0.12, M.seatPad, 0.045).rotation.z = s * 0.18;
  pad(S, 0.33, 0.09, 0.47, x, -0.775, 0.11, M.seat, 0.035);
  const back = new THREE.Group();
  back.position.set(x, -0.75, 0.4);
  back.rotation.x = 0.16;
  S.add(back);
  pad(back, 0.5, 0.74, 0.07, 0, 0.36, 0.06, M.seatFrame, 0.03);
  pad(back, 0.32, 0.62, 0.07, 0, 0.35, 0.01, M.seat, 0.035);
  dressSeat(S, back, M, x, Math.sign(C - x));
  for (const s of [-1, 1]) pad(back, 0.11, 0.6, 0.12, s * 0.2, 0.34, -0.015, M.seatPad, 0.05);
  pad(back, 0.3, 0.19, 0.1, 0, 0.82, 0.02, M.seatPad, 0.045);
  // Harness over the shoulders, buckle, armrests.
  for (const s of [-1, 1]) {
    if (s * (C - x) > 0) {
      // Beside the pedestal it is folded up along the backrest: lowered, it would
      // lie across the parking brake and the speedbrake lever.
      pad(back, 0.06, 0.34, 0.065, s * 0.29, 0.36, 0.045, M.seatFrame, 0.027);
      continue;
    }
    pad(S, 0.07, 0.06, 0.34, x + s * 0.3, -0.57, 0.22, M.seatFrame, 0.027);
    pad(S, 0.03, 0.2, 0.05, x + s * 0.3, -0.68, 0.36, M.seatFrame, 0.012);
  }
}

export function cockpitA380() {
  const { LIT, box, slab, rod, cylinder, sphere, satin, legendPlane, tagAction, glowCap, halo } = kit;
  const cockpit = new THREE.Group();
  cockpit.name = 'A380 flight deck';
  const S = new THREE.Group(),
    base = kit.deckMaterials(),
    controls = [],
    instruments = [],
    animators = [],
    plates = [];
  const tint = (m, hex) => {
    m.color.setHex(hex);
    return m;
  };
  const M = {
    ...base,
    wall: tint(base.wall, 0x98a3ab),
    door: tint(base.pillar, 0x8b959d),
    panel: tint(base.panel, 0x5d676d),
    floor: tint(base.floor, 0x1d2126),
    seat: tint(base.door, 0x1a2434),
    seatPad: tint(base.plate, 0x3d464e),
    seatFrame: tint(base.seatFrame, 0x2c3238),
    lower: tint(base.console, 0x2a2b2d),
    trim: tint(base.frame, 0x1c1b1b),
    glare: tint(base.glare, 0x1b1b1c),
    cap: satin(0x101214, 0.38, 0.12),
    grey: satin(0x868d92, 0.5, 0.1),
    red: satin(0x7c1c18, 0.5),
    strap: satin(0x20242a, 0.8),
    ...trimMaterials(),
    wool: base.wool,
  };
  for (const m of [M.wall, M.lower, M.trim, M.glare]) m.side = THREE.DoubleSide;
  // The panels' own colour, for the flat bodies that painted faces sit on.
  const faced = { ...M, bezel: M.panel };

  const plate = (f, w, h, ppm, draw, { x = 0, y = 0, z = 0.0012 } = {}) => {
    const pen = new Pen(w, h, ppm).paint(draw);
    const m = new THREE.MeshStandardMaterial({ map: pen.face.texture, emissiveMap: pen.ink.texture, emissive: 0xfff0dc, emissiveIntensity: 0, roughness: 0.66, metalness: 0.06 });
    plates.push(m);
    return kit.flatPlane(f.s, w, h, x, y, z, m);
  };
  const frame = (x, y, z, rx = 0, ry = 0) => kit.deckFrame(S, cockpit, x, y, z, rx, ry);
  /** A black push-button that does nothing. */
  const blank = (f, x, y, w = 0.0185, h = 0.0185) => {
    box(f.s, w + 0.004, h + 0.004, 0.003, x, y, 0.0015, M.bezel);
    box(f.s, w, h, 0.008, x, y, 0.005, M.cap);
  };
  const round = (f, r, d, x, y, material, segments = 18, r2 = r) => (cylinder(f.s, r, r2, d, x, y, d / 2, material, segments).rotation.x = Math.PI / 2);
  const push = (f, spec) => kit.airbusPb(f, M, controls, { w: 0.0185, h: 0.0185, ...spec });
  const knob = (f, spec) => kit.deckKnob(f, { ...M, knob: M.grey }, controls, { r: 0.0095, depth: 0.016, ...spec });
  /** A knob that turns a value (see cockpit-mouse.js), and may also be pressed. */
  const dial = (f, value, { action, areas = [], rate, ...spec }) => {
    const pivot = knob(f, { ...spec, action: action || 'dial' }),
      tag = (o) => {
        o.name = spec.name;
        o.userData.action = action;
        o.userData.dial = value;
      };
    pivot.children.forEach(tag);
    // Its display window turns it too.
    for (const [x, y, w, h] of areas) tag(box(f.d, w, h, 0.004, x, y, 0.004, M.pick));
    animators.push((s) => (pivot.rotation.z = -(value === 'radarRange' ? Math.log2((s.wxRadar?.range || 40) / 10) * 0.628 - Math.PI / 2 : (s[value] || 0) * rate)));
  };
  /** A knob with no system behind it still says what it is. */
  const inert = (f, name, spec) => {
    knob(f, spec);
    const m = box(f.d, spec.r * 2.4, spec.r * 2.4, 0.02, spec.x, spec.y, 0.01, M.pick);
    m.name = name;
    m.userData.inert = true;
  };
  const drag = (lever, ...meshes) => meshes.forEach((m) => (m.userData.lever = lever));
  /** Glows while the guide points at an action. */
  const guided = (action, ring, extra) =>
    controls.push({
      action,
      indicator: () => false,
      set: (on, highlight, pulse) => {
        ring.visible = highlight;
        ring.material.opacity = 0.2 + 0.4 * pulse;
        extra?.(highlight, pulse);
      },
    });
  /** An unseen click area. */
  const touch = (f, action, name, x, y, w, h, z = 0.02) => {
    const area = box(f.d, w, h, z, x, y, z / 2, M.pick);
    tagAction(action, name, area);
    guided(action, halo(f.d, w + 0.008, h + 0.008, x, y, 0.003));
    return area;
  };
  const screen = (f, spec) => instruments.push(kit.displayUnit(f, faced, spec));
  /** A small self-lit picture redrawn only when `key` changes. */
  const live = (every, phase, t, key, draw) => {
    let last;
    instruments.push({
      every,
      phase,
      draw(s) {
        const next = key(s);
        if (next === last) return;
        last = next;
        draw(t.ctx, s);
        t.texture.needsUpdate = true;
      },
    });
  };

  shell(S, M);
  dress(S, M, {
    C, FLOOR, REAR, CEIL,
    sill: (side, i) => at(SILL[i], side),
    head: (side, i) => at(HEAD[i], side),
    // The room side of a pillar, foot and top.
    faces: (side, i) => [SILL, HEAD].map((p) => inward(at(p[i], side), i === 1 ? 0.035 : 0.03)),
    // A point on the lining under the windows: t runs aft from the first pillar, dy down from the sill.
    wall(side, t, dy, off) {
      const i = Math.min(1, Math.floor(t)),
        [a, b] = [i + 1, i + 2].map((k) => inward(at(SILL[k], side), 0.1 + off));
      return a.lerp(b, t - i).add(v3(0, -0.03 - dy, 0));
    },
  });
  seat(S, M, 0);
  seat(S, M, 2 * C);

  // ---- Glareshield ----------------------------------------------------------
  // A dark padded hood, raised over the autoflight panel and lower before each pilot.
  const hood = [[-1.02, -0.45, -0.9], [-0.9, -0.335, -0.69], [-0.46, -0.3, -0.685], [-0.36, -0.25, -0.665], [0, -0.245, -0.665], [0.36, -0.25, -0.665], [0.46, -0.3, -0.685], [0.9, -0.335, -0.69], [1.02, -0.45, -0.9]];
  for (let i = 0; i < hood.length - 1; i++) {
    const [a, b] = [hood[i], hood[i + 1]].map(([x, y, z]) => v3(C + x, y, z)),
      [ab, bb] = [hood[i], hood[i + 1]].map(([x]) => v3(C + x, -0.425, -1.3 + 0.28 * Math.min(1, Math.abs(x)))),
      ridge = (p, q) => p.clone().lerp(q, 0.14).setY(p.y + 0.004);
    kit.quad(S, ridge(a, ab), ridge(b, bb), bb, ab, M.glare);
    kit.quad(S, a, b, ridge(b, bb), ridge(a, ab), M.glare);
    rod(S, a, b, 0.009, M.glare);
    sphere(S, 0.009, 0.009, 0.009, b.x, b.y, b.z, M.glare, 10);
  }
  for (const side of [-1, 1]) slab(S, C + side * 0.61 - 0.28, C + side * 0.61 + 0.28, -0.405, -0.33, -0.82, -0.72, M.trim);
  slab(S, C - 0.345, C + 0.345, -0.385, -0.25, -0.82, -0.71, M.trim);

  // Autoflight control panel between the two EFIS panels.
  const AFS = frame(C, -0.304, -0.6895, -0.12),
    AW = 0.268,
    AH = 0.104;
  slab(AFS.s, -0.34, 0.34, -0.054, 0.054, -0.02, 0, M.panel);
  const ax = (v) => ((v - 512) / 1024) * AW,
    ay = (v) => ((201 - v) / 403) * AH;
  plate(AFS, AW, AH, 3800, (p) => {
    for (const [l, x, y] of [['MACH', 85, 32], ['SPD', 166, 32], ['TRUE', 282, 32], ['MAG', 381, 32], ['HDG', 474, 28], ['V/S', 541, 28], ['TRK', 480, 105], ['FPA', 542, 105], ['METER', 752, 32], ['100', 632, 206], ['1000', 755, 206], ['UP', 836, 220], ['DN', 836, 305]]) p.text(l, ax(x), ay(y), 3);
    for (const x of [416, 603]) p.line([[ax(x), ay(200)], [ax(x), ay(388)]], 0.5);
    p.scale(ax(120), ay(262), 0.0145, 0, 360);
    p.scale(ax(690), ay(262), 0.0145, 0, 360);
    // The twelve-pointed star around the heading knob.
    for (const turn of [0, 30, 60]) p.line([0, 90, 180, 270, 360].map((a) => [ax(333) + Math.sin(((a + turn) * Math.PI) / 180) * 0.0182, ay(262) + Math.cos(((a + turn) * Math.PI) / 180) * 0.0182]), 0.35);
    p.scale(ax(915), ay(262), 0.0155, 235, 305);
  });
  for (const x of [118, 333, 687]) round(AFS, 0.0042, 0.006, ax(x), ay(32), M.cap);
  round(AFS, 0.0052, 0.006, ax(510), ay(65), M.cap);
  const lcd = kit.canvas(1024, 128),
    lcdMat = new THREE.MeshBasicMaterial({ map: lcd.texture, toneMapped: false });
  [235, 785].forEach((x, i) => {
    const g = new THREE.PlaneGeometry(0.0975, 0.0225),
      uv = g.attributes.uv;
    for (let j = 0; j < uv.count; j++) uv.setX(j, (i + uv.getX(j)) / 2);
    const m = new THREE.Mesh(g, lcdMat);
    m.position.set(ax(x), ay(125), 0.003);
    AFS.d.add(m);
    box(AFS.s, 0.101, 0.026, 0.002, ax(x), ay(125), 0.0012, M.bezel);
  });
  const climb = (s) => (s.ap && !s.altHold && !s.approach ? Math.round(((s.vs || 0) * 196.85) / 100) * 100 : null);
  live(3, 1, lcd, (s) => [kit.displayPower(s), Math.round(s.targetSpeed || 0), s.nav, Math.round(s.targetHdg || 0), Math.round(s.targetAlt || 0), s.autothrottle, s.speedManaged, s.approach, climb(s)].join(), (ctx, s) => {
    const on = kit.displayPower(s),
      lateral = s.nav || s.approach,
      fpm = climb(s),
      ink = '#e6edf2';
    ctx.fillStyle = on ? '#0c1320' : '#07090b';
    ctx.fillRect(0, 0, 1024, 128);
    if (!on) return;
    const say = (label, x, value, right, dot) => {
      kit.text(ctx, label, x, 26, 27, ink, 'left', 'bold');
      kit.text(ctx, value, right, 82, 70, ink, 'right', 'bold');
      if (dot) kit.circle(ctx, right + 22, 82, 8, null, 1, ink);
    };
    say('SPD', 70, String(Math.round(s.targetSpeed || 0)).padStart(3, '0'), 212, s.autothrottle && s.speedManaged);
    say('HDG', 318, lateral ? '---' : String(Math.round(s.targetHdg || 0) % 360).padStart(3, '0'), 446, lateral);
    say('ALT', 590, String(Math.round(s.targetAlt || 0)).padStart(5, '0'), 772, s.approach);
    say('V/S', 850, fpm === null ? '-----' : (fpm < 0 ? '-' : '+') + String(Math.abs(fpm)).padStart(4, '0'), 1004, false);
  });
  const windows = ay(125);
  dial(AFS, 'targetSpeed', { action: 'managed', name: 'Speed knob', x: ax(120), y: ay(262), r: 0.0098, rate: 0.2, areas: [[ax(140), windows, 0.046, 0.0225]] });
  dial(AFS, 'targetHdg', { action: 'hdgHold', name: 'Heading knob', x: ax(333), y: ay(262), r: 0.0098, rate: 0.2, areas: [[ax(331), windows, 0.046, 0.0225]] });
  dial(AFS, 'targetAlt', { name: 'Altitude knob', x: ax(690), y: ay(262), r: 0.0098, rate: 0.002, areas: [[ax(692), windows, 0.048, 0.0225]] });
  inert(AFS, 'Vertical speed knob', { x: ax(915), y: ay(262), r: 0.0098 });
  const fcu = (action, name, label, x, y) => kit.fcuPb(AFS, M, controls, { action, name, label, x: ax(x), y: ay(y), w: 0.0165, h: 0.0155 });
  fcu(undefined, 'Flight directors', 'FD', 510, 172);
  fcu('ap', 'Autopilot 1', 'AP1', 468, 265);
  fcu('ap', 'Autopilot 2', 'AP2', 554, 265);
  fcu('autothrottle', 'Autothrust', 'A/THR', 510, 352);
  fcu('nav', 'LOC (follow the route)', 'LOC', 333, 362);
  fcu('altHold', 'Altitude hold', 'ALT', 690, 362);
  fcu('approach', 'Approach', 'APPR', 905, 362);

  // EFIS control panels, the baro window outboard.
  const baro = kit.canvas(128, 80),
    baroMat = new THREE.MeshBasicMaterial({ map: baro.texture, toneMapped: false }),
    filter = kit.canvas(512, 96),
    filterMat = new THREE.MeshBasicMaterial({ map: filter.texture, toneMapped: false });
  const lcdBack = (ctx, on) => {
    ctx.fillStyle = on ? '#0c1320' : '#07090b';
    ctx.fillRect(0, 0, 512, 128);
  };
  live(8, 3, baro, kit.displayPower, (ctx, s) => {
    lcdBack(ctx, kit.displayPower(s));
    if (!kit.displayPower(s)) return;
    kit.text(ctx, 'QNH', 10, 18, 18, '#e6edf2', 'left', 'bold');
    kit.text(ctx, '1013', 64, 52, 42, '#e6edf2', 'center', 'bold');
  });
  live(8, 4, filter, kit.displayPower, (ctx, s) => {
    lcdBack(ctx, kit.displayPower(s));
    if (!kit.displayPower(s)) return;
    ['CSTR', 'WPT', 'VORD', 'NDB', 'ARPT'].forEach((v, i) => kit.text(ctx, v, 52 + i * 102, 24, 27, '#e6edf2', 'center', 'bold'));
    ['-D-', 'WX', 'TERR', 'TRAF', '-<='].forEach((v, i) => kit.text(ctx, v, 52 + i * 102, 72, 27, '#e6edf2', 'center', 'bold'));
  });
  for (const side of [-1, 1]) {
    const EF = frame(C + side * 0.236, -0.304, -0.6895, -0.12),
      w = 0.196;
    const ex = (v) => side * ((495 - v) / 990) * w,
      ey = (v) => ((264 - v) / 529) * AH;
    plate(EF, w, AH, 3800, (p) => {
      p.text('in Hg', side < 0 ? ex(86) : ex(232), ey(278), 2.8);
      p.text('hPa', side < 0 ? ex(230) : ex(86), ey(278), 2.8);
      p.line([[ex(281), ey(252)], [ex(281), ey(505)]], 0.5);
      const turn = (x, names) => names.forEach((n, i) => {
        const a = ((-90 + (180 * i) / (names.length - 1)) * Math.PI) / 180;
        p.text(n, ex(x) + Math.sin(a) * 0.0215, ey(448) + Math.cos(a) * 0.0165, 2.6);
      });
      turn(433, ['LS', 'VOR', 'NAV', 'ARC', 'PLAN']);
      turn(805, ['10', '20', '40', '80', '160', '320']);
      p.text('ZOOM', ex(805) - 0.021, ey(498), 2.6);
    });
    box(EF.s, 0.037, 0.0235, 0.002, ex(165), ey(163), 0.0012, M.bezel);
    kit.flatPlane(EF.d, 0.034, 0.021, ex(165), ey(163), 0.0026, baroMat);
    box(EF.s, 0.122, 0.0245, 0.002, ex(617), ey(163), 0.0012, M.bezel);
    kit.flatPlane(EF.d, 0.119, 0.0215, ex(617), ey(163), 0.0026, filterMat);
    for (const x of [368, 491, 615, 737, 860]) for (const y of [48, 282]) blank(EF, ex(x), ey(y), 0.0165, 0.0115);
    for (const [x, y] of [[110, 48], [214, 48], [109, 480], [212, 480]]) blank(EF, ex(x), ey(y), 0.0165, 0.0125);
    inert(EF, 'Altimeter setting knob', { x: ex(158), y: ey(360), r: 0.0098 });
    inert(EF, 'Map mode knob', { x: ex(433), y: ey(448), r: 0.0088 });
    dial(EF, 'radarRange', { name: 'Map range knob', x: ex(805), y: ey(448), r: 0.0088 });

    // Outboard wing: chronometer, sidestick priority, master warning and caution.
    const WG = frame(C + side * 0.6, -0.352, -0.7005, -0.1),
      X = (d) => -side * (0.25 - d); // d: distance out from the centre panels
    slab(WG.s, -0.25, 0.25, -0.036, 0.036, -0.03, 0, M.panel);
    plate(WG, 0.5, 0.072, 3000, (p) => {
      p.text('CHRONO', X(0.036), 0.0295, 3);
      p.text('SIDESTICK\nPRIORITY', X(0.036), 0.001, 2.6);
      p.text('FLOOD LT', X(0.375), 0.025, 2.8);
      p.seam(X(0.285), -0.034, X(0.285), 0.034);
    });
    round(WG, 0.007, 0.007, X(0.036), 0.0175, M.cap);
    const lamp = (text, d, y) => {
      const mat = new THREE.MeshBasicMaterial({ map: kit.legendTexture(text, 1.25, 'bold', true), toneMapped: false, color: LIT.dim.clone() });
      box(WG.s, 0.028, 0.024, 0.006, X(d), y, 0.003, M.bezel);
      kit.flatPlane(WG.d, 0.0245, 0.0205, X(d), y, 0.0065, mat);
      return mat;
    };
    const warn = lamp('MASTER\nWARN', 0.082, 0.0155),
      caut = lamp('MASTER\nCAUT', 0.082, -0.0155);
    lamp(side < 0 ? 'CAPT' : 'F/O', 0.036, -0.0205);
    const land = lamp('AUTO\nLAND', 0.245, 0);
    blank(WG, X(0.325), 0);
    knob(WG, { x: X(0.375), y: 0, r: 0.0088 });
    round(WG, 0.008, 0.008, X(0.43), 0, M.cap);
    animators.push((s, pulse, blink) => {
      const w = Boolean(s.warning || s.stall || s.overspeed),
        f = Object.values(s.failures || {}).some(Boolean);
      warn.color.copy(w && blink < 0.75 ? LIT.red : LIT.dim);
      caut.color.copy(f && !w ? LIT.amber : LIT.dim);
      land.color.copy(s.approach && f && blink < 0.75 ? LIT.red : LIT.dim);
    });
  }

  // ---- Main instrument panel ------------------------------------------------
  const MIP = frame(C, -0.512, -0.748, -0.2);
  const mx = (v) => (v - 713) * 0.00119,
    my = (v) => (224 - v) * 0.00119;
  slab(MIP.s, -0.705, 0.705, -0.118, 0.118, -0.05, -0.0005, M.panel);
  plate(MIP, 1.41, 0.236, 1500, (p) => {
    for (const x of [512, 642, 783, 912]) p.seam(mx(x), -0.118, mx(x), 0.118);
    p.text('SWITCHING', mx(539), my(176), 4);
    for (const [y, name] of [[194, 'ATT HDG'], [234, 'AIR DATA'], [274, 'FMS']]) {
      p.text(name, mx(539), my(y), 3.4);
      p.scale(mx(539), my(y + 19), 0.0125, -42, 42);
    }
    p.text('L/G\nGRVTY', mx(567), my(305), 3.2);
    // Right of the engine display: gear lights, brakes, autobrake, gear lever, clock.
    p.text('L/G', mx(819), my(143), 4);
    p.group(mx(788), my(240), mx(908), my(191), 'AUTO BRK');
    p.text('RTO', mx(806), my(219), 3);
    p.scale(mx(856), my(221), 0.0125, -110, 60, [[0, 'OFF', 2.4], [0.38, 'LO', 2.6], [0.68, '3', 2.6], [1, 'HI', 2.6]]);
    p.text('A-SKID', mx(892), my(212), 2.8);
    p.group(mx(788), my(317), mx(837), my(243));
    p.text('UP', mx(823), my(250), 3.6);
    p.text('DOWN', mx(823), my(310), 3.2);
    for (const [tip, tail] of [[256, 276], [303, 283]]) {
      const d = tip < tail ? -0.004 : 0.004;
      p.line([[mx(823), my(tail)], [mx(823), my(tip)]], 1);
      p.line([[mx(823) - 0.004, my(tip) + d], [mx(823), my(tip)], [mx(823) + 0.004, my(tip) + d]], 1);
    }
    for (const side of [-1, 1]) {
      const X = (v) => -side * mx(v);
      for (const [x, y, name] of [[143, 173, 'PFD DU'], [195, 173, 'PFD/ND'], [138, 203, 'LOUDSPKR'], [195, 203, 'ND DU']]) p.text(name, X(x), my(y), 2.8);
      p.text('RECONF', X(169), my(224), 2.6);
      p.line([[X(124), my(230)], [X(212), my(230)]], 0.4);
    }
  });
  const du = { w: 0.15, h: 0.2, cw: kit.DU_W, ch: kit.DU_H, bezel: 0.016 };
  for (const [x, name, drawer, every, phase] of [
    [290, 'Captain PFD', kit.drawPfdDu, 2, 0],
    [434, 'Captain ND', kit.drawNdDu, 3, 1],
    [713, 'Engine and warning display', kit.drawEwd, 3, 2],
    [992, 'First officer ND', kit.drawNdDu, 3, 0],
    [1136, 'First officer PFD', kit.drawPfdDu, 2, 1],
  ])
    screen(MIP, { ...du, x: mx(x), y: 0, drawer, name, every, phase });
  // Standby flight and navigation displays, one above the other.
  for (const [y, drawer, name, every, phase] of [[172, kit.drawSfd, 'Standby flight display', 4, 3], [242, kit.drawSnd, 'Standby navigation display', 6, 2]]) {
    instruments.push(kit.displayUnit(MIP, M, { x: mx(594), y: my(y), w: 0.064, h: 0.064, cw: 256, ch: 256, drawer, name, every, phase, bezel: 0.012 }));
    round(MIP, 0.0055, 0.03, mx(624), my(y + 27), M.grey, 14);
  }
  for (const y of [213, 253, 293]) knob(MIP, { x: mx(539), y: my(y), r: 0.009 });
  // Gravity extension, behind a striped guard.
  box(MIP.s, 0.05, 0.03, 0.014, mx(606), my(304), 0.007, M.bezel);
  const stripes = kit.canvas(96, 32);
  stripes.ctx.fillStyle = '#e0a21c';
  stripes.ctx.fillRect(0, 0, 96, 32);
  for (let i = -1; i < 6; i++) kit.path(stripes.ctx, [[i * 20, 40], [i * 20 + 24, -8]], '#16130c', 8);
  stripes.texture.needsUpdate = true;
  kit.flatPlane(MIP.s, 0.036, 0.011, mx(606), my(307), 0.0143, new THREE.MeshStandardMaterial({ map: stripes.texture, roughness: 0.6 }));

  // Loudspeaker cover: a disc drilled in rings.
  const holes = kit.canvas(256, 256);
  for (let r = 1; r < 13; r++)
    for (let i = 0; i < r * 6; i++) {
      const a = (i / (r * 6)) * Math.PI * 2 + r * 0.2;
      kit.circle(holes.ctx, 128 + Math.cos(a) * r * 9.8, 128 + Math.sin(a) * r * 9.8, 3.1, null, 1, '#050607');
    }
  holes.texture.needsUpdate = true;
  holes.texture.anisotropy = 8;
  const speaker = new THREE.MeshStandardMaterial({ map: holes.texture, transparent: true, depthWrite: false, roughness: 0.9 });

  // Landing gear lights: wing, body, body, wing.
  const gearLamps = [-1.5, -0.5, 0.5, 1.5].map((i) => {
    const mat = new THREE.MeshBasicMaterial({ map: kit.legendTexture('▼', 1), toneMapped: false, transparent: true, color: LIT.dim.clone() });
    box(MIP.s, 0.0165, 0.018, 0.005, mx(819) + i * 0.0178, my(181), 0.0025, M.bezel);
    kit.flatPlane(MIP.d, 0.0135, 0.0135, mx(819) + i * 0.0178, my(181), 0.0055, mat);
    return mat;
  });
  blank(MIP, mx(819), my(158));
  const brakes = kit.canvas(128, 128);
  kit.flatPlane(MIP.d, 0.041, 0.041, mx(879), my(163), 0.004, new THREE.MeshBasicMaterial({ map: brakes.texture, color: 0xb8b8b8 }));
  box(MIP.s, 0.046, 0.046, 0.003, mx(879), my(163), 0.0015, M.bezel);
  const braking = (s) => (s.brake ? 0.95 : clamp(s.brakeInput || 0, 0, 1) * 0.85),
    supply = (s) => (s.hyd || s.greenPump || s.yellowPump || s.brake ? 0.8 : 0.35);
  live(6, 5, brakes, (s) => braking(s).toFixed(2) + supply(s), (ctx, s) => {
    ctx.fillStyle = '#0d1012';
    ctx.fillRect(0, 0, 128, 128);
    kit.text(ctx, 'ACCU', 64, 20, 14, INK, 'center', 'bold');
    kit.text(ctx, 'BRAKES', 64, 111, 14, INK, 'center', 'bold');
    const dial = (from, to, colour, w, r) => {
      ctx.beginPath();
      ctx.arc(64, 64, r, from, to);
      ctx.strokeStyle = colour;
      ctx.lineWidth = w;
      ctx.stroke();
    };
    dial(-2.6, -0.54, INK, 2, 50);
    dial(-1.2, -0.6, '#54d06b', 6, 46);
    dial(0.54, 2.6, INK, 2, 50);
    const hand = (a) => kit.path(ctx, [[64 + Math.cos(a) * 8, 64 + Math.sin(a) * 8], [64 + Math.cos(a) * 42, 64 + Math.sin(a) * 42]], '#f5c04a', 4);
    hand(-2.6 + supply(s) * 2);
    hand(2.6 - braking(s) * 2);
  });
  // Gear lever: a wheel-shaped handle that travels in a slot.
  slab(MIP.s, mx(797), mx(811), my(311), my(252), 0, 0.0025, M.bezel);
  const gear = new THREE.Group();
  gear.position.set(mx(804), my(298), 0);
  MIP.d.add(gear);
  const tyre = satin(0xe6e8e6, 0.42, 0.05);
  box(gear, 0.006, 0.006, 0.04, 0, 0, 0.02, M.metal);
  const wheel = cylinder(gear, 0.0125, 0.0125, 0.016, 0, 0, 0.045, tyre, 24);
  wheel.rotation.z = Math.PI / 2;
  const gearArea = box(gear, 0.035, 0.05, 0.06, 0, 0, 0.03, M.pick);
  tagAction('gear', 'Landing gear lever', wheel, gearArea);
  drag('gear', wheel, gearArea);
  controls.push({
    action: 'gear',
    mat: tyre,
    cap: wheel,
    indicator: (s) => (s.gearTarget ?? s.gear) > 0.5,
    set(down, highlight, pulse, s) {
      gear.position.y += (my(down ? 298 : 265) - gear.position.y) * 0.25;
      const g = s.gear ?? 1,
        on = kit.displayPower(s);
      for (const l of gearLamps) l.color.copy(!on ? LIT.dim : g > 0.99 ? LIT.green : g > 0.01 ? LIT.red : LIT.dim);
      glowCap(tyre, highlight, pulse);
    },
  });
  blank(MIP, mx(824), my(219));
  knob(MIP, { action: 'autobrake', name: 'Autobrake selector', x: mx(856), y: my(221), r: 0.0095, angles: [1.92, 0.6] });
  kit.toggleSwitch(MIP, M, controls, { name: 'Anti-skid', x: mx(892), y: my(226), size: 0.75, indicator: () => true });
  // Clock: chronometer, UTC and elapsed time.
  const clock = kit.canvas(128, 160);
  box(MIP.s, 0.056, 0.068, 0.006, mx(873), my(279), 0.003, M.bezel);
  kit.flatPlane(MIP.d, 0.046, 0.0575, mx(873), my(279), 0.0065, new THREE.MeshBasicMaterial({ map: clock.texture, toneMapped: false }));
  const hm = (m) => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(Math.floor(m) % 60).padStart(2, '0'),
    utc = () => ((((cockpit.userData.utc ?? 0) % 24) + 24) % 24) * 60;
  live(12, 7, clock, (s) => kit.displayPower(s) + hm((s.clock || 0) / 60) + hm(utc()), (ctx, s) => {
    ctx.fillStyle = '#0a0d10';
    ctx.fillRect(0, 0, 128, 160);
    if (!kit.displayPower(s)) return;
    [['CHR', '00:00'], ['UTC', hm(utc())], ['ET', hm((s.clock || 0) / 60)]].forEach(([label, value], i) => {
      kit.text(ctx, label, 8, 14 + i * 53, 13, '#9fb0ba', 'left', 'bold');
      kit.text(ctx, value, 118, 34 + i * 53, 32, '#e6edf2', 'right', 'bold');
    });
  });
  for (const side of [-1, 1]) {
    const X = (v) => -side * mx(v);
    for (const [x, y] of [[143, 187], [195, 187], [138, 216], [195, 216]]) knob(MIP, { x: X(x), y: my(y), r: 0.0072, depth: 0.012 });
    for (const y of [184, 212]) round(MIP, 0.0052, 0.007, X(169), my(y), M.cap, 16);
    // Loudspeaker.
    round(MIP, 0.037, 0.003, X(168), my(271), M.seatPad, 40);
    kit.flatPlane(MIP.s, 0.07, 0.07, X(168), my(271), 0.0034, speaker);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.0018, 8, 40), M.panel);
    rim.position.set(X(168), my(271), 0.003);
    MIP.s.add(rim);
  }

  // ---- Lower centre displays: MFD, system display, MFD ------------------------
  const LCP = frame(C, -0.728, -0.662, -0.72);
  slab(LCP.s, -0.265, 0.265, -0.112, 0.112, -0.04, -0.0005, M.panel);
  for (const [x, name, drawer, every, phase, action] of [
    [-0.171, 'Captain MFD', kit.drawMfd, 6, 4, 'fms'],
    [0, 'System display', kit.drawSd, 5, 3, 'systems'],
    [0.171, 'First officer MFD', kit.drawMfd, 6, 1, 'fms'],
  ])
    screen(LCP, { ...du, x, y: 0, drawer, name, every, phase, action });

  // ---- Below the main panel: sliding tables, footrests, pedals -----------------
  const pedals = [];
  for (const x of [0, 2 * C]) {
    box(S, 0.36, 0.018, 0.1, x, -0.652, -0.72, M.trim);
    pad(S, 0.11, 0.028, 0.05, x, -0.672, -0.66, M.lower, 0.01);
    pad(S, 0.14, 0.3, 0.3, x, -1.15, -0.74, M.lower, 0.02);
    for (const side of [-1, 1]) {
      const g = new THREE.Group();
      g.position.set(x + side * 0.145, -1.02, -0.74);
      cockpit.add(g);
      pad(g, 0.13, 0.24, 0.03, 0, 0, 0, M.seatPad, 0.012).rotation.x = -0.5;
      box(g, 0.025, 0.2, 0.025, 0, 0.06, -0.1, M.metal);
      pedals.push({ g, side });
    }
  }

  // ---- Centre pedestal ----------------------------------------------------------
  // Local frame: +x starboard, +y towards the nose, +z up.
  const PK = 0.000485,
    PD = frame(C, -0.812, -0.078, -Math.PI / 2 + 0.05);
  const px = (v) => (v - 655) * PK,
    py = (v) => (950 - v) * PK;
  slab(S, C - 0.285, C + 0.285, FLOOR, -0.855, -0.54, -0.09, M.trim);
  slab(S, C - 0.255, C + 0.255, FLOOR, -0.865, -0.09, 0.37, M.trim);
  slab(PD.s, px(68), px(1242), py(975), py(0), -0.03, -0.0005, M.panel);
  slab(PD.s, px(125), px(1185), py(1880), py(975), -0.03, -0.0005, M.panel);
  const SHIFT = 828; // from the captain's radio panel to the first officer's
  plate(PD, 1174 * PK, 975 * PK, 2600, (p) => {
    const oy = (py(0) + py(975)) / 2,
      X = px,
      Y = (v) => py(v) - oy;
    p.seam(X(68), Y(497), X(1242), Y(497));
    for (const x of [407, 896]) p.seam(X(x), Y(975), X(x), Y(497));
    for (const shift of [0, 747]) {
      const K = (a, b, w, h, l, mm) => p.key(X(a + shift), Y(b), w * PK, h * PK, l, mm);
      for (const [l, a, b] of [['ESC', 125, 54], ['DIR', 229, 54], ['PERF', 271, 54], ['INIT', 313, 54], ['NAV\nAID', 355, 54], ['MAIL\nBOX', 399, 54], ['CLR\nINFO', 122, 86], ['F-PLN', 229, 86], ['DEST', 272, 86], ['SEC\nINDEX', 314, 86], ['SURV', 356, 86], ['ATC\nCOM', 399, 86], ['ND', 437, 86]]) K(a, b, 34, 26, l, 3.4);
      for (const [l, a, b] of [['▲', 176, 48], ['◀', 156, 68], ['▶', 196, 68], ['▼', 176, 88]]) K(a, b, 20, 20, l, 4);
      ['QWERTYUIOP', 'ASDFGHJKL', '/ZXCVBNM'].forEach((r, j) => [...r].forEach((c, i) => K([105, 123, 111][j] + i * 33.5, 121 + j * 33, 25, 25, c, 5.5)));
      for (const [l, a, b, w] of [['←', 445, 121, 30], ['', 428, 153, 30], ['SP', 383, 187, 26], ['ENT', 421, 187, 34]]) K(a, b, w, 22, l, 3.6);
      ['123', '456', '789', '.0±'].forEach((r, j) => [...r].forEach((c, i) => K(367 + i * 33, 226 + j * 31, 24, 24, c, 5)));
      for (const [a, b] of [[372, 348], [430, 348], [367, 378], [400, 378], [433, 378]]) K(a, b, 25, 20, '');
      if (!shift) p.line([[X(86), Y(207)], [X(348), Y(207)], [X(348), Y(402)]], 0.6);
      else p.line([[X(1218), Y(207)], [X(957), Y(207)], [X(957), Y(402)]], 0.6);
      for (const [x, l] of [[372, 'CCD'], [430, 'KBD']]) {
        p.text(l, X(x + (shift ? 503 : 0)), Y(434), 3.4);
        p.text('OFF', X(x + 14 + (shift ? 503 : 0)), Y(480), 3);
      }
    }
    for (const shift of [0, SHIFT]) radioFace(p, X, Y, shift);
    p.text('ENG\nMASTER', X(652), Y(684), 6.5);
    [473, 590, 707, 823].forEach((x, i) => {
      p.text('ON', X(x - 32), Y(605), 4);
      p.text('OFF', X(x - 34), Y(650), 4);
      p.text(i + 1, X(x + 10), Y(675), 4.6);
      p.line([[X(x - 16), Y(600)], [X(x + 32), Y(600)], [X(x + 32), Y(655)]], 0.5);
    });
    // Warning display control panel.
    for (const [l, a, b] of [['T.O\nCONFIG', 488, 739], ['C/L', 552, 739], ['✓', 628, 739], ['✓', 676, 739], ['ABN\nPROC', 750, 739], ['EMER\nCANC', 808, 739], ['ENG', 445, 779], ['BLEED', 495, 779], ['PRESS', 545, 779], ['EL/AC', 593, 779], ['△', 652, 779], ['FUEL', 708, 779], ['HYD', 758, 779], ['C/B', 856, 779], ['APU', 445, 813], ['COND', 495, 813], ['DOOR', 545, 813], ['EL/DC', 593, 813], ['▽', 652, 813], ['WHEEL', 708, 813], ['F/CTL', 758, 813], ['ALL', 856, 813], ['CLEAR', 444, 861], ['RCL\nLAST', 519, 859], ['VIDEO', 593, 847], ['STS', 652, 859], ['MORE', 710, 859], ['RCL', 760, 859], ['CLEAR', 858, 861]]) p.key(X(a), Y(b), 36 * PK, 22 * PK, l, 3.1);
    for (const [l, x] of [['VIDEO', 594], ['EWD DU', 736], ['SD DU', 829]]) p.text(l, X(x), Y(893), 4);
    p.line([[X(425), Y(881)], [X(880), Y(881)]], 0.5);
    p.line([[X(687), Y(890)], [X(687), Y(960)]], 0.5);
    for (const x of [736, 828]) {
      p.scale(X(x), Y(929), 0.0135, -110, 110);
      p.text('OFF', X(x - 36), Y(955), 3);
      p.text('BRT', X(x + 36), Y(955), 3);
    }
  }, { y: (py(0) + py(975)) / 2 });

  function radioFace(p, X, Y, shift) {
    const K = (a, b, l, w = 32, h = 22, mm = 3.2) => p.key(X(a + shift), Y(b), w * PK, h * PK, l, mm);
    ['VHF', 'HF', 'TEL', 'SQWK', '', 'MENU', 'NAV'].forEach((l, i) => K(126 + i * 38, 517, l));
    for (const y of [566, 607, 649]) {
      K(384, y, '—', 22, 20, 5);
      K(93, y, '○', 20, 20, 5);
    }
    K(90, 681, 'MSG\nCLR', 24, 22, 2.8);
    K(381, 683, 'RST', 22, 18, 2.8);
    p.box(X(242 + shift), Y(624), 228 * PK, 140 * PK, '#0b0d10', '#2c353d', 0.003);
    for (const [y, names] of [[718, ['VHF1', 'HF1', 'TEL1']], [801, ['VHF2', 'HF2', 'TEL2']]])
      names.forEach((n, i) => {
        K(116 + i * 39, y, 'CALL', 32, 20, 2.8);
        p.text(n, X(111 + shift + i * 39), Y(y + 18), 2.4);
      });
    ['123', '456', '789', '.0C'].forEach((r, j) => [...r].forEach((c, i) => K(231 + i * 33, 718 + j * 28.5, c, 24, 24, 4.5)));
    K(329, 773, '↑', 20, 22, 5);
    K(329, 802, '↓', 20, 22, 5);
    K(369, 790, '', 30, 22);
    ['MECH', 'ATT', ''].forEach((l, i) => K(231 + i * 39, 841, l, 32, 20, 2.8));
    K(358, 841, 'VOICE', 32, 20, 2.8);
    p.text('INT      CAB      PA', X(270 + shift), Y(859), 2.6);
    K(113, 882, 'CALL', 32, 20, 2.8);
    p.text('INT', X(149 + shift), Y(871), 2.8);
    p.text('RAD', X(149 + shift), Y(911), 2.8);
    K(243, 921, 'STBY', 36, 26, 3.2);
    p.text('RAD\nNAV', X(277 + shift), Y(926), 2.6);
    for (const [l, x, y] of [['ADF', 300, 901], ['VOR', 354, 901], ['MKR', 354, 928]]) p.text(l, X(x + shift), Y(y), 2.6);
  }

  plate(PD, 1060 * PK, 905 * PK, 2600, (p) => {
    const oy = (py(975) + py(1880)) / 2,
      X = px,
      Y = (v) => py(v) - oy;
    for (const y of [1226, 1497]) p.seam(X(125), Y(y), X(1185), Y(y));
    for (const x of [482, 824]) p.seam(X(x), Y(1497), X(x), Y(975));
    p.seam(X(476), Y(1880), X(476), Y(1497));
    p.text('SPEED\nBRAKE', X(250), Y(1108), 8);
    p.text('GND SPLR ARMED', X(391), Y(1005), 3.6);
    for (const side of [-1, 1]) {
      const x = 391 + side * 36;
      p.line([[X(x), Y(1182)], [X(x), Y(1042)]], 0.5);
      for (const [y, l] of [[1042, 'RET'], [1077, ''], [1111, '1/2'], [1146, ''], [1182, 'FULL']]) {
        p.line([[X(x), Y(y)], [X(x - side * 8), Y(y)]], 0.5);
        if (l) p.text(l, X(x + side * 8), Y(y), 4, side < 0 ? 'right' : 'left');
      }
    }
    p.box(X(391), Y(1115), 26 * PK, 178 * PK, '#08090a', '#26303a', 0.005);
    // Weather radar, terrain and traffic.
    p.text('TCAS', X(652), Y(996), 6);
    for (const [x, who] of [[538, 'C\nA\nP\nT'], [763, 'F\n/\nO']]) {
      p.text('WXR', X(x), Y(990), 4.4);
      for (const [y, l] of [[1032, 'ELEVN'], [1101, 'GAIN'], [1172, 'VD AZIM']]) {
        p.text(l, X(x), Y(y - 29), 3);
        p.scale(X(x), Y(y), 0.0115, -110, 110);
      }
      p.text(who, X(x + (x < 600 ? -38 : 40)), Y(1103), 4);
    }
    for (const x of [579, 727]) p.line([[X(x), Y(992)], [X(x), Y(1210)]], 0.5);
    for (const [l, a, b] of [['ABV', 606, 1020], ['BLW', 606, 1053], ['TA\nONLY', 697, 1033], ['OFF', 653, 1107], ['SYS1', 606, 1150], ['SYS2', 697, 1150], ['SYS1', 606, 1192], ['SYS2', 697, 1192]]) p.key(X(a), Y(b), 33 * PK, 22 * PK, l, 3.2);
    p.text('G/S MODE', X(652), Y(1080), 3.4);
    p.text('WXR\nTAWS', X(652), Y(1152), 3.4);
    p.text('XPDR\nTCAS', X(652), Y(1194), 3.4);
    p.text('FLAPS', X(1096), Y(1129), 8);
    p.box(X(966), Y(1128), 140 * PK, 205 * PK, '#73858f', '#3a464f', 0.004);
    for (const side of [-1, 1]) {
      const x = 966 + side * 28;
      p.line([[X(x), Y(1048)], [X(x), Y(1206)]], 0.5);
      ['0', '1', '2', '3', 'FULL'].forEach((l, i) => {
        const y = 1048 + i * 39.5;
        p.line([[X(x), Y(y)], [X(x + side * 6), Y(y)]], 0.5);
        p.text(l, X(x + side * 10), Y(y), 4.6, side < 0 ? 'right' : 'left');
      });
    }
    p.box(X(966), Y(1128), 30 * PK, 195 * PK, '#08090a', null, 0.002);
    // Lighting and parking brake.
    for (const [l, x, y] of [['INTEG LT', 197, 1288], ['MAIN PNL\nFLOOD LT', 305, 1288], ['PEDESTAL\nFLOOD LT', 415, 1324], ['AMBIENT LT', 410, 1424]]) {
      p.text(l, X(x), Y(y - 45), 3.8);
      p.scale(X(x), Y(y), 0.0155, -115, 115);
      p.text('OFF', X(x - 32), Y(y + 28), 3.2);
      p.text('BRT', X(x + 32), Y(y + 28), 3.2);
    }
    p.line([[X(142), Y(1335)], [X(370), Y(1335)], [X(370), Y(1485)]], 0.5);
    p.text('PARK BRK', X(272), Y(1348), 5);
    p.text('OFF', X(212), Y(1366), 4);
    p.text('ON', X(303), Y(1445), 4);
    p.scale(X(222), Y(1440), 0.03, 4, 82);
    p.text('ACCUS\nREINFLATE', X(332), Y(1376), 3.2);
    p.text('PITCH TRIM', X(659), Y(1240), 5);
    p.box(X(658), Y(1293), 86 * PK, 86 * PK, '#101214', INK, 0.002);
    p.text('NOSE DN', X(712), Y(1260), 3.8, 'left');
    p.text('NOSE UP', X(712), Y(1326), 3.8, 'left');
    p.line([[X(490), Y(1344)], [X(813), Y(1344)]], 0.5);
    p.text('RUDDER TRIM', X(660), Y(1358), 5);
    p.text('NOSE\nL', X(614), Y(1386), 3.2);
    p.text('NOSE\nR', X(704), Y(1386), 3.2);
    p.text('RESET', X(751), Y(1395), 3.4);
    p.box(X(549), Y(1425), 72 * PK, 38 * PK, '#0b0d10', '#2c353d', 0.002);
    p.text('ACMS\nTRIGGER', X(1000), Y(1292), 4);
    p.text('DFDR\nEVENT', X(1094), Y(1292), 4);
    p.line([[X(952), Y(1367)], [X(1166), Y(1367)]], 0.5);
    p.text('CKPT DOOR', X(1050), Y(1387), 5);
    for (const [l, y] of [['UNLOCK', 1414], ['NORM', 1438], ['LOCK', 1462]]) p.text(l, X(1108), Y(y), 3.4, 'left');
    ['', '', 'ABORT', 'SLEW', 'TEST', 'PRNTR'].forEach((l, i) => p.key(X(634 + i * 62 + (i > 2 ? 34 : 0)), Y(1545), 46 * PK, 46 * PK, l, 3.4));
    p.box(X(826), Y(1710), 640 * PK, 190 * PK, '#64778a', '#34404a', 0.004);
  }, { y: (py(975) + py(1880)) / 2 });

  // Hand rests with the trackball and its wheel.
  for (const right of [false, true]) {
    const cx = px(right ? 1096 : 205),
      inward = right ? -1 : 1,
      m = satin(0x6f777d, 0.6, 0.05);
    const rest = sphere(PD.d, 0.062, 0.044, 0.036, cx, py(392), 0.004, m, 30);
    const ball = sphere(PD.d, 0.02, 0.02, 0.016, cx + inward * 0.012, py(300), 0.003, M.cap, 20);
    cylinder(PD.s, 0.012, 0.012, 0.008, cx + inward * 0.036, py(254), 0, M.cap, 18).rotation.z = Math.PI / 2;
    const hit = box(PD.d, 390 * PK, 460 * PK, 0.004, px(right ? 1030 : 272), py(255), 0.002, M.pick);
    tagAction('fms', right ? 'First officer keyboard and cursor' : 'Captain keyboard and cursor', rest, ball, hit);
    controls.push({ action: 'fms', mat: m, cap: rest, indicator: () => false, set: (on, highlight, pulse) => glowCap(m, highlight, pulse) });
    for (const x of [372, 430]) kit.toggleSwitch(PD, M, controls, { x: px(x + (right ? 503 : 0)), y: py(459), size: 0.55, indicator: () => true });
  }
  touch(PD, 'systems', 'System display pages', px(652), py(800), 440 * PK, 130 * PK, 0.004);
  for (const shift of [0, SHIFT]) {
    for (const [x, y] of [[111, 760], [150, 760], [189, 760], [111, 842], [150, 842], [189, 842], [109, 918], [184, 918], [227, 878], [267, 878], [309, 878], [358, 878]]) round(PD, 0.0055, 0.011, px(x + shift), py(y), M.grey, 14, 0.0062);
    for (const [x, y] of [[344, 731], [325, 919]]) round(PD, 0.0075, 0.012, px(x + shift), py(y), M.cap, 16, 0.008);
  }
  for (const x of [594, 736, 828]) knob(PD, { x: px(x), y: py(929), r: 0.009 });
  // The radio panels share one picture.
  const radio = kit.canvas(320, 200),
    radioMat = new THREE.MeshBasicMaterial({ map: radio.texture, toneMapped: false });
  const radioScreen = (f, x, y, w) => kit.flatPlane(f.d, w, w * 0.61, x, y, 0.0022, radioMat);
  for (const shift of [0, SHIFT]) radioScreen(PD, px(242 + shift), py(624), 212 * PK);
  const radioOn = (s) => Boolean(kit.displayPower(s) && s.avionics !== false);
  live(10, 4, radio, radioOn, (ctx, s) => {
    ctx.fillStyle = '#080b0f';
    ctx.fillRect(0, 0, 320, 200);
    if (!radioOn(s)) return;
    [['VHF1', '118.700', '121.900'], ['VHF2', '121.500', '123.450'], ['VHF3', 'DATA', '131.725']].forEach(([n, a, b], i) => {
      const y = 34 + i * 64;
      kit.text(ctx, a, 12, y, 32, i < 1 ? '#57e37a' : '#e6edf2', 'left', 'bold');
      kit.text(ctx, n, 168, y, 18, '#e6edf2', 'center', 'bold');
      kit.text(ctx, b, 308, y, 28, '#5cc8ef', 'right', 'bold');
      if (i < 2) kit.path(ctx, [[8, y + 32], [312, y + 32]], '#33414c', 2);
    });
  });

  // Thrust levers on their drum, which curves from nose to tail.
  const drum = { y: py(285), z: -0.1, r: 0.158 },
    half = 159 * PK;
  const onDrum = (a, r = drum.r) => [drum.y - Math.sin(a) * r, drum.z + Math.cos(a) * r];
  const skin = [];
  for (let i = 0; i < 24; i++) {
    const a = -0.82 + (i / 24) * 1.64,
      b = a + 1.64 / 24;
    const [ya, za] = onDrum(a),
      [yb, zb] = onDrum(b);
    skin.push([ya, za, yb, zb]);
  }
  for (const [ya, za, yb, zb] of skin) {
    const x = px(652);
    kit.quad(PD.s, v3(x - half, yb, zb), v3(x + half, yb, zb), v3(x + half, ya, za), v3(x - half, ya, za), M.panel);
    for (const s of [-1, 1]) {
      const corners = [v3(x + s * half, ya, za), v3(x + s * half, yb, zb), v3(x + s * half, yb, -0.01), v3(x + s * half, ya, -0.01)];
      if (s < 0) corners.reverse();
      kit.quad(PD.s, ...corners, M.panel);
    }
  }
  const FULL = -0.5,
    IDLE = 0.42,
    detent = (t) => IDLE + (FULL - IDLE) * t;
  for (const side of [-1, 1])
    for (const [t, label] of [[1, 'TO\nGA'], [0.86, 'FLX\nMCT'], [0.68, 'CL'], [0, '0']]) {
      const a = detent(t),
        [y, z] = onDrum(a, drum.r + 0.0008);
      legendPlane(PD.d, label, px(652) + side * 0.0665, y, z, 0.013, 0.011, new THREE.Color(0.85, 0.88, 0.9)).rotation.x = a;
      box(PD.s, 0.005, 0.0012, 0.001, px(652) + side * 0.0565, y, z, M.grey).rotation.x = a;
    }
  const thrust = [],
    lever = satin(0x0f1012, 0.36, 0.2);
  for (let i = 0; i < 4; i++) {
    const x = px(558 + i * 61.5);
    // The slot each lever runs in.
    for (let k = 0; k < 10; k++) {
      const a = detent(-0.14 + k * 0.13),
        [y, z] = onDrum(a, drum.r);
      box(PD.s, 0.0075, 0.0215, 0.001, x, y, z, M.bezel).rotation.x = a;
    }
    const pivot = new THREE.Group();
    pivot.position.set(x, drum.y, drum.z);
    PD.d.add(pivot);
    const arm = pad(pivot, 0.0255, 0.012, 0.075, 0, 0, drum.r + 0.04, lever, 0.004);
    const grip = cylinder(pivot, 0.0155, 0.0155, 0.0288, 0, 0.002, drum.r + 0.082, lever, 24);
    grip.rotation.z = Math.PI / 2;
    grip.name = arm.name = 'Thrust levers';
    drag('throttle', grip, arm);
    if (i % 3 === 0) {
      const s = i ? 1 : -1;
      cylinder(pivot, 0.0155, 0.011, 0.016, s * 0.0222, 0.002, drum.r + 0.082, lever, 24).rotation.z = (s * Math.PI) / 2;
      const red = cylinder(pivot, 0.0055, 0.0055, 0.004, s * 0.031, 0.002, drum.r + 0.082, satin(0xb3261e, 0.4), 16);
      red.rotation.z = Math.PI / 2;
      tagAction('autothrottle', 'Autothrust disconnect', red);
    }
    const number = legendPlane(pivot, String(i + 1), 0, -0.0065, drum.r + 0.044, 0.013, 0.015, new THREE.Color(0.9, 0.92, 0.94));
    number.rotation.x = Math.PI / 2;
    // Only the inner engines have reversers.
    if (i === 1 || i === 2) {
      const mat = satin(0x24272a, 0.4, 0.2),
        latch = pad(pivot, 0.023, 0.01, 0.045, 0, 0.02, drum.r + 0.07, mat, 0.004);
      tagAction('reverse', 'Reverse thrust, engine ' + (i + 1), latch);
      controls.push({
        action: 'reverse',
        mat,
        cap: latch,
        set(on, highlight, pulse) {
          latch.rotation.x = on ? 0.9 : 0.1;
          latch.position.y = on ? 0.034 : 0.02;
          glowCap(mat, highlight, pulse);
        },
      });
    }
    thrust.push(pivot);
  }
  for (const [action, name, t] of [['full', 'Take-off thrust detent', 1], ['idle', 'Idle detent', 0]]) {
    const a = detent(t),
      [y, z] = onDrum(a, drum.r + 0.002);
    for (const side of [-1, 1]) {
      const x = px(652) + side * 0.0665,
        ring = halo(PD.d, 0.024, 0.022, x, y, z);
      ring.rotation.x = a;
      tagAction(action, name, box(PD.d, 0.026, 0.03, 0.01, x, y, z, M.pick));
      guided(action, ring);
    }
  }

  // Engine master switches between guards.
  for (const x of [423, 532, 649, 765, 878]) pad(PD.s, 0.0055, 140 * PK, 0.03, px(x), py(590), 0.013, M.panel, 0.0025);
  [473, 590, 707, 823].forEach((x, i) => {
    const action = 'start' + (i + 1),
      pivot = new THREE.Group(),
      mat = satin(0x3a3e42, 0.42, 0.25);
    pivot.position.set(px(x + 2), py(646), 0.002);
    PD.d.add(pivot);
    slab(PD.s, px(x - 18), px(x + 22), py(664), py(602), 0, 0.0012, M.bezel);
    const head = pad(pivot, 0.023, 0.02, 0.026, 0, 0, 0.016, mat, 0.005);
    const tag = legendPlane(pivot, String(i + 1), 0, 0, 0.0295, 0.011, 0.012, new THREE.Color(0.9, 0.92, 0.94));
    const lamp = new THREE.MeshBasicMaterial({ map: kit.legendTexture('FIRE\nFAULT', 1.4, 'bold', true), toneMapped: false, color: LIT.dim.clone() });
    kit.flatPlane(PD.d, 0.022, 0.0155, px(x + 2), py(570), 0.002, lamp);
    tagAction(action, 'Engine ' + (i + 1) + ' master', head, tag, box(PD.d, 0.04, 0.05, 0.04, px(x + 2), py(630), 0.02, M.pick));
    controls.push({
      action,
      mat,
      cap: head,
      indicator: (s) => s.engines?.[i] > 0.15,
      set(on, highlight, pulse, s) {
        const set = Boolean(s.engineRunning?.[i] || s.engineStarting?.[i]);
        pivot.position.y += (py(set ? 618 : 648) - pivot.position.y) * 0.3;
        lamp.color.copy(s.failures?.['engineFire' + (i + 1)] ? LIT.red : s.failures?.['engine' + (i + 1)] ? LIT.amber : LIT.dim);
        glowCap(mat, highlight, pulse);
      },
    });
  });

  // Speedbrake and flap levers slide in their slots.
  const slider = (x, name) => {
    const g = new THREE.Group(),
      mat = satin(0x131416, 0.4, 0.15);
    g.position.set(px(x), py(1042), 0);
    PD.d.add(g);
    box(g, 0.006, 0.014, 0.04, 0, 0, 0.018, M.metal);
    const head = pad(g, 0.034, 0.026, 0.024, 0, 0, 0.046, mat, 0.008);
    head.name = name;
    return { g, mat, head };
  };
  const brakeLever = slider(391, 'Speedbrake lever');
  const brakeSlot = box(PD.d, 0.05, 180 * PK, 0.05, px(391), py(1115), 0.025, M.pick);
  tagAction('spoiler', 'Speedbrake lever', brakeLever.head, brakeSlot);
  drag('spoiler', brakeLever.head, brakeSlot);
  controls.push({
    action: 'spoiler',
    mat: brakeLever.mat,
    cap: brakeLever.head,
    set(on, highlight, pulse) {
      brakeLever.g.position.y += (py(on ? 1182 : 1042) - brakeLever.g.position.y) * 0.2;
      glowCap(brakeLever.mat, highlight, pulse);
    },
  });
  const flapLever = slider(966, 'Flap lever');
  animators.push((s) => {
    const list = [0, 8, 15, 20, 30, 40],
      target = s.flapTarget ?? s.flaps ?? 0;
    let best = 0;
    list.forEach((v, i) => Math.abs(v - target) < Math.abs(list[best] - target) && (best = i));
    // Positions 1 and 1+F share the first gate.
    const gate = [0, 0.9, 1.1, 2, 3, 4][best];
    flapLever.g.position.y += (py(1048 + gate * 39.5) - flapLever.g.position.y) * 0.2;
  });
  drag(
    'flaps',
    touch(PD, 'flapsUp', 'Flaps up one step', px(966), py(1082), 125 * PK, 92 * PK, 0.05),
    touch(PD, 'flapsDown', 'Flaps down one step', px(966), py(1178), 125 * PK, 92 * PK, 0.05),
  );
  for (const x of [538, 763]) for (const y of [1032, 1101, 1172]) round(PD, 0.0082, 0.012, px(x), py(y), M.grey, 18, 0.0086);

  // Pitch trim, a thumb rocker; rudder trim.
  for (const [action, y, tilt, name] of [['trimDown', 1272, 0.28, 'Pitch trim nose down'], ['trimUp', 1314, -0.28, 'Pitch trim nose up']]) {
    const mat = satin(0x26292c, 0.6, 0.1),
      part = box(PD.d, 0.03, 0.0195, 0.01, px(658), py(y), 0.004, mat);
    part.rotation.x = tilt;
    tagAction(action, name, part);
    drag('trim', part);
    guided(action, halo(PD.d, 0.04, 0.026, px(658), py(y), 0.0105), (highlight, pulse) => glowCap(mat, highlight, pulse));
  }
  knob(PD, { x: px(657), y: py(1432), r: 0.0145, depth: 0.018 });
  for (const [x, y] of [[751, 1428], [332, 1416], [1000, 1334], [1094, 1334]]) round(PD, 0.0085, 0.006, px(x), py(y), M.cap, 20);
  kit.toggleSwitch(PD, M, controls, { x: px(1078), y: py(1438), size: 1, indicator: () => true });
  blank(PD, px(1016), py(1438), 0.02, 0.02);
  // Integral lighting: the knob steps the panel legends through their levels.
  const integral = new THREE.Group(),
    dimMat = satin(0xb9c0c5, 0.5, 0.1);
  integral.position.set(px(197), py(1288), 0);
  PD.d.add(integral);
  const dimKnob = cylinder(integral, 0.0095, 0.0102, 0.016, 0, 0, 0.009, dimMat, 20);
  dimKnob.rotation.x = Math.PI / 2;
  tagAction('panelLights', 'Panel lighting brightness', dimKnob, box(integral, 0.0018, 0.009, 0.001, 0, 0.004, 0.0175, M.cap));
  controls.push({
    action: 'panelLights',
    mat: dimMat,
    cap: dimKnob,
    set(on, highlight, pulse, s) {
      integral.rotation.z = [2, 0.7, -0.6, -2][s.panelLights ?? 2];
      glowCap(dimMat, highlight, pulse);
    },
  });
  for (const [x, y] of [[305, 1288], [415, 1324], [410, 1424]]) knob(PD, { x: px(x), y: py(y), r: 0.0095 });
  const park = new THREE.Group(),
    parkMat = satin(0x16181a, 0.45, 0.15);
  park.position.set(px(222), py(1440), 0.002);
  PD.d.add(park);
  const handle = pad(park, 0.017, 0.068, 0.02, -0.004, 0, 0.026, parkMat, 0.007),
    stem = cylinder(park, 0.01, 0.013, 0.022, 0, 0, 0.01, M.bezel, 18);
  stem.rotation.x = Math.PI / 2;
  tagAction('brake', 'Parking brake handle', handle, stem, box(park, 0.06, 0.075, 0.05, 0, 0, 0.02, M.pick));
  controls.push({
    action: 'brake',
    mat: parkMat,
    cap: handle,
    set(on, highlight, pulse) {
      park.rotation.z += ((on ? -Math.PI / 2 : 0) - park.rotation.z) * 0.25;
      glowCap(parkMat, highlight, pulse);
    },
  });

  // ---- Side consoles --------------------------------------------------------------
  const sticks = [];
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? 0 : 2 * C,
      inner = x0 + side * 0.33,
      outer = C + side * 1.19,
      lo = Math.min(inner, outer),
      hi = Math.max(inner, outer);
    slab(S, lo, hi, FLOOR, -0.585, -0.56, 0.42, M.lower);
    pad(S, hi - lo, 0.035, 1.0, (lo + hi) / 2, -0.575, -0.07, M.lower, 0.012);
    const sx = x0 + side * 0.43;
    pad(S, 0.085, 0.05, 0.26, sx, -0.535, 0.12, M.seatFrame, 0.022);
    // Sidestick on its stepped gaiter.
    for (let i = 0; i < 4; i++) pad(S, 0.135 - i * 0.022, 0.012, 0.15 - i * 0.024, sx, -0.552 + i * 0.0115, -0.24, M.seatPad, 0.004);
    const stick = new THREE.Group();
    stick.position.set(sx, -0.515, -0.24);
    cockpit.add(stick);
    cylinder(stick, 0.014, 0.019, 0.05, 0, 0.022, 0, M.cap, 16);
    const grip = pad(stick, 0.034, 0.105, 0.042, 0, 0.09, -0.006, M.cap, 0.014),
      head = pad(stick, 0.046, 0.042, 0.046, -side * 0.004, 0.155, -0.02, M.cap, 0.016);
    grip.rotation.x = -0.2;
    head.rotation.x = -0.35;
    cylinder(stick, 0.0062, 0.0062, 0.008, -side * 0.024, 0.142, -0.004, satin(0xc3201a, 0.35), 14).rotation.z = Math.PI / 2;
    grip.name = head.name = side < 0 ? 'Captain sidestick' : 'First officer sidestick';
    drag('stick', grip, head);
    sticks.push(stick);
    // Nosewheel tiller, outboard, then cup holders.
    const tx = x0 + side * 0.57;
    cylinder(S, 0.042, 0.047, 0.012, tx, -0.552, -0.27, M.seatPad, 28);
    sphere(S, 0.032, 0.024, 0.043, tx, -0.525, -0.275, M.knob, 20);
    pad(S, 0.022, 0.024, 0.075, tx - side * 0.004, -0.515, -0.31, M.knob, 0.01);
    for (const z of [0.02, 0.115]) {
      cylinder(S, 0.04, 0.04, 0.008, tx, -0.554, z, M.trim, 28);
      cylinder(S, 0.033, 0.033, 0.002, tx, -0.5492, z, M.bezel, 28);
    }
    // Onboard information display, set into the panel ahead of the stick.
    const OF = frame(x0 + side * 0.335, -0.505, -0.63, -0.24, -side * 0.5);
    slab(OF.s, -0.135, 0.135, -0.125, 0.122, -0.05, -0.0005, M.lower);
    instruments.push(kit.displayUnit(OF, M, { x: 0, y: -0.012, w: 0.24, h: 0.18, cw: 512, ch: 384, drawer: kit.drawOit, name: side < 0 ? 'Captain information display' : 'First officer information display', every: 24, phase: side < 0 ? 5 : 17, action: 'map', bezel: 0.016 }));
    plate(OF, 0.15, 0.026, 3000, (p) => {
      p.text('CONSOLE LT', -0.04, 0.0085, 2.6);
      p.text('OIT SIDE', 0.045, 0.0085, 2.6);
    }, { y: 0.109 });
    for (const x of [-0.04, 0.045]) kit.toggleSwitch(OF, M, controls, { x, y: 0.1045, size: 0.6, indicator: () => true });
    // Oxygen mask box in the side wall.
    const wall = C + side * 1.18;
    pad(S, 0.06, 0.12, 0.2, wall - side * 0.02, -0.44, 0.3, M.lower, 0.012);
    legendPlane(cockpit, 'OXY MASK', wall - side * 0.0515, -0.42, 0.3, 0.08, 0.016, new THREE.Color(0.8, 0.83, 0.85)).rotation.y = (-side * Math.PI) / 2;
  }

  // ---- Overhead panel ---------------------------------------------------------------
  overhead({ centre: C, M, frame, plate, push, blank, knob, round, controls, animators, radioScreen });

  kit.mergeStatic(S, cockpit);
  cockpit.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material === M.pick) o.visible = false;
    const solid = !o.material.transparent && !o.material.isMeshBasicMaterial;
    o.receiveShadow = solid;
    o.castShadow = solid && (o.name === 'flight deck structure' || Boolean(o.userData.lever));
  });
  cockpit.userData.screen = A380_SCREEN;
  let lastPose = null;

  return {
    cockpit,
    controls,
    instruments,
    handles: [],
    animate(s, dt, pulse, blink) {
      const throttle = clamp(Number(s.throttle) || 0, 0, 1);
      thrust.forEach((p, i) => (p.rotation.x = detent(s.reverse ? (i === 1 || i === 2 ? -0.12 : 0) : throttle)));
      const pitch = clamp(Number(s.elevator) || 0, -1, 1),
        roll = clamp(Number(s.aileron) || 0, -1, 1),
        rudder = clamp(Number(s.rudder) || 0, -1, 1);
      // The sun's shadows are drawn again only when something in the room has moved.
      const pose = Math.round(throttle * 40) + Math.round(pitch * 12) * 100 + Math.round(roll * 12) * 1e4;
      if (pose !== lastPose) cockpit.userData.moved = true;
      lastPose = pose;
      for (const stick of sticks) stick.rotation.set(pitch * 0.26, 0, roll * -0.28);
      for (const { g, side } of pedals) g.position.z = -0.74 + side * rudder * 0.04;
      // Legends are backlit at night, as bright as the dimmer says.
      const night = 1 - (cockpit.userData.daylight ?? 1),
        glow = s.electrical ? night * [0, 0.28, 0.6, 1.15][s.panelLights ?? 2] : 0;
      for (const m of plates) m.emissiveIntensity = glow;
      cockpit.userData.screens = kit.displayPower(s) ? 1 : 0;
      for (const a of animators) a(s, pulse, blink);
    },
  };
}
