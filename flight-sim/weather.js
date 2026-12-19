import { RegionalWeather } from './regional.js';
import { fetchMetar } from './metar.js';
import { fetchWeather, fetchNodes, localReport, blendStation } from './live-weather.js';
import { SkyMap } from './sky-map.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
const bearing = (a, b, k) => (a + ((b - a + 540) % 360 - 180) * k + 360) % 360;
const rad = Math.PI / 180;
const distance = (a, b) => {
  const x = Math.sin((a.lat - b.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((a.lon - b.lon) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(clamp(x, 0, 1)));
};

// Manual bases are metres above ground. The renderer always receives MSL.
function preset(windSpeed, gust, turbulence, temp, pressure, humidity, visibility, cover, base, thickness, precip, storm = 0) {
  return { windSpeed, gust, turbulence, temp, pressure, humidity, visibility, cover, base, thickness, precip, storm };
}
export const presets = {
  clear: preset(0,0,0,19,1022,42,100,0,1700,1100,0),
  scattered: preset(4,1,.025,15,1013,62,65,.41,1150,1750,0),
  overcast: preset(10,3,.12,12,1007,80,32,.86,670,1500,0),
  rain: preset(14,6,.19,10,1003,93,9,.93,460,2400,3.5),
  storm: preset(25,12,.64,16,996,92,6,.92,680,8700,17,1),
  stratus: preset(6,2,.04,9,1015,94,12,.95,270,440,0),
  stratocumulus: preset(11,3,.1,13,1018,75,42,.68,920,880,0),
  altocumulus: preset(8,2,.07,16,1016,56,65,.53,3600,1050,0),
  tower: preset(16,6,.32,23,1005,70,42,.55,1250,5100,0),
  cirrus: preset(5,2,.03,17,1019,42,90,0,9100,700,0),
  fog: preset(2,1,.01,7,1016,99,.65,.68,70,520,0),
  snow: preset(11,5,.14,-3,1006,94,2.8,.91,380,1700,1.8),
  dynamic: preset(12,4,.12,14,1010,74,35,.58,930,2100,0),
};
export const middleCover = mode => ({storm:.45,rain:.65,snow:.6,dynamic:.38,scattered:.14,overcast:.28,tower:.2})[mode] ?? 0;
const fields = Object.keys(presets.scattered);
export const cloudNames = ['Cumulus','Stratus','Stratocumulus','Altocumulus','Towering cumulus','Cumulonimbus','Nimbostratus','Cirrus'];
const kinds = {stratus:1, fog:1, stratocumulus:2, overcast:2, altocumulus:3, tower:4, storm:5, rain:6, snow:6, cirrus:7};
const levelWind = (a, b, k) => {
  const east = mix(a.windSpeed * Math.sin(rad*a.wind), b.windSpeed * Math.sin(rad*b.wind), k);
  const north = mix(a.windSpeed * Math.cos(rad*a.wind), b.windSpeed * Math.cos(rad*b.wind), k);
  return { wind: (Math.atan2(east,north)/rad+360)%360, windSpeed: Math.hypot(east,north) };
};

// New live data fades in over the old, in seconds of flight. The first report
// replaces only the stand-in sky, so it arrives sooner.
const FADE = 180, ARRIVAL = 20, MORPH = 20;
const blended = [...fields,'actualTemp','surfacePhase','snow','surfaceSnow','icing','surfaceSpeed','steerSpeed','highCover','midCover','midBase','midDepth'];
const ease = t => { t = clamp(t,0,1); return t*t*(3-2*t); };
function blendSamples(a, b, k) {
  const w = {...b};
  for (const key of [...blended,'freezing']) w[key] = mix(a[key],b[key],k);
  // Haze follows the inverse of visibility. A ratio spreads the change evenly.
  w.visibility = a.visibility ** (1-k) * b.visibility ** k;
  // A deck with no cloud in it has no say in the height of the visible one.
  const height = (cover, keys) => {
    const from = (1-k)*(a[cover]+.02), to = k*(b[cover]+.02);
    for (const key of keys) w[key] = mix(a[key],b[key],to/(from+to));
  };
  height('cover',['base','thickness']);
  height('midCover',['midBase','midDepth']);
  Object.assign(w,levelWind(a,b,k));
  const surface = levelWind({wind:a.surfaceWind,windSpeed:a.surfaceSpeed},{wind:b.surfaceWind,windSpeed:b.surfaceSpeed},k);
  w.surfaceWind = surface.wind;
  w.surfaceSpeed = surface.windSpeed;
  const steer = levelWind({wind:a.steerWind,windSpeed:a.steerSpeed},{wind:b.steerWind,windSpeed:b.steerSpeed},k);
  w.steerWind = steer.wind;
  w.steerSpeed = steer.windSpeed;
  return w;
}

// Fronts 160 km apart that travel at about 40 m/s, with lines of showers along
// them. Sampling depends on position and elapsed flight time, so crossing the
// same front at different frame rates is consistent, and it can be seen coming.
function front(w, s, time) {
  const x = (s.lon + .45)*rad, y = s.lat*rad;
  const band = Math.sin(250*Math.sin(x)*Math.cos(y) + 168*(y-.898) - time/637);
  const cell = Math.sin(700*Math.sin(x)*Math.cos(y) - 450*(y-.898) - time/364);
  const wet = clamp(.42 + .46*band + .19*cell,0,1);
  w.cover = clamp(w.cover + wet*.88-.41,0,1);
  w.pressure -= wet*9;
  w.temp -= wet*4;
  w.humidity = clamp(w.humidity + 38*wet-12, 10, 100);
  w.base = Math.max(75,w.base*(1.6-1.27*wet));
  w.thickness *= .5+wet*1.7;
  w.wind = (w.wind + 46*wet)%360;
  w.windSpeed *= .65 + 1.35*wet;
  w.gust += 9*wet**3;
  w.turbulence = clamp(w.turbulence + .45*wet**4,0,1);
  w.storm = clamp((wet-.84)/.16,0,1);
  w.precip += 14*clamp((wet-.55)/.45,0,1)**2;
  w.visibility *= 1.6-1.52*wet;
}

function windAt(w,levels,report,cfg,ground,alt) {
  let low = {alt:ground,wind:w.wind,windSpeed:w.windSpeed};
  for (const high of levels) {
    if (high.alt <= low.alt) continue;
    if (alt < high.alt) return levelWind(low,high,clamp((alt-low.alt)/(high.alt-low.alt),0,1));
    low = high;
  }
  if (report) return low;
  return levelWind(w,{wind:cfg.upperWind ?? w.wind,windSpeed:cfg.upperSpeed ?? w.windSpeed},1-Math.exp(-Math.max(0,alt-ground)/2200));
}

export function sampleWeather(cfg, report, s, ground, time) {
  const source = report || cfg;
  const w = {wind: source.wind};
  for (const key of fields) w[key] = source[key];
  if (!report) {
    if (cfg.weather === 'dynamic') front(w,s,time);
    w.base += ground;
  }
  const agl = Math.max(0,s.alt-ground);
  w.kind = report?.kind ?? (w.storm>.12 ? 5 : cfg.weather==='dynamic' ?
    (w.precip>1 ? 6 : w.cover>.64 ? 2 : 0) : kinds[cfg.weather] ?? 0);
  w.highCover = report?.highCover ?? cfg.highCover ?? (cfg.weather==='cirrus' ? .76 : .12);
  if (cfg.weather==='clear' && cfg.highCover==null) w.highCover=0;
  w.midCover = report ? report.midCover ?? 0 : cfg.midCover ?? middleCover(cfg.weather);
  w.midBase = report?.midBase ?? ground+(cfg.midBase ?? 4000);
  w.midDepth = report?.midDepth ?? cfg.midDepth ?? 1100;
  w.surfaceWind = w.wind;
  w.surfaceSpeed = w.windSpeed;
  const levels = report?.levels || [];
  // Clouds drift with the wind in the middle of their own layer.
  const steer = windAt(w,levels,report,cfg,ground,w.base+w.thickness/2);
  w.steerWind = steer.wind;
  w.steerSpeed = steer.windSpeed;
  let actualTemp = w.temp - .0065*clamp(s.alt,-500,11000);
  if (levels.length) {
    let low = { ...w, alt:ground, temp:w.temp-ground*.0065 };
    for (const high of levels) {
      if (high.alt <= low.alt) continue;
      const k = clamp((s.alt-low.alt)/(high.alt-low.alt),0,1);
      Object.assign(w,levelWind(low,high,k));
      actualTemp = mix(low.temp,high.temp,k);
      w.humidity = mix(low.humidity??w.humidity,high.humidity??w.humidity,k);
      if (k < 1) break;
      low = high;
    }
  } else if (!report) {
    const k = 1 - Math.exp(-agl/2200);
    Object.assign(w,levelWind(w,{wind:cfg.upperWind ?? w.wind,windSpeed:cfg.upperSpeed ?? w.windSpeed},k));
  }
  w.actualTemp = actualTemp;
  const cloud = clamp((s.alt-w.base+80)/160,0,1)*clamp((w.base+w.thickness-s.alt)/240,0,1);
  const shear = Math.exp(-agl/470);
  w.gust *= .22+.78*shear;
  w.turbulence = clamp(w.turbulence*(.24+.76*shear+cloud*.82) + w.storm*cloud*.12,0,1);
  const moisture = Math.max(cloud*w.cover, s.alt<w.base ? Math.min(w.precip/4,1) : 0);
  w.icing = moisture * clamp((2-actualTemp)/6,0,1)*clamp((actualTemp+25)/12,0,1);
  w.snow = clamp((2-actualTemp)/3,0,1);
  const phase=report?.snowFraction;
  if(Number.isFinite(phase)) w.snow=mix(phase,w.snow,clamp(agl/700,0,1));
  w.surfacePhase=phase??clamp((2-w.temp+.0065*ground)/3,0,1);
  w.surfaceSnow = w.surfacePhase * clamp(w.precip*2,0,1);
  return w;
}

export class Weather {
  constructor(request = fetchWeather, nodes = request===fetchWeather ? fetchNodes : null) {
    this.request = request;
    this.sky = new SkyMap(nodes);
    this.reset();
  }
  reset() {
    this.cancel();
    this.sky.settle();
    this.station=this.local=null;
    this.layers=[];
    this.seen=false;
    this.stationNext=0;
    this.region = new RegionalWeather();
    this.background = this.current = this.report = this.location = null;
    this.time = 0;
    this.wetness = null;
    this.next = 0;
    this.status = '';
    this.failed = false;
  }
  // Finish any fade at once, for a cut such as the start of a flight.
  settle() {
    this.layers = this.layers.slice(-1);
    this.sky.settle();
  }
  // Each report and station observation is a layer over the one before it. Both
  // are sampled where the aircraft is now, so climbing or turning is never delayed.
  sampleLive(cfg,s,ground) {
    const top = this.layers.at(-1);
    if (!top || top.report!==this.report || top.station!==this.station) {
      this.layers.push({report:this.report,station:this.station,at:this.time,
        fade:!top ? 0 : this.seen ? FADE : ARRIVAL});
      this.seen ||= !!this.report;
    }
    const weight = l => l.fade ? ease((this.time-l.at)/l.fade) : 1;
    while (this.layers.length>1 && weight(this.layers[1])===1) this.layers.shift();
    const calm = {...cfg,...presets.scattered,wind:90,midCover:.14,highCover:.12};
    const parts = this.layers.map((l,i) => {
      const away = l.station ? distance(s,l.station) : Infinity;
      const local = blendStation(localReport(l.report,s),l.station,away);
      const sample = sampleWeather(calm,local,s,ground,this.time);
      sample.freezing = local?.freezing ?? clamp(sample.temp/.0065,0,16000);
      return {local,sample,k:i ? weight(l) : 1};
    });
    this.local = parts.at(-1).local;
    const target = parts.reduce((w,p) => w ? blendSamples(w,p.sample,p.k) : p.sample,null);
    target.morph = this.layers.at(-1).fade || MORPH;
    // Distant showers fade with the rest of the data.
    const model = parts.length<2 ? this.local : {
      hasShowers: parts.some(p=>p.local?.hasShowers),
      showers: (east,south) => parts.reduce((sum,{local,sample,k}) => {
        const cell = local?.showers?.(east,south) ??
          {rain:sample.precip,storm:sample.storm,base:sample.base,depth:sample.thickness};
        if (!sum) return cell;
        for (const key in cell) cell[key] = mix(sum[key],cell[key],k);
        return cell;
      },null),
    };
    return {target,model};
  }
  // Fronts over the map, from the same law that sampleWeather applies at the aircraft.
  frontAt(cfg,lat,lon,o) {
    const w = this.frontal ??= {};
    for (const key of fields) w[key] = cfg[key];
    w.wind = cfg.wind;
    front(w,{lat,lon},this.time);
    o.cover = w.cover;
    o.base = w.base+this.floor;
    o.thickness = w.thickness;
    o.midCover = cfg.midCover ?? middleCover('dynamic');
    o.highCover = cfg.highCover ?? .12;
    o.precip = w.precip;
    o.storm = .8*clamp(w.precip/8,0,1);
  }
  cancel() {
    this.sky.cancel();
    this.stationController?.abort();
    this.stationController=null;
    this.controller?.abort();
    this.controller = null;
  }
  async pollStation(pos,nav,now) {
    if(!nav || this.stationController || now<this.stationNext || this.metarSupport===false) return;
    this.stationNext=now+30000;
    const controller=this.stationController=new AbortController();
    const timer=setTimeout(()=>controller.abort(),18000);
    try {
      if(this.metarSupport==null) {
        const response=await fetch(import.meta.url,{method:'HEAD',signal:controller.signal});
        this.metarSupport=response.headers.get('X-Altitude-Metar')==='1';
        if(!this.metarSupport) return;
      }
      const nearby=nav.nearest(pos,'c172',16).find(({airport,distance})=>
        distance<32000 && airport.size>0 && /^[A-Z]{4}$/.test(airport.code));
      if(!nearby) return;
      const a=nearby.airport, end=a.ends[0];
      if(this.station?.code===a.code && now-this.station.received<300000) return;
      const metar=await fetchMetar(a.code,controller.signal);
      this.stationError=null;
      if(this.stationController===controller) this.station={...metar,lat:end.lat,lon:end.lon,
        elevation:end.published??end.elev,received:Date.now()};
    } catch (error) {
      this.stationError=error.message;
      // Airport observations are optional. Keep a fresh nearby observation.
      if(this.stationController===controller) this.stationNext=now+120000;
    } finally {
      clearTimeout(timer);
      if(this.stationController===controller) this.stationController=null;
    }
  }
  poll(pos, now) {
    if (this.controller || now < this.next) return;
    if (this.location && distance(pos,this.location)<25 && now-this.received<600000 && !this.failed) return;
    const point = {lat:pos.lat,lon:pos.lon};
    const controller = this.controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),12000);
    this.status = this.report ? 'Updating' : 'Connecting';
    this.request(point.lat,point.lon,controller.signal).then(data=>{
      if (this.controller!==controller) return;
      this.report = data;
      this.location = point;
      this.received = Date.now();
      this.next = this.received+60000;
      this.failed = false;
      this.status = 'Live';
    }).catch(()=>{
      if (this.controller!==controller) return;
      this.failed = true;
      this.next = Date.now()+60000;
      this.status = this.report ? 'Last report' : 'Offline · scattered';
    }).finally(()=>{
      clearTimeout(timer);
      if (this.controller===controller) this.controller=null;
    });
  }
  update(cfg,s,ground,dt,world,nav) {
    const now = Date.now();
    this.time += dt;
    const live = cfg.weather==='live';
    if (live) {
      if (!this.status) this.status = this.report ? (this.failed ? 'Last report' : 'Live') : 'Offline · scattered';
      if (this.report && (distance(s,this.location)>120 || now-this.received>1800000)) {
        this.report = this.location = null;
        this.status = 'Offline · scattered';
      }
      this.poll(s,now);
      this.pollStation(s,nav,now);
      if(this.station && now-this.station.observed*1000>5400000) this.station=null;
      this.sky.poll(s,now);
    } else {
      this.cancel();
      this.status = '';
      this.layers = [];
      this.local = null;
    }
    this.stationDistance=live && this.station ? distance(s,this.station) : Infinity;
    const {target,model} = live ? this.sampleLive(cfg,s,ground) :
      {target:sampleWeather(cfg,null,s,ground,this.time),model:null};
    const k = 1-Math.exp(-dt/4);
    this.floor = this.background ? mix(this.floor,ground,k) : ground;
    // The menu shows one uniform sky. A flight has a map, where each place has its own.
    const mode = world===null ? null : live || cfg.weather==='dynamic' ? cfg.weather : null;
    this.sky.observe(live ? this.station : null);
    const mapped = world!==null && this.sky.update(mode,s,this.time,dt,target,(lat,lon,o)=>this.frontAt(cfg,lat,lon,o));
    const here = mapped ? this.sky.at(s) : null;
    if (here && this.sky.mode==='live')
      for (const key of ['cover','base','thickness','midCover','highCover','precip','storm']) target[key] = mix(target[key],here[key],this.sky.mix);
    const bg = this.background ??= {...target};
    bg.kind = target.kind;
    for (const key of blended) {
      bg[key] = Math.abs(bg[key]-target[key]) < .0001 ? target[key] : mix(bg[key],target[key],k);
    }
    bg.wind = bearing(bg.wind,target.wind,k);
    bg.surfaceWind = bearing(bg.surfaceWind,target.surfaceWind,k);
    bg.steerWind = bearing(bg.steerWind,target.steerWind,k);
    const sky = mapped ? this.sky.view(s,here) : null;
    const w = this.current = this.region.sample(bg,cfg,s,ground,this.time,world,sky?.mix===1 ? sky : model);
    if (sky) w.sky = sky;
    w.morph=target.morph ?? MORPH;
    w.optics=cfg.optics??1;
    w.freezing=target.freezing??clamp(w.temp/.0065,0,16000);
    const wet = clamp(w.precip/2,0,1);
    this.wetness ??= wet;
    this.wetness = mix(this.wetness,wet,1-Math.exp(-dt/(wet>this.wetness ? 14 : 210)));
    w.wetness = this.wetness;
    w.weather = w.storm>.45 ? 'storm' : w.visibility<1.6 ? 'fog' :
      w.cover>.7 ? 'overcast' : w.cover>.03 ? 'scattered' : 'clear';
    return w;
  }
}
