# Scenery sources

The simulator reads the public [OpenFreeMap](https://openfreemap.org/) planet TileJSON and Mapbox vector tiles in OpenMapTiles format. Vector data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) ([ODbL](https://opendatacommons.org/licenses/odbl/1-0/)), with the [OpenMapTiles](https://openmaptiles.org/) schema and OpenFreeMap hosting. The small startup cache in `seed/vector` is the original vector tile data from the OpenFreeMap snapshot `20261214_190122_pt`.

Elevation comes from the [AWS Terrain Tiles public dataset](https://registry.opendata.aws/terrain-tiles/) (Mapzen Terrarium encoding), including the UK LiDAR DTM sources underlying the Heathrow-area samples. The startup cache in `seed/dem` contains the original Terrarium PNG tiles. Source information for each remote PNG is available in the AWS `x-amz-meta-x-imagery-sources` response header.

Ground imagery is [Sentinel-2 cloudless 2016](https://s2maps.eu) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The worker fetches the `s2cloudless_3857` WMTS layer up to zoom 13 (its native 10 m resolution), grades its colour and paints the OSM water, roads and building footprints over it. Later yearly layers are not used because they are licensed for non-commercial use only. Without imagery the tile falls back to the painted land-use colours.

Both caches cover only a small area near Heathrow and are provided for a reliable initial load. Other locations use live tiles and a deterministic terrain fallback when the services are unavailable. The Web Mercator sources cover latitudes from 85.0511° S to 85.0511° N.

`earcut.js` is Earcut 3.0.2, distributed under the accompanying ISC license.
