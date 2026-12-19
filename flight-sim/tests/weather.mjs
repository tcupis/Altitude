import assert from 'node:assert/strict';
import { Weather, presets, sampleWeather } from '../weather.js';

const s = { lat:51.47, lon:-.45, alt:25 };
const config = weather => ({ weather, wind:350, upperWind:10, upperSpeed:60, ...presets[weather] });
for (const name of Object.keys(presets)) {
  const manual = new Weather(() => assert.fail('manual weather made a network request'));
  const w = manual.update(config(name),s,25,.1);
  for (const [key,value] of Object.entries(w)) if (key !== 'weather' && key !== 'cells') assert.ok(Number.isFinite(value), key);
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
console.log('Weather presets, profiles, transitions, movement refresh and offline fallback passed.');
