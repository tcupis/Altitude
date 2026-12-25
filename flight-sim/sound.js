// All sound is synthesised here: looped buffers of one engine cycle or fan turn
// played faster and slower with the engine, filtered noise for air and tyres,
// and short one-shot sounds for events. No recordings are used.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const KINDS = {
  a380: { idle: 0.22 },
  c172: { idle: 0.22 },
  f16: { idle: 0.22 },
};
const HEIGHTS = [500, 400, 300, 200, 100, 50, 40, 30, 20, 10];

export class Sound {
  constructor() {
    this.on = true;
    this.voices = {};
    this.last = null;
    this.called = new Set();
    this.horn = 0;
  }
  unlock() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    if (!window.AudioContext) return;
    const c = (this.ctx = new AudioContext());
    this.master = c.createGain();
    this.master.gain.value = 0;
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 5;
    this.master.connect(limit).connect(c.destination);
    // The cabin: engine and air reach the pilot through the airframe.
    this.hull = c.createBiquadFilter();
    this.hull.type = 'lowpass';
    this.hull.frequency.value = 9000;
    this.hull.connect(this.master);
    this.noise = this.buffer(4, (d) => {
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    });
    this.brown = this.buffer(6, (d) => {
      let v = 0;
      for (let i = 0; i < d.length; i++) d[i] = (v = v * 0.985 + (Math.random() * 2 - 1) * 0.15) * 1.4;
      this.seam(d);
    });
    this.piston = this.pistonLoop();
    this.prop = this.propLoop();
    this.fan = this.fanLoop();
  }
  buffer(seconds, fill, channels = 1) {
    const b = this.ctx.createBuffer(channels, Math.ceil(this.ctx.sampleRate * seconds), this.ctx.sampleRate);
    for (let k = 0; k < channels; k++) fill(b.getChannelData(k), k);
    return b;
  }
  // Crossfade the end of a loop into its start so it repeats without a click.
  seam(d, n = 4000) {
    for (let i = 0; i < n; i++) d[i] = (d[i] * i + d[d.length - n + i] * (n - i)) / n;
  }
  normalise(d, level = 0.8) {
    let top = 1e-6;
    for (const v of d) top = Math.max(top, Math.abs(v));
    for (let i = 0; i < d.length; i++) d[i] *= level / top;
  }
  // Four cylinders at 2400 rpm: eighty exhaust pulses a second, none quite alike.
  pistonLoop() {
    const rate = this.ctx.sampleRate,
      gap = Math.round(rate / 80),
      pulses = 4 * 24;
    return this.buffer((gap * pulses) / rate, (d) => {
      const strength = [1, 0.86, 0.95, 0.8],
        pitch = [1, 1.06, 0.97, 1.03];
      for (let k = 0; k < pulses; k++) {
        const c = k % 4,
          level = strength[c] * (0.92 + Math.random() * 0.16),
          start = k * gap + Math.round((Math.random() - 0.5) * gap * 0.03);
        for (let i = 0; i < gap * 2.6; i++) {
          const t = i / rate,
            v =
              Math.exp(-t * 115) * Math.sin(2 * Math.PI * 92 * pitch[c] * t) +
              0.5 * Math.exp(-t * 210) * Math.sin(2 * Math.PI * 238 * pitch[c] * t + 0.6) +
              0.22 * Math.exp(-t * 420) * (Math.random() * 2 - 1);
          d[(start + i + d.length) % d.length] += v * level * Math.min(1, i / 24);
        }
      }
      this.normalise(d);
    });
  }
  // Two blades beating the air at the same rate as the exhaust.
  propLoop() {
    const rate = this.ctx.sampleRate,
      gap = Math.round(rate / 80);
    return this.buffer((gap * 64) / rate, (d) => {
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        const phase = (i % gap) / gap,
          chop = Math.exp(-phase * 5) * Math.min(1, phase * 30);
        low = low * 0.82 + (Math.random() * 2 - 1) * 0.18;
        d[i] = low * (0.25 + chop * 1.9) + Math.sin(2 * Math.PI * phase) * 0.12;
      }
      this.normalise(d);
    });
  }
  // One second of a big fan at full speed: blade tone, its harmonics, and the
  // uneven shaft-rate tones heard as a buzz-saw when the tips pass the speed of sound.
  fanLoop() {
    const shaft = 46;
    return this.buffer(1, (d) => {
      const rate = this.ctx.sampleRate,
        parts = [];
      for (let k = 2; k <= 44; k++) parts.push([shaft * k, (0.1 + Math.random() * 0.5) / (1 + Math.abs(k - 12) * 0.16), Math.random() * 6.28]);
      for (const [k, v] of [[1, 1.3], [2, 0.55], [3, 0.22]]) parts.push([shaft * 24 * k, v, Math.random() * 6.28]);
      for (const [f, a, p] of parts) for (let i = 0; i < d.length; i++) d[i] += a * Math.sin((2 * Math.PI * f * i) / rate + p);
      this.normalise(d);
    });
  }
  // A looping source with its own filter and level, created on first use.
  voice(name, source, type = 'lowpass', q = 0.7, outside = false) {
    let v = this.voices[name];
    if (v) return v;
    const c = this.ctx,
      n = c.createBufferSource(),
      filter = c.createBiquadFilter(),
      gain = c.createGain();
    n.buffer = source;
    n.loop = true;
    filter.type = type;
    filter.Q.value = q;
    gain.gain.value = 0;
    n.connect(filter).connect(gain).connect(outside ? this.master : this.hull);
    n.start(0, Math.random() * source.duration);
    return (this.voices[name] = { n, filter, gain });
  }
  set(v, level, frequency, rate, ease = 0.1) {
    const t = this.ctx.currentTime;
    v.gain.gain.setTargetAtTime(Math.max(0, level), t, ease);
    if (frequency) v.filter.frequency.setTargetAtTime(clamp(frequency, 20, 18000), t, ease);
    if (rate) v.n.playbackRate.setTargetAtTime(clamp(rate, 0.02, 4), t, ease);
  }
  // Short burst of filtered noise.
  burst(level, from, to, seconds, type = 'bandpass', q = 1.2, delay = 0) {
    const c = this.ctx,
      t = c.currentTime + delay,
      n = c.createBufferSource(),
      f = c.createBiquadFilter(),
      g = c.createGain();
    n.buffer = this.noise;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, Math.random() * 3);
    n.stop(t + seconds + 0.05);
  }
  tone(level, from, to, seconds, type = 'sine', delay = 0) {
    const c = this.ctx,
      t = c.currentTime + delay,
      o = c.createOscillator(),
      g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.01);
    g.gain.setValueAtTime(level, t + seconds * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + seconds + 0.05);
  }
  click() {
    if (!this.live) return;
    this.burst(0.16, 2600, 1500, 0.028, 'bandpass', 2);
    this.tone(0.05, 210, 120, 0.03, 'triangle');
  }
  say(words) {
    if (!this.live || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(words);
    u.lang = 'en-GB';
    u.rate = 1.35;
    u.pitch = 0.55;
    u.volume = 0.8;
    window.speechSynthesis.speak(u);
  }
  // Fade out now, for when no more frames will come.
  hush() {
    this.ctx && this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    window.speechSynthesis?.cancel();
  }
  update(s, type, enabled, { dt = 1 / 60, inside = false, height = 0, rain = 0, spec, wiper, thunder, heavy = 0, hail = 0, slush = 0 } = {}) {
    if (!this.ctx) return;
    const live = (this.live = Boolean(enabled && this.on) && !s.crashed);
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(enabled && this.on ? 0.55 : 0, t, 0.12);
    if (!enabled || !this.on) {
      if (this.speaking) window.speechSynthesis?.cancel();
      this.speaking = false;
      this.last = null;
      return;
    }
    this.speaking = true;
    const jet = type !== 'c172',
      fighter = type === 'f16';
    if (this.type !== type) {
      for (const v of Object.values(this.voices)) this.set(v, 0, 0, 0, 0.05);
      this.type = type;
      this.last = null;
    }
    const spool = clamp(s.rpm || 0, 0, 1.15),
      air = clamp((s.ias || 0) / (fighter ? 420 : jet ? 300 : 125), 0, 1.4),
      running = clamp((spool - 0.03) / 0.15, 0, 1),
      idle = KINDS[type].idle;
    this.hull.frequency.setTargetAtTime(inside ? (fighter ? 2100 : jet ? 1500 : 3000) : 11000, t, 0.12);

    if (jet) {
      const power = clamp((spool - idle) / (1 - idle), 0, 1);
      const fan = this.voice('fan', this.fan, 'lowpass', 0.5),
        whine = this.voice('whine', this.fan, 'bandpass', 5),
        roar = this.voice('roar', this.brown, 'lowpass', 0.5),
        rush = this.voice('rush', this.noise, 'bandpass', 0.5);
      const k = inside ? 0.3 : 1;
      this.set(fan, running * (0.025 + 0.11 * power ** 1.6) * k, 500 + 5200 * spool, 0.25 + 0.75 * spool, 0.15);
      this.set(whine, running * 0.10 * (1 - 0.55 * power) * k, 1500 + 2600 * spool, 0.62 + 1.1 * spool, 0.15);
      this.set(roar, running * (0.10 + 1.05 * power ** 1.5) * (inside ? 0.5 : 1), 90 + 620 * power, 0.7 + 0.5 * power, 0.15);
      if (fighter) {
        // One small, hard-blown jet: more roar and crackle, a higher whine, and with the
        // afterburner lit a tearing sound below it all.
        const wet = s.burner || 0,
          tear = this.voice('tear', this.noise, 'bandpass', 0.8),
          deep = this.voice('deep', this.brown, 'lowpass', 0.7),
          far = inside ? 0.45 : 1;
        // At more than the speed of sound the noise stays behind; only what the metal carries is left.
        const left = inside ? 1 - 0.45 * clamp(((s.mach || 0) - 0.95) / 0.12, 0, 1) : 1;
        this.set(tear, (running * 0.05 * power ** 3 + 0.30 * wet * (0.8 + 0.2 * Math.sin(t * 37) * Math.sin(t * 23))) * far * left, 420 + 380 * power + 200 * wet, 0.8 + 0.3 * wet, 0.12);
        this.set(deep, (running * 0.25 * power ** 2 + 0.95 * wet) * far * left, 70 + 90 * power + 60 * wet, 0.6 + 0.25 * wet, 0.15);
        this.set(this.voice('breath', this.noise, 'bandpass', 1.1), inside && s.gLoad > 3.5 && !s.out ? 0.05 * clamp((s.gLoad - 3) / 3, 0, 1) * Math.max(0, Math.sin(t * 2.4)) ** 2 : 0, 950, 1, 0.08);
      }
      this.set(rush, running * (0.014 + 0.085 * power ** 2) * k, 500 + 1300 * power, 1, 0.15);
    } else {
      const rpm = spool * 2700,
        load = clamp(s.throttle || 0, 0, 1);
      const exhaust = this.voice('exhaust', this.piston, 'lowpass', 0.8),
        blades = this.voice('blades', this.prop, 'lowpass', 0.6),
        rattle = this.voice('rattle', this.piston, 'bandpass', 1.4);
      const rate = Math.max(0.05, rpm / 2400);
      // At idle the engine lopes a little.
      const lope = 1 + Math.sin(t * 5.1) * 0.018 * (1 - spool) + Math.sin(t * 1.7) * 0.006;
      this.set(exhaust, running * (0.20 + 0.40 * load), 260 + 1500 * load * spool + 420 * spool, rate * lope, 0.07);
      this.set(blades, running * (0.07 + 0.42 * spool * spool), 500 + 2200 * spool, rate * lope, 0.07);
      this.set(rattle, running * (inside ? 0.09 : 0.04) * (0.5 + 0.5 * load), 900 + 700 * spool, rate * 2 * lope, 0.07);
      if (s.engineStarting?.[0] && live) {
        // The starter motor labours over each compression.
        this.crank = (this.crank || 0) - dt;
        if (this.crank <= 0) {
          this.crank = 0.17;
          this.tone(0.09, 190, 128, 0.16, 'sawtooth');
        }
      }
    }
    // Air over the airframe, rougher with gear, flaps and speedbrakes out.
    const drag = (jet ? (s.gear || 0) * 0.5 : 0) + (s.flaps || 0) / (jet ? 110 : 120) + (s.spoiler ? 0.55 : 0);
    const buffet = s.buffet || 0;
    const wind = this.voice('wind', this.noise, 'bandpass', 0.45),
      rumble = this.voice('rumble', this.brown, 'lowpass', 0.7),
      roll = this.voice('roll', this.brown, 'lowpass', 0.9),
      rainfall = this.voice('rain', this.noise, 'highpass', 0.4, true);
    this.set(wind, air ** 2 * (inside ? (jet ? 0.30 : 0.22) : 0.12) * (1 + 0.3 * Math.abs(s.slip || 0) / 8), 320 + 1150 * air, 1, 0.2);
    const shake = 1 + 0.5 * Math.sin(t * 31) * buffet;
    this.set(rumble, (air ** 1.6 * drag * 0.55 + buffet * 0.85 * shake) * (inside ? 1 : 0.6), 110 + 130 * air, 0.8, 0.06);
    const ground = s.grounded ? clamp((s.groundSpeed || 0) / (jet ? (fighter ? 150 : 140) : 60), 0, 1.2) : 0;
    this.set(roll, ground * (inside ? 0.9 : 0.5), 70 + 260 * ground, 0.5 + ground, 0.08);
    this.set(rainfall, clamp(rain, 0, 1) * (inside ? 0.05 + 0.05 * air : 0.025), 2600, 1, 0.3);
    // A downpour drums on the roof as well as hissing on the glass.
    const drum = this.voice('drum', this.brown, 'bandpass', 0.5),
      wash = this.voice('wash', this.noise, 'bandpass', 0.6);
    this.set(drum, heavy * (inside ? 0.42 : 0.14) * (1 + 0.12 * Math.sin(t * 2.3) + 0.08 * Math.sin(t * 5.9)), jet ? 260 : 420, 1.1, 0.5);
    this.set(wash, slush * (inside ? 0.16 : 0.12), 700, 0.8, 0.2);
    if (hail > 0.02 && live) {
      this.stone = (this.stone || 0) + hail * dt * (inside ? 38 : 14);
      for (let n = 0; this.stone >= 1 && n < 4; n++) {
        this.stone--;
        const f = (jet ? 900 : 1500) * (0.7 + Math.random() * 0.9);
        this.burst((inside ? 0.10 : 0.04) * (0.3 + Math.random() ** 2), f, f * 0.55, 0.022 + Math.random() * 0.02, 'bandpass', 3, Math.random() * 0.03);
      }
      this.stone = Math.min(this.stone, 1);
    }
    // The wiper motor and rubber on each stroke.
    if (wiper?.beat) {
      wiper.beat = false;
      if (inside && type === 'a380' && live) {
        this.burst(0.075, 240, 130, 0.07, 'lowpass', 1);
        this.burst(0.035, 900, 1500, 0.3, 'bandpass', 1.6, 0.03);
      }
    }
    // Thunder follows its flash at the speed of sound; distant strikes only rumble.
    if (thunder && thunder !== this.clap) {
      this.clap = thunder;
      const far = clamp(thunder.distance / 12000, 0, 1),
        level = 0.75 * (1 - far) ** 2 * (inside ? 0.5 : 1);
      if (live && level > 0.01) {
        const delay = thunder.distance / 340;
        if (far < 0.35) this.burst(level * 0.7, 1800, 160, 0.5, 'lowpass', 0.6, delay);
        this.burst(level, 190, 45, 2.4 + far * 3, 'lowpass', 0.8, delay + 0.05);
        this.burst(level * 0.6, 110, 38, 3.5, 'lowpass', 0.8, delay + 1.1);
      }
    }
    // Expansion joints thump faster as the aircraft accelerates.
    if (ground > 0.04 && live) {
      this.joint = (this.joint || 0) + (s.groundSpeed || 0) * 0.514 * dt;
      if (this.joint > (type === 'a380' ? 30 : 15)) {
        this.joint = 0;
        this.burst((jet ? 0.16 : 0.1) * Math.min(1, ground * 2), 90, 50, 0.09, 'lowpass', 1);
      }
    }
    const before = this.last;
    if (before && live) this.events(s, before, type, height, inside);
    // Motors run for as long as the surface or gear is moving.
    const moving = before && dt > 0 ? Math.abs((s.flaps || 0) - before.flaps) > 1e-4 : false,
      transit = jet && before ? Math.abs((s.gear ?? 1) - before.gear) > 1e-5 : false;
    const motor = this.voice('motor', this.fan, 'bandpass', 2.2),
      hydraulic = this.voice('hydraulic', this.fan, 'bandpass', 1.5);
    this.set(motor, moving ? (inside ? 0.11 : 0.02) : 0, 720, jet ? 0.42 : 0.6, 0.05);
    this.set(hydraulic, transit ? (inside ? 0.16 : 0.07) : 0, 380, 0.24, 0.1);
    this.warnings(s, type, height, dt, spec);
    this.last = { grounded: s.grounded, flaps: s.flaps || 0, gear: s.gear ?? 1, gearTarget: s.gearTarget, height, ap: s.ap, crashed: s.crashed, wreck: s.wreck, shed: s.shed?.at(-1)?.id ?? 0, flight: s, seatBelts: s.seatBelts, mach: s.mach || 0, burner: s.burner || 0 };
  }
  events(s, before, type, height, inside) {
    const jet = type !== 'c172';
    // The afterburner lights with a thump.
    if (type === 'f16' && s.burner > 0.03 && before.burner <= 0.03) {
      this.tone(inside ? 0.4 : 0.7, 62, 30, 0.4, 'sine');
      this.burst(inside ? 0.25 : 0.5, 520, 130, 0.5, 'lowpass', 0.8);
    }
    // Those outside hear the shock pass as two cracks close together. The pilot hears nothing.
    if (type === 'f16' && !inside && s.mach >= 1 && before.mach < 1)
      for (const delay of [0, 0.11]) {
        this.burst(0.9, 900, 60, 0.35, 'lowpass', 0.6, delay);
        this.tone(0.8, 58, 24, 0.5, 'sine', delay);
      }
    if (s.wreck && !before.wreck) {
      // Metal and a deep thud, then debris.
      const hard = clamp((s.impact?.speed || 5) / 30, 0.35, 1);
      this.tone(0.8 * hard, jet ? 46 : 70, 22, 0.9, 'sine');
      this.burst(0.7 * hard, 2400, 180, jet ? 1.3 : 0.8, 'lowpass', 0.7);
      for (const [delay, pitch] of [[0.05, 2100], [0.22, 1400], [0.43, 2600], [0.8, 1700]]) this.burst(0.22 * hard, pitch, pitch * 0.5, 0.25, 'bandpass', 2.6, delay);
    }
    // Each part that tears off goes with a crack, a groan of metal and a rattle.
    const torn = s.shed?.at(-1);
    if (torn && before.flight === s && torn.id > before.shed) {
      const heavy = /^(wing|engine|tail|fin|aft|nose)/.test(torn.name) ? 1 : 0.45,
        level = heavy * (inside ? 0.8 : 1);
      this.burst(0.75 * level, 3200, 420, 0.16, 'highpass', 0.8);
      this.tone(0.7 * level, jet ? 52 : 84, 24, 0.8, 'sine', 0.02);
      this.tone(0.12 * level, 310, 140, 0.55, 'sawtooth', 0.05);
      this.burst(0.5 * level, 900, 160, 0.9, 'lowpass', 0.8, 0.04);
      for (const [delay, pitch] of [[0.18, 1900], [0.31, 2500], [0.55, 1500]]) this.burst(0.18 * level, pitch, pitch * 0.5, 0.2, 'bandpass', 3, delay);
    }
    if (s.grounded && !before.grounded && !s.wreck) {
      const hard = clamp((s.lastLandingVs || 1) / (jet ? 3.2 : 2.2), 0.25, 1.2);
      // Tyres spin up with a chirp, then the weight arrives.
      for (const delay of jet ? [0, 0.07, 0.16] : [0, 0.06])
        this.burst(0.30 * hard * (inside ? 0.7 : 1), jet ? 900 : 1500, jet ? 420 : 800, jet ? 0.34 : 0.2, 'bandpass', 3.2, delay);
      this.tone(0.55 * hard, jet ? 58 : 92, jet ? 28 : 48, jet ? 0.42 : 0.2, 'sine', 0.03);
      this.burst(0.35 * hard, 220, 70, 0.4, 'lowpass', 0.8, 0.03);
    }
    if (jet && before.gear !== (s.gear ?? 1) && (s.gear === 0 || s.gear === 1)) {
      this.tone(0.45, 74, 36, 0.22, 'sine');
      this.burst(0.28, 420, 130, 0.13, 'lowpass', 1);
    }
    // The cabin chime sounds whenever the seat belt signs change.
    if (type === 'a380' && before.seatBelts !== undefined && before.seatBelts !== s.seatBelts) this.tone(inside ? 0.09 : 0.02, 494, 492, 0.9, 'sine');
    if (before.ap && !s.ap) for (let i = 0; i < 3; i++) this.tone(0.07, jet ? 880 : 1180, jet ? 660 : 1180, 0.11, 'square', i * 0.15);
    if (s.grounded) this.called.clear();
    else if (jet && s.vs < -0.5) {
      const wheels = type === 'a380' ? 31 : 6.5,
        now = height / 0.3048 - wheels,
        was = before.height / 0.3048 - wheels;
      for (const h of HEIGHTS)
        if (was > h && now <= h && !this.called.has(h)) {
          this.called.add(h);
          this.say(String(h));
          if (h === 20 && s.gear > 0.9 && type === 'a380') this.say('Retard');
        }
    } else if (height > 250) this.called.clear();
  }
  warnings(s, type, height, dt, spec) {
    const jet = type !== 'c172',
      fighter = type === 'f16';
    const t = this.ctx.currentTime;
    // The Cessna's reed horn starts to moan a few knots before the stall.
    const near = s.grounded ? 0 : clamp((5.5 - (s.stallMargin ?? 20)) / 4, 0, 1);
    if (!this.reed) {
      const c = this.ctx,
        o = c.createOscillator(),
        f = c.createBiquadFilter(),
        g = c.createGain();
      o.type = 'sawtooth';
      f.type = 'bandpass';
      f.Q.value = 2.5;
      g.gain.value = 0;
      o.connect(f).connect(g).connect(this.master);
      o.start();
      this.reed = { o, f, g };
    }
    const cricket = jet ? (s.stall ? (Math.sin(t * 92) > 0 ? 1 : 0.15) : 0) : near;
    this.reed.g.gain.setTargetAtTime(cricket * (jet ? 0.10 : 0.13), t, jet ? 0.004 : 0.05);
    this.reed.o.frequency.setTargetAtTime(jet ? 1650 : 415 + 70 * near, t, 0.04);
    this.reed.f.frequency.setTargetAtTime(jet ? 2400 : 980, t, 0.05);
    this.horn -= dt;
    if (!this.live || this.horn > 0) return;
    // A fighter flies low and dives steeply on purpose: it hears only what is about to happen.
    if (fighter && !s.grounded) {
      const left = s.vs < -3 ? height / -s.vs : 99;
      if (left < 5.5 && (s.gear < 0.5 || s.vs < -9)) {
        this.say('Pull up');
        this.horn = 1.6;
        return;
      }
      if (s.gear < 0.5 && height < 300 && s.ias < 190 && s.vs < -0.5) {
        this.say('Landing gear');
        this.horn = 3.5;
        return;
      }
      if (s.fuel < 500 && s.fuel > 0 && !this.bingo) {
        this.bingo = true;
        this.say('Bingo, bingo');
        this.horn = 2;
        return;
      }
      if (s.fuel > 700) this.bingo = false;
    }
    if (jet && s.stall) {
      this.say('Stall, stall');
      this.horn = 1.8;
    } else if (s.overspeed) {
      for (let i = 0; i < 5; i++) this.burst(0.12, 1900, 1500, 0.035, 'bandpass', 4, i * 0.1);
      this.horn = 0.6;
    } else if (type === 'a380' && !s.grounded && s.gear < 0.95 && height < 170 && s.vs < -0.5) {
      this.say('Too low, gear');
      this.horn = 3.5;
    } else if (type === 'a380' && !s.grounded && height < 700 && s.vs < -Math.max(9, height * 0.032)) {
      this.say(s.vs < -Math.max(13, height * 0.05) ? 'Pull up' : 'Sink rate');
      this.horn = 2.6;
    }
  }
}
