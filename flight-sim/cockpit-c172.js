import * as THREE from 'three';
import { canvas, text, path, circle, attitude, halo } from './aircraft.js';
import { addCabinFittings, trim } from './c172-cabin.js';
import { deckLight } from './deck-light.js';
import { finishCessna } from './models.js';
import { finishGlass } from './c172-skin.js';
import { canvases, finished } from './pictures.js';
import { shadowTarget } from './shadows.js';

// C172 flight deck built from the interior of the imported model. The model
// supplies the panel, switches, yokes and trim; this file lays live instruments
// over its painted gauges, animates the controls and makes the switches work.
// Positions are metres in the aircraft frame (+X starboard, +Y up, -Z nose).
export const C172_EYE = [-0.22, 0.43, 0.12];
const DEG = Math.PI / 180,
  TILT = -0.054; // the panel leans away from the pilot
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const INK = '#eeeadf',
  FACE = '#14171a';
const powered = (s) => Boolean((s.battery || s.alternator) && s.avionics);

const flat = (texture, extra) => new THREE.MeshBasicMaterial({ map: texture, ...extra });

export function fitCessna(root, controls, skin) {
  const deck = new THREE.Group(),
    model = root.clone(true),
    instruments = [],
    moving = [],
    targets = [],
    lit = [];
  deck.name = 'C172S flight deck';
  deck.position.set(...C172_EYE).multiplyScalar(-1);
  deck.add(model);
  // Flaps, ailerons, tail and propeller seen from the seat follow the ones outside,
  // and the inside of the skin shows only when that one has holes.
  const twins = [], copies = [];
  model.traverse((o) => copies.push(o));
  let at = 0;
  root.traverse((o) => {
    const copy = copies[at++];
    if (/ pivot$|^inner skin$/.test(o.name) || / pivot$/.test(o.parent?.name)) twins.push([o, copy]);
  });
  // The people and the cabin lamps in the exterior model are for looking in.
  model.getObjectByName('people aboard')?.removeFromParent();
  const lamps = [];
  model.traverse((o) => o.isLight && lamps.push(o));
  for (const l of lamps) l.removeFromParent();
  // The wings and cowling seen from the seat get the same rain and lights as
  // outside, measured from the pilot's eye instead.
  const own = skin && { ...skin, uToE: { value: new THREE.Matrix4().makeTranslation(...C172_EYE) } };
  const paints = new Map();
  deck.updateMatrixWorld(true);
  const find = (name) => {
    let hit = null;
    model.traverse((o) => {
      if (!hit && o.name.startsWith(name)) hit = o;
    });
    return hit;
  };
  // Cabin parts sit centimetres from the eye: keep them when culling would not.
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    // The roof, pillars and wings cut the sunlight that reaches the cabin.
    o.receiveShadow = /Interior|Dynamic|Static/.test(o.name) && !o.material.transparent;
    o.castShadow = !o.material.transparent && /Interior_Interior_Body|Exterior_Body|Seats|Steering/.test(o.name);
    if (own && o.material.name === 'Body_MAT') {
      if (!paints.has(o.material)) paints.set(o.material, finishCessna(o.material.clone(), own));
      o.material = paints.get(o.material);
    }
    if (/Dynamic|Static|Interior/.test(o.name) && o.material.isMeshStandardMaterial) {
      o.material = o.material.clone();
      o.material.envMapIntensity = 0.9;
      // The light volume knows better than the map, which is black on the doors.
      o.material.aoMapIntensity = 0.35;
      o.material.emissiveIntensity = 0;
      // The knobs are pure white in the source and clip in daylight.
      if (/Interior_Buttons/.test(o.name)) o.material.color.setHex(0x1b1c1e);
      else if (/Paddle/.test(o.name)) o.material.color.multiplyScalar(0.22);
      else if (/Buttons/.test(o.name)) o.material.color.multiplyScalar(0.5);
      if (/Steering/.test(o.name)) {
        o.material.map = null;
        o.material.color.setHex(0x2b2d30);
        o.material.roughness = 0.62;
      }
      o.material.metalness *= 0.5;
      o.material.roughness = Math.max(0.5, o.material.roughness);
      trim(o.material);
      lit.push(o.material);
    }
    // Sun visors of smoked acrylic.
    if (/MI_Glass1/.test(o.name)) {
      o.material = new THREE.MeshStandardMaterial({ color: 0x1c2420, roughness: 0.12, transparent: true, opacity: 0.62, side: THREE.DoubleSide, envMapIntensity: 0.6, depthWrite: false });
      o.castShadow = o.receiveShadow = false;
    }
    // From in here the glass and the propeller are drawn with everything else.
    if (o.layers.mask !== 1) {
      o.layers.set(0);
      o.material = o.material.clone();
      if (o.material.name === 'Glass_MAT') finishGlass(o.material);
    }
    // Marker glows and the static display art would double up with live ones.
    if (o.material?.isSpriteMaterial || o.material?.isMeshBasicMaterial) o.visible = false;
  });
  model.traverse((o) => {
    if (o.isSprite) o.visible = false;
  });

  // Turn or slide one of the model's own parts about a point.
  const pivot = (name, x, y, z) => {
    const node = find(name);
    if (!node) return null;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    deck.add(g);
    g.updateMatrixWorld(true);
    g.attach(node);
    g.userData.home = g.position.clone();
    return g;
  };

  // --- Dials -----------------------------------------------------------------
  const faces = [], dials = [];
  // kept: the face is painted again and again.
  const disc = (x, y, z, r, paint, kept = false) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.x = TILT;
    deck.add(g);
    const t = canvas(512, 512);
    t.ctx.fillStyle = FACE;
    t.ctx.fillRect(0, 0, 512, 512);
    paint?.(t.ctx);
    t.texture.anisotropy = 16;
    if (!kept) finished(t.texture);
    const m = flat(t.texture);
    faces.push(m);
    const face = new THREE.Mesh(new THREE.CircleGeometry(r, 64), m);
    g.add(face);
    // Domed cover glass catches a little sky.
    const lens = new THREE.CircleGeometry(r, 48);
    // Shallow convex normals bend reflections without moving the glass into the needles.
    const { position, normal } = lens.attributes;
    const n = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      n.set(position.getX(i) * .12 / r, position.getY(i) * .12 / r, 1).normalize();
      normal.setXYZ(i, n.x, n.y, n.z);
    }
    const glass = new THREE.Mesh(
      lens,
      new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.10, envMapIntensity: 1.1, depthWrite: false }),
    );
    glass.position.z = 0.0045;
    g.add(glass);
    const bezel = new THREE.Mesh(
      new THREE.TorusGeometry(r, r * 0.05, 8, 64),
      new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.55 }),
    );
    bezel.position.z = 0.001;
    g.add(bezel);
    lit.push(bezel.material);
    dials.push({ g, r });
    return { g, t, r, face };
  };
  const needle = (dial, length, width, colour = 0xf2efe6, lift = 0.0015, tail = 0.22) => {
    const L = dial.r * length,
      w = dial.r * width;
    const shape = new THREE.Shape([
      new THREE.Vector2(-w, -L * tail),
      new THREE.Vector2(w, -L * tail),
      new THREE.Vector2(w * 0.9, L * 0.82),
      new THREE.Vector2(0, L),
      new THREE.Vector2(-w * 0.9, L * 0.82),
    ]);
    const m = new THREE.MeshBasicMaterial({ color: colour });
    faces.push(m);
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), m);
    mesh.position.z = lift;
    dial.g.add(mesh);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(dial.r * 0.09, 20), new THREE.MeshBasicMaterial({ color: 0x3b3c3d }));
    cap.position.z = lift + 0.0004;
    dial.g.add(cap);
    return mesh;
  };
  // Angles are clockwise from twelve o'clock, in degrees.
  const polar = (a, r) => [256 + Math.sin(a * DEG) * r, 256 - Math.cos(a * DEG) * r];
  const tick = (ctx, a, r0, r1, w = 4, colour = INK) => path(ctx, [polar(a, r0), polar(a, r1)], colour, w);
  const arc = (ctx, a, b, r, colour, w) => {
    ctx.beginPath();
    ctx.arc(256, 256, r, (a - 90) * DEG, (b - 90) * DEG);
    ctx.strokeStyle = colour;
    ctx.lineWidth = w;
    ctx.stroke();
  };
  const mark = (ctx, value, a, r, size) => text(ctx, String(value), ...polar(a, r), size, INK, 'center', 'bold');

  // Needle gauge on a linear scale between two angles.
  const gauge = (x, y, z, r, { title, unit, min, max, from = -135, to = 135, major, minor, arcs = [], read, format = String }) => {
    const angle = (v) => from + ((clamp(v, min, max) - min) / (max - min)) * (to - from);
    const dial = disc(x, y, z, r, (ctx) => {
      for (const [a, b, colour] of arcs) arc(ctx, angle(a), angle(b), 226, colour, 14);
      for (let v = min; v <= max + 1e-6; v += minor) tick(ctx, angle(v), 214, 236, 4);
      for (let v = min; v <= max + 1e-6; v += major) {
        tick(ctx, angle(v), 200, 236, 8);
        mark(ctx, format(v), angle(v), 164, 44);
      }
      text(ctx, title, 256, 342, 36, INK, 'center', 'bold');
      if (unit) text(ctx, unit, 256, 382, 26, '#b9b6ac', 'center');
    });
    const hand = needle(dial, 0.84, 0.035);
    moving.push((s, dt) => {
      const goal = -angle(read(s)) * DEG;
      hand.rotation.z += (goal - hand.rotation.z) * (1 - Math.exp(-dt * 9));
    });
    return dial;
  };

  // Airspeed: white, green and yellow arcs and the red line of a C172S.
  const speed = (v) => (v < 40 ? (v / 40) * 28 : 28 + ((Math.min(v, 200) - 40) / 160) * 300);
  const asi = disc(-0.311, 0.2367, -0.5965, 0.0379, (ctx) => {
    arc(ctx, speed(48), speed(129), 226, '#3f9e4c', 14);
    arc(ctx, speed(129), speed(163), 226, '#d9b92f', 14);
    arc(ctx, speed(40), speed(85), 209, '#f2f0e8', 9);
    for (let v = 40; v <= 200; v += 5) tick(ctx, speed(v), v % 10 ? 218 : 204, 236, v % 10 ? 3 : 6);
    for (let v = 40; v <= 200; v += 20) mark(ctx, v, speed(v), 160, 42);
    tick(ctx, speed(163), 196, 240, 11, '#d8352b');
    text(ctx, 'AIRSPEED', 256, 176, 24, INK, 'center', 'bold');
    text(ctx, 'KNOTS', 256, 334, 30, INK, 'center', 'bold');
  });
  const asiHand = needle(asi, 0.86, 0.036);
  moving.push((s) => (asiHand.rotation.z = -speed(Math.max(0, s.ias || 0)) * DEG));

  // Attitude: redrawn horizon behind a fixed aircraft symbol.
  const ai = disc(-0.2243, 0.2367, -0.5965, 0.0379, null, true);
  instruments.push({
    phase: 0,
    draw: (s) => {
      const { ctx } = ai.t;
      attitude(ctx, 0, 0, 512, 512, s, true);
      circle(ctx, 256, 256, 244, '#101417', 26);
      for (const a of [-60, -30, -20, -10, 10, 20, 30, 60]) tick(ctx, a, a % 30 ? 218 : 206, 234, a % 30 ? 4 : 7);
      path(ctx, [[256, 34], [246, 14], [266, 14]], '#f0913a', 2, '#f0913a');
      ai.t.texture.needsUpdate = true;
    },
  });

  // Altimeter: three pointers, set to the local pressure.
  const altimeter = (x, y) => {
    const dial = disc(x, y, -0.5965, 0.0379, (ctx) => {
      for (let i = 0; i < 50; i++) tick(ctx, i * 7.2, i % 5 ? 218 : 202, 236, i % 5 ? 3 : 7);
      for (let i = 0; i < 10; i++) mark(ctx, i, i * 36, 168, 50);
      text(ctx, 'ALT', 256, 190, 30, INK, 'center', 'bold');
      text(ctx, '100 FT', 330, 100, 18, '#b9b6ac', 'center');
      ctx.fillStyle = '#050607';
      ctx.fillRect(330, 238, 84, 36);
    });
    const ten = needle(dial, 0.45, 0.05, 0xd8d4c8, 0.0012, 0.1),
      thousand = needle(dial, 0.56, 0.06, 0xf2efe6, 0.0018),
      hundred = needle(dial, 0.88, 0.032, 0xf2efe6, 0.0024);
    const baro = canvas(96, 40),
      window0 = new THREE.Mesh(new THREE.PlaneGeometry(0.0125, 0.0052), flat(baro.texture));
    window0.position.set(0.0172, 0, 0.0008);
    dial.g.add(window0);
    faces.push(window0.material);
    let shown;
    moving.push((s) => {
      const ft = (s.alt || 0) / 0.3048;
      hundred.rotation.z = (-(ft % 1000) / 1000) * 2 * Math.PI;
      thousand.rotation.z = (-(ft % 10000) / 10000) * 2 * Math.PI;
      ten.rotation.z = (-ft / 100000) * 2 * Math.PI;
      if (shown === canvases.epoch) return;
      shown = canvases.epoch;
      baro.ctx.fillStyle = '#050607';
      baro.ctx.fillRect(0, 0, 96, 40);
      text(baro.ctx, '29.92', 48, 21, 30, INK, 'center', 'bold');
      baro.texture.needsUpdate = true;
    });
  };
  altimeter(-0.1339, 0.2404);
  altimeter(0.3415, 0.239);

  // Course indicators. The first shows the planned track to the next waypoint. The
  // second is tuned to nothing in range, so it stays centred behind its red flag.
  const cdi = (x, y, label, read) => {
    const dial = disc(x, y, -0.5965, 0.0379, (ctx) => {
      for (let i = 0; i < 72; i++) tick(ctx, i * 5, i % 2 ? 222 : 212, 236, 3);
      for (let i = 0; i < 12; i++) mark(ctx, { 0: 'N', 3: 'E', 6: 'S', 9: 'W' }[i] || i * 3, i * 30, 186, 30);
      for (let i = -5; i <= 5; i++) if (i) circle(ctx, 256 + i * 22, 256, 4, INK, 2, INK);
      circle(ctx, 256, 256, 12, INK, 3);
      text(ctx, label, 318, 186, 22, INK, 'center', 'bold');
    });
    const bar = needle(dial, 0.6, 0.02, 0xf2efe6, 0.0018, 1);
    const t = canvas(96, 48);
    t.ctx.fillStyle = '#c3281e';
    t.ctx.fillRect(0, 0, 96, 48);
    text(t.ctx, 'NAV', 48, 26, 36, INK, 'center', 'bold');
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(dial.r * 0.26, dial.r * 0.13), flat(finished(t.texture)));
    flag.position.set(dial.r * -0.26, dial.r * -0.24, 0.001);
    faces.push(flag.material);
    dial.g.add(flag);
    moving.push((s, dt) => {
      const off = read?.(s);
      flag.visible = off === undefined;
      bar.position.x += (clamp((off || 0) / 10, -1, 1) * dial.r * 0.43 - bar.position.x) * (1 - Math.exp(-dt * 4));
    });
  };
  cdi(-0.0453, 0.2404, 'NAV 1', (s) => (powered(s) && s.toHeading !== undefined ? ((s.toHeading - (s.heading || 0) + 540) % 360) - 180 : undefined));

  // Turn coordinator with a ball that answers side force.
  const turn = disc(-0.3121, 0.1458, -0.592, 0.0379, (ctx) => {
    for (const a of [-90, -70, 70, 90]) tick(ctx, a, 190, 232, 12);
    text(ctx, 'TURN COORDINATOR', 256, 130, 26, INK, 'center', 'bold');
    text(ctx, 'L', 96, 344, 38, INK, 'center', 'bold');
    text(ctx, 'R', 416, 344, 38, INK, 'center', 'bold');
    text(ctx, '2 MIN', 256, 440, 26, INK, 'center', 'bold');
    ctx.fillStyle = '#d9d5c4';
    ctx.beginPath();
    ctx.ellipse(256, 352, 104, 22, 0, 0, 7);
    ctx.fill();
    for (const x of [224, 288]) path(ctx, [[x, 328], [x, 376]], '#14171a', 5);
  });
  const symbol = new THREE.Group(),
    paintWhite = new THREE.MeshBasicMaterial({ color: 0xf2efe6 });
  faces.push(paintWhite);
  for (const [w, h, y] of [[1.36, 0.045, 0], [0.16, 0.16, 0], [0.36, 0.035, 0.12]]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(w * turn.r, h * turn.r), paintWhite);
    bar.position.y = y * turn.r;
    symbol.add(bar);
  }
  symbol.position.set(0, 0.0016, 0.0018);
  const ball = new THREE.Mesh(new THREE.CircleGeometry(turn.r * 0.075, 20), new THREE.MeshBasicMaterial({ color: 0x08090a }));
  ball.position.set(0, -0.375 * turn.r, 0.0012);
  turn.g.add(symbol, ball);
  let lastHeading = null,
    rate = 0;
  moving.push((s, dt) => {
    const h = s.heading || 0;
    if (lastHeading !== null && dt > 0) {
      const d = ((h - lastHeading + 540) % 360) - 180;
      rate += (clamp(d / dt, -8, 8) - rate) * (1 - Math.exp(-dt * 2.5));
    }
    lastHeading = h;
    symbol.rotation.z = -clamp(rate / 3, -1.8, 1.8) * 20 * DEG;
    ball.position.x += (clamp((s.slip || 0) / 8, -1, 1) * turn.r * 0.33 - ball.position.x) * (1 - Math.exp(-dt * 3));
  });

  // Heading indicator: the card turns under a fixed aircraft.
  const hi = disc(-0.2236, 0.1458, -0.592, 0.0379);
  const card = canvas(512, 512);
  card.ctx.fillStyle = FACE;
  card.ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 72; i++) tick(card.ctx, i * 5, i % 2 ? 222 : 208, 240, i % 2 ? 3 : 6);
  for (let i = 0; i < 12; i++) {
    card.ctx.save();
    card.ctx.translate(...polar(i * 30, 174));
    card.ctx.rotate(i * 30 * DEG);
    text(card.ctx, { 0: 'N', 3: 'E', 6: 'S', 9: 'W' }[i] || String(i * 3), 0, 0, 46, INK, 'center', 'bold');
    card.ctx.restore();
  }
  card.texture.anisotropy = 8;
  hi.face.material.map = finished(card.texture);
  const bug = new THREE.Mesh(new THREE.PlaneGeometry(hi.r * 0.16, hi.r * 0.08), new THREE.MeshBasicMaterial({ color: 0xe8692c }));
  const bugArm = new THREE.Group();
  bug.position.set(0, hi.r * 0.93, 0.0012);
  bugArm.add(bug);
  hi.g.add(bugArm);
  const plane = new THREE.Shape(
    [[0, 0.42], [0.05, 0.3], [0.05, 0.12], [0.36, 0.0], [0.36, -0.06], [0.05, -0.04], [0.04, -0.28], [0.13, -0.35], [0.13, -0.4], [0, -0.36]]
      .map(([x, y]) => new THREE.Vector2(x * hi.r, y * hi.r)),
  );
  for (const side of [1, -1]) {
    const half = new THREE.Mesh(new THREE.ShapeGeometry(plane), new THREE.MeshBasicMaterial({ color: 0xe8913a, side: THREE.DoubleSide }));
    half.scale.x = side;
    half.position.z = 0.0016;
    hi.g.add(half);
  }
  moving.push((s) => {
    hi.face.rotation.z = (s.heading || 0) * DEG;
    bugArm.rotation.z = ((s.heading || 0) - (s.targetHdg || 0)) * DEG;
  });

  // Vertical speed, zero at nine o'clock.
  const climb = (fpm) => -90 + (clamp(fpm, -2000, 2000) / 2000) * 158;
  const vsi = disc(-0.1352, 0.1458, -0.592, 0.0379, (ctx) => {
    for (let v = -2000; v <= 2000; v += 100) tick(ctx, climb(v), v % 500 ? 220 : 202, 236, v % 500 ? 3 : 7);
    for (let v = -2000; v <= 2000; v += 500) mark(ctx, Math.abs(v / 100), climb(v), 166, 42);
    text(ctx, 'VERTICAL SPEED', 280, 226, 22, INK, 'center', 'bold');
    text(ctx, '100 FT PER MIN', 284, 292, 19, '#b9b6ac', 'center');
    text(ctx, 'UP', 120, 206, 24, INK, 'center', 'bold');
    text(ctx, 'DN', 120, 308, 24, INK, 'center', 'bold');
  });
  const vsiHand = needle(vsi, 0.86, 0.032);
  let shownVs = 0;
  moving.push((s, dt) => {
    shownVs += ((s.vs || 0) * 196.85 - shownVs) * (1 - Math.exp(-dt * 1.4));
    vsiHand.rotation.z = -climb(shownVs) * DEG;
  });

  // Engine and systems gauges.
  const rpm = (s) => (s.rpm || 0) * 2700;
  gauge(-0.0448, 0.147, -0.5845, 0.0385, {
    title: 'RPM', unit: 'x100', min: 0, max: 3500, major: 500, minor: 100, format: (v) => v / 100, read: rpm,
    arcs: [[2100, 2700, '#3f9e4c'], [2700, 2760, '#d8352b']],
  });
  // Two short needles on one face, left and right, as Cessna pairs them.
  const pair = (x, y, z, r, title, sides) => {
    const at = (side, v) => side.sign * (145 - ((clamp(v, side.min, side.max) - side.min) / (side.max - side.min)) * 110);
    const dial = disc(x, y, z, r, (ctx) => {
      for (const side of sides) {
        for (const [a, b, colour] of side.arcs) {
          const [p, q] = [at(side, a), at(side, b)].sort((m, n) => m - n);
          arc(ctx, p, q, 226, colour, 14);
        }
        for (let v = side.min; v <= side.max + 1e-6; v += side.minor) tick(ctx, at(side, v), 214, 236, 4);
        for (const v of side.marks) {
          tick(ctx, at(side, v), 200, 236, 8);
          mark(ctx, v, at(side, v), 166, 38);
        }
        text(ctx, side.label, 256 + side.sign * 62, 350, 30, INK, 'center', 'bold');
        text(ctx, side.unit, 256 + side.sign * 62, 384, 24, '#b9b6ac', 'center');
      }
      text(ctx, title, 256, 92, 32, INK, 'center', 'bold');
      path(ctx, [[256, 320], [256, 440]], '#b9b6ac', 2);
    });
    for (const side of sides) {
      const hand = needle(dial, 0.8, 0.034, 0xf2efe6, side.sign > 0 ? 0.0018 : 0.0014, 0.1);
      hand.rotation.z = -at(side, side.min) * DEG;
      moving.push((s, dt) => (hand.rotation.z += (-at(side, side.read(s)) * DEG - hand.rotation.z) * (1 - Math.exp(-dt * 6))));
    }
    return dial;
  };
  // Fuel weighs 2.72 kg a gallon; the selector feeds from both tanks evenly.
  const tank = (s) => (s.battery ? (s.fuel || 0) / 2.72 / 2 : 0);
  const gallons = { min: 0, max: 30, minor: 5, marks: [0, 10, 20, 30], arcs: [[0, 2.5, '#d8352b']], unit: 'GAL', read: tank };
  const fuel = pair(-0.3094, 0.0545, -0.5625, 0.0388, 'FUEL QTY', [
    { ...gallons, sign: -1, label: 'L' },
    { ...gallons, sign: 1, label: 'R' },
  ]);
  let heat = 0;
  pair(-0.1338, 0.0542, -0.586, 0.0278, 'OIL', [
    {
      sign: -1, label: 'TEMP', unit: '°F', min: 75, max: 250, minor: 25, marks: [75, 250], arcs: [[100, 245, '#3f9e4c'], [245, 250, '#d8352b']],
      read: (s) => {
        const goal = (s.rpm > 0.1 ? 62 + s.rpm * 34 : 0) + (s.outsideTemp ?? 15) * 0.5;
        heat = heat ? heat + (goal - heat) * 0.0004 : goal;
        return heat * 1.8 + 32;
      },
    },
    {
      sign: 1, label: 'PRESS', unit: 'PSI', min: 0, max: 120, minor: 10, marks: [0, 60, 115], arcs: [[0, 20, '#d8352b'], [50, 90, '#3f9e4c']],
      read: (s) => (s.rpm > 0.08 ? 46 + Math.min(1, s.rpm) * 32 : 0),
    },
  ]);
  gauge(-0.0453, 0.053, -0.585, 0.031, {
    title: 'AMPS', min: -60, max: 60, major: 30, minor: 10,
    read: (s) => (s.alternator && s.rpm > 0.2 ? 8 : s.battery ? -12 - (s.avionics ? 10 : 0) - (s.landingLights ? 8 : 0) : 0),
  });
  gauge(-0.3867, 0.2273, -0.5935, 0.0286, {
    title: 'SUCTION', unit: 'IN HG', min: 3, max: 7, major: 1, minor: 0.2, arcs: [[4.5, 5.5, '#3f9e4c']],
    read: (s) => 3 + Math.min(1, (s.rpm || 0) / 0.4) * 2.1,
  });
  gauge(-0.4146, 0.0404, -0.5845, 0.0198, {
    title: 'EGT', min: 0, max: 100, major: 50, minor: 10, format: () => '',
    read: (s) => (s.rpm > 0.08 ? 28 + s.rpm * 52 * (s.mixture ? 1 : 0.2) : 0),
  });
  cdi(0.2488, 0.239, 'NAV 2');
  gauge(0.2415, 0.1506, -0.589, 0.0333, {
    title: 'FUEL FLOW', unit: 'GPH', min: 0, max: 20, major: 5, minor: 1, arcs: [[0.2, 12, '#3f9e4c']], read: (s) => (s.fuelFlow || 0) / 2.72,
  });

  // The model's old horizon dome stands proud of the panel around this gauge.
  const collar = new THREE.Mesh(new THREE.RingGeometry(fuel.r * 0.99, fuel.r * 1.24, 64), new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.7 }));
  collar.position.z = 0.0105;
  fuel.g.add(collar);
  lit.push(collar.material);

  // --- Displays ----------------------------------------------------------------
  const display = (x, y, z, w, h, cw, ch, draw, phase, action) => {
    const t = canvas(cw, ch),
      m = flat(t.texture, { toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    mesh.position.set(x, y, z);
    mesh.rotation.x = TILT;
    if (action) mesh.userData.action = action;
    deck.add(mesh);
    instruments.push({
      every: 6,
      phase,
      draw: (s) => {
        t.ctx.fillStyle = '#05070a';
        t.ctx.fillRect(0, 0, cw, ch);
        draw(t.ctx, s, t);
        t.texture.needsUpdate = true;
      },
    });
    return mesh;
  };
  const amber = '#ff9a35';
  display(0.1006, 0.1858, -0.5905, 0.077, 0.0506, 512, 336, (ctx, s) => {
    if (!powered(s)) return;
    ctx.fillStyle = '#04141f';
    ctx.fillRect(0, 0, 512, 336);
    // Track-up map: rings, course line and the aircraft.
    const cx = 340, cy = 200;
    for (const r of [60, 120, 180]) circle(ctx, cx, cy, r, '#1d4a5c', 2);
    const bearing = ((s.toHeading || 0) - (s.heading || 0)) * DEG,
      d = clamp((s.toDistance || 0) * 12, 12, 168);
    const tx = cx + Math.sin(bearing) * d, ty = cy - Math.cos(bearing) * d;
    path(ctx, [[cx, cy], [tx, ty]], '#e05cd8', 5);
    circle(ctx, tx, ty, 8, '#e05cd8', 3, '#e05cd8');
    path(ctx, [[cx, cy - 16], [cx - 11, cy + 13], [cx, cy + 6], [cx + 11, cy + 13]], '#fff', 2, '#ffffff');
    ctx.fillStyle = '#06101a';
    ctx.fillRect(0, 0, 150, 336);
    [['WPT', s.toWaypoint || '----', '#7fe8ff'], ['DIS', (s.toDistance || 0).toFixed(1), '#8dffa0'], ['BRG', String(Math.round(s.toHeading || 0)).padStart(3, '0') + '°', '#8dffa0'], ['GS', Math.round(s.groundSpeed || 0) + '', '#8dffa0']].forEach(([a, b, c], i) => {
      text(ctx, a, 14, 28 + i * 80, 24, '#8fb0bb');
      text(ctx, b, 14, 62 + i * 80, 36, c, 'left', 'bold');
    });
    text(ctx, s.nav ? 'NAV' : s.approach ? 'APR' : 'ENR', 490, 26, 26, '#8dffa0', 'right', 'bold');
  }, 1, 'fms');
  const radio = (x, y, value, phase) =>
    display(x, y, -0.5848 + (y < 0.1 ? 0.003 : 0), 0.0765, 0.0203, 384, 102, (ctx, s) => {
      if (!powered(s)) return;
      const [a, b] = value(s);
      text(ctx, a, 12, 54, 58, amber, 'left', 'bold');
      text(ctx, b, 372, 54, 58, amber, 'right', 'bold');
    }, phase);
  radio(0.0604, 0.1346, () => ['118.50', '121.90'], 2);
  radio(0.1423, 0.1346, (s) => (s.approach ? ['109.50', '110.30'] : ['113.60', '109.50']), 3);
  radio(0.0604, 0.0877, () => ['121.50', '124.02'], 4);
  radio(0.1423, 0.0877, () => ['115.30', '117.70'], 5);
  display(0.1007, 0.0234, -0.579, 0.084, 0.0125, 384, 58, (ctx, s) => {
    if (!powered(s)) return;
    text(ctx, '7000', 14, 31, 46, amber, 'left', 'bold');
    text(ctx, 'ALT', 200, 31, 30, amber, 'center');
    text(ctx, 'FL ' + String(Math.max(0, Math.round((s.alt || 0) / 30.48))).padStart(3, '0'), 372, 31, 36, amber, 'right', 'bold');
  }, 3);
  display(-0.4169, 0.1489, -0.5925, 0.0763, 0.0285, 384, 144, (ctx, s) => {
    const low = s.fuel < 18 && s.battery, volts = s.battery && !(s.alternator && s.rpm > 0.2);
    for (const [label, on, x, y, c] of [['LOW FUEL', low, 96, 40, '#ffb02e'], ['VOLTS', volts, 288, 40, '#ff5040'], ['OIL PRESS', s.battery && s.rpm < 0.12, 96, 106, '#ff5040'], ['VAC', s.battery && s.rpm < 0.3, 288, 106, '#ffb02e']])
      text(ctx, label, x, y, 32, on ? c : '#23262a', 'center', 'bold');
  }, 0);
  display(-0.4185, 0.1008, -0.589, 0.0763, 0.0285, 384, 144, (ctx, s) => {
    if (!s.battery) return;
    const minutes = Math.floor((s.clock ?? 0) / 60);
    text(ctx, 'FLT', 18, 40, 26, '#7f8f96');
    text(ctx, 'OAT', 18, 106, 26, '#7f8f96');
    text(ctx, `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`, 366, 42, 54, amber, 'right', 'bold');
    text(ctx, Math.round(s.outsideTemp ?? 15) + '°C', 366, 108, 46, amber, 'right', 'bold');
  }, 5);

  // --- Controls ------------------------------------------------------------------
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const hit = (action, x, y, z, w, h, d = 0.03) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), unseen);
    m.position.set(x, y, z);
    m.userData.action = action;
    targets.push(m);
    deck.add(m);
    const ring = halo(deck, w + 0.008, h + 0.008, x, y, z + d / 2 + 0.002);
    ring.material.depthTest = false;
    return ring;
  };
  const control = (action, ring, move, indicator) =>
    controls.push({
      action,
      indicator,
      set: (on, highlight, pulse, s) => {
        ring.visible = highlight;
        ring.material.opacity = 0.18 + 0.4 * pulse;
        move?.(on, s);
      },
    });
  // Own rocker caps over the model's fixed ones, so a switch visibly moves.
  const rocker = (action, x, y, z, w, h, colour, indicator) => {
    const mat = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.42, envMapIntensity: 0.6 });
    lit.push(mat);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    deck.add(g);
    for (const t of [-1, 1]) {
      const half = new THREE.Mesh(new THREE.BoxGeometry(w, h / 2, 0.007), mat);
      half.position.set(0, (t * h) / 4, 0);
      half.rotation.x = t * 0.2;
      g.add(half);
    }
    const ring = hit(action, x, y, z + 0.004, w, h, 0.02);
    control(action, ring, (on) => (g.rotation.x += ((on ? -0.24 : 0.24) - g.rotation.x) * 0.35), indicator);
  };
  const master = find('Dynamic_Switch_001');
  if (master) master.visible = false;
  rocker('alternator', -0.4017, -0.0375, -0.583, 0.0098, 0.037, 0xa3211c);
  rocker('battery', -0.3913, -0.0375, -0.583, 0.0098, 0.037, 0xa3211c);
  rocker('landingLights', -0.0837, -0.0313, -0.5835, 0.0122, 0.0295, 0xe4e2da);
  rocker('pump', -0.0669, -0.0313, -0.5835, 0.0122, 0.0295, 0xe4e2da);
  rocker('lights', -0.1035, -0.0785, -0.588, 0.0122, 0.0295, 0xe4e2da);
  rocker('beacon', -0.0859, -0.0785, -0.588, 0.0122, 0.0295, 0xe4e2da);
  rocker('strobes', -0.069, -0.0785, -0.588, 0.0122, 0.0295, 0xe4e2da);
  rocker('windowHeat', 0.148, -0.0785, -0.588, 0.0122, 0.0295, 0xe4e2da);

  // Small engraved plates where this aircraft's labels differ from the model's.
  const plate = (value, x, y, z, w, h) => {
    const t = canvas(Math.round((w / h) * 48), 48);
    t.ctx.fillStyle = '#1b1a19';
    t.ctx.fillRect(0, 0, 4096, 48);
    text(t.ctx, value, t.texture.image.width / 2, 26, 36, INK, 'center', 'bold');
    const m = new THREE.MeshStandardMaterial({ map: finished(t.texture), roughness: 0.8 });
    lit.push(m);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    p.position.set(x, y, z);
    deck.add(p);
  };
  plate('TAXI    LAND    PUMP', -0.0845, -0.0532, -0.5815, 0.052, 0.0068);
  plate('DEFROST', 0.148, -0.1, -0.5855, 0.026, 0.0068);
  // Placards: the speeds to keep to, and the registration.
  const placard = (lines, x, y, z, w, h, size) => {
    const t = canvas(Math.round((w / h) * 256), 256), { width } = t.texture.image;
    t.ctx.fillStyle = '#1b1c1d';
    t.ctx.fillRect(0, 0, width, 256);
    path(t.ctx, [[8, 8], [width - 8, 8], [width - 8, 248], [8, 248], [8, 8]], '#8d8a80', 3);
    lines.forEach(([a, b], i) => {
      const line = (256 * (i + 0.75)) / (lines.length + 0.5);
      text(t.ctx, a, b ? 26 : width / 2, line, size, INK, b ? 'left' : 'center', 'bold');
      if (b) text(t.ctx, b, width - 26, line, size, INK, 'right', 'bold');
    });
    t.texture.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ map: finished(t.texture), roughness: 0.55 });
    lit.push(m);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    p.position.set(x, y, z);
    p.rotation.x = TILT;
    deck.add(p);
  };
  placard([['SPEEDS', 'KIAS'], ['NEVER EXCEED', '163'], ['MANOEUVRING', '105'], ['FLAPS 10', '110'], ['FLAPS 30', '85']], 0.3405, 0.151, -0.5905, 0.066, 0.043, 29);
  placard([['G-ALTD']], 0.1006, 0.2655, -0.5945, 0.05, 0.0165, 150);
  plate('PARK BRAKE', -0.4335, -0.0650, -0.5805, 0.038, 0.0076);

  // A blanking plate closes the empty bay above the audio panel.
  const blank = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.034, 0.002), new THREE.MeshStandardMaterial({ color: 0x242527, roughness: 0.75 }));
  blank.position.set(0.1006, 0.2655, -0.597);
  blank.rotation.x = TILT;
  lit.push(blank.material);
  deck.add(blank);
  const steel = new THREE.MeshStandardMaterial({ color: 0x77797b, roughness: 0.4, metalness: 0.5 });
  lit.push(steel);
  for (const x of [-0.074, 0.074]) for (const y of [-0.0125, 0.0125]) {
    const screw = new THREE.Mesh(new THREE.CircleGeometry(0.0022, 12), steel);
    screw.position.set(x, y, 0.0012);
    blank.add(screw);
  }

  const key = pivot('Dynamic_Switch_003', -0.348, -0.084, -0.575);
  control('start', hit('start', -0.348, -0.08, -0.574, 0.034, 0.034, 0.016), (on, s) => {
    const goal = s.engineStarting?.[0] ? -125 : s.engineRunning?.[0] || s.rpm > 0.1 ? -100 : 0;
    if (key) key.rotation.z += (goal * DEG - key.rotation.z) * 0.25;
  }, (s) => s.rpm > 0.08);
  const avionics = pivot('Dynamic_Switch_004', -0.2725, -0.08, -0.594);
  control('avionics', hit('avionics', -0.2725, -0.08, -0.58, 0.022, 0.028), (on) => {
    if (avionics) avionics.rotation.x += ((on ? -0.45 : 0.35) - avionics.rotation.x) * 0.35;
  });
  // Targets without a click of their own: dials to turn and things to drag.
  const reach = (name, tags, x, y, z, w, h, d) => {
    hit(undefined, x, y, z, w, h, d);
    const m = targets.at(-1);
    m.name = name;
    Object.assign(m.userData, tags);
    return m;
  };
  reach('Heading bug', { dial: 'targetHdg' }, -0.2236, 0.1458, -0.588, 0.074, 0.074, 0.006);
  reach('Altitude preselect', { dial: 'targetAlt' }, 0.0485, 0.0433, -0.5735, 0.05, 0.0165, 0.004);
  const brake = pivot('Dynamic_Switch_002', -0.434, -0.085, -0.57);
  control('brake', hit('brake', -0.434, -0.085, -0.553, 0.034, 0.036, 0.05), (on) => {
    if (brake) brake.position.z += (brake.userData.home.z + (on ? 0.03 : 0) - brake.position.z) * 0.25;
  });
  const throttle = pivot('Dynamic_Switch_005', 0.002, -0.055, -0.54),
    mixture = pivot('Dynamic_Switch_006', 0.061, -0.054, -0.54);
  // The throttle is its own target, so it hides only what it really covers.
  throttle?.traverse((o) => {
    if (!o.isMesh) return;
    o.name = 'Throttle';
    o.userData.lever = 'throttle';
    targets.push(o);
  });
  const mixRing = hit('mixture', 0.061, -0.054, -0.5, 0.04, 0.046, 0.05);
  control('mixture', mixRing, null, (s) => Number(s.mixture) > 0);
  const lever = pivot('Dynamic_Switch_007', 0.1785, -0.0505, -0.58);
  control('flapsUp', hit('flapsUp', 0.1785, -0.044, -0.575, 0.034, 0.03));
  control('flapsDown', hit('flapsDown', 0.1785, -0.079, -0.575, 0.034, 0.034));
  for (const m of targets.slice(-2)) m.userData.lever = 'flaps';
  control('trimDown', hit('trimDown', -0.033, -0.152, -0.57, 0.03, 0.044));
  control('trimUp', hit('trimUp', -0.033, -0.212, -0.56, 0.03, 0.05));
  for (const m of targets.slice(-2)) m.userData.lever = 'trim';
  // Fuel shut-off: a red push-pull knob on the pedestal.
  const red = new THREE.MeshStandardMaterial({ color: 0xb02a20, roughness: 0.4 });
  lit.push(red);
  const valve = new THREE.Group();
  for (const [r, l, z] of [[0.0135, 0.012, 0.018], [0.005, 0.03, 0]]) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 28), red);
    c.rotation.x = Math.PI / 2;
    c.position.z = z;
    valve.add(c);
  }
  valve.position.set(0.0265, -0.203, -0.577);
  deck.add(valve);
  plate('FUEL SHUT-OFF', 0.0265, -0.2435, -0.5705, 0.054, 0.0072);
  control('fuel', hit('fuel', 0.0265, -0.203, -0.559, 0.034, 0.034), (on) => {
    valve.position.z += (-0.577 + (on ? 0 : 0.028) - valve.position.z) * 0.25;
  }, (s) => s.fuelOn);

  // Fuel selector on the floor. The model leaves its handle on the left tank.
  const selector = pivot('Dynamic_Switch_008', 0.006, -0.458, -0.442);
  control('tank', hit('tank', 0.004, -0.452, -0.446, 0.1, 0.03, 0.09), (on, s) => {
    const goal = { LEFT: 0, BOTH: -90, RIGHT: -180 }[s.tank || 'BOTH'] * DEG;
    if (selector) selector.rotation.y += (goal - selector.rotation.y) * 0.2;
  });

  // Two-axis autopilot in the radio stack.
  const unit = new THREE.Mesh(new THREE.BoxGeometry(0.163, 0.0235, 0.004), new THREE.MeshStandardMaterial({ color: 0x1a1b1c, roughness: 0.7 }));
  unit.position.set(0.1006, 0.043, -0.579);
  unit.rotation.x = TILT;
  lit.push(unit.material);
  deck.add(unit);
  display(0.0485, 0.0433, -0.5764, 0.05, 0.0165, 256, 84, (ctx, s) => {
    if (!powered(s)) return;
    text(ctx, s.ap ? s.apLat || 'ROL' : '--', 12, 24, 30, amber, 'left', 'bold');
    text(ctx, s.ap ? s.apVert || 'VS' : '--', 132, 24, 30, amber, 'left', 'bold');
    text(ctx, s.ap ? 'AP' : '', 246, 24, 26, '#8dffa0', 'right', 'bold');
    text(ctx, Math.round(s.targetAlt || 0) + ' FT', 246, 62, 34, amber, 'right', 'bold');
  }, 2);
  [['ap', 'AP'], ['hdgHold', 'HDG'], ['nav', 'NAV'], ['approach', 'APR'], ['altHold', 'ALT']].forEach(([action, label], i) => {
    const x = 0.087 + i * 0.0205;
    const t = canvas(128, 84);
    const paint = (on) => {
      t.ctx.fillStyle = '#2b2d2f';
      t.ctx.fillRect(0, 0, 128, 84);
      text(t.ctx, label, 64, 50, 40, INK, 'center', 'bold');
      t.ctx.fillStyle = on ? '#7dff8f' : '#3c3f42';
      t.ctx.fillRect(40, 10, 48, 8);
      t.texture.needsUpdate = true;
    };
    paint(false);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.0172, 0.0125, 0.004), new THREE.MeshStandardMaterial({ map: t.texture, roughness: 0.6, emissiveMap: t.texture, emissive: 0x555555 }));
    m.position.set(x, 0.0433, -0.5755);
    m.rotation.x = TILT;
    m.userData.action = action;
    deck.add(m);
    let was = false, painted = canvases.epoch;
    control(action, hit(action, x, 0.0433, -0.573, 0.0172, 0.0125, 0.006), (on) => {
      if (on === was && painted === canvases.epoch) return;
      painted = canvases.epoch;
      paint((was = on));
    });
  });
  hit('fms', 0.1006, 0.1858, -0.585, 0.077, 0.05, 0.006);

  // Yokes turn about their shafts and slide fore and aft.
  const yokes = [pivot('Cessna_Interior_Steering_MAT_0_', -0.223, 0.075, -0.45), pivot('Cessna_Interior_Steering_MAT_0001_', 0.2395, 0.075, -0.45)];
  const grips = [];
  for (const y of yokes)
    y?.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.lever = 'stick';
      o.name = 'Yoke';
      targets.push(o);
      grips.push(o.material);
    });

  // Magnetic compass on the windscreen. Its card is read from behind, so the
  // numbers run right to left, and it swings before it settles.
  const compass = new THREE.Group();
  compass.position.set(0, 0.585, -0.375);
  deck.add(compass);
  const housing = new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.5, side: THREE.DoubleSide });
  lit.push(housing);
  // A round case, open to the pilot over a third of its side.
  const cap = [[0, 0.017], [0.024, 0.017], [0.031, 0.0145], [0.0335, 0.01], [0.034, 0], [0.026, 0]].map(([x, y]) => new THREE.Vector2(x, y));
  for (const s of [1, -1]) {
    const lid = new THREE.Mesh(new THREE.LatheGeometry(cap, 40), housing);
    lid.position.y = 0.0155 * s;
    if (s < 0) lid.rotation.x = Math.PI;
    compass.add(lid);
  }
  compass.add(new THREE.Mesh(new THREE.CylinderGeometry(0.0335, 0.0335, 0.032, 40, 1, true, 58 * DEG, 244 * DEG), housing));
  const dome = new THREE.Mesh(
    new THREE.CylinderGeometry(0.033, 0.033, 0.032, 24, 1, true, -58 * DEG, 116 * DEG),
    new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.05, transparent: true, opacity: 0.12, envMapIntensity: 1.2, depthWrite: false }),
  );
  compass.add(dome);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.07, 16), housing);
  stem.rotation.x = Math.PI / 2;
  stem.position.z = -0.064;
  compass.add(stem);
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.05, 0.005), housing);
  pad.position.z = -0.097;
  pad.rotation.x = 0.95;
  compass.add(pad);
  const strip = canvas(1440, 80);
  strip.ctx.fillStyle = '#101112';
  strip.ctx.fillRect(0, 0, 1440, 80);
  for (let h = 0; h < 360; h += 5) {
    const x = ((360 - h) % 360) * 4;
    for (const at of [x, x + 1440]) path(strip.ctx, [[at, 80], [at, h % 10 ? 66 : 56]], INK, 3);
    if (h % 30 === 0) for (const at of [x, x + 1440]) text(strip.ctx, { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[h] ?? String(h / 10), at, 32, 46, INK, 'center', 'bold');
  }
  strip.texture.wrapS = THREE.RepeatWrapping;
  strip.texture.anisotropy = 8;
  const cardFace = flat(finished(strip.texture));
  faces.push(cardFace);
  const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.0235, 0.0235, 0.03, 48, 1, true), cardFace);
  compass.add(rose);
  const lubber = new THREE.Mesh(new THREE.BoxGeometry(0.0009, 0.032, 0.0006), new THREE.MeshBasicMaterial({ color: 0xd8602a }));
  lubber.position.z = 0.0245;
  compass.add(lubber);
  let swing = 0,
    cardAt = null;
  moving.push((s, dt) => {
    const goal = (s.heading || 0) * DEG;
    if (cardAt === null) cardAt = goal;
    const off = Math.atan2(Math.sin(goal - cardAt), Math.cos(goal - cardAt));
    const step = Math.min(dt, 0.05);
    swing += (off * 9 - swing * 3.2) * step;
    cardAt += swing * step;
    rose.rotation.y = cardAt;
  });

  lit.push(addCabinFittings(deck, dials));

  // Sunshine through the windows, from where the sun really is.
  const sunlight = new THREE.DirectionalLight(0xfff1dc, 0);
  sunlight.target.position.set(0, 0.2, -0.1);
  sunlight.shadow.mapSize.set(2048, 2048);
  sunlight.castShadow = true; // always, as in aircraft.js
  Object.assign(sunlight.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 0.2, far: 12 });
  sunlight.shadow.bias = -0.0008;
  sunlight.shadow.normalBias = 0.006;
  sunlight.shadow.radius = 2;
  sunlight.shadow.autoUpdate = false;
  deck.add(sunlight, sunlight.target);
  const drawn = new THREE.Vector3();
  let epoch;

  // Interior light: daylight through the windows, or red-white panel flood at night.
  const sky = new THREE.HemisphereLight(0xdceeff, 0x8a7a66, 1.1),
    flood = new THREE.PointLight(0xffd2a0, 0, 2.2, 1.6),
    shade = deckLight('c172');
  flood.position.set(0, 0.62, -0.1);
  deck.add(sky, flood);
  const cool = sky.color.clone(), warm = new THREE.Color(0xffc489), ground = sky.groundColor.clone(), dim = new THREE.Color(0x7d5a3c);
  deck.traverse((o) => {
    if (o.isMesh && !/^(Body|Glass)_MAT$/.test(o.material.name) && !/^(fittings|inner skin|propeller disc)$/.test(o.name)) shade.apply(o.material);
  });
  shade.load().catch((e) => console.warn(e.message));
  const white = new THREE.Color();
  return {
    deck,
    dispose: shade.dispose,
    targets,
    yokes,
    controls,
    instruments,
    handles: [],
    animate(s, dt) {
      const day = deck.userData.daylight ?? 1,
        power = s.battery || s.alternator ? 1 : 0;
      const { sun, beam = 0 } = deck.userData;
      const lamps = (1 - day) * power * (s.cabinLights ? 1 : 0.3);
      sky.intensity = 0.03 + (2.7 - 0.8 * beam) * day + 0.9 * lamps;
      sky.color.lerpColors(warm, cool, day);
      sky.groundColor.lerpColors(dim, ground, day);
      shade.uniforms.uDeckMix.value.set(day, power * (1 - 0.8 * day) * 0.3, sun ? beam : 0, shade.uniforms.uDeckMix.value.w);
      sunlight.intensity = 4.4 * beam;
      sunlight.shadow.intensity = beam > 0.02 ? 1 : 0;
      if (sun && beam > 0.02) {
        sunlight.position.copy(sunlight.target.position).addScaledVector(sun, 8);
        if (deck.userData.moved || drawn.distanceToSquared(sun) > 4e-6 || !sunlight.shadow.map || epoch !== canvases.epoch) {
          deck.userData.moved = false;
          drawn.copy(sun);
          epoch = canvases.epoch;
          if (!sunlight.shadow.map) shadowTarget(sunlight.shadow);
          sunlight.shadow.needsUpdate = true;
        }
      }
      flood.intensity = (1 - day) * power * (s.cabinLights ? 0.2 : 0.06);
      // Painted dials follow the light in the cabin; at night they are backlit.
      const level = 0.10 + 0.78 * day + (1 - day) * power * 0.42;
      white.setRGB(level, level * (0.9 + 0.1 * day), level * (0.74 + 0.26 * day));
      for (const m of faces) {
        m.userData.base ??= m.color.clone();
        m.color.copy(m.userData.base).multiply(white);
      }
      for (const run of moving) run(s, dt);
      const roll = (Number(s.aileron) || 0) * 1.15,
        pull = (Number(s.elevator) || 0) * 0.055;
      for (const y of yokes)
        if (y) {
          y.rotation.z += (-roll - y.rotation.z) * (1 - Math.exp(-dt * 14));
          y.position.z += (y.userData.home.z + pull - y.position.z) * (1 - Math.exp(-dt * 14));
        }
      // A yoke turns to glass while the pointer or the guide is on something behind it.
      for (const m of grips) {
        const goal = yokes.clear ? 0.16 : 1;
        if (Math.abs(m.opacity - goal) < 0.01 && m.transparent === yokes.clear) continue;
        m.opacity += (goal - m.opacity) * (1 - Math.exp(-dt * 10));
        if (!yokes.clear && m.opacity > 0.98) m.opacity = 1;
        m.transparent = m.opacity < 1;
        m.depthWrite = !m.transparent;
      }
      if (throttle) throttle.position.z = throttle.userData.home.z + (1 - clamp(Number(s.throttle) || 0, 0, 1)) * 0.055 - 0.02;
      if (mixture) mixture.position.z += (mixture.userData.home.z + (s.mixture ? -0.02 : 0.035) - mixture.position.z) * 0.2;
      if (mixture) mixRing.position.z = mixture.position.z + 0.06;
      if (lever) lever.position.y = lever.userData.home.y - ((s.flaps || 0) / 30) * 0.036;
      for (const [from, to] of twins) {
        to.position.copy(from.position);
        to.quaternion.copy(from.quaternion);
        to.visible = from.visible;
        if (from.name === 'propeller disc') to.material.opacity = from.material.opacity;
      }
    },
  };
}
