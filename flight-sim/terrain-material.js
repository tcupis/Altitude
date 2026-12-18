import * as THREE from 'three';
import { airGLSL } from './atmosphere.js';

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
  uWind: { value: new THREE.Vector2(1, 0) },
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uLight: { value: 1 },
  uHaze: { value: 0.00003 },
  uCover: { value: 0.4 },
  uRough: { value: 0.12 },
  uStorm: { value: 0 },
  uSunPower: { value: 2 },
};

// The wave texture periods (metres) all divide this, so the drift can wrap.
const WRAP = 4096;

export function updateTerrainUniforms(frame, settings = {}) {
  const u = terrainUniforms;
  u.waveMap.value ??= waveTexture();
  u.detailMap.value ??= detailTexture();
  u.uNight.value = 1 - Math.min(1, Math.max(0, (frame.sun - 0.06) / 0.3));
  u.uTime.value = frame.time % 3600;
  u.uDrift.value.set(frame.drift.x % WRAP, frame.drift.z % WRAP);
  u.uSun.value.copy(frame.sunDir);
  u.uLight.value = frame.sun;
  const weather = frame.weather;
  u.uCover.value = { clear: 0, scattered: 0.41, overcast: 0.82, storm: 0.96, fog: 0.68 }[weather] ?? 0.4;
  u.uHaze.value = { clear: 0.000019, scattered: 0.000032, overcast: 0.000068, storm: 0.00023, fog: 0.0011 }[weather] ?? 0.00003;
  const windSpeed = (settings.windSpeed ?? 4) + (weather === 'storm' ? 22 : 0);
  u.uRough.value = 0.07 + Math.min(0.26, windSpeed * 0.0085);
  u.uStorm.value = weather === 'storm' ? 1 : Math.max(0, (windSpeed - 14) / 20);
  // Wind is the direction it blows from; waves travel downwind.
  const to = (((settings.wind ?? 90) + 180) * Math.PI) / 180;
  u.uWind.value.set(Math.sin(to), -Math.cos(to));
  u.uSunPower.value = frame.sun * 2.13 * (1 - (frame.sunDim ?? 0));
}

const fragmentHead = `
uniform sampler2D dataMap, waveMap, detailMap;
uniform float uNight, uTime, uLight, uHaze, uCover, uRough, uStorm, uSunPower;
uniform vec2 uDrift, uWind;
uniform vec3 uSun;
varying vec3 vSurfacePos;
${airGLSL('uSun', 'uLight', 'uHaze')}
vec2 waveSlope(vec2 p){return texture2D(waveMap,p).rg*2.-1.;}
`;

// Close-range breakup of the photo texture, stronger on vegetation.
const groundDetail = `#include <map_fragment>
{
 vec4 surface0=texture2D(dataMap,vMapUv);
 float near0=1.-smoothstep(120.,3200.,length(vViewPosition));
 if(near0>0.){
  vec2 q=vSurfacePos.xz+uDrift;
  vec4 a=texture2D(detailMap,q/23.),b=texture2D(detailMap,q/151.);
  float veg=smoothstep(.35,.95,surface0.b);
  float n=mix(a.r*.55+b.g*.45,a.a*.4+a.r*.3+b.b*.3,veg)-.5;
  diffuseColor.rgb*=1.+n*mix(.22,.5,veg)*near0*(1.-surface0.r);
 }
}`;

const waterShading = `
{
 vec4 lights=texture2D(dataMap,vMapUv);
 if(uNight>0.&&lights.g>.02){
  // Street and building light: warm sodium and white LED, sparkling in places.
  vec2 q=vSurfacePos.xz+uDrift;
  float sparkle=smoothstep(.42,.8,texture2D(detailMap,q/17.).g)*smoothstep(.3,.7,texture2D(detailMap,q/97.).r);
  vec3 tint=mix(vec3(1.,.48,.16),vec3(1.,.8,.55),smoothstep(.45,.75,texture2D(detailMap,q/400.).b));
  outgoingLight+=tint*pow(lights.g,2.2)*(.06+1.5*sparkle)*uNight*.8*(1.-lights.r);
 }
}
{
 vec4 surface=texture2D(dataMap,vMapUv);
 float wet=smoothstep(.08,.6,surface.r);
 if(wet>0.){
  vec2 p=vSurfacePos.xz+uDrift;
  vec2 across=vec2(-uWind.y,uWind.x);
  float dist=length(vViewPosition);
  float near=1.-smoothstep(900.,22000.,dist);
  // Three octaves of slopes moving downwind at different speeds.
  vec2 slope=waveSlope(p/512.+uWind*uTime*.0021)*.7
   +waveSlope(p/128.+uWind*uTime*.0062+across*.13)*.55*(.35+.65*near)
   +waveSlope(p/32.-across*uTime*.011+uWind*uTime*.017)*.4*near;
  slope*=uRough;
  vec3 nW=normalize(vec3(-slope.x,1.,-slope.y));
  vec3 N=normalize((viewMatrix*vec4(nW,0.)).xyz);
  vec3 V=normalize(vViewPosition);
  vec3 L=normalize((viewMatrix*vec4(uSun,0.)).xyz);
  float NV=max(dot(N,V),.001);
  float fresnel=.02+.98*pow(1.-NV,5.);
  vec3 Rw=inverseTransformDirection(reflect(-V,N),viewMatrix);
  Rw.y=abs(Rw.y);
  vec3 sky=air(Rw);
  float grey=dot(sky,vec3(.2126,.7152,.0722));
  sky=mix(sky,vec3(grey)*vec3(.9,.94,1.),uCover*.7)*(1.-uCover*.3);
  // Light scattered back from under the surface.
  vec3 body=mix(vec3(.012,.042,.05),vec3(.028,.036,.038),uCover*uCover)*(.08+uLight*1.15);
  vec3 H=normalize(L+V);
  float NH=max(dot(N,H),0.),NL=max(dot(N,L),0.);
  float r=clamp(uRough*1.35+dist*.0000025,.06,.6);
  float a2=r*r*r*r;
  float d=NH*NH*(a2-1.)+1.;
  float ggx=a2/(3.14159*d*d);
  float fh=.02+.98*pow(1.-max(dot(H,V),0.),5.);
  float glint=ggx*fh*NL/(4.*NV*max(NL,.05));
  vec3 sunColour=mix(vec3(1.,.55,.28),vec3(1.,.95,.86),smoothstep(.0,.35,uSun.y));
  vec3 water=mix(body,sky,fresnel)+sunColour*uSunPower*min(glint,60.)*(1.-uCover*.85);
  if(uStorm>0.){
   // Crests break only where short and long waves peak together, patchily.
   float crest=texture2D(waveMap,p/32.+uWind*uTime*.017).a*texture2D(waveMap,p/128.+uWind*uTime*.0062).a;
   float patchy=smoothstep(.45,.85,texture2D(waveMap,p/2048.+.31).a);
   water=mix(water,vec3(.75,.78,.8)*(.12+uLight*.9),smoothstep(.64,.86,crest)*patchy*uStorm*.45*near);
  }
  outgoingLight=mix(outgoingLight,water,wet);
 }
}
#include <opaque_fragment>`;

// Terrain tile material: the painted map with water shading where the surface
// data marks water. Every tile shares one compiled program.
export function terrainMaterial(map, data) {
  const material = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  material.userData.dataMap = data;
  material.customProgramCacheKey = () => 'terrain-surface';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, terrainUniforms, { dataMap: { value: data } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurfacePos;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvSurfacePos=(modelMatrix*vec4(transformed,1.)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + fragmentHead)
      .replace('#include <map_fragment>', groundDetail)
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
