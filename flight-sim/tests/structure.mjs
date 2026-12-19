// Wing flex, overload, overspeed, collisions that tear parts off, and repair.
import assert from 'node:assert/strict';
import { Flight } from '../physics.js';
import { AIRFRAME, Structure, wingOffset } from '../structure.js';
import { HULL } from '../hull.js';
import { SolidList } from '../geo/solids.js';
const flatten = (pack) => ({ pack, index: 0, x: 0, y: 0, z: 0, state: {} });

const M = 1 / 111194.93,
  still = { wind: 0, windSpeed: 0, turbulence: 0, temp: 15, pressure: 1013.25, ground: 0 };
function fly(f, seconds, controls = {}, env = {}, each) {
  for (let i = 0; i < seconds * 120 && !f.s.crashed; i++) {
    f.step(1 / 120, { assist: true, throttle: f.s.throttleTarget, ...controls }, { ...still, ...env, near: env.near?.() });
    each?.(i / 120);
    for (const k of ['lat', 'lon', 'alt', 'pitch', 'roll', 'gLoad', 'ias']) assert.ok(Number.isFinite(f.s[k]), k);
    for (const k of ['bend', 'wave', 'twist']) assert.ok(f.s.wing[k].every(Number.isFinite), k);
  }
}
const fresh = (type, o) => new Flight(type, { airborne: true, alt: 2500, ...o });

for (const type of ['a380', 'c172']) {
  const jet = type === 'a380',
    { parts } = AIRFRAME[type],
    vne = jet ? 340 : 163;
  // Every part that can be struck off has points on the hull, and its parent exists.
  const s = { damage: 0 },
    shape = new Structure(type, s);
  for (const [name, part] of Object.entries(parts)) {
    if (part.on) assert.ok(parts[part.on], name);
    if (!part.box || part.body) continue;
    let points = 0;
    for (let i = 0; i < HULL[type].length; i += 4) if (shape.at(HULL[type][i], HULL[type][i + 1], HULL[type][i + 2]) === name) points++;
    if (!/^(gear|wing)/.test(name)) assert.ok(points > 0, `${type} ${name} has no hull points`);
  }

  // Still air holds the wings steady; rough air works them, each on its own.
  const range = (turbulence) => {
    const f = fresh(type),
      out = { low: Infinity, high: -Infinity, apart: 0 };
    fly(f, 20, {}, { turbulence, wind: 50, windSpeed: 15 }, (t) => {
      if (t < 4) return;
      const [a, b] = f.s.wing.bend;
      out.low = Math.min(out.low, a);
      out.high = Math.max(out.high, a);
      out.apart = Math.max(out.apart, Math.abs(a - b));
    });
    assert.equal(f.s.lost.length, 0);
    return out;
  };
  const calm = range(0),
    light = range(0.15),
    rough = range(0.6),
    unit = jet ? 1 : 0.03;
  assert.ok(calm.high - calm.low < 0.05 * unit, `${type} calm ${calm.high - calm.low}`);
  assert.ok(light.high - light.low > 0.25 * unit && light.apart > 0.1 * unit, `${type} light ${JSON.stringify(light)}`);
  assert.ok(rough.high - rough.low > 1.5 * (light.high - light.low), `${type} rough`);
  assert.ok(wingOffset(type, { bend: [1, 2], wave: [0, 0], twist: [0, 0] }, 39) > wingOffset(type, { bend: [1, 2], wave: [0, 0], twist: [0, 0] }, -39));

  // Well beyond the design speed it flutters, and a light surface goes first.
  const fast = fresh(type, { ias: vne * 1.3 });
  let first = null;
  fly(fast, 12, { throttle: 1 }, {}, () => {
    if (fast.s.ias < vne * 1.3) fast.velocity = fast.velocity.map((v) => v * 1.002);
    first ??= fast.s.lost[0];
  });
  assert.ok(/^(aileron|elevator|rudder)/.test(first), `${type} first loss ${first}`);
  assert.ok(fast.s.lost.length > 2 && fast.s.flutter > 0.5);
  // At a normal speed nothing breaks, whatever the pilot does with the assistance on.
  const gentle = fresh(type, { ias: vne * 0.75 });
  fly(gentle, 15, { pitch: 1, roll: 1 });
  assert.equal(gentle.s.lost.length, 0, `${type} ${gentle.s.lost}`);
  // A full pull at high speed without assistance folds a wing or the tail.
  const pull = fresh(type, { ias: vne * 0.98 });
  fly(pull, 5, { assist: false, pitch: 1, throttle: 1 });
  assert.ok(pull.s.lost.some((n) => /^(wing|tailplane)/.test(n)), `${type} pull ${pull.s.lost}`);
  assert.equal(pull.s.warning, 'STRUCTURAL FAILURE');

  // Without a wing tip it can still be held; without a wing it cannot.
  for (const [part, held] of [['wingTipLeft', true], ['wingLeft', false]]) {
    const f = fresh(type);
    fly(f, 2);
    f.structure.detach(part);
    f.broke([part.replace('Tip', '')]);
    let most = 0;
    fly(f, 10, {}, {}, () => (most = Math.max(most, Math.abs(f.s.roll))));
    assert.equal(most < 35, held, `${type} without ${part} rolls to ${most.toFixed(0)}`);
    assert.ok(f.s.roll < 0 || !held, 'it rolls towards the short wing');
  }

  // A wing tip that clips a tower comes off and the aircraft flies on.
  const list = new SolidList(),
    tip = jet ? 36 : 4.8,
    square = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
  list.prism([square(tip + (jet ? 20 : 4), -600, jet ? 40 : 8, 30)], 0, 400, { standing: true });
  const item = flatten(list.pack());
  let stamp = 0;
  const f = new Flight(type, { lat: 0, lon: 0, heading: 0, airborne: true, alt: 150, ias: jet ? 220 : 100 });
  fly(f, 16, {}, { near: () => ({ lat: 0, lon: 0, items: [item], stamp: ++stamp, height: () => 0 }) });
  assert.ok(f.s.lost.includes('wingRight') && f.structure.cut.wingRight > tip - (jet ? 2 : 0.6), `${type} clip: ${f.s.lost} ${f.s.warning}`);
  assert.ok(!f.s.wreck && f.s.lat / M > 700 && f.s.dents.length > 0, `${type} flies on: ${JSON.stringify([f.s.wreck, f.s.warning, f.s.lat / M, f.s.dents.length, f.s.roll, f.s.alt])}`);
  assert.ok(f.hull.lost.some(Boolean), 'lost points no longer collide');

  // Repair puts everything back.
  f.mend();
  assert.deepEqual([f.s.lost.length, f.s.dents.length, f.s.damage, f.structure.effects.right], [0, 0, 0, 1]);
  assert.ok(!f.hull.lost.some(Boolean));
  console.log(type, 'flex in light turbulence', (light.high - light.low).toFixed(3), 'm, rough', (rough.high - rough.low).toFixed(3), 'm; overspeed lost', fast.s.lost.length, 'parts');
}
// An engine torn off stays dead, and heavy landings take the gear.
{
  const f = fresh('a380');
  f.structure.detach('engine2');
  f.broke(['engine2']);
  fly(f, 5);
  assert.ok(!f.s.engineRunning[1] && f.s.engines[1] < 0.05 && f.s.engineRunning[0]);
  const hard = new Flight('a380', { airborne: true, alt: 9.5 + 1.5, ias: 150, gear: true, flaps: 30 });
  hard.velocity[2] = 7;
  fly(hard, 2);
  assert.ok(hard.s.wreck && hard.s.lost.includes('gearLeft'), hard.s.lost.join());
}
console.log('Wing flex, structural failure, torn parts and repair passed.');
