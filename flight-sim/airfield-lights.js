// Airport lamps. Each is a point that brightens and spreads with distance and haze,
// shines in one direction if it should, and is hidden by hills, cloud and buildings.
// They are drawn over the finished sky, against the depth of the landscape.
import * as T from 'three';
import { clamp } from './guidance.js';
import { LIFT } from './airfield-surfaces.js';

const FAR = 700000; // camera far plane, for the logarithmic depth
const uniforms = {
  landDepth: { value: null },
  uPixels: { value: 1000 }, // screen pixels for a metre at one metre
  uTime: { value: 0 },
  uNight: { value: 0 },
  uFog: { value: 0.00002 }, // extinction per metre
  uVeil: { value: 0 }, // cloud between a high aircraft and the ground
};
const WHITE = [1, 0.86, 0.66],
  RED = [1, 0.07, 0.03],
  GREEN = [0.08, 1, 0.36],
  YELLOW = [1, 0.62, 0.1],
  BLUE = [0.08, 0.22, 1];
// Behaviours, read by the shader.
const STEADY = 0,
  PAPI = 1, // + lamp number 0..3 in the second value
  FLASH = 2, // runs towards the runway twice a second
  BEACON = 3, // white and green, turning
  WIGWAG = 4;

let material;
function lampMaterial() {
  return (material ??= new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    // Brightest wins: distant rows of lamps overlap and would add up to a glare.
    blending: T.CustomBlending,
    blendEquation: T.MaxEquation,
    blendSrc: T.OneFactor,
    blendDst: T.OneFactor,
    vertexShader: `
      attribute vec3 color, aim; attribute vec4 lamp; // power, beam, behaviour, parameter
      uniform sampler2D landDepth;
      uniform float uPixels,uTime,uNight,uFog,uVeil;
      varying vec3 vColour; varying float vHalo;
      void main(){
        // Paving rises slightly with distance. Flush lamps must rise with it or it hides them.
        vec3 transformed=position;${LIFT}
        vec4 view=modelViewMatrix*vec4(transformed,1.);
        gl_Position=projectionMatrix*view;
        float d=length(view.xyz);
        vec3 toEye=-(view.xyz)/d;
        float power=lamp.x;
        vec3 hue=color;
        if(dot(aim,aim)>.01){
          vec3 way=normalize(mat3(modelViewMatrix)*aim);
          power*=mix(pow(max(dot(toEye,way),0.),lamp.y),1.,.004);
        }
        int act=int(lamp.z+.5);
        if(act==1){
          // White above the set angle, red below.
          vec3 up=normalize(mat3(modelViewMatrix)*vec3(0.,1.,0.));
          float angle=degrees(asin(clamp(dot(toEye,up),-1.,1.)));
          hue=mix(vec3(1.,.05,.02),vec3(1.,.9,.76),smoothstep(-.03,.03,angle-lamp.w));
        }else if(act==2){
          float t=fract(uTime*2.-lamp.w);
          power*=step(t,.09)*step(0.,t);
        }else if(act==3){
          float t=fract(uTime/3.);
          hue=t<.5?vec3(1.,.95,.85):vec3(.1,1.,.35);
          t=abs(fract(t*2.)-.5);
          power*=exp(-t*t*900.);
        }else if(act==4)power*=smoothstep(-.2,.2,sin(uTime*5.2+lamp.w*3.1416));
        // Depth of the landscape where this lamp stands.
        vec2 uv=gl_Position.xy/gl_Position.w*.5+.5;
        float seen=textureLod(landDepth,uv,0.).r;
        float behind=exp2(seen*log2(${FAR}.+1.))-1.;
        float shown=smoothstep(gl_Position.w*.992-3.,gl_Position.w*.996-1.2,behind);
        float clear=exp(-uFog*d*.62)*uVeil;
        // Lamps are dim against daylight. Strong ones still show.
        power*=mix(.16,1.,uNight);
        float flux=power*clear*shown/(1.+d*d/2.2e6);
        float size=max(.28*uPixels/d,1.5);
        float glare=sqrt(flux)*mix(1.2,5.,uNight)*(1.+min(3.,uFog*2200.));
        vHalo=clamp(glare/(size+glare),0.,.92);
        size=min(size*2.2+glare*2.6,90.);
        vColour=hue*flux*mix(1.1,1.7,uNight);
        if(flux<.0008||uv.x<-.02||uv.x>1.02||uv.y<-.02||uv.y>1.02||gl_Position.w<.5)gl_Position=vec4(2.,2.,2.,1.);
        gl_PointSize=size;
      }`,
    fragmentShader: `
      varying vec3 vColour; varying float vHalo;
      void main(){
        float r=length(gl_PointCoord*2.-1.);
        if(r>1.)discard;
        float core=mix(.85,.2,vHalo);
        float k=smoothstep(core,core*.35,r);
        float halo=pow(1.-r,3.)*.2;
        gl_FragColor=vec4(vColour*mix(vec3(1.),vec3(1.25),k)*(k*2.2+halo)+vec3(k*.25*dot(vColour,vec3(.33))),1.);
      }`,
  }));
}

export class LampList {
  constructor() {
    this.p = [];
    this.c = [];
    this.a = [];
    this.l = [];
  }
  // aim: local direction the lamp faces, or null for all round.
  add(p, colour, power, aim = null, beam = 1, act = STEADY, value = 0) {
    this.p.push(...p);
    this.c.push(...colour);
    this.a.push(...(aim || [0, 0, 0]));
    this.l.push(power, beam, act, value);
  }
  points() {
    if (!this.p.length) return null;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aim', new T.Float32BufferAttribute(this.a, 3));
    g.setAttribute('lamp', new T.Float32BufferAttribute(this.l, 4));
    const m = new T.Points(g, lampMaterial());
    m.frustumCulled = false;
    return m;
  }
}

// What a runway is fitted with. Lighting follows its size, since the database
// only says whether it is lit.
export function fittings(r) {
  const lit = r.lit || (r.size === 2 && r.paved);
  return {
    lit,
    approach: !lit || !r.paved ? 0 : r.size === 2 && r.length > 1750 ? 900 : r.size >= 1 && r.length > 1150 ? 420 : 0,
    centre: lit && r.paved && r.size === 2 && r.width >= 43 && r.length > 2000,
    papi: r.paved && r.length > 700,
  };
}

// Lamps of one runway. y(along, lift) is the runway surface; ground(along, x, lift)
// the land around it. Frame as in airfield-surfaces.js.
export function runwayLamps(r, y, ground, aim) {
  const out = new LampList(),
    fit = fittings(r),
    l = r.length,
    half = r.width / 2,
    strong = [0.5, 0.8, 1][r.size || 0];
  r.ends.forEach((end, e) => {
    // Distances from this end; the pilot landing here looks along +s.
    const s = (d) => (e ? l - d : d),
      x = (v) => (e ? -v : v),
      face = e ? [0, 0.05, -1] : [0, 0.05, 1], // towards a pilot on approach
      back = e ? [0, 0.05, 1] : [0, 0.05, -1],
      t = end.displaced || 0,
      at = (d, v, up) => [x(v), y(s(d), up), -s(d)];
    if (fit.lit) {
      const n = Math.max(1, Math.round(l / 60));
      for (let i = 0; i <= n; i++) {
        const d = (l * i) / n;
        for (const v of [-half - 1.2, half + 1.2]) {
          // Red before a displaced threshold, yellow near the far end.
          const colour = d < t - 1 ? RED : l - d < Math.min(600, l / 3) && r.size ? YELLOW : WHITE;
          out.add(at(d, v, 0.35), colour, 0.55 * strong, face, 1.5);
        }
      }
      for (let v = -half; v <= half + 0.1; v += r.size === 2 ? 1.8 : 3) {
        out.add(at(t, v, 0.12), GREEN, 0.8 * strong, face, 2);
        out.add(at(0, v, 0.12), RED, 0.6 * strong, back, 2);
      }
    }
    if (fit.centre) {
      for (let d = t + 15; d < l; d += 30) {
        const left = l - d;
        out.add(at(d, 0.4, 0.06), left < 300 || (left < 900 && Math.round(d / 30) % 2) ? RED : WHITE, 0.14, face, 6);
      }
      for (let d = t + 60; d <= Math.min(t + 900, l / 2); d += 60)
        for (const k of [-1, 1]) for (let i = 0; i < 3; i++) out.add(at(d, k * (9 + i * 1.5), 0.06), WHITE, 0.16, face, 6);
    }
    if (fit.approach) {
      // Keep the line of lamps level with the threshold, above the ground and the sea.
      const level = y(s(t), 0.5);
      const lamp = (d, v, colour, power, act, value) => {
        const along = s(t - d),
          inside = t - d >= 0;
        const h = inside ? y(along, 0.1) : Math.max(level, ground(along, x(v), 0.6));
        // Rising ground in the way: leave the lamp out.
        if (!inside && h > level + 2 + d * 0.025) return;
        out.add([x(v), h, -along], colour, power, face, 3, act, value);
      };
      const full = fit.approach === 900;
      for (let d = 30; d <= fit.approach; d += full ? 30 : 60) {
        if (full) for (let v = -2; v <= 2; v += 1) lamp(d, v, WHITE, 0.62);
        else for (const v of [-0.8, 0.8]) lamp(d, v, WHITE, 0.8);
        if (full && d <= 270) for (const k of [-1, 1]) for (let i = 0; i < 3; i++) lamp(d, k * (9 + i * 1.5), RED, 0.5);
        if (d === 300 || (full && d === 150)) for (let v = 4; v <= (d === 300 ? 15 : 8); v += 1.5) for (const k of [-1, 1]) lamp(d, k * v, WHITE, 0.62);
        if (full && d > 300) lamp(d, 0, [1, 0.95, 0.9], 5, FLASH, ((900 - d) / 600) * 0.75);
      }
    } else if (fit.lit && r.paved && r.length > 800)
      for (const k of [-1, 1]) out.add(at(t, k * (half + 11), 0.6), [1, 0.95, 0.9], 2.6, face, 4, FLASH, 0);
    if (fit.papi) {
      const slope = Math.atan(end.slope || 0.0524) * 57.2958,
        d = aim(end);
      // Left of the touchdown point. The lamp nearest the runway is set highest.
      for (let i = 0; i < 4; i++) out.add(at(d, -(half + 15 + i * 9), 0.6), WHITE, 2.2, face, 3, PAPI, slope + [0.5, 0.17, -0.17, -0.5][i]);
    }
  });
  return out.points();
}

// Lamps of a whole airfield: taxiways, aprons, holding points and the beacon.
export function fieldLamps(field) {
  const out = new LampList(),
    l = field.lights;
  for (let i = 0; i < l.length; i += 4) {
    const p = [l[i], l[i + 1], l[i + 2]];
    if (l[i + 3] === 0) out.add(p, BLUE, 0.09);
    else if (l[i + 3] === 1) out.add(p, GREEN, 0.035);
    else out.add(p, [1, 0.84, 0.6], 1.5);
  }
  for (const h of field.holds)
    for (const [i, q] of [h.left, h.right].entries())
      for (const k of [0, 1]) out.add([q[0] + h.d[1] * (k - 0.5) * 0.6, q[1] + 0.9, q[2] + h.d[0] * (k - 0.5) * 0.6], YELLOW, 0.7, [-h.d[0], 0, h.d[1]], 3, WIGWAG, k + i);
  if (field.tower) out.add([field.tower.p[0], field.tower.y + field.tower.h + (field.tower.mapped ? 8 : 9), -field.tower.p[1]], WHITE, 6, null, 1, BEACON);
  return out.points();
}

// Called once a frame before the lamps are drawn.
export function updateLamps(frame, camera, height, depth) {
  const wx = frame.wx,
    u = uniforms;
  u.landDepth.value = depth;
  u.uPixels.value = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
  u.uTime.value = frame.time % 3000;
  u.uNight.value = clamp(1.2 - (frame.sun ?? 1) * 1.9, 0, 1);
  u.uFog.value = wx ? clamp(3.912 / (Math.max(0.1, wx.visibility) * 1000), 0.00001, 0.03) : 0.00002;
  const cover = wx?.cover ?? 0;
  u.uVeil.value = wx ? Math.exp(-9 * cover ** 3 * clamp((frame.alt - wx.base) / Math.max(150, wx.thickness * 0.5), 0, 1)) : 1;
}
