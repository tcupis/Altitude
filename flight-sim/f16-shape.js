// The F-16C's shape, laid out as on its maker's drawings: in inches, with BL measured out
// from the middle (starboard is positive), WL up (the wing lies at WL 91) and FS along the
// aircraft from the nose. The cross sections come from published lines of the forebody and
// the intake, the outlines from NASA's drawings, and what those leave open was measured in
// photographs; models/CREDITS.md names them all. Plain numbers only: models/build-hull.mjs
// uses this file too.
//
// buildShape() returns pieces { name, paint, part, position, normal, index } in the frame of
// the aircraft: metres from the centre of gravity, +x starboard, +y up, nose -z. Names ending
// in _R and _L are the two sides of a pair; the rig in models.js says how they move.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, k) => a + (b - a) * k;
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => mix(a, b, i / n));
const IN = 0.0254;
/** A place on the drawings [BL, WL, FS] in the aircraft frame, in metres. */
export const place = ([bl, wl, fs]) => [bl * IN, (wl - 91) * IN, (fs - 320.66) * IN];

// Smooth curve through rows of numbers; the first of each row says where it belongs.
export function table(rows) {
  const n = rows[0].length;
  return (x) => {
    let i = 0;
    while (i < rows.length - 2 && x > rows[i + 1][0]) i++;
    const a = rows[i],
      b = rows[i + 1],
      p = rows[i - 1] ?? a,
      q = rows[i + 2] ?? b,
      h = b[0] - a[0],
      t = clamp((x - a[0]) / h, 0, 1),
      t2 = t * t,
      t3 = t2 * t,
      out = [];
    for (let k = 1; k < n; k++) {
      // Slopes that never overshoot (Fritsch and Carlson).
      const d = (b[k] - a[k]) / h,
        da = p === a ? d : (a[k] - p[k]) / (a[0] - p[0]),
        db = q === b ? d : (q[k] - b[k]) / (q[0] - b[0]);
      const slope = (u, v) => (u * v <= 0 ? 0 : (2 * u * v) / (u + v));
      const ma = p === a ? d : slope(da, d),
        mb = q === b ? d : slope(d, db);
      out.push((2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * h * ma + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * h * mb);
    }
    return out;
  };
}
const points = (v, fs) => Array.from({ length: v.length / 2 }, (_, i) => [v[2 * i], v[2 * i + 1], fs]);
const across = ([x, y, z]) => [-x, y, z];

// --- Cross sections -----------------------------------------------------------------------
// Upper half: FS, then BL and WL of fourteen places from the crown down the side (the fifth
// is the edge of the cockpit, the tenth where the side turns out into the strake) to the
// edge of the strake, or aft of FS 243 to the root of the flap at BL 41.
const UPPER = table([
  [-4.7, 0, 84.29, 0.15, 84.27, 0.3, 84.21, 0.44, 84.15, 0.58, 84.07, 0.73, 83.97, 0.88, 83.85, 1, 83.71, 1.11, 83.56, 1.19, 83.38, 1.2, 83.32, 1.22, 83.24, 1.23, 83.17, 1.23, 83.1],
  [0, 0, 85.65, 0.32, 85.6, 0.62, 85.49, 0.91, 85.35, 1.2, 85.2, 1.53, 84.99, 1.83, 84.73, 2.09, 84.44, 2.31, 84.12, 2.47, 83.76, 2.51, 83.62, 2.54, 83.47, 2.56, 83.32, 2.56, 83.17],
  [25, 0, 94.71, 1.59, 94.56, 3.15, 94.25, 4.7, 93.87, 6.2, 93.34, 7.3, 92.81, 8.32, 92.16, 9.23, 91.37, 10.02, 90.45, 10.64, 89.39, 10.9, 88.69, 11.09, 87.96, 11.2, 87.22, 11.23, 86.47],
  [50, 0, 101.6, 2.51, 101.4, 4.99, 100.93, 7.44, 100.34, 9.8, 99.47, 11.64, 98.49, 13.26, 97.22, 14.64, 95.71, 15.75, 94.03, 16.55, 92.17, 16.8, 91.32, 17.01, 90.47, 17.14, 89.58, 17.2, 88.68],
  [75, 0, 107.83, 3.08, 107.45, 6.11, 106.76, 9.05, 105.74, 11.8, 104.31, 13.9, 102.68, 15.77, 100.78, 17.33, 98.59, 18.55, 96.16, 19.52, 93.6, 19.8, 92.62, 20.02, 91.62, 20.16, 90.62, 20.21, 89.62],
  [100, 0, 113.46, 3.21, 113.13, 6.36, 112.41, 9.47, 111.54, 12.3, 109.98, 15.43, 107.74, 18.03, 104.72, 19.8, 100.92, 21.03, 96.99, 21.92, 93.24, 22.12, 92.11, 22.4, 90.99, 23.02, 90.04, 24.1, 89.7],
  [125, 0, 116.61, 3.2, 116.33, 6.34, 115.69, 9.39, 114.7, 12.3, 113.33, 15.94, 110.75, 18.98, 107.43, 21.38, 103.3, 23.08, 98.69, 24.22, 94.24, 24.59, 92.95, 25.23, 91.76, 26.22, 90.86, 27.4, 90.2],
  [150, 0, 120.02, 3.24, 119.75, 6.44, 119.12, 9.45, 117.89, 12.3, 116.32, 16.08, 113.57, 19.24, 110.12, 21.64, 105.94, 23.6, 101.19, 24.99, 96.36, 25.97, 94.52, 27.23, 92.84, 28.7, 91.35, 30.5, 90.3],
  [175, 0, 122.37, 3.2, 122.05, 6.35, 121.38, 9.39, 120.34, 12.3, 118.98, 15.61, 116.24, 18.55, 113.1, 20.94, 109.54, 22.85, 105.5, 24.61, 101.13, 26.74, 97.87, 29.06, 95, 31.62, 92.41, 34.7, 90.5],
  [200, 0, 124.33, 3.26, 124.01, 6.45, 123.23, 9.52, 122.11, 12.3, 120.37, 15.37, 117.84, 18.06, 114.9, 20.45, 111.72, 22.61, 108.36, 24.57, 104.63, 27.75, 99.98, 31.44, 96.04, 35.6, 92.87, 40.3, 90.6],
  [222, 0, 124, 3.27, 123.67, 6.44, 122.78, 9.46, 121.45, 12.3, 119.79, 15.29, 117.51, 18, 114.89, 20.36, 111.95, 22.36, 108.76, 24.4, 105.43, 27.9, 101.43, 31.9, 98.08, 36.26, 95.49, 40.7, 93.1],
  [243, 0, 122.05, 3.24, 121.75, 6.41, 120.95, 9.45, 119.77, 12.3, 118.19, 15.13, 116.06, 17.72, 113.64, 20.11, 111.02, 22.3, 108.22, 24.5, 105.28, 28.05, 101.73, 32.09, 98.88, 36.44, 96.74, 41, 95.2],
  [270, 0, 119.43, 3.22, 119.11, 6.36, 118.32, 9.41, 117.21, 12.3, 115.76, 14.97, 113.98, 17.52, 112.02, 20.02, 110.01, 22.42, 107.88, 24.8, 105.59, 28.44, 102.79, 32.46, 100.66, 36.68, 99.13, 41, 97.96],
  [315, 0, 116, 3.17, 115.82, 6.29, 115.28, 9.34, 114.38, 12.3, 113.24, 14.98, 112.01, 17.6, 110.65, 20.12, 109.12, 22.55, 107.42, 25, 105.67, 28.81, 103.55, 32.81, 101.87, 36.87, 100.35, 41, 99.12],
  [350, 0, 114.4, 3.14, 114.27, 6.26, 113.85, 9.32, 113.12, 12.3, 112.13, 14.66, 111.16, 16.95, 110.04, 19.17, 108.8, 21.34, 107.44, 23.5, 106.03, 27.71, 103.67, 32.09, 101.68, 36.46, 99.66, 41, 98.15],
  [385, 0, 114.1, 3.16, 113.95, 6.29, 113.48, 9.35, 112.67, 12.3, 111.53, 14.7, 110.28, 16.94, 108.77, 19.08, 107.12, 21.26, 105.48, 23.5, 103.94, 27.57, 101.63, 31.97, 100.04, 36.44, 98.72, 41, 97.71],
  [412, 0, 114.1, 3.18, 113.94, 6.32, 113.43, 9.38, 112.55, 12.3, 111.27, 14.73, 109.8, 16.92, 108, 19.01, 106.07, 21.19, 104.25, 23.5, 102.6, 27.57, 100.48, 32, 99.25, 36.47, 98.2, 41, 97.4],
  [440, 0, 113.9, 3.19, 113.75, 6.35, 113.24, 9.4, 112.31, 12.3, 110.96, 14.69, 109.43, 16.86, 107.6, 18.85, 105.57, 20.81, 103.52, 22.9, 101.6, 27.01, 99.13, 31.56, 97.56, 36.25, 96.45, 41, 95.7],
  [463, 0, 113.9, 3.2, 113.73, 6.36, 113.17, 9.41, 112.18, 12.3, 110.78, 14.72, 109.21, 16.94, 107.35, 18.92, 105.24, 20.71, 102.97, 22.5, 100.7, 26.32, 97.44, 31, 95.56, 35.96, 94.68, 41, 94.3],
  [485, 0, 113.8, 3.23, 113.61, 6.41, 113, 9.46, 111.9, 12.3, 110.35, 14.7, 108.56, 16.83, 106.46, 18.67, 104.1, 20.25, 101.56, 21.8, 99, 25.6, 95.53, 30.6, 94.11, 35.79, 93.54, 41, 93.2],
  [497.5, 0, 113.5, 3.24, 113.28, 6.41, 112.62, 9.45, 111.5, 12.3, 109.94, 14.76, 108.11, 16.93, 105.93, 18.73, 103.44, 20.21, 100.74, 21.6, 98, 25.24, 94.26, 30.38, 92.95, 35.68, 92.51, 41, 92.2],
]);
// Lower half: from that edge in to the keel in ten places.
const LOWER = table([
  [-4.7, 1.23, 83.1, 1.22, 83, 1.21, 82.91, 1.19, 82.82, 1.09, 82.58, 0.93, 82.38, 0.72, 82.22, 0.49, 82.1, 0.25, 82.01, 0, 81.96],
  [0, 2.56, 83.17, 2.55, 82.97, 2.52, 82.78, 2.47, 82.58, 2.27, 82.08, 1.94, 81.66, 1.51, 81.33, 1.03, 81.08, 0.53, 80.89, 0, 80.79],
  [25, 11.23, 86.47, 11.16, 85.34, 10.95, 84.23, 10.62, 83.14, 9.61, 81.23, 8.11, 79.67, 6.28, 78.5, 4.27, 77.69, 2.17, 77.18, 0, 77.07],
  [50, 17.2, 88.68, 17.09, 87.28, 16.76, 85.92, 16.24, 84.62, 14.45, 82.06, 12.01, 80.1, 9.2, 78.71, 6.22, 77.72, 3.14, 77.14, 0, 77.02],
  [75, 20.21, 89.62, 20.09, 88.1, 19.74, 86.61, 19.16, 85.19, 17.03, 82.27, 14.07, 80.19, 10.71, 78.79, 7.26, 77.84, 3.63, 77.62, 0, 77.49],
  [100, 24.1, 89.7, 22.65, 89.2, 22.02, 87.67, 21.54, 86.08, 19.15, 82.9, 15.76, 80.78, 11.94, 79.56, 8, 78.84, 4.01, 78.42, 0, 78.26],
  [125, 27.4, 90.2, 25.62, 89.73, 24.35, 88.3, 23.5, 86.56, 20.67, 83.39, 16.91, 81.36, 12.82, 80.13, 8.56, 79.76, 4.28, 79.58, 0, 79.44],
  [150, 30.5, 90.3, 28.25, 89.46, 26.07, 88.45, 23.98, 87.28, 20.64, 84.59, 16.89, 82.5, 12.81, 81.18, 8.59, 80.44, 4.3, 80.27, 0, 80.22],
  [175, 34.7, 90.5, 31.59, 90.04, 28.51, 89.19, 25.51, 88.09, 21.58, 85.94, 17.52, 84.06, 13.26, 82.7, 8.92, 81.62, 4.47, 81.11, 0, 80.88],
  [200, 40.3, 90.6, 36.24, 90.3, 32.2, 89.68, 28.22, 88.72, 23.51, 87.56, 18.99, 85.81, 14.36, 84.38, 9.66, 83.18, 4.85, 82.6, 0, 82.41],
  [243, 52.5, 91, 44.19, 89.76, 35.82, 88.96, 27.5, 87.8, 22.98, 86.6, 18.47, 85.38, 13.93, 84.27, 9.33, 83.46, 4.67, 83.05, 0, 82.9],
  [265, 54, 90.2, 45.51, 89.7, 37.03, 89.1, 28.7, 87.4, 23.93, 86.49, 19.19, 85.46, 14.45, 84.41, 9.68, 83.55, 4.85, 83.11, 0, 82.9],
]);

// The sharp edge of the strakes as they widen towards the wing: FS, BL, WL.
const EDGE = table([[200, 40.3, 90.6], [212, 44.3, 90.8], [225, 48.4, 90.95], [234, 50.7, 91], [244, 52.5, 91], [251, 53.4, 91], [258.74, 54, 91]]);
// Foot of the step that opens between the body and the wing ahead of the flap: FS, WL.
const STEP = table([[342, 98.35], [350, 97.6], [360, 96.2], [374.5, 94.1]]);
// Lower edge of the shelf that carries the tail, at BL 41: FS, WL.
const SHELF = table([[342, 90.2], [360, 88.6], [374.5, 86.9], [390, 85.5], [405, 84.8], [425, 84.6], [442, 85], [463, 86.1], [485, 87.3], [497.5, 87.9]]);

// The trunk that carries air from the intake to the engine: FS, then BL and WL of thirteen
// places from the middle of its top, over the shoulder and round to the keel.
const TRUNK = table([
  [161, 0, 76.9, 8.4, 77.1, 15.3, 78.2, 20.9, 79.3, 24, 78, 25.6, 75, 26.2, 71.8, 25.6, 68.2, 23.4, 64.6, 19.7, 61.5, 14.3, 59, 7.5, 57.5, 0, 57],
  [167, 0, 77.4, 8.7, 77.7, 15.8, 78.8, 21.6, 79.6, 24.8, 78.2, 26.6, 75.1, 27.2, 71.7, 26.6, 67.8, 24.3, 63.9, 20.4, 60.6, 14.8, 58, 7.8, 56.4, 0, 55.9],
  [178, 0, 78.4, 8.9, 78.7, 16.2, 79.6, 22.3, 80, 25.6, 78.5, 27.5, 75.3, 28.1, 71.8, 27.4, 67.6, 25, 63.6, 21, 60.1, 15.2, 57.4, 8, 55.7, 0, 55.2],
  [200, 0, 80.8, 9, 80.9, 16.5, 81, 22.8, 80.7, 26.2, 79.1, 28, 76, 28.7, 72.3, 27.9, 67.8, 25.5, 63.7, 21.4, 60, 15.4, 57, 8, 55.2, 0, 54.7],
  [225, 0, 82, 9, 82.3, 16.5, 82.6, 23.3, 82.4, 26.8, 80.8, 28.2, 78, 28.9, 73.6, 28, 68.6, 25.6, 64.4, 21.5, 60.5, 15.5, 57.2, 8, 55, 0, 54.3],
  [243, 0, 83, 9, 83.5, 16.5, 84.5, 23.5, 86, 27.3, 86.6, 27.9, 80.4, 29, 73.8, 28.1, 68.7, 25.7, 64.9, 21.6, 61, 15.5, 57.5, 8, 55.1, 0, 54.3],
  [264, 0, 85, 9, 85, 16.5, 85.5, 24, 87, 28.5, 88, 28.8, 80.8, 29.2, 74.5, 28.3, 69, 25.8, 65, 21.7, 61, 15.6, 57.3, 8, 54.9, 0, 54.1],
  [300, 0, 85, 9, 85, 16.5, 85.5, 24, 87, 28.5, 88, 28.8, 81, 29.1, 74.8, 28.2, 69.3, 25.7, 65.2, 21.6, 61.2, 15.5, 57.5, 8, 55.1, 0, 54.3],
  [343, 0, 85, 9, 85, 16.5, 85.5, 24, 87, 28.5, 88, 28.6, 81.4, 28.7, 75.7, 27.9, 70.2, 25.5, 66.1, 21.5, 62.1, 15.5, 58.5, 8, 56.1, 0, 55.4],
  [386, 0, 88, 9, 88, 16, 88, 23.5, 88, 28, 88, 28.2, 82.3, 28, 77, 27, 71.5, 24.7, 67.3, 20.8, 63.4, 15, 60, 7.8, 57.9, 0, 57.2],
  [412, 0, 92, 9, 92, 16, 91, 23.5, 90, 27.7, 88, 27.6, 83, 27.3, 78.5, 26.2, 72.8, 23.9, 68.6, 20.1, 64.8, 14.5, 61.5, 7.5, 59.4, 0, 58.8],
  [440, 0, 98, 9, 97, 15.5, 95, 23, 92, 27, 88.5, 26.8, 84, 26.4, 80, 25.2, 74.3, 23, 70, 19.4, 66.2, 14, 62.9, 7.3, 60.8, 0, 60.2],
  [463, 0, 103, 9, 102, 15, 99, 22, 94, 25.6, 89.5, 25.6, 86, 25.2, 82.5, 24.2, 76.6, 22.1, 72, 18.7, 68, 13.5, 64.6, 7, 62.4, 0, 61.8],
  [485, 0, 108, 9, 107, 15, 103, 21, 97, 24, 92.5, 24.4, 88.5, 24.1, 85, 23.2, 79, 21.2, 74, 17.9, 69.9, 13, 66.5, 6.7, 64.3, 0, 63.7],
  [497.5, 0, 111, 9, 109.5, 15, 105.5, 20, 99.5, 22.7, 95, 23.4, 91, 23.3, 87, 22.4, 80.5, 20.4, 75.3, 17.2, 71.1, 12.5, 67.8, 6.4, 65.7, 0, 65.1],
]);
// How far aft each of those places starts: the upper lip reaches ahead of the lower one.
const LIP = [144.2, 144.5, 148.8, 153.2, 156, 158.4, 160.4, 161, 161, 161, 161, 161, 161];
// The bays of the undercarriage in the trunk, and the openings below them: from BL to BL,
// from FS to FS, height of the ceiling. The nose wheel's lies off to port, away from its door.
export const BAYS = { nose: { bl: [-14, 6.6], fs: [188.6, 246], top: 61.8 }, main: { bl: [7.6, 26.3], fs: [281, 361], top: 80, door: 301.5 } };
// Where the wall between belly and trunk stands, which keeps slow air out of the intake.
const DIVERTER = [[2.5, 155.7], [3.2, 163], [4.7, 173], [9.2, 189], [12.8, 200], [18.3, 215]],
  DIVERTER_AFT = [[20.4, 215], [23.3, 225], [25, 231], [26.6, 238], [27.4, 243], [28, 250], [28.4, 264]];

// The canopy, seen from the side and from above: FS, half width of its foot, height of its top.
const BUBBLE = table([
  [90, 0, 111.8], [91, 2.9, 112.4], [92.5, 4.7, 113.4], [95, 6.6, 114.9], [100, 8.9, 118.1], [105, 10.7, 121], [110, 12.1, 123.9], [117, 13.3, 127.8], [125, 14.1, 131.7], [130, 14.25, 133.6], [135, 14.35, 134.95], [140, 14.35, 135.75],
  [150, 14.2, 136.3], [160, 13.65, 136.05], [175, 12.4, 134.6], [187, 10.7, 132.75], [200, 8.5, 130.45], [210, 6.3, 128.3], [215, 5, 127], [220, 3.3, 125.6], [223, 2, 124.8], [225.4, 0, 124.2],
]);
// Its section, as shares of that width and height, from the top to the foot.
const ARCH = table([
  [100, 0, 1, 0.136, 0.978, 0.267, 0.915, 0.396, 0.833, 0.522, 0.744, 0.641, 0.637, 0.753, 0.51, 0.853, 0.361, 0.94, 0.193, 1, 0],
  [125, 0, 1, 0.21, 0.982, 0.411, 0.928, 0.593, 0.845, 0.752, 0.74, 0.888, 0.617, 0.975, 0.473, 1.019, 0.317, 1.025, 0.158, 1, 0],
  [150, 0, 1, 0.223, 0.986, 0.432, 0.939, 0.629, 0.863, 0.8, 0.76, 0.931, 0.63, 1.008, 0.479, 1.041, 0.32, 1.036, 0.159, 1, 0],
  [175, 0, 1, 0.199, 0.985, 0.39, 0.938, 0.564, 0.86, 0.722, 0.755, 0.852, 0.63, 0.951, 0.486, 1.011, 0.329, 1.025, 0.164, 1, 0],
  [200, 0, 1, 0.157, 0.985, 0.313, 0.946, 0.466, 0.892, 0.61, 0.812, 0.73, 0.691, 0.826, 0.537, 0.906, 0.37, 0.966, 0.19, 1, 0],
]);

// --- Lifting surfaces ---------------------------------------------------------------------
// The wing: a NACA 64A204 section from BL 54 to 180, its front edge swept 40 degrees.
const SWEEP = Math.tan((40 * Math.PI) / 180),
  BACK = 408.95;
export const WING = { root: 54, tip: 180, front: (bl) => 213.43 + SWEEP * bl, slat: (bl) => 288 + (bl - 54) * 0.6984, flap: (bl) => 374.5 + (bl - 41) * 0.1762, flapEnd: 137.5 };
// Share of the chord: height of the middle line, half thickness.
const SECTION = table([
  [0, 0, 0], [0.002, 0.0002, 0.00205], [0.005, 0.0006, 0.00323], [0.0125, 0.00121, 0.00493], [0.025, 0.00211, 0.00677], [0.05, 0.00361, 0.00933], [0.1, 0.00596, 0.01279], [0.15, 0.00781, 0.01522], [0.2, 0.0093, 0.01705], [0.25, 0.01051, 0.01838], [0.3, 0.01148, 0.01931],
  [0.4, 0.01279, 0.01999], [0.5, 0.0133, 0.01883], [0.6, 0.01302, 0.01625], [0.7, 0.01183, 0.01271], [0.8, 0.00935, 0.00857], [0.9, 0.0049, 0.00433], [1, 0, 0.0003],
]);
const wingAt = (bl, fs, side) => {
  const front = WING.front(bl),
    chord = BACK - front,
    [camber, half] = SECTION(clamp((fs - front) / chord, 0, 1));
  return [bl, 91 + (camber + side * half) * chord, fs];
};
// Fin: front and rear edges by height; the rudder's hinge; half thickness.
const FIN = { front: (wl) => 519.4 - (215.4 - wl) * 1.0913, back: (wl) => 526.4 + (wl - 133.6) * 0.502, hinge: (wl) => 497.6 + (wl - 134) * 0.722 };
const lens = (c) => Math.max(0.004, 2 * c * (1 - c));
const finAt = (wl, fs, side) => {
  const front = FIN.front(wl),
    chord = FIN.back(wl) - front;
  return [side * lens(clamp((fs - front) / chord, 0, 1)) * chord * mix(0.053, 0.03, clamp((wl - 134) / 78, 0, 1)), wl, fs];
};

// --- Making surfaces ----------------------------------------------------------------------
class Piece {
  constructor(name, paint, part) {
    Object.assign(this, { name, paint, part, position: [], normal: [], index: [] });
  }
  // A sheet of points in rows, shaded smoothly. `flip` turns it inside out; `skip` leaves
  // out the square behind row i and column j.
  sheet(rows, { flip = false, skip = null } = {}) {
    const base = this.position.length / 3,
      wide = rows[0].length,
      sums = new Map(),
      id = (p) => p.map((v) => Math.round(v * 40)).join(),
      faces = [];
    for (let i = 0; i + 1 < rows.length; i++)
      for (let j = 0; j + 1 < wide; j++)
        for (const tri of [[[i, j], [i + 1, j], [i, j + 1]], [[i, j + 1], [i + 1, j], [i + 1, j + 1]]]) {
          const [a, b, c] = tri.map(([u, v]) => rows[u][v]),
            u = b.map((v, k) => v - a[k]),
            w = c.map((v, k) => v - a[k]);
          let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
          if (Math.hypot(...n) < 1e-5) continue;
          if (flip) n = n.map((v) => -v);
          for (const p of [a, b, c]) {
            const k = id(p),
              sum = sums.get(k) ?? sums.set(k, [0, 0, 0]).get(k);
            for (let q = 0; q < 3; q++) sum[q] += n[q];
          }
          if (!skip?.(i, j)) faces.push((flip ? [tri[0], tri[2], tri[1]] : tri).map(([p, q]) => base + p * wide + q));
        }
    for (const row of rows)
      for (const p of row) {
        const n = sums.get(id(p)) ?? [0, 1, 0],
          l = Math.hypot(...n) || 1;
        this.position.push(...p);
        this.normal.push(n[0] / l, n[1] / l, n[2] / l);
      }
    for (const f of faces) this.index.push(...f);
    return this;
  }
  // A flat face through points in order.
  face(loop, flip = false) {
    const c = [0, 1, 2].map((k) => loop.reduce((sum, p) => sum + p[k], 0) / loop.length),
      closed = [...loop, loop[0]];
    return this.sheet([closed, closed.map(() => c)], { flip });
  }
  box([x0, y0, z0], [x1, y1, z1]) {
    const f = (...p) => this.sheet([[p[0], p[3]], [p[1], p[2]]]);
    f([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
    f([x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]);
    f([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
    f([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]);
    f([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
    f([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1]);
    return this;
  }
  // A round bar from a to b, with a radius at each end.
  bar(a, b, ra, rb = ra, sides = 12, caps = true) {
    const d = b.map((v, i) => v - a[i]),
      l = Math.hypot(...d),
      n = d.map((v) => v / l),
      side = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0],
      cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    let u = cross(side, n);
    const m = Math.hypot(...u);
    u = u.map((v) => v / m);
    const v = cross(n, u),
      loop = (c, r) => range(0, 2 * Math.PI, sides).map((t) => c.map((q, k) => q + r * (u[k] * Math.cos(t) + v[k] * Math.sin(t)))),
      A = loop(a, ra),
      B = loop(b, rb);
    this.sheet([A, B], { flip: true });
    if (caps && ra > 0.05) this.sheet([A.map(() => a), A], { flip: true });
    if (caps && rb > 0.05) this.sheet([B, B.map(() => b)], { flip: true });
    return this;
  }
  // A shape turned about a line along FS or BL: profile of [along, radius].
  turned(profile, [x, y], { axis = 'z', sides = 24, flip = false } = {}) {
    const rows = profile.map(([t, r]) => range(0, 2 * Math.PI, sides).map((a) => (axis === 'z' ? [x + r * Math.sin(a), y + r * Math.cos(a), t] : [t, x + r * Math.sin(a), y + r * Math.cos(a)])));
    return this.sheet(rows, { flip });
  }
  // The other side of the aircraft.
  mirrored(name) {
    const out = new Piece(name, this.paint, this.part);
    out.position = this.position.map((v, i) => (i % 3 ? v : -v));
    out.normal = this.normal.map((v, i) => (i % 3 ? v : -v));
    for (let i = 0; i < this.index.length; i += 3) out.index.push(this.index[i], this.index[i + 2], this.index[i + 1]);
    return out;
  }
}

// Evens out the shading where sheets meet without a crease.
function weld(pieces) {
  const spots = new Map();
  for (const p of pieces)
    for (let i = 0; i < p.position.length; i += 3) {
      const k = [0, 1, 2].map((q) => Math.round(p.position[i + q] * 20)).join();
      (spots.get(k) ?? spots.set(k, []).get(k)).push([p, i, p.normal.slice(i, i + 3)]);
    }
  for (const spot of spots.values())
    for (const [p, i, n] of spot) {
      const sum = [0, 0, 0];
      for (const [, , m] of spot) if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] > 0.8) for (let q = 0; q < 3; q++) sum[q] += m[q];
      const l = Math.hypot(...sum) || 1;
      for (let q = 0; q < 3; q++) p.normal[i + q] = sum[q] / l;
    }
}

// A surface with two sides between a front and a back line, closed all round. at(s, fs, side)
// is a place on its skin; `nose` crowds the points towards a rounded front edge; `ends` says
// whether its first and last span get a wall. Spans run out to starboard, or up when `flip` is set.
function foil(piece, at, spans, front, back, steps, { flip = false, nose = false, ends = [true, true] } = {}) {
  const ts = range(0, 1, steps).map((k) => (nose ? k * k * (1.6 - 0.6 * k) : k)),
    [top, under] = [1, -1].map((side) => spans.map((s) => ts.map((t) => at(s, mix(front(s), back(s), t), side))));
  piece.sheet(top, { flip: !flip }).sheet(under, { flip });
  const rim = (rows, end) => rows.map((r) => r.at(end));
  if (ends[0]) piece.sheet([top[0], under[0]], { flip });
  if (ends[1]) piece.sheet([top.at(-1), under.at(-1)], { flip: !flip });
  if (!nose) piece.sheet([rim(top, 0), rim(under, 0)], { flip: !flip });
  return piece.sheet([rim(top, -1), rim(under, -1)], { flip });
}

// A strip in the gap beside a moving part, halfway through its depth. Without it the sky would
// show there as a bright line.
function seal(piece, at, spans, edge, reach) {
  piece.sheet(spans.map((s) => [edge(s), edge(s) + reach].map((fs) => {
    const [a, b] = [1, -1].map((side) => at(s, fs, side));
    return a.map((v, i) => (v + b[i]) / 2);
  })));
}

export function buildShape() {
  const out = [];
  const piece = (name, paint = 'skin', part = 'body') => {
    const p = new Piece(name, paint, part);
    out.push(p);
    return p;
  };
  const pair = (name, paint, part, make) => {
    const p = piece(name + '_R', paint, part);
    make(p);
    out.push(p.mirrored(name + '_L'));
    return p;
  };
  // Whole sections from one half: from the crown out, and from the edge in to the keel.
  const over = (half) => [...half.slice(1).reverse().map(across), ...half],
    below = (half) => [...half, ...half.slice(0, -1).reverse().map(across)];

  // --- Body. The skin runs in one sheet from the radome to the tail, open at the cockpit.
  const FORE = [-4.7, -4.2, -3, -1, 1.5, 5, 9, 14, 20, 27, 35, 43, 51, 59, 67, 75, 82, 88, 94, 100, 108, 116, 124, 132, 140, 148, 156, 164, 170, 176, 184, 192, 200, 208, 216, 225, 234, 243, 251, 258.74, 261, 265, 271, 279],
    ROOT = range(0, 1, 8),
    root = (t) => mix(288, 374.5, t),
    AFT = [385, 396, 408, 420, 432, 444, 456, 468, 480, 490, 497.5];
  const upper = (fs) => points(UPPER(fs), fs);
  const lower = (fs) => {
    const p = points(LOWER(fs), fs);
    const [x, y] = fs > 258.74 ? wingAt(54, fs, -1) : fs > 200 ? EDGE(fs) : upper(fs).at(-1),
      d = [x - p[0][0], y - p[0][1]];
    return p.map(([a, b], i) => [a + d[0] * Math.max(0, 1 - i / 3), b + d[1] * Math.max(0, 1 - i / 3), fs]);
  };
  // How far out the skin lies at a station and a height.
  const sideAt = (fs, y) => {
    const p = upper(fs),
      i = p.findIndex((q, k) => k > 0 && q[1] <= y);
    return mix(p[i - 1][0], p[i][0], (p[i - 1][1] - y) / (p[i - 1][1] - p[i][1]));
  };
  const body = piece('body');
  const long = [...FORE, ...ROOT.map(root), ...AFT];
  body.sheet(long.map((fs) => over(upper(fs))), { skip: (i, j) => long[i] >= 116 && long[i] < 176 && Math.abs(j - 12.5) < 4 });
  body.sheet(FORE.slice(0, FORE.indexOf(265) + 1).map((fs) => below(lower(fs))));
  // From BL 41 to the edge of the strake, or to the wing, whose skin it continues.
  const strip = (fs, far = fs) => {
    const inner = fs > 342 ? [41, STEP(fs)[0], fs] : upper(fs).at(-1),
      outer = far > 258.74 ? wingAt(54, far, 1) : [...EDGE(fs), fs];
    return [inner, inner.map((v, k) => (v + outer[k]) / 2 + (k === 1 ? 0.5 * clamp((288 - fs) / 40, 0, 1) * clamp((outer[0] - inner[0]) / 11, 0, 1) : 0)), outer];
  };
  const inboard = (fs, far = fs) => {
    const edge = wingAt(54, far, -1);
    return [edge, [45.5, mix(edge[1], 89.1, 0.5), mix(far, fs, 0.65)], [37, 89.1, fs], [28.7, 87.4, fs], [24, 85, fs]];
  };
  const shelf = (fs) => {
    const y = SHELF(fs)[0],
      k = mix(1, 0.35, clamp((fs - 405) / 92, 0, 1));
    return [[41, y, fs], [36, y - 0.4 * k, fs], [31, y - 1.6 * k, fs], [27, y - 4.5 * k, fs], [22, y - 9 * k, fs]];
  };
  pair('flank', 'skin', 'body', (p) => {
    const rows = [...FORE.filter((fs) => fs >= 200).map((fs) => strip(fs)), ...ROOT.map((t) => strip(root(t), mix(288, WING.flap(54), t)))];
    p.sheet(rows);
    const low = [265, 271, 279, 288].map((fs) => inboard(fs)).concat(ROOT.slice(1).map((t) => inboard(root(t), mix(288, WING.flap(54), t))));
    p.sheet(low);
    // Closed where the flaps along both edges of the wing hinge away from it.
    p.sheet([rows.at(-1), [0, 1, 2].map((i) => low.at(-1)[2 - i])]);
    const front = [258.74, 261, 265, 271, 279, 288];
    p.sheet([front.map((fs) => wingAt(54, fs, 1)), front.map((fs) => wingAt(54, fs, -1))], { flip: true });
    // The shelf: its flat side and its floor.
    const side = [...ROOT.map(root).filter((fs) => fs > 340), ...AFT];
    p.sheet([side.map((fs) => upper(fs).at(-1)), side.map((fs) => shelf(fs)[0])], { flip: true });
    p.sheet(side.map(shelf));
    p.sheet([upper(497.5).slice(9), shelf(497.5).reverse()]);
    // The cover of the speedbrake's jack, in the corner between shelf and body.
    p.sheet([[462, 0], [470, 0.55], [477, 0.9], [482.5, 1], [488, 0.96], [493.6, 0.8], [493.8, 0]].map(([fs, h]) => {
      const skin = upper(Math.min(fs, 497.5)).slice(8, 12);
      return [...skin, skin.at(-1)].map(([x, y], i) => [x + 0.5 * h * (i === 1), y - 0.25 + 3.3 * h * [0, 0.72, 1, 0.12, 0][i], fs]);
    }));
  });

  // --- The trunk below, its lip, and the duct inside.
  const START = [161, 163.5, 167, 172, 179],
    BACKWARD = [185, 193, 201, 210, 219, 228, 236, 243, 252, 264, 276, 288, 300, 314, 328, 343, 358, 372, 386, 400, 414, 428, 442, 456, 470, 484, 497.5];
  const trunk = (fs) => points(TRUNK(fs), fs);
  const mouth = (fs) => trunk(fs).map(([x, y], i) => [x, y, mix(LIP[i], 179, (fs - 161) / 18)]);
  const ring = (half) => [...half, ...half.slice(0, -1).reverse().map(across)];
  const lengths = [...START, ...BACKWARD];
  piece('trunk', 'skin', 'trunk').sheet([...START.map((fs) => ring(mouth(fs))), ...BACKWARD.map((fs) => ring(trunk(fs)))], { skip: (i, j) => lengths[i] >= 264 && Math.abs(j - 11.5) > 8 });
  // The same section drawn in by d, starting z further aft than the lip.
  const inset = (fs, d, z = null) => {
    const p = trunk(fs);
    return ring(p.map(([x, y], i) => {
      const a = p[i - 1] ?? across(p[1]),
        b = p[i + 1] ?? across(p[11]),
        t = [b[0] - a[0], b[1] - a[1]],
        l = Math.hypot(...t);
      return [i % 12 ? x + (t[1] / l) * d : 0, y - (t[0] / l) * d, z === null ? fs : LIP[i] + z];
    }));
  };
  piece('lip', 'skin', 'trunk').sheet([[0, 0], [-0.45, 0.16], [-0.68, 0.45], [-0.55, 0.78], [0.1, 1.0], [2, 1.12]].map(([z, d]) => inset(161, d, z)), { flip: true });
  // Behind the lip the floor of the duct climbs over the bay of the nose wheel.
  const FLOOR = table([[161, 1, 0], [168, 0.96, 0], [179, 0.85, 0], [192, 0.74, 0.4], [208, 0.7, 1.2], [226, 0.72, 2], [250, 0.74, 3]]);
  const tube = (fs, d, z = null) => {
    const [k, narrow] = FLOOR(fs),
      row = inset(fs, d, z),
      top = Math.max(...row.map((p) => p[1]));
    return row.map(([x, y, at]) => [x - Math.sign(x) * Math.min(Math.abs(x), narrow), top + (y - top) * k, at]);
  };
  const duct = [[2, 1.12], [8, 1.2], [14, 1.3], [21, 1.4]].map(([z, d]) => tube(161 + z, d, z)).concat([[192, 1.8], [208, 2.4], [226, 3.2], [250, 4.4]].map(([fs, d]) => tube(fs, d)));
  piece('duct', 'skin', 'duct').sheet(duct, { flip: true }).sheet([duct.at(-1), duct.at(-1).map(() => [0, 72, 250])], { flip: true });
  foil(piece('strut', 'skin', 'duct'), (y, fs, side) => [side * 3.2 * lens(clamp((fs - 171) / 15, 0, 1)), y, fs], [59, 79.4], () => 171, () => 186, 6, { flip: true });
  // The wall that splits the slow air along the belly from what the engine breathes, and
  // the slots of the cooling air inlets halfway along it.
  // Height of the trunk's upper side, where that wall stands.
  const roofAt = (x, fs) => {
    const p = trunk(fs < 179 ? mix(161, 179, (fs - LIP[0]) / (179 - LIP[0])) : fs),
      i = Math.max(1, p.findIndex((q, k) => k > 0 && q[0] >= x));
    return mix(p[i - 1][1], p[i][1], clamp((x - p[i - 1][0]) / (p[i][0] - p[i - 1][0]), 0, 1));
  };
  pair('diverter', 'skin', 'trunk', (p) => {
    for (const line of [[[0, 155.7], [2.5, 155.7]], DIVERTER, DIVERTER_AFT]) p.sheet(line.map(([x, fs]) => [88.6, roofAt(x, fs) - 0.1].map((y) => [x, y, fs])));
  });
  pair('slot', 'dark', 'trunk', (p) => p.sheet([88, 80.5].map((y) => [18.3, 20.4].map((x) => [x, y, 215.6])), { flip: true }));

  // --- Round the engine: from the shape of the body to a circle.
  const whole = [...upper(497.5).slice(0, 10), ...trunk(497.5).slice(5)];
  piece('tail').sheet([497.5, 500, 502.5, 505, 507.4].map((fs) => ring(whole.map(([x, y]) => {
    const t = (fs - 497.5) / 9.9,
      a = Math.atan2(x, y - 90.4);
    return [mix(x, 21.75 * Math.sin(a), t), mix(y, 90.4 + 21.75 * Math.cos(a), t), fs];
  }))));

  // --- Wings, with the flaps along both edges as pieces of their own.
  const spans = (a, b, n) => range(a, b, n);
  pair('wing', 'skin', 'wing', (p) => {
    // Panels that meet share their points and have no wall between them, or bright specks would
    // show along the joint.
    foil(p, wingAt, spans(54, 137.5, 7), WING.slat, WING.flap, 8, { ends: [false, false] });
    // Within the body, a wall closes the root for when the wing is torn off.
    p.sheet([0.94, -0.94].map((side) => range(0, 1, 8).map((t) => wingAt(51, mix(WING.slat(51), WING.flap(51), t), side))));
    foil(p, wingAt, spans(137.5, 180, 4), WING.slat, WING.flap, 8, { ends: [false, true] });
    foil(p, wingAt, spans(137.5, 180, 4), WING.flap, () => BACK, 3);
    seal(p, wingAt, spans(54.2, 137.2, 7), (bl) => WING.flap(bl) - 0.05, 0.3);
    seal(p, wingAt, spans(54.2, 179.7, 11), (bl) => WING.slat(bl) - 0.2, 0.25);
  });
  pair('slat', 'skin', 'wing', (p) => foil(p, wingAt, spans(54.15, 179.7, 11), WING.front, (bl) => WING.slat(bl) - 0.15, 7, { nose: true }));
  pair('flaperon', 'skin', 'wing', (p) => foil(p, wingAt, spans(41.2, 137.2, 8), (bl) => WING.flap(bl) + 0.2, () => BACK, 4));

  // --- Tailplanes: ten degrees down, their rear corners cropped.
  const DOWN = Math.tan((10 * Math.PI) / 180),
    stabFront = (bl) => 452.5 + SWEEP * (bl - 41),
    stabBack = (bl) => 547 - 9 * clamp((bl - 98.4) / 11.5, 0, 1);
  pair('stab', 'skin', 'stab', (p) => foil(p, (bl, fs, side) => {
    const front = stabFront(bl),
      chord = stabBack(bl) - front,
      h = side * lens(clamp((fs - front) / chord, 0, 1)) * chord * mix(0.06, 0.035, (bl - 41) / 68.9);
    return [bl + h * 0.174, 90.4 - DOWN * (bl - 41) + h * 0.985, fs];
  }, [41.3, 52, 63, 75, 87, 98.4, 104, 109.9], stabFront, stabBack, 10));

  // --- Fin and rudder.
  const fin = piece('fin', 'skin', 'fin');
  foil(fin, finAt, [126, 134, 148, 162, 176, 190, 202], FIN.front, (wl) => Math.min(FIN.hinge(wl), FIN.back(wl)), 9, { flip: true });
  foil(fin, finAt, [202, 208, 214.6, 215.4], FIN.front, FIN.back, 10, { flip: true });
  // The rudder's lower edge follows the base, which falls away to the rear.
  const rudderAt = (wl, fs, side) => finAt(wl, fs, side).map((v, i) => (i === 1 ? v - 0.95 * clamp((fs - 498) / 29, 0, 1) * clamp((148 - wl) / 13, 0, 1) : v));
  foil(piece('rudder', 'skin', 'fin'), rudderAt, spans(134.8, 201.7, 6), (wl) => FIN.hinge(wl) + 0.2, FIN.back, 5, { flip: true });
  seal(fin, finAt, [134.9, 201.9], (wl) => FIN.hinge(wl) - 0.05, 0.3);
  seal(fin, (fs, wl, side) => finAt(wl, fs, side), [FIN.hinge(202), FIN.back(201.7) - 0.3], () => 201.65, 0.4);
  // The long base of the fin: flat sides, a sloping shoulder, and a blunt end over the nozzle.
  const base = table([
    // FS, top, half width, height of the shoulder, bottom, half width of the top
    [316, 115.9, 1.2, 114, 109, 0.4], [326, 115.75, 2.2, 114, 109, 0.9], [336, 116, 3, 114, 109, 1.4], [345, 116.9, 3.8, 114.3, 109, 1.8], [353, 118.4, 4.7, 114.5, 109, 2.2], [362, 120.4, 5.8, 114.7, 109, 2.5], [374, 123.1, 7, 115, 109, 2], [390, 126.7, 7.3, 117.7, 109, 1.3], [405, 130, 7.3, 120.4, 109, 0.9], [419, 133.1, 7.3, 122.8, 109, 0.8],
    [433.4, 136.2, 7.1, 125.6, 109, 0.8], [451, 135.8, 6.6, 130.6, 109, 2.1], [463, 135.4, 6.3, 132.4, 109, 2.7], [475, 135.1, 6, 133.2, 109, 3], [489.6, 134.7, 4.9, 133.6, 110.5, 3.2], [490, 134.7, 4.9, 133.6, 116.6, 3.2], [500, 134.4, 4.1, 133.4, 116.2, 2.9], [512, 134, 3.2, 133.1, 115.6, 2.4], [521, 133.7, 2.6, 132.8, 115.2, 2],
  ]);
  const baseRing = (fs, from = null, to = null) => {
    const [top, w, crease, bottom, tip] = base(Math.min(fs, 521)),
      a = from ?? bottom,
      b = to ?? top,
      c = to ? to - 0.8 : crease;
    return ring([[0, a], [w * 0.86, a], [w, a + 0.9], [w, mix(a + 0.9, c, 0.92)], [w * 0.97, c + 0.25], [mix(w, to ? w * 0.9 : tip, 0.5), mix(c, b, 0.55)], [to ? w * 0.8 : tip, b - 0.15], [0, b]].reverse().map(([x, y]) => [x, y, fs]));
  };
  const drawn = (loop, k, fs) => {
    const ys = loop.map((p) => p[1]),
      y = (Math.max(...ys) + Math.min(...ys)) / 2;
    return loop.map(([x, h]) => [x * k, y + (h - y) * k, fs]);
  };
  const foot = piece('fin base', 'skin', 'base');
  foot.sheet([316, 326, 336, 345, 353, 362, 368, 374, 382, 390, 398, 405, 412, 419, 427, 433.4, 443, 451, 457, 463, 475, 483, 489.6, 490, 500, 512, 521].map((fs) => baseRing(fs)));
  for (const [from, to, end] of [[115.2, 124.2, 526.6], [124, 133.7, 529.8]]) {
    const loop = baseRing(521, from, to),
      k = from < 120 ? 0.62 : 0.84;
    foot.sheet([loop, ...[[k, 1.7], [k * 0.93, 0.5], [k * 0.78, 0]].map(([x, e]) => drawn(loop, 1 - (1 - x) * 0.1, end - e).map(([q, y, fs], i) => [loop[i][0] * x, y, fs])), drawn(loop, 0, end)]);
  }
  // A dark block fills the front of the gap below it; the white lamp at the tail sits in the
  // corner between its two ends.
  piece('fin base', 'dark', 'base').box([-2.4, 110, 489], [2.4, 118, 496.6]).box([-1, 123.4, 526], [1, 123.98, 527.6]);
  piece('fin base', 'skin', 'base').turned([[526, 1.1], [528.9, 1.1], [529, 1]], [0, 122.6], { sides: 12 });
  piece('lamp', 'lamp', 'base').turned([[529, 0.9], [530, 0.76], [530.4, 0]], [0, 122.6], { sides: 12 });
  // On top of the fin: the housing of the rear warning aerials, and a rod through its edge.
  fin.sheet([[531, 0.2, 0.2], [535, 1, 1.7], [541, 1.65, 2.6], [549, 2.05, 2.85], [558, 2.3, 3], [566.6, 2.3, 3], [567.6, 2.1, 2.7], [567.9, 0, 0]].map(([fs, w, h]) => ring([[0, 1], [0.8, 1], [1, 0.75], [1, -0.75], [0.8, -1], [0, -1]].map(([x, y]) => [x * w, 212.75 + y * h, fs]))));
  piece('aerials', 'metal', 'fin').bar([0, 194.4, 491], [0, 194.4, 505], 0.3, 0.42, 8);

  // --- Ventral fins, canted out by fifteen degrees; their lower edge slopes up to the rear.
  pair('ventral', 'skin', 'ventral', (p) => {
    const CANT = Math.tan((15 * Math.PI) / 180),
      front = (t) => mix(387, 402.5, t),
      back = (t) => mix(441.5, 440, t);
    foil(p, (t, fs, side) => {
      const c = clamp((fs - front(t)) / (back(t) - front(t)), 0, 1),
        root = mix(63, 66, c),
        wl = mix(root, mix(38.4, 47.4, c), t);
      return [17.6 + (root - wl) * CANT + side * lens(c) * 1.7, wl, fs];
    }, range(-0.12, 1, 4), front, back, 7);
  });

  // --- Speedbrakes: a pair of wedges behind each shelf, which open like jaws.
  const JAW = [24, 30, 35.5, 41],
    middle = (x, t) => 90.9 - t * (0.4 + (x - 30.2) * 0.14);
  for (const [name, side] of [['brake_up', 1], ['brake_down', -1]])
    pair(name, 'skin', 'body', (p) => {
      const skin = (side > 0 ? upper(497.5).slice(9) : shelf(497.5)).sort((a, b) => a[0] - b[0]),
        height = (x) => {
          let i = 0;
          while (i < skin.length - 2 && x > skin[i + 1][0]) i++;
          return mix(skin[i][1], skin[i + 1][1], clamp((x - skin[i][0]) / (skin[i + 1][0] - skin[i][0]), 0, 1));
        };
      const rows = [0, 0.3, 0.62, 1].map((t) => JAW.map((x) => [
          x > 38 ? x - 3 * t : x,
          mix(side > 0 ? Math.min(height(x), 94.6) : Math.max(height(x), 86.4), middle(x, t) + side * 0.32, t ** 1.08),
          mix(497.7, 537.4, t) - (x < 27 ? 0.8 * t : 0),
        ])),
        inner = rows.map((r) => r.map(([x, , fs]) => [x, middle(x, (fs - 497.7) / 39.7) + side * 0.06, fs])),
        rim = (f, flip) => p.sheet([f(rows), f(inner)], { flip });
      p.sheet(rows, { flip: side < 0 }).sheet(inner, { flip: side > 0 });
      rim((r) => r.map((q) => q.at(-1)), side > 0);
      rim((r) => r.map((q) => q[0]), side < 0);
      rim((r) => r.at(-1), side < 0);
      rim((r) => r[0], side > 0);
    });

  // --- Wing tips: the launch rail and, on it, a smoke pod in the shape of a slim missile.
  pair('rail', 'skin', 'pod', (p) => {
    p.sheet([[318, 0.1, 0.1], [324, 0.9, 1.1], [334, 1.5, 1.75], [405, 1.5, 1.75], [416, 1.1, 1.2], [419.5, 0.2, 0.2]].map(([fs, w, h]) => ring([[0, 1], [0.8, 0.9], [1, 0.4], [1, -0.4], [0.8, -0.9], [0, -1]].map(([x, y]) => [x * w, y * h, fs])).map(([x, y, z]) => [182 + x, 91.1 + y, z])));
    p.box([183, 90.2, 338], [186.4, 91.9, 404]);
    p.turned([[299.5, 0.05], [300.4, 1.3], [302.5, 2.1], [306, 2.5], [410, 2.5], [412.6, 2.3], [412.8, 0]], [188.6, 91], { sides: 14 });
    for (const [a, b, c, d, r] of [[309, 318.5, 321.5, 321.5, 8.6], [389, 401, 411, 411, 12.4]])
      for (let i = 0; i < 4; i++) {
        const t = Math.PI / 4 + (i * Math.PI) / 2,
          [s, k] = [Math.sin(t), Math.cos(t)],
          to = (q, fs, e) => [188.6 + s * q + k * e, 91 + k * q - s * e, fs];
        for (const e of [0.16, -0.16]) p.sheet([[to(2.2, a, e), to(2.2, d, e)], [to(r, b, e), to(r, c, e)]], { flip: e < 0 });
      }
  });

  // --- Engine: a dark ring, twelve petals, and what glows behind them.
  piece('ring', 'metal', 'engine').turned([[507, 21.55], [507.8, 21.8], [514.6, 21.7], [515.6, 21.3], [515.6, 20.4]], [0, 90.4], { sides: 48 });
  const PETALS = 12,
    petal = ([fs, r, groove]) => range(0, 1, PETALS * 6).map((k) => {
      const t = k * 2 * Math.PI,
        q = r * (1 - groove * (Math.abs(((k * PETALS) % 1) - 0.5) * 2) ** 5);
      return [q * Math.sin(t), mix(90.4, 89.8, clamp((fs - 515) / 26, 0, 1)) + q * Math.cos(t), fs];
    });
  // Drawn shut and wide open; f16-model.js moves it between the two.
  const flaps = (open) => {
    const exit = mix(13.7, 18.9, open),
      throat = mix(11.4, 15.4, open),
      end = mix(541.6, 542.9, open),
      skin = [0, 0.1, 0.25, 0.42, 0.6, 0.78, 0.92, 1].map((t) => [mix(515, end, t), 21.3 - (21.3 - exit) * t ** 1.5, mix(0.004, 0.035, t)]);
    return new Piece('nozzle', 'metal', 'engine').sheet([...skin, [end + 0.1, exit - 0.35, 0.035], [end - 0.6, exit - 0.75, 0.03], [mix(end, 526, 0.5), mix(exit - 0.9, throat, 0.55), 0.03], [526, throat, 0.03], [517, mix(throat, 18.4, 0.72), 0.02], [509, 18.4, 0]].map(petal));
  };
  const shut = flaps(0);
  shut.open = flaps(1);
  out.push(shut);
  piece('chamber', 'soot', 'engine').turned([[511, 18.4], [468, 18.2], [468, 0]], [0, 90.4], { sides: 32, flip: true });
  piece('holder', 'soot', 'engine').turned([[472, 13], [469.5, 11.8], [472, 10.6]], [0, 90.4], { sides: 32 }).turned([[472, 7.4], [469.5, 6.2], [472, 5]], [0, 90.4], { sides: 32 });

  // --- Canopy: one clear bubble as far as a hoop behind the seat, and a fixed pane after it.
  const skinAt = (fs, bl) => {
    const p = upper(fs);
    let i = 0;
    while (i < p.length - 2 && bl > p[i + 1][0]) i++;
    return mix(p[i][1], p[i + 1][1], clamp((bl - p[i][0]) / (p[i + 1][0] - p[i][0] || 1), 0, 1));
  };
  // k runs from the port foot, -1, over the top to the starboard one. The hoop leans back.
  const lean = (fs) => (fs < 171.6 ? 7.4 * clamp((fs - 118) / 53.6, 0, 1) ** 2 : fs < 179.8 ? mix(7.4, 5.3, (fs - 171.6) / 8.2) : 5.3 * clamp((225.4 - fs) / 45.6, 0, 1));
  const arched = (fs, k) => {
    const arch = ARCH(fs),
      s = Math.abs(k) * 9,
      i = Math.min(8, Math.floor(s)),
      t = s - i,
      at = (j, q) => (j < 0 ? (q ? 1 : -1) : 1) * arch[2 * Math.min(Math.abs(j), 9) + q];
    return [0, 1].map((q) => {
      const [a, b, c, d] = [i - 1, i, i + 1, i + 2].map((j) => at(j, q));
      return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    });
  };
  const bubble = (from, k, grow = 0) => {
    const fs = from + lean(from) * arched(from, k)[1],
      [w, top] = BUBBLE(fs),
      [u, v] = arched(fs, k),
      foot = Math.min(skinAt(fs, w) - 0.25, top);
    return [Math.sign(k) * (w * u + grow * Math.min(1, 1.3 * u)), foot + (top - foot) * v + grow * v, fs];
  };
  const arc = range(-1, 1, 32);
  piece('canopy', 'glass', 'glass').sheet([90, 90.5, 91.5, 93, 95, 98, 101.5, 105.5, 110, 115, 121, 127, 133, 139, 145, 151, 157, 164, 171.6].map((fs) => arc.map((k) => bubble(fs, k))));
  piece('rear window', 'pane', 'glass').sheet([179.8, 184, 189, 195, 201, 207, 213, 218, 222, 224.4, 225.4].map((fs) => arc.map((k) => bubble(fs, k))));
  const hoop = (paint, rows, flip) => piece('bow', paint, 'frame').sheet(rows.map(([fs, grow]) => arc.map((k) => bubble(fs, k, grow))), { flip });
  hoop('frame', [[171.42, 0.03], [171.45, 0.14], [172, 0.24], [175.7, 0.24], [175.95, 0.1], [176.2, 0.24], [179.4, 0.24], [179.95, 0.14], [180, -0.3]], false);
  // Everything round the glass is black on the inside.
  hoop('dark', [[171.41, 0.05], [171.4, -0.3], [171.8, -1.2], [179.6, -1.2], [180, -0.3]], true);
  const rail = (paint, places, across, flip) => pair('sill', paint, 'frame', (p) => {
    // How far round the arch a place h inches above the foot lies.
    const round = (fs, h) => {
      let a = 0.4,
        b = 1;
      const foot = bubble(fs, 1)[1],
        rise = Math.min(h, 0.55 * (BUBBLE(fs)[1] - foot));
      for (let i = 0; i < 14; i++) {
        const m = (a + b) / 2;
        if (bubble(fs, m)[1] - foot > rise) a = m;
        else b = m;
      }
      return a;
    };
    p.sheet(places.map((fs) => across.map(([h, grow]) => {
      const q = bubble(fs, round(fs, Math.max(0, h)), grow);
      return [q[0], q[1] + Math.min(0, h), q[2]];
    })), { flip });
  });
  rail('frame', [90.4, 91, 92, 93.5, 96, 99, 103, 108, 114, 121, 129, 137, 146, 155, 164, 173, 182, 190, 198, 206, 213, 219, 223, 225], [[2.3, 0.02], [2.2, 0.2], [1.1, 0.24], [0, 0.26], [-0.5, 0.2]], false);
  rail('dark', [90.6, 92, 94, 98, 104, 111, 119, 128, 138, 148, 158, 171, 180, 190, 201, 212, 220, 224.6], [[2.55, -0.02], [1.2, -0.3], [-0.6, -0.3]], true);

  // --- Cockpit: tub, consoles, coaming with the head-up display, seat and pilot.
  const tub = piece('tub', 'cabin', 'cabin'),
    TUB = [116, 122, 130, 140, 150, 160, 168, 176],
    wall = (fs) => {
      const y = skinAt(fs, 12.3);
      return [[-12.3, y, fs], [-12, 88, fs], [12, 88, fs], [12.3, y, fs]];
    };
  tub.sheet(TUB.map(wall)).face(wall(116), true).face(wall(176));
  for (const x of [-1, 1]) tub.box([x * 10.3 - 1.7, 92, 129], [x * 10.3 + 1.7, 105, 166]);
  tub.sheet([[112.5, 0], [116, 2.4], [121, 4.4], [127, 5.6], [131.4, 5.2], [131.8, 4.2]].map(([fs, h]) => range(-1, 1, 10).map((k) => [k * 11.6, skinAt(Math.min(fs, 120), Math.abs(k) * 11.6) + h * (1 - 0.35 * k * k) - (Math.abs(k) > 0.99 ? 1.4 : 0), fs])));
  tub.box([-11.4, 94, 130.4], [11.4, 118, 131.4]).box([-4.4, 117, 122], [4.4, 120.6, 131]);
  // Combining glass of the head-up display, leaning towards the pilot.
  piece('hud', 'pane', 'glass').sheet([[-3.9, 120.4, 127.6], [-3.9, 128, 134.4]].map((p) => [p, [-p[0], p[1], p[2]]]));
  const mount = piece('hud', 'dark', 'cabin');
  for (const x of [-4.1, 4.1]) mount.bar([x, 119.5, 127], [x, 126.6, 133.4], 0.4, 0.22, 6);
  const seat = piece('seat', 'seat', 'cabin');
  seat.sheet([[-9.4, 97], [-9.2, 99.4], [9.2, 99.4], [9.4, 97]].map(([x, y]) => [[x, y + 4, 131.5], [x, y + 1, 148], [x, y + 25, 163], [x * 0.75, y + 29, 165.6]]), { flip: true });
  seat.box([-6.6, 122.5, 166], [6.6, 132.2, 173.5]).box([-8.6, 92, 166], [8.6, 124, 175]);
  for (const x of [-7.4, 7.4]) seat.bar([x, 126, 171], [x, 133.4, 171.5], 0.7, 0.45, 8);
  // One pilot, seen from outside only: suit, helmet, visor and mask.
  const pilot = piece('pilot', 'suit', 'cabin');
  pilot.bar([0, 102, 150], [0, 118.4, 159], 6.8, 7.6, 14).bar([0, 117.4, 158.6], [0, 122, 160.6], 7.6, 2.9, 14);
  for (const x of [-1, 1]) pilot.bar([x * 4.2, 102.6, 147], [x * 6, 106, 131.8], 3.4, 2.7, 10).bar([x * 8.4, 117.4, 158.8], [x * 11, 108.6, 151], 2.5, 2.1, 10).bar([x * 11, 108.6, 151], [x * 10.6, 107.4, 141], 2.1, 1.6, 10);
  const ball = (p, [x, y, z], r, sx = 1, sy = 1, sz = 1) => p.sheet(range(0, Math.PI, 12).map((t) => range(0, 2 * Math.PI, 18).map((u) => [x + sx * r * Math.sin(t) * Math.sin(u), y + sy * r * Math.cos(t), z + sz * r * Math.sin(t) * Math.cos(u)])));
  ball(piece('helmet', 'helmet', 'cabin'), [0, 126.4, 161], 5.5, 0.92, 1, 1.06);
  // The dark visor lies over the front of the helmet, its edge tucked under.
  piece('visor', 'visor', 'cabin').sheet(range(-1, 1, 6).map((v) => range(-1, 1, 10).map((u) => {
    const r = Math.max(Math.abs(u), Math.abs(v)) > 0.99 ? 5.3 : 5.72,
      turn = 1.15 * u * (1 - 0.1 * v * v),
      lift = 0.07 + 0.42 * v - 0.1 * u * u * (v < 0 ? -1 : 0.4);
    return [0.92 * r * Math.sin(turn) * Math.cos(lift), 126.4 + r * Math.sin(lift), 161 - 1.06 * r * Math.cos(turn) * Math.cos(lift)];
  })));
  piece('mask', 'dark', 'cabin').bar([0, 124.6, 157.4], [0, 122, 153.6], 2.3, 1.7, 10).bar([0, 122, 153.8], [4.6, 113, 153], 0.65, 0.65, 8);

  // --- Undercarriage, drawn extended.
  // A wheel's rim faces outboard; two rings of small holes lighten the main ones.
  const wheel = (tyre, rim, holes, [x, y, z], r, w, bead, n) => {
    tyre.turned([[x - w * 0.4, bead], [x - w / 2, r * 0.8], [x - w * 0.45, r * 0.94], [x - w * 0.28, r * 0.995], [x, r], [x + w * 0.28, r * 0.995], [x + w * 0.45, r * 0.94], [x + w / 2, r * 0.8], [x + w * 0.4, bead]], [y, z], { axis: 'x', sides: 28 });
    for (const k of [-1, 1]) rim.turned([[x + k * w * 0.41, bead * 1.02], [x + k * w * 0.36, bead * 0.94], [x + k * w * 0.32, bead * 0.9], [x + k * w * 0.37, bead * 0.3], [x + k * w * 0.48, bead * 0.27], [x + k * w * 0.5, 0]], [y, z], { axis: 'x', sides: 24, flip: k < 0 });
    for (let i = 0; i < n; i++)
      for (const [q, h, u, v, turn] of [[0.8, 0.355, 0.075, 0.095, 0], [0.5, 0.375, 0.13, 0.05, 0.5]]) {
        const a = ((i + turn) / n) * 2 * Math.PI,
          at = (d, e) => [x + w * (h - (d / (bead * 0.6)) * 0.05) + 0.1, y + (q * bead + d) * Math.cos(a) - e * Math.sin(a), z + (q * bead + d) * Math.sin(a) + e * Math.cos(a)];
        holes.sheet([[at(u * bead, -v * bead), at(u * bead, v * bead)], [at(-u * bead, -v * bead * 0.35), at(-u * bead, v * bead * 0.35)]], { flip: true });
      }
  };
  // Nose leg: a strut, and an arm on its starboard side down to the axle.
  const noseTyre = piece('gear_nose', 'tyre', 'gear'),
    leg = piece('gear_nose', 'gear', 'gear');
  wheel(noseTyre, leg, noseTyre, [0, 27.3, 185.3], 8.7, 5.6, 4.6, 0);
  leg.bar([0, 60, 191.8], [0, 44.6, 189.9], 2.3, 2.3, 14).bar([0, 44.6, 189.9], [0, 38.6, 188.6], 1.5, 1.5, 12);
  leg.bar([-1.4, 38.2, 188.6], [3.7, 37.9, 187.2], 1.7, 1.7, 10).bar([3.7, 38.4, 187.3], [5, 32, 185.5], 1.75, 1.3, 10).bar([5, 32.3, 185.5], [5, 27.3, 185.3], 1.3, 1.5, 10).bar([2, 27.3, 185.3], [6, 27.3, 185.3], 1.2, 1.2, 10);
  leg.bar([0, 46.6, 192], [0, 43, 195.2], 0.75, 0.7, 6).bar([0, 43, 195.2], [0, 38.6, 190.4], 0.7, 0.7, 6).box([-2.7, 46.2, 186.2], [2.7, 50.4, 189.6]);
  // The braces follow the legs: they stay fixed at one end and are drawn in as the leg folds.
  const stay = piece('nose_brace', 'gear', 'gear');
  for (const x of [-1, 1]) stay.bar([x * 1.6, 48, 191.4], [x * 3.6, 58, 209], 0.95, 0.95, 8);
  stay.bar([-3.2, 53, 200], [3.2, 53, 200], 0.7, 0.7, 6);
  // One door, hung on the starboard side, its front corner reaching forward.
  const flap = [[56.4, 189], [50, 189], [43, 187.4], [35.4, 183.6], [35.4, 239], [38.4, 245], [50, 246], [56.4, 246]].map(([y, fs]) => [6.7 + (57 - y) * 0.056, y, fs]),
    skin = flap.map(([x, y, fs]) => [x + 0.5, y, fs]);
  piece('door_nose', 'skin', 'door').face(skin);
  piece('door_nose', 'gear', 'door').face(flap, true).sheet([[...flap, flap[0]], [...skin, skin[0]]]);
  // Main legs: a shock strut and a lower link down to the hub, and a long pierced brace
  // that folds the wheel forward into the trunk.
  const tyre = piece('gear_main_R', 'tyre', 'gear'),
    holes = piece('gear_main_R', 'tyre', 'gear'),
    main = piece('gear_main_R', 'gear', 'gear');
  wheel(tyre, main, holes, [46.5, 31, 343.12], 12.45, 8, 8, 16);
  main.bar([22, 64, 345.4], [33.4, 50.6, 345], 2.7, 2.7, 14).bar([33.4, 50.6, 345], [40, 42.6, 344.7], 1.9, 1.9, 12).bar([40, 42.6, 344.7], [41, 31, 343.4], 1.9, 2.5, 12);
  main.bar([16.8, 59.7, 346], [39.6, 35, 345.4], 1.2, 1.7, 12).bar([39.4, 31, 343.12], [43.2, 31, 343.12], 5.4, 5.4, 18).bar([43, 31, 343.12], [50.6, 31, 343.12], 1.5, 1.2, 10);
  const hub = [38.6, 38, 341.6],
    head = [20.4, 60.6, 281],
    along = (t, d) => hub.map((v, k) => mix(v, head[k], t) + [0.55, 0.75, -0.1][k] * d);
  const brace = piece('gear_brace_R', 'gear', 'gear');
  for (const d of [-2.3, 2.3]) brace.bar(along(0, d * 0.7), along(1, d), 0.85, 0.85, 6);
  for (const t of range(0.08, 0.95, 9)) brace.bar(along(t, -2.3), along(t, 2.3), 0.62, 0.62, 5, false);
  brace.bar(along(0.42, 0), [27.4, 66, 306], 1.1, 0.9, 8).bar(along(0.42, 0), [22.6, 66, 318], 0.9, 0.8, 8);
  // Each main leg carries one lamp.
  main.bar([27.6, 53.6, 341.5], [27.9, 52.8, 336.4], 2.2, 3.1, 14, false);
  const lamps = piece('gear_main_R', 'lamp', 'gear').turned([[336, 0], [336.3, 2.6], [336.6, 3]], [27.9, 52.8], { sides: 14 });
  out.push(tyre.mirrored('gear_main_L'), holes.mirrored('gear_main_L'), main.mirrored('gear_main_L'), lamps.mirrored('gear_main_L'), brace.mirrored('gear_brace_L'));
  // The main doors: a panel of the trunk's lower side, hung from its upper edge.
  const HINGE = [26.3, 64.6],
    OPEN = (74 * Math.PI) / 180;
  const doors = [];
  {
    const row = (fs, d) => {
      const t = trunk(fs).slice(7, 12),
        cut = [[mix(t[0][0], t[1][0], 0.62), mix(t[0][1], t[1][1], 0.62)], t[1], t[2], t[3], t[4]].map(([x, y]) => [x - HINGE[0], y - HINGE[1]]);
      return cut.map(([x, y]) => {
        const l = Math.hypot(x - 6, y - 14);
        return [HINGE[0] + x * Math.cos(OPEN) - y * Math.sin(OPEN) - (d * (x - 6)) / l, HINGE[1] + x * Math.sin(OPEN) + y * Math.cos(OPEN) - (d * (y - 14)) / l, fs];
      });
    };
    const stations = range(301.5, 361, 5),
      outer = stations.map((fs) => row(fs, 0)),
      inner = stations.map((fs) => row(fs, 0.7));
    doors.push(piece('door_main_R', 'skin', 'door').sheet(outer, { flip: true }));
    const p = piece('door_main_R', 'gear', 'door').sheet(inner),
      edge = (f, flip) => p.sheet([f(outer), f(inner)], { flip });
    doors.push(p);
    edge((r) => r[0], false);
    edge((r) => r.at(-1), true);
    edge((r) => r.map((q) => q[0]), true);
    edge((r) => r.map((q) => q.at(-1)), false);
  }
  out.push(...doors.map((p) => p.mirrored('door_main_L')));
  // The bays the wheels fold into, seen while the doors are open: walls and a ceiling, a few
  // frames and pipes. The paint leaves the skin out in front of them.
  const bay = piece('gear_bays', 'gear', 'bay'),
    skinUnder = (x, fs) => {
      const p = trunk(fs).slice(5),
        i = Math.min(p.length - 2, Math.max(0, p.findIndex((q) => q[0] <= Math.abs(x)) - 1));
      return mix(p[i][1], p[i + 1][1], clamp((p[i][0] - Math.abs(x)) / (p[i][0] - p[i + 1][0]), 0, 1));
    };
  const room = ({ bl: [a, b], fs: [front, back], top }) => {
    const rows = range(front, back, 6).map((fs) => [[a, skinUnder(a, fs), fs], [a, top, fs], [b, top, fs], [b, skinUnder(b, fs), fs]]),
      wide = range(a, b, 6);
    bay.sheet(rows, { flip: true });
    for (const fs of [front, back]) bay.sheet([wide.map((x) => [x, skinUnder(x, fs), fs]), wide.map((x) => [x, top, fs])], { flip: fs === back });
    for (const t of [0.2, 0.4, 0.6, 0.8]) {
      const fs = mix(front, back, t);
      bay.box([a + 0.02, top - 2.2, fs - 0.5], [b - 0.02, top - 0.02, fs + 0.5]);
    }
  };
  room(BAYS.nose);
  for (const side of [-1, 1]) room({ ...BAYS.main, bl: BAYS.main.bl.map((x) => x * side).sort((p, q) => p - q) });
  for (const [x, y] of [[9.4, 70], [10.4, 73.5], [25, 76.4]]) for (const side of [-1, 1]) bay.bar([x * side, y, BAYS.main.fs[0]], [x * side, y, BAYS.main.fs[1]], 0.75, 0.75, 6, false);
  for (const [x, y] of [[-12.6, 60.6], [5.2, 60.4]]) bay.bar([x, y, BAYS.nose.fs[0]], [x, y, BAYS.nose.fs[1]], 0.6, 0.6, 6, false);

  // --- Small things that catch the eye close by.
  piece('probe', 'metal', 'probe').turned([[-27.5, 0.2], [-27.3, 0.42], [-20, 0.5], [-19.8, 0.78], [-10, 0.86], [-4.7, 1.24], [-3.4, 1.7]], [0, 82.9], { sides: 12 });
  const blade = (part, rows, thick) => {
    // Rows of [BL, WL, front, back] from root to tip.
    const at = (t) => table(rows.map((r, i) => [i / (rows.length - 1), ...r]))(t);
    return foil(part, (t, fs, side) => {
      const [x, y, f, b] = at(t);
      return [x + side * lens(clamp((fs - f) / (b - f), 0, 1)) * thick, y, fs];
    }, rows.length > 2 ? range(0, 1, rows.length - 1) : [0, 1], (t) => at(t)[2], (t) => at(t)[3], 5, { flip: true });
  };
  const blades = piece('blade', 'skin', 'base');
  blade(blades, [[0, 116.8, 351.6, 363.4], [0, 136.8, 360.2, 365.3]], 0.9);
  blade(blades, [[0, 46.6, 268, 275.5], [0, 55, 262, 275]], 1.0);
  blade(blades, [[0, 67.4, 64.6, 69.4], [0, 74, 61.6, 70.4]], 0.7);
  for (const [x, y, fs] of [[1.9, 109.1, 79], [5.1, 108.1, 79]]) for (const side of [-1, 1]) blade(blades, [[side * x, y - 0.8, fs, fs + 8.6], [side * x, y + 3.2, fs + 2.4, fs + 8.2]], 0.45);
  // Vanes that feel the angle of the air, either side of the radome.
  pair('vane', 'metal', 'probe', (p) => p.bar([sideAt(61.3, 89.3) - 0.6, 89.3, 61.3], [sideAt(61.3, 89.3) + 3.6, 89.3, 60.7], 0.85, 0.2, 10));
  // A second air probe low on the starboard side: a stalk, and a tube facing forward.
  const side = piece('stalk', 'metal', 'probe');
  blade(side, [[20.4, 79.6, 71.4, 73.2], [17, 83.6, 70.4, 75.4]], 0.5);
  side.turned([[60.8, 0.12], [61.2, 0.32], [66, 0.38], [72.9, 0.5], [73.6, 0]], [20.4, 79.6], { sides: 10 });
  // Two blisters either side of the nose, the lamps on the intake, and a dome on the fin's base.
  pair('blister', 'skin', 'body', (p) => p.turned([[73, 0], [73.4, 1.1], [74.8, 1.9], [77, 2.35], [80.5, 2.2], [85, 1.35], [90, 0]], [sideAt(81, 96.2) - 0.6, 96.2], { sides: 12 }));
  // A flat box of a fairing below the canopy, to starboard only.
  {
    const raised = (h, k) => [[175.6, 97.4], [176.2, 101.4], [183.2, 102], [182.4, 98.4], [180.6, 96.8]].map(([fs, wl]) => [mix(179.6, fs, k), mix(99.2, wl, k)]).map(([fs, wl]) => [sideAt(fs, wl) + h, wl, fs]),
      foot = raised(-0.3, 1),
      lid = raised(1.7, 0.86);
    piece('blister').face(lid, true).sheet([[...foot, foot[0]], [...lid, lid[0]]], { flip: true });
  }
  pair('lamp', 'skin', 'trunk', (p) => p.turned([[178.6, 1.3], [181, 1.05], [184, 0.55], [187.4, 0]], [28.4, 73], { sides: 12 }).turned([[171.4, 0], [172.2, 0.75], [173.4, 1.05]], [28.4, 73], { sides: 12 }));
  piece('lamp_R', 'green', 'trunk').turned([[173.4, 1.05], [175, 1.3], [178.6, 1.3]], [28.4, 73], { sides: 12 });
  piece('lamp_L', 'red', 'trunk').turned([[173.4, 1.05], [175, 1.3], [178.6, 1.3]], [-28.4, 73], { sides: 12 });
  piece('fin base', 'skin', 'base').turned([[393.4, 0], [394, 0.8], [396, 1.35], [399, 1.4], [401.6, 0.9], [402.6, 0]], [0, 128.6], { sides: 12 });
  // Strobe on top of the fin, and the wicks that shed static from the tail's rear edges.
  piece('fin', 'skin', 'fin').turned([[528.6, 0], [533, 0.55], [538.8, 0.9]], [0, 215.7], { sides: 10 });
  piece('lamp', 'lamp', 'fin').turned([[538.6, 0.5], [538.9, 1.1], [540.8, 1.2], [541.7, 0.8], [542, 0]], [0, 216], { sides: 12 });
  const wick = (p, [x, y, fs]) => p.bar([x, y, fs - 1], [x, y - 0.5, fs + 4.6], 0.16, 0.1, 4, false);
  wick(piece('aerials', 'skin', 'probe'), [0, 207.6, FIN.back(207.6)]);
  const wicks = piece('rudder', 'skin', 'probe');
  for (const wl of [179.8, 196.5]) wick(wicks, [0, wl, FIN.back(wl)]);
  pair('stab', 'skin', 'probe', (p) => [88, 99, 108.6].forEach((bl) => wick(p, [bl, 90.4 - DOWN * (bl - 41), stabBack(bl)])));
  return finish(out);
}

// Ready to draw: shading evened out, places in metres.
function finish(out) {
  weld(out.filter((p) => p.paint === 'skin'));
  const metres = (position) => {
    const p = [];
    for (let i = 0; i < position.length; i += 3) p.push(...place(position.slice(i, i + 3)));
    return p;
  };
  return out.map(({ name, paint, part, position, normal, index, open }) => ({ name, paint, part, position: metres(position), normal, index, open: open && { position: metres(open.position), normal: open.normal } }));
}
