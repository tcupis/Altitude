import assert from 'node:assert/strict';
import { sampleWeather } from '../weather.js';
import { fetchWeather, localReport, blendStation } from '../live-weather.js';

const payload = { current:{time:'2026-01-01T12:00',wind_speed_10m:10,wind_direction_10m:270,wind_gusts_10m:15,temperature_2m:12,pressure_msl:1013,relative_humidity_2m:70,visibility:10000,precipitation:1,cloud_cover:50}, hourly:{time:['2026-01-01T12:00'],wind_speed_1000hPa:[5],wind_direction_1000hPa:[180],temperature_1000hPa:[10]} };
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async () => ({ok:true,json:async()=>payload});
  const w = await fetchWeather(51.5,-0.1);
  assert.equal(w.wind,270); assert.ok(Math.abs(w.windSpeed-19.438)<0.01); assert.ok(Math.abs(w.gust-9.719)<0.02);
  assert.equal(w.levels.length,1); assert.equal(w.levels[0].temp,10); assert.equal(w.cover,.5); assert.equal(w.observed,Date.parse('2026-01-01T12:00Z')/1000);
  Object.assign(payload.hourly,{cloud_cover_low:[0],cloud_cover_mid:[0],cloud_cover_high:[50]});
  payload.current.precipitation=0;
  const ice=await fetchWeather(51.5,-.1);
  assert.equal(ice.highCover,.5);
  assert.equal(ice.cover,0);
  assert.equal(ice.kind,7);
  payload.current.weather_code=95;
  assert.equal((await fetchWeather(51.5,-.1)).kind,5);
  const grid=Array.from({length:9},(_,i)=>({
    elevation:25,
    current:{...payload.current,time:'2026-01-01T12:30',weather_code:0,wind_direction_10m:i===5?10:350,
      dew_point_2m:11,precipitation:i===5?2:0,cloud_cover_low:35,cloud_cover_high:5},
    hourly:{time:['2026-01-01T12:00','2026-01-01T13:00'],temperature_850hPa:[2,4],
      wind_direction_850hPa:[355,5],wind_speed_850hPa:[5,7],freezing_level_height:[1800,2200]}
  }));
  grid[1]=null;
  globalThis.fetch=async url=>{
    assert.equal(url.searchParams.get('latitude').split(',').length,9);
    return {ok:true,json:async()=>grid};
  };
  const region=await fetchWeather(0,179.9);
  const center=localReport(region,{lat:0,lon:179.9});
  assert.equal(center.levels[0].wind,0);
  assert.equal(center.levels[0].temp,3);
  assert.equal(center.freezing,2000);
  assert.equal(center.base,150);
  const sample=sampleWeather({weather:'live'},center,{alt:4500},25,0);
  assert.ok(Number.isFinite(sample.midDepth) && sample.midDepth>0);
  assert.equal(center.precip,0);
  assert.ok(center.showers(48000,0).rain>7.99);
  const halfway=localReport(region,{lat:0,lon:179.9+24000/111195-360});
  assert.ok(Math.abs(halfway.precip-4)<.001);
  assert.ok(halfway.wind<.01 || halfway.wind>359.99);
  const station={wind:210,windSpeed:8,temp:9,dew:6,pressure:979,visibility:10,elevation:25,layers:[{base:1158,cover:.2}]};
  const observed=blendStation(center,station,1);
  assert.equal(observed.pressure,979);
  assert.equal(observed.base,1183);
  assert.equal(observed.cover,.2);
  assert.equal(observed.levels,center.levels);
  assert.equal(blendStation(center,station,35),center);
  globalThis.fetch = async () => ({ok:true,json:async()=>({current:{}})});
  await assert.rejects(fetchWeather(0,0), /payload/);
  await assert.rejects(fetchWeather(91,0), /coordinates/);
  if (process.env.LIVE_WEATHER === '1') {
    globalThis.fetch = originalFetch;
    const live = await fetchWeather(51.5,-0.1);
    assert.ok(Number.isFinite(live.temp) && Number.isFinite(live.pressure));
    console.log('Live endpoint grid points',live.grid?.filter(Boolean).length,'pressure levels',live.levels.length);
  }
  console.log('live-weather fixtures passed');
} finally { globalThis.fetch = originalFetch; }
