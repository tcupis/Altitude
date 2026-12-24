// Time warp: the same flight in fewer seconds, and normal speed whenever the pilot is needed.
import assert from 'node:assert/strict';
import { Flight } from '../physics.js';
import { Navigator, offset, leg } from '../guidance.js';
import { Warp, obstacle } from '../warp.js';

const end = { id: 'TEST 36', lat: 48, lon: 7, course: 0, length: 3500, elev: 100, grade: 0 };
const air = { temp: 15, pressure: 1013, ground: 0 };
function begin(type = 'a380', route = []) {
  const from = offset(end, 200, type === 'a380' ? 260000 : 60000),
    f = new Flight(type, { ...from, heading: 20, airborne: true, alt: type === 'a380' ? 9000 : 1500, ias: type === 'a380' ? 260 : 100, fuelPct: 60 }),
    nav = new Navigator();
  nav.begin(type);
  nav.setDestination(end);
  nav.route.push(...route);
  f.step(1 / 120, {}, { ...air, ...nav.solve(f.s) });
  f.action('ap');
  f.action('nav');
  return { f, nav, s: f.s, warp: new Warp() };
}
const state = ({ s, nav }, more = {}) => ({ s, nav: nav.info, light: false, height: s.alt, wx: null, waypoint: nav.route.length > 0, ...more });
// One picture's worth, as main.js does it. Returns what the warp said.
let acc = 0;
function frame(g, dt = 1 / 60, more) {
  const said = g.warp.update(state(g, more), dt);
  acc += dt * g.warp.factor;
  while (acc >= 1 / 120) {
    g.f.step(1 / 120, { throttle: 0 }, { ...air, ...g.nav.solve(g.s) });
    acc -= 1 / 120;
  }
  return said;
}

// Refusals.
{
  const g = begin();
  assert.equal(obstacle(state(g)), '');
  assert.match(obstacle(state(g, { height: 300 })), /low/i);
  assert.match(obstacle(state(g, { wx: { turbulence: 0.7 } })), /turbulence/i);
  const cell = (x, z) => ({ wx: { turbulence: 0, storm: 0, cells: [{ x, z, radius: 4000, storm: 0.8, top: 12000 }] } });
  g.s.track = 0;
  assert.match(obstacle(state(g, cell(0, -9000))), /ahead/, 'a storm to the north');
  assert.equal(obstacle(state(g, cell(0, 30000))), '', 'one behind');
  assert.equal(obstacle(state(g, cell(20000, -9000))), '', 'one well to the side');
  g.s.ap = false;
  assert.match(g.warp.change(1, state(g)), /autopilot/);
  assert.equal(g.warp.rate, 1);
}
// Choosing: up, down and round again.
{
  const g = begin(), seen = [];
  for (let i = 0; i < 5; i++) assert.equal(g.warp.change(0, state(g)), ''), seen.push(g.warp.rate);
  assert.deepEqual(seen, [2, 4, 8, 16, 1]);
  g.warp.change(1, state(g));
  g.warp.change(-1, state(g));
  g.warp.change(-1, state(g));
  assert.equal(g.warp.rate, 1);
}
// The same path whatever the speed.
{
  const fast = begin(), slow = begin();
  acc = 0;
  for (let i = 0; i < 4; i++) fast.warp.change(1, state(fast));
  assert.equal(fast.warp.rate, 16);
  for (let i = 0; i < 60 * 15; i++) assert.equal(frame(fast), '');
  acc = 0;
  for (let i = 0; i < 60 * 15 * 16; i++) frame(slow);
  assert.ok(leg(fast.s, slow.s).distance < 5, 'same place');
  assert.ok(Math.abs(fast.s.fuel - slow.s.fuel) < 1, 'same fuel');
}
// A turn at a waypoint is flown at normal speed, and time runs on afterwards. It stops for good
// at the start of the descent.
{
  const a = offset(end, 200, 215000), via = { id: 'VIA', ...offset(a, 80, 9000) }, g = begin('a380', [via]);
  acc = 0;
  g.warp.change(1, state(g));
  g.warp.change(1, state(g));
  let banked = 0, again = false, said = '';
  for (let i = 0; i < 60 * 3600 && !said; i++) {
    said = frame(g);
    if (Math.abs(g.s.roll) > 8) banked = Math.max(banked, g.warp.factor);
    if (!g.nav.route.length && g.warp.factor === 4) again = true;
  }
  assert.equal(banked, 1, 'no steep turn in fast time');
  assert.ok(again, 'fast again after the turn');
  assert.match(said, /descent|approach/i);
  assert.equal(g.warp.rate, 1);
}
// A failure or a warning ends it.
{
  const g = begin();
  g.warp.change(1, state(g));
  frame(g);
  g.f.fail('flaps');
  assert.match(frame(g), /failed/);
  g.f.fail('flaps');
  g.warp.change(1, state(g));
  g.f.fail('engine2');
  g.f.step(1 / 120, { throttle: 0 }, { ...air, ...g.nav.solve(g.s) });
  assert.ok(frame(g));
  assert.equal(g.warp.factor, 1);
}
console.log('Time warp passed.');
