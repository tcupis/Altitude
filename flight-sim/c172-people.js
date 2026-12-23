import * as THREE from 'three';
import { hose, looks, merge, tube } from './a380-parts.js';
import { cabinSpace } from './c172-parts.js';

// The two people in the Cessna, seen from outside. The pilot flies: hands follow the yoke and
// the throttle, eyes go from the instruments to the sky and into a turn before it starts. The
// friend beside looks around, points things out and takes pictures. Aircraft metres.
const V = (...p) => new THREE.Vector3(...p);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const YOKE = [0.231, 0.075, -0.45], SEAT = 0.25;
const REACH = [0.285, 0.265]; // upper arm, and forearm to the middle of the hand

const cloth = (r, g, b) => [r, g, b, 0.92, 0];
const SKIN = [[0.50, 0.30, 0.21, 0.55, 0], [0.24, 0.125, 0.075, 0.55, 0]],
  HAIR = [[0.05, 0.028, 0.016, 0.7, 0], [0.012, 0.01, 0.009, 0.6, 0]],
  SHIRT = [cloth(0.46, 0.50, 0.56), cloth(0.20, 0.075, 0.06)],
  LEGS = [cloth(0.035, 0.045, 0.075), cloth(0.16, 0.13, 0.09)],
  SHOE = [0.03, 0.022, 0.018, 0.5, 0], BLACK = [0.02, 0.02, 0.022, 0.45, 0], CUSHION = [0.05, 0.05, 0.052, 0.85, 0], GLASS = [0.012, 0.012, 0.014, 0.08, 0], EYE = [0.015, 0.01, 0.008, 0.2, 0];

const ball = (rx, ry, rz, x, y, z, turn = 0) => new THREE.SphereGeometry(1, 20, 14).scale(rx, ry, rz).rotateX(turn).translate(x, y, z);
// A limb: tapered, with round ends.
const limb = (a, b, r, r2 = r) => [tube(a, b, r, r2, 14), new THREE.SphereGeometry(r, 14, 8).translate(a.x, a.y, a.z), new THREE.SphereGeometry(r2, 14, 8).translate(b.x, b.y, b.z)];

function trunk(who) {
  const out = [], shirt = SHIRT[who], legs = LEGS[who];
  // Rounds from the lap to the collar: height, half width, half depth, and how far back.
  const rounds = [[-0.33, 0.16, 0.12, 0.09], [-0.26, 0.178, 0.13, 0.10], [-0.16, 0.168, 0.12, 0.115], [-0.04, 0.174, 0.12, 0.115], [0.06, 0.19, 0.12, 0.11], [0.12, 0.202, 0.112, 0.105], [0.16, 0.196, 0.10, 0.102], [0.19, 0.165, 0.085, 0.10], [0.215, 0.115, 0.07, 0.095], [0.235, 0.07, 0.06, 0.09], [0.252, 0.056, 0.055, 0.084]];
  const N = 28, points = [], index = [];
  rounds.forEach(([y, w, d, back]) => {
    for (let i = 0; i < N; i++) {
      const a = (i / N) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a);
      points.push(Math.sign(c) * Math.abs(c) ** 0.85 * w, y, back + Math.sign(s) * Math.abs(s) ** 0.9 * d);
    }
  });
  for (let k = 0; k + 1 < rounds.length; k++) for (let i = 0; i < N; i++) {
    const a = k * N + i, b = k * N + ((i + 1) % N);
    index.push(a, a + N, b, b, a + N, b + N);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  out.push([g, shirt]);
  out.push([tube(V(0, 0.2, 0.09), V(0, 0.33, 0.06), 0.055, 0.05, 16), SKIN[who]]);
  for (const s of [-1, 1]) {
    out.push([ball(0.064, 0.062, 0.066, 0.172 * s, 0.13, 0.10), shirt]);
    const hip = V(0.085 * s, -0.285, 0.06), knee = V(0.115 * s, -0.215, -0.33), foot = V(0.10 * s, -0.52, -0.47);
    for (const part of limb(hip, knee, 0.082, 0.06)) out.push([part, legs]);
    for (const part of limb(knee, foot, 0.058, 0.042)) out.push([part, legs]);
    out.push([ball(0.045, 0.035, 0.12, 0.10 * s, -0.545, -0.53, -0.35), SHOE]);
  }
  // Lap belt and the strap over the shoulder by the door.
  const door = who ? 1 : -1;
  out.push([hose([[0.15 * door, 0.22, 0.12], [0.11 * door, 0.13, -0.012], [0.0, -0.05, -0.008], [-0.13 * door, -0.24, 0.0]], 0.011), BLACK]);
  out.push([hose([[-0.17, -0.27, 0.05], [-0.09, -0.215, -0.03], [0.09, -0.215, -0.03], [0.17, -0.27, 0.05]], 0.013), BLACK]);
  return out;
}

// Around the top of the neck, looking along -z.
function head(who) {
  const out = [], skin = SKIN[who], hair = HAIR[who];
  // One round shape, drawn in towards the chin.
  const skull = (wide, high, deep, fit = () => 1) => {
    const g = new THREE.SphereGeometry(1, 40, 30), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = fit(y, z), low = clamp(-y, 0, 1);
      p.setXYZ(i, x * wide * k * (1 - 0.34 * low * low), y * high * k + 0.108, z * deep * k * (1 - 0.16 * low) - 0.010 - 0.024 * low);
    }
    g.computeVertexNormals();
    return g;
  };
  out.push([skull(0.074, 0.112, 0.094), skin]);
  out.push([ball(0.012, 0.022, 0.018, 0, 0.098, -0.104, 0.35), skin]);
  out.push([ball(0.019, 0.0055, 0.008, 0, 0.052, -0.096), [skin[0] * 0.7, skin[1] * 0.5, skin[2] * 0.5, 0.5, 0]]);
  for (const s of [-1, 1]) {
    out.push([ball(0.013, 0.0032, 0.006, 0.029 * s, 0.141, -0.0905), hair]);
    out.push([ball(0.012, 0.024, 0.016, 0.075 * s, 0.108, 0.0), skin]);
  }
  // Hair dips under the skin where the face is free.
  const edge = (y, z) => clamp((y - 0.40 + 1.05 * (z + 0.35)) * 5 + 0.5, 0, 1) * (who ? 1 : clamp((y + 0.45) * 6, 0, 1));
  out.push([skull(0.081, 0.120, 0.103, (y, z) => 0.86 + 0.14 * edge(y, z)), hair]);
  if (who) {
    // Long hair, tied back.
    out.push([ball(0.03, 0.03, 0.03, 0, 0.11, 0.10), hair], [ball(0.028, 0.085, 0.026, 0, 0.03, 0.115, 0.2), hair]);
    for (const s of [-1, 1]) out.push([ball(0.0125, 0.0065, 0.006, 0.029 * s, 0.120, -0.097), EYE]);
  } else {
    // Sunglasses.
    for (const s of [-1, 1]) out.push([ball(0.027, 0.019, 0.009, 0.031 * s, 0.118, -0.098), GLASS], [tube(V(0.055 * s, 0.122, -0.088), V(0.076 * s, 0.118, 0.0), 0.0024), BLACK]);
    out.push([tube(V(-0.01, 0.122, -0.104), V(0.01, 0.122, -0.104), 0.0025), BLACK]);
  }
  // The headset: cups, a band over the top and a microphone at the lips.
  for (const s of [-1, 1]) {
    out.push([tube(V(0.074 * s, 0.103, 0.002), V(0.094 * s, 0.103, 0.002), 0.037, 0.034, 18), CUSHION]);
    out.push([tube(V(0.094 * s, 0.103, 0.002), V(0.108 * s, 0.103, 0.002), 0.033, 0.026, 18), who ? [0.04, 0.13, 0.09, 0.4, 0] : BLACK]);
  }
  out.push([new THREE.TorusGeometry(0.098, 0.008, 8, 28, Math.PI).scale(1, 1.28, 1.9).translate(0, 0.11, 0.004), BLACK]);
  out.push([hose([[-0.098, 0.085, -0.02], [-0.085, 0.055, -0.075], [-0.03, 0.043, -0.108]], 0.003), BLACK], [ball(0.012, 0.009, 0.009, -0.018, 0.043, -0.110), CUSHION]);
  return out;
}

function hand(who, s) {
  const skin = SKIN[who], out = [[ball(0.036, 0.02, 0.043, 0, 0, 0), skin]];
  // Fingers closed round something in front, thumb inside.
  for (let i = 0; i < 4; i++) out.push([hose([[-0.027 + i * 0.018, 0.006, -0.03], [-0.027 + i * 0.018, 0.012, -0.062], [-0.025 + i * 0.017, -0.012, -0.07], [-0.024 + i * 0.016, -0.026, -0.052]], 0.0088), skin]);
  out.push([hose([[-0.028 * s, 0, -0.01], [-0.042 * s, -0.012, -0.035], [-0.026 * s, -0.024, -0.056]], 0.0095), skin]);
  return out;
}

export class CessnaPeople {
  constructor(model, frame, random = Math.random) {
    this.random = random;
    this.space = cabinSpace(model, frame, 'people aboard');
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 0.6 });
    this.material.onBeforeCompile = looks;
    this.material.customProgramCacheKey = () => 'cessna-people';
    this.people = [0, 1].map((who) => this.person(who));
    this.yokes = this.takeYokes(model, frame);
    this.a = V(0, 0, 0);
    this.b = V(0, 0, 0);
    this.c = V(0, 0, 0);
    this.x = V(0, 0, 0);
    this.reset();
  }
  mesh(list, parent) {
    const m = new THREE.Mesh(merge(list), this.material);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  person(who) {
    const body = new THREE.Group();
    body.position.x = who ? SEAT : -SEAT;
    this.space.add(body);
    this.mesh(trunk(who), body);
    const neck = new THREE.Group();
    neck.position.set(0, 0.262, 0.07);
    neck.rotation.order = 'YXZ';
    body.add(neck);
    this.mesh(head(who), neck);
    const arms = [-1, 1].map((s) => {
      // Sleeves end above the elbow: this is a summer's flight.
      const upper = this.mesh([...limb(V(0, 0, 0), V(0, 0, -REACH[0]), 0.054, 0.043)].map((g) => [g, SHIRT[who]]), body),
        lower = this.mesh([...limb(V(0, 0, 0), V(0, 0, 0.035 - REACH[1]), 0.04, 0.027)].map((g) => [g, SKIN[who]]), body);
      return { s, upper, lower, palm: this.mesh(hand(who, s), body), shoulder: V(0.19 * s, 0.128, 0.09), at: V(0.12 * s, -0.17, -0.2), goal: V(0, 0, 0) };
    });
    let phone = null;
    if (who) {
      phone = this.mesh([[new THREE.BoxGeometry(0.15, 0.075, 0.009), BLACK]], body);
      phone.visible = false;
    }
    return { who, body, neck, arms, phone, turn: 0, nod: 0, goalTurn: 0, goalNod: 0, left: 0, doing: 'look' };
  }
  // The model's own yokes, hung so that they turn. The flight deck view has a copy of them.
  takeYokes(model, frame) {
    const space = cabinSpace(model, frame, 'cabin controls'), out = [];
    model.updateMatrixWorld(true);
    for (const [name, x] of [['Cessna_Interior_Steering_MAT_0_', -YOKE[0]], ['Cessna_Interior_Steering_MAT_0001_', YOKE[0]]]) {
      let node = null;
      model.traverse((o) => (node ??= o.name.startsWith(name) ? o : null));
      if (!node) continue;
      const pivot = new THREE.Group();
      pivot.position.set(x, YOKE[1], YOKE[2]);
      space.add(pivot);
      pivot.updateMatrixWorld(true);
      pivot.attach(node);
      out.push(pivot);
    }
    return out;
  }
  reset() {
    this.clock = this.random() * 60;
    this.roll = this.pull = 0;
    for (const p of this.people) p.left = 0;
  }
  // What each of them does next, and for how long.
  decide(p, s, busy) {
    const r = this.random(), out = p.who ? 1 : -1;
    p.left = 1 + this.random() * 2.5;
    p.doing = 'look';
    if (!p.who) {
      if (r < (busy ? 0.30 : 0.45)) [p.goalTurn, p.goalNod] = [(this.random() - 0.35) * 0.35, -0.42]; // instruments
      else if (r < (busy ? 0.85 : 0.65)) [p.goalTurn, p.goalNod] = [(this.random() - 0.5) * 0.3, -0.05]; // ahead
      else if (r < 0.86) [p.goalTurn, p.goalNod] = [out * -(0.7 + this.random() * 0.6), -0.1 + this.random() * 0.12];
      else [p.goalTurn, p.goalNod, p.left] = [-0.95, -0.02, 2 + this.random() * 3]; // the friend is talking
      return;
    }
    if (busy || r < 0.35) [p.goalTurn, p.goalNod] = [(this.random() - 0.5) * 0.7, -0.1];
    else if (r < 0.62) [p.goalTurn, p.goalNod, p.left] = [-(0.8 + this.random() * 0.5), -0.28 * this.random(), 3 + this.random() * 5];
    else if (r < 0.78) [p.goalTurn, p.goalNod, p.left] = [0.95, 0, 2 + this.random() * 4];
    else if (r < 0.90) [p.doing, p.goalTurn, p.goalNod, p.left] = ['picture', -0.95, -0.08, 5 + this.random() * 5];
    else [p.doing, p.goalTurn, p.goalNod, p.left] = ['point', -0.35, -0.1, 2 + this.random() * 1.5];
  }
  // Two bones between the shoulder and a hand, with the elbow hanging down and out.
  bend(arm) {
    const { a, b, c, x } = this, [one, two] = REACH;
    a.subVectors(arm.at, arm.shoulder);
    const far = clamp(a.length(), 0.12, one + two - 0.004);
    a.normalize();
    const along = (one * one - two * two + far * far) / (2 * far), high = Math.sqrt(Math.max(0, one * one - along * along));
    b.set(arm.s * 0.45, -1, 0.25).addScaledVector(a, -b.dot(a)).normalize();
    c.copy(arm.shoulder).addScaledVector(a, along).addScaledVector(b, high); // elbow
    const aim = (mesh, from, to) => {
      mesh.position.copy(from);
      mesh.quaternion.setFromUnitVectors(FORE, x.subVectors(to, from).normalize());
    };
    aim(arm.upper, arm.shoulder, c);
    b.copy(arm.shoulder).addScaledVector(a, far);
    aim(arm.lower, c, b);
    arm.palm.position.copy(b);
    arm.palm.quaternion.copy(arm.lower.quaternion);
  }
  update(s, dt) {
    const seen = !s.crashed;
    this.space.visible = seen;
    if (!seen) return;
    this.clock += dt;
    const ease = (rate) => 1 - Math.exp(-dt * rate),
      low = (s.agl ?? 1e9) < 150 || s.grounded,
      moving = !s.grounded || (s.groundSpeed || 0) > 2,
      busy = low && moving;
    const roll = clamp(Number(s.aileron) || 0, -1, 1), pull = clamp(Number(s.elevator) || 0, -1, 1);
    this.roll += (roll * 1.15 - this.roll) * ease(14);
    this.pull += (pull * 0.055 - this.pull) * ease(14);
    for (const y of this.yokes) {
      y.rotation.z = -this.roll;
      y.position.z = YOKE[2] + this.pull;
    }
    for (const p of this.people) {
      p.left -= dt;
      if (p.left < 0) this.decide(p, s, busy);
      // Look into the turn before anything else.
      const turning = !p.who && Math.abs(s.roll || 0) > 12 && p.left < 2;
      const turn = turning ? -Math.sign(s.roll) * 0.75 : p.goalTurn, nod = turning ? 0.04 : p.goalNod;
      p.turn += (turn - p.turn) * ease(5.5);
      p.nod += (nod - p.nod) * ease(5.5);
      const breath = Math.sin(this.clock * 1.5 + p.who * 2);
      // Heads stay a little more level than the aircraft.
      p.neck.rotation.set(p.nod + 0.012 * breath, p.turn, clamp(((s.roll || 0) * Math.PI) / 180 * 0.22, -0.2, 0.2));
      p.body.rotation.y = p.turn * 0.08;
      p.body.position.y = 0.002 * breath;
      for (const arm of p.arms) {
        const { goal, s: hand1 } = arm;
        // Resting on the thighs.
        goal.set(0.105 * hand1, -0.135, -0.235);
        if (!p.who) {
          const grip = (g) => {
            // The horns of the yoke, turned with it. The seat is a little outboard of the shaft.
            const x = 0.118 * hand1, y = 0.03;
            goal.set(SEAT - YOKE[0] + x * Math.cos(this.roll) + y * Math.sin(this.roll), YOKE[1] - x * Math.sin(this.roll) + y * Math.cos(this.roll), YOKE[2] + 0.115 + this.pull + g);
          };
          if (hand1 < 0) {
            if (moving || s.rpm > 0.1) grip(0);
          } else if (busy) goal.set(SEAT + 0.002, -0.045, -0.44 + (1 - clamp(Number(s.throttle) || 0, 0, 1)) * 0.055);
          else if (Math.abs(roll) + Math.abs(pull) > 0.35) grip(0);
        } else if (p.doing === 'picture') goal.set(0.13 + 0.07 * hand1, 0.33, -0.26);
        else if (p.doing === 'point' && hand1 > 0) goal.set(0.20, 0.30, -0.42);
        arm.at.lerp(goal, ease(p.who ? 3.5 : 9));
        this.bend(arm);
      }
      if (p.phone) {
        const [l, r] = p.arms;
        p.phone.visible = p.doing === 'picture' && l.at.y > 0.15;
        p.phone.position.lerpVectors(l.palm.position, r.palm.position, 0.5).add(this.x.set(0, 0.02, -0.055));
        p.phone.rotation.y = -0.35;
      }
    }
  }
  dispose() {
    this.space.traverse((o) => o.geometry?.dispose());
    this.material.dispose();
  }
}
const FORE = V(0, 0, -1);
