import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';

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
    // The file is at real scale (79.7 m span, 73 m long) with the nose at -Z.
    frame: { scale: 1, yaw: 0, origin: [0, 9.52, 7.3] },
    paint: { name: /^A380$/, set: { clearcoat: 0.55, clearcoatRoughness: 0.18, roughness: 0.42 } },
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
      { nodes: ['gear_nose'], hinge: [[0, 3.4, -24.1], [1, 3.4, -24.1]], input: 'retract', gain: 1.6, hideAt: 0.97 },
      { nodes: ['gear_wing'], mirror: 'sym', hinge: [[6.05, 4.45, -0.5], [6.05, 4.45, 1]], input: 'retract', gain: -1.55, hideAt: 0.97 },
      { nodes: ['gear_body'], mirror: 'sym', hinge: [[2.7, 4.3, 5.5], [3.7, 4.3, 5.5]], input: 'retract', gain: -1.6, hideAt: 0.97 },
    ],
    lights: [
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
  },
  c172: {
    url: 'flight-sim/models/c172.glb',
    // 0.875 gives the real 11.0 m span and 8.28 m length; nose is +Z and the
    // port wing +X in the file.
    frame: { scale: 0.875, yaw: Math.PI, origin: [0, 1.483, 0.1] },
    paint: { name: /^Body_MAT$/, set: { clearcoat: 0.45, clearcoatRoughness: 0.2 } },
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
      { kind: 'nav', at: [6.31, 2.27, 0.17], color: 0xff2a1a, size: 0.05 },
      { kind: 'nav', at: [-6.31, 2.27, 0.17], color: 0x22ff66, size: 0.05 },
      { kind: 'nav', at: [0, 1.0, -6.62], color: 0xffffff, size: 0.04 },
      { kind: 'strobe', at: [6.31, 2.27, 0.1], color: 0xffffff, size: 0.05, power: 60 },
      { kind: 'strobe', at: [-6.31, 2.27, 0.1], color: 0xffffff, size: 0.05, power: 60 },
      { kind: 'beacon', at: [0, 2.97, -5.96], color: 0xff2010, size: 0.05 },
    ],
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
      { ...p, nodes: p.nodes.map((n) => `${n}_R`) },
      {
        ...p,
        nodes: p.nodes.map((n) => `${n}_L`),
        hinge: [flipPoint(p.hinge[1]), flipPoint(p.hinge[0])],
        slide: p.slide && flipPoint(p.slide),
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

function input(s, part) {
  switch (part.input) {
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
    case 'retract':
      return 1 - clamp(Number(s.gear ?? 1), 0, 1);
    default:
      return 0;
  }
}

function makePivot(root, node, part) {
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
  disc.castShadow = disc.receiveShadow = false;
  disc.visible = false;
  p.pivot.add(disc);
  return disc;
}

function lightMarker(light) {
  const material = new THREE.MeshBasicMaterial({ color: light.color, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(light.size ?? 0.09, 12, 8), material);
  mesh.position.set(...light.at);
  mesh.name = `${light.kind} light`;
  mesh.castShadow = mesh.receiveShadow = false;
  return { mesh, light, material, colour: new THREE.Color(light.color) };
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
  }
  return material;
}

function prepare(type, rig) {
  if (!cache.has(type)) {
    const { cuts, parts } = expand(rig);
    cache.set(
      type,
      loader.loadAsync(rig.url).then((gltf) => {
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
        return { gltf, parts };
      }),
    );
  }
  return cache.get(type);
}

export async function loadModel(type) {
  const rig = RIGS[type];
  if (!rig) throw new Error(`No model for ${type}`);
  const { gltf, parts: partList } = await prepare(type, rig);
  const model = gltf.scene.clone(true);
  model.position.set(...rig.frame.origin).multiplyScalar(-1);
  const root = new THREE.Group();
  root.name = `${type} model`;
  root.scale.setScalar(rig.frame.scale);
  root.rotation.y = rig.frame.yaw;
  root.add(model);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const transparent = [o.material].flat().some((m) => m.transparent);
    o.castShadow = o.receiveShadow = !transparent;
  });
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
  const lights = rig.lights.map(lightMarker);
  for (const l of lights) model.add(l.mesh);
  let time = 0;
  const rotation = new THREE.Quaternion();
  function update(s, dt) {
    const step = clamp(Number(dt) || 0, 0, 0.25);
    time = (time + step) % 60;
    for (const p of parts) {
      const { part } = p;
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
      const value = input(s, part);
      rotation.setFromAxisAngle(p.axis, value * (part.gain ?? 0.3));
      p.pivot.quaternion.copy(rotation);
      if (p.slide) p.pivot.position.copy(p.base).addScaledVector(p.slide, value);
      if (part.hideAt !== undefined) p.pivot.visible = value < part.hideAt;
    }
    // Strobes double-flash each second; beacons pulse at about 1 Hz.
    const t = time % 1,
      running = s.engines?.some((e) => e > 0.1);
    for (const l of lights) {
      const kind = l.light.kind;
      let on = s.lights ? 1 : 0;
      if (kind === 'beacon') on = running || s.lights ? 0.15 + 0.85 * Math.max(0, Math.sin(time * Math.PI * 2 * 0.95)) ** 6 : 0;
      if (kind === 'strobe') on = s.lights && !s.grounded ? (t < 0.05 || (t > 0.12 && t < 0.17) ? 1 : 0) : 0;
      l.mesh.visible = on > 0.01;
      l.material.color.copy(l.colour).multiplyScalar(on * (l.light.power ?? 30));
    }
  }
  function dispose() {
    for (const l of lights) {
      l.mesh.geometry.dispose();
      l.material.dispose();
    }
    for (const d of discs) {
      d.geometry.dispose();
      d.material.dispose();
    }
    root.removeFromParent();
  }
  return { root, update, dispose, rig };
}

// Releases the shared GPU resources of loaded models (on page teardown).
export async function disposeModels() {
  for (const promise of cache.values()) {
    const loaded = await promise.catch(() => null);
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
