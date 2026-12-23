import * as T from 'three';
import { GpuMemory } from './gpu-memory.js';
import { Gate } from './gate.js';

// Scene depth. Where the browser allows it, depth is stored reversed in floating
// point: near the eye is 1, the far plane 0. That is precise at every range and,
// unlike logarithmic depth, is worked out by the GPU itself, which can then skip
// hidden surfaces before shading them. Other browsers keep logarithmic depth.
export const NEAR = 0.35;
export const FAR = 700000;

// Reading a stored depth, in either format. viewDepth gives metres along the view
// axis; logDepth a value from 0 at the eye to 1 at the far plane.
export const depthGLSL = `
#ifdef USE_REVERSEDEPTHBUF
float viewDepth(float raw){return ${(NEAR * FAR).toFixed(1)}/(raw*${(FAR - NEAR).toFixed(2)}+${NEAR});}
float logDepth(float raw){return raw<=0.?1.:min(1.,log2(1.+viewDepth(raw))/log2(${FAR}.+1.));}
#else
float viewDepth(float raw){return exp2(raw*log2(${FAR}.+1.))-1.;}
float logDepth(float raw){return raw;}
#endif
`;

// Things drawn over the finished picture, which can be larger than the depth of the world
// below it: their fragments read that depth here. uPicture is the size of the picture.
export const pictureSize = { value: new T.Vector2(1, 1) };
export const landDepthGLSL = `
uniform highp sampler2D landDepth;
uniform vec2 uPicture;
float landRange(){return viewDepth(textureLod(landDepth,gl_FragCoord.xy/uPicture,0.).r);}
`;

// Drawing order of scenery, for userData.layer. Anything unmarked comes first.
export const LAYER = { buildings: 1, trees: 2, paving: 3, grounds: 4, terrain: 5 };

// Logarithmic depth set per vertex, for meshes of small faces.
export const VERTEX_DEPTH = `
#ifdef USE_LOGDEPTHBUF
 gl_Position.z=(log2(max(1e-6,1.+gl_Position.w))*logDepthBufFC-1.)*gl_Position.w;
#endif
`;

// Shadow maps keep ordinary depth, which is what their readers compare with. The built-in
// material has already copied its shader from the chunk, so that copy is the one to change.
const DEPTH_SHADER = T.ShaderLib.depth.fragmentShader;
T.ShaderChunk.depth_frag = T.ShaderLib.depth.fragmentShader = DEPTH_SHADER.replace(
  'float fragCoordZ = 0.5 * vHighPrecisionZW[0] / vHighPrecisionZW[1] + 0.5;',
  `#ifdef USE_REVERSEDEPTHBUF
    float fragCoordZ = 1. - vHighPrecisionZW[0] / vHighPrecisionZW[1];
  #else
    float fragCoordZ = 0.5 * vHighPrecisionZW[0] / vHighPrecisionZW[1] + 0.5;
  #endif`,
);
if (T.ShaderLib.depth.fragmentShader === DEPTH_SHADER) console.warn('Shadow depth is unavailable in this three.js build');

// The browser gives no graphics. The message says why, in its own words.
export class NoGraphics extends Error {}

// ?logdepth forces the older format, for testing.
// first: called with the bare context, before the renderer takes it over.
export function createRenderer(canvas, first) {
  // Only one full-screen picture is ever drawn to the canvas itself, so it needs
  // neither antialiasing nor depth of its own.
  let words = 'WebGL 2 is not available';
  canvas.addEventListener('webglcontextcreationerror', (e) => (words = e.statusMessage || words), { once: true });
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl || gl.isContextLost()) throw new NoGraphics(words);
  const memory = new GpuMemory(gl);
  canvas.addEventListener('webglcontextlost', () => memory.lost());
  first?.(gl);
  const forced = new URLSearchParams(location.search).has('logdepth'),
    reversed = !forced && Boolean(gl.getExtension('EXT_clip_control'));
  const r = new T.WebGLRenderer({ canvas, context: gl, logarithmicDepthBuffer: !reversed, reverseDepthBuffer: reversed });
  r.memory = memory;
  const gate = (r.gate = new Gate(r, memory));
  canvas.addEventListener('webglcontextrestored', () => gate.restored());
  // Asking after every program whether it compiled holds the page up. Tests want to know.
  r.debug.checkShaderErrors = /[?&](test|debug)/.test(location.search);
  // three r170 asks for the wrong clip range and leaves the clear value at the near plane.
  const reverse = () => {
    const clip = gl.getExtension('EXT_clip_control'),
      depth = r.state.buffers.depth;
    clip.clipControlEXT(clip.LOWER_LEFT_EXT, clip.ZERO_TO_ONE_EXT);
    depth.setClear(0.5);
    depth.setClear(1);
  };
  // Solid things are drawn nearest first and the ground last, so that what is
  // hidden costs no shading. userData.layer sets the order between kinds.
  r.setOpaqueSort((a, b) => {
    if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
    if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
    const i = a.object.userData.layer || 0,
      j = b.object.userData.layer || 0;
    if (i !== j) return i - j;
    if (!i && a.material.id !== b.material.id) return a.material.id - b.material.id;
    return a.z - b.z || a.id - b.id;
  });
  if (reversed) {
    reverse();
    canvas.addEventListener('webglcontextrestored', reverse);
  }
  return r;
}
