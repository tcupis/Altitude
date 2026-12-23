import assert from 'node:assert/strict';
import { readyCoverage } from '../geo/coverage.js';
import { tileKey } from '../geo/geodesy.js';

const tiles = new Map();
function tile(z, x, y, vector = true) {
  const key = tileKey(z, x, y);
  tiles.set(key, { z, x, y, vector, imagery: 'classic' });
  return key;
}
const parent = tile(7, 2, 4);
const children = [tile(8,4,8), tile(8,5,8), tile(8,4,9), tile(8,5,9,false)];
const select = (wanted, visible, mode = 'classic') =>
  readyCoverage(new Set(wanted), new Set(visible), tiles, mode);

// Distant splits must not expose an unmapped quadrant.
assert.deepEqual(select(children, [parent]), new Set([parent]));
tiles.get(children[3]).vector = true;
assert.deepEqual(select(children, [parent]), new Set(children));

// Mixed zoom leaves may replace a parent only when the footprint is complete.
tiles.get(parent).vector = false;
const leaves = [...children.slice(0,3), tile(9,10,18), tile(9,11,18), tile(9,10,19), tile(9,11,19)];
assert.deepEqual(select([parent], leaves), new Set(leaves));
assert.deepEqual(select([parent], leaves.slice(1)), new Set([parent]));
tiles.get(parent).vector = true;
assert.deepEqual(select([parent], leaves), new Set([parent]));

// Revisiting a region can use a cached parent without extra requests.
for (const key of children) tiles.get(key).vector = false;
assert.deepEqual(select(children, []), new Set([parent]));
assert.deepEqual(select(children, [], 'enhanced'), new Set(children));
assert.deepEqual(select(children.slice(0,3), []), new Set(children.slice(0,3)));

// Keep drawing the cached parent through partial completion, then release it.
let visible = select(children, []);
for (const key of children) {
  tiles.get(key).vector = true;
  visible = select(children, visible);
  assert.deepEqual(visible, key === children.at(-1) ? new Set(children) : new Set([parent]));
}
assert.deepEqual(select(children, visible), visible);

// Loading can fall behind the aircraft. Then only so many finer tiles stay for want of a
// wider one, and the farthest are let go.
const quarter = (z, x, y) => [[0,0],[1,0],[0,1],[1,1]].map(([i, j]) => tile(z + 1, x * 2 + i, y * 2 + j));
const waiting = [tile(10,1,1,false), tile(10,9,1,false), tile(10,5,1,false)];
const held = [quarter(10,1,1), quarter(10,9,1), quarter(10,5,1)];
waiting.forEach((key, i) => (tiles.get(key).distance = [5000, 30000, 12000][i]));
const show = (most) => readyCoverage(new Set(waiting), new Set(held.flat()), tiles, 'classic', most);
assert.deepEqual(show(), new Set(held.flat()));
assert.deepEqual(show(8), new Set([waiting[1], ...held[0], ...held[2]]));
assert.deepEqual(show(7), new Set([waiting[1], waiting[2], ...held[0]]));
assert.deepEqual(show(0), new Set(waiting));
console.log('Terrain coverage passed');
