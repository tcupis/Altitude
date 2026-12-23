import * as THREE from 'three';

// Soft light on a flight deck. tools/bake-deck.cjs follows light from the windows,
// the ceiling lamps, the panel floodlights and the displays through the finished A380 or Cessna, and
// stores what reaches each point in a small 3D texture. So the footwell is dark, the sill is
// bright, and at night the displays light what is in front of them.
export const FIELD = { size: [36, 28, 38], low: [-0.9, -1.31, -1.42], span: [2.9, 2.12, 2.82] };
// The Cessna's cabin back to the rear window, measured from the pilot's eye.
export const CABIN = { size: [28, 32, 48], low: [-0.42, -1.16, -1.04], span: [1.28, 1.5, 2.84] };
const ROOMS = {
  a380: {
    field: FIELD, off: 0.05, glow: 'vec3(4.2,5.6,6.4)',
    // The console lamps, tucked under the sill beside each pilot.
    lamps: `vec3 deckQ=vec3(abs(vDeckAt.x-.55)-1.10,vDeckAt.y+.47,vDeckAt.z+.05)/vec3(.26,.17,.46);
  irradiance+=vec3(2.4,1.55,.85)*exp(-dot(deckQ,deckQ))*uDeckMix.y*(1.-uDeckMix.x)*(.5+.6*max(0.,deckN.y));`,
  },
  c172: { field: CABIN, off: 0.04, glow: 'vec3(6.,4.6,3.)', lamps: '' },
};

const GLSL = `
uniform highp sampler3D uDeckDay,uDeckNight;
uniform vec4 uDeckMix; // daylight, displays, sunbeam, ready
varying vec3 vDeckAt;
`;

export function deckLight(type = 'a380') {
  const { field, off, glow, lamps } = ROOMS[type];
  const [w, h, d] = field.size, n = w * h * d * 4;
  const volume = (data, x, y, z) => {
    const t = new THREE.Data3DTexture(data, x, y, z);
    t.format = THREE.RGBAFormat;
    t.type = THREE.UnsignedByteType;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  };
  const blank = () => volume(new Uint8Array(4).fill(128), 1, 1, 1);
  const uniforms = { uDeckDay: { value: blank() }, uDeckNight: { value: blank() }, uDeckMix: { value: new THREE.Vector4(1, 0, 0, 0) } };
  let gone = false;
  const light = {
    uniforms,
    /** Fetch the stored light. Without it the room is lit evenly, as before. */
    async load() {
      const answer = await fetch(new URL(`./models/${type}-deck.light`, import.meta.url));
      if (!answer.ok) throw Error('Flight deck light: ' + answer.status);
      const data = new Uint8Array(await new Response(answer.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      if (gone || data.length !== n * 2) return;
      uniforms.uDeckDay.value.dispose();
      uniforms.uDeckNight.value.dispose();
      uniforms.uDeckDay.value = volume(data.subarray(0, n), w, h, d);
      uniforms.uDeckNight.value = volume(data.subarray(n), w, h, d);
      uniforms.uDeckMix.value.w = 1;
    },
    dispose() {
      gone = true;
      uniforms.uDeckDay.value.dispose();
      uniforms.uDeckNight.value.dispose();
    },
    /** Every lit material of the room takes its soft light from the volume. */
    apply(material) {
      if (!material.isMeshStandardMaterial || material.userData.window || material.userData.deckLit) return;
      material.userData.deckLit = true;
      const before = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${key}|deck-light-${type}`;
      material.onBeforeCompile = (shader, renderer) => {
        before.call(material, shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = 'varying vec3 vDeckAt;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vDeckAt=(modelMatrix*vec4(transformed,1.)).xyz;');
        shader.fragmentShader = GLSL + shader.fragmentShader.replace('#include <lights_fragment_end>', `
 if(uDeckMix.w>.5){
  vec3 deckN=inverseTransformDirection(normal,viewMatrix);
  vec3 deckP=(vDeckAt+deckN*${off}-vec3(${field.low.map((v) => v.toFixed(3))}))/vec3(${field.span.map((v) => v.toFixed(3))});
  vec4 sky=texture(uDeckDay,deckP),lamp=texture(uDeckNight,deckP);
  float around=sky.r*sky.r;
  float open=around*max(.12,1.+2.*dot(sky.gba*2.-1.,deckN));
  // Eyes in the room are used to its shade: the dark end is lifted, the order kept.
  float byDay=2.05*pow(open+.004,.56),byNight=(lamp.r*lamp.r*3.4+.05)*(.62+.38*deckN.y);
  float soft=mix(byNight,byDay,uDeckMix.x);
  irradiance*=soft;
  // Sunlight that came in and bounced; and the glow of the displays, which is behind the panel's own face.
  irradiance+=vec3(1.,.93,.82)*sqrt(around)*uDeckMix.z*.55;
  irradiance+=${glow}*lamp.g*lamp.g*uDeckMix.y*max(.15,.55-.75*deckN.z);
  ${lamps}
  #if defined(RE_IndirectDiffuse)&&defined(USE_ENVMAP)
   iblIrradiance*=soft;
  #endif
  #if defined(RE_IndirectSpecular)
   radiance*=clamp(mix(byNight,byDay*.9,uDeckMix.x),.03,1.15);
  #endif
 }
 #include <lights_fragment_end>`);
      };
    },
  };
  return light;
}
