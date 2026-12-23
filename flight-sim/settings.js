// Remembers flight, control and weather choices in this browser. Graphics choices are
// kept by graphics.js and controller axes by input.js.
const KEY = 'altitudeSettings';
// Ranges match the fields in panels.js. A list gives the allowed values.
const bool = [true, false];
const RULES = {
  fuelPct: { min: 1, max: 100 }, payloadPct: { min: 0, max: 100 }, unlimited: bool, random: bool,
  assist: bool, mouse: bool, dead: { min: 0, max: 0.5 }, sens: { min: 0.1, max: 2 }, hud: bool,
  steer: ['tilt', 'stick'], invert: bool,
  sound: bool, guide: bool,
  weather: null, hour: { min: -1, max: 24 }, optics: { min: 0, max: 1 },
  radarEnabled: bool, radarCockpit: bool, radarRange: [10, 20, 40, 80], radarTilt: { min: -10, max: 10 }, radarGain: { min: 0.5, max: 2 },
  cover: { min: 0, max: 1 }, midCover: { min: 0, max: 1 }, midBase: { min: 0, max: 12000 }, midDepth: { min: 100, max: 6000 },
  highCover: { min: 0, max: 1 }, base: { min: 0, max: 12000 }, thickness: { min: 100, max: 10000 },
  visibility: { min: 0.1, max: 200 }, precip: { min: 0, max: 100 }, storm: { min: 0, max: 1 },
  wind: { min: 0, max: 360 }, windSpeed: { min: 0, max: 90 }, gust: { min: 0, max: 50 },
  upperWind: { min: 0, max: 360 }, upperSpeed: { min: 0, max: 220 }, turbulence: { min: 0, max: 1 },
  temp: { min: -40, max: 50 }, pressure: { min: 900, max: 1080 }, humidity: { min: 0, max: 100 },
};
const valid = (rule, v) => (Array.isArray(rule) ? rule.includes(v) : typeof v === 'number' && v >= rule.min && v <= rule.max);

// weathers: the names of the weather conditions on offer.
export function readSettings(weathers) {
  const out = {};
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) || {};
    for (const [key, rule] of Object.entries(RULES))
      if (Object.hasOwn(saved, key) && valid(rule || weathers, saved[key])) out[key] = saved[key];
  } catch {
    // Storage may be blocked or damaged. The defaults still work.
  }
  return out;
}
export function saveSettings(cfg) {
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.keys(RULES).filter((k) => cfg[k] !== undefined).map((k) => [k, cfg[k]]))));
  } catch {
    // The current session still uses the selected settings.
  }
}
