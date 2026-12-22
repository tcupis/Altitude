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
// Pauses and stalls are not measurements.
{
  const p = new Pacer();
  for (let i = 0; i < 500; i++) p.add(900);
  assert.equal(p.scale, 1);
}
console.log('Resolution scaling passed.');
