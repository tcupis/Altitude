import * as THREE from 'three';
import * as kit from './aircraft.js';
import { Pen, pad, tier, post, FACE, INK } from './deck-parts.js';
import { overhead } from './cockpit-a380-overhead.js';
import { dress, dressSeat, cloth, trimMaterials } from './deck-trim.js';
import * as show from './deck-displays.js';
import { canvases, finished } from './pictures.js';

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
  panes: [-1, 1].flatMap((side) => [0, 1, 2].map((i) => [SILL[i], SILL[i + 1], HEAD[i + 1], HEAD[i]].map((p) => at(p, side).toArray()))),
  sill: [-0.42, -1.3],
  across: [1, 0.28],
  up: [0.76, 0.64],
  pivots: [-0.62, 0.38],
  reach: 1.35,
};

const inward = (p, d) => p.clone().add(v3(C, 0, 0.1).sub(p).setY(0).normalize().multiplyScalar(d));

function shell(S, M) {
  const { quad, slab, rod, cylinder } = kit;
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
  }
  // Centre post between the two panes; what hangs on it is fitted later.
  post(S, v3(C, -0.42, -1.315), v3(C, 0.34, -0.675), 0.125, 0.01, M.trim);
  post(S, v3(C, -0.42, -1.28), v3(C, 0.34, -0.64), 0.1, 0.035, M.wall);
  // The ice detector stands outside, between the panes.
  cylinder(S, 0.006, 0.008, 0.075, C, -0.375, -1.4, M.metal, 14);
  cylinder(S, 0.0095, 0.0095, 0.012, C, -0.335, -1.4, M.trim, 14);
  slab(S, C - 1.36, C + 1.36, FLOOR - 0.02, FLOOR, -1.0, REAR, M.floor);
  slab(S, C - 0.42, C + 0.42, CEIL, CEIL + 0.02, 0.6, REAR, M.wall);
  slab(S, C - 1.36, C + 1.36, FLOOR, CEIL, REAR, REAR + 0.03, M.wall);
  slab(S, C - 1.4, C + 1.4, FLOOR, -0.5, -1.0, -0.96, M.trim);
  slab(S, C - 1.0, C + 1.0, -0.5, -0.425, -1.0, -0.96, M.trim);
  for (const side of [-1, 1]) quad(S, v3(C + side * 0.68, -0.4, -0.76), v3(C + side * 1.03, -0.4, -0.76), v3(C + side * 1.03, -0.64, -0.7), v3(C + side * 0.68, -0.64, -0.76), M.trim);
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
  const { slab } = kit,
    inboard = Math.sign(C - x);
  slab(S, x - 0.2, x + 0.2, FLOOR, FLOOR + 0.03, -0.2, 0.62, M.metal);
  pad(S, 0.2, 0.34, 0.3, x, -1.07, 0.2, M.seatFrame, 0.03);
  pad(S, 0.47, 0.1, 0.5, x, -0.865, 0.13, M.seatFrame, 0.03);
  // A deep flat cushion in navy pinstripe.
  tier(S, 0.5, 0.52, 0.115, x, -0.835, 0.1, M.stripe, 0.075, 0.026);
  const back = new THREE.Group();
  back.position.set(x, -0.75, 0.4);
  back.rotation.x = 0.16;
  S.add(back);
  // Behind, a moulded shell; in front of it the woven backrest with its side wings.
  pad(back, 0.5, 0.78, 0.07, 0, 0.36, 0.075, M.seatFrame, 0.033);
  pad(back, 0.43, 0.7, 0.1, 0, 0.35, 0.015, M.weave, 0.045);
  for (const s of [-1, 1]) pad(back, 0.105, 0.64, 0.13, s * 0.205, 0.33, -0.005, M.weave, 0.05).rotation.y = s * 0.22;
  // The headrest is broad and hooded, on two posts.
  for (const s of [-1, 1]) kit.rod(back, v3(s * 0.07, 0.68, 0.05), v3(s * 0.07, 0.82, 0.05), 0.009, M.metal);
  pad(back, 0.31, 0.2, 0.1, 0, 0.845, 0.01, M.weave, 0.048);
  for (const s of [-1, 1]) pad(back, 0.07, 0.17, 0.11, s * 0.15, 0.845, -0.012, M.weave, 0.034).rotation.y = s * 0.35;
  dressSeat(S, back, M, x, inboard);
  for (const s of [-1, 1]) {
    if (s === inboard) {
      // Beside the pedestal the armrest is folded up along the backrest: lowered, it
      // would lie across the parking brake and the speedbrake lever.
      pad(back, 0.06, 0.34, 0.065, s * 0.3, 0.36, 0.045, M.padded, 0.027);
      continue;
    }
    pad(S, 0.075, 0.06, 0.36, x + s * 0.31, -0.57, 0.21, M.padded, 0.027);
    pad(S, 0.03, 0.2, 0.05, x + s * 0.31, -0.68, 0.36, M.seatFrame, 0.012);
  }
}

/** The outline of a sidestick seen from the side: neck, palm swell, and the head leaning forward. */
function stickGrip() {
  const outline = [[0.013, 0], [0.016, 0.03], [0.021, 0.06], [0.018, 0.09], [0.021, 0.115], [0.016, 0.134], [-0.012, 0.15], [-0.038, 0.153], [-0.046, 0.138], [-0.034, 0.12], [-0.022, 0.105], [-0.026, 0.088], [-0.018, 0.07], [-0.02, 0.052], [-0.013, 0.034], [-0.014, 0]],
    shape = new THREE.Shape(),
    g = (shape.moveTo(...outline[0]), shape.splineThru(outline.slice(1, -1).map(([x, y]) => new THREE.Vector2(x, y))), shape.lineTo(...outline.at(-1)), new THREE.ExtrudeGeometry(shape, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.0095, bevelSize: 0.006, bevelSegments: 5, curveSegments: 26 }));
  // Its thickness runs across the aircraft, and "x" of the outline aft.
  return g.translate(0, 0, -0.007).rotateY(-Math.PI / 2);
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
    wall: tint(base.wall, 0xa9b7c5),
    door: tint(base.pillar, 0x9aa8b6),
    panel: tint(base.panel, Number('0x' + FACE.slice(1))),
    floor: tint(base.floor, 0x1a2233),
    seat: tint(base.door, 0x1b2743),
    seatPad: tint(base.plate, 0x3d464e),
    seatFrame: tint(base.seatFrame, 0x2c3238),
    lower: tint(base.console, 0x2b2f36),
    trim: tint(base.frame, 0x1c1b1b),
    glare: tint(base.glare, 0x1b1b1c),
    cap: satin(0x101214, 0.38, 0.12),
    grey: satin(0xb9bcb8, 0.46, 0.04),
    red: satin(0x64231b, 0.5),
    strap: satin(0x20242a, 0.8),
    ...trimMaterials(),
    // The woven blue-grey of the backrests, and the pinstriped navy of the cushions.
    weave: tint(base.wool, 0x52677f),
    stripe: cloth(),
    gaiter: satin(0x7e90a4, 0.7, 0),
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
  /** A small self-lit picture redrawn only when `key` changes, or its canvas was emptied. */
  const live = (every, phase, t, key, draw) => {
    let last, painted;
    instruments.push({
      every,
      phase,
      draw(s) {
        const next = key(s);
        if (next === last && painted === canvases.epoch) return;
        last = next;
        painted = canvases.epoch;
        draw(t.ctx, s);
        t.texture.needsUpdate = true;
      },
    });
  };

  /** On the centre post: standby compass, its correction card, and the eye reference balls. */
  function postFittings() {
    const on = (t) => frame(C, -0.42 + 0.76 * t - 0.012, -1.28 + 0.64 * t + 0.0145, 0.7);
    // The compass hangs level in a black hood under the brow and floats with the heading.
    const hood = new THREE.Group();
    hood.position.set(C, 0.225, -0.7);
    S.add(hood);
    pad(hood, 0.084, 0.078, 0.07, 0, 0, 0, M.cap, 0.018);
    pad(hood, 0.092, 0.012, 0.085, 0, 0.04, 0.008, M.cap, 0.005);
    box(hood, 0.02, 0.06, 0.05, 0, 0.05, -0.02, M.trim);
    for (const side of [-1, 1]) cylinder(hood, 0.004, 0.004, 0.003, side * 0.03, -0.031, 0.034, M.metal, 10).rotation.x = Math.PI / 2;
    const rose = kit.canvas(256, 128);
    const glass = kit.flatPlane(cockpit, 0.064, 0.036, C, 0.2235, -0.6645, new THREE.MeshStandardMaterial({ map: rose.texture, roughness: 0.25, emissiveMap: rose.texture, emissive: 0xffe0b0, emissiveIntensity: 0.05 }));
    glass.name = 'Standby compass';
    // It swings behind the aircraft's turns, and settles late.
    let shown = null, rate = 0;
    animators.push((s) => {
      const now = s.heading || 0;
      if (shown === null) shown = now;
      const off = (((now - shown) % 360) + 540) % 360 - 180;
      rate = (rate + off * 0.012) * 0.9;
      shown = Math.abs(off) > 90 ? now : shown + rate + (s.roll || 0) * 0.004;
    });
    live(3, 1, rose, (s) => Math.round((shown ?? s.heading ?? 0) * 2), (ctx, s) => {
      ctx.fillStyle = '#0b0c0d';
      ctx.fillRect(0, 0, 256, 128);
      const h = shown ?? s.heading ?? 0;
      // A drum seen from behind: the figures run the "wrong" way round, crowding at the edges.
      for (let d = Math.ceil((h - 62) / 5) * 5; d < h + 62; d += 5) {
        const a = ((h - d) * Math.PI) / 180, x = 128 + Math.sin(a) * 134;
        kit.path(ctx, [[x, 70], [x, d % 10 ? 82 : 96]], INK, 3 * Math.cos(a));
        if (d % 30 === 0) kit.text(ctx, { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[((d % 360) + 360) % 360] || String((((d % 360) + 360) % 360) / 10), x, 44, 34, INK, 'center', 'bold');
      }
      kit.path(ctx, [[128, 8], [128, 120]], '#e2801e', 4);
    });
    // Eyes are level when the white ball hides behind the red ones.
    const EYE = on(0.64);
    box(EYE.s, 0.07, 0.026, 0.004, 0, 0, 0.002, M.cap);
    box(EYE.s, 0.07, 0.003, 0.014, 0, 0.0145, 0.006, M.cap);
    const red = satin(0xb3261e, 0.35),
      white = satin(0xf2f2ee, 0.35);
    for (const i of [-1, 0, 1]) sphere(EYE.s, 0.0068, 0.0068, 0.0068, i * 0.021, 0, 0.0075, i ? red : white, 14);
    const CARD = on(0.51);
    kit.flatPlane(CARD.s, 0.052, 0.062, 0, 0, 0.0012, M.compassCard);
  }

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
  postFittings();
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
      p.text('LOUDSPEAKER', X(0.375), 0.0225, 2.8);
      p.text('OFF', X(0.375) - 0.019, -0.017, 2.5);
      p.text('MAX', X(0.375) + 0.019, -0.017, 2.5);
      p.scale(X(0.375), 0, 0.0145, -120, 120);
      // The registration, engraved in white.
      p.box(X(0.165), 0, 0.078, 0.02, '#8598ab', '#cfd8df', 0.001);
      p.text('ALT380', X(0.165), 0, 9);
      p.seam(X(0.29), -0.034, X(0.29), 0.034);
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
  const du = { w: 0.15, h: 0.2, cw: Math.round(show.PAGE[0] * show.SHARP), ch: Math.round(show.PAGE[1] * show.SHARP), bezel: 0.016 };
  for (const [x, name, drawer, every, phase] of [
    [290, 'Captain PFD', show.drawPfd, 2, 0],
    [434, 'Captain ND', show.drawNd, 3, 1],
    [713, 'Engine and warning display', show.drawEwd, 3, 2],
    [992, 'First officer ND', show.drawNd, 3, 0],
    [1136, 'First officer PFD', show.drawPfd, 2, 1],
  ])
    screen(MIP, { ...du, x: mx(x), y: 0, drawer, name, every, phase });
  // Standby flight and navigation displays, one above the other.
  for (const [y, drawer, name, every, phase] of [[172, show.drawSfd, 'Standby flight display', 4, 3], [242, show.drawSnd, 'Standby navigation display', 6, 2]]) {
    instruments.push(kit.displayUnit(MIP, faced, { x: mx(594), y: my(y), w: 0.062, h: 0.062, cw: 320, ch: 320, drawer, name, every, phase, bezel: 0.014 }));
    round(MIP, 0.0062, 0.03, mx(622.5), my(y + 28), M.grey, 18);
    // Keys in the bezel under the glass.
    for (const [i, l] of ['LS', 'D', 'MENU', '-', '+'].entries()) {
      box(MIP.s, 0.0092, 0.0052, 0.003, mx(594) - 0.0265 + i * 0.0112, my(y) - 0.036, 0.023, M.cap);
      legendPlane(MIP.d, l, mx(594) - 0.0265 + i * 0.0112, my(y) - 0.036, 0.0248, 0.0084, 0.0042, new THREE.Color(0.8, 0.83, 0.86));
    }
  }
  for (const y of [213, 253, 293]) knob(MIP, { x: mx(539), y: my(y), r: 0.009 });
  // Gravity extension, behind a striped guard.
  box(MIP.s, 0.05, 0.03, 0.014, mx(606), my(304), 0.007, M.bezel);
  const stripes = kit.canvas(96, 32);
  stripes.ctx.fillStyle = '#e0a21c';
  stripes.ctx.fillRect(0, 0, 96, 32);
  for (let i = -1; i < 6; i++) kit.path(stripes.ctx, [[i * 20, 40], [i * 20 + 24, -8]], '#16130c', 8);
  finished(stripes.texture);
  kit.flatPlane(MIP.s, 0.036, 0.011, mx(606), my(307), 0.0143, new THREE.MeshStandardMaterial({ map: stripes.texture, roughness: 0.6 }));

  // Loudspeaker cover: a disc drilled in rings.
  const holes = kit.canvas(256, 256);
  for (let r = 1; r < 13; r++)
    for (let i = 0; i < r * 6; i++) {
      const a = (i / (r * 6)) * Math.PI * 2 + r * 0.2;
      kit.circle(holes.ctx, 128 + Math.cos(a) * r * 9.8, 128 + Math.sin(a) * r * 9.8, 3.1, null, 1, '#050607');
    }
  holes.texture.anisotropy = 8;
  finished(holes.texture);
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
  pad(gear, 0.0095, 0.012, 0.042, 0, 0, 0.02, M.cap, 0.003);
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
    [-0.171, 'Captain MFD', show.drawFlightPlan, 6, 4, 'fms'],
    [0, 'System display', show.drawSd, 5, 3, 'systems'],
    [0.171, 'First officer MFD', show.drawPerf, 6, 1, 'fms'],
  ])
    screen(LCP, { ...du, x, y: 0, drawer, name, every, phase, action });

  // ---- Below the main panel: stowed keyboards, pedals and the column between them ---
  const pedals = [];
  const ribs = kit.canvas(64, 256);
  for (let i = 0; i < 32; i++) {
    ribs.ctx.fillStyle = '#39424d';
    ribs.ctx.fillRect(0, i * 8, 64, 8);
    ribs.ctx.fillStyle = '#6d7a88';
    ribs.ctx.fillRect(3, i * 8 + 1, 58, 3);
    ribs.ctx.fillStyle = '#1d232b';
    ribs.ctx.fillRect(3, i * 8 + 5, 58, 3);
  }
  ribs.texture.anisotropy = 8;
  finished(ribs.texture);
  const tread = new THREE.MeshStandardMaterial({ map: ribs.texture, roughness: 0.72 });
  const placard = (parent, w, h, x, y, z, lines, ink = '#e6d06a', ground = '#1b1d20') => {
    const t = kit.canvas(Math.round(w * 3200), Math.round(h * 3200)),
      [W, H] = [t.ctx.canvas.width, t.ctx.canvas.height];
    t.ctx.fillStyle = ground;
    t.ctx.fillRect(0, 0, W, H);
    lines.forEach((l, i) => kit.text(t.ctx, l, W / 2, (H * (i + 0.5)) / lines.length, (H / lines.length) * 0.62, ink, 'center', 'bold'));
    t.texture.anisotropy = 8;
    return kit.flatPlane(parent, w, h, x, y, z, new THREE.MeshStandardMaterial({ map: finished(t.texture), roughness: 0.6 }));
  };
  for (const x of [0, 2 * C]) {
    // The table slides out on rails and unfolds a keyboard; here it is pushed home.
    slab(S, x - 0.2, x + 0.2, -0.668, -0.638, -0.95, -0.705, M.trim);
    pad(S, 0.36, 0.026, 0.05, x, -0.655, -0.69, M.padded, 0.0125);
    for (const s of [-1, 1]) rod(S, v3(x + s * 0.19, -0.655, -0.95), v3(x + s * 0.19, -0.655, -0.675), 0.007, M.metal);
    pad(S, 0.11, 0.016, 0.03, x, -0.678, -0.685, M.lower, 0.007);
    pad(S, 0.05, 0.008, 0.01, x, -0.656, -0.663, M.metal, 0.0035);
    // The column: a tall box whose lid slopes down towards the seat.
    slab(S, x - 0.066, x + 0.066, FLOOR, -0.98, -0.96, -0.56, M.lower);
    const lid = tier(S, 0.132, 0.36, 0.05, x, -0.955, -0.725, M.navy, 0.012, 0.006);
    lid.rotation.x = 0.42;
    slab(S, x - 0.062, x + 0.062, -1.0, -0.88, -0.97, -0.74, M.navy);
    // The handle that moves the pedals, with its placard above.
    const HANDLE = frame(x, -0.79, -0.86, -0.42);
    pad(HANDLE.s, 0.085, 0.13, 0.03, 0, 0, -0.02, M.lower, 0.008);
    placard(HANDLE.s, 0.05, 0.034, 0, 0.032, 0.0002, ['PULL', 'TO ADJUST', 'PEDALS']);
    pad(HANDLE.s, 0.07, 0.016, 0.03, 0, -0.022, 0.008, M.cap, 0.007);
    for (const side of [-1, 1]) {
      // A metal scuff plate in front of each pedal.
      slab(S, x + side * 0.145 - 0.06, x + side * 0.145 + 0.06, FLOOR, FLOOR + 0.006, -0.72, -0.24, M.metalDark);
      const g = new THREE.Group();
      g.position.set(x + side * 0.147, -0.985, -0.78);
      cockpit.add(g);
      const plate = new THREE.Group();
      plate.rotation.x = -0.32;
      g.add(plate);
      const body = pad(plate, 0.132, 0.3, 0.028, 0, 0, 0, M.navy, 0.013);
      kit.flatPlane(plate, 0.112, 0.272, 0, 0, 0.0146, tread);
      body.name = 'Rudder pedal';
      box(g, 0.026, 0.17, 0.026, 0, 0.14, -0.09, M.metal);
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
      for (const [l, a, b] of [['ESC', 131, 227], ['KBD', 163, 227], ['◀◀', 131, 257], ['▶▶', 163, 257]]) p.key(X(shift ? 1306 - a : a), Y(b), 26 * PK, 22 * PK, l, 2.8);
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
  }, { y: (py(975) + py(1880)) / 2 });

  // Printer under its door: a raised tray for the buttons, and the big coin-slot catch.
  {
    const FLAP = [px(505), px(1110)],
      m = M.panel;
    slab(PD.s, FLAP[0], FLAP[1], py(1822), py(1604), 0, 0.0045, m);
    slab(PD.s, FLAP[0] - 0.0015, FLAP[1] + 0.0015, py(1823.5), py(1602.5), 0, 0.0008, M.trim);
    for (const y of [1514, 1592]) rod(PD.s, v3(px(545), py(y), 0.003), v3(px(1072), py(y), 0.003), 0.0032, m);
    for (const x of [545, 1072]) rod(PD.s, v3(px(x), py(1514), 0.003), v3(px(x), py(1592), 0.003), 0.0032, m);
    round(PD, 0.0172, 0.013, px(810), py(1772), M.cap, 40, 0.0182);
    box(PD.s, 0.0345, 0.0028, 0.003, px(810), py(1772), 0.0145, M.bezel);
    for (const x of [528, 590, 1022, 1086]) round(PD, 0.0028, 0.0052, px(x), py(1800), M.metal, 12);
    // Ribbed rolls close the pedestal off at its aft end.
    for (const [a, b] of [[126, 560], [740, 1178]]) {
      const roll = cylinder(PD.s, 0.02, 0.02, (b - a) * PK, px((a + b) / 2), py(1893), -0.012, M.padded, 22);
      roll.rotation.z = Math.PI / 2;
      for (let i = 0; i < 9; i++) {
        const t = (i / 8) * Math.PI;
        rod(PD.s, v3(px(a + 6), py(1893) + Math.cos(t) * 0.0202, -0.012 + Math.sin(t) * 0.0202), v3(px(b - 6), py(1893) + Math.cos(t) * 0.0202, -0.012 + Math.sin(t) * 0.0202), 0.0012, M.seatFrame);
      }
    }
    // The black strip that ends the upper panels, and the pedestal's dark edge trims.
    rod(PD.s, v3(px(66), py(978), -0.002), v3(px(1244), py(978), -0.002), 0.0055, m);
    for (const side of [-1, 1]) {
      slab(PD.s, px(655) + side * 0.289 - 0.0045, px(655) + side * 0.289 + 0.0045, py(975), py(0), -0.05, 0.004, M.trim);
      slab(PD.s, px(655) + side * 0.262 - 0.0045, px(655) + side * 0.262 + 0.0045, py(1885), py(985), -0.05, 0.004, M.trim);
    }
  }

  // Hand rests with the trackball and its wheel.
  for (const right of [false, true]) {
    const cx = px(right ? 1096 : 205),
      inward = right ? -1 : 1,
      m = satin(0x8ea2b6, 0.42, 0.02);
    // A smooth dome the heel of the hand lies on, squarer than an egg.
    const rest = sphere(PD.d, 1, 1, 1, cx, py(395), -0.002, m, 40);
    {
      const p = rest.geometry.attributes.position,
        at = v3(0, 0, 0),
        soft = (v, k) => Math.sign(v) * Math.abs(v) ** k;
      for (let i = 0; i < p.count; i++) {
        at.fromBufferAttribute(p, i).normalize();
        const flat = Math.hypot(at.x, at.y) || 1,
          reach = flat / (Math.abs(at.x / flat) ** 2.9 + Math.abs(at.y / flat) ** 2.9) ** (1 / 2.9);
        p.setXYZ(i, (at.x / flat) * reach * 0.0625, (at.y / flat) * reach * 0.0465, soft(at.z, 0.8) * (0.043 - 0.006 * at.y));
      }
      rest.scale.set(1, 1, 1);
      rest.geometry.computeVertexNormals();
    }
    const ball = sphere(PD.d, 0.0185, 0.0185, 0.014, cx, py(300), 0.004, M.cap, 24);
    const well = new THREE.Mesh(new THREE.TorusGeometry(0.0195, 0.0025, 8, 32), M.panel);
    well.position.set(cx, py(300), 0.001);
    PD.s.add(well);
    const scroll = cylinder(PD.s, 0.0135, 0.0135, 0.0085, cx + inward * 0.039, py(253), -0.004, M.cap, 26);
    scroll.rotation.z = Math.PI / 2 + inward * 0.12;
    for (let i = 0; i < 7; i++) {
      const a = -1.05 + i * 0.35;
      box(PD.s, 0.0088, 0.0012, 0.0014, cx + inward * 0.039, py(253) + Math.sin(a) * 0.0136, -0.004 + Math.cos(a) * 0.0136, M.seatFrame);
    }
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
    half = 165 * PK;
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
    for (const [t, label] of [[1, 'TO\nGA'], [0.86, 'FLX\nMCT'], [0.68, 'CL'], [0.42, 'A/T'], [0.31, 'HR'], [0, '0'], [-0.2, 'REV']]) {
      const a = detent(t),
        [y, z] = onDrum(a, drum.r + 0.0008);
      legendPlane(PD.d, label, px(652) + side * 0.0665, y, z, 0.013, 0.011, new THREE.Color(0.85, 0.88, 0.9)).rotation.x = a;
      box(PD.s, 0.005, 0.0012, 0.001, px(652) + side * 0.0565, y, z, M.grey).rotation.x = a;
    }
  const thrust = [],
    lever = satin(0x0d0e10, 0.2, 0.25);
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
    const arm = pad(pivot, 0.0276, 0.021, 0.08, 0, -0.002, drum.r + 0.042, lever, 0.0035);
    const grip = cylinder(pivot, 0.0172, 0.0172, 0.0288, 0, 0.002, drum.r + 0.082, lever, 30);
    for (const e of [-1, 1]) cylinder(pivot, 0.0179, 0.0179, 0.0022, e * 0.0118, 0.002, drum.r + 0.082, lever, 30).rotation.z = Math.PI / 2;
    grip.rotation.z = Math.PI / 2;
    grip.name = arm.name = 'Thrust levers';
    drag('throttle', grip, arm);
    if (i % 3 === 0) {
      const s = i ? 1 : -1;
      cylinder(pivot, 0.0172, 0.0095, 0.02, s * 0.0242, 0.002, drum.r + 0.082, lever, 24).rotation.z = (s * Math.PI) / 2;
      const red = cylinder(pivot, 0.0055, 0.0055, 0.004, s * 0.035, 0.002, drum.r + 0.082, satin(0xb3261e, 0.4), 16);
      red.rotation.z = Math.PI / 2;
      tagAction('autothrottle', 'Autothrust disconnect', red);
    }
    const number = legendPlane(pivot, String(i + 1), 0, -0.0128, drum.r + 0.047, 0.017, 0.02, new THREE.Color(0.9, 0.92, 0.94));
    number.rotation.x = Math.PI / 2;
    // Only the inner engines have reversers.
    if (i === 1 || i === 2) {
      const mat = satin(0x24272a, 0.4, 0.2),
        latch = pad(pivot, 0.023, 0.01, 0.045, 0, 0.024, drum.r + 0.07, mat, 0.004);
      tagAction('reverse', 'Reverse thrust, engine ' + (i + 1), latch);
      controls.push({
        action: 'reverse',
        mat,
        cap: latch,
        set(on, highlight, pulse) {
          latch.rotation.x = on ? 0.9 : 0.1;
          latch.position.y = on ? 0.038 : 0.024;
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

  // Engine master switches: a scooped cowl with fins that keep a sleeve off the switches.
  {
    const steps = 10,
      deep = (t) => 0.002 + 0.034 * (1 - Math.cos((t * Math.PI) / 2)), // the cowl curls up towards the nose
      line = (t) => py(600 - 72 * t);
    for (let k = 0; k < steps; k++) {
      const [a, b] = [k / steps, (k + 1) / steps],
        flare = (t) => 0.004 * t * t;
      kit.quad(PD.s, v3(px(432) - flare(a), line(a), deep(a)), v3(px(868) + flare(a), line(a), deep(a)), v3(px(868) + flare(b), line(b), deep(b)), v3(px(432) - flare(b), line(b), deep(b)), M.cowl);
    }
    rod(PD.s, v3(px(425), line(1), deep(1)), v3(px(875), line(1), deep(1)), 0.003, M.panel);
    slab(PD.s, px(428), px(872), line(1) - 0.0005, line(1) + 0.002, 0, 0.036, M.panel);
    // Each fin sweeps from the rim of the cowl down to the panel.
    const fin = new THREE.Shape();
    fin.moveTo(line(1), 0);
    fin.lineTo(line(1), 0.038);
    fin.quadraticCurveTo(line(0.45), 0.032, py(648), 0.006);
    fin.lineTo(py(652), 0);
    for (const x of [534, 651, 768]) {
      const g = new THREE.ExtrudeGeometry(fin, { depth: 0.0022, bevelEnabled: true, bevelSize: 0.0008, bevelThickness: 0.0008, bevelSegments: 2 });
      // Shape x is the panel's y, shape y its height.
      g.applyMatrix4(new THREE.Matrix4().makeBasis(v3(0, 1, 0), v3(0, 0, 1), v3(1, 0, 0))).translate(px(x) - 0.0011, 0, 0);
      PD.s.add(new THREE.Mesh(g, M.cowl));
    }
  }
  [473, 590, 707, 823].forEach((x, i) => {
    const action = 'start' + (i + 1),
      pivot = new THREE.Group(),
      mat = satin(0x1a1614, 0.35, 0.15);
    pivot.position.set(px(x + 2), py(646), 0.002);
    PD.d.add(pivot);
    slab(PD.s, px(x - 18), px(x + 22), py(664), py(602), 0, 0.0012, M.bezel);
    pad(pivot, 0.0262, 0.0262, 0.005, 0, 0, 0.0262, M.metal, 0.002);
    const head = pad(pivot, 0.024, 0.024, 0.026, 0, 0, 0.0165, mat, 0.0025);
    const tag = legendPlane(pivot, String(i + 1), 0, -0.003, 0.0299, 0.011, 0.012, new THREE.Color(0.9, 0.92, 0.94));
    const lamp = new THREE.MeshBasicMaterial({ map: kit.legendTexture('FIRE\nFAULT', 1.4, 'bold', true), toneMapped: false, transparent: true, color: LIT.dim.clone() });
    const fault = kit.flatPlane(pivot, 0.0195, 0.0125, 0, 0.0055, 0.0301, lamp);
    tagAction(action, 'Engine ' + (i + 1) + ' master', head, tag, box(PD.d, 0.04, 0.05, 0.04, px(x + 2), py(630), 0.02, M.pick));
    controls.push({
      action,
      mat,
      cap: head,
      indicator: (s) => s.engines?.[i] > 0.15,
      set(on, highlight, pulse, s) {
        const set = Boolean(s.engineRunning?.[i] || s.engineStarting?.[i]);
        pivot.position.y += (py(set ? 618 : 648) - pivot.position.y) * 0.3;
        const fire = s.failures?.['engineFire' + (i + 1)];
        fault.visible = Boolean(fire || s.failures?.['engine' + (i + 1)]);
        tag.visible = !fault.visible;
        lamp.color.copy(fire ? LIT.red : LIT.amber);
        glowCap(mat, highlight, pulse);
      },
    });
  });

  // Speedbrake and flap levers slide in their slots.
  const slider = (x, name, top = 0) => {
    const g = new THREE.Group(),
      mat = satin(0x0f1011, 0.24, 0.25);
    g.position.set(px(x), py(1042), 0);
    PD.d.add(g);
    const shaft = rod(g, v3(0, 0, -0.01), v3(0, 0.004, 0.05 + top), 0.0042, M.chrome, 0.0036);
    shaft.name = name;
    // A rounded square knob, hollowed under the fingers.
    const head = pad(g, 0.037, 0.03, 0.017, 0, 0.004, 0.061 + top, mat, 0.0075);
    pad(g, 0.026, 0.02, 0.016, 0, 0.004, 0.05 + top, mat, 0.006).name = name;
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
  const flapLever = slider(966, 'Flap lever', 0.012);
  // The flap lever runs over a raised, curved quadrant.
  {
    const rise = (v) => 0.021 * Math.sin(Math.PI * clamp((v - 990) / 262, 0, 1)) ** 0.55,
      skins = 22;
    for (let k = 0; k < skins; k++) {
      const [a, b] = [k, k + 1].map((i) => 990 + (i / skins) * 262);
      for (const side of [-1, 1]) {
        const [x0, x1] = side < 0 ? [px(898), px(951)] : [px(981), px(1034)],
          skinned = kit.quad(PD.s, v3(x0, py(b), rise(b)), v3(x1, py(b), rise(b)), v3(x1, py(a), rise(a)), v3(x0, py(a), rise(a)), flapFace(side)),
          uv = skinned.geometry.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - ((uv.getY(i) > 0.5 ? a : b) - 990) / 262);
        const out = side < 0 ? x0 : x1,
          slot = side < 0 ? x1 : x0;
        for (const x of [out, slot]) {
          const wall = [v3(x, py(b), rise(b)), v3(x, py(a), rise(a)), v3(x, py(a), 0), v3(x, py(b), 0)];
          kit.quad(PD.s, ...wall, x === slot ? M.trim : M.panel);
        }
      }
      kit.quad(PD.s, v3(px(951), py(b), rise(b) * 0.55), v3(px(981), py(b), rise(b) * 0.55), v3(px(981), py(a), rise(a) * 0.55), v3(px(951), py(a), rise(a) * 0.55), M.trim);
    }
  }
  function flapFace(side) {
    flapFace.made ??= {};
    return (flapFace.made[side] ??= (() => {
      const pen = new Pen(53 * PK, 262 * PK, 3600).paint((p) => {
        const y = (v) => (1121 - v) * PK,
          x = -side * 19 * PK;
        p.line([[x, y(1048)], [x, y(1206)]], 0.6);
        ['0', '1', '2', '3', 'FULL'].forEach((l, i) => {
          const at = y(1048 + i * 39.5);
          p.line([[x, at], [x + side * 7 * PK, at]], 0.6);
          p.text(l, x + side * (l.length > 1 ? 24 : 15) * PK, at, l.length > 1 ? 3.8 : 5);
        });
      });
      const m = new THREE.MeshStandardMaterial({ map: pen.face.texture, emissiveMap: pen.ink.texture, emissive: 0xfff0dc, emissiveIntensity: 0, roughness: 0.6, metalness: 0.06, side: THREE.DoubleSide });
      plates.push(m);
      return m;
    })());
  }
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
  round(PD, 0.0168, 0.006, px(657), py(1432), M.grey, 32, 0.0175);
  {
    const fin = new THREE.Shape([[0, 0.021], [0.0085, 0], [0, -0.021], [-0.0085, 0]].map(([x, y]) => new THREE.Vector2(x, y))),
      g = new THREE.ExtrudeGeometry(fin, { depth: 0.014, bevelEnabled: true, bevelSize: 0.0014, bevelThickness: 0.0014, bevelSegments: 3 }),
      turn = new THREE.Mesh(g, M.grey);
    turn.position.set(px(657), py(1432), 0.006);
    PD.s.add(turn);
    box(PD.s, 0.0014, 0.012, 0.0008, px(657), py(1432) + 0.012, 0.0217, M.cap);
  }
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
  // OFF: the pointer looks to the nose and the bar lies across. ON: turned to the right.
  const handle = pad(park, 0.066, 0.0175, 0.02, 0, -0.012, 0.028, parkMat, 0.006),
    stem = cylinder(park, 0.0105, 0.013, 0.024, 0, 0, 0.01, M.bezel, 18),
    nose = pad(park, 0.0085, 0.034, 0.011, 0, 0.012, 0.024, parkMat, 0.004);
  const words = legendPlane(park, 'PULL AND TURN', 0, -0.012, 0.0384, 0.058, 0.0085, new THREE.Color(0.86, 0.88, 0.9));
  words.rotation.z = Math.PI;
  stem.rotation.x = Math.PI / 2;
  tagAction('brake', 'Parking brake handle', handle, stem, nose, words, box(park, 0.07, 0.07, 0.05, 0, 0, 0.02, M.pick));
  controls.push({
    action: 'brake',
    mat: parkMat,
    cap: handle,
    set(on, highlight, pulse) {
      park.rotation.z += ((on ? -Math.PI / 2 : 0) - park.rotation.z) * 0.25;
      glowCap(parkMat, highlight, pulse);
    },
  });

  function placedGroup(parent, x, y, z, turn = 0) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = turn;
    parent.add(g);
    return g;
  }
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
    pad(S, 0.09, 0.05, 0.24, sx, -0.535, 0.14, M.padded, 0.022);
    // Sidestick on its stepped gaiter.
    for (let i = 0; i < 5; i++) tier(S, 0.15 - i * 0.02, 0.17 - i * 0.023, 0.0125, sx, -0.558 + i * 0.0115, -0.24, M.gaiter, 0.018, 0.003);
    const stick = new THREE.Group();
    stick.position.set(sx, -0.505, -0.24);
    stick.rotation.order = 'XYZ';
    cockpit.add(stick);
    pad(stick, 0.05, 0.02, 0.055, 0, 0.004, 0, M.cap, 0.007);
    const grip = new THREE.Mesh(stickGrip(), M.cap);
    grip.position.y = 0.006;
    grip.rotation.set(-0.06, 0, side * 0.09, 'ZXY');
    stick.add(grip);
    // The takeover button looks inboard, under the thumb; the radio trigger is in front.
    const red = cylinder(stick, 0.0068, 0.0068, 0.009, -side * 0.0215, 0.137, -0.012, satin(0xc3201a, 0.35), 18);
    red.rotation.z = Math.PI / 2;
    cylinder(stick, 0.0088, 0.0088, 0.004, -side * 0.0165, 0.137, -0.012, M.metal, 18).rotation.z = Math.PI / 2;
    pad(stick, 0.013, 0.024, 0.011, 0, 0.104, -0.026, M.padded, 0.004);
    pad(stick, 0.022, 0.003, 0.028, -side * 0.012, 0.1605, -0.018, M.trim, 0.0012).rotation.x = -0.18;
    grip.name = red.name = side < 0 ? 'Captain sidestick' : 'First officer sidestick';
    drag('stick', grip, red);
    sticks.push(stick);
    // Nosewheel tiller, outboard, then cup holders.
    const tx = x0 + side * 0.57;
    // A pear-shaped handle on a pale disc; the button on top frees the pedals from the nosewheel.
    cylinder(S, 0.047, 0.051, 0.01, tx, -0.553, -0.27, M.gaiter, 36);
    cylinder(S, 0.026, 0.034, 0.02, tx, -0.54, -0.27, M.cap, 28);
    const pear = placedGroup(S, tx, -0.522, -0.27, side * 0.5);
    sphere(pear, 0.033, 0.02, 0.037, 0, 0, 0, M.cap, 28);
    pad(pear, 0.026, 0.02, 0.08, 0, -0.002, 0.05, M.cap, 0.0095);
    sphere(pear, 0.0155, 0.0125, 0.017, 0, -0.002, 0.09, M.cap, 18);
    cylinder(pear, 0.0135, 0.0135, 0.006, 0, 0.0195, -0.004, M.trim, 26);
    const label = legendPlane(pear, 'PEDAL\nDISC', 0, 0.0229, -0.004, 0.022, 0.015, new THREE.Color(0.86, 0.88, 0.9));
    label.rotation.x = -Math.PI / 2;
    // The double cup holder.
    for (const z of [0.02, 0.1]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0425, 0.0055, 10, 36), M.padded);
      rim.position.set(tx, -0.5555, z);
      rim.rotation.x = Math.PI / 2;
      S.add(rim);
      cylinder(S, 0.041, 0.041, 0.002, tx, -0.5565, z, M.bezel, 32);
    }
    // Onboard information display, set into the panel ahead of the stick.
    const OF = frame(x0 + side * 0.335, -0.505, -0.63, -0.24, -side * 0.5);
    // It sits in a moulded wall that joins the main panel to the side of the cockpit.
    slab(OF.s, side < 0 ? -0.235 : -0.19, side < 0 ? 0.19 : 0.235, -0.13, 0.165, -0.05, -0.0005, M.surround);
    slab(OF.s, -0.082, 0.082, 0.107, 0.152, 0, 0.006, M.panel);
    for (const x of [-0.075, 0.075]) for (const y of [0.112, 0.147]) cylinder(OF.s, 0.0026, 0.0026, 0.0016, x, y, 0.0072, M.metal, 10).rotation.x = Math.PI / 2;
    instruments.push(kit.displayUnit(OF, M, { x: 0, y: -0.012, w: 0.24, h: 0.18, cw: 640, ch: 480, drawer: show.drawTerminal, name: side < 0 ? 'Captain information display' : 'First officer information display', every: 24, phase: side < 0 ? 5 : 17, action: 'map', bezel: 0.016 }));
    plate(OF, 0.142, 0.037, 3000, (p) => {
      p.text('CONSOLE\n& FLOOR LT', -0.034, 0.013, 2.5);
      p.text('BRT', -0.052, 0.003, 2.2);
      p.text('DIM', -0.052, -0.005, 2.2);
      p.text('OFF', -0.052, -0.013, 2.2);
      p.text('OIT SIDE', 0.036, 0.0145, 2.5);
      p.text('NSS\nAVNCS', 0.055, 0.001, 2.2);
      p.text('FLT OPS', 0.055, -0.013, 2.2);
    }, { y: 0.1295, z: 0.0065 });
    const SW = { s: placedGroup(OF.s, 0, 0, 0.0065), d: placedGroup(OF.d, 0, 0, 0.0065) };
    for (const x of [-0.034, 0.034]) kit.toggleSwitch(SW, M, controls, { x, y: 0.1255, size: 0.6, indicator: () => true });
    // Oxygen mask box in the side wall.
    const wall = C + side * 1.18;
    pad(S, 0.06, 0.12, 0.2, wall - side * 0.02, -0.44, 0.3, M.lower, 0.012);
    legendPlane(cockpit, 'OXY MASK', wall - side * 0.0515, -0.42, 0.3, 0.08, 0.016, new THREE.Color(0.8, 0.83, 0.85)).rotation.y = (-side * Math.PI) / 2;
  }

  // ---- Overhead panel ---------------------------------------------------------------
  overhead({ centre: C, M, live, wiping: () => cockpit.userData.wiping, frame, plate, push, blank, knob, round, controls, animators, radioScreen });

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
      for (const { g, side } of pedals) g.position.z = -0.78 + side * rudder * 0.045;
      // Legends are backlit at night, as bright as the dimmer says.
      const night = 1 - (cockpit.userData.daylight ?? 1),
        glow = s.electrical ? night * [0, 0.28, 0.6, 1.15][s.panelLights ?? 2] : 0;
      for (const m of plates) m.emissiveIntensity = glow;
      cockpit.userData.screens = kit.displayPower(s) ? 1 : 0;
      show.setUtc(cockpit.userData.utc);
      show.setDaylight(cockpit.userData.daylight ?? 1);
      for (const a of animators) a(s, pulse, blink);
    },
  };
}
