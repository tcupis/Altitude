import * as T from 'three';
const vertexShader = `varying vec2 uv0;
void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const common = `
varying vec2 uv0;
uniform mat3 orientation;
uniform vec2 fov;
uniform vec3 sun;
uniform vec3 eye;
uniform float lightLevel, haze, clock, cover, base, thickness, farZ;
uniform sampler2D depths;
uniform bool preview;
vec3 direction(){return normalize(orientation*vec3((uv0*2.-1.)*fov,-1.));}
float rangeToLand(){
 if(preview)return 600000.;
 float z=texture2D(depths,uv0).r;
 return (exp2(z*log2(farZ+1.))-1.)*length(vec3((uv0*2.-1.)*fov,1.));
}
vec3 air(vec3 d){
 float h=max(d.y+.025,0.);
 float solar=max(dot(d,sun),0.);
 float glow=pow(solar,7.);
 vec3 zenith=mix(vec3(.009,.016,.044),vec3(.008,.097,.285),lightLevel);
 vec3 horizon=mix(vec3(.077,.102,.158),vec3(.405,.63,.88),lightLevel);
 float dusk=smoothstep(.0,.45,lightLevel)*(1.-smoothstep(.45,.99,lightLevel));
 horizon=mix(horizon,vec3(1.,.50,.24),dusk*(.52+.48*glow));
 vec3 c=mix(horizon,zenith,1.-exp(-h*5.3));
 c+=vec3(1.,.79,.5)*(.22*glow+.42*pow(solar,95.)+2.*pow(solar,2300.))*lightLevel;
 return mix(c,horizon,min(.82,haze*550.));
}
`;
const clouds =
  common +
  `
uniform highp sampler3D field;
uniform int steps;
float noise3(vec3 p){return texture(field,p).r;}
float shape(vec3 p){
 float h=(p.y-base)/thickness;
 float edge=smoothstep(0.,.13,h)*(1.-smoothstep(.42,1.,h));
 p.y*=1.32;
 vec3 q=p*.000011;
 float n=noise3(q)*.55+noise3(q*2.13)*.27+noise3(q*4.9)*.18;
 return (n-.715+cover*.39)*4.3+edge*.69-.65;
}
float density(vec3 p){
 float g=shape(p);
 if(g<-.08)return 0.;
 return clamp(g+.25*(noise3(p*.00011)-.54)+.125*(noise3(p*.00035)-.55),0.,1.);
}
void main(){
 vec3 dir=direction();float slope=dir.y;
 if(abs(slope)<.00001)slope=.00001;
 float lo=(base-eye.y)/slope, hi=(base+thickness-eye.y)/slope;
 float start=max(0.,min(lo,hi)), finish=min(min(56000.,rangeToLand()),max(lo,hi));
 if(cover==0.||start>=finish){gl_FragColor=vec4(0.);return;}
 float stride=min(475.,(finish-start)/float(steps));
 float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 float t=start+stride*jitter;
 vec3 acc=vec3(0.);
 float trans=1.;
 vec3 sky=air(dir);
 vec3 loc=eye+vec3(clock*9.,0.,clock*3.);
 float silver=pow(max(0.,dot(dir,sun)),8.);
 for(int i=0;i<56;i++){
   if(i>=steps||t>finish||trans<.013)break;
   vec3 p=loc+t*dir;
   float d=density(p);
   if(d>.001){
    float h=clamp((p.y-base)/thickness,0.,1.);
    float shade=exp(-1.9*max(.0,shape(p+sun*155.))-.95*max(.0,shape(p+sun*420.)));
    vec3 c=mix(vec3(.076,.135,.23),vec3(.58,.66,.74),h);
    c+=vec3(1.,.9,.74)*shade*(.54+.53*silver);
    c*=mix(vec3(.04,.059,.12),vec3(1.,.99,1.),lightLevel);
    c=mix(c,sky,1.-exp(-t*.000043));
    float a=1.-exp(-d*stride*.0052);
    acc+=trans*a*c;trans*=1.-a;
   }
   t+=stride;
 }
 gl_FragColor=vec4(acc,1.-trans);
}`;
const compose =
  common +
  `
uniform sampler2D terrain,cloudTex;
uniform highp sampler3D field;
uniform bool rain;
float hash(vec2 a){return fract(sin(dot(a,vec2(3.12,69.35)))*48719.12);}
void main(){
 vec3 d=direction(); vec3 sky=air(d);
 vec4 ground=texture2D(terrain,uv0);
 float r=rangeToLand();
 vec3 col=sky;
 if(!preview&&ground.a>.15){
   float fog=1.-exp(-r*haze);
   if(cover>0. && sun.y>0.02 && r<45000.){
    vec3 hit=eye+d*r;
    float ray=(base+370.-hit.y)/sun.y;
    vec3 pos=hit+sun*ray+vec3(clock*9.,0.,clock*3.);
    pos.y*=1.32;
    float cloud=texture(field,pos*.000011).r;
    ground.rgb*=1.-.31*smoothstep(.72-.39*cover,.88-.39*cover,cloud)*step(0.,ray);
   }
   col=mix(ground.rgb,air(vec3(d.x,.025,d.z)),fog);
 }
 if(lightLevel<.27&&d.y>.0&&ground.a<.15){
   vec2 a=d.xz/(.16+d.y)*410.;
   col+=vec3(.8)*step(.997,hash(floor(a)))*(1.-smoothstep(.0,.29,length(fract(a)-.5)));
 }
 vec4 v=texture2D(cloudTex,uv0);
 col=col*(1.-v.a)+v.rgb;
 if(rain){
  vec2 q=uv0*vec2(630.,22.);q.x+=uv0.y*68.;q.y+=clock*17.;
  col+=.21*step(.953,hash(floor(q)))*(1.-smoothstep(.0,.46,abs(fract(q.x)-.5)))*fract(q.y);
 }
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
}`;
// Periodic value noise in a 3D texture, filtered in hardware.
function volume() {
  const size = 64,
    data = new Uint8Array(size ** 3);
  let seed = 1337;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const tex = new T.Data3DTexture(data, size, size, size);
  tex.format = T.RedFormat;
  tex.minFilter = tex.magFilter = T.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}
export class Atmosphere {
  constructor(renderer) {
    this.r = renderer;
    this.land = new T.WebGLRenderTarget(1, 1, { depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType) });
    this.cloud = new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
    const values = {
      terrain: this.land.texture,
      depths: this.land.depthTexture,
      cloudTex: this.cloud.texture,
      field: volume(),
      orientation: new T.Matrix3(),
      eye: new T.Vector3(),
      sun: new T.Vector3(),
      fov: new T.Vector2(),
      cover: 0.5,
      clock: 0,
      steps: 38,
      lightLevel: 1,
      base: 1100,
      thickness: 1600,
      haze: 0.000036,
      farZ: 250000,
      rain: false,
      preview: true,
    };
    this.u = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }]));
    const quad = (shader) =>
      new T.Mesh(
        new T.PlaneGeometry(2, 2),
        new T.ShaderMaterial({
          vertexShader,
          fragmentShader: shader,
          uniforms: this.u,
          depthTest: false,
          depthWrite: false,
        }),
      );
    this.sky = quad(clouds);
    this.final = quad(compose);
    this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    this.flat.position.z = 1;
  }
  draw(camera, world, frame, preview) {
    const { r, u, land, cloud } = this;
    const { width: w, height: h } = r.domElement;
    land.setSize(w, h);
    const factor = preview ? 0.72 : [0.28, 0.47, 0.66][frame.quality];
    cloud.setSize(Math.ceil(w * factor), Math.ceil(h * factor));
    const f = Math.tan((camera.fov * Math.PI) / 360);
    camera.updateMatrixWorld();
    u.fov.value.set(f * camera.aspect, f);
    u.orientation.value.setFromMatrix4(camera.matrixWorld);
    u.eye.value.copy(camera.position).add(frame.drift);
    u.sun.value.copy(frame.sunDir);
    u.preview.value = preview;
    u.farZ.value = camera.far;
    u.clock.value = frame.time;
    u.lightLevel.value = frame.sun;
    u.steps.value = preview ? 48 : [18, 30, 46][frame.quality];
    u.cover.value = preview
      ? 0.495
      : { clear: 0, scattered: 0.41, overcast: 0.82, storm: 0.96, fog: 0.68 }[frame.weather];
    u.haze.value = { clear: 0.000019, scattered: 0.000032, overcast: 0.000068, storm: 0.00023, fog: 0.0011 }[
      frame.weather
    ];
    u.base.value = preview ? 850 : frame.weather === 'storm' ? 450 : frame.weather === 'overcast' ? 670 : 1150;
    u.thickness.value = preview ? 1750 : frame.weather === 'storm' ? 4100 : 1750;
    u.rain.value = !preview && frame.weather === 'storm';
    r.setRenderTarget(land);
    r.setClearColor(0, 0);
    r.clear();
    if (!preview) r.render(world, camera);
    r.setRenderTarget(cloud);
    r.clear();
    r.render(this.sky, this.flat);
    r.setRenderTarget(null);
    r.clear();
    r.render(this.final, this.flat);
  }
}
