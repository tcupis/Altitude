// Tilt steering: how a grip becomes stick movement, in every way of holding a phone.
import assert from 'node:assert/strict';
import { screenUp, grip, tiltStick } from '../touch.js';

const near = (a, b, note) => assert.ok(Math.abs(a - b) < 1e-6, `${note}: ${a}, expected ${b}`);
// Upright phone, then flat on a table.
near(grip(screenUp(90, 0)).lean, 0, 'upright');
near(grip(screenUp(0, 0)).lean, 90, 'flat');
// The same grip reads the same whichever way round the screen is.
for (const [beta, gamma, turn, name] of [[45, 0, 0, 'upright'], [0, -45, 90, 'top to the left'], [0, 45, 270, 'top to the right'], [-45, 0, 180, 'upside down']]) {
  const g = grip(screenUp(beta, gamma, turn));
  near(g.lean, 45, name + ' lean');
  near(g.bank, 0, name + ' bank');
}
const level = grip(screenUp(45, 0));
const fly = (beta, gamma) => tiltStick(grip(screenUp(beta, gamma)), level);
assert.deepEqual([fly(45, 0).pitch, fly(45, 0).roll].map(Math.abs), [0, 0], 'level grip');
assert.ok(fly(60, 0).pitch > 0.3, 'top edge towards you raises the nose');
assert.ok(fly(30, 0).pitch < -0.3, 'top edge away lowers it');
assert.ok(fly(45, 30).roll > 0.3, 'right side down banks right');
assert.ok(fly(45, -30).roll < -0.3, 'left side down banks left');
assert.equal(Math.abs(fly(46, 1).pitch), 0, 'a trembling hand does nothing');
assert.equal(fly(89, 0).pitch, 1, 'full deflection is the limit');
// Landscape, right side down: the phone's bottom edge drops.
const wide = grip(screenUp(0, -45, 90));
assert.ok(tiltStick(grip(screenUp(20, -45, 90)), wide).roll > 0.3, 'banks right in landscape');
assert.ok(tiltStick(grip(screenUp(0, -60, 90)), wide).pitch > 0.3, 'nose up in landscape');
// Sweeping through upright, where the browser's own angles jump, moves the stick smoothly.
let last = null;
for (let a = 60; a <= 120; a++) {
  const { lean } = grip(screenUp(a > 90 ? 180 - a : a, a > 90 ? 180 : 0));
  if (last !== null) assert.ok(Math.abs(lean - last) < 1.01 + 1e-6, 'no jump at ' + a);
  last = lean;
}
console.log('Tilt steering checks passed.');
