import * as THREE from 'three';

// The surface of the A380: what each part is made of, and the detail that is finer than the
// model and its one picture. Lines are worked out where they are seen, in metres on the
// aircraft at rest, so they stay sharp from close by, fade before they are finer than a pixel,
// and move with the flaps. `models/a380-shade.webp` darkens corners and undersides.

export const PLACE = `
varying vec3 vR,vRn;
`;
// Model space to the aircraft frame, for pieces that were baked into model space.
const place = (rig) => {
  const v = (a) => `vec3(${a.map((x) => x.toFixed(6)).join(',')})`;
  return `#include <begin_vertex>
 vR=(position-${v(rig.origin)})*${v(rig.axes)};
 vRn=normalize(normal/${v(rig.axes)});`;
};

// `rivet` is the radius of a rivet head in metres; it is sunk flush, or stands `proud`.
export const skinTools = (rivet = 0.0085, proud = false) => `
#define RIVET ${rivet.toFixed(5)}
uniform sampler2D shadeMap;
float skinPx,skinShade,skinCoat;
vec3 skinLean,skinTint;
// Signed distance to the nearest multiple of a step.
float every(float x,float step){return (fract(x/step+.5)-.5)*step;}
// A joint between two sheets: a fine dark line with rounded edges, and dirt along it.
void seam(float d,vec3 across,float wide,float dark){
 float w=max(wide,skinPx*.7),k=exp(-d*d/(w*w)),s=wide/w;
 skinTint*=1.-k*s*dark;
 skinTint*=1.-.045*exp(-abs(d)/(RIVET*10.6));
 skinLean+=across*(d/w)*k*s*.5;
}
// Flush rivets in a row: q runs along it and across it, in metres.
void rivets(vec2 q,vec3 along,vec3 across,float step){
 float seen=1.-smoothstep(RIVET*.41,RIVET*1.29,skinPx);
 if(seen<=0.||abs(q.y)>RIVET*2.35)return;
 vec2 c=vec2(every(q.x,step),q.y);
 float r=length(c),k=exp(-pow(r/RIVET,4.))*seen;
 skinLean${proud ? '+' : '-'}=(along*c.x+across*c.y)/RIVET*k*${proud ? '.6' : '.22'};
 skinTint*=1.-.2*exp(-pow((r-RIVET*1.12)/(RIVET*.29),2.))*seen;
}
void riveted(float d,vec3 across,float s,vec3 along,float wide,float dark){
 seam(d,across,wide,dark);
 rivets(vec2(s,abs(d)-RIVET*4.),along,across*sign(d),RIVET*4.94);
}
bool within(vec2 a,vec4 box){return all(greaterThan(a,box.xy))&&all(lessThan(a,box.zw));}
`;
const TOOLS = skinTools();

// Runs once colour, roughness and normal are known, before rain and snow cover them.
const SKIN = `
{
 vec3 n=normalize(vRn),r=vR;
 if(!gl_FrontFacing)n=-n;
 vec2 picture=vMapUv*4096.;
 skinPx=max(length(fwidth(vR))*.7,1e-4);
 skinShade=texture2D(shadeMap,vMapUv).r;
 skinCoat=1.;skinLean=vec3(0.);skinTint=vec3(1.);
 float side=r.x<0.?-1.:1.,ax=abs(r.x);
 bool outer=ax>20.;
 // From the middle of the fan of the nearer engine.
 vec3 e=vec3(ax-(outer?25.73:14.848),r.y+(outer?5.758:6.82),r.z+(outer?4.27:11.965));
 float er=length(e.xy);
 bool pylon=within(picture,vec4(140.,1705.,872.,1960.));
 bool engine=er<2.05&&e.z>-1.6&&e.z<7.1&&!pylon;
 bool fairing=within(picture,vec4(2660.,90.,3610.,335.));
 bool fin=r.z>9.&&r.y>1.65&&ax<.75;
 bool stab=r.z>19.5&&ax>.9&&!fin&&picture.y>3200.;
 bool wing=!engine&&!pylon&&!fairing&&!fin&&!stab&&ax>3.2&&picture.y>2790.;
 bool body=!engine&&!pylon&&!fairing&&!fin&&!stab&&!wing&&ax<4.4;
 float far=1.-smoothstep(.02,.09,skinPx);
 float streak=skinNoise(vec2(r.z*.35,(abs(n.y)>.7?r.x:r.y)*5.))*.6+skinNoise(vec2(r.z*.9,(abs(n.y)>.7?r.x:r.y)*17.)+9.)*.4;
 // Even white paint sends back only about three quarters of the light.
 diffuseColor.rgb*=.76;
 if(body){
  float girth=max(.25,length(n.xy));
  vec3 up=normalize(vec3(-n.y*n.x,1.-n.y*n.y,-n.y*n.z)+1e-5),aft=vec3(0.,0.,1.);
  float ring=every(r.z+1.2,5.09);
  bool sheet=r.z<27.&&r.z>-33.;
  if(sheet){
   if(abs(ring)<.4)riveted(ring,aft,abs(n.y)>.75?r.x:r.y,abs(n.y)>.75?vec3(1.,0.,0.):up,.0035,.55);
   float lap=9.;
   if(abs(n.y)<.94){
    float slope=max(.3,sqrt(1.-n.y*n.y));
    lap=r.y-1.62;
    if(abs(r.y+.62)<abs(lap))lap=r.y+.62;
    if(abs(r.y+3.32)<abs(lap))lap=r.y+3.32;
    if(abs(r.y+5.02)<abs(lap))lap=r.y+5.02;
    lap/=slope;
    if(abs(lap)<.4)riveted(lap,up,r.z,aft,.003,.5);
   }else if(r.y>0.){lap=ax-.62;if(abs(lap)<.4)riveted(lap,vec3(side,0.,0.),r.z,aft,.003,.5);}
   // Each frame inside holds the skin with a row of rivets, and it bulges a little between them.
   rivets(vec2(abs(n.y)>.75?r.x:r.y,every(r.z+1.2,.636)),abs(n.y)>.75?vec3(1.,0.,0.):up,aft,.055);
   float s=abs(n.y)>.75?r.x:r.y;
   skinLean+=far*(aft*sin(r.z*9.879+11.86+skinNoise(vec2(r.z*.4,s*.8))*2.)*.0034+up*sin(s*22.+skinNoise(vec2(r.z*.7,s))*5.)*.0026);
  }
  // Oil, brake dust and water run aft along the belly.
  float low=smoothstep(.35,.95,-n.y),dirt=low*(.06+.30*smoothstep(-9.,3.,r.z)*(1.-.5*smoothstep(12.,34.,r.z)))*smoothstep(.25,.8,streak);
  float trail=low*exp(-pow((ax-2.9)/.75,2.))*smoothstep(-6.,-1.,r.z)*(1.-smoothstep(4.,24.,r.z));
  dirt+=trail*.35*streak;
  // Soot where the auxiliary engine breathes out.
  dirt+=smoothstep(34.,35.8,r.z)*.6*(.6+.4*streak);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.085,.075,.062),clamp(dirt,0.,.75));
  skinCoat*=1.-.75*clamp(dirt*1.6,0.,1.);
  roughnessFactor=mix(roughnessFactor,.55,clamp(dirt*1.8,0.,1.));
 }else if(wing||stab){
  bool top=n.y>0.;
  // Lines along the front and rear spars, and ribs square to the rear one.
  float front=wing?-13.7+(ax-5.5)*.755:22.8+(ax-1.)*.80,rear=wing?-5.95+(ax-5.5)*.543:29.+(ax-2.2)*.495;
  float chord=(r.z-front)/max(rear-front,.5);
  vec3 out1=normalize(vec3(side,0.,wing?.543:.495)),aft=vec3(-out1.z*side,0.,abs(out1.x));
  float span=dot(vec3(ax,0.,r.z),vec3(abs(out1.x),0.,out1.z));
  if(abs(n.y)>.4){
   float rib=every(span,wing?2.55:1.9),in1=step(0.,chord)*step(chord,1.);
   if(in1>.5&&abs(rib)<.4)riveted(rib,out1,r.z,aft,.003,.5);
   float width=rear-front,d=chord*width;
   float c1=abs(d)<abs(d-width)?d:d-width;
   if(wing&&abs(d-width*.36)<abs(c1))c1=d-width*.36;
   if(wing&&abs(d-width*.70)<abs(c1))c1=d-width*.70;
   if(abs(c1)<.4)riveted(c1*.87,aft,span,out1,.003,.5);
   if(in1>.5)rivets(vec2(every(d*.87,.05),every(span,.85)),aft,out1,.05);
   // Oval hatches into the tanks from below.
   if(wing&&!top&&in1>.5&&ax<31.){
    vec2 h=vec2(every(span+1.275,2.55),(chord-.53)*width*.87);
    float o=(length(h/vec2(.24,.40))-1.)*.27;
    if(abs(o)<.12){seam(o,normalize(out1*h.x/.058+aft*h.y/.16+1e-5),.004,.7);rivets(vec2(atan(h.y,h.x)*.32,o+.03),aft,out1,.05);}
   }
   skinLean+=far*(out1*sin(span*7.4+skinNoise(r.xz*.6)*4.)*.0026+aft*sin(d*11.+skinNoise(r.xz)*4.)*.0022)*in1;
  }
  // Satin grey paint over the box between the spars, with wear along the edges.
  float worn=smoothstep(.45,.85,streak);
  skinCoat=.22;
  roughnessFactor=mix(.36,.5,worn);
  diffuseColor.rgb*=1.-.10*worn*far;
  float dirt=top?.05*streak:(.06+.16*exp(-pow((ax-5.2)/1.6,2.))*smoothstep(-6.,0.,r.z))*streak;
  // Exhaust of the engines stains the wing and flaps behind them.
  dirt+=(top?0.:.34)*exp(-pow((ax-(outer?25.73:14.85))/.8,2.))*smoothstep(-.1,.75,chord)*(.5+.5*streak)*float(wing);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.09,.08),clamp(dirt,0.,.6));
 }else if(fin){
  vec3 up=vec3(0.,1.,0.),aft=vec3(0.,0.,1.);
  if(abs(n.x)>.5){
   float rib=every(r.y-2.9,2.35);
   if(abs(rib)<.4)riveted(rib,up,r.z,aft,.003,.5);
   skinLean+=far*(up*sin(r.y*9.+skinNoise(r.yz*.7)*4.)+aft*sin(r.z*8.+skinNoise(r.zy)*4.))*.0022;
  }
 }else if(pylon||fairing){
  // The picture has hard dark squares here; keep only a hint of them.
  float dull=dot(diffuseColor.rgb,vec3(.33));
  if(pylon)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.60,.60,.59),.8*smoothstep(.03,.10,dull));
  skinCoat=.35;roughnessFactor=.4;
  float heat=pylon?smoothstep(2.,5.,e.z)*smoothstep(3.6,1.6,e.y):0.;
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.12,.10,.085),clamp(heat*.55*(.5+streak)+(fairing?.12*streak:0.),0.,.7));
  float ring=every(r.z,1.35);
  if(abs(ring)<.4)riveted(ring,vec3(0.,0.,1.),r.y,vec3(0.,1.,0.),.003,.5);
 }
 // Leading edges are bare, polished aluminium.
 if(wing||stab||fin){
  float edge=smoothstep(.50,.62,-n.z)*step(ax,fin?1.:38.9);
  metalnessFactor=mix(metalnessFactor,1.,edge);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.81,.82)*(.93+.07*streak),edge);
  roughnessFactor=mix(roughnessFactor,.20+.08*streak,edge);
  skinCoat*=1.-edge;
 }
 if(engine){
  vec2 out2=e.xy/max(er,1e-3);
  vec3 radial=vec3(out2.x*side,out2.y,0.),aft=vec3(0.,0.,1.);
  bool inward=dot(n.xy*vec2(side,1.),out2)<-.12;
  float turn=atan(e.x,-e.y)*1.8;
  vec3 round1=vec3(out2.y*side,-out2.x,0.);
  if(e.z>4.42||picture.x>720.&&picture.x<910.&&picture.y<1700.){
   // Nozzle and plug: heat-stained titanium and nickel alloy.
   float hot=smoothstep(4.4,6.6,e.z);
   vec3 tint=mix(vec3(.50,.48,.46),vec3(.34,.27,.22),hot);
   tint=mix(tint,vec3(.30,.31,.42),.55*smoothstep(.35,.75,skinNoise(vec2(turn*1.3,e.z*3.)))*hot);
   diffuseColor.rgb=tint*(.75+.35*skinNoise(vec2(turn*9.,e.z*.8)));
   metalnessFactor=.85;roughnessFactor=mix(.30,.46,hot);skinCoat=0.;
   skinShade=max(skinShade,.62);
   float ring=every(e.z,.42);
   if(abs(ring)<.4)riveted(ring,aft,turn,round1,.003,.5);
  }else if(inward){
   if(e.z<.35){
    // The intake: a polished lip, then perforated panels that soak up the noise of the fan.
    float panel=smoothstep(-1.02,-.99,e.z);
    diffuseColor.rgb=mix(vec3(.80,.81,.82),vec3(.36,.37,.38),panel);
    metalnessFactor=1.-panel*.75;roughnessFactor=mix(.17,.5,panel);skinCoat=0.;
    float holes=(1.-smoothstep(.004,.012,skinPx))*panel;
    if(holes>0.){vec2 c=vec2(every(turn,.024),every(e.z,.024));diffuseColor.rgb*=1.-.55*holes*(1.-smoothstep(.005,.008,length(c)));}
    float ring=e.z+1.0;if(abs(ring)<.4)seam(ring,aft,.004,.6);
    float split=every(turn+.9,3.77);if(panel>.5&&abs(split)<.4)seam(split,round1,.003,.5);
    ring=e.z+.27;if(abs(ring)<.4)seam(ring,aft,.006,.7);
   }else{
    diffuseColor.rgb=vec3(.11,.115,.12);metalnessFactor=.4;roughnessFactor=.55;skinCoat=0.;
   }
  }else{
   float lip=1.-smoothstep(-1.02,-.995,e.z);
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.81,.82),lip);
   metalnessFactor=mix(metalnessFactor,1.,lip);
   roughnessFactor=mix(roughnessFactor,.17,lip);
   skinCoat=1.-lip;
   float ring=e.z+1.;if(abs(ring)<.4)riveted(ring,aft,turn,round1,.004,.6);
   // Doors of the cowl meet along the keel, held by latches.
   float keel=e.x;
   if(e.y<0.&&e.z>-.2&&abs(keel)<.4){
    seam(keel,vec3(side,0.,0.),.004,.7);
    vec2 latch=vec2(keel,every(e.z,.78));
    float box=max(abs(latch.x)-.045,abs(latch.y)-.09);
    if(abs(box)<.05)seam(box,vec3(side,0.,0.)*sign(latch.x),.003,.5);
   }
   float dirt=(.05+.30*smoothstep(2.6,4.4,e.z)*smoothstep(.2,.9,-out2.y))*streak;
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.085,.07),dirt);
   skinCoat*=1.-dirt;
   skinLean+=far*(aft*sin(e.z*8.+skinNoise(vec2(turn,e.z))*4.)+round1*sin(turn*7.+skinNoise(vec2(e.z,turn))*4.))*.0022*(1.-lip);
  }
 }
 if(body){
  // Nothing crosses the windows.
  float glass=textureLod(panes,(picture-vec2(0.,620.+1707.5*step(1600.,picture.y)))/vec2(3072.,320.),2.).r;
  glass=1.-smoothstep(.0,.12,glass);
  skinTint=mix(vec3(1.),skinTint,glass);skinLean*=glass;
 }
 diffuseColor.rgb*=skinTint;
 // Dirt settles where air and rain do not reach.
 diffuseColor.rgb*=mix(1.,.90+.10*streak,smoothstep(.6,.2,skinShade));
 vec3 lean=(viewMatrix*vec4(transpose(mat3(uToE))*skinLean,0.)).xyz;
 normal=normalize(normal+lean);
 #ifdef USE_CLEARCOAT
  clearcoatNormal=normalize(clearcoatNormal+lean*.8);
 #endif
}
#include <emissivemap_fragment>`;

// Corners get less skylight, and reflect the aircraft instead of the sky.
export const SHADED = `
#include <aomap_fragment>
{
 float seen=saturate(dot(geometryNormal,geometryViewDir));
 reflectedLight.indirectDiffuse*=skinShade;
 reflectedLight.indirectSpecular*=saturate(pow(seen+skinShade,exp2(-16.*material.roughness-1.))-1.+skinShade);
 #ifdef USE_CLEARCOAT
  clearcoatSpecularIndirect*=saturate(pow(seen+skinShade,.45)-1.+skinShade);
 #endif
}`;

export const COAT = `
 #ifdef USE_CLEARCOAT
  material.clearcoat*=skinCoat;
 #endif`;

export async function shadeTexture(type = 'a380') {
  const map = await new THREE.TextureLoader().loadAsync(`flight-sim/models/${type}-shade.webp`);
  map.flipY = false;
  map.anisotropy = 4;
  return map;
}

function rest(shader, frame, map) {
  shader.uniforms.shadeMap = { value: map };
  shader.vertexShader = PLACE + shader.vertexShader.replace('#include <begin_vertex>', place(frame));
}
// These run as the `extra` step of weatherproof(), whose noise functions they use.
export function skinDetail(shader, frame, map) {
  rest(shader, frame, map);
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', `${PLACE}${TOOLS}\nvoid main() {`)
    .replace('#include <emissivemap_fragment>', SKIN)
    .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>${COAT}`)
    .replace('#include <aomap_fragment>', SHADED);
}

// Tyres, wheels and legs. The picture gives the wheels; the rest is painted steel.
const GEAR = `
{
 vec3 n=normalize(vRn);
 vec2 picture=vMapUv*4096.;
 skinPx=max(length(fwidth(vR))*.7,1e-4);
 skinShade=.25+.75*texture2D(shadeMap,vMapUv).r;
 skinLean=vec3(0.);skinTint=vec3(1.);
 float grime=skinNoise(vR.yz*3.)*.5+skinNoise(vR.xy*11.)*.5;
 if(within(picture,vec4(50.,3735.,225.,4005.))){
  float at=length((picture-vec2(138.5,3871.))/vec2(80.,125.));
  float rubber=smoothstep(.665,.69,at);
  diffuseColor.rgb=mix(diffuseColor.rgb*.62*(.75+.35*grime),vec3(.030,.029,.028)*(.8+.6*grime),rubber);
  metalnessFactor=mix(.75,0.,rubber);
  roughnessFactor=mix(.42,.90,rubber);
  if(rubber>.5&&abs(n.x)<.6){
   // Ribbed tread, scuffed grey by the runway.
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.062,.062,.062),.4*grime);
   seam(every(vR.x,.082),vec3(1.,0.,0.),.007,.8);
  }
 }else{
  float grey=dot(diffuseColor.rgb,vec3(.33));
  bool door=picture.x<3100.;
  diffuseColor.rgb=door?diffuseColor.rgb*(.72+.05*grime):mix(vec3(.34,.35,.36),vec3(.56,.57,.58),smoothstep(.05,.4,grey));
  // Grease and hydraulic oil.
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.07,.06,.05),(door?.12:.5)*smoothstep(.45,.75,grime));
  roughnessFactor=mix(.38,.62,grime);metalnessFactor=.25;
 }
 diffuseColor.rgb*=skinTint;
 normal=normalize(normal+(viewMatrix*vec4(transpose(mat3(uToE))*skinLean,0.)).xyz);
}
#include <emissivemap_fragment>`;
export function gearDetail(shader, frame, map) {
  rest(shader, frame, map);
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', `${PLACE}${TOOLS}\nvoid main() {`)
    .replace('#include <emissivemap_fragment>', GEAR)
    .replace('#include <aomap_fragment>', SHADED);
}

// Titanium blades round a dark spinner with a painted spiral. Positions are from the hub.
export function fanDetail(shader) {
  shader.vertexShader = PLACE + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vR=position;vRn=normal;');
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', `${PLACE}\nvoid main() {`)
    .replace('#include <emissivemap_fragment>', `
{
 float out1=length(vR.xy),blade=smoothstep(.535,.56,out1);
 // Brushed along the span, with a brighter worn leading edge.
 float brush=skinNoise(vec2(atan(vR.y,vR.x)*160.,out1*5.));
 vec3 metal=vec3(.55,.56,.585)*(.86+.2*brush);
 float front=1.-smoothstep(-.09,-.055,vR.z);
 metal=mix(metal,vec3(.74),front*.6);
 diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.9)+.012,metal,blade);
 metalnessFactor=mix(.1,.95,blade);
 roughnessFactor=mix(.32,.27+.1*brush,blade);
 // Deep between the blades little light arrives.
 diffuseColor.rgb*=mix(1.,.30+.70*smoothstep(.12,-.10,vR.z),blade);
}
#include <emissivemap_fragment>`);
}
