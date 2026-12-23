// Keeps the flight in progress in this browser, so that it can continue after the page
// closes, reloads or loses its graphics. One flight is kept. Damaged aircraft are not.
import { Flight, AIRCRAFT } from './physics.js';
const KEY = 'altitudeFlight';
const VERSION = 1;
// Parts of the flight state that belong to live objects, and are rebuilt with them.
const LIVE = new Set(['wing', 'lost', 'torn', 'dents', 'shed', 'strain', 'tyres', 'wxRadar', 'guideAction', 'sense', 'plan']);
const MOTION = ['velocity', 'rotation', 'angularVelocity', 'tanks'];
const MEMORY = ['time', 'trimAlpha', 'autoThrottleIntegral', 'selected', 'vsCommand', 'autoSpoiler', 'spoilerTravel', 'lastGround'];
const numbers = (list, n) => Array.isArray(list) && list.length === n && list.every(Number.isFinite);

export const intact = (s) => !s.wreck && !s.crashed && !s.lost.length;

export function snapshot(flight) {
  const state = Object.fromEntries(Object.entries(flight.s).filter(([k, v]) => !LIVE.has(k) && v !== undefined));
  return JSON.parse(JSON.stringify({ type: flight.type, state, motion: Object.fromEntries([...MOTION, ...MEMORY].map((k) => [k, flight[k]])) }));
}
export function restore({ type, state, motion }, cfg = {}) {
  const flight = new Flight(type, {
    ...cfg, lat: state.lat, lon: state.lon, alt: state.alt, heading: state.heading, airborne: !state.grounded, seed: 1 + Math.floor(Math.random() * 1e9),
  });
  for (const k of Object.keys(flight.s)) if (!LIVE.has(k) && Object.hasOwn(state, k)) flight.s[k] = state[k];
  flight.s.failures = { ...state.failures };
  for (const k of [...MOTION, ...MEMORY]) if (motion[k] !== undefined) flight[k] = motion[k];
  return flight;
}
function usable(saved) {
  const { version, flight, nav } = saved || {},
    s = flight?.state,
    m = flight?.motion;
  return version === VERSION && Object.hasOwn(AIRCRAFT, flight?.type) && typeof nav?.dest === 'string' && Array.isArray(nav.route) &&
    [s?.lat, s?.lon, s?.alt, s?.heading, s?.fuel, s?.ias].every(Number.isFinite) && Math.abs(s.lat) <= 90 &&
    s.engines?.length === AIRCRAFT[flight.type].engineCount && s.failures && typeof s.failures === 'object' &&
    numbers(m?.velocity, 3) && numbers(m.rotation, 4) && numbers(m.angularVelocity, 3) && numbers(m.tanks, 2);
}
export function readFlight() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return usable(saved) ? saved : null;
  } catch {
    return null;
  }
}
export function writeFlight(saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: VERSION, ...saved }));
    return true;
  } catch {
    return false; // storage may be blocked or full
  }
}
export function clearFlight() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored either.
  }
}
