// The flight guide: which phase the flight is in, the next step to suggest, and why a control
// does nothing just now. `game` is the Game in main.js.
const rnd = Math.round;
const kbd = (x) => '<kbd>' + x + '</kbd>';
// Flight phases shown in the top bar and the guide card.
export const phases = ['Start-up', 'Taxi', 'Takeoff', 'Climb', 'Cruise', 'Descent', 'Approach', 'Landing', 'Parked'];

// Names of the failures, as the guide and the Systems panel show them.
export const faultLabels = {
  engine1: 'Engine 1',
  engine2: 'Engine 2',
  engine3: 'Engine 3',
  engine4: 'Engine 4',
  engineFire1: 'Engine fire',
  fuel: 'Fuel loss',
  hydraulic: 'Hydraulics',
  green: 'Green circuit',
  yellow: 'Yellow circuit',
  pressurisation: 'Cabin pressure',
  electrical: 'Electrical',
  pitot: 'Pitot',
  flaps: 'Flaps',
  gear: 'Landing gear',
  icing: 'Icing',
};

export function refusal(game, a) {
  const s = game.s,
    starting = /^start[1-4]?$/.test(a) && (a === 'start' ? !s.engineRunning.every(Boolean) : !s.engineRunning[a.slice(5) - 1]);
  if (a === 'gear' && game.jet && s.grounded) return 'The gear is locked down on the ground.';
  if (a === 'reverse' && game.fighter) return 'The F-16 has no reverse thrust. Hold the nose up after landing, then brake.';
  if ((a === 'flapsUp' || a === 'flapsDown') && game.fighter) return 'The flaps of the F-16 follow the gear handle by themselves.';
  if (a === 'reverse' && game.jet && !s.grounded) return 'Reverse thrust works only on the ground.';
  if (starting && !s.engineStarting.some(Boolean)) {
    const need = !s.battery
      ? 'the battery on'
      : !s.fuelOn
        ? 'the fuel supply open'
        : game.jet && !s.pump
          ? 'the fuel pumps on'
          : !game.jet && !(s.mixture > 0)
            ? 'the mixture rich'
            : game.jet && s.apuRpm < 0.83 && !s.engineRunning.some(Boolean)
              ? game.fighter ? 'the jet fuel starter running' : 'the APU running'
              : '';
    if (need) return 'Starting needs ' + need + ' first.';
  }
  return '';
}

export function guideStep(game) {
  const s = game.s,
    vr = game.flight.spec.vr,
    // On a touch screen there are no keys to name.
    touch = game.touch?.active,
    steer = game.touch?.tilting ? 'tilt left or right' : 'move the stick left or right';
  if (game.shutdown)
    return [
      'Parked',
      'Engines stopped. Restart them, or ' + (touch ? 'tap pause' : 'press ' + kbd('Esc')) + ' to return to the menu.',
      'ready',
      'Restart',
    ];
  if (s.out > 0) return ['Passed out', 'Too many g for too long drained the blood from your head. You come round in ' + Math.ceil(s.out) + ' s.', 'systems', 'Inspect'];
  if (s.gStrain > 0.55) return ['Easy on the stick', 'Your sight is going. Ease off until the g comes down, or you will pass out.'];
  if (s.wreck) return s.soft
    ? ['Sliding', 'The landing gear is not holding the aircraft. Wait for it to come to rest.', 'systems', 'Inspect']
    : ['Out of control', 'The aircraft is breaking up. Wait for it to come to rest.', 'systems', 'Inspect'];
  const told = game.mission?.guide();
  if (told) return told;
  const torn = s.shed?.at(-1);
  if (torn)
    return [
      'Structural damage',
      torn.label + ' has torn off. Keep the speed down, turn gently and land as soon as you can.',
      'systems',
      'Inspect',
    ];
  const burning = s.fire.findIndex((v) => v > 0.02);
  if (burning >= 0 && s.failures['engineFire' + (burning + 1)])
    return [
      'Engine fire',
      game.airliner
        ? 'Engine ' + (burning + 1) + ' is on fire. Use the fire handle in Systems to cut its fuel. Left alone, it will weaken the wing.'
        : game.fighter
          ? 'The engine is on fire. Close the fuel valve in Systems, then glide to a landing. The emergency power unit keeps the controls alive for ten minutes.'
          : 'The engine is on fire. Close the fuel valve in Systems, then glide to a landing.',
      'systems',
      'Inspect',
    ];
  const failure = Object.keys(s.failures).find((k) => s.failures[k]);
  if (failure)
    return [
      'Something has failed',
      (faultLabels[failure] || 'Equipment') + ' has failed. See Systems. Maintain speed, isolate the failed equipment and plan a landing.',
      'systems',
      'Inspect',
    ];
  if (s.grounded && game.touched) {
    if (s.groundSpeed > 8)
      return [
        'Rollout',
        touch
          ? 'Pull the power back and hold <b>Wheel brake</b>.' + (game.airliner ? ' Reverse and speedbrake help you stop.' : game.fighter ? ' The speedbrake helps you stop.' : '')
          : 'Reduce throttle and hold ' + kbd('Space') + ' for wheel brakes.' +
          (game.airliner ? ' Use ' + kbd('X') + ' for spoilers and ' + kbd('R') + ' for reverse.' : game.fighter ? ' Use ' + kbd('X') + ' for the speedbrake.' : ''),
        'idle',
        'Idle power',
      ];
    if (!s.brake)
      return ['Park', touch ? 'Taxi clear of the runway, reduce power and set the parking brake.' : 'Taxi clear with ' + kbd('A') + ' ' + kbd('D') + ', reduce power and press ' + kbd('B') + ' to park.', 'brake', 'Set brake'];
    return ['Secure the aircraft', 'Shut down the engines and switch off power.', 'shutdown', 'Shut down'];
  }
  if (s.grounded) {
    const todo = [
      ['battery', 'Battery', 'Connect electrical power to the aircraft.'],
      ['fuelOn', 'Fuel supply', 'Open the fuel supply valve.', 'fuel'],
      [
        game.jet ? 'pump' : 'mixture',
        game.jet ? 'Fuel pumps' : 'Mixture',
        game.jet ? 'Pressurise the fuel lines.' : 'Move the mixture control to rich.',
      ],
    ];
    if (game.jet && !s.engineRunning.some(Boolean))
      todo.push(game.fighter ? ['apu', 'Jet fuel starter', 'Run the small turbine that spins the engine up.'] : ['apu', 'Auxiliary power', 'Start the APU to supply engine start power.']);
    if (game.jet) todo.push(['hyd', 'Hydraulics', 'Enable powered flight controls.']);
    for (const [key, title, desc, cmd] of todo)
      if (!s[key]) return [title, desc, cmd || key, 'Complete step'];
    if (game.jet && s.apuRpm < 0.83 && !s.engineRunning.some(Boolean))
      return [game.fighter ? 'Starter spinning up' : 'APU starting', 'Wait for ' + (game.fighter ? 'it' : 'the APU') + ' to reach operating speed. ' + rnd(s.apuRpm * 100) + '%'];
    if (!s.engineRunning.every(Boolean))
      return s.engineStarting.some(Boolean)
        ? ['Starting engines', 'Monitor engine speed until it stabilises.']
        : ['Engine start', touch ? 'Everything is ready. Start the engines.' : 'Press ' + kbd('E') + ' to start the engines.', 'start', 'Start'];
    if (!s.alternator)
      return ['Generator', 'Connect engine-driven electrical power.', 'alternator', 'Connect'];
    if (game.jet && !s.bleed)
      return ['Cabin air', 'Connect bleed air for cabin pressurisation.', 'bleed', 'Enable'];
    if (!s.avionics) return ['Avionics', 'Power the navigation and flight displays.', 'avionics', 'Power on'];
    if (game.jet && s.apu && s.alternator && s.rpm > 0.15)
      return ['Ground power', 'The engines supply power now. Switch off the APU.', 'apu', 'Switch off'];
    if (s.brake)
      return [
        'Parking brake',
        touch ? 'You are ready to go. Release the parking brake.' : 'Press ' + kbd('B') + ' to release the parking brake. ' + kbd('C') + ' changes camera.',
        'brake',
        'Release brake',
      ];
    if (game.gate)
      return [
        'Taxi to ' + game.taxiTo,
        game.taxi.auto
          ? touch ? 'Following the blue arrows for you.' : 'Following the blue arrows. Press ' + kbd('A') + ' ' + kbd('D') + ' or ' + kbd('Space') + ' to take control.'
          : touch ? 'Follow the blue arrows. Add a little power and ' + steer + ' to turn.' : 'Follow the blue arrows. ' + kbd('W') + ' ' + kbd('S') + ' power, ' + kbd('A') + ' ' + kbd('D') + ' steer, ' + kbd('Space') + ' brake.',
        'taxi',
        game.taxi.auto ? 'Take control' : 'Assist taxi',
      ];
    if (game.airliner && s.flapTarget < 15)
      return ['Takeoff flaps', touch ? 'Set 15° of flap for takeoff.' : 'Press ' + kbd('F') + ' to select 15° for takeoff.', 'flapsDown', 'Extend flaps'];
    if (s.ias < vr - 3)
      return [
        'Takeoff roll',
        touch ? 'Slide the power up to full' + (game.fighter ? ' for the afterburner.' : '.') + ' To keep straight, ' + steer + '. Lift the nose at ' + vr + ' kt.' : 'Hold ' + kbd('W') + ' for full power' + (game.fighter ? ' and the afterburner' : '') + '. Keep straight with ' + kbd('A') + ' ' + kbd('D') + '. Rotate at ' + vr + ' kt.',
        game.input.throttle < 0.95 ? 'full' : null,
        'Full power',
      ];
    return ['Lift off', touch ? (game.touch.tilting ? 'Tip the top of the phone gently towards you' : 'Pull the stick gently down') + ' to raise the nose. Ease off as you climb.' : 'Hold ' + kbd('↓') + ' gently to lift the nose. Aim for 8–12° of pitch, then ease off as you climb.'];
  }
  if (s.ap && s.approach) {
    if (game.nav.info.blocked && game.nav.info.phase !== 'LOC')
      return [
        'Hills on the approach',
        'There is no safe straight-in path to ' + game.nav.info.target + '. Pick another runway or airport, or fly it by hand.',
        'fms',
        'Choose runway',
      ];
    const to = game.nav.info.target,
      text = {
        VEC: 'Turning on to final for ' + to + '. Speed, flaps and gear are automatic.',
        LOC: 'Lined up with ' + to + '. The autopilot will flare, land and brake to a stop.',
        GA: 'The approach was not stable. Climbing away to try again.',
      }[game.nav.info.phase];
    return [
      game.nav.info.phase === 'GA' ? 'Going around' : 'Automatic landing',
      (text || 'Joining the approach to ' + to + '.') + (game.touch?.tilting ? ' Tap Take control to fly it yourself.' : ' Any firm stick input takes control.'),
      'ap',
      'Take control',
    ];
  }
  if (game.onFinal || s.approach)
    return [
      'Final approach',
      'Track ' + game.nav.info.target + ' with gear and flaps down. Aim for ' +
        rnd(game.flight.speeds(30).approach) +
        ' kt. Reduce power over the threshold and gently raise the nose.',
      'landingAssist',
      'Assist landing',
    ];
  if (game.jet && s.gearTarget > 0.5 && s.vs > 0)
    return ['Positive climb', touch ? 'Raise the landing gear.' : 'Press ' + kbd('G') + ' to retract the landing gear.', 'gear', 'Gear up'];
  if (!game.fighter && s.flapTarget > 0 && s.ias > vr + 20)
    return ['Clean up', touch ? 'Retract the flaps one step at a time.' : 'Press ' + kbd('V') + ' to retract flaps one step at a time.', 'flapsUp', 'Retract flaps'];
  if (s.ap && s.nav)
    return [
      'On route',
      'Flying to ' + game.nav.info.name + '. The autopilot descends and lands at ' + game.nav.info.target + '.',
      'fms',
      'Flight plan',
    ];
  return [
    'Free flight',
    touch
      ? (game.touch.tilting ? 'Tilt the phone to climb, descend and turn. Tap the circle to make your grip level.' : 'Use the stick to climb, descend and turn.') + ' Plan a route to let the autopilot fly.'
      : kbd('↑') + ' ' + kbd('↓') + ' pitch, ' + kbd('←') + ' ' + kbd('→') + ' bank, ' + kbd('W') + ' ' + kbd('S') + ' power. Open the flight computer to plan a route or approach.',
    'fms',
    'Flight plan',
  ];
}

// 0-8 index into `phases`. Climb and descent use a dead band so the label does not flicker.
export function phase(game) {
  const s = game.s,
    fpm = s.vs * 196.85;
  if (game.shutdown) return 8;
  if (s.grounded && game.touched) return 7;
  if (s.grounded) {
    if (!s.engineRunning.every(Boolean) || !s.avionics) return 0;
    return game.gate ? 1 : 2;
  }
  if (game.onFinal || s.approach) return (game.air = 6);
  if (game.jet && s.gearTarget > 0.5 && fpm > 0) return (game.air = 2);
  const was = game.air;
  game.air = fpm > (was === 3 ? 100 : 400) ? 3 : fpm < (was === 5 ? -100 : -500) ? 5 : 4;
  return game.air;
}
