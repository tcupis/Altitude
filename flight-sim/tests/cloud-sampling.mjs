import assert from 'node:assert/strict';
import { cloudMask, MASK_FRAMES, MASK_SIZE } from '../cloud-sampling.js';

const mask = cloudMask();
const area = MASK_SIZE ** 2;
assert.equal(mask.length, area * MASK_FRAMES);
assert.deepEqual(cloudMask(), mask, 'stable mask across launches');
for (const n of [MASK_SIZE, MASK_FRAMES]) assert.equal(n & (n - 1), 0);
for (let frame = 0; frame < MASK_FRAMES; frame++) {
  const histogram = new Uint16Array(256);
  for (const value of mask.subarray(frame * area, (frame + 1) * area)) histogram[value]++;
  assert.ok(histogram.every(n => n === area / 256), 'uniform jitter in every frame');
}

// A low-rank threshold should pick fewer adjacent pairs than white noise,
// including across the texture boundaries and the last-to-first frame.
for (const [stride, length] of [[1, MASK_SIZE], [MASK_SIZE, MASK_SIZE], [area, MASK_FRAMES]]) {
  let pairs = 0;
  for (let i = 0; i < mask.length; i++) {
    const wrap = Math.floor(i / stride) % length === length - 1;
    const next = i + stride - (wrap ? length * stride : 0);
    if (mask[i] < 64 && mask[next] < 64) pairs++;
  }
  assert.ok(pairs < .8 * mask.length / 16, 'insufficient separation at stride ' + stride);
}
console.log('Cloud sample distribution passed');
