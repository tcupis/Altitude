import assert from 'node:assert/strict';
import { Cabin, cabinPhase, solarHour } from '../cabin.js';

// Repeatable random numbers.
let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const flight = (extra) => ({ grounded: false, engines: [0.7], vs: 0, gear: 0, approach: false, electrical: true, cabinLights: true, alt: 10000, ...extra });
const shut = (c) => c.windows.filter((w) => w.blind > 0.5).length / c.windows.length;
const glow = (c) => c.zones.reduce((n, z) => n + z[0] + z[1] + z[2], 0);
const run = (c, s, env, seconds, step = 0.1) => {
  for (let t = 0; t < seconds; t += step) c.update(s, env, step);
};

assert.equal(solarHour(23, 30), 1);
assert.equal(cabinPhase({ grounded: false, engines: true, agl: 10000, vs: 0, dark: true, hour: 2, aloft: 9000 }), 'sleep');
assert.equal(cabinPhase({ grounded: false, engines: true, agl: 500, vs: -4, dark: true, hour: 2 }), 'critical');

const c = new Cabin([53, 44], random);
const night = { agl: 10000, daylight: 0, hour: 2 };
c.update(flight(), night, 0.1);
assert.equal(c.phase, 'sleep');
assert.ok(shut(c) > 0.6 && shut(c) < 0.99, 'most, not all, shut the blind to sleep: ' + shut(c));
const asleep = glow(c);

// A city below wakes people on that side more than the other.
run(c, flight(), { ...night, city: { near: 1, side: 1 } }, 80);
const side = (n) => c.windows.filter((w) => w.side === n && w.blind > 0.5).length;
assert.ok(side(1) < side(0), `city side ${side(1)} shut, far side ${side(0)}`);

// On approach the lights come up and the blinds open, within a minute or two.
run(c, flight({ vs: -5, approach: true, alt: 2000 }), { ...night, agl: 2000 }, 100);
assert.equal(c.phase, 'arrival');
assert.ok(shut(c) < 0.15, 'approach ' + shut(c));
assert.ok(glow(c) > asleep * 5);
// For landing nearly all are up, and the lights are dimmed again.
const before = glow(c);
run(c, flight({ vs: -4, gear: 1, alt: 300 }), { ...night, agl: 300 }, 60);
assert.ok(shut(c) < 0.05 && glow(c) < before);

// No power, no light.
c.update(flight({ electrical: false, alt: 300 }), { ...night, agl: 300 }, 0.1);
assert.equal(c.lights.filter((v, i) => i < 64 * 4 * 4 && i % 4 < 3 && v > 0).length, 0);

// By day habits differ, and low sun closes more on the bright side.
const day = new Cabin([53, 44], random);
day.update(flight(), { agl: 10000, daylight: 1, hour: 17, sunSide: 1, sunHeight: 0.3 }, 0.1);
const closed = (n) => day.windows.filter((w) => w.side === n && w.blind > 0.5).length;
assert.ok(closed(1) > closed(0) && closed(0) > 0);
console.log('cabin ok');
