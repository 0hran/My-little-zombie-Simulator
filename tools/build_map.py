#!/usr/bin/env python3
"""Turn the raw features from fetch_map.py and fetch_shops.py into data/nice.json.

Coordinates in the output are decimetres east/north of the centre of Place Masséna, mostly as differences
from the previous value to keep the file small; js/world.js decodes them.
Housing units are ESTIMATED: OSM gives footprints, heights and (sometimes) a residential tag, not a list of
flats. The assumptions are the constants below.

    pip install numpy shapely
    python tools/build_map.py <raw-dir> data/nice.json
"""
import json
import math
import re
import sys
import time
from collections import Counter, defaultdict

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

T0 = time.time()
LON0, LAT0 = 7.2702, 43.6972
KX = 111320 * math.cos(math.radians(LAT0))
KY = 111130

# --- housing assumptions ---
FLOOR_HEIGHT = 3.3       # metres per storey when OSM has no floor count
NET_RATIO = 0.72         # habitable share of the footprint (walls, stairs, courtyard)
FLAT_SIZE = 62.0         # m2 per flat
ROOM_SIZE = 36.0         # m2 of hotel per room, corridors and lobby included

NOT_HOUSING = re.compile(
    r"synagogue|église|chapelle|cathédrale|lycée|collège|école|université|faculté|musée|opéra|galerie|palais lascaris|"
    r"palais du sénat|hôtel des (postes|ventes)|théâtre|bibliothèque|tour |kiosque|monument|hôpital|clinique|gymnase|stade|"
    r"terminal|gare |centre commercial|centre catholique|maison de la mutualité|plage|presse|annexe", re.I)
SCHOOL = re.compile(r"lycée|université|faculté|campus|collège", re.I)
# class: code, walking allowed, driving allowed, lanes each way, flow per lane and hour, km/h, width in metres
ROADS = dict(motorway=(0, 0, 1), trunk=(1, 0, 1), primary=(2, 1, 1), secondary=(3, 1, 1), tertiary=(4, 1, 1), unclassified=(5, 1, 1),
             residential=(6, 1, 1), living_street=(7, 1, 1), service=(8, 1, 0), pedestrian=(9, 1, 0), footway=(10, 1, 0), path=(10, 1, 0),
             steps=(11, 1, 0), cycleway=(10, 1, 0), unknown=(8, 1, 0), track=(8, 1, 0), bridleway=(10, 1, 0))
OPEN = 12                # open ground: squares, beaches, parks
EATERY = {"restaurant", "casual_eatery", "bar", "fast_food_restaurant", "cafe", "coffee_shop"}
FOOD_STOCK = dict(supermarket=9000, convenience=1200, marketplace=1500, frozen_food=2500, bakery=150,
                  greengrocer=350, butcher=250, cheese=200, deli=250, seafood=120, pastry=60, health_food=600,
                  farm=300, confectionery=150, chocolate=100, pasta=150, food=300, wine=0, beverages=0)

raw, out = sys.argv[1:3]
say = lambda *a: print(f"{time.time() - T0:5.0f}s", *a, flush=True)


def load(kind):
    with open(f"{raw}/{kind}.geojson") as fh:
        return [(shape(f["geometry"]), f["properties"]) for f in json.load(fh)["features"]]


def project(g):
    return shapely.transform(g, lambda c: (c - (LON0, LAT0)) * (KX, KY))


WGS = box(7.165, 43.63, 7.345, 43.78)


def local(kind):
    for g, p in load(kind):
        if g.geom_type not in ("Point", "LineString"):
            g = shapely.make_valid(g) if not g.is_valid else g
            g = g.intersection(WGS)         # the ocean polygon alone covers half the Mediterranean
        if not g.is_empty:
            yield project(g), p


def name(p):
    return (p.get("names") or {}).get("primary")


def polys(g):
    if g.geom_type == "Polygon":
        return [g]
    return [x for part in getattr(g, "geoms", []) for x in polys(part)]


dm = lambda v: round(v * 10)


def ring(r):
    """decimetres: first point absolute, then steps"""
    res, px, py = [], 0, 0
    for x, y in list(r.coords)[:-1]:
        x, y = dm(x), dm(y)
        res += [x - px, y - py]
        px, py = x, y
    return res


city = max((g for g, p in local("division_area") if name(p) == "Nice" and p["subtype"] == "locality" and p.get("class") == "land"),
           key=lambda g: g.area)
AREA = max(polys(city.buffer(150).buffer(-50)), key=lambda q: q.area)       # smooth out the jagged edge of the commune
AREA = Polygon(AREA.exterior).simplify(8)
shapely.prepare(AREA)
VIEW = box(*AREA.buffer(250).bounds)
say("city", round(city.area / 1e6, 1), "km2, bounds", [round(v) for v in AREA.bounds])

# ---------------------------------------------------------------- buildings
bgeo, bprops = [], []
for g, p in local("building"):
    if p.get("is_underground") or p.get("class") in ("roof", "shed", "garage", "greenhouse", "carport", "hut"):
        continue
    parts = [q for q in polys(g) if q.area > 20]
    if not parts:
        continue
    q = max(parts, key=lambda q: q.area)
    if AREA.contains(q.centroid):
        bgeo.append(q)
        bprops.append(p)
tree = STRtree(bgeo)
say("buildings", len(bgeo))

shops = [Counter() for _ in bgeo]
places = [(g, p) for g, p in local("place") if (p.get("confidence") or 0) >= 0.5 and AREA.contains(g)]
idx, dist = tree.query_nearest([g for g, _ in places], return_distance=True, all_matches=False)
for k, i, d in zip(idx[0], idx[1], dist):
    if d < 6:
        c = places[k][1].get("basic_category")
        shops[i]["food" if c in EATERY else "shop" if c and ("store" in c or c == "shopping") else "office"] += 1

larder = defaultdict(list)
source = []
with open(f"{raw}/shops.json") as fh:
    for e in json.load(fh)["elements"]:
        t, c = e["tags"], e.get("center", e)
        kind = t.get("shop") or ("marketplace" if t.get("amenity") == "marketplace" else None)
        g = Point((c["lon"] - LON0) * KX, (c["lat"] - LAT0) * KY)
        if FOOD_STOCK.get(kind) and AREA.contains(g):
            source.append((g, kind, t.get("name") or ""))
idx, dist = tree.query_nearest([g for g, _, _ in source], return_distance=True, all_matches=False)
for k, i, d in zip(idx[0], idx[1], dist):
    if d < 40:
        larder[i].append([source[k][1].replace("_", " "), source[k][2], FOOD_STOCK[source[k][1]]])
say("food shops", sum(map(len, larder.values())))

streets, sidx, address, best = [], {}, {}, {}
adr = [(g, p) for g, p in local("address") if p.get("street") and AREA.contains(g)]
idx, dist = tree.query_nearest([g for g, _ in adr], return_distance=True, all_matches=False)
for k, i, d in zip(idx[0], idx[1], dist):
    if d < 12 and d < best.get(i, 99):
        best[i] = d
        s = adr[k][1]["street"]
        if s not in sidx:
            sidx[s] = len(streets)
            streets.append(s)
        address[i] = (str(adr[k][1].get("number") or ""), sidx[s])

KIND = {"home": 0, "home?": 1, "hotel": 2, "other": 3}
info = []
for i, (g, p) in enumerate(zip(bgeo, bprops)):
    n, cls, sub = name(p), p.get("class"), p.get("subtype")
    h = p.get("height") or (p["num_floors"] * FLOOR_HEIGHT + 1 if p.get("num_floors") else 16.0 if cls == "apartments" else 6.5 if cls in ("house", "detached") else 9.0)
    h = max(3.0, h)
    floors = p.get("num_floors") or max(1, round((h - 1) / FLOOR_HEIGHT))
    if cls == "hotel":
        kind = "hotel"
    elif n and NOT_HOUSING.search(n):
        kind = "other"
    elif cls in ("apartments", "house", "detached", "residential", "terrace", "semidetached_house") or sub == "residential":
        kind = "home"
    elif cls or sub:
        kind = "other"
    elif g.area >= 45 and (h >= 9 or g.area < 400):
        kind = "home?"     # untagged, but built like the housing around it
    else:
        kind = "other"
    res_floors = floors - 1 if sum(shops[i].values()) and floors > 1 else floors
    per_floor = units = 0
    if kind.startswith("home"):
        house = floors <= 2 and g.area < 260                              # a house or villa is one home, two at most
        per_floor = 1 if house else max(1, round(g.area * NET_RATIO / FLAT_SIZE))
        res_floors = 1 if house else res_floors
        units = per_floor * res_floors
    elif kind == "hotel":
        per_floor = max(1, round(g.area * 0.8 / ROOM_SIZE))
        res_floors = max(1, floors - 1)
        units = per_floor * res_floors
    info.append([dm(h), int(floors), KIND[kind], units, per_floor, int(res_floors), n or 0])
say("flats", sum(b[3] for b in info if b[2] < 2), "of which tagged", sum(b[3] for b in info if b[2] == 0), "hotel rooms", sum(b[3] for b in info if b[2] == 2))

# ---------------------------------------------------------------- ground
layers = defaultdict(list)
opens = []
for g, p in local("land_use"):
    if "Polygon" not in g.geom_type or not g.intersects(VIEW):
        continue
    g = g.intersection(VIEW)
    cls, n = p["class"], name(p)
    if cls in ("pedestrian", "plaza"):
        layers["massena" if n == "Place Masséna" else "paved"].append(g)
        opens.append(g)
    elif cls in ("park", "garden", "grass", "flowerbed", "cemetery", "pitch", "recreation_ground", "village_green"):
        layers["green"].append(g)
        if cls == "park" and g.area < 9e4:
            opens.append(g)
    elif cls in ("runway", "taxiway", "apron"):
        layers["paved"].append(g)
trees, artworks = [], []
built = unary_union(bgeo)
shapely.prepare(built)
for g, p in local("land"):
    if p["class"] == "tree" and AREA.contains(g) and not built.contains(g):
        spec = " ".join(str(v) for v in dict(p.get("source_tags") or []).values()).lower()
        trees.append((dm(g.x), dm(g.y), int(any(w in spec for w in ("palm", "phoenix", "washingtonia", "trachycarpus", "chamaerops")))))
    elif p["class"] == "beach" and g.intersects(VIEW):
        layers["beach"].append(g.intersection(VIEW))
        opens.append(g.intersection(VIEW))
    elif p["class"] in ("wood", "forest", "scrub", "grassland", "heath") and "Polygon" in g.geom_type and g.intersects(VIEW):
        layers["green"].append(g.intersection(VIEW))
for g, p in local("water"):
    if "Polygon" in g.geom_type and g.intersects(VIEW):
        layers["sea" if p["class"] in ("ocean", "bay", "sea") or g.area > 5e6 else "water"].append(g.intersection(VIEW))
stations, stops = [], defaultdict(list)
for g, p in local("infrastructure"):
    c = g.centroid
    if p["class"] == "artwork" and g.geom_type == "Point" and AREA.contains(g):
        artworks.append([dm(g.x), dm(g.y), name(p) or ""])
    elif p["class"] in ("railway_station", "railway_halt") and AREA.contains(c) and name(p):
        stations.append((name(p), c))
    elif p["class"] in ("bus_stop", "stop_position", "platform") and name(p) and AREA.contains(c):
        stops[name(p)].append((c.x, c.y))
sea = unary_union(layers["sea"])
massena = unary_union(layers["massena"])
green = unary_union([g.simplify(.8) for g in layers["green"]]).difference(sea)

# ---------------------------------------------------------------- streets
nodes, index, edges = [], {}, {}


def node(x, y):
    k = (dm(x), dm(y))
    if k not in index:
        index[k] = len(nodes)
        nodes.append(k)
    return index[k]


def edge(a, b, cls, way):                 # way: 0 both directions, 1 only a -> b (for cars)
    if a == b:
        return
    k, w = ((a, b), way) if a < b else ((b, a), 2 if way == 1 else way)
    if k not in edges or cls < edges[k][0]:
        edges[k] = (cls, w)


rail, tram = [], []
for g, p in local("segment"):
    if g.geom_type != "LineString" or not g.intersects(AREA):
        continue
    if p["subtype"] == "rail":
        (tram if p["class"] == "tram" else rail).append(g.intersection(VIEW))
        continue
    if p["subtype"] != "road" or p["class"] not in ROADS:
        continue
    code, walk, drive = ROADS[p["class"]]
    under = any((r.get("value") or 0) < 0 for r in p.get("level_rules") or []) or any("is_tunnel" in (r.get("values") or []) for r in p.get("road_flags") or [])
    if under and code > 3:
        continue
    if under and walk:
        walk = 0
    rules = [r for r in p.get("access_restrictions") or [] if r["access_type"] == "denied" and not r.get("between")]
    if any(not r.get("when") for r in rules) and not drive:
        continue
    way = 1 if any((r.get("when") or {}).get("heading") == "backward" and not (r["when"].get("mode")) for r in rules) else 0
    if any((r.get("when") or {}).get("heading") == "forward" and not (r["when"].get("mode")) for r in rules):
        g, way = g.reverse(), 1
    if code == 0 and not way:
        way = 1
    cls = code + (20 if under and code > 1 else 0)            # 22, 23: tunnels, for cars only
    c = g.intersection(AREA)
    for l in ([c] if c.geom_type == "LineString" else [x for x in getattr(c, "geoms", []) if x.geom_type == "LineString"]):
        pts = list(l.coords)
        prev = node(*pts[0])
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            n = max(1, math.ceil(math.hypot(bx - ax, by - ay) / 17))
            for k in range(1, n + 1):
                cur = node(ax + (bx - ax) * k / n, ay + (by - ay) * k / n)
                edge(prev, cur, cls, way)
                prev = cur
road_nodes = len(nodes)
say("street nodes", road_nodes, "edges", len(edges))

blocked = unary_union([built, sea, *layers["water"]]).buffer(0.8)
grid_nodes, spots = [], []
for g in polys(unary_union(opens).intersection(AREA).difference(blocked)):
    if g.area < 900:
        continue
    shapely.prepare(g)
    x0, y0, x1, y1 = g.bounds
    ids = {}
    for j in range(int((y1 - y0) / 11) + 1):
        for i in range(int((x1 - x0) / 12) + 1):
            x, y = x0 + 3 + i * 12 + (j % 2) * 6, y0 + 3 + j * 11
            if g.contains(Point(x, y)):
                ids[i, j] = node(x, y)
    grid_nodes += ids.values()
    if g.area > 1800 and ids:
        v = list(ids.values())
        spots += v[::max(1, len(v) // (14 if g.intersects(massena) and massena.area else 5))]
    for (i, j), a in ids.items():
        o = j % 2
        for d in ((i + 1, j), (i + o, j + 1), (i - 1 + o, j + 1)):
            if d in ids and g.contains(LineString([np.array(nodes[a]) / 10, np.array(nodes[ids[d]]) / 10])):
                edge(a, ids[d], OPEN, 0)
walk_nodes = sorted({v for (a, b), (c, _) in edges.items() if 1 < c < OPEN for v in (a, b)})
pts = shapely.points(np.array([nodes[i] for i in walk_nodes]) / 10)
rt = STRtree(pts)
shapely.prepare(blocked)
for a in set(grid_nodes):
    q0 = np.array(nodes[a]) / 10
    for q in rt.query(Point(q0).buffer(10)):
        if not blocked.intersects(LineString([q0, np.array(nodes[walk_nodes[q]]) / 10])):
            edge(a, walk_nodes[q], OPEN, 0)

walkable = lambda c: 1 < c <= OPEN


def biggest(ok):
    adj = defaultdict(list)
    for (a, b), (c, _) in edges.items():
        if ok(c):
            adj[a].append(b)
            adj[b].append(a)
    seen, comp = set(), []
    for s in adj:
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
    return set(comp)


onfoot, bycar = biggest(walkable), biggest(lambda c: c < 8 or c >= 20)
edges = {k: v for k, v in edges.items() if (walkable(v[0]) and k[0] in onfoot) or ((v[0] < 8 or v[0] >= 20) and k[0] in bycar)}
order, new = [], {}
for a, b in edges:                        # number the nodes along the streets, so differences stay small
    for v in (a, b):
        if v not in new:
            new[v] = len(order)
            order.append(v)
N = np.array([nodes[v] for v in order])
E = sorted((min(new[a], new[b]), max(new[a], new[b]), c, w if new[a] < new[b] else {0: 0, 1: 2, 2: 1}[w]) for (a, b), (c, w) in edges.items())
foot = {new[v] for v in onfoot if v in new}
edge_line = AREA.exterior
gates = [i for i in range(len(N)) if edge_line.distance(Point(N[i] / 10)) < .6]
say("nodes", len(N), "edges", len(E), "gates", len(gates))

# ---------------------------------------------------------------- doors, street barricade sites
inside = built.buffer(-0.5)
shapely.prepare(inside)
P = shapely.points(N / 10)
door_ids = [i for i in range(len(N)) if i in foot and not inside.contains(P[i])]
dt = STRtree([P[i] for i in door_ids])
doors = [door_ids[int(k)] for k in dt.query_nearest(bgeo, all_matches=False)[1]]
say("doors")
sites = []
rays = []
cand = [(a, b) for a, b, c, w in E if walkable(c) and c != OPEN]
for a, b in cand:
    (ax, ay), (bx, by) = N[a] / 10, N[b] / 10
    l = math.hypot(bx - ax, by - ay) or 1
    mx, my, ux, uy = (ax + bx) / 2, (ay + by) / 2, (bx - ax) / l, (by - ay) / l
    for s in (1, -1):
        rays.append(LineString([(mx, my), (mx - uy * 14 * s, my + ux * 14 * s)]))
hit = np.full(len(rays), 99.0)
r, b = tree.query(rays, predicate="intersects")
d = shapely.distance(shapely.points([x.coords[0] for x in rays])[r], shapely.intersection(np.array(rays)[r], np.array(bgeo)[b]))
np.minimum.at(hit, r, d)
for k, (a, b) in enumerate(cand):
    u, v = hit[2 * k], hit[2 * k + 1]
    if .5 < u and .5 < v and 2 < u + v <= 24:
        sites.append((a, b, dm(u), dm(v)))
say("sites where a street can be blocked", len(sites))

# ---------------------------------------------------------------- write
def flat(g, tol, area):
    return [[ring(p.exterior)] + [ring(h) for h in p.interiors if Polygon(h).area > area] for p in polys(shapely.make_valid(g.simplify(tol))) if p.area >= area]


def lines(ls):
    res = []
    for g in ls:
        for l in ([g] if g.geom_type == "LineString" else getattr(g, "geoms", [])):
            if l.geom_type == "LineString" and l.length > 3:
                res.append(ring(LineString(list(l.simplify(.4).coords) + [(0, 0)])))
    return res


names, nidx, blist = [], {}, []
px = py = pd = 0
for i, (g, b) in enumerate(zip(bgeo, info)):
    s = shapely.make_valid(g.simplify(0.45))
    s = max(polys(s) or [g], key=lambda q: q.area)
    p = ring(s.exterior)
    x, y = p[0], p[1]
    p[0], p[1] = x - px, y - py
    px, py = x, y
    rec = [p, b[0], b[1], b[2], b[3], b[4], b[5], doors[i] - pd, *(address.get(i) or ("", -1)), b[6]]
    pd = doors[i]
    rec.append([shops[i]["food"], shops[i]["shop"], shops[i]["office"]] if shops[i] else 0)
    rec.append(larder[i] if i in larder else 0)
    rec.append([[v if k > 1 else v - (x, y)[k] for k, v in enumerate(ring(r))] for r in s.interiors if Polygon(r).area > 12] or 0)
    while rec[-1] == 0:
        rec.pop()
    blist.append(rec)


def deltas(a):
    a = np.asarray(a)
    return np.diff(a, prepend=0).tolist()


labels = {k: [dm(np.median([p[0] for p in v])), dm(np.median([p[1] for p in v]))] for k, v in stops.items()}
data = dict(
    origin=[LON0, LAT0], area=ring(AREA.exterior), view=[round(v) for v in VIEW.bounds], buildings=blist, streets=streets,
    layers=dict(sea=flat(sea, 1.5, 200), beach=flat(unary_union(layers["beach"]).difference(sea), .5, 60), green=flat(green, 1.2, 60),
                massena=flat(massena, .2, 1), paved=flat(unary_union(layers["paved"]).difference(massena).difference(sea), .4, 30),
                water=flat(unary_union(layers["water"]).difference(sea), .5, 20)),
    rail=lines(rail), tram=lines(tram),
    trees=[deltas([t[0] for t in trees]), deltas([t[1] for t in trees]), [k for k, t in enumerate(trees) if t[2]]], artworks=artworks,
    nodes=[deltas(N[:, 0]), deltas(N[:, 1])],
    edges=[deltas([e[0] for e in E]), [e[1] - e[0] for e in E], [e[2] for e in E], [k for k, e in enumerate(E) if e[3] == 1], [k for k, e in enumerate(E) if e[3] == 2]],
    gates=gates, spots=sorted({new[v] for v in spots if v in new and new[v] in foot}),
    sites=[deltas([s[0] for s in sites]), [s[1] - s[0] for s in sites], [s[2] for s in sites], [s[3] for s in sites]],
    schools=[i for i, p in enumerate(bprops) if name(p) and SCHOOL.search(name(p)) and not re.search("ancien", name(p), re.I)],
    stations=[[n, dm(c.x), dm(c.y)] for n, c in stations], stops=labels)
with open(out, "w") as fh:
    fh.write("{\n" + ",\n".join(f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}" for k, v in data.items()) + "\n}\n")
say("written", {k: f"{len(json.dumps(v, separators=(',', ':'))) / 1e6:.2f} MB" for k, v in data.items()})
say("stations", [(n, round(c.x), round(c.y)) for n, c in stations], "schools", len(data["schools"]), "trees", len(trees), "spots", len(data["spots"]))
