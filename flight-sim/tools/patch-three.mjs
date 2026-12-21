// Makes vendor/three.module.min.js from the published three.js r170 build.
//
//   node flight-sim/tools/patch-three.mjs <three/build/three.module.min.js>   patch and install
//   node flight-sim/tools/patch-three.mjs --check                             verify the installed file
//
// The one change: at the end of WebGLRenderer.render, a render target with deferResolve
// set keeps its samples. Atmosphere.draw sets it between consecutive draws to one target,
// so the multisample resolve and mipmap update happen once. For a new three.js version,
// find that place again, then update STOCK and HASH.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const HASH = '08fd7545d13d2c7fb65ab691530a802dafefd638596501854f267d0fb13c39e7'; // of the stock r170 file
const STOCK = 'null!==T&&(et.updateMultisampleRenderTarget(T),et.updateRenderTargetMipmap(T))';
const PATCHED = 'null!==T&&!T.deferResolve&&(et.updateMultisampleRenderTarget(T),et.updateRenderTargetMipmap(T))';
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
  verify(swap(readFileSync(installed, 'utf8'), PATCHED, STOCK));
  console.log('three.js r170 with the deferResolve patch and nothing else.');
} else if (source) {
  const stock = readFileSync(source, 'utf8');
  verify(stock);
  writeFileSync(installed, swap(stock, STOCK, PATCHED));
  console.log('Patched and installed.');
} else {
  console.error('Usage: patch-three.mjs <stock three.module.min.js> | --check');
  process.exit(1);
}
