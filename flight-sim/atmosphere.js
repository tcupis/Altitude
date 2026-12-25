import { cloudMask, MASK_FRAMES, MASK_SIZE } from './cloud-sampling.js';
import { cloudForm } from './sky-map.js';
import { CloudLight } from './cloud-light.js';
import { pictureSize } from './depth.js';
import { VEIL, veils } from './airframe.js';
import * as T from 'three';
import { Precipitation } from './precipitation.js';
import { meterShader } from './exposure.js';
import { Temporal } from './temporal.js';
import { Lightning } from './lightning.js';
import { utcFromSun, RAD, moonDirection, celestialMatrix } from './celestial.js';
import {
  vertexShader, skyViewShader, apShader, lutShader, clouds, opticsPass,
  compose, resolve, envSky, envVertex, noiseShader, down,
  up, output, cloudVertex, cloudShadowShader, cloudVolumeShader,
} from './sky-shaders.js';
// Log depth must be interpolated inside the covered part of a multisampled pixel.
// Extrapolated past the edge of a distant sliver it can come out near zero, which
// showed as black specks without haze along the horizon.
for (const chunk of ['logdepthbuf_pars_vertex', 'logdepthbuf_pars_fragment'])
  T.ShaderChunk[chunk] = T.ShaderChunk[chunk].replace('varying float vFragDepth', 'centroid varying float vFragDepth');
// One of the two layers of the weather map, filled from sky-map.js.
function skyTexture(size = 1, data = new Float32Array(size * size * 4)) {
  const t = new T.DataTexture(data, size, size, T.RGBAFormat, T.FloatType);
  t.minFilter = t.magFilter = T.LinearFilter;
  t.needsUpdate = true;
  return t;
}
const LEVELS = 6;
const NOISE = 128;
const hdrTarget = (options = {}) =>
  new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false, ...options });
// Cloud layer per weather: coverage, slab, extinction per metre, the share of
// direct sun below the cloud top, coverage variation and the height profile
// (base ramp, lowest top, fade start as a fraction of the top, anvil spread).
// Coverage matches the cover used for lighting in view.js and the terrain.
const CLOUDS = {
  clear: { cover: 0, base: 1150, thickness: 1750, sigma: 0.05, shade: 1, vary: 0.5, profile: [0.08, 0.4, 0.45, 0] },
  scattered: { cover: 0.41, base: 1150, thickness: 1750, sigma: 0.05, shade: 0.9, vary: 0.55, profile: [0.08, 0.38, 0.42, 0] },
  overcast: { cover: 0.82, base: 670, thickness: 1500, sigma: 0.04, shade: 0.35, vary: 0.35, profile: [0.14, 0.55, 0.5, 0] },
  storm: { cover: 0.96, base: 450, thickness: 5200, sigma: 0.06, shade: 0.16, vary: 0.4, profile: [0.04, 0.55, 0.78, 0.25] },
  fog: { cover: 0.68, base: 160, thickness: 520, sigma: 0.0025, shade: 0.5, vary: 0.3, profile: [0.3, 0.75, 0.4, 0] },
};
const HAZE = { clear: 0.000019, scattered: 0.000032, overcast: 0.000068, storm: 0.00023, fog: 0.0011 };
const { clamp, lerp, smoothstep } = T.MathUtils;
// Meteorological visibility is the range at which contrast falls to 2%.
// Convert kilometres to the atmosphere's additional extinction per metre.
export function weatherHaze(wx) {
  return clamp(3.912 / (Math.max(.1, wx.visibility) * 1000) - .000005, .000019, .04);
}
// Horizontal and vertical noise wavelengths in metres, sheet bias and top shear.
const forms = [
  [15000,15000,0,0], [29000,10000,.66,0], [11600,12000,.18,0],
  [6100,10400,.06,0], [13800,38000,0,.1], [22500,51000,0,1],
  [31000,19500,.32,0], [15000,15000,0,0]
];
const profiles = [
  [.08,.38,.42,0], [.11,.91,.79,0], [.12,.58,.52,0],
  [.16,.65,.46,0], [.035,.43,.68,0], [.035,.78,.87,.24],
  [.08,.85,.75,0], [.08,.38,.42,0]
];
function ambientKind(wx) {
  return wx.cells ? cloudForm(wx.kind, wx.cover) : wx.kind === 7 ? 0 : wx.kind;
}
function continuousClouds(wx) {
  const cover = clamp(wx.cover, 0, 1);
  const base = Math.max(0, wx.base);
  const thickness = Math.max(100, wx.thickness);
  const storm = wx.cells ? 0 : clamp(wx.storm, 0, 1);
  const overcast = smoothstep(cover, .4, .9);
  const fog = (1 - smoothstep(base, 100, 550)) * (1 - smoothstep(wx.visibility, .8, 6)) * (1 - storm);
  const shade = 1 - cover * lerp(lerp(.24, .86, overcast), .88, storm);
  const blend = (scattered, overcastValue, stormValue, fogValue) =>
    lerp(lerp(lerp(scattered, overcastValue, overcast), stormValue, storm), fogValue, fog);
  return {
    cover, base, thickness,
    fog: (1 - smoothstep(wx.visibility, .8, 6)) * (1 - storm),
    shade: lerp(shade, 1 - cover * .74, fog),
    sigma: blend(.05, .04, .06, .0025),
    vary: blend(.55, .35, .4, .3) * smoothstep(cover, 0, .3),
    profile: profiles[ambientKind(wx)] ?? [
      blend(.08, .14, .04, .30),
      blend(.38, .55, .55, .75),
      blend(.42, .50, .78, .40),
      .25 * storm,
    ],
  };
}
const rand = (a, b) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
export class Atmosphere {
  constructor(renderer) {
    this.r = renderer;
    this.temporal = new Temporal(renderer);
    // Linear HDR targets. The land target is multisampled and keeps its depth
    // for fog, cloud occlusion and the aircraft, which shares it.
    this.land = hdrTarget({
      depthBuffer: true,
      samples: 4,
      depthTexture: new T.DepthTexture(1, 1, renderer.capabilities.reverseDepthBuffer ? T.FloatType : T.UnsignedIntType),
    });
    this.cloud = hdrTarget({count: 2});
    this.cloud.textures[1].format = T.RedFormat;
    this.lastWind = new T.Vector3();
    this.optics = hdrTarget();
    // The world is composed without multisampling: its edges are already resolved.
    // Only the cockpit, drawn over it, needs a multisampled target and depth.
    this.composed = hdrTarget();
    this.hdr = hdrTarget({ depthBuffer: true, samples: 4, resolveDepthBuffer: false });
    this.speck = hdrTarget();
    this.speck.setSize(4, 4);
    this.vapour = new T.Scene();
    this.chain = Array.from({ length: LEVELS }, () => hdrTarget());
    this.lut = new T.WebGLRenderTarget(4, 1, { type: T.HalfFloatType, depthBuffer: false });
    this.lut.texture.minFilter = this.lut.texture.magFilter = T.NearestFilter;
    this.precipitation = new Precipitation(this.vapour, this.land.depthTexture, this.lut.texture);
    this.skyView = hdrTarget();
    this.skyView.setSize(256, 128);
    this.skyView.texture.wrapS = T.RepeatWrapping;
    this.aerial = hdrTarget({ count: 2 });
    this.aerial.setSize(1024, 32);
    this.tableInputs = new Float32Array(28);
    this.lastTableInputs = new Float32Array(this.tableInputs.length);
    this.lastTableInputs.fill(NaN);
    this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    this.flat.position.z = 1;
    const plane = new T.PlaneGeometry(2, 2);
    this.plane = plane;
    const noise = this.noiseTargets();
    const ranks = new T.DataTexture(cloudMask(), MASK_SIZE, MASK_SIZE * MASK_FRAMES, T.RedFormat);
    ranks.needsUpdate = true;
    const values = {
      terrain: this.land.texture,
      jitterUV:new T.Vector2(), prevJitter:new T.Vector2(),
      surfaceQuality:0, surfaceWetness:0, groundMSL:0,
      depths: this.land.depthTexture,
      cloudTex: this.cloud.texture,
      opticsTex: this.optics.texture,
      optics: 1,
      backgroundRain: 0,
      liquidTop: 2500,
      rawClouds: this.cloud.texture,
      rangeClouds: this.cloud.textures[1],
      cloudMotion: new T.Vector3(),
      history: null,
      prevOrientation: new T.Matrix3(),
      prevFov: new T.Vector2(),
      rawTexel: new T.Vector2(),
      fullTexel: new T.Vector2(),
      cloudShift: new T.Vector2(),
      cloudAge: 1,
      frameIndex: 0,
      sampleRanks: ranks,
      cloudShadow: null, cloudVolume: null, cloudLit: false,
      cloudShadowAt: new T.Vector4(), cloudShadowSun: new T.Vector3(0, 1, 0), cloudVolumeAt: new T.Vector4(),
      nextShadowAt: new T.Vector4(), nextShadowSun: new T.Vector3(0, 1, 0), nextVolumeAt: new T.Vector4(),
      opticsTurn: 0,
      field: noise.field,
      weatherMap: noise.weather,
      lut: this.lut.texture,
      skyView: this.skyView.texture,
      apScatter: this.aerial.textures[0],
      apTrans: this.aerial.textures[1],
      orientation: new T.Matrix3(),
      celestial: new T.Matrix3(),
      eye: new T.Vector3(),
      sun: new T.Vector3(),
      moon: new T.Vector3(0, -1, 0),
      flashPos: new T.Vector3(),
      cloudForm: new T.Vector4(15000,15000,0,0),
      cloudFormNext: new T.Vector4(15000,15000,0,0),
      formBlend: 0,
      skyDeck: skyTexture(),
      skyMore: skyTexture(),
      skyOrigin: new T.Vector2(),
      deckReach: new T.Vector2(),
      skyMix: 0,
      skySpan: 384000,
      deckMost: 0,
      midMost: 0,
      highMost: 0,
      fogLevel: 0,
      highCover: 0,
      midCover: 0,
      midBase: 4000,
      midDepth: 1000,
      cellCount: 0,
      cellFoot: Array.from({length:12},()=>new T.Vector4()),
      cellWeather: Array.from({length:12},()=>new T.Vector4()),
      windOffset: new T.Vector3(),
      rainWind: new T.Vector2(),
      cityGlow: new T.Vector4(0,0,0,0),
      scatter: new T.Vector4(),
      fov: new T.Vector2(),
      texel: new T.Vector2(),
      profile: new T.Vector4(),
      profileNext: new T.Vector4(),
      cover: 0.5,
      coverVar: 0.5,
      clearing: 0,
      sigma: 0.05,
      shade: 1,
      flash: 0,
      clock: 0,
      steps: 38,
      lightLevel: 1,
      base: 1100,
      thickness: 1600,
      haze: 0.000036,
      farZ: 250000,
      rain: 0,
      snow: 0,
      precipFade: 1,
      preview: true,
    };
    this.u = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }]));
    const quad = (shader, uniforms = this.u, extra = {}) =>
      new T.Mesh(
        plane,
        new T.ShaderMaterial({
          vertexShader,
          fragmentShader: shader,
          uniforms,
          depthTest: false,
          depthWrite: false,
          ...extra,
        }),
      );
    this.lutPass = quad(lutShader);
    this.skyViewPass = quad(skyViewShader);
    this.apPass = quad(apShader);
    this.sky = quad(clouds, this.u, { vertexShader: cloudVertex });
    this.opticsPass = quad(opticsPass);
    this.resolve = quad(resolve);
    this.shadowPass = quad(cloudShadowShader);
    this.volumePass = quad(cloudVolumeShader);
    this.cloudLight = new CloudLight(this.u, this.shadowPass, this.volumePass, (mesh, target) => {
      renderer.setRenderTarget(target);
      renderer.render(mesh, this.flat);
    });
    this.history = [hdrTarget(), hdrTarget()];
    this.historyKey = '';
    this.lastEye = new T.Vector3();
    this.lastSun = new T.Vector3();
    this.frames = 0;
    this.weatherTime = 0;
    this.weatherDrift = new T.Vector3();
    this.toView = new T.Matrix4();
    // The composed world, for drops on the windscreen to bend.
    this.behind = hdrTarget({ generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
    this.copy = quad('varying vec2 uv0;uniform sampler2D src;void main(){gl_FragColor=vec4(min(texture2D(src,uv0).rgb,vec3(40.)),1.);}', { src: { value: null } });
    this.resolvedCopy = quad('varying vec2 uv0;uniform sampler2D src;void main(){gl_FragColor=vec4(texture2D(src,uv0).rgb,1.);}', {src:{value:null}});
    this.resolvedCopy.renderOrder = -1e9;
    this.resolvedCopy.frustumCulled = false;
    this.historyWeather = null;
    this.bolt = new Lightning();
    this.anchor = new T.Vector3();
    this.nextStrike = 0;
    this.eventId = 0;
    this.form = { from: 0, to: 0, t: 1 };
    this.final = quad(compose);
    this.bu = { src: { value: null }, texel: { value: new T.Vector2() }, first: { value: false } };
    this.down = quad(down, this.bu);
    this.up = quad(up, this.bu, { blending: T.AdditiveBlending });
    this.meters = [hdrTarget(),hdrTarget()];
    this.meterSun = new T.Vector3();
    this.mu = {
      solarUV:{value:new T.Vector2()},pixel:this.u.texel,
      source:{value:this.hdr.texture},previous:{value:null},
      adaptationDelta:{value:0},daylight:{value:1},solarPower:{value:0},
      resetMeter:{value:true},automatic:{value:true},
    };
    this.meterPass=quad(meterShader,this.mu);
    this.ou = {
      meter:{value:null},solarUV:this.mu.solarUV,
      plumes: { value: Array.from({length:5},()=>new T.Vector4()) }, lift: { value: 0 },
      field: this.u.field, orientation: this.u.orientation,
      jets: { value: Array.from({length:5},()=>new T.Vector4()) },
      aft: { value: new T.Vector3() },
      heatCount: { value: 0 },
      clock: this.u.clock, fov: this.u.fov, depths: this.u.depths, farZ: this.u.farZ,
      hdr: { value: this.hdr.texture },
      bloom: { value: this.chain[0].texture },
      strength: { value: 0.05 },
    };
    this.out = quad(output.replace('texture2D(bloom,uv0).rgb', `texture2D(bloom,uv0).rgb/${LEVELS}.`), this.ou);
    // Render sky first, then the local world into the same six faces. Aircraft
    // are in their own scene, so there is no self-reflection or cockpit overlay.
    this.envScene = new T.Scene();
    this.envScene.add(
      new T.Mesh(
        new T.SphereGeometry(10, 48, 24),
        new T.ShaderMaterial({
          vertexShader: envVertex,
          fragmentShader: envSky,
          uniforms: this.u,
          side: T.BackSide,
          depthWrite: false,
        }),
      ),
    );
    // The sky shader centres the sphere at the probe even at altitude.
    this.envScene.children[0].frustumCulled = false;
    this.cube = new T.WebGLCubeRenderTarget(128, { type: T.HalfFloatType });
    this.cubeCam = new T.CubeCamera(.45, 3600, this.cube);
    this.nextFace = 0;
    this.probeOrigin = new T.Vector3();
    this.probeOffset = new T.Vector3();
    this.pmrem = new T.PMREMGenerator(renderer);
    this.envTarget = null;
    this.envEye = new T.Vector3();
    this.envSun = new T.Vector3(0, -1, 0);
    this.envKey = '';
    this.envTime = -1e9;
    this.restored();
    this.warm();
  }
  // Has the browser compile every full-screen program, in parallel where it can.
  warm() {
    const { r, temporal } = this, saved = r.getRenderTarget();
    this.queue = [this.noiseMesh, this.lutPass, this.skyViewPass, this.apPass, this.sky, this.resolve, this.opticsPass, this.shadowPass, this.volumePass,
      this.final, this.meterPass, this.resolvedCopy, this.copy, this.down, this.up, this.envScene,
      new T.Mesh(temporal.geometry, temporal.material), new T.Mesh(temporal.geometry, temporal.sharpMaterial)];
    // three.js writes one program for the screen and another for pictures that stay on the
    // card. Only the last pass draws to the screen; compiling the others for it is no use.
    r.setRenderTarget(this.speck);
    for (const o of this.queue) r.compile(o, this.flat);
    r.setRenderTarget(null);
    r.compile(this.out, this.flat);
    r.setRenderTarget(saved);
  }
  // Gets ready what the first picture takes, a little per frame, so that neither the page nor
  // the browser's graphics process is held up. Nothing can be drawn until this returns true.
  prepare() {
    if (this.prepared) return true;
    const { r } = this, saved = r.getRenderTarget();
    if (!this.queue) this.warm();
    // Many drivers finish a program only when it is first drawn with. A few pixels will do.
    while (this.queue.length) {
      const before = r.gate.refused;
      r.setRenderTarget(this.speck);
      r.render(this.queue[0], this.flat);
      if (r.gate.refused > before) break;
      this.queue.shift();
    }
    const last = r.properties.get(this.out.material).currentProgram;
    this.prepared = !this.queue.length && last.isReady() && this.generateNoise();
    r.setRenderTarget(saved);
    return this.prepared;
  }
  // Targets for the cloud noise volume and the weather map, and the program
  // that fills them before the first picture.
  noiseTargets() {
    const field = new T.WebGL3DRenderTarget(NOISE, NOISE, NOISE, { depthBuffer: false });
    const weather = new T.WebGLRenderTarget(512, 512, { depthBuffer: false });
    for (const t of [field.texture, weather.texture]) {
      t.minFilter = t.magFilter = T.LinearFilter;
      t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping;
      t.generateMipmaps = false;
    }
    this.noiseU = { slice: { value: 0 }, flatMap: { value: true }, one: { value: 1 } };
    this.noiseMesh = new T.Mesh(
      this.plane,
      new T.ShaderMaterial({
        vertexShader,
        fragmentShader: noiseShader,
        uniforms: this.noiseU,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.fieldTarget = field;
    this.weatherTarget = weather;
    return { field: field.texture, weather: weather.texture };
  }
  // Generates the noise on the GPU, one layer of the volume per draw and a few per frame.
  // Returns whether it is complete.
  generateNoise() {
    const { r, noiseU: u, noiseMesh: mesh, fieldTarget: field, weatherTarget: weather } = this;
    if (!this.layer) {
      r.setRenderTarget(weather);
      u.flatMap.value = true;
      r.render(mesh, this.flat);
      u.flatMap.value = false;
    }
    for (const last = this.layer + 16; this.layer < last; this.layer++) {
      u.slice.value = (this.layer + 0.5) / NOISE;
      r.setRenderTarget(field, this.layer);
      r.render(mesh, this.flat);
    }
    if (this.layer < NOISE) return false;
    // Mipmaps for distant clouds: the render target's texture is mutable, so
    // the chain can be generated in place after the layers are written.
    const gl = r.getContext(),
      texture = r.properties.get(field.texture).__webglTexture;
    if (texture) {
      r.state.bindTexture(gl.TEXTURE_3D, texture);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(gl.TEXTURE_3D);
      r.state.unbindTexture();
      field.texture.minFilter = T.LinearMipmapLinearFilter;
    }
    mesh.material.dispose();
    return true;
  }
  // The graphics context is empty. Everything kept from one frame to the next has to be
  // drawn: noise, sky tables, reflections, and the cloud and picture histories.
  restored() {
    this.prepared = false;
    this.queue = null;
    this.layer = 0;
    this.unfiltered = true;
    this.lastTableInputs.fill(NaN);
    this.envKey = '';
    this.envClear = false;
    this.nextFace = 0;
    this.frames = 0;
    this.meterPreview = null;
    this.cloudLight.restored();
    this.temporal.valid = false;
  }
  // Gives back what only the view from the flight deck needs.
  release() {
    this.hdr.dispose();
    this.behind.dispose();
  }
  get environment() {
    return this.unfiltered ? null : this.envTarget.texture;
  }
  // Blurs the finished cube for rough surfaces. The first time its programs may not be ready.
  filter() {
    const { gate } = this.r, before = gate.refused;
    this.envTarget = this.pmrem.fromCubemap(this.cube.texture, this.envTarget);
    this.unfiltered = gate.refused > before;
  }
  refreshEnvironment(frame, preview) {
    if (this.unfiltered && this.envKey && !this.nextFace) return this.filter();
    const local = frame.reflectScene;
    const key = frame.weather + (preview ? 'p' : local ? 'local' : 'sky');
    const age = frame.time - this.envTime;
    const distanceSq = local && key === this.envKey
      ? this.probePosition(frame).sub(this.probeOffset.set(0,frame.alt,0)).lengthSq() : Infinity;
    // One face of the cube every other frame.
    if (this.nextFace && age >= 0 && distanceSq < 500 ** 2)
      return !this.unfiltered && this.frames % (frame.trims?.reflections ? 3 : 2) ? undefined : this.captureFace(frame);
    this.nextFace = 0;
    const patience = [1.1, 2, 3.5][frame.trims?.reflections ?? 0]; // by the frame-rate guard
    const moved = local ? age > patience && distanceSq > Math.max(35,frame.alt*.16) ** 2
      : this.envEye.distanceToSquared(this.u.eye.value) >= 250 ** 2;
    const u = this.u;
    const clearSky = !local && !u.deckMost.value && !u.midMost.value && !u.highMost.value &&
      !u.cellCount.value && !u.skyMix.value;
    // Without clouds, the sky cube depends only on sunlight and haze.
    const reusable = clearSky && this.envClear && this.envSun.distanceToSquared(frame.sunDir) < 1e-6 &&
      Math.abs(this.envLight - frame.sun) < .003 && Math.abs(this.envHaze - u.haze.value) <= this.envHaze * .002;
    if (this.envTarget && key === this.envKey && age >= 0 &&
        (reusable || (!moved && age < (local ? 6 : 3) && this.envSun.distanceToSquared(frame.sunDir) < 1e-4)))
      return;
    this.envClear = clearSky;
    this.envLight = frame.sun;
    this.envHaze = u.haze.value;
    this.envKey = key;
    this.envSun.copy(frame.sunDir);
    this.envTime = frame.time;
    this.envEye.copy(this.u.eye.value);
    this.probeOrigin.set(frame.lat,frame.lon,frame.alt);
    this.cubeCam.position.set(0,0,0);
    for (const camera of this.cubeCam.children) {
      camera.far = local ? Math.max(950,frame.alt*1.65) : 100;
      camera.updateProjectionMatrix();
    }
    // Spread the sky draws across the same six frames as the local scenery.
    if (local) {
      if (this.cubeCam.coordinateSystem !== this.r.coordinateSystem) {
        this.cubeCam.coordinateSystem = this.r.coordinateSystem;
        this.cubeCam.updateCoordinateSystem();
      }
      return this.captureFace(frame);
    }
    this.u.preview.value = true;
    const autoClear = this.r.autoClear;
    this.r.autoClear = true;
    this.cubeCam.update(this.r, this.envScene);
    this.u.preview.value = preview;
    this.r.autoClear = autoClear;
    this.filter();
  }
  probePosition(frame) {
    const p = this.probeOrigin;
    return frame.project(p.x,p.y,p.z,this.cubeCam.position);
  }
  captureFace(frame) {
    // Hold the probe at one geographic point while spreading the six world
    // draws over six frames. Only publish a completely filtered cube.
    this.probePosition(frame);
    this.cubeCam.updateMatrixWorld();
    const face = this.nextFace++;
    this.r.setRenderTarget(this.cube,face);
    this.r.clear();
    this.r.render(this.envScene,this.cubeCam.children[face]);
    const restore = frame.scenery?.simplify();
    try {
      this.r.render(frame.reflectScene,this.cubeCam.children[face]);
    } finally {
      restore?.();
    }
    this.r.setRenderTarget(null);
    if (this.nextFace < 6) return;
    this.nextFace = 0;
    this.filter();
  }
  // One stationary channel per flash. Return strokes reuse its branches and
  // produce a single thunder event even when the camera moves between pulses.
  updateLightning(frame, world) {
    const t = frame.time, wx = frame.wx;
    const cell = wx?.cells?.find(c => c.storm >= .05 && Math.hypot(c.x,c.z) < c.radius + 120000);
    const strength = cell?.storm ?? (wx?.cells ? 0 : wx?.storm ?? 0);
    if (!wx || t < this.lastClock) this.eventId = 0;
    this.thunder = null;
    if (strength < .05 || !wx || t < this.lastClock) {
      this.nextStrike = 0;
      this.strike = null;
    }
    this.lastClock = t;
    let flash = 0;
    if (strength >= .05 && wx) {
      if (!this.nextStrike) this.nextStrike = t + 2.2;
      if (t >= this.nextStrike) {
        const seed = ++this.eventId;
        const ground = seed === 1 || rand(seed,3) < .38;
        const angle = cell ? rand(seed,2)*2*Math.PI : frame.heading * RAD + (rand(seed,2)-.5)*(seed===1 ? .62 : 3.6);
        const reach = cell ? Math.sqrt(rand(seed,5))*Math.min(cell.radius*.45,5500) : 1400+rand(seed,5)*Math.min(6700,wx.visibility*570);
        const x = (cell?.x ?? 0) + Math.sin(angle)*reach;
        const z = (cell?.z ?? 0) - Math.cos(angle)*reach;
        const distance = Math.hypot(x,z);
        const lat = frame.lat - z/111195;
        const lon = frame.lon + x/(111195*Math.max(.08,Math.cos(frame.lat*RAD)));
        const terrain = world.ground(lat,lon);
        const base = cell?.base ?? wx.base;
        const depth = cell ? cell.top-cell.base : wx.thickness;
        const root = ground ? terrain-12 : base+depth*.2;
        const height = Math.max(200,base+depth*(ground ? .16 : .46)-root);
        this.strike = {lat,lon,root,height,time:t,echo:.08+rand(seed,4)*.07,repeat:rand(seed,7)};
        this.bolt.strike(seed,height,ground);
        this.thunder = {at:t,distance:Math.hypot(distance,frame.alt-clamp(frame.alt,root,root+height))};
        this.nextStrike = t + (3.8+rand(seed,9)*6)/Math.max(.2,strength);
      }
      const e = this.strike;
      if (e && t-e.time < .85) {
        frame.project(e.lat,e.lon,e.root,this.anchor);
        this.bolt.scene.position.copy(this.anchor);
        this.u.flashPos.value.copy(this.anchor).add(frame.drift);
        this.u.flashPos.value.y += e.height*.62;
        const age = t-e.time;
        const pulse = delay => age<delay ? 0 : Math.exp(-(age-delay)*24);
        flash = strength*Math.min(1,pulse(0)+(e.repeat>.22 ? .8*pulse(e.echo) : 0)+(e.repeat>.74 ? .52*pulse(e.echo+.105) : 0));
      }
    }
    this.bolt.update(flash);
    this.u.flash.value = flash;
  }
  // Fade from one cloud form to another. A change of mind runs the fade back; a
  // third form waits for the fade to finish. An infinite step is a cut.
  morph(kind, step) {
    const f = this.form, u = this.u;
    if (step === Infinity) Object.assign(f, { from: kind, to: kind, t: 1 });
    else if (kind !== f.to) {
      if (f.t >= 1) Object.assign(f, { from: f.to, to: kind, t: 0 });
      else if (kind === f.from) Object.assign(f, { from: f.to, to: kind, t: 1 - f.t });
    }
    f.t = Math.min(1, f.t + step);
    if (f.t >= 1) f.from = f.to;
    const k = f.from === f.to ? 0 : smoothstep(f.t, 0, 1);
    u.cloudForm.value.fromArray(forms[f.from]);
    u.cloudFormNext.value.fromArray(forms[f.to]);
    u.formBlend.value = k;
    u.profile.value.fromArray(profiles[f.from]);
    u.profileNext.value.fromArray(profiles[f.to]);
  }
  // The map carries its own share of two forms. Keep morph() in step with it, so
  // that it can take over where the map leaves off.
  followMap(sky) {
    const f = this.form, u = this.u, share = clamp(sky.share * sky.mix, 0, 1);
    Object.assign(f, share > .002 ? { from: sky.a, to: sky.b, t: .5 - Math.sin(Math.asin(1 - 2 * share) / 3) } :
      { from: sky.a, to: sky.a, t: 1 });
    u.cloudForm.value.fromArray(forms[sky.a]);
    u.cloudFormNext.value.fromArray(forms[sky.b]);
    u.formBlend.value = share;
    u.profile.value.fromArray(profiles[sky.a]);
    u.profileNext.value.fromArray(profiles[sky.b]);
    if (this.skyVersion === sky.version) return;
    this.skyVersion = sky.version;
    for (const [slot, data] of [['skyDeck', sky.deck], ['skyMore', sky.more]]) {
      if (u[slot].value.image.width !== sky.size) {
        u[slot].value.dispose();
        u[slot].value = skyTexture(sky.size);
      }
      u[slot].value.image.data.set(data);
      u[slot].value.needsUpdate = true;
    }
    u.skySpan.value = sky.span;
  }
  // Compare the floats the GPU actually sees. Only aerial perspective depends
  // on camera rotation and field of view. None of these tables use frame jitter.
  updateAtmosphereTables() {
    const { r, u, tableInputs: next, lastTableInputs: last } = this;
    u.sun.value.toArray(next, 0);
    next[3] = u.lightLevel.value;
    next[4] = u.haze.value;
    next[5] = u.shade.value;
    next[6] = u.base.value;
    next[7] = u.thickness.value;
    next[8] = u.eye.value.y;
    next[9] = u.cover.value;
    next[10] = u.midCover.value;
    next[11] = u.midBase.value;
    next[12] = u.midDepth.value;
    u.cityGlow.value.toArray(next, 13);
    u.orientation.value.toArray(next, 17);
    u.fov.value.toArray(next, 26);
    let first = 0;
    while (first < next.length && Object.is(next[first], last[first])) first++;
    // The sun creeps on with every frame, in level flight the height wanders by centimetres and
    // the weather by thousandths. The sky is the same until that adds up to something.
    if (first < 17) {
      let same = true;
      for (let i = first; i < 17 && same; i++)
        same = Math.abs(next[i] - last[i]) <= (i < 3 ? 1.5e-4 : Math.abs(last[i]) * (i < 13 ? .0008 : .004));
      if (same) {
        for (let i = first; i < 17; i++) next[i] = last[i];
        first = 17;
        while (first < next.length && Object.is(next[first], last[first])) first++;
      }
    }
    if (first === next.length) return;
    if (first < 8) {
      r.setRenderTarget(this.lut);
      r.render(this.lutPass, this.flat);
    }
    if (first < 17) {
      r.setRenderTarget(this.skyView);
      r.render(this.skyViewPass, this.flat);
    }
    r.setRenderTarget(this.aerial);
    r.render(this.apPass, this.flat);
    last.set(next);
  }
  // scenes are drawn in order into the land target with the world camera;
  // overlay is a [scene, camera] pair drawn over the composed image (the cockpit).
  draw(camera, scenes, frame, preview, overlay, scenery) {
    const { r, u, land, cloud, hdr } = this;
    const { width: outputWidth, height: outputHeight } = r.domElement;
    const w = frame.worldWidth, h = frame.worldHeight;
    // The temporal filter smooths the world's edges by itself. The cockpit is drawn over
    // its result, and still needs samples of its own.
    const steady = !preview && frame.temporal && this.temporal.supported;
    // Small pixels hide the difference between four samples and two, which take half the memory.
    const msaa = frame.multisampling && frame.profile.msaa ? (outputWidth * outputHeight > 5e6 ? 2 : 4) : 0, samples = steady ? 0 : msaa;
    for (const [t, n] of [[land, samples], [hdr, msaa]]) {
      if (t.samples === n) continue;
      t.dispose();
      t.samples = n;
    }
    land.setSize(w, h);
    this.composed.setSize(w, h);
    if (overlay) hdr.setSize(outputWidth, outputHeight);
    const cut = frame.trims?.clouds ?? 0; // by the frame-rate guard
    const factor = frame.profile.clouds * [1, .85, .7][cut];
    const cw = 2 * Math.ceil(w * factor / 2),
      ch = 2 * Math.ceil(h * factor / 2);
    cloud.setSize(cw / 2, ch / 2);
    const opticsScale = Math.min(.25, 480 / Math.max(w, h));
    this.optics.setSize(Math.ceil(w * opticsScale), Math.ceil(h * opticsScale));
    for (const t of this.history) t.setSize(cw, ch);
    // From the flight deck the world shows in the windows alone.
    const windows = (overlay && frame.windows) || null, sheet = windows?.open ?? this.plane;
    for (const pass of [this.sky, this.resolve, this.final]) pass.geometry = sheet;
    const f = Math.tan((camera.fov * Math.PI) / 360);
    camera.updateMatrixWorld();
    this.ou.heatCount.value = frame.heatCount || 0;
    if (frame.heatCount) {
      this.ou.aft.value.copy(frame.aft);
      this.ou.plumes.value = frame.plumes;
      this.ou.lift.value = frame.heatLift;
      for (let i=0;i<frame.heatCount;i++) {
        const jet = this.ou.jets.value[i], source = frame.nozzles[i];
        jet.set(source.x,source.y,source.z,1).applyMatrix4(camera.matrixWorldInverse);
        jet.w = source.w;
      }
    }
    u.fov.value.set(f * camera.aspect, f);
    u.texel.value.set(1 / w, 1 / h);
    u.orientation.value.setFromMatrix4(camera.matrixWorld);
    u.eye.value.copy(camera.position).add(frame.drift);
    const glow = u.cityGlow.value.set(0,0,0,0);
    if (!preview && frame.cityLight) {
      const p = frame.cityLight;
      glow.set(p.x-camera.position.x,p.y-camera.position.y,p.z-camera.position.z,p.w);
    }
    u.sun.value.copy(frame.sunDir);
    u.preview.value = preview;
    u.farZ.value = camera.far;
    u.clock.value = frame.time;
    u.lightLevel.value = frame.sun;
    u.clearing.value = frame.clearing || 0;
    u.steps.value = Math.round(frame.profile.steps * [1, .75, .55][cut]);
    const weather = CLOUDS[frame.weather] ? frame.weather : 'scattered';
    const wx = frame.wx;
    const c = wx ? continuousClouds(wx) : CLOUDS[weather];
    u.optics.value = preview ? 0 : clamp(Number.isFinite(wx?.optics) ? wx.optics : 1, 0, 1);
    u.backgroundRain.value = 1-Math.exp(-Math.max(0,wx?.backgroundRain ?? wx?.precip ?? 0)/8);
    // Approximate freezing level in the same world frame as the cloud decks.
    u.liquidTop.value = Number.isFinite(wx?.freezing) ? wx.freezing : wx && Number.isFinite(wx.actualTemp) ? u.eye.value.y+wx.actualTemp/.0065 : (wx?.temp ?? 15)/.0065;
    u.cover.value = c.cover;
    u.base.value = c.base;
    u.thickness.value = c.thickness;
    u.sigma.value = c.sigma;
    u.shade.value = c.shade;
    u.coverVar.value = c.vary;
    const dt = clamp(frame.time - this.weatherTime, 0, 1);
    const abrupt = preview || !wx || !this.hadWeather || frame.time<this.weatherTime;
    this.hadWeather = !!wx;
    const sky = preview ? null : wx?.sky;
    if (sky) this.followMap(sky);
    else this.morph(wx && forms[ambientKind(wx)] ? ambientKind(wx) : 0, abrupt ? Infinity : dt/(wx.morph || 20));
    if (!wx) u.profile.value.fromArray(c.profile);
    u.skyMix.value = sky ? sky.mix : 0;
    u.fogLevel.value = c.fog ?? 0;
    u.highCover.value = wx?.highCover ?? 0;
    u.midCover.value = clamp(wx?.midCover ?? 0,0,1);
    u.midBase.value = wx?.midBase ?? 4000;
    u.midDepth.value = Math.max(100,wx?.midDepth ?? 1000);
    u.deckMost.value = Math.max(c.cover, sky?.most ?? 0);
    u.midMost.value = Math.max(u.midCover.value, sky?.midMost ?? 0);
    u.highMost.value = Math.max(u.highCover.value, sky?.highMost ?? 0);
    // Between the uniform sky and the map a deck can lie anywhere between the two.
    u.deckReach.value.set(c.base, c.base + c.thickness);
    if (sky?.most > 0) {
      if (sky.mix === 1) u.deckReach.value.set(sky.low, sky.high);
      else u.deckReach.value.set(Math.min(c.base, sky.low), Math.max(c.base + c.thickness, sky.high));
    }
    u.haze.value = wx ? weatherHaze(wx) : HAZE[weather];
    this.weatherTime = frame.time;
    if (wx) {
      // A wind direction describes where it comes from. Advect the texture
      // coordinates upwind so the visible clouds move downwind.
      const angle = (wx.steerWind ?? wx.wind) * RAD, speed = (wx.steerSpeed ?? wx.windSpeed) * .514444;
      const x = Math.sin(angle) * speed, z = -Math.cos(angle) * speed;
      u.rainWind.value.set(x,z);
      this.weatherDrift.x += x * dt;
      this.weatherDrift.z += z * dt;
      u.windOffset.value.copy(this.weatherDrift);
    } else {
      u.windOffset.value.set(frame.time * 9, 0, frame.time * 3);
      u.rainWind.value.set(9,3);
    }
    const cells = wx?.cells ?? [];
    u.cellCount.value = Math.min(cells.length,12);
    const dx = frame.drift.x+u.windOffset.value.x, dz = frame.drift.z+u.windOffset.value.z;
    if (sky) u.skyOrigin.value.set(sky.x + dx, sky.z + dz);
    let precipBase = c.base, precipDepth = c.thickness, localRain = 0;
    for (let i=0;i<u.cellCount.value;i++) {
      const cell=cells[i];
      const radius=Math.max(100,cell.radius), base=Math.max(0,cell.base), top=Math.max(base+100,cell.top);
      u.cellFoot.value[i].set(cell.x+dx,cell.z+dz,radius,base);
      // Stable seed gives each cell a distinct cloud morphology even if the
      // nearest-first ordering of the uniforms changes during flight.
      let hash=0;
      for (const ch of String(cell.id)) hash=(Math.imul(hash,31)+ch.charCodeAt(0))|0;
      u.cellWeather.value[i].set(top,Math.max(0,cell.rain),clamp(cell.storm,0,1),rand(hash,2));
      const k=Math.max(0,1-(cell.x*cell.x+cell.z*cell.z)/(radius*radius));
      const local=cell.rain*k*k;
      if(local>localRain){localRain=local;precipBase=base;precipDepth=top-base;}
    }
    u.precipFade.value = 1-smoothstep(u.eye.value.y,precipBase+precipDepth*.25,precipBase+precipDepth*.8);
    if (frame.flow) {
      if (preview) u.scatter.value.set(0, 0, 0, 0);
      else u.scatter.value.set(frame.scatter.x, frame.scatter.y, frame.scatter.z, frame.mist || 0);
    } else u.scatter.value.set(0, 0, 0, 0);
    const precip = wx ? Math.max(0, wx.precip) : 0;
    const snow = wx ? clamp(wx.snow, 0, 1) : 0;
    u.rain.value = wx ? Math.sqrt(1 - Math.exp(-precip * (1 - snow) / 8)) : weather === 'storm' ? 1 : 0;
    u.snow.value = Math.sqrt(1 - Math.exp(-precip * snow / .8));

    if (frame.lat === undefined) u.moon.value.set(0, -1, 0);
    else {
      const utc = frame.utc ?? utcFromSun(frame.lat, frame.lon, frame.sunDir, frame.day);
      moonDirection(frame.lat, frame.lon, utc, u.moon.value, frame.day, frame.year);
      celestialMatrix(frame.lat, frame.lon, utc, u.celestial.value, frame.day, frame.year);
    }
    frame.scenery = scenery;
    frame.timer?.mark('reflections');
    this.updateAtmosphereTables();
    this.refreshEnvironment(frame, preview);
    // The first picture waits for the light of the sky. Without it every material would be
    // compiled for a scene without reflections first, and then again.
    if (!frame.lit) return frame.hold(true);
    this.temporal.begin(camera,frame,w,h,steady,outputWidth,outputHeight);
    u.jitterUV.value.copy(this.temporal.jitterUV);
    u.groundMSL.value=frame.groundMSL??0;
    u.surfaceQuality.value=frame.quality;
    u.surfaceWetness.value=frame.reflections ? (wx?.wetness??0)*(1-(wx?.surfaceSnow??0)) : 0;
    frame.timer?.mark('world');
    r.setClearColor(0, 0);
    r.setRenderTarget(land);
    r.clear();
    // The bundled r170 renderer honours deferResolve at the end of render().
    // Nothing samples land between these draws. Keep all MSAA samples until
    // the final scene, including lightning when it is present.
    const lightning = u.flash.value > .003;
    if (windows) r.render(windows.shut, this.flat);
    try {
      if (!preview) scenery.cullDetails(camera);
      for (let i = 0; i < scenes.length; i++) {
        land.deferResolve = samples > 0 && (lightning || i + 1 < scenes.length);
        r.render(scenes[i], camera);
      }
      land.deferResolve = false;
      if (lightning) r.render(this.bolt.scene,camera);
    } finally {
      land.deferResolve = false;
      if (!preview) scenery.restoreDetails();
    }
    // With much still missing this picture will not be shown. Everything in it has had its
    // turn, and the costly passes can wait.
    if (frame.settling && r.gate.refused) {
      if (overlay) {
        r.setRenderTarget(hdr);
        r.render(overlay[0], overlay[1]);
      }
      this.temporal.skip();
      return frame.hold(true);
    }
    // Restart the cloud history after a cut: new size, weather or a jump.
    // In flight the conditions change continuously, whatever they are called.
    const key = `${cw}x${ch}${preview}${preview || !wx ? frame.weather : ''}${frame.quality}`;
    const old = this.historyWeather;
    const weatherCut = wx && old && (Math.abs(c.cover-old.cover) > .12 || Math.abs(c.base-old.base) > 250 ||
      Math.abs(c.thickness-old.thickness) > 450 || Math.abs(c.sigma-old.sigma) > .012);
    const cellKey = cells.slice(0,12).map(c=>c.id).sort().join(',');
    const regionalCut = cellKey !== this.cellKey || Math.abs(u.midCover.value-(this.lastMidCover ?? 0))>.12;
    const sunlightCut = preview && this.lastSun.distanceToSquared(frame.sunDir) > 1e-4;
    const reset = frame.viewIndex !== this.lastView || key !== this.historyKey || weatherCut || regionalCut || sunlightCut || this.lastEye.distanceTo(u.eye.value) > 1500 || this.frames === 0;
    this.lastView = frame.viewIndex;
    this.cellKey = cellKey;
    this.lastMidCover = u.midCover.value;
    this.historyWeather = c;
    this.historyKey = key;
    u.cloudMotion.value.subVectors(u.eye.value, this.lastEye).add(u.windOffset.value).sub(this.lastWind);
    this.lastWind.copy(u.windOffset.value);
    this.lastEye.copy(u.eye.value);
    this.lastSun.copy(frame.sunDir);
    frame.timer?.mark('clouds');
    const ceilings = cells.map(c => c.top), floors = cells.map(c => c.base);
    this.cloudLight.update({
      dt: frame.dt ?? .016,
      key: weatherCut || regionalCut ? `cut${this.frames}` : this.cloudLight.maps[0].key || 'first',
      low: Math.max(0, Math.min(u.deckReach.value.x, u.midMost.value > .001 ? u.midBase.value : 1e6, ...floors)),
      high: Math.max(u.deckReach.value.y, u.midMost.value > .001 ? u.midBase.value + u.midDepth.value : 0, ...ceilings),
      plane: u.groundMSL.value,
      active: !preview && u.sun.value.y > .02 && (u.deckMost.value > 0 || u.midMost.value > 0 || u.cellCount.value > 0),
    });
    const quarter = this.frames % 4;
    u.fullTexel.value.set(1 / cw, 1 / ch);
    u.cloudShift.value.set((quarter % 2 ? .5 : -.5) / cw, (quarter === 1 || quarter === 2 ? .5 : -.5) / ch);
    u.opticsTurn.value = this.frames * .618034 % 1;
    u.frameIndex.value = (this.frames++ >> 2) % 4096;
    r.setRenderTarget(cloud);
    r.clear();
    r.render(this.sky, this.flat);
    const [previous, next] = this.frames % 2 ? this.history : [this.history[1], this.history[0]];
    u.history.value = previous.texture;
    this.cloudAge = reset || u.flash.value>.04 || this.previousFlash>.04
      ? 1 : Math.min(32, this.cloudAge + 1);
    u.cloudAge.value = this.cloudAge;
    this.previousFlash = u.flash.value;
    u.rawTexel.value.set(2 / cw, 2 / ch);
    r.setRenderTarget(next);
    r.render(this.resolve, this.flat);
    u.cloudTex.value = next.texture;
    if(u.optics.value>0 && u.sun.value.y>.015){
      r.setRenderTarget(this.optics);
      r.render(this.opticsPass, this.flat);
    }
    u.prevOrientation.value.copy(u.orientation.value);
    u.prevFov.value.copy(u.fov.value);
    u.prevJitter.value.copy(u.jitterUV.value);
    frame.timer?.mark('compose');
    r.setRenderTarget(this.composed);
    r.render(this.final, this.flat);
    if (frame.veils) this.drawVeils(frame.veils, camera, frame.away, preview);
    const stable=this.temporal.resolve(camera,frame,this.composed,land.depthTexture,u.flash.value,windows?.open);
    let picture = stable === this.composed.texture ? this.composed : this.temporal.sharp;
    const pw = picture.width, ph = picture.height;
    pictureSize.value.set(pw, ph);
    frame.timer?.mark('finish');
    r.setRenderTarget(picture);
    // Blend translucent trails over the resolved sky without replacing terrain depth.
    if (!preview) {
      const fall = u.precipFade.value;
      this.precipitation.update(camera, frame, u.rain.value * fall, u.snow.value * fall, frame.dt ?? .016, ph);
      r.render(this.vapour, camera);
    }
    if (overlay) {
      const glass = overlay[2];
      if (glass?.active) {
        this.behind.setSize(Math.ceil(pw / 2), Math.ceil(ph / 2));
        this.copy.material.uniforms.src.value = picture.texture;
        r.setRenderTarget(this.behind);
        r.render(this.copy, this.flat);
        glass.uniforms.world.value = this.behind.texture;
        glass.uniforms.uPixels.value.set(outputWidth, outputHeight);
      }
      // The world goes down as the first thing in the cockpit's own pass, so the
      // multisampled target is filled and resolved once.
      this.resolvedCopy.material.uniforms.src.value = picture.texture;
      if (this.resolvedCopy.parent !== overlay[0]) overlay[0].add(this.resolvedCopy);
      r.setRenderTarget(hdr);
      r.clear();
      r.render(overlay[0], overlay[1]);
      picture = hdr;
    }
    if (frame.hold()) {
      this.temporal.skip();
      return;
    }
    // Adapt to the composed image. A lightning flash shouldn't cause the
    // entire scene to go dark on the following frame.
    const mu=this.mu, light=this.meterSun.copy(frame.sunDir).transformDirection(camera.matrixWorldInverse);
    mu.solarUV.value.set(.5-.5*light.x/(light.z*f*camera.aspect),.5-.5*light.y/(light.z*f));
    mu.solarPower.value=light.z<-.01 && !preview && frame.quality>0 ? (1-frame.sunDim)*clamp(frame.sunDir.y*18,0,1) : 0;
    mu.daylight.value=frame.sun;
    mu.source.value=this.ou.hdr.value=picture.texture;
    mu.previous.value=this.meters[0].texture;
    mu.automatic.value=frame.adaptiveExposure && !preview;
    mu.resetMeter.value=this.meterPreview!==preview;
    this.meterPreview=preview;
    mu.adaptationDelta.value=u.flash.value>.02 ? 0 : Math.min(.15,frame.dt??.016);
    r.setRenderTarget(this.meters[1]);
    r.render(this.meterPass,this.flat);
    this.meters.reverse();
    this.ou.meter.value=this.meters[0].texture;
    const bloom = frame.bloom && frame.quality > 0;
    if (bloom) this.bloom(picture.texture, picture.width, picture.height);
    this.ou.strength.value = bloom ? 0.045 : 0;
    r.setRenderTarget(null);
    r.clear();
    r.gate.freely(() => r.render(this.out, this.flat));
  }
  // What one can see through on the aircraft, over everything that is behind it.
  drawVeils(scene, camera, away, preview) {
    const { u } = this, haze = u.haze.value,
      // Dense haze lies in a shallow layer, as in the shaders.
      depth = 1250 - 830 * T.MathUtils.smoothstep(haze * 1000, .15, .9),
      thickness = haze * away * Math.exp(-Math.max(0, camera.position.y) / depth);
    pictureSize.value.set(this.composed.width, this.composed.height);
    veils.landDepth.value = this.land.depthTexture;
    veils.uThrough.value = Math.exp(-(preview ? Math.min(.65, thickness) : thickness));
    camera.layers.set(VEIL);
    scene.matrixWorldAutoUpdate = false; // nothing has moved since the last draw
    try {
      this.r.render(scene, camera);
    } finally {
      scene.matrixWorldAutoUpdate = true;
      camera.layers.set(0);
    }
  }
  bloom(src, w, h) {
    const { r, bu, chain } = this;
    let sw = w,
      sh = h;
    for (let i = 0; i < LEVELS; i++) {
      bu.src.value = src;
      bu.texel.value.set(1 / sw, 1 / sh);
      bu.first.value = i === 0;
      sw = Math.max(1, sw >> 1);
      sh = Math.max(1, sh >> 1);
      chain[i].setSize(sw, sh);
      r.setRenderTarget(chain[i]);
      r.render(this.down, this.flat);
      src = chain[i].texture;
    }
    for (let i = LEVELS - 1; i > 0; i--) {
      bu.src.value = chain[i].texture;
      bu.texel.value.set(1 / chain[i].width, 1 / chain[i].height);
      r.setRenderTarget(chain[i - 1]);
      r.render(this.up, this.flat);
    }
  }
}
