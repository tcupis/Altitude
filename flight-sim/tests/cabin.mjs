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

const c = new Cabin(undefined, random);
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
const day = new Cabin(undefined, random);
day.update(flight(), { agl: 10000, daylight: 1, hour: 17, sunSide: 1, sunHeight: 0.3 }, 0.1);
const closed = (n) => day.windows.filter((w) => w.side === n && w.blind > 0.5).length;
assert.ok(closed(1) > closed(0) && closed(0) > 0);
console.log('cabin ok');

// ---- The people ----
const share = (cabin, what) => cabin.people.guests.filter((g) => what.includes(g.doing)).length / cabin.people.guests.length;
const watch = (cabin, s, env, seconds, seen) => {
  for (let t = 0; t < seconds; t += 0.1) {
    cabin.update(s, env, 0.1);
    cabin.move(s, 0.1);
    seen?.(t);
  }
};
{
  const cruise = new Cabin(undefined, random), at = flight({ alt: 10000, groundSpeed: 480 }), env = { agl: 10000, daylight: 1, hour: 13 };
  let look = 0, back = 0, away = 0, most = 0, trolleys = 0, n = 0, jump = 0, last = null;
  const left = new Set(), returned = new Set();
  watch(cruise, at, env, 1500, () => {
    n++;
    look += share(cruise, ['look', 'glance']);
    back += share(cruise, ['rest', 'doze', 'film', 'read']);
    const up = cruise.people.guests.filter((g) => g.away === 'gone');
    for (const g of left) if (!g.away) returned.add(g);
    up.forEach((g) => left.add(g));
    away += up.length;
    most = Math.max(most, up.length);
    if (cruise.people.lanes.some((l) => l.walkers.some((w) => w.kind === 'trolley'))) trolleys++;
    const heads = cruise.people.guests.map((g) => g.turn.at);
    if (last) heads.forEach((v, i) => (jump = Math.max(jump, Math.abs(v - last[i]))));
    last = heads;
  });
  assert.ok(back / n > 0.75, 'most lie back: ' + back / n);
  assert.ok(look / n < 0.08, 'few look out high up: ' + look / n);
  assert.ok(left.size > 5 && most <= 10 && returned.size > 3, `${left.size} went, ${returned.size} came back, ${most} at once`);
  assert.ok(trolleys > 0, 'a meal is served');
  assert.ok(jump < 0.35, 'heads turn, they do not snap: ' + jump);
  assert.ok(cruise.people.poses.every(Number.isFinite) && cruise.crew.out.every(Number.isFinite));

  // Low down more look out, the ground being worth it; nobody leaves their seat.
  const low = flight({ alt: 500, vs: -3, gear: 1, groundSpeed: 150, approach: true });
  watch(cruise, low, { agl: 500, daylight: 1, hour: 13 }, 400);
  let near = 0, m = 0;
  const strapped = new Set(cruise.people.guests.filter((g) => g.away));
  watch(cruise, low, { agl: 500, daylight: 1, hour: 13 }, 120, () => { near += share(cruise, ['look', 'glance']); m++; });
  assert.ok(near / m > 2 * (look / n) && near / m > 0.06 && near / m < 0.35, 'some look out low down: ' + near / m);
  assert.equal(cruise.people.guests.filter((g) => g.away && !strapped.has(g)).length, 0);
  console.log(`people: back ${(back / n).toFixed(2)}, out high ${(look / n).toFixed(3)} low ${(near / m).toFixed(3)}, ${left.size} left their seats`);
}
{
  // The flight deck: the captain never leaves; an empty seat always has company.
  const cruise = new Cabin(undefined, random), at = flight({ alt: 10000 }), env = { agl: 10000, daylight: 0, hour: 2 };
  let gone = 0;
  const did = new Set();
  watch(cruise, at, env, 5000, () => {
    const [captain, mate] = cruise.crew.pilots;
    did.add(captain.doing).add(mate.doing);
    assert.ok(captain.doing !== 'leave');
    if (mate.away > 0.99) {
      gone++;
      if (mate.left > 0 && mate.left < 100) assert.ok(cruise.crew.guest.at > 0.8);
    }
  });
  assert.ok(gone > 0 && did.size >= 7, [...did].join());
}
