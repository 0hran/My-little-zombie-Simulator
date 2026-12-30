#!/usr/bin/env python3
"""Download raw map features for Nice and the towns around it from Overture Maps.

Overture republishes OpenStreetMap buildings, streets and land use (ODbL), plus
places. It is read straight from the public S3 bucket, no account needed.

    pip install pyarrow shapely
    python tools/fetch_map.py <output-dir> [region, see regions.py]
"""
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import shapely

from regions import REGIONS

RELEASE = "2026-12-16.0"
BBOX = (7.1000, 43.6380, 7.3700, 43.9100)  # west, south, east, north
if len(sys.argv) > 2:
    BBOX = REGIONS[sys.argv[2]]["box"]
TYPES = {
    "building": "buildings", "division_area": "divisions",
    "segment": "transportation", "place": "places", "address": "addresses",
    "land_use": "base", "land": "base", "water": "base", "infrastructure": "base",
}


def filesystem():
    opts = dict(anonymous=True, region="us-west-2")
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if proxy:
        opts["proxy_options"] = proxy
    ca = os.environ.get("SSL_CERT_FILE") or os.environ.get("AWS_CA_BUNDLE")
    if ca:
        opts["tls_ca_file_path"] = ca
    return fs.S3FileSystem(**opts)


def fetch(kind, out):
    path = f"overturemaps-us-west-2/release/{RELEASE}/theme={TYPES[kind]}/type={kind}/"
    w, s, e, n = BBOX
    f = pc.field
    box = ((f("bbox", "xmin") < e) & (f("bbox", "xmax") > w)
           & (f("bbox", "ymin") < n) & (f("bbox", "ymax") > s))
    table = ds.dataset(path, filesystem=filesystem()).to_table(filter=box)
    feats = []
    for row in table.to_pylist():
        geom = json.loads(shapely.to_geojson(shapely.from_wkb(row.pop("geometry"))))
        row.pop("bbox")
        feats.append({"type": "Feature", "geometry": geom, "properties": row})
    with open(os.path.join(out, kind + ".geojson"), "w") as fh:
        json.dump({"type": "FeatureCollection", "features": feats}, fh, default=str)
    return f"{kind}: {len(feats)} features"


if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        for line in pool.map(lambda k: fetch(k, out), TYPES):
            print(line, flush=True)
