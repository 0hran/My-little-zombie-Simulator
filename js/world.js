/* The map of one region for the simulation: decodes its file in data/, and answers "where am I, which way do I go".
   - Walking: a graph of street nodes, cut into districts. A route is a table per district (from anywhere to the
     district) plus a table per destination inside its own district, made when first needed.
   - Driving: links between junctions, each with a length, lanes and a flow.
   - Stage: the one square of about a kilometre that is simulated in detail and shown in 3D, with a 2 m grid of
     walkable ground. It can be moved anywhere. */
(function (root) {
'use strict';
const PLACES = typeof module !== 'undefined' && module.exports ? require('./places.js') : root.ZPlaces;
const GATE = -2, NONE = Object.freeze([]), HALF = 500, SNAP = 24;
/* by road class: width in metres, lanes each way, cars per hour and lane, km/h, extra walking cost */
const ROAD = [[22, 3, 1800, 80, 1], [16, 2, 1700, 65, 1], [14, 2, 800, 42, 1.25], [11, 1, 850, 38, 1.2], [9, 1, 700, 34, 1], [7, 1, 550, 28, 1], [7, 1, 500, 26, 1], [6, 1, 350, 16, 1], [4, 1, 200, 12, 1], [6], [2.6], [2.6], [8]];
const KIND = ['home', 'home?', 'hotel', 'other'];
const undelta = a => { let v = 0; return a.map(x => v += x); };

class World {
  constructor(raw) {
    const d = this.d = this.decode(raw);
    [this.x0, this.y0, this.x1, this.y1] = d.zone;
    this.NX = Math.ceil((this.x1 - this.x0) / SNAP) + 1; this.NY = Math.ceil((this.y1 - this.y0) / SNAP) + 1;
    const place = this.place = PLACES[raw.region || 'nice'];
    this.relief(raw.relief); this.streets(raw); this.districts(); this.roads(raw); this.doorsteps(); this.crossings(raw);
    this.tables = new Map(); this.locals = new Map(); this.carTables = new Map(); this.full = new Set();
    this.hills = this.R ? this.hilltops() : [];
    if (this.R) for (const t of [...d.rail, ...d.tram]) if (t.z) { const n = t.z.length, g = t.z.map((_, i) => this.alt(t.p[2 * i], t.p[2 * i + 1])); this.level(g, t.z, t.z.map((_, i) => i && i < n - 1 ? [i, i - 1, i + 1] : [i])); }
    this.SQ = 192; this.SQN = 192 * 200; this.setStage(0, 40);
    this.areas = place.areas.length ? place.areas : (raw.communes || []).map(c => c.slice(0, 3)); this.named = place.named || this.areas; this.boats = raw.boats || [];
    this.starts = place.starts.map(([id, label, x, y, at]) => {      // where an outbreak can begin: a point, a station or the middle of a commune
      if (typeof x === 'number') return { id, label, x, y, at }; const [k, name] = x.split(':'), l = k === 'station' ? d.stations.map(s => [s.name, s.x, s.y]) : this.areas, q = l.find(q => q[0] === name) || [name, 0, 0]; return { id, label, x: q[1], y: q[2], at: k === 'station' ? `at the station ${name}` : `in ${name}` };
    });
    if (this.setTowns) this.setTowns(); if (this.setLines) this.setLines(); if (this.setSea) this.setSea(); if (this.setCare) this.setCare();
  }
  decode(raw) {
    const abs = (r, ox = 0, oy = 0) => { const a = new Array(r.length); let x = ox, y = oy; for (let i = 0; i < r.length; i += 2) { a[i] = (x += r[i]) / 10; a[i + 1] = (y += r[i + 1]) / 10; } return a; };
    let px = 0, py = 0, door = 0;
    const buildings = raw.buildings.map(b => {
      const p = [abs(b[0], px, py)]; px += b[0][0]; py += b[0][1]; door += b[7];
      for (const h of b[13] || []) p.push(abs(h, px, py));
      const o = { p, h: b[1] / 10, f: b[2], k: KIND[b[3]], z: 1, d: [door, 0, 0] };
      if (b[4]) { o.u = b[4]; o.uf = b[5]; o.rf = b[6]; }
      const a = b[9] >= 0 ? `${b[8]} ${raw.streets[b[9]]}`.trim() : ''; if (b[10] || a) o.n = b[10] || a; if (b[10] && a) o.a = a;
      if (b[11]) o.s = b[11]; if (b[12]) o.food = b[12];
      return o;
    });
    const layers = {}; for (const k in raw.layers) layers[k] = raw.layers[k].map(p => p.map(r => abs(r)));
    const tx = undelta(raw.trees[0]), ty = undelta(raw.trees[1]), palm = new Set(raw.trees[2]), area = abs(raw.area);
    const X = area.filter((_, i) => !(i % 2)), Y = area.filter((_, i) => i % 2);
    const track = q => { const over = new Set(q[2]); return q[0].map((r, i) => ({ p: abs(r), z: q[1][i] ? q[1][i].map(v => v / 10) : null, over: over.has(i), under: false })).concat(q[3].map(r => ({ p: abs(r), z: null, over: false, under: true }))); };
    return { origin: raw.origin, buildings, layers, area, zone: [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)], window: raw.view, rail: track(raw.rail), tram: track(raw.tram),
      trees: tx.map((x, i) => [x / 10, ty[i] / 10, palm.has(i) ? 1 : 0]), artworks: raw.artworks.map(a => [a[0] / 10, a[1] / 10, a[2]]), gates: raw.gates, spots: raw.spots, schools: raw.schools,
      stations: raw.stations.map(s => ({ name: s[0], x: s[1] / 10, y: s[2] / 10 })), stops: raw.stops, lines: raw.lines, towns: raw.towns };
  }

  /* ---------------- relief ---------------- */
  relief(r) {                         // ground heights in metres on a grid; each square is two flat triangles, so the 3D ground and `alt` agree
    if (!r) { this.R = null; return; }
    let v = 0; const z = Float32Array.from(r[5], q => (v += q) / 2); this.R = { x0: r[0], y0: r[1], s: r[2], nx: r[3], ny: r[4], z };
  }
  alt(x, y) {
    const R = this.R; if (!R) return 0;
    const a = Math.min(R.nx - 1.001, Math.max(0, (x - R.x0) / R.s)), b = Math.min(R.ny - 1.001, Math.max(0, (y - R.y0) / R.s)), i = a | 0, j = b | 0, u = a - i, v = b - j, k = j * R.nx + i, z = R.z;
    return u >= v ? z[k] + (z[k + 1] - z[k]) * u + (z[k + R.nx + 1] - z[k + 1]) * v : z[k] + (z[k + R.nx + 1] - z[k + R.nx]) * u + (z[k + R.nx] - z[k]) * v;
  }
  /* The map gives bridges and tunnels a height above flat ground. Here decks run evenly from bank to bank across a valley, and
     tunnels evenly through a hill: `free` points move to the average of their neighbours, bridges never below and tunnels never above their first height. */
  level(ground, z, links) {
    const e = Float64Array.from(z, (v, i) => ground[i] + v), lim = e.slice(), free = links.filter(l => z[l[0]] !== 0 && l.length > 2);
    for (let t = 0; t < 400; t++) for (const l of free) {
      const i = l[0]; let s = 0; for (let k = 1; k < l.length; k++) s += e[l[k]]; const q = e[i] + 1.7 * (s / (l.length - 1) - e[i]); e[i] = z[i] > 0 ? Math.max(lim[i], q) : Math.min(lim[i], q);
    }
    for (const l of free) z[l[0]] = e[l[0]] - ground[l[0]];
  }
  /* How much slower than on the flat someone walks on a slope (rise over run): Tobler's hiking function. */
  pace(g) { g = g > .35 ? .35 : g < -.35 ? -.35 : g; return Math.exp(-3.5 * (Math.abs(g + .05) - .05)); }
  /* Hilltops: at least 60 m above the lowest ground within 1 km, the highest corner within 250 m or more, with houses near. */
  hilltops() {
    const S = 250, top = new Map(), low = new Map(), out = [];
    for (let v = 0; v < this.n; v++) { if (this.off[v + 1] === this.off[v] || this.nz[v]) continue; const k = Math.floor((this.ny[v] - this.y0) / S) * 1000 + Math.floor((this.nx[v] - this.x0) / S), h = this.high[v]; if (!low.has(k) || h < low.get(k)) low.set(k, h); if (this.doors[v].length && (!top.has(k) || h > this.high[top.get(k)])) top.set(k, v); }
    for (const [k, v] of top) {
      let lo = Infinity, best = true; const h = this.high[v];
      for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const q = k + j * 1000 + i; if (low.has(q)) lo = Math.min(lo, low.get(q)); if (Math.max(Math.abs(i), Math.abs(j)) < 2 && top.has(q) && (this.high[top.get(q)] > h || (this.high[top.get(q)] === h && q > k))) best = false; }
      if (best && h - lo >= 60) out.push(v);
    }
    return out;
  }

  /* ---------------- walking graph ---------------- */
  streets(raw) {
    const nx = undelta(raw.nodes[0]), ny = undelta(raw.nodes[1]), n = this.n = nx.length;
    this.nx = Float32Array.from(nx, v => v / 10); this.ny = Float32Array.from(ny, v => v / 10);
    const A = this.ea = Int32Array.from(undelta(raw.edges[0])), m = A.length, B = this.eb = Int32Array.from(raw.edges[1], (v, k) => v + A[k]), C = this.ec = Uint8Array.from(raw.edges[2]);
    this.eway = new Uint8Array(m); for (const k of raw.edges[3]) this.eway[k] = 1; for (const k of raw.edges[4]) this.eway[k] = 2;
    // height above the ground in metres: bridges and their ramps, -5 in tunnels; what each piece of street is
    this.nz = new Float32Array(n); undelta(raw.heights[0]).forEach((v, k) => { this.nz[v] = raw.heights[1][k] / 10; });
    this.el = new Int8Array(m); for (const k of raw.edges[5]) this.el[k] = 1; for (const k of raw.edges[6]) this.el[k] = -1;
    const flat = this.flatZ = this.nz.slice(), ground = Float32Array.from(this.nx, (x, i) => this.alt(x, this.ny[i])), nb = new Map();
    if (this.R) { for (let k = 0; k < m; k++) if (C[k] !== 12) for (const [a, b] of [[A[k], B[k]], [B[k], A[k]]]) if (flat[a]) { const l = nb.get(a); l ? l.push(b) : nb.set(a, [a, b]); } this.level(ground, this.nz, [...nb.values()]); }
    this.high = Float32Array.from(ground, (h, i) => h + this.nz[i]);              // height above the sea of every corner, decks and tunnels included
    const deg = new Int32Array(n + 1), foot = c => c > 1 && c <= 12;
    for (let k = 0; k < m; k++) if (foot(C[k])) { deg[A[k] + 1]++; deg[B[k] + 1]++; }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    this.off = deg.slice(); const at = deg.slice(), M = deg[n];
    this.to = new Int32Array(M); this.cost = new Uint16Array(M); this.width = new Float32Array(n).fill(2);
    for (let k = 0; k < m; k++) {
      const a = A[k], b = B[k], c = C[k]; if (!foot(c)) continue;
      const w = ROAD[c][0], L = Math.hypot(this.nx[a] - this.nx[b], this.ny[a] - this.ny[b]), g = (this.high[b] - this.high[a]) / (L || 1), q = g => Math.max(1, Math.min(500, Math.round(10 * L * (ROAD[c][4] || 1) / this.pace(g))));
      this.to[at[a]] = b; this.cost[at[a]++] = q(-g); this.to[at[b]] = a; this.cost[at[b]++] = q(g);      // ways are searched backwards from the goal: the cost of coming the other way
      this.width[a] = Math.max(this.width[a], w); this.width[b] = Math.max(this.width[b], w);
    }
    this.isGate = new Uint8Array(n); this.exits = [];
    for (const g of this.d.gates) if (this.off[g + 1] > this.off[g]) { this.isGate[g] = 1; this.exits.push(g); }
    this.bucket = new Map();                                              // nodes by 48 m square, for places outside the stage
    for (let i = 0; i < n; i++) if (this.off[i + 1] > this.off[i]) { const k = this.key(this.nx[i], this.ny[i]); const l = this.bucket.get(k); l ? l.push(i) : this.bucket.set(k, [i]); }
  }
  key(x, y) { return Math.floor((y - this.y0) / 48) * 4096 + Math.floor((x - this.x0) / 48); }
  nodeAt(x, y) {
    const c = this.cellAt(x, y);
    if (c >= 0 && this.near[c] >= 0) return this.near[c];
    let best = -1, bd = Infinity; const i0 = Math.floor((x - this.x0) / 48), j0 = Math.floor((y - this.y0) / 48);
    for (let r = 0; r < 300 && (best < 0 || r * 48 - 48 < Math.sqrt(bd)); r++) for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i += Math.abs(j - j0) === r || !r ? 1 : 2 * r) {
      const l = this.bucket.get(j * 4096 + i); if (!l || i < 0) continue;
      for (const v of l) { const q = (this.nx[v] - x) ** 2 + (this.ny[v] - y) ** 2; if (q < bd) { bd = q; best = v; } }
    }
    return best;
  }
  districts() {                       // connected pieces of about 600 m
    const n = this.n, Z = this.zone = new Int32Array(n).fill(-1), S = 600, sq = i => Math.floor((this.ny[i] - this.y0) / S) * 100 + Math.floor((this.nx[i] - this.x0) / S);
    let groups = [];
    for (let s = 0; s < n; s++) {
      if (Z[s] >= 0 || this.off[s + 1] === this.off[s]) continue;
      const z = groups.length, q = [s], k = sq(s); Z[s] = z;
      for (let h = 0; h < q.length; h++) for (let e = this.off[q[h]]; e < this.off[q[h] + 1]; e++) { const w = this.to[e]; if (Z[w] < 0 && sq(w) === k) { Z[w] = z; q.push(w); } }
      groups.push(q);
    }
    const order = groups.map((_, z) => z).sort((a, b) => groups[a].length - groups[b].length);
    for (const z of order) {                                              // small leftovers join a neighbour
      if (groups[z].length >= 60) continue;
      let to = -1; for (const v of groups[z]) for (let e = this.off[v]; e < this.off[v + 1]; e++) { const w = Z[this.to[e]]; if (w !== z && (to < 0 || groups[w].length > groups[to].length)) to = w; }
      if (to < 0) continue;
      for (const v of groups[z]) { Z[v] = to; groups[to].push(v); } groups[z] = [];
    }
    const id = new Int32Array(groups.length).fill(-1); this.zoneNodes = [];
    groups.forEach((g, z) => { if (g.length) { id[z] = this.zoneNodes.length; this.zoneNodes.push(g); } });
    this.li = new Int32Array(n);
    for (let i = 0; i < n; i++) if (Z[i] >= 0) Z[i] = id[Z[i]];
    this.zoneNodes.forEach(g => g.forEach((v, k) => { this.li[v] = k; }));
    this.mid = this.zoneNodes.map(g => [g.reduce((s, v) => s + this.nx[v], 0) / g.length, g.reduce((s, v) => s + this.ny[v], 0) / g.length]);
    this.around = this.mid.map(([x, y]) => this.mid.map((m, z) => [Math.hypot(m[0] - x, m[1] - y), z]).sort((a, b) => a[0] - b[0]).slice(0, 9).map(q => q[1]));
    this.dist = new Int32Array(n); this.dstamp = new Int32Array(n); this.stamp = 0; this.chain = new Int32Array(n); this.heads = new Int32Array(512).fill(-1);
  }
  /* Quickest ways on foot to a set of nodes, slopes counted, as the number of the edge to take from each node; Dial's algorithm in decimetres. */
  spread(sources, limit, table, local) {
    const { off, to, cost, dist, dstamp, chain, heads, zone, li, shutE } = this, st = ++this.stamp, T = this.home0 ? this.town : null, z = local ? zone[sources[0]] : -1;
    let left = 0;
    const put = (v, d) => { const b = d & 511; chain[v] = heads[b]; heads[b] = v; left++; };
    for (const s of sources) { dist[s] = 0; dstamp[s] = st; put(s, 0); }
    for (let d = 0; left && d <= limit; d++) {
      const b = d & 511; let v = heads[b]; heads[b] = -1;
      while (v >= 0) {
        const nxt = chain[v]; left--;
        if (dist[v] === d) for (let e = off[v]; e < off[v + 1]; e++) {
          const w = to[e]; if ((local && zone[w] !== z) || (shutE && shutE[e]) || (T && T[w])) continue;
          const q = d + cost[e];
          if (dstamp[w] === st && dist[w] <= q) continue;
          const again = dstamp[w] === st;                                 // the entry queued with a longer distance has to go
          if (again) { const o = dist[w] & 511; let c = heads[o]; if (c === w) heads[o] = chain[w]; else { while (c >= 0 && chain[c] !== w) c = chain[c]; if (c >= 0) chain[c] = chain[w]; } left--; }
          dist[w] = q; dstamp[w] = st; put(w, q);
          let k = off[w]; while (to[k] !== v) k++;
          table[local ? li[w] : w] = k - off[w];
        }
        v = nxt;
      }
    }
    if (left) heads.fill(-1);
    return table;
  }
  /* Ways towards a district, worked out only as far as needed. all = 0: from up to 2.6 km around; 1: from everywhere; 2: also through the towns around Nice.
     On the way to a place in Nice nobody makes a detour through another town if there is a way without. The first two agree with each other, so the way does not depend on who asked before. */
  far(z, all = 0) {
    const nice = z !== GATE && !!this.town && this.town[this.zoneNodes[z][0]] === 0; if (z === GATE || (all && !nice)) all = 2;
    const key = nice && all === 2 ? -10 - z : z; let t = this.tables.get(key);
    if (!t || (all && !this.full.has(key))) {
      t = new Uint8Array(this.n).fill(255); this.home0 = nice && all < 2;
      this.spread(z === GATE ? this.exits : this.zoneNodes[z], all ? 1e9 : 26000, t);
      this.home0 = false; if (all) this.full.add(key); this.tables.set(key, t);
    }
    return t;
  }
  local(dest) {
    let t = this.locals.get(dest);
    if (!t) { t = this.spread([dest], 1e9, new Uint8Array(this.zoneNodes[this.zone[dest]].length).fill(255), true); this.locals.set(dest, t); }
    return t;
  }
  /* the next node from v towards dest (GATE: the nearest way out on foot) */
  step(v, dest) {
    if (v === dest) return v;
    let k; const z = dest === GATE ? GATE : this.zone[dest];
    if (z !== GATE && this.zone[v] === z) k = this.local(dest)[this.li[v]];
    else { k = this.far(z)[v]; if (k === 255 && !(dest === GATE && this.isGate[v])) { k = this.far(z, 1)[v]; if (k === 255) k = this.far(z, 2)[v]; } }
    return k === 255 ? v : this.to[this.off[v] + k];
  }

  /* ---------------- driving: links between junctions ---------------- */
  roads() {
    const n = this.n, out = new Map(), add = (a, b, k) => { const l = out.get(a); l ? l.push([b, k]) : out.set(a, [[b, k]]); }, ways = new Uint8Array(n), nb = new Map();
    const link = (a, b) => { const l = nb.get(a); l ? l.add(b) : nb.set(a, new Set([b])); };
    for (let k = 0; k < this.ea.length; k++) {
      const c = this.ec[k]; if (c >= 8 && c < 20) continue;
      const a = this.ea[k], b = this.eb[k], w = this.eway[k];
      if (w !== 2) add(a, b, k); if (w !== 1) add(b, a, k);
      link(a, b); link(b, a); if (w) { ways[a]++; ways[b]++; }
    }
    const gate = new Uint8Array(n); for (const g of this.d.gates) gate[g] = 1;
    const cls = k => this.ec[k] % 20, joint = v => gate[v] || nb.get(v).size !== 2 || ways[v] === 1;
    const L = this.links = []; this.linkFrom = new Map(); this.linkTo = new Map(); this.linkOf = new Map();
    for (const [a, list] of out) if (joint(a)) for (let [b, k] of list) {
      const nodes = [a, b], c = cls(k); let len = Math.hypot(this.nx[a] - this.nx[b], this.ny[a] - this.ny[b]), prev = a, v = b, worst = c;
      while (!joint(v)) {
        const o = (out.get(v) || []).filter(q => q[0] !== prev); if (!o.length || nodes.length > 400) break;
        const w = o[0][0]; worst = Math.max(worst, cls(o[0][1])); len += Math.hypot(this.nx[w] - this.nx[v], this.ny[w] - this.ny[v]); nodes.push(w); prev = v; v = w;
      }
      const [, lanes, flow, kmh] = ROAD[c], id = L.length;
      L.push({ id, a, b: v, nodes, len: Math.max(4, len), lanes, flow: lanes * flow / 3600, speed: kmh / 3.6, cls: c, exit: gate[v] === 1 && c <= 5, x: this.nx[nodes[nodes.length >> 1]], y: this.ny[nodes[nodes.length >> 1]] });
      const f = this.linkFrom.get(a); f ? f.push(id) : this.linkFrom.set(a, [id]); const t = this.linkTo.get(v); t ? t.push(id) : this.linkTo.set(v, [id]);
      nodes.forEach((q, i) => { if (i === nodes.length - 1) return; const o = this.linkOf.get(q); o ? o.push(id) : this.linkOf.set(q, [id]); });
    }
    for (const l of L) l.back = (this.linkFrom.get(l.b) || NONE).find(k => L[k].b === l.a && Math.abs(L[k].len - l.len) < 3) ?? -1;      // the same road the other way
    // the nearest road for every place, and the district every link leads to
    const car = this.carNode = new Int32Array(n).fill(-1), q = [], big = L.length;
    for (const v of this.linkOf.keys()) if (L[this.linkOf.get(v)[0]].cls > 1 && this.off[v + 1] > this.off[v]) { car[v] = v; q.push(v); }
    for (let h = 0; h < q.length; h++) for (let e = this.off[q[h]]; e < this.off[q[h] + 1]; e++) { const w = this.to[e]; if (car[w] < 0) { car[w] = car[q[h]]; q.push(w); } }
    this.linkZone = Int32Array.from(L, l => l.cls > 1 && this.zone[l.b] >= 0 ? this.zone[l.b] : -1);
    this.cap = Float32Array.from(L, l => Math.max(3 * l.lanes, l.len * l.lanes / 7.5));           // cars that fit
    this.entries = L.filter(l => gate[l.a] && l.cls <= 5).map(l => l.id);
    this.hk = new Float64Array(big * 4 + 16); this.hv = new Int32Array(big * 4 + 16);
  }
  /* For every link: the next link towards the goal links (-1 at a goal, -2 if there is no way). `cost(l)` in seconds. */
  drive(goals, cost) {
    const L = this.links, T = new Int32Array(L.length).fill(-2), D = new Float64Array(L.length).fill(Infinity), hk = this.hk, hv = this.hv; let m = 0;
    const push = (k, v) => { if (m >= hk.length) return; let i = m++; while (i) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; };
    for (const g of goals) { D[g] = cost(L[g]); T[g] = -1; push(D[g], g); }
    while (m) {
      const k0 = hk[0], v = hv[0]; m--;
      if (m) { const k = hk[m], x = hv[m]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= m) break; if (c + 1 < m && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; } hk[i] = k; hv[i] = x; }
      if (k0 > D[v]) continue;
      const back = L[v];
      for (const u of this.linkTo.get(back.a) || NONE) {
        const l = L[u], uturn = l.a === back.b && this.linkFrom.get(back.a).length > 1; if (uturn || l.exit || (this.shutL && this.shutL.has(u))) continue;
        const d = k0 + cost(l); if (d < D[u]) { D[u] = d; T[u] = v; push(d, u); }
      }
    }
    return { next: T, time: D };
  }
  linksOver(a, b) { return (this.linkOf.get(a) || NONE).concat(this.linkOf.get(b) || NONE).filter(k => { const N = this.links[k].nodes, i = N.indexOf(a), j = N.indexOf(b); return i >= 0 && j >= 0 && Math.abs(i - j) === 1; }); }
  carTo(z) {                          // to a district, on a quiet day
    let t = this.carTables.get(z);
    if (!t) { if (!this.linksIn) { this.linksIn = new Map(); this.linkZone.forEach((q, l) => { const k = this.linksIn.get(q); k ? k.push(l) : this.linksIn.set(q, [l]); }); } const g = this.linksIn.get(z) || []; t = this.drive(g, l => l.len / l.speed + 4); this.carTables.set(z, t); }
    return t;
  }

  /* ---------------- buildings ---------------- */
  doorsteps() {
    this.doors = new Array(this.n).fill(NONE);
    this.d.buildings.forEach((b, i) => {
      const n = b.d[0], qx = this.nx[n], qy = this.ny[n], r = b.p[0]; let bx = r[0], by = r[1], bd = Infinity, sx = 0, sy = 0;
      for (let k = 0; k < r.length; k += 2) {
        const ax = r[k], ay = r[k + 1], cx = r[(k + 2) % r.length] - ax, cy = r[(k + 3) % r.length] - ay, u = Math.max(0, Math.min(1, ((qx - ax) * cx + (qy - ay) * cy) / (cx * cx + cy * cy || 1))), x = ax + cx * u, y = ay + cy * u, d = (x - qx) ** 2 + (y - qy) ** 2;
        sx += ax; sy += ay; if (d < bd) { bd = d; bx = x; by = y; }
      }
      const L = Math.sqrt(bd) || 1, s = Math.min(1.2, L) / L; b.d[1] = bx + (qx - bx) * s; b.d[2] = by + (qy - by) * s;
      b.x = 2 * sx / r.length; b.y = 2 * sy / r.length;
      if (this.doors[n] === NONE) this.doors[n] = [i]; else this.doors[n].push(i);
    });
  }
  crossings(raw) {                    // places where a street is narrow enough to block from wall to wall
    const [f, t, p, q] = raw.sites, from = undelta(f); this.sitesAt = new Map();
    this.sites = from.map((v, i) => {
      const m = v + t[i], dx = this.nx[m] - this.nx[v], dy = this.ny[m] - this.ny[v], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, x = (this.nx[v] + this.nx[m]) / 2, y = (this.ny[v] + this.ny[m]) / 2, a = p[i] / 10, b = q[i] / 10;
      for (const k of [v, m]) { const s = this.sitesAt.get(k); s ? s.push(i) : this.sitesAt.set(k, [i]); }
      return { x, y, ux, uy, from: v, to: m, ax: x - uy * a, ay: y + ux * a, bx: x + uy * b, by: y - ux * b, w: a + b };
    });
  }

  /* ---------------- the stage ---------------- */
  setStage(x, y) {
    const S = this.cell = 2, W = this.W = this.H = 2 * HALF / S, cx = Math.min(this.x1, Math.max(this.x0, x)), cy = Math.min(this.y1, Math.max(this.y0, y));
    const s = this.stage = { x: cx, y: cy, x0: cx - HALF, y0: cy - HALF, x1: cx + HALF, y1: cy + HALF }, F = this.free = new Uint8Array(W * W).fill(1);
    const fill = rings => {                                               // scan lines through cell centres
      let lo = Infinity, hi = -Infinity; for (const r of rings) for (let k = 1; k < r.length; k += 2) { if (r[k] < lo) lo = r[k]; if (r[k] > hi) hi = r[k]; }
      for (let j = Math.max(0, Math.ceil((lo - s.y0) / S - .5)); j < W && (j + .5) * S + s.y0 <= hi; j++) {
        const yy = (j + .5) * S + s.y0, X = [];
        for (const r of rings) for (let k = 0, n = r.length; k < n; k += 2) { const ay = r[k + 1], by = r[(k + 3) % n]; if ((ay <= yy) !== (by <= yy)) X.push(r[k] + (yy - ay) / (by - ay) * (r[(k + 2) % n] - r[k])); }
        X.sort((a, b) => a - b);
        for (let q = 0; q + 1 < X.length; q += 2) for (let i = Math.max(0, Math.ceil((X[q] - s.x0) / S - .5)); i < W && (i + .5) * S + s.x0 < X[q + 1]; i++) F[j * W + i] = 0;
      }
    };
    s.buildings = []; this.d.buildings.forEach((b, i) => { if (Math.abs(b.x - cx) < HALF + 40 && Math.abs(b.y - cy) < HALF + 40) { s.buildings.push(i); fill(b.p); } });
    for (const k of ['sea', 'water']) for (const p of this.d.layers[k]) fill(p);
    const V = []; for (let v = 0; v < this.n; v++) if (this.off[v + 1] > this.off[v] && this.nx[v] > s.x0 && this.nx[v] < s.x1 && this.ny[v] > s.y0 && this.ny[v] < s.y1) V.push(v);
    for (const v of V) for (let e = this.off[v]; e < this.off[v + 1]; e++) {   // streets under arcades and porches stay open
      const m = this.to[e], l = Math.ceil(Math.hypot(this.nx[m] - this.nx[v], this.ny[m] - this.ny[v]));
      for (let k = 0; k <= l; k++) { const c = this.cellAt(this.nx[v] + (this.nx[m] - this.nx[v]) * k / l, this.ny[v] + (this.ny[m] - this.ny[v]) * k / l); if (c >= 0) F[c] = 1; }
    }
    const near = this.near = new Int32Array(W * W).fill(-1), q = [];      // closest street node for every walkable cell
    for (const v of V) { const c = this.cellAt(this.nx[v], this.ny[v]); if (c >= 0 && near[c] < 0 && Math.abs(this.nz[v]) < 2.5) { near[c] = v; q.push(c); } }
    for (let h = 0; h < q.length; h++) { const c = q[h], i = c % W; for (const e of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) if (e >= 0 && e < near.length && near[e] < 0 && F[e]) { near[e] = near[c]; q.push(e); } }
    return s;
  }
  cellAt(x, y) { const s = this.stage; if (!s) return -1; const i = Math.floor((x - s.x0) / 2), j = Math.floor((y - s.y0) / 2); return i < 0 || j < 0 || i >= this.W || j >= this.H ? -1 : j * this.W + i; }
  open(x, y) { const c = this.cellAt(x, y); return c < 0 || this.free[c] === 1; }
  sees(x, y, u, v) {
    const n = Math.ceil(Math.hypot(u - x, v - y) / 1.8);
    for (let k = 1; k < n; k++) if (!this.open(x + (u - x) * k / n, y + (v - y) * k / n)) return false;
    return true;
  }
}
const api = { World, GATE, ROAD };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ZWorld = api;
})(typeof self !== 'undefined' ? self : this);
