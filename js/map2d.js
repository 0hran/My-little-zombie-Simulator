/* 2D map: the whole area from above, buildings shaded by the share of occupants infected. */
'use strict';
class Map2D {
  constructor(canvas, data, onPick) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.d = data; this.user = false;
    const path = polys => { const p = new Path2D(); for (const poly of polys) for (const r of poly) { for (let i = 0; i < r.length; i += 2) i ? p.lineTo(r[i], r[i + 1]) : p.moveTo(r[0], r[1]); p.closePath(); } return p; };
    this.look = [['sea', '#173a56'], ['beach', '#5a4a4c'], ['road', '#4d3f55'], ['paved', '#54455a'], ['green', '#2f4038'], ['water', '#245a78'], ['massena', '#79647a'], ['tram', '#6b5a70']].map(([k, c]) => [path(data.layers[k]), c]);
    this.b = data.buildings.map(b => path([b.p]));
    this.labels = [['Place Masséna', 0, 0], ['Promenade du Paillon', 230, 72], ['Avenue Jean Médecin', -95, 260], ['Old town', 370, -90], ['Baie des Anges', 40, -262]];
    let drag = null, pinch = 0; const pts = new Map();
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); drag = { x: e.clientX, y: e.clientY, moved: 0 }; pinch = 0; });
    canvas.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      const o = pts.get(e.pointerId); pts.set(e.pointerId, e);
      if (pts.size === 2) { const [a, b] = [...pts.values()], l = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) this.zoom(l / pinch, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2); pinch = l; drag.moved = 99; return; }
      const dx = e.clientX - o.clientX, dy = e.clientY - o.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 4) { this.cx -= dx / this.k; this.cy += dy / this.k; this.user = true; }
    });
    const up = e => { if (pts.delete(e.pointerId) && e.type === 'pointerup' && drag.moved <= 4) { const [x, y] = this.world(e.clientX, e.clientY); onPick(x, y, this.at(x, y)); } pinch = 0; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * .0015), e.clientX, e.clientY); }, { passive: false });
  }
  fit() { this.user = false; }
  zoom(f, ex, ey) { const [x, y] = this.world(ex, ey); const k = Math.min(12, Math.max(.3, this.k * f)); f = k / this.k; this.k = k; this.cx = x + (this.cx - x) / f; this.cy = y + (this.cy - y) / f; this.user = true; }
  world(ex, ey) { const b = this.c.getBoundingClientRect(); return [this.cx + (ex - b.left - b.width / 2) / this.k, this.cy - (ey - b.top - b.height / 2) / this.k]; }
  at(x, y) { const g = this.g; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); const i = this.b.findIndex(p => g.isPointInPath(p, x, y, 'evenodd')); g.restore(); return i; }
  render(sim, share, selected, view, alpha, slide) {
    const w = this.c.clientWidth, h = this.c.clientHeight, g = this.g, pr = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    if (this.c.width !== Math.round(w * pr) || this.c.height !== Math.round(h * pr)) { this.c.width = Math.round(w * pr); this.c.height = Math.round(h * pr); }
    const [x0, y0, x1, y1] = this.d.zone;
    if (!this.user) { this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2; this.k = Math.min(w / (x1 - x0), h / (y1 - y0)) * .98; }
    const k = this.k * pr, tx = w * pr / 2 - this.cx * k, ty = h * pr / 2 + this.cy * k;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#120d16'; g.fillRect(0, 0, w * pr, h * pr);
    g.setTransform(k, 0, 0, -k, tx, ty);
    const W = this.d.window; g.fillStyle = '#3d3145'; g.fillRect(W[0], W[1], W[2] - W[0], W[3] - W[1]);
    for (const [p, c] of this.look) { g.fillStyle = c; g.fill(p, 'evenodd'); }
    this.d.buildings.forEach((b, i) => {
      const q = share[i][1];
      g.fillStyle = b.z ? `rgb(${141 + (74 - 141) * q | 0},${111 + (138 - 111) * q | 0},${126 + (36 - 126) * q | 0})` : '#4a3d50';
      g.fill(this.b[i], 'evenodd');
    });
    g.strokeStyle = '#ffd9a8'; g.lineWidth = Math.max(1.2 * pr / k, .8);          // barricaded
    this.b.forEach((p, i) => { if (sim.bar[i] > 15) g.stroke(p); });
    for (const b of sim.walls) if (b.s >= 10) for (const [c, q] of [['#1c1422', 7], [b.done ? '#ffe14a' : '#ffe14a90', 4]]) { g.strokeStyle = c; g.lineWidth = Math.max(q * pr / k, q / 2); g.beginPath(); g.moveTo(b.ax, b.ay); g.lineTo(b.bx, b.by); g.stroke(); }      // blocked streets
    if (selected >= 0) { g.strokeStyle = '#ffd9a8'; g.lineWidth = 4 * pr / k; g.stroke(this.b[selected]); }
    g.strokeStyle = '#bcaebb'; g.lineWidth = pr / k; g.setLineDash([6 * pr / k, 5 * pr / k]); g.strokeRect(x0, y0, x1 - x0, y1 - y0); g.setLineDash([]);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const s = Math.max(2.1 * pr, k * 1.5), dots = [[], [], [], [], []], X = i => { const a = sim.fine[i] ? alpha : slide; return tx + (sim.px[i] + (sim.x[i] - sim.px[i]) * a) * k; }, Y = i => { const a = sim.fine[i] ? alpha : slide; return ty - (sim.py[i] + (sim.y[i] - sim.py[i]) * a) * k; };
    for (const i of sim.street) dots[sim.state[i] === 2 ? 2 : sim.state[i] === 1 ? 1 : sim.kind[i] === 3 ? 3 : sim.aware[i] ? 4 : 0].push(i);
    [[0, '#8cc0ff', 1], [2, '#8ae64a', 1.25], [4, '#ffffff', 1.25], [1, '#ff6cb4', 1.5], [3, '#ff9a3c', 1.7]].forEach(([n, c, m]) => { g.fillStyle = c; const q = s * m; for (const i of dots[n]) g.fillRect(X(i) - q / 2, Y(i) - q / 2, q, q); });
    for (const n of sim.noises) { const a = sim.t - n.t; if (a < 60) { g.strokeStyle = `rgba(255,108,180,${1 - a / 60})`; g.lineWidth = 1.5 * pr; g.beginPath(); g.arc(tx + n.x * k, ty - n.y * k, (3 + a * .2) * pr, 0, 7); g.stroke(); } }
    this.d.buildings.forEach((b, i) => {          // food shops: the ring empties with the shelves
      if (!b.food || !b.z) return;
      const x = tx + b.d[1] * k, y = ty - b.d[2] * k, R = (b.food.some(f => f[0] === 'supermarket') ? 6 : 4) * pr;
      g.lineWidth = 2.5 * pr; g.strokeStyle = '#1c1422'; g.fillStyle = '#1c1422'; g.beginPath(); g.arc(x, y, R + 1.5 * pr, 0, 7); g.fill();
      g.strokeStyle = '#ffd9a8'; g.beginPath(); g.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + 6.283 * Math.min(1, sim.shelf(i) / sim.shelfMax[i])); g.stroke();
    });
    g.font = `600 ${14 * pr}px Barlow,system-ui,sans-serif`; g.textAlign = 'center'; g.lineJoin = 'round'; g.strokeStyle = '#1c1422d0'; g.lineWidth = 4 * pr; g.fillStyle = '#f4ebe4';
    for (const [t, x, y] of this.labels) { g.strokeText(t, tx + x * k, ty - y * k); g.fillText(t, tx + x * k, ty - y * k); }
    g.textAlign = 'left';
    for (const i of sim.diaries.keys()) if (sim.loc[i] !== 2) {
      g.fillStyle = sim.state[i] === 2 ? '#8ae64a' : sim.state[i] === 1 ? '#ff6cb4' : '#ffffff';
      g.beginPath(); g.arc(X(i), Y(i), 5 * pr, 0, 7); g.fill(); g.strokeStyle = '#1c1422'; g.lineWidth = 2 * pr; g.stroke();
      g.lineWidth = 4 * pr; g.strokeText(sim.name[i], X(i) + 8 * pr, Y(i) + 5 * pr); g.fillText(sim.name[i], X(i) + 8 * pr, Y(i) + 5 * pr);
    }
    if (view) {                                  // where the 3D camera stands and looks
      const c = view.cam.position, t = view.ctl.target, a = Math.atan2(-(t.z - c.z), t.x - c.x), px = tx + c.x * k, py = ty + c.z * k, f = Math.atan(Math.tan(view.cam.fov * Math.PI / 360) * view.cam.aspect), L = Math.max(30 * pr, Math.hypot(t.x - c.x, t.z - c.z) * k * 1.3);
      g.fillStyle = 'rgba(255,217,168,.16)'; g.strokeStyle = '#ffd9a8'; g.lineWidth = 1.5 * pr; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a - f) * L, py - Math.sin(a - f) * L); g.lineTo(px + Math.cos(a + f) * L, py - Math.sin(a + f) * L); g.closePath(); g.fill(); g.stroke();
    }
  }
}
