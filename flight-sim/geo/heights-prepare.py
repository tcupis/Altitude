"""Build the browser's local surface-height grids from the EA 2022 lidar composites.

Run this script from any location with Python requests, numpy and rasterio installed.
Download source windows from the Defra WCS and subtract terrain elevation from
surface elevation. The source coverage is 1 m, sampled as indicated for each grid.
Coarse areas use nearest-neighbour reprojection; skyline overlays use maximum
pooling of native 1 m measurements to preserve narrow roof peaks.
Contains Environment Agency copyright and/or database right 2022.
Open Government Licence: https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/
"""
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from pathlib import Path

import numpy as np
import requests
import rasterio
from rasterio.io import MemoryFile
from rasterio.transform import from_bounds, array_bounds
from rasterio.warp import reproject, Resampling, transform_bounds

DIR = Path(__file__).resolve().parent
SOURCES = {
    "dsm": ("9ba4d5ac-d596-445a-9056-dae3ddec0178", "Lidar_Composite_Elevation_LZ_DSM_1m"),
    "dtm": ("13787b9a-26a4-4775-8523-806d13af58fc", "Lidar_Composite_Elevation_DTM_1m"),
}
# British National Grid bounds (west, south, east, north), output sample spacing
# in metres, and optional source sample spacing.
REGIONS = (
    ("london", (524000, 175000, 540000, 185000), 6),
    ("heathrow", (502000, 169000, 524000, 185000), 10),
    ("city", (531500, 180500, 534500, 182000), 3, 1),
    ("london-bridge", (532000, 179500, 534000, 180500), 3, 1),
    ("canary-wharf", (536500, 179500, 538500, 181000), 3, 1),
)


def get_coverage(kind, bounds, spacing):
    dataset, coverage = SOURCES[kind]
    west, south, east, north = bounds
    url = f"https://environment.data.gov.uk/geoservices/datasets/{dataset}/wcs"
    response = requests.get(url, params=[
        ("service", "WCS"),
        ("version", "2.0.1"),
        ("request", "GetCoverage"),
        ("coverageId", f"{dataset}__{coverage}"),
        ("subset", f"E({west},{east})"),
        ("subset", f"N({south},{north})"),
        ("scaleFactor", str(1 / spacing)),
        ("format", "image/tiff"),
    ], timeout=(15, 90))
    response.raise_for_status()
    if response.content[:2] not in [b"II", b"MM"]:
        raise RuntimeError(f"Unexpected WCS response for {kind}: {response.text[:200]}")
    with MemoryFile(response.content) as file, file.open() as raster:
        print(kind, bounds, raster.shape, raster.res, flush=True)
        return raster.read(1), raster.transform, raster.crs


def build_grid(name, bounds, spacing, source_spacing=None):
    source_spacing = source_spacing or spacing
    with ThreadPoolExecutor(max_workers=2) as threads:
        dsm_task = threads.submit(get_coverage, "dsm", bounds, source_spacing)
        dtm_task = threads.submit(get_coverage, "dtm", bounds, source_spacing)
        dsm, transform, crs = dsm_task.result()
        dtm, ground_transform, ground_crs = dtm_task.result()
    if dsm.shape != dtm.shape or transform != ground_transform or crs != ground_crs:
        raise ValueError("Terrain and surface rasters do not align")
    height = np.zeros(dsm.shape, dtype=np.float32)
    valid = (dsm > -500) & (dtm > -500) & np.isfinite(dsm) & np.isfinite(dtm)
    np.subtract(dsm, dtm, out=height, where=valid)
    # Values below 2 m are unlikely to represent building roofs. Such cells
    # provide no building estimate. Heights at or below 200 m use 1 m
    # quantization, then use 3 m intervals to encode taller buildings.
    encoded = np.where(height >= 2, np.where(height <= 200, np.rint(height),
                        200 + np.rint((height - 200) / 3)), 0)
    encoded = np.clip(encoded, 0, 255).astype(np.uint8)
    west, south, east, north = transform_bounds(crs, "EPSG:4326",
                                                *array_bounds(*encoded.shape, transform))
    width = round((east - west) * 69300 / spacing)
    rows = round((north - south) * 111200 / spacing)
    destination = np.zeros((rows, width), dtype=np.uint8)
    target_transform = from_bounds(west, south, east, north, width, rows)
    reproject(encoded, destination, src_transform=transform, src_crs=crs,
              dst_transform=target_transform, dst_crs="EPSG:4326",
              src_nodata=0, dst_nodata=0, resampling=Resampling.max if source_spacing < spacing else Resampling.nearest)
    data = gzip.compress(destination.tobytes(), compresslevel=9, mtime=0)
    filename = f"heights-{name}.bin"
    (DIR / filename).write_bytes(data)
    print(name, destination.shape, len(data), "bytes,",
          np.count_nonzero(destination), "occupied cells, max code", destination.max(), flush=True)
    return dict(name=name, file=filename, width=width, rows=rows, west=west,
                south=south, east=east, north=north, spacing=spacing)


if __name__ == "__main__":
    regions = [build_grid(*spec) for spec in REGIONS]
    (DIR / "heights-index.json").write_text(json.dumps(regions, indent=2) + "\n", encoding="utf-8")
