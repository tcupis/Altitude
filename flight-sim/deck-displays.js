import * as kit from './aircraft.js';
import { drawReturns } from './radar.js';
import { leg, NM } from './guidance.js';

// What the A380's eight big displays, the two standby instruments and the side
// terminals show. Each is laid out like the real format and drawn in units of a
// 512 x 682 page. The letters are B612 Mono, the typeface Airbus commissioned for
// cockpits and gave away.
export const PAGE = [512, 682],
  SHARP = 1.25; // canvas pixels per unit
const G = '#1fdc3c',
  C = '#17cfe0',
  W = '#eceef0',
  Y = '#f4e11b',
  A = '#ff9216',
  R = '#ff2a22',
  M = '#f27cf0',
  TAPE = '#3a3e57',
  RULE = '#cfd3d8',
  BACK = '#050509';
const DEG = Math.PI / 180,
  FT = 0.3048;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (v) => ((v % 360) + 360) % 360;
const turn = (v) => wrap(v + 180) - 180;
const three = (v) => String(wrap(Math.round(v)) || 360).padStart(3, '0');
const heading3 = (v) => String(Math.round(wrap(v)) % 360).padStart(3, '0');
const { path, circle, rounded } = kit;

if (typeof FontFace !== 'undefined') {
  const face = new FontFace('B612 Mono', `url(${new URL('./vendor/b612-mono.woff2', import.meta.url).href})`);
  document.fonts.add(face);
  face.load().catch(() => {}); // any monospaced face will do instead
}
function say(ctx, value, x, y, size = 18, colour = W, align = 'left') {
  ctx.font = size + 'px "B612 Mono", "DejaVu Sans Mono", monospace';
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  ctx.fillText(String(value), x, y);
}
const line = (ctx, x0, y0, x1, y1, colour = RULE, width = 2) => path(ctx, [[x0, y0], [x1, y1]], colour, width);
/** A figure with its unit after it, small and cyan. */
function amount(ctx, value, unit, right, y, size = 18, colour = G) {
  say(ctx, value, right, y, size, colour, 'right');
  say(ctx, unit, right + 5, y, size * 0.78, C);
}
const within = (ctx, x, y, w, h, draw) => {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  draw();
  ctx.restore();
};
/** Clears the page and scales it to the canvas. False when the display is dark. */
function page(t, s, size = PAGE) {
  const { ctx } = t;
  ctx.setTransform(ctx.canvas.width / size[0], 0, 0, ctx.canvas.height / size[1], 0, 0);
  ctx.lineJoin = 'miter';
  ctx.setLineDash([]);
  ctx.fillStyle = kit.displayPower(s) ? BACK : '#020203';
  ctx.fillRect(0, 0, ...size);
  return kit.displayPower(s);
}
const GATES = [0, 8, 15, 20, 30, 40],
  FLAPS = ['0', '1', '1+F', '2', '3', 'FULL'],
  FLAP_LIMIT = [0, 263, 233, 222, 196, 182];
const flapStep = (v) => GATES.reduce((best, g, i) => (Math.abs(g - v) < Math.abs(GATES[best] - v) ? i : best), 0);
const feetOf = (s) => (s.alt || 0) / FT;
const fpmOf = (s) => (s.vs || 0) * 196.85;
const slowest = (s) => (s.grounded ? 0 : s.sense?.slowest || 0);
const fastest = (s) => Math.min(s.gear > 0.02 ? 250 : 340, FLAP_LIMIT[flapStep(s.flaps || 0)] || 340);
/** Feet between the wheels and the ground. */
const above = (s) => (s.sense?.height ?? 0) / FT;

// ---- Primary flight display ----------------------------------------------------
function modes(ctx, s) {
  const edges = [0, 115, 217, 329, 425, 512],
    air = !s.grounded,
    push = (s.throttle || 0) > 0.9;
  for (let i = 1; i < 5; i++) line(ctx, edges[i], 8, edges[i], 73, '#7d8399', 1.5);
  const column = (i, rows) => rows.forEach(([value, colour], j) => value && say(ctx, value, (edges[i] + edges[i + 1]) / 2, 18 + j * 23, 18, colour, 'center'));
  const thrust = s.autothrottle ? (air ? (s.mach > 0.6 ? 'MACH' : 'SPEED') : 'THR IDLE') : push ? 'MAN' : '';
  const v = s.apVert,
    vertical = s.approach ? (v === 'G/S' ? 'G/S' : v === 'FLARE' ? 'FLARE' : v === 'GA' ? 'SRS' : 'ALT') : s.ap ? { CLB: 'OP CLB', DES: 'OP DES', ALT: 'ALT' }[v] || v || 'ALT' : !air && push ? 'SRS' : '',
    l = s.apLat,
    lateral = s.approach ? (l === 'LOC' || l === 'ROLL' ? 'LOC' : 'HDG') : s.nav ? 'NAV' : s.ap || s.hdgHold ? 'HDG' : !air && push ? 'RWY' : '';
  column(0, [[thrust, push && !s.autothrottle ? W : G], [push && !s.autothrottle ? 'TOGA' : '', W]]);
  column(1, [[vertical, G], [s.approach && vertical !== 'G/S' && vertical !== 'FLARE' ? 'G/S' : s.ap && /OP/.test(vertical) ? 'ALT' : '', C]]);
  column(2, [[lateral, G], [s.approach && lateral !== 'LOC' ? 'LOC' : s.hdgHold && !s.nav && s.toWaypoint ? 'NAV' : '', C]]);
  column(3, s.approach && s.ap ? [['LAND3', W], ['DUAL', W], ['DH 50', W]] : []);
  column(4, [[s.ap ? 'AP1' : '', W], ['1FD2', W], [s.autothrottle ? 'A/THR' : '', W]]);
}
/** Figures on a drum, the last one rolling as the value changes. */
function drum(ctx, value, x, y, size, colour) {
  const step = Math.floor(value),
    t = value - step;
  for (let i = -1; i <= 2; i++) say(ctx, ((((step + i) % 5) + 5) % 5) * 20 || '00', x, y - (i - t) * size * 1.15, size, colour, 'right');
}
function speedTape(ctx, s) {
  const v = Math.max(30, s.ias || 0),
    K = 3.1,
    y = (kt) => 260 + (v - kt) * K,
    low = slowest(s),
    high = fastest(s),
    target = s.targetSpeed || 0,
    own = s.speedManaged ? M : C;
  within(ctx, 0, 126, 112, 269, () => {
    ctx.fillStyle = TAPE;
    ctx.fillRect(17, 126, 54, 269);
    for (let kt = Math.max(30, Math.ceil((v - 48) / 10) * 10); kt <= v + 48; kt += 10) {
      line(ctx, 62, y(kt), 71, y(kt), W);
      if (kt % 20 === 0) say(ctx, String(kt).padStart(3, '0'), 58, y(kt), 18, W, 'right');
    }
    if (low) {
      // Lowest selectable speed, then protection.
      line(ctx, 74, y(low), 74, y(low * 0.92), A, 3);
      line(ctx, 71, y(low), 79, y(low), A, 2);
      ctx.fillStyle = R;
      for (let k = y(low * 0.92); k < 400; k += 12) ctx.fillRect(72, k, 8, 7);
    }
    ctx.fillStyle = R;
    for (let k = y(high); k > 110; k -= 12) ctx.fillRect(72, k - 7, 8, 7);
    if (Math.abs(target - v) < 43) path(ctx, [[72, y(target)], [92, y(target) - 9], [92, y(target) + 9], [72, y(target)]], own, 2.4);
  });
  line(ctx, 17, 126, 82, 126, W);
  if (v < 90) line(ctx, 71, 260, 71, 395, W);
  else line(ctx, 17, 395, 82, 395, W);
  if (Math.abs(target - v) >= 43) say(ctx, Math.round(target), 82, target > v ? 114 : 407, 17, own, 'right');
  line(ctx, 10, 260, 19, 260, Y, 3);
  path(ctx, [[72, 260], [84, 253], [84, 267]], null, 1, Y);
  line(ctx, 60, 260, 84, 260, Y, 3);
  // Where the speed will be in ten seconds.
  const now = performance.now() / 1000,
    m = speedTape.memory;
  if (now - m.at > 0.25) {
    m.rate += ((v - m.v) / Math.min(2, now - m.at) - m.rate) * 0.3;
    m.v = v;
    m.at = now;
  }
  const reach = clamp(m.rate * 10, -42, 42);
  if (Math.abs(reach) > 2 && v > 40) {
    const tip = 260 - reach * K,
      d = Math.sign(reach) * 8;
    path(ctx, [[52, 260], [52, tip]], Y, 2.4);
    path(ctx, [[47, tip + d], [52, tip], [57, tip + d]], Y, 2.4);
  }
  if ((s.mach || 0) > 0.5) say(ctx, s.mach.toFixed(2).replace(/^0/, ''), 26, 424, 19, G);
}
speedTape.memory = { v: 0, at: 0, rate: 0 };

function horizon(ctx, s) {
  const cx = 224.5,
    cy = 260,
    r = 133,
    half = 113.5,
    K = 5.6,
    pitch = clamp(s.pitch || 0, -60, 60),
    roll = s.roll || 0;
  const lens = () => {
    const a = Math.acos(half / r);
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI + a, -a);
    ctx.arc(cx, cy, r, a, Math.PI - a);
    ctx.closePath();
  };
  ctx.save();
  lens();
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-roll * DEG);
  // The line of the horizon never leaves the picture: some of each colour stays.
  const h = clamp(pitch * K, -112, 112);
  ctx.fillStyle = '#1e7fd8';
  ctx.fillRect(-300, -400, 600, 400 + h);
  ctx.fillStyle = '#7a3c1d';
  ctx.fillRect(-300, h, 600, 500);
  line(ctx, -200, h, 200, h, W, 2);
  for (let d = -10; d <= 10; d += 10) line(ctx, d * 4.7, h, d * 4.7, h + 6, W, 2);
  ctx.save();
  ctx.beginPath();
  ctx.rect(-80, -92, 160, 176);
  ctx.clip();
  for (let p = -80; p <= 80; p += 2.5) {
    if (!p) continue;
    const py = (pitch - p) * K;
    if (Math.abs(py) > 100) continue;
    const w = p % 10 === 0 ? 29 : p % 5 === 0 ? 14 : 8;
    line(ctx, -w, py, w, py, W, 1.8);
    if (p % 10 === 0) for (const k of [-1, 1]) say(ctx, Math.abs(p), k * 40, py, 17, W, k < 0 ? 'right' : 'left');
  }
  ctx.restore();
  ctx.restore();
  // Bank scale, its pointer, and the sideslip bar under it.
  for (const d of [-45, -30, -20, -10, 10, 20, 30, 45]) {
    const at = (rad) => [cx + Math.sin(d * DEG) * rad, cy - Math.cos(d * DEG) * rad];
    if (Math.abs(d) === 45) path(ctx, [at(r + 1), at(r + 13)], W, 1.8);
    else {
      const l = Math.abs(d) === 30 ? 13 : 8,
        o = 3.6,
        c = Math.cos(d * DEG) * o,
        n = Math.sin(d * DEG) * o,
        [p, q] = [at(r + 1), at(r + l)];
      path(ctx, [[p[0] - c, p[1] - n], [q[0] - c, q[1] - n], [q[0] + c, q[1] + n], [p[0] + c, p[1] + n]], W, 1.6);
    }
  }
  for (const side of [-1, 1]) for (const o of [-2.5, 2.5]) {
    const x = cx + side * (half + 1), y = cy - 59 + o;
    line(ctx, x, y, x + side * 7, y - 3, G, 1.8);
  }
  path(ctx, [[cx - 9, cy - r - 13], [cx + 9, cy - r - 13], [cx, cy - r], [cx - 9, cy - r - 13]], Y, 2.2);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-clamp(roll, -67, 67) * DEG);
  path(ctx, [[0, -r + 4], [10, -r + 17], [-10, -r + 17], [0, -r + 4]], Y, 2.2);
  const slip = clamp((s.slip || 0) * 3, -20, 20);
  path(ctx, [[slip - 11, -r + 20], [slip + 11, -r + 20], [slip + 15, -r + 27], [slip - 15, -r + 27], [slip - 11, -r + 20]], Y, 2.2);
  ctx.restore();
  // Flight directors, when something is commanding.
  if (s.ap || s.approach || s.nav) {
    const want = s.approach || s.nav ? turn((s.toHeading || 0) - (s.heading || 0)) : turn((s.targetHdg || 0) - (s.heading || 0)),
      x = cx + clamp(clamp(want, -25, 25) - roll, -30, 30) * 1.7,
      y = cy - clamp(((s.targetAlt || 0) - feetOf(s)) / 60, -9, 9) * 1.2;
    line(ctx, x, cy - 62, x, cy + 62, G, 2.6);
    if (!s.approach || s.apVert === 'ALT' || !s.ap) line(ctx, cx - 62, y, cx + 62, y, G, 2.6);
    else line(ctx, cx - 62, cy, cx + 62, cy, G, 2.6);
  }
  // The aircraft: black with a yellow edge.
  for (const k of [-1, 1]) path(ctx, [[cx + k * 108, cy - 4], [cx + k * 60, cy - 4], [cx + k * 60, cy + 16], [cx + k * 68, cy + 16], [cx + k * 68, cy + 4], [cx + k * 108, cy + 4], [cx + k * 108, cy - 4]], Y, 2, '#08080a');
  path(ctx, [[cx - 4, cy - 4], [cx + 4, cy - 4], [cx + 4, cy + 4], [cx - 4, cy + 4], [cx - 4, cy - 4]], Y, 2, '#08080a');
  // Radio height.
  const ra = above(s);
  if (ra < 2500) say(ctx, ra < 5 ? Math.round(ra) : ra < 50 ? Math.round(ra / 5) * 5 : Math.round(ra / 10) * 10, cx, cy + 118, ra < 400 ? 24 : 20, ra < 50 && s.approach ? A : G, 'center');
  // Instrument landing scales.
  if (s.approach && s.plan) {
    const loc = clamp(-Math.atan2(s.plan.cross, Math.max(300, s.plan.along + 3000)) / DEG / 0.8, -2.2, 2.2),
      gs = clamp(((s.alt - s.plan.glide) / Math.max(200, s.plan.along + 300)) / DEG / 0.35, -2.2, 2.2);
    for (const k of [-2, -1, 1, 2]) {
      circle(ctx, cx + k * 40, 412, 3.4, W, 1.6);
      circle(ctx, 356, cy + k * 40, 3.4, W, 1.6);
    }
    line(ctx, cx, 404, cx, 420, Y, 3);
    line(ctx, 348, cy, 364, cy, Y, 3);
    const lx = cx + loc * 40, gy = cy + gs * 40;
    path(ctx, [[lx - 10, 412], [lx, 406], [lx + 10, 412], [lx, 418], [lx - 10, 412]], M, 2.2);
    path(ctx, [[350, gy], [356, gy - 10], [362, gy], [356, gy + 10], [350, gy]], M, 2.2);
    say(ctx, s.plan.dest.id.split(' ')[0], 18, 446, 16, M);
    say(ctx, s.toDistance.toFixed(1), 18, 466, 16, M);
    say(ctx, 'NM', 66, 466, 13, C);
  }
}
function heightTape(ctx, s) {
  const alt = feetOf(s),
    K = 0.235,
    y = (ft) => 260 + (alt - ft) * K,
    target = s.targetAlt || 0;
  within(ctx, 366, 126, 74, 269, () => {
    ctx.fillStyle = TAPE;
    ctx.fillRect(376, 126, 41, 269);
    for (let ft = Math.ceil((alt - 600) / 100) * 100; ft <= alt + 600; ft += 100) {
      line(ctx, 410, y(ft), 417, y(ft), W);
      if (ft % 500 === 0) {
        say(ctx, String(Math.abs(ft) / 100).padStart(3, '0'), 408, y(ft), 17, W, 'right');
        path(ctx, [[369, y(ft) - 5], [374, y(ft)], [369, y(ft) + 5]], W, 1.8);
      }
    }
    const land = alt - above(s);
    if (y(land) < 395) {
      ctx.fillStyle = R;
      ctx.fillRect(418, y(land), 8, 400 - y(land));
    }
    if (Math.abs(target - alt) < 560) {
      const k = y(target);
      path(ctx, [[417, k - 24], [368, k - 24], [368, k - 7], [375, k], [368, k + 7], [368, k + 24], [417, k + 24]], C, 2.2);
    }
  });
  line(ctx, 376, 126, 438, 126, W);
  line(ctx, 376, 395, 438, 395, W);
  if (Math.abs(target - alt) >= 560) say(ctx, Math.round(target), 438, target > alt ? 113 : 409, 18, C, 'right');
  ctx.fillStyle = BACK;
  ctx.fillRect(376, 246, 41, 28);
  ctx.fillRect(417, 238, 28, 45);
  const off = Math.abs(target - alt) > 250 && Math.abs(target - alt) < 750 && s.altHold ? A : G;
  say(ctx, Math.floor(Math.max(0, alt) / 100), 416, 261, 23, off, 'right');
  within(ctx, 417, 240, 27, 41, () => drum(ctx, Math.max(0, alt) / 20, 443, 261, 17, off));
  path(ctx, [[376, 246], [417, 246], [417, 238], [445, 238], [445, 283], [417, 283], [417, 275], [376, 275]], Y, 2.2);
  line(ctx, 341, 260, 369, 260, Y, 4);
  if (alt > 18000) {
    rounded(ctx, 386, 420, 48, 24, 0, null, Y, 2);
    say(ctx, 'STD', 410, 433, 18, C, 'center');
  } else {
    say(ctx, 'QNH', 372, 433, 17, W);
    say(ctx, '1013', 412, 433, 18, C);
  }
}
function climbScale(ctx, s) {
  path(ctx, [[464, 101], [480, 101], [493, 148], [493, 373], [480, 420], [464, 420]], null, 1, TAPE);
  const deep = (fpm) => {
    const k = Math.abs(fpm) / 1000,
      d = k <= 1 ? k * 85 : k <= 2 ? 85 + (k - 1) * 32 : 117 + Math.min(k - 2, 4) * 8;
    return 260 - Math.sign(fpm) * d;
  };
  for (const [k, l] of [[0.5, ''], [1, '1'], [1.5, ''], [2, '2'], [4, ''], [6, '6']])
    for (const d of [-1, 1]) {
      const y = deep(d * k * 1000);
      line(ctx, 475, y, 482, y, W, l ? 3.6 : 1.8);
      if (l) say(ctx, l, 473, y, 14, W, 'right');
    }
  line(ctx, 463, 260, 482, 260, Y, 4);
  const v = fpmOf(s),
    y = deep(clamp(v, -6000, 6000)),
    colour = v < -6000 || (above(s) < 1000 && v < -1200 && !s.grounded) ? A : G;
  path(ctx, [[509, 260 + (y - 260) * 0.45], [476, y]], colour, 3.2);
  if (Math.abs(v) > 200) {
    const k = y - Math.sign(v) * 13;
    ctx.fillStyle = BACK;
    ctx.fillRect(478, k - 9, 27, 18);
    say(ctx, String(Math.round(Math.abs(v) / 100)).padStart(2, '0'), 503, k + 1, 17, colour, 'right');
  }
}
function headingTape(ctx, s) {
  const h = s.heading || 0,
    K = 4.7,
    mid = 224.5;
  within(ctx, 111, 440, 228, 60, () => {
    ctx.fillStyle = TAPE;
    ctx.fillRect(111, 463, 228, 35);
    for (let d = Math.ceil((h - 25) / 5) * 5; d <= h + 25; d += 5) {
      const x = mid + (d - h) * K;
      line(ctx, x, 463, x, d % 10 ? 468 : 474, W);
      if (d % 10 === 0) say(ctx, wrap(d) / 10, x, 486, d % 30 ? 15 : 19, W, 'center');
    }
    const a = turn((s.targetHdg || 0) - h) * K;
    if (!s.nav && !s.approach && Math.abs(a) < 114) path(ctx, [[mid + a, 463], [mid + a - 7, 449], [mid + a + 7, 449], [mid + a, 463]], C, 2.2);
    const x = mid + clamp(turn((s.track ?? h) - h), -23, 23) * K;
    if ((s.groundSpeed || 0) > 5) path(ctx, [[x, 463], [x + 5, 470], [x, 477], [x - 5, 470], [x, 463]], G, 2.2);
  });
  path(ctx, [[111, 498], [111, 463], [339, 463], [339, 498]], W);
  const a = turn((s.targetHdg || 0) - h) * K;
  if (!s.nav && !s.approach && Math.abs(a) >= 114) say(ctx, three(s.targetHdg), a > 0 ? 338 : 112, 452, 16, C, a > 0 ? 'right' : 'left');
  line(ctx, mid, 445, mid, 466, Y, 4);
}
/** Slats, flaps, landing gear and trim, in the lower part of the flight display. */
function surfaces(ctx, s) {
  line(ctx, 17, 503, 497, 503, W);
  line(ctx, 218, 504, 218, 670, W);
  const want = flapStep(s.flapTarget ?? s.flaps ?? 0),
    ext = clamp((s.flaps || 0) / 40, 0, 1),
    moving = Math.abs((s.flapTarget ?? 0) - (s.flaps ?? 0)) > 0.3,
    x = 86,
    y = 612;
  path(ctx, [[x - 10, y], [x - 8, y - 8], [x + 10, y - 13], [x + 38, y - 12], [x + 56, y - 3], [x + 56, y], [x - 10, y]], W, 2);
  if (want || ext > 0.01) {
    const slat = clamp((s.flaps || 0) / 8, 0, 1);
    path(ctx, [[x - 14, y - 2], [x - 14 - slat * 24, y + 3 + slat * 9]], moving ? C : G, 5);
    path(ctx, [[x + 60, y], [x + 60 + ext * 40, y + ext * 26]], moving ? C : G, 5);
    for (let i = 1; i < 6; i++) {
      const k = GATES[i] / 40;
      circle(ctx, x + 60 + k * 40, y + k * 26 + 9, 1.6, W, 1.6);
    }
    say(ctx, FLAPS[want], x + 28, y + 16, 20, moving ? C : G, 'center');
  }
  if (s.spoiler) for (let i = 0; i < 3; i++) line(ctx, x + 26 + i * 8, y - 15, x + 18 + i * 8, y - 29, G, 3);
  const gear = s.gear ?? 1;
  if (gear > 0.01)
    [-34, 0, 34].forEach((o) => {
      const gx = 112 + o,
        gy = 657,
        locked = gear > 0.99;
      path(ctx, [[gx - 13, gy - 8], [gx + 13, gy - 8], [gx, gy + 8], [gx - 13, gy - 8]], locked ? G : R, 2.2);
      if (locked) for (const k of [-5, 0, 5]) line(ctx, gx + k, gy - 8, gx + k, gy + 7 - Math.abs(k) * 1.2, G, 1.6);
    });
  const limit = FLAP_LIMIT[want];
  if (limit && !s.grounded) {
    say(ctx, 'VFE', 28, 528, 15, W);
    amount(ctx, limit, 'KT', 108, 528, 18, G);
  }
  // Take-off trim on the ground, limits and reminders in the air.
  const trim = 36 + (s.trim || 0) * 6;
  if (s.grounded) {
    say(ctx, 'T.O THS FOR', 230, 588, 15, W);
    amount(ctx, '37.5', '%', 380, 588, 18, G);
    path(ctx, [[400, 512], [452, 512], [452, 672], [400, 672]], null, 1, '#6d757d');
    rounded(ctx, 406, 520, 18, 144, 5, '#14161c', '#2c3038', 2);
    rounded(ctx, 430, 520, 15, 144, 4, '#101216', '#2c3038', 2);
    ctx.fillStyle = '#d6dadd';
    for (let i = 0; i < 6; i++) ctx.fillRect(432, 526 + i * 23 + ((trim * 5) % 23), 11, 13);
    rounded(ctx, 408, 532, 14, 62, 1, null, G, 2.2);
    const at = clamp(592 - (trim - 32) * 7, 528, 652);
    rounded(ctx, 408, at - 9, 14, 18, 1, null, W, 2);
    path(ctx, [[393, at - 6], [393, at + 6], [404, at]], null, 1, trim > 30 && trim < 44 ? G : A);
    rounded(ctx, 460, 530, 48, 22, 0, null, M, 1.6);
    say(ctx, '37.5', 484, 542, 14, M, 'center');
  } else {
    const notes = [];
    if (s.gear > 0.02) notes.push(['MAX SPD', '250/.55']);
    if (s.ice > 0.1) notes.push(['ICING', 'MIN SPD']);
    if (s.spoiler) notes.push(['SPEED BRK', 'ON']);
    notes.forEach(([a, b], i) => {
      say(ctx, a, 230, 528 + i * 26, 16, W);
      say(ctx, b, 492, 528 + i * 26, 17, C, 'right');
    });
  }
  const alert = s.warning || (s.stall ? 'STALL STALL' : s.overspeed ? 'OVERSPEED' : s.windShear ? 'W/S AHEAD' : '');
  if (alert) say(ctx, alert, 356, 648, 20, R, 'center');
}
export function drawPfd(t, s) {
  const { ctx } = t;
  if (!page(t, s)) return;
  modes(ctx, s);
  horizon(ctx, s);
  if (s.failures?.pitot) {
    say(ctx, 'SPD', 44, 260, 22, R, 'center');
    path(ctx, [[17, 395], [17, 126], [71, 126], [71, 395], [17, 395]], R);
  } else speedTape(ctx, s);
  heightTape(ctx, s);
  climbScale(ctx, s);
  headingTape(ctx, s);
  surfaces(ctx, s);
}

// ---- Navigation display ----------------------------------------------------------
const mapRange = (s) => s.wxRadar?.range || 20;
/** The route from the aircraft, as [name, miles right, miles ahead, restriction]. */
function routeAhead(s, up) {
  const { route = [], dest } = s.plan || {},
    stops = [...route, ...(dest ? [dest] : [])];
  return stops.map((p) => {
    const l = leg(s, p),
      a = (l.heading - up) * DEG,
      d = l.distance / NM;
    return { ...p, x: Math.sin(a) * d, y: Math.cos(a) * d, miles: d, dest: p === dest };
  });
}
export function drawNd(t, s) {
  const { ctx } = t;
  if (!page(t, s)) return;
  const cx = 251,
    cy = 401,
    r = 318,
    range = mapRange(s),
    k = r / range,
    h = s.heading || 0;
  // Weather beneath everything else.
  const wx = s.wxRadar,
    radar = wx?.enabled && wx.cockpit && s.electrical && s.avionics && !s.failures?.avionics;
  within(ctx, 7, 88, 490, 372, () => {
    if (radar) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.beginPath();
      ctx.arc(0, 0, r, Math.PI, 0);
      ctx.clip();
      drawReturns(ctx, s, r);
      ctx.restore();
    }
    ctx.setLineDash([9, 7]);
    for (const f of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * f, -Math.PI * 1.02, Math.PI * 0.02);
      ctx.strokeStyle = '#d9dce0';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const f of [0.5, 0.75]) for (const d of [-68, 68]) say(ctx, +(range * f).toFixed(1), cx + Math.sin(d * DEG) * r * f * 0.94, cy - Math.cos(d * DEG) * r * f * 0.94, 16, C, 'center');
    // The route: green, with the next point white.
    const stops = routeAhead(s, h),
      X = (p) => cx + p.x * k,
      Yy = (p) => cy - p.y * k;
    if (stops.length) {
      ctx.setLineDash(s.nav || s.approach ? [] : [12, 8]);
      path(ctx, [[cx, cy], ...stops.map((p) => [X(p), Yy(p)])], G, 2.4);
      ctx.setLineDash([]);
    }
    stops.forEach((p, i) => {
      const x = X(p),
        y = Yy(p);
      if (Math.hypot(x - cx, y - cy) > r * 1.4) return;
      if (p.dest) {
        // The runway, to scale in length once it is long enough to see.
        const a = (p.course - h) * DEG,
          l = Math.max(14, (p.length / NM) * k),
          [sx, sy] = [Math.sin(a), -Math.cos(a)];
        for (const o of [-4, 4]) line(ctx, x - sy * o, y + sx * o, x - sy * o + sx * l, y + sx * o + sy * l, W, 2);
        if (s.approach || !stops.some((q) => !q.dest)) {
          ctx.setLineDash([14, 8]);
          line(ctx, x, y, x - sx * 12 * k, y - sy * 12 * k, M, 1.8);
          ctx.setLineDash([]);
        }
      } else path(ctx, [[x, y - 6], [x + 6, y], [x, y + 6], [x - 6, y], [x, y - 6]], i ? G : W, 2);
      say(ctx, p.id, x + 11, y - 9, 16, i ? G : W);
      if (p.level) say(ctx, '+' + Math.round(p.level), x + 11, y + 8, 14, M);
    });
  });
  // Compass.
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2 - 50 * DEG, -Math.PI / 2 + 50 * DEG);
  ctx.strokeStyle = W;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  const on = (d, rad) => [cx + Math.sin(d * DEG) * rad, cy - Math.cos(d * DEG) * rad];
  for (let d = Math.ceil((h - 49) / 5) * 5; d <= h + 49; d += 5) {
    path(ctx, [on(d - h, r), on(d - h, r + (d % 10 ? 9 : 17))], W, 1.8);
    if (d % 10) continue;
    ctx.save();
    ctx.translate(...on(d - h, r + 29));
    ctx.rotate((d - h) * DEG);
    say(ctx, wrap(d) / 10, 0, 0, d % 30 ? 15 : 22, W, 'center');
    ctx.restore();
  }
  const bug = turn((s.targetHdg || 0) - h);
  if (!s.nav && !s.approach) {
    if (Math.abs(bug) < 49) path(ctx, [on(bug, r), on(bug - 1.5, r + 15), on(bug + 1.5, r + 15), on(bug, r)], C, 2.2);
    else {
      ctx.save();
      ctx.translate(...on(Math.sign(bug) * 46, r + 48));
      ctx.rotate(Math.sign(bug) * 46 * DEG);
      say(ctx, three(s.targetHdg), 0, 0, 16, C, 'center');
      ctx.restore();
    }
  }
  const drift = clamp(turn((s.track ?? h) - h), -45, 45),
    way = (s.groundSpeed || 0) > 5 ? drift : 0;
  if (!s.nav && !s.approach) path(ctx, [on(way, 26), on(way, r)], G, 2);
  ctx.save();
  ctx.translate(...on(way, r - 7));
  ctx.rotate(way * DEG);
  path(ctx, [[0, -7], [4.5, 0], [0, 7], [-4.5, 0], [0, -7]], G, 2.2);
  ctx.restore();
  line(ctx, cx, cy - r - 12, cx, cy - r + 14, Y, 4);
  // The aircraft.
  line(ctx, cx, cy - 19, cx, cy + 27, Y, 4);
  line(ctx, cx - 27, cy, cx + 27, cy, Y, 4);
  line(ctx, cx - 9, cy + 20, cx + 9, cy + 20, Y, 4);
  // Speeds and wind, top left.
  say(ctx, 'GS', 7, 17, 16, W);
  say(ctx, Math.round(s.groundSpeed || 0), 68, 17, 19, G, 'right');
  say(ctx, 'TAS', 78, 17, 16, W);
  const fast = (s.tas || 0) > 60;
  say(ctx, fast ? Math.round(s.tas) : '---', 146, 17, 19, G, 'right');
  const [n, e] = s.sense?.wind || [0, 0],
    kt = Math.hypot(n, e) / 0.514444,
    from = wrap(Math.atan2(-e, -n) / DEG);
  say(ctx, fast ? three(from) + '/' + String(Math.round(kt)).padStart(2, '0') : '---/---', 7, 40, 18, G);
  if (fast && kt > 2) {
    ctx.save();
    ctx.translate(20, 66);
    ctx.rotate((from + 180 - h) * DEG);
    path(ctx, [[0, 12], [0, -12]], G, 2);
    path(ctx, [[-5, -5], [0, -12], [5, -5]], G, 2);
    ctx.restore();
  }
  // The next point, top right.
  if (s.toWaypoint) {
    say(ctx, s.toWaypoint, 396, 17, 17, W, 'right');
    say(ctx, three(s.toHeading) + '°', 497, 17, 18, G, 'right');
    amount(ctx, (s.toDistance || 0) < 20 ? (s.toDistance || 0).toFixed(1) : Math.round(s.toDistance), 'NM', 474, 40, 18, G);
    if (s.groundSpeed > 60) {
      const at = clock(s, ((s.toDistance / s.groundSpeed) * 3600) || 0);
      say(ctx, at.slice(0, 5), 497, 62, 18, G, 'right');
    }
  }
  if (radar) {
    say(ctx, 'WX', 7, 444, 15, C);
    say(ctx, 'TILT ' + wx.tilt.toFixed(1), 7, 464, 14, C);
  }
  profile(ctx, s, range);
}
/** The vertical display under the map. */
function profile(ctx, s, range) {
  const x0 = 101,
    x1 = 449,
    top = 516,
    low = 648,
    alt = feetOf(s),
    span = alt > 9000 || (s.targetAlt || 0) > 9000 ? 24000 : 8000,
    base = Math.max(0, Math.round((alt - span * 0.45) / (span / 4)) * (span / 4)) - span * 0.03,
    far = range,
    Yy = (ft) => low - ((ft - base) / span) * (low - top),
    X = (nm) => x0 + (nm / far) * (x1 - x0);
  line(ctx, x0, top, x1, top, W, 1.6);
  line(ctx, x1, top, x1, low, W, 1.6);
  ctx.setLineDash([6, 5]);
  for (let i = 0; i < 5; i++) {
    if (i < 4) line(ctx, X((far * i) / 4), top, X((far * i) / 4), low, W, 1.4);
    say(ctx, +((far * i) / 4).toFixed(1), X((far * i) / 4), top - 9, 15, C, 'center');
  }
  ctx.setLineDash([]);
  line(ctx, 73, top, 73, low, W, 1.6);
  for (let i = 0; i <= 4; i++) {
    const ft = Math.round((base + span * 0.03 + (span / 4) * i) / 1000) * 1000;
    if (Yy(ft) < top - 2) continue;
    line(ctx, 73, Yy(ft), 81, Yy(ft), W, 1.6);
    if (i % 2 === 0) say(ctx, ft, 66, Yy(ft), 15, W, 'right');
  }
  within(ctx, x0, top, x1 - x0, low - top + 14, () => {
    const ground = alt - above(s);
    ctx.fillStyle = '#6b4526';
    ctx.fillRect(x0, Yy(ground), x1 - x0, 200);
    const target = s.targetAlt || 0;
    ctx.setLineDash([10, 7]);
    line(ctx, x0, Yy(target), x1, Yy(target), C, 1.8);
    ctx.setLineDash([]);
    let x = 0;
    routeAhead(s, 0).forEach((p, i, all) => {
      x += i ? Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) : p.miles;
      if (x > far) return;
      line(ctx, X(x), top, X(x), low, i ? G : W, 1.2);
      say(ctx, p.id, X(x) + 4, top + 11, 13, i ? G : W);
    });
    if (s.approach && s.plan) {
      const miles = Math.max(0, s.plan.along / NM);
      path(ctx, [[X(miles), Yy(s.plan.dest.elev / FT)], [X(miles) - 400, Yy(s.plan.dest.elev / FT + (400 / (x1 - x0)) * far * 318)]], M, 1.8);
    }
    const slope = ((fpmOf(s) / Math.max(60, s.groundSpeed || 0)) * 60);
    line(ctx, x0, Yy(alt), X(far), Yy(alt + slope * far), G, 2.2);
  });
  line(ctx, 68, clamp(Yy(alt), top, low), 86, clamp(Yy(alt), top, low), Y, 4);
}

// ---- Engine and warning display ------------------------------------------------------
const FAULTS = {
  hydraulic: ['HYD G+Y SYS PRESS LO', ['-PTU', 'AUTO', '-GEAR GRVTY', 'IF RQRD']],
  electrical: ['ELEC AC BUS FAULT', ['-GEN 1+2+3+4', 'OFF THEN ON', '-APU', 'START']],
  pitot: ['NAV AIR DATA DISAGREE', ['-AIR SPD', 'X CHECK', '-ATT & THRUST', 'USE']],
  avionics: ['DISPLAY CDS FAULT', ['-STBY INSTRUMENTS', 'USE']],
  icing: ['A-ICE WING VLV FAULT', ['-ICING CONDS', 'AVOID']],
  fuel: ['FUEL FEED PMP FAULT', ['-CROSSFEED', 'ON']],
  pressurisation: ['CAB PRESS SYS FAULT', ['-CREW OXY MASK', 'USE', '-MAX FL', '100/MEA']],
  flaps: ['F/CTL FLAPS LOCKED', ['-FLAP LEVER', 'RECYCLE']],
  gear: ['L/G GEAR NOT DOWNLOCKED', ['-L/G LEVER', 'RECYCLE']],
};
export function drawEwd(t, s) {
  const { ctx } = t;
  if (!page(t, s)) return;
  const on = s.electrical || s.battery,
    air = !s.grounded,
    limit = (s.throttle || 0) > 0.9 || s.grounded ? ['TOGA', '101.4'] : ['CLB', '92.6'];
  say(ctx, limit[0], 205, 22, 20, C, 'right');
  amount(ctx, limit[1], '%', 290, 22, 20, G);
  [75, 183, 335, 443].forEach((cx, i) => {
    const n = clamp(s.engines?.[i] || 0, 0, 1.1),
      live = on && n > 0.02,
      from = 143 * DEG,
      sweep = 217 * DEG,
      cy = 128,
      r = 44,
      at = (k, rad) => [cx + Math.cos(from + sweep * k) * rad, cy + Math.sin(from + sweep * k) * rad];
    // Thrust.
    ctx.beginPath();
    ctx.arc(cx, cy, r, from, from + sweep);
    ctx.strokeStyle = W;
    ctx.lineWidth = 2;
    ctx.stroke();
    for (const [k, l] of [[0.09, '0'], [0.5, '5'], [0.92, '10']]) {
      path(ctx, [at(k, r), at(k, r - 6)], W, 2);
      say(ctx, l, ...at(k, r - 14), 12, W, 'center');
    }
    const thrust = 0.09 + 0.83 * clamp(n ** 2.2, 0, 1.08),
      lever = 0.09 + 0.83 * clamp(s.reverse ? 0.3 : 0.05 + 0.95 * (s.throttle || 0), 0, 1);
    path(ctx, [at(0.98, r + 1), at(0.98, r + 9)], A, 3.4);
    if (s.engineRunning?.[i]) circle(ctx, ...at(lever, r + 7), 4.4, C, 2.2);
    if (live) path(ctx, [[cx, cy], at(thrust, r + 5)], G, 3.2);
    if (s.reverse && (i === 1 || i === 2)) say(ctx, 'REV', cx - 4, cy - 14, 15, G, 'center');
    // Fan speed.
    rounded(ctx, cx - 12, cy + 20, 58, 23, 0, null, '#6c7282', 1.6);
    say(ctx, live ? (n * 100).toFixed(1) : on ? '0.0' : 'XX', cx + 43, cy + 32, 17, live || on ? G : A, 'right');
    // Exhaust temperature.
    const ey = 232,
      egt = n > 0.04 ? 380 + 480 * n ** 1.4 : s.outsideTemp ?? 15,
      a = Math.PI * (1 + clamp(egt / 1000, 0, 1));
    ctx.beginPath();
    ctx.arc(cx, ey, 44, Math.PI, 0);
    ctx.strokeStyle = W;
    ctx.lineWidth = 2;
    ctx.stroke();
    path(ctx, [[cx + Math.cos(Math.PI * 1.9) * 40, ey + Math.sin(Math.PI * 1.9) * 40], [cx + Math.cos(Math.PI * 1.9) * 51, ey + Math.sin(Math.PI * 1.9) * 51]], A, 3);
    path(ctx, [[cx + Math.cos(a) * 24, ey + Math.sin(a) * 24], [cx + Math.cos(a) * 48, ey + Math.sin(a) * 48]], G, 3.2);
    say(ctx, Math.round(egt), cx, ey - 3, 18, G, 'center');
    if (s.failures?.['engineFire' + (i + 1)]) say(ctx, 'FIRE', cx, cy - 57, 15, R, 'center');
    else if (s.engineStarting?.[i]) say(ctx, 'START', cx, cy - 57, 13, G, 'center');
  });
  for (const [label, unit, y] of [['THR', '%', 104], ['N1', '%', 154], ['EGT', '°C', 212]]) {
    say(ctx, label, 259, y, 17, W, 'center');
    say(ctx, unit, 259, y + 17, 13, C, 'center');
  }
  line(ctx, 14, 254, 498, 254, W, 2.4);

  // Failures with their first actions, or the reminders for this phase of flight.
  let y = 274;
  const warn = [];
  if (s.warning && s.warning !== 'STALL') warn.push([s.warning, R]);
  if (s.stall) warn.push(['STALL', R]);
  if (s.overspeed) warn.push(['OVERSPEED', R]);
  for (const [name, bad] of Object.entries(s.failures || {})) {
    if (!bad) continue;
    const engine = /^engine(Fire)?(\d)$/.exec(name);
    if (engine) warn.push([`ENG ${engine[2]} ${engine[1] ? 'FIRE' : 'FAIL'}`, engine[1] ? R : A, ['-THR LEVER ' + engine[2], 'IDLE', '-ENG MASTER ' + engine[2], 'OFF']]);
    else warn.push([FAULTS[name]?.[0] ?? name.toUpperCase() + ' FAULT', A, FAULTS[name]?.[1]]);
  }
  const memo = [];
  const put = (cond, value, colour = G) => cond && memo.push([value, colour]);
  put(!air && s.brake, 'PARK BRK ON');
  put(s.apu && s.apuRpm < 0.85, 'APU START');
  put(s.apuRpm > 0.85, 'APU AVAIL');
  put(s.seatBelts, 'SEAT BELTS');
  put(s.spoiler, air ? 'SPEED BRK' : 'GND SPLRS');
  put(s.autobrake, 'AUTO BRK HI');
  put(s.antiIce, 'ENG A-ICE');
  put(s.crossfeed, 'FUEL X FEED');
  put(s.transferLeft || s.transferRight, 'MAN XFR');
  put(s.landingLights && air, 'LDG LT');
  put(s.greenPump, 'GREEN ELEC PMP');
  put(s.yellowPump, 'YELLOW ELEC PMP');
  put(!s.strobes && air, 'STROBE LT OFF', A);
  if (warn.length) {
    for (const [title, colour, steps = []] of warn.slice(0, 3)) {
      say(ctx, title, 16, y, 18, colour);
      y += 24;
      for (let i = 0; i < steps.length; i += 2) {
        const [what, how] = [steps[i], steps[i + 1]],
          dots = Math.max(2, 30 - what.length - how.length);
        say(ctx, ' ' + what + '.'.repeat(dots) + how, 16, y, 16, C);
        y += 22;
      }
      y += 5;
    }
  } else if (!air || above(s) < 2000) {
    // The checks before take-off and landing, ticked as they are met.
    const landing = air && s.gear > 0.5,
      list = landing
        ? [['LDG', 'L/G', s.gear > 0.99, 'DOWN'], ['', 'SEAT BELTS', s.seatBelts, 'ON'], ['', 'GND SPLRs', true, 'ARM'], ['', 'FLAPS', s.flaps > 28, 'LDG']]
        : !air
          ? [['T.O', 'SEAT BELTS', s.seatBelts, 'ON'], ['', 'GND SPLRs', true, 'ARM'], ['', 'FLAPS', s.flapTarget > 5 && s.flapTarget < 32, 'T.O'], ['', 'AUTO BRK', s.autobrake, 'RTO'], ['', 'T.O CONFIG', !s.brake, 'TEST']]
          : [];
    list.forEach(([title, item, done, need]) => {
      if (title) say(ctx, title, 16, y, 17, W);
      if (done) say(ctx, item + ' ' + (item === 'L/G' ? 'DN' : item === 'T.O CONFIG' ? 'NORM' : need), 58, y, 16, G);
      else {
        say(ctx, item + '.'.repeat(Math.max(2, 14 - item.length)), 58, y, 16, W);
        say(ctx, need, 58 + 14 * 10, y, 16, C);
      }
      y += 24;
    });
  }
  const my = warn.length ? Math.max(y + 4, 430) : 274;
  line(ctx, 262, my - 12, 262, my + Math.max(1, memo.length) * 23 - 8, W, 1.8);
  memo.slice(0, 9).forEach(([value, colour], i) => say(ctx, value, 272, my + i * 23, 17, colour));
  if (Object.values(s.failures || {}).filter(Boolean).length > 3) path(ctx, [[256, 656], [256, 672], [250, 666], [256, 672], [262, 666]], G, 2.4);
}

// ---- System display --------------------------------------------------------------------
/** UTC from the flight deck's clock, `ahead` seconds from now. */
let utcHours = 0;
export const setUtc = (h) => (utcHours = h || 0);
// The chart turns dark at dusk. It waits a little either side, so it does not flicker.
let dark = false;
export const setDaylight = (d) => (dark = d < (dark ? 0.4 : 0.25));
function clock(s, ahead = 0) {
  const at = ((((utcHours * 3600 + ahead) % 86400) + 86400) % 86400) | 0;
  return [at / 3600, (at / 60) % 60, at % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');
}
const title = (ctx, value, x, y = 18) => {
  say(ctx, value, x, y, 21, W);
  line(ctx, x, y + 12, x + ctx.measureText(value).width, y + 12, W, 1.8);
};
const good = (ok) => (ok ? G : A);
function pump(ctx, x, y, on, faulty) {
  rounded(ctx, x - 11, y - 11, 22, 22, 0, null, faulty || !on ? A : G, 2);
  if (on) line(ctx, x, y - 11, x, y + 11, G, 2);
  else line(ctx, x - 7, y, x + 7, y, A, 2);
}
const SYSTEM = {
  door(ctx, s) {
    title(ctx, 'DOOR', 8);
    title(ctx, 'OXYGEN', 394);
    line(ctx, 366, 6, 366, 434, W, 1.8);
    for (const [l, v, y] of [['CKPT', 1829, 80], ['CABIN', 1854, 160]]) {
      say(ctx, l, 372, y, 15, W);
      amount(ctx, v, 'PSI', 476, y, 17, G);
    }
    const cx = 190, half = 67;
    for (const k of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + k * 38, 77);
      ctx.quadraticCurveTo(cx + k * half, 108, cx + k * half, 146);
      ctx.lineTo(cx + k * half, 418);
      ctx.lineTo(cx + k * (half - 5), 434);
      ctx.strokeStyle = W;
      ctx.lineWidth = 2;
      ctx.stroke();
      line(ctx, cx + k * half, 250, cx + k * 141, 266, W, 2);
      path(ctx, [[cx + k * 3, 54], [cx + k * 22, 68], [cx + k * 22, 80], [cx + k * 3, 66]], null, 1, TAPE);
      path(ctx, [[cx + k * 25, 73], [cx + k * 36, 90], [cx + k * 25, 90], [cx + k * 25, 73]], G, 2);
    }
    path(ctx, [[cx - 12, 124], [cx + 12, 124], [cx + 30, 152], [cx + 30, 422], [cx - 30, 422], [cx - 30, 152]], W, 1.4, TAPE);
    say(ctx, 'MAIN', cx, 106, 15, W, 'center');
    say(ctx, 'UPPER', cx, 143, 15, W, 'center');
    const door = (x, y, n) => {
      rounded(ctx, x - 6, y - 9, 12, 18, 3, null, G, 1.8);
      say(ctx, n, x, y + 1, 13, G, 'center');
    };
    for (const k of [-1, 1]) {
      [143, 217, 274, 323, 417].forEach((y, i) => door(cx + k * 60, y, i + 1));
      [240, 299, 375].forEach((y, i) => door(cx + k * 23, y, i + 1));
    }
    for (const [x, y, w, h] of [[cx + 49, 167, 16, 29], [cx + 49, 340, 16, 27], [cx + 49, 389, 16, 16], [cx - 40, 111, 17, 13]]) {
      rounded(ctx, x, y, w, h, 2, null, G, 1.8);
      rounded(ctx, x + 3, y + 3, w - 6, h - 6, 1, null, G, 1.2);
    }
  },
  wheel(ctx, s) {
    title(ctx, 'WHEEL', 8);
    const hot = Math.round(60 + (s.brakeHeat || 0) * 300),
      down = s.gear > 0.99,
      wheel = (x, y, temp) => {
        rounded(ctx, x - 11, y - 15, 22, 30, 5, null, W, 1.8);
        if (temp) say(ctx, temp, x, y + 25, 13, G, 'center');
      },
      doors = (x, y, w) => line(ctx, x - w, y, x + w, y, s.gear > 0.01 && !down ? A : G, 3);
    doors(256, 56, 22);
    wheel(243, 86);
    wheel(269, 86);
    for (const k of [-1, 1]) {
      const wing = 256 + k * 174,
        body = 256 + k * 66;
      doors(wing, 150, 30);
      doors(body, 190, 30);
      for (const [x, y, rows] of [[wing, 180, 2], [body, 222, 3]])
        for (let j = 0; j < rows; j++) for (const o of [-20, 20]) wheel(x + o, y + j * 50, hot + ((j * 7 + (o > 0 ? 4 : 0)) % 11));
      say(ctx, k < 0 ? 'WLG L' : 'WLG R', wing, 132, 13, W, 'center');
      say(ctx, k < 0 ? 'BLG L' : 'BLG R', body, 172, 13, W, 'center');
    }
    say(ctx, '°C', 256, 246, 14, C, 'center');
    say(ctx, 'STEERING', 256, 120, 14, W, 'center');
    say(ctx, 'BRK ' + (s.brake ? 'PARK' : 'NORM'), 256, 394, 16, G, 'center');
    say(ctx, 'ANTI SKID', 256, 418, 14, G, 'center');
  },
  engine(ctx, s) {
    title(ctx, 'ENGINE', 8);
    [96, 196, 316, 416].forEach((x, i) => {
      const n = s.engines?.[i] || 0;
      const row = (y, v, unit = '') => say(ctx, v + unit, x, y, 17, n > 0.05 || y < 60 ? G : W, 'center');
      row(66, (n > 0.05 ? 58 + n * 40 : 0).toFixed(1));
      row(104, (n > 0.05 ? 56 + n * 42 : 0).toFixed(1));
      row(148, Math.round((s.fuelFlow || 0) / 4 / 20) * 20);
      row(192, (17.5 - i * 0.3).toFixed(1));
      row(236, Math.round(n > 0.05 ? 70 + n * 45 : 12));
      row(280, Math.round(n > 0.05 ? 88 + n * 45 : 14));
      row(324, (n * 0.6).toFixed(1));
      row(362, (n * 0.7).toFixed(1));
      if (s.engineStarting?.[i]) say(ctx, 'IGN A', x, 402, 15, G, 'center');
    });
    [['N2', '%'], ['N3', '%'], ['FF', 'KG/H'], ['OIL', 'QT'], ['PRESS', 'PSI'], ['TEMP', '°C'], ['VIB N1', ''], ['N2', '']].forEach(([l, u], i) => {
      const y = [66, 104, 148, 192, 236, 280, 324, 362][i];
      say(ctx, l, 256, y - (u ? 8 : 0), 13, W, 'center');
      if (u) say(ctx, u, 256, y + 8, 12, C, 'center');
    });
  },
  cruise(ctx, s) {
    title(ctx, 'CRUISE', 8);
    say(ctx, 'FUEL', 24, 58, 16, W);
    say(ctx, 'FF', 60, 92, 15, W);
    amount(ctx, Math.round((s.fuelFlow || 0) / 60), 'KG/MIN', 200, 92, 19, G);
    say(ctx, 'FOB', 60, 122, 15, W);
    amount(ctx, Math.round((s.fuel || 0) / 100) * 100, 'KG', 200, 122, 19, G);
    line(ctx, 14, 152, 498, 152, W, 1.4);
    say(ctx, 'AIR', 24, 174, 16, W);
    say(ctx, 'DELTA P', 60, 206, 15, W);
    amount(ctx, clamp((feetOf(s) - (s.cabinAltitude || 0)) * 0.00024, 0, 8.6).toFixed(1), 'PSI', 200, 206, 19, G);
    say(ctx, 'CAB V/S', 60, 238, 15, W);
    amount(ctx, Math.round((fpmOf(s) * 0.12) / 50) * 50, 'FT/MIN', 200, 238, 19, G);
    say(ctx, 'CAB ALT', 60, 270, 15, W);
    amount(ctx, Math.round((s.cabinAltitude || 0) / 50) * 50, 'FT', 200, 270, 19, (s.cabinAltitude || 0) > 9600 ? R : G);
    const x = 366;
    path(ctx, [[x - 30, 180], [x + 34, 180], [x + 62, 232], [x + 62, 392], [x - 62, 392], [x - 62, 232], [x - 30, 180]], W, 1.8);
    line(ctx, x - 62, 300, x + 62, 300, W, 1.4);
    [['CKPT', 22, 212], ['UPPER', 23, 260], ['MAIN', 23, 326], ['CARGO', 15, 368]].forEach(([l, v, y]) => {
      say(ctx, l, x - 52, y, 13, W);
      say(ctx, v, x + 42, y, 17, G, 'right');
    });
    say(ctx, '°C', x + 80, 190, 14, C);
  },
  fuel(ctx, s) {
    title(ctx, 'FUEL', 8);
    say(ctx, 'FOB', 330, 20, 16, W);
    amount(ctx, Math.round((s.fuel || 0) / 100) * 100, 'KG', 466, 20, 19, G);
    const L = s.fuelLeft ?? 0,
      Rr = s.fuelRight ?? 0,
      kg = (v) => Math.round(v / 100) * 100;
    // Outline of the wing seen from above, with its tanks.
    for (const k of [-1, 1]) {
      const X = (d) => 256 + k * d,
        side = k < 0 ? L : Rr;
      path(ctx, [[X(12), 176], [X(110), 200], [X(236), 262], [X(240), 300], [X(110), 300], [X(12), 318], [X(12), 176]], W, 1.8);
      for (const d of [72, 140, 200]) line(ctx, X(d), 191 + (d - 72) * 0.42, X(d), 306, W, 1.4);
      [[40, 0.4], [106, 0.3], [170, 0.24], [219, 0.06]].forEach(([d, share], i) => say(ctx, kg(side * share), X(d), 270 - (i > 2 ? 0 : 8), i > 2 ? 12 : 14, G, 'center'));
      for (const [i, d] of [[k < 0 ? 1 : 2, 44], [k < 0 ? 0 : 3, 118]]) {
        const on = s.engineRunning?.[i];
        line(ctx, X(d), 90, X(d), 176 + d * 0.22, on ? G : W, 2);
        pump(ctx, X(d), 152, s.pump, s.failures?.fuel);
        circle(ctx, X(d), 108, 11, on ? G : A, 2);
        line(ctx, X(d) - (on ? 0 : 11), 108 - (on ? 11 : 0), X(d) + (on ? 0 : 11), 108 + (on ? 11 : 0), on ? G : A, 2);
        say(ctx, i + 1, X(d), 76, 18, on ? W : A, 'center');
      }
    }
    line(ctx, 138, 130, 374, 130, s.crossfeed ? G : '#565b6c', 2);
    circle(ctx, 256, 130, 11, s.crossfeed ? G : W, 2, BACK);
    line(ctx, s.crossfeed ? 245 : 256, s.crossfeed ? 130 : 119, s.crossfeed ? 267 : 256, s.crossfeed ? 130 : 141, s.crossfeed ? G : W, 2);
    if (s.transferLeft || s.transferRight) {
      const d = s.transferLeft ? -1 : 1;
      path(ctx, [[256 - d * 40, 336], [256 + d * 40, 336], [256 + d * 30, 329], [256 + d * 40, 336], [256 + d * 30, 343]], G, 2.4);
    }
    rounded(ctx, 206, 356, 100, 44, 4, null, W, 1.8);
    say(ctx, 'TRIM', 256, 368, 12, W, 'center');
    say(ctx, 0, 256, 387, 15, G, 'center');
    say(ctx, 'APU', 24, 420, 15, W);
    say(ctx, s.apu ? 'OPEN' : 'SHUT', 70, 420, 15, s.apu ? G : W);
  },
  hyd(ctx, s) {
    title(ctx, 'HYD', 8);
    for (const [x, name, p, engines, elec] of [[140, 'GREEN', s.greenPressure, [1, 2], s.greenPump], [372, 'YELLOW', s.yellowPressure, [3, 4], s.yellowPump]]) {
      const ok = (p || 0) > 0.58;
      rounded(ctx, x - 52, 60, 104, 30, 0, null, good(ok), 2);
      say(ctx, name, x, 76, 19, good(ok), 'center');
      say(ctx, Math.round(((p || 0) * 5000) / 100) * 100, x, 114, 21, good(ok), 'center');
      say(ctx, 'PSI', x, 136, 13, C, 'center');
      line(ctx, x, 150, x, 196, good(ok), 2);
      line(ctx, x - 64, 196, x + 64, 196, good(ok), 2);
      engines.forEach((n, i) => {
        const ex = x + (i ? 64 : -64);
        for (const o of [-16, 16]) {
          line(ctx, ex + o, 196, ex + o, 290, good(ok), 2);
          pump(ctx, ex + o, 244, s.hyd && s.engineRunning?.[n - 1], s.failures?.hydraulic);
        }
        say(ctx, n, ex, 268, 19, s.engineRunning?.[n - 1] ? W : A, 'center');
      });
      say(ctx, 'ELEC', x, 224, 13, elec ? G : W, 'center');
      rounded(ctx, x - 14, 306, 28, 84, 0, null, W, 1.8);
      ctx.fillStyle = G;
      ctx.fillRect(x - 11, 330, 22, 57);
    }
  },
  elec(ctx, s) {
    title(ctx, 'ELEC AC', 8);
    const x = [80, 196, 316, 432],
      live = Boolean(s.electrical);
    x.forEach((cx, i) => {
      const run = s.engineRunning?.[i] && s.alternator;
      rounded(ctx, cx - 40, 110, 80, 26, 0, TAPE, null);
      say(ctx, 'AC ' + (i + 1), cx, 124, 18, good(live), 'center');
      line(ctx, cx, 136, cx, 216, run ? G : '#565b6c', 2);
      rounded(ctx, cx - 38, 216, 76, 92, 0, null, W, 1.6);
      say(ctx, 'GEN ' + (i + 1), cx, 232, 14, run ? W : A, 'center');
      amount(ctx, run ? 42 + i : 0, '%', cx + 8, 256, 16, good(run));
      amount(ctx, run ? 115 : 0, 'V', cx + 8, 276, 16, good(run));
      amount(ctx, run ? 402 : 0, 'HZ', cx + 8, 296, 16, good(run));
      if (i) line(ctx, x[i - 1] + 40, 123, cx - 40, 123, live ? G : A, 2);
    });
    rounded(ctx, 206, 40, 100, 26, 0, TAPE, null);
    say(ctx, 'AC ESS', 256, 54, 17, good(live), 'center');
    line(ctx, 256, 66, 256, 123, good(live), 2);
    const apu = s.apuRpm > 0.85;
    rounded(ctx, 206, 336, 100, 60, 0, null, W, 1.6);
    say(ctx, 'APU GEN', 256, 352, 14, apu ? W : '#9aa0ae', 'center');
    say(ctx, apu ? '115 V' : 'OFF', 256, 378, 16, apu ? G : W, 'center');
    say(ctx, 'BAT', 60, 356, 14, W, 'center');
    amount(ctx, (23.5 + 4.6 * clamp(s.batteryCharge ?? 0, 0, 1)).toFixed(1), 'V', 78, 380, 17, good(s.battery));
  },
  press(ctx, s) {
    title(ctx, 'CAB PRESS', 8);
    const alt = s.cabinAltitude || 0,
      dp = clamp((feetOf(s) - alt) * 0.00024, 0, 8.6);
    for (const [cx, name, unit, v, k] of [[92, 'DELTA P', 'PSI', dp.toFixed(1), dp / 10], [256, 'CAB ALT', 'FT', Math.round(alt / 50) * 50, alt / 12500], [420, 'CAB V/S', 'FT/MIN', Math.round((fpmOf(s) * 0.12) / 50) * 50, 0.5 + clamp(fpmOf(s) * 0.12, -2000, 2000) / 5000]]) {
      ctx.beginPath();
      ctx.arc(cx, 130, 48, Math.PI * 0.85, Math.PI * 2.0);
      ctx.strokeStyle = W;
      ctx.lineWidth = 2;
      ctx.stroke();
      const a = Math.PI * (0.85 + 1.15 * clamp(k, 0, 1));
      path(ctx, [[cx, 130], [cx + Math.cos(a) * 46, 130 + Math.sin(a) * 46]], G, 3);
      say(ctx, name, cx, 56, 16, W, 'center');
      say(ctx, unit, cx, 74, 12, C, 'center');
      say(ctx, v, cx + 26, 156, 20, name === 'CAB ALT' && alt > 9600 ? R : G, 'center');
    }
    path(ctx, [[60, 330], [90, 270], [420, 270], [470, 300], [470, 350], [430, 372], [90, 372], [60, 330]], W, 1.8);
    say(ctx, 'AUTO CTL', 256, 292, 15, G, 'center');
    [150, 210, 310, 370].forEach((x, i) => {
      circle(ctx, x, 348, 13, G, 2);
      line(ctx, x, 348, x - 11, 340 - (s.grounded ? 6 : 0), G, 2.4);
      say(ctx, i + 1, x, 322, 13, W, 'center');
    });
    [[110, 1], [404, 2]].forEach(([x, n]) => say(ctx, 'PACK ' + n, x, 412, 16, good(s.bleed), 'center'));
  },
};
/** The page the real system display would bring up by itself at this moment. */
export function systemPage(s) {
  const f = s.failures || {};
  if (f.fuel || (s.fuel || 0) < 6000 || s.crossfeed || s.transferLeft || s.transferRight) return 'fuel';
  if (f.hydraulic) return 'hyd';
  if (f.electrical) return 'elec';
  if (f.pressurisation) return 'press';
  if (s.engineStarting?.some(Boolean) || (s.grounded && (s.throttle || 0) > 0.6) || (!s.grounded && above(s) < 1500 && s.vs > 1)) return 'engine';
  if (s.grounded) return s.engineRunning?.some(Boolean) ? 'wheel' : 'door';
  return s.gear > 0.02 ? 'wheel' : 'cruise';
}
export function drawSd(t, s) {
  const { ctx } = t;
  if (!page(t, s)) return;
  SYSTEM[systemPage(s)](ctx, s);
  // The strip of permanent data.
  line(ctx, 8, 441, 497, 441, W, 2.4);
  line(ctx, 8, 505, 497, 505, W, 2.4);
  line(ctx, 171, 441, 171, 505, W, 2.4);
  line(ctx, 337, 441, 337, 505, W, 2.4);
  const sat = Math.round(s.outsideTemp ?? 15),
    tat = Math.round((sat + 273) * (1 + 0.2 * (s.mach || 0) ** 2) - 273),
    signed = (v) => (v > 0 ? '+' : '') + v;
  say(ctx, 'TAT', 28, 457, 16, W);
  amount(ctx, signed(tat), '°C', 118, 457, 18, G);
  say(ctx, 'SAT', 28, 478, 16, W);
  amount(ctx, signed(sat), '°C', 118, 478, 18, G);
  say(ctx, clock(s), 180, 474, 19, G);
  say(ctx, 'GPS', 300, 475, 13, G);
  say(ctx, 'GW', 346, 455, 15, W);
  amount(ctx, Math.round((s.mass || 0) / 100) * 100, 'KG', 466, 455, 17, G);
  say(ctx, 'GWCG', 346, 474, 15, W);
  amount(ctx, '37.5', '%', 466, 474, 17, G);
  say(ctx, 'FOB', 346, 493, 15, W);
  amount(ctx, Math.round((s.fuel || 0) / 100) * 100, 'KG', 466, 493, 17, G);
  // The mailbox for air traffic control messages.
  line(ctx, 72, 508, 72, 676, W, 1.4);
  line(ctx, 402, 508, 402, 676, W, 1.4);
  line(ctx, 72, 654, 402, 654, W, 1.4);
  line(ctx, 237, 654, 237, 676, W, 1.4);
  for (const [l, x, y, w] of [['RECALL', 6, 640, 65], ['CLOSE', 404, 508, 94], ['PRINT', 404, 640, 94]]) {
    rounded(ctx, x, y, w, 33, 0, '#26272c', '#8d9197', 1.6);
    say(ctx, l, x + w - 5, y + 17, 16, W, 'right');
  }
}

// ---- Multi-function display: the flight management pages ---------------------------------
function frame(ctx, side, name) {
  rounded(ctx, 8, 6, 122, 28, 0, null, '#a9adb3', 1.8);
  say(ctx, 'FMS ' + side, 14, 21, 18, C);
  const arrow = (x, y) => path(ctx, [[x - 5, y - 5], [x + 5, y - 5], [x, y + 6]], null, 1, W);
  rounded(ctx, 114, 7, 15, 26, 0, '#2c2d33');
  arrow(121.5, 21);
  say(ctx, 'ALT380', 490, 21, 16, W, 'right');
  ['ACTIVE', 'POSITION', 'SEC INDEX', 'DATA'].forEach((l, i) => {
    rounded(ctx, 8 + i * 123.5, 36, 121, 32, 0, '#232429', '#a9adb3', 1.8);
    say(ctx, l, 58 + i * 123.5, 53, 16, W, 'center');
    arrow(118 + i * 123.5, 52);
  });
  ctx.fillStyle = '#5d6078';
  ctx.fillRect(7, 70, 492, 22);
  say(ctx, name, 11, 82, 17, '#0a0a10');
}
const button = (ctx, l, x, y, w, h = 34, colour = W) => {
  rounded(ctx, x, y, w, h, 0, '#232429', '#a9adb3', 1.8);
  l.split('\n').forEach((v, i, all) => say(ctx, v, x + w / 2, y + h / 2 + 1 + (i - (all.length - 1) / 2) * 15, 15, colour, 'center'));
};
export function drawFlightPlan(t, s) {
  const { ctx } = t;
  if (!page(t, s)) return;
  frame(ctx, 1, 'ACTIVE/F-PLN');
  [['FROM', 24, 'left'], ['TIME', 172, 'center'], ['SPD', 236, 'center'], ['ALT', 304, 'center'], ['TRK', 380, 'center'], ['DIST', 434, 'center'], ['FPA', 480, 'center']].forEach(([l, x, a]) => say(ctx, l, x, 108, 14, W, a));
  line(ctx, 8, 120, 498, 120, '#8d9197', 1.4);
  const stops = routeAhead(s, 0),
    gs = Math.max(s.grounded ? 250 : 120, s.groundSpeed || 0);
  const level = (v) => (v == null ? '---' : v > 18000 ? 'FL' + Math.round(v / 100) : Math.round(v));
  const rows = [['PPOS', clock(s).slice(0, 5), Math.round(s.ias || 0) || '---', level(feetOf(s)), '', '', '']];
  let run = 0;
  stops.forEach((p, i) => {
    const from = i ? stops[i - 1] : s,
      l = leg(from, p),
      d = l.distance / NM;
    run += d;
    rows.push([p.id, clock(s, (run / gs) * 3600).slice(0, 5), p.speed || (p.dest ? 138 : '"'), p.dest ? Math.round(p.elev / FT) : level(p.level ?? s.targetAlt), heading3(l.heading) + '°', d < 100 ? d.toFixed(d < 10 ? 1 : 0) : Math.round(d), p.dest ? '-3.0' : '']);
  });
  const shown = rows.slice(0, 11);
  shown.forEach((r, i) => {
    const y = 144 + i * 40,
      colour = i === 0 ? G : i === 1 ? W : G;
    if (i) {
      say(ctx, r[4], 380, y - 20, 14, W, 'center');
      say(ctx, r[5], 434, y - 20, 15, G, 'center');
      say(ctx, r[6], 480, y - 20, 14, W, 'center');
      line(ctx, 356, y - 34, 356, y - 6, '#7d8399', 1.4);
    }
    say(ctx, r[0], 24, y, 18, colour);
    say(ctx, r[1], 172, y, 17, colour, 'center');
    say(ctx, r[2], 236, y, 17, colour, 'center');
    say(ctx, r[3], 304, y, 17, colour, 'center');
    circle(ctx, 356, y, 4, colour, 1.8);
  });
  if (rows.length < 11) say(ctx, '------END OF F-PLN------', 256, 148 + rows.length * 40, 16, W, 'center');
  line(ctx, 8, 584, 498, 584, '#8d9197', 1.4);
  const last = rows.at(-1),
    burn = ((s.fuelFlow || 0) / gs) * run;
  button(ctx, 'DEST', 8, 592, 62, 30);
  say(ctx, last[0], 80, 608, 18, G);
  say(ctx, last[1], 232, 608, 17, G, 'center');
  amount(ctx, (Math.max(0, (s.fuel || 0) - burn) / 1000).toFixed(1), 'T', 344, 608, 17, G);
  amount(ctx, Math.round(run), 'NM', 440, 608, 17, G);
  button(ctx, 'INIT', 8, 640, 84);
  button(ctx, 'F-PLN INFO', 176, 640, 140);
  button(ctx, 'DIR TO', 410, 640, 88);
}
export function drawPerf(t, s) {
  const { ctx } = t;
  if (!page(t, s)) return;
  const phase = s.grounded ? 0 : s.approach || s.gear > 0.02 ? 4 : s.vs > 2.5 ? 1 : s.vs < -2.5 ? 3 : 2;
  frame(ctx, 2, 'ACTIVE/PERF');
  say(ctx, 'CRZ', 24, 116, 15, W);
  rounded(ctx, 64, 103, 84, 25, 0, null, '#a9adb3', 1.6);
  say(ctx, 'FL' + String(Math.round((s.targetAlt || 0) / 100)).padStart(3, '0'), 142, 117, 17, C, 'right');
  say(ctx, 'OPT', 200, 116, 15, W);
  say(ctx, 'FL380', 238, 117, 17, G);
  say(ctx, 'REC MAX', 330, 116, 15, W);
  say(ctx, 'FL410', 412, 117, 17, G);
  ['T.O', 'CLB', 'CRZ', 'DES', 'APPR', 'GA'].forEach((l, i) => {
    const x = 8 + i * 82;
    path(ctx, [[x, 168], [x + 8, 144], [x + 74, 144], [x + 82, 168]], '#cfd3d8', 1.8, i === phase ? BACK : '#232429');
    say(ctx, l, x + 41, 157, 15, i === phase ? W : '#a5a9b2', 'center');
  });
  path(ctx, [[8 + phase * 82, 168], [8, 168], [8, 576], [498, 576], [498, 168], [90 + phase * 82, 168]], '#cfd3d8', 1.8);
  const field = (l, v, unit, x, y, colour = C) => {
    say(ctx, l, x, y, 15, W);
    rounded(ctx, x + 88, y - 14, 90, 27, 0, null, '#a9adb3', 1.6);
    say(ctx, v, x + 150, y + 1, 18, colour, 'right');
    say(ctx, unit, x + 153, y + 1, 12, C);
  };
  const low = Math.round(s.sense?.slowest || 0);
  if (phase === 0) {
    field('V1', 143, 'KT', 24, 200);
    field('VR', 150, 'KT', 24, 236);
    field('V2', 156, 'KT', 24, 272);
    for (const [l, v, y] of [['F', low + 6, 200], ['S', low + 28, 236], ['O', low + 60, 272]]) {
      say(ctx, l, 300, y, 16, W);
      amount(ctx, v, 'KT', 390, y, 18, G);
    }
    field('FLAPS', FLAPS[flapStep(s.flapTarget || 0)], '', 24, 330);
    field('THS FOR', '37.5', '%', 262, 330);
    field('THR RED', 1500, 'FT', 24, 372);
    field('ACCEL', 1500, 'FT', 262, 372);
    field('TRANS', 18000, 'FT', 24, 414);
  } else if (phase === 4) {
    say(ctx, s.plan?.dest?.id || '----', 24, 198, 20, G);
    say(ctx, 'LDG CONF', 280, 198, 15, W);
    say(ctx, FLAPS[flapStep(s.flaps || 0)], 400, 198, 18, C);
    const [n, e] = s.sense?.wind || [0, 0];
    field('MAG WIND', three(Math.atan2(-e, -n) / DEG), '°', 24, 240);
    field('', Math.round(Math.hypot(n, e) / 0.514), 'KT', 214, 240);
    field('OAT', Math.round(s.outsideTemp ?? 15), '°C', 24, 282);
    field('QNH', 1013, 'HPA', 24, 324);
    field('BARO', 200, 'FT', 262, 324);
    field('VAPP', Math.round(Math.max(low * 1.05, 138)), 'KT', 24, 380, G);
    field('VLS', low, 'KT', 262, 380, G);
  } else {
    say(ctx, 'MODE', 24, 200, 15, W);
    say(ctx, s.speedManaged ? 'ECON' : 'SELECTED', 88, 200, 18, G);
    say(ctx, 'CI', 24, 240, 15, W);
    rounded(ctx, 88, 226, 62, 27, 0, null, '#a9adb3', 1.6);
    say(ctx, 85, 144, 241, 18, C, 'right');
    say(ctx, 'SPD', 180, 290, 15, W, 'center');
    say(ctx, 'MACH', 290, 290, 15, W, 'center');
    say(ctx, 'MANAGED', 24, 320, 15, W);
    say(ctx, Math.round(s.targetSpeed || 0), 180, 320, 18, G, 'center');
    say(ctx, '.85', 290, 320, 18, G, 'center');
    say(ctx, 'DEST', 24, 400, 15, W);
    say(ctx, s.plan?.dest?.id || '----', 88, 400, 18, G);
    amount(ctx, Math.round((s.fuel || 0) / 1000), 'T', 440, 400, 18, G);
  }
  button(ctx, 'CPNY T.O\nREQUEST', 372, 520, 118, 44);
  button(ctx, 'RETURN', 8, 640, 96);
  button(ctx, 'POS MONITOR', 356, 640, 142);
}

// ---- Onboard information terminal: a chart of the route ----------------------------------
export function drawTerminal(t, s) {
  const { ctx } = t,
    [w, h] = [512, 384];
  if (!page(t, s, [w, h])) return;
  const [paper, grid, ink, print] = dark ? ['#12161d', '#29313d', '#b9c3d0', '#cfd8e2'] : ['#e7e6de', '#cfcdc2', '#23262d', '#15171c'];
  ctx.fillStyle = '#20304a';
  ctx.fillRect(0, 0, w, 24);
  say(ctx, 'FLT OPS', 8, 13, 13, W);
  say(ctx, clock(s).slice(0, 5), w - 8, 13, 13, W, 'right');
  ctx.fillStyle = '#34486a';
  ctx.fillRect(0, 24, w, 26);
  ['CHARTS', 'AIRPORT', 'eQRH', 'PERF', 'LOGBOOK'].forEach((l, i) => {
    if (!i) {
      ctx.fillStyle = '#6d8fc4';
      ctx.fillRect(2, 26, 92, 24);
    }
    say(ctx, l, 48 + i * 96, 39, 13, W, 'center');
  });
  ctx.fillStyle = paper;
  ctx.fillRect(0, 50, w - 74, h - 50);
  ctx.fillStyle = '#2b3a55';
  ctx.fillRect(w - 74, 50, 74, h - 50);
  ['SID', 'STAR', 'APPR', 'TAXI', 'REF'].forEach((l, i) => button(ctx, l, w - 68, 58 + i * 42, 62, 34, i === 2 ? C : W));
  const stops = routeAhead(s, 0),
    pts = [{ x: 0, y: 0 }, ...stops],
    xs = pts.map((p) => p.x),
    ys = pts.map((p) => p.y),
    mx = (Math.min(...xs) + Math.max(...xs)) / 2,
    my = (Math.min(...ys) + Math.max(...ys)) / 2,
    k = Math.min(340 / Math.max(8, Math.max(...xs) - Math.min(...xs)), 240 / Math.max(6, Math.max(...ys) - Math.min(...ys))),
    X = (p) => 219 + (p.x - mx) * k,
    Yy = (p) => 217 - (p.y - my) * k;
  within(ctx, 0, 50, w - 74, h - 50, () => {
    const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((v) => v * k > 46) || 2000,
      ox = X({ x: 0 }),
      oy = Yy({ y: 0 });
    for (let i = -12; i <= 12; i++) {
      line(ctx, ox + i * step * k, 50, ox + i * step * k, h, grid, 1);
      line(ctx, 0, oy + i * step * k, w, oy + i * step * k, grid, 1);
    }
    path(ctx, pts.map((p) => [X(p), Yy(p)]), ink, 2.4);
    for (const p of stops) {
      if (p.dest) {
        const a = p.course * DEG;
        line(ctx, X(p), Yy(p), X(p) + Math.sin(a) * 16, Yy(p) - Math.cos(a) * 16, print, 6);
      } else path(ctx, [[X(p), Yy(p) - 6], [X(p) + 6, Yy(p) + 5], [X(p) - 6, Yy(p) + 5]], null, 1, ink);
      say(ctx, p.id, X(p) + 10, Yy(p) - 11, 13, print);
    }
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate((s.heading || 0) * DEG);
    path(ctx, [[0, -10], [7, 9], [0, 5], [-7, 9]], null, 1, '#c01f8a');
    ctx.restore();
    say(ctx, step + ' NM', 40, h - 24, 12, print, 'center');
    line(ctx, 14, h - 12, 14 + step * k, h - 12, print, 2.4);
  });
}

// ---- Standby instruments ------------------------------------------------------------------
export function drawSfd(t, s) {
  const { ctx } = t;
  if (!page(t, s, [256, 256])) return;
  const cx = 122,
    cy = 130,
    K = 3.75,
    pitch = clamp(s.pitch || 0, -40, 40);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(48, 48);
  ctx.quadraticCurveTo(cx, 30, 198, 48);
  ctx.lineTo(198, 205);
  ctx.quadraticCurveTo(cx, 223, 48, 205);
  ctx.closePath();
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-(s.roll || 0) * DEG);
  ctx.fillStyle = '#1e7fd8';
  ctx.fillRect(-250, -300, 500, 300 + pitch * K);
  ctx.fillStyle = '#7a3c1d';
  ctx.fillRect(-250, pitch * K, 500, 400);
  line(ctx, -200, pitch * K, 200, pitch * K, W, 2);
  for (let p = -40; p <= 40; p += 2.5) {
    const y = (pitch - p) * K;
    if (!p || Math.abs(y) > 62) continue;
    line(ctx, p % 10 ? -5 : -14, y, p % 10 ? 5 : 14, y, W, 1.6);
    if (p % 10 === 0) say(ctx, Math.abs(p), -18, y, 14, W, 'right');
  }
  path(ctx, [[0, -76], [9, -62], [-9, -62], [0, -76]], W, 2.2, '#08080a');
  ctx.restore();
  for (const d of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) {
    const at = (r) => [cx + Math.sin(d * DEG) * r, cy - Math.cos(d * DEG) * r];
    path(ctx, [at(78), at(d % 30 ? 85 : 90)], W, 1.8);
  }
  path(ctx, [[cx - 8, cy - 92], [cx + 8, cy - 92], [cx, cy - 79]], null, 1, Y);
  for (const k of [-1, 1]) path(ctx, [[cx + k * 46, cy - 4], [cx + k * 18, cy - 4], [cx + k * 18, cy + 8], [cx + k * 24, cy + 8], [cx + k * 24, cy + 3], [cx + k * 46, cy + 3], [cx + k * 46, cy - 4]], Y, 1.8, '#08080a');
  rounded(ctx, cx - 4, cy - 4, 8, 8, 0, '#08080a', Y, 1.8);
  const v = Math.max(30, s.ias || 0),
    alt = feetOf(s);
  within(ctx, 0, 42, 47, 170, () => {
    for (let kt = Math.ceil((v - 60) / 5) * 5; kt < v + 60; kt += 5) {
      const y = cy + (v - kt) * 1.8;
      if (kt < 30) continue;
      line(ctx, kt % 10 ? 42 : 38, y, 46, y, W, 1.6);
      if (kt % 20 === 0) say(ctx, kt, 35, y, 14, W, 'right');
    }
  });
  path(ctx, [[48, cy], [58, cy - 9], [58, cy + 9]], null, 1, Y);
  within(ctx, 199, 42, 57, 170, () => {
    for (let ft = Math.ceil((alt - 800) / 100) * 100; ft < alt + 800; ft += 100) {
      const y = cy + (alt - ft) * 0.117;
      line(ctx, 200, y, 206, y, W, 1.6);
      if (ft % 500 === 0) say(ctx, String(Math.abs(ft) / 100).padStart(3, '0'), 210, y, 14, W);
    }
  });
  path(ctx, [[252, cy - 15], [220, cy - 15], [220, cy - 11], [170, cy - 11], [170, cy + 11], [220, cy + 11], [220, cy + 15], [252, cy + 15]], Y, 2, '#08080a');
  say(ctx, Math.floor(Math.max(0, alt) / 100), 218, cy + 1, 17, G, 'right');
  within(ctx, 221, cy - 13, 32, 26, () => drum(ctx, Math.max(0, alt) / 20, 247, cy + 1, 14, G));
  say(ctx, '1013', cx - 18, 236, 16, C, 'center');
  if ((s.mach || 0) > 0.5) say(ctx, s.mach.toFixed(2).slice(1), 24, 236, 15, G, 'center');
}
export function drawSnd(t, s) {
  const { ctx } = t;
  if (!page(t, s, [256, 256])) return;
  const cx = 128,
    cy = 132,
    r = 88,
    h = s.heading || 0;
  circle(ctx, cx, cy, r, W, 1.8);
  for (let d = 0; d < 360; d += 5) {
    const a = (d - h - 90) * DEG,
      l = d % 10 ? 5 : 10;
    path(ctx, [[cx + Math.cos(a) * r, cy + Math.sin(a) * r], [cx + Math.cos(a) * (r - l), cy + Math.sin(a) * (r - l)]], W, 1.6);
    if (d % 30) continue;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * (r - 20), cy + Math.sin(a) * (r - 20));
    ctx.rotate(a + Math.PI / 2);
    say(ctx, d / 10, 0, 0, 14, W, 'center');
    ctx.restore();
  }
  if (s.toWaypoint) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(((s.toHeading || 0) - h) * DEG);
    line(ctx, 0, 52, 0, 18, M, 2.6);
    line(ctx, 0, -18, 0, -58, M, 2.6);
    path(ctx, [[-7, -46], [0, -58], [7, -46]], M, 2.6);
    ctx.restore();
    say(ctx, s.toWaypoint.split(' ')[0], 6, 13, 13, M);
    say(ctx, (s.toDistance || 0).toFixed(1), 236, 13, 14, M, 'right');
    say(ctx, 'NM', 238, 13, 10, C);
  }
  line(ctx, cx, cy - 13, cx, cy + 15, Y, 3);
  line(ctx, cx - 15, cy, cx + 15, cy, Y, 3);
  line(ctx, cx - 6, cy + 11, cx + 6, cy + 11, Y, 3);
  line(ctx, cx, cy - r - 9, cx, cy - r + 7, Y, 3.4);
  say(ctx, heading3(h), cx, 244, 16, G, 'center');
}
