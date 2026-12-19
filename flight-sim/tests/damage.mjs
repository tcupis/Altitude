// How the airframe breaks: under load, in collisions, on landing and in a fire.
// Every case runs on several airframes (seeds), since no two break quite alike.
import assert from 'node:assert/strict';
import { Flight, AIRCRAFT } from '../physics.js';
import { inRegion } from '../structure.js';
import { SolidList } from '../geo/solids.js';

const still = { wind: 0, windSpeed: 0, turbulence: 0, temp: 15, pressure: 1013.25, ground: 0 },
  M = 1 / 111194.93;
function fly(f, seconds, controls = {}, env = {}, each) {
  for (let i = 0; i < seconds * 120 && !f.s.crashed; i++) {
    f.step(1 / 120, { assist: true, throttle: f.s.throttleTarget, ...controls }, { ...still, ...env, near: env.near?.() });
    if (each?.(i / 120) === false) break;
    for (const k of ['lat', 'lon', 'alt', 'pitch', 'roll', 'damage', 'gLoad']) assert.ok(Number.isFinite(f.s[k]), k);
  }
  return f;
}
const seeds = (n, each) => Array.from({ length: n }, (_, i) => each((i + 1) * 991));
const distinct = (list, step) => new Set(list.map((v) => Math.round(v / step))).size;
const wall = (x, z, w, d, h) => {
  const list = new SolidList();
  list.prism([[[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]]], 0, h, { standing: true });
  const pack = list.pack(),
    item = { pack, index: 0, x: 0, y: 0, z: 0, state: {} };
  let stamp = 0;
  return () => ({ lat: 0, lon: 0, items: [item], stamp: ++stamp, height: () => 0 });
};

// Pulled too hard, the A380 wing parts near 1.5 times its 2.5 g limit between its
// root and the outer engine, at a different station on each airframe; the engines'
// own ribs never part. With empty tanks it carries more and fails further in.
{
  const pull = (fuelPct, payloadPct) => seeds(10, (seed) => {
    const f = new Flight('a380', { airborne: true, alt: 3000, ias: 330, fuelPct, payloadPct, seed });
    let g = 0;
    fly(f, 5, { assist: false, pitch: 1, throttle: 1 }, {}, () => ((g = Math.max(g, f.s.gLoad)), !f.s.lost.length));
    return { g, part: f.s.shed[0]?.name, at: f.s.shed[0]?.station };
  });
  const heavy = pull(90, 100),
    light = pull(10, 50),
    mean = (l, k) => l.reduce((a, b) => a + b[k], 0) / l.length,
    wings = heavy.filter((x) => x.part?.startsWith('wing'));
  assert.ok(wings.length >= 8, JSON.stringify(heavy));
  assert.ok(wings.every((x) => x.g > 3.2 && x.g < 4.2), JSON.stringify(wings));
  assert.ok(distinct(wings.map((x) => x.at), 0.5) >= 4, 'breaks vary: ' + wings.map((x) => x.at.toFixed(1)));
  assert.ok(wings.every((x) => !(x.at > 12.6 && x.at < 17.1) && !(x.at > 23.5 && x.at < 27.9)), 'beside the engines');
  assert.ok(mean(light, 'g') > mean(heavy, 'g') + 1);
  // Within the certified load nothing gives, on any airframe.
  for (const seed of [1, 2, 3, 4]) {
    const f = new Flight('a380', { airborne: true, alt: 3000, ias: 235, fuelPct: 90, payloadPct: 100, seed });
    let g = 0;
    fly(f, 4, { assist: false, pitch: 1 }, {}, () => void (g = Math.max(g, f.s.gLoad)));
    assert.ok(g < 2.6 && !f.s.lost.length, `${g} ${f.s.lost}`);
  }
}

// A building cuts where its edge crosses the wing. The piece left behind starts
// there, the points beyond no longer collide, and the weight has gone.
for (const [type, speed, edges] of [['a380', 220, [9, 20, 30, 37]], ['c172', 100, [1.6, 3, 4.6]]]) {
  const jet = type === 'a380';
  for (const x of edges) {
    const cuts = seeds(4, (seed) => {
      const f = new Flight(type, { lat: 0, lon: 0, heading: 0, airborne: true, alt: 150, ias: speed, seed }),
        near = wall(x + 30, -300, 60, 40, 400),
        mass = f.s.mass;
      fly(f, 8, {}, { near }, () => !f.s.shed.some((v) => v.name === 'wingRight'));
      const e = f.s.shed.find((v) => v.name === 'wingRight');
      assert.ok(e, `${type} ${x}: ${f.s.warning} ${f.s.lost}`);
      assert.ok(Math.abs(e.station - x) < (jet ? 3.3 : 0.5), `${type} edge ${x} cut at ${e.station}`);
      assert.ok(e.region && inRegion(e.region, jet ? 39 : 5.3, jet ? 0 : 0.8, jet ? 12 : 0));
      const H = f.hull.points;
      for (let i = 0; i < f.hull.count; i++) if (H[i * 4 + 1] > e.station + 2.5 && H[i * 4 + 3] === 2) assert.ok(f.hull.lost[i], 'beyond the cut');
      fly(f, 0.1, {}, { near });
      assert.ok(f.s.mass < mass && f.structure.effects.weight > 0);
      return e.station;
    });
    assert.ok(distinct(cuts, jet ? 0.05 : 0.005) > 1, `${type} ${x} varies: ${cuts}`);
  }
}
// Nose first, the fuselage folds back from the nose and slows as it goes; a slow
// touch only dents.
for (const type of ['a380', 'c172']) {
  const jet = type === 'a380',
    crash = (speed) => {
      const f = new Flight(type, { lat: 0, lon: 0, heading: 0, alt: AIRCRAFT[type].cgHeight });
      f.s.brake = false;
      f.velocity = [speed, 0, 0];
      return fly(f, 12, { throttle: 0 }, { near: wall(0, -80, 200, 40, 60) });
    };
  const slow = crash(2),
    mid = crash(jet ? 30 : 14),
    fast = crash(jet ? 80 : 30);
  assert.ok(!slow.s.wreck && slow.structure.cut.nose === undefined, type + ' bump');
  const nose = (f) => f.structure.cut.nose ?? -99;
  assert.ok(mid.s.wreck && nose(fast) > nose(mid), `${type} crushed to ${nose(mid)} and ${nose(fast)}`);
}

// Landing: gentle, firm, hard, and without wheels.
for (const type of ['a380', 'c172']) {
  const jet = type === 'a380',
    land = (sink, o = {}, lose = []) => {
      const f = new Flight(type, { airborne: true, alt: AIRCRAFT[type].cgHeight + 0.3, ias: jet ? 145 : 62, gear: true, flaps: 30, fuelPct: 30, seed: 77, ...o });
      f.velocity[2] = sink;
      for (const n of lose) f.structure.detach(n);
      f.broke(lose);
      const mass = f.s.mass;
      fly(f, 60, { throttle: 0, brake: 0.3 });
      return Object.assign(f, { before: mass });
    };
  const good = land(1.5),
    firm = land(2.5),
    hard = land(jet ? 5.4 : 5.2),
    fall = land(13);
  assert.ok(good.s.damage === 0 && !good.s.wreck && !firm.s.wreck, type);
  assert.ok(hard.s.wreck && hard.s.soft && hard.s.damage < 0.8 && hard.s.lost.some((n) => n.startsWith('gear')), `${type} ${hard.s.warning} ${hard.s.damage}`);
  assert.ok(Math.abs(hard.s.roll) < 35, 'it slides upright');
  assert.ok(fall.s.wreck && !fall.s.soft && fall.s.damage === 1, `${type} fall`);
  // A wheel that has gone cannot carry a landing.
  const two = land(1, {}, ['gearLeft']);
  assert.ok(two.s.wreck && two.s.soft && two.s.warning === 'LANDED WITHOUT ALL WHEELS', two.s.warning);
  assert.ok(two.s.roll < -1 || !jet, `leans on the missing side: ${two.s.roll}`);
}
{
  const belly = new Flight('a380', { lat: 0, lon: 0, heading: 0, airborne: true, alt: 6.4, ias: 140, gear: false, flaps: 30, fuelPct: 20 });
  belly.velocity[2] = 0.6;
  fly(belly, 60, { throttle: 0 });
  assert.ok(belly.s.soft && belly.s.crashed && belly.s.damage < 0.3 && belly.s.lat / M > 250, `${belly.s.warning} ${belly.s.damage} ${belly.s.lat / M}`);
}

// Fire spreads unless it is put out. A handle saves the wing; a dead engine stays dead.
{
  const burn = (pull) => {
    const f = new Flight('a380', { airborne: true, alt: 3000, ias: 250 });
    f.engage();
    f.fail('engineFire2');
    fly(f, 260, {}, {}, (t) => {
      if (pull && t > 15 && f.s.failures.engineFire2) f.extinguish(2);
    });
    return f;
  };
  const left = burn(false),
    out = burn(true);
  assert.ok(left.s.lost.includes('engine2') && left.s.failures.green && left.structure.beams[0].weak.some((w) => w > 0.05), left.s.lost.join());
  assert.ok(!out.s.lost.length && out.s.fire[1] === 0 && !out.s.engineRunning[1] && !out.s.failures.green);
  assert.ok(out.s.engineRunning[0] && out.s.engineRunning[2]);
}

// Flying without parts of the tail, and with an engine out.
for (const type of ['a380', 'c172']) {
  const without = (part) => {
    const f = new Flight(type, { airborne: true, alt: 3000, ias: type === 'a380' ? 220 : 90 });
    if (part) f.structure.detach(part);
    f.broke([part].filter(Boolean));
    let slip = 0;
    fly(f, 30, { assist: false }, { turbulence: 0.4 }, () => void (slip = Math.max(slip, Math.abs(f.s.slip))));
    return slip;
  };
  assert.ok(without('fin') > 4 * without(null), `${type} needs its fin`);
}
{
  const out = (list) => {
    const f = new Flight('a380', { airborne: true, alt: 600, ias: 170, flaps: 15, fuelPct: 40 });
    fly(f, 6, { assist: false, throttle: 1 });
    for (const n of list) f.fail('engine' + n);
    fly(f, 8, { assist: false, throttle: 1 });
    return f.s.slip;
  };
  const one = Math.abs(out([1])),
    two = Math.abs(out([1, 2]));
  assert.ok(one > 1.5 && two > one * 1.3, `engine-out slip ${one} ${two}`);
}
// Hail dents what faces forward. Nothing breaks.
{
  const f = fly(new Flight('a380', { airborne: true, alt: 3000, ias: 300 }), 40, {}, { hail: 1 });
  assert.ok(f.s.dents.length > 2 && !f.s.lost.length && f.s.damage < 0.3);
}
console.log('Load failures, building cuts, crushing, landings, fire and flight without parts passed.');
