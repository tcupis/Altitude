// Every place in the start menu must exist in the runway data and suit an aircraft.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RUNWAY_STARTS, AIR_STARTS, LENGTHS, sightPoint } from '../starts.js';
import { leg } from '../guidance.js';
const ends = new Map([['EGLL', ['09L', '09R', '27L', '27R'].map((end) => ({ end, length: 3658 }))]]);
for (const [code, a, b, lat, lon, la, lo] of JSON.parse(readFileSync(new URL('../runways.json', import.meta.url)))) {
  const length = leg({ lat, lon }, { lat: la, lon: lo }).distance;
  if (!ends.has(code)) ends.set(code, []);
  if (code !== 'EGLL') ends.get(code).push({ end: a, length }, { end: b, length });
}
for (const [kind, list] of [['ground', RUNWAY_STARTS], ['air', AIR_STARTS]]) {
  assert.equal(new Set(list.map((p) => p.id)).size, list.length, 'duplicate place');
  for (const p of list) {
    if (!p.code) {
      assert.ok(['Europe', 'Asia', 'North America', 'South America', 'Africa', 'Oceania', 'Antarctica'].includes(p.continent), p.id);
      assert.ok(Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180 && p.heading >= 0 && p.heading < 360, p.id);
      assert.ok(p.c172 || p.a380, p.id);
      for (const type of ['c172', 'a380']) {
        if (!p[type]) continue;
        const at = sightPoint(p, type);
        assert.ok(Math.abs(leg(at, p).distance - p[type][1]) < 5 && at.alt > 200, p.id);
      }
      continue;
    }
    const all = ends.get(p.code);
    assert.ok(all?.some((e) => e.length >= LENGTHS.c172[kind]), p.id + ' has no usable runway');
    if (p.end) assert.ok(all.some((e) => e.end === p.end), p.id + ' has no runway ' + p.end);
  }
}
console.log(`${RUNWAY_STARTS.length} runway and ${AIR_STARTS.length} airborne starts are valid.`);
