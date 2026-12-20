// Each bilinear sky-map cell has one contiguous low-deck interval. Store
// its occupied voxel run in two otherwise unused channels of the middle map.
// Include even clear corners in the height bounds, since they influence the
// interpolated heights of partially cloudy cells.
export const VOXEL_HEIGHT = 250;

export function fillCloudColumns(deck, more, size, start = 0, end = size) {
  const km = VOXEL_HEIGHT / 1000;
  for (let y = start; y < end; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      let bottom = Infinity, top = -Infinity, cover = 0;
      for (let j = y; j <= Math.min(y + 1, size - 1); j++) {
        for (let k = x; k <= Math.min(x + 1, size - 1); k++) {
          const at = (j * size + k) * 4;
          cover = Math.max(cover, deck[at]);
          bottom = Math.min(bottom, deck[at + 1]);
          top = Math.max(top, deck[at + 1] + deck[at + 2]);
        }
      }
      more[i + 2] = cover > 0 ? Math.floor(bottom / km) : 0;
      more[i + 3] = cover > 0 ? Math.ceil(top / km) : 0;
    }
  }
}
