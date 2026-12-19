import { stormCover, stormDepth } from './sky-map.js';

const rad = Math.PI/180, metre = 6371000*rad;
const clamp = (x,a=0,b=1) => Math.max(a,Math.min(b,x));
const wrap = d => ((d+180)%360+360)%360-180;
const scale = lat => metre*Math.max(.001,Math.cos(lat*rad));
function random(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5)|0;
    let t = Math.imul(seed ^ seed>>>15,1|seed);
    t ^= t + Math.imul(t ^ t>>>7,61|t);
    return ((t ^ t>>>14)>>>0)/4294967296;
  };
}

// Rows have a whole number of longitude bins, so the same anchors are
// recovered on both sides of the dateline. Rebuild only beyond the margin.
function anchors(s) {
  const list = [], row = Math.floor((s.lat+90)*4);
  for(let j=Math.max(0,row-9);j<=Math.min(719,row+9);j++) {
    const lat = (j+.5)/4-90;
    const count = Math.max(1,Math.round(360*scale(lat)/28000));
    const col = Math.floor((s.lon+180)*count/360);
    const span = Math.ceil(240000*count/(360*scale(s.lat)))+1;
    for(let n=0;n<Math.min(count,2*span+1);n++) {
      const i = ((col-span+n)%count+count)%count;
      const id = j*2048+i, rand = random(id);
      if(rand()<.32) continue;
      list.push({id,lat:lat+(rand()-.5)*.21,lon:(i+.1+.8*rand())*360/count-180,
        phase:rand(),radius:4900+rand()*6900,power:.48+.52*rand(),height:.75+.55*rand()});
    }
  }
  return list;
}

export class RegionalWeather {
  sample(bg,cfg,s,ground,time,world,model) {
    const w={...bg,cells:[],flowEast:0,flowNorth:0,updraft:0,shearRisk:0,cellCover:0};
    const agl=Math.max(0,s.alt-ground), dx=scale(s.lat);
    const dynamic=cfg.weather==='dynamic', tower=cfg.weather==='tower';
    const front=dynamic ? clamp(bg.precip/8) : 0; // storms stand along the fronts
    const intensity=dynamic ? .8*front : tower ? .28 : bg.storm;
    const rain=dynamic ? 22*front : tower ? 5 : bg.precip;
    const direction=bg.surfaceWind*rad, speed=bg.surfaceSpeed*.51444;
    const east=-Math.sin(direction)*speed, north=-Math.cos(direction)*speed;
    const heading=(s.heading||0)*rad;
    if(this.mode!==cfg.weather) {
      this.mode=cfg.weather;
      this.origin={lat:s.lat,lon:s.lon,time,heading};
      this.driftEast=this.driftNorth=0;
      this.clock=time;
      this.history=[];
    }
    // Integrate changes in steering wind. Multiplying a new wind by the
    // entire age of a storm would teleport it on a live report refresh.
    const elapsed=time-this.clock;
    this.clock=time;
    this.driftEast+=east*elapsed;
    this.driftNorth+=north*elapsed;
    // Retain one lifecycle of wind displacement at five-second intervals.
    // A cell starts half a cycle upwind of its anchor. Integrating since
    // birth also recovers its position when flying back into the region.
    const history=this.history;
    if(!history.length || time-history.at(-1).time>=5) {
      history.push({time,east,north,x:this.driftEast,z:-this.driftNorth});
      while(history.length>2 && history[1].time<time-2400) history.shift();
    }
    const stormShare=clamp(intensity*2);
    w.cover*=stormCover(intensity);
    w.thickness=stormDepth(bg.thickness,intensity);
    w.midBase=Math.max(w.midBase,w.cover>.001 ? w.base+w.thickness+150 : 0);
    w.rainTop=w.base+w.thickness;
    w.storm=0;
    w.precip=cfg.weather==='live' ? bg.precip : bg.precip*(1-stormShare)*.66;
    w.backgroundRain=w.precip;
    w.turbulence*=1-.74*stormShare;
    if(rain>.01 || intensity>.01 || model?.hasShowers) {
      if(!this.center || Math.hypot((s.lat-this.center.lat)*metre,wrap(s.lon-this.center.lon)*dx)>12000) {
        this.center={lat:s.lat,lon:s.lon};
        this.list=anchors(s);
      }
      const add=(a,age,life)=>{
        const starter=a.id===-1;
        let x=wrap(a.lon-s.lon)*dx+this.driftEast, z=(s.lat-a.lat)*metre-this.driftNorth;
        if(!starter) {
          const birth=time-age-1200;
          let lo=0,hi=history.length;
          while(hi-lo>1) {
            const mid=(lo+hi)>>1;
            if(history[mid].time<=birth) lo=mid;
            else hi=mid;
          }
          const wind=history[lo], offset=birth-wind.time+1200;
          x-=wind.x+wind.east*offset;
          z-=wind.z-wind.north*offset;
        }
        const distance=Math.hypot(x,z);
        if(distance>174000 || life<.002) return;
        const remote=model?.showers?.(x,z);
        const blend=remote ? clamp((distance-3000)/15000) : 0;
        const cellRain=rain+blend*((remote?.rain??rain)-rain);
        const charge=intensity+blend*((remote?.storm??intensity)-intensity);
        // Towers swell from nothing as showers set in, instead of popping up whole.
        const grown=clamp(Math.max(cellRain/.5,charge/.1));
        if(grown<.02) return;
        const power=a.power*life, radius=a.radius*Math.sqrt(life*grown);
        const base=bg.base+blend*((remote?.base??bg.base)-bg.base);
        const depth=bg.thickness+blend*((remote?.depth??bg.thickness)-bg.thickness);
        const top=base+Math.max(depth,charge*9100)*a.height*(.48+.52*life)*(.3+.7*grown);
        const cell={id:a.id,x,z,radius,ground,base,top,rain:cellRain*power*1.65,storm:charge*power,distance};
        w.cells.push(cell);
        const r=distance/radius, core=clamp(1-r*r)**2;
        if(core>0) {
          w.rainTop=Math.max(w.rainTop,top);
          w.precip=cfg.weather==='live' ? Math.max(w.precip,cell.rain*core) : w.precip+cell.rain*core;
          w.storm=Math.max(w.storm,cell.storm*core);
          w.cellCover=Math.max(w.cellCover,clamp(core*3)*clamp((s.alt-base)/120)*clamp((top-s.alt)/200));
        }
        if(cell.storm<.01 || r>2) return;
        const outflow=cell.storm*16*Math.exp(-agl/520)*Math.exp(-((r-.56)**2)/.1);
        w.flowEast-=outflow*x/Math.max(1,distance);
        w.flowNorth+=outflow*z/Math.max(1,distance);
        const column=cell.storm*clamp((top-s.alt)/700);
        w.updraft+=column*(8*Math.exp(-((r-.68)**2)/.046)-10*core);
        w.turbulence+=column*clamp(1.3-r)*.72;
        const along=x*Math.sin(heading)-z*Math.cos(heading);
        const cross=Math.abs(x*Math.cos(heading)+z*Math.sin(heading));
        if(along>0 && along<radius+4200 && agl<760)
          w.shearRisk=Math.max(w.shearRisk,cell.storm*clamp(1.35-cross/radius*1.8)*clamp((radius+4200-along)/1800));
      };
      for(const a of this.list) {
        const phase=(time/2400+a.phase)%1;
        add(a,(phase-.5)*2400,Math.sin(Math.PI*phase)**2);
      }
      // A demonstration cell at the initial departure, never re-centred in flight.
      const o=this.origin, age=time-o.time;
      if(!dynamic && cfg.weather!=='live' && (cfg.precip>0 || tower || cfg.storm>0) && age<1800)
        add({id:-1,lat:o.lat+3300*Math.cos(o.heading)/metre,lon:o.lon+3300*Math.sin(o.heading)/scale(o.lat),
          radius:7600,power:1,height:1.1},age,Math.cos(age*Math.PI/3600)**2);
      w.cells.sort((a,b)=>a.distance-b.distance);
      if(cfg.weather!=='live') w.visibility*=1+stormShare*3*(1-clamp(w.precip/14));
    }
    const mid=clamp((s.alt-w.midBase)/100)*clamp((w.midBase+w.midDepth-s.alt)/140)*w.midCover;
    const low=clamp((s.alt-w.base)/100)*clamp((w.base+w.thickness-s.alt)/140)*w.cover;
    w.cloudMoisture=Math.max(mid,low,w.cellCover);
    const moisture=Math.max(w.cloudMoisture,s.alt<w.rainTop ? clamp(w.precip/4) : 0);
    w.icing=moisture*clamp((2-w.actualTemp)/6)*clamp((w.actualTemp+25)/12);
    w.surfaceSnow=(w.surfacePhase??clamp((2-w.temp+.0065*ground)/3))*clamp(w.precip*2);
    const hour=cfg.hour===-1 ? Date.now()/3600000%24+s.lon/15 : cfg.hour??12;
    const sun=clamp(Math.sin((hour-6)*Math.PI/12));
    const thermal=Math.sin(12500*Math.sin(s.lon*rad)*Math.cos(s.lat*rad)-time/95)*Math.cos(15400*s.lat*rad+time/133);
    w.updraft+=sun*(1-w.cover)*clamp(1-agl/2600)*(3.6*clamp(thermal-.35)-.24);
    if(world && (this.ridgeTime==null || time-this.ridgeTime>.4)) {
      this.ridgeTime=time;
      const upwind=world.ground(s.lat-north*55/metre,wrap(s.lon-east*55/dx));
      this.lift=clamp((ground-upwind)/55,-4,4)*clamp(speed/5);
      // Behind a ridge the air tumbles and sinks, up to a little above its crest
      // and for about ten times its height downwind.
      this.lee=this.crest=0;
      if(speed>4) for(const d of [300,800,1500]) {
        const top=world.ground(s.lat-north/speed*d/metre,wrap(s.lon-east/speed*d/dx)), steep=clamp(((top-ground)/d-.07)/.2);
        if(steep>this.lee) { this.lee=steep; this.crest=top; }
      }
      this.lee*=clamp(speed/14);
    }
    const crest=this.crest||0, lee=(this.lee||0)*Math.exp(-Math.max(0,s.alt-crest)/(40+.4*Math.max(0,crest-ground)));
    w.updraft=clamp((w.updraft+(this.lift||0)*Math.exp(-agl/950)-3.5*lee)*clamp(agl/65),-14,12);
    w.turbulence=clamp(w.turbulence+.045*Math.abs(w.updraft)+mid*.08+.4*lee+
      .22*clamp((w.windSpeed-65)/65)*Math.exp(-(((s.alt-10000)/2200)**2)));
    return w;
  }
}
