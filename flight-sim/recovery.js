// Getting the graphics back after the browser has taken them away.
//
// Browsers return a lost WebGL context by themselves after about a second. But after a second
// loss within two minutes Chrome and Edge refuse graphics to the whole site until the two
// minutes are over. They do not say so, and do not try again either. A reload by the page is
// refused as well; only the browser's own reload button ends the wait. So the game keeps
// asking, and explains.
const BLOCK = 122; // seconds that browsers refuse, and a little more
const PATIENCE = 4; // seconds in which a context usually returns by itself

// Why the browser gives no context, in its own words, or null if it does give one.
export function refusal() {
  const canvas = document.createElement('canvas');
  let words = 'no reason given';
  canvas.addEventListener('webglcontextcreationerror', (e) => (words = e.statusMessage || words));
  const gl = canvas.getContext('webgl2');
  if (!gl || gl.isContextLost()) return words;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return null;
}
// Chrome and Edge say "Web page caused context loss and was blocked".
const blocks = (words) => /caused context loss/i.test(words ?? '');

export class Recovery {
  // gl: the game's context while it still works, because a lost one hands out no extensions.
  constructor(gl, now = () => performance.now(), ask = refusal) {
    this.handle = gl.getExtension('WEBGL_lose_context');
    this.now = now;
    this.ask = ask;
  }
  lost() {
    this.since = this.asked = this.now();
    this.refused = this.blocked = false; // now, and at any time since the loss
  }
  back() {
    this.took = +this.seconds.toFixed(1);
  }
  get seconds() {
    return (this.now() - this.since) / 1000;
  }
  // Call about once a second while the context is lost.
  tick() {
    if (this.seconds < PATIENCE || (this.asked > this.since && this.now() - this.asked < 5000)) return;
    this.asked = this.now();
    this.refused = blocks(this.ask());
    this.blocked ||= this.refused;
    this.handle?.restoreContext(); // has the browser try once more
  }
  // Seconds until a browser that refuses should give in, at the latest.
  get wait() {
    return Math.max(0, Math.ceil(BLOCK - this.seconds));
  }
}

export const clock = (seconds) => {
  const s = Math.ceil(seconds);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
export const REFUSED = 'The graphics failed twice within two minutes, so the browser keeps them from this page for a while.';
export const reloading = () => 'To go on at once, use the browser’s own reload button' + (matchMedia('(pointer: coarse)').matches ? '.' : ' (Ctrl+R, or ⌘R on a Mac).');

// The page opened without graphics. Says why, and returns when another start is worth a try.
// since: seconds since the graphics were last lost.
export async function standBy(words, since) {
  const at = (id) => document.getElementById(id), dialog = at('modal'), began = performance.now();
  const blocked = blocks(words);
  at('modalTitle').textContent = blocked ? 'Graphics interrupted' : 'No 3D graphics';
  at('close').hidden = true;
  dialog.oncancel = (e) => e.preventDefault();
  at('content').innerHTML = blocked
    ? `<p>${REFUSED} The simulator starts by itself <b id="wait"></b>.</p><p>${reloading()}</p>`
    : '<p>The browser offers no WebGL 2, which the simulator needs.</p><ul><li>Close the browser completely and open it again.</li>' +
      '<li>Turn on hardware (graphics) acceleration in the browser’s settings.</li><li>Install the latest driver for the graphics card.</li></ul>' +
      '<p>The simulator starts by itself once graphics are available.</p><small></small>';
  if (!blocked) at('content').lastElementChild.textContent = words;
  at('ready').textContent = 'Waiting for graphics';
  if (!dialog.open) dialog.showModal();
  for (let n = 1; ; n++) {
    const left = BLOCK - (Number.isFinite(since) ? since : 0) - (performance.now() - began) / 1000;
    if (blocked) at('wait').textContent = left > 0 ? 'in ' + clock(left) + ' at the latest' : 'as soon as it can';
    await new Promise((done) => setTimeout(done, 1000));
    if (n % 5 === 0 && !refusal()) break;
  }
  at('close').hidden = false;
  dialog.close();
}
