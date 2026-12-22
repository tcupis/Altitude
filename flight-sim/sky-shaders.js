// Every shader that atmosphere.js draws with, in the order of the passes.
import { VOXEL_HEIGHT } from './cloud-columns.js';
import { MASK_FRAMES, MASK_SIZE } from './cloud-sampling.js';
import { depthGLSL } from './depth.js';
import { surfaceFx } from './surface-fx.js';
import { lensShader } from './exposure.js';
import { cubicHistoryGLSL } from './temporal.js';
import { cloudLightGLSL } from './cloud-light.js';

// Physically based sky: single scattering by air molecules (Rayleigh), aerosol
// (Mie) and ozone absorption over a spherical planet, after Bruneton (2008) and
// Hillaire (2020), integrated with a few steps per pixel. Optical depth towards
// the sun uses Schüler's (2012) Chapman function approximation, so no nested
// march. Distances are kilometres, radiance is linear HDR.
// The sky colour for a view direction is shared with the terrain water shader
// so reflections match; the uniform names are parameters. Besides air() the
// string defines atm* helpers that the atmosphere passes also use.
export const airGLSL = (sun = 'sun', light = 'lightLevel', haze = 'haze') => `
const float ATM_RG=6360.,ATM_RT=6460.,ATM_DISC=.0068;
const vec3 ATM_RAY=vec3(.005802,.013558,.0331);
const vec3 ATM_OZONE=vec3(.00065,.001881,.000085);
const vec3 ATM_SUN=vec3(1.,.97,.93)*5.6;
// Aerosol extinction at sea level (per km) and its scale height. The haze
// coefficient (per metre) adds to a clean background; dense haze (fog) sits
// in a shallow layer.
float atmAerosol(){return ${haze}*1000.+.005;}
float atmAerosolH(){return mix(1.25,.42,smoothstep(.15,.9,${haze}*1000.));}
// Chapman grazing-incidence function times density for an exponential layer:
// x=r/H, h=height/H, mu=cosine of the zenith angle.
float atmChapman(float x,float h,float mu){
 float c=sqrt(1.5708*x);
 if(mu>=0.)return c/((c-1.)*mu+1.)*exp(-h);
 float x0=sqrt(1.-mu*mu)*x;
 return 2.*sqrt(1.5708*x0)*exp(min(x-h-x0,60.))-c/((c-1.)*(-mu)+1.)*exp(-h);
}
// Transmittance from height h towards a direction with zenith cosine mu,
// zero where the planet is in the way.
vec3 atmSunT(float h,float mu){
 float r=ATM_RG+h,ha=atmAerosolH();
 float tr=8.*atmChapman(r*.125,h*.125,mu);
 float tm=ha*atmChapman(r/ha,h/ha,mu);
 float s=r/(ATM_RG+25.);
 float to=15.*(1.-smoothstep(12.,40.,h))/max(sqrt(max(1.-s*s*(1.-mu*mu),0.)),.06)*(2.-smoothstep(-.12,0.,mu));
 // Only the direct beam falls into the Earth's shadow. Higher layers remain sunlit.
 float limb=-sqrt(max(0.,1.-(ATM_RG/r)*(ATM_RG/r)));
 return exp(-(ATM_RAY*tr+atmAerosol()*tm+ATM_OZONE*to))*smoothstep(limb-.0068,limb+.0068,mu);
}
// In-scattered radiance along a ray from height h0 over tMax km. Below the
// height top direct sun is scaled by shade (cloud cover); the light the cloud
// removes returns as diffuse light.
vec3 atmMarch(float h0,vec3 d,float tMax,int n,float top,float shade,out vec3 trans){
 float aer=atmAerosol(),ha=atmAerosolH();
 float nu=dot(d,${sun});
 float pR=.0596831*(1.+nu*nu);
 const float g=.78;
 float pM=.1193662*(1.-g*g)*(1.+nu*nu)/((2.+g*g)*pow(1.+g*g-2.*g*nu,1.5));
 float r0=ATM_RG+h0,mu=d.y,t0=0.;
 vec3 L=vec3(0.);
 trans=vec3(1.);
 // A bound the compiler cannot fold keeps this a real loop (fast compiles).
 n+=int(min(${light},0.));
 for(int i=1;i<=n;i++){
  float f=float(i)/float(n),t1=tMax*f*f;
  float tm=.5*(t0+t1),dt=t1-t0;
  t0=t1;
  float r=sqrt(tm*tm+2.*r0*mu*tm+r0*r0);
  float h=max(r-ATM_RG,0.);
  float muS=(r0*${sun}.y+tm*nu)/r;
  vec3 sR=ATM_RAY*exp(-h*.125);
  float dM=exp(-h/ha),sM=aer*.9*dM;
  vec3 ext=sR+aer*dM+ATM_OZONE*max(0.,1.-abs(h-25.)/15.);
  vec3 Ts=atmSunT(h,muS);
  float lit=top>0.?mix(shade,1.,smoothstep(max(0.,top-.16),top+.04,h)):1.;
  // Multiple scattering: a bluish isotropic term that survives into twilight.
  vec3 ms=vec3(.09,.12,.16)*smoothstep(-.3,.25,muS)*(.35+.65*lit);
  vec3 S=(sR*pR+sM*pM)*Ts*lit+(sR+sM)*(ms*Ts.g*.5+ms*.5*smoothstep(-.1,.3,muS)+Ts*(1.-lit)*.05);
  vec3 st=exp(-ext*dt);
  L+=trans*S*(1.-st)/ext;
  trans*=st;
 }
 // Eye adaptation in twilight: the exposure in view.js barely rises at dusk.
 return L*ATM_SUN*(1.+.9*(1.-smoothstep(-.06,.12,${sun}.y)));
}
// Faint airglow and scattered artificial light so night skies are not black.
vec3 atmNight(vec3 d){
 float k=1.-.85*smoothstep(.05,.6,${light});
 return mix(vec3(.034,.042,.062),vec3(.0045,.0075,.018),1.-exp(-max(d.y,0.)*5.))*k;
}
// Sky radiance seen from height h0 (km): directions below the horizon look at
// the horizon.
vec3 atmSky(float h0,vec3 d,out vec3 trans){
 float r0=ATM_RG+h0;
 float muH=-sqrt(max(1.-ATM_RG*ATM_RG/(r0*r0),0.));
 d=normalize(vec3(d.x,max(d.y,muH+.003),d.z));
 float tTop=-r0*d.y+sqrt(max(r0*r0*(d.y*d.y-1.)+ATM_RT*ATM_RT,0.));
 return atmMarch(h0,d,tTop,12,0.,1.,trans)+atmNight(d);
}
// The sun disc with limb darkening, attenuated along the view ray.
vec3 atmDisc(vec3 d,vec3 trans){
 if(dot(d,${sun})<.999)return vec3(0.);
 float s=length(cross(d,${sun}))/ATM_DISC;
 if(s>=1.)return vec3(0.);
 float m=sqrt(1.-s*s);
 return vec3(1.,.96,.9)*42.*(1.-vec3(.5,.6,.72)*(1.-m))*(1.-smoothstep(.85,1.,s))*trans;
}
vec3 air(vec3 d){
 vec3 tr;
 vec3 c=atmSky(.25,d,tr);
 return c+atmDisc(d,tr);
}
`;
// Clouds are marched for one pixel in four, a different one each frame.
export const cloudVertex = `varying vec2 uv0;
uniform vec2 cloudShift;
void main(){uv0=uv+cloudShift;gl_Position=vec4(position.xy,0.,1.);}`;
export const vertexShader = `varying vec2 uv0;
void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const common = `
varying vec2 uv0;
uniform mat3 orientation;
uniform vec2 fov,jitterUV;
uniform vec3 sun;
uniform vec3 eye;
uniform vec3 windOffset;
uniform vec2 rainWind;
uniform vec4 cityGlow;
uniform float lightLevel, haze, clock, cover, base, thickness, farZ, shade;
uniform float midCover,midBase,midDepth;
uniform sampler2D depths;
uniform bool preview;
${depthGLSL}
const float SHOWCASE_RANGE=1000.;
vec3 direction(){return normalize(orientation*vec3(((uv0+jitterUV)*2.-1.)*fov,-1.));}
float depthRange(vec2 p){
 float z=texture2D(depths,p).r;
 return viewDepth(z)*length(vec3(((p+jitterUV)*2.-1.)*fov,1.));
}
float rangeToLand(){
 if(preview&&logDepth(texture2D(depths,uv0).r)>=.99999)return 600000.;
 return depthRange(uv0);
}
${airGLSL()}
float eyeKm(){return clamp(eye.y,1.,40000.)*.001;}
// Integrate a low, broad pool of scattered city light along the visible ray.
// Both the sky and the shorter ground/cloud paths use the same light volume.
vec3 urbanAir(vec3 d,float metres){
 if(cityGlow.w<=0.)return vec3(0.);
 vec3 scale=vec3(1./14500.,1./2400.,1./14500.);
 vec3 centre=cityGlow.xyz*scale,ray=d*scale;
 float rate=length(ray);
 ray/=rate;
 float along=dot(centre,ray);
 vec3 miss=centre-ray*along;
 float span=tanh(metres*rate-along)+tanh(along);
 float glow=span*exp(-dot(miss,miss)-max(0.,along-1.)*.24);
 // Keep the light dome near the horizon. Elevated sight lines leave
 // the polluted layer quickly, even above the city centre.
 float elevation=1.-.55*smoothstep(.04,.52,d.y);
 return vec3(.018,.009,.0045)*cityGlow.w*glow*elevation;
}
float topKm(){return max(cover>0.?base+thickness:0.,midCover>0.?midBase+midDepth:0.)*.001;}
// Aerial perspective: light scattered into a ray of length t metres, with its
// transmittance; at night the faint sky glow fills in.
vec3 atmPath(vec3 d,float t,int n,out vec3 trans){
 vec3 c=atmMarch(eyeKm(),d,t*.001,n,topKm(),shade,trans);
 // Recover mid-distance contrast in clear air in the lookup table.
 // Reduce scattered light by the same fraction as the lost transmission.
 float gain=.09*smoothstep(2500.,12000.,t)*(1.-smoothstep(.00005,.00018,haze));
 vec3 recovery=gain*trans;
 c*=1.-recovery;
 trans+=(1.-trans)*recovery;
 return c+atmNight(vec3(0.,.05,0.))*(1.-dot(trans,vec3(.3333)))+urbanAir(d,t);
}
// Elevation of the horizon seen from the eye (negative when high up).
float horizonElevation(){
 float r0=ATM_RG+eyeKm();
 return -asin(sqrt(max(1.-ATM_RG*ATM_RG/(r0*r0),0.)));
}
// Per-frame lookup tables (Hillaire 2020): sky radiance by direction, with
// rows packed towards the horizon, and an aerial-perspective volume of
// 32x32 screen cells by 32 depth slices laid
// out as a 1024x32 atlas each for in-scattering and transmittance.
uniform sampler2D skyView,apScatter,apTrans;
// Preserve the first 28 quadratic slices through 306.25 km. Stretch only
// the last four to cover the full terrain range at cruising altitude.
const float AP_BREAK=306250.,AP_MAX=620000.;
float sliceDistance(float i){
 return i<=28.?390.625*i*i:mix(AP_BREAK,AP_MAX,(i-28.)*.25);
}
vec3 skyLookup(vec3 d){
 float eh=horizonElevation();
 float v=sqrt(clamp((asin(clamp(d.y,-1.,1.))-eh)/(1.5708-eh),0.,1.));
 return textureLod(skyView,vec2(atan(d.x,-d.z)*.1591549+.5,v),0.).rgb+atmNight(d);
}
vec3 apLookup(vec2 uv,float r,out vec3 trans){
 float slice=r<=AP_BREAK?sqrt(r/390.625):28.+4.*(r-AP_BREAK)/(AP_MAX-AP_BREAK);
 float s=min(slice-1.,31.),k=floor(s),f=s-k;
 vec2 q=vec2(clamp(uv.x*32.,.5,31.5)/1024.,clamp(uv.y,.5/32.,31.5/32.));
 vec3 i0=vec3(0.),t0=vec3(1.);
 if(k>=0.){i0=textureLod(apScatter,q+vec2(k/32.,0.),0.).rgb;t0=textureLod(apTrans,q+vec2(k/32.,0.),0.).rgb;}
 float k1=min(k+1.,31.);
 vec3 i1=textureLod(apScatter,q+vec2(k1/32.,0.),0.).rgb,t1=textureLod(apTrans,q+vec2(k1/32.,0.),0.).rgb;
 // Within the first slice interpolate optical depth rather than transmission.
 // This matters when visibility is shorter than the slice's ~390 m depth.
 if(k<0.){
  float fraction=f*f;
  trans=pow(max(t1,vec3(.0000001)),vec3(fraction));
  vec3 span=1.-t1;
  vec3 scattered=(1.-trans)/max(span,vec3(.0001));
  return i1*mix(vec3(fraction),scattered,smoothstep(vec3(.0001),vec3(.001),span));
 }
 trans=mix(t0,t1,f);
 return mix(i0,i1,f);
}
`;
// Sky-view table: the sky seen from the eye, below the cloud top shaded by
// the cover; directions below the horizon use the horizon row.
export const skyViewShader =
  common +
  `
void main(){
 float h0=eyeKm(),r0=ATM_RG+h0,eh=horizonElevation();
 float el=max(eh+(1.5708-eh)*uv0.y*uv0.y,eh+.002),az=(uv0.x*2.-1.)*3.14159265;
 vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el)),tr;
 float tTop=-r0*d.y+sqrt(max(r0*r0*(d.y*d.y-1.)+ATM_RT*ATM_RT,0.));
 vec3 sky=atmMarch(h0,d,tTop,24,topKm(),shade,tr);
 // Rose-coloured backscatter on the antisolar horizon during civil twilight.
 float dusk=smoothstep(-.135,-.065,sun.y)*(1.-smoothstep(-.045,.012,sun.y));
 float belt=(el-eh+sun.y*.85-.035)/.065;
 sky+=vec3(.042,.013,.014)*dusk*exp(-belt*belt)*smoothstep(.3,.95,-dot(d,sun))*shade;
 gl_FragColor=vec4(sky+urbanAir(d,180000.),1.);
}`;
export const apShader =
  common +
  `
// Three supplies gl_FragColor at location 0. The same march also yields transmission.
layout(location=1) out highp vec4 transmissionOut;
void main(){
 float k=floor(uv0.x*32.);
 vec2 q=vec2(fract(uv0.x*32.),uv0.y);
 vec3 d=normalize(orientation*vec3((q*2.-1.)*fov,-1.)),tr;
 vec3 c=atmPath(d,sliceDistance(k+1.),10+int(k*.25),tr);
 gl_FragColor=vec4(c,1.);
 transmissionOut=vec4(tr,1.);
}`;
// Per-frame constants: sunlight at the cloud base and top, sky light from
// above at the cloud top and light reflected from the ground below.
export const lutShader =
  common +
  `
vec3 skyAverage(float h0){
 vec3 s=vec3(0.),tr;
 float w=0.;
 int m=int(min(lightLevel,0.));
 for(int i=0;i<3+m;i++)for(int j=0;j<4+m;j++){
  float el=(float(i)*.3+.12)*1.5708,az=float(j)*1.5708+float(i)*.6;
  vec3 d=vec3(cos(el)*cos(az),sin(el),cos(el)*sin(az));
  s+=atmSky(h0,d,tr)*sin(el);w+=sin(el);
 }
 return s/w;
}
void main(){
 int i=int(gl_FragCoord.x);
 float hb=base*.001,ht=(base+thickness)*.001;
 vec3 c;
 if(i==0)c=ATM_SUN*atmSunT(hb,sun.y);
 else if(i==1)c=ATM_SUN*atmSunT(ht,sun.y);
 else if(i==2)c=skyAverage(ht);
 else c=.13*(ATM_SUN*atmSunT(.05,sun.y)*max(sun.y,0.)*shade/3.14159+skyAverage(.2)*(.4+.6*shade));
 // Tint the diffuse cloud lighting once per LUT update. Keep the
 // underside cooler than the illuminated upper layers at low sun.
 if(i>=2){
  float twilight=smoothstep(-.12,-.025,sun.y)*(1.-smoothstep(.015,.20,sun.y))*shade;
  c*=mix(vec3(1.),i==2?vec3(1.16,1.01,.92):vec3(.97,.99,1.09),twilight);
 }
 // Deep cloud scatters daylight many times over: grey, never black.
 if(i==3){
  float day=dot(ATM_SUN,vec3(.3333))*smoothstep(-.06,.6,sun.y)*(1.-shade);
  c+=vec3(.92,.97,1.)*day*.013;
 }
 gl_FragColor=vec4(c,1.);
}`;
// Shared by volumetric rendering, surface shadows and the reflection probe.
const morphology = `
const float NOISE_MEAN=.5;
uniform vec4 cloudForm; // horizontal cell size, vertical scale, sheet bias, anvil
uniform vec4 cloudFormNext; // the form that is taking over while formBlend is above zero
uniform float formBlend;
uniform vec4 profile,profileNext;
uniform float highCover;
uniform int cellCount;
uniform vec4 cellFoot[12]; // centre in advected texture coordinates, radius, base
uniform vec4 cellWeather[12]; // top, rain mm/h, storm strength, seed
float rainWeight(vec2 q){float k=max(0.,1.-dot(q,q));return k*k;}
// The weather map: cover, base and depth in km and the share of the next cloud
// form, then middle and high cover. Positions carry the wind offset, as the
// clouds do. With skyMix at zero the sky is uniform and neither map is read.
uniform sampler2D skyDeck,skyMore;
uniform vec2 skyOrigin,deckReach; // map centre; lowest base and highest top in view
uniform float skyMix,skySpan,deckMost,midMost,highMost,fogLevel,coverVar,sigma;
vec2 skyUv(vec2 q){return (q-skyOrigin)/skySpan+.5;}
vec4 skyAt(vec2 q){
 vec4 here=vec4(cover,base,thickness,formBlend);
 if(skyMix<=0.)return here;
 return mix(here,textureLod(skyDeck,skyUv(q),0.)*vec4(1.,1000.,1000.,1.),skyMix);
}
vec2 skyMoreAt(vec2 q){
 vec2 here=vec2(midCover,highCover);
 return skyMix<=0.?here:mix(here,textureLod(skyMore,skyUv(q),0.).rg,skyMix);
}
// These follow continuousClouds(), which supplies the uniform sky.
float overcastAt(vec4 m){return smoothstep(.4,.9,m.x);}
float fogAt(vec4 m){return (1.-smoothstep(100.,550.,m.y))*fogLevel;}
float spreadAt(vec4 m){return skyMix<=0.?coverVar:mix(mix(.55,.35,overcastAt(m)),.3,fogAt(m))*smoothstep(0.,.3,m.x);}
float sigmaAt(vec4 m){return skyMix<=0.?sigma:mix(mix(.05,.04,overcastAt(m)),.0025,fogAt(m));}
float shadeAt(vec4 m){return skyMix<=0.?shade:1.-m.x*mix(mix(.24,.86,overcastAt(m)),.74,fogAt(m));}
// Distance along a ray to a deck, zero inside it.
float deckGap(float y,float dy,float low,float high){
 if(y<low)return dy>.00001?(low-y)/dy:1e6;
 if(y>high)return dy<-.00001?(high-y)/dy:1e6;
 return 0.;
}
// How far a ray can go before either deck can hold cloud, as judged from here.
float clearAhead(vec3 p,vec3 d,vec4 m){
 float gap=m.x>.002?deckGap(p.y,d.y,m.y,m.y+m.z):1e6;
 if(midMost>.001)gap=min(gap,deckGap(p.y,d.y,midBase,midBase+midDepth));
 return gap;
}
// Bounds for each independent deck and the finite storm volumes. This also
// supplies the full-resolution compositor with the nearest possible cloud.
vec2 slabInterval(float low,float high,vec3 o,vec3 d){
 if(abs(d.y)<.00001)return o.y>=low&&o.y<=high?vec2(0.,1e6):vec2(1e6,-1.);
 vec2 a=(vec2(low,high)-o.y)/d.y;
 return vec2(max(0.,min(a.x,a.y)),max(a.x,a.y));
}
void includeInterval(inout vec2 bounds,vec2 span){
 if(span.y>span.x)bounds=vec2(min(bounds.x,span.x),max(bounds.y,span.y));
}
// Marches that know where their ray crosses the storm cells clear this elsewhere.
bool towersHere=true;
vec2 towerInterval(vec3 o,vec3 d){
 vec2 bounds=vec2(1e6,-1.);
 for(int i=0;i<12;i++){
  if(i>=cellCount)break;
  vec4 foot=cellFoot[i],wx=cellWeather[i];
  vec2 q=o.xz-foot.xy;
  float radius=foot.z*(1.+wx.z*.9),a=dot(d.xz,d.xz),b=dot(q,d.xz),c=dot(q,q)-radius*radius;
  vec2 span=slabInterval(wx.y>.01?0.:foot.w,wx.x,o,d);
  if(a>.00001){
   float disc=b*b-a*c;
   if(disc<0.)continue;
   vec2 roots=(-b+vec2(-1.,1.)*sqrt(disc))/a;
   span=vec2(max(span.x,roots.x),min(span.y,roots.y));
  }else if(c>0.)continue;
  includeInterval(bounds,span);
 }
 return bounds;
}
vec2 weatherInterval(vec3 o,vec3 d,vec2 towers){
 vec2 bounds=towers;
 if(deckMost>.001)includeInterval(bounds,slabInterval(deckReach.x,deckReach.y,o,d));
 if(midMost>.001)includeInterval(bounds,slabInterval(midBase,midBase+midDepth,o,d));
 return bounds;
}
vec2 weatherInterval(vec3 o,vec3 d){return weatherInterval(o,d,towerInterval(o,d));}
// The map's bounds are loose: follow the ray to the cloud that is really there.
// What lies beyond the limit does not matter, so a ray to the ground ends early.
float firstCloud(vec3 o,vec3 d,float limit){
 vec2 towers=towerInterval(o,d);
 float t=weatherInterval(o,d,towers).x;
 if(skyMix<=0.)return t;
 for(int i=0;i<6&&t<limit;i++){
  vec3 p=o+d*t;
  float gap=clearAhead(p,d,skyAt(p.xz));
  if(gap<=0.)break;
  t+=clamp(gap,200.,9000.);
  if(towers.y>towers.x&&t>=towers.x)return towers.x;
 }
 return t;
}
// Sample an oblique slice through the repeating volume. The orthonormal
// columns preserve feature size while horizontal travel advances all three
// texture axes, including for the small erosion texture.
vec3 cloudNoiseCoord(vec3 q){
 return mat3(-.22782921,.70287752,-.67383755,
             -.88904626,.13206964,.43835414,
              .39710275,.69894263,.59480132)*q;
}
// Smooth bends in wind-advected metres break up longer diagonal repeats.
// The maximum displacement gradient is below .4, so the field cannot fold.
// Only warp the noise, leaving weather observations and storm centres fixed.
vec2 cloudWarp(vec2 q){
 return q+vec2(1050.,810.)*sin(mat2(.000173,.000263,-.000231,.000149)*q);
}
// The middle deck has its own texture scale and vertical profile.
float middleShape(vec3 p,float lod){
 float h=(p.y-midBase)/max(midDepth,1.);
 if(midMost<.001||h<0.||h>1.)return 0.;
 float amount=skyMoreAt(p.xz).x;
 if(amount<.001)return 0.;
 p.xz=cloudWarp(p.xz);
 vec4 n=textureLod(field,cloudNoiseCoord(p/vec3(19500.,6500.,19500.))+vec3(.47,.78,.21),lod);
 // Vary both boundaries inside the reported altitude range. The
 // displaced middle bank can overlap the main bank without sharing its noise.
 vec2 drift=textureLod(weatherMap,p.zx/72000.+.71,0.).ba;
 float floorH=.18*drift.x,topH=.68+.30*drift.y;
 float shape=smoothstep(floorH,floorH+.11,h)*(1.-smoothstep(topH-.25,topH,h));
 float s=(.44+.56*n.r+.11*(n.g-.5))*shape;
 return clamp((s-1.+amount)/max(amount,.001)*2.4,0.,.8);
}
// Relative to the geographic cell centre so wind texture advection cannot
// move the cloud or rain footprint away from its weather-system anchor.
float towerEnvelope(vec2 q,float h,float storm){
 float width=mix(.92,.67,smoothstep(.25,.83,h));
 float tower=(1.-smoothstep(width*.42,width,length(q)))*smoothstep(0.,.065,h)*(1.-smoothstep(.85,1.,h));
 float cap=storm*smoothstep(.68,.85,h)*(1.-smoothstep(.9,1.,h));
 vec2 anvil=q-vec2(.31,-.16);
 float canopy=(1.-smoothstep(.30,1.46,length(anvil*vec2(.9,1.2))))*cap;
 return max(tower,canopy);
}
vec3 regionalShape(vec3 p,float lod,bool includeRain){
 vec3 result=vec3(0.); // cloud density, relative height, rain extinction fraction
 for(int i=0;i<12;i++){
  if(i>=cellCount)break;
  vec4 foot=cellFoot[i],wx=cellWeather[i];
  vec2 q=(p.xz-foot.xy)/foot.z;
  if(dot(q,q)>3.61||p.y>wx.x)continue;
  if(p.y>=foot.w){
   float h=(p.y-foot.w)/max(100.,wx.x-foot.w);
   float envelope=towerEnvelope(q,h,wx.z);
   if(envelope>.001){
    vec3 coord=cloudNoiseCoord(vec3(q.x*2.5,h*1.5,q.y*2.5))+wx.w;
    vec4 n=textureLod(field,coord,lod);
    // Carve lobes into the upper tower without moving the rain footprint.
    float crown=smoothstep(.48,.86,h)*(1.-.65*wx.z);
    float relief=(n.b-.5)*.34+(n.r-.5)*.28;
    float b=clamp((envelope*(.64+n.r*.46+n.g*.13+crown*relief)-.14)*(1.3+wx.z*.8),0.,1.);
    if(b>result.x)result.xy=vec2(b,h);
   }
  }
  if(includeRain&&wx.y>.01&&p.y<foot.w&&dot(q,q)<1.){
   float weight=rainWeight(q);
   // Elongated vertical filaments below the base of the cloud. Extinction
   // falls off with the identical radial law used for aircraft precipitation.
   vec2 slant=rainWind*min(360.,(foot.w-p.y)/7.)/foot.z;
   vec2 ribbons=textureLod(field,vec3((q+slant).x*4.,p.y/18000.,(q+slant).y*4.)+wx.w,1.).rg;
   result.z+=weight*(1.-exp(-wx.y/12.))*(.20+.82*smoothstep(.14,.86,dot(ribbons,vec2(.76,.24))));
  }
 }
 return result;
}
// The last term moves each form to its own part of the noise, so that two forms
// never share a pattern near the origin, where their coordinates would agree.
vec3 cloudCoord(vec3 p,float h,vec4 form){
 float cap=form.w*smoothstep(.63,.9,h);
 p.xz+=vec2(2600.,-900.)*cap;
 return cloudNoiseCoord(p/vec3(form.x,form.y,form.x))+fract(form.x*vec3(.000731,0.,.000417));
}
float structure(vec4 n,float h,vec4 form){
 float core=n.r*.72+dot(n.gba,vec3(.175,.07,.035));
 float cap=form.w*smoothstep(.63,.91,h);
 return mix(core,.66+.24*core,form.z)+cap*.18;
}
// Clouds change form in place. Changing the noise scale itself would sweep the
// whole sky sideways, faster the further it is from the origin. Averaging two
// unrelated patterns flattens both, so restore the contrast about the mean:
// the same share of the sky stays covered all the way through.
float cloudStructure(vec3 p,float h,float lod,float k){
 float a=structure(textureLod(field,cloudCoord(p,h,cloudForm),lod),h,cloudForm);
 if(k<=.002)return a;
 float b=structure(textureLod(field,cloudCoord(p,h,cloudFormNext),lod),h,cloudFormNext);
 float ma=structure(vec4(NOISE_MEAN),h,cloudForm),mb=structure(vec4(NOISE_MEAN),h,cloudFormNext);
 return mix(ma,mb,k)+((a-ma)*(1.-k)+(b-mb)*k)/sqrt(k*k+(1.-k)*(1.-k));
}
// Height gradient: a ramp at the base and a rounded top whose height varies
// from cloud to cloud with the weather map.
float heightShape(float h,float tall,vec4 profile){
 float top=mix(profile.y,1.,tall);
 return smoothstep(0.,profile.x,h)*(1.-smoothstep(top*profile.z,top,h));
}
// Coverage-remapped Perlin-Worley shape (Schneider 2015), no detail.
float cloudShape(vec3 p,float h,float lod,vec4 m){
 if(m.x<.001||h<0.||h>1.)return 0.;
 p.xz=cloudWarp(p.xz);
 vec4 w=textureLod(weatherMap,p.xz/72000.+.37,0.);
 vec4 form=mix(profile,profileNext,m.w);
 // Preserve the reported base and ceiling. Banks favour taller cells,
 // with smaller lobes inside each bank. Leave smooth stratus alone.
 float relief=(1.-smoothstep(.65,.92,form.y))*(1.-fogAt(m));
 float bank=(w.b-.5)*relief;
 float tall=clamp(w.y+.43*bank+.58*(w.a-.5)*relief,0.,1.);
 float s=cloudStructure(p,h,lod,m.w)*heightShape(h,tall,form);
 // Broken cumulus has smaller banks growing through the main mass.
 // Use a second, displaced field within the same meteorological bounds.
 float broken=relief*smoothstep(.16,.48,m.x)*(1.-smoothstep(.85,1.,m.x));
 if(broken>.01&&h>.06&&lod<3.){
  vec3 q=cloudNoiseCoord(p/vec3(5600.,3800.,5600.))+vec3(.31,.62,.83);
  vec3 n=textureLod(field,q,max(0.,lod+1.25)).rgb;
  float bottom=.06+.18*w.b;
  float roof=.45+.31*w.a+.21*n.g;
  float shape=smoothstep(bottom,bottom+.12,h)*(1.-smoothstep(roof-.19,roof,h));
  float lobe=(.55*n.r+.27*n.g+.18*n.b)*shape;
  float gain=broken*(1.-smoothstep(1.,3.,lod));
  s+=gain*(.58*max(0.,lobe-s-.09)+.12*(n.b-.5)*shape*s);
 }
 float c=clamp(m.x+(w.x-.5+.27*bank)*spreadAt(m)+form.w*smoothstep(.72,.95,h),0.,1.);
 return clamp((s-1.+c)/max(c,.0001)*3.,0.,1.);
}
${cloudLightGLSL}
// The low deck where the sunlight on its way to p comes through it.
vec4 deckTowardsSun(vec3 p){
 vec4 m=skyAt(p.xz);
 return skyMix>0.?skyAt(p.xz+sun.xz*max(0.,m.y+m.z*.4-p.y)/max(sun.y,.035)):m;
}
// The share of each layer that is above p.
float deckAbove(vec3 p,vec4 m){return 1.-smoothstep(m.y+.05*m.z,m.y+.75*m.z,p.y);}
float midAbove(vec3 p){return 1.-smoothstep(midBase+.15*midDepth,midBase+.7*midDepth,p.y);}
float towersAbove(vec3 p,float km){return 1.-smoothstep(km*1000.-1500.,km*1000.+1500.,p.y);}
// A second, optically thin ice layer. Sample three heights through sheared
// filaments rather than moving a cloud texture with the camera.
vec4 cirrus(vec3 d,float limit){
 if(highMost<.005 || abs(d.y)<.012)return vec4(0.);
 float sum=0.;
 for(int i=0;i<3;i++){
   float t=(9100.+float(i)*310.-eye.y)/d.y;
   if(t<=0.||t>min(limit,140000.))continue;
   vec2 p=(eye+d*t+windOffset*1.7).xz;
   float high=skyMoreAt(p-windOffset.xz*.7).y;
   vec2 q=mat2(.8,-.6,.6,.8)*p;
   vec4 ribbon=textureLod(field,vec3(p/63000.,.41),1.);
   float warp=ribbon.r;
   q.y+=warp*2300.+float(i)*90.+ribbon.g*450.;
   // Two bands whose sizes and directions never line up, gathered in broad patches.
   // One band alone repeats every few kilometres and fans out like a starburst.
   float lod=.7+max(0.,log2(t/26000.));
   vec4 n=textureLod(field,vec3(q/vec2(58000.,11900.),.32+float(i)*.016),lod);
   vec2 q2=mat2(.944,-.330,.330,.944)*q;
   vec4 m=textureLod(field,vec3(q2/vec2(91000.,29300.)+.37,.67),lod);
   float patches=smoothstep(.30,.62,textureLod(field,vec3(p.yx/187000.+.13,.83),0.).r);
   float body=(n.r*.68+n.g*.32)*.52+(m.r*.7+m.b*.3)*.48;
   sum+=high*smoothstep(.70-.48*high,.92,body)*(.18+.82*warp)*mix(.25,1.25,patches)*(1.-smoothstep(45000.,110000.,t));
 }
 float opacity=1.-exp(-sum*.57/max(.38,abs(d.y)));
 vec3 light=vec3(.86,.91,1.)*(.025+lightLevel*(.85+pow(max(dot(d,sun),0.),6.)));
 return vec4(light*opacity,opacity);
}
`;
const cloudField =
  common +
  `
uniform highp sampler3D field;
uniform sampler2D weatherMap,lut;
uniform int steps;
uniform vec2 texel;
uniform float flash,frameIndex,clearing;
uniform vec3 flashPos;
${morphology}
const float BASE_TILE=15000.,DETAIL_TILE=1400.;
float cRemap(float v,float a,float b,float c,float d){return c+(v-a)*(d-c)/(b-a);}
float hg(float c,float g){float k=1.+g*g-2.*g*c;return .0795775*(1.-g*g)/(k*sqrt(k));}
vec4 volumeShape(vec3 p,float lod,bool rainField,vec4 m){
 float h=(p.y-m.y)/m.z;
 vec4 density=vec4(0.,h,0.,sigmaAt(m));
 if(m.x>.001&&h>=0.&&h<=1.){
  density.x=cloudShape(p,h,lod,m);
 }
 float mid=middleShape(p,lod);
 if(mid>0.){
  // Add extinction in overlapping layers and blend their shading heights
  // by optical contribution. Keep density in range for detail erosion.
  float low=density.x*density.w, upper=mid*.024;
  float scale=max(max(low+upper,.024),low>0.?density.w:0.);
  float height=mix(h,(p.y-midBase)/midDepth,upper/(low+upper));
  density=vec4((low+upper)/scale,height,0.,scale);
 }
 if(cellCount>0&&towersHere){
  vec3 local=regionalShape(p,lod,rainField);
  if(local.x*.056>density.x*density.w){density.xy=local.xy;density.w=.056;}
  density.z=local.z;
 }
 return density;
}
// Edges eroded by Worley detail: wispy below, billowing higher up.
float cloudDetail(vec3 p,float h,float b,float lod){
 vec3 dn=textureLod(field,cloudNoiseCoord(p/DETAIL_TILE)+vec3(0.,clock*.0011,0.),lod).gba;
 float df=dn.x*.625+dn.y*.25+dn.z*.125;
 // Spend a finer octave only on resolvable, partially eroded margins.
 // Both scales move with the wind and fade before they alias.
 float edge=(1.-smoothstep(.38,.76,b))*smoothstep(.01,.18,b);
 float weight=edge*(1.-smoothstep(.15,1.65,lod));
 if(weight>.005){
  vec3 fine=textureLod(field,cloudNoiseCoord(p.zxy*(2.63/DETAIL_TILE))+vec3(.37,.11,clock*.0015),lod+1.395).gba;
  df+=weight*.42*(dot(fine,vec3(.62,.28,.10))-.5);
 }
 float m=mix(df,1.-df,clamp(h*4.,0.,1.));
 return clamp(cRemap(b,m*.6,1.,0.,1.),0.,1.);
}
`;
export const clouds = cloudField + `
uniform sampler2D sampleRanks;
layout(location=1) out highp float cloudDistance;

// Vertical voxel runs bound every bilinear interpolation in a weather
// cell. Stop at the next horizontal face, the middle layer or a tower.
// Uniform presets use exact layer intervals without any map lookup.
float emptyDistance(vec3 p,vec3 d){
 float gap=deckGap(p.y,d.y,base,base+thickness);
 if(skyMix>=1.){
  ivec2 dims=textureSize(skyMore,0);
  vec2 grid=skyUv(p.xz)*vec2(dims)-.5;
  ivec2 cell=ivec2(floor(grid));
  if(any(lessThan(cell,ivec2(0)))||any(greaterThanEqual(cell,dims)))return 0.;
  vec2 run=texelFetch(skyMore,cell,0).ba*${VOXEL_HEIGHT}.;
  gap=run.y>run.x?deckGap(p.y,d.y,run.x,run.y):1e6;
  vec2 face=mix(fract(grid),1.-fract(grid),step(vec2(0.),d.xz));
  vec2 exitMetres=face*skySpan/(vec2(dims)*max(abs(d.xz),vec2(.000001)));
  gap=min(gap,min(exitMetres.x,exitMetres.y));
 }else if(skyMix>0.)return 0.;
 if(midMost>.001)gap=min(gap,deckGap(p.y,d.y,midBase,midBase+midDepth));
 return gap;
}
void main(){
 cloudDistance=0.;
 vec3 dir=direction();
 vec2 towers=towerInterval(eye+windOffset,dir);
 vec2 bounds=weatherInterval(eye+windOffset,dir,towers);
 // Room for the taps towards the sun, which leave the ray.
 if(towers.y>towers.x)towers+=vec2(-1500.,1500.);
 float maxD=mix(cellCount>0||skyMix>0.?100000.:60000.,120000.,smoothstep(3000.,9000.,eye.y));
 float r=rangeToLand();
 float start=bounds.x,finish=min(preview&&r<SHOWCASE_RANGE?maxD:min(maxD,r),bounds.y);
 // The aircraft is cut out at full resolution later; marching behind it keeps
 // low-resolution cloud samples from leaving a halo along its edges.
 if(finish<=start&&r<400.)finish=min(maxD,bounds.y);
 if(start>=finish){gl_FragColor=vec4(0.);return;}
 // The map spans many bases and depths. Size the steps for the cloud at hand.
 float span=finish-start;
 if(skyMix>0.&&abs(dir.y)>.001)span=min(span,2.*skyAt((eye+dir*start+windOffset).xz).z/abs(dir.y));
 float stride=clamp(span/float(steps),20.,360.);
 // Decouple neighbouring rays without moving the cloud field. Rotate
 // ranks between cycles to avoid replaying the same depths indefinitely.
 ivec2 pixel=ivec2(gl_FragCoord.xy)%${MASK_SIZE};
 pixel.y+=(int(frameIndex)%${MASK_FRAMES})*${MASK_SIZE};
 float rank=texelFetch(sampleRanks,pixel,0).r;
 float jitter=fract((rank*255.+.5)/256.+floor(frameIndex/${MASK_FRAMES}.)*.618034);
 // Jitter over a whole empty-space step so thin clouds are found over time.
 float t=start+max(stride,start*.012)*3.*jitter;
 vec3 sunB=texelFetch(lut,ivec2(0,0),0).rgb,sunT=texelFetch(lut,ivec2(1,0),0).rgb;
 vec3 ambT=texelFetch(lut,ivec2(2,0),0).rgb,ambB=texelFetch(lut,ivec2(3,0),0).rgb;
 float mu=dot(dir,sun);
 // Dual-lobe phase (forward silver lining, some back-scatter), flattened for
 // the multiple-scattering octaves (Wrenninge 2013).
 float lowSun=smoothstep(-.09,.025,sun.y)*(1.-smoothstep(.08,.33,sun.y));
 float ph0=mix(hg(mu,-.3),hg(mu,.82),.62),ph1=mix(hg(mu,-.15),hg(mu,.41),.62),ph2=mix(hg(mu,-.07),hg(mu,.2),.62);
 float px=2.*fov.y*texel.y*1.6;
 vec3 acc=vec3(0.);
 float trans=1.,tw=0.,ww=0.;
 bool coarse=true;
 int empty=0,taken=0;
 for(int i=0;i<min(256,steps*3);i++){
  // Stop where haze hides everything beyond.
  if(t>finish||trans<.01||taken>=steps||t*haze*exp(-eyeKm()/atmAerosolH())>4.)break;
  // Steps grow with distance, so a whole ray fits the budget.
  float st=max(stride,t*.012);
  vec3 pw=eye+t*dir,p=pw+windOffset;
  float lod=max(0.,log2(t*px/(BASE_TILE/128.)));
  towersHere=t>=towers.x&&t<=towers.y;
  if(coarse&&!towersHere&&(skyMix>=1.||midMost>.001)){
   float gap=emptyDistance(p,dir);
   if(t<towers.x)gap=min(gap,towers.x-t);
   if(gap>st*3.){
    // Retain the sampling phase instead of snapping rays to voxel faces.
    t+=floor(gap/(3.*st))*(3.*st);
    continue;
   }
  }
  vec4 m=skyAt(p.xz);
  vec4 v=volumeShape(p,lod,true,m);
  float b=v.x,h=v.y;
  if(coarse){
   // Empty space: big steps until the shape is hit, then step back.
   if(b>0.||v.z>.002){coarse=false;t=max(start,t-st*2.);continue;}
   st*=3.;
   t+=st;
   continue;
  }
  if(b>0.||v.z>.002){
   empty=0;
   taken++;
   float detailLod=log2(max(.0001,t*px/(DETAIL_TILE/128.)));
   float dd=b>.001?cloudDetail(p,h,b,detailLod):0.;
   // Refine the first few translucent edges. Integrate using the
   // shortened interval too, so extra samples do not make clouds denser.
   if(taken<=6&&b>.001&&v.w>.01){
    float refine=(1.-smoothstep(.08,.42,dd))*(1.-smoothstep(.4,2.,detailLod));
    st*=1.-.34*refine;
   }
   // Rain has only low-frequency optical depth, so integrate it with a
   // longer step and leave more of the fixed budget for the cloud towers.
   if(b<=.001)st*=2.;
   if(dd>.001||v.z>.002){
    // Thin the cloud between a chase camera and the aircraft it follows.
    float rainExt=v.z*.00055;
    float ext=(dd*v.w+rainExt)*(clearing>0.?mix(.035,1.,smoothstep(clearing*1.15,clearing*3.,t)):1.);
    // Optical depth towards the sun.
    float od=0.,prev=0.;
    // Two taps catch what is close; the kept volume holds the rest of the way.
    if(dd>.001){
    for(int k=0;k<2;k++){
     float l=35.*exp2(float(k)*1.25);
     vec3 q=p+sun*l;
     vec4 shadow=volumeShape(q,lod+float(k)*.5,false,m);
     od+=shadow.x*shadow.w*(l-prev);
     prev=l;
    }
    float beyond=cloudVolumeDepth(p);
    if(beyond<0.){
     vec4 shadow=volumeShape(p+sun*560.,lod+1.5,false,m);
     beyond=shadow.x*shadow.w*850.;
    }
    od+=beyond;
    }
    // Self-occlusion over the near half of the first 35 m segment.
    // The coarse shadow march alone misses small creases near the sample.
    od=.85*od+min(.45,dd*v.w*15.)*(1.-smoothstep(1.,3.,detailLod));
    vec3 sunC=mix(sunB,sunT,clamp(h,0.,1.));
    float powder=mix(1.-exp(-ext*160.),1.,.55+.45*mu);
    // Approximate higher scattering orders with decreasing anisotropy
    // and extinction. Dense pockets retain diffuse light after the direct
    // path is blocked. The last, isotropic order borrows the sky colour.
    float trapped=1.-exp(-ext*85.);
    float shelter=1.-exp(-od*.42);
    vec3 direct=sunC*ph0*exp(-od);
    vec3 diffuse=sunC*(ph1*.52*exp(-od*.3)+ph2*.28*exp(-od*.1));
    vec3 wide=mix(sunC,ambT,.32)*(.0795775*.19*trapped*exp(-od*.045));
    vec3 S=(direct+(diffuse+wide)*(.82+.24*trapped))*powder*3.2;
    // Probe overhead sky access separately from the sun ray. Keep near
    // crevices cool even when the sun is almost horizontal.
    float occlusion=shelter;
    if(dd>.001&&steps>=56&&detailLod<2.5&&trans>.12){
     float reach=mix(85.,260.,smoothstep(.0,2.5,detailLod));
     vec4 above=volumeShape(p+vec3(0.,reach,0.),lod+.7,false,m);
     float blocked=1.-exp(-above.x*above.w*reach*.65);
     occlusion=mix(shelter,blocked,.78*(1.-smoothstep(1.,2.5,detailLod)));
    }
    vec3 bounce=mix(ambB,ambT,sqrt(clamp(h,0.,1.)))*(.55+.45*exp(-ext*60.));
    S+=bounce*(1.-occlusion*(vec3(.24,.20,.15)+lowSun*vec3(.14,.08,.03)));
    // Thick cover evens the light out to grey, brighter towards the top.
    float murk=1.-smoothstep(.1,.55,shadeAt(m));
    // Backlit edges brighten only where the existing sun march sees clear air.
    float rim=smoothstep(.86,.998,mu)*(1.-smoothstep(.08,1.4,od))*(1.-murk);
    S+=sunC*rim*.18*(1.-smoothstep(.12,.65,dd));
    // Roll off hot forward-scattering peaks while retaining their hue.
    S*=1./(1.+lowSun*.045*max(0.,max(S.r,max(S.g,S.b))-1.));
    S=mix(S,dot(S,vec3(.3,.55,.15))*vec3(.95,.99,1.06)*(1.25+.75*dir.y),murk*.85);
    // Rain below a storm base is dim and semi-transparent, unlike the dense
    // cloud itself. Airlight in apLookup supplies the distant grey veil.
    vec3 rainLight=mix(ambB,ambT,.10)*.58+sunB*.065*smoothstep(.4,.98,mu)*(1.-murk);
    S=mix(S,rainLight,rainExt/max(dd*v.w+rainExt,.000001));
    if(flash>0.)S+=vec3(.75,.8,1.)*flash*6.*exp(-length(pw-flashPos)*.0004);
    float tr=exp(-ext*st);
    float a=trans*(1.-tr);
    acc+=S*a;
    tw+=t*a;ww+=a;
    trans*=tr;
   }
  }else if(++empty>3){coarse=true;}
  t+=st;
 }
 float alpha=1.-trans;
 if(ww>0.){
  float tm=tw/ww;
  cloudDistance=tm*.001; // kilometres fit in the half-float attachment
  vec3 tr;
  vec3 ins=apLookup(uv0,tm,tr);
  acc=acc*tr+ins*alpha;
  float fade=1.-smoothstep(.7*maxD,maxD,tm);
  acc*=fade;alpha*=fade;
 }
 gl_FragColor=vec4(acc,alpha);
}`;
// The two pictures of cloud-light.js. Drawn in strips over several frames, for the place
// and the sun direction that the refresh began with.
export const cloudShadowShader = cloudField + `
uniform vec4 nextShadowAt;
uniform vec3 nextShadowSun;
void main(){
 bool wide=uv0.x>.5;
 vec2 q=vec2(fract(uv0.x*2.),uv0.y)*2.-1.;
 vec3 hit=vec3(nextShadowAt.xy+q*(wide?SHADOW_FAR:SHADOW_NEAR),nextShadowAt.z).xzy;
 vec3 s=nextShadowSun;
 s.y=max(s.y,.03);
 float lod=wide?1.5:.9;
 vec4 sum=vec4(0.);
 // Read the map where the sunlight comes through the deck, not at the ground.
 vec4 m=skyAt(hit.xz);
 if(skyMix>0.)m=skyAt(hit.xz+s.xz*(m.y+m.z*.4-hit.y)/s.y);
 if(m.x>.001)for(int k=0;k<3;k++){
  float h=.15+.25*float(k);
  sum.r+=cloudShape(hit+s*(m.y+m.z*h-hit.y)/s.y,h,lod,m);
 }
 if(midMost>.001)for(int k=0;k<2;k++)
  sum.g+=middleShape(hit+s*(midBase+midDepth*(.26+.32*float(k))-hit.y)/s.y,lod);
 // Towers and anvils at two representative heights cast broad shadows.
 float weight=0.;
 for(int i=0;i<12;i++){
  if(i>=cellCount)break;
  vec4 foot=cellFoot[i],wx=cellWeather[i];
  for(int k=0;k<2;k++){
   float h=k==0?.36:.82,y=mix(foot.w,wx.x,h);
   float d=towerEnvelope((hit.xz+s.xz*(y-hit.y)/s.y-foot.xy)/foot.z,h,wx.z)*1.7;
   sum.b+=d;
   sum.a+=d*y*.001;
   weight+=d;
  }
 }
 sum.a/=max(weight,.0001);
 gl_FragColor=sum;
}`;
export const cloudVolumeShader = cloudField + `
uniform vec4 nextVolumeAt;
uniform vec3 nextShadowSun;
void main(){
 vec2 at=uv0*VOLUME_TILES,tile=floor(at);
 float slice=(tile.x+tile.y*VOLUME_TILES.x+.5)/(VOLUME_TILES.x*VOLUME_TILES.y);
 vec2 d=volumeGather(fract(at)*2.-1.)*VOLUME_HALF;
 vec3 p=vec3(nextVolumeAt.x+d.x,mix(nextVolumeAt.z,nextVolumeAt.w,slice),nextVolumeAt.y+d.y);
 float od=0.,prev=35.*exp2(1.25);
 for(int k=2;k<5;k++){
  float l=35.*exp2(float(k)*1.25);
  vec3 q=p+nextShadowSun*l;
  vec4 v=volumeShape(q,float(k)*.5,false,skyAt(q.xz));
  od+=v.x*v.w*(l-prev);
  prev=l;
 }
 gl_FragColor=vec4(od,0.,0.,1.);
}`;
// Local direct sunlight for optical phenomena. Integrate the same broad cloud
// shapes used by the world shadows, including independently placed towers.
// This pass operates at a fraction of screen resolution and never samples
// a second detailed cloud march.
export const opticsPass = cloudField + `
uniform float optics,backgroundRain,liquidTop,opticsTurn;
float sunVisibility(vec3 p){
 vec4 c=cloudColumn(p);
 vec4 m=deckTowardsSun(p);
 return exp(-(c.r*deckAbove(p,m)*min(6.,sigmaAt(m)*m.z*.10)+c.g*midAbove(p)*4.+c.b*towersAbove(p,c.a)*2.94));
}
// Whether there can be any cloud or shower at this height.
bool cloudyHeight(float y){
 return cellCount>0||(y>deckReach.x&&y<deckReach.y&&deckMost>0.)||(midMost>0.&&y>midBase&&y<midBase+midDepth);
}
void main(){
 vec3 d=direction();
 float mu=dot(d,sun),r=min(rangeToLand(),36000.);
 float day=smoothstep(.015,.12,sun.y);
 if(optics<=0.||day<=0.||r<350.){gl_FragColor=vec4(0.);return;}
 float angle=acos(clamp(-mu,-1.,1.))*57.29578;
 bool bow=(angle>37.&&angle<56.)&&(backgroundRain>.01||cellCount>0);
 bool glory=angle<8.&&d.y<-.02;
 float broken=max(sin(3.14159*cover),sin(3.14159*midCover));
 if(skyMix>0.){
  // Look where the light shafts would be, some way along the ray.
  vec2 ahead=(eye+windOffset+d*min(r,9000.)).xz;
  broken=max(broken,skyMix*max(sin(3.14159*skyAt(ahead).x),sin(3.14159*skyMoreAt(ahead).x)));
 }
 if(cellCount>0)broken=max(broken,.65);
 bool shafts=broken>.015;
 if(!shafts&&!bow&&!glory){gl_FragColor=vec4(0.);return;}
 float ha=atmAerosolH(),aer=atmAerosol();
 float rayPhase=.0596831*(1.+mu*mu);
 float miePhase=.1193662*(1.-.78*.78)*(1.+mu*mu)/(2.+.78*.78)/pow(1.+.78*.78-2.*.78*mu,1.5);
 vec3 correction=vec3(0.),trans=vec3(1.);
 float last=0.,rainLight=0.,rainTrans=1.;
 // Each pixel starts at its own depth, which turns bands into fine grain that compose
 // and the temporal filter average away.
 float shift=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+opticsTurn);
 for(int k=0;k<18;k++){
  float f=(float(k)+shift)/17.5,end=r*min(1.,f*f),t=.5*(last+end),stepKm=(end-last)*.001;
  if(end<=last)continue;
  last=end;
  vec3 p=eye+windOffset+d*t;
  float h=max(p.y*.001,0.);
  vec4 m=skyAt(p.xz),cloud=bow||cloudyHeight(p.y)?volumeShape(p,1.6,bow,m):vec4(0.);
  float cloudExt=cloud.x*cloud.w*1000.;
  float wet=bow?(cloud.z+(p.y<m.y?backgroundRain:0.))*(1.-smoothstep(liquidTop-150.,liquidTop+150.,p.y)):0.;
  float wetExt=wet*.42;
  vec3 ray=ATM_RAY*exp(-h*.125);
  float mie=aer*exp(-h/ha);
  vec3 ext=ray+mie+cloudExt+wetExt;
  vec3 stepTr=exp(-ext*stepKm);
  if(cloud.x<.12){
   float lit=sunVisibility(p);
   vec3 sunlight=ATM_SUN*atmSunT(h,sun.y);
   if(shafts)correction+=trans*(1.-stepTr)/max(ext,vec3(.00001))*(ray*rayPhase+mie*.9*miePhase)*sunlight*(lit-(h<topKm()?shade:1.));
   if(bow&&wet>.001)rainLight+=rainTrans*dot(trans,vec3(.3333))*lit*(1.-exp(-wetExt*stepKm));
  }
  trans*=stepTr;
  rainTrans*=exp(-wetExt*stepKm);
  if(dot(trans,vec3(.3333))<.015)break;
 }
 // Backscattering from a cloud top below the observer. The glory occupies
 // angles disjoint from a rainbow, so the same channel stores its strength.
 if(glory){
  vec2 span=weatherInterval(eye+windOffset,d);
  float distance=min(r,span.y)-span.x;
  if(distance>0.)for(int k=0;k<8;k++){
   float f=(float(k)+.5)/8.;
   vec3 p=eye+windOffset+d*(span.x+distance*f*f);
   vec4 cloud=volumeShape(p,1.2,false,skyAt(p.xz));
   if(cloud.x>.025){
    // Small liquid droplets may remain supercooled well below freezing.
    rainLight=sunVisibility(p+sun*120.)*(1.-smoothstep(liquidTop+1000.,liquidTop+2200.,p.y))*smoothstep(.025,.15,cloud.x);
    break;
   }
  }
 }
 gl_FragColor=vec4(correction*day*broken*.72,clamp(rainLight*day,0.,1.));
}`;
export const compose =
  common +
  `
uniform sampler2D terrain,cloudTex,weatherMap,lut,opticsTex;
uniform highp sampler3D field;
uniform vec4 scatter;
uniform vec2 texel;
uniform float flash,clearing;
uniform float optics,liquidTop;
uniform vec3 moon,flashPos;
${morphology}
uniform mat3 celestial;
uniform float surfaceWetness,groundMSL;
uniform int surfaceQuality;
${surfaceFx}
float hash(vec2 a){return fract(sin(dot(a,vec2(12.9898,78.233)))*43758.5453);}
float cRemap(float v,float a,float b,float c,float d){return c+(v-a)*(d-c)/(b-a);}

// Stars fixed on the celestial sphere: one candidate per cell of a cube map.
vec3 stars(vec3 d,float px){
 vec3 e=celestial*d,a=abs(e);
 vec2 uv;float face;
 if(a.x>=a.y&&a.x>=a.z){uv=e.yz/a.x;face=e.x>0.?0.:1.;}
 else if(a.y>=a.z){uv=e.xz/a.y;face=e.y>0.?2.:3.;}
 else{uv=e.xy/a.z;face=e.z>0.?4.:5.;}
 vec2 g=(uv*.5+.5)*220.,cell=floor(g);
 float h1=hash(cell+face*331.),h2=hash(cell.yx+face*97.+7.),h3=hash(cell*1.37+face*13.);
 if(h1<.86)return vec3(0.);
 vec2 o=vec2(h2,h3)*.7+.15;
 float cellPx=.0091/max(px,1e-5);
 float r=length(fract(g)-o)*cellPx;
 float m=pow((h1-.86)/.14,8.);
 vec3 tint=mix(vec3(1.,.78,.6),vec3(.75,.85,1.),h3);
 float tw=.8+.2*sin(clock*(5.+h2*9.)+h1*60.);
 return tint*(.02+m*1.8)*tw*exp(-r*r*.9);
}
// The moon: a sphere lit by the sun, so its phase follows from the two
// directions, with darker maria and a little earthshine.
vec3 moonDisc(vec3 d){
 const float R=.0078;
 float c=dot(d,moon);
 if(c<0.)return vec3(0.);
 // A faint aureole from forward scattering by haze.
 float bright=mix(2.4,.35,smoothstep(.05,.5,lightLevel));
 float phase=.5-.5*dot(moon,sun);
 vec3 halo=vec3(.8,.85,1.)*bright*phase*(.02+haze*60.)*exp(-length(cross(d,moon))*28.);
 if(c<.9996)return halo;
 vec3 e1=normalize(cross(moon,abs(moon.y)<.99?vec3(0.,1.,0.):vec3(1.,0.,0.))),e2=cross(e1,moon);
 vec2 q=vec2(dot(d,e1),dot(d,e2))/R;
 float s2=dot(q,q);
 if(s2>=1.)return halo;
 vec3 n=normalize(q.x*e1+q.y*e2-moon*sqrt(1.-s2));
 vec4 f=textureLod(field,vec3(q*.22,.31),0.);
 float albedo=mix(.62,1.,smoothstep(.3,.62,f.r))*(.9+.1*f.b);
 float lit=max(dot(n,sun),0.);
 return halo+vec3(1.,.97,.92)*bright*albedo*(lit+.012)*smoothstep(1.,.93,s2);
}
// Angular scattering bands: primary raindrop bows have red on the outer
// radius; the second internal reflection reverses the colour order.
vec3 spectralBand(float angle,vec3 centre,float width){
 vec3 q=(vec3(angle)-centre)/width;
 return exp(-q*q);
}
vec3 opticalColour(vec3 d,float r,float layer,vec4 ice,vec4 clouds,vec4 surface){
 if(optics<=0.||sun.y<.015||r<350.)return vec3(0.);
 float day=smoothstep(.015,.12,sun.y);
 vec2 grain=1./vec2(textureSize(opticsTex,0));
 vec4 local=.25*(texture2D(opticsTex,uv0+grain*vec2(.75,.25))+texture2D(opticsTex,uv0+grain*vec2(-.25,.75))
                +texture2D(opticsTex,uv0+grain*vec2(-.75,-.25))+texture2D(opticsTex,uv0+grain*vec2(.25,-.75)));
 // Fade the coarse volume signal where a nearer surface blocks the ray.
 float nearby=smoothstep(350.,1500.,r);
 vec3 result=local.rgb*nearby;
 if(local.a<.0001&&ice.a<.0001&&clouds.a<.025)return result*optics;
 float mu=clamp(dot(d,sun),-1.,1.);
 float angle=acos(mu)*57.29578,anti=180.-angle;
 vec3 sunC=atmSunT(eyeKm(),sun.y);
 if(local.a>.0001&&anti>37.){
  vec3 primary=spectralBand(anti,vec3(42.1,41.0,39.9),.64);
  vec3 secondary=spectralBand(anti,vec3(50.5,52.0,53.6),.92);
  result+=(primary+secondary*.29)*local.a*sunC*.72*nearby;
 }
 if(local.a>.0001&&anti<8.&&d.y<-.02&&layer<r){
  vec3 glory=spectralBand(anti,vec3(3.1,2.55,2.05),.50)+spectralBand(anti,vec3(5.5,4.8,4.2),.57)*.33;
  result+=glory*local.a*sunC*.65*smoothstep(.06,.45,clouds.a)*nearby;
 }
 // Thin ice crystals refract into a warm inner rim at 22 degrees, with
 // a washed-out blue outer edge. Horizontally aligned plates concentrate
 // refraction into the two sundogs at approximately the solar elevation.
 float cloudOpen=(1.-clouds.a)*(1.-clouds.a)*(1.-surface.a);
 if(highMost>.005&&ice.a>.0001){
  vec3 halo=spectralBand(angle,vec3(21.9,22.5,23.1),.74);
  float elevation=asin(clamp(sun.y,-1.,1.)),horizontal=length(sun.xz);
  float az=acos(clamp(dot(d.xz,sun.xz)/max(.00001,length(d.xz)*horizontal),-1.,1.))*57.29578;
  float dogAngle=22./pow(max(.36,horizontal),1.3);
  float height=(asin(clamp(d.y,-1.,1.))-elevation)*57.29578/1.35;
  vec3 dog=spectralBand(az,vec3(dogAngle,dogAngle+.7,dogAngle+1.5),1.35)*exp(-height*height)*(1.-smoothstep(.7,.88,sun.y));
  // Keep the ice arc visible through the broad forward-scattering glow.
  float veil=sqrt(ice.a)*(1.-smoothstep(.78,.99,ice.a));
  result+=(halo*1.08+dog*2.35)*veil*sunC*day*cloudOpen;
 }
 // A droplet diffraction corona is strongest in a thin, partially
 // transmitting liquid cloud. Its rings expand from blue to red.
 if(angle<7.&&d.y>-.04&&eye.y+d.y*layer<liquidTop+300.){
  float thin=smoothstep(.025,.28,clouds.a)*(1.-smoothstep(.55,.92,clouds.a))*(1.-surface.a);
  vec3 ring=spectralBand(angle,vec3(2.85,2.40,1.95),.42)+spectralBand(angle,vec3(4.9,4.25,3.6),.53)*.26;
  result+=ring*sunC*day*thin*.48;
 }
 return result*optics;
}
void main(){
 vec3 d=direction();
 vec4 ground=texture2D(terrain,uv0);
 // Strip the opaque aircraft contribution written by airframe.js.
 // Read coverage before the resolved depth can select the wrong surface.
 float skin=clamp(floor(ground.a*.5)*.25,0.,1.);
 ground.a-=skin*8.;
 // Terrain marks nearby water in the floating-point target above alpha 1.
 // Restore coverage before resolving MSAA edges, haze and cloud occlusion.
 float waterTrace=clamp((ground.a-1.)*8.,0.,1.);
 ground.a=min(ground.a,1.);
 float r=rangeToLand();
 // Multisampled edges resolve to one depth sample: use the nearest neighbour so
 // aircraft silhouettes against the sky are not fogged to the horizon colour.
 if(ground.a<.999&&ground.a>.001){
   for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)r=min(r,depthRange(uv0+vec2(i,j)*texel));
 }
 bool showcase=preview&&r<SHOWCASE_RANGE;
 vec3 col=vec3(0.),sky=vec3(0.);
 if(ground.a<.999){
  sky=skyLookup(d);
  // Transmittance to space for the sun, moon and stars.
  vec3 tr=atmSunT(eyeKm(),d.y);
  vec3 extra=atmDisc(d,tr)+moonDisc(d)*tr;
  float lum=dot(sky,vec3(.2126,.7152,.0722));
  // Let bright stars survive modest city glow above the horizon at night.
  float limit=.017+.005*smoothstep(.08,.35,d.y)*(1.-smoothstep(-.18,-.09,sun.y));
  if(lum<limit&&d.y>-.02)extra+=stars(d,2.*fov.y*texel.y)*tr*(1.-smoothstep(.0095,limit,lum));
  if(flash>0.)sky+=vec3(.6,.65,.8)*flash*.03*max(0.,dot(d,normalize(flashPos-eye)));
  sky+=extra;
 }
 col=sky;
 float shadeK=1.;
 if(ground.a>.001){
   if(!preview&&surfaceQuality>0&&ground.a>.995){
    if(waterTrace>.02&&surfaceQuality==2&&d.y<-.025){
     vec3 p=d*r;
     vec2 q=(p+eye).xz;
     // Fade subpixel ripples before they break up the reflected skyline.
     float footprint=2.*r*fov.y*texel.y/max(.08,-d.y);
     vec2 ripple=(1.-smoothstep(.35,2.5,footprint))*vec2(sin(q.x*2.3+q.y+clock),sin(q.y*3.1-q.x*.8+clock*1.4));
     vec3 n=normalize(vec3(ripple.x*.009,1.,ripple.y*.009));
     ground.rgb=surfaceReflection(ground.rgb,p,d,n,r,waterTrace,true);
    }else if(r<420.)ground.rgb=shadeSurface(ground.rgb,d,r);
   }
   if(!preview&&(deckMost>0.||midMost>0.||cellCount>0)&&sun.y>.02&&r<60000.){
    vec3 hit=eye+d*r+windOffset;
    vec4 above=cloudColumn(hit);
    float od=above.r+above.g+above.b;
    // Hills and aircraft can stand in the layers or over them.
    if(od>0.&&hit.y>min(deckReach.x,midBase))
     od=above.r*deckAbove(hit,deckTowardsSun(hit))+above.g*midAbove(hit)+above.b*towersAbove(hit,above.a);
    // Weaker under thick cover (diffuse light) and with a low, soft sun.
    shadeK=mix(1.,exp(-od*2.4),(.82-.4*smoothstep(.6,.95,cover))*smoothstep(.03,.25,sun.y));
    ground.rgb*=shadeK;
   }
   if(flash>0.)ground.rgb+=vec3(.25,.32,.52)*flash*ground.a*exp(-length(eye+d*r-flashPos)*.0005);
   vec3 tr;
   // In the menu the chosen aircraft stays legible even in very dense fog.
   // Limit the foreground optical depth while the background retains its
   // full weather-dependent scattering distance.
   float modelRange=showcase?min(r,.65/max(haze,.000001)):r;
   vec3 ins=apLookup(uv0,modelRange,tr);
   // The land target is premultiplied over a transparent clear: blend partial
   // coverage (antialiased edges, the propeller disc) over the sky.
   col=ground.rgb*tr+ins*ground.a+sky*(1.-ground.a);
   // Slivers of land on the horizon can resolve to the empty depth value.
   if(!preview)col=mix(col,ground.a<.999?sky:col,smoothstep(120000.,300000.,r));
 }
 vec4 ice=cirrus(d,showcase?600000.:r);
 if(showcase)col+=(ice.rgb-sky*ice.a)*(1.-ground.a);
 else col=col*(1.-ice.a)+ice.rgb;
 vec4 v=texture2D(cloudTex,uv0);
 // Recover contrast from the resolved neighbourhood only on visible clouds.
 // Keep alpha and premultiplied silhouettes intact. Never sharpen history.
 if(surfaceQuality==2&&v.a>.35){
  vec2 dx=vec2(1./float(textureSize(cloudTex,0).x),0.);
  vec2 dy=vec2(0.,1./float(textureSize(cloudTex,0).y));
  vec4 avg=.25*(textureLod(cloudTex,uv0+dx,0.)+textureLod(cloudTex,uv0-dx,0.)
               +textureLod(cloudTex,uv0+dy,0.)+textureLod(cloudTex,uv0-dy,0.));
  vec3 detail=v.rgb-avg.rgb*(v.a/max(.05,avg.a));
  float gain=.64*smoothstep(.35,.92,v.a)*(1.-smoothstep(.03,.20,abs(v.a-avg.a)));
  v.rgb+=gain*clamp(detail,-.17*v.rgb,.17*v.rgb);
 }
 // The cloud pass already marches behind nearby silhouettes. Use the
 // same local cloud on both sides of an edge. Choosing the densest nearby
 // sample here would dilate bright clouds around wings and flap fairings.
 // Low-resolution clouds must not bleed over anything nearer than the layer.
 // Where an edge covers part of the pixel, only the sky behind it gets cloud.
 float layer=v.a>.001&&(!preview||(!showcase&&ground.a>.001))?firstCloud(eye+windOffset,d,ground.a>.001?min(r,30000.):0.):0.;
 // An aircraft edge over the ground mixes two surfaces but keeps one depth.
 // Work out how much of the pixel is ground, and give that part its own haze
 // and cloud. Without this, dark unhazed dots line the aircraft's outline.
 float open=-1.;
 if(!preview&&skin<1.&&ground.a>.999&&(skin>0.||r<400.||v.a>.004)){
  vec2 side=vec2(0.),away=vec2(0.);
  float rn=r,rf=r;
  for(int k=0;k<4;k++){
   vec2 o=(k<2?vec2(1.,0.):vec2(0.,1.))*(k%2==0?1.:-1.)*texel;
   float q=depthRange(uv0+o);
   if(q<rn){rn=q;side=o;}
   if(q>rf){rf=q;away=o;}
  }
  if(rn<400.&&rf>1200.){
   if(side==vec2(0.))side=-away;
   if(away==vec2(0.))away=-side;
   vec3 B=min(texture2D(terrain,uv0+away*2.).rgb,vec3(4.));
   vec4 nearSample=texture2D(terrain,uv0+side);
   if(skin>0.||nearSample.a>=2.){
    // Even when the wing and ground match in colour the sample count is exact.
    open=1.-skin;
   }else{
    vec3 A=min(texture2D(terrain,uv0+side*2.).rgb,vec3(4.)),D=A-B;
    open=1.-clamp(dot(min(ground.rgb/max(shadeK,.05),vec3(4.))-B,D)/max(dot(D,D),1e-5),0.,1.);
    // Colour says nothing where the two are alike, as a dark tail over dark
    // ground. There the share follows from the depths around the pixel.
    float split=sqrt(rn*rf),deep=step(split,r)*4.;
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
     if(i==0&&j==0)continue;
     deep+=step(split,depthRange(uv0+vec2(i,j)*texel))*(i==0||j==0?2.:1.);
    }
    float apart=length(D)/max(.02,length(A)+length(B));
    open=mix(deep/16.,open,smoothstep(.25,.6,apart));
   }
   // Keep the actual resolved foreground, including paint, lamps and
   // thin parts. Replace only the background fraction with its hazed and
   // clouded value. Copying A from two pixels inside erases thin edges.
   vec3 trF,insF=apLookup(uv0,rf,trF);
   vec3 behind=B*shadeK*trF+insF;
   if(rf>layer)behind=behind*(1.-v.a)+v.rgb;
   col=max(vec3(0.),ground.rgb-B*shadeK*open)+behind*open;
  }
 }
 if(showcase){
  // Composite the weather behind the showcase aircraft, including its
  // antialiased silhouette, even if the camera sits inside a cloud layer.
  vec3 background=sky*(1.-ice.a)+ice.rgb;
  col+=(v.rgb-background*v.a)*(1.-ground.a);
 }
 else if(open>=0.){}
 else if(ground.a>.001&&(r<layer||(clearing>0.&&r<400.&&ground.a<.999)))col+=(1.-ground.a)*(v.rgb-sky*v.a);
 else col=col*(1.-v.a)+v.rgb;
 col=max(vec3(0.),col+opticalColour(d,r,layer,ice,v,ground)*(open>=0.?open:1.));
 // The aircraft's flashing lamps light the cloud or fog it is flying through.
 col+=scatter.rgb*scatter.a*(1.-.45*length(uv0-.5));
 gl_FragColor=vec4(col,1.);
}`;
// Reproject the opacity-weighted position, including aircraft translation
// and wind. Empty rays fall back to direction-only reprojection.
export const resolve =
  common +
  `
uniform highp sampler2D rawClouds,history,rangeClouds;
uniform int surfaceQuality;
${cubicHistoryGLSL}
uniform vec3 cloudMotion;
uniform mat3 prevOrientation;
uniform vec2 prevFov,rawTexel,fullTexel,cloudShift,prevJitter;
uniform float cloudAge;
void main(){
 // Raw pixels lie cloudShift away from their place in the raw picture.
 vec2 here=uv0-cloudShift,cell=(floor(here/rawTexel)+.5)*rawTexel,off=abs(here-cell)/fullTexel;
 bool own=max(off.x,off.y)<.5;
 vec4 c=texture2D(rawClouds,own?cell:here);
 float rangeM=texture2D(rangeClouds,cell).r*1000.;
 // Average the first samples evenly after a cut instead of keeping almost all of the
 // first frame's jitter for several more frames.
 float blend=own?max(.2,1./(floor((cloudAge-1.)/4.)+1.)):cloudAge<1.5?1.:.03;
 vec3 ray=direction();
 if(rangeM>1.)ray+=cloudMotion/rangeM;
 vec3 v=transpose(prevOrientation)*ray;
 if(blend>=1.||v.z>=-.0001){gl_FragColor=c;return;}
 vec2 q=v.xy/(-v.z)/prevFov*.5+.5-prevJitter;
 if(any(lessThan(q,fullTexel*.5))||any(greaterThan(q,1.-fullTexel*.5))){gl_FragColor=c;return;}
 vec4 m1=texture2D(rawClouds,cell),m2=m1*m1;
 for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
  if(i==0&&j==0)continue;
  vec4 s=texture2D(rawClouds,cell+vec2(i,j)*rawTexel);
  m1+=s;m2+=s*s;
 }
 m1/=9.;
 vec4 sd=sqrt(max(m2/9.-m1*m1,0.));
 // The variance bounds below also suppress cubic ringing. Protect
 // transparent silhouettes from negative radiance or opacity overshoot.
 vec4 old=surfaceQuality==2&&m1.a>.02?cubicHistory(q,fullTexel):texture2D(history,q);
 old=max(old,vec4(0.));
 old.a=min(old.a,1.);
 vec4 h=clamp(old,m1-sd*1.4,m1+sd*1.4);
 // Opacity alone cannot detect illumination changes on opaque tops.
 const vec3 luma=vec3(.2126,.7152,.0722);
 float mismatch=max(0.,abs(old.a-m1.a)-sd.a);
 float lightError=max(0.,abs(dot(old.rgb-m1.rgb,luma))-dot(sd.rgb,luma));
 mismatch=max(mismatch,lightError/(.08+dot(m1.rgb,luma)));
 float fresh=mix(blend,.85,smoothstep(.04,.32,mismatch));
 // Recover local contrast without feeding sharpened history back into itself.
 vec3 residual=clamp(c.rgb-m1.rgb,-sd.rgb,sd.rgb);
 c.rgb=max(vec3(0.),c.rgb+.16*residual*c.a);
 gl_FragColor=mix(h,c,fresh);
}`;
// Environment cube for image-based lighting: the same sky, a dim ground below
// the horizon and a grey cast that grows with cloud cover.
export const envSky =
  cloudField +
  `
varying vec3 dir0;
void main(){
 vec3 d=normalize(dir0);
 vec3 c=min(air(d),vec3(5.));
 vec4 ice=cirrus(d,140000.);
 c=c*(1.-ice.a)+ice.rgb;
 float l=dot(c,vec3(.2126,.7152,.0722));
 c=mix(c,vec3(l)*vec3(.93,.96,1.),max(cover,midCover)*.65);
 vec3 ground=vec3(.115,.124,.104)*(lightLevel+.012);
 c=mix(ground,c,smoothstep(-.075,.015,d.y));
 // Sample the actual weather volume along each reflected direction. The
 // prefiltered cube only needs the large-scale shapes and a few depth taps.
 vec2 span=weatherInterval(eye+windOffset,d);
 float start=span.x,end=min(45000.,span.y);
 if(end>start){
  float stepSize=(end-start)/12.;
  float trans=1.;
  vec3 reflected=vec3(0.);
  for(int i=0;i<12;i++){
   float t=start+(float(i)+.5)*stepSize;
   vec3 p=eye+d*t+windOffset;
   vec4 v=volumeShape(p,1.,true,skyAt(p.xz));
   float opacity=1.-exp(-(v.x*v.w*.45+v.z*.00055)*stepSize);
   vec3 lighting=mix(vec3(.14,.18,.25),vec3(.69,.71,.74),clamp(v.y,0.,1.))*lightLevel;
   reflected+=trans*opacity*lighting;
   trans*=1.-opacity;
  }
  c=mix(c,reflected+c*trans,exp(-start*.000043));
 }
 gl_FragColor=vec4(c,1.);
}`;
export const envVertex = `varying vec3 dir0;varying vec2 uv0;
void main(){uv0=uv;dir0=position;gl_Position=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.);}`;
// Tileable noise for the clouds, generated once on the GPU, one layer of the
// 3D texture per draw. R: Perlin-Worley (billowy Perlin fBm remapped by Worley
// fBm), G/B/A: Worley fBm at 4, 8 and 16 cells per tile.
export const noiseShader = `varying vec2 uv0;
uniform float slice;
uniform bool flatMap;
uniform int one;
uvec3 pcg3(uvec3 v){
 v=v*1664525u+1013904223u;
 v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;
 v^=v>>16u;
 v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;
 return v;
}
vec3 rnd(vec3 c,float period){
 c=mod(c,period);
 return vec3(pcg3(uvec3(c)))*(1./4294967295.);
}
// Loop bounds come from a uniform so the shader compiler keeps real loops
// instead of unrolling them (much faster to compile).
float worley(vec3 p,float freq){
 vec3 x=p*freq,id=floor(x),f=fract(x);
 float m=1.;
 for(int i=-one;i<=one;i++)for(int j=-one;j<=one;j++)for(int k=-one;k<=one;k++){
  vec3 o=vec3(i,j,k);
  vec3 r=o+rnd(id+o,freq)-f;
  m=min(m,dot(r,r));
 }
 return 1.-sqrt(m);
}
float gradient(vec3 p,float freq){
 vec3 x=p*freq,i=floor(x),f=fract(x);
 vec3 u=f*f*f*(f*(f*6.-15.)+10.);
 vec3 a=rnd(i,freq)*2.-1.,b=rnd(i+vec3(1,0,0),freq)*2.-1.,c=rnd(i+vec3(0,1,0),freq)*2.-1.,d=rnd(i+vec3(1,1,0),freq)*2.-1.;
 vec3 e=rnd(i+vec3(0,0,1),freq)*2.-1.,g=rnd(i+vec3(1,0,1),freq)*2.-1.,h=rnd(i+vec3(0,1,1),freq)*2.-1.,k=rnd(i+vec3(1),freq)*2.-1.;
 return mix(mix(mix(dot(a,f),dot(b,f-vec3(1,0,0)),u.x),mix(dot(c,f-vec3(0,1,0)),dot(d,f-vec3(1,1,0)),u.x),u.y),
  mix(mix(dot(e,f-vec3(0,0,1)),dot(g,f-vec3(1,0,1)),u.x),mix(dot(h,f-vec3(0,1,1)),dot(k,f-vec3(1)),u.x),u.y),u.z);
}
float perlinFbm(vec3 p,float freq,int octaves){
 float s=0.,a=1.,w=0.;
 for(int o=0;o<octaves*one;o++){s+=gradient(p,freq)*a;w+=a;a*=.5;freq*=2.;}
 return s/w;
}
float remap(float v,float a,float b,float c,float d){return c+(v-a)*(d-c)/(b-a);}
void main(){
 if(flatMap){
  // Weather map: coverage variation and cloud height, both low frequency.
  vec3 p=vec3(uv0,.5);
  float c=perlinFbm(p,3.,5),t=perlinFbm(p+.37,5.,4);
  // The remaining channels describe clusters and individual crowns.
  // Integer frequencies keep the 72 km weather map seamless.
  float bank=perlinFbm(p+.19,11.,3),crown=perlinFbm(p+.63,37.,3);
  gl_FragColor=clamp(.5+vec4(c,t,bank,crown)*vec4(1.5,1.6,1.9,2.),0.,1.);
  return;
 }
 vec3 p=vec3(uv0,slice);
 float w[5];
 float freq=4.;
 for(int o=0;o<5*one;o++){w[o]=worley(p,freq);freq*=2.;}
 float g=w[0]*.625+w[1]*.25+w[2]*.125,b=w[1]*.625+w[2]*.25+w[3]*.125,a=w[2]*.625+w[3]*.25+w[4]*.125;
 float pf=clamp(.5+perlinFbm(p,3.,6)*1.25,0.,1.);
 // Perlin-Worley: Perlin fBm dilated by Worley fBm, stretched to fill 0..1.
 float pw=clamp(remap(pf,g-1.,1.,0.,1.),0.,1.);
 gl_FragColor=vec4(clamp((pw-.45)/.43,0.,1.),clamp((vec3(g,b,a)-.26)/.46,0.,1.));
}`;
export const down = `varying vec2 uv0;
uniform sampler2D src;uniform vec2 texel;uniform bool first;
vec3 t(float x,float y){return texture2D(src,uv0+vec2(x,y)*texel).rgb;}
void main(){
 vec3 c=t(0.,0.)*.125+(t(-2.,2.)+t(2.,2.)+t(-2.,-2.)+t(2.,-2.))*.03125
  +(t(0.,2.)+t(-2.,0.)+t(2.,0.)+t(0.,-2.))*.0625+(t(-1.,1.)+t(1.,1.)+t(-1.,-1.)+t(1.,-1.))*.125;
 if(first)c=min(c,vec3(60.));
 gl_FragColor=vec4(c,1.);
}`;
export const up = `varying vec2 uv0;
uniform sampler2D src;uniform vec2 texel;
vec3 t(float x,float y){return texture2D(src,uv0+vec2(x,y)*texel).rgb;}
void main(){
 vec3 c=t(0.,0.)*4.+(t(-1.,0.)+t(1.,0.)+t(0.,-1.)+t(0.,1.))*2.+t(-1.,-1.)+t(1.,-1.)+t(-1.,1.)+t(1.,1.);
 gl_FragColor=vec4(c/16.,1.);
}`;
export const output = `varying vec2 uv0;
uniform sampler2D hdr,bloom;uniform float strength;
uniform vec4 jets[5];
uniform vec3 aft;
uniform int heatCount;
uniform float clock,farZ;
uniform vec2 fov;
uniform sampler2D depths;
${depthGLSL}
uniform highp sampler3D field;
uniform mat3 orientation;
uniform vec4 plumes[5];
uniform float lift;
${lensShader}
// Integrate turbulent refraction along the visible part of a widening wake.
// Work in world axes so orbiting the camera doesn't rotate the turbulence.
vec2 refraction(){
 if(heatCount==0) return vec2(0.);
 vec3 viewRay=normalize(vec3((uv0*2.-1.)*fov,-1.));
 vec3 ray=orientation*viewRay;
 vec3 shift=vec3(0.);
 for(int i=0;i<5;i++){
   if(i>=heatCount) break;
   float power=jets[i].w;
   if(power<.02) continue;
   vec3 origin=orientation*jets[i].xyz;
   float scale=heatCount==1?.14:(i==4?.25:1.);
   float reach=scale*(10.+26.*power);
   float rise=lift*(.13-.095*power);
   vec3 drift=plumes[i].xyz+vec3(0.,rise,0.);
   vec3 axis=normalize(aft+drift);
   float along=dot(ray,axis);
   float side2=max(.00001,1.-along*along);
   float front=dot(ray,origin);
   float t=clamp((along*front-dot(axis,origin))/side2,0.,reach);
   float mid=front+along*t;
   if(mid< -reach || mid>650.*scale) continue;
   vec3 miss=mid*ray-origin-axis*t;
   float bound=scale*1.35+t*.12+length(drift)*reach*.26;
   if(dot(miss,miss)>bound*bound) continue;
   float sceneRange=viewDepth(textureLod(depths,uv0,0.).r)/(-viewRay.z);
   float halfSpan=bound*inversesqrt(side2);
   float lo=max(.1,max(mid-halfSpan,min(front,front+along*reach)-bound));
   float hi=min(sceneRange,min(mid+halfSpan,max(front,front+along*reach)+bound));
   if(hi<=lo) continue;
   float phase=plumes[i].w;
   vec3 bend=axis-aft;
   vec3 integral=vec3(0.);
   for(int j=0;j<5;j++){
     float d=mix(lo,hi,(float(j)+.5)*.2);
     vec3 relative=d*ray-origin;
     float x=dot(relative,axis);
     float age=x/reach;
     if(age<=0. || age>=1.) continue;
     vec3 radial=relative-x*(aft+age*bend);
     float radius=.94*scale+.103*x;
     float r2=dot(radial,radial)/(radius*radius);
     if(r2>1.) continue;
     // Advect broad eddies and smaller mixing structures at different rates.
     vec3 p=radial/scale+aft*(x/scale*.48-phase);
     vec3 q=p*.142+float(i)*.237+vec3(0.,-clock*.063,0.);
     vec4 n=textureLod(field,q,0.);
     vec4 fine=textureLod(field,q*2.31+n.gba*.08+aft*phase*.094,0.);
     vec3 ripple=(n.gba-n.bar)+.42*(fine.abg-fine.gra);
     float soft=smoothstep(0.,.055,age)*(1.-smoothstep(.08,1.,age));
     float shear=(1.-smoothstep(.18,1.,r2))*(.38+smoothstep(.01,.32,r2));
     integral+=ripple*soft*shear;
   }
   float path=min(2.1,(hi-lo)/(scale*2.));
   shift+=integral*(.033+.138*power)*path*scale/max(mid,scale*24.);
 }
 vec2 offset=(transpose(orientation)*shift).xy/fov;
 return offset/(1.+length(offset)*85.);
}
float sceneAt(vec2 p){return 1.+viewDepth(textureLod(depths,p,0.).r);}
void main(){
 vec2 shift=refraction();
 // Never pull a nearer surface, such as the tail, into the air behind it.
 if(dot(shift,shift)>0.){
   float here=sceneAt(uv0);
   vec2 px=1.5/vec2(textureSize(depths,0));
   float there=min(min(sceneAt(uv0+shift*1.5+px),sceneAt(uv0+shift*1.5-px)),min(sceneAt(uv0+shift),sceneAt(uv0+shift*.5)));
   float beside=min(min(sceneAt(uv0+vec2(px.x,0.)),sceneAt(uv0-vec2(px.x,0.))),min(sceneAt(uv0+vec2(0.,px.y)),sceneAt(uv0-vec2(0.,px.y))));
   if(there<here*.7||beside<here*.7||here<600.)shift=vec2(0.);
 }
 vec3 colour=texture2D(hdr,uv0+shift).rgb;
 // The camera integrates fast fluctuations during an exposure. Soften
 // high-contrast edges only inside the plume, preserving foreground detail.
 if(dot(shift,shift)>1.e-8){
   vec2 spread=shift*.46;
   vec3 fringe=textureLod(hdr,uv0+shift-spread,0.).rgb+textureLod(hdr,uv0+shift+spread,0.).rgb;
   colour=colour*.52+fringe*.24;
 }
 vec3 c=mix(colour,texture2D(bloom,uv0).rgb,strength);
 gl_FragColor=vec4(lens(c),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 float n=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 gl_FragColor.rgb+=(n-.5)/255.;
}`;
