const paths = {
  stick: 'M5 14h14l2 6H3l2-6Zm7 0V8 M9 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M6 11h2',
  settings:
    'm10 2-.7 2.5-2.2 1.3L4.5 5 2.3 9l1.8 1.9v2.3L2.4 15l2.2 4 2.6-.7 2.1 1.2.8 2.5h4l.8-2.5 2.1-1.2 2.5.7 2.2-4-1.8-1.9v-2.3l1.8-1.9-2.2-4-2.6.8-2.1-1.3L14 2zM8.5 12a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0',
  sound: 'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8M19 5q7 7 0 14',
  mute: 'M3 9h4l5-4v14l-5-4H3z M16 9l6 6m0-6-6 6',
  left: 'm14 6-6 6 6 6',
  right: 'm10 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  upRight: 'M5 19 19 5M6 5h13v13',
  takeoff: 'M2 21h20M3 11l3 6 14-5q4-2 0-4l-6 2-6-6-3 1 4 7-3 1z',
  landing: 'M2 21h20M4 5l1 6 14 4q4 1 3-2l-6-4-3-7-3-1 0 6-4-1-1-2z',
  search: 'M4 10.5a6.5 6.5 0 1 0 13 0 6.5 6.5 0 1 0-13 0M15.5 15.5 21 21',
  cloud: 'M6 19a4.5 4.5 0 0 1-1-8.9 7 7 0 0 1 13.7.5A4.2 4.2 0 0 1 18 19z',
  sun: 'M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  tune: 'M2 6h5m4 0h11M2 12h12m4 0h4M2 18h6m4 0h10M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M8 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  mouse: 'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0zM12 6v4',
  flag: 'M5 22V4h14l-4 5 4 5H5',
  speed: 'M3 18A10 10 0 1 1 21 18ZM12 14l5-6M6 13h1M9 8l1 1',
  route: 'M5 19h13a3.5 3.5 0 0 0 0-7H6a3.5 3.5 0 0 1 0-7h13M15 1l4 4-4 4M3 19a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  seats: 'M6 3v8q0 4 4 4h9m-9 0v4m7-4v4M4 3h4v8h-4zM11 11h7q3 0 3 4h-3',
  map: 'm2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6 3V5',
  pause: 'M7 5v14m10-14v14',
  camera: 'M2 7h5l2-3h6l2 3h5v13H2zM8 13a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M5 5l14 14M19 5 5 19',
};
export const icon = (name) =>
  `<svg fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
export function icons() {
  document.querySelectorAll('[data-icon]').forEach((i) => (i.innerHTML = icon(i.dataset.icon)));
}
