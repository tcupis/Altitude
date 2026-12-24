import * as THREE from 'three';
import { WindowStrips } from './window-strips.js';
import { GlassWater, pane as makePane, toDeck } from './glass-water.js';

// Weather on the cockpit glass. The drops are simulated (glass-water.js), drawn into a
// flat map of the panes, and bend the view behind them; mist-fine beads fill in between.
// Ice creeps in from the frame, snow settles when parked and breath mists cold glass.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (dt, seconds) => 1 - Math.exp(-dt / seconds);

const vertexShader = `
varying vec3 vP; varying vec3 vN;
uniform vec4 uSun; varying vec4 vSun;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
 vec4 q=uToDeck*(modelMatrix*vec4(position,1.));
 vP=q.xyz; vN=normalize(mat3(uToDeck)*mat3(modelMatrix)*normal);
 gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);
 vSun=projectionMatrix*viewMatrix*vec4(uSun.xyz*10.,1.);
 #include <logdepthbuf_vertex>
}`;

const fragmentShader = `
uniform sampler2D world; uniform vec2 uPixels;
uniform vec4 uFall;  // rain, snow, streaming along the glass, clock
uniform vec4 uCold;  // ice, settled snow, inside mist
uniform sampler2D uDrops, uTrails; // slope, height and cover of the drops; where they lately ran
uniform vec4 uPaneN[6]; // outward normal, and how hard it rains on the pane
uniform vec3 uPaneU[6], uPaneV[6]; // level and rising directions along it
uniform vec4 uPaneAt[6]; // from metres along the pane to its place in the maps
uniform vec4 uPaneIn[6]; // that place
uniform vec4 uDrift[6]; // way the film of water has gone; direction of the airflow
uniform int uPanes;
uniform float uMiddle;
uniform vec3 uAmbient, uSpark;
uniform vec4 uBladeA[2]; // pivot and whether it exists
uniform vec4 uSweep; // position 0-1, direction, seconds per sweep, seconds parked
uniform vec2 uArc;
uniform bool uCurved;
uniform float uReach; // wiper length against the shape it was drawn for
uniform vec4 uHeat;  // glass warmth, hail, night
uniform vec4 uSun;   // towards the sun, strength
uniform vec4 uPanel; // glow, depth, height and left end of the instruments
varying vec4 vSun;
varying vec3 vP; varying vec3 vN;
#include <common>
#include <logdepthbuf_pars_fragment>
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 h3(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yxz+33.33);return fract((q.xxy+q.yzz)*q.zyx);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h1(i),h1(i+vec2(1.,0.)),f.x),mix(h1(i+vec2(0.,1.)),h1(i+vec2(1.,1.)),f.x),f.y);}
float fbm(vec2 p){return vn(p)*.5+vn(p*2.1+3.)*.27+vn(p*4.3+9.)*.15+vn(p*8.9)*.08;}
float ebb(float hi,float lo,float x){return 1.-smoothstep(lo,hi,x);}
// Beads that land, sit and dry or get wiped. xy: slope, z: cover. They gather in
// patches, most are tiny, and the few large ones are not round.
vec3 beads(vec2 p,float size,float amount,float seed,float since,float stretch){
 amount*=.25+1.5*smoothstep(.25,.8,vn(p*17.+seed));
 p.y/=1.+stretch*2.2;
 vec2 cell=floor(p/size);
 vec3 a=h3(cell+seed);
 float pace=(.07+.16*a.x)*(1.+stretch*2.5);
 float life=uFall.w*pace+a.y*13.;
 float born=fract(life);
 vec3 b=h3(cell+seed+floor(life)*1.71);
 if(b.z>amount||born/pace>since)return vec3(0.);
 float r=size*(.09+.31*b.x*b.x*b.x+.05*b.y)*smoothstep(0.,.02,born)*ebb(1.,.78,born);
 vec2 at=(p-(cell+.5+(b.xy-.5)*.46)*size)/max(r,1e-5);
 at.x+=at.y*(b.y-.5)*.5;
 float d=length(at)*(1.+(vn(at*1.1+b.xy*60.)-.5)*.5*b.x);
 float m=ebb(1.,.74,d);
 return vec3(at*m,m);
}
// Hailstones burst and bounce off in a few hundredths of a second.
float hits(vec2 p,float amount){
 float all=0.;
 for(int k=0;k<2;k++){
  vec2 cell=floor(p/.085+float(k)*.5);
  float beat=uFall.w*(6.+float(k)*2.3)+h1(cell+3.)*7.;
  vec3 b=h3(cell+floor(beat)*1.93+float(k)*11.);
  if(b.z>amount*.4)continue;
  float age=fract(beat);
  vec2 at=p-(cell-float(k)*.5+.5+(b.xy-.5)*.7)*.085;
  float d=length(at),ray=.6+.4*sin(atan(at.y,at.x)*(5.+floor(b.x*5.))+b.y*9.);
  all=max(all,max(ebb(.0036,.0012,d)*step(age,.16)*.5,ebb(.011*ray*(.4+age*2.),.0,d)*ebb(.4,.1,age)*.35));
 }
 return all;
}
// Feathers of frost: each crystal has a spine with slanting barbs.
float frost(vec2 p){
 vec2 i=floor(p),f=fract(p),o=vec2(0.),id=vec2(0.);
 float best=9.;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
  vec2 g=vec2(float(x),float(y)),c=i+g;
  vec2 d=g+h3(c+71.).xy-f;
  if(dot(d,d)<best){best=dot(d,d);o=d;id=c;}
 }
 float a=h1(id+5.)*6.2832;
 vec2 dir=vec2(cos(a),sin(a));
 float s=dot(o,dir),c=abs(dot(o,vec2(-dir.y,dir.x)));
 float barb=abs(fract((s+c*.85)*6.5)-.5)*2.;
 return max(ebb(.07,.0,c),smoothstep(.45,.95,barb)*ebb(.75,.05,c));
}
// What the glass mirrors: the glowing instruments, seen mostly in the side panes.
vec3 mirrored(vec3 n){
 vec3 d=normalize(vP),r=reflect(d,n);
 if(r.z>-.05)return vec3(0.);
 vec3 q=vP+r*((uPanel.y-vP.z)/r.z);
 if(q.z<vP.z-3.)return vec3(0.);
 vec2 c=vec2(q.x,q.y-uPanel.z);
 float pitch=uCurved?.088:.17;
 float col=floor(c.x/pitch);
 vec2 f=vec2((fract(c.x/pitch)-.5)*pitch,c.y);
 float span=uCurved?ebb(.042,.026,length(vec2(f.x,(fract(c.y/.088)-.5)*.088)))*ebb(.15,.12,abs(c.y))
  :ebb(.104,.045,abs(f.x))*ebb(.15,.06,abs(c.y));
 if(abs(n.x)>.6)span=.35*smoothstep(uPanel.w-.62,uPanel.w+.2,q.x)*ebb(.2,.0,abs(c.y));
 float pick=abs(n.x)>.6?0.:h1(vec2(col,3.));
 vec3 hue=uCurved?vec3(1.,.86,.62)*.35:c.y>.02&&pick>.4?vec3(.16,.42,.72):vec3(.10,.26,.20);
 return hue*span*step(uPanel.w-.62,q.x)*step(q.x,uPanel.w+1.7);
}
void main(){
 #include <logdepthbuf_fragment>
 // The Cessna's glass has an inner and an outer face. Water is on the outer one.
 if(uCurved&&gl_FrontFacing)discard;
 vec3 n=normalize(vN);
 bool side=abs(n.x)>.72;
 // Which pane this is, and where on it, in metres.
 int k=0; float best=-9.;
 for(int i=0;i<6;i++){
  if(i>=uPanes)break;
  float fit=abs(dot(n,uPaneN[i].xyz));
  if(abs(uPaneN[i].x)>.02&&uPaneN[i].x*(vP.x-uMiddle)<0.)fit-=5.;
  if(fit>best){best=fit;k=i;}
 }
 vec3 T=uPaneU[k],B=uPaneV[k];
 vec2 p=vec2(dot(vP,T),dot(vP,B));
 vec2 drift=uDrift[k].xy;
 float ahead=uFall.z;
 // Seconds since a wiper last crossed this point.
 float since=900.;
 float body=0.,ridge=0.,lines=0.,push=0.,pushWay=0.;
 if(!side)for(int i=0;i<2;i++){
  if(uBladeA[i].w<.5)continue;
  vec3 o=vP-uBladeA[i].xyz;
  if(abs(dot(o,n))>.03)continue;
  vec2 q=vec2(dot(o,T),dot(o,B));
  float r=length(q)/uReach,angle=(atan(q.x,q.y)-uArc.x)/(uArc.y-uArc.x);
  if(r<.10||r>.445||angle<0.||angle>1.)continue;
  float gap=uSweep.y>0.?uSweep.x-angle:angle-uSweep.x;
  // Behind the blade on this stroke, or left from the stroke before.
  if(gap>=0.)since=gap;
  else since=uSweep.y>0.?uSweep.x+angle:2.-uSweep.x-angle;
  // The rest before this stroke counts only where the blade has yet to reach.
  since=since*uSweep.z+(uSweep.y>0.&&gap>=0.?0.:uSweep.w);
  ridge=ebb(.012,.0,abs(r-.442))*.5;
  // Fine arcs of water left by the rubber, drying within a second or two.
  lines=smoothstep(.58,.82,vn(vec2(r*430.,angle*2.5+floor(uFall.w*.4))))*.6+smoothstep(.66,.9,vn(vec2(r*95.,4.)))*.7;
  // The bow wave in front of a moving blade.
  if(uSweep.w<=0.||uSweep.y>0.){
   float before=-gap*(uArc.x-uArc.y)*r;
   push=smoothstep(0.,.0025,before)*ebb(.016*(.5+vn(vec2(r*60.,uFall.w*5.))),.004,before);
   pushWay=-uSweep.y*(before-.006)/.007;
  }
 }
 float rain=uPaneN[k].w,snow=uFall.y;
 vec3 w=vec3(0.);
 float wet=0.,film=0.;
 if(rain>.003){
  float refill=clamp(since*(.35+rain*1.5),0.,1.);
  // Fine beads, too small to follow one by one, except where a drop has just run.
  vec2 at=clamp(p*uPaneAt[k].xy+uPaneAt[k].zw,uPaneIn[k].xy,uPaneIn[k].zw);
  float trail=texture2D(uTrails,at).r;
  float scale=mix(1.,.55,ahead);
  vec3 a=beads(p,.0062*scale,(.14+rain*.42),1.,since,0.)*(1.-.5*ahead);
  vec3 b=beads(p+.31,.0105*scale,(rain*.55-.02),17.,since,0.)*(1.-.4*ahead);
  w=a;
  if(b.z>w.z){w=b;body=.45;}
  w*=1.-smoothstep(.05,.55,trail)*.92;
  // The simulated drops lie over them.
  vec4 drop=texture2D(uDrops,at);
  if(drop.a>.02){
   vec3 d=vec3((drop.rg/drop.a-.5)*2.*drop.a,drop.a);
   float size=drop.b/drop.a;
   if(d.z>w.z*.6){w=d;body=mix(.55,1.,size);}
  }
  film=smoothstep(.15,.9,trail)*(1.-drop.a)*smoothstep(.0,1.5,since);
  wet=clamp((rain-.35)*1.3,0.,1.)*refill;
 }
 float damp=min(1.,rain*3.+snow*2.);
 if(push>0.){push*=damp;if(push>w.z){w=vec3(pushWay,.2,push);body=1.;}}
 vec2 uv=gl_FragCoord.xy/uPixels;
 // Slope of the drops, on screen.
 vec3 slope=(viewMatrix*vec4(T*w.x+B*w.y,0.)).xyz;
 float sheet=wet*(.35+.65*fbm((p-drift)*vec2(17.,9.)));
 vec2 ripple=(vec2(fbm((p-drift)*24.),fbm((p-drift)*24.+vec2(9.,4.)))-.5)*(.035*sheet+.045*film);
 // A drop is a tiny lens: it shows the scene beyond it upside down.
 vec3 seen=textureLod(world,clamp(uv-slope.xy*vec2(uPixels.y/uPixels.x,1.)*(uCurved?.10:.16)*(.7+.9*body)+ripple,.002,.998),w.z>.02?1.6:1.2+sheet).rgb;
 // Part of the light still comes straight through, so a drop is never a black dot.
 seen=mix(seen,textureLod(world,uv,2.5).rgb,.45-.30*body);
 float rim=w.z*smoothstep(.35,1.,length(w.xy));
 float glint=smoothstep(.55,.95,w.y)*w.z*.25;
 vec3 past=textureLod(world,uv,2.).rgb;
 seen=mix(seen,max(seen,past*1.04),uHeat.z);
 vec3 drop=seen*(1.-.42*rim*(1.-.85*uHeat.z))+uAmbient*(.01+glint*.75)+uSpark*w.z*(.012+.05*glint);
 // Clear in the middle, with the bending strongest at the edge. Specks hardly show.
 float cover=max(w.z*mix(.40,.62+.34*rim+glint,body)*(1.-.4*uHeat.z)*(1.-.2*ahead),max(sheet*.55,film*.45));
 vec3 colour=drop;
 // Streaks behind the wiper, and a greasy smear when there is little to wipe.
 float fresh=ebb(1.7,.0,since)*step(since,60.);
 float smear=fresh*lines*mix(.16,.34,damp)+fresh*ebb(.35,.05,rain)*.06*step(.01,rain);
 if(smear>w.z){colour=textureLod(world,uv+vec2(lines-.5,0.)*.006,2.6).rgb*.95+uAmbient*.06;}
 cover=max(cover,smear);
 // Flakes strike, cling for a moment as slush and melt.
 if(snow>.003){
  vec3 f=beads(p+.17,.009,snow*.20,41.,since,ahead*.4);
  vec3 g=beads(p+.53,.018,snow*.12,57.,since,ahead*.4);
  // Ragged clumps of crystals, melting to a clear wet patch at the edge.
  float flake=max(f.z,g.z);
  flake*=smoothstep(.18,.75,vn(p*620.)*.6+vn(p*1500.)*.35+flake*.35);
  vec3 slush=uAmbient*.72+seen*.3+uSpark*.02;
  colour=mix(colour,slush,flake);
  cover=max(cover,flake*.6);
 }
 // Distance in from the frame: ice and snow begin at the edges.
 float edge=uCurved
  ?min(smoothstep(.0,.30,.62-abs(vP.x+.22)),smoothstep(-.05,.28,vP.y-.0))
  :min(smoothstep(-.42,-.16,vP.y),ebb(.34,.16,vP.y));
 // Warm air and heating films clear the glass: all over on the A380, upwards from
 // the vents at the foot of the Cessna's windscreen.
 float reach=uHeat.x*.62;
 float warmth=uCurved?(side?0.:ebb(reach+.02,reach-.12,length(vec2(vP.x*.62,vP.y+.02))+(fbm(p*9.)-.5)*.16+(fbm(p*38.)-.5)*.06)*step(.02,uHeat.x)):uHeat.x*(.55+.45*edge);
 if(uCold.y>.004&&!side){
  float lumps=fbm(p*23.)*.6+fbm(p*71.)*.25;
  float pile=uCold.y*1.5-(uCurved?vP.y+.05:vP.y+.42)*3.6*(1.-uCold.y*.8);
  float drift=smoothstep(.40,.62,pile+lumps-.28)*smoothstep(2.,14.,since);
  colour=mix(colour,uAmbient*(.80+.25*lumps)+uSpark*.03,drift);
  cover=max(cover,drift*.985);
 }
 if(uCold.x>.004){
  vec2 bend=p+(vec2(fbm(p*14.),fbm(p*14.+7.))-.5)*.04;
  float ferns=frost(bend*24.)*.55+frost(bend*61.+3.)*.4+frost(bend*140.+9.)*.25;
  float growth=uCold.x*1.75-edge*(1.15-uCold.x*.45)+(fbm(p*11.)-.5)*.7-warmth*2.4;
  float ice=smoothstep(.02,.95,growth+ferns*.22-.05);
  float clear=since<60.?.75:1.;
  vec3 fog=textureLod(world,clamp(uv+(ferns-.5)*.03,.002,.998),5.).rgb;
  vec3 white=fog*.55+uAmbient*(.20+.26*ferns)+uSpark*(.01+.03*ferns);
  // The sun lights the crystals from behind.
  white+=vec3(1.,.86,.66)*uSun.w*pow(max(dot(normalize(vP),uSun.xyz),0.),5.)*(.15+.6*ferns);
  colour=mix(colour,white,ice);
  cover=max(cover,ice*(.74+.22*ferns)*clear);
 }
 if(uCold.z>.004){
  float breath=(uCold.z*(1.15-edge)-warmth*1.2)+(fbm(p*6.)-.5)*.35*uCold.z;
  float mist=smoothstep(.15,.95,breath)*.85;
  vec3 blur=textureLod(world,uv,4.5).rgb*.86+uAmbient*.10;
  colour=mix(colour,blur,mist*(1.-w.z*.5));
  cover=max(cover,mist);
 }
 cover=max(cover,ridge*rain*.5);
 if(uHeat.y>.004){
  float h=hits(p,uHeat.y);
  colour=mix(colour,uAmbient*1.25+uSpark*.12+seen*.2,h);
  cover=max(cover,h*.95);
 }
 // Light added by the glass itself: reflections, and sun caught in dust, finger
 // marks and fine scratches.
 vec3 added=vec3(0.);
 if(uPanel.x>.004)added+=(mirrored(side?vec3(sign(n.x),0.,n.z*.4):n)+.35*mirrored(normalize(n+vec3(0.,.012,.012))))*uPanel.x*(1.-cover*.7);
 if(uSun.w>.004){
  vec3 v=normalize(vP);
  float g=max(dot(v,uSun.xyz),0.);
  if(g>.2){
   float open=uSun.w;
   vec2 sunAt=vSun.xy/max(vSun.w,.001)*.5+.5;
   // Cloud or a hill in front of the sun takes the glare away.
   if(vSun.w>0.&&sunAt.x>0.&&sunAt.x<1.&&sunAt.y>0.&&sunAt.y<1.)
    open*=smoothstep(.7,2.6,dot(textureLod(world,sunAt,2.).rgb,vec3(.3333)));
   float grime=smoothstep(.42,.80,fbm(p*vec2(7.,4.)+3.))*.8+smoothstep(.62,.8,vn(p*vec2(19.,160.)))*smoothstep(.5,.7,vn(p*5.))*.8;
   float dust=step(.986,h1(floor(p*720.)))*(.4+.6*h1(floor(p*720.)+9.));
   // Scratches show only where they lie square to the light, as rings about the sun.
   vec3 off=normalize(v-uSun.xyz*dot(v,uSun.xyz)+1e-5);
   vec2 round=normalize(vec2(dot(off,T),dot(off,B))+1e-5);
   float scratch=0.;
   for(int k=0;k<3;k++){
    float t=h1(vec2(float(k),7.))*3.1416+float(k)*1.1;
    vec2 dir=vec2(cos(t),sin(t)),across=vec2(-dir.y,dir.x);
    vec2 sp=vec2(dot(p,dir),dot(p,across));
    float facing=pow(1.-abs(dot(round,dir)),5.);
    float id=floor(sp.y*330.);
    scratch+=step(.80,h1(vec2(id,float(k)+floor(sp.x*9.+h1(vec2(id,1.))*9.))))*ebb(.32,.0,abs(fract(sp.y*330.)-.5))*facing;
   }
   float g2=g*g,g8=g2*g2*g2*g2;
   added+=vec3(1.,.90,.74)*open*(g8*.035+pow(g,40.)*.07+grime*(g8*.055+pow(g,30.)*.09)+dust*g8*.16+scratch*g8*g8*.20);
  }
 }
 // Colour is already weighted by cover, so reflections can add to clear glass.
 if(cover<.004&&added.r+added.g+added.b<.0015)discard;
 gl_FragColor=vec4(colour*cover+added,cover);
}`;

// Wiper sweep from its parked place low on the glass.
const ARC = [1.42, -0.6];
// Texels to the metre on the panes in front of the pilots, and on the others.
const FINE = 820,
  COARSE = 430,
  MARGIN = 4,
  DROPS = 1800;

// One square per drop, laid along the way it runs: round at the nose, drawn out behind.
const dropVertex = `
attribute vec4 drop; attribute vec4 motion;
uniform vec2 uSize; uniform vec4 uPlace[6]; uniform vec4 uKeep[6]; uniform float uTail;
varying vec2 vQ; varying vec4 vWay; varying vec4 vKeep; varying float vSeed;
void main(){
 int k=int(motion.z+.5);
 float speed=length(motion.xy),r=drop.z*(uTail>0.?1.:1.3);
 vec2 way=speed>1e-4?motion.xy/speed:vec2(0.,-1.);
 // Water on the move is stretched by its speed; at rest it only sags.
 float tail=uTail>0.?1.+speed*uTail/max(r,1e-4):1.+min(3.2,speed*2.6+.12*drop.w);
 vQ=position.xy;
 vec2 at=drop.xy+way*r*(position.y>0.?1.:-tail)+vec2(-way.y,way.x)*r*position.x*(1.-.12*min(speed,1.));
 vWay=vec4(way,drop.z,tail); vSeed=drop.w; vKeep=uKeep[k];
 gl_Position=vec4((at*uPlace[k].xy+uPlace[k].zw)*2.-1.,0.,1.);
}`;
const dropFragment = `
uniform vec2 uSize;
varying vec2 vQ; varying vec4 vWay; varying vec4 vKeep; varying float vSeed;
void main(){
 vec2 uv=gl_FragCoord.xy/uSize;
 if(any(lessThan(uv,vKeep.xy))||any(greaterThan(uv,vKeep.zw)))discard;
 // No two are the same shape: a lobed outline, slimmer towards the tail.
 float a=atan(vQ.x,vQ.y),slim=vQ.y<0.?mix(1.,1.+.5*min(1.,vWay.w-1.),-vQ.y):1.;
 vec2 q=vec2(vQ.x*slim,vQ.y);
 float lobe=1.+.10*sin(a*2.+vSeed*40.)+.07*sin(a*3.+vSeed*90.);
 float d=length(q)*lobe*1.08;
 float m=1.-smoothstep(.78,1.,d);
 if(m<.004)discard;
 vec2 s=normalize(q+1e-5)*d*d;
 vec2 slope=vWay.xy*s.y+vec2(-vWay.y,vWay.x)*s.x;
 gl_FragColor=vec4((slope*.5+.5)*m,smoothstep(.0008,.0032,vWay.z)*m,m);
}`;
const trailFragment = `
uniform vec2 uSize;
varying vec2 vQ; varying vec4 vWay; varying vec4 vKeep; varying float vSeed;
void main(){
 vec2 uv=gl_FragCoord.xy/uSize;
 if(any(lessThan(uv,vKeep.xy))||any(greaterThan(uv,vKeep.zw)))discard;
 gl_FragColor=vec4(1.-smoothstep(.5,1.,abs(vQ.x)));
}`;

export class Windscreen {
  constructor() {
    this.uniforms = {
      uToDeck: { value: new THREE.Matrix4() },
      world: { value: null },
      uPixels: { value: new THREE.Vector2(1, 1) },
      uFall: { value: new THREE.Vector4() },
      uCold: { value: new THREE.Vector4() },
      uDrops: { value: null },
      uTrails: { value: null },
      uPaneN: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
      uPaneU: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
      uPaneV: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
      uPaneAt: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
      uPaneIn: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
      uDrift: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
      uPanes: { value: 0 },
      uMiddle: { value: 0 },
      uAmbient: { value: new THREE.Vector3() },
      uSpark: { value: new THREE.Vector3() },
      uBladeA: { value: [new THREE.Vector4(), new THREE.Vector4()] },
      uSweep: { value: new THREE.Vector4(0, 1, 1, 900) },
      uArc: { value: new THREE.Vector2(...ARC) },
      uCurved: { value: false },
      uReach: { value: 1 },
      uHeat: { value: new THREE.Vector4() },
      uSun: { value: new THREE.Vector4(0, 1, 0, 0) },
      uPanel: { value: new THREE.Vector4(0, -0.66, -0.36, 0) },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: 'uniform mat4 uToDeck;' + vertexShader,
      fragmentShader,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.panes = new Map();
    this.waters = new Map();
    this.outlines = new Map();
    this.toView = new THREE.Matrix4();
    this.strips = new WindowStrips();
    this.makeBrushes();
    this.wiper = { angle: ARC[0], sweep: 0, way: 1, parked: 900, rate: 0 };
    this.rain = this.snow = this.ice = this.pile = this.mist = this.warm = this.hail = 0;
    this.active = false;
  }
  makeBrushes() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const name of ['drop', 'motion']) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(DROPS * 4), 4).setUsage(THREE.DynamicDrawUsage));
    const shared = { uSize: { value: new THREE.Vector2() }, uPlace: this.uniforms.uPaneAt, uKeep: this.uniforms.uPaneIn };
    const brush = (fragment, tail, options) =>
      new THREE.ShaderMaterial({ uniforms: { ...shared, uTail: { value: tail } }, vertexShader: dropVertex, fragmentShader: fragment, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, side: THREE.DoubleSide, ...options });
    this.brush = {
      size: shared.uSize,
      geometry: g,
      drops: brush(dropFragment, 0, { blendDst: THREE.OneMinusSrcAlphaFactor }),
      trails: brush(trailFragment, 0.02, { blendDst: THREE.OneFactor, blendEquation: THREE.MaxEquation }),
      // Trails dry by taking a little away everywhere.
      dry: new THREE.ShaderMaterial({ vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'void main(){gl_FragColor=vec4(5./255.);}', transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.ReverseSubtractEquation, side: THREE.DoubleSide }),
      camera: new THREE.Camera(),
      scene: new THREE.Scene(),
      owed: 0,
      lapse: 0,
    };
    this.brush.mesh = new THREE.Mesh(g, this.brush.drops);
    this.brush.mesh.frustumCulled = false;
    this.brush.scene.add(this.brush.mesh);
    const square = new THREE.BufferGeometry();
    square.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    square.setIndex([0, 1, 2, 0, 2, 3]);
    this.brush.wash = new THREE.Mesh(square, this.brush.dry);
    this.brush.wash.frustumCulled = false;
    this.brush.scene.add(this.brush.wash);
  }
  /** The panes as flat rectangles, side by side in one picture. */
  layPanes(cockpit, glass) {
    const { screen } = cockpit.userData;
    let list, middle;
    if (screen) {
      middle = screen.centre;
      list = screen.panes.map((corners) => {
        const [a, b, c, d] = corners.map((q) => new THREE.Vector3(...q)),
          n = c.clone().sub(a).cross(d.clone().sub(b));
        if (n.dot(a.clone().sub(new THREE.Vector3(middle, 0, 0))) < 0) n.negate();
        return makePane(n.toArray(), corners);
      });
    } else {
      // The Cessna's glass is one curved shell: a front pane and two sides.
      const points = [[], [], []], sides = [], q = new THREE.Vector3(), n = new THREE.Vector3(), box = new THREE.Box3();
      cockpit.updateWorldMatrix(true, false);
      const inverse = cockpit.matrixWorld.clone().invert();
      for (const g of glass) {
        const { position, normal } = g.geometry.attributes,
          m = inverse.clone().multiply(g.matrixWorld);
        for (let i = 0; i < position.count; i++) {
          q.fromBufferAttribute(position, i).applyMatrix4(m);
          n.fromBufferAttribute(normal, i).transformDirection(m);
          if (q.z > (Math.abs(n.x) > 0.72 ? 0.9 : 0)) continue; // not the rear windows
          box.expandByPoint(q);
          (Math.abs(n.x) > 0.72 ? sides : points[0]).push(q.toArray());
        }
      }
      middle = (box.min.x + box.max.x) / 2 || 0;
      for (const p of sides) points[p[0] > middle ? 1 : 2].push(p);
      if (!points[0].length) points[0] = [[-1, 0, -1], [1, 0.6, 0]];
      list = [makePane([0, 0.62, -0.78], points[0])];
      for (const [i, x] of [[1, 1], [2, -1]]) if (points[i].length) list.push(makePane([x, 0, 0], points[i]));
    }
    // Shelves: the front panes in the first row, the rest below them.
    const fine = (p) => Math.abs(p.n[0]) < 0.72,
      places = [];
    let [x, y, high, width] = [0, 0, 0, 0];
    for (const k of list.map((_, i) => i).sort((a, b) => fine(list[b]) - fine(list[a]))) {
      const p = list[k], scale = fine(p) ? FINE : COARSE,
        w = Math.ceil((p.high[0] - p.low[0]) * scale) + 2 * MARGIN, h = Math.ceil((p.high[1] - p.low[1]) * scale) + 2 * MARGIN;
      if (x && x + w > 1900) [x, y, high] = [0, y + high, 0];
      places[k] = { x: x + MARGIN, y: y + MARGIN, w: w - 2 * MARGIN, h: h - 2 * MARGIN, scale };
      x += w;
      high = Math.max(high, h);
      width = Math.max(width, x);
    }
    return { list, places, width, height: y + high, middle, water: new GlassWater(list, { most: DROPS }) };
  }
  /** Draws the drops into their maps. Call before the glass itself is drawn. */
  paint(renderer) {
    const { set, brush } = this;
    if (!set || !this.active) return;
    const { water, width, height } = set;
    const target = () => new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    if (!this.maps || this.maps.width !== width || this.maps.height !== height) {
      this.maps?.drops.dispose();
      this.maps?.trails.dispose();
      this.maps = { width, height, drops: target(), trails: target(), fresh: true };
      this.uniforms.uDrops.value = this.maps.drops.texture;
      this.uniforms.uTrails.value = this.maps.trails.texture;
    }
    const { maps } = this,
      raining = water.count > 0;
    if (!raining && maps.empty) return;
    maps.empty = !raining && brush.owed < 0.01;
    const { drop, motion } = brush.geometry.attributes;
    for (let i = 0; i < water.count; i++) {
      drop.array.set([water.x[i], water.y[i], water.r[i], water.seed[i]], i * 4);
      motion.array.set([water.vx[i], water.vy[i], water.of[i], 0], i * 4);
    }
    drop.needsUpdate = motion.needsUpdate = true;
    brush.geometry.instanceCount = water.count;
    brush.size.value.set(width, height);
    const before = renderer.getRenderTarget(),
      { autoClear } = renderer,
      colour = renderer.getClearColor(new THREE.Color()),
      alpha = renderer.getClearAlpha();
    renderer.autoClear = false;
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(maps.trails);
    if (maps.fresh) renderer.clear(true, false, false);
    maps.fresh = false;
    // Five steps of 255 at a time: a trail is gone in about four seconds, wiped or dry.
    const washes = Math.min(4, Math.floor(brush.owed / 0.08));
    brush.owed -= washes * 0.08;
    brush.mesh.visible = false;
    brush.wash.visible = true;
    for (let i = 0; i < washes; i++) renderer.render(brush.scene, brush.camera);
    brush.wash.visible = false;
    brush.mesh.visible = raining;
    brush.mesh.material = brush.trails;
    brush.trails.uniforms.uTail.value = clamp(brush.lapse, 0.004, 0.12);
    brush.lapse = 0;
    renderer.render(brush.scene, brush.camera);
    renderer.setRenderTarget(maps.drops);
    renderer.clear(true, false, false);
    brush.mesh.material = brush.drops;
    renderer.render(brush.scene, brush.camera);
    renderer.setRenderTarget(before);
    renderer.setClearColor(colour, alpha);
    renderer.autoClear = autoClear;
  }
  /** The graphics context came back empty, and the maps with it. */
  restored() {
    if (this.maps) Object.assign(this.maps, { fresh: true, empty: false });
  }
  /** Gives the maps back while nobody looks through the glass. */
  release() {
    this.maps?.drops.dispose();
    this.maps?.trails.dispose();
    this.maps = null;
  }
  // The edges of the glass, as pairs of points in the cockpit's frame.
  outline(cockpit, glass) {
    const edges = [], seen = new Set(), at = new THREE.Vector3();
    cockpit.updateWorldMatrix(true, false);
    const inverse = cockpit.matrixWorld.clone().invert(), m = new THREE.Matrix4();
    for (const g of glass) {
      const { position } = g.geometry.attributes, { index } = g.geometry;
      m.multiplyMatrices(inverse, g.matrixWorld);
      // Points a few centimetres apart count as one: the margin of view() covers that.
      const point = (i) => at.fromBufferAttribute(position, i).applyMatrix4(m).toArray().map((v) => Math.round(v / 0.04) * 0.04);
      for (let i = 0, n = index?.count ?? position.count; i < n; i += 3) {
        const p = [0, 1, 2].map((k) => point(index ? index.getX(i + k) : i + k));
        for (let k = 0; k < 3; k++) {
          const ends = [p[k], p[(k + 1) % 3]].sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]), key = ends.join();
          if (seen.has(key) || String(ends[0]) === String(ends[1])) continue;
          seen.add(key);
          edges.push(...ends[0], ...ends[1]);
        }
      }
    }
    return new Float32Array(edges);
  }
  // Where the windows are in the picture: see WindowStrips. null while that is not known.
  view(camera) {
    const edges = this.outlines.get(this.deck);
    if (!edges?.length) return null;
    camera.updateMatrixWorld();
    this.toView.multiplyMatrices(camera.matrixWorldInverse, this.deck.matrixWorld);
    return this.strips.update(edges, this.toView, camera.projectionMatrix);
  }
  /** Finds the glass in a flight deck and lays the weather over it. */
  fit(cockpit, type, curved) {
    const jet = type === 'a380';
    if (this.deck === cockpit && this.curved === curved) return;
    this.deck = cockpit;
    this.curved = curved;
    this.jet = jet;
    this.type = type;
    this.uniforms.uCurved.value = curved;
    if (!this.panes.has(cockpit) || curved) {
      this.panes.get(cockpit)?.removeFromParent();
      const holder = new THREE.Group();
      holder.name = 'Weather on the glass';
      const glass = [];
      cockpit.traverseVisible((o) => {
        if (o.isMesh && (o.material?.userData.window || o.material?.name === 'Glass_MAT')) glass.push(o);
      });
      for (const g of glass) {
        const pane = new THREE.Mesh(g.geometry, this.material);
        pane.frustumCulled = false;
        pane.renderOrder = 5;
        // Sits exactly where the glass does, whatever the glass hangs from.
        g.updateWorldMatrix(true, false);
        pane.matrixAutoUpdate = false;
        pane.matrix.copy(g.matrixWorld);
        holder.add(pane);
      }
      if (jet) this.makeWipers(holder, cockpit.userData.screen);
      cockpit.add(holder);
      this.panes.set(cockpit, holder);
      this.waters.set(cockpit, this.layPanes(cockpit, glass));
      this.outlines.set(cockpit, this.outline(cockpit, glass));
    }
    const set = (this.set = this.waters.get(cockpit)),
      { uniforms: u } = this;
    u.uPanes.value = set.list.length;
    u.uMiddle.value = set.middle;
    set.list.forEach((p, k) => {
      const a = set.places[k];
      u.uPaneN.value[k].set(...p.n, 0);
      u.uPaneU.value[k].set(...p.u);
      u.uPaneV.value[k].set(...p.v);
      u.uPaneAt.value[k].set(a.scale / set.width, a.scale / set.height, (a.x - p.low[0] * a.scale) / set.width, (a.y - p.low[1] * a.scale) / set.height);
      u.uPaneIn.value[k].set(a.x / set.width, a.y / set.height, (a.x + a.w) / set.width, (a.y + a.h) / set.height);
    });
    this.blades = jet
      ? this.pivots.map((at) => {
          const of = set.list.findIndex((p) => Math.abs(p.n[0]) < 0.72 && p.n[0] * (at.x - set.middle) > 0),
            p = set.list[of],
            along = (d) => at.x * d[0] + at.y * d[1] + at.z * d[2];
          return { of, x: along(p.u), y: along(p.v), load: 0 };
        })
      : null;
    if (this.maps) this.maps.fresh = true;
    this.holder = this.panes.get(cockpit);
    this.uniforms.uBladeA.value.forEach((v, i) => (jet ? v.set(...this.pivots[i].toArray(), 1) : v.set(0, 0, 0, 0)));
    this.reset();
  }
  makeWipers(holder, screen) {
    this.uniforms.uReach.value = screen.reach;
    const black = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.62, metalness: 0.3 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x4a4f54, roughness: 0.35, metalness: 0.8 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x060607, roughness: 0.9 });
    this.pivots = [];
    this.arms = [-1, 1].map((side) => {
      // A little above the sill, on the plane of this pane.
      const off = screen.pivots[side < 0 ? 0 : 1],
        rise = 0.03,
        at = new THREE.Vector3(
          screen.centre + off,
          screen.sill[0] + rise,
          screen.sill[1] + Math.abs(off) * screen.across[1] + (rise * screen.up[1]) / screen.up[0],
        );
      this.pivots.push(at);
      const across = new THREE.Vector3(screen.across[0], 0, side * screen.across[1]).normalize(),
        up = new THREE.Vector3(0, screen.up[0], screen.up[1]);
      up.addScaledVector(across, -up.dot(across)).normalize();
      const out = new THREE.Vector3().crossVectors(across, up);
      const base = new THREE.Group();
      base.matrixAutoUpdate = false;
      base.matrix.makeBasis(across, up, out).setPosition(at.clone().addScaledVector(out, -0.012));
      const arm = new THREE.Group();
      const bar = (w, length, d, dx, y, z, m) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, length, d), m);
        mesh.position.set(dx, y, z);
        arm.add(mesh);
      };
      // A tapered arm with its spring, the bridge that presses the blade, and the rubber.
      const taper = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0068, 0.262, 10), black);
      taper.scale.z = 0.55;
      taper.position.set(0, 0.131, -0.010);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.014, 0.012, 18), black);
      hub.rotation.x = Math.PI / 2;
      hub.position.z = -0.008;
      const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.0026, 0.0026, 0.075, 8), steel);
      spring.position.set(0, 0.062, -0.0165);
      arm.add(taper, hub, spring);
      bar(0.0055, 0.20, 0.004, 0, 0.272, -0.0075, black);
      for (const y of [0.178, 0.272, 0.366]) bar(0.010, 0.012, 0.008, 0, y, -0.0045, black);
      bar(0.0042, 0.342, 0.0026, 0, 0.272, -0.0012, steel);
      bar(0.0026, 0.345, 0.009, 0, 0.272, 0.0045, rubber);
      arm.scale.setScalar(screen.reach);
      base.add(arm);
      holder.add(base);
      return arm;
    });
  }
  reset() {
    this.fresh = true;
  }
  /** wiper: 0 automatic, 1 off, 2 slow, 3 fast. Runs in every view, so the outside matches. */
  update(s, env, dt) {
    const { wx, rainShare = 0, daylight = 1, flash = 0, spark, splash = 0, hail = 0, sun, glare = 0 } = env;
    const ias = s.ias || 0,
      jet = this.jet,
      fighter = this.type === 'f16';
    const falling = wx ? wx.precip * rainShare : 0,
      frozen = wx ? clamp(wx.snow, 0, 1) : 0;
    const inCloud = wx && s.alt > wx.base && s.alt < wx.base + wx.thickness ? wx.cover : 0;
    const warm = clamp(((wx?.actualTemp ?? 10) + 1) / 3, 0, 1);
    const blast = jet || fighter ? 0 : (s.rpm || 0) * 26,
      speed = ias + blast;
    // The air over the glass and the push of gravity and movement, in deck axes.
    const { sense } = s,
      air = toDeck(sense?.air || [-ias * 0.514, 0, 0]),
      felt = toDeck(sense?.felt || [0, 0, 9.8]);
    air[2] += blast * 0.514;
    // The propeller's wash turns as it comes back.
    if (blast) air[0] += Math.min(3, blast * 0.07);
    const [pitch, bank] = [s.pitch || 0, s.roll || 0].map((v) => (v * Math.PI) / 180),
      down = toDeck([-Math.sin(pitch), Math.cos(pitch) * Math.sin(bank), Math.cos(pitch) * Math.cos(bank)]);
    // Each pane takes the rain that drives against it: more ahead the faster it goes and on
    // the side towards the wind, little in the lee. Fast air carries the drops round the nose.
    const { set } = this,
      shed = jet || fighter ? 1 - 0.5 * clamp((ias - 220) / 110, 0, 1) : 1,
      melting = frozen * clamp(this.warm * 1.2, 0, 1) * 0.35;
    let rain = 0,
      snow = 0;
    set.list.forEach((p, k) => {
      const facing = Math.min(2.6, GlassWater.exposure(p, air, down)) * shed,
        front = Math.abs(p.n[0]) < 0.72,
        amount = falling * facing + (front ? splash * 14 : splash * 5);
      const goal = clamp(Math.sqrt(1 - Math.exp((-amount * (1 - frozen + melting)) / 9)) + inCloud * warm * 0.16, 0, 1);
      p.rain = this.fresh ? goal : p.rain + (goal - p.rain) * ease(dt, 0.8);
      p.wet = this.fresh ? goal : p.wet + (goal - p.wet) * ease(dt, goal > p.wet ? 1.5 : 7 / (1 + speed / 50));
      this.uniforms.uPaneN.value[k].w = p.wet;
      if (!front) return;
      rain = Math.max(rain, goal);
      snow = Math.max(snow, clamp(Math.sqrt(1 - Math.exp((-amount * frozen) / 2.2)), 0, 1));
    });
    // Heating films warm the A380's panes. The Cessna's defroster needs a running engine.
    const heating = s.windowHeat && (jet || fighter ? s.electrical : (s.rpm || 0) > 0.2);
    const iceGoal = clamp((s.ice || 0) * 1.9, 0, 1);
    const damp = wx ? clamp((wx.humidity - 86) / 12, 0, 1) * clamp((17 - wx.actualTemp) / 10, 0, 1) : 0;
    const mistGoal = damp * (jet || fighter ? 0.55 : clamp(0.72 - (s.rpm || 0) * 0.35 - ias / 120, 0, 1));
    if (this.fresh) this.warm = heating ? 1 : 0;
    this.warm = clamp(this.warm + dt * (heating ? (jet || fighter ? 1 / 22 : 1 / 45) : -1 / 80), 0, 1);
    const heat = this.warm * (jet || fighter ? 1 : 0.5);
    this.hail += (hail - this.hail) * ease(dt, 1);
    const fresh = this.fresh;
    if (this.fresh) {
      Object.assign(this, { rain, snow, ice: iceGoal, mist: mistGoal, pile: s.grounded && speed < 30 ? snow * (1 - heat) * 0.8 : 0 });
      this.fresh = false;
    }
    this.rain += (rain - this.rain) * ease(dt, rain > this.rain ? 1.5 : 7 / (1 + speed / 50));
    this.snow += (snow - this.snow) * ease(dt, 1.5);
    this.ice += (iceGoal - this.ice) * ease(dt, 6);
    this.mist += (mistGoal - this.mist) * ease(dt, 12);
    const gone = heat * 0.02 + Math.max(0, speed - 30) * 0.004 + (warm > 0.9 ? 0.03 : 0);
    this.pile = clamp(this.pile + dt * (snow * 0.012 - gone), 0, 1);
    // Wipers.
    const w = this.wiper;
    const mode = s.wipers || 0;
    const load = Math.max(this.rain, this.snow * 0.9);
    const wanted = !jet || !s.electrical || ias > 235 ? 0 : mode === 1 ? 0 : mode === 2 ? 1 : mode === 3 ? 2 : load > 0.62 ? 2 : load > 0.13 ? 1 : 0;
    const period = wanted === 2 ? 0.42 : 0.72;
    if (w.parked > 0) {
      w.parked += dt;
      // Slow speed rests between strokes when the rain is light.
      const rest = wanted === 2 ? 0 : mode === 0 ? clamp(2.6 - load * 5, 0, 2.2) : 0.25;
      if (wanted && w.parked > rest) {
        w.rest = w.parked;
        w.parked = 0;
        w.way = 1;
        w.beat = true;
      }
    }
    if (w.parked === 0) {
      w.rate = period;
      w.sweep += (w.way * dt) / period;
      if (w.sweep >= 1) {
        w.sweep = 1 - (w.sweep - 1);
        w.way = -1;
        w.beat = true;
      } else if (w.sweep <= 0) {
        w.sweep = 0;
        w.way = -1;
        w.parked = 1e-3;
      }
    }
    const was = w.angle;
    w.angle = ARC[0] + (ARC[1] - ARC[0]) * w.sweep;
    this.wiping = w.parked && w.parked > 3 ? 0 : wanted;
    // The drops themselves. After a jump they are given time to gather.
    const forces = {
      felt, air, warmth: this.warm * (jet || fighter ? 1 : 0.4), density: clamp(1.225 * Math.exp(-(s.alt || 0) / 9000), 0.3, 1.3),
      wiper: jet ? { blades: this.blades, inner: 0.1 * this.uniforms.uReach.value, outer: 0.445 * this.uniforms.uReach.value, from: was, to: w.angle, turned: w.beat && w.lastWay !== w.way && w.parked === 0 && w.sweep > 0.5 ? { angle: w.angle, way: ARC[1] - ARC[0] } : null } : null,
    };
    w.lastWay = w.way;
    // Nobody sees the drops from outside, so they wait, and catch up on the way back in.
    this.away = env.inside === false ? (this.away || 0) + dt : 0;
    if (fresh || (!this.away && this.wasAway > 1)) {
      set.water.clear();
      if (rain > 0.01) for (let i = 0; i < 40; i++) set.water.step(1 / 12, { ...forces, wiper: null });
    }
    this.wasAway = this.away;
    const steps = this.away ? 0 : Math.min(4, Math.max(1, Math.ceil(dt * 70)));
    for (let i = 0; dt > 0 && i < steps; i++) set.water.step(Math.min(dt, 0.1) / steps, i ? { ...forces, wiper: null } : forces);
    this.brush.owed = Math.min(1, this.brush.owed + dt);
    this.brush.lapse += dt;
    this.arms?.forEach((arm) => (arm.rotation.z = -w.angle));
    const night = 1 - daylight,
      lit = night * (s.electrical && s.avionics ? 1 : 0);
    const wetOrCold = this.rain > 0.004 || this.snow > 0.004 || this.ice > 0.004 || this.pile > 0.004 || this.mist > 0.004 || this.hail > 0.004 || set.water.count > 0;
    this.active = wetOrCold || glare > 0.004 || lit > 0.15;
    const u = this.uniforms;
    const streaming = clamp((speed - 38) / 110, 0, 1);
    u.uFall.value.set(this.rain, this.snow, streaming, (u.uFall.value.w + dt) % 3600);
    u.uCold.value.set(this.ice, this.pile, this.mist, 0);
    u.uHeat.value.set(this.warm, this.hail, night, 0);
    if (sun) u.uSun.value.set(sun.x, sun.y, sun.z, glare);
    u.uPanel.value.set(lit * 0.1, jet ? -0.73 : fighter ? -0.65 : -0.59, jet || fighter ? -0.5 : -0.26, jet ? 0.55 : fighter ? 0 : -0.1);
    set.list.forEach((p, k) => u.uDrift.value[k].set(p.run[0], p.run[1], p.air[0], p.air[1]));
    u.uSweep.value.set(w.sweep, w.way, w.rate || 0.7, w.parked || (w.way > 0 ? w.rest : 0));
    const level = 0.012 + daylight * 0.62 + flash * 0.7;
    u.uAmbient.value.set(level * 0.95, level, level * 1.06);
    if (spark) u.uSpark.value.copy(spark);
    for (const pane of this.holder?.children || []) if (pane.material === this.material) pane.visible = this.active;
  }
}
