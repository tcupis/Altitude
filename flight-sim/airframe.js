import * as THREE from 'three';

// Surface effects shared by every painted part of an aircraft: light thrown on
// the skin by its own lamps, rain, snow and ice, and the bend of the A380 wing.
// Everything works in the aircraft frame (metres, +X starboard, +Y up, -Z nose)
// with its origin at the centre of gravity.
export const LAMPS = 16;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function airframeUniforms(jet) {
  const list = (make) => Array.from({ length: LAMPS }, make);
  return {
    uToE: { value: new THREE.Matrix4() },
    uUpW: { value: new THREE.Vector3(0, 1, 0) },
    uLampAt: { value: list(() => new THREE.Vector4()) }, // position, softening radius²
    uLampAim: { value: list(() => new THREE.Vector4(0, 0, 0, -2)) }, // direction, cos of the cone
    uLampColour: { value: list(() => new THREE.Vector3()) },
    uHull: { value: jet ? new THREE.Vector4(3.5, 4.1, -2.55, 1) : new THREE.Vector4(0.5, 0.62, 0.1, 1) },
    uSkin: { value: new THREE.Vector4() }, // wet, ice, snow, rain falling
    uRush: { value: new THREE.Vector2() }, // distance water has run aft, airspeed share
    uClock: { value: 0 },
    uFlex: { value: 0 },
  };
}

export const FLEX = `
uniform mat4 uToE; uniform vec3 uUpW; uniform float uFlex;
float wingBend(vec3 p){
 float b=max(abs(p.x)-4.2,0.)/35.8;
 return uFlex*b*b*(1.-smoothstep(22.,27.,p.z));
}`;
const bent = (jet) => (jet ? '(uUpW*wingBend(vE))' : 'vec3(0.)');

function vertex(shader, jet) {
  shader.vertexShader = `varying vec3 vE;\n${FLEX}\n` + shader.vertexShader
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
 vE=(uToE*(modelMatrix*vec4(transformed,1.))).xyz;
 mvPosition.xyz+=mat3(viewMatrix)*${bent(jet)};
 gl_Position=projectionMatrix*mvPosition;`,
    )
    .replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
 worldPosition.xyz+=${bent(jet)};
#endif`,
    );
}

const HEAD = `
varying vec3 vE;
uniform mat4 uToE;
uniform vec4 uLampAt[${LAMPS}], uLampAim[${LAMPS}], uHull, uSkin;
uniform vec3 uLampColour[${LAMPS}];
uniform vec2 uRush; uniform float uClock;
float ebb(float hi,float lo,float x){return 1.-smoothstep(lo,hi,x);}
float skinHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float skinNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(skinHash(i),skinHash(i+vec2(1.,0.)),f.x),mix(skinHash(i+vec2(0.,1.)),skinHash(i+vec2(1.,1.)),f.x),f.y);}
float waterRun(vec2 p,float px){
 float fine=ebb(.5,.12,px*23.),mid=ebb(.5,.12,px*9.),drop=ebb(.5,.12,px*46.);
 vec2 q=vec2(p.x*9.,(p.y-uRush.x)*mix(2.6,.5,uRush.y));
 float a=mix(.5,skinNoise(q+skinNoise(p*3.)*1.5),mid),b=mix(.5,skinNoise(vec2(p.x*23.,q.y*.6)+7.),fine);
 float bead=drop>.01?smoothstep(.62,.85,skinNoise(p*46.))*drop*(1.-uRush.y)*.35:0.;
 return a*b+bead;
}
// How much of the lamp gets past the fuselage, taken as an elliptic tube.
float pastHull(vec2 from,vec2 to){
 vec2 a=(from-vec2(0.,uHull.z))/uHull.xy,b=(to-vec2(0.,uHull.z))/uHull.xy,d=b-a;
 float t=clamp(-dot(a,d)/max(dot(d,d),1e-4),0.,1.);
 return smoothstep(.72,.93,length(a+d*t));
}`;

// Water, frost and snow change the surface before it is lit.
const WEATHER = `#include <emissivemap_fragment>
vec3 eNormal=normalize(mat3(uToE)*inverseTransformDirection(normal,viewMatrix));
float skinSnow=0., skinIce=0., skinWet=uSkin.x;
if(uSkin.x+uSkin.y+uSkin.z>.004){
 float detail=1.-smoothstep(.25,.9,length(fwidth(vE))*14.);
 vec2 across=abs(eNormal.y)>.6?vE.xz:vec2(vE.y,vE.z);
 float broad=skinNoise(across*1.7)*.6+skinNoise(across*5.3)*.4;
 if(uSkin.x>.004){
  // Sheets and rivulets drawn out along the airflow. Each scale fades before
  // it becomes finer than a pixel.
  float px=max(length(fwidth(vE)),1e-4);
  bool top=abs(eNormal.y)>.6;
  float here=waterRun(across,px),ea=.012+px*.5;
  vec2 rise=vec2(waterRun(across+vec2(ea,0.),px),waterRun(across+vec2(0.,ea),px))-here;
  vec3 tilt=(top?vec3(rise.x,0.,rise.y):vec3(0.,rise.x,rise.y))/ea*.02*uSkin.x;
  tilt=clamp(tilt,-.28,.28);
  float film=uSkin.x*(.55+.45*smoothstep(.12,.5,here));
  diffuseColor.rgb*=1.-.17*film;
  roughnessFactor=mix(roughnessFactor,.07+.16*(1.-here),film*.85);
  vec3 tiltView=(viewMatrix*vec4(transpose(mat3(uToE))*tilt,0.)).xyz;
  normal=normalize(normal-tiltView);
  #ifdef USE_CLEARCOAT
   clearcoatNormal=normalize(clearcoatNormal-tiltView*1.3);
  #endif
  // Drops bursting on surfaces that face the sky.
  vec2 cell=floor(across*9.);
  float beat=uClock*7.+skinHash(cell)*9.;
  float hit=step(.965,skinHash(cell+floor(beat)*.37))*(1.-fract(beat));
  vec2 from=fract(across*9.)-.5;
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.9,.94),hit*ebb(.3,.05,dot(from,from)*4.)*uSkin.w*max(eNormal.y,0.)*.7*detail);
 }
 // Rime grows forward from the leading edges, nose and intakes.
 skinIce=uSkin.y*smoothstep(.34,.80,-eNormal.z+(broad-.5)*.5);
 skinSnow=ebb(.95,.45,uSkin.z>0.?1.25-uSkin.z*1.1*clamp(eNormal.y*1.25,0.,1.)-(broad-.5)*.55:2.);
 float white=max(skinIce*.9,skinSnow);
 vec3 cold=mix(vec3(.80,.86,.92),vec3(.90,.93,.97),skinSnow)*(.88+.2*broad);
 diffuseColor.rgb=mix(diffuseColor.rgb,cold,white);
 roughnessFactor=mix(roughnessFactor,mix(.42,.95,skinSnow),white);
 metalnessFactor*=1.-white;
}`;

// The aircraft's own lamps, each a real light with fall-off and highlights.
const LIGHTING = `#include <lights_fragment_begin>
for(int i=0;i<${LAMPS};i++){
 vec3 power=uLampColour[i];
 if(power.r+power.g+power.b<.0005)continue;
 vec3 to=uLampAt[i].xyz-vE;
 float d2=dot(to,to);
 to*=inversesqrt(max(d2,1e-6));
 float reach=1./(d2+uLampAt[i].w);
 if(uLampAim[i].w>-1.5)reach*=smoothstep(uLampAim[i].w,mix(uLampAim[i].w,1.,.55),dot(-to,uLampAim[i].xyz));
 if(reach*(power.r+power.g+power.b)<.002)continue;
 reach*=pastHull(vE.xy,uLampAt[i].xy);
 directLight.color=min(power*reach,vec3(14.));
 directLight.direction=normalize((viewMatrix*vec4(transpose(mat3(uToE))*to,0.)).xyz);
 directLight.visible=true;
 RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
}`;

// `extra(shader)` lets a caller add its own changes; `key` names that variant.
export function weatherproof(material, uniforms, { jet = false, key = 'plain', extra } = {}) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    vertex(shader, jet);
    // The caller goes first: it may read the paint before weather covers it.
    extra?.(shader);
    shader.fragmentShader = HEAD + "\n" + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', WEATHER)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
 #ifdef USE_CLEARCOAT
  material.clearcoat*=1.-max(skinSnow,skinIce*.8);
  material.clearcoatRoughness=mix(material.clearcoatRoughness,.03,skinWet*.8);
 #endif`)
      .replace('#include <lights_fragment_begin>', LIGHTING);
  };
  material.customProgramCacheKey = () => `airframe-${jet}-${key}`;
  return material;
}

// Unpainted parts carried by the wing, such as the blurred fans, bend with it too.
export function bendWithWing(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    vertex(shader, true);
  };
  material.customProgramCacheKey = () => 'airframe-bent';
  return material;
}

// Shadows must bend with the wing or it would shade itself.
export function bentDepth(uniforms) {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    vertex(shader, true);
  };
  depth.customProgramCacheKey = () => 'airframe-depth';
  return depth;
}

// Water, snow and ice gathered on the skin, and the sprung wing.
export class SkinState {
  constructor(jet) {
    this.jet = jet;
    this.reset();
  }
  reset() {
    this.fresh = true;
    this.wet = this.snow = this.run = this.flex = this.flexSpeed = 0;
  }
  update(s, wx, rainShare, dt) {
    const rain = wx ? clamp(wx.precip / 3.5, 0, 1) * (1 - wx.snow) * rainShare : 0;
    const flakes = wx ? clamp(wx.precip / 1.5, 0, 1) * wx.snow * rainShare : 0;
    const mist = .35 * (wx?.cloudMoisture ?? 0);
    const ias = s.ias || 0;
    const damp = Math.max(Math.sqrt(rain), wx?.actualTemp > 1 ? mist : 0);
    if (this.fresh) {
      this.wet = damp;
      // An aircraft parked in falling snow has some on it already.
      this.snow = s.grounded ? flakes * 0.7 : 0;
      this.fresh = false;
      this.settle = true;
    }
    this.wet += (damp - this.wet) * (1 - Math.exp(-dt / (damp > this.wet ? 3 : 45 / (1 + ias / 35))));
    const blown = Math.max(0, ias - 35) / 45;
    this.snow = clamp(this.snow + dt * (flakes * (ias < 45 ? 0.011 : 0) - this.snow * blown * 0.35 - ((wx?.actualTemp ?? 10) > 1 ? 0.02 : 0)), 0, 1);
    this.run = (this.run + dt * (0.05 + ias * 0.028)) % 4096;
    this.rain = rain;
    if (this.jet) {
      // First bending mode of the wing, about one cycle a second.
      const lift = s.grounded ? clamp((ias / 165) ** 2, 0, 1) * 0.8 : clamp(s.gLoad ?? 1, -0.5, 2.6);
      const goal = -0.35 + 1.75 * lift;
      if (this.settle) this.flex = goal;
      for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120);
        this.flexSpeed += ((goal - this.flex) * 42 - this.flexSpeed * 2.6) * h;
        this.flex += this.flexSpeed * h;
      }
      this.flex = clamp(this.flex, -1.6, 4.5);
    }
    this.settle = false;
  }
}
