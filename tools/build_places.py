#!/usr/bin/env python3
"""Make js/spots.js: hospitals, fire stations and well-known places of every region, from what fetch_places.py downloaded.

    python tools/build_places.py <dir>          (run from the root of the repository; data/*.json must exist)
"""
import json
import math
import re
import sys

from shapely.geometry import Point, Polygon

TYPES = [("amenity", dict(police="police station", townhall="town hall", university="university", theatre="theatre", library="library", marketplace="market", place_of_worship="place of worship",
                          college="secondary school", school="school", cinema="cinema", ferry_terminal="ferry terminal", bus_station="bus station", courthouse="court", prison="prison", clinic="clinic", hospital="clinic")),
         ("tourism", dict(museum="museum", attraction="sight", viewpoint="viewpoint", theme_park="theme park", zoo="zoo", gallery="gallery")),
         ("leisure", dict(park="park", garden="garden", stadium="stadium", sports_centre="sports centre", marina="marina", beach_resort="beach", nature_reserve="nature reserve")),
         ("natural", dict(beach="beach", peak="hill", cape="cape")),
         ("place", dict(square="square", neighbourhood="neighbourhood", suburb="neighbourhood", quarter="neighbourhood", village="village", town="town", hamlet="hamlet", island="island")),
         ("shop", dict(mall="shopping centre")),
         ("historic", dict(castle="castle", fort="fort", monument="monument", archaeological_site="ruins", ruins="ruins", city_gate="monument", church="place of worship", yes="sight"))]
# hospitals that take emergencies: tagged so, or general hospitals known to do so though the tag is missing
CARE = re.compile(r"^centre hospitalier (de cannes|de menton|saint-éloi|d'antibes|de grasse - site clavary)|princesse grace|hôpital pasteur|lenval", re.I)
NOT = re.compile(r"sainte-marie|psychologique|cardio", re.I)
out = {}
for region in ("nice", "cannes", "grasse", "menton"):
    d = json.load(open(f"data/{region}.json"))
    lon, lat = d["origin"]
    x = y = 0
    ring = []
    for a, b in zip(d["area"][::2], d["area"][1::2]):
        x += a; y += b; ring.append((x / 10, y / 10))
    area = Polygon(ring).buffer(60)
    care, fire, places, seen = [], [], [], []
    for one in json.load(open(f"{sys.argv[1]}/{region}.json"))["elements"]:
        t = one["tags"]; at = one.get("center", one)
        p = (round((at["lon"] - lon) * 111320 * math.cos(math.radians(lat))), round((at["lat"] - lat) * 111132))
        if not area.contains(Point(p)):
            continue
        name = t.get("name", "")
        if t.get("amenity") == "hospital" and name and not NOT.search(name) and (t.get("emergency") == "yes" or CARE.search(name)):
            if all(math.dist(p, q[1:]) > 150 for q in care):
                care.append([name, *p])
            continue
        if t.get("amenity") == "fire_station":
            if all(math.dist(p, q[1:]) > 150 for q in fire) and not re.search("force 06|militaire|école", name, re.I):
                fire.append([re.sub(r"^Centre (d'incendie et de secours|de secours principal) ?(de la |de l'|de |du |d'|des )?", "", name, flags=re.I).replace("SSLIA", "Airport") or "Fire station", *p])
            continue
        kind = next((m[t[k]] for k, m in TYPES if t.get(k) in m), None)
        if name and kind and not any(q[0] == name and math.dist(p, q[1:3]) < 400 for q in seen if q[0] == name):
            seen.append([name, *p, kind])
    out[region] = dict(care=care, fire=fire, places=sorted(seen))
    print(region, len(care), "hospitals", [q[0] for q in care], len(fire), "fire stations", [q[0] for q in fire], len(seen), "places")
with open("js/spots.js", "w") as fh:
    fh.write("/* Made by tools/build_places.py from OpenStreetMap: hospitals with emergency care, fire stations, well-known places [name, x, y, what]. */\n(function (root) {\nconst SPOTS = ")
    fh.write(json.dumps(out, ensure_ascii=False, separators=(",", ":")).replace('},"', '},\n"'))
    fh.write(";\nif (typeof module !== 'undefined' && module.exports) module.exports = SPOTS; else root.ZSpots = SPOTS;\n})(typeof self !== 'undefined' ? self : this);\n")
