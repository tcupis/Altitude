// A saved flight must carry on where it stopped, and damaged storage must not break the menu.
import assert from 'node:assert/strict';
import { Flight } from '../physics.js';
import { snapshot, restore, intact, readFlight, writeFlight, clearFlight } from '../saved-flight.js';
import { readSettings, saveSettings } from '../settings.js';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const calm = { ground: 0, temp: 15, pressure: 1013, windSpeed: 0, turbulence: 0 };
const run = (f, seconds) => {
  for (let i = 0; i < seconds * 120; i++) f.step(1 / 120, { throttle: 0.6 }, calm);
};
for (const [type, alt] of [['a380', 6000], ['c172', 1200], ['f16', 6000]]) {
  const a = new Flight(type, { airborne: true, lat: 48, lon: 7, alt, heading: 70 });
  run(a, 5);
  a.action('ap');
  a.select('targetAlt', type === 'c172' ? 4500 : 21000);
  a.select('targetHdg', 120);
  run(a, 60);
  a.s.wxRadar = { rainAt() {} };
  assert.ok(writeFlight({ flight: snapshot(a), nav: { dest: 'EGLL 27L', route: [] } }));
  const b = restore(readFlight().flight);
  for (const k of ['lat', 'lon', 'alt', 'heading', 'fuel', 'ias', 'ap', 'targetAlt', 'targetHdg', 'flapTarget']) assert.equal(b.s[k], a.s[k], type + ' ' + k);
  assert.deepEqual(b.s.engineRunning, a.s.engineRunning);
  assert.ok(b.s.wing === b.structure.wing, 'the wing still belongs to its structure');
  run(a, 60);
  run(b, 60);
  // Only the scatter in the strength of the metal and the wing's own movement differ.
  assert.ok(Math.abs(a.s.alt - b.s.alt) < 2 && Math.abs(a.s.heading - b.s.heading) < 0.2 && Math.abs(a.s.ias - b.s.ias) < 0.5, type + ' diverged');
  assert.ok(Math.hypot(a.s.lat - b.s.lat, a.s.lon - b.s.lon) < 1e-4);
  // Parked, with a fault.
  const c = new Flight(type, { lat: 48, lon: 7, alt: 10, heading: 70, cold: true });
  c.fail('pitot');
  const d = restore(JSON.parse(JSON.stringify(snapshot(c))));
  assert.ok(d.s.grounded && d.s.failures.pitot && !d.s.battery && intact(d.s));
  d.s.lost.push('wingLeft');
  assert.ok(!intact(d.s));
}
const good = JSON.parse(store.get('altitudeFlight'));
for (const spoil of [
  (x) => (x.version = 0), (x) => (x.flight.type = 'toString'), (x) => (x.flight.state.lat = null), (x) => (x.flight.motion.rotation = [1]),
  (x) => delete x.flight.state.failures, (x) => delete x.nav, (x) => (x.flight.state.engines = []),
]) {
  const x = structuredClone(good);
  spoil(x);
  store.set('altitudeFlight', JSON.stringify(x));
  assert.equal(readFlight(), null, spoil.toString());
}
store.set('altitudeFlight', '{');
assert.equal(readFlight(), null);
clearFlight();
assert.equal(store.has('altitudeFlight'), false);

// Settings: what is out of range or of the wrong kind falls back to the default.
saveSettings({ sens: 1.7, mouse: true, weather: 'storm', hour: 17.8, resolution: 50 });
assert.deepEqual(readSettings(['storm']), { mouse: true, sens: 1.7, weather: 'storm', hour: 17.8 });
store.set('altitudeSettings', JSON.stringify({ sens: 99, mouse: 'yes', weather: 'plague', wind: null, dead: 0.2 }));
assert.deepEqual(readSettings(['storm']), { dead: 0.2 });
store.set('altitudeSettings', 'null');
assert.deepEqual(readSettings(['storm']), {});
globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
assert.deepEqual(readSettings(['storm']), {});
assert.equal(readFlight(), null);
assert.equal(writeFlight({}), false);
saveSettings({});
console.log('Saved flights and settings passed.');
