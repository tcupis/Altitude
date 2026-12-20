import assert from 'node:assert/strict';
import { Weather, presets } from '../weather.js';
import { fillCloudColumns, VOXEL_HEIGHT } from '../cloud-columns.js';

const size = 7;
const deck = new Float32Array(size*size*4);
const more = new Float32Array(deck.length);
for (let i = 0; i < size*size; i++) {
  const x = i % size, y = Math.floor(i / size);
  deck.set([x < 3 ? 0 : .55, (x*9+y*3)%11*.31, .12+(x+y)%5*.4, 0], i*4);
  more.set([.25,.75,0,0], i*4);
}
const incremental = more.slice();
fillCloudColumns(deck, more, size);
fillCloudColumns(deck, incremental, size, 0, 2);
fillCloudColumns(deck, incremental, size, 2, 5);
fillCloudColumns(deck, incremental, size, 5, size);
assert.deepEqual(incremental, more);

for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const i = 4*(y*size+x);
  assert.equal(more[i], .25);
  assert.equal(more[i+1], .75);
  const low = more[i+2]*VOXEL_HEIGHT, high = more[i+3]*VOXEL_HEIGHT;
  if (x < 2) {
    assert.equal(low, 0);
    assert.equal(high, 0);
    continue;
  }
  // Every interpolated height is a convex combination of its four corners.
  for (const dx of [0,1]) for (const dy of [0,1]) {
    const j = 4*(Math.min(size-1,y+dy)*size+Math.min(size-1,x+dx));
    assert.ok(low <= deck[j+1]*1000);
    assert.ok(high >= (deck[j+1]+deck[j+2])*1000);
  }
}
console.log('Cloud voxel bounds passed');

// Verify the published dynamic weather map after an incremental cycle,
// including the last row that has no neighbour to the south.
const weather = new Weather();
const config = { weather: 'dynamic', wind: 270, upperWind: 280, upperSpeed: 50, hour: 12, ...presets.dynamic };
const aircraft = { lat: 51.47, lon: -.45, alt: 900, heading: 90 };
let sky = weather.update(config, aircraft, 25, 0).sky;
const version = sky.version;
for (let frame = 0; frame < 100 && sky.version === version; frame++) {
  sky = weather.update(config, aircraft, 25, .05).sky;
}
assert.ok(sky.version > version);
const rebuilt = sky.more.slice();
for (let i = 0; i < rebuilt.length; i += 4) rebuilt[i+2] = rebuilt[i+3] = -1;
fillCloudColumns(sky.deck, rebuilt, sky.size);
assert.deepEqual(sky.more, rebuilt);
console.log('Incremental cloud voxel map passed');
