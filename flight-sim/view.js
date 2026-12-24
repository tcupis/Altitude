import * as T from 'three';
import { detectGraphicsQuality, graphicsInfo, profiles } from './graphics.js';
import { GpuTimer } from './gpu-timer.js';
import { Ocean, NearSea } from './ocean.js';
import { NearTrees } from './near-trees.js';
import { terrainMaterial, terrainUniforms } from './terrain-material.js';
import { Atmosphere } from './atmosphere.js';
import { sunDirection, sunlight } from './celestial.js';
import { NEAR, FAR, createRenderer } from './depth.js';
import { createAircraft } from './aircraft.js';
import { Heathrow, paving } from './airport.js';
import { updateLamps } from './airfield-lights.js';
import { World } from './world.js';
import { DEG, clamp, projector, offset, leg, cities } from './navigation.js';
import { Landmarks } from './landmarks.js';
import { loadModel } from './models.js';
import { VEIL } from './airframe.js';
import { Contrails } from './contrails.js';
import { WorldShadows, shadowTarget } from './shadows.js';
import { C172_EYE, fitCessna } from './cockpit-c172.js';
import { F16_EYE, fitFighter } from './cockpit-f16.js';
import { by } from './kinds.js';
import { canvases, easel, finished, packing, repaint } from './pictures.js';
import { PAUSE } from './losses.js';
import { Recovery } from './recovery.js';

// The captain's eyes, 7.2 m above the ground and just behind the model's windscreen.
const A380_EYE = [-0.55, -2.3, -33.2];
import { Windscreen } from './windscreen.js';
import { Spray } from './spray.js';
import { Wreckage } from './wreckage.js';
import { solarHour } from './cabin.js';

// Nozzle centres in aircraft metres after the imported model's scale and offset.
const outlets = [[-25.73,-5.68,2.42],[-14.85,-6.74,-5.24],
  [14.85,-6.74,-5.24],[25.73,-5.68,2.42],[0,-.92,33.9]];
const V = (...args) => new T.Vector3(...args);
const MOVING_SHADOW = 1 / 25; // seconds between drawings of the aircraft's shadow while a part of it moves
const LONGEST_HOLD = 8000; // milliseconds that a picture may stand still for missing parts
function shadowMap(type) {
  const jet = type === 'a380';
  const ctx = easel(512, 512);
  ctx.translate(256, 256);
  ctx.scale(5.9, 5.9);
  ctx.fillStyle = 'white';
  ctx.shadowColor = '#fff';
  ctx.shadowBlur = 8;
  ctx.filter = 'blur(9px)';
  if (type === 'f16') {
    ctx.filter = 'blur(20px)';
    // Metres times five: nose at the top, wing, tailplanes.
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (const p of [[0, -41], [2.6, -30], [3.7, -15], [6.9, -8], [22.9, 5.6], [25, -2], [25, 12], [6.9, 11.2], [5.2, 17], [13.9, 24.5], [13.9, 29], [2.5, 28], [0, 28]]) ctx.lineTo(p[0] * side, p[1]);
      ctx.fill();
    }
    return finished(new T.CanvasTexture(ctx.canvas));
  }
  ctx.beginPath();
  ctx.ellipse(0, 0, jet ? 3.9 : 4.6, jet ? 36 : 31, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.beginPath();
    for (const p of jet
      ? [
          [2, -10],
          [39.8, 16],
          [39.8, 21],
          [3, 13],
        ]
      : [
          [1, -12],
          [39, -12],
          [39, -4],
          [2, -2],
        ])
      ctx.lineTo(...p);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 24);
    ctx.lineTo(14, 32);
    ctx.lineTo(14, 36);
    ctx.lineTo(0, 33);
    ctx.fill();
    if (jet)
      for (const [x, z] of [
        [11, -7],
        [24, 2],
      ])
        ctx.fillRect(x - 1.9, z - 3, 3.8, 8);
    ctx.restore();
  }
  return finished(new T.CanvasTexture(ctx.canvas));
}
export const views = ['Chase', 'Cockpit', 'Wing', 'Fly-by', 'Orbit'];
// ambient scales the hemisphere fill: scenes lit by the sky environment map need less.
function lit(ambient = 1) {
  const scene = new T.Scene(),
    sky = new T.HemisphereLight(0xe6f3ff, 0xb7bec9, 1.8),
    sun = new T.DirectionalLight(0xfff2df, 2.25);
  scene.add(sky, sun, sun.target);
  for (const light of [sky, sun]) light.layers.enable(VEIL);
  scene.sun = sun;
  scene.sky = sky;
  scene.light = (f) => {
    sun.position.copy(f.sunDir).add(sun.target.position);
    sky.intensity = (0.23 + f.sun * 1.62) * ambient * (1 + f.sunDim * 0.45);
    sun.intensity = f.sun * 2.13 * (1 - f.sunDim);
  };
  return scene;
}

export class View {
  constructor(canvas, settings) {
    this.canvas = canvas;
    // Measured before three.js sets the context up its own way.
    const r = (this.r = createRenderer(canvas, (gl) => {
      this.card = graphicsInfo(gl);
      this.detectedQuality = detectGraphicsQuality(gl);
    }));
    this.recovery = new Recovery(r.getContext());
    r.autoClear = false;
    r.info.autoReset = false;
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFSoftShadowMap;
    packing.on = r.extensions.has('EXT_texture_compression_bptc');
    canvases.blank = () => (this.stale = true); // a paused game shows its displays again
    this.timer = new GpuTimer(r.getContext());
    this.atmos = new Atmosphere(r);
    this.camera = new T.PerspectiveCamera(52, 1, NEAR, FAR);
    this.deckCam = new T.PerspectiveCamera(65, 1, 0.012, 20);
    this.scene = lit();
    this.contrails = new Contrails(this.atmos.vapour, this.atmos.land.depthTexture);
    this.nozzles = outlets.map(() => new T.Vector4());
    this.plumes = outlets.map(() => new T.Vector4());
    this.crosswind = new T.Vector3();
    this.engines = this.nozzles.slice(0,4);
    this.aft = new T.Vector3();
    this.source = new T.Vector3();
    this.landingBeam = new T.SpotLight(0xfff5df,0,420,.27,.68,2);
    this.scene.add(this.landingBeam,this.landingBeam.target);
    this.model = lit(.32);
    this.model.environmentIntensity = 1.32;
    this.deck = lit(0.6);
    // The aircraft's shadow map is drawn first when needed, so the
    // ground can use it. This camera sees nothing: only the shadow pass runs.
    this.blind = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 1);
    this.blind.position.y = -1e6;
    this.speck = new T.WebGLRenderTarget(1, 1);
    this.model.sun.shadow.autoUpdate = false;
    this.shadowKept = { aim: new T.Vector3(), matrix: new T.Matrix4(), pose: [], radius: 0, age: 0, moving: 0 };
    this.sunOnPlane = new T.Vector3();
    this.turnBack = new T.Quaternion();
    this.planeBack = new T.Matrix4();
    // The belly beacon washes the ground below with red.
    this.wash = new T.PointLight(0xff2a14, 0, 70, 2);
    this.scene.add(this.wash);
    this.windscreen = new Windscreen();
    this.spark = new T.Vector3();
    this.flow = new T.Vector3();
    this.starboard = new T.Vector3();
    this.outside = { rain: 0, thunder: null, heavy: 0, hail: 0, slush: 0 };
    this.spray = new Spray(this.atmos.vapour, this.atmos.land.depthTexture);
    this.wreckage = new Wreckage(this.model, this.atmos.vapour, this.atmos.land.depthTexture);
    this.sunDeck = new T.Vector3();
    this.cityCentre = new T.Vector3();
    this.cityLight = new T.Vector4();
    this.moving = new T.Vector3();
    this.air = new T.Vector3();
    this.daylight = new T.Color();
    this.environmentSun = new T.Color();
    this.lastLocation = null;
    this.offset = V();
    this.scale = 1; // lowered by the frame-rate guard in main.js
    this.output = 1; // and so is the finished picture, where that is what costs most
    this.showcase = 0;
    this.yaw = 0;
    this.tilt = 0;
    this.zoom = 1;
    this.index = 0;
    this.hit = new T.Raycaster();
    this.pointer = new T.Vector2();
    this.frame = { time: 0, drift: V(), sunDir: V(), weather: 'scattered', sunDim: 0, hold: (now) => this.hold(now) };
    this.settleFor = this.settleBy = this.heldSince = this.drawnAt = 0;
    this.seenAt = Date.now(); // by the clock on the wall, which goes on while a computer sleeps
    this.planes = {};
    this.applyGraphics(settings);
    // Dragging a window's edge would have every picture made anew at each step, faster than
    // the graphics card gives the old ones back. The browser stretches the last one meanwhile.
    let settled;
    window.addEventListener('resize', () => {
      clearTimeout(settled);
      settled = setTimeout(() => this.resize(), 160);
    });
    canvas.addEventListener('webglcontextlost', () => {
      this.lost = true;
      this.returning = false;
      this.recovery.lost();
      this.onLost?.();
    });
    // three.js uploads textures and shapes again by itself. Pictures that were drawn on
    // the GPU are gone, and whatever keeps one has to draw it afresh.
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.returning = true;
      this.recovery.back();
      this.settle(10000);
      this.timer.restored();
      this.atmos.restored();
      this.worldShadows?.restored();
      this.shadowKept.stale = true;
      this.ocean?.restored();
      this.nearSea?.restored();
      this.windscreen.restored();
      repaint();
    });
  }
  initWorld() {
    if (this.world) return;
    this.world = new World(this.scene, this.r.extensions.has('WEBGL_compressed_texture_s3tc') && this.r.extensions.has('WEBGL_compressed_texture_s3tc_srgb'));
    this.nearTrees = new NearTrees(this.scene);
    this.worldShadows = new WorldShadows(this.scene);
    // Low sun reddens the ground as it does the clouds, and shade turns blue.
    this.scene.light = (f) => {
      const direct = sunlight(f.sunDir, 0.00003, this.daylight),
        peak = Math.max(direct.r, direct.g, direct.b, 1e-4),
        power = clamp(peak / 0.7, 0, 1);
      this.scene.sun.color.copy(direct).multiplyScalar(1 / peak);
      this.scene.sun.intensity = f.sun * 3.5 * power * (1 - f.sunDim);
      this.scene.sky.intensity = (0.1 + f.sun * 1.28) * (1 + f.sunDim * 0.9);
      this.scene.sky.color.setRGB(0.80, 0.90, 1.06);
    };
    // Hide the uncovered polar caps beyond the limit of Web Mercator tiles.
    const pole = new T.Mesh(
      new T.SphereGeometry(6370950, 384, 256),
      new T.MeshLambertMaterial({ color: 0xc9e0ed }),
    );
    pole.position.y = -6371000;
    pole.name = 'Polar fallback';
    this.polar = pole;
    this.scene.add(pole);
    this.airport = new Heathrow(this.scene);
    this.landmarks = new Landmarks(this.scene, this.world);
    this.shadows = { a380: shadowMap('a380'), c172: shadowMap('c172'), f16: shadowMap('f16') };
    this.shadow = new T.Mesh(
      new T.PlaneGeometry(1, 1),
      new T.MeshBasicMaterial({
        color: 0x0a1520,
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
      }),
    );
    this.shadow.material.map = this.shadows[this.type];
    this.shadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.shadow);
  }
  applyGraphics(settings) {
    const profile = profiles.find(p => p.id === settings.graphicsMode) ?? this.detectedQuality;
    this.frame.profile = profile;
    this.frame.quality = profile.quality;
    this.resolution = settings.resolution / 100;
    this.resize();
  }
  resize() {
    this.stale = true;
    const { ratio: limit, pixels } = this.frame.profile;
    const ratio = Math.min(devicePixelRatio, limit, Math.sqrt(pixels / (innerWidth * innerHeight))) * this.resolution * this.output;
    // The finished picture, with cockpit and instruments, always has the full resolution.
    // Only the world behind it is drawn smaller and rebuilt.
    this.r.setDrawingBufferSize(innerWidth, innerHeight, ratio);
    for (const c of [this.camera, this.deckCam]) {
      c.aspect = innerWidth / innerHeight;
      c.updateProjectionMatrix();
    }
  }
  // The value for the aircraft on show: airliner, light aircraft or fighter.
  of(airliner, light, fighter) {
    return by(this.type, airliner, light, fighter);
  }
  get jet() {
    return this.type === 'a380';
  }
  aircraft(type) {
    if (this.active) {
      this.model.remove(this.active.exterior);
      this.deck.remove(this.active.cockpit);
    }
    this.type = type;
    this.active = this.planes[type] ??= createAircraft(type);
    this.model.add(this.active.exterior);
    this.deck.add(this.active.cockpit);
    this.showcase = 0;
    return this.importModel(this.active, type);
  }
  // Gives back the graphics memory of the aircraft that stay behind. Their shapes and pictures
  // are kept, and uploaded again when somebody picks them.
  unload() {
    for (const plane of Object.values(this.planes)) {
      if (plane === this.active) continue;
      const pictures = new Set();
      for (const part of [plane.exterior, plane.cockpit]) {
        part.traverse((o) => {
          o.geometry?.dispose();
          if (o.isInstancedMesh) o.dispose();
          if (o.shadow?.map) {
            o.shadow.map.dispose();
            o.shadow.map = null;
          }
          for (const m of [o.material ?? []].flat()) for (const v of Object.values(m)) if (v?.isTexture && !v.isRenderTargetTexture) pictures.add(v);
        });
      }
      for (const t of pictures) t.dispose();
    }
  }
  // Keep a single load promise per aircraft, including when switching types
  // during loading. A failed load can be retried by selecting the type again.
  importModel(active, type) {
    if (!active.modelReady) {
      active.modelReady = loadModel(type)
        .then((m) => {
          try {
            if (type !== 'a380') {
              const fitted = type === 'c172' ? fitCessna(m.root, [], m.uniforms) : fitFighter(m.root, m.uniforms);
              active.fit(fitted);
              active.fitted = fitted;
            }
            active.exterior.add(m.root);
            active.imported = m;
            this.settle(4000);
            return m;
          } catch (error) {
            m.dispose();
            throw error;
          }
        })
        .catch((error) => {
          active.modelReady = null;
          throw error;
        });
    }
    return active.modelReady;
  }
  pick(x, y) {
    if (this.index !== 1) return;
    this.pointer.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
    this.hit.setFromCamera(this.pointer, this.deckCam);
    // The fitted Cessna deck lists its switches; testing every cabin panel is slow.
    const targets = this.active.fitted?.targets;
    const hits = targets ? this.hit.intersectObjects(targets, false) : this.hit.intersectObjects(this.active.cockpit.children, true);
    for (const { object } of hits) {
      for (let o = object; o; o = o.parent) if (o.userData.action) return o.userData.action;
    }
  }
  // Something large is about to appear. Until all of it can be drawn the last picture stays,
  // for ms at most.
  settle(ms) {
    this.settleFor = Math.max(this.settleFor, ms);
    this.stale = true;
  }
  // What the graphics card was asked for when the browser took it away (losses.js).
  figures() {
    const { frame: f, canvas, world, timer } = this, { info, gate, memory } = this.r;
    return {
      card: this.card.name,
      profile: f.profile.label,
      size: [canvas.width, canvas.height],
      world: [f.worldWidth, f.worldHeight],
      scale: this.scale,
      output: this.output,
      memory: memory.before,
      programs: info.programs.length,
      latest: gate.latest && Math.round(performance.now() - gate.latest),
      aircraft: this.type,
      tiles: world?.tiles.size,
      reach: world?.thrift,
      gpu: timer.reading && +timer.reading.total.toFixed(1),
      idle: Date.now() - this.seenAt,
      awake: this.wokeAt && Date.now() - this.wokeAt,
      loading: this.holding,
      hidden: document.hidden,
    };
  }
  // Whether to leave the last picture up instead of showing one with holes in it. Later on
  // only the absence of something that has been on show counts: new things may appear bit by bit.
  hold(empty = false) {
    const { gate } = this.r, now = performance.now();
    if (empty || (now < this.settleBy ? gate.refused : gate.missing)) {
      this.heldSince ||= now;
      this.holding = empty || now - this.heldSince < LONGEST_HOLD;
    } else {
      this.holding = false;
      this.heldSince = 0;
      if (!gate.refused) this.settleBy = 0;
    }
    return this.holding;
  }
  switchView(index) {
    if (this.world) this.settle(2500);
    this.index = index;
    this.yaw = this.tilt = 0;
    // Rest the eyes a little lower in the Cessna, taking in the panel and the runway.
    if (index === 1) this.tilt = this.of(-0.22, -0.2, -0.16);
    this.zoom = 1;
    this.fly = null;
  }
  render(s, dt, preview, nav, settings) {
    const f = this.frame,
      c = this.camera,
      jet = this.jet,
      plane = this.active.exterior;
    const { gate } = this.r;
    this.r.info.reset();
    gate.begin();
    this.stale = false;
    if (Date.now() - this.seenAt > PAUSE) this.wokeAt = Date.now();
    this.seenAt = Date.now();
    if (!this.atmos.prepare()) {
      this.stale = this.holding = true;
      return;
    }
    this.drawnAt = performance.now();
    if (this.settleFor) {
      this.settleBy = Math.max(this.settleBy, this.drawnAt + this.settleFor);
      this.settleFor = 0;
    }
    this.timer.begin();
    this.timer.mark('shadows');
    f.time += dt;
    Object.assign(f, {
      viewIndex: preview ? -1 : this.index,
      scale: this.scale,
      shadows: settings.shadows,
      bloom: settings.bloom,
      multisampling: settings.multisampling,
      imagery: settings.imagery ?? 'enhanced',
      temporal: settings.temporal !== false,
      reflections: f.quality > 0 && settings.reflections !== false,
      adaptiveExposure: settings.adaptiveExposure !== false,
      timer: this.timer,
      trims: this.trims,
      dt,
      lat: s.lat,
      lon: s.lon,
      alt: s.alt,
      heading: s.heading,
      project: projector(s.lat, s.lon),
      wx: settings.wx,
      day: settings.day,
      year: settings.year,
      utc: settings.utc ?? (settings.hour + f.time / 3600),
      weather: settings.wx?.weather ?? settings.weather,
      wind: settings.wx?.wind ?? settings.wind,
      windSpeed: settings.wx?.windSpeed ?? settings.windSpeed,
    });
    // Without the temporal filter the world is only stretched, so start from more pixels.
    const steady = f.temporal && this.atmos.temporal.supported,
      share = this.scale * (preview ? 1 : steady ? f.profile.render : Math.min(1, f.profile.render + 0.12)),
      { width, height } = this.r.domElement;
    f.worldWidth = Math.max(1, Math.round(width * share));
    f.worldHeight = Math.max(1, Math.round(height * share));
    f.pictureHeight = !preview && steady ? height : f.worldHeight;
    if (preview) {
      f.groundMSL = settings.previewGround ?? 0;
      f.drift.set(0, 0, 0);
    }
    sunDirection(s.lat, s.lon, f.utc, f.sunDir, settings.day);
    f.sun = clamp((f.sunDir.y + 0.09) * 2.7, 0.025, 1);
    // Thick cloud diffuses the sun: less direct light, more sky fill.
    const cover = f.wx?.cover ?? .4;
    const wx = f.wx;
    const ceiling = wx ? wx.base + wx.thickness : 2900;
    const low = .76 * clamp((cover-.42)/.53,0,1) * clamp((ceiling-s.alt)/450,0,1);
    const mid = wx ? .55 * wx.midCover ** 2 * clamp((wx.midBase+wx.midDepth-s.alt)/400,0,1) : 0;
    const high = (wx?.highCover ?? 0)*.16*clamp((9700-s.alt)/600,0,1);
    const local = wx ? Math.max(wx.cellCover,wx.storm*clamp((wx.rainTop-s.alt)/500,0,1)) : 0;
    const shade = 1-(1-low)*(1-mid)*(1-high)*(1-.84*local);
    f.sunDim = preview ? shade : f.sunDim+(shade-f.sunDim)*(1-Math.exp(-dt*3.2));
    this.model.sun.target.position.set(0, s.alt, 0);
    this.model.light(f);
    this.scene.light(f);
    this.deck.light(f);
    // Warm direct light and cooler diffuse sky converge in dense cloud.
    // Use the same solar extinction as the atmosphere at aircraft altitude.
    const direct = sunlight(f.sunDir, .00003, this.environmentSun, s.alt);
    const peak = Math.max(.0001,direct.r,direct.g,direct.b);
    direct.multiplyScalar(1/peak);
    const diffuse = f.sunDim, sunPower = clamp(peak/.78,0,1);
    for (const scene of [this.model,this.deck]) {
      scene.sun.color.copy(direct);
      scene.sun.intensity *= sunPower*(scene===this.model ? 1.52 : 1.06);
      // The A380 and F-16 flight decks have their own sun, which their walls and pillars shade.
      if (scene===this.deck && this.type !== 'c172') scene.sun.intensity = 0;
      scene.sky.color.setRGB(.64+.28*diffuse,.79+.15*diffuse,1);
      scene.sky.groundColor.setRGB(.36+.13*diffuse,.35+.13*diffuse,.29+.18*diffuse);
      scene.sky.intensity *= 1+diffuse*.43;
    }
    this.model.environmentIntensity = 1.29 + .14*diffuse;
    if (this.active.fitted) this.active.fitted.deck.userData.daylight = clamp((f.sun - 0.05) * 1.6, 0, 1);
    const env = this.atmos.environment;
    f.lit = Boolean(env);
    f.settling = this.drawnAt < this.settleBy;
    // Reuse the last completed, filtered probe. The live cube being drawn
    // during scenery capture is a separate render target.
    f.waterEnvironment = !preview && f.reflections && f.quality > 0 ? env : null;
    this.model.environment = this.deck.environment = this.scene.environment = env;
    this.r.toneMappingExposure = .94 + (1 - f.sun) * .5;
    this.active.update(s, dt);
    // Heathrow's paving is drawn a little above the ground that wheels roll on. Stand on it.
    const paved = preview ? 0 : paving(s);
    plane.position.set(0, s.alt + paved * clamp((85 - s.alt) / 40, 0, 1), 0);
    plane.rotation.set(s.pitch * DEG, -s.heading * DEG, -s.roll * DEG, 'YXZ');
    this.atmos.updateLightning(f, preview ? { ground: () => f.groundMSL } : this.world);
    this.surroundings(s, dt, f, preview, nav, settings, paved);
    const beam = this.landingBeam;
    beam.intensity = !preview && s.electrical && s.landingLights && s.gear > .85 ? this.of(28000, 8000, 14000) * (1 - .93 * clamp(f.sun,0,1)) : 0;
    beam.position.set(0,this.of(-5,-.3,-1),this.of(-23,-3,-3.9)).applyQuaternion(plane.quaternion).add(plane.position);
    f.lamp = beam;
    beam.target.position.set(0,-.105,-1).applyQuaternion(plane.quaternion).add(beam.position);
    let show = true;
    if (preview) {
      const narrow = matchMedia('(max-aspect-ratio:9/10)').matches;
      const setup = document.getElementById('setup').getBoundingClientRect();
      const fraction = narrow ? 0.5 : (setup.left / innerWidth) * this.of(0.47, 0.52, 0.55);
      c.fov = 37;
      c.position.set(0, s.alt, 0);
      c.rotation.set(-0.107, 0, 0);
      const size = this.of(65, 10.2, 14),
        span = narrow ? 0.77 : Math.min(0.61, (setup.left / innerWidth) * 0.765);
      const dist = size / (2 * c.aspect * Math.tan(c.fov * DEG * 0.5) * span);
      const half = dist * Math.tan(c.fov * DEG * 0.5);
      plane.position
        .set(
          (fraction * 2 - 1) * half * c.aspect,
          ((narrow ? 0.5 : 0.127) + 0.012 * Math.sin(f.time * 0.8)) * half,
          -dist,
        )
        .applyQuaternion(c.quaternion)
        .add(c.position);
      plane.rotation.set(0.035, 0.0, 0.0);
      plane.rotation.set(
        0.122,
        this.of(2.985, 2.45, 2.42) + this.showcase + 0.03 * Math.sin(f.time * 0.3),
        this.of(-0.225, 0.19, 0.2),
        'YXZ',
      );
      this.lastLocation = null;
    } else {
      // Reproject the actual flown path, including crosswind and sideslip.
      if (this.lastLocation) {
        const delta=f.project(this.lastLocation.lat,this.lastLocation.lon,0,this.offset);
        if (delta.lengthSq()<1500**2) {
          f.drift.x-=delta.x;
          f.drift.z-=delta.z;
        } else f.drift.set(0,0,0);
      } else this.lastLocation={};
      this.lastLocation.lat=s.lat;
      this.lastLocation.lon=s.lon;
      this.polar.visible = Math.abs(s.lat) > 83;
      const { textures, buffers } = this.r.memory;
      f.room = 1 - (textures + buffers) / (f.profile.memory * 2 ** 20);
      this.world.update(f, dt);
      this.airport.root.visible = Math.abs(s.lat - 51.47) < 0.43 && Math.abs(s.lon + 0.46) < 0.75;
      if (this.airport.root.visible) this.airport.update(f, dt);
      this.landmarks.update(f, dt);
      nav.attach(this.atmos.vapour);
      nav.update(f, this.world);
      if (nav.fields.changed || this.airport.changed) {
        nav.fields.changed = this.airport.changed = false;
        this.world.changed = true; // new shapes cast shadows
      }
      const ground = nav.ground(s, this.world) + paved,
        agl = plane.position.y - ground;
      f.groundMSL = ground;
      if (this.nearTrees.update(f, ground, this.world, this.world.changed)) this.world.changed = true;
      // Drawn by a camera that sees nothing, apart from the picture that uses them.
      if (this.worldShadows.update(f, ground, this.world.changed, dt, (on) => this.world.castScenery(on))) {
        const { refused } = gate;
        this.r.setRenderTarget(this.speck);
        this.r.render(this.scene, this.blind);
        this.r.setRenderTarget(null);
        if (gate.refused > refused) this.worldShadows.redraw();
      }
      this.world.changed = false;
      // Skylight is also blocked right under the aircraft, in any weather.
      const gap = Math.max(0, agl - this.of(9.5, 1.35, 1.84)) / this.of(26, 5, 7);
      this.shadow.visible = gap < 1;
      this.shadow.position.set(0, ground + 0.1, 0);
      this.shadow.material.map = this.shadows[this.type];
      this.shadow.rotation.z = -s.heading * DEG;
      this.shadow.scale.setScalar(this.of(87, 12, 17.4) * (1 + gap * 0.35));
      this.shadow.material.opacity = this.of(0.36, 0.36, 0.3) * (1 - gap) ** 2;
      c.fov = 56;
      if (this.index === 1) {
        show = false;
        c.fov = this.deckCam.fov = 65 * this.zoom;
        c.position
          .fromArray(this.of(A380_EYE, C172_EYE, F16_EYE))
          .applyQuaternion(plane.quaternion)
          .add(plane.position);
        const sway = this.shake(s, f.time);
        this.deckCam.rotation.set(this.tilt + sway.x, -this.yaw + sway.y, sway.z, 'YXZ');
        this.deckCam.updateProjectionMatrix();
        c.quaternion.copy(plane.quaternion).multiply(this.deckCam.quaternion);
      } else if (this.index === 2) {
        c.position
          .set(...this.of([3.85, 0.7, 10], [0.68, 0.3, 1.7], [1.15, 1.35, 3.2]))
          .applyQuaternion(plane.quaternion)
          .add(plane.position);
        c.quaternion
          .copy(plane.quaternion)
          .multiply(
            new T.Quaternion().setFromEuler(new T.Euler(-0.16 + this.tilt + this.shake(s, f.time).x * 0.6, -1.15 - this.yaw, 0, 'YXZ')),
          );
        c.fov = 68 * this.zoom;
      } else if (this.index === 3) {
        if (!this.fly || f.time - this.fly.t > 9) {
          this.fly = {
            ...offset(offset(s, s.heading, Math.max(100, s.groundSpeed * 2.6)), s.heading + 90, this.of(130, 32, 48)),
            alt: s.alt + this.of(17, 5, 7),
            t: f.time,
          };
        }
        f.project(this.fly.lat, this.fly.lon, this.fly.alt, c.position);
        c.lookAt(plane.position);
        c.fov = 32 * this.zoom;
      } else {
        const h = -s.heading * DEG + this.yaw + (this.index === 4 ? 1.98 : 0),
          p = clamp(0.235 + this.tilt, -1.38, 1.48);
        const distance = this.of(119, 17, 24) * this.zoom;
        c.position
          .set(Math.sin(h) * Math.cos(p), Math.sin(p), Math.cos(h) * Math.cos(p))
          .multiplyScalar(distance)
          .add(plane.position);
        c.position.y = Math.max(c.position.y, ground + 1.8);
        c.lookAt(0, plane.position.y + distance * 0.059, 0);
      }
    }
    if (!preview) this.updateSea(f, s, dt);
    // Outside views keep the aircraft in sight when it flies through cloud.
    const away = c.position.distanceTo(plane.position);
    f.clearing = this.active.imported && this.index !== 1 && away < 900 ? away : 0;
    c.updateProjectionMatrix();
    if (jet) {
      for (let i=0; i<5; i++) {
        const p = this.source.fromArray(outlets[i]);
        // The nacelles ride up and down with the wing.
        if (i < 4) p.y += this.active.imported?.bend(p.x, p.z) ?? 0;
        p.applyQuaternion(plane.quaternion).add(plane.position);
        const power = i === 4 ? (s.lost?.includes('aft') ? 0 : s.apuRpm) : s.engineRunning[i] ? s.engines[i] : 0;
        this.nozzles[i].set(p.x,p.y,p.z,power || 0);
      }
    } else {
      const p = this.source.fromArray(this.of(null,[.28,-.65,-1.35],[0,0,5.65])).applyQuaternion(plane.quaternion).add(plane.position);
      this.nozzles[0].set(p.x,p.y,p.z,s.engineRunning[0] ? s.engines[0] + 0.5 * (s.burner || 0) : 0);
    }
    f.aft = this.aft.set(0,0,1).applyQuaternion(plane.quaternion);
    f.nozzles = this.nozzles;
    f.heatCount = show && this.active.imported ? (jet ? 5 : 1) : 0;
    // Wind is reported from a bearing. Keep its lateral component near the
    // ground and let the aircraft-relative flow straighten the wake at speed.
    const wind = f.wind * DEG;
    const lateral = this.crosswind.set(-Math.sin(wind),0,Math.cos(wind));
    lateral.addScaledVector(f.aft,-lateral.dot(f.aft));
    lateral.multiplyScalar(.51444*f.windSpeed/(1+(s.tas/55)**2));
    f.plumes = this.plumes;
    for (let i=0; i<f.heatCount; i++) {
      const power = this.nozzles[i].w;
      const plume = this.plumes[i];
      // Integrate motion instead of multiplying absolute time by throttle.
      const phase = plume.w + dt*(1.6+4.2*power);
      const bend = 1/(this.of(i!==4 ? 32 : 16, 16, 40)+power*67);
      plume.set(lateral.x*bend,lateral.y*bend,lateral.z*bend,phase);
    }
    f.heatLift = 1/(1+(s.tas/75)**2);
    this.active.imported?.place(plane, !preview && show && f.clearing > 0 && f.quality > 0);
    this.contrails.update(s,dt,f,preview ? [] : this.of(this.engines, [], this.nozzles.slice(0,1)));
    this.shadowSetup(f, preview, s, show);
    const scenes = preview ? [this.model] : show ? [this.scene, this.model] : [this.scene];
    f.aircraftMatrix = show && !preview ? plane.matrixWorld : null;
    f.aircraftRadius = this.of(54, 7, 10);
    f.veils = preview || show ? this.model : null;
    f.away = away;
    f.reflectScene = !preview && f.reflections && show && f.quality > 0 && s.alt-f.groundMSL < 4200 ? this.scene : null;
    updateLamps(f, c, f.worldHeight, this.atmos.land.depthTexture);
    if (!show) this.windscreen.paint(this.r);
    f.windows = show || this.wholeWorld || this.type === 'f16' ? null : this.windscreen.view(this.deckCam);
    this.atmos.draw(c, scenes, f, preview, show ? null : [this.deck, this.deckCam, this.windscreen], this.world);
    this.timer.end();
    this.vision(s, !show && !preview);
    if (this.returning && !this.holding) {
      this.returning = false;
      this.onRestored?.();
    }
    if (gate.refused || this.holding) {
      this.stale = true; // a paused game goes on drawing until the picture is complete
      if (!show) (this.active.fitted?.deck ?? this.active.cockpit).userData.moved = true; // so are its shadows
    }
    // Leaving the flight deck for good gives back what only its picture needs.
    if (!show) this.outsideSince = null;
    else if ((this.outsideSince ??= f.time) !== Infinity && Math.abs(f.time - this.outsideSince) > 10) {
      this.outsideSince = Infinity;
      this.atmos.release();
      this.windscreen.release();
    }
    // Warm the fitted deck once the preview has its environment lighting.
    // Use the same HDR output format as flight, without allocating a cockpit target.
    if (preview && env && this.active.imported && !this.active.deckCompiled &&
        this.r.extensions.has('KHR_parallel_shader_compile')) {
      this.active.deckCompiled = true;
      const previous = this.r.getRenderTarget();
      try {
        this.r.setRenderTarget(this.atmos.composed);
        this.r.compileAsync(this.deck, this.deckCam).catch((e) => console.warn('Cockpit shader warmup:', e));
      } finally {
        this.r.setRenderTarget(previous);
      }
    }
  }
  // Under load a fighter pilot's sight loses its colour, then its edges, then goes out.
  vision(s, inside) {
    const strain = inside ? (s.out > 0 ? 1.3 : clamp(((s.gStrain || 0) - 0.25) / 0.75, 0, 1)) : s.out > 0 ? 0.75 : 0,
      seen = (this.sight ?? 0) + (strain - (this.sight ?? 0)) * 0.12,
      v = strain || seen > 0.01 ? seen : 0;
    if (v === (this.sight ?? 0)) return;
    this.sight = v;
    const veil = (this.veil ??= document.getElementById('vision'));
    if (!veil) return;
    veil.hidden = !v;
    veil.style.setProperty('--clear', Math.max(0, 78 - 78 * v).toFixed(1) + '%');
    veil.style.setProperty('--dark', Math.max(1, 150 - 112 * v).toFixed(1) + '%');
    veil.style.opacity = Math.min(1, v * 1.6);
    this.canvas.style.filter = v > 0.03 ? 'grayscale(' + Math.min(1, v * 1.4).toFixed(2) + ')' : '';
  }
  // Heads are thrown about by buffet, flutter, rough air and sudden blows.
  shake(s, t) {
    const a = 0.0028 * (s.buffet || 0) + 0.016 * (s.jolt || 0) ** 2 + (s.wreck && !s.crashed ? 0.004 : 0),
      w = s.wing && !s.grounded ? (s.wing.bend[1] - s.wing.bend[0]) * this.of(0.0006, 0.02, 0) : 0;
    const e = (this.sway ??= new T.Vector3());
    return e.set(a * (Math.sin(t * 61) + 0.7 * Math.sin(t * 97 + 1)), a * 0.7 * (Math.sin(t * 53 + 2) + 0.6 * Math.sin(t * 83)), w + a * Math.sin(t * 47 + 4));
  }
  // Everything around the aircraft that its skin, cabin, glass and sound react to.
  surroundings(s, dt, f, preview, nav, settings, paved) {
    const wx = f.wx,
      jet = this.jet,
      daylight = clamp(f.sun, 0, 1),
      model = this.active.imported;
    const agl = s.alt - (preview ? f.groundMSL : nav.ground(s, this.world));
    let rainShare = 0,
      mist = 0;
    if (wx) {
      const depth = (wx.rainTop ?? wx.base + wx.thickness) - wx.base;
      const k = clamp((s.alt - wx.base - depth * 0.25) / (depth * 0.55), 0, 1);
      rainShare = 1 - k * k * (3 - 2 * k);
      const cloud = clamp((s.alt - wx.base) / 90, 0, 1) * clamp((wx.base + wx.thickness - s.alt) / 120, 0, 1) * clamp((wx.cover - 0.3) / 0.5, 0, 1);
      mist = Math.max(cloud, wx.cellCover || 0, wx.midCover * clamp((s.alt-wx.midBase)/100,0,1)*clamp((wx.midBase+wx.midDepth-s.alt)/100,0,1) || 0, clamp((2.5 - wx.visibility) / 2.2, 0, 1) * clamp(1 - agl / 700, 0, 1));
    }
    const flash = this.atmos.u.flash.value;
    // The nearest big city, and which side of the aircraft it lies.
    f.cityLight = null;
    if (!preview && f.sunDir.y < .02) {
      for (const city of cities) {
        const p = f.project(city.lat, city.lon, 700, this.cityCentre);
        const distance = Math.hypot(p.x, p.z);
        if (distance >= 105000 || p.y < -10000) continue;
        const strength = clamp((105000-distance)/40000,0,1)*clamp((.02-f.sunDir.y)/.14,0,1);
        f.cityLight = this.cityLight.set(p.x,p.y,p.z,strength);
        break;
      }
    }
    this.cityAge = (this.cityAge ?? 9) + dt;
    if (!preview && jet && this.cityAge > 2) {
      this.cityAge = 0;
      this.city = null;
      for (const c of cities) {
        const to = leg(s, c),
          near = clamp(1 - (to.distance - 15000) / 35000, 0, 1) * clamp(1 - (agl - 5000) / 3000, 0, 1);
        if (near > (this.city?.near || 0)) this.city = { near, side: Math.sin((to.heading - s.heading) * DEG) };
      }
    }
    const utc = f.utc;
    this.starboard.set(1, 0, 0).applyQuaternion(this.active.exterior.quaternion);
    const env = {
      wx, rainShare, mist, agl, flash, daylight,
      storm: wx ? wx.storm * rainShare : 0,
      city: preview ? null : this.city,
      hour: solarHour(utc, s.lon),
      sunSide: this.starboard.dot(f.sunDir),
      sunHeight: f.sunDir.y,
      wiper: jet ? this.windscreen.wiper : null,
      inside: !preview && this.index === 1,
    };
    // Hail falls in short shafts from the strongest storms.
    const shaft = clamp(Math.sin(f.time / 11 + 1.2) * 1.6 + Math.sin(f.time / 4.3) * 0.5 - 0.3, 0, 1);
    env.hail = wx ? clamp((wx.storm - 0.45) / 0.35, 0, 1) * clamp((wx.precip - 6) / 9, 0, 1) * rainShare * shaft : 0;
    // Reverse thrust at low speed throws water over the aircraft's own nose.
    const roll = (s.groundSpeed || 0) * 0.51444,
      film = wx ? Math.max(wx.wetness > 0.25 ? wx.wetness : 0, wx.surfaceSnow || 0) : 0;
    env.splash = !s.grounded || !film ? 0 : this.type === 'f16' ? clamp((roll - 25) / 40, 0, 1) * 0.12 * film : jet
      ? (s.reverse ? clamp(((s.engines[1] || 0) - 0.4) * 2, 0, 1) * clamp(1.3 - roll / 45, 0, 1) : 0) * film
      : clamp((roll - 6) / 18, 0, 1) * 0.22 * film;
    env.sun = this.sunDeck.copy(f.sunDir).applyQuaternion(this.active.exterior.quaternion.clone().invert());
    env.glare = preview ? 0 : (1 - f.sunDim) * clamp((f.sunDir.y + 0.02) / 0.05, 0, 1) * (1 - mist) * (1 - 0.75 * clamp((wx?.precip ?? 0) / 2, 0, 1));
    const night = 1 - daylight,
      lamps = model?.flash;
    const beam = s.electrical && s.landingLights && s.gear > 0.85 ? night : 0;
    this.spark.setScalar(beam * 0.5 + (lamps?.strobe || 0) * night * 0.6 + flash * 0.5);
    this.spark.x += (lamps?.beacon || 0) * night * 0.04;
    env.spark = this.spark;
    this.windscreen.fit(this.active.cockpit, this.type, Boolean(!jet && this.active.fitted));
    this.windscreen.update(s, env, dt);
    this.active.cockpit.userData.wiping = this.windscreen.wiping;
    model?.update(s, dt, daylight, env);
    if (this.active.fitted) Object.assign(this.active.fitted.deck.userData, { sun: env.sun, beam: env.glare * clamp(f.sun, 0, 1) });
    if (jet) {
      const flood = !s.electrical ? 0.02 : env.storm > 0.3 ? 0.55 : s.cabinLights ? 0.2 : 0.09;
      Object.assign(this.active.cockpit.userData, { utc, daylight });
      this.active.brightness(preview ? 1 : flood + (1 - flood) * daylight, env.sun, env.glare * clamp(f.sun, 0, 1));
    }
    // Lightning reaches into the cabin and across the skin.
    this.deck.sky.intensity += flash * 2.4;
    this.model.sky.intensity += flash * 1.5;
    this.scene.sky.intensity += flash * 0.8;
    // The aircraft's flashing lamps light up cloud, fog and falling rain around it.
    f.scatter = (f.scatter ?? new T.Vector3()).setScalar((lamps?.strobe || 0) * 0.075);
    f.scatter.x += (lamps?.beacon || 0) * 0.01;
    f.scatter.multiplyScalar(night);
    f.mist = mist;
    f.beam = beam;
    this.wash.intensity = preview || agl > 60 ? 0 : (lamps?.beacon || 0) * this.of(95, 3.5, 8);
    this.wash.position.set(0, this.of(-4.6, 0.9, 1.6), this.of(3, 5, 6)).applyQuaternion(this.active.exterior.quaternion).add(this.active.exterior.position);
    // Precipitation as seen from the moving aircraft.
    const wind = (wx?.wind ?? 0) * DEG,
      gust = (wx?.windSpeed ?? 0) * 0.51444,
      ground = s.groundSpeed * 0.51444,
      track = (s.track ?? s.heading) * DEG;
    f.flow = this.flow.set(
      -Math.sin(track) * ground - Math.sin(wind) * gust,
      -(wx ? 8.5 - 7 * clamp(wx.snow, 0, 1) : 8.5) - (s.grounded ? 0 : s.vs || 0),
      Math.cos(track) * ground + Math.cos(wind) * gust,
    );
    const o = this.outside;
    o.rain = wx ? Math.sqrt(1 - Math.exp((-wx.precip * (1 - wx.snow)) / 8)) * rainShare : 0;
    o.thunder = this.atmos.thunder;
    o.heavy = wx ? clamp((wx.precip * (1 - wx.snow) * rainShare - 6) / 14, 0, 1) : 0;
    o.hail = f.hail = env.hail;
    o.slush = s.grounded ? film * clamp((roll - 4) / 40, 0, 1) : 0;
    this.air.set(-Math.sin(wind) * gust, 0, Math.cos(wind) * gust);
    this.moving.set(Math.sin(track) * ground, 0, -Math.cos(track) * ground);
    this.spray.update(s, this.type, this.active.exterior, this.moving, this.air, wx, s.alt - agl + paved, daylight, f.pictureHeight, preview ? 0 : dt);
    this.moving.y = s.vs || 0;
    if (preview) this.wreckage.flight && this.wreckage.clear();
    else {
      this.wreckage.wet = wx ? Math.max(wx.wetness || 0, wx.surfaceSnow || 0) : 0;
      this.wreckage.update(s, this.type, this.active.exterior, model, this.moving, this.air, f, (lat, lon) => this.world.ground(lat, lon) + paving({ lat, lon }), s.alt - agl + paved, daylight, f.pictureHeight, dt, this.near);
    }
  }
  // Waves, where any sea is in view and close enough to show them.
  updateSea(f, s, dt) {
    const tiles = f.quality > 0 && s.alt < 9000 ? this.world.sea : [];
    if (tiles.length) this.ocean ??= new Ocean(this.r);
    if (!this.ocean) return;
    this.ocean.update(tiles.length > 0, dt, terrainUniforms.uWind.value, (f.wx?.surfaceSpeed ?? f.windSpeed ?? 8) * 0.514, s.alt < 1200 ? 1 : 3);
    if (!this.nearSea && tiles.length && this.ocean.supported && s.alt < 1500) {
      const sea = (this.nearSea = new NearSea(this.r, this.scene, (map, own) => terrainMaterial(map, map, own)));
      const saved = this.r.getRenderTarget();
      this.r.setRenderTarget(this.atmos.land);
      const group = new T.Group().add(sea.sample);
      Promise.all([this.r.compileAsync(sea.mesh, this.camera, this.scene), this.r.compileAsync(group, this.camera, this.scene)])
        .catch(() => {}).then(() => (sea.ready = true));
      this.r.setRenderTarget(saved);
    }
    this.nearSea?.update(tiles.length > 0, this.camera.position, f, tiles, dt);
  }
  // Everything on the aircraft that moves and is large enough to change its shadow.
  shadowPose(s) {
    const bend = s.wing?.bend ?? [0, 0];
    return [s.gear, s.flaps / 10, s.spoiler ? 1 + s.grounded : 0, s.aileron, s.elevator, s.rudder, bend[0] * 0.2, bend[1] * 0.2, s.lost?.length ?? 0].map((v) => Number(v) || 0);
  }
  // Fits the sun's shadow camera around the aircraft, draws the map, and lends it
  // to the ground below.
  shadowSetup(f, preview, s, show) {
    // From inside only the shadow on the ground is in sight, and that is soft.
    const sun = this.model.sun,
      size = !f.shadows ? 0 : show ? f.profile.shadow : Math.min(f.profile.shadow, 2048),
      on = Boolean(this.active.imported) && size > 0 && f.sun > 0.08 && f.sunDir.y > 0.02;
    if (!size && sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
    // Night only fades the shadow out. A light that stops casting one would have every
    // material of the aircraft compiled anew.
    sun.castShadow = size > 0;
    sun.shadow.intensity = on ? 1 : 0;
    if (!on) {
      this.worldShadows?.aircraft(sun, 0, 0);
      return;
    }
    const sh = sun.shadow;
    if (sh.mapSize.x !== size) {
      sh.mapSize.set(size, size);
      sh.map?.dispose();
      sh.map = null;
    }
    sun.target.position.copy(this.active.exterior.position);
    // Half the width of the sun's disc, carried over the distance to the ground.
    const agl = preview ? 0 : Math.max(0, this.active.exterior.position.y - f.groundMSL),
      soft = 0.00465 * (agl / Math.max(f.sunDir.y, 0.04)),
      faint = this.of(11, 2.4, 3),
      strength = clamp((1 - soft / faint) * 2.5, 0, 1);
    // The cockpit has its own lights. Only the exterior still needs self-shadowing.
    if (!show && strength === 0) {
      this.worldShadows.aircraft(sun, 0, 0);
      return;
    }
    const need = this.of(56, 8.6, 9.6) + Math.min(soft, faint),
      radius = need <= this.shadowKept.radius && need > this.shadowKept.radius * .94 ? this.shadowKept.radius : need * 1.02,
      back = radius * 3 + 20;
    sun.position.copy(f.sunDir).multiplyScalar(back).add(sun.target.position);
    const cam = sh.camera;
    cam.left = cam.bottom = -radius;
    cam.right = cam.top = radius;
    cam.near = 1;
    cam.far = back + radius * 1.3;
    cam.updateProjectionMatrix();
    sh.bias = -0.00025;
    // A coarse map needs more room, or a level wing in low sun shades itself in a fine raster.
    sh.normalBias = Math.max(this.of(0.06, 0.012, 0.014), this.of(0, 3.2, 3.2) * radius / size);
    sh.radius = 2;
    // The drawn map keeps its fit to the aircraft. While the sun strikes it from nearly the
    // same side and nothing on it moves, turning the picture with the aircraft is enough.
    const kept = this.shadowKept, plane = this.active.exterior;
    plane.updateMatrixWorld();
    const aim = this.sunOnPlane.copy(f.sunDir).applyQuaternion(this.turnBack.copy(plane.quaternion).invert());
    const pose = this.shadowPose(s);
    kept.age += f.dt;
    // Surfaces reach what the controls ask for a little later.
    kept.moving = pose.some((v, i) => Math.abs(v - (kept.pose[i] ?? NaN)) > 0.03 || !(i in kept.pose)) ? 1.2 : Math.max(0, kept.moving - f.dt);
    if (kept.moving === 1.2) kept.pose = pose;
    if (kept.model !== this.active.imported || kept.map !== sh.map || !sh.map || kept.stale || radius > kept.radius || radius < kept.radius * .94 ||
        kept.aim.distanceToSquared(aim) > 6e-6 || s.wreck || kept.age > (kept.moving > 0 ? MOVING_SHADOW : 1)) {
      const { gate } = this.r, { refused } = gate;
      if (!sh.map) shadowTarget(sh);
      sh.needsUpdate = true;
      this.r.setRenderTarget(this.speck);
      this.r.render(this.model, this.blind);
      this.r.setRenderTarget(null);
      Object.assign(kept, { model: this.active.imported, map: sh.map, stale: gate.refused > refused, radius, age: 0 });
      kept.aim.copy(aim);
      kept.matrix.copy(sh.matrix).multiply(plane.matrixWorld);
    } else sh.matrix.copy(kept.matrix).multiply(this.planeBack.copy(plane.matrixWorld).invert());
    if (!preview) this.worldShadows.aircraft(sun, Math.max(soft, 0.025) / (2 * radius), strength);
  }
}
