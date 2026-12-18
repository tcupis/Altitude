export const RADIUS = 6371000;
export const RAD = Math.PI / 180;
export const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
export const MAX_LATITUDE = 85.05112878;
export const AIRPORT = { minLat: 51.458, maxLat: 51.493, minLon: -0.497, maxLon: -0.418, height: 25 };

export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const wrap = (value, period) => ((value % period) + period) % period;
export const longitudeDelta = (lon, origin) => wrap(lon - origin + 180, 360) - 180;
export const tileKey = (z, x, y) => `${z}/${x}/${y}`;

export function tileXY(lat, lon, z) {
  const n = 2 ** z;
  return [
    (wrap(lon + 180, 360) * n) / 360,
    ((1 - Math.asinh(Math.tan(clamp(lat, -MAX_LATITUDE, MAX_LATITUDE) * RAD)) / Math.PI) * n) / 2,
  ];
}

export function tileLon(x, z) {
  return (x / 2 ** z) * 360 - 180;
}

export function tileLat(y, z) {
  return Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) / RAD;
}

export function airportBlend(lat, lon) {
  const dLat = Math.max(0, AIRPORT.minLat - lat, lat - AIRPORT.maxLat) * 111195;
  const dLon = Math.max(0, AIRPORT.minLon - lon, lon - AIRPORT.maxLon) * 69200;
  const t = clamp(Math.hypot(dLat, dLon) / 500, 0, 1);
  return t * t * (3 - 2 * t);
}

export function flattenHeight(lat, lon, height) {
  const blend = airportBlend(lat, lon);
  return AIRPORT.height * (1 - blend) + height * blend;
}

export function fallbackHeight(lat, lon) {
  // A stable, modest landscape is available before remote DEM samples arrive.
  const h =
    39 +
    12 * Math.sin(lat * 3.14) * Math.cos(lon * 4.27) +
    8 * Math.sin(lat * 15 + lon * 7) * Math.cos(lon * 13);
  return flattenHeight(lat, lon, h);
}

export function sampleGrid(values, size, u, v) {
  const x = clamp(u, 0, 1) * (size - 1);
  const y = clamp(v, 0, 1) * (size - 1);
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const nx = Math.min(ix + 1, size - 1),
    ny = Math.min(iy + 1, size - 1);
  const fx = x - ix,
    fy = y - iy;
  return (
    (values[iy * size + ix] * (1 - fx) + values[iy * size + nx] * fx) * (1 - fy) +
    (values[ny * size + ix] * (1 - fx) + values[ny * size + nx] * fx) * fy
  );
}

// Interpolate the height on the same two triangles that form the terrain cell.
export function sampleSurface(values, size, u, v) {
  const x = clamp(u, 0, 1) * (size - 1),
    y = clamp(v, 0, 1) * (size - 1);
  const ix = Math.min(Math.floor(x), size - 2),
    iy = Math.min(Math.floor(y), size - 2);
  const fx = x - ix,
    fy = y - iy;
  const a = values[iy * size + ix],
    b = values[iy * size + ix + 1];
  const c = values[(iy + 1) * size + ix],
    d = values[(iy + 1) * size + ix + 1];
  if (fx + fy <= 1) return a + (b - a) * fx + (c - a) * fy;
  return d + (c - d) * (1 - fx) + (b - d) * (1 - fy);
}

export function tileSpace(z, x, y) {
  const lat = tileLat(y + 0.5, z);
  const lon = tileLon(x + 0.5, z);
  const sin0 = Math.sin(lat * RAD),
    cos0 = Math.cos(lat * RAD);
  const span = (CIRCUMFERENCE * cos0) / 2 ** z;
  return {
    lat,
    lon,
    span,
    point(u, v, h) {
      const latitude = tileLat(y + v, z) * RAD;
      const dl = (tileLon(x + u, z) - lon) * RAD;
      const s = Math.sin(latitude),
        c = Math.cos(latitude),
        r = RADIUS + h;
      return [
        r * c * Math.sin(dl),
        r * (s * sin0 + c * cos0 * Math.cos(dl)) - RADIUS,
        r * (sin0 * c * Math.cos(dl) - cos0 * s),
      ];
    },
    geo(u, v) {
      return [tileLat(y + v, z), tileLon(x + u, z)];
    },
  };
}

export function seededRandom(seed) {
  let state = seed | 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) | 0;
    return (state >>> 0) / 4294967296;
  };
}
