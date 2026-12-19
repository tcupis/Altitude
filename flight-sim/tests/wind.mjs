// Wind near the ground, turbulence strength, crosswinds on the wheels.
import assert from 'node:assert/strict';
import { Flight, AIRCRAFT } from '../physics.js';

const still = { wind: 0, windSpeed: 0, turbulence: 0, temp: 15, pressure: 1013.25, ground: 0 },
  M = 1 / 111194.93;
function fly(f, seconds, controls = {}, env = {}, each) {
  for (let i = 0; i < seconds * 120 && !f.s.crashed; i++) {
    f.step(1 / 120, { assist: true, throttle: f.s.throttleTarget, ...(controls.call ? controls() : controls) }, { ...still, ...env });
    if (each?.(i / 120) === false) break;
  }
  return f;
}
const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length,
  spread = (a) => Math.sqrt(mean(a.map((v) => (v - mean(a)) ** 2)));

// A wind reported as 20 kt blows at nearly that on an A380's wing, rather less on
// a Cessna's, which is below the 10 m at which it is measured.
for (const [type, low, high] of [['a380', 17, 21], ['c172', 12.5, 16.5]]) {
  const f = new Flight(type, { lat: 0, lon: 0, heading: 0 }),
    ias = [];
  fly(f, 40, { throttle: 0 }, { windSpeed: 20 }, () => void ias.push(f.s.ias));
  assert.ok(mean(ias) > low && mean(ias) < high, `${type} ${mean(ias)}`);
  assert.ok(spread(ias) > 1, 'it gusts');
}
// Gusts grow with the wind near the ground and with the weather higher up.
const gusts = (alt, env) => {
  const f = new Flight('c172', { airborne: true, alt, ias: 95 });
  f.select('targetAlt', alt / 0.3048);
  f.engage();
  const g = [];
  fly(f, 60, {}, env, (t) => void (t > 3 && g.push(f.s.gLoad)));
  assert.equal(f.s.lost.length, 0);
  return { g: spread(g), sigma: f.turbulence.sigma };
};
{
  const calm = gusts(150, {}),
    windy = gusts(150, { windSpeed: 30 }),
    high = gusts(2500, { windSpeed: 30 }),
    rough = gusts(2500, { turbulence: 0.5 });
  assert.ok(calm.g < 0.02 && windy.g > 0.08 && windy.g > 3 * high.g, JSON.stringify([calm, windy, high]));
  // Dryden: a tenth of a 30 kt wind is 1.5 m/s; moderate turbulence aloft about 3.
  assert.ok(Math.abs(windy.sigma - 1.54) < 0.1 && rough.sigma > 2.5 && rough.sigma < 3.5, `${windy.sigma} ${rough.sigma}`);
}
// Take-off run with the wind from the side: assistance holds the line, a Cessna
// left to itself turns into the wind.
const run = (type, knots, assist) => {
  const f = new Flight(type, { lat: 0, lon: 0, heading: 0 });
  f.s.brake = false;
  return fly(f, 12, { throttle: 1, assist }, { wind: 90, windSpeed: knots });
};
for (const type of ['a380', 'c172']) {
  const f = run(type, 15, true);
  assert.ok(Math.abs(f.s.lon / M) < 3 && !f.s.warning, `${type} ${f.s.lon / M} ${f.s.warning}`);
}
assert.ok(run('c172', 15, false).s.heading > 10 && run('c172', 15, false).s.heading < 120);
// Sideways speed at touchdown scrubs off through the tyres, not at once.
{
  const f = new Flight('c172', { lat: 0, lon: 0, heading: 10, airborne: true, alt: AIRCRAFT.c172.cgHeight + 0.2, ias: 62, flaps: 30 });
  f.velocity = [32, 0, 0.7];
  const side = () => Math.abs(f.velocity[1] * Math.cos((f.s.heading * Math.PI) / 180) - f.velocity[0] * Math.sin((f.s.heading * Math.PI) / 180));
  let first = null,
    later = null;
  fly(f, 3, { throttle: 0, brake: 0.2 }, { wind: 90, windSpeed: 12 }, () => {
    if (f.s.grounded) first ??= side();
    later = side();
  });
  assert.ok(first > 3 && later < 1 && !f.s.wreck && f.s.skid < 2, `${first} ${later} ${f.s.warning}`);
}
// Parked: a strong breeze does nothing, a storm turns a light aircraft over.
const park = (type, knots) => {
  const f = new Flight(type, { lat: 0, lon: 0, heading: 0, cold: true });
  f.s.brake = true;
  return fly(f, 15, { throttle: 0 }, { wind: 90, windSpeed: knots });
};
assert.ok(!park('c172', 25).s.wreck && Math.abs(park('c172', 25).s.lon / M) < 0.2);
assert.ok(park('c172', 62).s.wreck && !park('a380', 62).s.wreck);
console.log('Surface wind, turbulence strength, crosswinds and parking in a gale passed.');
