import * as THREE from 'three';

// Sun shadows for the streamed world. Two maps cover the ground: a sharp one
// around the aircraft for buildings and trees, and a wide one for hills. Both
// stay fixed to the ground and are redrawn only after the aircraft has moved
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
    this.maps = [
      { light: this.sun, size: 4096, bias: -0.0006 },
      { light: this.hills, size: 2048, bias: -0.0012 },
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
    }
    this.moved = new THREE.Vector3();
  }

  // The graphics context came back empty: draw both maps again.
  restored() {
    for (const m of this.maps) m.at = null;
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
  update(frame, ground, changed, dt, scenery) {
    let busy = false;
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
      this.sun.castShadow = this.hills.castShadow = this.craft.castShadow = on;
      for (const m of this.maps) m.at = null;
    }
    if (!on) return;
    const agl = Math.max(0, frame.alt - ground),
      up = frame.sunDir.y;
    const radius = [Math.min(7000, 1500 + agl * 2.4), Math.min(45000, 15000 + agl * 4)];
    this.maps.forEach((m, i) => {
      const shadow = m.light.shadow,
        R = radius[i];
      m.age += dt;
      m.dirty ||= changed;
      // Ground points move against the aircraft in the local frame.
      if (m.at) frame.project(m.at.lat, m.at.lon, 0, this.moved);
      const gone = m.at ? Math.hypot(this.moved.x, this.moved.z) : Infinity;
      const stale =
        !m.at ||
        gone > m.radius * (i ? 0.12 : 0.1) ||
        Math.abs(R - m.radius) > m.radius * 0.18 ||
        m.sun.distanceToSquared(frame.sunDir) > 1e-6 ||
        (m.dirty && m.age > (i ? 3 : 0.5)) ||
        (m.age > 20 && (gone > 1 || m.sun.distanceToSquared(frame.sunDir) > 1e-10)) ||
        (m.age > .5 && Math.cos((frame.heading - m.heading) * Math.PI / 180) < .8);
      if (up > 0.015 && stale && !busy) {
        busy = true;
        scenery(i === 0);
        // Aim ahead of the aircraft: most of the ground in view is there.
        const lead = R * 0.42,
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
        shadow.normalBias = (R / shadow.mapSize.x) * (i ? 1.8 : 1.5);
        shadow.needsUpdate = true;
        m.at = { lat: frame.lat, lon: frame.lon };
        m.radius = R;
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
    });
  }
}
