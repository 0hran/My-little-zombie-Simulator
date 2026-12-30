"""Adds the relief to data/nice.json: ground heights on a 40 m grid, in half metres.

Source: EU-DEM (25 m, European Union, Copernicus), read from the public Terrain Tiles on AWS
(https://registry.opendata.aws/terrain-tiles/), zoom 14, "terrarium" encoding. Run after build_map.py:
    python3 tools/build_relief.py <folder for the tiles> [region]
"""
import json, math, os, subprocess, sys
import numpy as np
from PIL import Image

path = os.path.join(os.path.dirname(__file__), "..", "data", (sys.argv[2] if len(sys.argv) > 2 else "nice") + ".json")
d = json.load(open(path))
LON0, LAT0 = d["origin"]                         # same origin and scale as build_map.py
KX, KY = 111320 * math.cos(math.radians(LAT0)), 111130
Z, STEP = 14, 40
ax = np.cumsum(d["area"][0::2]) / 10; ay = np.cumsum(d["area"][1::2]) / 10
tile = lambda x, y: (int(((x / KX + LON0 + 180) / 360) * 2 ** Z), int((1 - math.asinh(math.tan(math.radians(y / KY + LAT0))) / math.pi) / 2 * 2 ** Z))
(X0, Y1), (X1, Y0) = tile(min(ax) - 300, min(ay) - 300), tile(max(ax) + 300, max(ay) + 300)
folder = sys.argv[1]
M = np.zeros(((Y1 - Y0 + 1) * 256, (X1 - X0 + 1) * 256))
for x in range(X0, X1 + 1):
    for y in range(Y0, Y1 + 1):
        f = f"{folder}/{x}_{y}.png"
        if not os.path.exists(f):
            subprocess.run(["curl", "-sSf", "--retry", "8", "--retry-all-errors", "-o", f, f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png"], check=True)
        a = np.asarray(Image.open(f).convert("RGB")).astype(float)
        M[(y - Y0) * 256:(y - Y0 + 1) * 256, (x - X0) * 256:(x - X0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
k = np.exp(-.5 * (np.arange(-6, 7) / 2.2) ** 2); k /= k.sum()       # about 15 m: takes out the noise of single houses
M = np.maximum(M, 0)
for side in (0, 1):
    M = np.apply_along_axis(lambda r: np.convolve(np.pad(r, 6, mode="edge"), k, "valid"), side, M)

x0, y0 = (math.floor(min(v) / STEP) * STEP - 2 * STEP for v in (ax, ay))
nx, ny = (math.ceil(max(v) / STEP) + 3 - a // STEP for v, a in ((ax, x0), (ay, y0)))
gx, gy = np.meshgrid(x0 + STEP * np.arange(nx), y0 + STEP * np.arange(ny))
n = 2 ** Z * 256
px = (gx / KX + LON0 + 180) / 360 * n - X0 * 256 - .5
py = (1 - np.arcsinh(np.tan(np.radians(gy / KY + LAT0))) / math.pi) / 2 * n - Y0 * 256 - .5
i, j = px.astype(int), py.astype(int); u, v = px - i, py - j
assert i.min() >= 0 and j.min() >= 0 and i.max() < M.shape[1] - 1 and j.max() < M.shape[0] - 1
H = (M[j, i] * (1 - u) + M[j, i + 1] * u) * (1 - v) + (M[j + 1, i] * (1 - u) + M[j + 1, i + 1] * u) * v
q = np.rint(H * 2).astype(int).ravel()
d["relief"] = [int(x0), int(y0), STEP, int(nx), int(ny), np.diff(q, prepend=0).tolist()]
with open(path, "w") as fh:                          # one line per part, as build_map.py writes it
    fh.write("{\n" + ",\n".join(f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}" for k, v in d.items()) + "\n}\n")
print(f"{nx} x {ny} points, highest {H.max():.0f} m, file {os.path.getsize(path) / 1e6:.2f} MB")
