/* 2D map of the whole city. The streets and buildings are painted once per view and reused; people, cars and
   infected buildings are drawn on top. */
'use strict';
let AREAS = [];                        // names on the map: quarters or communes of the region shown, see js/places.js
class Map2D {
  constructor(canvas, world, onPick) {
    AREAS = world.areas; this.c = canvas; this.g = canvas.getContext('2d'); this.w = world; this.d = world.d; this.user = false; this.touched = 0;
    const ring = (p, r) => { for (let i = 0; i < r.length; i += 2) i ? p.lineTo(r[i], r[i + 1]) : p.moveTo(r[0], r[1]); p.closePath(); };
    const path = polys => { const p = new Path2D(); for (const poly of polys) for (const r of poly) ring(p, r); return p; };
    this.look = [['green', '#2b3a35'], ['beach', '#5a4a4c'], ['paved', '#54455a'], ['sea', '#173a56'], ['water', '#245a78'], ['massena', '#79647a']].map(([k, c]) => [path(this.d.layers[k]), c]);
    this.edge = new Path2D(); ring(this.edge, this.d.area);
    const line = l => { const p = new Path2D(); for (const { p: r } of l) for (let i = 0; i < r.length; i += 2) i ? p.lineTo(r[i], r[i + 1]) : p.moveTo(r[0], r[1]); return p; };
    this.tramways = world.lines.filter(l => !l.kind).map(l => { const p = new Path2D(); for (let i = 0; i < l.P.length; i += 3) i ? p.lineTo(l.P[i], l.P[i + 1]) : p.moveTo(l.P[i], l.P[i + 1]); return p; });
    this.rail = line(this.d.rail.filter(r => !r.under)); this.under = [[line(this.d.rail.filter(r => r.under)), 1.5]];
    const w = world, big = new Path2D(), mid = new Path2D(), small = new Path2D(), foot = new Path2D(), over = [new Path2D(), new Path2D(), new Path2D()], below = new Path2D();
    for (let k = 0; k < w.ea.length; k++) { const c = w.ec[k] % 20; if (w.ec[k] === 12) continue; const p = w.el[k] < 0 ? below : w.el[k] > 0 && c < 9 ? over[c <= 3 ? 0 : 1] : w.el[k] > 0 ? over[2] : c <= 3 ? big : c <= 5 ? mid : c <= 8 ? small : foot, a = w.ea[k], b = w.eb[k]; p.moveTo(w.nx[a], w.ny[a]); p.lineTo(w.nx[b], w.ny[b]); }
    this.lines = [[foot, 2, '#4a3d50', .8], [small, 6, '#54465c', .12], [mid, 9, '#5f5068', 0], [big, 14, '#75647e', 0]];
    this.under.push([below, 3]); this.over = [[over[2], 2.5, '#8a7a90', .5], [over[1], 9, '#8a7894', 0], [over[0], 14, '#a08cab', 0]];
    this.tiles = new Map();                                               // buildings in 500 m blocks
    this.d.buildings.forEach((b, i) => { const k = Math.floor(b.x / 500) + ',' + Math.floor(b.y / 500); let t = this.tiles.get(k); if (!t) this.tiles.set(k, t = { x: Math.floor(b.x / 500) * 500, y: Math.floor(b.y / 500) * 500, p: new Path2D() }); for (const r of b.p) ring(t.p, r); });
    this.shape = b => { const p = new Path2D(); for (const r of this.d.buildings[b].p) ring(p, r); return p; };
    this.gone = []; this.jam = world.links.map(() => null); this.base = document.createElement('canvas'); this.grey = document.createElement('canvas'); this.dots = document.createElement('canvas');
    let drag = null, pinch = 0; const pts = new Map();
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); drag = { x: e.clientX, y: e.clientY, moved: 0 }; pinch = 0; });
    canvas.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      const o = pts.get(e.pointerId); pts.set(e.pointerId, e);
      if (pts.size === 2) { const [a, b] = [...pts.values()], l = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) this.zoom(l / pinch, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2); pinch = l; drag.moved = 99; return; }
      const dx = e.clientX - o.clientX, dy = e.clientY - o.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 4) { this.cx -= dx / this.k; this.cy += dy / this.k; this.user = true; this.touched = performance.now(); }
    });
    const up = e => { if (pts.delete(e.pointerId) && e.type === 'pointerup' && drag.moved <= 4) { const [x, y] = this.world(e.clientX, e.clientY); onPick(x, y, this.k > .5 ? this.at(x, y) : -1); } pinch = 0; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * .0015), e.clientX, e.clientY); }, { passive: false });
  }
  static area(x, y) { let n = '', bd = Infinity; for (const [t, a, b] of AREAS) { const d = (a - x) ** 2 + (b - y) ** 2; if (d < bd) { bd = d; n = t; } } return n; }
  towns(open) {                       // everything but Nice and the towns that were added, in squares of 100 m
    const p = new Path2D(), w = this.w, on = new Set(), off = new Set(), at = (a, b) => a * 10000 + b; for (let v = 0; v < w.n; v++) (open[w.town[v]] ? on : off).add(at(Math.floor(w.nx[v] / 100), Math.floor(w.ny[v] / 100)));
    const done = new Set(on); for (const k of on) for (const d of [-10001, -10000, -9999, -1, 1, 9999, 10000, 10001]) if (!off.has(k + d)) done.add(k + d);
    const [x0, y0, x1, y1] = this.d.zone; for (let a = Math.floor(x0 / 100); a <= x1 / 100; a++) {
      let from = null, low = Infinity; for (let b = Math.floor(y0 / 100); b <= y1 / 100; b++) if (done.has(at(a, b))) { low = b; break; }      // south of it lies the sea, unless another town does
      for (let b = Math.floor(y0 / 100); b <= y1 / 100 + 1; b++) { const k = at(a, b), dark = b <= y1 / 100 && !done.has(k) && (b > low || low === Infinity || off.has(k)); if (dark && from === null) from = b; else if (!dark && from !== null) { p.rect(a * 100, from * 100, 100, (b - from) * 100); from = null; } }
    }
    return p;
  }
  ground(z) { const p = new Path2D(), w = this.w, done = new Set(); for (const v of w.zoneNodes[z]) { const a = Math.floor(w.nx[v] / 60), b = Math.floor(w.ny[v] / 60), k = a * 10000 + b; if (!done.has(k)) { done.add(k); p.rect(a * 60, b * 60, 60, 60); } } return p; }
  fit() { this.whole = this.region && !this.user && !this.whole; this.user = false; }      // Nice, then the whole region
  show(x, y, k) { this.cx = x; this.cy = y; this.k = k; this.user = true; this.touched = performance.now(); }
  zoom(f, ex, ey) { const [x, y] = this.world(ex, ey); const k = Math.min(12, Math.max(.012, this.k * f)); f = k / this.k; this.k = k; this.cx = x + (this.cx - x) / f; this.cy = y + (this.cy - y) / f; this.user = true; this.touched = performance.now(); }
  world(ex, ey) { const b = this.c.getBoundingClientRect(); return [this.cx + (ex - b.left - b.width / 2) / this.k, this.cy - (ey - b.top - b.height / 2) / this.k]; }
  at(x, y) {
    return this.d.buildings.findIndex(b => { if (Math.abs(b.x - x) > 200 || Math.abs(b.y - y) > 200) return false; let odd = false; for (const r of b.p) for (let k = 0, n = r.length; k < n; k += 2) { const ay = r[k + 1], by = r[(k + 3) % n]; if ((ay > y) !== (by > y) && x < r[k] + (y - ay) / (by - ay) * (r[(k + 2) % n] - r[k])) odd = !odd; } return odd; });
  }
  hills() {                            // the relief as light and shade, lit from the north-west, higher ground paler
    const R = this.w.R, c = document.createElement('canvas'), n = c.width = R.nx, m = c.height = R.ny, g = c.getContext('2d'), I = g.createImageData(n, m), D = I.data, z = R.z;
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
      const at = (a, b) => z[Math.min(m - 1, Math.max(0, b)) * n + Math.min(n - 1, Math.max(0, a))], dx = (at(i + 1, j) - at(i - 1, j)) / (2 * R.s), dy = (at(i, j + 1) - at(i, j - 1)) / (2 * R.s), s = (dx - dy) * 1.5 / Math.hypot(1, dx * 1.5, dy * 1.5), o = ((m - 1 - j) * n + i) * 4, h = Math.min(1, at(i, j) / 450), v = s * .62 + h * .16;
      if (v > 0) { D[o] = 255; D[o + 1] = 226; D[o + 2] = 206; } else { D[o] = 8; D[o + 1] = 4; D[o + 2] = 14; } D[o + 3] = Math.min(190, Math.abs(v) * 330);
    }
    g.putImageData(I, 0, 0); return c;
  }
  paint(W, H, k, tx, ty, pr) {         // everything that does not move
    const c = this.base, g = c.getContext('2d'); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    this.at0 = { k, tx, ty, W, H };
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#120d16'; g.fillRect(0, 0, W, H); g.setTransform(k, 0, 0, -k, tx, ty);
    g.fillStyle = '#33283a'; g.fill(this.edge); for (const [p, q] of this.look) { g.fillStyle = q; g.fill(p, 'evenodd'); }
    if (this.w.R) { const R = this.w.R, h = R.s / 2; this.rel = this.rel || this.hills(); g.save(); g.clip(this.edge); g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(this.rel, tx + (R.x0 - h) * k, ty - (R.y0 + R.ny * R.s - h) * k, R.nx * R.s * k, R.ny * R.s * k); g.restore(); }
    g.lineCap = 'round'; for (const [p, w, q, from] of this.lines) if (k / pr >= from) { g.strokeStyle = q; g.lineWidth = Math.max(w, (w > 8 ? 1 : .5) * pr / k); g.stroke(p); }
    g.fillStyle = '#8d6f7e'; const x0 = -tx / k, x1 = (W - tx) / k, y1 = ty / k, y0 = (ty - H) / k;
    for (const t of this.tiles.values()) if (t.x < x1 + 150 && t.x + 650 > x0 && t.y < y1 + 150 && t.y + 650 > y0) g.fill(t.p, 'evenodd');
    g.strokeStyle = '#d8c9d6'; g.lineWidth = Math.max(1.5, 1 * pr / k); g.setLineDash([5 * pr / k, 3 * pr / k]); g.stroke(this.rail); g.setLineDash([]);
    g.strokeStyle = '#4f8f96'; g.lineWidth = Math.max(1.2, 1.2 * pr / k); for (const p of this.tramways) g.stroke(p);      // tram lines, also where they run under ground
    if (this.w.boats.length) { const B = this.ferry || (this.ferry = this.w.ferries()); g.strokeStyle = '#9cc3dc'; g.lineWidth = Math.max(2, 1.4 * pr / k); g.setLineDash([2 * pr / k, 5 * pr / k]); g.beginPath(); for (const l of B) l.forEach((v, i) => i ? g.lineTo(this.w.nx[v], this.w.ny[v]) : g.moveTo(this.w.nx[v], this.w.ny[v])); g.stroke(); g.setLineDash([]); }      // boats to the islands
    g.lineCap = 'butt'; g.strokeStyle = '#a996ab'; g.setLineDash([3 * pr / k, 4 * pr / k]); for (const [p, w] of this.under) { g.lineWidth = Math.max(w * .6, pr / k); g.stroke(p); } g.setLineDash([]);      // tunnels
    for (const [p, w, q, from] of this.over) if (k / pr >= from) { const l = Math.max(w, pr / k); g.strokeStyle = '#1c1422'; g.lineWidth = l + 2.4 * pr / k; g.stroke(p); g.strokeStyle = q; g.lineWidth = l; g.stroke(p); } g.lineCap = 'round';      // bridges, over what they cross
    g.strokeStyle = '#bcaebb'; g.lineWidth = 1.2 * pr / k; g.setLineDash([6 * pr / k, 5 * pr / k]); g.stroke(this.edge); g.setLineDash([]);
  }
  vacant(bare, at, now, pr, sim) {         // buildings with nobody inside, in grey over the painted city; done again every few seconds
    const c = this.grey, g = c.getContext('2d'), { k, tx, ty, W, H } = at, B = this.d.buildings; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } this.at1 = { ...at, of: bare, when: now, living: !!this.living };
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.setTransform(k, 0, 0, -k, tx, ty); g.fillStyle = '#5f5e62'; const x0 = -tx / k - 80, x1 = (W - tx) / k + 80, y1 = ty / k + 80, y0 = (ty - H) / k - 80; g.beginPath(); let n = 0;
    for (let i = 0; i < B.length; i++) { const b = B[i]; if (bare[i] !== 1 || b.x < x0 || b.x > x1 || b.y < y0 || b.y > y1) continue; for (const r of b.p) { g.moveTo(r[0], r[1]); for (let j = 2; j < r.length; j += 2) g.lineTo(r[j], r[j + 1]); g.closePath(); } if (++n % 400 === 0) { g.fill('evenodd'); g.beginPath(); } } g.fill('evenodd');
    if (!this.living) return; g.fillStyle = 'rgba(12,9,16,.5)'; g.fillRect(x0, y0, x1 - x0, y1 - y0); g.fillStyle = '#f7f3f0'; g.beginPath(); n = 0;      // the living people map: the rest dark, houses with someone alive bright; from far, how many there are
    const $ = id => document.getElementById(id), far = k / pr < .15; $('lkn').textContent = `${this.alive(sim).toLocaleString('en')} alive ${this.region ? 'on the map' : this.w.place.on}`; $('lkfar').hidden = !far; $('lknear').hidden = far;
    if (far) { const w = this.w, s = 96, c = this.crowd; g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = k * s < 12 * pr; g.drawImage(c, tx + w.x0 * k, ty - (w.y0 + c.height * s) * k, c.width * s * k, c.height * s * k); return; }
    for (let i = 0; i < B.length; i++) { const b = B[i]; if (bare[i] !== 2 || b.x < x0 || b.x > x1 || b.y < y0 || b.y > y1) continue; for (const r of b.p) { g.moveTo(r[0], r[1]); for (let j = 2; j < r.length; j += 2) g.lineTo(r[j], r[j + 1]); g.closePath(); } if (++n % 400 === 0) { g.fill('evenodd'); g.beginPath(); } } g.fill('evenodd');
  }
  alive(sim) {                        // counts everyone alive in the city and paints them, one pixel per square of 96 m, always on the same scale
    const w = this.w, nx = Math.ceil(w.NX / 4), ny = Math.ceil(w.NY / 4), V = new Float32Array(nx * ny), { x, y, state, loc } = sim, full = 100 / sim.o.density; let n = 0; if (this.folkOf !== sim) { this.folkOf = sim; this.folkT = Uint8Array.from({ length: sim.people }, (_, i) => sim.home[i] >= 0 ? w.town[this.d.buildings[sim.home[i]].d[0]] : 0); } const T = this.folkT;
    for (let i = 0; i < sim.people; i++) if (state[i] <= 1 && loc[i] !== 2 && this.open[T[i]]) { n++; const a = (x[i] - w.x0) / 96 | 0, b = (y[i] - w.y0) / 96 | 0; if (a >= 0 && b >= 0 && a < nx && b < ny) V[b * nx + a]++; }
    const c = this.crowd || (this.crowd = document.createElement('canvas')), q = c.getContext('2d'); c.width = nx; c.height = ny; const I = q.createImageData(nx, ny), P = new Uint32Array(I.data.buffer), R = [[58, 50, 66], [150, 139, 156], [255, 252, 248]];
    for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) { const v = V[b * nx + a] * full; if (!v) continue; const s = Math.min(1.999, 2 * Math.log(1 + v) / Math.log(601)), k = s | 0, f = s - k, m = j => Math.round(R[k][j] + (R[k + 1][j] - R[k][j]) * f); P[(ny - 1 - b) * nx + a] = (235 << 24 | m(2) << 16 | m(1) << 8 | m(0)) >>> 0; }
    q.putImageData(I, 0, 0); return n;
  }
  linkPath(l) { let p = this.jam[l]; if (!p) { p = this.jam[l] = new Path2D(); const w = this.w; w.links[l].nodes.forEach((v, i) => i ? p.lineTo(w.nx[v], w.ny[v]) : p.moveTo(w.nx[v], w.ny[v])); } return p; }
  render(sim, ill, selected, view, alpha, slide) {
    const w = this.c.clientWidth, h = this.c.clientHeight, g = this.g, pr = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    const W = Math.round(w * pr), H = Math.round(h * pr), now = performance.now(); if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; }
    const [x0, y0, x1, y1] = this.whole ? this.d.zone : this.w.place.view || this.d.zone, B = this.d.buildings, sw = this.w;
    if (!this.user) { this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2; this.k = Math.min(w / (x1 - x0), h / (y1 - y0)) * .97; }
    const M0 = sim.sums && sim.sums.measures; this.open = M0 ? M0.open : [1]; this.region = this.open.indexOf(1, 1) > 0; const every = this.open.every(v => v); if (!this.region) this.whole = false;
    const k = this.k * pr, tx = W / 2 - this.cx * k, ty = H / 2 + this.cy * k, a0 = this.at0, same = a0 && a0.k === k && a0.tx === tx && a0.ty === ty && a0.W === W && a0.H === H;
    if (!same && (!a0 || a0.W !== W || a0.H !== H || !this.user || now - this.touched > 140)) this.paint(W, H, k, tx, ty, pr);
    const b0 = this.at0, f = k / b0.k; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#120d16'; g.fillRect(0, 0, W, H); g.drawImage(this.base, tx - b0.tx * f, ty - b0.ty * f, W * f, H * f);
    if (sim.bare) { const q = this.at1; if (!q || q.k !== b0.k || q.tx !== b0.tx || q.ty !== b0.ty || q.W !== b0.W || q.H !== b0.H || q.living !== !!this.living || (q.of !== sim.bare && now - q.when > 3000)) this.vacant(sim.bare, b0, now, pr, sim); g.drawImage(this.grey, tx - b0.tx * f, ty - b0.ty * f, W * f, H * f); }
    const vx0 = -tx / k, vx1 = (W - tx) / k, vy1 = ty / k, vy0 = (ty - H) / k, seen = (x, y, m) => x > vx0 - m && x < vx1 + m && y > vy0 - m && y < vy1 + m;
    g.setTransform(k, 0, 0, -k, tx, ty);
    for (let i = 0; i < B.length; i++) {                                  // buildings with infected people, and barricaded doors
      const q = ill[i], bar = sim.bar[i] > 15; if ((q < .01 && !bar) || !seen(B[i].x, B[i].y, 80)) continue;
      if (this.k < .35) { if (q >= .01) { g.fillStyle = `rgba(140,62,225,${.35 + .65 * q})`; const s = Math.max(1.6 * pr / k, 13); g.fillRect(B[i].x - s / 2, B[i].y - s / 2, s, s); } }
      else { const p = this.shape(i); if (q >= .01) { g.fillStyle = `rgba(140,62,225,${.2 + .8 * q})`; g.fill(p, 'evenodd'); } if (bar) { g.strokeStyle = '#ffd9a8'; g.lineWidth = Math.max(1.2 * pr / k, .8); g.stroke(p); } }
    }
    if (!every) { const key = this.open.join(''); if (this.aroundOf !== key) { this.aroundOf = key; this.around = this.towns(this.open); } g.fillStyle = 'rgba(18,13,22,.72)'; g.fill(this.around); }      // towns that are not on the map yet
    const M = M0; if (M) for (const z of M.dead) { const x = Math.floor(sw.mid[z][0] / 600) * 600, y = Math.floor(sw.mid[z][1] / 600) * 600, c = this.gone[z] || (this.gone[z] = this.ground(z)); if (seen(x + 300, y + 300, 600)) { g.fillStyle = 'rgba(12,8,14,.62)'; g.fill(c); } }      // dead neighbourhoods
    g.lineCap = 'round';
    if (this.sound) this.noise(sim, now, k, tx, ty, g, pr); else for (const l of sim.onRoad) {                                         // the fuller the road, the redder
      const L = sw.links[l], u = sim.lane[l].length / sim.caps[l]; if (u < .3 || !seen(L.x, L.y, 400)) continue;
      g.strokeStyle = u > .85 ? '#ff4d3a' : u > .55 ? '#ff8f3a' : '#ffc95a'; g.lineWidth = Math.max(1.7 * pr / k, 4); g.stroke(this.linkPath(l));
    }
    for (const b of sim.walls) if (b.s >= 10 && seen(b.x, b.y, 30)) for (const [c, q] of [['#1c1422', 7], [b.z > b.d && sim.t - b.hit < 90 ? '#ff4d3a' : b.army ? '#f4ebe4' : b.done ? '#ffe14a' : '#ffe14a90', 4]]) { const z = Math.min(1, .35 + this.k); g.strokeStyle = c; g.lineWidth = Math.max(q * z * pr / k, q / 2); g.beginPath(); g.moveTo(b.ax, b.ay); g.lineTo(b.bx, b.by); g.stroke(); }
    if (this.sites && this.k > .12) { g.fillStyle = '#ffd9a8'; const r = Math.max(3, 3.2 * pr / k); for (const s of sw.sites) if (seen(s.x, s.y, 0)) { g.beginPath(); g.arc(s.x, s.y, r, 0, 7); g.fill(); } }      // where a street can be blocked
    if (selected >= 0) { g.strokeStyle = '#ffd9a8'; g.lineWidth = 4 * pr / k; g.stroke(this.shape(selected)); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (this.k > .45) { const t = sim.focus ? sim.t + alpha : sim.lastCoarse + slide * sim.coarseDt, s = Math.max(2.4 * pr, 2 * k); g.fillStyle = '#c9a662'; for (const l of sim.onRoad) { const L = sw.links[l]; if (seen(L.x, L.y, L.len)) for (let q = 0; q < sim.lane[l].length; q++) { const p = sim.along(L, sim.carAt(l, q, t)); g.fillRect(tx + (p[0] + p[3] * 1.8) * k - s / 2, ty - (p[1] - p[2] * 1.8) * k - s / 2, s, s); } }
      g.fillStyle = '#8c7f8a'; for (const c of sim.wrecks) if (seen(c[0], c[1], 0)) { const q = c[6] ? 1.8 * s : s; g.fillStyle = c[6] ? '#ff4d3a' : '#8c7f8a'; g.fillRect(tx + c[0] * k - q / 2, ty - c[1] * k - q / 2, q, q); } }
    this.tracks(sim, k, tx, ty, g, pr, alpha, slide); this.people(sim, W, H, k, tx, ty, pr, alpha, slide); g.drawImage(this.dots, 0, 0);
    for (const n of sim.noises) { const a = sim.t - n.t; if (a < 60 && seen(n.x, n.y, 30)) { g.strokeStyle = `rgba(255,108,180,${1 - a / 60})`; g.lineWidth = 1.5 * pr; g.beginPath(); g.arc(tx + n.x * k, ty - n.y * k, (3 + a * .2) * pr * Math.min(1, .15 + this.k * 2), 0, 7); g.stroke(); } }
    if (this.k > .9) for (const i of sim.larders) {                       // food shops: the ring empties with the shelves
      const b = B[i]; if (!seen(b.x, b.y, 30)) continue;
      const x = tx + b.d[1] * k, y = ty - b.d[2] * k, R = (b.food && b.food.some(f => f[0] === 'supermarket') ? 6 : 4) * pr;
      g.lineWidth = 2.5 * pr; g.fillStyle = '#1c1422'; g.beginPath(); g.arc(x, y, R + 1.5 * pr, 0, 7); g.fill();
      g.strokeStyle = '#ffd9a8'; g.beginPath(); g.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + 6.283 * Math.min(1, sim.shelf[i] / sim.shelfMax[i])); g.stroke();
    }
    for (const b of sim.army || []) {                                     // bridges held by the army: a bar across the road
      const x = tx + b.x * k, y = ty - b.y * k, l = Math.max(7 * pr / Math.hypot(b.bx - b.ax, b.by - b.ay) * 2, k), dx = (b.bx - b.ax) / 2 * l, dy = -(b.by - b.ay) / 2 * l; for (const [c, q] of [['#1c1422', 8], ['#f4ebe4', 4.5]]) { g.strokeStyle = c; g.lineWidth = q * pr; g.beginPath(); g.moveTo(x - dx, y - dy); g.lineTo(x + dx, y + dy); g.stroke(); }
    }
    const X = i => tx + sim.x[i] * k, Y = i => ty - sim.y[i] * k, font = q => { g.font = `600 ${q * pr}px Barlow,system-ui,sans-serif`; }, taken = [];
    const word = (t, x, y, q, c, must) => { font(q); const l = g.measureText(t).width / 2 + 3 * pr, r = [x - l, y - q * pr, x + l, y + 4 * pr]; if (!must && taken.some(o => o[0] < r[2] && o[2] > r[0] && o[1] < r[3] && o[3] > r[1])) return; taken.push(r); g.strokeStyle = '#1c1422d8'; g.lineWidth = 4 * pr; g.strokeText(t, x, y); g.fillStyle = c; g.fillText(t, x, y); };
    g.textAlign = 'center'; g.lineJoin = 'round';
    if (view) { const s = sw.stage; g.strokeStyle = '#1c1422'; g.lineWidth = 5 * pr; g.strokeRect(tx + s.x0 * k, ty - s.y1 * k, (s.x1 - s.x0) * k, (s.y1 - s.y0) * k); g.strokeStyle = '#ffd9a8'; g.lineWidth = 2.5 * pr; g.strokeRect(tx + s.x0 * k, ty - s.y1 * k, (s.x1 - s.x0) * k, (s.y1 - s.y0) * k); if (this.k < 1) word('In 3D', tx + s.x * k, ty - s.y1 * k - 6 * pr, 13, '#ffd9a8', true); }
    if (M && M.saving) for (const b of sw.beaches) if (seen(b.x, b.y, 500)) this.ship(g, tx + b.ship[0] * k, ty - b.ship[1] * k, Math.atan2(b.u, b.v), Math.max(26 * pr, 170 * k), '#dfe5ea', pr);
    for (const s of sim.stations) {
      if (s.port === 2 && !(M && M.saving)) continue;
      if (!seen(s.x, s.y, 0) || (!s.main && this.k < .15)) continue; const x = tx + s.x * k, y = ty - s.y * k, R = (s.main ? 5 : 3.5) * pr, n = s.wait.length;
      g.fillStyle = s.shut ? '#8c7f8a' : '#f4ebe4'; g.strokeStyle = '#1c1422'; g.lineWidth = 2 * pr; if (s.port) { g.beginPath(); g.arc(x, y, R * 1.15, 0, 7); if (!s.shut) g.fillStyle = s.port === 2 ? '#ffb35c' : '#9cc3dc'; g.fill(); g.stroke(); } else { g.fillRect(x - R, y - R, 2 * R, 2 * R); g.strokeRect(x - R, y - R, 2 * R, 2 * R); }
      if (n > 20 || s.shut || this.k > .15) word((s.port === 2 ? 'Rescue: ' : '') + s.name.replace(/^Nice /, '') + (s.shut ? ': closed' : n > 20 ? `: ${n.toLocaleString('en')} waiting` : ''), x, y + 17 * pr, 13, '#f4ebe4');
    }
    if (sim.army && this.k > .06) for (const b of sim.army) if (b.name && seen(b.x, b.y, 0)) word(this.k > .1 ? `Closed: ${b.name}` : 'Closed', tx + b.x * k, ty - b.y * k - 12 * pr, 13, '#f4ebe4');
    if (M) {
      for (const o of M.orders) { const x = tx + o.x * k, y = ty - o.y * k; if (!seen(o.x, o.y, 300)) continue; g.strokeStyle = '#ffd9a8'; g.lineWidth = 2 * pr; g.setLineDash([6 * pr, 4 * pr]); g.beginPath(); g.arc(x, y, Math.max(8 * pr, (o.r || 20) * k), 0, 7); g.stroke(); g.setLineDash([]); word(o.kind === 'wall' ? 'Barricade ordered' : 'Area to secure', x, y - Math.max(8 * pr, (o.r || 20) * k) - 5 * pr, 13, '#ffd9a8', true); }
      if (this.k > .1) for (const z of M.dead) { const [x, y] = sw.mid[z]; if (seen(x, y, 0)) word('Dead neighbourhood', tx + x * k, ty - y * k, 13, '#cba6ff'); }
      if (this.k > .012) M.towns.forEach((on, t) => { if (t && on && seen(...sw.townMid[t], 0)) word('Shut off by the army', tx + sw.townMid[t][0] * k, ty - sw.townMid[t][1] * k + 15 * pr, 12, '#f4ebe4'); });
    }
    this.signs(sim, k, tx, ty, g, pr, alpha, slide, word);
    for (const [t, x, y] of AREAS) if (this.open[sw.town[sw.nodeAt(x, y)]] && seen(x, y, 0)) word(t, tx + x * k, ty - y * k, 14, '#f4ebe4');
    if (this.k > .07) for (const v of sw.hills) if (seen(sw.nx[v], sw.ny[v], 0)) word(`▲ ${Math.round(sw.high[v])} m`, tx + sw.nx[v] * k, ty - sw.ny[v] * k, 12, '#e8cfa6');
    for (const [t, x, y] of sw.place.sea) if (seen(x, y, 0)) word(t, tx + x * k, ty - y * k, 14, '#9cc3dc');
    g.textAlign = 'left';
    for (const i of sim.diaries.keys()) if (sim.loc[i] !== 2) {
      g.fillStyle = sim.state[i] === 2 ? '#b46aff' : sim.state[i] === 1 ? '#ff6cb4' : '#ffffff';
      g.beginPath(); g.arc(X(i), Y(i), 5 * pr, 0, 7); g.fill(); g.strokeStyle = '#1c1422'; g.lineWidth = 2 * pr; g.stroke();
      if (this.k > .3) { font(14); g.lineWidth = 4 * pr; g.strokeText(sim.name[i], X(i) + 8 * pr, Y(i) + 5 * pr); g.fillText(sim.name[i], X(i) + 8 * pr, Y(i) + 5 * pr); }
    }
    if (view && this.k > .3) {                                            // where the 3D camera stands and looks
      const c = view.cam.position, t = view.ctl.target, a = Math.atan2(-(t.z - c.z), t.x - c.x), px = tx + c.x * k, py = ty + c.z * k, f = Math.atan(Math.tan(view.cam.fov * Math.PI / 360) * view.cam.aspect), L = Math.max(30 * pr, Math.hypot(t.x - c.x, t.z - c.z) * k * 1.3);
      g.fillStyle = 'rgba(255,217,168,.16)'; g.strokeStyle = '#ffd9a8'; g.lineWidth = 1.5 * pr; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a - f) * L, py - Math.sin(a - f) * L); g.lineTo(px + Math.cos(a + f) * L, py - Math.sin(a + f) * L); g.closePath(); g.fill(); g.stroke();
    }
  }
  signs(sim, k, tx, ty, g, pr, alpha, slide, word) {      // hospitals, fire stations, engines on their way
    const w = this.w, t = sim.focus ? sim.t + alpha : sim.lastCoarse + slide * sim.coarseDt, M = sim.sums && sim.sums.measures;
    if (this.k > .05) for (const [L, c] of [[w.firehouses, 0], [w.hospitals, 1]]) for (const q of L) {
      if (!this.open[w.town[q.node]] || (!c && this.k < .15)) continue; const x = tx + q.x * k, y = ty - q.y * k, R = (c ? 8 : 6) * pr; if (x < -99 || y < -99 || x > this.c.width + 99 || y > this.c.height + 99) continue;
      g.fillStyle = c ? '#f4ebe4' : '#e2412f'; g.strokeStyle = '#1c1422'; g.lineWidth = 2 * pr; g.beginPath(); g.rect(x - R, y - R, 2 * R, 2 * R); g.fill(); g.stroke();
      if (c) { g.fillStyle = '#d42a2a'; g.fillRect(x - R * .65, y - R * .2, R * 1.3, R * .4); g.fillRect(x - R * .2, y - R * .65, R * .4, R * 1.3); } else { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x, y - R * .65); g.quadraticCurveTo(x + R * .9, y + R * .6, x, y + R * .6); g.quadraticCurveTo(x - R * .9, y + R * .6, x, y - R * .65); g.fill(); }
      if (this.k > (c ? .1 : .4)) word(c ? q.name : `Fire station ${q.name}`, x, y + R + 14 * pr, 13, '#f4ebe4');
    }
    for (const T of sim.trucks) { const [a, b] = w.onWay(T, t), x = tx + a * k, y = ty - b * k, R = Math.max(4 * pr, 2.5 * k), on = performance.now() % 700 < 350; g.fillStyle = '#e2412f'; g.strokeStyle = '#fff'; g.lineWidth = 1.8 * pr; g.beginPath(); g.rect(x - R, y - R, 2 * R, 2 * R); g.fill(); g.stroke(); if (on) { g.strokeStyle = '#58b4ff'; g.beginPath(); g.arc(x, y, R * 2, 0, 7); g.stroke(); } if (this.k > .3) word(T[2] ? 'To hospital' : 'Firefighters', x, y - R - 6 * pr, 12, '#ffb3a8'); }
    const f = this.found; if (f) { const x = tx + f.x * k, y = ty - f.y * k, r = 8 * pr; g.fillStyle = '#ffe14a'; g.strokeStyle = '#1c1422'; g.lineWidth = 2 * pr; g.beginPath(); g.moveTo(x, y); g.lineTo(x - r * .8, y - r * 1.6); g.arc(x, y - r * 2, r, Math.PI * .8, Math.PI * .2); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#1c1422'; g.beginPath(); g.arc(x, y - r * 2, r * .35, 0, 7); g.fill(); word(f.n, x, y - r * 3.4, 15, '#ffe14a', true); }
  }
  tracks(sim, k, tx, ty, g, pr, alpha, slide) {      // trams and trains on their way
    const w = this.w, t = sim.focus ? sim.t + alpha : sim.lastCoarse + slide * sim.coarseDt; g.lineCap = 'butt';
    for (const v of sim.trams) {
      if (w.lines[v[0]].kind > 1) { this.boat(v, t, k, tx, ty, g, pr); continue; }
      const l = w.lines[v[0]], at = w.runs(v, t), long = Math.max(l.kind ? 144 : 44, (l.kind ? 13 : 9) * pr / k), a = w.onLine(l, at - long / 2), b = w.onLine(l, at + long / 2), x = tx + a[0] * k, y = ty - a[1] * k, X = tx + b[0] * k, Y = ty - b[1] * k, q = Math.max((l.kind ? 4.5 : 4) * pr, 2.8 * k);
      for (const [c, m] of [['#1c1422', q + 2.4 * pr], [v[6] ? '#ff4d3a' : l.kind ? '#9ecbff' : '#7fe3e0', q]]) { g.strokeStyle = c; g.lineWidth = m; g.beginPath(); g.moveTo(x, y); g.lineTo(X, Y); g.stroke(); }
    }
    g.lineCap = 'round';
  }
  boat(v, t, k, tx, ty, g, pr) {       // ferry, yacht or rescue boat, with its wake
    const l = this.w.lines[v[0]], at = this.w.runs(v, t), a = this.w.onLine(l, Math.max(0, at - 5)), b = this.w.onLine(l, Math.min(l.len, at + 5)), L = Math.max([0, 0, 15, 8, 10][l.kind] * pr, [0, 0, 75, 14, 20][l.kind] * k), x = tx + (a[0] + b[0]) / 2 * k, y = ty - (a[1] + b[1]) / 2 * k, turn = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    if (v[4] <= t || v[1] === v[2]) { /* at the quay: no wake */ } else { g.strokeStyle = 'rgba(214,234,245,.4)'; g.lineWidth = 1.5 * pr; g.beginPath(); g.moveTo(x, y); g.lineTo(x - Math.cos(turn) * L * 2.2, y - Math.sin(turn) * L * 2.2); g.stroke(); }
    this.ship(g, x, y, turn, L, v[6] ? '#ff4d3a' : l.kind === 4 ? '#ffb35c' : '#f4f1ec', pr);
  }
  ship(g, x, y, turn, L, colour, pr) {
    const c = Math.cos(turn), s = Math.sin(turn), W = L * .17, at = (u, v) => [x + c * u - s * v, y + s * u + c * v];
    g.beginPath(); g.moveTo(...at(-L / 2, -W)); g.lineTo(...at(L * .2, -W)); g.lineTo(...at(L / 2, 0)); g.lineTo(...at(L * .2, W)); g.lineTo(...at(-L / 2, W)); g.closePath(); g.fillStyle = colour; g.strokeStyle = '#1c1422'; g.lineWidth = 1.6 * pr; g.stroke(); g.fill();
  }
  noise(sim, now, k, tx, ty, g, pr) {  // the sound map: what a zombie would hear, one pixel per square of 24 m
    const w = this.w, c = this.hush || (this.hush = document.createElement('canvas'));
    if (!this.heard || now - this.heard > 900 || this.heardBy !== sim) {
      this.heard = now; this.heardBy = sim; const V = sim.soundscape(), q = c.getContext('2d'); if (c.width !== w.NX) { c.width = w.NX; c.height = w.NY; this.wave = q.createImageData(w.NX, w.NY); this.wavePx = new Uint32Array(this.wave.data.buffer); }
      if (!this.ramp) this.ramp = Uint32Array.from({ length: 151 }, (_, r) => { const s = Math.min(1, r / 140), m = (a, b) => Math.round(a + (b - a) * s); return (Math.round(255 * Math.min(.8, r < 1 ? 0 : .08 + .8 * s)) << 24 | m(140, 246) << 16 | m(110, 255) << 8 | m(20, 214)) >>> 0; });
      const P = this.wavePx; for (let j = 0; j < w.NY; j++) for (let i = 0, a = j * w.NX, b = (w.NY - 1 - j) * w.NX; i < w.NX; i++) P[b + i] = this.ramp[Math.min(150, V[a + i] | 0)];
      q.putImageData(this.wave, 0, 0);
    }
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(c, tx + w.x0 * k, ty - (w.y0 + w.NY * 24) * k, w.NX * 24 * k, w.NY * 24 * k); g.setTransform(k, 0, 0, -k, tx, ty);
  }
  people(sim, W, H, k, tx, ty, pr, alpha, slide) {   // written straight into pixels: there can be a hundred thousand
    const c = this.dots, g = c.getContext('2d'); if (c.width !== W || c.height !== H || !this.img) { c.width = W; c.height = H; this.img = g.createImageData(W, H); this.px = new Uint32Array(this.img.data.buffer); }
    const P = this.px, S = sim.street; P.fill(0);
    const lie = sim.lying, near = this.k < .2 ? 1 : 2; for (let q = 0; q < lie.length; q++) { const i = lie[q], x = tx + sim.x[i] * k | 0, y = ty - sim.y[i] * k | 0; if (x >= 0 && y >= 0 && x < W - near && y < H - near) for (let a = 0; a < near; a++) for (let b = 0; b < near; b++) P[(y + a) * W + x + b] = 0xff9c3c6a; }      // zombies lying down: dim
    const city = this.k < .2, s = Math.max((city ? 1.3 : 2.1) * pr, k * 1.5), cls = this.cls && this.cls.length >= S.length ? this.cls : (this.cls = new Uint8Array(S.length * 2 + 64));
    for (let q = 0; q < S.length; q++) { const i = S[q], t = sim.state[i]; cls[q] = t === 2 ? 2 : t === 1 ? 3 : sim.aware[i] === 3 ? 6 : sim.kind[i] >= 3 ? sim.kind[i] + 1 : sim.aware[i] ? 1 : 0; }
    [[0xffd4c8cf, 1], [0xffffffff, city ? .9 : 1.2], [0xffff6ab4, city ? 1.5 : 1.2], [0xffb46cff, city ? 2 : 1.5], [0xffff8c2f, 1.8], [0xff5ad63f, 1.8], [0xff303bff, 1.8]].forEach(([col, m], n) => {
      const d = Math.max(1, Math.round(s * m * (this.living ? n === 2 ? .7 : 1.9 : 1))), h = d >> 1; if (this.living && n !== 2) col = n === 3 ? 0xffb46cff : 0xffffffff;      // the living people map: they stand out, zombies step back
      for (let q = 0; q < S.length; q++) {
        if (cls[q] !== n) continue; const i = S[q], a = sim.fine[i] ? alpha : slide, x = (tx + (sim.px[i] + (sim.x[i] - sim.px[i]) * a) * k | 0) - h, y = (ty - (sim.py[i] + (sim.y[i] - sim.py[i]) * a) * k | 0) - h;
        if (x < 0 || y < 0 || x + d > W || y + d > H) continue;
        for (let v = y; v < y + d; v++) P.fill(col, v * W + x, v * W + x + d);
      }
    });
    g.putImageData(this.img, 0, 0);
  }
}
