const API = 'https://api.open-meteo.com/v1/forecast';
const KNOTS = 1.943844492;
const finite = (x) => typeof x === 'number' && Number.isFinite(x);

/** Fetch current Open-Meteo model weather at a geographic position. */
export async function fetchWeather(lat, lon, signal) {
  if (!finite(lat) || lat < -90 || lat > 90 || !finite(lon) || lon < -180 || lon > 180)
    throw new TypeError('Invalid weather coordinates');
  const currentFields = ['dew_point_2m','snowfall','cloud_cover_low','cloud_cover_mid','cloud_cover_high','wind_speed_10m','wind_direction_10m','wind_gusts_10m','temperature_2m','pressure_msl','relative_humidity_2m','visibility','precipitation','cloud_cover','weather_code'];
  const layers = [[1000,110],[925,760],[850,1457],[700,3012],[500,5574],[400,7185],[300,9164],[250,10363],[200,11784],[150,13608]];
  const hourlyFields = layers.flatMap(([p]) => ['wind_speed','wind_direction','temperature','geopotential_height','relative_humidity'].map(k => k+'_'+p+'hPa'));
  hourlyFields.push('freezing_level_height');
  const spacing=48000, dy=spacing/111195, dx=dy/Math.max(.04,Math.cos(lat*Math.PI/180));
  const points=[[0,0],[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];
  const latitudes=points.map(([,z])=>Math.max(-90,Math.min(90,lat-z*dy)).toFixed(5));
  const longitudes=points.map(([x])=>(((lon+x*dx+540)%360)-180).toFixed(5));
  const url = new URL(API);
  url.search = new URLSearchParams({latitude:latitudes.join(','),longitude:longitudes.join(','),current:currentFields.join(','),hourly:hourlyFields.join(','),wind_speed_unit:'ms',timezone:'UTC',forecast_hours:'2',past_hours:'1'}).toString();
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Open-Meteo request failed (${response.status})`);
  const data = await response.json();
  if(!Array.isArray(data)) return parseReport(data,layers);
  const center=parseReport(data[0],layers);
  const grid=Array(9).fill(null);
  for(const [i,[x,z]] of points.entries()) {
    try {
      const node=i===0 ? center : parseReport(data[i],layers);
      if(Math.abs(node.observed-center.observed)<=1800) grid[4+x+3*z]=node;
    } catch { /* An absent neighbour must not invalidate the central report. */ }
  }
  return {...center,grid,lat,lon,spacing};
}

/** Current cloud and rain at many points, for the weather map. Order is kept; a bad point is null. */
export async function fetchNodes(points, signal) {
  const url = new URL(API);
  url.search = new URLSearchParams({latitude:points.map(p=>p.lat.toFixed(3)).join(','),longitude:points.map(p=>p.lon.toFixed(3)).join(','),
    current:'temperature_2m,dew_point_2m,relative_humidity_2m,pressure_msl,wind_speed_10m,wind_direction_10m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,weather_code',
    wind_speed_unit:'ms',timezone:'UTC'}).toString();
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Open-Meteo request failed (${response.status})`);
  const data = await response.json(), list = Array.isArray(data) ? data : [data];
  return points.map((_,i)=>{
    try { return parseReport(list[i],[]); } catch { return null; }
  });
}

function parseReport(data,layers) {
  const c=data?.current;
  if (!c || typeof c.time !== 'string' ||
      ![c.temperature_2m,c.pressure_msl,c.wind_speed_10m,c.wind_direction_10m,c.cloud_cover].every(finite) ||
      c.pressure_msl < 800 || c.pressure_msl > 1100 || c.wind_speed_10m < 0)
    throw new Error('Invalid Open-Meteo current weather payload');
  const number = (v, fallback=0) => finite(v) ? v : fallback;
  const direction = (v) => ((number(v) % 360) + 360) % 360;
  const windSpeed = Math.max(0, number(c.wind_speed_10m) * KNOTS);
  const gust = Math.max(0, number(c.wind_gusts_10m) * KNOTS - windSpeed);
  const cover = Math.max(0, Math.min(1, number(c.cloud_cover) / 100));
  const humidity = Math.max(0, Math.min(100, number(c.relative_humidity_2m,65)));
  const interval = c.interval > 0 ? c.interval : 900;
  const precip = Math.max(0, number(c.precipitation)) * 3600 / interval;
  const storm = number(c.weather_code) >= 95 ? 1 : 0;
  const levels = [];
  const h = data.hourly, idx = Array.isArray(h?.time) ? h.time.indexOf(c.time.slice(0,13)+':00') : -1;
  const fractionHour=Number(c.time.slice(14,16))/60 || 0;
  const hourly=(key,fallback=null,angular=false)=>{
    const a=h?.[key]?.[idx], b=h?.[key]?.[idx+1];
    if(idx<0 || !finite(a)) return fallback;
    if(!finite(b)) return a;
    return a+fractionHour*(angular ? (b-a+540)%360-180 : b-a);
  };
  if (idx >= 0) for (const [p, alt] of layers) {
    const key='_'+p+'hPa';
    const speed=hourly('wind_speed'+key), dir=hourly('wind_direction'+key,null,true), temp=hourly('temperature'+key);
    if ([speed,dir,temp].every(finite)) levels.push({p,alt:hourly('geopotential_height'+key,alt),wind:direction(dir),
      windSpeed:Math.max(0,speed*KNOTS),temp,humidity:hourly('relative_humidity'+key,humidity)});
  }
  const observed = Date.parse(c.time + 'Z');
  if (!Number.isFinite(observed)) throw new Error('Invalid Open-Meteo observation time');
  const elevation = number(data.elevation);
  const fog = [45,48].includes(c.weather_code);
  const fraction = key => Math.min(1,Math.max(0,number(c[key],hourly(key,0))/100));
  const highCover = fraction('cloud_cover_high');
  const low = fraction('cloud_cover_low'), mid = fraction('cloud_cover_mid');
  const main = highCover > .05 && !precip && !storm ? Math.min(cover,Math.max(low,mid,cover-highCover)) : cover;
  const kind = storm ? 5 : fog ? 1 : precip ? 6 : low<.03 && mid>.15 ? 3 : main<.03 && highCover>.03 ? 7 :
    humidity>90 && main>.8 ? 1 : main>.5 ? 2 : 0;
  const dew=number(c.dew_point_2m,c.temperature_2m-(100-humidity)/5);
  const base = elevation + (fog ? 30 : kind===3 ? 3400 : Math.max(80,(c.temperature_2m-dew)*125));
  return {
    wind: direction(c.wind_direction_10m), windSpeed, gust,
    temp: c.temperature_2m + elevation*.0065, pressure:c.pressure_msl, humidity,
    visibility: Math.max(.1,number(c.visibility,fog ? 500 : 30000)/1000),
    precip, cover: fog ? Math.max(.65,main) : (low || main), base, highCover, kind,
    midCover:kind===3 ? 0 : mid, midBase:elevation+4000,
    thickness: fog ? 420 : 650 + 1800*cover + 2800*storm, storm,
    turbulence: Math.min(1,.02+storm*.4+gust*.012),
    dew, freezing:hourly('freezing_level_height'),elevation,
    snowFraction:precip>0 && finite(c.snowfall) ? Math.min(1,Math.max(0,c.snowfall/.7/c.precipitation)) : null,
    observed:observed/1000, levels:levels.sort((a,b)=>a.alt-b.alt)
  };
}

const unit = v=>Math.max(0,Math.min(1,v));
const rad=Math.PI/180;
const lerp=(a,b,t)=>a+(b-a)*t;
const numeric=['windSpeed','gust','temp','pressure','humidity','visibility','precip','storm','cover','base','midBase','midCover','highCover','thickness','turbulence','dew','freezing','snowFraction','elevation'];
function interpolate(nodes,weights,keys) {
  const out={...nodes[weights.indexOf(Math.max(...weights))]};
  for(const key of keys) {
    let value=0,total=0;
    for(let i=0;i<4;i++) if(finite(nodes[i][key])) {
      value+=weights[i]*nodes[i][key];
      total+=weights[i];
    }
    if(total) out[key]=value/total;
  }
  let east=0,north=0;
  for(let i=0;i<4;i++){
    const v=nodes[i].windSpeed*weights[i];
    east+=v*Math.sin(nodes[i].wind*rad);
    north+=v*Math.cos(nodes[i].wind*rad);
  }
  out.windSpeed=Math.hypot(east,north);
  out.wind=(Math.atan2(east,north)/rad+360)%360;
  return out;
}

// The same bilinear field drives aircraft conditions and remote convective cells.
export function localReport(report,s) {
  if(!report?.grid) return report;
  const {grid,lat,lon,spacing}=report;
  const x=((s.lon-lon+540)%360-180)*111195*Math.max(.04,Math.cos(lat*rad))/spacing;
  const z=(lat-s.lat)*111195/spacing;
  const patch=(u,v)=>{
    const i=u<0?0:1, j=v<0?0:1, k=i+j*3;
    const a=unit(u+1-i), b=unit(v+1-j);
    const nodes=[k,k+1,k+3,k+4].map(n=>grid[n]??grid[4]);
    return {nodes,weights:[(1-a)*(1-b),a*(1-b),(1-a)*b,a*b]};
  };
  const {nodes,weights}=patch(x,z);
  const local=interpolate(nodes,weights,numeric);
  local.levels=report.levels.map(level=>interpolate(
    nodes.map(n=>n.levels.find(l=>l.p===level.p)??level),weights,['alt','temp','humidity']));
  local.hasShowers=grid.some(n=>n && (n.precip>.01 || n.storm>.01));
  local.showers=(east,south)=>{
    const u=x+east/spacing,v=z+south/spacing;
    const {nodes,weights}=patch(u,v);
    let rain=0,storm=0,base=0,depth=0;
    for(let i=0;i<4;i++){
      rain+=weights[i]*nodes[i].precip;
      storm+=weights[i]*nodes[i].storm;
      base+=weights[i]*nodes[i].base;
      depth+=weights[i]*nodes[i].thickness;
    }
    const fade=unit(2-Math.max(Math.abs(u),Math.abs(v)));
    return {rain:rain*fade,storm:storm*fade,base,depth};
  };
  return local;
}

// Station observations only correct the lower atmosphere. Pressure-level
// winds and temperatures remain the model profile above the airport.
export function blendStation(model,station,distanceKm) {
  if(!model || !station || distanceKm>=32) return model;
  const t=unit((32-distanceKm)/24), weight=t*t*(3-2*t);
  const w={...model};
  const set=(key,value)=>{ if(finite(value)) w[key]=lerp(model[key],value,weight); };
  const elevation=station.elevation??model.elevation??0;
  if(finite(station.windSpeed)) {
    const wind=finite(station.wind)?station.wind:model.wind;
    const a=model.windSpeed*(1-weight), b=station.windSpeed*weight;
    const north=a*Math.cos(model.wind*rad)+b*Math.cos(wind*rad);
    const east=a*Math.sin(model.wind*rad)+b*Math.sin(wind*rad);
    w.wind=(Math.atan2(east,north)/rad+360)%360;
    w.windSpeed=Math.hypot(north,east);
  }
  set('gust',station.gust);
  set('pressure',station.pressure);
  if(finite(station.temp)) set('temp',station.temp+elevation*.0065);
  set('dew',station.dew);
  if(finite(station.temp)&&finite(station.dew)) {
    const vapor=t=>Math.exp(17.625*t/(243.04+t));
    set('humidity',100*unit(vapor(station.dew)/vapor(station.temp)));
  }
  if(finite(station.visibility)) set('visibility',station.visibility>=10 ? Math.max(model.visibility,station.visibility) : station.visibility);
  const [first,second]=station.layers??[];
  if(first) {
    set('cover',first.cover);
    set('base',elevation+first.base);
    if(second) {
      set('thickness',Math.max(100,Math.min(model.thickness,second.base-first.base-150)));
      set('midBase',elevation+second.base);
      set('midCover',second.cover);
    }
  } else if(station.clear) set('cover',0);
  if(station.storm) set('storm',1);
  if(station.precip) set('precip',Math.max(.6,model.precip));
  return w;
}
