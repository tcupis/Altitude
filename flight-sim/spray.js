import * as T from 'three';
import { uploadActive } from './dynamic-buffer.js';
import { depthGLSL, landDepthGLSL, pictureSize } from './depth.js';

// Water and snow thrown up from a wet or snowy surface by the wheels, by the jet
// blast, and forwards by reverse thrust. Particles live in world axes around the
// aircraft and are left behind as it moves.
const MAX = 420;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SOURCES = {
  a380: {
    wheels: [[0, -9.4, -31, 0.35], [-6.1, -9.4, -7, 1], [6.1, -9.4, -7, 1], [-2.9, -9.4, -1.5, 1], [2.9, -9.4, -1.5, 1]],
    engines: [[-25.7, -9.2, 8], [-14.8, -9.2, 1], [14.8, -9.2, 1], [25.7, -9.2, 8]],
    size: 1, reach: 145,
  },
  c172: { wheels: [[0, -1.25, -1.3, 0.5], [-1.25, -1.25, 0.45, 1], [1.25, -1.25, 0.45, 1]], engines: [], size: 0.2, reach: 58 },
  f16: { wheels: [[0, -1.79, -3.44, 0.6], [-1.18, -1.79, 0.57, 1], [1.18, -1.79, 0.57, 1]], engines: [[0, -1.74, 5]], size: 0.34, reach: 150 },
};

const vertexShader = `
attribute vec4 state; // size, alpha, seed, snow
uniform float height;
varying vec4 vState;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
 vec4 q=modelViewMatrix*vec4(position,1.);
 vState=state;
 gl_Position=projectionMatrix*q;
 gl_PointSize=min(projectionMatrix[1][1]*height*.5*state.x/max(-q.z,.1),900.);
 #include <logdepthbuf_vertex>
}`;
const fragmentShader = `
uniform vec3 light;
${depthGLSL}
${landDepthGLSL}
varying vec4 vState;
#include <logdepthbuf_pars_fragment>
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}
void main(){
 if(vState.y<.004)discard;
 vec2 p=gl_PointCoord*2.-1.;
 float body=1.-smoothstep(.15,1.,length(p)+.5*(n(p*2.3+vState.z*31.)-.5)+.3*(n(p*6.+vState.z*17.)-.5));
 float alpha=body*vState.y*(.65+.5*n(p*9.+vState.z*71.));
 if(alpha<.004)discard;
 #include <logdepthbuf_fragment>
 // Fade out where the cloud meets the ground or the aircraft, rather than cutting.
 float land=landRange();
 float own=1./gl_FragCoord.w;
 alpha*=clamp((land-own)/(vState.x*.45)+.45,0.,1.);
 if(alpha<.003)discard;
 gl_FragColor=vec4(light*mix(vec3(.80,.86,.93),vec3(.97),vState.w),alpha);
}`;

export class Spray {
  constructor(scene, depth) {
    this.geometry = new T.BufferGeometry();
    this.position = new T.BufferAttribute(new Float32Array(MAX * 3), 3).setUsage(T.DynamicDrawUsage);
    this.state = new T.BufferAttribute(new Float32Array(MAX * 4), 4).setUsage(T.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.position);
    this.geometry.setAttribute('state', this.state);
    this.material = new T.ShaderMaterial({
      vertexShader, fragmentShader,
      uniforms: { light: { value: new T.Vector3() }, height: { value: 900 }, landDepth: { value: depth }, uPicture: pictureSize },
      transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
    });
    this.points = new T.Points(this.geometry, this.material);
    this.points.name = 'Runway spray';
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
    this.pool = Array.from({ length: MAX }, () => ({ life: 0, age: 1, at: new T.Vector3(), v: new T.Vector3(), size: 1, alpha: 0, seed: 0, snow: 0 }));
    this.next = 0;
    this.debt = new Float32Array(16);
    this.alive = 0;
    this.a = new T.Vector3();
  }
  emit(at, v, life, size, alpha, snow) {
    const p = this.pool[this.next];
    this.next = (this.next + 1) % MAX;
    p.at.copy(at);
    p.v.copy(v);
    Object.assign(p, { life, age: 0, size, alpha, snow, seed: Math.random() });
  }
  /** plane: the exterior group; ground velocity and wind in world axes, m/s. */
  update(s, type, plane, velocity, wind, wx, surface, daylight, height, dt) {
    const spec = SOURCES[type],
      jet = type === 'a380';
    const wet = wx ? clamp(wx.wetness || 0, 0, 1) : 0,
      snow = wx ? clamp(wx.surfaceSnow || 0, 0, 1) : 0;
    const film = Math.max(wet > 0.25 ? wet : 0, snow);
    const speed = (s.groundSpeed || 0) * 0.51444;
    const q = plane.quaternion,
      { a } = this;
    const rnd = () => Math.random() - 0.5;
    let slot = 0;
    if (film > 0 && s.grounded && dt > 0) {
      const fling = clamp((speed - spec.reach * 0.08) / (spec.reach * 0.42), 0, 1.2);
      for (const [x, y, z, share] of spec.wheels) {
        // No wheel, no spray.
        if (s.lost?.includes(!x ? 'gearNose' : x < 0 ? 'gearLeft' : 'gearRight')) {
          slot++;
          continue;
        }
        this.debt[slot] += dt * fling * film * share * 26;
        while (this.debt[slot] >= 1) {
          this.debt[slot]--;
          a.set(x + rnd() * 1.6 * spec.size, y + 0.3 * spec.size, z + rnd() * speed * dt * 2).applyQuaternion(q).add(plane.position);
          // Dragged along at first, up and out to the sides.
          const v = new T.Vector3((Math.sign(x) * 0.5 + rnd()) * 7 * spec.size, (2.5 + Math.random() * 5) * spec.size * (0.5 + fling), -speed * (0.25 + 0.3 * Math.random())).applyQuaternion(q);
          this.emit(a, v, (0.7 + Math.random() * 0.9) * (jet ? 1 : 0.6), (1.3 + Math.random() * 1.5) * spec.size, (jet ? 0.34 : type === 'f16' ? 0.2 : 0.13) * film * Math.min(1, fling + 0.2), snow);
        }
        slot++;
      }
      // Jet blast lifts water behind the engines; reversers throw it ahead of them.
      spec.engines.forEach(([x, y, z], i) => {
        const power = clamp(((s.engines[i] || 0) - 0.42) / 0.5, 0, 1);
        const back = jet && s.reverse && i > 0 && i < 3;
        this.debt[slot] += dt * power * film * 22;
        while (this.debt[slot] >= 1) {
          this.debt[slot]--;
          a.set(x + rnd() * 4 * (jet ? 1 : 0.4), y, back ? z - 4 : z + 16 + Math.random() * 14).applyQuaternion(q).add(plane.position);
          const v = new T.Vector3(rnd() * 11 + (back ? Math.sign(x) * 5 : 0), 2 + Math.random() * 5, back ? -14 - Math.random() * 14 : 22 + 20 * Math.random()).applyQuaternion(q);
          this.emit(a, v, 1 + Math.random() * 1.1, (3 + Math.random() * 3) * (jet ? 1 : 0.6), (back ? 0.2 : 0.14) * film * (0.3 + power), snow);
        }
        slot++;
      });
    }
    if (!this.alive && this.pool[(this.next + MAX - 1) % MAX].age >= this.pool[(this.next + MAX - 1) % MAX].life) {
      this.points.visible = false;
      return;
    }
    let count = 0;
    const floor = surface + 0.1;
    for (const p of this.pool) {
      if (p.age >= p.life) continue;
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) continue;
      // Drops slow quickly in the air and drift with the wind.
      p.v.x += (wind.x - p.v.x) * Math.min(1, dt * 1.9);
      p.v.z += (wind.z - p.v.z) * Math.min(1, dt * 1.9);
      p.v.y += (-2.2 - p.v.y) * Math.min(1, dt * (p.snow ? 1 : 1.5));
      p.at.addScaledVector(p.v, dt).addScaledVector(velocity, -dt);
      const size = p.size * (1 + 2.6 * k);
      p.at.y = Math.max(p.at.y, floor + size * 0.45);
      this.position.setXYZ(count, p.at.x, p.at.y, p.at.z);
      this.state.setXYZW(count, size * 2, p.alpha * Math.min(1, k * 9) * (1 - k) ** 1.4, p.seed, p.snow);
      count++;
    }
    this.alive = count;
    this.points.visible = count > 0;
    this.geometry.setDrawRange(0, count);
    uploadActive(this.position, count);
    uploadActive(this.state, count);
    this.material.uniforms.height.value = height;
    this.material.uniforms.light.value.setScalar(0.03 + daylight * 0.8);
  }
}
