// Landing challenges and emergencies: flights with a task, a verdict and a best result that
// is kept in this browser. The flight itself is an ordinary one. A mission sets where and in
// what weather it starts, makes things fail, watches, and judges at the end.
//
// The steps of an emergency follow the usual order of a real checklist. The flight guide
// shows them one by one if it is on; without it only the aircraft's own warnings appear.
import { leg, angle, clamp, DEG } from './guidance.js';
import { AIRCRAFT } from './physics.js';

const FT = 0.3048, FPM = 196.85, KEY = 'altitudeScores';
const rnd = Math.round;

// wind is the angle from the runway heading to where the wind comes from.
const sky = (weather, hour, wind, windSpeed, gust = 0, more = {}) => ({ weather, hour, wind, windSpeed, gust, ...more });
const CALM = sky('clear', 9, 0, 3);

export const CHALLENGES = [
  {
    id: 'calm', name: 'Smooth and straight', note: 'Clear morning, hardly any wind', sky: CALM,
    c172: { end: 'EGKB 21' }, a380: { end: 'EGLL 27L' }, f16: { end: 'EGQS 23' },
  },
  {
    id: 'crosswind', name: 'Crosswind', note: 'Strong wind from the side', sky: sky('scattered', 14, 80, 0),
    c172: { end: 'NZWN 34', windSpeed: 13, gust: 4 }, a380: { end: 'KJFK 31L', windSpeed: 25, gust: 7 }, f16: { end: 'EHLW 23', windSpeed: 21, gust: 6 },
  },
  {
    id: 'short', name: 'Short strip', note: 'Touch down early and brake', sky: sky('clear', 11, 15, 6),
    c172: { end: 'TNCS 12', windSpeed: 9 }, a380: { end: 'TNCM 10', windSpeed: 12 }, f16: { end: 'ESSB 30', windSpeed: 9 },
  },
  {
    id: 'storm', name: 'Storm', note: 'Rain, gusts and rough air', sky: sky('storm', 16, 35, 0),
    c172: { end: 'LXGB 27', windSpeed: 14, gust: 7, turbulence: 0.3, visibility: 7 }, a380: { end: 'VHHH 07R', windSpeed: 25, gust: 12, turbulence: 0.5, visibility: 6 },
    f16: { end: 'BIKF 10', windSpeed: 25, gust: 11, turbulence: 0.4, visibility: 6 },
  },
  {
    id: 'night', name: 'Night', note: 'Only the lights to go by', sky: sky('clear', 23, 20, 5),
    c172: { end: 'EIDW 28L' }, a380: { end: 'KSFO 28R' }, f16: { end: 'KLSV 21L' },
  },
  {
    id: 'fog', name: 'Fog', note: 'The runway appears late', sky: sky('fog', 8, 0, 2, 0, { visibility: 1.2 }),
    c172: { end: 'EGMD 21' }, a380: { end: 'EDDF 25C' }, f16: { end: 'EGXC 25' },
  },
];

// Conditions shared by the steps below. s: flight state. m: the running mission.
const settled = (s) => s.grounded && s.groundSpeed < 3;
const between = (v, a, b) => v >= a && v <= b;
const land = (text) => ({
  name: 'Landed', title: 'Land', text, act: 'fms', label: 'Plan the landing', done: settled, outcome: true,
});
const glide = (low, high, text) => ({
  name: 'Kept a good gliding speed', title: 'Glide', text, hold: 4, within: 40, done: (s) => between(s.ias, low, high),
});
const running = (s) => s.engineRunning.filter(Boolean).length;
// A switch that is still on: offer its button until it is off, and the other way round.
const off = (key, act, name, title, text, label, within) => ({ name, title, text, act, label, within, done: (s) => !s[key] });
const on = (key, act, name, title, text, label, within) => ({ name, title, text, act, label, within, done: (s) => Boolean(s[key]) });

const PITOT = [
  {
    name: 'Set power and attitude', title: 'Airspeed lost', within: 45, hold: 8,
    text: 'The airspeed no longer changes, so do not trust it. Hold the nose 0–5° above the horizon with about half power. That gives a safe speed by itself.',
    done: (s) => between(s.pitch, -2, 7) && between(s.throttle, 0.3, 0.75) && Math.abs(s.roll) < 20,
  },
];

export const EMERGENCIES = [
  // Cessna 172
  {
    id: 'takeoff', name: 'Engine failure after takeoff', note: 'Low, slow and no power', sky: sky('scattered', 10, 10, 5),
    c172: {
      end: 'EHTX 03', kind: 'runway', field: true,
      before: ['Take off', 'Take off as usual and climb straight ahead at 75 kt. Something will go wrong.', 'full', 'Full power'],
      when: (s, m) => m.height > 135, fail: ['engine1'],
      steps: [
        { ...glide(58, 76, 'The engine has stopped. Lower the nose at once and hold 65 kt. Without that the wing stalls.'), within: 12, hold: 2 },
        {
          name: 'Did not turn back', title: 'Land ahead', text: 'Do not turn back to the runway: there is not enough height. Pick a clear field within about 30° of the nose.',
          keep: (s, m) => Math.abs(angle(s.heading - m.heading)) < 100,
        },
        off('fuelOn', 'fuel', 'Closed the fuel valve', 'Prevent a fire', 'Close the fuel valve. The fuel must not feed a fire after a rough landing.', 'Close fuel', 45),
        { name: 'Used the flaps', title: 'Flaps', text: 'The field is within reach: extend the flaps to touch down slowly.', act: 'flapsDown', label: 'Extend flaps', done: (s) => s.flapTarget >= 20 },
        { ...land('Hold 65 kt, raise the nose just above the ground and brake to a stop.'), act: null },
      ],
    },
    a380: {
      end: 'EGLL 09R', kind: 'runway', name: 'Engine failure at takeoff', note: 'Too fast to stop: fly on',
      before: ['Take off', 'Set full power and take off as usual. Something will go wrong.', 'full', 'Full power'],
      when: (s) => s.grounded && s.ias > AIRCRAFT.a380.vr - 14, fail: ['engine4'],
      steps: [
        { name: 'Continued the takeoff', title: 'Fly on', text: 'Engine 4 has failed above the decision speed. Do not stop: there is too little runway left. Steer straight and lift off at 150 kt.', within: 25, done: (s, m) => !s.grounded && m.height > 12 },
        { name: 'Raised the gear', title: 'Gear up', text: 'You are climbing. Raise the gear: with three engines, less drag matters.', act: 'gear', label: 'Gear up', within: 50, done: (s) => !s.grounded && s.gearTarget < 0.5 },
        { name: 'Climbed to a safe height', title: 'Climb', text: 'Climb straight ahead to 1,500 ft at 160–180 kt. Hold the nose straight with the rudder.', within: 240, done: (s, m) => m.height > 440 },
        { name: 'Extended gear and flaps to land', title: 'Come back', text: 'Turn back to the airport. The autopilot can fly the approach on three engines. Gear down and at least 20° of flap before you land.', act: 'landingAssist', label: 'Assist landing', done: (s, m) => m.did[2] && s.gear > 0.95 && s.flaps >= 19 },
        land('Land and stop on the runway. Reverse thrust now pulls to one side.'),
      ],
    },
  },
  {
    id: 'tank', name: 'Engine stops in cruise', note: 'Find out why, in time', sky: sky('scattered', 15, 0, 8),
    c172: {
      end: 'EHLE 23', from: { dist: 24000, side: 20, height: 900, turn: 200 }, goal: 'The engine runs again',
      setup: (f) => { f.s.tank = 'LEFT'; f.tanks[0] = 0.11; f.tanks[1] = 38; f.s.fuel = 38.11; },
      when: (s) => !s.engineRunning[0],
      steps: [
        glide(58, 78, 'The engine has stopped. First fly: lower the nose and hold about 65 kt.'),
        { name: 'Changed the fuel tank', title: 'Look for the cause', text: 'The left tank is empty, and the selector takes fuel from it alone. Switch it to a tank with fuel.', act: 'tank', label: 'Change tank', within: 60, done: (s) => s.tank !== 'LEFT' },
        { name: 'Restarted the engine', title: 'Restart', text: 'Fuel can flow again. Start the engine.', act: 'start', label: 'Start', within: 90, done: (s) => s.engineRunning[0] },
        { name: 'Climbed away', title: 'Climb', text: 'It runs. Add power and climb.', act: 'full', label: 'Full power', hold: 5, done: (s) => s.engineRunning[0] && s.vs > 0.8, outcome: true },
      ],
    },
  },
  {
    id: 'fire', name: 'Engine fire', note: 'Cut the fuel, then get down', sky: sky('scattered', 17, 10, 6),
    c172: {
      end: 'EHLE 23', from: { dist: 7000, side: 0, height: 900, turn: 0 }, field: true,
      when: (s, m) => m.clock > 8, fail: ['engineFire1'],
      steps: [
        off('fuelOn', 'fuel', 'Closed the fuel valve', 'Fire!', 'The engine is burning. Close the fuel valve: without fuel the fire dies.', 'Close fuel', 15),
        off('mixture', 'mixture', 'Leaned the mixture out', 'Mixture', 'Pull the mixture to idle cut-off, so that the engine draws no more fuel.', 'Mixture off', 30),
        { name: 'Put the fire out', title: 'Wait for it to go out', text: 'Keep gliding. The fire dies in a few seconds. Never restart this engine.', within: 60, done: (s, m) => m.struck && s.fire[0] < 0.01 && !s.fuelOn },
        glide(58, 78, 'Hold about 65 kt. Aim for the runway ahead, or a clear field if it is too far.'),
        { ...land('Use the flaps only once you are sure to reach the runway.'), act: 'flapsDown', label: 'Extend flaps' },
      ],
    },
    a380: {
      end: 'EGLL 27L', from: { dist: 32000, side: 25, height: 1800, turn: 0 },
      when: (s, m) => m.clock > 10, fail: ['engineFire2'],
      steps: [
        { name: 'Pulled the fire handle', title: 'Fire in engine 2', text: 'Pull fire handle 2. It cuts the fuel, air and hydraulics to that engine and empties the extinguishers.', act: 'fire2', label: 'Fire handle 2', within: 30, done: (s, m) => m.struck && !s.failures.engineFire2 },
        { name: 'Fire out', title: 'Wait for it to go out', text: 'Watch the engine. The fire should be gone within ten seconds.', within: 75, done: (s, m) => m.struck && !s.failures.engineFire2 && s.fire[1] < 0.01 },
        land('Land at Heathrow without delay. Three engines are plenty, and the autopilot still works.'),
      ],
    },
  },
  // F-16
  {
    id: 'flameout', name: 'Engine out', note: 'One engine, and it has stopped', sky: sky('clear', 10, 10, 6),
    f16: {
      end: 'EGQS 23', from: { dist: 30000, side: 0, height: 3300, turn: 0, ias: 300 },
      when: (s, m) => m.clock > 6, fail: ['engine1'],
      steps: [
        { ...glide(200, 285, 'The engine has stopped and will not start again. Glide at 210–280 kt: that takes you about 10 km for each kilometre of height. The emergency power unit runs the controls for ten minutes.'), within: 45 },
        on('apu', 'apu', 'Ran the jet fuel starter', 'More hydraulic power', 'Start the jet fuel starter. It helps the emergency power unit to move the controls.', 'Start JFS', 60),
        { name: 'Kept the gear for the runway', title: 'Gear', text: 'Glide straight to the runway. The gear halves the gliding distance, so lower it only when you are sure to get there: at about 5 km, from 900 m or higher.', act: 'gear', label: 'Gear down', done: (s, m) => m.struck && s.gear > 0.95 && m.height < 1500 },
        { ...land('Aim well before the runway and keep 190 kt. Raise the nose early, from about 60 m, and hold it up after touchdown. Too high? Use the speedbrake.'), act: null },
      ],
    },
  },
  {
    id: 'fuel', name: 'Almost out of fuel', note: 'Every kilogram counts', sky: sky('scattered', 18, 20, 8),
    f16: {
      end: 'EGPE 23', from: { dist: 70000, side: 0, height: 4500, turn: 0, ias: 300 },
      setup: (f) => { f.s.fuel = 380; f.tanks[0] = f.tanks[1] = 190; },
      when: (s, m) => m.clock > 3,
      steps: [
        { name: 'Left the afterburner off', title: 'Bingo fuel', text: 'There is fuel for about ten minutes, and the runway is 70 km away. Leave the afterburner alone: it would burn all of it in one.', keep: (s) => s.burner < 0.02 },
        { name: 'Flew at a thrifty speed', title: 'Save fuel', text: 'Reduce power and fly at 230–330 kt. Keep your height: descending late costs less than flying low.', hold: 20, within: 90, done: (s) => between(s.ias, 225, 335) && s.throttle < 0.62 },
        { name: 'Extended the gear late', title: 'Approach', text: 'Leave the gear up until 10 km before the runway. The autopilot can fly the approach.', act: 'landingAssist', label: 'Assist landing', done: (s, m) => s.gear > 0.95 && leg(s, m.end).distance < 15000 },
        land('Land from the first approach. There is no fuel for a second one.'),
      ],
    },
  },
  {
    id: 'ash', name: 'Volcanic ash', note: 'All four engines stop at night', sky: sky('scattered', 23, 10, 5),
    a380: {
      end: 'WIII 25R', from: { dist: 75000, side: 15, height: 7600, turn: 0 },
      when: (s, m) => m.clock > 8, fail: ['engine1', 'engine4', 'engine2', 'engine3'], every: 4,
      clears: (s) => s.alt < 4300, news: 'You are below the ash. The engines can be started again.',
      steps: [
        { ...glide(200, 270, 'All engines are stopping. An A380 glides 15 km for each kilometre of height. Hold 210–260 kt.'), within: 60 },
        on('apu', 'apu', 'Started the APU', 'Power', 'Start the APU. It supplies electricity now and air for starting later.', 'Start APU', 60),
        { name: 'Ran the hydraulic pumps', title: 'Controls', text: 'The engines no longer drive the hydraulics. Switch on both electric pumps, green and yellow, or the controls grow heavy.', act: (s) => (s.greenPump ? 'yellowPump' : 'greenPump'), label: 'Next pump', within: 100, done: (s) => s.greenPump && s.yellowPump },
        { name: 'Glided out of the ash', title: 'Leave the ash', text: 'Glide on down. Below 14,000 ft the air is clear, and the engines can run again.', done: (s, m) => m.cleared },
        { name: 'Restarted the engines', title: 'Restart', text: 'Start the engines. At least three should run before you land.', act: 'start', label: 'Start engines', done: (s, m) => m.cleared && running(s) >= 3 },
        land('Fly the approach to Jakarta and land. The autopilot is available again.'),
      ],
    },
  },
  {
    id: 'cabin', name: 'Loss of cabin pressure', note: 'Down to air you can breathe', sky: sky('scattered', 12, 10, 8),
    a380: {
      end: 'EDDF 25C', from: { dist: 150000, side: 30, height: 10600, turn: 0 }, goal: 'Level where people can breathe',
      when: (s, m) => m.clock > 8, fail: ['pressurisation'],
      steps: [
        { name: 'Idle power', title: 'Emergency descent', text: 'The cabin is losing air. With masks on, close the throttles.', act: 'idle', label: 'Idle power', within: 30, done: (s, m) => m.game.input.throttle < 0.1 && s.throttle < 0.35 },
        on('spoiler', 'spoiler', 'Speedbrakes out', 'Speedbrakes', 'Extend the speedbrakes to come down fast without gaining speed.', 'Speedbrake', 40),
        { name: 'Descended fast enough', title: 'Descend', text: 'Lower the nose and descend at 5,000 ft/min or more. Stay below 330 kt.', within: 75, hold: 5, done: (s) => s.vs * FPM < -4200 },
        { name: 'Cabin stayed below 25,000 ft', title: 'Descend', text: 'Keep descending to 10,000 ft. There is no need for masks there.', keep: (s) => s.cabinAltitude < 25000 },
        { name: 'Levelled off at 10,000 ft', title: 'Level off', text: 'Level off at about 10,000 ft, retract the speedbrakes and add power.', hold: 6, within: 480, done: (s) => s.alt < 3500 && Math.abs(s.vs) < 4 && !s.spoiler, outcome: true },
      ],
    },
    f16: {
      end: 'EGQS 23', from: { dist: 120000, side: 30, height: 11600, turn: 0 }, goal: 'Level where people can breathe',
      when: (s, m) => m.clock > 8, fail: ['pressurisation'],
      steps: [
        { name: 'Idle power', title: 'Emergency descent', text: 'The canopy seal is leaking and your mask can only do so much. Close the throttle.', act: 'idle', label: 'Idle power', within: 25, done: (s, m) => m.game.input.throttle < 0.1 && s.throttle < 0.35 },
        on('spoiler', 'spoiler', 'Speedbrake out', 'Speedbrake', 'Extend the speedbrake to come down steeply without gaining speed.', 'Speedbrake', 35),
        { name: 'Dived', title: 'Descend', text: 'Lower the nose to 15–20° below the horizon and descend at 10,000 ft/min or more.', within: 60, hold: 5, done: (s) => s.vs * FPM < -9000 },
        { name: 'Cabin stayed below 28,000 ft', title: 'Descend', text: 'Keep descending to 10,000 ft. There you can breathe without a mask.', keep: (s) => s.cabinAltitude < 28000 },
        { name: 'Levelled off at 10,000 ft', title: 'Level off', text: 'Ease out of the dive in good time. Level off at about 10,000 ft, retract the speedbrake and add power.', hold: 6, within: 300, done: (s) => s.alt < 3600 && s.alt > 900 && Math.abs(s.vs) < 5 && !s.spoiler, outcome: true },
      ],
    },
  },
  {
    id: 'icing', name: 'Ice on the wings', note: 'Heavier and slower by the minute', sky: sky('overcast', 11, 10, 8, 2, { temp: 4 }),
    c172: {
      end: 'EIDW 28L', from: { dist: 19000, side: 0, height: 1250, turn: 0 },
      when: (s, m) => m.clock > 6, fail: ['icing'], clears: (s, m) => m.height < 600, news: 'The air is warmer here. The ice begins to melt.',
      steps: [
        on('windowHeat', 'windowHeat', 'Switched the defroster on', 'Ice', 'Ice is building on the wings and the windscreen. Switch the defroster on to keep some of the view.', 'Defroster', 40),
        { name: 'Descended to warmer air', title: 'Descend', text: 'A Cessna cannot remove the ice from its wings. Descend below 1,900 ft above the ground, where it is warmer.', within: 240, done: (s, m) => m.cleared },
        { name: 'Never stalled', title: 'Stay fast', text: 'An iced wing stalls sooner. Fly at least 80 kt and turn gently.', keep: (s) => !s.stall },
        land('Fly the approach 10–15 kt faster than usual and use little flap until the ice has gone.'),
      ],
    },
  },
  {
    id: 'electrical', name: 'Blackout at night', note: 'No power, no lights, no flaps', sky: sky('clear', 23, 15, 5),
    c172: {
      end: 'EIDW 28L', from: { dist: 9000, side: 0, height: 480, turn: 0 },
      when: (s, m) => m.clock > 8, fail: ['electrical'],
      steps: [
        { name: 'Kept flying steadily', title: 'Blackout', text: 'The electrical system has failed. The engine does not need it. Keep the wings level and hold your height.', within: 30, hold: 6, done: (s) => Math.abs(s.roll) < 8 && Math.abs(s.vs) < 3.5 },
        { name: 'Flew the final at 65–80 kt', title: 'Approach', text: 'The flaps are electric and stay where they are. Fly the final at about 70 kt, a little flatter than usual.', hold: 5, done: (s, m) => !s.grounded && m.height < 150 && between(s.ias, 62, 82) },
        land('You have no landing light. Use the runway lights to judge your height, and let it settle.'),
      ],
    },
    f16: {
      name: 'Screens dark at night', note: 'No head-up display, no landing light',
      end: 'EGXC 25', from: { dist: 15000, side: 0, height: 760, turn: 0, ias: 210 },
      when: (s, m) => m.clock > 8, fail: ['electrical'],
      steps: [
        { name: 'Kept flying steadily', title: 'Blackout', text: 'The screens and the head-up display are dark. A battery keeps the flight controls alive. Hold the wings level with the round instruments below the keypad.', within: 30, hold: 6, done: (s) => Math.abs(s.roll) < 8 && Math.abs(s.vs) < 5 },
        { name: 'Lowered the gear', title: 'Gear', text: 'The gear needs only hydraulic pressure. Lower it. The flaps follow.', act: 'gear', label: 'Gear down', done: (s, m) => m.struck && s.gear > 0.95 },
        { name: 'Flew the final at 135–175 kt', title: 'Approach', text: 'Fly the final at about 150 kt.', hold: 5, done: (s, m) => !s.grounded && m.height < 250 && between(s.ias, 132, 180) },
        land('You have no landing light. Use the runway lights to judge your height.'),
      ],
    },
  },
  {
    id: 'pitot', name: 'No airspeed', note: 'Fly by power and attitude', sky: sky('overcast', 13, 10, 7),
    c172: {
      end: 'EGMD 21', from: { dist: 11000, side: 0, height: 450, turn: 0 }, when: (s, m) => m.clock > 8, fail: ['pitot'],
      steps: [...PITOT, land('Look at the ground speed in Autopilot and route and allow for the wind. On final use a third of full power and 20° of flap.')],
    },
    a380: {
      end: 'EDDF 25C', from: { dist: 28000, side: 0, height: 950, turn: 0, ias: 215 }, when: (s, m) => m.clock > 8, fail: ['pitot'],
      steps: [
        ...PITOT,
        { name: 'Extended gear and flaps to land', title: 'Configure', text: 'The autopilot needs airspeed, so fly by hand. Extend the flaps step by step and lower the gear. Use the ground speed in Autopilot and route.', act: (s) => (s.flapTarget < 30 ? 'flapsDown' : 'gear'), label: 'Next step', done: (s, m) => m.struck && s.gear > 0.95 && s.flaps >= 29 },
        land('Follow the glide path at a ground speed of about 145 kt, less the headwind.'),
      ],
    },
    f16: {
      end: 'EGXC 25', from: { dist: 24000, side: 0, height: 900, turn: 0, ias: 250 }, when: (s, m) => m.clock > 8, fail: ['pitot'],
      steps: [
        ...PITOT,
        { name: 'Lowered the gear', title: 'Configure', text: 'The autopilot needs airspeed, so fly by hand. The path marker in the head-up display still shows where you are going: it needs no airspeed. Lower the gear about 12 km before the runway.', act: 'gear', label: 'Gear down', done: (s, m) => m.struck && s.gear > 0.95 },
        land('Put the path marker on the start of the runway. Fly a ground speed of about 150 kt, less the headwind.'),
      ],
    },
  },
  {
    id: 'flaps', name: 'Flaps jammed', note: 'A fast landing on a long runway', sky: sky('scattered', 16, 10, 12),
    a380: {
      end: 'KJFK 31L', from: { dist: 28000, side: 0, height: 900, turn: 0, ias: 225 }, when: (s, m) => m.clock > 3, fail: ['flaps'],
      steps: [
        { name: 'Kept a safe speed', title: 'No flaps', text: 'The flaps are stuck at 0°. The wing needs more speed: stay above 185 kt until just before touchdown.', keep: (s, m) => s.grounded || !s.stall },
        { name: 'Lowered the gear', title: 'Gear', text: 'Lower the gear in good time. It also helps you slow down.', act: 'gear', label: 'Gear down', done: (s, m) => m.struck && s.gearTarget > 0.5 },
        on('autobrake', 'autobrake', 'Set the autobrake', 'Autobrake', 'You will touch down about 40 kt faster than usual. Set the autobrake now.', 'Autobrake', 0),
        land('Fly a shallow approach at about 190 kt, touch down early and use full reverse.'),
      ],
    },
  },
];

const all = [...CHALLENGES.map((m) => ({ ...m, group: 'challenge' })), ...EMERGENCIES.map((m) => ({ ...m, group: 'emergency' }))];
export const missionsFor = (type) => all.filter((m) => m[type]).map((m) => ({ ...m, ...m[type], id: m.id, sky: m.sky }));
export const missionFor = (type, id) => missionsFor(type).find((m) => m.id === id);

export const medal = (score) => (score >= 90 ? 3 : score >= 70 ? 2 : score >= 50 ? 1 : 0);

// Best results: { 'crosswind/c172': 87 }
export function readScores() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return saved && typeof saved === 'object' ? Object.fromEntries(Object.entries(saved).filter(([, v]) => Number.isFinite(v))) : {};
  } catch {
    return {};
  }
}
function keepScore(key, score) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readScores(), [key]: score }));
  } catch {
    // The result is still shown.
  }
}

// The settings a mission takes over, to be handed back afterwards.
const TAKEN = ['weather', 'hour', 'wind', 'upperWind', 'upperSpeed', 'windSpeed', 'gust', 'turbulence', 'temp', 'pressure', 'humidity', 'visibility',
  'cover', 'base', 'thickness', 'precip', 'storm', 'midCover', 'midBase', 'midDepth', 'highCover', 'fuelPct', 'payloadPct', 'unlimited', 'random'];
export const taken = (cfg) => Object.fromEntries(TAKEN.map((k) => [k, cfg[k]]));
export function conditions(def, course, preset, middle) {
  const pick = { ...def.sky };
  for (const k of ['windSpeed', 'gust', 'turbulence', 'visibility']) if (def[k] !== undefined) pick[k] = def[k];
  const wind = (course + pick.wind + 360) % 360;
  return {
    ...preset, midCover: middle, midBase: undefined, midDepth: undefined, highCover: 0.12, fuelPct: 35, payloadPct: 45, unlimited: false, random: false,
    ...pick, wind, upperWind: (wind + 15) % 360, upperSpeed: pick.windSpeed + 10,
  };
}

const fade = (v, full, none) => clamp((none - v) / (none - full), 0, 1);

// Points for a landing. t: the touchdown, stopped: whether the aircraft stayed on the runway.
export function scoreLanding(t, type, stopped) {
  const heavy = AIRCRAFT[type].emptyMass > 100000, light = AIRCRAFT[type].emptyMass < 3000, fighter = type === 'f16';
  const fpm = t.sink * FPM, late = Math.abs(t.past - t.aim);
  const parts = [
    ['Touchdown', rnd(fpm) + ' ft/min', 35 * fade(fpm, light ? 110 : fighter ? 260 : 160, light ? 480 : fighter ? 800 : 700), 35],
    ['Off the centreline', t.cross < 9.95 ? t.cross.toFixed(1) + ' m' : rnd(t.cross) + ' m', 25 * fade(t.cross, light ? 1 : 2, light ? 9 : 20), 25],
    ['From the aiming point', rnd(late) + ' m ' + (t.past < t.aim ? 'short' : 'long'), 20 * fade(late, light ? 40 : 100, light ? 260 : 750), 20],
    ['Speed', rnd(t.ias) + ' kt, aim ' + rnd(t.target), 10 * fade(Math.abs(t.ias - t.target), light ? 6 : 7, light ? 22 : 28), 10],
    ['Stopped on the runway', stopped ? 'Yes' : 'No', stopped ? 10 : 0, 10],
  ];
  let score = rnd(parts.reduce((sum, p) => sum + p[2], 0));
  // Not on the runway at all: the rest hardly counts.
  if (t.past < 0 || t.cross > t.width / 2) score = Math.min(score, 30);
  return { score, parts };
}

export class Mission {
  constructor(game, def, end) {
    Object.assign(this, { game, def, end, type: game.type });
    this.key = def.id + '/' + game.type;
    this.clock = 0;
    this.struck = this.cleared = false; // the trouble has begun, and is over
    this.at = 0;
    this.still = 0;
    this.touch = null;
    this.hurt = 0;
    this.auto = false; // the autopilot flew the last part
    this.tampered = '';
    const steps = def.steps ?? [];
    this.did = steps.map(() => null); // seconds from the failure until each step was done
    this.held = steps.map(() => 0);
    this.kept = steps.map(() => true);
    this.result = null;
  }
  get emergency() {
    return this.def.group === 'emergency';
  }
  // Help from outside, such as repairing the fault, leaves a flight without a result.
  void(why) {
    if (!this.result) this.tampered ||= why;
  }
  // Metres between the wheels and the ground.
  measure() {
    const { flight } = this.game;
    this.height = Math.max(0, flight.s.alt - (flight.lastGround ?? 0) - flight.spec.cgHeight);
  }
  // Runs once per picture. dt: seconds of flight. Returns true when it is over.
  update(dt) {
    if (this.result) return false;
    const { game, def } = this, { s } = game, steps = def.steps ?? [];
    this.clock += dt;
    this.measure();
    if (this.emergency) {
      if (!this.struck && def.when(s, this)) {
        this.struck = true;
        this.at = this.clock;
        this.heading = s.heading;
        this.left = [...(def.fail ?? [])];
      }
      if (this.struck) {
        const gone = this.clock - this.at;
        while (this.left.length && gone >= (def.fail.length - this.left.length) * (def.every ?? 0)) s.failures[this.left.shift()] = true;
        if (!this.cleared && !this.left.length && def.clears?.(s, this)) {
          this.cleared = true;
          for (const f of def.fail) s.failures[f] = false;
          game.tell(def.news);
        }
        steps.forEach((step, i) => {
          if (step.keep) this.kept[i] &&= step.keep(s, this);
          else if (this.did[i] == null) {
            this.held[i] = step.done(s, this) ? this.held[i] + dt : 0;
            if (this.held[i] > 0 && this.held[i] >= (step.hold ?? 0)) this.did[i] = gone - (step.hold ?? 0);
          }
        });
      }
    }
    if (s.crashed) return this.finish(false);
    if (s.wreck) return false;
    if (def.goal) {
      const last = steps.findIndex((step) => step.outcome);
      if (this.did[last] != null) return this.finish(true);
    }
    // The first touch gives the place, the hardest one the sink rate. A go-around starts afresh.
    if (s.grounded) {
      if (!this.touch && (this.struck || !this.emergency) && this.flown) this.touch = this.touchdown(s);
      if (this.touch && s.lastLandingVs > this.hurt) this.hurt = s.lastLandingVs;
    } else {
      this.flown = true;
      if (this.height < 150 && s.ap) this.auto = true;
      if (this.height > (this.touch ? 25 : 200)) {
        this.touch = null;
        this.hurt = 0;
        this.auto = false;
      }
    }
    this.still = this.touch && s.grounded && s.groundSpeed < 3 ? this.still + dt : 0;
    return this.still > 1.5 && (!this.emergency || this.struck) ? this.finish(true) : false;
  }
  touchdown(s) {
    const { nav, flight } = this.game, fix = nav.guidance.fix(s, this.end);
    return {
      past: -fix.along, cross: Math.abs(fix.left), ias: s.ias, aim: nav.guidance.aim(this.end), width: this.end.strip?.width ?? 50,
      target: flight.speeds(s.flaps).approach - (AIRCRAFT[this.type].emptyMass < 3000 ? 8 : 5),
    };
  }
  // On this or any other runway near by.
  onRunway(s) {
    const { nav } = this.game,
      on = (r) => {
        const p = leg(r, s), a = angle(p.heading - (r.heading ?? r.course)) * DEG, z = p.distance * Math.cos(a);
        return z > -10 && z < r.length + 10 && Math.abs(p.distance * Math.sin(a)) < (r.width ?? this.end.strip?.width ?? 50) / 2 + 2;
      };
    return [this.end, ...(nav.visible ?? []), ...(nav.modelled ?? [])].some(on);
  }
  finish(whole) {
    const { def, type, game } = this, { s } = game, runway = whole && this.onRunway(s);
    let score = 0, parts = [], title;
    if (this.emergency) {
      const steps = (def.steps ?? []).filter((step) => !step.outcome), worth = 40 / Math.max(1, steps.length);
      parts = def.steps.flatMap((step, i) => {
        if (step.outcome) return [];
        const time = this.did[i], ok = step.keep ? this.kept[i] && this.struck : time != null,
          late = ok && !step.keep && step.within > 0 && time > step.within;
        score += ok ? worth * (late ? 0.5 : 1) : 0;
        return [[step.name, !ok ? 'Missed' : late ? 'Late, after ' + rnd(time) + ' s' : step.keep || !step.within ? 'Yes' : 'After ' + rnd(time) + ' s', ok ? (late ? 0.5 : 1) : 0, 1]];
      });
      const outcome = !whole ? (s.soft ? 20 : 0) : def.goal || runway || def.field ? 60 : 45;
      parts.push(['Outcome', def.goal && whole ? def.goal : !whole ? (s.soft ? 'Badly damaged, people alive' : 'Aircraft lost') : runway ? 'Safe on a runway' : 'Down safely off the runway', outcome / 60, 1]);
      score = whole ? rnd(score + outcome) : Math.min(rnd(score * 0.5 + outcome), 45);
      title = !whole ? (s.soft ? 'Survived, with damage' : 'Not this time') : score >= 90 ? 'Handled like a professional' : score >= 70 ? 'Well handled' : 'You made it';
    } else {
      if (this.touch) ({ score, parts } = scoreLanding({ ...this.touch, sink: Math.max(this.hurt, 0) }, type, runway));
      if (!whole) score = 0;
      title = !whole ? 'Not this time' : score >= 90 ? 'Superb landing' : score >= 70 ? 'Good landing' : score >= 50 ? 'Safe landing' : 'Try that again';
    }
    const best = readScores()[this.key], counts = whole && !this.tampered && !(this.auto && !this.emergency);
    const record = counts && score > (best ?? 0);
    if (record) keepScore(this.key, score);
    this.result = {
      whole, score, medal: whole ? medal(score) : 0, title, best, record,
      parts: parts.map(([name, text, got, of]) => ({ name, text, state: got / of > 0.75 ? 'ok' : got / of > 0.35 ? 'warn' : 'bad' })),
      note: this.tampered || (this.auto && !this.emergency && whole ? 'The autopilot flew the last 500 ft, so this one does not count.' : ''),
    };
    return true;
  }
  // The next thing to do, as the flight guide shows it: [title, text, command, button].
  guide() {
    const { def, game } = this, { s } = game;
    if (this.result || s.wreck) return null;
    if (!this.emergency) return null;
    if (!this.struck) return def.before ?? ['Something will go wrong', 'Fly on as you are, and be ready.', null, ''];
    const i = def.steps.findIndex((step, k) => (step.keep ? this.next(k) : this.did[k] == null));
    const step = def.steps[i];
    if (!step) return null;
    if (step.outcome && s.grounded && this.touch) return null;
    const act = typeof step.act === 'function' ? step.act(s) : step.act ?? null;
    // While the gear is on its way down, a second press would only send it back up.
    return [step.title, step.text, act === 'gear' && s.gearTarget > 0.5 ? null : act, step.label ?? ''];
  }
  // Something to keep to is shown for a while, after the steps before it.
  next(k) {
    this.shown ??= {};
    this.shown[k] ??= this.clock;
    return this.clock - this.shown[k] < 9;
  }
}
