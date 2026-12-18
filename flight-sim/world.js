import * as THREE from 'three';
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
import { terrainMaterial, surfaceTexture, updateTerrainUniforms } from './terrain-material.js';

export const SCENERY_ATTRIBUTION =
  '© OpenStreetMap contributors · OpenFreeMap · © OpenMapTiles · Elevation: Mapzen/AWS Terrain Tiles · ' +
  'Imagery: Sentinel-2 cloudless – s2maps.eu by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016)';
const CACHE_LIMIT = 110;
const MAX_ACTIVE_REQUESTS = 6;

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
function placeTile(tile, frame) {
  const flat = frame.lat * RAD,
    tlat = tile.space.lat * RAD;
  const dlon = (tile.space.lon - frame.lon) * RAD;
  const cf = Math.cos(flat),
    sf = Math.sin(flat),
    ct = Math.cos(tlat),
    st = Math.sin(tlat);
  const cd = Math.cos(dlon),
    sd = Math.sin(dlon);
  const centre = frame.project(tile.space.lat, tile.space.lon, 0);
  tile.group.matrix.set(
    cd,
    ct * sd,
    st * sd,
    centre.x,
    -cf * sd,
    sf * st + cf * ct * cd,
    -sf * ct + cf * st * cd,
    centre.y,
    -sf * sd,
    sf * ct * cd - cf * st,
    sf * st * cd + cf * ct,
    centre.z,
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
    this.tick = 0;
    this.stats = 'Scenery preparing';
    this.fallbackMaterial = makeFallbackMaterial();
    this.detailMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.worker = null;
    try {
      this.worker = new Worker(new URL('./geo/tile-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        if (!this.disposed) this.results.push(e.data);
        else e.data.texture?.close();
      };
      this.worker.onerror = (e) => {
        console.warn('Scenery worker unavailable. Using terrain fallback.', e.message);
        this.worker.terminate();
        this.worker = null;
        for (const tile of this.jobs.values()) {
          tile.pending = false;
          tile.job = null;
        }
        this.queue.length = 0;
        this.jobs.clear();
      };
    } catch (error) {
      console.warn('Scenery worker unavailable. Using terrain fallback.', error);
    }
  }

  setExclusions(exclusions = []) {
    this.exclusions = exclusions
      .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon) && item.radius > 0)
      .map((item) => ({ lat: item.lat, lon: item.lon, radius: item.radius }));
    // Existing remote tiles can be refreshed when an airport or landmark appears.
    for (const tile of this.tiles.values()) {
      if (tile.z < 13) continue;
      if (tile.details) {
        tile.group.remove(tile.details);
        tile.details.geometry.dispose();
        tile.details = null;
      }
      tile.buildings = tile.trees = 0;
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
    tile.mesh.receiveShadow = true;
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
    const newVisible = new Set();
    const nextQueue = [];
    const visit = (z, unwrappedX, y) => {
      const n = 2 ** z;
      if (y < 0 || y >= n) return;
      const span = scale / n;
      const [ox, oy] = tileXY(frame.lat, frame.lon, z);
      const dx = Math.max(0, unwrappedX - ox, ox - unwrappedX - 1) * span;
      const dy = Math.max(0, y - oy, oy - y - 1) * span;
      const distance = Math.hypot(dx, dy);
      if (distance > radius) return;
      if (z < maxZ && span > Math.max(900, (distance + Math.max(0, altitude - 90) * 0.7) * lod)) {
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
      if (!this.visible.has(key)) this.root.add(tile.group);
      if (this.worker && !tile.pending && (!tile.attempted || performance.now() >= tile.retryAt)) {
        nextQueue.push({ tile, priority: distance + (tile.attempted ? 10000 : 0) });
      }
    };
    const [ox, oy] = tileXY(frame.lat, frame.lon, rootZ);
    const count = Math.ceil(radius / (scale / 2 ** rootZ)) + 1;
    for (let j = -count; j <= count; j++) {
      for (let i = -count; i <= count; i++) visit(rootZ, Math.floor(ox) + i, Math.floor(oy) + j);
    }
    for (const key of this.visible) {
      if (!newVisible.has(key)) this.root.remove(this.tiles.get(key).group);
    }
    this.visible = newVisible;
    this.queue = nextQueue.sort((a, b) => a.priority - b.priority).map((item) => item.tile);
    this.selectionLat = frame.lat;
    this.selectionLon = frame.lon;
    this.selectionAltitude = frame.alt;
    this.selectionQuality = quality;
    this.selectionWeather = frame.weather;
    this.selectionTime = performance.now();
  }

  pump() {
    if (!this.worker) return;
    while (this.jobs.size < MAX_ACTIVE_REQUESTS && this.queue.length) {
      const tile = this.queue.shift();
      if (tile.pending || (tile.attempted && performance.now() < tile.retryAt) || !this.visible.has(tile.key))
        continue;
      const id = ++this.jobId;
      tile.job = id;
      tile.pending = true;
      tile.attempted = true;
      tile.retryAt = Infinity;
      this.jobs.set(id, tile);
      this.worker.postMessage({
        type: 'tile',
        id,
        z: tile.z,
        x: tile.x,
        y: tile.y,
        exclusions: this.exclusions,
      });
    }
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
    if (!tile.vector || result.vector) {
      this.disposeTexture(tile);
      const texture = new THREE.Texture(result.texture);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.magFilter = THREE.LinearFilter;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.generateMipmaps = true;
      texture.anisotropy = 4;
      texture.needsUpdate = true;
      tile.material = result.data
        ? terrainMaterial(texture, surfaceTexture(result.data))
        : new THREE.MeshLambertMaterial({ map: texture, side: THREE.DoubleSide });
      tile.mesh.material = tile.material;
    } else {
      result.texture.close();
      result.data?.close();
    }
    if (result.vector && (result.dem || !tile.dem)) {
      if (tile.details) {
        tile.group.remove(tile.details);
        tile.details.geometry.dispose();
        tile.details = null;
      }
      const details = result.details;
      if (details?.positions.length) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(details.positions, 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(details.colors, 3));
        geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
        tile.details = new THREE.Mesh(geometry, this.detailMaterial);
        tile.details.receiveShadow = true;
        tile.group.add(tile.details);
      }
      tile.buildings = details?.buildings || 0;
      tile.trees = details?.trees || 0;
    }
    tile.dem ||= result.dem;
    tile.vector ||= result.vector;
    if (!result.dem || !result.vector) {
      tile.retryAt = performance.now() + 20000 * Math.min(6, 2 ** tile.retryCount++);
    } else tile.retryCount = 0;
  }

  disposeTexture(tile) {
    if (!tile.material) return;
    const texture = tile.material.map;
    texture.dispose();
    texture.image?.close();
    const data = tile.material.userData.dataMap;
    if (data) {
      data.dispose();
      data.image?.close();
    }
    tile.material.dispose();
    tile.material = null;
  }

  disposeTile(tile) {
    this.root.remove(tile.group);
    tile.mesh.geometry.dispose();
    tile.details?.geometry.dispose();
    this.disposeTexture(tile);
    this.tiles.delete(tile.key);
  }

  update(frame, dt) {
    if (this.disposed || !Number.isFinite(frame.lat) || !Number.isFinite(frame.lon)) return;
    this.tick++;
    updateTerrainUniforms(frame, frame);
    const quality = clamp(Number(frame.quality ?? 1), 0, 2);
    const time = performance.now();
    const moved =
      Math.abs(frame.lat - this.selectionLat) * 111195 +
      Math.abs(frame.lon - this.selectionLon) * 111195 * Math.cos(frame.lat * RAD);
    if (
      time - this.selectionTime > 1500 ||
      moved > 500 ||
      Math.abs(frame.alt - this.selectionAltitude) > 250 ||
      quality !== this.selectionQuality ||
      frame.weather !== this.selectionWeather
    )
      this.select(frame, quality);
    // Integrate one finished mesh per frame so streamed tiles do not stall rendering.
    if (this.results.length) this.applyResult(this.results.shift());
    this.pump();
    let terrain = 0,
      mapped = 0,
      buildings = 0,
      trees = 0;
    for (const key of this.visible) {
      const tile = this.tiles.get(key);
      placeTile(tile, frame);
      if (tile.dem) terrain++;
      if (tile.vector) mapped++;
      buildings += tile.buildings;
      trees += tile.trees;
    }
    if (this.tiles.size > CACHE_LIMIT) {
      const stale = [...this.tiles.values()]
        .filter((tile) => !this.visible.has(tile.key) && !tile.pending)
        .sort((a, b) => a.lastUsed - b.lastUsed);
      while (this.tiles.size > CACHE_LIMIT && stale.length) this.disposeTile(stale.shift());
    }
    this.stats =
      `${terrain}/${this.visible.size} DEM · ${mapped} map · ${buildings} bldgs · ${trees} trees` +
      (this.jobs.size || this.queue.length ? ' · streaming' : this.worker ? '' : ' · fallback');
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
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
    this.detailMaterial.dispose();
    this.scene.remove(this.root);
  }
}
