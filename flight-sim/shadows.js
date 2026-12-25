import * as THREE from 'three';

// Sun shadows for the streamed world. Three maps cover the ground: a fine one for
// what is close, a middle one for buildings and trees further off, and a wide one
// for hills. All stay fixed to the ground and are redrawn only after the aircraft has moved
// well into them or the sun has moved, so most frames pay for sampling alone.

// Soften the edge of every map so coverage does not end in a hard line.
const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
const LAST = 'return mix( 1.0, shadow, shadowIntensity );';
if (!chunk.includes(LAST)) console.warn('Shadow edge fade is unavailable in this three.js build');
THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(
  LAST,
  `vec2 shadowRim = min(shadowCoord.xy,1.-shadowCoord.xy);
   return mix( 1.0, shadow, shadowIntensity*smoothstep(0.,.06,min(shadowRim.x,shadowRim.y)) );`,
);

// The wide map belongs to a second light with no intensity of its own; scene
// materials multiply the sun by it here.
export const FAR_SHADOW = `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  reflectedLight.directDiffuse *= receiveShadow ? getShadow(directionalShadowMap[1],directionalLightShadows[1].shadowMapSize,
    directionalLightShadows[1].shadowIntensity,directionalLightShadows[1].shadowBias,directionalLightShadows[1].shadowRadius,vDirectionalShadowCoord[1]) : 1.;
#endif`;

// The aircraft's own shadow falls on whatever is below it: runway, grass, slopes
// and roofs. It comes from the same map that shades the aircraft, held by a third
// light. Its edge softens with height as the sun's disc spreads it, until a high
// aircraft leaves only a faint smudge.
THREE.ShaderChunk.shadowmap_pars_fragment += `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 2
 float aircraftShadow(){
  vec4 c=vDirectionalShadowCoord[2];
  vec3 p=c.xyz/c.w;
  if(p.x<=0.||p.x>=1.||p.y<=0.||p.y>=1.||p.z<=0.)return 1.;
  float z=min(p.z,.99999)+directionalLightShadows[2].shadowBias;
  float spread=directionalLightShadows[2].shadowRadius;
  float turn=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float lit=0.;
  for(int i=0;i<24;i++){
   float r=sqrt((float(i)+.5)/24.),a=float(i)*2.39996+turn;
   lit+=step(z,unpackRGBAToDepth(textureLod(directionalShadowMap[2],p.xy+vec2(cos(a),sin(a))*r*spread,0.)));
  }
  return mix(1.,lit/24.,directionalLightShadows[2].shadowIntensity);
 }
#endif
`;
THREE.ShaderChunk.lights_fragment_begin += `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 2
 if(receiveShadow && directionalLightShadows[2].shadowIntensity>0.){
  float under=aircraftShadow();
  reflectedLight.directDiffuse*=under;
  reflectedLight.directSpecular*=under;
 }
#endif
`;

// Close by, the fine map (a fourth light without intensity) takes the place of the middle
// one, and hands over to it before its edge. Only one of the two is read elsewhere.
THREE.ShaderChunk.shadowmap_pars_fragment += `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 3
 float sunShadow(){
  float fine=0.;
  if(directionalLightShadows[3].shadowIntensity>0.){
   vec3 p=vDirectionalShadowCoord[3].xyz/vDirectionalShadowCoord[3].w;
   vec3 rim=min(p,1.-p);
   fine=smoothstep(.02,.1,min(min(rim.x,rim.y),rim.z*4.));
  }
  float lit=0.;
  if(fine>0.)lit+=fine*getShadow(directionalShadowMap[3],directionalLightShadows[3].shadowMapSize,directionalLightShadows[3].shadowIntensity,
   directionalLightShadows[3].shadowBias,directionalLightShadows[3].shadowRadius,vDirectionalShadowCoord[3]);
  if(fine<1.)lit+=(1.-fine)*getShadow(directionalShadowMap[0],directionalLightShadows[0].shadowMapSize,directionalLightShadows[0].shadowIntensity,
   directionalLightShadows[0].shadowBias,directionalLightShadows[0].shadowRadius,vDirectionalShadowCoord[0]);
  return lit;
 }
#endif
`;
const SUN = /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \][^;]*;/;
if (!SUN.test(THREE.ShaderChunk.lights_fragment_begin)) console.warn('Fine sun shadows are unavailable in this three.js build');
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(SUN, (usual) => `
  #if NUM_DIR_LIGHT_SHADOWS > 3 && ( UNROLLED_LOOP_INDEX == 0 )
   directLight.color *= ( directLight.visible && receiveShadow ) ? sunShadow() : 1.0;
  #elif NUM_DIR_LIGHT_SHADOWS < 4
   ${usual}
  #endif`);

// A shadow map for a light. One depth buffer serves all maps of a size, because it is only
// needed while one of them is drawn. Of its own accord three.js gives each map one, which is
// half of the memory that shadows take.
const depths = new Map();
export function shadowTarget(shadow) {
  const { x: size } = shadow.mapSize;
  if (!depths.has(size)) depths.set(size, new THREE.DepthTexture(size, size, THREE.UnsignedIntType));
  shadow.map = new THREE.WebGLRenderTarget(size, size, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: depths.get(size),
  });
  shadow.camera.updateProjectionMatrix();
}

export class WorldShadows {
  constructor(scene) {
    this.sun = scene.sun;
    this.hills = new THREE.DirectionalLight(0xffffff, 0);
    scene.add(this.hills, this.hills.target);
    // Borrows the aircraft's shadow map each frame; it never draws one itself.
    this.craft = new THREE.DirectionalLight(0xffffff, 0);
    this.craft.castShadow = true;
    this.craft.shadow.autoUpdate = false;
    scene.add(this.craft, this.craft.target);
    this.fine = new THREE.DirectionalLight(0xffffff, 0);
    scene.add(this.fine, this.fine.target);
    // radius: half the width covered, by height above the ground; lead: how far ahead of
    // the aircraft the middle lies; keep: how far to fly before drawing it afresh;
    // wait: the least time between drawings for new scenery.
    // scenery: the height up to which buildings and trees are worth drawing into it.
    this.maps = [
      { light: this.sun, size: 4096, bias: -0.0006, normal: 1.5, radius: (h) => Math.min(7000, 1500 + h * 2.4), lead: 0.42, keep: 0.1, wait: 0.5, scenery: 3000, below: 6000 },
      { light: this.hills, size: 2048, bias: -0.0012, normal: 1.8, radius: (h) => Math.min(45000, 15000 + h * 4), lead: 0.42, keep: 0.12, wait: 3, scenery: 0 },
      { light: this.fine, size: 2048, bias: -0.0005, normal: 1.4, radius: (h) => Math.min(900, 240 + h * 0.7), lead: 0.3, keep: 0.16, wait: 0.5, scenery: 900, below: 900 },
    ];
    for (const m of this.maps) {
      const s = m.light.shadow;
      m.light.castShadow = true;
      s.mapSize.set(m.size, m.size);
      s.autoUpdate = false;
      s.bias = m.bias;
      s.radius = 1.6;
      m.drawn = new THREE.Matrix4();
      m.shift = new THREE.Matrix4();
      m.sun = new THREE.Vector3();
      m.age = Infinity;
      m.R = 0;
    }
    this.moved = new THREE.Vector3();
  }

  // The graphics context came back empty: draw the maps again.
  restored() {
    for (const m of this.maps) m.at = null;
  }
  // Something was not ready when the last map was drawn.
  redraw() {
    for (const m of this.maps) if (m.fresh) Object.assign(m, { dirty: true, age: Infinity });
  }

  // from: the light that has just drawn the aircraft; spread: the half-width of
  // the soft edge as a share of the map; strength 0 to 1.
  aircraft(from, spread, strength) {
    const s = this.craft.shadow,
      map = from.shadow.map;
    s.map = map;
    s.intensity = map ? strength : 0;
    s.radius = spread;
    s.bias = -0.00002;
    s.normalBias = 0;
    s.mapSize.copy(from.shadow.mapSize);
    s.matrix.copy(from.shadow.matrix);
  }

  // frame: the render frame; ground: terrain height below; changed: scenery
  // arrived or left since the last frame.
  // Hills are drawn without scenery, and never in the same frame as the near map.
  // Returns whether a map has to be drawn in this frame.
  update(frame, ground, changed, dt, scenery) {
    let busy = false;
    const calm = [1, 1.6, 2.5][frame.trims?.shadows ?? 0]; // by the frame-rate guard
    const on = frame.shadows && frame.quality > 0;
    for (const m of this.maps) {
      const shadow = m.light.shadow;
      const size = Math.min(m.size, frame.profile.shadow);
      if (on && shadow.mapSize.x === size) continue;
      if (shadow.map) {
        shadow.map.dispose();
        shadow.map = null;
      }
      if (on) shadow.mapSize.set(size, size);
      m.at = null;
    }
    if (this.sun.castShadow !== on) {
      this.sun.castShadow = this.hills.castShadow = this.craft.castShadow = this.fine.castShadow = on;
      for (const m of this.maps) m.at = null;
    }
    if (!on) return false;
    const agl = Math.max(0, frame.alt - ground),
      up = frame.sunDir.y;
    // The finest map is the most urgent; one is drawn per frame.
    for (const m of [this.maps[2], this.maps[0], this.maps[1]]) {
      const shadow = m.light.shadow,
        R = m.radius(agl);
      const wanted = !m.below || agl < m.below;
      shadow.intensity = wanted && m.at ? 1 : 0;
      if (!wanted) {
        m.at = null;
        continue;
      }
      m.age += dt;
      m.dirty ||= changed;
      // Ground points move against the aircraft in the local frame.
      if (m.at) frame.project(m.at.lat, m.at.lon, 0, this.moved);
      const gone = m.at ? Math.hypot(this.moved.x, this.moved.z) : Infinity;
      const stale =
        !m.at ||
        gone > m.R * m.keep * calm ||
        Math.abs(R - m.R) > m.R * 0.18 ||
        m.sun.distanceToSquared(frame.sunDir) > 1e-6 ||
        (m.dirty && m.age > (m.wait + agl / 900) * calm) ||
        (m.age > 20 && (gone > 1 || m.sun.distanceToSquared(frame.sunDir) > 1e-10)) ||
        (m.age > .5 && Math.cos((frame.heading - m.heading) * Math.PI / 180) < .8);
      if (up > 0.015 && stale && !busy) {
        busy = true;
        scenery(agl < m.scenery);
        // Aim ahead of the aircraft: most of the ground in view is there.
        const lead = R * m.lead,
          h = (frame.heading * Math.PI) / 180;
        const x = Math.sin(h) * lead,
          z = -Math.cos(h) * lead;
        const cam = shadow.camera,
          low = Math.max(up, 0.06),
          back = Math.min(90000, (R + 2600) / low);
        m.light.target.position.set(x, ground, z);
        m.light.position.copy(frame.sunDir).multiplyScalar(back).add(m.light.target.position);
        cam.left = cam.bottom = -R;
        cam.right = cam.top = R;
        cam.near = 1;
        cam.far = back * 2;
        cam.updateProjectionMatrix();
        shadow.normalBias = (R / shadow.mapSize.x) * m.normal;
        if (!shadow.map) shadowTarget(shadow);
        shadow.needsUpdate = true;
        m.at = { lat: frame.lat, lon: frame.lon };
        m.R = R;
        shadow.intensity = 1;
        m.heading = frame.heading;
        m.sun.copy(frame.sunDir);
        m.age = 0;
        m.fresh = true;
        m.dirty = false;
        m.light.target.updateMatrixWorld();
      } else if (m.at) {
        if (m.fresh) {
          m.drawn.copy(shadow.matrix);
          m.fresh = false;
        }
        // Slide the stored map with the ground it was drawn over.
        m.shift.makeTranslation(-this.moved.x, 0, -this.moved.z);
        shadow.matrix.multiplyMatrices(m.drawn, m.shift);
      }
    }
    return busy;
  }
}
