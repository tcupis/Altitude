import * as T from 'three';
import { buildingMaterial } from './geo/streaming.js';
import { STYLE } from './geo/buildings.js';
import { C, FLOOD, Shape, lattice, rect, ring, steps, suspension } from './landmark-shape.js';
import { detailed } from './landmark-detail.js';

// Well-known structures, modelled from their published dimensions in metres.
// Each is one merged mesh drawn with the city facade shader, so glass, windows
// and night lighting match the buildings around it. Models face north (-z) and
// turn to `heading`; `clear` is the radius in which mapped buildings make way.
const RAD = Math.PI / 180;
const { PI, sin, cos, sqrt, min, max, hypot } = Math;

const build = {
  ...detailed,
  eye(s) {
    const R = 60, y = 68;
    for (const z of [-1.6, 1.6]) s.line(steps(64, (t) => [cos(t * 2 * PI) * R, y + sin(t * 2 * PI) * R, z]), 0.35, C.white);
    s.line(steps(64, (t) => [cos(t * 2 * PI) * (R - 3), y + sin(t * 2 * PI) * (R - 3), 0]), 0.35, C.white);
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * 2 * PI, p = [cos(a) * (R - 3), y + sin(a) * (R - 3), 0];
      s.beam([0, y, i % 2 ? 4 : -4], p, 0.09, C.white);
      for (const z of [-1.6, 1.6]) s.beam(p, [cos(a) * R, y + sin(a) * R, z], 0.16, C.white);
    }
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * 2 * PI, x = cos(a) * (R + 2.8), cy = y + sin(a) * (R + 2.8);
      s.lathe([[0.4, cy - 2], [1.9, cy - 1], [1.9, cy + 1], [0.4, cy + 2]], 8, C.deepGlass, FLOOD, { x, sz: 2 });
    }
    s.beam([0, y, -6], [0, y, 10], 1.8, C.white);
    for (const x of [-18, 18]) s.beam([x, 0, 34], [0, y, 8], 1.3, C.white);
    s.box(0, 6, 60, 10, 0, 5, C.steel);
  },
  shard(s) {
    // Eight leaning planes that rise past each other and never meet.
    const base = [[-30, -20], [-18, -31], [17, -30], [31, -17], [29, 19], [16, 30], [-19, 29], [-32, 15]];
    const top = [304, 286, 306, 292, 309, 283, 300, 289];
    const lean = (q, y) => [q[0] * (1 - y / 322), q[1] * (1 - y / 322)];
    s.loft(base, base.map((q) => lean(q, 272)), 0, 272, 0xa9bcc4, STYLE.glass, { bay: 1.6 });
    for (let i = 0; i < 8; i++) {
      const a = base[i], b = base[(i + 1) % 8], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, l = hypot(mx, mz);
      const off = [(mx / l) * 1.1, (mz / l) * 1.1], bands = 14;
      const at = (q, y) => {
        const p = lean(q, y);
        return [p[0] + off[0], y, p[1] + off[1]];
      };
      const bays = Math.round(hypot(b[0] - a[0], b[1] - a[1]) / 1.6);
      for (let k = 0; k < bands; k++) {
        const y0 = (k / bands) * top[i], y1 = ((k + 1) / bands) * top[i], pts = [at(a, y0), at(b, y0), at(b, y1), at(a, y1)];
        const uv = [[i * 40, y0 / 3.9], [i * 40 + bays, y0 / 3.9], [i * 40 + bays, y1 / 3.9], [i * 40, y1 / 3.9]];
        s.face(pts, [off[0], 0, off[1]], i % 2 ? 0x93a9b3 : 0xb4c6cc, STYLE.glass, uv);
        if (y1 > 260) s.face(pts, [-off[0], 0, -off[1]], C.deepGlass, STYLE.glass, uv);
      }
    }
    s.beam([0, 268, 0], [0, 298, 0], 1.2, C.steel);
  },
  canada(s) {
    s.box(0, 0, 60, 60, 0, 200, 0xb4bcbd, STYLE.office, { floor: 4, bay: 3 });
    for (const x of [-1, 1]) for (const z of [-1, 1]) s.box(x * 27, z * 27, 10, 10, 0, 196, 0xa4acae, STYLE.office, { floor: 4, bay: 3 });
    s.loft(rect(54, 54), rect(0.5, 0.5), 203, 240, 0xc4cdce, STYLE.slope);
    s.box(0, 0, 54, 54, 200, 203, C.steel);
  },
  gherkin(s) {
    const r = (y) => 28.3 * sqrt(max(0, 1 - ((y - 62) / (y < 62 ? 125 : 119)) ** 2));
    const n = 24, levels = 22;
    for (let k = 0; k < levels; k++) {
      const y0 = (k / levels) * 180, y1 = ((k + 1) / levels) * 180;
      for (let i = 0; i < n; i++) {
        // Lozenge panels with the darker spiralling bands of the real tower.
        const at = (j, kk, y) => {
          const a = ((j + (kk % 2) * 0.5) / n) * 2 * PI, q = r(min(y, 179.5));
          return [cos(a) * q, y, sin(a) * q];
        };
        const dark = (((i - Math.floor(k / 2)) % 6) + 6) % 6 < 1.5, c = dark ? 0x34454f : 0x9db3ba;
        const a = (i / n) * 2 * PI, out = [cos(a), 0.2, sin(a)], e = k % 2 ? 1 : 0;
        s.face([at(i, k, y0), at(i + 1, k, y0), at(i + e, k + 1, y1)], out, c, STYLE.glass);
        s.face([at(i + e, k + 1, y1), at(i + e + 1, k + 1, y1), at(i + 1, k, y0)], out, c, STYLE.glass);
      }
    }
  },
  wembley(s) {
    const oval = (r, y) => steps(47, (t) => {
      const a = t * 2 * PI * (47 / 48);
      return [cos(a) * r * 1.08, y, sin(a) * r * 0.92];
    });
    const band = (a, b, c, inward, style) => {
      for (let i = 0; i < 48; i++) {
        const j = (i + 1) % 48;
        s.face([a[i], a[j], b[j], b[i]], inward ? [-a[i][0], 60, -a[i][2]] : [a[i][0], 20, a[i][2]], c, style);
      }
    };
    band(oval(140, 0), oval(143, 40), C.steel, false, STYLE.office);
    band(oval(143, 40), oval(84, 52), C.white, true);
    band(oval(124, 36), oval(66, 4), C.red, true);
    s.face(oval(66, 3), [0, 1, 0], C.grass, STYLE.blank);
    const arch = (o) => steps(40, (t) => [(t * 2 - 1) * 157, sin(t * PI) ** 0.8 * 128 + 4, -70 - sin(t * PI) * 34 + o]);
    for (const o of [-3, 3]) s.line(arch(o), 0.6, C.white);
    const a = arch(-3), b = arch(3);
    for (let i = 0; i < 40; i++) s.beam(a[i], b[i + 1], 0.35, C.white);
    for (let i = 8; i <= 32; i += 2) s.beam(b[i], [((i / 40) * 2 - 1) * 120, 48, -60], 0.12, C.white);
  },
  o2(s) {
    const r = (y) => 178 * sqrt(1 - y / 52);
    s.lathe([0, 6, 14, 24, 34, 43, 50].map((y) => [max(6, r(y)), y]), 48, 0xe4e4df, FLOOD);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 2 * PI, x = cos(a) * 100, z = sin(a) * 100, top = [x * 1.14, 100, z * 1.14];
      s.beam([x, 26, z], top, 0.9, C.yellow);
      for (const q of [0.45, 1.75]) s.beam(top, [x * q, q > 1 ? 2 : 47, z * q], 0.16, C.steel);
    }
  },
  eiffel(s) {
    const half = (y) => (y < 57 ? 62.5 - y * 0.49 : y < 115 ? 34.5 - (y - 57) * 0.25 : 2.6 + 17.4 * (1 - (y - 115) / 185) ** 1.9);
    const leg = (y) => (y < 57 ? 25 - y * 0.16 : y < 115 ? 15.5 - (y - 57) * 0.09 : half(y));
    lattice(s, half, leg, [0, 14, 28, 43, 57, 72, 86, 100, 115, 132, 150, 168, 186, 204, 222, 240, 258, 276], C.iron);
    for (const [y, w, h] of [[55, 37, 5], [113, 21, 5], [274, 6.5, 8]]) s.box(0, 0, w * 2, w * 2, y, y + h, C.iron, FLOOD);
    for (const t of [-1, 1])
      for (const turned of [0, 1]) {
        const arch = (r) => steps(18, (k) => {
          const u = cos(k * PI) * r, y = 13 + sin(k * PI) * r, d = t * half(min(y, 56));
          return turned ? [d, y, u] : [u, y, d];
        });
        s.line(arch(37), 0.9, C.iron);
        s.line(arch(40), 0.7, C.iron);
      }
    s.lathe([[5, 282], [4, 292], [1.4, 300], [0.6, 330]], 8, C.iron, FLOOD);
  },
  tokyoTower(s) {
    const half = (y) => 3 + 41 * (1 - y / 270) ** 2.1, leg = (y) => (y < 90 ? 12 - y * 0.08 : half(y));
    const levels = steps(22, (t) => t * 250);
    lattice(s, half, leg, levels, (y) => (Math.floor(y / 36) % 2 && y > 40 ? C.white : C.orange));
    s.box(0, 0, 30, 30, 145, 156, C.white, STYLE.office);
    s.lathe([[7, 222], [8, 225], [8, 232], [5, 236]], 12, C.white, STYLE.office);
    s.lathe([[3, 250], [2.4, 285]], 6, C.orange, FLOOD);
    s.lathe([[1.6, 285], [0.5, 333]], 6, C.white, FLOOD);
    s.box(0, 0, 76, 60, 0, 18, C.pale, STYLE.office);
  },
  skytree(s) {
    const r = (y) => 11 + 25 * (1 - y / 360) ** 1.35;
    for (let k = 0; k < 24; k++) {
      const y0 = k * 14.6, y1 = y0 + 14.6;
      for (let i = 0; i < 12; i++) {
        const at = (j, y) => [cos((j / 12) * 2 * PI) * r(y), y, sin((j / 12) * 2 * PI) * r(y)];
        s.beam(at(i, y0), at(i, y1), 1.0, 0xc9d3d8);
        s.beam(at(i, y0), at(i + 1, y1), 0.5, 0xc9d3d8);
        s.beam(at(i + 1, y0), at(i, y1), 0.5, 0xc9d3d8);
      }
    }
    s.lathe([[5, 0], [5, 350]], 10, 0x9fabb1, FLOOD);
    s.lathe([[13, 338], [26, 346], [29, 356], [26, 366], [14, 372]], 24, 0x8fa1aa, STYLE.glass);
    s.lathe([[9, 372], [9, 440]], 12, 0xc9d3d8, FLOOD);
    s.lathe([[10, 438], [18, 446], [18, 455], [9, 462]], 20, 0x8fa1aa, STYLE.glass);
    s.lathe([[5, 462], [4, 497], [3.2, 500], [2, 600], [0.6, 634]], 8, C.white, FLOOD);
  },
  pyramid(s) {
    s.loft(rect(35, 35), rect(0.1, 0.1), 0, 21.6, 0xb9ccd2, STYLE.glass, { band: 4, floor: 1.9, bay: 1.9 });
  },
  empire(s) {
    const o = { floor: 3.7, bay: 2.8 }, c = 0xbdb6a6;
    for (const [w, d, a, b] of [[129, 57, 0, 24], [104, 50, 24, 80], [88, 46, 80, 100], [66, 42, 100, 278], [54, 38, 278, 300], [42, 32, 300, 320]])
      s.box(0, 0, w, d, a, b, c, STYLE.office, o);
    for (const x of [-1, 1]) s.box(x * 25, 0, 18, 46, 100, 262, 0xb3ac9c, STYLE.office, o);
    s.loft(rect(16, 16), rect(11, 11), 320, 350, C.steel, STYLE.office, o);
    s.lathe([[6.5, 350], [6, 370], [4.5, 377], [1.5, 382]], 12, C.steel, FLOOD);
    s.lathe([[1.3, 381], [0.9, 420], [0.3, 443]], 6, C.steel, FLOOD);
  },
  wtc(s) {
    const a = 31, q = 31;
    s.loft(rect(a * 2, a * 2), rect(a * 2, a * 2), 0, 57, 0xaec0c8, STYLE.glass, { bay: 1.6 });
    // Eight tall triangles turn the square base into a square set at 45 degrees.
    const base = rect(a * 2, a * 2), top = [[0, -q], [q, 0], [0, q], [-q, 0]], y0 = 57, y1 = 417, n = 18;
    const tri = (p0, p1, apex, up, c) => {
      const lo = up ? y0 : y1, hi = up ? y1 : y0, w = hypot(p1[0] - p0[0], p1[1] - p0[1]) / 1.6;
      for (let k = 0; k < n; k++) {
        const at = (p, t) => [p[0] + (apex[0] - p[0]) * t, lo + (hi - lo) * t, p[1] + (apex[1] - p[1]) * t];
        const t0 = k / n, t1 = (k + 1) / n, pts = [at(p0, t0), at(p1, t0), at(p1, t1), at(p0, t1)];
        const uv = pts.map((p, i) => [(i === 0 || i === 3 ? 0.5 * (i ? t1 : t0) : 1 - 0.5 * (i === 2 ? t1 : t0)) * w, p[1] / 4]);
        s.face(pts, [(p0[0] + p1[0]) / 2 + apex[0], 0, (p0[1] + p1[1]) / 2 + apex[1]], c, STYLE.glass, uv);
      }
    };
    for (let i = 0; i < 4; i++) {
      tri(base[i], base[(i + 1) % 4], top[i], true, 0xa5bac4);
      tri(top[i], top[(i + 1) % 4], base[(i + 1) % 4], false, 0xc0d0d6);
    }
    s.loft(top, top, 417, 421, C.steel);
    s.lathe([[14, 421], [14, 426]], 16, C.steel, FLOOD);
    s.lathe([[2.6, 421], [1.8, 480], [0.4, 541]], 8, C.white, FLOOD);
    for (let i = 0; i < 6; i++) s.beam([cos(i * 1.047) * 13, 426, sin(i * 1.047) * 13], [0, 470, 0], 0.15, C.steel);
  },
  chrysler(s) {
    const o = { floor: 3.7, bay: 2.8 }, c = 0xc6c5c0;
    for (const [w, a, b] of [[60, 0, 60], [48, 60, 90], [33, 90, 220], [27, 220, 246]]) s.box(0, 0, w, w, a, b, c, STYLE.office, o);
    for (let k = 0; k < 7; k++) {
      const w = 25 * (1 - k / 7.6) ** 0.8, y = 246 + k * 5.6;
      s.loft(rect(w, w), rect(w * 0.9, w * 0.9), y, y + 5.6, 0xc9d0d2);
      for (const t of [-1, 1])
        for (const turned of [0, 1]) {
          const arch = steps(8, (q) => [cos(q * PI) * w * 0.42, y + sin(q * PI) * 8, t * (w / 2 + 0.2)]);
          s.line(arch.map((p) => (turned ? [p[2], p[1], p[0]] : p)), 0.35, 0xe4e8e8);
        }
    }
    s.lathe([[2.4, 285], [1.4, 296], [0.1, 319]], 8, 0xd5dbdc, FLOOD);
  },
  brooklyn: (s) => suspension(s, { tower: 84, span: 486, side: 286, deck: 41, width: 26, colour: 0x8a8276, masonry: 0xa0917c, cable: 0.4 }),
  goldenGate: (s) => suspension(s, { tower: 227, span: 1280, side: 343, deck: 75, width: 27, colour: C.golden, cable: 0.6 }),
  rainbow: (s) => suspension(s, { tower: 126, span: 570, side: 114, deck: 54, width: 29, colour: C.white }),
  burjKhalifa(s) {
    const o = { floor: 3.9, bay: 1.5 };
    // Wings step back in a spiral as the tower rises.
    for (let w = 0; w < 3; w++) {
      const a = (w / 3) * 2 * PI;
      for (let k = 0; k < 7; k++) {
        const r = 54 - k * 7, top = 90 + k * 78 + w * 26, size = 10.5 - k * 0.7;
        s.loft(ring(10, size, a, cos(a) * r, sin(a) * r), ring(10, size * 0.97, a, cos(a) * r, sin(a) * r), 0, min(top, 610), k % 2 ? 0xaab9c0 : 0xbccad0, STYLE.glass, { ...o, band: 48 });
      }
    }
    s.lathe([[17, 0], [16, 400], [13, 560], [11, 600], [9, 640], [6.5, 680], [4.5, 720]], 12, 0xb4c3c9, STYLE.glass, { ...o, band: 48 });
    s.lathe([[3, 720], [2, 770], [0.4, 828]], 8, C.steel, FLOOD);
  },
  harbour(s) {
    const R = 251, deck = 55, c = 0x6f7578;
    const low = (z) => 10 + 106 * (1 - (z / R) ** 2), high = (z) => 67 + 67 * (1 - (z / R) ** 2) + 4 * (z / R) ** 8;
    const n = 28, z = steps(n, (t) => (t * 2 - 1) * R);
    for (const x of [-15, 15]) {
      s.line(z.map((q) => [x, low(q), q]), 1.5, c);
      s.line(z.map((q) => [x, high(q), q]), 1.2, c);
      for (let i = 0; i <= n; i++) {
        s.beam([x, low(z[i]), z[i]], [x, high(z[i]), z[i]], 0.6, c);
        if (i < n) i < n / 2 ? s.beam([x, high(z[i]), z[i]], [x, low(z[i + 1]), z[i + 1]], 0.6, c) : s.beam([x, low(z[i]), z[i]], [x, high(z[i + 1]), z[i + 1]], 0.6, c);
        s.beam([x, deck, z[i]], [x, low(z[i]), z[i]], 0.45, c);
      }
    }
    for (const q of z) s.beam([-15, high(q), q], [15, high(q), q], 0.5, c);
    s.box(0, 0, 49, 600, deck - 3, deck, c, FLOOD, { band: 60 });
    s.box(0, 0, 46, 600, deck, deck + 0.3, C.road, STYLE.blank);
    for (const t of [-1, 1]) {
      for (const x of [-21, 21]) s.loft(rect(13, 20, x, t * 283), rect(10, 16, x, t * 283), 0, 89, 0xb5a893);
    }
  },
  sydneyTower(s) {
    s.lathe([[3.4, 60], [3.4, 250]], 10, C.gold, FLOOD);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 2 * PI, b = a + 2.2;
      s.beam([cos(a) * 12, 60, sin(a) * 12], [cos(b) * 5, 246, sin(b) * 5], 0.12, C.steel);
    }
    s.lathe([[6, 244], [15, 252], [15.5, 262], [13, 268], [8, 274], [4, 282]], 20, C.gold, STYLE.office);
    s.lathe([[1.6, 282], [0.4, 309]], 6, C.white, FLOOD);
  },
};

// name, latitude, longitude, model, height, heading, clear radius. Positions
// and headings are measured from the mapped footprints. Bridges add their deck
// (heights above `base` at the middle and ends) so that mapped roads meet it; the last
// list clears the map further out, as [x, z, radius] on the model's axes.
const specs = [
  ['Elizabeth Tower', 51.500703, -0.124577, 'elizabeth', 98, 7, 12],
  ['Victoria Tower', 51.498324, -0.125357, 'victoria', 99, 7, 16],
  ['London Eye', 51.503345, -0.119672, 'eye', 135, 277, 30],
  ['Tower Bridge', 51.505511, -0.075365, 'towerBridge', 66, 23, 45, { base: 2, half: 141, width: 18, mid: 10.2, end: 9.4 }, [[0, 41, 30], [0, -41, 30], [0, 140, 16], [0, -140, 16]]],
  ['The Shard', 51.504500, -0.086413, 'shard', 310, 25, 42],
  ['One Canada Square', 51.504933, -0.019520, 'canada', 240, 10, 42],
  ["St Paul's Cathedral", 51.513784, -0.098393, 'paul', 111, 94, 62, null, [[0, 78, 44], [0, -66, 20]]],
  ['30 St Mary Axe', 51.514471, -0.080330, 'gherkin', 180, 0, 30],
  ['Wembley Stadium', 51.556036, -0.279600, 'wembley', 133, 0, 150],
  ['The O2', 51.502937, 0.003200, 'o2', 100, 0, 170],
  ['Eiffel Tower', 48.858265, 2.294500, 'eiffel', 330, 44, 70],
  ['Arc de Triomphe', 48.873780, 2.295040, 'arc', 50, 295, 40],
  ['Louvre Pyramid', 48.861011, 2.335860, 'pyramid', 22, 20, 22],
  ['Notre-Dame', 48.852996, 2.349964, 'notreDame', 96, 115, 62, null, [[0, 60, 28], [0, -48, 28]]],
  ['Statue of Liberty', 40.689250, -74.044536, 'liberty', 93, 147, 50],
  ['Empire State Building', 40.748422, -73.985672, 'empire', 443, 299, 68],
  ['One World Trade Center', 40.713000, -74.013188, 'wtc', 541, 27, 42],
  ['Chrysler Building', 40.751602, -73.975331, 'chrysler', 319, 29, 34],
  ['Brooklyn Bridge', 40.705668, -73.996379, 'brooklyn', 86, 316.4, 0, { base: 0, half: 529, width: 26, mid: 41.4, end: 41.4 }, [[0, 243, 24], [0, -243, 24]]],
  ['Golden Gate Bridge', 37.819759, -122.478562, 'goldenGate', 227, 354.7, 0, { base: 0, half: 983, width: 27, mid: 75.4, end: 75.4 }, [[0, 640, 34], [0, -640, 34]]],
  ['Burj Khalifa', 25.197218, 55.274161, 'burjKhalifa', 828, 333, 85],
  ['Burj Al Arab', 25.141308, 55.185350, 'burjAlArab', 321, 150, 75],
  ['Museum of the Future', 25.219110, 55.281830, 'museum', 77, 309, 62],
  ['Tokyo Tower', 35.658591, 139.745444, 'tokyoTower', 333, 34, 55],
  ['Tokyo Skytree', 35.710046, 139.810711, 'skytree', 634, 24, 45],
  ['Rainbow Bridge', 35.636568, 139.763156, 'rainbow', 126, 289.8, 0, { base: 0, half: 399, width: 29, mid: 54.4, end: 54.4 }, [[0, 285, 34], [0, -285, 34]]],
  ['Sydney Opera House', -33.857115, 151.215127, 'opera', 67, 13, 105],
  ['Sydney Harbour Bridge', -33.852269, 151.210680, 'harbour', 134, 27.5, 25, { base: 0, half: 300, width: 49, mid: 55.4, end: 55.4 }, [[-21, 283, 24], [21, 283, 24], [-21, -283, 24], [21, -283, 24]]],
  ['Sydney Tower', -33.870491, 151.208943, 'sydneyTower', 309, 0, 0],
];

export class Landmarks {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.tmp = new T.Vector3();
    this.items = specs.map(([name, lat, lon, type, height, heading, clear, span, around = []]) => ({ name, lat, lon, type, height, heading, clear, span, around }));
    world.setExclusions(this.items.flatMap(({ lat, lon, heading, clear, span, around }) => [
      { lat, lon, heading, radius: clear, ...span },
      ...around.map(([x, z, radius]) => {
        const c = cos(heading * RAD), q = sin(heading * RAD);
        return { lat: lat + (-x * q - z * c) / 111195, lon: lon + (x * c - z * q) / 111195 / cos(lat * RAD), radius };
      }),
    ]));
  }
  update(frame) {
    for (const item of this.items) {
      // Reject remote landmarks before querying terrain. Include curvature so
      // a point on the far side of the globe cannot appear to be nearby.
      const p = frame.project(item.lat, item.lon, 0, this.tmp);
      const range = max(45000, item.height * 110) * (frame.quality === 2 ? 1.32 : 1.2);
      const near = p.lengthSq() < (range + 1200) ** 2;
      if (near && !item.mesh) {
        // Built on first approach, so distant cities cost nothing.
        const shape = new Shape();
        build[item.type](shape);
        item.transition = new T.Vector3(1, range, frame.alt);
        item.mesh = shape.mesh(buildingMaterial({ value: item.transition }));
        item.mesh.name = item.name;
        item.mesh.userData.landmark = item.name;
        item.mesh.rotation.y = -item.heading * RAD;
        this.scene.add(item.mesh);
      }
      if (!item.mesh) continue;
      item.mesh.visible = near;
      if (near) {
        item.transition.set(1, range, frame.alt);
        const height = item.span ? item.span.base : this.world.ground(item.lat, item.lon);
        frame.project(item.lat, item.lon, height, item.mesh.position);
      }
    }
  }
  dispose() {
    for (const { mesh } of this.items)
      if (mesh) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    this.items.length = 0;
  }
}
