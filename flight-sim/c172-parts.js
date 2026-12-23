import * as THREE from 'three';
import { hose, looks, merge, tube } from './a380-parts.js';

// Small fittings the Cessna model leaves out. Positions are in aircraft metres at rest
// (x starboard, y up, nose -z), on the group that cabinSpace() makes.
const V = (...p) => new THREE.Vector3(...p);
const PAINT = [0.62, 0.62, 0.61, 0.35, 0], STEEL = [0.36, 0.37, 0.38, 0.42, 0.7], CHROME = [0.8, 0.81, 0.83, 0.14, 1],
  RUBBER = [0.022, 0.022, 0.024, 0.75, 0], DARK = [0.035, 0.035, 0.04, 0.6, 0.2], ALLOY = [0.42, 0.43, 0.43, 0.5, 0.75],
  BRASS = [0.42, 0.34, 0.2, 0.4, 0.8], LENS = [0.75, 0.78, 0.8, 0.05, 0.9], RED = [0.45, 0.02, 0.02, 0.5, 0];
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const ring = (r, thick, x, y, z) => new THREE.TorusGeometry(r, thick, 6, 16).translate(x, y, z);

/** A group whose own axes are the aircraft frame, inside a model turned and scaled by its rig. */
export function cabinSpace(model, frame, name) {
  const g = new THREE.Group();
  g.name = name;
  g.position.fromArray(frame.origin);
  g.rotation.y = -frame.yaw;
  g.scale.setScalar(1 / frame.scale);
  model.add(g);
  return g;
}

function fittings() {
  const out = [];
  // The pitot head hangs under the port wing, out of the propeller's wash.
  out.push([tube(V(-2.86, 0.58, -0.02), V(-2.86, 0.452, -0.04), 0.011, 0.009, 10), PAINT]);
  out.push([tube(V(-2.86, 0.45, -0.03), V(-2.86, 0.45, -0.19), 0.0095, 0.0075, 12), STEEL]);
  out.push([tube(V(-2.86, 0.45, -0.19), V(-2.86, 0.45, -0.192), 0.0045, 0.0045, 8), DARK]);
  // Stall warning scoop in the port leading edge.
  out.push([box(0.05, 0.022, 0.012, -1.62, 0.612, -0.352), DARK]);
  for (const s of [-1, 1]) {
    // Rings for the tie-down ropes, beside the struts.
    out.push([tube(V(2.62 * s, 0.56, 0.06), V(2.62 * s, 0.525, 0.06), 0.006), STEEL], [ring(0.017, 0.0036, 2.62 * s, 0.51, 0.06), STEEL]);
    // Drains to take a sample of fuel from.
    for (const [x, z] of [[0.98, 0.33], [1.15, -0.02]]) out.push([tube(V(x * s, 0.52, z), V(x * s, 0.483, z), 0.012, 0.008, 10), ALLOY]);
    // Tracks that the flaps run on, and the rod that pushes each of them.
    for (const x of [0.86, 1.56, 2.3]) {
      out.push([box(0.006, 0.05, 0.27, x * s, 0.482, 0.70), ALLOY], [box(0.022, 0.012, 0.05, x * s, 0.505, 0.62), ALLOY]);
      out.push([tube(V(x * s - 0.011, 0.468, 0.79), V(x * s + 0.011, 0.468, 0.79), 0.008), STEEL]);
    }
    out.push([tube(V(1.36 * s, 0.505, 0.44), V(1.36 * s, 0.47, 0.76), 0.007), STEEL]);
    // Static wicks at the tips.
    for (const [x, y, z] of [[5.33, 0.655, 0.79], [5.41, 0.655, 0.72]]) out.push([tube(V(x * s, y, z), V((x + 0.02) * s, y - 0.006, z + 0.15), 0.0035, 0.0014, 5), DARK]);
    // Hinges on the front edge of each door, and its handle.
    for (const [y, z] of [[-0.33, -0.348], [0.0, -0.275]]) out.push([tube(V(0.552 * s, y - 0.035, z - 0.012), V(0.556 * s, y + 0.035, z + 0.006), 0.006), ALLOY]);
    out.push([box(0.007, 0.012, 0.082, 0.551 * s, -0.075, 0.5), CHROME]);
    // A brake pipe runs down behind each leg to the wheel.
    out.push([hose([[0.5 * s, -0.71, 0.455], [0.66 * s, -0.79, 0.452], [0.9 * s, -0.93, 0.442], [1.07 * s, -1.035, 0.43], [1.15 * s, -1.12, 0.40]], 0.0045), RUBBER]);
    // Behind the intakes: the finned heads of the front cylinders, in black baffles.
    out.push([box(0.24, 0.2, 0.01, 0.25 * s, 0.03, -1.52), DARK]);
    for (let i = 0; i < 9; i++) out.push([box(0.2, 0.003, 0.12, 0.25 * s, -0.045 + i * 0.0165, -1.6), ALLOY]);
    out.push([tube(V(0.25 * s, 0.02, -1.55), V(0.25 * s, 0.02, -1.66), 0.052, 0.052, 16), ALLOY]);
    out.push([hose([[0.2 * s, 0.09, -1.66], [0.24 * s, 0.11, -1.7], [0.31 * s, 0.08, -1.66]], 0.005), RED]);
  }
  // Fuel vent, behind the port strut.
  out.push([hose([[-2.34, 0.52, 0.02], [-2.34, 0.475, 0.03], [-2.34, 0.462, 0.07]], 0.0065), ALLOY]);
  // Landing and taxi lamps under the nose, behind one frame.
  for (const s of [-1, 1]) {
    out.push([tube(V(0.05 * s, -0.45, -1.80), V(0.05 * s, -0.45, -1.833), 0.043, 0.043, 24), DARK]);
    out.push([tube(V(0.05 * s, -0.45, -1.83), V(0.05 * s, -0.45, -1.838), 0.037, 0.037, 24), LENS]);
  }
  // Tail tie-down, and the breather and drain pipes under the engine.
  out.push([tube(V(0, -0.5, 4.52), V(0, -0.545, 4.52), 0.007), STEEL], [ring(0.02, 0.004, 0, -0.562, 4.52), STEEL]);
  out.push([tube(V(-0.13, -0.60, -1.1), V(-0.13, -0.70, -1.07), 0.012, 0.012, 10), ALLOY], [tube(V(-0.09, -0.6, -1.1), V(-0.09, -0.675, -1.08), 0.007), ALLOY]);
  // Outside air thermometer at the top of the windscreen.
  out.push([tube(V(0.2, 0.60, -0.36), V(0.2, 0.615, -0.43), 0.005), CHROME]);
  // Links and hoses of the nose leg.
  out.push([tube(V(-0.055, -0.83, -1.2), V(0.055, -0.83, -1.2), 0.012), STEEL], [tube(V(0.05, -0.76, -1.23), V(0.05, -0.9, -1.13), 0.008), BRASS]);
  return out;
}

export function addFittings(scene, frame, finish) {
  const mesh = new THREE.Mesh(merge(fittings()), finish(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), looks));
  mesh.name = 'fittings';
  cabinSpace(scene, frame, 'fitted parts').add(mesh);
}
