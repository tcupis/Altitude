import * as T from 'three';
import { terrainUniforms } from './terrain-material.js';
import { FAR_SHADOW } from './shadows.js';
import { LAYER } from './depth.js';

// The trees closest to the aircraft as real ones: trunk, branches and sprays of leaves
// that move in the wind. They stand exactly where the scenery's simple crowns are, which
// give way to them (nearTrees.radius in streaming.js).
export const nearTrees = { value: 0 };
const REACH = 380;
const SLACK = 30; // metres flown between two selections

let seed = 1;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

// Sprays of leaves on a transparent ground: broad leaves left, needles right.
function leafPicture() {
  seed = 7;
  const size = 256, canvas = document.createElement('canvas');
  canvas.width = size * 2;
  canvas.height = size;
  const c = canvas.getContext('2d');
  const leaf = (x, y, a, length, width, tone) => {
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.fillStyle = `rgb(${tone},${tone},${tone})`;
    c.beginPath();
    c.ellipse(length / 2, 0, length / 2, width / 2, 0, 0, 7);
    c.fill();
    c.restore();
  };
  for (let n = 0; n < 230; n++) {
    const a = random() * 6.283, r = Math.sqrt(random()) * 100;
    leaf(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, a + (random() - 0.5) * 2.4, 15 + random() * 13, 8 + random() * 6, 120 + Math.floor(random() * 130));
  }
  // A branch with side twigs, narrowing to its tip at the right.
  for (let i = 0; i < 46; i++) {
    const t = i / 46, x = size + 8 + t * 234, reach = 112 * (1 - t) ** 0.8 + 8;
    for (const s of [-1, 1]) for (let k = 0; k < reach; k += 6) {
      const px = x + k * 0.55, py = 128 + s * k * 0.8;
      for (const q of [-1, 1]) leaf(px, py, s * 0.95 + q * 0.75, 12, 3, 105 + Math.floor(random() * 120));
    }
  }
  const t = new T.CanvasTexture(canvas);
  t.anisotropy = 4;
  return t;
}

class Shape {
  position = [];
  normal = [];
  uv = [];
  kind = []; // 0 bark, 1 leaves; then how freely the point moves
  index = [];
  quad(points, normals, uv, kind, sway) {
    const at = this.position.length / 3;
    points.forEach((p, i) => {
      this.position.push(...p);
      this.normal.push(...normals[i]);
      this.uv.push(...uv[i]);
      this.kind.push(kind, sway[i]);
    });
    this.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  // A tapering branch from a to b.
  limb(a, b, ra, rb, sides = 5) {
    const d = new T.Vector3(...b).sub(new T.Vector3(...a)).normalize(), u = new T.Vector3(0.3, 0.1, 1).cross(d).normalize(), v = d.clone().cross(u);
    const ring = (o, r, i) => {
      const w = (i / sides) * Math.PI * 2, n = u.clone().multiplyScalar(Math.cos(w)).addScaledVector(v, Math.sin(w));
      return [[o[0] + n.x * r, o[1] + n.y * r, o[2] + n.z * r], n.toArray()];
    };
    for (let i = 0; i < sides; i++) {
      const c = [ring(a, ra, i), ring(a, ra, i + 1), ring(b, rb, i + 1), ring(b, rb, i)];
      this.quad(c.map((p) => p[0]), c.map((p) => p[1]), c.map(() => [0.02, 0.02]), 0, c.map((p) => p[0][1] ** 2 * 0.4));
    }
  }
  geometry() {
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('kind', new T.Float32BufferAttribute(this.kind, 2));
    g.setIndex(this.index);
    return g;
  }
}

// Unit trees: one high, with a crown of about radius 1 across, like the simple ones.
function broadleaf() {
  seed = 31;
  const s = new Shape(), V = (x, y, z) => new T.Vector3(x, y, z);
  // Widths are multiplied by the crown's width later on, so the trunk starts wide.
  s.limb([0, 0, 0], [0.02, 0.42, 0.01], 0.085, 0.055, 7);
  const tips = [];
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4 + random(), out = 0.45 + random() * 0.25, y = 0.5 + random() * 0.32, from = 0.24 + random() * 0.2;
    s.limb([0.01, from, 0], [Math.cos(a) * out, y, Math.sin(a) * out], 0.04, 0.012, 4);
    tips.push([Math.cos(a) * out, y, Math.sin(a) * out]);
  }
  s.limb([0.02, 0.42, 0.01], [0, 0.85, 0], 0.05, 0.01, 5);
  tips.push([0, 0.84, 0]);
  const middle = V(0, 0.56, 0);
  for (let n = 0; n < 104; n++) {
    // Spread over the crown in clumps around the ends of the branches.
    const tip = tips[n % tips.length], y = random() * 2 - 1, a = random() * 6.283, k = Math.sqrt(1 - y * y), r = 0.2 + random() * 0.24;
    const p = V(tip[0] + Math.cos(a) * k * r, tip[1] + y * r * 0.52, tip[2] + Math.sin(a) * k * r);
    const flat = Math.hypot(p.x, (p.y - 0.56) / 0.42, p.z);
    if (flat > 1) p.sub(middle).multiplyScalar(1 / flat).add(middle);
    const out = V(p.x, (p.y - 0.5) * 1.6, p.z).normalize();
    const face = V(random() - 0.5, random() - 0.3, random() - 0.5).addScaledVector(out, 0.7).normalize();
    const u = V(random() - 0.5, random() - 0.5, random() - 0.5).cross(face).normalize(), v = face.clone().cross(u), size = 0.2 + random() * 0.12;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    s.quad(corners.map(([i, j]) => [p.x + (u.x * i + v.x * j) * size, p.y + (u.y * i + v.y * j) * size * 0.55, p.z + (u.z * i + v.z * j) * size]),
      corners.map(([i, j]) => out.clone().addScaledVector(u, i * 0.3).addScaledVector(v, j * 0.3).normalize().toArray()),
      [[0, 0], [0.5, 0], [0.5, 1], [0, 1]], 1, corners.map(() => p.y * p.y + 0.25 * random()));
  }
  return s.geometry();
}
function conifer() {
  seed = 57;
  const s = new Shape();
  s.limb([0, 0, 0], [0, 0.97, 0], 0.1, 0.01, 6);
  const tiers = 15;
  for (let k = 0; k < tiers; k++) {
    const t = k / (tiers - 1), y = 0.1 + t * 0.84, length = (1 - t) ** 0.85 * 0.95 + 0.1, count = Math.max(4, Math.round(8 - t * 4));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 6.283 + k * 1.3 + random() * 0.4, long = length * (0.85 + random() * 0.3), wide = long * 0.42, droop = 0.055 + (1 - t) * 0.05;
      const dx = Math.cos(a), dz = Math.sin(a), normal = (e) => new T.Vector3(dx * 0.6 - dz * e * 0.4, 0.75, dz * 0.6 + dx * e * 0.4).normalize().toArray();
      s.quad([[-dz * -wide, y, dx * -wide], [dx * long - dz * -wide, y - droop, dz * long + dx * -wide], [dx * long - dz * wide, y - droop, dz * long + dx * wide], [-dz * wide, y, dx * wide]],
        [normal(-1), normal(-1), normal(1), normal(1)], [[0.5, 0], [1, 0], [1, 1], [0.5, 1]], 1, [y * y * 0.4, y * y + 0.15, y * y + 0.15, y * y * 0.4]);
    }
  }
  return s.geometry();
}

const HEAD = `attribute vec4 place,look,leaf;attribute vec2 kind;varying vec3 vLeaf;varying vec2 vKind;varying vec2 vAt;varying float vShow;
uniform float uTime,uNearTrees,uGust,uEyeHeight;uniform vec2 uWind;uniform vec3 uMiddle;`;
const PLACE = `
  float turn=look.y*40.+look.w*25.;
  mat2 spin=mat2(cos(turn),sin(turn),-sin(turn),cos(turn));
  float wide=look.x*(kind.x<.5?mix(.55,.4,look.z):1.);
  vec3 shaped=position*vec3(wide,1.,wide)*place.w;
  shaped.xz=spin*shaped.xz;
  // The whole tree leans and rocks; leaves flutter on their own.
  float phase=look.w*6.28+look.y*3.+uTime*(1.1+.5*look.y);
  float lean=uGust*(.35+.65*(.5+.5*sin(phase))*(.6+.4*sin(uTime*.37+look.w*4.)));
  shaped.xz+=uWind*lean*kind.y*place.w*.055;
  if(kind.x>.5)shaped+=vec3(sin(uTime*5.1+position.x*31.+look.y*50.),sin(uTime*4.3+position.z*27.),cos(uTime*4.7+position.y*29.))*uGust*.012*place.w*.35;
  vec3 transformed=shaped+place.xyz;`;
const RANGE = `
  vec3 spot=(modelMatrix*vec4(place.xyz,1.)).xyz-uMiddle;
  vShow=1.-smoothstep(uNearTrees*.84,uNearTrees,length(vec3(spot.xz,1.15*spot.y)));`;

export class NearTrees {
  constructor(scene) {
    this.scene = scene;
    this.limit = 420;
    this.uniforms = {
      uTime: terrainUniforms.uTime, uWind: terrainUniforms.uWind, uSnow: terrainUniforms.uSnow, uNearTrees: nearTrees,
      uGust: { value: 0.4 }, uEyeHeight: { value: 0 }, uMiddle: { value: new T.Vector3() }, uMipBias: terrainUniforms.uMipBias,
    };
    this.at = null;
  }
  build() {
    const map = leafPicture(), material = new T.MeshLambertMaterial({ side: T.DoubleSide });
    material.customProgramCacheKey = () => 'near-tree';
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms, { leafMap: { value: map } });
      shader.vertexShader = HEAD + '\n' + shader.vertexShader
        .replace('#include <beginnormal_vertex>', `float turned=look.y*40.+look.w*25.;
          vec3 objectNormal=normal;
          objectNormal.xz=mat2(cos(turned),sin(turned),-sin(turned),cos(turned))*normal.xz;`)
        .replace('#include <begin_vertex>', PLACE)
        .replace('#include <project_vertex>', `#include <project_vertex>${RANGE}
          vAt=uv;vKind=vec2(kind.x,position.y);
          vec3 broad=mix(vec3(.052,.088,.026),vec3(.135,.158,.048),look.y);
          vec3 own=mix(broad,vec3(.028,.052,.026)*(.8+.5*look.y),look.z);
          float lush=clamp((leaf.g-max(leaf.r,leaf.b)*.96)*14.,0.,1.);
          // Leaves inside the crown and low down get less of the sky.
          float open=mix(length(position.xz)*.7+.3,1.,smoothstep(.45,1.,position.y))*mix(.62,1.2,position.y);
          vLeaf=mix(own,pow(leaf.rgb,vec3(2.2))*(.75+.5*look.y),mix(.6,.3,look.z)*lush)*open*1.35;`);
      shader.fragmentShader = `uniform sampler2D leafMap;uniform float uSnow,uMipBias;varying vec3 vLeaf;varying vec2 vKind,vAt;varying float vShow;\n` + shader.fragmentShader
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if(vShow<.999&&vShow<=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))))discard;
          vec4 spray=vKind.x>.5?texture2D(leafMap,vAt,uMipBias):vec4(1.);
          // Coarser levels thin out: give back what they lose.
          float level=max(0.,log2(max(length(dFdx(vAt)),length(dFdy(vAt)))*400.));
          if(vKind.x>.5&&spray.a*(1.+level*.22)<.42)discard;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb=vKind.x>.5?vLeaf*(.45+.95*spray.r):vec3(.075,.058,.042)*(.6+.8*vKind.y);
          if(vKind.x>.5)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.74,.79,.83),smoothstep(.25,.8,uSnow)*.7*smoothstep(-.2,.6,vNormal.y));`)
        // Leaves are lit like the crown they belong to, whichever side one looks at.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif(vKind.x>.5){normal=normalize(vNormal);}')
        .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${FAR_SHADOW}`)
        // Sunlight that comes through the leaves.
        .replace('#include <opaque_fragment>', `
          #if NUM_DIR_LIGHTS > 0
          if(vKind.x>.5){
            float through=pow(max(0.,-dot(normalize(vViewPosition),directionalLights[0].direction)),3.);
            outgoingLight+=diffuseColor.rgb*vec3(1.1,1.25,.45)*directionalLights[0].color*through*.16;
          }
          #endif
          #include <opaque_fragment>`);
    };
    const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide });
    depth.customProgramCacheKey = () => 'near-tree-depth';
    depth.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms, { leafMap: { value: map } });
      shader.vertexShader = HEAD + '\n' + shader.vertexShader.replace('#include <begin_vertex>', PLACE + RANGE + 'vAt=uv;vKind=kind;vLeaf=vec3(0.);');
      shader.fragmentShader = `uniform sampler2D leafMap;varying vec2 vKind,vAt;varying float vShow;\n` + shader.fragmentShader
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(vShow<.5||(vKind.x>.5&&texture2D(leafMap,vAt).a<.35))discard;');
    };
    this.meshes = [broadleaf(), conifer()].map((geometry, i) => {
      for (const [name, size, Type, scale] of [['place', 4, Float32Array, false], ['look', 4, Uint8Array, true], ['leaf', 4, Uint8Array, true]]) {
        const a = new T.InstancedBufferAttribute(new Type(this.limit * size), size, scale);
        a.setUsage(T.DynamicDrawUsage);
        geometry.setAttribute(name, a);
      }
      geometry.instanceCount = 0;
      const mesh = new T.Mesh(geometry, material);
      mesh.customDepthMaterial = depth;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.layer = LAYER.trees;
      mesh.name = i ? 'Near conifers' : 'Near trees';
      this.scene.add(mesh);
      return mesh;
    });
  }
  // Returns true when the selection changed, so that shadows can follow.
  update(frame, ground, world, arrived) {
    const near = frame.quality > 0 && frame.alt - ground < REACH * 0.8;
    if (!near) {
      nearTrees.value = 0;
      this.at = null;
      if (this.meshes) for (const m of this.meshes) m.visible = false;
      return false;
    }
    if (!this.meshes) this.build();
    this.uniforms.uMiddle.value.set(0, frame.alt, 0);
    this.uniforms.uGust.value = Math.min(1.6, 0.18 + (frame.wx?.surfaceSpeed ?? frame.windSpeed ?? 4) * 0.045);
    this.moved ??= new T.Vector3();
    if (this.at) frame.project(this.at.lat, this.at.lon, 0, this.moved);
    const gone = this.at ? Math.hypot(this.moved.x, this.moved.z, (frame.alt - this.at.alt) * 1.15) : Infinity;
    const again = gone > SLACK || (arrived && performance.now() - this.chosen > 400);
    if (again) {
      this.choose(frame, world);
      this.moved.set(0, 0, 0);
      frame.project(frame.lat, frame.lon, 0, this.moved);
    }
    for (const m of this.meshes) {
      m.visible = m.geometry.instanceCount > 0;
      m.position.copy(this.moved);
    }
    return again;
  }
  choose(frame, world) {
    const found = [], reach = REACH + SLACK, p = new T.Vector3();
    for (const key of world.visible) {
      const tile = world.tiles.get(key), g = tile.details?.userData.crowns?.geometry;
      if (!g || tile.details.userData.transition.x < 0.9) continue;
      const m = tile.group.matrix, ball = g.boundingSphere;
      p.copy(ball.center).applyMatrix4(m);
      if (Math.hypot(p.x, p.z) > ball.radius + reach) continue;
      const place = g.attributes.place.array;
      for (let i = 0; i < place.length; i += 4) {
        p.set(place[i], place[i + 1], place[i + 2]).applyMatrix4(m);
        const away = Math.hypot(p.x, p.z, 1.15 * (p.y - frame.alt));
        if (away < reach) found.push({ away, x: p.x, y: p.y, z: p.z, i, g });
      }
    }
    found.sort((a, b) => a.away - b.away);
    const chosen = found.slice(0, this.limit);
    // Every tree within the radius must be here, also after flying on a little.
    nearTrees.value = Math.max(0, (found.length > this.limit ? chosen.at(-1).away : reach) - SLACK);
    const count = [0, 0];
    for (const t of chosen) {
      const { place, look, leaf } = t.g.attributes, kind = look.array[t.i + 2] > 127 ? 1 : 0, to = this.meshes[kind].geometry.attributes, o = count[kind]++ * 4;
      to.place.array.set([t.x, t.y, t.z, place.array[t.i + 3]], o);
      for (let k = 0; k < 4; k++) {
        to.look.array[o + k] = look.array[t.i + k];
        to.leaf.array[o + k] = leaf.array[t.i + k];
      }
    }
    this.meshes.forEach((m, i) => {
      m.geometry.instanceCount = count[i];
      for (const name of ['place', 'look', 'leaf']) m.geometry.attributes[name].needsUpdate = true;
    });
    this.at = { lat: frame.lat, lon: frame.lon, alt: frame.alt };
    this.chosen = performance.now();
  }
}
