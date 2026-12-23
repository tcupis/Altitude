import * as THREE from 'three';
import * as kit from './aircraft.js';
import { FACE, INK } from './deck-parts.js';

// The A380 overhead panel: three columns, with fire, hydraulics, fuel, electrics, air
// and lighting down the centre in that order from aft to forward. Positions are read
// off a drawing 942 x 1770 units in size and scaled to metres. Buttons without a
// system behind them in the simulator are plain black caps.
const K = 0.00071,
  W = 942 * K,
  H = 1770 * K,
  GREEN = '#54c46a';
const X = (v) => (v - 575) * K,
  Y = (v) => (925 - v) * K;

export function overhead({ centre, M, live, wiping, frame, plate, push, blank, knob, round, controls, animators, radioScreen }) {
  const { LIT } = kit;
  const OH = frame(centre, 0.585, 0.03, 1.33);
  kit.slab(OH.s, -W / 2 - 0.075, W / 2 + 0.075, -H / 2 - 0.012, H / 2 + 0.06, -0.08, -0.012, M.trim);
  kit.slab(OH.s, -W / 2 - 0.006, W / 2 + 0.006, -H / 2 - 0.006, H / 2 + 0.006, -0.02, -0.0005, M.trim);
  // Down each side of the panel runs a padded rail to hold on to, with a map light on it.
  for (const side of [-1, 1]) {
    const x = side * (W / 2 + 0.03);
    kit.rod(OH.s, new THREE.Vector3(x, -0.42, 0.012), new THREE.Vector3(x, 0.4, 0.012), 0.011, M.padded);
    for (const y of [-0.42, 0, 0.4]) kit.box(OH.s, 0.024, 0.03, 0.03, x, y, 0, M.trim);
    kit.cylinder(OH.s, 0.0095, 0.0105, 0.018, x, -0.2, 0.026, M.grey, 20).rotation.x = Math.PI / 2;
  }
  const words = [],
    shapes = [];
  const say = (text, x, y, mm = 3.1, align) => words.push([text, X(x), Y(y), mm < 3.2 ? mm * 1.32 : mm * 1.1, align]);
  const says = (list, mm) => list.forEach(([text, x, y]) => say(text, x, y, mm));
  /** A labelled button: live when it has an action, otherwise only its black cap. */
  const key = (label, x, y, live, mm) => {
    if (label) say(label, x, y - 24 - (label.includes('\n') ? 5 : 0), mm);
    if (live) push(OH, { name: label.replace('\n', ' '), ...live, x: X(x), y: Y(y) });
    else blank(OH, X(x), Y(y));
  };
  const keys = (list, y, mm) => list.forEach(([label, x]) => key(label, x, y, null, mm));
  const blanks = (list, y) => list.forEach((x) => blank(OH, X(x), Y(y)));
  const button = (x, y, r = 0.0085) => round(OH, r, 0.006, X(x), Y(y), M.cap);
  const fault = (name) => (s) => Boolean(s.failures?.[name]);
  /** A button under a dark red guard, which is a frame with bars rather than a lid. */
  const guard = (x, y, w = 36, h = 36) => {
    const [cx, cy, gw, gh] = [X(x), Y(y), w * K, h * K];
    kit.box(OH.s, gw, gh, 0.004, cx, cy, 0.002, M.bezel);
    kit.box(OH.s, gw * 0.8, gh * 0.8, 0.007, cx, cy, 0.005, M.cap);
    for (const t of [-0.5, 0, 0.5]) {
      kit.box(OH.s, 0.0024, gh, 0.0026, cx + t * (gw - 0.0024), cy, 0.0125, M.red);
      kit.box(OH.s, gw, 0.0024, 0.0026, cx, cy + t * (gh - 0.0024), 0.0125, M.red);
    }
    for (const t of [-0.5, 0.5]) kit.box(OH.s, 0.0022, gh, 0.012, cx + t * (gw - 0.0022), cy, 0.006, M.red);
  };
  /** The fire buttons are shut under solid flaps with a tab to lift them by. */
  const flap = (x, y, w, h) => {
    const [cx, cy, gw, gh] = [X(x), Y(y), w * K, h * K];
    kit.box(OH.s, gw + 0.003, gh + 0.003, 0.003, cx, cy, 0.0015, M.bezel);
    kit.box(OH.s, gw, gh, 0.006, cx, cy, 0.004, M.red);
    kit.box(OH.s, gw * 0.62, 0.005, 0.006, cx, cy + gh / 2 - 0.004, 0.0075, M.bezel);
    round(OH, 0.0056, 0.007, cx, cy - gh / 2 - 0.0015, M.red, 20);
    round(OH, 0.0024, 0.0074, cx, cy - gh / 2 - 0.0025, M.bezel, 14);
    for (const t of [-0.42, 0.42]) round(OH, 0.0022, 0.0078, cx + t * gw, cy, M.metal, 10);
  };
  const dial = (x, y, r) => knob(OH, { x: X(x), y: Y(y), ...(r && { r }) });
  const group = (x0, y0, x1, y1, name) => shapes.push((p) => p.group(X(x0), Y(y1), X(x1), Y(y0), name, true));

  // ---- Panel seams ------------------------------------------------------------
  shapes.push((p) => {
    for (const x of [333, 817]) p.seam(X(x), Y(40), X(x), Y(1810));
    for (const y of [367, 576, 766, 917, 1247, 1583]) p.seam(X(333), Y(y), X(817), Y(y));
    for (const y of [248, 494, 772, 833, 1130]) p.seam(X(106), Y(y), X(333), Y(y));
    for (const y of [240, 362, 738, 833, 1124]) p.seam(X(817), Y(y), X(1045), Y(y));
  });

  // ---- Centre column: maintenance ----------------------------------------------
  // The electric hydraulic pumps live here, under GND HYD.
  says([['GND HYD', 586, 375], ['OXYGEN', 367, 375], ['FUEL', 388, 441], ['BAT', 741, 441]], 3.8);
  says([['GREEN', 511, 378], ['YELLOW', 670, 378]], 2.8);
  blanks([368, 410], 415);
  for (const [x, action, name, f] of [[458, 'greenPump', 'ELEC PMP A', 'green'], [616, 'yellowPump', 'ELEC PMP A', 'yellow']]) key(name, x, 412, { action, name: f + ' electric pump', lower: 'ON', upper: 'FAULT', upperOn: fault(f) }, 2.5);
  blanks([491, 534, 567, 649, 692, 725], 412);
  blanks([369, 411, 462, 510], 479);
  dial(704, 470);
  // Battery voltage in red figures.
  const volts = kit.canvas(96, 48);
  kit.box(OH.s, 0.034, 0.018, 0.004, X(770), Y(472), 0.002, M.bezel);
  kit.flatPlane(OH.d, 0.028, 0.013, X(770), Y(472), 0.0044, new THREE.MeshBasicMaterial({ map: volts.texture, toneMapped: false }));
  const charge = (s) => (s.battery ? (23.6 + 4.6 * Math.min(1, Math.max(0, s.batteryCharge ?? 1))).toFixed(1) : '00.0');
  live(10, 6, volts, charge, (ctx, s) => {
    ctx.fillStyle = '#0c0605';
    ctx.fillRect(0, 0, 96, 48);
    kit.text(ctx, charge(s), 74, 26, 30, '#ff5a3c', 'right', 'bold');
    kit.text(ctx, 'V', 90, 20, 14, '#ff5a3c', 'right', 'bold');
  });
  says([['ENG  FADEC GND PWR', 432, 513], ['MAINT', 535, 513], ['AVIONICS', 608, 513], ['AIR', 715, 513]], 3);
  blanks([381, 415, 448, 482, 534, 672, 714, 760], 548);
  key('', 608, 548, { action: 'avionics', name: 'Avionics', lower: 'ON', upper: 'FAULT', upperOn: fault('avionics') });
  round(OH, 0.02, 0.004, X(399), Y(619), M.grey, 28);
  blank(OH, X(466), Y(619));
  round(OH, 0.03, 0.022, X(575), Y(675), M.trim, 30, 0.034);
  for (const [x, y] of [[219, 152], [932, 170]]) round(OH, 0.026, 0.004, X(x), Y(y), M.trim, 28);

  // ---- Fire ---------------------------------------------------------------------
  group(354, 768, 802, 914, 'FIRE');
  [410, 509, 641, 739].forEach((x, i) => {
    say('ENG ' + (i + 1), x, 780, 4.6);
    flap(x, 818, 88, 52);
    const lamp = new THREE.MeshBasicMaterial({ map: kit.legendTexture('FIRE', 1.8, 'bold'), transparent: true, toneMapped: false, color: LIT.dim.clone() });
    kit.flatPlane(OH.d, 0.036, 0.02, X(x), Y(818), 0.0066, lamp);
    animators.push((s) => lamp.color.copy(s.failures?.['engineFire' + (i + 1)] ? LIT.red : LIT.dim));
    key('AGENT 1', x - 24, 886, null, 2.5);
    key('AGENT 2', x + 22, 886, null, 2.5);
  });
  button(575, 880, 0.009);
  say('TEST', 575, 860, 2.6);

  // ---- Hydraulics ------------------------------------------------------------------
  group(350, 920, 804, 1002, 'HYD');
  says([['GREEN', 463, 930], ['YELLOW', 689, 930]], 3.8);
  [[376, 441, 409], [482, 548, 515], [602, 667, 634], [708, 775, 742]].forEach(([a, b, m], i) => {
    say('ENG ' + (i + 1), m, 948, 3);
    for (const [x, l] of [[a, 'A'], [b, 'B']]) {
      say(l, x, 947, 2.6);
      key('', x, 968, { action: 'hyd', name: 'Engine ' + (i + 1) + ' pump ' + l, lower: 'OFF', upper: 'FAULT', upperOn: fault('hydraulic') });
    }
    guard(m, 979, 34, 34);
  });

  // ---- Fuel --------------------------------------------------------------------------
  for (const x of [344, 806]) [...'FUEL'].forEach((c, i) => say(c, x, 1100 + i * 15, 7));
  [[434, 1043], [527, 1030], [623, 1030], [716, 1043]].forEach(([x, y], i) => key('CROSSFEED ' + (i + 1), x, y, { action: 'crossfeed', lower: 'ON', upper: 'OPEN', upperColor: 'green', upperOn: (s) => s.crossfeed }, 2.5));
  says([['(1)', 396, 1030], ['(2)', 490, 1018], ['(3)', 661, 1018], ['(4)', 754, 1030]], 5);
  [[387, 420], [480, 513], [639, 672], [731, 765]].forEach(([a, b], i) => {
    say('FEED TK ' + (i + 1), (a + b) / 2, 1065, 2.6);
    key('MAIN', a, 1097, { action: 'pump', name: 'Feed tank ' + (i + 1) + ' main pump', lower: 'OFF', upper: 'FAULT', upperOn: fault('fuel') }, 2.5);
    key('STBY', b, 1097, null, 2.5);
  });
  says([['L OUTR', 372, 1124], ['L MID TK', 429, 1124], ['L INR TK', 502, 1124], ['R INR TK', 646, 1124], ['R MID TK', 720, 1124], ['R OUTR', 778, 1124]], 2.5);
  blanks([372, 413, 446, 486, 518, 631, 663, 704, 736, 778], 1150);
  key('OUTR TK XFR', 376, 1210, null, 2.4);
  key('L TK XFR', 437, 1210, { action: 'transferLeft', name: 'Transfer to left tanks', lower: 'ON' }, 2.4);
  key('INR TK XFR', 499, 1210, null, 2.4);
  key('R TK XFR', 649, 1210, { action: 'transferRight', name: 'Transfer to right tanks', lower: 'ON' }, 2.4);
  say('TRIM TK', 575, 1186, 2.8);
  blanks([552, 597], 1212);
  key('FUEL SUPPLY', 708, 1210, { action: 'fuel', name: 'Fuel supply', lower: 'ON', indicator: (s) => s.fuelOn, upper: 'LO PR', upperOn: (s) => s.fuelOn && !s.pump }, 2.4);

  // ---- Electrics ------------------------------------------------------------------------
  group(352, 1254, 800, 1434, 'ELEC');
  for (const [l, x] of [['BAT 1', 378], ['ESS BAT', 416], ['BAT 2', 457], ['APU BAT', 495]]) key(l, x, 1296, { action: 'battery', name: 'Batteries', lower: 'OFF', upper: 'FAULT', upperOn: fault('electrical') }, 2.5);
  keys([['ELMU', 575], ['PAX SYS', 655], ['GALLEY', 694], ['COMM', 741], ['', 772]], 1296, 2.5);
  say('AC ESS FEED', 615, 1276, 2.4);
  guard(615, 1307);
  keys([['EXT 1', 377], ['EXT 2', 461], ['EXT 3', 689], ['EXT 4', 772]], 1368, 2.5);
  key('BUS TIE', 575, 1357, null, 2.7);
  keys([['APU GEN A', 550], ['APU GEN B', 601]], 1404, 2.4);
  [[393, 426], [475, 509], [642, 675], [724, 758]].forEach(([d, g], i) => {
    guard(d, 1413);
    say('DRIVE', d - 4, 1391, 2.3);
    key('GEN ' + (i + 1), g, 1414, { action: 'alternator', name: 'Generator ' + (i + 1), lower: 'OFF', upper: 'FAULT', upperOn: fault('electrical') }, 2.5);
  });
  shapes.push((p) => {
    const run = (points, mm = 0.8, colour = GREEN) => p.line(points.map(([x, y]) => [X(x), Y(y)]), mm, colour);
    run([[410, 1329], [410, 1317], [742, 1317], [742, 1329]]);
    for (const [a, b] of [[434, 470], [518, 634], [682, 718]]) run([[a, 1336], [b, 1336]]);
    for (const [x, n] of [[410, 1], [494, 2], [658, 3], [742, 4]]) {
      run([[x, 1384], [x, 1343]], 1);
      p.box(X(x), Y(1336), 46 * K, 13 * K, FACE, INK, 0.0005);
      p.text('AC BUS ' + n, X(x), Y(1336), 2.9);
    }
    // Hydraulic systems, fuel feeds and bleed air.
    run([[396, 938], [530, 938]], 1.2);
    run([[622, 938], [756, 938]], 1, INK);
    run([[404, 1054], [748, 1054]]);
    for (const x of [404, 496, 655, 748]) run([[x, 1054], [x, 1040]], 1);
    run([[407, 1526], [757, 1526]]);
    for (const [x, pack] of [[407, 425], [472, 456], [691, 708], [757, 740]]) run([[x, 1538], [x, 1508], [pack, 1508]], 1);
  });

  // ---- Air --------------------------------------------------------------------------------
  group(352, 1440, 800, 1580, 'AIR');
  says([['AIR FLOW', 386, 1452], ['CKPT', 489, 1449], ['CABIN', 670, 1449], ['XBLEED', 620, 1504]], 2.8);
  dial(386, 1484);
  dial(489, 1474);
  dial(670, 1474);
  dial(620, 1549);
  keys([['HOT AIR 1', 440], ['RAM AIR', 607], ['HOT AIR 2', 724]], 1467, 2.4);
  keys([['PACK 1', 440], ['PACK 2', 724]], 1506, 2.6);
  key('CAB AIR\nEXTRACT', 771, 1474, null, 2.2);
  for (const [x, n] of [[406, 1], [472, 2], [691, 3], [757, 4]]) key('ENG ' + n + ' BLEED', x, 1559, { action: 'bleed', lower: 'OFF', upper: 'FAULT', upperOn: fault('pressurisation') }, 2.4);
  key('APU BLEED', 554, 1559, null, 2.4);

  // ---- Anti-ice, engine start, cabin pressure ------------------------------------------------
  says([['ANTI ICE', 459, 1595], ['ENG START', 576, 1595], ['CABIN PRESS', 711, 1595]], 3.8);
  for (const [l, x, y] of [['WING', 372, 1653], ['ENG 1', 411, 1653], ['ENG 2', 444, 1648], ['ENG 3', 478, 1648], ['ENG 4', 511, 1653]]) key(l, x, y, { action: 'antiIce', name: l + ' anti-ice', lower: 'ON', upper: 'FAULT', upperOn: fault('icing') }, 2.5);
  says([['NORM', 575, 1611], ['CRANK', 545, 1623], ['IGN\nSTART', 608, 1623]], 2.6);
  knob(OH, { action: 'start', name: 'Engine start selector', x: X(575), y: Y(1645), r: 0.0115, depth: 0.018, indicator: (s) => s.engineStarting?.some(Boolean), angles: [0, -0.8] });
  says([['CABIN ALT', 664, 1609], ['CABIN V/S', 759, 1609]], 2.4);
  dial(643, 1650);
  dial(784, 1652);
  keys([['MODE', 684], ['MODE', 739]], 1645, 2.4);

  // ---- Lights, signs, APU ------------------------------------------------------------------------
  says([['EXT LT', 448, 1684], ['APU', 574, 1677], ['INT LT', 671, 1677]], 3.8);
  const toggle = (label, x, y, action, name, indicator, low = 'OFF', high = 'ON') => {
    say(label, x, y - 20 - (label.includes('\n') ? 2 : 0), 2.5);
    say(high, x + 14, y - 10, 2.1, 'left');
    say(low, x + 14, y + 14, 2.1, 'left');
    kit.toggleSwitch(OH, M, controls, { action, name, x: X(x), y: Y(y), size: 0.85, indicator });
  };
  toggle('STROBE', 375, 1713, 'strobes', 'Strobe lights', undefined, 'OFF', 'AUTO');
  toggle('BEACON', 423, 1713, 'beacon', 'Beacon lights');
  toggle('NAV', 473, 1713, 'lights', 'Navigation lights');
  toggle('LOGO', 520, 1713, 'logoLights', 'Logo lights');
  toggle('WING', 375, 1771, 'wingLights', 'Wing scan lights');
  toggle('RWY TURN\nOFF', 423, 1771, 'landingLights', 'Runway turn-off lights');
  toggle('LAND', 473, 1771, 'landingLights', 'Landing lights');
  toggle('NOSE', 520, 1771, 'landingLights', 'Nose light', undefined, 'OFF', 'T.O');
  key('MASTER SW', 574, 1708, { action: 'apu', name: 'APU master switch', lower: 'ON', upper: 'FAULT', upperOn: (s) => s.failures?.electrical && s.apu }, 2.5);
  say('START', 574, 1748, 2.5);
  const start = push(OH, { name: 'APU start', x: X(574), y: Y(1770), lower: 'ON', upper: 'AVAIL', upperColor: 'green', upperOn: (s) => s.apuRpm > 0.85 });
  animators.push((s) => start.apply(Boolean(s.apu && s.apuRpm < 0.85), false, 0, s));
  toggle('STBY\nCOMPASS', 617, 1713, undefined, 'Standby compass light', () => false);
  toggle('DOME', 665, 1713, 'cabinLights', 'Dome and cabin lights', undefined, 'OFF', 'BRT');
  toggle('ANN LT', 712, 1713, undefined, 'Annunciator lights', () => true, 'DIM', 'BRT');
  say('DITCHING', 770, 1681, 2.4);
  guard(770, 1704);
  say('SIGNS', 701, 1738, 3.4);
  toggle('SEAT BELTS', 628, 1773, 'seatBelts', 'Seat belt signs');
  toggle('NO MOBILE', 681, 1773, undefined, 'No mobile signs', () => true);
  toggle('EMER EXIT', 766, 1773, undefined, 'Emergency exit lights', () => true, 'OFF', 'ARM');

  // ---- Left column -----------------------------------------------------------------------------------
  // Reset buttons, like small circuit breakers.
  says([['RESET', 218, 502], ['RESET', 930, 369]], 4.4);
  for (const [x0, y0, dy] of [[141, 543, 47], [853, 415, 45.6]])
    for (let j = 0; j < 5; j++) for (let i = 0; i < 6; i++) round(OH, 0.0082, 0.011, X(x0 + i * 31.3), Y(y0 + j * dy), M.cap, 14, 0.0086);
  [['PACK 1', 'CPCS', 'AVS', 'VCS', 'TCS 1', 'TCS 2'], ['SCS 1', 'ATC', 'FMC-A', 'FMC-C', 'SLATS', 'FLAPS'], ['ROUTER', 'TR 1', 'ESS TR', 'AESU', 'FWS', 'GCU'], ['FQMS', 'LGCIS', 'BSCS', 'SDF 1', 'SDF 3', 'AICU'], ['CIDS 1', 'CIDS 3', '', '', 'ENG 2', 'ENG 4']].forEach((r, j) => {
    r.forEach((l, i) => {
      say(l, 141 + i * 31.3, 521 + j * 47, 2.1);
      say(l.replace('1', '2'), 853 + i * 31.3, 394 + j * 45.6, 2.1);
    });
  });
  say('ELT', 195, 785, 3.4);
  guard(268, 805, 50, 46);
  say('APU', 220, 847, 5);
  flap(220, 884, 88, 46);
  key('AGENT', 296, 895, null, 2.5);
  say('ADIRS', 219, 930, 4);
  [[156, 945, 999, 1], [220, 968, 1021, 3], [283, 945, 999, 2]].forEach(([x, b, k, n]) => {
    key('IR ' + n, x, b, null, 2.6);
    dial(x, k, 0.0105);
    say('OFF', x - 24, k - 12, 2.1);
    say('ATT', x + 25, k - 12, 2.1);
  });
  for (const [x, y, n] of [[156, 1052, 1], [220, 1076, 3], [283, 1052, 2]]) key('ADR ' + n, x, y, null, 2.6);
  key('PROBE & WINDOW\nHEAT', 280, 1108, { action: 'windowHeat', name: 'Probe and window heat', lower: 'ON', upper: 'FAULT', upperOn: (s) => s.windowHeat && !s.electrical }, 2.3);
  says([['F/CTL', 214, 1137], ['FUEL', 220, 1205], ['EVAC', 227, 1274], ['CALLS', 231, 1532]], 3.5);
  keys([['PRIM 1', 145], ['SEC 1', 186], ['PRIM 3', 237], ['SEC 3', 277]], 1174, 2.5);
  key('OUTR TK\nXFR', 187, 1242, null, 2.3);
  say('JETTISON', 258, 1217, 2.5);
  for (const x of [238, 277]) guard(x, 1242);
  say('RCDR', 146, 1279, 2.8);
  blank(OH, X(146), Y(1305));
  guard(188, 1307);
  button(225, 1305);
  kit.toggleSwitch(OH, M, controls, { name: 'Evacuation signal', x: X(267), y: Y(1302), size: 0.8, indicator: () => true });
  says([['EMER ELEC PWR', 235, 1337], ['ENTERTAINMENT', 200, 1410], ['OXYGEN', 237, 1463]], 3);
  key('EMER GEN', 232, 1381, null, 2.4);
  guard(277, 1380, 34, 42);
  keys([['CWS', 141], ['IFEC', 229], ['NSS', 273]], 1439, 2.4);
  keys([['CREW', 141], ['PAX', 233]], 1506, 2.4);
  guard(192, 1502, 34, 42);
  for (const [x, y, l] of [[151, 1568, 'FWD'], [184, 1568, 'MAIN'], [237, 1566, 'ALL'], [175, 1624, 'MECH'], [213, 1624, 'UPPER'], [243, 1624, 'MAIN'], [281, 1622, 'PURS']]) {
    button(x, y);
    say(l, x, y - 19, 2.3);
  }
  guard(281, 1564);

  // ---- Right column ----------------------------------------------------------------------------------
  say('CVR', 930, 748, 3.4);
  round(OH, 0.013, 0.008, X(931), Y(780), M.metal, 20);
  button(856, 782, 0.006);
  button(1005, 780, 0.006);
  key('NSS DATA', 860, 712, null, 2.4);
  key('CAMERA', 954, 660, null, 2.5);
  // Third radio panel.
  shapes.push((p) => p.box(X(931), Y(976), 208 * K, 282 * K, '#39444d', '#20272d', 0.004));
  radioScreen(OH, X(932), Y(911), 148 * K);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) blank(OH, X(853 + i * 25.5), Y(975 + j * 52), 0.0145, 0.011);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) button(929 + i * 23, 975 + j * 18, 0.0056);
  for (const [x, y] of [[853, 1001], [879, 1001], [905, 1001], [853, 1054], [879, 1054], [905, 1054], [931, 1081], [959, 1081], [986, 1081], [1016, 1081], [1009, 986], [997, 1106]]) round(OH, 0.0056, 0.01, X(x), Y(y), M.grey, 12, 0.0062);
  says([['F/CTL', 915, 1137], ['CARGO AIR COND', 944, 1203], ['CARGO SMOKE', 942, 1396], ['VENT', 938, 1508], ['ENG MAN START', 918, 1573]], 3.4);
  keys([['PRIM 2', 895], ['SEC 2', 936]], 1170, 2.5);
  for (const [l, x] of [['FWD', 878], ['BULK', 994]]) {
    say(l, x, 1216, 2.6);
    key('ISOL VALVES', x, 1250, null, 2.3);
    say('TEMP REGUL', x, 1279, 2.3);
    dial(x, 1307);
  }
  key('HEATER', 993, 1365, null, 2.5);
  guard(876, 1431);
  guard(1007, 1434);
  blank(OH, X(936), Y(1430));
  keys([['AVNCS', 876], ['EXTRACT', 916], ['CAB FANS', 966], ['COOLG', 1008]], 1542, 2.2);
  for (const [x, y] of [[853, 1612], [889, 1602], [924, 1602], [959, 1612], [1005, 1602]]) blank(OH, X(x), Y(y));

  // ---- Wipers: one selector for each pilot, turning together. The simulator can also work
  // them by itself; the knob then shows what it has chosen  -----------------------------------------------
  for (const [x, y] of [[217, 1692], [932, 1692]]) {
    say('WIPER', x, y - 46, 4);
    says([['OFF', x, y - 31], ['SLOW', x + 34, y - 18], ['FAST', x + 33, y + 18]], 2.7);
    const pivot = new THREE.Group(),
      mat = kit.satin(0xb9c0c5, 0.5, 0.1);
    pivot.position.set(X(x), Y(y), 0);
    OH.d.add(pivot);
    const body = kit.cylinder(pivot, 0.0115, 0.0125, 0.008, 0, 0, 0.004, mat, 22);
    body.rotation.x = Math.PI / 2;
    const fin = kit.box(pivot, 0.0065, 0.026, 0.014, 0, 0, 0.014, mat),
      mark = kit.box(pivot, 0.0016, 0.011, 0.001, 0, 0.006, 0.0215, M.cap);
    kit.tagAction('wipers', 'Wipers', body, fin, mark);
    controls.push({
      action: 'wipers',
      mat,
      cap: body,
      set(on, highlight, pulse, s) {
        pivot.rotation.z += ([0, 0, -1.05, -2.1][s.wipers || (wiping() ? 1 + wiping() : 0)] - pivot.rotation.z) * 0.3;
        kit.glowCap(mat, highlight, pulse);
      },
    });
  }

  plate(OH, W, H, 2200, (p) => {
    for (const draw of shapes) draw(p);
    for (const [text, x, y, mm, align] of words) p.text(text, x, y, mm, align);
  }, { z: 0.0004 });
}
