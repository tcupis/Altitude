// Where the sun, moon and stars stand, and how bright the sun is.
import * as T from 'three';
const { clamp, smoothstep } = T.MathUtils;

// NOAA solar position (general solar position approximation). Returns the
// unit vector to the sun in the local frame: +X east, +Y up, -Z north.
// The time-of-day presets are UTC hours on a fixed equinox day.
export const SUN_DAY = 265;
function equationOfTime(g) {
  return (
    229.18 *
    (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  );
}
export function sunDirection(lat, lon, utcHours, out, day = SUN_DAY) {
  const d = day + Math.floor(utcHours / 24),
    h = ((utcHours % 24) + 24) % 24,
    g = ((2 * Math.PI) / 365) * (d - 1 + (h - 12) / 24);
  const eqtime = equationOfTime(g);
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const solarMinutes = h * 60 + eqtime + 4 * lon,
    hourAngle = ((solarMinutes / 4 - 180) * Math.PI) / 180,
    phi = (lat * Math.PI) / 180;
  const sinEl = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle),
    el = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  // Azimuth from north, clockwise.
  const az =
    Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) + Math.PI;
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}
// UTC hour at which the sun stands in direction sun (inverse of sunDirection,
// to the minute), for callers that only know the sun's position.
export function utcFromSun(lat, lon, sun, day = SUN_DAY) {
  const phi = (lat * Math.PI) / 180;
  const H = Math.atan2(-sun.x, Math.cos(phi) * sun.y + Math.sin(phi) * sun.z);
  const solar = 12 + (H * 12) / Math.PI;
  const eq = equationOfTime(((2 * Math.PI) / 365) * (day - 1 + (solar - lon / 15 - 12) / 24));
  return (((solar - lon / 15 - eq / 60) % 24) + 24) % 24;
}
// The fixed date is the 2021 September equinox, two days after the Harvest Moon.
export const MOON_YEAR = 2021;
export const RAD = Math.PI / 180;
// Low-precision lunar ephemeris (Schlyter): geocentric right ascension and
// declination, the distance in Earth radii and the sun's mean longitude.
function lunarPosition(d) {
  const { sin, cos, atan2, hypot, sqrt } = Math;
  const N = (125.1228 - 0.0529538083 * d) * RAD,
    i = 5.1454 * RAD,
    w = (318.0634 + 0.1643573223 * d) * RAD,
    e = 0.0549,
    M = (115.3654 + 13.0649929509 * d) * RAD;
  let E = M + e * sin(M) * (1 + e * cos(M));
  for (let k = 0; k < 4; k++) E -= (E - e * sin(E) - M) / (1 - e * cos(E));
  const xv = 60.2666 * (cos(E) - e),
    yv = 60.2666 * sqrt(1 - e * e) * sin(E);
  const v = atan2(yv, xv),
    r = hypot(xv, yv);
  const xh = cos(N) * cos(v + w) - sin(N) * sin(v + w) * cos(i),
    yh = sin(N) * cos(v + w) + cos(N) * sin(v + w) * cos(i),
    zh = sin(v + w) * sin(i);
  const Ms = (356.047 + 0.9856002585 * d) * RAD,
    Ls = Ms + (282.9404 + 4.70935e-5 * d) * RAD,
    Lm = M + w + N,
    D = Lm - Ls,
    F = Lm - N;
  const lon =
    atan2(yh, xh) +
    RAD *
      (-1.274 * sin(M - 2 * D) +
        0.658 * sin(2 * D) -
        0.186 * sin(Ms) -
        0.059 * sin(2 * M - 2 * D) -
        0.057 * sin(M - 2 * D + Ms) +
        0.053 * sin(M + 2 * D) +
        0.046 * sin(2 * D - Ms) +
        0.041 * sin(M - Ms) -
        0.035 * sin(D) -
        0.031 * sin(M + Ms));
  const lat =
    atan2(zh, hypot(xh, yh)) +
    RAD * (-0.173 * sin(F - 2 * D) - 0.055 * sin(M - F - 2 * D) - 0.046 * sin(M + F - 2 * D) + 0.033 * sin(F + 2 * D));
  const ecl = (23.4393 - 3.563e-7 * d) * RAD;
  const x = cos(lon) * cos(lat),
    y = sin(lon) * cos(lat),
    z = sin(lat);
  const ye = y * cos(ecl) - z * sin(ecl),
    ze = y * sin(ecl) + z * cos(ecl);
  return { ra: atan2(ye, x), dec: atan2(ze, hypot(x, ye)), r, Ls };
}
// Local sidereal angle and the rotation from the local frame (+X east, +Y up,
// -Z north) to equatorial coordinates, for the moon and the stars.
function sidereal(lat, lon, utcHours, day, year) {
  const d = 367 * year - Math.floor((7 * year) / 4) - 730500 + day + utcHours / 24;
  const moon = lunarPosition(d);
  const lst = moon.Ls + Math.PI + (utcHours * 15 + lon) * RAD;
  return { d, moon, lst, phi: lat * RAD };
}
export function moonDirection(lat, lon, utcHours, out, day = SUN_DAY, year = MOON_YEAR) {
  const { moon, lst, phi } = sidereal(lat, lon, utcHours, day, year);
  const H = lst - moon.ra,
    cd = Math.cos(moon.dec),
    sd = Math.sin(moon.dec);
  const east = -cd * Math.sin(H),
    north = Math.cos(phi) * sd - Math.sin(phi) * cd * Math.cos(H),
    up = Math.sin(phi) * sd + Math.cos(phi) * cd * Math.cos(H);
  // Topocentric: seen from the surface, one Earth radius above the centre.
  return out.set(east * moon.r, up * moon.r - 1, -north * moon.r).normalize();
}
export function celestialMatrix(lat, lon, utcHours, out, day = SUN_DAY, year = MOON_YEAR) {
  const { lst, phi } = sidereal(lat, lon, utcHours, day, year);
  const cl = Math.cos(lst),
    sl = Math.sin(lst),
    cp = Math.cos(phi),
    sp = Math.sin(phi);
  // Rows of the equatorial-to-local rotation, written transposed.
  return out.set(-sl, cp * cl, sp * cl, cl, cp * sl, sp * sl, 0, sp, -cp);
}
// Colour and relative strength of direct sunlight at the ground for a sun
// direction and haze coefficient (per metre), from the same model as the sky.
// Optional helper for lighting: white at noon, orange-red near the horizon.
export function sunlight(sun, haze = 0.000032, out = new T.Color(), altitude = 50) {
  const chapman = (x, h, mu) => {
    const c = Math.sqrt(1.5708 * x);
    if (mu >= 0) return (c / ((c - 1) * mu + 1)) * Math.exp(-h);
    const x0 = Math.sqrt(1 - mu * mu) * x;
    return 2 * Math.sqrt(1.5708 * x0) * Math.exp(Math.min(x - h - x0, 60)) - (c / ((c - 1) * -mu + 1)) * Math.exp(-h);
  };
  const h = clamp(altitude*.001,.001,40),
    r = 6360 + h,
    mu = sun.y,
    hz = haze * 1000,
    t = Math.min(1, Math.max(0, (hz - 0.15) / 0.75)),
    ha = 1.25 + (0.42 - 1.25) * t * t * (3 - 2 * t),
    aer = hz + 0.005;
  const tr = 8 * chapman(r / 8, h / 8, mu),
    tm = ha * chapman(r / ha, h / ha, mu);
  const s = r / 6385,
    to = 15 / Math.max(Math.sqrt(Math.max(1 - s * s * (1 - mu * mu), 0)), 0.06);
  const limb = -Math.sqrt(Math.max(0, 1 - (6360 / r) ** 2));
  const disc = smoothstep(mu, limb - .0068, limb + .0068);
  const k = [0.005802, 0.013558, 0.0331].map((b, i) => disc * Math.exp(-(b * tr + aer * tm + [0.00065, 0.001881, 0.000085][i] * to)));
  return out.setRGB(k[0], k[1] * 0.97, k[2] * 0.93);
}
