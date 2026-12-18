/**
 * Derived surface heights from the Environment Agency 2022 1 m lidar
 * DSM and DTM composites, resampled to the spacing indicated per region.
 * © Environment Agency copyright and/or database right 2022. All rights reserved.
 * Open Government Licence v3.0.
 * DSM: https://environment.data.gov.uk/dataset/9ba4d5ac-d596-445a-9056-dae3ddec0178
 * DTM: https://environment.data.gov.uk/dataset/13787b9a-26a4-4775-8523-806d13af58fc
 */
let grids = [];
let loading;

/** Load local, compressed height grids once, before generating buildings. */
export function loadBuildingHeights() {
  if (!loading) {
    loading = (async () => {
      const response = await fetch(new URL('./heights-index.json', import.meta.url));
      if (!response.ok) throw new Error('Height grid index unavailable');
      const index = await response.json();
      const loaded = await Promise.allSettled(
        index.map(async (region) => {
          const data = await fetch(new URL(region.file, import.meta.url));
          if (!data.ok) throw new Error('Height grid unavailable: ' + region.name);
          const stream = data.body.pipeThrough(new DecompressionStream('gzip'));
          const samples = new Uint8Array(await new Response(stream).arrayBuffer());
          if (samples.length !== region.width * region.rows) {
            throw new Error('Height grid dimensions mismatch: ' + region.name);
          }
          return { ...region, samples };
        }),
      );
      grids = loaded
        .filter((result) => result.status === 'fulfilled')
        .map((result) => result.value)
        .sort((a, b) => a.spacing - b.spacing);
      return grids.length > 0;
    })().catch(() => false);
  }
  return loading;
}

/**
 * Sample height above terrain in metres at a building footprint point.
 * Returns null outside coverage or where the surface is less than 2 m high.
 * A DSM records trees and other raised objects too, so only query building
 * footprints. Prefer explicit building heights from the vector data.
 */
export function buildingHeight(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  for (const grid of grids) {
    if (lat <= grid.south || lat > grid.north || lon < grid.west || lon >= grid.east) continue;
    const col = Math.floor(((lon - grid.west) / (grid.east - grid.west)) * grid.width);
    const row = Math.floor(((grid.north - lat) / (grid.north - grid.south)) * grid.rows);
    const code = grid.samples[row * grid.width + col];
    if (!code) continue;
    return code <= 200 ? code : 200 + 3 * (code - 200);
  }
  return null;
}
