import * as THREE from 'three';
import * as kit from './aircraft.js';
import { recoat } from './airframe.js';
import { HeadUp, GLASS } from './f16-hud.js';
import { leg } from './guidance.js';
import { drawReturns } from './radar.js';
import { canvases } from './pictures.js';
import { shadowTarget } from './shadows.js';
import { table } from './f16-shape.js';

// The F-16's cockpit, built from code like the rest of the aircraft: two screens, the
// keypad under the head-up display, side stick, throttle, and the switches that do
// something in the simulator. The wings, canopy and nose around it are a copy of the
// aircraft seen from outside. Metres from the pilot's eye (+X starboard, +Y up, -Z nose).
export const F16_EYE = [0, 0.95, -4.16];
// The lower edge of the canopy's frame along the pilot's side: [z, half width, height].
const RAIL = table([
  [-1.54, 0.134, -0.45], [-1.45, 0.182, -0.445], [-1.35, 0.234, -0.443], [-1.25, 0.285, -0.447], [-1.1, 0.326, -0.446], [-0.9, 0.355, -0.441], [-0.7, 0.366, -0.424], [-0.5, 0.37, -0.402],
  [-0.3, 0.369, -0.374], [-0.05, 0.36, -0.343], [0.2, 0.345, -0.306], [0.4, 0.325, -0.269], [0.65, 0.293, -0.234], [0.85, 0.254, -0.201], [1.05, 0.211, -0.173],
]);
// The cover over the instruments: a hump that falls to the frame on either side.
const hood = (x, t = 0) => {
  const [wide, low] = RAIL(-0.6 - t * 0.92),
    top = -0.166 - 0.25 * t ** 1.5,
    edge = Math.min(top, low + 0.085 - 0.04 * t);
  return top - (top - edge) * (Math.abs(x) / (wide - 0.007)) ** 4;
};
const DEG = Math.PI / 180,
  FT = 0.3048,
  NM = 1852,
  LB = 2.20462;
const { LIT, box, cylinder, rod, sphere, slab, deckFrame, tagAction, rounded } = kit;
const { text, path, circle, canvas } = kit;
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const G = '#5dff8a',
  C = '#58dcff',
  W = '#eef4f2',
  Y = '#ffd84a',
  R = '#ff5a48',
  DIM = '#7f8d89';
const powered = (s) => Boolean(s.electrical && s.avionics && !s.failures?.avionics);

// Light that comes in from above is lost on the way down to the floor.
function sunken(material) {
  if (!material.isMeshStandardMaterial || material.userData.sunken) return;
  material.userData.sunken = true;
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.vertexShader = 'varying vec3 vTub;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vTub=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader = 'varying vec3 vTub;\n' + shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
 float depth_=smoothstep(-1.10,-.30,vTub.y),lid=1.-.45*smoothstep(-.46,-.66,vTub.z)*smoothstep(-.42,-.20,vTub.y)*step(vTub.y,-.17);
 irradiance*=mix(.10,1.,depth_)*lid;radiance*=mix(.05,1.,depth_)*lid;`,
    ).replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>');
  };
  material.customProgramCacheKey = () => key + '|tub';
}

// --- What the screens show ----------------------------------------------------------
function screen(t, s) {
  const { ctx, w, h } = t;
  ctx.fillStyle = '#020403';
  ctx.fillRect(0, 0, w, h);
  return powered(s);
}
const legendRow = (ctx, labels, y) => labels.forEach(([l, on], i) => {
  const x = 512 * ((i + 0.5) / labels.length);
  if (on) {
    ctx.fillStyle = '#1e6b38';
    ctx.fillRect(x - 46, y - 15, 92, 30);
  }
  text(ctx, l, x, y, 22, on ? '#eaffef' : G, 'center', 'bold');
});
const bar = (ctx, x, y, w, h, share, colour) => {
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = colour;
  ctx.fillRect(x + 3, y + 3, Math.max(0, (w - 6) * clamp(share, 0, 1)), h - 6);
};

/** Engine, fuel and the systems that keep the jet in the air. */
function drawSystems(t, s) {
  if (!screen(t, s)) return;
  const { ctx } = t,
    rpm = (s.engines?.[0] ?? 0) * 100,
    heat = 180 + 560 * (s.engines?.[0] ?? 0) + 130 * (s.burner || 0),
    running = s.engineRunning?.[0];
  legendRow(ctx, [['ENG', true], ['FUEL', false], ['HYD', false], ['ELEC', false]], 24);
  const dial = (x, y, r, value, max, limit, name, figure) => {
    const a = (v) => (135 + 270 * clamp(v / max, 0, 1)) * DEG,
      hot = value > limit;
    ctx.beginPath();
    ctx.arc(x, y, r, a(0), a(limit));
    ctx.strokeStyle = '#58645f';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r, a(limit), a(max));
    ctx.strokeStyle = R;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r - 11, a(0), a(value));
    ctx.strokeStyle = hot ? R : G;
    ctx.lineWidth = 11;
    ctx.stroke();
    path(ctx, [[x + Math.cos(a(value)) * (r - 34), y + Math.sin(a(value)) * (r - 34)], [x + Math.cos(a(value)) * (r + 4), y + Math.sin(a(value)) * (r + 4)]], W, 4);
    text(ctx, figure, x, y + 2, 33, hot ? R : W, 'center', 'bold');
    text(ctx, name, x, y + r * 0.72, 19, C, 'center', 'bold');
  };
  dial(92, 128, 72, rpm, 110, 103, 'RPM %', Math.round(rpm));
  dial(256, 128, 72, heat, 1000, 935, 'TEMP °C', Math.round(heat));
  const nozzle = Math.round(100 * Math.max(s.burner || 0, running ? 1 - clamp(((s.engines?.[0] ?? 0) - 0.3) / 0.55, 0, 0.9) : 0.9));
  dial(420, 128, 72, nozzle, 100, 100, 'NOZZLE %', nozzle);
  text(ctx, s.epuRunning ? 'EPU RUNNING  ' + Math.floor(s.epu / 60) + ':' + String(Math.floor(s.epu % 60)).padStart(2, '0') : s.burner > 0.02 ? 'AFTERBURNER ' + Math.round(s.burner * 100) + ' %' : running ? 'ENGINE RUNNING' : s.engineStarting?.[0] ? 'ENGINE STARTING' : s.apu ? 'STARTER ' + Math.round((s.apuRpm || 0) * 100) + ' %' : 'ENGINE OFF', 256, 236, 25, s.epuRunning ? Y : s.burner > 0.02 ? '#ff9a4a' : running ? G : Y, 'center', 'bold');
  path(ctx, [[20, 258], [492, 258]], '#35403c', 2);
  const fuel = s.fuel || 0,
    low = fuel < 500;
  text(ctx, 'FUEL', 24, 288, 22, C, 'left', 'bold');
  text(ctx, Math.round((fuel * LB) / 10) * 10 + ' LB', 238, 288, 27, low ? R : W, 'right', 'bold');
  bar(ctx, 256, 275, 232, 26, fuel / 3228, low ? R : G);
  text(ctx, 'FLOW', 24, 324, 22, C, 'left', 'bold');
  text(ctx, Math.round(((s.fuelFlow || 0) * LB) / 100) * 100 + ' LB/H', 238, 324, 22, W, 'right', 'bold');
  const minutes = s.fuelFlow > 1 ? (fuel / s.fuelFlow) * 60 : 0;
  if (minutes) text(ctx, (minutes >= 600 ? '9:59' : Math.floor(minutes / 60) + ':' + String(Math.floor(minutes % 60)).padStart(2, '0')) + ' LEFT', 488, 324, 22, minutes < 12 ? Y : W, 'right', 'bold');
  [['SYS A', s.greenPressure], ['SYS B', s.yellowPressure]].forEach(([name, p], i) => {
    const y = 364 + i * 34;
    text(ctx, name, 24, y, 22, C, 'left', 'bold');
    text(ctx, Math.round((p || 0) * 31) * 100 + ' PSI', 238, y, 22, p > 0.6 ? W : R, 'right', 'bold');
    bar(ctx, 256, y - 11, 100, 22, p || 0, p > 0.6 ? G : R);
  });
  const lamp = (label, on, x, y, colour = G) => {
    rounded(ctx, x, y - 14, 58, 28, 4, on ? colour : '#101614', '#44504b', 2);
    text(ctx, label, x + 29, y + 1, 18, on ? '#04140a' : DIM, 'center', 'bold');
  };
  lamp('GEN', s.alternator && running, 374, 364);
  lamp('EPU', s.epuRunning, 436, 364, Y);
  lamp('BAT', s.battery, 374, 398);
  lamp('JFS', s.apu, 436, 398, Y);
  const faults = Object.keys(s.failures || {}).filter((k) => s.failures[k]);
  const note = s.warning || (faults.length ? faults.map((k) => NAMES[k] ?? k).join(', ').toUpperCase() : low ? 'FUEL LOW' : s.overspeed ? 'TOO FAST' : '');
  rounded(ctx, 20, 424, 472, 34, 4, note ? '#4a100b' : '#0a100d', note ? R : '#35403c', 2);
  text(ctx, note ? String(note).slice(0, 36) : 'NO FAULTS', 256, 442, 22, note ? '#ffd9d2' : DIM, 'center', 'bold');
  legendRow(ctx, [['GEAR ' + (s.gear > 0.98 ? 'DN' : s.gear < 0.02 ? 'UP' : '...'), s.gear > 0.98], ['BRK ' + (s.spoiler ? 'OUT' : 'IN'), s.spoiler], ['ICE', s.antiIce], ['PARK', s.brake]], 488);
}
const NAMES = { engine1: 'engine', engineFire1: 'engine fire', green: 'system A', yellow: 'system B', hydraulic: 'hydraulics', electrical: 'generator', pitot: 'air data', pressurisation: 'cabin air' };

/** The route from above, with the weather ahead beneath it. */
function drawMap(t, s) {
  if (!screen(t, s)) return;
  const { ctx } = t,
    cx = 256, cy = 330, r = 262,
    range = s.wxRadar?.range || 20,
    k = r / range,
    h = s.heading || 0;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 40, 512, 426);
  ctx.clip();
  if (s.wxRadar?.enabled && s.wxRadar.cockpit) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.arc(0, 0, r, Math.PI, 0);
    ctx.clip();
    drawReturns(ctx, s, r);
    ctx.restore();
  }
  for (const f of [0.5, 1]) circle(ctx, cx, cy, r * f, '#2f6d74', 2);
  for (let a = 0; a < 360; a += 10) {
    const q = (a - h) * DEG,
      big = a % 30 === 0,
      [sx, sy] = [Math.sin(q), -Math.cos(q)];
    path(ctx, [[cx + sx * r, cy + sy * r], [cx + sx * (r - (big ? 16 : 9)), cy + sy * (r - (big ? 16 : 9))]], C, 2);
    if (big) text(ctx, { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[a] ?? a / 10, cx + sx * (r - 32), cy + sy * (r - 32), 23, a % 90 ? C : W, 'center', 'bold');
  }
  text(ctx, range / 2, cx + 8, cy - r / 2 - 13, 18, DIM, 'left');
  const { route = [], dest } = s.plan || {},
    stops = [...route, ...(dest ? [dest] : [])].map((p) => {
      const l = leg(s, p),
        a = (l.heading - h) * DEG,
        d = (l.distance / NM) * k;
      return [cx + Math.sin(a) * d, cy - Math.cos(a) * d, p];
    });
  if (stops.length) path(ctx, [[cx, cy], ...stops.map(([x, y]) => [x, y])], s.nav || s.approach ? '#ff7bf0' : '#a86aa2', 3);
  stops.forEach(([x, y, p], i) => {
    if (x < -20 || x > 532 || y < 20 || y > 490) return;
    const colour = i ? G : W;
    if (p === dest) {
      const a = ((dest.course ?? 0) - h) * DEG,
        [ex, ey] = [Math.sin(a) * Math.max(16, (dest.length / NM) * k), -Math.cos(a) * Math.max(16, (dest.length / NM) * k)];
      path(ctx, [[x - ex * 5, y - ey * 5], [x, y]], '#6a7a76', 2);
      path(ctx, [[x, y], [x + ex, y + ey]], W, 8);
    } else circle(ctx, x, y, 9, colour, 3);
    text(ctx, String(p.id).split(' ')[0], x + 15, y - 13, 20, colour, 'left', 'bold');
  });
  if (s.ap && s.hdgHold) {
    const a = (s.targetHdg - h) * DEG;
    path(ctx, [[cx, cy], [cx + Math.sin(a) * r, cy - Math.cos(a) * r]], C, 2);
  }
  ctx.restore();
  path(ctx, [[cx, cy - 22], [cx + 5, cy - 6], [cx + 20, cy + 8], [cx + 5, cy + 6], [cx + 9, cy + 18], [cx - 9, cy + 18], [cx - 5, cy + 6], [cx - 20, cy + 8], [cx - 5, cy - 6]], null, 0, W);
  ctx.fillStyle = '#020403';
  ctx.fillRect(0, 0, 512, 42);
  ctx.fillRect(0, 464, 512, 48);
  legendRow(ctx, [['MAP', true], [range + ' NM', false], ['HDG ' + String(Math.round(h) % 360).padStart(3, '0'), false], ['GS ' + Math.round(s.groundSpeed || 0), false]], 22);
  const [n, e] = s.sense?.wind || [0, 0],
    wind = Math.hypot(n, e) / 0.51444;
  text(ctx, 'TO ' + String(s.toWaypoint || '-').split(' ')[0], 16, 488, 22, W, 'left', 'bold');
  text(ctx, (s.toDistance ?? 0) < 100 ? (s.toDistance ?? 0).toFixed(1) + ' NM' : Math.round(s.toDistance) + ' NM', 268, 488, 22, G, 'center', 'bold');
  text(ctx, 'WIND ' + String(Math.round((Math.atan2(-e, -n) / DEG + 360) % 360)).padStart(3, '0') + '/' + Math.round(wind), 496, 488, 22, C, 'right', 'bold');
}

/** What the autopilot has been told. */
function drawEntry(t, s) {
  const { ctx, w, h } = t;
  ctx.fillStyle = '#030604';
  ctx.fillRect(0, 0, w, h);
  if (!powered(s)) return;
  const utc = new Date(),
    line = (y, a, b, c = '') => {
      text(ctx, a, 12, y, 23, G, 'left', 'bold');
      text(ctx, b, 84, y, 26, '#c9ffd8', 'left', 'bold');
      text(ctx, c, w - 12, y, 23, G, 'right', 'bold');
    };
  line(24, 'SPD', Math.round(s.targetSpeed) + ' KT', s.autothrottle ? 'AUTO' : 'HAND');
  line(58, 'HDG', String(Math.round(s.targetHdg) % 360).padStart(3, '0'), s.ap ? s.apLat || 'ROLL' : '-');
  line(92, 'ALT', Math.round(s.targetAlt).toLocaleString('en-US'), s.ap ? s.apVert || 'ALT' : '-');
  line(126, 'TO', String(s.toWaypoint || '-').split(' ')[0].slice(0, 9), String(utc.getUTCHours()).padStart(2, '0') + ':' + String(utc.getUTCMinutes()).padStart(2, '0'));
}

/** The small round instruments that go on working when the screens have gone. */
function drawStandby(t, s) {
  const { ctx } = t;
  ctx.fillStyle = '#0c0e0f';
  ctx.fillRect(0, 0, 384, 768);
  const face = (y) => circle(ctx, 192, y, 176, '#30363a', 8, '#050607');
  face(192);
  if (s.battery || s.alternator || s.epuRunning) {
    kit.attitude(ctx, 24, 24, 336, 336, s, true);
    path(ctx, [[82, 192], [150, 192], [166, 210]], '#ffb340', 8);
    path(ctx, [[302, 192], [234, 192], [218, 210]], '#ffb340', 8);
    circle(ctx, 192, 192, 6, '#ffb340', 5);
  } else text(ctx, 'OFF', 192, 192, 40, R, 'center', 'bold');
  face(576);
  const h = s.heading || 0;
  for (let a = 0; a < 360; a += 10) {
    const q = (a - h) * DEG,
      big = a % 30 === 0;
    path(ctx, [[192 + Math.sin(q) * 164, 576 - Math.cos(q) * 164], [192 + Math.sin(q) * (big ? 142 : 152), 576 - Math.cos(q) * (big ? 142 : 152)]], W, big ? 5 : 3);
    if (big) text(ctx, { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[a] ?? a / 10, 192 + Math.sin(q) * 118, 576 - Math.cos(q) * 118, 32, W, 'center', 'bold');
  }
  path(ctx, [[192, 404], [180, 384], [204, 384]], null, 0, '#ffb340');
  const b = ((s.targetHdg ?? h) - h) * DEG;
  circle(ctx, 192 + Math.sin(b) * 160, 576 - Math.cos(b) * 160, 9, null, 0, '#ff7bf0');
  if (s.toHeading != null) {
    const q = (s.toHeading - h) * DEG;
    path(ctx, [[192 - Math.sin(q) * 84, 576 + Math.cos(q) * 84], [192 + Math.sin(q) * 84, 576 - Math.cos(q) * 84]], G, 6);
    path(ctx, [[192 + Math.sin(q) * 100, 576 - Math.cos(q) * 100], [192 + Math.sin(q + 0.18) * 76, 576 - Math.cos(q + 0.18) * 76], [192 + Math.sin(q - 0.18) * 76, 576 - Math.cos(q - 0.18) * 76]], null, 0, G);
  }
}

// --- The room ---------------------------------------------------------------------------
export function fitFighter(root, skin) {
  const deck = new THREE.Group(),
    S = new THREE.Group(), // merged into one mesh for each material
    D = new THREE.Group(), // parts that move or light up
    M = kit.deckMaterials(),
    controls = [],
    instruments = [],
    levers = [];
  deck.name = 'F-16 cockpit';
  M.wall.color.setHex(0x474a4b);
  M.panel.color.setHex(0x3b3e3f);
  M.console.color.setHex(0x303334);
  M.plate.color.setHex(0x26292c);
  M.glare.color.setHex(0x1b1d1f);
  M.seat.color.setHex(0x2e2f26);
  M.seatPad.color.setHex(0x35372c);
  M.floor.color.setHex(0x1c1f21);
  M.cap = kit.satin(0xe8ebe6, 0.5);
  M.yellow = kit.satin(0xd9a514, 0.55);
  M.red = kit.satin(0xb02318, 0.45);

  // The aircraft itself, without the pilot that others see and what the room replaces.
  const model = root.clone(true),
    twins = [],
    copies = [];
  model.traverse((o) => copies.push(o));
  let at = 0;
  root.traverse((o) => {
    const copy = copies[at++];
    if (/ pivot$/.test(o.name) || / pivot$/.test(o.parent?.name)) twins.push([o, copy]);
  });
  const gone = [];
  model.traverse((o) => {
    if (/^(pilot|helmet|visor|mask|seat|tub|hud|probe|stalk|vane|strut|slot|diverter|blister|flank|lamp|aerials|chamber|holder|duct|gear_|nose_brace|door_|brake_down|burner|inner skin|lip|trunk|nozzle|ring|ventral)/.test(o.name) || o.isLight || o.isSprite || o.isPoints || (o.isMesh && o.material.isShaderMaterial)) gone.push(o);
  });
  for (const o of gone) o.removeFromParent();
  const own = { ...skin, uToE: { value: new THREE.Matrix4().makeTranslation(...F16_EYE) } },
    paints = new Map();
  const glass = new THREE.MeshPhysicalMaterial({
    name: 'F16 canopy from inside', color: 0x2a1f0c, transparent: true, opacity: 0.06, roughness: 0.04, metalness: 0, envMapIntensity: 0.55, depthWrite: false, side: THREE.DoubleSide,
    userData: { window: true },
  });
  const clear = glass.clone();
  clear.color.setHex(0x16191a);
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.layers.set(0);
    o.frustumCulled = false;
    o.receiveShadow = true;
    if (/glass$/.test(o.material.name)) {
      o.material = /canopy/.test(o.material.name) ? glass : clear;
      o.castShadow = o.receiveShadow = false;
      return;
    }
    o.castShadow = /^(bow|sill|body)/.test(o.name);
    if (!paints.has(o.material)) paints.set(o.material, recoat(o.material, own) ?? o.material.clone());
    o.material = paints.get(o.material);
  });
  model.position.set(...F16_EYE).multiplyScalar(-1);
  deck.add(model);

  // Tub: floor, sides, bulkhead behind the seat.
  const quad = (a, b, c, d, m) => kit.quad(S, v3(...a), v3(...b), v3(...c), v3(...d), m);
  slab(S, -0.46, 0.46, -1.24, -1.2, -1.5, 0.7, M.floor);
  slab(S, -0.46, 0.46, -1.2, -0.42, -1.12, -1.08, M.floor);
  for (const x of [-1, 1]) {
    // From below the canopy's frame out to the consoles, with a padded rail along the top.
    const line = [-1, -0.7, -0.4, -0.1, 0.2, 0.55].map((z) => [RAIL(z)[0] + 0.002, RAIL(z)[1] + 0.012, z]),
      foot = [0.41, 0.44, 0.45, 0.45, 0.45, 0.43];
    for (let i = 0; i < 5; i++) {
      const [p, q] = [line[i], line[i + 1]];
      quad([x * p[0], p[1], p[2]], [x * q[0], q[1], q[2]], [x * foot[i + 1], -0.62, q[2]], [x * foot[i], -0.62, p[2]], M.wall);
      if (i) rod(S, v3(x * (p[0] + 0.004), p[1] - 0.008, p[2]), v3(x * (q[0] + 0.004), q[1] - 0.008, q[2]), 0.012, M.rubber);
    }
    // Consoles, with their inner sides down to the floor.
    slab(S, Math.min(x * 0.265, x * 0.45), Math.max(x * 0.265, x * 0.45), -0.66, -0.588, -1.0, 0.62, M.console);
    slab(S, Math.min(x * 0.262, x * 0.28), Math.max(x * 0.262, x * 0.28), -1.2, -0.62, -1.1, 0.62, M.wall);
  }
  slab(S, -0.45, 0.45, -1.2, -0.3, 0.52, 0.56, M.wall);
  slab(S, -0.29, 0.29, -0.3, -0.2, 0.52, 0.56, M.wall);
  // Coaming: from the top of the panel forward to the foot of the windscreen.
  {
    const rows = 9, across = 20, points = [];
    for (let i = 0; i <= rows; i++) {
      const t = i / rows,
        z = -0.6 - t * 0.92,
        half = RAIL(z)[0] - 0.007;
      points.push(Array.from({ length: across + 1 }, (_, j) => {
        const x = half * ((j / across) * 2 - 1);
        return v3(x, hood(x, t), z);
      }));
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < across; j++) kit.quad(S, points[i][j], points[i][j + 1], points[i + 1][j + 1], points[i + 1][j], M.glare);
    // Rolled front edge.
    for (let j = 0; j < across; j++) rod(S, points[0][j], points[0][j + 1], 0.012, M.glare);
  }

  // --- Front panel. Its frame leans back a little; +Y runs up its face.
  const face = deckFrame(S, D, 0, -0.41, -0.648, -0.10);
  slab(face.s, -0.362, 0.362, -0.21, 0.05, -0.02, 0, M.panel);
  for (let i = 0; i < 16; i++) {
    // Its upper edge follows the cover.
    const [a, b] = [i, i + 1].map((k) => -0.356 + k * 0.0445);
    slab(face.s, a, b, 0.05, hood(Math.max(Math.abs(a), Math.abs(b))) + 0.41, -0.02, 0, M.panel);
  }
  slab(face.s, -0.115, 0.115, -0.62, -0.09, -0.02, 0.012, M.panel);
  for (const x of [-1, 1]) for (const [px, py] of [[0.125, 0.045], [0.355, -0.2], [0.122, 0.2]]) {
    const screw = cylinder(face.s, 0.0035, 0.0035, 0.002, x * px, py, 0.001, M.metal, 10);
    screw.rotation.x = Math.PI / 2;
  }
  const label = (f, value, x, y, w = 0.03, h = 0.0085, z = 0.002, colour = LEGEND) => kit.legendPlane(f.d, value, x, y, z, w, h, colour);
  const LEGEND = new THREE.Color(0.62, 0.66, 0.62),
    legends = [];
  const words = (...a) => legends.push(label(...a));

  // The two screens, each with its frame of twenty buttons.
  const mfd = (x, name, action, drawer, phase) => {
    const y = -0.09, size = 0.158;
    box(face.s, size + 0.05, size + 0.05, 0.03, x, y, 0.004, M.bezel);
    for (let i = 0; i < 5; i++) {
      const o = (i - 2) * 0.03;
      for (const [bx, by, bw, bh] of [[o, 0.0925, 0.017, 0.01], [o, -0.0925, 0.017, 0.01], [0.0925, o, 0.01, 0.017], [-0.0925, o, 0.01, 0.017]]) box(face.s, bw, bh, 0.008, x + bx, y + by, 0.022, M.knob);
    }
    const unit = kit.displayUnit(face, M, { x, y, w: size, h: size, cw: 512, ch: 512, drawer, name, every: 4, phase, action, bezel: 0.012 });
    instruments.push(unit);
    return unit;
  };
  mfd(-0.245, 'Engine and systems', 'systems', drawSystems, 0);
  mfd(0.245, 'Map', 'map', drawMap, 2);
  instruments.push(kit.displayUnit(face, M, { x: 0.205, y: 0.112, w: 0.15, h: 0.07, cw: 320, ch: 150, drawer: drawEntry, name: 'Flight computer', every: 5, phase: 1, action: 'fms', bezel: 0.014 }));
  {
    const f = deckFrame(face.s, face.d, 0, -0.34, 0.012);
    instruments.push(kit.displayUnit(f, M, { x: 0, y: 0, w: 0.155, h: 0.31, cw: 384, ch: 768, drawer: drawStandby, name: 'Standby instruments', every: 3, phase: 1, bezel: 0.02 }));
    const bug = box(f.d, 0.15, 0.15, 0.004, 0, -0.077, 0.026, M.pick);
    bug.name = 'Heading bug';
    bug.userData.dial = 'targetHdg';
  }

  // Keypad below the head-up display, and its three knobs.
  const pad = deckFrame(S, D, 0, -0.30, -0.612, -0.14);
  slab(pad.s, -0.092, 0.092, -0.088, 0.105, -0.06, 0, M.plate);
  const key = (f, action, name, legend, x, y, indicator, w = 0.034, h = 0.021) => kit.fcuPb(f, M, controls, { action, name, x, y, label: legend, indicator, w, h });
  key(pad, 'ap', 'Autopilot', 'A/P', -0.052, 0.078, (s) => s.ap);
  key(pad, 'autothrottle', 'Autothrust', 'A/T', 0, 0.078, (s) => s.autothrottle);
  key(pad, 'altHold', 'Hold this altitude', 'ALT', 0.052, 0.078, (s) => s.altHold);
  key(pad, 'hdgHold', 'Hold heading', 'HDG', -0.052, 0.044, (s) => s.hdgHold);
  key(pad, 'nav', 'Follow the route', 'NAV', 0, 0.044, (s) => s.nav);
  key(pad, 'approach', 'Approach', 'ILS', 0.052, 0.044, (s) => s.approach);
  for (const [dial, name, legend, x, read] of [
    ['targetSpeed', 'Autopilot speed', 'SPEED', -0.052, (s) => s.targetSpeed * 0.06],
    ['targetHdg', 'Autopilot heading', 'HEADING', 0, (s) => s.targetHdg * DEG],
    ['targetAlt', 'Autopilot altitude', 'ALTITUDE', 0.052, (s) => s.targetAlt * 0.0012],
  ]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, -0.022, 0);
    pad.d.add(pivot);
    const knob = cylinder(pivot, 0.0145, 0.0165, 0.02, 0, 0, 0.011, M.knob, 20);
    knob.rotation.x = Math.PI / 2;
    box(pivot, 0.0024, 0.013, 0.002, 0, 0.007, 0.0215, M.cap);
    knob.name = name;
    knob.userData.dial = dial;
    levers.push((s) => (pivot.rotation.z = -(read(s) || 0)));
    words(pad, legend, x, -0.05, 0.042, 0.0085);
  }

  // Head-up display: the box behind the keypad, its lens, posts and glass.
  const hud = new HeadUp();
  deck.add(hud.mesh);
  {
    const wide = GLASS.w * DEG * GLASS.far;
    slab(S, -0.092, 0.092, -0.27, -0.196, -0.88, -0.61, M.bezel);
    const lens = cylinder(S, 0.066, 0.07, 0.012, 0, -0.196, -0.755, M.frame, 32);
    lens.scale.z = 0.8;
    cylinder(S, 0.058, 0.058, 0.004, 0, -0.1905, -0.755, kit.satin(0x0a1a16, 0.06, 0.2), 32).scale.z = 0.8;
    const pane = new THREE.MeshPhysicalMaterial({ color: 0x2a4a36, transparent: true, opacity: 0.05, roughness: 0.03, metalness: 0, envMapIntensity: 0.16, depthWrite: false, side: THREE.DoubleSide });
    const low = -0.158, high = 0.07, z0 = -0.64, z1 = -0.70;
    const g = kit.quad(D, v3(-wide - 0.006, low, z0), v3(wide + 0.006, low, z0), v3(wide + 0.006, high, z1), v3(-wide - 0.006, high, z1), pane);
    g.name = 'Head-up glass';
    // The coating that reflects the green light also takes a share of what comes through.
    const coat = new THREE.MeshBasicMaterial({ color: 0x07140d, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide });
    kit.quad(D, v3(-wide - 0.006, low, z0 - 0.001), v3(wide + 0.006, low, z0 - 0.001), v3(wide + 0.006, high, z1 - 0.001), v3(-wide - 0.006, high, z1 - 0.001), coat).renderOrder = -1;
    for (const x of [-1, 1]) {
      rod(S, v3(x * (wide + 0.010), low - 0.02, z0), v3(x * (wide + 0.010), high, z1), 0.0032, M.frame, 0.0022);
      rod(S, v3(x * (wide + 0.010), low - 0.01, z0), v3(x * 0.092, -0.21, -0.78), 0.005, M.frame);
    }
    rod(S, v3(-wide - 0.010, high, z1), v3(wide + 0.010, high, z1), 0.0014, M.frame);
  }

  // Lights either side at the top of the panel: what is wrong, seen without looking for it.
  const lamps = [];
  const lamp = (f, value, x, y, colour, test, w = 0.047, h = 0.0165) => {
    box(f.s, w + 0.005, h + 0.005, 0.006, x, y, 0.003, M.bezel);
    const l = kit.legendPlane(f.d, value, x, y, 0.0068, w * 0.92, h * 0.72, LIT.dim, true);
    lamps.push([l.material, colour, test]);
  };
  lamp(face, 'ENG FIRE', -0.3215, 0.096, LIT.red, (s) => (s.fire?.[0] || 0) > 0.004);
  lamp(face, 'ENGINE', -0.3215, 0.073, LIT.red, (s) => !s.engineRunning?.[0] && !s.grounded);
  lamp(face, 'HYD', -0.3215, 0.050, LIT.red, (s) => s.greenPressure < 0.5 || s.yellowPressure < 0.5);
  lamp(face, 'ELEC', -0.3215, 0.027, LIT.amber, (s) => !s.alternator || s.failures?.electrical);
  lamp(face, 'FUEL LOW', 0.3215, 0.096, LIT.amber, (s) => s.fuel < 500);
  lamp(face, 'CABIN', 0.3215, 0.073, LIT.amber, (s) => s.cabinAltitude > 27000);
  lamp(face, 'EPU', 0.3215, 0.050, LIT.green, (s) => s.epuRunning);
  lamp(face, 'SPD BRK', 0.3215, 0.027, LIT.green, (s) => s.spoiler);

  // Autopilot of the left hand: light switches and the parking brake.
  const toggle = (f, action, name, legend, x, y, indicator, size = 0.95) => {
    kit.toggleSwitch(f, M, controls, { action, name, x, y, indicator, size });
    words(f, legend, x, y - 0.024 * size, 0.034, 0.0085);
  };
  toggle(face, 'landingLights', 'Landing light', 'LAND LT', -0.255, 0.135);
  toggle(face, 'brake', 'Parking brake', 'PARK BRK', -0.205, 0.135);
  toggle(face, 'spoiler', 'Speedbrake', 'SPD BRK', -0.155, 0.135);

  // Landing gear handle: a wheel on a stem, red while the legs are on their way.
  const aux = deckFrame(S, D, -0.352, -0.52, -0.56, -0.25, 0.3);
  slab(aux.s, -0.05, 0.05, -0.085, 0.1, -0.02, 0, M.panel);
  slab(aux.s, -0.008, 0.008, -0.045, 0.045, 0, 0.0015, M.bezel);
  const handle = new THREE.Group();
  aux.d.add(handle);
  const wheel = new THREE.MeshStandardMaterial({ color: 0xd8dad6, roughness: 0.4, transparent: false });
  rod(handle, v3(0, 0, 0), v3(0, 0, 0.05), 0.0045, M.metal);
  const disc = cylinder(handle, 0.017, 0.017, 0.012, 0, 0, 0.058, wheel, 28);
  disc.rotation.z = Math.PI / 2;
  const reach = box(aux.d, 0.055, 0.12, 0.075, 0, 0, 0.038, M.pick);
  for (const m of [disc, reach]) {
    tagAction('gear', 'Landing gear', m);
    m.userData.lever = 'gear';
  }
  controls.push({
    action: 'gear', mat: wheel, cap: disc, indicator: (s) => s.gearTarget > 0.5,
    set: (on, highlight, pulse, s) => {
      handle.position.y += ((on ? -0.03 : 0.03) - handle.position.y) * 0.2;
      const moving = Math.abs((s.gear ?? 1) - (s.gearTarget ?? 1)) > 0.02;
      wheel.emissive.setHex(highlight ? 0xff631e : moving ? 0xff2010 : 0);
      wheel.emissiveIntensity = highlight ? 0.4 + 0.9 * pulse : moving ? 0.9 : 0;
    },
  });
  words(aux, 'UP', 0.03, 0.036, 0.014, 0.0085);
  words(aux, 'DOWN', 0.031, -0.036, 0.026, 0.0085);
  words(aux, 'GEAR', 0, 0.089, 0.03, 0.0105);
  for (const [x, y, part] of [[0, 0.075, 'gearNose'], [-0.022, 0.062, 'gearLeft'], [0.022, 0.062, 'gearRight']]) {
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0055, 18), new THREE.MeshBasicMaterial({ color: LIT.dim.clone(), toneMapped: false }));
    dot.position.set(x, y, 0.002);
    aux.d.add(dot);
    lamps.push([dot.material, new THREE.Color(0.08, 0.95, 0.2), (s) => s.gear > 0.98 && !s.lost?.includes(part)]);
  }

  // --- Consoles. Lying flat: +Y runs forward, +Z up.
  const left = deckFrame(S, D, -0.355, -0.586, 0, -Math.PI / 2),
    right = deckFrame(S, D, 0.355, -0.586, 0, -Math.PI / 2);
  const plate = (f, name, y0, y1) => {
    slab(f.s, -0.082, 0.082, y0, y1, 0, 0.004, M.plate);
    for (const x of [-0.075, 0.075]) for (const y of [y0 + 0.008, y1 - 0.008]) cylinder(f.s, 0.0035, 0.0035, 0.003, x, y, 0.0045, M.metal, 10).rotation.x = Math.PI / 2;
    legends.push(kit.legendPlane(f.d, name, 0, y1 - 0.011, 0.0052, Math.min(0.12, name.length * 0.0085), 0.0105, LEGEND));
  };
  const flatToggle = (f, action, name, legend, x, y, indicator) => {
    const g = deckFrame(f.s, f.d, 0, 0, 0.004);
    toggle(g, action, name, legend, x, y, indicator);
  };
  // Start it from here: power, starter, fuel, engine.
  plate(left, 'ELECTRICS', -0.02, 0.085);
  flatToggle(left, 'battery', 'Battery', 'BATTERY', -0.045, 0.038);
  flatToggle(left, 'alternator', 'Generator', 'GEN', 0.0, 0.038);
  flatToggle(left, 'crossfeed', 'Crossfeed', 'X-FEED', 0.045, 0.038);
  plate(left, 'ENGINE START', -0.135, -0.025);
  flatToggle(left, 'apu', 'Jet fuel starter', 'JFS', -0.045, -0.075, (s) => s.apu);
  flatToggle(left, 'fuel', 'Fuel master', 'FUEL', 0, -0.075, (s) => s.fuelOn);
  flatToggle(left, 'pump', 'Fuel pumps', 'PUMPS', 0.045, -0.075);
  plate(left, 'HYDRAULICS  AIR', -0.25, -0.14);
  flatToggle(left, 'hyd', 'Hydraulic pumps', 'HYD', -0.045, -0.19);
  flatToggle(left, 'bleed', 'Cabin air', 'CABIN AIR', 0, -0.19);
  flatToggle(left, 'windowHeat', 'Canopy defog', 'DEFOG', 0.045, -0.19);
  {
    // The engine switch stands on its own, forward beside the throttle.
    const g = deckFrame(left.s, left.d, 0, 0, 0.004);
    slab(left.s, -0.082, -0.035, 0.09, 0.36, 0, 0.004, M.plate);
    kit.airbusPb(g, M, controls, { action: 'start', name: 'Engine start', x: -0.058, y: 0.325, w: 0.03, h: 0.03, upper: 'ENGINE', lower: 'START', upperOn: (s) => s.engineRunning?.[0], upperColor: 'green', indicator: (s) => s.engineStarting?.[0] });
    for (const [action, name, legend, y] of [['trimDown', 'Pitch trim, nose down', 'DN', 0.262], ['trimUp', 'Pitch trim, nose up', 'UP', 0.222]]) {
      const b = key(g, action, name, legend, -0.058, y, null, 0.03, 0.022);
      b.userData.lever = 'trim';
    }
    words(left, 'TRIM', -0.058, 0.288, 0.026, 0.009, 0.0052);
  }

  // Throttle: a grip on an arm, sliding along its slot into the afterburner.
  const throttle = new THREE.Group();
  left.d.add(throttle);
  slab(left.s, -0.028, 0.082, 0.09, 0.36, 0, 0.004, M.plate);
  slab(left.s, 0.012, 0.026, 0.105, 0.345, 0.003, 0.006, M.bezel);
  words(left, 'IDLE', 0.06, 0.13, 0.024, 0.009, 0.0052);
  words(left, 'MIL', 0.06, 0.268, 0.02, 0.009, 0.0052);
  words(left, 'AB', 0.06, 0.325, 0.015, 0.009, 0.0052);
  rod(throttle, v3(0.019, 0, 0), v3(0.019, 0, 0.06), 0.008, M.metal);
  {
    const grip = new THREE.Group();
    grip.position.set(0.012, 0, 0.082);
    grip.rotation.x = -0.35;
    throttle.add(grip);
    const parts = [
      sphere(grip, 0.031, 0.03, 0.036, 0, 0, 0, M.knob, 24),
      sphere(grip, 0.024, 0.027, 0.028, -0.014, 0.014, 0.012, M.knob, 20),
      cylinder(grip, 0.007, 0.007, 0.012, 0.028, 0.008, 0.012, M.metal, 14),
      box(grip, 0.012, 0.016, 0.01, 0.024, -0.014, 0.022, M.metal),
      sphere(grip, 0.0055, 0.0055, 0.006, 0.02, 0.012, 0.03, M.red, 10),
    ];
    for (const m of parts) {
      m.name = 'Throttle';
      m.userData.lever = 'throttle';
    }
    const mat = (parts[0].material = parts[1].material = M.knob.clone());
    controls.push({ action: 'full', mat, cap: parts[0], set: (_, __, pulse, s) => kit.glowCap(mat, s.guideAction === 'full' || s.guideAction === 'idle', pulse) });
  }
  levers.push((s) => {
    const k = clamp(s.throttle || 0, 0, 1);
    throttle.position.y += (0.125 + (k <= 0.8 ? (k / 0.8) * 0.135 : 0.15 + ((k - 0.8) / 0.2) * 0.05) - throttle.position.y) * 0.4;
  });

  plate(right, 'AVIONICS POWER', -0.02, 0.085);
  flatToggle(right, 'avionics', 'Avionics', 'AVIONICS', -0.045, 0.038);
  flatToggle(right, 'greenPump', 'System A electric pump', 'PUMP A', 0, 0.038);
  flatToggle(right, 'yellowPump', 'System B electric pump', 'PUMP B', 0.045, 0.038);
  plate(right, 'LIGHTS', -0.135, -0.025);
  flatToggle(right, 'lights', 'Navigation lights', 'POSITION', -0.056, -0.075);
  flatToggle(right, 'strobes', 'Strobe light', 'STROBE', -0.019, -0.075);
  flatToggle(right, 'cabinLights', 'Cockpit flood light', 'FLOOD', 0.019, -0.075);
  flatToggle(right, 'panelLights', 'Panel lighting', 'PANEL', 0.056, -0.075, (s) => (s.panelLights ?? 2) > 0);
  plate(right, 'ICE PROTECTION', -0.25, -0.14);
  flatToggle(right, 'antiIce', 'Engine and probe heat', 'ANTI ICE', 0, -0.19);

  // Side stick on the right console. The real one hardly moves; this one shows what it is told.
  const boot = cylinder(right.s, 0.022, 0.034, 0.03, 0.0, 0.225, 0.017, M.rubber, 24);
  boot.rotation.x = Math.PI / 2;
  const stick = new THREE.Group();
  stick.position.set(0, 0.225, 0.028);
  right.d.add(stick);
  {
    const grip = [
      rod(stick, v3(0, 0, 0), v3(0, 0.004, 0.055), 0.017, M.knob, 0.0155),
      rod(stick, v3(0, 0.004, 0.05), v3(-0.004, 0.012, 0.122), 0.0155, M.knob, 0.021),
      sphere(stick, 0.023, 0.026, 0.017, -0.005, 0.014, 0.125, M.knob, 22),
      sphere(stick, 0.022, 0.013, 0.010, 0.012, -0.002, 0.030, M.knob, 16),
      box(stick, 0.008, 0.012, 0.022, 0.0, 0.035, 0.105, M.red),
      sphere(stick, 0.0065, 0.0065, 0.005, -0.016, 0.004, 0.139, M.metal, 12),
      sphere(stick, 0.0055, 0.0055, 0.005, 0.008, 0.006, 0.140, M.red, 12),
      sphere(stick, 0.0055, 0.0055, 0.005, -0.004, 0.026, 0.139, M.metal, 12),
    ];
    for (const m of grip) {
      m.name = 'Side stick';
      m.userData.lever = 'stick';
    }
    slab(right.s, -0.082, 0.082, 0.09, 0.36, 0, 0.004, M.plate);
    // Arm rest.
    box(right.s, 0.075, 0.13, 0.03, 0.02, 0.135, 0.018, M.seatPad);
  }

  // Seat, its harness and the handle between the knees that nobody touches.
  slab(S, -0.21, 0.21, -0.86, -0.80, -0.3, 0.12, M.seatPad);
  slab(S, -0.23, 0.23, -1.2, -0.86, -0.28, 0.16, M.seat);
  {
    const back = new THREE.Group();
    back.position.set(0, -0.82, 0.16);
    back.rotation.x = 0.42;
    S.add(back);
    slab(back, -0.21, 0.21, 0, 0.72, 0, 0.09, M.seatPad);
    slab(back, -0.17, 0.17, 0.72, 0.98, -0.02, 0.10, M.seat);
    for (const x of [-0.25, 0.25]) slab(back, x - 0.02, x + 0.02, -0.1, 0.95, 0.0, 0.12, M.seatFrame);
    for (const x of [-0.09, 0.09]) slab(back, x - 0.022, x + 0.022, 0.1, 0.72, -0.006, 0.0, M.wool);
    const pull = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0075, 10, 28), M.yellow);
    pull.scale.y = 1.25;
    pull.position.set(0, -0.735, -0.27);
    S.add(pull);
    for (const y of [-0.045, 0, 0.045]) for (const x of [-1, 1]) if (y || x > 0) box(S, 0.017, 0.012, 0.0165, x * (Math.abs(y) > 0.02 ? 0.022 : 0.036), -0.735 + y * 0.85, -0.27, M.bezel);
  }
  // Rudder pedals in the dark behind the panel.
  for (const x of [-0.13, 0.13]) box(S, 0.09, 0.15, 0.02, x, -1.02, -0.92, M.metal).rotation.x = 0.35;

  kit.mergeStatic(S, deck);
  deck.add(D);

  // --- Light: the sun through the canopy, the sky, and lamps at night.
  const sunlight = new THREE.DirectionalLight(0xfff1dc, 0);
  sunlight.target.position.set(0, -0.4, -0.3);
  sunlight.shadow.mapSize.set(2048, 2048);
  sunlight.castShadow = true; // always, as in aircraft.js
  Object.assign(sunlight.shadow.camera, { left: -1.3, right: 1.3, top: 1.3, bottom: -1.3, near: 0.2, far: 12 });
  sunlight.shadow.bias = -0.0006;
  sunlight.shadow.normalBias = 0.005;
  sunlight.shadow.radius = 2;
  sunlight.shadow.autoUpdate = false;
  const sky = new THREE.HemisphereLight(0xdceeff, 0x767c80, 2),
    flood = new THREE.PointLight(0xb8ffcc, 0, 1.6, 1.4);
  flood.position.set(0, -0.12, 0.12);
  deck.add(sunlight, sunlight.target, sky, flood);
  deck.traverse((o) => {
    if (!o.isMesh || o.material.isShaderMaterial || [...paints.values()].includes(o.material) || o.material === glass) return;
    sunken(o.material);
    o.receiveShadow = !o.material.transparent;
    o.castShadow = !o.material.transparent && !o.material.isMeshBasicMaterial;
    o.frustumCulled = false;
  });
  // Everything that can be used, for picking.
  const targets = [];
  D.traverse((o) => (o.userData.action || o.userData.dial || o.userData.lever) && o.isMesh && targets.push(o));
  const drawn = v3(0, 0, 0),
    tint = new THREE.Color();
  let epoch;
  return {
    deck, controls, instruments, targets, handles: [], hud,
    dispose: () => hud.dispose(),
    animate(s, dt) {
      const day = deck.userData.daylight ?? 1,
        power = s.battery || s.alternator || s.epuRunning ? 1 : 0,
        { sun, beam = 0 } = deck.userData;
      hud.draw(s, dt, day);
      for (const move of levers) move(s);
      const ease = 1 - Math.exp(-dt * 16);
      stick.rotation.x += ((Number(s.elevator) || 0) * -0.10 - stick.rotation.x) * ease;
      stick.rotation.y += ((Number(s.aileron) || 0) * 0.13 - stick.rotation.y) * ease;
      for (const [material, colour, test] of lamps) material.color.copy(power && test(s) ? colour : LIT.dim);
      // Printed words glow softly at night.
      const back = (1 - day) * power * [0, 0.45, 0.8, 1.2][s.panelLights ?? 2];
      tint.setRGB(0.05 + 0.62 * day + 0.16 * back, 0.05 + 0.66 * day + 0.72 * back, 0.05 + 0.62 * day + 0.3 * back);
      for (const l of legends) l.material.color.copy(tint);
      sky.intensity = 0.02 + (2.3 - 0.7 * beam) * day;
      flood.intensity = (1 - day) * power * (s.cabinLights ? 0.42 : 0.10);
      sunlight.intensity = 4.6 * beam;
      sunlight.shadow.intensity = beam > 0.02 ? 1 : 0;
      for (const i of instruments) if (i.displayLight) i.displayLight.value = day * (0.4 + 0.5 * beam);
      if (sun && beam > 0.02) {
        sunlight.position.copy(sunlight.target.position).addScaledVector(sun, 6);
        if (deck.userData.moved || drawn.distanceToSquared(sun) > 4e-6 || !sunlight.shadow.map || epoch !== canvases.epoch) {
          deck.userData.moved = false;
          drawn.copy(sun);
          epoch = canvases.epoch;
          if (!sunlight.shadow.map) shadowTarget(sunlight.shadow);
          sunlight.shadow.needsUpdate = true;
        }
      }
      for (const [from, to] of twins) {
        to.position.copy(from.position);
        to.quaternion.copy(from.quaternion);
        to.visible = from.visible;
      }
    },
  };
}
