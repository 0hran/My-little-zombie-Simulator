"""Ports, ways over the sea and landing beaches: js/ports.js, from the sea of the files in data/. python3 tools/build_ports.py
A way is searched on a 25 m grid of open water and prefers to stay off the coast; no charts are used, so it is not a navigation route."""
import heapq, json, math
import numpy as np
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import nearest_points, unary_union
import shapely

STEP = 25
# name, latitude, longitude, berths (typical size, not a count)
PORTS = {
    "nice": [("Port of Nice", 43.6957, 7.2843, 500), ("Port of Villefranche", 43.7001, 7.3083, 300), ("Port of Beaulieu", 43.7085, 7.3352, 700), ("Port of Saint-Jean", 43.6907, 7.3352, 500), ("Port of Saint-Laurent", 43.6562, 7.1800, 1000)],
    "cannes": [("Port of Cannes", 43.5505, 7.0145, 700), ("Port of Golfe-Juan", 43.5660, 7.0775, 800), ("Port of Antibes", 43.5850, 7.1275, 1500)],
    "menton": [("Port of Monaco", 43.7350, 7.4235, 700), ("Port of Menton", 43.7775, 7.5105, 550)],
}
EDGES = {"nice": {"cannes": "west", "menton": "east"}, "cannes": {"nice": "east"}, "menton": {"nice": "west"}}
BEACHES = {
    "nice": [("Promenade des Anglais", 43.6931, 7.2563), ("Carras beach", 43.6853, 7.2378)],
    "cannes": [("La Croisette", 43.5490, 7.0265), ("Juan-les-Pins beach", 43.5672, 7.1080), ("Cagnes beach", 43.6548, 7.1590)],
    "menton": [("Larvotto beach", 43.7465, 7.4340), ("Menton beach", 43.7765, 7.5075)],
}


def rings(p):
    out = []
    for r in p:
        x = y = 0; q = []
        for i in range(0, len(r), 2):
            x += r[i]; y += r[i + 1]; q.append((x / 10, y / 10))
        out.append(q)
    return out


res = {}
for region in PORTS:
    d = json.load(open(f"data/{region}.json")); lon, lat = d["origin"]
    xy = lambda a, b: ((b - lon) * 111320 * math.cos(math.radians(lat)), (a - lat) * 111132)
    sea = unary_union([Polygon(r[0], r[1:]).buffer(0) for r in map(rings, d["layers"]["sea"])]); sea = max(getattr(sea, "geoms", [sea]), key=lambda g: g.area)
    x0, y0, x1, y1 = sea.bounds; nx, ny = int((x1 - x0) / STEP), int((y1 - y0) / STEP)
    gx, gy = np.meshgrid(x0 + (np.arange(nx) + .5) * STEP, y0 + (np.arange(ny) + .5) * STEP)
    shapely.prepare(sea); wet = shapely.contains_xy(sea, gx, gy); edge = sea.boundary
    # distance to land: the box around the map is no coast
    box = Polygon([(x0, y0), (x1, y0), (x1, y1), (x0, y1)]).boundary.buffer(2); coast = edge.difference(box); shapely.prepare(coast)
    far = shapely.distance(coast, shapely.points(gx, gy)); cost = np.where(wet, 1 + 6 * np.exp(-far / 120), np.inf)

    def cell(p):
        q = nearest_points(sea, Point(p))[0]; i, j = int((q.x - x0) / STEP), int((q.y - y0) / STEP); best = None
        for b in range(max(0, j - 12), min(ny, j + 13)):
            for a in range(max(0, i - 12), min(nx, i + 13)):
                if wet[b, a] and far[b, a] > 12:
                    e = math.hypot(gx[b, a] - p[0], gy[b, a] - p[1])
                    if best is None or e < best[0]: best = (e, a, b)
        return best[1], best[2]

    def reach(src):                    # cheapest way to every cell from one
        D = np.full((ny, nx), np.inf); P = np.full((ny, nx), -1, np.int64); h = [(0, src)]; D[src[1], src[0]] = 0
        while h:
            c, (a, b) = heapq.heappop(h)
            if c > D[b, a]: continue
            for da, db, l in ((1, 0, 1), (-1, 0, 1), (0, 1, 1), (0, -1, 1), (1, 1, 1.414), (1, -1, 1.414), (-1, 1, 1.414), (-1, -1, 1.414)):
                e, f = a + da, b + db
                if 0 <= e < nx and 0 <= f < ny and wet[f, e] and wet[b, e] and wet[f, a]:
                    n = c + l * cost[f, e]
                    if n < D[f, e]: D[f, e] = n; P[f, e] = b * nx + a; heapq.heappush(h, (n, (e, f)))
        return D, P

    ports = [(n, *xy(a, b), k) for n, a, b, k in PORTS[region]]; cells = [cell(p[1:3]) for p in ports]; ways = []
    ends = {}
    for to, side in EDGES[region].items():
        col = 0 if side == "west" else nx - 1; rows = [b for b in range(ny) if wet[b, col]]; ends[to] = (col, max(rows, key=lambda b: min(far[b, col], 900 + .01 * b)))
    for k, c in enumerate(cells):
        D, P = reach(c)
        for name, t in [(ports[m][0], cells[m]) for m in range(k + 1, len(ports))] + list(ends.items()):
            if not np.isfinite(D[t[1], t[0]]): print("NO WAY", region, ports[k][0], name); continue
            v = t[1] * nx + t[0]; l = []
            while v >= 0: l.append((gx[v // nx, v % nx], gy[v // nx, v % nx])); v = P[v // nx, v % nx]
            l = LineString(l[::-1])
            for tol in (60, 30, 15, 8, 3, 0):
                q = l.simplify(tol)
                if sea.buffer(.5).contains(q): break
            ways.append([ports[k][0], name, [round(v) for p in q.coords for v in p]])
    beaches = []
    for n, a, b in BEACHES[region]:
        p = nearest_points(coast, Point(xy(a, b)))[0]; best = max(range(72), key=lambda q: min(shapely.distance(coast, Point(p.x + r * math.cos(q * math.pi / 36), p.y + r * math.sin(q * math.pi / 36))) - 1e6 * (not sea.contains(Point(p.x + r * math.cos(q * math.pi / 36), p.y + r * math.sin(q * math.pi / 36)))) - r for r in (30, 90, 200, 420)))
        beaches.append([n, round(p.x), round(p.y), round(math.cos(best * math.pi / 36), 3), round(math.sin(best * math.pi / 36), 3)])
        print(region, beaches[-1], "off", round(math.dist((p.x, p.y), xy(a, b))))
    out = [[n, round(gx[c[1], c[0]]), round(gy[c[1], c[0]]), k] for (n, x, y, k), c in zip(ports, cells)]
    for (n, x, y, k), c in zip(ports, cells): print(region, n, round(x), round(y), "boat stops", round(math.hypot(gx[c[1], c[0]] - x, gy[c[1], c[0]] - y)), "m away")
    print(region, len(ways), "ways", [(w[0], w[1], round(LineString(list(zip(w[2][::2], w[2][1::2]))).length)) for w in ways]); res[region] = dict(ports=out, ways=ways, beaches=beaches)
with open("js/ports.js", "w") as f:
    f.write("/* Made by tools/build_ports.py: ports [name, x, y, berths], ways over the sea between them and to the next region, beaches [name, x, y, direction of the sea]. */\n(function (root) {\nconst PORTS = " + json.dumps(res, separators=(",", ":"), ensure_ascii=False) + ";\nif (typeof module !== 'undefined' && module.exports) module.exports = PORTS; else root.ZPorts = PORTS;\n})(typeof self !== 'undefined' ? self : this);\n")
