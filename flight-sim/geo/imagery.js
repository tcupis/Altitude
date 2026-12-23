import { clamp, tileLat, tileLon } from './geodesy.js';

const EOX = 'https://tiles.maps.eox.at/wmts/1.0.0/';
const SENTINEL = `${EOX}s2cloudless-2025_3857/default/GoogleMapsCompatible/`;
const CLASSIC = `${EOX}s2cloudless_3857/default/g/`;
const MAX_ZOOM = 14;
const AERIAL_ZOOM = 16;
const AERIAL_SPLIT = 2 ** (AERIAL_ZOOM - 14);
const wmts = (layer, style, set) => (z, x, y) =>
  `SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&TILEMATRIXSET=${set}` +
  `&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/jpeg`;
const ign = wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'normal', 'PM');
const pnoa = wmts('OI.OrthoimageCoverage', 'default', 'GoogleMapsCompatible');
// Open aerial surveys that need no key. Boxes are west, south, east, north and
// only limit requests: a survey's blank tiles mark where it really ends. Where
// boxes overlap, the earlier survey is tried first.
const SURVEYS = [
  { box: [5.95, 45.8, 10.5, 47.82], url: (z, x, y) => `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/${z}/${x}/${y}.jpeg` },
  { box: [3.3, 50.75, 7.25, 53.6], url: (z, x, y) => `https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_ortho25/EPSG:3857/${z}/${x}/${y}.jpeg` },
  { box: [-5.2, 41.3, 9.6, 51.1], url: (z, x, y) => 'https://data.geopf.fr/wmts?' + ign(z, x, y) },
  { box: [-9.35, 35.9, 4.4, 43.85], url: (z, x, y) => 'https://www.ign.es/wmts/pnoa-ma?' + pnoa(z, x, y) },
  { box: [-125, 24.4, -66.8, 49.4], url: (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}` },
];
// Tiles outside a survey are plain white or a few flat blocks, which pack far
// smaller than any real photograph.
const BLANK_BYTES = 3000;
const CACHE_LIMIT = 48;
const cache = new Map();

// Cache compressed images, rather than bitmaps that a concurrent tile could
// close while another is still drawing. Decoded bitmaps are owned by callers.
function imageBlob(url, timeout = 7000) {
  let entry = cache.get(url);
  if (!entry) {
    entry = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error(`Image returned ${response.status}`);
        return await response.blob();
      } finally {
        clearTimeout(timer);
      }
    })();
    entry.catch(() => { if (cache.get(url) === entry) cache.delete(url); });
  }
  cache.delete(url);
  cache.set(url, entry);
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  return entry;
}

// Every canvas in the workers stays in main memory. On the graphics card they would add to
// what the scenery takes there, and be lost when the browser's graphics process crashes.
export function easel(width, height = width) {
  return new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
}

const LIFT_CLASSIC = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 0.62 * 1.02);
const LIFT_SENTINEL = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 0.76 * 1.01);
const LIFT_ORTHO = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 0.88 * 1.01);

function grade(ctx, size, source) {
  const image = ctx.getImageData(0, 0, size, size), d = image.data;
  const classic = source === 'classic', ortho = source === 'ortho';
  const lift = classic ? LIFT_CLASSIC : ortho ? LIFT_ORTHO : LIFT_SENTINEL;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const l = (d[i] * 0.21 + d[i + 1] * 0.72 + d[i + 2] * 0.07) / 255;
    const veil = Math.max(0, 1 - l * 1.7);
    const r0 = Math.max(0, d[i] - (ortho ? 0 : classic ? 6 : 3) * veil),
      g0 = Math.max(0, d[i + 1] - (ortho ? 0 : classic ? 13 : 6) * veil),
      b0 = Math.max(0, d[i + 2] - (ortho ? 0 : classic ? 27 : 14) * veil);
    let r = lift[r0 | 0], g = lift[g0 | 0], b = lift[b0 | 0];
    const green = clamp((g - Math.max(r, b)) * 6 + 0.25, 0, 1) * clamp(1.5 - l * 3, 0, 1);
    r *= 1 + (classic ? 0.3 : ortho ? 0.025 : 0.10) * green;
    g *= 1 + (classic ? 0.04 : 0.02) * green;
    b *= 1 - (classic ? 0.14 : ortho ? 0.02 : 0.06) * green;
    const grey = r * 0.21 + g * 0.72 + b * 0.07, s = classic ? 0.86 : 0.98;
    d[i] = clamp(grey + (r - grey) * s, 0, 1) * 255;
    d[i + 1] = clamp(grey + (g - grey) * s, 0, 1) * 255;
    d[i + 2] = clamp(grey + (b - grey) * s, 0, 1) * 255;
  }
  // Mild luminance sharpening at the satellite map's own resolution.
  if (!classic && !ortho && size > 2) {
    const luminance = new Float32Array(size * size);
    for (let i = 0; i < luminance.length; i++)
      luminance[i] = 0.21 * d[i * 4] + 0.72 * d[i * 4 + 1] + 0.07 * d[i * 4 + 2];
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const i = y * size + x;
        const mean = (luminance[i - 1] + luminance[i + 1] + luminance[i - size] + luminance[i + size]) * 0.25;
        const detail = clamp((luminance[i] - mean) * (ortho ? 0.12 : 0.22), -9, 9);
        for (let channel = 0; channel < 3; channel++) d[i * 4 + channel] += detail;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
}

async function sentinelPhoto(z, x, y, mode) {
  const iz = Math.min(z, MAX_ZOOM), shift = 2 ** (z - iz);
  const ix = Math.floor(x / shift), iy = Math.floor(y / shift);
  for (const provider of mode === 'classic' ? [CLASSIC] : [SENTINEL, CLASSIC]) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(await imageBlob(`${provider}${iz}/${iy}/${ix}.jpg`));
      const size = bitmap.width / shift;
      const ctx = easel(size), photo = ctx.canvas;
      ctx.drawImage(bitmap, (x - ix * shift) * size, (y - iy * shift) * size, size, size, 0, 0, size, size);
      grade(ctx, size, mode === 'classic' ? 'classic' : 'sentinel');
      return photo;
    } catch {
      // Try the earlier global composite when the new layer is unavailable.
    } finally {
      bitmap?.close();
    }
  }
  return null;
}

async function download(url, timeout) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error(`Image returned ${response.status}`);
  return response.blob();
}

async function aerialPart(surveys, x, y) {
  for (const survey of surveys) {
    try {
      const blob = await download(survey.url(AERIAL_ZOOM, x, y), 6000);
      if (blob.size >= BLANK_BYTES) return await createImageBitmap(blob);
    } catch {
      // Not covered here, or too slow: the next survey or the satellite fills in.
    }
  }
  return null;
}

// White filler beyond a survey's edge becomes transparent, in solid runs only so
// that white roofs stay.
function clearFiller(d, size) {
  for (let y = 0; y < size; y++) {
    for (let x = 0, run = 0; x <= size; x++) {
      const i = (y * size + x) * 4;
      if (x < size && d[i + 3] && d[i] > 252 && d[i + 1] > 252 && d[i + 2] > 252) run++;
      else {
        if (run > 48) for (let k = x - run; k < x; k++) d[(y * size + k) * 4 + 3] = 0;
        run = 0;
      }
    }
  }
}

// Average colour on a coarse grid, in 0-255 values.
function coarse(source, cells) {
  const ctx = easel(cells);
  ctx.imageSmoothingQuality = 'high';
  // Halve repeatedly so that every source pixel counts.
  let from = source;
  for (let size = source.width >> 1; size > cells; size >>= 1) {
    const half = easel(size);
    half.drawImage(from, 0, 0, size, size);
    from = half.canvas;
  }
  ctx.drawImage(from, 0, 0, cells, cells);
  return ctx.getImageData(0, 0, cells, cells).data;
}

// Surveys differ in exposure and season. Pull the tile's overall colour most of
// the way to the satellite map, which surrounds it at every coarser level.
function matchTone(ctx, size, photo, base) {
  const a = coarse(photo, 8), b = coarse(base, 8);
  const sum = [0, 0, 0], goal = [0, 0, 0];
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3] < 250) continue;
    for (let c = 0; c < 3; c++) { sum[c] += a[i + c]; goal[c] += b[i + c]; }
  }
  if (!sum[1]) return;
  const gain = sum.map((v, c) => clamp(1 + (goal[c] / Math.max(v, 1) - 1) * 0.75, 0.6, 1.5));
  const image = ctx.getImageData(0, 0, size, size), d = image.data;
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] *= gain[c];
  ctx.putImageData(image, 0, 0);
}

export async function terrainPhoto(z, x, y, mode) {
  const satellite = sentinelPhoto(z, x, y, mode);
  // Only the most local terrain level gets aerial photos; everything farther
  // stays on the global satellite map, at one request a tile.
  const lon = tileLon(x + 0.5, z), lat = tileLat(y + 0.5, z);
  const surveys = mode === 'classic' || z !== 14 ? [] :
    SURVEYS.filter(({ box: [w, s, e, n] }) => lon >= w && lon <= e && lat >= s && lat <= n);
  if (!surveys.length) return { photo: await satellite, aerial: false };
  const n = AERIAL_SPLIT;
  const [base, ...parts] = await Promise.all([
    satellite,
    ...Array.from({ length: n * n }, (_, i) => aerialPart(surveys, x * n + (i % n), y * n + Math.floor(i / n))),
  ]);
  const found = parts.filter(Boolean).length;
  // Without the satellite map underneath, a gap would turn into a blank patch.
  if (!found || (!base && found < parts.length)) {
    parts.forEach((part) => part?.close());
    return { photo: base, aerial: false };
  }
  const size = 256 * n;
  const ctx = easel(size), photo = ctx.canvas;
  parts.forEach((part, i) => {
    if (!part) return;
    ctx.drawImage(part, (i % n) * 256, Math.floor(i / n) * 256, 256, 256);
    part.close();
  });
  const image = ctx.getImageData(0, 0, size, size);
  clearFiller(image.data, size);
  ctx.putImageData(image, 0, 0);
  grade(ctx, size, 'ortho');
  if (!base) return { photo, aerial: true };
  matchTone(ctx, size, photo, base);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(base, 0, 0, size, size);
  return { photo, aerial: true };
}
