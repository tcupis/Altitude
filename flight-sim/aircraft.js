import * as THREE from 'three';
import { deckLight } from './deck-light.js';
import { cockpitA380 } from './cockpit-a380.js';
import { canvases, easel, finished } from './pictures.js';
import { shadowTarget } from './shadows.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const basic = (color) => new THREE.MeshBasicMaterial({ color });
const satin = (color, roughness = 0.44, metalness = 0.08) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

function box(parent, w, h, d, x, y, z, material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function sphere(parent, rx, ry, rz, x, y, z, material, segments = 20) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, segments, 12), material);
  mesh.scale.set(rx, ry, rz);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function cylinder(parent, r1, r2, length, x, y, z, material, segments = 24) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, length, segments), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function rod(parent, a, b, radius, material, radius2 = radius) {
  const dir = b.clone().sub(a);
  const mesh = cylinder(parent, radius2, radius, dir.length(), 0, 0, 0, material, 12);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(v3(0, 1, 0), dir.normalize());
  return mesh;
}

export function canvas(w, h) {
  // Kept in main memory: copying a GPU-backed canvas into a texture stalls the
  // frame by several milliseconds, and the displays do it many times a second.
  const ctx = easel(w, h), image = ctx.canvas;
  const texture = new THREE.CanvasTexture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { image, ctx, texture, w, h };
}

function rounded(ctx, x, y, w, h, r, fill, stroke, width = 1) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

export function text(ctx, value, x, y, size = 24, color = '#c7e9e8', align = 'left', weight = '') {
  ctx.fillStyle = color;
  ctx.font = (weight ? weight + ' ' : '') + size + 'px "Arial", sans-serif';
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(String(value), x, y);
}

export function path(ctx, points, stroke, width = 2, fill = null) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (fill) {
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

export function circle(ctx, x, y, r, stroke, width = 2, fill = null) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}
const displayPower = (s) => Boolean(s.battery || s.avionics || s.engines?.some((e) => e > 0.1));

export function attitude(ctx, x, y, w, h, s, round = false) {
  ctx.save();
  if (round) {
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI * 2);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }
  ctx.translate(x + w * 0.5, y + h * 0.5);
  ctx.rotate(-(s.roll || 0) * DEG);
  const shift = clamp(((s.pitch || 0) * h) / 42, -h, h);
  const blue = ctx.createLinearGradient(0, -h, 0, shift);
  blue.addColorStop(0, '#163e6b');
  blue.addColorStop(1, '#4b99c9');
  ctx.fillStyle = blue;
  ctx.fillRect(-w * 2, -h * 2, w * 4, h * 2 + shift);
  const brown = ctx.createLinearGradient(0, shift, 0, h);
  brown.addColorStop(0, '#9d6634');
  brown.addColorStop(1, '#5b361e');
  ctx.fillStyle = brown;
  ctx.fillRect(-w * 2, shift, w * 4, h * 2);
  path(
    ctx,
    [
      [-w * 2, shift],
      [w * 2, shift],
    ],
    '#e7efe9',
    2.7,
  );
  for (let i = -40; i <= 40; i += 5) {
    if (i === 0) continue;
    const yy = shift - (i * h) / 42;
    const half = i % 10 === 0 ? w * 0.135 : w * 0.065;
    path(
      ctx,
      [
        [-half, yy],
        [half, yy],
      ],
      '#f1f2e9',
      1.7,
    );
    if (i % 10 === 0) {
      text(ctx, Math.abs(i), -half - 8, yy, 15, '#f0f2ed', 'right');
      text(ctx, Math.abs(i), half + 8, yy, 15, '#f0f2ed');
    }
  }
  ctx.restore();
  const midX = x + w * 0.5,
    midY = y + h * 0.5;
  path(
    ctx,
    [
      [midX - w * 0.37, midY],
      [midX - w * 0.15, midY],
      [midX - w * 0.1, midY + 8],
      [midX - w * 0.05, midY + 8],
    ],
    '#ffcf57',
    4,
  );
  path(
    ctx,
    [
      [midX + w * 0.37, midY],
      [midX + w * 0.15, midY],
      [midX + w * 0.1, midY + 8],
      [midX + w * 0.05, midY + 8],
    ],
    '#ffcf57',
    4,
  );
  circle(ctx, midX, midY, 3, '#ffcf57', 2);
  path(
    ctx,
    [
      [midX - 9, y + 5],
      [midX, y + 19],
      [midX + 9, y + 5],
    ],
    null,
    1,
    '#e7efef',
  );
}

// ---------------------------------------------------------------------------
// A380 flight deck. Built around the captain's design eye at the origin:
// +X starboard, +Y up, -Z forward. The deck centreline (pedestal, centre
// windscreen pillar, FCU, overhead) is at x = DECK_C; the F/O sits at 2 * DECK_C.
// Every panel is built in a "panel frame" whose local +Z faces the pilot, so the
// same pushbutton/knob helpers work on the glareshield, overhead and pedestal.
// ---------------------------------------------------------------------------
const LIT = {
  dim: new THREE.Color(0.055, 0.06, 0.066),
  blue: new THREE.Color(0.22, 0.72, 1.9),
  white: new THREE.Color(1.55, 1.55, 1.5),
  amber: new THREE.Color(2.1, 0.95, 0.08),
  green: new THREE.Color(0.25, 1.9, 0.55),
  red: new THREE.Color(2.2, 0.16, 0.1),
  fcu: new THREE.Color(0.2, 1.7, 0.45),
  fcuDim: new THREE.Color(0.05, 0.075, 0.06),
};
const HIGHLIGHT = 0xff631e;

function lining(color, roughness = 0.8, metalness = 0.03) {
  const m = satin(color, roughness, metalness);
  m.side = THREE.DoubleSide;
  return m;
}
// Moulded plastic, crackle paint and fabric: fine relief, faint handling marks
// and darker, duller creases. size is the grain in metres.
// `at` is where on the part, in metres.
export function grain(material, size, relief, wear = 1, at = 'position') {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrain = { value: new THREE.Vector3(1 / size, relief, wear) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrainAt;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGrainAt=${at};`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGrainAt;
uniform vec3 uGrain;
float gHash(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float gNoise(vec3 x){
 vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(gHash(i),gHash(i+vec3(1,0,0)),f.x),mix(gHash(i+vec3(0,1,0)),gHash(i+vec3(1,1,0)),f.x),f.y),
  mix(mix(gHash(i+vec3(0,0,1)),gHash(i+vec3(1,0,1)),f.x),mix(gHash(i+vec3(0,1,1)),gHash(i+vec3(1,1,1)),f.x),f.y),f.z);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 gp=vGrainAt*uGrain.x;
// Fade the relief out before it is finer than a pixel.
float gSeen=1.-smoothstep(.35,1.1,length(fwidth(gp)));
float gFine=gSeen>0.?gNoise(gp):.5;
float gMarks=gNoise(vGrainAt*9.)*.6+gNoise(vGrainAt*31.)*.4;
diffuseColor.rgb*=1.+((gFine-.5)*.16*gSeen+(gMarks-.5)*.22)*uGrain.z;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor=clamp(roughnessFactor+(gMarks-.5)*.22*uGrain.z,.05,1.);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if(gSeen>0.){
 vec3 sx=dFdx(vViewPosition),sy=dFdy(vViewPosition);
 vec3 r1=cross(sy,normal),r2=cross(normal,sx);
 float det=dot(sx,r1),h=gFine*uGrain.y*gSeen/uGrain.x;
 vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2);
 normal=normalize(abs(det)*normal+g);
}`,
      );
  };
  material.customProgramCacheKey = () => 'deck-grain' + (at === 'position' ? '' : '-scaled');
  return material;
}
const DECK_GRAIN = {
  wall: [0.0016, 0.5], panel: [0.0011, 0.35, 0.8], console: [0.0012, 0.4], plate: [0.0011, 0.3, 0.7], glare: [0.0022, 0.8],
  wool: [0.0034, 0.45, 1.5], seat: [0.0028, 0.9], seatPad: [0.0035, 1.1], floor: [0.004, 1.2, 1.4], pillar: [0.0014, 0.4], frame: [0.0012, 0.35], door: [0.0016, 0.5],
};
const deckMaterials = () => {
  const set = plainDeckMaterials();
  for (const [name, [size, relief, wear]] of Object.entries(DECK_GRAIN)) grain(set[name], size, relief, wear);
  return set;
};
const plainDeckMaterials = () => ({
  wall: lining(0x8593a0, 0.86),
  panel: lining(0x5f6f7b, 0.74, 0.04),
  console: satin(0x2b3137, 0.72, 0.05),
  plate: satin(0x272c31, 0.7, 0.05),
  glare: lining(0x2f353b, 0.96, 0.0),
  bezel: satin(0x0b0d0f, 0.42, 0.18),
  knob: satin(0x17191c, 0.4, 0.3),
  metal: satin(0xb2b8bc, 0.3, 0.8),
  chrome: satin(0xd4d8da, 0.18, 0.95),
  seat: satin(0x2c3845, 0.93, 0.0),
  seatPad: satin(0x3a4856, 0.9, 0.0),
  seatFrame: satin(0x3d454d, 0.55, 0.35),
  wool: satin(0x6f6a60, 0.97, 0.0),
  floor: lining(0x262c33, 0.97, 0.0),
  pillar: lining(0x4d5963, 0.62, 0.06),
  frame: lining(0x1d2226, 0.55, 0.15),
  rubber: satin(0x0f1011, 0.92, 0.0),
  door: lining(0x74828e, 0.8, 0.04),
  glass: new THREE.MeshPhysicalMaterial({
    userData: { window: true },
    color: 0xe6f2ff,
    transparent: true,
    opacity: 0.08,
    roughness: 0.05,
    metalness: 0,
    envMapIntensity: 1.4,
    depthWrite: false,
    side: THREE.DoubleSide,
  }),
  // Invisible click targets: the meshes are hidden (raycasting ignores visibility).
  pick: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
});

function quad(parent, a, b, c, d, material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d].flatMap((p) => [p.x, p.y, p.z]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  parent.add(mesh);
  return mesh;
}

function slab(parent, x0, x1, y0, y1, z0, z1, material) {
  return box(parent, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, material);
}

function flatPlane(parent, w, h, x, y, z, material) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** Merge every mesh under a detached root into one mesh per material. */
function mergeStatic(root, target) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    o.geometry.dispose();
    g.applyMatrix4(o.matrixWorld);
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(g);
  });
  for (const [material, list] of buckets) {
    const count = list.reduce((n, g) => n + g.attributes.position.count, 0);
    const pos = new Float32Array(count * 3),
      nor = new Float32Array(count * 3),
      uv = new Float32Array(count * 2);
    let i = 0;
    for (const g of list) {
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array, i * 3);
      nor.set(g.attributes.normal.array, i * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, i * 2);
      i += n;
      g.dispose();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'flight deck structure';
    target.add(mesh);
  }
}

/** A pair of identically placed groups: s is merged as static structure, d keeps live controls. */
function deckFrame(S, D, x, y, z, rx = 0, ry = 0) {
  const pair = { s: new THREE.Group(), d: new THREE.Group() };
  for (const g of [pair.s, pair.d]) {
    g.position.set(x, y, z);
    g.rotation.set(rx, ry, 0, 'YXZ');
  }
  S.add(pair.s);
  D.add(pair.d);
  return pair;
}

const legendCache = new Map();
function legendTexture(value, aspect, weight = 'bold', boxed = false) {
  const h = 48,
    w = clamp(Math.round(h * aspect), 32, 512),
    key = value + '|' + w + '|' + weight + '|' + boxed;
  if (legendCache.has(key)) return legendCache.get(key);
  const t = canvas(w, h);
  const lines = String(value).split('\n');
  const size = Math.min(h * (lines.length > 1 ? 0.4 : 0.72), (w * (boxed ? 1.2 : 1.45)) / Math.max(...lines.map((l) => l.length)));
  lines.forEach((line, i) =>
    text(t.ctx, line, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.05, size, '#ffffff', 'center', weight),
  );
  if (boxed) rounded(t.ctx, 3, 3, w - 6, h - 6, 3, null, '#ffffff', 3);
  t.texture.anisotropy = 8;
  legendCache.set(key, finished(t.texture));
  return t.texture;
}
function legendPlane(parent, value, x, y, z, w, h, color, boxed = false) {
  const material = new THREE.MeshBasicMaterial({
    map: legendTexture(value, w / h, 'bold', boxed),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    color: color.clone ? color.clone() : new THREE.Color(color),
  });
  return flatPlane(parent, w, h, x, y, z, material);
}

function glowCap(mat, highlight, pulse) {
  mat.emissive.setHex(highlight ? HIGHLIGHT : 0);
  mat.emissiveIntensity = highlight ? 0.55 + 1.1 * pulse : 0;
}
export function halo(parent, w, h, x, y, z) {
  const mesh = flatPlane(
    parent,
    w,
    h,
    x,
    y,
    z,
    new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, depthWrite: false, toneMapped: false }),
  );
  mesh.visible = false;
  mesh.renderOrder = 1;
  return mesh;
}
function tagAction(action, name, ...meshes) {
  for (const m of meshes) {
    m.userData.action = action;
    m.name = name;
  }
}

/** Airbus square lit pushbutton: blank when normal, legends light per state. */
function airbusPb(f, M, controls, spec) {
  const { action, name, x, y } = spec,
    w = spec.w || 0.026,
    h = spec.h || 0.026;
  box(f.s, w + 0.008, h + 0.008, 0.005, x, y, 0.0025, M.bezel);
  const mat = satin(0x15181b, 0.3, 0.15);
  const cap = box(f.d, w, h, 0.012, x, y, 0.009, mat);
  const lower = legendPlane(f.d, spec.lower || 'ON', x, y - h * 0.22, 0.0158, w * 0.8, h * 0.34, LIT.dim);
  const upper = spec.upper ? legendPlane(f.d, spec.upper, x, y + h * 0.22, 0.0158, w * 0.86, h * 0.34, LIT.dim) : null;
  const ring = halo(f.d, w + 0.02, h + 0.02, x, y, 0.0058);
  tagAction(action, name, cap, lower, ...(upper ? [upper] : []));
  const offStyle = spec.lower === 'OFF';
  const upperColor = LIT[spec.upperColor || 'amber'];
  const apply = (on, highlight, pulse, s) => {
    lower.material.color.copy(offStyle ? (on ? LIT.dim : LIT.white) : on ? LIT.blue : LIT.dim);
    if (upper) upper.material.color.copy(spec.upperOn?.(s) ? upperColor : LIT.dim);
    glowCap(mat, highlight, pulse);
    ring.visible = highlight;
    ring.material.opacity = 0.25 + 0.55 * pulse;
  };
  if (action) controls.push({ action, mat, cap, indicator: spec.indicator, set: apply });
  return { cap, apply };
}


/** FCU / EFIS style pushbutton with a green bar light. */
function fcuPb(f, M, controls, { action, name, x, y, label, indicator, w = 0.03, h = 0.017 }) {
  box(f.s, w + 0.006, h + 0.006, 0.004, x, y, 0.002, M.bezel);
  const mat = satin(0x2a2f34, 0.45, 0.12);
  const cap = box(f.d, w, h, 0.012, x, y, 0.008, mat);
  const tag = legendPlane(f.d, label, x, y - h * 0.16, 0.0148, w * 0.78, h * 0.5, new THREE.Color(0.85, 0.87, 0.86));
  const bar = flatPlane(f.d, w * 0.5, 0.0024, x, y + h * 0.28, 0.0148, glowMat(LIT.fcuDim));
  const ring = halo(f.d, w + 0.016, h + 0.016, x, y, 0.0045);
  tagAction(action, name, cap, tag, bar);
  if (action)
    controls.push({
      action,
      mat,
      cap,
      indicator,
      set: (on, highlight, pulse) => {
        bar.material.color.copy(on ? LIT.fcu : LIT.fcuDim);
        glowCap(mat, highlight, pulse);
        ring.visible = highlight;
        ring.material.opacity = 0.25 + 0.55 * pulse;
      },
    });
  return cap;
}
function glowMat(color) {
  return new THREE.MeshBasicMaterial({ color: color.clone(), toneMapped: false });
}

/** Rotary knob with pointer; optional action and indicator rotation. */
function deckKnob(f, M, controls, { action, name, x, y, r = 0.014, depth = 0.016, angles = null, indicator, ringLight }) {
  const skirt = cylinder(f.s, r * 1.18, r * 1.25, 0.004, x, y, 0.002, M.bezel, 24);
  skirt.rotation.x = Math.PI / 2;
  if (!action) {
    const k = cylinder(f.s, r * 0.92, r, depth, x, y, depth / 2 + 0.002, M.knob, 24);
    k.rotation.x = Math.PI / 2;
    box(f.s, r * 0.18, r * 0.85, 0.002, x, y + r * 0.45, depth + 0.0025, M.cap);
    return null;
  }
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0);
  f.d.add(pivot);
  const mat = M.knob.clone();
  const k = cylinder(pivot, r * 0.92, r, depth, 0, 0, depth / 2 + 0.002, mat, 24);
  k.rotation.x = Math.PI / 2;
  const mark = box(pivot, r * 0.2, r * 0.85, 0.002, 0, r * 0.45, depth + 0.0025, M.cap);
  let lamp = null;
  if (ringLight) {
    lamp = new THREE.Mesh(new THREE.RingGeometry(r * 1.28, r * 1.48, 28), glowMat(LIT.fcuDim));
    lamp.position.set(x, y, 0.0045);
    f.d.add(lamp);
  }
  tagAction(action, name, k, mark);
  controls.push({
    action,
    mat,
    cap: k,
    indicator,
    set: (on, highlight, pulse) => {
      if (angles) pivot.rotation.z = on ? angles[1] : angles[0];
      if (lamp) lamp.material.color.copy(on ? LIT.fcu : LIT.fcuDim);
      glowCap(mat, highlight, pulse);
    },
  });
  return pivot;
}

/** Toggle switch: the lever points to +local Y when on. */
function toggleSwitch(f, M, controls, { action, name, x, y, indicator, size = 1 }) {
  const nut = cylinder(f.s, 0.008 * size, 0.008 * size, 0.005, x, y, 0.0025, M.metal, 16);
  nut.rotation.x = Math.PI / 2;
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0.005);
  f.d.add(pivot);
  const mat = satin(0xc5cbce, 0.25, 0.85);
  const shaft = rod(pivot, v3(0, 0, 0), v3(0, 0, 0.024 * size), 0.0024 * size, mat, 0.0019 * size);
  const tip = sphere(pivot, 0.0042 * size, 0.0042 * size, 0.0058 * size, 0, 0, 0.026 * size, mat, 10);
  const hit = box(f.d, 0.026 * size, 0.034 * size, 0.032 * size, x, y, 0.016 * size, M.pick);
  tagAction(action, name, shaft, tip, hit);
  controls.push({
    action,
    mat,
    cap: shaft,
    indicator,
    set: (on, highlight, pulse) => {
      pivot.rotation.x = on ? -0.55 : 0.55;
      glowCap(mat, highlight, pulse);
    },
  });
}


// --- Display units --------------------------------------------------------------
/** Display unit: black bezel and an emissive canvas. Redrawn every `every` display ticks. */
function displayUnit(f, M, { x, y, w, h, cw, ch, drawer, name, every = 2, phase = 0, action = null, bezel = 0.024 }) {
  box(f.s, w + bezel, h + bezel * 1.25, 0.022, x, y, 0.011, M.bezel);
  const t = canvas(cw, ch);
  t.texture.anisotropy = 16;
  const mat = new THREE.MeshBasicMaterial({ map: t.texture, toneMapped: false });
  // The upper bezel shades the glass. Keep the reflection in the existing
  // display draw so the glass never interferes with pointer picking.
  const displayLight = { value: 0 };
  mat.customProgramCacheKey = () => 'flight-display-glass';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.displayLight = displayLight;
    shader.vertexShader = 'varying vec3 panelEye;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n panelEye = transpose(mat3(modelViewMatrix)) * (-mvPosition.xyz);',
    );
    shader.fragmentShader = 'varying vec3 panelEye; uniform float displayLight;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
       vec2 border = min(vMapUv,1.-vMapUv);
       float inset = smoothstep(0.,.032,min(border.x,border.y));
       vec3 look = normalize(panelEye);
       float grazing = pow(1.-clamp(look.z,0.,1.),3.);
       float skyBand = smoothstep(.62,1.08,vMapUv.y-look.y*.45);
       diffuseColor.rgb *= mix(.84,1.,inset);
       diffuseColor.rgb += vec3(.66,.81,1.)*displayLight*inset*skyBand*(.008+.035*grazing);`,
    );
  };
  const mesh = flatPlane(f.d, w, h, x, y, 0.0235, mat);
  mesh.name = name;
  if (action) mesh.userData.action = action;
  let blank = -1; // since when the glass is dark, as canvases.epoch
  return {
    t,
    mesh,
    displayLight,
    every,
    phase,
    draw: (s) => {
      const powered = displayPower(s);
      if (!powered && blank === canvases.epoch) return;
      drawer(t, s);
      blank = powered ? -1 : canvases.epoch;
      t.texture.needsUpdate = true;
    },
  };
}

function buildCockpit(jet) {
  // The other two are fitted into their models once those are there.
  if (!jet) return { cockpit: new THREE.Group(), controls: [], instruments: [], handles: [] };
  const c = cockpitA380(),
    soft = deckLight();
  c.cockpit.traverse((o) => o.isMesh && soft.apply(o.material));
  soft.load().catch((e) => console.warn(e.message));
  c.dispose = soft.dispose;
  const sky = new THREE.HemisphereLight(0xdceeff, 0x8a989c, 2.3);
  c.cockpit.add(sky);
  const illumination = new THREE.DirectionalLight(0xe6f0ff, 1.5);
  illumination.position.set(0.4, 0.9, 0.7);
  c.cockpit.add(illumination, illumination.target);
  const { shadow } = illumination;
  illumination.target.position.set(0.55, -0.3, -0.1);
  shadow.mapSize.set(2048, 2048);
  // Always casting: whether it does is compiled into every material that it lights.
  illumination.castShadow = true;
  Object.assign(shadow.camera, { left: -1.9, right: 1.9, top: 1.9, bottom: -1.9, near: 0.5, far: 6 });
  shadow.camera.updateProjectionMatrix();
  shadow.bias = -0.0006;
  shadow.normalBias = 0.007;
  shadow.radius = 2;
  shadow.autoUpdate = false;
  const drawn = new THREE.Vector3();
  let epoch;
  // 1 is daylight; at night the crew work by dim floodlights. `sun` points at the
  // sun in deck axes and `beam` says how much of it comes through the cloud.
  c.brightness = (v, sun, beam = 0) => {
    c.cockpit.userData.daylight = v;
    const day = clamp((v - 0.12) / 0.7, 0, 1);
    soft.uniforms.uDeckMix.value.set(day, (c.cockpit.userData.screens ?? 1) * (1 - 0.6 * day) * 0.5, sun ? beam : 0, soft.uniforms.uDeckMix.value.w);
    for (const instrument of c.instruments) {
      if (instrument.displayLight) instrument.displayLight.value = v * (.45 + .55 * beam);
    }
    if (!sun) {
      sky.intensity = 2.3 * v;
      illumination.intensity = 1.5 * v;
      return;
    }
    sky.intensity = (2.3 - 0.9 * beam) * v;
    illumination.intensity = 5.2 * beam;
    shadow.intensity = beam > 0.02 ? 1 : 0;
    illumination.position.copy(illumination.target.position).addScaledVector(sun, 3);
    if (beam > 0.02 && (c.cockpit.userData.moved || drawn.distanceToSquared(sun) > 4e-6 || !shadow.map || epoch !== canvases.epoch)) {
      c.cockpit.userData.moved = false;
      drawn.copy(sun);
      epoch = canvases.epoch;
      if (!shadow.map) shadowTarget(shadow);
      shadow.needsUpdate = true;
    }
  };
  return c;
}

/**
 * Both groups use a right-handed metric frame (+X starboard, +Y sky, -Z nose).
 * Render cockpit with a separate camera at its origin. State angles are degrees.
 */
export function createAircraft(type) {
  const jet = type === 'a380';
  const exterior = new THREE.Group();
  exterior.name = `${type} aircraft frame`;
  let flightdeck = buildCockpit(jet);
  const { brightness } = flightdeck;
  let displayTime = 1,
    displayTick = 0,
    painted = canvases.epoch,
    blinkTime = 0;
  function update(s, dt) {
    const elapsed = clamp(Number(dt) || 0, 0, 0.25);
    blinkTime = (blinkTime + elapsed) % 1.5;
    const pulse = 0.5 + 0.5 * Math.sin(blinkTime * Math.PI * 4);
    for (const c of flightdeck.controls) {
      const value = c.indicator ? c.indicator(s) : s[c.action];
      const on = Boolean(value);
      const highlight = Boolean(c.action) && c.action === s.guideAction;
      if (c.set) {
        c.set(on, highlight, pulse, s);
        continue;
      }
      c.mat.emissive?.setHex(highlight ? 0xff631e : on ? 0x22794d : 0x000000);
      if (c.mat.emissiveIntensity !== undefined) c.mat.emissiveIntensity = highlight ? 0.8 : on ? 0.6 : 0;
    }
    flightdeck.animate?.(s, elapsed, pulse, blinkTime);
    for (const pivot of flightdeck.handles) pivot.rotation.x = -(Number(s.throttle) || 0) * 0.82 + 0.25;
    if (flightdeck.stick)
      flightdeck.stick.rotation.set(-(Number(s.elevator) || 0) * 0.26, 0, (Number(s.aileron) || 0) * -0.28);
    // Displays redraw on a ~30 Hz tick; each one every `every` ticks, staggered by `phase`.
    displayTime += elapsed;
    if (painted !== canvases.epoch) {
      painted = canvases.epoch;
      displayTick = 0;
      displayTime = 1;
    }
    if (displayTime >= 1 / 30) {
      displayTime = displayTick === 0 ? 0 : displayTime % (1 / 30);
      for (const instrument of flightdeck.instruments)
        if (displayTick === 0 || (displayTick + (instrument.phase || 0)) % (instrument.every || 2) === 0) instrument.draw(s);
      displayTick++;
    }
  }
  function dispose() {
    flightdeck.dispose?.();
    const geometries = new Set(),
      materials = new Set(),
      textures = new Set();
    aircraft.imported?.dispose();
    exterior.removeFromParent();
    flightdeck.cockpit.traverse((obj) => {
      if (obj.geometry) geometries.add(obj.geometry);
      for (const m of [obj.material].flat())
        if (m) {
          materials.add(m);
          for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
        }
      if (obj.isInstancedMesh) obj.dispose();
    });
    flightdeck.cockpit.removeFromParent();
    geometries.forEach((g) => g.dispose());
    textures.forEach((t) => t.dispose());
    materials.forEach((m) => m.dispose());
    if (jet) legendCache.clear();
  }
  update({ gear: 1 }, 0);
  function fit(next) {
    const root = flightdeck.cockpit;
    root.add(next.deck);
    flightdeck = { ...next, cockpit: root };
    displayTick = 0;
    displayTime = 1;
  }
  const aircraft = { exterior, cockpit: flightdeck.cockpit, update, dispose, fit, brightness };
  return aircraft;
}

// Parts and displays the A380 flight deck is built from.
export {
  LIT,
  box,
  sphere,
  cylinder,
  rod,
  rounded,
  satin,
  quad,
  slab,
  flatPlane,
  mergeStatic,
  deckFrame,
  deckMaterials,
  legendTexture,
  legendPlane,
  glowCap,
  tagAction,
  airbusPb,
  fcuPb,
  deckKnob,
  toggleSwitch,
  displayUnit,
  displayPower,
};
