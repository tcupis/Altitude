# Scenery sources

The simulator reads the public [OpenFreeMap](https://openfreemap.org/) planet TileJSON and Mapbox vector tiles in OpenMapTiles format. Vector data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) ([ODbL](https://opendatacommons.org/licenses/odbl/1-0/)), with the [OpenMapTiles](https://openmaptiles.org/) schema and OpenFreeMap hosting. The small startup cache in `seed/vector` is the original vector tile data from the OpenFreeMap snapshot `20261214_190122_pt`.

Elevation comes from the [AWS Terrain Tiles public dataset](https://registry.opendata.aws/terrain-tiles/) (Mapzen Terrarium encoding), including the UK LiDAR DTM sources underlying the Heathrow-area samples. The startup cache in `seed/dem` contains the original Terrarium PNG tiles. Source information for each remote PNG is available in the AWS `x-amz-meta-x-imagery-sources` response header.

Both caches cover only a small area near Heathrow and are provided for a reliable initial load. Other locations use live tiles and a deterministic terrain fallback when the services are unavailable. The Web Mercator sources cover latitudes from 85.0511° S to 85.0511° N.

`earcut.js` is Earcut 3.0.2, distributed under the accompanying ISC license.
