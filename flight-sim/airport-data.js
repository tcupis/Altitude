// Reads the airport files written by geo/build-airports.py. They hold columns, with some
// numbers as differences, because that is far smaller to download than a row per runway.
export const AIRPORT_FILES = ['airports-main.json', 'airports-small.json'];

// Returns [{ code, name, city, country, iata, size, runways: [row] }], where a row is
// [code, end, other end, lat, lon, other lat, other lon, width, lit, elevation, other
// elevation, paved, approximate, displaced threshold, other displaced threshold].
export function unpackAirports({ airports, runways, displaced }) {
  const [codes, names, cities, countries, iatas, sizes, counts] = airports,
    [a, b, lat, lon, dLat, dLon, width, lit, elev, rise, paved, approx] = runways,
    moved = new Map(displaced.map(([i, ...m]) => [i, m]));
  let i = 0;
  return codes.map((code, k) => {
    const rows = [];
    for (const last = i + counts[k]; i < last; i++)
      rows.push([
        code, a[i], b[i], lat[i] / 1e6, lon[i] / 1e6, (lat[i] + dLat[i]) / 1e6, (lon[i] + dLon[i]) / 1e6,
        width[i], lit[i], elev[i], elev[i] + rise[i], paved[i], approx[i], ...(moved.get(i) || []),
      ]);
    return { code, name: names[k], city: cities[k], country: countries[k], iata: iatas[k], size: sizes[k], runways: rows };
  });
}
