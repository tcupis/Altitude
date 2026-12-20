// The weather over the surrounding 384 km, fixed to the ground. The aircraft, the
// clouds, their shadows, the storm cells and the radar all read this one map.
//
// Live data lies on a world lattice about 55 km apart, so flying on only asks for
// the points that come into range. Each point fades to its new values by itself.
// The map is recomputed a few rows a frame and replaced as a whole when complete.
import { fillCloudColumns } from './cloud-columns.js';
import { blendStation, fetchNodes } from './live-weather.js';

const SIZE = 96, CELL = 4000, SPAN = SIZE*CELL, ROWS = 3;
const REACH = 230000; // data is fetched this far out, in metres
const SEEN = 130000; // clouds are drawn this far out
const FADE = 180, ARRIVAL = 20, HANDOVER = 12, SWAP = 60; // seconds of flight
const EXPIRES = 900000, STEP = .5;
const metre = 111195, rad = Math.PI/180;
const clamp = (x,a=0,b=1) => Math.max(a,Math.min(b,x));
const mix = (a,b,k) => a+(b-a)*k;
const ease = t => { t=clamp(t); return t*t*(3-2*t); };
const wrap = d => ((d+180)%360+360)%360-180;
const shrink = lat => Math.max(.02,Math.cos(lat*rad));

// Whole numbers of points round each circle of latitude meet at the dateline.
const counts = Array.from({length:361},(_,j)=>Math.max(1,Math.round(360*Math.cos((j*STEP-90)*rad)/STEP)));
const keyOf = (j,i) => j*4096+i;

// Smooth tileable noise with unit variance, for the banks and gaps that data
// 55 km apart cannot hold.
const TILE = 128, noise = (() => {
  let seed = 9173;
  const random = () => {
    seed = (seed+0x6D2B79F5)|0;
    let t = Math.imul(seed^seed>>>15,1|seed);
    t ^= t+Math.imul(t^t>>>7,61|t);
    return ((t^t>>>14)>>>0)/4294967296;
  };
  const out = new Float32Array(TILE*TILE);
  for (const [n,gain] of [[4,1],[8,.6],[16,.34]]) {
    const grid = Float32Array.from({length:n*n},random);
    for (let y=0;y<TILE;y++) for (let x=0;x<TILE;x++) {
      const u=x*n/TILE, v=y*n/TILE, i=Math.floor(u), j=Math.floor(v), a=ease(u-i), b=ease(v-j);
      const g=(p,q)=>grid[(p%n)+(q%n)*n];
      out[y*TILE+x]+=gain*mix(mix(g(i,j),g(i+1,j),a),mix(g(i,j+1),g(i+1,j+1),a),b);
    }
  }
  const mean = out.reduce((a,b)=>a+b)/out.length;
  const deviation = Math.sqrt(out.reduce((a,b)=>a+(b-mean)**2,0)/out.length);
  return out.map(v=>clamp((v-mean)/deviation,-2.2,2.2));
})();
function ripple(x,z,tile) {
  const u=x/tile*TILE, v=z/tile*TILE, i=Math.floor(u), j=Math.floor(v), a=u-i, b=v-j;
  const i0=i&TILE-1, i1=i+1&TILE-1, j0=(j&TILE-1)*TILE, j1=(j+1&TILE-1)*TILE;
  return mix(mix(noise[j0+i0],noise[j0+i1],a),mix(noise[j1+i0],noise[j1+i1],a),b);
}

/** The shape of cloud the renderer draws for a kind. Towers stand in their own cells. */
export function cloudForm(kind,cover) {
  if (kind===4 || kind===5) return cover>.68 ? 2 : 0;
  return kind===7 ? 0 : kind;
}
// How sheet-like each form is. One without a slot borrows the closest that has one.
const sheet = {0:0,3:.06,2:.18,6:.32,1:.66};

/** Storms gather the cloud around them into their own towers. */
export const stormCover = storm => 1-.49*clamp(storm*2);
export const stormDepth = (depth,storm) => Math.min(depth,1700+(1-clamp(storm*2))*8500);

const channels = ['cover','midCover','highCover','precip','storm'];
const take = v => ({cover:v.cover,base:v.base,thickness:v.thickness,midCover:v.midCover??0,highCover:v.highCover??0,
  precip:v.precip,storm:v.storm,form:v.form??cloudForm(v.kind,v.cover)});

export class SkyMap {
  constructor(request = fetchNodes) {
    this.request = request;
    this.nodes = new Map();
    this.stations = [];
    this.version = 0;
    this.next = 0;
    this.failures = 0;
    this.scratch = {};
    this.buffers = [0,1].map(()=>({deck:new Float32Array(SIZE*SIZE*4),more:new Float32Array(SIZE*SIZE*4),
      raw:new Float32Array(SIZE*SIZE*4)}));
    this.settle();
  }
  /** Finish every fade at once and rebuild, for a cut such as the start of a flight. */
  settle() {
    for (const n of this.nodes.values()) n.from = n.to;
    this.stations = this.stations.filter(s=>s.gone==null).map(s=>({...s,at:-Infinity}));
    this.centre = this.mode = this.swap = null;
    this.mix = this.time = this.east = this.south = 0;
    this.cut = true;
  }
  cancel() {
    this.controller?.abort();
    this.controller = null;
  }

  // ---- data ----
  poll(s,now) {
    if (!this.request || this.controller || now<this.next) return;
    this.next = now+5000;
    const missing = [], stale = [];
    const row = (s.lat+90)/STEP, deep = Math.ceil(REACH/metre/STEP);
    for (let j=Math.max(0,Math.floor(row)-deep);j<=Math.min(360,Math.ceil(row)+deep);j++) {
      const lat=j*STEP-90, n=counts[j], wide=Math.min(n,2*Math.ceil(REACH/metre/shrink(lat)*n/360)+3);
      const first=Math.floor((s.lon+180)*n/360)-(wide>>1);
      for (let k=0;k<wide;k++) {
        const i=((first+k)%n+n)%n, lon=i*360/n-180;
        const d=Math.hypot((lat-s.lat)*metre,wrap(lon-s.lon)*metre*shrink((lat+s.lat)/2));
        if (d>REACH) continue;
        const key=keyOf(j,i), node=this.nodes.get(key);
        if (!node) missing.push({key,lat,lon,d});
        else if (now-node.received>EXPIRES*.85) stale.push({key,lat,lon,d,old:now-node.received>EXPIRES});
      }
    }
    // Wait for a few edge points to collect, unless one is needed in view soon.
    if (!stale.some(n=>n.old) && missing.length<6 && !missing.some(n=>n.d<SEEN+35000)) return;
    const points=[...missing,...stale].sort((a,b)=>a.d-b.d).slice(0,64);
    const controller=this.controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),15000);
    this.request(points,controller.signal).then(reports=>{
      if (this.controller!==controller) return;
      this.receive(points,reports,Date.now());
      this.failures=0;
      this.next=Date.now()+15000;
    }).catch(()=>{
      if (this.controller!==controller) return;
      this.next=Date.now()+60000*2**Math.min(4,this.failures++);
    }).finally(()=>{
      clearTimeout(timer);
      if (this.controller===controller) this.controller=null;
    });
  }
  receive(points,reports,now) {
    const first=!this.nodes.size;
    points.forEach(({key,lat,lon,d},i)=>{
      if (!reports[i]) return;
      const to=take(reports[i]), old=this.nodes.get(key);
      // Until a point arrives its place holds the local conditions, so start from them.
      const from=old ? old.now ?? old.to : d<SEEN+60000 && this.local ? this.local : to;
      // Rows of the map still being filled read it before the next refresh.
      const start={...from,share:from.share ?? this.share(from.form)};
      this.nodes.set(key,{lat,lon,from,to,now:start,at:this.time,fade:first ? ARRIVAL : FADE,received:now});
    });
    for (const [key,n] of this.nodes) if (now-n.received>2*EXPIRES) this.nodes.delete(key);
  }
  observe(station) {
    const last=this.stations.at(-1);
    if ((last && last.gone==null ? last.station : null)===station) return;
    if (last && last.gone==null) last.gone=this.time;
    if (station) this.stations.push({station,at:this.time});
  }

  // ---- one point ----
  share(form) {
    const {a,b}=this;
    if (form===a || a===b) return 0;
    return form===b || Math.abs(sheet[form]-sheet[b])<Math.abs(sheet[form]-sheet[a]) ? 1 : 0;
  }
  /** Conditions at metres east and south of the map's centre. */
  sample(x,z,o) {
    const c=this.centre, lat=c.lat-z/metre, lon=c.lon+x/c.scale;
    if (this.mode==='dynamic') {
      this.front(lat,lon,o);
      o.share=ease((o.cover-.5)/.25);
      return o;
    }
    // Bend the straight lines between the data points.
    const ex=x+c.x-this.east, ez=z+c.z-this.south;
    const wx=x+9000*ripple(ex+71000,ez,310000), wz=z+9000*ripple(ex,ez+43000,310000);
    const v=clamp((c.lat-wz/metre+90)/STEP,0,359.9999), j=Math.floor(v), fz=v-j;
    const east=((c.lon+wx/c.scale+180)%360+360)%360;
    let cover=0,base=0,depth=0,weight=0,mid=0,high=0,rain=0,storm=0,share=0;
    for (let q=0;q<2;q++) {
      const n=counts[j+q], u=east*n/360, i=Math.floor(u), fx=u-i;
      for (let p=0;p<2;p++) {
        const w=(q?fz:1-fz)*(p?fx:1-fx), d=this.nodes.get(keyOf(j+q,(i+p)%n))?.now ?? this.local;
        // A clear point has no say in the height of its neighbours' cloud.
        const h=w*(d.cover+.02);
        cover+=w*d.cover; base+=h*d.base; depth+=h*d.thickness; weight+=h;
        mid+=w*d.midCover; high+=w*d.highCover; rain+=w*d.precip; storm+=w*d.storm; share+=w*d.share;
      }
    }
    // Break partial cover into banks and gaps, with the rain under the banks.
    const n=ripple(ex,ez,240000), partial=2*Math.sqrt(Math.max(0,cover*(1-cover)));
    o.cover=clamp(cover+.17*partial*n);
    o.base=base/weight;
    o.thickness=depth/weight*(1+.16*ripple(ex+19000,ez+87000,170000));
    o.midCover=clamp(mid+.3*Math.sqrt(Math.max(0,mid*(1-mid)))*ripple(ex+120000,ez+9000,280000));
    o.highCover=high;
    o.precip=rain*Math.max(0,1+.6*n);
    o.storm=storm;
    o.share=share;
    for (const {station,gain} of this.stations) {
      const km=Math.hypot((lat-station.lat)*metre,wrap(lon-station.lon)*c.scale)/1000;
      if (km>=32 || !gain) continue;
      const seen=blendStation(o,station,km);
      for (const key of channels) o[key]=mix(o[key],seen[key],gain);
      o.base=mix(o.base,seen.base,gain);
      o.thickness=mix(o.thickness,seen.thickness,gain);
    }
    return o;
  }

  // ---- the map ----
  begin(s) {
    let c=this.centre;
    if (!c) c=this.centre={lat:s.lat,lon:s.lon,scale:metre*shrink(s.lat),x:0,z:0};
    // Move in whole cells once the aircraft is well off centre, so that the same
    // places are sampled again. x and z keep the noise where it was.
    const dx=Math.round(wrap(s.lon-c.lon)*c.scale/CELL)*CELL, dz=Math.round((c.lat-s.lat)*metre/CELL)*CELL;
    if (Math.hypot(dx,dz)>24000) {
      const lat=c.lat-dz/metre;
      c=this.centre={lat,lon:wrap(c.lon+dx/c.scale),scale:metre*shrink(lat),x:c.x+dx,z:c.z+dz};
    }
    if (this.mode==='live') this.refresh(s);
    const b=this.buffers[(this.version+1)%2];
    Object.assign(b,{lat:c.lat,lon:c.lon,scale:c.scale,low:1e5,high:-1e5,most:0,midMost:0,highMost:0,rainMost:0,
      sx:wrap(s.lon-c.lon)*c.scale,sz:(c.lat-s.lat)*metre});
    this.row=0;
  }
  // Bring the fades up to date and decide which two cloud forms the sky shows.
  refresh(s) {
    const since=this.time-(this.refreshed??this.time);
    this.refreshed=this.time;
    const presence={};
    const count=(form,w)=>presence[form]=(presence[form]||0)+w;
    for (const n of this.nodes.values()) {
      const d=Math.hypot((n.lat-s.lat)*metre,wrap(n.lon-s.lon)*metre*shrink(s.lat));
      if (d<REACH) count(n.to.form,Math.exp(-d/90000)*(n.to.cover+.02));
    }
    count(this.local.form,.1);
    const [one,two]=Object.keys(presence).map(Number).sort((p,q)=>presence[q]-presence[p]);
    const want=two!==undefined && presence[two]>.06*presence[one] ? [one,two] : [one];
    if (this.cut) { this.a=one; this.b=want[1]??one; this.swap=null; }
    // Clear a slot before its form changes, so that the change is never on show.
    const lacking=want.find(f=>f!==this.a && f!==this.b);
    if (!this.swap && lacking!==undefined) this.swap=this.a===this.b ? {slot:'b',form:lacking,k:1} :
      {slot:want.includes(this.a) || !want.includes(this.b) && presence[this.a]>(presence[this.b]||0) ? 'b' : 'a',form:lacking,k:0};
    const swap=this.swap;
    if (swap) {
      if (swap.form!==null) {
        swap.k=Math.min(1,swap.k+since/SWAP);
        if (swap.k===1 && swap.clear) { this[swap.slot]=swap.form; swap.form=null; }
        // The emptied slot has to reach the screen before it is refilled.
        swap.clear=swap.k===1;
      } else if ((swap.k-=since/SWAP)<=0) this.swap=null;
    }
    const away=this.swap ? ease(this.swap.k) : 0, keep=this.swap?.slot==='a' ? 1 : 0;
    this.local.share=mix(this.share(this.local.form),keep,away);
    for (const n of this.nodes.values()) {
      const k=n.from===n.to ? 1 : ease((this.time-n.at)/n.fade), {from,to}=n;
      const now=n.now??={};
      if (k===1) n.from=to;
      const h=k*(to.cover+.02)/(k*(to.cover+.02)+(1-k)*(from.cover+.02));
      for (const key of channels) now[key]=mix(from[key],to[key],k);
      now.base=mix(from.base,to.base,h);
      now.thickness=mix(from.thickness,to.thickness,h);
      now.form=k>.5 ? to.form : from.form;
      now.share=mix(mix(this.share(from.form),this.share(to.form),k),keep,away);
    }
    this.stations=this.stations.filter(p=>p.gone==null || this.time-p.gone<FADE);
    for (const p of this.stations)
      p.gain=ease((this.time-p.at)/FADE)*(p.gone==null ? 1 : 1-ease((this.time-p.gone)/FADE));
  }
  fill(rows) {
    const b=this.buffers[(this.version+1)%2], o=this.scratch;
    const first = this.row;
    for (const end=Math.min(SIZE,this.row+rows);this.row<end;this.row++) {
      const z=(this.row+.5-SIZE/2)*CELL;
      for (let i=0,at=this.row*SIZE*4;i<SIZE;i++,at+=4) {
        const x=(i+.5-SIZE/2)*CELL;
        this.sample(x,z,o);
        const cover=o.cover*stormCover(o.storm), base=Math.max(0,o.base), depth=Math.max(100,stormDepth(o.thickness,o.storm));
        b.deck[at]=cover; b.deck[at+1]=base*.001; b.deck[at+2]=depth*.001; b.deck[at+3]=o.share;
        b.more[at]=o.midCover; b.more[at+1]=o.highCover;
        b.raw[at]=o.precip; b.raw[at+1]=o.storm; b.raw[at+2]=base; b.raw[at+3]=o.thickness;
        b.rainMost=Math.max(b.rainMost,o.precip);
        if (Math.abs(x-b.sx)>SEEN || Math.abs(z-b.sz)>SEEN) continue;
        b.midMost=Math.max(b.midMost,o.midCover);
        b.highMost=Math.max(b.highMost,o.highCover);
        if (cover<.003) continue;
        b.most=Math.max(b.most,cover);
        b.low=Math.min(b.low,base);
        b.high=Math.max(b.high,base+depth);
      }
    }
    // A column needs one extra row for bilinear interpolation.
    const done = this.row === SIZE;
    fillCloudColumns(b.deck, b.more, SIZE, Math.max(0, first-1), done ? SIZE : this.row-1);
    if (!done) return false;
    this.version++;
    return true;
  }
  /**
   * Advance the map. mode is 'live', 'dynamic' or null for a uniform sky; local
   * holds the conditions at the aircraft, which stand in wherever data is missing.
   */
  update(mode,s,time,dt,local,front) {
    this.time=time;
    this.local={...take(local),share:this.local?.share??0};
    const speed=local.steerSpeed*.514444*dt, angle=local.steerWind*rad;
    this.east-=Math.sin(angle)*speed;
    this.south+=Math.cos(angle)*speed;
    this.front=front;
    if (mode!==this.mode && (this.cut || !this.mix || !this.mode)) {
      // The uniform sky is on show now. Keep its form in the first slot.
      this.mode=mode;
      this.centre=null;
      if (mode==='dynamic') { this.a=0; this.b=2; this.swap=null; }
      else if (mode) {
        this.a=this.b=this.was??this.local.form;
        this.swap=null;
      }
      if (mode) { this.begin(s); this.fill(SIZE); this.begin(s); }
    } else if (mode && mode===this.mode && this.fill(ROWS)) this.begin(s);
    const goal=mode && mode===this.mode ? 1 : 0;
    this.mix=this.cut ? goal : clamp(this.mix+Math.sign(goal-this.mix)*Math.min(dt/HANDOVER,Math.abs(goal-this.mix)));
    this.cut=false;
    if (!this.mode || !this.mix) this.was=this.local.form;
    return this.mode && this.mix>0;
  }
  /** Conditions where the aircraft is. */
  at(s) {
    const c=this.centre;
    return this.sample(wrap(s.lon-c.lon)*c.scale,(c.lat-s.lat)*metre,{});
  }
  /** What the renderer, storm cells and radar need, relative to the aircraft. */
  view(s,here) {
    const b=this.buffers[this.version%2], x=wrap(b.lon-s.lon)*b.scale, z=(s.lat-b.lat)*metre;
    const read=(east,south,k)=>{
      const u=clamp((east-x)/CELL+SIZE/2-.5,0,SIZE-1.001), v=clamp((south-z)/CELL+SIZE/2-.5,0,SIZE-1.001);
      const i=Math.floor(u), j=Math.floor(v), at=(j*SIZE+i)*4+k, r=b.raw;
      return mix(mix(r[at],r[at+4],u-i),mix(r[at+SIZE*4],r[at+SIZE*4+4],u-i),v-j);
    };
    const dynamic=this.mode==='dynamic';
    return {version:this.version,deck:b.deck,more:b.more,size:SIZE,span:SPAN,x,z,mix:this.mix,
      low:b.low,high:b.high,most:b.most,midMost:b.midMost,highMost:b.highMost,
      a:this.a,b:this.b,share:here.share,points:this.nodes.size,
      rainAt:(east,south)=>read(east,south,0)*(dynamic ? (1-clamp(read(east,south,1)*2))*.66 : 1),
      hasShowers:b.rainMost>.01,
      showers:(east,south)=>{
        const rain=read(east,south,0);
        return {rain:dynamic ? 22*clamp(rain/8) : rain,storm:read(east,south,1),base:read(east,south,2),depth:read(east,south,3)};
      }};
  }
}
