import assert from 'node:assert/strict';
import { BANK_METRES, COAST_METRES, shoreDistances, waterBlue } from '../geo/water.js';

const grid = (size, coverage) => {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) pixels[(y * size + x) * 4] = coverage(x, y);
  }
  return shoreDistances(pixels, size, size);
};

// A straight coastline, including one antialiased shoreline sample.
const coast = grid(9, (x) => x < 2 ? 0 : x === 2 ? 127 : 255);
for (let y = 0; y < 9; y++) {
  assert.equal(coast[y * 9 + 2], 0);
  assert.equal(coast[y * 9 + 3], 1);
  assert.equal(coast[y * 9 + 8], 6);
}

// A tile boundary is not a source of shore distance, even with no land in view.
const sea = grid(9, () => 255);
assert.ok(sea.every((d) => d === Infinity));
const island = grid(9, (x, y) => x === 4 && y === 4 ? 0 : 255);
assert.equal(island[4 * 9 + 7], 3);
assert.ok(Math.abs(island[6 * 9 + 6] - 2 * Math.SQRT2) < 1e-5);
assert.equal(island[4 * 9], 4);

assert.equal(waterBlue(false, 0), 89);
assert.equal(waterBlue(false, BANK_METRES / 2), 45);
assert.equal(waterBlue(false, BANK_METRES), 0);
assert.equal(waterBlue(false, Infinity), 0);
assert.equal(waterBlue(true, 0), 153);
assert.equal(waterBlue(true, COAST_METRES / 2), 204);
assert.equal(waterBlue(true, COAST_METRES), 255);
assert.equal(waterBlue(true, Infinity), 255);
console.log('Water distance and channel checks passed');
