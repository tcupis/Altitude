import assert from 'node:assert/strict';
import { SkyMap } from '../sky-map.js';
import { Weather, presets } from '../weather.js';

const s={lat:51.47,lon:-.45,alt:900,heading:90};
const clear={...presets.clear,cover:.05,base:1800,thickness:900,kind:0,midCover:0,highCover:.1};
const wet={...presets.rain,cover:.95,base:500,thickness:3000,kind:6,midCover:.6,highCover:.4,precip:4};
const local={...clear,steerWind:270,steerSpeed:20};
const wait=()=>new Promise(r=>setTimeout(r,0));
const near=(a,b,e,m)=>assert.ok(Math.abs(a-b)<=e,`${m}: ${a} / ${b}`);

// A front to the west: one request, and each side of the map keeps its own sky.
let asked=[], west=wet;
const map=new SkyMap(async points=>{ asked.push(points.length); return points.map(p=>p.lon<s.lon-1 ? west : clear); });
map.poll(s,1e6); await wait(); await wait();
assert.equal(asked.length,1);
assert.ok(asked[0]>35 && asked[0]<=64,`${asked[0]} points`);
map.settle();
map.update('live',s,0,0,local);
const at=(east,south=0)=>map.sample(east,south,{});
assert.ok(at(-140000).cover>.8 && at(120000).cover<.2,'the front is seen from clear air');
assert.ok(at(-140000).precip>1 && at(120000).precip<.01);
let view=map.view(s,map.at(s));
assert.ok(view.showers(-140000,0).rain>1 && view.low<600 && view.high>3000);
assert.ok([view.a,view.b].includes(0) && [view.a,view.b].includes(6));
near(view.mix,1,0,'a flight starts with the map in place');

// New data is not a jump: no texel moves far between two versions of the map.
let time=0;
const run=(map,seconds,at=s,dt=.1,mode='live')=>{ let worst=0,base=0,version=map.version,old=null,origin=null;
  for(let t=0;t<seconds;t+=dt) {
    map.update(mode,at,time+=dt,dt,local);
    if(map.version===version || !map.mode) continue;
    version=map.version;
    const b=map.buffers[version%2];
    if(old && origin===b.lat+'/'+b.lon) for(let i=0;i<old.length;i+=4) {
      worst=Math.max(worst,Math.abs(old[i]-b.deck[i]));
      if(b.deck[i]>.1) base=Math.max(base,Math.abs(old[i+1]-b.deck[i+1])*1000);
    }
    old=b.deck.slice(); origin=b.lat+'/'+b.lon;
  }
  return {worst,base};
};
run(map,10);
west={...presets.stratus,cover:.3,base:1500,thickness:1200,kind:1,midCover:0,highCover:0,precip:0};
map.next=0; map.poll(s,Date.now()+950000); await wait(); await wait();
const during=run(map,60);
assert.ok(at(-140000).cover>.5,'the old sky is still mostly there after a minute');
const after=run(map,330);
assert.ok(Math.max(during.worst,after.worst)<.09 && Math.max(during.base,after.base)<60,JSON.stringify([during,after]));
assert.equal(asked.length,2);
assert.ok(at(-140000).cover<.55);
assert.ok([map.a,map.b].includes(1) && !map.swap,'the new form has taken a slot');

// Flying on asks only for the edge, and re-centring keeps every place as it was.
const before=at(-60000,20000).cover, mark=map.centre;
const on={...s,lon:s.lon+.5};
run(map,9,on);
assert.notEqual(map.centre,mark);
near(map.sample(-60000-(map.centre.x-mark.x),20000,{}).cover,before,.03,'same place after re-centring');
map.next=0; map.poll({...s,lon:s.lon+1.7},Date.now()+60000); await wait(); await wait();
assert.ok(asked.at(-1)<32,`${asked.at(-1)} new points`);

// Leaving for a uniform sky hands over gradually.
map.update(null,on,time+=.1,.1,local);
assert.ok(map.mix>.95);
run(map,13,on,.1,null);
assert.equal(map.mix,0);

// A failed request leaves a usable sky and backs off.
const offline=new SkyMap(async()=>{ throw Error('offline'); });
offline.poll(s,1e6); await wait(); await wait();
assert.ok(offline.next>Date.now()+50000);
offline.update('live',s,0,0,local);
assert.ok(Number.isFinite(offline.at(s).cover));

// Dateline and high latitude.
for(const p of [{...s,lat:0,lon:179.99},{...s,lat:88,lon:-179.9}]) {
  const m=new SkyMap(async q=>q.map(()=>wet));
  m.poll(p,1e6); await wait(); await wait();
  m.settle(); m.update('live',p,0,0,local);
  for(const x of [-100000,0,100000]) { const v=m.sample(x,0,{}); assert.ok(v.cover>.7 && Number.isFinite(v.base)); }
}

// The dynamic preset shows its fronts on the map and at the aircraft alike.
{
  const w=new Weather(), cfg={weather:'dynamic',wind:270,upperWind:280,upperSpeed:50,hour:12,...presets.dynamic};
  const wx=w.update(cfg,s,25,0), covers=[];
  for(let x=-120000;x<=120000;x+=8000) covers.push(w.sky.sample(x,0,{}).cover);
  assert.ok(Math.max(...covers)-Math.min(...covers)>.5,'a front stands somewhere in view');
  near(wx.sky.mix,1,0,'map');
  near(w.sky.at(s).cover,w.background.cover,1e-6,'aircraft and map');
}

const started=performance.now();
for(let i=0;i<10;i++) { map.update('live',on,time,0,local); map.begin(on); map.fill(96); }
const whole=(performance.now()-started)/10;
assert.ok(whole<60);
console.log(`Weather map passed. Whole map ${whole.toFixed(1)} ms, ${(whole/32).toFixed(2)} ms a frame.`);
