// Keeps motion smooth on slower graphics hardware: when frames run long, draw fewer
// pixels, and try full resolution again once there has been time to spare.
//
// Long frames do not always mean a slow graphics card. A 50 Hz display, a browser saving
// power or a busy processor gives them too, and there fewer pixels only blur the picture.
// So once the resolution reaches its floor without the frames getting shorter, the old
// resolution returns and the frame time seen becomes the one to aim for, for a while.
const FLOOR = 0.6;
const FRAME = 1000 / 60;
const WINDOW = 90; // frames per measurement
const HELPED = 0.92; // frames at the floor must be this much shorter to stay there

export class Pacer {
  constructor(scale = 1) {
    this.scale = scale;
    this.times = [];
    this.goal = FRAME;
    this.rest = 0; // until the next try at a higher resolution
    this.cooldown = 20000;
    this.trial = 0;
    this.descent = null; // where the current run of reductions began
    this.accepted = 0; // how long the present goal still stands
    this.patience = 60000;
  }
  // One frame took ms. Returns the resolution scale to draw at.
  add(ms) {
    if (ms > 250) return this.scale;
    this.rest -= ms;
    if (this.trial > 0 && (this.trial -= ms) <= 0) this.cooldown = 20000;
    if (this.accepted > 0 && (this.accepted -= ms) <= 0) this.goal = FRAME;
    this.times.push(ms);
    if (this.times.length < WINDOW) return this.scale;
    const median = this.times.sort((a, b) => a - b)[WINDOW / 2];
    this.times.length = 0;
    // Frames shorter than the goal show that it was not a limit after all.
    if (median < this.goal * 0.9) this.goal = Math.max(FRAME, median);
    if (median > this.goal * 1.17) this.lower(median);
    else {
      this.descent = null;
      if (median < this.goal * 1.044 && this.scale < 1 && this.rest <= 0) this.raise();
    }
    return this.scale;
  }
  lower(median) {
    // A failed increase waits longer before the next, but recovery always stays possible.
    if (this.trial > 0) this.cooldown = Math.min(120000, this.cooldown * 2);
    this.trial = 0;
    this.descent ??= { scale: this.scale, median };
    if (this.scale > FLOOR) {
      this.scale = Math.max(FLOOR, Math.round((this.scale - (median > this.goal * 1.62 ? 0.2 : 0.1)) * 10) / 10);
      this.rest = this.cooldown;
      return;
    }
    if (median <= this.descent.median * HELPED) return;
    // Fewer pixels bought nothing.
    this.scale = Math.max(this.scale, this.descent.scale);
    this.goal = median;
    this.accepted = this.patience;
    this.patience = Math.min(960000, this.patience * 2);
    this.descent = null;
  }
  raise() {
    this.scale = Math.min(1, Math.round(this.scale * 10 + 1) / 10);
    this.trial = 10000;
    this.rest = 3000;
  }
}
