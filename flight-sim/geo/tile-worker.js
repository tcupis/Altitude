import { loadBuildingHeights, buildingHeight as lidarHeight } from './heights.js';
const lidar = loadBuildingHeights();
import earcut from './earcut.js';
import { decodeTile } from './mvt.js';
import {
  seededRandom,
  tileSpace,
  tileKey,
  sampleGrid,
  sampleSurface,
  fallbackHeight,
  flattenHeight,
  airportBlend,
  longitudeDelta,
  clamp,
  AIRPORT,
  tileXY,
} from './geodesy.js';
import { SEED_VECTOR, SEED_DEM } from './seed-index.js';

const TERRARIUM = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/';
const TILE_JSON = 'https://tiles.openfreemap.org/planet';
// Sentinel-2 cloudless 2016 by EOX IT Services GmbH (CC BY 4.0). Real 10 m data
// stops at zoom 13; deeper tiles crop and enlarge their zoom-13 parent.
const IMAGERY = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/';
const IMAGERY_ZOOM = 13;
const IMAGERY_CACHE_LIMIT = 48;
const imageryCache = new Map();
const DEM_CACHE_LIMIT = 72;
const demCache = new Map();
let vectorTemplate;
let vectorTemplatePromise;

async function response(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const result = await fetch(url, { signal: controller.signal });
    if (!result.ok) throw new Error(`Tile returned ${result.status}`);
    // Consume the complete body while the abort signal is still active.
    const bytes = await result.arrayBuffer();
    return new Response(bytes, {
      headers: { 'Content-Type': result.headers.get('Content-Type') || 'application/octet-stream' },
    });
  } finally {
    clearTimeout(timer);
  }
}

// Resolves to { bitmap, sx, sy, size } (a source rectangle) or null when unavailable.
async function imagery(z, x, y) {
  const iz = Math.min(z, IMAGERY_ZOOM),
    shift = z - iz,
    ix = x >> shift,
    iy = y >> shift,
    key = `${iz}/${ix}/${iy}`;
  let entry = imageryCache.get(key);
  if (!entry) {
    entry = response(`${IMAGERY}${iz}/${iy}/${ix}.jpg`)
      .then((r) => r.blob())
      .then((blob) => createImageBitmap(blob));
    entry.catch(() => imageryCache.delete(key));
    imageryCache.set(key, entry);
    if (imageryCache.size > IMAGERY_CACHE_LIMIT) {
      const oldest = imageryCache.keys().next().value;
      imageryCache.get(oldest).then((b) => b.close(), () => {});
      imageryCache.delete(oldest);
    }
  } else {
    imageryCache.delete(key);
    imageryCache.set(key, entry);
  }
  const bitmap = await entry;
  const size = bitmap.width >> shift;
  return { bitmap, sx: (x - (ix << shift)) * size, sy: (y - (iy << shift)) * size, size };
}

async function template() {
  if (vectorTemplate) return vectorTemplate;
  if (!vectorTemplatePromise) {
    vectorTemplatePromise = response(TILE_JSON)
      .then((result) => result.json())
      .then((json) => {
        vectorTemplate = json.tiles[0];
        return vectorTemplate;
      })
      .finally(() => {
        vectorTemplatePromise = null;
      });
  }
  return vectorTemplatePromise;
}

async function vectorTile(z, x, y) {
  const key = tileKey(z, x, y);
  let result;
  if (SEED_VECTOR.has(key)) {
    try {
      result = await response(new URL(`seed/vector/${key}.pbf`, import.meta.url));
    } catch {}
  }
  if (!result) {
    const url = (await template()).replace('{z}', z).replace('{x}', x).replace('{y}', y);
    result = await response(url);
  }
  let buffer = await result.arrayBuffer();
  const signature = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (signature[0] === 31 && signature[1] === 139) {
    buffer = await new Response(
      new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer();
  }
  return decodeTile(buffer);
}

async function fetchDEM(z, x, y) {
  const key = tileKey(z, x, y);
  let result;
  if (SEED_DEM.has(key)) {
    try {
      result = await response(new URL(`seed/dem/${key}.png`, import.meta.url));
    } catch {}
  }
  if (!result) result = await response(`${TERRARIUM}${key}.png`);
  const bitmap = await createImageBitmap(await result.blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const heights = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = rgba[i * 4] * 256 + rgba[i * 4 + 1] + rgba[i * 4 + 2] / 256 - 32768;
  }
  return { heights, size: canvas.width };
}

function getDEM(z, x, y) {
  const key = tileKey(z, x, y);
  if (demCache.has(key)) {
    const existing = demCache.get(key);
    demCache.delete(key);
    demCache.set(key, existing);
    return existing;
  }
  const pending = fetchDEM(z, x, y).catch((error) => {
    if (demCache.get(key) === pending) demCache.delete(key);
    throw error;
  });
  demCache.set(key, pending);
  while (demCache.size > DEM_CACHE_LIMIT) demCache.delete(demCache.keys().next().value);
  return pending;
}

function path(ctx, paths, size, close) {
  ctx.beginPath();
  for (const ring of paths) {
    if (!ring.length) continue;
    ctx.moveTo(ring[0][0] * size, ring[0][1] * size);
    for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i][0] * size, ring[i][1] * size);
    if (close) ctx.closePath();
  }
}

const LANDCOVER = {
  wood: '#405e36',
  grass: '#78904c',
  farmland: '#a5a06b',
  sand: '#c2b89d',
  wetland: '#647e6a',
  ice: '#d4e1e3',
  rock: '#89847c',
};
const LANDUSE = {
  residential: '#a4a18a',
  industrial: '#a4a39b',
  commercial: '#a7a393',
  retail: '#a9a597',
  farmland: '#a6a169',
  farmyard: '#9f9b77',
  cemetery: '#7e9060',
  pitch: '#5e8745',
  stadium: '#818b76',
  school: '#9c9d87',
  hospital: '#b2ae9b',
  quarry: '#b5ac96',
  railway: '#87867b',
  military: '#83916d',
  allotments: '#87914f',
};
const ROAD = {
  motorway: 21,
  trunk: 14,
  primary: 11,
  secondary: 9,
  tertiary: 7,
  minor: 5.5,
  service: 3.5,
  residential: 5.5,
  track: 2.5,
  path: 1.5,
  rail: 3.4,
  transit: 3.4,
};

function paintPolygons(ctx, features, size, color) {
  for (const feature of features || []) {
    if (feature.type !== 3) continue;
    const fill = color(feature);
    if (!fill) continue;
    path(ctx, feature.paths, size, true);
    ctx.fillStyle = fill;
    ctx.fill('evenodd');
  }
}

function paintTerrain(z, x, y, space, rawHeights, layers, hasDEM, photo) {
  const size = z === 14 ? 768 : z >= 10 ? 512 : 256;
  const canvas = new OffscreenCanvas(size, size),
    ctx = canvas.getContext('2d');
  const baseSize = 128;
  const base = new OffscreenCanvas(baseSize, baseSize),
    baseCtx = base.getContext('2d');
  const pixels = baseCtx.createImageData(baseSize, baseSize);
  const sea = baseCtx.createImageData(baseSize, baseSize);
  let seaPixels = 0;
  const random = seededRandom(z * 1000003 + x * 1297 + y);
  const lat = Math.abs(space.lat);
  for (let py = 0; py < baseSize; py++) {
    for (let px = 0; px < baseSize; px++) {
      const h = rawHeights(px / (baseSize - 1), py / (baseSize - 1));
      const noise = (random() - 0.5) * 15;
      const field = 9 * Math.sin((px / baseSize + x) * 17) * Math.cos((py / baseSize + y) * 19);
      let r = 112,
        g = 133,
        b = 74;
      if (lat < 35 && lat > 15) {
        r = 140;
        g = 138;
        b = 95;
      }
      if (h > 1200) {
        const amount = clamp((h - 1200) / 1600, 0, 1);
        r += 34 * amount;
        g -= 17 * amount;
        b += 22 * amount;
      }
      if (h > 3000 || lat > 74) {
        const amount = clamp(Math.max((h - 3000) / 1700, (lat - 74) / 10), 0, 1);
        r += (213 - r) * amount;
        g += (220 - g) * amount;
        b += (222 - b) * amount;
      }
      const i = (py * baseSize + px) * 4;
      if (hasDEM && h < -1) {
        r = 42;
        g = 87;
        b = 108;
        sea.data[i] = 255;
        seaPixels++;
      }
      sea.data[i + 3] = 255;
      pixels.data[i] = r + noise + field;
      pixels.data[i + 1] = g + noise + field;
      pixels.data[i + 2] = b + noise + field * 0.5;
      pixels.data[i + 3] = 255;
    }
  }
  baseCtx.putImageData(pixels, 0, 0);
  ctx.drawImage(base, 0, 0, size, size);
  if (photo) {
    // Sentinel-2 composites are dark and saturated next to the sky and models.
    ctx.filter = 'brightness(1.16) saturate(0.82) contrast(1.06)';
    ctx.imageSmoothingQuality = 'high';
    try {
      ctx.drawImage(photo.bitmap, photo.sx, photo.sy, photo.size, photo.size, 0, 0, size, size);
    } catch {
      photo = null; // evicted from the cache meanwhile: keep the painted cover
    }
    ctx.filter = 'none';
  }
  // The special airport's runways, taxiways and structures are supplied separately.
  const [nwX, nwY] = tileXY(AIRPORT.maxLat, AIRPORT.minLon, z);
  const [seX, seY] = tileXY(AIRPORT.minLat, AIRPORT.maxLon, z);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, size, size);
  ctx.rect((nwX - x) * size, (nwY - y) * size, (seX - nwX) * size, (seY - nwY) * size);
  ctx.clip('evenodd');
  if (!photo) {
    paintPolygons(ctx, layers.landuse, size, (f) => LANDUSE[f.properties.class]);
    paintPolygons(ctx, layers.park, size, () => '#789052');
    paintPolygons(ctx, layers.landcover, size, (f) => LANDCOVER[f.properties.class]);
  }
  paintPolygons(ctx, layers.water, size, () => '#386d87');
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const river of layers.waterway || []) {
    if (river.type !== 2 || river.properties.brunnel === 'tunnel') continue;
    path(ctx, river.paths, size, false);
    ctx.strokeStyle = '#477789';
    ctx.lineWidth = Math.max(0.75, ((river.properties.class === 'river' ? 8 : 2.5) / space.span) * size);
    ctx.stroke();
  }
  paintPolygons(ctx, layers.aeroway, size, (f) => (f.properties.class === 'runway' ? '#797d7c' : '#9b9b8f'));
  for (const taxiway of layers.aeroway || []) {
    if (taxiway.type !== 2) continue;
    path(ctx, taxiway.paths, size, false);
    ctx.strokeStyle = '#8b8c85';
    ctx.lineWidth = Math.max(0.8, ((taxiway.properties.class === 'runway' ? 45 : 15) / space.span) * size);
    ctx.stroke();
  }
  const roads = (layers.transportation || []).filter(
    (f) => f.type === 2 && ROAD[f.properties.class] && f.properties.brunnel !== 'tunnel',
  );
  roads.sort((a, b) => ROAD[a.properties.class] - ROAD[b.properties.class]);
  // Over imagery the mapped roads sharpen what the 10 m photo blurs, so soften them.
  if (photo) ctx.globalAlpha = 0.72;
  for (const road of roads) {
    const cls = road.properties.class;
    if ((cls === 'path' || cls === 'track') && z < 13) continue;
    const width = Math.max(z >= 13 ? 0.75 : 0.65, (ROAD[cls] / space.span) * size);
    path(ctx, road.paths, size, false);
    ctx.strokeStyle = cls === 'rail' || cls === 'transit' ? '#5e5d54' : '#716f65';
    ctx.lineWidth = width + Math.min(1.2, width * 0.22);
    ctx.stroke();
    ctx.strokeStyle = ROAD[cls] >= 11 ? '#c0b8a0' : cls === 'track' || cls === 'path' ? '#9e977a' : '#a5a49a';
    ctx.lineWidth = width;
    ctx.stroke();
  }
  if (photo) ctx.globalAlpha = 0.35;
  paintPolygons(ctx, layers.building, size, () => '#90887d');
  ctx.globalAlpha = 1;
  ctx.restore();
  // A fine-grained, low-contrast colour breakup removes the flat map appearance.
  const noiseCanvas = new OffscreenCanvas(128, 128),
    noiseCtx = noiseCanvas.getContext('2d');
  const grain = noiseCtx.createImageData(128, 128);
  for (let i = 0; i < grain.data.length; i += 4) {
    const shade = random() > 0.5 ? 255 : 0;
    grain.data[i] = grain.data[i + 1] = grain.data[i + 2] = shade;
    grain.data[i + 3] = Math.round(random() * (photo ? 12 : 22));
  }
  noiseCtx.putImageData(grain, 0, 0);
  ctx.fillStyle = ctx.createPattern(noiseCanvas, 'repeat');
  ctx.fillRect(0, 0, size, size);
  const data = paintData(z, x, y, space, size >> 1, layers, seaPixels ? sea : null);
  return { texture: canvas.transferToImageBitmap(), data };
}

const VEGETATION = { wood: 255, grass: 170, wetland: 140, farmland: 110, sand: 20, rock: 30 };
const URBAN = { residential: 60, industrial: 70, commercial: 70, retail: 70, farmland: 110, allotments: 120 };
const GLOW = { motorway: 210, trunk: 190, primary: 170, secondary: 135, tertiary: 115, minor: 80, residential: 80, service: 45 };
// Per-tile surface data for the terrain shader, in linear channels:
// R water (polygons, rivers and DEM sea), G night lighting (roads and buildings),
// B vegetation (255 wood, 170 grass, 110 fields, 60 built-up).
function paintData(z, x, y, space, size, layers, sea) {
  const canvas = new OffscreenCanvas(size, size),
    ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  const blue = (v) => (v ? `rgb(0,0,${v})` : null);
  paintPolygons(ctx, layers.landuse, size, (f) => blue(URBAN[f.properties.class]));
  paintPolygons(ctx, layers.park, size, () => blue(170));
  paintPolygons(ctx, layers.landcover, size, (f) => blue(VEGETATION[f.properties.class]));
  ctx.globalCompositeOperation = 'lighter';
  if (sea) {
    const grid = new OffscreenCanvas(sea.width, sea.height);
    grid.getContext('2d').putImageData(sea, 0, 0);
    ctx.drawImage(grid, 0, 0, size, size);
  }
  paintPolygons(ctx, layers.water, size, () => '#f00');
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const river of layers.waterway || []) {
    if (river.type !== 2 || river.properties.brunnel === 'tunnel') continue;
    path(ctx, river.paths, size, false);
    ctx.strokeStyle = '#f00';
    ctx.lineWidth = Math.max(0.75, ((river.properties.class === 'river' ? 8 : 2.5) / space.span) * size);
    ctx.stroke();
  }
  for (const road of layers.transportation || []) {
    const glow = GLOW[road.properties.class];
    if (road.type !== 2 || !glow || road.properties.brunnel === 'tunnel') continue;
    path(ctx, road.paths, size, false);
    ctx.strokeStyle = `rgb(0,${glow},0)`;
    ctx.lineWidth = Math.max(0.8, ((ROAD[road.properties.class] * 1.6) / space.span) * size);
    ctx.stroke();
  }
  paintPolygons(ctx, layers.building, size, () => 'rgb(0,48,0)');
  return canvas.transferToImageBitmap();
}

function ringArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum * 0.5;
}

function ringsToPolygons(paths) {
  const polygons = [];
  let orientation;
  for (const ring of paths) {
    const area = ringArea(ring);
    if (ring.length < 3 || Math.abs(area) < 1e-12) continue;
    if (orientation === undefined) orientation = Math.sign(area);
    if (Math.sign(area) === orientation || !polygons.length) polygons.push([ring]);
    else polygons.at(-1).push(ring);
  }
  return polygons;
}

function inRing(u, v, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i],
      [bx, by] = ring[j];
    if (ay > v !== by > v && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function srgb(value) {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}
function rgb(r, g, b) {
  return [srgb(r / 255), srgb(g / 255), srgb(b / 255)];
}

function buildDetails(z, x, y, space, height, layers, exclusions) {
  if (z < 13) return null;
  const vertices = [],
    colors = [];
  const random = seededRandom(x * 24131 + y * 113 + z * 326);
  function triangle(a, b, c, color) {
    vertices.push(...a, ...b, ...c);
    colors.push(...color, ...color, ...color);
  }
  function blocked(u, v) {
    const [lat, lon] = space.geo(u, v);
    if (airportBlend(lat, lon) === 0) return true;
    for (const item of exclusions) {
      const dy = (lat - item.lat) * 111195;
      const dx = longitudeDelta(lon, item.lon) * 111195 * Math.cos((item.lat * Math.PI) / 180);
      if (dx * dx + dy * dy < item.radius * item.radius) return true;
    }
    return false;
  }
  let buildings = 0;
  if (z >= 13) {
    for (const feature of layers.building || []) {
      if (feature.type !== 3 || feature.properties.hide_3d) continue;
      for (const rings of ringsToPolygons(feature.paths)) {
        const shell = rings[0];
        const u = shell.reduce((sum, p) => sum + p[0], 0) / shell.length;
        const v = shell.reduce((sum, p) => sum + p[1], 0) / shell.length;
        if (u < 0 || u >= 1 || v < 0 || v >= 1 || blocked(u, v)) continue;
        if (++buildings > (z === 14 ? 3600 : 2400) || vertices.length > 1200000) break;
        const area = Math.abs(ringArea(shell)) * space.span ** 2;
        const ground = height(u, v);
        // OpenMapTiles assigns a generic height to untagged roofs. Prefer LiDAR for those footprints.
        const mapped = Number(feature.properties.render_height);
        const measured = !mapped || mapped === 5 ? lidarHeight(...space.geo(u, v)) : 0;
        const buildingHeight = clamp(
          measured || mapped || (area < 90 ? 3.6 + random() * 3 : 6 + random() * 9),
          2.5,
          520,
        );
        const baseHeight = clamp(
          Number(feature.properties.render_min_height) || 0,
          0,
          Math.max(0, buildingHeight - 1),
        );
        const highGround = shell.reduce((maximum, point) => Math.max(maximum, height(...point)), ground);
        const topY = Math.max(ground + buildingHeight, highGround + 2);
        const bottomY = ground + baseHeight - (baseHeight < 1 ? 0.6 : 0);
        const points = [],
          holes = [];
        const shade = random();
        const wall = rgb(152 + shade * 38, 143 + shade * 36, 128 + shade * 36);
        const roof =
          random() < 0.43
            ? rgb(102 + shade * 42, 76 + shade * 28, 62 + shade * 23)
            : rgb(105 + shade * 35, 103 + shade * 35, 99 + shade * 32);
        for (let i = 0; i < rings.length; i++) {
          if (i) holes.push(points.length / 2);
          const ring = rings[i];
          for (let j = 0; j < ring.length; j++) {
            const a = ring[j],
              b = ring[(j + 1) % ring.length];
            points.push(a[0], a[1]);
            const p0 = space.point(...a, baseHeight < 1 ? height(...a) - 0.6 : bottomY);
            const p1 = space.point(...b, baseHeight < 1 ? height(...b) - 0.6 : bottomY);
            const p2 = space.point(...b, topY),
              p3 = space.point(...a, topY);
            triangle(p0, p1, p2, wall);
            triangle(p0, p2, p3, wall);
          }
        }
        const indices = earcut(points, holes, 2);
        for (let i = 0; i < indices.length; i += 3) {
          const flat = (idx) => space.point(points[idx * 2], points[idx * 2 + 1], topY);
          // Earcut's winding is clockwise in tile coordinates; roof normals must face up.
          triangle(flat(indices[i]), flat(indices[i + 2]), flat(indices[i + 1]), roof);
        }
      }
      if (buildings > (z === 14 ? 3600 : 2400) || vertices.length > 1200000) break;
    }
  }
  let trees = 0;
  const wood = (layers.landcover || []).filter((f) => f.properties.class === 'wood' && f.type === 3);
  for (const feature of wood) {
    for (const rings of ringsToPolygons(feature.paths)) {
      const ring = rings[0];
      const minX = clamp(Math.min(...ring.map((p) => p[0])), 0, 1);
      const maxX = clamp(Math.max(...ring.map((p) => p[0])), 0, 1);
      const minY = clamp(Math.min(...ring.map((p) => p[1])), 0, 1);
      const maxY = clamp(Math.max(...ring.map((p) => p[1])), 0, 1);
      const attempts = Math.min(
        900,
        Math.ceil(((maxX - minX) * (maxY - minY) * space.span ** 2) / (z === 14 ? 540 : 1700)),
      );
      for (let i = 0; i < attempts && trees < 320; i++) {
        const u = minX + random() * (maxX - minX),
          v = minY + random() * (maxY - minY);
        if (!inRing(u, v, ring) || rings.slice(1).some((hole) => inRing(u, v, hole)) || blocked(u, v)) continue;
        trees++;
        const ground = height(u, v),
          high = 5 + random() * 9,
          wide = 2 + random() * 2.5;
        const base = space.point(u, v, ground),
          crown = [base[0], base[1] + high, base[2]];
        const bottom = [base[0], base[1] + high * 0.34, base[2]];
        const shade = random();
        const color = rgb(46 + shade * 25, 81 + shade * 35, 35 + shade * 20);
        const color2 = rgb(40 + shade * 20, 68 + shade * 32, 31 + shade * 18);
        for (let side = 0; side < 5; side++) {
          const a = (side / 5) * Math.PI * 2,
            b = ((side + 1) / 5) * Math.PI * 2;
          const p = [base[0] + Math.cos(a) * wide, base[1] + high * 0.53, base[2] + Math.sin(a) * wide];
          const q = [base[0] + Math.cos(b) * wide, base[1] + high * 0.53, base[2] + Math.sin(b) * wide];
          triangle(p, crown, q, color);
          triangle(p, q, bottom, color2);
        }
        // A small crossed trunk gives the canopy a visible connection to the ground.
        const trunk = rgb(92, 72, 53),
          w = high * 0.035,
          trunkTop = base[1] + high * 0.5;
        const a = [base[0] - w, base[1], base[2]],
          b = [base[0] + w, base[1], base[2]];
        const c = [a[0], trunkTop, base[2]],
          d = [b[0], trunkTop, base[2]];
        triangle(a, b, d, trunk);
        triangle(a, d, c, trunk);
      }
    }
  }
  return { positions: new Float32Array(vertices), colors: new Float32Array(colors), buildings, trees };
}

async function makeTile({ z, x, y, id, exclusions }) {
  const dZoom = Math.min(12, z),
    dShift = 2 ** (z - dZoom);
  const dx = Math.floor(x / dShift),
    dy = Math.floor(y / dShift);
  const [demResult, vectorResult, imageryResult] = await Promise.allSettled([
    getDEM(dZoom, dx, dy),
    vectorTile(z, x, y),
    imagery(z, x, y),
  ]);
  const photo = imageryResult.status === 'fulfilled' ? imageryResult.value : null;
  const dem = demResult.status === 'fulfilled' ? demResult.value : null;
  const layers = vectorResult.status === 'fulfilled' ? vectorResult.value : {};
  const space = tileSpace(z, x, y);
  const rawHeights = (u, v) => {
    if (dem)
      return sampleGrid(dem.heights, dem.size, x / dShift - dx + u / dShift, y / dShift - dy + v / dShift);
    return fallbackHeight(...space.geo(u, v));
  };
  const size = z >= 12 ? 49 : 33;
  const heights = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / (size - 1),
        v = j / (size - 1);
      heights[j * size + i] = flattenHeight(...space.geo(u, v), Math.max(0, rawHeights(u, v)));
    }
  }
  const { texture, data } = paintTerrain(z, x, y, space, rawHeights, layers, Boolean(dem), photo);
  if (z >= 13) await lidar;
  const details = buildDetails(
    z,
    x,
    y,
    space,
    (u, v) => sampleSurface(heights, size, u, v),
    layers,
    exclusions,
  );
  const transfers = [heights.buffer, texture, data];
  if (details) transfers.push(details.positions.buffer, details.colors.buffer);
  self.postMessage(
    {
      z,
      x,
      y,
      id,
      heights,
      size,
      texture,
      data,
      details,
      dem: Boolean(dem),
      vector: vectorResult.status === 'fulfilled',
    },
    transfers,
  );
}

self.onmessage = (event) => {
  if (event.data.type !== 'tile') return;
  makeTile(event.data).catch((error) => self.postMessage({ id: event.data.id, error: String(error) }));
};
