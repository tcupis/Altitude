// The world is drawn only where the windows of a flight deck are. No part of the glass may be left out.
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Pages name the bundled three.js in their import map; here a loader does.
register('data:text/javascript,' + encodeURIComponent(`export const resolve = (name, about, next) =>
  name === 'three' ? { url: ${JSON.stringify(new URL('../vendor/three.module.min.js', import.meta.url).href)}, shortCircuit: true } : next(name, about);`));
const T = await import('three'),
  { STRIPS, WindowStrips } = await import('../window-strips.js');

const strips = new WindowStrips(), camera = new T.PerspectiveCamera(65, 1.7, 0.012, 20), toView = new T.Matrix4();
let seed = 5;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let shares = 0, count = 0;
for (let round = 0; round < 300; round++) {
  // A few panes around the eye, and the eye turned some way.
  const panes = Array.from({ length: 1 + Math.floor(random() * 4) }, () => {
    const a = random() * Math.PI * 2, d = 0.4 + random(), y = random() * 0.7 - 0.2, w = 0.2 + random() * 0.5, h = 0.1 + random() * 0.5;
    const at = (s, v) => new T.Vector3(Math.sin(a) * d + Math.cos(a) * s * w, y + v * h, -Math.cos(a) * d + Math.sin(a) * s * w);
    return [at(-1, 0), at(1, 0), at(0.8, 1), at(-0.8, 1)];
  });
  const edges = panes.flatMap((p) => p.flatMap((v, i) => [...v.toArray(), ...p[(i + 1) % 4].toArray()]));
  camera.rotation.set(random() - 0.5, (random() - 0.5) * 6, 0, 'YXZ');
  camera.updateMatrixWorld();
  strips.update(new Float32Array(edges), toView.copy(camera.matrixWorldInverse), camera.projectionMatrix);
  shares += strips.share;
  count++;
  const { position } = strips.open.attributes;
  for (const [a, b, c, d] of panes)
    for (let k = 0; k < 60; k++) {
      const u = random(), v = random(), p = a.clone().lerp(b, u).lerp(d.clone().lerp(c, u), v).applyMatrix4(camera.matrixWorldInverse);
      if (p.z > -0.02) continue;
      p.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1) continue;
      const i = Math.min(STRIPS - 1, Math.floor(((p.x + 1) / 2) * STRIPS));
      assert.ok(p.y >= position.getY(i * 4) - 1e-6 && p.y <= position.getY(i * 4 + 2) + 1e-6, `a point of the glass is covered (round ${round})`);
    }
}
assert.ok(shares / count < 0.6, 'and most of the rest is left out');
console.log('Window strips passed.');
