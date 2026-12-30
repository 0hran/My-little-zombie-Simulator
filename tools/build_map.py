#!/usr/bin/env python3
"""Turn the raw features from fetch_map.py and fetch_shops.py into data/massena.json.

Coordinates in the output are metres east/north of the centre of Place Masséna.
Housing units are ESTIMATED: OSM gives footprints, heights and (sometimes) a
residential tag, not a list of flats. The assumptions are the constants below.

    python tools/build_map.py <raw-dir> data/massena.json
"""
import base64
import json
import math
import re
import sys
from collections import Counter, defaultdict

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.ops import nearest_points, unary_union
from shapely.strtree import STRtree

LON0, LAT0 = 7.2702, 43.6972
KX = 111320 * math.cos(math.radians(LAT0))
KY = 111130
WINDOW = box(-378, -411, 640, 530)   # everything drawn
ZONE = box(-340, -290, 420, 370)     # everything simulated
CELL = 2.0

# --- housing assumptions ---
FLOOR_HEIGHT = 3.3       # metres per storey when OSM has no floor count
NET_RATIO = 0.72         # habitable share of the footprint (walls, stairs, courtyard)
FLAT_SIZE = 62.0         # m2 per flat
ROOM_SIZE = 36.0         # m2 of hotel per room, corridors and lobby included

NOT_HOUSING = re.compile(
    r"synagogue|église|chapelle|cathédrale|lycée|école|musée|opéra|galerie|palais lascaris|"
    r"palais du sénat|hôtel des (postes|ventes)|théâtre|bibliothèque|tour |kiosque|monument|"
    r"centre catholique|maison de la mutualité|plage|presse|annexe", re.I)
ROAD_WIDTH = dict(primary=14, secondary=11, tertiary=9, residential=7, unclassified=7,
                  living_street=6, unknown=4, service=4, pedestrian=6, cycleway=2.4,
                  footway=2.6, path=2.2, steps=2.6)
FOOD = {"restaurant", "casual_eatery", "bar", "fast_food_restaurant", "cafe", "coffee_shop"}

raw, out = sys.argv[1:3]


def project(g):
    return shapely.transform(g, lambda c: (c - (LON0, LAT0)) * (KX, KY))


def load(kind):
    with open(f"{raw}/{kind}.geojson") as fh:
        return [(shape(f["geometry"]), f["properties"]) for f in json.load(fh)["features"]]


WGS_WINDOW = box(LON0 - 700 / KX, LAT0 - 700 / KY, LON0 + 900 / KX, LAT0 + 900 / KY)


def local(kind):
    """Clip before projecting: the ocean polygon alone covers half the Mediterranean."""
    for g, p in load(kind):
        g = shapely.make_valid(g) if not g.is_valid else g
        if g.geom_type != "Point":
            g = g.intersection(WGS_WINDOW)
        if not g.is_empty:
            yield project(g), p


def name(p):
    return (p.get("names") or {}).get("primary")


def polys(g):
    if g.geom_type == "Polygon":
        return [g]
    return [x for part in getattr(g, "geoms", []) for x in polys(part)]


def ring(r):
    pts = [[round(x, 1), round(y, 1)] for x, y in list(r.coords)[:-1]]
    return [c for p in pts for c in p]


def flat(g, simplify=0.15, min_area=1):
    res = []
    for p in polys(shapely.make_valid(g.simplify(simplify))):
        if p.area >= min_area:
            res.append([ring(p.exterior)]
                       + [ring(h) for h in p.interiors if Polygon(h).area > 1])
    return res


# ---------------------------------------------------------------- buildings
bgeo, bprops = [], []
for g, p in local("building"):
    if p.get("is_underground") or p.get("class") == "roof":
        continue
    parts = [q for q in polys(g) if q.area > 8 and WINDOW.contains(q.centroid)]
    if parts:
        bgeo.append(max(parts, key=lambda q: q.area))
        bprops.append(p)
tree = STRtree(bgeo)

shops = [Counter() for _ in bgeo]
for g, p in local("place"):
    if (p.get("confidence") or 0) < 0.5 or not WINDOW.contains(g):
        continue
    i = tree.nearest(g)
    if bgeo[i].distance(g) < 6:
        c = p.get("basic_category")
        shops[i]["food" if c in FOOD else "shop" if c and ("store" in c or c == "shopping") else "office"] += 1

# food shops from OpenStreetMap; stock is an ESTIMATE in person-days of food, by shop type
FOOD_STOCK = dict(supermarket=9000, convenience=1200, marketplace=1500, frozen_food=2500, bakery=150,
                  greengrocer=350, butcher=250, cheese=200, deli=250, seafood=120, pastry=60, health_food=600,
                  farm=300, confectionery=150, chocolate=100, pasta=150, food=300, wine=0, beverages=0)
larder = defaultdict(list)
with open(f"{raw}/shops.json") as fh:
    for e in json.load(fh)["elements"]:
        t = e["tags"]
        kind = t.get("shop") or "marketplace"
        c = e.get("center", e)
        g = Point((c["lon"] - LON0) * KX, (c["lat"] - LAT0) * KY)
        if FOOD_STOCK.get(kind) and WINDOW.contains(g):
            i = int(tree.nearest(g))
            if bgeo[i].distance(g) < 40:
                larder[i].append([kind.replace("_", " "), t.get("name") or "", FOOD_STOCK[kind]])

address = {}
best = {}
for g, p in local("address"):
    if not WINDOW.contains(g) or not p.get("street"):
        continue
    i = int(tree.nearest(g))
    d = bgeo[i].distance(g)
    if d < 8 and d < best.get(i, 99):
        best[i] = d
        address[i] = f"{p.get('number') or ''} {p['street']}".strip()

buildings = []
for i, (g, p) in enumerate(zip(bgeo, bprops)):
    n, cls, sub = name(p), p.get("class"), p.get("subtype")
    h = p.get("height") or (p["num_floors"] * FLOOR_HEIGHT + 1 if p.get("num_floors") else
                            20.0 if cls == "apartments" else 9.0)
    h = max(3.0, h)
    floors = p.get("num_floors") or max(1, round((h - 1) / FLOOR_HEIGHT))
    if cls == "hotel":
        kind = "hotel"
    elif n and NOT_HOUSING.search(n):
        kind = "other"
    elif cls in ("apartments", "house") or sub == "residential":
        kind = "home"
    elif cls or sub:
        kind = "other"
    elif g.area >= 45 and h >= 9:
        kind = "home?"     # untagged, but built like the housing around it
    else:
        kind = "other"
    in_zone = ZONE.contains(g.centroid)
    res_floors = floors - 1 if sum(shops[i].values()) and floors > 1 else floors
    per_floor = units = 0
    if kind.startswith("home"):
        per_floor = max(1, round(g.area * NET_RATIO / FLAT_SIZE))
        units = per_floor * res_floors
    elif kind == "hotel":
        per_floor = max(1, round(g.area * 0.8 / ROOM_SIZE))
        units = per_floor * max(1, floors - 1)
        res_floors = max(1, floors - 1)
    s = shapely.make_valid(g.simplify(0.25))
    s = max(polys(s), key=lambda q: q.area)
    inset = polys(s.buffer(-2.0, join_style="mitre", mitre_limit=2).simplify(0.3))
    b = dict(p=[ring(s.exterior)] + [ring(r) for r in s.interiors if Polygon(r).area > 4],
             h=round(h, 1), f=floors, k=kind, z=int(in_zone))
    if len(inset) == 1 and not inset[0].interiors and len(b["p"]) == 1 and inset[0].area > 12:
        b["r"] = ring(inset[0].exterior)
    if n or i in address:
        b["n"] = n or address[i]
    if n and i in address:
        b["a"] = address[i]
    if units:
        b.update(u=units, uf=per_floor, rf=res_floors)
    if shops[i]:
        b["s"] = [shops[i]["food"], shops[i]["shop"], shops[i]["office"]]
    if larder[i]:
        b["food"] = larder[i]
    buildings.append(b)
built = unary_union(bgeo)

# ---------------------------------------------------------------- ground
layers = defaultdict(list)
opens = []
artworks = []
for g, p in local("land_use"):
    if "Polygon" not in g.geom_type:
        continue
    g = g.intersection(WINDOW)
    cls, n = p["class"], name(p)
    if cls in ("pedestrian", "plaza"):
        layers["massena" if n == "Place Masséna" else "paved"].append(g)
        opens.append(g)
    elif cls in ("park", "garden", "grass", "flowerbed"):
        layers["green"].append(g)
        if cls == "park":
            opens.append(g)
    elif cls == "playground":
        opens.append(g)
trees = []
for g, p in local("land"):
    if p["class"] == "tree" and WINDOW.contains(g) and not built.contains(g):
        tags = dict(p.get("source_tags") or [])
        spec = " ".join(str(v) for v in tags.values()).lower()
        palm = any(w in spec for w in ("palm", "phoenix", "washingtonia", "trachycarpus", "chamaerops"))
        trees.append([round(g.x, 1), round(g.y, 1), int(palm)])
    elif p["class"] == "beach":
        layers["beach"].append(g.intersection(WINDOW))
        opens.append(g.intersection(WINDOW))
for g, p in local("water"):
    if "Polygon" not in g.geom_type:
        continue
    if p["class"] in ("ocean", "bay"):
        layers["sea"].append(g.intersection(WINDOW))
    elif p["class"] != "river" or g.area < 1e5:
        layers["water"].append(g.intersection(WINDOW))
for g, p in local("infrastructure"):
    if p["class"] == "artwork" and g.geom_type == "Point" and WINDOW.contains(g):
        artworks.append([round(g.x, 1), round(g.y, 1), name(p) or ""])

roads, tram, lines = [], [], []
for g, p in local("segment"):
    if p["subtype"] == "rail" and p["class"] == "tram":
        tram.append(g.intersection(WINDOW))
    if p["subtype"] != "road" or any((r.get("value") or 0) < 0 for r in p.get("level_rules") or []):
        continue
    if any("is_tunnel" in (r.get("values") or []) for r in p.get("road_flags") or []) and p["class"] in ("primary", "secondary"):
        continue
    cls = p["class"]
    if cls in ("primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "service"):
        roads.append(g.intersection(WINDOW).buffer(ROAD_WIDTH[cls] / 2, cap_style="flat"))
    c = g.intersection(ZONE)
    for l in ([c] if c.geom_type == "LineString" and not c.is_empty else [x for x in getattr(c, "geoms", []) if x.geom_type == "LineString"]):
        lines.append((l, cls))
sea = unary_union(layers["sea"])
massena = unary_union(layers["massena"])
green = unary_union(layers["green"]).difference(sea)
layers = dict(
    sea=sea, beach=unary_union(layers["beach"]).difference(sea), green=green,
    road=unary_union(roads).difference(massena).difference(sea), massena=massena,
    paved=unary_union(layers["paved"]).difference(massena).difference(green),
    water=unary_union(layers["water"]),
    tram=unary_union(tram).buffer(0.9, cap_style="flat"))

# ---------------------------------------------------------------- walking graph
nodes, index, edges = [], {}, {}


def node(x, y):
    k = (round(x, 1), round(y, 1))
    if k not in index:
        index[k] = len(nodes)
        nodes.append(k)
    return index[k]


def edge(a, b, cost, width):
    if a != b:
        k = (min(a, b), max(a, b))
        edges[k] = (cost, max(width, edges.get(k, (0, 0))[1]))


for l, cls in lines:
    pts = [Point(c) for c in l.coords]
    prev = node(pts[0].x, pts[0].y)
    for a, b in zip(pts, pts[1:]):
        n = max(1, math.ceil(a.distance(b) / 14))
        for k in range(1, n + 1):
            x, y = a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n
            cur = node(x, y)
            edge(prev, cur, 1.25 if cls in ("primary", "secondary") else 1.0, ROAD_WIDTH.get(cls, 4))
            prev = cur

blocked = unary_union([built, layers["sea"], layers["water"]]).buffer(0.8)
grid_nodes = []
for g in polys(unary_union(opens).intersection(ZONE).difference(blocked)):
    if g.area < 900:
        continue
    shapely.prepare(g)
    x0, y0, x1, y1 = g.bounds
    ids = {}
    for j in range(int((y1 - y0) / 9) + 1):
        for i in range(int((x1 - x0) / 10) + 1):
            x, y = x0 + 3 + i * 10 + (j % 2) * 5, y0 + 3 + j * 9
            if g.contains(Point(x, y)):
                ids[i, j] = node(x, y)
    grid_nodes += ids.values()
    for (i, j), a in ids.items():
        o = j % 2
        for d in ((i + 1, j), (i + o, j + 1), (i - 1 + o, j + 1)):
            if d in ids and g.contains(LineString([nodes[a], nodes[ids[d]]])):
                edge(a, ids[d], 1.0, 8)
gridset = set(grid_nodes)
rp = [i for i in range(len(nodes)) if i not in gridset]
rt = STRtree([Point(nodes[i]) for i in rp])
shapely.prepare(blocked)
for a in grid_nodes:
    for q in rt.query(Point(nodes[a]).buffer(9)):
        if not blocked.intersects(LineString([nodes[a], nodes[rp[q]]])):
            edge(a, rp[q], 1.0, 5)

adj = defaultdict(list)
for a, b in edges:
    adj[a].append(b)
    adj[b].append(a)
seen, comp = set(), []
for s in range(len(nodes)):
    if s in seen:
        continue
    stack, c = [s], []
    seen.add(s)
    while stack:
        v = stack.pop()
        c.append(v)
        for w in adj[v]:
            if w not in seen:
                seen.add(w)
                stack.append(w)
    if len(c) > len(comp):
        comp = c
keep = {v: i for i, v in enumerate(sorted(comp))}
N = [nodes[v] for v in sorted(comp)]
E = [[keep[a], keep[b], round(c * math.dist(nodes[a], nodes[b]), 1), w]
     for (a, b), (c, w) in edges.items() if a in keep]
bx0, by0, bx1, by1 = ZONE.bounds
gates = [i for i, (x, y) in enumerate(N) if min(x - bx0, bx1 - x, by1 - y) < 1.5]

# ---------------------------------------------------------------- doors
inside = built.buffer(-0.5)
shapely.prepare(inside)
door_ids = [i for i, q in enumerate(N) if not inside.contains(Point(q))]
dt = STRtree([Point(N[i]) for i in door_ids])
for b, g in zip(buildings, bgeo):
    if not b["z"]:
        continue
    j = door_ids[int(dt.nearest(g))]
    q = Point(N[j])
    d = nearest_points(g, q)[0]
    L = d.distance(q) or 1
    b["d"] = [j, round(d.x + (q.x - d.x) / L * min(1.2, L), 1), round(d.y + (q.y - d.y) / L * min(1.2, L), 1)]

# ---------------------------------------------------------------- walkable raster
W, H = int((bx1 - bx0) / CELL), int((by1 - by0) / CELL)
xs, ys = np.meshgrid(bx0 + (np.arange(W) + .5) * CELL, by0 + (np.arange(H) + .5) * CELL)
solid = unary_union([built, layers["sea"], layers["water"]])
shapely.prepare(solid)
free = ~shapely.contains_xy(solid, xs, ys)
for a, b, _, _ in E:                      # streets under arcades and porches stay open
    n = int(math.dist(N[a], N[b])) + 1
    for k in range(n + 1):
        x = N[a][0] + (N[b][0] - N[a][0]) * k / n
        y = N[a][1] + (N[b][1] - N[a][1]) * k / n
        i, j = min(W - 1, int((x - bx0) / CELL)), min(H - 1, int((y - by0) / CELL))
        free[j, i] = True

data = dict(
    origin=[LON0, LAT0], window=WINDOW.bounds, zone=ZONE.bounds,
    buildings=buildings, layers={k: flat(v) for k, v in layers.items()},
    trees=trees, artworks=artworks,
    nodes=[c for n in N for c in n], edges=E, gates=gates,
    grid=dict(w=W, h=H, cell=CELL, bits=base64.b64encode(np.packbits(free.ravel(), bitorder="little")).decode()))
with open(out, "w") as fh:
    fh.write("{\n" + ",\n".join(f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}"
                                for k, v in data.items()) + "\n}\n")

z = [b for b in buildings if b["z"]]
print("buildings", len(buildings), "in zone", len(z), Counter(b["k"] for b in z))
print("flats", sum(b.get("u", 0) for b in z if b["k"].startswith("home")),
      "of which tagged", sum(b.get("u", 0) for b in z if b["k"] == "home"),
      "hotel rooms", sum(b.get("u", 0) for b in z if b["k"] == "hotel"))
print("food shops in zone", sum(len(b.get("food", [])) for b in z), "stock", sum(f[2] for b in z for f in b.get("food", [])))
print("labelled", sum("n" in b for b in z), "roofs", sum("r" in b for b in buildings))
print("nodes", len(N), "edges", len(E), "gates", len(gates), "dropped", len(nodes) - len(N))
print("trees", len(trees), "palms", sum(t[2] for t in trees), "art", len(artworks))
print({k: round(v.area) for k, v in layers.items()}, "free", round(free.mean(), 2))
