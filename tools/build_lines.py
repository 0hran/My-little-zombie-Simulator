"""Adds the tram and train lines to data/nice.json. Run after build_map.py and fetch_lines.py. Trams follow their OpenStreetMap routes;
trains follow the tracks already on the map, from station to station and out of the city.
Each line, per direction: name, kind (0 tram, 1 train), stops [name, metres along the line], track in decimetres (differences), under ground [from, to, ...] in metres."""
import heapq, json, math, os, sys
from collections import defaultdict

REGION = sys.argv[2] if len(sys.argv) > 2 else "nice"        # only Nice has trams
path = os.path.join(os.path.dirname(__file__), "..", "data", REGION + ".json")
d = json.load(open(path)); LON0, LAT0 = d["origin"]
KX, KY = 111320 * math.cos(math.radians(LAT0)), 111130          # as in build_map.py
xy = lambda p: ((p["lon"] - LON0) * KX, (p["lat"] - LAT0) * KY)
dist = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1])


def absolute(r):
    x = y = 0; out = []
    for i in range(0, len(r), 2):
        x += r[i]; y += r[i + 1]; out.append((x / 10, y / 10))
    return out


def along(line):
    s = [0]
    for a, b in zip(line, line[1:]):
        s.append(s[-1] + dist(a, b))
    return s


def project(line, S, p, after):          # metres along the line of the point nearest to p, not before `after`
    best = (1e9, 0)
    for k in range(len(line) - 1):
        if S[k + 1] < after:
            continue
        (ax, ay), (bx, by) = line[k], line[k + 1]; l = max(.01, S[k + 1] - S[k])
        u = min(1, max(0, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / l / l)); q = (ax + (bx - ax) * u, ay + (by - ay) * u)
        if S[k] + u * l >= after:
            best = min(best, (dist(p, q), S[k] + u * l))
    return best


def pack(name, kind, line, stops, under):
    S = along(line); out = []; after = 0
    for n, p in stops:
        off, s = project(line, S, p, after); after = s; out.append([n, round(s, 1)])
        if off > 60:
            print("  far from the track:", n, round(off))
    U = []
    for k, u in enumerate(under):
        if u:
            if U and U[-1] >= S[k] - 1: U[-1] = round(S[k + 1])
            else: U += [round(S[k]), round(S[k + 1])]
    dm = [round(v * 10) for p in line for v in p]
    print(name, round(S[-1]), "m,", len(out), "stops, under ground", U)
    return [name, kind, out, [v - (dm[i - 2] if i > 1 else 0) for i, v in enumerate(dm)], U]


lines = []
# ---- trams
E = json.load(open(f"{sys.argv[1]}/trams.json"))["elements"] if REGION == "nice" else []
N, W = ({e["id"]: e for e in E if e["type"] == t} for t in ("node", "way"))
for r in sorted((e for e in E if e["type"] == "relation"), key=lambda e: e["tags"]["ref"]):
    ways = [W[m["ref"]] for m in r["members"] if m["type"] == "way" and m["role"] == "" and m["ref"] in W]
    stops = [(N[m["ref"]]["tags"]["name"].split(" (")[0], xy(N[m["ref"]])) for m in r["members"] if m["role"].startswith("stop") and m["ref"] in N]
    P = [[xy(p) for p in w["geometry"]] for w in ways]; line, under = [], []
    for k, p in enumerate(P):
        if line:
            flip = dist(line[-1], p[-1]) < dist(line[-1], p[0])
        else:
            flip = len(P) > 1 and min(dist(p[0], q) for q in (P[1][0], P[1][-1])) < min(dist(p[-1], q) for q in (P[1][0], P[1][-1]))
        p = p[::-1] if flip else p
        if line and dist(line[-1], p[0]) > 5: print("  gap", round(dist(line[-1], p[0])), "m in", r["tags"]["name"])
        t = "tunnel" in ways[k]["tags"] and ways[k]["tags"]["tunnel"] != "no"
        if line: under += [t] * (len(p) - 1) if dist(line[-1], p[0]) < .1 else [t] * len(p)
        else: under += [t] * (len(p) - 1)
        line += p[1:] if line and dist(line[-1], p[0]) < .1 else p
    lines.append(pack(f"Tram {r['tags']['ref'].replace('L', '')}", 0, line, stops, under))

# ---- trains
G = defaultdict(dict); pos = {}
def key(p):
    k = (round(p[0] / 1.5), round(p[1] / 1.5)); pos.setdefault(k, p); return k
R = d["rail"]
for q, under in [(q, False) for q in R[0]] + [(q, True) for q in R[3]]:
    q = absolute(q)
    for a, b in zip(q, q[1:]):
        a, b = key(a), key(b)
        if a != b: G[a][b] = G[b][a] = (dist(pos[a], pos[b]), under)
ends = [k for k in G if len(G[k]) == 1]
for i, a in enumerate(ends):             # pieces that nearly touch
    for b in G:
        if b != a and b not in G[a] and dist(pos[a], pos[b]) < 25: G[a][b] = G[b][a] = (dist(pos[a], pos[b]) * 3, False)
def route(A, goal):                      # shortest way from the set A (node: metres) to a node that is a goal
    D, prev, H = dict(A), {}, [(v, k) for k, v in A.items()]; heapq.heapify(H)
    while H:
        c, k = heapq.heappop(H)
        if c > D[k]: continue
        if k in goal:
            out = [k]
            while k in prev: k = prev[k]; out.append(k)
            return out[::-1]
        for m, (l, u) in G[k].items():
            if prev.get(k) and l:        # no hairpins over the points
                (ax, ay), (bx, by), (cx, cy) = pos[prev[k]], pos[k], pos[m]
                if (bx - ax) * (cx - bx) + (by - ay) * (cy - by) < 0: continue
            if c + l < D.get(m, 1e9): D[m] = c + l; prev[m] = k; heapq.heappush(H, (c + l, m))
    return None
ST = {n: (x / 10, y / 10) for n, x, y in d["stations"]}
LINES = [("Coast train", ["west", "Saint-Laurent-du-Var", "Nice Saint-Augustin", "Nice-Ville", "Nice Riquier", "Villefranche-sur-Mer", "Beaulieu-sur-Mer", "east"]), ("Paillon train", ["Nice-Ville", "Nice Pont Michel", "L'Ariane - La Trinité", "La Trinité-Victor", "Drap - Cantaron", "Halte de Fontanil - Lycée de Drap", "north"]),
         ("Pine cone train", ["Nice - CP", "Gambetta", "Parc Impérial", "Saint-Philippe", "La Madeleine", "Crémat - Le P.A.L.", "Saint-Isidore", "Lingostière", "Bellet", "Colomars - La Manda", "La Bédoule", "Castagniers", "Saint-Martin du Var",
                             "Pont Charles Albert", "Baus Roux", "Plan-du-Var", "north"])]
LINES = dict(nice=LINES,
    cannes=[("Coast train", ["west", "Théoule-sur-Mer", "Mandelieu-la-Napoule", "Cannes-la-Bocca", "Cannes", "Golfe-Juan Vallauris", "Juan-les-Pins", "Antibes", "Biot", "Villeneuve-Loubet", "Cagnes-sur-Mer", "Le Cros-de-Cagnes", "east"]),
            ("Grasse train", ["Cannes", "Le Bosquet", "La Frayère", "Ranguin", "north"])],
    grasse=[("Grasse train", ["Grasse", "Mouans-Sartoux", "south"])],
    menton=[("Coast train", ["west", "Èze-sur-Mer", "Cap d'Ail", "Monaco - Monte Carlo", "Roquebrune-Cap-Martin", "Carnolès", "Menton", "Menton - Garavan", "east"]),
            ("Tende train", ["west", "Peillon Sainte-Thècle", "Peille", "L´Escarène", "Touët-de-l'Escarène", "Sospel", "north"])])[REGION]
print("stations", sorted(ST))
deg1 = [k for k in G if len(G[k]) == 1]
for name, via in LINES:
    stops = []
    names, legs, prev = [v for v in via if v in ST], [], None
    for n in names:
        near = {k: dist(pos[k], ST[n]) for k in G if dist(pos[k], ST[n]) < 260}
        best = min(near.values()); near = {k: v * 3 for k, v in near.items() if v < best + 12}
        if prev is not None:
            r = route({prev: 0}, near)
            if not r: print("  no track", name, n); break
            legs.append(r); prev = r[-1]
        else: prev = min(near, key=near.get)
        stops.append((n, pos[prev]))
    full = legs[0][:]
    for l in legs[1:]: full += l[1:]
    def out(k, side):                    # on to where the track leaves the map
        edge = {"west": lambda p: -p[0], "east": lambda p: p[0], "north": lambda p: p[1], "south": lambda p: -p[1]}[side]
        far = max(edge(pos[e]) for e in deg1); reach = set()
        D, H = {k: 0}, [(0, k)]
        while H:
            c, m = heapq.heappop(H)
            if c > D[m]: continue
            reach.add(m)
            for q, (l, u) in G[m].items():
                if c + l < D.get(q, 1e9): D[q] = c + l; heapq.heappush(H, (c + l, q))
        goal = max(reach, key=lambda m: edge(pos[m])); return route({k: 0}, {goal}) or [k]
    if via[0] == "west": full = out(full[0], "west")[::-1][:-1] + full
    if via[-1] in ("north", "east", "south"): full = full + out(full[-1], via[-1])[1:]
    L = [pos[k] for k in full]; U = [G[a][b][1] for a, b in zip(full, full[1:])]
    lines.append(pack(name, 1, L, stops, U)); lines.append(pack(name, 1, L[::-1], stops[::-1], U[::-1]))

d["lines"] = lines
with open(path, "w") as fh:              # one line per part, as build_map.py writes it
    fh.write("{\n" + ",\n".join(f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}" for k, v in d.items()) + "\n}\n")
print("file", round(os.path.getsize(path) / 1e6, 2), "MB")
