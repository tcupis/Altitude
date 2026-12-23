import * as THREE from 'three';

// Small fittings the A380 model leaves out: strakes on the engines, static wicks, aerials,
// and the pistons, links and hoses of the landing gear. Positions are in aircraft metres at
// rest (x starboard, y up, nose -z); everything is merged into one mesh per moving part.
const V = (...p) => new THREE.Vector3(...p);
const UP = V(0, 1, 0);

export function tube(a, b, r, r2 = r, sides = 8) {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r2, r, d.length(), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
export const hose = (points, r = 0.014) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => V(...p))), points.length * 5, r, 6);
// A thin tapered blade standing on `foot`, along `up`, with its chord along the airflow.
function blade(foot, up, height, chord, tip, sweep, thick) {
  const side = V(0, 0, 1).cross(up).normalize(), at = (h, z, s) => foot.clone().addScaledVector(up, h).add(V(0, 0, z)).addScaledVector(side, s);
  const ring = (h, z0, c, t) => [at(h, z0, 0), at(h, z0 + c * 0.35, t), at(h, z0 + c, 0), at(h, z0 + c * 0.35, -t)];
  const low = ring(-0.03, -chord / 2, chord, thick), high = ring(height, -chord / 2 + sweep, tip, thick * 0.6), out = [];
  const face = (a, b, c, d) => out.push(a, b, c, a, c, d);
  for (let i = 0; i < 4; i++) face(low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i]);
  face(high[0], high[1], high[2], high[3]);
  const g = new THREE.BufferGeometry().setFromPoints(out);
  g.computeVertexNormals();
  return g;
}

const PAINT = [0.62, 0.62, 0.61, 0.42, 0], STEEL = [0.36, 0.37, 0.38, 0.45, 0.3], CHROME = [0.82, 0.83, 0.85, 0.12, 1],
  RUBBER = [0.022, 0.022, 0.024, 0.7, 0], DARK = [0.05, 0.05, 0.055, 0.6, 0.2], BRASS = [0.42, 0.34, 0.2, 0.4, 0.8];

// Joins shapes with a look each: colour, roughness and metalness.
export function merge(list, frame = { axes: [1, 1, 1], origin: [0, 0, 0] }) {
  let count = 0;
  const flat = list.map(([g, look]) => {
    const n = g.index ? g.toNonIndexed() : g;
    count += n.attributes.position.count;
    return [n, look];
  });
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), color = new Float32Array(count * 3), finish = new Float32Array(count * 2);
  let i = 0;
  for (const [g, look] of flat) {
    const p = g.attributes.position, n = g.attributes.normal;
    for (let k = 0; k < p.count; k++, i++) {
      // Into the space of the model file, which the rig scales back.
      for (let a = 0; a < 3; a++) {
        position[i * 3 + a] = p.getComponent(k, a) / frame.axes[a] + frame.origin[a];
        normal[i * 3 + a] = n.getComponent(k, a) * frame.axes[a];
        color[i * 3 + a] = look[a];
      }
      finish[i * 2] = look[3];
      finish[i * 2 + 1] = look[4];
    }
    g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setAttribute('finish', new THREE.BufferAttribute(finish, 2));
  g.computeBoundingSphere();
  return g;
}

function fittings() {
  const out = [];
  for (const side of [-1, 1]) {
    // Strakes on the inner shoulder of each cowl keep the flow on the wing at high angles.
    for (const [x, y, z] of [[14.848, -6.82, -11.965], [25.73, -5.758, -4.27]]) {
      const a = 0.86, up = V(-Math.sin(a) * side, Math.cos(a), 0);
      out.push([blade(V(x * side, y, z + 1.2).addScaledVector(up, 1.83), up, 0.34, 1.35, 0.62, 0.62, 0.018), PAINT]);
    }
    // Wicks that let static charge leak away behind the tips, outboard of what moves.
    for (const [x, y, z] of [[38.66, -1.842, 14.05], [38.9, -1.817, 14.15], [14.56, -0.8, 35.98], [14.75, -0.788, 36.06], [14.94, -0.775, 36.13]]) {
      const p = V(x * side, y, z);
      out.push([tube(p, p.clone().add(V(0, -0.012, 0.26)), 0.008, 0.003, 5), DARK]);
    }
  }
  return out;
}
// A leg: bright piston, folding links behind it, brake hoses and a brace.
function leg(x, z, top, axle, r, long) {
  const out = [], mid = (top + axle) / 2, s = Math.sign(x) || 1;
  out.push([tube(V(x, axle + 0.18, z), V(x, mid, z), r, r, 20), CHROME]);
  out.push([tube(V(x, mid - 0.05, z), V(x, mid + 0.07, z), r * 1.55, r * 1.55, 20), STEEL]);
  const knee = V(x, mid - (mid - axle) * 0.42, z + r + 0.42);
  for (const w of [-0.09, 0.09]) {
    out.push([tube(V(x + w, mid + 0.02, z + r), knee.clone().add(V(w * 0.35, 0, 0)), 0.034, 0.028), STEEL]);
    out.push([tube(V(x + w, axle + 0.3, z + r * 0.8), knee.clone().add(V(w * 0.35, 0, 0)), 0.034, 0.028), STEEL]);
  }
  out.push([tube(knee.clone().add(V(-0.07, 0, 0)), knee.clone().add(V(0.07, 0, 0)), 0.04), BRASS]);
  for (const [o, k] of [[-1, 0.5], [1, 0.72], [-1, 0.86]]) {
    const dx = o * (r + 0.05) * k;
    out.push([hose([[x + dx, top, z - r - 0.06], [x + dx * 1.1, mid + 0.25, z - r - 0.07], [x + dx * 1.7, mid - 0.18, z - r - 0.2 * k], [x + dx * 1.4, axle + 0.35, z - r - 0.06], [x + dx * 2.6, axle + 0.08, z - long * k]]), RUBBER]);
  }
  // A wiring box and pipes on the fixed part.
  out.push([new THREE.BoxGeometry(0.16, 0.24, 0.12).translate(x + s * (r + 0.12), top - 0.35, z), DARK]);
  out.push([tube(V(x + s * (r + 0.07), mid + 0.05, z + 0.08), V(x + s * (r + 0.07), top, z + 0.08), 0.014), BRASS]);
  return out;
}

// Draws what merge() made.
export function looks(shader) {
  shader.vertexShader = 'attribute vec2 finish;varying vec2 vFinish;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFinish=finish;');
  shader.fragmentShader = 'varying vec2 vFinish;\n' + shader.fragmentShader
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vFinish.x;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vFinish.y;');
}

// frame: the rig's; finish: applies the weather, lamps and wing bend shared by the aircraft.
export function addFittings(scene, frame, finish) {
  const material = finish(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), looks);
  const add = (name, list) => {
    const mesh = new THREE.Mesh(merge(list, frame), material);
    mesh.name = name;
    scene.add(mesh);
  };
  add('fittings', fittings());
  add('fit_nose', leg(0, -31.26, -7.05, -8.82, 0.085, 0.3));
  for (const [tag, s] of [['R', 1], ['L', -1]]) {
    add(`fit_wing_${tag}`, leg(5.75 * s, -6.97, -6.7, -8.75, 0.15, 0.7));
    add(`fit_body_${tag}`, leg(2.77 * s, -1.77, -7.1, -8.75, 0.15, 0.95));
  }
}
