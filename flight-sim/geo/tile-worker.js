import { despike } from './despike.js';
import { loadBuildingHeights, buildingHeight as lidarHeight } from './heights.js';
const lidar = loadBuildingHeights();
import { buildBuildings, CLASS, inRing } from './buildings.js';
import { solidBuffers } from './solids.js';
import { planRoads, buildBridges, lampArray, bridged } from './roads.js';
import { decodeTile } from './mvt.js';
import { terrainPhoto } from './imagery.js';
import { airfieldGround } from './airfield-ground.js';
import { buildAirfield } from './airfield.js';
import { waterMask } from './water.js';
import { compressPicture } from './compress.js';
import { terrainArrays, boundingSphere } from './terrain-mesh.js';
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
const DEM_CACHE_LIMIT = 32;
const demCache = new Map();
const waterCache = new Map();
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
  const layers = decodeTile(buffer);
  waterCache.set(key, { water: layers.water, waterway: layers.waterway });
  if (waterCache.size > 32) waterCache.delete(waterCache.keys().next().value);
  return layers;
}

// Runways placed and levelled for the terrain, shared by every job in this worker.
const airfields = airfieldGround({ getDEM: (z, x, y) => getDEM(z, x, y), vectorTile });

// Terrain mesh heights of one tile, with any runways laid into the ground.
async function tileHeights(space, size, rawHeights, runways) {
  const cell = space.span / (size - 1);
  const level = runways?.length
    ? await airfields.shaper(runways, cell, [space.geo(0, 0), space.geo(1, 0), space.geo(0, 1), space.geo(1, 1)]).catch(() => null)
    : null;
  const heights = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / (size - 1),
        v = j / (size - 1),
        geo = space.geo(u, v),
        h = Math.max(0, rawHeights(u, v));
      heights[j * size + i] = flattenHeight(...geo, level ? level(...geo, h) : h);
    }
  }
  return heights;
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
  // Sample spacing in metres: 40075 km around the equator, less towards the poles.
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z)));
  despike(heights, canvas.width, (40075017 * Math.cos(lat)) / 2 ** z / canvas.width);
  return { heights, size: canvas.width };
}

// A neighbour's bridges and water only, for bridges that cross the tile edge.
const besideCache = new Map();
function beside(z, x, y) {
  const key = tileKey(z, x, y);
  let entry = besideCache.get(key);
  if (!entry) {
    entry = Promise.race([vectorTile(z, x, y), new Promise((_, no) => setTimeout(no, 2500, new Error('slow')))]).then((layers) => ({
      transportation: (layers.transportation || []).filter(bridged),
      water: layers.water,
    }));
    entry.catch(() => besideCache.delete(key));
    besideCache.set(key, entry);
    if (besideCache.size > 24) besideCache.delete(besideCache.keys().next().value);
  }
  return entry;
}

// Level 13 map tiles merge buildings into blocks without heights. The tall ones
// come from the four tiles below, so skylines stand at their real height.
const TALL = 28;
const towerCache = new Map();
function towers(x, y) {
  const key = x + '/' + y;
  let entry = towerCache.get(key);
  if (!entry) {
    entry = vectorTile(14, x, y).then((layers) =>
      (layers.building || []).filter((f) => f.type === 3 && Number(f.properties.render_height) >= TALL && !f.properties.hide_3d));
    entry.catch(() => towerCache.delete(key));
    towerCache.set(key, entry);
    if (towerCache.size > 48) towerCache.delete(towerCache.keys().next().value);
  }
  return entry;
}
async function skyline(x, y) {
  const quarters = await Promise.all([0, 1, 2, 3].map(async (i) => {
    const [dx, dy] = [i % 2, i >> 1];
    const found = await Promise.race([towers(x * 2 + dx, y * 2 + dy), new Promise((r) => setTimeout(r, 3000, []))]).catch(() => []);
    return found.flatMap((f) => {
      // One feature can hold many buildings: keep those centred in this quarter.
      const paths = f.paths.map((ring) => ring.map(([u, v]) => [(u + dx) / 2, (v + dy) / 2]));
      const [u, v] = f.paths[0].reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]).map((s) => s / f.paths[0].length);
      return f.paths.length === 1 && (u < 0 || v < 0 || u >= 1 || v >= 1) ? [] : [{ ...f, paths }];
    });
  }));
  return quarters.flat().sort((a, b) => b.properties.render_height - a.properties.render_height).slice(0, 1600);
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

// Width in metres of the runway a mapped line belongs to, or 0 for grass.
function runwayWidth(line, space, runways) {
  const [u, v] = line[line.length >> 1],
    [lat, lon] = space.geo(u, v);
  let near = 400,
    width = runways.length ? 18 : 45;
  for (const r of runways) {
    const k = 111195 * Math.cos((lat * Math.PI) / 180),
      dx = longitudeDelta(r.lo, r.lon) * k,
      dy = (r.la - r.lat) * 111195,
      x = longitudeDelta(lon, r.lon) * k,
      y = (lat - r.lat) * 111195,
      t = clamp((x * dx + y * dy) / (dx * dx + dy * dy), 0, 1),
      d = Math.hypot(x - dx * t, y - dy * t);
    if (d < near) {
      near = d;
      width = r.paved ? r.width : 0;
    }
  }
  return width;
}

function paintTerrain(z, x, y, space, rawHeights, layers, hasDEM, photo, lamps, aerial, runways = [], compress = false) {
  const size = z === 14 ? 1024 : z >= 10 ? 512 : 256;
  const canvas = new OffscreenCanvas(size, size),
    ctx = canvas.getContext('2d', { willReadFrequently: compress });
  const baseSize = 128;
  const base = new OffscreenCanvas(baseSize, baseSize),
    baseCtx = base.getContext('2d');
  const pixels = baseCtx.createImageData(baseSize, baseSize);
  const sea = baseCtx.createImageData(baseSize, baseSize);
  let seaPixels = 0;
  // The map marks the sea. Low ground stands in for it only while the map is missing,
  // because polders and deserts can lie below sea level.
  const mapped = Object.keys(layers).length > 0;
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
      if (hasDEM && !mapped && h < -1) {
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
    ctx.imageSmoothingQuality = 'high';
    try {
      ctx.drawImage(photo, 0, 0, size, size);
    } catch { photo = null; }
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
  // Where the coastline intersects a steep DEM face, keep the photographed
  // rock instead of painting a dark water stripe up the cliff.
  if (!photo) paintPolygons(ctx, layers.water, size, () => '#2b4448');
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const river of layers.waterway || []) {
    if (river.type !== 2 || river.properties.brunnel === 'tunnel') continue;
    const stream = !/river|canal/.test(river.properties.class);
    if (stream && z < 14) continue;
    path(ctx, river.paths, size, false);
    ctx.strokeStyle = stream ? 'rgba(52,64,50,.45)' : '#47606a';
    ctx.lineWidth = Math.max(0.75, ((river.properties.class === 'river' ? 8 : 2.5) / space.span) * size);
    ctx.stroke();
  }
  // The airfield boundary is mostly grass or sand: leave what the photo shows.
  const PAVED = { runway: '#797d7c', aerodrome: photo ? null : '#84935c', heliport: photo ? null : '#84935c' };
  paintPolygons(ctx, layers.aeroway, size, (f) => (f.properties.class in PAVED ? PAVED[f.properties.class] : '#9b9b8f'));
  for (const taxiway of layers.aeroway || []) {
    if (taxiway.type !== 2) continue;
    // Grass strips keep the colour of the photo.
    const wide = taxiway.properties.class === 'runway' ? runwayWidth(taxiway.paths[0], space, runways) : 15;
    if (!wide) continue;
    path(ctx, taxiway.paths, size, false);
    ctx.strokeStyle = '#8b8c85';
    ctx.lineWidth = Math.max(0.8, (wide / space.span) * size);
    ctx.stroke();
  }
  const roads = (layers.transportation || []).filter(
    (f) => f.type === 2 && ROAD[f.properties.class] && f.properties.brunnel !== 'tunnel' && !(z >= 13 && bridged(f)),
  );
  roads.sort((a, b) => ROAD[a.properties.class] - ROAD[b.properties.class]);
  for (const road of roads) {
    const cls = road.properties.class;
    const rough = cls === 'path' || cls === 'track',
      rail = cls === 'rail' || cls === 'transit';
    if (rough && z < 14) continue;
    // Thin lines fade with their true width instead of growing to a full pixel,
    // so distant tiles do not turn into a road map.
    const real = (ROAD[cls] * 0.82 * size) / space.span,
      width = Math.max(1, real),
      cover = Math.min(1, real / width + 0.12);
    path(ctx, road.paths, size, false);
    ctx.globalAlpha = (photo ? (rough ? 0.3 : aerial ? 0.45 : 0.82) : 1) * cover;
    ctx.strokeStyle = rail ? '#6d665c' : rough ? '#a2947a' : ROAD[cls] >= 11 ? '#7d7c79' : '#86837c';
    ctx.lineWidth = width;
    ctx.stroke();
    if (real > 5) {
      // Centre reservation or lane line on wide roads seen close up.
      ctx.globalAlpha *= 0.5;
      ctx.strokeStyle = '#c9c7bd';
      ctx.lineWidth = Math.max(0.6, (0.4 * size) / space.span);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = photo ? (aerial ? 0.15 : 0.35) : 1;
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
    grain.data[i + 3] = Math.round(random() * (photo ? 7 : 22));
  }
  noiseCtx.putImageData(grain, 0, 0);
  ctx.fillStyle = ctx.createPattern(noiseCanvas, 'repeat');
  ctx.fillRect(0, 0, size, size);
  const data = paintData(z, x, y, space, size >> 1, layers, seaPixels ? sea : null, lamps);
  if (compress) return { levels: compressPicture(ctx.getImageData(0, 0, size, size).data, size, size), data };
  return { texture: canvas.transferToImageBitmap(), data };
}

const VEGETATION = { wood: 255, grass: 170, wetland: 140, farmland: 110, sand: 20, rock: 30 };
const URBAN = { residential: 60, industrial: 70, commercial: 70, retail: 70, farmland: 110, allotments: 120 };
const GLOW = { motorway: 210, trunk: 190, primary: 170, secondary: 135, tertiary: 115, minor: 80, residential: 80, service: 45 };
// Per-tile surface data for the terrain shader, in linear channels:
// R water (polygons, rivers and DEM sea), G night lighting (roads and buildings),
// B vegetation on land (255 wood, 170 grass, 110 fields, 60 built-up),
// over water B is shore distance (0-.35 inland, .60-1 ocean).
function paintData(z, x, y, space, size, layers, sea, lamps) {
  const canvas = new OffscreenCanvas(size, size),
    ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  const blue = (v) => (v ? `rgb(0,0,${v})` : null);
  paintPolygons(ctx, layers.landuse, size, (f) => blue(URBAN[f.properties.class]));
  paintPolygons(ctx, layers.park, size, () => blue(170));
  paintPolygons(ctx, layers.landcover, size, (f) => blue(VEGETATION[f.properties.class]));
  const world = 2 ** z;
  const water = waterMask(size, space.span, layers, sea, (dx, dy) =>
    waterCache.get(tileKey(z, (x + dx + world) % world, y + dy)));
  if (water) ctx.drawImage(water, 0, 0);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const road of layers.transportation || []) {
    const glow = GLOW[road.properties.class];
    if (road.type !== 2 || !glow || road.properties.brunnel === 'tunnel' || (lamps && bridged(road))) continue;
    path(ctx, road.paths, size, false);
    // Near tiles get a pool under each lamp; far ones an even glow.
    ctx.strokeStyle = `rgb(0,${lamps ? Math.round(glow * 0.28) : glow},0)`;
    ctx.lineWidth = Math.max(0.8, ((ROAD[road.properties.class] * 1.6) / space.span) * size);
    ctx.stroke();
  }
  paintPolygons(ctx, layers.building, size, () => 'rgb(0,48,0)');
  if (lamps?.length) {
    const r = Math.max(2.5, (19 / space.span) * size),
      n = 32,
      pool = new OffscreenCanvas(n, n),
      p = pool.getContext('2d'),
      g = p.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    for (const [at, v] of [[0, 1], [0.2, 0.86], [0.45, 0.45], [0.7, 0.15], [1, 0]]) g.addColorStop(at, `rgba(0,190,0,${v})`);
    p.fillStyle = g;
    p.fillRect(0, 0, n, n);
    for (const l of lamps) ctx.drawImage(pool, l.road[0] * size - r, l.road[1] * size - r, r * 2, r * 2);
  }
  return canvas.transferToImageBitmap();
}

// Land-use raster: which class, building or road covers a point of the tile.
// R class code, G building, B road/water (no planting), A unused.
const USE = { wood: 5, park: 6, field: 7 };
const CODE = {
  residential: CLASS.residential, commercial: CLASS.commercial, retail: CLASS.commercial,
  industrial: CLASS.industrial, railway: CLASS.industrial, military: CLASS.industrial,
  school: CLASS.civic, hospital: CLASS.civic, stadium: CLASS.civic, university: CLASS.civic,
};
const COVER = { wood: USE.wood, grass: USE.park, farmland: USE.field };
function landRaster(space, layers) {
  const size = 512,
    canvas = new OffscreenCanvas(size, size),
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  const code = (v) => (v ? `rgb(${v * 20},0,0)` : null);
  paintPolygons(ctx, layers.landuse, size, (f) => code(CODE[f.properties.class]));
  paintPolygons(ctx, layers.landcover, size, (f) => code(COVER[f.properties.class]));
  paintPolygons(ctx, layers.park, size, () => code(USE.park));
  ctx.globalCompositeOperation = 'lighter';
  paintPolygons(ctx, layers.building, size, () => '#0f0');
  paintPolygons(ctx, layers.water, size, () => '#00f');
  paintPolygons(ctx, layers.aeroway, size, () => '#00f');
  ctx.lineCap = 'round';
  // No trees on taxiways that are mapped as lines.
  for (const way of layers.aeroway || []) {
    if (way.type !== 2) continue;
    path(ctx, way.paths, size, false);
    ctx.strokeStyle = '#00f';
    ctx.lineWidth = (34 / space.span) * size;
    ctx.stroke();
  }
  for (const road of layers.transportation || []) {
    const width = ROAD[road.properties.class];
    if (road.type !== 2 || !width || road.properties.brunnel === 'tunnel') continue;
    path(ctx, road.paths, size, false);
    ctx.strokeStyle = '#00f';
    ctx.lineWidth = Math.max(1, (width * 0.9 / space.span) * size);
    ctx.stroke();
  }
  const px = ctx.getImageData(0, 0, size, size).data;
  const at = (u, v) => (clamp(Math.floor(v * size), 0, size - 1) * size + clamp(Math.floor(u * size), 0, size - 1)) * 4;
  return {
    built: (u, v) => px[at(u, v) + 1] >= 90,
    // Built-up: the land use says so, or buildings stand all around.
    town: (u, v) => {
      const use = Math.round(px[at(u, v)] / 20);
      if (use >= 1 && use <= 4) return true;
      if (use === USE.wood || use === USE.field) return false;
      let near = 0;
      for (let i = 0; i < 12; i++) near += px[at(u + (Math.cos(i * 2.4) * (12 + i * 5)) / space.span, v + (Math.sin(i * 2.4) * (12 + i * 5)) / space.span) + 1] >= 90;
      return near >= 2;
    },
    use: (u, v) => Math.round(px[at(u, v)] / 20),
    free: (u, v) => {
      const i = at(u, v);
      return px[i + 1] < 90 && px[i + 2] < 90;
    },
  };
}

// Where the photo shows trees: green that is darker than its surroundings picks
// out hedgerows and copses, and dark green on its own means closed woodland.
function photoTrees(canvas) {
  const n = 256,
    read = (size) => {
      const c = new OffscreenCanvas(size, size),
        ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, 0, size, size);
      return ctx.getImageData(0, 0, size, size).data;
    };
  const fine = read(n),
    broad = read(16);
  const lum = (d, i) => d[i] * 0.21 + d[i + 1] * 0.72 + d[i + 2] * 0.07;
  const step = (a, b, x) => clamp((x - a) / (b - a), 0, 1);
  return (u, v) => {
    const i = (clamp(Math.floor(v * n), 0, n - 1) * n + clamp(Math.floor(u * n), 0, n - 1)) * 4,
      j = (clamp(Math.floor(v * 16), 0, 15) * 16 + clamp(Math.floor(u * 16), 0, 15)) * 4;
    const l = lum(fine, i),
      mean = lum(broad, j),
      green = step(-4, 8, fine[i + 1] - Math.max(fine[i], fine[i + 2]));
    return {
      cover: green * Math.max(step(0.06, 0.24, (mean - l) / Math.max(mean, 1)), step(84, 62, l)),
      colour: [fine[i], fine[i + 1], fine[i + 2]],
    };
  };
}

// Trees are instanced: x, y, z, height, then crown width, tint, conifer and
// arrival order as bytes. Woods, parks, gardens and field edges each get their
// own density; rural lanes and streams carry hedgerow trees.
function plantTrees(z, space, height, layers, land, blocked, random, photo) {
  const near = z === 14,
    spacing = near ? 10.5 : 19,
    limit = near ? 5200 : 3600;
  const cells = Math.floor(space.span / spacing),
    share = { [USE.wood]: 0.82, [USE.park]: 0.07, [USE.field]: 0.006, 1: 0.2, 2: 0.03, 3: 0.015, 4: 0.07, 0: 0.018 };
  const place = [],
    look = [],
    leaf = [];
  const seen = photo && photoTrees(photo);
  const add = (u, v, tall) => {
    if (u < 0 || v < 0 || u >= 1 || v >= 1 || !land.free(u, v) || blocked(u, v)) return;
    const ground = height(u, v),
      lat = Math.abs(space.lat);
    // Treeline falls with latitude; conifers take over below it.
    const line = 2350 - Math.max(0, lat - 44) * 62;
    if (ground > line) return;
    const conifer = random() < clamp((ground - (line - 1450)) / 700, lat > 56 ? 0.55 : 0.06, 0.95);
    const stunt = clamp((line - ground) / 260, 0.35, 1);
    const high = tall * (0.65 + random() * 0.75) * stunt * (near ? 1 : 1.12) * (conifer ? 1.35 : 1);
    place.push(...space.point(u, v, ground - 0.4), high);
    leaf.push(...(seen ? seen(u, v).colour : [74, 88, 52]), 255);
    look.push(
      Math.round(clamp((conifer ? 0.2 : 0.42) + random() * 0.17 + (near ? 0 : 0.15), 0, 1) * 255),
      Math.floor(random() * 256),
      conifer ? 255 : 0,
      Math.floor(random() * 256),
    );
  };
  // Hedgerows first, so woods cannot use up the budget.
  for (const line of [...(layers.transportation || []), ...(layers.waterway || [])]) {
    const c = line.properties.class;
    if (line.type !== 2 || !['minor', 'tertiary', 'secondary', 'track', 'service', 'stream', 'river', 'path'].includes(c)) continue;
    const side = ((ROAD[c] || 5) / 2 + 4) / space.span;
    for (const p of line.paths)
      for (let i = 1; i < p.length && place.length < limit * 1.7; i++) {
        const du = p[i][0] - p[i - 1][0],
          dv = p[i][1] - p[i - 1][1],
          len = Math.hypot(du, dv);
        if (len < 1e-6) continue;
        const steps = Math.floor((len * space.span) / (near ? 13 : 24));
        for (let k = 0; k < steps; k++) {
          const f = (k + random()) / steps,
            s = random() < 0.5 ? -side : side,
            u = p[i - 1][0] + du * f - (dv / len) * s,
            v = p[i - 1][1] + dv * f + (du / len) * s;
          const use = land.use(u, v);
          const open = use === USE.field || use === USE.park || use === 0;
          if (random() < (seen ? 0.06 + seen(u, v).cover * 0.8 : 0.4) * (open ? 1 : 0.4)) add(u, v, 8);
        }
      }
  }
  // Woods larger than the budget keep an even spread by thinning the grid.
  let wooded = 0;
  for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++) wooded += land.use((i + 0.5) / 24, (j + 0.5) / 24) === USE.wood;
  if (seen)
    for (let j = 0; j < 24; j++)
      for (let i = 0; i < 24; i++) {
        const u = (i + 0.5) / 24,
          v = (j + 0.5) / 24;
        if (land.use(u, v) !== USE.wood) wooded += seen(u, v).cover * 0.6;
      }
  const expected = (wooded / 576) * cells * cells * 0.82,
    room = Math.max(400, limit - place.length / 4),
    thin = Math.min(1, room / Math.max(1, expected));
  for (let j = 0; j < cells; j++)
    for (let i = 0; i < cells; i++) {
      const u = (i + random()) / cells,
        v = (j + random()) / cells,
        use = land.use(u, v);
      let chance = share[use] || 0;
      if (seen && use !== USE.wood) chance = chance * 0.35 + seen(u, v).cover * (use === 1 ? 0.45 : use >= 2 && use <= 4 ? 0.2 : 0.62);
      const full = chance > 0.3;
      if (random() < chance * (full ? thin : 1) && look.length / 4 < limit)
        add(u, v, full ? 13 * Math.min(1.35, 1 / Math.sqrt(thin)) : use === 1 ? 7.5 : 9.5);
    }
  return { place: new Float32Array(place), look: new Uint8Array(look), leaf: new Uint8Array(leaf), count: look.length / 4 };
}

// Airport buildings: a terminal has gates along it, the rest are hangars and sheds.
function airside(layers, space) {
  const grounds = (layers.aeroway || []).filter((f) => f.type === 3 && f.properties.class === 'aerodrome').flatMap((f) => f.paths),
    gates = (layers.aeroway || []).filter((f) => f.type === 1 && f.properties.class === 'gate').flatMap((f) => f.paths.map((p) => p[0]));
  if (!grounds.length) return null;
  return (u, v, area, shell) => {
    if (area < 260 || !grounds.some((ring) => inRing(u, v, ring))) return null;
    if (area < 1800) return 'hangar';
    const reach = 45 / space.span;
    const served = gates.length
      ? gates.some((g) => inRing(g[0], g[1], shell) || shell.some((p, i) => {
          const q = shell[(i + 1) % shell.length],
            dx = q[0] - p[0],
            dy = q[1] - p[1],
            t = clamp(((g[0] - p[0]) * dx + (g[1] - p[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
          return Math.hypot(p[0] + dx * t - g[0], p[1] + dy * t - g[1]) < reach;
        }))
      : area > 14000;
    return served ? 'terminal' : 'hangar';
  };
}

function buildDetails(z, x, y, space, height, layers, exclusions, photo, land, plan, solid) {
  if (z < 13) return null;
  const random = seededRandom(x * 24131 + y * 113 + z * 326);
  const blocked = (u, v) => {
    const [lat, lon] = space.geo(u, v);
    if (airportBlend(lat, lon) === 0) return true;
    for (const item of exclusions) {
      const dy = (lat - item.lat) * 111195;
      const dx = longitudeDelta(lon, item.lon) * 111195 * Math.cos((item.lat * Math.PI) / 180);
      if (dx * dx + dy * dy < item.radius * item.radius) return true;
    }
    return false;
  };
  const classAt = (u, v) => Math.min(4, land.use(u, v));
  const b = buildBuildings({ z, space, layers, height, blocked, classAt, airside: airside(layers, space), lidar: lidarHeight, random, extra: plan && ((out) => buildBridges(out, plan, space)), solid });
  const t = plantTrees(z, space, height, layers, land, blocked, random, photo);
  return { ...b, lamps: plan ? lampArray(plan.lamps, space) : new Float32Array(0), route: plan?.route, cars: plan?.cars, buildings: b.count, trees: t.count, place: t.place, look: t.look, leaf: t.leaf };
}

// Landmark bridges as deck heights along a straight span.
const spanDeck = (z) => ({ lat, lon, heading, half, width, mid, end, base }) => {
  const [cx, cy] = tileXY(lat, lon, z),
    m = tileSpace(z, Math.floor(cx), Math.floor(cy)).span,
    s = Math.sin((heading * Math.PI) / 180),
    c = Math.cos((heading * Math.PI) / 180);
  return {
    deck: (px, py) => {
      const e = (px - cx) * m,
        n = (cy - py) * m,
        along = (e * s + n * c) / half;
      if (Math.abs(along) > 1 || Math.abs(e * c - n * s) > width / 2 + 9) return null;
      return base + end + (mid - end) * (1 - along * along);
    },
  };
};

async function makeTile({ z, x, y, id, exclusions, spans = [], runways = [], imagery = 'enhanced', solid = false, compress = false }) {
  const dZoom = Math.min(12, z),
    dShift = 2 ** (z - dZoom);
  const dx = Math.floor(x / dShift),
    dy = Math.floor(y / dShift);
  // Fetch imagery in parallel with the terrain and detail preparation. Let a
  // slow photo finish within its own bounded timeout, including provider fallback.
  const photoRequest = terrainPhoto(z, x, y, imagery).catch(() => ({ photo: null, aerial: false }));
  const [demResult, vectorResult] = await Promise.allSettled([
    getDEM(dZoom, dx, dy),
    vectorTile(z, x, y),
  ]);
  const dem = demResult.status === 'fulfilled' ? demResult.value : null;
  const layers = vectorResult.status === 'fulfilled' ? vectorResult.value : {};
  const space = tileSpace(z, x, y);
  const rawHeights = (u, v) => {
    if (dem)
      return sampleGrid(dem.heights, dem.size, x / dShift - dx + u / dShift, y / dShift - dy + v / dShift);
    return fallbackHeight(...space.geo(u, v));
  };
  let size = z >= 12 ? 49 : 33;
  let heights = await tileHeights(space, size, rawHeights, dem && z >= 12 ? runways : null);
  // Refine distant ridgelines only where a coarse grid misses significant
  // relief. Keep all original samples and leave runway meshes alone.
  if (dem && z >= 7 && z < 12) {
    const tolerance = Math.max(28, space.span * .00085);
    let refine = false;
    for (let j = 0; j < 32 && !refine; j++) for (let i = 0; i < 32; i++) {
      const u = (i + .5) / 32, v = (j + .5) / 32;
      const estimate = (heights[j * size + i + 1] + heights[(j + 1) * size + i]) * .5;
      if (Math.abs(Math.max(0, rawHeights(u, v)) - estimate) > tolerance) {
        refine = true;
        break;
      }
    }
    if (refine) {
      size = 65;
      heights = await tileHeights(space, size, rawHeights, null);
    }
  }
  const surface = (u, v) => sampleSurface(heights, size, u, v);
  let land = null,
    plan = null;
  if (z >= 13) {
    land = landRaster(space, layers);
    if (z === 13 && layers.building?.length) {
      let town = 0;
      for (let i = 0; i < 144; i++) town += land.built(((i % 12) + 0.5) / 12, (Math.floor(i / 12) + 0.5) / 12);
      if (town > 7) layers.building = [...(await skyline(x, y)), ...layers.building];
    }
    // Raw elevations for bridge ends, which may lie in another elevation tile.
    const elevation = async (points) => {
      const grids = new Map();
      for (const p of points)
        for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const pad = 20 / space.span;
          grids.set(Math.floor((p[0] + i * pad) / dShift) + '/' + Math.floor((p[1] + j * pad) / dShift), null);
        }
      await Promise.all([...grids.keys()].map(async (key) => {
        const [gx, gy] = key.split('/').map(Number);
        grids.set(key, await Promise.race([getDEM(dZoom, gx, gy), new Promise((r) => setTimeout(r, 2500, null))]).catch(() => null));
      }));
      return (px, py) => {
        const gx = Math.floor(px / dShift),
          gy = Math.floor(py / dShift),
          grid = grids.get(gx + '/' + gy);
        const geo = space.geo(px - x, py - y);
        return flattenHeight(...geo, grid ? Math.max(0, sampleGrid(grid.heights, grid.size, px / dShift - gx, py / dShift - gy)) : surface(px - x, py - y));
      };
    };
    try {
      plan = await planRoads({
        z, x, y, space, layers, land, elevation, height: surface, random: seededRandom(x * 7919 + y * 104729 + z),
        tile: (tx, ty) => beside(z, tx, ty), spans: spans.map(spanDeck(z)),
      });
    } catch (error) {
      console.warn('Roads skipped', z, x, y, error);
    }
    await lidar;
  }
  const { photo: graded, aerial } = await photoRequest;
  const { texture, levels, data } = paintTerrain(z, x, y, space, rawHeights, layers, Boolean(dem), graded, plan?.lamps, aerial, runways, compress);
  const side = size - 1;
  const mesh = terrainArrays(space, size, (u, v) =>
    u > -1e-6 && v > -1e-6 && u < 1 + 1e-6 && v < 1 + 1e-6
      ? heights[Math.round(v * side) * size + Math.round(u * side)]
      : flattenHeight(...space.geo(u, v), Math.max(0, rawHeights(u, v))));
  const details = buildDetails(
    z,
    x,
    y,
    space,
    surface,
    layers,
    exclusions,
    graded,
    land,
    plan,
    solid
  );
  if (details?.trees) details.treeBounds = boundingSphere(Float32Array.from(details.place.filter((_, i) => i % 4 < 3)));
  const transfers = [heights.buffer, data, mesh.positions.buffer, mesh.normals.buffer, mesh.uv.buffer, mesh.index.buffer];
  if (texture) transfers.push(texture);
  if (levels) transfers.push(...levels.map((l) => l.data.buffer));
  if (details) transfers.push(...new Set([details.positions, details.normals, details.tint, details.facade, details.index, details.farIndex, details.place, details.look, details.leaf, details.lamps, ...(details.route ? [details.route, details.cars] : [])].map((a) => a.buffer)));
  if (details?.solids) transfers.push(...solidBuffers(details.solids));
  self.postMessage(
    {
      z,
      x,
      y,
      id,
      heights,
      size,
      mesh,
      texture,
      levels,
      data,
      details,
      dem: Boolean(dem),
      sea: Boolean(layers.water?.some((f) => f.properties.class === 'ocean')),
      vector: vectorResult.status === 'fulfilled',
      photo: Boolean(graded),
    },
    transfers,
  );
}

// Everything on the ground at one airport. Runway rows are as in airfield-ground.js.
async function makeAirfield({ id, rows, around, reach, z }) {
  const runways = await Promise.all(rows.map((r) => airfields.prepare(r)));
  const longest = runways.reduce((a, b) => (b.length > a.length ? b : a)),
    middle = [(longest.lat + longest.la) / 2, longest.lon + longitudeDelta(longest.lo, longest.lon) / 2];
  const keys = new Set();
  for (const r of runways)
    for (let s = -reach; s <= r.length + reach; s += 350)
      for (let x = -reach; x <= reach; x += 350) {
        const [tx, ty] = tileXY(...r.frame.from(x, s), z);
        keys.add(Math.floor(tx) + '/' + Math.floor(ty));
      }
  const tiles = await Promise.all([...keys].map(async (key) => {
    const [x, y] = key.split('/').map(Number),
      space = tileSpace(z, x, y),
      shift = 2 ** (z - 12),
      dx = Math.floor(x / shift),
      dy = Math.floor(y / shift);
    const [layers, dem] = await Promise.all([vectorTile(z, x, y), getDEM(12, dx, dy)]),
      raw = (u, v) => sampleGrid(dem.heights, dem.size, x / shift - dx + u / shift, y / shift - dy + v / shift);
    return { z, x, y, space, layers, size: 49, heights: await tileHeights(space, 49, raw, around) };
  }));
  const field = buildAirfield({ lat: middle[0], lon: middle[1], heading: longest.heading, size: longest.size, runways, tiles, seed: Math.round(Math.abs(middle[0] * 9176 + middle[1] * 3571)) });
  const base = longest.heights[longest.heights.length >> 1];
  const arrays = [field.lights, field.fence.position, field.fence.uv, ...[field.pavement, field.paint].flatMap((s) => [s.position, s.kind, s.glow])];
  self.postMessage({ id, field: { ...field, lat: middle[0], lon: middle[1], heading: longest.heading, base } }, arrays.map((a) => a.buffer));
}

self.onmessage = (event) => {
  const { type, id, row } = event.data;
  if (type === 'airfield') {
    makeAirfield(event.data).catch((error) => self.postMessage({ id, error: String(error) }));
    return;
  }
  if (type === 'locate') {
    airfields
      .locate(row)
      .then(({ lat, lon, la, lo, moved }) => self.postMessage({ id, found: moved ? { lat, lon, la, lo } : null }))
      .catch((error) => self.postMessage({ id, error: String(error) }));
    return;
  }
  if (type !== 'tile') return;
  makeTile(event.data).catch((error) => self.postMessage({ id: event.data.id, error: String(error) }));
};
