// Fly the autopilot to a full stop from many positions, runways and winds. No browser needed.
import assert from 'node:assert/strict';
import { Flight } from '../physics.js';
import { Navigator, offset, leg, angle, feet } from '../guidance.js';

const end = (o = {}) => ({ id: 'TEST 36', lat: 48, lon: 7, course: 0, length: 3000, elev: 100, grade: 0, ...o });
const verbose = process.argv.includes('-v');
// Optional: an aircraft type, and a shard such as 2/4, to split the run over several processes.
const only = process.argv.find((a) => ['a380', 'c172', 'f16'].includes(a));
const [shard, shards] = (process.argv.find((a) => /^\d+\/\d+$/.test(a)) || '1/1').split('/').map(Number);
let turn = 0;
const mine = () => turn++ % shards === shard - 1;

function fly(type, e, start, env = {}, minutes = 60, setup) {
  const f = new Flight(type, { airborne: true, fuelPct: 40, payloadPct: 45, ...start }),
    nav = new Navigator();
  nav.begin(type);
  nav.setDestination(e);
  const s = f.s,
    log = { maxBank: 0, maxG: 1, minG: 1, stalled: 0, over: 0, seen: [] };
  // The runway is a sloping plane in flat country.
  const ground = () => {
    const fix = nav.guidance.fix(s, e),
      aim = nav.guidance.aim(e),
      d = -fix.along;
    return e.elev + (d > 0 && d < e.length ? d - aim : -aim) * e.grade;
  };
  f.step(1 / 120, {}, { ...env, ground: ground(), ...nav.solve(s) });
  f.action('ap');
  (setup || (() => f.action('approach')))(f, nav);
  let t = 0,
    td = null;
  for (; t < minutes * 60; t += 1 / 60) {
    const was = s.grounded;
    for (let k = 0; k < 2; k++)
      f.step(
        1 / 120,
        { assist: true, throttle: 0 },
        { temp: 15, pressure: 1013, ...env, ground: ground(), ...nav.solve(s) },
      );
    const m = s.apLat + '/' + s.apVert;
    if (log.seen.at(-1) !== m) log.seen.push(m);
    if (!s.grounded) {
      log.maxBank = Math.max(log.maxBank, Math.abs(s.roll));
      log.maxG = Math.max(log.maxG, s.gLoad);
      log.minG = Math.min(log.minG, s.gLoad);
      log.stalled += s.stall ? 1 : 0;
      log.over += s.overspeed ? 1 : 0;
    }
    if (s.grounded && !was)
      td = {
        vs: s.lastLandingVs,
        left: nav.info.cross,
        past: -nav.info.along,
        ias: s.ias,
        crab: angle(s.heading - e.course),
      };
    if (s.crashed || !s.ap) break;
  }
  return { f, s, nav, t, td, log };
}

let count = 0,
  failed = 0;
function check(name, r, e, limit = 9) {
  const { s, td, log, t, nav } = r,
    stop = -nav.info.along;
  const problems = [
    [!td || s.crashed, 'did not land'],
    [td && Math.abs(td.left) > limit, 'off the centreline at touchdown'],
    // The fighter's gear is built for sink rates of 3 m/s.
    [td && td.vs > (r.f.type === 'f16' ? 2.6 : 2.2), 'firm touchdown'],
    [td && td.past < -20, 'touched down short'],
    [s.groundSpeed > 1 || stop > e.length, 'did not stop on the runway'],
    [Math.abs(nav.info.cross) > limit, 'left the centreline'],
    [log.maxBank > (r.f.type === 'f16' ? 36 : 32) || log.maxG > 1.6 || log.minG < 0.5, 'rough'],
    [log.stalled, 'stall'],
    [log.over, 'overspeed'],
  ]
    .filter((p) => p[0])
    .map((p) => p[1]);
  count++;
  if (problems.length) failed++;
  if (verbose || problems.length)
    console.log(
      name + ':',
      problems.join(', ') || 'ok',
      '|',
      (t / 60).toFixed(1) + ' min',
      td && Object.entries(td).map(([k, v]) => k + ' ' + v.toFixed(1)).join(' '),
      `stop ${Math.round(stop)}/${e.length} bank ${log.maxBank.toFixed(0)} g ${log.minG.toFixed(2)}-${log.maxG.toFixed(2)} miss ${nav.info.misses}`,
      s.warning,
      problems.length ? log.seen.slice(-14).join(' ') : '',
    );
}

for (const type of only ? [only] : ['a380', 'c172', 'f16']) {
  const jet = type !== 'c172',
    far = jet ? 1 : 0.3;
  // All round the compass, any heading, including over and behind the runway.
  for (const course of [0, 137])
    for (let b = 0; b < 360; b += 45)
      for (const heading of [0, 120, 240]) {
        if (!mine()) continue;
        const e = end({ course, length: jet ? 3000 : 900 }),
          p = offset(e, b, (4000 + (((b * 7) / 45 + heading / 120) % 5) * 6000) * far);
        const r = fly(type, e, { ...p, heading, alt: 100 + (jet ? 900 : 350), ias: jet ? 220 : 95 });
        check(`${type} from ${b} heading ${heading} course ${course}`, r, e);
      }
  // High, low, a long way out, winds, slopes, short runways and high airfields.
  const p = (e, d, off = 180) => offset(e, e.course + off, d * far);
  const cases = {
    high: [end({ length: jet ? 3000 : 900 }), 20000, { alt: jet ? 6000 : 2400 }],
    cruise: [end({ length: jet ? 3500 : 900 }), 60000, { alt: jet ? 10500 : 3000, ias: jet ? 260 : 100 }],
    low: [end({ length: jet ? 3000 : 900 }), 30000, { alt: jet ? 400 : 260 }],
    crosswind: [
      end({ length: jet ? 3000 : 900 }),
      25000,
      { alt: 1000 },
      { wind: 90, windSpeed: jet ? 25 : 12, gust: 5, turbulence: 0.12 },
    ],
    tailwind: [end({ length: jet ? 3600 : 1200 }), 25000, { alt: 1000 }, { wind: 180, windSpeed: 9 }],
    headwind: [
      end({ length: jet ? 3000 : 900 }),
      25000,
      { alt: 1000 },
      { wind: 10, windSpeed: jet ? 35 : 18, gust: 8, turbulence: 0.1 },
    ],
    uphill: [end({ grade: 0.02, length: jet ? 3000 : 900 }), 25000, { alt: 1000 }],
    downhill: [end({ grade: -0.02, length: jet ? 3600 : 1300 }), 25000, { alt: 1000 }],
    steep: [end({ slope: jet ? 0.075 : 0.105, length: jet ? 3600 : 900 }), 25000, { alt: 1300 }],
    short: [end({ length: jet ? 2000 : 450 }), 25000, { alt: 1000 }],
    altitude: [
      end({ elev: jet ? 4000 : 2400, length: jet ? 4000 : 1300 }),
      25000,
      { alt: jet ? 5000 : 2900, ias: jet ? 220 : 85 },
    ],
    arctic: [end({ lat: 78.2, lon: 15.5, course: 100, length: jet ? 3000 : 900 }), 45000, { alt: 1500 }],
    dateline: [end({ lat: -17, lon: 179.95, course: 20, length: jet ? 3000 : 900 }), 40000, { alt: 1500 }],
  };
  for (const [name, [e, d, start, env]] of Object.entries(cases)) {
    if (!mine()) continue;
    const at = p(e, d, name === 'cruise' ? 100 : 160);
    check(type + ' ' + name, fly(type, e, { ...at, heading: 300, ias: jet ? 220 : 95, ...start }, env, 90), e, 12);
  }

  // NAV flies the route, descends and lands without further input.
  if (mine()) {
    const e = end({ length: jet ? 3000 : 900 }),
      from = offset(e, 200, 160000 * far),
      via = { id: 'VIA', ...offset(e, 250, 90000 * far) };
    let passed = Infinity;
    const r = fly(
      type,
      e,
      { ...from, heading: 90, alt: jet ? 7000 : 1500, ias: jet ? 280 : 100 },
      { wind: 300, windSpeed: 20 },
      120,
      (f, nav) => {
        nav.route.push(via);
        f.action('nav');
        const solve = nav.solve.bind(nav);
        nav.solve = (s) => ((passed = Math.min(passed, leg(s, via).distance)), solve(s));
      },
    );
    check(type + ' route', r, e);
    assert.ok(passed < 6000, type + ' passes the waypoint ' + passed);
  }

  // Unstable over the threshold: go around, then land.
  if (mine()) {
    const e = end({ length: jet ? 3000 : 900 }),
      at = offset(e, 170, jet ? 2500 : 900);
    const r = fly(
      type,
      e,
      { ...at, heading: 0, alt: 100 + (jet ? 150 : 60), ias: jet ? 150 : 70, gear: true, flaps: 30 },
      {},
      60,
      (f, nav) => {
        f.action('approach');
        Object.assign(nav.guidance, { phase: 'LOC', active: e.id, glide: true });
      },
    );
    check(type + ' go-around', r, e);
    assert.ok(r.log.seen.some((m) => m.startsWith('GA')), type + ' went around');
  }

  // Basic modes: targets are honoured, and there is always an active mode.
  if (mine()) {
    const f = new Flight(type, { airborne: true, alt: 1500, heading: 350, ias: jet ? 230 : 95, fuelPct: 40 }),
      env = { wind: 270, windSpeed: 20, ground: 0 };
    const run = (sec) => {
      for (let i = 0; i < sec * 120; i++) f.step(1 / 120, { assist: true, throttle: 0.4 }, env);
    };
    run(1);
    const wanted = jet ? 15000 : 7000;
    f.select('targetAlt', wanted);
    f.select('targetHdg', 20);
    f.action('ap');
    assert.equal(f.s.targetAlt, wanted, 'engaging keeps the selected altitude');
    run(900);
    assert.ok(Math.abs(feet(f.s.alt) - wanted) < 40, type + ' altitude ' + feet(f.s.alt));
    assert.ok(Math.abs(angle(f.s.heading - 20)) < 1, type + ' heading ' + f.s.heading);
    assert.ok(Math.abs(f.s.ias - f.s.targetSpeed) < 4, type + ` speed ${f.s.ias} of ${f.s.targetSpeed}`);
    f.action('hdgHold');
    assert.ok(f.s.hdgHold, 'heading mode cannot be left empty');
    f.action('nav');
    f.action('nav');
    assert.ok(f.s.hdgHold && !f.s.nav);
    f.action('approach');
    f.action('approach');
    assert.ok(f.s.hdgHold && !f.s.approach && f.s.altHold);
    // An impossible climb keeps flying speed.
    f.select('targetAlt', jet ? 43000 : 14500);
    let slow = Infinity;
    for (let i = 0; i < 400; i++) {
      run(3);
      slow = Math.min(slow, f.s.ias - f.speeds().min);
      assert.ok(!f.s.stall && !f.s.overspeed, type + ' protected climb ' + f.s.ias + ' ' + feet(f.s.alt));
    }
    assert.ok(slow > -3, type + ' margin ' + slow);
    if (verbose) console.log(type, 'climb', Math.round(feet(f.s.alt)), 'ft', Math.round(f.s.ias), 'kt M' + f.s.mach.toFixed(2));
    // Engine failure: glide at a safe speed rather than stall.
    // The jet needs its APU and a hydraulic pump running for the autopilot to stay in.
    if (jet) {
      f.action('greenPump');
      f.action('apu');
      run(15);
    }
    for (let i = 1; i <= f.spec.engineCount; i++) f.fail('engine' + i);
    for (let i = 0; i < 60; i++) {
      run(3);
      assert.ok(!f.s.stall, type + ' glide ' + f.s.ias + ' min ' + f.speeds().min);
    }
    f.step(1 / 120, { pitch: 1 }, env);
    assert.ok(!f.s.ap && f.s.apLat === '', 'pilot input disconnects');
  }

  // Engaging straight after takeoff climbs to a safe height.
  if (mine()) {
    const f = new Flight(type, { airborne: true, alt: 60, ias: jet ? 170 : 75, flaps: jet ? 15 : 0, gear: true });
    f.step(1 / 120, {}, { ground: 0 });
    f.action('ap');
    assert.ok(f.s.targetAlt >= 900);
  }
}
assert.equal(failed, 0, failed + ' of ' + count + ' automatic landings failed');
console.log(count + ' automatic landings passed.');
