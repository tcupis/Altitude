// Choosing a graphics profile, reacting to the graphics card's own times, compressed
// ground pictures and simplified buildings.
import assert from 'node:assert/strict';
import { chooseProfile, profiles, LIMITS } from '../graphics.js';
import { Pacer, TRIMS } from '../pace.js';
import { compressPicture, decodeLevel } from '../geo/compress.js';
import { Builder } from '../geo/buildings.js';
import { terrainArrays } from '../geo/terrain-mesh.js';
import { tileSpace } from '../geo/geodesy.js';

const card = { name: 'Some new card', maxTexture: 16384, memory: 8, touch: false };
const pick = (info, speed) => profiles.indexOf(chooseProfile({ ...card, ...info }, speed));
assert.equal(LIMITS.length, profiles.length);
LIMITS.forEach((limit, i) => assert.equal(pick({}, Math.max(limit, 0.01) * 1.01), i));
assert.equal(pick({}, null), 2, 'unmeasured hardware starts in the middle');
assert.equal(pick({ name: 'Google SwiftShader' }, 100), 0);
assert.equal(pick({ name: 'NVIDIA GeForce RTX 4070' }, 1), 3, 'a sleeping fast card');
assert.equal(pick({ memory: 4 }, 100), 1);
assert.equal(pick({ touch: true }, 100), 1);
assert.equal(pick({ maxTexture: 4096 }, 100), 1);

const run = (pacer, ms, gpu, seconds) => {
  for (let t = 0; t < seconds * 1000; t += ms) pacer.add(ms, gpu);
  return pacer;
};
// The processor or the display sets the pace: fewer pixels would only blur.
let p = run(new Pacer(), 25, { total: 6, clouds: 2 }, 30);
assert.equal(p.scale, 1);
assert.ok(!p.trimmed);
// Costly clouds go first, then the resolution.
p = run(new Pacer(), 25, { total: 24, clouds: 14, world: 6 }, 2.4);
assert.equal(p.trims.clouds, 1);
assert.equal(p.scale, 1);
p = run(p, 25, { total: 24, clouds: 14, world: 6 }, 8);
assert.equal(p.trims.clouds, TRIMS);
assert.ok(p.scale < 1);
// With time to spare everything returns, the resolution first.
p = run(p, 16.6, { total: 7, clouds: 3 }, 90);
assert.equal(p.scale, 1);
assert.ok(!p.trimmed);
// No increase while the card has no room for it.
p = new Pacer(0.8);
run(p, 16.6, { total: 15, clouds: 3 }, 60);
assert.equal(p.scale, 0.8);
// A minute of evidence suggests another profile.
assert.equal(run(new Pacer(), 16.6, { total: 4 }, 70).verdict, 1);
assert.equal(run(new Pacer(), 16.6, { total: 9 }, 70).verdict, 0);
p = new Pacer();
for (let t = 0; t < 200000;) {
  const total = 38 * (0.45 + 0.55 * p.scale ** 2);
  p.add(total + 1, { total });
  t += total + 1;
}
assert.equal(p.scale, 0.6);
assert.equal(p.verdict, -1);

// Compression keeps a picture recognisable, down to one pixel.
const n = 64, picture = new Uint8ClampedArray(n * n * 4);
for (let i = 0; i < n * n; i++) {
  const v = 100 + 50 * Math.sin((i % n) / 6) * Math.cos(i / n / 9);
  picture.set([v, v * 1.1, v * 0.7, 255], i * 4);
}
const levels = compressPicture(picture, n, n);
assert.equal(levels.length, 7);
assert.equal(levels[0].data.length, (n * n) / 2);
assert.equal(levels.at(-1).data.length, 8);
const back = decodeLevel(levels[0]);
let error = 0;
for (let i = 0; i < back.length; i++) error += (back[i] - picture[i]) ** 2;
assert.ok(Math.sqrt(error / back.length) < 3, `compression error ${Math.sqrt(error / back.length)}`);
const flat = decodeLevel(compressPicture(new Uint8ClampedArray(64).fill(200), 4, 4)[0]);
assert.ok(Math.abs(flat[0] - 200) < 5);

// A many-sided tower becomes a box in the far index, and a simple one stays as it is.
const b = new Builder();
const house = (cx, sides) => {
  b.begin(12);
  const ring = Array.from({ length: sides }, (_, i) => [cx + 6 * Math.cos((i * 2 * Math.PI) / sides), 6 * Math.sin((i * 2 * Math.PI) / sides)]);
  ring.forEach((q, i) => {
    const r = ring[(i + 1) % sides];
    b.face([[q[0], 0, q[1]], [r[0], 0, r[1]], [r[0], 9, r[1]], [q[0], 9, q[1]]], [[0, 0], [1, 0], [1, 3], [0, 3]], [q[0] + r[0] - 2 * cx, 0, q[1] + r[1]], [150, 140, 130], 1);
    b.face([[cx, 9, 0], [q[0], 9, q[1]], [r[0], 9, r[1]]], [[0, 0], [1, 0], [1, 1]], [0, 1, 0], [90, 90, 90], 0);
  });
};
house(0, 16);
house(40, 4);
const built = b.arrays();
assert.equal(built.levels.length % 3, 0);
assert.equal(built.levels.at(-2), 16 * 9 + 4 * 9);
assert.equal(built.levels.at(-1), 30 + 4 * 9);
assert.equal(built.farIndex.length, built.levels.at(-1));
assert.ok(Math.max(...built.farIndex) < built.positions.length / 4);
assert.ok(Math.max(...built.index) < Math.min(...built.farIndex.subarray(0, 30)), 'boxes have vertices of their own');

// Terrain meshes: upward normals, and skirts that only go down.
const mesh = terrainArrays(tileSpace(12, 2046, 1362), 9, (u, v) => 100 + u * 50 + v * 20);
assert.equal(mesh.positions.length / 3, 81 + 72);
for (let i = 1; i < mesh.normals.length; i += 3) assert.ok(mesh.normals[i] > 0.9);
assert.ok(mesh.sphere[3] > 1000);
console.log('Graphics profiles, pacing and compressed scenery hold.');
