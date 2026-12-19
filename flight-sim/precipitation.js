import * as T from 'three';

// Rain, snow and hail in the air around the camera. Each drop has a place in the
// world that the camera moves past, so parallax and the point they stream from
// follow from the motion. A drop is drawn as long as it travels in one exposure
// and its light is spread over that length: falling rain shows as short strokes
// beside a parked aircraft, and all but vanishes at flying speed, where the
// weather is seen on the glass and as murk instead.
const COUNT = 8000;
const BOX = [36, 26, 36];
const EXPOSURE = 1 / 45;

const vertexShader = `
attribute vec4 seed;
uniform vec3 box,run,centre,velocity,lampAt,lampTo,scatter;
uniform float exposure,snow,hail,nearest,height,clock,beam,strength;
uniform sampler2D lut;
varying vec2 vAt; varying float vAlpha,vRange,vSoft; varying vec3 vLight;
void main(){
 bool flake=seed.w<snow,stone=!flake&&fract(seed.w*57.31)<hail*.35;
 vec3 p=(fract((seed.xyz*box+run-centre)/box+.5)-.5)*box+centre;
 float size=flake?mix(.005,.012,fract(seed.w*91.7)):stone?.0055:mix(.0016,.0036,fract(seed.w*33.1));
 if(flake)p+=.22*vec3(sin(clock*1.7+seed.x*50.),sin(clock*1.1+seed.z*60.)*.4,cos(clock*1.4+seed.y*50.));
 mat3 turn=mat3(viewMatrix);
 vec3 head=turn*p,tail=turn*(p-velocity*exposure*(.8+.4*seed.x));
 float range=length(p),speed=length(velocity),travel=speed*exposure;
 vAlpha=0.;vAt=position.xy;vRange=-head.z;vSoft=flake?1.:0.;vLight=vec3(0.);
 gl_Position=vec4(2.,2.,2.,1.);
 if(head.z>-nearest)return;
 if(tail.z>-nearest)tail=mix(head,tail,(head.z+nearest)/(head.z-tail.z));
 vec4 a=projectionMatrix*vec4(head,1.),b=projectionMatrix*vec4(tail,1.);
 float aspect=projectionMatrix[1][1]/projectionMatrix[0][0];
 vec2 one=a.xy/a.w,two=b.xy/b.w,along=(two-one)*vec2(aspect,1.);
 float reach=length(along),pixel=2./height;
 along=reach>1e-5?along/reach:vec2(0.,1.);
 // Nothing thinner than a pixel: it is drawn a pixel wide and fainter instead.
 float wide=size*projectionMatrix[1][1]/a.w,drawn=max(wide,pixel*(flake?1.5:.75));
 vec2 across=vec2(-along.y,along.x);
 vec2 at=mix(one,two,position.y*.5+.5)+(across*position.x+along*position.y)*drawn/vec2(aspect,1.);
 gl_Position=vec4(at,0.,1.);
 float spread=1./(1.+travel/(flake?.10:stone?.30:.30));
 float calm=mix(1.,.22,smoothstep(30.,100.,speed));
 float edge=smoothstep(nearest,nearest*2.,-head.z)*(1.-smoothstep(box.x*.30,box.x*.62,range));
 vAlpha=strength*(flake?.95:stone?.7:.75)*sqrt(clamp(wide/drawn,.06,1.))*spread*calm*edge;
 // They are lit by the sky, the landing lights and the aircraft's flashing lamps.
 vec3 sky=texelFetch(lut,ivec2(3,0),0).rgb;
 vec3 ray=p-lampAt;
 float d=length(ray);
 float cone=smoothstep(.90,.985,dot(ray/max(d,.01),lampTo))*beam/(1.+d*d/500.);
 vLight=vec3(dot(sky,vec3(.3333)))*3.*(flake||stone?vec3(1.):vec3(1.02,1.06,1.10))+.006+vec3(1.,.95,.84)*cone*1.6+scatter*2.5;
}`;

const fragmentShader = `
uniform sampler2D landDepth; uniform float logFar;
varying vec2 vAt; varying float vAlpha,vRange,vSoft; varying vec3 vLight;
void main(){
 float r=mix(abs(vAt.x),length(vAt),vSoft);
 float alpha=vAlpha*(1.-smoothstep(.35,1.,r))*(1.-smoothstep(.55,1.,abs(vAt.y))*(1.-vSoft));
 if(alpha<.002)discard;
 float land=exp2(texelFetch(landDepth,ivec2(gl_FragCoord.xy),0).r*logFar)-1.;
 if(vRange>land)discard;
 gl_FragColor=vec4(vLight,alpha);
}`;

export class Precipitation {
  constructor(scene, depth, lut) {
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(COUNT * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    g.setAttribute('seed', new T.InstancedBufferAttribute(seed, 4));
    g.instanceCount = 0;
    const vec = () => ({ value: new T.Vector3() }),
      num = (value = 0) => ({ value });
    this.uniforms = {
      box: { value: new T.Vector3(...BOX) }, run: vec(), centre: vec(), velocity: vec(), lampAt: vec(), lampTo: vec(), scatter: vec(),
      exposure: num(EXPOSURE), snow: num(), hail: num(), nearest: num(1), height: num(900), clock: num(), beam: num(), strength: num(),
      lut: num(lut), landDepth: num(depth), logFar: num(20),
    };
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ uniforms: this.uniforms, vertexShader, fragmentShader, transparent: true, side: T.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false }));
    this.mesh.name = 'Precipitation';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.place = new T.Vector3();
    this.was = new T.Vector3();
    this.moved = new T.Vector3();
    this.view = null;
  }
  // rain, snow: 0-1 amounts at the camera. frame.flow is how the drops move past
  // the aircraft, in world axes; the fly-by camera stands still and sees them fall.
  update(camera, frame, rain, snow, dt, height) {
    const u = this.uniforms,
      amount = frame.flow ? Math.max(rain, snow) : 0;
    this.mesh.visible = amount > 0.01;
    this.place.copy(camera.position).setY(camera.position.y - frame.alt);
    if (!this.mesh.visible) {
      this.view = null;
      return;
    }
    this.moved.set(0, 0, 0);
    if (frame.viewIndex === 3 && this.view === 3 && dt > 0) {
      this.moved.copy(this.place).sub(this.was).divideScalar(dt);
      // The camera has been set up somewhere new.
      if (this.moved.length() > 450) this.moved.copy(frame.flow).setY(0);
    }
    this.view = frame.viewIndex;
    this.was.copy(this.place);
    u.velocity.value.copy(frame.flow).sub(this.moved);
    u.run.value.addScaledVector(u.velocity.value, dt);
    for (const [i, k] of ['x', 'y', 'z'].entries()) u.run.value[k] = ((u.run.value[k] % BOX[i]) + BOX[i]) % BOX[i];
    camera.getWorldDirection(u.centre.value).multiplyScalar(BOX[0] * 0.28);
    this.mesh.geometry.instanceCount = Math.round(COUNT * Math.min(1, 0.12 + amount * 0.88));
    u.snow.value = snow > 0 ? snow / (snow + rain) : 0;
    u.hail.value = frame.hail || 0;
    u.strength.value = Math.min(1, 0.35 + amount * 0.65) * Math.min(1, amount * 8);
    // Beyond the nose or the propeller from the cockpit.
    u.nearest.value = frame.viewIndex === 1 ? 3.2 : 1.1;
    u.height.value = height;
    u.logFar.value = Math.log2(camera.far + 1);
    u.clock.value = frame.time % 3600;
    u.beam.value = frame.beam || 0;
    if (frame.lamp) {
      u.lampAt.value.copy(frame.lamp.position).sub(camera.position);
      u.lampTo.value.copy(frame.lamp.target.position).sub(frame.lamp.position).normalize();
    }
    if (frame.scatter) u.scatter.value.copy(frame.scatter);
  }
}
