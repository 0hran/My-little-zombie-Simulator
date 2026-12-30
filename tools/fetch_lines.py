"""Tram lines of Nice from OpenStreetMap (Overpass). Then run build_lines.py:
python3 tools/fetch_lines.py FOLDER && python3 tools/build_lines.py FOLDER"""
import json, subprocess, sys, time

Q = dict(
    trams='[out:json][timeout:60];relation["route"="tram"](43.64,7.17,43.76,7.33)->.r;.r out body;node(r.r);out body;way(r.r);out geom;')
for name, q in Q.items():
    for server in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter") * 8:   # often busy
        r = subprocess.run(["curl", "-sS", "-m", "60", "-A", "map-build", "--data-urlencode", "data@-", server], input=q.encode(), capture_output=True)
        try:
            n = len(json.loads(r.stdout)["elements"])
            assert n > 50
        except Exception:
            print(name, server, "no answer", (r.stderr or r.stdout)[:80]); time.sleep(4); continue
        open(f"{sys.argv[1]}/{name}.json", "wb").write(r.stdout); print(name, n); break
    else:
        sys.exit("no Overpass server answered")
