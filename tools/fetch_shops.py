#!/usr/bin/env python3
"""Download the food shops of Nice and the towns around it from OpenStreetMap (Overpass API).

    python tools/fetch_shops.py <raw-dir> [region]
"""
import json
import sys
import time
import urllib.parse
import urllib.request

from regions import REGIONS

w, s, e, n = REGIONS[sys.argv[2]]["box"] if len(sys.argv) > 2 else (7.1, 43.638, 7.395, 43.89)
KINDS = ("supermarket|convenience|bakery|greengrocer|butcher|cheese|deli|seafood|pastry|"
         "frozen_food|health_food|farm|confectionery|chocolate|pasta|food|wine|beverages")


def ask(box):
    query = f'[out:json][timeout:50];(nwr["shop"~"^({KINDS})$"]({box});nwr["amenity"="marketplace"]({box}););out center tags;'
    for server in ("https://overpass.kumi.systems/api/interpreter", "https://overpass-api.de/api/interpreter") * 15:      # often busy
        try:
            req = urllib.request.Request(server, urllib.parse.urlencode({"data": query}).encode(),
                                         {"User-Agent": "zombie-simulator-map-build"})
            got = json.loads(urllib.request.urlopen(req, timeout=60).read())
            if "remark" not in got:                      # a remark means it ran out of time half way
                return got["elements"]
        except (OSError, ValueError) as err:
            print(server, err, flush=True)
            time.sleep(5)
    sys.exit("no Overpass server answered")


found = {}
for i in range(3):                                       # nine small questions get through where one large one does not
    for j in range(3):
        a, b = s + (n - s) * i / 3, w + (e - w) * j / 3
        for one in ask(f"{a:.4f},{b:.4f},{a + (n - s) / 3:.4f},{b + (e - w) / 3:.4f}"):
            found[one["type"], one["id"]] = one
        print(i, j, len(found), flush=True)
with open(f"{sys.argv[1]}/shops.json", "w") as fh:
    json.dump(dict(elements=list(found.values())), fh, ensure_ascii=False)
