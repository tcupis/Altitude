import * as THREE from 'three';
import { terrainUniforms } from './terrain-material.js';
import { FAR_SHADOW } from './shadows.js';

// Runway, taxiway and turf surfaces drawn from metre coordinates in the shader,
// so paint edges, joints and grain stay sharp at any distance.
const COMMON = `
uniform sampler2D detailMap; uniform float uWetness, uSnow, uNight;
varying vec2 vMetre;
float line(float d,float half0){float w=max(fwidth(d),.002);return 1.-smoothstep(half0-w*.5,half0+w*.5,abs(d));}
float bar(vec2 p,vec2 lo,vec2 hi,vec2 w){
 vec2 a=smoothstep(lo-w*.5,lo+w*.5,p)*(1.-smoothstep(hi-w*.5,hi+w*.5,p));return a.x*a.y;}
// Fade a pattern of the given period out as it falls below a pixel.
float seen(float period){return 1.-smoothstep(.18,.5,max(length(dFdx(vMetre)),length(dFdy(vMetre)))/period);}
vec3 asphalt(vec2 p,vec3 base){
 vec4 fine=texture2D(detailMap,p*2.9),mid=texture2D(detailMap,p/7.3),wide=texture2D(detailMap,p/83.);
 float k=.80+.26*wide.r+.22*(mid.g-.5);
 // Aggregate: pale chippings in dark binder.
 k+=(smoothstep(.50,.72,fine.a)*.24+(fine.b-.5)*.26)*seen(.06);
 // Paving lanes and the odd repaired strip.
 float lane=abs(fract(p.y/3.75)-.5)*3.75;
 k*=1.-.16*line(lane-1.875,.035)*seen(.5);
 float repair=step(.79,texture2D(detailMap,floor(p/vec2(47.,7.5))*vec2(.137,.311)).r);
 k*=1.-.12*repair*seen(15.);
 // Small chips beside worn seams, filtered away before the seam disappears.
 k*=1.-.18*smoothstep(.64,.82,mid.a)*smoothstep(1.68,1.86,lane)*seen(.9);
 return base*k;
}
vec3 concrete(vec2 p,vec3 base){
 vec4 fine=texture2D(detailMap,p*.9),mid=texture2D(detailMap,p/6.1),wide=texture2D(detailMap,p/57.);
 vec2 slab=floor(p/7.5);
 float k=.88+.16*(texture2D(detailMap,slab*.173).g-.5)+.18*wide.b+.12*(mid.r-.5)+(fine.a-.5)*.2*seen(.15);
 vec2 d=abs(fract(p/7.5)-.5)*7.5-3.75;
 k*=1.-.45*max(line(d.x,.03),line(d.y,.03))*seen(.6);
 k*=1.-.11*smoothstep(-.25,-.02,max(d.x,d.y))*(.4+mid.a)*seen(1.5);
 // Oil and tyre stains.
 k*=1.-.22*smoothstep(.60,.76,texture2D(detailMap,p/23.).g);
 return base*k;
}
vec3 turf(vec2 p,vec3 base){
 vec4 blade=texture2D(detailMap,p*.71),tuft=texture2D(detailMap,p/3.1),mid=texture2D(detailMap,p/19.),wide=texture2D(detailMap,p/211.);
 float k=.74+.30*mid.r+.22*wide.g+((blade.a-.5)*.75+(tuft.a-.5)*.6)*seen(.25);
 // Mown strips.
 k*=1.+.045*clamp(8.*sin(p.y*.2094+.08*(mid.g-.5)),-1.,1.)*seen(8.);
 k*=1.-.16*smoothstep(.58,.82,tuft.r)*seen(.8);
 vec3 c=mix(base*vec3(1.12,1.0,.74),base*vec3(.88,1.0,.92),smoothstep(.34,.64,wide.b));
 return c*k;
}`;

const MARKS = `
// e: metres along from the nearer threshold, and across the runway (0..50).
float paint(vec2 e,float len){
 vec2 w=vec2(fwidth(vMetre.x),fwidth(vMetre.y));w=max(w,vec2(.004));
 float a=0.,m=abs(e.y-25.);
 a=max(a,bar(vec2(0.,m),vec2(-1.,22.9),vec2(1.,23.8),w));
 a=max(a,bar(e,vec2(1.,1.2),vec2(2.8,48.8),w));
 // Threshold piano keys, each side of the centreline.
 if(m>1.6&&m<22.4)a=max(a,bar(vec2(e.x,mod(m-1.8,3.4)),vec2(7.,0.),vec2(37.,1.8),w));
 // Integrate the stripe over a pixel instead of letting distant dashes alias.
 if(e.x>165.){
  float s=mod(e.x-160.,60.)-30.;
  float dash=clamp((min(s+w.x*.5,15.)-max(s-w.x*.5,-15.))/w.x,0.,1.);
  dash=mix(dash,.5,smoothstep(15.,60.,w.x));
  float stripe=clamp((min(m+w.y*.5,.45)-max(m-w.y*.5,-.45))/w.y,0.,1.);
  a=max(a,dash*stripe);
 }
 a=max(a,bar(vec2(e.x,m),vec2(400.,9.),vec2(460.,17.),w));
 for(int k=0;k<5;k++){
  float x=k==0?150.:float(k)*150.+150.,n=k==0?3.:k<3?2.:1.;
  if(abs(x-450.)<1.)continue;
  float q=m-9.;
  if(q>-.5&&q<n*3.3)a=max(a,bar(vec2(e.x,mod(q,3.3)),vec2(x,0.),vec2(x+22.5,1.8),w));
 }
 return a;
}`;

export function patch(material, key, head, colour) {
  material.customProgramCacheKey = () => `pavement-${key}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      detailMap: terrainUniforms.detailMap,
      uWetness: terrainUniforms.uWetness,
      uSnow: terrainUniforms.uSnow,
      uNight: terrainUniforms.uNight,
      ...(material.userData.uniforms || {}),
    });
    shader.vertexShader = 'varying vec2 vMetre;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vMetre = position.xz;' + (key === 'runway' ? ' vMetre = uv*runwaySize;' : ''),
    );
    if (key === 'runway') shader.vertexShader = 'uniform vec2 runwaySize;\n' + shader.vertexShader;
    shader.fragmentShader = COMMON + head + '\n' + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        // Rain leaves a thin film on paving and standing water in its dips. Turf
        // soaks it up. Far off, where the pools are too small to see, use their average.
        float dips=smoothstep(.47,.66,texture2D(detailMap,vMetre/31.).r*.6+texture2D(detailMap,vMetre/7.).g*.4);
        float pool=uWetness*(1.-soak)*mix(.3,dips,seen(9.));
        roughnessFactor=mix(roughnessFactor,mix(.62,.50,1.-soak),uWetness*(1.-.75*soak));
        roughnessFactor=mix(roughnessFactor,.17,pool);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float soak=0.;
        ${colour}
        diffuseColor.rgb*=1.-mix(.38,.2,soak)*uWetness;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.83,.87),smoothstep(.3,.8,uSnow)*(.55+.4*texture2D(detailMap,vMetre/19.).g));`)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${FAR_SHADOW}`);
  };
  return material;
}

// Painted numbers and letters only; everything else on the runway is computed.
function numerals(ids) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1024, 1024);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ids.forEach((id, i) => {
    const write = (text, x, size) => {
      ctx.save();
      ctx.translate(x, 256 + i * 512);
      ctx.rotate(Math.PI / 2);
      ctx.scale(1, 1.5);
      ctx.font = `bold ${size}px Arial`;
      ctx.fillText(text, 0, 0);
      ctx.restore();
    };
    // 80 m along by 40 m across for each end, starting 50 m in.
    // Seen on approach, the letter sits below the number.
    write(id.slice(0, 2), id[2] ? 660 : 260, 150);
    if (id[2]) write(id[2], 260, 150);
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 16;
  return t;
}

export function runwayMaterial(ids, length) {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93 });
  material.userData.uniforms = { runwaySize: { value: new THREE.Vector2(length, 50) }, numerals: { value: numerals(ids) } };
  material.defines = { ...material.defines, USE_UV: '' };
  return patch(material, 'runway', `uniform vec2 runwaySize; uniform sampler2D numerals;${MARKS}`, `
    vec2 size=runwaySize;
    float far0=step(size.x*.5,vMetre.x);
    // vMetre.y grows to one side; turn the far end round to the pilot's view.
    vec2 e=mix(vMetre,size-vMetre,far0);
    vec3 tar=asphalt(vMetre,vec3(.088,.092,.098));
    // Rubber along the wheel tracks of the touchdown zones.
    float m=abs(e.y-25.);
    float zone=smoothstep(130.,360.,e.x)*(1.-smoothstep(560.,1500.,e.x));
    float tracks=exp(-pow((m-4.6)/2.7,2.))+.45*exp(-pow(m/7.,2.));
    float streak=texture2D(detailMap,vec2(vMetre.x/410.,vMetre.y/2.3)).g*.6+texture2D(detailMap,vec2(vMetre.x/95.,vMetre.y*1.9)).a*.4;
    float rubber=clamp(zone*tracks*(.35+1.1*streak),0.,.88);
    tar=mix(tar,vec3(.020,.020,.022),rubber);
    float mark=paint(e,size.x);
    vec2 numberDx=dFdx(e)/vec2(80.,80.),numberDy=dFdy(e)/vec2(80.,80.);
    vec2 numberFootprint=abs(numberDx)+abs(numberDy);
    if(e.x>50.&&e.x<130.){
      vec2 uv=vec2((e.x-50.)/80.,(e.y-5.)/40.);
      if(uv.y>0.&&uv.y<1.){
        float ink=textureGrad(numerals,vec2(uv.x,1.-(1.-uv.y+far0)*.5),numberDx,numberDy).r;
        mark=max(mark,mix(smoothstep(.35,.65,ink),ink,smoothstep(.015,.08,max(numberFootprint.x,numberFootprint.y))));
      }
    }
    float worn=texture2D(detailMap,vMetre/2.7).a*.6+texture2D(detailMap,vMetre*1.9).b*.4;
    mark*=mix(1.,smoothstep(.22,.46,worn),.55)*(1.-rubber*.55);
    diffuseColor.rgb=mix(tar,vec3(.70,.70,.67),mark*.94);`);
}

// The aerodrome photo-plan: turf, concrete and asphalt told apart by colour.
export function aerodromeMaterial(map) {
  return patch(new THREE.MeshStandardMaterial({ map, roughness: 0.97, alphaTest: 0.3 }), 'aerodrome', '', `
    vec3 plan=diffuseColor.rgb;
    float grass=smoothstep(.01,.05,plan.g-max(plan.r,plan.b));
    float slab=smoothstep(.20,.30,plan.r)*(1.-grass);
    vec3 hard=mix(asphalt(vMetre,vec3(.100,.104,.108)),concrete(vMetre,vec3(.33,.33,.31)),slab);
    diffuseColor.rgb=mix(hard,turf(vMetre,vec3(.105,.142,.052)),grass);
    soak=grass;`);
}

// Runways built from the world database: vertex colour says what the face is.
export function stripMaterial(parameters) {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, ...parameters }), 'strip', '', `
    vec3 plain=vColor.rgb;
    float paint0=step(.6,plain.g),grass=step(plain.r*1.02+.001,plain.g)*step(plain.b*1.6,plain.g)*(1.-paint0);
    soak=paint0>.5?0.:max(grass,step(.12,plain.r));
    if(paint0>.5)diffuseColor.rgb=vec3(.70,.70,.67)*(.72+.5*texture2D(detailMap,vMetre/2.7).a);
    else if(plain.r>.12)diffuseColor.rgb=turf(vMetre.yx,vec3(.17,.16,.075));
    else if(grass>.5)diffuseColor.rgb=turf(vMetre.yx,vec3(.095,.125,.050));
    else{
      diffuseColor.rgb=asphalt(vMetre.yx,vec3(.092,.096,.102));
      float rubber=smoothstep(120.,320.,-vMetre.y)*exp(-pow((abs(vMetre.x)-3.8)/2.4,2.));
      diffuseColor.rgb*=1.-.45*rubber*texture2D(detailMap,vec2(vMetre.x/2.1,vMetre.y/330.)).g*(1.-smoothstep(500.,1200.,-vMetre.y));
    }`);
}
export function tarmacMaterial(colour) {
  return patch(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.95 }), 'tarmac', '', `
    diffuseColor.rgb=asphalt(vMetre,vec3(.125,.130,.133));`);
}
