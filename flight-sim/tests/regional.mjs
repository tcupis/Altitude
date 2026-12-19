import assert from 'node:assert/strict';
import { Weather, presets } from '../weather.js';
import { RegionalWeather } from '../regional.js';
import { Flight } from '../physics.js';
import { returns } from '../radar.js';

const cfg = {weather:'storm',wind:270,hour:12,...presets.storm};
const point = {lat:51.47,lon:-.45,heading:90,alt:350};
const field = new Weather();
const sample = (p,dt=0) => field.update(cfg,p,25,dt);
const start=sample(point);
const near=start.cells.find(c=>c.id===-1);
assert.ok(Math.abs(near.x-3300)<.01 && Math.abs(near.z)<.01);
assert.ok(start.precip>10 && start.shearRisk>.8);
assert.ok(start.midBase>start.base+start.thickness);
const turn=sample({...point,heading:270});
assert.equal(turn.shearRisk,0);
assert.deepEqual(turn.cells,start.cells);
const scale=6371000*Math.PI/180*Math.cos(point.lat*Math.PI/180);
const core=sample({...point,lon:point.lon+near.x/scale});
assert.ok(core.precip>start.precip && core.updraft<-5 && core.storm>.95);
const edge=sample({...point,lon:point.lon+(near.x+near.radius*.7)/scale});
assert.ok(edge.updraft>3 && edge.flowEast>1);
const above=sample({...point,alt:15000});
assert.equal(above.updraft,0);
assert.equal(above.icing,0);
const later=sample(point,10);
assert.ok(later.cells.find(c=>c.id===-1).x>near.x+100);
const west=sample({...point,lon:179.999});
const east=sample({...point,lon:-179.999});
for(const a of west.cells.filter(c=>c.distance<140000)){
  const b=east.cells.find(c=>c.id===a.id);
  assert.ok(b && Math.abs(a.x-b.x-.002*scale)<.01);
}
assert.deepEqual(sample(point).cells,later.cells);
assert.ok(!sample(point,1801).cells.some(c=>c.id===-1));
const north={...near,x:0,z:-20000};
assert.equal(returns(north,30,0,0,1).forward,20000);
assert.equal(returns(north,30,Math.PI,0,1),undefined);
assert.equal(returns(north,12000,0,0,1),undefined);
assert.ok(returns(north,12000,0,-.17,1));
assert.equal(returns(north,1000,0,0,2).peak,2*returns(north,1000,0,0,1).peak);
// A wind reversal moves an established cell by only the new timestep's drift.
const region=new RegionalWeather();
const live={weather:'live',hour:12};
const profile={...start,surfaceSpeed:20,surfaceWind:270,storm:1,precip:10};
const initial=region.sample(profile,live,point,25,0).cells.find(c=>c.storm>.4);
const moved=region.sample({...profile,surfaceWind:90},live,point,25,1).cells.find(c=>c.id===initial.id);
assert.ok(Math.abs(moved.x-initial.x+20*.51444)<.001);
const clear=new Weather().update({...cfg,weather:'clear',...presets.clear},point,25,1);
assert.equal(clear.cells.length,0);
assert.equal(clear.precip,0);
for(const type of ['a380','c172']) {
  const flight=new Flight(type,{airborne:true,alt:350});
  flight.step(1/120,{}, {ground:25,flowEast:4,flowNorth:-3,updraft:5});
  assert.deepEqual(flight.lastWind,[-3,4,-5]);
}
const rain=new Weather().update({...cfg,weather:'rain',...presets.rain},point,25,1);
assert.ok(rain.backgroundRain>0 && rain.precip>rain.backgroundRain);
console.log('Regional drift, dateline, storm cores, shear, vertical air and radar geometry passed.');
