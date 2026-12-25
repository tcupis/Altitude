// What the speed test concludes from its numbers, and how it works through its parts.
import assert from 'node:assert/strict';
import { Benchmark, PARTS, report, verdict } from '../benchmark.js';

const all = (frame, cpu, gpu, small = 1) => Object.fromEntries(PARTS.map((p) => [p.id, {
  name: p.name, frame: p.id === 'outside' || p.id === 'cockpit' ? frame : frame * small, worst: frame * 1.4, cpu, gpu, calls: 200, triangles: 3e5,
}]));
assert.equal(verdict(all(16.7, 5, 9)).limit, 'none');
assert.equal(verdict(all(40, 6, 38)).limit, 'graphics', 'the timer says so');
assert.equal(verdict(all(40, 6, null, 0.6)).limit, 'graphics', 'fewer pixels help');
assert.equal(verdict(all(40, 34, null)).limit, 'processor');
assert.equal(verdict(all(33.3, 6, 11)).limit, 'other', 'a capped browser');

const view = {
  index: 2, yaw: 0.4, tilt: 0.1, zoom: 1.2, scale: 0.8, output: 1, trims: { clouds: 1 }, autoScale: undefined, sizes: 0,
  canvas: { width: 800, height: 600 }, r: { gate: { refused: 0 }, info: { render: { calls: 99, triangles: 5000 } } },
  timer: { reading: { total: 9, world: 5, finish: 4 }, clear() {} },
  switchView(i) { this.index = i; this.yaw = this.tilt = 0; this.zoom = 1; }, resize() { this.sizes++; },
};
let result, now = 0;
const bench = new Benchmark({ view }, (r) => (result = r)), seen = [];
while (result === undefined) {
  if (seen.at(-1) !== bench.part.id) seen.push(bench.part.id);
  now += 20;
  bench.frame(now, 20, 6);
  assert.ok(now < 60000, 'it comes to an end');
}
assert.deepEqual(seen, PARTS.map((p) => p.id));
assert.ok(now < 25000, 'within the time it promises: ' + now);
assert.equal(result.parts.cockpit.frame, 20);
assert.deepEqual([view.index, view.yaw, view.tilt, view.zoom, view.scale, view.trims.clouds, view.autoScale], [2, 0.4, 0.1, 1.2, 0.8, 1, undefined], 'everything is as before');
const text = report(result, { Quality: 'High' });
assert.match(text, /Quality: High/);
assert.match(text, /Cockpit: 20\.0 \/ 20\.0 \/ 6\.0 \/ 9\.0 \(50 fps/);
assert.match(text, /Graphics card, outside: world 5\.0, finish 4\.0/);
console.log('Speed test passed.');
