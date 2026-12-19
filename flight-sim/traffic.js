// Street lamps and moving traffic for streamed tiles. Cars follow the tile's
// road routes entirely in the vertex shader, so a tile costs one draw however
// many there are. After dark each car and lamp is also a point of light, and
// nearby cars throw a beam ahead and a red spill behind onto the road.
import * as THREE from 'three';
import { terrainUniforms } from './terrain-material.js';
import { FAR_SHADOW } from './shadows.js';

// Height of the picture in pixels over twice the tangent of half the view angle.
const pixels = { value: 900 };
const size = new THREE.Vector2();
const measure = (renderer, scene, camera) => {
  const target = renderer.getRenderTarget();
  const h = target ? target.height : renderer.getDrawingBufferSize(size).y;
  pixels.value = (h * camera.projectionMatrix.elements[5]) / 2;
};

const LOGDEPTH = 'gl_Position.z = (log2(max(1e-6,1.+gl_Position.w))*logDepthBufFC-1.)*gl_Position.w;';
const FOLLOW = `
  uniform highp sampler2D routeMap; uniform float uTime;
  attribute vec4 drive; attribute vec3 trim;
  vec3 routeAt(float i){ int k=int(i+.5); return texelFetch(routeMap,ivec2(k%256,k/256),0).xyz; }
  float along; // where on the route the car is, in points
  // The road this many metres ahead of the car, and that far to its right
  // (points are 8 m apart). Stops at the end of the route.
  vec3 roadAhead(float metres, float right){
    float s = clamp(along+sign(drive.w)*metres/8.,0.,drive.y);
    float i = min(floor(s),drive.y-1.);
    vec3 a = routeAt(drive.x+i), b = routeAt(drive.x+i+1.), way = (b-a)*sign(drive.w);
    return mix(a,b,s-i)+normalize(vec3(-way.z,0.,way.x))*right;
  }
  float carLength(){ return trim.y>1.5 ? 9.+5.*trim.z : trim.y>.5 ? 5.2 : 4.35; }
  // Position on the route, travel direction and a fade at its two ends.
  void follow(out vec3 place, out vec3 ahead, out float shown){
    float t = mod(drive.z+abs(drive.w)*uTime,drive.y);
    float s = drive.w>0. ? t : drive.y-t;
    float i = min(floor(s),drive.y-1.);
    along = s;
    vec3 a = routeAt(drive.x+i), b = routeAt(drive.x+i+1.);
    float f = s-i;
    // Round the corner between straight pieces.
    vec3 other = f<.5 ? (i>0. ? a-routeAt(drive.x+i-1.) : b-a) : (i<drive.y-1.5 ? routeAt(drive.x+i+2.)-b : b-a);
    ahead = normalize(mix(b-a,other,abs(f-.5)))*sign(drive.w);
    place = mix(a,b,f)+normalize(vec3(-ahead.z,0.,ahead.x))*trim.x;
    shown = smoothstep(0.,1.,min(t,drive.y-t));
  }`;

// A body and a cabin, in unit dimensions: x across, y up, z back from the nose.
let car;
function carGeometry() {
  if (car) return car;
  const position = [],
    normal = [],
    part = [],
    index = [];
  const quad = (pts, n, p) => {
    const k = position.length / 3;
    for (const q of pts) {
      position.push(...q);
      normal.push(...n);
      part.push(p);
    }
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  // y0, y1, half width below and above, front and back below and above.
  const box = (y0, y1, w0, w1, f0, f1, b0, b1, side, top) => {
    quad([[-w0, y0, f0], [-w1, y1, f1], [w1, y1, f1], [w0, y0, f0]], [0, 0.35, -0.94], side);
    quad([[w0, y0, b0], [w1, y1, b1], [-w1, y1, b1], [-w0, y0, b0]], [0, 0.35, 0.94], side);
    quad([[-w0, y0, b0], [-w1, y1, b1], [-w1, y1, f1], [-w0, y0, f0]], [-0.97, 0.2, 0], side);
    quad([[w0, y0, f0], [w1, y1, f1], [w1, y1, b1], [w0, y0, b0]], [0.97, 0.2, 0], side);
    quad([[-w1, y1, f1], [-w1, y1, b1], [w1, y1, b1], [w1, y1, f1]], [0, 1, 0], top);
  };
  box(0.02, 0.24, 0.46, 0.5, -0.47, -0.5, 0.47, 0.5, 2, 0);
  box(0.24, 0.6, 0.5, 0.47, -0.5, -0.47, 0.5, 0.48, 0, 0);
  box(0.6, 1, 0.45, 0.36, -0.2, -0.06, 0.42, 0.28, 1, 0);
  // Lamp lenses: a pair at the front, a pair at the back.
  for (const x of [-0.37, 0.37]) {
    const a = x - 0.1,
      b = x + 0.1;
    quad([[a, 0.4, -0.506], [a, 0.54, -0.496], [b, 0.54, -0.496], [b, 0.4, -0.506]], [0, 0, -1], 3);
    quad([[b, 0.4, 0.506], [b, 0.54, 0.496], [a, 0.54, 0.496], [a, 0.4, 0.506]], [0, 0, 1], 4);
  }
  car = new THREE.BufferGeometry();
  car.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  car.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  car.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  car.setIndex(index);
  return car;
}

function carMaterial(routeMap, transition) {
  const material = new THREE.MeshLambertMaterial();
  material.customProgramCacheKey = () => 'traffic';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { routeMap, transition, uPixels: pixels, uTime: terrainUniforms.uTime, uNight: terrainUniforms.uNight });
    shader.vertexShader = `${FOLLOW}\nuniform vec3 transition; uniform float uPixels, uNight; attribute float part; varying vec3 vPaint, vLens;\n` + shader.vertexShader
      .replace('#include <logdepthbuf_pars_vertex>', 'uniform float logDepthBufFC;')
      .replace('#include <logdepthbuf_vertex>', LOGDEPTH)
      .replace('#include <beginnormal_vertex>', `
        vec3 place, ahead; float shown; follow(place,ahead,shown);
        vec3 across = normalize(vec3(-ahead.z,0.,ahead.x)), above = cross(across,ahead);
        vec3 objectNormal = across*normal.x+above*normal.y-ahead*normal.z;`)
      .replace('#include <begin_vertex>', `
        vec3 dims = trim.y>1.5 ? vec3(2.5,3.7,carLength()) : trim.y>.5 ? vec3(2.,2.2,carLength()) : vec3(1.82,1.46,carLength());
        // Vans and lorries: the cabin fills the whole plan.
        vec3 unit = position;
        if(trim.y>.5 && position.y>.59) unit.xz = sign(position.xz)*vec2(.5,.49);
        if(part>2.5) unit.y *= trim.y>1.5 ? .5 : trim.y>.5 ? .7 : 1.;
        float away = length((modelViewMatrix*vec4(place,1.)).xyz);
        // Keep distant cars about a pixel wide, and end them before they alias.
        float grow = clamp(away/(uPixels*1.5),1.,1.7)*shown*step(away,3400.)*step(.5,transition.x);
        vec3 p = unit*dims*grow;
        vec3 transformed = place+across*p.x+above*p.y-ahead*p.z;
        float pick = fract(trim.z*7.31);
        vec3 paint = pick<.24 ? vec3(.62) : pick<.42 ? vec3(.028) : pick<.60 ? vec3(.16,.165,.17) : pick<.74 ? vec3(.36,.37,.38)
          : pick<.84 ? vec3(.03,.07,.20) : pick<.93 ? vec3(.33,.025,.02) : pick<.97 ? vec3(.05,.12,.08) : vec3(.45,.33,.08);
        if(trim.y>.5 && pick>.3) paint = mix(paint,vec3(.6),.75);
        vLens = part>3.5 ? vec3(1.,.03,.012)*1.6*uNight : part>2.5 ? vec3(1.,.93,.80)*4.*uNight : vec3(0.);
        vPaint = part>3.5 ? vec3(.22,.012,.01) : part>2.5 ? vec3(.55) : part>1.5 ? vec3(.012) : part>.5 && trim.y<1.5 ? vec3(.022,.028,.034) : paint;`);
    shader.fragmentShader = 'varying vec3 vPaint, vLens;\n' + shader.fragmentShader
      .replace('#include <logdepthbuf_pars_fragment>', '')
      .replace('#include <logdepthbuf_fragment>', '')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vPaint;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vLens;')
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${FAR_SHADOW}`);
  };
  return material;
}

// One or two spots of glare in a sprite; vPair is half their separation.
const GLARE = `
  varying vec3 vGlow; varying vec3 vPair;
  float spot(vec2 q){ float r = dot(q,q); return r>1. ? 0. : exp(-r*9.)+.10*(1.-r)*(1.-r); }
  void main(){
    vec2 q = gl_PointCoord*2.-1.;
    float core = .5*(spot((q-vPair.xy)/vPair.z)+spot((q+vPair.xy)/vPair.z));
    if(core<=0.) discard;
    gl_FragColor = vec4(vGlow*core,0.); // the haze pass reads alpha: leave it alone
  }`;

const points = (uniforms, vertexShader) =>
  new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader: GLARE, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
  });

function carLights(routeMap, transition) {
  return points({ routeMap, transition, uPixels: pixels, uTime: terrainUniforms.uTime, uNight: terrainUniforms.uNight }, `${FOLLOW}
    uniform vec3 transition; uniform float uPixels, uNight, logDepthBufFC; varying vec3 vGlow, vPair;
    void main(){
      vec3 place, ahead; float shown; follow(place,ahead,shown);
      vec4 mv = modelViewMatrix*vec4(place+vec3(0.,trim.y>1.5 ? .87 : .7,0.),1.);
      vec3 heading = normalize((modelViewMatrix*vec4(ahead,0.)).xyz);
      float facing = dot(heading,normalize(-mv.xyz)), away = length(mv.xyz);
      // Just clear of the bumper that faces the viewer.
      mv.xyz += heading*(facing>0. ? 1. : -1.)*(carLength()*.5+.3);
      float front = smoothstep(-.05,.25,facing), back = 1.-smoothstep(-.25,.05,facing);
      // Beams are narrow: brightest when the car points at the viewer.
      vGlow = vec3(1.,.90,.74)*front*(.9+5.*pow(max(facing,0.),6.))+vec3(1.,.035,.015)*back*1.5;
      float px = uPixels*1.5/away;
      float glare = clamp(px*2.4,3.4,26.);
      // The left and right lamp part as the car comes close.
      vec3 across = (modelViewMatrix*vec4(normalize(vec3(-ahead.z,0.,ahead.x)),0.)).xyz;
      vec2 gap = across.xy*(trim.y>1.5 ? .92 : .68)*uPixels/away;
      gl_PointSize = glare+2.*length(gap);
      vPair = vec3(gap.x,-gap.y,glare*.5)*2./gl_PointSize;
      vGlow *= 1.+smoothstep(.15,.6,length(gap)/glare);
      vGlow *= uNight*shown*transition.x*min(1.,pow(1900./away,2.))*(1.-smoothstep(4500.,7000.,away));
      gl_Position = projectionMatrix*mv;
      ${LOGDEPTH}
    }`);
}

// Light the cars throw on the road: a strip ahead and a patch behind, laid on
// the route's own heights so they climb and dip with it.
const BEAM = 2400; // metres
let beam;
function beamGeometry() {
  if (beam) return beam;
  const position = [],
    index = [];
  const strip = (steps, half) => {
    steps.forEach((d, i) => {
      const k = position.length / 3;
      position.push(-half, 0, d, half, 0, d);
      if (i) index.push(k - 2, k - 1, k, k - 1, k + 1, k);
    });
  };
  strip([0, 8, 16, 26, 38], 8); // its first ten vertices
  strip([0, -4, -9], 4.5);
  beam = new THREE.BufferGeometry();
  beam.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  beam.setIndex(index);
  return beam;
}
function beamMaterial(routeMap, transition) {
  return new THREE.ShaderMaterial({
    uniforms: { routeMap, transition, uTime: terrainUniforms.uTime, uNight: terrainUniforms.uNight },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
    vertexShader: `${FOLLOW}
    uniform vec3 transition; uniform float uNight, logDepthBufFC; varying vec2 vRoad; varying vec3 vBeam;
    void main(){
      vec3 place, ahead; float shown; follow(place,ahead,shown);
      float d = position.z, reach = d+(d>0. || gl_VertexID<10 ? 1. : -1.)*carLength()*.5;
      vec4 mv = modelViewMatrix*vec4(roadAhead(reach,trim.x+position.x)+vec3(0.,.08,0.),1.);
      float away = length(mv.xyz);
      vRoad = vec2(position.x,d);
      vBeam = gl_VertexID<10 ? vec3(1.,.90,.72)*.42 : vec3(1.,.04,.018)*.62;
      vBeam *= uNight*shown*transition.x*(1.-smoothstep(${(BEAM * 0.55).toFixed(1)},${BEAM.toFixed(1)},away));
      // Nearer the eye along the same line of sight, clear of the ground mesh.
      mv.xyz *= 1.-min(.5,(.6+away*.004)/away);
      gl_Position = away>${BEAM.toFixed(1)} ? vec4(2.,2.,2.,1.) : projectionMatrix*mv;
      ${LOGDEPTH}
    }`,
    fragmentShader: `
    varying vec2 vRoad; varying vec3 vBeam;
    void main(){
      float d = vRoad.y, x = vRoad.x, light;
      if(d>=0.){
        float w = 1.1+d*.15;
        light = exp(-x*x/(w*w))*smoothstep(0.,5.,d)/(1.+d*d/190.)*smoothstep(38.,22.,d)*smoothstep(8.,5.,abs(x));
      } else {
        light = exp(-(x*x*.28+d*d*.085))*smoothstep(4.5,3.,abs(x))*smoothstep(-9.,-6.,d);
      }
      gl_FragColor = vec4(vBeam*light,0.);
    }`,
  });
}

// Lamps share the ground shader's split between sodium and white light.
function lampLights(transition) {
  return points({ transition, uPixels: pixels, uNight: terrainUniforms.uNight, uDrift: terrainUniforms.uDrift, detailMap: terrainUniforms.detailMap }, `
    attribute vec4 lamp;
    uniform vec3 transition; uniform float uPixels, uNight, logDepthBufFC; uniform vec2 uDrift; uniform sampler2D detailMap; varying vec3 vGlow, vPair;
    void main(){
      vec3 head = lamp.xyz+vec3(cos(lamp.w)*1.9,8.6,sin(lamp.w)*1.9);
      vec4 world = modelMatrix*vec4(head,1.), mv = viewMatrix*world;
      float away = length(mv.xyz);
      vec3 tint = mix(vec3(1.,.50,.17),vec3(1.,.82,.60),smoothstep(.45,.75,textureLod(detailMap,(world.xz+uDrift)/400.,0.).b));
      float px = uPixels*1.1/away;
      gl_PointSize = clamp(px*3.4,3.2,44.);
      vPair = vec3(0.,0.,1.);
      vGlow = tint*2.6*uNight*transition.x*min(1.,pow(1500./away,2.))*(1.-smoothstep(transition.y*.75,transition.y,away));
      gl_Position = projectionMatrix*mv;
      ${LOGDEPTH}
    }`);
}

// Lamp posts, seen only from low down.
let post;
function postGeometry() {
  if (post) return post;
  const position = [],
    index = [];
  const rod = (a, b, r, across) => {
    const k = position.length / 3;
    for (const [p, w] of [[a, r], [b, r * 0.7]])
      for (let i = 0; i < 3; i++) {
        const t = (i / 3) * Math.PI * 2,
          c = Math.cos(t) * w,
          s = Math.sin(t) * w;
        position.push(...(across ? [p[0], p[1] + c, p[2] + s] : [p[0] + c, p[1], p[2] + s]));
      }
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      index.push(k + i, k + j, k + 3 + i, k + j, k + 3 + j, k + 3 + i);
    }
  };
  rod([0, 0, 0], [0, 8.6, 0], 0.11);
  rod([0, 8.6, 0], [1.4, 8.8, 0], 0.07, true);
  rod([1.2, 8.75, 0], [2.2, 8.75, 0], 0.17, true);
  post = new THREE.BufferGeometry();
  post.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  post.setIndex(index);
  post.computeVertexNormals();
  return post;
}
function postMaterial() {
  const material = new THREE.MeshLambertMaterial({ color: 0x6f7675, side: THREE.DoubleSide });
  material.customProgramCacheKey = () => 'lamp-post';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec4 lamp;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', `
        float ca = cos(lamp.w), sa = sin(lamp.w);
        float thick = clamp(length((modelViewMatrix*vec4(lamp.xyz,1.)).xyz)/260.,1.,3.);
        vec3 q = position; q.z *= thick; if(q.y<8.59) q.x *= thick;
        vec3 transformed = lamp.xyz+vec3(q.x*ca-q.z*sa,q.y,q.x*sa+q.z*ca);`);
  };
  return material;
}

const around = (array, stride, sphere) => {
  const box = new THREE.Box3(),
    p = new THREE.Vector3();
  for (let i = 0; i < array.length; i += stride) box.expandByPoint(p.fromArray(array, i));
  box.getBoundingSphere(sphere);
  sphere.radius += 15;
  return sphere;
};

// Adds lamps and traffic to a tile's group. Returns show(away, night).
export function streetDetails(data, group, transition, owned) {
  const cars = [],
    lights = [],
    beams = [],
    posts = [];
  const add = (list, object) => {
    object.userData.plain = true; // never casts shadows
    object.visible = false;
    object.onBeforeRender = measure;
    group.add(object);
    list.push(object);
    owned.push(object.geometry, object.material);
  };
  if (data.lamps?.length) {
    const lamp = new THREE.InstancedBufferAttribute(data.lamps, 4);
    const sphere = around(data.lamps, 4, new THREE.Sphere());
    const g = new THREE.BufferGeometry();
    g.setAttribute('lamp', new THREE.BufferAttribute(data.lamps, 4));
    g.setAttribute('position', g.attributes.lamp);
    g.boundingSphere = sphere;
    add(lights, new THREE.Points(g, lampLights(transition)));
    const shape = postGeometry(),
      p = new THREE.InstancedBufferGeometry();
    p.index = shape.index;
    p.attributes.position = shape.attributes.position;
    p.attributes.normal = shape.attributes.normal;
    p.setAttribute('lamp', lamp);
    p.instanceCount = data.lamps.length / 4;
    p.boundingSphere = sphere;
    add(posts, new THREE.Mesh(p, postMaterial()));
  }
  if (data.cars?.length) {
    const n = data.cars.length / 7,
      count = data.route.length / 3,
      rows = Math.ceil(count / 256),
      pixelsOf = new Float32Array(256 * rows * 4);
    for (let i = 0; i < count; i++) pixelsOf.set(data.route.subarray(i * 3, i * 3 + 3), i * 4);
    const texture = new THREE.DataTexture(pixelsOf, 256, rows, THREE.RGBAFormat, THREE.FloatType);
    texture.needsUpdate = true;
    owned.push(texture);
    const routeMap = { value: texture },
      drive = new Float32Array(n * 4),
      trim = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      drive.set(data.cars.subarray(i * 7, i * 7 + 4), i * 4);
      trim.set(data.cars.subarray(i * 7 + 4, i * 7 + 7), i * 3);
    }
    const sphere = around(data.route, 3, new THREE.Sphere()),
      shape = carGeometry(),
      g = new THREE.InstancedBufferGeometry();
    g.index = shape.index;
    for (const k of ['position', 'normal', 'part']) g.attributes[k] = shape.attributes[k];
    g.setAttribute('drive', new THREE.InstancedBufferAttribute(drive, 4));
    g.setAttribute('trim', new THREE.InstancedBufferAttribute(trim, 3));
    g.instanceCount = n;
    g.boundingSphere = sphere;
    const mesh = new THREE.Mesh(g, carMaterial(routeMap, transition));
    mesh.receiveShadow = true;
    add(cars, mesh);
    const road = beamGeometry(),
      b = new THREE.InstancedBufferGeometry();
    b.index = road.index;
    b.attributes.position = road.attributes.position;
    b.attributes.drive = g.attributes.drive;
    b.attributes.trim = g.attributes.trim;
    b.instanceCount = n;
    b.boundingSphere = sphere;
    add(beams, new THREE.Mesh(b, beamMaterial(routeMap, transition)));
    const p = new THREE.BufferGeometry();
    p.setAttribute('drive', new THREE.BufferAttribute(drive, 4));
    p.setAttribute('trim', new THREE.BufferAttribute(trim, 3));
    p.setAttribute('position', p.attributes.trim);
    p.boundingSphere = sphere;
    add(lights, new THREE.Points(p, carLights(routeMap, transition)));
  }
  return (away, night) => {
    for (const m of cars) m.visible = away < 3400;
    for (const m of posts) m.visible = away < 900;
    for (const m of lights) m.visible = night > 0.02;
    for (const m of beams) m.visible = night > 0.02 && away < BEAM;
  };
}
