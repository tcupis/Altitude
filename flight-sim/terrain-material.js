import * as THREE from 'three';
import { airGLSL } from './sky-shaders.js';
import { weatherHaze } from './atmosphere.js';
import { FAR_SHADOW } from './shadows.js';
import { oceanUniforms, PATCH, REACH } from './ocean.js';
import { groundMaps } from './ground-maps.js';

// Wave slopes that tile seamlessly: a sum of sines whose wave numbers are whole
// cycles per texture, spread around the wind direction (+u) with a falloff in
// amplitude for shorter waves. RG hold the normalised slopes, A the height.
function waveTexture(size = 256) {
  let seed = 913;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const waves = [];
  while (waves.length < 34) {
    const k = 1.5 + rnd() ** 1.6 * 26,
      angle = (rnd() - 0.5) * 2.4,
      kx = Math.round(k * Math.cos(angle)),
      ky = Math.round(k * Math.sin(angle));
    if (!kx && !ky) continue;
    waves.push([kx, ky, Math.hypot(kx, ky) ** -1.45, rnd() * Math.PI * 2]);
  }
  const n = size * size,
    du = new Float32Array(n),
    dv = new Float32Array(n),
    h = new Float32Array(n);
  let maxSlope = 0,
    minH = Infinity,
    maxH = -Infinity;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size,
        i = y * size + x;
      for (const [kx, ky, a, phase] of waves) {
        const t = Math.PI * 2 * (kx * u + ky * v) + phase;
        h[i] += a * Math.sin(t);
        const c = a * Math.PI * 2 * Math.cos(t);
        du[i] += c * kx;
        dv[i] += c * ky;
      }
      maxSlope = Math.max(maxSlope, Math.abs(du[i]), Math.abs(dv[i]));
      minH = Math.min(minH, h[i]);
      maxH = Math.max(maxH, h[i]);
    }
  }
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    data[i * 4] = Math.round(127.5 + (du[i] / maxSlope) * 127.5);
    data[i * 4 + 1] = Math.round(127.5 + (dv[i] / maxSlope) * 127.5);
    data[i * 4 + 2] = 128;
    data[i * 4 + 3] = Math.round(((h[i] - minH) / (maxH - minH)) * 255);
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// Tileable fractal value noise for close-range ground detail; each channel is
// an independent pattern with a different grain.
function detailTexture(size = 256) {
  let seed = 4242;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const data = new Uint8Array(size * size * 4);
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let channel = 0; channel < 4; channel++) {
    const field = new Float32Array(size * size);
    let amplitude = 1,
      total = 0;
    for (let cells = [8, 4, 16, 32][channel]; cells <= size / 2; cells *= 2) {
      const grid = Array.from({ length: cells * cells }, rnd);
      const at = (x, y) => grid[((y + cells) % cells) * cells + ((x + cells) % cells)];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const gx = (x / size) * cells,
            gy = (y / size) * cells,
            ix = Math.floor(gx),
            iy = Math.floor(gy),
            fx = smooth(gx - ix),
            fy = smooth(gy - iy);
          const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * fx,
            bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * fx;
          field[y * size + x] += (top + (bottom - top) * fy) * amplitude;
        }
      }
      total += amplitude;
      amplitude *= 0.55;
    }
    for (let i = 0; i < field.length; i++) data[i * 4 + channel] = Math.round((field[i] / total) * 255);
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// Uniforms shared by every terrain tile; updated once per frame.
export const terrainUniforms = {
  waveMap: { value: null },
  detailMap: { value: null },
  uNight: { value: 0 },
  uTime: { value: 0 },
  uDrift: { value: new THREE.Vector2() },
  uWaterDrift: { value: new THREE.Vector2() },
  uWind: { value: new THREE.Vector2(1, 0) },
  uWaveTravel: { value: new THREE.Vector2() },
  uWaterEnvironment: { value: null },
  uWaterProbe: { value: false },
  uWaterAtlas: { value: new THREE.Vector3() },
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uLight: { value: 1 },
  uHaze: { value: 0.00003 },
  uCover: { value: 0.4 },
  uRough: { value: 0.12 },
  uStorm: { value: 0 },
  uWetness: { value: 0 },
  uSnow: { value: 0 },
  uSunPower: { value: 2 },
  ...oceanUniforms,
  groundMap: { value: null },
  uGround: { value: false },
  uMipBias: { value: 0 }, // sharper mip levels where the picture is rebuilt from fewer pixels
};

let patterns, blank;
function emptyArray() {
  const t = new THREE.DataArrayTexture(new Uint8Array([128, 128, 128, 128]), 1, 1, 1);
  t.needsUpdate = true;
  return t;
}

// The wave texture periods (metres) all divide this, so the drift can wrap.
const WRAP = 4096;
const WATER_WRAP = 65536;
const weatherWaveTravel = new THREE.Vector2();
let lastWaveTime = 0;

export function updateTerrainUniforms(frame, settings = {}) {
  const u = terrainUniforms;
  u.waveMap.value ??= waveTexture();
  u.detailMap.value ??= detailTexture();
  // Made when it is first of use: it takes a moment.
  u.uGround.value = (frame.quality ?? 0) > 0;
  if (u.uGround.value || !u.groundMap.value) u.groundMap.value = u.uGround.value ? (patterns ??= groundMaps()) : (blank ??= emptyArray());
  u.uNight.value = 1 - Math.min(1, Math.max(0, (frame.sun - 0.06) / 0.3));
  u.uTime.value = frame.time % 3600;
  u.uDrift.value.set(frame.drift.x % WRAP, frame.drift.z % WRAP);
  u.uWaterDrift.value.set(frame.drift.x % WATER_WRAP, frame.drift.z % WATER_WRAP);
  // The published PMREM is an HDR CubeUV atlas. Sample it directly so no
  // per-tile envMap, additional draw or shader recompilation is needed.
  const environment = frame.waterEnvironment;
  const atlas = environment?.image;
  u.uWaterProbe.value = !!(environment?.mapping === THREE.CubeUVReflectionMapping && atlas?.width && atlas?.height);
  u.uWaterEnvironment.value = u.uWaterProbe.value ? environment : null;
  if (u.uWaterProbe.value) {
    u.uWaterAtlas.value.set(1 / atlas.width, 1 / atlas.height, Math.log2(atlas.height / 4));
  }
  u.uSun.value.copy(frame.sunDir);
  u.uLight.value = frame.sun;
  const weather = frame.weather;
  const wx = frame.wx;
  u.uCover.value = wx?.cover ?? ({ clear: 0, scattered: 0.41, overcast: 0.82, storm: 0.96, fog: 0.68 }[weather] ?? 0.4);
  u.uHaze.value = wx ? weatherHaze(wx) : ({ clear: 0.000019, scattered: 0.000032, overcast: 0.000068, storm: 0.00023, fog: 0.0011 }[weather] ?? 0.00003);
  const windSpeed = wx?.surfaceSpeed ?? ((settings.windSpeed ?? 4) + (weather === 'storm' ? 22 : 0));
  u.uRough.value = 0.07 + Math.min(0.26, windSpeed * 0.0085);
  u.uStorm.value = Math.min(1, Math.max(wx?.storm ?? (weather === 'storm' ? 1 : 0), (windSpeed - 14) / 20));
  u.uWetness.value = wx?.wetness ?? 0;
  u.uSnow.value = (wx?.surfaceSnow ?? 0) * u.uWetness.value;
  // Wind is the direction it blows from; waves travel downwind.
  const to = (((wx?.surfaceWind ?? settings.wind ?? 90) + 180) * Math.PI) / 180;
  u.uWind.value.set(Math.sin(to), -Math.cos(to));
  const dt = Math.min(1, Math.max(0, frame.time - lastWaveTime));
  lastWaveTime = frame.time;
  weatherWaveTravel.addScaledVector(u.uWind.value, -dt * Math.min(9, 1 + windSpeed * .24));
  weatherWaveTravel.x %= WATER_WRAP;
  weatherWaveTravel.y %= WATER_WRAP;
  u.uWaveTravel.value.copy(weatherWaveTravel);
  u.uMipBias.value = frame.pictureHeight > frame.worldHeight ? Math.max(-1.2, Math.log2(frame.worldHeight / frame.pictureHeight) - .15) : 0;
  u.uSunPower.value = frame.sun * 2.5 * (1 - (frame.sunDim ?? 0));
}

// Reuse the renderer's CubeUV face layout and roughness filtering. The atlas
// dimensions are uniforms because a probe can arrive after the terrain's first
// draw. This Lambert material has no built-in CubeUV shader chunk.
const waterCubeUV = THREE.ShaderChunk.cube_uv_reflection_fragment
  .replace(/^\s*#ifdef ENVMAP_TYPE_CUBE_UV\s*/, '')
  .replace(/#endif\s*$/, '')
  .replaceAll('CUBEUV_TEXEL_WIDTH', 'uWaterAtlas.x')
  .replaceAll('CUBEUV_TEXEL_HEIGHT', 'uWaterAtlas.y')
  .replaceAll('CUBEUV_MAX_MIP', 'uWaterAtlas.z');

const fragmentHead = `
uniform sampler2D dataMap, waveMap, detailMap;
uniform sampler2D uWaterEnvironment;
uniform sampler2D prior0, prior1, prior2, prior3;
uniform vec4 handoff;
uniform float uNight, uTime, uLight, uHaze, uCover, uRough, uStorm, uSunPower, uWetness, uSnow, uMipBias;
uniform vec2 uDrift, uWaterDrift, uWind, uWaveTravel;
uniform bool uWaterProbe;
uniform vec3 uWaterAtlas;
uniform vec3 uSun;
uniform sampler2D uSlope0, uSlope1;
uniform bool uOcean, uGround;
uniform float uOceanPatch;
uniform vec3 uOceanEye;
uniform highp sampler2DArray groundMap;
varying vec3 vSurfacePos;
vec3 groundSlope=vec3(0.); // how the close-up pattern rises, in world directions
float groundShine=0.;
${airGLSL('uSun', 'uLight', 'uHaze')}
${waterCubeUV}
vec2 waveSlope(vec4 wave){return wave.rg*2.-1.;}
vec3 waterSky(vec3 direction,float roughness){
 // Never sample the lower hemisphere of the local reflection probe.
 direction=normalize(vec3(direction.x,max(direction.y,.035),direction.z));
 vec3 sky=vec3(0.);
 if(uWaterProbe){
  sky=min(textureCubeUV(uWaterEnvironment,direction,roughness).rgb,vec3(2.8));
 }else{
  vec3 trans=vec3(1.);
  sky=atmSky(.25,direction,trans);
  float grey=dot(sky,vec3(.2126,.7152,.0722));
  sky=mix(sky,vec3(grey)*vec3(.9,.94,1.),uCover*.7)*(1.-uCover*.3);
 }
 return sky;
}
`;

// Close-range breakup of the photo texture, stronger on vegetation.
const groundDetail = `diffuseColor*=texture2D(map,vMapUv,uMipBias);
vec4 surface0=texture2D(dataMap,vMapUv);
#ifdef SEA_PATCH
 if(surface0.b<.42||surface0.r<.3)discard;
#endif
#ifdef SEA_HOLE
 // The moving surface of ocean.js takes over here.
 if(uOceanPatch>0.&&surface0.b>.5&&surface0.r>.6&&vSurfacePos.y<2.5&&distance(vSurfacePos.xz,uOceanEye.xz)<uOceanPatch*.96)discard;
#endif
{
 if(handoff.w < 1.){
  vec2 uv = vMapUv*handoff.z+handoff.xy;
  vec3 before;
  if(handoff.z==2.){
    vec2 sub=fract(uv);
    vec2 dx=dFdx(uv),dy=dFdy(uv);
    before=uv.y<1. ? (uv.x<1. ? textureGrad(prior0,sub,dx,dy) : textureGrad(prior1,sub,dx,dy)).rgb
                   : (uv.x<1. ? textureGrad(prior2,sub,dx,dy) : textureGrad(prior3,sub,dx,dy)).rgb;
  } else before=texture2D(prior0,uv).rgb;
  float variation=texture2D(detailMap,vSurfacePos.xz/420.+uDrift/420.).r;
  diffuseColor.rgb=mix(before,diffuseColor.rgb,smoothstep(.3*variation,.7+.3*variation,handoff.w));
 }

 float away=length(vViewPosition);
 // Recover broad land contrast at cruise before atmospheric attenuation.
 // Preserve the luminance of water and keep deep shadows above black.
 float distantLand=smoothstep(2500.,16000.,away)*(1.-surface0.r);
 float brightness=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
 diffuseColor.rgb*=1.+distantLand*clamp((brightness-.16)*.42,-.055,.10);
 float near0=1.-smoothstep(300.,11200.,away);
 if(near0>0.){
  vec2 q=vSurfacePos.xz+uDrift;
  vec4 a=texture2D(detailMap,q/32.),b=texture2D(detailMap,q/128.),w=texture2D(detailMap,q/1024.);
  float veg=smoothstep(.35,.95,surface0.b);
  float field=smoothstep(.36,.42,surface0.b)*(1.-smoothstep(.45,.52,surface0.b));
  float keep=near0*(1.-surface0.r);
  float n=mix(a.r*.5+b.g*.5,a.a*.35+a.r*.3+b.b*.35,veg)-.5;
  diffuseColor.rgb*=1.+n*mix(.34,.75,veg)*keep;
  // Broad drifts of drier and lusher growth.
  diffuseColor.rgb*=mix(vec3(1.),mix(vec3(1.10,1.02,.84),vec3(.90,1.01,.95),smoothstep(.35,.65,w.b)),.6*keep*step(.2,surface0.b));
  // Blades, stones and tractor rows under a low aircraft.
  float close0=1.-smoothstep(40.,700.,away);
  if(close0>0.&&!uGround){
   vec4 f=texture2D(detailMap,q/4.),g=texture2D(detailMap,q*1.6180/2.);
   diffuseColor.rgb*=1.+((f.a-.5)*.75+(g.a-.5)*.5)*close0*(1.-surface0.r);
  }
  if(close0>0.&&field>0.){
   // One direction for each patch of land: turning gradually would bend rows into rings.
   float row=floor(w.r*9.)*.7;
   float phase=dot(q,vec2(cos(row),sin(row)))*2.4;
   float resolvedRows=1.-smoothstep(1.,3.14,fwidth(phase));
   diffuseColor.rgb*=1.+sin(phase)*.04*field*close0*resolvedRows;
  }
 }
 float close1=uGround?1.-smoothstep(260.,1500.,away):0.;
 float land=1.-smoothstep(.08,.6,surface0.r);
 #ifndef SEA_PATCH
 if(close1>0.&&land>0.){
  // What the ground is made of, from the map, the photo's colour and the slope.
  vec3 up=normalize(inverseTransformDirection(normalize(vNormal),viewMatrix));
  up*=sign(up.y+.0001);
  vec3 c=diffuseColor.rgb;
  float b=surface0.b,steep=1.-up.y,most=max(c.r,max(c.g,c.b)),pale=1.-smoothstep(.12,.30,(most-min(c.r,min(c.g,c.b)))/max(most,.001));
  float green=smoothstep(-.004,.016,c.g-max(c.r,c.b)),built=smoothstep(.2,.23,b)*(1.-smoothstep(.29,.34,b));
  float w[5];
  w[2]=max(smoothstep(.2,.42,steep),smoothstep(.09,.105,b)*(1.-smoothstep(.13,.16,b)));
  float rest=1.-w[2];
  w[3]=rest*max(smoothstep(.5,.72,most)*pale*smoothstep(300.,900.,vSurfacePos.y),smoothstep(.25,.7,uSnow)*(1.-.5*built));
  rest-=w[3];
  w[4]=rest*pale*(1.-smoothstep(.03,.09,steep))*max(built,1.-smoothstep(.02,.06,b))*(1.-green);
  rest-=w[4];
  w[0]=rest*max(green,smoothstep(.5,.62,b));
  w[1]=rest-w[0];
  vec2 q=vSurfacePos.xz+uDrift;
  vec3 view=normalize(inverseTransformDirection(vViewPosition,viewMatrix));
  float bump=1.-smoothstep(120.,900.,away),deep=1.-smoothstep(15.,70.,away);
  float tone=0.,total=0.,shine=0.;
  vec3 rise=vec3(0.);
  vec2 dx=dFdx(q),dy=dFdy(q);
  float sharp=exp2(uMipBias);
  dx*=sharp;dy*=sharp;
  for(int k=0;k<5;k++){
   if(w[k]<.03||(k==2&&steep>.12))continue;
   float layer=float(k),scale=k==4?.25:k==3?.125:k==2?.125:.25;
   vec2 at=q*scale;
   // Taller blades and stones hide what is behind them.
   if(deep>0.)at-=view.xz/max(view.y,.3)*(textureGrad(groundMap,vec3(at,layer),dx*scale,dy*scale).r-.5)*.09*scale*deep;
   vec4 near1=textureGrad(groundMap,vec3(at,layer),dx*scale,dy*scale);
   // A pattern much larger hides that the small one repeats. Grass borrows the soil's:
   // blades of that size would look like streaks.
   vec4 far1=textureGrad(groundMap,vec3(q.yx*(scale*.1484375),k==0?1.:layer),dx.yx*scale*.1484375,dy.yx*scale*.1484375);
   // Seen from further off only the larger pattern is left, before the small one shows
   // its repeats.
   float fine=1.-smoothstep(.012,.05,max(length(dx),length(dy))*scale);
   float amount=w[k]*(.35+near1.r);
   tone+=amount*((near1.a-.5)*fine*(k==0?1.5:k==4?.55:k==3?.22:1.1)+(far1.a-.5)*(k==3?.15:.6));
   vec2 s=(near1.gb*2.-1.)*fine*(k==0?.9:k==3?.35:k==4?.3:.8)+(far1.bg*2.-1.)*(k==4?.05:.35);
   rise+=amount*vec3(s.x,0.,s.y);
   shine+=amount*(k==4?.5:k==3?.35:k==2?.2:.08);
   total+=amount;
  }
  if(w[2]>=.03&&steep>.12){
   // Steep rock is patterned from the side, so that it does not smear downhill.
   vec3 p3=vec3(q.x,vSurfacePos.y,q.y)*.125,gx=dFdx(vSurfacePos)*.125*sharp,gy=dFdy(vSurfacePos)*.125*sharp,face=pow(abs(up),vec3(3.));
   face/=face.x+face.y+face.z;
   vec4 a=textureGrad(groundMap,vec3(p3.zy,2.),gx.zy,gy.zy),d=textureGrad(groundMap,vec3(p3.xy,2.),gx.xy,gy.xy),e=textureGrad(groundMap,vec3(p3.xz,2.),gx.xz,gy.xz);
   vec4 broad=textureGrad(groundMap,vec3(p3.xy*.1484375+p3.zz*.09,2.),(gx.xy+gx.zz*.6)*.1484375,(gy.xy+gy.zz*.6)*.1484375);
   float amount=w[2]*1.2;
   tone+=amount*(((a.a-.5)*face.x+(d.a-.5)*face.z+(e.a-.5)*face.y)*1.2+(broad.a-.5)*1.1);
   vec2 sa=a.gb*2.-1.,sd=d.gb*2.-1.,se=e.gb*2.-1.;
   rise+=amount*1.3*(vec3(0.,sa.y,sa.x)*face.x+vec3(sd.x,sd.y,0.)*face.z+vec3(se.x,0.,se.y)*face.y);
   shine+=amount*.2;
   total+=amount;
  }
  if(total>0.){
   diffuseColor.rgb*=max(.25,1.+tone/total*close1*land);
   groundSlope=rise/total*bump*land;
   groundShine=shine/total*land*close1;
  }
 }
 #endif
 if(land>0.&&uWetness>0.) diffuseColor.rgb*=1.-uWetness*land*mix(.24,.14,surface0.b);
 if(land>0.&&uSnow>0.){
  float grain=texture2D(detailMap,vSurfacePos.xz/512.+uDrift/512.).g;
  float snowDepth=uSnow*mix(.65,1.,surface0.b);
  float snowCover=smoothstep(.22,.72,snowDepth+(grain-.5)*.35);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.83,.87),snowCover*land);
 }
}`;

const waterShading = `
float waterTrace=0.;
{
 vec4 lights=surface0;
 if(uNight>0.){
  // The coarser light mip stores neighbourhood density, including unlit
  // gaps between roads. It supplies a diffuse halo across the whole map.
  float district=textureLod(dataMap,vMapUv,4.).g;
  outgoingLight+=vec3(1.,.56,.29)*district*uNight*.085*smoothstep(900.,8500.,length(vViewPosition))
    *(1.-lights.r);
 }
 if(uNight>0.&&lights.g>.02){
  // Street and building light: pools under the lamps close by, and beyond the
  // lamps a sparkle that stands in for them.
  vec2 q=vSurfacePos.xz+uDrift;
  float range=length(vViewPosition), beyond=smoothstep(5000.,11000.,range);
  float sparkle=beyond>0. ? smoothstep(.42,.8,texture2D(detailMap,q/17.).g)*smoothstep(.3,.7,texture2D(detailMap,q/97.).r) : 0.;
  vec3 tint=mix(vec3(1.,.48,.16),vec3(1.,.8,.55),smoothstep(.45,.75,texture2D(detailMap,q/400.).b));
  float pool=pow(lights.g,1.5);
  // Unresolved lamps merge into a warm glow in humid air. Retain individual
  // points nearby and let the aerial perspective pass attenuate the result.
  float scatter=beyond*smoothstep(.000018,.00014,uHaze);
  float distant=pow(lights.g,2.2)*mix(.05+1.2*sparkle,.22,scatter*.65);
  outgoingLight+=tint*mix(pool*(diffuseColor.rgb*2.6+.05),vec3(distant),beyond)*uNight*(1.-lights.r);
 }
}
{
 vec4 surface=surface0;
 // Streams on hillsides and cliff edges are not mirrors.
 float level=inverseTransformDirection(normalize(vNormal),viewMatrix).y;
 // Smoothed terrain normals lean towards a cliff even on flat sea triangles.
 float ocean=smoothstep(.4,.58,surface.b);
 float flatness=smoothstep(.88,.975,abs(level));
 float seaLevel=1.-smoothstep(1.,12.,vSurfacePos.y);
 float wet=smoothstep(.08,.8,surface.r)*max(flatness,ocean*seaLevel);
 // Suppress sub-pixel normal and foam contrast before it reaches the specular
 // calculation. Derivatives of the world position are stable even at grazing angles.
 float footprint=max(length(dFdx(vSurfacePos.xz)),length(dFdy(vSurfacePos.xz)));
 float depthFootprint=fwidth(surface.b);
 if(wet>0.){
  // The surface classification packs inland bank distance below .35 and
  // coastal depth above .6. Fractional coverage still blends with the land.
  float coastDepth=clamp((surface.b-.6)/.4,0.,1.);
  float bank=smoothstep(.19,.35,surface.b)*(1.-ocean);
  vec2 p=vSurfacePos.xz+uWaterDrift, travel=uWaveTravel;
  vec4 broad=texture2D(detailMap,p/16384.);
  vec4 eddy=texture2D(detailMap,p/1024.+.31);
  vec2 warped=p+(eddy.rg-.5)*120.;
  // Two orthogonal swell fields weight continuously with the changing wind.
  // Keeping their axes fixed avoids rotating the entire water surface about
  // a moving aircraft. The diagonal and fine ripples break up repetition.
  float windX=abs(uWind.x);
  float swellFade=1.-smoothstep(5.,70.,footprint);
  float midFade=1.-smoothstep(1.5,22.,footprint);
  float fineFade=1.-smoothstep(.25,4.,footprint);
  vec2 advected=warped+travel;
  vec4 swellX=texture2D(waveMap,advected/512.);
  vec4 swellZ=texture2D(waveMap,advected.yx/256.+vec2(.17,.43));
  vec2 slope=mix(waveSlope(swellZ).yx,waveSlope(swellX),windX)*swellFade;
  // Retain the kilometre-scale variation when individual waves fall below a pixel.
  slope+=(broad.rg-.5)*.24*ocean*(1.-smoothstep(120.,900.,footprint));
  vec2 q=warped+travel*.5;
  vec4 diagonal=texture2D(waveMap,vec2(q.x+q.y,q.y-q.x)/128.+.19);
  vec2 diagSlope=waveSlope(diagonal);
  slope+=vec2(diagSlope.x-diagSlope.y,diagSlope.x+diagSlope.y)*.43*midFade;
  vec4 ripple=texture2D(waveMap,(p+travel*.25)/32.+vec2(.29,.63));
  slope+=waveSlope(ripple)*.55*fineFade;
  float windTexture=smoothstep(.26,.72,eddy.b);
  float roughness=uRough*mix(.42,1.,ocean)*mix(.72,1.22,windTexture);
  slope*=roughness*mix(.54,1.,smoothstep(.0,.1,coastDepth)*ocean+(1.-ocean)*(1.-bank));
  float seaVariance=0.,seaFoam=0.;
  if(uOcean&&ocean>0.){
   // Slopes from the wave spectrum. The mip levels average them together with their
   // squares, which tells how rough the part is that has become too small to see.
   vec4 s0=texture2D(uSlope0,p/${PATCH[0]}.),s1=texture2D(uSlope1,p/${PATCH[1]}.);
   float apart=smoothstep(1.,6.,footprint);
   if(apart>0.)s0=mix(s0,.5*(s0+texture2D(uSlope0,p*97./65536.+.37)),apart);
   float calm=mix(.3,1.,smoothstep(.0,.35,coastDepth))*mix(.72,1.12,windTexture);
   slope=mix(slope,(s0.rg+s1.rg)*calm,ocean);
   seaVariance=(max(0.,s0.b-dot(s0.rg,s0.rg))+max(0.,s1.b-dot(s1.rg,s1.rg)))*calm*calm*ocean;
   seaFoam=clamp(s0.a*.85+s1.a*.30,0.,1.)*calm;
  }
  vec3 nW=normalize(vec3(-slope.x,1.,-slope.y));
  vec3 N=normalize((viewMatrix*vec4(nW,0.)).xyz);
  vec3 V=normalize(vViewPosition);
  vec3 L=normalize((viewMatrix*vec4(uSun,0.)).xyz);
  float NV=max(dot(N,V),.001);
  // A rough sea never shows its flat side: seen at a low angle, the waves facing the
  // viewer dominate.
  float fresnel=.02+.98*pow(1.-min(1.,NV+.45*sqrt(seaVariance)*(1.-NV)),5.);
  float r=uOcean&&ocean>.5?clamp(sqrt(sqrt(.0004+seaVariance)),.12,.5):clamp(roughness*.95+.045+.08*(1.-midFade)+.07*(1.-swellFade),.07,.43);
  vec3 sky=waterSky(inverseTransformDirection(reflect(-V,N),viewMatrix),r);
  // Light scattered by water and suspended sediment. Irregular broad fields
  // vary seabed colour without revealing the classification grid.
  float depth=clamp(coastDepth+(broad.r-.5)*.21+(eddy.g-.5)*.10,0.,1.);
  vec3 shallows=mix(vec3(.026,.111,.104),vec3(.065,.143,.112),broad.b);
  vec3 deep=mix(vec3(.009,.040,.073),vec3(.014,.059,.096),broad.g);
  vec3 seaBody=mix(shallows,deep,smoothstep(.03,.88,depth));
  seaBody+=vec3(.018,.068,.048)*(1.-smoothstep(.02,.36,depth))*smoothstep(.27,.72,eddy.g);
  vec3 riverBody=mix(vec3(.029,.065,.047),vec3(.049,.087,.065),broad.b);
  riverBody*=1.-bank*.32;
  vec3 body=mix(riverBody,seaBody,ocean);
  body*=mix(.86,1.16,eddy.r)*(.075+uLight*1.18);
  body=mix(body,vec3(dot(body,vec3(.2126,.7152,.0722)))*vec3(.87,1.03,1.06),uCover*uCover*.35);
  // Sun glitter with Smith visibility, footprint-broadened roughness and a
  // continuous highlight intensity as the solar elevation approaches zero.
  vec3 H=normalize(L+V);
  float NH=max(dot(N,H),0.),NL=max(dot(N,L),0.);
  // Broaden unresolved glints using the variation of the surface normal.
  float variance=dot(slope,slope)*(1.-fineFade);
  float a2=uOcean&&ocean>.5?clamp(.0012+seaVariance,.0012,.3):min(.16,r*r*r*r+.015*variance);
  float d=NH*NH*(a2-1.)+1.;
  float ggx=a2/(3.14159*d*d);
  float fh=.02+.98*pow(1.-max(dot(H,V),0.),5.);
  float visibility=.5/max(.0001,NL*sqrt(a2+(1.-a2)*NV*NV)+NV*sqrt(a2+(1.-a2)*NL*NL));
  float glint=ggx*fh*visibility*NL*smoothstep(0.,.045,uSun.y);
  vec3 sunColour=mix(vec3(1.,.55,.28),vec3(1.,.95,.86),smoothstep(.0,.35,uSun.y));
  vec3 water=mix(body,sky,fresnel)+sunColour*uSunPower*min(glint,18.)*(1.-uCover*.72);
  // A narrow broken foam fringe and successive shoreward-moving wave fronts.
  // Coastal depth spans the first 180 metres, so the fronts are ~11 m apart.
  float breaker=cos(coastDepth*100.+uTime*1.04719755+(eddy.b-.5)*6.
    +(diagonal.a-.5)*2.6+(ripple.a-.5)*1.7);
  float beach=1.-smoothstep(.045,.26,coastDepth);
  float resolved=1.-smoothstep(.008,.04,depthFootprint);
  // A crest dissolves into short patches of froth, avoiding continuous
  // contour lines parallel to long straight stretches of coastline.
  float froth=smoothstep(.34,.65,eddy.a*.4+diagonal.a*.35+ripple.a*.25);
  float surf=beach*mix(.17,smoothstep(.5,.96,breaker)*froth,resolved)
    *smoothstep(.16,.58,eddy.r)*ocean*mix(.8,1.,uStorm);
  surf+=ocean*(1.-smoothstep(.0,.022,coastDepth))*.12;
  // Whitecaps emerge on converging crests in stronger wind. Their stretched
  // patches follow the wind-weighted swell field and vanish into the distance.
  float crest=mix(swellZ.a,swellX.a,windX)*diagonal.a;
  // Break broad swell peaks into small foam streaks. Fade to their average
  // coverage as the fine ripples disappear into the pixel footprint.
  float flecks=smoothstep(.49,.75,ripple.a+diagSlope.y*.14);
  float whitecap=smoothstep(.37,.69,crest)*smoothstep(.30,.66,windTexture)
   *smoothstep(.13,.29,uRough)*ocean*midFade*(.2+.60*uStorm)*mix(.19,flecks,fineFade);
  whitecap+=ocean*(1.-midFade)*smoothstep(.15,.33,uRough)*(.005+.025*uStorm)*windTexture;
  if(uOcean){
   // Breaking crests leave foam that tears into streaks and lace.
   float lace=mix(.5,ripple.a*.55+diagonal.a*.25+eddy.a*.2,fineFade);
   whitecap=mix(whitecap,.78*smoothstep(.12,.72,seaFoam*(.35+1.3*lace)),ocean);
  }
  float foam=min(.86,surf+whitecap);
  water=mix(water,vec3(.64,.76,.77)*(.075+uLight*.85),foam);
  outgoingLight=mix(outgoingLight,water,wet);
  // The HDR target can carry a small river/nearshore reflection weight in
  // alpha above opaque coverage. Open ocean never needs a depth search.
  if(uWaterProbe) waterTrace=wet*(1.-ocean*smoothstep(.22,.68,coastDepth))
    *(1.-smoothstep(650.,1600.,length(vViewPosition)))*(1.-foam);
 }
  #if NUM_DIR_LIGHTS > 0
 if(groundShine>.01&&wet<1.&&uSun.y>.01){
  // Sunlight glancing off tarmac, stone, snow and wet ground, as far as it is not in shadow.
  vec3 V=normalize(vViewPosition),L=directionalLights[0].direction,H=normalize(L+V);
  float NL=max(dot(normal,L),0.),NV=max(dot(normal,V),.02),NH=max(dot(normal,H),0.);
  vec3 full=diffuseColor.rgb*directionalLights[0].color*NL*RECIPROCAL_PI;
  float lit=clamp(dot(reflectedLight.directDiffuse,vec3(1.))/max(dot(full,vec3(1.)),.0001),0.,1.);
  float film=uWetness*(1.-surface.b),rough=mix(.62,.24,film),a2=pow(rough,4.),d=NH*NH*(a2-1.)+1.;
  float fresnel=.04+.96*pow(1.-max(dot(H,V),0.),5.);
  float vis=.5/max(.001,NL*sqrt(a2+(1.-a2)*NV*NV)+NV*sqrt(a2+(1.-a2)*NL*NL));
  outgoingLight+=directionalLights[0].color*min(6.,a2/(3.14159*d*d)*vis*fresnel)*NL*lit*(1.-wet)*mix(groundShine,1.,film);
 }
 #endif
 // A thin film on hard surfaces increases the grazing-angle reflection.
 if(uWetness>0.&&wet<1.){
  float facing=abs(dot(normalize(normal),normalize(vViewPosition)));
  float sheen=pow(1.-clamp(facing,0.,1.),5.)*uWetness*(1.-wet)*(1.-surface.b)*.10;
  outgoingLight+=vec3(.70,.78,.86)*sheen*(.03+uLight*.9);
 }
}
#include <opaque_fragment>
gl_FragColor.a+=waterTrace*.125;`;

// Terrain tile material: the painted map with water shading where the surface
// data marks water. Every tile shares one compiled program.
// sea: the material of the moving surface close to the camera instead (ocean.js).
export function terrainMaterial(map, data, sea = false) {
  const material = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  material.userData.dataMap = data;
  const blend = { handoff: { value: new THREE.Vector4(0,0,1,1) } };
  for (let i=0;i<4;i++) blend['prior'+i] = { value: map };
  material.userData.blend = blend;
  const shift = (material.userData.shift = { value: new THREE.Vector2() });
  if (sea) material.defines = { SEA_PATCH: '' };
  material.customProgramCacheKey = () => (sea ? 'sea-surface' : 'terrain-surface');
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, terrainUniforms, blend, { dataMap: { value: data } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurfacePos;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvSurfacePos=(modelMatrix*vec4(transformed,1.)).xyz;',
      );
    if (sea) {
      shader.uniforms.uShift = shift;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
uniform sampler2D dataMap,uMove0,uMove1;
uniform vec2 uShift,uWaterDrift;
uniform vec3 uOceanEye;`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
vMapUv=vec2(.5,.5)+vec2(1.,-1.)*(position.xz/${(2 * REACH).toFixed(1)}+uShift);`)
        .replace('#include <begin_vertex>', `
vec3 transformed=position;
vec2 ground=position.xz+uOceanEye.xz;
{
 float r=length(position.xz),gap=max(.02,r*.046);
 float shore=textureLod(dataMap,vMapUv,0.).b;
 float amount=(1.-smoothstep(.7,.96,r/${REACH.toFixed(1)}))*mix(.12,1.,smoothstep(.6,.76,shore))*step(.4,shore);
 // Points further apart than the waves are long would only twitch.
 transformed+=amount*(textureLod(uMove0,(ground+uWaterDrift)/${PATCH[0]}.,max(0.,log2(gap/${PATCH[0] / 256}.))).xyz
  +textureLod(uMove1,(ground+uWaterDrift)/${PATCH[1]}.,max(0.,log2(gap/${PATCH[1] / 256}))).xyz);
 transformed.y-=dot(ground,ground)/12742000.;
}`)
        .replace('vSurfacePos=(modelMatrix*vec4(transformed,1.)).xyz;', 'vSurfacePos=vec3(ground.x,0.,ground.y);');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + fragmentHead)
      .replace('#include <map_fragment>', groundDetail)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(normal-(viewMatrix*vec4(groundSlope,0.)).xyz);')
      .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\n' + FAR_SHADOW)
      .replace('#include <opaque_fragment>', waterShading);
  };
  return material;
}

export function surfaceTexture(bitmap) {
  const texture = new THREE.Texture(bitmap);
  texture.colorSpace = THREE.NoColorSpace;
  texture.flipY = false;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
