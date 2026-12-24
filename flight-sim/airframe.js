import * as THREE from 'three';
import { AIRFRAME } from './structure.js';
import { by } from './kinds.js';
import { depthGLSL, landDepthGLSL, pictureSize } from './depth.js';

// Surface effects shared by every painted part of an aircraft: light thrown on
// the skin by its own lamps, rain, snow and ice, the bend of the wings, and damage.
// Everything works in the aircraft frame (metres, +X starboard, +Y up, -Z nose)
// with its origin at the centre of gravity.
export const LAMPS = 16;
const CUTS = 10,
  DENTS = 8;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function airframeUniforms(type) {
  const list = (make) => Array.from({ length: LAMPS }, make);
  return {
    uToE: { value: new THREE.Matrix4() },
    uMarkSkin: { value: false },
    uLampAt: { value: list(() => new THREE.Vector4()) }, // position, softening radius²
    uLampAim: { value: list(() => new THREE.Vector4(0, 0, 0, -2)) }, // direction, cos of the cone
    uLampColour: { value: list(() => new THREE.Vector3()) },
    uHull: { value: new THREE.Vector4(...by(type, [3.5, 4.1, -2.55], [0.5, 0.62, 0.1], [0.8, 0.88, -0.05]), 1) },
    uSkin: { value: new THREE.Vector4() }, // wet, ice, snow, rain falling
    uRush: { value: new THREE.Vector2() }, // distance water has run aft, airspeed share
    uClock: { value: 0 },
    uFlex: { value: new THREE.Vector4() }, // first and second bending mode, port and starboard
    uTwist: { value: new THREE.Vector4() }, // twist, then skin buckled by overload
    uDents: { value: 0 },
    uDentAt: { value: Array.from({ length: DENTS }, () => new THREE.Vector4()) }, // position, radius
    uDentBy: { value: Array.from({ length: DENTS }, () => new THREE.Vector4()) }, // direction, depth
    uCuts: { value: 0 }, // boxes of the airframe that have torn off
    uCutLo: { value: Array.from({ length: CUTS }, () => new THREE.Vector3()) },
    uCutHi: { value: Array.from({ length: CUTS }, () => new THREE.Vector3()) },
    uCutBy: { value: Array.from({ length: CUTS }, () => new THREE.Vector4()) }, // slant of the break, and its seed
    uKeep: { value: 0 }, // on wreckage: only what lies inside this box is drawn
    uKeepLo: { value: new THREE.Vector3() },
    uKeepHi: { value: new THREE.Vector3() },
    uKeepBy: { value: new THREE.Vector4() },
  };
}

const f1 = (v) => v.toFixed(3);
const TEAR = (type) => `
#define TEAR_SIZE ${f1(AIRFRAME[type].jag)}
float tearHash(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float tearNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(tearHash(i),tearHash(i+vec3(1.,0.,0.)),f.x),mix(tearHash(i+vec3(0.,1.,0.)),tearHash(i+vec3(1.,1.,0.)),f.x),f.y),
  mix(mix(tearHash(i+vec3(0.,0.,1.)),tearHash(i+vec3(1.,0.,1.)),f.x),mix(tearHash(i+vec3(0.,1.,1.)),tearHash(i+vec3(1.)),f.x),f.y),f.z);}`;
// Same shape as wingOffset() in structure.js, with the dents added. E axes.
const FLEX = (type) => {
  const a = AIRFRAME[type];
  return `
uniform mat4 uToE; uniform vec4 uFlex,uTwist;
uniform int uDents; uniform vec4 uDentAt[${DENTS}],uDentBy[${DENTS}];
${TEAR(type)}
vec3 airframeShift(vec3 p){
 float b=max(abs(p.x)-${f1(a.root)},0.)/${f1(a.span)};
 vec3 m=vec3(0.);
 if(b>0.){
  vec3 q=p.x<0.?vec3(uFlex.xz,uTwist.x):vec3(uFlex.yw,uTwist.y);
  m.y=(q.x*b*b+q.y*b*b*(5.*b-4.)+q.z*b*(p.z-mix(${f1(a.axis[0])},${f1(a.axis[1])},b)))*(1.-smoothstep(${f1(a.tail)},${f1(a.tail + (type === 'a380' ? 5 : 1))},p.z));
 }
 for(int i=0;i<${DENTS};i++){
  if(i>=uDents)break;
  vec3 d=p-uDentAt[i].xyz;
  float k=exp(-dot(d,d)*2.4/(uDentAt[i].w*uDentAt[i].w));
  m+=uDentBy[i].xyz*uDentBy[i].w*k*(.55+.9*tearNoise(p*(1.6/TEAR_SIZE)));
 }
 return m;
}`;
};
const SHIFT = '(transpose(mat3(uToE))*airframeShift(vE))';
// Leaves out what has torn away, along a ragged line.
const CUT = `
uniform int uCuts; uniform float uKeep;
uniform vec3 uCutLo[${CUTS}],uCutHi[${CUTS}],uKeepLo,uKeepHi;
uniform vec4 uCutBy[${CUTS}],uKeepBy;
float tearEdge=9.;
// Same region as inRegion() in structure.js.
float tearBox(vec3 p,vec3 lo,vec3 hi,vec4 by){
 p=vec3(p.x+by.x*clamp(p.z-by.y,-3.,5.),p.y,p.z+by.z*p.y);
 vec3 a=min(p-lo,hi-p);return min(a.x,min(a.y,a.z));}
void tear(vec3 e){
 if(uCuts==0&&uKeep<.5)return;
 // Only near a break is the ragged line worth working out.
 float q=-1e3,keep=1e3,seed=0.;
 for(int i=0;i<${CUTS};i++){
  if(i>=uCuts)break;
  float here=tearBox(e,uCutLo[i],uCutHi[i],uCutBy[i]);
  if(here>q){q=here;seed=uCutBy[i].w;}
 }
 if(uKeep>.5){keep=tearBox(e,uKeepLo,uKeepHi,uKeepBy);if(keep<-q)seed=uKeepBy.w;}
 if(min(-q,keep)<-TEAR_SIZE)discard;
 tearEdge=min(-q,keep);
 if(tearEdge<TEAR_SIZE*2.){
  vec3 k=e/TEAR_SIZE+seed;
  tearEdge+=TEAR_SIZE*(tearNoise(k*1.1)-.5+.5*(tearNoise(k*4.3+9.)-.5))*1.2;
  if(tearEdge<0.)discard;
 }
 tearEdge/=TEAR_SIZE;
}`;

function vertex(shader, type) {
  shader.vertexShader = `varying vec3 vE;\n${FLEX(type)}\n` + shader.vertexShader
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
 vE=(uToE*(modelMatrix*vec4(transformed,1.))).xyz;
 mvPosition.xyz+=mat3(viewMatrix)*${SHIFT};
 gl_Position=projectionMatrix*mvPosition;`,
    )
    .replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
 worldPosition.xyz+=${SHIFT};
#endif`,
    );
}

// Parts drawn with the plain materials only need the tear.
function ragged(shader, type) {
  shader.fragmentShader = `varying vec3 vE;\n${TEAR(type)}\n${CUT}\n` + shader.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n tear(vE);');
}

// Encode opaque airframe coverage in the floating-point scene alpha.
// Four samples resolve the extra eight to 0, 2, 4, 6 or 8. The
// regular coverage and water signal occupy only the first 1.125.
const MARK = `#include <opaque_fragment>
#ifdef OPAQUE
 if(uMarkSkin)gl_FragColor.a+=8.;
#endif
`;
const HEAD = (type) => `
varying vec3 vE;
uniform mat4 uToE; uniform vec4 uTwist;
uniform bool uMarkSkin;
uniform int uDents; uniform vec4 uDentAt[${DENTS}],uDentBy[${DENTS}];
${TEAR(type)}
${CUT}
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
// Crushed and creased skin, buckles from overload and bare metal along a tear.
float crush=0.;
// Taken outside any branch, where derivatives hold good.
vec3 crushFace=cross(dFdx(-vViewPosition),dFdy(-vViewPosition));
{
 for(int i=0;i<${DENTS};i++){
  if(i>=uDents)break;
  vec3 d=vE-uDentAt[i].xyz;
  crush=max(crush,exp(-dot(d,d)*1.7/(uDentAt[i].w*uDentAt[i].w))*min(1.,uDentBy[i].w/(TEAR_SIZE*.8)));
 }
 float strain=(vE.x<0.?uTwist.z:uTwist.w)*smoothstep(.0,.1,abs(vE.x)-TEAR_SIZE*5.)*(1.-smoothstep(TEAR_SIZE*14.,TEAR_SIZE*26.,abs(vE.x)));
 if(crush>.02||strain>.02||tearEdge<3.){
  vec3 k=vE/TEAR_SIZE;
  // Sheet metal folds into flat facets that meet in sharp creases.
  vec3 slope=vec3(0.);
  float fold=1.,bare=0.;
  if(crush>.02){
   vec3 c=k*.62+(vec3(tearNoise(k*.9),tearNoise(k*.9+7.),tearNoise(k*.9+13.))-.5)*.9,o=floor(c-.5);
   float d1=9.,d2=9.;
   for(int i=0;i<8;i++){
    vec3 g=o+vec3(i&1,(i>>1)&1,(i>>2)&1);
    vec3 at=g+.5+(vec3(tearHash(g),tearHash(g+37.),tearHash(g+71.))-.5)*.9-c;
    float d=dot(at,at);
    if(d<d1){d2=d1;d1=d;slope=vec3(tearHash(g+5.),tearHash(g+11.),tearHash(g+19.))-.5;}
    else d2=min(d2,d);
   }
   fold=sqrt(d2)-sqrt(d1);
   slope*=crush*1.15;
   bare=(1.-smoothstep(.0,.07,fold))*smoothstep(.2,.8,crush)*step(.42,tearNoise(k*1.3+3.));
  }
  // Shear buckles run at a slant across the panels between the ribs.
  float wave=cos((vE.z+abs(vE.x)*.9)*4.4/TEAR_SIZE)*strain*.22*smoothstep(.2,.5,sin(abs(vE.x)*1.6/TEAR_SIZE)*.5+.5);
  slope+=vec3(sign(vE.x)*.67,0.,.74)*wave;
  if(crush>.02){
   // The dent has turned the skin away from its modelled direction.
   if(dot(crushFace,crushFace)>0.)normal=normalize(mix(normal,normalize(crushFace),smoothstep(.02,.35,crush)));
  }
  normal=normalize(normal-(viewMatrix*vec4(transpose(mat3(uToE))*slope,0.)).xyz);
  #ifdef USE_CLEARCOAT
   clearcoatNormal=normal;
  #endif
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.36,.37,.38)*(.4+.8*tearNoise(k*9.)),bare);
  diffuseColor.rgb*=1.-crush*(.35*tearNoise(k*.8+3.)+.3*(1.-smoothstep(.0,.16,fold)));
  float edge=1.-smoothstep(.0,.25+tearNoise(k*2.)*.75,tearEdge);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.15,.145,.14)*(.5+tearNoise(k*7.)),edge*.9);
  roughnessFactor=mix(roughnessFactor,.72,max(edge,smoothstep(.0,.6,crush)));
  metalnessFactor=mix(metalnessFactor,.6,bare*.6);
 }
}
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

// Whatever one can see through: glass, a spinning propeller, flame and the glow of lamps.
// Atmosphere draws this layer by itself, over the finished sky, haze and cloud. Drawn with the
// rest, those would cover it, as it leaves no trace in the depth that places them. uThrough is
// how much of its light the air lets pass on the way to the eye.
export const VEIL = 1;
export const veils = { landDepth: { value: null }, uPicture: pictureSize, uThrough: { value: 1 } };
const veiled = new WeakSet();
export function veil(mesh) {
  mesh.layers.set(VEIL);
  mesh.castShadow = mesh.receiveShadow = false;
  const { material } = mesh;
  if (veiled.has(material)) return mesh;
  veiled.add(material);
  const look = material.onBeforeCompile,
    key = material.customProgramCacheKey(),
    glow = mesh.isSprite;
  material.onBeforeCompile = (shader, renderer) => {
    look.call(material, shader, renderer);
    Object.assign(shader.uniforms, veils);
    // A lamp's glow is a flat disc through the lamp. Let it fade into the skin around, which
    // would otherwise cut it off in a hard line.
    if (glow) shader.vertexShader = 'varying float vSoft;\n' + shader.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n vSoft=.15*scale.x;');
    shader.fragmentShader = shader.fragmentShader
      // Hidden by what stands nearer. Panes may lie right on their frames.
      .replace(/void main\(\) ?\{/, (main) => `${depthGLSL}${landDepthGLSL}uniform float uThrough;\n${glow ? 'varying float vSoft;\n' : ''}${main}\n float room=landRange()*1.0004+.003-1./gl_FragCoord.w;\n if(room<${glow ? '-vSoft' : '0.'})discard;`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n gl_FragColor.a*=uThrough${glow ? '*smoothstep(-vSoft,0.,room)' : ''};`);
  };
  material.customProgramCacheKey = () => key + (glow ? ' veil glow' : ' veil');
  return mesh;
}

// The same mark on a cabin and its people, which need no weather.
export function marked(material, { uMarkSkin }) {
  const look = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    look.call(material, shader, renderer);
    shader.uniforms.uMarkSkin = uMarkSkin;
    shader.fragmentShader = 'uniform bool uMarkSkin;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', MARK);
  };
  material.customProgramCacheKey = () => key + ' marked';
  return material;
}

const recipes = new WeakMap();
// The same paint on a piece of wreckage, which has uniforms of its own.
export function recoat(material, uniforms) {
  const options = recipes.get(material);
  if (options?.finish) return glazed(material.clone(), uniforms, options);
  return options ? weatherproof(material.clone(), uniforms, options) : null;
}
// Glass has a look of its own, which `finish` gives it, but bends and breaks with the rest.
export function glazed(material, uniforms, options) {
  const { type, finish } = options;
  finish(material);
  const look = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  recipes.set(material, options);
  material.onBeforeCompile = (shader, renderer) => {
    look(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    vertex(shader, type);
    ragged(shader, type);
  };
  material.customProgramCacheKey = () => `airframe-${type}-${key}`;
  return material;
}
// What shows through a torn opening: the bare inside of the skin, ribbed.
export function lining(uniforms, type) {
  return weatherproof(new THREE.MeshStandardMaterial({ color: 0x5d6353, roughness: 0.85, metalness: 0.15, side: THREE.BackSide }), uniforms, {
    type,
    key: 'lining',
    extra(shader) {
      // Only near a break: further off it would show through the thin flaps.
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
 if(tearEdge>${type === 'a380' ? '30.' : '14.'})discard;
 vec3 rib=abs(fract(vE/(TEAR_SIZE*vec3(.9,.9,.9)))-.5);
 float frame=max(step(.40,abs(vE.x)>TEAR_SIZE*4.6?rib.x:rib.z),step(.44,rib.y));
 diffuseColor.rgb*=.28+.5*frame;`);
    },
  });
}
// Copies the state of the structure into the uniforms.
export function showDamage(uniforms, type, s, torn = s.torn) {
  const boxes = (torn || []).slice(-CUTS);
  boxes.forEach((r, i) => {
    uniforms.uCutLo.value[i].fromArray(r.lo);
    uniforms.uCutHi.value[i].fromArray(r.hi);
    uniforms.uCutBy.value[i].fromArray(r.skew);
  });
  uniforms.uCuts.value = boxes.length;
  const dents = s.dents || [];
  dents.forEach((d, i) => {
    uniforms.uDentAt.value[i].set(...d.at, d.radius);
    uniforms.uDentBy.value[i].set(...d.push, d.depth);
  });
  uniforms.uDents.value = dents.length;
}

// `extra(shader)` lets a caller add its own changes; `key` names that variant.
export function weatherproof(material, uniforms, options = {}) {
  const { type = 'c172', key = 'plain', extra } = options;
  recipes.set(material, options);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    vertex(shader, type);
    // The caller goes first: it may read the paint before weather covers it.
    extra?.(shader);
    shader.fragmentShader = HEAD(type) + "\n" + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n tear(vE);')
      .replace('#include <opaque_fragment>', MARK)
      .replace('#include <emissivemap_fragment>', WEATHER)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
 #ifdef USE_CLEARCOAT
  material.clearcoat*=1.-max(max(skinSnow,skinIce*.8),smoothstep(.0,.4,crush));
  material.clearcoatRoughness=mix(material.clearcoatRoughness,.03,skinWet*.8);
 #endif`)
      .replace('#include <lights_fragment_begin>', LIGHTING);
  };
  material.customProgramCacheKey = () => `airframe-${type}-${key}`;
  return material;
}

// Unpainted parts carried by the wing, such as the blurred fans, bend with it too.
export function bendWithWing(material, uniforms, type = 'a380') {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    vertex(shader, type);
    ragged(shader, type);
  };
  material.customProgramCacheKey = () => `airframe-bent-${type}`;
  return material;
}

// Shadows must bend with the wing or it would shade itself.
export function bentDepth(uniforms, type = 'a380') {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    vertex(shader, type);
    ragged(shader, type);
  };
  depth.customProgramCacheKey = () => `airframe-depth-${type}`;
  return depth;
}

// Water, snow and ice gathered on the skin, and the sprung wing.
export class SkinState {
  constructor() {
    this.reset();
  }
  reset() {
    this.fresh = true;
    this.wet = this.snow = this.run = 0;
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
    this.settle = false;
  }
}
