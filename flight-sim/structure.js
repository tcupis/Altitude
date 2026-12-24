// The airframe as a structure: wings that bend and twist under load, parts that
// weaken and tear off, and what flying without them does. No rendering here.
// Aircraft frame: metres from the centre of gravity, +x starboard, +y up, -z nose.
//
// Nothing breaks at a fixed place. Each wing is a beam: lift, less the weight of
// its own structure, fuel and engines, bends every section, and each section has a
// strength set by the loads the type was certified for. It gives way wherever the
// load first passes the strength, which depends on speed, fuel, earlier damage and
// the small differences between one airframe and the next. A blow cuts where the
// obstacle's edge crosses the part, if it brings enough energy to tear the metal.
//
// Figures. A380: 2.5 g limit; the test wing broke between the engines at 1.45 to
// 1.5 times that (February 2006). Cessna 172S: 3.8 g and -1.52 g, with a strut that
// makes the wing most heavily bent where it joins. Landing gear: 14 CFR 25.473 and
// 25.723 (10 ft/s at landing weight, 12 ft/s in reserve) and 23.473 (4.4 (W/S)^1/4).
// F-16C: 9 g and -3 g at combat weight, by MIL-A-8861 (1.5 times that before it breaks).
import { by } from './kinds.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, k) => a + (b - a) * k;
const G = 9.80665;

// Each part is a box cut out of the airframe, or a set of model nodes, or both.
// `along`: the axis it can break across, anywhere in `range`. `on` and `span`: the
// part a surface hangs from, and where along that part it begins and ends.
// `energy`: joules to tear it off, at the root of a part that tapers.
const side = (name, sign, part) => {
  const { box, nodes, label, on, ...rest } = part;
  const out = { ...rest, side: sign, label: (sign < 0 ? 'Left ' : 'Right ') + label };
  if (box) out.box = sign > 0 ? box : [[-box[1][0], box[0][1], box[0][2]], [-box[0][0], box[1][1], box[1][2]]];
  if (nodes) out.nodes = nodes.map((n) => (Array.isArray(n) ? n[sign < 0 ? 0 : 1] : `${n}_${sign < 0 ? 'L' : 'R'}`));
  if (on) out.on = on === 'aft' ? on : on + (sign < 0 ? 'Left' : 'Right');
  return [name + (sign < 0 ? 'Left' : 'Right'), out];
};
const both = (name, part) => [side(name, -1, part), side(name, 1, part)];
const engine = (n, x, box) => [`engine${n}`, { label: 'Engine ' + n, box, on: x < 0 ? 'wingLeft' : 'wingRight', span: [Math.abs(x), Math.abs(x)], energy: 5e6, mass: 8500, x, side: Math.sign(x) }];
const C = (n) => 'Cessna_Exterior_Body_MAT_00' + n;

export const AIRFRAME = {
  a380: {
    root: 4.2, span: 35.8, tail: 22, jag: 0.9, axis: [-1, 15.5],
    parts: Object.fromEntries([
      engine(1, -25.7, [[-27.9, -9, -9], [-23.5, -3.85, 3.4]]),
      engine(2, -14.85, [[-17.1, -9.6, -15], [-12.6, -4.75, -3.4]]),
      engine(3, 14.85, [[12.6, -9.6, -15], [17.1, -4.75, -3.4]]),
      engine(4, 25.7, [[23.5, -9, -9], [27.9, -3.85, 3.4]]),
      ...both('wing', { label: 'wing', box: [[4.2, -9, -16], [46, 9, 20]], along: 'x', range: [4.8, 38], energy: 6e7, taper: 0.26 }),
      ...both('tailplane', { label: 'tailplane', box: [[3.2, -4, 22], [17, 2.4, 42]], along: 'x', range: [3.4, 13.2], on: 'aft', energy: 1.2e7, taper: 0.4, mass: 5000 }),
      ['fin', { label: 'Fin', box: [[-2.5, 3.2, 17], [2.5, 17, 42]], along: 'y', range: [3.6, 13.2], on: 'aft', energy: 1.5e7, taper: 0.4, mass: 4500 }],
      ...both('aileron', { label: 'aileron', nodes: ['aileron'], on: 'wing', span: [27.6, 38.6] }),
      ...both('flap', { label: 'flaps', nodes: ['flap_1', 'flap_2', 'flap_3'], on: 'wing', span: [4.6, 27.6] }),
      ...both('elevator', { label: 'elevator', nodes: ['elevator'], on: 'tailplane', span: [2.2, 14.5] }),
      ['rudder', { label: 'Rudder', nodes: ['rudder'], on: 'fin', span: [2.6, 14.2] }],
      ['gearNose', { label: 'Nose gear', nodes: ['gear_nose', 'fit_nose'], on: 'nose', span: [-30, -30], energy: 2e6, mass: 2500, wheels: [[25, 0, 9.5]] }],
      ...both('gear', { label: 'main gear', nodes: ['gear_wing', 'fit_wing', 'gear_body', 'fit_body'], energy: 4e6, mass: 8500, wheels: [[0, 6.1, 9.5], [-4, 2.9, 9.5]] }),
      ['aft', { label: 'Tail section', box: [[-20, -9, 12], [20, 20, 45]], along: 'z', range: [12, 26], energy: 4e7, body: true, mass: 26000 }],
      ['nose', { label: 'Nose section', box: [[-5, -10, -45], [5, 10, -10]], along: 'z', range: [-25, -10], energy: 4e7, body: true, mass: 30000 }],
    ]),
    gyration: 10, inertia: [10, 13.3, 17.7],
    beam: {
      semi: 39.9, root: 4.2, taper: 0.26, structure: 38000, tank: [4.2, 33], limit: [2.5, 1],
      // Certified at full weight with full tanks and at 361 t with none, when
      // no fuel in the wing helps to hold it down: [mass, fuel in one wing].
      cases: [[575000, 115000], [361000, 0]],
      // The weakest stretch lies between the engines, where the test wing broke.
      margin: (y) => 0.98 + 0.55 * ((y - 20.3) / 35) ** 2,
    },
    gear: { weight: 394000, limit: 3.05, reserve: 3.66, collapse: 4.5, nose: 2.9, sideways: 26, bank: 12 },
    crush: { force: 2.4e7, box: 7e7, at: [-9, 9], speed: 8, start: -36.1, end: 37, most: 2, length: 15 },
    slam: 7.5,
  },
  c172: {
    root: 0.5, span: 5, tail: 2, jag: 0.12, axis: [0.2, 0.2],
    parts: Object.fromEntries([
      ...both('wing', { label: 'wing', box: [[0.78, -0.72, -1.6], [6, 2, 2]], along: 'x', range: [0.84, 5.2], energy: 1.2e5, taper: 0.62 }),
      ...both('tailplane', { label: 'tailplane', box: [[0.24, -0.5, 3.9], [2.2, -0.04, 6.4]], along: 'x', range: [0.27, 1.5], on: 'aft', energy: 2e4, taper: 0.6, mass: 9 }),
      ['fin', { label: 'Fin', box: [[-0.12, 0.2, 3.3], [0.12, 2.2, 6.6]], along: 'y', range: [0.26, 1.4], on: 'aft', energy: 2e4, taper: 0.5, mass: 7 }],
      ...both('aileron', { label: 'aileron', nodes: [[C(14), C(15)]], on: 'wing', span: [2.56, 5.3] }),
      ...both('flap', { label: 'flap', nodes: [[C(16), C(17)]], on: 'wing', span: [0.6, 2.55] }),
      ...both('elevator', { label: 'elevator', nodes: [[C(13), C(12)]], on: 'tailplane', span: [0.1, 1.75] }),
      ['rudder', { label: 'Rudder', nodes: [C('08')], on: 'fin', span: [-0.5, 1.3] }],
      ['propeller', { label: 'Propeller', nodes: [C('01')], on: 'nose', span: [-2, -2], energy: 1500, mass: 18 }],
      ['gearNose', { label: 'Nose wheel', box: [[-0.5, -1.6, -2], [0.5, -0.72, -0.9]], on: 'nose', span: [-1.6, -1.6], energy: 8000, mass: 14, wheels: [[1.3, 0, 1.35]] }],
      ...both('gear', { label: 'main wheel', box: [[0.62, -1.6, -0.6], [1.6, -0.74, 1.3]], energy: 2.5e4, mass: 20, wheels: [[-0.3, 1.25, 1.35]] }),
      ['aft', { label: 'Tail section', box: [[-2.3, -1, 2.3], [2.3, 2.3, 7]], along: 'z', range: [2.1, 3.8], energy: 5e4, body: true, mass: 45 }],
      ['nose', { label: 'Engine and nose', box: [[-1.1, -1.7, -3], [1.1, 1, -1]], along: 'z', range: [-1.35, -0.95], energy: 9e4, body: true, mass: 170 }],
    ]),
    gyration: 1.33, inertia: [1.33, 1.6, 1.94],
    beam: {
      semi: 5.5, root: 0.55, strut: 2.52, taper: 0.62, structure: 52, tank: [0.7, 2.35], limit: [3.8, 1.52],
      cases: [[1157, 72], [1000, 0]],
      margin: (y) => 0.99 + 0.035 * Math.abs(y - 2.6),
    },
    gear: { weight: 1157, limit: 2.62, reserve: 3.15, collapse: 4.1, nose: 2.6, sideways: 14, bank: 20 },
    crush: { force: 1.9e5, box: 2.6e5, at: [-0.9, 1], speed: 6, start: -2.4, end: 6, most: 0.4, length: 1.5 },
    slam: 9,
  },
  f16: {
    root: 1.37, span: 3.45, tail: 2.5, jag: 0.12, axis: [-0.05, 1.6],
    parts: Object.fromEntries([
      ...both('wing', { label: 'wing', box: [[1.39, -0.5, -1.75], [7.4, 0.6, 2.65]], along: 'x', range: [1.42, 4.5], energy: 2.6e6, taper: 0.35 }),
      ...both('tailplane', { label: 'tailplane', nodes: ['stab'], on: 'aft', span: [1.04, 2.79], energy: 5e5, mass: 95 }),
      ['fin', { label: 'Fin', box: [[-0.2, 1, 2.3], [0.2, 3.5, 6.6]], along: 'y', range: [1.17, 2.9], on: 'aft', energy: 6e5, taper: 0.4, mass: 160 }],
      ...both('aileron', { label: 'flaperon', nodes: ['flaperon'], on: 'wing', span: [1.37, 3.48] }),
      ...both('flap', { label: 'leading edge flap', nodes: ['slat'], on: 'wing', span: [1.38, 4.56] }),
      ['rudder', { label: 'Rudder', nodes: ['rudder'], on: 'fin', span: [1.09, 2.81] }],
      ['gearNose', { label: 'Nose gear', nodes: ['gear_nose', 'nose_brace', 'door_nose'], on: 'nose', span: [-3.44, -3.44], energy: 1.6e5, mass: 80, wheels: [[3.44, 0, 1.84]] }],
      ...both('gear', { label: 'main gear', nodes: ['gear_main', 'gear_brace', 'door_main'], energy: 3.2e5, mass: 160, wheels: [[-0.57, 1.18, 1.84]] }),
      ['aft', { label: 'Tail section', box: [[-3.2, -1.6, 2.7], [3.2, 3.5, 6.6]], along: 'z', range: [2.8, 4.2], energy: 2.2e6, body: true, mass: 2600 }],
      ['nose', { label: 'Nose section', box: [[-1.1, -1.6, -9], [1.1, 1.6, -2.2]], along: 'z', range: [-4.9, -2.6], energy: 1.8e6, body: true, mass: 1300 }],
    ]),
    gyration: 1.0, inertia: [1.0, 2.55, 2.75],
    beam: {
      semi: 4.75, root: 1.37, taper: 0.3, structure: 520, tank: [1.4, 3.3], limit: [9, 3],
      cases: [[12200, 260], [9800, 0]],
      margin: (y) => 1.02 + 0.03 * Math.abs(y - 2.1),
    },
    gear: { weight: 12500, limit: 3.6, reserve: 4.3, collapse: 5.6, nose: 3.6, sideways: 20, bank: 14 },
    crush: { force: 1.9e6, box: 3.6e6, at: [-1.6, 2.4], speed: 7, start: -8.25, end: 6.3, most: 0.6, length: 3.5 },
    slam: 8,
  },
};
const AXIS = { x: 0, y: 1, z: 2 };

// How far the wing surface moves up at a point, from the two bending modes and
// the twist of its side. The shader in airframe.js has the same shape.
export function wingOffset(type, wing, x, z = 0) {
  const a = AIRFRAME[type],
    k = x < 0 ? 0 : 1,
    b = Math.max(Math.abs(x) - a.root, 0) / a.span;
  if (!b || z > a.tail + 4) return 0;
  return wing.bend[k] * b * b + wing.wave[k] * b * b * (5 * b - 4) + wing.twist[k] * b * (z - a.axis[0] - (a.axis[1] - a.axis[0]) * b);
}

// Whether a point lies in a torn region: { lo, hi, skew: [x per z, about z, z per y, seed] }.
// The shader in airframe.js has the same shape, with a ragged edge added.
export function inRegion(r, x, y, z) {
  const u = x + r.skew[0] * clamp(z - r.skew[1], -3, 5),
    w = z + r.skew[2] * y;
  return u >= r.lo[0] && u <= r.hi[0] && y >= r.lo[1] && y <= r.hi[1] && w >= r.lo[2] && w <= r.hi[2];
}

const FLAPS = { a380: [[8, 263], [15, 235], [20, 220], [30, 200], [40, 182]], c172: [[10, 110], [20, 95], [30, 85]], f16: [[20, 330]] };
export const flapLimit = (type, flaps) => (flaps < 1 ? Infinity : (FLAPS[type].find(([d]) => flaps <= d + 0.5) ?? FLAPS[type].at(-1))[1]);

// Shares of one wing's lift, and of its rolling moment, carried inboard of b.
const liftInside = (b) => (b >= 1 ? 1 : (2 / Math.PI) * (b * Math.sqrt(1 - b * b) + Math.asin(b)));
const momentInside = (b) => (b >= 1 ? 1 : 1 - (1 - b * b) ** 1.5);

const CELLS = 32;
// One wing as a beam: the share of lift and weight at each station, and strength.
class Beam {
  constructor(spec, engines, random) {
    const { semi, root, taper, tank, structure, cases, limit, margin, strut } = spec;
    this.spec = spec;
    this.dy = (semi - root) / CELLS;
    const list = (f) => Float64Array.from({ length: CELLS }, (_, i) => f(root + (i + 0.5) * this.dy));
    const share = (a) => {
      const total = a.reduce((p, q) => p + q, 0) || 1;
      return a.map((v) => v / total);
    };
    const chord = (y) => 1 - ((1 - taper) * (y - root)) / (semi - root);
    this.y = list((y) => y);
    this.lift = list((y) => (Math.sqrt(1 - (y / semi) ** 2) * this.dy * 4) / (Math.PI * semi));
    this.weight = share(list(chord)).map((v) => v * structure);
    this.fuel = share(list((y) => (y >= tank[0] && y <= tank[1] ? chord(y) ** 2 : 0)));
    this.engines = new Float64Array(CELLS);
    this.moment = new Float64Array(CELLS);
    this.weak = new Float64Array(CELLS); // strength lost to damage
    this.end = semi;
    for (const [y, mass] of engines) this.engines[this.cell(y)] += mass;
    // The worst bending of the certified cases, at every station.
    const up = new Float64Array(CELLS),
      down = new Float64Array(CELLS);
    for (const [mass, fuel] of cases)
      for (const [n, out] of [[limit[0], up], [-limit[1], down]]) {
        this.bend(n, (n * mass * G) / 2, fuel);
        for (let i = 0; i < CELLS; i++) out[i] = Math.max(out[i], Math.abs(this.moment[i]));
        // Full aileron with two thirds of the load (14 CFR 25.349 and 23.349).
        this.bend((n * 2) / 3, (n * mass * G) / 3, fuel, (Math.sign(n) * 0.035 * limit[0] * mass * G) / 1.3);
        for (let i = 0; i < CELLS; i++) out[i] = Math.max(out[i], Math.abs(this.moment[i]));
      }
    // Metal a shade thicker or thinner, rivets and repairs: no two are alike.
    const knots = Array.from({ length: 9 }, () => random() + random() - 1),
      whole = 1 + 0.025 * (random() + random() - 1);
    this.up = new Float64Array(CELLS);
    this.down = new Float64Array(CELLS);
    for (let i = 0; i < CELLS; i++) {
      const t = (i / (CELLS - 1)) * 7.999,
        k = Math.floor(t),
        scatter = whole * (1 + 0.05 * mix(knots[k], knots[k + 1], t - k)) * (1 - 0.018 * random()),
        ultimate = 1.5 * margin(this.y[i]) * scatter,
        floor = 0.04 * Math.max(...up);
      this.up[i] = ultimate * Math.max(floor, up[i]);
      this.down[i] = ultimate * Math.max(floor, down[i], strut ? 0 : 0.5 * up[i]);
    }
  }
  cell(y) {
    return clamp(Math.floor((y - this.spec.root) / this.dy), 0, CELLS - 1);
  }
  // Bending moment at every station. n: load factor; lift: newtons on one whole
  // wing; fuel: kg in it; outer: extra force near the tip from aileron or gust.
  bend(n, lift, fuel, outer = 0) {
    const { strut, root, semi } = this.spec;
    let shear = 0,
      moment = 0;
    for (let i = CELLS - 1; i >= 0; i--) {
      moment += shear * this.dy;
      this.moment[i] = moment;
      if (this.y[i] > this.end) continue;
      const b = this.y[i] / semi;
      shear += lift * this.lift[i] - n * G * (this.weight[i] + fuel * this.fuel[i] + this.engines[i]) + (b > 0.68 && b < 0.96 ? (outer * this.dy) / (0.28 * semi) : 0);
    }
    // A strut carries the wing from its joint: between there and the hinge at
    // the root the bending falls away.
    if (strut) {
      const at = this.moment[this.cell(strut)];
      for (let i = 0; this.y[i] < strut; i++) this.moment[i] = at * clamp((this.y[i] - root) / (strut - root), 0.12, 1);
    }
  }
  // The section nearest to failure and the share of its strength in use.
  worst() {
    let at = 0,
      ratio = 0;
    for (let i = 0; i < CELLS && this.y[i] < this.end - this.dy; i++) {
      const m = this.moment[i],
        r = (m > 0 ? m / this.up[i] : -m / this.down[i]) / Math.max(0.03, 1 - this.weak[i]);
      if (r > ratio) {
        ratio = r;
        at = i;
      }
    }
    return { at, ratio, y: this.y[at] };
  }
  weaken(y, amount, width) {
    for (let i = 0; i < CELLS; i++) this.weak[i] = Math.min(0.97, this.weak[i] + amount * Math.exp(-(((this.y[i] - y) / width) ** 2)));
  }
}

const WHOLE = { left: 1, right: 1, rolling: 0, weight: 0, dragging: 0, roll: 1, pitch: 1, yaw: 1, fin: 1, tail: 1, flaps: [1, 1], drag: 0, mass: 0, hydraulics: 1 };
const SIDES = ['Left', 'Right'];

export class Structure {
  constructor(type, s, seed = 4711) {
    this.type = type;
    this.jet = type === 'a380';
    this.frame = AIRFRAME[type];
    this.s = s;
    this.seed = seed >>> 0;
    for (let i = 0; i < 8; i++) this.random();
    this.reset();
  }
  reset() {
    const one = by(this.type, 1.4, 0.03, 0.056),
      { parts, beam } = this.frame;
    this.wing = { bend: [one, one], wave: [0, 0], twist: [0, 0] };
    this.speed = { bend: [0, 0], wave: [0, 0] };
    this.set = [0, 0]; // bend that stays after an overload
    this.health = {}; // 0 sound, 1 gone
    this.flutter = 0;
    this.phase = 0;
    this.lastLoad = [1, 1];
    this.beams = [-1, 1].map((k) => new Beam(beam, Object.values(parts).filter((p) => p.x && Math.sign(p.x) === k).map((p) => [Math.abs(p.x), p.mass]), () => this.random()));
    this.giving = [0, 0];
    this.onset = 1.25 * (0.98 + 0.05 * this.random()); // flutter, over the never-exceed speed
    this.build = [0, 1, 2].map(() => 0.94 + 0.12 * this.random()); // tailplane halves and fin
    this.cut = {}; // where each broken part gave way
    this.wear = 0; // the worst landing so far, 0 to 1
    this.effects = { ...WHOLE };
    Object.assign(this.s, { wing: this.wing, lost: [], torn: [], dents: [], shed: [], strain: [0, 0], jolt: 0, flutter: 0, wingLoad: 0, tyres: [] });
    this.count = 0;
  }
  random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  has(name) {
    return !this.s.lost.includes(name);
  }
  label(name, cut = this.cut[name]) {
    const part = this.frame.parts[name];
    if (!part) return name;
    if (part.along && !part.body && cut != null) {
      const k = (cut - part.range[0]) / (part.range[1] - part.range[0]),
        of = part.label.toLowerCase();
      if (k > 0.8) return 'Tip of the ' + of;
      if (k > 0.22) return 'Outer part of the ' + of;
    }
    return part.label;
  }
  // Joules to tear a part across at a station.
  toughness(name, station) {
    const part = this.frame.parts[name];
    let scale = 1 - Math.min(0.9, this.health[name] || 0);
    if (part.taper) {
      const [a, b] = part.range;
      scale *= mix(1, part.taper, clamp((station - a) / (b - a), 0, 1)) ** 2;
    }
    if (name.startsWith('wing')) {
      const beam = this.beams[part.side < 0 ? 0 : 1];
      scale *= 1 - beam.weak[beam.cell(station)];
    }
    return part.energy * scale;
  }

  // The wings as sprung beams. load: lift over weight on each side.
  flex(dt, { load, roll, gust, rough, buffet, ground }) {
    const { wing, jet } = this,
      v = this.speed,
      reach = by(this.type, 1, 0.026, 0.04),
      [w1, c1, w2, c2] = by(this.type, [42, 2.6, 395, 5], [900, 13, 5200, 26], [420,8,3600,18]);
    this.phase = (this.phase + dt * by(this.type, 2.3, 9, 6) * 2 * Math.PI) % (2 * Math.PI);
    for (let k = 0; k < 2; k++) {
      const sign = k ? 1 : -1,
        n = load[k],
        // A hard change of load rings the second mode as well as the first.
        kick = (n - this.lastLoad[k]) / Math.max(dt, 1e-4);
      this.lastLoad[k] += (n - this.lastLoad[k]) * Math.min(1, dt * 30);
      // Rolling to starboard lifts more on the port side, and so does a gust there.
      const lean = -sign * (roll * 0.16 + clamp(gust * 0.24, -0.45, 0.45)),
        shake = (this.random() + this.random() - 1) * (rough * 34 + buffet * 60 + ground * 26);
      const goal = reach * (-0.35 + 1.75 * clamp(n + lean, -1.6, 4)) + this.set[k];
      v.bend[k] += ((goal - wing.bend[k]) * w1 - v.bend[k] * c1 + shake * 0.35 * reach) * dt;
      wing.bend[k] += v.bend[k] * dt;
      v.wave[k] += (reach * clamp(kick, -30, 30) * 1.4 + reach * shake * 2.6 - wing.wave[k] * w2 - v.wave[k] * c2) * dt;
      wing.wave[k] += v.wave[k] * dt;
      // Flutter: twisting and bending feed each other a quarter turn apart.
      const f = Math.min(1, this.flutter);
      wing.twist[k] = by(this.type, 0.052, 0.045, 0.03) * f * f * Math.sin(this.phase + k * 0.6) + by(this.type, -0.0035, -0.002, -0.002) * (n - 1);
      v.bend[k] += reach * f * f * 22 * Math.sin(this.phase + 1.57 + k * 0.6) * dt * by(this.type, 1, 12, 6);
      const most = reach * (4.6 + Math.abs(this.set[k]));
      if (Math.abs(wing.bend[k]) > most) {
        wing.bend[k] = clamp(wing.bend[k], -most * 0.45, most);
        v.bend[k] *= 0.5;
      }
      wing.wave[k] = clamp(wing.wave[k], -reach, reach);
    }
  }
  // The shock of wheels meeting the ground throws the wings down.
  thump(impact) {
    const k = by(this.type, 1.25, 0.4, 0.5);
    for (const i of [0, 1]) {
      this.speed.bend[i] -= impact * k;
      this.speed.wave[i] -= impact * k * 0.6;
    }
    this.s.jolt = Math.max(this.s.jolt, clamp(impact / 6, 0, 1));
  }

  // Loads in flight. n: load factor; lift: newtons on both wings; pressure:
  // dynamic pressure times wing area; fuel: kg in each wing.
  // Returns the names of the parts that failed in this step.
  stress(dt, { n, lift, fuel = [0, 0], pressure = 0, aileron = 0, gust = 0, elevator = 0, speedRatio, finLoad = 0, flaps = 0, ias, gear = 0 }) {
    const s = this.s,
      failed = [],
      h = this.health,
      e = this.effects,
      { limit } = this.frame.beam;
    const lose = (name, station, cause) => this.sever(name, station, { cause }) && failed.push(name);
    const wear = (name, rate) => {
      if (rate <= 0 || !this.has(name)) return;
      h[name] = (h[name] || 0) + rate * dt;
      if (h[name] >= 1) lose(name, null, 'load');
    };
    // Certified to carry the limit load without harm, and half as much again for
    // three seconds. In between the wing takes a permanent bend.
    let most = 0;
    for (const k of [0, 1]) {
      const beam = this.beams[k],
        sign = k ? 1 : -1;
      beam.bend(n, lift / Math.max(0.1, e.left + e.right), fuel[k], -sign * (aileron * 0.035 + clamp(gust, -3, 3) * 0.008) * pressure);
      const { at, ratio, y } = beam.worst();
      most = Math.max(most, ratio);
      if (ratio > 0.72) {
        const rate = Math.min(4, ((ratio - 0.72) / 0.28) ** 3);
        this.set[k] = clamp(this.set[k] + Math.sign(beam.moment[at]) * rate * dt * by(this.type, 0.9, 0.05, 0.12), by(this.type, -1.2, -0.06, -0.09), by(this.type, 1.6, 0.09, 0.14));
        s.strain = this.set.map((v) => clamp(Math.abs(v) / by(this.type, 1.2, 0.07, 0.12), 0, 1));
        beam.weaken(y, 0.05 * rate * dt, beam.dy * 2);
      }
      this.giving[k] = ratio > 0.99 ? this.giving[k] + dt * (0.35 + 26 * (ratio - 0.99)) : Math.max(0, this.giving[k] - dt);
      if (this.giving[k] >= 1) {
        this.giving[k] = 0.4;
        lose(k ? 'wingRight' : 'wingLeft', y + (this.random() - 0.5) * beam.dy, 'load');
      }
    }
    s.wingLoad = most;
    // The tail carries the elevator's force, the fin any sideslip.
    const q = (ias / by(this.type, 285, 105, 640)) ** 2,
      tail = (Math.abs(elevator) * q + (0.3 * q * Math.abs(n)) / limit[0]) / by(this.type, 2.1, 2.3, 2.1);
    if (tail > this.build[0]) wear('tailplaneLeft', 0.5 + 12 * (tail - this.build[0]));
    if (tail > this.build[1]) wear('tailplaneRight', 0.5 + 12 * (tail - this.build[1]));
    if (finLoad > 1.1 * this.build[2]) wear('fin', 1.6 * (finLoad - 1) ** 2);
    // Flutter sets in well past the never-exceed speed and then feeds itself: it
    // dies away below that speed and doubles several times a second above it.
    const over = speedRatio / (this.onset * (1 - 0.012 * s.dents.length - 0.03 * s.torn.length));
    this.flutter = over > 1 ? (this.flutter + 0.04 * dt) * Math.exp(dt * (1.6 + 34 * (over - 1))) : this.flutter * Math.exp(-dt * (0.8 + 20 * (1 - over)));
    if (this.flutter >= 1) {
      this.flutter = 0.6;
      // Light surfaces go first, then whatever they were holding steady.
      const whole = (list) => list.filter((p) => this.has(p)),
        light = whole(['aileronLeft', 'aileronRight', 'elevatorLeft', 'elevatorRight', 'rudder']),
        heavy = whole(['tailplaneLeft', 'tailplaneRight', 'fin', 'wingLeft', 'wingRight']),
        pool = light.length > 3 || (light.length && (!heavy.length || this.random() < 0.6)) ? light : heavy;
      if (pool.length) {
        const name = pool[Math.floor(this.random() * pool.length)],
          range = this.frame.parts[name].range;
        lose(name, range ? mix(...range, 0.25 + 0.6 * this.random()) : null, 'flutter');
      }
    }
    s.flutter = Math.min(1, this.flutter);
    const flapRatio = ias / flapLimit(this.type, flaps);
    s.flapOverspeed = flapRatio > 1.03;
    if (flapRatio > 1.14) for (const k of SIDES) wear('flap' + k, (flapRatio - 1.14) * (0.5 + 0.9 * this.random()));
    // With flaps down the wing is certified for a lighter load.
    if (flaps > 1 && n > by(this.type, 3, 4.5, 6)) wear('flap' + SIDES[this.random() < 0.5 ? 0 : 1], 2);
    if (this.type !== 'c172' && gear > 0.2 && ias > 320) {
      wear('gearNose', (ias / 320 - 1) * 1.6);
      wear('gearLeft', (ias / 320 - 1) * 0.9);
      wear('gearRight', (ias / 320 - 1) * 0.8);
    }
    this.tally();
    return failed;
  }

  // The part a point of the hull belongs to, smallest first; null for the body.
  at(f, r, d) {
    const p = [r, -d, -f];
    for (const [name, part] of Object.entries(this.frame.parts)) {
      if (part.box && !part.body && p.every((v, i) => v >= part.box[0][i] && v <= part.box[1][i])) return name;
    }
    return null;
  }
  // Whether a point of the hull has gone with a torn part.
  gone(f, r, d, gear = false) {
    if (gear && !this.has(this.leg(f, r))) return true;
    return this.s.torn.some((t) => inRegion(t, r, -d, -f));
  }
  leg(f, r) {
    return f > by(this.type, 15, 0.8, 1.8) ? 'gearNose' : r < 0 ? 'gearLeft' : 'gearRight';
  }
  // Wheels still in place, as [forward, right, down].
  wheels() {
    const out = [];
    for (const [name, part] of Object.entries(this.frame.parts))
      if (part.wheels && this.has(name)) for (const [f, r, d] of part.wheels) out.push([f, r * (part.side || 1), d]);
    return out;
  }

  // Breaks a part across at a station, or off at its root, with all that hangs
  // beyond. Returns false if there was nothing there to lose.
  sever(name, station = null, { speed = 0, direction = null, cause = 'load', tilt = null, quiet = false } = {}) {
    const s = this.s,
      all = this.frame.parts,
      part = all[name];
    if (!part) return false;
    const { along, range, box } = part;
    if (along) {
      station ??= part.body ? mix(...range, this.random()) : range[0] + (this.random() < 0.6 ? 0 : 0.3 * this.random() * (range[1] - range[0]));
      if (!quiet) station = clamp(station, ...range);
      const before = this.cut[name];
      if (before == null ? !this.has(name) : name === 'nose' ? station < before + 0.05 : station > before - by(this.type, 1.5, 0.25, 0.4)) return false;
    } else if (!this.has(name)) return false;

    // The wing is heaviest where an engine hangs, so it parts to one side of it.
    if (this.jet && station != null && name.startsWith('wing'))
      for (const p of Object.values(all)) {
        if (!p.x || Math.sign(p.x) !== part.side) continue;
        const [a, b] = [0, 1].map((i) => Math.abs(p.box[i][0])).sort((x, y) => x - y);
        if (station > a - 0.3 && station < b + 0.3) station = station < Math.abs(p.x) ? a - 0.3 - 0.8 * this.random() : b + 0.3 + 0.8 * this.random();
      }

    // Everything that hangs from the part past the break goes with it.
    const carried = [],
      slack = by(this.type, 0.5, 0.06, 0.1);
    const take = (parent, at) => {
      for (const [child, c] of Object.entries(all)) {
        if (c.on !== parent || !this.has(child) || carried.includes(child)) continue;
        if (at != null && (parent === 'nose' ? c.span[0] > at : c.span[0] < at - slack)) continue;
        carried.push(child);
        take(child, null);
      }
    };
    take(name, along && name !== 'aft' ? station : null);

    let region = null;
    // Pieces lost earlier are not part of this one.
    const others = s.torn;
    if (box) {
      const lo = [...box[0]],
        hi = [...box[1]],
        seed = this.random() * 60,
        wing = name.startsWith('wing');
      const skew = [0, (box[0][2] + box[1][2]) / 2, 0, seed];
      if (along === 'x') {
        if (part.side < 0) hi[0] = -station;
        else lo[0] = station;
        // Bent too far it parts along a rib, square to the swept spar. A cut
        // runs the way the obstacle went.
        const { root, span, axis } = this.frame;
        if (wing) skew[1] = mix(...axis, clamp((station - root) / span, 0, 1));
        skew[0] = part.side * (tilt ?? (wing && by(this.type, 0.42, 0, 0.35)) + (this.random() - 0.5) * 0.5);
        // Close to the fighter's body it parts straight along the joint, not through the body.
        if (wing && this.type === 'f16') skew[0] *= clamp((station - range[0]) / 1.2, 0.05, 1);
      } else if (along === 'y') lo[1] = station;
      else if (along) {
        if (name === 'nose') hi[2] = station;
        else lo[2] = station;
        if (!quiet) skew[2] = (this.random() - 0.5) * 0.6;
      }
      region = { name, lo, hi, skew };
      // An engine under the wing hangs ahead of the break and is cut out whole.
      const whole = carried.filter((n) => all[n].x).map((n) => ({ name: n, lo: all[n].box[0], hi: all[n].box[1], skew: [0, 0, 0, seed] }));
      s.torn = [...s.torn.filter((t) => t.name !== name && !carried.includes(t.name)), region, ...whole].slice(-10);
    }
    if (along) this.cut[name] = station;
    s.lost = [...s.lost.filter((n) => n !== name), name, ...carried];
    if (!quiet) {
      const fuel = name.startsWith('wing') && station < this.frame.beam.tank[1];
      s.shed = [...s.shed, { name, carried, station, region, others, speed, direction, cause, fuel, running: name.startsWith('engine') && !!s.engineRunning?.[+name.slice(6) - 1], label: this.label(name), id: ++this.count }].slice(-24);
    }
    s.jolt = 1;
    this.evaluate();
    this.tally();
    return true;
  }
  // Removes a whole part. wingTip stands for the outer quarter of a wing.
  detach(name, speed = 0, direction = null) {
    const tip = /^wingTip(Left|Right)$/.exec(name);
    if (tip) return this.sever('wing' + tip[1], by(this.type, 29, 3.6, 3.9), { speed, direction });
    const { range } = this.frame.parts[name] ?? {};
    return this.sever(name, name.startsWith('wing') ? mix(...range, 0.12) : /^(fin|tailplane)/.test(name) ? range[0] : null, { speed, direction });
  }
  // Crushes the nose, or the tail, up to a plane across the fuselage. Returns
  // how much of its length went.
  crush(name, z) {
    const { start, end, most } = this.frame.crush,
      before = this.cut[name] ?? (name === 'nose' ? start : end);
    // No further than the wing box, which holds the rest together.
    z = name === 'nose' ? Math.min(z, most) : Math.max(z, -most);
    if (name === 'nose' ? z <= before : z >= before) return 0;
    if (!this.sever(name, z, { quiet: true, cause: 'impact' })) {
      this.cut[name] = z;
      const side = name === 'nose' ? 'hi' : 'lo';
      this.s.torn = this.s.torn.map((t) => (t.name === name ? { ...t, [side]: [t[side][0], t[side][1], z] } : t));
    }
    return Math.abs(z - before);
  }
  dent(at, push, speed) {
    const s = this.s,
      scale = by(this.type, 1, 0.16, 0.2),
      radius = clamp(1.2 + speed * 0.12, 1.2, 7) * scale,
      depth = clamp(speed * 0.035, 0.08, 2.6) * scale;
    const near = s.dents.find((d) => Math.hypot(d.at[0] - at[0], d.at[1] - at[1], d.at[2] - at[2]) < d.radius * 0.7);
    if (near) {
      if (depth > near.depth) {
        near.depth = depth;
        near.radius = Math.max(near.radius, radius);
        s.dents = [...s.dents];
      }
      return;
    }
    s.dents = [...s.dents, { at, push, radius, depth }].sort((a, b) => b.depth - a.depth).slice(0, 8);
  }
  // Blows on the airframe: [{ at: [forward, right, down], push, speed, give, part }].
  // edge(name, hits): how far in along a part the obstacle reaches.
  // Returns what tore off: [{ name, hit, energy }].
  strike(hits, mass, edge = null) {
    const groups = {};
    for (const hit of hits) {
      if (hit.speed < 0.8) continue;
      let name = hit.part === 'gear' ? this.leg(hit.at[0], hit.at[1]) : this.at(...hit.at);
      // The propeller is the first thing to meet whatever the Cessna flies into.
      if (this.type === 'c172' && hit.at[0] > 1.9 && this.has('propeller')) name = 'propeller';
      this.dent([hit.at[1], -hit.at[2], -hit.at[0]], [hit.push[1], -hit.push[2], -hit.push[0]], hit.speed);
      if (name && (this.has(name) || this.frame.parts[name].along)) (groups[name] ??= []).push(hit);
    }
    const torn = [];
    for (const [name, list] of Object.entries(groups)) {
      const part = this.frame.parts[name],
        hit = list.reduce((a, b) => (b.speed > a.speed ? b : a)),
        energy = (0.5 * mass * hit.speed ** 2) / (hit.give || 1),
        wing = name.startsWith('wing');
      let station = null;
      if (part.along) {
        station = edge?.(name, list) ?? Math.min(...list.map((h) => (part.along === 'x' ? Math.abs(h.at[1]) : -h.at[2])));
        // The metal tears a little inside the edge that cuts it.
        station = clamp(station - this.random() * by(this.type, 0.7, 0.1, 0.15), ...part.range);
      }
      let need = this.toughness(name, station);
      // A blow with little to spare folds the wing where the lever is greatest,
      // not always where it struck.
      if (wing && energy > need * 0.55 && energy < need * 1.7 && this.random() < 0.6) {
        const beam = this.beams[part.side < 0 ? 0 : 1],
          { strut } = beam.spec;
        let best = 0,
          at = station;
        for (let i = 0; i < CELLS && beam.y[i] < station; i++) {
          const y = beam.y[i],
            lever = strut && y < strut ? (Math.max(0, station - strut) * y) / strut : station - y,
            r = lever / (beam.up[i] * (1 - beam.weak[i]));
          if (r > best) {
            best = r;
            at = y;
          }
        }
        if (energy > this.toughness(name, at) * 0.8) {
          station = at;
          need = Math.min(energy, this.toughness(name, at));
        }
      }
      if (energy >= need) {
        if (this.sever(name, station, { speed: hit.speed, direction: hit.push, cause: 'impact', tilt: part.along === 'x' ? (this.random() - 0.5) * 0.35 : null })) torn.push({ name, hit, energy: need });
        continue;
      }
      // It holds, weaker than it was.
      if (wing) this.beams[part.side < 0 ? 0 : 1].weaken(station, (0.75 * energy) / need, by(this.type, 1.6, 0.22, 0.35));
      else this.health[name] = Math.min(0.95, (this.health[name] || 0) + (0.6 * energy) / need);
    }
    this.tally();
    return torn;
  }
  // A heavy fall on the belly breaks its back, ahead of or behind the wing box.
  slam(hits) {
    const out = [],
      { slam } = this.frame;
    for (const hit of hits) {
      if (hit.speed < slam || Math.abs(hit.push[0]) > 0.7 || this.at(...hit.at)) continue;
      const z = -hit.at[0],
        name = z > by(this.type, 4, 0.5, 1.2) || (z > by(this.type, -8, -0.8, -1.5) && this.random() < 0.6) ? 'aft' : 'nose';
      if (!this.has(name) || this.random() > (hit.speed - slam) / slam + 0.15) continue;
      if (this.sever(name, null, { speed: hit.speed, cause: 'impact' })) out.push(name);
    }
    return out;
  }
  // Wheels meet the ground. sink and sideways in m/s. Returns the legs that gave way.
  touchdown({ sink, mass, roll, pitch, sideways = 0 }) {
    const g = this.frame.gear,
      s = this.s,
      // The legs must soak up the energy of the fall, whatever the weight.
      v = sink * Math.sqrt(mass / g.weight),
      lean = Math.min(1, Math.abs(roll) / g.bank),
      out = [];
    for (const name of ['gearLeft', 'gearRight']) {
      const low = (name === 'gearLeft') === roll < 0,
        share = v * (low ? 1 + 0.35 * lean : 1 - 0.3 * lean),
        // A leg pushed sideways as it lands has less left for the fall.
        strength = g.collapse * (0.94 + 0.12 * this.random()) * Math.sqrt(Math.max(0, 1 - (sideways / g.sideways) ** 2)) * (1 - Math.min(0.8, this.health[name] || 0));
      if (share > g.limit) this.health[name] = Math.min(0.9, (this.health[name] || 0) + 0.5 * ((share - g.limit) / (g.collapse - g.limit)) ** 2);
      if (share > g.reserve && this.random() < 0.7) s.tyres = [...s.tyres, name];
      if (share > strength) out.push(name);
    }
    // Nose first, its light leg takes the blow.
    if (v * clamp(1 - (pitch - 0.5) / 2.5, 0, 1.4) > g.nose * (0.93 + 0.14 * this.random())) out.push('gearNose');
    this.wear = Math.max(this.wear, clamp((v - g.limit) / (g.collapse - g.limit), 0, 1));
    for (const name of out) this.sever(name, null, { speed: sink, cause: 'impact' });
    this.tally();
    return out;
  }
  // The share of the airframe that is hurt, for the panel. It only sums up what
  // has happened: the flying is changed by the parts themselves.
  tally() {
    const s = this.s,
      { parts } = this.frame;
    let sum = 0.22 * this.wear + 0.35 * Math.max(...s.strain);
    for (const name of s.lost) {
      const p = parts[name];
      if (p.body) sum += 0.6;
      else if (name.startsWith('wing')) sum += 0.12 + 0.35 * (1 - ((this.cut[name] ?? 0) - p.range[0]) / (p.range[1] - p.range[0]));
      else sum += p.along ? 0.18 : p.energy ? 0.08 : 0.05;
    }
    for (const d of s.dents) sum += 0.012 + 0.03 * Math.min(1, d.depth / by(this.type, 2, 0.3, 0.4));
    for (const b of this.beams) sum += 0.25 * Math.max(...b.weak);
    for (const name in this.health) if (this.has(name)) sum += 0.1 * Math.min(1, this.health[name]);
    s.damage = s.wreck && !s.soft ? 1 : clamp(sum, 0, 1);
  }
  // What is left to fly with.
  evaluate() {
    const { parts, beam } = this.frame,
      { cut, jet } = this,
      { semi } = beam,
      { lost } = this.s,
      has = (n) => !lost.includes(n);
    const share = (name) => {
      // How much of a tail surface still works.
      const p = parts[name];
      if (has(name)) return 1;
      if (cut[name] == null || !has('aft')) return 0;
      const b = clamp((cut[name] - p.range[0]) / (p.range[1] - p.range[0]), 0, 1);
      return b * (2 - b) * 0.95;
    };
    const rest = (name) => {
      // The part of a hinged surface that is still there.
      const p = parts[name];
      if (!p) return 1; // the fighter's tail moves as a whole
      const at = cut[p.on];
      if (!has(name)) return 0;
      return at == null ? 1 : clamp((at - p.span[0]) / (p.span[1] - p.span[0]), 0, 1);
    };
    const e = (this.effects = { ...WHOLE, flaps: [rest('flapLeft'), rest('flapRight')] }),
      moment = [1, 1];
    e.roll = 0;
    SIDES.forEach((at, k) => {
      const name = 'wing' + at,
        end = cut[name] ?? semi,
        b = Math.min(1, end / semi),
        cells = this.beams[k];
      cells.end = end;
      e[k ? 'right' : 'left'] = liftInside(b);
      moment[k] = momentInside(b);
      // The A380 rolls with its spoilers too.
      e.roll += jet ? 0.3 * rest('aileron' + at) + 0.2 * clamp((end - 5.5) / 22, 0, 1) : 0.5 * rest('aileron' + at);
      if (b >= 1) return;
      e.drag += by(this.type, 0.004, 0.008, 0.006) + 0.012 * (1 - b);
      if (jet && b < 0.8) e.hydraulics *= 0.7;
      for (let i = 0; i < CELLS; i++) if (cells.y[i] > end) {
        e.mass += cells.weight[i];
        e.weight += (k ? 1 : -1) * cells.weight[i] * cells.y[i];
      }
    });
    // Per newton of lift and of drag: the lean towards the shorter wing and the
    // swing towards the longer one, in metres.
    e.rolling = ((moment[0] - moment[1]) * (4 / (3 * Math.PI)) * semi) / (e.left + e.right);
    e.dragging = (moment[1] - moment[0]) * 0.2 * semi;
    e.roll = Math.max(0.03, e.roll);
    const left = share('tailplaneLeft'),
      right = share('tailplaneRight');
    e.tail = (left + right) / 2;
    // Half the pitch control is in each elevator, most of it in the hinged part.
    e.pitch = (left * (0.15 + 0.85 * rest('elevatorLeft')) + right * (0.15 + 0.85 * rest('elevatorRight'))) / 2;
    e.fin = share('fin');
    e.yaw = e.fin * (0.06 + 0.94 * rest('rudder'));
    if (jet && e.fin < 0.5) e.hydraulics *= 0.7;
    for (const n of lost) {
      const p = parts[n];
      if (n.startsWith('wing')) continue;
      const apart = !lost.includes(p.on) || p.x; // not already counted with its parent
      if (p.mass && apart) {
        e.mass += p.mass * (p.along && !p.body ? 1 - share(n) : 1);
        if (p.x) e.weight += p.mass * p.x;
      }
      if (apart) e.drag += p.body ? 0.03 : p.along ? 0.007 : 0.0025;
      if (p.x) {
        const b = this.beams[p.x < 0 ? 0 : 1];
        b.engines[b.cell(Math.abs(p.x))] = 0;
      }
    }
  }
}
