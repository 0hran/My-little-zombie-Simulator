#!/usr/bin/env python3
"""Download the hospitals, fire stations and well-known places of one region from OpenStreetMap (Overpass API).

    python tools/fetch_places.py <out-dir> <region>        region: nice, cannes, grasse or menton
"""
import json
import sys
import time
import urllib.parse
import urllib.request

from regions import REGIONS

w, s, e, n = REGIONS[sys.argv[2]]["box"] if sys.argv[2] in REGIONS else (7.1, 43.638, 7.395, 43.89)
BOX = f"({s},{w},{n},{e})"
WHAT = ['["amenity"~"^(hospital|clinic|fire_station|police|townhall|university|theatre|library|marketplace|place_of_worship|college|school|cinema|ferry_terminal|bus_station|courthouse|prison)$"]["name"]',
        '["amenity"~"^(hospital|fire_station)$"]', '["tourism"~"^(museum|attraction|viewpoint|theme_park|zoo|gallery)$"]["name"]',
        '["leisure"~"^(park|garden|stadium|sports_centre|marina|beach_resort|nature_reserve)$"]["name"]',
        '["historic"]["name"]', '["natural"~"^(beach|peak|cape)$"]["name"]', '["place"~"^(square|neighbourhood|suburb|quarter|village|town|hamlet|island)$"]["name"]', '["shop"="mall"]["name"]']
QUERY = "[out:json][timeout:80];(" + "".join(f"nwr{q}{BOX};" for q in WHAT) + ");out center tags;"
for server in ("https://overpass.kumi.systems/api/interpreter", "https://overpass-api.de/api/interpreter") * 6:
    try:
        req = urllib.request.Request(server, urllib.parse.urlencode({"data": QUERY}).encode(), {"User-Agent": "zombie-simulator-map-build"})
        got = json.loads(urllib.request.urlopen(req, timeout=90).read())
        if "remark" not in got:
            break
        print(server, got["remark"][:200], flush=True)
    except (OSError, ValueError) as err:
        print(server, err, flush=True)
    time.sleep(5)
else:
    sys.exit("no Overpass server answered")
with open(f"{sys.argv[1]}/{sys.argv[2]}.json", "w") as fh:
    json.dump(got, fh, ensure_ascii=False)
print(sys.argv[2], len(got["elements"]))
