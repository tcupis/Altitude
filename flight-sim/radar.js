const rad = Math.PI/180;
const colours = ['#36dc6a','#ffdc30','#f83e42','#ee54ff'];

export function returns(cell, alt, hdg, tilt, gain) {
  const {x,z,top,radius,rain}=cell;
  const forward=x*Math.sin(hdg)-z*Math.cos(hdg);
  if(forward+radius<=0 || rain<=0) return;
  const right=x*Math.cos(hdg)+z*Math.sin(hdg);
  const d=Math.hypot(x,z);
  // A finite-width beam can intercept precipitation all the way to the surface.
  const beam=alt+d*Math.tan(tilt)+d*d/(2*6371000);
  const width=80+d*.032;
  const overlap=Math.max(0,Math.min(1,(top+width-beam)/width,(beam+width-(cell.ground??0))/width));
  const peak=rain*gain*overlap;
  if(peak<.5) return;
  return {forward,right,peak};
}

// The echoes alone, ahead of an aircraft at the origin, out to `radius` pixels.
export function drawReturns(ctx,s,radius) {
  const r=s.wxRadar, hdg=s.heading*rad, range=r.range*1852, scale=radius/range;
  // Broad stratiform precipitation appears as a weaker background return.
  // Sample the beam along its range so tilting below the ground cuts it off.
  if(r.rainAt) {
    // The weather map knows the rain in every direction: draw it in sectors.
    const sector=5*rad, bin=radius/30;
    ctx.lineWidth=bin+.6;
    ctx.globalAlpha=.36;
    for(let k=0;k<30;k++) {
      const px=(k+.5)*bin, d=px/scale;
      let from=0, last=null;
      const stroke=to=>{
        if(!last) return;
        ctx.strokeStyle=last;
        ctx.beginPath();ctx.arc(0,0,px,Math.PI+from*sector,Math.PI+to*sector);ctx.stroke();
      };
      for(let i=0;i<36;i++) {
        const a=hdg-Math.PI/2+(i+.5)*sector;
        const rain=r.rainAt(Math.sin(a)*d,-Math.cos(a)*d);
        const hit=rain*r.gain>=.5 && returns({x:0,z:-d,radius:1,top:r.top,ground:r.ground,rain},s.alt,0,r.tilt*rad,r.gain);
        const colour=hit ? colours[hit.peak>=40?3:hit.peak>=20?2:hit.peak>=8?1:0] : null;
        if(colour!==last) { stroke(i); from=i; last=colour; }
      }
      stroke(36);
    }
    ctx.globalAlpha=1;
    ctx.lineWidth=1;
  } else if(r.backgroundRain*r.gain>=.5) {
    ctx.lineWidth=2.2;
    for(let px=1;px<radius;px+=2) {
      const sample=returns({x:0,z:-px/scale,radius:1,top:r.top,ground:r.ground,rain:r.backgroundRain},s.alt,0,r.tilt*rad,r.gain);
      if(!sample) continue;
      ctx.globalAlpha=.36;
      ctx.strokeStyle=colours[sample.peak>=40?3:sample.peak>=20?2:sample.peak>=8?1:0];
      ctx.beginPath();ctx.arc(0,0,px,Math.PI,2*Math.PI);ctx.stroke();
    }
    ctx.globalAlpha=1;
    ctx.lineWidth=1;
  }
  const hits=[];
  for(const cell of r.cells) {
    if(cell.distance-cell.radius>range) continue;
    const hit=returns(cell,s.alt,hdg,r.tilt*rad,r.gain);
    if(hit) hits.push({...hit,radius:cell.radius,storm:cell.storm});
  }
  // Invert the regional profile rain(r) = peak * (1-r^2)^2.
  for(const [i,threshold] of [.5,8,20,40].entries()) {
    ctx.fillStyle=colours[i];
    for(const hit of hits) {
      const cutoff=i===3 && hit.storm>.8 ? 26 : threshold;
      if(hit.peak<=cutoff) continue;
      const size=scale*hit.radius*Math.sqrt(1-Math.sqrt(cutoff/hit.peak));
      ctx.beginPath();
      ctx.arc(hit.right*scale,-hit.forward*scale,size,0,Math.PI*2);
      ctx.fill();
    }
  }
}

export function drawRadar(canvas,s) {
  const ctx=canvas.getContext('2d'), r=s.wxRadar;
  const h=Math.min(440,canvas.height), w=canvas.width;
  ctx.save();
  ctx.fillStyle='#020806';
  ctx.fillRect(0,0,w,h);
  ctx.font='bold 16px monospace';
  ctx.fillStyle='#a6dfcf';
  ctx.textAlign='left';
  ctx.fillText('WX RADAR',16,26);
  if(!r?.enabled || !s.electrical || !s.avionics || s.failures?.avionics) {
    ctx.fillText(!r?.enabled?'OFF':'AVIONICS OFFLINE',16,58);
    ctx.restore();
    return;
  }
  ctx.textAlign='right';
  ctx.fillText(r.range+' NM   TILT '+r.tilt.toFixed(1)+'\u00b0   GAIN '+r.gain.toFixed(1),w-16,26);
  const cx=w/2,cy=h-98,radius=Math.min(w*.47,cy-68);
  ctx.save();
  ctx.translate(cx,cy);
  ctx.beginPath();
  ctx.arc(0,0,radius,Math.PI,2*Math.PI);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle='#081a19';
  ctx.fillRect(-cx,-cy,w,cy);
  drawReturns(ctx,s,radius);
  ctx.strokeStyle='rgba(178,233,223,.52)';
  ctx.setLineDash([4,5]);
  for(const f of [.25,.5,.75,1]) {
    ctx.beginPath();ctx.arc(0,0,radius*f,Math.PI,2*Math.PI);ctx.stroke();
  }
  for(let a=-60;a<=60;a+=30) {
    ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(radius*Math.sin(a*rad),-radius*Math.cos(a*rad));ctx.stroke();
  }
  ctx.restore();
  ctx.textAlign='center';
  ctx.fillText('HDG '+String(Math.round(s.heading+360)%360).padStart(3,'0'),cx,cy-radius-10);
  ctx.fillText('^',cx,cy+11);
  ctx.fillText(r.range/2+' NM',cx-radius/2,cy+20);
  if(s.windShear) {
    ctx.fillStyle='#ff5555';ctx.fillText('WINDSHEAR AHEAD',cx,h-48);
  }
  ctx.font='14px monospace';
  ctx.textAlign='left';
  ['LIGHT','MOD','HEAVY','INTENSE'].forEach((label,i)=>{
    ctx.fillStyle=colours[i];ctx.fillRect(20+i*121,h-28,12,12);
    ctx.fillStyle='#c8ded8';ctx.fillText(label,39+i*121,h-17);
  });
  ctx.restore();
}
