import * as THREE from 'three';
import { buildShape } from './f16-shape.js';
import { airframeUniforms, bentDepth, lining, weatherproof } from './airframe.js';
import { skinTools } from './a380-skin.js';
import { finishGlass } from './c172-skin.js';
import { easel, finished } from './pictures.js';

// The F-16 as something to look at: materials for the pieces of f16-shape.js, its paint,
// the fire in its engine and the cloud it wraps itself in near the speed of sound.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

const LOOKS = {
  skin: { color: 0xffffff, roughness: 0.56, metalness: 0, physical: true },
  metal: { color: 0x8a8580, roughness: 0.42, metalness: 0.85 },
  soot: { color: 0x15130f, roughness: 0.9, metalness: 0.2 },
  dark: { color: 0x0b0c0d, roughness: 0.9 },
  frame: { color: 0x3b4146, roughness: 0.55, metalness: 0.1 },
  cabin: { color: 0x2c3034, roughness: 0.85 },
  seat: { color: 0x3a3f2f, roughness: 0.92 },
  suit: { color: 0x4d5339, roughness: 0.95 },
  helmet: { color: 0x8d9296, roughness: 0.42 },
  visor: { color: 0x0b0a08, roughness: 0.08, metalness: 0.4 },
  gear: { color: 0xd9dcda, roughness: 0.42, metalness: 0.05 },
  tyre: { color: 0x17171a, roughness: 0.93 },
};

export function buildFighter() {
  const scene = new THREE.Group(),
    materials = {},
    groups = {};
  for (const [name, { physical, ...look }] of Object.entries(LOOKS)) {
    materials[name] = new (physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)(look);
    materials[name].name = 'F16 ' + name;
  }
  // Seen from both sides, where the skin is a single sheet.
  for (const name of ['skin', 'metal', 'gear', 'dark', 'cabin', 'seat', 'frame', 'soot']) materials[name].side = THREE.DoubleSide;
  materials.glass = new THREE.MeshPhysicalMaterial({ name: 'F16 canopy glass', side: THREE.DoubleSide });
  const shape = buildShape(),
    times = {};
  for (const p of shape) times[p.name] = (times[p.name] || 0) + 1;
  for (const { name, paint, position, normal, index } of shape) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setIndex(index);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, materials[paint]);
    mesh.name = name;
    // A leg and its tyre are two materials that move as one.
    if (times[name] > 1) {
      if (!groups[name]) {
        groups[name] = new THREE.Group();
        groups[name].name = name;
        scene.add(groups[name]);
      }
      groups[name].add(mesh);
    } else scene.add(mesh);
  }
  return { scene };
}

// Lettering and badges, white on black. Regions are named in PAINT below.
function markings() {
  const ctx = easel(1024, 512);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1024, 512);
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Tail: letters over a number.
  ctx.font = 'bold 168px "Arial Narrow", Arial, sans-serif';
  ctx.fillText('AL', 170, 100);
  ctx.font = 'bold 84px "Arial Narrow", Arial, sans-serif';
  ctx.fillText('016', 170, 216);
  // Badge: a ring with a climbing chevron.
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.arc(512, 128, 100, 0, 7);
  ctx.stroke();
  ctx.beginPath();
  for (const y of [0, 46]) {
    ctx.moveTo(512, 62 + y);
    ctx.lineTo(574, 136 + y);
    ctx.lineTo(574, 164 + y);
    ctx.lineTo(512, 92 + y);
    ctx.lineTo(450, 164 + y);
    ctx.lineTo(450, 136 + y);
    ctx.closePath();
  }
  ctx.fill();
  // Below the cockpit.
  ctx.font = 'bold 150px "Arial Narrow", Arial, sans-serif';
  ctx.fillText('16', 860, 120);
  // Small print by the canopy and the intake.
  ctx.font = 'bold 40px Arial, sans-serif';
  ctx.fillText('RESCUE', 170, 330);
  ctx.beginPath();
  ctx.moveTo(270, 310);
  ctx.lineTo(330, 330);
  ctx.lineTo(270, 350);
  ctx.fill();
  ctx.font = 'bold 34px Arial, sans-serif';
  ctx.fillText('DANGER', 512, 312);
  ctx.fillText('JET INTAKE', 512, 350);
  ctx.lineWidth = 5;
  ctx.strokeRect(400, 284, 224, 92);
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.anisotropy = 16;
  return finished(t);
}

// Runs once colour, roughness and normal are known, before rain and snow cover them.
const PAINT = `
{
 vec3 n=normalize(vRn),r=vR;
 if(!gl_FrontFacing)n=-n;
 skinPx=max(length(fwidth(vR))*.7,1e-4);
 skinCoat=1.;skinLean=vec3(0.);skinTint=vec3(1.);skinShade=1.;
 float side=r.x<0.?-1.:1.,ax=abs(r.x);
 vec3 aft=vec3(0.,0.,1.),out1=vec3(side,0.,0.),up=vec3(0.,1.,0.);
 bool fin=ax<.2&&r.y>1.02&&r.z>2.6;
 bool tail=r.z>3.9&&ax>.79&&r.y<.03&&!(r.z<6.35&&ax<1.03&&r.y>-.075);
 bool wing=ax>1.03&&r.z>-1.95&&r.z<2.75&&abs(r.y-.1)<.4;
 bool pod=ax>4.70;
 bool strake=ax>.72&&r.z<-1.5&&abs(r.y-.1)<.12&&abs(n.y)>.6;
 bool ventral=r.y<-.6&&ax>.38&&r.z>3.6&&!wing&&abs(n.x)>.5;
 float near=1.-smoothstep(.004,.03,skinPx);
 float grime=skinNoise(r.xz*2.3+r.y*3.)*.6+skinNoise(r.zy*7.1+r.x*5.)*.4;
 float streak=skinNoise(vec2(r.z*.8,(abs(n.y)>.7?r.x:r.y)*13.))*.6+skinNoise(vec2(r.z*2.1,(abs(n.y)>.7?r.x:r.y)*41.)+9.)*.4;

 // Three greys, sprayed with soft edges: dark above the middle, lighter ahead and below.
 vec3 dark=vec3(.118,.130,.142),middle=vec3(.208,.226,.240),light=vec3(.315,.340,.352),paint=middle;
 float wander=(skinNoise(r.xz*1.1+3.)-.5)*.35;
 if(fin)paint=mix(middle,dark,smoothstep(.02,.10,1.35-r.y+wander*.4));
 else if(!pod){
  float above=smoothstep(-.12,.22,n.y+(strake||wing||tail?0.:(r.y-.02)*.9));
  float saddle=smoothstep(-.10,.10,r.z+3.35+wander+ax*.35)*(1.-smoothstep(-.10,.10,r.z-3.3-ax*.35+wander*2.));
  if(wing)saddle=1.-smoothstep(-.06,.06,ax-3.55+wander*.8-r.z*.12);
  if(tail)saddle=0.;
  paint=mix(light,mix(middle,dark,saddle),above);
 }
 // The radome is a different material and never quite matches.
 bool radome=r.z<-6.28&&!wing&&!fin;
 if(radome)paint=mix(paint,vec3(.175,.185,.192),.55);
 // Each panel has faded a little differently.
 vec2 sheet=floor(abs(n.y)>.6?vec2(r.x*1.7+20.,r.z*1.25):vec2(r.y*2.6+20.,r.z*1.25));
 paint*=.955+.09*skinHash(sheet)+.05*(grime-.5);

 // Badges and lettering.
 float mark=0.;
 vec2 m;
 if(fin&&abs(n.x)>.7){
  m=vec2((r.z-5.05)*side*-1./.98,(r.y-1.93)/.76);
  if(all(lessThan(abs(m),vec2(.5))))mark=texture2D(marksMap,vec2(.166+m.x*.332,.74+m.y*.5)).r;
 }else if(wing&&n.y>.5&&r.x<0.||wing&&n.y<-.5&&r.x>0.){
  m=vec2((ax-3.0)*(n.y>0.?1.:-1.),-(r.z-.70))/.92;
  if(all(lessThan(abs(m),vec2(.5))))mark=texture2D(marksMap,vec2(.5+m.x*.25,.75+m.y*.5)).r;
 }else if(!wing&&!fin&&!tail&&abs(n.x)>.35&&r.z<3.5){
  m=vec2(-(r.z+2.2)*side,r.y+.88)/.40;
  if(all(lessThan(abs(m),vec2(.5))))mark=texture2D(marksMap,vec2(.5+m.x*.25,.75+m.y*.5)).r;
  m=vec2(-(r.z+5.35)*side/.52,(r.y-.12)/.30);
  if(all(lessThan(abs(m),vec2(.5))))mark=max(mark,texture2D(marksMap,vec2(.84+m.x*.24,.765+m.y*.36)).r);
  m=vec2(-(r.z+4.55)*side/.36,(r.y-.40)/.11);
  if(all(lessThan(abs(m),vec2(.5)))){vec2 at=vec2(.19+m.x*side*side*.30,.355+m.y*.16);mark=max(mark,texture2D(marksMap,at).r);}
  m=vec2(-(r.z+3.05)*side/.34,(r.y+.78)/.15);
  if(all(lessThan(abs(m),vec2(.5)))&&n.y<.3)mark=max(mark,texture2D(marksMap,vec2(.5+m.x*.235,.355+m.y*.20)).r);
 }
 paint=mix(paint,vec3(.055,.060,.066),mark*.88);

 // --- Joints, fasteners and doors.
 vec3 round1=normalize(vec3(-n.y,n.x,0.)+1e-5);
 float along=abs(n.y)>.72?r.x:r.y;
 if(wing&&abs(n.y)>.4){
  float front=-2.74+.839*ax,chord=mix(5.04,1.09,ax/4.72),c=(r.z-front)/chord;
  float edges=min(abs(c-.15),abs(c-.77))*chord;
  if(ax<4.62)seam(edges,aft,.0035,.85);
  float d=9.;
  const float RIBS[5]=float[5](1.13,1.82,2.62,3.46,4.62);
  for(int i=0;i<5;i++)if(abs(ax-RIBS[i])<abs(d))d=ax-RIBS[i];
  if(abs(d)<.08)riveted(d,out1,r.z,aft,.0013,.55);
  float spar=9.;
  for(int i=0;i<3;i++){float at=(c-.32-.15*float(i))*chord;if(abs(at)<abs(spar))spar=at;}
  if(abs(spar)<.08&&c>.16&&c<.76)riveted(spar,aft,ax,out1,.0011,.45);
  skinLean+=near*(out1*sin(ax*23.+skinNoise(r.xz*2.)*5.)*.004);
 }else if(fin){
  float k=(r.y-.8)/2.29,front=mix(2.95,5.02,k),chord=mix(3.1,1.32,k),c=(r.z-front)/chord;
  if(r.y>1.15&&r.y<2.86)seam((c-.742)*chord,aft,.0035,.85);
  if(abs(r.y-2.86)<.08)riveted(r.y-2.86,up,r.z,aft,.0015,.6);
  float rib=every(r.y-1.25,.46);
  if(abs(rib)<.06&&c<.74)riveted(rib,up,r.z,aft,.0010,.4);
  float d=(c-.10)*chord;
  if(abs(d)<.06)riveted(d,aft,r.y,up,.0012,.5);
 }else if(tail){
  float d=(r.z-(4.05+.84*(ax-.8)))-.16;
  if(abs(d)<.06)riveted(d,aft,ax,out1,.0011,.5);
  if(abs(ax-1.45)<.06)riveted(ax-1.45,out1,r.z,aft,.0010,.45);
 }else if(!pod){
  float d=9.;
  const float RINGS[13]=float[13](-6.28,-5.62,-4.30,-3.30,-2.55,-1.75,-.90,.15,1.10,2.05,2.95,3.95,5.05);
  for(int i=0;i<13;i++)if(abs(r.z-RINGS[i])<abs(d))d=r.z-RINGS[i];
  if(abs(d)<.08){if(d==r.z+6.28)seam(d,aft,.004,.9);else riveted(d,aft,along,round1,.0014,.6);}
  if(!radome){
   float lap=9.;
   if(abs(n.y)<.9){
    lap=r.y-.34;
    if(abs(r.y+.06)<abs(lap))lap=r.y+.06;
    if(abs(r.y+.42)<abs(lap)&&r.z>-3.)lap=r.y+.42;
    if(abs(r.y+.95)<abs(lap)&&r.z>-3.)lap=r.y+.95;
   }else if(r.y>0.){lap=ax-.24;}
   else lap=ax-.46;
   if(abs(lap)<.08)riveted(lap,abs(n.y)<.9?up:out1,r.z,aft,.0012,.5);
   if(abs(n.y)<.8){
    // Doors in the flanks, each closed by a ring of screws.
    const vec4 DOORS[7]=vec4[7](vec4(-5.95,.12,.21,.13),vec4(-4.95,-.24,.30,.12),vec4(-3.85,.14,.24,.10),vec4(-1.35,-.18,.26,.13),vec4(.62,-.66,.30,.16),vec4(2.48,-.20,.28,.12),vec4(4.45,.28,.30,.12));
    for(int i=0;i<7;i++){
     vec2 q=abs(vec2(r.z,r.y)-DOORS[i].xy)-DOORS[i].zw+.03;
     float e=length(max(q,0.))+min(max(q.x,q.y),0.)-.03;
     if(abs(e)>.05)continue;
     seam(e,q.x>q.y?aft:up,.0017,.75);
     rivets(vec2(q.x>q.y?r.y:r.z,e+.016),q.x>q.y?up:aft,q.x>q.y?aft:up,.045);
    }
    if(side<0.&&r.z>-3.75&&r.z<-2.75){
     // The gun port, and the soot it leaves.
     float g=length((vec2(r.z,r.y)-vec2(-3.42,.43))/vec2(.22,.045));
     paint=mix(paint,vec3(.02),1.-smoothstep(.85,1.,g));
     paint=mix(paint,vec3(.05,.045,.04),exp(-abs(r.y-.43)*16.)*smoothstep(-3.45,-3.2,r.z)*(1.-smoothstep(-3.1,-2.75,r.z))*.5*streak);
    }
   }
   skinLean+=near*(aft*sin(r.z*17.+skinNoise(r.zy*3.)*4.)*.005+round1*sin(along*24.+skinNoise(r.yz*4.)*5.)*.004);
  }
 }
 // --- Wear: grime in the airflow, soot and heat by the nozzle, bare edges.
 float dirt=.05+.10*grime+(n.y<-.3&&!wing?.16*streak:.05*streak);
 dirt+=smoothstep(2.6,5.8,r.z)*(fin||tail?.08:.30)*(.4+.6*streak);
 dirt+=exp(-pow((ax-.75)/.25,2.))*smoothstep(-.7,-.95,r.y)*smoothstep(-.4,.4,r.z)*.25*streak;
 paint=mix(paint,vec3(.055,.050,.044),clamp(dirt,0.,.7));
 float worn=smoothstep(.72,.98,-n.z)*smoothstep(.45,.75,skinNoise(r.xy*37.))*near*(wing||tail||fin?.55:.12);
 paint=mix(paint,vec3(.40,.41,.42),worn);
 // Soft shade where parts meet: under the wing roots, over the intake, below the canopy.
 float shade=1.;
 shade*=1.-.30*exp(-pow((r.y+.56)/.09,2.))*smoothstep(-3.6,-3.2,r.z)*(1.-smoothstep(-1.6,.4,r.z))*step(ax,1.);
 shade*=1.-.22*exp(-max(0.,ax-1.0)*7.)*step(1.,ax)*step(n.y,0.)*step(r.z,2.8);
 diffuseColor.rgb=paint*skinTint*shade;
 roughnessFactor=mix(radome?.46:.55,.72,clamp(dirt*1.4,0.,1.));
 metalnessFactor=worn*.7;
 skinCoat=1.-clamp(dirt*1.5,0.,1.);

 // Formation lights: thin strips that glow green in the dark.
 float strip=0.;
 if(!wing&&!tail&&abs(n.x)>.4){
  vec2 q=vec2(r.z,r.y);
  strip+=step(abs(q.x+6.02),.20)*step(abs(q.y+.07),.022)+step(abs(q.x+1.55),.28)*step(abs(q.y-.46),.022)*step(.2,n.x*side);
  if(fin)strip+=step(abs(q.x-5.62),.03)*step(abs(q.y-2.55),.20);
 }
 if(strip>0.){diffuseColor.rgb=vec3(.34,.38,.27);totalEmissiveRadiance+=vec3(.42,.85,.22)*uStrips;}

 vec3 lean=(viewMatrix*vec4(transpose(mat3(uToE))*skinLean,0.)).xyz;
 normal=normalize(normal+lean);
 #ifdef USE_CLEARCOAT
  clearcoatNormal=normalize(clearcoatNormal+lean);
 #endif
}
#include <emissivemap_fragment>`;

// Burnt steel: straw, brown and blue rings, one petal a little unlike the next.
const NOZZLE = `
{
 float turn=atan(vR.x,vR.y)/6.28318*15.,petal=skinHash(vec2(floor(turn+.5),3.)),ring=length(vR.xy);
 bool within_=dot(vRn.xy,vR.xy)<0.;
 float k=clamp((vR.z-5.85)/.75,0.,1.);
 vec3 steel=mix(vec3(.23,.205,.18),vec3(.115,.115,.135),smoothstep(.25,.9,k+.25*(petal-.5)));
 steel=mix(steel,vec3(.30,.20,.12),exp(-pow((k-.35+.2*petal)/.16,2.))*.5);
 steel*=.75+.4*petal+.25*(skinNoise(vec2(turn*7.,vR.z*22.))-.5);
 if(vR.z>5.8)steel*=1.-.6*exp(-pow((abs(fract(turn)-.5)-0.)/.045,2.));
 if(within_)steel=vec3(.035,.032,.030);
 if(vR.z<0.)steel=vec3(.35,.36,.37);
 diffuseColor.rgb=steel;
 roughnessFactor=within_?.85:.40+.2*petal;metalnessFactor=within_?.1:.8;
 if(within_)totalEmissiveRadiance+=vec3(1.,.24,.045)*uGlow*smoothstep(6.65,5.7,vR.z);
}
#include <emissivemap_fragment>`;
const CHAMBER = `
{
 float r=length(vR.xy);
 totalEmissiveRadiance+=vec3(1.,.26,.05)*uGlow*(1.6+2.*smoothstep(.45,.2,r))*(.75+.5*skinNoise(vec2(atan(vR.x,vR.y)*9.,r*24.)));
}
#include <emissivemap_fragment>`;

const glow = { uStrips: { value: 0 }, uGlow: { value: 0 } };

export function fighterSkin(scene) {
  const uniforms = airframeUniforms('f16'),
    marks = markings(),
    seen = new Set();
  const place = (shader) => {
    Object.assign(shader.uniforms, glow, { marksMap: { value: marks } });
    shader.vertexShader = 'varying vec3 vR,vRn;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vR=position;vRn=normal;');
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `varying vec3 vR,vRn;uniform float uStrips,uGlow;uniform sampler2D marksMap;${skinTools(0.0022)}\nvoid main() {`);
  };
  const paint = (code) => (shader) => {
    place(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', code);
  };
  scene.traverse(({ material: m }) => {
    if (!m || seen.has(m)) return;
    seen.add(m);
    const kind = m.name.slice(4);
    if (kind === 'canopy glass') {
      finishGlass(m);
      m.color.setRGB(0.05, 0.036, 0.014);
      m.opacity = 0.2;
      return;
    }
    const extra = { skin: paint(PAINT), metal: paint(NOZZLE), soot: paint(CHAMBER) }[kind];
    weatherproof(m, uniforms, { type: 'f16', key: kind in LOOKS && extra ? kind : 'plain', extra });
  });
  return { uniforms, textures: [marks], depth: bentDepth(uniforms, 'f16'), inner: lining(uniforms, 'f16') };
}

const NOISE = `
float h(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h(i),h(i+vec3(1.,0.,0.)),f.x),mix(h(i+vec3(0.,1.,0.)),h(i+vec3(1.,1.,0.)),f.x),f.y),
  mix(mix(h(i+vec3(0.,0.,1.)),h(i+vec3(1.,0.,1.)),f.x),mix(h(i+vec3(0.,1.,1.)),h(i+vec3(1.)),f.x),f.y),f.z);}`;
const VERTEX = `varying vec3 vP;varying vec3 vN;varying vec3 vV;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){vP=position;vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=-mv.xyz;gl_Position=projectionMatrix*mv;
#include <logdepthbuf_vertex>
}`;

// Fire behind the nozzle, heat inside it, and cloud where the air gives up its water.
export class Afterburner {
  constructor(model) {
    this.nozzle = model.getObjectByName('nozzle');
    this.level = 0;
    this.cone = this.sheet = 0;
    const shared = (extra) => ({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: VERTEX, ...extra });
    const profile = [];
    for (let i = 0; i <= 26; i++) {
      const k = i / 26;
      profile.push(new THREE.Vector2(0.41 * (1 - k) ** 0.42 * (1 + 0.1 * Math.sin(k * 9)) + 0.004, k));
    }
    this.fire = { uTime: { value: 0 }, uLevel: { value: 0 }, uDay: { value: 1 } };
    this.flames = [1, 0.56].map((width, i) => {
      const m = new THREE.Mesh(
        new THREE.LatheGeometry(profile, 28).rotateX(Math.PI / 2),
        new THREE.ShaderMaterial(shared({
          uniforms: this.fire,
          blending: THREE.AdditiveBlending,
          fragmentShader: `uniform float uTime,uLevel,uDay;varying vec3 vP;varying vec3 vN;varying vec3 vV;
#include <common>
#include <logdepthbuf_pars_fragment>
${NOISE}
void main(){
 #include <logdepthbuf_fragment>
 float k=vP.z,face=abs(dot(normalize(vN),normalize(vV)));
 float lick=vn(vec3(vP.xy*9.,k*7.-uTime*24.));
 // Shock diamonds: bright knots where the jet squeezes itself.
 float knot=pow(.5+.5*cos(k*6.28318*4.5+.6),5.)*smoothstep(.85,.2,k);
 float body=pow(1.-k,1.5)*(.45+.75*lick)*smoothstep(0.,.35,face);
 vec3 hot=${i ? 'vec3(1.,.72,.42)*(.7+3.2*knot)' : 'mix(vec3(1.,.42,.14),vec3(.45,.30,.95),smoothstep(.0,.55,k))'};
 gl_FragColor=vec4(hot*body*uLevel*mix(${i ? '3.4,1.5' : '1.7,.55'},uDay),1.);
}`,
        })),
      );
      m.name = 'burner flame';
      m.position.z = 6.05;
      m.scale.set(width, width, 1);
      m.userData.width = width;
      m.visible = false;
      m.castShadow = m.receiveShadow = false;
      m.renderOrder = 4;
      model.add(m);
      return m;
    });
    // A skirt of cloud behind the shock near Mach 1, and puffs over the wings in hard turns.
    this.mist = { uTime: this.fire.uTime, uCone: { value: 0 }, uSheet: { value: 0 }, uDay: this.fire.uDay };
    const skirt = [];
    for (let i = 0; i <= 18; i++) {
      const k = i / 18;
      skirt.push(new THREE.Vector2(0.9 + 3.6 * k ** 0.6, k * 3.4));
    }
    const mist = (geometry, code) => {
      const m = new THREE.Mesh(geometry, new THREE.ShaderMaterial(shared({
        uniforms: this.mist,
        fragmentShader: `uniform float uTime,uCone,uSheet,uDay;varying vec3 vP;varying vec3 vN;varying vec3 vV;
#include <common>
#include <logdepthbuf_pars_fragment>
${NOISE}
void main(){
 #include <logdepthbuf_fragment>
 float a=0.;
 ${code}
 if(a<.004)discard;
 gl_FragColor=vec4(vec3(.93,.96,1.)*mix(.015,.95,uDay),min(a,.9));
}`,
      })));
      m.visible = false;
      m.castShadow = m.receiveShadow = false;
      m.renderOrder = 3;
      model.add(m);
      return m;
    };
    this.skirt = mist(new THREE.LatheGeometry(skirt, 56).rotateX(Math.PI / 2).translate(0, 0, -1.1),
      `float k=(vP.z+1.1)/3.4;float t=atan(vP.x,vP.y);
 float n=vn(vec3(sin(t)*5.,cos(t)*5.,vP.z*1.4-uTime*9.))*.6+vn(vec3(sin(t)*14.,cos(t)*14.,vP.z*3.-uTime*16.))*.4;
 a=uCone*smoothstep(0.,.10,k)*(1.-smoothstep(.72,1.,k+.25*(n-.5)))*(.30+.85*n)*.75;`);
    const plate = new THREE.PlaneGeometry(9.2, 4.6, 40, 16).rotateX(-Math.PI / 2);
    {
      const { position } = plate.attributes;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i),
          k = (position.getZ(i) + 2.3) / 4.6;
        position.setXYZ(i, x, 0.24 + 0.5 * Math.sin(k * Math.PI) * Math.exp(-((Math.abs(x) - 1.3) ** 2) / 2.4), -2.6 + 0.8 * Math.max(0, Math.abs(x) - 0.9) + k * (4.4 - Math.abs(x) * 0.35));
      }
      plate.computeVertexNormals();
    }
    this.puffs = mist(plate,
      `float x=abs(vP.x),front=-2.6+.8*max(0.,x-.9),k=(vP.z-front)/(4.4-x*.35);
 float n=vn(vec3(vP.x*2.2,uTime*3.,vP.z*1.6-uTime*11.))*.6+vn(vec3(vP.x*6.,uTime*4.,vP.z*4.-uTime*17.))*.4;
 float root=exp(-pow((x-1.25)/.75,2.));
 a=uSheet*smoothstep(0.,.12,k)*(1.-smoothstep(.45,1.,k+.5*(n-.5)))*smoothstep(4.6,3.9,x)*smoothstep(.25,.8,n+root*.45*uSheet)*(.35+.65*root);`);
    this.lamp = new THREE.PointLight(0xff8a3c, 0, 30, 1.8);
    this.lamp.position.set(0, 0, 7.6);
    model.add(this.lamp);
    this.parts = [...this.flames, this.skirt, this.puffs];
  }
  update(s, time, dt, daylight, env = {}) {
    const ease = 1 - Math.exp(-dt * 6),
      spool = s.engines?.[0] ?? 0,
      there = !(s.lost || []).includes('aft');
    this.level += ((there ? s.burner || 0 : 0) - this.level) * ease;
    const lit = this.level,
      flicker = 0.93 + 0.07 * Math.sin(time * 71) * Math.sin(time * 43.7);
    this.fire.uTime.value = time;
    this.fire.uDay.value = daylight;
    this.fire.uLevel.value = Math.min(1, lit * 1.6) * flicker;
    for (const f of this.flames) {
      f.visible = lit > 0.02;
      f.scale.set(f.userData.width * (0.86 + 0.14 * lit), f.userData.width * (0.86 + 0.14 * lit), (2.2 + 3.8 * lit) * (0.97 + 0.05 * flicker) * (f.userData.width < 1 ? 0.8 : 1));
    }
    glow.uGlow.value = (0.02 + 0.10 * spool ** 6) * (spool > 0.15 ? 1 : 0) + 1.5 * lit * flicker;
    glow.uStrips.value = s.electrical && s.lights ? 0.55 * (1 - daylight) : 0;
    this.lamp.intensity = lit * flicker * 26 * (1 - 0.92 * daylight);
    // The petals open at idle and again when the burner lights.
    if (this.nozzle) {
      const open = Math.max(1 - 0.85 * smooth(0.3, 0.85, spool), Math.min(1, lit * 1.4)),
        k = 0.84 + 0.16 * open;
      this.nozzle.scale.set(k, k, 1);
    }
    // Cloud needs moist air, so it stays away in the cold dry sky up high.
    const wet = clamp(((env.wx?.humidity ?? 60) - 35) / 45, 0.12, 1) * smooth(9000, 3500, s.alt || 0) * (s.grounded ? 0 : 1),
      mach = s.mach || 0,
      push = clamp((s.density || 1.2) * ((s.tas || 0) * 0.514) ** 2 / 45000, 0, 1.2);
    const cone = wet * smooth(0.93, 0.975, mach) * smooth(1.07, 1.015, mach),
      sheet = clamp(wet * push * smooth(4, 7.5, s.gLoad || 1) * 1.1, 0, 1);
    this.cone += (cone - this.cone) * (1 - Math.exp(-dt * 3));
    this.sheet += (sheet - this.sheet) * (1 - Math.exp(-dt * 5));
    this.mist.uCone.value = this.cone * (0.8 + 0.2 * Math.sin(time * 7.3));
    this.mist.uSheet.value = this.sheet;
    this.skirt.visible = there && this.cone > 0.02;
    this.puffs.visible = this.sheet > 0.02;
  }
  dispose() {
    for (const m of this.parts) {
      m.geometry.dispose();
      m.material.dispose();
      m.removeFromParent();
    }
  }
}
