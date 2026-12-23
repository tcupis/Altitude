// Makes vendor/three.module.min.js from the published three.js r170 build.
//
//   node flight-sim/tools/patch-three.mjs <three/build/three.module.min.js>   patch and install
//   node flight-sim/tools/patch-three.mjs --check                             verify the installed file
//
// For a new three.js version find these places again, then update PATCHES and HASH.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const HASH = '08fd7545d13d2c7fb65ab691530a802dafefd638596501854f267d0fb13c39e7'; // of the stock r170 file
const PATCHES = [
  // At the end of render() a target with deferResolve set keeps its samples. Atmosphere.draw
  // sets it between draws to one target, so that it is resolved and its mipmaps made once.
  ['null!==T&&(et.updateMultisampleRenderTarget(T),et.updateRenderTargetMipmap(T))',
    'null!==T&&!T.deferResolve&&(et.updateMultisampleRenderTarget(T),et.updateRenderTargetMipmap(T))'],
  // renderer.mayCompile(material, key) can put off making a program, and renderer.admit(program,
  // material) using one. The object is left out of that draw. See gate.js.
  ['else o.uniforms=ot.getUniforms(t),t.onBeforeCompile(o,y),h=ot.acquireProgram(o,l),c.set(l,h),i.uniforms=o.uniforms;const u=i.uniforms;',
    'else{if(y.mayCompile&&!y.mayCompile(t,l))return i.__version=-1,null;o.uniforms=ot.getUniforms(t),t.onBeforeCompile(o,y),h=ot.acquireProgram(o,l),c.set(l,h),i.uniforms=o.uniforms}const u=i.uniforms;'],
  ['!0===M&&(S=qt(i,e,r));let b=!1,A=!1,R=!1;const C=S.getUniforms()',
    '!0===M&&(S=qt(i,e,r));if(!S||y.admit&&!y.admit(S,i))return null;let b=!1,A=!1,R=!1;const C=S.getUniforms()'],
  ['return S}(t,e,n,i,r);$.setMaterial(i,a);', 'return S}(t,e,n,i,r);if(null===o)return;$.setMaterial(i,a);'],
  // A multisampled target whose depth is never read back needs no second, plain depth buffer.
  ['function N(e){const r=i.get(e),s=!0===e.isWebGLCubeRenderTarget;',
    'function N(e){const r=i.get(e),s=!0===e.isWebGLCubeRenderTarget;if(e.samples>0&&!1===e.resolveDepthBuffer&&!e.depthTexture&&!z(e))return void(r.__boundDepthTexture=e.depthTexture);'],
];
const installed = new URL('../vendor/three.module.min.js', import.meta.url);

const swap = (code, from, to) => {
  if (code.split(from).length !== 2) throw new Error('Expected exactly one: ' + from);
  return code.replace(from, () => to);
};
const verify = (code) => {
  const hash = createHash('sha256').update(code).digest('hex');
  if (hash !== HASH) throw new Error('Not the stock three.js r170 build: ' + hash);
};
const source = process.argv[2];
if (source === '--check') {
  verify(PATCHES.reduce((code, [stock, patched]) => swap(code, patched, stock), readFileSync(installed, 'utf8')));
  console.log(`three.js r170 with its ${PATCHES.length} patches and nothing else.`);
} else if (source) {
  const stock = readFileSync(source, 'utf8');
  verify(stock);
  writeFileSync(installed, PATCHES.reduce((code, [from, to]) => swap(code, from, to), stock));
  console.log('Patched and installed.');
} else {
  console.error('Usage: patch-three.mjs <stock three.module.min.js> | --check');
  process.exit(1);
}
