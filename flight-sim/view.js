import * as T from 'three';
import { Atmosphere, sunDirection } from './atmosphere.js';
import { createAircraft } from './aircraft.js';
import { Heathrow } from './airport.js';
import { World } from './world.js';
import { DEG, clamp, projector, offset } from './navigation.js';
import { Landmarks } from './landmarks.js';
import { loadModel } from './models.js';
const V = (...args) => new T.Vector3(...args);
function shadowMap(jet) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.translate(256, 256);
  ctx.scale(5.9, 5.9);
  ctx.fillStyle = 'white';
  ctx.shadowColor = '#fff';
  ctx.shadowBlur = 8;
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
  return new T.CanvasTexture(canvas);
}
export const views = ['Chase', 'Cockpit', 'Wing', 'Fly-by', 'Orbit'];
// ambient scales the hemisphere fill: scenes lit by the sky environment map need less.
function lit(ambient = 1) {
  const scene = new T.Scene(),
    sky = new T.HemisphereLight(0xe6f3ff, 0xb7bec9, 1.8),
    sun = new T.DirectionalLight(0xfff2df, 2.25);
  scene.add(sky, sun, sun.target);
  scene.sun = sun;
  scene.light = (f) => {
    sun.position.copy(f.sunDir).add(sun.target.position);
    sky.intensity = (0.23 + f.sun * 1.62) * ambient * (1 + f.sunDim * 0.45);
    sun.intensity = f.sun * 2.13 * (1 - f.sunDim);
  };
  return scene;
}
const SHADOW = [0, 2048, 4096];
export class View {
  constructor(canvas) {
    this.canvas = canvas;
    const r = (this.r = new T.WebGLRenderer({
      canvas,
      antialias: true,
      logarithmicDepthBuffer: true,
      powerPreference: 'high-performance',
    }));
    r.autoClear = false;
    r.info.autoReset = false;
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFSoftShadowMap;
    this.atmos = new Atmosphere(r);
    this.camera = new T.PerspectiveCamera(52, 1, 0.35, 700000);
    this.deckCam = new T.PerspectiveCamera(65, 1, 0.012, 20);
    this.scene = lit();
    this.model = lit(0.45);
    this.deck = lit(0.6);
    // Receives the aircraft's shadow on the ground near the aircraft.
    this.catcher = new T.Mesh(
      new T.PlaneGeometry(1, 1),
      new T.ShadowMaterial({ color: 0x0a1520, opacity: 0.55, depthWrite: false }),
    );
    this.catcher.rotation.x = -Math.PI / 2;
    this.catcher.receiveShadow = true;
    this.catcher.visible = false;
    this.model.add(this.catcher);
    this.showcase = 0;
    this.yaw = 0;
    this.tilt = 0;
    this.zoom = 1;
    this.index = 0;
    this.hit = new T.Raycaster();
    this.pointer = new T.Vector2();
    this.frame = { time: 0, drift: V(), sunDir: V(), quality: 2, weather: 'scattered', sunDim: 0 };
    this.planes = {};
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }
  initWorld() {
    if (this.world) return;
    this.world = new World(this.scene);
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
    this.shadows = { a380: shadowMap(true), c172: shadowMap(false) };
    this.shadow = new T.Mesh(
      new T.PlaneGeometry(1, 1),
      new T.MeshBasicMaterial({
        color: 0x0a1520,
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    this.shadow.material.map = this.shadows[this.type];
    this.shadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.shadow);
  }
  resize() {
    this.r.setPixelRatio(Math.min(devicePixelRatio, [0.85, 1.25, 1.7][this.frame.quality]));
    this.r.setSize(innerWidth, innerHeight, false);
    for (const c of [this.camera, this.deckCam]) {
      c.aspect = innerWidth / innerHeight;
      c.updateProjectionMatrix();
    }
  }
  aircraft(type) {
    if (this.active) {
      this.model.remove(this.active.exterior);
      this.deck.remove(this.active.cockpit);
    }
    this.type = type;
    this.jet = type === 'a380';
    this.active = this.planes[type] ??= createAircraft(type);
    this.active.exterior.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      o.castShadow = o.receiveShadow = !m.transparent && !m.isMeshBasicMaterial;
    });
    this.model.add(this.active.exterior);
    this.deck.add(this.active.cockpit);
    this.showcase = 0;
    this.importModel(this.active, type);
  }
  // Swaps in the imported glTF model when it loads; the procedural model stays
  // (hidden) as the fallback if loading fails.
  importModel(active, type) {
    if (active.imported !== undefined) return;
    active.imported = null;
    loadModel(type)
      .then((m) => {
        const procedural = new T.Group();
        procedural.name = 'Procedural fallback';
        procedural.visible = false;
        procedural.add(...active.exterior.children);
        active.exterior.add(procedural, m.root);
        active.imported = m;
      })
      .catch((e) => console.warn(`Using the built-in ${type} model:`, e.message));
  }
  pick(x, y) {
    if (this.index !== 1) return;
    this.pointer.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
    this.hit.setFromCamera(this.pointer, this.deckCam);
    const hits = this.hit.intersectObjects(this.active.cockpit.children, true);
    for (const { object } of hits) {
      for (let o = object; o; o = o.parent) if (o.userData.action) return o.userData.action;
    }
  }
  switchView(index) {
    this.index = index;
    this.yaw = this.tilt = 0;
    this.zoom = 1;
    this.fly = null;
  }
  render(s, dt, preview, nav, settings) {
    const f = this.frame,
      c = this.camera,
      jet = this.jet,
      plane = this.active.exterior;
    this.r.info.reset();
    f.time += dt;
    Object.assign(f, {
      lat: s.lat,
      lon: s.lon,
      alt: s.alt,
      heading: s.heading,
      project: projector(s.lat, s.lon),
      weather: settings.weather,
      wind: settings.wind,
      windSpeed: settings.windSpeed,
    });
    if (!preview) sunDirection(s.lat, s.lon, settings.hour + f.time / 3600, f.sunDir);
    f.sun = clamp((f.sunDir.y + 0.09) * 2.7, 0.025, 1);
    // Thick cloud diffuses the sun: less direct light, more sky fill.
    const cover = { clear: 0, scattered: 0.41, overcast: 0.82, storm: 0.96, fog: 0.68 }[f.weather] ?? 0.4;
    f.sunDim = preview ? 0 : 0.78 * clamp((cover - 0.45) / 0.5, 0, 1);
    if (preview) f.sunDir.set(-0.46, 0.68, 0.54).normalize();
    this.model.sun.target.position.set(0, preview ? 3400 : s.alt, 0);
    this.model.light(f);
    this.scene.light(f);
    this.deck.light(f);
    const env = this.atmos.environment;
    this.model.environment = this.deck.environment = this.scene.environment = env;
    this.r.toneMappingExposure = 0.9 + (1 - f.sun) * 0.5;
    this.active.update(s, dt);
    this.active.imported?.update(s, dt);
    plane.position.set(0, s.alt, 0);
    plane.rotation.set(s.pitch * DEG, -s.heading * DEG, -s.roll * DEG, 'YXZ');
    let show = true;
    if (preview) {
      const narrow = matchMedia('(max-width:790px),(max-aspect-ratio:9/10)').matches;
      const setup = document.getElementById('setup').getBoundingClientRect();
      const fraction = narrow ? 0.5 : (setup.left / innerWidth) * (jet ? 0.47 : 0.52);
      c.fov = 37;
      c.position.set(0, 3400, 0);
      c.rotation.set(-0.107, 0, 0);
      const size = jet ? 65 : 10.2,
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
        (jet ? 2.985 : 2.45) + this.showcase + 0.03 * Math.sin(f.time * 0.3),
        jet ? -0.225 : 0.19,
        'YXZ',
      );
      f.drift.set(0, 0, -f.time * 11);
      this.catcher.visible = false;
    } else {
      f.drift.x += Math.sin(s.heading * DEG) * s.groundSpeed * 0.51444 * dt;
      f.drift.z -= Math.cos(s.heading * DEG) * s.groundSpeed * 0.51444 * dt;
      this.polar.visible = Math.abs(s.lat) > 83;
      this.world.update(f, dt);
      this.airport.root.visible = Math.abs(s.lat - 51.47) < 0.43 && Math.abs(s.lon + 0.46) < 0.75;
      if (this.airport.root.visible) this.airport.update(f, dt);
      this.landmarks.update(f, dt);
      nav.update(f, this.world);
      const ground = nav.ground(s, this.world),
        agl = s.alt - ground;
      const sunUp = f.sunDir.y > 0.12 && f.sun > 0.1;
      const catcher = f.quality > 0 && sunUp && agl < (jet ? 160 : 70);
      this.catcher.visible = catcher;
      if (catcher) {
        const size = (jet ? 110 : 22) + agl * 1.2;
        this.catcher.position.set(
          (-f.sunDir.x / f.sunDir.y) * agl,
          ground + 0.62,
          (-f.sunDir.z / f.sunDir.y) * agl,
        );
        this.catcher.scale.set(size, size, 1);
      }
      this.shadow.visible = !catcher && agl < 200;
      this.shadow.position.set(-f.sunDir.x * agl, ground + 0.62, -f.sunDir.z * agl);
      this.shadow.material.map = this.shadows[this.type];
      this.shadow.rotation.z = -s.heading * DEG;
      this.shadow.scale.set(jet ? 87 : 12, jet ? 87 : 12, 1);
      this.shadow.material.opacity = 0.41 * clamp(1 - agl / 200, 0, 1) * f.sun;
      c.fov = 56;
      if (this.index === 1) {
        show = false;
        c.fov = this.deckCam.fov = 65 * this.zoom;
        c.position
          .set(jet ? -1.1 : -0.26, jet ? 1.1 : 0.45, jet ? -30 : -0.25)
          .applyQuaternion(plane.quaternion)
          .add(plane.position);
        this.deckCam.rotation.set(this.tilt, -this.yaw, 0, 'YXZ');
        this.deckCam.updateProjectionMatrix();
        c.quaternion.copy(plane.quaternion).multiply(this.deckCam.quaternion);
      } else if (this.index === 2) {
        c.position
          .set(jet ? 3.85 : 0.68, jet ? 0.7 : 0.3, jet ? 10 : 1.7)
          .applyQuaternion(plane.quaternion)
          .add(plane.position);
        c.quaternion
          .copy(plane.quaternion)
          .multiply(
            new T.Quaternion().setFromEuler(new T.Euler(-0.16 + this.tilt, -1.15 - this.yaw, 0, 'YXZ')),
          );
        c.fov = 68 * this.zoom;
      } else if (this.index === 3) {
        if (!this.fly || f.time - this.fly.t > 9) {
          this.fly = {
            ...offset(offset(s, s.heading, Math.max(100, s.groundSpeed * 2.6)), s.heading + 90, jet ? 130 : 32),
            alt: s.alt + (jet ? 17 : 5),
            t: f.time,
          };
        }
        f.project(this.fly.lat, this.fly.lon, this.fly.alt, c.position);
        c.lookAt(plane.position);
        c.fov = 32 * this.zoom;
      } else {
        const h = -s.heading * DEG + this.yaw + (this.index === 4 ? 1.98 : 0),
          p = clamp(0.235 + this.tilt, -1.38, 1.48);
        const distance = (jet ? 119 : 17) * this.zoom;
        c.position
          .set(Math.sin(h) * Math.cos(p), Math.sin(p), Math.cos(h) * Math.cos(p))
          .multiplyScalar(distance)
          .add(plane.position);
        c.position.y = Math.max(c.position.y, ground + 1.8);
        c.lookAt(0, s.alt + distance * 0.059, 0);
      }
    }
    c.updateProjectionMatrix();
    this.shadowSetup(f, preview, show, s);
    const scenes = preview ? [this.model] : show ? [this.scene, this.model] : [this.scene];
    this.atmos.draw(c, scenes, f, preview, show ? null : [this.deck, this.deckCam]);
  }
  // Fits a sun shadow camera around the aircraft (and its ground shadow when low).
  shadowSetup(f, preview, show, s) {
    const sun = this.model.sun,
      size = SHADOW[f.quality],
      on = show && size > 0 && f.sun > 0.08 && f.sunDir.y > 0.02;
    sun.castShadow = on;
    if (!on) return;
    const sh = sun.shadow;
    if (sh.mapSize.x !== size) {
      sh.mapSize.set(size, size);
      sh.map?.dispose();
      sh.map = null;
    }
    sun.target.position.copy(this.active.exterior.position);
    const radius = this.jet ? 46 : 7.5,
      reach = this.catcher.visible ? this.catcher.scale.x : 0,
      back = radius * 3 + 20;
    sun.position.copy(f.sunDir).multiplyScalar(back).add(sun.target.position);
    const cam = sh.camera;
    cam.left = cam.bottom = -radius;
    cam.right = cam.top = radius;
    cam.near = 1;
    cam.far = back + radius + reach / Math.max(f.sunDir.y, 0.12);
    cam.updateProjectionMatrix();
    sh.bias = -0.00025;
    sh.normalBias = this.jet ? 0.06 : 0.012;
    sh.radius = 2;
  }
}
