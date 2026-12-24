import * as THREE from 'three';
import { buildShape, place as onDrawing, BAYS, WING } from './f16-shape.js';
import { airframeUniforms, bentDepth, glazed, lining, veil, weatherproof } from './airframe.js';
import { skinTools } from './a380-skin.js';
import { finishGlass } from './c172-skin.js';
import { easel, finished } from './pictures.js';

// The F-16 as something to look at: materials for the pieces of f16-shape.js, its paint,
// the fire in its engine and the cloud it wraps itself in near the speed of sound.
//
// It wears the two greys of the US Air Force: dark on top, a middle grey everywhere else.
// Joints, doors and lettering stand where photographs show them. As in f16-shape.js they are
// given in inches on the drawings: FS along the aircraft, WL up, BL out from the middle.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

const LOOKS = {
  skin: { color: 0xffffff, roughness: 0.6, metalness: 0, physical: true },
  metal: { color: 0x8a8580, roughness: 0.42, metalness: 0.85 },
  soot: { color: 0x15130f, roughness: 0.9, metalness: 0.2 },
  dark: { color: 0x0b0c0d, roughness: 0.9 },
  frame: { color: 0x767e81, roughness: 0.58 },
  cabin: { color: 0x2c3034, roughness: 0.85 },
  seat: { color: 0x2b2e27, roughness: 0.92 },
  suit: { color: 0x454b36, roughness: 0.95 },
  helmet: { color: 0x8d9296, roughness: 0.42 },
  visor: { color: 0x0b0a08, roughness: 0.08, metalness: 0.4 },
  gear: { color: 0xdcdedb, roughness: 0.42, metalness: 0.05 },
  tyre: { color: 0x17171a, roughness: 0.93 },
  lamp: { color: 0xe6ebec, roughness: 0.1, metalness: 0.25 },
  green: { color: 0x0a4a2c, roughness: 0.15 },
  red: { color: 0x5c0c08, roughness: 0.15 },
};
// What each piece belongs to, for the paint: its place in this list goes along with every corner.
const PARTS = ['body', 'trunk', 'duct', 'wing', 'stab', 'fin', 'base', 'ventral', 'pod', 'engine', 'glass', 'frame', 'cabin', 'gear', 'bay', 'door', 'probe'];

export function buildFighter() {
  const scene = new THREE.Group(),
    materials = {},
    groups = {};
  for (const [name, { physical, ...look }] of Object.entries(LOOKS)) {
    materials[name] = new (physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)(look);
    materials[name].name = 'F16 ' + name;
  }
  // Seen from both sides, where the skin is a single sheet.
  for (const name of ['skin', 'metal', 'gear', 'dark', 'cabin', 'seat', 'soot']) materials[name].side = THREE.DoubleSide;
  materials.glass = new THREE.MeshPhysicalMaterial({ name: 'F16 canopy glass', side: THREE.DoubleSide });
  materials.pane = new THREE.MeshPhysicalMaterial({ name: 'F16 clear glass', side: THREE.DoubleSide });
  const shape = buildShape(),
    times = {};
  for (const p of shape) times[p.name] = (times[p.name] || 0) + 1;
  for (const { name, paint, part, position, normal, index, open } of shape) {
    const g = new THREE.BufferGeometry(),
      rest = [];
    for (let i = 0; i < position.length; i += 3) rest.push(position[i], position[i + 1], position[i + 2], PARTS.indexOf(part));
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    // Where paint and joints belong stays with a part that moves or breaks off.
    g.setAttribute('rest', new THREE.Float32BufferAttribute(rest, 4));
    g.setAttribute('restNormal', g.attributes.normal);
    g.setIndex(index);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, materials[paint]);
    mesh.name = name;
    // Kept with the shape: what hangs on the mesh itself is lost when it is copied.
    if (open) g.userData.states = [position, normal, open.position, open.normal].map((a) => new Float32Array(a));
    // A leg and its tyre are two materials that move as one.
    if (times[name] > 1) {
      if (!groups[name]) {
        groups[name] = new THREE.Group();
        groups[name].name = name;
        scene.add(groups[name]);
      }
      groups[name].add(mesh);
    } else scene.add(mesh);
  }
  return { scene };
}

// --- Lettering, badges, small doors -------------------------------------------------------
// One picture of 2048 by 1024. Down its upper part lie the port and the starboard side, at
// 3.75 dots to the inch; below them both sides of the fin, then the top of each wing at 2.4.
// Red holds pale marks and green dark ones (both together: white); blue holds joints.
const DOT = 3.75,
  WING_DOT = 2.4,
  SHEET = [2048, 1024],
  PALE = [1, 0, 0],
  DARK = [0, 1, 0],
  WHITE = [1, 1, 0],
  LINE = [0, 0, 1],
  HOLE = [0, 1, 1];
// Block letters as the Air Force paints them, drawn with a stroke of 1 inside a box of 4 by 6.
const LETTERS = {
  A: [[0, -0.5, 0, 4.1, 0.9, 5, 2.1, 5, 3, 4.1, 3, -0.5], [0, 2, 3, 2]],
  B: [[1, 2.6, 2.3, 2.6, 3, 3.3, 3, 4.1, 2.1, 5, 0, 5, 0, 0, 2.1, 0, 3, 0.9, 3, 1.9, 2.3, 2.6]],
  F: [[0, -0.5, 0, 5, 3.4, 5], [0, 2.6, 2.7, 2.6]],
  L: [[0, 5.5, 0, 0, 3.4, 0]],
  M: [[0, -0.5, 0, 4.9, 1.5, 2.4, 3, 4.9, 3, -0.5]],
  3: [[0, 4, 0.9, 5, 2.1, 5, 3, 4.1, 3, 3.3, 2.3, 2.6, 1, 2.6], [2.3, 2.6, 3, 1.9, 3, 0.9, 2.1, 0, 0.9, 0, 0, 1]],
  6: [[3, 4, 2.1, 5, 0.9, 5, 0, 4.1, 0, 0.9, 0.9, 0, 2.1, 0, 3, 0.9, 3, 2, 2.2, 2.8, 0, 2.8]],
  7: [[-0.4, 5, 3, 5, 3, 4, 1.2, 0.6, 1.2, -0.5]],
  8: [[0.7, 2.6, 0, 3.3, 0, 4.1, 0.9, 5, 2.1, 5, 3, 4.1, 3, 3.3, 2.3, 2.6, 0.7, 2.6, 0, 1.9, 0, 0.9, 0.9, 0, 2.1, 0, 3, 0.9, 3, 1.9, 2.3, 2.6]],
};

function markings() {
  const ctx = easel(...SHEET);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, ...SHEET);
  // Each colour keeps to its own channel.
  ctx.globalCompositeOperation = 'lighter';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let X, Y, k;
  const ink = (colour, share = 1) => (ctx.fillStyle = ctx.strokeStyle = `rgb(${colour.map((v) => Math.round(255 * v * share))})`);
  const trace = (points, closed) => {
    ctx.beginPath();
    for (const [a, b] of points) ctx.lineTo(X(a), Y(b));
    if (closed) ctx.closePath();
  };
  const line = (points, colour = LINE, wide = 0.26, { closed = false, share = 1 } = {}) => {
    ink(colour, share);
    ctx.lineWidth = wide * k;
    trace(points, closed);
    ctx.stroke();
  };
  const patch = (points, colour, share) => {
    ink(colour, share);
    trace(points, true);
    ctx.fill();
  };
  const round = (a, b, r, colour = LINE, wide = 0, share = 1) => {
    ink(colour, share);
    ctx.lineWidth = wide * k;
    ctx.beginPath();
    ctx.arc(X(a), Y(b), r * k, 0, 7);
    if (wide) ctx.stroke();
    else ctx.fill();
  };
  // A door with rounded corners, from one corner to the other.
  const door = (a0, b0, a1, b1, r = 0.8, colour = LINE, wide = 0.25) => {
    ink(colour);
    ctx.lineWidth = wide * k;
    ctx.beginPath();
    ctx.roundRect(Math.min(X(a0), X(a1)), Math.min(Y(b0), Y(b1)), Math.abs(X(a1) - X(a0)), Math.abs(Y(b1) - Y(b0)), r * k);
    ctx.stroke();
  };
  const words = (text, a, b, high, colour = DARK, { share = 1, turn = 0, wide = 1 } = {}) => {
    ink(colour, share);
    ctx.save();
    ctx.translate(X(a), Y(b));
    ctx.rotate(turn);
    ctx.scale(wide, 1);
    ctx.font = `bold ${(high * k) / 0.72}px "Arial Narrow", Arial, sans-serif`;
    ctx.fillText(text, 0, 0.03 * high * k);
    ctx.restore();
  };
  // Block letters round a middle, `high` inches tall.
  const code = (text, a, b, high, colour, wide = 1) => {
    ink(colour);
    ctx.save();
    ctx.translate(X(a), Y(b));
    ctx.scale((high * k * wide) / 6, (-high * k) / 6);
    ctx.lineWidth = 1;
    ctx.lineJoin = 'miter';
    [...text].forEach((c, i) => {
      for (const p of LETTERS[c]) {
        ctx.beginPath();
        for (let j = 0; j < p.length; j += 2) ctx.lineTo(p[j] - 1.5 + 5.1 * (i - (text.length - 1) / 2), p[j + 1] - 2.5);
        ctx.stroke();
      }
    });
    ctx.restore();
  };
  // Star and bars in one colour: a disc with the star left out, and outlined bars.
  const star = (a, b, r, turn = 0, tall = 1) => {
    ink(PALE);
    ctx.save();
    ctx.translate(X(a), Y(b));
    ctx.rotate(turn);
    ctx.scale(r * k, r * k * tall);
    ctx.beginPath();
    ctx.arc(0, 0, 1.1, 0, 7);
    for (let i = 0; i < 10; i++) {
      const t = (i * Math.PI) / 5,
        q = i % 2 ? 0.382 : 1;
      ctx[i ? 'lineTo' : 'moveTo'](q * Math.sin(t), -q * Math.cos(t));
    }
    ctx.closePath();
    ctx.fill('evenodd');
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.rect(s > 0 ? 1.02 : -2.08, -0.4, 1.06, 0.7);
      ctx.rect(s > 0 ? 1.02 : -1.98, -0.3, 0.96, 0.16);
      ctx.rect(s > 0 ? 1.02 : -1.98, 0.04, 0.96, 0.16);
      ctx.fill('evenodd');
    }
    ctx.restore();
  };
  // What follows is drawn on one part of the sheet and cut off at its edges.
  const on = ([x, y, w, h], across, down, dots, draw) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    [X, Y, k] = [across, down, dots];
    draw();
    ctx.restore();
  };

  const side = (port) => {
    // Strips on the radome that lead lightning away, and the ring of screws behind it.
    for (const [a, b, c, d] of [[30.8, 94, 57.2, 99.3], [32.2, 86.9, 57.5, 89.2], [32, 79, 57.5, 79.3]]) {
      line([[a, b], [c, d]], PALE, 0.3, { share: 0.55 });
      round(c, d, 0.55, PALE, 0, 0.7);
    }
    // Round the canopy.
    line([[93.1, 111.5], [95.7, 106.7], [113.8, 107.9], [138.2, 109.3], [159, 110.3], [181, 111.8], [180.5, 116.9], [189, 117.3]]);
    line([[116.8, 112.4], [116.8, 108]]);
    line([[91, 109], [91, 78.5]]);
    line([[91, 101.6], [113.8, 101.6]]);
    line([[91, 94.6], [113.8, 95.4]], LINE, 0.24, { share: 0.6 });
    line([[113.8, 107.9], [113.8, 91]]);
    line([[159, 110.3], [159.4, 91.3]]);
    line([[113.8, 95.4], [159.2, 95.8]], LINE, 0.24, { share: 0.6 });
    door(121.3, 97, 125.1, 101.6, 1.4);
    round(123.2, 98.6, 0.8, LINE, 0.25);
    round(123.2, 100.2, 0.8, LINE, 0.25);
    // Openings that feel the pressure of still air.
    round(92.5, 104, 2.2, PALE, 0.35, 0.8);
    round(92.5, 104, 0.45, HOLE);
    round(92.4, 91, 0.9, LINE, 0.3);
    // Number of the aircraft, rescue arrow and instructions.
    words('336', 78.6, 89.5, 3.4, DARK, { wide: 1.15 });
    line([[93.9, 97.5], [111, 97.5], [111, 96.7], [117.5, 99.5], [111, 102.3], [111, 101.5], [93.9, 101.5]], DARK, 0.36, { closed: true });
    words('RESCUE', 101.6, 99.5, 2.3);
    words('EMERGENCY CANOPY', 112.6, 105.8, 0.85);
    words('CONTROL', 112.6, 104.5, 0.85);
    ['WARNING  CANOPY JETTISON', '1  PUSH BUTTON TO OPEN DOOR', '2  PULL HANDLE OUT 6 FEET', '    TO JETTISON CANOPY'].forEach((text, i) => words(text, 135.8, 101.6 - 1.05 * i, 0.8));
    patch([[163, 104.9], [171.4, 104.9], [167.2, 97.5]], PALE, 0.3);
    line([[163, 104.9], [171.4, 104.9], [167.2, 97.5]], PALE, 0.7, { closed: true });
    words('DANGER', 167.2, 103.4, 1, PALE);
    words('SEAT', 167.2, 101.9, 0.9, PALE);
    // Faint joints further aft, and marks for the ground crew.
    line([[217, 108], [217, 92]], LINE, 0.24, { share: 0.5 });
    line([[262, 108.8], [243, 108.8]], LINE, 0.24, { share: 0.7 });
    for (const [a, b] of [[278, 113], [292, 105]]) for (const d of [-0.7, 0.7]) line([[a + d, b - 1.1], [a + d, b + 1.1]], WHITE, 0.45);
    // Round on the shoulder of the body, which slopes away from this side's view.
    star(431, 105, 5.1, 0, 0.72);
    // Below the strake: a vent, and where its fairing ends.
    patch([[194, 89.6], [197, 89.2], [202, 87], [202, 86.2], [197.6, 87.4], [194, 88.6]], HOLE);
    line([[189, 90], [197, 86.2], [206, 84.6], [215, 84]], LINE, 0.24, { share: 0.8 });
    // The trunk: drain, slit, doors.
    round(198.4, 75.4, 0.6, HOLE);
    line([[198.4, 71.3], [199, 66.7], [200.7, 63.9], [203.6, 60.6], [206, 58.9]], HOLE, 0.75);
    line([[245, 76.7], [224.6, 76.7], [224.6, 83.4]]);
    line([[392.4, 84], [395.8, 82], [397, 74.8]], HOLE, 0.8);
    door(232, 65, 241, 72);
    door(268, 72, 277, 79);
    door(371, 77, 384, 83.4);
    door(402, 72, 411, 80);
    door(450, 78.6, 460, 85);
    line([[373.8, 70.6], [414, 71.4], [446, 73.4], [497.5, 78]]);
    for (const a of [380, 392, 404, 420, 432, 444, 456, 468, 480, 491]) line([[a - 1.1, 69.4 + (a - 373.8) * 0.06], [a + 1.1, 69.5 + (a - 373.8) * 0.06]], DARK, 0.7, { share: 0.7 });
    words('DANGER', 178, 67.4, 2, DARK);
    words('JET INTAKE', 178, 64.6, 2, DARK);
    line([[169.6, 69.2], [186.6, 69.2], [186.6, 62.8], [169.6, 62.8]], DARK, 0.35, { closed: true });
    // The base of the fin.
    line([[443, 114], [443, 129], [442, 131.4], [434, 132.8]]);
    line([[479.4, 114], [490, 132.6]]);
    line([[488.6, 131.6], [511, 119.6]]);
    line([[481.6, 119], [511, 119.6], [517, 119.6]]);
    line([[517, 133.4], [517, 115]]);
    line([[510, 119.6], [510.6, 115.4]]);
    door(518.4, 126, 526.4, 132.4, 0.6, LINE, 0.2);
    door(431.4, 122.8, 437.4, 125.8, 0.5, LINE, 0.2);
    patch([[435.2, 122.8], [436.6, 122.8], [437.6, 125.6], [436.4, 125.6]], HOLE);
    if (!port) {
      patch([[224.3, 99.3], [226.8, 99.3], [226.8, 100.5], [224.3, 100.5]], HOLE);
      for (const i of [0, 1, 2]) patch([[236.7 + i * 1.4, 94], [237.4 + i * 1.4, 94], [238.1 + i * 1.4, 97.4], [237.4 + i * 1.4, 97.4]], HOLE, 0.8);
      door(200, 99, 211, 108, 1);
    } else {
      door(222, 97.4, 240, 107, 1);
    }
    // Seen from above and folded into the empty corner over the spine: half of the marks
    // that lead a tanker's boom to its door (WL 123.5 is the middle).
    const M = 123.5;
    for (const [a, half] of [[283, 10.3], [293.7, 8.2]]) line([[a, M - 0.5], [a, M + half], [a + 4.5, M + half]], WHITE, 0.6);
    const arch = [[304.7, M - 0.5], [304.7, M + 6.5], [317, M + 6.5]];
    for (let i = 1; i <= 8; i++) arch.push([317 + 9 * Math.sin((i * Math.PI) / 16), M + 6.5 * Math.cos((i * Math.PI) / 16)]);
    line([...arch, [326, M - 0.5]], WHITE, 0.6);
    line([[308.4, M - 0.5], [308.4, M + 3.4], [319.4, M + 3.4], [319.4, M - 0.5]], HOLE, 0.5);
  };
  const strip = 320;
  on([0, 0, 2048, strip], (fs) => (fs + 2) * DOT, (wl) => (137 - wl) * DOT, DOT, () => side(true));
  on([0, strip, 2048, strip], (fs) => 2048 - (fs + 2) * DOT, (wl) => strip + (137 - wl) * DOT, DOT, () => side(false));

  // The fin: home state on a red band, badge, letters of the base and number.
  const tail = (port) => {
    code('ALABAMA', 531.5, 201.7, 6.2, WHITE, 0.95);
    round(511.5, 186.4, 4.7, DARK, 0.7);
    round(511.5, 186.4, 3.5, DARK, 0.25);
    patch([[509.6, 183.6], [513.2, 183.6], [512.7, 187.6], [512.2, 189.4], [510.8, 189.4], [510.2, 187.6]], DARK);
    code('AL', 502.5, 166, 24, DARK, 0.92);
    // Read from left to right on either side.
    const from = port ? 1 : -1;
    code('AF', 488 - from * 15.5, 149.2, 4, DARK);
    code('87', 488 - from * 15.5, 142.4, 4.8, DARK);
    code('336', 488 + from * 4.8, 145.9, 11, DARK, 0.9);
  };
  on([0, 640, 506, 311], (fs) => (fs - 433) * DOT, (wl) => 640 + (216.5 - wl) * DOT, DOT, () => tail(true));
  on([506, 640, 506, 311], (fs) => 506 + (568 - fs) * DOT, (wl) => 640 + (216.5 - wl) * DOT, DOT, () => tail(false));

  // The wings from above, nose up.
  const wing = (port) => {
    if (port) star(111, 354, 5.4, -0.36);
    for (const bl of [62, 92, 122]) words('NO STEP', bl, 383.4 + (bl - 62) * 0.176, 1.7, DARK, { turn: port ? -0.174 : 0.174 });
    for (const bl of [70, 110, 150]) words('NO STEP', bl, WING.slat(bl) - 4.4, 1.7, DARK, { turn: port ? -0.61 : 0.61 });
    // Covers over the hinges of the flap, and small round ones for the tanks.
    for (const bl of [47, 72, 97, 122]) door(bl - 1.6, WING.flap(bl) - 7, bl + 1.6, WING.flap(bl) - 0.6, 0.5);
    for (const [bl, fs] of [[66, 322], [82, 340], [98, 352], [124, 366], [146, 376], [164, 386]]) round(bl, fs, 1.5, LINE, 0.35);
    door(56, 338, 63, 352, 1);
  };
  on([1012, 640, 473, 350], (bl) => 1012 + (bl - 41) * WING_DOT, (fs) => 640 + (fs - 213) * WING_DOT, WING_DOT, () => wing(false));
  on([1485, 640, 473, 350], (bl) => 1485 + (187 - bl) * WING_DOT, (fs) => 640 + (fs - 213) * WING_DOT, WING_DOT, () => wing(true));
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.anisotropy = 16;
  return finished(t);
}

// --- The skin -----------------------------------------------------------------------------
// Straight joints with their screws are worked out where they are seen, so they stay sharp
// from close by: [FS, from WL, to WL], [WL or BL, from FS, to FS].
const num = (v) => v.toFixed(3);
const numbers = (list) => `vec3[${list.length}](${list.map((v) => `vec3(${v.map((x) => x.toFixed(2)).join()})`).join()})`;
const JOINTS = {
  body: [[91, 78, 109], [113.8, 79, 107.9], [159.2, 80, 110.3], [189, 80, 117.3], [243, 80, 130], [279, 80, 130], [309, 80, 130], [325.8, 80, 130], [341.8, 80, 130], [357.8, 80, 130], [373.8, 80, 130], [398, 80, 130], [422, 80, 130], [446, 80, 130], [463, 80, 130], [479.8, 80, 130], [497.6, 60, 130]],
  trunk: [[188.6, 50, 63], [224.6, 50, 76.7], [264, 50, 90], [281, 50, 90], [361.4, 50, 90], [373.8, 50, 90], [414, 50, 90], [446, 50, 100], [479.8, 50, 104]],
};
const LAPS = [[101.6, 91, 113.8], [110.3, 160, 189], [108.8, 243, 262]];
const bay = ({ bl: [a, b], fs: [front, back] }) => `vec4(${[a, front, b, back].map((v) => v.toFixed(2)).join()})`;
const PLACE = `
${PARTS.map((name, i) => `#define P_${name.toUpperCase()} ${i}`).join('\n')}
#define INCH .0254
#define SHEET vec2(${SHEET.map((v) => `1./${v}.`).join()})
const vec4 NOSE_BAY=${bay(BAYS.nose)},MAIN_BAY=${bay(BAYS.main)};
varying vec3 vR,vRn;varying float vPart;
uniform float uGlow,uWells;uniform sampler2D marksMap;
// Distance from the edge of a rectangle, inside it below zero.
float box(vec2 p,vec4 b){vec2 q=max(b.xy-p,p-b.zw);return max(q.x,q.y);}
// Two sheets that meet, each held by a row of flush screws. Metres.
void joint(float d,vec3 across,float s,vec3 along,float dark){
 if(abs(d)>.09)return;
 seam(d,across,.0014,dark);
 rivets(vec2(s,abs(d)-.0165),along,across*sign(d),.029);
}
`;

// Runs once colour, roughness and normal are known, before rain and snow cover them.
const PAINT = `
{
 int part=int(vPart+.5);
 vec3 n=normalize(vRn),r=vR,at=vec3(r.x,r.y,r.z)/INCH+vec3(0.,91.,320.66),dx=dFdx(at),dy=dFdy(at);
 skinPx=max(length(fwidth(vR))*.7,1e-4);
 if(!gl_FrontFacing)n=-n;
 float side=r.x<0.?-1.:1.,bl=abs(at.x),wl=at.y,fs=at.z;
 // Openings of the undercarriage: left out while the doors are open, outlined once they are shut.
 float well=9.;
 if(part==P_TRUNK&&wl<66.5){
  well=min(box(at.xz,NOSE_BAY),max(box(vec2(bl,fs),MAIN_BAY),wl-65.4));
  if(uWells>.5&&well<0.)discard;
 }
 skinCoat=1.;skinLean=vec3(0.);skinTint=vec3(1.);skinShade=1.;
 const vec3 DARK=vec3(.100,.120,.140),MID=vec3(.212,.243,.250),PALE=vec3(.300,.335,.350);
 vec3 aft=vec3(0.,0.,1.),out1=vec3(side,0.,0.),up=vec3(0.,1.,0.),paint=MID;
 bool flat_=abs(n.y)>.72;
 float near=1.-smoothstep(.004,.03,skinPx);
 float grime=skinNoise(r.xz*2.3+r.y*3.)*.6+skinNoise(r.zy*7.1+r.x*5.)*.4;
 float streak=skinNoise(vec2(r.z*.8,(flat_?r.x:r.y)*13.))*.6+skinNoise(vec2(r.z*2.1,(flat_?r.x:r.y)*41.)+9.)*.4;
 float upward=smoothstep(.02,.12,n.y),dark=0.,gloss=.60;
 float slat=288.+(bl-54.)*.6984,flap=374.5+(bl-41.)*.1762,lead=213.43+.8391*bl;

 // --- Two greys, sprayed with a soft edge where no joint parts them.
 if(part==P_BODY){
  float d=wl-101.,front=157.8+(d>0.?.066*d*d:.05*d*d+.0009*d*d*d*d);
  dark=smoothstep(-.9,.9,fs-front+(skinNoise(r.yz*9.)-.5)*1.4)*upward;
 }else if(part==P_WING)dark=upward;
 else if(part==P_STAB)dark=1.-smoothstep(-.5,.5,fs-452.5-.8391*(bl-41.)-17.+.116*(bl-41.));
 paint=mix(MID,DARK,dark);
 if(part==P_PROBE)paint=vec3(.035);
 if(part==P_POD&&(bl>186.2||abs(wl-91.)>2.1))paint=PALE;
 // The radome is another material; what lies under the glass is dull black.
 bool radome=part==P_BODY&&fs<67.;
 if(radome){paint=vec3(.094,.100,.107);gloss=.52;}
 float hood=0.;
 if(part==P_BODY&&wl>103.&&fs>90.&&fs<225.4){
  float wide=14.35*(fs<140.?pow(1.-pow((140.-fs)/50.,2.5),.54):pow(1.-pow((fs-140.)/85.4,1.75),.66));
  hood=step(bl,wide-.2)*step(.2,n.y);
 }
 // The way in for the engine's air is white as far as one can see.
 if(part==P_DUCT){paint=mix(vec3(.60,.61,.60),vec3(.012),smoothstep(176.,236.,fs));gloss=.4;}
 // No two panels have faded alike.
 vec2 sheet=part==P_WING||part==P_STAB?vec2(floor(bl/31.),floor((fs-lead)/22.)):vec2(floor(fs/33.7),floor((flat_?bl+40.:wl)/11.3)+side);
 paint*=.965+.07*skinHash(sheet+vPart)+.07*(grime-.5)+.06*(streak-.5);

 // --- Lettering and small doors from the picture.
 vec2 q=at.zy,scale=vec2(side<0.?${num(DOT)}:-${num(DOT)},-${num(DOT)}),from=vec2(side<0.?${num(2 * DOT)}:${num(SHEET[0] - 2 * DOT)},side<0.?${num(137 * DOT)}:${num(320 + 137 * DOT)}),qx=dx.zy,qy=dy.zy;
 vec3 ink=vec3(1.);
 if(part==P_FIN){
  from=vec2(side<0.?${num(-433 * DOT)}:${num(506 + 568 * DOT)},${num(640 + 216.5 * DOT)});
 }else if(part==P_WING){
  // From below only the badge shows, and it is on the other wing.
  float over=n.y>0.?side:-side;
  q=vec2(bl,fs);qx=vec2(dx.x*side,dx.z);qy=vec2(dy.x*side,dy.z);
  scale=vec2(over<0.?-${num(WING_DOT)}:${num(WING_DOT)},${num(WING_DOT)});
  from=vec2(over<0.?${num(1485 + 187 * WING_DOT)}:${num(1012 - 41 * WING_DOT)},${num(640 - 213 * WING_DOT)});
  if(n.y<0.)ink=vec3(1.,0.,0.);
 }else if(part==P_BODY&&n.y>.8&&bl<13.2&&fs>240.&&fs<345.){
  q.y=123.5+bl;qx.y=dx.x*side;qy.y=dy.x*side;
 }else if(part==P_BODY||part==P_TRUNK||part==P_BASE)ink*=smoothstep(.02,.2,abs(n.x));
 else ink=vec3(0.);
 {
  float dots=min(1.,length(vec2(length(qx),length(qy)))*abs(scale.x));
  vec3 seen=textureGrad(marksMap,(from+q*scale)*SHEET*vec2(1.,-1.)+vec2(0.,1.),qx*scale*SHEET*vec2(1.,-1.),qy*scale*SHEET*vec2(1.,-1.)).rgb;
  // Edges sharper than the picture's own when it is seen from close by.
  seen.rg=clamp((seen.rg-.45)/max(dots,.4)+.45,0.,1.);
  ink*=seen;
 }
 // A red band with the name of the home state runs round the top of the fin.
 if(part==P_FIN){
  float band=1.-smoothstep(5.5,5.5+max(.1,skinPx/INCH),abs(wl-201.7)),line=1.-smoothstep(.25,.25+max(.1,skinPx/INCH),abs(abs(wl-201.7)-6.3));
  paint=mix(paint,vec3(.33,.018,.016),band);
  paint=mix(paint,vec3(.62,.62,.60),line);
 }
 paint=mix(paint,DARK,ink.g*(1.-ink.r)*.92);
 paint=mix(paint,PALE,ink.r*(1.-ink.g)*.92);
 paint=mix(paint,vec3(.60,.61,.60),ink.r*ink.g);
 paint*=1.-ink.b*(.52+.43*ink.g);

 // --- Joints, screws, hinges.
 vec3 girth=normalize(vec3(-n.y,n.x,0.)+1e-5);
 float along=flat_?r.x:r.y;
 if(well<9.&&abs(well)<3.){
  vec2 p=vec2(well<1e3?at.x:0.,fs);
  seam(well*INCH,normalize(vec3(abs(n.y)>.3?side*.7:0.,0.,.7)),.0024,.85);
  if(bl>MAIN_BAY.x&&bl<MAIN_BAY.z&&wl<65.4)seam((fs-${BAYS.main.door.toFixed(1)})*INCH,aft,.0022,.8);
 }
 if(part==P_WING){
  if(abs(n.y)>.4){
   float chord=408.95-lead,c=(fs-lead)/chord,d=9.;
   if(bl<179.6)seam(min(abs(fs-slat),bl<137.6?abs(fs-flap):9.)*INCH,aft,.004,.85);
   const float RIBS[6]=float[6](54.,71.,96.,120.,157.,177.);
   for(int i=0;i<6;i++)if(abs(bl-RIBS[i])<abs(d))d=bl-RIBS[i];
   if(fs>slat&&(fs<flap||bl>137.5))joint(d*INCH,out1,r.z,aft,.30);
   // The spars fan out from the root.
   float spar=(fs-slat)/(flap-slat)*7.,wide=(flap-slat)/7.;
   float s=every(spar,1.)*wide;
   if(spar>.5&&spar<6.5)joint(s*INCH,aft,r.x,out1,.20);
   if(bl<54.&&bl>41.5)joint((bl-52.8)*INCH,out1,r.z,aft,.5);
   if(n.y<0.){
    // Where racks for weapons and tanks bolt on.
    for(int i=0;i<3;i++){float x=i==0?71.:i==1?120.:157.;vec2 h=vec2(bl-x,every(fs-318.,22.));
     if(fs>300.&&fs<372.&&abs(h.x)<3.){float o=length(h)-.9;paint*=1.-.75*(1.-smoothstep(-.1,.1,o));}}
   }
   skinLean+=near*(out1*sin(r.x*31.+skinNoise(r.xz*2.)*5.)*.003);
  }
 }else if(part==P_FIN){
  float front=519.4-(215.4-wl)*1.0913,hinge=497.6+(wl-134.)*.722;
  if(wl>134.6&&wl<201.8)seam((fs-hinge)*INCH*.81,aft,.004,.85);
  if(wl>201.2&&wl<203.)seam((wl-202.)*INCH,up,.0025,fs>hinge?.85:.3);
  joint((fs-front-7.5)*INCH*.68,aft,r.y,up,.42);
  joint((fs-front-31.)*INCH*.68,aft,r.y,up,fs<hinge?.25:0.);
  const float RIBS[5]=float[5](136.4,152.,170.,188.,206.);
  float d=99.;
  for(int i=0;i<5;i++)if(abs(wl-RIBS[i])<abs(d))d=wl-RIBS[i];
  joint(d*INCH,up,r.z,aft,.26);
 }else if(part==P_STAB){
  float front=fs-452.5-.8391*(bl-41.);
  joint((front-17.+.116*(bl-41.))*INCH*.77,aft,r.x,out1,.45);
  joint((bl-55.)*INCH,out1,r.z,aft,.4);
  joint((bl-97.)*INCH,out1,r.z,aft,.35);
 }else if(part==P_BODY||part==P_TRUNK||part==P_BASE){
  float d=99.;
  if(radome||part==P_BODY&&fs<69.)seam((fs-67.)*INCH,aft,.0035,.9);
  if(part==P_BODY){
   const vec3 A[${JOINTS.body.length}]=${numbers(JOINTS.body)};
   for(int i=0;i<${JOINTS.body.length};i++)if(abs(fs-A[i].x)<abs(d)&&wl>A[i].y&&wl<A[i].z)d=fs-A[i].x;
   if(fs<60.)d=99.;
   if(fs>67.&&fs<70.)rivets(vec2(along,(fs-68.2)*INCH),girth,aft,.029);
  }else if(part==P_TRUNK){
   const vec3 B[${JOINTS.trunk.length}]=${numbers(JOINTS.trunk)};
   for(int i=0;i<${JOINTS.trunk.length};i++)if(abs(fs-B[i].x)<abs(d)&&wl>B[i].y&&wl<B[i].z)d=fs-B[i].x;
   // The lip is a casting of its own.
   float lip=144.4+16.6*smoothstep(0.,24.,bl);
   if(wl<77.)lip=161.;
   if(fs<200.)d=fs-lip-7.;
  }else{
   d=fs-374.;
  }
  // Lines show less on the smooth skin round the engine than round the cockpit.
  float shown=1.-.42*smoothstep(225.,262.,fs);
  if(hood<.5)joint(d*INCH,aft,along,girth,.5*shown);
  float lap=99.;
  if(part==P_BODY){
   if(n.y>.5&&fs>225.&&fs<497.)lap=bl-(fs<316.?12.3:17.5);
   else if(n.y<-.6&&fs<258.)lap=bl-(fs<150.?6.5:13.);
   else if(!flat_){
    const vec3 C[${LAPS.length}]=${numbers(LAPS)};
    for(int i=0;i<${LAPS.length};i++)if(abs(wl-C[i].x)<abs(lap)&&fs>C[i].y&&fs<C[i].z)lap=wl-C[i].x;
   }
  }else if(part==P_TRUNK&&fs>361.&&n.y<-.6)lap=bl;
  if(hood<.5)joint(lap*INCH,flat_?out1:up,r.z,aft,.42*shown);
  // Skin drawn over frames is never quite flat.
  if(!radome)skinLean+=near*(aft*sin(r.z*17.+skinNoise(r.zy*3.)*4.)*.004+girth*sin(along*24.+skinNoise(r.yz*4.)*5.)*.003);
 }else if(part==P_POD&&bl>186.){
  float d=min(min(abs(fs-306.),abs(fs-323.5)),min(abs(fs-346.),abs(fs-386.)));
  seam(d*INCH,aft,.002,.6);
 }

 // --- The gun, on the port side only: its muzzle in a trough of bare steel, pointed at both ends.
 float steel=0.;
 if(part==P_BODY&&side<0.&&fs>168.&&fs<262.&&abs(wl-98.7)<7.){
  float k=clamp((fs-171.5)/43.,0.,1.),half_=2.7*pow(sin(3.14159*pow(k,.70)),.8)+1e-3,e=(wl-98.7)/half_,rim=max(.03,skinPx/INCH/half_);
  steel=(1.-smoothstep(1.-rim,1.+rim,abs(e)))*step(.001,k)*step(k,.999);
  float smoke=exp(-pow((fs-181.)/7.,2.));
  paint=mix(paint,mix(vec3(.30,.295,.285),vec3(.050,.048,.045),clamp(smoke+.35*streak,0.,1.))*(1.-.55*smoothstep(-.2,1.,e)),steel);
  skinLean-=up*clamp(e,-1.,1.)*steel*.8;
  // Behind the muzzle three slots let the gas out.
  float px=max(.08,skinPx/INCH),hole=length(vec2(fs-180.4,(wl-98.6)*1.35))-1.7,slot=9.;
  for(int i=0;i<3;i++)slot=min(slot,max(abs(fs-184.4-2.4*float(i))-.42,abs(wl-99.3)-1.55));
  paint=mix(paint,vec3(.30,.29,.27),(1.-smoothstep(.16,.16+px,abs(hole)))*steel);
  hole=min(hole+.16,slot);
  paint=mix(paint,vec3(.004),1.-smoothstep(-px*.5,px*.5,hole));
  steel*=smoothstep(-.2,.1,hole)*.7;
  float puff=exp(-pow((wl-99.6)/3.2,2.))*smoothstep(178.,196.,fs)*(1.-smoothstep(205.,262.,fs))*(1.-steel);
  paint=mix(paint,vec3(.035,.032,.030),puff*(.15+.45*streak));
 }

 // --- Wear: dirt drawn out by the air, oil and soot from the engine, scuffs where crews walk.
 float dirt=.03+.09*grime+(n.y<-.3&&part!=P_WING?.13*streak:.04*streak);
 vec3 soil=vec3(.055,.050,.044);
 if(part==P_TRUNK){
  dirt+=.30*streak*smoothstep(352.,372.,fs)*(1.-smoothstep(410.,470.,fs))*smoothstep(-.1,-.5,n.y);
  dirt+=.22*streak*exp(-pow((bl-20.)/6.,2.))*smoothstep(246.,262.,fs)*(1.-smoothstep(262.,300.,fs));
 }
 if(part==P_BODY||part==P_TRUNK||part==P_BASE){
  float last=smoothstep(455.,506.,fs);
  dirt+=last*(.10+.30*streak);
  // Oil bakes to a yellow brown on the belly ahead of the nozzle.
  float oil=last*smoothstep(-.2,-.7,n.y)*smoothstep(.35,.7,streak);
  soil=mix(soil,vec3(.24,.165,.065),oil*.8);dirt+=oil*.25;
 }
 float walk=(part==P_BODY||part==P_WING)&&n.y>.7&&bl>24.&&bl<92.?smoothstep(215.,260.,fs)*(1.-smoothstep(355.,385.,fs))*smoothstep(.45,.95,skinNoise(r.xz*2.2)*.45+skinNoise(r.xz*vec2(31.,13.))*.55):0.;
 paint=mix(paint,vec3(.17,.175,.175),walk*.22*(1.-smoothstep(60.,92.,bl)));
 paint=mix(paint,soil,clamp(dirt,0.,.7));
 // Bare metal where rain and sand wear the leading edges.
 float worn=smoothstep(.72,.98,-n.z)*smoothstep(.48,.78,skinNoise(r.xy*37.))*near*(part==P_WING||part==P_STAB||part==P_FIN?.5:0.);
 paint=mix(paint,vec3(.40,.41,.42),worn);
 paint=mix(paint,vec3(.018),hood);
 // Soft shade where parts meet: beside the wall over the intake, and under the wing's root.
 float shade=1.;
 if(part==P_TRUNK)shade*=1.-.45*smoothstep(76.,80.5,wl)*(1.-smoothstep(225.,262.,fs))*smoothstep(.1,.6,n.y);
 if(part==P_BODY&&n.y<-.3&&fs>158.)shade*=1.-.45*(1.-smoothstep(14.,29.,bl))*smoothstep(158.,176.,fs)*(1.-smoothstep(225.,250.,fs));
 if((part==P_BODY||part==P_WING)&&n.y<0.&&fs>250.)shade*=1.-.22*exp(-max(0.,bl-28.)*.16);
 diffuseColor.rgb=paint*skinTint*shade;
 roughnessFactor=mix(mix(gloss,.78,clamp(dirt*1.3+hood,0.,1.)),.42,steel);
 metalnessFactor=max(worn*.7,steel*.8);
 // Hardly any light finds its way between the wing and its flaps, or the fin and the rudder.
 if(abs(n.z)>.6){
  float slot=part==P_WING?min(abs(fs-slat),abs(fs-flap-.1)):part==P_FIN&&wl<202.?abs(fs-497.7-(wl-134.)*.722):9.;
  slot=1.-smoothstep(.3,.45,slot);
  diffuseColor.rgb*=1.-.97*slot;roughnessFactor=mix(roughnessFactor,1.,slot);metalnessFactor=mix(metalnessFactor,1.,slot);
 }

 vec3 lean=(viewMatrix*vec4(transpose(mat3(uToE))*skinLean,0.)).xyz;
 normal=normalize(normal+lean);
}
#include <emissivemap_fragment>`;

// Bare metal: the probes, and the nozzle with its twelve petals. Outside they are smooth
// steel gone brown; inside a pale lining, crossed by the marks of the flame.
const NOZZLE = `
{
 int part=int(vPart+.5);
 float fs=vR.z/INCH+320.66;
 vec3 steel=vec3(.17,.155,.135);
 float rough=.46,bare=.8;
 if(part==P_ENGINE){
  vec2 c=vec2(vR.x,vR.y+mix(.0152,.0305,clamp((fs-515.)/26.,0.,1.)));
  float turn=atan(c.x,c.y)/6.28318*12.,petal=skinHash(vec2(floor(turn),3.)),f=abs(fract(turn)-.5)*2.;
  float px=max(fwidth(fs),.02)*.7,fine=1.-smoothstep(.3,1.5,px);
  float cross_=skinNoise(vec2(turn*2.3,fs*2.7))*.6+skinNoise(vec2(turn*9.,fs*7.))*.4,run=skinNoise(vec2(turn*11.,fs*.35));
  bool inside=dot(vRn.xy,c)<0.&&fs>509.;
  if(inside){
   // Sand-coloured near the exit, sooty towards the engine.
   steel=mix(vec3(.085,.070,.052),vec3(.46,.385,.265)*(.72+.45*cross_)*(.86+.2*petal),smoothstep(517.,533.,fs));
   steel*=1.-.72*smoothstep(.80,.92,f)*smoothstep(518.,524.,fs);
   steel*=1.-.45*smoothstep(539.,542.,fs);
   rough=.9;bare=0.;
  }else if(fs<515.4){
   steel=vec3(.050,.043,.037)*(.8+.4*run);rough=.62;bare=.45;
   steel=mix(steel,vec3(.26,.25,.235),exp(-pow((fs-513.6)/max(.22,px),2.))*.8*fine);
   steel*=1.-.8*smoothstep(514.4,514.9,fs);
  }else{
   steel=mix(vec3(.215,.196,.172),vec3(.150,.132,.118),smoothstep(518.,538.,fs)+.35*(petal-.5));
   steel*=.86+.22*petal+.22*(run-.5)+.12*(cross_-.5);
   // A raised seam between the petals; it ends in a step, and a dark gap opens behind it.
   float seam_=1.-smoothstep(.035,.035+max(.03,px*.35),1.-f),ridge=step(fs,534.);
   steel=mix(steel,steel*1.5+.03,seam_*ridge*fine*.7);
   steel*=1.-.55*ridge*exp(-pow((1.-f-.09)/.035,2.))*fine;
   steel*=1.-.9*(1.-ridge)*(1.-smoothstep(.02,.03+(fs-534.)*.012,1.-f));
   steel*=1.-.5*exp(-pow((fs-534.2)/max(.35,px),2.))*(1.-smoothstep(.1,.2,1.-f));
   steel*=1.-.85*exp(-pow((fs-515.6)/.55,2.));
   steel*=1.-.65*smoothstep(539.8,541.2,fs);
   rough=.38+.14*petal+.12*run;bare=.85;
  }
  if(inside)totalEmissiveRadiance+=vec3(1.,.24,.045)*uGlow*smoothstep(545.,512.,fs);
 }else if(part==P_PROBE){
  steel=fs<0.?vec3(.30,.29,.275):vec3(.19,.185,.175);rough=.38;
 }
 diffuseColor.rgb=steel;
 roughnessFactor=rough;metalnessFactor=bare;
}
#include <emissivemap_fragment>`;
const CHAMBER = `
{
 float r=length(vR.xy);
 totalEmissiveRadiance+=vec3(1.,.26,.05)*uGlow*(1.6+2.*smoothstep(.45,.2,r))*(.75+.5*skinNoise(vec2(atan(vR.x,vR.y)*9.,r*24.)));
}
#include <emissivemap_fragment>`;
// White enamel. Little light finds its way up into the bays, and oil runs down the legs.
const GEAR = `
{
 int part=int(vPart+.5);
 float wl=vR.y/INCH+91.,fs=vR.z/INCH+320.66,deep=0.;
 if(part==P_BAY||part==P_GEAR)deep=fs<260.?smoothstep(52.,61.,wl):smoothstep(55.,76.,wl);
 float grime=skinNoise(vec2(vR.z*3.,vR.y*7.))*.5+skinNoise(vec2(vR.z*31.,vR.y*13.))*.5;
 diffuseColor.rgb*=(1.-.80*deep)*(1.-.08*smoothstep(.35,.95,grime));
 if(part==P_DOOR)diffuseColor.rgb*=.86;
}
#include <emissivemap_fragment>`;

// Share of its travel after which the undercarriage is in and its doors are shut.
export const SHUT = 0.97;
const glow = { uGlow: { value: 0 }, uWells: { value: 1 } };

const clear = (m) => {
  finishGlass(m);
  m.color.setRGB(0.03, 0.034, 0.034);
  m.opacity = 0.13;
};
// A trace of metal on the canopy turns what is behind it brown, and what it mirrors a
// greenish gold. The pane after it has none.
const gilded = (m) => {
  finishGlass(m);
  m.color.setRGB(0.022, 0.016, 0.006);
  m.opacity = 0.26;
  m.ior = 1.95;
  m.specularColor.setRGB(0.95, 1, 0.52);
};

export function fighterSkin(scene) {
  const uniforms = airframeUniforms('f16'),
    marks = markings(),
    seen = new Set();
  const paint = (code) => (shader) => {
    Object.assign(shader.uniforms, glow, { marksMap: { value: marks } });
    shader.vertexShader = 'attribute vec4 rest;attribute vec3 restNormal;varying vec3 vR,vRn;varying float vPart;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vR=rest.xyz;vRn=restNormal;vPart=rest.w;');
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `${skinTools(0.0038)}${PLACE}\nvoid main() {`).replace('#include <emissivemap_fragment>', code);
  };
  scene.traverse(({ material: m }) => {
    if (!m || seen.has(m)) return;
    seen.add(m);
    const kind = m.name.slice(4);
    if (/glass$/.test(kind)) {
      glazed(m, uniforms, { type: 'f16', finish: kind === 'canopy glass' ? gilded : clear });
      return;
    }
    const extra = { skin: paint(PAINT), metal: paint(NOZZLE), soot: paint(CHAMBER), gear: paint(GEAR) }[kind];
    weatherproof(m, uniforms, { type: 'f16', key: extra ? kind : 'plain', extra });
  });
  return { uniforms, textures: [marks], depth: bentDepth(uniforms, 'f16'), inner: lining(uniforms, 'f16') };
}

const NOISE = `
float h(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h(i),h(i+vec3(1.,0.,0.)),f.x),mix(h(i+vec3(0.,1.,0.)),h(i+vec3(1.,1.,0.)),f.x),f.y),
  mix(mix(h(i+vec3(0.,0.,1.)),h(i+vec3(1.,0.,1.)),f.x),mix(h(i+vec3(0.,1.,1.)),h(i+vec3(1.)),f.x),f.y),f.z);}`;
const VERTEX = `varying vec3 vP,vN,vV,vA;
void main(){vP=position;vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vA=normalize(normalMatrix*vec3(0.,0.,1.));vV=-mv.xyz;gl_Position=projectionMatrix*mv;}`;
const FRAGMENT = `varying vec3 vP,vN,vV,vA;${NOISE}`;

// Fire behind the nozzle, heat inside it, and cloud where the air gives up its water.
export class Afterburner {
  constructor(model) {
    this.nozzle = model.getObjectByName('nozzle');
    // Its shape belongs to this aircraft alone, as it opens and closes.
    if (this.nozzle) {
      const { position, normal } = this.nozzle.geometry.attributes;
      this.nozzle.geometry = this.nozzle.geometry.clone();
      for (const [name, from] of [['position', position], ['normal', normal]]) this.nozzle.geometry.setAttribute(name, from.clone().setUsage(THREE.DynamicDrawUsage));
      this.nozzle.geometry.setAttribute('restNormal', normal);
    }
    this.open = 0;
    this.level = 0;
    this.cone = this.sheet = 0;
    const shared = (extra) => ({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: VERTEX, ...extra });
    const profile = [];
    for (let i = 0; i <= 26; i++) {
      const k = i / 26;
      profile.push(new THREE.Vector2(0.43 * (1 - k) ** 0.42 * (1 + 0.1 * Math.sin(k * 9)) + 0.004, k));
    }
    this.fire = { uTime: { value: 0 }, uLevel: { value: 0 }, uDay: { value: 1 } };
    this.flames = [1, 0.56].map((width, i) => {
      const m = new THREE.Mesh(
        new THREE.LatheGeometry(profile, 28).rotateX(Math.PI / 2),
        new THREE.ShaderMaterial(shared({
          uniforms: this.fire,
          blending: THREE.AdditiveBlending,
          premultipliedAlpha: true,
          fragmentShader: `uniform float uTime,uLevel,uDay;${FRAGMENT}
void main(){
 float k=vP.z,lick=vn(vec3(vP.xy*9.,k*7.-uTime*24.));
 vec3 eye=normalize(vV);
 // How near the middle of the jet this line of sight passes (1: through its axis), and how
 // much fire it crosses on the way. Seen from behind that is far more than from the side.
 float slant=sqrt(max(1.-pow(dot(eye,normalize(vA)),2.),.03));
 float middle=clamp(abs(dot(normalize(vN),eye))/slant,0.,1.),deep=middle/max(slant,.6);
${i ? ` // Shock diamonds, where the jet squeezes itself: pointed fore and aft, weaker each time.
 float beat=abs(fract(k*6.2+.62)-.5)*2.;
 float knot=smoothstep(0.,.55,1.-beat*1.5-sqrt(1.-middle*middle)*.8)*exp(-k*2.2)*smoothstep(1.,.7,k);
 vec3 hot=vec3(1.,.60,.27)*(knot*mix(3.2,5.,uDay)+mix(.5,.9,uDay)*pow(1.-k,3.)*deep);` : ` vec3 hot=mix(vec3(1.,.40,.12),mix(vec3(.30,.27,1.),vec3(.86,.43,.24),uDay),smoothstep(.0,.42,k));
 hot*=pow(1.-k,1.3)*(.5+.5*lick)*deep*mix(.8,.7,uDay);`}
 hot*=uLevel*(.8+.4*lick)*uThrough;
 gl_FragColor=vec4(hot,0.);
}`,
        })),
      );
      m.name = 'burner flame';
      m.position.set(0, -0.028, 5.42);
      m.scale.set(width, width, 1);
      m.userData.width = width;
      m.visible = false;
      m.renderOrder = 4;
      model.add(veil(m));
      return m;
    });
    // A skirt of cloud behind the shock near Mach 1, and puffs over the wings in hard turns.
    this.mist = { uTime: this.fire.uTime, uCone: { value: 0 }, uSheet: { value: 0 }, uDay: this.fire.uDay };
    const skirt = [];
    for (let i = 0; i <= 18; i++) {
      const k = i / 18;
      skirt.push(new THREE.Vector2(0.9 + 3.6 * k ** 0.6, k * 3.4));
    }
    const mist = (geometry, code) => {
      const m = new THREE.Mesh(geometry, new THREE.ShaderMaterial(shared({
        uniforms: this.mist,
        fragmentShader: `uniform float uTime,uCone,uSheet,uDay;${FRAGMENT}
void main(){
 float a=0.;
 ${code}
 if(a<.004)discard;
 gl_FragColor=vec4(vec3(.93,.96,1.)*mix(.015,.95,uDay),min(a,.9)*uThrough);
}`,
      })));
      m.visible = false;
      m.renderOrder = 3;
      model.add(veil(m));
      return m;
    };
    this.skirt = mist(new THREE.LatheGeometry(skirt, 56).rotateX(Math.PI / 2).translate(0, 0, -1.1),
      `float k=(vP.z+1.1)/3.4;float t=atan(vP.x,vP.y);
 float n=vn(vec3(sin(t)*5.,cos(t)*5.,vP.z*1.4-uTime*9.))*.6+vn(vec3(sin(t)*14.,cos(t)*14.,vP.z*3.-uTime*16.))*.4;
 a=uCone*smoothstep(0.,.10,k)*(1.-smoothstep(.72,1.,k+.25*(n-.5)))*(.30+.85*n)*.75;`);
    // From the leading edge, or its line carried on to the middle, to a little behind the wing.
    const [middle, sweep, aft] = [-2.72, 0.839, 3.05];
    const plate = new THREE.PlaneGeometry(9.2, 4.6, 40, 16).rotateX(-Math.PI / 2);
    {
      const { position } = plate.attributes;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i),
          k = (position.getZ(i) + 2.3) / 4.6,
          front = middle + sweep * Math.abs(x);
        position.setXYZ(i, x, 0.24 + 0.5 * Math.sin(k * Math.PI) * Math.exp(-((Math.abs(x) - 1.45) ** 2) / 2.4), front + k * (aft - front));
      }
      plate.computeVertexNormals();
    }
    this.puffs = mist(plate,
      `float x=abs(vP.x),front=${num(middle)}+${num(sweep)}*x,k=(vP.z-front)/(${num(aft)}-front);
 float n=vn(vec3(vP.x*2.6,uTime*3.,vP.z*.9-uTime*8.))*.65+vn(vec3(vP.x*8.,uTime*4.,vP.z*2.2-uTime*14.))*.35;
 float root=exp(-pow((x-1.45)/.75,2.));
 a=uSheet*smoothstep(0.,.14,k)*(1.-smoothstep(.45,1.,k+.35*(n-.5)))*smoothstep(4.6,3.4,x)*smoothstep(.1,1.05,n+root*.5*uSheet)*(.3+.65*root);`);
    this.lamp = new THREE.PointLight(0xff8a3c, 0, 30, 1.8);
    this.lamp.position.set(0, -0.03, 7.1);
    model.add(this.lamp);
    this.parts = [...this.flames, this.skirt, this.puffs];
  }
  update(s, time, dt, daylight, env = {}) {
    const ease = 1 - Math.exp(-dt * 6),
      spool = s.engines?.[0] ?? 0,
      there = !(s.lost || []).includes('aft');
    this.level += ((there ? s.burner || 0 : 0) - this.level) * ease;
    const lit = this.level,
      flicker = 0.93 + 0.07 * Math.sin(time * 71) * Math.sin(time * 43.7);
    this.fire.uTime.value = time;
    this.fire.uDay.value = daylight;
    this.fire.uLevel.value = Math.min(1, lit * 1.6) * flicker;
    for (const f of this.flames) {
      f.visible = lit > 0.02;
      f.scale.set(f.userData.width * (0.86 + 0.14 * lit), f.userData.width * (0.86 + 0.14 * lit), (2.4 + 4.8 * lit) * (0.97 + 0.05 * flicker) * (f.userData.width < 1 ? 0.8 : 1));
    }
    glow.uGlow.value = (0.006 + 0.10 * spool ** 6) * (spool > 0.15 ? 1 : 0) + 1.5 * lit * flicker;
    glow.uWells.value = 1 - clamp(Number(s.gear ?? 1), 0, 1) > SHUT ? 0 : 1;
    this.lamp.intensity = lit * flicker * 26 * (1 - 0.92 * daylight);
    // The petals open at idle and again when the burner lights.
    if (this.nozzle) {
      const open = Math.max(1 - 0.85 * smooth(0.3, 0.85, spool), Math.min(1, lit * 1.4));
      if (Math.abs(open - this.open) > 0.002) this.swing(open);
    }
    // Cloud needs moist air, so it stays away in the cold dry sky up high.
    const wet = clamp(((env.wx?.humidity ?? 60) - 35) / 45, 0.12, 1) * smooth(9000, 3500, s.alt || 0) * (s.grounded ? 0 : 1),
      mach = s.mach || 0,
      push = clamp((s.density || 1.2) * ((s.tas || 0) * 0.514) ** 2 / 45000, 0, 1.2);
    const cone = wet * smooth(0.93, 0.975, mach) * smooth(1.07, 1.015, mach),
      sheet = clamp(wet * push * smooth(4, 7.5, s.gLoad || 1) * 1.1, 0, 1);
    this.cone += (cone - this.cone) * (1 - Math.exp(-dt * 3));
    this.sheet += (sheet - this.sheet) * (1 - Math.exp(-dt * 5));
    this.mist.uCone.value = this.cone * (0.8 + 0.2 * Math.sin(time * 7.3));
    this.mist.uSheet.value = this.sheet;
    this.skirt.visible = there && this.cone > 0.02;
    this.puffs.visible = this.sheet > 0.02;
  }
  // The petals, between shut (0) and wide open (1).
  swing(open) {
    this.open = open;
    const { attributes } = this.nozzle.geometry,
      { states } = this.nozzle.geometry.userData;
    [attributes.position, attributes.normal].forEach((to, i) => {
      const a = states[i],
        b = states[i + 2];
      for (let j = 0; j < a.length; j++) to.array[j] = a[j] + (b[j] - a[j]) * open;
      to.needsUpdate = true;
    });
  }
  dispose() {
    this.nozzle?.geometry.dispose();
    for (const m of this.parts) {
      m.geometry.dispose();
      m.material.dispose();
      m.removeFromParent();
    }
  }
}
