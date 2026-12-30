#!/usr/bin/env python3
"""Turn the raw features from fetch_map.py and fetch_shops.py into data/nice.json.

Coordinates in the output are decimetres east/north of the centre of Place Masséna, mostly as differences
from the previous value to keep the file small; js/world.js decodes them.
Housing units are ESTIMATED: OSM gives footprints, heights and (sometimes) a residential tag, not a list of
flats. The assumptions are the constants below.

    pip install numpy shapely
    python tools/build_map.py <raw-dir> data/nice.json
    python tools/build_map.py <raw-dir> data/cannes.json cannes        (another region, see regions.py)
"""
import heapq
import json
import math
import re
import sys
import time
from collections import Counter, defaultdict

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.ops import substring, unary_union
from shapely.strtree import STRtree

from regions import REGIONS

T0 = time.time()
REGION = REGIONS[sys.argv[3]] if len(sys.argv) > 3 else None
LON0, LAT0 = REGION["centre"] if REGION else (7.2702, 43.6972)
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


WGS = box(*REGION["box"]).buffer(.01) if REGION else box(7.09, 43.63, 7.40, 43.90)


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


# Nice comes first; the others are the towns around it, from Saint-Laurent-du-Var and Carros up to Levens and round to Cap Ferrat
TOWNS = ["Nice", "Saint-Laurent-du-Var", "La Gaude", "Saint-Jeannet", "Gattières", "Carros", "Colomars", "Castagniers", "Saint-Blaise", "Saint-Martin-du-Var",
         "La Roquette-sur-Var", "Levens", "Aspremont", "Falicon", "Tourrette-Levens", "Saint-André-de-la-Roche", "Cantaron", "Drap", "La Trinité",
         "Villefranche-sur-Mer", "Beaulieu-sur-Mer", "Saint-Jean-Cap-Ferrat"]
if REGION:
    TOWNS = REGION["towns"]
land = {name(p): g for g, p in local("division_area") if name(p) in TOWNS and p["subtype"] == ("country" if name(p) == "Monaco" else "locality") and p.get("class") == "land"}
city = unary_union([land[t].buffer(1) for t in TOWNS])
AREA = max(polys(city.buffer(150).buffer(-50)), key=lambda q: q.area)       # smooth out the jagged edge of the communes
ISLES = [q for q in polys(city.buffer(150).buffer(-50)) if q.disjoint(AREA) and q.area > 3e5] if REGION else []      # joined to the coast by a strip of sea: the way of the boat
for q in sorted(ISLES, key=AREA.distance):
    AREA = max(polys(unary_union([AREA, q, shapely.shortest_line(AREA, q).buffer(40)])), key=lambda g: g.area)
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
for g, p in local("land"):
    if p["class"] == "tree" and AREA.contains(g) and not len(tree.query(g, predicate="intersects")):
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


def edge(a, b, cls, way, lvl=0):          # way: 0 both directions, 1 only a -> b (for cars); lvl: above or below the ground
    if a == b:
        return
    k, w = ((a, b), way) if a < b else ((b, a), 2 if way == 1 else way)
    if k not in edges or cls < edges[k][0]:
        edges[k] = (cls, w, lvl)


def covers(r, u):
    b = r.get("between")
    return not b or b[0] <= u <= b[1]


def parts(g, p):
    """cut a line where it becomes a bridge or a tunnel: (piece, level, middle), level 0 = on the ground"""
    flags, levels = (p.get("road_flags") or []) + (p.get("rail_flags") or []), p.get("level_rules") or []
    cuts = sorted({0.0, 1.0, *(v for r in flags + levels + (p.get("access_restrictions") or []) for v in r.get("between") or [])})
    for a, b in zip(cuts, cuts[1:]):
        u = (a + b) / 2
        here = {v for r in flags if covers(r, u) for v in r.get("values") or []}
        lvl = next((r["value"] for r in levels if covers(r, u)), 0) or 0
        lvl = min(lvl, -1) if "is_tunnel" in here else max(lvl, 1) if "is_bridge" in here else 0
        q = substring(g, a, b, normalized=True) if len(cuts) > 2 else g
        if q.geom_type == "LineString" and q.length > .05:
            yield q, lvl, u


def straight(g):
    return [x for x in ([g] if g.geom_type == "LineString" else getattr(g, "geoms", [])) if x.geom_type == "LineString" and not x.is_empty]


rails, trams, pieces = [], [], []         # pieces: every road and track with its level, whether it is a fast road, and 0 for streets, 1 for tracks
for g, p in local("segment"):
    if g.geom_type != "LineString" or not g.intersects(AREA):
        continue
    if p["subtype"] == "rail":
        for q, lvl, u in parts(g, p):
            for l in straight(q.intersection(VIEW)):
                (trams if p["class"] == "tram" else rails).append((l, lvl))
                pieces.append((l, lvl, 0, 1))
        continue
    if p["subtype"] != "road" or p["class"] not in ROADS:
        continue
    code, walk, drive = ROADS[p["class"]]
    denied = [r for r in p.get("access_restrictions") or [] if r["access_type"] == "denied"]
    rules = [r for r in denied if not r.get("between")]
    if any(not r.get("when") for r in rules) and not drive:
        continue
    way = 1 if any((r.get("when") or {}).get("heading") == "backward" and not (r["when"].get("mode")) for r in rules) else 0
    turn = any((r.get("when") or {}).get("heading") == "forward" and not (r["when"].get("mode")) for r in rules)
    if turn or (code == 0 and not way):
        way = 1
    for q, lvl, u in parts(g, p):
        if lvl < 0 and code == 8:         # underground car parks
            continue
        nofoot = any("foot" in ((r.get("when") or {}).get("mode") or []) and covers(r, u) for r in denied)
        cls = code + (20 if nofoot and 1 < code < 8 else 0)      # 22 to 27: for cars only
        for l in straight(q.intersection(AREA)):
            pieces.append((l, lvl, 1 if code < 2 else 0, 0))
            pts = list(l.reverse().coords if turn else l.coords)
            prev = node(*pts[0])
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                n = max(1, math.ceil(math.hypot(bx - ax, by - ay) / 17))
                for k in range(1, n + 1):
                    cur = node(ax + (bx - ax) * k / n, ay + (by - ay) * k / n)
                    edge(prev, cur, cls, way, lvl)
                    prev = cur

# ---------------------------------------------------------------- bridges
# The map says which way passes above which, not how high. A bridge that crosses another way, or carries a motorway or
# expressway, is raised DECK metres above whatever it crosses, with ramps on either side. One that only crosses a river
# stays level. What passes underneath keeps low, even where a ramp of its own would lift it.
DECK, RAMP, RAIL_RAMP, KEEP_LOW = 6.0, .08, .05, 1.2
low = STRtree([p[0] for p in pieces])
raised, passes = {}, {0: [], 1: []}       # height by piece; points where a street (0) or a track (1) goes under a bridge
for i in sorted((k for k, p in enumerate(pieces) if p[1] > 0), key=lambda k: pieces[k][1]):
    l, lvl, fast, _ = pieces[i]
    under = [int(k) for k in low.query(l, predicate="intersects") if 0 <= pieces[k][1] < lvl and l.crosses(pieces[k][0])]
    if not under and not fast:
        continue
    raised[i] = DECK + max((raised.get(k, 0) for k in under), default=0)
    for k in under:
        if k not in raised:
            c = shapely.intersection(l, pieces[k][0])
            passes[pieces[k][3]] += [(q, pieces[k][0]) for q in getattr(c, "geoms", [c]) if q.geom_type == "Point"]


def heights(pos, adj, slope, kind):
    """height of every node: the decks, and ramps down from them along the network"""
    t, h, q = STRtree(shapely.points(pos)), {}, []
    for i, z in raised.items():
        if pieces[i][3] == kind:
            for k in t.query(pieces[i][0], predicate="dwithin", distance=.12):
                if k in adj and z > h.get(k, 0):
                    h[k] = z
                    q.append((-z, int(k)))
    deck, cap = set(h), {}
    for c, l in passes[kind]:
        for k in t.query(c, predicate="dwithin", distance=14):
            if k not in deck and l.distance(Point(pos[k])) < .12:
                cap[int(k)] = KEEP_LOW
    heapq.heapify(q)
    while q:
        z, v = heapq.heappop(q)
        if -z < h[v]:
            continue
        for w, under in adj[v]:
            u = min(cap.get(w, 99), -z - math.hypot(pos[v][0] - pos[w][0], pos[v][1] - pos[w][1]) * slope)
            if not under and u > .15 and u > h.get(w, 0):
                h[w] = u
                heapq.heappush(q, (-u, w))
    return h


pos, adj = np.array(nodes) / 10, defaultdict(list)
for (a, b), (c, w, lvl) in edges.items():
    adj[a].append((b, lvl < 0))
    adj[b].append((a, lvl < 0))
high = heights(pos, adj, RAMP, 0)
deep = {v for v, l in adj.items() if all(u for _, u in l)}


def track(ls):
    """tracks on the ground, on ramps and on bridges, with a height for every point; and those in tunnels"""
    at, net, runs = {}, defaultdict(list), []
    for l, lvl in ls:
        if lvl < 0 or l.length < 3:
            continue
        l = l.simplify(.4)
        if lvl or any(l.dwithin(d, 160) for d in near_rail):
            l = shapely.segmentize(l, 20)
        ids = [at.setdefault((dm(x), dm(y)), len(at)) for x, y in l.coords]
        for a, b in zip(ids, ids[1:]):
            net[a].append((b, 0))
            net[b].append((a, 0))
        runs.append((l, ids, lvl))
    h = heights(np.array(list(at)) / 10, net, RAIL_RAMP, 1)
    return ([ring(LineString(list(l.coords) + [(0, 0)])) for l, _, _ in runs], [[round(h.get(k, 0) * 10) for k in ids] if any(k in h for k in ids) else 0 for _, ids, _ in runs],
            [k for k, r in enumerate(runs) if r[2]], [ring(LineString(list(l.simplify(.4).coords) + [(0, 0)])) for l, lvl in ls if lvl < 0 and l.length > 3])


near_rail = [pieces[i][0] for i in raised if pieces[i][3] == 1]
shapely.prepare(near_rail)
rail, tram = track(rails), track(trams) if trams else ([], [], [], [])
say("raised bridges", len(raised), "raised street nodes", len(high), "tunnel nodes", len(deep), "raised tracks", sum(1 for z in rail[1] if z))
road_nodes = len(nodes)
say("street nodes", road_nodes, "edges", len(edges))

solid = [q for g in [*bgeo, sea, *layers["water"]] for q in polys(g)]
st = STRtree(solid)


def clear(g):                             # what is left of open ground between buildings and water
    near = st.query(g)
    return g.difference(unary_union([solid[k] for k in near]).intersection(g.buffer(5)).buffer(0.8)) if len(near) else g


grid_nodes, spots = [], []
for g in [q for o in polys(unary_union(opens).intersection(AREA)) for q in polys(clear(o))]:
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
say("open ground", len(grid_nodes))
walk_nodes = sorted({v for (a, b), (c, _, lvl) in edges.items() if 1 < c < OPEN and not lvl for v in (a, b) if v not in high})
pts = shapely.points(np.array([nodes[i] for i in walk_nodes]) / 10)
rt = STRtree(pts)
for a in set(grid_nodes):
    q0 = np.array(nodes[a]) / 10
    for q in rt.query(Point(q0).buffer(10)):
        if not len(st.query(LineString([q0, np.array(nodes[walk_nodes[q]]) / 10]), predicate="dwithin", distance=.8)):
            edge(a, walk_nodes[q], OPEN, 0)

walkable = lambda c: 1 < c <= OPEN

# boats: from the coast to each island, and from island to island, a straight line that only the living may take (see js/command.js)
boats = []
if ISLES:
    def shore(g):
        return [v for v in walk_nodes if shapely.contains_xy(g, *(np.array(nodes[v]) / 10))]
    port, done = (Point(-300, -350), []) if sys.argv[3] == "cannes" else (Point(0, 0), [])
    adj2 = defaultdict(list)
    for (a, b), (c, _, _) in edges.items():
        if walkable(c):
            adj2[a].append(b); adj2[b].append(a)
    def part(g):                          # the largest connected network on an island
        left, best = set(shore(g)), []
        while left:
            st2, c = [left.pop()], []
            while st2:
                v = st2.pop(); c.append(v)
                for w in adj2[v]:
                    if w in left: left.discard(w); st2.append(w)
            best = max(best, c, key=len)
        return best
    at = lambda v: np.array(nodes[v]) / 10
    main = min((v for v in walk_nodes if len(adj2[v]) > 1), key=lambda v: np.hypot(*(at(v) - (port.x, port.y))))
    for g in ISLES:
        isle = part(g)
        froms = [main] if not done else done[-1]
        a, b = min(((a, b) for a in froms for b in isle), key=lambda q: np.hypot(*(at(q[0]) - at(q[1]))))
        p, q, prev = at(a), at(b), a
        n = max(2, math.ceil(np.hypot(*(q - p)) / 17)); ends = []
        for k in range(1, n + 1):
            cur = b if k == n else node(*(p + (q - p) * k / n))
            edge(prev, cur, OPEN, 0); ends.append(cur); prev = cur
        boats.append((a, ends[0], ends[1])); done.append(isle)
        say("boat", round(np.hypot(*(q - p))), "m, island network", len(isle))


def biggest(ok):
    adj = defaultdict(list)
    for (a, b), (c, _, _) in edges.items():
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
E = sorted((min(new[a], new[b]), max(new[a], new[b]), c, w if new[a] < new[b] else {0: 0, 1: 2, 2: 1}[w], lvl) for (a, b), (c, w, lvl) in edges.items())
Z = sorted([(new[v], round(z * 10)) for v, z in high.items() if v in new] + [(new[v], -50) for v in deep if v in new])
off_ground = {v for v, _ in Z}
foot = {new[v] for v in onfoot if v in new}
edge_line = AREA.exterior
gates = [i for i in range(len(N)) if edge_line.distance(Point(N[i] / 10)) < .6]
say("nodes", len(N), "edges", len(E), "gates", len(gates))

# ---------------------------------------------------------------- doors, street barricade sites
P = shapely.points(N / 10)
hit_in = tree.query(P, predicate="intersects")
deepin = {int(i) for i, b in zip(*hit_in) if bgeo[b].exterior.distance(P[i]) > .5}
door_ids = [i for i in range(len(N)) if i in foot and i not in off_ground and i not in deepin]
dt = STRtree([P[i] for i in door_ids])
doors = [door_ids[int(k)] for k in dt.query_nearest(bgeo, all_matches=False)[1]]
say("doors")
sites = []
rays = []
cand = [(a, b) for a, b, c, w, lvl in E if walkable(c) and c != OPEN and not lvl and a not in off_ground and b not in off_ground]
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


if REGION:
    boats = [[new[v] for v in b] for b in boats if all(v in new for v in b)]
town_tree = STRtree([land[t] for t in TOWNS])
town = town_tree.query_nearest(shapely.points(N / 10), all_matches=False)[1]          # the town of every street corner, as runs of [town, how many]
runs = []
for t in town:
    if runs and runs[-2] == int(t): runs[-1] += 1
    else: runs += [int(t), 1]


def deltas(a):
    a = np.asarray(a)
    return np.diff(a, prepend=0).tolist()


labels = {k: [dm(np.median([p[0] for p in v])), dm(np.median([p[1] for p in v]))] for k, v in stops.items()}
mids = []
if REGION:                                # a region is one piece; the communes only give their names
    B = shapely.points([(g.centroid.x, g.centroid.y) for g in bgeo])
    where = town_tree.query_nearest(B, all_matches=False)[1]
    for t, n in enumerate(TOWNS):
        k = [i for i in range(len(bgeo)) if where[i] == t and info[i][2] < 2 and info[i][3]]
        c = np.array([[bgeo[i].centroid.x, bgeo[i].centroid.y] for i in k]); w = np.array([info[i][3] for i in k])
        m = (c * w[:, None]).sum(0) / w.sum()
        near = np.hypot(*(c - m).T); dense = np.array([w[np.hypot(*(c - c[j]).T) < 300].sum() for j in np.argsort(near)[:400]])       # the busiest place near the middle
        b = c[np.argsort(near)[:400]][dense.argmax()]
        mids.append([n, round(b[0]), round(b[1]), int(w.sum())])
    say(mids)
    runs = [0, len(N)]
data = dict(
    origin=[LON0, LAT0], area=ring(AREA.exterior), view=[round(v) for v in VIEW.bounds], buildings=blist, streets=streets,
    layers=dict(sea=flat(sea, 1.5, 200), beach=flat(unary_union(layers["beach"]).difference(sea), .5, 60), green=flat(green, 1.2, 60),
                massena=flat(massena, .2, 1), paved=flat(unary_union(layers["paved"]).difference(massena).difference(sea), .4, 30),
                water=flat(unary_union(layers["water"]).difference(sea), .5, 20)),
    rail=rail, tram=tram,              # each: lines, their heights, which are bridges, tunnels
    trees=[deltas([t[0] for t in trees]), deltas([t[1] for t in trees]), [k for k, t in enumerate(trees) if t[2]]], artworks=artworks,
    nodes=[deltas(N[:, 0]), deltas(N[:, 1])],
    edges=[deltas([e[0] for e in E]), [e[1] - e[0] for e in E], [e[2] for e in E], [k for k, e in enumerate(E) if e[3] == 1], [k for k, e in enumerate(E) if e[3] == 2],
           [k for k, e in enumerate(E) if e[4] > 0], [k for k, e in enumerate(E) if e[4] < 0]],
    heights=[deltas([v for v, _ in Z]), [z for _, z in Z]],
    gates=gates, spots=sorted({new[v] for v in spots if v in new and new[v] in foot}),
    sites=[deltas([s[0] for s in sites]), [s[1] - s[0] for s in sites], [s[2] for s in sites], [s[3] for s in sites]],
    schools=[i for i, p in enumerate(bprops) if name(p) and SCHOOL.search(name(p)) and not re.search("ancien", name(p), re.I)],
    **(dict(region=sys.argv[3], communes=mids, boats=boats) if REGION else {}),
    towns=[[REGION["title"]] if REGION else TOWNS, runs], stations=[[n, dm(c.x), dm(c.y)] for n, c in stations], stops=labels)
with open(out, "w") as fh:
    fh.write("{\n" + ",\n".join(f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}" for k, v in data.items()) + "\n}\n")
say("written", {k: f"{len(json.dumps(v, separators=(',', ':'))) / 1e6:.2f} MB" for k, v in data.items()})
say("stations", [(n, round(c.x), round(c.y)) for n, c in stations], "schools", len(data["schools"]), "trees", len(trees), "spots", len(data["spots"]))
