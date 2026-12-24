import * as T from 'three';
import { uploadActive } from './dynamic-buffer.js';
import { depthGLSL, landDepthGLSL, pictureSize } from './depth.js';
import { AIRFRAME } from './structure.js';
import { hitPrism } from './geo/solids.js';
import { by } from './kinds.js';

// What comes off a broken aircraft: the torn pieces themselves, scraps of skin,
// sparks, fire, smoke and fuel. Pieces fly on under their own weight and drag
// and stay where they fall. Particles and scraps live in world axes around the
// aircraft, like the spray from the runway.
// Nothing burns or smokes without a cause: fire needs fuel and something to light
// it, an engine that has gone leaves only its torn pylon, and a wing broken outside
// its tank leaves nothing but scraps.
const PUFFS = 900,
  SCRAPS = 140,
  PIECES = 16,
  G = 9.81,
  DEG = Math.PI / 180,
  EARTH = 6371000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = () => Math.random() - 0.5;
// Speed of fall (m/s) at which drag balances weight.
const FALL = { engine: 95, propeller: 45, gear: 70, wing: 42, aileron: 24, flap: 26, elevator: 22, rudder: 22, aft: 60, nose: 75, fin: 32, tailplane: 30 };

const vertexShader = `
attribute vec4 state; // size, alpha, seed, heat
attribute vec3 tint;
uniform float height;
varying vec4 vState; varying vec3 vTint;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
 vec4 q=modelViewMatrix*vec4(position,1.);
 vState=state;vTint=tint;
 gl_Position=projectionMatrix*q;
 gl_PointSize=clamp(projectionMatrix[1][1]*height*.5*state.x/max(-q.z,.1),1.5,1000.);
 #include <logdepthbuf_vertex>
}`;
const fragmentShader = `
uniform vec3 light;
${depthGLSL}
${landDepthGLSL}
varying vec4 vState; varying vec3 vTint;
#include <logdepthbuf_pars_fragment>
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}
void main(){
 vec2 p=gl_PointCoord*2.-1.;
 float turn=vState.z*6.28;
 p=mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*p;
 float lumps=n(p*2.1+vState.z*31.)*.6+n(p*5.3+vState.z*17.)*.4;
 float body=1.-smoothstep(.2,1.,length(p)+.75*(lumps-.45));
 float alpha=body*vState.y;
 if(alpha<.004)discard;
 #include <logdepthbuf_fragment>
 float land=landRange();
 float own=1./gl_FragCoord.w;
 alpha*=clamp((land-own)/(vState.x*.4)+.5,0.,1.);
 if(alpha<.003)discard;
 float shade=.62+.55*n(p*3.1+vState.z*9.)-.22*gl_PointCoord.y;
 vec3 fire=mix(vec3(1.,.16,.02),vec3(1.,.66,.22),smoothstep(.3,1.05,body*lumps*1.9))*(1.1+1.9*lumps*body);
 gl_FragColor=vec4(mix(light*vTint*shade,fire,smoothstep(.0,.5,vState.w)),alpha);
}`;

export class Wreckage {
  constructor(scene, vapour, depth) {
    this.scene = scene;
    const g = (this.geometry = new T.BufferGeometry());
    const attribute = (name, size) => {
      const a = new T.BufferAttribute(new Float32Array(PUFFS * size), size).setUsage(T.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.position = attribute('position', 3);
    this.state = attribute('state', 4);
    this.tint = attribute('tint', 3);
    g.setDrawRange(0, 0);
    this.material = new T.ShaderMaterial({
      vertexShader, fragmentShader,
      uniforms: { light: { value: new T.Vector3() }, height: { value: 900 }, landDepth: { value: depth }, uPicture: pictureSize },
      transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
    });
    this.points = new T.Points(g, this.material);
    this.points.name = 'Fire and smoke';
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    vapour.add(this.points);
    const scrap = new T.BufferGeometry();
    scrap.setAttribute('position', new T.Float32BufferAttribute([-0.5, 0, -0.35, 0.45, 0.06, -0.4, 0.2, -0.04, 0.5, -0.4, 0.05, 0.3], 3));
    scrap.setIndex([0, 1, 2, 0, 2, 3]);
    scrap.computeVertexNormals();
    this.scraps = new T.InstancedMesh(scrap, new T.MeshStandardMaterial({ color: 0xa9adb0, roughness: 0.55, metalness: 0.5, side: T.DoubleSide }), SCRAPS);
    this.scraps.frustumCulled = false;
    this.scraps.count = 0;
    this.scraps.name = 'Scraps of skin';
    scene.add(this.scraps);
    this.matrix = new T.Matrix4();
    this.q = new T.Quaternion();
    this.a = new T.Vector3();
    this.b = new T.Vector3();
    this.size = new T.Vector3();
    this.puffs = Array.from({ length: PUFFS }, () => ({ life: 0, age: 1, at: new T.Vector3(), v: new T.Vector3(), tint: [1, 1, 1] }));
    this.bits = Array.from({ length: SCRAPS }, () => ({ life: 0, age: 1, at: new T.Vector3(), v: new T.Vector3(), axis: new T.Vector3(), turn: 0, rate: 0, size: 1 }));
    this.pieces = [];
    this.clear();
  }
  clear() {
    for (const p of this.pieces) p.model.dispose();
    this.pieces.length = 0;
    for (const p of this.puffs) p.age = p.life = 0;
    for (const p of this.bits) p.age = p.life = 0;
    this.nextPuff = this.nextBit = this.seen = 0;
    this.debt = {};
    this.burning = 0;
    this.wounds = [];
    this.blow = 0;
    this.crushed = null;
    this.wall = { nx: 0, ny: 0, nz: 0, depth: 0 };
    this.scraps.count = 0;
    this.geometry.setDrawRange(0, 0);
    this.flight = null;
  }
  puff(at, v, life, size, alpha, heat, tint, { grow = 2.5, rise = 0, slow = 1.2 } = {}) {
    const p = this.puffs[this.nextPuff];
    this.nextPuff = (this.nextPuff + 1) % PUFFS;
    p.at.copy(at);
    p.v.copy(v);
    Object.assign(p, { life, age: 0, size, alpha, heat, tint, grow, rise, slow, seed: Math.random() });
  }
  scrap(at, v, size) {
    const p = this.bits[this.nextBit];
    this.nextBit = (this.nextBit + 1) % SCRAPS;
    p.at.copy(at);
    p.v.copy(v);
    p.axis.set(rnd(), rnd(), rnd()).normalize();
    Object.assign(p, { life: 30, age: 0, size, turn: Math.random() * 6, rate: 4 + Math.random() * 14 });
  }
  // Steady sources give out so many puffs a second whatever the frame rate.
  every(key, rate, dt, emit) {
    this.debt[key] = Math.min(12, (this.debt[key] || 0) + rate * dt);
    while (this.debt[key] >= 1) {
      this.debt[key]--;
      emit(Math.random());
    }
  }
  // A point of the airframe, in world axes around the aircraft.
  spot(x, y, z, out = this.a) {
    return out.set(x, y, z).applyQuaternion(this.plane.quaternion).add(this.plane.position);
  }
  // Whether a point of the aircraft is still part of it.
  stands(x, y, z) {
    return this.model?.intact?.(x, y, z) ?? true;
  }
  // Where a part broke, in the aircraft frame.
  stump(event, at) {
    const { parts, root, span, axis } = AIRFRAME[this.type],
      part = parts[event.name];
    if (event.name.startsWith('engine') && part.box) return new T.Vector3((part.box[0][0] + part.box[1][0]) / 2, part.box[1][1] + (this.jet ? 0.6 : 0), part.box[1][2] - (this.jet ? 2.5 : 0));
    if (part.along === 'x' && event.station != null) {
      const b = clamp((event.station - root) / span, 0, 1),
        wing = event.name.startsWith('wing');
      return new T.Vector3(part.side * event.station, wing && this.jet ? -4.6 + 3.9 * b : at.y, wing ? axis[0] + (axis[1] - axis[0]) * b : at.z);
    }
    if (part.along === 'y' && event.station != null) return new T.Vector3(0, event.station, at.z);
    if (part.along === 'z' && event.station != null) return new T.Vector3(0, 0, event.station);
    return at.clone();
  }
  tearOff(event, s, model, velocity) {
    const jet = this.jet,
      part = AIRFRAME[this.type].parts[event.name],
      scale = by(this.type, 1, 0.17, 0.26),
      engine = event.name.startsWith('engine') || event.name === by(this.type, '', 'nose', 'aft'),
      wing = event.name.startsWith('wing');
    const shape = model?.shed?.(event, this.plane);
    const at = shape ? shape.at.clone() : new T.Vector3(...(part.box ? [0, 1, 2].map((i) => (part.box[0][i] + part.box[1][i]) / 2) : [0, 0, 0]));
    const out = new T.Vector3(Math.sign(at.x) * 3, event.cause === 'impact' ? 0 : 2 + Math.random() * 4, 3).multiplyScalar(jet ? 1 : 0.6).applyQuaternion(this.plane.quaternion);
    const speed = velocity.clone();
    if (event.direction) {
      // What struck the obstacle has been stopped by it.
      const n = this.b.set(event.direction[1], -event.direction[2], -event.direction[0]).applyQuaternion(this.plane.quaternion),
        into = -speed.dot(n);
      if (into > 0) speed.addScaledVector(n, into * (1 + 0.08 * Math.random()));
      speed.multiplyScalar(0.85);
    }
    // Fuel left in this side, and what might light it.
    const wet = event.fuel && s.fuel > 1,
      lit = wet && (event.cause === 'fire' || (event.cause === 'impact' ? event.speed > 25 : Math.random() < 0.25));
    if (shape) {
      if (this.pieces.length >= PIECES) this.pieces.shift().model.dispose();
      const world = this.spot(shape.at.x, shape.at.y, shape.at.z, new T.Vector3()),
        kind = event.name.replace(/Left|Right|Nose|\d/g, '');
      const piece = {
        id: event.id,
        model: shape, kind,
        lat: s.lat - world.z / EARTH / DEG, lon: s.lon + world.x / (EARTH * Math.max(0.01, Math.cos(s.lat * DEG))) / DEG, alt: world.y,
        v: speed.add(out), q: this.plane.quaternion.clone(),
        spin: new T.Vector3(rnd(), rnd() * 0.6, rnd()).multiplyScalar(jet ? (shape.size.length() > 18 ? 1.6 : 4) : 7),
        fall: (FALL[kind] ?? 26) * (wing ? 0.8 + 0.2 * Math.min(1, shape.size.length() / (jet ? 30 : 5)) : 1), still: 0,
        // A hot engine trails smoke for a few seconds, torn tanks burn or drip.
        smoke: engine ? (event.cause === 'fire' ? 30 : event.running ? 7 : 0) : lit ? 25 : 0,
        flame: engine ? (event.cause === 'fire' ? 20 : 0) : lit ? 25 : 0,
        fuel: wet,
      };
      this.scene.add(shape.group);
      this.pieces.push(piece);
    }
    // Scraps burst from the break.
    const edge = this.stump(event, at),
      count = part.box ? 22 : 8;
    for (let i = 0; i < count; i++) {
      this.spot(edge.x + rnd() * 3 * scale, edge.y + this.bend(edge.x, edge.z) + rnd() * 2 * scale, edge.z + rnd() * 8 * scale);
      this.b.copy(velocity).multiplyScalar(0.75 + 0.2 * Math.random()).add(out).add(this.size.set(rnd(), rnd(), rnd()).multiplyScalar(by(this.type, 22, 8, 16)));
      this.scrap(this.a, this.b, (0.3 + Math.random() ** 2 * 2.2) * by(this.type, 1, 0.22, 0.3));
      if (i % 2) this.puff(this.a, this.b.multiplyScalar(0.5), 0.5 + 0.6 * Math.random(), 1.8 * scale, 0.28, 0, [0.5, 0.5, 0.5]);
    }
    // Leaks from the stump. An engine's fuel line is shut off at the spar.
    if (wing && wet) this.wounds.push({ name: event.name, at: edge, age: 0, lasts: lit ? 45 : 60, fire: lit ? 30 : 0, mist: 1 });
    else if (engine && event.cause !== 'fire' && event.running && s.fuel > 1) this.wounds.push({ name: event.name, at: edge, age: 0, lasts: 5, fire: Math.random() < 0.35 ? 2.5 : 0, mist: 0.45 });
    else if (engine && event.cause === 'fire') this.wounds.push({ name: event.name, at: edge, age: 0, lasts: 12, fire: 9, mist: 0.3 });
    // A wound further out has gone with the piece.
    this.wounds = this.wounds.filter((x) => this.stands(x.at.x - Math.sign(x.at.x) * (jet ? 1.6 : 0.25), x.at.y, x.at.z));
  }
  fireball(strength) {
    const jet = this.jet,
      k = by(this.type, 1, 0.24, 0.42) * strength;
    const [cx, cy, cz] = this.core;
    for (let i = 0; i < 46; i++) {
      this.spot(cx + rnd() * 26 * k, cy + rnd() * 5 * k, cz + rnd() * 30 * k);
      this.b.set(rnd() * 34, 6 + Math.random() * 24, rnd() * 34).multiplyScalar(k).addScaledVector(this.velocity, 0.35);
      this.puff(this.a, this.b, 1.1 + Math.random() * 1.6, (6 + Math.random() * 9) * k, 0.85, 1, [0.1, 0.095, 0.09], { grow: 2.4, rise: 9 * k, slow: 1.6 });
    }
    for (let i = 0; i < 22; i++) {
      this.spot(cx + rnd() * 20 * k, cy + 2, cz + rnd() * 20 * k);
      this.b.set(rnd() * 50, 12 + Math.random() * 26, rnd() * 50).multiplyScalar(jet ? 1 : 0.5).addScaledVector(this.velocity, 0.5);
      this.scrap(this.a, this.b, (0.5 + Math.random() * 1.8) * (jet ? 1 : 0.25));
    }
  }
  /** plane: the exterior group. velocity and wind in world axes, m/s. near: solids
   * around the aircraft, as gathered for collisions. */
  update(s, type, plane, model, velocity, wind, f, ground, surface, daylight, height, dt, near = null) {
    const jet = (this.jet = type === 'a380');
    this.type = type;
    this.plane = plane;
    this.velocity = velocity;
    this.bend = model?.bend ?? (() => 0);
    this.model = model;
    this.near = near;
    // The tanks: in the wing box, where a hard crash starts its fire.
    this.core = by(type, [0, -4, 0], [0, 0.8, 0.2], [0, 0.1, 0.6]);
    this.material.uniforms.height.value = height;
    this.material.uniforms.light.value.setScalar(0.02 + daylight * 0.95);
    // A new flight, or a repaired aircraft, starts clean.
    if (this.flight !== s || (s.shed?.length ?? 0) < (this.count ?? 0) || (!s.lost?.length && this.pieces.length)) {
      this.clear();
      this.flight = s;
      this.seen = 0;
      this.wrecked = s.wreck;
    }
    this.count = s.shed?.length ?? 0;
    for (const event of s.shed ?? [])
      if (event.id > this.seen) {
        this.seen = event.id;
        this.tearOff(event, s, model, velocity);
      }
    const speed = velocity.length(),
      scale = by(type, 1, 0.2, 0.32);
    if (s.wreck && dt > 0) {
      // It takes a hard blow to burst the tanks and light what comes out. A later
      // blow can do what the first did not.
      const hard = s.impact?.speed ?? 0;
      if (!this.burning && s.fuel > by(type, 800, 8, 60) && hard > by(type, 22, 17, 20) && hard > (this.blow ?? 0)) {
        this.burning = 1;
        this.fireball(clamp(hard / 60, 0.6, 1.3));
      }
      this.blow = Math.max(this.blow ?? 0, hard);
    } else this.blow = 0;
    this.wrecked = s.wreck || s.crashed;
    if (s.crush && s.crush.time !== this.crushed && dt > 0) {
      this.crushed = s.crush.time;
      this.crumble(s.crush, velocity);
    }
    if (dt > 0) this.sources(s, speed, scale, surface, dt);
    this.movePieces(s, f, ground, wind, dt);
    this.moveBits(velocity, wind, surface, dt);
    this.movePuffs(velocity, wind, surface, dt);
  }
  sources(s, speed, scale, surface, dt, surfaceWet = this.wet ?? 0) {
    const jet = this.jet,
      low = s.alt - surface < by(this.type, 22, 4, 5),
      trail = clamp(speed / 3.5, 12, 45),
      { a, b } = this;
    this.wounds = this.wounds.filter((x) => (x.age += dt) < x.lasts && !(s.crashed && x.age > 25) && s.fuel > 1);
    for (const x of this.wounds) {
      const fade = clamp((1 - x.age / x.lasts) * 2, 0, 1),
        heat = x.fire ? clamp(1.4 * (1 - x.age / x.fire), 0, 1) : 0;
      // Fuel leaves as pale mist, or burns with black smoke.
      this.every(x.name, trail, dt, (k) => {
        this.spot(x.at.x, x.at.y + this.bend(x.at.x, x.at.z), x.at.z + 2 * scale);
        a.addScaledVector(this.velocity, -k * dt);
        b.copy(this.velocity).multiplyScalar(0.12).add(this.size.set(rnd(), rnd(), rnd()).multiplyScalar(4 * scale));
        const grey = 0.82 - 0.68 * clamp(heat * 2, 0, 1);
        this.puff(a, b, heat ? 3 + Math.random() * 2 : 1.2 + Math.random(), (1.8 + Math.random()) * scale, (heat ? 0.45 : 0.26 * x.mist) * fade, 0, [grey, grey, grey], { grow: heat ? 4 : 2.6 });
      });
      if (heat > 0.05) this.every('flame ' + x.name, 70, dt, () => {
        this.spot(x.at.x + rnd() * 1.2 * scale, x.at.y + this.bend(x.at.x, x.at.z) + rnd() * scale, x.at.z + (2 + rnd() * 3) * scale);
        b.copy(this.velocity).multiplyScalar(0.72 + 0.2 * Math.random());
        this.puff(a, b, (0.22 + Math.random() * 0.4) * (0.4 + 0.6 * heat), (1 + 1.5 * Math.random()) * scale, 0.65 * heat, 1, [0.2, 0.2, 0.2], { grow: 1, slow: 1.5 });
      });
    }
    // An engine on fire that is still in its place. Flames while it is fed, smoke
    // until it has cooled.
    const engines = jet ? [[-25.7, -5.5, 3], [-14.85, -6.6, -4.6], [14.85, -6.6, -4.6], [25.7, -5.5, 3]] : [by(this.type, null, [0.2, -0.3, -1.2], [0, 0, 5.7])];
    engines.forEach((at, i) => {
      const fire = s.fire?.[i] ?? 0;
      if (fire < 0.004 || s.lost?.includes('engine' + (i + 1)) || !this.stands(...at)) return;
      const fed = s.failures?.['engineFire' + (i + 1)] ? 1 : 0;
      this.every('fire' + i, trail, dt, (k) => {
        this.spot(at[0], at[1] + this.bend(at[0], at[2]), at[2]);
        a.addScaledVector(this.velocity, -k * dt);
        b.copy(this.velocity).multiplyScalar(0.55);
        const size = 0.45 + 0.75 * Math.sqrt(fire);
        if (fed) this.puff(a, b, 0.22 + Math.random() * 0.25 + fire * 0.2, 2.2 * scale * size, 0.7, 1, [0.2, 0.2, 0.2], { grow: 0.7, slow: 2 });
        const grey = fed ? 0.13 : 0.5;
        this.puff(a, b.multiplyScalar(0.3), 2.5 + Math.random() * 1.5, 1.8 * scale * size, 0.4 * clamp(fire * 5, 0.2, 1), 0, [grey, grey, grey], { grow: 4 });
      });
    });
    // Rubber: a puff as the wheels spin up, and smoke while the tyres scrub.
    if (s.grounded && !s.wreck && s.skid > 1.5 && speed > 3) {
      const wet = clamp(surfaceWet, 0, 1);
      if (wet < 0.5) for (const [x, z, leg] of jet ? [[-6.1, 0, 'gearLeft'], [6.1, 0, 'gearRight'], [-2.9, 4, 'gearLeft'], [2.9, 4, 'gearRight']] : [-1.2, 1.2].map((x) => [x, by(this.type, 0, 0.4, 0.57), x < 0 ? 'gearLeft' : 'gearRight'])) {
        if (s.lost?.includes(leg)) continue;
        this.every('tyre' + x, 9 * clamp(s.skid, 0, 6), dt, (k) => {
          this.spot(x, 0, z);
          a.y = surface + 0.3 * scale;
          a.addScaledVector(this.velocity, -k * dt);
          b.copy(this.velocity).multiplyScalar(0.1 + 0.15 * Math.random()).add(this.size.set(rnd() * 3, 1 + Math.random(), rnd() * 3).multiplyScalar(scale));
          this.puff(a, b, 0.9 + Math.random() * 0.9, (1 + Math.random() * 0.8) * by(this.type, 1, 0.3, 0.45), 0.3 * (1 - wet), 0, [0.72, 0.73, 0.75], { grow: 3 });
        });
      }
    }
    if (!s.wreck) return;
    // Metal dragged along the ground throws sparks and dirt.
    if (low && !s.crashed && speed > 3) {
      const x = () => rnd() * by(this.type, 16, 3, 4),
        z = () => rnd() * by(this.type, 40, 4, 9);
      this.every('sparks', clamp(speed, 0, 60) * 1.1, dt, () => {
        const px = x(), pz = z();
        if (!this.stands(px, 0, pz)) return;
        this.spot(px, 0, pz);
        a.y = surface + 0.4 * scale;
        b.copy(this.velocity).multiplyScalar(0.6 + Math.random() * 0.4).add(this.size.set(rnd() * 14, 2 + Math.random() * 9, rnd() * 14).multiplyScalar(jet ? 1 : 0.5));
        this.puff(a, b, 0.25 + Math.random() * 0.4, 0.32 * (jet ? 1 : 0.35), 1, 1, [1, 1, 1], { grow: 0, rise: -12, slow: 0.6 });
      });
      this.every('dust', clamp(speed, 0, 70) * 0.5, dt, () => {
        const px = x() * 1.5, pz = z();
        if (!this.stands(px, 0, pz)) return;
        this.spot(px, 0, pz);
        a.y = surface + 1 * scale;
        b.copy(this.velocity).multiplyScalar(0.35).add(this.size.set(rnd() * 9, 2 + Math.random() * 5, rnd() * 9).multiplyScalar(scale));
        this.puff(a, b, 2 + Math.random() * 2, (3 + Math.random() * 3) * scale, s.soft ? 0.24 : 0.42, 0, s.soft ? [0.47, 0.46, 0.44] : [0.42, 0.37, 0.3], { grow: 2.6 });
      });
    }
    if (this.burning > 0) {
      this.burning = Math.max(0, this.burning - dt / 110);
      const size = scale * (0.5 + 0.5 * this.burning);
      this.every('flames', 22, dt, () => {
        this.spot(this.core[0] + rnd() * 20 * scale, 0, this.core[2] + rnd() * 26 * scale);
        a.y = Math.max(surface + 1.5 * scale, a.y - 3 * scale);
        this.puff(a, b.copy(this.velocity).multiplyScalar(0.6).add(this.size.set(rnd() * 3, 5, rnd() * 3).multiplyScalar(size)), 0.6 + Math.random() * 0.7, (4.5 + Math.random() * 4) * size, 0.75, 1, [0.1, 0.1, 0.1], { grow: 0.5, rise: 7 * size });
      });
      this.every('smoke', 9, dt, () => {
        this.spot(rnd() * 14 * scale, 0, rnd() * 18 * scale);
        a.y = Math.max(a.y, surface + 5 * scale);
        this.puff(a, b.copy(this.velocity).multiplyScalar(0.3).add(this.size.set(rnd() * 3, 7, rnd() * 3).multiplyScalar(scale)), 8 + Math.random() * 5, (6 + Math.random() * 4) * size, 0.6, 0, [0.07, 0.068, 0.065], { grow: 3.2, rise: 6.5 * Math.sqrt(scale) });
      });
    }
  }
  // Dust and scraps where the nose or tail folds against what it has hit.
  crumble(crush, velocity) {
    const jet = this.jet,
      k = by(this.type, 1, 0.22, 0.32),
      n = Math.round(clamp(crush.speed / 3, 3, 22));
    for (let i = 0; i < n; i++) {
      this.spot(crush.at[0] + rnd() * 6 * k, crush.at[1] + rnd() * 6 * k, crush.at[2]);
      this.b.copy(velocity).multiplyScalar(-0.12).add(this.size.set(rnd() * 22, 3 + rnd() * 14, rnd() * 22).multiplyScalar(jet ? 1 : 0.4));
      this.scrap(this.a, this.b, (0.3 + Math.random() * 1.6) * by(this.type, 1, 0.22, 0.3));
      this.puff(this.a, this.b.multiplyScalar(0.5), 2.5 + Math.random() * 2.5, (3 + Math.random() * 3) * k, 0.45, 0, crush.solid ? [0.56, 0.54, 0.51] : [0.42, 0.37, 0.3], { grow: 3 });
    }
  }
  // Stops a piece at the walls around the aircraft. Returns true if it struck one.
  blocked(p, x0, y0, z0) {
    const near = this.near;
    if (!near?.items.length) return false;
    const east = EARTH * Math.max(0.01, Math.cos(near.lat * DEG)) * DEG,
      x = (p.lon - near.lon) * east,
      z = (near.lat - p.lat) * EARTH * DEG,
      out = this.wall;
    for (const item of near.items) {
      if (item.soup || !item.pack) continue;
      if (!hitPrism(item.pack, item.index, x0 - item.x, y0 - item.y, z0 - item.z, x - item.x, p.alt - item.y, z - item.z, out)) continue;
      const into = p.v.x * out.nx + p.v.y * out.ny + p.v.z * out.nz;
      p.lat = near.lat - (z0 + out.nz * 0.05) / EARTH / DEG;
      p.lon = near.lon + (x0 + out.nx * 0.05) / east;
      p.alt = y0 + out.ny * 0.05;
      if (into < 0) {
        p.v.x -= out.nx * into * 1.15;
        p.v.y -= out.ny * into * 1.15;
        p.v.z -= out.nz * into * 1.15;
        p.v.multiplyScalar(0.8);
        p.spin.multiplyScalar(0.7).add(this.b.set(rnd(), rnd(), rnd()).multiplyScalar(Math.min(3, -into * 0.06)));
        if (into < -8) this.thud(p, -into, true);
      }
      return true;
    }
    return false;
  }
  movePieces(s, f, ground, wind, dt) {
    const { a, b, q } = this;
    for (const p of this.pieces) {
      const g = p.model.group,
        half = p.model.size;
      if (p.still < 1 && dt > 0) {
        for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) {
          const h = Math.min(left, 1 / 60);
          a.copy(p.v).sub(wind);
          p.v.addScaledVector(a, -Math.min(0.9 / h, (G * a.length()) / p.fall ** 2) * h);
          p.v.y -= G * h;
          const near = this.near,
            before = near && [(p.lon - near.lon) * EARTH * Math.max(0.01, Math.cos(near.lat * DEG)) * DEG, p.alt, (near.lat - p.lat) * EARTH * DEG];
          p.alt += p.v.y * h;
          p.lat -= (p.v.z * h) / EARTH / DEG;
          p.lon += (p.v.x * h) / (EARTH * Math.max(0.01, Math.cos(p.lat * DEG))) / DEG;
          if (before) this.blocked(p, ...before);
          const turn = p.spin.length();
          if (turn > 1e-4) p.q.premultiply(q.setFromAxisAngle(a.copy(p.spin).divideScalar(turn), turn * h)).normalize();
          const floor = ground(p.lat, p.lon);
          // How far the piece reaches below its middle as it lies.
          let reach = 0,
            flat = 0,
            thin = Infinity;
          ['x', 'y', 'z'].forEach((axis, i) => {
            const up = a.set(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(p.q).y;
            reach += Math.abs(up) * half[axis] * 0.46;
            if (half[axis] < thin) {
              thin = half[axis];
              flat = i;
            }
          });
          if (p.alt - reach > floor) continue;
          p.alt = floor + reach;
          const blow = -p.v.y;
          if (blow > 4) this.thud(p, blow);
          // A tank that comes down hard bursts and may catch fire.
          if (p.fuel && blow > 12) {
            p.fuel = false;
            if (Math.random() < 0.6) p.smoke = p.flame = 40;
          }
          p.v.y = blow > 2 ? blow * 0.22 : 0;
          const slide = Math.hypot(p.v.x, p.v.z),
            keep = slide > 0 ? Math.max(0, slide - 5.5 * h - blow * 0.35) / slide : 0;
          p.v.x *= keep;
          p.v.z *= keep;
          if (blow > 3) p.spin.multiplyScalar(0.6).add(b.set(rnd(), rnd() * 0.4, rnd()).multiplyScalar(Math.min(2, blow * 0.08)));
          // It topples until its thinnest side faces up.
          a.set(+(flat === 0), +(flat === 1), +(flat === 2)).applyQuaternion(p.q);
          if (a.y < 0) a.negate();
          b.set(0, 1, 0).cross(a).negate();
          p.spin.multiplyScalar(Math.exp(-h * 3)).addScaledVector(b, h * 9);
          p.still = slide < 0.4 && p.spin.length() < 0.08 ? p.still + h : 0;
        }
      }
      f.project(p.lat, p.lon, p.alt, g.position);
      g.quaternion.copy(p.q);
      g.visible = g.position.length() < 30000;
      p.model.place();
      if (p.smoke > 0 && dt > 0) {
        p.smoke -= dt;
        this.every('piece' + p.id, 14, dt, () => {
          a.copy(g.position);
          b.copy(p.v).multiplyScalar(0.2);
          const k = by(this.type, 1, 0.2, 0.3);
          this.puff(a, b, 3, 2.2 * k, 0.4 * clamp(p.smoke / 6, 0, 1), 0, p.flame > 0 ? [0.1, 0.1, 0.1] : [0.3, 0.3, 0.3], { grow: 3, rise: 3 * k });
        });
        if ((p.flame -= dt) > 0) this.every('burn' + p.id, 26, dt, () => {
          const k = by(this.type, 1, 0.2, 0.3);
          a.copy(g.position).add(this.size.set(rnd() * 5, 1, rnd() * 5).multiplyScalar(k));
          this.puff(a, b.copy(p.v).multiplyScalar(0.7), 0.35 + 0.5 * Math.random(), (1.4 + 1.4 * Math.random()) * k, 0.7 * clamp(p.flame / 6, 0, 1), 1, [0.1, 0.1, 0.1], { grow: 0.8, rise: 5 * k });
        });
      }
    }
  }
  thud(p, blow, wall = false) {
    const k = by(this.type, 1, 0.22, 0.3),
      n = Math.min(14, Math.round(blow / 3));
    for (let i = 0; i < n; i++) {
      this.a.copy(p.model.group.position).add(this.size.set(rnd() * 6, 0, rnd() * 6).multiplyScalar(k));
      this.b.copy(p.v).multiplyScalar(0.3).add(this.size.set(rnd() * 10, 2 + Math.random() * 5, rnd() * 10).multiplyScalar(k));
      this.b.y = Math.abs(this.b.y);
      this.puff(this.a, this.b, 2 + Math.random() * 2, 3.5 * k, 0.4, 0, wall ? [0.56, 0.54, 0.51] : [0.42, 0.37, 0.3]);
    }
  }
  moveBits(velocity, wind, surface, dt) {
    let count = 0;
    for (const p of this.bits) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.at.y > surface + 0.06) {
        p.v.x += (wind.x - p.v.x) * Math.min(1, dt * 0.9);
        p.v.z += (wind.z - p.v.z) * Math.min(1, dt * 0.9);
        p.v.y += (-13 - p.v.y) * Math.min(1, dt * 0.75);
        p.turn += p.rate * dt;
      } else p.v.multiplyScalar(Math.exp(-dt * 5));
      p.at.addScaledVector(p.v, dt).addScaledVector(velocity, -dt);
      p.at.y = Math.max(p.at.y, surface + 0.05);
      this.matrix.compose(p.at, this.q.setFromAxisAngle(p.axis, p.turn), this.size.setScalar(p.size));
      this.scraps.setMatrixAt(count++, this.matrix);
    }
    this.scraps.count = count;
    uploadActive(this.scraps.instanceMatrix, count);
  }
  movePuffs(velocity, wind, surface, dt) {
    let count = 0;
    for (const p of this.puffs) {
      if (p.age >= p.life) continue;
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) continue;
      const drag = Math.min(1, dt * p.slow);
      p.v.x += (wind.x - p.v.x) * drag;
      p.v.z += (wind.z - p.v.z) * drag;
      p.v.y += (p.rise - p.v.y) * drag;
      p.at.addScaledVector(p.v, dt).addScaledVector(velocity, -dt);
      const size = p.size * (1 + p.grow * Math.sqrt(k));
      p.at.y = Math.max(p.at.y, surface + size * 0.3);
      this.position.setXYZ(count, p.at.x, p.at.y, p.at.z);
      // Flames cool into smoke as they rise.
      this.state.setXYZW(count, size * 2, p.alpha * Math.min(1, k * 14) * (1 - k) ** 1.3, p.seed, p.heat * clamp(1.5 - k * 1.7, 0, 1));
      this.tint.setXYZ(count, ...p.tint);
      count++;
    }
    this.geometry.setDrawRange(0, count);
    uploadActive(this.position, count);
    uploadActive(this.state, count);
    uploadActive(this.tint, count);
  }
}
