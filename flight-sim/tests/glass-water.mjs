// Rain on the cockpit glass answers to gravity, to the air, and to how the aircraft moves.
import assert from 'node:assert/strict';
import { GlassWater, pane, toDeck } from '../glass-water.js';
import { Flight } from '../physics.js';

// The captain's front pane and the side window beside it, roughly.
const front = () => pane([-0.22, 0.63, -0.74], [[-1, -0.42, -1.02], [0, -0.42, -1.3], [0, 0.34, -0.66], [-0.9, 0.34, -0.41]]);
const left = () => pane([-1, 0.2, -0.2], [[-1, -0.42, -1.02], [-1.27, -0.33, -0.28], [-1.09, 0.33, 0.02], [-0.9, 0.34, -0.41]]);
const LEVEL = [0, 0, 9.8];
let seed = 1;
const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/** Mean way that big drops run in two seconds, along (starboard/aft) and up the pane. */
function run({ felt = LEVEL, air = [0, 0, 0], of = front, r = 0.0032 }) {
  seed = 7; // the same drops each time, so only the forces differ
  const water = new GlassWater([of()], { random }),
    p = water.panes[0];
  for (let i = 0; i < 60; i++) water.add(0, p.low[0] + (0.3 + 0.4 * random()) * (p.high[0] - p.low[0]), p.low[1] + (0.35 + 0.3 * random()) * (p.high[1] - p.low[1]), r);
  let [x, y, n] = [0, 0, 0];
  for (let i = 0; i < 12; i++) water.step(1 / 60, { felt: toDeck(felt), air: toDeck(air) });
  for (let i = 0; i < water.count; i++) if (water.r[i] > r * 0.8) [x, y, n] = [x + water.vx[i], y + water.vy[i], n + 1];
  return [x / n, y / n];
}
const parked = run({});
assert.ok(parked[1] < -0.1 && Math.abs(parked[0]) < 0.2 * -parked[1], 'gravity: down the glass ' + parked);
assert.deepEqual(run({ r: 0.0009 }), [0, 0], 'small drops hold on');
assert.ok(run({ air: [-20, 0, 0] })[1] < 0, 'a slow taxi does not hold up big drops');
assert.ok(run({ air: [-60, 0, 0] })[1] > 0.3, 'the slipstream of the take-off run drives them up');
assert.ok(run({ air: [-60, 0, 0], r: 0.0014 })[1] > 0.02, 'and smaller ones');
for (const felt of [LEVEL, [0, 0, 88], [0, 0, -15]]) assert.ok(run({ felt, air: [-600, 0, 20] }).every((v) => !(Math.abs(v) > 50)), 'supersonic and under load it stays within reason');
const side = run({ air: [-35, 0, 0], of: left });
assert.ok(side[0] > 0.1 && Math.abs(side[1]) < side[0], 'and aft along the side windows ' + side);
assert.ok(run({ felt: [4, 0, 9.8] })[1] < parked[1] * 1.15, 'braking throws them forwards, down the pane');
assert.ok(run({ felt: [-5, 0, 9.8] })[1] > parked[1] * 0.85, 'thrust holds them back');
assert.ok(run({ felt: [0, 5, 8.4] })[0] > 0.1, 'a turn with too much bank lets them slide to the low side');
assert.ok(run({ felt: [0, -5, 8.4] })[0] < -0.1, 'and a skid to the other');
assert.ok(run({ air: [0, -14, 0] })[0] < parked[0] - 0.02 && run({ air: [0, 14, 0] })[0] > parked[0] + 0.02, 'a crosswind pushes them over');

// Rain strikes the windward glass.
const down = toDeck([0, 0, 1]),
  hits = (of, air) => GlassWater.exposure(of(), toDeck(air), down);
assert.ok(hits(front, [-70, 0, 0]) > 4 * hits(front, [0, 0, 0]), 'more rain ahead with speed');
assert.ok(hits(left, [0, 14, 0]) > 1 && hits(left, [0, -14, 0]) === 0, 'the lee side stays dry');

// Many small drops become fewer larger ones, water is not made from nothing, and it dries.
{
  const water = new GlassWater([front()], { random }),
    p = water.panes[0],
    forces = { felt: toDeck(LEVEL), air: [0, 0, 0] };
  p.rain = 0.8;
  for (let i = 0; i < 600; i++) water.step(1 / 60, forces);
  assert.ok(water.count > 150 && water.count <= water.most);
  assert.ok(Math.max(...water.r.slice(0, water.count)) > 0.0026, 'drops merge');
  for (let i = 0; i < water.count; i++) assert.ok(Number.isFinite(water.x[i] + water.y[i] + water.vx[i]) && water.x[i] >= p.low[0] && water.x[i] <= p.high[0]);
  // A wiper clears its sweep.
  const blade = { of: 0, x: (p.low[0] + p.high[0]) / 2, y: p.low[1] },
    inside = () => [...Array(water.count).keys()].filter((i) => {
      const [dx, dy] = [water.x[i] - blade.x, water.y[i] - blade.y], d = Math.hypot(dx, dy);
      return d > 0.12 && d < 0.4 && Math.abs(Math.atan2(dx, dy)) < 0.8;
    }).length;
  p.rain = 0;
  assert.ok(inside() > 20);
  water.wipe({ blades: [blade], inner: 0.1, outer: 0.45, from: -1, to: 1 });
  assert.equal(inside(), 0);
  for (let i = 0; i < 60 * 240; i++) water.step(1 / 60, { ...forces, air: toDeck([-60, 0, 0]) });
  assert.equal(water.count, 0, 'dry again');
}

// What the flight model reports.
{
  const calm = { ground: 0, temp: 15, pressure: 1013, windSpeed: 0, turbulence: 0 },
    f = new Flight('a380', { lat: 48, lon: 7, alt: 10, heading: 0 });
  for (let i = 0; i < 240; i++) f.step(1 / 120, { throttle: 0, brake: 1 }, calm);
  assert.ok(Math.abs(f.s.sense.felt[2] - 9.8) < 0.4 && Math.hypot(...f.s.sense.air) < 0.5, 'at rest ' + JSON.stringify(f.s.sense));
  f.s.brake = false;
  for (let i = 0; i < 1200; i++) f.step(1 / 120, { throttle: 1 }, calm);
  assert.ok(f.s.sense.felt[0] < -0.7, 'pressed back on the take-off run');
  assert.ok(Math.abs(f.s.sense.air[0] * -1 - f.s.groundSpeed * 0.5144) < 1.5, 'its own wind');
  for (let i = 0; i < 90; i++) f.step(1 / 120, { throttle: 0, brake: 1 }, calm);
  assert.ok(f.s.sense.felt[0] > 1, 'thrown forward when braking');
  const wind = new Flight('a380', { lat: 48, lon: 7, alt: 10, heading: 0 });
  for (let i = 0; i < 240; i++) wind.step(1 / 120, { brake: 1 }, { ...calm, wind: 90, windSpeed: 25 });
  assert.ok(wind.s.sense.air[1] < -5, 'an east wind blows from the right');
}
console.log('Rain on the glass passed: gravity, slipstream, turns, braking, wind, wipers, merging and drying.');
