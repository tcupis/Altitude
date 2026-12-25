// The fighter's flight control computer, and the pilot it has to spare.
//
// The stick does not move the tail. It asks for a load (pulling) or a roll rate
// (sideways) and the computer finds the angle of attack that gives it, never past
// what the wing or the pilot's body can take. Let go and it flies straight on.
// Figures: F-16C, 9 g and -3 g, 25 degrees angle of attack, about 240 degrees a second in
// roll. With assistance on the limits are gentler and it holds the wings and path.
const G = 9.80665,
  RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
const LIMITS = {
  helped: { up: 6.5, down: -1.5, roll: 130, aoa: 20 },
  bare: { up: 9, down: -3, roll: 240, aoa: 25 },
};
// Load for a stick position, gentle about the middle.
const shape = (x, power) => Math.sign(x) * Math.abs(x) ** power;

// Sets the angular velocity of `flight` for this step. lifting: dynamic pressure
// times wing area; authority: how much air flows over the tail, 1 at takeoff speed.
export function flyByWire(flight, dt, { alpha, beta, speed, lifting, cl0, liftSlope, stallAngle, flightPathAngle, authority, form, pilotPitch, pilotRoll, pilotYaw, assist }) {
  const { s, angularVelocity: w } = flight,
    limits = assist ? LIMITS.helped : LIMITS.bare,
    pitch = s.pitch * RAD,
    bank = s.roll * RAD,
    level = Math.cos(pitch) * Math.cos(bank),
    v = Math.max(30, speed),
    weight = s.mass * G;
  // Load that keeps the path straight. In an assisted turn it also holds the height.
  const turning = assist ? 1 - smooth(55, 72, Math.abs(s.roll)) : 0;
  let neutral = level + turning * (Math.cos(pitch) / Math.max(0.3, Math.cos(bank)) - level);
  const free = assist && Math.abs(pilotPitch) < 0.03 && Math.abs(s.pitch) < 70;
  if (!free) flight.heldPath = null;
  else if (turning > 0.5) {
    // Once the nose has settled after a pull, that path is kept.
    if (flight.heldPath == null && Math.abs(s.gLoad - neutral) < 0.35) flight.heldPath = flightPathAngle;
    if (flight.heldPath != null) neutral += clamp(((flight.heldPath - flightPathAngle) * v) / (G * 1.4), -0.6, 0.6);
  }
  const pull = shape(pilotPitch, 1.5);
  const load = neutral + (pull > 0 ? pull * Math.max(0, limits.up - neutral) : pull * Math.max(0, neutral - limits.down)) + s.trim * 0.3;
  const most = Math.min(stallAngle - 1.5 * RAD, limits.aoa * RAD),
    wanted = clamp((load * weight / Math.max(1, lifting) - cl0) / liftSlope, -10 * RAD, most);
  // The nose has to follow the curve of the path before it can gain on it.
  const curve = ((flight.lastLift ?? weight) / weight - level) * (G / v),
    grip = Math.min(1, authority * 1.6) * form.pitch;
  const q = clamp(curve, -1, 1) + clamp((wanted - alpha) * 4.5, -0.7, 0.9) * grip;
  // Roll, slower with the nose high above the airflow.
  let roll = shape(pilotRoll, 1.4) * limits.roll * RAD * Math.min(1, 0.25 + authority * 0.8) * (1 - 0.55 * clamp(alpha / (25 * RAD), 0, 1));
  if (assist && Math.abs(pilotRoll) < 0.03 && Math.abs(s.roll) < 5) roll = -bank * 1.4;
  roll *= form.roll;
  // It rolls about the airflow and keeps the slip away; the pedals push it a little.
  const yaw = (G / v) * Math.sin(bank) * Math.cos(pitch) + roll * Math.sin(alpha) + (beta * 2.4 + pilotYaw * 9 * RAD) * form.yaw * grip;
  const follow = (i, to, tau) => (w[i] += (to - w[i]) * (1 - Math.exp(-dt / tau)));
  follow(0, roll * Math.cos(alpha) + flight.turbulence.roll * 4 * RAD, 0.13);
  follow(1, q + flight.turbulence.pitch * 1.2 * RAD, 0.09);
  follow(2, yaw, 0.18);
  s.elevator = clamp(pilotPitch * 0.7 * Math.min(1, 1.2 / Math.max(0.6, authority)), -1, 1);
  s.aileron = clamp(pilotRoll, -1, 1);
  s.rudder = clamp(pilotYaw + roll * 0.12, -1, 1);
}

// Blood drains from the head under load. With a pressure suit and good breathing a
// pilot sees well up to about 5 g, greys out in seconds at 8 and passes out soon after.
// Sets s.gStrain, 0 to 1, and s.out while the pilot is unconscious.
export function bearLoad(s, dt) {
  const n = s.gLoad;
  const rate = n > 4.8 ? ((n - 4.8) / 4.2) ** 1.4 / 7 : n < -1.6 ? (-1.6 - n) / 9 : -0.28;
  s.gStrain = clamp((s.gStrain || 0) + rate * dt, 0, 1);
  if (s.out > 0) s.out = Math.max(0, s.out - dt);
  else if (s.gStrain >= 1) {
    s.out = 6;
    s.gStrain = 0.99;
  }
}
