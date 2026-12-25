// Keeps motion smooth on slower graphics hardware: when frames run long, draw fewer
// pixels, and try full resolution again once there has been time to spare.
//
// Long frames do not always mean a slow graphics card. A 50 Hz display, a browser saving
// power or a busy processor gives them too, and there fewer pixels only blur the picture.
// Where the browser reports the graphics card's own time, that settles it. Elsewhere, once
// the resolution reaches its floor without the frames getting shorter, the old resolution
// returns and the frame time seen becomes the one to aim for, for a while.
//
// With those times the guard also knows what is slow, and first cuts back the part that
// takes more than its share: clouds, reflections or shadows, in steps from 0 to TRIMS.
//
// The cockpit, the filters and the finished picture keep their size at any of those scales.
// Where they are what costs too much, the finished picture gets smaller as well, in steps
// from OUTPUTS, and stays so only if that shortens the frames.
//
// Several very long frames in a row mean that the picture is far too much for the card.
// Systems and browsers take a card that is busy for seconds for a broken one, and reset it.
// So then everything goes down at once, without measuring first.
const FLOOR = 0.6;
const FRAME = 1000 / 60;
const WINDOW = 90; // frames per measurement
const HELPED = 0.92; // frames at the floor must be this much shorter to stay there
const BUSY = 0.72; // share of a frame the graphics card must fill to be what holds it up
const STALL = 250; // milliseconds; longer frames are not measurements
const SWAMPED = 6; // so many of those in a row are no accident
export const TRIMS = 2;
export const OUTPUTS = [1, 0.84, 0.7]; // the finished picture's width as a share of what the profile gives it
const SHARES = { clouds: 0.34, reflections: 0.14, shadows: 0.2 };

export class Pacer {
  constructor(scale = 1) {
    this.scale = scale;
    this.trims = { clouds: 0, reflections: 0, shadows: 0 };
    this.times = [];
    this.goal = FRAME;
    this.rest = 0; // until the next try at a higher resolution
    this.cooldown = 20000;
    this.trial = 0;
    this.descent = null; // where the current run of reductions began
    this.accepted = 0; // how long the present goal still stands
    this.patience = 60000;
    this.spare = this.short = 0; // measurements in a row with much time left, or far too little
    this.size = 0; // index into OUTPUTS
    this.probe = null; // the frame time before the last cut of the finished picture
    this.settled = 0; // how long not to try another
    this.stalls = 0; // very long frames in a row
    this.swamped = false; // too much even with everything down: the caller lowers the profile
  }
  // One frame took ms; gpu holds the graphics card's median times by section, if known.
  // light: too little is in the picture to judge the card by, unless it is swamped even so.
  // Returns the resolution scale to draw at.
  add(ms, gpu = null, light = false) {
    if (ms > STALL) {
      if (++this.stalls >= SWAMPED) this.relieve();
      return this.scale;
    }
    this.stalls = 0;
    if (light) return this.scale;
    this.rest -= ms;
    this.settled -= ms;
    if (this.trial > 0 && (this.trial -= ms) <= 0) this.cooldown = 20000;
    if (this.accepted > 0 && (this.accepted -= ms) <= 0) this.goal = FRAME;
    this.times.push(ms);
    if (this.times.length < WINDOW) return this.scale;
    const median = this.times.sort((a, b) => a - b)[WINDOW / 2];
    this.times.length = 0;
    const full = this.scale === 1 && !this.trimmed && !this.size;
    this.spare = gpu && full && gpu.total < FRAME * 0.38 ? this.spare + 1 : 0;
    this.short = this.scale <= FLOOR && (gpu ? gpu.total > FRAME * 1.1 : this.size === OUTPUTS.length - 1 && median > 25) ? this.short + 1 : 0;
    // Frames shorter than the goal show that it was not a limit after all.
    if (median < this.goal * 0.9) this.goal = Math.max(FRAME, median);
    if (median > this.goal * 1.17) {
      if (gpu && gpu.total < median * BUSY) this.accept(median);
      else this.lower(median, gpu);
    } else {
      this.descent = this.probe = null;
      // The card's own time shows beforehand whether a higher setting would fit.
      const room = !gpu || gpu.total * (full ? 1 : 1.3) < this.goal * 0.95;
      if (median < this.goal * 1.044 && !full && this.rest <= 0 && room) this.raise();
    }
    return this.scale;
  }
  relieve() {
    this.swamped = this.scale <= FLOOR && Object.values(this.trims).every((t) => t === TRIMS);
    this.scale = FLOOR;
    this.size = OUTPUTS.length - 1;
    for (const k in this.trims) this.trims[k] = TRIMS;
    this.stalls = this.times.length = this.trial = 0;
    this.descent = this.probe = null;
    this.rest = this.cooldown;
  }
  get output() {
    return OUTPUTS[this.size];
  }
  get trimmed() {
    return Object.values(this.trims).some(Boolean);
  }
  // Something else sets the pace: live with it, at the resolution there is.
  accept(median) {
    this.goal = median;
    this.accepted = this.patience;
    this.patience = Math.min(960000, this.patience * 2);
    this.descent = this.probe = null;
  }
  lower(median, gpu) {
    // A failed increase waits longer before the next, but recovery always stays possible.
    if (this.trial > 0) this.cooldown = Math.min(120000, this.cooldown * 2);
    this.trial = 0;
    if (gpu) {
      const worst = Object.keys(SHARES)
        .filter((k) => this.trims[k] < TRIMS && gpu[k] > gpu.total * SHARES[k])
        .sort((a, b) => gpu[b] / SHARES[b] - gpu[a] / SHARES[a])[0];
      if (worst) {
        this.trims[worst]++;
        this.rest = this.cooldown;
        return;
      }
    }
    this.descent ??= { scale: this.scale, median };
    if (this.scale > FLOOR) {
      this.scale = Math.max(FLOOR, Math.round((this.scale - (median > this.goal * 1.62 ? 0.2 : 0.1)) * 10) / 10);
      this.rest = this.cooldown;
      return;
    }
    const helped = median <= this.descent.median * HELPED;
    if (this.probe && median > this.probe * HELPED) {
      this.size = 0;
      this.settled = 180000;
    }
    this.probe = null;
    if (this.settled <= 0 && this.size < OUTPUTS.length - 1) {
      // All the way at once: on a display that waits for whole frames a single step may not
      // show. Quality comes back step by step where there is time for it.
      this.size = OUTPUTS.length - 1;
      this.probe = median;
      this.rest = this.cooldown;
      return;
    }
    if (helped || this.size) return;
    // Fewer pixels bought nothing.
    this.scale = Math.max(this.scale, this.descent.scale);
    this.accept(median);
  }
  raise() {
    if (this.size) this.size--;
    else if (this.scale < 1) this.scale = Math.min(1, Math.round(this.scale * 10 + 1) / 10);
    else {
      const k = Object.keys(this.trims).sort((a, b) => this.trims[b] - this.trims[a])[0];
      this.trims[k]--;
    }
    this.trial = 10000;
    this.rest = 3000;
  }
  // Whether the whole profile suits this hardware, after about a minute's evidence:
  // 1 to try the next one up on another visit, -1 for the next one down, 0 to stay.
  get verdict() {
    return this.spare >= 40 ? 1 : this.short >= 20 ? -1 : 0;
  }
}
