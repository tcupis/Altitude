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
console.log('Terrain coverage passed');
