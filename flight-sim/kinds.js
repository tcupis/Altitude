// The aircraft there are to fly, and how the rest of the program tells them apart.
export const PLANES = {
  a380: { name: 'Airbus A380', short: 'A380', full: 'Airbus A380-800', group: 'Airliner', specs: [['speed', '488 kt'], ['route', '8,000 nm'], ['seats', '555 seats']], top: 340, ceiling: 43000 },
  c172: { name: 'Cessna 172', short: 'Cessna 172', full: 'Cessna 172S', group: 'Light aircraft', specs: [['speed', '124 kt'], ['route', '640 nm'], ['seats', '4 seats']], top: 160, ceiling: 14500 },
  f16: { name: 'F-16 Fighting Falcon', short: 'F-16', full: 'F-16C Fighting Falcon', group: 'Fighter jet', specs: [['speed', 'Mach 2'], ['route', '1,700 nm'], ['seats', '1 seat']], top: 780, ceiling: 50000 },
};
export const isPlane = (type) => Object.hasOwn(PLANES, type);
// Picks a value for a type: airliner, light aircraft or fighter.
export const by = (type, airliner, light, fighter) => (type === 'a380' ? airliner : type === 'c172' ? light : fighter);
