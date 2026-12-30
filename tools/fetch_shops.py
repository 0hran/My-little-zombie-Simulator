#!/usr/bin/env python3
"""Download food shops around Place Masséna from OpenStreetMap (Overpass API).

    python tools/fetch_shops.py <raw-dir>
"""
import sys
import urllib.parse
import urllib.request

BBOX = "43.6935,7.2655,43.7020,7.2795"  # south, west, north, east
KINDS = ("supermarket|convenience|bakery|greengrocer|butcher|cheese|deli|seafood|pastry|"
         "frozen_food|health_food|farm|confectionery|chocolate|pasta|food|wine|beverages")
QUERY = f'[out:json][timeout:40];(nwr["shop"~"^({KINDS})$"]({BBOX});nwr["amenity"="marketplace"]({BBOX}););out center tags;'

for server in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"):
    try:
        req = urllib.request.Request(server, urllib.parse.urlencode({"data": QUERY}).encode(),
                                     {"User-Agent": "zombie-simulator-map-build"})
        body = urllib.request.urlopen(req, timeout=50).read()
        break
    except OSError as e:
        print(server, e)
else:
    sys.exit("no Overpass server answered")
with open(f"{sys.argv[1]}/shops.json", "wb") as fh:
    fh.write(body)
