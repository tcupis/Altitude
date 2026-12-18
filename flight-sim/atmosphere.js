import * as T from 'three';
// The sky colour for a view direction. Shared with the terrain water shader so
// reflections match the sky; the uniform names are parameters.
export const airGLSL = (sun = 'sun', light = 'lightLevel', haze = 'haze') => `
vec3 air(vec3 d){
 float h=max(d.y+.025,0.);
 float solar=max(dot(d,${sun}),0.);
 float glow=pow(solar,7.);
 vec3 zenith=mix(vec3(.009,.016,.044),vec3(.008,.097,.285),${light});
 vec3 horizon=mix(vec3(.077,.102,.158),vec3(.405,.63,.88),${light});
 float dusk=smoothstep(.0,.45,${light})*(1.-smoothstep(.45,.99,${light}));
 horizon=mix(horizon,vec3(1.,.50,.24),dusk*(.52+.48*glow));
 vec3 c=mix(horizon,zenith,1.-exp(-h*5.3));
 c+=vec3(1.,.79,.5)*(.22*glow+.42*pow(solar,95.)+9.*pow(solar,2300.))*${light};
 return mix(c,horizon,min(.82,${haze}*550.));
}
`;
// NOAA solar position (general solar position approximation). Returns the
// unit vector to the sun in the local frame: +X east, +Y up, -Z north.
// The time-of-day presets are UTC hours on a fixed equinox day.
export const SUN_DAY = 265;
export function sunDirection(lat, lon, utcHours, out, day = SUN_DAY) {
  const d = day + Math.floor(utcHours / 24),
    h = ((utcHours % 24) + 24) % 24,
    g = ((2 * Math.PI) / 365) * (d - 1 + (h - 12) / 24);
  const eqtime =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const solarMinutes = h * 60 + eqtime + 4 * lon,
    hourAngle = ((solarMinutes / 4 - 180) * Math.PI) / 180,
    phi = (lat * Math.PI) / 180;
  const sinEl = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle),
    el = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  // Azimuth from north, clockwise.
  const az =
    Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) + Math.PI;
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}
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
float depthRange(vec2 p){
 float z=texture2D(depths,p).r;
 return (exp2(z*log2(farZ+1.))-1.)*length(vec3((p*2.-1.)*fov,1.));
}
float rangeToLand(){
 if(preview&&texture2D(depths,uv0).r>=.99999)return 600000.;
 return depthRange(uv0);
}
${airGLSL()}`;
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
uniform vec2 texel;
float hash(vec2 a){return fract(sin(dot(a,vec2(3.12,69.35)))*48719.12);}
void main(){
 vec3 d=direction(); vec3 sky=air(d);
 vec4 ground=texture2D(terrain,uv0);
 float r=rangeToLand();
 // Multisampled edges resolve to one depth sample: use the nearest neighbour so
 // aircraft silhouettes against the sky are not fogged to the horizon colour.
 if(ground.a<.999&&ground.a>.001){
   for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)r=min(r,depthRange(uv0+vec2(i,j)*texel));
 }
 vec3 col=sky;
 if(ground.a>.001){
   float fog=1.-exp(-r*haze);
   if(!preview && cover>0. && sun.y>0.02 && r<45000.){
    vec3 hit=eye+d*r;
    float ray=(base+370.-hit.y)/sun.y;
    vec3 pos=hit+sun*ray+vec3(clock*9.,0.,clock*3.);
    pos.y*=1.32;
    float cloud=texture(field,pos*.000011).r;
    ground.rgb*=1.-.31*smoothstep(.72-.39*cover,.88-.39*cover,cloud)*step(0.,ray);
   }
   // The land target is premultiplied over a transparent clear: blend partial
   // coverage (antialiased edges, the propeller disc) over the sky.
   col=mix(ground.rgb,air(vec3(d.x,.025,d.z))*ground.a,fog)+sky*(1.-ground.a);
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
}`;
// Environment cube for image-based lighting: the same sky, a dim ground below
// the horizon and a grey cast that grows with cloud cover.
const envSky =
  common +
  `
varying vec3 dir0;
void main(){
 vec3 d=normalize(dir0);
 vec3 c=air(d);
 float l=dot(c,vec3(.2126,.7152,.0722));
 c=mix(c,vec3(l)*vec3(.93,.96,1.),cover*.65);
 vec3 ground=vec3(.072,.08,.066)*(lightLevel*1.6+.04);
 c=mix(c,ground,smoothstep(.02,-.06,d.y));
 gl_FragColor=vec4(c,1.);
}`;
const envVertex = `varying vec3 dir0;varying vec2 uv0;
void main(){uv0=uv;dir0=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
// Bloom: a 13-tap downsample chain and a tent upsample, after Jimenez (2014).
const down = `varying vec2 uv0;
uniform sampler2D src;uniform vec2 texel;uniform bool first;
vec3 t(float x,float y){return texture2D(src,uv0+vec2(x,y)*texel).rgb;}
void main(){
 vec3 c=t(0.,0.)*.125+(t(-2.,2.)+t(2.,2.)+t(-2.,-2.)+t(2.,-2.))*.03125
  +(t(0.,2.)+t(-2.,0.)+t(2.,0.)+t(0.,-2.))*.0625+(t(-1.,1.)+t(1.,1.)+t(-1.,-1.)+t(1.,-1.))*.125;
 if(first)c=min(c,vec3(60.));
 gl_FragColor=vec4(c,1.);
}`;
const up = `varying vec2 uv0;
uniform sampler2D src;uniform vec2 texel;
vec3 t(float x,float y){return texture2D(src,uv0+vec2(x,y)*texel).rgb;}
void main(){
 vec3 c=t(0.,0.)*4.+(t(-1.,0.)+t(1.,0.)+t(0.,-1.)+t(0.,1.))*2.+t(-1.,-1.)+t(1.,-1.)+t(-1.,1.)+t(1.,1.);
 gl_FragColor=vec4(c/16.,1.);
}`;
const output = `varying vec2 uv0;
uniform sampler2D hdr,bloom;uniform float strength;
void main(){
 vec3 c=mix(texture2D(hdr,uv0).rgb,texture2D(bloom,uv0).rgb,strength);
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 float n=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 gl_FragColor.rgb+=(n-.5)/255.;
}`;
const LEVELS = 6;
const hdrTarget = (options = {}) =>
  new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false, ...options });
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
    // Linear HDR targets. The land target is multisampled and keeps its depth
    // for fog, cloud occlusion and the aircraft, which shares it.
    this.land = hdrTarget({
      depthBuffer: true,
      samples: 4,
      depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
    });
    this.cloud = hdrTarget();
    this.hdr = hdrTarget({ depthBuffer: true, samples: 4 });
    this.chain = Array.from({ length: LEVELS }, () => hdrTarget());
    const values = {
      terrain: this.land.texture,
      depths: this.land.depthTexture,
      cloudTex: this.cloud.texture,
      field: volume(),
      orientation: new T.Matrix3(),
      eye: new T.Vector3(),
      sun: new T.Vector3(),
      fov: new T.Vector2(),
      texel: new T.Vector2(),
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
    const plane = new T.PlaneGeometry(2, 2);
    const quad = (shader, uniforms = this.u, extra = {}) =>
      new T.Mesh(
        plane,
        new T.ShaderMaterial({
          vertexShader,
          fragmentShader: shader,
          uniforms,
          depthTest: false,
          depthWrite: false,
          ...extra,
        }),
      );
    this.sky = quad(clouds);
    this.final = quad(compose);
    this.bu = { src: { value: null }, texel: { value: new T.Vector2() }, first: { value: false } };
    this.down = quad(down, this.bu);
    this.up = quad(up, this.bu, { blending: T.AdditiveBlending });
    this.ou = {
      hdr: { value: this.hdr.texture },
      bloom: { value: this.chain[0].texture },
      strength: { value: 0.05 },
    };
    this.out = quad(output.replace('texture2D(bloom,uv0).rgb', `texture2D(bloom,uv0).rgb/${LEVELS}.`), this.ou);
    this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    this.flat.position.z = 1;
    // Sky environment for image-based lighting, refreshed as the sun moves.
    this.envScene = new T.Scene();
    this.envScene.add(
      new T.Mesh(
        new T.SphereGeometry(10, 48, 24),
        new T.ShaderMaterial({
          vertexShader: envVertex,
          fragmentShader: envSky,
          uniforms: this.u,
          side: T.BackSide,
          depthWrite: false,
        }),
      ),
    );
    this.cube = new T.WebGLCubeRenderTarget(64, { type: T.HalfFloatType });
    this.cubeCam = new T.CubeCamera(1, 100, this.cube);
    this.pmrem = new T.PMREMGenerator(renderer);
    this.envTarget = null;
    this.envSun = new T.Vector3(0, -1, 0);
    this.envKey = '';
    this.envTime = -1e9;
  }
  get environment() {
    return this.envTarget?.texture ?? null;
  }
  refreshEnvironment(frame, preview) {
    const key = frame.weather + (preview ? 'p' : '');
    if (
      this.envTarget &&
      key === this.envKey &&
      this.envSun.distanceToSquared(frame.sunDir) < 1e-4 &&
      frame.time - this.envTime < 5
    )
      return;
    this.envKey = key;
    this.envSun.copy(frame.sunDir);
    this.envTime = frame.time;
    this.u.preview.value = true;
    this.cubeCam.update(this.r, this.envScene);
    this.u.preview.value = preview;
    this.envTarget = this.pmrem.fromCubemap(this.cube.texture, this.envTarget);
  }
  // scenes are drawn in order into the land target with the world camera;
  // overlay is a [scene, camera] pair drawn over the composed image (the cockpit).
  draw(camera, scenes, frame, preview, overlay) {
    const { r, u, land, cloud, hdr } = this;
    const { width: w, height: h } = r.domElement;
    const samples = frame.quality === 0 ? 0 : 4;
    if (land.samples !== samples) {
      land.dispose();
      hdr.dispose();
      land.samples = hdr.samples = samples;
    }
    land.setSize(w, h);
    hdr.setSize(w, h);
    const factor = preview ? 0.72 : [0.28, 0.47, 0.66][frame.quality];
    cloud.setSize(Math.ceil(w * factor), Math.ceil(h * factor));
    const f = Math.tan((camera.fov * Math.PI) / 360);
    camera.updateMatrixWorld();
    u.fov.value.set(f * camera.aspect, f);
    u.texel.value.set(1 / w, 1 / h);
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
    this.refreshEnvironment(frame, preview);
    r.setClearColor(0, 0);
    r.setRenderTarget(land);
    r.clear();
    for (const scene of scenes) if (scene) r.render(scene, camera);
    r.setRenderTarget(cloud);
    r.clear();
    r.render(this.sky, this.flat);
    r.setRenderTarget(hdr);
    r.clear();
    r.render(this.final, this.flat);
    if (overlay) {
      r.clearDepth();
      r.render(overlay[0], overlay[1]);
    }
    const bloom = frame.quality > 0;
    if (bloom) this.bloom(w, h);
    this.ou.strength.value = bloom ? 0.045 : 0;
    r.setRenderTarget(null);
    r.clear();
    r.render(this.out, this.flat);
  }
  bloom(w, h) {
    const { r, bu, chain } = this;
    let src = this.hdr.texture,
      sw = w,
      sh = h;
    for (let i = 0; i < LEVELS; i++) {
      bu.src.value = src;
      bu.texel.value.set(1 / sw, 1 / sh);
      bu.first.value = i === 0;
      sw = Math.max(1, sw >> 1);
      sh = Math.max(1, sh >> 1);
      chain[i].setSize(sw, sh);
      r.setRenderTarget(chain[i]);
      r.render(this.down, this.flat);
      src = chain[i].texture;
    }
    for (let i = LEVELS - 1; i > 0; i--) {
      bu.src.value = chain[i].texture;
      bu.texel.value.set(1 / chain[i].width, 1 / chain[i].height);
      r.setRenderTarget(chain[i - 1]);
      r.render(this.up, this.flat);
    }
  }
}
