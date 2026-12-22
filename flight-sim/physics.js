// Flight dynamics use SI units internally and a local north/east/down reference
// frame. Public panel speeds are knots, angles are degrees, and altitude is MSL.
import { Structure } from './structure.js';
import { Hull, toWorld, toNed } from './collision.js';
import { STRIDE } from './geo/solids.js';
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

// Metres of each A380 engine from the centreline.
const ENGINE_ARMS = [-25.7, -14.85, 14.85, 25.7];
// Yawing moments over dynamic pressure, wing area and span: per radian of
// sideslip, and of a full rudder. The Cessna's balance at about 15 degrees of
// sideslip, which is its demonstrated 15 kt crosswind at landing speed.
const RUDDER = { a380: { span: 79.8, slip: 0.15, power: 0.052 }, c172: { span: 11, slip: 0.066, power: 0.0185 } };
// On the ground: main wheels behind the centre of gravity and nosewheel ahead of
// it, the share of weight on the nosewheel, half the track, the height at which the
// wind pushes, and the rolling moment from sideslip.
const WHEELS = {
  a380: { main: 1.9, nose: 29, share: 0.07, track: 6.2, push: 5, lift: 0.1 },
  c172: { main: 0.28, nose: 1.37, share: 0.17, track: 1.27, push: 1.7, lift: 0.09 },
};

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

// Steady wind. Surface wind is reported at 10 m; below that friction slows it
// along the usual logarithmic curve (3 cm roughness, as for mown grass). The
// weather gives the wind further up. height: of the wing above the ground.
function windVector(env, gust, height, shelter = 0) {
  const layer = height >= 10 ? 1 : Math.log(Math.max(0.5, height) / 0.03) / Math.log(10 / 0.03);
  const direction = radians(finite(env.wind, 0));
  const speed = Math.max(0, finite(env.windSpeed, 0) + finite(env.gust, 0) * gust.surge) * layer * (1 - 0.6 * shelter) * KT;
  return [
    -speed * Math.cos(direction) + gust.n + finite(env.flowNorth,0),
    -speed * Math.sin(direction) + gust.e + finite(env.flowEast,0),
    gust.d - finite(env.updraft,0),
  ];
}

// Turbulence as filtered noise with the strengths and length scales of the Dryden
// model (MIL-F-8785C). Near the ground the wind itself makes it rough: the
// vertical gusts are a tenth of the wind at 6 m, the level ones stronger. Higher up
// it comes from the weather: about 1.5 m/s is light, 3 moderate and 6 severe.
// The generator is seeded, so a flight can be repeated exactly.
class Turbulence {
  constructor(span, seed = 20251) {
    this.span = span;
    this.seed = seed >>> 0;
    this.n = this.e = this.d = this.chop = this.roll = this.pitch = this.surge = 0;
    this.sigma = 0; // vertical, m/s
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
  // strength: 0 to 1 from the weather. wind: surface wind, m/s.
  update(strength, speed, height, dt, wind = 0) {
    const h = clamp(height, 3, 305),
      level = (0.177 + 0.0027 * h) ** -0.4,
      high = clamp((height - 305) / 305, 0, 1);
    const weather = 6.5 * strength ** 1.15,
      // The weather's own turbulence fades towards the ground, which stops it.
      low = weather * (0.3 + 0.7 * clamp(h / 250, 0, 1)),
      w = Math.hypot(0.1 * wind * (1 - high), low + (weather - low) * high),
      across = w * (level + (1 - level) * high),
      long = h * level ** 3 * (1 - high) + 533 * high,
      tall = h * (1 - high) + 533 * high;
    this.sigma = w;
    this.filter('n', across, long, speed, dt);
    this.filter('e', across, long, speed, dt);
    this.filter('d', w * 0.95, Math.max(12, tall), speed, dt);
    this.filter('chop', w * 0.3, 34, speed, dt);
    this.filter('roll', w / 2.5, 26 + this.span * 1.6, speed, dt);
    this.filter('pitch', w / 2.5, 30 + this.span, speed, dt);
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
      wreck: false, // out of control after a collision, until it comes to rest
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
      fire: [0, 0, 0, 0], // how far each engine fire has taken hold
      skid: 0, // sideways speed of sliding tyres, m/s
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
    // opts.seed makes a flight unlike others: its gusts, and where its metal is weakest.
    const seed = finite(opts.seed, 0);
    this.turbulence = new Turbulence(this.type === 'a380' ? 79.8 : 11, 20251 + seed);
    this.trimAlpha = pitch * RAD;
    this.wingDrop = 0;
    this.startRequested = new Set();
    this.autoThrottleIntegral = 0;
    this.selected = {}; // targets dialled in by the pilot before engaging
    this.vsCommand = 0;
    this.flaring = false;
    this.autoSpoiler = false;
    this.spoilerTravel = 0;
    this.shelter = 0;
    this.hull = new Hull(this.type);
    this.structure = new Structure(this.type, this.s, 4711 + seed);
    this.wreckTime = this.restTime = 0;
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
    if (!this.powered || s.grounded || s.wreck || s.failures.pitot) return false;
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
        this.mend();
        if (s.wreck && !s.crashed) break;
        s.crashed = s.wreck = false;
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
    s.mass = Math.max(sp.emptyMass * 0.3, sp.emptyMass + this.payload + s.fuel - this.structure.effects.mass);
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
      damping = jet ? 1.5 : 1.35,
      { tail, fin: finLeft } = this.structure.effects;
    // Rate needed to follow the curving flight path, so damping resists only the rest.
    const follow = (G * (s.gLoad - Math.cos(s.pitch * RAD) * Math.cos(s.roll * RAD))) / Math.max(20, speed);
    // Without a tail the wing and body alone are unstable, and little damps them.
    w[1] += dt * (stiff * stiff * (tail * (held - alpha) + (1 - tail) * 0.3 * clamp(alpha - radians(1), -0.5, 0.5)) - damping * stiff * (0.12 + 0.88 * tail) * (w[1] - clamp(follow, -0.6, 0.6)));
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
    // The body alone is unstable in yaw; the fin overcomes that.
    w[2] += dt * (fin * fin * beta * (1.3 * finLeft - 0.3) + pilotYaw * fin * fin * radians(jet ? 11 : 17) + adverse + swing);
    w[2] -= dt * fin * 1.1 * (0.1 + 0.9 * finLeft) * (w[2] - ((G * Math.sin(s.roll * RAD)) / Math.max(20, speed)) * Math.cos(s.pitch * RAD));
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
    const before = this.velocity;
    for (let i = 0; i < count; i++) this.substep(elapsed / count, controls, env);
    this.feel(before, elapsed);
    return this.s;
  }

  // What loose things on board respond to, in the aircraft's own axes (ahead, right,
  // down): the air streaming over it in m/s, and the push of gravity and of its own
  // motion together in m/s2. Water on the glass runs by these.
  feel(before, dt) {
    const wind = this.lastWind,
      sense = (this.s.sense ??= { air: [0, 0, 0], felt: [0, 0, G], wind: [0, 0], height: 0, slowest: 0 });
    sense.air = inverseRotate(this.rotation, this.velocity.map((v, i) => wind[i] - v));
    // A hard touchdown is one step long: spread over a tenth of a second it is still a jolt.
    const push = this.velocity.map((v, i) => (i === 2 ? G : 0) - clamp((v - before[i]) / dt, -40, 40)),
      body = inverseRotate(this.rotation, push),
      k = 1 - Math.exp(-dt / 0.1);
    for (let i = 0; i < 3; i++) sense.felt[i] += (body[i] - sense.felt[i]) * k;
    sense.wind = [wind[0], wind[1]];
    sense.height = Math.max(0, this.s.alt - this.lastGround - this.spec.cgHeight);
    sense.slowest = this.speeds().min;
  }

  substep(dt, controls, env) {
    const s = this.s;
    const sp = this.spec;
    const jet = this.type === 'a380';
    const ground = finite(env.ground, this.lastGround);
    this.lastGround = ground;
    this.time += dt;
    if (s.crashed) return;
    if (s.wreck) return this.tumble(dt, env);
    // Where this step starts, to tell what it runs into.
    const near = env.near,
      start = near && this.pose(near);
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
    // Gusts usually top the mean wind by six tenths; a report of more means rougher air.
    const mean = Math.max(0, finite(env.surfaceSpeed, finite(env.windSpeed, 0))),
      surface = Math.max(mean, (mean + finite(env.gust, 0)) / 1.6) * KT;
    this.lee(env, dt);
    this.turbulence.update(rough, Math.max(s.tas * KT, length(this.velocity)), height, dt, surface * (1 + 1.6 * this.shelter));
    const wind = windVector(env, this.turbulence, height + (jet ? 7 : 2), this.shelter);
    if (!s.grounded) wind[2] += this.turbulence.chop;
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
    // What is left of the airframe decides how it flies.
    const form = this.structure.effects;
    const area = (sp.wingArea * (form.left + form.right)) / 2;
    const flapShare = (form.flaps[0] + form.flaps[1]) / 2;
    const cl0 = sp.cl0 + sp.flapCl * flap * flapShare;
    const liftSlope = sp.liftSlope * (1 - 0.2 * s.ice);
    const clMax = (sp.maxCl + flapRatio * flapShare * (jet ? 0.94 : 0.65)) * (1 - 0.38 * s.ice);
    const stallAngle = (clMax - cl0) / liftSlope;
    const bankLift = Math.max(0.35, Math.cos(s.roll * RAD));
    // Speedbrakes travel over about a second. In flight they open part way and
    // the pitch law allows for the lift they spoil.
    this.spoilerTravel = move(this.spoilerTravel, s.spoiler ? 1 : 0, dt * 0.9);
    const spoiledLift = 1 - (s.grounded ? 0.44 : 0.14) * this.spoilerTravel;
    const requiredCl = (s.mass * G) / (Math.max(1, qbar * area) * bankLift * spoiledLift);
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
    const hydraulics = (jet ? 0.12 + 0.88 * s.hydraulicPressure : 1) * form.hydraulics;
    if (!autoPitch) pitchDemand = this.pitchFor(pilotPitch, assist, { alpha, ias, trimmedAlpha, stallAngle, flightPathAngle });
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
    // What remains of the surfaces is worth less the slower it flies.
    const bite = s.lost.length ? Math.min(1, 1.1 * Math.sqrt(authority)) : 1;
    pitchRate = pitchRate * hydraulics * form.pitch * bite + this.turbulence.pitch * radians(jet ? 0.7 : 2.4);
    rollRate = rollRate * hydraulics * form.roll * bite + this.turbulence.roll * radians(jet ? 1.6 : 6.5);
    s.elevator = clamp(pitchRate / radians(sp.pitchRate), -1, 1);
    s.aileron = clamp(rollRate / radians(sp.rollRate), -1, 1);
    s.rudder = clamp(yawDemand / radians(sp.yawRate), -1, 1);
    const response = jet ? 0.65 : 0.19;
    const pitchAngular = pitchRate * Math.min(1, authority);
    const yawAngular = yawDemand * Math.min(1, authority) * hydraulics * form.yaw;
    // Hand flying without assistance: the stick moves surfaces, and the aircraft
    // answers through its own stability instead of a target attitude.
    // With most of the tail or fin gone no assistance can help either.
    const direct = !s.grounded && ((!assist && !autoPitch && !autoRoll) || form.tail < 0.4 || form.fin < 0.4);
    if (!direct) this.trimAlpha = lerp(this.trimAlpha, trimmedAlpha, dt, 2.5);
    const p = rollRate - yawAngular * Math.sin(actualPitch);
    const q = pitchAngular * Math.cos(actualRoll) + yawAngular * Math.sin(actualRoll) * Math.cos(actualPitch);
    const r = -pitchAngular * Math.sin(actualRoll) + yawAngular * Math.cos(actualRoll) * Math.cos(actualPitch);
    if (direct) {
      this.moments(dt, { alpha, beta, stallAngle, speed, authority: authority * hydraulics, pilotPitch: pilotPitch * form.pitch, pilotRoll: pilotRoll * form.roll, pilotYaw: pilotYaw * form.yaw });
    } else {
      this.angularVelocity[0] = lerp(this.angularVelocity[0], p, dt, response);
      this.angularVelocity[1] = lerp(this.angularVelocity[1], q, dt, response);
      // On the ground the tyres decide where it points.
      if (!s.grounded) this.angularVelocity[2] = lerp(this.angularVelocity[2], r, dt, response);
    }
    if (s.lost.length && !s.grounded) this.unbalance(dt, form, { authority, flap, cl0 });
    this.separate(dt, alpha, beta, stallAngle);
    let steerRate = 0;
    if (s.grounded) {
      const steeringSpeed = Math.hypot(this.velocity[0], this.velocity[1]) / KT;
      const steering = auto?.steer || pilotYaw || pilotRoll * 0.35;
      // Slipstream and torque swing a propeller aircraft left under power.
      const swing = jet || assist || auto ? 0 : -s.throttle * 1.3 * clamp(steeringSpeed / 8, 0, 1) * clamp(1.6 - steeringSpeed / 60, 0.3, 1);
      steerRate = swing + clamp(
        (steering * (jet ? 20 : 45) * Math.min(1, steeringSpeed / 3)) / (1 + steeringSpeed / (jet ? 24 : 16)),
        -45,
        45,
      );
      this.angularVelocity[0] = 0;
      const newPitch = clamp(s.pitch + degrees(this.angularVelocity[1] * dt), 0, jet ? 12.8 : 14.5);
      this.rotation = fromEuler(s.heading + degrees(this.angularVelocity[2] * dt), newPitch, 0);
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
      s.dents.length * 0.0012 +
      form.drag +
      excess * 0.65 +
      beta * beta * 0.18;
    if (jet && s.mach > 0.78) cd += Math.pow(s.mach - 0.78, 2) * 0.75;
    const lift = qbar * area * cl;
    const drag = qbar * sp.wingArea * cd;
    this.lastLift = lift;
    this.lastDrag = drag;
    const { thrust, differential } = this.engineForce(air, speed);
    const yawInertia = s.mass * this.structure.frame.inertia[2] ** 2,
      // What the rudder can do about it: full travel, with the fin that is left.
      rudderPower = qbar * sp.wingArea * RUDDER[this.type].span * RUDDER[this.type].power * form.yaw * hydraulics;
    if (!s.grounded && differential) {
      const held = direct ? 0 : clamp(-differential, -rudderPower, rudderPower);
      this.angularVelocity[2] += ((differential + held) / yawInertia) * dt;
      if (rudderPower > 0) s.rudder = clamp(s.rudder + held / rudderPower, -1, 1);
    }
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
    const speedRatio = Math.max(ias / sp.vne, s.mach / sp.machLimit);
    this.load(dt, { lift, rough, qbar, beta, ias, speedRatio, authority });
    this.burn(dt);
    this.hail(dt, env);
    if (s.damage > 0.5 && s.ap) this.disengage();
    const suspensionTravel = jet ? 0.55 : 0.18;
    Object.assign(s, toEuler(this.rotation));
    if (s.grounded) {
      const normal = Math.max(0, acceleration[2]);
      const grip = 1 - clamp(finite(env.wetness,0),0,1) * (.2 + .24 * finite(env.surfaceSnow,0));
      this.roll(dt, { acceleration, normal, grip, wheelBrake, steerRate, qbar, beta, differential, yawInertia, rudderPower,
        pedal: auto ? 0 : pilotYaw, help: assist || auto ? 1 : 0, hold: assist && !auto && Math.abs(pilotYaw || pilotRoll) < 0.02 });
      if (s.wreck) return;
      s.suspension = lerp(s.suspension, 0, dt, jet ? 0.45 : 0.25);
      s.suspensionCompression = s.suspension * suspensionTravel;
      s.alt = ground + sp.cgHeight - s.suspensionCompression;
      if (!rollout && ((acceleration[2] < -0.22 && ias >= sp.vr * 0.81 && s.pitch > 3 && wheelBrake < 0.8) || acceleration[2] < -1.5)) {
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
        this.touchdown(ground, suspensionTravel);
      }
    }
    this.travel(dt);
    if (start) this.collide(near, start);
    s.vs = -this.velocity[2];
    s.groundSpeed = Math.hypot(this.velocity[0], this.velocity[1]) / KT;
    s.onGroundSpeed = s.grounded ? s.groundSpeed : 0;
    s.headingRate = degrees(this.angularVelocity[2]);
    s.mode = s.ap ? s.apLat + (s.apVert && s.apVert !== s.apLat ? ' · ' + s.apVert : '') : assist ? 'ASSIST' : 'MANUAL';
    if (!s.wreck) s.warning = this.warningText(ground);
  }

  // The pitch attitude the pilot's stick asks for, in radians.
  pitchFor(pilotPitch, assist, { alpha, ias, trimmedAlpha, stallAngle, flightPathAngle }) {
    const s = this.s,
      sp = this.spec,
      jet = this.type === 'a380';
    let pitchDemand;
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
    return pitchDemand;
  }

  // What the airflow does to the aircraft near and past the stall.
  separate(dt, alpha, beta, stallAngle) {
    const s = this.s,
      jet = this.type === 'a380';
    const form = this.structure.effects;
    // Past the critical angle one wing lets go first and the roll feeds itself;
    // separated flow shakes the airframe.
    const separated = s.grounded ? 0 : clamp((alpha - stallAngle) / radians(6), 0, 1);
    if (separated > 0) {
      this.wingDrop ||= Math.abs(beta) > radians(0.6) ? -Math.sign(beta) : this.turbulence.noise() < 0.25 ? -1 : 1;
      this.angularVelocity[0] += this.wingDrop * separated * radians(jet ? 9 : 62) * dt;
      this.angularVelocity[2] += this.wingDrop * separated * radians(jet ? 2 : 15) * dt;
      this.angularVelocity[0] += this.turbulence.noise() * separated * radians(jet ? 0.5 : 1.5) * Math.sqrt(dt * 120);
      this.angularVelocity[1] -= separated * radians(jet ? 5 : 22) * dt;
    } else if (alpha < stallAngle - radians(2)) this.wingDrop = 0;
    s.jolt = Math.max(0, s.jolt - dt * 1.5);
    s.buffet = clamp((alpha - stallAngle + radians(2.5)) / radians(5), 0, 1) * (s.grounded ? 0 : 1);
    if (!s.grounded) s.buffet = Math.max(s.buffet, this.structure.flutter * 0.85, Math.min(0.45, form.drag * 12));
    s.stallMargin = degrees(stallAngle - alpha);
  }

  // Total thrust in newtons and its turning moment about the vertical axis.
  engineForce(air, speed) {
    const s = this.s,
      sp = this.spec,
      jet = this.type === 'a380';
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
      // Port engines push the nose to starboard.
      if (jet) differential -= engineThrust * ENGINE_ARMS[index];
    }
    if (s.reverse && s.grounded) {
      thrust *= -0.38;
      differential *= -0.38;
    }
    return { thrust, differential };
  }

  // The wheels, or whatever is lowest, have just reached the ground.
  touchdown(ground, suspensionTravel) {
    const s = this.s,
      sp = this.spec,
      jet = this.type === 'a380';
    const impact = this.velocity[2];
    const angle = radians(s.heading),
      sideways = Math.abs(this.velocity[1] * Math.cos(angle) - this.velocity[0] * Math.sin(angle)),
      bank = Math.abs(s.roll),
      wheels = s.gear >= 0.95 && ['gearNose', 'gearLeft', 'gearRight'].every((n) => this.structure.has(n));
    s.suspension = clamp(impact / sp.landingVs, 0, 1);
    s.suspensionCompression = s.suspension * suspensionTravel;
    s.lastLandingVs = impact;
    this.structure.thump(impact);
    // The legs take what they were built for. Past that they fold, the lower
    // one first, and the aircraft goes on along its belly.
    const crash = impact > this.structure.frame.slam * 1.3 || s.pitch < -12 || bank > 60;
    const folded = s.gear > 0.5 ? this.structure.touchdown({ sink: impact, mass: s.mass, roll: s.roll, pitch: s.pitch, sideways }) : [];
    s.skid = Math.max(s.skid, 2 + impact);
    this.flaring = false;
    if (folded.length || !wheels || bank > (jet ? 11 : 20) || s.pitch < -5 || s.pitch > (jet ? 14 : 19)) {
      this.broke(folded);
      const soft = !crash && impact < this.structure.frame.slam && bank < 40;
      this.wreck(crash ? 'TERRAIN IMPACT' : s.gear < 0.95 ? 'GEAR UP LANDING' : folded.length ? (folded.length === 1 && folded[0] === 'gearNose' ? 'NOSE GEAR COLLAPSED' : 'LANDING GEAR COLLAPSED') : !wheels ? 'LANDED WITHOUT ALL WHEELS' : 'HARD LANDING / TERRAIN IMPACT', null, soft);
    } else {
      s.grounded = true;
      s.alt = ground + sp.cgHeight - s.suspensionCompression;
      // An automatic landing carries on into the rollout.
      if (!s.ap || !s.approach) {
        if (s.ap) this.disengage();
        s.approach = s.autothrottle = false;
      }
      this.velocity[2] = 0;
      this.rotation = fromEuler(s.heading, Math.max(0, Math.min(s.pitch, 8)), 0);
      this.angularVelocity = [0, 0, this.angularVelocity[2]];
    }
  }

  // Move over the ground, across the poles and the date line.
  travel(dt) {
    const s = this.s;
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
  }

  // The most urgent warning for the pilot, or an empty text.
  warningText(ground) {
    const s = this.s,
      sp = this.spec,
      jet = this.type === 'a380';
    if (s.fire.some((v) => v > 0.02)) return 'ENGINE FIRE';
    if (s.failures.electrical) return 'ELECTRICAL FAILURE';
    if (s.failures.hydraulic && jet) return 'HYDRAULIC FAILURE';
    if (jet && s.failures.green && s.failures.yellow) return 'BOTH HYDRAULIC CIRCUITS FAILURE';
    if (jet && s.failures.green) return 'GREEN HYDRAULIC FAILURE';
    if (jet && s.failures.yellow) return 'YELLOW HYDRAULIC FAILURE';
    if (s.failures.pitot) return 'PITOT FAILURE';
    if (jet && s.cabinAltitude > 10000) return 'CABIN ALTITUDE';
    if (jet && s.failures.pressurisation) return 'PRESSURISATION FAILURE';
    if (s.lost.some((n) => !n.startsWith('engine'))) return 'STRUCTURAL FAILURE';
    if (s.lost.length) return 'ENGINE SEPARATED';
    if (s.stall) return 'STALL';
    if (s.flutter > 0.25) return 'FLUTTER · REDUCE SPEED';
    if (s.damage > 0.025) return 'AIRFRAME LOAD DAMAGE';
    if (s.overspeed) return 'OVERSPEED';
    if (s.flapOverspeed) return 'FLAP OVERSPEED';
    if (Object.keys(s.failures).some((key) => s.failures[key] && key.startsWith('engineFire'))) return 'ENGINE FIRE';
    if (Object.keys(s.failures).some((key) => s.failures[key] && key.startsWith('engine'))) return 'ENGINE FAILURE';
    if (s.fuel < sp.maxFuel * 0.035) return 'LOW FUEL';
    if (!s.grounded && s.gear < 0.95 && s.alt - ground < 90 && s.vs < -0.5) return 'LANDING GEAR';
    if (s.ice > 0.35) return 'AIRFRAME ICING';
    return '';
  }

  // Position and attitude in the metres used for collisions: east, up and south
  // of the point that `near` was gathered around.
  pose(near) {
    const s = this.s;
    return {
      x: radians(headingError(s.lon - near.lon)) * EARTH_RADIUS * Math.cos(near.lat * RAD),
      y: s.alt,
      z: -radians(s.lat - near.lat) * EARTH_RADIUS,
      rotation: this.rotation,
    };
  }
  settle(near, pose) {
    const s = this.s;
    s.lat = near.lat - degrees(pose.z / EARTH_RADIUS);
    s.lon = headingError(near.lon + degrees(pose.x / (EARTH_RADIUS * Math.max(1e-8, Math.cos(near.lat * RAD)))));
    s.alt = pose.y;
    this.rotation = pose.rotation;
    Object.assign(s, toEuler(this.rotation));
  }

  // Wind broken by whatever stands close by on the windward side.
  lee(env, dt) {
    this.leeTime = (this.leeTime ?? 0) - dt;
    if (this.leeTime <= 0) {
      this.leeTime = 0.2;
      let most = 0;
      const near = env.near;
      if (near?.items.length) {
        const pose = this.pose(near),
          angle = radians(finite(env.wind, 0)),
          from = [Math.sin(angle), -Math.cos(angle)];
        for (const item of near.items) {
          if (!item.pack) continue;
          const I = item.pack.items,
            j = item.index * STRIDE,
            top = item.y + I[j + 3],
            x = item.x + (I[j + 4] + I[j + 6]) / 2 - pose.x,
            z = item.z + (I[j + 5] + I[j + 7]) / 2 - pose.z,
            half = Math.max(I[j + 6] - I[j + 4], I[j + 7] - I[j + 5]) / 2,
            along = x * from[0] + z * from[1],
            across = Math.abs(x * from[1] - z * from[0]);
          if (along < 0 || across > half + 4) continue;
          most = Math.max(most, clamp((top - pose.y + 4) / 8, 0, 1) * clamp(1.2 - (across / (half + 4)) ** 2, 0, 1));
        }
      }
      this.leeGoal = most;
    }
    this.shelter = lerp(this.shelter, this.leeGoal ?? 0, dt, 0.6);
  }

  // Rolling on the wheels: tyres grip sideways up to a limit, the wind pushes on
  // the side and weathercocks the fin, and the pilot steers against both.
  roll(dt, { acceleration, normal, grip, wheelBrake, steerRate, qbar, beta, differential, yawInertia, rudderPower, pedal, help, hold }) {
    const s = this.s,
      sp = this.spec,
      W = WHEELS[this.type],
      form = this.structure.effects,
      angle = radians(s.heading),
      ahead = [Math.cos(angle), Math.sin(angle)],
      right = [-ahead[1], ahead[0]],
      dot = (v, d) => v[0] * d[0] + v[1] * d[1];
    let along = Math.max(0, dot(this.velocity, ahead)),
      side = dot(this.velocity, right),
      turn = this.angularVelocity[2];
    // With help on and the pedals centred, the steering keeps the track it had.
    let off = null;
    if (!hold || along < 3) this.holding = null;
    else {
      const track = degrees(Math.atan2(this.velocity[1], this.velocity[0]));
      this.holding ??= null;
      if (this.holding === null && Math.abs(turn) < 0.05 + Math.abs(side) * 0.1) this.holding = track;
      if (this.holding !== null) off = radians(((this.holding - track + 540) % 360) - 180);
    }
    const weight = s.mass * normal,
      burst = s.tyres.length ? 0.7 : 1;
    along = Math.max(0, along + (dot(acceleration, ahead) - normal * (0.014 + (s.tyres.length ? 0.03 : 0) + wheelBrake * sp.maxBrake * grip * burst)) * dt);
    // The wind on fin and fuselage, and engines that pull unevenly.
    const slip = clamp(beta, -0.6, 0.6),
      push = s.mass * dot(acceleration, right);
    let swing = qbar * sp.wingArea * RUDDER[this.type].span * RUDDER[this.type].slip * slip * (1.3 * form.fin - 0.3) + differential;
    const pedals = clamp(pedal + (help && rudderPower > 1 ? clamp(-swing / rudderPower, -1, 1) * 0.9 : 0), -1, 1);
    swing += pedals * rudderPower;
    s.rudder = clamp(pedals || s.rudder, -1, 1);
    // Tyres as two axles. Below their limit they push back in proportion to the
    // slip angle; solving both together keeps that stable at any speed.
    const speed = Math.max(along, 2),
      base = W.main + W.nose,
      mu = 0.75 * grip * burst,
      limit = [weight * (1 - W.share) * mu * Math.sqrt(1 - Math.min(0.9, (wheelBrake * sp.maxBrake) / 0.8) ** 2), weight * W.share * mu],
      // Steered by the nosewheel, with some help from the brakes at low speed.
      extra = along < 12 ? limit[1] * 2 : 0,
      // The nosewheel's springy steering gives more than the main tyres, which is
      // what keeps the aircraft running straight.
      stiff = [weight * (1 - W.share) * 10 * burst, weight * Math.max(W.share, 0.05) * 6 * burst],
      steer = off === null ? (radians(steerRate) * base) / speed : clamp(off * 1.3 - turn * 0.3 - swing / (stiff[1] * W.nose + 1), -0.35, 0.35),
      // Torque towards the turn the pilot asked for.
      fixed = [null, null];
    if (along < 0.6 && Math.abs(push) < limit[0] && Math.abs(side) < 0.4 && Math.abs(swing) < limit[0] * 0.4 * W.track) {
      // Standing still: the tyres simply hold.
      side = 0;
      turn = radians(steerRate);
    } else {
      let next;
      for (let pass = 0; pass < 3; pass++) {
        const a = fixed[0] === null ? (stiff[0] * dt) / speed : 0,
          b = fixed[1] === null ? (stiff[1] * dt) / speed : 0,
          A = s.mass + a + b,
          B = b * W.nose - a * W.main,
          D = yawInertia + a * W.main ** 2 + b * W.nose ** 2,
          P = s.mass * side + dt * (push + (fixed[0] ?? 0) + (fixed[1] ?? stiff[1] * steer)),
          Q = yawInertia * turn + dt * (swing - W.main * (fixed[0] ?? 0) + W.nose * (fixed[1] ?? stiff[1] * steer)),
          det = A * D - B * B;
        next = [(P * D - Q * B) / det, (A * Q - B * P) / det];
        const main = fixed[0] ?? (-stiff[0] * (next[0] - W.main * next[1])) / speed,
          nose = fixed[1] ?? stiff[1] * (steer - (next[0] + W.nose * next[1]) / speed);
        let changed = false;
        if (fixed[0] === null && Math.abs(main) > limit[0]) {
          fixed[0] = Math.sign(main) * limit[0];
          changed = true;
        }
        if (fixed[1] === null && Math.abs(nose) > limit[1] + extra) {
          fixed[1] = Math.sign(nose) * (limit[1] + extra);
          changed = true;
        }
        if (!changed) break;
      }
      [side, turn] = next;
    }
    turn = clamp(turn, -1.2, 1.2);
    const slide = fixed[0] !== null ? Math.abs(side - W.main * turn) : 0;
    s.skid = Math.max(slide, s.skid - dt * 6);
    this.angularVelocity[2] = turn;
    this.velocity = [ahead[0] * along + right[0] * side, ahead[1] * along + right[1] * side, 0];
    // A wing lifted by the wind, or a swerve too tight, tips it over.
    // Aileron into the wind holds it down, as far as there is airspeed over them.
    const load = fixed[0] ?? 0,
      wing = qbar * sp.wingArea * RUDDER[this.type].span,
      lifted = wing * W.lift * slip,
      held = help ? Math.sign(lifted) * Math.min(Math.abs(lifted), wing * 0.045 * Math.cos(slip) ** 2) : -s.aileron * wing * 0.045,
      tip = Math.abs(push) * W.push + Math.abs(lifted - held);
    // Near flying speed, and pointing into the airflow, it lifts off instead.
    if ((Math.abs(beta) > 0.6 || along < sp.vr * KT * 0.45) && tip > Math.max(weight, s.mass * G * 0.35) * W.track) {
      this.tipping = (this.tipping ?? 0) + dt;
      if (this.tipping > 0.35) {
        this.tipping = 0;
        this.angularVelocity = [-Math.sign(slip || load) * 1.3, 0, turn];
        this.velocity[2] = -1;
        this.wreck('BLOWN OVER BY THE WIND', null, true);
      }
    } else this.tipping = 0;
  }

  // Meets buildings, and the ground with anything but the wheels.
  collide(near, start) {
    const s = this.s,
      jet = this.type === 'a380',
      pose = this.pose(near),
      velocity = toWorld(this.velocity),
      spin = toWorld(rotate(this.rotation, this.angularVelocity));
    let ground = null;
    if (near.height && !s.grounded && !s.wreck) {
      // In a normal landing attitude the wheels arrive first, and uneven ground
      // beside a runway should not count.
      const upright = Math.abs(s.roll) <= (jet ? 11 : 20) && s.pitch >= -5 && s.pitch <= (jet ? 14 : 19);
      ground = { height: near.height, slack: upright ? (jet ? 2.5 : 0.6) : 0.1 };
    }
    const met = this.meet(near, start, pose, velocity, spin, { ground, gear: s.gear > 0.5 });
    if (!met) return;
    const { hit, torn, crushed } = met;
    this.contact = { ...(hit ?? met.first), time: this.time };
    const settle = (to) => {
      this.settle(near, to);
      this.velocity = toNed(velocity);
      this.angularVelocity = inverseRotate(this.rotation, toNed(spin));
    };
    // The body itself has run into something, or a wing has been stopped dead.
    const limit = s.grounded ? 10 : jet ? 5 : 6;
    if (crushed || (hit && (hit.speed > limit || (!hit.solid && !s.grounded)))) {
      settle(met.pose);
      if (hit) this.broke(this.structure.slam(hit.hits));
      this.wreck(met.first.solid ? 'BUILDING IMPACT' : 'TERRAIN IMPACT', met.first, !crushed && (hit?.speed ?? 0) < limit);
      return;
    }
    // Standing on the ground without all its legs.
    if (s.grounded && torn.some((n) => n.startsWith('gear'))) {
      settle(met.pose);
      this.wreck('LANDING GEAR TORN OFF', met.first, true);
      return;
    }
    if (s.grounded) {
      const alt = s.alt;
      this.settle(near, { ...met.pose, y: alt });
      const after = toNed(velocity);
      this.velocity = [after[0], after[1], 0];
      this.angularVelocity = [0, 0, clamp(inverseRotate(this.rotation, toNed(spin))[2], -1, 1)];
    } else settle(met.pose);
  }

  // Moves from one pose to the next through whatever is there. Parts that are hit
  // hard enough are cut off where the obstacle crosses them and the energy that
  // takes is drawn from the motion; the fuselage is crushed from the end, slowed by
  // the force its skin and frames can bear. Only what is left is stopped.
  // velocity and spin are changed in place.
  meet(near, start, pose, velocity, spin, { ground = null, gear = true, wheels = null, yields = false } = {}) {
    const s = this.s,
      { structure, hull } = this,
      flex = structure.wing,
      frame = structure.frame,
      torn = [];
    let first = null,
      crushed = 0,
      hit = null,
      to = pose;
    for (let pass = 0; pass < 8; pass++) {
      to = { ...pose };
      const v = [...velocity],
        w = [...spin];
      hit = hull.move({ near, from: start, to, velocity: v, spin: w, ground, gear, flex, wheels, yields });
      if (!hit) break;
      const blows = hit.hits.filter((h) => !h.wheel);
      if (!first || hit.speed > first.speed) first = { speed: hit.speed, part: hit.part, normal: hit.normal, solid: hit.solid };
      const edge = (name, hits) => {
        const { along } = frame.parts[name];
        return along === 'z' ? null : hull.edge(near, start, to, flex, hits, along === 'x' ? 1 : 2, (p) => structure.at(...p) === name);
      };
      const off = structure.strike(blows, s.mass, edge);
      if (off.length) {
        for (const { name, hit: h, energy } of off) {
          torn.push(name);
          // Momentum lost in tearing it: the blow that takes that much energy.
          const m = s.mass / (h.give || 1),
            j = m * (h.speed - Math.sqrt(Math.max(0, h.speed ** 2 - (2 * energy) / m)));
          hull.kick(to, velocity, spin, h.r, h.n, j / s.mass);
        }
        this.broke(off.map((o) => o.name));
        continue;
      }
      // Nose or tail first into something solid, or steeply into the ground.
      const c = frame.crush,
        end = (sign) => blows.filter((h) => h.speed > c.speed && h.push[0] * sign < -0.45 && !structure.at(...h.at));
      let done = false;
      for (const [name, sign] of [['nose', 1], ['aft', -1]]) {
        const list = end(sign);
        if (!list.length) continue;
        const front = list.reduce((a, b) => (b.at[0] * sign < a.at[0] * sign ? b : a)),
          z = -front.at[0] + 0.05 * sign,
          length = structure.crush(name, z);
        if (!length) continue;
        crushed += length;
        done = true;
        const force = z > c.at[0] && z < c.at[1] ? c.box : c.force,
          speed = front.speed,
          left = Math.sqrt(Math.max(0, speed ** 2 - (2 * force * length) / s.mass));
        hull.kick(to, velocity, spin, front.r, front.n, (speed - left) / front.give);
        s.crush = { at: [front.at[1], -front.at[2], z], speed, solid: front.solid, time: this.time };
        s.jolt = 1;
      }
      if (done) {
        this.broke([...s.lost]);
        continue;
      }
      velocity.splice(0, 3, ...v);
      spin.splice(0, 3, ...w);
      break;
    }
    return first && { first, hit, torn, crushed, pose: to };
  }

  // Wing movement, and whatever gives way under the loads of this step.
  load(dt, { lift, rough, qbar, beta, ias, speedRatio, authority }) {
    const s = this.s,
      jet = this.type === 'a380',
      { structure, spec } = this,
      form = structure.effects,
      n = lift / (s.mass * G);
    const part = (k) => ((n * 2 * k) / (form.left + form.right)) * (k < 0.7 ? 0.45 : 1);
    structure.flex(dt, {
      load: [part(form.left), part(form.right)],
      rough: s.grounded ? 0 : Math.min(1, this.turbulence.sigma / 6.5),
      roll: s.grounded ? 0 : s.aileron * Math.min(1, authority),
      gust: s.grounded ? 0 : this.turbulence.roll,
      buffet: s.buffet,
      ground: s.grounded ? clamp(s.groundSpeed / 110, 0, 1) : 0,
    });
    if (s.grounded) {
      structure.flutter = s.flutter = s.wingLoad = 0;
      s.flapOverspeed = false;
    } else {
      const most = 0.5 * 1.225 * (spec.vne * KT) ** 2,
        // Most of the A380's fuel is in the wings; all of the Cessna's is.
        share = jet ? 0.92 : 1;
      this.broke(structure.stress(dt, {
        n, lift, fuel: this.tanks.map((kg) => kg * share), pressure: qbar * spec.wingArea,
        aileron: s.aileron, gust: this.turbulence.roll, elevator: s.elevator * (form.tail ? 1 : 0), speedRatio, flaps: s.flaps, ias, gear: s.gear,
        finLoad: ((qbar / most) * Math.abs(degrees(beta))) / (jet ? 6 : 11),
      }));
    }
    // A wing torn open empties its tank.
    const { cut, frame } = structure;
    ['wingLeft', 'wingRight'].forEach((name, k) => {
      if (cut[name] != null && cut[name] < frame.beam.tank[1]) this.tanks[k] = Math.max(0, this.tanks[k] - dt * (jet ? 90 : 0.6));
    });
  }

  // An engine fire burns while fuel reaches it. Left alone it spreads to the wing:
  // it takes the hydraulics, then the pylon, then the strength of the spar.
  burn(dt) {
    const s = this.s,
      { structure } = this,
      jet = this.type === 'a380';
    for (let i = 0; i < this.spec.engineCount; i++) {
      const lit = s.failures['engineFire' + (i + 1)],
        there = structure.has('engine' + (i + 1)) && (jet || structure.has('nose'));
      if (!lit && !s.fire[i]) continue;
      const fed = lit && there && s.fuelOn && (s.fuel > 1 || this.unlimited);
      s.fire[i] = fed ? Math.min(1, s.fire[i] + dt / 75) : Math.max(0, s.fire[i] - dt / (there ? 9 : 2));
      if (!s.fire[i] && lit && !fed) {
        // Starved of fuel it goes out; the engine stays dead.
        s.failures['engineFire' + (i + 1)] = false;
        s.failures['engine' + (i + 1)] = true;
      }
      const heat = Math.max(0, s.fire[i] - 0.55) / 0.45;
      if (!heat || !there) continue;
      if (jet) {
        const name = 'engine' + (i + 1),
          arm = ENGINE_ARMS[i],
          beam = structure.beams[arm < 0 ? 0 : 1];
        if (heat > 0.5) s.failures[arm < 0 ? 'green' : 'yellow'] = true;
        structure.health[name] = (structure.health[name] || 0) + (dt * heat) / 110;
        beam.weaken(Math.abs(arm), (dt * heat) / 320, 1.8);
        if (structure.health[name] >= 1 && structure.sever(name, null, { cause: 'fire' })) this.broke([name]);
      } else {
        // Ahead of the firewall: the mount burns through, and the heat reaches back.
        structure.health.nose = (structure.health.nose || 0) + (dt * heat) / 200;
        if (structure.health.nose >= 1 && structure.sever('nose', null, { cause: 'fire' })) this.broke(['nose']);
      }
    }
  }
  // Pulls an engine's fire handle: no more fuel reaches it and its bottles empty.
  extinguish(n) {
    const { failures } = this.s;
    if (failures['engineFire' + n]) failures['engine' + n] = true;
    failures['engineFire' + n] = false;
    this.s.engineRunning[n - 1] = this.s.engineStarting[n - 1] = false;
    this.startRequested.delete(n - 1);
  }
  // Hailstones dent whatever faces forward, harder the faster it flies.
  hail(dt, env) {
    const s = this.s,
      speed = (s.tas * KT) / 100,
      rate = clamp(finite(env.hail, 0), 0, 1) * speed ** 2 * 0.12;
    if (rate <= 0 || this.structure.random() > rate * dt) return;
    const H = this.hull.points,
      i = Math.floor(this.structure.random() * this.hull.count);
    if (this.hull.lost[i] || H[i * 4 + 3] === 9) return;
    const [f, r, d] = [H[i * 4], H[i * 4 + 1], H[i * 4 + 2]];
    this.structure.dent([r, -d, -f], [0, 0, 1], 3 + 3 * speed);
    this.structure.tally();
    s.jolt = Math.max(s.jolt, 0.25);
  }
  // Follows up parts that have come off: engines stop, the autopilot lets go.
  broke(names) {
    if (!names.length) return;
    const s = this.s;
    this.hull.trim((f, r, d, gear) => this.structure.gone(f, r, d, gear));
    if (names.some((n) => this.structure.frame.parts[n]?.box) && s.ap) this.disengage();
    for (const name of s.lost) {
      const n = name === 'propeller' || (name === 'nose' && this.type === 'c172') ? 1 : name.startsWith('engine') ? +name.slice(6) : 0;
      if (!n) continue;
      s.failures['engine' + n] = true;
      s.engineRunning[n - 1] = false;
      s.engines[n - 1] = 0;
    }
  }
  // As new: every part back in place.
  mend() {
    this.s.damage = 0;
    this.s.fire.fill(0);
    this.structure.reset();
    this.hull.trim(null);
  }
  // Forces on an airframe that is no longer whole.
  unbalance(dt, form, { authority, flap, cl0 }) {
    const s = this.s,
      sp = this.spec,
      jet = this.type === 'a380',
      w = this.angularVelocity,
      { gyration, inertia } = this.structure.frame,
      roll = s.mass * gyration ** 2,
      lift = this.lastLift ?? s.mass * G;
    // The whole wing lifts more than the broken one, but also weighs more.
    w[0] += ((lift * form.rolling - s.gLoad * G * form.weight) / roll) * dt;
    // One flap gone: the other lifts its side.
    w[0] += ((form.flaps[0] - form.flaps[1]) * clamp((sp.flapCl * flap) / Math.max(0.3, cl0 * 2), 0, 1) * 0.5 * lift * (jet ? 9 : 1.6) * dt) / roll;
    // Its drag swings the nose towards the longer side.
    w[2] += ((this.lastDrag ?? 0) * form.dragging * dt) / (s.mass * inertia[2] ** 2);
    // The tail pushes down to hold the nose up. Less tail, and the nose drops.
    w[1] -= (1 - form.tail) * Math.min(1.4, authority) * radians(jet ? 7 : 34) * dt;
    for (let i = 0; i < 3; i++) w[i] = clamp(w[i], -4, 4);
  }

  // Control is lost: from here the airframe only tumbles and slides. `soft`: it
  // may come to rest in one piece, as after landing on its belly.
  wreck(warning, hit = null, soft = false) {
    const s = this.s;
    if (s.ap) this.disengage();
    Object.assign(s, { wreck: true, soft, grounded: false, warning, ap: false, autothrottle: false, approach: false, reverse: false, stall: false, overspeed: false, buffet: 0, throttle: 0, throttleTarget: 0, fuelFlow: 0, suspension: 0, suspensionCompression: 0 });
    s.impact = { speed: hit?.speed ?? Math.abs(this.velocity[2]), part: hit?.part ?? 'gear' };
    s.engineRunning = s.engineRunning.map(() => false);
    this.startRequested.clear();
    this.wreckTime = this.restTime = this.slideTime = 0;
    this.rested = null;
    this.lastTouch = 1;
    this.structure.tally();
  }
  tumble(dt, env) {
    const s = this.s,
      sp = this.spec,
      form = this.structure.effects,
      ground = this.lastGround,
      near = env.near ?? { lat: s.lat, lon: s.lon, items: [] },
      from = this.pose(near);
    const density = atmosphere(s.alt, env.temp, env.pressure, env.actualTemp).density,
      wind = windVector(env, this.turbulence, Math.max(2, s.alt - ground)),
      air = inverseRotate(this.rotation, this.velocity.map((v, i) => v - wind[i])),
      speed = Math.max(0.1, length(air)),
      half = 0.5 * density * speed * sp.wingArea,
      area = (form.left + form.right) / 2,
      before = this.velocity;
    // What is left of it still has drag along its length, and lifts or brakes as a
    // flat plate where the air meets the wings and the sides.
    const alpha = Math.atan2(air[2], Math.max(0.5, Math.abs(air[0]))),
      beta = Math.atan2(air[1], Math.max(0.5, Math.abs(air[0]))),
      plate = clamp(sp.cl0 * 0.6 * Math.cos(alpha) ** 2 + sp.liftSlope * 0.8 * Math.sin(alpha) * Math.cos(alpha), -1.1, 1.1) + 0.9 * Math.sin(alpha) * Math.abs(Math.sin(alpha)),
      most = (0.4 * speed) / dt,
      force = [-half * 0.05 * air[0], -half * 0.3 * air[1], -half * speed * plate * area].map((f) => clamp(f / s.mass, -most, most));
    const pull = rotate(this.rotation, force);
    this.velocity = before.map((v, i) => v + (pull[i] + (i === 2 ? G : 0)) * dt);
    // Tail and fin, if they are still there, swing it back into the airflow.
    const turn = clamp((speed / (sp.vr * KT)) ** 2, 0, 2) * (this.type === 'a380' ? 0.5 : 3);
    const w = this.angularVelocity;
    w[0] += ((half * speed * plate * area * form.rolling) / (s.mass * this.structure.frame.gyration ** 2)) * dt;
    w[1] -= turn * Math.sin(alpha) * (1.3 * form.tail - 0.3) * dt;
    w[2] += turn * Math.sin(beta) * (1.3 * form.fin - 0.3) * dt;
    const damp = Math.exp(-dt * (0.2 + 0.5 * Math.min(1, turn)));
    const tail = Math.exp(-dt * 1.6 * Math.min(1, turn) * form.tail);
    this.angularVelocity = w.map((v, i) => clamp(v * damp * (i === 1 ? tail : 1), -6, 6));
    this.rotation = integrateRotation(this.rotation, this.angularVelocity, dt);
    const velocity = toWorld(this.velocity),
      spin = toWorld(rotate(this.rotation, this.angularVelocity)),
      pose = { x: from.x + velocity[0] * dt, y: from.y + velocity[1] * dt, z: from.z + velocity[2] * dt, rotation: this.rotation };
    const met = this.meet(env.near, from, pose, velocity, spin, {
      gear: false, yields: true, wheels: s.gear > 0.5 ? this.structure.wheels() : null, ground: { height: near.height ?? (() => ground), slack: 0 },
    });
    const hit = met?.hit,
      to = met?.pose ?? pose;
    if (met) {
      if (met.first.speed > 1.5) this.structure.thump(Math.min(met.first.speed, 8));
      if (hit) this.broke(this.structure.slam(hit.hits));
      // A fall, or a building further on, can undo a lucky landing.
      if (met.crushed || met.first.speed > this.structure.frame.slam) {
        s.soft = false;
        s.impact.speed = Math.max(s.impact.speed, met.first.speed);
      }
    }
    // Crumpled metal is no base to stand on: an upended fuselage falls over.
    if (met && (this.structure.cut.nose != null || this.structure.cut.aft != null) && Math.abs(s.pitch) > 25 && length(this.velocity) < 20) {
      const { crush, inertia } = this.structure.frame,
        tail = rotate(this.rotation, [s.pitch < 0 ? -1 : 1, 0, 0]),
        flat = Math.hypot(tail[0], tail[1]),
        lean = flat > 0.1 ? tail : rotate(this.rotation, [0, 0, 1]),
        k = ((G * crush.length) / inertia[1] ** 2) * Math.max(0.35, flat) * dt / Math.max(0.05, Math.hypot(lean[0], lean[1])),
        push = toWorld([lean[1] * k, -lean[0] * k, 0]);
      for (let i = 0; i < 3; i++) spin[i] += push[i];
    }
    s.jolt = Math.max(0, s.jolt - dt * 1.5);
    s.skid = Math.max(0, s.skid - dt * 6);
    this.structure.flex(dt, { load: [0, 0], roll: 0, gust: 0, rough: 0, buffet: 0, ground: 0 });
    this.settle(near, to);
    this.velocity = toNed(velocity);
    this.angularVelocity = inverseRotate(this.rotation, toNed(spin));
    this.burn(dt);
    const felt = this.velocity.map((v, i) => (v - before[i]) / dt - (i === 2 ? G : 0));
    s.gLoad = clamp(length(felt) / G, 0, 8);
    s.engines = s.engines.map((n) => n * Math.exp(-dt / 1.5));
    s.rpm = s.engines.reduce((sum, v) => sum + v, 0) / sp.engineCount;
    s.tas = length(this.velocity) / KT;
    s.ias = s.tas * Math.sqrt(density / 1.225);
    s.groundSpeed = Math.hypot(this.velocity[0], this.velocity[1]) / KT;
    s.onGroundSpeed = 0;
    s.vs = -this.velocity[2];
    s.headingRate = degrees(this.angularVelocity[2]);
    if (s.groundSpeed > 2) s.track = wrap(degrees(Math.atan2(this.velocity[1], this.velocity[0])));
    this.structure.tally();
    // The flight ends when the wreck lies still, or after a time on the ground.
    this.wreckTime += dt;
    this.lastTouch = met ? 0 : this.lastTouch + dt;
    if (this.lastTouch < 0.3 && s.alt - (near.height?.(0, 0) ?? ground) < this.hull.reach) this.slideTime += dt;
    this.restTime = length(this.velocity) < 0.5 && length(this.angularVelocity) < 0.06 ? this.restTime + dt : 0;
    // Leaning on something it may tremble, but if it stays put it has come to rest.
    const was = this.rested,
      moved = was && Math.hypot(radians(s.lat - was.lat) * EARTH_RADIUS, radians(headingError(s.lon - was.lon)) * EARTH_RADIUS * Math.cos(radians(s.lat)), s.alt - was.alt);
    if (this.lastTouch > 0.3 || !was || moved > (this.type === 'a380' ? 1.5 : 0.5)) this.rested = { lat: s.lat, lon: s.lon, alt: s.alt, time: this.wreckTime };
    if (this.restTime > 0.7 || this.wreckTime - this.rested.time > 3 || (this.slideTime > 8 && length(this.velocity) < 4) || this.slideTime > 25 || this.wreckTime > 40) {
      s.crashed = s.grounded = true;
      this.velocity = [0, 0, 0];
      this.angularVelocity = [0, 0, 0];
      s.vs = s.groundSpeed = s.ias = s.tas = 0;
      s.gLoad = 1;
    }
  }
}
