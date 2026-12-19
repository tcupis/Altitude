import assert from 'node:assert/strict';
import { Flight } from '../physics.js';
import { Navigator } from '../guidance.js';

const calm = { ground: 0, wind: 0, windSpeed: 0, temp: 15, pressure: 1013.25 };
const advance = (flight, seconds, controls = {}) => {
  for (let i = 0; i < Math.round(seconds * 120); i++) flight.step(1 / 120, controls, calm);
};
const near = (actual, expected, tolerance) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${actual} within ${tolerance} of ${expected}`);

for (const type of ['a380','c172']) {
  const f = new Flight(type, { airborne: true, alt: 3000 });
  const switches = ['lights','cabinLights','landingLights','beacon','strobes'];
  for (const name of switches) {
    f.action(name);
    for (const other of switches) assert.equal(f.s[other], other !== name);
    f.action(name);
  }
  f.fail('electrical');
  advance(f, 1);
  assert.equal(f.s.electrical,false);
  assert.ok(switches.every(name => f.s[name]));
}

// Each hydraulic circuit has an independent failure and pump supply.
{
  const f = new Flight('a380', { airborne: true, alt: 3000 });
  f.fail('green');
  f.action('flapsDown');
  f.action('gear');
  advance(f, 5, { throttle: 0.6 });
  assert.ok(f.s.greenPressure < 0.03 && f.s.yellowPressure > 0.97);
  near(f.s.hydraulicPressure, 0.5, 0.03);
  assert.ok(f.s.flaps > 0 && f.s.gear > 0 && f.s.gear < 0.9);
  f.fail('yellow');
  advance(f, 5, { throttle: 0.6 });
  const previousGear = f.s.gear;
  advance(f, 2, { throttle: 0.6 });
  assert.ok(f.s.hydraulicPressure < 0.03);
  near(f.s.gear, previousGear, 0.001);
  f.fail('green');
  f.fail('engine1');
  f.fail('engine2');
  advance(f, 5, { throttle: 0.6 });
  assert.ok(f.s.greenPressure < 0.04);
  f.action('greenPump');
  advance(f, 5, { throttle: 0.6 });
  assert.ok(f.s.greenPressure > 0.97 && f.s.yellowPressure < 0.03);
  f.fail('hydraulic');
  advance(f, 5, { throttle: 0.6 });
  assert.ok(f.s.hydraulicPressure < 0.03);
}

// Cabin altitude follows a schedule while pressurised and rises after failure.
{
  const f = new Flight('a380', { airborne: true, alt: 11000 });
  f.action('ap');
  f.action('autothrottle');
  advance(f, 3, { throttle: 0.6 });
  const cabinBefore = f.s.cabinAltitude;
  assert.ok(f.s.pressurised && cabinBefore < 9000);
  f.fail('pressurisation');
  advance(f, 30, { throttle: 0.6 });
  assert.ok(!f.s.pressurised && f.s.cabinAltitude > cabinBefore + 2000);
  assert.equal(f.s.warning, 'CABIN ALTITUDE');
}

// Transfer direction is exclusive, preserves fuel mass and changes balance.
{
  const f = new Flight('a380', { unlimited: true });
  const total = f.s.fuel;
  f.action('transferLeft');
  advance(f, 10);
  assert.ok(f.s.fuelLeft > f.s.fuelRight + 200);
  near(f.s.fuel, total, 0.001);
  f.action('transferRight');
  assert.ok(!f.s.transferLeft && f.s.transferRight);
  advance(f, 20);
  assert.ok(f.s.fuelRight > f.s.fuelLeft + 200);
  f.action('transferRight');
  assert.ok(!f.s.transferLeft && !f.s.transferRight);
  near(f.s.fuelLeft + f.s.fuelRight, total, 0.001);
}

// Fuel selector feeds either individual C172 tank, or both together.
{
  const f = new Flight('c172');
  advance(f, 5, { throttle: 0.8 });
  near(f.s.fuelLeft, f.s.fuelRight, 0.001);
  f.action('tank');
  assert.equal(f.s.tank, 'LEFT');
  const beforeRight = f.s.fuelRight;
  const beforeLeft = f.s.fuelLeft;
  advance(f, 10, { throttle: 0.8 });
  assert.ok(f.s.fuelLeft < beforeLeft);
  near(f.s.fuelRight, beforeRight, 1e-6);
  f.action('tank');
  assert.equal(f.s.tank, 'RIGHT');
  const left = f.s.fuelLeft;
  advance(f, 10, { throttle: 0.8 });
  near(f.s.fuelLeft, left, 1e-6);
  assert.ok(f.s.fuelRight < beforeRight);
  f.action('tank');
  assert.equal(f.s.tank, 'BOTH');
}

// Overspeed builds up rather than breaking things at once; recovery clears damage.
{
  const f = new Flight('a380', { airborne: true, alt: 3000, ias: 455 });
  advance(f, 0.2, { throttle: 1 });
  assert.equal(f.s.damage, 0);
  advance(f, 5, { throttle: 1 });
  assert.ok(f.s.overspeed && f.s.damage > 0.05);
  assert.equal(f.s.warning, 'STRUCTURAL FAILURE');
  f.action('recover');
  assert.equal(f.s.damage, 0);
}

for (const type of ['a380', 'c172']) {
  const jet = type === 'a380';
  const f = new Flight(type, { cold: true, fuelPct: 50, payloadPct: 50 });
  for (const action of [
    'battery',
    'fuel',
    'pump',
    'hyd',
    'alternator',
    'avionics',
    jet ? 'apu' : 'mixture',
    'start',
  ])
    f.action(action);
  advance(f, 30, { throttle: 0 });
  assert.ok(f.s.engineRunning.every(Boolean), `${type} cold start`);
  f.action('brake');
  f.action('flapsDown');
  if (jet) f.action('flapsDown');
  let airborne;
  for (let i = 0; i < 120 * 80; i++) {
    f.step(1 / 120, { throttle: 1, pitch: f.s.ias > f.spec.vr * 0.87 ? 1 : 0, assist: true }, calm);
    if (!f.s.grounded) {
      airborne = true;
      break;
    }
  }
  assert.ok(airborne && !f.s.crashed, `${type} takeoff`);
  advance(f, 4, { throttle: 1, pitch: 0.25, assist: true });
  assert.ok(f.s.alt > f.spec.cgHeight);
  f.action('ap');
  f.fail('pitot');
  advance(f, 0.25, { throttle: 0.5 });
  assert.ok(!f.s.ap);
  assert.equal(f.s.warning, 'PITOT FAILURE');

  // Approach mode follows the glide path and compresses the landing gear at
  // touchdown before the extra compression settles.
  const landing = new Flight(type, {
    airborne: true,
    alt: 250 + f.spec.cgHeight,
    lat: 0,
    lon: 0,
    heading: 0,
    gear: true,
    flaps: jet ? 40 : 30,
    ias: f.spec.vref,
    fuelPct: 30,
  });
  const nav = new Navigator();
  nav.begin(type);
  nav.setDestination({ id: 'T 36', lat: 4600 / 111194.9, lon: 0, course: 0, length: 3000, elev: 0 });
  landing.action('ap');
  landing.action('approach');
  let touchdown = false;
  for (let i = 0; i < 120 * 200; i++) {
    landing.step(1 / 120, { throttle: 0.5, assist: true }, { ...calm, ...nav.solve(landing.s) });
    if (landing.s.grounded) {
      touchdown = true;
      assert.ok(!landing.s.crashed && landing.s.lastLandingVs < 2, `${type} touchdown`);
      assert.ok(landing.s.suspensionCompression > 0);
      assert.ok(landing.s.ap, `${type} continues into the rollout`);
      break;
    }
  }
  assert.ok(touchdown);
  advance(landing, 3, { throttle: 0, brake: 1 });
  assert.ok(landing.s.suspensionCompression < 0.005);
}

// The public step subdivides frame intervals, so 30 Hz and 120 Hz callers
// produce equivalent trajectories over the same simulated time.
{
  const a = new Flight('c172', { airborne: true, alt: 2000 });
  const b = new Flight('c172', { airborne: true, alt: 2000 });
  const controls = { throttle: 0.7, pitch: 0.2, roll: 0.2 };
  advance(a, 10, controls);
  for (let i = 0; i < 300; i++) b.step(1 / 30, controls, calm);
  for (const key of ['alt', 'ias', 'heading', 'pitch', 'roll']) near(a.s[key], b.s[key], 1e-5);
}

console.log('Flight physics and systems checks passed (A380 and C172).');
