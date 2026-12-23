import * as THREE from 'three';
import { easel, finished } from './pictures.js';
import { COAT, PLACE, SHADED, skinTools } from './a380-skin.js';

// The surface of the Cessna: paint, livery, sheet-metal joints and wear, worked out where they
// are seen as on the A380 (a380-skin.js, which explains the tools used here). The model's own
// picture is kept for what is not paint, such as tyres, lamps and stains; its painted rivets
// were too coarse to stand near. `models/c172-shade.webp` darkens corners and undersides.

// What each piece of the model is, by the last digits of its name.
const BODY = 0, WING = 1, TAIL = 2, LEG = 3, PROPELLER = 4, SPINNER = 5, WHEEL = 6, STRUT = 7, LAMP = 8, RUDDER = 9, FLAP = 10;
const KIND = [
  BODY, PROPELLER, WING, LEG, WING, LEG, LAMP, BODY, RUDDER, LAMP, TAIL, TAIL, FLAP, FLAP,
  FLAP, FLAP, FLAP, FLAP, BODY, STRUT, LEG, WHEEL, WHEEL, WHEEL, SPINNER, LAMP, LAMP,
];

/**
 * Notes on every vertex where it is on the aircraft at rest and what it belongs to. The pieces
 * of this model hang from nodes with scales of their own, so their positions do not say.
 */
export function markRest(scene, { origin, scale }) {
  scene.updateMatrixWorld(true);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), turn = new THREE.Matrix3();
  scene.traverse((o) => {
    if (!o.isMesh || o.material.name !== 'Body_MAT') return;
    const { position, normal } = o.geometry.attributes, count = position.count;
    const rest = new Float32Array(count * 4), upright = new Float32Array(count * 3);
    const kind = KIND[Number(/^Cessna_Exterior_Body_MAT_0(\d\d\d)_/.exec(o.name)?.[1] ?? 0)] ?? BODY;
    turn.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld);
      n.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      // The nose of the file points the other way.
      rest.set([(origin[0] - p.x) * scale, (p.y - origin[1]) * scale, (origin[2] - p.z) * scale, kind], i * 4);
      upright.set([-n.x, n.y, -n.z], i * 3);
    }
    o.geometry.setAttribute('rest', new THREE.BufferAttribute(rest, 4));
    o.geometry.setAttribute('restNormal', new THREE.BufferAttribute(upright, 3));
  });
}

// The registration, drawn with strokes so that it looks the same whatever fonts there are.
const LETTERS = {
  G: [[[0.92, 0.8], [0.72, 1], [0.28, 1], [0, 0.74], [0, 0.26], [0.28, 0], [0.72, 0], [0.96, 0.2], [0.96, 0.47], [0.56, 0.47]]],
  '-': [[[0.1, 0.5], [0.8, 0.5]]],
  A: [[[0, 0], [0.38, 1], [0.62, 1], [1, 0]], [[0.16, 0.3], [0.84, 0.3]]],
  L: [[[0.08, 1], [0.08, 0], [0.88, 0]]],
  T: [[[0, 1], [1, 1]], [[0.5, 1], [0.5, 0]]],
  D: [[[0.06, 0], [0.06, 1], [0.62, 1], [0.96, 0.7], [0.96, 0.3], [0.62, 0], [0.06, 0]]],
};
const REGISTRATION = 'G-ALTD';
export function marksTexture() {
  const ctx = easel(1024, 256), wide = 118, gap = 46;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 32;
  ctx.lineJoin = 'miter';
  const total = REGISTRATION.length * (wide + gap) - gap;
  [...REGISTRATION].forEach((c, i) => {
    for (const line of LETTERS[c]) {
      ctx.beginPath();
      line.forEach(([x, y], k) => ctx[k ? 'lineTo' : 'moveTo'](512 - total / 2 + i * (wide + gap) + x * wide, 212 - y * 168));
      ctx.stroke();
    }
  });
  const t = finished(new THREE.CanvasTexture(ctx.canvas), { packed: false });
  t.anisotropy = 8;
  return t;
}

const TOOLS = `
uniform sampler2D marksMap;
flat varying float vKind;
// Colour laid on by a stripe or letter: how much of a pixel lies inside its edge.
float laid(float d){return smoothstep(-.7,.7,d/skinPx);}
float letters(vec2 at){return within(at,vec4(0.,0.,1.,1.))?texture2D(marksMap,at).r:0.;}
float softMax(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return max(a,b)+h*h*k*.25;}
// The cabin doors, seen from the side: z and y.
float door(vec2 p){
 float d=softMax(dot(p-vec2(-.38,-.50),vec2(-.967,.255)),dot(p-vec2(.60,-.10),vec2(.993,-.115)),.10);
 d=softMax(d,dot(p-vec2(.1,-.535),vec2(-.07,-.997)),.13);
 return softMax(d,p.y-.44,.08);
}
float hatch(vec2 p,vec2 middle,vec2 half1,float r){vec2 d=abs(p-middle)-half1+r;return length(max(d,0.))+min(max(d.x,d.y),0.)-r;}
// Quarter-turn fasteners along the edge of the cowl.
void fasteners(vec2 q,float gap){
 float seen=1.-smoothstep(.003,.009,skinPx);
 if(seen<=0.||abs(q.y)>.02)return;
 vec2 c=vec2(every(q.x,gap),q.y);
 float r=length(c);
 skinTint*=1.-seen*(.5*exp(-pow((r-.0075)/.0012,2.))+.6*step(r,.006)*step(abs(c.x-c.y),.0016));
}
`;

const SKIN = `
{
 vec3 n=normalize(vRn),r=vR,aft=vec3(0.,0.,1.),up=vec3(0.,1.,0.),out1=vec3(1.,0.,0.);
 if(!gl_FrontFacing)n=-n;
 int kind=int(vKind+.5);
 skinPx=max(length(fwidth(vR))*.7,1e-4);
 skinShade=texture2D(shadeMap,vMapUv).r;
 skinCoat=1.;skinLean=vec3(0.);skinTint=vec3(1.);
 float ax=abs(r.x),side=r.x<0.?-1.:1.;
 float near=1.-smoothstep(.004,.02,skinPx);
 vec3 picture=diffuseColor.rgb,soft=textureLod(map,vMapUv,3.).rgb;
 float light=dot(soft,vec3(.33)),tone=max(soft.r,max(soft.g,soft.b))-min(soft.r,min(soft.g,soft.b));
 bool flank=abs(n.x)>.5,level=abs(n.y)>.6;
 float streak=skinNoise(vec2(r.z*2.2,(level?r.x:r.y)*26.))*.6+skinNoise(vec2(r.z*6.,(level?r.x:r.y)*70.)+9.)*.4;
 float grime=skinNoise(r.yz*7.+r.x*3.)*.6+skinNoise(r.xz*19.+r.y*5.)*.4;
 bool sheet=kind==${BODY}||kind==${WING}||kind==${TAIL}||kind==${LEG}||kind==${RUDDER}||kind==${FLAP};
 bool fin=kind==${RUDDER}||(kind==${BODY}&&r.z>2.6&&ax<.11&&r.y>.14);
 bool pipe=kind==${BODY}&&r.y<-.55&&r.z<-1.15&&r.x>.05&&light<.12;
 vec3 navy=vec3(.012,.030,.105),red=vec3(.42,.018,.022);
 if(sheet||(kind==${WHEEL}&&light>.30)){
  // Fresh white, except where the picture shows something that is not painted white.
  float keep=pipe?1.:max(1.-smoothstep(.16,.36,light),smoothstep(.07,.2,tone));
  bool flankPicture=vMapUv.x<.69&&vMapUv.y>.035&&vMapUv.y<.40&&!(vMapUv.y>.168&&vMapUv.y<.278);
  if(kind==${BODY}&&flankPicture)keep=0.;
  bool belly=kind==${BODY}&&vMapUv.x<.69&&vMapUv.y>.168&&vMapUv.y<.278;
  // Oil and soot from the exhaust, drawn out along the belly.
  float soot=belly?1.-smoothstep(.10,.50,light+.12*(streak-.5)):0.;
  if(belly)keep=0.;
  vec3 paint=vec3(.70,.70,.685)*clamp(.6+.7*light,.86,1.03);

  // --- Livery: a stripe that climbs over the shoulder and up the fin, under a red line.
  float blue=0.,line=0.;
  if(kind==${BODY}||kind==${RUDDER}){
   float climb=max(r.z-2.45,0.),middle=-.325+.40*smoothstep(.55,2.75,r.z)+.115*climb*climb;
   float half1=.028+.048*smoothstep(-1.95,.2,r.z)+.05*smoothstep(2.4,4.6,r.z);
   float d=(r.y-middle)/sqrt(1.+pow(.23*climb,2.));
   blue=laid(half1-abs(d));
   line=laid(.0085-abs(d+half1+.026))*smoothstep(-1.9,-1.3,r.z);
   if(fin)blue=max(blue,laid(d-half1-.06));
   if(flank&&!fin){
    vec2 at=vec2((r.z-2.02)/1.12,(r.y+.425+.015*(r.z-2.))/.28);
    if(side>0.)at.x=1.-at.x;
    blue=max(blue,letters(at));
   }
  }else if(kind==${WING}||kind==${FLAP}&&r.z<3.){
   float tip=ax-5.02+.30*(r.z-.3);
   blue=laid(tip);line=laid(.02-abs(tip+.075));
   // On the wings the letters read from below to port, and from above to starboard.
   vec2 at=vec2((ax-2.72)/2.0,(.485-r.z)/.50);
   if((side<0.)==(n.y<0.)&&abs(n.y)>.5)blue=max(blue,letters(at));
  }else if(kind==${WHEEL}){
   float d=r.y+(ax>.6?1.045:1.09)-.05*(r.z-(ax>.6?.3:-1.3));
   blue=laid(.022-abs(d));line=laid(.005-abs(d+.036));
  }
  paint=mix(paint,navy,blue);paint=mix(paint,red,line);

  // --- Joints, rivets and hatches.
  if(kind==${BODY}&&!fin){
   vec3 round1=normalize(vec3(-n.y,n.x,0.)+1e-5);
   float along=level?r.x:r.y;
   bool cabin=r.z>-.44&&r.z<.68&&r.y>-.56;
   if(r.z<-.985){
    // The cowl: two halves held by quarter-turn fasteners, and a door for the dipstick on top.
    if(flank){float d=r.y+.045+.05*(r.z+1.);seam(d,up,.002,.75);fasteners(vec2(r.z,abs(d)-.016),.16);}
    if(n.y>.5){
     float d=hatch(r.xz,vec2(.17,-1.42),vec2(.062,.085),.014);
     if(abs(d)<.05){seam(d,out1,.0016,.75);}
     fasteners(vec2(r.z+.02,r.x-.215),.10);
    }
   }
   float d=r.z+.985;
   if(abs(d)<.1){seam(d,aft,.0022,.8);fasteners(vec2(along,d+.017),.13);rivets(vec2(along,d-.018),round1,aft,.026);}
   if(!cabin){
    float ring=9.;
    const float RINGS[9]=float[9](-.66,.80,1.21,1.665,2.12,2.66,3.22,3.78,4.36);
    for(int i=0;i<9;i++)if(abs(r.z-RINGS[i])<abs(ring))ring=r.z-RINGS[i];
    if(abs(ring)<.12&&r.z>-.9)riveted(ring,aft,along,round1,.0011,.42);
    if(flank&&r.z>-.985){
     float k=clamp((r.z-1.)/3.7,0.,1.),low=r.y-mix(-.40,-.31,k),high=r.y-mix(-.035,-.20,k);
     float lap=abs(low)<abs(high)?low:high;
     if(abs(lap)<.1&&(r.z>.66||lap==low))riveted(lap,up,r.z,aft,.0011,.42);
    }else if(n.y<-.6){float lap=ax-.21;if(abs(lap)<.1&&r.z>-.95)riveted(lap,vec3(side,0.,0.),r.z,aft,.0011,.42);}
    // Thin skin is never quite flat between its frames.
    if(r.z>-.9)skinLean+=near*(aft*sin(r.z*23.+skinNoise(r.zy*3.)*4.)*.006+round1*sin(along*31.+skinNoise(r.yz*4.)*5.)*.005);
   }
   if(flank){
    float d=door(r.zy);
    if(abs(d)<.12){
     seam(d,normalize(vec3(0.,r.y+.05,r.z-.12)),.0028,.85);
     rivets(vec2(abs(r.y+.05)>.42?r.z:r.y,d-.02),abs(r.y+.05)>.42?aft:up,abs(r.y+.05)>.42?up:aft,.03);
    }
    if(d<-.02&&r.y<-.02&&r.y>-.5){float lap=r.y+.385;if(abs(lap)<.1)riveted(lap,up,r.z,aft,.001,.3);}
    // The handle sits in a shallow pocket.
    float pocket=hatch(r.zy,vec2(.50,-.075),vec2(.052,.019),.008);
    if(abs(pocket)<.02)seam(pocket,up*sign(r.y+.075),.0016,.8);
    skinTint*=1.-.5*step(pocket,0.)*step(.006,abs(r.y+.075));
    if(side<0.){
     // Baggage door with its lock, and the static port ahead of the cabin.
     d=hatch(r.zy,vec2(1.435,-.215),vec2(.19,.155),.03);
     if(abs(d)<.06)seam(d,vec3(0.,sign(r.y+.215)*.7,sign(r.z-1.435)*.7),.0024,.85);
     d=length(r.zy-vec2(1.435,-.10))-.011;
     skinTint*=1.-.6*exp(-pow(d/.0016,2.))-.35*step(d,0.);
     d=length(r.zy-vec2(-.74,-.17));
     skinTint*=1.-.85*step(d,.0025)-.35*exp(-pow((d-.015)/.0012,2.));
    }
   }
  }else if(fin){
   if(kind==${BODY}){
    float rib=every(r.y-.44,.27);
    if(abs(rib)<.12)riveted(rib,up,r.z,aft,.0011,.42);
    float spar=r.z-4.55-.39*(r.y-.2);
    if(abs(spar)<.12)rivets(vec2(r.y,spar),up,aft,.026);
    skinLean+=near*(up*sin(r.y*27.+skinNoise(r.yz*3.)*4.)+aft*sin(r.z*19.+skinNoise(r.zy*3.)*4.))*.004;
   }else if(flank){
    // Beads pressed into the skin stiffen the rudder.
    float hinge=r.z-4.76-.40*(r.y-.2),q=every(r.y,.082);
    float bead=exp(-pow(q/.011,2.))*smoothstep(.10,.16,hinge)*step(-.12,r.y)*step(r.y,1.06);
    skinLean+=up*(q/.011)*bead*.34*(1.-smoothstep(.01,.04,skinPx));
    skinTint*=1.-.10*bead;
   }
  }else if(kind==${WING}){
   if(abs(n.y)>.35){
    float rib=every(ax-.71,.43),stringer=9.;
    if(ax<5.30&&abs(rib)<.12&&r.z>-.30&&r.z<.62)rivets(vec2(r.z,rib),aft,out1,.026);
    const float SPARS[4]=float[4](-.045,.17,.385,.60);
    for(int i=0;i<4;i++)if(abs(r.z-SPARS[i])<abs(stringer))stringer=r.z-SPARS[i];
    bool joint=stringer==r.z-SPARS[0]||stringer==r.z-SPARS[3];
    if(abs(stringer)<.12&&ax<5.30){if(joint)riveted(stringer,aft,ax,out1,.0011,.42);else rivets(vec2(ax,stringer),out1,aft,.026);}
    float panel=ax-2.565;
    if(abs(ax-5.30)<abs(panel))panel=ax-5.30;
    if(abs(ax-.90)<abs(panel))panel=ax-.90;
    if(abs(panel)<.12)riveted(panel,vec3(side,0.,0.),r.z,aft,.0012,.5);
    if(n.y<0.){
     // Round covers over what has to be inspected, each held by a few screws.
     const vec2 COVERS[6]=vec2[6](vec2(1.35,.49),vec2(1.98,.06),vec2(2.92,.49),vec2(3.55,.49),vec2(4.30,.46),vec2(4.86,.42));
     for(int i=0;i<6;i++){
      vec2 c=vec2(ax,r.z)-COVERS[i];
      float l=length(c),d=l-.062;
      if(abs(d)>.03)continue;
      seam(d,vec3(c.x*side,0.,c.y)/max(l,1e-3),.0014,.7);
      rivets(vec2(atan(c.y,c.x)*.05,l-.05),vec3(-c.y*side,0.,c.x)/max(l,1e-3),vec3(c.x*side,0.,c.y)/max(l,1e-3),.0785);
     }
    }
    skinLean+=near*(out1*sin(ax*29.+skinNoise(r.xz*2.)*5.)*.005+aft*sin(r.z*31.+skinNoise(r.xz*3.)*4.)*.005);
   }
  }else if(kind==${TAIL}){
   if(abs(n.y)>.35){
    float rib=every(ax-.18,.32);
    if(abs(rib)<.12&&ax<1.66)riveted(rib,out1,r.z,aft,.001,.3);
    float spar=r.z-4.52;
    if(abs(spar)<.12)rivets(vec2(ax,spar),out1,aft,.026);
   }
  }else if(kind==${FLAP}){
   // Beads run back to the trailing edge.
   bool wing=r.z<3.;
   float lead=wing?(ax<2.56?.80:.80-.045*(ax-2.56)):4.72,q=every(ax,wing?.0885:.082);
   float bead=exp(-pow(q/.012,2.))*smoothstep(lead,lead+.05,r.z)*step(.35,abs(n.y))*(wing?1.:step(ax,1.52));
   skinLean+=out1*(q/.012)*bead*.34*(1.-smoothstep(.01,.04,skinPx));
   skinTint*=1.-.09*bead;
   if(!wing&&r.x>0.){
    // The trim tab, on the starboard elevator only.
    float d=hatch(r.xz,vec2(.78,5.16),vec2(.52,.095),.004);
    if(abs(d)<.03)seam(d,aft,.0022,.8);
   }
  }

  // --- Wear. Insects and grit on what meets the air first, exhaust and oil behind.
  float front=smoothstep(.25,.75,-n.z);
  if(near>0.&&front>0.&&kind!=${WHEEL}){
   vec2 q=r.xy*vec2(95.,120.);
   float speck=step(.9955,skinHash(floor(q)))*(1.-smoothstep(.1,.45,length(fract(q)-.5)));
   paint=mix(paint,vec3(.09,.075,.045),speck*front*near*.6);
   float chip=smoothstep(.90,.95,skinNoise(r.xy*140.))*smoothstep(.8,.97,-n.z)*near;
   paint=mix(paint,vec3(.42,.43,.44),chip*.8);
  }
  float dirt=.035*grime+(n.y<-.3?.05+.10*streak:0.)*(kind==${BODY}||kind==${LEG}?1.:.5);
  if(kind==${WHEEL}||kind==${LEG}&&r.y<-.55)dirt+=.30*smoothstep(-.85,-1.25,r.y)*(.35+.65*grime);
  paint=mix(paint,vec3(.14,.12,.09),clamp(dirt,0.,.7));
  paint=mix(paint,vec3(.035,.026,.020)+.05*streak,clamp(soot*1.15,0.,.93));
  diffuseColor.rgb=mix(paint,picture,keep);
  roughnessFactor=mix(mix(.27,.55,clamp(dirt*1.8+soot,0.,1.)),.45,keep);
  metalnessFactor=0.;
  skinCoat=(1.-.85*clamp(soot*1.4+dirt,0.,1.))*(1.-.7*keep);
  if(pipe){
   // The exhaust stack: steel blued and browned by heat.
   float hot=skinNoise(r.yz*22.);
   diffuseColor.rgb=mix(vec3(.20,.135,.09),vec3(.13,.13,.17),hot)*(.6+.5*streak);
   metalnessFactor=.8;roughnessFactor=.46;skinCoat=0.;
  }
 }else if(kind==${PROPELLER}){
  // Satin black, scuffed to bare metal along the leading edges by grit.
  float span=length(r.xy-vec2(0.,.05)),worn=smoothstep(.58,.85,skinNoise(vec2(span*46.,r.z*160.)))*smoothstep(.45,1.,span)*near;
  float edge=smoothstep(.55,.9,abs(n.x))*smoothstep(.25,.8,span);
  diffuseColor.rgb=mix(picture*vec3(.9,.86,.82)+.006,vec3(.50,.51,.52),clamp(edge*(.25+.6*worn),0.,.8));
  metalnessFactor=edge*.6;roughnessFactor=mix(.36,.42,worn);skinCoat=.25;
 }else if(kind==${SPINNER}){
  // Polished aluminium, spun on a lathe.
  float ring=length(r.xy-vec2(0.,.05));
  diffuseColor.rgb=vec3(.83,.84,.85)*(.94+.08*skinNoise(vec2(r.z*420.,2.)));
  metalnessFactor=1.;roughnessFactor=.13+.05*grime;skinCoat=0.;
  seam(r.z+2.035,aft,.002,.7);
  if(ring>.03)rivets(vec2(atan(r.x,r.y-.05)*.14,r.z+2.02),normalize(vec3(r.y-.05,-r.x,0.)),aft,.11);
 }else if(kind==${WHEEL}){
  // Tyre: dull rubber round the picture's hub.
  float at=length((vMapUv-vec2(.0404,.0776))/vec2(.0197,.0212));
  bool disc=vMapUv.x<.082&&vMapUv.y<.13;
  float rubber=disc?smoothstep(.56,.60,at):1.;
  diffuseColor.rgb=mix(picture*1.5+.05*grime,vec3(.032,.031,.030)*(.75+.7*grime),rubber);
  metalnessFactor=mix(.6,0.,rubber);roughnessFactor=mix(.40,.92,rubber);skinCoat=0.;
  if(abs(n.x)<.45){
   float tread=ax>.6?ax-1.247:r.x;
   seam(every(tread+.011,.022),out1,.0022,.85);
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.075),.45*grime);
  }
 }else if(kind==${STRUT}){
  // The oleo: a bright piston under a painted cylinder, and its scissor links.
  float bright=smoothstep(.2,.45,light);
  diffuseColor.rgb=mix(vec3(.60,.61,.62),picture*1.1,bright)*(.85+.2*grime);
  metalnessFactor=mix(.95,.1,bright);roughnessFactor=mix(.16,.4,bright);skinCoat=.2;
 }else skinCoat=.8;
 diffuseColor.rgb*=skinTint;
 diffuseColor.rgb*=mix(1.,.88+.10*streak,smoothstep(.55,.2,skinShade));
 vec3 lean=(viewMatrix*vec4(transpose(mat3(uToE))*skinLean,0.)).xyz;
 normal=normalize(normal+lean);
 #ifdef USE_CLEARCOAT
  clearcoatNormal=normalize(clearcoatNormal+lean*.85);
 #endif
}
#include <emissivemap_fragment>`;

/** Runs as the `extra` step of weatherproof(), whose noise functions it uses. */
export function skinDetail(shader, shade, marks) {
  Object.assign(shader.uniforms, { shadeMap: { value: shade }, marksMap: { value: marks } });
  shader.vertexShader = `attribute vec4 rest;attribute vec3 restNormal;flat varying float vKind;${PLACE}` + shader.vertexShader
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n vR=rest.xyz;vRn=restNormal;vKind=rest.w;');
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', `${PLACE}${skinTools(0.0026, true)}${TOOLS}\nvoid main() {`)
    .replace('#include <emissivemap_fragment>', SKIN)
    .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>${COAT}`)
    .replace('#include <aomap_fragment>', SHADED);
}

/**
 * Lightly tinted acrylic. Clear when looked straight through, a mirror of the sky at a slant.
 */
export function finishGlass(material) {
  material.color.setRGB(0.018, 0.03, 0.028);
  material.metalness = 0;
  material.roughness = 0.05;
  material.envMapIntensity = 1.15;
  material.transparent = true;
  material.opacity = 0.12;
  material.depthWrite = false;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
 // Reflections cover what is behind them; the tint alone hides little.
 float mirror=dot(reflectedLight.directSpecular+reflectedLight.indirectSpecular,vec3(.33));
 diffuseColor.a=clamp(diffuseColor.a+mirror/(mirror+.35),0.,.96);
 outgoingLight/=max(diffuseColor.a,.02);
 #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'cessna-glass';
}
