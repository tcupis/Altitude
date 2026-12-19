// Flight dynamics use SI units internally and a local north/east/down reference
// frame. Public panel speeds are knots, angles are degrees, and altitude is MSL.
const G = 9.80665;
const KT = 0.514444;
const FT = 0.3048;
const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const EARTH_RADIUS = 6371000;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const radians = (n) => n * RAD;
const degrees = (n) => n * DEG;
const wrap = (n) => ((n % 360) + 360) % 360;
const headingError = (n) => wrap(n + 180) - 180;
const lerp = (from, to, dt, tau) => from + (to - from) * (1 - Math.exp(-dt / tau));
const finite = (n, fallback) => (Number.isFinite(n) ? n : fallback);
const move = (from, to, amount) => from + clamp(to - from, -amount, amount);
const length = (v) => Math.hypot(v[0], v[1], v[2]);

export const AIRCRAFT = {
  a380: {
    name: 'A380',
    cgHeight: 9.5,
    emptyMass: 277000,
    maxFuel: 250000,
    maxPayload: 80000,
    maxMass: 575000,
    wingArea: 845,
    engineCount: 4,
    thrust: 348000,
    flaps: [0, 8, 15, 20, 30, 40],
    vr: 150,
    vref: 140,
    stall: 125,
    cleanStall: 150,
    vne: 340,
    machLimit: 0.89,
    cruise: 250,
    maxCl: 1.53,
    liftSlope: 4.95,
    cl0: 0.24,
    flapCl: 0.022,
    cd0: 0.022,
    induced: 0.044,
    gearDrag: 0.019,
    flapDrag: 0.04,
    spoilerDrag: 0.068,
    pitchRate: 12,
    rollRate: 23,
    yawRate: 12,
    engineTau: 4.7,
    gearTime: 9,
    flapRate: 5,
    maxBrake: 0.34,
    crosswindLimit: 40,
    landingVs: 4.5,
    fuelFlow: 0.0017,
  },
  c172: {
    name: 'C172',
    cgHeight: 1.35,
    emptyMass: 767,
    maxFuel: 144,
    maxPayload: 287,
    maxMass: 1157,
    wingArea: 16.2,
    engineCount: 1,
    thrust: 2350,
    flaps: [0, 10, 20, 30],
    vr: 55,
    vref: 65,
    stall: 40,
    cleanStall: 48,
    vne: 163,
    machLimit: 0.3,
    cruise: 100,
    maxCl: 1.5,
    liftSlope: 4.85,
    cl0: 0.27,
    flapCl: 0.022,
    cd0: 0.038,
    induced: 0.055,
    gearDrag: 0,
    flapDrag: 0.055,
    spoilerDrag: 0,
    pitchRate: 34,
    rollRate: 65,
    yawRate: 25,
    engineTau: 0.65,
    gearTime: 1,
    flapRate: 12,
    maxBrake: 0.42,
    crosswindLimit: 20,
    landingVs: 3.4,
    fuelFlow: 0.011,
  },
};

function normalizeQuat(q) {
  const magnitude = Math.hypot(q[0], q[1], q[2], q[3]);
  return q.map((value) => value / magnitude);
}

// Body X forward, Y right, Z down. Quaternion maps body vectors onto NED.
function fromEuler(heading, pitch, roll) {
  const [cy, cp, cr] = [heading, pitch, roll].map((a) => Math.cos((a * RAD) / 2));
  const [sy, sp, sr] = [heading, pitch, roll].map((a) => Math.sin((a * RAD) / 2));
  return [
    cr * cp * cy + sr * sp * sy,
    sr * cp * cy - cr * sp * sy,
    cr * sp * cy + sr * cp * sy,
    cr * cp * sy - sr * sp * cy,
  ];
}

function toEuler([w, x, y, z]) {
  return {
    roll: degrees(Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y))),
    pitch: degrees(Math.asin(clamp(2 * (w * y - z * x), -1, 1))),
    heading: wrap(degrees(Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)))),
  };
}

function rotate([w, x, y, z], [a, b, c]) {
  const u = 2 * (y * c - z * b);
  const v = 2 * (z * a - x * c);
  const t = 2 * (x * b - y * a);
  return [a + w * u + y * t - z * v, b + w * v + z * u - x * t, c + w * t + x * v - y * u];
}

function inverseRotate([w, x, y, z], vector) {
  return rotate([w, -x, -y, -z], vector);
}

function integrateRotation([w, x, y, z], [p, q, r], dt) {
  const halfDt = dt / 2;
  return normalizeQuat([
    w - (x * p + y * q + z * r) * halfDt,
    x + (w * p + y * r - z * q) * halfDt,
    y + (w * q + z * p - x * r) * halfDt,
    z + (w * r + x * q - y * p) * halfDt,
  ]);
}

function atmosphere(alt, temp, pressure, actualTemp) {
  const seaTemp = clamp(finite(temp, 15) + 273.15, 225, 330);
  const seaPressure = clamp(finite(pressure, 1013.25), 850, 1080) * 100;
  const troposphereAlt = clamp(alt, -500, 11000);
  const standard = seaTemp - 0.0065 * troposphereAlt;
  const t = clamp(finite(actualTemp,standard-273.15)+273.15,155,340);
  let p = seaPressure * Math.pow(standard / seaTemp, 5.25588);
  if (alt > 11000) p *= Math.exp((-(alt - 11000) * G) / (287.05 * t));
  return {
    density: p / (287.05 * t),
    temperature: t - 273.15,
    pressure: p / 100,
    sound: Math.sqrt(1.4 * 287.05 * t),
  };
}

// Steady wind, backing and weakening near the surface as friction slows it.
function windVector(env, gust, height) {
  const layer = 1 - 0.42 * Math.exp(-Math.max(0, height) / 110);
  const direction = radians(finite(env.wind, 0));
  const speed = Math.max(0, finite(env.windSpeed, 0) * layer + finite(env.gust, 0) * gust.surge) * KT;
  return [
    -speed * Math.cos(direction) + gust.n + finite(env.flowNorth,0),
    -speed * Math.sin(direction) + gust.e + finite(env.flowEast,0),
    gust.d - finite(env.updraft,0),
  ];
}

// Turbulence as filtered noise with the length scales of the Dryden model:
// long lazy swells, short chop and the rolling of unequal gusts across the span.
// The generator is seeded, so a flight can be repeated exactly.
class Turbulence {
  constructor(span) {
    this.span = span;
    this.seed = 20251;
    this.n = this.e = this.d = this.chop = this.roll = this.pitch = this.surge = 0;
  }
  noise() {
    // Sum of uniforms: near enough to a normal distribution.
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
      sum += this.seed / 4294967296;
    }
    return (sum - 2) * 1.732;
  }
  filter(name, sigma, scale, speed, dt) {
    const k = Math.exp((-Math.max(12, speed) * dt) / scale);
    this[name] = this[name] * k + this.noise() * sigma * Math.sqrt(1 - k * k);
  }
  update(strength, speed, height, dt) {
    const low = clamp(height / 300, 0.06, 1),
      sigma = strength * 3.1;
    const long = 60 + 470 * low;
    this.filter('n', sigma, long, speed, dt);
    this.filter('e', sigma, long, speed, dt);
    this.filter('d', sigma * (0.45 + 0.55 * low) * 0.8, 40 + 260 * low, speed, dt);
    this.filter('chop', strength, 34, speed, dt);
    this.filter('roll', strength, 26 + this.span * 1.6, speed, dt);
    this.filter('pitch', strength, 30 + this.span, speed, dt);
    this.filter('surge', 0.45, 160, Math.max(speed, 35), dt);
  }
}

export class Flight {
  constructor(type = 'a380', opts = {}) {
    this.type = AIRCRAFT[type] ? type : 'a380';
    const sp = (this.spec = AIRCRAFT[this.type]);
    const airborne = Boolean(opts.airborne);
    const running = !opts.cold || airborne;
    this.unlimited = Boolean(opts.unlimited);
    this.payload = (sp.maxPayload * clamp(finite(opts.payloadPct, 50), 0, 100)) / 100;
    const fuel = (sp.maxFuel * clamp(finite(opts.fuelPct, 50), 0, 100)) / 100;
    const heading = wrap(finite(opts.heading, 0));
    const alt = finite(opts.alt, airborne ? 1000 : sp.cgHeight);
    const ias = airborne ? finite(opts.ias, sp.cruise) : 0;
    const gear = this.type === 'c172' || !airborne || Boolean(opts.gear) ? 1 : 0;
    this.s = {
      lat: finite(opts.lat, 0),
      lon: finite(opts.lon, 0),
      alt,
      ias,
      heading,
      pitch: 0,
      roll: 0,
      vs: 0,
      throttle: airborne ? 0.58 : 0,
      rpm: running ? (airborne ? 0.66 : 0.22) : 0,
      engines: Array(sp.engineCount).fill(running ? (airborne ? 0.66 : 0.22) : 0),
      engineRunning: Array(sp.engineCount).fill(running),
      engineStarting: Array(sp.engineCount).fill(false),
      gear,
      gearTarget: gear,
      flaps: finite(opts.flaps, 0),
      flapTarget: finite(opts.flaps, 0),
      rudder: 0,
      elevator: 0,
      aileron: 0,
      throttleTarget: airborne ? 0.58 : 0,
      battery: running,
      batteryCharge: 1,
      avionics: running,
      apu: false,
      apuRpm: 0,
      brake: !airborne,
      brakeInput: 0,
      ap: false,
      lights: running,
      cabinLights: running,
      landingLights: running,
      strobes: true,
      beacon: true,
      spoiler: false,
      reverse: false,
      mixture: running ? 1 : 0,
      alternator: running,
      hyd: running,
      pump: running,
      crossfeed: false,
      nav: false,
      approach: false,
      altHold: false,
      hdgHold: false,
      autothrottle: false,
      fuel,
      fuelOn: running,
      trim: 0,
      grounded: !airborne,
      crashed: false,
      targetAlt: Math.round(alt / FT / 100) * 100,
      targetHdg: heading,
      targetSpeed: ias || sp.cruise,
      speedManaged: true, // the autothrottle picks the speed until the pilot selects one
      track: heading,
      apLat: '', // HDG, NAV, VEC, LOC, GA or ROLL
      apVert: '', // ALT, CLB, DES, G/S, FLARE, GA or ROLL
      failures: {},
      density: 1.225,
      pressure: 1013.25,
      outsideTemp: 15,
      tas: ias,
      groundSpeed: ias,
      aoa: 0,
      gLoad: 1,
      slip: 0,
      mach: 0,
      stall: false,
      overspeed: false,
      mass: sp.emptyMass + this.payload + fuel,
      fuelFlow: 0,
      ice: 0,
      mode: 'MANUAL',
      warning: '',
      electrical: running,
      hydraulicPressure: running ? 1 : 0,
      greenPressure: running ? 1 : 0,
      yellowPressure: running ? 1 : 0,
      greenPump: false,
      yellowPump: false,
      bleed: true,
      pressurised: this.type === 'a380' && running,
      cabinAltitude: this.type === 'a380' && airborne ? Math.max((alt / FT) * 0.2, alt / FT - 33000) : alt / FT,
      fuelLeft: fuel / 2,
      fuelRight: fuel / 2,
      transferLeft: false,
      transferRight: false,
      tank: 'BOTH',
      damage: 0,
      suspension: 0,
      suspensionCompression: 0,
      autobrake: false,
      antiIce: false,
      logoLights: running,
      wingLights: running,
      seatBelts: true,
      panelLights: 2, // legends: off, dim, medium, bright
      windowHeat: running && this.type === 'a380',
      wipers: 0, // 0 automatic, 1 off, 2 slow, 3 fast
      onGroundSpeed: 0,
      headingRate: 0,
    };
    this.time = 0;
    this.lastGround = alt - sp.cgHeight;
    this.lastWind = [0, 0, 0];
    this.tanks = [fuel / 2, fuel / 2];
    const air = atmosphere(alt, 15, 1013.25);
    const speed = ias * KT * Math.sqrt(1.225 / air.density);
    const liftNeed = (this.s.mass * G) / Math.max(1, 0.5 * air.density * speed * speed * sp.wingArea);
    const pitch = airborne
      ? clamp(degrees((liftNeed - sp.cl0 - sp.flapCl * this.s.flaps) / sp.liftSlope), -2, 14)
      : 0;
    this.s.pitch = pitch;
    this.rotation = fromEuler(heading, pitch, 0);
    this.velocity = [speed * Math.cos(heading * RAD), speed * Math.sin(heading * RAD), 0];
    this.angularVelocity = [0, 0, 0];
    this.turbulence = new Turbulence(this.type === 'a380' ? 79.8 : 11);
    this.trimAlpha = pitch * RAD;
    this.wingDrop = 0;
    this.startRequested = new Set();
    this.autoThrottleIntegral = 0;
    this.selected = {}; // targets dialled in by the pilot before engaging
    this.vsCommand = 0;
    this.flaring = false;
    this.autoSpoiler = false;
    this.spoilerTravel = 0;
    this.overloadTime = 0;
  }

  // Point the aircraft, and its motion, along a new heading.
  face(heading) {
    const speed = Math.hypot(this.velocity[0], this.velocity[1]);
    this.velocity = [speed * Math.cos(heading * RAD), speed * Math.sin(heading * RAD), 0];
    this.s.heading = this.s.track = this.s.targetHdg = wrap(heading);
    this.rotation = fromEuler(heading, this.s.pitch, 0);
  }

  // Pilot-selected autopilot target.
  select(key, value) {
    this.s[key] = value;
    this.selected[key] = true;
    if (key === 'targetSpeed') this.s.speedManaged = false;
  }

  engage() {
    const s = this.s;
    if (!this.powered || s.grounded || s.failures.pitot) return false;
    s.ap = true;
    s.autothrottle = true;
    s.altHold = true;
    if (!s.nav && !s.approach) s.hdgHold = true;
    // Keep targets the pilot has dialled in. Otherwise hold what the aircraft is doing now,
    // but never level off at rooftop height after takeoff.
    if (!this.selected.targetAlt) {
      const low = (this.lastGround + (this.type === 'a380' ? 460 : 300)) / FT;
      s.targetAlt = Math.round(Math.max(s.alt / FT, low) / 100) * 100;
    }
    if (!this.selected.targetHdg) s.targetHdg = Math.round(s.heading) % 360;
    this.vsCommand = s.vs;
    this.flaring = false;
    return true;
  }

  disengage() {
    const s = this.s;
    s.ap = false;
    s.apLat = s.apVert = '';
    this.selected = {};
    this.flaring = false;
    if (this.autoSpoiler) s.spoiler = this.autoSpoiler = false;
  }

  // Indicated speeds in knots for the current weight.
  speeds(flaps = this.s.flaps) {
    const sp = this.spec,
      max = sp.flaps[sp.flaps.length - 1];
    const stall = (f) =>
      Math.sqrt(
        (2 * this.s.mass * G) /
          (1.225 * sp.wingArea * (sp.maxCl + (f / max) * (this.type === 'a380' ? 0.94 : 0.65))),
      ) / KT;
    return { min: stall(flaps) * 1.2, approach: Math.max(sp.vref, stall(30) * 1.28) };
  }

  get powered() {
    return this.s.electrical && this.s.avionics && !this.s.failures.avionics;
  }

  fail(name) {
    const aliases = {
      engine: 'engine1',
      fire: 'engineFire1',
      electrics: 'electrical',
      hydraulics: 'hydraulic',
      pitotHeat: 'pitot',
      pressurization: 'pressurisation',
    };
    const key = aliases[name] || name;
    this.s.failures[key] = !this.s.failures[key];
    return this.s.failures[key];
  }

  action(name) {
    const s = this.s;
    const sp = this.spec;
    switch (name) {
      case 'battery':
      case 'avionics':
      case 'apu':
      case 'lights':
      case 'cabinLights':
      case 'landingLights':
      case 'strobes':
      case 'beacon':
      case 'alternator':
      case 'hyd':
      case 'pump':
      case 'crossfeed':
      case 'autobrake':
      case 'antiIce':
      case 'windowHeat':
      case 'logoLights':
      case 'wingLights':
      case 'seatBelts':
      case 'greenPump':
      case 'yellowPump':
      case 'bleed':
        s[name] = !s[name];
        break;
      case 'transferLeft':
      case 'transferRight':
        if (this.type === 'a380') {
          s[name] = !s[name];
          if (s[name]) s[name === 'transferLeft' ? 'transferRight' : 'transferLeft'] = false;
        }
        break;
      case 'tank':
        if (this.type === 'c172') s.tank = { BOTH: 'LEFT', LEFT: 'RIGHT', RIGHT: 'BOTH' }[s.tank] || 'BOTH';
        break;
      case 'panelLights':
        s.panelLights = (s.panelLights + 1) % 4;
        break;
      case 'wipers':
        if (this.type === 'a380') s.wipers = (s.wipers + 1) % 4;
        break;
      case 'fuel':
        s.fuelOn = !s.fuelOn;
        break;
      case 'mixture':
        s.mixture = s.mixture > 0 ? 0 : 1;
        break;
      case 'brake':
        s.brake = !s.brake;
        break;
      case 'start':
      case 'start1':
      case 'start2':
      case 'start3':
      case 'start4': {
        const selected = name === 'start' ? s.engines.map((_, index) => index) : [Number(name.slice(-1)) - 1];
        for (const index of selected) {
          if (index >= sp.engineCount) continue;
          if (!s.engineRunning[index] && !s.engineStarting[index]) {
            this.startRequested.add(index);
          } else if (name !== 'start') {
            s.engineRunning[index] = false;
            s.engineStarting[index] = false;
            this.startRequested.delete(index);
          }
        }
        break;
      }
      case 'flapsUp':
      case 'flapsDown': {
        const index = sp.flaps.findIndex((value) => value >= s.flapTarget - 0.01);
        s.flapTarget =
          sp.flaps[
            clamp(
              (index < 0 ? sp.flaps.length - 1 : index) + (name === 'flapsDown' ? 1 : -1),
              0,
              sp.flaps.length - 1,
            )
          ];
        break;
      }
      case 'gear':
        if (this.type === 'a380' && !s.grounded) s.gearTarget = s.gearTarget > 0.5 ? 0 : 1;
        break;
      case 'spoiler':
        if (this.type === 'a380') s.spoiler = !s.spoiler;
        this.autoSpoiler = false;
        break;
      case 'reverse':
        if (this.type === 'a380' && s.grounded) s.reverse = !s.reverse;
        break;
      case 'trimUp':
      case 'trimDown':
        s.trim = clamp(s.trim + (name === 'trimUp' ? 0.1 : -0.1), -1, 1);
        break;
      case 'ap':
        if (s.ap) this.disengage();
        else this.engage();
        break;
      // The autopilot always has one lateral mode. Pressing the active mode again
      // drops back to holding the present heading and altitude.
      case 'nav':
      case 'hdgHold':
      case 'approach': {
        const on = !s[name];
        const wasApproach = s.approach;
        s.nav = s.hdgHold = s.approach = false;
        s[on ? name : 'hdgHold'] = true;
        if (name === 'hdgHold' ? !on || !this.selected.targetHdg : !on) s.targetHdg = Math.round(s.heading) % 360;
        if (wasApproach && !s.approach) s.targetAlt = Math.round(s.alt / FT / 100) * 100;
        if (s.approach) {
          s.speedManaged = true;
          if (s.ap) s.autothrottle = true;
        }
        break;
      }
      case 'altHold':
        s.altHold = true;
        s.targetAlt = Math.round(s.alt / FT / 100) * 100;
        break;
      case 'autothrottle':
        s.autothrottle = !s.autothrottle;
        break;
      case 'managed':
        s.speedManaged = !s.speedManaged;
        break;
      case 'recover': {
        s.failures = {};
        s.ice = 0;
        s.damage = 0;
        this.overloadTime = 0;
        s.crashed = false;
        s.warning = '';
        if (s.grounded) {
          this.velocity = [0, 0, 0];
          s.alt = this.lastGround + sp.cgHeight;
          s.gear = s.gearTarget = 1;
          s.brake = true;
          s.pitch = 0;
          s.roll = 0;
          s.suspension = s.suspensionCompression = 0;
          this.rotation = fromEuler(s.heading, 0, 0);
          this.angularVelocity = [0, 0, 0];
        }
        break;
      }
      case 'ready':
        s.lights = s.cabinLights = s.landingLights = s.strobes = s.beacon = true;
        s.battery = s.avionics = s.alternator = s.hyd = s.pump = s.fuelOn = true;
        s.mixture = 1;
        s.bleed = true;
        if (this.type === 'a380') s.windowHeat = true;
        s.batteryCharge = 1;
        s.electrical = true;
        s.engineRunning.fill(true);
        s.engineStarting.fill(false);
        s.engines.fill(0.22);
        this.startRequested.clear();
        s.apu = false;
        break;
      case 'shutdown':
        s.lights = s.cabinLights = s.landingLights = false;
        this.disengage();
        s.autothrottle = false;
        s.avionics = s.fuelOn = s.apu = s.alternator = s.pump = s.hyd = s.battery = false;
        s.greenPump = s.yellowPump = s.transferLeft = s.transferRight = s.bleed = false;
        s.mixture = s.throttle = s.throttleTarget = 0;
        s.engineRunning.fill(false);
        s.engineStarting.fill(false);
        this.startRequested.clear();
        if (s.grounded) s.brake = true;
        break;
    }
    return s;
  }

  updateSystems(dt) {
    const s = this.s;
    const sp = this.spec;
    const jet = this.type === 'a380';
    s.apuRpm = lerp(
      s.apuRpm,
      jet && s.apu && s.battery && s.fuelOn && (s.fuel > 0 || this.unlimited) && !s.failures.electrical ? 1 : 0,
      dt,
      4.0,
    );
    const generator = s.alternator && s.engines.some((rpm, index) => rpm > 0.15 && s.engineRunning[index]);
    s.electrical =
      !s.failures.electrical && (generator || s.apuRpm > 0.85 || (s.battery && s.batteryCharge > 0.01));
    s.batteryCharge = clamp(
      s.batteryCharge + dt * (generator || s.apuRpm > 0.85 ? 0.01 : s.battery ? -0.00015 : 0),
      0,
      1,
    );
    const engineSupplies = (index) =>
      s.engineRunning[index] &&
      s.engines[index] > 0.15 &&
      !s.failures['engine' + (index + 1)] &&
      !s.failures['engineFire' + (index + 1)];
    const electricPumpPower = s.electrical && (generator || s.apuRpm > 0.85);
    const hydMaster = s.hyd && !s.failures.hydraulic;
    const greenAvailable =
      !jet ||
      (hydMaster &&
        !s.failures.green &&
        (engineSupplies(0) || engineSupplies(1) || (s.greenPump && electricPumpPower)));
    const yellowAvailable =
      !jet ||
      (hydMaster &&
        !s.failures.yellow &&
        (engineSupplies(2) || engineSupplies(3) || (s.yellowPump && electricPumpPower)));
    s.greenPressure = lerp(s.greenPressure, greenAvailable ? 1 : 0, dt, 1.2);
    s.yellowPressure = lerp(s.yellowPressure, yellowAvailable ? 1 : 0, dt, 1.2);
    s.hydraulicPressure = (s.greenPressure + s.yellowPressure) / 2;
    const ambientAltitude = s.alt / FT;
    s.pressurised =
      jet &&
      s.bleed &&
      s.electrical &&
      !s.failures.pressurisation &&
      (s.apuRpm > 0.85 || s.engines.some((_, index) => engineSupplies(index)));
    const cabinTarget =
      s.pressurised && !s.grounded ? Math.max(ambientAltitude * 0.2, ambientAltitude - 33000) : ambientAltitude;
    const cabinRate = s.pressurised || !jet ? 10 : 120;
    s.cabinAltitude = !jet ? ambientAltitude : move(s.cabinAltitude, cabinTarget, cabinRate * dt);
    if (!this.powered || s.failures.pitot || s.hydraulicPressure < 0.2) {
      if (s.ap) this.disengage();
      s.autothrottle = false;
    }
    const canStart =
      s.electrical &&
      s.fuelOn &&
      (s.fuel > 0 || this.unlimited) &&
      (jet ? s.pump && (s.apuRpm > 0.82 || generator) : s.mixture > 0.4);
    if (canStart) {
      for (const index of this.startRequested) {
        if (s.failures['engine' + (index + 1)]) continue;
        s.engineStarting[index] = true;
        this.startRequested.delete(index);
      }
    }
    const tankDelta = s.fuel - this.tanks[0] - this.tanks[1];
    if (Math.abs(tankDelta) > 0.01) {
      this.tanks[0] = this.tanks[1] = clamp(s.fuel, 0, sp.maxFuel) / 2;
    }
    if (jet && s.electrical && s.pump && (s.transferLeft || s.transferRight)) {
      const receiver = s.transferLeft ? 0 : 1;
      const sender = 1 - receiver;
      const transfer = Math.min(12 * dt, this.tanks[sender], sp.maxFuel / 2 - this.tanks[receiver]);
      this.tanks[sender] -= transfer;
      this.tanks[receiver] += transfer;
      if (this.tanks[sender] < 0.01 || this.tanks[receiver] >= sp.maxFuel / 2 - 0.01)
        s.transferLeft = s.transferRight = false;
    }
    let totalFlow = 0;
    for (let index = 0; index < sp.engineCount; index++) {
      const engineNumber = index + 1;
      const tankIndex = jet ? (index < sp.engineCount / 2 ? 0 : 1) : s.tank === 'RIGHT' ? 1 : 0;
      const sharedFeed = jet ? s.crossfeed : s.tank === 'BOTH';
      const available = this.tanks[tankIndex] > 0.001 || (sharedFeed && this.tanks[1 - tankIndex] > 0.001);
      const fuelAvailable = this.unlimited || available;
      const failed =
        s.failures['engine' + engineNumber] || s.failures['engineFire' + engineNumber] || s.failures.fuel;
      if (failed) {
        s.engineRunning[index] = false;
        this.startRequested.delete(index);
      }
      if (s.engineStarting[index] && (!canStart || failed || !fuelAvailable)) s.engineStarting[index] = false;
      const mixture = jet ? 1 : clamp(s.mixture, 0, 1);
      if (!s.fuelOn || !fuelAvailable || mixture < 0.15 || (jet && !s.pump)) s.engineRunning[index] = false;
      const operating = !failed && s.engineRunning[index];
      const demanded = operating ? 0.22 + s.throttle * 0.78 : s.engineStarting[index] ? 0.28 : 0;
      s.engines[index] = lerp(
        s.engines[index],
        demanded,
        dt,
        s.engineStarting[index] ? (jet ? 5.5 : 0.8) : sp.engineTau,
      );
      if (s.engineStarting[index] && s.engines[index] > 0.215) {
        s.engineStarting[index] = false;
        s.engineRunning[index] = true;
      }
      if (operating || s.engineStarting[index]) {
        const flow =
          sp.fuelFlow * (jet ? 110 + 1940 * Math.pow(s.engines[index], 2) : 0.22 + 0.85 * s.engines[index]);
        totalFlow += flow;
        if (!this.unlimited) {
          if (!jet && sharedFeed) {
            const left = Math.min(this.tanks[0], (flow * dt) / 2);
            const right = Math.min(this.tanks[1], flow * dt - left);
            this.tanks[0] = Math.max(0, this.tanks[0] - (flow * dt - right));
            this.tanks[1] -= right;
          } else {
            const tank = this.tanks[tankIndex] > 0 || !sharedFeed ? tankIndex : 1 - tankIndex;
            this.tanks[tank] = Math.max(0, this.tanks[tank] - flow * dt);
          }
        }
      }
    }
    if (jet && s.apuRpm > 0.1) totalFlow += 0.12 * s.apuRpm;
    if (s.failures.fuel && s.fuelOn && !this.unlimited) {
      const leak = sp.maxFuel / 900;
      this.tanks[0] = Math.max(0, this.tanks[0] - (leak * dt) / 2);
      this.tanks[1] = Math.max(0, this.tanks[1] - (leak * dt) / 2);
      totalFlow += leak;
    }
    if (!this.unlimited && jet && s.apuRpm > 0.1) {
      const tank = this.tanks[0] > 0 ? 0 : 1;
      this.tanks[tank] = Math.max(0, this.tanks[tank] - 0.12 * s.apuRpm * dt);
    }
    s.fuel = this.tanks[0] + this.tanks[1];
    [s.fuelLeft, s.fuelRight] = this.tanks;
    s.fuelFlow = totalFlow * 3600;
    s.mass = sp.emptyMass + this.payload + s.fuel;
    s.rpm = s.engines.reduce((sum, value) => sum + value, 0) / sp.engineCount;
    if (jet) {
      if (s.grounded) s.gearTarget = 1;
      if (!s.failures.gear && s.hydraulicPressure > 0.3)
        s.gear = move(s.gear, s.gearTarget, (dt / sp.gearTime) * s.hydraulicPressure);
    } else s.gear = s.gearTarget = 1;
    if (!s.failures.flaps && s.electrical && (!jet || s.hydraulicPressure > 0.3))
      s.flaps = move(s.flaps, s.flapTarget, dt * sp.flapRate * (jet ? s.hydraulicPressure : 1));
  }

  // Autopilot and autothrottle control laws. Returns demands in radians, or null.
  autopilot(dt, env, { ias, speed, air, ground, trimmedAlpha, stallAngle, flightPathAngle }) {
    const s = this.s,
      sp = this.spec,
      jet = this.type === 'a380';
    const guide = s.nav || s.approach ? env.guide : null,
      approach = Boolean(s.approach && guide);
    const wheels = s.alt - ground - sp.cgHeight,
      groundSpeed = Math.hypot(this.velocity[0], this.velocity[1]);
    const out = { roll: null, pitch: null, yaw: null, throttle: null, brake: 0, steer: 0 };
    const limits = this.speeds();

    if (s.ap && approach && guide.lateral === 'ROLL') {
      // Rollout: hold the centreline, then brake for the runway that is left.
      s.apLat = s.apVert = 'ROLL';
      const left = guide.length + guide.along - (jet ? 120 : 40),
        stop = (groundSpeed * groundSpeed) / (2 * Math.max(20, left));
      out.brake = clamp((stop / G - 0.014) / sp.maxBrake, jet ? 0.35 : 0.3, 1);
      out.steer = clamp(headingError(guide.track + clamp(guide.left * 0.5, -7, 7) - s.heading) * 0.22, -1, 1);
      out.throttle = 0;
      if (jet) {
        s.spoiler = this.autoSpoiler = true;
        s.reverse = groundSpeed > 31;
      }
      if (groundSpeed < 0.4) {
        this.disengage();
        s.approach = s.autothrottle = s.reverse = false;
        s.brake = true;
      }
      return out;
    }

    // Configure for landing on the approach, and tidy up after a go-around.
    if (s.ap && approach) {
      const c = guide.config;
      if (c) {
        const flapLimit = jet ? { 8: 255, 15: 225, 20: 205, 30: 190 } : { 10: 110, 20: 95, 30: 85 };
        if (s.flapTarget < c.flaps) {
          const next = sp.flaps.find((f) => f > s.flapTarget);
          if (s.ias < (flapLimit[next] ?? 180) && Math.abs(s.flaps - s.flapTarget) < 0.5) s.flapTarget = next;
        }
        if (c.gear && jet) s.gearTarget = 1;
      } else if (guide.vertical === 'GA') {
        const goAround = jet ? 15 : 10;
        if (s.flapTarget > goAround) s.flapTarget = goAround;
        if (s.vs > 1.5 && jet) s.gearTarget = 0;
      }
    }

    // Speed target. Managed speed follows the phase of flight.
    const machCap = ((sp.machLimit - 0.03) * air.sound * Math.sqrt(air.density / 1.225)) / KT;
    if (s.autothrottle) {
      if (s.speedManaged || (approach && guide.config)) {
        let v;
        if (approach && guide.config) v = guide.config.speed ?? limits.approach + Math.min(8, finite(env.gust, 0) / 2);
        else if (approach && guide.vertical === 'GA') v = limits.approach + (jet ? 15 : 8);
        else if (s.flaps > 1) v = limits.min * 1.12;
        else if (jet) v = s.alt < 3048 ? 250 : 300;
        else v = approach ? 90 : 105;
        s.targetSpeed = Math.round(Math.min(machCap, Math.max(v, limits.min)));
      }
    }
    const targetSpeed = clamp(s.targetSpeed, limits.min, Math.min(sp.vne - 8, machCap));

    if (s.ap) {
      // Lateral: fly a ground track so wind does not push the aircraft off course.
      const heading = !guide;
      const error = headingError((guide ? guide.track : s.targetHdg) - (heading ? s.heading : s.track));
      const gain = (Math.max(speed, 20) * (jet ? 0.14 : 0.27)) / G;
      let limit = ias < limits.min ? 15 : 25;
      if (approach && guide.lateral === 'LOC') limit = wheels < 15 ? 5 : wheels < 60 ? 10 : limit;
      if (guide?.lateral === 'GA' && wheels < 60) limit = 8;
      out.roll = radians(clamp((guide?.bankFF || 0) + error * gain, -limit, limit));
      s.apLat = guide ? guide.lateral : 'HDG';

      // Vertical speed demand.
      const onGlide = approach && guide.vertical === 'G/S';
      let target, label;
      if (onGlide) {
        const closing = groundSpeed * Math.cos(radians(headingError(s.track - guide.course)));
        const nominal = closing * guide.slope;
        target = clamp(-nominal - guide.err * (jet ? 0.13 : 0.2), -nominal * 1.9 - 1, 1.5);
        label = 'G/S';
      } else {
        let alt = approach ? guide.alt : s.targetAlt * FT;
        label = 'ALT';
        if (guide && guide.ceiling != null && guide.ceiling < alt) alt = guide.ceiling;
        if (env.terrain != null && env.terrain > alt) alt = env.terrain;
        const gap = alt - s.alt;
        const up = jet ? (s.alt > 6500 ? 7.5 : 12.5) : 4;
        target = clamp(gap * (jet ? 0.06 : 0.11), jet ? -11.5 : -4, up);
        if (Math.abs(gap) > (jet ? 45 : 20)) label = gap > 0 ? 'CLB' : 'DES';
        if (approach && guide.vertical === 'GA') label = 'GA';
        // Give up climb rate before airspeed, and descent rate before overspeed.
        const margin = ias - limits.min - 2,
          reserve = clamp(margin / (margin < 0 ? 6 : Math.max(6, (targetSpeed - limits.min) * 0.6)), -1.5, 1);
        target = Math.min(target, up * reserve);
        const fast = clamp((Math.min(sp.vne - 5, machCap + 8) - ias) / 12, 0, 1);
        if (target < 0) target *= fast;
      }
      const rise = groundSpeed * (guide?.grade || 0),
        sink = Math.max(0.5, rise - s.vs);
      if (onGlide && s.gear > 0.95 && guide.along < 900 && wheels < sink * (jet ? 3.1 : 1.7)) this.flaring = true;
      if (!onGlide || wheels > (jet ? 40 : 15)) this.flaring = false;
      if (this.flaring) {
        label = 'FLARE';
        // Sink relative to the runway surface, which may slope.
        target = rise - clamp(wheels * (jet ? 0.12 : 0.22), jet ? 0.5 : 0.45, jet ? 1.6 : 0.9);
        if (wheels < (jet ? 7 : 2.5)) out.yaw = radians(clamp(headingError(guide.course - s.heading) * 0.5, -4, 4));
      }
      const rate = (this.flaring ? 3 : jet ? 1.1 : 1.6) * dt;
      this.vsCommand += clamp(target - this.vsCommand, -rate, rate);
      const correction = clamp((this.vsCommand - s.vs) * 0.2, -3, 3);
      out.pitch = trimmedAlpha + Math.atan2(this.vsCommand + correction, Math.max(15, speed)) + s.trim * radians(2);
      if (s.stall) out.pitch = Math.min(out.pitch, flightPathAngle + stallAngle - 4 * RAD);
      s.apVert = label;

      // Speedbrake for a descent that would otherwise run away.
      if (jet) {
        const tooFast = ias > targetSpeed + 14 && s.vs < -1.5 && s.throttle < 0.06 && wheels > 250;
        if (tooFast && !s.spoiler) s.spoiler = this.autoSpoiler = true;
        else if (this.autoSpoiler && (ias < targetSpeed + 4 || wheels < 220 || s.throttle > 0.15))
          s.spoiler = this.autoSpoiler = false;
      }
    }

    if (s.autothrottle) {
      const error = clamp(targetSpeed - ias, -60, 60);
      const demand = 0.52 + error * (jet ? 0.014 : 0.02) + this.autoThrottleIntegral + s.vs * (jet ? 0.013 : 0.06);
      // Integrate only while the throttle has travel left.
      if ((demand > 0 || error > 0) && (demand < 1 || error < 0))
        this.autoThrottleIntegral = clamp(this.autoThrottleIntegral + error * dt * (jet ? 0.0008 : 0.0016), -0.6, 0.6);
      out.throttle = clamp(demand, 0, 1);
      if (this.flaring) out.throttle = 0;
      else if (s.ap && s.apVert === 'GA' && ias < targetSpeed + 12) out.throttle = Math.max(out.throttle, 0.92);
    }
    return out;
  }

  // Aerodynamic moments for unassisted flight, as accelerations in each axis.
  moments(dt, { alpha, beta, stallAngle, speed, authority, pilotPitch, pilotRoll, pilotYaw }) {
    const s = this.s,
      sp = this.spec,
      jet = this.type === 'a380',
      w = this.angularVelocity;
    const power = authority ** 0.5,
      ratio = speed / (sp.vr * KT);
    // Pitch: the tail holds the angle of attack set by the trim wheel, so speed
    // settles where that angle carries the weight. Power lifts the nose.
    const held = clamp(
      this.trimAlpha + radians(s.trim * 7 + pilotPitch * (jet ? 7 : 8) * (1 + Math.abs(pilotPitch)) + (jet ? 0 : (s.throttle - 0.6) * 1.6)),
      radians(-16),
      stallAngle + radians(7),
    );
    const stiff = (jet ? 1.15 : 3.1) * Math.min(1.7, Math.max(0.25, ratio)),
      damping = jet ? 1.5 : 1.35;
    // Rate needed to follow the curving flight path, so damping resists only the rest.
    const follow = (G * (s.gLoad - Math.cos(s.pitch * RAD) * Math.cos(s.roll * RAD))) / Math.max(20, speed);
    w[1] += dt * (stiff * stiff * (held - alpha) - damping * stiff * (w[1] - clamp(follow, -0.6, 0.6)));
    w[1] += this.turbulence.pitch * radians(jet ? 2 : 14) * dt;
    // Roll: steady rate grows with airspeed; sideslip and yaw rate raise a wing.
    const grip = 1 - 0.7 * clamp((alpha - stallAngle + radians(2)) / radians(5), 0, 1);
    const rollTarget = pilotRoll * radians(sp.rollRate) * clamp(ratio * 0.5, 0.15, 1.2) * grip;
    const rollDamping = (jet ? 1.5 : 5.2) * Math.max(0.3, ratio) * grip;
    w[0] += dt * (rollDamping * (rollTarget - w[0]) - beta * (jet ? 0.9 : 2.3) * power + w[2] * 0.55);
    w[0] += this.turbulence.roll * radians(jet ? 6 : 46) * dt;
    if (!jet) w[0] -= s.throttle * 0.035 * dt * Math.max(0.2, 2 - ratio);
    // Yaw: the fin weathercocks into the airflow. Down-going aileron drags its
    // wing back, and the propeller pulls left at high power and low speed.
    const fin = (jet ? 0.75 : 2.5) * Math.min(1.5, Math.max(0.3, ratio));
    const adverse = -pilotRoll * (jet ? 0.012 : 0.16) * power,
      swing = jet ? 0 : -s.throttle * 0.05 * clamp(1.9 - ratio, 0, 1.2);
    w[2] += dt * (fin * fin * beta + pilotYaw * fin * fin * radians(jet ? 11 : 17) + adverse + swing);
    w[2] -= dt * fin * 1.1 * (w[2] - ((G * Math.sin(s.roll * RAD)) / Math.max(20, speed)) * Math.cos(s.pitch * RAD));
    for (let i = 0; i < 3; i++) w[i] = clamp(w[i], -2.6, 2.6);
    s.elevator = clamp(pilotPitch + s.trim * 0.15, -1, 1);
    s.aileron = pilotRoll;
    s.rudder = pilotYaw;
  }

  step(dt, controls = {}, env = {}) {
    if (!Number.isFinite(dt) || dt <= 0) return this.s;
    // Fixed substeps also keep external callers using a longer interval stable.
    const elapsed = Math.min(dt, 0.25);
    const count = Math.max(1, Math.ceil(elapsed / (1 / 120)));
    for (let i = 0; i < count; i++) this.substep(elapsed / count, controls, env);
    return this.s;
  }

  substep(dt, controls, env) {
    const s = this.s;
    const sp = this.spec;
    const jet = this.type === 'a380';
    const ground = finite(env.ground, this.lastGround);
    this.lastGround = ground;
    this.time += dt;
    if (s.crashed) return;
    const assist = controls.assist !== false;
    const pilotPitch = clamp(finite(controls.pitch, 0), -1, 1);
    const pilotRoll = clamp(finite(controls.roll, 0), -1, 1);
    const pilotYaw = clamp(finite(controls.yaw, 0), -1, 1);
    const autoBrake =
      jet && s.grounded && s.autobrake && s.lastLandingVs != null && s.throttle < 0.18 && s.groundSpeed > 8;
    let wheelBrake = s.brake ? 1 : Math.max(autoBrake ? 0.64 : 0, clamp(finite(controls.brake, 0), 0, 1));
    const air = atmosphere(s.alt, env.temp, env.pressure, env.actualTemp);
    s.density = air.density;
    s.pressure = air.pressure;
    s.outsideTemp = air.temperature;
    // A wind gust changes air-relative velocity rather than the earth velocity.
    const height = s.alt - ground - sp.cgHeight;
    const rough = clamp(finite(env.turbulence, 0), 0, 1);
    this.turbulence.update(rough, length(this.velocity), height, dt);
    const wind = windVector(env, this.turbulence, height);
    if (!s.grounded) wind[2] += this.turbulence.chop * (jet ? 0.5 : 1.1);
    this.lastWind = wind;
    const airVelocity = this.velocity.map((component, index) => component - wind[index]);
    const bodyAir = inverseRotate(this.rotation, airVelocity);
    const speed = Math.max(0.001, length(bodyAir));
    const ias = (speed / KT) * Math.sqrt(air.density / 1.225);
    const alpha = s.grounded && bodyAir[0] < 2 ? 0 : Math.atan2(bodyAir[2], bodyAir[0]);
    const beta = Math.atan2(bodyAir[1], Math.max(0.01, Math.hypot(bodyAir[0], bodyAir[2])));
    const qbar = 0.5 * air.density * speed * speed;
    s.tas = speed / KT;
    s.mach = speed / air.sound;
    if (!s.failures.pitot) s.ias = ias;
    s.aoa = degrees(alpha);
    s.slip = degrees(beta);
    const ice = Math.max(clamp(finite(env.icing, 0), 0, 1), s.failures.icing ? 1 : 0);
    s.ice = clamp(
      s.ice + dt * (ice * 0.008 - (ice === 0 ? 0.003 : 0) - (jet && s.antiIce && s.electrical ? 0.016 : 0)),
      0,
      1,
    );
    const flap = clamp(s.flaps, 0, sp.flaps[sp.flaps.length - 1]);
    const flapRatio = flap / sp.flaps[sp.flaps.length - 1];
    const cl0 = sp.cl0 + sp.flapCl * flap;
    const liftSlope = sp.liftSlope * (1 - 0.2 * s.ice) * (1 - 0.25 * s.damage);
    const clMax = (sp.maxCl + flapRatio * (jet ? 0.94 : 0.65)) * (1 - 0.38 * s.ice);
    const stallAngle = (clMax - cl0) / liftSlope;
    const bankLift = Math.max(0.35, Math.cos(s.roll * RAD));
    // Speedbrakes travel over about a second. In flight they open part way and
    // the pitch law allows for the lift they spoil.
    this.spoilerTravel = move(this.spoilerTravel, s.spoiler ? 1 : 0, dt * 0.9);
    const spoiledLift = 1 - (s.grounded ? 0.44 : 0.14) * this.spoilerTravel;
    const requiredCl = (s.mass * G) / (Math.max(1, qbar * sp.wingArea) * bankLift * spoiledLift);
    const trimmedAlpha = clamp((requiredCl - cl0) / liftSlope, radians(-6), stallAngle - radians(1.5));

    const rollout = s.grounded && s.approach && env.guide?.lateral === 'ROLL';
    if (
      s.ap &&
      ((s.grounded && !rollout) ||
        Math.abs(pilotPitch) > 0.6 ||
        Math.abs(pilotRoll) > 0.6 ||
        (rollout && (Math.abs(pilotYaw) > 0.6 || finite(controls.brake, 0) > 0.5)))
    ) {
      this.disengage();
      if (s.grounded) s.approach = s.autothrottle = false;
    }
    const flightPathAngle = Math.atan2(
      -this.velocity[2],
      Math.max(1, Math.hypot(this.velocity[0], this.velocity[1])),
    );
    if (Math.hypot(this.velocity[0], this.velocity[1]) > 3)
      s.track = wrap(degrees(Math.atan2(this.velocity[1], this.velocity[0])));
    else s.track = s.heading;
    const automatic = this.powered && (s.ap || (s.autothrottle && !s.grounded));
    const auto = automatic
      ? this.autopilot(dt, env, { ias, speed, air, ground, trimmedAlpha, stallAngle, flightPathAngle })
      : null;
    if (auto?.throttle == null) this.autoThrottleIntegral = s.throttle - 0.52;
    const throttleDemand = auto?.throttle ?? clamp(finite(controls.throttle, s.throttleTarget), 0, 1);
    wheelBrake = Math.max(wheelBrake, auto?.brake || 0);
    s.brakeInput = wheelBrake;
    s.throttleTarget = throttleDemand;
    s.throttle = lerp(s.throttle, throttleDemand, dt, jet ? 0.35 : 0.18);
    if (!s.grounded) s.reverse = false;
    this.updateSystems(dt);

    const actualPitch = radians(s.pitch);
    const actualRoll = radians(s.roll);
    let pitchDemand = auto?.pitch;
    let rollDemand = auto?.roll;
    let yawDemand;
    const autoPitch = pitchDemand != null && !s.grounded;
    const autoRoll = rollDemand != null && !s.grounded;
    const authority = clamp(qbar / (0.5 * 1.225 * Math.pow(sp.vr * KT, 2)), 0.04, 1.6);
    const hydraulics = (jet ? 0.12 + 0.88 * s.hydraulicPressure : 1) * (1 - 0.65 * s.damage);
    if (!autoPitch) {
      if (s.grounded) {
        const rotationAuthority = clamp((ias / sp.vr - 0.6) / 0.34, 0, 1);
        pitchDemand = Math.max(0, pilotPitch + s.trim * 0.25) * radians(jet ? 12.8 : 14.5) * rotationAuthority;
      } else if (assist) {
        pitchDemand = trimmedAlpha + radians(pilotPitch * (jet ? 17 : 18) + s.trim * 6);
        // Let go in a stall and the assistance lowers the nose to the airflow.
        if (pilotPitch < 0.3 && (s.stall || this.recovering)) {
          this.recovering = alpha > stallAngle - radians(5) || ias < sp.stall * 1.08;
          pitchDemand = Math.min(pitchDemand, flightPathAngle + stallAngle - radians(6));
        } else this.recovering = false;
      } else {
        const pilotAlpha = clamp(
          trimmedAlpha + radians(pilotPitch * 14 + s.trim * 8),
          radians(-22),
          radians(32),
        );
        pitchDemand = flightPathAngle + pilotAlpha;
      }
    }
    if (!autoRoll) rollDemand = assist || s.grounded ? radians(pilotRoll * (jet ? 42 : 55)) : null;
    const turnRate = (G * Math.tan(clamp(actualRoll, radians(-70), radians(70)))) / Math.max(15, speed);
    yawDemand = clamp(
      auto?.yaw ?? turnRate + pilotYaw * radians(sp.yawRate) + beta * 1.4,
      -radians(sp.yawRate),
      radians(sp.yawRate),
    );
    let pitchRate = clamp(
      (pitchDemand - actualPitch) * (jet ? 1.25 : 2.4),
      -radians(sp.pitchRate),
      radians(sp.pitchRate),
    );
    let rollRate =
      rollDemand === null
        ? pilotRoll * radians(sp.rollRate)
        : clamp((rollDemand - actualRoll) * (jet ? 1.6 : 2.8), -radians(sp.rollRate), radians(sp.rollRate));
    pitchRate = pitchRate * hydraulics + this.turbulence.pitch * radians(jet ? 0.7 : 2.4);
    rollRate = rollRate * hydraulics + this.turbulence.roll * radians(jet ? 1.6 : 6.5);
    s.elevator = clamp(pitchRate / radians(sp.pitchRate), -1, 1);
    s.aileron = clamp(rollRate / radians(sp.rollRate), -1, 1);
    s.rudder = clamp(yawDemand / radians(sp.yawRate), -1, 1);
    const response = jet ? 0.65 : 0.19;
    const pitchAngular = pitchRate * Math.min(1, authority);
    const yawAngular = yawDemand * Math.min(1, authority) * hydraulics;
    // Hand flying without assistance: the stick moves surfaces, and the aircraft
    // answers through its own stability instead of a target attitude.
    const direct = !assist && !s.grounded && !autoPitch && !autoRoll;
    if (!direct) this.trimAlpha = lerp(this.trimAlpha, trimmedAlpha, dt, 2.5);
    const p = rollRate - yawAngular * Math.sin(actualPitch);
    const q = pitchAngular * Math.cos(actualRoll) + yawAngular * Math.sin(actualRoll) * Math.cos(actualPitch);
    const r = -pitchAngular * Math.sin(actualRoll) + yawAngular * Math.cos(actualRoll) * Math.cos(actualPitch);
    if (direct) {
      this.moments(dt, { alpha, beta, stallAngle, speed, authority: authority * hydraulics, pilotPitch, pilotRoll, pilotYaw });
    } else {
      this.angularVelocity[0] = lerp(this.angularVelocity[0], p, dt, response);
      this.angularVelocity[1] = lerp(this.angularVelocity[1], q, dt, response);
      this.angularVelocity[2] = lerp(this.angularVelocity[2], r, dt, response);
    }
    // Past the critical angle one wing lets go first and the roll feeds itself;
    // separated flow shakes the airframe.
    const separated = s.grounded ? 0 : clamp((alpha - stallAngle) / radians(6), 0, 1);
    if (separated > 0) {
      this.wingDrop ||= Math.abs(beta) > radians(0.6) ? -Math.sign(beta) : this.turbulence.noise() < 0.25 ? -1 : 1;
      this.angularVelocity[0] += this.wingDrop * separated * radians(jet ? 9 : 62) * dt;
      this.angularVelocity[2] += this.wingDrop * separated * radians(jet ? 2 : 15) * dt;
      this.angularVelocity[0] += this.turbulence.noise() * separated * radians(jet ? 0.5 : 1.5);
      this.angularVelocity[1] -= separated * radians(jet ? 5 : 22) * dt;
    } else if (alpha < stallAngle - radians(2)) this.wingDrop = 0;
    s.buffet = clamp((alpha - stallAngle + radians(2.5)) / radians(5), 0, 1) * (s.grounded ? 0 : 1);
    s.stallMargin = degrees(stallAngle - alpha);
    if (s.grounded) {
      const steeringSpeed = Math.hypot(this.velocity[0], this.velocity[1]) / KT;
      const steering = auto?.steer || pilotYaw || pilotRoll * 0.35;
      // Slipstream and torque swing a propeller aircraft left under power.
      const swing = jet || assist || auto ? 0 : -s.throttle * 1.3 * clamp(steeringSpeed / 8, 0, 1) * clamp(1.6 - steeringSpeed / 60, 0.3, 1);
      const steerRate = swing + clamp(
        (steering * (jet ? 20 : 45) * Math.min(1, steeringSpeed / 3)) / (1 + steeringSpeed / (jet ? 24 : 16)),
        -45,
        45,
      );
      this.angularVelocity[0] = 0;
      this.angularVelocity[2] = radians(steerRate);
      const newPitch = clamp(s.pitch + degrees(this.angularVelocity[1] * dt), 0, jet ? 12.8 : 14.5);
      this.rotation = fromEuler(s.heading + steerRate * dt, newPitch, 0);
    } else {
      this.rotation = integrateRotation(this.rotation, this.angularVelocity, dt);
    }

    // Lift is normal to relative airflow in the body's longitudinal plane.
    // Beyond the critical angle, separation reduces lift and adds drag.
    const cleanCl = cl0 + alpha * liftSlope;
    const excess = Math.max(0, alpha - stallAngle);
    let cl = excess > 0 ? clMax * Math.max(0.22, Math.cos(excess * 2.4)) : Math.max(-1.15, cleanCl);
    cl *= spoiledLift;
    if (bodyAir[0] < 0) cl *= 0.25;
    const groundEffect = 1 - 0.32 * clamp(1 - (s.alt - ground - sp.cgHeight) / (jet ? 36 : 5), 0, 1);
    let cd =
      sp.cd0 +
      sp.induced * cl * cl * groundEffect +
      sp.flapDrag * flapRatio * flapRatio +
      sp.gearDrag * s.gear +
      sp.spoilerDrag * this.spoilerTravel * (s.grounded ? 1 : 0.6) +
      s.ice * 0.07 +
      s.damage * 0.055 +
      excess * 0.65 +
      beta * beta * 0.18;
    if (jet && s.mach > 0.78) cd += Math.pow(s.mach - 0.78, 2) * 0.75;
    const lift = qbar * sp.wingArea * cl;
    const drag = qbar * sp.wingArea * cd;
    let thrust = 0;
    let differential = 0;
    for (let index = 0; index < sp.engineCount; index++) {
      const spool = s.engines[index];
      const availableThrust = jet
        ? sp.thrust * Math.pow(air.density / 1.225, 0.72) * (1 - Math.min(0.36, s.mach * 0.35))
        : Math.min(sp.thrust, (118000 * 0.78) / Math.max(12, speed)) *
          Math.pow(air.density / 1.225, 0.82) *
          clamp(s.mixture, 0, 1);
      const engineThrust = availableThrust * Math.pow(spool, jet ? 1.9 : 1.55);
      thrust += engineThrust;
      differential += engineThrust * (index - (sp.engineCount - 1) / 2);
    }
    if (s.reverse && s.grounded) thrust *= -0.38;
    if (!s.grounded && jet) this.angularVelocity[2] -= clamp(differential / (s.mass * 70), -0.015, 0.015) * dt;
    const relativeSpeed = Math.max(1, speed);
    const sideForce = -qbar * sp.wingArea * (0.58 * beta - 0.065 * s.rudder);
    const forceBody = [
      thrust + lift * Math.sin(alpha) - (drag * bodyAir[0]) / relativeSpeed,
      sideForce - (drag * bodyAir[1]) / relativeSpeed,
      -lift * Math.cos(alpha) - (drag * bodyAir[2]) / relativeSpeed,
    ];
    const force = rotate(this.rotation, forceBody);
    const acceleration = [force[0] / s.mass, force[1] / s.mass, G + force[2] / s.mass];
    s.gLoad = s.grounded ? 1 : clamp(-forceBody[2] / (s.mass * G), -3, 8);
    s.stall =
      !s.grounded &&
      (alpha > stallAngle + radians(0.5) || ias < sp.stall * Math.sqrt(s.mass / sp.maxMass) * 0.85);
    s.overspeed = ias > sp.vne || s.mach > sp.machLimit;
    const positiveLimit = jet ? 2.5 : 3.8;
    const negativeLimit = jet ? 1 : 1.52;
    const loadRatio = Math.max(s.gLoad / positiveLimit, -s.gLoad / negativeLimit);
    const speedRatio = Math.max(ias / sp.vne, s.mach / sp.machLimit);
    const stress = Math.max(loadRatio, speedRatio);
    this.overloadTime =
      !s.grounded && stress > 1.025 ? this.overloadTime + dt : Math.max(0, this.overloadTime - dt * 2);
    if (this.overloadTime > 1.5 && stress > 1.025)
      s.damage = clamp(s.damage + dt * (0.012 + (stress - 1) * 0.1), 0, 1);
    if (s.damage > 0.5 && s.ap) this.disengage();
    const suspensionTravel = jet ? 0.55 : 0.18;
    Object.assign(s, toEuler(this.rotation));
    if (s.grounded) {
      const angle = radians(s.heading);
      const forward = [Math.cos(angle), Math.sin(angle)];
      const groundForwardSpeed = Math.max(0, this.velocity[0] * forward[0] + this.velocity[1] * forward[1]);
      const alongAcceleration = acceleration[0] * forward[0] + acceleration[1] * forward[1];
      const normal = Math.max(0, acceleration[2]);
      const grip = 1 - clamp(finite(env.wetness,0),0,1) * (.2 + .24 * finite(env.surfaceSnow,0));
      const rollingResistance = normal * (0.014 + wheelBrake * sp.maxBrake * grip);
      const speedAfter = Math.max(0, groundForwardSpeed + (alongAcceleration - rollingResistance) * dt);
      this.velocity = [forward[0] * speedAfter, forward[1] * speedAfter, 0];
      s.suspension = lerp(s.suspension, 0, dt, jet ? 0.45 : 0.25);
      s.suspensionCompression = s.suspension * suspensionTravel;
      s.alt = ground + sp.cgHeight - s.suspensionCompression;
      if (!rollout && acceleration[2] < -0.22 && ias >= sp.vr * 0.81 && s.pitch > 3 && wheelBrake < 0.8) {
        s.grounded = false;
        s.brake = false;
        s.suspension = s.suspensionCompression = 0;
        s.alt = ground + sp.cgHeight;
        this.velocity[2] = -0.5;
      }
    } else {
      this.velocity = this.velocity.map((component, index) => component + acceleration[index] * dt);
      s.alt -= this.velocity[2] * dt;
      const clearance = sp.cgHeight * (jet ? 0.65 + 0.35 * s.gear : 1);
      if (s.alt <= ground + clearance) {
        const impact = this.velocity[2];
        const course = wrap(degrees(Math.atan2(this.velocity[1], this.velocity[0])));
        const crab = Math.abs(headingError(course - s.heading));
        const hardLanding =
          impact > sp.landingVs ||
          s.gear < 0.95 ||
          Math.abs(s.roll) > (jet ? 11 : 20) ||
          s.pitch < -5 ||
          s.pitch > (jet ? 14 : 19) ||
          crab > 32;
        s.grounded = true;
        s.suspension = clamp(impact / sp.landingVs, 0, 1);
        s.suspensionCompression = s.suspension * suspensionTravel;
        s.alt = ground + sp.cgHeight - s.suspensionCompression;
        s.lastLandingVs = impact;
        s.crashed = hardLanding;
        // An automatic landing carries on into the rollout.
        if (hardLanding || !s.ap || !s.approach) {
          if (s.ap) this.disengage();
          s.approach = s.autothrottle = false;
        }
        this.flaring = false;
        this.velocity[2] = 0;
        this.rotation = fromEuler(s.heading, Math.max(0, Math.min(s.pitch, 8)), 0);
        this.angularVelocity = [0, 0, 0];
        if (hardLanding) {
          this.velocity = [0, 0, 0];
          s.warning = s.gear < 0.95 ? 'GEAR UP IMPACT' : 'HARD LANDING / TERRAIN IMPACT';
        }
      }
    }
    s.lat += degrees((this.velocity[0] * dt) / EARTH_RADIUS);
    if (Math.abs(s.lat) >= 90) {
      s.lat = Math.sign(s.lat) * (180 - Math.abs(s.lat));
      s.lon += 180;
      this.velocity[0] *= -1;
      this.velocity[1] *= -1;
      s.heading = wrap(s.heading + 180);
      this.rotation = fromEuler(s.heading, s.pitch, s.roll);
    }
    s.lon = headingError(
      s.lon + degrees((this.velocity[1] * dt) / (EARTH_RADIUS * Math.max(1e-8, Math.cos(s.lat * RAD)))),
    );
    s.vs = -this.velocity[2];
    s.groundSpeed = Math.hypot(this.velocity[0], this.velocity[1]) / KT;
    s.onGroundSpeed = s.grounded ? s.groundSpeed : 0;
    s.headingRate = degrees(this.angularVelocity[2]);
    s.mode = s.ap ? s.apLat + (s.apVert && s.apVert !== s.apLat ? ' · ' + s.apVert : '') : assist ? 'ASSIST' : 'MANUAL';
    if (!s.crashed) {
      if (s.failures.electrical) s.warning = 'ELECTRICAL FAILURE';
      else if (s.failures.hydraulic && jet) s.warning = 'HYDRAULIC FAILURE';
      else if (jet && s.failures.green && s.failures.yellow) s.warning = 'BOTH HYDRAULIC CIRCUITS FAILURE';
      else if (jet && s.failures.green) s.warning = 'GREEN HYDRAULIC FAILURE';
      else if (jet && s.failures.yellow) s.warning = 'YELLOW HYDRAULIC FAILURE';
      else if (s.failures.pitot) s.warning = 'PITOT FAILURE';
      else if (jet && s.cabinAltitude > 10000) s.warning = 'CABIN ALTITUDE';
      else if (jet && s.failures.pressurisation) s.warning = 'PRESSURISATION FAILURE';
      else if (s.stall) s.warning = 'STALL';
      else if (s.damage > 0.025) s.warning = 'AIRFRAME LOAD DAMAGE';
      else if (s.overspeed) s.warning = 'OVERSPEED';
      else if (Object.keys(s.failures).some((key) => s.failures[key] && key.startsWith('engineFire')))
        s.warning = 'ENGINE FIRE';
      else if (Object.keys(s.failures).some((key) => s.failures[key] && key.startsWith('engine')))
        s.warning = 'ENGINE FAILURE';
      else if (s.fuel < sp.maxFuel * 0.035) s.warning = 'LOW FUEL';
      else if (!s.grounded && s.gear < 0.95 && s.alt - ground < 90 && s.vs < -0.5) s.warning = 'LANDING GEAR';
      else if (s.ice > 0.35) s.warning = 'AIRFRAME ICING';
      else s.warning = '';
    }
  }
}
