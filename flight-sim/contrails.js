import * as T from 'three';
import { uploadActive } from './dynamic-buffer.js';
import { depthGLSL } from './depth.js';
import { DEG, R, clamp } from './guidance.js';

const LIFE = 72;
const INTERVAL = 0.18;
const MAX = Math.ceil(LIFE / INTERVAL) + 3;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// The view origin follows the aircraft. Invert its spherical tangent frame to
// store emitted vapour at a fixed geographic location, including lateral and
// vertical exhaust offsets on a banked aircraft.
function locate(s, source, point) {
  const a = s.lat * DEG;
  const up = R + source.y;
  const equator = Math.cos(a) * up + Math.sin(a) * source.z;
  const north = Math.sin(a) * up - Math.cos(a) * source.z;
  point.lat = Math.atan2(north, Math.hypot(equator, source.x)) / DEG;
  point.lon = s.lon + Math.atan2(source.x, equator) / DEG;
  point.alt = Math.hypot(equator, north, source.x) - R;
}

const vertexShader = `
attribute vec3 tangent;
attribute vec4 vapour;
varying vec4 vVapour;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vec3 t = mat3(modelViewMatrix) * tangent;
  vec3 across = cross(t, -normalize(p.xyz));
  if (dot(across, across) < 0.00001) across = cross(t, vec3(0.0, 1.0, 0.0));
  if (dot(across, across) < 0.00001) across = cross(t, vec3(1.0, 0.0, 0.0));
  p.xyz += normalize(across) * vapour.x * vapour.y;
  vVapour = vapour;
  gl_Position = projectionMatrix * p;
  #include <logdepthbuf_vertex>
}`;

const fragmentShader = `
uniform vec3 daylight;
uniform sampler2D landDepth;
${depthGLSL}
varying vec4 vVapour;
#include <logdepthbuf_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1.,0.)), f.x),
    mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), f.x), f.y);
}
void main() {
  float along = vVapour.w, across = vVapour.x;
  float turbulence = noise(vec2(along * 8., across * 2.));
  float detail = noise(vec2(along * 32., across * 5.));
  float edge = abs(across + (turbulence - .5) * .21);
  float soft = 1. - smoothstep(.18, .94, edge);
  float density = (.58 + .36 * turbulence + .18 * detail) * soft;
  float alpha = density * vVapour.z;
  if (alpha < .012) discard;
  #include <logdepthbuf_fragment>
  if (1. / gl_FragCoord.w > viewDepth(texelFetch(landDepth, ivec2(gl_FragCoord.xy), 0).r)) discard;
  gl_FragColor = vec4(daylight * (.83 + .19 * turbulence), alpha);
}`;

function makeTrail(material, scene) {
  const geometry = new T.BufferGeometry();
  for (const [name, size] of [['position', 3], ['tangent', 3], ['vapour', 4]]) {
    geometry.setAttribute(name, new T.BufferAttribute(new Float32Array(MAX * 2 * size), size).setUsage(T.DynamicDrawUsage));
  }
  geometry.setIndex(new T.BufferAttribute(new Uint16Array((MAX - 1) * 6), 1).setUsage(T.DynamicDrawUsage));
  geometry.setDrawRange(0, 0);
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Engine condensation trail';
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);
  return {
    mesh, points: [], projected: Array.from({ length: MAX }, () => new T.Vector3()),
    head: {}, active: false, run: 0,
  };
}

export class Contrails {
  constructor(scene, depth) {
    this.clock = 0;
    this.lastLocation = new T.Vector3();
    this.hasLocation = false;
    this.material = new T.ShaderMaterial({
      vertexShader, fragmentShader,
      uniforms: { daylight: { value: new T.Vector3(1, 1, 1) }, landDepth: { value: depth } },
      transparent: true, side: T.DoubleSide, forceSinglePass: true,
      depthWrite: false, depthTest: false, toneMapped: false,
    });
    this.trails = Array.from({ length: 4 }, () => makeTrail(this.material, scene));
    this.direction = new T.Vector3();
  }

  reset() {
    for (const trail of this.trails) {
      trail.points.length = 0;
      trail.active = false;
      trail.mesh.visible = false;
      trail.mesh.geometry.setDrawRange(0, 0);
    }
    this.clock = 0;
    this.hasLocation = false;
  }

  update(s, dt, f, sources) {
    if (!sources.length) {
      if (this.hasLocation) this.reset();
      return;
    }
    // A teleport or a fresh flight must not draw a connection across the globe.
    if (this.hasLocation) {
      f.project(this.lastLocation.x, this.lastLocation.y, this.lastLocation.z, this.direction);
      if (Math.hypot(this.direction.x, this.direction.z) > 3000 + 350 * dt) this.reset();
    }
    this.lastLocation.set(s.lat, s.lon, s.alt);
    this.hasLocation = true;
    this.clock += Math.max(0, dt);

    const cold = 1 - smooth(-49, -34, s.outsideTemp);
    const altitude = smooth(5900, 8200, s.alt);
    const daylight = clamp(f.sun ?? 1, 0, 1) * (1 - 0.4 * (f.sunDim ?? 0));
    const light = this.material.uniforms.daylight.value;
    light.set(.025 + daylight * 1.17, .034 + daylight * 1.15, .052 + daylight * 1.13);
    const windAngle = (f.wind ?? 0) * DEG;
    const windSpeed = (f.windSpeed ?? 0) * .51444;
    const windEast = -Math.sin(windAngle) * windSpeed;
    const windSouth = Math.cos(windAngle) * windSpeed;

    for (let i = 0; i < this.trails.length; i++) {
      const trail = this.trails[i], source = sources[i];
      const strength = source ? cold * altitude * smooth(.12, .65, source.w) : 0;
      const points = trail.points;
      while (points.length && this.clock - points[0].time > LIFE) points.shift();
      if (strength > .015) {
        if (!trail.active) trail.run++;
        locate(s, source, trail.head);
        Object.assign(trail.head, { time: this.clock, strength, run: trail.run });
        const last = points.at(-1);
        if (!trail.active || !last || this.clock - last.time >= INTERVAL) {
          if (points.length >= MAX - 1) points.shift();
          points.push({ ...trail.head });
        }
        trail.active = true;
      } else if (trail.active) {
        const last = points.at(-1);
        if (last && trail.head.time > last.time) points.push({ ...trail.head });
        trail.active = false;
      }
      while (points.length >= MAX) points.shift();
      const includeHead = trail.active && trail.head.time > points.at(-1)?.time;
      this.drawTrail(trail, f, includeHead, i, windEast, windSouth);
    }
  }

  drawTrail(trail, f, includeHead, engine, windEast, windSouth) {
    const points = trail.points;
    const count = points.length + Number(includeHead);
    const { geometry } = trail.mesh;
    trail.mesh.visible = count > 1;
    if (count < 2) return;

    const pointAt = i => i === points.length ? trail.head : points[i];
    for (let i = 0; i < count; i++) {
      const point = pointAt(i), age = this.clock - point.time;
      const p = f.project(point.lat, point.lon, point.alt, trail.projected[i]);
      const phase = point.time * 2.7 + engine * 15.4;
      const curl = Math.min(15, age * .31);
      p.x += age * windEast + curl * Math.sin(phase);
      p.z += age * windSouth + curl * Math.cos(phase * .78);
      p.y += curl * Math.sin(phase * 1.22) - Math.min(age * 1.4, 32);
    }

    const position = geometry.getAttribute('position');
    const tangent = geometry.getAttribute('tangent');
    const vapour = geometry.getAttribute('vapour');
    const index = geometry.index;
    let indices = 0;
    for (let i = 0; i < count; i++) {
      const point = pointAt(i), age = this.clock - point.time;
      const p = trail.projected[i];
      const previous = i > 0 && pointAt(i - 1).run === point.run;
      const next = i + 1 < count && pointAt(i + 1).run === point.run;
      const dir = this.direction.subVectors(trail.projected[next ? i + 1 : i], trail.projected[previous ? i - 1 : i]);
      if (dir.lengthSq() < .0001) dir.set(0, 0, 1);
      dir.normalize();
      const phase = point.time * 2.7 + engine * 15.4;
      const width = (1.15 + 3.1 * (1 - Math.exp(-age / 2.8)) + age * .24) * (1 + .14 * Math.sin(phase));
      const ends = previous && next ? 1 : 0;
      const alpha = point.strength * .91 * smooth(0, .6, age) * (1 - smooth(20, LIFE, age)) * ends;
      for (let side = 0; side < 2; side++) {
        const vertex = i * 2 + side;
        position.setXYZ(vertex, p.x, p.y, p.z);
        tangent.setXYZ(vertex, dir.x, dir.y, dir.z);
        vapour.setXYZW(vertex, side * 2 - 1, width, alpha, (point.time % 2048) + engine * 21);
      }
      if (next) {
        const a = i * 2;
        index.array[indices] = a;
        index.array[indices + 1] = a + 1;
        index.array[indices + 2] = a + 2;
        index.array[indices + 3] = a + 1;
        index.array[indices + 4] = a + 3;
        index.array[indices + 5] = a + 2;
        indices += 6;
      }
    }
    uploadActive(position, count * 2);
    uploadActive(tangent, count * 2);
    uploadActive(vapour, count * 2);
    uploadActive(index, indices);
    geometry.setDrawRange(0, indices);
  }

  dispose() {
    for (const { mesh } of this.trails) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.material.dispose();
  }
}
