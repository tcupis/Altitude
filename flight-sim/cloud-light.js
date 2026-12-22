import * as T from 'three';

// Sunlight through the clouds, worked out ahead of time and kept. Both pictures hold their
// place in the drifting cloud field, so they stay right while the clouds blow along, and
// are redrawn a strip per frame only as the aircraft, the sun or the weather moves on.
//
// - shadow: how much cloud lies between the sun and each point of a level plane, in two
//   squares side by side: a sharp one around the aircraft and a wide one. R low deck,
//   G middle deck, B storm towers, A the towers' height in kilometres.
// - volume: how much cloud lies between about 100 and 1100 m towards the sun, for points
//   in the air around the aircraft. The slices of the volume are laid out as tiles.
export const SHADOW = { size: 768, near: 15000, far: 62000 };
export const VOLUME = { size: 160, across: 8, down: 4, half: 22000 };
const LONGEST = 2; // seconds until a refresh in any case: the weather keeps changing

export class CloudLight {
  // u: the atmosphere's uniforms; draw(mesh, target): draws one full-screen pass.
  constructor(u, shadowMesh, volumeMesh, draw) {
    this.u = u;
    this.draw = draw;
    const options = { type: T.HalfFloatType, depthBuffer: false };
    const pair = (w, h, extra) => [0, 1].map(() => {
      const t = new T.WebGLRenderTarget(w, h, { ...options, ...extra });
      t.scissorTest = true;
      return t;
    });
    this.maps = [
      // at: centre x, centre z and two more numbers that a drawn picture is read with.
      { mesh: shadowMesh, strips: 12, targets: pair(SHADOW.size * 2, SHADOW.size), texture: u.cloudShadow, at: u.cloudShadowAt, sun: u.cloudShadowSun,
        next: { at: u.nextShadowAt, sun: u.nextShadowSun }, step: SHADOW.near * 0.06 },
      { mesh: volumeMesh, strips: 20, targets: pair(VOLUME.size * VOLUME.across, VOLUME.size * VOLUME.down, { format: T.RedFormat }), texture: u.cloudVolume, at: u.cloudVolumeAt, sun: null,
        next: { at: u.nextVolumeAt, sun: u.nextShadowSun }, step: VOLUME.half * 0.05 },
    ];
    for (const m of this.maps) Object.assign(m, { strip: -1, age: Infinity, valid: false, key: '' });
    this.drawnSun = new T.Vector3();
  }
  // The graphics context came back empty.
  restored() {
    for (const m of this.maps) Object.assign(m, { strip: -1, valid: false });
  }
  // key changes when the weather is a different one altogether. low and high bound the
  // cloud in height; plane is the height the shadow squares are drawn for.
  update({ dt, key, low, high, plane, active }) {
    const { u } = this, eye = u.eye.value, wind = u.windOffset.value, sun = u.sun.value;
    u.cloudLit.value = active;
    if (!active) {
      for (const m of this.maps) m.valid = false;
      return;
    }
    const x = eye.x + wind.x, z = eye.z + wind.z;
    for (const m of this.maps) {
      m.age += dt;
      const gone = Math.hypot(x - m.x, z - m.z);
      const cut = !m.valid || key !== m.key || gone > m.step * 8;
      if (cut) m.strip = -1;
      if (m.strip < 0) {
        if (!cut && gone < m.step && m.age < LONGEST && m.aim.distanceToSquared(sun) < 1e-6) continue;
        m.strip = 0;
        m.x = x;
        m.z = z;
        m.key = key;
        m.aim = (m.aim ?? new T.Vector3()).copy(sun);
        // Whole samples, so that a refresh cannot make edges crawl.
        const grid = m.sun ? (SHADOW.far * 2) / SHADOW.size : (VOLUME.half * 2) / VOLUME.size;
        m.next.at.value.set(Math.round(x / grid) * grid, Math.round(z / grid) * grid, ...(m.sun ? [plane, 0] : [low, high]));
        m.from = m.next.at.value.clone();
      }
      m.next.at.value.copy(m.from);
      m.next.sun.value.copy(m.aim);
      const target = m.targets[1], rows = Math.ceil(target.height / m.strips);
      const count = cut ? m.strips : 1;
      target.scissor.set(0, m.strip * rows, target.width, Math.min(rows * count, target.height - m.strip * rows));
      this.draw(m.mesh, target);
      m.strip += count;
      if (m.strip < m.strips) continue;
      m.targets.reverse();
      m.texture.value = m.targets[0].texture;
      m.at.value.copy(m.from);
      m.sun?.value.copy(m.aim);
      m.strip = -1;
      m.age = 0;
      m.valid = true;
    }
  }
}

// Reading the two pictures. p is in the cloud field's coordinates.
export const cloudLightGLSL = `
uniform sampler2D cloudShadow;
uniform highp sampler2D cloudVolume;
uniform vec4 cloudShadowAt,cloudVolumeAt; // centre x and z, then the plane's height, or the lowest and highest cloud
uniform vec3 cloudShadowSun;
uniform bool cloudLit;
const float SHADOW_NEAR=${SHADOW.near.toFixed(1)},SHADOW_FAR=${SHADOW.far.toFixed(1)};
const vec2 VOLUME_TILES=vec2(${VOLUME.across}.,${VOLUME.down}.);
const float VOLUME_SIZE=${VOLUME.size}.,VOLUME_HALF=${VOLUME.half.toFixed(1)};
vec4 shadowSquare(vec2 q,float side){
 q=clamp(q,${(0.5 / SHADOW.size).toFixed(6)},${(1 - 0.5 / SHADOW.size).toFixed(6)});
 return textureLod(cloudShadow,vec2((q.x+side)*.5,q.y),0.);
}
// Cloud between p and the sun, whatever its height: low, middle, towers, tower height.
vec4 cloudColumn(vec3 p){
 if(!cloudLit)return vec4(0.);
 vec2 q=p.xz+cloudShadowSun.xz*(cloudShadowAt.z-p.y)/max(cloudShadowSun.y,.03)-cloudShadowAt.xy;
 float reach=max(abs(q.x),abs(q.y));
 if(reach>SHADOW_FAR)return vec4(0.);
 float near=1.-smoothstep(SHADOW_NEAR*.86,SHADOW_NEAR*.98,reach);
 vec4 sum=vec4(0.);
 if(near<1.)sum+=shadowSquare(q/(2.*SHADOW_FAR)+.5,1.)*(1.-near)*(1.-smoothstep(SHADOW_FAR*.9,SHADOW_FAR,reach));
 if(near>0.)sum+=shadowSquare(q/(2.*SHADOW_NEAR)+.5,0.)*near;
 return sum;
}
// Volume samples lie closer together towards the middle.
vec2 volumeSpread(vec2 d){return 2.*d/(1.+abs(d));}
vec2 volumeGather(vec2 u){return u/(2.-abs(u));}
float volumeSlice(vec2 q,float k){
 vec2 tile=vec2(mod(k,VOLUME_TILES.x),floor(k/VOLUME_TILES.x));
 return textureLod(cloudVolume,(tile+clamp(q,.5/VOLUME_SIZE,1.-.5/VOLUME_SIZE))/VOLUME_TILES,0.).r;
}
// Optical depth from about 100 to 1100 m towards the sun; negative outside the volume.
float cloudVolumeDepth(vec3 p){
 vec2 d=(p.xz-cloudVolumeAt.xy)/VOLUME_HALF;
 if(!cloudLit||max(abs(d.x),abs(d.y))>.98)return -1.;
 vec2 q=volumeSpread(d)*.5+.5;
 float slices=VOLUME_TILES.x*VOLUME_TILES.y;
 float k=clamp((p.y-cloudVolumeAt.z)/max(1.,cloudVolumeAt.w-cloudVolumeAt.z)*slices-.5,0.,slices-1.),low=floor(k);
 return mix(volumeSlice(q,low),volumeSlice(q,min(low+1.,slices-1.)),k-low);
}
`;
