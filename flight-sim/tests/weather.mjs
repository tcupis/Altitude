import assert from 'node:assert/strict';
import { Weather, presets, sampleWeather } from '../weather.js';

const s = { lat:51.47, lon:-.45, alt:25 };
const config = weather => ({ weather, wind:350, upperWind:10, upperSpeed:60, ...presets[weather] });
for (const name of Object.keys(presets)) {
  const manual = new Weather(() => assert.fail('manual weather made a network request'));
  const w = manual.update(config(name),s,25,.1);
  for (const [key,value] of Object.entries(w)) if (key !== 'weather' && key !== 'cells' && key !== 'sky') assert.ok(Number.isFinite(value), key);
  if (name === 'snow') assert.ok(w.surfaceSnow > .9 && w.wetness > .8);
}
const high = { ...s,alt:10000 };
assert.ok(sampleWeather(config('rain'),null,high,25,0).windSpeed>55);
assert.equal(sampleWeather(config('rain'),null,high,25,0).icing,0);
assert.ok(sampleWeather(config('snow'),null,{...s,alt:700},25,0).icing>.5);
const changing = config('dynamic');
assert.notEqual(sampleWeather(changing,null,s,25,0).cover,sampleWeather(changing,null,s,25,200).cover);
const run = fps => {
  const engine = new Weather();
  engine.update(config('clear'),s,25,0);
  for(let i=0;i<fps*8;i++) engine.update(config('storm'),s,25,1/fps);
  return engine.current.cover;
};
assert.ok(Math.abs(run(30)-run(120))<1e-6);
const report = { ...config('rain'), levels:[{alt:1000,wind:10,windSpeed:14,temp:-2}] };
const mid = sampleWeather(changing,report,{...s,alt:500},0,0);
assert.ok(mid.wind<1 || mid.wind>359);
assert.equal(mid.actualTemp,4);
const wait = () => new Promise(resolve=>setTimeout(resolve,0));
const live = config('live');
let calls = 0;
const engine = new Weather(async()=>{calls++; if(calls>1) throw Error('offline'); return report;});
engine.update(live,s,25,.1);
await wait();
assert.equal(engine.status,'Live');
engine.next=0;
engine.update(live,s,25,.1);
assert.equal(calls,1);
engine.update(live,{...s,lat:51.8},25,.1);
await wait();
assert.equal(engine.status,'Last report');
engine.update(live,{...s,lat:40},25,.1);
assert.equal(engine.report,null);
assert.match(engine.status,/Offline/);
engine.reset();
assert.equal(engine.current,null);
// New data fades in over minutes, without a jump at any frame, and altitude still
// acts at once. A report that lands mid-fade carries on from the mixed state.
{
  const sky = extra => ({...config('overcast'),kind:2,midCover:.2,highCover:.1,midBase:4000,midDepth:900,freezing:2000,
    levels:[{alt:3000,wind:350,windSpeed:60,temp:-5,humidity:40}],...extra});
  const first = sky({base:700}), second = sky({base:1500,cover:.3,storm:1,precip:9,visibility:4,wind:80,kind:5});
  const third = sky({base:400,cover:.95,wind:200,kind:1});
  const w = new Weather();
  w.poll = () => {};
  const step = (n, dt=.5, at=s) => { let now; while (n-- > 0) now = w.update(live,at,25,dt); return now; };
  w.report = first; w.location = s; w.received = Date.now();
  assert.equal(step(1).base,700); // nothing to fade from
  w.report = second;
  let last = step(1);
  assert.ok(Math.abs(last.base-700)<1 && last.cells.length===0);
  let moved = 0, cover = 0;
  const glide = n => { while (n-- > 0) {
    const now = step(1);
    moved = Math.max(moved,Math.abs(now.base-last.base)); cover = Math.max(cover,Math.abs(now.cover-last.cover));
    last = now;
  } };
  glide(200); // 100 s
  assert.ok(last.base>760 && last.base<1480 && last.precip>0);
  assert.ok(w.layers.length===2 && last.morph===180);
  const low = step(1).windSpeed, climbed = step(20,.5,{...s,alt:3000}).windSpeed;
  assert.ok(climbed>low+20,'altitude winds must not wait for the fade');
  last = step(20);
  w.report = third;
  glide(1);
  assert.equal(w.layers.length,3);
  glide(440);
  assert.equal(w.layers.length,1);
  assert.ok(Math.abs(last.base-400)<1 && Math.abs(last.cover-.95)<.09 && Math.abs(last.surfaceWind-200)<.5);
  assert.ok(moved<9 && cover<.02,`largest half-second steps: base ${moved} m, cover ${cover}`);
  w.report = first;
  step(1);
  w.settle();
  assert.equal(w.layers.length,1);
  w.reset();
  assert.equal(w.layers.length,0);
}
console.log('Weather presets, profiles, transitions, movement refresh and offline fallback passed.');
