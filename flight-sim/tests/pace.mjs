// Resolution scaling: reduce only where fewer pixels help, on any display. No browser needed.
import assert from 'node:assert/strict';
import { Pacer } from '../pace.js';

// Fly for some seconds with a model of the time a frame takes at a given scale.
// Returns the share of the last part that was spent at full resolution.
function fly(p, frame, seconds) {
  let t = 0, full = 0, rest = 0;
  while (t < seconds * 1000) {
    const ms = frame(p.scale);
    t += ms;
    p.add(ms);
    if (t > seconds * 500) {
      rest += ms;
      if (p.scale === 1) full += ms;
    }
  }
  return full / rest;
}
const vsync = (hz, work) => (scale) => Math.max(1, Math.ceil((work(scale) * hz) / 1000 - 1e-6)) * (1000 / hz);
const light = () => 4;

for (const hz of [60, 75, 100, 120, 144]) {
  const p = new Pacer();
  assert.equal(fly(p, vsync(hz, light), 300), 1, hz + ' Hz keeps full resolution');
}
// Slow displays and capped browsers settle back at full resolution.
for (const hz of [24, 30, 48, 50]) {
  const p = new Pacer();
  assert.ok(fly(p, vsync(hz, light), 1200) > 0.95, hz + ' Hz is a limit of the display, not of the graphics card');
}
// Where the processor sets the pace, fewer pixels are no use either.
assert.ok(fly(new Pacer(), () => 28, 1200) > 0.95, 'processor bound');
// A graphics card that is too slow gets fewer pixels, and keeps them.
{
  const p = new Pacer();
  fly(p, (s) => 3 + 24 * s * s, 60);
  assert.ok(p.scale <= 0.8, 'graphics bound: ' + p.scale);
  const slow = new Pacer();
  assert.equal(fly(slow, (s) => 6 + 50 * s * s, 300), 0);
  assert.equal(slow.scale, 0.6, 'very slow graphics stay at the floor');
}
// Full resolution returns after a heavy stretch.
{
  const p = new Pacer();
  fly(p, vsync(60, (s) => 28 * s * s), 60);
  assert.ok(p.scale < 1);
  fly(p, vsync(60, light), 240);
  assert.equal(p.scale, 1);
}
// A limit that goes away does not hide a slow graphics card for ever.
{
  const p = new Pacer();
  fly(p, () => 33.3, 40);
  assert.equal(p.scale, 1);
  fly(p, (s) => 3 + 28 * s * s, 200);
  assert.ok(p.scale <= 0.8, 'notices the graphics card later: ' + p.scale);
}
// Where the cockpit and the filters cost most, the finished picture gets smaller too, and
// grows again when there is time.
{
  const slow = new Pacer(), cost = () => 2 + 10 * slow.scale ** 2 * slow.output ** 2 + 24 * slow.output ** 2;
  fly(slow, vsync(60, cost), 120);
  assert.ok(slow.output < 0.9, 'smaller picture: ' + slow.output);
  assert.ok(vsync(60, cost)(1) < 17, 'which is enough');
  fly(slow, vsync(60, light), 300);
  assert.equal(slow.output, 1);
  assert.equal(slow.scale, 1);
  const cpu = new Pacer();
  fly(cpu, () => 28, 600);
  assert.equal(cpu.output, 1, 'no use against a slow processor');
}
// Pauses and stalls now and then are not measurements.
{
  const p = new Pacer();
  for (let i = 0; i < 1200; i++) p.add(i % 6 ? 900 : 16.7);
  assert.equal(p.scale, 1);
  assert.ok(!p.trimmed && !p.swamped);
}
// But nothing except such frames means that the card is swamped. Everything goes down at once,
// and if that does not help the caller is told to lower the profile.
{
  const p = new Pacer();
  for (let i = 0; i < 6; i++) p.add(900);
  assert.equal(p.scale, 0.6);
  assert.ok(p.trimmed && !p.swamped);
  const better = new Pacer(0.6);
  Object.assign(better.trims, p.trims);
  fly(better, vsync(60, light), 400);
  assert.equal(better.scale, 1, 'full quality returns when there is time for it');
  assert.ok(!better.trimmed);
  for (let i = 0; i < 6; i++) p.add(900);
  assert.ok(p.swamped);
}
// The menu shows little. It says nothing about a flight, unless even that is too much.
{
  const p = new Pacer();
  for (let i = 0; i < 9000; i++) p.add(8, { total: 2 }, true);
  assert.equal(p.verdict, 0);
  for (let i = 0; i < 6; i++) p.add(900, null, true);
  assert.equal(p.scale, 0.6);
}
console.log('Resolution scaling passed.');
