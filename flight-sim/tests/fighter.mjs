import assert from 'node:assert/strict';
import { Flight } from '../physics.js';

// What sets the fighter apart: speed, load, its one engine and what is left without it.
const calm = { ground: 0, wind: 0, windSpeed: 0, temp: 15, pressure: 1013.25 };
const fly = (f, seconds, control, each) => {
  for (let i = 0; i < seconds * 120; i++) {
    f.step(1 / 120, { assist: true, ...(typeof control === 'function' ? control(f.s) : control) }, calm);
    each?.(f.s, i / 120);
  }
  return f.s;
};
const air = (more) => new Flight('f16', { airborne: true, alt: 4500, ...more });

// Off the ground in about 500 m, and up fast.
{
  const f = new Flight('f16', {});
  let run = 0, off = null;
  const s = fly(f, 45, (s) => ({ throttle: 1, pitch: s.ias > 135 && s.pitch < 14 ? 1 : 0 }), (s, t) => {
    if (s.grounded) run += (s.groundSpeed * 0.51444) / 120;
    else off ??= t;
    if (!s.grounded && s.gearTarget > 0.5 && t > off + 2) f.action('gear');
  });
  assert.ok(off > 5 && off < 20, 'lifts off after ' + off);
  assert.ok(run > 250 && run < 900, 'ground run ' + run);
  assert.ok(!s.wreck && s.alt > 900 && s.gear < 0.01, 'climbs away: ' + s.alt);
  assert.ok(s.flaps < 1, 'the flaps follow the gear');
}
// Dry power stays near the speed of sound; the afterburner goes well beyond, and drinks.
{
  const dry = fly(air({ alt: 11000 }), 90, { throttle: 0.8 }), flow = dry.fuelFlow;
  assert.ok(dry.mach > 0.8 && dry.mach < 1.25 && dry.burner < 0.01, 'dry: Mach ' + dry.mach);
  const wet = fly(air({ alt: 11000 }), 170, { throttle: 1 });
  assert.ok(wet.mach > 1.7 && wet.mach < 2.15, 'afterburner: Mach ' + wet.mach);
  assert.ok(wet.fuelFlow > flow * 3, 'fuel flow ' + flow + ' to ' + wet.fuelFlow);
}
// It rolls fast and stops rolling when the stick is let go.
{
  const f = air();
  let last = f.s.roll, best = 0;
  fly(f, 1.6, { throttle: 0.8, roll: 1, assist: false }, (s) => {
    best = Math.max(best, Math.abs(((s.roll - last + 540) % 360) - 180) * 120);
    last = s.roll;
  });
  assert.ok(best > 170 && best < 330, 'roll rate ' + best);
  const s = fly(f, 1.5, { throttle: 0.8, assist: false }), held = s.roll;
  fly(f, 0.5, { throttle: 0.8, assist: false });
  assert.ok(Math.abs(((f.s.roll - held + 540) % 360) - 180) < 6, 'stops rolling');
}
// The computer keeps the wing and the airframe whole. With help on, the pilot stays awake too.
for (const assist of [true, false]) {
  const f = air({ ias: 420 });
  let most = 0, out = 0;
  fly(f, 0.8, { throttle: 1, roll: 1, assist });
  fly(f, 14, { throttle: 1, pitch: 1, assist }, (s) => { most = Math.max(most, s.gLoad); out = Math.max(out, s.out || 0); });
  assert.ok(assist ? most > 4.5 && most < 7.3 : most > 7.5 && most < 9.8, 'most g ' + most);
  assert.equal(f.s.lost.length, 0, 'nothing breaks off');
  assert.equal(out > 0, !assist, 'passes out only without help: ' + out);
}
// Held right back when slow, it stays below the angle where the wing lets go.
{
  let most = 0;
  const s = fly(air(), 60, { throttle: 0.1, pitch: 1 }, (s, t) => { if (t > 5) most = Math.max(most, s.aoa); });
  assert.ok(most > 12 && most < 28, 'angle of attack ' + most);
  assert.ok(Math.abs(s.roll) < 30 && !s.wreck, 'stays upright');
}
// Without its engine, the emergency power unit keeps the controls alive.
{
  const f = air({ alt: 6000 });
  f.fail('engine1');
  const s = fly(f, 40, { throttle: 0 }), left = s.epu;
  assert.ok(s.epuRunning && s.electrical && s.hydraulicPressure > 0.5, 'power for the controls');
  fly(f, 5, { throttle: 0 });
  assert.ok(f.s.epu < left, 'and its fuel runs down');
  f.s.epu = 0.01;
  fly(f, 30, { throttle: 0 });
  assert.ok(!f.s.epuRunning && f.s.hydraulicPressure < 0.6, 'until it is gone: ' + f.s.hydraulicPressure);
}
console.log('Fighter tests passed.');
