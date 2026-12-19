# Scenery sources

The simulator reads the public [OpenFreeMap](https://openfreemap.org/) planet TileJSON and Mapbox vector tiles in OpenMapTiles format. Vector data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) ([ODbL](https://opendatacommons.org/licenses/odbl/1-0/)), with the [OpenMapTiles](https://openmaptiles.org/) schema and OpenFreeMap hosting. The small startup cache in `seed/vector` is the original vector tile data from the OpenFreeMap snapshot `20261214_190122_pt`.

Elevation comes from the [AWS Terrain Tiles public dataset](https://registry.opendata.aws/terrain-tiles/) (Mapzen Terrarium encoding), including the UK LiDAR DTM sources underlying the Heathrow-area samples. The startup cache in `seed/dem` contains the original Terrarium PNG tiles. Source information for each remote PNG is available in the AWS `x-amz-meta-x-imagery-sources` response header.

Ground imagery is loaded by `imagery.js`. The **Enhanced** setting uses [Sentinel-2 cloudless 2025](https://cloudless.eox.at) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2025), licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), so it is **for non-commercial use only**. The **Classic** setting uses the 2016 edition, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and is also the fallback. Both have a native resolution of 10 m. The worker grades the colour and paints the OSM water, roads and building footprints over it. Without imagery the tile falls back to the painted land-use colours.

With Enhanced imagery the nearest terrain level (zoom 14) is covered by aerial photos at zoom 16, about 1.5 m per pixel, where an open national survey exists. Their overall colour is matched to the satellite map.

| Area | Source |
| --- | --- |
| USA (lower 48 states) | [USGS The National Map](https://www.usgs.gov/programs/national-geospatial-program/national-map) / USDA NAIP |
| France | [IGN BD ORTHO](https://geoservices.ign.fr/bdortho), Licence Ouverte 2.0 |
| Spain | [PNOA](https://pnoa.ign.es/), CC BY 4.0 scne.es |
| Switzerland | [swisstopo SWISSIMAGE](https://www.swisstopo.admin.ch/) |
| Netherlands | [PDOK / Beeldmateriaal.nl](https://www.pdok.nl/), CC BY 4.0 |

Both caches cover only a small area near Heathrow and are provided for a reliable initial load. Other locations use live tiles and a deterministic terrain fallback when the services are unavailable. The Web Mercator sources cover latitudes from 85.0511° S to 85.0511° N.

`earcut.js` is Earcut 3.0.2, distributed under the accompanying ISC license.
