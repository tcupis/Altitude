import * as THREE from 'three';
import { grain } from './aircraft.js';
import { hose, looks, merge, tube } from './a380-parts.js';

// The Cessna's cabin seen from the seats: grain for its leather, plastic and paint, and the
// small fittings the model leaves out. Positions are aircraft metres (x starboard, y up, nose -z).
const V = (...p) => new THREE.Vector3(...p);
// The model stores its points as whole numbers, so their size is in the matrix.
const METRES = 'position*length(modelMatrix[0].xyz)';
// Grain in metres, relief, wear, and how far near-black paint is lifted to real-life grey.
const TRIM = {
  Interior_Body_MAT: [0.0013, 0.2, 0.9, 0.84],
  Seats_MAT: [0.0014, 0.24, 0.9, 1],
  SeatBelt_MAT: [0.0012, 0.4, 1, 0.95],
  SeatGear_MAT: [0.0011, 0.2, 0.8, 1],
  New_Mat: [0.0008, 0.16, 0.8, 0.86],
  New_Mat_01: [0.0008, 0.12, 0.7, 0.88],
  Steering_MAT: [0.0008, 0.18, 1, 1],
};

export function trim(material) {
  const [size, relief, wear, lift] = TRIM[material.name] ?? [];
  if (!size) return;
  grain(material, size, relief, wear, METRES);
  if (lift === 1) return;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader) => {
    before(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\n diffuseColor.rgb=mix(pow(diffuseColor.rgb,vec3(${lift})),diffuseColor.rgb,smoothstep(.02,.16,diffuseColor.g));`);
  };
  material.customProgramCacheKey = () => 'cabin-trim-' + lift;
}

const LEATHER = [0.075, 0.045, 0.028, 0.62, 0], CHROME = [0.42, 0.42, 0.42, 0.38, 0.9], BLACK = [0.03, 0.03, 0.033, 0.6, 0], SCREW = [0.12, 0.12, 0.125, 0.42, 0.8];

/** Armrests, door and window latches, and the screws around each dial. */
export function addCabinFittings(deck, dials) {
  const out = [];
  for (const s of [-1, 1]) {
    out.push([new THREE.CapsuleGeometry(0.021, 0.23, 8, 20).rotateX(Math.PI / 2).scale(1.15, 0.8, 1).translate(0.487 * s, -0.115, 0.12), LEATHER]);
    // The door handle lies along the lining in a cup.
    out.push([new THREE.CylinderGeometry(0.024, 0.024, 0.006, 28).rotateZ(Math.PI / 2).translate(0.503 * s, -0.052, -0.135), BLACK]);
    out.push([tube(V(0.503 * s, -0.052, -0.135), V(0.487 * s, -0.052, -0.135), 0.008, 0.007, 14), CHROME]);
    out.push([hose([[0.487 * s, -0.052, -0.137], [0.484 * s, -0.051, -0.10], [0.485 * s, -0.049, -0.055]], 0.0055), CHROME]);
  }
  for (const { g, r } of dials) {
    g.updateMatrix();
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const at = r * 0.92;
      out.push([new THREE.CylinderGeometry(0.0022, 0.0025, 0.0016, 10).rotateX(Math.PI / 2).translate(x * at, y * at, 0.0006).applyMatrix4(g.matrix), SCREW]);
    }
  }
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  material.onBeforeCompile = looks;
  material.customProgramCacheKey = () => 'cabin-fittings';
  const mesh = new THREE.Mesh(merge(out), material);
  mesh.name = 'cabin fittings';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  deck.add(mesh);
  return material;
}
