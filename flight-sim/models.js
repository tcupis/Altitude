import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';

// Imported aircraft models (CC BY 4.0, see models/CREDITS.md) prepared by
// models/prep.py into the simulator frame: metres, +X starboard, +Y up, nose -Z,
// origin at the procedural model's origin. A rig table maps named nodes to
// animated roles; any node it names but the file lacks is skipped with a warning.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DEG = Math.PI / 180;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();

// Hinges are two points in the model frame; positive angle follows the
// right-hand rule about a -> b. `input` picks the state value, `gain` maps it
// to radians, `slide` is an extra translation at full deflection (Fowler flaps).
export const RIGS = {
  a380: {
    url: 'flight-sim/models/a380.glb',
    parts: [],
    lights: [],
  },
  c172: {
    url: 'flight-sim/models/c172.glb',
    parts: [],
    lights: [],
  },
};

function input(s, part, state) {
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
    case 'spoiler':
      return state.spoiler;
    case 'gear':
      return state.gear;
    case 'door':
      return state.door;
    default:
      return 0;
  }
}

// Gear doors open first, the legs swing, then the doors close behind them.
function gearSequence(state, target, dt) {
  const legRate = 1 / 6,
    doorRate = 1 / 1.6;
  const legsMoving = Math.abs(state.gear - target) > 1e-3;
  if (legsMoving) {
    state.door = Math.min(1, state.door + dt * doorRate);
    if (state.door >= 1) state.gear += clamp(target - state.gear, -dt * legRate, dt * legRate);
  } else {
    // Main doors close again once the leg is fully up or down.
    state.door = Math.max(0, state.door - dt * doorRate);
  }
}

function makePivot(root, node, part) {
  const a = new THREE.Vector3(...part.hinge[0]),
    b = new THREE.Vector3(...part.hinge[1]);
  const pivot = new THREE.Group();
  pivot.name = `${node.name} pivot`;
  pivot.position.copy(a);
  root.add(pivot);
  root.updateMatrixWorld(true);
  pivot.attach(node);
  return { pivot, node, part, axis: b.sub(a).normalize(), base: pivot.position.clone(), slide: part.slide && new THREE.Vector3(...part.slide) };
}

function lightMarker(light) {
  const material = new THREE.MeshBasicMaterial({ color: light.color, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(light.size ?? 0.09, 12, 8), material);
  mesh.position.set(...light.at);
  mesh.name = `${light.kind} light`;
  mesh.castShadow = mesh.receiveShadow = false;
  return { mesh, light, material, colour: new THREE.Color(light.color) };
}

// Physical upgrades for imported PBR materials: env reflections, clearcoat paint.
function upgradeMaterial(material) {
  if (!material?.isMeshStandardMaterial) return material;
  material.envMapIntensity = 1;
  const name = (material.name || '').toLowerCase();
  if (/glass|window|canopy|windshield|windscreen/.test(name)) {
    material.transparent = true;
    material.opacity = Math.min(material.opacity, 0.35);
    material.roughness = Math.min(material.roughness, 0.08);
    material.depthWrite = false;
  }
  return material;
}

export async function loadModel(type) {
  const rig = RIGS[type];
  if (!rig) throw new Error(`No model for ${type}`);
  if (!cache.has(type)) cache.set(type, loader.loadAsync(rig.url));
  const gltf = await cache.get(type);
  const root = gltf.scene.clone(true);
  root.name = `${type} model`;
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(upgradeMaterial) : upgradeMaterial(o.material);
    const transparent = [o.material].flat().some((m) => m.transparent);
    o.castShadow = o.receiveShadow = !transparent;
  });
  const parts = [];
  for (const part of rig.parts) {
    for (const name of part.nodes) {
      const node = root.getObjectByName(name);
      if (!node) {
        console.warn(`Model ${type}: node "${name}" not found for ${part.role}`);
        continue;
      }
      if (part.spin) parts.push({ node, part, angle: 0 });
      else parts.push(makePivot(root, node, part));
    }
  }
  const lights = rig.lights.map(lightMarker);
  for (const l of lights) root.add(l.mesh);
  const state = { gear: 1, door: 0, spoiler: 0, time: 0 };
  const rotation = new THREE.Quaternion();
  function update(s, dt) {
    const step = clamp(Number(dt) || 0, 0, 0.25);
    state.time = (state.time + step) % 60;
    gearSequence(state, clamp(Number(s.gear ?? 1), 0, 1), step);
    state.spoiler += clamp((s.spoiler ? 1 : 0) - state.spoiler, -step * 1.5, step * 1.5);
    for (const p of parts) {
      const { part } = p;
      if (part.spin) {
        const speed = part.input === 'rpm' ? Number(s.rpm ?? s.engines?.[0] ?? 0) : Number(s.engines?.[part.engine] ?? 0);
        p.angle = (p.angle + step * clamp(speed, 0, 1.2) * part.spin) % (Math.PI * 2);
        p.node.rotation[part.axis ?? 'z'] = p.angle;
        if (part.hideAbove !== undefined) p.node.visible = speed < part.hideAbove;
        continue;
      }
      let value = input(s, part, state);
      if (part.curve) value = part.curve(value, state);
      rotation.setFromAxisAngle(p.axis, value * (part.gain ?? 0.3));
      p.pivot.quaternion.copy(rotation);
      if (p.slide) p.pivot.position.copy(p.base).addScaledVector(p.slide, value);
    }
    // Strobes double-flash each second; beacons pulse at about 1 Hz.
    const t = state.time % 1;
    for (const l of lights) {
      const kind = l.light.kind;
      let on = Boolean(s.lights) || kind === 'beacon' ? 1 : 0;
      if (kind === 'beacon') on = s.engines?.some((e) => e > 0.1) || s.lights ? 0.15 + 0.85 * Math.max(0, Math.sin(state.time * Math.PI * 2 * 0.95)) ** 6 : 0;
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
    root.removeFromParent();
  }
  return { root, update, dispose, rig };
}

// Releases the shared GPU resources of loaded models (on page teardown).
export async function disposeModels() {
  for (const promise of cache.values()) {
    const gltf = await promise.catch(() => null);
    gltf?.scene.traverse((o) => {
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
