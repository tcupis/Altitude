import * as T from 'three';
import { depthGLSL } from './depth.js';

const vertexShader = `
varying vec2 uv0;
void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}
`;

// Linear HDR colour is compressed only while filtering. Bright lights keep
// their energy in the history texture but cannot dominate the variance box.
const colourSpace = `
vec3 encodeColour(vec3 c){
  float y=dot(c,vec3(.25,.5,.25));
  return vec3(y,.5*(c.r-c.b),.5*c.g-.25*(c.r+c.b))/(1.+y);
}
vec3 decodeColour(vec3 c){
  c/=max(1.-c.x,.00002);
  return clamp(vec3(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z),0.,65504.);
}
`;

export const cubicHistoryGLSL = `
// Bilinear filtering softens the history a little on every frame, which adds up
// to a blurred picture in flight. Where the whole footprint is one surface, use
// a Catmull-Rom filter instead, in five bilinear taps.
vec4 cubicHistory(vec2 p,vec2 texelSize){
  vec2 at=p/texelSize,centre=floor(at-.5)+.5,f=at-centre;
  vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f);
  vec2 w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2;
  vec2 t0=(centre-1.)*texelSize,t3=(centre+2.)*texelSize,t12=(centre+w2/w12)*texelSize;
  vec4 sum=texture2D(history,vec2(t12.x,t0.y))*w12.x*w0.y
    +texture2D(history,vec2(t0.x,t12.y))*w0.x*w12.y
    +texture2D(history,t12)*w12.x*w12.y
    +texture2D(history,vec2(t3.x,t12.y))*w3.x*w12.y
    +texture2D(history,vec2(t12.x,t3.y))*w12.x*w3.y;
  return sum/(w12.x+w12.y-w12.x*w12.y);
}
`;

const resolveShader = `
varying vec2 uv0;
uniform highp sampler2D source,history,depths;
uniform vec2 texel,sourceTexel,jitterUV,projection;
uniform float upscale; // finished pixels per drawn pixel, along one axis
uniform mat4 previousProjection,currentToPrevious,aircraftToPrevious;
uniform vec3 aircraftCentre;
uniform float logFar,previousLogFar,aircraftRadius,reset;
${depthGLSL}
${colourSpace}

// Store log depth in the unused alpha channel. Reserve the top of its range
// for sky, including when quantised to half float.
const float GEOMETRY=.98;
float storedDepth(float z){return z>=.999999?1.:z*GEOMETRY;}

// Filter four history taps individually: ordinary bilinear filtering would
// interpolate the depths of foreground and background at disocclusion edges.
vec4 gatherHistory(vec2 p,float expected,bool sky,float tolerance){
  vec2 centre=p/texel-.5;
  vec2 f=fract(centre);
  vec2 base=(floor(centre)+.5)*texel;
  vec3 total=vec3(0.);
  float coverage=0.;
  for(int y=0;y<2;y++)for(int x=0;x<2;x++){
    vec2 offset=vec2(float(x),float(y));
    vec2 sampleUV=base+offset*texel;
    if(any(lessThan(sampleUV,vec2(0.)))||any(greaterThan(sampleUV,vec2(1.))))continue;
    vec4 h=texelFetch(history,ivec2(sampleUV/texel),0);
    float w=mix(1.-f.x,f.x,offset.x)*mix(1.-f.y,f.y,offset.y);
    float validity=sky?step(.995,h.a):(1.-smoothstep(tolerance*.5,tolerance,abs(h.a-expected)));
    w*=validity;
    total+=encodeColour(max(h.rgb,vec3(0.)))*w;
    coverage+=w;
  }
  return vec4(total/max(coverage,.0001),coverage);
}

${cubicHistoryGLSL}

vec4 reproject(vec4 p,bool sky,out vec2 historyUV){
  historyUV=vec2(-2.);
  if(p.z>=-.0001)return vec4(0.);
  vec4 clip=previousProjection*p;
  // History is defined on the unjittered pixel grid. The reconstructed sample
  // ray includes this frame's jitter, so remove that offset from its previous
  // screen location. A static camera then samples the exact same pixel.
  historyUV=clip.xy/clip.w*.5+.5;
  if(upscale<=1.01)historyUV-=jitterUV;
  if(any(lessThan(historyUV,texel*.5))||any(greaterThan(historyUV,1.-texel*.5)))return vec4(0.);
  float z=-p.z;
  float expected=sky?1.:log2(1.+z)/previousLogFar*GEOMETRY;
  // Half-float depth quantisation, plus 1.8% relative and 12cm absolute
  // tolerance for moving geometry and the offset subpixel depth sample.
  float tolerance=max(.0009,log2(1.018+.12/(z+1.))/previousLogFar*GEOMETRY);
  vec4 found=gatherHistory(historyUV,expected,sky,tolerance);
  if(found.a>.98)found.rgb=encodeColour(max(cubicHistory(historyUV, texel).rgb,vec3(0.)));
  return found;
}

void main(){
  vec3 current;
  // The drawn pixel that this one takes its depth from, and how much this frame knows
  // about this exact spot.
  vec2 at=uv0;
  float known=1.;
  // Range and spread of the nine drawn pixels around it, which bound the history below.
  vec3 lo=vec3(1e9),hi=vec3(-1e9),all=vec3(0.),all2=vec3(0.);
  if(upscale>1.01){
    // Each frame shifts the drawn grid by a fraction of a pixel. Weigh the samples by
    // where they really fell: sharply, so that detail finer than one drawn pixel builds
    // up in the history over a few frames.
    vec2 grid=(uv0-jitterUV)/sourceTexel,cell=floor(grid);
    at=clamp((cell+.5)*sourceTexel,sourceTexel*.5,1.-sourceTexel*.5);
    float sharp=1.1*upscale*upscale,most=0.,total=0.;
    vec3 sum=vec3(0.);
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
      vec2 c=cell+vec2(float(x),float(y))+.5,off=grid-c;
      float near=dot(off,off),w=exp(-near*1.4);
      vec2 t=clamp(c*sourceTexel,sourceTexel*.5,1.-sourceTexel*.5);
      vec3 one=encodeColour(max(texture2D(source,t).rgb,vec3(0.)));
      sum+=one*w;
      lo=min(lo,one);hi=max(hi,one);all+=one;all2+=one*one;
      total+=w;
      most=max(most,exp(-near*sharp));
    }
    current=decodeColour(sum/total);
    known=most;
  }else{
    current=max(texture2D(source,uv0).rgb,vec3(0.));
    lo=hi=all=encodeColour(current);
    all2=all*all;
  }
  float d=logDepth(texture2D(depths,at).r);
  float alpha=storedDepth(d);
  if(reset>.5){gl_FragColor=vec4(current,alpha);return;}

  bool sky=alpha==1.;
  float z=sky?1.:max(exp2(d*logFar)-1.,.0001);
  vec2 ray=(2.*(upscale>1.01?uv0:uv0+jitterUV)-1.)/projection;
  vec4 p=vec4(ray*z,-z,sky?0.:1.);
  vec2 historyUV;
  vec4 old=reproject(currentToPrevious*p,sky,historyUV);
  vec3 centre=encodeColour(current);

  // The exterior aircraft has its own motion in the aircraft-centred world.
  // Accept its independently transformed history only inside its bounding
  // sphere and when static-world reprojection has failed. Depth and colour
  // still have to agree, limiting accidental pickup of nearby runway pixels.
  if(!sky&&aircraftRadius>0.&&old.a<.7&&distance(p.xyz,aircraftCentre)<aircraftRadius){
    vec2 objectUV;
    vec4 candidate=reproject(aircraftToPrevious*p,false,objectUV);
    if(candidate.a>old.a+.2&&length(candidate.rgb-centre)<.12){
      old=candidate;
      historyUV=objectUV;
    }
  }
  if(old.a<.05){gl_FragColor=vec4(current,alpha);return;}

  float minDepth=d,maxDepth=d;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    if(x==0&&y==0)continue;
    vec2 t=clamp(at+vec2(float(x),float(y))*sourceTexel,sourceTexel*.5,1.-sourceTexel*.5);
    if(upscale<=1.01){
      vec3 c=encodeColour(max(texture2D(source,t).rgb,vec3(0.)));
      lo=min(lo,c);hi=max(hi,c);all+=c;all2+=c*c;
    }
    // Only the cardinal depth neighbours are needed to detect a silhouette.
    if(x==0||y==0){
      float depth=logDepth(texture2D(depths,t).r);
      minDepth=min(minDepth,depth);maxDepth=max(maxDepth,depth);
    }
  }
  vec3 mean=all/9.;
  vec3 sigma=sqrt(max(all2/9.-mean*mean,vec3(0.)));
  // The drawn pixels blur what the history has built up, so give it more room.
  // In motion the history is resampled every frame, and small errors would add up.
  float motion=length((historyUV-uv0)/texel),moving=smoothstep(.3,4.,motion);
  float room=upscale>1.01?mix(2.1,1.4,moving):1.65;
  lo=min(centre,max(lo,mean-room*sigma));
  hi=max(centre,min(hi,mean+room*sigma));
  // Clip along the colour vector to preserve its hue instead of clipping
  // each component independently.
  vec3 box=(hi+lo)*.5;
  vec3 extent=max((hi-lo)*.5,vec3(.001));
  vec3 v=old.rgb-box;
  vec3 unit=abs(v)/extent;
  vec3 clipped=box+v/max(1.,max(unit.x,max(unit.y,unit.z)));
  clipped=clamp(clipped,lo,hi);

  float discontinuity=smoothstep(.0015,.012,maxDepth-minDepth);
  float difference=length(old.rgb-centre);
  float reactive=smoothstep(.025,.16,max(0.,difference-1.25*length(sigma)));
  // A moving silhouette, weather lighting change, or disocclusion should
  // converge rapidly. Stable geometry accepts a longer accumulation.
  float weight=mix(.91,.84,smoothstep(.5,24.,motion))*old.a;
  weight*=1.-.55*discontinuity*smoothstep(.25,5.,motion);
  weight*=1.-.92*reactive;
  // A frame whose samples fell elsewhere has little to say about this pixel.
  if(upscale>1.01)weight=mix(min(weight+mix(.075,.02,moving)*old.a,.985),weight,max(known,reactive));
  gl_FragColor=vec4(decodeColour(mix(centre,clipped,weight)),alpha);
}
`;

const sharpenShader = `
varying vec2 uv0;
uniform highp sampler2D source;
uniform vec2 texel;
uniform float strength;
${colourSpace}
void main(){
  vec3 c=encodeColour(max(texture2D(source,uv0).rgb,vec3(0.)));
  vec3 a=encodeColour(max(texture2D(source,uv0+vec2(texel.x,0.)).rgb,vec3(0.)));
  vec3 b=encodeColour(max(texture2D(source,uv0-vec2(texel.x,0.)).rgb,vec3(0.)));
  vec3 d=encodeColour(max(texture2D(source,uv0+vec2(0.,texel.y)).rgb,vec3(0.)));
  vec3 e=encodeColour(max(texture2D(source,uv0-vec2(0.,texel.y)).rgb,vec3(0.)));
  vec3 lo=min(c,min(min(a,b),min(d,e)));
  vec3 hi=max(c,max(max(a,b),max(d,e)));
  float contrast=hi.x-lo.x;
  // Attenuate sharpening of bright HDR edges and retain the neighbourhood
  // range, including the colour of thin silhouettes.
  // Alternating one-pixel detail (railings, treetops and roof edges) already
  // carries high contrast. Sharpen broad edges without amplifying that pattern.
  float curvature=abs(4.*c.x-a.x-b.x-d.x-e.x);
  float oscillation=smoothstep(2.,3.8,curvature/max(.012,contrast));
  float gain=strength*(1.-.65*smoothstep(.10,.5,contrast))*(1.-.8*oscillation);
  vec3 sharp=clamp(c+gain*(c-(a+b+d+e)*.25),lo,hi);
  gl_FragColor=vec4(decodeColour(sharp),1.);
}
`;

function target() {
  return new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthBuffer: false,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
  });
}

function halton(index, base) {
  let value = 0;
  let fraction = 1 / base;
  while (index > 0) {
    value += (index % base) * fraction;
    index = Math.floor(index / base);
    fraction /= base;
  }
  return value;
}

export class Temporal {
  constructor(renderer) {
    this.r = renderer;
    this.supported = renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float');
    this.jitterUV = new T.Vector2();
    this.targets = [target(), target()];
    this.sharp = target();
    this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    this.flat.position.z = 1;
    this.geometry = new T.PlaneGeometry(2, 2);
    this.u = {
      source: { value: null }, history: { value: null }, depths: { value: null },
      texel: { value: new T.Vector2() }, sourceTexel: { value: new T.Vector2() }, upscale: { value: 1 }, jitterUV: { value: this.jitterUV },
      projection: { value: new T.Vector2() }, previousProjection: { value: new T.Matrix4() },
      currentToPrevious: { value: new T.Matrix4() }, aircraftToPrevious: { value: new T.Matrix4() },
      aircraftCentre: { value: new T.Vector3() }, aircraftRadius: { value: 0 },
      logFar: { value: 1 }, previousLogFar: { value: 1 }, reset: { value: 1 },
    };
    this.su = {
      source: { value: null }, texel: this.u.texel, strength: { value: 0 },
    };
    this.material = this.makeMaterial(resolveShader, this.u);
    this.sharpMaterial = this.makeMaterial(sharpenShader, this.su);
    this.mesh = new T.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.projection = new T.Matrix4();
    this.previousProjection = new T.Matrix4();
    this.currentEye = new T.Vector3();
    this.previousEye = new T.Vector3();
    this.delta = new T.Vector3();
    this.currentRotation = new T.Matrix4();
    this.previousRotation = new T.Matrix4();
    this.previousAircraft = new T.Matrix4();
    this.previousView = new T.Matrix4();
    this.scratch = new T.Matrix4();
    this.orientation = new T.Quaternion();
    this.previousOrientation = new T.Quaternion();
    this.index = this.sequence = 0;
    this.valid = this.active = false;
    this.width = this.height = 1;
  }

  makeMaterial(fragmentShader, uniforms) {
    return new T.ShaderMaterial({
      vertexShader, fragmentShader, uniforms,
      depthTest: false, depthWrite: false, toneMapped: false,
      blending: T.NoBlending,
    });
  }

  // The world is drawn at width x height; the result has outWidth x outHeight pixels.
  begin(camera, frame, width, height, enabled, outWidth = width, outHeight = height) {
    if (this.active) this.restore();
    this.jitterUV.set(0, 0);
    if (!enabled || !this.supported || width < 2 || height < 2 ||
        Math.max(outWidth, outHeight) > this.r.capabilities.maxTextureSize) {
      this.valid = false;
      this.sequence = 0;
      for (const target of [...this.targets, this.sharp]) target.setSize(1, 1);
      this.width = this.height = 1;
      return false;
    }
    // The history has the size of the finished picture, so it outlasts a change of the
    // resolution that the world is drawn at.
    if (this.width !== outWidth || this.height !== outHeight) {
      this.valid = false;
      this.width = outWidth;
      this.height = outHeight;
      for (const target of this.targets) target.setSize(outWidth, outHeight);
    }
    const upscale = outHeight / height;
    this.u.upscale.value = upscale;
    this.u.sourceTexel.value.set(1 / width, 1 / height);
    this.camera = camera;
    camera.updateMatrixWorld();
    this.currentEye.setFromMatrixPosition(camera.matrixWorld).add(frame.drift);
    this.currentRotation.extractRotation(camera.matrixWorld);
    this.orientation.setFromRotationMatrix(this.currentRotation);
    const dt = frame.time - this.previousTime;
    const angularCut = Math.abs(this.orientation.dot(this.previousOrientation)) < .975;
    const fovCut = Math.abs(camera.fov - this.previousFov) > 10;
    const distanceCut = this.currentEye.distanceTo(this.previousEye) > 300;
    const latDelta = (frame.lat - this.previousLat) * 111195;
    const lonDelta = ((frame.lon - this.previousLon + 540) % 360 - 180) *
      111195 * Math.cos(frame.lat * Math.PI / 180);
    const teleport = Math.hypot(latDelta, lonDelta) > 300;
    if (frame.viewIndex !== this.previousViewIndex || frame.quality !== this.previousQuality ||
        angularCut || fovCut || distanceCut || teleport ||
        dt < 0 || dt > .35) this.valid = false;

    if (!this.valid) this.sequence = 0;
    this.projection.copy(camera.projectionMatrix);
    // Fewer drawn pixels need more shifts before they have covered every finished one.
    const sample = this.sequence++ % Math.max(16, Math.ceil(12 * upscale * upscale)) + 1;
    this.jitterUV.set((halton(sample, 2) - .5) / width, (halton(sample, 3) - .5) / height);
    camera.projectionMatrix.elements[8] += this.jitterUV.x * 2;
    camera.projectionMatrix.elements[9] += this.jitterUV.y * 2;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.active = true;
    return true;
  }

  // The picture being drawn will not be shown, and must not be built upon.
  skip() {
    if (this.active) this.restore();
    this.valid = false;
  }

  restore() {
    this.camera.projectionMatrix.copy(this.projection);
    this.camera.projectionMatrixInverse.copy(this.projection).invert();
    this.active = false;
    this.camera = null;
  }

  resolve(camera, frame, hdrTarget, depthTexture, flash = 0, geometry = this.geometry) {
    if (!this.active) return hdrTarget.texture;
    const { r, u } = this;
    const savedTarget = r.getRenderTarget();
    const read = this.targets[this.index];
    const write = this.targets[1 - this.index];
    const aircraft = frame.aircraftMatrix;
    const reset = !this.valid || flash > .035 || this.previousFlash > .035;
    u.source.value = hdrTarget.texture;
    u.history.value = read.texture;
    u.depths.value = depthTexture;
    u.texel.value.set(1 / this.width, 1 / this.height);
    u.projection.value.set(this.projection.elements[0], this.projection.elements[5]);
    u.logFar.value = Math.log2(camera.far + 1);
    u.reset.value = reset ? 1 : 0;
    u.previousProjection.value.copy(this.previousProjection);

    // Form camera-relative transforms in CPU double precision. World points
    // are expressed in the aircraft-centred coordinate system plus drift.
    // Only the inter-frame eye displacement reaches the shader.
    this.delta.subVectors(this.currentEye, this.previousEye).applyMatrix4(this.previousRotation);
    u.currentToPrevious.value.multiplyMatrices(this.previousRotation, this.currentRotation);
    u.currentToPrevious.value.setPosition(this.delta);
    u.aircraftRadius.value = 0;
    if (!reset && aircraft && this.hadAircraft && frame.aircraftRadius > 0) {
      u.aircraftToPrevious.value.multiplyMatrices(this.previousView, this.previousAircraft)
        .multiply(this.scratch.copy(aircraft).invert()).multiply(camera.matrixWorld);
      u.aircraftCentre.value.setFromMatrixPosition(aircraft).applyMatrix4(camera.matrixWorldInverse);
      u.aircraftRadius.value = frame.aircraftRadius;
    }
    this.mesh.geometry = geometry;
    let result = write.texture;
    try {
      r.setRenderTarget(write);
      this.mesh.material = this.material;
      r.render(this.mesh, this.flat);
      this.index = 1 - this.index;
      this.valid = true;
      this.previousProjection.copy(this.projection);
      this.previousEye.copy(this.currentEye);
      this.previousRotation.copy(this.currentRotation).invert();
      this.previousOrientation.copy(this.orientation);
      this.previousView.copy(camera.matrixWorldInverse);
      this.hadAircraft = !!aircraft;
      if (aircraft) this.previousAircraft.copy(aircraft);
      this.previousTime = frame.time;
      this.previousLat = frame.lat;
      this.previousLon = frame.lon;
      this.previousViewIndex = frame.viewIndex;
      this.previousQuality = frame.quality;
      this.previousFov = camera.fov;
      this.previousFlash = flash;
      u.previousLogFar.value = u.logFar.value;

      // Averaging softens the picture slightly, and lower resolution more so.
      this.sharp.setSize(this.width, this.height);
      this.su.source.value = result;
      this.su.strength.value = Math.min(0.75, 0.32 + 0.45 * (u.upscale.value - 1));
      r.setRenderTarget(this.sharp);
      this.mesh.material = this.sharpMaterial;
      r.render(this.mesh, this.flat);
      result = this.sharp.texture;
    } finally {
      r.setRenderTarget(savedTarget);
      this.restore();
      this.jitterUV.set(0, 0);
    }
    return result;
  }

  dispose() {
    if (this.active) this.restore();
    this.valid = false;
    this.targets.forEach(target => target.dispose());
    this.sharp.dispose();
    this.material.dispose();
    this.sharpMaterial.dispose();
    this.geometry.dispose();
  }
}
