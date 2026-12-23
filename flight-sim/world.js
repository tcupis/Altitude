import { readyCoverage } from './geo/coverage.js';
import { forget } from './geo/keep.js';
import { sceneryDetails } from './geo/streaming.js';
import { terrainArrays } from './geo/terrain-mesh.js';
import { decodeLevel } from './geo/compress.js';
import * as THREE from 'three';
import { LAYER } from './depth.js';
import { canvases, easel } from './pictures.js';
import {
  AIRPORT,
  RADIUS,
  RAD,
  CIRCUMFERENCE,
  clamp,
  wrap,
  tileKey,
  tileXY,
  tileSpace,
  fallbackHeight,
  sampleSurface,
  seededRandom,
} from './geo/geodesy.js';
import { terrainMaterial, surfaceTexture, terrainUniforms, updateTerrainUniforms } from './terrain-material.js';

export const SCENERY_ATTRIBUTION =
  '© OpenStreetMap contributors · OpenFreeMap · © OpenMapTiles · Elevation: Mapzen/AWS Terrain Tiles · ' +
  'Imagery: Sentinel-2 cloudless – s2maps.eu by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016 and 2025) · ' +
  'Aerial photos: USGS/USDA NAIP, IGN France, PNOA scne.es, swisstopo, Beeldmateriaal.nl/PDOK';
const HELD = 64; // tiles that may stay on show for want of a wider one

function terrainGeometry({ positions, normals, uv, index, sphere }) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(sphere[0], sphere[1], sphere[2]), sphere[3]);
  return geometry;
}
// Stands in until a tile is first shown.
const nothing = new THREE.BufferGeometry();

const discard = (result) => {
  result.texture?.close();
  result.data?.close();
};

function makeFallbackMaterial() {
  const size = 64,
    data = new Uint8Array(size * size * 4),
    random = seededRandom(99023);
  for (let i = 0; i < data.length; i += 4) {
    const shade = random() * 18;
    data[i] = 101 + shade;
    data[i + 1] = 119 + shade;
    data[i + 2] = 70 + shade;
    data[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(5, 5);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return new THREE.MeshLambertMaterial({ map: texture, side: THREE.DoubleSide });
}

// Compute the tile centre's east/up/south basis in the moving aircraft ENU frame.
function placeTile(tile, frame, cf, sf) {
  if (tile.originLat === frame.lat && tile.originLon === frame.lon) return;
  tile.originLat = frame.lat;
  tile.originLon = frame.lon;
  const dlon = (tile.space.lon - frame.lon) * RAD;
  const ct = tile.cosLat, st = tile.sinLat;
  const cd = Math.cos(dlon),
    sd = Math.sin(dlon);
  // Same sea-level projection as navigation.projector, using the basis above.
  const x = ct * cd;
  tile.group.matrix.set(
    cd,
    ct * sd,
    st * sd,
    RADIUS * ct * sd,
    -cf * sd,
    sf * st + cf * ct * cd,
    -sf * ct + cf * st * cd,
    RADIUS * (sf * st + cf * x) - RADIUS,
    -sf * sd,
    sf * ct * cd - cf * st,
    sf * st * cd + cf * ct,
    RADIUS * (sf * x - cf * st),
    0,
    0,
    0,
    1,
  );
  tile.group.matrixWorldNeedsUpdate = true;
}

// Milliseconds before failed workers are replaced. Doubles while none answers.
const WORKER_WAIT = 2000,
  WORKER_WAIT_MAX = 60000;

export class World {
  // compress: whether the graphics card reads block-compressed colour pictures.
  constructor(scene, compress = false) {
    this.scene = scene;
    this.compress = compress;
    this.root = new THREE.Group();
    this.root.name = 'Streamed world scenery';
    scene.add(this.root);
    this.tiles = new Map();
    this.visible = new Set();
    this.jobs = new Map();
    this.queue = [];
    this.results = [];
    this.jobId = 0;
    this.exclusions = [];
    this.selectionTime = -Infinity;
    this.selectionLat = NaN;
    this.selectionLon = NaN;
    this.selectionQuality = -1;
    this.selectionAltitude = -Infinity;
    this.imagery = 'enhanced';
    this.tick = 0;
    this.thrift = 1; // how far detailed scenery reaches, as a share of the usual distance
    this.thriftTime = 0;
    this.stats = 'Scenery preparing';
    this.fallbackMaterial = makeFallbackMaterial();
    this.wanted = new Set();
    this.retiring = new Set();
    this.hiddenDetails = [];
    this.detailBounds = new THREE.Sphere();
    this.frustum = new THREE.Frustum();
    this.clip = new THREE.Matrix4();
    this.blending = new Map();
    this.workers = [];
    this.crew = clamp(Math.floor((navigator.hardwareConcurrency || 4) / 2), 2, 4);
    this.failedAt = 0;
    this.workerWait = WORKER_WAIT;
    this.hire();
  }

  // Start the workers that are missing.
  hire() {
    while (this.workers.length < this.crew) {
      try {
        const worker = new Worker(new URL('./geo/tile-worker.js', import.meta.url), { type:'module', name:'Scenery ' + this.workers.length });
        worker.tasks = new Set();
        worker.onmessage = ({data}) => {
          worker.tasks.delete(data.id);
          worker.answered = true;
          this.workerWait = WORKER_WAIT;
          if (!this.disposed) this.results.push(data);
          else {
            discard(data);
          }
        };
        worker.onerror = e => this.dismiss(worker, e.message);
        this.workers.push(worker);
      } catch (error) {
        console.warn('Scenery worker unavailable', error);
        this.failedAt = performance.now();
        break;
      }
    }
  }

  // Stop a worker that failed and put its tiles back in the queue. update() replaces it.
  dismiss(worker, reason) {
    console.warn('Scenery worker unavailable', reason);
    worker.terminate();
    this.workers = this.workers.filter(w => w !== worker);
    this.failedAt = performance.now();
    for (const id of worker.tasks) {
      const tile = this.jobs.get(id);
      this.jobs.delete(id);
      if (tile?.job !== id) continue;
      tile.pending = false;
      tile.job = null;
      // One of these tiles may have crashed a worker that ran well, so they wait.
      if (worker.answered) this.postpone(tile);
      else tile.attempted = false;
    }
    this.selectionTime = -Infinity;
  }

  // Ask for a tile again later: after 20 s, then longer each time, up to 2 minutes.
  postpone(tile) {
    tile.retryAt = performance.now() + 20000 * Math.min(6, 2 ** tile.retryCount++);
  }

  setExclusions(exclusions = []) {
    this.spans = exclusions.filter((item) => item.half > 0);
    this.exclusions = exclusions
      .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon) && item.radius > 0)
      .map((item) => ({ lat: item.lat, lon: item.lon, radius: item.radius }));
    // Existing remote tiles can be refreshed when an airport or landmark appears.
    for (const tile of this.tiles.values()) {
      if (tile.z < 13) continue;
      if (tile.details) {
        tile.group.remove(tile.details);
        tile.details.userData.dispose();
        tile.details = null;
      }
      tile.buildings = tile.trees = 0;
      tile.solids = null;
      if (tile.job) tile.job = null;
      tile.pending = false;
      tile.attempted = false;
    }
    this.selectionTime = -Infinity;
  }

  ground(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return AIRPORT.height;
    if (lat >= AIRPORT.minLat && lat <= AIRPORT.maxLat && lon >= AIRPORT.minLon && lon <= AIRPORT.maxLon)
      return AIRPORT.height;
    let cached;
    for (let z = 14; z >= 3; z--) {
      const [x, y] = tileXY(lat, lon, z),
        ix = Math.floor(x),
        iy = Math.min(2 ** z - 1, Math.floor(y));
      const tile = this.tiles.get(tileKey(z, ix, iy));
      if (tile?.heights && (tile.dem || this.visible.has(tile.key))) {
        const surface = sampleSurface(tile.heights, tile.size, x - ix, y - iy);
        if (this.visible.has(tile.key)) return surface;
        cached ??= surface;
      }
    }
    return cached ?? fallbackHeight(lat, lon);
  }

  createTile(z, x, y) {
    const space = tileSpace(z, x, y);
    const tile = {
      z,
      x,
      y,
      space,
      cosLat: Math.cos(space.lat * RAD),
      sinLat: Math.sin(space.lat * RAD),
      key: tileKey(z, x, y),
      dem: false,
      vector: false,
      pending: false,
      attempted: false,
      retryAt: Infinity,
      retryCount: 0,
      lastUsed: this.tick,
      buildings: 0,
      trees: 0,
      size: 9,
      group: new THREE.Group(),
    };
    tile.group.matrixAutoUpdate = false;
    tile.group.name = `Scenery ${tile.key}`;
    tile.mesh = new THREE.Mesh(nothing, this.fallbackMaterial);
    tile.mesh.matrixAutoUpdate = false; // The parent tile supplies the transform.
    tile.mesh.receiveShadow = tile.mesh.castShadow = true;
    tile.mesh.userData.layer = LAYER.terrain;
    tile.group.add(tile.mesh);
    this.tiles.set(tile.key, tile);
    return tile;
  }

  // A coarse surface for a tile that has to be shown before its own data has arrived.
  // Most tiles never need one, because the wider tile below them stays until then.
  placeholder(tile) {
    if (tile.heights) return;
    const mesh = terrainArrays(tile.space, tile.size, (u, v) => this.ground(...tile.space.geo(u, v)));
    tile.heights = mesh.heights;
    tile.mesh.geometry = terrainGeometry(mesh);
  }

  select(frame, quality) {
    const scale = CIRCUMFERENCE * Math.max(0.075, Math.cos(clamp(frame.lat, -85, 85) * RAD));
    const altitude = Math.max(0, frame.alt - this.ground(frame.lat, frame.lon));
    const horizon = Math.sqrt(altitude * (2 * RADIUS + altitude));
    const weatherScale = frame.weather === 'fog' ? 0.45 : frame.weather === 'storm' ? 0.72 : 1;
    const radius = clamp((horizon + 48000) * weatherScale, 30000, 620000);
    const rootZ = clamp(Math.floor(Math.log2(scale / radius)), 3, 8);
    const maxZ = quality === 0 ? 13 : 14;
    const lod = (quality === 2 ? 1.5 : quality === 1 ? 2.15 : 2.7) / this.thrift;
    // Bound the extra ring by local Mercator tile width near the poles.
    const unit = Math.min(1, scale / (8192 * 3000));
    const far = [5400,7900,11200][quality] * unit * weatherScale * this.thrift;
    const near = [0,2200,3100][quality] * unit * weatherScale * this.thrift;
    this.targetRange = far;
    this.range ??= far;
    const heading = frame.heading * RAD;
    const eastward = Math.sin(heading), northward = Math.cos(heading);
    const origins = [];
    const newVisible = new Set();
    const nextQueue = [];
    const visit = (z, unwrappedX, y) => {
      const n = 2 ** z;
      if (y < 0 || y >= n) return;
      const span = scale / n;
      const [ox, oy] = origins[z] ??= tileXY(frame.lat, frame.lon, z);
      const dx = Math.max(0, unwrappedX - ox, ox - unwrappedX - 1) * span;
      const dy = Math.max(0, y - oy, oy - y - 1) * span;
      const distance = Math.hypot(dx, dy);
      if (distance > radius) return;
      const range = Math.hypot(distance, altitude * 1.15);
      const refine = z < 13 ? range < far : range < near;
      if (z < maxZ && (refine || span > Math.max(900, (distance + Math.max(0, altitude - 90) * 0.7) * lod))) {
        for (let j = 0; j < 2; j++) {
          for (let i = 0; i < 2; i++) visit(z + 1, unwrappedX * 2 + i, y * 2 + j);
        }
        return;
      }
      const x = wrap(unwrappedX, n),
        key = tileKey(z, x, y);
      if (newVisible.has(key)) return;
      const tile = this.tiles.get(key) || this.createTile(z, x, y);
      newVisible.add(key);
      tile.lastUsed = this.tick;
      tile.distance = distance;
      tile.holds = 0;
      if (this.workers.length && !tile.pending && (!tile.attempted || performance.now() >= tile.retryAt)) {
        const east = (unwrappedX + .5 - ox) * span, south = (y + .5 - oy) * span;
        const ahead = east * eastward - south * northward;
        const priority = distance - clamp(ahead * .28, -1800, 1800);
        // Fill empty ground before retrying imagery on already mapped
        // tiles. A failed first request should still retain local priority.
        const retryPenalty = !tile.attempted ? 0 : tile.vector ? radius + 5000 : 2500;
        nextQueue.push({ tile, priority: priority + retryPenalty });
      }
    };
    const [ox, oy] = tileXY(frame.lat, frame.lon, rootZ);
    const count = Math.ceil(radius / (scale / 2 ** rootZ)) + 1;
    for (let j = -count; j <= count; j++) {
      for (let i = -count; i <= count; i++) visit(rootZ, Math.floor(ox) + i, Math.floor(oy) + j);
    }
    // Finer tiles stay on show until the wider one that replaces them has loaded. The more
    // of them wait for it, the sooner it has its turn.
    for (const key of this.visible) {
      let { z, x, y } = this.tiles.get(key);
      while (z > 3 && !newVisible.has(tileKey(z, x, y))) z--, (x >>= 1), (y >>= 1);
      const tile = this.tiles.get(tileKey(z, x, y));
      if (tile && tile.key !== key) tile.holds++;
    }
    const urgency = ({ tile, priority }) => priority - tile.holds * 700;
    this.wanted = newVisible;
    this.updateCoverage();
    this.queue = nextQueue.sort((a, b) => urgency(a) - urgency(b)).map((item) => item.tile);
    this.selectionLat = frame.lat;
    this.selectionLon = frame.lon;
    this.selectionAltitude = frame.alt;
    this.selectionQuality = quality;
    this.selectionWeather = frame.weather;
    this.selectionTime = performance.now();
  }

  // Previous maps stay alive only while they are actually sampled. A split
  // uses one quadrant of the parent; a merge uses each of the four children.
  blendFrom(tile, sources, scale, x=0, y=0) {
    const blend = tile.material?.userData.blend;
    if (!blend || sources.some(t => !t?.material)) return;
    this.finishBlend(tile);
    blend.handoff.value.set(x,y,scale,0);
    sources.forEach((t,i) => { blend['prior'+i].value = t.material.map; });
    this.blending.set(tile,sources);
  }

  finishBlend(tile) {
    if (!this.blending.delete(tile)) return;
    if (tile.previousMap) {
      tile.previousMap.dispose();
      tile.previousMap.image?.close?.();
      tile.previousMap = null;
    }
    const blend = tile.material.userData.blend;
    blend.handoff.value.w = 1;
    for (let i=0;i<4;i++) blend['prior'+i].value = tile.material.map;
  }

  updateCoverage() {
    const next = readyCoverage(this.wanted, this.visible, this.tiles, this.imagery, HELD * this.thrift ** 2);
    if (next.size === this.visible.size) {
      let same = true;
      for (const key of next) if (!this.visible.has(key)) { same = false; break; }
      if (same) return;
    }
    for (const key of this.visible) {
      if (next.has(key)) continue;
      const tile = this.tiles.get(key);
      this.finishBlend(tile);
      tile.mesh.visible = false;
      if (tile.details) this.retiring.add(tile);
      else this.root.remove(tile.group);
    }
    for (const key of next) {
      if (this.visible.has(key)) continue;
      const tile = this.tiles.get(key);
      this.placeholder(tile);
      this.retiring.delete(tile);
      const parent = tileKey(tile.z-1,tile.x>>1,tile.y>>1);
      if (this.visible.has(parent)) {
        this.blendFrom(tile,[this.tiles.get(parent)],.5,(tile.x%2)*.5,(tile.y%2)*.5);
      } else if (tile.z < 14 && tile.material) {
        const children = [0,1,2,3].map(i => tileKey(tile.z+1,tile.x*2+i%2,tile.y*2+(i>>1)));
        if (children.every(k => this.visible.has(k))) this.blendFrom(tile,children.map(k => this.tiles.get(k)),2);
      }
      tile.mesh.visible = true;
      if (!tile.group.parent) this.root.add(tile.group);
    }
    this.visible = next;
    this.changed = true;
  }

  pump() {
    if (!this.workers.length) return;
    while (this.jobs.size < this.workers.length * 3 && this.queue.length) {
      const tile = this.queue.shift();
      if (tile.pending || (tile.attempted && performance.now() < tile.retryAt) || !this.wanted.has(tile.key))
        continue;
      const id = ++this.jobId;
      tile.job = id;
      tile.jobImagery = this.imagery;
      tile.pending = true;
      tile.attempted = true;
      tile.retryAt = Infinity;
      this.jobs.set(id, tile);
      const worker = this.workers.reduce((best,w) => w.tasks.size < best.tasks.size ? w : best);
      worker.tasks.add(id);
      worker.postMessage({
        type: 'tile',
        id,
        z: tile.z,
        x: tile.x,
        y: tile.y,
        imagery: this.imagery,
        compress: this.compress,
        // Collision shapes are only needed on the finest tiles, close to the aircraft.
        solid: tile.z === 14 || this.selectionQuality === 0,
        runways: tile.z < 12 ? [] : this.runwaysNear?.(tile) || [],
        exclusions: tile.z < 13 ? [] : this.exclusions.concat(this.clearings?.(tile) || []),
        // Landmark bridges within reach of the tile.
        spans: tile.z < 13 ? [] : (this.spans || []).filter((s) => Math.abs(s.lat - tile.space.lat) < 0.12 && Math.abs(s.lon - tile.space.lon) < 0.15),
      });
    }
  }

  // The mirror image that lights the aircraft and the water is small and blurred: draw
  // only large buildings, trees as cards and nothing smaller for it.
  // Returns a function that puts everything back.
  simplify() {
    const undo = [];
    for (const key of this.visible) {
      const tile = this.tiles.get(key), group = tile.details;
      if (!group?.visible) continue;
      group.userData.detail(0, false, 11, true);
      for (const mesh of group.children) {
        if (!mesh.visible || mesh === group.userData.crowns || mesh.geometry === group.userData.mesh) continue;
        mesh.visible = false;
        undo.push(mesh);
      }
    }
    return () => {
      for (const mesh of undo) mesh.visible = true;
      for (const tile of this.tiles.values()) tile.details && tile.redetail?.();
    };
  }

  // Shadows are drawn in a pass of their own, for which nothing may be left out.
  castScenery(on) {
    for (const tile of this.tiles.values())
      if (tile.details) for (const mesh of tile.details.children) mesh.castShadow = on && !mesh.userData.plain;
  }

  // Reject whole groups before Three walks individual buildings, trees and
  // traffic. The main camera cannot decide what casts a shadow or reflects.
  cullDetails(camera) {
    this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const key of this.visible) {
      const tile = this.tiles.get(key), group = tile.details;
      if (!group?.visible) continue;
      this.detailBounds.copy(group.userData.bounds).applyMatrix4(tile.group.matrix);
      if (!this.frustum.intersectsSphere(this.detailBounds)) {
        group.visible = false;
        this.hiddenDetails.push(group);
      }
    }
  }

  restoreDetails() {
    for (const group of this.hiddenDetails) group.visible = true;
    this.hiddenDetails.length = 0;
  }

  applyResult(result) {
    const tile = this.jobs.get(result.id);
    this.jobs.delete(result.id);
    if (!tile || tile.job !== result.id || this.tiles.get(tile.key) !== tile) {
      discard(result);
      return;
    }
    tile.pending = false;
    if (!this.wanted.has(tile.key) && !this.visible.has(tile.key) && !this.retiring.has(tile)) {
      discard(result);
      tile.attempted = false;
      return;
    }
    if (tile.jobImagery !== this.imagery) {
      // The settings changed while the worker was loading this tile. Keep its
      // previous visible map and schedule a replacement in the new mode.
      discard(result);
      tile.attempted = false;
      this.selectionTime = -Infinity;
      return;
    }
    if (result.error) {
      console.warn('Scenery tile fallback:', tile.key, result.error);
      this.postpone(tile);
      return;
    }
    if (!tile.dem || result.dem) {
      tile.heights = result.heights;
      tile.size = result.size;
      if (tile.mesh.geometry !== nothing) tile.mesh.geometry.dispose();
      tile.mesh.geometry = terrainGeometry(result.mesh);
    }
    const keepPhoto = tile.photo && tile.vector && !result.photo;
    if ((!tile.vector || result.vector) && !keepPhoto) {
      const visible = this.visible.has(tile.key);
      const initial = !tile.material && visible;
      // Hold just the old colour texture while an imagery upgrade fades in.
      const previous = visible && result.data && tile.material?.map;
      this.disposeTexture(tile, Boolean(previous));
      const { levels } = result;
      const texture = levels
        ? new THREE.CompressedTexture(levels, levels[0].width, levels[0].height, THREE.RGB_S3TC_DXT1_Format)
        : new THREE.Texture(result.texture);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.magFilter = THREE.LinearFilter;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.generateMipmaps = !levels;
      texture.anisotropy = 16;
      texture.needsUpdate = true;
      tile.material = result.data
        ? terrainMaterial(texture, surfaceTexture(result.data))
        : new THREE.MeshLambertMaterial({ map: texture, side: THREE.DoubleSide });
      tile.mesh.material = tile.material;
      tile.photo = result.photo;
      tile.sea = Boolean(result.data) && result.sea;
      tile.imagery = this.imagery;
      if (initial) this.blendFrom(tile,[{material:this.fallbackMaterial}],5);
      if (previous) {
        this.blendFrom(tile, [{ material: { map: previous } }], 1);
        tile.previousMap = previous;
      }
    } else {
      discard(result);
    }
    // Buildings and trees follow in the next frame, so that one frame never has to take
    // in all of a tile.
    if (result.vector && (result.dem || !tile.dem)) this.unfinished = { tile, details: result.details };
    this.changed = true;
    tile.dem ||= result.dem;
    tile.vector ||= result.vector;
    if (tile.vector && !this.visible.has(tile.key) && this.wanted.has(tile.key)) this.updateCoverage();
    if (!result.dem || !result.vector || !result.photo) {
      this.postpone(tile);
    } else tile.retryCount = 0;
  }

  applyDetails({ tile, details }) {
    if (this.tiles.get(tile.key) !== tile) return;
    {
      const previous = tile.details?.userData.transition;
      if (tile.details) {
        tile.group.remove(tile.details);
        tile.details.userData.dispose();
        tile.details = null;
      }
      if (details?.positions.length || details?.trees || details?.cars?.length || details?.lamps?.length) {
        tile.details = sceneryDetails(details);
        if (previous) tile.details.userData.transition.copy(previous);
        tile.group.add(tile.details);
      }
      tile.buildings = details?.buildings || 0;
      tile.solids = details?.solids || null;
      tile.trees = details?.trees || 0;
    }
    this.changed = true;
  }

  // Visible tiles with open sea.
  get sea() {
    return [...this.visible].map((key) => this.tiles.get(key)).filter((t) => t.sea && t.material);
  }

  // The tile's colour picture as something a plain canvas can draw, about as wide as asked.
  picture(tile, width) {
    const map = tile.material?.map;
    if (!map) return null;
    if (!map.isCompressedTexture) return map.image?.width ? map.image : null;
    const kept = map.userData,
      level = map.mipmaps.findLast((m) => m.width >= Math.min(width, 512)) ?? map.mipmaps[0];
    if (kept.picture?.width === level.width && kept.epoch === canvases.epoch) return kept.picture;
    const ctx = easel(level.width, level.height);
    ctx.putImageData(new ImageData(decodeLevel(level), level.width, level.height), 0, 0);
    kept.epoch = canvases.epoch;
    return (kept.picture = ctx.canvas);
  }

  disposeTexture(tile, keepMap = false) {
    if (!tile.material) return;
    this.finishBlend(tile);
    for (const [other,sources] of this.blending) if (sources.includes(tile)) this.finishBlend(other);
    const texture = tile.material.map;
    if (!keepMap) {
      texture.dispose();
      texture.image?.close?.();
    }
    const data = tile.material.userData.dataMap;
    if (data) {
      data.dispose();
      data.image?.close();
    }
    tile.material.dispose();
    tile.material = null;
  }

  // Approximate bytes of the terrain map and surface textures held by cached tiles.
  textureBytes() {
    const bytes = (t) => (t?.image ? t.image.width * t.image.height * (t.isCompressedTexture ? 0.5 : 4) * (4 / 3) : 0);
    let sum = 0;
    for (const tile of this.tiles.values()) sum += bytes(tile.material?.map) + bytes(tile.material?.userData.dataMap);
    return sum;
  }

  disposeTile(tile) {
    this.root.remove(tile.group);
    if (tile.mesh.geometry !== nothing) tile.mesh.geometry.dispose();
    tile.details?.userData.dispose();
    this.disposeTexture(tile);
    this.tiles.delete(tile.key);
  }

  update(frame, dt) {
    if (this.disposed || !Number.isFinite(frame.lat) || !Number.isFinite(frame.lon)) return;
    this.tick++;
    const imagery = frame.imagery === 'classic' ? 'classic' : 'enhanced';
    if (imagery !== this.imagery) {
      this.imagery = imagery;
      for (const tile of this.tiles.values()) {
        if (tile.imagery === imagery || tile.pending) continue;
        tile.attempted = false;
        tile.retryCount = 0;
      }
      this.selectionTime = -Infinity;
    }
    updateTerrainUniforms(frame, frame);
    const quality = clamp(Number(frame.quality ?? 1), 0, 2);
    const time = performance.now();
    if (this.workers.length < this.crew && time - this.failedAt >= this.workerWait) {
      this.workerWait = Math.min(WORKER_WAIT_MAX, this.workerWait * 2);
      this.hire();
      this.selectionTime = -Infinity;
    }
    const moved =
      Math.abs(frame.lat - this.selectionLat) * 111195 +
      Math.abs(frame.lon - this.selectionLon) * 111195 * Math.cos(frame.lat * RAD);
    if (
      time - this.selectionTime > 1500 ||
      moved > 260 ||
      Math.abs(frame.alt - this.selectionAltitude) > 250 ||
      quality !== this.selectionQuality ||
      frame.weather !== this.selectionWeather
    )
      this.select(frame, quality);
    // Integrate one finished mesh per frame so streamed tiles do not stall rendering.
    if (this.unfinished) {
      const rest = this.unfinished;
      this.unfinished = null;
      this.applyDetails(rest);
    } else if (this.results.length) this.applyResult(this.results.shift());
    this.pump();
    this.range += (this.targetRange-this.range) * (1-Math.exp(-dt * 1.7));
    for (const tile of this.blending.keys()) {
      const mix = tile.material.userData.blend.handoff.value;
      mix.w += dt / 1.2;
      if (mix.w >= 1) this.finishBlend(tile);
    }
    let terrain = 0,
      mapped = 0,
      buildings = 0,
      trees = 0;
    const cf = Math.cos(frame.lat * RAD), sf = Math.sin(frame.lat * RAD);
    const reach = [1300, 2000, 2700][quality],
      trim = [350, 500, 700][quality],
      least = [0.0034, 0.0024, 0.0017][quality];
    for (const key of this.visible) {
      const tile = this.tiles.get(key);
      placeTile(tile, frame, cf, sf);
      if (tile.details) {
        const transition = tile.details.userData.transition;
        transition.set(Math.min(1, transition.x + dt / 1.65), this.range, frame.alt);
        // A little slack stops a tile on the boundary from switching back and forth.
        const m = tile.group.matrix.elements,
          away = Math.hypot(m[12], m[13], m[14]);
        const edgeTo = (level, at) => tile.lod === level ? away < at * 1.12 : away < at;
        tile.lod = edgeTo(2, reach * .55) ? 2 : (tile.lod === 2 ? away < reach : edgeTo(1, reach)) ? 1 : 0;
        // Buildings under about two pixels are left out.
        const edge = Math.max(0, away - tile.space.span * 0.6);
        tile.boxes = tile.boxes ? edge > reach * .62 : edge > reach * .7;
        tile.redetail = () => tile.details.userData.detail(tile.lod, edge < trim, edge * least, tile.boxes);
        tile.redetail();
        tile.details.userData.streets(edge, terrainUniforms.uNight.value);
      }
      if (tile.dem) terrain++;
      if (tile.vector) mapped++;
      buildings += tile.buildings;
      trees += tile.trees;
    }
    for (const tile of this.retiring) {
      placeTile(tile, frame, cf, sf);
      const fade = tile.details?.userData.transition;
      if (fade && (fade.x = Math.max(0,fade.x - dt / 1.65)) > 0) continue;
      this.root.remove(tile.group);
      this.retiring.delete(tile);
    }
    forget(this, frame.room ?? 1);
    this.stats =
      `${terrain}/${this.visible.size} DEM · ${mapped} map · ${buildings} bldgs · ${trees} trees` +
      (this.jobs.size || this.queue.length ? ' · streaming' : this.workers.length ? '' : ' · fallback');
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const worker of this.workers) worker.terminate();
    this.workers.length = 0;
    this.retiring.clear();
    this.wanted.clear();
    for (const result of this.results) {
      discard(result);
    }
    this.jobs.clear();
    this.queue.length = this.results.length = 0;
    for (const tile of [...this.tiles.values()]) this.disposeTile(tile);
    this.visible.clear();
    this.fallbackMaterial.map.dispose();
    this.fallbackMaterial.dispose();
    this.scene.remove(this.root);
  }
}
