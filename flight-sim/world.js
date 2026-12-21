import { readyCoverage } from './geo/coverage.js';
import { sceneryDetails } from './geo/streaming.js';
import * as THREE from 'three';
import { LAYER } from './depth.js';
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
const CACHE_LIMIT = 156;
// GPU memory that tiles not drawn this frame may keep, by terrain quality. The
// cache can hold well over a hundred tiles with 1024 px maps, buildings and
// trees; keeping all of them on the GPU exhausted video memory and lost the
// WebGL context while new terrain streamed in. Released tiles keep their
// images and arrays, so three uploads them again if they come back into view.
const HIDDEN_BUDGET = [40, 80, 128].map((mb) => mb * 2 ** 20);
const textureBytes = (texture) => {
  const image = texture?.image;
  return image ? (image.width || 0) * (image.height || 0) * 4 * (texture.generateMipmaps ? 4 / 3 : 1) : 0;
};

function makeTerrainGeometry(tile, heights, size) {
  const { space } = tile;
  const positions = [],
    uv = [],
    indices = [],
    skirtNormals = [];
  const side = size - 1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / side,
        v = y / side;
      positions.push(...space.point(u, v, heights[y * size + x]));
      uv.push(u, v);
      if (x < side && y < side) {
        const a = y * size + x,
          b = a + 1,
          c = a + size,
          d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  // Drop skirts below neighbouring tiles to close differences in LOD sampling.
  const depth = clamp(space.span * 0.009, 14, 900);
  const edges = [(i) => [i, 0], (i) => [side, i], (i) => [side - i, side], (i) => [0, side - i]];
  for (const edge of edges) {
    let last = -1;
    for (let i = 0; i < size; i++) {
      const [x, y] = edge(i),
        u = x / side,
        v = y / side,
        h = heights[y * size + x];
      const start = positions.length / 3;
      positions.push(...space.point(u, v, h), ...space.point(u, v, h - depth));
      uv.push(u, v, u, v);
      skirtNormals.push([start, y * size + x]);
      if (last >= 0) indices.push(last, start, last + 1, start, start + 1, last + 1);
      last = start;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Shade skirts consistently with the attached landscape. This removes dark
  // outlines across steep slopes when two different terrain resolutions meet.
  const normals = geometry.getAttribute('normal');
  for (const [start, source] of skirtNormals) {
    for (let i = start; i <= start + 1; i++)
      normals.setXYZ(i, normals.getX(source), normals.getY(source), normals.getZ(source));
  }
  geometry.computeBoundingSphere();
  return geometry;
}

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

export class World {
  constructor(scene) {
    this.scene = scene;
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
    const count = clamp(Math.floor((navigator.hardwareConcurrency || 4) / 2), 2, 4);
    for (let i = 0; i < count; i++) {
      try {
        const worker = new Worker(new URL('./geo/tile-worker.js', import.meta.url), { type:'module', name:'Scenery ' + i });
        worker.tasks = new Set();
        worker.onmessage = ({data}) => {
          worker.tasks.delete(data.id);
          if (!this.disposed) this.results.push(data);
          else {
            data.texture?.close();
            data.data?.close();
          }
        };
        worker.onerror = e => {
          console.warn('Scenery worker unavailable', e.message);
          worker.terminate();
          this.workers = this.workers.filter(w => w !== worker);
          for (const id of worker.tasks) {
            const tile = this.jobs.get(id);
            this.jobs.delete(id);
            if (tile?.job !== id) continue;
            tile.pending = tile.attempted = false;
            tile.job = null;
          }
          this.selectionTime = -Infinity;
        };
        this.workers.push(worker);
      } catch (error) {
        console.warn('Scenery worker unavailable', error);
        break;
      }
    }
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
      if (tile && (tile.dem || this.visible.has(tile.key))) {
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
    tile.heights = new Float32Array(tile.size * tile.size);
    for (let j = 0; j < tile.size; j++) {
      for (let i = 0; i < tile.size; i++) {
        tile.heights[j * tile.size + i] = this.ground(...space.geo(i / (tile.size - 1), j / (tile.size - 1)));
      }
    }
    tile.group.matrixAutoUpdate = false;
    tile.group.name = `Scenery ${tile.key}`;
    tile.mesh = new THREE.Mesh(makeTerrainGeometry(tile, tile.heights, tile.size), this.fallbackMaterial);
    tile.mesh.matrixAutoUpdate = false; // The parent tile supplies the transform.
    tile.mesh.receiveShadow = tile.mesh.castShadow = true;
    tile.mesh.userData.layer = LAYER.terrain;
    tile.group.add(tile.mesh);
    this.tiles.set(tile.key, tile);
    return tile;
  }

  select(frame, quality) {
    const scale = CIRCUMFERENCE * Math.max(0.075, Math.cos(clamp(frame.lat, -85, 85) * RAD));
    const altitude = Math.max(0, frame.alt - this.ground(frame.lat, frame.lon));
    const horizon = Math.sqrt(altitude * (2 * RADIUS + altitude));
    const weatherScale = frame.weather === 'fog' ? 0.45 : frame.weather === 'storm' ? 0.72 : 1;
    const radius = clamp((horizon + 48000) * weatherScale, 30000, 620000);
    const rootZ = clamp(Math.floor(Math.log2(scale / radius)), 3, 8);
    const maxZ = quality === 0 ? 13 : 14;
    const lod = quality === 2 ? 1.5 : quality === 1 ? 2.15 : 2.7;
    // Bound the extra ring by local Mercator tile width near the poles.
    const unit = Math.min(1, scale / (8192 * 3000));
    const far = [5400,7900,11200][quality] * unit * weatherScale;
    const near = [0,2200,3100][quality] * unit * weatherScale;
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
    this.wanted = newVisible;
    this.updateCoverage();
    this.queue = nextQueue.sort((a, b) => a.priority - b.priority).map((item) => item.tile);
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
      tile.previousMap.image?.close();
      tile.previousMap = null;
    }
    const blend = tile.material.userData.blend;
    blend.handoff.value.w = 1;
    for (let i=0;i<4;i++) blend['prior'+i].value = tile.material.map;
  }

  updateCoverage() {
    const next = readyCoverage(this.wanted, this.visible, this.tiles, this.imagery);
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
        // Collision shapes are only needed on the finest tiles, close to the aircraft.
        solid: tile.z === 14 || this.selectionQuality === 0,
        runways: tile.z < 12 ? [] : this.runwaysNear?.(tile) || [],
        exclusions: tile.z < 13 ? [] : this.exclusions.concat(this.clearings?.(tile) || []),
        // Landmark bridges within reach of the tile.
        spans: tile.z < 13 ? [] : (this.spans || []).filter((s) => Math.abs(s.lat - tile.space.lat) < 0.12 && Math.abs(s.lon - tile.space.lon) < 0.15),
      });
    }
  }

  castScenery(on) {
    this.drawingShadows = true;
    for (const tile of this.tiles.values())
      if (tile.details) for (const mesh of tile.details.children) mesh.castShadow = on && !mesh.userData.plain;
  }

  // Reject whole groups before Three walks individual buildings, trees and
  // traffic. The main camera cannot decide what casts a shadow or reflects.
  cullDetails(camera) {
    if (this.drawingShadows) return;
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
      result.texture?.close();
      result.data?.close();
      return;
    }
    tile.pending = false;
    if (!this.wanted.has(tile.key) && !this.visible.has(tile.key) && !this.retiring.has(tile)) {
      result.texture?.close();
      result.data?.close();
      tile.attempted = false;
      return;
    }
    if (tile.jobImagery !== this.imagery) {
      // The settings changed while the worker was loading this tile. Keep its
      // previous visible map and schedule a replacement in the new mode.
      result.texture?.close();
      result.data?.close();
      tile.attempted = false;
      this.selectionTime = -Infinity;
      return;
    }
    if (result.error) {
      console.warn('Scenery tile fallback:', tile.key, result.error);
      tile.retryAt = performance.now() + 20000 * Math.min(6, 2 ** tile.retryCount++);
      return;
    }
    if (!tile.dem || result.dem) {
      tile.heights = result.heights;
      tile.size = result.size;
      tile.mesh.geometry.dispose();
      tile.mesh.geometry = makeTerrainGeometry(tile, result.heights, result.size);
    }
    const keepPhoto = tile.photo && tile.vector && !result.photo;
    if ((!tile.vector || result.vector) && !keepPhoto) {
      const visible = this.visible.has(tile.key);
      const initial = !tile.material && visible;
      // Hold just the old colour texture while an imagery upgrade fades in.
      const previous = visible && result.data && tile.material?.map;
      this.disposeTexture(tile, Boolean(previous));
      const texture = new THREE.Texture(result.texture);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.magFilter = THREE.LinearFilter;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.generateMipmaps = true;
      texture.anisotropy = 16;
      texture.needsUpdate = true;
      tile.material = result.data
        ? terrainMaterial(texture, surfaceTexture(result.data))
        : new THREE.MeshLambertMaterial({ map: texture, side: THREE.DoubleSide });
      tile.mesh.material = tile.material;
      tile.photo = result.photo;
      tile.imagery = this.imagery;
      if (initial) this.blendFrom(tile,[{material:this.fallbackMaterial}],5);
      if (previous) {
        this.blendFrom(tile, [{ material: { map: previous } }], 1);
        tile.previousMap = previous;
      }
    } else {
      result.texture.close();
      result.data?.close();
    }
    if (result.vector && (result.dem || !tile.dem)) {
      const previous = tile.details?.userData.transition;
      if (tile.details) {
        tile.group.remove(tile.details);
        tile.details.userData.dispose();
        tile.details = null;
      }
      const details = result.details;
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
    tile.dem ||= result.dem;
    tile.vector ||= result.vector;
    if (tile.vector && !this.visible.has(tile.key) && this.wanted.has(tile.key)) this.updateCoverage();
    if (!result.dem || !result.vector || !result.photo) {
      tile.retryAt = performance.now() + 20000 * Math.min(6, 2 ** tile.retryCount++);
    } else tile.retryCount = 0;
  }

  disposeTexture(tile, keepMap = false) {
    if (!tile.material) return;
    this.finishBlend(tile);
    for (const [other,sources] of this.blending) if (sources.includes(tile)) this.finishBlend(other);
    const texture = tile.material.map;
    if (!keepMap) {
      texture.dispose();
      texture.image?.close();
    }
    const data = tile.material.userData.dataMap;
    if (data) {
      data.dispose();
      data.image?.close();
    }
    tile.material.dispose();
    tile.material = null;
  }

  // Release GPU copies of the least recently drawn hidden tiles beyond budget.
  trimGPU(budget) {
    const sampled = new Set([...this.blending.values()].flat());
    const hidden = [];
    for (const tile of this.tiles.values()) {
      if (!tile.resident) continue;
      if (this.visible.has(tile.key) || this.retiring.has(tile) || sampled.has(tile) || this.blending.has(tile)) continue;
      hidden.push(tile);
    }
    hidden.sort((a, b) => b.lastUsed - a.lastUsed);
    let kept = 0;
    for (const tile of hidden) {
      const bytes =
        textureBytes(tile.material?.map) + textureBytes(tile.material?.userData.dataMap) + (tile.details?.userData.bytes || 0);
      if ((kept += bytes) <= budget) continue;
      this.releaseGPU(tile);
    }
  }

  // Approximate GPU bytes held by terrain maps and scenery that may be uploaded.
  gpuBytes() {
    let sum = 0;
    for (const tile of this.tiles.values())
      if (tile.resident)
        sum += textureBytes(tile.material?.map) + textureBytes(tile.material?.userData.dataMap) + (tile.details?.userData.bytes || 0);
    return sum;
  }

  releaseGPU(tile) {
    tile.resident = false;
    tile.material?.map?.dispose();
    tile.material?.userData.dataMap?.dispose();
    tile.mesh.geometry.dispose();
    tile.details?.userData.release();
  }

  disposeTile(tile) {
    this.root.remove(tile.group);
    tile.mesh.geometry.dispose();
    tile.details?.userData.dispose();
    this.disposeTexture(tile);
    this.tiles.delete(tile.key);
  }

  update(frame, dt) {
    if (this.disposed || !Number.isFinite(frame.lat) || !Number.isFinite(frame.lon)) return;
    this.tick++;
    this.drawingShadows = false;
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
    if (this.results.length) this.applyResult(this.results.shift());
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
      tile.resident = true;
      placeTile(tile, frame, cf, sf);
      if (tile.details) {
        const transition = tile.details.userData.transition;
        transition.set(Math.min(1, transition.x + dt / 1.65), this.range, frame.alt);
        // A little slack stops a tile on the boundary from switching back and forth.
        const m = tile.group.matrix.elements,
          away = Math.hypot(m[12], m[13], m[14]);
        if (away < reach) tile.sharp = true;
        else if (away > reach * 1.12) tile.sharp = false;
        // Buildings under about two pixels are left out.
        const edge = Math.max(0, away - tile.space.span * 0.6);
        tile.details.userData.detail(tile.sharp, edge < trim, edge * least);
        tile.details.userData.streets(edge, terrainUniforms.uNight.value);
      }
      if (tile.dem) terrain++;
      if (tile.vector) mapped++;
      buildings += tile.buildings;
      trees += tile.trees;
    }
    for (const tile of this.retiring) {
      tile.resident = true;
      placeTile(tile, frame, cf, sf);
      const fade = tile.details?.userData.transition;
      if (fade && (fade.x = Math.max(0,fade.x - dt / 1.65)) > 0) continue;
      this.root.remove(tile.group);
      this.retiring.delete(tile);
    }
    const limit = Math.max(CACHE_LIMIT, this.wanted.size + 16);
    if (this.tiles.size > limit && (this.tick % 15 === 0 || this.tiles.size > limit + 32)) {
      const sampled = new Set([...this.blending.values()].flat());
      const stale = [...this.tiles.values()]
        .filter((tile) => !this.visible.has(tile.key) && !this.wanted.has(tile.key) && !this.retiring.has(tile) && !sampled.has(tile) && !tile.pending)
        .sort((a, b) => a.lastUsed - b.lastUsed);
      const remove = Math.min(stale.length, this.tiles.size - limit, 8);
      for (let i = 0; i < remove; i++) this.disposeTile(stale[i]);
    }
    if (this.tick % 10 === 0) this.trimGPU(HIDDEN_BUDGET[quality]);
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
      result.texture?.close();
      result.data?.close();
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
