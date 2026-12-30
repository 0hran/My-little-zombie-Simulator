#!/usr/bin/env python3
"""Download the food shops of Nice and the towns around it from OpenStreetMap (Overpass API).

    python tools/fetch_shops.py <raw-dir>
"""
import sys
import time
import urllib.parse
import urllib.request

BBOX = "43.6380,7.1000,43.8900,7.3950"  # south, west, north, east
KINDS = ("supermarket|convenience|bakery|greengrocer|butcher|cheese|deli|seafood|pastry|"
         "frozen_food|health_food|farm|confectionery|chocolate|pasta|food|wine|beverages")
QUERY = f'[out:json][timeout:90];(nwr["shop"~"^({KINDS})$"]({BBOX});nwr["amenity"="marketplace"]({BBOX}););out center tags;'

for server in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter") * 4:   # often busy
    try:
        req = urllib.request.Request(server, urllib.parse.urlencode({"data": QUERY}).encode(),
                                     {"User-Agent": "zombie-simulator-map-build"})
        body = urllib.request.urlopen(req, timeout=100).read()
        break
    except OSError as e:
        print(server, e)
        time.sleep(10)
else:
    sys.exit("no Overpass server answered")
with open(f"{sys.argv[1]}/shops.json", "wb") as fh:
    fh.write(body)
