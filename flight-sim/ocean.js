import * as T from 'three';

// The open sea as a sum of thousands of waves with the energy that the wind gives each
// length (a JONSWAP spectrum), added up on the graphics card with a fast Fourier transform.
// Two square patches repeat side by side: a wide one for swell and a small one for the
// short waves. Each yields the displacement of the surface, for the waves close to the
// camera, and its slopes and foam, for the shading everywhere.
export const PATCH = [512, 32]; // metres; both divide the 65536 m at which positions wrap
const N = 256;
const SPLIT = (2 * Math.PI) / 9; // waves longer than nine metres belong to the wide patch

const vertexShader = 'void main(){gl_Position=vec4(position.xy,0.,1.);}';
const head = `
precision highp float;precision highp sampler2D;
const float N=${N}.;const float TAU=6.28318530718;
vec2 mul(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
`;

// Both patches lie side by side in one picture of 2N x N. Two real fields share one
// complex number, so four complex numbers carry the eight fields of each patch.
const spectrumShader = `${head}
uniform sampler2D noise;
uniform vec2 wind; // direction of travel times speed
uniform float time;
layout(location=0) out vec4 outA;layout(location=1) out vec4 outB;
float energy(vec2 k,float len,float w){
  float U=max(length(wind),1.5),F=120000.;
  float peak=22.*pow(96.2/(U*F),1./3.),alpha=.076*pow(U*U/(F*9.81),.22);
  float s=w<=peak?.07:.09,r=exp(-(w-peak)*(w-peak)/(2.*s*s*peak*peak));
  float S=alpha*96.2/pow(w,5.)*exp(-1.25*pow(peak/w,4.))*pow(3.3,r);
  float c=dot(k,wind)/(len*max(length(wind),.001));
  // Mostly with the wind, with a little sea from everywhere.
  float spread=.92*(c>0.?.6366*c*c:0.)+.08*.1592;
  return S*spread*.5*9.81/(w*len); // per unit of wave number area
}
void main(){
  ivec2 at=ivec2(gl_FragCoord.xy);
  bool fine=at.x>=${N};
  ivec2 n=ivec2(at.x%${N},at.y);
  vec2 m=vec2(n)-N*step(vec2(N*.5),vec2(n));
  float dk=TAU/(fine?${PATCH[1]}.:${PATCH[0]}.);
  vec2 k=m*dk;
  float len=length(k);
  outA=outB=vec4(0.);
  if(len<1e-5||(fine?len<${SPLIT.toFixed(5)}:len>=${SPLIT.toFixed(5)})||abs(m.x)>126.||abs(m.y)>126.)return;
  float w=sqrt(9.81*len);
  ivec2 back=ivec2((${N}-n.x)%${N},(${N}-n.y)%${N});
  int side=fine?${N}:0;
  vec2 g=texelFetch(noise,ivec2(n.x+side,n.y),0).rg,o=texelFetch(noise,ivec2(back.x+side,back.y),0).rg;
  vec2 h0=g*sqrt(energy(k,len,w))*dk*.5,h1=o*sqrt(energy(-k,len,w))*dk*.5;
  float turn=mod(w*time,TAU);
  vec2 e=vec2(cos(turn),-sin(turn));
  vec2 h=mul(h0,e)+mul(vec2(h1.x,-h1.y),vec2(e.x,-e.y));
  vec2 ih=vec2(-h.y,h.x),u=k/len;
  // height and x shift; z shift and x slope; z slope and how far x and z squeeze.
  #define PAIR(a,b) ((a)+vec2(-(b).y,(b).x))
  outA=vec4(PAIR(h,ih*u.x),PAIR(ih*u.y,ih*k.x));
  outB=vec4(PAIR(ih*k.y,-h*k.x*u.x),PAIR(-h*k.y*u.y,-h*k.x*u.y));
}`;

const butterflyShader = `${head}
uniform sampler2D inA,inB;
uniform float size;
uniform bool down;
layout(location=0) out vec4 outA;layout(location=1) out vec4 outB;
void main(){
  ivec2 at=ivec2(gl_FragCoord.xy);
  int side=(at.x/${N})*${N};
  float i=float(down?at.y:at.x-side);
  float even=floor(i/size)*size*.5+mod(i,size*.5);
  ivec2 p=down?ivec2(at.x,int(even)):ivec2(side+int(even),at.y),q=p+(down?ivec2(0,${N / 2}):ivec2(${N / 2},0));
  float a=TAU*i/size;
  vec2 t=vec2(cos(a),sin(a));
  vec4 oA=texelFetch(inA,q,0),oB=texelFetch(inB,q,0);
  outA=texelFetch(inA,p,0)+vec4(mul(t,oA.xy),mul(t,oA.zw));
  outB=texelFetch(inB,p,0)+vec4(mul(t,oB.xy),mul(t,oB.zw));
}`;

const finishShader = `${head}
uniform sampler2D inA,inB,before;
uniform int side;
uniform float dt,choppy;
layout(location=0) out vec4 move;layout(location=1) out vec4 slope;
void main(){
  ivec2 at=ivec2(gl_FragCoord.xy);
  vec4 a=texelFetch(inA,at+ivec2(side,0),0),b=texelFetch(inB,at+ivec2(side,0),0);
  move=vec4(a.y*choppy,a.x,a.z*choppy,1.);
  float xx=1.+choppy*b.y,zz=1.+choppy*b.z,xz=choppy*b.w;
  vec2 s=vec2(a.w/max(xx,.35),b.x/max(zz,.35));
  // Where the surface folds over itself a crest breaks. Its foam lasts a while.
  float fold=xx*zz-xz*xz,fresh=smoothstep(.62,.18,fold);
  float foam=max(fresh,texelFetch(before,at,0).a-dt*.28);
  slope=vec4(s,dot(s,s),clamp(foam,0.,1.));
}`;

export const oceanUniforms = {
  uOcean: { value: false },
  uSlope0: { value: null },
  uSlope1: { value: null },
  uMove0: { value: null },
  uMove1: { value: null },
  uOceanPatch: { value: 0 }, // radius of the moving surface around the camera, 0 for none
  uOceanEye: { value: new T.Vector3() },
};

export class Ocean {
  constructor(renderer) {
    this.r = renderer;
    this.supported = renderer.extensions.has('EXT_color_buffer_float');
    if (!this.supported) return;
    const target = (w, h, options) => new T.WebGLRenderTarget(w, h, { count: 2, depthBuffer: false, ...options });
    const exact = { type: T.FloatType, minFilter: T.NearestFilter, magFilter: T.NearestFilter };
    this.work = [target(N * 2, N, exact), target(N * 2, N, exact)];
    // Two of each: one shows the last state, whose foam the next one builds on.
    this.out = [0, 1].map(() => [0, 1].map(() => {
      const t = target(N, N, { type: T.HalfFloatType, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, generateMipmaps: true, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping });
      t.textures[1].anisotropy = 8;
      return t;
    }));
    this.noise = this.makeNoise();
    const pass = (fragmentShader, uniforms) => new T.ShaderMaterial({ glslVersion: T.GLSL3, vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this.spectrum = pass(spectrumShader, { noise: { value: this.noise }, wind: { value: new T.Vector2(5, 0) }, time: { value: 0 } });
    this.butterfly = pass(butterflyShader, { inA: { value: null }, inB: { value: null }, size: { value: 2 }, down: { value: false } });
    this.finish = pass(finishShader, { inA: { value: null }, inB: { value: null }, before: { value: null }, side: { value: 0 }, dt: { value: 0 }, choppy: { value: 1.15 } });
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.spectrum);
    this.quad.frustumCulled = false;
    this.flat = new T.Camera();
    this.time = 0;
    this.wind = new T.Vector2();
    this.even = 0;
    this.pending = 0;
  }
  // Pairs of normally distributed numbers, the same on every flight.
  makeNoise() {
    let seed = 90210;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 + 1e-10;
    const data = new Float32Array(N * 2 * N * 4);
    for (let i = 0; i < data.length; i += 4) {
      const r = Math.sqrt(-2 * Math.log(random())), a = 2 * Math.PI * random();
      data[i] = r * Math.cos(a);
      data[i + 1] = r * Math.sin(a);
    }
    const t = new T.DataTexture(data, N * 2, N, T.RGBAFormat, T.FloatType);
    t.needsUpdate = true;
    return t;
  }
  pass(material, target) {
    this.quad.material = material;
    this.r.setRenderTarget(target);
    this.r.render(this.quad, this.flat);
  }
  // to: the direction the waves travel; speed: the wind in metres a second.
  update(active, dt, to, speed, often = 1) {
    const o = oceanUniforms;
    o.uOcean.value = active && this.supported;
    if (!o.uOcean.value) return;
    this.pending += Math.min(dt, 0.25);
    if (this.drawn && ++this.skipped < often) return;
    this.skipped = 0;
    // The sea follows a change of wind slowly.
    const x = to.x * speed, y = to.y * speed;
    if (this.drawn) this.wind.lerp(this.aim ??= new T.Vector2(), 0).addScaledVector(this.aim.set(x, y).sub(this.wind), 1 - Math.exp(-this.pending / 20));
    else this.wind.set(x, y);
    this.time += this.pending;
    const { spectrum, butterfly, finish, r } = this, saved = r.getRenderTarget(), { refused } = r.gate;
    spectrum.uniforms.wind.value.copy(this.wind);
    spectrum.uniforms.time.value = this.time;
    let [from, to2] = this.work;
    this.pass(spectrum, from);
    for (const down of [false, true]) {
      for (let size = 2; size <= N; size *= 2) {
        const u = butterfly.uniforms;
        u.inA.value = from.textures[0];
        u.inB.value = from.textures[1];
        u.size.value = size;
        u.down.value = down;
        butterfly.uniformsNeedUpdate = true;
        this.pass(butterfly, to2);
        [from, to2] = [to2, from];
      }
    }
    const next = 1 - this.even, u = finish.uniforms;
    u.inA.value = from.textures[0];
    u.inB.value = from.textures[1];
    u.dt.value = this.pending;
    for (let i = 0; i < 2; i++) {
      u.side.value = i * N;
      u.before.value = this.out[this.even][i].textures[1];
      finish.uniformsNeedUpdate = true;
      this.pass(finish, this.out[next][i]);
      o['uMove' + i].value = this.out[next][i].textures[0];
      o['uSlope' + i].value = this.out[next][i].textures[1];
    }
    this.even = next;
    this.pending = 0;
    this.drawn = r.gate.refused === refused; // or start again once the programs are ready
    r.setRenderTarget(saved);
  }
  restored() {
    this.drawn = false;
  }
}

// The moving surface close to the camera. It takes the place of the flat sea there and
// wears the same material, fed by a small map of the surroundings from above.
const RINGS = 150, SPOKES = 200, NEAREST = 1.2;
export const REACH = 1100;
const MAP = 512;

function surface() {
  const position = new Float32Array((RINGS * SPOKES + 1) * 3), index = [];
  // Rings grow with distance, so that they look alike from the camera.
  const grow = Math.log(REACH / NEAREST) / (RINGS - 1);
  for (let j = 0; j < RINGS; j++) {
    const r = NEAREST * Math.exp(grow * j);
    for (let i = 0; i < SPOKES; i++) {
      const a = ((i + (j % 2) * 0.5) / SPOKES) * Math.PI * 2, o = (1 + j * SPOKES + i) * 3;
      position[o] = Math.cos(a) * r;
      position[o + 1] = 0;
      position[o + 2] = Math.sin(a) * r;
    }
  }
  for (let i = 0; i < SPOKES; i++) {
    index.push(0, 1 + ((i + 1) % SPOKES), 1 + i);
    for (let j = 0; j + 1 < RINGS; j++) {
      const a = 1 + j * SPOKES + i, b = 1 + j * SPOKES + ((i + 1) % SPOKES), c = a + SPOKES, d = b + SPOKES;
      index.push(a, b, c, b, d, c);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(position, 3));
  const normal = new Float32Array(position.length);
  for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
  g.setAttribute('normal', new T.BufferAttribute(normal, 3));
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
  g.setIndex(index);
  return g;
}

export class NearSea {
  // material(texture, sea): the terrain material over a given surface map.
  constructor(renderer, scene, material) {
    this.r = renderer;
    this.map = new T.WebGLRenderTarget(MAP, MAP, { depthBuffer: true, generateMipmaps: false, minFilter: T.LinearFilter });
    this.top = new T.OrthographicCamera(-REACH, REACH, REACH, -REACH, 1, 20000);
    this.top.up.set(0, 0, -1);
    this.scene = new T.Scene();
    this.flatMaterial = new T.ShaderMaterial({
      uniforms: { dataMap: { value: null } }, side: T.DoubleSide,
      vertexShader: 'varying vec2 at;void main(){at=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying vec2 at;uniform sampler2D dataMap;void main(){gl_FragColor=vec4(texture2D(dataMap,at).rgb,1.);}',
    });
    this.mesh = new T.Mesh(surface(), material(this.map.texture, true));
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    this.mesh.name = 'Waves';
    scene.add(this.mesh);
    this.age = Infinity;
    this.holes = new Set();
    // Compiled ahead of time: the surface itself, and ground with a hole for it.
    this.sample = new T.Mesh(new T.BufferGeometry(), material(this.map.texture, false));
    this.sample.material.defines = { SEA_HOLE: '' };
    this.sample.receiveShadow = true;
  }
  restored() {
    this.age = Infinity;
  }
  // Tiles under the moving surface leave their own sea out. Only they pay for the test.
  dig(tiles) {
    const near = new Set(tiles.filter((t) => Math.hypot(t.group.matrix.elements[12], t.group.matrix.elements[14]) < t.space.span * 0.75 + REACH * 1.2).map((t) => t.material));
    for (const m of new Set([...near, ...this.holes])) {
      if (near.has(m) === this.holes.has(m)) continue;
      m.defines = near.has(m) ? { SEA_HOLE: '' } : {};
      m.needsUpdate = true;
    }
    this.holes = near;
  }
  // tiles: the visible ones that hold sea.
  update(on, eye, frame, tiles, dt) {
    this.age += dt;
    const o = oceanUniforms;
    on &&= this.ready && o.uOcean.value && tiles.length > 0 && eye.y < 420;
    this.mesh.visible = on;
    // From higher up the waves are too small to stand out.
    o.uOceanPatch.value = on ? REACH : 0;
    this.dig(on ? tiles : []);
    if (!on) return;
    o.uOceanEye.value.set(eye.x, 0, eye.z);
    this.mesh.position.copy(o.uOceanEye.value);
    // Drawn around the camera as it was then; the shader looks up where it is now.
    const x = eye.x + frame.drift.x, z = eye.z + frame.drift.z;
    const far = Math.hypot(x - this.x, z - this.z);
    if (!(far < 90) || this.age > 1.5) {
      this.age = 0;
      this.x = x;
      this.z = z;
      this.top.position.set(eye.x, 9000, eye.z);
      this.top.lookAt(eye.x, 0, eye.z);
      this.scene.clear();
      for (const tile of tiles) {
        const mesh = new T.Mesh(tile.mesh.geometry, this.flatMaterial);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(tile.group.matrix);
        mesh.frustumCulled = false;
        const data = tile.material.userData.dataMap;
        mesh.onBeforeRender = () => {
          this.flatMaterial.uniforms.dataMap.value = data;
          this.flatMaterial.uniformsNeedUpdate = true;
        };
        this.scene.add(mesh);
      }
      const saved = this.r.getRenderTarget(), { refused } = this.r.gate;
      this.r.setRenderTarget(this.map);
      this.r.clear();
      this.r.render(this.scene, this.top);
      if (this.r.gate.refused > refused) this.age = Infinity;
      this.r.setRenderTarget(saved);
      this.scene.clear();
    }
    this.mesh.material.userData.shift.value.set((x - this.x) / (2 * REACH), (z - this.z) / (2 * REACH));
  }
}
