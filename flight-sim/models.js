import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';
import { airframeUniforms, weatherproof, bendWithWing, bentDepth, lining, recoat, showDamage, SkinState, LAMPS, VEIL, veil, marked } from './airframe.js';
import { addFittings } from './a380-parts.js';
import { shadeTexture, skinDetail, gearDetail, fanDetail } from './a380-skin.js';
import { addFittings as addCessnaFittings } from './c172-parts.js';
import { CessnaPeople } from './c172-people.js';
import { finishGlass, markRest, marksTexture, skinDetail as cessnaDetail } from './c172-skin.js';
import { AIRFRAME, wingOffset, inRegion } from './structure.js';
import { by } from './kinds.js';
import { buildFighter, fighterSkin, Afterburner, SHUT } from './f16-model.js';
import { Cabin, COLUMNS } from './cabin.js';
import { CABIN_PEOPLE } from './cabin-people.js';
import { FLIGHT_DECK } from './flightdeck-glow.js';
import { compressed, easel, finished } from './pictures.js';

// Imported aircraft models (CC BY 4.0, see models/CREDITS.md). The files are
// used as published apart from recompression; everything the simulator needs
// (frame, moving parts, lights) is described here in each file's own model
// space, as models/inspect.mjs prints it for the source glTF.
//
// frame   maps model space into the aircraft frame (+X starboard, +Y up, nose
//         -Z): the model point `origin` becomes the aircraft origin, then the
//         model is scaled by `scale` and turned by `yaw` about +Y.
// cuts    split a merged mesh into named pieces along planes, for surfaces the
//         author did not model separately. Each cut keeps the part of `mesh`
//         inside every half-space of `keep` ([nx, ny, nz, d]: n·p >= d);
//         triangles crossing a plane are clipped, so hinge lines are exact.
// parts   animate named nodes about a hinge (two model points; a positive angle
//         turns right-handed about a -> b) or spin them about `centre`/`axis`.
//         `input` picks the state value, `gain` turns it into radians and
//         `slide` is a translation at full value (Fowler flaps).
// lights  are emissive markers that bloom; `kind` sets how they flash.
//
// `mirror` builds the port twin of a starboard cut or part: x is negated and
// the hinge reversed, so the same gain moves both sides symmetrically, and
// 'anti' also negates the gain (ailerons).

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (v) => {
  const k = clamp(v, 0, 1);
  return k * k * (3 - 2 * k);
};
const DEG = Math.PI / 180;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();

// Half-space helpers for cuts. A vertical plane through two points in plan
// (x, z) keeps the side to the left of a -> b looking down from +Y.
const left = ([ax, az], [bx, bz]) => {
  const nx = -(bz - az),
    nz = bx - ax,
    l = Math.hypot(nx, nz);
  return [-nx / l, 0, -nz / l, -(nx * ax + nz * az) / l];
};
const above = (axis, value) => [axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0, value];
const below = (axis, value) => [axis === 0 ? -1 : 0, axis === 1 ? -1 : 0, axis === 2 ? -1 : 0, -value];
// Keeps points above the line through (x, y) points a and b, for any z.
const over = ([ax, ay], [bx, by]) => {
  const nx = -(by - ay),
    ny = bx - ax,
    l = Math.hypot(nx, ny),
    s = ny < 0 ? -1 : 1;
  return [(s * nx) / l, (s * ny) / l, 0, (s * (nx * ax + ny * ay)) / l];
};

// Keeps points aft (+Z) of a hinge line seen from the side, for any x.
const aftOf = ([[, ay, az], [, by, bz]]) => {
  const ny = -(bz - az),
    nz = by - ay,
    l = Math.hypot(ny, nz);
  return [0, ny / l, nz / l, (ny * ay + nz * az) / l];
};

// A wing panel aft of a hinge line: hinge points [x, y, z] inboard and
// outboard (starboard side), cut back to `aft` and between y limits.
function panel(name, inboard, outboard, aft, y = [2.4, 9.6]) {
  return {
    name,
    keep: [
      left([outboard[0], outboard[2]], [inboard[0], inboard[2]]),
      above(0, inboard[0]),
      below(0, outboard[0]),
      below(2, aft),
      above(1, y[0]),
      below(1, y[1]),
    ],
  };
}

// Spoilers: the upper skin between a forward line and the flap hinge line.
function spoiler(name, front, back, mid) {
  return {
    name,
    keep: [
      left([back[1][0], back[1][2]], [back[0][0], back[0][2]]).map((v) => -v),
      left([front[1][0], front[1][2]], [front[0][0], front[0][2]]),
      above(0, front[0][0]),
      below(0, front[1][0]),
      over(mid[0], mid[1]),
      below(1, 9.6),
    ],
  };
}

const A380 = 'Object_5',
  GEAR = 'Object_7';
// Starboard hinge lines (model space) of the A380 wing, from the surfaces'
// leading edges at 25% (flaps, ailerons) and 41% (spoilers) of local chord.
const F1 = [[4.6, 4.15, 3.76], [12, 5.49, 6.94]],
  F2 = [[12, 5.49, 6.94], [20.5, 6.4, 11.19]],
  F3 = [[20.5, 6.4, 11.19], [27.6, 7.05, 14.78]],
  AIL = [[27.6, 7.05, 14.78], [38.6, 7.95, 20.35]],
  SP = [[5.5, 4.3, 1.45], [12, 5.49, 4.84], [20.5, 6.4, 9.52], [27.6, 7.05, 13.49]],
  ELEV = [[2.2, 8.15, 36.41], [14.5, 8.93, 42.52]],
  RUD = [[0, 12.3, 35.3], [0, 24.2, 42.2]];
const flapAt = (x) => {
  for (const [a, b] of [F1, F2, F3]) if (x <= b[0]) return a.map((v, i) => v + ((b[i] - v) * (x - a[0])) / (b[0] - a[0]));
  return F3[1];
};

export const RIGS = {
  a380: {
    url: 'flight-sim/models/a380.glb',
    // Airbus A380 Facts & Figures, February 2022. Scale the complete rig,
    // including lights and hinges, keeping wheel contact at y = -9.5 m.
    frame: {
      axes: [79.8 / 79.68066, 24.1 / 24.68445, 72.7 / 72.99805],
      yaw: 0,
      origin: [0, 0.02411 + 9.5 * 24.68445 / 24.1, 7.3],
    },
    paint: { name: /^A380$/, set: { clearcoat: 1, clearcoatRoughness: .072, roughness: .215, ior: 1.55 } },
    cuts: [
      { mesh: A380, mirror: true, ...panel('flap_1', F1[0], F1[1], 14) },
      { mesh: A380, mirror: true, ...panel('flap_2', F2[0], F2[1], 17) },
      { mesh: A380, mirror: true, ...panel('flap_3', F3[0], F3[1], 19.5) },
      { mesh: A380, mirror: true, ...panel('aileron', AIL[0], AIL[1], 24, [6, 9.6]) },
      { mesh: A380, mirror: true, ...spoiler('spoiler_1', [SP[0], SP[1]], [flapAt(5.5), F1[1]], [[5.5, 4.3], [12, 5.49]]) },
      { mesh: A380, mirror: true, ...spoiler('spoiler_2', [SP[1], SP[2]], [F2[0], F2[1]], [[12, 5.49], [20.5, 6.4]]) },
      { mesh: A380, mirror: true, ...spoiler('spoiler_3', [SP[2], SP[3]], [F3[0], F3[1]], [[20.5, 6.4], [27.6, 7.05]]) },
      { mesh: A380, mirror: true, ...panel('elevator', ELEV[0], ELEV[1], 46, [7.4, 9.8]) },
      {
        mesh: A380,
        name: 'rudder',
        keep: [
          // Aft of the hinge line in side view, on the fin only.
          aftOf(RUD),
          above(1, RUD[0][1]),
          above(0, -1.2),
          below(0, 1.2),
        ],
      },
      { mesh: GEAR, name: 'gear_nose', keep: [below(2, -15)] },
      { mesh: GEAR, name: 'gear_wing', mirror: true, keep: [above(0, 0), above(2, -15), below(2, 2.4)] },
      { mesh: GEAR, name: 'gear_body', mirror: true, keep: [above(0, 0), above(2, 2.4)] },
    ],
    parts: [
      { nodes: ['flap_1'], mirror: 'sym', hinge: F1, input: 'flaps', full: 40, gain: 0.55, slide: [0, -0.4, 2.6] },
      { nodes: ['flap_2'], mirror: 'sym', hinge: F2, input: 'flaps', full: 40, gain: 0.55, slide: [0, -0.32, 2.1] },
      { nodes: ['flap_3'], mirror: 'sym', hinge: F3, input: 'flaps', full: 40, gain: 0.5, slide: [0, -0.26, 1.6] },
      { nodes: ['aileron'], mirror: 'anti', hinge: AIL, input: 'aileron', gain: -0.35 },
      { nodes: ['spoiler_1'], mirror: 'sym', hinge: [SP[0], SP[1]], input: 'spoiler', gain: -0.7 },
      { nodes: ['spoiler_2'], mirror: 'sym', hinge: [SP[1], SP[2]], input: 'spoiler', gain: -0.7 },
      { nodes: ['spoiler_3'], mirror: 'sym', hinge: [SP[2], SP[3]], input: 'spoiler', gain: -0.7 },
      { nodes: ['elevator'], mirror: 'sym', hinge: ELEV, input: 'elevator', gain: -0.35 },
      { nodes: ['rudder'], hinge: RUD, input: 'rudder', gain: 0.4 },
      // Nose gear folds forward, wing gear inward and body gear aft; each is
      // hidden once stowed, since the model has no gear bays.
      { nodes: ['gear_nose', 'fit_nose'], hinge: [[0, 3.4, -24.1], [1, 3.4, -24.1]], input: 'retract', gain: 1.6, hideAt: 0.97 },
      { nodes: ['gear_wing', 'fit_wing'], mirror: 'sym', hinge: [[6.05, 4.45, -0.5], [6.05, 4.45, 1]], input: 'retract', gain: -1.55, hideAt: 0.97 },
      { nodes: ['gear_body', 'fit_body'], mirror: 'sym', hinge: [[2.7, 4.3, 5.5], [3.7, 4.3, 5.5]], input: 'retract', gain: -1.6, hideAt: 0.97 },
    ],
    lights: [
      ...[-.48,.48].map(x => ({ kind: 'landing', at: [x, 2.3, -24.1], color: 0xfff5da, size: .17 })),
      { kind: 'nav', at: [39.86, 8.02, 18.6], color: 0x22ff66, size: 0.16 },
      { kind: 'nav', at: [-39.86, 8.02, 18.6], color: 0xff2a1a, size: 0.16 },
      { kind: 'nav', at: [39.8, 8.3, 22.1], color: 0xffffff, size: 0.12 },
      { kind: 'nav', at: [-39.8, 8.3, 22.1], color: 0xffffff, size: 0.12 },
      { kind: 'nav', at: [0, 8.9, 41.42], color: 0xffffff, size: 0.14 },
      { kind: 'strobe', at: [39.9, 8.02, 18.9], color: 0xffffff, size: 0.2, power: 80 },
      { kind: 'strobe', at: [-39.9, 8.02, 18.9], color: 0xffffff, size: 0.2, power: 80 },
      { kind: 'strobe', at: [0, 8.95, 41.5], color: 0xffffff, size: 0.16, power: 60 },
      { kind: 'beacon', at: [0, 11.48, -2], color: 0xff2010, size: 0.2 },
      { kind: 'beacon', at: [0, 2.08, 10], color: 0xff2010, size: 0.2 },
    ],
    // Lamps that are only seen by what they light: the logo lights in the
    // tailplane, and the scan lights that show the crew their wings.
    spots: [
      ...[-1, 1].map((x) => ({ kind: 'logo', at: [x * 6.2, 9.1, 39.4], to: [0, 18.2, 38.6], cone: 0.58, color: 0xfff0d6, throw: 420 })),
      ...[-1, 1].map((x) => ({ kind: 'scan', at: [x * 4.0, 7.2, -9.5], to: [x * 19, 6.0, 5.5], cone: 0.80, color: 0xfff2dc, throw: 190 })),
    ],
    // Candela-like strength of each lamp on the airframe, and how far it
    // stands clear of the skin.
    throws: { nav: 5, strobe: 620, beacon: 105 },
  },
  c172: {
    url: 'flight-sim/models/c172.glb',
    // 0.875 gives the real 11.0 m span and 8.28 m length; nose is +Z and the
    // port wing +X in the file.
    frame: { scale: 0.875, yaw: Math.PI, origin: [0, 1.483, 0.1] },
    paint: { name: /^Body_MAT$/, set: { clearcoat: .95, clearcoatRoughness: .085, roughness: .235, ior: 1.52 } },
    cuts: [],
    parts: [
      { nodes: ['Cessna_Exterior_Body_MAT_0014'], hinge: [[2.93, 2.13, -0.56], [6.05, 2.19, -0.56]], input: 'aileron', gain: -0.35 },
      { nodes: ['Cessna_Exterior_Body_MAT_0015'], hinge: [[-2.93, 2.13, -0.56], [-6.05, 2.19, -0.56]], input: 'aileron', gain: -0.35 },
      { nodes: ['Cessna_Exterior_Body_MAT_0016'], hinge: [[0.64, 2.05, -0.72], [2.92, 2.07, -0.72]], input: 'flaps', full: 30, gain: -0.52, slide: [0, -0.06, -0.16] },
      { nodes: ['Cessna_Exterior_Body_MAT_0017'], hinge: [[-0.64, 2.05, -0.72], [-2.92, 2.07, -0.72]], input: 'flaps', full: 30, gain: 0.52, slide: [0, -0.06, -0.16] },
      { nodes: ['Cessna_Exterior_Body_MAT_0012'], hinge: [[-0.07, 1.15, -5.15], [-2.0, 1.15, -5.15]], input: 'elevator', gain: -0.4 },
      { nodes: ['Cessna_Exterior_Body_MAT_0013'], hinge: [[0.07, 1.15, -5.15], [2.0, 1.15, -5.15]], input: 'elevator', gain: 0.4 },
      { nodes: ['Cessna_Exterior_Body_MAT_0008'], hinge: [[0, 0.85, -5.45], [0, 2.9, -5.75]], input: 'rudder', gain: 0.4 },
      { nodes: ['Cessna_Exterior_Body_MAT_0019', 'Cessna_Exterior_Body_MAT_0021'], hinge: [[0, 0, 1.52], [0, 1, 1.52]], input: 'steer', gain: -0.25 },
      // Clockwise seen from the cockpit; above idle the blades give way to a disc.
      { nodes: ['Cessna_Exterior_Body_MAT_0001'], centre: [0, 1.54, 2.47], axis: [0, 0, 1], input: 'rpm', spin: 30, blur: 1.16 },
    ],
    lights: [
      { kind: 'landing', at: [0, .969, 2.24], color: 0xfff5da, size: .05 },
      { kind: 'nav', at: [6.31, 2.27, 0.17], color: 0xff2a1a, size: 0.05 },
      { kind: 'nav', at: [-6.31, 2.27, 0.17], color: 0x22ff66, size: 0.05 },
      { kind: 'nav', at: [0, 1.07, -6.06], color: 0xffffff, size: 0.04 },
      { kind: 'strobe', at: [6.31, 2.27, 0.1], color: 0xffffff, size: 0.05, power: 60 },
      { kind: 'strobe', at: [-6.31, 2.27, 0.1], color: 0xffffff, size: 0.05, power: 60 },
      { kind: 'beacon', at: [0, 2.97, -5.96], color: 0xff2010, size: 0.05 },
    ],
    throws: { nav: 0.55, strobe: 34, beacon: 5 },
  },
  // Built from numbers in f16-shape.js, already in the aircraft frame.
  f16: {
    build: buildFighter,
    frame: { scale: 1, yaw: 0, origin: [0, 0, 0] },
    paint: { name: /^F16 skin$/, set: { roughness: 0.6, ior: 1.48 } },
    cuts: [],
    parts: [
      { nodes: ['slat'], mirror: 'sym', hinge: [[1.372, 0.01, -0.83], [4.572, 0.01, 1.406]], input: 'slat', gain: -0.44 },
      { nodes: ['flaperon'], mirror: 'sym', hinge: [[1.041, 0.02, 1.368], [3.493, 0.02, 1.799]], input: 'flaperon', gain: 0.35 },
      { nodes: ['stab'], mirror: 'sym', hinge: [[1.041, -0.015, 4.047], [2.79, -0.324, 4.047]], input: 'stab', gain: -0.36 },
      { nodes: ['rudder'], hinge: [[0, 1.092, 4.494], [0, 2.819, 5.741]], input: 'rudder', gain: 0.45 },
      { nodes: ['brake_up'], mirror: 'sym', hinge: [[0.61, 0.03, 4.497], [1.04, 0.03, 4.497]], input: 'spoiler', gain: -0.95 },
      { nodes: ['brake_down'], mirror: 'sym', hinge: [[0.61, -0.05, 4.497], [1.04, -0.05, 4.497]], input: 'spoiler', gain: 0.95 },
      // The nose leg swings aft and lays its wheel flat, the main legs forward and in below the
      // intake's duct. Braces run from a fixed end to a place on the leg; doors close last.
      { nodes: ['gear_nose'], hinge: [[0, -0.787, -3.273], [-1, 0.213, -4.273]], input: 'legs', gain: 2.19, hideAt: 1, hideBy: 'doors' },
      { nodes: ['gear_main'], mirror: 'sym', hinge: [[0.559, -0.686, 0.628], [1.306, -0.023, 0.672]], input: 'legs', gain: 1.84, hideAt: 1, hideBy: 'doors' },
      { nodes: ['nose_brace'], centre: [0, -0.838, -2.836], follows: 'gear_nose', to: [0, -1.092, -3.283], input: 'legs', hideAt: 1, hideBy: 'doors' },
      { nodes: ['gear_brace'], mirror: 'sym', centre: [0.518, -0.772, -1.007], follows: 'gear_main', to: [0.98, -1.346, 0.532], input: 'legs', hideAt: 1, hideBy: 'doors' },
      { nodes: ['door_nose'], hinge: [[0.17, -0.864, -3.48], [0.17, -0.864, -1.896]], input: 'doors', gain: -1.52, hideAt: 1 },
      { nodes: ['door_main'], mirror: 'sym', hinge: [[0.668, -0.671, -0.487], [0.668, -0.671, 1.025]], input: 'doors', gain: -1.292, hideAt: 1 },
      { nodes: ['gear_bays'], hinge: [[0, 0, 0], [0, 0, 1]], input: 'doors', gain: 0, hideAt: 1 },
    ],
    lights: [
      { kind: 'landing', at: [0.709, -0.97, 0.38], color: 0xfff5da, size: 0.04 },
      { kind: 'landing', at: [-0.709, -0.97, 0.38], color: 0xfff5da, size: 0.04 },
      { kind: 'nav', at: [4.63, 0.06, 0.33], color: 0x22ff66, size: 0.024 },
      { kind: 'nav', at: [-4.63, 0.06, 0.33], color: 0xff2a1a, size: 0.024 },
      { kind: 'nav', at: [0.745, -0.457, -3.67], color: 0x22ff66, size: 0.02 },
      { kind: 'nav', at: [-0.745, -0.457, -3.67], color: 0xff2a1a, size: 0.02 },
      { kind: 'nav', at: [0, 0.805, 5.33], color: 0xffffff, size: 0.024 },
      { kind: 'strobe', at: [0, 3.175, 5.57], color: 0xffffff, size: 0.04, power: 60 },
    ],
    throws: { nav: 0.6, strobe: 40, beacon: 5 },
  },
};

// Port twins of starboard entries.
const flipPlane = ([nx, ny, nz, d]) => [-nx, ny, nz, d];
const flipPoint = ([x, y, z]) => [-x, y, z];
function expand(rig) {
  const cuts = [],
    parts = [];
  for (const c of rig.cuts) {
    if (!c.mirror) {
      cuts.push(c);
      continue;
    }
    cuts.push({ ...c, name: `${c.name}_R` }, { ...c, name: `${c.name}_L`, keep: c.keep.map(flipPlane) });
  }
  for (const p of rig.parts) {
    if (!p.mirror) {
      parts.push(p);
      continue;
    }
    const gain = p.mirror === 'anti' ? -p.gain : p.gain;
    parts.push(
      { ...p, nodes: p.nodes.map((n) => `${n}_R`), follows: p.follows && `${p.follows}_R` },
      {
        ...p,
        nodes: p.nodes.map((n) => `${n}_L`),
        hinge: p.hinge && [flipPoint(p.hinge[1]), flipPoint(p.hinge[0])],
        slide: p.slide && flipPoint(p.slide),
        centre: p.centre && flipPoint(p.centre),
        to: p.to && flipPoint(p.to),
        follows: p.follows && `${p.follows}_L`,
        gain,
      },
    );
  }
  return { cuts, parts };
}

// Splits one convex polygon (array of vertex records) by a plane into the parts
// in front of it (n·p >= d) and behind it. A record is [x, y, z, nx, ny, nz, u, v].
function split(poly, [nx, ny, nz, d]) {
  const inside = [],
    outside = [];
  const dist = poly.map((v) => nx * v[0] + ny * v[1] + nz * v[2] - d);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length],
      da = dist[i],
      db = dist[(i + 1) % poly.length];
    (da >= 0 ? inside : outside).push(a);
    if (da >= 0 !== db >= 0) {
      const f = da / (da - db),
        v = a.map((x, k) => x + (b[k] - x) * f);
      inside.push(v);
      outside.push(v);
    }
  }
  return [inside.length >= 3 ? inside : null, outside.length >= 3 ? outside : null];
}

function geometryFrom(polys, source) {
  let count = 0;
  for (const p of polys) count += (p.length - 2) * 3;
  const pos = new Float32Array(count * 3),
    nor = new Float32Array(count * 3),
    uv = source.attributes.uv ? new Float32Array(count * 2) : null;
  let i = 0;
  const put = (v) => {
    pos.set([v[0], v[1], v[2]], i * 3);
    const l = Math.hypot(v[3], v[4], v[5]) || 1;
    nor.set([v[3] / l, v[4] / l, v[5] / l], i * 3);
    if (uv) uv.set([v[6], v[7]], i * 2);
    i++;
  };
  for (const p of polys)
    for (let k = 1; k < p.length - 1; k++) {
      put(p[0]);
      put(p[k]);
      put(p[k + 1]);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

// Applies a rig's cuts to the shared glTF scene once; clones then share the
// pieces. Pieces are baked into model space and parented to the scene root.
function applyCuts(scene, cuts) {
  scene.updateMatrixWorld(true);
  const byMesh = new Map();
  for (const c of cuts) byMesh.set(c.mesh, [...(byMesh.get(c.mesh) ?? []), c]);
  for (const [name, list] of byMesh) {
    const mesh = scene.getObjectByName(name);
    if (!mesh?.isMesh) {
      console.warn(`Model cut: mesh "${name}" not found`);
      continue;
    }
    const g = mesh.geometry,
      P = g.attributes.position,
      N = g.attributes.normal,
      U = g.attributes.uv,
      index = g.index;
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    const p = new THREE.Vector3(),
      n = new THREE.Vector3();
    const vertex = (i) => {
      p.fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld);
      if (N) n.fromBufferAttribute(N, i).applyMatrix3(normalMatrix);
      return [p.x, p.y, p.z, n.x, n.y, n.z, U ? U.getX(i) : 0, U ? U.getY(i) : 0];
    };
    const out = list.map(() => []),
      rest = [];
    const total = index ? index.count : P.count;
    for (let t = 0; t < total; t += 3) {
      let pending = [[0, 1, 2].map((k) => vertex(index ? index.getX(t + k) : t + k))];
      list.forEach((cut, c) => {
        const next = [];
        for (let poly of pending) {
          // Whole polygons outside any one plane stay intact.
          if (cut.keep.some(([nx, ny, nz, d]) => poly.every((v) => nx * v[0] + ny * v[1] + nz * v[2] < d))) {
            next.push(poly);
            continue;
          }
          for (const plane of cut.keep) {
            const [inside, outside] = split(poly, plane);
            if (outside) next.push(outside);
            poly = inside;
            if (!poly) break;
          }
          if (poly) out[c].push(poly);
        }
        pending = next;
      });
      rest.push(...pending);
    }
    const material = mesh.material;
    list.forEach((cut, c) => {
      if (!out[c].length) return console.warn(`Model cut "${cut.name}" is empty`);
      const piece = new THREE.Mesh(geometryFrom(out[c], g), material);
      piece.name = cut.name;
      scene.add(piece);
    });
    mesh.removeFromParent();
    g.dispose();
    if (!rest.length) continue;
    const body = new THREE.Mesh(geometryFrom(rest, g), material);
    body.name = name;
    scene.add(body);
  }
}

// Each side of the fighter's tail and wing flaps moves on its own: they roll it too.
function input(s, part, side = 1) {
  switch (part.input) {
    case 'stab':
      return clamp((Number(s.elevator) || 0) + side * 0.22 * (Number(s.aileron) || 0), -1, 1);
    case 'flaperon':
      return clamp((Number(s.flaps) || 0) / 20 - side * 0.9 * (Number(s.aileron) || 0), -1, 1);
    case 'slat':
      // Two degrees up on the wheels; in the air it droops by itself as the flow comes from
      // further below.
      return s.grounded ? -0.08 : clamp(((Number(s.aoa) || 0) - 2) / 18 + (Number(s.flaps) || 0) / 45, -0.08, 1);
    case 'aileron':
      return clamp(Number(s.aileron) || 0, -1, 1);
    case 'elevator':
      return clamp(Number(s.elevator) || 0, -1, 1);
    case 'rudder':
      return clamp(Number(s.rudder) || 0, -1, 1);
    case 'steer':
      return clamp(Number(s.rudder) || 0, -1, 1) * (s.grounded ? 1 : 0);
    case 'flaps':
      return clamp((Number(s.flaps) || 0) / (part.full || 40), 0, 1);
    // Of the fighter: its doors begin to move when the legs are almost in.
    case 'legs':
    case 'doors': {
      const up = 1 - clamp(Number(s.gear ?? 1), 0, 1);
      return part.input === 'legs' ? smooth(up / 0.72) : up > SHUT ? 1 : smooth((up - 0.6) / (SHUT - 0.6));
    }
    default:
      return 0;
  }
}

function makePivot(root, node, part) {
  if (part.follows) return makeBrace(root, node, part);
  const hinge = part.hinge ?? [part.centre, part.centre.map((v, i) => v + part.axis[i])];
  const a = new THREE.Vector3(...hinge[0]),
    b = new THREE.Vector3(...hinge[1]);
  const pivot = new THREE.Group();
  pivot.name = `${node.name} pivot`;
  pivot.position.copy(a);
  root.add(pivot);
  root.updateMatrixWorld(true);
  pivot.attach(node);
  return {
    pivot,
    node,
    part,
    axis: b.sub(a).normalize(),
    base: pivot.position.clone(),
    slide: part.slide && new THREE.Vector3(...part.slide),
    angle: 0,
  };
}

// A strut fixed at `centre`, whose other end stays on a leg while that folds: it turns to
// face the place and is drawn in along its length.
function makeBrace(root, node, part) {
  const pivot = new THREE.Group(),
    base = new THREE.Vector3(...part.centre),
    to = new THREE.Vector3(...part.to),
    along = to.clone().sub(base),
    ahead = new THREE.Vector3(0, 0, 1);
  pivot.name = `${node.name} pivot`;
  pivot.position.copy(base);
  pivot.quaternion.setFromUnitVectors(ahead, along.clone().normalize());
  root.add(pivot);
  root.updateMatrixWorld(true);
  pivot.attach(node);
  const length = along.length(),
    now = new THREE.Vector3();
  return {
    pivot, node, part, base, angle: 0,
    follow(leg) {
      now.copy(to).sub(leg.base).applyQuaternion(leg.pivot.quaternion).add(leg.base).sub(base);
      pivot.scale.z = now.length() / length;
      pivot.quaternion.setFromUnitVectors(ahead, now.normalize());
    },
  };
}

// A translucent disc for a fast propeller, facing along its axis.
function blurDisc(p) {
  const material = new THREE.MeshBasicMaterial({
    color: 0x1a1c1f,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const disc = new THREE.Mesh(new THREE.RingGeometry(0.12, p.part.blur, 48, 1), material);
  disc.name = 'propeller disc';
  disc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), p.axis);
  disc.visible = false;
  p.pivot.add(veil(disc));
  return disc;
}

let halo;
function lightMarker(light) {
  if (!halo) {
    const ctx = easel(64, 64);
    const gradient = ctx.createRadialGradient(32,32,0,32,32,32);
    gradient.addColorStop(0,'white');
    gradient.addColorStop(.22,'rgba(255,255,255,.32)');
    gradient.addColorStop(1,'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0,0,64,64);
    halo = finished(new THREE.CanvasTexture(ctx.canvas));
  }
  const glow = veil(new THREE.Sprite(new THREE.SpriteMaterial({
    map:halo, color:light.color, blending:THREE.AdditiveBlending, depthWrite:false
  })));
  const spread = light.size * (light.kind === 'nav' ? 11 : 22);
  glow.scale.setScalar(spread);
  const material = new THREE.MeshBasicMaterial({ color: light.color, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(light.size ?? 0.09, 12, 8), material);
  mesh.position.set(...light.at);
  mesh.name = `${light.kind} light`;
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.add(glow);
  return { mesh, glow, spread, light, material, colour: new THREE.Color(light.color) };
}

// Imported materials get sky reflections, and paint a clearcoat. Converted
// specular-glossiness files arrive with specular switched off; restore it.
function upgradeMaterial(material, paint) {
  if (!material?.isMeshStandardMaterial) return material;
  material.envMapIntensity = 1;
  if (material.isMeshPhysicalMaterial && material.ior > 3) {
    material.ior = 1.5;
    material.specularIntensity = 1;
    material.specularColor.setRGB(1, 1, 1);
  }
  const name = (material.name || '').toLowerCase();
  if (/glass|window|canopy|windshield|windscreen/.test(name)) {
    material.transparent = true;
    material.opacity = Math.min(material.opacity, 0.35);
    material.roughness = Math.min(material.roughness, 0.08);
    material.depthWrite = false;
  } else if (paint?.name.test(material.name) && material.isMeshPhysicalMaterial) {
    Object.assign(material, paint.set);
    if (material.map) material.map.anisotropy = 16;
  }
  return material;
}

// Give reflected scenery more contrast without boosting direct sun glints
// or washing out the livery with extra diffuse sky light.
function polish(shader) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <lights_fragment_end>',
    `#include <lights_fragment_end>
     #ifdef USE_CLEARCOAT
       // The polished finish picks up a cooler sky along the curved edges.
       float grazingCoat=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
       clearcoatSpecularIndirect *= mix(vec3(1.85),vec3(1.94,2.01,2.08),grazingCoat*grazingCoat);
     #endif`
  );
}

// Pane centres measured on the 4096 px diffuse atlas. Both sides share
// the same X coordinates. Gaps at exits and blanked panes are intentional.
const PANES = [
  [
    496,532,568,601,635,670,704,738,774,810,845,880,
    1087,1121,1156,1190,1224,1260,1295,1331,1368,1404,1439,1473,1507,1541,1576,1609,1645,1681,1717,
    1942,1979,2017,2052,2088,2121,2155,2189,2224,2258,2293,2329,2365,
    2573,2608,2641,2675,2709,2744,2778,2813,2849,2885
  ],
  [
    774,809,845,878,912,947,981,1015,1051,1086,1122,
    1472,1505,1536,1570,1604,1639,1673,1708,1744,1780,1817,1852,1888,1922,1956,1990,2025,2058,2094,2130,2166,
    2330,2364,2398,2432,2467,2500,2536,2572,2608,2818,2852,2885
  ],
];
const ROWS = [40, 275];
function windowMask() {
  const width = 3072, height = 320;
  const pixels = new Uint8Array(width * height * 2);
  // Which window each column belongs to, and the distance from its centre.
  const ids = new Uint8Array(width * 2 * 2);
  PANES.forEach((centres, deck) => centres.forEach((cx, i) => {
    for (let x = -16; x < 17; x++) {
      const at = 2 * (deck * width + cx + x);
      ids[at] = i + 1;
      ids[at + 1] = x + 64;
    }
    for (let y = -14; y < 14; y++) for (let x = -8; x < 8; x++) {
      const radius = Math.hypot(x + .5, Math.max(0, Math.abs(y + .5) - 6));
      const index = 2 * ((ROWS[deck] + y) * width + cx + x);
      pixels[index] = pixels[index + 1] = Math.round(255 * clamp(8 - radius, 0, 1));
    }
  }));
  const mask = new THREE.DataTexture(pixels, width, height, THREE.RGFormat);
  mask.generateMipmaps = true;
  mask.minFilter = THREE.LinearMipmapLinearFilter;
  mask.magFilter = THREE.LinearFilter;
  mask.needsUpdate = true;
  const owner = new THREE.DataTexture(ids, width, 2, THREE.RGFormat);
  owner.needsUpdate = true;
  return { mask, owner };
}

const GLAZING = `
 vec2 atlas=vMapUv*4096.;
 float sideOffset=step(1600.,atlas.y);
 vec2 strip=atlas-vec2(0.,620.+1707.5*sideOffset);
 float pane=texture2D(panes,strip/vec2(3072.,320.)).r;
 float windshield=(1.-smoothstep(.045,.135,dot(livery,vec3(.2126,.7152,.0722))))
  *step(-3.45,vE.y)*step(vE.y,-1.70)*step(vE.z,-31.3)*step(-35.4,vE.z);
 float glazing=max(pane,windshield);
 vec3 eView=normalize(mat3(uToE)*inverseTransformDirection(normalize(vViewPosition),viewMatrix));
 if(strip.y>10.&&strip.y<310.&&(strip.y<70.||strip.y>245.)&&strip.x>0.&&strip.x<3072.){
  int deck=strip.y>157.?1:0;
  vec2 own=texelFetch(paneOwner,ivec2(int(strip.x),deck),0).rg*255.;
  int seat=int(own.x+.5)-1;
  if(seat>=0){
   int row=deck+(sideOffset>.5?2:0);
   vec4 cabinLight=texelFetch(paneLight,ivec2(seat,row),0);
   cabinLight.rgb*=cabinLight.rgb;
   vec2 w=vec2(own.y-64.+fract(strip.x),strip.y-(deck==1?275.:40.))/vec2(8.,14.);
   float px=max(fwidth(atlas.x),fwidth(atlas.y));
   // Close by, the outline is worked out here: the mask alone would show its pixels.
   float rim=length(vec2(w.x*8.,max(0.,abs(w.y*14.-1.5)-8.2)))-7.6;
   pane=mix(pane,1.-smoothstep(-px*.6,px*.6,rim),1.-smoothstep(1.,2.5,px));
   glazing=max(pane,windshield);
   float frame=(1.-smoothstep(1.5,3.,px))*(1.-pane)*(1.-smoothstep(2.3-px*.5,2.3+px*.5,rim));
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.50,.51,.52),frame);
   roughnessFactor=mix(roughnessFactor,.34,frame);metalnessFactor=mix(metalnessFactor,.7,frame);skinCoat*=1.-frame;
   // The glass sits a little inside the skin.
   float ledge=exp(-pow((rim+.2)/1.1,2.))*(1.-smoothstep(.6,1.6,px));
   diffuseColor.rgb*=1.-.45*ledge;
   float close=1.-smoothstep(3.,9.,px);
   float edge=1.-2.02*cabinLight.a;
   float blind=smoothstep(edge-px/14.-.03,edge+px/14.+.03,w.y+.01)*step(.003,cabinLight.a);
   // Through the glass into the cabin, in metres: x towards the nose, y up.
   vec2 lean=vec2(eView.z,-eView.y)/max(abs(eView.x),.3);
   vec2 into=vec2(-w.x*.148,(w.y*14.-1.5)*.0118);
   vec3 lamp=cabinLight.rgb*cabin;
   vec3 room=seatedGuest(into,lean,texelFetch(guests,ivec2(seat,row),0),texelFetch(guests,ivec2(seat,row+4),0),
    texelFetch(guests,ivec2(seat,row+8),0),lamp,texelFetch(paneGlow,ivec2(seat,row),0).rgb*cabin,uDeck.z,px*.0185);
   // The moulded lining round the window hides the edges from the side.
   vec2 wall=into+lean*.075;
   float reveal=smoothstep(-.012,.012,length(vec2(wall.x,max(0.,abs(wall.y)-.10)*1.57))-.150)*close;
   room=mix(room,vec3(.62,.61,.58)*(lamp*1.1+vec3(.12)*uDeck.z),reveal);
   vec3 shade=vec3(.50,.485,.45)*(1.-.10*close*ebb(.10,.0,abs(w.y-edge-.12)));
   diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.018),shade,blind),pane);
   // A shut blind still leaks a thread of light round its edge.
   float leak=.035+.25*close*smoothstep(.80,.98,max(abs(w.x),abs(w.y)*.97));
   totalEmissiveRadiance+=mix(room,lamp*leak,blind)*pane;
  }
 }
 if(windshield>.02){
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.006),windshield);
  float blade=wiperBlade(vE)*uBlade.y;
  vec3 inside=flightDeck(vE,-eView);
  totalEmissiveRadiance+=inside*windshield*.8*(1.-blade);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.02),blade);
  roughnessFactor=mix(roughnessFactor,.6,blade*windshield);
 }
 roughnessFactor=mix(roughnessFactor,.085,glazing);
 skinCoat=mix(skinCoat,1.,glazing);
 #include <lights_physical_fragment>
 material.specularColor=mix(material.specularColor,vec3(.085,.107,.13),glazing);
 material.clearcoatRoughness=mix(material.clearcoatRoughness,.065,glazing);`;

// The A380 was exported as one diffuse atlas. Use the original UVs and
// airframe coordinates to limit glazing to dark pixels on the two decks.
function finishAirbus(scene, shade) {
  const skin = scene.getObjectByName(A380).material;
  const gear = skin.clone();
  gear.name = 'A380 undercarriage';
  gear.clearcoat = 0;
  gear.ior = 1.46;
  gear.roughness = 0.74;
  gear.envMapIntensity = 0.65;
  scene.traverse((node) => {
    if (node.isMesh && (node.name === GEAR || node.name.startsWith('gear_'))) node.material = gear;
  });
  skin.map.anisotropy = 16;
  const uniforms = airframeUniforms('a380');
  const life = new Cabin(PANES.map((p) => p.map((x) => x * 0.0185)));
  const lightMap = new THREE.DataTexture(life.lights, COLUMNS, 4, THREE.RGBAFormat),
    glowMap = new THREE.DataTexture(life.glow, COLUMNS, 4, THREE.RGBAFormat),
    guestMap = new THREE.DataTexture(life.people.poses, COLUMNS, 12, THREE.RGBAFormat, THREE.FloatType);
  const { mask, owner } = windowMask();
  const glass = {
    cabin: { value: 0 },
    panes: { value: mask },
    paneOwner: { value: owner },
    paneLight: { value: lightMap },
    paneGlow: { value: glowMap },
    guests: { value: guestMap },
    uCrew: { value: life.crew.out },
    uDeck: { value: new THREE.Vector4() },
    uAlert: { value: new THREE.Vector3() },
    uBlade: { value: new THREE.Vector4() },
  };
  const frame = RIGS.a380.frame;
  weatherproof(gear, uniforms, { type: 'a380', key: 'gear', extra: (shader) => gearDetail(shader, frame, shade) });
  weatherproof(skin, uniforms, {
    type: 'a380',
    key: 'skin',
    extra(shader) {
      polish(shader);
      Object.assign(shader.uniforms, glass);
      shader.fragmentShader = `uniform float cabin; uniform sampler2D panes, paneOwner, paneLight, paneGlow; uniform highp sampler2D guests;\n${FLIGHT_DECK}\n${CABIN_PEOPLE}\n` + shader.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n vec3 livery=diffuseColor.rgb;')
        .replace('#include <lights_physical_fragment>', GLAZING);
      skinDetail(shader, frame, shade);
    },
  });
  return { uniforms, glass, life, lightMap, glowMap, guestMap, textures: [mask, owner, lightMap, glowMap, guestMap, shade], depth: bentDepth(uniforms), inner: lining(uniforms, 'a380') };
}

// The Cessna's paint outside, and again on the copy seen from its own cockpit.
const cessna = {};
export function finishCessna(material, uniforms) {
  return weatherproof(material, uniforms, {
    key: 'cessna',
    extra(shader) {
      polish(shader);
      cessnaDetail(shader, cessna.shade, cessna.marks);
    },
  });
}

// Intake centres in the baked airframe frame, in engine order from port to starboard.
const fans = [[-25.691,3.856,3.015],[-14.8253,2.76778,-4.715],
  [14.8253,2.76778,-4.715],[25.691,3.856,3.015]];
function separateFans(scene, uniforms) {
  const body = scene.getObjectByName(A380);
  const src = body.geometry, p = src.attributes.position;
  const blades = fans.map(() => []), rest = [];
  for (let i=0; i<p.count; i+=3) {
    const x = p.getX(i);
    const k = x < -20 ? 0 : x < 0 ? 1 : x < 20 ? 2 : 3;
    const [cx,cy,cz] = fans[k];
    let rotating = true;
    for (let j=i; j<i+3; j++) {
      const z = p.getZ(j)-cz;
      if (z < -.365 || z > .14 || (p.getX(j)-cx)**2+(p.getY(j)-cy)**2 > 1.555**2) {
        rotating = false;
        break;
      }
    }
    (rotating ? blades[k] : rest).push(i,i+1,i+2);
  }
  src.setIndex(rest);
  const metal = new THREE.MeshStandardMaterial({map:body.material.map, metalness:.72, roughness:.30, envMapIntensity:.78, side:THREE.DoubleSide});
  // The nacelles bend with the wing in the shader; the blades must go with them.
  weatherproof(metal, uniforms, { type: 'a380', key: 'fan', extra: fanDetail });
  blades.forEach((ids,k) => {
    const g = new THREE.BufferGeometry();
    for (const [name,attr] of Object.entries(src.attributes)) {
      const n = attr.itemSize, values = new Float32Array(ids.length*n);
      ids.forEach((id,i) => {
        for (let j=0;j<n;j++) values[i*n+j]=attr.array[id*n+j];
      });
      g.setAttribute(name,new THREE.BufferAttribute(values,n));
    }
    const rotor = new THREE.Mesh(g,metal);
    rotor.name = 'fan'+k;
    rotor.position.fromArray(fans[k]);
    g.translate(...fans[k].map(v => -v));
    scene.add(rotor);
  });
}

// The wing is an empty shell: give each spoiler a bay floor to lift away from,
// so that raising it does not open a hole onto the sky.
function floorSpoilerBays(scene, uniforms) {
  const floor = new THREE.MeshStandardMaterial({ color: 0x4a4f52, roughness: 0.82, metalness: 0.1, side: THREE.DoubleSide });
  weatherproof(floor, uniforms, { type: 'a380', key: 'bay' });
  for (const panel of scene.children.filter((o) => o.name.startsWith('spoiler_'))) {
    const bay = new THREE.Mesh(panel.geometry.clone().translate(0, -0.12, 0), floor);
    bay.name = panel.name.replace('spoiler', 'bay');
    scene.add(bay);
  }
}

function prepare(type, rig) {
  if (!cache.has(type)) {
    const { cuts, parts } = expand(rig);
    cache.set(
      type,
      (rig.build ? Promise.resolve([rig.build(), null]) : Promise.all([loader.loadAsync(rig.url), shadeTexture(type)])).then(async ([gltf, shade]) => {
        const pictures = shade ? [shade] : [];
        gltf.scene.traverse((o) => pictures.push(...Object.values(o.material ?? {}).filter((v) => v?.isTexture)));
        await compressed(pictures);
        // Paint needs the physical material; convert standard ones up front.
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          const m = o.material;
          if (rig.paint?.name.test(m?.name) && m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial) {
            const physical = new THREE.MeshPhysicalMaterial();
            THREE.MeshStandardMaterial.prototype.copy.call(physical, m);
            physical.name = m.name;
            o.material = physical;
          }
          o.material = upgradeMaterial(o.material, rig.paint);
        });
        applyCuts(gltf.scene, cuts);
        let skin;
        if (type === 'a380') {
          skin = finishAirbus(gltf.scene, shade);
          separateFans(gltf.scene, skin.uniforms);
          floorSpoilerBays(gltf.scene, skin.uniforms);
          addFittings(gltf.scene, rig.frame, (m, extra) => weatherproof(m, skin.uniforms, { type: 'a380', key: 'fittings', extra }));
        } else if (type === 'f16') skin = fighterSkin(gltf.scene);
        else {
          cessna.shade = shade;
          cessna.marks = marksTexture();
          skin = { uniforms: airframeUniforms('c172'), textures: [shade, cessna.marks], dials: [] };
          markRest(gltf.scene, rig.frame);
          addCessnaFittings(gltf.scene, rig.frame, (m, extra) => weatherproof(m, skin.uniforms, { key: 'fittings', extra }));
          skin.depth = bentDepth(skin.uniforms, 'c172');
          skin.inner = lining(skin.uniforms, 'c172');
          const seen = new Set();
          gltf.scene.traverse((o) => {
            const m = o.material;
            if (!o.isMesh || seen.has(m)) return;
            seen.add(m);
            if (rig.paint.name.test(m.name)) finishCessna(m, skin.uniforms);
            else if (m.name === 'Glass_MAT') finishGlass(m);
            // Dials and avionics glow through the windows at night.
            if (/^(Static_Display|Cessna_Interior_Meter)/.test(o.name) && m.map) {
              m.emissive.set(0xffffff);
              m.emissiveMap = m.map;
              m.emissiveIntensity = 0;
              skin.dials.push(m);
            }
            if (!m.transparent && !m.customProgramCacheKey().startsWith('airframe-')) marked(m, skin.uniforms);
          });
        }
        return { gltf, parts, skin };
      }).catch((error) => {
        cache.delete(type);
        throw error;
      }),
    );
  }
  return cache.get(type);
}

// Meshes of the airframe itself: painted skin, undercarriage, fans and bays.
function painted(model, rig, all = false) {
  const out = [];
  model.traverse((o) => {
    if (!o.isMesh || o.name === 'inner skin' || !o.material.customProgramCacheKey().startsWith('airframe-')) return;
    if (o.material.isMeshBasicMaterial) return;
    if (all || rig.paint.name.test(o.material.name)) out.push(o);
  });
  return out;
}

export async function loadModel(type) {
  const rig = RIGS[type];
  if (!rig) throw new Error(`No model for ${type}`);
  const { gltf, parts: partList, skin } = await prepare(type, rig);
  const model = gltf.scene.clone(true);
  model.position.set(...rig.frame.origin).multiplyScalar(-1);
  const root = new THREE.Group();
  root.name = `${type} model`;
  if (rig.frame.axes) root.scale.fromArray(rig.frame.axes);
  else root.scale.setScalar(rig.frame.scale);
  root.rotation.y = rig.frame.yaw;
  root.add(model);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const transparent = [o.material].flat().some((m) => m.transparent);
    o.castShadow = o.receiveShadow = !transparent;
    if (transparent) veil(o);
    if (skin.depth) o.customDepthMaterial = skin.depth;
  });
  // The inside of the skin, drawn only once there are holes to see it through.
  const inside = [];
  for (const o of painted(model, rig)) {
    const wall = new THREE.Mesh(o.geometry, skin.inner);
    wall.name = 'inner skin';
    wall.receiveShadow = true;
    o.add(wall);
    inside.push(wall);
  }
  const parts = [],
    discs = [];
  for (const part of partList) {
    for (const name of part.nodes) {
      const node = model.getObjectByName(name);
      if (!node) {
        console.warn(`Model ${type}: node "${name}" not found`);
        continue;
      }
      const p = makePivot(model, node, part);
      if (part.blur) p.disc = blurDisc(p);
      if (p.disc) discs.push(p.disc);
      parts.push(p);
    }
  }
  const people = type === 'c172' ? new CessnaPeople(model, rig.frame) : null;
  const lights = rig.lights.map(lightMarker);
  const dome = new THREE.PointLight(0xffca87,0,2.4);
  dome.position.set(0,1.82,.25);
  // Light from the instrument panel, spilling aft over the front seats.
  const panelGlow = new THREE.PointLight(0xffffff,0,1.9);
  panelGlow.position.set(0,1.86,.5);
  if (type === 'c172') model.add(dome, panelGlow);
  // Every lamp in the aircraft frame, where the paint shader lights from.
  const { uniforms, glass, life } = skin;
  if (people) marked(people.material, uniforms);
  const jet = type === 'a380',
    burner = type === 'f16' ? new Afterburner(model) : null;
  const scale = rig.frame.axes ?? [rig.frame.scale, rig.frame.scale, rig.frame.scale];
  const turn = rig.frame.yaw ? -1 : 1;
  const inFrame = (at) => new THREE.Vector3(...at.map((v, i) => (v - rig.frame.origin[i]) * scale[i] * (i === 1 ? 1 : turn)));
  const lamps = [...rig.lights, ...(rig.spots ?? [])].slice(0, LAMPS).map((light, i) => {
    const at = inFrame(light.at);
    if (light.kind === 'beacon' && jet) at.y += light.at[1] > 6 ? 0.45 : -0.45;
    uniforms.uLampAt.value[i].set(at.x, at.y, at.z, by(type, 1.6, 0.05, 0.03));
    if (light.to) {
      const aim = inFrame(light.to).sub(at).normalize();
      uniforms.uLampAim.value[i].set(aim.x, aim.y, aim.z, light.cone);
    }
    return { light, at, power: light.throw ?? rig.throws[light.kind] ?? 0, colour: new THREE.Color(light.color), out: uniforms.uLampColour.value[i] };
  });
  const still = { bend: by(type, [1.4, 1.4], [0.03, 0.03], [0.056, 0.056]), wave: [0, 0], twist: [0, 0] };
  let wing = still;
  const bend = (x, z = 0) => wingOffset(type, wing, x, z);
  // Whether the part of the airframe at a point (aircraft frame) is still there.
  const whole = [];
  let lost = whole;
  let torn = whole;
  // A lamp may sit just below the skin it belongs to.
  const intact = (x, y, z) => !torn.some((r) => inRegion(r, x, y, z) || inRegion(r, x, y + (jet ? 2 : 0.2), z));
  const nodesOf = new Map(parts.map((p) => [p.node.name, p]));
  let warm = 3;
  const state = new SkinState();
  const flash = { strobe: 0, beacon: 0 };
  let flight = null,
    cabinTick = 0,
    deckDome = 0,
    panels = 0,
    droop = null;
  const rotors = type !== 'a380' ? [] : fans.map((_,i) => {
    const rotor = model.getObjectByName('fan'+i);
    const blur = new THREE.Mesh(new THREE.RingGeometry(.54,1.515,64),
      bendWithWing(new THREE.MeshBasicMaterial({color:0x303741,transparent:true,depthWrite:false,side:THREE.DoubleSide}), uniforms));
    blur.position.z = -.112;
    rotor.add(veil(blur));
    discs.push(blur);
    return {rotor,blur};
  });
  for (const l of lights) {
    model.add(l.mesh);
    l.place = inFrame(l.light.at);
  }
  let time = 0;
  const rotation = new THREE.Quaternion();
  // env: weather, daylight, height, nearby city and so on, gathered in view.js.
  function update(s, dt, daylight = 1, env = {}) {
    const step = clamp(Number(dt) || 0, 0, 0.25);
    const { wx = null, rainShare = 0, mist = 0, wiper = null } = env;
    const power = s.electrical ? 1 : 0,
      night = 1 - daylight;
    if (flight !== s) {
      flight = s;
      state.reset();
      life?.reset();
      people?.reset();
      cabinTick = 1;
      panels = s.spoiler ? (s.grounded ? 1 : 0.55) : 0;
      droop = null;
    }
    // Spoilers travel at the rate the flight model uses: full on the ground, part way as speedbrakes.
    const raised = s.spoiler ? (s.grounded ? 1 : 0.55) : 0;
    panels += clamp(raised - panels, -0.9 * step, 0.9 * step);
    if (type === 'f16') {
      const goal = input(s, { input: 'slat' });
      droop = droop === null ? goal : droop + clamp(goal - droop, -1.2 * step, 1.2 * step);
    }
    state.update(s, wx, rainShare, step);
    uniforms.uSkin.value.set(state.wet, clamp((s.ice || 0) * 1.6, 0, 1), state.snow, state.rain || 0);
    uniforms.uRush.value.set(state.run, clamp(((s.ias || 0) - 25) / 90, 0, 1));
    uniforms.uClock.value = time;
    wing = s.wing ?? still;
    uniforms.uFlex.value.set(wing.bend[0], wing.bend[1], wing.wave[0], wing.wave[1]);
    const set = s.strain ?? [0, 0];
    uniforms.uTwist.value.set(wing.twist[0], wing.twist[1], set[0], set[1]);
    if (lost !== (s.lost ?? whole)) {
      lost = s.lost ?? whole;
      for (const p of parts) p.gone = false;
      for (const n of lost) for (const name of AIRFRAME[type].parts[n].nodes ?? []) if (nodesOf.has(name)) nodesOf.get(name).gone = true;
    }
    torn = s.torn ?? whole;
    showDamage(uniforms, type, s, torn);
    // Drawn for the first few frames too, so the shader is ready when needed.
    const open = uniforms.uCuts.value > 0 || warm-- > 0;
    for (const wall of inside) wall.visible = open;
    if (jet) {
      cabinTick += step;
      if (cabinTick >= 0.1) {
        life.update(s, { ...env, daylight }, cabinTick);
        skin.lightMap.needsUpdate = skin.glowMap.needsUpdate = true;
        cabinTick = 0;
      }
      life.move(s, step);
      skin.guestMap.needsUpdate = true;
      glass.cabin.value = 0.95 - 0.8 * daylight;
      // Crews work in a dark flight deck. The dome is for the gate, and for
      // storms, when bright light protects their eyes from lightning.
      const parked = s.grounded && (s.groundSpeed || 0) < 1 && s.brake;
      const dark = env.storm > 0.3 ? 1 : parked ? 0.85 : s.grounded ? 0.05 : 0.02;
      deckDome += (power * night * (s.cabinLights ? dark : dark * 0.15) - deckDome) * (1 - Math.exp(-step * 2.5));
      const screens = power * (s.avionics ? 1 : 0.12) * (0.5 + 0.25 * daylight) * (0.97 + 0.03 * Math.sin(time * 5.3));
      glass.uDeck.value.set(deckDome * 1.15, screens, daylight, time);
      const failed = Object.values(s.failures || {}).some(Boolean);
      const blink = time % 1 < 0.55 ? power : 0;
      if (s.warning) glass.uAlert.value.set(0.55, 0.05, 0.02).multiplyScalar(blink * (0.35 + 0.65 * night));
      else if (failed) glass.uAlert.value.set(0.42, 0.22, 0.02).multiplyScalar(blink * (0.3 + 0.5 * night));
      else glass.uAlert.value.set(0, 0, 0);
      glass.uBlade.value.set(wiper ? wiper.angle : 1.45, 1, 0, 0);
    } else if (burner) burner.update(s, time, step, daylight, env);
    else {
      people.update({ ...s, agl: env.agl }, step);
      dome.intensity = power && s.cabinLights ? 0.25 + 1.35 * night : 0;
      const screens = power && s.avionics ? night : 0;
      panelGlow.intensity = screens * 0.16 + (power && s.warning && time % 1 < 0.55 ? 0.12 * night : 0);
      panelGlow.color.setHex(s.warning && time % 1 < 0.55 ? 0xff5a30 : 0xbfe0ff);
      for (const m of skin.dials) m.emissiveIntensity = screens * 0.5;
    }
    rotors.forEach(({rotor,blur},i) => {
      const spool = Math.max(s.engines[i],clamp(s.ias/1800,0,.13));
      rotor.rotation.z = (rotor.rotation.z - step*spool*245) % (2*Math.PI);
      blur.material.opacity = .8*clamp((spool-.08)/.47,0,1);
      blur.visible = blur.material.opacity > 0;
    });
    time = (time + step) % 60;
    for (const p of parts) {
      const { part } = p;
      if (p.gone) {
        p.pivot.visible = false;
        continue;
      }
      p.pivot.visible = true;
      if (part.spin) {
        const speed = clamp(Number(s.rpm) || 0, 0, 1.2);
        // Real blade speed aliases at display rates: turn visibly slowly and
        // fade to a disc instead.
        p.angle = (p.angle + step * Math.min(speed * 4, 1) * part.spin) % (Math.PI * 2);
        p.pivot.quaternion.setFromAxisAngle(p.axis, p.angle);
        if (p.disc) {
          const blur = clamp((speed - 0.18) / 0.25, 0, 1);
          p.disc.visible = blur > 0;
          p.disc.material.opacity = 0.2 * blur;
          p.node.visible = blur < 0.85;
        }
        continue;
      }
      const value = part.input === 'spoiler' ? panels : part.input === 'slat' ? droop : input(s, part, /_L$/.test(p.node.name) ? -1 : 1);
      if (part.hideAt !== undefined) p.pivot.visible = (part.hideBy ? input(s, { input: part.hideBy }) : value) < part.hideAt;
      if (p.follow) {
        p.follow(nodesOf.get(part.follows));
        continue;
      }
      rotation.setFromAxisAngle(p.axis, value * (part.gain ?? 0.3));
      p.pivot.quaternion.copy(rotation);
      if (p.slide) p.pivot.position.copy(p.base).addScaledVector(p.slide, value);
    }
    // Strobes double-flash each second; beacons pulse at about 1 Hz.
    const t = time % 1,
      running = s.engines?.some((e) => e > 0.1);
    for (const l of lights) {
      const kind = l.light.kind;
      let on = s.lights ? 1 : 0;
      // Landing lights go with the leg that carries them: the fighter has one on each main leg.
      if (kind === 'landing') on = s.landingLights && s.gear > .85 && !lost.includes(by(type, 'gearNose', '', l.light.at[0] < 0 ? 'gearLeft' : 'gearRight')) ? 1 : 0;
      if (kind === 'beacon') on = s.beacon && (running || s.lights) ? Math.max(0, Math.sin(time * Math.PI * 2 * .95)) ** 8 : 0;
      if (kind === 'strobe') on = s.strobes && (!s.grounded || s.groundSpeed > 35) && (t < .065 || (t > .14 && t < .205)) ? 1 : 0;
      if (!s.electrical || (torn.length && !intact(l.place.x, l.place.y, l.place.z))) on = 0;
      // Fog and cloud scatter the light into a wide halo.
      l.glow.material.opacity = on * (kind === 'landing' ? 1 - 0.7 * daylight : 1);
      l.glow.scale.setScalar(l.spread * (1 + 2.6 * mist));
      l.mesh.visible = on > 0.01;
      l.material.color.copy(l.colour).multiplyScalar(on * (l.light.power ?? 30));
      l.on = on;
      l.mesh.position.y = l.light.at[1] + bend(l.place.x, l.place.z) / scale[1];
    }
    flash.strobe = Math.max(0, ...lights.filter((l) => l.light.kind === 'strobe').map((l) => l.on));
    flash.beacon = Math.max(0, ...lights.filter((l) => l.light.kind === 'beacon').map((l) => l.on));
    lamps.forEach((lamp, i) => {
      let on = lights[i]?.on ?? 0;
      const { kind } = lamp.light;
      // Logo lights stay on below 10,000 ft; scan lights check the wing for ice.
      if (kind === 'logo') on = power && s.logoLights && night > 0.4 && s.alt < 3100 ? 1 : 0;
      if (kind === 'scan') on = power && s.wingLights && night > 0.4 && (s.ice > 0.03 || (wx?.icing ?? 0) > 0.2 || (s.grounded && (s.groundSpeed || 0) < 30)) ? 1 : 0;
      lamp.out.set(lamp.colour.r, lamp.colour.g, lamp.colour.b).multiplyScalar(on * lamp.power * (kind === 'landing' ? 1 : 1 - 0.8 * daylight));
      uniforms.uLampAt.value[i].y = lamp.at.y + bend(lamp.at.x, lamp.at.z);
    });
  }
  // Places the paint's frame in the world; call once the aircraft has moved.
  function place(object, markSkin = false) {
    uniforms.uMarkSkin.value = markSkin;
    object.updateWorldMatrix(true, false);
    uniforms.uToE.value.copy(object.matrixWorld).invert();
  }
  // Builds the piece of the airframe that has just come off (an event from
  // structure.js), as a group whose origin is the middle of the piece. `at` is that
  // point in the aircraft frame.
  function shed({ name, carried, region, others }, frame) {
    const own = airframeUniforms(type),
      group = new THREE.Group(),
      inverse = new THREE.Matrix4(),
      toE = new THREE.Matrix4(),
      normal = new THREE.Matrix3(),
      v = new THREE.Vector3(),
      n = new THREE.Vector3(),
      nodes = new Set([name, ...carried].flatMap((k) => AIRFRAME[type].parts[k].nodes ?? []));
    const jag = AIRFRAME[type].jag * 1.5;
    // Upright in the frame of the break, which may run at a slant.
    const inside = (q) => inRegion(region, q.x, q.y, q.z);
    const near = region && { ...region, lo: region.lo.map((x) => x - jag), hi: region.hi.map((x) => x + jag) };
    const beside = (q) => inRegion(near, q.x, q.y, q.z);
    root.updateWorldMatrix(true, true);
    inverse.copy(frame.matrixWorld).invert();
    const bounds = new THREE.Box3(),
      meshes = [],
      materials = new Map();
    for (const o of painted(model, rig, true)) {
      let mine = nodes.has(o.name);
      if (!mine && (!region || (nodesOf.get(o.name)?.gone ?? false))) continue;
      toE.multiplyMatrices(inverse, o.matrixWorld);
      normal.getNormalMatrix(toE);
      const src = o.geometry,
        p = src.attributes.position,
        index = src.index,
        count = index ? index.count : p.count,
        out = { position: [], normal: [], uv: [] },
        // Where paint and joints belong on the whole aircraft goes along with the piece.
        noted = ['rest', 'restNormal'].filter((k) => src.attributes[k]);
      for (const k of noted) out[k] = [];
      const at = [0, 0, 0].map(() => new THREE.Vector3());
      for (let i = 0; i + 2 < count; i += 3) {
        const ids = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
        ids.forEach((id, k) => at[k].fromBufferAttribute(p, id).applyMatrix4(toE));
        if (!mine && !at.some(beside) && !beside(v.copy(at[0]).add(at[1]).add(at[2]).divideScalar(3))) continue;
        ids.forEach((id, k) => {
          out.position.push(at[k].x, at[k].y + bend(at[k].x, at[k].z), at[k].z);
          n.fromBufferAttribute(src.attributes.normal, id).applyMatrix3(normal).normalize();
          out.normal.push(n.x, n.y, n.z);
          if (src.attributes.uv) out.uv.push(src.attributes.uv.getX(id), src.attributes.uv.getY(id));
          for (const k of noted) for (let c = 0; c < src.attributes[k].itemSize; c++) out[k].push(src.attributes[k].getComponent(id, c));
        });
        for (const q of at) if (mine || inside(q)) bounds.expandByPoint(q);
      }
      if (!out.position.length) continue;
      const g = new THREE.BufferGeometry();
      for (const [k, size] of [['position', 3], ['normal', 3], ['uv', 2], ['rest', 4], ['restNormal', 3]]) if (out[k]?.length) g.setAttribute(k, new THREE.Float32BufferAttribute(out[k], size));
      if (!materials.has(o.material)) materials.set(o.material, recoat(o.material, own));
      meshes.push([g, materials.get(o.material)]);
    }
    if (!meshes.length || bounds.isEmpty()) return null;
    const at = bounds.getCenter(new THREE.Vector3()),
      size = bounds.getSize(new THREE.Vector3()),
      inner = lining(own, type),
      depth = bentDepth(own, type);
    for (const [g, material] of meshes) {
      g.translate(-at.x, -at.y, -at.z);
      const glass = material.transparent;
      for (const m of glass ? [material] : [material, inner]) {
        const mesh = new THREE.Mesh(g, m);
        mesh.castShadow = m !== inner;
        mesh.receiveShadow = true;
        mesh.customDepthMaterial = depth;
        mesh.frustumCulled = false;
        group.add(glass ? veil(mesh) : mesh);
      }
    }
    // What had gone before is missing from this piece too.
    showDamage(own, type, { dents: region ? (flight?.dents ?? []).filter((d) => beside(v.fromArray(d.at))) : [] }, region ? others : []);
    if (region) {
      own.uKeep.value = 1;
      own.uKeepLo.value.fromArray(region.lo);
      own.uKeepHi.value.fromArray(region.hi);
      own.uKeepBy.value.fromArray(region.skew);
    }
    own.uSkin.value = uniforms.uSkin.value;
    const shift = new THREE.Matrix4().makeTranslation(at.x, at.y, at.z);
    return {
      name, group, at, size, uniforms: own,
      // Paint, tears and dents are placed in the frame the piece came from.
      place() {
        group.updateMatrixWorld(true);
        own.uToE.value.copy(group.matrixWorld).invert().premultiply(shift);
      },
      dispose() {
        group.removeFromParent();
        for (const [g] of meshes) g.dispose();
        for (const m of materials.values()) m.dispose();
        inner.dispose();
        depth.dispose();
      },
    };
  }
  function dispose() {
    people?.dispose();
    burner?.dispose();
    for (const l of lights) {
      l.mesh.geometry.dispose();
      l.glow.material.dispose();
      l.material.dispose();
    }
    for (const d of discs) {
      d.geometry.dispose();
      d.material.dispose();
    }
    root.removeFromParent();
  }
  // What one can see through is drawn by itself, and needs the same light.
  root.traverse((o) => o.isLight && o.layers.enable(VEIL));
  return { root, update, place, dispose, shed, intact, bend, rig, flash, state, uniforms, life, burner };
}

// Releases the shared GPU resources of loaded models (on page teardown).
export async function disposeModels() {
  halo?.dispose();
  halo = null;
  for (const promise of cache.values()) {
    const loaded = await promise.catch(() => null);
    loaded?.skin.textures.forEach((t) => t.dispose());
    loaded?.skin.depth?.dispose();
    loaded?.skin.inner?.dispose();
    loaded?.gltf.scene.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material].flat()) {
        if (!m) continue;
        for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
        m.dispose();
      }
    });
  }
  cache.clear();
}

export { DEG };
